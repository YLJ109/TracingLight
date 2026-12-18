import { getDb } from '../db';
import { assignment, course, exam, examEnroll, examSchedule, user } from '../shared/schema';
import { allocateScores } from '../../../lib/score-allocator';
import { defaultProctorConfig } from '../../../lib/exam-core';
import { isObjectiveType } from '../../../lib/objective-grading';
import type { Item, QuestionType } from './types';
import type { DemoContext } from './context';

// 保留作业主键，课程内按六次递进练习组织，重点覆盖本单元并穿插回顾题。
const units: Record<number, [number, string, number[]][]> = {
  1: [
    [1,'基础语法',[1,2,3,4,5]], [2,'进阶应用',[5,6,7,8,9]],
    [9,'函数与对象',[5,10]], [13,'序列与数据处理',[4,6,7]],
    [14,'文件与异常处理',[5,8,9]], [15,'面向对象综合',[7,9,10]],
  ],
  2: [
    [3,'线性结构与树',[11,12,13,14,15,16]], [4,'图与排序',[17,18,19,22,23]],
    [10,'算法设计与分析',[18,19,22,23,24,25,26]], [16,'树结构进阶',[15,16,17,21]],
    [17,'查找与图算法',[18,19,20,21]], [18,'排序与综合应用',[20,21,22,23,24]],
  ],
  3: [
    [5,'SQL基础',[31,32,33]], [6,'索引与事务',[34,35,36]],
    [11,'查询与视图',[32,33,37,38]], [19,'范式与权限',[31,36,37,38]],
    [20,'数据管理与存储',[39,40,41,42,43,44]], [21,'事务与查询优化',[32,33,34,35,39]],
  ],
  4: [
    [7,'基础与框架',[51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70]],
    [8,'神经网络与训练',[71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90]],
    [12,'模型训练与评估',[91,92,93,94,95,96,97,98,99,100,101,102]],
    [22,'卷积网络',[103,104,105,106,107,108,109,110,111,112,113,114,115,116,117]],
    [23,'序列建模',[118,119,120,121,122,123,124,125,126,127,128,129,130,131,132]],
    [24,'生成模型与迁移学习',[133,134,135,136,137,138,139,140,141,142,143,144,145,146,147,148,149,150,151,152]],
  ],
};

function draw(ctx: DemoContext, pool: Item[], count: number, used: Map<number,number>, focus: number[] = []) {
  const long = count >= 50;
  const quotas: [QuestionType, number][] = [
    ['multiple_choice', long ? 9 : 4], ['judgment', long ? 9 : 4],
    ['fill_blank', long ? 10 : 4], ['short_answer', long ? 4 : 2], ['code', long ? 2 : 1],
  ];
  const single = count - quotas.reduce((n, [, size]) => n + size, 0);
  quotas.unshift(['single_choice', single]);
  const selected: Item[] = [];
  const topicCounts = new Map<number,number>();
  for (const [kind, size] of quotas) {
    const candidates = pool.filter(q => q.question_type === kind);
    if (candidates.length < size) throw Error('课程题库不足 ' + kind);
    for (let i=0; i<size; i++) {
      // 同一门课优先抽新题，考查相同知识点时尽量避免连续出现相似题。
      const difficulty = i < size * 0.35 ? 'easy' : i < size * 0.85 ? 'medium' : 'hard';
      let best = -1, rank = -Infinity;
      candidates.forEach((q, index) => {
        const score = ctx.random() + (focus.includes(q.knowledge_point_id) ? 2 : 0)
          + (q.difficulty === difficulty ? 0.6 : 0) - (used.get(q.id) ?? 0) * 2.5
          - (topicCounts.get(q.knowledge_point_id) ?? 0) * 0.46;
        if (score > rank) { rank = score; best = index; }
      });
      const [q] = candidates.splice(best,1);
      selected.push(q);
      used.set(q.id,(used.get(q.id) ?? 0)+1);
      topicCounts.set(q.knowledge_point_id,(topicCounts.get(q.knowledge_point_id) ?? 0)+1);
    }
  }
  const { total, scores } = allocateScores(selected);
  if (total !== 100 || Object.keys(scores).length !== count || selected.some(q=>!(scores[q.id]>0))) {
    throw Error('组卷分值或题目数量异常');
  }
  return {
    question_ids:selected.map(q=>q.id), question_scores:scores, total_score:total,
    has_subjective:selected.some(q=>!isObjectiveType(q.question_type)),
  };
}

