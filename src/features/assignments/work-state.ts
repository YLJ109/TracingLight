export const states = {
  returned: ['需重做','text-error bg-error/10','去重做'],
  pending: ['待提交','text-primary bg-accent','去作答'],
  upcoming: ['未开始','text-muted-foreground bg-muted','查看详情'],
  submitted: ['已提交','text-info bg-info/10','查看作答'],
  reviewing: ['成绩待发布','text-warning bg-warning/10','查看作答'],
  graded: ['已批改','text-success bg-success/10','查看反馈'],
  expired: ['已截止','text-muted-foreground bg-muted','查看详情'],
};
export type State = keyof typeof states;
export interface Work {
  id:number; title:string; course_id:number; course_name:string; status:State;
  start_time:string; end_time:string; total_score:number; question_count:number;
  grades_published:boolean; my_score?:number; is_lab_report?:boolean;
}
export const order = Object.keys(states) as State[];

export function workState(a:Work,now:number):State {
  if (a.status==='graded' && !a.grades_published) return 'reviewing';
  if (a.status==='pending' && Date.parse(a.start_time)>now) return 'upcoming';
  return a.status;
}

export function compareWork(x:{a:Work;state:State},y:{a:Work;state:State}) {
  return order.indexOf(x.state)-order.indexOf(y.state) ||
    (['pending','returned','upcoming'].includes(x.state)?1:-1)*(Date.parse(x.a.end_time)-Date.parse(y.a.end_time)) || y.a.id-x.a.id;
}
