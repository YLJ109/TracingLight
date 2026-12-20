import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { getDb } from '../db';
import { answer, assignment, gradingTask, question } from '../shared/schema';
import { eq } from 'drizzle-orm';
import type { DemoContext } from './context';

/**
 * 实验报告演示数据：四门课各 3 个独立实验报告作业（共 12 个），每个作业仅 1 道实验题。
 * 实验内容依据多所高校公开实验教学大纲整理（真实课程实验），不使用任何真实学生报告。
 * 演示报告由 services/documents/demo_lab_report.py 现场生成，署名演示学生，报告采用统一实验报告格式。
 *
 * 状态分布（每门课）：
 *   实验一 = 已提交且成绩已公布（含 AI 批注：亮点 + 扣分点）
 *   实验二 = 已提交、待批改
 *   实验三 = 待做（未提交）
 */
interface Lab {
  courseId: number;
  teacherId: number;
  pointId: number;
  title: string;
  purpose: string;
  requirement: string;
  /** 教师随题下发的实验报告模板字段（参考标准实验报告格式） */
  template: Record<string, string>;
  /** 演示学生报告正文（按段落标题组织），用于生成 .docx 附件 */
  report: Array<{ heading: string; body: string }>;
}

const TEMPLATE_FIELDS = {
  experiment_name: '实验名称',
  materials: '实验材料及器材',
  purpose: '实验目的',
  steps: '实验步骤',
  data_record: '数据记录',
  result_analysis: '结果与分析',
  conclusion: '实验结论',
};

