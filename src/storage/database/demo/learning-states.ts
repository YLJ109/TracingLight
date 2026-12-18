import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from '../db';
import {
  attendanceMember, attendanceOverride, attendanceSession, auditLog, classroomActivity,
  classroomParticipant, course, errorBook, knowledgeMasteryLog, knowledgePoint, learningBehaviorLog,
  learningMaterial, studyPlan,
} from '../shared/schema';
import { visibleErrors } from '../../../lib/visible-errors';
import { validResponses, validSurvey } from '../../../lib/classroom';
import { courseRoster } from '../../../services/assignment-roster';
import type { DemoContext } from './context';

const minute = 60_000;
const day = 1_440 * minute;
const learner = 3;
type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];
type Classroom = { id:number; teacher:number; group:number; members:number[] };

// 样本也遵循实际选课名单，不将助教、停用账号或其他班学生写进课堂。
function loadClassrooms() {
  const rows = getDb().select({id:course.id,teacher:course.teacher_id,group:course.class_id})
    .from(course).where(inArray(course.id,[1,2,3,4])).all();
  return (id:number):Classroom => {
    const c = rows.find(row=>row.id===id);
    if (!c?.teacher || !c.group) throw Error('学习场景缺少授课班级');
    const members = courseRoster(c.teacher,id).map(s=>s.id).sort((a,b)=>a-b);
    if (!members.includes(learner)) throw Error('演示学生未加入目标课程');
    return {id,teacher:c.teacher,group:c.group,members};
  };
}

function attendance(tx:Tx, ctx:DemoContext, python:Classroom, structures:Classroom) {
  type Correction = 'leave'|'present'|'absent'|'original';
  function session(id:number, room:Classroom, started:number, signed:boolean, correction?:Correction, live=false, coded=false) {
    const end = started + (live ? 90 : 10)*minute;
    tx.insert(attendanceSession).values({
      id,course_id:room.id,teacher_id:room.teacher,class_id:room.group,started_at:started,ends_at:end,
      code:coded ? String(ctx.int(100000,999999)) : null,
    }).run();
    tx.insert(attendanceMember).values(room.members.map((student_id,i)=>{
      const present = student_id===learner ? signed : live ? student_id!==4 && student_id!==5 : (i+id)%5!==0;
      return {session_id:id,student_id,signed_at:present ? started+(i+1)*12_000 : null,
        failures:coded && student_id===5 ? 5 : coded && student_id===4 ? 1 : 0};
    })).run();
    if (correction) {
      const changed_at = end + 15*minute;
      tx.insert(attendanceOverride).values({session_id:id,student_id:learner,status:correction,changed_at}).run();
      const audit = (before:string,after:string,when:number) => tx.insert(auditLog).values({
        operator_id:room.teacher,action:'attendance_correct',target_type:'attendance',
        target_id:id+'-'+learner,detail:before+' → '+after,created_at:new Date(when).toISOString(),
      }).run();
      if (correction==='original') audit('original','absent',changed_at-minute);
      audit(correction==='original'?'absent':'original',correction,changed_at);
    }
  }
  const at = (d:number) => Date.parse(ctx.at(d,'10:00'));
  session(501,python,at(-12),true);
  session(502,structures,at(-10),true,'absent');
  session(503,python,at(-8),false);
  session(504,python,at(-6),false,'leave');
  session(505,structures,at(-4),false,'present');
  session(506,python,at(-2),true,'original');
  // 每门课只保留一个有效场次。普通签到可直接体验，另一场可在教师端查看签到码。
  session(507,structures,ctx.now-5*minute,true,undefined,true,true);
  session(508,python,ctx.now-5*minute,false,undefined,true);
}

