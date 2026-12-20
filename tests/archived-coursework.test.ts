import assert from 'node:assert/strict';
import test from 'node:test';
import { parseArchivedQuestions } from '../src/lib/archived-question-parser';
import { isArchivedCoursework, isLabReportQuestion } from '../src/lib/assignment-kind';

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
