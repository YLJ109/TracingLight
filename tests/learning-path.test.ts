import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLearningPath } from '../src/lib/learning-path';

const node = (id:string, mastery:number|null, pending=0) => ({
  id,name:id,course_id:1,is_leaf:true,mastery,pending,
});
const edge = (source:string,target:string) => ({source,target,type:'prerequisite'});

test('target has unfinished prerequisites first, skips completed work and excludes other courses',()=>{
  const rows = [node('unrelated', 20, 8),node('goal',50),node('ready',90),node('base',null),node('middle',55),
    {...node('foreign',10),course_id:2},{...node('chapter',null),is_leaf:false}];
  const path = buildLearningPath(rows, [edge('ready','goal'),edge('middle','goal'),edge('base','middle'),
    edge('middle','goal'),edge('foreign','goal'),edge('chapter','goal')],1,'goal');
  assert.deepEqual(path.map(s=>s.node.id),['base','middle','goal','unrelated','ready']);
  assert.deepEqual(path[2].prerequisites,['ready','middle']);
  assert.equal(path[0].preparesFor,'middle');
  assert.equal(path[4].finished,true);
});

test('pending review takes precedence, zero is a score and missing data is not zero',()=>{
  const path = buildLearningPath([node('none',null),node('high',95,2),node('low',0),node('weak',45)],[],1);
  assert.deepEqual(path.map(s=>s.node.id),['high','low','weak','none']);
  assert.equal(path[0].finished,false);
  assert.equal(path[3].node.mastery,null);
});

test('cycle, self and related edges neither duplicate nor invent prerequisites',()=>{
  const path = buildLearningPath([node('a',0),node('b',10),node('c',null)],
    [edge('a','b'),edge('b','a'),edge('b','b'),{...edge('c','a'),type:'related'}],1);
  assert.deepEqual(path.map(s=>s.node.id),['b','a','c']);
  assert.deepEqual(path[0].prerequisites,[]);
  assert.deepEqual(path[1].prerequisites,['b']);
  assert.deepEqual(buildLearningPath([],[],1),[]);
});
