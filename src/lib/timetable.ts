export const days=['周一','周二','周三','周四','周五','周六','周日'];
export const periods=[
  ['08:00','08:45'],['08:55','09:40'],['10:00','10:45'],['10:55','11:40'],
  ['14:00','14:45'],['14:55','15:40'],['16:00','16:45'],['16:55','17:40'],
  ['19:00','19:45'],['19:55','20:40'],
] as const;
export const groups=[
  {name:'上午',start:0,end:4},
  {name:'下午',start:4,end:8},
  {name:'晚上',start:8,end:10},
];
export const day=86400000;
export const zone=8*3600000;
export const isoDay=(time:number)=>new Date(time).toISOString().slice(0,10);
export const weekStart=(time:number)=>{
  const date=Math.floor(time/day)*day;
  return date-((new Date(date).getUTCDay()+6)%7)*day;
};
export type Rule={frequency:'every'|'odd'|'even'|'once';from?:string;until?:string};
export type Slot={id:number;course_id:number;day_of_week:number;start_time:string;end_time:string;
  location:string|null;week_pattern:string|null;courseName:string;semesterStart?:string;semesterEnd?:string};

export function recurrence(value:string|null):Rule {
  if(value==='odd'||value==='even') return {frequency:value};
  if(value?.startsWith('{')) {
    try {
      const r=JSON.parse(value) as Rule;
      if(['every','odd','even','once'].includes(r.frequency)) return r;
    } catch { /* Older rules are weekly by default. */ }
  }
  return {frequency:'every'};
}

export function weekday(value:number) { return value||7; }

export function occurs(slot:Slot,date:number) {
  if (weekday(slot.day_of_week)!==(new Date(date).getUTCDay()||7)) return false;
  const key=isoDay(date);
  const rule=recurrence(slot.week_pattern);
  if ((slot.semesterStart&&key<slot.semesterStart)||(slot.semesterEnd&&key>slot.semesterEnd)||
      (rule.from&&key<rule.from)||(rule.until&&key>rule.until)) return false;
  if (rule.frequency==='once') return key===rule.from;
  if (rule.frequency==='every') return true;
  const anchor=Date.parse(slot.semesterStart??rule.from??'');
  if (!Number.isFinite(anchor)) return false;
  const week=Math.floor((weekStart(date)-weekStart(anchor))/(day*7))+1;
  return week>0&&week%2===(rule.frequency==='odd'?1:0);
}

export function periodSpan(slot:Pick<Slot,'start_time'|'end_time'>) {
  const start=slot.start_time.slice(0,5);
  const end=slot.end_time.slice(0,5);
  const hits=periods.map(([a,b],i)=>start<b&&end>a?i:-1).filter(i=>i>=0);
  if (!hits.length) return null;
  const first=hits[0], last=hits.at(-1)!;
  const band=groups.find(({start,end})=>start<=first&&first<end);
  if (!band||last>=band.end) return null;
  return {first,last};
}

export function timeStatus(slot:Slot,date:number,now:number) {
  const key=isoDay(date);
  const start=Date.parse(key+'T'+slot.start_time.slice(0,5)+':00Z');
  const end=Date.parse(key+'T'+slot.end_time.slice(0,5)+':00Z');
  return now<start?'待授课':now>=end?'已授课':'授课中';
}
