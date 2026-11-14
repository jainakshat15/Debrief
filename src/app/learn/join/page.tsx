import type { Metadata } from 'next';
import { Card, CardBody, Page, PageHeader } from '@/components/ui';
import { JoinForm } from '@/features/_platform/components/student/join-form';

export const metadata: Metadata = { title: 'Join a batch' };

export default function JoinPage() {
  return (
    <Page width="narrow">
      <PageHeader
        title="Join a batch"
        description="Your teacher gives you a join code or an invite link. Enter it here to join their batch."
      />
      <Card>
        <CardBody>
          <JoinForm />
        </CardBody>
      </Card>
    </Page>
  );
}
