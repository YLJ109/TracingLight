import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, saveDb } from '@/storage/database/db';
import { academicSemester as semester, auditLog } from '@/storage/database/shared/schema';

const id=z.number().int().positive().safe();
const fields={
  year:z.number().int().min(1000).max(9998),
  term:z.number().int().min(1).max(4),
  start:z.iso.date(),end:z.iso.date(),current:z.boolean(),previous:id.nullable(),
};
export const semesterChange=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('create'),...fields}),
  z.strictObject({action:z.literal('edit'),id,version:id,...fields}),
  z.strictObject({action:z.literal('switch'),id,version:id,previous:id.nullable()}),
]).superRefine((input,ctx)=>{
  if(input.action==='switch') return;
  if(input.end<input.start) ctx.addIssue({code:'custom',message:'结束日期不能早于开始日期'});
  if(input.start.slice(0,4)<String(input.year)||input.end.slice(0,4)>String(input.year+1))
    ctx.addIssue({code:'custom',message:'起止日期应在所选学年的两个自然年内'});
});

const code=({year,term}:{year:number;term:number})=>[year,year+1,term].join('-');
export function listSemesters() {
  return getDb().select().from(semester).orderBy(desc(semester.current),desc(semester.start),desc(semester.id))
    .all().map(row=>({...row,code:code(row)}));
}
export type Semester=ReturnType<typeof listSemesters>[number];
export class SemesterConflict extends Error {}

export function changeSemester(admin:{userId:number;username:string},input:z.infer<typeof semesterChange>) {
  const result=getDb().transaction(tx=>{
    const previous=tx.select().from(semester).where(eq(semester.current,true)).get();
    const before=input.action==='create'?undefined:tx.select().from(semester).where(eq(semester.id,input.id)).get();
    if ((previous?.id??null)!==input.previous || (input.action!=='create' && before?.version!==input.version))
      throw new SemesterConflict('学期信息已变更，请刷新后重新操作');
    const current=input.action==='switch'||input.current;
    if(input.action!=='switch') {
      const same=tx.select().from(semester).where(and(eq(semester.year,input.year),eq(semester.term,input.term))).get();
      if(same && same.id!==before?.id) throw new SemesterConflict('该学年学期已存在，请直接编辑');
    }
    if(current && previous && previous.id!==before?.id) {
      tx.update(semester).set({current:false,version:previous.version+1}).where(eq(semester.id,previous.id)).run();
    }
    const values=input.action==='switch'?{current}:{year:input.year,term:input.term,start:input.start,end:input.end,current};
    const after=input.action==='create'
      ? tx.insert(semester).values({year:input.year,term:input.term,start:input.start,end:input.end,current}).returning().get()
      : tx.update(semester).set({...values,version:sql`${semester.version}+1`})
          .where(and(eq(semester.id,input.id),eq(semester.version,input.version))).returning().get();
    if(!after) throw new SemesterConflict('学期信息已变更，请刷新后重新操作');
    const describe=(row:typeof after)=>code(row)+'（'+row.start+' 至 '+row.end+'）';
    const from=previous?code(previous):'未设置';
    const to=after.current?code(after):before?.current?'未设置':from;
    const detail=(before && input.action==='edit'?describe(before)+' → ':'')+describe(after)
      +(from===to?'':'，当前学期 '+from+' → '+to);
    tx.insert(auditLog).values({operator_id:admin.userId,operator_name:admin.username,action:'semester_'+input.action,
      target_type:'semester',target_id:String(after.id),detail}).run();
    return after.id;
  });
  saveDb();
  return result;
}
