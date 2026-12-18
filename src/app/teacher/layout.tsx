'use client';

import { CourseIcon, TrendsIcon, PeopleIcon, WorkIcon, ExamIcon, DiscussionIcon, FolderIcon, BankIcon, AssistantIcon, RulesIcon } from '@/components/layout/navigation-icons';
import { RoleWorkspace } from '@/components/layout/role-workspace';

const items = [
  { group: '授课', href: '/teacher/courses', label: '我的课程', short: '课程', icon: CourseIcon },
  { group: '授课', href: '/teacher/analytics', label: '学情看板', short: '学情', icon: TrendsIcon },
  { group: '授课', href: '/teacher/students', label: '学生管理', short: '学生', icon: PeopleIcon },
  { group: '教学活动', href: '/teacher/assignments', label: '作业管理', short: '作业', icon: WorkIcon },
  { group: '教学活动', href: '/teacher/exams', label: '考试管理', short: '考试', icon: ExamIcon },
  { group: '教学活动', href: '/teacher/discussion', label: '课程讨论', short: '讨论', icon: DiscussionIcon },
  { group: '备课', href: '/teacher/materials', label: '学习材料', short: '材料', icon: FolderIcon },
  { group: '备课', href: '/teacher/questions/bank', label: '题库管理', short: '题库', icon: BankIcon },
  { group: '备课', href: '/teacher/ai-generate', label: 'AI智能出题', short: 'AI', ai: true, icon: AssistantIcon },
  { group: '备课', href: '/teacher/grading-config', label: '批改规则', short: '规则', icon: RulesIcon },
];

export default function Layout({children}:{children:React.ReactNode}) {
  return <RoleWorkspace role="teacher" items={items}>{children}</RoleWorkspace>;
}