export function assessments(ctx: DemoContext, bank: Item[], topics:{id:number;name:string}[]) {
  const db = getDb();
  const names = new Map(topics.map(t=>[t.id,t.name]));
  const byId = new Map(bank.map(q=>[q.id,q]));
  const students = db.select().from(user).all().filter(u=>u.role==='student' && u.is_active);
  const tasks = [];
  for (const c of db.select().from(course).orderBy(course.id).all()) {
    const cid = c.id;
    if (!c.teacher_id || !c.class_id || !units[cid]) throw Error('演示课程归属不完整');
    const owner = {course_id:cid, teacher_id:c.teacher_id};
    const pool = bank.filter(q=>q.course_id===cid);
    const used = new Map<number,number>();
    const roster = students.filter(s=>s.class_id===c.class_id);
    for (const [index,[id,theme,focus]] of units[cid].entries()) {
      const paper = draw(ctx,pool,ctx.int(20,30),used,focus);
      const hits = new Map<number,number>();
      for (const qid of paper.question_ids) {
        const kp = byId.get(qid)!.knowledge_point_id;
        hits.set(kp,(hits.get(kp)??0)+1);
      }
      const top = [...hits].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([id])=>names.get(id)).join('、');
      // 每门课错开开放日和截止日，让本周同时有已批、临近截止和待开放的任务。
      const offset = cid-1;
      const start = [-15+offset,-10+offset,-5+Math.floor(offset/2),1+offset,5+offset,9+offset][index];
      const end = [1,1,1+offset,5+offset,9+offset,13+offset][index];
      const deadline = index<2 ? (index===0 ? '17:00':'19:00') : ['21:00','21:30','22:00','23:00'][offset];
      const title = (c.short_name || c.name) + '第' + '一二三四五六'[index] + '次作业：' + theme;
      const task = {id,...owner,...paper,title,description:'本次练习覆盖' + top + '等知识点。编程题请给出实现和边界用例。',
        status:'published', grades_published:index<2,
        start_time:ctx.at(start,'08:00'), end_time:ctx.at(end,deadline),
        created_at:ctx.at(start<0 ? start-1 : -1,'16:00')};
      db.insert(assignment).values(task).run();
      tasks.push({...task,roster});
    }

    // 每门课一场单元测验和一场综合考试，测验与综合卷之间优先使用不同题目。
    const seen = new Map<number,number>();
    for (const long of [false,true]) {
      const id = cid + (long ? 4 : 0);
      const paper = draw(ctx,pool,long ? ctx.int(50,60) : ctx.int(20,30),seen,
        long ? [] : units[cid].slice(0,2).flatMap(u=>u[2]));
      const day = long ? 9 + (cid-1)*2 : (cid-1)*2 + Number(ctx.hour>=22);
      const window = id === 1;
      const start = window ? '08:00' : long ? '14:00' : '19:00';
      const end = window ? '23:59' : long ? '16:00' : '20:00';
      const title = c.name + (long ? ' 期中考试' : ' 单元测验');
      const start_at = ctx.at(day,start);
      const active = Date.parse(start_at) <= ctx.now;
      const scope = [...new Set(paper.question_ids.map(q=>byId.get(q)!.knowledge_point_id))];
      db.insert(examSchedule).values({course_id:cid,class_id:c.class_id,exam_name:title,exam_date:ctx.date(day),
        start_time:start,end_time:end,knowledge_scope:scope}).run();
      db.insert(exam).values({id,...owner,...paper,title,exam_type:long?'midterm':'unit',
        start_at,end_at:ctx.at(day,end),duration:long?120:60,time_mode:window?'window':'fixed',
        status:active?'active':'scheduled', created_at:ctx.at(-2,'10:00'),
        proctor_config:{...defaultProctorConfig(),allow_camera_skip:true}}).run();
      db.insert(examEnroll).values(roster.map(s=>({exam_id:id,student_id:s.id,class_id:c.class_id}))).run();
    }
  }
  return tasks;
}

export type Task = ReturnType<typeof assessments>[number];
