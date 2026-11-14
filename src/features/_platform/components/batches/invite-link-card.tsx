'use client';

import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  CopyButton,
  Field,
  Input,
  Select,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { regenerateLinkAction } from '../../actions/batches';
import { INVITE_EXPIRY_DAYS } from '../../schemas';

export interface LinkInfo {
  url: string;
  code: string;
  expiresAt: string;
  useCount?: number;
}

function formatExpiry(iso: string): string {
  const d = new Date(iso);
  const days = Math.round((d.getTime() - Date.now()) / 86_400_000);
  const date = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return days <= 0 ? `Expired on ${date}` : `Works until ${date} (${days} day${days === 1 ? '' : 's'})`;
}

/** The batch's share link and join code: copy, see expiry, make a new link (old one stops working). */
export function InviteLinkCard({
  batchId,
  batchName,
  initial,
}: {
  batchId: string;
  batchName: string;
  initial: LinkInfo;
}) {
  const [link, setLink] = useState(initial);
  const [days, setDays] = useState('14');
  const regenerate = useAction(regenerateLinkAction, { silent: true });
  return (
    <Card data-testid="invite-link-card">
      <CardHeader
        title="Invite link"
        description={`Anyone with this link or code can join ${batchName}. Share it in your class group.`}
        info="Students open the link (or type the code at Join a batch), sign in or create an account, and join this batch. Make a new link if the old one was shared too widely."
      />
      <CardBody className="grid gap-4">
        <Field label="Link">
          <Input
            readOnly
            value={link.url}
            onFocus={(e) => e.currentTarget.select()}
            data-testid="invite-url"
          />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <CopyButton value={link.url} label="Copy invite link" variant="primary" />
          <CopyButton value={link.code} label={`Copy code ${link.code}`} />
        </div>
        <p className="text-small text-ink-2">
          Join code{' '}
          <span className="font-mono font-semibold text-ink tabular" data-testid="join-code">
            {link.code}
          </span>{' '}
          · {formatExpiry(link.expiresAt)}
          {link.useCount !== undefined && link.useCount > 0
            ? ` · used ${link.useCount} time${link.useCount === 1 ? '' : 's'}`
            : ''}
        </p>
        <div className="flex flex-wrap items-end gap-2 border-t border-line pt-4">
          <Field label="New link works for" className="min-w-40">
            <Select
              value={days}
              onValueChange={setDays}
              options={INVITE_EXPIRY_DAYS.map((d) => ({
                value: String(d),
                label: d === 1 ? '1 day' : `${d} days`,
              }))}
            />
          </Field>
          <ConfirmDialog
            trigger={
              <Button variant="secondary" iconLeft={<RefreshCw />}>
                Make a new link
              </Button>
            }
            title="Make a new invite link?"
            description="The current link and code stop working straight away. Students who already joined stay in the batch."
            confirmLabel="Make a new link"
            onConfirm={async () => {
              const res = await regenerate.execute({ batchId, expiryDays: Number(days) });
              if (!res.ok) throw new Error(res.error.message);
              setLink(res.data);
              toast.success('New invite link ready');
            }}
          />
        </div>
      </CardBody>
    </Card>
  );
}
