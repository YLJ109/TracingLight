import { courseStructure } from '@/services/knowledge-path';
import { classifyMastery, MASTERY_LABEL } from '@/lib/domain';
import { visibleGrades } from '@/lib/visible-errors';
import { visibleErrors } from '@/lib/visible-errors';
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/storage/database/db';
import { requireAuth } from '@/lib/server-auth';
import { canAccessCourse, getAccessibleCourseIds } from '@/lib/course-access';
import { course, knowledgePoint, gradingTask, knowledgeMasteryLog, errorBook } from '@/storage/database/shared/schema';
import { eq, and, inArray, sql } from 'drizzle-orm';

// ─── Simple in-memory cache with TTL ───
interface CacheEntry { data: any; timestamp: number; }
const cache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

function getCached(key: string): any | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

function setCache(key: string, data: any) {
  cache.set(key, { data, timestamp: Date.now() });
  // Limit cache size
  if (cache.size > 50) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].timestamp - b[1].timestamp)[0];
    if (oldest) cache.delete(oldest[0]);
  }
}

// 掌握度数据变更后调用：清除某学生的图谱缓存，使标记掌握/练习等立即反映到图谱
export function invalidateKnowledgeGraph(studentId: number): void {
  const suffix = `:${studentId}`;
  for (const key of [...cache.keys()]) {
    if (key.startsWith('kg:') && key.endsWith(suffix)) cache.delete(key);
  }
}

// ─── Chapter color families ── 6 distinct clusters ───
const CHAPTER_COLORS: Record<number, { dark: string; mid: string; light: string }> = {
  1: { dark: '#0d9488', mid: '#14b8a6', light: '#99f6e4' },
  2: { dark: '#2563eb', mid: '#3b82f6', light: '#bfdbfe' },
  3: { dark: '#7c3aed', mid: '#8b5cf6', light: '#ddd6fe' },
  4: { dark: '#db2777', mid: '#ec4899', light: '#fbcfe8' },
  5: { dark: '#d97706', mid: '#f59e0b', light: '#fde68a' },
  6: { dark: '#0891b2', mid: '#06b6d4', light: '#a5f3fc' },
};

function masteryColor(m:number) {
  return {mastered:'#10b981', basic:'#f59e0b', weak:'#ef4444', unlearned:'#94a3b8'}[classifyMastery(m)];
}

