'use client';

import * as Select from '@radix-ui/react-select';
import { Check, ChevronDown, Languages, Loader2 } from 'lucide-react';
import { languages, type Locale } from './catalog';
import { useLocale } from './locale';

function LanguageSwitcher() {
  const {locale,select,busy}=useLocale();
  const language=languages[locale];
  const Icon=busy?Loader2:Languages;
  return <div data-locale-switcher="" className="relative w-fit shrink-0 rounded-xl bg-muted/60">
    <Select.Root value={locale} onValueChange={select}>
      <Select.Trigger type="button" aria-label={language.menu} title={language.menu}
        className="inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-medium transition-colors hover:bg-accent outline-none focus-visible:outline-2 focus-visible:outline-primary">
        <Icon className={busy?'size-5 animate-spin':'size-5'}/>
        <bdi dir={language.dir} className="hidden sm:inline">{language.short}</bdi>
        <ChevronDown className="hidden size-3.5 opacity-60 sm:block"/>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content data-locale-menu="" position="popper" align="end" sideOffset={6} collisionPadding={10}
          className="z-[220] w-56 overflow-y-auto rounded-2xl border bg-popover p-1.5 text-popover-foreground shadow-xl outline-none"
          style={{maxHeight:'var(--radix-select-content-available-height)'}}>
          <Select.Viewport>
            {Object.entries(languages).map(([code,item])=><Select.Item key={code} value={code} textValue={item.name}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5 outline-none data-[highlighted]:bg-muted data-[state=checked]:bg-accent data-[state=checked]:text-primary">
              <Select.ItemText><span lang={code} dir={item.dir}>{item.name}</span></Select.ItemText>
              <Select.ItemIndicator className="ms-auto"><Check className="size-4"/></Select.ItemIndicator>
            </Select.Item>)}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>

  </div>;
}


const copy:Record<Locale,[string,string,string]>={
  'zh-CN':['个人设置','界面语言','同步失败，点击重试'],
  en:['Personal settings','Interface language','Sync failed. Retry'],
  ug:['شەخسىي تەڭشەك','كۆرۈنمە تىلى','ماسقەدەملەش مەغلۇپ بولدى، قايتا سىناڭ'],
  bo:['སྒེར་གྱི་སྒྲིག་འགོད།','འཆར་ངོས་ཀྱི་སྐད་ཡིག','ཉར་མ་ཐུབ། བསྐྱར་དུ་ཚོད་ལྟ་གནང་།'],
  'mn-Mong':['ᠬᠤᠪᠢ ᠶᠢᠨ ᠲᠣᠬᠢᠷᠠᠭᠤᠯᠭ᠎ᠠ','ᠳᠡᠯᠭᠡᠴᠡ ᠶᠢᠨ ᠬᠡᠯᠡ','ᠳᠠᠬᠢᠨ ᠲᠤᠷᠰᠢᠬᠤ'],
  ko:['개인 설정','화면 언어','저장 실패. 다시 시도'],
};

export function LanguagePreference(){
  const {locale,select,unsaved,failed}=useLocale();
  const [title,label]=copy[locale];
  return <section data-language-preference="" aria-label={title} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border bg-card px-4 py-3 text-card-foreground">
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 [overflow-wrap:anywhere]">
      <h2 className="font-semibold">{title}</h2>
      <span className="text-sm text-muted-foreground">{label}</span>
    </div>
    <div className="flex items-center gap-1">
      <bdi dir={languages[locale].dir} className="text-sm font-medium sm:hidden">{languages[locale].short}</bdi>
      <LanguageSwitcher/>
    </div>
    {unsaved && <button type="button" onClick={()=>select(locale)}
      className="col-span-2 min-h-11 rounded-lg border bg-card px-3 py-2 text-start text-sm text-destructive [overflow-wrap:anywhere]">
      {copy[locale][2]}
    </button>}
    {failed && <span role="alert" className="col-span-2 text-sm text-destructive [overflow-wrap:anywhere]">
      语言加载失败，请重试 · Retry
    </span>}
  </section>;
}
