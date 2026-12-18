import { and,eq,inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { studentCourseIds } from '@/lib/course-access';
import type { GeneratedQuestion } from '@/lib/ai/contracts';
import { getDb,saveDb } from '@/storage/database/db';
import { knowledgeMasteryLog,errorBook,knowledgePoint } from '@/storage/database/shared/schema';
import { gradeObjectiveQuestion } from '@/lib/objective-grading';

interface Practice {
  studentId:number;
  knowledge_point_id:number;
  questions:GeneratedQuestion[];
  createdAt:number;
}

const ttl=30*60*1000;
const g=globalThis as unknown as {__TL_PRACTICE_STORE?:Map<string,Practice>};
const store=g.__TL_PRACTICE_STORE??=new Map<string,Practice>();

export function practiceTopic(studentId:number,id:number) {
  return getDb().select().from(knowledgePoint).where(and(eq(knowledgePoint.id,id),
    inArray(knowledgePoint.course_id,studentCourseIds(studentId)))).get();
}

export function savePractice(studentId:number,kpId:number,questions:GeneratedQuestion[]) {
  const now=Date.now();
  for(const [id,p] of store)if(now-p.createdAt>=ttl)store.delete(id);
  const id=randomUUID();
  store.set(id,{studentId,knowledge_point_id:kpId,questions,createdAt:now});
  return id;
}

type Answer={index:number;student_answer:string};

export function submitPractice(studentId:number,id:string,answers:Answer[]) {
  const practice=store.get(id);
  if(!practice || Date.now()-practice.createdAt>=ttl) {
    store.delete(id);
    return {status:404,error:'练习不存在或已过期，请重新生成'} as const;
  }
  const kpId=practice.knowledge_point_id;
  if(practice.studentId!==studentId || !practiceTopic(studentId,kpId)){
    return {status:403,error:'无权提交该练习'} as const;
  }
  const {questions}=practice;
  const byIndex=new Map(answers.map(a=>[a.index,a.student_answer]));
  if(answers.length!==questions.length || questions.some((q,i)=>!q.options?.[byIndex.get(i)??''])){
    return {status:400,error:'请检查每道题的选项'} as const;
  }
  const results=questions.map((q,index)=>{
    const grade=gradeObjectiveQuestion(q.question_type,q.answer,byIndex.get(index)!,q.default_score);
    if(!grade)throw new Error('练习题型无法判分');
    return {index,total_score:grade.total_score,full_score:q.default_score,is_correct:grade.is_correct,
      comment:grade.comment,correct_answer:q.answer,analysis:q.analysis};
  });
  const wrong=results.filter(r=>!r.is_correct);
  const correct=results.length-wrong.length;
  const rate=Math.round(correct/results.length*100);
  const today=new Date().toISOString().slice(0,10);
  const next=new Date(Date.now()+86400000).toISOString();
  getDb().transaction(tx=>{
    for(const r of wrong){
      const q=questions[r.index];
      const options=Object.entries(q.options??{}).map(([k,v])=>k+'. '+v);
      tx.insert(errorBook).values({
        student_id:studentId,knowledge_point_id:kpId,content:[q.content,...options].join('\n'),
        student_answer:byIndex.get(r.index),correct_answer:r.correct_answer,error_type:'practice',
        error_analysis:r.analysis,review_status:'pending',next_review_at:next,review_count:0,
      }).run();
    }
    const row=tx.select().from(knowledgeMasteryLog).where(and(eq(knowledgeMasteryLog.student_id,studentId),
      eq(knowledgeMasteryLog.knowledge_point_id,kpId))).get();
    if(row){
      tx.update(knowledgeMasteryLog).set({mastery_rate:Math.round((row.mastery_rate??0)*0.7+rate*0.3),recorded_at:today})
        .where(eq(knowledgeMasteryLog.id,row.id)).run();
    } else {
      tx.insert(knowledgeMasteryLog).values({student_id:studentId,knowledge_point_id:kpId,
        mastery_rate:rate,error_count:0,recorded_at:today}).run();
    }
  });
  // 进程内事务已提交，磁盘保存失败也不能再次累计掌握度。
  store.delete(id);
  saveDb();
  return {status:200,data:{results,correct_count:correct,total:results.length,score_percent:rate,mastery_updated:true}} as const;
}
