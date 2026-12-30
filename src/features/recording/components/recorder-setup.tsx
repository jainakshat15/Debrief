'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  Check,
  Download,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Puzzle,
  Unplug,
} from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  CopyButton,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
  Spinner,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { tellApp, useDesktopApp } from '@/lib/desktop/bridge';

import {
  chooseDriveFolderAction,
  disconnectDriveAction,
  listDriveFoldersAction,
  newDriveFolderAction,
} from '../actions';

interface DriveView {
  configured: boolean;
  connected: boolean;
  needsReconnect: boolean;
  email: string | null;
  folder: { id: string; name: string } | null;
}

const ZIP = '/api/extension/download';

const RESULT: Record<string, { tone: 'success' | 'warning' | 'danger'; text: string }> = {
  connected: { tone: 'success', text: 'Google Drive is connected.' },
  folder: { tone: 'success', text: 'Folder changed. New recordings go there.' },
  denied: { tone: 'warning', text: 'Nothing changed: you closed the Google page before finishing.' },
  no_access: {
    tone: 'danger',
    text: 'Google didn’t give Debrief access to Drive. Connect again and tick the Google Drive box on Google’s page.',
  },
  other_account: {
    tone: 'danger',
    text: 'That folder is in a different Google account. Choose one from the account you connected.',
  },
  expired: { tone: 'warning', text: 'That took too long. Try again.' },
  error: { tone: 'danger', text: 'Google Drive didn’t answer as expected. Try again in a moment.' },
};

/** Asks the extension's page script whether it is here. `undefined` while we don't know yet. */
function useRecorderVersion(): string | null | undefined {
  const [version, setVersion] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { source?: string; version?: string } | null;
      if (e.source === window && data?.source === 'debrief-recorder') setVersion(data.version ?? '');
    };
    window.addEventListener('message', onMessage);
    const ping = () => window.postMessage({ source: 'debrief-site', type: 'ping' }, window.location.origin);
    ping();
    const first = window.setTimeout(() => setVersion((v) => (v === undefined ? null : v)), 1200);
    // Keeps asking, so the page moves on by itself once the extension is installed.
    const again = window.setInterval(ping, 2000);
    return () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(first);
      window.clearInterval(again);
    };
  }, []);
  return version;
}

function Step({
  n,
  done,
  title,
  description,
  children,
  testId,
}: {
  n: number;
  done: boolean;
  title: string;
  description: ReactNode;
  children?: ReactNode;
  testId: string;
}) {
  return (
    <Card data-testid={testId} data-done={done}>
      <CardHeader
        titleAs="h2"
        title={`${n}. ${title}`}
        description={description}
        actions={
          done ? (
            <Badge tone="success" icon={<Check aria-hidden />}>
              Done
            </Badge>
          ) : undefined
        }
      />
      {children && <CardBody>{children}</CardBody>}
    </Card>
  );
}