const LABS: Lab[] = [
  // ================= 课程1 Python程序设计（教师1） =================
  {
    courseId: 1, teacherId: 1, pointId: 3,
    title: '实验一 Python 环境搭建与基本语法',
    purpose: '掌握 Python 解释器与 IDLE/PyCharm 的使用；熟悉变量、数字、字符串、运算符与表达式；掌握基本输入输出。',
    requirement: '安装 Python 3.x 并验证；用 pip 安装 numpy、matplotlib；编写程序完成四则运算、格式化输出、字符串切片并截图。提交实验报告，含目的、内容、步骤、运行结果与总结，代码需有注释。',
    template: { experiment_name: 'Python 环境搭建与基本语法', materials: '计算机、Python 3.x、IDLE/PyCharm、pip', purpose: '掌握 Python 环境与基本语法', steps: '安装→验证→编写示例→运行截图', data_record: '记录版本号与运行结果', result_analysis: '分析输出结果是否符合预期', conclusion: '总结环境搭建与语法要点' },
    report: [
      { heading: '一、实验目的', body: '掌握 Python 解释器与开发环境的使用；熟悉变量、数字、字符串及运算符表达式；掌握基本输入输出与 pip 安装扩展库。' },
      { heading: '二、实验原理', body: 'Python 是解释型语言，通过解释器逐行执行。变量是对象的引用，无需显式声明类型；表达式由运算符与操作数构成，不同类型遵循各自的运算规则。' },
      { heading: '三、实验仪器', body: '计算机一台；Windows 11 操作系统；Python 3.11；IDLE 与 PyCharm 2023.' },
      { heading: '四、实验内容与步骤', body: '1. 安装 Python 3.11 并配置环境变量，在命令行验证 python --version。\n2. 使用 pip 安装 numpy、matplotlib。\n3. 编写程序实现两数四则运算、格式化输出、字符串切片。\n4. 运行程序并记录输出，截图保存。' },
      { heading: '五、实验结果与分析', body: '程序正常运行，四则运算与格式化输出均符合预期。字符串切片验证了索引区间为左闭右开。初次运行时因中文编码报错，指定 encoding=utf-8 后解决。' },
      { heading: '六、实验心得', body: '通过本次实验熟悉了 Python 开发环境，理解了变量与表达式的行为。遇到编码问题时通过查阅资料独立解决，提升了调试能力。' },
    ],
  },
  {
    courseId: 1, teacherId: 1, pointId: 4,
    title: '实验二 程序控制结构（选择与循环）',
    purpose: '掌握顺序、分支、循环三种基本结构；熟练使用 if/elif/else、for、while 及 break/continue。',
    requirement: '实现闰年判断、素数输出、鸡兔同笼、猜数游戏等程序；正确使用 random 与 range；提交报告含关键代码与运行截图。',
    template: { experiment_name: '程序控制结构', materials: '计算机、Python 3.x、IDLE', purpose: '掌握选择与循环结构', steps: '分析→编码→调试→测试', data_record: '记录典型输入与输出', result_analysis: '分析边界条件与循环效率', conclusion: '总结控制结构使用要点' },
    report: [
      { heading: '一、实验目的', body: '掌握顺序、分支、循环三种基本结构，能根据问题选择合适的控制流程。' },
      { heading: '二、实验原理', body: '分支结构依据条件表达式的真假选择执行路径；循环结构重复执行语句块，for 用于遍历序列，while 用于条件循环，break/continue 控制循环流程。' },
      { heading: '三、实验仪器', body: '计算机一台；Python 3.11；IDLE。' },
      { heading: '四、实验内容与步骤', body: '1. 编写闰年判断程序，能被 4 整除且不能被 100 整除（或能被 400 整除）为闰年。\n2. 输出 100 以内所有素数，使用嵌套循环与标志变量。\n3. 实现猜数游戏，用 random 生成目标数，while 循环接受输入。' },
      { heading: '五、实验结果与分析', body: '各程序均通过测试。闰年判断对 2000、1900、2024 等边界年份结果正确；素数输出完整。猜数游戏能正确提示大小。' },
      { heading: '六、实验心得', body: '掌握了分支与循环的嵌套使用，认识到边界条件测试的重要性，猜数游戏让我对循环交互有了直观理解。' },
    ],
  },
  {
    courseId: 1, teacherId: 1, pointId: 6,
    title: '实验三 组合数据类型（列表、字典与集合）',
    purpose: '掌握列表、元组、字典、集合的创建与常用方法；能用推导式组织批量数据。',
    requirement: '用列表统计学生成绩的最值均值；用字典更新员工工资；用集合去重；用循环与推导式两种方式生成平方数列表。提交报告含代码与结果。',
    template: { experiment_name: '组合数据类型', materials: '计算机、Python 3.x', purpose: '掌握列表/字典/集合的使用', steps: '建表→操作→统计→对比', data_record: '记录统计结果', result_analysis: '分析不同数据结构适用场景', conclusion: '总结组合数据类型要点' },
    report: [],
  },

  // ================= 课程2 数据结构与算法（教师1） =================
  {
    courseId: 2, teacherId: 1, pointId: 11,
    title: '实验一 顺序表的基本运算实现',
    purpose: '掌握线性表的顺序存储结构；熟练掌握顺序表的建立、插入、删除、查找与遍历操作。',
    requirement: '实现顺序表初始化、插入、删除、查找、逆转、求表长；合并两个有序顺序表并保持有序；分析时间复杂度。提交报告含关键算法与测试结果。',
    template: { experiment_name: '顺序表的基本运算', materials: '计算机、C/C++ 或 Python', purpose: '掌握顺序存储结构及基本运算', steps: '定义结构→实现运算→测试→分析', data_record: '记录操作结果与比较次数', result_analysis: '分析时间复杂度', conclusion: '总结顺序表特点' },
    report: [
      { heading: '一、实验目的', body: '掌握线性表的顺序存储结构，熟练实现建立、插入、删除、查找与遍历等基本运算。' },
      { heading: '二、实验原理', body: '顺序表用一组连续的存储单元依次存放数据元素，逻辑相邻即物理相邻，可通过下标随机访问，插入删除需移动元素。' },
      { heading: '三、实验仪器', body: '计算机一台；Dev-C++ / Python 3.11。' },
      { heading: '四、实验内容与步骤', body: '1. 定义顺序表结构，实现初始化、求表长、判空。\n2. 实现指定位置的插入与删除，注意边界与元素移动。\n3. 实现顺序表逆转与两个有序表合并。\n4. 编写测试数据验证各运算正确性。' },
      { heading: '五、实验结果与分析', body: '各运算均正确。合并有序表采用双指针，时间复杂度 O(m+n)。插入删除平均需移动约一半元素，时间复杂度 O(n)。' },
      { heading: '六、实验心得', body: '加深了对顺序存储的理解，认识到随机访问快而插入删除慢的特点，双指针合并算法简洁高效。' },
    ],
  },
  {
    courseId: 2, teacherId: 1, pointId: 13,
    title: '实验二 单链表的实现与应用',
    purpose: '掌握链式存储结构与带头结点单链表；能把链表算法转换为程序实现。',
    requirement: '用头插法/尾插法建立单链表；实现插入、删除、查找、逆序；合并两个有序链表。提交报告含算法描述与测试。',
    template: { experiment_name: '单链表的实现与应用', materials: '计算机、C/C++ 或 Python', purpose: '掌握链式存储结构', steps: '建链→插入删除→逆序→合并', data_record: '记录遍历结果', result_analysis: '分析链表操作复杂度', conclusion: '总结链表与顺序表差异' },
    report: [],
  },
  {
    courseId: 2, teacherId: 1, pointId: 16,
    title: '实验三 二叉树的建立与遍历',
    purpose: '掌握二叉树性质、二叉链表存储及先序/中序/后序/层次遍历。',
    requirement: '按扩展先序序列建立二叉树；实现四种遍历并输出结果；求树高与叶子结点数。提交报告含遍历序列与分析。',
    template: { experiment_name: '二叉树的建立与遍历', materials: '计算机、C/C++ 或 Python', purpose: '掌握二叉树存储与遍历', steps: '建树→四种遍历→求树高', data_record: '记录遍历序列', result_analysis: '分析递归遍历过程', conclusion: '总结遍历算法特点' },
    report: [],
  },

  // ================= 课程3 数据库原理（教师2） =================
  {
    courseId: 3, teacherId: 2, pointId: 32,
    title: '实验一 数据库与基本表的创建',
    purpose: '掌握 DDL 创建、修改、删除数据库和表；理解数据类型与完整性约束。',
    requirement: '创建学生-课程数据库，建 xs、kc、sc 三表（含主码、外码、性别 f/m 与年龄检查约束）；用 ALTER 修改表结构并录入数据。提交报告含 SQL 与结果截图。',
    template: { experiment_name: '数据库与基本表的创建', materials: '计算机、MySQL 8.0', purpose: '掌握 DDL 与完整性约束', steps: '建库→建表→约束→录入', data_record: '记录表结构与数据', result_analysis: '分析约束是否生效', conclusion: '总结 DDL 要点' },
    report: [
      { heading: '一、实验目的', body: '掌握使用 SQL 语句创建、修改、删除数据库和基本表，理解主键、外键与检查约束。' },
      { heading: '二、实验原理', body: 'DDL 用于定义数据库对象。主键保证实体完整性，外键保证参照完整性，CHECK 约束实现域完整性。' },
      { heading: '三、实验仪器', body: '计算机一台；MySQL 8.0；Navicat / mysql 命令行。' },
      { heading: '四、实验内容与步骤', body: '1. 创建数据库 xscj。\n2. 建立学生表 xs、课程表 kc、选课表 sc，设置主键与外键。\n3. 为 xs 表添加性别 CHECK（f/m）与年龄不超过 35 的约束。\n4. 用 ALTER 修改表结构，录入测试数据。' },
      { heading: '五、实验结果与分析', body: '三表创建成功，外键关联正确。插入性别为 x 的记录被拒绝，说明 CHECK 约束生效；年龄 36 被拒绝，约束有效。' },
      { heading: '六、实验心得', body: '掌握了建库建表与约束设置，理解了三类完整性的实际作用，认识到设计阶段约束定义的重要性。' },
    ],
  },
  {
    courseId: 3, teacherId: 2, pointId: 33,
    title: '实验二 SQL 数据查询',
    purpose: '掌握 SELECT 基本查询、条件筛选、排序、聚合分组与多表连接查询。',
    requirement: '完成简单查询、投影排序、分组统计、等值连接、自连接与外连接；写出符合规范的 SQL 语句并验证结果。',
    template: { experiment_name: 'SQL 数据查询', materials: '计算机、MySQL 8.0', purpose: '掌握 SELECT 查询与连接', steps: '单表查询→分组→连接→验证', data_record: '记录查询结果', result_analysis: '分析查询结果正确性', conclusion: '总结查询语句要点' },
    report: [],
  },
  {
    courseId: 3, teacherId: 2, pointId: 34,
    title: '实验三 索引、视图与数据完整性',
    purpose: '掌握索引建立、视图创建与使用；理解并实现数据完整性与安全性。',
    requirement: '为关键字建索引；创建视图并通过视图查询更新数据；用规则对象与外键实现域与参照完整性；创建用户并分配权限。',
    template: { experiment_name: '索引、视图与数据完整性', materials: '计算机、MySQL 8.0', purpose: '掌握索引/视图/完整性', steps: '建索引→建视图→设约束→授权', data_record: '记录执行结果', result_analysis: '分析索引与视图作用', conclusion: '总结完整性与安全性要点' },
    report: [],
  },

  // ================= 课程4 深度学习框架（教师2） =================
  {
    courseId: 4, teacherId: 2, pointId: 55,
    title: '实验一 深度学习环境配置与张量基础',
    purpose: '了解深度学习框架架构；掌握张量的创建、运算、广播机制及与 NumPy 的相互转换。',
    requirement: '安装 Anaconda 与 PyTorch；完成张量创建、运算、广播、Tensor 与 NumPy 互转及 GPU 迁移练习。提交报告含关键代码与运行结果。',
    template: { experiment_name: '深度学习环境配置与张量基础', materials: '计算机、Python 3.8+、Anaconda、PyTorch', purpose: '掌握环境配置与张量操作', steps: '安装→张量运算→广播→互转', data_record: '记录张量形状与输出', result_analysis: '分析广播与维度变化', conclusion: '总结张量操作要点' },
    report: [
      { heading: '一、实验目的', body: '了解 PyTorch 框架基本特点；掌握张量的表示方法、基本运算、广播机制以及与 NumPy 的相互转换。' },
      { heading: '二、实验原理', body: '张量是深度学习框架中的基本数据结构，可视为多维数组。广播机制允许不同形状张量按规则进行逐元素运算，GPU 迁移可加速大规模计算。' },
      { heading: '三、实验仪器', body: '计算机一台；Windows 11；Python 3.10；PyTorch 2.x；Jupyter Notebook。' },
      { heading: '四、实验内容与步骤', body: '1. 通过 Anaconda 创建虚拟环境并安装 PyTorch。\n2. 创建不同形状的张量，完成加减乘除与矩阵乘法。\n3. 验证广播机制，观察维度扩展规则。\n4. 实现 Tensor 与 NumPy 数组互转，并尝试迁移到 GPU。' },
      { heading: '五、实验结果与分析', body: '各运算结果正确。形状 (3,1) 与 (1,4) 的张量相加得到 (3,4)，验证了广播机制。Tensor 与 NumPy 互转共享内存，修改会相互影响。' },
      { heading: '六、实验心得', body: '通过本次实验熟悉了张量操作，理解了广播规则的实用价值，为后续模型构建打下基础。' },
    ],
  },
  {
    courseId: 4, teacherId: 2, pointId: 56,
    title: '实验二 线性回归模型',
    purpose: '理解线性回归原理；掌握损失函数、梯度下降与模型训练评估流程。',
    requirement: '用张量与自动求导从零实现线性回归；再用 nn.Module 实现并对比；绘制损失下降曲线，报告含代码与曲线图。',
    template: { experiment_name: '线性回归模型', materials: '计算机、Python、PyTorch、matplotlib', purpose: '掌握线性回归建模与训练', steps: '造数据→定义损失→迭代优化→绘图', data_record: '记录每轮损失值', result_analysis: '分析损失收敛情况', conclusion: '总结训练流程要点' },
    report: [],
  },
  {
    courseId: 4, teacherId: 2, pointId: 57,
    title: '实验三 卷积神经网络与图像分类',
    purpose: '理解卷积、池化与全连接层原理；应用卷积神经网络完成图像分类任务。',
    requirement: '搭建 CNN 在 MNIST/CIFAR-10 上训练测试；绘制训练损失与准确率曲线、混淆矩阵；对比 CNN 与全连接网络性能。',
    template: { experiment_name: '卷积神经网络与图像分类', materials: '计算机、Python、PyTorch、MNIST 数据集', purpose: '掌握 CNN 构建与图像分类', steps: '加载数据→搭建网络→训练→评估', data_record: '记录训练/测试准确率', result_analysis: '分析曲线与混淆矩阵', conclusion: '总结 CNN 优势' },
    report: [],
  },
];

