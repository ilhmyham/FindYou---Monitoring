import type { AnomalyType } from "@/db/schema";
import { formatCoordinate } from "@/lib/format";
import { formatWibCompact } from "@/lib/time";

function num(val: unknown): number | null {
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

function str(val: unknown): string | null {
  return typeof val === "string" && val.trim() ? val.trim() : null;
}

function formatMeters(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2).replace(".", ",")} km`;
  }
  return `${meters.toLocaleString("id-ID", { maximumFractionDigits: 2 })} m`;
}

/**
 * Ringkasan singkat satu baris terbaca manusia untuk sel tabel `/anomali`.
 */
export function formatAnomalySummary(
  type: AnomalyType,
  detail: Record<string, unknown> | null | undefined
): string {
  const d = detail ?? {};

  switch (type) {
    case "tidak_absen": {
      const workDate = str(d.workDate);
      const limit = str(d.absentAfterTimeWib);
      if (workDate && limit) {
        return `Belum absen pada ${workDate} melewati batas ${limit} WIB`;
      }
      return "Petugas aktif belum melakukan absen masuk sesuai jadwal WIB";
    }

    case "absen_luar_radius": {
      const dist = num(d.distanceM);
      const radius = num(d.allowedRadiusM);
      const office = str(d.officeName);
      const parts: string[] = [];
      if (dist !== null) {
        parts.push(
          `Jarak ${formatMeters(dist)}${radius !== null ? ` (batas ${radius} m)` : ""}`
        );
      }
      if (office) parts.push(`dari ${office}`);
      return parts.length > 0
        ? parts.join(" ")
        : "Percobaan absen di luar radius kantor";
    }

    case "lokasi_palsu": {
      const source = str(d.source);
      const sourceLabel =
        source === "attendance_check_in"
          ? "saat absen masuk"
          : source === "location_tracking"
          ? "saat tracking lokasi"
          : source === "report_create"
          ? "saat kirim laporan"
          : "dari perangkat mobile";
      const lat = num(d.latitude);
      const lng = num(d.longitude);
      const coord =
        lat !== null && lng !== null ? ` (${formatCoordinate(lat, lng)})` : "";
      return `Indikasi mock location ${sourceLabel}${coord}`;
    }

    case "lompatan_jarak": {
      const dist = num(d.distanceM);
      const speed = num(d.speedKmh);
      const secs = num(d.deltaSeconds);
      const parts: string[] = [];
      if (dist !== null) parts.push(`Perpindahan ${formatMeters(dist)}`);
      if (secs !== null) parts.push(`dalam ${secs} dtk`);
      if (speed !== null) {
        parts.push(
          `(~${speed.toLocaleString("id-ID", { maximumFractionDigits: 1 })} km/jam)`
        );
      }
      return parts.length > 0
        ? parts.join(" ")
        : "Terdeteksi lompatan jarak tidak wajar antar titik tracking";
    }

    case "bukti_jauh": {
      const dist = num(d.distanceM);
      const threshold = num(d.thresholdM);
      const idpel = str(d.idpel);
      const parts: string[] = [];
      if (idpel) parts.push(`IDPEL ${idpel}`);
      if (dist !== null) {
        parts.push(
          `jarak bukti ${formatMeters(dist)}${threshold !== null ? ` (batas ${threshold} m)` : ""}`
        );
      }
      return parts.length > 0
        ? parts.join(" • ")
        : "Titik bukti laporan melebihi radius dari lokasi pelanggan";
    }

    case "sinyal_hilang": {
      const elapsed = num(d.elapsedMinutes);
      const threshold = num(d.thresholdMinutes);
      const lastSrc = str(d.lastPointSource);
      const base =
        elapsed !== null
          ? `Tidak ada update lokasi selama ${elapsed.toLocaleString("id-ID", {
              maximumFractionDigits: 1,
            })} mnt${threshold !== null ? ` (batas ${threshold} mnt)` : ""}`
          : "Sinyal tracking petugas terputus melebihi batas waktu";
      if (lastSrc === "check_in") {
        return `${base} sejak absen masuk`;
      }
      return base;
    }

    case "diam_lama": {
      const dur = num(d.durationMinutes);
      const threshold = num(d.thresholdMinutes);
      const radius = num(d.idleRadiusM);
      const count = num(d.pointCount);
      if (dur !== null) {
        return `Bertahan di satu titik selama ${dur.toLocaleString("id-ID", {
          maximumFractionDigits: 1,
        })} mnt${threshold !== null ? ` (batas ${threshold} mnt)` : ""}${
          radius !== null ? `, radius ≤ ${radius} m` : ""
        }${count !== null ? ` (${count} titik)` : ""}`;
      }
      return "Petugas terdeteksi diam terlalu lama di satu area";
    }

    default:
      return "Terdeteksi anomali operasional";
  }
}

export interface AnomalyDetailRow {
  label: string;
  value: string;
  mono?: boolean;
}

/**
 * Daftar pasangan label-nilai terbaca manusia untuk dialog inspeksi `/anomali`.
 */
export function formatAnomalyDetailRows(
  type: AnomalyType,
  detail: Record<string, unknown> | null | undefined
): AnomalyDetailRow[] {
  const d = detail ?? {};
  const rows: AnomalyDetailRow[] = [];

  const workDate = str(d.workDate);
  if (workDate) rows.push({ label: "Tanggal Kerja (WIB)", value: workDate });

  const idpel = str(d.idpel);
  if (idpel) rows.push({ label: "IDPEL Pelanggan", value: idpel, mono: true });

  const officeName = str(d.officeName);
  if (officeName) rows.push({ label: "Kantor Absensi", value: officeName });

  const source = str(d.source);
  if (source) {
    const map: Record<string, string> = {
      attendance_check_in: "Absen Masuk Mobile",
      location_tracking: "Tracking Lokasi Mobile",
      report_create: "Pengiriman Laporan Lapangan",
      scheduled_detector: "Pemeriksa Anomali Otomatis",
    };
    rows.push({ label: "Sumber Deteksi", value: map[source] ?? source });
  }

  const distanceM = num(d.distanceM);
  if (distanceM !== null) {
    rows.push({ label: "Jarak Terukur", value: formatMeters(distanceM) });
  }

  const allowedRadiusM = num(d.allowedRadiusM) ?? num(d.thresholdM);
  if (allowedRadiusM !== null) {
    rows.push({ label: "Ambang Batas Radius", value: `${allowedRadiusM} m` });
  }

  const speedKmh = num(d.speedKmh);
  if (speedKmh !== null) {
    const thresholdKmh = num(d.thresholdKmh);
    rows.push({
      label: "Kecepatan Implisit",
      value: `${speedKmh.toLocaleString("id-ID", {
        maximumFractionDigits: 1,
      })} km/jam${thresholdKmh !== null ? ` (batas ${thresholdKmh} km/jam)` : ""}`,
    });
  }

  const deltaSeconds = num(d.deltaSeconds);
  if (deltaSeconds !== null) {
    rows.push({ label: "Selisih Waktu", value: `${deltaSeconds} detik` });
  }

  const elapsedMinutes = num(d.elapsedMinutes);
  if (elapsedMinutes !== null) {
    const thresholdMin = num(d.thresholdMinutes);
    rows.push({
      label: "Durasi Tanpa Sinyal",
      value: `${elapsedMinutes.toLocaleString("id-ID", {
        maximumFractionDigits: 1,
      })} menit${thresholdMin !== null ? ` (batas ${thresholdMin} menit)` : ""}`,
    });
  }

  const durationMinutes = num(d.durationMinutes);
  if (durationMinutes !== null) {
    const thresholdMin = num(d.thresholdMinutes);
    rows.push({
      label: "Durasi Diam",
      value: `${durationMinutes.toLocaleString("id-ID", {
        maximumFractionDigits: 1,
      })} menit${thresholdMin !== null ? ` (batas ${thresholdMin} menit)` : ""}`,
    });
  }

  const idleRadiusM = num(d.idleRadiusM);
  if (idleRadiusM !== null) {
    const maxSpread = num(d.maxSpreadM);
    rows.push({
      label: "Radius Klaster Diam",
      value: `≤ ${idleRadiusM} m${
        maxSpread !== null ? ` (sebaran maks ${formatMeters(maxSpread)})` : ""
      }`,
    });
  }

  const pointCount = num(d.pointCount);
  if (pointCount !== null) {
    rows.push({ label: "Jumlah Titik Klaster", value: `${pointCount} titik` });
  }

  const absentAfter = str(d.absentAfterTimeWib);
  if (absentAfter) {
    rows.push({ label: "Batas Jam Absen WIB", value: `${absentAfter} WIB` });
  }

  const lastPointAt = str(d.lastPointAt);
  if (lastPointAt) {
    rows.push({
      label: "Titik Terakhir Tercatat",
      value: formatWibCompact(lastPointAt),
    });
  }

  const clusterStartAt = str(d.clusterStartAt);
  const clusterEndAt = str(d.clusterEndAt);
  if (clusterStartAt && clusterEndAt) {
    rows.push({
      label: "Rentang Waktu Diam",
      value: `${formatWibCompact(clusterStartAt)} s.d. ${formatWibCompact(clusterEndAt)}`,
    });
  }

  const lat = num(d.latitude) ?? num(d.lastLatitude) ?? num(d.reportLatitude);
  const lng = num(d.longitude) ?? num(d.lastLongitude) ?? num(d.reportLongitude);
  if (lat !== null && lng !== null) {
    rows.push({
      label: "Koordinat Kejadian",
      value: formatCoordinate(lat, lng),
      mono: true,
    });
  }

  const custLat = num(d.customerLatitude);
  const custLng = num(d.customerLongitude);
  if (custLat !== null && custLng !== null) {
    rows.push({
      label: "Koordinat Pelanggan",
      value: formatCoordinate(custLat, custLng),
      mono: true,
    });
  }

  if (type === "lompatan_jarak" && typeof d.from === "object" && d.from && typeof d.to === "object" && d.to) {
    const fromObj = d.from as Record<string, unknown>;
    const toObj = d.to as Record<string, unknown>;
    const fLat = num(fromObj.latitude);
    const fLng = num(fromObj.longitude);
    const tLat = num(toObj.latitude);
    const tLng = num(toObj.longitude);
    if (fLat !== null && fLng !== null) {
      rows.push({
        label: "Titik Asal",
        value: formatCoordinate(fLat, fLng),
        mono: true,
      });
    }
    if (tLat !== null && tLng !== null) {
      rows.push({
        label: "Titik Tujuan",
        value: formatCoordinate(tLat, tLng),
        mono: true,
      });
    }
  }

  const accuracyM = num(d.accuracyM);
  if (accuracyM !== null) {
    rows.push({ label: "Akurasi GPS", value: `±${accuracyM} m` });
  }

  return rows;
}
