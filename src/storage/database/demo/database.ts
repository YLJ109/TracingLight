import type { BankItem } from './types';

const items: BankItem[] = [];
type Level = BankItem['difficulty'];

function choice(knowledge_point_id:number, difficulty:Level, content:string, choices:string[], answer:string, analysis:string) {
  const options=choices.map((label,i)=>String.fromCharCode(65+i)+'. '+label);
  items.push({knowledge_point_id,difficulty,content,options,answer,analysis,
    question_type:answer.includes(',')?'multiple_choice':'single_choice'});
}

function judge(knowledge_point_id:number, difficulty:Level, content:string, correct:boolean, analysis:string) {
  items.push({knowledge_point_id,difficulty,content,options:['正确','错误'],answer:correct?'正确':'错误',analysis,question_type:'judgment'});
}

function written(question_type:'fill_blank'|'short_answer'|'code', knowledge_point_id:number, difficulty:Level,
  content:string, answer:string|number, analysis:string) {
  items.push({knowledge_point_id,difficulty,content,options:null,answer:String(answer),analysis,question_type});
}

// 关系建模、函数依赖与模式分解
choice(31, 'easy', '同一本教材可有多册馆藏，图书馆为每册分配唯一条码，借阅时必须区分每一册。最适合作为馆藏册主键的是哪一项？',
  ['书名', '馆藏条码', '作者姓名', '出版年份'], 'B', '馆藏条码唯一标识实物副本，同一版的其他信息通常相同。');
choice(31, 'medium', '同一学生可以在不同学期重修一门课，每学期至多选一次。选课记录的最小自然键是？',
  ['学号', '学号与课程号', '课程号与学期', '学号、课程号与学期'], 'D', '去掉学期会把重修视为重复，去掉另外任一项也不能区分全部选课。');
choice(31, 'medium', '实验室预约表的组合键是（设备号，开始时刻）。一条归还记录应如何通过外键引用该预约？',
  ['用一组外键同时引用两列', '只引用设备号', '只引用开始时刻', '将设备名称写入归还表'], 'A', '组合键的各列共同唯一，单列值可能在多条预约中出现。');
choice(31, 'medium', '员工可以有一位直属经理，经理也是员工。若不单列经理实体，应怎样表达汇报关系？',
  ['员工姓名设为主键', '只存经理所属部门', '增加可空外键指向员工表自身', '每位经理建立一张员工表'], 'C', '自引用外键表示同一实体集里的两个角色，空值可表示没有上级。');
choice(36, 'medium', 'R(A,B,C,D) 仅有函数依赖 A→B、B→C。哪个属性集是候选键？',
  ['A', 'AD', 'BD', 'AC'], 'B', 'A 和 D 都无法从其他属性推出，AD 的闭包恰好覆盖全部属性。');
choice(36, 'hard', '关系 R(A,B,C) 只给出 AB→C、C→B。其最高范式在以下选项中是哪一个？',
  ['3NF', 'BCNF', '仅 1NF', '仅 2NF'], 'A', 'AB 与 AC 均是候选键。C 不是超键，但 B 是主属性，因此满足 3NF 而不满足 BCNF。');
choice(36, 'medium', '学生表以学号为唯一候选键，且学号决定系号，系号不是超键并决定系主任。保留系主任姓名会引入什么依赖？',
  ['多值依赖必然独立', '对学号的部分依赖', '非主属性对键的传递依赖', '系主任决定所有学生'], 'C', '系主任经由系号依赖学号，修改系主任时会涉及多行。');
choice(36, 'hard', '将 R(A,B,C) 分解为 AB 和 BC。以下哪条依赖单独成立就可保证该二元分解无损？',
  ['A→B', 'C→B', 'A→C', 'B→A'], 'D', '两表交集为 B，若 B 决定 A，则交集决定整个 AB。');
choice(41, 'easy', '在需求访谈中，老师说“结课后还能查到当时的课程名称”。最需要明确哪条业务规则？',
  ['是否为名称列建立索引', '课程编号是否分段编码', '改名后历史记录展示旧名还是新名', '课程名称是否允许重名'], 'C', '历史展示要求决定是否保留课程名称版本或开课快照。');
choice(41, 'medium', '学院要记录每位导师指导每位学生时的起止日期，且双方均可参与多段指导关系。日期宜放在哪里？',
  ['学生表', '包含导师、学生及指导批次的关联表', '导师表', '全校共用的配置行'], 'B', '起止日期描述具体一次指导关系，不能由某一方单独决定。');