/** 生成演示报告 docx（不含真实学生信息），返回私有附件相对路径。 */
function generateReportDoc(
  lab: Lab, student: string, studentId: string, createdAt: string,
): { name: string; path: string; size: number; mime: string } | null {
  const local = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
  const python = existsSync(local) ? local : process.platform === 'win32' ? 'python' : 'python3';
  const payload = {
    course: COURSE_NAMES[lab.courseId], title: lab.title,
    student, student_id: studentId, sections: lab.report,
  };
  // 固定文件名（按课程+实验名派生），重复生成时覆盖而非累积残留附件。
  const seed = Buffer.from(`${lab.courseId}:${lab.title}`, 'utf8');
  const digest = createHash('md5').update(seed).digest('hex');
  const id = `${STUDENT_ID}-${digest}.docx`;
  const dir = resolve(process.env.ASSIGNMENT_ATTACHMENT_DIR || 'data/assignment-attachments');
  mkdirSync(dir, { recursive: true });
  const target = join(dir, id);
  const result = spawnSync(python, ['-B', 'services/documents/demo_lab_report.py'], {
    input: Buffer.from(JSON.stringify(payload), 'utf8'),
    windowsHide: true, timeout: 15000, maxBuffer: 8 * 1024 * 1024,
  });
  if (result.status !== 0 || !result.stdout?.length) return null;
  writeFileSync(target, result.stdout);
  return {
    name: `${lab.title}_实验报告.docx`,
    path: 'api/assignment-attachments/' + id,
    size: result.stdout.length,
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
}

const COURSE_NAMES: Record<number, string> = {
  1: 'Python程序设计', 2: '数据结构与算法', 3: '数据库原理', 4: '深度学习框架',
};
const STUDENT_ID = 3;
const STUDENT_NAME = '蒋哲'; // 演示账号 stu_0_0 的姓名，非真实报告作者
const STUDENT_NO = '2024030001';
const TEACHER_IDS: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 2 };

