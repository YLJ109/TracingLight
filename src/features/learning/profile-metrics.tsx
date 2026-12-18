import { Label as UiLabel } from '@/i18n/locale';
export function rankDisplay(rank?: number | null, total?: number | null): string {
  if (!rank) return '暂无';
  if (total && total > 1) return `第 ${rank} 名 / ${total} 人`;
  return `第 ${rank} 名`;
}

export function StatRow({ label, value, color = 'text-foreground' }: { label: string; value: string | number; color?: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs text-muted-foreground"><UiLabel>{label}</UiLabel></span>
      <span className={`text-sm font-semibold ${color}`}>{value}</span>
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <div className="flex items-center justify-center h-32 text-sm text-muted-foreground"><UiLabel>{text}</UiLabel></div>;
}

