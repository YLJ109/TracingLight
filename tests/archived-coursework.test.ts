import assert from 'node:assert/strict';
import test from 'node:test';
import { parseArchivedQuestions } from '../src/lib/archived-question-parser';
import { isArchivedCoursework, isLabReportQuestion } from '../src/lib/assignment-kind';

test('exported judgments, blanks and long answers keep their fields separate', () => {
  const rows=parseArchivedQuestions([
    '1. 命题成立。','学生答案： × 正确答案： √','题目得分：0',
    '2. 补充以下内容','学生答案：','第一空：甲','第二空：乙','正确答案：','第一空：甲','第二空：丙','教师批语：','题目得分：2',
    '3. 说明原因。','学生答案：第一段','第二段','正确答案：原理','教师批语：注意条件','继续说明','题目得分：3',
    '4. 判定命题。','学生答案：正确答案：×','题目得分：0',
    '5. 命题二。','学生答案:√参考答案:√题目得分:5',
  ]);
  assert.deepEqual(rows.map(r=>[r.type,r.response,r.reference,r.score]),[
    ['judgment','×','√',0],['fill_blank','第一空：甲\n第二空：乙','第一空：甲\n第二空：丙',2],
    ['short_answer','第一段\n第二段','原理',3],['judgment','','×',0],['judgment','√','√',5],
  ]);
  assert.equal(rows[2].comment,'注意条件\n继续说明');
});

test('ordinary coursework archives remain distinct from lab report attachments', () => {
  const question = { question_type: 'attachment', source: 'historical-import', options: null };
  assert.equal(isArchivedCoursework(question), true);
  assert.equal(isLabReportQuestion(question), false);
  assert.equal(isLabReportQuestion({...question, options:{templateFiles: []}}), true);
  assert.equal(isLabReportQuestion({...question, source: 'manual'}), true);
});

test('historical answers render only verified question numbers and original points', () => {
  const rows = parseArchivedQuestions([
    '原件表头', '1. 可用的查询是？', 'A 、 SELECT', 'B. UPDATE', '学生答案：A', '正确答案：A', '题目得分： 4.1',
    '2. 事务最终状态是___。', '学生答案：提交', '题目得分：0',
    '3. 解释原因。', '学生答案：第一行', '1. 答案里的编号仍属于答案', '参考答案：对应证据',
    '下一行', '题目得分： 2.5 分', '4. 文件在此处截断',
  ]);
  assert.deepEqual(rows.map(({number,type,score})=>[number,type,score]),[
    [1,'single_choice',4.1],[2,'fill_blank',0],[3,'short_answer',2.5],
  ]);
  assert.deepEqual(rows[0].options,[{key:'A',text:'SELECT'},{key:'B',text:'UPDATE'}]);
  assert.equal(rows[1].reference,'');
  assert.match(rows[2].response,/答案里的编号仍属于答案/);
  assert.equal(rows[2].reference,'对应证据\n下一行');
});

test('unpublished archive separates metadata even on a continuation line',()=>{
  const [q]=parseArchivedQuestions(['1. 判断命题','学生答案：','× 正确答案：√ 教师评语：有误 题目得分：0']);
  assert.equal(q.reference,'√');
  assert.equal(q.comment,'有误');
  assert.equal(q.response,'×');
  assert.equal(q.score,0);
});
