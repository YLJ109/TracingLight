import type { TakeData } from './take-types';

export interface DraftAnswer {question_id:number; student_answer:string; marked:boolean}
type DraftPaper = Pick<TakeData,'paper'|'paper_version'|'attempt'|'revision'|'exam'|'student'|'draft_key'>;

export function draftKey(studentId:number, examId:number) {
  return 'tl:exam:'+studentId+':'+examId;
}

export function encodeDraft(data: DraftPaper, revision:number, answers:DraftAnswer[]) {
  return JSON.stringify({paper:data.paper_version,attempt:data.attempt.id,revision,answers});
}

export function decodeDraft(raw:string, data:DraftPaper): DraftAnswer[] | null {
  try {
    const draft=JSON.parse(raw);
    if (!data.paper_version || !Number.isSafeInteger(data.revision) ||
        draft.attempt!==data.attempt.id || draft.paper!==data.paper_version ||
        draft.revision!==data.revision || !Array.isArray(draft.answers) ||
        draft.answers.length!==data.paper.length) return null;
    for (const [i,p] of data.paper.entries()) {
      const item=draft.answers[i];
      if (!item || item.question_id!==p.id || typeof item.student_answer!=='string' ||
          typeof item.marked!=='boolean') return null;
    }
    return draft.answers;
  } catch { return null; }
}

type Envelope={id:string;expires:number;updated:number;iv:string;cipher:string};
export type DraftLocation='device'|'tab'|false;
const encoder=new TextEncoder();
const pending=new Map<string,{attempt:number;revision:number}>();
let writer:string|undefined;

function bytes(raw:string) {
  return Uint8Array.from(atob(raw),c=>c.charCodeAt(0));
}
function base64(input:Uint8Array) {
  let raw='';
  for(let i=0;i<input.length;i+=8192) raw+=String.fromCharCode(...input.subarray(i,i+8192));
  return btoa(raw);
}
function cipherKey(data:DraftPaper) {
  return crypto.subtle.importKey('raw',bytes(data.draft_key??''),'AES-GCM',false,['encrypt','decrypt']);
}
function params({id,updated,expires,iv}:Omit<Envelope,'cipher'>) {
  return {name:'AES-GCM',iv:bytes(iv),additionalData:encoder.encode(JSON.stringify([id,updated,expires]))};
}
function parse(raw:string):Envelope|null {
  try {
    const e=JSON.parse(raw);
    if (typeof e?.id==='string' && Number.isFinite(e.expires) && Number.isFinite(e.updated) &&
        typeof e.iv==='string' && typeof e.cipher==='string') return e;
  } catch { /* Old or truncated data. */ }
  return null;
}
function stored(key:string) {
  const records:Array<{storage:Storage;name:string;raw:string;entry:Envelope|null}>=[];
  for (const tab of [true,false]) {
    try {
      const storage=tab?sessionStorage:localStorage;
      const names=tab?[key]:Object.keys(storage).filter(name=>name.startsWith(key+':v1:'));
      for(const name of names){
        const raw=storage.getItem(name);
        if(raw) records.push({storage,name,raw,entry:parse(raw)});
      }
    } catch { /* Browsers can disable either storage area separately. */ }
  }
  return records;
}
function discard({storage,name,raw}:ReturnType<typeof stored>[number]){
  try {
    if(storage.getItem(name)===raw) storage.removeItem(name);
  } catch { console.warn('无法清理考试草稿'); }
}

// A closed exam may no longer return a paper, so purge before requesting admission.
export function purgeExpiredDrafts(){
  for(const tab of [true,false]){
    try {
      const storage=tab?sessionStorage:localStorage;
      for(const name of Object.keys(storage)){
        if(!/^tl:exam:\d+:\d+(?::v1:|$)/.test(name))continue;
        const raw=storage.getItem(name);
        if(!raw)continue;
        const entry=parse(raw);
        if(!entry || entry.expires<=Date.now())discard({storage,name,raw,entry});
      }
    } catch { /* Recovery is optional if device storage is disabled. */ }
  }
}

