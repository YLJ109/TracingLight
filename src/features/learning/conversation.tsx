import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { Bot, Check, Copy, FileText, User } from 'lucide-react';
import type { Attach } from './assistant-attachments';
import Image from 'next/image';
import AIMarkdown from '@/components/ai-markdown';
import { toast } from 'sonner';

export interface Msg {
  role: 'user' | 'assistant';
  content: string;
  attachments?: Attach[];
}
const formatSize = (n?: number): string => {
  if (n == null) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
};


export function Conversation({messages}:{messages:Msg[]}) {
  const uiText=useUiText();
  const [copiedId,setCopiedId]=useState<number|null>(null);
  return <div className="mx-auto max-w-3xl space-y-5" role="log">
    {messages.map((m, i) => (
      <div key={i} className={`flex gap-2 sm:gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start max-md:flex-col max-md:gap-1'}`}>
        {m.role === 'assistant' && (
          <div className="w-8 h-8 rounded-lg bg-primary hidden md:flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4 text-white" />
          </div>
        )}
        <div
          data-message-role={m.role}
          className={`min-w-0 max-w-[85%] [overflow-wrap:anywhere] md:max-w-[80%] px-4 py-2.5 rounded-xl text-sm leading-relaxed ${
            m.role === 'user'
              ? 'bg-primary text-primary-foreground rounded-tr-sm whitespace-pre-wrap max-md:rounded-[20px] max-md:bg-accent max-md:text-base max-md:text-foreground'
              : 'w-fit max-md:max-w-full rounded-2xl rounded-ss-md border border-border bg-muted/45 px-4 py-3.5 text-foreground sm:px-5'
          }`}
        >
          {m.role === 'user' ? (
            <div className="space-y-2">
              {m.attachments && m.attachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {m.attachments.map((a, ai) => a.type === 'image' && a.dataUrl ? (
                    <Image unoptimized width={320} height={160} key={ai} src={a.dataUrl} alt={a.name} className="h-auto w-auto max-h-40 max-w-[55vw] rounded-lg object-contain bg-white/10" />
                  ) : (
                    <div key={ai} className="flex items-center gap-1.5 text-xs bg-white/20 rounded-lg px-2 py-1 max-w-full">
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{a.name}</span>
                      {formatSize(a.size) && <span className="opacity-70 shrink-0">{formatSize(a.size)}</span>}
                    </div>
                  ))}
                </div>
              )}
              {m.content && <div className="whitespace-pre-wrap break-words">{m.content}</div>}
            </div>
          ) : (
            m.content ? <AIMarkdown content={m.content} /> : <span role="status" className="text-muted-foreground"><UiLabel>正在回答…</UiLabel></span>
          )}
        </div>
        {m.role === 'assistant' && (
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(m.content);
                setCopiedId(i);
                setTimeout(() => setCopiedId((c) => (c === i ? null : c)), 1600);
              } catch {
                toast.error(localMessage('复制失败'));
              }
            }}
            disabled={!m.content} title={uiText("复制回答")}
            aria-label={uiText('复制回答')}
            className={`self-start mt-1 shrink-0 p-1.5 max-md:mt-0 max-md:grid max-md:size-11 max-md:place-items-center rounded-lg transition-colors ${copiedId === i ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
          >
            {copiedId === i ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        )}
        {m.role === 'user' && (
          <div className="w-8 h-8 rounded-full bg-primary/10 hidden md:flex items-center justify-center shrink-0">
            <User className="w-4 h-4 text-primary" />
          </div>
        )}
      </div>
    ))}
  </div>;
}