// SQL 语义、连接与分析查询
choice(32, 'easy', '成绩列 score 允许为空。要筛出尚未录入成绩的选课记录，应使用哪个条件？',
  ['score IS NULL', 'score = NULL', 'score <> NULL', 'score = 0'], 'A', '普通比较遇到 NULL 得到未知，零分也不等同于未录入。');
choice(32, 'easy', '筛选恰好四个字符、第二个字符为 A 的非空编号。哪条 LIKE 模式符合要求？',
  ['%A%', 'A___', '_A%', '_A__'], 'D', '下划线匹配单个字符，百分号可匹配任意长度。');
choice(32, 'medium', '以下哪条查询能列出每个不同的（学院，专业）组合一次？',
  ['SELECT DISTINCT dept FROM major', 'SELECT DISTINCT dept, name FROM major', 'SELECT dept, COUNT(*) FROM major GROUP BY dept', 'SELECT name FROM major ORDER BY dept'], 'B', 'DISTINCT 作用于投影后的整行。');
choice(32, 'medium', '选课报名时刻可能相同，报名号 id 唯一。按时间从早到晚、同一时刻优先小号，哪种排序稳定满足规则？',
  ['ORDER BY joined_at', 'ORDER BY id, joined_at', 'ORDER BY joined_at ASC, id ASC', 'ORDER BY joined_at DESC, id ASC'], 'C', '先按时刻，再用唯一编号打破并列。');
choice(32, 'medium', '查询 2026 年 3 月全部借书记录，时间戳含小数秒。哪个时间区间能完整覆盖当月且不越界？',
  ['[3月1日零时,4月1日零时)', '[3月1日零时,3月31日零时]', '(3月1日零时,4月1日零时]', '[3月1日零时,3月31日23时59分59秒]'], 'A', '左闭右开区间涵盖月末最后一秒内的所有记录。');
choice(32, 'easy', '执行 UPDATE account SET points=points+2 WHERE points<10，原积分依次为 8、10、NULL。更新后是哪组值？',
  ['10、12、2', '10、10、NULL', '8、12、NULL', '10、12、NULL'], 'B', '只有 8 满足小于 10。空值参与比较不会得到真。');
choice(32, 'medium', '审核状态可能为空。WHERE state <> \'done\' 为什么没有返回状态为空的记录？',
  ['字典序把空值排在最后', '数据库自动填入 done', '查询自动去重', '该比较的结果为未知'], 'D', 'WHERE 仅保留谓词为真的记录，需要时显式补充 OR state IS NULL。');
choice(33, 'medium', '要列出所有班级及其及格人数，包括零人及格的班级。LEFT JOIN 后应如何处理及格条件？',
  ['放在 WHERE 中排除不及格行', '只统计 COUNT(*)', '把分数条件写进 ON 并统计右表非空学生号', '改成内连接'], 'C', 'ON 限制右侧匹配，同时保留未匹配班级，COUNT(学生号) 忽略补出的空值。');
choice(33, 'medium', '名单 B 的学号列可能有 NULL。要在非空学号表 A 中找未出现在 B 的人，哪项最稳妥？',
  ['相关 NOT EXISTS', '直接对 B 的原列用 NOT IN', 'A 与 B 做 INNER JOIN', '在 B 上使用 COUNT(*)'], 'A', 'NOT IN 遇到空值可能使本应保留的结果变为未知，相关反存在查询不受此影响。');
choice(33, 'medium', '每门课选最高分并保留全部并列者，score 非空。先在子查询中计算哪个窗口值，再筛等于 1 的行？',
  ['ROW_NUMBER() OVER (ORDER BY score DESC)', 'RANK() OVER (PARTITION BY cid ORDER BY score DESC)', 'COUNT(*) OVER (PARTITION BY cid)', 'ROW_NUMBER() OVER (PARTITION BY cid ORDER BY score DESC)'], 'B', 'RANK 按课程独立排名，并列最高分都为 1。');
choice(33, 'medium', '希望在成绩明细每行旁边展示本班均分，同时不减少明细行数。应选择？',
  ['GROUP BY class_id', 'SELECT DISTINCT class_id', 'HAVING AVG(score)>0', 'AVG(score) OVER (PARTITION BY class_id)'], 'D', '分区窗口在保留原始行的同时计算所属组的均值。');
