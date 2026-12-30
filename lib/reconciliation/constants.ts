import type {
  FieldStatus,
  PaymentMatchStatus,
  ReviewStatus,
  Stage,
} from "@/db/schema";

export const MAX_RECON_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const RECON_PREVIEW_TTL_MS = 30 * 60 * 1000; // 30 menit
export const RECON_PAGE_SIZES = [25, 50, 100] as const;

export type ReconFileType = "xlsx" | "csv";

export type ReconPreviewStatus =
  | PaymentMatchStatus
  | "sudah_lunas"
  | "duplikat"
  | "invalid";

export interface ReconColumnMapping {
  idpel: string | null;
  amount: string | null;
  paidAt: string | null;
  externalRef: string | null;
  blAkhir: string | null;
}

export type RequiredReconColumnKey = "idpel" | "amount" | "paidAt";

export interface ReconCandidateArrear {
  arrearsId: number;
  blAwal: string;
  blAkhir: string;
  lbr: number;
  total: number;
  stage: Stage;
  officerName: string;
  hasOfficerPaidClaim: boolean;
  latestReportStatus: FieldStatus | null;
  latestReviewStatus: ReviewStatus | null;
}

export interface ReconPreviewRow {
  rowNumber: number;
  idpel: string;
  amount: number | null;
  paidAt: string | null;
  externalRef: string | null;
  blAkhir: string | null;
  dedupeKey: string | null;
  status: ReconPreviewStatus;
  customerId: number | null;
  customerName: string | null;
  arrearsId: number | null;
  matchedBlAkhir: string | null;
  expectedAmount: number | null;
  diffAmount: number | null;
  existingPaidAt: string | null;
  hasOfficerPaidClaim: boolean;
  latestReportStatus: FieldStatus | null;
  latestReviewStatus: ReviewStatus | null;
  candidateArrears: ReconCandidateArrear[];
  reason: string;
  errors: string[];
}

export interface ReconPreviewSummary {
  totalRows: number;
  cocok: number;
  selisih: number;
  tidakDitemukan: number;
  perluPilihPeriode: number;
  sudahLunas: number;
  duplikat: number;
  invalid: number;
  siapSimpan: number;
  totalNominalSiapSimpan: number;
}

export interface ReconPreviewResponse {
  previewId: string;
  fileName: string;
  fileType: ReconFileType;
  fileSize: number;
  expiresAt: string;
  headers: string[];
  columnMapping: ReconColumnMapping;
  missingRequiredMappings: RequiredReconColumnKey[];
  summary: ReconPreviewSummary;
  rows: ReconPreviewRow[];
}

export interface ReconPaymentItem {
  id: number;
  arrearsId: number | null;
  idpel: string | null;
  blAkhir: string | null;
  externalRef: string | null;
  dedupeKey: string;
  amount: number;
  paidAt: string;
  sourceFile: string;
  matchStatus: PaymentMatchStatus;
  matchNote: string | null;
  createdAt: string;
  uploadedBy: number | null;
  uploadedByName: string | null;
  approvedBy: number | null;
  approvedByName: string | null;
  approvedAt: string | null;
  customerId: number | null;
  customerName: string | null;
  officerName: string | null;
  arrearBlAwal: string | null;
  arrearBlAkhir: string | null;
  arrearTotal: number | null;
  arrearPaidAt: string | null;
  arrearStage: Stage | null;
  diffAmount: number | null;
  hasOfficerPaidClaim: boolean;
  latestReportStatus: FieldStatus | null;
  latestReviewStatus: ReviewStatus | null;
  candidateArrears: ReconCandidateArrear[];
}

export interface ReconListSummary {
  totalBaris: number;
  cocok: number;
  selisih: number;
  tidakDitemukan: number;
  perluPilihPeriode: number;
  menungguPersetujuan: number;
  disetujui: number;
  totalNominalDisetujui: number;
  totalNominalMenunggu: number;
}
