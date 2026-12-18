// Dubeolsik keyboard state, using Unicode 16 §3.12 Hangul syllable composition.
// https://www.unicode.org/versions/Unicode16.0.0/core-spec/chapter-3/#G24646
const initial='ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const vowel='ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const final=' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
const joins:Record<string,string>={
  ㅗㅏ:'ㅘ',ㅗㅐ:'ㅙ',ㅗㅣ:'ㅚ',ㅜㅓ:'ㅝ',ㅜㅔ:'ㅞ',ㅜㅣ:'ㅟ',ㅡㅣ:'ㅢ',
  ㄱㅅ:'ㄳ',ㄴㅈ:'ㄵ',ㄴㅎ:'ㄶ',ㄹㄱ:'ㄺ',ㄹㅁ:'ㄻ',ㄹㅂ:'ㄼ',ㄹㅅ:'ㄽ',ㄹㅌ:'ㄾ',ㄹㅍ:'ㄿ',ㄹㅎ:'ㅀ',ㅂㅅ:'ㅄ',
};
const split=Object.fromEntries(Object.entries(joins).map(([k,v])=>[v,k]));
function compose(l:string,v:string,t=' '){
  return String.fromCharCode(0xac00+(initial.indexOf(l)*21+vowel.indexOf(v))*28+final.indexOf(t));
}

export function korean(buffer:string,key:string) {
  const result=(text='',next='')=>({text,state:{buffer:next,stack:false}});
  const back=key==='Backspace';
  const consonant=key.length===1 && initial.includes(key);
  const isVowel=key.length===1 && vowel.includes(key);
  if(!back && !consonant && !isVowel) return result(buffer+key);
  if(!buffer) return result('',back?'':key);
  const n=buffer.charCodeAt(0)-0xac00;
  if(n<0 || n>=11172){
    if(back) return result('',split[buffer]?.[0]);
    if(initial.includes(buffer) && isVowel) return result('',compose(buffer,key));
    if(isVowel && joins[buffer+key]) return result('',joins[buffer+key]);
    return result(buffer,key);
  }
  const l=initial[Math.floor(n/588)],v=vowel[Math.floor(n/28)%21],t=final[n%28];
  if(back){
    if(t!==' ') return result('',compose(l,v,split[t]?.[0]));
    return result('',split[v]?compose(l,split[v][0]):l);
  }
  if(consonant){
    if(t===' ' && final.includes(key)) return result('',compose(l,v,key));
    if(joins[t+key]) return result('',compose(l,v,joins[t+key]));
  } else if(t!==' '){
    const pair=split[t];
    return result(compose(l,v,pair?.[0]),compose(pair?.[1]??t,key));
  } else if(joins[v+key]) return result('',compose(l,joins[v+key]));
  return result(buffer,key);
}