function getMasteryWithReal(studentId: number, logMasteries: Record<number, number>, realMasteries: Record<number, number>, kpId: number): number | null {
  if (!studentId) return null;
  if (logMasteries[kpId] !== undefined) return logMasteries[kpId];
  if (realMasteries[kpId] !== undefined) return realMasteries[kpId];
  // 无真实掌握度记录 → 返回 null（未学习），绝不臆造模拟值
  return null;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const user = await requireAuth(req, 'student');
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const requested = searchParams.get('course_id');
  const studentId = user.userId;
  const accessibleIds = await getAccessibleCourseIds(user);
  const courseId = requested === null ? accessibleIds[0] : Number(requested);
  if (requested !== null && (!Number.isSafeInteger(courseId) || courseId < 1)) {
    return NextResponse.json({success:false,error:'课程编号无效'},{status:400});
  }
  if (!courseId || !accessibleIds.includes(courseId)) {
    return NextResponse.json({success:false,error:'课程不可用，请重新选择课程'},{status:403});
  }
  const db = getDb();

  // ─── Check cache ───
  const cacheKey = `kg:${courseId}:${studentId ?? 'anon'}`;
  const cached = searchParams.get('fresh')==='1' ? null : getCached(cacheKey);
  if (cached) {
    return NextResponse.json({ success: true, data: cached, cached: true });
  }

  // ─── Load course ───
  const courseRows = await db.select({
    id: course.id,
    name: course.name,
  })
    .from(course)
    .where(eq(course.id, courseId))
    .limit(1)
    .execute();
  const courseData = courseRows[0] || null;
  if (!courseData) return NextResponse.json({ success: false, error: '课程不存在' }, { status: 404 });
  if (!(await canAccessCourse(user, courseId))) return NextResponse.json({ success: false, error: '无权访问该课程' }, { status: 403 });

  // ─── Load knowledge points ───
  const kps = await db.select({
    id: knowledgePoint.id,
    name: knowledgePoint.name,
    description: knowledgePoint.description,
  })
    .from(knowledgePoint)
    .where(eq(knowledgePoint.course_id, courseId))
    .orderBy(knowledgePoint.id)
    .execute();



  const kpMap = new Map(kps.map((k) => [k.id, k]));
  const kpIds = kps.map((k) => k.id);

  // ─── 真实掌握度来源优先级：knowledgeMasteryLog（练习回写/掌握度流水）> grading_task > 模拟 ───
  // 与 practice/submit 的回写保持一致——练习/掌握度更新写入 knowledgeMasteryLog，图谱据此展示，
  // 避免"图谱"与"练习"两台口径互为独立、互不同步。
  const realMasteries: Record<number, number> = {};
  const logMasteries: Record<number, number> = {};

  if (studentId) {
    const logs = await db.select({
      knowledge_point_id: knowledgeMasteryLog.knowledge_point_id,
      mastery_rate: knowledgeMasteryLog.mastery_rate,
      recorded_at: knowledgeMasteryLog.recorded_at,
    })
      .from(knowledgeMasteryLog)
      .where(and(
        eq(knowledgeMasteryLog.student_id, studentId),
        inArray(knowledgeMasteryLog.knowledge_point_id, kpIds)
      ))
      .execute();

    if (logs && logs.length > 0) {
      const best: Record<number, { rate: number; date: string }> = {};
      for (const log of logs) {
        const k = log.knowledge_point_id;
        const d = log.recorded_at || '';
        const cur = best[k];
        if (!cur || d >= cur.date) best[k] = { rate: Number(log.mastery_rate), date: d };
      }
      for (const [k, v] of Object.entries(best)) logMasteries[Number(k)] = v.rate;
    }

    const grades = await db.select({
      knowledge_point_id: gradingTask.knowledge_point_id,
      full_score: gradingTask.full_score,
      total_score: sql<number | null>`COALESCE(${gradingTask.teacher_override_score}, ${gradingTask.total_score})`,
    })
      .from(gradingTask)
      .where(and(visibleGrades(studentId),
        eq(gradingTask.student_id, studentId),
        inArray(gradingTask.knowledge_point_id, kpIds)
      ))
      .execute();

    if (grades && grades.length > 0) {
      const sums: Record<number, { total: number; full: number }> = {};
      for (const g of grades) {
        if (g.total_score===null || g.full_score<=0) continue;
        if (!sums[g.knowledge_point_id]) sums[g.knowledge_point_id] = { total: 0, full: 0 };
        sums[g.knowledge_point_id].total += Number(g.total_score);
        sums[g.knowledge_point_id].full += g.full_score;
      }
      for (const [kpIdStr, s] of Object.entries(sums)) {
        const avg = s.total / s.full;
        realMasteries[Number(kpIdStr)] = Math.round(Math.min(100, avg * 100));
      }
    }
  }

  const getMastery = (kpId: number): number | null =>
      getMasteryWithReal(studentId, logMasteries, realMasteries, kpId);

  // ─── 错题统计（供详情盒展示真实错题/已掌握/待复习数量）───
  const errorStats: Record<number, { total: number; mastered: number; pending: number }> = {};
  if (studentId) {
    const errRows = await db.select({
      knowledge_point_id: errorBook.knowledge_point_id,
      review_status: errorBook.review_status,
    })
      .from(errorBook)
      .where(and(
        visibleErrors(studentId),
        inArray(errorBook.knowledge_point_id, kpIds)
      ))
      .execute();
    for (const e of errRows) {
      if (!errorStats[e.knowledge_point_id]) errorStats[e.knowledge_point_id] = { total: 0, mastered: 0, pending: 0 };
      errorStats[e.knowledge_point_id].total += 1;
      if (e.review_status === 'mastered') errorStats[e.knowledge_point_id].mastered += 1;
      else errorStats[e.knowledge_point_id].pending += 1;
    }
  }

  // 供知识点详情盒使用：丰富、真实的掌握度明细
  const buildMasteryDetail = (kpId: number): { avg: number; total: number; mastered: number; pending: number; level: string } | null => {
    const m = getMastery(kpId);
    if (m === null) return null;
    const es = errorStats[kpId] || { total: 0, mastered: 0, pending: 0 };
    return {
      avg: m,
      total: es.total,
      mastered: es.mastered,
      pending: es.pending,
      level: MASTERY_LABEL[classifyMastery(m)],
    };
  };

  // ─── Build hierarchy ───
  const curriculum = courseStructure(courseId,kpIds);
  const nodes: any[] = [];
  const edges: any[] = [];

  // Root node
  const shortNames: Record<number, string> = { 1: 'Python', 2: '数据结构', 3: '数据库', 4: '深度学习' };
  const shortName = shortNames[courseId] || courseData.name;
  nodes.push({
    id: `course_${courseId}`,
    name: shortName,
    category: 0,
    node_level: 0,
    symbolSize: 70,
    color: '#1e293b',
    itemStyle: { color: '#1e293b', borderColor: '#334155', borderWidth: 3 },
    label: { fontSize: 16, fontWeight: 'bold', color: '#1e293b' },
    source: 'database',
    source_table: 'course',
    data_id: courseId,
    chapter_no: '-',
    course_id: courseId,
    mastery: null,
    mastery_color: null,
    is_leaf: false,
    knowledge_point_id: null,
    child_count: curriculum.chapters.length,
    mastery_detail: null,
  });

  const stats = { mastered: 0, basics: 0, weak: 0, unlearned: 0, total: kps.length };
  const chapterList: any[] = [];

  for (const ch of curriculum.chapters) {
    const colors = CHAPTER_COLORS[ch.ch] || CHAPTER_COLORS[1];
    const chId = `ch_${courseId}_${ch.ch}`;

    // Chapter node
    nodes.push({
      id: chId,
      name: `第${ch.ch}章 ${ch.name}`,
      category: ch.ch,
      node_level: 1,
      symbolSize: 52,
      color: colors.dark,
      itemStyle: { color: colors.dark, borderColor: colors.mid, borderWidth: 2 },
      label: { fontSize: 13, fontWeight: 'bold', color: '#1e293b' },
      source: 'database',
      source_table: 'knowledge_graph_node',
      data_id: null,
      chapter_no: String(ch.ch),
      course_id: courseId,
      group_color: colors.dark,
      mastery: null,
      mastery_color: null,
      is_leaf: false,
      knowledge_point_id: null,
      child_count: ch.sections.length,
      mastery_detail: null,
    });
    edges.push({ source: `course_${courseId}`, target: chId, type: 'belong_to', lineStyle: { color: colors.mid, width: 2, opacity: 0.7 } });

    const sections: any[] = [];

    for (const sec of ch.sections) {
      const secId = `sec_${courseId}_${ch.ch}_${sec.sec}`;

      nodes.push({
        id: secId,
        name: `${ch.ch}.${sec.sec} ${sec.name}`,
        category: ch.ch,
        node_level: 2,
        symbolSize: 40,
        color: colors.mid,
        itemStyle: { color: colors.mid, borderColor: colors.light, borderWidth: 1.5 },
        label: { fontSize: 11, color: '#475569' },
        source: 'database',
        source_table: 'knowledge_graph_node',
        data_id: null,
        chapter_no: `${ch.ch}.${sec.sec}`,
        course_id: courseId,
        group_color: colors.mid,
        mastery: null,
        mastery_color: null,
        is_leaf: false,
        knowledge_point_id: null,
        child_count: sec.kpIds.filter((k) => kpMap.has(k)).length,
        mastery_detail: null,
      });
      edges.push({ source: chId, target: secId, type: 'belong_to', lineStyle: { color: colors.light, width: 1.5, opacity: 0.6 } });

      const kpNodes: any[] = [];
      for (const kpId of sec.kpIds) {
        const kp = kpMap.get(kpId) as { id: number; name: string; description: string } | undefined;
        if (!kp) continue;

        const m = getMastery(kpId);
        const mc = m !== null ? masteryColor(m) : null;

        const level = classifyMastery(m);
        stats[level==='basic'?'basics':level]++;

        nodes.push({
          id: `kp_${kpId}`,
          name: kp.name,
          description: kp.description || '',
          category: ch.ch,
          node_level: 3,
          symbolSize: m !== null ? 30 : 26,
          color: colors.light,
          itemStyle: {
            color: colors.light,
            borderColor: mc || colors.mid,
            borderWidth: m !== null ? 3 : 1,
          },
          label: { fontSize: 10, color: '#64748b' },
          source: 'database',
          source_table: 'knowledge_point',
          data_id: kpId,
          chapter_no: `${ch.ch}.${sec.sec}`,
          course_id: courseId,
          group_color: colors.light,
          mastery: m,
          mastery_color: mc,
          is_leaf: true,
          knowledge_point_id: kpId,
          child_count: 0,
          mastery_detail: buildMasteryDetail(kpId),
          pending: errorStats[kpId]?.pending ?? 0,
          material_id: curriculum.materials.get(kpId),
        });
        edges.push({ source: secId, target: `kp_${kpId}`, type: 'belong_to', lineStyle: { color: colors.light, width: 1, opacity: 0.5 } });

        kpNodes.push({ id: kpId, name: kp.name, mastery: m, mastery_color: mc });
      }

      sections.push({
        id: secId,
        name: `${ch.ch}.${sec.sec} ${sec.name}`,
        group_color: colors.mid,
        kps: kpNodes,
      });
    }

    chapterList.push({
      id: chId,
      name: `第${ch.ch}章 ${ch.name}`,
      group_color: colors.dark,
      sections,
    });
  }

  edges.push(...curriculum.prerequisites);
  if (!(await canAccessCourse(user,courseId))) {
    return NextResponse.json({success:false,error:'无权访问该课程'},{status:403});
  }

  // ─── Build response payload ───
  const payload = {
    course: { id: courseData.id, name: courseData.name, short_name: shortName },
    nodes,
    edges,
    totalNodes: nodes.length,
    totalEdges: edges.length,
    chapters: chapterList,
    masteryStats: stats,
  };

  // ─── Cache & return ───
  setCache(cacheKey, payload);
  return NextResponse.json({ success: true, data: payload });
}