function activities(tx:Tx, ctx:DemoContext, python:Classroom, structures:Classroom) {
  type Activity = Pick<typeof classroomActivity.$inferInsert,'kind'|'title'|'options'|'answer'|'published'>;
  function activity(id:number, room:Classroom, offset:number, data:Activity,
    response:(student:number,index:number,team:number|null)=>string|null) {
    const started = offset ? Date.parse(ctx.at(offset,'10:20')) : ctx.now-5*minute;
    const end = data.kind==='draw' ? started : started+(offset ? 10 : 90)*minute;
    if (data.kind==='survey' && !validSurvey(data.options)) throw Error('课堂问卷格式不正确');
    tx.insert(classroomActivity).values({...data,id,courseId:room.id,teacherId:room.teacher,classId:room.group,started,end}).run();
    tx.insert(classroomParticipant).values(room.members.map((studentId,i)=>{
      const team = data.kind==='group' ? i%3+1 : null;
      const value = response(studentId,i,team);
      if (value!==null && data.kind==='survey' && !validResponses(data.options,value)) throw Error('问卷记录不完整');
      return {activityId:id,studentId,team,response:value};
    })).run();
  }
  activity(601,python,-12,{kind:'draw',title:'解释变量绑定与对象的区别',options:[]},
    student=>student===learner?'已选中':null);
  activity(602,structures,-10,{kind:'buzz',title:'说出队列的出队顺序',options:[]},
    (_,i)=>i===1?'抢答成功':null);
  activity(603,python,-9,{kind:'survey',title:'函数单元学习反馈',
    options:['课堂节奏 | 偏慢 | 合适 | 偏快','*希望补充的例题 | 位置参数 | 默认参数 | 局部变量']},
    (_,i)=>i%4===3?null:i%2?'2;1':'1;0,2');
  activity(604,structures,-7,{kind:'quiz',title:'用栈依次压入 1、2、3，第一次弹出哪个值？',
    options:['1','2','3'],answer:2,published:false},(_,i)=>i%4===3?null:String(i%3));
  activity(605,python,-5,{kind:'quiz',title:'哪个表达式创建空字典？',options:['{}','[]','()'],answer:0,published:true},
    (_,i)=>String(i%3));
  activity(606,structures,-4,{kind:'group',title:'为二分查找列出边界测试',options:[]},
    (_student,_i,team)=>team===1?'空序列、单元素、首尾命中、目标不存在。':team===2?'验证奇偶长度以及重复值的处理。':null);
  activity(607,python,-2,{kind:'quiz',title:'len(range(1, 6, 2)) 的值是多少？',
    options:['2','3','4'],answer:1,published:true},(_,i)=>String(i%2));
  activity(608,structures,0,{kind:'poll',title:'希望下节课重点演示哪种结构？',options:['链表','栈','队列']},
    (_,i)=>i%3===1?null:String(i%3));
  activity(609,python,0,{kind:'quiz',title:'哪个关键字用于跳过本轮循环的剩余语句？',
    options:['break','continue','return'],answer:1},(student,i)=>student===learner||i%3===0?null:String(i%2));
}

function reading(tx:Tx, ctx:DemoContext) {
  // 1、3 在基础种子中已经学完。4、5、8、9 不写日志，分别呈现未读材料和整门课未开始。
  const progress = [
    {id:2,percent:60,minutesAgo:25}, {id:6,percent:100,minutesAgo:240},
    {id:7,percent:100,minutesAgo:190}, {id:10,percent:40,minutesAgo:95},
  ];
  const files = tx.select().from(learningMaterial).where(inArray(learningMaterial.id,progress.map(p=>p.id))).all();
  tx.insert(learningBehaviorLog).values(progress.map(({id,percent,minutesAgo})=>{
    const file = files.find(f=>f.id===id);
    if (!file?.duration_minutes) throw Error('演示资料缺少学习时长');
    return {student_id:learner,material_id:id,watch_duration:Math.round(file.duration_minutes*60*percent/100),
      progress:percent,review_count:0,is_completed:percent===100,last_watched_at:new Date(ctx.now-minutesAgo*minute).toISOString()};
  })).run();
}

