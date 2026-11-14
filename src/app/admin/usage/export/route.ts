import { exportUsageCsv } from '@/features/_admin/routes';

/** GET /admin/usage/export?range=…&org=…&q=…[&teacher=usr_…] → CSV (admins only). */
export const GET = exportUsageCsv;
