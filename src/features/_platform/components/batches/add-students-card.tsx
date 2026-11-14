'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Mail, Upload } from 'lucide-react';
import { z } from 'zod';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  Field,
  FileDropzone,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  TagInput,
  Textarea,
  type DropzoneFile,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { emailInvitesAction, importCsvAction } from '../../actions/batches';
import { ImportReport, type ReportData } from './import-report';

const email = z.email();
export const validateEmailTag = (tag: string) =>
  email.safeParse(tag.trim()).success ? null : `“${tag}” isn’t a valid email`;

export async function readCsvFile(file: File): Promise<string> {
  if (file.size > 500_000) throw new Error('The file is too large (max 500 KB).');
  return file.text();
}

/** Invite by email (one or many) or import a CSV roster, with a report of what happened. */
export function AddStudentsCard({ batchId, batchName }: { batchId: string; batchName: string }) {
  const router = useRouter();
  const [emails, setEmails] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState<DropzoneFile[]>([]);
  const [pasted, setPasted] = useState('');
  const [sendEmails, setSendEmails] = useState(true);
  const [report, setReport] = useState<ReportData | null>(null);

  const invite = useAction(emailInvitesAction, {
    onSuccess: (data) => {
      setReport({ ...data, errors: [], duplicates: [] });
      setEmails([]);
      setMessage('');
      toast.success(
        data.invited.length
          ? `Invites sent to ${data.invited.length} student${data.invited.length === 1 ? '' : 's'}`
          : 'Students added',
      );
      router.refresh();
    },
  });
  const importCsv = useAction(importCsvAction, {
    onSuccess: (data) => {
      setReport(data);
      setFiles([]);
      setPasted('');
      const ok = data.invited.length + data.added.length + data.alreadyJoined.length;
      if (ok) toast.success(`${ok} student${ok === 1 ? '' : 's'} imported into ${batchName}`);
      else toast.warning('No students were imported. Check the skipped rows.');
      router.refresh();
    },
  });

  return (
    <Card data-testid="add-students-card">
      <CardHeader title="Add students" description={`Email invites or import a list into ${batchName}.`} />
      <CardBody className="grid gap-4">
        <Tabs defaultValue="email" variant="pill">
          <TabsList aria-label="How to add students">
            <TabsTrigger value="email" icon={<Mail />}>
              By email
            </TabsTrigger>
            <TabsTrigger value="csv" icon={<Upload />}>
              From a CSV file
            </TabsTrigger>
          </TabsList>
          <TabsContent value="email" className="grid gap-4 pt-4">
            <Field
              label="Student emails"
              hint="Type or paste emails, separated by commas or new lines."
              error={invite.fieldErrors?.emails?.[0]}
            >
              <TagInput
                value={emails}
                onValueChange={setEmails}
                validate={validateEmailTag}
                maxTags={200}
                placeholder="aarav@example.com"
              />
            </Field>
            <Field label="Message" optional hint="Shown in the email.">
              <Textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={500}
                minRows={2}
                placeholder="See you in Saturday’s class!"
              />
            </Field>
            <div className="flex justify-end">
              <Button
                variant="primary"
                iconLeft={<Mail />}
                loading={invite.isPending}
                disabled={!emails.length}
                onClick={() => invite.execute({ batchId, emails, message })}
              >
                {emails.length > 1 ? `Send ${emails.length} invites` : 'Send invite'}
              </Button>
            </div>
          </TabsContent>
          <TabsContent value="csv" className="grid gap-4 pt-4">
            <FileDropzone
              files={files}
              onFilesChange={setFiles}
              accept=".csv,text/csv,text/plain"
              maxFiles={1}
              maxSize={500_000}
              title="Drop a CSV file here"
              description="Columns: name, email (a header row is optional). Up to 500 students."
            />
            <Field label="Or paste the list" optional hint="One student per line: name, email">
              <Textarea
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                minRows={3}
                placeholder={'Aarav Patel, aarav@example.com\nSneha Iyer, sneha@example.com'}
              />
            </Field>
            <Checkbox
              label="Email an invite to each student"
              description="Off: they’re added to the roster and get class emails; share the invite link when you’re ready."
              checked={sendEmails}
              onCheckedChange={(v) => setSendEmails(v === true)}
            />
            <div className="flex justify-end">
              <Button
                variant="primary"
                iconLeft={<Upload />}
                loading={importCsv.isPending}
                disabled={!files.length && !pasted.trim()}
                onClick={async () => {
                  let csv = pasted;
                  const file = files[0]?.file;
                  if (file) {
                    try {
                      csv = `${await readCsvFile(file)}\n${pasted}`;
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : 'Couldn’t read the file');
                      return;
                    }
                  }
                  await importCsv.execute({ batchId, csv, sendEmails });
                }}
              >
                Import students
              </Button>
            </div>
          </TabsContent>
        </Tabs>
        {report && <ImportReport report={report} />}
      </CardBody>
    </Card>
  );
}
