'use client';

import { Bot } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Field, Input } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { sendBotNowAction } from '../actions';

/** "Send the bot now" / "Try again": the bot joins the meeting link straight away. */
export function SendBotForm({
  classId,
  defaultUrl,
  label = 'Send the bot now',
  variant = 'primary',
}: {
  classId: string;
  defaultUrl: string | null;
  label?: string;
  variant?: 'primary' | 'secondary';
}) {
  const router = useRouter();
  const [url, setUrl] = useState(defaultUrl ?? '');
  const send = useAction(sendBotNowAction, {
    onSuccess: () => {
      toast.success('The bot is joining. Admit it if your meeting has a waiting room.');
      router.refresh();
    },
    onError: (e) => {
      if (!e.fieldErrors) toast.error(e.message);
    },
  });
  const fieldError = send.fieldErrors?.meetingUrl?.[0];
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void send.execute({ classId, meetingUrl: url });
      }}
    >
      <Field label="Meeting link" hint="Zoom, Google Meet, Microsoft Teams or Webex" error={fieldError}>
        <Input
          type="url"
          inputMode="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://meet.google.com/abc-defg-hij"
        />
      </Field>
      <div>
        <Button type="submit" variant={variant} iconLeft={<Bot />} loading={send.isPending} loadingText="Sending the bot…">
          {label}
        </Button>
      </div>
    </form>
  );
}
