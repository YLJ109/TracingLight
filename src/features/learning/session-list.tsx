import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { Button } from '@/components/ui/button';
import { SearchField } from '@/components/ui/workspace';
import { Check, MessageCircle, Pencil, Plus, Trash2, X } from 'lucide-react';

export interface SessionItem {
  id: number;
  title: string;
  updated_at?: string | null;
  message_count?: number;
}

interface SessionProps {
  sessions:SessionItem[]; activeId:number|null; loading:boolean; loadingSessions:boolean; historyError:boolean;
  sessionQuery:string; setSessionQuery:(s:string)=>void;
  editingId:number|null; setEditingId:(id:number|null)=>void; editTitle:string; setEditTitle:(s:string)=>void;
  createSession:()=>void; loadSessions:(id:false)=>void; saveRename:()=>void;
  switchSession:(id:number)=>void; deleteSession:(id:number)=>void;
}

export function SessionList({sessions,activeId,loading,loadingSessions,historyError,sessionQuery,setSessionQuery,
  editingId,setEditingId,editTitle,setEditTitle,createSession,loadSessions,saveRename,switchSession,deleteSession}:SessionProps) {
  const uiText=useUiText();
  const visibleSessions=sessions.filter(s=>(s.title||'新的对话').toLowerCase().includes(sessionQuery.trim().toLowerCase()));
  return (
    <>
      <Button className="w-full max-md:min-h-11" onClick={createSession} disabled={loading}><Plus/><UiLabel>新对话</UiLabel></Button>
      <SearchField className="mt-3 w-full bg-card" value={sessionQuery} onChange={e=>setSessionQuery(e.target.value)} placeholder={uiText("搜索对话标题")}/>
      <div className="flex-1 overflow-y-auto space-y-1 min-h-0 mt-3 max-md:[&_button]:min-h-11 max-md:[&_button]:min-w-11">
        {loadingSessions && <p className="text-xs text-muted-foreground p-2"><UiLabel>加载中...</UiLabel></p>}
        {historyError && <Button variant="outline" onClick={()=>loadSessions(false)}><UiLabel>重新加载对话</UiLabel></Button>}
        {!historyError && !loadingSessions && !visibleSessions.length && <p className="p-3 text-sm text-muted-foreground"><UiLabel>{sessions.length?'没有匹配的对话':'暂无历史对话'}</UiLabel></p>}
        {visibleSessions.map((s) => (
          <div
            key={s.id}
            className={`group flex items-center gap-1 px-2 py-2 max-md:py-0 rounded-lg text-sm transition-colors ${
              s.id === activeId
                ? 'bg-primary/10 text-primary font-medium'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            {editingId === s.id ? (
              <>
                <input
                  aria-label={uiText("对话标题")} autoFocus
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) saveRename(); if (e.key === 'Escape') setEditingId(null); }}
                  className="flex-1 min-w-0 text-sm border-b border-primary/25 bg-transparent outline-none"
                  onClick={(e) => e.stopPropagation()}
                />
                <button aria-label={uiText("保存对话标题")} onClick={(e) => { e.stopPropagation(); saveRename(); }} className="text-green-600"><Check className="w-3.5 h-3.5" /></button>
                <button aria-label={uiText("取消重命名")} onClick={(e) => { e.stopPropagation(); setEditingId(null); }} className="text-muted-foreground"><X className="w-3.5 h-3.5" /></button>
              </>
            ) : (
              <>
                <button aria-current={activeId===s.id} className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={()=>switchSession(s.id)}>
                  <MessageCircle className="size-4 shrink-0"/><span className="truncate">{s.title || <UiLabel>新的对话</UiLabel>}</span>
                </button>
                <span className="flex items-center gap-1 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                  <button
                    onClick={(e) => { e.stopPropagation(); setEditingId(s.id); setEditTitle(s.title || ''); }}
                    className="p-1 rounded hover:bg-slate-200 text-slate-500"
                    title={uiText("重命名")}
                  ><Pencil className="w-3.5 h-3.5" /></button>
                  <button
                    onClick={(e) => { e.stopPropagation(); deleteSession(s.id); }}
                    className="p-1 rounded hover:bg-red-100 text-slate-500 hover:text-red-600"
                    title={uiText("删除")}
                  ><Trash2 className="w-3.5 h-3.5" /></button>
                </span>
              </>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
