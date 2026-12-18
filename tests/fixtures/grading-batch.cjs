// Fixed before evaluating. Each pair is an isolated, invented submission and its rubric score out of ten.
// Only the explicitly opted-in live test imports this module. Never read a user's answers here.
const tasks = [
  ['short_answer', '队列', '说明普通队列的顺序（4分）、入队位置（3分）和出队位置（3分）。只计明确给出的要点。',
    '先进先出。队尾入队，队首出队。', [
      ['队列先进先出，在尾部添加，在头部取出。',10],['FIFO，从队尾插入，从队头删除。',10],
      ['按先进先出处理，元素入队在队尾。',7],['按先进先出的次序处理。',4],
      ['后进先出，从队头插入，从队尾删除。',0],['这门课程讲了许多数据结构。',0],
    ]],
  ['short_answer','二分查找','写出经典二分查找对数组的前提（4分）、每次比较后对区间的处理（3分）、最坏时间复杂度（3分）。只计明确给出的要点。',
    '数组有序；比较中点后将待查区间缩小一半；最坏 O(log n)。', [
      ['有序数组上比较中间值，每轮排除一半，最坏对数时间。',10],['先保证数组排好序，再比较中点，逐次折半，最坏 O(log n)。',10],
      ['需要排序好的数组，最坏是 O(log n)。',7],['数组必须有序。',4],
      ['无序数组也行，每次移到下一个，最坏 O(n)。',0],['我打算使用散列表来保存数据。',0],
    ]],
  ['programming','列表切片','用 Python 写 first_two(xs)，返回前两项组成的列表（5分），不足两项时返回所有项（3分），不修改输入（2分）。完全无关不给分。',
    'def first_two(xs): return xs[:2]', [
      ['def first_two(xs): return xs[:2]',10],['def first_two(xs): return list(xs)[:2]',10],
      ['def first_two(xs): return [xs[0], xs[1]]',7],['def first_two(xs): return [xs.pop(0),xs.pop(0)]',5],
      ['def first_two(xs): return 42',0],['def first_two(xs): return "unrelated"',0],
    ]],
  ['programming','条件分支','写 Python 函数 safe_div(a,b)。非零除数要返回浮点除法结果（6分），除数为零要返回 None（4分）。只按功能计分。',
    'def safe_div(a,b): return a/b if b else None', [
      ['def safe_div(a,b): return a / b if b != 0 else None',10],['def safe_div(a,b):\n    if b == 0: return None\n    return a / b',10],
      ['def safe_div(a,b): return a / b',6],['def safe_div(a,b): return None if b == 0 else a + b',4],
      ['def safe_div(a,b): return "hello"',0],['def safe_div(a,b): return [a,b]',0],
    ]],
];

