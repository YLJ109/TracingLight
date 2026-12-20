'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { toast } from 'sonner';
import { useState, type ReactNode } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { BarChart3, BookOpenCheck, Hand, Plus, Shuffle, Users } from 'lucide-react';
import { HistoryPages } from './ui/workspace';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogTitle, DialogHeader } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { validSurvey, validResponses, parseQuestion, labels, teamResults, type Participant, type Activity, type Kind } from '@/lib/classroom';
import { remaining, stamp } from '@/hooks/use-attendance';
import { useWorkspaceData } from '@/hooks/use-workspace-data';

const icons = { draw:Shuffle, buzz:Hand, survey:BookOpenCheck, poll:BarChart3, quiz:BookOpenCheck, group:Users };
const kinds = Object.keys(labels) as Kind[];
type Submit = (body:object,message:string)=>Promise<number|undefined>;

export function ClassroomPanel({ courseId,studentCourseId,children }:{courseId?:number;studentCourseId?:number;children:ReactNode}) {
  const uiText=useUiText();
  const search = useSearchParams();
  const live = search.get('tab')==='live';
  const router=useRouter();
  const path=usePathname();
  return <>
    <nav aria-label={uiText("课堂活动")} className="flex gap-4 border-b">
      {['签到','互动'].map((name,i)=><button key={name} aria-pressed={live===!!i}
        onClick={()=>{
        const next=new URLSearchParams(search.toString());
        if(i) next.set('tab','live'); else next.delete('tab');
        router.replace(next.size?path+'?'+next:path,{scroll:false});
      }} className={'border-b-2 px-3 py-2 text-sm font-semibold transition-colors '+
          (live===!!i?'border-primary text-primary':'border-transparent text-muted-foreground hover:text-foreground')}><UiLabel>{name}</UiLabel></button>)}
    </nav>
    {live ? <Interactions courseId={courseId} studentCourseId={studentCourseId}/> : children}
  </>;
}

