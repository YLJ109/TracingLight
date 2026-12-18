import { between, desc, eq, inArray, sql } from 'drizzle-orm';
import { DEEPSEEK_MODEL, usesDeepSeek } from '@/lib/ai/provider';
import { AIServiceError } from '@/lib/ai/contracts';
import { getDb } from '@/storage/database/db';
import type { ServerUser } from '@/lib/server-auth';
import { modelUsage, modelUsageContext, course, user, systemConfig } from '@/storage/database/shared/schema';

const dayKey = (time=Date.now()) => new Date(time+8*3600000).toISOString().slice(0,10);

const featureLabels = {
  generation:'智能出题', image:'图片识题', grade:'作业批改', exam:'考试批改', review:'考试复习建议',
  practice:'知识点练习', mistakes:'错题分析', assistant:'课程答疑', profile:'学生画像',
  report:'个人报告', classReport:'班级报告', issues:'共性问题', plan:'学习计划',
};

export type UsageContext = {
  feature:keyof typeof featureLabels;
  actor?:Pick<ServerUser,'userId'|'role'>;
  courseId?:number|null;
};

function limits() {
  const entries=getDb().select({key:systemConfig.key,value:systemConfig.value}).from(systemConfig)
    .where(inArray(systemConfig.key,['ai_daily_cost','ai_daily_calls'])).all();
  const limit=(key:string)=>Number(entries.find(e=>e.key===key)?.value)||0;
  return {dailyCost:limit('ai_daily_cost'),dailyCalls:limit('ai_daily_calls')};
}

function todayBudget(day:string, config:ReturnType<typeof limits>) {
  const {dailyCost,dailyCalls}=config;
  const {calls,priced,spent}=getDb().select({calls:sql<number>`count(*)`,
    priced:sql<number>`count(${modelUsage.cost})`,
    spent:sql<number>`round(coalesce(sum(${modelUsage.cost}),0),10)`})
    .from(modelUsage).where(eq(modelUsage.day,day)).get()!;
  const ratio=Math.max(dailyCalls ? calls/dailyCalls : 0,dailyCost ? spent/dailyCost : 0);
  const state=ratio>=1?'blocked':ratio>=0.8?'warning':'normal';
  return {day,dailyCalls,dailyCost,calls,spent,unpriced:calls-priced,state};
}

// The Web and background grading entry points share a single Node process.
const shared=globalThis as typeof globalThis & {__TL_AI_PENDING?:Map<string,number>};
const pending=shared.__TL_AI_PENDING??=new Map<string,number>();

export function reserveModelCall() {
  const config=limits();
  if (!config.dailyCalls && !config.dailyCost) return () => {};
  const day=dayKey();
  const budget=todayBudget(day,config);
  if (budget.state==='blocked') throw new AIServiceError('AI_DAILY_LIMIT',429,'今日 AI 额度已用完，请于北京时间次日再试或联系管理员');
  if (!config.dailyCalls) return () => {};
  const count=pending.get(day)??0;
  if (budget.calls+count>=config.dailyCalls)
    throw new AIServiceError('AI_DAILY_LIMIT',429,'剩余 AI 额度正在使用中，请稍后再试');
  pending.set(day,count+1);
  return () => {
    const remaining=(pending.get(day)??1)-1;
    if (remaining>0) pending.set(day,remaining);
    else pending.delete(day);
  };
}

function dbBytes() {
  return getDb().get<{bytes:number}>(sql.raw('SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()')).bytes;
}

type ModelReceipt = {
  prompt_tokens?:number; completion_tokens?:number;
  prompt_cache_hit_tokens?:number; prompt_cache_miss_tokens?:number;
};

export function logUsage(model:string,usage?:ModelReceipt, context?:UsageContext) {
  try {
    const db=getDb();
    const config=Object.fromEntries(db.select().from(systemConfig).where(inArray(systemConfig.key,['rate_model','rate_input','rate_output','rate_cached_input'])).all().map(c=>[c.key,c.value]));
    const tokens=(n?:number)=>n!==undefined && Number.isSafeInteger(n) && n>=0 ? n : null;
    const input=tokens(usage?.prompt_tokens);
    const output=tokens(usage?.completion_tokens);
    const hit=tokens(usage?.prompt_cache_hit_tokens);
    const miss=tokens(usage?.prompt_cache_miss_tokens);
    // Older providers can omit the split. Never infer a discount from partial or invalid counters.
    const cacheHit=hit!==null && miss!==null && hit+miss===input ? hit : null;
    const cachedRate=Number(config.rate_cached_input?.trim() || config.rate_input);
    const cached=cacheHit??0;
    const priced=config.rate_model===model && config.rate_input?.trim() && config.rate_output?.trim();
    const cost=priced && typeof input==='number' && typeof output==='number'
      ? (Number(config.rate_input)*(input-cached)+cachedRate*cached+Number(config.rate_output)*output)/1000000 : null;
    const bytes = dbBytes();
    db.transaction(tx=>{
      const {id} = tx.insert(modelUsage).values({day:dayKey(),model,input,output,cacheHit,
        cost:cost!==null&&Number.isFinite(cost)&&cost>=0?cost:null,bytes})
        .returning({id:modelUsage.id}).get();
      if (context) tx.insert(modelUsageContext).values({usageId:id,feature:context.feature,
        actorId:context.actor?.userId,actorRole:context.actor?.role,courseId:context.courseId}).run();
    });
    // 复用共享实例定期落盘，避免在调用方事务前导出并重开 sql.js。
  } catch { console.warn('模型用量未能记录'); }
}

