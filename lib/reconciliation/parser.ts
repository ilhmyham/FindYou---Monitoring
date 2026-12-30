import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import ExcelJS from "exceljs";
import type {
  ReconColumnMapping,
  ReconFileType,
  RequiredReconColumnKey,
} from "@/lib/reconciliation/constants";

/**
 * Modul parser terisolasi untuk file pembayaran / rekening koran (.xlsx & .csv).
 * Dirancang adaptif berbasis sinonim header + mapping manual kolom karena contoh
 * format resmi rekening koran PT DEI belum tersedia (Asumsi #9 PRD), sehingga
 * mudah diganti dengan adapter spesifik bank/PLN di kemudian hari.
 */

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

const HEADER_SYNONYMS: Record<keyof ReconColumnMapping, string[]> = {
  idpel: [
    "idpel",
    "id pelanggan",
    "idpel pln",
    "nomor pelanggan",
    "no pelanggan",
    "customer id",
  ],
  amount: [
    "amount",
    "nominal",
    "nominal bayar",
    "jumlah bayar",
    "total bayar",
    "nilai bayar",
    "pembayaran",
    "bayar",
    "rupiah",
  ],
  paidAt: [
    "paid at",
    "tgl bayar",
    "tanggal bayar",
    "waktu bayar",
    "tgl transaksi",
    "tanggal transaksi",
    "payment date",
    "tanggal pembayaran",
    "tgl pembayaran",
  ],
  externalRef: [
    "external ref",
    "referensi",
    "no referensi",
    "nomor referensi",
    "no ref",
    "nomor ref",
    "kode transaksi",
    "no bukti",
    "no mutasi",
    "reference",
  ],
  blAkhir: [
    "bl akhir",
    "blakhir",
    "periode",
    "blth",
    "bulan tagihan",
    "periode tagihan",
  ],
};

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  agu: 8,
  agt: 8,
  agustus: 8,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  des: 12,
  desember: 12,
  dec: 12,
  december: 12,
};

export interface RawTableRow {
  rowNumber: number;
  cells: Record<string, unknown>;
}

export interface ParsedPaymentRow {
  rowNumber: number;
  idpel: string;
  amount: number | null;
  paidAtUtc: Date | null;
  externalRef: string | null;
  blAkhir: string | null;
  dedupeKey: string | null;
  errors: string[];
}

export interface ParsePaymentFileResult {
  headers: string[];
  columnMapping: ReconColumnMapping;
  missingRequiredMappings: RequiredReconColumnKey[];
  totalDataRows: number;
  rows: ParsedPaymentRow[];
}

function normalizeHeaderForMatch(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[_\-/.]+/g, " ")
    .replace(/\s+/g, " ");
}

function isNaOrEmpty(raw: string | null | undefined): boolean {
  if (raw === null || raw === undefined) return true;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return true;
  return /^#n\/a$/i.test(trimmed);
}

function unwrapExcelCellValue(value: ExcelJS.CellValue): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "object") {
    if (value instanceof Date) return value;
    if ("result" in value) {
      return unwrapExcelCellValue(
        (value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue
      );
    }
    if (
      "richText" in value &&
      Array.isArray((value as ExcelJS.CellRichTextValue).richText)
    ) {
      return (value as ExcelJS.CellRichTextValue).richText
        .map((part) => part.text ?? "")
        .join("");
    }
    if (
      "text" in value &&
      typeof (value as ExcelJS.CellHyperlinkValue).text === "string"
    ) {
      return (value as ExcelJS.CellHyperlinkValue).text;
    }
    if (
      "error" in value &&
      typeof (value as ExcelJS.CellErrorValue).error === "string"
    ) {
      return (value as ExcelJS.CellErrorValue).error;
    }
  }
  return value;
}

