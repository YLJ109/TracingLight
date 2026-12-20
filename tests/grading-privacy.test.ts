import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redactGradingIdentity } from '../src/lib/grading-privacy';

test('lab prompts drop table and multiline identity fields while keeping experimental data',()=>{
  const source='课 程： | 深度学习\n姓 名： | 虚构学生\n学 号：\n900001234\n班 级： | 测试班\n一、实验数据\n准确率 94%，对照条目 900001235\n虚构学生 contact@example.test';
  const actual=redactGradingIdentity(source,['虚构学生','900001234']);
  assert.doesNotMatch(actual,/虚构学生|900001234|测试班|contact@example/);
  assert.match(actual,/一、实验数据\n准确率 94%，对照条目 900001235/);
  assert.match(actual,/深度学习/);
});
