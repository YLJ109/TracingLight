import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { createInput, questionIssue } from '@/lib/question-input';
import { QUESTION_TYPE_LABELS, DIFFICULTY_LABELS } from '@/lib/labels';
import { getDb, saveDb } from '@/storage/database/db';
import { auditLog, course, knowledgePoint, question } from '@/storage/database/shared/schema';

export type Format = 'docx' | 'xlsx';
export class ImportIssue extends Error {
  constructor(message:string,readonly status=400) { super(message); }
}

let running = 0;
export async function office(kind:Format, input?:Buffer) {
  if (running >= 3) throw new ImportIssue('正在解析其他文件，请稍后重试',429);
  running++;
  try {
    const local = process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python';
    return await new Promise<Buffer>((resolve,reject)=>{
      const child = execFile(existsSync(local)?local:'python',
        ['-I','-B','services/documents/question_import.py',input?'parse':'template',kind],
        {windowsHide:true,timeout:10000,maxBuffer:2*1024*1024,encoding:'buffer'},
        (error,data)=>error ? reject(new ImportIssue('文档解析失败，请使用模板或检查 Python 环境',503)) : resolve(data));
      child.stdin?.on('error',()=>reject(new ImportIssue('文档读取失败，请重试',503)));
      child.stdin?.end(input);
    });
  } finally { running--; }
}

type Session = Pick<ReturnType<typeof getDb>,'select'>;
function points(db:Session, teacherId:number, courseId:number, pointId:number) {
  const rows = db.select({id:knowledgePoint.id,name:knowledgePoint.name}).from(knowledgePoint)
    .innerJoin(course,eq(course.id,knowledgePoint.course_id))
    .where(and(eq(course.teacher_id,teacherId),eq(course.id,courseId))).all();
  if (!rows.some(p=>p.id===pointId)) throw new ImportIssue('课程或默认知识点不在您的授课范围内',403);
  return rows;
}

function code(labels:Record<string,string>, name:string) {
  return Object.keys(labels).find(key=>key===name || labels[key]===name);
}

function parseQuestion(cells:string[], catalog:ReturnType<typeof points>, courseId:number, pointId:number) {
  const [type,difficulty,content,raw,answer,score,analysis,topic] = cells;
  const matching = catalog.filter(p=>topic ? p.name===topic : p.id===pointId);
  if (matching.length!==1) return {issue:'本课程未找到唯一匹配的知识点'};
  const question_type=code(QUESTION_TYPE_LABELS,type);
  const level=code(DIFFICULTY_LABELS,difficulty);
  if (!question_type) return {issue:'题型不支持'};
  if (!level) return {issue:'难度应为简单、中等或困难'};
  if (!content) return {issue:'缺少题干'};
  if (!/^[1-9]\d{0,5}$/.test(score)) return {issue:'分值应为 1 至 999999 的整数'};
  const choice = question_type.endsWith('_choice');
  if (!choice && raw) return {issue:'非选择题请将选项留空'};
  const parts = raw.split('|').map(v=>v.trim());
  if (choice && (parts.length<2 || parts.length>26 || parts.includes('') || new Set(parts).size!==parts.length))
    return {issue:'请用 | 分隔 2 至 26 个不重复的选项'};
  if (question_type==='judgment' && !['正确','错误'].includes(answer)) return {issue:'判断题答案须为正确或错误'};
  const parsed = createInput.safeParse({
    course_id:courseId, knowledge_point_id:matching[0].id, question_type, difficulty:level, content,
    answer:choice ? answer.toUpperCase().replace(/[\s,，、]/g,'') : answer, default_score:Number(score), analysis,
    options:choice ? Object.fromEntries(parts.map((v,i)=>[String.fromCharCode(65+i),v])) : null,
  });
  if (!parsed.success) return {issue:'请检查内容长度和字段格式'};
  const issue = questionIssue(parsed.data);
  if (issue) return {issue};
  return {value:{...parsed.data, course_id:courseId,source:'manual'}, point:matching[0].name};
}

interface SheetRow {line:number;cells:string[]}
export async function importQuestions(actor:{userId:number;username:string}, courseId:number,
  pointId:number, format:Format, input:Buffer, confirmation:string|null) {
  const db = getDb();
  points(db,actor.userId,courseId,pointId);
  const parsed:{rows?:SheetRow[];error?:string} = JSON.parse((await office(format,input)).toString('utf8'));
  if (!parsed.rows?.length) throw new ImportIssue(parsed.error || '未找到题目');
  const sheet = parsed.rows;
  const result = db.transaction(tx=>{
    const catalog = points(tx,actor.userId,courseId,pointId);
    const existing = new Set(tx.select({text:question.content}).from(question)
      .where(and(eq(question.course_id,courseId),eq(question.is_active,true))).all().map(q=>q.text.trim()));
    const seen = new Set<string>();
    const rows = sheet.map(({line,cells})=>{
      const row = parseQuestion(cells,catalog,courseId,pointId);
      const content = cells[2];
      const issue = row.issue || (seen.has(content)?'文件内题干重复':existing.has(content)?'题库已有相同题干':undefined);
      seen.add(content);
      return {line,content,issue,point:row.point,value:row.value};
    });
    const invalid = rows.filter(row=>row.issue).length;
    const digest = createHash('sha256').update(JSON.stringify([actor.userId,courseId,pointId,rows])).digest('hex');
    if (confirmation===null) return {rows, invalid, digest};
    if (invalid || confirmation!==digest) throw new ImportIssue('预览内容已变化或存在重复题目，请重新预览',409);
    for (const row of rows) {
      if (!row.value) throw new ImportIssue('请先修正表格');
      tx.insert(question).values(row.value).run();
    }
    tx.insert(auditLog).values({operator_id:actor.userId,operator_name:actor.username,action:'question_import',
      target_type:'course',target_id:String(courseId),detail:'批量导入 '+rows.length+' 道题'}).run();
    return {count:rows.length};
  });
  if ('count' in result) saveDb();
  return result;
}
