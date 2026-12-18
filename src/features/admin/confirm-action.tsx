import { Label as UiLabel } from '@/i18n/locale';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';

export function ConfirmAction({title, action, busy, onConfirm, onClose, children, destructive}:{
  title:string; action:string; busy:boolean; onConfirm:()=>void; onClose:()=>void; children:ReactNode; destructive?:boolean;
}) {
  return <Dialog open onOpenChange={open=>{if (!open && !busy) onClose();}}>
    <DialogContent>
      <DialogTitle><UiLabel>{title}</UiLabel></DialogTitle>
      <DialogDescription className="break-all leading-6">{children}</DialogDescription>
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={onClose}><UiLabel>取消</UiLabel></Button>
        <Button variant={destructive?'destructive':'default'} disabled={busy} onClick={onConfirm}>
          <UiLabel>{busy?'处理中…':action}</UiLabel>
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
