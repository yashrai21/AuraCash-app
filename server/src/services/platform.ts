import type { Queryable } from '../db/index.js';
import type { AppContext } from '../context.js';

export async function notify(
  ctx: AppContext,
  userId: string,
  n: { kind: string; title: string; body: string; link?: string },
  client?: Queryable,
) {
  await ctx.db.query(
    'INSERT INTO notifications (user_id, kind, title, body, link) VALUES ($1, $2, $3, $4, $5)',
    [userId, n.kind, n.title, n.body, n.link ?? null],
    client,
  );
}

export async function audit(
  ctx: AppContext,
  entry: { actorId?: string | null; action: string; entity?: string; entityId?: string; meta?: Record<string, unknown>; ip?: string },
  client?: Queryable,
) {
  await ctx.db.query(
    'INSERT INTO audit_log (actor_id, action, entity, entity_id, meta, ip) VALUES ($1, $2, $3, $4, $5, $6)',
    [entry.actorId ?? null, entry.action, entry.entity ?? null, entry.entityId ?? null, JSON.stringify(entry.meta ?? {}), entry.ip ?? null],
    client,
  );
}

export async function nextReference(ctx: AppContext, prefix: 'REQ' | 'LN' | 'TXN' | 'CX', client?: Queryable) {
  const row = await ctx.db.one<{ n: number }>("SELECT nextval('reference_seq') AS n", [], client);
  return `AC-${prefix}-${row!.n}`;
}

export const inr = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
