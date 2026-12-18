import { getDb } from '../db';
import { exam, examEnroll, examAttempt, examAnswer, examGrading, examAppeal, examProctorEvent,
  errorBook, knowledgeMasteryLog, question } from '../shared/schema';
import { computeDeadline } from '../../../lib/exam-core';
import { gradeObjectiveQuestion, isObjectiveType } from '../../../lib/objective-grading';
import { scoreToMastery } from '../../../lib/mastery-sync';
import type { DemoContext } from './context';

type Mode = 'manual'|'exceed'|'terminate'|'resume'|'expired';
type Question = typeof question.$inferSelect;
const minute = 60_000;
const iso = (ms:number) => new Date(ms).toISOString();

const appeals = [
  {status:'pending',reason:'请复核作答中已写出的关键步骤是否可以计分。',teacher_comment:null},
  {status:'resolved',reason:'我的解题步骤与参考解法一致，请复核这一题的得分。',teacher_comment:'复核后确认步骤完整，已更正为满分。'},
  {status:'rejected',reason:'已列出第一步的计算思路，可以再加分吗？',teacher_comment:'已有步骤已计分，剩余部分未作答，维持原分。'},
];

function response(q:Question, incorrect:boolean) {
  if (!incorrect) return q.answer;
  if (q.question_type==='single_choice') return q.answer==='A'?'B':'A';
  if (q.question_type==='multiple_choice') return q.answer.slice(0,-1);
  if (q.question_type==='judgment') return q.answer==='正确'?'错误':'正确';
  if (q.question_type==='fill_blank') return '';
  const first = q.answer.split(/[。，；、\n]/)[0].trim();
  return first && first!==q.answer ? first : q.answer.slice(0,Math.max(1,Math.floor(q.answer.length/2)));
}