function reviews(tx:Tx,ctx:DemoContext) {
  // 仅挑选原始的 8 份已公布作业真实产生的错题。ID 受抽题种子影响，先按时间排序。
  const rows = tx.select({id:errorBook.id,kp:errorBook.knowledge_point_id,created:errorBook.created_at})
    .from(errorBook).where(and(visibleErrors(learner),inArray(errorBook.assignment_id,[1,2,3,4,5,6,7,8])))
    .orderBy(errorBook.created_at,errorBook.id).all();
  const stamp = (ms:number)=>new Date(ms).toISOString();
  const review = (index:number,count:number,elapsed:number,mastered=false)=>{
    const row = rows[index];
    if (!row) return;
    const at = Math.max(Date.parse(row.created!),ctx.now-elapsed);
    const gap = count===1 ? 3 : 7;
    tx.update(errorBook).set({
      review_status:mastered?'mastered':count?'reviewing':'pending',review_count:count,
      reviewed_at:count||mastered?stamp(at):null,
      next_review_at:mastered?null:stamp(count?at+gap*day:at),
    }).where(eq(errorBook.id,row.id)).run();
    if (mastered) {
      // 直接标记掌握与学生错题接口采用相同的掌握度更新口径，不增加虚构的答题记录。
      const previous=tx.select().from(knowledgeMasteryLog).where(and(eq(knowledgeMasteryLog.student_id,learner),
        eq(knowledgeMasteryLog.knowledge_point_id,row.kp))).get();
      if (previous) tx.update(knowledgeMasteryLog).set({mastery_rate:Math.round((previous.mastery_rate+100)/2),
        recorded_at:stamp(Math.max(at,Date.parse(previous.recorded_at)))}).where(eq(knowledgeMasteryLog.id,previous.id)).run();
    }
  };
  review(0,1,4*day);          // 复习一次，已到期
  review(1,0,60*minute);      // 尚未复习，已到期
  review(2,0,15*minute,true); // 直接标记掌握
  review(3,1,day);            // 等待第二次复习
  review(4,2,2*minute);       // 再复习一次即可掌握
  review(5,0,-day);           // 首次复习尚未到期
}

function plans(tx:Tx,ctx:DemoContext) {
  const topics=tx.select({id:knowledgePoint.id,name:knowledgePoint.name,course:course.id,subject:course.name})
    .from(knowledgePoint).innerJoin(course,eq(course.id,knowledgePoint.course_id)).where(inArray(knowledgePoint.id,[3,20,88])).all();
  const schedule=[
    {id:701,kp:20,type:'review',slot:'12:15-12:35',done:true,detail:'复盘二分查找的退出条件'},
    {id:702,kp:3,type:'practice',slot:'16:10-16:30',done:false,detail:'用条件分支实现分数分段'},
    {id:703,kp:88,type:'preview',slot:'17:00-17:20',done:false,detail:'检查样本是否跨集合重复'},
  ];
  tx.insert(studyPlan).values(schedule.map(item=>{
    const topic=topics.find(t=>t.id===item.kp);
    if(!topic) throw Error('学习计划缺少知识点');
    const content=topic.name+' · '+item.detail;
    return {id:item.id,student_id:learner,course_id:topic.course,subject:topic.subject,content,
      plan_name:topic.subject+' - '+content,plan_type:item.type,focus_knowledge_ids:[item.kp],
      plan_date:ctx.date(0),start_date:ctx.date(0),end_date:ctx.date(0),time_slot:item.slot,duration_minutes:20,
      total_sessions:1,completed_sessions:item.done?1:0,status:item.done?'completed':'pending',
      generated_at:ctx.at(-1,'18:30'),updated_at:item.done?new Date(ctx.now).toISOString():null,is_ai_generated:false};
  })).run();
}

/** 仅供 --scenarios 在独立的新库上、基础课程与学习记录创建后调用。 */
export function learningStates(ctx:DemoContext):void {
  const room=loadClassrooms();
  const python=room(1);
  const structures=room(2);
  room(3);
  room(4);
  getDb().transaction(tx=>{
    attendance(tx,ctx,python,structures);
    activities(tx,ctx,python,structures);
    reading(tx,ctx);
    reviews(tx,ctx);
    plans(tx,ctx);
  });
}
