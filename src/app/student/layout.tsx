'use client';

import { TodayIcon, CourseIcon, ClassIcon, WorkIcon, ExamIcon, ErrorIcon, MapIcon, CompassIcon, TrendsIcon, AssistantIcon } from '@/components/layout/navigation-icons';
import { RoleWorkspace } from '@/components/layout/role-workspace';

const items = [
  { group: '课堂学习', href: '/student/learn', label: '今日学习', short: '今日', icon: TodayIcon },
  { group: '课堂学习', href: '/student/courses', label: '我的课程', short: '课程', icon: CourseIcon },
  { group: '课堂学习', href: '/student/attendance', label: '课堂活动', short: '课堂', icon: ClassIcon },
  { group: '课堂学习', href: '/student/assignments', label: '我的作业', short: '作业', icon: WorkIcon },
  { group: '课堂学习', href: '/student/exams', label: '我的考试', short: '考试', icon: ExamIcon },
  { group: '复习提升', href: '/student/errors', label: '错题本', short: '错题本', icon: ErrorIcon },
  { group: '复习提升', href: '/student/knowledge-graph', label: '知识图谱', short: '图谱', icon: MapIcon },
  { group: '复习提升', href: '/student/recommend', label: '个性化推荐', short: '推荐', icon: CompassIcon },
  { group: '学情与答疑', href: '/student/overview', label: '我的学情', short: '学情', icon: TrendsIcon },
  { group: '学情与答疑', href: '/student/assistant', label: 'AI 答疑', short: 'AI', ai: true, icon: AssistantIcon },
];

export default function Layout({children}:{children:React.ReactNode}) {
  return <RoleWorkspace role="student" items={items}>{children}</RoleWorkspace>;
}
