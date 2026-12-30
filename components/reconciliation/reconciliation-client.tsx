"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  FileCheck2,
  FileSpreadsheet,
  Info,
  Loader2,
  RotateCcw,
  Save,
  Scale,
  Search,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { formatPeriodLabel, formatRupiah } from "@/lib/format";
import {
  MAX_RECON_FILE_BYTES,
  RECON_PAGE_SIZES,
  type ReconColumnMapping,
  type ReconListSummary,
  type ReconPaymentItem,
  type ReconPreviewResponse,
  type ReconPreviewStatus,
} from "@/lib/reconciliation/constants";
import { formatWibCompact } from "@/lib/time";
import { cn } from "@/lib/utils";
import {
  ReconStatusBadge,
  StageBadge,
  StatusBadge,
} from "@/components/domain/status-badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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

type ActiveTab = "upload" | "list";
type PreviewFilter = "all" | ReconPreviewStatus;

const UNMAPPED_OPTION = "__none__";

const APPROVAL_FILTER_LABELS: Record<string, string> = {
  all: "Semua Status Persetujuan",
  menunggu_persetujuan: "Menunggu Persetujuan",
  disetujui: "Sudah Disetujui",
};

const MATCH_FILTER_LABELS: Record<string, string> = {
  all: "Semua Kategori",
  cocok: "Cocok",
  selisih: "Selisih Nominal",
  perlu_pilih_periode: "Perlu Pilih Periode",
  tidak_ditemukan: "Tidak Ditemukan",
};

