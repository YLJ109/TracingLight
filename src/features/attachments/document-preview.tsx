'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FileText, Loader2, PanelsTopLeft } from 'lucide-react';
import { Label as UiLabel } from '@/i18n/locale';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableRow } from '@/components/ui/table';
import type { DocumentBlock, DocumentPreviewData } from '@/lib/file-extract';

const prefix='/api/assignment-attachments/';
const privatePath=/^\/api\/assignment-attachments\/[1-9]\d*-[a-f0-9]{32}\.[a-z0-9]+$/;
const publicPath=/^\/uploads\/[\w./-]+$/;
const outlineTypes=new Set(['docx','pdf','xlsx','pptx','txt','md','csv']);
const textTypes=/^(txt|md|csv|json|xml|html?|log|py|java|[cm]?js|tsx?|sql|c|cpp|css|ya?ml)$/;
type Mode='original'|'reader';

function ReportSections({ blocks }: { blocks: DocumentBlock[] }) {
  const sections: { heading: string; content: DocumentBlock[] }[]=[];
  let section: typeof sections[number] | undefined;
  for (const block of blocks) {
    if (block.heading) {
      section={heading:block.heading,content:[]};
      sections.push(section);
    } else if (block.text?.trim() || block.rows?.length) {
      if (!section) {
        section={heading:'报告正文',content:[]};
        sections.push(section);
      }
      section.content.push(block);
    }
  }
  return <div className="space-y-3">
    {sections.map((part,i)=><section key={i} className="rounded-xl border bg-card p-4 sm:p-5">
      <h4 className="mb-2 flex gap-3 font-semibold text-foreground"><span className="tabular-nums text-primary">{String(i+1).padStart(2,'0')}</span><UiLabel>{part.heading}</UiLabel></h4>
      <div className="space-y-3">{part.content.map((block,j)=>block.rows ?
        <Table key={j} containerClassName="max-h-none" className="border-collapse text-left text-sm leading-6">
            <TableBody>{block.rows.map((row,k)=>{
              const field=row.length===2&&/[:：]\s*$/.test(row[0]);
              return <TableRow key={k}>
                {row.map((cell,l)=>field&&l===0 ?
                  <TableHead key={l} scope="row" className="h-auto w-[clamp(5.5rem,24%,10rem)] whitespace-normal break-words py-1.5 pl-0 pr-3 align-top">{cell}</TableHead> :
                  <TableCell key={l} className={`min-w-20 break-words py-1.5 pl-0 pr-3 align-top ${field?'whitespace-normal':'whitespace-pre-wrap'}`}>{cell}</TableCell>)}
              </TableRow>;
            })}</TableBody>
        </Table> :
        <p key={j} className="whitespace-pre-wrap break-words text-sm leading-7 text-foreground/85">{block.text}</p>)}</div>
    </section>)}
  </div>;
}

function PdfPages({url,file}:{url:string;file:string}) {
  const [page,setPage]=useState(1);
  const [total,setTotal]=useState(1);
  const [image,setImage]=useState('');
  const [error,setError]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    let objectUrl='';
    setImage('');setError(false);
    fetch(url+'?page='+page,{signal:controller.signal}).then(async response=>{
      if (!response.ok) throw new Error();
      const bytes=await response.blob();
      if (!controller.signal.aborted) {
        objectUrl=URL.createObjectURL(bytes);
        setTotal(Number(response.headers.get('X-Document-Pages'))||1);
        setImage(objectUrl);
      }
    }).catch(()=>{if(!controller.signal.aborted)setError(true);});
    return ()=>{controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[page,retry,url]);
  return <div>
    <div className="mb-3 flex items-center justify-center gap-2">
      <Button size="icon" variant="outline" aria-label="上一页" disabled={page===1} onClick={()=>setPage(n=>n-1)}><ChevronLeft/></Button>
      <span className="min-w-16 text-center text-sm tabular-nums">{page} / {total}</span>
      <Button size="icon" variant="outline" aria-label="下一页" disabled={page>=total} onClick={()=>setPage(n=>n+1)}><ChevronRight/></Button>
    </div>
    {image?<img src={image} alt={file+' · 第 '+page+' 页'} className="mx-auto block w-full max-w-4xl rounded-lg border bg-card"/>:
      error?<div className="space-y-2 py-8 text-center"><p role="status" className="text-sm text-muted-foreground">页面加载失败，请重试或下载原件。</p><Button variant="outline" onClick={()=>setRetry(n=>n+1)}>重试页面</Button></div>:
        <p role="status" className="py-8 text-center text-sm text-muted-foreground">正在读取页面…</p>}
  </div>;
}

