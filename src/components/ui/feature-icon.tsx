import { getImageProps } from 'next/image';
import { cn } from '@/lib/utils';

// Each sprite is keyed by its optical center and square viewport in the original artwork.
const navigation = {
  home:[163,189,233], course:[424,189,261], classroom:[686,190,252], work:[958,182,246],
  exam:[163,459,259], errors:[425,455,244], graph:[689,464,232], compass:[952,454,253],
  trends:[160,724,235], people:[426,725,244], discussion:[684,727,254], folder:[954,727,247],
  bank:[165,979,243], rules:[428,982,239], overview:[688,977,237], monitor:[960,982,244],
  queue:[429,1248,243], org:[162,1247,242], log:[429,1248,243], archive:[683,1252,239], ai:[956,1250,231],
} as const;
const tools = {
  document:[170,192,256], video:[475,194,271], slides:[772,186,272], book:[1086,188,288],
  calendar:[173,490,265], clock:[474,490,270], check:[780,493,256], target:[1084,490,270],
  practice:[163,782,267], medal:[470,778,265], light:[776,779,274], chart:[1080,786,265],
  notification:[159,1071,265], report:[462,1073,275], lock:[762,1069,276], upload:[1076,1079,275],
} as const;
const asset=(src:string)=>getImageProps({src,width:480,height:480,alt:''}).props.src;
const navSource=asset('/navigation-study.png');
const toolsSource=asset('/activity-study.png');
const artwork = {...navigation,...tools};
export type FeatureIconName = keyof typeof artwork;

export function FeatureIcon({name,className}:{name:FeatureIconName;className?:string}) {
  const [x,y,span]=artwork[name];
  const primary=name in navigation;
  return <svg aria-hidden="true" focusable="false" className={cn('inline-block size-6 shrink-0 overflow-hidden align-middle',className)}
    viewBox={[x-span/2,y-span/2,span,span].join(' ')}>
    <image width={primary?1122:1261} height={primary?1402:1247}
      href={primary?navSource:toolsSource}/>
  </svg>;
}
