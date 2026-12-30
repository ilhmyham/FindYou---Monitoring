"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  Lock,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  UsersRound,
  X,
} from "lucide-react";
import type { FieldStatus, ReviewStatus, Stage, UserRole } from "@/db/schema";
import { FIELD_STATUS_META } from "@/lib/domain/constants";
import {
  formatPeriodLabel,
  formatRupiah,
  formatWibTimeOnly,
} from "@/lib/format";
import { formatWibCompact } from "@/lib/time";
import {
  FieldStatusBadge,
  StageBadge,
  StatusBadge,
} from "@/components/domain/status-badge";
import { BulkPdfDialog } from "@/components/qa/bulk-pdf-dialog";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface CustomerArrearsRow {
  arrearsId: number;
  customerId: number;
  idpel: string;
  customerName: string;
  address: string | null;
  kodeBaca: string | null;
  tarif: string | null;
  daya: number | null;
  blAwal: string;
  blAkhir: string;
  lbr: number;
  rptag: number;
  rpbk: number;
  total: number;
  kategori: string | null;
  stage: Stage;
  firstInputAt: string | null;
  paidAt: string | null;
  officerId: number;
  officerName: string;
  officerUsername: string;
  coordinatorId: number | null;
  coordinatorName: string | null;
  latestReport: {
    id: string;
    status: FieldStatus;
    reviewStatus: ReviewStatus;
    capturedAt: string;
  } | null;
  isOwnedByTeam: boolean;
  canReassign: boolean;
  coordinateSource: "tagged" | "source" | "none";
}

interface FilterOptions {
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

interface CustomersListClientProps {
  currentUserId: number;
  currentUserRole: UserRole;
}

const POLL_INTERVAL_MS = 10_000;
const PAGE_SIZE_OPTIONS = ["25", "50", "100"];

const FIELD_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "all", label: "Semua Status" },
  { value: "belum_dikunjungi", label: "Belum Dikunjungi" },
  ...Object.entries(FIELD_STATUS_META).map(([value, meta]) => ({
    value,
    label: meta.label,
  })),
];

const SORT_OPTIONS: Array<{
  key: string;
  label: string;
  sortBy: "total" | "idpel";
  sortDir: "asc" | "desc";
}> = [
  {
    key: "total:desc",
    label: "Rupiah Tertinggi",
    sortBy: "total",
    sortDir: "desc",
  },
  {
    key: "total:asc",
    label: "Rupiah Terendah",
    sortBy: "total",
    sortDir: "asc",
  },
  {
    key: "idpel:asc",
    label: "IDPEL A–Z",
    sortBy: "idpel",
    sortDir: "asc",
  },
  {
    key: "idpel:desc",
    label: "IDPEL Z–A",
    sortBy: "idpel",
    sortDir: "desc",
  },
];

const PAID_LABELS: Record<string, string> = {
  all: "Semua Pembayaran",
  unpaid: "Belum Lunas",
  paid: "Lunas",
};

const STAGE_LABELS: Record<string, string> = {
  all: "Semua Tahap",
  pratul: "Pratul",
  tul: "TUL",
};

