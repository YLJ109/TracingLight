import { QUESTION_TYPE_LABELS, DIFFICULTY_LABELS } from '@/lib/labels';
import { questionOptions } from '@/features/assignments/question-options';
import type { CourseItem, KnowledgePoint } from '@/features/assignments/question-bank';

export interface Catalog { courses:CourseItem[]; knowledgePoints:KnowledgePoint[] }
export interface Question {
  id: number;
  course_id: number;
  knowledge_point_id: number;
  question_type: string;
  difficulty: string;
  content: string;
  options: unknown;
  answer: string;
  analysis: string|null;
  default_score: number;
  source: string;
  locked?: boolean;
  min_chars?: number | null;
  max_chars?: number | null;
  min_select?: number | null;
  max_select?: number | null;
  accuracy?: number | null;
  accuracy_attempts?: number;
  used_count?: number;
  is_used?: boolean;
  course?: { id: number; name: string; short_name: string };
  knowledge_point?: { id: number; name: string };
}

export type Candidate=Omit<Question,'id'|'source'>;
export const questionTypes=['single_choice','multi_choice','judgment','fill_blank','short_answer','programming','essay','attachment']
  .map(value=>({value,label:QUESTION_TYPE_LABELS[value]}));
export const difficulties=Object.entries(DIFFICULTY_LABELS).map(([value,label])=>({value,label}));
export const choices=(rows:CourseItem[])=>rows.map(row=>({value:String(row.id),label:row.name}));
export const canonicalType=(type:string)=>type==='multiple_choice'?'multi_choice':type==='code'?'programming':type;
export const isSubjective=(type:string)=>['short_answer','essay','programming'].includes(type);

export const EXPERIMENT_TEMPLATE_FIELDS: Array<{ key: string; label: string; placeholder: string; multiline?: boolean }> = [
  { key: 'experiment_name', label: '实验名称', placeholder: '如：测量自由落体加速度' },
  { key: 'materials', label: '实验材料及器材', placeholder: '列举所需的材料与仪器', multiline: true },
  { key: 'purpose', label: '实验目的', placeholder: '说明本实验要验证或探究的目标', multiline: true },
  { key: 'steps', label: '实验步骤', placeholder: '分步描述操作过程', multiline: true },
  { key: 'data_record', label: '数据记录', placeholder: '记录观测数据', multiline: true },
  { key: 'result_analysis', label: '结果与分析', placeholder: '数据处理、误差分析与结果讨论', multiline: true },
  { key: 'conclusion', label: '实验结论', placeholder: '得出的最终结论', multiline: true },
];

function defaultExperimentTemplate(): Record<string, string> {
  return { experiment_name: '', materials: '', purpose: '', steps: '', data_record: '', result_analysis: '', conclusion: '' };
}

// 从题目 options 中解析实验报告模板（options 结构为 { template: { ... } }，兼容已存在字符串 JSON）
function parseQuestionOptions(q: Question | null): { template: Record<string, string>; templateFiles: TemplateFileMeta[] } {
  let opts: unknown = q?.options;
  if (typeof opts === 'string') { try { opts = JSON.parse(opts); } catch { opts = undefined; } }
  const o = (opts && typeof opts === 'object' ? opts : {}) as { template?: Record<string, string>; templateFiles?: TemplateFileMeta[] };
  const files = Array.isArray(o.templateFiles) ? o.templateFiles.filter((f) => f && typeof f.path === 'string' && typeof f.name === 'string') : [];
  return { template: { ...defaultExperimentTemplate(), ...(o.template || {}) }, templateFiles: files };
}

export interface TemplateFileMeta { name: string; path: string; size: number; mime?: string }


export function editorDraft(question:Question|null,course:string,point:string) {
  const options=questionOptions(question?.options);
  const parsed=parseQuestionOptions(question);
  return {
    course_id:question?String(question.course_id):course,
    knowledge_point_id:question?String(question.knowledge_point_id):point,
    question_type:canonicalType(question?.question_type??'single_choice'),
    difficulty:question?.difficulty??'medium',
    content:question?.content??'',
    options:options.length ? Object.fromEntries(options.map(o=>[o.key,o.text])) : {A:'',B:'',C:'',D:''},
    answer:question?.answer??'',
    analysis:question?.analysis??'',
    default_score:String(question?.default_score??10),
    min_chars:String(question?.min_chars??''),max_chars:String(question?.max_chars??''),
    min_select:String(question?.min_select??''),max_select:String(question?.max_select??''),
    template:parsed.template,
    templateFiles:parsed.templateFiles,
  };
}

export function editorPayload(draft:ReturnType<typeof editorDraft>) {
  const {question_type:type,template,templateFiles,options,...fields}=draft;
  const multi=type==='multi_choice';
  const choice=multi||type==='single_choice';
  const limit=(v:string)=>v===''?null:Number(v);
  const entries=Object.entries(options).filter(([,text])=>text.trim()).map(([key,text])=>[key,text.trim()]);
  return {
    ...fields,course_id:Number(draft.course_id),knowledge_point_id:Number(draft.knowledge_point_id),
    question_type:type,content:fields.content.trim(),analysis:fields.analysis.trim(),
    answer:choice?fields.answer.toUpperCase().replace(/[\s,，、]/g,''):fields.answer.trim(),
    default_score:Number(fields.default_score),
    options:type==='attachment'?{template,...(templateFiles.length?{templateFiles}:{})}:choice?Object.fromEntries(entries):null,
    min_chars:isSubjective(type)?limit(fields.min_chars):null,max_chars:isSubjective(type)?limit(fields.max_chars):null,
    min_select:multi?limit(fields.min_select):null,max_select:multi?limit(fields.max_select):null,
  };
}
