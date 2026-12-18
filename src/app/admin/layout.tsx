'use client';

import { OverviewIcon, MonitorIcon, QueueIcon, OrgIcon, PeopleIcon, CourseIcon, RulesIcon, LogIcon, ArchiveIcon } from '@/components/layout/navigation-icons';
import { RoleWorkspace } from '@/components/layout/role-workspace';

const items = [
  { group: '运营', href: '/admin', label: '系统总览', short: '总览', icon: OverviewIcon },
  { group: '运营', href: '/admin/dashboard', label: '数据大屏', short: '大屏', icon: MonitorIcon },
  { group: '运营', href: '/admin/grading-queue', label: '批改队列', short: '队列', icon: QueueIcon },
  { group: '教务', href: '/admin/organization', label: '组织架构', short: '组织', icon: OrgIcon },
  { group: '教务', href: '/admin/users', label: '用户管理', short: '用户', icon: PeopleIcon },
  { group: '教务', href: '/admin/courses', label: '课程目录', short: '课程', icon: CourseIcon },
  { group: '系统', href: '/admin/settings', label: '系统设置', short: '设置', icon: RulesIcon },
  { group: '系统', href: '/admin/logs', label: '日志审计', short: '审计', icon: LogIcon },
  { group: '系统', href: '/admin/backup', label: '数据备份', short: '备份', icon: ArchiveIcon },
];

export default function Layout({children}:{children:React.ReactNode}) {
  return <RoleWorkspace role="admin" items={items}>{children}</RoleWorkspace>;
}
