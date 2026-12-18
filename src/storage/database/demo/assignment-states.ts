import { gradeObjectiveQuestion, isObjectiveType } from '../../../lib/objective-grading';
import { courseRoster } from '../../../services/assignment-roster';
import { getDb } from '../db';
import { answer, assignment, gradingTask, peerReview, question } from '../shared/schema';
import type { DemoContext } from './context';

// 两列模板分别属于教师 1 和 2。新作业 ID 只由教师编号及场景编号确定。
const scenarios = [
  [1, 'draft', 15, 24, '综合练习备课稿'],
  [2, 'scheduled', 17, 20, '课前预习'],
  [3, 'open', 1, 7, '随堂巩固'],
  [4, 'saved', 3, 5, '阶段自查'],
  [5, 'returned', 9, 11, '订正与重做'],
  [6, 'pending', 10, 12, '实验思考题'],
  [7, 'failed', 14, 19, '综合案例分析'],
  [8, 'partial', 16, 22, '分步推演'],
  [9, 'review', 2, 8, '开放题复核'],
  [10, 'ready', 4, 6, '阶段测评'],
  [11, 'published', 1, 5, '单元反馈'],
  [12, 'expired', 18, 21, '限时训练'],
  [13, 'blind', 13, 23, '匿名互评'],
  [14, 'late', 3, 7, '补交练习'],
  [15, 'named', 15, 24, '实名互评'],
] as const;

type State = typeof scenarios[number][1];
type Question = typeof question.$inferSelect;
type Problem = { item:Question; points:number };
type GradeStatus = 'completed'|'pending'|'processing'|'failed'|'superseded';

function statusFor(state:State, subjectiveIndex:number):GradeStatus {
  if (state==='returned') return 'superseded';
  // 正式提交即自动批客观题，只有主观题会停留在人工处理阶段。
  if (subjectiveIndex<0) return 'completed';
  if (state==='pending') return 'pending';
  if (state==='failed') return 'failed';
  if (state==='partial' && subjectiveIndex>0) return subjectiveIndex===1 ? 'processing' : 'pending';
  return 'completed';
}

function sample(item:Question, state:State, studentId:number, position:number) {
  if (state==='returned' && item.question_type==='code') return '';
  if (item.question_type==='single_choice' && state!=='published' && (position+studentId)%5===0) {
    return item.answer==='A' ? 'B' : 'A';
  }
  if (studentId!==3 && item.question_type==='short_answer') {
    const first = item.answer.split(/[。；]/)[0].trim();
    if (first.length>=6 && first.length<item.answer.length/2) return first;
  }
  return item.question_type==='multiple_choice'
    ? item.answer.replace(/[,，\s]/g,'').split('').join(',') : item.answer;
}

function submission(ctx:DemoContext, assignmentId:number, state:State, studentId:number, paper:Problem[]) {
  const db = getDb();
  const saved = state==='saved';
  const returned = state==='returned';
  const submitted = state==='partial' ? new Date(ctx.now-120_000).toISOString() :
    ctx.at(-2,studentId===3 ? '14:10' : '14:35');
  const completed = state==='partial' ? new Date(ctx.now-60_000).toISOString() : ctx.at(-2,'15:10');
  const rows = (saved ? paper.slice(0,3) : paper).map(({item},i)=>({
    assignment_id:assignmentId, student_id:studentId, question_id:item.id,
    student_answer:sample(item,state,studentId,i), created_at:submitted,
    is_submitted:!saved && !returned, submitted_at:saved ? null : submitted,
    returned, returned_at:returned ? ctx.at(-1,'09:30') : null,
    return_comment:returned ? '编程题缺少实现，请补充代码并给出一个边界测试。' : null,
  }));
  const inserted = db.insert(answer).values(rows).returning({id:answer.id,question:answer.question_id}).all();
  if (saved) return;
  const answerByQuestion = new Map(inserted.map(row=>[row.question,row.id]));
  let subjectiveIndex=0;
  const grades = paper.map(({item,points},i):typeof gradingTask.$inferInsert=>{
    const row=rows[i];
    const objective=gradeObjectiveQuestion(item.question_type,item.answer,row.student_answer,points);
    const index=objective ? -1 : subjectiveIndex++;
    const status=statusFor(state,index);
    const common = {
      answer_id:answerByQuestion.get(item.id)!, assignment_id:assignmentId, student_id:studentId,
      question_id:item.id, question_type:item.question_type, knowledge_point_id:item.knowledge_point_id,
      full_score:points, student_answer:row.student_answer, reference_answer:item.answer,
      created_at:submitted, status,
    };
    if (status==='failed') return {...common, retry_count:3, max_retries:3,
      error_message:'模拟批改超时，已达到重试上限，请教师复核。'};
    if (status==='pending' || status==='processing') return common;
    const correct=row.student_answer===item.answer;
    const ratio=correct ? 1 : row.student_answer ? 0.5 : 0;
    const score=objective?.total_score ?? Math.round(points*ratio);
    const override=state==='ready' && index===0;
    return {
      ...common, completed_at:completed, total_score:score,
      dimension_scores:objective?.dimension_scores ?? {
        knowledge_accuracy:ratio*100, logic_completeness:ratio*100,
        expression_clarity:ratio*100, expansion:0,
      },
      error_type:score===points ? null : !row.student_answer ? 'empty' : 'knowledge',
      overall_comment:objective?.comment ?? (correct ? '主要步骤齐全。' : row.student_answer ? '还需要补充推导过程。' : '未作答。'),
      teacher_override_score:override ? Math.max(0,score-1) : null,
      teacher_override_comment:override ? '主要结论正确，需补充一个具体例子说明，复核扣 1 分。' : null,
    };
  });
  db.insert(gradingTask).values(grades).run();
}

