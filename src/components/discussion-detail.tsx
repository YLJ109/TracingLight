'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, apiPost } from '@/lib/api-fetch';
import { DiscussionReplyForm } from '@/components/discussion-reply-form';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  ArrowLeft, ThumbsUp, MessageSquare, Loader2, Pin, Trash2,
} from 'lucide-react';

interface Reply {
  id: number;
  content: string;
  like_count: number;
  created_at: string;
  author: { name: string; role: string };
  liked: boolean;
  can_delete: boolean;
}

interface PostDetail {
  id: number;
  title: string;
  content: string;
  is_pinned: boolean;
  like_count: number;
  reply_count: number;
  created_at: string;
  course_name: string;
  author: { name: string; role: string };
  liked: boolean;
  can_delete: boolean;
}

function fmtTime(t: string): string {
  if (!t) return '';
  const d = new Date(t.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return t;
  return d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * 共享讨论详情：学生 / 教师详情页复用同一实现，仅返回回退路由不同。
 */
export default function DiscussionDetail({
  postId,
  backHref,
}: {
  postId: string;
  backHref: string;
}) {
  const uiText=useUiText();
  const router = useRouter();
  const [post, setPost] = useState<PostDetail | null>(null);
  const [replies, setReplies] = useState<Reply[]>([]);
  const [loading, setLoading] = useState(true);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const latest=useRef<AbortController|null>(null);
  const fetchDetail = useCallback(() => {
    latest.current?.abort();
    const request=new AbortController();
    latest.current=request;
    setLoading(true);
    apiFetch(`/api/discussion/${postId}`,{signal:request.signal})
      .then(r=>r.json())
      .then(json=>{
        if(request.signal.aborted) return;
        if (json.success) {
          setPost(json.data.post);
          setReplies(json.data.replies || []);
        } else {
          setPost(null);
          toast.error(localMessage(json.error || '加载失败'));
        }
      })
      .catch(()=>{if(!request.signal.aborted){setPost(null);toast.error(localMessage('加载失败，请稍后重试'));}})
      .finally(()=>{if(!request.signal.aborted)setLoading(false);});
  },[postId]);

  useEffect(()=>{
    if(postId) fetchDetail();
    return ()=>latest.current?.abort();
  },[postId,fetchDetail]);

  const handleLike = async (type: 'post' | 'reply', id: number) => {
    if (likeBusy) return;
    setLikeBusy(true);
    try {
      const res = await apiPost('/api/discussion/like', { target_type: type, target_id: id });
      const json = await res.json();
      if (json.success) {
        if (type === 'post' && post) {
          setPost({ ...post, liked: json.liked, like_count: Math.max(0, post.like_count + (json.liked ? 1 : -1)) });
        } else {
          setReplies((prev) => prev.map((r) => r.id === id ? { ...r, liked: json.liked, like_count: Math.max(0, r.like_count + (json.liked ? 1 : -1)) } : r));
        }
      }
    } catch {
      toast.error(localMessage('操作失败，请稍后重试'));
    } finally {
      setLikeBusy(false);
    }
  };

  const handleReply = async () => {
    if (!replyText.trim()) { toast.error(localMessage('请输入回复内容')); return; }
    setReplying(true);
    try {
      const res = await apiPost(`/api/discussion/${postId}`, { content: replyText.trim() });
      const json = await res.json();
      if (json.success) {
        toast.success(localMessage('回复成功'));
        setReplyText('');
        fetchDetail();
      } else {
        toast.error(localMessage(json.error || '回复失败'));
      }
    } catch {
      toast.error(localMessage('回复失败，请稍后重试'));
    } finally {
      setReplying(false);
    }
  };

  const handleDeletePost = async () => {
    if (!post) return;
    setDeleting(true);
    try {
      const res = await apiFetch(`/api/discussion/${post.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        toast.success(localMessage('已删除'));
        router.push(backHref);
      } else {
        toast.error(localMessage(json.error || '删除失败'));
      }
    } catch {
      toast.error(localMessage('删除失败，请稍后重试'));
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if(!post) return <Card className="items-center py-10">
    <p role="alert"><UiLabel>无法加载该讨论，请确认课程权限或稍后重试。</UiLabel></p>
    <div className="flex gap-2"><Button variant="outline" onClick={()=>router.push(backHref)}><UiLabel>返回讨论</UiLabel></Button>
    <Button onClick={fetchDetail}><UiLabel>重试</UiLabel></Button></div>
  </Card>;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Button aria-label={uiText("返回讨论")} variant="ghost" size="icon" onClick={() => router.push(backHref)}>
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <h1 className="page-title"><UiLabel>讨论详情</UiLabel></h1>
      </div>

      <Card className="py-0">
        <CardContent className="p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {post.is_pinned && <Badge className="bg-amber-100 text-amber-700 border-amber-200 gap-1"><Pin className="w-3 h-3" /> <UiLabel>置顶</UiLabel></Badge>}
              <Badge variant="outline" className="text-xs font-normal">{post.course_name}</Badge>
              <span className="text-sm font-medium text-slate-500">{post.author.name}</span>
              {post.author.role === 'teacher' && <Badge className="bg-primary/10 text-primary border-primary/25 text-[10px]"><UiLabel>教师</UiLabel></Badge>}
              {post.author.role === 'student' && <Badge className="bg-slate-100 text-slate-600 border-slate-200 text-[10px]"><UiLabel>学生</UiLabel></Badge>}
              <span className="text-xs text-muted-foreground">{fmtTime(post.created_at)}</span>
            </div>
            {post.can_delete && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-red-600 shrink-0" disabled={deleting}>
                    {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} <UiLabel>删除</UiLabel>
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle><UiLabel>确认删除该帖子？</UiLabel></AlertDialogTitle>
                    <AlertDialogDescription>
                      <UiLabel>删除后该帖子及其下所有回复将一并删除且不可恢复。请确认是否继续。</UiLabel>
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel><UiLabel>取消</UiLabel></AlertDialogCancel>
                    <AlertDialogAction onClick={handleDeletePost} disabled={deleting}><UiLabel>确认删除</UiLabel></AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
          <h2 className="text-xl font-bold mt-3">{post.title}</h2>
          <p className="text-sm leading-relaxed text-slate-700 mt-3 whitespace-pre-wrap break-words">{post.content}</p>
          <div className="flex items-center gap-4 mt-4 pt-3 border-t border-slate-100">
            <button
              onClick={() => handleLike('post', post.id)}
              className={`inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg border transition-colors ${post.liked ? 'bg-primary/10 text-primary border-primary/25' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'}`}
            >
              <ThumbsUp className={`w-4 h-4 ${post.liked ? 'fill-violet-500 text-primary' : ''}`} /> {post.like_count} <UiLabel>赞</UiLabel>
            </button>
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <MessageSquare className="w-4 h-4" /> {post.reply_count} <UiLabel>回复</UiLabel>
            </span>
          </div>
        </CardContent>
      </Card>

      <DiscussionReplyForm replyText={replyText} setReplyText={setReplyText} replying={replying} handleReply={handleReply} />

      <div className="space-y-3">
        {replies.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground py-6"><UiLabel>还没有回复，来抢首评吧</UiLabel></p>
        ) : (
          replies.map((r) => (
            <Card key={r.id} className="py-0">
              <CardContent className="p-4">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-slate-600">{r.author.name}</span>
                  {r.author.role === 'teacher' && <Badge className="bg-primary/10 text-primary border-primary/25 text-[10px]"><UiLabel>教师</UiLabel></Badge>}
                  <span className="text-xs text-muted-foreground">{fmtTime(r.created_at)}</span>
                </div>
                <p className="text-sm text-slate-700 mt-2 whitespace-pre-wrap break-words">{r.content}</p>
                <div className="flex items-center gap-1 mt-2 pt-2 border-t border-slate-50">
                  <button
                    onClick={() => handleLike('reply', r.id)}
                    className={`inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-md transition-colors ${r.liked ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-slate-100'}`}
                  >
                    <ThumbsUp className={`w-3.5 h-3.5 ${r.liked ? 'fill-violet-500 text-primary' : ''}`} /> {r.like_count}
                  </button>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}