async function evaluateBatch(db,{receipts,verify,output,classroom=false}) {
  const {enqueueGrading,processGradingJobs,readGradingJob}=require('../../src/modules/jobs/grading-jobs.ts');
  const rows=q=>db.exec(q)[0]?.values??[];
  const ids=tasks.map((_,i)=>i+10);
  for(const [i,[kind,topic,question,reference]] of tasks.entries()){
    db.run('INSERT INTO knowledge_point(id,course_id,name) VALUES(?,1,?)',[ids[i],topic]);
    db.run('INSERT INTO question(id,course_id,knowledge_point_id,question_type,difficulty,content,answer,default_score,source) VALUES(?,1,?,?,?, ?,?,10,?)',
      [ids[i],ids[i],kind,'easy',question,reference,'manual']);
  }
  const papers=classroom?[[0,2],[1,3]]:[[0,1,2,3]];
  const students=classroom?30:6;
  const expected=students*papers[0].length;
  // Test prices only. The application takes rates from the administrator.
  db.run("INSERT INTO system_config(key,value) VALUES ('rate_model','deepseek-flash'),('rate_input','2'),('rate_cached_input','0.04'),('rate_output','8')");
  for(const [i,questions] of papers.entries()){
    db.run('INSERT INTO assignment(id,course_id,teacher_id,title,question_ids,status,start_time,end_time) SELECT ?,course_id,teacher_id,title,?,status,start_time,end_time FROM assignment WHERE id=1',[2+i,JSON.stringify(questions.map(j=>ids[j]))]);
  }
  const sample=i=>Math.floor(i/papers.length)%6;
  const jobs=[];
  for(let i=0;i<students;i++){
    db.run("INSERT INTO user(id,username,real_name,role,class_id) VALUES(?,?,?,'student',1)",[10+i,'case-'+i,'Synthetic']);
    const paper=i%papers.length;
    for(const j of papers[paper]){
      db.run('INSERT INTO answer(assignment_id,student_id,question_id,student_answer,is_submitted,submitted_at) VALUES(?,?,?,?,1,CURRENT_TIMESTAMP)',[2+paper,10+i,ids[j],tasks[j][4][sample(i)][0]]);
    }
    jobs.push(enqueueGrading(1,2+paper,10+i).id);
  }
  const start=Date.now();
  for(let i=0;i<jobs.length;i++){
    await processGradingJobs();
    output('processed='+ (i+1)+' calls='+receipts.length+' elapsed_ms='+(Date.now()-start));
    if(receipts.some(r=>[401,402,403,429].includes(r.status)))break;
  }
  const graded=rows("SELECT question_id,student_id,total_score FROM grading_task WHERE assignment_id IN (2,3) AND status='completed'");
  const good=receipts.filter(r=>r.status===200 && Number.isSafeInteger(r.input) && Number.isSafeInteger(r.output));
  const tokens=key=>good.reduce((n,r)=>n+r[key],0);
  const input=tokens('input'), generated=tokens('output');
  const cacheKnown=good.every(r=>Number.isSafeInteger(r.hit)&&r.hit>=0&&Number.isSafeInteger(r.miss)&&r.miss>=0&&r.hit+r.miss===r.input);
  const sorted=good.map(r=>r.ms).sort((a,b)=>a-b);
  const p95=sorted[Math.ceil(sorted.length*0.95)-1];
  const successes=jobs.filter(id=>readGradingJob(id)?.status==='succeeded').length;
  output(JSON.stringify({jobs:jobs.length,successes,graded:graded.length,calls:receipts.length,metered:good.length,
    input,output:generated,hit:cacheKnown?tokens('hit'):null,miss:cacheKnown?tokens('miss'):null,p95_ms:p95,elapsed_ms:Date.now()-start}));
  let within=0;
  for(const kind of ['short_answer','programming']){
    const diffs=graded.filter(([q])=>tasks[q-10][0]===kind).map(([q,s,score])=>{
      verify(Number.isFinite(score)&&score>=0&&score<=10,'score-bounds');
      const delta=score-tasks[q-10][4][sample(s-10)][1];
      if(Math.abs(delta)>2)output('outside_tolerance task='+(q-10)+' case='+(s-10)+' delta='+delta);
      return delta;
    });
    const count=diffs.filter(d=>Math.abs(d)<=2).length;
    within+=count;
    output(JSON.stringify({kind,count:diffs.length,within_two:count,exact:diffs.filter(d=>d===0).length,
      mae:diffs.length?diffs.reduce((a,b)=>a+Math.abs(b),0)/diffs.length:null}));
  }
  const [usage]=rows('SELECT count(*),sum(input),sum(output),sum(cache_hit),sum(cost) FROM model_usage');
  verify(rows('SELECT sum(grades_published) FROM assignment WHERE id IN (2,3)')[0][0]===0,'premature-release');
  verify(good.length===receipts.length && usage[0]===good.length && usage[1]===input && usage[2]===generated,'metering');
  verify(successes===students && graded.length===expected && new Set(graded.map(([q,s])=>q+':'+s)).size===expected,'completion');
  const referenceCost=(tokens('hit')*0.04+tokens('miss')*2+generated*8)/1e6;
  verify(cacheKnown && usage[3]===tokens('hit') && Math.abs(usage[4]-referenceCost)<1e-9,'cost-reconciliation');
  output('verified_peak_estimate_cny='+referenceCost.toFixed(8));
  verify(within===expected,'outside-rubric-tolerance');
}
module.exports={evaluateBatch};
