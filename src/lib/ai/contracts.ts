import { z } from 'zod';

export class AIServiceError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) {
    super(message); this.name = 'AIServiceError';
  }
}
export class AIOutputError extends AIServiceError {
  constructor() { super('AI_INVALID_RESPONSE', 502, 'AI返回内容未通过校验，请重试；尚未保存不完整结果'); }
}

const positiveId = z.number().int().positive().safe();
const canonicalType = z.enum(['single_choice','multi_choice','judgment','fill_blank','short_answer','programming']);
const canonicalizeType = (value: unknown) => value === 'multiple_choice' ? 'multi_choice' : value === 'code' ? 'programming' : value;
export const generationInput = z.object({
  course_id: positiveId.optional(), knowledge_point_id: positiveId,
  question_type: z.preprocess(canonicalizeType, canonicalType).default('single_choice'),
  difficulty: z.enum(['easy','medium','hard']).default('medium'),
  count: z.number().int().min(1).max(20).default(3),
  persist: z.boolean().default(true),
  custom_prompt: z.string().trim().max(2000).default(''),
});
export const singleGradeInput = z.object({question_id:positiveId,student_id:positiveId,assignment_id:positiveId});
export const batchGradeInput = z.object({student_id:positiveId,assignment_id:positiveId});

const questionShape = z.object({
  content:z.string().trim().min(1).max(20000),
  question_type:z.preprocess(canonicalizeType,canonicalType),
  difficulty:z.enum(['easy','medium','hard']),
  options:z.unknown().optional(),answer:z.string().trim().min(1).max(20000),
  analysis:z.string().trim().min(1).max(20000),default_score:z.number().int().min(1).max(100),
});
export interface GeneratedQuestion {
  content:string;question_type:z.infer<typeof canonicalType>;difficulty:'easy'|'medium'|'hard';
  options:Record<string,string>|null;answer:string;analysis:string;default_score:number;
}

/** Validate the whole batch before writing any row; do not repair substantive errors. */
export function validateGeneratedQuestions(value:unknown, expected:{count:number;question_type:string;difficulty:string}):GeneratedQuestion[] {
  const parsed=z.array(questionShape).length(expected.count).safeParse(value);
  if(!parsed.success) throw new AIOutputError();
  return parsed.data.map(q=>{
    if(q.question_type!==expected.question_type||q.difficulty!==expected.difficulty) throw new AIOutputError();
    let options:Record<string,string>|null=null;
    let answer=q.answer;
    if(q.question_type==='single_choice'||q.question_type==='multi_choice') {
      options={};
      const entries=Array.isArray(q.options) ? q.options.map((v,i)=>{
        if(typeof v!=='string') throw new AIOutputError();
        const match=v.match(/^\s*([A-Z])[.、．)]\s*([\s\S]+)$/);
        return match ? [match[1],match[2]] : [String.fromCharCode(65+i),v];
      }) : q.options && typeof q.options==='object' ? Object.entries(q.options) : [];
      if(entries.length!==4) throw new AIOutputError();
      for(const [key,text] of entries) {
        if(!/^[A-D]$/.test(key)||typeof text!=='string'||!text.trim()||key in options) throw new AIOutputError();
        options[key]=text.trim();
      }
      if(Object.keys(options).sort().join('')!=='ABCD') throw new AIOutputError();
      if(new Set(Object.values(options)).size!==4) throw new AIOutputError();
      answer=answer.toUpperCase().replace(/[\s,，、]/g,'');
      const letters=[...new Set(answer)];
      if(!/^[A-D]+$/.test(answer)||letters.length!==answer.length||(q.question_type==='single_choice'?answer.length!==1:answer.length<2)) throw new AIOutputError();
      answer=letters.sort().join('');
    } else if(q.question_type==='judgment') {
      const normalized:Record<string,string>={'true':'正确','false':'错误','对':'正确','错':'错误','正确':'正确','错误':'错误'};
      answer=normalized[answer.toLowerCase()]||'';
      if(!answer) throw new AIOutputError();
    }
    return {...q,options,answer};
  });
}

