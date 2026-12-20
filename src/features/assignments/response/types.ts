export interface QuestionDetail {
  id: number;
  content: string;
  question_type: string;
  difficulty: string;
  answer: string | null;
  default_score: number;
  analysis: string | null;
  options: unknown;
  min_chars?: number | null;
  max_chars?: number | null;
  min_select?: number | null;
  max_select?: number | null;
  knowledge_point: { name: string } | null;
}

export interface AnswerDetail {
  question_id: number;
  student_answer: string;
  is_submitted: boolean;
  grading: {
    total_score: number;
    full_score: number;
    status: string;
    dimension_scores: { knowledge_accuracy: number; logic_completeness: number; expression_clarity: number; expansion: number } | null;
    ai_score?: number | null;
    teacher_comment?: string | null;
    annotations: Array<{ content: string; type: string; comment: string; point_deduction: number }>;
  } | null;
}

export interface AssignmentDetail {
  archive?: ArchivedWork | null;
  question_scores?: Record<number,number> | null;
  student_id: number;
  id: number;
  title: string;
  description: string;
  total_score: number;
  start_time: string;
  end_time: string;
  status: string;
  course: { name: string } | null;
  questions: QuestionDetail[];
  answers: AnswerDetail[];
  my_score: number | null;
  grades_published: boolean;
  is_submitted: boolean;
  returned?: boolean;
  allow_resubmit?: boolean;
  return_comment?: string | null;
  monitor_config?: Record<string, unknown> | null;
}
/** 我收到的互评（按题目分组用） */
export interface ReceivedPeerReview {
  id: number;
  question_id: number;
  question: { content: string; question_type: string } | null;
  reviewer_name: string;
  total_score: number | null;
  dimension_scores: Record<string, number> | null;
  comment: string | null;
  created_at: string | null;
}

export type Grading = NonNullable<AnswerDetail['grading']>;
import type { ArchivedWork } from '@/features/assignments/archived-work';
