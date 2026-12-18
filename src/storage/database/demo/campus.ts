import { getDb } from '../db';
import { school, college, major, classInfo, user, course, courseAssistant, classSchedule, studentSchedule,
  learningMaterial, learningBehaviorLog, systemConfig, auditLog, notification, studyPlan } from '../shared/schema';
import { DEMO_ADMIN, DEMO_ASSISTANTS, DEMO_STUDENTS, DEMO_TEACHERS, demoPassword } from '../../../lib/demo-accounts';
import { hashPassword } from '../../../lib/password';
import type { DemoContext } from './context';

export function campus({ date: fmtDate }: DemoContext) {
  const db = getDb();
  const created_at = fmtDate(-30)+'T08:00:00+08:00';
  db.insert(school).values({
    id: 1, name: '福州大学', short_name: 'FZU'
  }).run();
  db.insert(college).values({
    id: 1, school_id: 1, name: '计算机与大数据学院', short_name: 'CS'
  }).run();
  db.insert(major).values({
    id: 1, college_id: 1, name: '计算机科学与技术', short_name: '计科'
  }).run();
  db.insert(classInfo).values([
    { id: 1, major_id: 1, name: '计科2401', grade: '2024' },
    { id: 2, major_id: 1, name: '计科2402', grade: '2024' },
  ]).run();
  console.log('  ✅ 学校/学院/专业/班级完成');

  // ===================== 2. 用户 =====================
  console.log('👤 插入用户...');
  // 保留作答与审计引用的 ID，第二班用于验证班级隔离。
  const usersData = [
    ...DEMO_TEACHERS.map((u, i) => ({ ...u, id: i + 1, class_id: 1 })),
    ...DEMO_STUDENTS.map(({ level, ...u }, i) => ({
      ...u, id: i < 10 ? i + 3 : i + 4, class_id: i < 10 ? 1 : 2,
      student_level: level === '学霸层' ? 'top' : level === '提升层' ? 'weak' : 'medium',
    })),
    { ...DEMO_ADMIN, id: 13 },
    ...DEMO_ASSISTANTS.map((u, i) => ({ ...u, id: 24 + i })),
  ].map(u => ({ ...u, created_at, password: hashPassword(demoPassword(u.username)) }));
  db.insert(user).values(usersData).run();
  console.log('  ✅ 用户完成 (2教师 + 20学生 + 2助教 + 1管理员)');

  // ===================== 3. 课程 =====================
  console.log('📖 插入课程...');
  const month = Number(fmtDate(0).slice(5,7));
  const year = Number(fmtDate(0).slice(0,4)) - Number(month < 9);
  const semester = [year, year + 1, month >= 2 && month < 9 ? 2 : 1].join('-');
  db.insert(course).values([
    { id: 1, name: 'Python程序设计', short_name: 'Python', description: 'Python基础语法与编程实践', teacher_id: 1, class_id: 1, semester, created_at },
    { id: 2, name: '数据结构与算法', short_name: '数据结构', description: '常用数据结构与算法分析', teacher_id: 1, class_id: 1, semester, created_at },
    { id: 3, name: '数据库原理', short_name: '数据库', description: '关系数据库理论与SQL实践', teacher_id: 2, class_id: 1, semester, created_at },
    { id: 4, name: '深度学习框架', short_name: '深度学习', description: 'TensorFlow/PyTorch框架与深度学习实践', teacher_id: 2, class_id: 1, semester, created_at },
  ]).run();
  const assistants = usersData.filter(u => u.role === 'assistant');
  const demoCourses = db.select({id: course.id, teacher: course.teacher_id}).from(course).all();
  db.insert(courseAssistant).values(assistants.flatMap((assistant, i) =>
    demoCourses.filter(c => c.teacher === i + 1).map(c => ({
      assistant_id: assistant.id, course_id: c.id,
    }))
  )).run();
  db.insert(classSchedule).values([
    { course_id: 1, class_id: 1, day_of_week: 1, start_time: '08:00', end_time: '09:40', location: '教1-301' },
    { course_id: 1, class_id: 1, day_of_week: 3, start_time: '10:00', end_time: '11:40', location: '实验楼B203' },
    { course_id: 2, class_id: 1, day_of_week: 2, start_time: '08:00', end_time: '09:40', location: '教2-105' },
    { course_id: 2, class_id: 1, day_of_week: 4, start_time: '14:00', end_time: '15:40', location: '教2-105' },
    { course_id: 3, class_id: 1, day_of_week: 1, start_time: '14:00', end_time: '15:40', location: '教3-208' },
    { course_id: 3, class_id: 1, day_of_week: 5, start_time: '10:00', end_time: '11:40', location: '实验楼A105' },
    { course_id: 4, class_id: 1, day_of_week: 3, start_time: '14:00', end_time: '15:40', location: '实验楼B402' },
  ]).run();

  // 学生个人安排（student_schedule，给几个学生）
  db.insert(studentSchedule).values([
    { student_id: 3, title: '晨跑锻炼', category: 'exercise', schedule_type: 'fixed', day_of_week: [1, 3, 5], start_time: '06:30', end_time: '07:10', priority: 2 },
    { student_id: 3, title: '编程社活动', category: 'club', schedule_type: 'fixed', day_of_week: [4], start_time: '19:00', end_time: '21:00', priority: 3 },
    { student_id: 4, title: '兼职助教', category: 'parttime', schedule_type: 'fixed', day_of_week: [2, 4], start_time: '16:00', end_time: '18:00', priority: 1 },
    { student_id: 7, title: '篮球训练', category: 'exercise', schedule_type: 'fixed', day_of_week: [2, 6], start_time: '17:30', end_time: '19:00', priority: 2 },
  ]).run();
}

