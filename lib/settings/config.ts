import { inArray } from "drizzle-orm";
import { z } from "zod";
import { db, type DbClient } from "@/db";
import { settings } from "@/db/schema";

export const DEFAULT_SIGNAL_LOST_MINUTES = 15;
export const DEFAULT_IDLE_MINUTES = 60;
export const DEFAULT_IDLE_RADIUS_M = 40;
export const DEFAULT_ABSENT_AFTER_TIME_WIB = "09:00";
export const DEFAULT_WORK_START_HOUR_WIB = "08:00";
export const DEFAULT_WORK_END_HOUR_WIB = "17:00";
export const DEFAULT_PROOF_DISTANCE_M = 100;
export const DEFAULT_ATTENDANCE_RADIUS_M = 100;
export const DEFAULT_MAX_JUMP_SPEED_KMH = 150;
export const DEFAULT_MIN_JUMP_DISTANCE_M = 500;
export const DEFAULT_LOCATION_RETENTION_DAYS = 90;
export const DEFAULT_MAX_EDITS_PER_DAY = 2;

export const HH_MM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface OperationalSettings {
  signalLostMinutes: number;
  idleMinutes: number;
  idleRadiusM: number;
  absentAfterTimeWib: string;
  workStartHourWib: string;
  workEndHourWib: string;
  proofDistanceM: number;
  attendanceRadiusM: number;
  maxJumpSpeedKmh: number;
  minJumpDistanceM: number;
  locationRetentionDays: number;
  maxEditsPerDay: number;
}

export const updateOperationalSettingsSchema = z
  .object({
    signalLostMinutes: z
      .number()
      .int("Batas sinyal hilang harus berupa bilangan bulat.")
      .min(1, "Batas sinyal hilang minimal 1 menit.")
      .max(1440, "Batas sinyal hilang maksimal 1440 menit.")
      .optional(),
    idleMinutes: z
      .number()
      .int("Batas diam lama harus berupa bilangan bulat.")
      .min(5, "Batas diam lama minimal 5 menit.")
      .max(1440, "Batas diam lama maksimal 1440 menit.")
      .optional(),
    idleRadiusM: z
      .number()
      .int("Radius klaster diam harus berupa bilangan bulat.")
      .min(10, "Radius klaster diam minimal 10 meter.")
      .max(500, "Radius klaster diam maksimal 500 meter.")
      .optional(),
    absentAfterTimeWib: z
      .string()
      .trim()
      .regex(HH_MM_REGEX, "Format jam batas absen harus HH:mm (contoh 09:00).")
      .optional(),
    workStartHourWib: z
      .string()
      .trim()
      .regex(HH_MM_REGEX, "Format jam mulai kerja harus HH:mm (contoh 08:00).")
      .optional(),
    workEndHourWib: z
      .string()
      .trim()
      .regex(HH_MM_REGEX, "Format jam selesai kerja harus HH:mm (contoh 17:00).")
      .optional(),
    proofDistanceM: z
      .number()
      .int("Radius bukti lapangan harus berupa bilangan bulat.")
      .min(10, "Radius bukti lapangan minimal 10 meter.")
      .max(5000, "Radius bukti lapangan maksimal 5000 meter.")
      .optional(),
    maxJumpSpeedKmh: z
      .number()
      .int("Kecepatan maksimal lompatan harus berupa bilangan bulat.")
      .min(20, "Kecepatan maksimal lompatan minimal 20 km/jam.")
      .max(1000, "Kecepatan maksimal lompatan maksimal 1000 km/jam.")
      .optional(),
    locationRetentionDays: z
      .number()
      .int("Masa retensi titik lokasi harus berupa bilangan bulat.")
      .min(7, "Masa retensi titik lokasi minimal 7 hari.")
      .max(3650, "Masa retensi titik lokasi maksimal 3650 hari.")
      .optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Minimal satu pengaturan harus diubah.",
  });

export type UpdateOperationalSettingsInput = z.infer<
  typeof updateOperationalSettingsSchema
>;

function asRecord(val: unknown): Record<string, unknown> | null {
  if (val && typeof val === "object" && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return null;
}

function readPositiveNumber(
  obj: Record<string, unknown> | null | undefined,
  keys: string[],
  fallback: number
): number {
  if (!obj) return fallback;
  for (const key of keys) {
    const raw = obj[key];
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      return raw;
    }
  }
  return fallback;
}

function readTimeString(
  obj: Record<string, unknown> | null | undefined,
  keys: string[],
  fallback: string
): string {
  if (!obj) return fallback;
  for (const key of keys) {
    const raw = obj[key];
    if (typeof raw === "string" && HH_MM_REGEX.test(raw.trim())) {
      return raw.trim();
    }
  }
  return fallback;
}

type SettingsReader = Pick<DbClient, "select">;
type SettingsWriter = Pick<DbClient, "select" | "insert">;

/**
 * Baca seluruh batas operasional & anomali dari tabel `settings` (sumber kebenaran tunggal).
 * Dipakai oleh detektor anomali, halaman /pengaturan, /peta, dan API mobile Tahap 4.
 */
