"use client";

import * as React from "react";
import Link from "next/link";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  AlertCircle,
  FileSpreadsheet,
  Loader2,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Table2,
  X,
} from "lucide-react";
import type { UserRole } from "@/db/schema";
import {
  FIELD_STATUS_META,
  REVIEW_STATUS_META,
} from "@/lib/domain/constants";
import {
  ARREARS_EXTRA_COLUMNS,
  EXCEL_TEMPLATE_COLUMNS,
} from "@/lib/imports/constants";
import {
  formatPeriodLabel,
  formatRupiah,
  formatWibTimeOnly,
} from "@/lib/format";
import type { QaRowItem, QaScope } from "@/lib/qa/queries";
import { BulkPdfDialog } from "@/components/qa/bulk-pdf-dialog";
import {
  FieldStatusBadge,
  ReviewStatusBadge,
  StatusBadge,
} from "@/components/domain/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

export interface QaFilterOptions {
  officers: Array<{
    id: number;
    name: string;
    username: string;
    coordinatorId: number | null;
    isActive: boolean;
  }>;
  coordinators: Array<{
    id: number;
    name: string;
    username: string;
    isActive: boolean;
  }>;
  kodeBacaList: string[];
  kategoriList: string[];
  periods: string[];
}

interface QaSpreadsheetClientProps {
  currentUserId: number;
  currentUserRole: UserRole;
  filterOptions: QaFilterOptions;
}

interface ColumnDef {
  key: string;
  header: (typeof EXCEL_TEMPLATE_COLUMNS)[number];
  width: number;
  align?: "left" | "right";
  stickyLeft?: number;
  stickyEdge?: boolean;
}

const QA_COLUMNS: ColumnDef[] = [
  { key: "no", header: "NO", width: 58, align: "right" },
  { key: "idpel", header: "IDPEL", width: 126, stickyLeft: 0 },
  { key: "noRbm", header: "NO RBM", width: 112 },
  { key: "gardu", header: "NAMA GARDU", width: 136 },
  { key: "kodeBaca", header: "KODE BACA", width: 100 },
  { key: "hariBaca", header: "HARI BACA", width: 88 },
  { key: "petugas", header: "PETUGAS", width: 160 },
  { key: "kodir", header: "KODIR", width: 185 },
  {
    key: "namaPelanggan",
    header: "NAMA PELANGGAN",
    width: 205,
    stickyLeft: 126,
    stickyEdge: true,
  },
  { key: "alamat", header: "ALAMAT", width: 250 },
  { key: "gol", header: "GOL", width: 80 },
  { key: "trf", header: "TRF", width: 78 },
  { key: "daya", header: "DAYA", width: 88, align: "right" },
  { key: "blAwal", header: "BL Awal", width: 84 },
  { key: "blAkhir", header: "BL Akhir", width: 84 },
  { key: "lbr", header: "LBR", width: 64, align: "right" },
  { key: "rptag", header: "RPTAG", width: 128, align: "right" },
  { key: "rpbk", header: "RPBK", width: 112, align: "right" },
  { key: "total", header: "TOTAL", width: 132, align: "right" },
  { key: "latitude", header: "LATITUDE", width: 116, align: "right" },
  { key: "longitude", header: "LONGITUDE", width: 116, align: "right" },
  { key: "cluster2", header: "CLUSTER 2", width: 130 },
  { key: "cluster3", header: "CLUSTER 3", width: 130 },
  { key: "tglBayar", header: "TGL BAYAR", width: 152 },
  { key: "status", header: "STATUS", width: 225 },
  { key: "kategori", header: "KATEGORI", width: 135 },
  ...ARREARS_EXTRA_COLUMNS.map((col) => ({
    key: `extra:${col}`,
    header: col,
    width: col.length > 16 ? 175 : 132,
  })),
];

const TOTAL_TABLE_WIDTH = QA_COLUMNS.reduce((acc, c) => acc + c.width, 0);
const ROW_HEIGHT = 38;
const BATCH_LIMIT = 150;
const POLL_INTERVAL_MS = 10_000;

const STATUS_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "all", label: "Semua Status" },
  { value: "belum_dikunjungi", label: "Belum Dikunjungi" },
  { value: "paid", label: "Lunas" },
  ...Object.entries(FIELD_STATUS_META).map(([value, meta]) => ({
    value,
    label: meta.label,
  })),
];

const REVIEW_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "all", label: "Semua Pengesahan" },
  ...Object.entries(REVIEW_STATUS_META).map(([value, meta]) => ({
    value,
    label: meta.label,
  })),
];

const STAGE_LABELS: Record<string, string> = {
  all: "Semua Tahap",
  pratul: "Pratul",
  tul: "TUL",
};