const REQUIRED_FIELD_LABELS: Record<"idpel" | "amount" | "paidAt", string> = {
  idpel: "IDPEL",
  amount: "Nominal Bayar",
  paidAt: "Tanggal Bayar",
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface CommitSuccessSummary {
  insertedCount: number;
  summary: {
    sourceFile: string;
    totalRows: number;
    insertedCount: number;
    cocok: number;
    selisih: number;
    tidakDitemukan: number;
    perluPilihPeriode: number;
    sudahLunasSkipped: number;
    duplicateSkipped: number;
    invalidSkipped: number;
  };
}

export function ReconciliationClient() {
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = React.useState<ActiveTab>("upload");

  // --- State Tab 1: Upload, Mapping & Pratinjau ---
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [dragOver, setDragOver] = React.useState(false);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const [previewData, setPreviewData] =
    React.useState<ReconPreviewResponse | null>(null);
  const [columnMapping, setColumnMapping] = React.useState<ReconColumnMapping>({
    idpel: null,
    amount: null,
    paidAt: null,
    externalRef: null,
    blAkhir: null,
  });
  const [previewArrearsSelections, setPreviewArrearsSelections] =
    React.useState<Record<string, number>>({});
  const [previewFilter, setPreviewFilter] =
    React.useState<PreviewFilter>("all");
  const [previewPage, setPreviewPage] = React.useState(1);
  const [previewPageSize, setPreviewPageSize] = React.useState(25);
  const [commitLoading, setCommitLoading] = React.useState(false);
  const [commitError, setCommitError] = React.useState<string | null>(null);
  const [commitSuccess, setCommitSuccess] =
    React.useState<CommitSuccessSummary | null>(null);

  // --- State Tab 2: Daftar Rekonsiliasi & Persetujuan SPV/MU ---
  const [qInput, setQInput] = React.useState("");
  const [qDebounced, setQDebounced] = React.useState("");
  const [approvalStatus, setApprovalStatus] = React.useState("all");
  const [matchStatus, setMatchStatus] = React.useState("all");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [listPage, setListPage] = React.useState(1);
  const [listPageSize, setListPageSize] = React.useState(25);
  const [listRefreshTick, setListRefreshTick] = React.useState(0);

  const [listRows, setListRows] = React.useState<ReconPaymentItem[]>([]);
  const [listSummary, setListSummary] = React.useState<ReconListSummary>({
    totalBaris: 0,
    cocok: 0,
    selisih: 0,
    tidakDitemukan: 0,
    perluPilihPeriode: 0,
    menungguPersetujuan: 0,
    disetujui: 0,
    totalNominalDisetujui: 0,
    totalNominalMenunggu: 0,
  });
  const [listTotal, setListTotal] = React.useState(0);
  const [listTotalPages, setListTotalPages] = React.useState(1);
  const [listLoadedKey, setListLoadedKey] = React.useState("");
  const [listError, setListError] = React.useState<string | null>(null);

  // Seleksi & Dialog Persetujuan SPV/MU
  const [selectedIds, setSelectedIds] = React.useState<number[]>([]);
  const [approveDialogOpen, setApproveDialogOpen] = React.useState(false);
  const [approveTargets, setApproveTargets] = React.useState<ReconPaymentItem[]>(
    []
  );
  const [confirmSelisihChecked, setConfirmSelisihChecked] =
    React.useState(false);
  const [approveSubmitting, setApproveSubmitting] = React.useState(false);

  // Dialog Pilih Periode untuk baris multi-periode (perlu_pilih_periode)
  const [periodDialogRow, setPeriodDialogRow] =
    React.useState<ReconPaymentItem | null>(null);
  const [chosenArrearsId, setChosenArrearsId] = React.useState<string>("");
  const [periodConfirmSelisih, setPeriodConfirmSelisih] = React.useState(false);
  const [periodSubmitting, setPeriodSubmitting] = React.useState(false);

  // Debounce pencarian
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setQDebounced(qInput.trim());
      setListPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [qInput]);

  const listRequestKey = `${listPage}|${listPageSize}|${qDebounced}|${approvalStatus}|${matchStatus}|${dateFrom}|${dateTo}|${listRefreshTick}`;
  const listLoading = listLoadedKey !== listRequestKey;

  const refreshList = React.useCallback(() => {
    setListRefreshTick((t) => t + 1);
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();

    async function loadList() {
      try {
        const params = new URLSearchParams({
          page: String(listPage),
          pageSize: String(listPageSize),
        });
        if (qDebounced) params.set("q", qDebounced);
        if (approvalStatus !== "all")
          params.set("approvalStatus", approvalStatus);
        if (matchStatus !== "all") params.set("matchStatus", matchStatus);
        if (dateFrom) params.set("dateFrom", dateFrom);
        if (dateTo) params.set("dateTo", dateTo);

        const res = await fetch(`/api/reconciliation?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (!res.ok) {
          setListError(
            typeof json.error === "string"
              ? json.error
              : "Gagal memuat daftar rekonsiliasi."
          );
          setListLoadedKey(listRequestKey);
          return;
        }

        setListError(null);
        setListRows(json.data ?? []);
        if (json.summary) {
          setListSummary(json.summary);
        }
        setListTotal(json.pagination?.total ?? 0);
        setListTotalPages(json.pagination?.totalPages ?? 1);
        setSelectedIds([]);
        setListLoadedKey(listRequestKey);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error(err);
        setListError("Tidak dapat terhubung ke server.");
        setListLoadedKey(listRequestKey);
      }
    }

    void loadList();
    return () => controller.abort();
  }, [
    approvalStatus,
    dateFrom,
    dateTo,
    listPage,
    listPageSize,
    listRequestKey,
    matchStatus,
    qDebounced,
  ]);

  // --- Handlers Tab 1 ---
  function handlePickFile(file: File | null) {
    setPreviewError(null);
    setCommitError(null);
    setCommitSuccess(null);

    if (!file) {
      setSelectedFile(null);
      return;
    }

    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".xlsx") && !lower.endsWith(".csv")) {
      setPreviewError("Format file harus .xlsx atau .csv.");
      setSelectedFile(null);
      return;
    }
    if (file.size === 0) {
      setPreviewError("File yang dipilih kosong.");
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_RECON_FILE_BYTES) {
      setPreviewError("Ukuran file melebihi batas maksimal 10 MB.");
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  }

  async function handleUploadPreview() {
    if (!selectedFile) {
      setPreviewError("Pilih file .xlsx atau .csv terlebih dahulu.");
      return;
    }

    setPreviewLoading(true);
    setPreviewError(null);
    setCommitError(null);
    setCommitSuccess(null);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch("/api/reconciliation/preview", {
        method: "POST",
        body: formData,
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        setPreviewError(
          typeof json.error === "string"
            ? json.error
            : "Gagal memproses pratinjau file pembayaran."
        );
        return;
      }

      const data = json as ReconPreviewResponse;
      setPreviewData(data);
      setColumnMapping(data.columnMapping);
      setPreviewArrearsSelections({});
      setPreviewFilter("all");
      setPreviewPage(1);

      if (data.missingRequiredMappings.length > 0) {
        toast.info(
          "Header non-standar terdeteksi. Petakan kolom wajib lalu klik Terapkan Pemetaan."
        );
      } else {
        toast.success(
          `Pratinjau selesai: ${data.summary.totalRows.toLocaleString("id-ID")} baris dianalisis.`
        );
      }
    } catch {
      setPreviewError("Koneksi terganggu saat mengirim file pratinjau.");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleRemapPreview(
    nextMapping: ReconColumnMapping = columnMapping,
    nextSelections: Record<string, number> = previewArrearsSelections
  ) {
    if (!previewData) return;

    setPreviewLoading(true);
    setPreviewError(null);
    setCommitError(null);

    try {
      const res = await fetch("/api/reconciliation/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          previewId: previewData.previewId,
          columnMapping: nextMapping,
          arrearsSelections: nextSelections,
        }),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        setPreviewError(
          typeof json.error === "string"
            ? json.error
            : "Gagal menerapkan pemetaan kolom."
        );
        return;
      }

      const data = json as ReconPreviewResponse;
      setPreviewData(data);
      setColumnMapping(data.columnMapping);
      setPreviewPage(1);

      if (data.missingRequiredMappings.length === 0) {
        toast.success("Pemetaan kolom diterapkan dan hasil pencocokan diperbarui.");
      }
    } catch {
      setPreviewError("Koneksi terganggu saat menerapkan pemetaan kolom.");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleCommitReconciliation() {
    if (!previewData) return;
    if (previewData.missingRequiredMappings.length > 0) {
      setCommitError(
        "Lengkapi pemetaan kolom wajib (IDPEL, Nominal Bayar, Tanggal Bayar) terlebih dahulu."
      );
      return;
    }

    setCommitLoading(true);
    setCommitError(null);

    try {
      const res = await fetch("/api/reconciliation/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          previewId: previewData.previewId,
          columnMapping,
          arrearsSelections: previewArrearsSelections,
        }),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        setCommitError(
          typeof json.error === "string"
            ? json.error
            : "Gagal menyimpan hasil rekonsiliasi."
        );
        return;
      }

      const committed = json as CommitSuccessSummary;
      setCommitSuccess(committed);
      setPreviewData(null);
      setSelectedFile(null);
      setPreviewArrearsSelections({});
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      refreshList();

      if (committed.insertedCount > 0) {
        toast.success(
          `${committed.insertedCount.toLocaleString("id-ID")} baris rekonsiliasi berhasil disimpan ke antrean persetujuan.`
        );
      } else {
        toast.info(
          "Tidak ada baris baru yang ditambahkan (seluruh baris duplikat, sudah lunas, atau invalid)."
        );
      }
    } catch {
      setCommitError("Koneksi terganggu saat menyimpan hasil rekonsiliasi.");
    } finally {
      setCommitLoading(false);
    }
  }

  function resetUploadWorkspace() {
    setSelectedFile(null);
    setPreviewData(null);
    setPreviewError(null);
    setCommitError(null);
    setCommitSuccess(null);
    setPreviewArrearsSelections({});
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  // --- Preview Table Filter & Pagination ---
  const filteredPreviewRows = React.useMemo(() => {
    if (!previewData) return [];
    if (previewFilter === "all") return previewData.rows;
    return previewData.rows.filter((r) => r.status === previewFilter);
  }, [previewData, previewFilter]);

  const previewTotalPages = Math.max(
    1,
    Math.ceil(filteredPreviewRows.length / previewPageSize)
  );
  const paginatedPreviewRows = React.useMemo(() => {
    const start = (previewPage - 1) * previewPageSize;
    return filteredPreviewRows.slice(start, start + previewPageSize);
  }, [filteredPreviewRows, previewPage, previewPageSize]);

  // --- Handlers Tab 2: Selection & Approval ---
  const isRowSelectable = (row: ReconPaymentItem): boolean =>
    row.approvedAt === null &&
    row.arrearsId !== null &&
    (row.matchStatus === "cocok" || row.matchStatus === "selisih");

  const selectableCocokIdsOnPage = React.useMemo(
    () =>
      listRows
        .filter(
          (r) =>
            r.approvedAt === null &&
            r.arrearsId !== null &&
            r.matchStatus === "cocok"
        )
        .map((r) => r.id),
    [listRows]
  );

  const selectedItems = React.useMemo(
    () => listRows.filter((r) => selectedIds.includes(r.id)),
    [listRows, selectedIds]
  );

  const selectedTotalAmount = React.useMemo(
    () => selectedItems.reduce((acc, item) => acc + item.amount, 0),
    [selectedItems]
  );

  function toggleRowSelection(id: number, checked: boolean) {
    setSelectedIds((prev) =>
      checked
        ? prev.includes(id)
          ? prev
          : [...prev, id]
        : prev.filter((item) => item !== id)
    );
  }

  function handleSelectAllCocokOnPage() {
    if (selectableCocokIdsOnPage.length === 0) {
      toast.info("Tidak ada baris Cocok menunggu persetujuan pada halaman ini.");
      return;
    }
    setSelectedIds(selectableCocokIdsOnPage);
  }

  function openApproveDialog(targets: ReconPaymentItem[]) {
    if (targets.length === 0) return;
    setApproveTargets(targets);
    setConfirmSelisihChecked(false);
    setApproveDialogOpen(true);
  }

  const approveDialogHasSelisih = React.useMemo(
    () => approveTargets.some((t) => t.matchStatus === "selisih"),
    [approveTargets]
  );

  async function handleConfirmApprove() {
    if (approveTargets.length === 0) return;
    if (approveDialogHasSelisih && !confirmSelisihChecked) {
      toast.error("Centang konfirmasi selisih nominal terlebih dahulu.");
      return;
    }

    setApproveSubmitting(true);
    try {
      const res = await fetch("/api/reconciliation/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentIds: approveTargets.map((t) => t.id),
          allowSelisih: approveDialogHasSelisih ? confirmSelisihChecked : false,
        }),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(
          typeof json.error === "string"
            ? json.error
            : "Gagal menyetujui pembayaran."
        );
        if (res.status === 409) {
          refreshList();
        }
        return;
      }

      toast.success(
        `${json.approvedCount ?? approveTargets.length} pembayaran disetujui & ditandai lunas (${formatRupiah(json.totalAmount ?? 0)}).`
      );
      setApproveDialogOpen(false);
      setApproveTargets([]);
      setSelectedIds([]);
      refreshList();
    } catch {
      toast.error("Koneksi terganggu saat menyetujui pembayaran.");
    } finally {
      setApproveSubmitting(false);
    }
  }

  function openPeriodDialog(row: ReconPaymentItem) {
    setPeriodDialogRow(row);
    const defaultCand = row.candidateArrears[0];
    setChosenArrearsId(defaultCand ? String(defaultCand.arrearsId) : "");
    setPeriodConfirmSelisih(false);
  }

  const selectedPeriodCandidate = React.useMemo(() => {
    if (!periodDialogRow || !chosenArrearsId) return null;
    return (
      periodDialogRow.candidateArrears.find(
        (c) => String(c.arrearsId) === chosenArrearsId
      ) ?? null
    );
  }, [chosenArrearsId, periodDialogRow]);

  const periodCandidateDiff =
    periodDialogRow && selectedPeriodCandidate
      ? periodDialogRow.amount - selectedPeriodCandidate.total
      : 0;
  const periodCandidateHasSelisih =
    selectedPeriodCandidate !== null && periodCandidateDiff !== 0;

  async function handleApproveWithPeriodOverride() {
    if (!periodDialogRow || !selectedPeriodCandidate) return;
    if (periodCandidateHasSelisih && !periodConfirmSelisih) {
      toast.error("Centang konfirmasi selisih nominal terlebih dahulu.");
      return;
    }

    setPeriodSubmitting(true);
    try {
      const res = await fetch("/api/reconciliation/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentIds: [periodDialogRow.id],
          allowSelisih: periodCandidateHasSelisih
            ? periodConfirmSelisih
            : false,
          overrides: [
            {
              paymentId: periodDialogRow.id,
              arrearsId: selectedPeriodCandidate.arrearsId,
            },
          ],
        }),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(
          typeof json.error === "string"
            ? json.error
            : "Gagal menyetujui pembayaran dengan periode terpilih."
        );
        if (res.status === 409) {
          refreshList();
        }
        return;
      }

      toast.success(
        `Pembayaran IDPEL ${periodDialogRow.idpel} disetujui untuk periode ${formatPeriodLabel(selectedPeriodCandidate.blAkhir)}.`
      );
      setPeriodDialogRow(null);
      refreshList();
    } catch {
      toast.error("Koneksi terganggu saat menyetujui pembayaran.");
    } finally {
      setPeriodSubmitting(false);
    }
  }

  const activeListFilterCount =
    (qInput.trim() ? 1 : 0) +
    (approvalStatus !== "all" ? 1 : 0) +
    (matchStatus !== "all" ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0);

  function resetListFilters() {
    setQInput("");
    setQDebounced("");
    setApprovalStatus("all");
    setMatchStatus("all");
    setDateFrom("");
    setDateTo("");
    setListPage(1);
  }

  const listRangeStart = listTotal === 0 ? 0 : (listPage - 1) * listPageSize + 1;
  const listRangeEnd = Math.min(listPage * listPageSize, listTotal);

  return (
    <div className="space-y-4">
      {/* Header halaman */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[21px] font-semibold tracking-tight text-[#0F172A]">
            Rekonsiliasi Pembayaran
          </h1>
          <p className="mt-0.5 text-[13px] text-[#475569]">
            Cocokkan data pembayaran atau rekening koran dengan tunggakan aktif,
            lalu sahkan pelunasan oleh SPV/MU.
          </p>
        </div>

        {/* Segmented Tab Switcher */}
        <div
          role="tablist"
          aria-label="Mode halaman rekonsiliasi"
          className="inline-flex w-fit rounded-lg border border-[#E2E8F0] bg-white p-1 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "upload"}
            onClick={() => setActiveTab("upload")}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors",
              activeTab === "upload"
                ? "bg-[#EFF6FF] text-[#1D4ED8]"
                : "text-[#475569] hover:text-[#0F172A]"
            )}
          >
            <Upload className="size-3.5" />
            Upload &amp; Cocokkan
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "list"}
            onClick={() => setActiveTab("list")}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors",
              activeTab === "list"
                ? "bg-[#EFF6FF] text-[#1D4ED8]"
                : "text-[#475569] hover:text-[#0F172A]"
            )}
          >
            <Scale className="size-3.5" />
            Daftar &amp; Persetujuan
            {listSummary.menungguPersetujuan > 0 ? (
              <span className="ml-0.5 rounded-full bg-[#FEF3C7] px-1.5 py-0.2 text-[11px] font-semibold text-[#92400E] tabular-nums">
                {listSummary.menungguPersetujuan}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      {/* Info Banner Asumsi #9 & #8 */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3 text-[12.5px] text-[#1E40AF]">
        <Info className="mt-0.5 size-4 shrink-0 text-[#1D4ED8]" />
        <div className="space-y-0.5">
          <p className="font-medium text-[#1E3A8A]">
            Parser adaptif sementara (.xlsx / .csv + pemetaan kolom manual)
          </p>
          <p className="text-[#1E40AF]/90">
            Menunggu contoh format resmi rekening koran PT DEI, sistem mendukung
            deteksi header otomatis dan pemetaan kolom manual. Status{" "}
            <span className="font-medium">Lunas</span> pada dashboard &amp; QA
            hanya ditetapkan setelah persetujuan SPV/MU di halaman ini (klaim{" "}
            <em>Sudah Bayar</em> dari petugas hanya ditampilkan sebagai indikator
            bantu).
          </p>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: UPLOAD, MAPPING KOLOM & PRATINJAU                          */}
      {/* ================================================================= */}
      {activeTab === "upload" ? (
        <div className="space-y-4">
          {/* Banner hasil commit berhasil */}
          {commitSuccess ? (
            <div className="flex flex-col gap-3 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-[#16A34A]" />
                <div className="text-[13px] text-[#166534]">
                  <p className="font-semibold">
                    Hasil pencocokan tersimpan ({commitSuccess.summary.sourceFile})
                  </p>
                  <p className="mt-0.5 tabular-nums">
                    Baris baru tersimpan:{" "}
                    <strong>
                      {commitSuccess.insertedCount.toLocaleString("id-ID")}
                    </strong>{" "}
                    (Cocok: {commitSuccess.summary.cocok}, Selisih:{" "}
                    {commitSuccess.summary.selisih}, Tidak Ditemukan:{" "}
                    {commitSuccess.summary.tidakDitemukan}, Perlu Pilih Periode:{" "}
                    {commitSuccess.summary.perluPilihPeriode}) • Dilewati —
                    Duplikat: {commitSuccess.summary.duplicateSkipped}, Sudah
                    Lunas: {commitSuccess.summary.sudahLunasSkipped}, Invalid:{" "}
                    {commitSuccess.summary.invalidSkipped}.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setApprovalStatus("menunggu_persetujuan");
                  setActiveTab("list");
                }}
                className="h-9 shrink-0 bg-[#1D4ED8] text-white hover:bg-[#1E40AF]"
              >
                Buka Daftar &amp; Persetujuan
              </Button>
            </div>
          ) : null}

          {/* Zona unggah file */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0F172A]">
                  1. Unggah File Pembayaran / Rekening Koran
                </h2>
                <p className="text-[12.5px] text-[#64748B]">
                  Format diterima: <span className="font-mono">.xlsx</span> atau{" "}
                  <span className="font-mono">.csv</span> (maksimal 10 MB).
                  Kolom wajib: IDPEL (12 digit), Nominal Bayar, dan Tanggal
                  Bayar (WIB).
                </p>
              </div>
              {previewData ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={resetUploadWorkspace}
                  className="h-8 gap-1.5 border-[#CBD5E1] text-[12px]"
                >
                  <RotateCcw className="size-3.5" />
                  Ganti File
                </Button>
              ) : null}
            </div>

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
                handlePickFile(dropped);
              }}
              className={cn(
                "mt-3 flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-colors",
                dragOver
                  ? "border-[#1D4ED8] bg-[#EFF6FF]"
                  : "border-[#CBD5E1] bg-[#F8FAFC]"
              )}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.csv"
                className="hidden"
                onChange={(e) => handlePickFile(e.target.files?.[0] ?? null)}
              />
              <div className="flex size-10 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1D4ED8]">
                <FileSpreadsheet className="size-5" strokeWidth={1.75} />
              </div>

              {selectedFile ? (
                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                  <span className="font-mono text-[13px] font-medium text-[#0F172A]">
                    {selectedFile.name}
                  </span>
                  <span className="rounded bg-[#E2E8F0] px-1.5 py-0.5 text-[11px] font-medium text-[#334155] tabular-nums">
                    {formatFileSize(selectedFile.size)}
                  </span>
                  <button
                    type="button"
                    aria-label="Hapus pilihan file"
                    title="Hapus pilihan file"
                    onClick={() => {
                      setSelectedFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    className="inline-flex size-6 items-center justify-center rounded-md text-[#64748B] hover:bg-[#E2E8F0] hover:text-[#0F172A]"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <p className="mt-2 text-[13.5px] font-medium text-[#0F172A]">
                    Tarik &amp; lepas file pembayaran di sini, atau pilih dari
                    perangkat
                  </p>
                  <p className="mt-0.5 text-[12px] text-[#64748B]">
                    Excel (.xlsx) atau CSV (.csv) • Maksimal 10 MB • Upload ulang
                    file yang sama bersifat idempoten
                  </p>
                </>
              )}

              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={previewLoading}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 border-[#CBD5E1] bg-white text-[13px]"
                >
                  Pilih File (.xlsx / .csv)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!selectedFile || previewLoading}
                  onClick={handleUploadPreview}
                  className="h-9 gap-1.5 bg-[#1D4ED8] text-[13px] text-white hover:bg-[#1E40AF]"
                >
                  {previewLoading ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Memproses...
                    </>
                  ) : (
                    <>
                      <Upload className="size-4" />
                      Pratinjau &amp; Cocokkan
                    </>
                  )}
                </Button>
              </div>
            </div>

            {previewError ? (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-[13px] text-[#991B1B]">
                <AlertCircle className="size-4 shrink-0 text-[#DC2626]" />
                <span>{previewError}</span>
              </div>
            ) : null}
          </div>

          {/* Panel Pemetaan Kolom (muncul otomatis setelah preview) */}
          {previewData ? (
            <div
              className={cn(
                "rounded-xl border bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
                previewData.missingRequiredMappings.length > 0
                  ? "border-[#FDE68A]"
                  : "border-[#E2E8F0]"
              )}
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#F1F5F9] text-[#334155]">
                    <Columns3 className="size-4" />
                  </div>
                  <div>
                    <h2 className="text-[15px] font-semibold text-[#0F172A]">
                      2. Pemetaan Kolom ({previewData.fileName})
                    </h2>
                    <p className="text-[12.5px] text-[#64748B]">
                      {previewData.headers.length} header terdeteksi •{" "}
                      {previewData.summary.totalRows.toLocaleString("id-ID")}{" "}
                      baris data. Sesuaikan pemetaan bila format header berbeda
                      dari standar.
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={previewLoading}
                  onClick={() => void handleRemapPreview()}
                  className="h-9 gap-1.5 bg-[#1D4ED8] text-[13px] text-white hover:bg-[#1E40AF]"
                >
                  {previewLoading ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Columns3 className="size-3.5" />
                  )}
                  Terapkan Pemetaan
                </Button>
              </div>

              {previewData.missingRequiredMappings.length > 0 ? (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2 text-[12.5px] text-[#92400E]">
                  <AlertTriangle className="size-4 shrink-0 text-[#D97706]" />
                  <span>
                    Kolom wajib belum terdeteksi otomatis:{" "}
                    <strong>
                      {previewData.missingRequiredMappings
                        .map((k) => REQUIRED_FIELD_LABELS[k])
                        .join(", ")}
                    </strong>
                    . Pilih kolom yang sesuai di bawah lalu klik{" "}
                    <strong>Terapkan Pemetaan</strong>.
                  </span>
                </div>
              ) : null}

              <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {(
                  [
                    { key: "idpel", label: "IDPEL (Wajib) *" },
                    { key: "amount", label: "Nominal Bayar (Wajib) *" },
                    { key: "paidAt", label: "Tanggal Bayar (Wajib) *" },
                    { key: "externalRef", label: "No. Referensi (Opsional)" },
                    { key: "blAkhir", label: "BL Akhir / Periode (Opsional)" },
                  ] as const
                ).map((field) => {
                  const val = columnMapping[field.key] ?? UNMAPPED_OPTION;
                  const isMissing =
                    (field.key === "idpel" ||
                      field.key === "amount" ||
                      field.key === "paidAt") &&
                    !columnMapping[field.key];
                  return (
                    <div key={field.key} className="space-y-1">
                      <Label className="text-[12px] font-medium text-[#334155]">
                        {field.label}
                      </Label>
                      <Select
                        value={val}
                        onValueChange={(next) => {
                          const normalized =
                            !next || next === UNMAPPED_OPTION ? null : next;
                          setColumnMapping((prev) => ({
                            ...prev,
                            [field.key]: normalized,
                          }));
                        }}
                      >
                        <SelectTrigger
                          aria-label={field.label}
                          className={cn(
                            "h-9 w-full bg-white text-[13px]",
                            isMissing
                              ? "border-[#D97706] bg-[#FFFBEB]"
                              : "border-[#CBD5E1]"
                          )}
                        >
                          <SelectValue>
                            {() =>
                              columnMapping[field.key] ?? "— Tidak dipetakan —"
                            }
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={UNMAPPED_OPTION}>
                            — Tidak dipetakan —
                          </SelectItem>
                          {previewData.headers.map((header) => (
                            <SelectItem key={header} value={header}>
                              {header}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Ringkasan & Tabel Pratinjau */}
          {previewData && previewData.missingRequiredMappings.length === 0 ? (
            <>
              {/* 5 Kartu Ringkasan Pratinjau */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-[#475569]">
                      Cocok
                    </span>
                    <span className="flex size-8 items-center justify-center rounded-lg bg-[#F0FDF4] text-[#16A34A]">
                      <CheckCircle2 className="size-4" />
                    </span>
                  </div>
                  <p className="mt-2 text-[24px] font-bold text-[#166534] tabular-nums">
                    {previewData.summary.cocok.toLocaleString("id-ID")}
                  </p>
                  <p className="text-[11.5px] text-[#64748B]">
                    Nominal tepat dengan tagihan
                  </p>
                </div>

                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-[#475569]">
                      Selisih Nominal
                    </span>
                    <span className="flex size-8 items-center justify-center rounded-lg bg-[#FFFBEB] text-[#D97706]">
                      <AlertTriangle className="size-4" />
                    </span>
                  </div>
                  <p className="mt-2 text-[24px] font-bold text-[#92400E] tabular-nums">
                    {previewData.summary.selisih.toLocaleString("id-ID")}
                  </p>
                  <p className="text-[11.5px] text-[#64748B]">
                    {previewData.summary.perluPilihPeriode > 0
                      ? `+ ${previewData.summary.perluPilihPeriode} perlu pilih periode`
                      : "Perlu tinjauan SPV/MU"}
                  </p>
                </div>

                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-[#475569]">
                      Tidak Ditemukan
                    </span>
                    <span className="flex size-8 items-center justify-center rounded-lg bg-[#FEF2F2] text-[#DC2626]">
                      <AlertCircle className="size-4" />
                    </span>
                  </div>
                  <p className="mt-2 text-[24px] font-bold text-[#991B1B] tabular-nums">
                    {previewData.summary.tidakDitemukan.toLocaleString("id-ID")}
                  </p>
                  <p className="text-[11.5px] text-[#64748B]">
                    Invalid format: {previewData.summary.invalid} baris
                  </p>
                </div>

                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-[#475569]">
                      Duplikat / Lunas
                    </span>
                    <span className="flex size-8 items-center justify-center rounded-lg bg-[#F1F5F9] text-[#475569]">
                      <Clock className="size-4" />
                    </span>
                  </div>
                  <p className="mt-2 text-[24px] font-bold text-[#334155] tabular-nums">
                    {(
                      previewData.summary.duplikat +
                      previewData.summary.sudahLunas
                    ).toLocaleString("id-ID")}
                  </p>
                  <p className="text-[11.5px] text-[#64748B] tabular-nums">
                    Duplikat {previewData.summary.duplikat} • Lunas{" "}
                    {previewData.summary.sudahLunas}
                  </p>
                </div>

                <div className="col-span-2 rounded-xl border border-[#BFDBFE] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-[#1E40AF]">
                      Siap Disimpan
                    </span>
                    <span className="flex size-8 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1D4ED8]">
                      <FileCheck2 className="size-4" />
                    </span>
                  </div>
                  <p className="mt-2 text-[24px] font-bold text-[#0F172A] tabular-nums">
                    {previewData.summary.siapSimpan.toLocaleString("id-ID")}
                  </p>
                  <p className="truncate text-[11.5px] font-medium text-[#475569] tabular-nums">
                    {formatRupiah(previewData.summary.totalNominalSiapSimpan)}
                  </p>
                </div>
              </div>

              {/* Kartu Tabel Pratinjau + Bar Konfirmasi Simpan */}
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                {/* Filter status & tombol simpan */}
                <div className="flex flex-col gap-3 border-b border-[#E2E8F0] p-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        {
                          key: "all",
                          label: "Semua",
                          count: previewData.summary.totalRows,
                        },
                        {
                          key: "cocok",
                          label: "Cocok",
                          count: previewData.summary.cocok,
                        },
                        {
                          key: "selisih",
                          label: "Selisih",
                          count: previewData.summary.selisih,
                        },
                        {
                          key: "perlu_pilih_periode",
                          label: "Pilih Periode",
                          count: previewData.summary.perluPilihPeriode,
                        },
                        {
                          key: "tidak_ditemukan",
                          label: "Tidak Ditemukan",
                          count: previewData.summary.tidakDitemukan,
                        },
                        {
                          key: "duplikat",
                          label: "Duplikat",
                          count: previewData.summary.duplikat,
                        },
                        {
                          key: "sudah_lunas",
                          label: "Sudah Lunas",
                          count: previewData.summary.sudahLunas,
                        },
                        {
                          key: "invalid",
                          label: "Invalid",
                          count: previewData.summary.invalid,
                        },
                      ] as Array<{
                        key: PreviewFilter;
                        label: string;
                        count: number;
                      }>
                    ).map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          setPreviewFilter(item.key);
                          setPreviewPage(1);
                        }}
                        className={cn(
                          "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors",
                          previewFilter === item.key
                            ? "border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]"
                            : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
                        )}
                      >
                        <span>{item.label}</span>
                        <span className="rounded bg-[#F1F5F9] px-1.5 text-[11px] text-[#334155] tabular-nums">
                          {item.count}
                        </span>
                      </button>
                    ))}
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    disabled={commitLoading || previewLoading}
                    onClick={handleCommitReconciliation}
                    className="h-9 shrink-0 gap-1.5 bg-[#1D4ED8] text-[13px] text-white hover:bg-[#1E40AF]"
                  >
                    {commitLoading ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Menyimpan...
                      </>
                    ) : (
                      <>
                        <Save className="size-4" />
                        Simpan Hasil Pencocokan ({previewData.summary.siapSimpan})
                      </>
                    )}
                  </Button>
                </div>

                {commitError ? (
                  <div className="flex items-center gap-2 border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-[13px] text-[#991B1B]">
                    <AlertCircle className="size-4 shrink-0 text-[#DC2626]" />
                    <span>{commitError}</span>
                  </div>
                ) : null}

                {/* Tabel pratinjau compact */}
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-b border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F8FAFC]">
                        <TableHead className="h-9 w-12 px-3 text-[12px] font-semibold text-[#475569]">
                          Brs
                        </TableHead>
                        <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                          IDPEL &amp; Pelanggan
                        </TableHead>
                        <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                          Periode / Target
                        </TableHead>
                        <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                          Tagihan
                        </TableHead>
                        <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                          Bayar
                        </TableHead>
                        <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                          Selisih
                        </TableHead>
                        <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                          Tgl Bayar (WIB) &amp; Ref
                        </TableHead>
                        <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                          Status &amp; Alasan
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paginatedPreviewRows.length === 0 ? (
                        <TableRow>
                          <TableCell
                            colSpan={8}
                            className="py-10 text-center text-[13px] text-[#64748B]"
                          >
                            Tidak ada baris yang cocok dengan filter pratinjau
                            ini.
                          </TableCell>
                        </TableRow>
                      ) : (
                        paginatedPreviewRows.map((row) => (
                          <TableRow
                            key={`${row.rowNumber}-${row.dedupeKey ?? "inv"}`}
                            className={cn(
                              "border-b border-[#F1F5F9] text-[13px] text-[#0F172A]",
                              row.status === "invalid"
                                ? "bg-[#FEF2F2]/60 hover:bg-[#FEF2F2]"
                                : "hover:bg-[#F8FAFC]"
                            )}
                          >
                            <TableCell className="px-3 font-mono text-[12px] text-[#64748B] tabular-nums">
                              {row.rowNumber}
                            </TableCell>
                            <TableCell className="px-3">
                              <div className="font-mono text-[12.5px] font-medium text-[#0F172A] tabular-nums">
                                {row.idpel || "—"}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[#475569]">
                                <span className="truncate max-w-[200px]">
                                  {row.customerName ?? "Tidak terdaftar"}
                                </span>
                                {row.hasOfficerPaidClaim ? (
                                  <StatusBadge
                                    label="Klaim Petugas: Sudah Bayar"
                                    tone="teal"
                                    className="text-[10.5px]"
                                  />
                                ) : null}
                              </div>
                            </TableCell>
                            <TableCell className="px-3">
                              {row.candidateArrears.length > 1 &&
                              row.dedupeKey ? (
                                <Select
                                  value={
                                    row.arrearsId ? String(row.arrearsId) : ""
                                  }
                                  onValueChange={(val) => {
                                    if (!val || !row.dedupeKey) return;
                                    const nextSel = {
                                      ...previewArrearsSelections,
                                      [row.dedupeKey]: Number(val),
                                    };
                                    setPreviewArrearsSelections(nextSel);
                                    void handleRemapPreview(
                                      columnMapping,
                                      nextSel
                                    );
                                  }}
                                >
                                  <SelectTrigger
                                    aria-label="Pilih periode tunggakan"
                                    size="sm"
                                    className="h-8 w-[175px] border-[#CBD5E1] bg-white text-[12px]"
                                  >
                                    <SelectValue>
                                      {() =>
                                        row.matchedBlAkhir
                                          ? `${formatPeriodLabel(row.matchedBlAkhir)} (${formatRupiah(row.expectedAmount)})`
                                          : "Pilih periode..."
                                      }
                                    </SelectValue>
                                  </SelectTrigger>
                                  <SelectContent>
                                    {row.candidateArrears.map((c) => (
                                      <SelectItem
                                        key={c.arrearsId}
                                        value={String(c.arrearsId)}
                                      >
                                        {formatPeriodLabel(c.blAkhir)} •{" "}
                                        {formatRupiah(c.total)}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              ) : row.matchedBlAkhir ? (
                                <span className="font-mono text-[12px] text-[#334155]">
                                  {formatPeriodLabel(row.matchedBlAkhir)}
                                </span>
                              ) : row.blAkhir ? (
                                <span className="font-mono text-[12px] text-[#64748B]">
                                  {formatPeriodLabel(row.blAkhir)}
                                </span>
                              ) : (
                                <span className="text-[#94A3B8]">—</span>
                              )}
                            </TableCell>
                            <TableCell className="px-3 text-right font-medium text-[#475569] tabular-nums">
                              {row.expectedAmount !== null
                                ? formatRupiah(row.expectedAmount)
                                : "—"}
                            </TableCell>
                            <TableCell className="px-3 text-right font-semibold text-[#0F172A] tabular-nums">
                              {row.amount !== null
                                ? formatRupiah(row.amount)
                                : "—"}
                            </TableCell>
                            <TableCell
                              className={cn(
                                "px-3 text-right font-medium tabular-nums",
                                row.diffAmount === null || row.diffAmount === 0
                                  ? "text-[#64748B]"
                                  : "text-[#92400E]"
                              )}
                            >
                              {row.diffAmount === null
                                ? "—"
                                : row.diffAmount === 0
                                  ? "Rp 0"
                                  : `${row.diffAmount > 0 ? "+" : ""}${formatRupiah(row.diffAmount)}`}
                            </TableCell>
                            <TableCell className="px-3 whitespace-nowrap">
                              <div className="text-[12.5px] text-[#0F172A] tabular-nums">
                                {formatWibCompact(row.paidAt)}
                              </div>
                              {row.externalRef ? (
                                <div className="max-w-[160px] truncate font-mono text-[11px] text-[#64748B]">
                                  {row.externalRef}
                                </div>
                              ) : null}
                            </TableCell>
                            <TableCell className="max-w-[290px] px-3">
                              <div className="flex flex-col items-start gap-1">
                                <ReconStatusBadge status={row.status} />
                                <p className="text-[11.5px] leading-snug text-[#475569]">
                                  {row.reason}
                                </p>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>

                {/* Pagination Pratinjau */}
                <div className="flex flex-col gap-2 border-t border-[#E2E8F0] px-4 py-3 text-[12px] text-[#475569] sm:flex-row sm:items-center sm:justify-between">
                  <p className="tabular-nums">
                    Menampilkan{" "}
                    <span className="font-medium text-[#0F172A]">
                      {filteredPreviewRows.length === 0
                        ? 0
                        : (previewPage - 1) * previewPageSize + 1}
                      –
                      {Math.min(
                        previewPage * previewPageSize,
                        filteredPreviewRows.length
                      )}
                    </span>{" "}
                    dari{" "}
                    <span className="font-medium text-[#0F172A]">
                      {filteredPreviewRows.length.toLocaleString("id-ID")}
                    </span>{" "}
                    baris pratinjau
                  </p>
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5">
                      <span>Baris:</span>
                      <Select
                        value={String(previewPageSize)}
                        onValueChange={(v) => {
                          setPreviewPageSize(Number(v ?? "25"));
                          setPreviewPage(1);
                        }}
                      >
                        <SelectTrigger
                          aria-label="Baris pratinjau per halaman"
                          size="sm"
                          className="h-8 w-[72px] border-[#CBD5E1] bg-white text-[12px]"
                        >
                          <SelectValue>
                            {() => String(previewPageSize)}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {RECON_PAGE_SIZES.map((s) => (
                            <SelectItem key={s} value={String(s)}>
                              {s}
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
                        disabled={previewPage <= 1}
                        onClick={() =>
                          setPreviewPage((p) => Math.max(1, p - 1))
                        }
                        aria-label="Halaman pratinjau sebelumnya"
                        title="Halaman sebelumnya"
                        className="size-8 border-[#CBD5E1]"
                      >
                        <ChevronLeft className="size-4" />
                      </Button>
                      <span className="px-2 font-medium text-[#0F172A] tabular-nums">
                        {previewPage} / {previewTotalPages}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        disabled={previewPage >= previewTotalPages}
                        onClick={() =>
                          setPreviewPage((p) =>
                            Math.min(previewTotalPages, p + 1)
                          )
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
            </>
          ) : null}
        </div>
      ) : null}

      {/* ================================================================= */}
      {/* TAB 2: DAFTAR REKONSILIASI & PERSETUJUAN SPV/MU                   */}
      {/* ================================================================= */}
      {activeTab === "list" ? (
        <div className="space-y-4">
          {/* 5 Kartu KPI Daftar Rekonsiliasi */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[#475569]">
                  Menunggu Persetujuan
                </span>
                <span className="flex size-8 items-center justify-center rounded-lg bg-[#FFFBEB] text-[#D97706]">
                  <Clock className="size-4" />
                </span>
              </div>
              <p className="mt-2 text-[24px] font-bold text-[#0F172A] tabular-nums">
                {listSummary.menungguPersetujuan.toLocaleString("id-ID")}
              </p>
              <p className="truncate text-[11.5px] text-[#64748B] tabular-nums">
                {formatRupiah(listSummary.totalNominalMenunggu)}
              </p>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[#475569]">
                  Cocok
                </span>
                <span className="flex size-8 items-center justify-center rounded-lg bg-[#F0FDF4] text-[#16A34A]">
                  <CheckCircle2 className="size-4" />
                </span>
              </div>
              <p className="mt-2 text-[24px] font-bold text-[#166534] tabular-nums">
                {listSummary.cocok.toLocaleString("id-ID")}
              </p>
              <p className="text-[11.5px] text-[#64748B]">
                Dari {listSummary.totalBaris.toLocaleString("id-ID")} total baris
              </p>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[#475569]">
                  Selisih Nominal
                </span>
                <span className="flex size-8 items-center justify-center rounded-lg bg-[#FFFBEB] text-[#D97706]">
                  <AlertTriangle className="size-4" />
                </span>
              </div>
              <p className="mt-2 text-[24px] font-bold text-[#92400E] tabular-nums">
                {listSummary.selisih.toLocaleString("id-ID")}
              </p>
              <p className="text-[11.5px] text-[#64748B]">
                {listSummary.perluPilihPeriode > 0
                  ? `+ ${listSummary.perluPilihPeriode} perlu pilih periode`
                  : "Wajib konfirmasi eksplisit"}
              </p>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[#475569]">
                  Tidak Ditemukan
                </span>
                <span className="flex size-8 items-center justify-center rounded-lg bg-[#FEF2F2] text-[#DC2626]">
                  <AlertCircle className="size-4" />
                </span>
              </div>
              <p className="mt-2 text-[24px] font-bold text-[#991B1B] tabular-nums">
                {listSummary.tidakDitemukan.toLocaleString("id-ID")}
              </p>
              <p className="text-[11.5px] text-[#64748B]">
                Tidak dapat ditandai lunas
              </p>
            </div>

            <div className="col-span-2 rounded-xl border border-[#BBF7D0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-1">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[#166534]">
                  Disetujui &amp; Lunas
                </span>
                <span className="flex size-8 items-center justify-center rounded-lg bg-[#F0FDF4] text-[#16A34A]">
                  <Scale className="size-4" />
                </span>
              </div>
              <p className="mt-2 text-[24px] font-bold text-[#0F172A] tabular-nums">
                {listSummary.disetujui.toLocaleString("id-ID")}
              </p>
              <p className="truncate text-[11.5px] font-semibold text-[#166534] tabular-nums">
                {formatRupiah(listSummary.totalNominalDisetujui)}
              </p>
            </div>
          </div>

          {/* Kartu Filter + Toolbar Aksi Massal + Tabel + Pagination */}
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            {/* Filter Bar */}
            <div className="flex flex-wrap items-center gap-2.5 border-b border-[#E2E8F0] p-4">
              <div className="relative min-w-[230px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-[#64748B]" />
                <Input
                  type="search"
                  value={qInput}
                  onChange={(e) => setQInput(e.target.value)}
                  placeholder="Cari 5 angka akhir IDPEL, nama, atau referensi..."
                  aria-label="Cari 5 angka terakhir IDPEL, nama pelanggan, atau referensi"
                  className="h-9 border-[#CBD5E1] bg-white pl-8 text-[13px]"
                />
              </div>

              <Select
                value={approvalStatus}
                onValueChange={(val) => {
                  setApprovalStatus(val ?? "all");
                  setListPage(1);
                }}
              >
                <SelectTrigger
                  aria-label="Filter status persetujuan"
                  className="h-9 w-[195px] border-[#CBD5E1] bg-white text-[13px]"
                >
                  <SelectValue>
                    {() => APPROVAL_FILTER_LABELS[approvalStatus]}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(APPROVAL_FILTER_LABELS).map(([k, lbl]) => (
                    <SelectItem key={k} value={k}>
                      {lbl}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={matchStatus}
                onValueChange={(val) => {
                  setMatchStatus(val ?? "all");
                  setListPage(1);
                }}
              >
                <SelectTrigger
                  aria-label="Filter kategori pencocokan"
                  className="h-9 w-[175px] border-[#CBD5E1] bg-white text-[13px]"
                >
                  <SelectValue>
                    {() => MATCH_FILTER_LABELS[matchStatus]}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(MATCH_FILTER_LABELS).map(([k, lbl]) => (
                    <SelectItem key={k} value={k}>
                      {lbl}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <div className="flex items-center gap-1.5">
                <span className="text-[12px] text-[#64748B]">Bayar (WIB):</span>
                <Input
                  type="date"
                  aria-label="Tanggal bayar mulai WIB"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setListPage(1);
                  }}
                  className="h-9 w-[142px] border-[#CBD5E1] bg-white text-[13px]"
                />
                <span className="text-[12px] text-[#64748B]">s.d.</span>
                <Input
                  type="date"
                  aria-label="Tanggal bayar akhir WIB"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setListPage(1);
                  }}
                  className="h-9 w-[142px] border-[#CBD5E1] bg-white text-[13px]"
                />
              </div>

              {activeListFilterCount > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={resetListFilters}
                  className="h-9 gap-1.5 text-[13px] text-[#475569] hover:text-[#0F172A]"
                >
                  <RotateCcw className="size-3.5" />
                  Reset filter
                </Button>
              ) : null}
            </div>

            {/* Toolbar Persetujuan Massal */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-[#475569]">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={selectableCocokIdsOnPage.length === 0}
                  onClick={handleSelectAllCocokOnPage}
                  className="h-8 border-[#CBD5E1] bg-white text-[12px]"
                >
                  Pilih Semua Cocok ({selectableCocokIdsOnPage.length})
                </Button>
                {selectedIds.length > 0 ? (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedIds([])}
                      className="h-8 text-[12px] text-[#475569]"
                    >
                      Batal Pilih
                    </Button>
                    <span className="font-medium text-[#0F172A] tabular-nums">
                      {selectedIds.length} baris dipilih (
                      {formatRupiah(selectedTotalAmount)})
                    </span>
                  </>
                ) : (
                  <span className="text-[12px] text-[#64748B]">
                    Centang baris <strong>Cocok</strong> atau{" "}
                    <strong>Selisih</strong> yang menunggu persetujuan untuk
                    menyetujui secara massal.
                  </span>
                )}
              </div>

              <Button
                type="button"
                size="sm"
                disabled={selectedItems.length === 0}
                onClick={() => openApproveDialog(selectedItems)}
                className="h-8 gap-1.5 bg-[#1D4ED8] text-[12.5px] text-white hover:bg-[#1E40AF]"
              >
                <CheckCircle2 className="size-3.5" />
                Setujui Terpilih ({selectedItems.length})
              </Button>
            </div>

            {/* Error State */}
            {listError ? (
              <div className="flex items-center justify-between gap-3 border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#991B1B]">
                <div className="flex items-center gap-2">
                  <AlertCircle className="size-4 shrink-0 text-[#DC2626]" />
                  <span>{listError}</span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={refreshList}
                  className="h-8 border-[#FECACA] bg-white text-[#991B1B]"
                >
                  Coba lagi
                </Button>
              </div>
            ) : null}

            {/* Tabel Daftar Rekonsiliasi */}
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F8FAFC]">
                    <TableHead className="h-9 w-10 px-3 text-center">
                      <span className="sr-only">Pilih</span>
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                      IDPEL &amp; Pelanggan
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                      Periode
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                      Tagihan
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                      Bayar
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                      Selisih
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                      Tgl Bayar (WIB) &amp; Sumber
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                      Kategori
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                      Persetujuan
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                      Aksi
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {listLoading ? (
                    Array.from({ length: 6 }).map((_, idx) => (
                      <TableRow
                        key={idx}
                        className="h-11 border-b border-[#F1F5F9]"
                      >
                        <TableCell className="px-3">
                          <Skeleton className="mx-auto size-4" />
                        </TableCell>
                        <TableCell className="px-3">
                          <Skeleton className="h-4 w-36" />
                        </TableCell>
                        <TableCell className="px-3">
                          <Skeleton className="h-4 w-16" />
                        </TableCell>
                        <TableCell className="px-3">
                          <Skeleton className="ml-auto h-4 w-20" />
                        </TableCell>
                        <TableCell className="px-3">
                          <Skeleton className="ml-auto h-4 w-20" />
                        </TableCell>
                        <TableCell className="px-3">
                          <Skeleton className="ml-auto h-4 w-16" />
                        </TableCell>
                        <TableCell className="px-3">
                          <Skeleton className="h-4 w-32" />
                        </TableCell>
                        <TableCell className="px-3">
                          <Skeleton className="h-5 w-20" />
                        </TableCell>
                        <TableCell className="px-3">
                          <Skeleton className="h-5 w-24" />
                        </TableCell>
                        <TableCell className="px-3 text-right">
                          <Skeleton className="ml-auto h-7 w-16" />
                        </TableCell>
                      </TableRow>
                    ))
                  ) : listRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={10} className="py-12 text-center">
                        <div className="mx-auto flex max-w-sm flex-col items-center">
                          <Scale
                            className="size-8 text-[#94A3B8]"
                            strokeWidth={1.5}
                          />
                          <p className="mt-2.5 text-[14px] font-semibold text-[#0F172A]">
                            Belum ada data rekonsiliasi pembayaran
                          </p>
                          <p className="mt-1 text-[13px] text-[#64748B]">
                            Unggah file pembayaran (.xlsx/.csv) pada tab Upload
                            &amp; Cocokkan untuk mulai mencocokkan tagihan.
                          </p>
                          <div className="mt-3 flex items-center gap-2">
                            {activeListFilterCount > 0 ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={resetListFilters}
                                className="h-8 border-[#CBD5E1]"
                              >
                                Reset filter
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => setActiveTab("upload")}
                                className="h-8 bg-[#1D4ED8] text-white hover:bg-[#1E40AF]"
                              >
                                Unggah File Pembayaran
                              </Button>
                            )}
                          </div>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    listRows.map((row) => {
                      const selectable = isRowSelectable(row);
                      const isChecked = selectedIds.includes(row.id);

                      return (
                        <TableRow
                          key={row.id}
                          className="border-b border-[#F1F5F9] text-[13px] text-[#0F172A] hover:bg-[#F8FAFC]"
                        >
                          <TableCell className="px-3 text-center">
                            <Checkbox
                              checked={isChecked}
                              disabled={!selectable}
                              aria-label={`Pilih pembayaran #${row.id} IDPEL ${row.idpel ?? ""}`}
                              onCheckedChange={(checked) =>
                                toggleRowSelection(row.id, Boolean(checked))
                              }
                            />
                          </TableCell>
                          <TableCell className="px-3">
                            <div className="font-mono text-[12.5px] font-medium text-[#0F172A] tabular-nums">
                              {row.idpel ?? "—"}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[#475569]">
                              <span className="max-w-[190px] truncate">
                                {row.customerName ?? "Tidak terdaftar"}
                              </span>
                              {row.hasOfficerPaidClaim ? (
                                <StatusBadge
                                  label="Klaim Sudah Bayar"
                                  tone="teal"
                                  className="text-[10.5px]"
                                />
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell className="px-3 whitespace-nowrap">
                            {row.arrearBlAkhir ? (
                              <div className="flex flex-col gap-0.5">
                                <span className="font-mono text-[12px] text-[#334155]">
                                  {formatPeriodLabel(row.arrearBlAkhir)}
                                </span>
                                {row.arrearStage ? (
                                  <StageBadge
                                    stage={row.arrearStage}
                                    className="w-fit text-[10px]"
                                  />
                                ) : null}
                              </div>
                            ) : row.blAkhir ? (
                              <span className="font-mono text-[12px] text-[#64748B]">
                                {formatPeriodLabel(row.blAkhir)}
                              </span>
                            ) : (
                              <span className="text-[#94A3B8]">—</span>
                            )}
                          </TableCell>
                          <TableCell className="px-3 text-right font-medium text-[#475569] tabular-nums">
                            {row.arrearTotal !== null
                              ? formatRupiah(row.arrearTotal)
                              : "—"}
                          </TableCell>
                          <TableCell className="px-3 text-right font-semibold text-[#0F172A] tabular-nums">
                            {formatRupiah(row.amount)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "px-3 text-right font-medium tabular-nums",
                              row.diffAmount === null || row.diffAmount === 0
                                ? "text-[#64748B]"
                                : "text-[#92400E]"
                            )}
                          >
                            {row.diffAmount === null
                              ? "—"
                              : row.diffAmount === 0
                                ? "Rp 0"
                                : `${row.diffAmount > 0 ? "+" : ""}${formatRupiah(row.diffAmount)}`}
                          </TableCell>
                          <TableCell className="px-3">
                            <div className="whitespace-nowrap text-[12.5px] text-[#0F172A] tabular-nums">
                              {formatWibCompact(row.paidAt)}
                            </div>
                            <div className="max-w-[190px] truncate text-[11px] text-[#64748B]">
                              {row.externalRef ? (
                                <span className="font-mono">
                                  {row.externalRef}
                                </span>
                              ) : (
                                <span>{row.sourceFile}</span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="max-w-[220px] px-3">
                            <div className="flex flex-col items-start gap-0.5">
                              <ReconStatusBadge status={row.matchStatus} />
                              {row.matchNote ? (
                                <p
                                  className="line-clamp-2 text-[11px] leading-snug text-[#64748B]"
                                  title={row.matchNote}
                                >
                                  {row.matchNote}
                                </p>
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell className="px-3 whitespace-nowrap">
                            {row.approvedAt ? (
                              <div className="flex flex-col items-start gap-0.5">
                                <StatusBadge
                                  label="Disetujui / Lunas"
                                  tone="success"
                                />
                                <span className="text-[11px] text-[#64748B] tabular-nums">
                                  {row.approvedByName ?? "SPV/MU"} •{" "}
                                  {formatWibCompact(row.approvedAt)}
                                </span>
                              </div>
                            ) : (
                              <StatusBadge
                                label="Menunggu SPV/MU"
                                tone="warning"
                              />
                            )}
                          </TableCell>
                          <TableCell className="px-3 text-right whitespace-nowrap">
                            {row.approvedAt ? (
                              <span className="text-[12px] text-[#64748B]">
                                Selesai
                              </span>
                            ) : row.matchStatus === "perlu_pilih_periode" &&
                              row.candidateArrears.length > 0 ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openPeriodDialog(row)}
                                className="h-8 border-[#BFDBFE] bg-[#EFF6FF] px-2.5 text-[12px] font-medium text-[#1D4ED8] hover:bg-[#DBEAFE]"
                              >
                                Pilih Periode
                              </Button>
                            ) : row.matchStatus === "tidak_ditemukan" ||
                              !row.arrearsId ? (
                              <span
                                className="text-[11.5px] text-[#94A3B8]"
                                title="Baris tanpa tunggakan tujuan tidak dapat disetujui"
                              >
                                Tidak bisa disetujui
                              </span>
                            ) : (
                              <Button
                                type="button"
                                variant={
                                  row.matchStatus === "selisih"
                                    ? "outline"
                                    : "default"
                                }
                                size="sm"
                                onClick={() => openApproveDialog([row])}
                                className={cn(
                                  "h-8 px-2.5 text-[12px]",
                                  row.matchStatus === "selisih"
                                    ? "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] hover:bg-[#FEF3C7]"
                                    : "bg-[#1D4ED8] text-white hover:bg-[#1E40AF]"
                                )}
                              >
                                {row.matchStatus === "selisih"
                                  ? "Tinjau & Setujui"
                                  : "Setujui"}
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Pagination Daftar Rekonsiliasi */}
            <div className="flex flex-col gap-3 border-t border-[#E2E8F0] px-4 py-3 text-[12px] text-[#475569] sm:flex-row sm:items-center sm:justify-between">
              <p className="tabular-nums">
                Menampilkan{" "}
                <span className="font-medium text-[#0F172A]">
                  {listRangeStart}–{listRangeEnd}
                </span>{" "}
                dari{" "}
                <span className="font-medium text-[#0F172A]">
                  {listTotal.toLocaleString("id-ID")}
                </span>{" "}
                data
              </p>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <span>Baris:</span>
                  <Select
                    value={String(listPageSize)}
                    onValueChange={(val) => {
                      setListPageSize(Number(val ?? "25"));
                      setListPage(1);
                    }}
                  >
                    <SelectTrigger
                      aria-label="Jumlah baris per halaman"
                      size="sm"
                      className="h-8 w-[72px] border-[#CBD5E1] bg-white text-[12px]"
                    >
                      <SelectValue>{() => String(listPageSize)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {RECON_PAGE_SIZES.map((s) => (
                        <SelectItem key={s} value={String(s)}>
                          {s}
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
                    disabled={listPage <= 1}
                    onClick={() => setListPage((p) => Math.max(1, p - 1))}
                    aria-label="Halaman sebelumnya"
                    title="Halaman sebelumnya"
                    className="size-8 border-[#CBD5E1]"
                  >
                    <ChevronLeft className="size-4" />
                  </Button>
                  <span className="px-2 font-medium text-[#0F172A] tabular-nums">
                    {listPage} / {listTotalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    disabled={listPage >= listTotalPages}
                    onClick={() =>
                      setListPage((p) => Math.min(listTotalPages, p + 1))
                    }
                    aria-label="Halaman berikutnya"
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
      ) : null}

      {/* ================================================================= */}
      {/* ALERT DIALOG: KONFIRMASI PERSETUJUAN SPV/MU                       */}
      {/* ================================================================= */}
      <AlertDialog
        open={approveDialogOpen}
        onOpenChange={(open) => {
          if (!approveSubmitting) setApproveDialogOpen(open);
        }}
      >
        <AlertDialogContent className="border border-[#E2E8F0] bg-white sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[16px] font-semibold text-[#0F172A]">
              Konfirmasi Persetujuan Rekonsiliasi
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[13px] text-[#475569]">
              Anda akan menyetujui{" "}
              <strong className="text-[#0F172A]">
                {approveTargets.length} baris pembayaran
              </strong>{" "}
              dengan total nominal{" "}
              <strong className="text-[#0F172A] tabular-nums">
                {formatRupiah(
                  approveTargets.reduce((sum, r) => sum + r.amount, 0)
                )}
              </strong>
              . Tunggakan terkait akan langsung ditandai{" "}
              <strong>Lunas</strong> dengan tanggal bayar sesuai mutasi dan
              tercermin di Dashboard, Data Pelanggan, Tabel QA, serta Ekspor
              Excel.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {approveDialogHasSelisih ? (
            <div className="space-y-2.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[12.5px] text-[#92400E]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#D97706]" />
                <div>
                  <p className="font-semibold">
                    Perhatian: Terdapat baris dengan selisih nominal
                  </p>
                  <p className="mt-0.5">
                    {
                      approveTargets.filter((t) => t.matchStatus === "selisih")
                        .length
                    }{" "}
                    dari {approveTargets.length} baris terpilih memiliki nominal
                    bayar yang berbeda dari total tagihan tunggakan.
                  </p>
                </div>
              </div>
              <label className="flex cursor-pointer items-start gap-2 pt-1">
                <Checkbox
                  checked={confirmSelisihChecked}
                  onCheckedChange={(checked) =>
                    setConfirmSelisihChecked(Boolean(checked))
                  }
                  className="mt-0.5"
                />
                <span className="font-medium text-[#78350F]">
                  Saya sebagai SPV/MU mengonfirmasi persetujuan baris dengan
                  selisih nominal ini.
                </span>
              </label>
            </div>
          ) : null}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={approveSubmitting}>
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={
                approveSubmitting ||
                (approveDialogHasSelisih && !confirmSelisihChecked)
              }
              onClick={handleConfirmApprove}
              className="bg-[#1D4ED8] text-white hover:bg-[#1E40AF]"
            >
              {approveSubmitting ? (
                <>
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                  Menyetujui...
                </>
              ) : (
                "Setujui & Tandai Lunas"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ================================================================= */}
      {/* DIALOG: PILIH PERIODE TUNGGAKAN (MULTI-PERIODE)                   */}
      {/* ================================================================= */}
      <Dialog
        open={Boolean(periodDialogRow)}
        onOpenChange={(open) => {
          if (!open && !periodSubmitting) setPeriodDialogRow(null);
        }}
      >
        <DialogContent className="border border-[#E2E8F0] bg-white sm:max-w-lg">
          {periodDialogRow ? (
            <>
              <DialogHeader>
                <DialogTitle className="text-[16px] font-semibold text-[#0F172A]">
                  Pilih Periode Tunggakan Tujuan
                </DialogTitle>
                <DialogDescription className="text-[13px] text-[#475569]">
                  IDPEL{" "}
                  <span className="font-mono font-medium text-[#0F172A]">
                    {periodDialogRow.idpel}
                  </span>{" "}
                  ({periodDialogRow.customerName}) memiliki lebih dari satu
                  periode tunggakan belum lunas. Nominal bayar:{" "}
                  <strong className="text-[#0F172A] tabular-nums">
                    {formatRupiah(periodDialogRow.amount)}
                  </strong>
                  .
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 py-1">
                <div className="space-y-1.5">
                  <Label className="text-[13px] font-medium text-[#334155]">
                    Tunggakan Belum Lunas
                  </Label>
                  <Select
                    value={chosenArrearsId}
                    onValueChange={(val) => {
                      setChosenArrearsId(val ?? "");
                      setPeriodConfirmSelisih(false);
                    }}
                  >
                    <SelectTrigger className="h-9 w-full border-[#CBD5E1] bg-white text-[13px]">
                      <SelectValue>
                        {() =>
                          selectedPeriodCandidate
                            ? `${formatPeriodLabel(selectedPeriodCandidate.blAkhir)} — ${formatRupiah(selectedPeriodCandidate.total)} (${selectedPeriodCandidate.officerName})`
                            : "Pilih tunggakan tujuan..."
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {periodDialogRow.candidateArrears.map((c) => (
                        <SelectItem
                          key={c.arrearsId}
                          value={String(c.arrearsId)}
                        >
                          {formatPeriodLabel(c.blAkhir)} ({c.lbr} LBR) •{" "}
                          {formatRupiah(c.total)} • {c.officerName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {selectedPeriodCandidate ? (
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[12.5px]">
                    <div className="flex items-center justify-between">
                      <span className="text-[#475569]">Total Tagihan</span>
                      <span className="font-semibold text-[#0F172A] tabular-nums">
                        {formatRupiah(selectedPeriodCandidate.total)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between">
                      <span className="text-[#475569]">Nominal Bayar</span>
                      <span className="font-semibold text-[#0F172A] tabular-nums">
                        {formatRupiah(periodDialogRow.amount)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between border-t border-[#E2E8F0] pt-1.5">
                      <span className="text-[#475569]">Selisih</span>
                      <span
                        className={cn(
                          "font-semibold tabular-nums",
                          periodCandidateDiff === 0
                            ? "text-[#166534]"
                            : "text-[#92400E]"
                        )}
                      >
                        {periodCandidateDiff === 0
                          ? "Rp 0 (Cocok)"
                          : `${periodCandidateDiff > 0 ? "+" : ""}${formatRupiah(periodCandidateDiff)}`}
                      </span>
                    </div>
                  </div>
                ) : null}

                {periodCandidateHasSelisih ? (
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[12.5px] text-[#78350F]">
                    <Checkbox
                      checked={periodConfirmSelisih}
                      onCheckedChange={(c) =>
                        setPeriodConfirmSelisih(Boolean(c))
                      }
                      className="mt-0.5"
                    />
                    <span className="font-medium">
                      Saya mengonfirmasi persetujuan untuk periode ini meskipun
                      terdapat selisih nominal.
                    </span>
                  </label>
                ) : null}
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={periodSubmitting}
                  onClick={() => setPeriodDialogRow(null)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  disabled={
                    periodSubmitting ||
                    !selectedPeriodCandidate ||
                    (periodCandidateHasSelisih && !periodConfirmSelisih)
                  }
                  onClick={handleApproveWithPeriodOverride}
                  className="bg-[#1D4ED8] text-white hover:bg-[#1E40AF]"
                >
                  {periodSubmitting ? (
                    <>
                      <Loader2 className="mr-1.5 size-4 animate-spin" />
                      Menyetujui...
                    </>
                  ) : (
                    "Tetapkan Periode & Setujui"
                  )}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