export function CustomersListClient({
  currentUserId,
  currentUserRole,
}: CustomersListClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Baca seluruh state filter/pencarian/sort/pagination dari URL searchParams
  const qParam = searchParams.get("q") ?? "";
  const kodeBaca = searchParams.get("kodeBaca") ?? "all";
  const firstInputFrom = searchParams.get("firstInputFrom") ?? "";
  const firstInputTo = searchParams.get("firstInputTo") ?? "";
  const officerId = searchParams.get("officerId") ?? "all";
  const coordinatorId = searchParams.get("coordinatorId") ?? "all";
  const stage = searchParams.get("stage") ?? "all";
  const kategori = searchParams.get("kategori") ?? "all";
  const period = searchParams.get("period") ?? "all";
  const status = searchParams.get("status") ?? "all";
  const paid = searchParams.get("paid") ?? "all";
  const sortBy: "total" | "idpel" =
    searchParams.get("sortBy") === "idpel" ? "idpel" : "total";
  const sortDir: "asc" | "desc" =
    searchParams.get("sortDir") === "asc" ||
    searchParams.get("sortDir") === "desc"
      ? (searchParams.get("sortDir") as "asc" | "desc")
      : sortBy === "idpel"
        ? "asc"
        : "desc";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const rawPageSize = Number(searchParams.get("pageSize") ?? "25") || 25;
  const pageSize = [25, 50, 100].includes(rawPageSize) ? rawPageSize : 25;

  const [searchInput, setSearchInput] = React.useState(qParam);
  const [syncedQParam, setSyncedQParam] = React.useState(qParam);
  if (syncedQParam !== qParam) {
    setSyncedQParam(qParam);
    setSearchInput(qParam);
  }
  const [rows, setRows] = React.useState<CustomerArrearsRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [totalPages, setTotalPages] = React.useState(1);
  const [lastUpdatedAt, setLastUpdatedAt] = React.useState<string | null>(null);
  const [searchMode, setSearchMode] = React.useState<string>("none");
  const [loadedQueryKey, setLoadedQueryKey] = React.useState<string>("");
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [bulkPdfOpen, setBulkPdfOpen] = React.useState(false);
  const [filterOptions, setFilterOptions] = React.useState<FilterOptions>({
    officers: [],
    coordinators: [],
    kodeBacaList: [],
    kategoriList: [],
    periods: [],
  });

  const updateUrlParams = React.useCallback(
    (updates: Record<string, string | null>, resetPage = true) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === "" || value === "all") {
          next.delete(key);
        } else {
          next.set(key, value);
        }
      }
      if (resetPage) {
        next.delete("page");
      }
      const queryStr = next.toString();
      router.replace(queryStr ? `${pathname}?${queryStr}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router, searchParams]
  );

  // Debounce input pencarian ke URL (300 ms)
  React.useEffect(() => {
    const trimmedInput = searchInput.trim();
    const trimmedParam = qParam.trim();
    if (trimmedInput === trimmedParam) return;

    const timer = window.setTimeout(() => {
      updateUrlParams({ q: trimmedInput || null }, true);
    }, 300);

    return () => window.clearTimeout(timer);
  }, [qParam, searchInput, updateUrlParams]);

  // Ambil opsi filter aktif sekali saat mount
  React.useEffect(() => {
    const controller = new AbortController();
    async function loadFilters() {
      try {
        const res = await fetch("/api/customers/filters", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = await res.json();
        if (!controller.signal.aborted && json.data) {
          setFilterOptions(json.data);
        }
      } catch {
        // Biarkan opsi kosong sementara jika jaringan gagal; user bisa retry
      }
    }
    void loadFilters();
    return () => controller.abort();
  }, []);

  const apiQueryString = React.useMemo(() => {
    const params = new URLSearchParams();
    if (qParam.trim()) params.set("q", qParam.trim());
    if (kodeBaca !== "all") params.set("kodeBaca", kodeBaca);
    if (firstInputFrom) params.set("firstInputFrom", firstInputFrom);
    if (firstInputTo) params.set("firstInputTo", firstInputTo);
    if (officerId !== "all") params.set("officerId", officerId);
    if (coordinatorId !== "all") params.set("coordinatorId", coordinatorId);
    if (stage !== "all") params.set("stage", stage);
    if (kategori !== "all") params.set("kategori", kategori);
    if (period !== "all") params.set("period", period);
    if (status !== "all") params.set("status", status);
    if (paid !== "all") params.set("paid", paid);
    params.set("sortBy", sortBy);
    params.set("sortDir", sortDir);
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    return params.toString();
  }, [
    coordinatorId,
    firstInputFrom,
    firstInputTo,
    kategori,
    kodeBaca,
    officerId,
    page,
    pageSize,
    paid,
    period,
    qParam,
    sortBy,
    sortDir,
    stage,
    status,
  ]);

  const activeAbortRef = React.useRef<AbortController | null>(null);

  const runFetchCustomers = React.useCallback(
    async (queryStr: string, showRefreshIndicator: boolean) => {
      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;

      if (showRefreshIndicator) {
        setIsRefreshing(true);
      }

      try {
        const res = await fetch(`/api/customers?${queryStr}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (!res.ok) {
          setErrorMessage(
            typeof json.error === "string"
              ? json.error
              : "Gagal memuat data pelanggan."
          );
          setLoadedQueryKey(queryStr);
          return;
        }

        setErrorMessage(null);
        setRows(json.data ?? []);
        setTotal(json.pagination?.total ?? 0);
        setTotalPages(json.pagination?.totalPages ?? 1);
        setLastUpdatedAt(json.meta?.fetchedAt ?? new Date().toISOString());
        setSearchMode(json.meta?.searchMode ?? "none");
        setLoadedQueryKey(queryStr);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error(err);
        setErrorMessage("Tidak dapat terhubung ke server.");
        setLoadedQueryKey(queryStr);
      } finally {
        if (!controller.signal.aborted) {
          setIsRefreshing(false);
        }
      }
    },
    []
  );

  // Muat data saat query berubah
  React.useEffect(() => {
    const controller = new AbortController();
    activeAbortRef.current?.abort();
    activeAbortRef.current = controller;

    async function load() {
      try {
        const res = await fetch(`/api/customers?${apiQueryString}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (!res.ok) {
          setErrorMessage(
            typeof json.error === "string"
              ? json.error
              : "Gagal memuat data pelanggan."
          );
          setLoadedQueryKey(apiQueryString);
          return;
        }

        setErrorMessage(null);
        setRows(json.data ?? []);
        setTotal(json.pagination?.total ?? 0);
        setTotalPages(json.pagination?.totalPages ?? 1);
        setLastUpdatedAt(json.meta?.fetchedAt ?? new Date().toISOString());
        setSearchMode(json.meta?.searchMode ?? "none");
        setLoadedQueryKey(apiQueryString);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error(err);
        setErrorMessage("Tidak dapat terhubung ke server.");
        setLoadedQueryKey(apiQueryString);
      }
    }

    void load();
    return () => {
      controller.abort();
    };
  }, [apiQueryString]);

  // Polling realtime tiap 10 detik, jeda otomatis saat tab disembunyikan (document.hidden)
  React.useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (document.hidden) return;
      void runFetchCustomers(apiQueryString, true);
    }, POLL_INTERVAL_MS);

    function handleVisibilityChange() {
      if (!document.hidden) {
        void runFetchCustomers(apiQueryString, true);
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [apiQueryString, runFetchCustomers]);

  const isInitialLoading = loadedQueryKey !== apiQueryString;

  // Filter daftar petugas dropdown bila Koordinator dipilih
  const visibleOfficers = React.useMemo(() => {
    if (coordinatorId === "all") return filterOptions.officers;
    const targetCoordId =
      coordinatorId === "mine" && currentUserRole === "koordinator"
        ? currentUserId
        : Number(coordinatorId);
    if (!Number.isInteger(targetCoordId) || targetCoordId <= 0) {
      return filterOptions.officers;
    }
    return filterOptions.officers.filter(
      (o) => o.coordinatorId === targetCoordId
    );
  }, [
    coordinatorId,
    currentUserId,
    currentUserRole,
    filterOptions.officers,
  ]);

  const activeFilterCount =
    (qParam.trim() ? 1 : 0) +
    (kodeBaca !== "all" ? 1 : 0) +
    (firstInputFrom ? 1 : 0) +
    (firstInputTo ? 1 : 0) +
    (officerId !== "all" ? 1 : 0) +
    (coordinatorId !== "all" ? 1 : 0) +
    (stage !== "all" ? 1 : 0) +
    (kategori !== "all" ? 1 : 0) +
    (period !== "all" ? 1 : 0) +
    (status !== "all" ? 1 : 0) +
    (paid !== "all" ? 1 : 0);

  function handleResetFilters() {
    setSearchInput("");
    const next = new URLSearchParams();
    if (pageSize !== 25) next.set("pageSize", String(pageSize));
    const queryStr = next.toString();
    router.replace(queryStr ? `${pathname}?${queryStr}` : pathname, {
      scroll: false,
    });
  }

  function handleColumnSort(column: "total" | "idpel") {
    if (sortBy === column) {
      updateUrlParams(
        { sortBy: column, sortDir: sortDir === "asc" ? "desc" : "asc" },
        true
      );
    } else {
      updateUrlParams(
        { sortBy: column, sortDir: column === "idpel" ? "asc" : "desc" },
        true
      );
    }
  }

  const currentSortKey = `${sortBy}:${sortDir}`;
  const currentSortLabel =
    SORT_OPTIONS.find((opt) => opt.key === currentSortKey)?.label ??
    "Rupiah Tertinggi";

  const selectedOfficerLabel =
    officerId === "all"
      ? "Semua Petugas"
      : filterOptions.officers.find((o) => String(o.id) === officerId)?.name ??
        "Semua Petugas";

  const selectedCoordinatorLabel =
    coordinatorId === "all"
      ? "Semua Tim / Koordinator"
      : coordinatorId === "mine"
        ? "Tim Saya"
        : filterOptions.coordinators.find((c) => String(c.id) === coordinatorId)
            ?.name ?? "Semua Tim / Koordinator";

  const selectedStatusLabel =
    FIELD_STATUS_OPTIONS.find((s) => s.value === status)?.label ??
    "Semua Status";

  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);

  // URL lengkap halaman daftar saat ini untuk tombol kembali di /pelanggan/[id]
  const currentListUrl = React.useMemo(() => {
    const qs = searchParams.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  }, [pathname, searchParams]);

  // Query string filter yang diteruskan ke /api/pdf/bulk dan /api/exports/qa
  const bulkFilterQueryString = React.useMemo(() => {
    const params = new URLSearchParams();
    if (qParam.trim()) params.set("q", qParam.trim());
    if (kodeBaca !== "all") params.set("kodeBaca", kodeBaca);
    if (firstInputFrom) params.set("firstInputFrom", firstInputFrom);
    if (firstInputTo) params.set("firstInputTo", firstInputTo);
    if (officerId !== "all") params.set("officerId", officerId);
    if (currentUserRole === "koordinator") {
      if (coordinatorId === "mine") {
        params.set("scope", "mine");
      } else {
        params.set("scope", "all");
        if (coordinatorId !== "all") params.set("coordinatorId", coordinatorId);
      }
    } else if (coordinatorId !== "all") {
      params.set("coordinatorId", coordinatorId);
    }
    if (stage !== "all") params.set("stage", stage);
    if (kategori !== "all") params.set("kategori", kategori);
    if (period !== "all") params.set("period", period);
    if (status !== "all") params.set("status", status);
    if (paid !== "all") params.set("paid", paid);
    return params.toString();
  }, [
    coordinatorId,
    currentUserRole,
    firstInputFrom,
    firstInputTo,
    kategori,
    kodeBaca,
    officerId,
    paid,
    period,
    qParam,
    stage,
    status,
  ]);

  const bulkFilterSummaryItems = React.useMemo(() => {
    const items: Array<{ label: string; value: string }> = [];
    if (qParam.trim()) items.push({ label: "Pencarian", value: qParam.trim() });
    if (kodeBaca !== "all") items.push({ label: "Kode Baca", value: kodeBaca });
    if (coordinatorId !== "all") {
      items.push({ label: "Koordinator", value: selectedCoordinatorLabel });
    }
    if (officerId !== "all") {
      items.push({ label: "Petugas", value: selectedOfficerLabel });
    }
    if (stage !== "all") {
      items.push({ label: "Tahap", value: STAGE_LABELS[stage] ?? stage });
    }
    if (kategori !== "all") items.push({ label: "Kategori", value: kategori });
    if (period !== "all") items.push({ label: "Periode", value: period });
    if (status !== "all") {
      items.push({ label: "Status", value: selectedStatusLabel });
    }
    if (paid !== "all") {
      items.push({ label: "Pembayaran", value: PAID_LABELS[paid] ?? paid });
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
    firstInputFrom,
    firstInputTo,
    kategori,
    kodeBaca,
    officerId,
    paid,
    period,
    qParam,
    selectedCoordinatorLabel,
    selectedOfficerLabel,
    selectedStatusLabel,
    stage,
    status,
  ]);

  return (
    <div className="space-y-4">
      {/* Header halaman + indikator polling 10 detik halus */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[21px] font-semibold tracking-tight text-[#0F172A]">
            Data Pelanggan
          </h1>
          <p className="mt-0.5 text-[13px] text-[#475569]">
            Daftar tunggakan per pelanggan lintas periode. Cari cepat memakai 5
            angka akhir IDPEL atau nama pelanggan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[12px] text-[#475569] tabular-nums"
            title="Pembaruan otomatis setiap 10 detik saat tab aktif"
          >
            <span className="size-1.5 rounded-full bg-[#16A34A]" />
            {lastUpdatedAt
              ? `Diperbarui ${formatWibTimeOnly(lastUpdatedAt)}`
              : "Memuat pembaruan..."}
          </span>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void runFetchCustomers(apiQueryString, true)}
            disabled={isRefreshing}
            aria-label="Muat ulang data pelanggan"
            title="Muat ulang data pelanggan"
            className="h-9 gap-1.5 border-[#CBD5E1] bg-white text-[13px] text-[#334155]"
          >
            <RefreshCw
              className={`size-3.5 ${isRefreshing ? "animate-spin" : ""}`}
            />
            Segarkan
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setBulkPdfOpen(true)}
            className="h-9 gap-1.5 border-[#CBD5E1] bg-white text-[13px] font-medium text-[#1D4ED8] hover:border-[#BFDBFE] hover:bg-[#EFF6FF]"
          >
            <Printer className="size-4" />
            Cetak PDF Massal
          </Button>
        </div>
      </div>

      {/* Kartu terpadu: Pencarian & Filter + Tabel + Pagination */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {/* Bar pencarian & filter */}
        <div className="space-y-3 border-b border-[#E2E8F0] p-4">
          {/* Baris 1: Pencarian utama + Sort + Reset */}
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative flex-1 lg:max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#64748B]" />
              <Input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    updateUrlParams({ q: searchInput.trim() || null }, true);
                  }
                }}
                placeholder="Cari 5 angka akhir IDPEL atau nama..."
                aria-label="Cari 5 angka akhir IDPEL atau nama pelanggan"
                className="h-9 border-[#CBD5E1] bg-white pr-9 pl-9 text-[13px]"
              />
              {searchInput ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    updateUrlParams({ q: null }, true);
                  }}
                  aria-label="Hapus kata kunci pencarian"
                  title="Hapus kata kunci pencarian"
                  className="absolute top-1/2 right-2.5 flex size-6 -translate-y-1/2 items-center justify-center rounded text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {searchMode === "last5" && qParam.trim() ? (
                <span className="inline-flex items-center rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-1 text-[11px] font-medium text-[#1E40AF]">
                  Mode 5 digit akhir IDPEL
                </span>
              ) : null}

              <div className="flex items-center gap-1.5">
                <span className="text-[12px] text-[#64748B]">Urutkan:</span>
                <Select
                  value={currentSortKey}
                  onValueChange={(val) => {
                    const found = SORT_OPTIONS.find((o) => o.key === val);
                    if (found) {
                      updateUrlParams(
                        { sortBy: found.sortBy, sortDir: found.sortDir },
                        true
                      );
                    }
                  }}
                >
                  <SelectTrigger
                    aria-label="Urutkan daftar pelanggan"
                    className="h-9 w-[170px] border-[#CBD5E1] bg-white text-[13px]"
                  >
                    <SelectValue>{() => currentSortLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {SORT_OPTIONS.map((opt) => (
                      <SelectItem key={opt.key} value={opt.key}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
                  Reset filter ({activeFilterCount})
                </Button>
              ) : null}
            </div>
          </div>

          {/* Baris 2: Filter operasional lengkap */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Kode Baca */}
            <Select
              value={kodeBaca}
              onValueChange={(val) =>
                updateUrlParams({ kodeBaca: val ?? "all" }, true)
              }
            >
              <SelectTrigger
                aria-label="Filter Kode Baca"
                className="h-9 w-[142px] border-[#CBD5E1] bg-white text-[13px]"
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

            {/* Tim / Koordinator */}
            <Select
              value={coordinatorId}
              onValueChange={(val) =>
                updateUrlParams(
                  { coordinatorId: val ?? "all", officerId: "all" },
                  true
                )
              }
            >
              <SelectTrigger
                aria-label="Filter Tim atau Koordinator"
                className="h-9 w-[185px] border-[#CBD5E1] bg-white text-[13px]"
              >
                <SelectValue>{() => selectedCoordinatorLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Tim / Koordinator</SelectItem>
                {currentUserRole === "koordinator" ? (
                  <SelectItem value="mine">Tim Saya</SelectItem>
                ) : null}
                {filterOptions.coordinators.map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Petugas */}
            <Select
              value={officerId}
              onValueChange={(val) =>
                updateUrlParams({ officerId: val ?? "all" }, true)
              }
            >
              <SelectTrigger
                aria-label="Filter Petugas"
                className="h-9 w-[170px] border-[#CBD5E1] bg-white text-[13px]"
              >
                <SelectValue>{() => selectedOfficerLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Petugas</SelectItem>
                {visibleOfficers.map((o) => (
                  <SelectItem key={o.id} value={String(o.id)}>
                    {o.name}
                    {!o.isActive ? " (Nonaktif)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Tahap */}
            <Select
              value={stage}
              onValueChange={(val) =>
                updateUrlParams({ stage: val ?? "all" }, true)
              }
            >
              <SelectTrigger
                aria-label="Filter Tahap"
                className="h-9 w-[132px] border-[#CBD5E1] bg-white text-[13px]"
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
              onValueChange={(val) =>
                updateUrlParams({ kategori: val ?? "all" }, true)
              }
            >
              <SelectTrigger
                aria-label="Filter Kategori"
                className="h-9 w-[155px] border-[#CBD5E1] bg-white text-[13px]"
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

            {/* Periode BL Akhir */}
            <Select
              value={period}
              onValueChange={(val) =>
                updateUrlParams({ period: val ?? "all" }, true)
              }
            >
              <SelectTrigger
                aria-label="Filter Periode BL Akhir"
                className="h-9 w-[145px] border-[#CBD5E1] bg-white text-[13px]"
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

            {/* Status Lapangan */}
            <Select
              value={status}
              onValueChange={(val) =>
                updateUrlParams({ status: val ?? "all" }, true)
              }
            >
              <SelectTrigger
                aria-label="Filter Status Lapangan"
                className="h-9 w-[175px] border-[#CBD5E1] bg-white text-[13px]"
              >
                <SelectValue>{() => selectedStatusLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {FIELD_STATUS_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Status Lunas */}
            <Select
              value={paid}
              onValueChange={(val) =>
                updateUrlParams({ paid: val ?? "all" }, true)
              }
            >
              <SelectTrigger
                aria-label="Filter Status Pembayaran"
                className="h-9 w-[160px] border-[#CBD5E1] bg-white text-[13px]"
              >
                <SelectValue>
                  {() => PAID_LABELS[paid] ?? "Semua Pembayaran"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Pembayaran</SelectItem>
                <SelectItem value="unpaid">Belum Lunas</SelectItem>
                <SelectItem value="paid">Lunas</SelectItem>
              </SelectContent>
            </Select>

            {/* Rentang tanggal First Input (WIB) */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1">
              <span className="text-[12px] font-medium text-[#475569]">
                First Input (WIB):
              </span>
              <Input
                type="date"
                aria-label="First Input mulai tanggal WIB"
                value={firstInputFrom}
                onChange={(e) =>
                  updateUrlParams(
                    { firstInputFrom: e.target.value || null },
                    true
                  )
                }
                className="h-7 w-[138px] border-[#CBD5E1] bg-white px-2 text-[12px]"
              />
              <span className="text-[12px] text-[#64748B]">s.d.</span>
              <Input
                type="date"
                aria-label="First Input sampai tanggal WIB"
                value={firstInputTo}
                onChange={(e) =>
                  updateUrlParams(
                    { firstInputTo: e.target.value || null },
                    true
                  )
                }
                className="h-7 w-[138px] border-[#CBD5E1] bg-white px-2 text-[12px]"
              />
            </div>
          </div>
        </div>

        {/* Error state */}
        {errorMessage ? (
          <div className="flex items-center justify-between gap-3 border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#991B1B]">
            <div className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0 text-[#DC2626]" />
              <span>{errorMessage}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void runFetchCustomers(apiQueryString, true)}
              className="h-8 border-[#FECACA] bg-white text-[#991B1B]"
            >
              Coba lagi
            </Button>
          </div>
        ) : null}

        {/* Tabel Data Pelanggan Compact */}
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F8FAFC]">
                <TableHead className="sticky top-0 h-9 px-3.5 text-[12px] font-semibold text-[#475569]">
                  <button
                    type="button"
                    onClick={() => handleColumnSort("idpel")}
                    className="inline-flex items-center gap-1 text-left font-semibold text-[#475569] hover:text-[#0F172A]"
                  >
                    IDPEL
                    {sortBy === "idpel" ? (
                      sortDir === "asc" ? (
                        <ArrowUp className="size-3.5 text-[#1D4ED8]" />
                      ) : (
                        <ArrowDown className="size-3.5 text-[#1D4ED8]" />
                      )
                    ) : (
                      <ArrowUpDown className="size-3.5 text-[#94A3B8]" />
                    )}
                  </button>
                </TableHead>
                <TableHead className="sticky top-0 h-9 px-3.5 text-[12px] font-semibold text-[#475569]">
                  Pelanggan &amp; Kode Baca
                </TableHead>
                <TableHead className="sticky top-0 h-9 px-3.5 text-[12px] font-semibold text-[#475569]">
                  Periode
                </TableHead>
                <TableHead className="sticky top-0 h-9 px-3.5 text-right text-[12px] font-semibold text-[#475569]">
                  LBR
                </TableHead>
                <TableHead className="sticky top-0 h-9 px-3.5 text-right text-[12px] font-semibold text-[#475569]">
                  <button
                    type="button"
                    onClick={() => handleColumnSort("total")}
                    className="ml-auto inline-flex items-center gap-1 font-semibold text-[#475569] hover:text-[#0F172A]"
                  >
                    Total Tunggakan
                    {sortBy === "total" ? (
                      sortDir === "asc" ? (
                        <ArrowUp className="size-3.5 text-[#1D4ED8]" />
                      ) : (
                        <ArrowDown className="size-3.5 text-[#1D4ED8]" />
                      )
                    ) : (
                      <ArrowUpDown className="size-3.5 text-[#94A3B8]" />
                    )}
                  </button>
                </TableHead>
                <TableHead className="sticky top-0 h-9 px-3.5 text-[12px] font-semibold text-[#475569]">
                  Tahap &amp; Kategori
                </TableHead>
                <TableHead className="sticky top-0 h-9 px-3.5 text-[12px] font-semibold text-[#475569]">
                  Petugas &amp; Tim
                </TableHead>
                <TableHead className="sticky top-0 h-9 px-3.5 text-[12px] font-semibold text-[#475569]">
                  First Input (WIB)
                </TableHead>
                <TableHead className="sticky top-0 h-9 px-3.5 text-[12px] font-semibold text-[#475569]">
                  Status
                </TableHead>
                <TableHead className="sticky top-0 h-9 px-3.5 text-right text-[12px] font-semibold text-[#475569]">
                  Aksi
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isInitialLoading ? (
                Array.from({ length: 8 }).map((_, idx) => (
                  <TableRow
                    key={idx}
                    className="h-10 border-b border-[#F1F5F9]"
                  >
                    <TableCell className="px-3.5">
                      <Skeleton className="h-4 w-28" />
                    </TableCell>
                    <TableCell className="px-3.5">
                      <Skeleton className="h-4 w-44" />
                    </TableCell>
                    <TableCell className="px-3.5">
                      <Skeleton className="h-4 w-24" />
                    </TableCell>
                    <TableCell className="px-3.5">
                      <Skeleton className="ml-auto h-4 w-8" />
                    </TableCell>
                    <TableCell className="px-3.5">
                      <Skeleton className="ml-auto h-4 w-24" />
                    </TableCell>
                    <TableCell className="px-3.5">
                      <Skeleton className="h-5 w-20" />
                    </TableCell>
                    <TableCell className="px-3.5">
                      <Skeleton className="h-4 w-32" />
                    </TableCell>
                    <TableCell className="px-3.5">
                      <Skeleton className="h-4 w-28" />
                    </TableCell>
                    <TableCell className="px-3.5">
                      <Skeleton className="h-5 w-24" />
                    </TableCell>
                    <TableCell className="px-3.5 text-right">
                      <Skeleton className="ml-auto h-7 w-16" />
                    </TableCell>
                  </TableRow>
                ))
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="py-12 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center">
                      <UsersRound
                        className="size-8 text-[#94A3B8]"
                        strokeWidth={1.5}
                      />
                      <p className="mt-2.5 text-[14px] font-semibold text-[#0F172A]">
                        Tidak ada data pelanggan yang cocok
                      </p>
                      <p className="mt-1 text-[13px] text-[#64748B]">
                        Coba ubah kata kunci pencarian (5 angka terakhir IDPEL
                        atau nama) atau atur ulang filter aktif.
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
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const detailHref = `/pelanggan/${row.customerId}?returnTo=${encodeURIComponent(currentListUrl)}`;
                  const isReadOnlyForCoordinator =
                    currentUserRole === "koordinator" && !row.isOwnedByTeam;

                  return (
                    <TableRow
                      key={row.arrearsId}
                      className="h-10 border-b border-[#F1F5F9] text-[13px] text-[#0F172A] hover:bg-[#F8FAFC]/80"
                    >
                      <TableCell className="px-3.5 whitespace-nowrap">
                        <Link
                          href={detailHref}
                          className="font-mono text-[13px] font-medium text-[#1D4ED8] hover:underline tabular-nums"
                        >
                          {row.idpel.slice(0, 7)}
                          <span className="font-semibold text-[#0F172A]">
                            {row.idpel.slice(7)}
                          </span>
                        </Link>
                      </TableCell>

                      <TableCell className="max-w-[230px] px-3.5">
                        <div className="truncate font-medium text-[#0F172A]">
                          <Link href={detailHref} className="hover:text-[#1D4ED8]">
                            {row.customerName}
                          </Link>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-[#64748B]">
                          {row.kodeBaca ? (
                            <span className="font-mono text-[#475569]">
                              {row.kodeBaca}
                            </span>
                          ) : null}
                          {row.kodeBaca && row.address ? <span>•</span> : null}
                          {row.address ? (
                            <span className="truncate" title={row.address}>
                              {row.address}
                            </span>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell className="px-3.5 whitespace-nowrap text-[12px] text-[#475569] tabular-nums">
                        <span className="font-mono">{row.blAwal}</span>–
                        <span className="font-mono font-medium text-[#0F172A]">
                          {row.blAkhir}
                        </span>
                      </TableCell>

                      <TableCell className="px-3.5 text-right whitespace-nowrap font-medium text-[#334155] tabular-nums">
                        {row.lbr}
                      </TableCell>

                      <TableCell className="px-3.5 text-right whitespace-nowrap">
                        <div className="font-semibold text-[#0F172A] tabular-nums">
                          {formatRupiah(row.total)}
                        </div>
                        <div className="text-[11px] text-[#64748B] tabular-nums">
                          Tag {formatRupiah(row.rptag)}
                        </div>
                      </TableCell>

                      <TableCell className="px-3.5 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1">
                          <StageBadge stage={row.stage} />
                          {row.kategori ? (
                            <span className="inline-flex rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[11px] font-medium text-[#475569]">
                              {row.kategori}
                            </span>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell className="max-w-[190px] px-3.5">
                        <div className="truncate font-medium text-[#0F172A]">
                          {row.officerName}
                        </div>
                        <div className="flex items-center gap-1 text-[11px] text-[#64748B]">
                          <span className="truncate">
                            {row.coordinatorName ?? "Tanpa koordinator"}
                          </span>
                          {isReadOnlyForCoordinator ? (
                            <span
                              className="inline-flex shrink-0 items-center gap-0.5 rounded border border-[#CBD5E1] bg-[#F1F5F9] px-1 py-0 text-[10px] font-medium text-[#475569]"
                              title="Di luar tim Anda (hanya baca)"
                            >
                              <Lock className="size-2.5" />
                              Baca
                            </span>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell className="px-3.5 whitespace-nowrap text-[12px] text-[#475569] tabular-nums">
                        {formatWibCompact(row.firstInputAt)}
                      </TableCell>

                      <TableCell className="px-3.5 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1">
                          {row.latestReport ? (
                            <FieldStatusBadge status={row.latestReport.status} />
                          ) : (
                            <StatusBadge
                              label="Belum Dikunjungi"
                              tone="neutral"
                            />
                          )}
                          {row.paidAt ? (
                            <StatusBadge label="Lunas" tone="success" />
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell className="px-3.5 text-right whitespace-nowrap">
                        <Link
                          href={detailHref}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[12px] font-medium text-[#334155] transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                        >
                          <Eye className="size-3.5" />
                          Detail
                        </Link>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Bar Pagination konsisten */}
        <div className="flex flex-col gap-3 border-t border-[#E2E8F0] px-4 py-3 text-[12px] text-[#475569] sm:flex-row sm:items-center sm:justify-between">
          <p className="tabular-nums">
            Menampilkan{" "}
            <span className="font-medium text-[#0F172A]">
              {rangeStart.toLocaleString("id-ID")}–
              {rangeEnd.toLocaleString("id-ID")}
            </span>{" "}
            dari{" "}
            <span className="font-medium text-[#0F172A]">
              {total.toLocaleString("id-ID")}
            </span>{" "}
            data
          </p>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span>Baris:</span>
              <Select
                value={String(pageSize)}
                onValueChange={(val) => {
                  const nextSize = Number(val ?? "25");
                  updateUrlParams(
                    { pageSize: nextSize === 25 ? null : String(nextSize) },
                    true
                  );
                }}
              >
                <SelectTrigger
                  aria-label="Jumlah baris per halaman"
                  size="sm"
                  className="h-8 w-[72px] border-[#CBD5E1] bg-white text-[12px]"
                >
                  <SelectValue>{() => String(pageSize)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((size) => (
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
                disabled={page <= 1}
                onClick={() =>
                  updateUrlParams(
                    { page: page - 1 <= 1 ? null : String(page - 1) },
                    false
                  )
                }
                aria-label="Halaman sebelumnya"
                title="Halaman sebelumnya"
                className="size-8 border-[#CBD5E1]"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="px-2 font-medium text-[#0F172A] tabular-nums">
                {page} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                disabled={page >= totalPages}
                onClick={() =>
                  updateUrlParams(
                    { page: String(Math.min(totalPages, page + 1)) },
                    false
                  )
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

      {/* Dialog Cetak PDF Massal Terfilter (FR-27) */}
      <BulkPdfDialog
        open={bulkPdfOpen}
        onOpenChange={setBulkPdfOpen}
        totalFiltered={total}
        filterQueryString={bulkFilterQueryString}
        filterSummaryItems={bulkFilterSummaryItems}
        excelExportHref={
          bulkFilterQueryString
            ? `/api/exports/qa?${bulkFilterQueryString}`
            : "/api/exports/qa"
        }
      />
    </div>
  );
}