export function QaSpreadsheetClient({
  currentUserId,
  currentUserRole,
  filterOptions,
}: QaSpreadsheetClientProps) {
  const isCoordinator = currentUserRole === "koordinator";

  const [searchInput, setSearchInput] = React.useState("");
  const [debouncedQ, setDebouncedQ] = React.useState("");
  const [scope, setScope] = React.useState<QaScope>(
    isCoordinator ? "mine" : "all"
  );
  const [kodeBaca, setKodeBaca] = React.useState("all");
  const [firstInputFrom, setFirstInputFrom] = React.useState("");
  const [firstInputTo, setFirstInputTo] = React.useState("");
  const [coordinatorId, setCoordinatorId] = React.useState("all");
  const [officerId, setOfficerId] = React.useState("all");
  const [stage, setStage] = React.useState("all");
  const [kategori, setKategori] = React.useState("all");
  const [status, setStatus] = React.useState("all");
  const [reviewStatus, setReviewStatus] = React.useState("all");
  const [period, setPeriod] = React.useState("all");

  const [rows, setRows] = React.useState<QaRowItem[]>([]);
  const [totalFiltered, setTotalFiltered] = React.useState(0);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [hasMore, setHasMore] = React.useState(false);
  const [searchMode, setSearchMode] = React.useState<string>("none");
  const [lastFetchedAt, setLastFetchedAt] = React.useState<string | null>(null);
  const [loadingInitial, setLoadingInitial] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [hasFreshBanner, setHasFreshBanner] = React.useState(false);
  const [reloadNonce, setReloadNonce] = React.useState(0);
  const [bulkPdfOpen, setBulkPdfOpen] = React.useState(false);

  // Debounce pencarian 300 ms
  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Query string filter tanpa cursor/limit (juga dipakai untuk ekspor Excel & PDF massal)
  const filterQueryString = React.useMemo(() => {
    const params = new URLSearchParams();
    if (debouncedQ) params.set("q", debouncedQ);
    if (isCoordinator) params.set("scope", scope);
    if (kodeBaca !== "all") params.set("kodeBaca", kodeBaca);
    if (firstInputFrom) params.set("firstInputFrom", firstInputFrom);
    if (firstInputTo) params.set("firstInputTo", firstInputTo);
    if ((!isCoordinator || scope === "all") && coordinatorId !== "all") {
      params.set("coordinatorId", coordinatorId);
    }
    if (officerId !== "all") params.set("officerId", officerId);
    if (stage !== "all") params.set("stage", stage);
    if (kategori !== "all") params.set("kategori", kategori);
    if (status !== "all") params.set("status", status);
    if (reviewStatus !== "all") params.set("reviewStatus", reviewStatus);
    if (period !== "all") params.set("period", period);
    return params.toString();
  }, [
    coordinatorId,
    debouncedQ,
    firstInputFrom,
    firstInputTo,
    isCoordinator,
    kategori,
    kodeBaca,
    officerId,
    period,
    reviewStatus,
    scope,
    stage,
    status,
  ]);

  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const loadingMoreRef = React.useRef(false);
  const filterQueryRef = React.useRef(filterQueryString);
  filterQueryRef.current = filterQueryString;

  // Muat batch pertama saat filter berubah atau user klik Muat Ulang
  React.useEffect(() => {
    const controller = new AbortController();
    loadingMoreRef.current = false;
    setLoadingInitial(true);
    setHasFreshBanner(false);

    async function loadFirstBatch() {
      try {
        const params = new URLSearchParams(filterQueryString);
        params.set("limit", String(BATCH_LIMIT));
        const res = await fetch(`/api/qa?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (!res.ok) {
          setErrorMessage(
            typeof json.error === "string"
              ? json.error
              : "Gagal memuat data Tabel QA."
          );
          setRows([]);
          setTotalFiltered(0);
          setNextCursor(null);
          setHasMore(false);
          return;
        }

        setErrorMessage(null);
        setRows(json.data ?? []);
        setTotalFiltered(Number(json.totalFiltered ?? 0));
        setNextCursor(json.nextCursor ?? null);
        setHasMore(Boolean(json.hasMore));
        setSearchMode(json.meta?.searchMode ?? "none");
        setLastFetchedAt(json.meta?.fetchedAt ?? new Date().toISOString());

        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0;
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error(err);
        setErrorMessage("Tidak dapat terhubung ke server.");
      } finally {
        if (!controller.signal.aborted) {
          setLoadingInitial(false);
        }
      }
    }

    void loadFirstBatch();
    return () => controller.abort();
  }, [filterQueryString, reloadNonce]);

  // Muat batch berikutnya via cursor
  const loadNextBatch = React.useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMoreRef.current || loadingInitial) {
      return;
    }

    loadingMoreRef.current = true;
    setLoadingMore(true);
    const activeFilterSnapshot = filterQueryRef.current;

    try {
      const params = new URLSearchParams(activeFilterSnapshot);
      params.set("cursor", nextCursor);
      params.set("limit", String(BATCH_LIMIT));

      const res = await fetch(`/api/qa?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (filterQueryRef.current !== activeFilterSnapshot) return;

      if (!res.ok) {
        setErrorMessage(
          typeof json.error === "string"
            ? json.error
            : "Gagal memuat baris berikutnya."
        );
        return;
      }

      const incoming: QaRowItem[] = json.data ?? [];
      setRows((prev) => {
        if (incoming.length === 0) return prev;
        const seen = new Set(prev.map((r) => r.arrearsId));
        const deduped = incoming.filter((r) => !seen.has(r.arrearsId));
        return deduped.length > 0 ? [...prev, ...deduped] : prev;
      });
      setTotalFiltered(Number(json.totalFiltered ?? totalFiltered));
      setNextCursor(json.nextCursor ?? null);
      setHasMore(Boolean(json.hasMore));
      setLastFetchedAt(json.meta?.fetchedAt ?? new Date().toISOString());
    } catch (err) {
      console.error(err);
      setErrorMessage("Koneksi terganggu saat memuat baris lanjutan.");
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [hasMore, loadingInitial, nextCursor, totalFiltered]);

  // Polling tenang tiap 10 detik — hanya memunculkan banner halus, tidak mereset scroll
  const latestStateRef = React.useRef({
    totalFiltered: 0,
    firstRowKey: "",
  });
  latestStateRef.current = {
    totalFiltered,
    firstRowKey:
      rows.length > 0
        ? `${rows[0].arrearsId}:${rows[0].status}:${rows[0].tglBayar ?? ""}`
        : "",
  };

  React.useEffect(() => {
    const intervalId = window.setInterval(async () => {
      if (document.hidden || loadingInitial) return;
      try {
        const params = new URLSearchParams(filterQueryRef.current);
        params.set("limit", "20");
        const res = await fetch(`/api/qa?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = await res.json().catch(() => ({}));
        const remoteTotal = Number(json.totalFiltered ?? 0);
        const firstRemote = (json.data as QaRowItem[] | undefined)?.[0];
        const remoteKey = firstRemote
          ? `${firstRemote.arrearsId}:${firstRemote.status}:${firstRemote.tglBayar ?? ""}`
          : "";

        if (
          remoteTotal !== latestStateRef.current.totalFiltered ||
          remoteKey !== latestStateRef.current.firstRowKey
        ) {
          setHasFreshBanner(true);
        }
      } catch {
        // Abaikan error polling background
      }
    }, POLL_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [loadingInitial]);

  // Virtualizer baris
  // eslint-disable-next-line react-hooks/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  const virtualItems = rowVirtualizer.getVirtualItems();

  // Trigger cursor load otomatis saat scroll mendekati bawah
  React.useEffect(() => {
    const lastItem = virtualItems[virtualItems.length - 1];
    if (!lastItem) return;
    if (
      lastItem.index >= rows.length - 20 &&
      hasMore &&
      !loadingMore &&
      !loadingInitial
    ) {
      void loadNextBatch();
    }
  }, [
    hasMore,
    loadNextBatch,
    loadingInitial,
    loadingMore,
    rows.length,
    virtualItems,
  ]);

  const visibleOfficers = React.useMemo(() => {
    if (isCoordinator && scope === "mine") {
      return filterOptions.officers.filter(
        (o) => o.coordinatorId === currentUserId
      );
    }
    if (coordinatorId === "all") return filterOptions.officers;
    const coordNum = Number(coordinatorId);
    return filterOptions.officers.filter((o) => o.coordinatorId === coordNum);
  }, [
    coordinatorId,
    currentUserId,
    filterOptions.officers,
    isCoordinator,
    scope,
  ]);

  const activeFilterCount =
    (debouncedQ ? 1 : 0) +
    (kodeBaca !== "all" ? 1 : 0) +
    (firstInputFrom ? 1 : 0) +
    (firstInputTo ? 1 : 0) +
    (officerId !== "all" ? 1 : 0) +
    (coordinatorId !== "all" ? 1 : 0) +
    (stage !== "all" ? 1 : 0) +
    (kategori !== "all" ? 1 : 0) +
    (status !== "all" ? 1 : 0) +
    (reviewStatus !== "all" ? 1 : 0) +
    (period !== "all" ? 1 : 0);

  function handleResetFilters() {
    setSearchInput("");
    setDebouncedQ("");
    setScope(isCoordinator ? "mine" : "all");
    setKodeBaca("all");
    setFirstInputFrom("");
    setFirstInputTo("");
    setCoordinatorId("all");
    setOfficerId("all");
    setStage("all");
    setKategori("all");
    setStatus("all");
    setReviewStatus("all");
    setPeriod("all");
  }

  const excelExportHref = filterQueryString
    ? `/api/exports/qa?${filterQueryString}`
    : "/api/exports/qa";

  const selectedCoordinatorLabel =
    coordinatorId === "all"
      ? "Semua Koordinator"
      : filterOptions.coordinators.find((c) => String(c.id) === coordinatorId)
          ?.name ?? "Semua Koordinator";

  const selectedOfficerLabel =
    officerId === "all"
      ? "Semua Petugas"
      : filterOptions.officers.find((o) => String(o.id) === officerId)?.name ??
        "Semua Petugas";

  const selectedStatusLabel =
    STATUS_FILTER_OPTIONS.find((s) => s.value === status)?.label ??
    "Semua Status";

  const selectedReviewLabel =
    REVIEW_FILTER_OPTIONS.find((r) => r.value === reviewStatus)?.label ??
    "Semua Pengesahan";

  const filterSummaryItems = React.useMemo(() => {
    const items: Array<{ label: string; value: string }> = [];
    if (isCoordinator) {
      items.push({
        label: "Cakupan",
        value: scope === "mine" ? "Tim Saya" : "Semua Tim",
      });
    }
    if (debouncedQ) items.push({ label: "Pencarian", value: debouncedQ });
    if (kodeBaca !== "all") items.push({ label: "Kode Baca", value: kodeBaca });
    if (period !== "all") items.push({ label: "Periode", value: period });
    if (stage !== "all") {
      items.push({ label: "Tahap", value: STAGE_LABELS[stage] ?? stage });
    }
    if (kategori !== "all") items.push({ label: "Kategori", value: kategori });
    if (status !== "all") {
      items.push({ label: "Status", value: selectedStatusLabel });
    }
    if (reviewStatus !== "all") {
      items.push({ label: "Pengesahan", value: selectedReviewLabel });
    }
    if (coordinatorId !== "all") {
      items.push({ label: "Koordinator", value: selectedCoordinatorLabel });
    }
    if (officerId !== "all") {
      items.push({ label: "Petugas", value: selectedOfficerLabel });
    }
    if (firstInputFrom || firstInputTo) {
      items.push({
        label: "First Input (WIB)",
        value: `${firstInputFrom || "..."} s.d. ${firstInputTo || "..."}`,
      });
    }
    return items;
  }, [
    coordinatorId,
    debouncedQ,
    firstInputFrom,
    firstInputTo,
    isCoordinator,
    kategori,
    kodeBaca,
    officerId,
    period,
    reviewStatus,
    scope,
    selectedCoordinatorLabel,
    selectedOfficerLabel,
    selectedReviewLabel,
    selectedStatusLabel,
    stage,
    status,
  ]);

  function renderCellContent(col: ColumnDef, row: QaRowItem, rowIndex: number) {
    if (col.key.startsWith("extra:")) {
      const extraKey = col.key.slice(6);
      const val = row.extra[extraKey];
      return val ? (
        <span className="truncate text-[#334155]" title={val}>
          {val}
        </span>
      ) : (
        <span className="text-[#94A3B8]">—</span>
      );
    }

    switch (col.key) {
      case "no":
        return (
          <span className="font-mono text-[12px] text-[#64748B] tabular-nums">
            {rowIndex + 1}
          </span>
        );
      case "idpel":
        return (
          <Link
            href={`/pelanggan/${row.customerId}?returnTo=/qa`}
            className="font-mono text-[12.5px] font-medium text-[#1D4ED8] hover:underline tabular-nums"
          >
            {row.idpel}
          </Link>
        );
      case "noRbm":
        return (
          <span className="truncate font-mono text-[12px] text-[#334155]">
            {row.noRbm || "—"}
          </span>
        );
      case "gardu":
        return (
          <span
            className="truncate font-mono text-[12px] text-[#334155]"
            title={row.gardu ?? undefined}
          >
            {row.gardu || "—"}
          </span>
        );
      case "kodeBaca":
        return (
          <span className="font-mono text-[12px] text-[#334155]">
            {row.kodeBaca || "—"}
          </span>
        );
      case "hariBaca":
        return (
          <span className="text-[#334155] tabular-nums">
            {row.hariBaca || "—"}
          </span>
        );
      case "petugas":
        return (
          <span className="truncate font-medium text-[#0F172A]" title={row.petugas}>
            {row.petugas}
          </span>
        );
      case "kodir":
        return (
          <span className="truncate text-[#475569]" title={row.kodir ?? undefined}>
            {row.kodir || "—"}
          </span>
        );
      case "namaPelanggan":
        return (
          <Link
            href={`/pelanggan/${row.customerId}?returnTo=/qa`}
            className="truncate font-medium text-[#0F172A] hover:text-[#1D4ED8]"
            title={row.namaPelanggan}
          >
            {row.namaPelanggan}
          </Link>
        );
      case "alamat":
        return (
          <span className="truncate text-[#475569]" title={row.alamat ?? undefined}>
            {row.alamat || "—"}
          </span>
        );
      case "gol":
        return <span className="text-[#334155]">{row.gol || "—"}</span>;
      case "trf":
        return <span className="text-[#334155]">{row.trf || "—"}</span>;
      case "daya":
        return (
          <span className="text-[#334155] tabular-nums">
            {row.daya !== null ? row.daya.toLocaleString("id-ID") : "—"}
          </span>
        );
      case "blAwal":
        return (
          <span className="font-mono text-[12px] text-[#475569] tabular-nums">
            {row.blAwal}
          </span>
        );
      case "blAkhir":
        return (
          <span className="font-mono text-[12px] font-medium text-[#0F172A] tabular-nums">
            {row.blAkhir}
          </span>
        );
      case "lbr":
        return (
          <span className="font-medium text-[#0F172A] tabular-nums">
            {row.lbr}
          </span>
        );
      case "rptag":
        return (
          <span className="text-[#334155] tabular-nums">
            {formatRupiah(row.rptag)}
          </span>
        );
      case "rpbk":
        return (
          <span className="text-[#475569] tabular-nums">
            {formatRupiah(row.rpbk)}
          </span>
        );
      case "total":
        return (
          <span className="font-semibold text-[#0F172A] tabular-nums">
            {formatRupiah(row.total)}
          </span>
        );
      case "latitude":
        return (
          <span className="font-mono text-[11.5px] text-[#475569] tabular-nums">
            {row.latitude !== null ? row.latitude.toFixed(6) : "—"}
          </span>
        );
      case "longitude":
        return (
          <span className="font-mono text-[11.5px] text-[#475569] tabular-nums">
            {row.longitude !== null ? row.longitude.toFixed(6) : "—"}
          </span>
        );
      case "cluster2":
        return (
          <span className="truncate text-[#475569]" title={row.cluster2 ?? undefined}>
            {row.cluster2 || "—"}
          </span>
        );
      case "cluster3":
        return (
          <span className="truncate text-[#475569]" title={row.cluster3 ?? undefined}>
            {row.cluster3 || "—"}
          </span>
        );
      case "tglBayar":
        return row.tglBayar ? (
          <span className="font-medium text-[#166534] tabular-nums">
            {row.tglBayar}
          </span>
        ) : (
          <span className="text-[#94A3B8]">—</span>
        );
      case "status":
        return (
          <div className="flex items-center gap-1 overflow-hidden">
            {row.paidAt ? <StatusBadge label="Lunas" tone="success" /> : null}
            {row.latestReportStatus ? (
              <>
                <FieldStatusBadge status={row.latestReportStatus} />
                {row.latestReviewStatus ? (
                  <ReviewStatusBadge status={row.latestReviewStatus} />
                ) : null}
              </>
            ) : !row.paidAt ? (
              <StatusBadge label="Belum Dikunjungi" tone="neutral" />
            ) : null}
          </div>
        );
      case "kategori":
        return row.kategori ? (
          <span className="truncate rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[11px] font-medium text-[#475569]">
            {row.kategori}
          </span>
        ) : (
          <span className="text-[#94A3B8]">—</span>
        );
      default:
        return null;
    }
  }

  return (
    <div className="space-y-3">
      {/* Header halaman lebar penuh */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-[21px] font-semibold tracking-tight text-[#0F172A]">
            Tabel QA (37 Kolom Standar PLN)
          </h1>
          <p className="mt-0.5 text-[13px] text-[#475569]">
            Spreadsheet operasional berurutan sesuai format file sumber untuk QA,
            ekspor <span className="font-mono text-[12px]">.xlsx</span>, dan cetak PDF massal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[12px] text-[#475569] tabular-nums">
            <span className="size-1.5 rounded-full bg-[#16A34A]" />
            {lastFetchedAt
              ? `Diperbarui ${formatWibTimeOnly(lastFetchedAt)}`
              : "Memuat..."}
          </span>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setBulkPdfOpen(true)}
            className="h-9 gap-1.5 border-[#CBD5E1] bg-white text-[13px] font-medium text-[#334155]"
          >
            <Printer className="size-4" />
            Cetak PDF Massal
          </Button>

          <a
            href={excelExportHref}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#1E40AF]"
          >
            <FileSpreadsheet className="size-4" />
            Ekspor Excel (.xlsx)
          </a>
        </div>
      </div>

      {/* Banner halus pembaruan tersedia (tanpa reset scroll paksa) */}
      {hasFreshBanner ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2 text-[12.5px] text-[#1E40AF]">
          <span>
            Ada pembaruan data terbaru di server. Posisi scroll Anda tetap dipertahankan.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="h-8 gap-1.5 border-[#BFDBFE] bg-white text-[12px] font-medium text-[#1D4ED8] hover:bg-[#EFF6FF]"
          >
            <RefreshCw className="size-3.5" />
            Muat ulang data terbaru
          </Button>
        </div>
      ) : null}

      {/* Kartu terpadu Filter + Spreadsheet Virtualized */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {/* Bar filter terpadu */}
        <div className="space-y-2.5 border-b border-[#E2E8F0] p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Pencarian 5 angka akhir IDPEL */}
            <div className="relative min-w-[240px] flex-1 max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#64748B]" />
              <Input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari 5 angka akhir IDPEL atau nama..."
                aria-label="Cari 5 angka akhir IDPEL atau nama pelanggan"
                className="h-9 border-[#CBD5E1] bg-white pr-8 pl-9 text-[13px]"
              />
              {searchInput ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    setDebouncedQ("");
                  }}
                  aria-label="Hapus pencarian"
                  title="Hapus pencarian"
                  className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-[#64748B] hover:bg-[#F1F5F9]"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            {searchMode === "last5" && debouncedQ ? (
              <span className="inline-flex items-center rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-1 text-[11px] font-medium text-[#1E40AF]">
                Mode 5 digit akhir IDPEL
              </span>
            ) : null}

            {/* Toggle Scope Koordinator */}
            {isCoordinator ? (
              <div
                role="group"
                aria-label="Cakupan tim QA"
                className="inline-flex h-9 items-center rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-0.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    setScope("mine");
                    setCoordinatorId("all");
                    setOfficerId("all");
                  }}
                  className={`h-full rounded-md px-2.5 text-[12px] font-medium transition-colors ${
                    scope === "mine"
                      ? "bg-white text-[#1D4ED8] shadow-xs"
                      : "text-[#475569] hover:text-[#0F172A]"
                  }`}
                >
                  Tim Saya
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScope("all");
                    setOfficerId("all");
                  }}
                  className={`h-full rounded-md px-2.5 text-[12px] font-medium transition-colors ${
                    scope === "all"
                      ? "bg-white text-[#1D4ED8] shadow-xs"
                      : "text-[#475569] hover:text-[#0F172A]"
                  }`}
                >
                  Semua Tim
                </button>
              </div>
            ) : null}

            {/* Periode */}
            <Select value={period} onValueChange={(v) => setPeriod(v ?? "all")}>
              <SelectTrigger
                aria-label="Filter Periode"
                className="h-9 w-[150px] border-[#CBD5E1] bg-white text-[13px]"
              >
                <SelectValue>
                  {() =>
                    period === "all"
                      ? "Semua Periode"
                      : `${period} (${formatPeriodLabel(period)})`
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Periode</SelectItem>
                {filterOptions.periods.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p} ({formatPeriodLabel(p)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Kode Baca */}
            <Select
              value={kodeBaca}
              onValueChange={(v) => setKodeBaca(v ?? "all")}
            >
              <SelectTrigger
                aria-label="Filter Kode Baca"
                className="h-9 w-[138px] border-[#CBD5E1] bg-white text-[13px]"
              >
                <SelectValue>
                  {() => (kodeBaca === "all" ? "Kode Baca" : kodeBaca)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Kode Baca</SelectItem>
                {filterOptions.kodeBacaList.map((kb) => (
                  <SelectItem key={kb} value={kb}>
                    {kb}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Koordinator */}
            {!isCoordinator || scope === "all" ? (
              <Select
                value={coordinatorId}
                onValueChange={(v) => {
                  setCoordinatorId(v ?? "all");
                  setOfficerId("all");
                }}
              >
                <SelectTrigger
                  aria-label="Filter Koordinator"
                  className="h-9 w-[180px] border-[#CBD5E1] bg-white text-[13px]"
                >
                  <SelectValue>{() => selectedCoordinatorLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua Koordinator</SelectItem>
                  {filterOptions.coordinators.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            {/* Petugas */}
            <Select
              value={officerId}
              onValueChange={(v) => setOfficerId(v ?? "all")}
            >
              <SelectTrigger
                aria-label="Filter Petugas"
                className="h-9 w-[165px] border-[#CBD5E1] bg-white text-[13px]"
              >
                <SelectValue>{() => selectedOfficerLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Petugas</SelectItem>
                {visibleOfficers.map((o) => (
                  <SelectItem key={o.id} value={String(o.id)}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Tahap */}
            <Select value={stage} onValueChange={(v) => setStage(v ?? "all")}>
              <SelectTrigger
                aria-label="Filter Tahap"
                className="h-9 w-[130px] border-[#CBD5E1] bg-white text-[13px]"
              >
                <SelectValue>
                  {() => STAGE_LABELS[stage] ?? "Semua Tahap"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Tahap</SelectItem>
                <SelectItem value="pratul">Pratul</SelectItem>
                <SelectItem value="tul">TUL</SelectItem>
              </SelectContent>
            </Select>

            {/* Kategori */}
            <Select
              value={kategori}
              onValueChange={(v) => setKategori(v ?? "all")}
            >
              <SelectTrigger
                aria-label="Filter Kategori"
                className="h-9 w-[150px] border-[#CBD5E1] bg-white text-[13px]"
              >
                <SelectValue>
                  {() => (kategori === "all" ? "Semua Kategori" : kategori)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Kategori</SelectItem>
                {filterOptions.kategoriList.map((k) => (
                  <SelectItem key={k} value={k}>
                    {k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Status */}
            <Select value={status} onValueChange={(v) => setStatus(v ?? "all")}>
              <SelectTrigger
                aria-label="Filter Status"
                className="h-9 w-[170px] border-[#CBD5E1] bg-white text-[13px]"
              >
                <SelectValue>{() => selectedStatusLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {STATUS_FILTER_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Status Pengesahan */}
            <Select
              value={reviewStatus}
              onValueChange={(v) => setReviewStatus(v ?? "all")}
            >
              <SelectTrigger
                aria-label="Filter Pengesahan"
                className="h-9 w-[160px] border-[#CBD5E1] bg-white text-[13px]"
              >
                <SelectValue>{() => selectedReviewLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {REVIEW_FILTER_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* First Input WIB */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1">
              <span className="text-[12px] font-medium text-[#475569]">
                First Input (WIB):
              </span>
              <Input
                type="date"
                aria-label="First Input mulai WIB"
                value={firstInputFrom}
                onChange={(e) => setFirstInputFrom(e.target.value)}
                className="h-7 w-[134px] border-[#CBD5E1] bg-white px-2 text-[12px]"
              />
              <span className="text-[12px] text-[#64748B]">s.d.</span>
              <Input
                type="date"
                aria-label="First Input sampai WIB"
                value={firstInputTo}
                onChange={(e) => setFirstInputTo(e.target.value)}
                className="h-7 w-[134px] border-[#CBD5E1] bg-white px-2 text-[12px]"
              />
            </div>

            {activeFilterCount > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleResetFilters}
                className="h-9 gap-1.5 text-[13px] text-[#475569] hover:text-[#0F172A]"
              >
                <RotateCcw className="size-3.5" />
                Reset ({activeFilterCount})
              </Button>
            ) : null}
          </div>
        </div>

        {/* Error banner */}
        {errorMessage ? (
          <div className="flex items-center justify-between gap-3 border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-[13px] text-[#991B1B]">
            <div className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0 text-[#DC2626]" />
              <span>{errorMessage}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="h-8 border-[#FECACA] bg-white text-[#991B1B]"
            >
              Coba lagi
            </Button>
          </div>
        ) : null}

        {/* Indikator jumlah baris lengket */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 text-[12px] text-[#475569]">
          <span className="tabular-nums">
            Menampilkan{" "}
            <strong className="font-semibold text-[#0F172A]">
              {rows.length.toLocaleString("id-ID")}
            </strong>{" "}
            dari{" "}
            <strong className="font-semibold text-[#0F172A]">
              {totalFiltered.toLocaleString("id-ID")}
            </strong>{" "}
            baris • 37 kolom (kolom{" "}
            <span className="font-mono text-[11px] font-semibold text-[#0F172A]">
              IDPEL
            </span>{" "}
            &amp;{" "}
            <span className="font-mono text-[11px] font-semibold text-[#0F172A]">
              NAMA PELANGGAN
            </span>{" "}
            dibekukan di kiri)
          </span>

          <div className="flex items-center gap-2">
            {loadingMore ? (
              <span className="inline-flex items-center gap-1.5 text-[#1D4ED8]">
                <Loader2 className="size-3.5 animate-spin" />
                Memuat baris berikutnya...
              </span>
            ) : hasMore ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadNextBatch()}
                className="h-7 border-[#CBD5E1] bg-white px-2.5 text-[11.5px] text-[#334155]"
              >
                Muat lebih banyak
              </Button>
            ) : rows.length > 0 ? (
              <span className="text-[#166534]">Seluruh baris terfilter telah dimuat</span>
            ) : null}
          </div>
        </div>

        {/* Viewport Virtualized Spreadsheet */}
        {loadingInitial ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 10 }).map((_, i) => (
              <Skeleton key={i} className="h-8 w-full rounded" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <Table2 className="size-9 text-[#94A3B8]" strokeWidth={1.5} />
            <p className="mt-3 text-[14px] font-semibold text-[#0F172A]">
              Tidak ada baris data QA yang cocok
            </p>
            <p className="mt-1 max-w-md text-[13px] text-[#64748B]">
              Coba ubah filter atau kata kunci pencarian 5 digit akhir IDPEL.
            </p>
            {activeFilterCount > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResetFilters}
                className="mt-3 h-8 border-[#CBD5E1]"
              >
                Reset filter
              </Button>
            ) : null}
          </div>
        ) : (
          <div
            ref={scrollContainerRef}
            className="h-[calc(100vh-305px)] min-h-[420px] w-full overflow-auto"
          >
            <div style={{ width: `${TOTAL_TABLE_WIDTH}px` }}>
              {/* Header Sticky Top */}
              <div
                role="row"
                className="sticky top-0 z-20 flex h-9 border-b border-[#CBD5E1] bg-[#F8FAFC] text-[11.5px] font-semibold text-[#475569]"
              >
                {QA_COLUMNS.map((col) => {
                  const isSticky = col.stickyLeft !== undefined;
                  return (
                    <div
                      key={col.key}
                      role="columnheader"
                      style={{
                        width: `${col.width}px`,
                        minWidth: `${col.width}px`,
                        left: isSticky ? `${col.stickyLeft}px` : undefined,
                      }}
                      className={`flex shrink-0 items-center border-r border-[#E2E8F0] px-2.5 whitespace-nowrap select-none ${
                        col.align === "right" ? "justify-end" : "justify-start"
                      } ${
                        isSticky
                          ? "sticky z-30 bg-[#F1F5F9] text-[#0F172A]"
                          : "bg-[#F8FAFC]"
                      } ${
                        col.stickyEdge
                          ? "shadow-[2px_0_4px_-2px_rgba(15,23,42,0.16)]"
                          : ""
                      }`}
                    >
                      <span className="truncate">{col.header}</span>
                    </div>
                  );
                })}
              </div>

              {/* Body Virtualized */}
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  position: "relative",
                  width: `${TOTAL_TABLE_WIDTH}px`,
                }}
              >
                {virtualItems.map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  if (!row) return null;
                  const isAlt = virtualRow.index % 2 === 1;
                  const rowBgClass = isAlt ? "bg-[#FAFCFF]" : "bg-white";
                  const stickyBgClass = isAlt ? "bg-[#F8FAFC]" : "bg-white";

                  return (
                    <div
                      key={row.arrearsId}
                      role="row"
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: `${TOTAL_TABLE_WIDTH}px`,
                        height: `${ROW_HEIGHT}px`,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                      className={`group flex border-b border-[#F1F5F9] text-[12.5px] hover:bg-[#EFF6FF]/50 ${rowBgClass}`}
                    >
                      {QA_COLUMNS.map((col) => {
                        const isSticky = col.stickyLeft !== undefined;
                        return (
                          <div
                            key={col.key}
                            role="cell"
                            style={{
                              width: `${col.width}px`,
                              minWidth: `${col.width}px`,
                              left: isSticky ? `${col.stickyLeft}px` : undefined,
                            }}
                            className={`flex shrink-0 items-center overflow-hidden border-r border-[#F1F5F9] px-2.5 whitespace-nowrap ${
                              col.align === "right"
                                ? "justify-end"
                                : "justify-start"
                            } ${
                              isSticky
                                ? `sticky z-10 group-hover:bg-[#EFF6FF] ${stickyBgClass}`
                                : ""
                            } ${
                              col.stickyEdge
                                ? "shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)]"
                                : ""
                            }`}
                          >
                            {renderCellContent(col, row, virtualRow.index)}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Footer bar fallback Muat lebih banyak */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-[12px] text-[#475569]">
          <span className="tabular-nums">
            Menampilkan{" "}
            <strong className="font-semibold text-[#0F172A]">
              {rows.length.toLocaleString("id-ID")}
            </strong>{" "}
            dari{" "}
            <strong className="font-semibold text-[#0F172A]">
              {totalFiltered.toLocaleString("id-ID")}
            </strong>{" "}
            baris
          </span>

          {hasMore ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loadingMore}
              onClick={() => void loadNextBatch()}
              className="h-8 gap-1.5 border-[#CBD5E1] bg-white text-[12px] text-[#334155]"
            >
              {loadingMore ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  Memuat...
                </>
              ) : (
                "Muat lebih banyak"
              )}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Dialog Cetak PDF Massal */}
      <BulkPdfDialog
        open={bulkPdfOpen}
        onOpenChange={setBulkPdfOpen}
        totalFiltered={totalFiltered}
        filterQueryString={filterQueryString}
        filterSummaryItems={filterSummaryItems}
        excelExportHref={excelExportHref}
      />
    </div>
  );
}
