"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Eye,
  FilePenLine,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type { UserRole } from "@/db/schema";
import type {
  ApprovalPendingSummary,
  EditRequestApprovalItem,
  ReportApprovalItem,
} from "@/lib/approvals/queries";
import { formatWibTimeOnly } from "@/lib/format";
import { formatWibCompact } from "@/lib/time";
import {
  FieldStatusBadge,
  RequestStatusBadge,
  ReviewStatusBadge,
  StageBadge,
  StatusBadge,
} from "@/components/domain/status-badge";
import { ReportReviewSheet } from "@/components/approvals/report-review-sheet";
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
}

interface ApprovalsClientProps {
  currentUserId: number;
  currentUserRole: UserRole;
}

const POLL_INTERVAL_MS = 10_000;
const PAGE_SIZE_OPTIONS = ["25", "50", "100"];

const REPORT_STATUS_PILLS = [
  { value: "menunggu", label: "Menunggu" },
  { value: "disahkan", label: "Disahkan" },
  { value: "ditolak", label: "Ditolak" },
  { value: "semua", label: "Semua" },
] as const;

const EDIT_STATUS_PILLS = [
  { value: "menunggu", label: "Menunggu Izin" },
  { value: "disetujui", label: "Disetujui" },
  { value: "ditolak", label: "Ditolak" },
  { value: "terpakai", label: "Terpakai" },
  { value: "semua", label: "Semua" },
] as const;

const STAGE_LABELS: Record<string, string> = {
  all: "Semua Tahap",
  pratul: "Pratul",
  tul: "TUL",
};

