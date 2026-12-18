// Run against the isolated production build and demo seed only.
const assert = require('node:assert/strict');
const {smoke}=require('./desktop-smoke.cjs');
let stage='login';
smoke(async ({browser,baseURL,loginRole,checkLayout})=>{
  const errors=[];
  const student=await loginRole(browser,baseURL,'student',errors);
  const teacher=await loginRole(browser,baseURL,'teacher',errors);
  const api='/api/student/courses?view=catalog';
  const get=async path=>{
    const res=await student.request.get(path);
    assert.equal(res.status(),200);
    return (await res.json()).data;
  };
  stage='catalog and permission';
  const list=await get(api);
  assert.equal(list.length,4);
  assert.ok(list.every(c=>c.teacher&&c.semester&&!c.detail));
  assert.equal((await student.request.get(api+'&course_id=0')).status(),400);
  assert.equal((await student.request.get(api+'&course_id=999999')).status(),403);
  assert.equal((await fetch(baseURL+api)).status,401);
  assert.ok([401,403].includes((await teacher.request.get(api)).status()));
  const materials=await get('/api/student/materials');
  for (const item of list) {
    const files=materials.filter(f=>f.course_id===item.id);
    assert.equal(item.total,files.length);
    assert.equal(item.completed,files.filter(f=>f.behavior?.is_completed).length);
    const selected=await get(api+'&course_id='+item.id);
    assert.equal(selected.length,1);
    const {assignments,papers}=selected[0].detail;
    assert.ok(assignments.every(({a})=>a.course_id===item.id&&(a.grades_published||a.my_score==null)));
    assert.ok(papers.every(e=>e.course_id===item.id&&!('question_ids' in e)));
    assert.equal(item.pending,assignments.filter(w=>['pending','returned'].includes(w.state)).length+
      papers.filter(e=>['open','in_progress'].includes(e.state)).length);
  }
  stage='layouts';
  await student.goto('/student/courses');
  const cards=student.locator('ul[aria-label="我学的课"] li a');
  await cards.first().waitFor();
  assert.equal(await cards.count(),4);
  const decode=async region=>region.locator('svg image').first().evaluate(async node=>{
    const img=new Image();
    img.src=node.getAttribute('href');
    await Promise.race([img.decode(), new Promise((_,reject)=>setTimeout(()=>reject(new Error('Image decode timed out')),8000))]);
    return img.naturalWidth;
  });
  assert.ok(await decode(cards.first())>=800);
  for(const width of [1366,1440,1280,768,320,390]) {
    await checkLayout(student,'course-library',width,width<900?844:768);
    const first=await cards.nth(0).boundingBox();
    const second=await cards.nth(1).boundingBox();
    if(width===320) assert.ok(second.y>first.y);
    else assert.equal(first.y,second.y);
    if(width>=1280)assert.equal((await cards.last().boundingBox()).y,first.y);
  }
  stage='search';
  const search=student.getByPlaceholder('搜索课程、教师或班级');
  await search.fill('不存在的课程');
  await student.getByText('没有匹配的课程').waitFor();
  await search.fill(list[0].teacher);
  await cards.first().waitFor();
  assert.equal(await cards.count(),list.filter(c=>c.teacher===list[0].teacher).length);
  await search.fill('Python');
  await student.waitForURL(url=>url.searchParams.get('q')==='Python');
  await cards.first().press('Enter');
  const tab=label=>student.locator('main').getByRole('button',{name:label,exact:true});
  stage='course detail';
  await student.getByRole('heading',{name:'课程目录'}).waitFor();
  assert.ok(await decode(student.locator('main section h2').first())>=300);
  for(const w of [320,390,1366])await checkLayout(student,'course-space',w,w<900?844:768);
  await tab('作业').click();
  await student.getByRole('heading',{name:'课程作业'}).waitFor();
  await tab('考试').click();
  await student.getByRole('heading',{name:'课程考试'}).waitFor();
  await tab('图谱').click();
  assert.equal(await student.locator('main a[href*="view=path"]').count(),1);
  stage='reader round trip';
  await tab('资料').click();
  await student.locator('main a[href*="material_id="]').first().click();
  await student.getByRole('dialog').waitFor();
  await student.keyboard.press('Escape');
  await student.waitForURL(url=>url.pathname==='/student/courses'&&url.searchParams.get('course_id')==='1');
  await student.getByRole('link',{name:'返回我的课程'}).click();
  await cards.first().waitFor();
  assert.equal(await search.inputValue(),'Python');
  stage='invalid deep link';
  await student.goto('/student/courses?course_id=9999');
  await student.getByText(/该课程已不可用/).first().waitFor();
  assert.equal(await student.getByRole('heading',{name:'课程目录'}).count(),0);
  assert.deepEqual(errors,[]);
  console.log('Course summaries, role guards, grid, search, details, reader return and invalid course OK');
}).catch(e=>{
  console.error(stage,e.name,e.stack?.split('\n').find(l=>l.includes('course-catalog-smoke.cjs')));
  process.exitCode=1;
});