choice(33, 'medium', '两个校区各自的访问日志可能有内容完全相同的行。合并时每一次访问都要保留，使用什么操作？',
  ['INTERSECT', 'UNION', 'UNION ALL', 'EXCEPT'], 'C', 'UNION ALL 拼接结果，不消除重复访问。');
choice(33, 'hard', '一门课有 3 条公告和 4 条资料。两张明细表均只按课程号与课程表连接，结果中该课程出现几行？',
  ['7', '12', '4', '3'], 'B', '每条公告会与每条资料配对，形成 3×4 条组合。');
choice(33, 'hard', '流水时间可能相同，id 唯一。逐笔累计金额且同一时刻按 id 递增，合适的窗口定义是？',
  ['ORDER BY t,id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW', 'PARTITION BY id', 'ORDER BY t RANGE BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING', 'PARTITION BY amount'], 'A', '唯一顺序配合从首行到当前行的行框，能精确表示逐笔累计。');

// 索引、并发与恢复
choice(34, 'medium', '经常查询单个班级最近提交的 20 条记录。哪种 B 树索引列序最贴合 WHERE class_id=? ORDER BY submitted_at DESC？',
  ['(submitted_at,score)', '(score,class_id)', '(student_id,submitted_at)', '(class_id,submitted_at DESC)'], 'D', '先按班级等值定位，再沿时间顺序读取该班记录。');
choice(34, 'medium', '查询只读索引已包含的学号和成绩，执行计划显示可直接从索引取得投影列。这种索引称为？',
  ['散列索引', '覆盖索引', '空间索引', '反向索引'], 'B', '覆盖强调查询所需列已包含在索引中，具体可见性检查取决于实现。');
choice(34, 'medium', '同一门课成绩查询突然变慢，执行计划的预计行数与实际行数相差数百倍。首先该检查哪项？',
  ['统计信息是否过期或分布偏斜', '客户端结果缓存容量', '导出文件的字符编码', '连接池预热时间'], 'A', '优化器依据统计估算基数，估计偏差可能改变连接顺序与访问路径。');
choice(34, 'hard', '表有普通索引 idx(t)。原条件是按日期函数截取 t 后比较某一天。尽量利用索引范围定位的等价改写是？',
  ['将 t 转成字符串再匹配', '在 t 上加零再比较', 't>=当天零时 AND t<次日零时', '用 t 的年份等于当年'], 'C', '统一时区后对原列设置半开区间，不必逐行转换时间戳。');
choice(35, 'medium', '一个事务读取了另一个事务尚未提交的余额，随后写入方回滚。读者遇到了什么现象？',
  ['幻读', '脏读', '死锁', '级联删除'], 'B', '读者使用了最终没有提交的数据。');
choice(35, 'medium', '事务连续两次按同一主键读同一行，另一事务在两次读之间提交了更新，读到的值不同。称为？',
  ['脏写', '写偏差', '幻读', '不可重复读'], 'D', '同一行的值因其他事务提交更新而变化。');
choice(35, 'hard', '两个事务都先读出库存 5，再各自写回 4，均提交，真实售出两件。出现了什么问题？',
  ['读倾斜', '级联回滚', '丢失更新', '重复插入'], 'C', '第二次写回覆盖了第一次扣减结果，最终库存应为 3。');
choice(35, 'medium', '两位学生争抢最后一个名额，哪个单条更新配合检查受影响行数最合理？',
  ['UPDATE seat SET left_n=left_n-1 WHERE id=? AND left_n>0', 'UPDATE seat SET left_n=0', '先读取余量再无条件写常数', '只给查询加 ORDER BY'], 'A', '条件与扣减在同一语句完成。影响一行才表示占到名额，后续选课记录也应纳入事务。');
choice(35, 'hard', '调度 r1(X), r2(Y), w1(Y), w2(X) 中按冲突建立优先图，图的特征是什么？',
  ['只有 T1→T2', '两事务之间存在有向环', '没有边', '只有 T2→T1'], 'B', 'X 上的读写产生 T1→T2，Y 上的读写产生反向边，故不冲突可串行化。');
choice(37, 'medium', '行级更新触发器要同时记下修改前后的分数，应读取什么信息？',
  ['两个客户端时间戳', '两次独立查询当前值', '该行的旧映像和新映像', '最近一次全表备份'], 'C', '旧、新行映像直接对应本次修改，可精确记录变更。');