function Composer({courseId,submit,busy,done}:{courseId:number;submit:Submit;busy:boolean;done:(id:number)=>void}) {
  const uiText=useUiText();
  const [kind,setKind]=useState<Kind>('draw');
  const [title,setTitle]=useState('');
  const [choices,setChoices]=useState(['','']);
  const [correct,setCorrect]=useState(0);
  const [minutes,setMinutes]=useState('5');
  const [teams,setTeams]=useState('2');
  const [questions,setQuestions]=useState('');
  const survey=questions.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const choice=kind==='quiz'||kind==='poll';
  const values=choices.map(v=>v.trim());
  const duplicate=choice && new Set(values.filter(Boolean)).size<values.filter(Boolean).length;
  const invalid=(kind==='survey'&&!validSurvey(survey))||(!title.trim() && !['buzz','draw'].includes(kind)) || (choice && (duplicate || values.some(v=>!v)));
  return <DialogContent className="max-h-[90dvh] overflow-y-auto p-4 sm:max-w-lg sm:p-6" aria-describedby={undefined}>
    <DialogHeader><DialogTitle><UiLabel>发起互动</UiLabel></DialogTitle></DialogHeader>
    <form className="space-y-5" onSubmit={async e=>{
      e.preventDefault();
      if(invalid || busy) return;
      const id=await submit({action:'create',courseId,kind,title:title.trim()||labels[kind],minutes:Number(minutes),
        survey:kind==='survey'?survey:undefined,options:choice?values:undefined,answer:kind==='quiz'?correct:undefined,teams:kind==='group'?Number(teams):undefined},
        kind==='draw'?'已随机选出一名学生':'活动已发出');
      if(id) done(id);
    }}>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-3">
        {kinds.map(k=>{const Icon=icons[k];return <button type="button" key={k} aria-pressed={kind===k}
          className={'flex flex-col items-center gap-2 rounded-xl border py-3 text-xs font-medium '+(kind===k?'border-primary/25 bg-primary/10 text-primary':'hover:bg-muted')}
          onClick={()=>setKind(k)}><Icon size={18}/><UiLabel>{labels[k]}</UiLabel></button>;})}
      </div>
      <label className="block space-y-2 text-sm font-medium"><span><UiLabel>{kind==='survey'?'问卷标题':choice?'题目':kind==='group'?'小组任务':'提问内容（选填）'}</UiLabel></span>
        <Input value={title} maxLength={180} onChange={e=>setTitle(e.target.value)} placeholder={uiText(kind==='group'?'例如，讨论并提交本组的解题思路':'输入课堂问题')}/>
      </label>
      {kind==='survey' && <label className="block space-y-2 text-sm">
        <span><UiLabel>每行一题，用 | 分隔题目和选项，多选题以 * 开头。最多 10 题，每题 2 至 6 项。</UiLabel></span>
        <Textarea rows={6} value={questions} onChange={e=>setQuestions(e.target.value)}
          placeholder={uiText('课堂节奏如何 | 偏快 | 合适 | 偏慢\n*希望增加哪些内容 | 例题 | 操作讲解 | 实操')}/>
        {questions&&!validSurvey(survey)&&<span role="alert"><UiLabel>请检查题目、选项数量和重复内容。</UiLabel></span>}
      </label>}
      {choice && <div className="space-y-2">
        <p className="text-sm font-medium"><UiLabel>{kind==='quiz'?'选项 · 勾选正确答案':'单选投票'}</UiLabel></p>
        {choices.map((v,i)=><div className="flex items-center gap-2" key={i}>
          {kind==='quiz' && <input type="radio" name="correct" aria-label={uiText('正确答案 '+(i+1))} checked={correct===i} onChange={()=>setCorrect(i)} className="accent-primary"/>}
          <Input value={v} maxLength={100} placeholder={uiText('选项 '+String.fromCharCode(65+i))}
            onChange={e=>setChoices(choices.map((item,j)=>j===i?e.target.value:item))}/>
        </div>)}
        <div className="flex gap-4 text-xs text-primary">
          {choices.length<6 && <button type="button" onClick={()=>setChoices([...choices,''])}><UiLabel>添加选项</UiLabel></button>}
          {choices.length>2 && <button type="button" onClick={()=>{setChoices(choices.slice(0,-1));setCorrect(Math.min(correct,choices.length-2));}}><UiLabel>移除末项</UiLabel></button>}
          {duplicate && <span className="text-red-600"><UiLabel>选项不能重复</UiLabel></span>}
        </div>
      </div>}
      <div className="sticky -bottom-4 flex flex-wrap items-center gap-3 border-t bg-background py-3 sm:-bottom-6">
        {kind!=='draw' && <Select value={minutes} onValueChange={setMinutes}><SelectTrigger aria-label={uiText("时长")}><SelectValue/></SelectTrigger>
          <SelectContent>{[1,3,5,10,15,30].map(n=><SelectItem key={n} value={String(n)}>{n} <UiLabel>分钟</UiLabel></SelectItem>)}</SelectContent></Select>}
        {kind==='group' && <Select value={teams} onValueChange={setTeams}><SelectTrigger aria-label={uiText("小组数量")}><SelectValue/></SelectTrigger>
          <SelectContent>{[2,3,4,5,6,8,10,12].map(n=><SelectItem key={n} value={String(n)}><UiLabel>随机分</UiLabel> {n} <UiLabel>组</UiLabel></SelectItem>)}</SelectContent></Select>}
        <Button className="ml-auto" disabled={busy||invalid} type="submit"><UiLabel>{kind==='draw'?'随机选人':'立即发起'}</UiLabel></Button>
      </div>
    </form>
  </DialogContent>;
}

