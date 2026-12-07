import type { Endpoint } from 'payload';
import { can } from '@otonom/domain';
import type { Contractor } from '../payload-types.ts';
import { guard, jsonRes } from '../lib/access.ts';
import { auditRow } from '../lib/audit.ts';
import { cairoYear, confirmedYearTotal, CONTRACTOR_CSV_HEAD, contractorCsvRow } from '../lib/contractors.ts';
import { cairoDay } from '../lib/metrics.ts';
import { csvCell } from './final-release.ts';

const noStore = { 'cache-control': 'no-store' };

/** The owner's CSV (C4): the C1 fields + ordersCount + lastOrderAt, every cell safe from formula injection. */
export function contractorsCsv(docs: ReadonlyArray<Partial<Contractor> | Record<string, unknown>>): string {
  return '﻿' + [[...CONTRACTOR_CSV_HEAD], ...docs.map((d) => contractorCsvRow(d as Record<string, unknown>))].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

/**
 * R10 (C) contractor endpoints, staff-only on the admin host (not in PUBLIC_HOST_ENDPOINTS): MFA + role checked by
 * guard() on every call, answers never cached.
 */
export const contractorEndpoints: Endpoint[] = [
  // ---------------- Staff (leads.read, like the orders list): one contractor's orders and this year's confirmed total ----
  {
    path: '/contractor-orders/:id',
    method: 'get',
    handler: async (req) => {
      const g = guard(req, 'leads.read');
      if (g) return g;
      const id = String((req.routeParams as Record<string, unknown> | undefined)?.id ?? '');
      if (!/^\d{1,12}$/.test(id)) return jsonRes(400, { code: 'INVALID_ID' });
      const contractor = await req.payload.findByID({ collection: 'contractors', id, depth: 0, overrideAccess: true, disableErrors: true, req });
      if (!contractor) return jsonRes(404, { code: 'NOT_FOUND' });
      // read with the person's own access (orders: leads.read), newest first
      const r = await req.payload.find({
        collection: 'orders',
        where: { contractor: { equals: Number(id) } },
        sort: '-createdAt',
        depth: 0,
        pagination: false,
        overrideAccess: false,
        user: req.user,
        req,
        select: { code: true, status: true, totalEgp: true, createdAt: true },
      });
      const orders = r.docs.map((o) => ({ id: o.id, code: o.code, status: o.status, totalEgp: o.totalEgp ?? null, createdAt: o.createdAt }));
      const now = new Date();
      return jsonRes(200, { orders, year: cairoYear(now), yearTotalEgp: confirmedYearTotal(orders, now), canCreate: can((req.user as { role?: string }).role, 'leads.write') });
    },
  },
  // ---------------- Staff (OWNER): contractors export, same rules as the orders CSV ----------------
  {
    path: '/contractors-export',
    method: 'get',
    handler: async (req) => {
      const g = guard(req, 'leads.export');
      if (g) return g;
      const r = await req.payload.find({ collection: 'contractors', overrideAccess: true, depth: 0, pagination: false, sort: 'companyName', req });
      await auditRow(req, 'contractor.export', 'contractor', 'all', undefined, { rows: r.docs.length });
      return new Response(contractorsCsv(r.docs), { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="otonom-contractors-${cairoDay()}.csv"`, ...noStore } });
    },
  },
];
