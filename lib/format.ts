const MONTH_NAMES_ID = [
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

const rupiahFormatter = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 0,
});

const wibTimeOnlyFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/**
 * Format mata uang standar sesuai DESIGN.md: "Rp 1.250.000"
 */
export function formatRupiah(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "Rp 0";
  }
  const absFormatted = rupiahFormatter.format(Math.abs(Math.round(value)));
  return value < 0 ? `-Rp ${absFormatted}` : `Rp ${absFormatted}`;
}

/**
 * Format periode YYYYMM menjadi label terbaca, contoh "202612" -> "Des 2026".
 */
export function formatPeriodLabel(period: string | null | undefined): string {
  if (!period) return "—";
  const cleaned = period.trim();
  if (!/^\d{6}$/.test(cleaned)) return cleaned;
  const year = cleaned.slice(0, 4);
  const monthIdx = Number(cleaned.slice(4, 6)) - 1;
  if (monthIdx < 0 || monthIdx > 11) return cleaned;
  return `${MONTH_NAMES_ID[monthIdx]} ${year}`;
}

/**
 * Format nomor HP agar mudah dibaca (teks biasa, bukan tautan wa.me).
 */
export function formatPhonePlain(phone: string | null | undefined): string {
  if (!phone) return "—";
  const cleaned = phone.trim();
  if (!cleaned) return "—";
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length >= 10 && digits.length <= 13 && cleaned === digits) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(8)}`;
  }
  return cleaned;
}

/**
 * Format jam WIB untuk indikator polling: "09.15.40 WIB"
 * Menggunakan formatToParts agar 100% deterministik antara SSR (Node) dan semua browser.
 */
export function formatWibTimeOnly(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const parts = wibTimeOnlyFormatter.formatToParts(date);
  const hourRaw = parts.find((p) => p.type === "hour")?.value ?? "00";
  const hh = hourRaw === "24" ? "00" : hourRaw;
  const mm = parts.find((p) => p.type === "minute")?.value ?? "00";
  const ss = parts.find((p) => p.type === "second")?.value ?? "00";
  return `${hh}.${mm}.${ss} WIB`;
}

/**
 * Format persentase lokal Indonesia dengan tanda koma dan 1 angka desimal (default).
 * Deterministik tanpa bergantung pada perbedaan ICU antara server dan browser.
 * Contoh: 0.2 -> "0,2%", 76.5 -> "76,5%"
 */
export function formatPercentId(
  value: number | null | undefined,
  fractionDigits = 1
): string {
  const safe =
    value === null || value === undefined || !Number.isFinite(value)
      ? 0
      : value;
  const fixed = Math.abs(safe).toFixed(fractionDigits);
  const [intPart, decPart] = fixed.split(".");
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const sign = safe < 0 && Number(fixed) > 0 ? "-" : "";
  return decPart !== undefined
    ? `${sign}${groupedInt},${decPart}%`
    : `${sign}${groupedInt}%`;
}

/**
 * Format tanggal YYYY-MM-DD menjadi dd/MM/yyyy sesuai DESIGN.md.
 */
export function formatWibDateId(value: string | null | undefined): string {
  if (!value) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return value;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Format koordinat numerik ke 6 angka di belakang koma.
 */
export function formatCoordinate(
  lat: number | null | undefined,
  lng: number | null | undefined
): string {
  if (
    lat === null ||
    lat === undefined ||
    lng === null ||
    lng === undefined ||
    Number.isNaN(lat) ||
    Number.isNaN(lng)
  ) {
    return "—";
  }
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}
