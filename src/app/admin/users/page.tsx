'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { AssistantCourses } from '@/features/admin/assistant-courses';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { useState } from 'react';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { AsyncState } from '@/components/ui/async-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageFrame, Toolbar, SearchField, ChoiceField, Pager } from '@/components/ui/workspace';

interface UserRow {
  courses?:number[];
  id: number;
  username: string;
  real_name: string;
  role: string;
  student_level: string | null;
  class_id: number | null;
  is_active: boolean | number;
}

const roles = [
  { value: 'student', label: '学生' },
  { value: 'teacher', label: '教师' },
  { value: 'assistant', label: '助教' },
  { value: 'admin', label: '管理员' },
];
const pageSize = 15;

export default function AdminUsers() {
  const uiText=useUiText();
  const {data, error, refresh, busy, submit} = useWorkspaceData<{data: UserRow[];courses:{id:number;name:string;semester:string|null}[]}>('/api/admin/users');
  const classes = useWorkspaceData<{data:{organization:{classes:{id:number;name:string}[]}}}>('/api/admin/overview?view=organization');
  const choices = [{value:'none',label:'未分班'},...(classes.data?.data.organization.classes??[]).map(c=>({value:String(c.id),label:c.name+' · '+c.id}))];
  const [batchRole,setBatchRole]=useState('student');
  const [assistant,setAssistant]=useState<UserRow>();
  const [editing,setEditing] = useState<number>();
  const [enabled,setEnabled] = useState('all');
  const [group,setGroup] = useState('all');
  const [batch,setBatch]=useState(false);
  const [batchClass,setBatchClass]=useState('none');
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('all');
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<UserRow | 'create' | null>(null);
  const [newRole, setNewRole] = useState('student');
  const users = (data?.data ?? []).filter(u =>
    (enabled==='all'||Boolean(u.is_active)===(enabled==='on')) &&
    (group==='all'||(u.role==='student'&&String(u.class_id??'none')===group)) &&
    (role === 'all' || u.role === role) &&
    [u.real_name, u.username].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const current = Math.min(page, Math.ceil(users.length / pageSize) || 1);

  return <PageFrame className="overflow-hidden rounded-xl border bg-card space-y-0">
    <Toolbar className="rounded-none border-0 border-b max-md:grid max-md:grid-cols-2 max-md:[&_button]:min-h-11 max-md:[&_input]:h-11">
      <SearchField className="max-md:col-span-2 max-md:w-full" placeholder={uiText("搜索姓名或账号")} value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} />
      <ChoiceField label={uiText("角色")} className="w-32 max-md:w-full max-md:min-w-0" options={[{value:'all',label:'全部角色'},...roles]} value={role}
        onChange={v => { setRole(v); setPage(1); }} />
      <ChoiceField label={uiText("班级")} className="w-40 max-md:w-full max-md:min-w-0" options={[{value:'all',label:'全部班级'},...choices]} value={group}
        disabled={!classes.data} onChange={v=>{setGroup(v);setPage(1);}}/>
      <ChoiceField label={uiText("账号状态")} className="w-32 max-md:w-full max-md:min-w-0" options={[{value:'all',label:'全部状态'},{value:'on',label:'正常'},{value:'off',label:'已禁用'}]}
        value={enabled} onChange={v=>{setEnabled(v);setPage(1);}}/>
      <Button variant="ghost" onClick={()=>{setQuery('');setRole('all');setGroup('all');setEnabled('all');setPage(1);}}><UiLabel>重置</UiLabel></Button>
      <Button className="md:ml-auto" variant="outline" disabled={busy||!classes.data} onClick={()=>{setBatchRole('student');setBatch(true);}}><UiLabel>批量导入</UiLabel></Button>
      <Button disabled={busy} onClick={() => { setTarget('create'); setNewRole('student'); }}><UiLabel>新增用户</UiLabel></Button>
    </Toolbar>
    {classes.error && <AsyncState state="error" error={uiText(classes.error)} onRetry={classes.refresh}/>}
    {error ? <AsyncState state="error" error={uiText(error)} onRetry={refresh} /> :
      !data ? <AsyncState state="loading" /> : !users.length ? <AsyncState state="empty" emptyTitle="暂无匹配用户" /> :
      <div className="md:[&_[data-slot=table-container]]:max-h-[max(12rem,calc(2.5rem+round(down,100dvh_-_16.5rem,3rem)))]">
        <Table stackOnMobile className="md:min-w-[790px] md:[&_td]:h-12 md:[&_td]:py-1 max-md:[&_td]:min-w-0 max-md:[&_td]:[overflow-wrap:anywhere] max-md:[&_button]:min-h-11">
          <TableHeader><TableRow><TableHead><UiLabel>姓名</UiLabel></TableHead><TableHead><UiLabel>账号</UiLabel></TableHead><TableHead><UiLabel>角色</UiLabel></TableHead><TableHead><UiLabel>班级</UiLabel></TableHead><TableHead><UiLabel>状态</UiLabel></TableHead><TableHead className="text-right"><UiLabel>操作</UiLabel></TableHead></TableRow></TableHeader>
          <TableBody>{users.slice((current-1)*pageSize,current*pageSize).map(u => <TableRow key={u.id} className="max-md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] max-md:items-center">
            <TableCell className="font-medium">{u.real_name}</TableCell>
            <TableCell className="text-muted-foreground max-md:col-start-1 max-md:row-start-2">{u.username}</TableCell>
            <TableCell className="max-md:col-start-2 max-md:row-start-1">{editing===u.id?<ChoiceField className="w-28 max-md:w-full max-md:gap-1 max-md:px-1" label={uiText(u.username+' 的角色')} value={u.role} options={roles} disabled={busy || u.username === 'admin'}
              onChange={value => {
                if (confirm(localMessage('确认将 '+u.username+' 的角色改为'+roles.find(r => r.value === value)?.label+'？原班级和助教课程授权将被清除。')))
                  void submit({action:'change_role',user_id:u.id,role:value},'角色已更新');
              }} />:uiText(roles.find(r=>r.value===u.role)?.label??u.role)}</TableCell>
            <TableCell className={editing===u.id?'max-md:col-span-2 max-md:col-start-2 max-md:row-start-2':'max-md:col-start-2 max-md:row-start-2'}>{u.role==='student'?editing===u.id?<ChoiceField className="max-md:w-full" label={uiText(u.username+' 班级')} options={choices} value={String(u.class_id??'none')}
              disabled={busy||!classes.data} onChange={value=>{
                if(confirm(localMessage('确认调整 '+u.real_name+' 的班级？课程权限会改变，该学生需重新登录。')))
                  void submit({action:'assign_class',user_id:u.id,previous:u.class_id,class_id:value==='none'?null:Number(value)},'班级已更新');
              }}/>:<button className="min-h-8 text-left hover:text-primary hover:underline" aria-label={uiText('调整班级 '+u.real_name)} onClick={()=>setEditing(u.id)}>{u.class_id?classes.data?.data.organization.classes.find(c=>c.id===u.class_id)?.name??'班级 '+u.class_id:'未分班'}</button>: '—'}</TableCell>
            <TableCell className="max-md:col-start-3 max-md:row-start-1 max-md:text-right"><span className={u.is_active ? 'text-success' : 'text-muted-foreground'}><span className="mr-2 inline-block size-1.5 rounded-full bg-current"/><UiLabel>{u.is_active ? '正常' : '已禁用'}</UiLabel></span></TableCell>
            <TableCell className={editing===u.id?'text-right md:space-x-2 max-md:col-span-full max-md:flex max-md:flex-wrap max-md:justify-end max-md:gap-2':'text-right max-md:col-start-3 max-md:row-start-2'}>
              <Button size="sm" variant="ghost" className="text-primary" aria-expanded={editing===u.id}
                disabled={busy} onClick={()=>setEditing(editing===u.id?undefined:u.id)}><UiLabel>{editing===u.id?'完成':'管理'}</UiLabel></Button>
              {editing===u.id&&<>
              {u.role==='assistant' && <Button variant="outline" size="sm" disabled={busy} onClick={()=>setAssistant(u)}><UiLabel>课程授权</UiLabel></Button>}
              <Button variant="outline" size="sm" disabled={busy} onClick={() => setTarget(u)}><UiLabel>重置密码</UiLabel></Button>
              <Button variant="outline" size="sm" disabled={busy || u.username === 'admin'} onClick={() => {
                if (!u.is_active || confirm(localMessage('确认禁用 '+u.username+'？')))
                  void submit({action:u.is_active ? 'disable' : 'enable',user_id:u.id},'账号状态已更新');
              }}><UiLabel>{u.is_active ? '禁用' : '启用'}</UiLabel></Button></>}
            </TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </div>}
    {data && !error && <div className="border-t px-2 py-2 md:px-4 max-md:[&_nav]:flex-wrap"><Pager page={current} total={users.length} size={pageSize} onChange={setPage} /></div>}
    {assistant && <AssistantCourses name={assistant.real_name} courses={data?.courses??[]} assigned={assistant.courses??[]}
      busy={busy} close={()=>setAssistant(undefined)} save={courses=>void submit({action:'assistant_courses',
        user_id:assistant.id,courses,previous:assistant.courses??[]},'课程授权已更新',()=>setAssistant(undefined))}/>}
    <Dialog open={batch} onOpenChange={open=>{if(!busy)setBatch(open);}}>
      <DialogContent>
        <DialogHeader><DialogTitle className="flex items-center gap-2"><FeatureIcon name="upload" className="size-6"/><UiLabel>批量导入账号</UiLabel></DialogTitle></DialogHeader>
        <form className="space-y-3" onSubmit={event=>{
          event.preventDefault();
          const rows=String(new FormData(event.currentTarget).get('students')).trim().split(/\r?\n/).map(line=>{
            const columns=line.split('\t');
            return columns.length===3?{username:columns[0],real_name:columns[1],password:columns[2]}:null;
          });
          if(batchRole==='admin' && !confirm(localMessage('将为 '+rows.length+' 个账号授予管理员权限，确认导入？'))) return;
          void submit({action:'import',role:batchRole,confirm_admin:batchRole==='admin',
            class_id:batchRole!=='student'||batchClass==='none'?null:Number(batchClass),rows},
            '已导入 '+rows.length+' 个账号',()=>{setBatch(false);setBatchClass('none');});
        }}>
          <ChoiceField label={uiText("导入角色")} options={roles} value={batchRole} onChange={setBatchRole}/>
          {batchRole==='student' && <ChoiceField label={uiText("导入班级")} value={batchClass} onChange={setBatchClass} options={choices}/>}
          {batchRole==='assistant' && <p className="text-sm text-muted-foreground"><UiLabel>导入后请在账号的管理菜单分配课程。</UiLabel></p>}
          <p className="text-sm text-muted-foreground"><UiLabel>从表格粘贴账号、姓名、初始密码三列，不含表头。每批最多 50 行，密码至少 8 位且不超过 72 字节。</UiLabel></p>
          <textarea className="w-full rounded-lg border p-3 text-sm" required rows={7} name="students"
            autoComplete="off" spellCheck={false} aria-label={uiText("账号名单")}/>
          <Button disabled={busy} type="submit"><UiLabel>{busy?'导入中…':'确认导入'}</UiLabel></Button>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={!!target} onOpenChange={open => { if (!open && !busy) setTarget(null); }}>
      {target && <DialogContent>
        <DialogHeader><DialogTitle className="flex items-center gap-2 break-all pr-6">
          <FeatureIcon name={target==='create'?'people':'lock'} className="size-6"/>
          <UiLabel>{target === 'create' ? '新增用户' : '重置密码 · '+target.username}</UiLabel>
        </DialogTitle></DialogHeader>
        <form className="space-y-3" onSubmit={e => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const password = String(form.get('password'));
          const body = target === 'create' ? {action:'create',role:newRole,username:String(form.get('username')).trim(),
            real_name:String(form.get('real_name')).trim(),password} : {action:'reset_password',user_id:target.id,password};
          void submit(body, target === 'create' ? '已创建用户' : '已重置密码', () => setTarget(null));
        }}>
          {target === 'create' && <>
            <Input required pattern=".*\S.*" placeholder={uiText("账号")} aria-label={uiText("账号")} name="username" />
            <Input required pattern=".*\S.*" placeholder={uiText("姓名")} aria-label={uiText("姓名")} name="real_name" />
            <ChoiceField label={uiText("新用户角色")} value={newRole} options={roles} onChange={setNewRole} />
          </>}
          <Input type="password" required minLength={6} autoComplete="new-password" placeholder={uiText("新密码，至少 6 位")} aria-label={uiText("新密码")} name="password" />
          <Button type="submit" disabled={busy}><UiLabel>{busy ? '保存中…' : '保存'}</UiLabel></Button>
        </form>
      </DialogContent>}
    </Dialog>
  </PageFrame>;
}