choice(37, 'medium', '审批完成后要写一条审计记录，要求与审批更新同成同败。哪项符合要求？',
  ['同一事务内写入审计表', '提交后另开脚本追加', '只写前端日志', '定时从缓存恢复'], 'A', '两次写入共享事务边界，任一次失败都应回滚。');
choice(38, 'medium', '助教只能看本班的学号和作业状态，不可读手机号。在已限制本班行的前提下应授予什么权限？',
  ['学生表全部字段的 SELECT', '学生表 UPDATE', '库管理员角色', '仅含必要列的受限视图 SELECT'], 'D', '限制行与列后仅授予视图读权限，并避免其他角色绕过限制。');
choice(39, 'medium', '完整备份后，每晚保存自上一次完整备份以来的所有变化。这类备份通常称为？',
  ['增量备份', '差异备份', '物理只读副本', '逻辑视图'], 'B', '差异备份以最近的完整备份为基准，而非以上一次任意备份为基准。');
choice(39, 'hard', '采用预写日志协议时，将脏数据页刷入持久存储前必须满足哪条规则？',
  ['对应更新日志已持久化', '事务必然已结束', '必须先做全库备份', '所有读者均已退出'], 'A', 'WAL 要求日志先于对应的数据页落盘，供故障后恢复使用。');
choice(40, 'medium', '课程资料之间要频繁做不限固定深度的先修链遍历。哪类模型可直接把先修关系作为边处理？',
  ['键值模型', '时间序列模型', '图模型', '宽列模型'], 'C', '课程是顶点，先修关系是有向边，路径遍历直接对应业务问题。');
choice(42, 'medium', 'Java 服务使用连接池，业务处理发生异常后要避免连接泄漏。哪种方式更合适？',
  ['由垃圾回收决定归还时间', '用 try-with-resources 管理连接及语句', '在静态变量中保存所有连接', '永不关闭连接'], 'B', '离开资源作用域会调用 close，池化连接通常通过该调用归还。');
choice(43, 'medium', '导出的成绩文件需要让接收方识别发送者并验证内容未改动。仅就这两个目标，哪项最直接？',
  ['改写扩展名', '对文件做压缩', '在同一目录放普通校验和', '验证可信公钥对应的数字签名'], 'D', '在确认公钥身份后，签名可用于核验来源与完整性，普通校验值不能独立证明发送者。');
choice(44, 'medium', '课程系统采用异步只读副本，学生提交后立刻刷新看不到新记录，稍后出现。最直接的解释是？',
  ['副本应用日志有延迟', '主键唯一约束失效', '写入事务已经永久回滚', '只读连接不允许执行 SELECT'], 'A', '主库提交并不意味着异步副本已经追上该提交位置。');
choice(44, 'hard', '分片键为学号的哈希值。哪种查询最容易路由到唯一分片？',
  ['统计全校均分', '列出全部课程', '查询指定学号的所有选课记录', '按姓名模糊检索'], 'C', '给出完整分片键时，路由器能计算所属分片，其他条件通常需跨片处理。');

// 多选题
choice(31, 'medium', '学生证表的学号既为主键，又是指向学生表主键的外键。已启用完整性约束，可推出哪些结论？',
  ['每名学生至多一条学生证记录', '每名学生必有学生证', '每条学生证记录对应一个已存在学生', '所有学生姓名必唯一'], 'A,C', '主键限制重复，外键约束引用方向，学生端仍允许零张证件。');
choice(36, 'medium', '已知 A→B、BC→D，哪些依赖必然成立？',
  ['AC→BC', 'AC→D', 'B→D', 'AC→A'], 'A,B,D', '增广得 AC→BC，再传递得 AC→D，自反性得 AC→A。只有 B 不足以推出 D。');
choice(36, 'hard', 'R(A,B,C) 只有依赖 A→B，分解为 AB 和 AC。以下判断哪些成立？',
  ['A 是 R 的超键', '分解无损', 'C 能决定 B', '依赖 A→B 在 AB 中可直接检查'], 'B,D', '共有列 A 决定 AB，原依赖完整落在 AB，A 本身不能推出 C。');
