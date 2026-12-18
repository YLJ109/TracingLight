import { useEffect,useState } from 'react';
import { useWorkspaceData } from '@/hooks/use-workspace-data';

interface BankPage<T> {
  questions:T[];
  total:number;
  courses:{id:number;name:string;short_name:string}[];
  knowledgePoints:{id:number;name:string;course_id:number}[];
}

interface Filters {
  course_id:string;
  knowledge_point_id:string;
  question_type:string;
  difficulty:string;
  usage:string;
}

export function useQuestionBank<T>(filters:Filters,query:string,page:number,pageSize:number) {
  const [keyword,setKeyword]=useState('');
  useEffect(()=>{
    const timer=setTimeout(()=>setKeyword(query.trim()),220);
    return ()=>clearTimeout(timer);
  },[query]);
  const params=new URLSearchParams({page:String(page),pageSize:String(pageSize)});
  for (const [key,value] of Object.entries(filters)) {
    if(value && value!=='all') params.set(key,value);
  }
  if(keyword) params.set('q',keyword);
  const {data:result,refresh,error}=useWorkspaceData<{data:BankPage<T>}>('/api/teacher/questions/bank?'+params);
  const data=result?.data;
  const loading=keyword!==query.trim() || (!data && !error);
  const points=data?.knowledgePoints??[];
  return {
    questions:loading?[]:data?.questions??[],total:data?.total??0,courses:data?.courses??[],
    pointsFor:(id:string)=>id==='all'?points:points.filter(k=>String(k.course_id)===id),
    loading,refresh,error,
  };
}