/** 按交卷后的持久化格式生成模拟记录。主观待批只供教师复核，不向作业队列派发。 */
export function recordAttempt(ctx:DemoContext, paper:typeof exam.$inferSelect, entry:typeof examEnroll.$inferSelect,
  questions:Question[], scores:Record<number,number>, mode:Mode, review:'pending'|'ready'|'appeals'='pending') {
  const db = getDb();
  const common = {exam_id:paper.id,student_id:entry.student_id};
  const window = paper.time_mode==='window';
  const live = mode==='resume'||mode==='expired';
  const started = window ? ctx.now - (mode==='expired'?80:mode==='resume'?10:48)*minute
    : Date.parse(paper.start_at)+ctx.int(5,55)*1000;
  const extension = mode==='resume' && entry.student_id===3 ? 15 : 0;
  const deadline = Date.parse(computeDeadline(paper,started).deadline) + extension*minute;
  const abnormal = mode==='terminate'||mode==='exceed';
  const end = mode==='terminate' ? started + 4*minute : live ? Math.min(ctx.now,deadline)-minute
    : abnormal ? started + 26*minute : Math.min(ctx.now-2*minute,deadline-ctx.int(4,16)*minute);
  const switches = mode==='exceed'?4:mode==='terminate'?2:mode==='resume'?1:0;
  const flags = switches ? ['switch_away'] : [];
  const attempt = db.insert(examAttempt).values({
    ...common,enroll_id:entry.id,started_at:iso(started),deadline:iso(deadline),
    status:live?'in_progress':mode==='exceed'?'auto_submitted':mode==='terminate'?'terminated':'submitted',
    submitted_via:live?null:mode,submitted_at:live?null:iso(end),
    created_at:iso(started),updated_at:iso(end),face_strategy:'once',
    switch_count:switches,risk_flags:flags,risk_score:switches*20,
  }).returning().get();
  for (let n=1;n<=switches;n++) {
    db.insert(examProctorEvent).values({
      ...common,attempt_id:attempt.id,type:'switch_away',severity:n>3?'critical':n>1?'red':'warn',
      detail:{count:n},created_at:iso(started+Math.floor((end-started)*n/(switches+1))),
    }).run();
  }

  const count = live ? 6 : questions.length;
  const interval = Math.floor((end-started)/(count+1));
  const completed = Math.min(end + 45*minute, ctx.now);
  const mastery = new Map<number,{points:number;full:number;missed:number}>();
  const single = questions.findIndex(item=>item.question_type==='single_choice');
  let written = 0;
  for (const [index,q] of questions.slice(0,count).entries()) {
    const objective = isObjectiveType(q.question_type);
    const appeal = review==='appeals' && !objective ? appeals[written++] : undefined;
    // 终止样本只作答一道错选的单选题，明确区分真实零分和成绩尚未公布。
    const blank = mode==='terminate' ? index!==single
      : (live && index===5) || (abnormal && index>=Math.ceil(count*0.6));
    const incorrect = appeal ? appeal.status!=='resolved' : mode==='terminate' || index===1 || ctx.random()<0.18;
    const text = blank ? '' : response(q,incorrect);
    const saved = iso(started+(index+1)*interval);
    const answer = db.insert(examAnswer).values({
      ...common,attempt_id:attempt.id,question_id:q.id,student_answer:text,is_answered:!!text,
      marked:live && (index===2||index===5),revise_count:!blank && index===2?1:0,
      duration_ms:blank?0:interval,created_at:saved,saved_at:saved,
    }).returning({id:examAnswer.id}).get();
    if (live) continue;

    const full = scores[q.id];
    const result = gradeObjectiveQuestion(q.question_type,q.answer,text,full);
    const pending = !!text && !objective && review==='pending';
    const score = pending ? null : !text ? 0 : result?.total_score ?? (text===q.answer ? full : Math.floor(full/2));
    const missed = score!==null && score<full;
    const handledAt = appeal && appeal.status!=='pending' ? iso(Date.parse(paper.updated_at!)+85*minute) : null;
    const completedAt = pending ? null : appeal?.status==='resolved' ? handledAt : iso(objective || !text ? end : completed);
    const comment = pending ? null : !text ? '未作答。' : result?.comment ??
      (missed?'只写出部分步骤，建议补齐推导或实现。':'要点完整。');
    const topic = {question_id:q.id,knowledge_point_id:q.knowledge_point_id};
    const grade = db.insert(examGrading).values({
      ...common,...topic,answer_id:answer.id,student_answer:text,reference_answer:q.answer,
      question_type:q.question_type,full_score:full,total_score:score,
      status:pending?'pending':'completed',created_at:iso(end),completed_at:completedAt,
      teacher_override_score:appeal?.status==='resolved'?full:null,
      dimension_scores:result?.dimension_scores,overall_comment:comment,
      error_type:missed?(text?'wrong':'empty'):null,unmastered_knowledge_ids:missed?[q.knowledge_point_id]:[],
    }).returning({id:examGrading.id}).get();
    if (appeal) {
      const published = Date.parse(paper.updated_at!);
      db.insert(examAppeal).values({
        ...common,...appeal,question_id:q.id,grading_id:grade.id,created_at:iso(published+20*minute),
        handled_at:handledAt,
      }).run();
    }
    if (!paper.grades_published || score===null || !text) continue;
    if (missed) {
      db.insert(errorBook).values({
        ...common,...topic,student_answer:text,correct_answer:q.answer,content:q.content,
        error_type:'wrong',error_analysis:q.analysis,review_status:'pending',
        created_at:completedAt,next_review_at:ctx.at(0,'08:00'),
      }).run();
    }
    const row = mastery.get(q.knowledge_point_id) ?? {points:0,full:0,missed:0};
    row.points+=score;
    row.full+=full;
    if (missed) row.missed++;
    mastery.set(q.knowledge_point_id,row);
  }
  if (mastery.size) db.insert(knowledgeMasteryLog).values([...mastery].map(([knowledge_point_id,row])=>({
    student_id:entry.student_id,knowledge_point_id,mastery_rate:scoreToMastery(row.points,row.full),
    error_count:row.missed,recorded_at:iso(completed),
  }))).run();
}
