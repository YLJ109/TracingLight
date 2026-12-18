import { getDb } from '../db';
import { answer, gradingTask, errorBook, knowledgeMasteryLog } from '../shared/schema';
import { gradeObjectiveQuestion } from '../../../lib/objective-grading';
import type { Task } from './assessments';
import type { DemoContext } from './context';
import type { Item } from './types';

function attempt(q: Item, chance: number, ctx: DemoContext) {
  if (ctx.random() < chance) return q.answer;
  if (q.question_type === 'judgment') return q.answer === '正确' ? '错误' : '正确';
  if (q.question_type === 'single_choice') {
    const choices = q.options!.map((_,i)=>String.fromCharCode(65+i)).filter(x=>x!==q.answer);
    return choices[ctx.int(0,choices.length-1)];
  }
  if (q.question_type === 'multiple_choice') return q.answer.slice(0,-1);
  if (q.question_type === 'fill_blank' && /^\d{1,6}$/.test(q.answer)) return String(Number(q.answer)+1);
  // 简答只写到第一个要点，代码题只写到首段；没有可分割内容时保留空答。
  if (q.question_type === 'short_answer' || q.question_type === 'code') {
    const first = q.answer.split(q.question_type === 'code' ? /\n/ : /[。；，]/)[0].trim();
    if (first.length >= 5 && first.length < q.answer.length * 0.75) return first;
  }
  return '';
}

function evaluate(q:Item, text:string, full:number) {
  const result = gradeObjectiveQuestion(q.question_type,q.answer,text,full);
  if (result) return result;
  const ratio = text === q.answer ? 1 : text ? 0.4 : 0;
  const score = Math.round(full * ratio);
  return {
    total_score: score,
    comment: text ? (ratio===1 ? '主要步骤齐全。' : '只完成了部分步骤。') : '未作答。',
    dimension_scores: { knowledge_accuracy: ratio*100, logic_completeness: ratio*100,
      expression_clarity: ratio*100, expansion: 0 },
  };
}

export function progress(ctx:DemoContext, tasks:Task[], bank:Item[]) {
  const db = getDb();
  const byId = new Map(bank.map(q=>[q.id,q]));
  const records = new Map<string,{student_id:number;knowledge_point_id:number;points:number;full:number;error_count:number;recorded_at:string}>();
  let nextId = 0;
  for (const task of tasks) {
    if (Date.parse(task.start_time) > ctx.now) continue;
    for (const student of task.roster) {
      // 第三次作业保留待交和已交两种进度，未公布的结果不进入学情或错题本。
      if (!task.grades_published && (student.id===3 || (student.id+task.id)%3!==0)) continue;
      const level = student.student_level;
      const accuracy = (level==='top' ? 0.89 : level==='weak' ? 0.52 : 0.72) + ctx.random()*0.1-0.05;
      const submitted = Date.parse(task.start_time) + ctx.int(1,task.grades_published?4:2)*86400000
        + ctx.int(1,12)*3600000 + ctx.int(0,59)*60000;
      const submitted_at = new Date(submitted).toISOString();
      const completed_at = new Date(submitted + ctx.int(15,180)*60000).toISOString();
      if (submitted > Date.parse(task.end_time) || Date.parse(completed_at)>ctx.now) throw Error('作答时间异常');
      const answers: (typeof answer.$inferInsert)[] = [];
      const grades: (typeof gradingTask.$inferInsert)[] = [];
      const errors: (typeof errorBook.$inferInsert)[] = [];
      for (const qid of task.question_ids) {
        const q = byId.get(qid)!;
        const full_score = task.question_scores[qid];
        const difficulty = q.difficulty==='easy' ? 0.08 : q.difficulty==='hard' ? -0.16 : 0;
        const student_answer = attempt(q,accuracy+difficulty,ctx);
        const result = evaluate(q,student_answer,full_score);
        const id = ++nextId;
        const common = {assignment_id:task.id,student_id:student.id,question_id:qid,student_answer};
        const missed = result.total_score < full_score;
        const error_type = !student_answer?'empty':q.question_type==='code'?'logic':'knowledge';
        answers.push({id,...common,is_submitted:true,submitted_at,created_at:submitted_at});
        grades.push({id,answer_id:id,...common,question_type:q.question_type,knowledge_point_id:q.knowledge_point_id,
          full_score,reference_answer:q.answer,total_score:result.total_score,dimension_scores:result.dimension_scores,
          status:'completed',created_at:submitted_at,completed_at,
          error_type:missed?error_type:null,overall_comment:result.comment,
          annotations:[{type:'comment',content:'解题思路',comment:q.analysis,point_deduction:full_score-result.total_score}],
        });
        if (!task.grades_published) continue;
        const key = student.id + ':' + q.knowledge_point_id;
        const row = records.get(key) ?? {student_id:student.id,knowledge_point_id:q.knowledge_point_id,
          points:0,full:0,error_count:0,recorded_at:completed_at};
        row.points += result.total_score;
        row.full += full_score;
        if (row.recorded_at < completed_at) row.recorded_at = completed_at;
        records.set(key,row);
        if (missed) {
          row.error_count++;
          errors.push({...common,knowledge_point_id:q.knowledge_point_id,grading_task_id:id,
            correct_answer:q.answer,content:q.content,error_type,error_analysis:q.analysis,
            review_status:'pending',created_at:completed_at,next_review_at:ctx.at(ctx.int(0,6),'08:00')});
        }
      }
      db.insert(answer).values(answers).run();
      db.insert(gradingTask).values(grades).run();
      if (errors.length) db.insert(errorBook).values(errors).run();
    }
  }
  const mastery = Array.from(records.values(),({points,full,...row})=>({...row,mastery_rate: Math.round(100*points/full)}));
  for (let i=0; i<mastery.length; i+=100) db.insert(knowledgeMasteryLog).values(mastery.slice(i,i+100)).run();
  return nextId;
}
