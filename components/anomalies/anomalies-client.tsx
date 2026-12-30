"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import type { AnomalyType, UserRole } from "@/db/schema";
import {
  AnomalyTypeBadge,
  StatusBadge,
} from "@/components/domain/status-badge";
import { Button } from "@/components/ui/button";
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
import {
  formatAnomalyDetailRows,
  formatAnomalySummary,
} from "@/lib/anomalies/format";
import { ANOMALY_TYPE_META } from "@/lib/domain/constants";
import { formatWibTimeOnly } from "@/lib/format";
import { formatWibCompact, formatWibDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";

interface AnomalyItem {
  id: number;
  officerId: number;
  officerName: string;
  officerUsername: string;
  coordinatorId: number | null;
  coordinatorName: string | null;
  type: AnomalyType;
  startedAt: string;
  detail: Record<string, unknown>;
  handledBy: number | null;
  handlerName: string | null;
  handledAt: string | null;
  note: string | null;
  isHandled: boolean;
  isOwnedByTeam: boolean;
  canHandle: boolean;
}

interface AnomaliesResponse {
  data: AnomalyItem[];
  countsByType: Record<AnomalyType, { total: number; unhandled: number }>;
  statusCounts: {
    unhandled: number;
    handled: number;
    total: number;
  };
  scope: "mine" | "all";
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

interface FilterOptions {
  coordinators: Array<{ id: number; name: string; username: string }>;
  officers: Array<{
    id: number;
    name: string;
    username: string;
    coordinatorId: number | null;
  }>;
}

interface AnomaliesClientProps {
  currentUserId: number;
  currentUserRole: UserRole;
}

const POLL_INTERVAL_MS = 10_000;
const PAGE_SIZE_OPTIONS = ["25", "50", "100"];

const ANOMALY_CARD_ORDER: AnomalyType[] = [
  "lokasi_palsu",
  "absen_luar_radius",
  "lompatan_jarak",
  "bukti_jauh",
  "sinyal_hilang",
  "diam_lama",
  "tidak_absen",
];

export function AnomaliesClient({
  currentUserId,
  currentUserRole,
}: AnomaliesClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const isCoordinator = currentUserRole === "koordinator";
  const canRunScan =
    currentUserRole === "superuser" || currentUserRole === "admin";

  const selectedType = searchParams.get("type") || "all";
  const status = searchParams.get("status") || "semua";
  const dateFrom = searchParams.get("dateFrom") || "";
  const dateTo = searchParams.get("dateTo") || "";
  const scope: "mine" | "all" = isCoordinator
    ? searchParams.get("scope") === "all"
      ? "all"
      : "mine"
    : "all";
  const coordinatorId = searchParams.get("coordinatorId") || "all";
  const officerId = searchParams.get("officerId") || "all";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const rawPageSize = Number(searchParams.get("pageSize") ?? "25") || 25;
  const pageSize = [25, 50, 100].includes(rawPageSize) ? rawPageSize : 25;

  const [resp, setResp] = React.useState<AnomaliesResponse | null>(null);
  const [filterOptions, setFilterOptions] = React.useState<FilterOptions>({
    coordinators: [],
    officers: [],
  });
  const [loadedKey, setLoadedKey] = React.useState("");
  const [refreshing, setRefreshing] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = React.useState<string | null>(null);
  const [scanning, setScanning] = React.useState(false);

  const requestKey = `${selectedType}|${status}|${dateFrom}|${dateTo}|${scope}|${coordinatorId}|${officerId}|${page}|${pageSize}`;
  const loading = loadedKey !== requestKey;

  // Dialog Tangani / Lihat
  const [activeAnomaly, setActiveAnomaly] = React.useState<AnomalyItem | null>(
    null
  );
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [handleNote, setHandleNote] = React.useState("");
  const [handleError, setHandleError] = React.useState<string | null>(null);
  const [handleSubmitting, setHandleSubmitting] = React.useState(false);

  const updateUrlParams = React.useCallback(
    (updates: Record<string, string | null>, resetPage = true) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(updates)) {
        if (v === null || v === "" || v === "all") {
          next.delete(k);
        } else {
          next.set(k, v);
        }
      }
      if (resetPage) next.delete("page");
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  React.useEffect(() => {
    let active = true;
    async function loadFilters() {
      try {
        const res = await fetch("/api/customers/filters", { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (active && json.data) {
          setFilterOptions({
            coordinators: json.data.coordinators ?? [],
            officers: json.data.officers ?? [],
          });
        }
      } catch {
        // Opsional
      }
    }
    void loadFilters();
    return () => {
      active = false;
    };
  }, []);

  const fetchAnomalies = React.useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (selectedType !== "all") params.set("type", selectedType);
      params.set("status", status);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      params.set("scope", scope);
      if (coordinatorId !== "all" && (!isCoordinator || scope === "all")) {
        params.set("coordinatorId", coordinatorId);
      }
      if (officerId !== "all") params.set("officerId", officerId);
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));

      const res = await fetch(`/api/anomalies?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(json.error || "Gagal memuat data anomali.");
        return;
      }
      setResp(json as AnomaliesResponse);
      setErrorMessage(null);
      setLastUpdatedAt(new Date().toISOString());
    } catch {
      setErrorMessage("Koneksi terganggu saat memuat data anomali.");
    } finally {
      setLoadedKey(requestKey);
      setRefreshing(false);
    }
  }, [
    selectedType,
    status,
    dateFrom,
    dateTo,
    scope,
    coordinatorId,
    isCoordinator,
    officerId,
    page,
    pageSize,
    requestKey,
  ]);

  const handleManualRefresh = React.useCallback(() => {
    setRefreshing(true);
    void fetchAnomalies();
  }, [fetchAnomalies]);

  React.useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const params = new URLSearchParams();
        if (selectedType !== "all") params.set("type", selectedType);
        params.set("status", status);
        if (dateFrom) params.set("dateFrom", dateFrom);
        if (dateTo) params.set("dateTo", dateTo);
        params.set("scope", scope);
        if (coordinatorId !== "all" && (!isCoordinator || scope === "all")) {
          params.set("coordinatorId", coordinatorId);
        }
        if (officerId !== "all") params.set("officerId", officerId);
        params.set("page", String(page));
        params.set("pageSize", String(pageSize));

        const res = await fetch(`/api/anomalies?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setErrorMessage(json.error || "Gagal memuat data anomali.");
          setLoadedKey(requestKey);
          return;
        }
        setResp(json as AnomaliesResponse);
        setErrorMessage(null);
        setLastUpdatedAt(new Date().toISOString());
        setLoadedKey(requestKey);
      } catch {
        if (controller.signal.aborted) return;
        setErrorMessage("Koneksi terganggu saat memuat data anomali.");
        setLoadedKey(requestKey);
      }
    }
    void load();
    return () => controller.abort();
  }, [
    selectedType,
    status,
    dateFrom,
    dateTo,
    scope,
    coordinatorId,
    isCoordinator,
    officerId,
    page,
    pageSize,
    requestKey,
  ]);

  // Polling 10 detik halus (jeda saat tab tersembunyi)
  React.useEffect(() => {
    const interval = window.setInterval(() => {
      if (!document.hidden) {
        void fetchAnomalies();
      }
    }, POLL_INTERVAL_MS);

    const onVisibility = () => {
      if (!document.hidden) {
        void fetchAnomalies();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchAnomalies]);

  async function handleRunScan() {
    setScanning(true);
    try {
      const res = await fetch("/api/anomalies/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || "Gagal menjalankan pemeriksaan anomali.");
        return;
      }
      const d = json.data;
      toast.success(
        `Pemeriksaan selesai (${d.workDate} WIB): ${d.totalInserted} anomali baru ditambahkan, ${d.totalSkippedDuplicates} sudah tercatat sebelumnya.`
      );
      await fetchAnomalies();
    } catch {
      toast.error("Koneksi terganggu saat menjalankan pemeriksaan anomali.");
    } finally {
      setScanning(false);
    }
  }

  function openAnomalyDialog(item: AnomalyItem) {
    setActiveAnomaly(item);
    setHandleNote(item.note ?? "");
    setHandleError(null);
    setDialogOpen(true);
  }

  async function submitHandleAnomaly(e: React.FormEvent) {
    e.preventDefault();
    if (!activeAnomaly) return;
    const trimmed = handleNote.trim();
    if (!trimmed) {
      setHandleError("Catatan penanganan wajib diisi.");
      return;
    }

    setHandleSubmitting(true);
    setHandleError(null);
    try {
      const res = await fetch(`/api/anomalies/${activeAnomaly.id}/handle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: trimmed }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = json.error || "Gagal menyimpan penanganan anomali.";
        setHandleError(msg);
        toast.error(msg);
        if (res.status === 409) {
          await fetchAnomalies();
        }
        return;
      }
      toast.success("Anomali berhasil ditandai sudah ditangani.");
      setDialogOpen(false);
      await fetchAnomalies();
    } catch {
      setHandleError("Koneksi terganggu saat menyimpan penanganan.");
    } finally {
      setHandleSubmitting(false);
    }
  }

  const visibleOfficers = React.useMemo(() => {
    return filterOptions.officers.filter((o) => {
      if (isCoordinator && scope === "mine") {
        return o.coordinatorId === currentUserId;
      }
      if (coordinatorId !== "all") {
        return String(o.coordinatorId) === coordinatorId;
      }
      return true;
    });
  }, [
    filterOptions.officers,
    isCoordinator,
    scope,
    currentUserId,
    coordinatorId,
  ]);

  const items = resp?.data ?? [];
  const countsByType = resp?.countsByType;
  const statusCounts = resp?.statusCounts ?? {
    unhandled: 0,
    handled: 0,
    total: 0,
  };
  const pagination = resp?.pagination ?? {
    page: 1,
    pageSize,
    total: 0,
    totalPages: 1,
  };

  const startIdx =
    pagination.total === 0
      ? 0
      : (pagination.page - 1) * pagination.pageSize + 1;
  const endIdx = Math.min(
    pagination.page * pagination.pageSize,
    pagination.total
  );

  const hasActiveFilter =
    selectedType !== "all" ||
    status !== "semua" ||
    dateFrom !== "" ||
    dateTo !== "" ||
    coordinatorId !== "all" ||
    officerId !== "all" ||
    (isCoordinator && scope === "all");

  const selectedCoordinatorLabel =
    coordinatorId === "all"
      ? "Semua Koordinator"
      : filterOptions.coordinators.find((c) => String(c.id) === coordinatorId)
          ?.name ?? "Koordinator";

  const selectedOfficerLabel =
    officerId === "all"
      ? "Semua Petugas"
      : visibleOfficers.find((o) => String(o.id) === officerId)?.name ??
        "Petugas";

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[21px] font-semibold tracking-tight text-[#0F172A]">
            Monitoring Anomali
          </h1>
          <p className="mt-0.5 text-[13px] text-[#475569]">
            Indikasi anomali kehadiran, tracking, dan bukti lapangan. Keputusan
            tindak lanjut tetap berada di tangan Koordinator &amp; Admin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-[#64748B] tabular-nums">
            {lastUpdatedAt
              ? `Diperbarui ${formatWibTimeOnly(lastUpdatedAt)}`
              : "Memuat..."}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Segarkan daftar anomali"
            title="Segarkan daftar anomali"
            disabled={refreshing}
            onClick={handleManualRefresh}
            className="border-[#CBD5E1]"
          >
            <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} />
          </Button>
          {canRunScan ? (
            <Button
              type="button"
              size="sm"
              disabled={scanning}
              onClick={() => void handleRunScan()}
              className="h-9 gap-1.5 text-[13px]"
            >
              <Play className="size-3.5" />
              {scanning
                ? "Memeriksa..."
                : "Jalankan Pemeriksaan Sekarang"}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Baris 7 kartu hitungan per jenis anomali (filter cepat) */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
        {ANOMALY_CARD_ORDER.map((typeKey) => {
          const meta = ANOMALY_TYPE_META[typeKey];
          const counts = countsByType?.[typeKey] ?? { total: 0, unhandled: 0 };
          const active = selectedType === typeKey;

          return (
            <button
              key={typeKey}
              type="button"
              onClick={() =>
                updateUrlParams({ type: active ? null : typeKey })
              }
              className={cn(
                "flex flex-col items-start rounded-xl border p-3 text-left transition-colors",
                active
                  ? "border-[#1D4ED8] bg-[#EFF6FF] shadow-xs"
                  : "border-[#E2E8F0] bg-white hover:border-[#CBD5E1] hover:bg-[#F8FAFC]"
              )}
            >
              <span className="line-clamp-1 text-[11px] font-semibold text-[#475569]">
                {meta.label}
              </span>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="text-[22px] leading-none font-bold text-[#0F172A] tabular-nums">
                  {counts.unhandled.toLocaleString("id-ID")}
                </span>
                <span className="text-[11px] text-[#64748B] tabular-nums">
                  / {counts.total}
                </span>
              </div>
              <span className="mt-1 text-[10px] text-[#64748B]">
                belum ditangani
              </span>
            </button>
          );
        })}
      </div>

      {/* Bar Filter */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Pill status penanganan */}
          <div className="flex h-9 items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[12px]">
            {(
              [
                {
                  key: "belum_ditangani",
                  label: `Belum Ditangani (${statusCounts.unhandled})`,
                },
                {
                  key: "sudah_ditangani",
                  label: `Sudah Ditangani (${statusCounts.handled})`,
                },
                { key: "semua", label: `Semua (${statusCounts.total})` },
              ] as const
            ).map((pill) => (
              <button
                key={pill.key}
                type="button"
                onClick={() =>
                  updateUrlParams({
                    status: pill.key === "semua" ? null : pill.key,
                  })
                }
                className={cn(
                  "h-full rounded-md px-2.5 font-medium whitespace-nowrap transition-colors tabular-nums",
                  status === pill.key
                    ? "bg-white text-[#1D4ED8] shadow-xs"
                    : "text-[#475569] hover:text-[#0F172A]"
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>

          {isCoordinator ? (
            <div className="flex h-9 items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[12px]">
              <button
                type="button"
                onClick={() =>
                  updateUrlParams({
                    scope: null,
                    coordinatorId: null,
                    officerId: null,
                  })
                }
                className={cn(
                  "h-full rounded-md px-2.5 font-medium transition-colors",
                  scope === "mine"
                    ? "bg-white text-[#1D4ED8] shadow-xs"
                    : "text-[#475569] hover:text-[#0F172A]"
                )}
              >
                Tim Saya
              </button>
              <button
                type="button"
                onClick={() => updateUrlParams({ scope: "all" })}
                className={cn(
                  "h-full rounded-md px-2.5 font-medium transition-colors",
                  scope === "all"
                    ? "bg-white text-[#1D4ED8] shadow-xs"
                    : "text-[#475569] hover:text-[#0F172A]"
                )}
              >
                Semua Tim
              </button>
            </div>
          ) : null}

          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              aria-label="Tanggal mulai WIB"
              value={dateFrom}
              onChange={(e) =>
                updateUrlParams({ dateFrom: e.target.value || null })
              }
              className="h-9 w-[140px] border-[#CBD5E1] text-[13px]"
            />
            <span className="text-[12px] text-[#64748B]">s.d.</span>
            <Input
              type="date"
              aria-label="Tanggal akhir WIB"
              value={dateTo}
              onChange={(e) =>
                updateUrlParams({ dateTo: e.target.value || null })
              }
              className="h-9 w-[140px] border-[#CBD5E1] text-[13px]"
            />
          </div>

          {!isCoordinator || scope === "all" ? (
            <Select
              value={coordinatorId}
              onValueChange={(val) =>
                updateUrlParams({
                  coordinatorId: val ?? "all",
                  officerId: null,
                })
              }
            >
              <SelectTrigger
                aria-label="Filter koordinator"
                className="h-9 min-w-[165px] border-[#CBD5E1] text-[13px]"
              >
                <SelectValue>{selectedCoordinatorLabel}</SelectValue>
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

          <Select
            value={officerId}
            onValueChange={(val) =>
              updateUrlParams({ officerId: val ?? "all" })
            }
          >
            <SelectTrigger
              aria-label="Filter petugas"
              className="h-9 min-w-[160px] border-[#CBD5E1] text-[13px]"
            >
              <SelectValue>{selectedOfficerLabel}</SelectValue>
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

          {hasActiveFilter ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => router.replace(pathname, { scroll: false })}
              className="h-9 gap-1.5 text-[12px] text-[#475569]"
            >
              <RotateCcw className="size-3.5" />
              Reset filter
            </Button>
          ) : null}
        </div>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#991B1B]"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleManualRefresh}
            className="border-[#FECACA] bg-white text-[#991B1B]"
          >
            Coba lagi
          </Button>
        </div>
      ) : null}

      {/* Tabel Anomali */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-[#F8FAFC]">
              <TableRow className="border-b border-[#E2E8F0] text-[12px] font-semibold text-[#475569]">
                <TableHead className="px-3 py-2.5">Waktu Mulai WIB</TableHead>
                <TableHead className="px-3 py-2.5">Petugas</TableHead>
                <TableHead className="px-3 py-2.5">Jenis Anomali</TableHead>
                <TableHead className="px-3 py-2.5">Ringkasan Detail</TableHead>
                <TableHead className="px-3 py-2.5">Status Penanganan</TableHead>
                <TableHead className="px-3 py-2.5 text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="text-[13px]">
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <TableRow key={idx}>
                    <TableCell colSpan={6} className="px-3 py-2.5">
                      <Skeleton className="h-7 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="px-4 py-10 text-center text-[#64748B]"
                  >
                    <ShieldAlert className="mx-auto mb-2 size-6 text-[#94A3B8]" />
                    <p className="font-medium text-[#334155]">
                      Tidak ada catatan anomali untuk filter ini
                    </p>
                    <p className="mt-1 text-[12px]">
                      Ubah filter status, tanggal, atau jenis anomali untuk
                      melihat riwayat lainnya.
                    </p>
                  </TableCell>
                </TableRow>
              ) : (
                items.map((row) => (
                  <TableRow
                    key={row.id}
                    className="border-b border-[#F1F5F9] hover:bg-[#F8FAFC]"
                  >
                    <TableCell className="px-3 py-2 whitespace-nowrap text-[#0F172A] tabular-nums">
                      {formatWibCompact(row.startedAt)}
                    </TableCell>
                    <TableCell className="px-3 py-2">
                      <div className="font-medium text-[#0F172A]">
                        {row.officerName}
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        {row.coordinatorName ?? `@${row.officerUsername}`}
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-2">
                      <AnomalyTypeBadge type={row.type} />
                    </TableCell>
                    <TableCell className="max-w-[360px] px-3 py-2 text-[12px] text-[#334155]">
                      <p className="line-clamp-2">
                        {formatAnomalySummary(row.type, row.detail)}
                      </p>
                    </TableCell>
                    <TableCell className="px-3 py-2">
                      {row.isHandled ? (
                        <div>
                          <StatusBadge label="Sudah Ditangani" tone="success" />
                          {row.handlerName ? (
                            <p className="mt-0.5 text-[11px] text-[#64748B]">
                              oleh {row.handlerName}
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <StatusBadge label="Belum Ditangani" tone="warning" />
                          {!row.isOwnedByTeam ? (
                            <span
                              title="Anomali tim koordinator lain (baca-saja)"
                              className="text-[#64748B]"
                            >
                              <Lock className="size-3.5" />
                            </span>
                          ) : null}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="px-3 py-2 text-right">
                      {row.canHandle ? (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => openAnomalyDialog(row)}
                          className="h-8 gap-1 text-[12px]"
                        >
                          <CheckCircle2 className="size-3.5" />
                          Tangani
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openAnomalyDialog(row)}
                          className="h-8 gap-1 border-[#CBD5E1] text-[12px]"
                        >
                          <Eye className="size-3.5" />
                          Lihat
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-[12px] text-[#475569]">
          <span className="tabular-nums">
            Menampilkan {startIdx}–{endIdx} dari{" "}
            {pagination.total.toLocaleString("id-ID")} anomali
          </span>
          <div className="flex items-center gap-2">
            <Select
              value={String(pageSize)}
              onValueChange={(val) =>
                updateUrlParams({ pageSize: val ?? "25" }, true)
              }
            >
              <SelectTrigger className="h-8 w-[84px] border-[#CBD5E1] bg-white text-[12px]">
                <SelectValue>{pageSize} / hal</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZE_OPTIONS.map((opt) => (
                  <SelectItem key={opt} value={opt}>
                    {opt} / hal
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Halaman sebelumnya"
                title="Halaman sebelumnya"
                disabled={pagination.page <= 1}
                onClick={() =>
                  updateUrlParams({ page: String(pagination.page - 1) }, false)
                }
                className="border-[#CBD5E1] bg-white"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="px-2 font-medium tabular-nums">
                {pagination.page} / {pagination.totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Halaman berikutnya"
                title="Halaman berikutnya"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() =>
                  updateUrlParams({ page: String(pagination.page + 1) }, false)
                }
                className="border-[#CBD5E1] bg-white"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Dialog Tangani / Lihat Detail Anomali */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          {activeAnomaly ? (
            <form onSubmit={submitHandleAnomaly} className="space-y-4">
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <AnomalyTypeBadge type={activeAnomaly.type} />
                  {activeAnomaly.isHandled ? (
                    <StatusBadge label="Sudah Ditangani" tone="success" />
                  ) : (
                    <StatusBadge label="Belum Ditangani" tone="warning" />
                  )}
                </div>
                <DialogTitle className="pt-1 text-[16px] font-semibold text-[#0F172A]">
                  {activeAnomaly.canHandle
                    ? "Tandai Anomali Ditangani"
                    : "Detail Catatan Anomali"}
                </DialogTitle>
                <DialogDescription className="text-[12px] text-[#475569]">
                  {activeAnomaly.officerName} (@{activeAnomaly.officerUsername})
                  • Mulai {formatWibDateTime(activeAnomaly.startedAt)}
                </DialogDescription>
              </DialogHeader>

              {/* Ringkasan & detail terstruktur terbaca manusia */}
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-[12px]">
                <p className="font-medium text-[#0F172A]">
                  {formatAnomalySummary(
                    activeAnomaly.type,
                    activeAnomaly.detail
                  )}
                </p>
                <dl className="mt-3 grid grid-cols-1 gap-2 border-t border-[#E2E8F0] pt-2.5 sm:grid-cols-2">
                  {formatAnomalyDetailRows(
                    activeAnomaly.type,
                    activeAnomaly.detail
                  ).map((r) => (
                    <div key={r.label}>
                      <dt className="text-[11px] text-[#64748B]">{r.label}</dt>
                      <dd
                        className={cn(
                          "mt-0.5 text-[12px] font-medium text-[#0F172A]",
                          r.mono && "font-mono text-[11px]"
                        )}
                      >
                        {r.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              {activeAnomaly.isHandled ? (
                <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-[12px] text-[#166534]">
                  <p className="font-semibold">
                    Ditangani oleh {activeAnomaly.handlerName ?? "Petugas Web"}{" "}
                    pada {formatWibDateTime(activeAnomaly.handledAt)}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-[#0F172A]">
                    {activeAnomaly.note}
                  </p>
                </div>
              ) : activeAnomaly.canHandle ? (
                <div className="space-y-1.5">
                  <Label
                    htmlFor="anomaly-handle-note"
                    className="text-[13px] font-medium text-[#334155]"
                  >
                    Catatan Penanganan <span className="text-[#DC2626]">*</span>
                  </Label>
                  <textarea
                    id="anomaly-handle-note"
                    rows={3}
                    value={handleNote}
                    onChange={(e) => {
                      setHandleNote(e.target.value);
                      if (handleError) setHandleError(null);
                    }}
                    placeholder="Contoh: Sudah dikonfirmasi ke petugas via telepon, kendala sinyal di gang sempit."
                    className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-[13px] text-[#0F172A] outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#3B82F6]/30"
                  />
                  {handleError ? (
                    <p className="flex items-center gap-1 text-[12px] text-[#DC2626]">
                      <AlertTriangle className="size-3.5" />
                      {handleError}
                    </p>
                  ) : null}
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[12px] text-[#475569]">
                  <Lock className="mt-0.5 size-4 shrink-0 text-[#64748B]" />
                  <span>
                    Mode baca-saja: hanya Koordinator tim terkait (
                    {activeAnomaly.coordinatorName ?? "—"}), Admin, atau
                    Superuser yang dapat menandai anomali ini.
                  </span>
                </div>
              )}

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDialogOpen(false)}
                  className="border-[#CBD5E1]"
                >
                  Tutup
                </Button>
                {activeAnomaly.canHandle ? (
                  <Button type="submit" disabled={handleSubmitting}>
                    {handleSubmitting ? "Menyimpan..." : "Tandai Ditangani"}
                  </Button>
                ) : null}
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
