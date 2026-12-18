import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { getDb, saveDb } from '@/storage/database/db';
import { school, college, major, classInfo, auditLog } from '@/storage/database/shared/schema';

const id = z.number().int().positive().safe();
export const organizationChange = z.object({
  kind:z.enum(['schools','colleges','majors','classes']),
  id:id.optional(), name:z.string().trim().min(1).max(80), parent:id.optional(),
  action:z.enum(['save','delete']),
});
export class OrganizationConflict extends Error {}

export function changeOrganization(actor:number, input:z.infer<typeof organizationChange>) {
  const tables={schools:school,colleges:college,majors:major,classes:classInfo};
  const table=tables[input.kind];
  const {name,parent,id}=input;
  const result=getDb().transaction(tx=>{
    const previous=id ? tx.select().from(table).where(eq(table.id,id)).get() : undefined;
    if (id && !previous) throw new OrganizationConflict('记录已变化，请刷新');
    let target=id;
    if (input.action==='delete') {
      if (!id || previous?.name!==name) throw new OrganizationConflict('删除前请重新确认名称');
      tx.delete(table).where(eq(table.id,id)).run();
    } else {
      const parentKey={schools:null,colleges:'school_id',majors:'college_id',classes:'major_id'}[input.kind];
      if (parentKey && !parent) throw new OrganizationConflict('请选择上级组织');
      const siblings=tx.select().from(table).where(eq(table.name,name)).all();
      if (siblings.some(row=>row.id!==id && (!parentKey || Reflect.get(row,parentKey)===parent)))
        throw new OrganizationConflict('同一组织下已有该名称');
      if (id) {
        const patch=parentKey ? {name,[parentKey]:parent} : {name};
        tx.update(table).set(patch).where(eq(table.id,id)).run();
      } else {
        switch(input.kind) {
          case 'schools': target=tx.insert(school).values({name}).returning().get().id; break;
          case 'colleges': target=tx.insert(college).values({name,school_id:parent!}).returning().get().id; break;
          case 'majors': target=tx.insert(major).values({name,college_id:parent!}).returning().get().id; break;
          case 'classes': target=tx.insert(classInfo).values({name,major_id:parent!}).returning().get().id; break;
        }
      }
    }
    tx.insert(auditLog).values({operator_id:actor,action:'organization_'+input.action,
      target_type:input.kind,target_id:String(target),detail:name}).run();
    return target;
  });
  saveDb();
  return result;
}
