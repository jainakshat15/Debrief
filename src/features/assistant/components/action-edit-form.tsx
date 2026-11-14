'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Field, Input, Select, Switch, Textarea } from '@/components/ui';
import { useAction } from '@/lib/actions/use-action';
import { updateAssistantAction } from '../actions';
import { applyFieldValues } from '../lib/fields';
import type { ActionView, EditableField } from '../lib/types';

type Value = string | number | boolean | null;

/** "Change": the action's details as a small prefilled form. Saving re-validates with the feature's own schema. */
export function ActionEditForm({
  action,
  onSaved,
  onCancel,
}: {
  action: ActionView;
  onSaved: (view: ActionView) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<Record<string, Value>>(() =>
    Object.fromEntries(action.fields.map((f) => [f.path, f.value])),
  );
  const save = useAction(updateAssistantAction, { onSuccess: (view) => onSaved(view) });
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.scrollIntoView({ block: 'nearest' });
    formRef.current?.querySelector<HTMLElement>('input, textarea, button')?.focus();
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.execute({ actionId: action.id, input: applyFieldValues(action.input, action.fields, values) });
  };
  const set = (path: string, value: Value) => setValues((v) => ({ ...v, [path]: value }));
  const errorOf = (f: EditableField) => save.fieldErrors?.[f.path]?.[0];
  const paths = new Set(action.fields.map((f) => f.path));
  const otherErrors = Object.entries(save.fieldErrors ?? {})
    .filter(([path]) => !paths.has(path))
    .map(([path, messages]) => (path === '_form' ? messages[0] : `${path}: ${messages[0] ?? ''}`));
  const formError = save.error && !save.fieldErrors ? save.error.message : otherErrors.join(' ');

  return (
    <form
      ref={formRef}
      onSubmit={submit}
      className="grid gap-3 border-t border-line px-2.5 py-3"
      aria-label={`Change: ${action.title}`}
    >
      {action.fields.map((f) => {
        const id = `${action.id}-${f.path}`;
        const value = values[f.path];
        if (f.type === 'boolean') {
          return (
            <Switch
              key={f.path}
              id={id}
              size="sm"
              label={f.label}
              checked={value === true}
              onCheckedChange={(checked) => set(f.path, checked)}
            />
          );
        }
        return (
          <Field key={f.path} id={id} label={f.label} required={f.required} error={errorOf(f)}>
            {f.type === 'longtext' ? (
              <Textarea
                minRows={2}
                maxRows={6}
                value={typeof value === 'string' ? value : ''}
                onChange={(e) => set(f.path, e.target.value)}
              />
            ) : f.type === 'select' ? (
              <Select
                options={(f.options ?? []).map((o) => ({ value: o, label: o }))}
                value={typeof value === 'string' ? value : undefined}
                onValueChange={(v) => set(f.path, v)}
              />
            ) : (
              <Input
                size="sm"
                type={
                  f.type === 'number'
                    ? 'number'
                    : f.type === 'date'
                      ? 'date'
                      : f.type === 'time'
                        ? 'time'
                        : 'text'
                }
                value={value === null || value === undefined ? '' : String(value)}
                onChange={(e) =>
                  set(
                    f.path,
                    f.type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value,
                  )
                }
              />
            )}
          </Field>
        );
      })}
      {formError && <p className="text-small text-danger">{formError}</p>}
      <div className="flex flex-wrap gap-1.5">
        <Button type="submit" size="sm" variant="primary" loading={save.isPending}>
          Save changes
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={save.isPending}>
          Back
        </Button>
      </div>
    </form>
  );
}
