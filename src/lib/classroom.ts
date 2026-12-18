export const labels = { draw:'随机选人', buzz:'抢答', poll:'单选投票', survey:'课堂问卷', quiz:'随堂测验', group:'小组任务' };
export type Kind = keyof typeof labels;
export interface Participant {
  studentId:number; name:string; team:number|null; response:string|null; points:number; revoked?:number;
}
export interface Activity {
  id:number; title:string; kind:Kind; started:number; end:number; courseName:string;
  files?:{team:number;filename:string}[]; options:string[]; published:boolean; answer:number|null; members:Participant[];
}

export function teamResults(members:Participant[]) {
  const groups = new Map<number,Participant[]>();
  for (const member of members) {
    if (member.team == null) continue;
    const group = groups.get(member.team) ?? [];
    group.push(member);
    groups.set(member.team, group);
  }
  return Array.from(groups, ([team, students]) => ({
    team, students, response: students.find(s => s.response !== null)?.response ?? null,
  })).sort((a,b) => a.team-b.team);
}

export function attendanceCode(hash:string) {
  const match = /^#sign=([1-9]\d{0,15})-(\d{6})$/.exec(hash);
  if (!match || !Number.isSafeInteger(Number(match[1]))) return null;
  return { sessionId:Number(match[1]), code:match[2] };
}

// QR payloads are data only. Never navigate to a scanned URL.
export function scannedAttendanceCode(payload:string, origin:string, sessionId:number) {
  const prefix = origin + '/student/attendance';
  if (!payload.startsWith(prefix)) return null;
  const result = attendanceCode(payload.slice(prefix.length));
  return result?.sessionId === sessionId ? result.code : null;
}

export function attendanceRows<T extends {endsAt:number; signedAt:number|null}>(rows:T[], now:number) {
  const pending:T[] = [];
  const history:T[] = [];
  for (const row of rows) {
    if (row.endsAt > now && row.signedAt === null) pending.push(row);
    else history.push(row);
  }
  return { pending, history };
}

export function parseQuestion(line:string) {
  const [title,...choices]=line.split('|').map(s=>s.trim());
  const multiple=title.startsWith('*');
  return {title:multiple?title.slice(1).trim():title,choices,multiple};
}

export function validSurvey(lines:string[]) {
  return lines.length>0 && lines.length<=10 && lines.every(line=>{
    const {title,choices}=parseQuestion(line);
    return title.length>0 && line.length<=500 && choices.length>=2 && choices.length<=6 &&
      choices.every(Boolean) && new Set(choices).size===choices.length;
  });
}

export function validResponses(lines:string[],value:string) {
  const sections=value.split(';');
  return sections.length===lines.length && lines.every((line,i)=>{
    const {choices,multiple}=parseQuestion(line);
    const answers=sections[i].split(',');
    return (multiple || answers.length===1) && new Set(answers).size===answers.length &&
      answers.every(answer=>choices.some((_,index)=>String(index)===answer));
  });
}