choice(32, 'easy', '列 x 的值依次为 2、2、NULL。下列聚合结果哪些正确？',
  ['COUNT(*) 为 3', 'COUNT(x) 为 3', 'SUM(x) 为 4', 'AVG(x) 为 2'], 'A,C,D', 'COUNT(*) 计行，其余三个表达式只处理非空 x。');
choice(32, 'medium', '假设成绩 score 为整数且可空，哪些谓词会恰好选中 60 至 89 分的记录？',
  ['score BETWEEN 60 AND 90', 'score>=60 AND score<90', 'score BETWEEN 60 AND 89', 'score>=60 OR score<90'], 'B,C', 'BETWEEN 包含两端。对整数，小于 90 等价于至多 89。');
choice(33, 'medium', '非空学号 s.id 唯一。哪些写法可让有多次借阅的学生在结果中仍只出现一次？',
  ['从学生表按相关 EXISTS 筛选', '直接和借阅明细内连接', '对借阅明细使用 UNION ALL 自身', '内连接后只投影 DISTINCT s.id'], 'A,D', '半连接判断存在即可，单列学号去重也能消除重复。');
choice(33, 'hard', '对分数 95、95、80 降序排列，80 分同学的窗口函数结果哪些正确？',
  ['ROW_NUMBER 为 3', 'RANK 为 3', 'DENSE_RANK 为 2', 'DENSE_RANK 为 3'], 'A,B,C', '80 严格低于前两条。普通排名跳过第 2 名，密集排名不跳号。');
choice(34, 'medium', '为高频更新表添加一个普通二级索引，哪些成本需要纳入评估？',
  ['必须重写原有查询的投影列', '额外存储空间', '必然增加结果记录的重复率', '更新索引键时的维护成本'], 'B,D', '索引需要独立空间及写入维护，不应改变查询的逻辑结果。');
choice(35, 'hard', '两个事务经常以相反顺序更新两条记录。哪些措施直接有助于减少死锁机会？',
  ['统一按主键升序获取锁', '把外部审批等待放在持锁区间', '缩短持锁时间', '先锁一行再无限等待另一行'], 'A,C', '统一顺序能破坏这类循环等待，缩短持锁时间减少竞争窗口。');
choice(38, 'medium', '教务只读报表服务遵循最小权限原则，哪些操作符合目标？',
  ['只给必需视图读权限', '将服务账号与运维账号分离', '共享带删表权限的管理员账号', '授予全部业务表的写权限'], 'A,B', '按职责分配独立身份和最小读范围可降低误操作影响。');
choice(39, 'medium', '在隔离环境演练恢复时，哪些步骤能为可恢复性提供直接证据？',
  ['实际从备份恢复出副本', '只核对文件名', '执行完整性与外键检查', '验证关键业务记录及恢复时点'], 'A,C,D', '文件名不能证明数据可加载，结构与业务状态都应核对。');
choice(41, 'medium', '教务系统要区分“课程目录”和“具体开课班”。哪些信息通常应属于具体开课班？',
  ['课程统一编号', '当期授课教师', '本次开课容量', '培养方案中的标准课程名称'], 'B,C', '同一门课的不同开课实例可有不同教师和容量。');
choice(42, 'medium', 'JDBC 手动事务中，两条业务写入要一并提交，哪些做法合理？',
  ['在同一连接上关闭自动提交', '全部成功后调用 commit', '每执行一条就提交', '出现异常后回滚再归还连接'], 'A,B,D', '事务边界由连接控制，提前提交会破坏整体回滚能力。');
choice(44, 'hard', '按课程号分片后，某热门课程所在分片负载过高。哪些现象可能出现？',
  ['所有分片负载必然相等', '该课程的每次写入一定广播', '单片可能成为瓶颈', '全校统计可能需要合并多片结果'], 'C,D', '同键集中便于局部查询，也会产生热点。跨课程统计需要汇总。');

