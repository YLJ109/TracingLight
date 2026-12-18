// Isolated Chrome rehearsal. Synthetic camera, detector and geolocation only.
// No biometric identification, physical QR scan or real device is involved.
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { smoke } = require('./desktop-smoke.cjs');

async function prepare(file) {
  const SQL = await require('sql.js')();
  const db = new SQL.Database(fs.readFileSync(file));
  try {
    db.run("UPDATE exam SET status='active', start_at=?, end_at=?, proctor_config=? WHERE id=1", [
      new Date(Date.now() - 60000).toISOString(), new Date(Date.now() + 3600000).toISOString(),
      JSON.stringify({ require_face: true, face_detect_ms: 500, capture_enabled: true }),
    ]);
    fs.writeFileSync(file, db.export());
  } finally {
    db.close();
  }
}

let stage = 'login';
const button = (page, name) => page.getByRole('button', { name, exact:true }).first();

async function checkCamera(student) {
  stage = 'camera permission denied';
  await student.addInitScript(() => {
    window.testDevice = { mode:'denied', count:0, frames:0 };
    const device = window.testDevice;
    Object.defineProperty(navigator, 'mediaDevices', { value: {
      getUserMedia: async () => {
        device.count++;
        if (device.mode === 'denied') throw new DOMException('Test permission denied', 'NotAllowedError');
        const canvas = document.createElement('canvas');
        const stream = canvas.captureStream(5);
        canvas.getContext('2d').fillRect(0, 0, 32, 32);
        device.track = stream.getVideoTracks()[0];
        return stream;
      },
    }});
    window.FaceDetector = class {
      constructor() {
        if (device.mode === 'unsupported') throw new Error('Unsupported detector');
      }
      async detect() {
        device.frames++;
        if (device.mode === 'failure') throw new Error('Synthetic detector failure');
        return device.mode === 'multiple' ? [{}, {}] : [{}];
      }
    };
  });
  await student.goto('/student/exams/1');
  const retry = button(student, '重试摄像头');
  const enter = button(student, '进入考试');
  await student.getByText('摄像头取流',{exact:true}).waitFor();
  await student.getByText('单人检测',{exact:true}).waitFor();
  await student.getByText('当前浏览器无法验证考试标签页，可继续答题').waitFor();
  assert.equal(await student.evaluate(() => window.testDevice.count), 0);
  await button(student,'开启摄像头').click();
  await retry.waitFor();
  await student.getByText('请在浏览器中允许摄像头访问，然后重试。').waitFor();
  assert.ok(await enter.isDisabled());
  assert.equal(await student.evaluate(() => window.testDevice.count), 1);

  stage = 'unsupported detector avoids camera access';
  await student.evaluate(() => { window.testDevice.mode = 'unsupported'; });
  await retry.click();
  await retry.waitFor();
  assert.equal(await student.evaluate(() => window.testDevice.count), 1);

  stage = 'detector failure releases camera';
  await student.evaluate(() => { window.testDevice.mode = 'failure'; });
  await retry.click();
  await student.waitForFunction(() => window.testDevice.track?.readyState === 'ended');
  await retry.waitFor();
  assert.ok(await enter.isDisabled());

  stage = 'multiple faces and camera loss';
  await student.evaluate(() => { window.testDevice.mode = 'multiple'; });
  await retry.click();
  await student.waitForFunction(() => window.testDevice.frames >= 7);
  assert.ok(await enter.isDisabled());
  await student.evaluate(() => window.testDevice.track.dispatchEvent(new Event('ended')));
  await retry.waitFor();
  assert.equal(await student.evaluate(() => window.testDevice.track.readyState), 'ended');

  stage = 'simulated single face';
  await student.evaluate(() => { window.testDevice.mode = 'single'; });
  await retry.click();
  await student.getByText('已检测到单人').waitFor();
  assert.ok(await enter.isEnabled());
  assert.equal(await student.evaluate(() => window.testDevice.track.readyState), 'ended');
  const exam = await (await student.request.get('/api/student/exams/1')).json();
  assert.equal(exam.existing_attempt, null);
  stage = 'local detection report and server admission';
  const popup = student.waitForEvent('popup');
  const receipt = student.waitForResponse(r => r.url().endsWith('/face-verify'));
  await enter.click();
  const accepted = await receipt;
  assert.ok(accepted.ok());
  const body = accepted.request().postDataJSON();
  assert.deepEqual(Object.keys(body).sort(), ['attempt_id','single_person_detected']);
  assert.equal(body.single_person_detected, true);
  const take = await popup;
  await take.waitForURL('**/student/exams/1/take');
  const state = await (await student.request.get('/api/student/exams/1/take')).json();
  assert.equal(state.attempt.id, body.attempt_id);
  assert.equal(state.attempt.face_verified, true);
  await take.close();
  console.log('Simulated camera denial, detection failure, stream loss, retry and release OK');
}

