import Image from 'next/image';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function StudyBanner({children,className}:{children:ReactNode;className?:string}) {
  return <section className={cn('relative isolate flex aspect-[2/1] max-[374px]:aspect-[1.8/1] w-full items-center overflow-hidden rounded-[22px] bg-[#d6f7f3] px-[6%] text-[#004d42] shadow-[0_6px_18px_rgb(10_102_86/8%)] md:rounded-[26px]',className)}>
    <Image fill priority src="/study-banner.png" alt="" sizes="(max-width: 767px) 100vw, 640px" className="-z-10 object-cover"/>
    <div className="w-full min-w-0">{children}</div>
  </section>;
}