export function RecorderSetup({
  drive,
  result,
  storeUrl,
  version,
  lastSeen,
}: {
  drive: DriveView;
  result: string | undefined;
  storeUrl: string | null;
  version: string;
  /** When the recorder last talked to Debrief, from any browser. */
  lastSeen: string | null;
}) {
  const app = useDesktopApp();
  const router = useRouter();
  const installed = useRecorderVersion();
  // In the app, setting up happens in Chrome: look again when the teacher comes back.
  useEffect(() => {
    if (!app) return;
    const again = () => router.refresh();
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [app, router]);
  const outdated = !!installed && installed !== version;
  const note = result ? RESULT[result] : undefined;
  const ready = (!!installed || (!!app && !!lastSeen)) && drive.connected && !!drive.folder;
  return (
    <div className="grid max-w-[760px] gap-4">
      {note && <Alert tone={note.tone}>{note.text}</Alert>}
      {app ? (
        <Step
          n={1}
          testId="step-install"
          done={!!lastSeen}
          title="Add the recorder to Chrome"
          description={
            lastSeen
              ? `The recorder is connected. Last used on ${new Date(lastSeen).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}.`
              : 'The recorder works inside Chrome, Edge or Brave, next to your class. Open this page there to add it.'
          }
        >
          <Button
            variant={lastSeen ? 'secondary' : 'primary'}
            size={lastSeen ? 'sm' : 'md'}
            className="justify-self-start"
            iconLeft={<ExternalLink aria-hidden />}
            onClick={() =>
              void tellApp('open_external', { url: `${window.location.origin}/teach/recorder` }).catch(
                (e: Error) => toast.error(e.message),
              )
            }
          >
            Open in the browser
          </Button>
        </Step>
      ) : (
        <Step
          n={1}
          testId="step-install"
          done={!!installed}
          title="Add the recorder to Chrome"
          description={
            installed
              ? 'The Debrief recorder is in this browser.'
              : 'Works in Chrome, Edge and Brave on a computer. This page moves on by itself once it is added.'
          }
        >
          {installed === undefined ? (
            <Spinner label="Looking for the recorder" />
          ) : installed === null || outdated ? (
            <div className="grid gap-4">
              {outdated && !storeUrl && (
                <Alert tone="warning" title="A newer version is ready">
                  Download it, replace the old folder with the new one, then press the reload arrow on the
                  recorder in your extensions page.
                </Alert>
              )}
              {storeUrl ? (
                !outdated && (
                  <div>
                    <Button asChild variant="primary" iconLeft={<Puzzle aria-hidden />}>
                      <a href={storeUrl} target="_blank" rel="noreferrer">
                        Add to Chrome
                      </a>
                    </Button>
                  </div>
                )
              ) : (
                <InstallByHand />
              )}
            </div>
          ) : null}
        </Step>
      )}
      <DriveStep drive={drive} />
      <FolderStep drive={drive} />
      {ready && (
        <Alert tone="success" title="You’re ready to record">
          <ol className="grid list-decimal gap-1 pl-5">
            <li>Join your class in Chrome (choose “Join from your browser” in Zoom, Teams and Webex).</li>
            <li>Click the Debrief recorder next to the address bar, then Start recording.</li>
            <li>When the class ends, the video uploads to your Drive and appears under Classes.</li>
          </ol>
          <p className="mt-2">Tell your students you are recording before you start.</p>
        </Alert>
      )}
    </div>
  );
}

function InstallByHand() {
  return (
    <ol className="grid gap-3 text-small text-ink-2">
      <li className="flex flex-wrap items-center gap-3">
        <span>1. Download the recorder and unzip it into a folder you will keep.</span>
        <Button asChild variant="primary" size="sm" iconLeft={<Download aria-hidden />}>
          <a href={ZIP} download>
            Download the recorder
          </a>
        </Button>
      </li>
      <li className="flex flex-wrap items-center gap-3">
        <span>
          2. Open a new tab and go to <code className="font-mono text-ink">chrome://extensions</code>
        </span>
        <CopyButton size="sm" value="chrome://extensions" label="Copy address" />
      </li>
      <li>3. Turn on “Developer mode” in the top right corner.</li>
      <li>4. Press “Load unpacked” and choose the unzipped folder.</li>
      <li>
        5. Pin it: press the puzzle icon next to the address bar, then the pin next to “Debrief class
        recorder”.
      </li>
    </ol>
  );
}

function DriveStep({ drive }: { drive: DriveView }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const disconnect = useAction(disconnectDriveAction);
  return (
    <Step
      n={2}
      testId="step-drive"
      done={drive.connected}
      title="Connect Google Drive"
      description={
        drive.connected
          ? `Connected${drive.email ? ` as ${drive.email}` : ''}.`
          : 'Your videos stay in your own Drive. Debrief can only see the files it saves there and folders you choose.'
      }
    >
      {!drive.configured ? (
        <Alert tone="warning">
          Google Drive isn’t set up on this server yet. Ask the person who runs Debrief to add the Google
          keys.
        </Alert>
      ) : drive.connected ? (
        <>
          <Button
            size="sm"
            className="justify-self-start"
            iconLeft={<Unplug aria-hidden />}
            onClick={() => setAsking(true)}
          >
            Disconnect
          </Button>
          <ConfirmDialog
            open={asking}
            onOpenChange={setAsking}
            tone="danger"
            title="Disconnect Google Drive?"
            description="Your videos stay in Drive, but they stop playing in Debrief, also for students, until you connect the same account again."
            confirmLabel="Disconnect"
            onConfirm={async () => {
              const r = await disconnect.execute(undefined);
              if (!r.ok) throw new Error(r.error.message);
              router.replace('/teach/recorder');
              router.refresh();
            }}
          />
        </>
      ) : (
        <div className="grid justify-items-start gap-3">
          {drive.needsReconnect && (
            <Alert tone="warning">Google no longer lets Debrief use your Drive. Connect it again.</Alert>
          )}
          <Button asChild variant="primary" iconLeft={<HardDrive aria-hidden />}>
            <a href="/api/drive/connect">Connect Google Drive</a>
          </Button>
        </div>
      )}
    </Step>
  );
}

function FolderStep({ drive }: { drive: DriveView }) {
  const router = useRouter();
  const [open, setOpen] = useState<'new' | 'choose' | null>(null);
  const done = drive.connected && !!drive.folder;
  const saved = (name: string) => {
    toast.success(`New recordings go to “${name}”`);
    setOpen(null);
    router.replace('/teach/recorder');
    router.refresh();
  };
  return (
    <Step
      n={3}
      testId="step-folder"
      done={done}
      title="Where recordings are saved"
      description={
        done && drive.folder ? (
          <>
            In the folder <strong className="text-ink">{drive.folder.name}</strong> in your Google Drive.
          </>
        ) : (
          'We make a folder called “Debrief Classes” for you. You can change it here.'
        )
      }
    >
      {done && drive.folder ? (
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" iconLeft={<ExternalLink aria-hidden />}>
            <a
              href={`https://drive.google.com/drive/folders/${encodeURIComponent(drive.folder.id)}`}
              target="_blank"
              rel="noreferrer"
            >
              Open folder
            </a>
          </Button>
          <Button size="sm" iconLeft={<FolderPlus aria-hidden />} onClick={() => setOpen('new')}>
            Create a new folder
          </Button>
          <Button size="sm" iconLeft={<FolderOpen aria-hidden />} onClick={() => setOpen('choose')}>
            Choose a different folder
          </Button>
          <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
            <DialogContent>
              {open === 'new' && <NewFolder onSaved={saved} onClose={() => setOpen(null)} />}
              {open === 'choose' && (
                <ChooseFolder current={drive.folder.id} onSaved={saved} onClose={() => setOpen(null)} />
              )}
            </DialogContent>
          </Dialog>
        </div>
      ) : null}
    </Step>
  );
}

function NewFolder({ onSaved, onClose }: { onSaved: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const create = useAction(newDriveFolderAction, {
    onSuccess: (f) => onSaved(f.name),
    onError: (e) => {
      if (!e.fieldErrors) toast.error(e.message);
    },
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void create.execute({ name });
      }}
    >
      <DialogHeader>
        <DialogTitle>Create a new folder</DialogTitle>
        <DialogDescription>We make it in your Google Drive and save new recordings there.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Field label="Folder name" required error={create.fieldErrors?.name?.[0]}>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            placeholder="My classes"
            autoFocus
          />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" loading={create.isPending}>
          Create folder
        </Button>
      </DialogFooter>
    </form>
  );
}

function ChooseFolder({
  current,
  onSaved,
  onClose,
}: {
  current: string;
  onSaved: (name: string) => void;
  onClose: () => void;
}) {
  const [folders, setFolders] = useState<{ id: string; name: string }[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [value, setValue] = useState(current);
  const choose = useAction(chooseDriveFolderAction, {
    onSuccess: (f) => onSaved(f.name),
    onError: (e) => toast.error(e.message),
  });
  useEffect(() => {
    let live = true;
    void listDriveFoldersAction(undefined).then((r) => {
      if (!live) return;
      if (r.ok) setFolders(r.data);
      else setFailed(r.error.message);
    });
    return () => {
      live = false;
    };
  }, []);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Choose a different folder</DialogTitle>
        <DialogDescription>Recordings you already have stay where they are.</DialogDescription>
      </DialogHeader>
      <DialogBody className="grid gap-4">
        {failed ? (
          <Alert tone="danger">{failed}</Alert>
        ) : folders ? (
          <Field label="Folder" hint="Folders Debrief made or you have chosen before.">
            <Select
              value={value}
              onValueChange={setValue}
              options={folders.map((f) => ({ value: f.id, label: f.name }))}
            />
          </Field>
        ) : (
          <Spinner label="Loading your folders" />
        )}
        <div>
          <Button asChild variant="ghost" size="sm" iconLeft={<ExternalLink aria-hidden />}>
            <a href="/api/drive/connect?mode=pick">Pick any other folder in Google Drive</a>
          </Button>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="primary"
          disabled={!folders || value === current}
          loading={choose.isPending}
          onClick={() => void choose.execute({ folderId: value })}
        >
          Use this folder
        </Button>
      </DialogFooter>
    </>
  );
}
