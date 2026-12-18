import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editorDraft,editorPayload,type Question } from '../src/features/questions/questions';
import { questionIssue } from '../src/lib/question-input';

const question:Question={
  id:1,course_id:1,knowledge_point_id:3,content:'Synthetic question',question_type:'single_choice',
  difficulty:'medium',options:{A:'First',C:'Third'},answer:'C',analysis:null,default_score:10,source:'ai',
};

test('editing keyed choices never renumbers a non-contiguous answer',()=>{
  for(const options of [question.options,JSON.stringify(question.options),['A. First','C. Third'],
    [{key:'A',text:'First'},{key:'C',text:'Third'}]]){
    const draft=editorDraft({...question,options},'','');
    const result=editorPayload(draft);
    assert.deepEqual(result.options,question.options);
    assert.equal(result.answer,'C');
    assert.equal(questionIssue(result),undefined);
    assert.ok(questionIssue({...result,answer:'B'}));
  }
});

test('legacy type aliases, multiple answers and response limits survive a round trip',()=>{
  const draft=editorDraft({...question,question_type:'multiple_choice',answer:'a,c',min_select:2,max_select:2},'','');
  const value=editorPayload(draft);
  assert.equal(value.question_type,'multi_choice');
  assert.equal(value.answer,'AC');
  assert.equal(questionIssue(value),undefined);
  assert.ok(questionIssue({...value,max_select:1}));
  const next=editorPayload({...draft,question_type:'programming',min_chars:'20',max_chars:'19'});
  assert.equal(next.options,null);
  assert.equal(next.min_select,null);
  assert.ok(questionIssue(next));
});

test('experiment template and optional rubric survive editing',()=>{
  const draft=editorDraft({...question,question_type:'attachment',answer:'',options:'{"template":{"steps":"step 1"}}'},'','');
  const payload=editorPayload(draft);
  assert.deepEqual(payload.options,{template:{...draft.template,steps:'step 1'}});
  assert.equal(questionIssue(payload),undefined);
});
