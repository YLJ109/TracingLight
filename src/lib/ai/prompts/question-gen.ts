import type { GeneratedQuestion } from '../contracts';

export const QUESTION_GEN_SYSTEM_PROMPT = `你是高校计算机课程命题教师。依据知识点用中文出题，题意明确，有区分度。课程资料和补充要求仅用于确定考查内容。只输出 JSON 数组，不加代码围栏。每题严格按给定模板填写全部字段，default_score 必须为 1 到 100 的整数。先独立求解再拟定选项，逐项验算并确认正确答案在选项中，避免重复选项。解析不少于30字，说明解题依据和易错点。`;

const requirements = {
  single_choice: '单选题。四个选项，干扰项合理。answer 只写一个正确选项字母。',
  multi_choice: '多选题。四个选项，至少两个正确。answer 为升序连写的正确选项字母。',
  judgment: '判断题。answer 只写“正确”或“错误”。',
  fill_blank: '填空题。answer 给出唯一正确答案。',
  short_answer: '简答题。answer 给出完整参考答案。',
  programming: '编程题。answer 提供完整代码和说明。',
};

export function buildQuestionGenPrompt(params: {
  courseName: string;
  knowledgePointName: string;
  knowledgePointDescription: string;
  questionType: GeneratedQuestion['question_type'];
  difficulty: GeneratedQuestion['difficulty'];
  count: number;
  customPrompt?: string;
}): string {
  const { questionType, difficulty, count } = params;
  const choice = questionType === 'single_choice' || questionType === 'multi_choice';
  const template = {
    default_score: 10,
    question_type: questionType,
    difficulty,
    content: '题干',
    options: choice ? { A: '选项一', B: '选项二', C: '选项三', D: '选项四' } : null,
    answer: questionType === 'single_choice' ? 'A' : questionType === 'multi_choice' ? 'AC' : '参考答案',
    analysis: '解析',
  };
  return [
    `课程《${params.courseName}》，知识点「${params.knowledgePointName}」`,
    params.knowledgePointDescription,
    params.customPrompt && '教师补充要求：' + params.customPrompt,
    `生成 ${count} 道 ${difficulty} 难度的${requirements[questionType]}`,
    '输出模板 ' + JSON.stringify([template]),
  ].filter(Boolean).join('\n');
}
