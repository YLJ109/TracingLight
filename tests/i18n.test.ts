import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeTranslator, isLocale, languages, original } from '../src/i18n/catalog';

test('all five translated catalogs contain the same keys and placeholders',()=>{
  const names=Object.keys(languages).filter(l=>l!=='zh-CN');
  let keys:string[]=[];
  const placeholders=(text:string)=>text.match(/\{\d+\}/g)?.sort()??[];
  assert.equal(names.length,5);
  for(const name of names){
    const entries=JSON.parse(readFileSync('src/i18n/messages/'+name+'.json','utf8')) as Record<string,string>;
    if(!keys.length)keys=Object.keys(entries).sort();
    assert.deepEqual(Object.keys(entries).sort(),keys);
    for(const key of keys){
      assert.ok(entries[key]?.trim(),name+' '+key);
      assert.deepEqual(placeholders(entries[key]),placeholders(key),name+' '+key);
    }
    const ui=makeTranslator(entries);
    for(const key of ['登录教学平台','我的课程','提交成功','我的作业','考试复核','消息','账号','验证码']){
      assert.notEqual(ui(key),key,name+' '+key);
    }
    assert.equal(ui('  账号  '),'  '+entries['账号']+'  ');
    assert.match(ui('12 题'),/12/);
    assert.equal(ui('查看全部 16 个知识点'),entries['查看全部 {0} 个知识点'].replace('{0}','16'));
    assert.equal(ui('距离课程 A 还有3天'),entries['距离{0}还有{1}天'].replace('{0}','课程 A ').replace('{1}','3'));
    assert.equal(ui('AI + 2026'), 'AI + 2026');
    assert.equal(ui('学生输入的一段原文'),'学生输入的一段原文');
  }
});
test('only supported locales can be selected, and source text stays unchanged by default',()=>{
  assert.equal(isLocale('ug'),true);
  assert.equal(isLocale('mn-Mong'),true);
  assert.equal(isLocale('constructor'),false);
  assert.equal(isLocale('en-US'),false);
  assert.equal(original('我的课程'),'我的课程');
  assert.equal(languages.ug.dir,'rtl');
});

