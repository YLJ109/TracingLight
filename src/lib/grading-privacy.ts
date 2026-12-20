const identityLabel=/^(?:学生姓名|学生|姓名|学号|账号|工号|同组成员|组员|组长|指导教师|指导老师|班级|专业|联系方式|手机号|邮箱|student(?:name|id)?|name|class|major|e-?mail|phone)s*(?:[:：]|\||$)/i;
const sectionLabel=/^(?:[一二三四五六七八九十]+[、.．]|\d+[、.．]|实验(?:目的|原理|步骤|数据|结果|总结|内容|器材))/;

/** Clean assessment text at the model boundary, leaving stored work and its preview intact. */
export function redactGradingIdentity(text:string, identifiers:readonly (string|null|undefined)[]=[]):string {
  let nextIsValue=false;
  const kept:string[]=[];
  for (const line of text.split(/\r?\n/)) {
    const normalized=line.trim().replace(/[^\S\r\n]+/g,'');
    if (identityLabel.test(normalized)) {
      const separator=normalized.search(/[:：|]/);
      nextIsValue=separator<0||!normalized.slice(separator+1).replace(/^\|+/,'');
      continue;
    }
    if (nextIsValue && normalized && !sectionLabel.test(normalized)) {
      nextIsValue=false;
      continue;
    }
    nextIsValue=false;
    kept.push(line);
  }
  return [...new Set(identifiers.map(value=>value?.trim()).filter((value):value is string=>!!value&&value.length>=2))]
    .sort((a,b)=>b.length-a.length)
    .reduce((visible,value)=>visible.replaceAll(value,'[已脱敏]'),kept.join('\n'))
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[已脱敏]');
}
