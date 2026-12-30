import { and, asc, count, eq, inArray, isNull, lt } from "drizzle-orm";
import { db } from "@/db";
import {
  anomalies,
  attendances,
  locationPoints,
  users,
} from "@/db/schema";
import { haversineDistanceMeters } from "@/lib/mobile/geo";
import {
  getOperationalSettings,
  HH_MM_REGEX,
  type OperationalSettings,
} from "@/lib/settings/config";
import { getWibDateString } from "@/lib/time";

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Konversi tanggal WIB (YYYY-MM-DD) + jam WIB (HH:mm) menjadi objek Date UTC deterministik.
 */
export function wibDateTimeToUtc(workDate: string, hhmm: string): Date {
  if (!DATE_REGEX.test(workDate)) {
    throw new Error(`Format workDate tidak valid (harus YYYY-MM-DD): ${workDate}`);
  }
  if (!HH_MM_REGEX.test(hhmm)) {
    throw new Error(`Format jam WIB tidak valid (harus HH:mm): ${hhmm}`);
  }
  const [year, month, day] = workDate.split("-").map(Number);
  const [hour, minute] = hhmm.split(":").map(Number);
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0) - WIB_OFFSET_MS;
  return new Date(utcMs);
}

export interface AnomalyCheckTypeStats {
  detected: number;
  inserted: number;
  skippedDuplicates: number;
}

export interface AnomalyCheckResult {
  workDate: string;
  checkedAt: string;
  officersScanned: number;
  openAttendancesScanned: number;
  thresholds: Pick<
    OperationalSettings,
    | "signalLostMinutes"
    | "idleMinutes"
    | "idleRadiusM"
    | "absentAfterTimeWib"
    | "proofDistanceM"
    | "maxJumpSpeedKmh"
  >;
  byType: {
    tidak_absen: AnomalyCheckTypeStats;
    sinyal_hilang: AnomalyCheckTypeStats;
    diam_lama: AnomalyCheckTypeStats;
  };
  totalDetected: number;
  totalInserted: number;
  totalSkippedDuplicates: number;
}

interface PointRecord {
  id: number;
  attendanceId: number;
  latitude: number;
  longitude: number;
  recordedAt: Date;
}

