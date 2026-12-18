import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from '@/storage/database/db';
import { knowledgeGraphNode as node, knowledgeGraphEdge as edge, learningMaterial } from '@/storage/database/shared/schema';

export function courseStructure(courseId:number, pointIds:number[]) {
  const db = getDb();
  const rows = db.select().from(node).where(eq(node.course_id,courseId)).orderBy(node.display_order,node.id).all();
  const leaves = rows.filter(n=>n.is_leaf);
  const references = new Map(leaves.map(n=>[n.id,n.knowledge_point_id]));
  const remaining = new Set(pointIds);
  const chapters = rows.filter(n=>n.node_level===1 && !n.is_leaf).map((chapter,i)=>({
    ch:i+1, name:chapter.node_name.replace(/^第\s*\d+\s*章\s*/, ''),
    sections:rows.filter(n=>n.parent_node_id===chapter.id && !n.is_leaf).map((section,j)=>({
      sec:j+1, name:section.node_name.replace(/^\d+\.\d+\s*/, ''),
      kpIds:leaves.filter(n=>n.parent_node_id===section.id && remaining.delete(n.knowledge_point_id))
        .map(n=>n.knowledge_point_id),
    })).filter(section=>section.kpIds.length),
  })).filter(chapter=>chapter.sections.length);
  // Points created after the initial curriculum may not have a graph node yet.
  if (remaining.size) chapters.push({
    ch:(chapters.at(-1)?.ch??0)+1, name:chapters.length?'其他知识点':'课程知识点',
    sections:[{sec:1,name:'知识点',kpIds:[...remaining]}],
  });
  const available = new Set(pointIds);
  const ids = [...references.keys()];
  const prerequisites = ids.length ? db.select().from(edge).where(and(
    eq(edge.relation_type,'prerequisite'),inArray(edge.from_node_id,ids),inArray(edge.to_node_id,ids),
  )).all().flatMap(e=>{
    const from = references.get(e.from_node_id)!;
    const to = references.get(e.to_node_id)!;
    return from!==to && available.has(from) && available.has(to)
      ? [{source:'kp_'+from,target:'kp_'+to,type:'prerequisite',lineStyle:{}}] : [];
  }) : [];
  const materials = new Map<number,number>();
  const resources = db.select({id:learningMaterial.id,points:learningMaterial.knowledge_point_ids})
    .from(learningMaterial).where(eq(learningMaterial.course_id,courseId))
    .orderBy(learningMaterial.id).all();
  for (const resource of resources) {
    if (Array.isArray(resource.points)) {
      for (const id of resource.points) {
        if (available.has(id) && !materials.has(id)) materials.set(id,resource.id);
      }
    }
  }
  return {chapters,prerequisites,materials};
}
