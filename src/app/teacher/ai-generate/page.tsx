'use client';

import { useUiText } from '@/i18n/locale';
import { useEffect,useState } from 'react';
import { CourseContext } from '@/components/course-context';
import { AsyncState } from '@/components/ui/async-state';
import { apiFetch } from '@/lib/api-fetch';
import { GenerationForm } from '@/features/questions/generation-form';
import { QuestionPreview } from '@/features/questions/question-preview';
import type { Catalog } from '@/features/questions/questions';
import { useGeneration } from '@/features/questions/use-generation';

export default function AIGeneratePage() {
  return <CourseContext view={GenerationWorkspace}/>;
}

function GenerationWorkspace({initialCourse}:{initialCourse:string}) {
  const uiText=useUiText();
  const [catalog,setCatalog]=useState<Catalog>();
  const [failure,setFailure]=useState(false);
  const [retry,setRetry]=useState(0);
  const generation=useGeneration();
  const {config,setConfig}=generation;
  const [creating,setCreating]=useState(false);

  useEffect(()=>{
    const controller=new AbortController();
    setFailure(false);
    apiFetch('/api/teacher/questions/bank?pageSize=1',{signal:controller.signal})
      .then(async r=>{
        const response=await r.json();
        if(!r.ok||!response.success)throw new Error();
        if(controller.signal.aborted)return;
        const data:Catalog=response.data;
        const course=data.courses.some(c=>String(c.id)===initialCourse)?initialCourse:
          data.courses.length===1?String(data.courses[0].id):'';
        setConfig(prev=>({...prev,course}));
        setCatalog(data);
      })
      .catch(()=>{if(!controller.signal.aborted)setFailure(true);});
    return ()=>controller.abort();
  },[initialCourse,retry,setConfig]);

  if(failure)return <AsyncState state="error" error={uiText("出题配置加载失败")} onRetry={()=>setRetry(n=>n+1)}/>;
  if(!catalog)return <AsyncState state="loading" label={uiText("正在加载课程与知识点…")}/>;
  if(!catalog.courses.length)return <AsyncState state="empty" emptyTitle="暂无授课课程，请联系管理员分配课程"/>;
  const points=catalog.knowledgePoints.filter(k=>String(k.course_id)===config.course);
  return <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[21rem_minmax(0,1fr)] xl:grid-cols-[23rem_minmax(0,1fr)]">
    <GenerationForm {...{generation,creating,setCreating}} courses={catalog.courses} knowledgePoints={points}
      onCreate={topic=>setCatalog({...catalog,knowledgePoints:[...catalog.knowledgePoints,topic]})}/>
    <QuestionPreview {...{generation,creating}} courses={catalog.courses} knowledgePoints={points}/>
  </div>;
}