function deduplicateHeaders(rawHeaders: string[]): string[] {
  const seen = new Map<string, number>();
  return rawHeaders.map((raw, idx) => {
    const cleaned = raw.trim().replace(/\s+/g, " ") || `Kolom ${idx + 1}`;
    const prev = seen.get(cleaned) ?? 0;
    seen.set(cleaned, prev + 1);
    return prev === 0 ? cleaned : `${cleaned} (${prev + 1})`;
  });
}

/**
 * Deteksi delimiter CSV otomatis dari baris pertama non-kosong (koma, titik koma, atau tab).
 */
function detectCsvDelimiter(text: string): string {
  const firstLine =
    text
      .split(/\r?\n/)
      .find((line) => line.trim().length > 0) ?? "";

  const candidates = [",", ";", "\t"];
  let best = ",";
  let bestCount = -1;

  for (const sep of candidates) {
    let inQuotes = false;
    let count = 0;
    for (let i = 0; i < firstLine.length; i++) {
      const ch = firstLine[i];
      if (ch === '"') {
        if (inQuotes && firstLine[i + 1] === '"') {
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (!inQuotes && ch === sep) {
        count++;
      }
    }
    if (count > bestCount) {
      bestCount = count;
      best = sep;
    }
  }

  return best;
}

/**
 * Parser CSV RFC-4180 yang mendukung tanda kutip, escape "", BOM UTF-8, dan CRLF/LF.
 */
function parseCsvMatrix(rawText: string): Array<{ rowNumber: number; values: string[] }> {
  const text = rawText.replace(/^\uFEFF/, "");
  const delimiter = detectCsvDelimiter(text);
  const records: Array<{ rowNumber: number; values: string[] }> = [];

  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;
  let lineNumber = 1;
  let rowStartLine = 1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") lineNumber++;
        currentField += ch;
      }
      continue;
    }

    if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") {
        i++;
      }
      currentRow.push(currentField);
      records.push({ rowNumber: rowStartLine, values: currentRow });
      currentRow = [];
      currentField = "";
      lineNumber++;
      rowStartLine = lineNumber;
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    records.push({ rowNumber: rowStartLine, values: currentRow });
  }

  return records;
}

async function readTabularFile(
  filePath: string,
  fileType: ReconFileType
): Promise<{ headers: string[]; rows: RawTableRow[] }> {
  if (fileType === "csv") {
    const rawText = await fs.readFile(filePath, "utf8");
    const matrix = parseCsvMatrix(rawText);

    const headerIdx = matrix.findIndex((r) =>
      r.values.some((v) => v.trim().length > 0)
    );
    if (headerIdx < 0) {
      return { headers: [], rows: [] };
    }

    const headers = deduplicateHeaders(matrix[headerIdx].values);
    const rows: RawTableRow[] = [];

    for (let i = headerIdx + 1; i < matrix.length; i++) {
      const rec = matrix[i];
      const hasAny = rec.values.some((v) => v.trim().length > 0);
      if (!hasAny) continue;

      const cells: Record<string, unknown> = {};
      for (let c = 0; c < headers.length; c++) {
        cells[headers[c]] = rec.values[c] ?? "";
      }
      rows.push({ rowNumber: rec.rowNumber, cells });
    }

    return { headers, rows };
  }

  // .xlsx via ExcelJS
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const sheet = workbook.worksheets[0];
  if (!sheet) {
    return { headers: [], rows: [] };
  }

  let headers: string[] = [];
  let headerRowIdx = -1;
  const colPositions: number[] = [];

  for (let r = 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const values = row.values;
    if (!Array.isArray(values)) continue;

    const rawHeaderCells: Array<{ colIdx: number; label: string }> = [];
    for (let c = 1; c < values.length; c++) {
      const unwrapped = unwrapExcelCellValue(values[c] as ExcelJS.CellValue);
      if (unwrapped !== null && unwrapped !== undefined && String(unwrapped).trim() !== "") {
        rawHeaderCells.push({ colIdx: c, label: String(unwrapped) });
      }
    }

    if (rawHeaderCells.length > 0) {
      headerRowIdx = r;
      headers = deduplicateHeaders(rawHeaderCells.map((h) => h.label));
      for (const h of rawHeaderCells) {
        colPositions.push(h.colIdx);
      }
      break;
    }
  }

  if (headerRowIdx < 0 || headers.length === 0) {
    return { headers: [], rows: [] };
  }

  const rows: RawTableRow[] = [];
  for (let r = headerRowIdx + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const values = row.values;
    if (!Array.isArray(values)) continue;

    let hasAny = false;
    const cells: Record<string, unknown> = {};
    for (let i = 0; i < headers.length; i++) {
      const colIdx = colPositions[i];
      const unwrapped = unwrapExcelCellValue(values[colIdx] as ExcelJS.CellValue);
      cells[headers[i]] = unwrapped;
      if (
        unwrapped !== null &&
        unwrapped !== undefined &&
        String(unwrapped).trim() !== ""
      ) {
        hasAny = true;
      }
    }

    if (!hasAny) continue;
    rows.push({ rowNumber: row.number, cells });
  }

  return { headers, rows };
}

