import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { Button } from '@/components/ui/button';
import Image from 'next/image';
import type { RefObject } from 'react';
import { ArrowUp, PlusCircle, Send, Paperclip, FileText, X } from 'lucide-react';
import { MAX_PENDING, type Attach } from './assistant-attachments';

interface Props {
  inputRef:RefObject<HTMLTextAreaElement|null>; fileRef:RefObject<HTMLInputElement|null>;
  loading:boolean; readingFiles:boolean; receiving:boolean; disabled:boolean;
  input:string; setInput:(text:string)=>void; pending:Attach[];
  send:(text:string)=>void; stop:()=>void; handleAttach:(files:FileList|null)=>void; removePending:(i:number)=>void;
}

export function AssistantComposer({inputRef,fileRef,loading,readingFiles,receiving,disabled,input,setInput,
  pending,send,stop,handleAttach,removePending}:Props) {
  const uiText=useUiText();
  return <div className="shrink-0 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] md:px-5 md:pb-5">
    <fieldset disabled={disabled} className="mx-auto min-w-0 max-w-3xl border bg-card focus-within:border-primary/50 max-md:grid max-md:grid-flow-row-dense max-md:grid-cols-[auto_minmax(0,1fr)_auto] max-md:items-end max-md:gap-x-1 max-md:rounded-[28px] max-md:p-1.5 max-md:shadow-[0_3px_18px_rgb(19_52_56/8%)] md:rounded-xl md:p-3 md:shadow-xs md:focus-within:ring-2 md:focus-within:ring-primary/10">
          {pending.length > 0 && (
            <div className="mb-2 flex gap-2 max-md:col-span-full max-md:overflow-x-auto max-md:p-1 md:flex-wrap">
              {pending.map((a, i) => (
                <span key={i} className="flex items-center gap-2 rounded-lg bg-slate-100 border border-border pl-1.5 pr-1 py-1 text-xs text-slate-700 max-w-[200px] shrink-0">
                  {a.type === 'image' && a.dataUrl ? (
                    <Image unoptimized width={28} height={28} src={a.dataUrl} alt={a.name} className="w-7 h-7 rounded object-cover bg-slate-200 shrink-0" />
                  ) : (
                    <span className="w-7 h-7 rounded flex items-center justify-center bg-slate-200 text-slate-500 shrink-0"><FileText className="w-3.5 h-3.5" /></span>
                  )}
                  <span className="truncate shrink">{a.name}</span>
                  <button onClick={() => removePending(i)} className="shrink-0 p-0.5 rounded-full hover:bg-slate-200 text-muted-foreground hover:text-slate-600 max-md:grid max-md:size-11 max-md:place-items-center" aria-label={uiText("移除附件")}><X className="w-3 h-3" /></button>
                </span>
              ))}
            </div>
          )}
            <textarea rows={1} ref={inputRef} value={input} aria-label={uiText("课程问题")}
              onChange={e=>setInput(e.target.value)}
              onKeyDown={e=>{
                if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              maxLength={4000} placeholder={uiText("输入课程问题…")}
              className="block min-w-0 w-full resize-none bg-transparent leading-6 outline-none [field-sizing:content] max-md:col-start-2 max-md:max-h-[min(7.25rem,30dvh)] max-md:min-h-11 max-md:py-2.5 max-md:text-base md:max-h-32 md:min-h-12 md:text-sm"
              disabled={loading}/>
          <div className="contents md:mt-2 md:flex md:items-center md:gap-2">
            <input
              ref={fileRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,image/gif,.txt,.md,.json,.csv,.log,.yml,.yaml,.xml,.sql,.py,.js,.ts,.jsx,.tsx,.java,.c,.cpp,.h,.hpp,.css,.html,.htm,.sh,.bash,.go,.rs,.php,.rb,.toml,.ini"
              className="hidden"
              onChange={(e) => handleAttach(e.target.files)}
            />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={loading || readingFiles || pending.length >= MAX_PENDING}
              className="shrink-0 size-9 max-md:col-start-1 max-md:size-11 rounded-lg md:border md:border-border text-muted-foreground hover:text-primary hover:border-primary/25 disabled:opacity-40 flex items-center justify-center transition-colors"
              aria-label={uiText("上传附件")} title={uiText("上传图片或文本文件")}
            >
              <PlusCircle className="size-6 md:hidden" strokeWidth={1.7}/><Paperclip className="hidden size-4 md:block" />
            </button>
            <span className="mr-auto hidden text-xs text-muted-foreground md:inline"><UiLabel>{readingFiles?'读取附件中…':'Enter 发送 · Shift + Enter 换行'}</UiLabel></span>
            <span className="hidden text-xs tabular-nums text-muted-foreground md:inline">{input.length} / 4000</span>
            {loading?<Button variant="outline" className="max-md:h-11 max-md:rounded-full" disabled={!receiving} onClick={stop}><UiLabel>{receiving?"停止":"准备中…"}</UiLabel></Button>:
              <Button aria-label={uiText("发送问题")} className="max-md:size-11 max-md:rounded-full max-md:disabled:bg-muted max-md:disabled:text-muted-foreground max-md:disabled:opacity-100" disabled={readingFiles || disabled || (!input.trim() && !pending.length)} onClick={()=>send(input)}>
                <ArrowUp className="size-5 md:hidden"/><Send className="hidden md:block"/><span className="hidden md:inline"><UiLabel>发送</UiLabel></span>
              </Button>}
            {(readingFiles || input.length>=3600) && <span role="status" className="col-span-full pb-1 text-center text-xs tabular-nums text-muted-foreground md:hidden">
              <UiLabel>{readingFiles?'读取附件中…':input.length+' / 4000'}</UiLabel>
            </span>}
          </div>
    </fieldset>
  </div>;
}
