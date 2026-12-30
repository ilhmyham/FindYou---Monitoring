import {
  DEFAULT_ATTENDANCE_RADIUS_M,
  DEFAULT_MAX_EDITS_PER_DAY,
  DEFAULT_MAX_JUMP_SPEED_KMH,
  DEFAULT_MIN_JUMP_DISTANCE_M,
  DEFAULT_PROOF_DISTANCE_M,
  getOperationalSettings,
} from "@/lib/settings/config";

export const DEFAULT_EVIDENCE_RADIUS_M = DEFAULT_PROOF_DISTANCE_M;
export {
  DEFAULT_ATTENDANCE_RADIUS_M,
  DEFAULT_MAX_JUMP_SPEED_KMH,
  DEFAULT_MIN_JUMP_DISTANCE_M,
  DEFAULT_MAX_EDITS_PER_DAY,
};

export interface MobileThresholds {
  attendanceRadiusM: number;
  evidenceRadiusM: number;
  maxJumpSpeedKmh: number;
  minJumpDistanceM: number;
  maxEditsPerDay: number;
}

/**
 * Ambil ambang batas operasional mobile dari tabel `settings` melalui config tunggal.
 */
export async function getMobileThresholds(): Promise<MobileThresholds> {
  const cfg = await getOperationalSettings();
  return {
    attendanceRadiusM: cfg.attendanceRadiusM,
    evidenceRadiusM: cfg.proofDistanceM,
    maxJumpSpeedKmh: cfg.maxJumpSpeedKmh,
    minJumpDistanceM: cfg.minJumpDistanceM,
    maxEditsPerDay: cfg.maxEditsPerDay,
  };
}