export function DocumentPreview({path,name,embedded=false}:{path:string;name?:string;embedded?:boolean}) {
  const url='/'+path.replace(/^\/+/, '');
  if (!privatePath.test(url) && (!publicPath.test(url) || url.includes('..'))) return null;
  return <Preview key={url} url={url} file={name||url.split('/').at(-1)||'附件'} embedded={embedded}/>;
}

function Preview({url,file,embedded}:{url:string;file:string;embedded:boolean}) {
  const id=url.split('/').at(-1);
  const ext=id?.split('.').at(-1)?.toLowerCase()??'';
  const isPrivate=privatePath.test(url);
  const inline=isPrivate?prefix+'preview/'+id:url;
  const canRead=isPrivate&&outlineTypes.has(ext);
  const [mode,setMode]=useState<Mode>('original');
  const [fit,setFit]=useState(true);
  const [attempt,retry]=useState(0);
  const [state,setState]=useState<{ loading?:boolean; error?:string; data?:DocumentPreviewData; text?:string }>({ loading:true });
  const host=useRef<HTMLDivElement>(null);
  const viewport=useRef<HTMLDivElement>(null);
  const paged=ext==='docx'||ext==='pdf';
  const image=/^(png|jpe?g|gif|webp|bmp)$/.test(ext);
  const structured=mode==='reader'||(isPrivate&&(ext==='xlsx'||ext==='pptx'));

  useLayoutEffect(()=>{
    const panel=viewport.current;
    if (!panel) return;
    panel.scrollTo({top:0,left:0,behavior:'instant'});
    if (!paged) return;
    // Reserve the page area before the document loads. Only move the outer
    // scroller on an explicit open/view change, never while the reader scrolls.
    const frame=panel.parentElement;
    if (!frame) return;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    frame.scrollIntoView({block:'nearest',inline:'nearest',behavior:reduced?'instant':'smooth'});
  },[mode,paged]);

  useEffect(()=>{
    const abort=new AbortController();
    const target=host.current;
    setState({loading:true});
    async function load() {
      if (structured) {
        const res=await fetch(prefix+'preview-text/'+id,{signal:abort.signal});
        if (!res.ok) throw new Error();
        const data=await res.json() as DocumentPreviewData;
        if (!data.blocks?.some(b=>b.text?.trim()||b.rows?.length)&&!data.slides?.some(s=>s.texts.length)&&!data.sheets?.some(s=>s.rows.length)) {
          if (!abort.signal.aborted) setState({error:'未提取到可读文本。图片、扫描页和部分文档内容请查看原件。'});
          return;
        }
        if (!abort.signal.aborted) setState({data});
      } else if (ext==='docx'&&target) {
        const res=await fetch(inline,{signal:abort.signal});
        if (!res.ok) throw new Error();
        const buffer=await res.arrayBuffer();
        const {renderAsync}=await import('docx-preview');
        const fragment=document.createElement('div');
        await renderAsync(buffer,fragment,undefined,{className:'tl-docx',breakPages:true,renderAltChunks:false});
        if (!abort.signal.aborted) {
          target.replaceChildren(fragment);
          setState({});
        }
      } else if (textTypes.test(ext)) {
        const res=await fetch(inline,{signal:abort.signal});
        if (!res.ok) throw new Error();
        const text=(await res.text()).slice(0,30000);
        if (!abort.signal.aborted) setState({text});
      } else if (ext==='pdf'||image) {
        if (!abort.signal.aborted) setState({});
      } else {
        setState({error:'此格式请下载原件查看。'});
      }
    }

    void load().catch(()=>{if (!abort.signal.aborted) setState({error:'无法读取附件，请重试或下载原件。'});});
    return ()=>abort.abort();
  },[attempt,mode,structured,id,inline,ext,image]);

  useEffect(()=>{
    const target=host.current;
    if (!target || state.loading || state.error) return;
    const pages=target.querySelectorAll<HTMLElement>('section.tl-docx');
    function resize(){
      const width=target?.clientWidth??0;
      if (!width) return;
      for (const page of pages) page.style.zoom=fit?String(Math.min(1,width/Math.max(1,page.offsetWidth))):'1';
    }
    const observer=new ResizeObserver(resize);
    observer.observe(target);
    resize();
    return ()=>observer.disconnect();
  },[fit,mode,state.loading,state.error]);

  const data=state.data;
  const blocks=data?.blocks??data?.slides?.flatMap(s=>[{heading:'第 '+s.index+' 页',text:undefined},{text:s.texts.join('\n')}])??
    data?.sheets?.filter(s=>s.rows.length).flatMap(s=>[{heading:'工作表 '+s.index},{text:s.rows.map(row=>row.map(c=>c.address+' '+c.value).join('　|　')).join('\n')}])??[];

  return <section className={embedded?"min-w-0 scroll-mt-16 scroll-mb-4 overflow-hidden":"min-w-0 scroll-my-4 overflow-hidden rounded-xl border bg-card"}>
    {!embedded&&<header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
      <div className="flex min-w-0 items-center gap-2 text-sm font-semibold"><FileText className="size-4 shrink-0 text-primary"/><span className="break-all">{file}</span></div>
      <Button asChild variant="outline" size="sm"><a href={isPrivate?url+'?name='+encodeURIComponent(file):url} download={file}><Download className="size-4"/><UiLabel>下载原件</UiLabel></a></Button>
    </header>}
    {canRead&&<div className="flex flex-wrap gap-1 border-b px-3 py-2">
      {([['original','原件预览'],['reader','结构化阅读']] as const).map(([key,label])=>
        <Button key={key} type="button" size="sm" className="max-md:min-h-11" variant={mode===key?'secondary':'ghost'} aria-pressed={mode===key} onClick={()=>setMode(key)}>
          {key==='original'?<FileText/>:<PanelsTopLeft/>}<UiLabel>{label}</UiLabel>
        </Button>)}
      {ext==='docx'&&mode==='original'&&<Button type="button" size="sm" variant="outline"
        className="ml-auto max-md:min-h-11" onClick={()=>setFit(value=>!value)}><UiLabel>{fit?'原始大小':'适合宽度'}</UiLabel></Button>}
    </div>}
    <div ref={viewport} className={`relative isolate min-h-40 min-w-0 overflow-auto overscroll-contain bg-muted/30 p-3 [contain:layout_paint] sm:p-4 ${paged?'h-[min(62dvh,42rem)]':'max-h-[min(62dvh,42rem)]'}`} aria-busy={!!state.loading}>
      {mode==='original'&&ext==='docx'&&<div ref={host} className={'tl-docx-host'+(state.loading||state.error?' hidden':'')}/>}
      {state.loading&&<p role="status" className="flex items-center justify-center gap-2 py-14 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin"/><UiLabel>正在读取附件…</UiLabel></p>}
      {state.error&&<div className="space-y-3 py-8 text-center"><p role="status" className="text-sm text-muted-foreground"><UiLabel>{state.error}</UiLabel></p>
        <Button type="button" variant="outline" size="sm" onClick={()=>retry(n=>n+1)}><UiLabel>重试预览</UiLabel></Button></div>}
      {!state.loading&&!state.error&&mode==='original'&&<>
        {ext==='pdf'&&(isPrivate?<PdfPages url={inline} file={file}/>:<iframe title={file} src={inline} className="h-[66dvh] w-full rounded-lg border bg-card"/>)}
        {image&&<img src={inline} alt={file} className="mx-auto max-h-[66dvh] max-w-full rounded-lg object-contain"/>}
        {state.text!==undefined&&<pre className="whitespace-pre-wrap break-words rounded-lg border bg-card p-4 text-sm">{state.text}</pre>}
        {data?.slides&&<ReportSections blocks={blocks}/>}
        {data?.sheets?.filter(s=>s.rows.length).map(sheet=><section key={sheet.index} className="mb-3 overflow-hidden rounded-lg border bg-card last:mb-0">
          <h4 className="border-b px-3 py-2.5 text-sm font-semibold"><UiLabel>工作表</UiLabel> {sheet.index}</h4>
          <Table containerClassName="max-h-none"><TableBody>
            {sheet.rows.map((row,i)=><TableRow key={i}>{row.map((cell,j)=><TableCell key={j} className="min-w-24 border-r p-2 align-top last:border-0"><span className="block text-xs text-muted-foreground">{cell.address}</span>{cell.value}</TableCell>)}</TableRow>)}
          </TableBody></Table>
        </section>)}
      </>}
      {!state.loading&&!state.error&&mode==='reader'&&<ReportSections blocks={blocks}/>}
    </div>
  </section>;
}
