import { NextRequest, NextResponse } from 'next/server';
import { getDb, saveDb } from '@/storage/database/db';
import { requireAuth } from '@/lib/server-auth';
import { knowledgePoint, knowledgeGraphNode as node, knowledgeGraphEdge as edge } from '@/storage/database/shared/schema';
import { eq, inArray, and } from 'drizzle-orm';
import { isCourseInTeacherScope } from '@/lib/teacher-scope';

/**
 * 教师新建知识点（供 AI 出题等场景快捷创建）
 * POST {course_id, name, description?}
 */
export async function POST(request: NextRequest) {
  try {
    const authUser = await requireAuth(request, 'teacher');
    if (!authUser) return NextResponse.json({ error: '未登录' }, { status: 401 });
    const db = getDb();
    const body = await request.json();
    const course_id = Number(body?.course_id);
    const name = String(body?.name || '').trim();
    if (!course_id || !name) {
      return NextResponse.json({ success: false, error: '缺少课程或知识点名称' }, { status: 400 });
    }
    if (!await isCourseInTeacherScope(authUser.userId, course_id)) {
      return NextResponse.json({ success: false, error: '无权在该课程下创建知识点' }, { status: 403 });
    }

    // 同课程下重名校验
    const allKps = await db.select({ id: knowledgePoint.id, course_id: knowledgePoint.course_id, name: knowledgePoint.name }).from(knowledgePoint)
      .where(eq(knowledgePoint.course_id, course_id)).execute();
    const exists = allKps.find((k) => k.name === name);
    if (exists) {
      return NextResponse.json({ success: false, error: '该课程下已存在同名知识点' }, { status: 409 });
    }

    const result = await db.insert(knowledgePoint).values({
      course_id,
      name: name.slice(0, 50),
      description: body?.description ? String(body.description).slice(0, 200) : null,
    }).returning().execute();

    try { saveDb(); } catch { /* 定时持久化兜底 */ }
    return NextResponse.json({ success: true, data: result[0] });
  } catch (e) {
    console.error('Create knowledge point error:', e);
    return NextResponse.json({ success: false, error: '创建知识点失败' }, { status: 500 });
  }
}

export async function GET(request:NextRequest) {
  const actor=await requireAuth(request,'teacher');
  if(!actor) return NextResponse.json({error:'仅限任课教师'},{status:403});
  const courseId=Number(request.nextUrl.searchParams.get('course_id'));
  if(!Number.isSafeInteger(courseId)||!await isCourseInTeacherScope(actor.userId,courseId))
    return NextResponse.json({error:'无权查看此课程'},{status:403});
  const db=getDb();
  const points=db.select().from(knowledgePoint).where(eq(knowledgePoint.course_id,courseId)).all();
  const nodes=db.select().from(node).where(eq(node.course_id,courseId)).all();
  const ids=nodes.map(n=>n.id);
  const edges=ids.length?db.select().from(edge).where(and(inArray(edge.from_node_id,ids),inArray(edge.to_node_id,ids))).all():[];
  const links=new Map<number,number>();
  nodes.forEach(n=>links.set(n.id,n.knowledge_point_id));
  const relations=edges.map(e=>({from:links.get(e.from_node_id),to:links.get(e.to_node_id),kind:e.relation_type}));
  for(const point of points) if(point.parent_id) relations.push({from:point.parent_id,to:point.id,kind:'parent'});
  for(const n of nodes) if(n.parent_node_id) relations.push({from:links.get(n.parent_node_id),to:n.knowledge_point_id,kind:'parent'});
  return NextResponse.json({points,relations:relations.filter(r=>r.from!==r.to &&
    points.some(p=>p.id===r.from)&&points.some(p=>p.id===r.to))});
}