/**
 * Deteksi pemetaan kolom otomatis berbasis sinonim header.
 */
export function detectReconColumnMapping(headers: string[]): ReconColumnMapping {
  const normalized = headers.map((h) => ({
    raw: h,
    norm: normalizeHeaderForMatch(h),
  }));

  const used = new Set<string>();
  const findFor = (field: keyof ReconColumnMapping): string | null => {
    const synonyms = HEADER_SYNONYMS[field];
    // 1. Exact match sinonim
    for (const syn of synonyms) {
      const exact = normalized.find((h) => !used.has(h.raw) && h.norm === syn);
      if (exact) {
        used.add(exact.raw);
        return exact.raw;
      }
    }
    return null;
  };

  return {
    idpel: findFor("idpel"),
    amount: findFor("amount"),
    paidAt: findFor("paidAt"),
    externalRef: findFor("externalRef"),
    blAkhir: findFor("blAkhir"),
  };
}

export function resolveEffectiveColumnMapping(
  headers: string[],
  override?: Partial<ReconColumnMapping> | null
): ReconColumnMapping {
  const detected = detectReconColumnMapping(headers);
  if (!override) return detected;

  const headerSet = new Set(headers);
  const pick = (
    key: keyof ReconColumnMapping
  ): string | null => {
    if (Object.prototype.hasOwnProperty.call(override, key)) {
      const candidate = override[key];
      if (!candidate) return null;
      return headerSet.has(candidate) ? candidate : null;
    }
    return detected[key];
  };

  return {
    idpel: pick("idpel"),
    amount: pick("amount"),
    paidAt: pick("paidAt"),
    externalRef: pick("externalRef"),
    blAkhir: pick("blAkhir"),
  };
}

/**
 * Parse IDPEL 12 karakter digit sebagai teks (mempertahankan nol di depan).
 */
export function parsePaymentIdpel(rawValue: unknown): {
  value: string;
  error: string | null;
} {
  if (rawValue === null || rawValue === undefined) {
    return { value: "", error: "IDPEL kosong." };
  }

  let text: string;
  if (typeof rawValue === "number") {
    if (!Number.isFinite(rawValue) || !Number.isInteger(rawValue) || rawValue < 0) {
      return {
        value: String(rawValue),
        error: "IDPEL tidak valid (format angka rusak).",
      };
    }
    text = rawValue.toFixed(0);
  } else {
    const rawStr = String(rawValue).trim();
    if (isNaOrEmpty(rawStr)) {
      return { value: "", error: "IDPEL kosong atau #N/A." };
    }
    const cleaned = rawStr.startsWith("'") ? rawStr.slice(1).trim() : rawStr;
    if (/^\d+(\.\d+)?e[+-]?\d+$/i.test(cleaned)) {
      return {
        value: cleaned,
        error:
          "IDPEL terbaca dalam notasi ilmiah. Format kolom IDPEL harus Teks (12 digit).",
      };
    }
    text = cleaned;
  }

  if (text.length !== 12) {
    return {
      value: text,
      error: `IDPEL harus tepat 12 digit (terbaca ${text.length} karakter).`,
    };
  }
  if (!/^\d{12}$/.test(text)) {
    return {
      value: text,
      error: "IDPEL harus terdiri dari 12 digit angka.",
    };
  }
  return { value: text, error: null };
}

