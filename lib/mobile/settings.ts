import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";

export const DEFAULT_ATTENDANCE_RADIUS_M = 100;
export const DEFAULT_EVIDENCE_RADIUS_M = 100;
export const DEFAULT_MAX_JUMP_SPEED_KMH = 150;
export const DEFAULT_MIN_JUMP_DISTANCE_M = 500;
export const DEFAULT_MAX_EDITS_PER_DAY = 2;

export interface MobileThresholds {
  attendanceRadiusM: number;
  evidenceRadiusM: number;
  maxJumpSpeedKmh: number;
  minJumpDistanceM: number;
  maxEditsPerDay: number;
}

function readPositiveNumber(
  obj: Record<string, unknown> | null | undefined,
  key: string,
  fallback: number
): number {
  if (!obj) return fallback;
  const raw = obj[key];
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  return fallback;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  if (val && typeof val === "object" && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return null;
}

/**
 * Ambil ambang batas operasional mobile dari tabel `settings` dengan fallback konstanta.
 */
export async function getMobileThresholds(): Promise<MobileThresholds> {
  const rows = await db
    .select({ key: settings.key, value: settings.value })
    .from(settings)
    .where(inArray(settings.key, ["anomaly_thresholds", "edit_daily_limit"]));

  const byKey = new Map<string, Record<string, unknown> | null>(
    rows.map((r) => [r.key, asRecord(r.value)])
  );

  const anomalyCfg = byKey.get("anomaly_thresholds");
  const editCfg = byKey.get("edit_daily_limit");

  return {
    attendanceRadiusM: readPositiveNumber(
      anomalyCfg,
      "attendance_radius_m",
      DEFAULT_ATTENDANCE_RADIUS_M
    ),
    evidenceRadiusM: readPositiveNumber(
      anomalyCfg,
      "evidence_radius_m",
      DEFAULT_EVIDENCE_RADIUS_M
    ),
    maxJumpSpeedKmh: readPositiveNumber(
      anomalyCfg,
      "max_jump_speed_kmh",
      DEFAULT_MAX_JUMP_SPEED_KMH
    ),
    minJumpDistanceM: readPositiveNumber(
      anomalyCfg,
      "min_jump_distance_m",
      DEFAULT_MIN_JUMP_DISTANCE_M
    ),
    maxEditsPerDay: Math.floor(
      readPositiveNumber(editCfg, "max_edits_per_day", DEFAULT_MAX_EDITS_PER_DAY)
    ),
  };
}
