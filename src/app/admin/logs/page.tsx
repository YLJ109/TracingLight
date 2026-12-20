'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { useState } from 'react';
import { toast } from 'sonner';
import { apiGet } from '@/lib/api-fetch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { AsyncState } from '@/components/ui/async-state';
import { PageFrame, Toolbar, ChoiceField, SearchField, Pager } from '@/components/ui/workspace';
import {
  Download,
} from 'lucide-react';

// ===== 数据类型 =====
interface AuditLogRow {
  id: number;
  operator_id: number | null;
  operator_name: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  detail: string | null;
  created_at: string | null;
}

interface StatsRow {
  action: string;
  n: number;
}

interface LogsData {
  list: AuditLogRow[];
  total: number;
  today: number;
  stats: StatsRow[];
}

// ===== action → 中文（覆盖登录/作业/考试/公告/用户/配置/备份等） =====
const ACTION_LABEL: Record<string, string> = {
  semester_create:'新增学期', semester_edit:'编辑学期', semester_switch:'切换当前学期',
  course_create:'新增课程', course_edit:'编辑课程', course_transition:'课程状态变更',download:'下载快照',
  import:'批量导入学生',assign_class:'调整班级',organization_save:'保存组织',organization_delete:'删除组织',
  attendance_correct: '调整课堂考勤',
  login: '登录系统',
  logout: '退出登录',
  // 用户管理
  create_user: '新增用户',
  disable_user: '禁用用户',
  enable_user: '启用用户',
  reset_password: '重置密码',
  change_role: '修改角色',
  // 配置/备份/修复
  update_config: '更新配置',
  initialize_demo: '初始化教学数据',
  backup: '数据备份',
  restore: '数据恢复',
  repair_grading_task: '修复批改任务',
  // 教务：作业
  assignment_create: '发布作业',
  assignment_delete: '删除作业',
  // 教务：考试
  exam_create: '创建考试',
  exam_delete: '删除考试',
  exam_grades_published: '公布成绩',
  // 教务：公告与讨论
  announcement_create: '发布公告',
  announcement_delete: '删除公告',
  discussion_pin: '讨论置顶',
  discussion_create: '发布讨论',
};

const actionLabel = (a: string) => ACTION_LABEL[a] || a;
const targets:Record<string,string>={
  semester:'学期',
  course:'课程',user:'用户',system_config:'系统设置',snapshot:'快照',grading_task:'批改任务',
  schools:'学校',colleges:'学院',majors:'专业',classes:'班级',
};
const transitions:Record<string,string>={published:'已上架',archived:'已归档',offline:'已下架'};

const PAGE_SIZE = 20;