function Interactions({courseId,studentCourseId}:{courseId?:number;studentCourseId?:number}) {
  const uiText=useUiText();
  const scope=courseId??studentCourseId;
  const [page,setPage]=useState(1);
  const {data,now,error,busy,refresh,submit}=useWorkspaceData<{activities:Activity[]}>(
    '/api/classroom?page='+page+(scope?'&course_id='+scope:''),2500);
  const [open,setOpen]=useState(false);
  const [selected,setSelected]=useState<number>();
  const rows=data?.activities??[];
  const active=rows.filter(a=>a.end>now);
  const recent=rows.filter(a=>a.end<=now);
  const selectedRow=active.length ? undefined : recent.find(a=>a.id===selected) ?? recent[0];
  return <section className="space-y-4">
    <header className="flex items-center justify-between">
      <h2 className="font-semibold"><UiLabel>{active.length?'进行中':'课堂互动'}</UiLabel></h2>
      {courseId && page===1 && !active.length && <Button size="sm" disabled={busy||!data||!!error} onClick={()=>setOpen(true)}><Plus size={15}/><UiLabel>发起互动</UiLabel></Button>}
    </header>
    {error && <button role="alert" onClick={refresh}><UiLabel>{error}</UiLabel> <UiLabel>· 点击重试</UiLabel></button>}
    <UiLabel>{!data && !error && '正在加载…'}</UiLabel>
    {data && !rows.length && <p className="rounded-xl border border-dashed py-14 text-center text-sm text-muted-foreground"><UiLabel>暂无课堂互动</UiLabel></p>}
    {active.map(a=><ActivityCard key={a.id} a={a} now={now} teacher={!!courseId} submit={submit} busy={busy}/>)}
    {!active.length && !!recent.length && <div className="flex items-center justify-between gap-3">
      <h3 className="shrink-0 text-sm font-semibold text-muted-foreground"><UiLabel>历史记录</UiLabel></h3>
      <Select value={selectedRow?String(selectedRow.id):''} onValueChange={v=>setSelected(Number(v))}>
        <SelectTrigger className="max-w-[70%]" aria-label={uiText("选择历史活动")}><SelectValue placeholder={uiText("查看往期活动")}/></SelectTrigger>
        <SelectContent>{recent.map(a=><SelectItem key={a.id} value={String(a.id)}>{stamp(a.started)} · {a.title.slice(0,18)}</SelectItem>)}</SelectContent>
      </Select>
    </div>}
    <HistoryPages page={page} more={rows.length===40} onChange={setPage}/>
    {selectedRow && <ActivityCard key={selectedRow.id} a={selectedRow} now={now} teacher={!!courseId} submit={submit} busy={busy}/>}
    {courseId && <Dialog open={open} onOpenChange={setOpen}>
      {open && <Composer courseId={courseId} submit={submit} busy={busy} done={id=>{setSelected(id);setOpen(false);}}/>}
    </Dialog>}
  </section>;
}