async function insertAnomalyIdempotent(params: {
  officerId: number;
  type: "tidak_absen" | "sinyal_hilang" | "diam_lama";
  startedAt: Date;
  detail: Record<string, unknown>;
}): Promise<boolean> {
  const inserted = await db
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

/**
 * Jalankan pemeriksaan otomatis 3 anomali berbasis jadwal/polling:
 * 1. `tidak_absen`: petugas aktif belum absen pada `workDate` setelah jam batas absen WIB.
 * 2. `sinyal_hilang`: petugas check-in belum check-out tanpa titik lokasi baru > `signalLostMinutes`.
 * 3. `diam_lama`: petugas check-in belum check-out dengan klaster titik lokasi berurutan
 *    di dalam radius `idleRadiusM` selama > `idleMinutes`.
 *
 * Seluruh insert memakai `ON CONFLICT (officer_id, type, started_at) DO NOTHING`
 * dengan `started_at` deterministik sehingga 100% idempoten saat dijalankan berulang.
 */
export async function runAnomalyCheck(options?: {
  workDate?: string;
  now?: Date;
}): Promise<AnomalyCheckResult> {
  const now = options?.now ?? new Date();
  const workDate = options?.workDate?.trim() || getWibDateString(now);

  if (!DATE_REGEX.test(workDate)) {
    throw new Error(`Format tanggal tidak valid (harus YYYY-MM-DD): ${workDate}`);
  }

  const config = await getOperationalSettings();
  const absentAfterUtc = wibDateTimeToUtc(workDate, config.absentAfterTimeWib);

  const [activeOfficers, dayAttendances] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        officeId: users.officeId,
        coordinatorId: users.coordinatorId,
      })
      .from(users)
      .where(
        and(
          eq(users.role, "petugas"),
          eq(users.isActive, true),
          isNull(users.deletedAt)
        )
      )
      .orderBy(asc(users.id)),
    db
      .select({
        id: attendances.id,
        officerId: attendances.officerId,
        workDate: attendances.workDate,
        checkInAt: attendances.checkInAt,
        checkOutAt: attendances.checkOutAt,
        latitude: attendances.latitude,
        longitude: attendances.longitude,
      })
      .from(attendances)
      .where(eq(attendances.workDate, workDate)),
  ]);

  const attendanceByOfficerId = new Map(
    dayAttendances.map((a) => [a.officerId, a])
  );

  const openAttendances = dayAttendances.filter((a) => a.checkOutAt === null);
  const openAttendanceIds = openAttendances.map((a) => a.id);

  const pointsByAttendanceId = new Map<number, PointRecord[]>();
  if (openAttendanceIds.length > 0) {
    const rawPoints = await db
      .select({
        id: locationPoints.id,
        attendanceId: locationPoints.attendanceId,
        latitude: locationPoints.latitude,
        longitude: locationPoints.longitude,
        recordedAt: locationPoints.recordedAt,
      })
      .from(locationPoints)
      .where(
        and(
          inArray(locationPoints.attendanceId, openAttendanceIds),
          eq(locationPoints.isMock, false)
        )
      )
      .orderBy(asc(locationPoints.attendanceId), asc(locationPoints.recordedAt));

    for (const pt of rawPoints) {
      // Hanya pertimbangkan titik <= waktu referensi `now` (konsisten untuk simulasi nowIso)
      if (pt.recordedAt.getTime() > now.getTime()) continue;
      const list = pointsByAttendanceId.get(pt.attendanceId) ?? [];
      list.push(pt);
      pointsByAttendanceId.set(pt.attendanceId, list);
    }
  }

  const byType: AnomalyCheckResult["byType"] = {
    tidak_absen: { detected: 0, inserted: 0, skippedDuplicates: 0 },
    sinyal_hilang: { detected: 0, inserted: 0, skippedDuplicates: 0 },
    diam_lama: { detected: 0, inserted: 0, skippedDuplicates: 0 },
  };

  const recordOutcome = (
    type: "tidak_absen" | "sinyal_hilang" | "diam_lama",
    wasInserted: boolean
  ) => {
    byType[type].detected++;
    if (wasInserted) {
      byType[type].inserted++;
    } else {
      byType[type].skippedDuplicates++;
    }
  };

  const activeOfficerIds = new Set(activeOfficers.map((o) => o.id));
  const signalLostMs = config.signalLostMinutes * 60_000;
  const idleMs = config.idleMinutes * 60_000;

  // 1. Deteksi `tidak_absen` bila waktu referensi sudah mencapai/melewati batas jam absen WIB
  if (now.getTime() >= absentAfterUtc.getTime()) {
    for (const officer of activeOfficers) {
      if (attendanceByOfficerId.has(officer.id)) continue;

      const wasInserted = await insertAnomalyIdempotent({
        officerId: officer.id,
        type: "tidak_absen",
        startedAt: absentAfterUtc,
        detail: {
          source: "scheduled_detector",
          workDate,
          absentAfterTimeWib: config.absentAfterTimeWib,
          officeId: officer.officeId,
          checkedAt: now.toISOString(),
        },
      });
      recordOutcome("tidak_absen", wasInserted);
    }
  }

  // 2 & 3. Deteksi `sinyal_hilang` & `diam_lama` pada absensi terbuka milik petugas aktif
  for (const att of openAttendances) {
    if (!activeOfficerIds.has(att.officerId)) continue;
    // Abaikan jika check_in_at berada setelah `now` (mis. simulasi nowIso sebelum jam check-in)
    if (att.checkInAt.getTime() > now.getTime()) continue;

    const pts = pointsByAttendanceId.get(att.id) ?? [];

    // 2. `sinyal_hilang`
    const latestPoint = pts.length > 0 ? pts[pts.length - 1] : null;
    const referenceAt = latestPoint ? latestPoint.recordedAt : att.checkInAt;
    const elapsedMs = now.getTime() - referenceAt.getTime();

    if (elapsedMs > signalLostMs) {
      const wasInserted = await insertAnomalyIdempotent({
        officerId: att.officerId,
        type: "sinyal_hilang",
        startedAt: referenceAt,
        detail: {
          source: "scheduled_detector",
          workDate,
          attendanceId: att.id,
          lastPointAt: referenceAt.toISOString(),
          lastPointSource: latestPoint ? "location_points" : "check_in",
          lastLatitude: latestPoint ? latestPoint.latitude : att.latitude,
          lastLongitude: latestPoint ? latestPoint.longitude : att.longitude,
          elapsedMinutes: Math.round((elapsedMs / 60_000) * 10) / 10,
          thresholdMinutes: config.signalLostMinutes,
          checkedAt: now.toISOString(),
        },
      });
      recordOutcome("sinyal_hilang", wasInserted);
    }

    // 3. `diam_lama` (klaster titik berurutan dalam radius `idleRadiusM` > `idleMinutes`)
    if (pts.length >= 2) {
      let anchor = pts[0];
      let clusterEnd = pts[0];
      let clusterCount = 1;
      let maxSpreadM = 0;

      const evaluateCluster = async () => {
        const durationMs =
          clusterEnd.recordedAt.getTime() - anchor.recordedAt.getTime();
        if (clusterCount >= 2 && durationMs > idleMs) {
          const wasInserted = await insertAnomalyIdempotent({
            officerId: att.officerId,
            type: "diam_lama",
            startedAt: anchor.recordedAt,
            detail: {
              source: "scheduled_detector",
              workDate,
              attendanceId: att.id,
              clusterStartAt: anchor.recordedAt.toISOString(),
              clusterEndAt: clusterEnd.recordedAt.toISOString(),
              durationMinutes: Math.round((durationMs / 60_000) * 10) / 10,
              thresholdMinutes: config.idleMinutes,
              idleRadiusM: config.idleRadiusM,
              maxSpreadM: Math.round(maxSpreadM * 100) / 100,
              pointCount: clusterCount,
              latitude: anchor.latitude,
              longitude: anchor.longitude,
              checkedAt: now.toISOString(),
            },
          });
          recordOutcome("diam_lama", wasInserted);
        }
      };

      for (let i = 1; i < pts.length; i++) {
        const pt = pts[i];
        const dist = haversineDistanceMeters(
          anchor.latitude,
          anchor.longitude,
          pt.latitude,
          pt.longitude
        );
        if (dist <= config.idleRadiusM) {
          clusterEnd = pt;
          clusterCount++;
          if (dist > maxSpreadM) maxSpreadM = dist;
        } else {
          await evaluateCluster();
          anchor = pt;
          clusterEnd = pt;
          clusterCount = 1;
          maxSpreadM = 0;
        }
      }
      await evaluateCluster();
    }
  }

  const totalDetected =
    byType.tidak_absen.detected +
    byType.sinyal_hilang.detected +
    byType.diam_lama.detected;
  const totalInserted =
    byType.tidak_absen.inserted +
    byType.sinyal_hilang.inserted +
    byType.diam_lama.inserted;
  const totalSkippedDuplicates =
    byType.tidak_absen.skippedDuplicates +
    byType.sinyal_hilang.skippedDuplicates +
    byType.diam_lama.skippedDuplicates;

  return {
    workDate,
    checkedAt: now.toISOString(),
    officersScanned: activeOfficers.length,
    openAttendancesScanned: openAttendances.length,
    thresholds: {
      signalLostMinutes: config.signalLostMinutes,
      idleMinutes: config.idleMinutes,
      idleRadiusM: config.idleRadiusM,
      absentAfterTimeWib: config.absentAfterTimeWib,
      proofDistanceM: config.proofDistanceM,
      maxJumpSpeedKmh: config.maxJumpSpeedKmh,
    },
    byType,
    totalDetected,
    totalInserted,
    totalSkippedDuplicates,
  };
}