// 判断题
judge(31, 'easy', '同名学生不能同时出现在以学号为主键的学生表中，除非删除主键约束。', false, '学号才受主键约束，姓名不必唯一。');
judge(31, 'medium', '在允许外键为空且未另加约束时，可用空外键表示学生暂未分配导师。', true, '单列外键为 NULL 时无需匹配导师记录。');
judge(32, 'easy', '仅写 ORDER BY score DESC 就能保证所有同分学生每次都按学号升序出现。', false, '同分行顺序未定义，还应显式添加学号排序。');
judge(32, 'medium', '对空表执行不带 GROUP BY 的 SELECT COUNT(*) FROM t 会返回一行，值为 0。', true, '无分组的标量聚合即使输入为空也输出一行。');
judge(33, 'medium', '对同一列分组时，三个 NULL 一定会形成三个独立分组。', false, '分组按是否可区分处理，多个 NULL 会归入同一组。');
judge(33, 'hard', '相关子查询 EXISTS 内即使只投影 NULL，只要返回了一行，存在性条件就为真。', true, 'EXISTS 只检查行是否存在。');
judge(34, 'medium', '在非唯一列上创建普通索引会阻止后续插入重复键值。', false, '禁止重复需唯一约束或唯一索引。');
judge(35, 'medium', '两个只读操作即使访问同一对象，也不会构成冲突可串行化定义中的操作冲突。', true, '冲突要求访问同一对象且至少一方为写操作。');
judge(35, 'hard', '冲突优先图中存在环，就能断言该调度也一定不具备视图可串行化性质。', false, '冲突可串行化是更强条件。盲写调度可能视图可串行化而存在冲突环。');
judge(36, 'medium', '若所有属性都是主属性，则该第一范式关系满足第三范式。', true, '每条非平凡依赖的单个右侧属性均属于某个候选键。');
judge(37, 'medium', '语句级触发器和行级触发器在一次更新多行时必然执行相同次数。', false, '前者按语句触发，后者可随受影响行逐次执行。');
judge(38, 'easy', '普通非物化视图会自动保存一份创建当时的查询结果供长期查阅。', false, '普通视图保存定义，结果随可见基础数据变化。');
judge(39, 'medium', '仅有实时同步副本并不能保证恢复到误删除前的历史时点。', true, '误删除可能同步传播，仍需可追溯备份或日志。');
judge(40, 'easy', '文档数据库允许不同文档拥有不同字段，因此完全不需要设计数据结构。', false, '访问模式、嵌套层级和一致性要求仍需设计。');
judge(42, 'medium', '只要底层支持，PreparedStatement 可以复用同一查询结构并多次设置不同绑定值。', true, 'SQL 结构与参数值分离，重复执行只需重新绑定所需参数。');
judge(44, 'medium', '只要将数据按用户编号划分到多个节点，就自动获得了每条记录的多个副本。', false, '分片解决分布，复制才提供冗余。');

// 文本填空及可复算 SQL
written('fill_blank', 32, 'easy', '补全 SQL 的排序方向关键字，使最晚提交的记录排在最前面：ORDER BY submitted_at ____。',
  'DESC', 'DESC 表示降序，晚于其他记录的时间戳排在前面。');
written('fill_blank', 32, 'easy', '用标准 SQL 取第一个非空参数：SELECT ____(nickname, real_name, \'匿名\') FROM users。',
  'COALESCE', 'COALESCE 从左到右选择第一个非空值。');
written('fill_blank', 32, 'medium', '为避免分母为零，把两个参数相等时返回 NULL 的标准 SQL 函数填入：passed * 1.0 / ____(total, 0)。',
  'NULLIF', 'total 为零时函数返回空，结果也为空。');
written('fill_blank', 33, 'medium', '补全 SQL 窗口语法，按课程分别求和：SUM(score) OVER (____ BY course_id)。',
  'PARTITION', 'PARTITION BY 指定窗口分区键。');
written('fill_blank', 33, 'medium', '在 SQLite 中，写出对两个单列查询取集合交集的运算符：SELECT id FROM a ____ SELECT id FROM b。',
  'INTERSECT', '交集只保留两边同时出现的值，并去重。');
written('fill_blank', 34, 'easy', '在 SQLite 中补全查看执行计划的命令：EXPLAIN QUERY ____ SELECT id FROM student。',
  'PLAN', 'EXPLAIN QUERY PLAN 显示访问与连接策略的概要。');
written('fill_blank', 35, 'medium', 'SQL 中需为事务内的局部回滚建立保存点，补全语句：____ before_import。',
  'SAVEPOINT', '命名保存点允许之后只撤销一段操作。');
written('fill_blank', 38, 'medium', '标准 SQL 可更新视图要限制写入后的行仍符合视图条件，补全尾部：WITH ____ OPTION。',
  'CHECK', 'WITH CHECK OPTION 检查经该视图插入或更新后的可见性。');