/**
 * Parse nominal bayar Rupiah (> 0): dukung "1.250.000", "Rp 1.250.000", "1,250,000.00", angka murni.
 */
export function parsePaymentAmount(rawValue: unknown): {
  value: number | null;
  error: string | null;
} {
  if (rawValue === null || rawValue === undefined) {
    return { value: null, error: "Nominal bayar kosong." };
  }

  if (typeof rawValue === "number") {
    if (!Number.isFinite(rawValue)) {
      return { value: null, error: "Nominal bayar bukan angka valid." };
    }
    const rounded = Math.round(rawValue);
    if (Math.abs(rawValue - rounded) > 1e-4) {
      return {
        value: null,
        error: `Nominal bayar harus bilangan bulat Rupiah (${rawValue}).`,
      };
    }
    if (rounded <= 0) {
      return { value: null, error: "Nominal bayar harus lebih besar dari 0." };
    }
    if (!Number.isSafeInteger(rounded)) {
      return { value: null, error: "Nominal bayar melebihi batas aman." };
    }
    return { value: rounded, error: null };
  }

  const rawStr = String(rawValue).trim();
  if (isNaOrEmpty(rawStr)) {
    return { value: null, error: "Nominal bayar kosong." };
  }

  // Hapus prefix Rp / IDR & spasi
  let normalized = rawStr
    .replace(/^(?:rp\.?|idr)\s*/i, "")
    .replace(/\s+/g, "");

  // Tangani pemisah ribuan Indonesia ("1.250.000" / "1.250.000,00") vs internasional ("1,250,000" / "1,250,000.00")
  if (/^-?\d{1,3}(\.\d{3})+(,00?)?$/.test(normalized)) {
    normalized = normalized.replace(/\./g, "").replace(/,00?$/, "");
  } else if (/^-?\d{1,3}(,\d{3})+(\.00?)?$/.test(normalized)) {
    normalized = normalized.replace(/,/g, "").replace(/\.00?$/, "");
  } else if (/^-?\d+(\.0+|,0+)$/.test(normalized)) {
    normalized = normalized.replace(/[.,]0+$/, "");
  }

  if (!/^-?\d+$/.test(normalized)) {
    return {
      value: null,
      error: `Nominal bayar tidak valid ("${rawStr}").`,
    };
  }

  const parsed = Number(normalized);
  if (!Number.isSafeInteger(parsed)) {
    return { value: null, error: "Nominal bayar melebihi batas aman." };
  }
  if (parsed <= 0) {
    return { value: null, error: "Nominal bayar harus lebih besar dari 0." };
  }
  return { value: parsed, error: null };
}

function buildValidatedWibDateUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0
): Date | null {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    !Number.isInteger(second)
  ) {
    return null;
  }
  if (year < 2000 || year > 2100) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > 31) return null;
  if (hour < 0 || hour > 23) return null;
  if (minute < 0 || minute > 59) return null;
  if (second < 0 || second > 59) return null;

  // Validasi tanggal kalender riil (tolak 31 Feb, dll.)
  const probe = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }

  return new Date(probe.getTime() - WIB_OFFSET_MS);
}

/**
 * Parse tanggal/waktu pembayaran (Excel Date, serial number, ISO, DD-MM-YYYY, DD/MM/YYYY)
 * menjadi objek Date UTC dengan asumsi input tanpa offset zona waktu adalah WIB (Asia/Jakarta).
 */
