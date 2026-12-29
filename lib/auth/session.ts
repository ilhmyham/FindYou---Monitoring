import crypto from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { db, type DbClient } from "@/db";
import {
  offices,
  sessions,
  users,
  type SessionChannel,
  type UserRole,
} from "@/db/schema";
import {
  getAuthSecret,
  getMobileSessionTtlMs,
  isSessionCookieSecure,
} from "@/lib/env";

export const SESSION_COOKIE_NAME = "pln_session";

const WEB_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 hari
const LAST_USED_UPDATE_INTERVAL_MS = 5 * 60 * 1000; // 5 menit

export interface AuthenticatedUser {
  id: number;
  name: string;
  username: string;
  role: UserRole;
  coordinatorId: number | null;
  officeId: number | null;
  officeName: string | null;
  isActive: boolean;
}

export interface ActiveSession {
  sessionId: string;
  channel: SessionChannel;
  expiresAt: Date;
  user: AuthenticatedUser;
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashSessionToken(rawToken: string): string {
  return crypto
    .createHmac("sha256", getAuthSecret())
    .update(rawToken)
    .digest("hex");
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

export async function createSession(
  userId: number,
  channel: SessionChannel
): Promise<{ sessionId: string; token: string; expiresAt: Date }> {
  const token = generateOpaqueToken();
  const tokenHash = hashSessionToken(token);
  const ttlMs =
    channel === "web" ? WEB_SESSION_TTL_MS : getMobileSessionTtlMs();
  const expiresAt = new Date(Date.now() + ttlMs);

  const [inserted] = await db
    .insert(sessions)
    .values({
      userId,
      tokenHash,
      channel,
      expiresAt,
      lastUsedAt: new Date(),
    })
    .returning({ id: sessions.id });

  return {
    sessionId: inserted.id,
    token,
    expiresAt,
  };
}

export async function setWebSessionCookie(
  token: string,
  expiresAt: Date
): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSessionCookieSecure(),
    path: "/",
    expires: expiresAt,
  });
}

export async function clearWebSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isSessionCookieSecure(),
    path: "/",
    maxAge: 0,
  });
}

export async function validateSessionToken(
  rawToken: string | null | undefined,
  allowedChannels?: SessionChannel[]
): Promise<ActiveSession | null> {
  if (!rawToken) return null;

  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      sessionId: sessions.id,
      channel: sessions.channel,
      expiresAt: sessions.expiresAt,
      lastUsedAt: sessions.lastUsedAt,
      userId: users.id,
      name: users.name,
      username: users.username,
      role: users.role,
      coordinatorId: users.coordinatorId,
      officeId: users.officeId,
      isActive: users.isActive,
      officeName: offices.name,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .leftJoin(offices, eq(users.officeId, offices.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        gt(sessions.expiresAt, now),
        eq(users.isActive, true),
        isNull(users.deletedAt)
      )
    )
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  if (allowedChannels && !allowedChannels.includes(row.channel)) {
    return null;
  }

  // Petugas khusus aplikasi mobile, tidak pernah diizinkan pada sesi web;
  // sebaliknya sesi mobile hanya untuk role petugas.
  if (row.channel === "web" && row.role === "petugas") {
    return null;
  }
  if (row.channel === "mobile" && row.role !== "petugas") {
    return null;
  }

  if (
    !row.lastUsedAt ||
    now.getTime() - row.lastUsedAt.getTime() > LAST_USED_UPDATE_INTERVAL_MS
  ) {
    await db
      .update(sessions)
      .set({ lastUsedAt: now })
      .where(eq(sessions.id, row.sessionId));
  }

  return {
    sessionId: row.sessionId,
    channel: row.channel,
    expiresAt: row.expiresAt,
    user: {
      id: row.userId,
      name: row.name,
      username: row.username,
      role: row.role,
      coordinatorId: row.coordinatorId,
      officeId: row.officeId,
      officeName: row.officeName ?? null,
      isActive: row.isActive,
    },
  };
}

export async function revokeSessionByToken(rawToken: string): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

type SessionExecutor = Pick<DbClient, "delete">;

/**
 * Cabut seluruh sesi aktif (web & mobile) milik pengguna.
 * Wajib dipanggil saat soft-delete, penonaktifan akun (is_active = false), atau ubah password.
 */
export async function revokeAllUserSessions(
  userId: number,
  executor: SessionExecutor = db
): Promise<void> {
  await executor.delete(sessions).where(eq(sessions.userId, userId));
}
