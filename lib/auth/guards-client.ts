import type { UserRole } from "@/db/schema";

/**
 * Helper hak kelola role murni untuk komponen Client (cerminan dari lib/auth/guards.ts).
 * Otorisasi sebenarnya tetap selalu ditegakkan di server pada setiap API route.
 */
export function canManageTargetRole(
  actorRole: UserRole,
  targetRole: UserRole
): boolean {
  if (actorRole === "superuser") {
    return (
      targetRole === "admin" ||
      targetRole === "koordinator" ||
      targetRole === "petugas"
    );
  }
  if (actorRole === "admin") {
    return targetRole === "koordinator" || targetRole === "petugas";
  }
  return false;
}

export function getManageableRoles(actorRole: UserRole): UserRole[] {
  if (actorRole === "superuser") {
    return ["admin", "koordinator", "petugas"];
  }
  if (actorRole === "admin") {
    return ["koordinator", "petugas"];
  }
  return [];
}