export function parsePaymentDateToUtc(rawValue: unknown): {
  value: Date | null;
  error: string | null;
} {
  if (rawValue === null || rawValue === undefined) {
    return { value: null, error: "Tanggal bayar kosong." };
  }

  // ExcelJS membaca sel tanggal Excel sebagai Date yang komponen UTC-nya adalah waktu lokal Excel (WIB)
  if (rawValue instanceof Date) {
    if (Number.isNaN(rawValue.getTime())) {
      return { value: null, error: "Tanggal bayar tidak valid." };
    }
    const utc = buildValidatedWibDateUtc(
      rawValue.getUTCFullYear(),
      rawValue.getUTCMonth() + 1,
      rawValue.getUTCDate(),
      rawValue.getUTCHours(),
      rawValue.getUTCMinutes(),
      rawValue.getUTCSeconds()
    );
    if (!utc) {
      return { value: null, error: "Tanggal bayar di luar rentang valid (2000–2100)." };
    }
    return { value: utc, error: null };
  }

  // Excel serial number (hari sejak 1899-12-30)
  if (typeof rawValue === "number") {
    if (!Number.isFinite(rawValue) || rawValue < 36526 || rawValue > 73415) {
      return {
        value: null,
        error: `Tanggal bayar serial Excel tidak valid (${rawValue}).`,
      };
    }
    const excelEpochUtc = Date.UTC(1899, 11, 30);
    const ms = Math.round(rawValue * 86400 * 1000);
    const wall = new Date(excelEpochUtc + ms);
    const utc = buildValidatedWibDateUtc(
      wall.getUTCFullYear(),
      wall.getUTCMonth() + 1,
      wall.getUTCDate(),
      wall.getUTCHours(),
      wall.getUTCMinutes(),
      wall.getUTCSeconds()
    );
    return utc
      ? { value: utc, error: null }
      : { value: null, error: "Tanggal bayar serial Excel tidak valid." };
  }

  const rawStr = String(rawValue).trim();
  if (isNaOrEmpty(rawStr)) {
    return { value: null, error: "Tanggal bayar kosong." };
  }

  // 1. ISO-8601 dengan offset eksplisit (mis. 2026-12-30T10:15:00+07:00 atau 2026-12-30T03:15:00Z)
  if (
    /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(
      rawStr
    )
  ) {
    const parsed = new Date(rawStr.replace(" ", "T"));
    if (!Number.isNaN(parsed.getTime())) {
      const y = parsed.getUTCFullYear();
      if (y >= 2000 && y <= 2100) {
        return { value: parsed, error: null };
      }
    }
    return { value: null, error: `Tanggal bayar ISO tidak valid ("${rawStr}").` };
  }

  // Hapus akhiran "WIB" opsional pada input string
  const stripped = rawStr.replace(/\s+wib$/i, "").trim();

  // 2. YYYY-MM-DD atau YYYY/MM/DD dengan jam opsional (tanpa offset -> WIB)
  const ymdMatch =
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ,]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?$/.exec(
      stripped
    );
  if (ymdMatch) {
    const utc = buildValidatedWibDateUtc(
      Number(ymdMatch[1]),
      Number(ymdMatch[2]),
      Number(ymdMatch[3]),
      ymdMatch[4] ? Number(ymdMatch[4]) : 0,
      ymdMatch[5] ? Number(ymdMatch[5]) : 0,
      ymdMatch[6] ? Number(ymdMatch[6]) : 0
    );
    return utc
      ? { value: utc, error: null }
      : { value: null, error: `Tanggal bayar tidak valid ("${rawStr}").` };
  }

  // 3. DD-MM-YYYY atau DD/MM/YYYY dengan jam opsional (tanpa offset -> WIB)
  const dmyMatch =
    /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[T ,]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?$/.exec(
      stripped
    );
  if (dmyMatch) {
    const utc = buildValidatedWibDateUtc(
      Number(dmyMatch[3]),
      Number(dmyMatch[2]),
      Number(dmyMatch[1]),
      dmyMatch[4] ? Number(dmyMatch[4]) : 0,
      dmyMatch[5] ? Number(dmyMatch[5]) : 0,
      dmyMatch[6] ? Number(dmyMatch[6]) : 0
    );
    return utc
      ? { value: utc, error: null }
      : { value: null, error: `Tanggal bayar tidak valid ("${rawStr}").` };
  }

  // 4. DD MMM YYYY (nama bulan Indonesia/Inggris) dengan jam opsional -> WIB
  const namedMonthMatch =
    /^(\d{1,2})\s+([a-zA-Z]+)\s+(\d{4})(?:[ ,]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?$/.exec(
      stripped
    );
  if (namedMonthMatch) {
    const monthNum = MONTH_NAME_MAP[namedMonthMatch[2].toLowerCase()];
    if (monthNum) {
      const utc = buildValidatedWibDateUtc(
        Number(namedMonthMatch[3]),
        monthNum,
        Number(namedMonthMatch[1]),
        namedMonthMatch[4] ? Number(namedMonthMatch[4]) : 0,
        namedMonthMatch[5] ? Number(namedMonthMatch[5]) : 0,
        namedMonthMatch[6] ? Number(namedMonthMatch[6]) : 0
      );
      if (utc) return { value: utc, error: null };
    }
  }

  return {
    value: null,
    error: `Format tanggal bayar tidak dikenali ("${rawStr}"). Gunakan DD-MM-YYYY, YYYY-MM-DD, atau ISO.`,
  };
}

