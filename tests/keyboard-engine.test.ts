import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emptyKeyboardState, getKeyboardRows, loadPinyin, pinyinCandidates, pressKey, type KeyboardLocale } from '../src/features/keyboard/engine';

function type(locale:KeyboardLocale, keys:string|string[]){
  let state=emptyKeyboardState(), output='';
  for(const key of keys){
    const next=pressKey(locale,state,key);
    state=next.state;
    output+=next.text;
  }
  return output+state.buffer;
}

test('pinyin uses one local dictionary request and covers common phrases, umlauts and syllable boundaries',async t=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    assert.equal(url,'/keyboard/pinyin.json');
    calls++;
    return new Response(readFileSync('public/keyboard/pinyin.json'));
  });
  await Promise.all([loadPinyin(),loadPinyin()]);
  assert.equal(type('zh-CN','nihaoshijie '),'你好世界');
  assert.equal(type('zh-CN','SHUJUJIEGOU。'),'数据结构。');
  assert.equal(type('zh-CN',"xi'an "),'西安');
  assert.equal(pinyinCandidates('nü')[0],'女');
  assert.equal(pinyinCandidates('kaoshi')[0],'考试');
  assert.deepEqual(pinyinCandidates('constructor'),[]);
  assert.equal(type('zh-CN',['x','u','e','Backspace','Enter']),'xu');
  assert.equal(calls,1);
});

test('Dubeolsik handles compound vowels, final clusters, liaison and backspace',()=>{
  assert.equal(type('ko','ㅎㅏㄴㄱㅡㄹ'),'한글');
  assert.equal(type('ko','ㅇㅏㄴㄴㅕㅇㅎㅏㅅㅔㅇㅛ'),'안녕하세요');
  assert.equal(type('ko','ㄱㅗㅏㄴ'),'관');
  assert.equal(type('ko','ㄷㅏㄹㄱㅏ'),'달가');
  assert.equal(type('ko',['ㄷ','ㅏ','ㄹ','ㄱ','Backspace']),'달');
  assert.equal(type('ko',['ㄱ','ㅗ','ㅏ','Backspace']),'고');
  assert.equal(type('ko','ㄱㅏㄱㅏ!'),'가가!');
});

test('Tibetan stacking and Mongolian selectors produce Unicode characters, not key names',()=>{
  assert.equal(type('bo',['བ','ས','叠字','ཀ','叠字','ཡ','ེ','ད']),'བསྐྱེད');
  assert.equal(type('bo',['ཀ','叠字','Backspace','ཡ']),'ཀཡ');
  assert.equal(type('mn-Mong',['ᠠ','FVS1','MVS','ᠠ','NNBSP','ᠢ','FVS4']),'ᠠ\u180b\u180eᠠ\u202fᠢ\u180f');
  assert.equal(type('ug','ئۇيغۇرچە'),'ئۇيغۇرچە');
  assert.deepEqual(getKeyboardRows('en',true)[0],[...'QWERTYUIOP']);
  assert.ok(getKeyboardRows('ug',true).flat().includes('ژ'));
});
