import { answerProblem, serializeAnswer } from '../src/features/assignments/response/validation';
import { questionOptions } from '../src/features/assignments/question-options';
import { scoreStatus } from '../src/features/grading/score-display';
import { readAttachment } from '../src/features/learning/assistant-attachments';
import { learningDestination } from '../src/features/learning/legacy-links';
import { assignmentPhase } from '../src/lib/assignment-stats';
import { assignmentSections, hasResponse } from '../src/features/assignments/answer-progress';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTree, revealNode, toggleBranch, type GraphData } from '../src/lib/knowledge-tree';
import { reviewQueue, upcomingWork } from '../src/lib/study-queue';
import { readAssistantStream } from '../src/lib/ai/assistant-stream';
import { normalizeOptions } from '../src/lib/exam-core';

test('exam papers preserve choice keys from the teacher editor and legacy question bank', () => {
  const expected = [{key:'A',text:'原子性'},{key:'B',text:'持久性'}];
  assert.deepEqual(normalizeOptions({B:'持久性',A:' 原子性 '}),expected);
  assert.deepEqual(normalizeOptions('{"B":"持久性","A":"原子性"}'),expected);
  assert.deepEqual(normalizeOptions(['A. 原子性',{key:'B',text:'持久性'}]),expected);
  assert.deepEqual(normalizeOptions({template:{goal:'实验目标'}}),[]);
});

test('collapsed path reopens without losing children or expanding siblings', () => {
  const graph = {
    nodes: ['course','a','b','c','d'].map((id,i) => ({id,node_level:i})),
    edges: [['course','a'],['course','b'],['a','c'],['b','d'],['c','course'],['a','c'],['a','missing']]
      .map(([source,target]) => ({source,target,type:'belong_to'})),
  } as GraphData;
  const root = buildTree(graph,1)!;
  const [a,b] = root.children!;
  assert.equal(a.children,undefined);
  assert.equal(revealNode(root,'c'),true);
  assert.deepEqual(a.children?.map(node => node.id),['c']);
  assert.equal(b.children,undefined);
  toggleBranch(a);
  assert.equal(revealNode(root,'missing'),false);
  assert.equal(a.children,undefined);
  toggleBranch(a);
  assert.equal(a.children?.length,1);
});

test('review queue survives refresh without skipping a row or counting it twice', () => {
  const rows = [{id:1},{id:2},{id:3}];
  const completed = {1:'just_right'};
  const before = reviewQueue(rows,completed);
  assert.deepEqual(before,reviewQueue(rows.slice(1),completed));
  assert.equal(before.remaining[0].id,2);
  assert.equal(before.total,3);
  assert.equal(reviewQueue([],completed).remaining.length,0);
});

test('returned assignments precede due tasks and expired work is excluded', () => {
  const now = Date.parse('2026-01-01T00:00Z');
  const work = (hours:number,status='pending') => ({hours,status,is_submitted:false,end_time:new Date(now+hours*3600000).toISOString()});
  assert.deepEqual(upcomingWork([work(48),work(5),work(-1,'expired'),work(-3,'returned'),work(49)],now)
    .map(a => a.hours),[-3,5,48]);
});

async function replay(text:string) {
  const bytes = new TextEncoder().encode(text);
  const stream = new ReadableStream<Uint8Array>({start(controller) {
    for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
    controller.close();
  }});
  let content = '';
  const state = await readAssistantStream(stream,delta => { content += delta; });
  return { ...state, content };
}

test('SSE reader preserves split UTF-8 characters, CRLF and final frame without newline', async () => {
  const state = await replay('data: {"session_id":9}\r\n\r\ndata:{"delta":"溯光"}\n\ndata: {"done":true}');
  assert.deepEqual(state,{sessionId:9,gotDelta:true,content:'溯光',error:null});
});

test('SSE reader distinguishes truncation from an explicit server failure', async () => {
  const interrupted = await replay('data: {"delta":"partial"}\n\n');
  assert.equal(interrupted.content,'partial');
  assert.ok(interrupted.error);
  const failed = await replay('data: {"error":"quota"}\n\n');
  assert.equal(failed.error,'quota');
  assert.equal(failed.gotDelta,false);
});

test('window exams start the personal timer on entry and enforce the close boundary', async () => {
  const { computeDeadline, canStart } = await import('../src/lib/exam-core');
  const exam = { time_mode:'window', start_at:'2026-12-15T01:00:00Z', end_at:'2026-12-15T05:00:00Z', duration:60 };
  assert.equal(computeDeadline(exam, Date.parse('2026-12-15T03:00:00Z')).deadline, '2026-12-15T04:00:00.000Z');
  assert.equal(computeDeadline(exam, Date.parse('2026-12-15T04:45:00Z')).deadline, '2026-12-15T05:00:00.000Z');
  assert.equal(canStart(exam, Date.parse(exam.end_at)).ok,false);
  assert.equal(canStart({ ...exam, start_at:'invalid' }, Date.parse(exam.start_at)).ok,false);
});

test('prioritizes pending check-ins and moves signed or expired sessions to history', async () => {
  const {attendanceRows}=await import('../src/lib/classroom');
  const rows=[{id:1,endsAt:10,signedAt:null},{id:2,endsAt:20,signedAt:8},{id:3,endsAt:11,signedAt:null}];
  const {pending,history}=attendanceRows(rows,10);
  assert.deepEqual(pending,[rows[2]]);
  assert.deepEqual(history,rows.slice(0,2));
  assert.deepEqual(attendanceRows(rows,11).pending,[]);
});

