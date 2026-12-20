import { z } from 'zod';
import { choiceOptions } from './student-assignment';

const positive=z.number().int().positive().safe();
const limit=positive.nullish();
const template=z.record(z.string().max(100),z.string().max(20000));
// 老师为实验题上传的模板/参考文件元数据（存于 question.options.templateFiles）
const templateFile=z.object({
  name:z.string().max(300),
  path:z.string().max(500),
  size:z.number().int().nonnegative().max(20*1024*1024),
  mime:z.string().max(120).optional(),
  kind:z.enum(['instructions','report-template']).optional(),
}).strict();
const templateFiles=z.array(templateFile).max(10);
const optionText=z.string().trim().min(1).max(20000);
const options=z.union([
  z.array(z.union([optionText,z.object({key:z.string().optional(),label:z.string().optional(),text:optionText}).passthrough()])).max(26),
  z.object({template,templateFiles:templateFiles.optional()}).strict(),
  z.record(z.string().regex(/^[A-Z]$/),optionText),
  z.string().max(100000),
]).nullish();

const fields=z.object({
  course_id:positive.optional(),knowledge_point_id:positive,
  content:z.string().trim().min(1).max(20000),
  question_type:z.enum(['single_choice','multi_choice','multiple_choice','judgment','fill_blank','short_answer','essay','programming','code','attachment']),
  difficulty:z.enum(['easy','medium','hard']),options,
  answer:z.string().trim().max(20000),analysis:z.string().max(20000).nullish(),
  min_chars:limit,max_chars:limit,min_select:limit,max_select:limit,
  default_score:positive.optional(),experiment_template:template.optional(),
});

export const createInput=fields.extend({source:z.enum(['manual','ai']).optional()});
export const editInput=fields.partial().extend({id:positive}).strict();

export function questionIssue(q:{
  answer:string;question_type:string;options?:unknown;min_chars?:number|null;max_chars?:number|null;
  min_select?:number|null;max_select?:number|null;
}) {
  if(q.question_type!=='attachment' && !q.answer.trim())return '请输入答案';
  if(q.min_chars && q.max_chars && q.min_chars>q.max_chars)return '最低字数不能超过最高字数';
  if(!q.question_type.endsWith('_choice'))return;
  const keys=choiceOptions(q.options).map((option,index)=>{
    if(typeof option==='string')return option.match(/^([A-Z])[.、．)]/)?.[1]??String.fromCharCode(65+index);
    const entry=option as {label?:string;key?:string}|null;
    return entry?.label || entry?.key || String.fromCharCode(65+index);
  });
  if(keys.length<2 || keys.length!==new Set(keys).size)return '请填写至少两个不同编号的选项';
  const answer=q.answer.toUpperCase().replace(/[\s,，、]/g,'');
  if(!answer || [...answer].some(letter=>!keys.includes(letter)) || new Set(answer).size!==answer.length)
    return '答案必须对应已填写的选项，且不能重复';
  if(q.question_type==='single_choice' && answer.length!==1)return '单选题只能设置一个正确答案';
  if((q.min_select??1)>answer.length || (q.max_select??keys.length)<answer.length ||
      (q.max_select??0)>keys.length)return '选择项数限制与正确答案或选项数不符';
}
