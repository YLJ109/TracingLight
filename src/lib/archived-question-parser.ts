export type ArchivedQuestion = {
  number: number;
  type: 'single_choice' | 'multi_choice' | 'judgment' | 'fill_blank' | 'short_answer';
  prompt: string;
  options: Array<{ key: string; text: string }>;
  response: string;
  reference: string;
  comment?: string;
  score: number | null;
};

const questionStart = /^(\d{1,3})\s*[.．、]\s*(?!\d)(\S.*)$/;
const optionStart = /^([A-H])\s*[.．、:：]\s*(.+)$/i;
const fieldStart = /^(学生答案|正确答案|参考答案|教师批语|教师评语|题目得分)\s*[：:]\s*/;

// Word exports can put several fields in one paragraph, notably “× 正确答案：√”.
function* exportLines(paragraphs: string[]) {
  for (const paragraph of paragraphs) {
    for (const line of paragraph.split(/\r?\n/)) {
      const trimmed = line.trim();
      yield* trimmed.split(/(?=(?:学生答案|正确答案|参考答案|教师批语|教师评语|题目得分)\s*[：:])/).map(part=>part.trim());
    }
  }
}

export function parseArchivedQuestions(paragraphs: string[]): ArchivedQuestion[] {
  const questions: ArchivedQuestion[] = [];
  let item: ArchivedQuestion | undefined;
  let section: 'prompt' | 'option' | 'response' | 'reference' | 'comment' | 'score' = 'prompt';
  let scored = false;
  const add = () => {
    if (!item || !scored) return;
    const selection = (item.reference || item.response).toUpperCase().replace(/[\s,，、;；]/g, '');
    if (item.options.length) item.type = /^[A-H]{2,}$/.test(selection) || /多选/.test(item.prompt) ? 'multi_choice' : 'single_choice';
    else if (/^第[一二三四五六七八九十百\d]+空\s*[：:]/.test(item.reference || item.response)) item.type = 'fill_blank';
    else if (/^(?:正确|错误|对|错|√|×|✓|✗|true|false)$/i.test(selection)) item.type = 'judgment';
    else if (/填空|[_＿]{2,}|[（(]\s*[）)]/.test(item.prompt)) item.type = 'fill_blank';
    questions.push(item);
  };

  for (const line of exportLines(paragraphs)) {
    if (!line) continue;
    const start = questionStart.exec(line);
    if (start && Number(start[1]) === (item?.number ?? 0) + 1 && (!item || scored)) {
      add();
      item = { number: Number(start[1]), type: 'short_answer', prompt: start[2], options: [], response: '', reference: '', score: null };
      section = 'prompt';
      scored = false;
      continue;
    }
    if (!item) continue;
    const field = fieldStart.exec(line);
    if (field) {
      const value = line.slice(field[0].length);
      if (line.startsWith('题目得分')) {
        const score = /^(\d+(?:\.\d+)?)\s*(?:分)?$/.exec(value);
        item.score = score ? Number(score[1]) : null;
        scored = true;
        section = 'score';
      } else {
        section = field[1]==='学生答案' ? 'response' : field[1].startsWith('教师') ? 'comment' : 'reference';
        item[section] = value;
      }
      continue;
    }
    const option = section === 'prompt' || section === 'option' ? optionStart.exec(line) : null;
    if (option) {
      item.options.push({ key: option[1].toUpperCase(), text: option[2] });
      section = 'option';
    } else if (section === 'option') {
      item.options[item.options.length - 1].text += '\n' + line;
    } else if (section !== 'score') {
      item[section] = item[section] ? item[section] + '\n' + line : line;
    }
  }
  add();
  return questions;
}
