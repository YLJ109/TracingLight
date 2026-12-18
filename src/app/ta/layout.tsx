'use client';

import { CourseIcon } from '@/components/layout/navigation-icons';
import { RoleWorkspace } from '@/components/layout/role-workspace';

export default function Layout({ children }: {children:React.ReactNode}) {
  return <RoleWorkspace role="assistant" items={[{href:'/ta',label:'协助课程',short: '协助', icon: CourseIcon}]}>{children}</RoleWorkspace>;
}
