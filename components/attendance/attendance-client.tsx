"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CalendarCheck,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Lock,
  MapPin,
  RefreshCw,
  RotateCcw,
  UserCheck,
  UserX,
} from "lucide-react";
import type { UserRole } from "@/db/schema";
import { StatusBadge } from "@/components/domain/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCoordinate } from "@/lib/format";
import { formatWibCompact, formatWibDateTime, getWibDateString } from "@/lib/time";
import { cn } from "@/lib/utils";

interface AttendanceItem {
  id: number;
  workDate: string;
  officerId: number;
  officerName: string;
  officerUsername: string;
  coordinatorId: number | null;
  coordinatorName: string | null;
  officeId: number | null;
  officeName: string | null;
  officeLatitude: number | null;
  officeLongitude: number | null;
  officeRadiusM: number;
  checkInAt: string;
  checkOutAt: string | null;
  latitude: number;
  longitude: number;
  distanceM: number;
  isOutsideRadius: boolean;
  attendanceStatus: "sudah_pulang" | "belum_pulang";
  isOwnedByTeam: boolean;
  canViewPhoto: boolean;
  photoUrl: string | null;
  locationPointCount: number;
  firstPointAt: string | null;
  lastPointAt: string | null;
  anomaliesCount: number;
}

interface AbsentOfficerItem {
  officerId: number;
  officerName: string;
  officerUsername: string;
  coordinatorId: number | null;
  coordinatorName: string | null;
  officeId: number | null;
  officeName: string | null;
  isOwnedByTeam: boolean;
}

interface AttendanceResponse {
  data: AttendanceItem[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  dateFrom: string | null;
  dateTo: string | null;
  allDates: boolean;
  singleDate: string | null;
  scope: "mine" | "all";
  absentOfficers: AbsentOfficerItem[];
  summary: {
    totalRecords: number;
    stillOnDuty: number;
    checkedOut: number;
    absentCount: number;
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

interface AttendanceClientProps {
  currentUserId: number;
  currentUserRole: UserRole;
}

const PAGE_SIZE_OPTIONS = ["25", "50", "100"];

function shiftWibDate(baseDateStr: string, deltaDays: number): string {
  const [y, m, d] = baseDateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
    2,
    "0"
  )}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function AttendanceClient({
  currentUserId,
  currentUserRole,
}: AttendanceClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const isCoordinator = currentUserRole === "koordinator";
  const todayWib = React.useMemo(() => getWibDateString(), []);

  const allDates =
    searchParams.get("allDates") === "true" ||
    searchParams.get("allDates") === "1";
  const dateFrom = allDates ? "" : searchParams.get("dateFrom") || todayWib;
  const dateTo = allDates ? "" : searchParams.get("dateTo") || dateFrom;
  const scope: "mine" | "all" = isCoordinator
    ? searchParams.get("scope") === "all"
      ? "all"
      : "mine"
    : "all";
  const coordinatorId = searchParams.get("coordinatorId") || "all";
  const officerId = searchParams.get("officerId") || "all";
  const status = searchParams.get("status") || "all";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const rawPageSize = Number(searchParams.get("pageSize") ?? "25") || 25;
  const pageSize = [25, 50, 100].includes(rawPageSize) ? rawPageSize : 25;

  const [resp, setResp] = React.useState<AttendanceResponse | null>(null);
  const [filterOptions, setFilterOptions] = React.useState<FilterOptions>({
    coordinators: [],
    officers: [],
  });
  const [loadedKey, setLoadedKey] = React.useState("");
  const [refreshing, setRefreshing] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [selectedItem, setSelectedItem] = React.useState<AttendanceItem | null>(
    null
  );
  const [sheetOpen, setSheetOpen] = React.useState(false);

  const requestKey = `${allDates}|${dateFrom}|${dateTo}|${scope}|${coordinatorId}|${officerId}|${status}|${page}|${pageSize}`;
  const loading = loadedKey !== requestKey;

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

  const fetchAttendance = React.useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (allDates) {
        params.set("allDates", "true");
      } else {
        params.set("dateFrom", dateFrom);
        params.set("dateTo", dateTo);
      }
      params.set("scope", scope);
      if (coordinatorId !== "all" && (!isCoordinator || scope === "all")) {
        params.set("coordinatorId", coordinatorId);
      }
      if (officerId !== "all") {
        params.set("officerId", officerId);
      }
      if (status !== "all") {
        params.set("status", status);
      }
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));

