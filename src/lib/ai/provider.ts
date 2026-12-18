export const DEEPSEEK_MODEL = 'deepseek-flash';
export const DEEPSEEK_URL = 'https://api.deepseek.com';

export function usesDeepSeek() {
  return process.env.AI_PROVIDER === 'deepseek';
}

export function assistantSettings(defaultPrompt: string, stream: boolean) {
  if (usesDeepSeek()) {
    return {
      history: 6,
      maxTokens: 512,
      prompt: '你是溯光高校学习助手。用中文先给结论，简要解释关键步骤，默认在200字内答完。依据资料作答，不确定时说明。用 Markdown，公式用 LaTeX，代码块标注语言，不输出 HTML。',
    };
  }
  return {
    history: !stream && process.env.AI_EXECUTION_MODE === 'worker' ? 18 : 30,
    maxTokens: 1024,
    prompt: defaultPrompt,
  };
}
