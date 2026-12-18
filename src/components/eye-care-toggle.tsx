'use client';

import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { useState } from 'react';
import { Eye } from 'lucide-react';
import { useEyeCare } from '@/lib/eye-care-store';
import { HeaderPanel } from './layout/header-panel';
import { Switch } from '@/components/ui/switch';

export function EyeCareToggle() {
  const uiText=useUiText();
  const { enabled, warmth, toggle, setWarmth } = useEyeCare();
  const [open, setOpen] = useState(false);
  return (
    <HeaderPanel title={uiText("护眼模式")} open={open} onOpenChange={setOpen}
      trigger={<Eye className={enabled ? 'text-primary' : ''} />}>
      <div className="overflow-y-auto px-4 pb-4 pt-2 text-sm">
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
          <UiLabel>使用柔和背景</UiLabel>
          <Switch checked={enabled} onCheckedChange={toggle} />
        </label>
        <div className="mt-2 flex items-center justify-between">
          <label htmlFor="eye-warmth"><UiLabel>色温</UiLabel></label>
          <output htmlFor="eye-warmth" className="font-medium tabular-nums text-primary">{warmth}%</output>
        </div>
        <input id="eye-warmth" className="block h-11 w-full cursor-pointer accent-primary disabled:cursor-default"
          type="range" min="0" max="100" value={warmth} disabled={!enabled}
          onChange={event => setWarmth(event.currentTarget.valueAsNumber)} />
        <div className="flex justify-between text-xs text-muted-foreground">
          <span><UiLabel>偏冷</UiLabel></span><span><UiLabel>{enabled ? '适中' : '开启后可调节'}</UiLabel></span><span><UiLabel>偏暖</UiLabel></span>
        </div>
      </div>
    </HeaderPanel>
  );
}
