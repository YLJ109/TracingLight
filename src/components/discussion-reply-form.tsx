import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { Loader2, MessageSquare, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

interface ReplyProps {
  replyText: string;
  setReplyText: (value: string) => void;
  replying: boolean;
  handleReply: () => void;
}

export function DiscussionReplyForm({ replyText, setReplyText, replying, handleReply }: ReplyProps) {
  const uiText=useUiText();
  return (
    <Card className="border-violet-200 shadow-sm py-0">
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-violet-600" />
          <span className="text-sm font-semibold"><UiLabel>参与讨论</UiLabel></span>
        </div>
        <textarea
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
          maxLength={2000}
          rows={3}
          placeholder={uiText("写下你的看法…（纯文本）")}
          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-violet-200"
        />
        <div className="flex justify-end">
          <Button onClick={handleReply} disabled={replying || !replyText.trim()} className="gap-2 bg-violet-600 hover:bg-violet-700 text-white">
            {replying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} <UiLabel>回复</UiLabel>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
