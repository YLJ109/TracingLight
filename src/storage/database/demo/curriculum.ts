import { getDb } from '../db';
import { knowledgePoint, knowledgeGraphNode, knowledgeGraphEdge,
  abilityPoint, ideologyPoint, abilityKnowledge, ideologyKnowledge } from '../shared/schema';

export function curriculum(created_at:string) {
  const db = getDb();
  const KPS: (typeof knowledgePoint.$inferInsert & {id:number})[] = [];
  function kp(id: number, cid: number, name: string, diff: string, order: number, desc?: string) {
    KPS.push({ created_at, id, course_id: cid, name, difficulty: diff, sort_order: order, description: desc || null });
  }
  // Python (id 1-10)
  kp(1,1,'变量与数据类型','easy',1); kp(2,1,'运算符与表达式','easy',2);
  kp(3,1,'流程控制','easy',3); kp(4,1,'循环结构','medium',4);
  kp(5,1,'函数定义与调用','medium',5); kp(6,1,'列表与元组','medium',6);
  kp(7,1,'字典与集合','medium',7); kp(8,1,'文件操作','hard',8);
  kp(9,1,'异常处理','hard',9); kp(10,1,'面向对象基础','hard',10);
  // 数据结构 (id 11-26)
  kp(11,2,'线性表','medium',1); kp(12,2,'栈与队列','medium',2);
  kp(13,2,'链表进阶','hard',3); kp(14,2,'串与数组','medium',4);
  kp(15,2,'广义表','hard',5); kp(16,2,'树与二叉树','hard',6);
  kp(17,2,'哈夫曼树','hard',7); kp(18,2,'图的存储与遍历','hard',8);
  kp(19,2,'图的应用','hard',9); kp(20,2,'查找算法','medium',10);
  kp(21,2,'二叉排序树','hard',11); kp(22,2,'插入与选择排序','medium',12);
  kp(23,2,'交换与归并排序','hard',13); kp(24,2,'时间复杂度','easy',14);
  kp(25,2,'空间复杂度','easy',15); kp(26,2,'算法优化策略','hard',16);
  // 数据库原理 (id 31-44)
  kp(31,3,'关系模型与ER图','medium',1); kp(32,3,'SQL基础查询','easy',2);
  kp(33,3,'SQL高级查询','hard',3); kp(34,3,'索引与优化','hard',4);
  kp(35,3,'事务与并发控制','hard',5); kp(36,3,'数据库范式','medium',6);
  kp(37,3,'存储过程与触发器','hard',7); kp(38,3,'视图与权限管理','medium',8);
  kp(39,3,'数据库备份与恢复','medium',9); kp(40,3,'NoSQL数据库简介','easy',10);
  kp(41,3,'数据库设计方法论','medium',11); kp(42,3,'JDBC与数据库连接','medium',12);
  kp(43,3,'数据库安全与加密','hard',13); kp(44,3,'分布式数据库','hard',14);
  // 深度学习框架 (id 51-152) 102个知识点
  const dl = (id: number, name: string, diff: string, order: number) => kp(id, 4, name, diff, order);
  dl(51,'人工智能的概念','easy',1); dl(52,'机器学习的定义','easy',2);
  dl(53,'深度学习的定义','easy',3); dl(54,'AI/ML/DL三者关系','medium',4);
  dl(55,'监督学习','easy',5); dl(56,'无监督学习','medium',6);
  dl(57,'半监督学习','medium',7); dl(58,'强化学习','hard',8);
  dl(59,'训练数据与模型','medium',9); dl(60,'分类、决策与预测任务','medium',10);
  dl(61,'图像识别','medium',11); dl(62,'人脸识别','hard',12);
  dl(63,'图像分割','hard',13); dl(64,'自然语言处理','hard',14);
  dl(65,'语音识别','hard',15); dl(66,'TensorFlow框架','medium',16);
  dl(67,'Keras高级接口','easy',17); dl(68,'PyTorch框架','medium',18);
  dl(69,'主流框架比较','medium',19); dl(70,'深度学习工程流程','medium',20);
  dl(71,'NumPy数据类型','medium',21); dl(72,'ndarray数组对象','medium',22);
  dl(73,'数组创建函数','easy',23); dl(74,'数组属性','easy',24);
  dl(75,'数组索引','easy',25); dl(76,'数组切片','medium',26);
  dl(77,'数组广播','hard',27); dl(78,'数组逐元素运算','easy',28);
  dl(79,'NumPy随机函数','medium',29); dl(80,'数组形状变换','medium',30);
  dl(81,'Matplotlib图形要素','medium',31); dl(82,'折线图绘制','easy',32);
  dl(83,'直方图绘制','easy',33); dl(84,'饼图绘制','easy',34);
  dl(85,'绘图基本步骤','easy',35); dl(86,'scikit-learn数据集','medium',36);
  dl(87,'scikit-learn模型训练','medium',37); dl(88,'训练集验证集测试集','medium',38);
  dl(89,'模型评估指标','medium',39); dl(90,'张量的维度','hard',40);
  dl(91,'tf.constant常量张量','medium',41); dl(92,'张量索引','medium',42);
  dl(93,'tf.reshape形状变换','medium',43); dl(94,'张量数学运算','hard',44);
  dl(95,'自动求导GradientTape','hard',45); dl(96,'TensorBoard可视化','medium',46);
  dl(97,'生物神经元与感知器','medium',47); dl(98,'单层感知器','medium',48);
  dl(99,'前馈神经网络','hard',49); dl(100,'输入层隐藏层输出层','medium',50);
  dl(101,'阶跃函数','easy',51); dl(102,'Tanh函数','easy',52);
  dl(103,'Softmax函数','medium',53); dl(104,'前向传播','hard',54);
  dl(105,'均方误差损失函数','medium',55); dl(106,'梯度下降','hard',56);
  dl(107,'反向传播','hard',57); dl(108,'早停法','medium',58);
  dl(109,'感受野与局部连接','hard',59); dl(110,'卷积层','hard',60);
  dl(111,'填充与步长','medium',61); dl(112,'SAME与VALID填充','medium',62);
  dl(113,'池化层','medium',63); dl(114,'Flatten层','easy',64);
  dl(115,'VGG网络','hard',65); dl(116,'LeNet网络','medium',66);
  dl(117,'CNN图像分类流程','hard',67); dl(118,'词向量表示','hard',68);
  dl(119,'序列填充','medium',69); dl(120,'文本序列化','medium',70);
  dl(121,'循环神经网络概念','hard',71); dl(122,'隐藏状态','hard',72);
  dl(123,'序列输出与最终输出','medium',73); dl(124,'文本分类流程','hard',74);
  dl(125,'RNN时间步展开','hard',75);
  dl(126,'LSTM长短时记忆网络','hard',76); dl(127,'LSTM遗忘门','hard',77);
  dl(128,'LSTM输入门','hard',78); dl(129,'LSTM输出门','hard',79);
  dl(130,'GRU门控循环单元','hard',80); dl(131,'文本预测任务','hard',81);
  dl(132,'循环网络模型训练','hard',82);
  dl(133,'生成模型与判别模型','hard',83); dl(134,'随机噪声向量','medium',84);
  dl(135,'判别器损失','hard',85); dl(136,'生成器损失','hard',86);
  dl(137,'生成对抗训练','hard',87); dl(138,'DCGAN深度卷积GAN','hard',88);
  dl(139,'转置卷积层','hard',89); dl(140,'GAN训练步骤','hard',90);
  dl(141,'生成图像可视化','medium',91); dl(142,'真实样本与生成样本','medium',92);
  dl(143,'GAN评估指标','hard',93);
  dl(144,'迁移学习概念','medium',94); dl(145,'特征迁移','hard',95);
  dl(146,'冻结卷积基','hard',96); dl(147,'微调策略','hard',97);
  dl(148,'预训练模型选择','medium',98); dl(149,'数据增强技术','medium',99);
  dl(150,'领域自适应','hard',100); dl(151,'多任务学习','hard',101);
  dl(152,'迁移学习实战流程','hard',102);

  db.insert(knowledgePoint).values(KPS).run();
  const KGN: (typeof knowledgeGraphNode.$inferInsert & {id:number; display_order:number})[] = []; let nid = 0;
  const node = (kpId: number, cid: number, name: string, lvl: number, parentId: number|null, order: number, color: string, leaf: boolean) => {
    nid++; KGN.push({ created_at, id: nid, knowledge_point_id: kpId, course_id: cid, node_name: name, node_level: lvl, parent_node_id: parentId, display_order: order, color_hex: color, is_leaf: leaf });
    return nid;
  };

  // 课程1: Python程序设计
  const pyRoot = node(1,1,'Python程序设计',0,null,1,'#1e293b',false);
  const pyCh1 = node(1,1,'第1章 Python基础语法',1,pyRoot,1,'#0d9488',false);
  const pySec11 = node(1,1,'1.1 基本语法元素',2,pyCh1,1,'#14b8a6',false);
  node(1,1,'变量与数据类型',3,pySec11,1,'#99f6e4',true); node(2,1,'运算符与表达式',3,pySec11,2,'#99f6e4',true);
  const pySec12 = node(3,1,'1.2 输入与输出',2,pyCh1,2,'#14b8a6',false);
  node(3,1,'流程控制',3,pySec12,1,'#99f6e4',true); node(4,1,'循环结构',3,pySec12,2,'#99f6e4',true);
  const pyCh2 = node(5,1,'第2章 函数与模块',1,pyRoot,2,'#2563eb',false);
  const pySec21 = node(5,1,'2.1 函数定义',2,pyCh2,1,'#3b82f6',false);
  node(5,1,'函数定义与调用',3,pySec21,1,'#bfdbfe',true);
  const pySec22 = node(6,1,'2.2 复合数据类型',2,pyCh2,2,'#3b82f6',false);
  node(6,1,'列表与元组',3,pySec22,1,'#bfdbfe',true); node(7,1,'字典与集合',3,pySec22,2,'#bfdbfe',true);
  const pyCh3 = node(8,1,'第3章 文件与面向对象',1,pyRoot,3,'#7c3aed',false);
  const pySec31 = node(8,1,'3.1 文件与异常',2,pyCh3,1,'#8b5cf6',false);
  node(8,1,'文件操作',3,pySec31,1,'#ddd6fe',true); node(9,1,'异常处理',3,pySec31,2,'#ddd6fe',true);
  const pySec32 = node(10,1,'3.2 面向对象',2,pyCh3,2,'#8b5cf6',false);
  node(10,1,'面向对象基础',3,pySec32,1,'#ddd6fe',true);

  // 课程2: 数据结构与算法
  const dsRoot = node(11,2,'数据结构与算法',0,null,2,'#1e293b',false);
  const dsCh1 = node(11,2,'第1章 线性结构',1,dsRoot,1,'#0d9488',false);
  const dsSec11 = node(11,2,'1.1 线性表与链表',2,dsCh1,1,'#14b8a6',false);
  node(11,2,'线性表',3,dsSec11,1,'#99f6e4',true); node(13,2,'链表进阶',3,dsSec11,2,'#99f6e4',true);
  const dsSec12 = node(12,2,'1.2 栈与队列',2,dsCh1,2,'#14b8a6',false);
  node(12,2,'栈与队列',3,dsSec12,1,'#99f6e4',true); node(14,2,'串与数组',3,dsSec12,2,'#99f6e4',true); node(15,2,'广义表',3,dsSec12,3,'#99f6e4',true);
  const dsCh2 = node(16,2,'第2章 树与图',1,dsRoot,2,'#2563eb',false);
  const dsSec21 = node(16,2,'2.1 树结构',2,dsCh2,1,'#3b82f6',false);
  node(16,2,'树与二叉树',3,dsSec21,1,'#bfdbfe',true); node(17,2,'哈夫曼树',3,dsSec21,2,'#bfdbfe',true);
  const dsSec22 = node(18,2,'2.2 图结构',2,dsCh2,2,'#3b82f6',false);
  node(18,2,'图的存储与遍历',3,dsSec22,1,'#bfdbfe',true); node(19,2,'图的应用',3,dsSec22,2,'#bfdbfe',true);
  const dsCh3 = node(20,2,'第3章 查找与排序',1,dsRoot,3,'#7c3aed',false);
  const dsSec31 = node(20,2,'3.1 查找',2,dsCh3,1,'#8b5cf6',false);
  node(20,2,'查找算法',3,dsSec31,1,'#ddd6fe',true); node(21,2,'二叉排序树',3,dsSec31,2,'#ddd6fe',true);
  const dsSec32 = node(22,2,'3.2 排序',2,dsCh3,2,'#8b5cf6',false);
  node(22,2,'插入与选择排序',3,dsSec32,1,'#ddd6fe',true); node(23,2,'交换与归并排序',3,dsSec32,2,'#ddd6fe',true);
  const dsCh4 = node(24,2,'第4章 算法分析',1,dsRoot,4,'#db2777',false);
  const dsSec41 = node(24,2,'4.1 复杂度分析',2,dsCh4,1,'#ec4899',false);
  node(24,2,'时间复杂度',3,dsSec41,1,'#fbcfe8',true); node(25,2,'空间复杂度',3,dsSec41,2,'#fbcfe8',true); node(26,2,'算法优化策略',3,dsSec41,3,'#fbcfe8',true);

  // 课程3: 数据库原理
  const dbRoot = node(31,3,'数据库原理',0,null,3,'#1e293b',false);
  const dbCh1 = node(31,3,'第1章 数据库基础',1,dbRoot,1,'#0d9488',false);
  const dbSec11 = node(31,3,'1.1 关系模型',2,dbCh1,1,'#14b8a6',false);
  node(31,3,'关系模型与ER图',3,dbSec11,1,'#99f6e4',true); node(36,3,'数据库范式',3,dbSec11,2,'#99f6e4',true); node(41,3,'数据库设计方法论',3,dbSec11,3,'#99f6e4',true);
  const dbSec12 = node(32,3,'1.2 SQL基础',2,dbCh1,2,'#14b8a6',false);
  node(32,3,'SQL基础查询',3,dbSec12,1,'#99f6e4',true); node(38,3,'视图与权限管理',3,dbSec12,2,'#99f6e4',true);
  const dbCh2 = node(33,3,'第2章 高级SQL与优化',1,dbRoot,2,'#2563eb',false);
  const dbSec21 = node(33,3,'2.1 高级查询',2,dbCh2,1,'#3b82f6',false);
  node(33,3,'SQL高级查询',3,dbSec21,1,'#bfdbfe',true); node(34,3,'索引与优化',3,dbSec21,2,'#bfdbfe',true); node(37,3,'存储过程与触发器',3,dbSec21,3,'#bfdbfe',true);
  const dbSec22 = node(35,3,'2.2 事务与安全',2,dbCh2,2,'#3b82f6',false);
  node(35,3,'事务与并发控制',3,dbSec22,1,'#bfdbfe',true); node(43,3,'数据库安全与加密',3,dbSec22,2,'#bfdbfe',true); node(42,3,'JDBC与数据库连接',3,dbSec22,3,'#bfdbfe',true);
  const dbCh3 = node(39,3,'第3章 高级主题',1,dbRoot,3,'#7c3aed',false);
  const dbSec31 = node(39,3,'3.1 运维与NoSQL',2,dbCh3,1,'#8b5cf6',false);
  node(39,3,'数据库备份与恢复',3,dbSec31,1,'#ddd6fe',true); node(40,3,'NoSQL数据库简介',3,dbSec31,2,'#ddd6fe',true); node(44,3,'分布式数据库',3,dbSec31,3,'#ddd6fe',true);

  // 课程4: 深度学习框架 (7项目)
  const PC: [string,string,string][] = [['#0d9488','#14b8a6','#99f6e4'],['#2563eb','#3b82f6','#bfdbfe'],['#7c3aed','#8b5cf6','#ddd6fe'],['#db2777','#ec4899','#fbcfe8'],['#d97706','#f59e0b','#fde68a'],['#0891b2','#06b6d4','#a5f3fc'],['#65a30d','#84cc16','#d9f99d']];
  const dlRoot = node(51,4,'深度学习框架',0,null,4,'#1e293b',false);
  // 项目一
  const p1 = node(51,4,'项目一 搭建深度学习开发环境',1,dlRoot,1,PC[0][0],false);
  const p1s1 = node(51,4,'人工智能与深度学习导论',2,p1,1,PC[0][1],false);
  [51,52,53,54,55,56,57,58,59,60].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p1s1,i+1,PC[0][2],true));
  const p1s2 = node(61,4,'应用领域与框架生态',2,p1,2,PC[0][1],false);
  [61,62,63,64,65,66,67,68,69,70].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p1s2,i+1,PC[0][2],true));
  // 项目二
  const p2 = node(71,4,'项目二 夯实深度学习开发基础',1,dlRoot,2,PC[1][0],false);
  const p2s1 = node(71,4,'NumPy科学计算',2,p2,1,PC[1][1],false);
  [71,72,73,74,75,76,77,78,79,80].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p2s1,i+1,PC[1][2],true));
  const p2s2 = node(81,4,'可视化与机器学习库',2,p2,2,PC[1][1],false);
  [81,82,83,84,85,86,87,88,89].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p2s2,i+1,PC[1][2],true));
  const p2s3 = node(90,4,'TensorFlow基础操作',2,p2,3,PC[1][1],false);
  [90,91,92,93,94,95,96].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p2s3,i+1,PC[1][2],true));
  // 项目三
  const p3 = node(97,4,'项目三 构建神经网络',1,dlRoot,3,PC[2][0],false);
  const p3s1 = node(97,4,'神经元与网络结构',2,p3,1,PC[2][1],false);
  [97,98,99,100].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p3s1,i+1,PC[2][2],true));
  const p3s2 = node(101,4,'激活函数',2,p3,2,PC[2][1],false);
  [101,102,103].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p3s2,i+1,PC[2][2],true));
  const p3s3 = node(104,4,'训练与优化',2,p3,3,PC[2][1],false);
  [104,105,106,107,108].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p3s3,i+1,PC[2][2],true));
  // 项目四
  const p4 = node(109,4,'项目四 卷积神经网络',1,dlRoot,4,PC[3][0],false);
  const p4s1 = node(109,4,'CNN基本思想',2,p4,1,PC[3][1],false);
  [109,110,111,112,113,114].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p4s1,i+1,PC[3][2],true));
  const p4s2 = node(115,4,'经典CNN与实践',2,p4,2,PC[3][1],false);
  [115,116,117].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p4s2,i+1,PC[3][2],true));
  const p4s3 = node(118,4,'自然语言数据处理',2,p4,3,PC[3][1],false);
  [118,119,120,121].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p4s3,i+1,PC[3][2],true));
  const p4s4 = node(122,4,'循环神经网络结构',2,p4,4,PC[3][1],false);
  [122,123,124,125].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p4s4,i+1,PC[3][2],true));
  // 项目五
  const p5 = node(126,4,'项目五 循环神经网络',1,dlRoot,5,PC[4][0],false);
  const p5s1 = node(126,4,'门控循环网络',2,p5,1,PC[4][1],false);
  [126,127,128,129,130,131,132].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p5s1,i+1,PC[4][2],true));
  // 项目六
  const p6 = node(133,4,'项目六 生成对抗神经网络',1,dlRoot,6,PC[5][0],false);
  const p6s1 = node(133,4,'GAN模型与训练',2,p6,1,PC[5][1],false);
  [133,134,135,136,137,138,139,140,141].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p6s1,i+1,PC[5][2],true));
  const p6s2 = node(142,4,'生成对抗网络核心知识点',2,p6,2,PC[5][1],false);
  [142,143].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p6s2,i+1,PC[5][2],true));
  // 项目七
  const p7 = node(144,4,'项目七 迁移学习',1,dlRoot,7,PC[6][0],false);
  const p7s1 = node(144,4,'迁移学习原理',2,p7,1,PC[6][1],false);
  [144,145,146,147,148,149,150,151,152].forEach((id,i)=>node(id,4,KPS.find(k=>k.id===id)!.name,3,p7s1,i+1,PC[6][2],true));

  db.insert(knowledgeGraphNode).values(KGN).run();
  const KGE: (typeof knowledgeGraphEdge.$inferInsert)[] = []; let eid = 0;
  const edge = (from:number, to:number, type:string, desc:string) => { eid++; KGE.push({id:eid, from_node_id:from, to_node_id:to, relation_type:type, description:desc}); };

  for (const n of KGN) {
    if (n.parent_node_id) edge(n.parent_node_id, n.id, 'belong_to', '');
  }
  const byTopic = new Map(KGN.filter(n => n.node_level === 3).map(n => [n.knowledge_point_id, n]));
  function requires(from:number,to:number) {
    const start = byTopic.get(from);
    const end = byTopic.get(to);
    if (!start || !end || start.course_id !== end.course_id) throw new Error('无效的知识点依赖 ' + from + ' -> ' + to);
    edge(start.id, end.id, 'prerequisite', start.node_name + ' → ' + end.node_name);
  }
  for (const [from,to] of [[1,3],[3,4],[1,5],[5,6],[6,7],[20,21],[31,32],[32,33],[33,34],[34,35]]) requires(from,to);
  // 课程4 DL 项目间
  const dlL1 = KGN.filter(n=>n.course_id===4&&n.node_level===1).sort((a,b)=>a.display_order-b.display_order);
  for (let i=0;i<dlL1.length-1;i++) edge(dlL1[i].id,dlL1[i+1].id,'prerequisite','');
  db.insert(knowledgeGraphEdge).values(KGE).run();
  const abilities = [
    { id: 1, name: '计算思维', description: '将问题抽象为可计算模型的思维能力', course_id: 1 },
    { id: 2, name: '逻辑推理', description: '程序逻辑与流程控制推理能力', course_id: 1 },
    { id: 3, name: '编程实践', description: '编写、调试与优化代码的动手能力', course_id: 1 },
    { id: 4, name: '工程规范', description: '代码规范、文档与工程化能力', course_id: 1 },
  ];
  const ideologies = [
    { id: 1, name: '家国情怀', description: '科技报国、服务国家战略', course_id: 1 },
    { id: 2, name: '科学精神', description: '求真务实、严谨治学', course_id: 1 },
    { id: 3, name: '工程伦理', description: '技术应用的伦理责任', course_id: 1 },
    { id: 4, name: '创新意识', description: '勇于探索、开拓创新', course_id: 1 },
  ];
  db.insert(abilityPoint).values(abilities).run();
  db.insert(ideologyPoint).values(ideologies).run();

  const abilityLinks = [
    { ability_id: 1, knowledge_id: 1 }, { ability_id: 1, knowledge_id: 3 },
    { ability_id: 2, knowledge_id: 3 }, { ability_id: 2, knowledge_id: 4 },
    { ability_id: 3, knowledge_id: 5 }, { ability_id: 3, knowledge_id: 6 },
    { ability_id: 3, knowledge_id: 8 }, { ability_id: 4, knowledge_id: 10 },
  ];
  const ideologyLinks = [
    { ideology_id: 1, knowledge_id: 8 }, { ideology_id: 1, knowledge_id: 10 },
    { ideology_id: 2, knowledge_id: 1 }, { ideology_id: 2, knowledge_id: 2 },
    { ideology_id: 3, knowledge_id: 9 }, { ideology_id: 4, knowledge_id: 5 },
    { ideology_id: 4, knowledge_id: 6 },
  ];
  db.insert(abilityKnowledge).values(abilityLinks).run();
  db.insert(ideologyKnowledge).values(ideologyLinks).run();
  return KPS;
}
