import 'server-only';
import { connection } from 'next/server';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { Building2, KeyRound } from 'lucide-react';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Chip,
  EmptyState,
  Link,
  List,
  ListItem,
  ThemeSwitch,
} from '@/components/ui';
import { batches, enrollments, organizations, students } from '@/db/schema';
import { getViewer } from '@/lib/context';
import { getDb } from '@/lib/db';
import { AccountForm } from './account-form';

/** /learn/settings: account, appearance, the batches you're in, password. */
export async function StudentSettings() {
  // Request-time only: never prerender a session read.
  await connection();
  const viewer = await getViewer();
  const db = getDb();
  const rosters = await db
    .select({ studentId: students.id, orgName: organizations.name })
    .from(students)
    .innerJoin(organizations, eq(organizations.id, students.orgId))
    .where(and(eq(students.userId, viewer.userId), isNull(students.archivedAt)));
  const ids = rosters.map((r) => r.studentId);
  const enrolled = ids.length
    ? await db
        .select({ studentId: enrollments.studentId, batch: batches.name })
        .from(enrollments)
        .innerJoin(batches, eq(batches.id, enrollments.batchId))
        .where(
          and(
            inArray(enrollments.studentId, ids),
            eq(enrollments.status, 'active'),
            isNull(batches.archivedAt),
          ),
        )
    : [];
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="Account" description={viewer.email} />
        <CardBody>
          <AccountForm name={viewer.name} timeZone={viewer.timeZone} />
        </CardBody>
      </Card>
      <div className="grid content-start gap-5">
        <Card>
          <CardHeader title="Appearance" description="Light, dark or the same as your device." />
          <CardBody>
            <ThemeSwitch variant="segmented" showLabels />
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Your batches"
            info="Batches you joined with an invite. Ask your teacher if one is missing."
            actions={
              <Button asChild size="sm" variant="secondary">
                <Link href="/learn/join" variant="plain">
                  Join a batch
                </Link>
              </Button>
            }
          />
          <CardBody>
            {rosters.length === 0 ? (
              <EmptyState
                size="compact"
                title="Not in a batch yet"
                description="Join with the code or link from your teacher."
              />
            ) : (
              <List>
                {rosters.map((r) => (
                  <ListItem
                    key={r.studentId}
                    leading={<Building2 aria-hidden className="size-5 text-ink-3" />}
                    title={r.orgName}
                    description={
                      <span className="flex flex-wrap gap-1.5 pt-1">
                        {enrolled
                          .filter((e) => e.studentId === r.studentId)
                          .map((e) => (
                            <Chip key={e.batch} tone="accent">
                              {e.batch}
                            </Chip>
                          ))}
                      </span>
                    }
                  />
                ))}
              </List>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Password" description="We’ll email you a link to choose a new password." />
          <CardBody>
            <Button asChild variant="secondary" iconLeft={<KeyRound />}>
              <Link href="/forgot-password" variant="plain">
                Change password
              </Link>
            </Button>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