export function assignmentStates(ctx:DemoContext):void {
  const db=getDb();
  const templates=new Map(db.select().from(assignment).all().map(row=>[row.id,row]));
  const bank=new Map(db.select().from(question).all().map(row=>[row.id,row]));
  for (const teacher of [1,2]) {
    for (const [suffix,state,first,second,label] of scenarios) {
      const id=teacher*100+suffix;
      const source=templates.get(teacher===1 ? first : second);
      if (!source || source.teacher_id!==teacher || templates.has(id) || !Array.isArray(source.question_ids)) {
        throw Error('演示作业模板或编号不匹配：'+id);
      }
      const peer = state==='blind' || state==='named';
      const roster=courseRoster(teacher,source.course_id);
      if (!roster.some(s=>s.id===3) || (peer && !roster.some(s=>s.id===4))) throw Error('演示作业缺少选课学生：'+id);
      const ids=source.question_ids as number[];
      const scores=source.question_scores as Record<number,number>;
      const paper=ids.map(qid=>{
        const item=bank.get(qid);
        if (!item || item.course_id!==source.course_id || !(scores?.[qid]>0)) throw Error('演示作业题目不匹配：'+id);
        return {item,points:scores[qid]};
      });
      const subjective=paper.filter(({item})=>!isObjectiveType(item.question_type));
      if (ids.length<20 || ids.length>30 || new Set(ids).size!==ids.length || subjective.length<3 ||
          paper.reduce((sum,q)=>sum+q.points,0)!==100) throw Error('演示作业题量或分值异常：'+id);
      const future=state==='scheduled' || state==='draft';
      const closed=state==='expired' || state==='published' || state==='late';
      db.insert(assignment).values({
        id,teacher_id:teacher,course_id:source.course_id,
        title:source.title.split('：').at(-1)+' · '+label,description:source.description,
        question_ids:ids,question_scores:scores,total_score:100,has_subjective:true,
        status:state==='draft'?'draft':closed?'closed':'published',
        start_time:ctx.at(future?2:-4,'08:00'),end_time:ctx.at(future?6:closed?-1:2,'20:00'),
        created_at:ctx.at(-5,'10:'+String(suffix).padStart(2,'0')),
        grades_published:state==='published',allow_resubmit:state==='late',
        review_mode:state==='review'?'teacher_review':'auto',
        peer_review:peer ? {enabled:true,count:1,reveal_name:state==='named'} : null,
      }).run();
      if (future || state==='open' || state==='expired' || state==='late') continue;
      submission(ctx,id,state,3,paper);
      if (!peer) continue;
      submission(ctx,id,state,4,paper);
      // 双人互评。匿名组保留学生 3 的待办，实名组双方已完成，互评从不改动正式分数。
      for (const reviewer of state==='blind' ? [4] : [4,3]) {
        db.insert(peerReview).values(subjective.map(({item,points})=>({
          assignment_id:id,question_id:item.id,reviewer_id:reviewer,reviewee_id:reviewer===3?4:3,
          total_score:reviewer===3 ? Math.max(0,points-1) : points,
          comment:item.question_type==='code' ? '建议再展示一个边界输入的运行结果。' : '主要思路清楚，可以补充例子说明适用条件。',
          status:'completed',created_at:ctx.at(-1,reviewer===4?'13:10':'14:20'),
        }))).run();
      }
    }
  }
}
