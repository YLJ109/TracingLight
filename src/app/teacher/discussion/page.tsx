'use client';

import { Label as UiLabel, localMessage, useLocale } from '@/i18n/locale';
import { useState } from 'react';
import Link from 'next/link';
import { Toolbar, SearchField, ChoiceField, Pager } from '@/components/ui/workspace';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiFetch, apiPost } from '@/lib/api-fetch';
import { SetActiveNav } from '@/components/app-shell';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import {
  MessagesSquare, Pin, ThumbsUp, MessageSquare, Loader2, Plus, Send, ArrowLeft, CalendarDays, ListFilter,
} from 'lucide-react';

interface Post {
  id: number;
  course_id: number;
  course_name: string;
  title: string;
  content: string;
  is_pinned: boolean;
  like_count: number;
  reply_count: number;
  created_at: string;
  author: { name: string; role: string };
  can_delete: boolean;
}

import { fmtTime } from '@/lib/discussion-time';

export default function TeacherDiscussionPage() {
  const { locale, ui: uiText } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();

  // 课程筛选：['all'] 或具体课程 id（来自后端返回的可访问课程）
  const courseFilter=searchParams.get('course_id') || 'all';
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(1);
  const url='/api/discussion'+(courseFilter==='all'?'':'?course_id='+encodeURIComponent(courseFilter));
  const {data,error,refresh:fetchPosts}=useWorkspaceData<{data:Post[];courses:{id:number;name:string}[]}>(url);
  const loading=!data && !error;
  const posts=data?.data ?? [];
  const courseOptions=data?.courses ?? [];
  const visible=posts.filter(item=>[item.title,item.content,item.author.name].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const current=Math.min(page,Math.ceil(visible.length/10)||1);
  function changeCourse(value:string) {
    setPage(1);
    router.replace('/teacher/discussion'+(value==='all'?'':'?course_id='+encodeURIComponent(value)),{scroll:false});
  }
  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [postCourseId, setPostCourseId] = useState<string>('');
  const [pinPost, setPinPost] = useState(false);
  const [posting, setPosting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Post | null>(null);
  const [deleting, setDeleting] = useState(false);

  const stats = {
    total: posts.length,
    pinned: posts.filter((p) => p.is_pinned).length,
    today: posts.filter((p) => {
      if (!p.created_at) return false;
      return new Date(p.created_at.replace(' ', 'T')).toDateString() === new Date().toDateString();
    }).length,
  };

  const handlePost = async () => {
    if (!postCourseId) { toast.error(localMessage('请先选择要发布到哪门课程的讨论')); return; }
    if (!title.trim()) { toast.error(localMessage('请输入标题')); return; }
    if (!content.trim()) { toast.error(localMessage('请输入内容')); return; }
    setPosting(true);
    try {
      const res = await apiPost('/api/discussion', {
        course_id: Number(postCourseId),
        title: title.trim(),
        content: content.trim(),
        is_pinned: pinPost,
      });
      const json = await res.json();
      if (json.success) {
        toast.success(localMessage('发布成功'));
        setTitle(''); setContent(''); setPinPost(false); setComposerOpen(false);
        setQuery('');setPage(1);
        if(courseFilter!=='all' && courseFilter!==postCourseId) changeCourse(postCourseId);
        else void fetchPosts();
      } else {
        toast.error(localMessage(json.error || '发布失败'));
      }
    } catch {
      toast.error(localMessage('发布失败，请稍后重试'));
    } finally {
      setPosting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await apiFetch(`/api/discussion/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        toast.success(localMessage('已删除'));
        setDeleteTarget(null);
        fetchPosts();
      } else {
        toast.error(localMessage(json.error || '删除失败'));
      }
    } catch {
      toast.error(localMessage('删除失败，请稍后重试'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <SetActiveNav href="/teacher/discussion" />

      <Toolbar>
        <SearchField value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}} placeholder={uiText("搜索标题、内容或作者")}/>
        <ChoiceField label={uiText("讨论课程")} value={courseFilter} onChange={changeCourse} disabled={posting}
          options={[{value:'all',label:'全部课程'},...courseOptions.map(c=>({value:String(c.id),label:c.name}))]}/>
        <Button variant="ghost" onClick={()=>{setQuery('');changeCourse('all');}}><UiLabel>重置</UiLabel></Button>
        <span className="ml-auto text-sm text-muted-foreground"><UiLabel>共</UiLabel> {stats.total} <UiLabel>条 · 置顶</UiLabel> {stats.pinned} <UiLabel>· 今日新增</UiLabel> {stats.today}</span>
        <Button disabled={!courseOptions.length || composerOpen} onClick={()=>{
          setPostCourseId(courseFilter==='all'?String(courseOptions[0]?.id??''):courseFilter);
          setComposerOpen(true);
        }}><UiLabel>发布讨论</UiLabel></Button>
      </Toolbar>
      {/* 发布框 */}
      {composerOpen && (
        <Card className="border-primary/30 py-0">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-wrap gap-2 items-center justify-between">
              <div className="flex items-center gap-2">
                <MessagesSquare className="w-4 h-4 text-primary" />
                <span className="text-sm font-semibold"><UiLabel>发布讨论</UiLabel></span>
              </div>
              <Select value={postCourseId} onValueChange={setPostCourseId}>
                <SelectTrigger className="w-52">
                  <SelectValue placeholder={uiText("选择发布课程（必选）")} />
                </SelectTrigger>
                <SelectContent>
                  {courseOptions.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              placeholder={uiText("标题（120 字内）")}
            />
            <Textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              maxLength={5000}
              rows={4}
              placeholder={uiText("说点什么…")} aria-label={uiText("讨论内容")}
            />
            <div className="flex items-center gap-4 text-sm">
              <label className="flex items-center gap-2 text-slate-600 select-none">
                <input type="checkbox" checked={pinPost} onChange={(e) => setPinPost(e.target.checked)} className="accent-primary" />
                <UiLabel>标记为置顶</UiLabel>
              </label>
              {!postCourseId && <span className="text-xs text-rose-500"><UiLabel>请先选择课程</UiLabel></span>}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setComposerOpen(false)}><UiLabel>取消</UiLabel></Button>
              <Button onClick={handlePost} disabled={posting || !postCourseId} className="gap-2">
                {posting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} <UiLabel>发布</UiLabel>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 列表 */}
      {error ? <div role="alert" className="py-8 text-center"><UiLabel>{error}</UiLabel> <Button variant="outline" onClick={fetchPosts}><UiLabel>重试</UiLabel></Button></div> : loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => <div key={i} className="h-28 rounded-xl bg-muted skeleton-shimmer" />)}
        </div>
      ) : posts.length && !visible.length ? <p className="py-8 text-center text-sm text-muted-foreground"><UiLabel>没有匹配的讨论</UiLabel></p> : posts.length === 0 ? (
        <div className="text-center py-20 text-muted-foreground">
          <MessagesSquare className="w-14 h-14 mx-auto opacity-30" />
          <p className="text-base mt-4 font-medium"><UiLabel>还没有讨论</UiLabel></p>
          <p className="text-sm mt-1"><UiLabel>{courseFilter === 'all' ? '发布第一个话题，引导学生交流吧' : '该课程下还没有讨论，换个范围或发布一条吧'}</UiLabel></p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.slice((current-1)*10,current*10).map((p) => (
            <Card
              key={p.id}
              className="relative py-0 hover:border-primary/40"
            >
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    {p.is_pinned && (
                      <Badge className="bg-amber-100 text-amber-700 border-amber-200 gap-1 shrink-0">
                        <Pin className="w-3 h-3" /> <UiLabel>置顶</UiLabel>
                      </Badge>
                    )}
                    <Badge variant="outline" className="text-xs font-normal shrink-0">{p.course_name}</Badge>
                    <span className="text-sm font-medium text-slate-500 shrink-0">{p.author.name}</span>
                    {p.author.role === 'teacher' && <Badge className="bg-primary/10 text-primary border-primary/25 text-[10px]"><UiLabel>教师</UiLabel></Badge>}
                    <span className="text-xs text-muted-foreground shrink-0">{fmtTime(p.created_at, locale, uiText)}</span>
                  </div>
                  {p.can_delete && (
                    <Button
                      variant="ghost" size="sm"
                      className="relative z-10 text-muted-foreground hover:text-red-600 shrink-0"
                      onClick={(e) => { e.stopPropagation(); setDeleteTarget(p); }}
                    ><UiLabel>删除</UiLabel></Button>
                  )}
                </div>
                <h3 className="mt-2 line-clamp-1 font-semibold">
                  <Link className="after:absolute after:inset-0" href={`/teacher/discussion/${p.id}${courseFilter==='all'?'':'?course_id='+courseFilter}`}>{p.title}</Link>
                </h3>
                <p className="text-sm text-slate-600 mt-1 line-clamp-2 whitespace-pre-wrap">{p.content}</p>
                <div className="flex items-center gap-4 text-xs text-muted-foreground mt-3">
                  <span className="inline-flex items-center gap-1"><ThumbsUp className="w-3.5 h-3.5" /> {p.like_count}</span>
                  <span className="inline-flex items-center gap-1"><MessageSquare className="w-3.5 h-3.5" /> {p.reply_count}</span>
                </div>
              </CardContent>
            </Card>
          ))}
          <Pager total={visible.length} size={10} page={current} onChange={setPage}/>
        </div>
      )}

      {/* 删除确认 */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setDeleteTarget(null)}>
          <div className="bg-white rounded-xl max-w-sm w-full p-6 shadow-2xl animate-fade-in-up" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-foreground"><UiLabel>确认删除该帖子？</UiLabel></h3>
            <p className="text-sm text-muted-foreground mt-2"><UiLabel>删除后帖子与其下所有回复将一并移除，且不可恢复。</UiLabel></p>
            <div className="flex justify-end gap-2 mt-5">
              <Button variant="ghost" onClick={() => setDeleteTarget(null)}><UiLabel>取消</UiLabel></Button>
              <Button className="bg-red-600 hover:bg-red-700 text-white" disabled={deleting} onClick={handleDelete}>
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : '确认删除'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}