export function ApprovalsClient({
  currentUserId,
  currentUserRole,
}: ApprovalsClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const isCoordinator = currentUserRole === "koordinator";
  const activeTab: "laporan" | "edit" =
    searchParams.get("tab") === "edit" ? "edit" : "laporan";

  // Parameter URL
  const reviewStatus = searchParams.get("reviewStatus") ?? "menunggu";
  const editStatus = searchParams.get("status") ?? "menunggu";
  const scope: "mine" | "all" = isCoordinator
    ? searchParams.get("scope") === "all"
      ? "all"
      : "mine"
    : "all";
  const officerId = searchParams.get("officerId") ?? "all";
  const coordinatorId = searchParams.get("coordinatorId") ?? "all";
  const stage = searchParams.get("stage") ?? "all";
  const anomalyOnly =
    searchParams.get("anomalyOnly") === "true" ||
    searchParams.get("anomalyOnly") === "1";
  const qParam = searchParams.get("q") ?? "";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const rawPageSize = Number(searchParams.get("pageSize") ?? "25") || 25;
  const pageSize = [25, 50, 100].includes(rawPageSize) ? rawPageSize : 25;

  const [searchInput, setSearchInput] = React.useState(qParam);
  const [syncedQParam, setSyncedQParam] = React.useState(qParam);
  if (syncedQParam !== qParam) {
    setSyncedQParam(qParam);
    setSearchInput(qParam);
  }

  // State data Laporan
  const [reports, setReports] = React.useState<ReportApprovalItem[]>([]);
  const [reportsTotal, setReportsTotal] = React.useState(0);
  const [reportsTotalPages, setReportsTotalPages] = React.useState(1);

  // State data Permintaan Edit
  const [editRequests, setEditRequests] = React.useState<
    EditRequestApprovalItem[]
  >([]);
  const [editsTotal, setEditsTotal] = React.useState(0);
  const [editsTotalPages, setEditsTotalPages] = React.useState(1);

  // Summary counter tab
  const [summary, setSummary] = React.useState<ApprovalPendingSummary>({
    menunggu: 0,
    editRequestsMenunggu: 0,
    allMenunggu: 0,
    allEditRequestsMenunggu: 0,
  });

  const [filterOptions, setFilterOptions] = React.useState<FilterOptions>({
    officers: [],
    coordinators: [],
  });

  const [loadedKey, setLoadedKey] = React.useState("");
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = React.useState<string | null>(null);
  const [searchMode, setSearchMode] = React.useState<string>("none");

  // Panel Review Laporan
  const [selectedReport, setSelectedReport] =
    React.useState<ReportApprovalItem | null>(null);
  const [reviewSheetOpen, setReviewSheetOpen] = React.useState(false);

  // Dialog Konfirmasi Keputusan Izin Edit
  const [decideTarget, setDecideTarget] = React.useState<{
    item: EditRequestApprovalItem;
    decision: "disetujui" | "ditolak";
  } | null>(null);
  const [decideNote, setDecideNote] = React.useState("");
  const [decideSubmitting, setDecideSubmitting] = React.useState(false);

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

  // Debounce input pencarian 300ms
  React.useEffect(() => {
    const trimmedInput = searchInput.trim();
    const trimmedParam = qParam.trim();
    if (trimmedInput === trimmedParam) return;

    const timer = window.setTimeout(() => {
      updateUrlParams({ q: trimmedInput || null }, true);
    }, 300);

    return () => window.clearTimeout(timer);
  }, [searchInput, qParam, updateUrlParams]);

  // Muat opsi filter petugas & koordinator sekali saat mount
  React.useEffect(() => {
    let active = true;
    async function loadFilterOptions() {
      try {
        const res = await fetch("/api/customers/filters", { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (active && json.data) {
          setFilterOptions({
            officers: json.data.officers ?? [],
            coordinators: json.data.coordinators ?? [],
          });
        }
      } catch {
        // Opsi filter opsional — tidak menghalangi daftar utama
      }
    }
    void loadFilterOptions();
    return () => {
      active = false;
    };
  }, []);

  const queryKey = React.useMemo(() => {
    const params = new URLSearchParams();
    if (activeTab === "laporan") {
      params.set("reviewStatus", reviewStatus);
      if (isCoordinator) params.set("scope", scope);
      if (officerId !== "all") params.set("officerId", officerId);
      if (!isCoordinator && coordinatorId !== "all") {
        params.set("coordinatorId", coordinatorId);
      }
      if (stage !== "all") params.set("stage", stage);
      if (anomalyOnly) params.set("anomalyOnly", "true");
    } else {
      params.set("status", editStatus);
      if (isCoordinator) params.set("scope", scope);
      if (officerId !== "all") params.set("officerId", officerId);
      if (!isCoordinator && coordinatorId !== "all") {
        params.set("coordinatorId", coordinatorId);
      }
    }
    if (qParam.trim()) params.set("q", qParam.trim());
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    return `${activeTab}:${params.toString()}`;
  }, [
    activeTab,
    reviewStatus,
    editStatus,
    isCoordinator,
    scope,
    officerId,
    coordinatorId,
    stage,
    anomalyOnly,
    qParam,
    page,
    pageSize,
  ]);

  const activeAbortRef = React.useRef<AbortController | null>(null);

  const applyResponse = React.useCallback(
    (
      tabPart: string,
      key: string,
      json: {
        data?: unknown[];
        pagination?: { total?: number; totalPages?: number };
        summary?: ApprovalPendingSummary;
        meta?: { fetchedAt?: string; searchMode?: string };
      }
    ) => {
      if (tabPart === "laporan") {
        const items = (json.data ?? []) as ReportApprovalItem[];
        setReports(items);
        setReportsTotal(Number(json.pagination?.total ?? 0));
        setReportsTotalPages(Number(json.pagination?.totalPages ?? 1));
        setSelectedReport((prev) => {
          if (!prev) return null;
          const match = items.find((item) => item.id === prev.id);
          return match ?? prev;
        });
      } else {
        setEditRequests((json.data ?? []) as EditRequestApprovalItem[]);
        setEditsTotal(Number(json.pagination?.total ?? 0));
        setEditsTotalPages(Number(json.pagination?.totalPages ?? 1));
      }

      if (json.summary) {
        setSummary(json.summary);
      }
      setLastUpdatedAt(
        typeof json.meta?.fetchedAt === "string"
          ? json.meta.fetchedAt
          : new Date().toISOString()
      );
      setSearchMode(
        typeof json.meta?.searchMode === "string"
          ? json.meta.searchMode
          : "none"
      );
      setErrorMessage(null);
      setLoadedKey(key);
    },
    []
  );

  const fetchCurrentTab = React.useCallback(
    async (silent = false) => {
      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;

      try {
        const splitIdx = queryKey.indexOf(":");
        const tabPart = queryKey.slice(0, splitIdx);
        const qs = queryKey.slice(splitIdx + 1);
        const endpoint =
          tabPart === "laporan"
            ? `/api/reports?${qs}`
            : `/api/edit-requests?${qs}`;

        const res = await fetch(endpoint, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (!res.ok) {
          throw new Error(
            typeof json.error === "string"
              ? json.error
              : "Gagal memuat data pengesahan."
          );
        }

        applyResponse(tabPart, queryKey, json);
      } catch (err) {
        if (controller.signal.aborted) return;
        if (!silent) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "Terjadi kesalahan saat memuat data."
          );
          setLoadedKey(queryKey);
        }
      }
    },
    [applyResponse, queryKey]
  );

  const handleManualRefresh = React.useCallback(async () => {
    setIsRefreshing(true);
    try {
      await fetchCurrentTab(false);
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchCurrentTab]);

  // Fetch awal & saat filter/tab berubah dengan AbortController
  React.useEffect(() => {
    const controller = new AbortController();
    activeAbortRef.current?.abort();
    activeAbortRef.current = controller;

    async function load() {
      try {
        const splitIdx = queryKey.indexOf(":");
        const tabPart = queryKey.slice(0, splitIdx);
        const qs = queryKey.slice(splitIdx + 1);
        const endpoint =
          tabPart === "laporan"
            ? `/api/reports?${qs}`
            : `/api/edit-requests?${qs}`;

        const res = await fetch(endpoint, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (!res.ok) {
          setErrorMessage(
            typeof json.error === "string"
              ? json.error
              : "Gagal memuat data pengesahan."
          );
          setLoadedKey(queryKey);
          return;
        }

        applyResponse(tabPart, queryKey, json);
      } catch {
        if (controller.signal.aborted) return;
        setErrorMessage("Tidak dapat terhubung ke server.");
        setLoadedKey(queryKey);
      }
    }

    void load();
    return () => controller.abort();
  }, [applyResponse, queryKey]);

  // Polling 10 detik, jeda saat tab browser tersembunyi
  React.useEffect(() => {
    let intervalId: number | null = null;

    const startPolling = () => {
      if (intervalId !== null) return;
      intervalId = window.setInterval(() => {
        if (document.visibilityState === "visible") {
          void fetchCurrentTab(true);
        }
      }, POLL_INTERVAL_MS);
    };

    const stopPolling = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void fetchCurrentTab(true);
        startPolling();
      } else {
        stopPolling();
      }
    };

    if (document.visibilityState === "visible") {
      startPolling();
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [fetchCurrentTab]);

  const isLoadingInitial = loadedKey !== queryKey && !errorMessage;

  const visibleOfficers = React.useMemo(() => {
    if (isCoordinator && scope === "mine") {
      return filterOptions.officers.filter(
        (o) => o.coordinatorId === currentUserId
      );
    }
    if (!isCoordinator && coordinatorId !== "all") {
      const cid = Number(coordinatorId);
      return filterOptions.officers.filter((o) => o.coordinatorId === cid);
    }
    return filterOptions.officers;
  }, [
    filterOptions.officers,
    isCoordinator,
    scope,
    currentUserId,
    coordinatorId,
  ]);

  const activeFilterCount = React.useMemo(() => {
    let count = 0;
    if (qParam.trim()) count++;
    if (officerId !== "all") count++;
    if (!isCoordinator && coordinatorId !== "all") count++;
    if (activeTab === "laporan") {
      if (stage !== "all") count++;
      if (anomalyOnly) count++;
    }
    return count;
  }, [
    qParam,
    officerId,
    isCoordinator,
    coordinatorId,
    activeTab,
    stage,
    anomalyOnly,
  ]);

  function handleResetFilters() {
    setSearchInput("");
    updateUrlParams(
      {
        q: null,
        officerId: null,
        coordinatorId: null,
        stage: null,
        anomalyOnly: null,
      },
      true
    );
  }

  function handleSwitchTab(nextTab: "laporan" | "edit") {
    if (nextTab === activeTab) return;
    const next = new URLSearchParams();
    next.set("tab", nextTab);
    if (isCoordinator && scope === "all") {
      next.set("scope", "all");
    }
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  async function handleConfirmEditDecision() {
    if (!decideTarget) return;
    setDecideSubmitting(true);
    try {
      const res = await fetch(
        `/api/edit-requests/${decideTarget.item.id}/decide`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision: decideTarget.decision,
            note: decideNote.trim() || null,
          }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          typeof json.error === "string"
            ? json.error
            : "Gagal menyimpan keputusan izin edit."
        );
        return;
      }

      toast.success(
        typeof json.message === "string"
          ? json.message
          : decideTarget.decision === "disetujui"
            ? "Izin edit tambahan disetujui."
            : "Izin edit tambahan ditolak."
      );
      setDecideTarget(null);
      setDecideNote("");
      await fetchCurrentTab(false);
    } catch {
      toast.error("Koneksi terganggu saat mengirim keputusan izin edit.");
    } finally {
      setDecideSubmitting(false);
    }
  }

  const total = activeTab === "laporan" ? reportsTotal : editsTotal;
  const totalPages =
    activeTab === "laporan" ? reportsTotalPages : editsTotalPages;
  const startRow = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(total, page * pageSize);

  const selectedOfficerLabel = React.useMemo(() => {
    if (officerId === "all") return "Semua Petugas";
    const found = filterOptions.officers.find(
      (o) => String(o.id) === officerId
    );
    return found ? found.name : "Semua Petugas";
  }, [officerId, filterOptions.officers]);

  const selectedCoordinatorLabel = React.useMemo(() => {
    if (coordinatorId === "all") return "Semua Koordinator";
    const found = filterOptions.coordinators.find(
      (c) => String(c.id) === coordinatorId
    );
    return found ? found.name : "Semua Koordinator";
  }, [coordinatorId, filterOptions.coordinators]);

  return (
    <div className="space-y-4">
      {/* Header Halaman + Indikator Polling 10 Detik */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[21px] font-semibold tracking-tight text-[#0F172A]">
            Pengesahan
          </h1>
          <p className="mt-0.5 text-[13px] text-[#475569]">
            Tinjau bukti lapangan petugas serta putuskan permintaan izin edit
            tambahan (&gt; 2x/hari WIB).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 text-[12px] text-[#475569]">
            <span className="tabular-nums">
              {lastUpdatedAt
                ? `Diperbarui ${formatWibTimeOnly(lastUpdatedAt)}`
                : "Memuat pembaruan..."}
            </span>
            <button
              type="button"
              onClick={() => void handleManualRefresh()}
              disabled={isRefreshing}
              aria-label="Muat ulang data pengesahan"
              title="Muat ulang data pengesahan"
              className="inline-flex size-6 items-center justify-center rounded-md text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] disabled:opacity-50"
            >
              <RefreshCw
                className={`size-3.5 ${isRefreshing ? "animate-spin text-[#1D4ED8]" : ""}`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Segmented Tabs Utama + Toggle Tim Koordinator */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Kategori pengesahan"
          className="inline-flex w-fit items-center rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "laporan"}
            onClick={() => handleSwitchTab("laporan")}
            className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[13px] font-medium transition-colors ${
              activeTab === "laporan"
                ? "bg-[#EFF6FF] text-[#1D4ED8]"
                : "text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
            }`}
          >
            <ClipboardCheck className="size-4" strokeWidth={1.75} />
            <span>Laporan Lapangan</span>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                summary.menunggu > 0
                  ? "border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
                  : "bg-[#F1F5F9] text-[#64748B]"
              }`}
            >
              {summary.menunggu}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "edit"}
            onClick={() => handleSwitchTab("edit")}
            className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[13px] font-medium transition-colors ${
              activeTab === "edit"
                ? "bg-[#EFF6FF] text-[#1D4ED8]"
                : "text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
            }`}
          >
            <FilePenLine className="size-4" strokeWidth={1.75} />
            <span>Permintaan Edit (&gt; 2x)</span>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                summary.editRequestsMenunggu > 0
                  ? "border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
                  : "bg-[#F1F5F9] text-[#64748B]"
              }`}
            >
              {summary.editRequestsMenunggu}
            </span>
          </button>
        </div>

        {/* Toggle Lingkup Tim Khusus Koordinator */}
        {isCoordinator ? (
          <div className="inline-flex w-fit items-center rounded-xl border border-[#E2E8F0] bg-white p-1">
            <button
              type="button"
              onClick={() =>
                updateUrlParams({ scope: null, officerId: null }, true)
              }
              className={`inline-flex h-8 items-center rounded-lg px-3 text-[12px] font-medium transition-colors ${
                scope === "mine"
                  ? "bg-[#0F172A] text-white"
                  : "text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
              }`}
            >
              Tim Saya
            </button>
            <button
              type="button"
              onClick={() =>
                updateUrlParams({ scope: "all", officerId: null }, true)
              }
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium transition-colors ${
                scope === "all"
                  ? "bg-[#0F172A] text-white"
                  : "text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
              }`}
            >
              <Eye className="size-3.5" />
              Semua Tim (Lihat Saja)
            </button>
          </div>
        ) : null}
      </div>

      {/* Info Banner saat Koordinator melihat semua tim */}
      {isCoordinator && scope === "all" ? (
        <div className="flex items-center gap-2 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2.5 text-[12px] text-[#1E40AF]">
          <Lock className="size-4 shrink-0" />
          <span>
            Anda sedang melihat data seluruh koordinator. Item di luar tim Anda
            hanya dapat dilihat (read-only) dan tombol pengesahan/persetujuan
            dinonaktifkan.
          </span>
        </div>
      ) : null}

      {/* Kartu Filter & Tabel */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {/* Bar Filter */}
        <div className="space-y-3 border-b border-[#E2E8F0] p-4">
          {/* Status Pills Cepat */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(activeTab === "laporan"
                ? REPORT_STATUS_PILLS
                : EDIT_STATUS_PILLS
              ).map((pill) => {
                const isSelected =
                  activeTab === "laporan"
                    ? reviewStatus === pill.value
                    : editStatus === pill.value;
                return (
                  <button
                    key={pill.value}
                    type="button"
                    onClick={() =>
                      updateUrlParams(
                        activeTab === "laporan"
                          ? { reviewStatus: pill.value }
                          : { status: pill.value },
                        true
                      )
                    }
                    className={`inline-flex h-8 items-center rounded-lg border px-3 text-[12px] font-medium transition-colors ${
                      isSelected
                        ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]"
                        : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            {activeFilterCount > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleResetFilters}
                className="h-8 gap-1.5 text-[12px] text-[#475569] hover:text-[#0F172A]"
              >
                <RotateCcw className="size-3.5" />
                Reset filter ({activeFilterCount})
              </Button>
            ) : null}
          </div>

          {/* Pencarian & Filter Sekunder */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Search Input */}
            <div className="relative min-w-[250px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#64748B]" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari 5 angka akhir IDPEL, nama pelanggan, atau petugas..."
                aria-label="Cari 5 angka akhir IDPEL, nama pelanggan, atau petugas"
                className="h-9 border-[#CBD5E1] bg-white pr-8 pl-9 text-[13px]"
              />
              {searchInput ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    updateUrlParams({ q: null }, true);
                  }}
                  aria-label="Bersihkan pencarian"
                  title="Bersihkan pencarian"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            {/* Filter Tahap (khusus Tab Laporan) */}
            {activeTab === "laporan" ? (
              <Select
                value={stage}
                onValueChange={(val) =>
                  updateUrlParams({ stage: val ?? "all" }, true)
                }
              >
                <SelectTrigger
                  aria-label="Filter tahap"
                  className="h-9 w-[140px] border-[#CBD5E1] bg-white text-[13px]"
                >
                  <SelectValue>{() => STAGE_LABELS[stage] ?? "Semua Tahap"}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua Tahap</SelectItem>
                  <SelectItem value="pratul">Pratul</SelectItem>
                  <SelectItem value="tul">TUL</SelectItem>
                </SelectContent>
              </Select>
            ) : null}

            {/* Filter Koordinator (khusus Superuser/Admin) */}
            {!isCoordinator ? (
              <Select
                value={coordinatorId}
                onValueChange={(val) =>
                  updateUrlParams(
                    { coordinatorId: val ?? "all", officerId: null },
                    true
                  )
                }
              >
                <SelectTrigger
                  aria-label="Filter koordinator"
                  className="h-9 w-[195px] border-[#CBD5E1] bg-white text-[13px]"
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

            {/* Filter Petugas */}
            <Select
              value={officerId}
              onValueChange={(val) =>
                updateUrlParams({ officerId: val ?? "all" }, true)
              }
            >
              <SelectTrigger
                aria-label="Filter petugas"
                className="h-9 w-[180px] border-[#CBD5E1] bg-white text-[13px]"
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

            {/* Toggle Hanya Bukti > 100 m (khusus Tab Laporan) */}
            {activeTab === "laporan" ? (
              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12px] font-medium text-[#334155] select-none hover:bg-[#F8FAFC]">
                <Checkbox
                  checked={anomalyOnly}
                  onCheckedChange={(checked) =>
                    updateUrlParams(
                      { anomalyOnly: checked ? "true" : null },
                      true
                    )
                  }
                />
                <AlertTriangle className="size-3.5 text-[#D97706]" />
                <span>Hanya bukti &gt; 100 m</span>
              </label>
            ) : null}
          </div>

          {searchMode === "last5" && qParam.trim() ? (
            <p className="text-[11px] text-[#1D4ED8]">
              Mencocokkan tepat 5 angka terakhir IDPEL:{" "}
              <span className="font-mono font-semibold">{qParam.trim()}</span>
            </p>
          ) : null}
        </div>

        {/* Banner Error */}
        {errorMessage ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
            <AlertCircle className="size-8 text-[#DC2626]" strokeWidth={1.5} />
            <div>
              <p className="text-[14px] font-semibold text-[#0F172A]">
                Gagal memuat data
              </p>
              <p className="mt-0.5 text-[13px] text-[#475569]">{errorMessage}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => void fetchCurrentTab(false)}
              className="h-9 border-[#CBD5E1]"
            >
              Coba lagi
            </Button>
          </div>
        ) : isLoadingInitial ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-11 w-full" />
            ))}
          </div>
        ) : activeTab === "laporan" ? (
          /* TAB 1: TABEL LAPORAN LAPANGAN */
          reports.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <ClipboardCheck
                className="size-9 text-[#94A3B8]"
                strokeWidth={1.5}
              />
              <p className="mt-2.5 text-[14px] font-semibold text-[#0F172A]">
                {reviewStatus === "menunggu"
                  ? "Belum ada laporan menunggu pengesahan"
                  : "Tidak ada laporan yang cocok dengan filter"}
              </p>
              <p className="mt-1 max-w-md text-[13px] text-[#64748B]">
                {activeFilterCount > 0
                  ? "Ubah kata kunci pencarian atau reset filter untuk melihat laporan lainnya."
                  : isCoordinator && scope === "mine"
                    ? "Semua laporan petugas di tim Anda telah ditinjau atau belum ada laporan baru masuk."
                    : "Laporan yang dikirim petugas dari aplikasi mobile akan tampil otomatis setiap 10 detik."}
              </p>
              {activeFilterCount > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleResetFilters}
                  className="mt-3 h-9 border-[#CBD5E1]"
                >
                  Reset filter
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="text-[13px]">
                <TableHeader>
                  <TableRow className="border-b border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F8FAFC]">
                    <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                      IDPEL &amp; Pelanggan
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                      Petugas &amp; Tim
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                      Tahap &amp; Status
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                      Bukti &amp; Jarak
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                      Waktu (WIB)
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                      Pengesahan
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                      Aksi
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reports.map((rep) => (
                    <TableRow
                      key={rep.id}
                      className="border-b border-[#F1F5F9] hover:bg-[#F8FAFC]/80"
                    >
                      <TableCell className="px-3 py-2.5 align-top">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <Link
                              href={`/pelanggan/${rep.customerId}?returnTo=/pengesahan`}
                              className="font-mono text-[12px] font-semibold text-[#1D4ED8] hover:underline tabular-nums"
                            >
                              {rep.idpel}
                            </Link>
                            {rep.kodeBaca ? (
                              <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10px] text-[#475569]">
                                {rep.kodeBaca}
                              </span>
                            ) : null}
                          </div>
                          <p className="max-w-[220px] truncate font-medium text-[#0F172A]">
                            {rep.customerName}
                          </p>
                        </div>
                      </TableCell>

                      <TableCell className="px-3 py-2.5 align-top">
                        <div className="space-y-0.5">
                          <p className="font-medium text-[#0F172A]">
                            {rep.officerName}
                          </p>
                          <p className="text-[11px] text-[#64748B]">
                            {rep.coordinatorName ?? "—"}
                          </p>
                          {!rep.canReview ? (
                            <span className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-[#475569]">
                              <Lock className="size-2.5" />
                              Hanya Lihat
                            </span>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell className="px-3 py-2.5 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StageBadge stage={rep.stage} />
                          <FieldStatusBadge status={rep.status} />
                        </div>
                        {rep.willPromote.nik ||
                        rep.willPromote.phone1 ||
                        rep.willPromote.phone2 ? (
                          <p className="mt-1 text-[11px] text-[#475569]">
                            Isian baru:{" "}
                            {[
                              rep.willPromote.nik ? "NIK" : null,
                              rep.willPromote.phone1 ? "HP 1" : null,
                              rep.willPromote.phone2 ? "HP 2" : null,
                            ]
                              .filter(Boolean)
                              .join(", ")}
                          </p>
                        ) : null}
                      </TableCell>

                      <TableCell className="px-3 py-2.5 text-right align-top tabular-nums">
                        <div className="flex flex-col items-end gap-1">
                          <span className="inline-flex items-center gap-1 text-[12px] text-[#334155]">
                            <Camera className="size-3.5 text-[#64748B]" />
                            {rep.photos.length} foto
                          </span>
                          {rep.distanceM !== null ? (
                            rep.isFarEvidence ? (
                              <StatusBadge
                                label={`${Math.round(rep.distanceM).toLocaleString("id-ID")} m (> ${rep.evidenceRadiusM} m)`}
                                tone="warning"
                                className="tabular-nums"
                              />
                            ) : (
                              <span className="text-[12px] font-medium text-[#166534]">
                                {Math.round(rep.distanceM).toLocaleString("id-ID")} m
                              </span>
                            )
                          ) : (
                            <span className="text-[11px] text-[#64748B]">
                              Tanpa titik
                            </span>
                          )}
                        </div>
                      </TableCell>

                      <TableCell className="px-3 py-2.5 align-top text-[12px] text-[#475569] tabular-nums">
                        <p>{formatWibCompact(rep.capturedAt)}</p>
                        {rep.previousRejection &&
                        rep.reviewStatus === "menunggu" ? (
                          <span className="mt-0.5 inline-block rounded bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-medium text-[#1E40AF]">
                            Perbaikan ulang
                          </span>
                        ) : null}
                      </TableCell>

                      <TableCell className="px-3 py-2.5 align-top">
                        <div className="space-y-1">
                          <ReviewStatusBadge status={rep.reviewStatus} />
                          {rep.reviewerName ? (
                            <p className="max-w-[160px] truncate text-[11px] text-[#64748B]">
                              {rep.reviewerName}
                            </p>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell className="px-3 py-2.5 text-right align-top">
                        <Button
                          type="button"
                          variant={
                            rep.reviewStatus === "menunggu" && rep.canReview
                              ? "default"
                              : "outline"
                          }
                          size="sm"
                          onClick={() => {
                            setSelectedReport(rep);
                            setReviewSheetOpen(true);
                          }}
                          className={
                            rep.reviewStatus === "menunggu" && rep.canReview
                              ? "h-8 bg-[#1D4ED8] px-3 text-[12px] font-medium text-white hover:bg-[#1E40AF]"
                              : "h-8 border-[#CBD5E1] bg-white px-3 text-[12px] font-medium text-[#334155]"
                          }
                        >
                          {rep.reviewStatus === "menunggu" && rep.canReview
                            ? "Tinjau"
                            : "Detail"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )
        ) : /* TAB 2: TABEL PERMINTAAN EDIT (> 2x) */
        editRequests.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <FilePenLine
              className="size-9 text-[#94A3B8]"
              strokeWidth={1.5}
            />
            <p className="mt-2.5 text-[14px] font-semibold text-[#0F172A]">
              {editStatus === "menunggu"
                ? "Belum ada permintaan izin edit yang menunggu"
                : "Tidak ada permintaan izin edit yang cocok dengan filter"}
            </p>
            <p className="mt-1 max-w-md text-[13px] text-[#64748B]">
              Permintaan izin edit tambahan muncul saat petugas telah mencapai
              batas edit 2x per hari (WIB) untuk sebuah laporan.
            </p>
            {activeFilterCount > 0 ? (
              <Button
                type="button"
                variant="outline"
                onClick={handleResetFilters}
                className="mt-3 h-9 border-[#CBD5E1]"
              >
                Reset filter
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table className="text-[13px]">
              <TableHeader>
                <TableRow className="border-b border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F8FAFC]">
                  <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                    IDPEL &amp; Pelanggan
                  </TableHead>
                  <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                    Petugas &amp; Tim
                  </TableHead>
                  <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                    Alasan &amp; Laporan Terkait
                  </TableHead>
                  <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                    Edit Hari Ini (WIB)
                  </TableHead>
                  <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                    Status Izin
                  </TableHead>
                  <TableHead className="h-9 px-3 text-[12px] font-semibold text-[#475569]">
                    Waktu (WIB)
                  </TableHead>
                  <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                    Aksi
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {editRequests.map((req) => {
                  const reportLocked = req.reportReviewStatus === "disahkan";
                  const showDecisionButtons =
                    req.status === "menunggu" && req.canDecide && !reportLocked;

                  return (
                    <TableRow
                      key={req.id}
                      className="border-b border-[#F1F5F9] hover:bg-[#F8FAFC]/80"
                    >
                      <TableCell className="px-3 py-2.5 align-top">
                        <div className="space-y-0.5">
                          <Link
                            href={`/pelanggan/${req.customerId}?returnTo=${encodeURIComponent("/pengesahan?tab=edit")}`}
                            className="font-mono text-[12px] font-semibold text-[#1D4ED8] hover:underline tabular-nums"
                          >
                            {req.idpel}
                          </Link>
                          <p className="max-w-[200px] truncate font-medium text-[#0F172A]">
                            {req.customerName}
                          </p>
                        </div>
                      </TableCell>

                      <TableCell className="px-3 py-2.5 align-top">
                        <div className="space-y-0.5">
                          <p className="font-medium text-[#0F172A]">
                            {req.officerName}
                          </p>
                          <p className="text-[11px] text-[#64748B]">
                            {req.coordinatorName ?? "—"}
                          </p>
                          {!req.canDecide ? (
                            <span className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-[#475569]">
                              <Lock className="size-2.5" />
                              Hanya Lihat
                            </span>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell className="max-w-[320px] px-3 py-2.5 align-top">
                        <p className="text-[13px] text-[#0F172A]">
                          {req.reason}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1">
                          <StageBadge stage={req.reportStage} />
                          <FieldStatusBadge status={req.reportStatus} />
                          <ReviewStatusBadge status={req.reportReviewStatus} />
                        </div>
                      </TableCell>

                      <TableCell className="px-3 py-2.5 text-right align-top tabular-nums">
                        <p className="font-semibold text-[#0F172A]">
                          {req.editsTodayRegular} / {req.maxEditsPerDay}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          Total: {req.editsTodayTotal}x
                        </p>
                      </TableCell>

                      <TableCell className="px-3 py-2.5 align-top">
                        <div className="space-y-1">
                          <RequestStatusBadge status={req.status} />
                          {req.deciderName ? (
                            <p className="text-[11px] text-[#64748B]">
                              {req.deciderName}
                            </p>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell className="px-3 py-2.5 align-top text-[12px] text-[#475569] tabular-nums">
                        <p>
                          {req.requestedAt
                            ? formatWibCompact(req.requestedAt)
                            : formatWibCompact(req.reportCapturedAt)}
                        </p>
                        {req.decidedAt ? (
                          <p className="text-[11px] text-[#64748B]">
                            Putusan: {formatWibCompact(req.decidedAt)}
                          </p>
                        ) : null}
                      </TableCell>

                      <TableCell className="px-3 py-2.5 text-right align-top">
                        {showDecisionButtons ? (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => {
                                setDecideNote("");
                                setDecideTarget({
                                  item: req,
                                  decision: "disetujui",
                                });
                              }}
                              className="h-8 gap-1 bg-[#16A34A] px-2.5 text-[12px] font-medium text-white hover:bg-[#15803D]"
                            >
                              <CheckCircle2 className="size-3.5" />
                              Setujui
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setDecideNote("");
                                setDecideTarget({
                                  item: req,
                                  decision: "ditolak",
                                });
                              }}
                              className="h-8 gap-1 border-[#FECACA] bg-white px-2.5 text-[12px] font-medium text-[#991B1B] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                            >
                              <XCircle className="size-3.5" />
                              Tolak
                            </Button>
                          </div>
                        ) : req.status === "menunggu" && reportLocked ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1 text-[11px] text-[#64748B]">
                            Laporan sudah disahkan
                          </span>
                        ) : !req.canDecide ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-[#F1F5F9] px-2 py-1 text-[11px] text-[#475569]">
                            <Lock className="size-3" />
                            Hanya Lihat
                          </span>
                        ) : (
                          <span className="text-[12px] text-[#64748B]">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}

        {/* Bar Pagination */}
        <div className="flex flex-col gap-2.5 border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12px] text-[#475569] tabular-nums">
            {total === 0
              ? "Menampilkan 0 data"
              : `Menampilkan ${startRow.toLocaleString("id-ID")}–${endRow.toLocaleString("id-ID")} dari ${total.toLocaleString("id-ID")} data`}
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 text-[12px] text-[#475569]">
              <span>Baris:</span>
              <Select
                value={String(pageSize)}
                onValueChange={(val) =>
                  updateUrlParams({ pageSize: val ?? "25" }, true)
                }
              >
                <SelectTrigger
                  aria-label="Jumlah baris per halaman"
                  className="h-8 w-[76px] border-[#CBD5E1] bg-white text-[12px]"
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
                size="sm"
                disabled={page <= 1}
                onClick={() =>
                  updateUrlParams({ page: String(Math.max(1, page - 1)) }, false)
                }
                aria-label="Halaman sebelumnya"
                title="Halaman sebelumnya"
                className="h-8 w-8 border-[#CBD5E1] bg-white p-0"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="px-2 text-[12px] font-medium text-[#334155] tabular-nums">
                {page} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() =>
                  updateUrlParams(
                    { page: String(Math.min(totalPages, page + 1)) },
                    false
                  )
                }
                aria-label="Halaman berikutnya"
                title="Halaman berikutnya"
                className="h-8 w-8 border-[#CBD5E1] bg-white p-0"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Sheet Detail & Review Laporan */}
      <ReportReviewSheet
        report={selectedReport}
        open={reviewSheetOpen}
        onOpenChange={setReviewSheetOpen}
        onReviewed={(updated) => {
          setSelectedReport(updated);
          void fetchCurrentTab(false);
        }}
      />

      {/* AlertDialog Konfirmasi Keputusan Permintaan Izin Edit */}
      <AlertDialog
        open={Boolean(decideTarget)}
        onOpenChange={(next) => {
          if (!next && !decideSubmitting) {
            setDecideTarget(null);
            setDecideNote("");
          }
        }}
      >
        <AlertDialogContent className="border border-[#E2E8F0] bg-white sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[16px] font-semibold text-[#0F172A]">
              {decideTarget?.decision === "disetujui"
                ? "Setujui Izin Edit Tambahan?"
                : "Tolak Permintaan Izin Edit?"}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[13px] text-[#475569]">
              {decideTarget ? (
                <>
                  Petugas{" "}
                  <strong className="text-[#0F172A]">
                    {decideTarget.item.officerName}
                  </strong>{" "}
                  meminta izin edit tambahan untuk IDPEL{" "}
                  <span className="font-mono font-semibold text-[#0F172A]">
                    {decideTarget.item.idpel}
                  </span>
                  .
                  <span className="mt-2 block rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 text-[12px] text-[#334155]">
                    Alasan petugas: &ldquo;{decideTarget.item.reason}&rdquo;
                  </span>
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-1.5">
            <Label
              htmlFor="decide-edit-note"
              className="text-[12px] font-medium text-[#334155]"
            >
              Catatan keputusan (opsional, dicatat ke audit log)
            </Label>
            <Input
              id="decide-edit-note"
              value={decideNote}
              onChange={(e) => setDecideNote(e.target.value)}
              placeholder="Contoh: Disetujui untuk pembaruan nomor HP baru"
              className="h-9 border-[#CBD5E1] bg-white text-[13px]"
              disabled={decideSubmitting}
            />
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={decideSubmitting}
              className="h-9 border-[#CBD5E1]"
            >
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={decideSubmitting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmEditDecision();
              }}
              className={
                decideTarget?.decision === "disetujui"
                  ? "h-9 bg-[#16A34A] text-white hover:bg-[#15803D]"
                  : "h-9 bg-[#DC2626] text-white hover:bg-[#B91C1C]"
              }
            >
              {decideSubmitting
                ? "Menyimpan..."
                : decideTarget?.decision === "disetujui"
                  ? "Ya, Setujui Izin"
                  : "Ya, Tolak Izin"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