test('group submissions display once without dropping students or merging equal responses', async () => {
  const {teamResults}=await import('../src/lib/classroom');
  const people=[2,1,1,3].map((team,i)=>({studentId:i,name:String(i),team,points:0,response:team===3?null:'same'}));
  assert.deepEqual(teamResults(people).map(g=>[g.team,g.students.length,g.response]),[[1,2,'same'],[2,1,'same'],[3,1,null]]);
});

test('assignment navigator follows published order and ignores empty editor shells',()=>{
  const questions = ['short_answer','single_choice','judgment','attachment'].map((question_type,id)=>({id,question_type}));
  const sections = assignmentSections(questions);
  assert.deepEqual(sections.map(section=>section.items.length),[1,2,1]);
  assert.deepEqual(sections.flatMap(section=>section.items),questions);
  assert.equal(hasResponse('judgment','0'),true);
  assert.equal(hasResponse('short_answer','<p>&nbsp;<br></p>'),false);
  assert.equal(hasResponse('short_answer','<p>text</p>'),true);
  assert.equal(hasResponse('attachment','{ "template":{"intro":" "}, "files":[] }'),false);
  assert.equal(hasResponse('attachment','{"files":[{}]}'),true);
  assert.equal(hasResponse('attachment','{"template":{"intro":"text"}}'),true);
  assert.equal(hasResponse('attachment','{'),false);
});

test('teacher status follows the server window without mutating publication state',()=>{
  const work = {status:'published',start_time:'2025-01-01T00:00:00Z',end_time:'2025-01-02T00:00:00Z'};
  assert.equal(assignmentPhase(work,Date.parse(work.start_time)-1),'scheduled');
  assert.equal(assignmentPhase(work,Date.parse(work.end_time)),'published');
  assert.equal(assignmentPhase(work,Date.parse(work.end_time)+1),'closed');
  assert.equal(assignmentPhase({...work,status:'draft'},0),'draft');
  assert.equal(assignmentPhase({...work,status:'closed'},Date.parse(work.start_time)),'closed');
});

test('legacy links preserve material targets and repeated parameters without changing the destination',()=>{
  const target=new URL(learningDestination({
    course_id:'2',material_id:'31',knowledge_point_id:'5',tag:['a&b','图谱'],empty:undefined,
  }),'http://localhost');
  assert.equal(target.pathname,'/student/learn');
  assert.deepEqual(target.searchParams.getAll('tag'),['a&b','图谱']);
  assert.equal(target.searchParams.get('course_id'),'2');
  assert.equal(target.searchParams.get('material_id'),'31');
  assert.equal(target.searchParams.get('knowledge_point_id'),'5');
  assert.equal(learningDestination({tab:'old',aid:'1'},true),'/student/notifications?tab=announcement&aid=1');
  assert.equal(learningDestination({}),'/student/learn');
});

test('conversation attachment reader accepts text and rejects oversized or unsupported files',async()=>{
  const note=await readAttachment(new File(['demo'],'lesson.md'));
  assert.equal(note.type,'file');
  assert.equal(note.size,4);
  await assert.rejects(()=>readAttachment(new File(['x'.repeat(512*1024+1)],'large.txt')),/512KB/);
  await assert.rejects(()=>readAttachment(new File(['synthetic'],'lesson.bin')),/不支持/);
});

test('options keep published keys across legacy arrays, maps and JSON',()=>{
  const expected=[{key:'A',text:'first'},{key:'B',text:'second'}];
  assert.deepEqual(questionOptions(['A. first','B、second']),expected);
  assert.deepEqual(questionOptions({B:'second',A:'first'}),expected);
  assert.deepEqual(questionOptions(JSON.stringify([{label:'A',text:'first'},{key:'B',text:'second'}])),expected);
  assert.deepEqual(questionOptions({template:{purpose:'report'}}),[]);
  assert.deepEqual(questionOptions('not JSON'),[]);
});

test('response limits use plain text and option counts without changing stored attachment JSON',()=>{
  for(const question_type of ['multi_choice','multiple_choice']) {
    const q={question_type,min_select:2,max_select:3};
    assert.match(answerProblem(q,'B')!,/至少选择 2 项/);
    assert.equal(answerProblem(q,'C,A'),undefined);
    assert.match(answerProblem(q,'A,B,C,D')!,/最多选择 3 项/);
  }
  const q={question_type:'short_answer',min_chars:2,max_chars:4};
  assert.match(answerProblem(q,'<b>甲</b>')!,/至少填写 2 字/);
  assert.equal(answerProblem(q,'<b>甲乙</b>'),undefined);
  assert.match(answerProblem(q,'<p>一二三四五</p>')!,/最多填写 4 字/);
  const raw=JSON.stringify({files:[],template:{purpose:'<test>'}});
  assert.equal(serializeAnswer('attachment',raw),raw);
  assert.equal(serializeAnswer('fill_blank','a < b'),'a < b');
});

test('teacher and student use the same partial credit label on both sides of 60 percent',()=>{
  assert.equal(scoreStatus(0,10).label,'零分');
  for(const score of [0.5,6,9.5])assert.equal(scoreStatus(score,10).label,'部分得分');
  assert.equal(scoreStatus(10,10).label,'满分');
});