written('fill_blank', 42, 'easy', 'JDBC 的 ResultSet 初始游标位于首行之前，前移一行并返回布尔值的方法名为 ____（不写括号）。',
  'next', 'next 返回是否已定位到有效行。');

// 每项用独立表达式核算 SQL 结果。场景依次覆盖三值逻辑、分组、集合、连接和窗口。
function scalar(kp:number, query:string, expected:number, reason:string, level:Level='medium') {
  written('fill_blank',kp,level,'在 SQLite 中执行以下查询，唯一的结果值为 ____（填数字）。\n'+query,expected,reason);
}
const scores=[55,60,60,85];
const tuples=scores.map(n=>'('+n+')').join(',');
const sample='WITH t(x) AS (VALUES '+tuples+',(NULL)) ';
scalar(32,sample+'SELECT COUNT(DISTINCT x) FROM t;',new Set(scores).size,'先忽略空值，再把两个 60 视为同一分值。','easy');
scalar(32,sample+'SELECT SUM(CASE WHEN x>=60 THEN 1 ELSE 0 END) FROM t;',scores.filter(n=>n>=60).length,'只有两个 60 和一个 85 满足条件。');
scalar(32,sample+'SELECT AVG(COALESCE(x,0)) FROM t;',scores.reduce((s,n)=>s+n,0)/(scores.length+1),'空值替换为 0 后也要计入分母。');
scalar(33,sample+'SELECT COUNT(*) FROM (SELECT x FROM t GROUP BY x HAVING COUNT(*)>1);',new Set(scores.filter((n,i)=>scores.indexOf(n)!==i)).size,'仅 60 有两条记录，因此筛选后只剩一个组。');
scalar(32,sample+'SELECT COUNT(*) FROM t WHERE NOT (x<60 OR x>80);',scores.filter(n=>n>=60&&n<=80).length,'两个 60 在范围内，NULL 对应未知，不会被 NOT 转成真。');
scalar(33,sample+'SELECT COUNT(*) FROM t WHERE x>(SELECT AVG(x) FROM t);',scores.filter(n=>n>scores.reduce((s,v)=>s+v,0)/scores.length).length,'非空均分为 65，只有 85 高于它。');
scalar(33,'WITH a(k) AS (VALUES (1),(1),(2)), b(k) AS (VALUES (1),(1),(1)) SELECT COUNT(*) FROM a LEFT JOIN b USING(k);',2*3+1,'两个键 1 各匹配三行，键 2 还保留一行。','hard');
scalar(33,'SELECT COUNT(*) FROM (SELECT 1 UNION SELECT 1 UNION ALL SELECT 2);',new Set([1,1]).size+1,'SQLite 从左到右组合。前两行去重后再追加 2。');
scalar(33,'WITH t(x) AS (VALUES (2),(4),(9)) SELECT SUM(x) OVER (ORDER BY x ROWS BETWEEN 1 PRECEDING AND CURRENT ROW) FROM t ORDER BY x DESC LIMIT 1;',4+9,'窗口顺序是升序，最终输出取 x=9 的行，其窗口包含 4 和 9。','hard');
scalar(33,'WITH t(x) AS (VALUES (3),(8),(9)) SELECT LAG(x,2,0) OVER (ORDER BY x) FROM t ORDER BY x DESC LIMIT 1;',[3,8,9].at(-3)!,'取 x=9 所在行，向前偏移两行得到 3。');
scalar(32,'SELECT LENGTH(SUBSTR(\'ABCDE\',2,3));','BCD'.length,'从第 2 个字符起取 3 个字符得到 BCD。','easy');
scalar(33,'WITH RECURSIVE t(n) AS (VALUES(1) UNION ALL SELECT n*2 FROM t WHERE n<5) SELECT SUM(n) FROM t;',1+2+4+8,'递归条件检查当前行，因此 4 仍会产生 8，8 不再扩展。','hard');

written('short_answer', 36, 'hard', '选课表 E(sid,cid,sname,cname,grade) 只有依赖 sid→sname、cid→cname、(sid,cid)→grade。给出一个无损且保持依赖的 3NF 分解，并指出键。',
  '学生 S(sid,sname) 以 sid 为键，课程 C(cid,cname) 以 cid 为键，选课 R(sid,cid,grade) 以 (sid,cid) 为键。R 的两个编号分别引用 S 和 C。', '每条原依赖可在一张表中验证，按两侧主键连接能无损重建原选课事实。');
