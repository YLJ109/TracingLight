import { getImageProps } from 'next/image';
import { cn } from '@/lib/utils';

// 课程封面共用一张本地图集。视口向内收两个像素，避免相邻插画的边线露出。
const {props:{src}}=getImageProps({src:'/course-study.png',width:640,height:320,alt:''});
const plates = [
  { match:/python|编程|程序设计|开发/i, x:2, y:2, paper:'#c2eeff' },
  { match:/结构|算法|树|网络/i, x:889, y:2, paper:'#b8f6ea' },
  { match:/数据库|数据管理|存储|sql/i, x:2, y:446, paper:'#ffe0cd' },
  { match:/神经|深度|智能|机器学习/i, x:889, y:446, paper:'#dcd6ff' },
];

export function CourseCover({id,name,className}:{id:number;name:string;className?:string}) {
  const {paper,x,y}=plates.find(plate=>plate.match.test(name))??plates[id%2?1:3];
  return <div aria-hidden="true" className={cn('aspect-[2/1] w-full overflow-hidden',className)} style={{backgroundColor:paper}}>
    <svg className="size-full overflow-hidden" viewBox={x+' '+y+' 882 438'} preserveAspectRatio="xMidYMid slice">
      <image href={src} width="1774" height="887"/>
    </svg>
  </div>;
}
