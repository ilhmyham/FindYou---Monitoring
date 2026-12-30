const WIB_TIMEZONE = "Asia/Jakarta";
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

const MONTH_NAMES_SHORT_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

const wibDateTimePartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: WIB_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const wibDatePartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: WIB_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function getWibParts(date: Date) {
  const parts = wibDateTimePartsFormatter.formatToParts(date);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "00";
  const hourRaw = get("hour");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: hourRaw === "24" ? "00" : hourRaw,
    minute: get("minute"),
  };
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

/**
 * Format standar WIB: "30 Des 2026, 09.15 WIB"
 * Deterministik menggunakan formatToParts agar SSR dan seluruh browser selalu identik.
 */
export function formatWibDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return "—";
  const { year, month, day, hour, minute } = getWibParts(date);
  const monthLabel = MONTH_NAMES_SHORT_ID[Number(month) - 1] ?? month;
  return `${day} ${monthLabel} ${year}, ${hour}.${minute} WIB`;
}

/**
 * Format padat untuk sel tabel operasional: "30/12/2026 09:15 WIB"
 */
export function formatWibCompact(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return "—";
  const { year, month, day, hour, minute } = getWibParts(date);
  return `${day}/${month}/${year} ${hour}:${minute} WIB`;
}

/**
 * Tanggal hari ini dalam zona WIB dengan format YYYY-MM-DD.
 */
export function getWibDateString(reference: Date = new Date()): string {
  return wibDatePartsFormatter.format(reference);
}

/**
 * Hitung rentang awal & akhir hari WIB (00:00:00+07:00 s.d. 23:59:59.999+07:00)
 * sebagai objek Date UTC untuk query timestamptz (absensi, kuota edit 2x, filter audit).
 */
export function getWibDayBoundsUtc(wibDateStr?: string): {
  wibDate: string;
  startUtc: Date;
  endUtc: Date;
} {
  const target = wibDateStr ?? getWibDateString();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(target);
  if (!match) {
    throw new Error(`Format tanggal WIB tidak valid (harus YYYY-MM-DD): ${target}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const startMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - WIB_OFFSET_MS;
  const endMs = Date.UTC(year, month - 1, day, 23, 59, 59, 999) - WIB_OFFSET_MS;

  return {
    wibDate: target,
    startUtc: new Date(startMs),
    endUtc: new Date(endMs),
  };
}