export default function AdminLogs() {
  const uiText=useUiText();
  // 筛选条件
  const [action, setAction] = useState('');
  const [operator, setOperator] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // 分页
  const [page, setPage] = useState(1);

  const [filters, setFilters] = useState({ action, operator, from, to });
  const params = new URLSearchParams({ ...filters, page: String(page), pageSize: String(PAGE_SIZE) });
  const { data: response, error, refresh } = useWorkspaceData<{data: LogsData}>('/api/admin/logs?' + params);
  const data = response?.data;
  const invalid = Boolean(from && to && from > to);

  const pending = action!==filters.action || operator!==filters.operator || from!==filters.from || to!==filters.to;
  const [exporting,setExporting]=useState(false);
  async function exportLogs() {
    setExporting(true);
    try {
      const res=await apiGet('/api/admin/logs?format=csv&'+new URLSearchParams(filters));
      if (!res.ok || !res.headers.get('Content-Type')?.includes('text/csv')) {
        toast.error(localMessage('导出失败，请核对登录状态后重试'));
        return;
      }
      const link=document.createElement('a');
      link.href=URL.createObjectURL(await res.blob());
      link.download='audit.csv';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    } catch {toast.error(localMessage('导出失败，请检查连接后重试'));}
    finally {setExporting(false);}
  }
  return (
    <PageFrame>
      <form onSubmit={e=>e.preventDefault()}>
      <Toolbar>
        <SearchField className="w-full sm:w-48" value={operator} onChange={e => setOperator(e.target.value)} placeholder={uiText("搜索操作人")} />
        <ChoiceField className="w-full sm:w-40" label={uiText("操作类型")} value={action || 'all'} onChange={v => setAction(v === 'all' ? '' : v)}
          options={[{value:'all', label:'全部类型'}, ...Array.from(new Set([...Object.keys(ACTION_LABEL),
            ...(data?.stats.map(s => s.action) ?? [])])).map(value => ({value,label:actionLabel(value)}))]} />
        <div className="flex w-full items-center gap-2 sm:w-auto">
        <Input type="date" aria-label={uiText("开始日期")} className="min-w-0 flex-1 px-2 sm:w-40 sm:flex-none" value={from} onChange={e => setFrom(e.target.value)} />
        <span><UiLabel>至</UiLabel></span>
        <Input type="date" aria-label={uiText("结束日期")} className="min-w-0 flex-1 px-2 sm:w-40 sm:flex-none" value={to} onChange={e => setTo(e.target.value)} />
        </div>
        <Button type="submit" disabled={invalid} onClick={() => {
          setPage(1);
          setFilters({action,operator,from,to});
          if (page === 1 && action === filters.action && operator === filters.operator && from === filters.from && to === filters.to) void refresh();
        }}><UiLabel>查询</UiLabel></Button>
        <Button type="button" variant="ghost" onClick={() => {
          setAction(''); setOperator(''); setFrom(''); setTo(''); setPage(1);
          setFilters({action:'',operator:'',from:'',to:''});
        }}><UiLabel>重置</UiLabel></Button>
        <Button type="button" variant="outline" className="ml-auto" onClick={exportLogs}
          disabled={pending||invalid||exporting||!data?.list.length||!!error}>
          <Download /><UiLabel>{exporting?'导出中…':'导出筛选结果'}</UiLabel>
        </Button>
        {pending && !invalid && <p className="w-full text-xs text-muted-foreground"><UiLabel>筛选条件已修改，请先查询再导出。</UiLabel></p>}
        {invalid && <p role="alert" className="text-sm text-destructive"><UiLabel>结束日期不能早于开始日期</UiLabel></p>}
      </Toolbar>
      </form>
      {/* 日志表格 */}
      <div className="overflow-hidden rounded-xl border bg-card">
          {error ? <AsyncState state="error" error={uiText(error)} onRetry={refresh} /> :
            !data ? <AsyncState state="loading" />
          : data.list.length > 0 ? (
            <div>
              <Table stackOnMobile>
                <TableHeader>
                  <TableRow className="border-b border-border text-left text-xs text-muted-foreground">
                    <TableHead><UiLabel>时间</UiLabel></TableHead>
                    <TableHead><UiLabel>类型</UiLabel></TableHead>
                    <TableHead><UiLabel>操作人</UiLabel></TableHead>
                    <TableHead><UiLabel>对象</UiLabel></TableHead>
                    <TableHead><UiLabel>详情</UiLabel></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.list.map((log) => (
                    <TableRow key={log.id} className="max-md:grid-cols-2">
                      <TableCell className="text-muted-foreground max-md:col-span-2 max-md:text-xs">{log.created_at || '—'}</TableCell>
                      <TableCell className="font-medium"><UiLabel>{actionLabel(log.action)}</UiLabel></TableCell>
                      <TableCell className="break-all max-md:text-right"><UiLabel>{log.operator_name || (log.operator_id?'用户 #'+log.operator_id:'—')}</UiLabel></TableCell>
                      <TableCell className="break-all text-muted-foreground max-md:col-span-2 max-md:text-xs">
                        {log.target_type ? targets[log.target_type]??log.target_type : '—'}{log.target_id != null ? ' #'+log.target_id : ''}
                      </TableCell>
                      <TableCell className="whitespace-normal break-all max-md:col-span-2 md:min-w-48">
                        {log.action==='initialize_demo' && log.detail==='创建教学演示数据' ? '初始化教学数据' :
                          log.action==='course_transition' && log.detail ? transitions[log.detail]??log.detail :
                          log.action==='assignment_create' && log.detail ? log.detail.replaceAll('【模拟作业】','') : log.detail||'—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <AsyncState state="empty" minHeight="min-h-60" emptyTitle="暂无符合条件的日志"/>
          )}
      </div>

      {data && !error && <Pager page={page} size={PAGE_SIZE} total={data.total} onChange={setPage} />}
    </PageFrame>
  );
}
