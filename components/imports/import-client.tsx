"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileSpreadsheet,
  History,
  Info,
  Loader2,
  RotateCcw,
  Save,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { UserRole } from "@/db/schema";
import {
  EXCEL_TEMPLATE_COLUMNS,
  MAX_IMPORT_FILE_BYTES,
  type ActiveOfficerOption,
  type ImportPreviewSummary,
  type PreviewRowItem,
  type UnmappedOfficerItem,
} from "@/lib/imports/constants";
import {
  checkKodirMismatch,
  formatRupiah,
} from "@/lib/imports/helpers-client";
import { formatWibCompact } from "@/lib/time";
import { cn } from "@/lib/utils";
import { RoleBadge, StatusBadge } from "@/components/domain/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface PreviewResponse {
  previewId: string;
  fileName: string;
  fileSize: number;
  expiresAt: string;
  summary: ImportPreviewSummary;
  unmappedOfficers: UnmappedOfficerItem[];
  activeOfficers: ActiveOfficerOption[];
  rows: PreviewRowItem[];
}

interface CommitResult {
  batch: {
    id: number;
    fileName: string;
    rowCount: number;
    createdAt: string;
  };
  summary: {
    fileName: string;
    totalRows: number;
    validRows: number;
    skippedErrorRows: number;
    warningRows: number;
    customersInserted: number;
    customersUpdated: number;
    arrearsInserted: number;
    arrearsUpdated: number;
    aliasesCreated: number;
    aliasesUpdated: number;
    overwriteOfficer: boolean;
  };
}

interface ImportBatchRow {
  id: number;
  fileName: string;
  rowCount: number;
  createdAt: string;
  uploadedBy: number;
  uploadedByName: string;
  uploadedByUsername: string;
  uploadedByRole: UserRole;
}

type PreviewFilter = "all" | "error" | "warning";

const PREVIEW_PAGE_SIZES = ["25", "50", "100"];
const HISTORY_PAGE_SIZES = ["10", "25", "50"];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface ComputedPreviewRow {
  row: PreviewRowItem;
  resolvedOfficer: ActiveOfficerOption | null;
  stillUnmapped: boolean;
  effectiveErrors: string[];
  effectiveWarnings: string[];
  effectiveStatus: "valid" | "warning" | "error" | "unmapped";
}