/** A delayed server acknowledgement can only clear revisions older than itself. */
export function clearDraft(key:string,attempt?:number,before=Infinity) {
  const active=pending.get(key);
  if(active && (attempt===undefined||active.attempt===attempt) && active.revision<before) pending.delete(key);
  for(const record of stored(key)){
    const e=record.entry;
    const prefix=key+':v1:'+attempt+':';
    if(!e || attempt===undefined || (e.id.startsWith(prefix) && Number(e.id.slice(prefix.length).split(':')[0])<before)) {
      discard(record);
    }
  }
}

export async function storeDraft(data:DraftPaper,revision:number,answers:DraftAnswer[],
  expires=Date.parse(data.attempt.deadline)):Promise<DraftLocation> {
  const key=draftKey(data.student.id,data.exam.id);
  const job={attempt:data.attempt.id,revision};
  pending.set(key,job);
  let id='';
  try {
    if (!data.draft_key || !(expires>Date.now())) return false;
    // A newly opened tab may inherit sessionStorage. Never reuse its writer ID.
    writer??=crypto.randomUUID();
    id=key+':v1:'+job.attempt+':'+revision+':'+writer;
    const meta={id,expires,updated:Date.now(),iv:base64(crypto.getRandomValues(new Uint8Array(12)))};
    const cipher=await crypto.subtle.encrypt(params(meta),await cipherKey(data),encoder.encode(encodeDraft(data,revision,answers)));
    if(pending.get(key)!==job || expires<=Date.now())return false;
    const raw=JSON.stringify({...meta,cipher:base64(new Uint8Array(cipher))});
    let location:DraftLocation=false;
    for(const tab of [true,false]){
      const name=tab?key:id;
      try {
        (tab?sessionStorage:localStorage).setItem(name,raw);
        location=tab?'tab':'device';
      } catch {
        // Do not restore a superseded edit if a larger write exhausted the quota.
        try { (tab?sessionStorage:localStorage).removeItem(name); }
        catch { /* Storage unavailable. */ }
      }
    }
    return location;
  } catch {
    if(pending.get(key)===job) for(const record of stored(key)){
      if(record.name===key || record.name===id) discard(record);
    }
    return false;
  } finally {
    if(pending.get(key)===job)pending.delete(key);
  }
}

export async function restoreDraft(data:DraftPaper) {
  const key=draftKey(data.student.id,data.exam.id);
  const prefix=key+':v1:'+data.attempt.id+':';
  const candidates=stored(key);
  let stale=false;
  let draft:DraftAnswer[]|null=null;
  let source:DraftLocation=false;
  // Prefer this tab; otherwise take the newest matching edit across browser restarts.
  candidates.sort((a,b)=>Number(b.name===key)-Number(a.name===key) ||
    (b.entry?.updated??0)-(a.entry?.updated??0));
  for(const record of candidates){
    const e=record.entry;
    if(!e || e.expires<=Date.now() || !e.id.startsWith(prefix+data.revision+':')){
      if(e && e.expires>Date.now()){
        const [attempt,revision]=e.id.slice((key+':v1:').length).split(':').map(Number);
        if(attempt>data.attempt.id || (attempt===data.attempt.id && revision>data.revision))continue;
      }
      discard(record);
      stale=true;
      continue;
    }
    if(draft || !data.draft_key || !globalThis.crypto?.subtle)continue;
    try {
      const raw=await crypto.subtle.decrypt(params(e),await cipherKey(data),bytes(e.cipher));
      draft=decodeDraft(new TextDecoder().decode(raw),data);
      if(draft){source=record.name===key?'tab':'device';continue;}
    } catch { /* Invalid key, changed paper, or damaged ciphertext. */ }
    discard(record);
    stale=true;
  }
  return {draft,source,stale};
}

export function warningMinutes(previous:number|null, remaining:number) {
  if (remaining <= 0) return null;
  for (const minutes of [5,15]) {
    if (remaining<=minutes*60 && (previous===null || previous>minutes*60)) return minutes;
  }
  return null;
}
