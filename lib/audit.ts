import { db, type DbClient } from "@/db";
import { auditLogs } from "@/db/schema";

export type AuditAction =
  | "create"
  | "update"
  | "delete"
  | "read"
  | "unmask"
  | "export";

const SENSITIVE_KEYS = new Set([
  "password",
  "password_hash",
  "passwordhash",
  "nik",
  "nik_encrypted",
  "nikencrypted",
  "submitted_nik_encrypted",
  "submittednikencrypted",
  "token",
  "token_hash",
  "tokenhash",
]);

function sanitizeValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        continue;
      }
      out[key] = sanitizeValue(val);
    }
    return out;
  }
  return value;
}

export function sanitizeAuditPayload(
  data: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!data) return null;
  return sanitizeValue(data) as Record<string, unknown>;
}

type AuditExecutor = Pick<DbClient, "insert">;

export async function writeAuditLog(
  params: {
    actorId: number;
    action: AuditAction;
    entity: string;
    entityId: string | number;
    beforeData?: Record<string, unknown> | null;
    afterData?: Record<string, unknown> | null;
  },
  executor: AuditExecutor = db
): Promise<void> {
  await executor.insert(auditLogs).values({
    actorId: params.actorId,
    action: params.action,
    entity: params.entity,
    entityId: String(params.entityId),
    beforeData: sanitizeAuditPayload(params.beforeData),
    afterData: sanitizeAuditPayload(params.afterData),
  });
}