export function addLabReports(ctx: DemoContext) {
  const db = getDb();
  const createdAt = ctx.at(-6, '09:00');

  for (let i = 0; i < LABS.length; i++) {
    const lab = LABS[i];
    const perCourse = i % 3; // 0=实验一(已批改), 1=实验二(已提交待批改), 2=实验三(待做)

    // 每个实验报告作业 = 1 道 attachment 题，满分 100
    const q = db.insert(question).values({
      course_id: lab.courseId, knowledge_point_id: lab.pointId, question_type: 'attachment',
      difficulty: 'medium', content: `${lab.title}\n\n【实验目的】${lab.purpose}\n【实验要求】${lab.requirement}`,
      options: { template: lab.template },
      answer: lab.requirement, analysis: '按实验报告完整性、原理正确性、数据合理性与结论严谨性综合评分。',
      default_score: 100, source: 'manual', created_at: createdAt,
    }).returning({ id: question.id }).get();

    // 时间：已提交/待批改为过去截止；待做为未来截止
    const start = perCourse === 2 ? ctx.at(-1, '08:00') : ctx.at(-7, '08:00');
    const end = perCourse === 2 ? ctx.at(5, '23:59') : ctx.at(-1, '23:59');
    const isGraded = perCourse === 0;
    const isSubmitted = perCourse === 0 || perCourse === 1;

    const asgn = db.insert(assignment).values({
      course_id: lab.courseId, teacher_id: TEACHER_IDS[lab.courseId],
      title: `实验报告 · ${lab.title}`,
      description: lab.requirement,
      question_ids: [q.id], total_score: 100,
      start_time: start, end_time: end, status: 'published',
      allow_resubmit: false, review_mode: 'teacher_review', has_subjective: true,
      grades_published: isGraded,
      question_scores: { [q.id]: 100 },
      created_at: createdAt,
    }).returning({ id: assignment.id }).get();

    if (!isSubmitted) continue;

    // 演示报告：实验一/二都有真实合理的提交内容（用标准报告字段 + docx 附件）
    const doc = lab.report.length ? generateReportDoc(lab, STUDENT_NAME, STUDENT_NO, createdAt) : null;
    const files = doc ? [doc] : [];
    const answerJson = JSON.stringify({
      files,
      template: {
        experiment_name: lab.title,
        materials: lab.template.materials,
        purpose: lab.purpose,
        steps: lab.template.steps,
        data_record: lab.template.data_record,
        result_analysis: lab.template.result_analysis,
        conclusion: lab.report.length ? lab.report[lab.report.length - 1].body : lab.template.conclusion,
      },
    });

    const ans = db.insert(answer).values({
      assignment_id: asgn.id, student_id: STUDENT_ID, question_id: q.id,
      student_answer: answerJson, is_submitted: true, submitted_at: ctx.at(-2, '21:30'),
      created_at: createdAt,
    }).returning({ id: answer.id }).get();

    if (isGraded) {
      db.insert(gradingTask).values({
        answer_id: ans.id, assignment_id: asgn.id, student_id: STUDENT_ID, question_id: q.id,
        knowledge_point_id: lab.pointId, full_score: 100, question_type: 'attachment',
        reference_answer: lab.requirement, student_answer: answerJson,
        total_score: 92, status: 'completed',
        dimension_scores: { knowledge_accuracy: 46, logic_completeness: 28, expression_clarity: 18, expansion: 8 },
        annotations: [
          { content: '实验步骤', type: 'strength', comment: '亮点：实验步骤完整清晰，关键环节配有截图说明，可复现性好。', point_deduction: 0 },
          { content: '实验心得', type: 'strength', comment: '亮点：心得结合了实际遇到的问题与解决办法，反思具体、有个人化细节。', point_deduction: 0 },
          { content: '结果与分析', type: 'omission', comment: '结果分析偏定性，建议补充具体数值或曲线对比以增强说服力。', point_deduction: 5 },
          { content: '实验仪器', type: 'incomplete', comment: '实验环境未列出关键软件的具体版本号，记录不够精确。', point_deduction: 3 },
        ],
        overall_comment: '报告结构完整、步骤清晰，原理阐述正确；建议补充量化分析与版本号。',
        error_type: 'incomplete', completed_at: ctx.at(-1, '10:00'), created_at: createdAt,
      }).run();
    }
  }
}