async function checkScanner(student, png, code) {
  const scan = button(student,'扫码签到');
  const input = student.getByPlaceholder('六位码');
  await input.fill('');
  stage = 'scanner permission denied';
  await scan.click();
  await student.getByText('无法扫码，请手动输入六位码').waitFor();
  await student.keyboard.press('Escape');
  assert.equal(await input.inputValue(), '');

  stage = 'scanner closes before permission is granted';
  await student.evaluate(() => {
    const device = window.testDevice;
    device.mode = 'single';
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
      device.grant = () => {
        const stream = document.createElement('canvas').captureStream(5);
        device.late = stream.getVideoTracks()[0];
        resolve(stream);
      };
    });
  });
  await scan.click();
  await student.waitForFunction(() => !!window.testDevice.grant);
  await student.keyboard.press('Escape');
  await student.getByRole('dialog').waitFor({state:'hidden'});
  await student.evaluate(() => window.testDevice.grant());
  await student.waitForFunction(() => window.testDevice.late.readyState === 'ended');

  stage = 'scan teacher PNG with client decoder';
  await student.evaluate(async data => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = image.naturalWidth;
      const stream = canvas.captureStream(5);
      window.testDevice.qrTrack = stream.getVideoTracks()[0];
      canvas.getContext('2d').drawImage(image, 0, 0);
      return stream;
    };
  }, png.toString('base64'));
  await scan.click();
  await student.waitForFunction(() => window.testDevice.qrTrack?.readyState === 'ended');
  await student.getByRole('dialog').waitFor({state:'hidden'});
  assert.ok(await input.inputValue() === code);
  assert.ok(await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log('Scanner permission denial, late camera release, real QR decoding and prefill OK');
}

