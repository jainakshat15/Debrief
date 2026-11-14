'use client';

import { MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, CardBody, CardHeader } from '@/components/ui';
import { AskComposer } from './ask-composer';

/** "Ask a question" card on the student Questions tab (a general question, not tied to a moment). */
export function StudentAsk({ classId }: { classId: string }) {
  const [open, setOpen] = useState(false);
  if (open) {
    return <AskComposer classId={classId} withTime={false} atSec={0} durationSec={0} teacherFirstName="your teacher" onClose={() => setOpen(false)} />;
  }
  return (
    <Card>
      <CardHeader title="Ask privately" titleAs="h4" description="Only your teacher sees your question until they share the answer with the class." />
      <CardBody>
        <Button iconLeft={<MessageCircle />} onClick={() => setOpen(true)}>
          Ask a question
        </Button>
      </CardBody>
    </Card>
  );
}
