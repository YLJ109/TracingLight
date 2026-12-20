'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { CourseContext } from '@/components/course-context';
import { SearchField, Toolbar, Pager } from '@/components/ui/workspace';
import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '@/lib/api-fetch';
import { toast } from 'sonner';
import { Star, Trash2, BookOpen, Loader2, Save, Library, Plus, Upload, X } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

// 材料类型 → 中文标签（与 schema 注释一致：video / document / slide）
const TYPE_LABEL: Record<string, string> = {
  video: '视频',
  document: '文档',
  slide: '课件',
};

interface Material {
  id: number;
  title: string;
  type: string;
  content: string | null;
  url?: string | null;
  chapter: string | null;
  is_required: boolean;
}

/** 本地可编辑状态：标题 + 必学标记 */
interface EditState {
  title: string;
  is_required: boolean;
  dirty: boolean;
}

export default function TeacherMaterialsPage() {
  return <CourseContext view={CourseView}/>;
}

function CourseView({initialCourse}:{initialCourse:string}) {
  const uiText=useUiText();
  const [courses, setCourses] = useState<Array<{ id: number; name: string }>>([]);
  const [courseId, setCourseId] = useState<string>(initialCourse);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [edits, setEdits] = useState<Record<number, EditState>>({});
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [loadingMaterials, setLoadingMaterials] = useState(false);
  const [saving, setSaving] = useState(false);

  // 新增材料弹窗状态
  const [addOpen, setAddOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addFile, setAddFile] = useState<File | null>(null);
  const [addForm, setAddForm] = useState({
    title: '',
    type: 'video',
    chapter: '',
    is_required: false,
    url: '',
  });

  const [retry,setRetry]=useState(0);
  const [failed,setFailed]=useState(false);
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(1);
  const [preview,setPreview]=useState<Material|null>(null);
  const [deleting,setDeleting]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    setLoadingCourses(true);
    setFailed(false);
    apiFetch('/api/teacher/courses',{signal:controller.signal})
      .then(r=>r.json())
      .then(json=>{
        if(controller.signal.aborted) return;
        if(!json.success || !Array.isArray(json.data)) throw new Error();
        setCourses(json.data);
        setCourseId(current=>current || String(json.data[0]?.id??''));
      })
      .catch(()=>{if(!controller.signal.aborted) setFailed(true);})
      .finally(()=>{if(!controller.signal.aborted) setLoadingCourses(false);});
    return ()=>controller.abort();
  },[retry]);

  useEffect(()=>{
    if(!courseId) return;
    const controller=new AbortController();
    setLoadingMaterials(true);
    setFailed(false);
    setEdits({});
    setMaterials([]);
    apiFetch('/api/teacher/materials?course_id='+courseId,{signal:controller.signal})
      .then(r=>r.json())
      .then(json=>{
        if(controller.signal.aborted) return;
        if(!json.success) throw new Error();
        setMaterials(json.data);
        setEdits(Object.fromEntries((json.data as Material[]).map(m=>[m.id,{title:m.title,is_required:m.is_required,dirty:false}])));
      })
      .catch(()=>{if(!controller.signal.aborted)setFailed(true);})
      .finally(()=>{if(!controller.signal.aborted)setLoadingMaterials(false);});
    return ()=>controller.abort();
  },[courseId,retry]);

  const selectedCourseName = useMemo(
    () => courses.find((c) => String(c.id) === courseId)?.name ?? '',
    [courses, courseId],
  );

  const hasDirty = Object.values(edits).some((e) => e.dirty);

  // 更新某条材料的本地状态并标记脏
  const updateEdit = (id: number, patch: Partial<Pick<EditState, 'title' | 'is_required'>>) => {
    setEdits((prev) => {
      const cur = prev[id];
      if (!cur) return prev;
      return { ...prev, [id]: { ...cur, ...patch, dirty: true } };
    });
  };

  // 「保存」：把当前所有脏数据批量提交到后端
  const handleSave = async () => {
    const items = materials
      .map((m) => ({ m, e: edits[m.id] }))
      .filter(({ e }) => e && e.dirty)
      .map(({ m, e }) => ({ id: m.id, title: e.title, is_required: e.is_required }));

    if (items.length === 0) return;
    setSaving(true);
    try {
      const res = await apiFetch('/api/teacher/materials', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(localMessage(`已保存 ${items.length} 项修改`));
        setEdits((prev) => {
          const next = { ...prev };
          for (const it of items) {
            const cur = next[it.id];
            if (cur) next[it.id] = { ...cur, dirty: false };
          }
          return next;
        });
      } else {
        toast.error(localMessage(json.error || '保存失败'));
      }
    } catch {
      toast.error(localMessage('网络异常，保存失败'));
    } finally {
      setSaving(false);
    }
  };

  // 删除单条材料
  const handleDelete = async (id: number) => {
    setDeleting(true);
    try {
      const res = await apiFetch(`/api/teacher/materials?id=${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        setMaterials((prev) => prev.filter((m) => m.id !== id));
        setEdits((prev) => { const next = { ...prev }; delete next[id]; return next; });
        toast.success(localMessage('已删除该材料'));
      } else {
        toast.error(localMessage(json.error || '删除失败'));
      }
    } catch {
      toast.error(localMessage('网络异常，删除失败'));
    } finally { setDeleting(false); }
  };

  // 新增材料：可选上传文件，再 POST 创建记录
  const handleAdd = async () => {
    const title = addForm.title.trim();
    if (!title) { toast.error(localMessage('请输入材料标题')); return; }

    let url = addForm.url.trim() || '';
    setAdding(true);
    try {
      if (!url && addFile) {
        const fd = new FormData();
        fd.append('files', addFile);
        const upRes = await apiFetch('/api/teacher/materials/upload', { method: 'POST', body: fd });
        const upJson = await upRes.json();
        if (upJson.success && upJson.data?.path) {
          url = '/' + String(upJson.data.path);
        } else {
          toast.error(localMessage(upJson.error || '文件上传失败'));
          setAdding(false);
          return;
        }
      }

      const res = await apiFetch('/api/teacher/materials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          course_id: Number(courseId),
          title,
          type: addForm.type,
          chapter: addForm.chapter.trim() || undefined,
          url: url || undefined,
          is_required: addForm.is_required,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setPage(1);
        setQuery('');
        setMaterials(prev=>[json.data,...prev]);
        setEdits((prev) => ({
          ...prev,
          [json.data.id]: { title: json.data.title, is_required: json.data.is_required, dirty: false },
        }));
        setAddOpen(false);
        setAddForm({ title: '', type: 'video', chapter: '', is_required: false, url: '' });
        setAddFile(null);
        toast.success(localMessage('材料添加成功'));
      } else {
        toast.error(localMessage(json.error || '添加失败'));
      }
    } catch {
      toast.error(localMessage('网络异常，添加失败'));
    } finally {
      setAdding(false);
    }
  };

  const filtered=materials.filter(m=>[m.title,m.chapter].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const current=Math.min(page,Math.ceil(filtered.length/12)||1);
  const busy=saving || adding || deleting;
  return (
    <div className="space-y-4">
      <Toolbar className="max-md:grid max-md:grid-cols-2 max-md:[&_button]:min-h-11 max-md:[&_input]:h-11">
        <Select value={courseId} onValueChange={value=>{
          if(hasDirty && !window.confirm(localMessage('切换课程会放弃未保存的修改，继续吗？'))) return;
          setQuery('');
          setPage(1);
          setCourseId(value);
        }} disabled={loadingCourses || busy}>
            <SelectTrigger className="w-full max-md:col-span-2 md:w-60">
              <SelectValue placeholder={loadingCourses ? '加载课程中...' : '请选择课程'} />
            </SelectTrigger>
            <SelectContent>
              {courses.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        <SearchField className="max-md:w-full max-md:col-span-2" placeholder={uiText("搜索材料标题或章节")} value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/>
        {query && <Button variant="ghost" onClick={()=>{setQuery('');setPage(1);}}><UiLabel>重置</UiLabel></Button>}
        <span className="ml-auto text-sm text-muted-foreground max-md:empty:hidden max-md:col-end-3"><UiLabel>{hasDirty?'有未保存的修改':''}</UiLabel></span>
          <Button variant="outline" onClick={() => setAddOpen(true)} disabled={!courseId || busy || loadingMaterials || failed} className="gap-1.5 max-md:col-start-1">
            <Plus className="w-4 h-4" /> <UiLabel>添加材料</UiLabel>
          </Button>
          <Button onClick={handleSave} disabled={!hasDirty || busy} className="gap-1.5">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <UiLabel>保存修改</UiLabel>
          </Button>
      </Toolbar>
      {failed ? <p role="alert"><UiLabel>加载失败</UiLabel> <Button onClick={()=>setRetry(v=>v+1)}><UiLabel>重试</UiLabel></Button></p>:
        !courseId ? <p className="py-10 text-center"><UiLabel>{loadingCourses?'正在加载课程…':'暂无授课课程'}</UiLabel></p>:
        <Card className="gap-0 py-0">
          <CardHeader className="border-b py-3">
            <CardTitle className="text-base">{selectedCourseName} · {filtered.length} <UiLabel>份材料</UiLabel></CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            {loadingMaterials ? (
              <div className="flex items-center justify-center py-10 text-muted-foreground">
                <Loader2 className="w-5 h-5 animate-spin mr-2" /> <UiLabel>加载中...</UiLabel>
              </div>
            ) : !filtered.length ? (
              <p className="py-10 text-center text-sm text-muted-foreground"><UiLabel>{query?'没有匹配的材料':'这门课还没有材料，可点击添加材料。'}</UiLabel></p>
            ) : (
              <div className="divide-y">
                {filtered.slice((current-1)*12,current*12).map(m=>{
                  const edit = edits[m.id];
                  if (!edit) return null;
                  return (
                    <div
                      key={m.id}
                    className="flex flex-wrap items-center gap-3 px-4 py-3 max-sm:gap-2 max-sm:[&_button:not([role=switch])]:min-h-11">
                    <Input aria-label={uiText("材料标题")} disabled={busy} maxLength={200}
                        value={edit.title}
                        onChange={(e) => updateEdit(m.id, { title: e.target.value })}
                    className="min-w-0 flex-1 max-sm:basis-full max-sm:h-11 sm:min-w-40"
                        placeholder={uiText("材料标题")}
                      />
                      {m.chapter && (
                        <Badge variant="outline" className="max-w-full whitespace-normal break-all text-[11px]">
                          {m.chapter}
                        </Badge>
                      )}
                      <Badge variant="secondary" className="shrink-0 text-[11px]">
                        {TYPE_LABEL[m.type] || m.type}
                      </Badge>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Star className={`w-4 h-4 ${edit.is_required ? 'text-amber-400 fill-amber-400' : 'text-slate-300'}`} />
                        <span className="text-xs text-slate-500"><UiLabel>{edit.is_required ? '必学' : '选学'}</UiLabel></span>
                        <Switch
                        disabled={busy}
                          checked={edit.is_required}
                          onCheckedChange={(v) => updateEdit(m.id, { is_required: v })}
                          aria-label={uiText("必学标记")}
                        />
                      </div>
                    <Button variant="ghost" size="sm" className="max-sm:ml-auto" onClick={()=>setPreview(m)}><UiLabel>预览</UiLabel></Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-muted-foreground hover:text-red-600 hover:bg-red-50 shrink-0"
                          disabled={busy}
                            title={uiText("删除该材料")}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle><UiLabel>删除该材料？</UiLabel></AlertDialogTitle>
                            <AlertDialogDescription>
                              <UiLabel>将删除「</UiLabel>{edit.title}<UiLabel>」及其关联的学生学习记录，此操作不可撤销。</UiLabel>
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel><UiLabel>取消</UiLabel></AlertDialogCancel>
                            <AlertDialogAction
                              className="bg-red-600 hover:bg-red-700"
                              onClick={() => handleDelete(m.id)}
                            >
                              <UiLabel>确认删除</UiLabel>
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      }
      {filtered.length>12 && <Pager total={filtered.length} size={12} page={current} onChange={setPage}/>}
      <Dialog open={!!preview} onOpenChange={v=>{if(!v)setPreview(null);}}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{preview?.title}</DialogTitle>
            <DialogDescription>{selectedCourseName} · <UiLabel>{preview?.chapter || '未设置章节'}</UiLabel></DialogDescription>
          </DialogHeader>
          <p className="whitespace-pre-wrap break-words text-sm leading-6">{preview?.content || <UiLabel>未提供文字内容</UiLabel>}</p>
          {preview?.url && /^(https?:[\/]{2}|\/(?![\/\\]))/i.test(preview.url) &&
            <Button asChild variant="outline"><a href={preview.url} target="_blank" rel="noopener noreferrer"><UiLabel>打开材料文件</UiLabel></a></Button>}
        </DialogContent>
      </Dialog>

      {/* 新增材料弹窗 */}
      <Dialog open={addOpen} onOpenChange={(o) => { if (!adding) setAddOpen(o); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="w-5 h-5 text-primary" /> <UiLabel>添加学习材料</UiLabel>
            </DialogTitle>
            <DialogDescription><UiLabel>为当前课程新增一条学习材料记录（可选上传文件）。</UiLabel></DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label><UiLabel>材料标题</UiLabel></Label>
              <Input
                value={addForm.title}
                onChange={(e) => setAddForm({ ...addForm, title: e.target.value })}
                placeholder={uiText("例如：微视频1")}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label><UiLabel>材料类型</UiLabel></Label>
                <Select value={addForm.type} onValueChange={(v) => setAddForm({ ...addForm, type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="video"><UiLabel>视频</UiLabel></SelectItem>
                    <SelectItem value="document"><UiLabel>文档</UiLabel></SelectItem>
                    <SelectItem value="slide"><UiLabel>课件</UiLabel></SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label><UiLabel>章节</UiLabel></Label>
                <Input
                  value={addForm.chapter}
                  onChange={(e) => setAddForm({ ...addForm, chapter: e.target.value })}
                  placeholder={uiText("例如：第1章 语法基础")}
                />
              </div>
            </div>
            {addForm.type === 'video' && (
              <div className="space-y-1.5">
                <Label><UiLabel>视频链接（推荐哔哩哔哩链接）</UiLabel></Label>
                <Input
                  value={addForm.url}
                  onChange={(e) => setAddForm({ ...addForm, url: e.target.value })}
                  placeholder={uiText("例如：https://www.bilibili.com/video/BV1c4411e77t")}
                />
                <p className="text-xs text-muted-foreground"><UiLabel>粘贴B站视频链接会自动解析为内嵌播放器；留空+上传文件使用站内直链播放</UiLabel></p>
              </div>
            )}
            <div className="space-y-1.5">
              <Label><UiLabel>{addForm.type === 'video' ? '上传本地视频文件（可选）' : '上传文件（可选）'}</UiLabel></Label>
              <label className="flex items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2.5 cursor-pointer hover:bg-slate-50">
                <Upload className="w-4 h-4 text-muted-foreground shrink-0" />
                <span className="text-sm text-slate-500 truncate">
                  {addFile ? addFile.name : <UiLabel>点击选择文件（视频/文档/课件，≤20MB）</UiLabel>}
                </span>
                <input
                  type="file"
                  className="hidden"
                  onChange={(e) => setAddFile(e.target.files?.[0] ?? null)}
                />
                {addFile && (
                  <button
                    type="button"
                    onClick={(e) => { e.preventDefault(); setAddFile(null); }}
                    className="text-muted-foreground hover:text-red-600 ml-auto shrink-0"
                    aria-label={uiText("移除文件")}
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </label>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
              <div className="flex items-center gap-1.5">
                <Star className={`w-4 h-4 ${addForm.is_required ? 'text-amber-400 fill-amber-400' : 'text-slate-300'}`} />
                <span className="text-sm text-slate-600"><UiLabel>{addForm.is_required ? '必学' : '选学'}</UiLabel></span>
              </div>
              <Switch
                checked={addForm.is_required}
                onCheckedChange={(v) => setAddForm({ ...addForm, is_required: v })}
                aria-label={uiText("必学标记")}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)} disabled={adding}><UiLabel>取消</UiLabel></Button>
            <Button onClick={handleAdd} disabled={adding} className="gap-1.5">
              {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <UiLabel>确认添加</UiLabel>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}