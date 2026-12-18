export type QuestionType = 'single_choice' | 'multiple_choice' | 'judgment' | 'fill_blank' | 'short_answer' | 'code';
export interface BankItem {
  knowledge_point_id: number;
  question_type: QuestionType;
  content: string;
  options: string[] | null;
  answer: string;
  analysis: string;
  difficulty: 'easy' | 'medium' | 'hard';
}
export type Item = BankItem & { id: number; course_id: number };
