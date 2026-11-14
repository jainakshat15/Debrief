'use client';

import { Alert } from '@/components/ui';

export interface ReportData {
  invited: string[];
  alreadyJoined: string[];
  added: string[];
  errors: { line: number; raw: string; message: string }[];
  duplicates: { line: number; raw: string; message: string }[];
}

/** What happened to each row of an email list or CSV import. */
export function ImportReport({ report }: { report: ReportData }) {
  const ok = report.invited.length + report.added.length + report.alreadyJoined.length;
  const problems = [...report.errors, ...report.duplicates].sort((a, b) => a.line - b.line);
  return (
    <div className="grid gap-3" data-testid="import-report">
      {ok > 0 && (
        <Alert tone="success" title={`${ok} student${ok === 1 ? '' : 's'} added to the batch`}>
          <ul className="grid gap-0.5">
            {report.invited.length > 0 && <li>{report.invited.length} invited by email</li>}
            {report.added.length > 0 && (
              <li>{report.added.length} added without an email (share the invite link with them)</li>
            )}
            {report.alreadyJoined.length > 0 && (
              <li>{report.alreadyJoined.length} already had an account and are in</li>
            )}
          </ul>
        </Alert>
      )}
      {problems.length > 0 && (
        <Alert tone="warning" title={`${problems.length} row${problems.length === 1 ? '' : 's'} skipped`}>
          <ul className="grid max-h-48 gap-0.5 overflow-y-auto">
            {problems.map((p) => (
              <li key={`${p.line}-${p.raw}`}>
                Line {p.line}: {p.message}
              </li>
            ))}
          </ul>
        </Alert>
      )}
    </div>
  );
}