function recentUsage(now:number) {
  const db=getDb();
  const ctx=modelUsageContext;
  const range=between(modelUsage.day,dayKey(now-29*86400000),dayKey(now));
  const metrics={
    calls:sql<number>`count(*)`,
    priced:sql<number>`count(${modelUsage.cost})`,
    cost:sql<number|null>`sum(${modelUsage.cost})`,
    input:sql<number|null>`sum(${modelUsage.input})`,
    output:sql<number|null>`sum(${modelUsage.output})`,
  };
  const rank=[desc(metrics.cost),desc(metrics.calls)] as const;
  const features=db.select({key:ctx.feature,...metrics}).from(modelUsage)
    .leftJoin(ctx,eq(ctx.usageId,modelUsage.id)).where(range).groupBy(ctx.feature).orderBy(...rank).all();
  const courses=db.select({id:ctx.courseId,name:course.name,...metrics}).from(modelUsage)
    .leftJoin(ctx,eq(ctx.usageId,modelUsage.id)).leftJoin(course,eq(course.id,ctx.courseId))
    .where(range).groupBy(ctx.courseId).orderBy(...rank).all();
  const actors=db.select({id:ctx.actorId,name:user.username,role:ctx.actorRole,...metrics}).from(modelUsage)
    .leftJoin(ctx,eq(ctx.usageId,modelUsage.id)).leftJoin(user,eq(user.id,ctx.actorId))
    .where(range).groupBy(ctx.actorId,ctx.actorRole).orderBy(...rank).all();
  const roles:Record<string,string>={teacher:'教师',student:'学生',admin:'管理员',assistant:'助教'};
  return {
    feature:features.map(({key,...row})=>({...row,label:key && Object.hasOwn(featureLabels,key)
      ? featureLabels[key as keyof typeof featureLabels]:'未归属'})),
    course:courses.map(({id,name,...row})=>({...row,label:id && name ? name+' · #'+id:'未归属'})),
    account:actors.map(({id,name,role,...row})=>({...row,label:id && name ? name+' · '+(roles[role??'']??'未知角色'):'未归属'})),
  };
}

export function usageStatement(now=Date.now()) {
  return getDb().select({
    day:modelUsage.day,model:modelUsage.model,calls:sql<number>`count(*)`,
    metered:sql<number>`count(case when input is not null and output is not null then 1 end)`,
    input:sql<number|null>`sum(input)`,output:sql<number|null>`sum(output)`,
    cacheHit:sql<number|null>`sum(cache_hit)`,
    cacheMiss:sql<number|null>`sum(input-cache_hit)`,
    unknownInput:sql<number|null>`sum(case when cache_hit is null then input else 0 end)`,
    priced:sql<number>`count(cost)`,cost:sql<number|null>`round(sum(cost),10)`,
  }).from(modelUsage).where(between(modelUsage.day,dayKey(now-29*86400000),dayKey(now)))
    .groupBy(modelUsage.day,modelUsage.model).orderBy(desc(modelUsage.day),modelUsage.model).all();
}

export function usageSummary() {
  const rows=getDb().select({day:modelUsage.day,calls:sql<number>`count(*)`,
    priced:sql<number>`count(cost)`,cost:sql<number|null>`sum(cost)`,
    bytes:sql<number>`max(bytes)`}).from(modelUsage).groupBy(modelUsage.day)
    .orderBy(desc(modelUsage.day)).limit(30).all();
  const today=todayBudget(dayKey(),limits());
  const rates=Object.fromEntries(getDb().select({key:systemConfig.key,value:systemConfig.value}).from(systemConfig)
    .where(inArray(systemConfig.key,['ai_model','rate_model','rate_input','rate_output'])).all().map(r=>[r.key,r.value]));
  const model=usesDeepSeek()?DEEPSEEK_MODEL:rates.ai_model || process.env.ZHIPU_MODEL || 'glm-4.7-flash';
  const pricingReady=rates.rate_model===model && [rates.rate_input,rates.rate_output].every(
    value=>value?.trim() && Number.isFinite(Number(value)) && Number(value)>=0);
  const models=getDb().select({name:modelUsage.model,calls:sql<number>`count(*)`,
    cacheHit:sql<number|null>`sum(${modelUsage.cacheHit})`,
    input:sql<number|null>`sum(${modelUsage.input})`, output:sql<number|null>`sum(${modelUsage.output})`,
    cost:sql<number|null>`sum(${modelUsage.cost})`})
    .from(modelUsage).where(eq(modelUsage.day,today.day)).groupBy(modelUsage.model).all();
  return {bytes:dbBytes(),rows,today,models,pricingReady,recent:recentUsage(Date.now())};
}
