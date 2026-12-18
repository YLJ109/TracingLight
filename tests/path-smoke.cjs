// Run after pnpm build. Only the practice provider failure is simulated.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {smoke}=require('./desktop-smoke.cjs');

const roster=new Map();
async function prepare(file) {
  const SQL=await require('sql.js')();
  const db=new SQL.Database(fs.readFileSync(file));
  try {
    db.run(`UPDATE knowledge_mastery_log SET mastery_rate=45 WHERE student_id=3 AND knowledge_point_id IN (1,3);
      INSERT INTO knowledge_point(id,course_id,name) VALUES (9101,1,'未分组测试知识点');
      INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score)
      VALUES(9101,1,9101,'short_answer','easy','示例','示例',25);
      INSERT INTO answer(id,assignment_id,student_id,question_id,is_submitted)
      VALUES (9101,1,3,9101,1),(9102,13,3,9101,1);
      INSERT INTO grading_task(answer_id,assignment_id,student_id,question_id,knowledge_point_id,full_score,total_score,teacher_override_score,question_type,status)
      VALUES(9101,1,3,9101,9101,25,5,20,'short_answer','completed'),
            (9102,13,3,9101,9101,25,0,NULL,'short_answer','completed');
      INSERT INTO knowledge_graph_edge(from_node_id,to_node_id,relation_type)
      SELECT x.id,y.id,'prerequisite' FROM knowledge_graph_node x CROSS JOIN knowledge_graph_node y
      WHERE x.course_id=1 AND y.course_id=2 AND x.is_leaf AND y.is_leaf LIMIT 1;`);
    for (const [course,n] of db.exec('SELECT course_id,count(*) FROM knowledge_point GROUP BY course_id')[0].values) {
      roster.set(course,n);
    }
    fs.writeFileSync(file,db.export());
  } finally { db.close(); }
}

let stage='login';
smoke(async ({browser,baseURL,loginRole})=>{
  const errors=[];
  assert.equal((await fetch(baseURL+'/api/student/knowledge-graph?course_id=1')).status,401);
  const page=await loginRole(browser,baseURL,'student',errors);
  const course='/student/knowledge-graph?view=path&course_id=1&focus_kp=4';
  const list=page.getByRole('region',{name:'学习路径'});
  const steps=list.getByRole('listitem');
  const button=name=>page.getByRole('button',{name,exact:true}).first();
  stage='course graph';
  await page.goto(course);
  await list.getByText('学习目标 · 循环结构').waitFor();
  const {data}=await (await page.request.get('/api/student/knowledge-graph?course_id=1')).json();
  const topics=data.nodes.filter(n=>n.is_leaf);
  assert.equal(topics.length,roster.get(1));
  assert.equal(topics.find(n=>n.knowledge_point_id===9101).mastery,80);
  for (const [courseId, count] of roster) {
    const response=await (await page.request.get('/api/student/knowledge-graph?course_id='+courseId)).json();
    assert.equal(response.data.course.id,courseId);
    assert.equal(response.data.nodes.filter(n=>n.is_leaf).length,count);
    assert.ok(response.data.nodes.every(n=>n.course_id===courseId));
  }
  const ids=new Set(topics.map(n=>n.id));
  const prerequisites=data.edges.filter(e=>e.type==='prerequisite');
  assert.ok(prerequisites.length>0 && prerequisites.every(e=>ids.has(e.source)&&ids.has(e.target)));
  assert.equal(await steps.count(),topics.length);
  await steps.nth(0).getByText('变量与数据类型',{exact:true}).waitFor();
  await steps.nth(1).getByText('流程控制',{exact:true}).waitFor();
  await steps.nth(2).getByText('循环结构',{exact:true}).waitFor();
  await list.getByText('未分组测试知识点',{exact:true}).waitFor();
  stage='responsive';
  for(const [width,height] of [[1366,768],[1280,720],[1440,900],[390,844],[320,640]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(()=>document.fonts.ready);
    assert.ok(await list.evaluate(node=>node.scrollWidth<=node.clientWidth && node.parentElement.parentElement.parentElement.scrollWidth<=node.parentElement.parentElement.parentElement.clientWidth+1));
    if(process.env.TL_SCREENSHOTS) await page.screenshot({path:path.join(process.env.TL_SCREENSHOTS,'learning-path-'+width+'.png'),animations:'disabled'});
  }
  stage='search and inspect';
  const search=page.getByPlaceholder('搜索知识点');
  await search.fill('此处没有结果');
  await button('清除筛选').click();
  await search.fill('流程控制');
  assert.equal(await steps.count(),1);
  await button('流程控制').click();
  await button('聚焦该节点').click();
  await page.locator('main svg [data-node]').first().waitFor();
  await page.getByRole('dialog',{name:'知识点详情'}).waitFor();
  await page.keyboard.press('Escape');
  await button('学习路径').click();
  await list.waitFor();
  stage='practice failure';
  await page.route('**/api/student/practice/generate',r=>r.fulfill({status:503,json:{error:'模拟练习失败'}}));
  await button('开始练习').click();
  await page.getByText('模拟练习失败').waitFor();
  await button('重新生成').waitFor();
  await page.keyboard.press('Escape');
  stage='material';
  await page.goto(course);
  await steps.first().getByRole('link',{name:'看材料'}).click();
  await page.waitForURL(url=>url.pathname==='/student/learn' && url.searchParams.get('material_id')==='1');
  await page.getByRole('heading',{name:'变量与数据类型',exact:true}).first().waitFor();
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Learning path, prerequisites, roster, search, details, practice failure and material OK');
},prepare).catch(e=>{
  console.error(stage,e.name,e.stack?.split('\n').find(line=>line.includes('path-smoke.cjs')));
  process.exitCode=1;
});
