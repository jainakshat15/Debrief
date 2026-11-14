import 'server-only';
import { defineRoute } from '@/lib/routes';
import { toDateKey } from '@/lib/dates';
import { resolveRange } from './range';
import { usageFilterSchema } from './schemas';
import { studentsCsv, teachersCsv } from './server/csv';
import { teacherSummary } from './server/usage';
import { notFound } from '@/lib/errors';

/** Route handlers of the admin console (mounted under src/app/admin). */

export const exportUsageCsv = defineRoute({
  name: '_admin.exportUsageCsv',
  auth: 'admin',
  query: usageFilterSchema,
  handler: async ({ query }) => {
    const range = resolveRange(query);
    const stamp = toDateKey(new Date());
    let body: string;
    let filename: string;
    if (query.teacher) {
      const teacher = await teacherSummary(query.teacher);
      if (!teacher) throw notFound('Teacher');
      body = await studentsCsv(query.teacher, range, query);
      filename = `debrief-students-${teacher.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${stamp}.csv`;
    } else {
      body = await teachersCsv(range, query);
      filename = `debrief-usage-by-teacher-${range.fromKey}-to-${range.toKey}.csv`;
    }
    return new Response(`﻿${body}`, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${filename}"`,
        'cache-control': 'no-store',
      },
    });
  },
});
