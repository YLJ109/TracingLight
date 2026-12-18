export const languages = {
  'zh-CN': { name: '简体中文', short: '中文', menu: '切换语言', dir: 'ltr' },
  ug: { name: 'ئۇيغۇرچە', short: 'ئۇيغۇرچە', menu: 'تىل ئالماشتۇرۇش', dir: 'rtl' },
  bo: { name: 'བོད་ཡིག', short: 'བོད་ཡིག', menu: 'སྐད་ཡིག་བརྗེ་བ།', dir: 'ltr' },
  'mn-Mong': { name: 'ᠮᠣᠩᠭᠣᠯ ᠪᠢᠴᠢᠭ', short: 'ᠮᠣᠩᠭᠣᠯ', menu: 'ᠬᠡᠯᠡ ᠰᠣᠯᠢᠬᠤ', dir: 'ltr' },
  ko: { name: '조선말', short: '조선말', menu: '언어 변경', dir: 'ltr' },
  en: { name: 'English', short: 'English', menu: 'Change language', dir: 'ltr' },
} as const;

export type Locale = keyof typeof languages;
export type Messages = Readonly<Record<string,string>>;
export function isLocale(value:unknown):value is Locale {
  return typeof value === 'string' && Object.hasOwn(languages,value);
}

export function makeTranslator(messages:Messages) {
  // Match complete phrases before generic suffixes such as "{0} 个知识点".
  const templates = Object.keys(messages).filter(key=>key.includes('{0}')).map(key=>{
    const segments=key.split(/\{\d+\}/);
    const escaped=segments.map(part=>part.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&'));
    // Handle numbers and short interpolated status text without scanning arbitrary paragraphs.
    const literalLength=segments.join('').length;
    const numeric = literalLength<4 || segments.length>3;
    return {
      match:new RegExp('^'+escaped.join(numeric?'([0-9./% -]{1,22})':'(.{1,64}?)')+'$','u'),
      target:messages[key],
      literalLength,
    };
  }).sort((a,b)=>b.literalLength-a.literalLength);
  function lookup(key:string):string {
    if (Object.hasOwn(messages,key)) return messages[key];
    if (key.length>190) return key;
    for(const {match,target} of templates) {
      const parts=match.exec(key);
      if(parts) return target.replace(/\{(\d+)\}/g,(_,index)=>parts[Number(index)+1] ?? '');
    }
    // Counts and schedules often combine dates and several short labels.
    const pieces=key.split(/([\u3400-\u9fff]+)/u);
    if(pieces.length>1 && pieces.every((part,i)=>i%2===0 || Object.hasOwn(messages,part))) {
      return pieces.map((part,i)=>i%2?messages[part]:part).join('');
    }
    return key;
  }
  function ui(value:string):string;
  function ui<T>(value:T):T;
  function ui(value:unknown) {
    if(typeof value!=='string' || !/[\u3400-\u9fff]/.test(value)) return value;
    const key=value.trim().replace(/\s+/g,' ');
    const translation=lookup(key);
    return translation===key ? value : value.replace(value.trim(),()=>translation);
  }
  return ui;
}

export const original = makeTranslator({});