export function ImportClient() {
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  // Upload & preview state
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [dragOver, setDragOver] = React.useState(false);
  const [showTemplateInfo, setShowTemplateInfo] = React.useState(false);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const [previewData, setPreviewData] = React.useState<PreviewResponse | null>(
    null
  );

  // Mapping & commit state
  const [officerMappings, setOfficerMappings] = React.useState<
    Record<string, number>
  >({});
  const [overwriteOfficer, setOverwriteOfficer] = React.useState(false);
  const [commitLoading, setCommitLoading] = React.useState(false);
  const [commitError, setCommitError] = React.useState<string | null>(null);
  const [commitResult, setCommitResult] = React.useState<CommitResult | null>(
    null
  );

  // Preview table filter & pagination
  const [previewFilter, setPreviewFilter] =
    React.useState<PreviewFilter>("all");
  const [previewPage, setPreviewPage] = React.useState(1);
  const [previewPageSize, setPreviewPageSize] = React.useState(25);

  // Import history state
  const [historyRows, setHistoryRows] = React.useState<ImportBatchRow[]>([]);
  const [historyPage, setHistoryPage] = React.useState(1);
  const [historyPageSize, setHistoryPageSize] = React.useState(10);
  const [historyTotal, setHistoryTotal] = React.useState(0);
  const [historyTotalPages, setHistoryTotalPages] = React.useState(1);
  const [historyRefreshTick, setHistoryRefreshTick] = React.useState(0);
  const [historyLoadedKey, setHistoryLoadedKey] = React.useState("");
  const [historyError, setHistoryError] = React.useState<string | null>(null);

  const historyRequestKey = `${historyPage}|${historyPageSize}|${historyRefreshTick}`;
  const historyLoading = historyLoadedKey !== historyRequestKey;

  const refreshHistory = React.useCallback(() => {
    setHistoryRefreshTick((t) => t + 1);
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();

    async function loadHistory() {
      try {
        const params = new URLSearchParams({
          page: String(historyPage),
          pageSize: String(historyPageSize),
        });
        const res = await fetch(`/api/imports?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (!res.ok) {
          setHistoryError(
            typeof json.error === "string"
              ? json.error
              : "Gagal memuat riwayat import."
          );
          setHistoryLoadedKey(historyRequestKey);
          return;
        }

        setHistoryError(null);
        setHistoryRows(json.data ?? []);
        setHistoryTotal(json.pagination?.total ?? 0);
        setHistoryTotalPages(json.pagination?.totalPages ?? 1);
        setHistoryLoadedKey(historyRequestKey);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error(err);
        setHistoryError("Tidak dapat terhubung ke server.");
        setHistoryLoadedKey(historyRequestKey);
      }
    }

    void loadHistory();
    return () => controller.abort();
  }, [historyPage, historyPageSize, historyRequestKey]);

  const officerById = React.useMemo(() => {
    const map = new Map<number, ActiveOfficerOption>();
    if (!previewData) return map;
    for (const officer of previewData.activeOfficers) {
      map.set(officer.id, officer);
    }
    return map;
  }, [previewData]);

  // Hitung status & peringatan KODIR secara live saat dropdown pemetaan dipilih
  const computedRows = React.useMemo<ComputedPreviewRow[]>(() => {
    if (!previewData) return [];

    return previewData.rows.map((row) => {
      const hasHardErrors = row.errors.length > 0;

      let resolvedOfficer: ActiveOfficerOption | null = null;
      if (row.resolvedOfficerId !== null) {
        resolvedOfficer = officerById.get(row.resolvedOfficerId) ?? null;
      } else if (row.unmappedOfficer && row.petugasKey) {
        const mappedId = officerMappings[row.petugasKey];
        if (mappedId !== undefined) {
          resolvedOfficer = officerById.get(mappedId) ?? null;
        }
      }

      const stillUnmapped = !hasHardErrors && row.unmappedOfficer && !resolvedOfficer;

      const effectiveWarnings = [...row.warnings];
      // Jika baris baru dipetakan manual di UI, hitung cek KODIR secara live
      if (!hasHardErrors && row.unmappedOfficer && resolvedOfficer) {
        const kodirWarning = checkKodirMismatch(row.kodirRaw, resolvedOfficer);
        if (kodirWarning) {
          effectiveWarnings.push(kodirWarning);
        }
      }

      let effectiveStatus: ComputedPreviewRow["effectiveStatus"];
      if (hasHardErrors) {
        effectiveStatus = "error";
      } else if (stillUnmapped) {
        effectiveStatus = "unmapped";
      } else if (effectiveWarnings.length > 0) {
        effectiveStatus = "warning";
      } else {
        effectiveStatus = "valid";
      }

      return {
        row,
        resolvedOfficer,
        stillUnmapped,
        effectiveErrors: row.errors,
        effectiveWarnings,
        effectiveStatus,
      };
    });
  }, [officerById, officerMappings, previewData]);

  const liveCounts = React.useMemo(() => {
    let errorCount = 0;
    let warningCount = 0;
    let unmappedRowCount = 0;
    let readyCount = 0;

    for (const item of computedRows) {
      if (item.effectiveStatus === "error") {
        errorCount++;
      } else {
        readyCount++;
        if (item.effectiveStatus === "unmapped") {
          unmappedRowCount++;
        }
        if (item.effectiveWarnings.length > 0) {
          warningCount++;
        }
      }
    }

    const remainingUnmappedNames = previewData
      ? previewData.unmappedOfficers.filter(
          (u) => officerMappings[u.aliasKey] === undefined
        ).length
      : 0;

    return {
      totalRows: computedRows.length,
      readyCount,
      errorCount,
      warningCount,
      unmappedRowCount,
      remainingUnmappedNames,
      errorTabCount: errorCount + unmappedRowCount,
    };
  }, [computedRows, officerMappings, previewData]);

  const filteredPreviewRows = React.useMemo(() => {
    if (previewFilter === "all") return computedRows;
    if (previewFilter === "error") {
      return computedRows.filter(
        (item) =>
          item.effectiveStatus === "error" ||
          item.effectiveStatus === "unmapped"
      );
    }
    return computedRows.filter((item) => item.effectiveWarnings.length > 0);
  }, [computedRows, previewFilter]);

  const previewTotalPages = Math.max(
    1,
    Math.ceil(filteredPreviewRows.length / previewPageSize)
  );
  const safePreviewPage = Math.min(previewPage, previewTotalPages);

  const pagedPreviewRows = React.useMemo(() => {
    const start = (safePreviewPage - 1) * previewPageSize;
    return filteredPreviewRows.slice(start, start + previewPageSize);
  }, [filteredPreviewRows, previewPageSize, safePreviewPage]);

  function handleSelectFile(file: File | null) {
    setPreviewError(null);
    setCommitError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      setPreviewError("Format file harus .xlsx (Excel OpenXML).");
      return;
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setPreviewError("Ukuran file melebihi batas maksimal 10 MB.");
      return;
    }
    setSelectedFile(file);
  }

  function handleResetPreview() {
    setPreviewData(null);
    setSelectedFile(null);
    setOfficerMappings({});
    setOverwriteOfficer(false);
    setPreviewFilter("all");
    setPreviewPage(1);
    setPreviewError(null);
    setCommitError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function handleRequestPreview() {
    if (!selectedFile) {
      setPreviewError("Pilih file Excel (.xlsx) terlebih dahulu.");
      return;
    }

    setPreviewLoading(true);
    setPreviewError(null);
    setCommitError(null);
    setCommitResult(null);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch("/api/imports/preview", {
        method: "POST",
        body: formData,
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        setPreviewError(
          typeof json.error === "string"
            ? json.error
            : "Gagal memproses pratinjau file Excel."
        );
        return;
      }

      const data = json as PreviewResponse;
      setPreviewData(data);
      setOfficerMappings({});
      setOverwriteOfficer(false);
      setPreviewFilter("all");
      setPreviewPage(1);

      toast.success(
        `Pratinjau selesai: ${data.summary.totalRows.toLocaleString("id-ID")} baris terbaca.`
      );
    } catch (err) {
      console.error(err);
      setPreviewError("Koneksi terganggu saat mengunggah file ke server.");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleCommitImport() {
    if (!previewData) return;

    if (liveCounts.readyCount === 0) {
      setCommitError("Tidak ada baris valid untuk disimpan.");
      return;
    }
    if (liveCounts.remainingUnmappedNames > 0) {
      setCommitError(
        `Masih ada ${liveCounts.remainingUnmappedNames} nama PETUGAS yang belum dipetakan.`
      );
      return;
    }

    setCommitLoading(true);
    setCommitError(null);

    try {
      const res = await fetch("/api/imports/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          previewId: previewData.previewId,
          officerMappings,
          overwriteOfficer,
        }),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        setCommitError(
          typeof json.error === "string"
            ? json.error
            : "Gagal menyimpan batch import."
        );
        return;
      }

      const result = json as CommitResult;
      setCommitResult(result);
      handleResetPreview();
      setHistoryPage(1);
      refreshHistory();

      toast.success(
        `Batch #${result.batch.id} berhasil disimpan (${result.summary.validRows.toLocaleString("id-ID")} baris valid).`
      );
    } catch (err) {
      console.error(err);
      setCommitError("Koneksi terganggu saat menyimpan data import.");
    } finally {
      setCommitLoading(false);
    }
  }

  const canCommit =
    Boolean(previewData) &&
    liveCounts.readyCount > 0 &&
    liveCounts.remainingUnmappedNames === 0 &&
    !commitLoading;

  const previewRangeStart =
    filteredPreviewRows.length === 0
      ? 0
      : (safePreviewPage - 1) * previewPageSize + 1;
  const previewRangeEnd = Math.min(
    safePreviewPage * previewPageSize,
    filteredPreviewRows.length
  );

  const historyRangeStart =
    historyTotal === 0 ? 0 : (historyPage - 1) * historyPageSize + 1;
  const historyRangeEnd = Math.min(historyPage * historyPageSize, historyTotal);

  return (
    <div className="space-y-5">
      {/* Header halaman */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[21px] font-semibold tracking-tight text-[#0F172A]">
            Import Excel
          </h1>
          <p className="mt-0.5 text-[13px] text-[#475569]">
            Unggah file tunggakan PLN (`.xlsx`, maks. 10 MB), periksa pratinjau
            validasi, petakan nama petugas baru, lalu simpan ke database.
          </p>
        </div>
        {previewData ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResetPreview}
            disabled={commitLoading}
            className="h-9 w-fit gap-1.5 border-[#CBD5E1] bg-white text-[13px] text-[#334155]"
          >
            <RotateCcw className="size-3.5" />
            Unggah File Lain
          </Button>
        ) : null}
      </div>

      {/* Banner hasil simpan batch berhasil */}
      {commitResult ? (
        <div
          role="status"
          className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-[13px] text-[#166534]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-[#16A34A]" />
              <div className="space-y-1">
                <p className="font-semibold text-[#166534]">
                  Import berhasil disimpan — Batch #{commitResult.batch.id} (
                  {commitResult.summary.fileName})
                </p>
                <p className="text-[12px] text-[#166534]/90 tabular-nums">
                  {commitResult.summary.validRows.toLocaleString("id-ID")} baris
                  valid disimpan •{" "}
                  {commitResult.summary.skippedErrorRows.toLocaleString("id-ID")}{" "}
                  baris error dilewati • Pelanggan:{" "}
                  {commitResult.summary.customersInserted.toLocaleString("id-ID")}{" "}
                  baru /{" "}
                  {commitResult.summary.customersUpdated.toLocaleString("id-ID")}{" "}
                  diperbarui • Tunggakan:{" "}
                  {commitResult.summary.arrearsInserted.toLocaleString("id-ID")}{" "}
                  baru /{" "}
                  {commitResult.summary.arrearsUpdated.toLocaleString("id-ID")}{" "}
                  diperbarui
                  {commitResult.summary.aliasesCreated > 0
                    ? ` • ${commitResult.summary.aliasesCreated} alias petugas baru disimpan`
                    : ""}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Tutup notifikasi hasil import"
              title="Tutup notifikasi"
              onClick={() => setCommitResult(null)}
              className="size-7 text-[#166534] hover:bg-[#DCFCE7]"
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>
      ) : null}

      {/* Zona unggah file .xlsx */}
      {!previewData ? (
        <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <CardHeader className="flex flex-row items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
            <CardTitle className="text-[15px] font-semibold text-[#0F172A]">
              Unggah File Excel Tunggakan (.xlsx)
            </CardTitle>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowTemplateInfo((v) => !v)}
              className="h-8 gap-1.5 text-[12px] text-[#475569] hover:text-[#0F172A]"
            >
              <Info className="size-3.5" />
              Format 37 Kolom
              {showTemplateInfo ? (
                <ChevronUp className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
            </Button>
          </CardHeader>

          <CardContent className="space-y-4 p-5">
            {/* Info template kolom singkat */}
            {showTemplateInfo ? (
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-[12px] text-[#475569]">
                <p className="font-semibold text-[#0F172A]">
                  Standar 37 Kolom Excel PLN (PRD Bagian 6.3)
                </p>
                <p className="mt-1">
                  Spasi di ujung judul kolom (mis.{" "}
                  <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px] text-[#0F172A]">
                    PRATUL{" "}
                  </code>
                  ,{" "}
                  <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px] text-[#0F172A]">
                    LUNAS{" "}
                  </code>
                  ) dipangkas otomatis. Nilai{" "}
                  <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px] text-[#0F172A]">
                    #N/A
                  </code>{" "}
                  dianggap kosong. Upload ulang periode yang sama tidak menimpa
                  tahap (Pratul/TUL), hasil lapangan, NIK, nomor HP, maupun
                  koordinat live tagging.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {EXCEL_TEMPLATE_COLUMNS.map((col) => (
                    <span
                      key={col}
                      className="rounded border border-[#E2E8F0] bg-white px-1.5 py-0.5 font-mono text-[11px] text-[#334155]"
                    >
                      {col}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const dropped = e.dataTransfer.files?.[0] ?? null;
                handleSelectFile(dropped);
              }}
              className={cn(
                "flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-9 text-center transition-colors",
                dragOver
                  ? "border-[#1D4ED8] bg-[#EFF6FF]"
                  : "border-[#CBD5E1] bg-[#F8FAFC]/70 hover:border-[#94A3B8]"
              )}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                id="excel-file-input"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  handleSelectFile(file);
                }}
              />

              <div className="flex size-11 items-center justify-center rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]">
                <Upload className="size-5" strokeWidth={1.75} />
              </div>

              {selectedFile ? (
                <div className="mt-3 space-y-1">
                  <p className="text-[14px] font-semibold text-[#0F172A]">
                    {selectedFile.name}
                  </p>
                  <p className="text-[12px] text-[#64748B] tabular-nums">
                    Ukuran: {formatFileSize(selectedFile.size)} • Format .xlsx
                    siap dipratinjau
                  </p>
                </div>
              ) : (
                <div className="mt-3 space-y-1">
                  <p className="text-[14px] font-semibold text-[#0F172A]">
                    Seret &amp; lepas file `.xlsx` di sini, atau pilih dari
                    komputer
                  </p>
                  <p className="text-[12px] text-[#64748B]">
                    Mendukung file Excel `.xlsx` hingga 10 MB (hingga 10.000+
                    baris).
                  </p>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={previewLoading}
                  className="h-9 border-[#CBD5E1] bg-white text-[13px] text-[#0F172A]"
                >
                  <FileSpreadsheet className="size-4 text-[#475569]" />
                  {selectedFile ? "Ganti File" : "Pilih File .xlsx"}
                </Button>

                {selectedFile ? (
                  <Button
                    type="button"
                    onClick={handleRequestPreview}
                    disabled={previewLoading}
                    className="h-9 bg-[#1D4ED8] text-[13px] text-white hover:bg-[#1E40AF]"
                  >
                    {previewLoading ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Memproses Pratinjau...
                      </>
                    ) : (
                      "Proses Pratinjau"
                    )}
                  </Button>
                ) : null}
              </div>
            </div>

            {previewError ? (
              <div
                role="alert"
                className="flex items-center gap-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#991B1B]"
              >
                <AlertCircle className="size-4 shrink-0 text-[#DC2626]" />
                <span>{previewError}</span>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        /* Mode Pratinjau Aktif */
        <div className="space-y-4">
          {/* Baris 4 kartu KPI ringkasan */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium text-[#475569]">
                      Total Baris
                    </p>
                    <p className="mt-1.5 text-[26px] leading-tight font-bold tracking-tight text-[#0F172A] tabular-nums">
                      {liveCounts.totalRows.toLocaleString("id-ID")}
                    </p>
                    <p
                      className="mt-1 truncate text-[12px] text-[#64748B]"
                      title={previewData.fileName}
                    >
                      {previewData.fileName} ({formatFileSize(previewData.fileSize)})
                    </p>
                  </div>
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF]">
                    <FileSpreadsheet
                      className="size-5 text-[#1D4ED8]"
                      strokeWidth={1.75}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium text-[#475569]">
                      Valid
                    </p>
                    <p className="mt-1.5 text-[26px] leading-tight font-bold tracking-tight text-[#166534] tabular-nums">
                      {liveCounts.readyCount.toLocaleString("id-ID")}
                    </p>
                    <p className="mt-1 truncate text-[12px] text-[#64748B]">
                      Siap disimpan (termasuk{" "}
                      {liveCounts.warningCount.toLocaleString("id-ID")}{" "}
                      peringatan)
                    </p>
                  </div>
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#F0FDF4]">
                    <CheckCircle2
                      className="size-5 text-[#16A34A]"
                      strokeWidth={1.75}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium text-[#475569]">
                      Perlu Perhatian / Error
                    </p>
                    <p className="mt-1.5 text-[26px] leading-tight font-bold tracking-tight text-[#991B1B] tabular-nums">
                      {(
                        liveCounts.errorCount + liveCounts.warningCount
                      ).toLocaleString("id-ID")}
                    </p>
                    <p className="mt-1 truncate text-[12px] text-[#64748B] tabular-nums">
                      {liveCounts.errorCount.toLocaleString("id-ID")} error
                      dilewati • {liveCounts.warningCount.toLocaleString("id-ID")}{" "}
                      peringatan
                    </p>
                  </div>
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#FEF2F2]">
                    <AlertTriangle
                      className="size-5 text-[#DC2626]"
                      strokeWidth={1.75}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium text-[#475569]">
                      Petugas Belum Dipetakan
                    </p>
                    <p
                      className={cn(
                        "mt-1.5 text-[26px] leading-tight font-bold tracking-tight tabular-nums",
                        liveCounts.remainingUnmappedNames > 0
                          ? "text-[#92400E]"
                          : "text-[#166534]"
                      )}
                    >
                      {liveCounts.remainingUnmappedNames.toLocaleString("id-ID")}
                    </p>
                    <p className="mt-1 truncate text-[12px] text-[#64748B] tabular-nums">
                      {liveCounts.remainingUnmappedNames > 0
                        ? `${liveCounts.unmappedRowCount.toLocaleString("id-ID")} baris menunggu pemetaan`
                        : "Semua petugas sudah terpetakan"}
                    </p>
                  </div>
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#FFFBEB]">
                    <UserPlus
                      className="size-5 text-[#D97706]"
                      strokeWidth={1.75}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Panel Pemetaan Manual PETUGAS */}
          {previewData.unmappedOfficers.length > 0 ? (
            <Card className="overflow-hidden rounded-xl border border-[#FDE68A] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <CardHeader className="border-b border-[#FDE68A] bg-[#FFFBEB] px-5 py-3.5">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle className="text-[15px] font-semibold text-[#92400E]">
                      Pemetaan Manual Nama Petugas (
                      {previewData.unmappedOfficers.length} nama)
                    </CardTitle>
                    <p className="mt-0.5 text-[12px] text-[#92400E]/90">
                      Pilih akun petugas aktif untuk setiap nama baru di Excel.
                      Pemetaan akan otomatis disimpan ke{" "}
                      <span className="font-mono">officer_aliases</span> agar
                      dikenali pada import berikutnya.
                    </p>
                  </div>
                  <StatusBadge
                    label={
                      liveCounts.remainingUnmappedNames > 0
                        ? `${liveCounts.remainingUnmappedNames} belum dipilih`
                        : "Semua terpetakan"
                    }
                    tone={
                      liveCounts.remainingUnmappedNames > 0
                        ? "warning"
                        : "success"
                    }
                  />
                </div>
              </CardHeader>

              <CardContent className="divide-y divide-[#F1F5F9] p-0">
                {previewData.unmappedOfficers.map((item) => {
                  const selectedOfficerId = officerMappings[item.aliasKey];
                  const selectedOfficer =
                    selectedOfficerId !== undefined
                      ? officerById.get(selectedOfficerId)
                      : undefined;

                  return (
                    <div
                      key={item.aliasKey}
                      className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 font-mono text-[12px] font-semibold text-[#0F172A]">
                            {item.rawName}
                          </span>
                          <span className="text-[12px] text-[#64748B] tabular-nums">
                            ({item.rowCount.toLocaleString("id-ID")} baris)
                          </span>
                        </div>
                        {item.sampleKodir ? (
                          <p className="text-[12px] text-[#64748B]">
                            KODIR di Excel:{" "}
                            <span className="font-medium text-[#334155]">
                              {item.sampleKodir}
                            </span>
                          </p>
                        ) : null}
                      </div>

                      <div className="w-full sm:w-[320px]">
                        <Select
                          value={
                            selectedOfficerId !== undefined
                              ? String(selectedOfficerId)
                              : ""
                          }
                          onValueChange={(val) => {
                            setCommitError(null);
                            if (!val) return;
                            const numId = Number(val);
                            if (Number.isInteger(numId) && numId > 0) {
                              setOfficerMappings((prev) => ({
                                ...prev,
                                [item.aliasKey]: numId,
                              }));
                            }
                          }}
                        >
                          <SelectTrigger
                            aria-label={`Petakan petugas ${item.rawName}`}
                            className="h-9 w-full border-[#CBD5E1] bg-white text-[13px]"
                          >
                            <SelectValue placeholder="Pilih akun petugas aktif...">
                              {() =>
                                selectedOfficer
                                  ? `${selectedOfficer.name} (@${selectedOfficer.username})`
                                  : "Pilih akun petugas aktif..."
                              }
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {previewData.activeOfficers.map((officer) => (
                              <SelectItem
                                key={officer.id}
                                value={String(officer.id)}
                              >
                                {officer.name} (@{officer.username})
                                {officer.coordinatorName
                                  ? ` — ${officer.coordinatorName}`
                                  : ""}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ) : null}

          {/* Tabel Pratinjau Compact */}
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            {/* Bar filter cepat */}
            <div className="flex flex-col gap-3 border-b border-[#E2E8F0] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant={previewFilter === "all" ? "default" : "outline"}
                  size="sm"
                  onClick={() => {
                    setPreviewFilter("all");
                    setPreviewPage(1);
                  }}
                  className={cn(
                    "h-8 text-[12px] tabular-nums",
                    previewFilter === "all"
                      ? "bg-[#1D4ED8] text-white hover:bg-[#1E40AF]"
                      : "border-[#CBD5E1] bg-white text-[#334155]"
                  )}
                >
                  Semua ({liveCounts.totalRows.toLocaleString("id-ID")})
                </Button>
                <Button
                  type="button"
                  variant={previewFilter === "error" ? "default" : "outline"}
                  size="sm"
                  onClick={() => {
                    setPreviewFilter("error");
                    setPreviewPage(1);
                  }}
                  className={cn(
                    "h-8 text-[12px] tabular-nums",
                    previewFilter === "error"
                      ? "bg-[#DC2626] text-white hover:bg-[#B91C1C]"
                      : "border-[#CBD5E1] bg-white text-[#991B1B]"
                  )}
                >
                  Error ({liveCounts.errorTabCount.toLocaleString("id-ID")})
                </Button>
                <Button
                  type="button"
                  variant={previewFilter === "warning" ? "default" : "outline"}
                  size="sm"
                  onClick={() => {
                    setPreviewFilter("warning");
                    setPreviewPage(1);
                  }}
                  className={cn(
                    "h-8 text-[12px] tabular-nums",
                    previewFilter === "warning"
                      ? "bg-[#D97706] text-white hover:bg-[#B45309]"
                      : "border-[#CBD5E1] bg-white text-[#92400E]"
                  )}
                >
                  Peringatan ({liveCounts.warningCount.toLocaleString("id-ID")})
                </Button>
              </div>

              <p className="text-[12px] text-[#64748B] tabular-nums">
                Terdeteksi {previewData.summary.detectedColumns} kolom header
              </p>
            </div>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F8FAFC]">
                    <TableHead className="h-9 w-[64px] px-3 text-[12px] font-semibold text-[#475569]">
                      Baris
                    </TableHead>
                    <TableHead className="h-9 w-[124px] px-3 text-[12px] font-semibold text-[#475569]">
                      Status
                    </TableHead>
                    <TableHead className="h-9 w-[132px] px-3 text-[12px] font-semibold text-[#475569]">
                      IDPEL
                    </TableHead>
                    <TableHead className="h-9 min-w-[160px] px-3 text-[12px] font-semibold text-[#475569]">
                      Nama Pelanggan
                    </TableHead>
                    <TableHead className="h-9 min-w-[160px] px-3 text-[12px] font-semibold text-[#475569]">
                      Petugas / Kodir
                    </TableHead>
                    <TableHead className="h-9 w-[136px] px-3 text-[12px] font-semibold text-[#475569]">
                      Periode / LBR
                    </TableHead>
                    <TableHead className="h-9 w-[150px] px-3 text-right text-[12px] font-semibold text-[#475569]">
                      Total Tunggakan
                    </TableHead>
                    <TableHead className="h-9 min-w-[240px] px-3 text-[12px] font-semibold text-[#475569]">
                      Keterangan / Alasan
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagedPreviewRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="py-10 text-center">
                        <p className="text-[13px] font-medium text-[#475569]">
                          Tidak ada baris pada filter ini.
                        </p>
                      </TableCell>
                    </TableRow>
                  ) : (
                    pagedPreviewRows.map((item) => {
                      const {
                        row,
                        resolvedOfficer,
                        stillUnmapped,
                        effectiveErrors,
                        effectiveWarnings,
                        effectiveStatus,
                      } = item;

                      const isErrorRow =
                        effectiveStatus === "error" ||
                        effectiveStatus === "unmapped";
                      const isWarningRow = effectiveStatus === "warning";

                      return (
                        <TableRow
                          key={row.rowNumber}
                          className={cn(
                            "border-b border-[#F1F5F9] text-[13px] text-[#0F172A]",
                            isErrorRow
                              ? "bg-[#FEF2F2] hover:bg-[#FEE2E2]/70"
                              : isWarningRow
                                ? "bg-[#FFFBEB]/60 hover:bg-[#FFFBEB]"
                                : "hover:bg-[#F8FAFC]"
                          )}
                        >
                          <TableCell className="px-3 py-2 font-mono text-[12px] text-[#64748B] tabular-nums">
                            {row.rowNumber}
                          </TableCell>
                          <TableCell className="px-3 py-2">
                            {effectiveStatus === "error" ? (
                              <StatusBadge label="Error" tone="danger" />
                            ) : effectiveStatus === "unmapped" ? (
                              <StatusBadge
                                label="Belum Dipetakan"
                                tone="danger"
                              />
                            ) : effectiveStatus === "warning" ? (
                              <StatusBadge label="Peringatan" tone="warning" />
                            ) : (
                              <StatusBadge label="Valid" tone="success" />
                            )}
                          </TableCell>
                          <TableCell className="px-3 py-2 font-mono text-[12px] font-medium text-[#0F172A] tabular-nums">
                            {row.idpel || "—"}
                          </TableCell>
                          <TableCell className="max-w-[200px] truncate px-3 py-2 font-medium text-[#0F172A]">
                            {row.namaPelanggan || "—"}
                          </TableCell>
                          <TableCell className="px-3 py-2">
                            <div className="min-w-0">
                              <p className="truncate text-[12px] font-medium text-[#0F172A]">
                                {resolvedOfficer
                                  ? resolvedOfficer.name
                                  : row.petugasRaw || "—"}
                              </p>
                              <p className="truncate text-[11px] text-[#64748B]">
                                {resolvedOfficer &&
                                row.petugasRaw &&
                                resolvedOfficer.name.toLowerCase() !==
                                  row.petugasRaw.toLowerCase()
                                  ? `Excel: ${row.petugasRaw}`
                                  : null}
                                {resolvedOfficer &&
                                row.petugasRaw &&
                                resolvedOfficer.name.toLowerCase() !==
                                  row.petugasRaw.toLowerCase() &&
                                row.kodirRaw
                                  ? " • "
                                  : null}
                                {row.kodirRaw ? `Kodir: ${row.kodirRaw}` : null}
                              </p>
                            </div>
                          </TableCell>
                          <TableCell className="px-3 py-2 whitespace-nowrap tabular-nums">
                            <p className="font-mono text-[12px] text-[#0F172A]">
                              {row.blAwal ?? "—"}–{row.blAkhir ?? "—"}
                            </p>
                            <p className="text-[11px] text-[#64748B]">
                              LBR: {row.lbr ?? "—"}
                            </p>
                          </TableCell>
                          <TableCell className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                            <p className="font-semibold text-[#0F172A]">
                              {formatRupiah(row.total)}
                            </p>
                            <p className="text-[11px] text-[#64748B]">
                              {formatRupiah(row.rptag)} +{" "}
                              {formatRupiah(row.rpbk)}
                            </p>
                          </TableCell>
                          <TableCell className="px-3 py-2 text-[12px]">
                            <div className="space-y-1">
                              {effectiveErrors.map((err, i) => (
                                <p key={`e-${i}`} className="text-[#991B1B]">
                                  • {err}
                                </p>
                              ))}
                              {stillUnmapped ? (
                                <p className="text-[#991B1B]">
                                  • PETUGAS &ldquo;{row.petugasRaw}&rdquo; belum
                                  dipetakan ke akun aktif.
                                </p>
                              ) : null}
                              {effectiveWarnings.map((warn, i) => (
                                <p key={`w-${i}`} className="text-[#92400E]">
                                  • {warn}
                                </p>
                              ))}
                              {effectiveErrors.length === 0 &&
                              !stillUnmapped &&
                              effectiveWarnings.length === 0 ? (
                                <span className="text-[#64748B]">—</span>
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Pagination tabel pratinjau */}
            <div className="flex flex-col gap-3 border-t border-[#E2E8F0] px-4 py-3 text-[12px] text-[#475569] sm:flex-row sm:items-center sm:justify-between">
              <p className="tabular-nums">
                Menampilkan{" "}
                <span className="font-medium text-[#0F172A]">
                  {previewRangeStart.toLocaleString("id-ID")}–
                  {previewRangeEnd.toLocaleString("id-ID")}
                </span>{" "}
                dari{" "}
                <span className="font-medium text-[#0F172A]">
                  {filteredPreviewRows.length.toLocaleString("id-ID")}
                </span>{" "}
                baris
              </p>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <span>Baris:</span>
                  <Select
                    value={String(previewPageSize)}
                    onValueChange={(val) => {
                      setPreviewPageSize(Number(val ?? "25"));
                      setPreviewPage(1);
                    }}
                  >
                    <SelectTrigger
                      aria-label="Jumlah baris pratinjau per halaman"
                      size="sm"
                      className="h-8 w-[72px] border-[#CBD5E1] bg-white text-[12px]"
                    >
                      <SelectValue>{() => String(previewPageSize)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {PREVIEW_PAGE_SIZES.map((size) => (
                        <SelectItem key={size} value={size}>
                          {size}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    disabled={safePreviewPage <= 1}
                    onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                    aria-label="Halaman pratinjau sebelumnya"
                    title="Halaman sebelumnya"
                    className="size-8 border-[#CBD5E1]"
                  >
                    <ChevronLeft className="size-4" />
                  </Button>
                  <span className="px-2 font-medium text-[#0F172A] tabular-nums">
                    {safePreviewPage} / {previewTotalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    disabled={safePreviewPage >= previewTotalPages}
                    onClick={() =>
                      setPreviewPage((p) => Math.min(previewTotalPages, p + 1))
                    }
                    aria-label="Halaman pratinjau berikutnya"
                    title="Halaman berikutnya"
                    className="size-8 border-[#CBD5E1]"
                  >
                    <ChevronRight className="size-4" />
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Panel Konfirmasi Simpan Batch */}
          <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <CardContent className="space-y-4 p-5">
              <div className="flex items-start gap-3">
                <Checkbox
                  id="overwrite-officer-checkbox"
                  checked={overwriteOfficer}
                  onCheckedChange={(checked) =>
                    setOverwriteOfficer(Boolean(checked))
                  }
                  disabled={commitLoading}
                  className="mt-0.5"
                />
                <div className="space-y-0.5">
                  <Label
                    htmlFor="overwrite-officer-checkbox"
                    className="cursor-pointer text-[13px] font-medium text-[#0F172A]"
                  >
                    Perbarui penugasan petugas untuk data periode yang sama
                  </Label>
                  <p className="text-[12px] text-[#64748B]">
                    Secara default tidak dicentang agar penugasan petugas pada
                    periode yang sudah ada tidak berubah. Hasil lapangan (tahap
                    Pratul/TUL, first input, status lunas, koordinat live
                    tagging, NIK, dan nomor HP) selalu dilindungi dan tidak
                    pernah tertimpa.
                  </p>
                </div>
              </div>

              {commitError ? (
                <div
                  role="alert"
                  className="flex items-center gap-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#991B1B]"
                >
                  <AlertCircle className="size-4 shrink-0 text-[#DC2626]" />
                  <span>{commitError}</span>
                </div>
              ) : null}

              <div className="flex flex-col gap-3 border-t border-[#E2E8F0] pt-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-[12px] text-[#475569] tabular-nums">
                  {liveCounts.readyCount === 0 ? (
                    <span className="font-medium text-[#991B1B]">
                      Tidak ada baris valid untuk disimpan.
                    </span>
                  ) : liveCounts.remainingUnmappedNames > 0 ? (
                    <span className="font-medium text-[#92400E]">
                      Selesaikan pemetaan{" "}
                      {liveCounts.remainingUnmappedNames} nama petugas terlebih
                      dahulu sebelum menyimpan.
                    </span>
                  ) : (
                    <span>
                      Siap menyimpan{" "}
                      <span className="font-semibold text-[#0F172A]">
                        {liveCounts.readyCount.toLocaleString("id-ID")} baris
                        valid
                      </span>
                      {liveCounts.errorCount > 0 ? (
                        <>
                          {" "}
                          (
                          <span className="font-medium text-[#991B1B]">
                            {liveCounts.errorCount.toLocaleString("id-ID")} baris
                            error dilewati
                          </span>
                          )
                        </>
                      ) : null}
                      .
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleResetPreview}
                    disabled={commitLoading}
                    className="h-9 border-[#CBD5E1] bg-white text-[13px] text-[#334155]"
                  >
                    Batal
                  </Button>
                  <Button
                    type="button"
                    onClick={handleCommitImport}
                    disabled={!canCommit}
                    className="h-9 bg-[#1D4ED8] text-[13px] text-white hover:bg-[#1E40AF]"
                  >
                    {commitLoading ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Menyimpan Batch...
                      </>
                    ) : (
                      <>
                        <Save className="size-4" />
                        Konfirmasi &amp; Simpan Batch
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Riwayat Import (import_batches) */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold text-[#0F172A]">
              Riwayat Import Excel
            </h2>
            <p className="mt-0.5 text-[12px] text-[#64748B]">
              Daftar batch import yang berhasil tersimpan (waktu dalam WIB).
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={refreshHistory}
            disabled={historyLoading}
            className="h-8 gap-1.5 border-[#CBD5E1] bg-white text-[12px] text-[#334155]"
          >
            <RotateCcw className="size-3.5" />
            Muat Ulang
          </Button>
        </div>

        {historyError ? (
          <div className="flex items-center justify-between gap-3 border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#991B1B]">
            <div className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0 text-[#DC2626]" />
              <span>{historyError}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={refreshHistory}
              className="h-8 border-[#FECACA] bg-white text-[#991B1B]"
            >
              Coba lagi
            </Button>
          </div>
        ) : null}

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F8FAFC]">
                <TableHead className="h-9 w-[96px] px-4 text-[12px] font-semibold text-[#475569]">
                  Batch
                </TableHead>
                <TableHead className="h-9 w-[176px] px-4 text-[12px] font-semibold text-[#475569]">
                  Waktu Unggah (WIB)
                </TableHead>
                <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                  Nama File
                </TableHead>
                <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                  Pengunggah
                </TableHead>
                <TableHead className="h-9 w-[140px] px-4 text-right text-[12px] font-semibold text-[#475569]">
                  Baris Disimpan
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {historyLoading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <TableRow
                    key={idx}
                    className="h-10 border-b border-[#F1F5F9]"
                  >
                    <TableCell className="px-4">
                      <Skeleton className="h-4 w-12" />
                    </TableCell>
                    <TableCell className="px-4">
                      <Skeleton className="h-4 w-32" />
                    </TableCell>
                    <TableCell className="px-4">
                      <Skeleton className="h-4 w-48" />
                    </TableCell>
                    <TableCell className="px-4">
                      <Skeleton className="h-4 w-36" />
                    </TableCell>
                    <TableCell className="px-4 text-right">
                      <Skeleton className="ml-auto h-4 w-16" />
                    </TableCell>
                  </TableRow>
                ))
              ) : historyRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center">
                      <History
                        className="size-8 text-[#94A3B8]"
                        strokeWidth={1.5}
                      />
                      <p className="mt-2.5 text-[14px] font-semibold text-[#0F172A]">
                        Belum ada riwayat import
                      </p>
                      <p className="mt-1 text-[13px] text-[#64748B]">
                        Unggah file `.xlsx` di atas untuk mulai mengimpor data
                        tunggakan pelanggan PLN.
                      </p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                historyRows.map((batch) => (
                  <TableRow
                    key={batch.id}
                    className="h-10 border-b border-[#F1F5F9] text-[13px] text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <TableCell className="px-4 font-mono text-[12px] font-medium text-[#334155] tabular-nums">
                      #{batch.id}
                    </TableCell>
                    <TableCell className="px-4 whitespace-nowrap text-[#475569] tabular-nums">
                      {formatWibCompact(batch.createdAt)}
                    </TableCell>
                    <TableCell className="max-w-[320px] truncate px-4 font-medium text-[#0F172A]">
                      {batch.fileName}
                    </TableCell>
                    <TableCell className="px-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[#0F172A]">
                          {batch.uploadedByName}
                        </span>
                        <RoleBadge role={batch.uploadedByRole} />
                      </div>
                    </TableCell>
                    <TableCell className="px-4 text-right font-semibold text-[#0F172A] tabular-nums">
                      {batch.rowCount.toLocaleString("id-ID")}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination riwayat */}
        <div className="flex flex-col gap-3 border-t border-[#E2E8F0] px-4 py-3 text-[12px] text-[#475569] sm:flex-row sm:items-center sm:justify-between">
          <p className="tabular-nums">
            Menampilkan{" "}
            <span className="font-medium text-[#0F172A]">
              {historyRangeStart}–{historyRangeEnd}
            </span>{" "}
            dari{" "}
            <span className="font-medium text-[#0F172A]">
              {historyTotal.toLocaleString("id-ID")}
            </span>{" "}
            batch
          </p>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span>Baris:</span>
              <Select
                value={String(historyPageSize)}
                onValueChange={(val) => {
                  setHistoryPageSize(Number(val ?? "10"));
                  setHistoryPage(1);
                }}
              >
                <SelectTrigger
                  aria-label="Jumlah batch per halaman"
                  size="sm"
                  className="h-8 w-[72px] border-[#CBD5E1] bg-white text-[12px]"
                >
                  <SelectValue>{() => String(historyPageSize)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {HISTORY_PAGE_SIZES.map((size) => (
                    <SelectItem key={size} value={size}>
                      {size}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                disabled={historyPage <= 1}
                onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                aria-label="Halaman riwayat sebelumnya"
                title="Halaman sebelumnya"
                className="size-8 border-[#CBD5E1]"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="px-2 font-medium text-[#0F172A] tabular-nums">
                {historyPage} / {historyTotalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                disabled={historyPage >= historyTotalPages}
                onClick={() =>
                  setHistoryPage((p) => Math.min(historyTotalPages, p + 1))
                }
                aria-label="Halaman riwayat berikutnya"
                title="Halaman berikutnya"
                className="size-8 border-[#CBD5E1]"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