function parseOptionalBlAkhir(rawValue: unknown): {
  value: string | null;
  error: string | null;
} {
  if (rawValue === null || rawValue === undefined) {
    return { value: null, error: null };
  }
  if (rawValue instanceof Date) {
    if (Number.isNaN(rawValue.getTime())) {
      return { value: null, error: "Periode BL Akhir tidak valid." };
    }
    const y = rawValue.getUTCFullYear();
    const m = rawValue.getUTCMonth() + 1;
    return { value: `${y}${String(m).padStart(2, "0")}`, error: null };
  }
  if (typeof rawValue === "number") {
    if (!Number.isFinite(rawValue)) {
      return { value: null, error: "Periode BL Akhir tidak valid." };
    }
    const rounded = Math.round(rawValue);
    if (rounded >= 200001 && rounded <= 210012 && Math.abs(rawValue - rounded) < 1e-6) {
      const s = String(rounded);
      const m = Number(s.slice(4, 6));
      if (m >= 1 && m <= 12) return { value: s, error: null };
    }
    return { value: null, error: `Periode BL Akhir tidak valid (${rawValue}).` };
  }

  const rawStr = String(rawValue).trim();
  if (isNaOrEmpty(rawStr)) return { value: null, error: null };

  const direct = /^(\d{4})(\d{2})$/.exec(rawStr);
  if (direct) {
    const y = Number(direct[1]);
    const m = Number(direct[2]);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) {
      return { value: `${y}${String(m).padStart(2, "0")}`, error: null };
    }
  }
  const ym = /^(\d{4})[-/](\d{1,2})$/.exec(rawStr);
  if (ym) {
    const y = Number(ym[1]);
    const m = Number(ym[2]);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) {
      return { value: `${y}${String(m).padStart(2, "0")}`, error: null };
    }
  }
  const my = /^(\d{1,2})[-/](\d{4})$/.exec(rawStr);
  if (my) {
    const m = Number(my[1]);
    const y = Number(my[2]);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) {
      return { value: `${y}${String(m).padStart(2, "0")}`, error: null };
    }
  }
  return {
    value: null,
    error: `Periode BL Akhir tidak valid ("${rawStr}"), gunakan format YYYYMM.`,
  };
}

