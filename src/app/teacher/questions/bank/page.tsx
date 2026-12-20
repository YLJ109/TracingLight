'use client';

import { ConfirmAction } from '@/features/admin/confirm-action';
import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { CheckSquare, Lock, LockOpen, Plus, SlidersHorizontal, Sparkles } from 'lucide-react';
import { apiFetch } from '@/lib/api-fetch';
import { CourseContext } from '@/components/course-context';
import { Button } from '@/components/ui/button';
import { PageFrame, SearchField, ChoiceField, Toolbar, Pager } from '@/components/ui/workspace';
import { AsyncState } from '@/components/ui/async-state';
import { useQuestionBank } from '@/features/questions/use-question-bank';
import { choices, difficulties, questionTypes, type Question } from '@/features/questions/questions';
import { QuestionEditor } from '@/features/questions/question-editor';
import { QuestionImport } from '@/features/questions/question-import';
import { QuestionRows } from '@/features/questions/question-rows';

const pageSize=15;
const defaults={course_id:'all',knowledge_point_id:'all',question_type:'all',difficulty:'all',usage:'all'};
const all=(label:string)=>({label,value:'all'});

export default function QuestionBankPage() {
  return <CourseContext view={CourseView}/>;
}

function CourseView({initialCourse}:{initialCourse:string}) {
  const uiText=useUiText();
  const [page,setPage]=useState(1);
  const [query,setQuery]=useState('');
  const [filters,setFilters]=useState({...defaults,course_id:initialCourse||'all'});
  const [more,setMore]=useState(false);
  const [selected,setSelected]=useState(new Set<number>());
  const [busy,setBusy]=useState(false);
  const [editor,setEditor]=useState<{question:Question|null}|null>(null);
  const {questions,total,courses,pointsFor,loading,error,refresh}=useQuestionBank<Question>(filters,query,page,pageSize);
  const course=filters.course_id==='all'?'':filters.course_id;
  const point=filters.knowledge_point_id==='all'?'':filters.knowledge_point_id;
  const points=pointsFor(filters.course_id);
  const extraCount=Number(filters.difficulty!=='all')+Number(filters.usage!=='all');
  const selectedAll=questions.length>0&&questions.every(q=>selected.has(q.id));
  useEffect(()=>{
    const last=Math.ceil(total/pageSize)||1;
    if(!loading&&!error&&page>last)setPage(last);
  },[page,total,loading,error]);

  function filter(patch:Partial<typeof filters>,keyword=query){
    setPage(1);
    setQuery(keyword);
    setSelected(new Set());
    setFilters(prev=>({...prev,...patch}));
  }
  function reset(){filter(defaults,'');setMore(false);}
  function select(ids:number[],checked:boolean){
    setSelected(prev=>{
      const next=new Set(prev);
      for(const id of ids)if(checked)next.add(id);else next.delete(id);
      return next;
    });
  }
  const [deleteId,setDeleteId]=useState<number>();
  async function modify(ids:number[],action:{locked:boolean}|{difficulty:string}|'delete'){
    if(busy||!ids.length)return;
    setBusy(true);
    try {
      const response=action==='delete'
        ?await apiFetch('/api/teacher/questions/bank?id='+ids[0],{method:'DELETE'})
        :await apiFetch('/api/teacher/questions/batch',{method:'PATCH',
          body:JSON.stringify({ids,op:'locked' in action?'set_locked':'set_difficulty',...action})});
      const data=await response.json();
      if(!response.ok||!data.success)return toast.error(localMessage(data.error||'操作失败，请重试'));
      if(action==='delete')setDeleteId(undefined);
      select(ids,false);
      toast.success(localMessage(action==='delete'?'题目已删除':'已更新 '+ids.length+' 道题'));
      await refresh();
    }catch{toast.error(localMessage('操作失败，请检查网络后重试'));}
    finally{setBusy(false);}
  }
  const activeCourse=course||String(points.find(k=>String(k.id)===point)?.course_id??'');
  return <PageFrame>
    {deleteId!==undefined&&<ConfirmAction title='删除题目' action='确认删除' busy={busy} destructive
      onClose={()=>setDeleteId(undefined)} onConfirm={()=>void modify([deleteId],'delete')}>
      <UiLabel>确定要从题库删除这道题目吗？</UiLabel>
    </ConfirmAction>}
    <Toolbar className="grid grid-cols-2 sm:flex">
      <SearchField className="col-span-2 w-full sm:min-w-44 sm:flex-1" maxLength={200} value={query}
        placeholder={uiText("搜索题目内容")} onChange={e=>filter({},e.target.value)}/>
      <ChoiceField label={uiText("课程")} className="w-full sm:w-36" value={filters.course_id}
        options={[all('全部课程'),...choices(courses)]} onChange={course_id=>filter({course_id,knowledge_point_id:'all'})}/>
      <ChoiceField label={uiText("知识点")} className="w-full sm:w-40" value={filters.knowledge_point_id}
        options={[all('全部知识点'),...choices(points)]} onChange={knowledge_point_id=>filter({knowledge_point_id})}/>
      <ChoiceField label={uiText("题型")} className="w-full sm:w-28" value={filters.question_type}
        options={[all('全部题型'),...questionTypes]} onChange={question_type=>filter({question_type})}/>
      <div className="flex items-center gap-1">
        <Button variant={more||extraCount?'secondary':'ghost'} aria-expanded={more} onClick={()=>setMore(!more)} className="px-2">
          <SlidersHorizontal/><UiLabel>筛选</UiLabel>{extraCount?' '+extraCount:''}
        </Button>
        <Button variant="ghost" className="px-2" onClick={reset}><UiLabel>重置</UiLabel></Button>
      </div>
      <Button variant="outline" asChild><Link href={'/teacher/ai-generate'+(activeCourse?'?course_id='+activeCourse:'')}><Sparkles/><UiLabel>AI 出题</UiLabel></Link></Button>
      <Button onClick={()=>setEditor({question:null})} disabled={!!error||loading||busy}><Plus/><UiLabel>新增题目</UiLabel></Button>
      {more&&<div className="col-span-2 grid w-full grid-cols-2 gap-2 border-t pt-3 sm:flex">
        <ChoiceField label={uiText("难度")} className="w-full sm:w-40" value={filters.difficulty}
          options={[all('全部难度'),...difficulties]} onChange={difficulty=>filter({difficulty})}/>
        <ChoiceField label={uiText("布置状态")} className="w-full sm:w-40" value={filters.usage}
          options={[all('全部布置状态'),{label:'已布置过',value:'used'},{label:'未布置过',value:'unused'}]} onChange={usage=>filter({usage})}/>
      </div>}
    </Toolbar>
    <section aria-label={uiText("题目列表")} aria-busy={loading} className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <Button size="sm" variant="outline" disabled={!questions.length||busy||!!error}
          onClick={()=>select(questions.map(q=>q.id),!selectedAll)}><CheckSquare/><UiLabel>{selectedAll?'取消本页全选':'本页全选'}</UiLabel></Button>
        {!loading&&!error&&<span className="text-sm text-muted-foreground"><UiLabel>共</UiLabel> {total} <UiLabel>题</UiLabel></span>}
        {!selected.size && !loading && !error && <QuestionImport courses={courses} knowledgePoints={pointsFor('all')}
          course={activeCourse} point={point} onImported={course_id=>{filter({...defaults,course_id},'');setMore(false);void refresh();}}/>}
        {selected.size>0&&<>
          <span className="text-sm font-medium text-primary"><UiLabel>已选</UiLabel> {selected.size} <UiLabel>题</UiLabel></span>
          <Button size="sm" variant="ghost" disabled={busy} onClick={()=>setSelected(new Set())}><UiLabel>清空选择</UiLabel></Button>
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <Button size="sm" variant="outline" disabled={busy} onClick={()=>modify([...selected],{locked:true})}><Lock/><UiLabel>批量锁定</UiLabel></Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={()=>modify([...selected],{locked:false})}><LockOpen/><UiLabel>批量解锁</UiLabel></Button>
            <ChoiceField value="" label={uiText("批量改难度")} className="w-32" disabled={busy} options={difficulties}
              onChange={difficulty=>modify([...selected],{difficulty})}/>
          </div>
        </>}
      </div>
      {error?<AsyncState state="error" error={uiText(error)} onRetry={refresh}/>:loading?<AsyncState state="loading"/>:
        !questions.length?<div className="space-y-3 p-10 text-center text-sm">
          <p><UiLabel>没有符合条件的题目</UiLabel></p><Button variant="outline" onClick={reset}><UiLabel>清除筛选</UiLabel></Button>
        </div>:<>
          <QuestionRows {...{questions,busy,selected}} toggle={id=>select([id],!selected.has(id))}
            edit={question=>setEditor({question})} lock={q=>modify([q.id],{locked:!q.locked})} remove={setDeleteId}/>
          {total>pageSize&&<div className="border-t p-3">
            <Pager page={page} size={pageSize} total={total} onChange={v=>{
              setPage(v);
              document.querySelector('.page-surface')?.scrollTo({top:0});
            }}/>
          </div>}
        </>}
    </section>
    {editor&&<QuestionEditor question={editor.question} courses={courses} knowledgePoints={pointsFor('all')}
      course={activeCourse} point={point} onClose={saved=>{setEditor(null);if(saved)void refresh();}}/>}
  </PageFrame>;
}