/** Find one complete root JSON value without mistaking nested annotation arrays for the result. */
export function parseStructuredContent(content:string):unknown {
  const text=content.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  try {const result:unknown=JSON.parse(text);if(result&&typeof result==='object')return result;} catch { /* Try a prose-wrapped root. */ }
  const start=text.search(/[\[{]/);
  if(start<0) throw new AIOutputError();
  const stack:string[]=[];let quoted=false,escaped=false;
  for(let i=start;i<text.length;i++) {
    const ch=text[i];
    if(quoted){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')quoted=false;continue;}
    if(ch==='"'){quoted=true;continue;}
    if(ch==='{'||ch==='[')stack.push(ch);
    else if(ch==='}'||ch===']'){
      if(stack.pop()!==(ch==='}'?'{':'['))throw new AIOutputError();
      if(!stack.length){try{return JSON.parse(text.slice(start,i+1));}catch{throw new AIOutputError();}}
    }
  }
  throw new AIOutputError();
}

const finite=z.number().finite();
const gradingShape=z.object({
  total_score:finite.min(0),full_score:finite.min(0),
  dimension_scores:z.object({knowledge_accuracy:finite.min(0).max(100),logic_completeness:finite.min(0).max(100),expression_clarity:finite.min(0).max(100),expansion:finite.min(0).max(100)}),
  annotations:z.array(z.object({content:z.string(),type:z.string(),comment:z.string(),point_deduction:finite.min(0)})),
  unmastered_knowledge_ids:z.array(positiveId),error_type:z.string(),overall_comment:z.string().trim().min(1).max(5000),
  ai_generated_probability:finite.min(0).max(1).nullable().optional(),
});
export function validateGradingResult(value:unknown,fullScore:number,knowledgePointId:number) {
  const parsed=gradingShape.safeParse(value);
  if(!parsed.success||!Number.isFinite(fullScore)||fullScore<0)throw new AIOutputError();
  const result=parsed.data;
  if(result.full_score!==fullScore||result.total_score>fullScore||result.annotations.some(a=>a.point_deduction>fullScore)||result.unmastered_knowledge_ids.some(id=>id!==knowledgePointId))throw new AIOutputError();
  return {...result,ai_generated_probability:result.ai_generated_probability??null};
}

const explanation=z.string().trim().min(1).max(4000);
const analysisShape=z.object({
  error_analysis:explanation,knowledge_explanation:explanation,learning_suggestion:explanation,
  similar_questions:z.array(z.object({
    content:explanation,options:z.unknown().optional(),answer:explanation,analysis:explanation,
  })).length(2),
});

export function validateErrorAnalysis(value:unknown,type:string) {
  const parsed=analysisShape.safeParse(value);
  if(!parsed.success)throw new AIOutputError();
  const normalized=canonicalType.safeParse(canonicalizeType(type));
  const question_type=normalized.success?normalized.data:'short_answer';
  const questions=validateGeneratedQuestions(parsed.data.similar_questions.map(q=>({
    ...q,question_type,difficulty:'medium',default_score:10,
  })),{count:2,question_type,difficulty:'medium'});
  if(questions[0].content===questions[1].content)throw new AIOutputError();
  return {...parsed.data,similar_questions:questions.map(({content,answer,analysis,options})=>({
    content,answer,analysis,options:options?Object.entries(options).map(([key,text])=>key+'. '+text):null,
  }))};
}

export type ErrorAnalysisResult=ReturnType<typeof validateErrorAnalysis>;

export function savedErrorAnalysis(record:unknown,type:string) {
  try { return validateErrorAnalysis(record,type); }
  catch(error) {
    if(error instanceof AIOutputError)return null;
    throw error;
  }
}
