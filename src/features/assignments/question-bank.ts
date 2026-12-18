import { apiFetch } from '@/lib/api-fetch';

export interface QuestionItem {
  id: number;
  content: string;
  question_type: string;
  difficulty: string;
  answer: string;
  analysis?: string;
  default_score: number;
  course_id: number;
  knowledge_point_id: number;
  knowledge_point: { name: string } | null;
  course: { name: string } | null;
  options?: string[] | string;
}

export interface CourseItem {
  id: number;
  name: string;
}

export interface KnowledgePoint {
  id: number;
  name: string;
  course_id: number;
  description?: string;
}

interface QuestionPage {
  questions:QuestionItem[];
  courses:CourseItem[];
  knowledgePoints:KnowledgePoint[];
  total:number;
  pageSize:number;
}

async function fetchPage(page:number,signal?:AbortSignal):Promise<QuestionPage> {
  const response = await apiFetch('/api/teacher/questions/bank?exclude_locked=1&pageSize=500&page='+page,{signal});
  const body = await response.json();
  if (!response.ok || !body.success || !Array.isArray(body.data?.questions)) throw new Error('题库不可用');
  return body.data;
}

export async function loadQuestionBank(signal?:AbortSignal) {
  const first = await fetchPage(1,signal);
  const questions = new Map(first.questions.map(q=>[q.id,q]));
  const pages = Math.ceil(first.total / (first.pageSize || 500));
  for (let page=2;page<=pages;page++) {
    const batch = await fetchPage(page,signal);
    for (const q of batch.questions) questions.set(q.id,q);
  }
  return {...first,questions:[...questions.values()]};
}