export interface LocationRetentionResult {
  dryRun: boolean;
  retentionDays: number;
  cutoffUtc: string;
  expiredCount: number;
  deletedCount: number;
}

/**
 * Helper retensi NFR-05: memangkas `location_points` yang lebih tua dari `locationRetentionDays` hari.
 * Default `dryRun = true` agar aman dan tidak menghapus data uji tanpa instruksi eksplisit.
 */
export async function runLocationRetention(options?: {
  dryRun?: boolean;
  now?: Date;
  retentionDays?: number;
}): Promise<LocationRetentionResult> {
  const dryRun = options?.dryRun ?? true;
  const now = options?.now ?? new Date();
  const retentionDays =
    options?.retentionDays ??
    (await getOperationalSettings()).locationRetentionDays;

  const cutoffUtc = new Date(
    now.getTime() - retentionDays * 24 * 60 * 60 * 1000
  );

  const [{ totalExpired }] = await db
    .select({ totalExpired: count() })
    .from(locationPoints)
    .where(lt(locationPoints.recordedAt, cutoffUtc));

  const expiredCount = Number(totalExpired);
  let deletedCount = 0;

  if (!dryRun && expiredCount > 0) {
    const deleted = await db
      .delete(locationPoints)
      .where(lt(locationPoints.recordedAt, cutoffUtc))
      .returning({ id: locationPoints.id });
    deletedCount = deleted.length;
  }

  return {
    dryRun,
    retentionDays,
    cutoffUtc: cutoffUtc.toISOString(),
    expiredCount,
    deletedCount,
  };
}
