import { getDb } from '../db';
import { question } from '../shared/schema';
import { rawBaseScore } from '../../../lib/score-allocator';
import { coreQuestions } from './questions';
import { extraQuestions as python } from './python';
import { extraQuestions as structures } from './structures';
import { extraQuestions as database } from './database';
import { extraQuestions as learning } from './learning';
import type { Item } from './types';

export function questionBank(topics: {id:number;course_id:number}[], created_at:string) {
  const db = getDb();
  const courseByTopic = new Map(topics.map(t => [t.id, t.course_id]));
  const items: Item[] = [...coreQuestions];
  for (const [idx, extra] of [python, structures, database, learning].entries()) {
    for (const item of extra) items.push({...item, id:items.length + 1, course_id:idx+1});
  }
  const seen = new Set<string>();
  for (const q of items) {
    const key = q.course_id + ':' + q.content.replace(/\s+/g,'');
    if (seen.has(key) || !q.content.trim() || !q.answer.trim() || !q.analysis.trim() ||
        courseByTopic.get(q.knowledge_point_id) !== q.course_id) {
      throw Error('题干重复、资料不全或知识点不属于本课程，题号 ' + q.id);
    }
    seen.add(key);
    if (q.question_type === 'single_choice' || q.question_type === 'multiple_choice') {
      const letters = q.answer.replace(/[,，\s]/g,'').split('');
      if (!q.options || q.options.length < 2 || new Set(letters).size !== letters.length ||
          (q.question_type === 'single_choice' ? letters.length !== 1 : letters.length < 2) ||
          letters.some(c=>!/[A-Z]/.test(c) || c.charCodeAt(0)-65 >= q.options!.length)) {
        throw Error('选项和答案不匹配，题号 ' + q.id);
      }
      q.answer = letters.sort().join('');
    }
    if (q.question_type === 'judgment' && !['正确','错误'].includes(q.answer)) throw Error('判断题答案格式错误 ' + q.id);
  }
  for (let i=0; i<items.length; i+=100) {
    db.insert(question).values(items.slice(i,i+100).map(q => ({...q, default_score:rawBaseScore(q), source:'manual', created_at}))).run();
  }
  return items;
}