export function resources({ date: fmtDate }: DemoContext) {
  const db = getDb();
  const materials = [
    { id: 1, course_id: 1, teacher_id: 1, title: '变量与数据类型', type: 'document', content: 'Python 中的变量是对象的引用，无需显式声明类型。核心数据类型包括 int、float、str、bool，以及序列类型 list、tuple 和映射类型 dict。理解可变与不可变类型是掌握 Python 的关键。', url: '', duration_minutes: 20, knowledge_point_ids: [1, 2] },
    { id: 2, course_id: 1, teacher_id: 1, title: '流程控制：if / else', type: 'document', content: '条件判断是程序分支的基础。掌握 if / elif / else 的语法、缩进规则与逻辑运算（and / or / not），并注意比较运算符的优先级。', url: '', duration_minutes: 15, knowledge_point_ids: [3] },
    { id: 3, course_id: 1, teacher_id: 1, title: '循环结构 for / while', type: 'document', content: '循环用于重复执行代码块。for 遍历序列，while 按条件循环。重点掌握 break / continue 与 else 子句，以及嵌套循环的时间复杂度意识。', url: '', duration_minutes: 25, knowledge_point_ids: [4] },
    { id: 4, course_id: 1, teacher_id: 1, title: '函数定义与调用', type: 'document', content: '函数是代码复用的基本单元。掌握 def 定义、参数传递（位置/关键字/默认/可变参数）、返回值，以及作用域规则（LEGB）。', url: '', duration_minutes: 30, knowledge_point_ids: [5] },
    { id: 5, course_id: 1, teacher_id: 1, title: '列表与元组', type: 'document', content: '列表是可变的序列类型，元组是不可变的。掌握切片、列表推导式、常用方法（append/extend/pop/sort），以及元组的打包与解包。', url: '', duration_minutes: 20, knowledge_point_ids: [6] },
    { id: 6, course_id: 2, teacher_id: 1, title: '查找算法：二分查找', type: 'document', content: '二分查找在有序序列中每次折半缩小范围，时间复杂度 O(log n)。重点理解边界条件（left/right 的更新）与终止条件。', url: '', duration_minutes: 20, knowledge_point_ids: [20] },
    { id: 7, course_id: 2, teacher_id: 1, title: '二叉排序树', type: 'document', content: '二叉排序树（BST）左小右大，中序遍历得到有序序列。掌握插入、查找、删除三大操作，理解退化为链表的最坏情况。', url: '', duration_minutes: 25, knowledge_point_ids: [21] },
    { id: 8, course_id: 3, teacher_id: 2, title: '选课系统的关系模型', type: 'document', content: '学生与课程是多对多关系。将选课记录拆为独立关系 Enrollment(student_id, course_id, term, grade)，以学号、课程号和学期为联合主键。练习：同学期允许重修两次时，如何避免覆盖第一次成绩？', url: '', duration_minutes: 10, knowledge_point_ids: [31,36] },
    { id: 9, course_id: 3, teacher_id: 2, title: 'SQL 分组统计与空值', type: 'document', content: '统计每门课已出分人数时，用 COUNT(grade) 排除未出分的记录。COUNT(*) 会计入整组所有行。请分别用 0 分、NULL 和 80 分构造一组数据，验证两种计数以及 AVG(grade) 的分母。', url: '', duration_minutes: 12, knowledge_point_ids: [32,33] },
    { id: 10, course_id: 4, teacher_id: 2, title: '划分训练集和验证集', type: 'document', content: '图像分类项目里，先按原始样本分组，再划分训练集和验证集。数据增强只应用于训练数据。如果先做旋转、裁切再划分，同一原图可能同时进入两侧，使验证准确率虚高。', url: '', duration_minutes: 10, knowledge_point_ids: [55,59,149] },
    { id: 11, course_id: 4, teacher_id: 2, title: '迁移学习与冻结参数', type: 'document', content: '小样本任务可以先冻结预训练卷积基，只训练新的分类头。分类头收敛后，再以小学习率解冻末端卷积块。请记录两阶段的训练损失和验证损失，判断微调是否有效。', url: '', duration_minutes: 12, knowledge_point_ids: [144,146,147] },
  ];
  db.insert(learningMaterial).values(materials.map(m=>({...m,created_at:fmtDate(-14)+'T08:00:00+08:00'}))).run();

  // 行为日志：体现「停留时长/重看次数 → 薄弱推断」的多样性
  const behaviors = [
    { student_id: 3, material_id: 1, watch_duration: 640, progress: 100, review_count: 1, is_completed: true, last_watched_at: fmtDate(-8) + ' 10:30:00' },
    { student_id: 3, material_id: 3, watch_duration: 1420, progress: 100, review_count: 3, is_completed: true, last_watched_at: fmtDate(-6) + ' 14:10:00' },
    { student_id: 4, material_id: 1, watch_duration: 520, progress: 100, review_count: 1, is_completed: true, last_watched_at: fmtDate(-9) + ' 09:00:00' },
    { student_id: 4, material_id: 4, watch_duration: 1500, progress: 100, review_count: 2, is_completed: true, last_watched_at: fmtDate(-5) + ' 16:00:00' },
    { student_id: 5, material_id: 2, watch_duration: 120, progress: 30, review_count: 1, is_completed: false, last_watched_at: fmtDate(-7) + ' 11:00:00' },
    { student_id: 5, material_id: 5, watch_duration: 1800, progress: 100, review_count: 4, is_completed: true, last_watched_at: fmtDate(-4) + ' 20:00:00' },
    { student_id: 10, material_id: 1, watch_duration: 2400, progress: 100, review_count: 5, is_completed: true, last_watched_at: fmtDate(-3) + ' 15:00:00' },
    { student_id: 7, material_id: 6, watch_duration: 700, progress: 100, review_count: 1, is_completed: true, last_watched_at: fmtDate(-2) + ' 10:00:00' },
  ];
  db.insert(learningBehaviorLog).values(behaviors.map(b=>({
    ...b,last_watched_at:b.last_watched_at.replace(' ','T')+'+08:00',
  }))).run();
  db.insert(systemConfig).values([
    { key: 'platform_name', value: '溯光 TracingLight', description: '平台名称' },
    { key: 'review_spot_ratio', value: '20', description: '主观题抽查比例(%)' },
    { key: 'auto_backup', value: 'off', description: '自动备份开关' },
  ]).run();
  db.insert(auditLog).values({
    operator_id: 13, operator_name: DEMO_ADMIN.real_name, action: 'initialize_demo',
    target_type: 'system', detail: '创建教学演示数据',
  }).run();
  db.insert(notification).values([
    { user_id: 3, type: 'assignment', title: '新作业发布', content: '请在作业列表中查看本周任务和截止时间', link: '/student/assignments', is_read: false },
    { user_id: 3, type: 'grade', title: '作业已批改', content: '作业批改已完成，请查看已公布的成绩与反馈', link: '/student/assignments', is_read: false },
    { user_id: 3, type: 'system', title: '欢迎使用溯光', content: '欢迎使用溯光智慧教育平台，开启你的学习之旅', link: '/student/overview', is_read: true },
    { user_id: 1, type: 'system', title: '批改提醒', content: '请检查作业批改进度和待复核记录', link: '/teacher/assignments', is_read: false },
  ]).run();
  const planSeed = [
    { student_id: 3, subject: 'Python程序设计', content: '复习变量与数据类型，完成5道练习题', plan_type: 'review', time_slot: '19:00-20:00', duration: 60, day: 1 },
    { student_id: 3, subject: 'Python程序设计', content: '流程控制专项练习（if/else 与循环）', plan_type: 'practice', time_slot: '19:00-20:30', duration: 90, day: 2 },
    { student_id: 3, subject: '数据结构与算法', content: '复习二分查找原理，刷3道题', plan_type: 'review', time_slot: '20:00-21:00', duration: 60, day: 3 },
    { student_id: 3, subject: 'Python程序设计', content: '函数定义与作用域整理笔记', plan_type: 'review', time_slot: '16:00-17:00', duration: 60, day: 4 },
    { student_id: 3, subject: '数据库原理', content: '关系模型与ER图预习', plan_type: 'preview', time_slot: '19:30-20:30', duration: 60, day: 5 },
    { student_id: 3, subject: '数据结构与算法', content: '二叉排序树插入删除练习', plan_type: 'practice', time_slot: '10:00-11:30', duration: 90, day: 6 },
    { student_id: 4, subject: 'Python程序设计', content: '列表推导式与切片练习', plan_type: 'practice', time_slot: '19:00-20:00', duration: 60, day: 1 },
    { student_id: 4, subject: 'Python程序设计', content: '字典与集合方法整理', plan_type: 'review', time_slot: '19:00-20:00', duration: 60, day: 2 },
    { student_id: 5, subject: 'Python程序设计', content: '循环结构重点复习（薄弱点）', plan_type: 'review', time_slot: '18:30-20:00', duration: 90, day: 1 },
  ].map((p) => ({
    student_id: p.student_id,
    course_id: p.subject === '数据结构与算法' ? 2 : p.subject === '数据库原理' ? 3 : 1,
    plan_name: `${p.subject} - ${p.content}`,
    plan_type: 'weekly',
    start_date: fmtDate(0),
    end_date: fmtDate(6),
    total_sessions: 1,
    completed_sessions: 0,
    status: 'pending',
    plan_date: fmtDate(p.day),
    time_slot: p.time_slot,
    subject: p.subject,
    content: p.content,
    duration_minutes: p.duration,
    is_ai_generated: false,
  }));
  db.insert(studyPlan).values(planSeed).run();
}
