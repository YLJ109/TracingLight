import { orderQuestions } from '@/lib/question-order';
import { questionTypeLabel } from '@/lib/labels';

export interface PaperTemplate {id:number; title:string; question_ids:number[]}
type Candidate = {id:number;question_type:string};
export const paperType=(type:string)=> type==='multi_choice'?'multiple_choice':type==='code'?'programming':type;

export function quantities(items:Candidate[]) {
  const counts=new Map<string,number>();
  for(const q of orderQuestions(items)){
    const type=paperType(q.question_type);
    counts.set(type,(counts.get(type)??0)+1);
  }
  return counts;
}

/** Sample without replacement, draw all requested categories or change nothing. */
export function assemblePaper<T extends Candidate>(bank:T[], plan:Map<string,number>, random=Math.random): T[] {
  const total=[...plan.values()].reduce((sum,n)=>sum+n,0);
  if([...plan.values()].some(n=>!Number.isSafeInteger(n)||n<0))throw new Error('请填写非负整数题数');
  if(total<1||total>100)throw new Error('每份试卷可选 1 至 100 题');
  const unique=[...new Map(bank.map(q=>[q.id,q])).values()];
  const selected:T[]=[];
  for(const [type,count] of plan){
    const pool=unique.filter(q=>paperType(q.question_type)===type);
    if(count>pool.length)throw new Error(questionTypeLabel(type)+'仅有 '+pool.length+' 道可用，请减少题数');
    for(let i=0;i<count;i++){
      const index=i+Math.floor(random()*(pool.length-i));
      [pool[i],pool[index]]=[pool[index],pool[i]];
      selected.push(pool[i]);
    }
  }
  return orderQuestions(selected);
}
