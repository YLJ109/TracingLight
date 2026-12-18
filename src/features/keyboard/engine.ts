import { korean } from './korean';

export type KeyboardLocale = 'zh-CN' | 'en' | 'ug' | 'bo' | 'mn-Mong' | 'ko';
export interface KeyboardState { buffer:string; stack:boolean }
export const emptyKeyboardState = ():KeyboardState=>({buffer:'',stack:false});

// Compact touch layouts based on Microsoft Windows KBDUGHR1, KBDTIPRD and KBDMONST.
// https://learn.microsoft.com/en-us/globalization/windows-keyboard-layouts
const latin=['qwertyuiop','asdfghjkl','zxcvbnm'];
const layouts:Record<KeyboardLocale,[string[],string[]]>={
  'zh-CN':[[...latin,"，。？！、；：'"],[...latin,'（）《》“”…—']],
  en:[[...latin,",.!?'"],[...latin.map(row=>row.toUpperCase()),'<>:;"/']],
  ug:[['چۋېرتيۇڭوپ','ھسداەىقكل؛','زشغۈبنم،.ئ','ژفگخجۆ؟'],['ژفگخجۆئ','«»‹›؟!،؛','()[]{}/:']],
  bo:[['ཅཆེརཏཡིོུཕ','འསདབངམ་གལཞ','ཟཤཀཁཔནཐཇཉ','ཨཧཝཙཚཛ།'],['༡༢༣༤༥༦༧༨༩༠','ཊཋཌཎཥཀྵཪཫཬ','ཱཱཱིུཾཿ྄ྂྃྻྼ','༄༅༆༇།༎༼༽']],
  'mn-Mong':[['ᠣᠸᠡᠷᠲᠶᠦᠢᠥᠫ','ᠠᠰᠳᠹᠭᠬᠵᠺᠯ','ᠽᠱᠴᠤᠪᠨᠮ᠂᠃','ᠩᠧᠿᠾᠻᡀᡁᠼᡂ'],['᠑᠒᠓᠔᠕᠖᠗᠘᠙᠐','᠁᠄᠊︕︖《》〈〉']],
  ko:[['ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔ','ㅁㄴㅇㄹㅎㅗㅓㅏㅣ','ㅋㅌㅊㅍㅠㅜㅡ',',.?!'],['ㅃㅉㄸㄲㅆㅛㅕㅑㅒㅖ','ㅁㄴㅇㄹㅎㅗㅓㅏㅣ','ㅋㅌㅊㅍㅠㅜㅡ','()<>']],
};
const variants:Record<string,string>={FVS1:'\u180b',FVS2:'\u180c',FVS3:'\u180d',FVS4:'\u180f',MVS:'\u180e',NNBSP:'\u202f'};

export function getKeyboardRows(locale:KeyboardLocale,shift=false):string[][] {
  const rows=layouts[locale][shift?1:0].map(row=>Array.from(row));
  if (locale==='bo') rows[3].push('叠字');
  if (locale==='mn-Mong' && shift) rows.push(['FVS1','FVS2','FVS3','FVS4'],['MVS','NNBSP']);
  return rows;
}

let dictionary:Record<string,string[]>={ni:['你'],hao:['好'],nihao:['你好'],xuexi:['学习'],kaoshi:['考试']};
let loading:Promise<void>|undefined;
export function loadPinyin():Promise<void>{
  loading ??= fetch('/keyboard/pinyin.json').then(async response=>{
    if(!response.ok) throw Error('拼音词库加载失败');
    const data=await response.json();
    if(!Array.isArray(data?.ni)) throw Error('拼音词库无效');
    dictionary=data;
  }).catch(error=>{loading=undefined;throw error;});
  return loading;
}

export function pinyinCandidates(buffer:string):string[]{
  const raw=buffer.toLowerCase().replaceAll('ü','v');
  if(!/^[a-z']{1,64}$/.test(raw)) return [];
  const key=raw.replaceAll("'","");
  const lookup=(s:string)=>Object.hasOwn(dictionary,s)?dictionary[s]:[];
  const exact=lookup(key);
  if(exact.length && !raw.includes("'")) return exact.slice();
  if(raw.includes("'")){
    const segments=raw.split("'");
    const phrases=exact.filter(word=>word.length===segments.length &&
      segments.every((syllable,i)=>lookup(syllable).includes(word[i])));
    if(phrases.length) return [...new Set([...phrases,...exact])];
  }
  // Prefer the fewest words for a continuous sequence. Explicit apostrophes fix syllable boundaries.
  const parts=Array<string|undefined>(raw.length+1);
  const cost=Array<number>(raw.length+1).fill(Infinity);
  parts[raw.length]='';cost[raw.length]=0;
  for(let i=raw.length-1;i>=0;i--){
    if(raw[i]==="'"){parts[i]=parts[i+1];cost[i]=cost[i+1];continue;}
    for(let j=raw.length;j>i;j--){
      if(cost[j]+1>=cost[i]) continue;
      const word=lookup(raw.slice(i,j))[0];
      if(word){parts[i]=word+parts[j];cost[i]=cost[j]+1;}
    }
  }
  return parts[0] ? [...new Set([parts[0],...exact])] : exact.slice();
}

export function pressKey(locale:KeyboardLocale,state:KeyboardState,key:string):{state:KeyboardState;text:string}{
  const result=(text='',buffer='',stack=false)=>({text,state:{buffer,stack}});
  const {buffer,stack}=state;
  if(key==='Enter') return result(buffer);
  if(locale==='ko') return korean(buffer,key);
  if(key==='Backspace') return result('',stack?buffer:buffer.slice(0,-1));
  if(locale==='zh-CN'){
    if(/^[a-zü']$/i.test(key)){
      const letter=key.toLowerCase().replace('ü','v');
      return buffer.length<64 ? result('',buffer+letter) : result(pinyinCandidates(buffer)[0]??buffer,letter);
    }
    if(buffer) return result((pinyinCandidates(buffer)[0]??buffer)+(key===' '?'':key));
  }
  if(locale==='bo'){
    if(key==='叠字') return result('',buffer,!stack);
    // U+0F90..U+0FBC mirror Tibetan letters U+0F40..U+0F6C.
    if(stack && /^[\u0f40-\u0f47\u0f49-\u0f6c]$/u.test(key)) return result(String.fromCharCode(key.charCodeAt(0)+0x50));
  }
  if(locale==='mn-Mong' && Object.hasOwn(variants,key)) return result(variants[key]);
  return result(buffer+key);
}