async function checkAttendance(teacher, student, baseURL) {
  stage = 'delayed geolocation';
  const center = { latitude:30, longitude:120, accuracy:10 };
  for (const page of [teacher,student]) {
    await page.context().grantPermissions(['geolocation'], {origin:baseURL});
    await page.context().setGeolocation(center);
  }
  await teacher.goto('/teacher/courses/1');
  await teacher.getByLabel(/定位签到/).check();
  const start = button(teacher,'发起签到');
  await teacher.evaluate(() => {
    window.locationCalls = 0;
    navigator.geolocation.getCurrentPosition = (_ok, fail) => {
      window.locationCalls++;
      window.rejectLocation = () => fail({code:1});
    };
  });
  await start.dblclick();
  assert.equal(await teacher.evaluate(() => window.locationCalls), 1);
  assert.ok(await button(teacher,'定位中…').isDisabled());
  await teacher.evaluate(() => {
    delete navigator.geolocation.getCurrentPosition;
    window.rejectLocation();
  });
  await teacher.getByText(/定位失败或误差/).first().waitFor();
  stage = 'start a located session';
  const posted = p => p.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/attendance');
  const created = posted(teacher);
  await start.click();
  const sessionId = (await (await created).json()).id;
  assert.ok(sessionId);
  const code = await teacher.locator('main strong').filter({hasText:/^\d{6}$/}).first().innerText();
  const target = '/student/attendance#sign=' + sessionId + '-' + code;
  let qrImage;
  if (process.env.TL_CHECK_QR_PNG === '1') {
    stage = 'decode teacher QR image with OpenCV';
    const png = teacher.waitForResponse(r => new URL(r.url()).searchParams.get('qr') === String(sessionId));
    await button(teacher,'签到二维码').click();
    const image = await png;
    assert.equal(image.status(), 200);
    qrImage = await image.body();
    const python = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
    const decoded = execFileSync(fs.existsSync(python) ? python : 'python', ['-B','-c',
      'import sys,cv2,numpy as np;im=cv2.imdecode(np.frombuffer(sys.stdin.buffer.read(),np.uint8),0);print(cv2.QRCodeDetector().detectAndDecode(im)[0])'],
    { input: qrImage, encoding: 'utf8', windowsHide: true });
    assert.ok(decoded.trim() === baseURL + target);
    await teacher.keyboard.press('Escape');
    console.log('Teacher QR PNG decoded to expected local link');
  }
  stage = 'QR link prefill and poor accuracy';
  let sent = 0;
  student.on('request', r => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/attendance') sent++;
  });
  await student.context().setGeolocation({...center, accuracy:101});
  await student.goto(target);
  const sign = button(student,'立即签到');
  await sign.waitFor();
  await student.waitForURL(url => url.hash === '');
  assert.ok(await student.getByPlaceholder('六位码').inputValue() === code);
  if (qrImage) await checkScanner(student,qrImage,code);
  assert.equal(sent,0);
  stage = 'poor location accuracy';
  await sign.click();
  await student.getByText(/定位失败或误差/).first().waitFor();
  assert.equal(sent, 0);
  stage = 'server rejects location outside 200m';
  await student.context().setGeolocation({...center, latitude:30.01});
  const denied = posted(student);
  await sign.click();
  assert.equal((await denied).status(),403);
  await student.getByText(/请在课堂 200 米范围内/).first().waitFor();
  stage = 'located check-in retry';
  await student.context().setGeolocation(center);
  const signed = posted(student);
  await sign.click();
  assert.equal((await signed).status(),200);
  await student.getByText('已签到',{exact:true}).first().waitFor();
  await student.reload();
  await student.getByText('已签到',{exact:true}).first().waitFor();
  assert.equal(sent,2);
  console.log('Simulated geolocation, QR link, accuracy, range rejection, retry and reload OK');

  stage = 'new sign-in without a receipt';
  const api = '/api/attendance';
  assert.ok((await teacher.request.post(api,{data:{action:'end',sessionId}})).ok());
  const next = await teacher.request.post(api,{data:{action:'start',courseId:1,minutes:5,coded:true}});
  assert.ok(next.ok());
  const nextId = (await next.json()).id;
  const rounds = await (await teacher.request.get(api+'?course_id=1')).json();
  const nextCode = rounds.sessions.find(s=>s.id===nextId)?.code;
  assert.ok(nextCode);
  await student.goto('/student/attendance?course_id=1#sign='+nextId+'-'+nextCode);
  await sign.waitFor();
  let committed;
  let intercepted = 0;
  await student.route(url=>url.pathname===api, async route=>{
    if (route.request().method()!=='POST') return route.continue();
    intercepted++;
    // First request never reaches the server. The manual retry does, but loses its receipt.
    if (intercepted===2) committed = await (await route.fetch()).json();
    return route.fulfill({status:200,contentType:'application/json',body:''});
  });
  await sign.click();
  await student.getByText('暂未查到提交记录，请核对后重试',{exact:true}).first().waitFor();
  assert.equal(sent,3);
  assert.ok(await student.getByPlaceholder('六位码').inputValue()===nextCode);
  stage = 'confirmed sign-in despite missing receipt';
  await sign.click();
  await student.getByText('签到成功',{exact:true}).first().waitFor();
  await sign.waitFor({state:'hidden'});
  assert.equal(committed?.id,nextId);
  assert.ok(committed?.signedAt);
  assert.equal(intercepted,2);
  assert.equal(sent,4);
  const latest = await (await student.request.get(api+'?course_id=1')).json();
  assert.equal(latest.sessions.find(s=>s.id===nextId)?.originalAt,committed.signedAt);
  console.log('Missing receipt preserves retry, confirms the correct session and never replays POST');
}

smoke(async ({browser,baseURL,loginRole}) => {
  const errors = [];
  const [teacher,student] = await Promise.all(['teacher','student'].map(role => loginRole(browser,baseURL,role,errors)));
  await student.setViewportSize({width:390,height:844});
  await checkCamera(student);
  await checkAttendance(teacher,student,baseURL);
  assert.deepEqual(errors, []);
},prepare).catch(error => {
  console.error(stage, error.name, error.stack?.split('\n').find(line => line.includes('device-smoke.cjs')));
  process.exitCode = 1;
});