function parseOptionalExternalRef(rawValue: unknown): string | null {
  if (rawValue === null || rawValue === undefined) return null;
  const str = String(rawValue).trim().replace(/\s+/g, " ");
  if (isNaOrEmpty(str)) return null;
  return str.slice(0, 180);
}

/**
 * Hitung dedupe_key SHA-256 deterministik agar re-upload file yang sama 100% idempoten
 * dan baris ganda dalam file yang sama terdeteksi sebagai duplikat.
 */
export function computePaymentDedupeKey(params: {
  idpel: string;
  amount: number;
  paidAtUtc: Date;
  externalRef: string | null;
  blAkhir: string | null;
}): string {
  const payload = params.externalRef
    ? `extref|${params.externalRef.trim().toUpperCase()}|${params.idpel}|${params.amount}|${params.paidAtUtc.toISOString()}`
    : `row|${params.idpel}|${params.amount}|${params.paidAtUtc.toISOString()}|${params.blAkhir ?? ""}`;

  return createHash("sha256").update(payload, "utf8").digest("hex");
}

/**
 * Parse file pembayaran/rekening koran (.xlsx atau .csv) dari disk.
 */
export async function parsePaymentStatementFile(options: {
  filePath: string;
  fileType: ReconFileType;
  columnMappingOverride?: Partial<ReconColumnMapping> | null;
}): Promise<ParsePaymentFileResult> {
  const { headers, rows: rawRows } = await readTabularFile(
    options.filePath,
    options.fileType
  );

  const columnMapping = resolveEffectiveColumnMapping(
    headers,
    options.columnMappingOverride
  );

  const missingRequiredMappings: RequiredReconColumnKey[] = [];
  if (!columnMapping.idpel) missingRequiredMappings.push("idpel");
  if (!columnMapping.amount) missingRequiredMappings.push("amount");
  if (!columnMapping.paidAt) missingRequiredMappings.push("paidAt");

  if (missingRequiredMappings.length > 0) {
    return {
      headers,
      columnMapping,
      missingRequiredMappings,
      totalDataRows: rawRows.length,
      rows: [],
    };
  }

  const parsedRows: ParsedPaymentRow[] = rawRows.map((raw) => {
    const errors: string[] = [];

    const idpelRes = parsePaymentIdpel(raw.cells[columnMapping.idpel!]);
    if (idpelRes.error) errors.push(idpelRes.error);

    const amountRes = parsePaymentAmount(raw.cells[columnMapping.amount!]);
    if (amountRes.error) errors.push(amountRes.error);

    const dateRes = parsePaymentDateToUtc(raw.cells[columnMapping.paidAt!]);
    if (dateRes.error) errors.push(dateRes.error);

    const externalRef = columnMapping.externalRef
      ? parseOptionalExternalRef(raw.cells[columnMapping.externalRef])
      : null;

    let blAkhir: string | null = null;
    if (columnMapping.blAkhir) {
      const blRes = parseOptionalBlAkhir(raw.cells[columnMapping.blAkhir]);
      if (blRes.error) {
        errors.push(blRes.error);
      } else {
        blAkhir = blRes.value;
      }
    }

    const dedupeKey =
      errors.length === 0 &&
      idpelRes.value &&
      amountRes.value !== null &&
      dateRes.value !== null
        ? computePaymentDedupeKey({
            idpel: idpelRes.value,
            amount: amountRes.value,
            paidAtUtc: dateRes.value,
            externalRef,
            blAkhir,
          })
        : null;

    return {
      rowNumber: raw.rowNumber,
      idpel: idpelRes.value,
      amount: amountRes.value,
      paidAtUtc: dateRes.value,
      externalRef,
      blAkhir,
      dedupeKey,
      errors,
    };
  });

  return {
    headers,
    columnMapping,
    missingRequiredMappings: [],
    totalDataRows: rawRows.length,
    rows: parsedRows,
  };
}
