import { z } from "zod";
import { db, type DbClient } from "@/db";
import {
  anomalies,
  fieldStatusEnum,
  stageEnum,
  type AnomalyType,
  type FieldStatus,
} from "@/db/schema";

export const MAX_FUTURE_TIMESTAMP_SKEW_MS = 5 * 60 * 1000; // 5 menit

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const EXECUTION_FIELD_STATUSES = new Set<FieldStatus>([
  "padam",
  "copot_mcb",
  "bongkar",
]);

export function isExecutionFieldStatus(status: FieldStatus): boolean {
  return EXECUTION_FIELD_STATUSES.has(status);
}

export const mobileStageSchema = z.enum(stageEnum.enumValues);
export const mobileFieldStatusSchema = z.enum(fieldStatusEnum.enumValues);

export const latitudeSchema = z
  .number()
  .finite("Latitude harus berupa angka valid")
  .min(-90, "Latitude minimal -90")
  .max(90, "Latitude maksimal 90");

export const longitudeSchema = z
  .number()
  .finite("Longitude harus berupa angka valid")
  .min(-180, "Longitude minimal -180")
  .max(180, "Longitude maksimal 180");

export const nik16Schema = z
  .string()
  .trim()
  .regex(/^\d{16}$/, "NIK harus berupa 16 digit angka");

export const phoneSchema = z
  .string()
  .trim()
  .min(8, "Nomor HP minimal 8 karakter")
  .max(20, "Nomor HP maksimal 20 karakter")
  .regex(/^[+0-9][0-9\s-]{7,19}$/, "Format nomor HP tidak valid")
  .refine((val) => val.replace(/\D/g, "").length >= 8, {
    message: "Nomor HP minimal berisi 8 digit angka",
  });

export function parseFormNumber(raw: FormDataEntryValue | null): number | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

export function parseFormBoolean(
  raw: FormDataEntryValue | null,
  defaultValue = false
): boolean | null {
  if (raw === null || raw === undefined) return defaultValue;
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === "") return defaultValue;
  if (cleaned === "true" || cleaned === "1" || cleaned === "yes") return true;
  if (cleaned === "false" || cleaned === "0" || cleaned === "no") return false;
  return null;
}

export function parseFormOptionalString(
  raw: FormDataEntryValue | null
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Validasi timestamp ISO dari aplikasi mobile.
 * Menolak format tanggal rusak atau timestamp jauh di masa depan (> 5 menit).
 */
export function parseMobileTimestamp(
  raw: string | null | undefined,
  options: {
    defaultNow?: boolean;
    now?: Date;
    maxFutureSkewMs?: number;
    fieldLabel?: string;
  } = {}
): { ok: true; date: Date } | { ok: false; error: string } {
  const now = options.now ?? new Date();
  const maxSkew = options.maxFutureSkewMs ?? MAX_FUTURE_TIMESTAMP_SKEW_MS;
  const label = options.fieldLabel ?? "Timestamp";

  if (!raw || raw.trim() === "") {
    if (options.defaultNow) {
      return { ok: true, date: now };
    }
    return { ok: false, error: `${label} wajib diisi dalam format ISO UTC.` };
  }

  const parsed = new Date(raw.trim());
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: `${label} tidak memiliki format tanggal/waktu yang valid.` };
  }

  if (parsed.getTime() - now.getTime() > maxSkew) {
    return {
      ok: false,
      error: `${label} terlalu jauh di masa depan (maksimal 5 menit dari waktu server).`,
    };
  }

  // Tolak tahun tidak masuk akal (mis. < 2020)
  if (parsed.getUTCFullYear() < 2020) {
    return { ok: false, error: `${label} di luar rentang waktu yang valid.` };
  }

  return { ok: true, date: parsed };
}

type AnomalyExecutor = Pick<DbClient, "insert">;

export async function recordAnomaly(
  params: {
    officerId: number;
    type: AnomalyType;
    startedAt: Date;
    detail: Record<string, unknown>;
  },
  executor: AnomalyExecutor = db
): Promise<boolean> {
  const inserted = await executor
    .insert(anomalies)
    .values({
      officerId: params.officerId,
      type: params.type,
      startedAt: params.startedAt,
      detail: params.detail,
    })
    .onConflictDoNothing({
      target: [anomalies.officerId, anomalies.type, anomalies.startedAt],
    })
    .returning({ id: anomalies.id });

  return inserted.length > 0;
}