function ActivityCard({a,now,teacher,submit,busy}:{a:Activity;now:number;teacher:boolean;submit:Submit;busy:boolean}) {
  const uiText=useUiText();
  const [value,setValue]=useState('');
  const [file,setFile]=useState<File>();
  function attachment(team?:number|null) {
    const item=a.files?.find(f=>f.team===team);
    return item && <a className="block break-all text-sm text-primary underline" href={'/api/classroom?file='+a.id+'&team='+team}><UiLabel>下载</UiLabel> {item.filename}</a>;
  }
  async function submitTeam() {
    if(!file) return respond(value);
    if(file.size>1048576||!file.size) return toast.error(localMessage('请选择非空且不超过 1 MiB 的附件'));
    const reader=new FileReader();
    reader.onerror=()=>toast.error(localMessage('读取附件失败'));
    reader.onload=()=>void submit({action:'respond',id:a.id,value:value.trim()||'附件成果',
      file:{filename:file.name,payload:String(reader.result).split(',')[1]}},'小组成果已提交');
    reader.readAsDataURL(file);
  }
  const [amount,setAmount]=useState('1');
  const [answers,setAnswers]=useState<string[][]>([]);
  const answerText=a.options.map((_,i)=>(answers[i]??[]).join(',')).join(';');
  const live=a.end>now;
  const answered=a.members.filter(m=>m.response!==null);
  const mine=a.members[0];
  const Icon=icons[a.kind];
  const respond=(text:string)=>submit({action:'respond',id:a.id,value:text},'参与成功');
  const sorted=[...a.members].sort((l,r)=>Number(!!r.response)-Number(!!l.response));
  const teams=a.kind==='group'?teamResults(a.members):[];
  const canChoose=!teacher && live && mine?.response===null;
  const award=(m:Participant)=>m.revoked?<span className="text-xs text-muted-foreground"><UiLabel>已撤回</UiLabel></span>:m.response!==null && <Button size="sm" variant="outline" disabled={busy}
    aria-label={uiText(m.name+(m.points?'撤回奖励':'奖励积分'))} onClick={()=>{
      if (m.points) {
        if (confirm(localMessage('确认撤回 '+m.name+' 的 '+m.points+' 积分？撤回后不能再次发放。')))
          void submit({action:'revoke',id:a.id,studentId:m.studentId},'已撤回积分');
      } else void submit({action:'award',id:a.id,studentId:m.studentId,amount:Number(amount)},'已奖励 '+amount+' 积分');
    }}><UiLabel>{m.points?'撤回 '+m.points+' 分':'+'+amount+' 积分'}</UiLabel></Button>;
  return <article className="space-y-4 rounded-xl border bg-card p-4">
    <header className="flex flex-wrap items-center gap-2 text-sm">
      <Icon size={17} className="text-primary"/><b><UiLabel>{labels[a.kind]}</UiLabel></b>
      <span className="text-muted-foreground">{teacher?stamp(a.started):a.courseName}</span>
      <span className={'ml-auto tabular-nums '+(live?'text-teal-600':'text-muted-foreground')}><UiLabel>{live?remaining(a.end,now):'已结束'}</UiLabel></span>
    </header>
    {a.title!==labels[a.kind] && <h3 className="break-words text-lg font-semibold">{a.title}</h3>}
    {(a.kind==='draw'||a.kind==='buzz') && answered.length>0 &&
      <div className="rounded-xl bg-primary/10 p-5 text-center text-2xl font-bold text-primary">{teacher?answered[0].name:answered[0].response}</div>}
    {teacher && answered.length>0 && <div className="flex flex-wrap items-center gap-2 text-sm"><UiLabel>课堂奖励</UiLabel>
      <Select value={amount} onValueChange={setAmount}>
        <SelectTrigger className="w-28" aria-label={uiText("奖励分值")}><SelectValue/></SelectTrigger>
        <SelectContent>{Array.from({length:10},(_,i)=><SelectItem key={i} value={String(i+1)}>{i+1} <UiLabel>积分</UiLabel></SelectItem>)}</SelectContent>
      </Select>
    </div>}
    {a.kind==='survey'?a.options.map((line,i)=>{
      const question=parseQuestion(line);
      const chosen=mine?.response?.split(';')[i]?.split(',')??answers[i]??[];
      return <fieldset key={i} className="space-y-2 rounded-xl border p-3">
        <legend className="px-1 font-medium">{i+1}. {question.title} · <UiLabel>{question.multiple?'多选':'单选'}</UiLabel></legend>
        {question.choices.map((label,j)=>{
          const key=String(j);
          const count=answered.filter(m=>m.response?.split(';')[i]?.split(',').includes(key)).length;
          return <label key={key} className="flex items-center gap-2 text-sm">
            {!teacher && <input type={question.multiple?'checkbox':'radio'} name={a.id+'-'+i} disabled={!canChoose||busy}
              checked={chosen.includes(key)} onChange={()=>{
                const next=answers.slice();
                next[i]=!question.multiple?[key]:chosen.includes(key)?chosen.filter(v=>v!==key):[...chosen,key];
                setAnswers(next);
              }}/>}
            <UiLabel>{label}</UiLabel>{teacher&&<span className="ml-auto">{count} <UiLabel>人</UiLabel></span>}
          </label>;
        })}
      </fieldset>;
    }):a.options.map((option,index)=>{
      const count=answered.filter(m=>m.response===String(index)).length;
      const chosen=!teacher && (mine?.response ?? value)===String(index);
      return <button key={index} aria-pressed={chosen} disabled={!canChoose||busy}
        onClick={()=>setValue(String(index))}
        className={'relative flex w-full items-center justify-between gap-2 overflow-hidden rounded-lg border p-3 text-left text-sm '+(chosen?'border-violet-500 bg-primary/5':'enabled:hover:border-primary/25')}>
        {teacher && <span className="absolute inset-y-0 left-0 bg-primary/10" style={{width:100*count/Math.max(1,answered.length)+'%'}}/>}
        <span className="relative break-all">{String.fromCharCode(65+index)}. {option}<UiLabel>{chosen?' · 已选':''}</UiLabel><UiLabel>{a.answer===index?' · 正确答案':''}</UiLabel></span>
        {teacher && <b className="relative shrink-0">{count} <UiLabel>人</UiLabel></b>}
      </button>;
    })}
    {canChoose && a.options.length>0 && <div className="flex justify-end">
      <Button disabled={busy||(a.kind==='survey'?!validResponses(a.options,answerText):value==='')} onClick={()=>void respond(a.kind==='survey'?answerText:value)}>
        <UiLabel>{busy?'提交中…':a.kind==='survey'?'提交问卷':a.kind==='quiz'?'提交答案':'确认投票'}</UiLabel>
      </Button>
    </div>}
    {teacher ? <>
      <div className="flex flex-wrap items-center gap-2">
        <b className="mr-auto text-sm"> {teams.length ? '已交 '+teams.filter(t=>t.response!==null).length+' / '+teams.length+' 组'
          : '参与 '+answered.length+' / '+a.members.length}</b>
        {live && <Button variant="outline" size="sm" disabled={busy} onClick={()=>{if(window.confirm(localMessage('结束后将停止接收提交，确认结束？'))) void submit({action:'end',id:a.id},'活动已结束');}}><UiLabel>结束互动</UiLabel></Button>}
        {!live && a.kind==='quiz' && <Button size="sm" disabled={busy||a.published} onClick={()=>void submit({action:'publish',id:a.id},'已公布答案')}><UiLabel>{a.published?'已公布':'公布答案'}</UiLabel></Button>}
      </div>
      <div className="max-h-72 divide-y overflow-auto">
        {teams.length ? teams.map(group=><details key={group.team} className="py-3">
          <summary className="cursor-pointer text-sm font-medium">
            <UiLabel>第</UiLabel> {group.team} <UiLabel>组 ·</UiLabel> {group.students.length} <UiLabel>人</UiLabel>
            <span className={'float-right '+(group.response?'text-teal-600':'text-muted-foreground')}><UiLabel>{group.response?'已提交':'待提交'}</UiLabel></span>
          </summary>
          {group.response && <p className="my-2 whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm">{group.response}</p>}
          {attachment(group.team)}
          {group.students.map(m=><div className="flex items-center justify-between gap-2 py-1 text-sm" key={m.studentId}>
            <span className="break-all">{m.name}</span>{award(m)}
          </div>)}
        </details>) : sorted.map(m=><div className="flex items-center gap-3 py-2 text-sm" key={m.studentId}>
          <span className="min-w-0 break-all font-medium">{m.name}</span>
          <span className="mr-auto text-muted-foreground"><UiLabel>{m.response===null?'—':a.kind==='survey'?'问卷已交':a.kind==='poll'?'已投票':a.kind==='quiz'?String.fromCharCode(65+Number(m.response)):m.response}</UiLabel></span>
          {award(m)}
        </div>)}
      </div>
    </> : <>
      {a.kind==='group' && <p className="text-sm text-muted-foreground"><UiLabel>第</UiLabel> {mine?.team} <UiLabel>组 ·</UiLabel> {a.members.map(m=>m.name).join('、')}</p>}
      {a.kind==='group' && (mine?.response ? <p className="whitespace-pre-wrap break-words">{mine.response}{attachment(mine.team)}</p> : live &&
        <><Textarea placeholder={uiText("每组提交一份成果")} value={value} onChange={e=>setValue(e.target.value)} maxLength={800}/>
          <Input type="file" aria-label={uiText("小组附件，最大 1 MiB")} accept=".pdf,.png,.jpg,.jpeg,.txt" onChange={e=>setFile(e.target.files?.[0])}/>
          <Button disabled={busy||(!value.trim()&&!file)} onClick={()=>void submitTeam()}><UiLabel>提交本组成果</UiLabel></Button></>)}
      {live && a.kind==='buzz' && <Button className="w-full" disabled={busy} onClick={()=>void respond('buzz')}><UiLabel>立即抢答</UiLabel></Button>}
      <p className="text-sm text-muted-foreground"><UiLabel>{mine?.response!=null?'已参与':live?'等待参与':a.kind==='draw'?'本次未选中':'未参与'}</UiLabel>
        <UiLabel>{a.kind==='quiz' && mine?.response!=null && (a.published?(a.answer===Number(mine.response)?' · 回答正确':' · 回答错误'):' · 待公布')}</UiLabel>
        <UiLabel>{mine?.points?' · 获得 '+mine.points+' 积分':''}</UiLabel></p>
    </>}
  </article>;
}
