'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2 } from 'lucide-react';
import { Button, Checkbox, Field, Input, Select } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { createInstituteAction } from '../../actions/account';
import { INSTITUTION_KINDS } from '../../schemas';

function toSlug(name: string) {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function CreateInstituteForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [kind, setKind] = useState('');
  const [alsoTeach, setAlsoTeach] = useState(true);
  const create = useAction(createInstituteAction, {
    onSuccess: (d) => {
      toast.success(`${name.trim()} created. You’re the owner.`);
      router.push(`/institute/${d.slug}`);
      router.refresh();
    },
  });
  const effectiveSlug = slugTouched ? slug : toSlug(name);
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void create.execute({ name, slug: effectiveSlug || undefined, kind: kind || undefined, alsoTeach });
      }}
    >
      <Field label="Institute name" required error={create.fieldErrors?.name?.[0]}>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Lumen Coaching"
          autoFocus
        />
      </Field>
      <Field
        label="Address"
        hint={`Your console lives at /institute/${effectiveSlug || 'your-institute'}`}
        error={create.fieldErrors?.slug?.[0]}
      >
        <Input
          value={effectiveSlug}
          onChange={(e) => {
            setSlugTouched(true);
            setSlug(e.target.value.toLowerCase());
          }}
          className="font-mono"
        />
      </Field>
      <Field label="Type of institute" optional>
        <Select
          value={kind || undefined}
          onValueChange={setKind}
          options={INSTITUTION_KINDS.map((k) => ({ value: k, label: k }))}
          placeholder="Choose a type"
        />
      </Field>
      <Checkbox
        label="I also teach here"
        description="Adds the institute to your workspace switcher so you can run classes in it."
        checked={alsoTeach}
        onCheckedChange={(v) => setAlsoTeach(v === true)}
      />
      <div className="flex justify-end">
        <Button
          type="submit"
          variant="primary"
          iconLeft={<Building2 />}
          loading={create.isPending}
          disabled={!name.trim()}
        >
          Create institute
        </Button>
      </div>
    </form>
  );
}
