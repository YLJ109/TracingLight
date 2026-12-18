import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignmentTrend } from '../src/services/assignment-trend';

const students=[{id:1,level:'top'},{id:2,level:'medium'}];
const work=[{id:3,title:'甲'},{id:1,title:'乙'}];
const grade={assignment_id:1,student_id:1,full_score:20,total_score:0};

test('没有批改时不生成趋势，单次零分保留，未参与的学生层级留空',()=>{
  assert.deepEqual(assignmentTrend(students,[],work).weeks,[]);
  assert.deepEqual(assignmentTrend(students,[grade],work),{
    weeks:['乙'],classAvg:[0],topLayer:[0],mediumLayer:[null],weakLayer:[null],
  });
});

test('按实际作业顺序与总分加权，排除未选中的学生和作业',()=>{
  const trend=assignmentTrend(students,[grade,{...grade,student_id:2,total_score:5,full_score:5},
    {...grade,student_id:3,total_score:19},{...grade,assignment_id:2,total_score:10},
    {...grade,assignment_id:3,total_score:15}],work);
  assert.deepEqual(trend.weeks,['甲','乙']);
  assert.deepEqual(trend.classAvg,[75,20]);
  assert.deepEqual(trend.mediumLayer,[null,100]);
});
