import { and, gt, isNull, lt, or, sql } from "drizzle-orm";
import { ipBans, userIpEvents, type IpEvent } from "@db/schema";
import type { Database } from "@/lib/db";
import { MutationError } from "./mutations";

export const activeIpBanWhere = () =>
  and(isNull(ipBans.revokedAt), or(isNull(ipBans.expiresAt), gt(ipBans.expiresAt, sql`now()`)));

export async function findIpBan(db: Database, ip: string | null | undefined) {
  if (!ip) return null;
  const [ban] = await db
    .select({ id: ipBans.id, cidr: ipBans.cidr, reason: ipBans.reason, expiresAt: ipBans.expiresAt })
    .from(ipBans)
    .where(and(sql`${ip}::inet <<= ${ipBans.cidr}`, activeIpBanWhere()))
    .limit(1);
  return ban ?? null;
}

export async function assertIpAllowed(db: Database, ip: string | null | undefined): Promise<void> {
  if (await findIpBan(db, ip)) {
    throw new MutationError(403, "Requests from your network are blocked. Contact the moderators if this is a mistake.");
  }
}

export async function recordIpEvent(
  db: Database,
  userId: string,
  ip: string | null | undefined,
  event: IpEvent,
): Promise<void> {
  if (!ip) return;
  try {
    await db.insert(userIpEvents).values({ userId, ip, event });
  } catch (err) {
    console.error("[access] failed to record ip event", err);
  }
}

export async function purgeIpEvents(db: Database, retentionDays: number): Promise<number> {
  const rows = await db
    .delete(userIpEvents)
    .where(lt(userIpEvents.createdAt, sql`now() - make_interval(days => ${retentionDays})`))
    .returning({ id: userIpEvents.id });
  return rows.length;
}
