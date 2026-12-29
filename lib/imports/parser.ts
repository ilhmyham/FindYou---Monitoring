import ExcelJS from "exceljs";
import {
  ARREARS_EXTRA_COLUMNS,
  REQUIRED_EXCEL_HEADERS,
  type ActiveOfficerOption,
  type ImportPreviewSummary,
  type ParsedImportRecord,
  type PreviewRowItem,
  type UnmappedOfficerItem,
} from "@/lib/imports/constants";
import {
  checkKodirMismatch,
  formatRupiah,
  normalizePersonKey,
} from "@/lib/imports/helpers-client";

export { checkKodirMismatch, normalizePersonKey };

/**
 * Normalisasi header kolom: trim spasi ujung, gabung spasi ganda, uppercase.
 * Menangani kasus PRD 6.3 seperti "PRATUL " dan "LUNAS ".
 */
export function normalizeHeader(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toUpperCase();
}

/**
 * Rapikan spasi untuk teks biasa (nama pelanggan, alamat, dll.).
 */
export function normalizeText(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

/**
 * Cek apakah nilai string dianggap kosong atau #N/A (case-insensitive).
 */
export function isNaOrEmpty(raw: string | null | undefined): boolean {
  if (raw === null || raw === undefined) return true;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return true;
  return /^#n\/a$/i.test(trimmed);
}

/**
 * Ekstrak nilai primitif dari sel ExcelJS (menangani formula, richText, hyperlink, error, Date).
 */
function unwrapExcelCellValue(value: ExcelJS.CellValue): unknown {
  if (value === null || value === undefined) return null;

  if (typeof value === "object") {
    if (value instanceof Date) return value;

    // Formula cell: { formula, result }
    if ("result" in value) {
      return unwrapExcelCellValue(
        (value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue
      );
    }

    // Rich text cell: { richText: [{ text }] }
    if ("richText" in value && Array.isArray((value as ExcelJS.CellRichTextValue).richText)) {
      return (value as ExcelJS.CellRichTextValue).richText
        .map((part) => part.text ?? "")
        .join("");
    }

    // Hyperlink cell: { text, hyperlink }
    if ("text" in value && typeof (value as ExcelJS.CellHyperlinkValue).text === "string") {
      return (value as ExcelJS.CellHyperlinkValue).text;
    }

    // Excel error cell: { error: '#N/A' | '#VALUE!' | ... }
    if ("error" in value && typeof (value as ExcelJS.CellErrorValue).error === "string") {
      return (value as ExcelJS.CellErrorValue).error;
    }
  }

  return value;
}

/**
 * Ubah nilai sel menjadi teks bersih; #N/A atau kosong -> null.
 */
function cellToNullableString(rawValue: unknown): string | null {
  if (rawValue === null || rawValue === undefined) return null;

  if (rawValue instanceof Date) {
    if (Number.isNaN(rawValue.getTime())) return null;
    const yyyy = rawValue.getUTCFullYear();
    const mm = String(rawValue.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(rawValue.getUTCDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  if (typeof rawValue === "number") {
    if (!Number.isFinite(rawValue)) return null;
    return String(rawValue);
  }

  if (typeof rawValue === "boolean") {
    return rawValue ? "TRUE" : "FALSE";
  }

  const str = String(rawValue);
  if (isNaOrEmpty(str)) return null;
  const cleaned = normalizeText(str);
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Parse IDPEL selalu sebagai teks 12 karakter digit (cegah notasi ilmiah / kehilangan nol depan).
 */
function parseIdpel(rawValue: unknown): { value: string; error: string | null } {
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
    // Gunakan toFixed(0) agar angka 12 digit tidak terformat ke notasi ilmiah
    text = rawValue.toFixed(0);
  } else {
    const rawStr = String(rawValue).trim();
    if (isNaOrEmpty(rawStr)) {
      return { value: "", error: "IDPEL kosong atau #N/A." };
    }
    // Tangani string dengan apostrof pembuka dari Excel jika ada
    const cleaned = rawStr.startsWith("'") ? rawStr.slice(1).trim() : rawStr;
    // Deteksi notasi ilmiah di teks (mis. 5.30001E+11)
    if (/^\d+(\.\d+)?e[+-]?\d+$/i.test(cleaned)) {
      return {
        value: cleaned,
        error:
          "IDPEL terbaca dalam notasi ilmiah. Format kolom IDPEL di Excel harus Teks (12 karakter).",
      };
    }
    text = cleaned;
  }

  if (text.length !== 12) {
    return {
      value: text,
      error: `IDPEL harus tepat 12 karakter (terbaca ${text.length} karakter).`,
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
 * Normalisasi BL Awal / BL Akhir ke format YYYYMM.
 * Menangani string ("202612", "2026-12", "12/2026"), angka (202612), tanggal Excel (Date / serial).
 */
function parseYearMonth(
  rawValue: unknown,
  label: "BL Awal" | "BL Akhir"
): { value: string | null; error: string | null } {
  if (rawValue === null || rawValue === undefined) {
    return { value: null, error: `${label} wajib diisi (format YYYYMM).` };
  }

  if (rawValue instanceof Date) {
    if (Number.isNaN(rawValue.getTime())) {
      return { value: null, error: `${label} tidak valid.` };
    }
    const year = rawValue.getUTCFullYear();
    const month = rawValue.getUTCMonth() + 1;
    if (year < 1990 || year > 2100) {
      return { value: null, error: `${label} di luar rentang tahun wajar.` };
    }
    return {
      value: `${year}${String(month).padStart(2, "0")}`,
      error: null,
    };
  }

  if (typeof rawValue === "number") {
    if (!Number.isFinite(rawValue)) {
      return { value: null, error: `${label} tidak valid.` };
    }
    const rounded = Math.round(rawValue);
    // Format angka langsung YYYYMM (mis. 202612)
    if (rounded >= 199001 && rounded <= 210012 && Math.abs(rawValue - rounded) < 1e-6) {
      const str = String(rounded);
      const month = Number(str.slice(4, 6));
      if (month >= 1 && month <= 12) {
        return { value: str, error: null };
      }
    }
    // Fallback Excel date serial number (sekitar 1990..2100 => 32874..73050)
    if (rawValue >= 32874 && rawValue <= 73050) {
      const excelEpochUtc = Date.UTC(1899, 11, 30);
      const d = new Date(excelEpochUtc + Math.floor(rawValue) * 86400 * 1000);
      const year = d.getUTCFullYear();
      const month = d.getUTCMonth() + 1;
      return {
        value: `${year}${String(month).padStart(2, "0")}`,
        error: null,
      };
    }
    return { value: null, error: `${label} tidak valid (${rawValue}).` };
  }

  const rawStr = String(rawValue).trim();
  if (isNaOrEmpty(rawStr)) {
    return { value: null, error: `${label} wajib diisi (format YYYYMM).` };
  }

  // Format YYYYMM
  const directMatch = /^(\d{4})(\d{2})$/.exec(rawStr);
  if (directMatch) {
    const year = Number(directMatch[1]);
    const month = Number(directMatch[2]);
    if (year >= 1990 && year <= 2100 && month >= 1 && month <= 12) {
      return { value: `${year}${String(month).padStart(2, "0")}`, error: null };
    }
  }

  // Format YYYY-MM atau YYYY/MM atau YYYY-MM-DD
  const ymdMatch = /^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?$/.exec(rawStr);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    if (year >= 1990 && year <= 2100 && month >= 1 && month <= 12) {
      return { value: `${year}${String(month).padStart(2, "0")}`, error: null };
    }
  }

  // Format MM/YYYY atau MM-YYYY
  const myMatch = /^(\d{1,2})[-/](\d{4})$/.exec(rawStr);
  if (myMatch) {
    const month = Number(myMatch[1]);
    const year = Number(myMatch[2]);
    if (year >= 1990 && year <= 2100 && month >= 1 && month <= 12) {
      return { value: `${year}${String(month).padStart(2, "0")}`, error: null };
    }
  }

  return {
    value: null,
    error: `${label} tidak valid ("${rawStr}"), gunakan format YYYYMM.`,
  };
}

/**
 * Parse angka integer Rupiah/bilangan bulat dari sel Excel.
 */
function parseIntegerValue(
  rawValue: unknown,
  label: string,
  options: { required: boolean; min: number }
): { value: number | null; error: string | null } {
  if (rawValue === null || rawValue === undefined) {
    return options.required
      ? { value: null, error: `${label} wajib diisi.` }
      : { value: null, error: null };
  }

  if (typeof rawValue === "number") {
    if (!Number.isFinite(rawValue)) {
      return { value: null, error: `${label} bukan angka valid.` };
    }
    const rounded = Math.round(rawValue);
    if (Math.abs(rawValue - rounded) > 1e-4) {
      return { value: null, error: `${label} harus berupa bilangan bulat (${rawValue}).` };
    }
    if (rounded < options.min) {
      return {
        value: null,
        error: `${label} harus bernilai minimal ${options.min}.`,
      };
    }
    if (!Number.isSafeInteger(rounded)) {
      return { value: null, error: `${label} melebihi batas bilangan bulat aman.` };
    }
    return { value: rounded, error: null };
  }

  const rawStr = String(rawValue).trim();
  if (isNaOrEmpty(rawStr)) {
    return options.required
      ? { value: null, error: `${label} wajib diisi.` }
      : { value: null, error: null };
  }

  // Bersihkan prefix "Rp" dan spasi
  let normalized = rawStr.replace(/^rp\.?\s*/i, "").replace(/\s+/g, "");

  // Tangani format ribuan Indonesia ("1.250.000" atau "1.250.000,00") vs internasional ("1,250,000")
  if (/^-?\d{1,3}(\.\d{3})+(,00)?$/.test(normalized)) {
    normalized = normalized.replace(/\./g, "").replace(/,00$/, "");
  } else if (/^-?\d{1,3}(,\d{3})+(\.00)?$/.test(normalized)) {
    normalized = normalized.replace(/,/g, "").replace(/\.00$/, "");
  } else if (/^-?\d+(\.0+|,0+)$/.test(normalized)) {
    normalized = normalized.replace(/[.,]0+$/, "");
  }

  if (!/^-?\d+$/.test(normalized)) {
    return { value: null, error: `${label} bukan angka valid ("${rawStr}").` };
  }

  const parsed = Number(normalized);
  if (!Number.isSafeInteger(parsed)) {
    return { value: null, error: `${label} melebihi batas angka aman.` };
  }
  if (parsed < options.min) {
    return {
      value: null,
      error: `${label} harus bernilai minimal ${options.min}.`,
    };
  }

  return { value: parsed, error: null };
}

/**
 * Parse koordinat LATITUDE / LONGITUDE secara aman (mendukung koma desimal, #N/A -> null).
 */
function parseCoordinate(
  rawValue: unknown,
  kind: "LATITUDE" | "LONGITUDE"
): { value: number | null; error: string | null } {
  if (rawValue === null || rawValue === undefined) {
    return { value: null, error: null };
  }

  const min = kind === "LATITUDE" ? -90 : -180;
  const max = kind === "LATITUDE" ? 90 : 180;

  let num: number;
  if (typeof rawValue === "number") {
    num = rawValue;
  } else {
    const rawStr = String(rawValue).trim();
    if (isNaOrEmpty(rawStr)) {
      return { value: null, error: null };
    }
    // Dukung koma desimal Indonesia (contoh "-6,2088") bila tidak mengandung titik
    const normalized =
      rawStr.includes(",") && !rawStr.includes(".")
        ? rawStr.replace(",", ".")
        : rawStr;

    if (!/^[+-]?\d+(?:\.\d+)?$/.test(normalized)) {
      return {
        value: null,
        error: `${kind} tidak valid ("${rawStr}").`,
      };
    }
    num = Number(normalized);
  }

  if (!Number.isFinite(num) || num < min || num > max) {
    return {
      value: null,
      error: `${kind} di luar rentang valid (${min} s.d. ${max}).`,
    };
  }

  return { value: num, error: null };
}

function formatRupiahInline(amount: number): string {
  return formatRupiah(amount);
}

export interface ParseExcelOptions {
  filePath: string;
  activeOfficers: ActiveOfficerOption[];
  aliasMap: Map<string, number>;
  manualMappings?: Record<string, number>;
  includePreviewRows: boolean;
}

export interface ParseExcelResult {
  summary: ImportPreviewSummary;
  previewRows: PreviewRowItem[];
  validRecords: ParsedImportRecord[];
  unmappedOfficers: UnmappedOfficerItem[];
  missingRequiredHeaders: string[];
}

export async function parseImportExcelFile(
  options: ParseExcelOptions
): Promise<ParseExcelResult> {
  const {
    filePath,
    activeOfficers,
    aliasMap,
    manualMappings,
    includePreviewRows,
  } = options;

  // Bangun lookup petugas aktif
  const officerById = new Map<number, ActiveOfficerOption>();
  const officerByNameKey = new Map<string, ActiveOfficerOption>();
  const officerByUsernameKey = new Map<string, ActiveOfficerOption>();

  for (const officer of activeOfficers) {
    officerById.set(officer.id, officer);
    const nameKey = normalizePersonKey(officer.name);
    if (nameKey && !officerByNameKey.has(nameKey)) {
      officerByNameKey.set(nameKey, officer);
    }
    const usernameKey = normalizePersonKey(officer.username);
    if (usernameKey && !officerByUsernameKey.has(usernameKey)) {
      officerByUsernameKey.set(usernameKey, officer);
    }
  }

  // Gabungkan manualMappings (sudah dinormalisasi key-nya)
  const normalizedManualMap = new Map<string, number>();
  if (manualMappings) {
    for (const [rawKey, userId] of Object.entries(manualMappings)) {
      const key = normalizePersonKey(rawKey);
      if (key && Number.isInteger(userId) && userId > 0) {
        normalizedManualMap.set(key, userId);
      }
    }
  }

  function resolveOfficer(petugasKey: string): ActiveOfficerOption | null {
    // 1. Cek manual mapping dari request commit
    const manualId = normalizedManualMap.get(petugasKey);
    if (manualId !== undefined) {
      const found = officerById.get(manualId);
      if (found) return found;
    }

    // 2. Cek officer_aliases dari DB
    const aliasUserId = aliasMap.get(petugasKey);
    if (aliasUserId !== undefined) {
      const found = officerById.get(aliasUserId);
      if (found) return found;
    }

    // 3. Cek nama / username akun petugas aktif
    return (
      officerByNameKey.get(petugasKey) ??
      officerByUsernameKey.get(petugasKey) ??
      null
    );
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);

  const worksheet = workbook.worksheets[0];
  const headerColMap = new Map<string, number>();
  let headerFound = false;
  let missingRequiredHeaders: string[] = [];

  const previewRows: PreviewRowItem[] = [];
  const validRecords: ParsedImportRecord[] = [];
  const seenIdpels = new Map<string, number>();
  const unmappedTracker = new Map<string, UnmappedOfficerItem>();

  let totalRows = 0;
  let validRows = 0;
  let warningRows = 0;
  let errorRows = 0;
  let unmappedOfficerRows = 0;

  if (worksheet) {
    const totalSheetRows = worksheet.rowCount;
    for (let rowIdx = 1; rowIdx <= totalSheetRows; rowIdx++) {
      const row = worksheet.getRow(rowIdx);
      const rowValues = row.values;
      if (!Array.isArray(rowValues)) continue;

      // Deteksi baris header pertama yang tidak kosong
      if (!headerFound) {
        const nonEmptyCount = rowValues.filter(
          (v, idx) => idx > 0 && unwrapExcelCellValue(v as ExcelJS.CellValue) !== null
        ).length;
        if (nonEmptyCount === 0) continue;

        headerFound = true;
        for (let colIdx = 1; colIdx < rowValues.length; colIdx++) {
          const val = unwrapExcelCellValue(rowValues[colIdx] as ExcelJS.CellValue);
          if (val === null || val === undefined) continue;
          const normalized = normalizeHeader(String(val));
          if (normalized && !headerColMap.has(normalized)) {
            headerColMap.set(normalized, colIdx);
          }
        }

        missingRequiredHeaders = REQUIRED_EXCEL_HEADERS.filter(
          (req) => !headerColMap.has(req)
        );
        if (missingRequiredHeaders.length > 0) {
          break;
        }
        continue;
      }

      // Abaikan baris kosong penuh
      let hasAnyValue = false;
      for (let colIdx = 1; colIdx < rowValues.length; colIdx++) {
        const unwrapped = unwrapExcelCellValue(rowValues[colIdx] as ExcelJS.CellValue);
        if (unwrapped !== null && unwrapped !== undefined && String(unwrapped).trim() !== "") {
          hasAnyValue = true;
          break;
        }
      }
      if (!hasAnyValue) continue;

      totalRows++;

      const getCell = (headerName: string): unknown => {
        const colIdx = headerColMap.get(headerName);
        if (!colIdx) return null;
        return unwrapExcelCellValue(rowValues[colIdx] as ExcelJS.CellValue);
      };

      const errors: string[] = [];
      const warnings: string[] = [];

      // 1. IDPEL
      const idpelRes = parseIdpel(getCell("IDPEL"));
      if (idpelRes.error) {
        errors.push(idpelRes.error);
      } else {
        const firstRow = seenIdpels.get(idpelRes.value);
        if (firstRow !== undefined) {
          errors.push(`IDPEL ganda dalam file (duplikat dari baris ke-${firstRow}).`);
        } else {
          seenIdpels.set(idpelRes.value, row.number);
        }
      }

      // 2. Metadata pelanggan
      const namaPelanggan = cellToNullableString(getCell("NAMA PELANGGAN"));
      if (!namaPelanggan) {
        errors.push("NAMA PELANGGAN wajib diisi.");
      }
      const address = cellToNullableString(getCell("ALAMAT"));
      const noRbm = cellToNullableString(getCell("NO RBM"));
      const gardu = cellToNullableString(getCell("NAMA GARDU"));
      const kodeBaca = cellToNullableString(getCell("KODE BACA"));
      const hariBaca = cellToNullableString(getCell("HARI BACA"));
      const gol = cellToNullableString(getCell("GOL"));
      const tarif = cellToNullableString(getCell("TRF"));

      const dayaRes = parseIntegerValue(getCell("DAYA"), "DAYA", {
        required: false,
        min: 1,
      });
      if (dayaRes.error) errors.push(dayaRes.error);

      // 3. Periode & nominal tunggakan
      const blAwalRes = parseYearMonth(getCell("BL AWAL"), "BL Awal");
      if (blAwalRes.error) errors.push(blAwalRes.error);

      const blAkhirRes = parseYearMonth(getCell("BL AKHIR"), "BL Akhir");
      if (blAkhirRes.error) errors.push(blAkhirRes.error);

      if (blAwalRes.value && blAkhirRes.value && blAwalRes.value > blAkhirRes.value) {
        warnings.push(
          `BL Awal (${blAwalRes.value}) lebih besar dari BL Akhir (${blAkhirRes.value}).`
        );
      }

      const lbrRes = parseIntegerValue(getCell("LBR"), "LBR", {
        required: true,
        min: 1,
      });
      if (lbrRes.error) errors.push(lbrRes.error);

      const rptagRes = parseIntegerValue(getCell("RPTAG"), "RPTAG", {
        required: true,
        min: 0,
      });
      if (rptagRes.error) errors.push(rptagRes.error);

      const rpbkRes = parseIntegerValue(getCell("RPBK"), "RPBK", {
        required: true,
        min: 0,
      });
      if (rpbkRes.error) errors.push(rpbkRes.error);

      const totalRes = parseIntegerValue(getCell("TOTAL"), "TOTAL", {
        required: true,
        min: 0,
      });
      if (totalRes.error) errors.push(totalRes.error);

      if (
        rptagRes.value !== null &&
        rpbkRes.value !== null &&
        totalRes.value !== null
      ) {
        const expectedTotal = rptagRes.value + rpbkRes.value;
        if (totalRes.value !== expectedTotal) {
          const diff = totalRes.value - expectedTotal;
          warnings.push(
            `TOTAL (${formatRupiahInline(totalRes.value)}) ≠ RPTAG + RPBK (${formatRupiahInline(expectedTotal)}, selisih ${diff > 0 ? "+" : ""}${formatRupiahInline(diff)}).`
          );
        }
      }

      // 4. Koordinat sumber (#N/A atau kosong -> null)
      const latRes = parseCoordinate(getCell("LATITUDE"), "LATITUDE");
      if (latRes.error) errors.push(latRes.error);

      const lngRes = parseCoordinate(getCell("LONGITUDE"), "LONGITUDE");
      if (lngRes.error) errors.push(lngRes.error);

      if (
        (latRes.value !== null && lngRes.value === null) ||
        (latRes.value === null && lngRes.value !== null)
      ) {
        warnings.push("Koordinat tidak lengkap (hanya salah satu LATITUDE/LONGITUDE yang terisi).");
      }

      // 5. Cluster, Kategori & Extra JSONB (TGL BAYAR dan STATUS tidak menimpa data internal)
      const cluster2 = cellToNullableString(getCell("CLUSTER 2"));
      const cluster3 = cellToNullableString(getCell("CLUSTER 3"));
      const kategori = cellToNullableString(getCell("KATEGORI"));

      const extra: Record<string, string> = {};
      for (const extraCol of ARREARS_EXTRA_COLUMNS) {
        const val = cellToNullableString(getCell(extraCol));
        if (val !== null) {
          extra[extraCol] = val;
        }
      }

      // 6. Matching PETUGAS & cek KODIR
      const petugasRaw = cellToNullableString(getCell("PETUGAS"));
      const kodirRaw = cellToNullableString(getCell("KODIR"));
      let petugasKey = "";
      let resolvedOfficer: ActiveOfficerOption | null = null;
      let unmappedOfficer = false;

      if (!petugasRaw) {
        errors.push("PETUGAS wajib diisi.");
      } else {
        petugasKey = normalizePersonKey(petugasRaw);
        resolvedOfficer = resolveOfficer(petugasKey);
        if (!resolvedOfficer) {
          unmappedOfficer = true;
          if (errors.length === 0) {
            unmappedOfficerRows++;
            const existingUnmapped = unmappedTracker.get(petugasKey);
            if (existingUnmapped) {
              existingUnmapped.rowCount++;
              if (!existingUnmapped.sampleKodir && kodirRaw) {
                existingUnmapped.sampleKodir = kodirRaw;
              }
            } else {
              unmappedTracker.set(petugasKey, {
                aliasKey: petugasKey,
                rawName: petugasRaw,
                rowCount: 1,
                sampleKodir: kodirRaw,
              });
            }
          }
        } else {
          const kodirWarning = checkKodirMismatch(kodirRaw, resolvedOfficer);
          if (kodirWarning) {
            warnings.push(kodirWarning);
          }
        }
      }

      const hasHardErrors = errors.length > 0;
      const status: PreviewRowItem["status"] = hasHardErrors
        ? "error"
        : warnings.length > 0 || unmappedOfficer
          ? "warning"
          : "valid";

      if (hasHardErrors) {
        errorRows++;
      } else {
        validRows++;
        if (warnings.length > 0) {
          warningRows++;
        }

        validRecords.push({
          rowNumber: row.number,
          idpel: idpelRes.value,
          noRbm,
          gardu,
          kodeBaca,
          hariBaca,
          petugasRaw: petugasRaw ?? "",
          petugasKey,
          officerId: resolvedOfficer?.id ?? null,
          officerName: resolvedOfficer?.name ?? null,
          unmappedOfficer,
          kodirRaw,
          name: namaPelanggan!,
          address,
          gol,
          tarif,
          daya: dayaRes.value,
          blAwal: blAwalRes.value!,
          blAkhir: blAkhirRes.value!,
          lbr: lbrRes.value!,
          rptag: rptagRes.value!,
          rpbk: rpbkRes.value!,
          total: totalRes.value!,
          sourceLat: latRes.value,
          sourceLng: lngRes.value,
          cluster2,
          cluster3,
          kategori,
          extra,
          warnings,
        });
      }

      if (includePreviewRows) {
        previewRows.push({
          rowNumber: row.number,
          idpel: idpelRes.value,
          namaPelanggan: namaPelanggan ?? "",
          petugasRaw: petugasRaw ?? "",
          petugasKey,
          resolvedOfficerId: resolvedOfficer?.id ?? null,
          resolvedOfficerName: resolvedOfficer?.name ?? null,
          unmappedOfficer,
          kodirRaw,
          blAwal: blAwalRes.value,
          blAkhir: blAkhirRes.value,
          lbr: lbrRes.value,
          rptag: rptagRes.value,
          rpbk: rpbkRes.value,
          total: totalRes.value,
          kategori,
          status,
          errors,
          warnings,
        });
      }
    }
  }

  if (!headerFound) {
    missingRequiredHeaders = [...REQUIRED_EXCEL_HEADERS];
  }

  const unmappedOfficers = Array.from(unmappedTracker.values()).sort((a, b) =>
    a.rawName.localeCompare(b.rawName, "id-ID")
  );

  return {
    summary: {
      totalRows,
      validRows,
      warningRows,
      errorRows,
      unmappedOfficerNames: unmappedOfficers.length,
      unmappedOfficerRows,
      detectedColumns: headerColMap.size,
    },
    previewRows,
    validRecords,
    unmappedOfficers,
    missingRequiredHeaders,
  };
}
