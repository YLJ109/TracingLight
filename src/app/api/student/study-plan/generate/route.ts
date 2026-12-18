import { NextRequest, NextResponse } from "next/server";
import { getDb, saveDb } from "@/storage/database/db";
import { requireAuth } from "@/lib/server-auth";
import { createAIClient, aiErrorResponse, invokeStructured } from "@/lib/ai/client";
import { studentSchedule, knowledgeMasteryLog, knowledgePoint, examSchedule, studyPlan } from "@/storage/database/shared/schema";
import { studentCourseIds } from '@/lib/course-access';
import { eq, and, gte, desc, asc, inArray } from "drizzle-orm";
import { isWeakMastery } from "@/lib/domain";

interface StudyPlanItem {
  day: string;
  date: string;
  timeSlot: string;
  subject: string;
  content: string;
  duration: number;
  type: "review" | "practice" | "preview" | "rest";
}

interface StudyPlanResult {
  weeklyPlan: StudyPlanItem[];
  focusAreas: string[];
  tips: string[];
}

const PLAN_SYSTEM_PROMPT = `你是溯光智慧教育平台的学习规划智能体，为大学生生成个性化学习计划。

【要求】
1. 根据学生课表和个人安排，避开已占用时间段
2. 优先安排薄弱知识点的复习和练习
3. 每天安排2-3个学习时段，每个时段30-90分钟
4. 周末适当增加学习量，但保留休息时间
5. 结合考试安排，考前增加相关科目复习时间
6. 学习计划要具体到知识点，不能笼统

【输出格式】严格输出JSON：
{
  "weeklyPlan": [
    {
      "day": "周一",
      "date": "2026-07-27",
      "timeSlot": "14:00-15:30",
      "subject": "Python程序设计",
      "content": "复习变量与数据类型，完成5道练习题",
      "duration": 90,
      "type": "review"
    }
  ],
  "focusAreas": ["重点复习领域1", "重点复习领域2"],
  "tips": ["学习建议1", "学习建议2"]
}`;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { course_id } = body;
    const authUser = await requireAuth(request, 'student');
    if (!authUser) return NextResponse.json({ error: '未登录' }, { status: 401 });

    const db = getDb();
    // 数据归属强制绑定当前登录用户，杜绝越权（IDOR）
    const sid = authUser.userId;
    const enrolled = () => studentCourseIds(sid).all().map(row=>row.id).sort((a,b)=>a-b);
    const courses = enrolled();

    // 1. 获取学生课表
    const schedules = db.select()
      .from(studentSchedule)
      .where(eq(studentSchedule.student_id, sid))
      .all();

    // 2. 获取薄弱知识点
    // 每个在读知识点只取最新状态，避免把已掌握的旧记录当作薄弱项。
    const masteryLogs = db.select({
      id: knowledgePoint.id,
      name: knowledgePoint.name,
      rate: knowledgeMasteryLog.mastery_rate,
    }).from(knowledgeMasteryLog)
      .innerJoin(knowledgePoint,eq(knowledgePoint.id,knowledgeMasteryLog.knowledge_point_id))
      .where(and(eq(knowledgeMasteryLog.student_id,sid),inArray(knowledgePoint.course_id,courses)))
      .orderBy(desc(knowledgeMasteryLog.recorded_at),desc(knowledgeMasteryLog.id)).all();
    const seen = new Set<number>();
    const weakKps: string[] = [];
    for (const m of masteryLogs) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      if (isWeakMastery(m.rate)) weakKps.push(m.name);
      if (weakKps.length===10) break;
    }

    const today = new Date().toISOString().split("T")[0];
    const exams = db.select()
      .from(examSchedule)
      .where(and(
        eq(examSchedule.class_id, authUser.classId ?? 0),
        inArray(examSchedule.course_id, courses),
        gte(examSchedule.exam_date, today)
      ))
      .orderBy(asc(examSchedule.exam_date))
      .all();

    const busySlots = schedules?.map((s) => ({
      day: s.day_of_week,
      time: `${s.start_time}-${s.end_time}`,
      title: s.title,
      type: s.schedule_type,
    })) || [];

    const examInfo = exams?.map((e) => ({
      subject: e.exam_name,
      date: e.exam_date,
      time: e.start_time || "待定",
    })) || [];

    const userPrompt = `请为学生生成一周个性化学习计划：

【已占用时间段（不可安排学习）】
${JSON.stringify(busySlots)}

【薄弱知识点（需重点复习）】
${weakKps.join("、") || "暂无数据"}

【近期考试安排】
${JSON.stringify(examInfo)}

【要求】
- 从明天（${new Date(Date.now() + 86400000).toISOString().split("T")[0]}）开始排7天
- 避开所有已占用时间段
- 每天学习总时长不超过4小时
- 周末保留至少半天休息时间
- 薄弱知识点优先安排在精力最好的时段（上午9-11点或下午2-4点）
- 每学习45-60分钟安排5-10分钟休息

请严格按照JSON格式输出学习计划。`;

    const client = await createAIClient(undefined,{feature:'plan',actor:authUser});
    const plan = await invokeStructured<StudyPlanResult>(client, PLAN_SYSTEM_PROMPT, userPrompt, 0.5);

    if (courses.join(',') !== enrolled().join(',')) {
      return NextResponse.json({error:'选课名单已变更，请重新生成学习计划'},{status:409});
    }

    // 修正日期：AI 返回的日期不可靠，强制映射为「明天开始的连续 N 天」
    const uniqueDates = [...new Set((plan.weeklyPlan || []).map((item) => item.date))];
    const dateMap = new Map<string, string>();
    uniqueDates.forEach((_, i) => {
      const d = new Date(Date.now() + (i + 1) * 86400000);
      dateMap.set(uniqueDates[i], d.toISOString().split('T')[0]);
    });

    // 6. 保存到数据库
    if (plan.weeklyPlan?.length > 0) {
      const planItems = plan.weeklyPlan.map((item) => ({
        student_id: sid,
        course_id: null,
        plan_name: `${item.subject} - ${item.content?.slice(0, 30) || item.timeSlot}`,
        plan_date: dateMap.get(item.date) || item.date,
        time_slot: item.timeSlot,
        subject: item.subject,
        content: item.content,
        duration_minutes: item.duration,
        plan_type: item.type,
        status: "pending",
        is_ai_generated: true,
      }));

      db.transaction((tx) => {
        tx.insert(studyPlan).values(planItems).run();
      });
      saveDb();
    }

    return NextResponse.json({
      success: true,
      data: {
        weeklyPlan: (plan.weeklyPlan || []).map((item) => ({
          plan_date: dateMap.get(item.date) || item.date,
          time_slot: item.timeSlot,
          subject: item.subject,
          content: item.content,
          duration_minutes: item.duration,
          plan_type: item.type,
          status: "pending",
          is_ai_generated: true,
        })),
        weakKnowledgePoints: weakKps,
        examSchedule: examInfo,
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (error: unknown) {
    if (error && typeof (error as { status?: number }).status === "number") return error as NextResponse;
    const cfgErr = aiErrorResponse(error);
    if (cfgErr) return cfgErr;
    const errMsg = "操作失败，请稍后重试";
    return NextResponse.json({ success: false, error: errMsg }, { status: 500 });
  }
}
