'use client';

import { Label as UiLabel, localMessage, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { AsyncState } from '@/components/ui/async-state';
import { PageFrame, Toolbar } from '@/components/ui/workspace';
import { useWorkspaceData } from '@/hooks/use-workspace-data';
import { Panel } from '@/features/admin/panel';
import { FeatureIcon } from '@/components/ui/feature-icon';
import { apiPost } from '@/lib/api-fetch';

interface Setting {key:string;value:string|null;configured?:boolean;description?:string|null}
const api='/api/admin/config';
const service=[
  ['ai_base_url','服务地址','兼容 OpenAI 的接口地址'],
  ['ai_model','模型名称','输入模型名称'],
  ['ai_api_key','API 密钥','留空保留原密钥'],
];
const pricing=[
  ['rate_model','计价模型','须与调用的模型名完全一致'],
  ['rate_input','输入单价','元 / 百万 Token'],
  ['rate_cached_input','缓存命中单价','留空沿用输入单价'],
  ['rate_output','输出单价','元 / 百万 Token'],
];
const budgets=[
  ['ai_daily_cost','每日费用上限','元，留空或填 0 关闭'],
  ['ai_daily_calls','每日次数上限','次，留空或填 0 关闭'],
];
const known=new Set([...service,...pricing,...budgets].map(([key])=>key));
const switches=[['notify_attendance','发起签到'],['notify_classroom','发起课堂互动']];

export default function AdminSettings() {
  const uiText=useUiText();
  const {data,error,refresh}=useWorkspaceData<{data:Setting[];managedAI?:{model:string;baseUrl:string;configured:boolean}}>(api);
  const [draft,setDraft]=useState<Record<string,string>>({});
  const [saving,setSaving]=useState('');
  const [failure,setFailure]=useState('');
  if (error) return <AsyncState state="error" error={uiText(error)} onRetry={refresh}/>;
  if (!data) return <AsyncState state="loading"/>;
  const stored=new Map(data.data.map(row=>[row.key,row]));
  const others=data.data.filter(row=>!known.has(row.key)&&!row.key.startsWith('notify_'))
    .map(row=>[row.key,row.description||row.key,row.key]);
  const value=(key:string)=>stored.get(key)?.value??'';
  const changed=Object.keys(draft).filter(key=>draft[key]!==value(key) && (key!=='ai_api_key'||draft[key].trim()));
  async function save(entries:string[][],message:string) {
    if (saving || !entries.length) return;
    setFailure('');
    let count=0;
    try {
      for (const [key,next] of entries) {
        setSaving(key);
        const response=await apiPost(api,{key,value:next});
        const result=await response.json();
        if (!response.ok || !result.success) {
          setFailure((count?'已保存 '+count+' 项。':'')+(result.error||'保存失败'));
          return;
        }
        count++;
        setDraft(prev=>{const copy={...prev};delete copy[key];return copy;});
      }
      toast.success(localMessage(message));
    } catch {setFailure('提交结果未确认，请刷新核对。未保存的修改已保留。');}
    finally {await refresh();setSaving('');}
  }
  function fields(rows:string[][]) {
    return <div className="divide-y px-4">
      {rows.map(([key,label,hint])=><form key={key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-3 sm:grid-cols-[9rem_minmax(0,1fr)_auto]"
        onSubmit={e=>{e.preventDefault();void save([[key,draft[key]]],label+'已保存');}}>
        <label htmlFor={key} className="break-all text-sm font-medium max-sm:col-span-2"><UiLabel>{label}</UiLabel></label>
        <Input id={key} type={key==='ai_api_key'?'password':'text'} autoComplete={key==='ai_api_key'?'new-password':'off'}
          placeholder={uiText(key==='ai_api_key' && stored.get(key)?.configured?'已配置，输入新密钥替换':hint)}
          value={draft[key]??value(key)} disabled={!!saving} maxLength={4096}
          onChange={e=>setDraft({...draft,[key]:e.target.value})}/>
        <Button type="submit" variant="outline" disabled={!!saving||!changed.includes(key)}><UiLabel>{saving===key?'保存中…':'保存'}</UiLabel></Button>
      </form>)}
    </div>;
  }
  return <PageFrame>
    <Toolbar className="gap-x-5">
      <h2 className="flex items-center gap-2 font-semibold"><FeatureIcon name="notification" className="size-6"/><UiLabel>站内通知</UiLabel></h2>
      {switches.map(([key,label])=><label key={key} className="flex items-center gap-2 text-sm">
        <Switch aria-label={uiText(label)} checked={value(key)!=='off'} disabled={!!saving}
          onCheckedChange={on=>void save([[key,on?'on':'off']],'通知规则已更新')}/><UiLabel>{label}</UiLabel>
      </label>)}
      <Button variant="outline" className="ml-auto" disabled={!!saving}
        onClick={()=>save([['notify_test','on']],'已将测试通知发送到你的站内收件箱')}><UiLabel>发给自己测试</UiLabel></Button>
    </Toolbar>
    {failure && <p role="alert" className="break-all rounded-lg border border-destructive/40 p-3 text-sm text-destructive"><UiLabel>{failure}</UiLabel></p>}
    <div className="grid gap-4 xl:grid-cols-2">
      {data.managedAI ? <Panel title={uiText("DeepSeek 直连服务")} icon="ai" aside={uiText("由服务器管理")}>
        <dl className="divide-y px-4 text-sm">
          {[
            ['模型名称',data.managedAI.model],
            ['服务地址',data.managedAI.baseUrl],
            ['API 密钥',uiText(data.managedAI.configured?'已配置':'未配置，请检查服务器配置')],
            ['思考模式',uiText('已关闭')],
          ].map(([label,detail])=><div key={label} className="grid grid-cols-[6rem_1fr] gap-2 py-3 sm:grid-cols-[9rem_1fr]">
            <dt className="font-medium"><UiLabel>{label}</UiLabel></dt><dd className="break-all text-muted-foreground">{detail}</dd>
          </div>)}
        </dl>
      </Panel> : <Panel title={uiText("AI 直连服务")} icon="ai" aside={uiText("独立任务服务使用自身配置")}>{fields(service)}</Panel>}
      <Panel title={uiText("调用计价")} icon="chart" aside={uiText("单价仅用于估算后续费用")}>
        {fields(pricing)}
        <p className="px-4 pb-3 text-xs leading-5 text-muted-foreground">
          <UiLabel>仅在回执提供完整的缓存明细时使用缓存命中单价，其余输入按普通单价估算。</UiLabel>
        </p>
      </Panel>
    </div>
    <Panel title={uiText("AI 每日预算")} icon="calendar" aside={uiText("北京时间零点重置")}>
      <p className="px-4 pt-3 text-xs leading-5 text-muted-foreground">
        <UiLabel>任一额度达到 80% 时在系统总览提示，达到上限后暂停新的 AI 请求。已开始的请求可能超出预算。
        费用只累计已计价用量，未返回 Token 或单价不全的调用仅计次数。使用异步任务时建议设置次数上限。</UiLabel>
      </p>
      {fields(budgets)}
    </Panel>
    {others.length>0 && <Panel title={uiText("其他系统参数")} icon="rules">{fields(others)}</Panel>}
    <Toolbar className={changed.length?"sticky bottom-0":"md:sticky md:bottom-0"}>
      <span className="text-sm text-muted-foreground" role="status"><UiLabel>{changed.length?'有 '+changed.length+' 项未保存':'暂无未保存的修改'}</UiLabel></span>
      <Button className="ml-auto" disabled={!!saving||!changed.length}
        onClick={()=>save(changed.map(key=>[key,draft[key]]),'修改已保存')}><UiLabel>保存全部修改</UiLabel></Button>
    </Toolbar>
  </PageFrame>;
}