written('short_answer', 33, 'medium', '两班人数不同。校级均分直接取两个班均分的算术平均有何问题？请给出可合并的中间统计量，说明缺考 NULL 怎样处理。',
  '各班返回 SUM(score) 与 COUNT(score)，合并后用总分除以非空成绩总数。无有效成绩的班贡献零，总人数为零时均分为空。', '均分必须按有效人数加权，直接平均会让小班权重过大。');
written('short_answer', 35, 'hard', '课程只剩一个名额，两个学生同时提交。设计一套能防超额、同一学生重试也不重复扣减的数据库方案。',
  '对学生与开课班建立唯一约束。在同一事务插入报名记录并按余量大于零的条件扣减，若插入冲突或更新行数为零则回滚。重试时查询已存在报名并返回既有状态。', '唯一约束处理重复，条件更新处理容量，事务保证两个变化一致。');
written('short_answer', 39, 'medium', '误删发生于 14:05，已有凌晨全备和连续事务日志。如何验证能回到误删前，又不覆盖当前库？',
  '保留原库与日志，在隔离路径恢复全备，顺序重放日志至误删事务提交之前，核对关键行、外键与业务总数，记录恢复点并由负责人确认后续处理。', '停止位置要按事务边界识别，误删以后的正常业务仍需另行核对。');
written('short_answer', 40, 'medium', '文档数据库中，课程包含固定的简短课程简介和不断增长的讨论记录。分别选择嵌入还是引用，并说明理由。',
  '简介随课程一起读、体积小，适合嵌入。讨论记录单独保存并引用课程号，可按游标分页且避免单个文档持续增长。', '同时考虑读取局部性、增长上限与独立写入频率。');
written('short_answer', 44, 'hard', '异步主从架构中，希望学生提交后一段时间能读到自己的更新，又不让所有读流量都走主库。给出一种方案及其代价。',
  '保存写入的提交位置，随后优先读取已追到该位置的副本。副本落后时限时等待或回主库。', '通过提交位置提供会话级读己之写，但增加路由判断、等待或主库负载。');
written('code', 33, 'medium', 'SQLite 有 Student(sid 主键)、Enroll(sid,cid)。写 SQL 按 sid 升序列出每名学生的 sid 和所选不同课程数 n，保留零选课学生。',
  'SELECT s.sid, COUNT(DISTINCT e.cid) AS n FROM Student AS s LEFT JOIN Enroll AS e ON e.sid=s.sid GROUP BY s.sid ORDER BY s.sid;', '用左连接保留学生，统计非空课程号并去重，避免重复记录放大计数。');
written('code', 33, 'hard', 'SQLite 表 Attempt(id 主键,sid,ts) 的 ts 是非空整数。写查询为每名学生取最近一条记录的 sid、id，同一时间取较大 id，结果按 sid 升序。',
  'WITH ranked AS (SELECT sid,id,ROW_NUMBER() OVER (PARTITION BY sid ORDER BY ts DESC,id DESC) AS rn FROM Attempt) SELECT sid,id FROM ranked WHERE rn=1 ORDER BY sid;', '按学生分区，以时间和唯一键组成稳定顺序，最后取第一行。');
written('code', 33, 'hard', 'SQLite 有 Student(sid 主键)、Required(cid 主键)、Enroll(sid,cid)。写 SQL 按 sid 升序返回已选完全部必修课的学号。必修集合为空时所有学生均应入选。',
  'SELECT s.sid FROM Student s WHERE NOT EXISTS (SELECT 1 FROM Required r WHERE NOT EXISTS (SELECT 1 FROM Enroll e WHERE e.sid=s.sid AND e.cid=r.cid)) ORDER BY s.sid;', '不存在尚未选的必修课即可，双重 NOT EXISTS 自然处理空集合。');
written('code', 32, 'medium', 'SQLite 的 Grade(cid,score) 中 score 可空。写 SQL 按 cid 升序列出 cid、有效成绩数 n、及格人数 passed。每行代表一人，60 分及格，缺考不计入有效成绩。',
  'SELECT cid, COUNT(score) AS n, SUM(CASE WHEN score>=60 THEN 1 ELSE 0 END) AS passed FROM Grade GROUP BY cid ORDER BY cid;', 'COUNT(score) 自动排除 NULL，CASE 让低分与缺考都贡献零。');

export const extraQuestions: BankItem[] = items;
