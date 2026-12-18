import { isObjectiveType } from '@/lib/question-order';
import { htmlToPlainText } from '@/lib/rich-text';

export interface QOpt { key: string; text: string; }
export interface QuestionItem { id: number; question_type: string; difficulty: string; content: string; options: QOpt[] | null; knowledge_point_id: number; full_score: number; }
export interface PaperItem { id: number; question_type: string; order: number; optionLayout?: string[]; }
export interface ProctorConfig {
  fullscreen_locked?:boolean;
  watermark?:boolean;
  max_switch?: number;
  max_fullscreen_exits?: number | null;
  capture_enabled?: boolean;
  heartbeat_seconds?: number;
  disable_devtools?: boolean;
  disable_copy?: boolean;
  disable_paste?: boolean;
  disable_zoom?: boolean;
}
export interface TakeData {
  paper_version: string;
  draft_key?: string;
  revision: number;
  exam: { id: number; title: string; description?: string; course_name: string; deadline: string; has_subjective: boolean; grades_published: boolean; duration: number; total_score?: number };
  student: { id: number; real_name: string; username: string; avatar_url?: string };
  attempt: { id: number; deadline: string; face_verified: boolean; face_strategy: string };
  proctor_config: ProctorConfig;
  paper: PaperItem[];
  questions: QuestionItem[];
  answers: Array<{ question_id: number; student_answer: string | null; marked: boolean | null; revise_count: number | null }>;
}

export type RestoredAnswer = { question_id: number; student_answer: string | null; marked: boolean | null };

export const isSubjective=(type:string)=>!isObjectiveType(type);
export const isMultiQ = (t: string) => t === 'multi_choice' || t === 'multiple_choice';
export const isProgramming = (t: string) => t === 'programming' || t === 'code';

export type FsCover = 'greet' | 'locked' | null;

export function hasAnswer(type:string,answer=''){
  if(type==='short_answer'||type==='essay')return !!htmlToPlainText(answer).trim()||/<img\b/i.test(answer);
  return !!answer.trim();
}
