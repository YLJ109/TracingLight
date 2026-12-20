import { getDb } from '../db';
import { announcement, announcementRead, discussionLike, discussionPost, discussionReply, notification } from '../shared/schema';
import { courseStudentIds } from '../../../lib/course-access';
import type { DemoContext } from './context';
import { assignmentStates } from './assignment-states';
import { examStates } from './exam-states';
import { learningStates } from './learning-states';
import { addLabReports } from './lab-reports';

function communication({ at }: DemoContext) {
  const db = getDb();
  const notices = [
    {course_id:1,teacher_id:1,title:'上机测验准备',content:'请先在测验详情页完成环境检查，进入考场前关闭无关窗口。',is_pinned:true},
    {course_id:2,teacher_id:1,title:'习题课安排',content:'请带上二分查找的边界测试用例，课堂上将分组交换验证。',is_pinned:false},
  ];
  for (const [i,notice] of notices.entries()) {
    const created_at = at(-1-i,'09:00');
    const {id} = db.insert(announcement).values({...notice,created_at}).returning({id:announcement.id}).get();
    const recipients = courseStudentIds(notice.course_id).all();
    for (const {id:user_id} of recipients) {
      const is_read = (user_id+i)%2===0;
      db.insert(notification).values({user_id,is_read,created_at,type:'system',title:'新公告',
        content:'老师发布了公告「'+notice.title+'」',link:'/student/announcements?aid='+id}).run();
      if (is_read) db.insert(announcementRead).values({announcement_id:id,student_id:user_id,read_at:at(-1-i,'12:15')}).run();
    }
  }
  const {id} = db.insert(discussionPost).values({course_id:1,author_id:1,title:'默认参数为什么保留了上一次调用的内容？',
    content:'把函数的默认参数设为一个空列表，每次调用时向列表追加一个名字。连续调用两次后，返回值有什么不同？',
    is_pinned:true,like_count:1,reply_count:1,created_at:at(-2,'14:00'),updated_at:at(-1,'19:30')})
    .returning({id:discussionPost.id}).get();
  db.insert(discussionReply).values({post_id:id,author_id:4,created_at:at(-1,'19:30'),
    content:'默认值在定义函数时求值，两次调用会修改同一列表。可以改用 None，在函数体内创建空列表。'}).run();
  db.insert(discussionLike).values({target_type:'post',target_id:id,user_id:3,created_at:at(-1,'19:40')}).run();
  db.insert(discussionPost).values({course_id:2,author_id:3,created_at:at(-1,'20:15'),
    title:'二分查找怎样定位第一个重复值？',content:'如果中间元素等于目标值，如何继续缩小范围才能找到最左侧的位置？'}).run();
}

export function addScenarios(ctx: DemoContext) {
  assignmentStates(ctx);
  examStates(ctx);
  learningStates(ctx);
  communication(ctx);
  // 实验报告演示数据（真实指导书 + 已批改的学生报告），供在线预览/AI 反馈验收。
  addLabReports(ctx);
}
