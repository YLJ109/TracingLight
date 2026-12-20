const assert=require('node:assert/strict');
const {smoke}=require('./desktop-smoke.cjs');
process.env.TL_SMOKE_SCENARIOS='1';

smoke(async ({browser,baseURL,loginRole})=>{
  const errors=[];
  const teacher=await loginRole(browser,baseURL,'teacher',errors);
  const student=await loginRole(browser,baseURL,'student',errors);
  const assignments=await (await teacher.request.get('/api/teacher/assignments')).json();
  const work=assignments.data.find(row=>row.is_lab_report&&row.grades_published&&row.graded_count>0);
  assert.ok(work,'Expected a published lab with one synthetic submission');
  const studentId=work.student_stats.find(row=>row.status==='completed').studentId;
  const readStudent=async()=> (await (await student.request.get('/api/student/assignments/'+work.id)).json()).data;
  const original=await readStudent();
  assert.ok(original.grades_published);
  await teacher.goto('/teacher/assignments/'+work.id+'/grade?studentId='+studentId);
  const attachment=teacher.locator('li').filter({hasText:/实验报告\.docx/}).first();
  await attachment.getByRole('button',{name:'预览',exact:true}).click();
  const host=attachment.locator('.tl-docx-host');
  await host.locator('section.tl-docx').first().waitFor();
  for(const width of [1280,390]){
    await teacher.setViewportSize({width,height:900});
    await host.evaluate(async el=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const paper=el.querySelector('section.tl-docx');
      if(paper.getBoundingClientRect().width>el.clientWidth+2) throw new Error('Word page exceeds fit width');
    });
  }
  await attachment.getByRole('button',{name:'原始大小'}).click();
  assert.ok(await host.evaluate(el=>el.querySelector('section.tl-docx').getBoundingClientRect().width>el.clientWidth));
  await attachment.getByRole('button',{name:'适合宽度'}).click();

  const score=teacher.getByLabel('教师确认分');
  const mobileReview=teacher.getByRole('button',{name:'确认本题评分',exact:true});
  assert.ok((await mobileReview.boundingBox()).height>=44);
  const revised=Number(original.my_score)-1;
  await score.fill(String(revised));
  await teacher.getByRole('textbox',{name:'教师评语'}).fill('隔离验收评语');
  await teacher.getByRole('button',{name:'保存修改',exact:true}).click();
  await teacher.getByText('修订待公布',{exact:true}).waitFor();
  assert.deepEqual((await readStudent()).questions[0].grading,original.questions[0].grading);
  const status=await (await teacher.request.get('/api/teacher/assignments/'+work.id+'/publish-grades')).json();
  assert.equal(status.grades_published,false);
  const release=await teacher.request.post('/api/teacher/assignments/'+work.id+'/publish-grades');
  assert.equal(release.status(),200);
  const published=await readStudent();
  assert.equal(published.my_score,revised);
  assert.equal(published.questions[0].grading.teacher_comment,'隔离验收评语');
  assert.deepEqual(published.questions[0].grading.annotations,[]);
  assert.deepEqual(errors,[]);
  console.log('Fit and original size, mobile layout, pending grade and coherent publication verified.');
}).catch(error=>{console.error(error.message);process.exitCode=1;});
