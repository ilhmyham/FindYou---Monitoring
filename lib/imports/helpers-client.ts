import type { ActiveOfficerOption } from "@/lib/imports/constants";

/**
 * Normalisasi kunci pencocokan nama petugas / koordinator / alias:
 * trim, gabung spasi ganda, dan case-insensitive (lowercase).
 */
export function normalizePersonKey(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

function stripParenthetical(raw: string): string {
  return raw.replace(/\s*\([^)]*\)\s*/g, " ").trim().replace(/\s+/g, " ");
}

/**
 * Cek kecocokan kolom KODIR terhadap koordinator petugas terkait (non-blocking warning).
 */
export function checkKodirMismatch(
  kodirRaw: string | null,
  officer: ActiveOfficerOption | null
): string | null {
  if (!kodirRaw || !officer) return null;
  const kodirKey = normalizePersonKey(kodirRaw);
  if (!kodirKey) return null;

  const candidates = new Set<string>();
  if (officer.coordinatorName) {
    candidates.add(normalizePersonKey(officer.coordinatorName));
    const stripped = normalizePersonKey(
      stripParenthetical(officer.coordinatorName)
    );
    if (stripped) candidates.add(stripped);
  }
  if (officer.coordinatorUsername) {
    candidates.add(normalizePersonKey(officer.coordinatorUsername));
  }

  if (candidates.size === 0) {
    return `KODIR di Excel ("${kodirRaw}") tidak dapat dicocokkan karena petugas belum memiliki koordinator.`;
  }

  if (!candidates.has(kodirKey)) {
    return `KODIR di Excel ("${kodirRaw}") berbeda dari koordinator petugas (${officer.coordinatorName ?? officer.coordinatorUsername}).`;
  }

  return null;
}

export function formatRupiah(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "—";
  }
  return `Rp ${Math.round(amount).toLocaleString("id-ID")}`;
}
