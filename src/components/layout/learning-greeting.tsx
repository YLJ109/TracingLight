import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useLocale } from '@/i18n/locale';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

interface GreetingProps {
  name: string;
  avatar?: string;
  href: string;
}

export function LearningGreeting({ name, avatar, href }: GreetingProps) {
  const uiText=useUiText();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const {locale} = useLocale();
  const hour = now.getHours();
  const night = hour < 5 || hour >= 18;
  const greeting = night ? '晚上好' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : '下午好';
  const day=now.getDay();
  const date = ['ug','bo','mn-Mong'].includes(locale)
    ? String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0')+' · '+
      uiText(['星期日','星期一','星期二','星期三','星期四','星期五','星期六'][day])
    : new Intl.DateTimeFormat(locale,{month:'short',day:'numeric',weekday:'long'}).format(now);
  const WeatherIcon = night ? Moon : Sun;
  return (
    <Link href={href} title={uiText("个人中心")} className="flex min-w-0 items-center gap-2 rounded-xl sm:gap-3">
      <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-full bg-card text-xl font-semibold text-primary shadow-sm min-[375px]:size-12 md:size-14">
        {avatar ? <img src={avatar} alt="" className="size-full object-cover"/> : name[0]}
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-1 text-base font-bold min-[375px]:text-xl md:text-2xl">
          <span className="truncate"><UiLabel>{greeting}</UiLabel>{locale==='zh-CN'?'，':locale==='ug'?'، ':', '}{name}</span>
          <WeatherIcon aria-hidden className="hidden size-[1em] shrink-0 fill-amber-300 text-amber-400 min-[370px]:block"/>
        </span>
        <time className="mt-0.5 block text-xs text-muted-foreground sm:text-sm" dateTime={now.toISOString()}>
          {date}
        </time>
      </span>
    </Link>
  );
}