export async function getOperationalSettings(
  executor: SettingsReader = db
): Promise<OperationalSettings> {
  const rows = await executor
    .select({ key: settings.key, value: settings.value })
    .from(settings)
    .where(
      inArray(settings.key, [
        "anomaly_thresholds",
        "retention_policy",
        "edit_daily_limit",
      ])
    );

  const byKey = new Map<string, Record<string, unknown> | null>(
    rows.map((r) => [r.key, asRecord(r.value)])
  );

  const anomalyCfg = byKey.get("anomaly_thresholds");
  const retentionCfg = byKey.get("retention_policy");
  const editCfg = byKey.get("edit_daily_limit");

  return {
    signalLostMinutes: Math.round(
      readPositiveNumber(
        anomalyCfg,
        ["signal_lost_minutes", "signalLostMinutes"],
        DEFAULT_SIGNAL_LOST_MINUTES
      )
    ),
    idleMinutes: Math.round(
      readPositiveNumber(
        anomalyCfg,
        ["idle_minutes", "idleMinutes"],
        DEFAULT_IDLE_MINUTES
      )
    ),
    idleRadiusM: Math.round(
      readPositiveNumber(
        anomalyCfg,
        ["idle_radius_m", "idleRadiusM"],
        DEFAULT_IDLE_RADIUS_M
      )
    ),
    absentAfterTimeWib: readTimeString(
      anomalyCfg,
      ["absent_after_time_wib", "absentAfterTimeWib"],
      DEFAULT_ABSENT_AFTER_TIME_WIB
    ),
    workStartHourWib: readTimeString(
      anomalyCfg,
      ["work_start_hour_wib", "workStartHourWib"],
      DEFAULT_WORK_START_HOUR_WIB
    ),
    workEndHourWib: readTimeString(
      anomalyCfg,
      ["work_end_hour_wib", "workEndHourWib"],
      DEFAULT_WORK_END_HOUR_WIB
    ),
    proofDistanceM: Math.round(
      readPositiveNumber(
        anomalyCfg,
        ["evidence_radius_m", "proof_distance_m", "proofDistanceM"],
        DEFAULT_PROOF_DISTANCE_M
      )
    ),
    attendanceRadiusM: Math.round(
      readPositiveNumber(
        anomalyCfg,
        ["attendance_radius_m", "attendanceRadiusM"],
        DEFAULT_ATTENDANCE_RADIUS_M
      )
    ),
    maxJumpSpeedKmh: Math.round(
      readPositiveNumber(
        anomalyCfg,
        ["max_jump_speed_kmh", "maxJumpSpeedKmh"],
        DEFAULT_MAX_JUMP_SPEED_KMH
      )
    ),
    minJumpDistanceM: Math.round(
      readPositiveNumber(
        anomalyCfg,
        ["min_jump_distance_m", "minJumpDistanceM"],
        DEFAULT_MIN_JUMP_DISTANCE_M
      )
    ),
    locationRetentionDays: Math.round(
      readPositiveNumber(
        retentionCfg,
        ["location_points_days", "locationRetentionDays"],
        DEFAULT_LOCATION_RETENTION_DAYS
      )
    ),
    maxEditsPerDay: Math.floor(
      readPositiveNumber(
        editCfg,
        ["max_edits_per_day", "maxEditsPerDay"],
        DEFAULT_MAX_EDITS_PER_DAY
      )
    ),
  };
}

/**
 * Simpan perubahan pengaturan ke tabel `settings` dengan menjaga kompatibilitas key Tahap 1–4.
 */
export async function saveOperationalSettings(
  input: UpdateOperationalSettingsInput,
  executor: SettingsWriter = db
): Promise<{ before: OperationalSettings; after: OperationalSettings }> {
  const before = await getOperationalSettings(executor);

  const after: OperationalSettings = {
    ...before,
    signalLostMinutes: input.signalLostMinutes ?? before.signalLostMinutes,
    idleMinutes: input.idleMinutes ?? before.idleMinutes,
    idleRadiusM: input.idleRadiusM ?? before.idleRadiusM,
    absentAfterTimeWib: input.absentAfterTimeWib ?? before.absentAfterTimeWib,
    workStartHourWib: input.workStartHourWib ?? before.workStartHourWib,
    workEndHourWib: input.workEndHourWib ?? before.workEndHourWib,
    proofDistanceM: input.proofDistanceM ?? before.proofDistanceM,
    maxJumpSpeedKmh: input.maxJumpSpeedKmh ?? before.maxJumpSpeedKmh,
    locationRetentionDays:
      input.locationRetentionDays ?? before.locationRetentionDays,
  };

  const anomalyValue = {
    attendance_radius_m: after.attendanceRadiusM,
    evidence_radius_m: after.proofDistanceM,
    signal_lost_minutes: after.signalLostMinutes,
    idle_minutes: after.idleMinutes,
    idle_radius_m: after.idleRadiusM,
    absent_after_time_wib: after.absentAfterTimeWib,
    work_start_hour_wib: after.workStartHourWib,
    work_end_hour_wib: after.workEndHourWib,
    max_jump_speed_kmh: after.maxJumpSpeedKmh,
    min_jump_distance_m: after.minJumpDistanceM,
  };

  await executor
    .insert(settings)
    .values({
      key: "anomaly_thresholds",
      value: anomalyValue,
    })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: anomalyValue },
    });

  const retentionValue = {
    location_points_days: after.locationRetentionDays,
  };

  await executor
    .insert(settings)
    .values({
      key: "retention_policy",
      value: retentionValue,
    })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: retentionValue },
    });

  return { before, after };
}
