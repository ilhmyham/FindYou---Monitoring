export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB (NFR-08)
export const IMPORT_PREVIEW_TTL_MS = 30 * 60 * 1000; // 30 menit
export const IMPORT_UPSERT_CHUNK_SIZE = 500;

/**
 * 37 kolom standar Excel PLN sesuai PRD Bagian 6.3.
 */
export const EXCEL_TEMPLATE_COLUMNS = [
  "NO",
  "IDPEL",
  "NO RBM",
  "NAMA GARDU",
  "KODE BACA",
  "HARI BACA",
  "PETUGAS",
  "KODIR",
  "NAMA PELANGGAN",
  "ALAMAT",
  "GOL",
  "TRF",
  "DAYA",
  "BL Awal",
  "BL Akhir",
  "LBR",
  "RPTAG",
  "RPBK",
  "TOTAL",
  "LATITUDE",
  "LONGITUDE",
  "CLUSTER 2",
  "CLUSTER 3",
  "TGL BAYAR",
  "STATUS",
  "KATEGORI",
  "PRATUL",
  "TO CETAK1",
  "TO CETAK2",
  "CETAK PRATUL",
  "LUNAS ALAMI",
  "KET LUNAS ALAMI",
  "LUNAS",
  "SEGMENTASI SEPT",
  "SEGMENTASI",
  "KETERANGAN JAM PRATUL",
  "JAM LUNAS",
] as const;

export const REQUIRED_EXCEL_HEADERS = [
  "IDPEL",
  "PETUGAS",
  "NAMA PELANGGAN",
  "BL AWAL",
  "BL AKHIR",
  "LBR",
  "RPTAG",
  "RPBK",
  "TOTAL",
] as const;

export const ARREARS_EXTRA_COLUMNS = [
  "PRATUL",
  "TO CETAK1",
  "TO CETAK2",
  "CETAK PRATUL",
  "LUNAS ALAMI",
  "KET LUNAS ALAMI",
  "LUNAS",
  "SEGMENTASI SEPT",
  "SEGMENTASI",
  "KETERANGAN JAM PRATUL",
  "JAM LUNAS",
] as const;

export interface ActiveOfficerOption {
  id: number;
  name: string;
  username: string;
  coordinatorId: number | null;
  coordinatorName: string | null;
  coordinatorUsername: string | null;
}

export interface UnmappedOfficerItem {
  aliasKey: string;
  rawName: string;
  rowCount: number;
  sampleKodir: string | null;
}

export type PreviewRowStatus = "valid" | "warning" | "error";

export interface PreviewRowItem {
  rowNumber: number;
  idpel: string;
  namaPelanggan: string;
  petugasRaw: string;
  petugasKey: string;
  resolvedOfficerId: number | null;
  resolvedOfficerName: string | null;
  unmappedOfficer: boolean;
  kodirRaw: string | null;
  blAwal: string | null;
  blAkhir: string | null;
  lbr: number | null;
  rptag: number | null;
  rpbk: number | null;
  total: number | null;
  kategori: string | null;
  status: PreviewRowStatus;
  errors: string[];
  warnings: string[];
}

export interface ParsedImportRecord {
  rowNumber: number;
  idpel: string;
  noRbm: string | null;
  gardu: string | null;
  kodeBaca: string | null;
  hariBaca: string | null;
  petugasRaw: string;
  petugasKey: string;
  officerId: number | null;
  officerName: string | null;
  unmappedOfficer: boolean;
  kodirRaw: string | null;
  name: string;
  address: string | null;
  gol: string | null;
  tarif: string | null;
  daya: number | null;
  blAwal: string;
  blAkhir: string;
  lbr: number;
  rptag: number;
  rpbk: number;
  total: number;
  sourceLat: number | null;
  sourceLng: number | null;
  cluster2: string | null;
  cluster3: string | null;
  kategori: string | null;
  extra: Record<string, string>;
  warnings: string[];
}

export interface ImportPreviewSummary {
  totalRows: number;
  validRows: number;
  warningRows: number;
  errorRows: number;
  unmappedOfficerNames: number;
  unmappedOfficerRows: number;
  detectedColumns: number;
}