      const res = await fetch(`/api/attendance?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(json.error || "Gagal memuat data absensi.");
        return;
      }
      setResp(json as AttendanceResponse);
      setErrorMessage(null);
    } catch {
      setErrorMessage("Koneksi terganggu saat memuat data absensi.");
    } finally {
      setLoadedKey(requestKey);
      setRefreshing(false);
    }
  }, [
    allDates,
    dateFrom,
    dateTo,
    scope,
    coordinatorId,
    isCoordinator,
    officerId,
    status,
    page,
    pageSize,
    requestKey,
  ]);

  const handleManualRefresh = React.useCallback(() => {
    setRefreshing(true);
    void fetchAttendance();
  }, [fetchAttendance]);

  React.useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const params = new URLSearchParams();
        if (allDates) {
          params.set("allDates", "true");
        } else {
          params.set("dateFrom", dateFrom);
          params.set("dateTo", dateTo);
        }
        params.set("scope", scope);
        if (coordinatorId !== "all" && (!isCoordinator || scope === "all")) {
          params.set("coordinatorId", coordinatorId);
        }
        if (officerId !== "all") {
          params.set("officerId", officerId);
        }
        if (status !== "all") {
          params.set("status", status);
        }
        params.set("page", String(page));
        params.set("pageSize", String(pageSize));

        const res = await fetch(`/api/attendance?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setErrorMessage(json.error || "Gagal memuat data absensi.");
          setLoadedKey(requestKey);
          return;
        }
        setResp(json as AttendanceResponse);
        setErrorMessage(null);
        setLoadedKey(requestKey);
      } catch {
        if (controller.signal.aborted) return;
        setErrorMessage("Koneksi terganggu saat memuat data absensi.");
        setLoadedKey(requestKey);
      }
    }
    void load();
    return () => controller.abort();
  }, [
    allDates,
    dateFrom,
    dateTo,
    scope,
    coordinatorId,
    isCoordinator,
    officerId,
    status,
    page,
    pageSize,
    requestKey,
  ]);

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

  const hasActiveFilter =
    allDates ||
    dateFrom !== todayWib ||
    dateTo !== todayWib ||
    coordinatorId !== "all" ||
    officerId !== "all" ||
    status !== "all" ||
    (isCoordinator && scope === "all");

  const items = resp?.data ?? [];
  const absentOfficers = resp?.absentOfficers ?? [];
  const pagination = resp?.pagination ?? {
    page: 1,
    pageSize,
    total: 0,
    totalPages: 1,
  };
  const summary = resp?.summary ?? {
    totalRecords: 0,
    stillOnDuty: 0,
    checkedOut: 0,
    absentCount: 0,
  };

  const startIdx =
    pagination.total === 0
      ? 0
      : (pagination.page - 1) * pagination.pageSize + 1;
  const endIdx = Math.min(
    pagination.page * pagination.pageSize,
    pagination.total
  );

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

  const STATUS_LABELS: Record<string, string> = {
    all: "Semua Status",
    hadir: "Hadir",
    belum_pulang: "Belum Pulang",
    tidak_absen: "Belum Absen",
  };

  function openDetail(item: AttendanceItem) {
    setSelectedItem(item);
    setSheetOpen(true);
  }

  return (
    <div className="space-y-4">
      {/* Header halaman */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[21px] font-semibold tracking-tight text-[#0F172A]">
            Absensi Petugas
          </h1>
          <p className="mt-0.5 text-[13px] text-[#475569]">
            Verifikasi kehadiran, foto selfie absen, jarak radius kantor, dan
            waktu server WIB.
          </p>
        </div>

        {/* Preset rentang cepat */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant={!allDates && dateFrom === todayWib && dateTo === todayWib ? "default" : "outline"}
            size="sm"
            onClick={() =>
              updateUrlParams({
                allDates: null,
                dateFrom: todayWib,
                dateTo: todayWib,
              })
            }
            className="h-8 text-[12px]"
          >
            Hari Ini
          </Button>
          <Button
            type="button"
            variant={
              !allDates &&
              dateFrom === shiftWibDate(todayWib, -6) &&
              dateTo === todayWib
                ? "default"
                : "outline"
            }
            size="sm"
            onClick={() =>
              updateUrlParams({
                allDates: null,
                dateFrom: shiftWibDate(todayWib, -6),
                dateTo: todayWib,
              })
            }
            className="h-8 text-[12px]"
          >
            7 Hari Terakhir
          </Button>
          <Button
            type="button"
            variant={allDates ? "default" : "outline"}
            size="sm"
            onClick={() =>
              updateUrlParams({
                allDates: "true",
                dateFrom: null,
                dateTo: null,
              })
            }
            className="h-8 text-[12px]"
          >
            Semua Tanggal
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Muat ulang data absensi"
            title="Muat ulang data absensi"
            onClick={handleManualRefresh}
            className="border-[#CBD5E1]"
          >
            <RefreshCw className={cn("size-3.5", (loading || refreshing) && "animate-spin")} />
          </Button>
        </div>
      </div>

      {/* Ringkasan KPI 4 kartu */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#475569]">
              Total Absen Masuk
            </span>
            <CalendarCheck className="size-4 text-[#1D4ED8]" />
          </div>
          <p className="mt-1.5 text-[22px] font-bold text-[#0F172A] tabular-nums">
            {summary.totalRecords.toLocaleString("id-ID")}
          </p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#475569]">
              Sedang Bertugas
            </span>
            <Clock className="size-4 text-[#D97706]" />
          </div>
          <p className="mt-1.5 text-[22px] font-bold text-[#0F172A] tabular-nums">
            {summary.stillOnDuty.toLocaleString("id-ID")}
          </p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#475569]">
              Sudah Pulang
            </span>
            <UserCheck className="size-4 text-[#16A34A]" />
          </div>
          <p className="mt-1.5 text-[22px] font-bold text-[#0F172A] tabular-nums">
            {summary.checkedOut.toLocaleString("id-ID")}
          </p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#475569]">
              Belum Absen {resp?.singleDate ? `(${resp.singleDate})` : ""}
            </span>
            <UserX className="size-4 text-[#DC2626]" />
          </div>
          <p className="mt-1.5 text-[22px] font-bold text-[#0F172A] tabular-nums">
            {resp?.singleDate
              ? summary.absentCount.toLocaleString("id-ID")
              : "—"}
          </p>
        </div>
      </div>

      {/* Bar Filter */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2.5">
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
                updateUrlParams({
                  allDates: null,
                  dateFrom: e.target.value || todayWib,
                  dateTo:
                    dateTo && e.target.value && e.target.value > dateTo
                      ? e.target.value
                      : dateTo || e.target.value || todayWib,
                })
              }
              className="h-9 w-[142px] border-[#CBD5E1] text-[13px]"
            />
            <span className="text-[12px] text-[#64748B]">s.d.</span>
            <Input
              type="date"
              aria-label="Tanggal akhir WIB"
              value={dateTo}
              onChange={(e) =>
                updateUrlParams({
                  allDates: null,
                  dateTo: e.target.value || todayWib,
                  dateFrom:
                    dateFrom && e.target.value && e.target.value < dateFrom
                      ? e.target.value
                      : dateFrom || e.target.value || todayWib,
                })
              }
              className="h-9 w-[142px] border-[#CBD5E1] text-[13px]"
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
                className="h-9 min-w-[175px] border-[#CBD5E1] text-[13px]"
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
              className="h-9 min-w-[165px] border-[#CBD5E1] text-[13px]"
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

          <Select
            value={status}
            onValueChange={(val) => updateUrlParams({ status: val ?? "all" })}
          >
            <SelectTrigger
              aria-label="Filter status absensi"
              className="h-9 min-w-[145px] border-[#CBD5E1] text-[13px]"
            >
              <SelectValue>{STATUS_LABELS[status] ?? "Semua Status"}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Status</SelectItem>
              <SelectItem value="hadir">Hadir</SelectItem>
              <SelectItem value="belum_pulang">Belum Pulang</SelectItem>
              <SelectItem value="tidak_absen">Belum Absen</SelectItem>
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

      {/* Tabel Utama Absensi */}
      {status !== "tidak_absen" ? (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-[#F8FAFC]">
                <TableRow className="border-b border-[#E2E8F0] text-[12px] font-semibold text-[#475569]">
                  <TableHead className="px-3 py-2.5">Tanggal WIB</TableHead>
                  <TableHead className="px-3 py-2.5">Nama Petugas</TableHead>
                  <TableHead className="px-3 py-2.5">Koordinator</TableHead>
                  <TableHead className="px-3 py-2.5">Kantor</TableHead>
                  <TableHead className="px-3 py-2.5">Jam Masuk WIB</TableHead>
                  <TableHead className="px-3 py-2.5">Jam Pulang WIB</TableHead>
                  <TableHead className="px-3 py-2.5 text-right">
                    Jarak Kantor
                  </TableHead>
                  <TableHead className="px-3 py-2.5">Status</TableHead>
                  <TableHead className="px-3 py-2.5 text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-[13px]">
                {loading ? (
                  Array.from({ length: 5 }).map((_, idx) => (
                    <TableRow key={idx}>
                      <TableCell colSpan={9} className="px-3 py-2.5">
                        <Skeleton className="h-7 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : items.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={9}
                      className="px-4 py-10 text-center text-[#64748B]"
                    >
                      <CalendarCheck className="mx-auto mb-2 size-6 text-[#94A3B8]" />
                      <p className="font-medium text-[#334155]">
                        Belum ada data absensi untuk filter yang dipilih
                      </p>
                      <p className="mt-1 text-[12px]">
                        Coba pilih &quot;Semua Tanggal&quot; atau rentang tanggal lain.
                      </p>
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((row) => {
                    const isNearRadius =
                      !row.isOutsideRadius &&
                      row.distanceM >= row.officeRadiusM * 0.8;
                    return (
                      <TableRow
                        key={row.id}
                        onClick={() => openDetail(row)}
                        className="cursor-pointer border-b border-[#F1F5F9] hover:bg-[#F8FAFC]"
                      >
                        <TableCell className="px-3 py-2 font-mono text-[12px] text-[#334155]">
                          {row.workDate}
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          <div className="font-medium text-[#0F172A]">
                            {row.officerName}
                          </div>
                          <div className="font-mono text-[11px] text-[#64748B]">
                            @{row.officerUsername}
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-2 text-[#475569]">
                          {row.coordinatorName ?? "—"}
                        </TableCell>
                        <TableCell className="max-w-[200px] truncate px-3 py-2 text-[#475569]">
                          {row.officeName ?? "—"}
                        </TableCell>
                        <TableCell className="px-3 py-2 whitespace-nowrap text-[#0F172A] tabular-nums">
                          {formatWibCompact(row.checkInAt)}
                        </TableCell>
                        <TableCell className="px-3 py-2 whitespace-nowrap text-[#475569] tabular-nums">
                          {row.checkOutAt
                            ? formatWibCompact(row.checkOutAt)
                            : "—"}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                          <span
                            className={cn(
                              "font-medium",
                              row.isOutsideRadius
                                ? "text-[#991B1B]"
                                : isNearRadius
                                  ? "text-[#92400E]"
                                  : "text-[#0F172A]"
                            )}
                          >
                            {row.distanceM.toLocaleString("id-ID", {
                              maximumFractionDigits: 2,
                            })}{" "}
                            m
                          </span>
                          <span className="ml-1 text-[11px] text-[#64748B]">
                            / {row.officeRadiusM} m
                          </span>
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            {row.attendanceStatus === "sudah_pulang" ? (
                              <StatusBadge label="Sudah Pulang" tone="success" />
                            ) : (
                              <StatusBadge label="Belum Pulang" tone="warning" />
                            )}
                            {!row.canViewPhoto ? (
                              <span
                                title="Foto absen khusus Koordinator tim terkait"
                                className="text-[#64748B]"
                              >
                                <Lock className="size-3.5" />
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDetail(row);
                            }}
                            className="h-8 gap-1 border-[#CBD5E1] text-[12px]"
                          >
                            <Eye className="size-3.5" />
                            Detail
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-[12px] text-[#475569]">
            <span className="tabular-nums">
              Menampilkan {startIdx}–{endIdx} dari{" "}
              {pagination.total.toLocaleString("id-ID")} data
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
      ) : null}

      {/* Bagian ringkas petugas yang Belum Absen pada tanggal tunggal */}
      {resp?.singleDate ? (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
            <div className="flex items-center gap-2">
              <UserX className="size-4 text-[#DC2626]" />
              <h2 className="text-[14px] font-semibold text-[#0F172A]">
                Petugas Aktif Belum Absen ({resp.singleDate} WIB)
              </h2>
            </div>
            <StatusBadge
              label={`${absentOfficers.length} petugas`}
              tone={absentOfficers.length > 0 ? "danger" : "success"}
            />
          </div>

          {absentOfficers.length === 0 ? (
            <div className="px-4 py-5 text-[13px] text-[#166534]">
              Seluruh petugas aktif dalam cakupan ini sudah melakukan absen masuk
              pada {resp.singleDate} WIB.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-[#F8FAFC]">
                  <TableRow className="border-b border-[#E2E8F0] text-[12px] font-semibold text-[#475569]">
                    <TableHead className="px-3 py-2">Nama Petugas</TableHead>
                    <TableHead className="px-3 py-2">Username</TableHead>
                    <TableHead className="px-3 py-2">Koordinator</TableHead>
                    <TableHead className="px-3 py-2">Kantor</TableHead>
                    <TableHead className="px-3 py-2">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="text-[13px]">
                  {absentOfficers.map((off) => (
                    <TableRow
                      key={off.officerId}
                      className="border-b border-[#F1F5F9]"
                    >
                      <TableCell className="px-3 py-2 font-medium text-[#0F172A]">
                        {off.officerName}
                      </TableCell>
                      <TableCell className="px-3 py-2 font-mono text-[12px] text-[#64748B]">
                        @{off.officerUsername}
                      </TableCell>
                      <TableCell className="px-3 py-2 text-[#475569]">
                        {off.coordinatorName ?? "—"}
                      </TableCell>
                      <TableCell className="px-3 py-2 text-[#475569]">
                        {off.officeName ?? "—"}
                      </TableCell>
                      <TableCell className="px-3 py-2">
                        <StatusBadge label="Belum Absen" tone="danger" />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      ) : null}

      {/* Sheet Verifikasi Absen */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent
          side="right"
          className="w-full overflow-y-auto p-0 sm:max-w-lg"
        >
          {selectedItem ? (
            <>
              <SheetHeader className="border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-4">
                <SheetTitle className="text-[16px] font-semibold text-[#0F172A]">
                  Verifikasi Absensi — {selectedItem.officerName}
                </SheetTitle>
                <SheetDescription className="text-[12px] text-[#475569]">
                  Tanggal kerja {selectedItem.workDate} WIB • @
                  {selectedItem.officerUsername}
                </SheetDescription>
              </SheetHeader>

              <div className="space-y-4 p-5 text-[13px]">
                {/* Pratinjau Foto Selfie Absen */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#475569]">
                    <Camera className="size-3.5" />
                    Foto Selfie Absen Masuk
                  </div>
                  {selectedItem.canViewPhoto && selectedItem.photoUrl ? (
                    <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={selectedItem.photoUrl}
                        alt={`Foto absensi ${selectedItem.officerName}`}
                        className="max-h-[300px] w-full object-contain bg-[#0F172A]/5"
                      />
                    </div>
                  ) : (
                    <div className="flex items-start gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-[12px] text-[#475569]">
                      <Lock className="mt-0.5 size-4 shrink-0 text-[#64748B]" />
                      <div>
                        <p className="font-semibold text-[#0F172A]">
                          Pratinjau foto dibatasi
                        </p>
                        <p className="mt-0.5">
                          Sesuai kebijakan privasi tim, foto selfie absensi
                          petugas tim koordinator lain tidak ditampilkan. Hanya
                          Koordinator tim terkait, Admin, atau Superuser yang
                          dapat mengakses berkas foto ini.
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Verifikasi Waktu Server & Radius */}
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                  <h3 className="mb-3 flex items-center gap-1.5 text-[13px] font-semibold text-[#0F172A]">
                    <Building2 className="size-4 text-[#1D4ED8]" />
                    Verifikasi Radius &amp; Waktu Server (WIB)
                  </h3>
                  <dl className="grid grid-cols-1 gap-2.5 text-[12px] sm:grid-cols-2">
                    <div>
                      <dt className="text-[#64748B]">Jam Masuk (WIB)</dt>
                      <dd className="mt-0.5 font-medium text-[#0F172A] tabular-nums">
                        {formatWibDateTime(selectedItem.checkInAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#64748B]">Jam Pulang (WIB)</dt>
                      <dd className="mt-0.5 font-medium text-[#0F172A] tabular-nums">
                        {selectedItem.checkOutAt
                          ? formatWibDateTime(selectedItem.checkOutAt)
                          : "Belum absen pulang"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#64748B]">Jarak ke Kantor</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums">
                        <span
                          className={
                            selectedItem.isOutsideRadius
                              ? "text-[#991B1B]"
                              : "text-[#166534]"
                          }
                        >
                          {selectedItem.distanceM.toLocaleString("id-ID", {
                            maximumFractionDigits: 2,
                          })}{" "}
                          m
                        </span>{" "}
                        <span className="font-normal text-[#64748B]">
                          (batas {selectedItem.officeRadiusM} m)
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#64748B]">Kantor Absensi</dt>
                      <dd className="mt-0.5 font-medium text-[#0F172A]">
                        {selectedItem.officeName ?? "—"}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-[#64748B]">Koordinat Absen</dt>
                      <dd className="mt-0.5 font-mono text-[12px] text-[#0F172A]">
                        {formatCoordinate(
                          selectedItem.latitude,
                          selectedItem.longitude
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#64748B]">Koordinator</dt>
                      <dd className="mt-0.5 font-medium text-[#0F172A]">
                        {selectedItem.coordinatorName ?? "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#64748B]">Status Validasi</dt>
                      <dd className="mt-0.5">
                        {selectedItem.isOutsideRadius ? (
                          <StatusBadge label="Luar Radius" tone="danger" />
                        ) : (
                          <StatusBadge label="Valid dalam Radius" tone="success" />
                        )}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Ringkasan Tracking Hari Itu */}
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                  <h3 className="mb-2.5 flex items-center gap-1.5 text-[13px] font-semibold text-[#0F172A]">
                    <MapPin className="size-4 text-[#0F766E]" />
                    Ringkasan Tracking Hari Ini
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5 text-[12px]">
                    <div>
                      <span className="text-[#64748B]">Total Titik Rute</span>
                      <p className="mt-0.5 font-semibold text-[#0F172A] tabular-nums">
                        {selectedItem.locationPointCount} titik
                      </p>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Anomali Hari Ini</span>
                      <p className="mt-0.5 flex items-center gap-1 font-semibold text-[#0F172A] tabular-nums">
                        {selectedItem.anomaliesCount > 0 ? (
                          <>
                            <AlertTriangle className="size-3.5 text-[#D97706]" />
                            {selectedItem.anomaliesCount} temuan
                          </>
                        ) : (
                          "0 temuan"
                        )}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Titik Pertama</span>
                      <p className="mt-0.5 text-[#0F172A] tabular-nums">
                        {selectedItem.firstPointAt
                          ? formatWibCompact(selectedItem.firstPointAt)
                          : "—"}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Titik Terakhir</span>
                      <p className="mt-0.5 text-[#0F172A] tabular-nums">
                        {selectedItem.lastPointAt
                          ? formatWibCompact(selectedItem.lastPointAt)
                          : "—"}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link
                      href={`/peta?date=${selectedItem.workDate}&officerId=${selectedItem.officerId}${
                        isCoordinator && !selectedItem.isOwnedByTeam
                          ? "&scope=all"
                          : ""
                      }`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12px] font-medium text-[#0F172A] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]"
                    >
                      <MapPin className="size-3.5" />
                      Buka Rute di Peta
                    </Link>
                    <Link
                      href={`/anomali?dateFrom=${selectedItem.workDate}&dateTo=${selectedItem.workDate}&officerId=${selectedItem.officerId}${
                        isCoordinator && !selectedItem.isOwnedByTeam
                          ? "&scope=all"
                          : ""
                      }`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12px] font-medium text-[#0F172A] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]"
                    >
                      <AlertTriangle className="size-3.5" />
                      Lihat Anomali
                    </Link>
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
