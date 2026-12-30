"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  MapPin,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DashboardPayload, DashboardScope } from "@/lib/dashboard/queries";
import {
  formatPercentId,
  formatPeriodLabel,
  formatRupiah,
  formatWibTimeOnly,
} from "@/lib/format";
import { formatWibDateTime } from "@/lib/time";
import {
  AnomalyTypeBadge,
  RoleBadge,
  StatusBadge,
} from "@/components/domain/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

interface DashboardClientProps {
  initialData: DashboardPayload;
  userName: string;
  forbiddenNotice?: boolean;
}

const emptySubscribe = () => () => {};

function useIsHydrated(): boolean {
  return React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

function formatCompactRupiahAxis(value: number): string {
  if (value >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toFixed(1).replace(".", ",")} M`;
  }
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(".", ",")} Jt`;
  }
  if (value >= 1_000) {
    return `${Math.round(value / 1_000)} Rb`;
  }
  return String(value);
}

export function DashboardClient({
  initialData,
  userName,
  forbiddenNotice = false,
}: DashboardClientProps) {
  const isHydrated = useIsHydrated();
  const [data, setData] = React.useState<DashboardPayload>(initialData);

  const [period, setPeriod] = React.useState<string>(
    initialData.filters.applied.period
  );
  const [scope, setScope] = React.useState<DashboardScope>(
    initialData.filters.applied.scope
  );
  const [coordinatorId, setCoordinatorId] = React.useState<string>(
    initialData.filters.applied.scope === "mine"
      ? "all"
      : initialData.filters.applied.coordinatorId
        ? String(initialData.filters.applied.coordinatorId)
        : "all"
  );
  const [dateFrom, setDateFrom] = React.useState<string>(
    initialData.filters.applied.dateFrom ?? ""
  );
  const [dateTo, setDateTo] = React.useState<string>(
    initialData.filters.applied.dateTo ?? ""
  );
  const [barMetric, setBarMetric] = React.useState<"pelanggan" | "rupiah">(
    "pelanggan"
  );

  const [loading, setLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const isCoordinator = data.meta.currentUserRole === "koordinator";

  const queryString = React.useMemo(() => {
    const params = new URLSearchParams();
    if (period) params.set("period", period);
    if (isCoordinator) {
      params.set("scope", scope);
    }
    if (
      (!isCoordinator || scope === "all") &&
      coordinatorId !== "all"
    ) {
      params.set("coordinatorId", coordinatorId);
    }
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    return params.toString();
  }, [coordinatorId, dateFrom, dateTo, isCoordinator, period, scope]);

  const initialQueryRef = React.useRef(queryString);
  const activeAbortRef = React.useRef<AbortController | null>(null);

  const fetchDashboard = React.useCallback(async (qs: string) => {
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;
    setLoading(true);
    try {
      const res = await fetch(`/api/dashboard?${qs}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const json = await res.json().catch(() => ({}));
      if (controller.signal.aborted) return;

      if (!res.ok) {
        setErrorMessage(
          typeof json.error === "string"
            ? json.error
            : "Gagal memuat data dashboard."
        );
        return;
      }

      setErrorMessage(null);
      if (json.data) {
        setData(json.data as DashboardPayload);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error(err);
      setErrorMessage("Tidak dapat terhubung ke server.");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    if (queryString === initialQueryRef.current) {
      initialQueryRef.current = "__hydrated__";
      return;
    }
    void fetchDashboard(queryString);
  }, [fetchDashboard, queryString]);

  const defaultPeriod =
    data.filters.availablePeriods.length > 0
      ? data.filters.availablePeriods[0]
      : "all";

  const hasCustomFilter =
    period !== defaultPeriod ||
    (isCoordinator && scope !== "mine") ||
    coordinatorId !== "all" ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  function handleResetFilters() {
    setPeriod(defaultPeriod);
    setScope(isCoordinator ? "mine" : "all");
    setCoordinatorId("all");
    setDateFrom("");
    setDateTo("");
  }

  const pdfSummaryHref = `/api/pdf/summary?${queryString}`;

  const selectedCoordinatorLabel =
    coordinatorId === "all"
      ? "Semua Koordinator"
      : data.filters.coordinators.find((c) => String(c.id) === coordinatorId)
          ?.name ?? "Semua Koordinator";

  const barChartData = React.useMemo(() => {
    return data.stageComparison.map((row) =>
      barMetric === "pelanggan"
        ? {
            name: row.label,
            "Total Pelanggan": row.totalPelanggan,
            "Sudah Dikunjungi": row.sudahDikunjungi,
            Lunas: row.lunas,
          }
        : {
            name: row.label,
            "Total Tunggakan": row.totalRupiah,
            "Rupiah Lunas": row.rupiahLunas,
          }
    );
  }, [barMetric, data.stageComparison]);

  const activeDonutSlices = React.useMemo(() => {
    return data.statusDistribution.filter((s) => s.count > 0);
  }, [data.statusDistribution]);

  const { kpi, operationalMetrics } = data;

  return (
    <div className="space-y-5">
      {/* Header halaman + tombol aksi utama */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[21px] font-semibold tracking-tight text-[#0F172A]">
              Dashboard Monitoring Penagihan
            </h1>
            <RoleBadge role={data.meta.currentUserRole} />
          </div>
          <p className="mt-0.5 text-[13px] text-[#475569]">
            Halo, <span className="font-medium text-[#0F172A]">{userName}</span>.
            Ringkasan progres Pratul/TUL, realisasi kunjungan, dan pengawasan lapangan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[12px] text-[#475569] tabular-nums">
            <span className="size-1.5 rounded-full bg-[#16A34A]" />
            Diperbarui {formatWibTimeOnly(data.meta.generatedAt)}
          </span>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchDashboard(queryString)}
            disabled={loading}
            aria-label="Muat ulang data dashboard"
            title="Muat ulang data dashboard"
            className="h-9 gap-1.5 border-[#CBD5E1] bg-white text-[13px] text-[#334155]"
          >
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
            Segarkan
          </Button>

          <a
            href={pdfSummaryHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#1E40AF]"
          >
            <FileDown className="size-4" />
            Unduh Laporan PDF
          </a>
        </div>
      </div>

      {forbiddenNotice ? (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-[13px] text-[#92400E]"
        >
          <AlertCircle className="size-4 shrink-0 text-[#D97706]" />
          <span>
            Anda tidak memiliki izin untuk membuka halaman tersebut. Hubungi
            Admin atau Superuser jika memerlukan akses tambahan.
          </span>
        </div>
      ) : null}

      {/* Bar Filter Dashboard */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {/* Filter Periode BL Akhir */}
        <Select value={period} onValueChange={(v) => setPeriod(v ?? "all")}>
          <SelectTrigger
            aria-label="Filter Periode BL Akhir"
            className="h-9 w-[175px] border-[#CBD5E1] bg-white text-[13px]"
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
            {data.filters.availablePeriods.map((p) => (
              <SelectItem key={p} value={p}>
                {p} ({formatPeriodLabel(p)})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Toggle Scope khusus Koordinator */}
        {isCoordinator ? (
          <div
            role="group"
            aria-label="Cakupan tim"
            className="inline-flex h-9 items-center rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-0.5"
          >
            <button
              type="button"
              onClick={() => {
                setScope("mine");
                setCoordinatorId("all");
              }}
              className={`h-full rounded-md px-3 text-[12.5px] font-medium transition-colors ${
                scope === "mine"
                  ? "bg-white text-[#1D4ED8] shadow-xs"
                  : "text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              Tim Saya
            </button>
            <button
              type="button"
              onClick={() => setScope("all")}
              className={`h-full rounded-md px-3 text-[12.5px] font-medium transition-colors ${
                scope === "all"
                  ? "bg-white text-[#1D4ED8] shadow-xs"
                  : "text-[#475569] hover:text-[#0F172A]"
              }`}
            >
              Semua Tim
            </button>
          </div>
        ) : null}

        {/* Filter Koordinator (untuk Admin/Superuser, atau Koordinator saat scope=all) */}
        {!isCoordinator || scope === "all" ? (
          <Select
            value={coordinatorId}
            onValueChange={(v) => setCoordinatorId(v ?? "all")}
          >
            <SelectTrigger
              aria-label="Filter Koordinator"
              className="h-9 w-[215px] border-[#CBD5E1] bg-white text-[13px]"
            >
              <SelectValue>{() => selectedCoordinatorLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Koordinator</SelectItem>
              {data.filters.coordinators.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        {/* Rentang tanggal WIB opsional untuk bukti, kehadiran & anomali */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1">
          <span className="text-[12px] font-medium text-[#475569]">
            Aktivitas (WIB):
          </span>
          <Input
            type="date"
            aria-label="Tanggal mulai aktivitas WIB"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="h-7 w-[136px] border-[#CBD5E1] bg-white px-2 text-[12px]"
          />
          <span className="text-[12px] text-[#64748B]">s.d.</span>
          <Input
            type="date"
            aria-label="Tanggal akhir aktivitas WIB"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="h-7 w-[136px] border-[#CBD5E1] bg-white px-2 text-[12px]"
          />
        </div>

        {hasCustomFilter ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleResetFilters}
            className="h-9 gap-1.5 text-[13px] text-[#475569] hover:text-[#0F172A]"
          >
            <RotateCcw className="size-3.5" />
            Reset filter
          </Button>
        ) : null}
      </div>

      {/* Error banner */}
      {errorMessage ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#991B1B]">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0 text-[#DC2626]" />
            <span>{errorMessage}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchDashboard(queryString)}
            className="h-8 border-[#FECACA] bg-white text-[#991B1B]"
          >
            Coba lagi
          </Button>
        </div>
      ) : null}

      {/* Baris 1: 4 Kartu KPI */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <CardContent className="p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-[#475569]">
                  Total Pelanggan
                </p>
                <p className="mt-1.5 text-[26px] leading-tight font-bold tracking-tight text-[#0F172A] tabular-nums">
                  {kpi.totalPelanggan.toLocaleString("id-ID")}
                </p>
                <p className="mt-1 text-[12px] text-[#64748B] tabular-nums">
                  Pratul{" "}
                  {(data.stageComparison[0]?.totalPelanggan ?? 0).toLocaleString(
                    "id-ID"
                  )}{" "}
                  • TUL{" "}
                  {(data.stageComparison[1]?.totalPelanggan ?? 0).toLocaleString(
                    "id-ID"
                  )}
                </p>
              </div>
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF]">
                <Users className="size-5 text-[#1D4ED8]" strokeWidth={1.75} />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <CardContent className="p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-[#475569]">
                  Total Tunggakan
                </p>
                <p
                  className="mt-1.5 truncate text-[22px] leading-tight font-bold tracking-tight text-[#0F172A] tabular-nums"
                  title={formatRupiah(kpi.totalRupiahTunggakan)}
                >
                  {formatRupiah(kpi.totalRupiahTunggakan)}
                </p>
                <p className="mt-1 text-[12px] text-[#64748B] tabular-nums">
                  Periode:{" "}
                  {data.filters.applied.period === "all"
                    ? "Semua"
                    : formatPeriodLabel(data.filters.applied.period)}
                </p>
              </div>
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#FFFBEB]">
                <Banknote className="size-5 text-[#D97706]" strokeWidth={1.75} />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <CardContent className="p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-[#475569]">
                  Sudah Dikunjungi
                </p>
                <p className="mt-1.5 text-[26px] leading-tight font-bold tracking-tight text-[#0F172A] tabular-nums">
                  {kpi.sudahDikunjungi.toLocaleString("id-ID")}
                </p>
                <p className="mt-1 text-[12px] text-[#475569] tabular-nums">
                  <span className="font-semibold text-[#0F766E]">
                    {formatPercentId(kpi.persenDikunjungi)}
                  </span>{" "}
                  realisasi • {kpi.belumDikunjungi.toLocaleString("id-ID")} belum
                </p>
              </div>
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#F0FDFA]">
                <ClipboardCheck
                  className="size-5 text-[#0F766E]"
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
                <p className="text-[12px] font-medium text-[#475569]">Lunas</p>
                <p className="mt-1.5 text-[26px] leading-tight font-bold tracking-tight text-[#0F172A] tabular-nums">
                  {kpi.lunas.toLocaleString("id-ID")}
                </p>
                <p
                  className="mt-1 truncate text-[12px] text-[#166534] tabular-nums"
                  title={`${formatRupiah(kpi.rupiahLunas)} (${formatPercentId(kpi.persenRupiahLunas)} dari total tunggakan)`}
                >
                  {formatRupiah(kpi.rupiahLunas)} (
                  {formatPercentId(kpi.persenRupiahLunas)})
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
      </div>

      {/* Baris Ringkas Kualitas Data & Indikator Operasional */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-[12.5px]">
          <span className="inline-flex items-center gap-2 text-[#475569]">
            <ShieldCheck className="size-4 text-[#16A34A]" />
            Bukti valid ≤ {operationalMetrics.evidenceRadiusM} m
          </span>
          <span className="font-semibold text-[#0F172A] tabular-nums">
            {operationalMetrics.validEvidencePct !== null
              ? `${formatPercentId(operationalMetrics.validEvidencePct)} (${operationalMetrics.validEvidenceCount}/${operationalMetrics.totalReportsWithPhoto})`
              : "Belum ada foto"}
          </span>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-[12.5px]">
          <span className="inline-flex items-center gap-2 text-[#475569]">
            <MapPin className="size-4 text-[#2563EB]" />
            Cakupan titik koordinat
          </span>
          <span className="font-semibold text-[#0F172A] tabular-nums">
            {formatPercentId(operationalMetrics.coordinateCoveragePct)} (
            {operationalMetrics.coordinateCoverageCount.toLocaleString("id-ID")})
          </span>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-[12.5px]">
          <span className="inline-flex items-center gap-2 text-[#475569]">
            <UserCheck className="size-4 text-[#0F766E]" />
            Kehadiran ({operationalMetrics.attendanceDateLabel})
          </span>
          <span className="font-semibold text-[#0F172A] tabular-nums">
            {operationalMetrics.attendanceCheckedInCount} /{" "}
            {operationalMetrics.activeOfficersCount} petugas
          </span>
        </div>

        <Link
          href="/anomali"
          className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-[12.5px] transition-colors hover:border-[#BFDBFE] hover:bg-[#F8FAFC]"
        >
          <span className="inline-flex items-center gap-2 text-[#475569]">
            <AlertTriangle className="size-4 text-[#D97706]" />
            Anomali belum ditangani
          </span>
          <span
            className={`font-semibold tabular-nums ${
              operationalMetrics.unhandledAnomaliesCount > 0
                ? "text-[#991B1B]"
                : "text-[#166534]"
            }`}
          >
            {operationalMetrics.unhandledAnomaliesCount.toLocaleString("id-ID")}{" "}
            / {operationalMetrics.totalAnomaliesCount.toLocaleString("id-ID")}
          </span>
        </Link>
      </div>

      {/* Baris 2: Grafik Pratul vs TUL (2/3) + Donut Status Lapangan (1/3) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Grafik Pratul vs TUL */}
        <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-8">
          <CardHeader className="flex flex-col gap-2 border-b border-[#E2E8F0] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-[15px] font-semibold text-[#0F172A]">
                Perbandingan Pratul vs TUL
              </CardTitle>
              <p className="text-[12px] text-[#64748B]">
                Distribusi beban pelanggan, kunjungan lapangan, dan realisasi lunas per tahap
              </p>
            </div>
            <div
              role="group"
              aria-label="Metrik grafik Pratul vs TUL"
              className="inline-flex h-8 items-center rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-0.5"
            >
              <button
                type="button"
                onClick={() => setBarMetric("pelanggan")}
                className={`h-full rounded-md px-2.5 text-[12px] font-medium transition-colors ${
                  barMetric === "pelanggan"
                    ? "bg-white text-[#1D4ED8] shadow-xs"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                Jumlah Pelanggan
              </button>
              <button
                type="button"
                onClick={() => setBarMetric("rupiah")}
                className={`h-full rounded-md px-2.5 text-[12px] font-medium transition-colors ${
                  barMetric === "rupiah"
                    ? "bg-white text-[#1D4ED8] shadow-xs"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                Nominal Rupiah
              </button>
            </div>
          </CardHeader>

          <CardContent className="space-y-4 p-5">
            <div className="h-[260px] w-full">
              {isHydrated ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={barChartData}
                    margin={{ top: 8, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid
                      stroke="#E2E8F0"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: "#475569", fontSize: 12 }}
                      axisLine={{ stroke: "#CBD5E1" }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: "#64748B", fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(val: number) =>
                        barMetric === "rupiah"
                          ? formatCompactRupiahAxis(val)
                          : val.toLocaleString("id-ID")
                      }
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#FFFFFF",
                        border: "1px solid #CBD5E1",
                        borderRadius: "8px",
                        fontSize: "12px",
                        color: "#0F172A",
                      }}
                      formatter={(value) => {
                        const num = Number(value ?? 0);
                        return barMetric === "rupiah"
                          ? formatRupiah(num)
                          : `${num.toLocaleString("id-ID")} pelanggan`;
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    {barMetric === "pelanggan" ? (
                      <>
                        <Bar
                          dataKey="Total Pelanggan"
                          fill="#2563EB"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={56}
                        />
                        <Bar
                          dataKey="Sudah Dikunjungi"
                          fill="#0F766E"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={56}
                        />
                        <Bar
                          dataKey="Lunas"
                          fill="#16A34A"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={56}
                        />
                      </>
                    ) : (
                      <>
                        <Bar
                          dataKey="Total Tunggakan"
                          fill="#D97706"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={64}
                        />
                        <Bar
                          dataKey="Rupiah Lunas"
                          fill="#16A34A"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={64}
                        />
                      </>
                    )}
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <Skeleton className="h-full w-full rounded-lg" />
              )}
            </div>

            {/* Ringkasan numerik Pratul vs TUL */}
            <div className="grid grid-cols-1 gap-3 border-t border-[#E2E8F0] pt-4 sm:grid-cols-2">
              {data.stageComparison.map((row) => (
                <div
                  key={row.stage}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3"
                >
                  <div className="flex items-center justify-between">
                    <StatusBadge
                      label={row.label}
                      tone={row.stage === "pratul" ? "warning" : "info"}
                    />
                    <span className="text-[12px] font-semibold text-[#0F172A] tabular-nums">
                      {row.totalPelanggan.toLocaleString("id-ID")} pelanggan
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-[11.5px]">
                    <div>
                      <p className="text-[#64748B]">Tunggakan</p>
                      <p
                        className="truncate font-semibold text-[#0F172A] tabular-nums"
                        title={formatRupiah(row.totalRupiah)}
                      >
                        {formatRupiah(row.totalRupiah)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[#64748B]">Dikunjungi</p>
                      <p className="font-semibold text-[#0F766E] tabular-nums">
                        {row.sudahDikunjungi.toLocaleString("id-ID")} (
                        {formatPercentId(row.persenDikunjungi)})
                      </p>
                    </div>
                    <div>
                      <p className="text-[#64748B]">Lunas</p>
                      <p className="font-semibold text-[#166534] tabular-nums">
                        {row.lunas.toLocaleString("id-ID")}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Donut Chart Proporsi Status Lapangan */}
        <Card className="rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-4">
          <CardHeader className="border-b border-[#E2E8F0] px-5 py-3.5">
            <CardTitle className="text-[15px] font-semibold text-[#0F172A]">
              Proporsi Status Lapangan
            </CardTitle>
            <p className="text-[12px] text-[#64748B] tabular-nums">
              Berdasarkan laporan terbaru • Total{" "}
              {kpi.totalPelanggan.toLocaleString("id-ID")} tunggakan
            </p>
          </CardHeader>
          <CardContent className="space-y-3 p-5">
            <div className="h-[200px] w-full">
              {!isHydrated ? (
                <Skeleton className="h-full w-full rounded-lg" />
              ) : activeDonutSlices.length === 0 ? (
                <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] text-[12px] text-[#64748B]">
                  Belum ada data untuk ditampilkan
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={activeDonutSlices}
                      dataKey="count"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={54}
                      outerRadius={82}
                      paddingAngle={activeDonutSlices.length > 1 ? 2 : 0}
                    >
                      {activeDonutSlices.map((slice) => (
                        <Cell key={slice.key} fill={slice.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#FFFFFF",
                        border: "1px solid #CBD5E1",
                        borderRadius: "8px",
                        fontSize: "12px",
                        color: "#0F172A",
                      }}
                      formatter={(value) =>
                        `${Number(value ?? 0).toLocaleString("id-ID")} pelanggan`
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* Daftar legenda status */}
            <div className="space-y-1.5 border-t border-[#E2E8F0] pt-3">
              {data.statusDistribution.map((slice) => (
                <div
                  key={slice.key}
                  className="flex items-center justify-between gap-2 text-[12px]"
                >
                  <span className="flex min-w-0 items-center gap-2 text-[#334155]">
                    <span
                      className="size-2.5 shrink-0 rounded-xs"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="truncate">{slice.label}</span>
                  </span>
                  <span className="shrink-0 font-medium text-[#0F172A] tabular-nums">
                    {slice.count.toLocaleString("id-ID")}{" "}
                    <span className="text-[#64748B]">
                      ({formatPercentId(slice.percentage)})
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Baris 3: Kinerja Koordinator & Petugas (kiri 7) + Anomali Terbaru (kanan 5) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          {/* Tabel Kinerja per Koordinator */}
          <Card className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <CardHeader className="border-b border-[#E2E8F0] px-5 py-3.5">
              <CardTitle className="text-[15px] font-semibold text-[#0F172A]">
                Kinerja per Koordinator
              </CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F8FAFC]">
                    <TableHead className="h-9 px-4 text-[12px] font-semibold text-[#475569]">
                      Koordinator
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                      Pelanggan
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                      Total Tunggakan
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-[12px] font-semibold text-[#475569]">
                      Dikunjungi
                    </TableHead>
                    <TableHead className="h-9 px-4 text-right text-[12px] font-semibold text-[#475569]">
                      Lunas
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.coordinatorPerformance.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-8 text-center text-[13px] text-[#64748B]"
                      >
                        Belum ada data kinerja koordinator untuk filter ini.
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.coordinatorPerformance.map((row) => (
                      <TableRow
                        key={row.coordinatorId ?? "none"}
                        className="h-10 border-b border-[#F1F5F9] text-[13px] hover:bg-[#F8FAFC]/80"
                      >
                        <TableCell className="px-4">
                          <div className="font-medium text-[#0F172A]">
                            {row.coordinatorName}
                          </div>
                          <div className="text-[11px] text-[#64748B] tabular-nums">
                            {row.officerCount} petugas • Pratul{" "}
                            {row.pratulCount.toLocaleString("id-ID")} • TUL{" "}
                            {row.tulCount.toLocaleString("id-ID")}
                          </div>
                        </TableCell>
                        <TableCell className="px-3 text-right font-medium text-[#0F172A] tabular-nums">
                          {row.totalPelanggan.toLocaleString("id-ID")}
                        </TableCell>
                        <TableCell className="px-3 text-right font-medium text-[#0F172A] tabular-nums">
                          {formatRupiah(row.totalRupiah)}
                        </TableCell>
                        <TableCell className="px-3 text-right tabular-nums">
                          <span className="font-medium text-[#0F766E]">
                            {row.sudahDikunjungi.toLocaleString("id-ID")}
                          </span>{" "}
                          <span className="text-[11px] text-[#64748B]">
                            ({formatPercentId(row.persenRealisasi)})
                          </span>
                        </TableCell>
                        <TableCell className="px-4 text-right font-medium text-[#166534] tabular-nums">
                          {row.lunas.toLocaleString("id-ID")}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </Card>

          {/* Tabel Kinerja per Petugas */}
          <Card className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <CardHeader className="flex flex-row items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
              <CardTitle className="text-[15px] font-semibold text-[#0F172A]">
                Kinerja per Petugas
              </CardTitle>
              <span className="text-[12px] text-[#64748B] tabular-nums">
                {data.officerPerformance.length} petugas
              </span>
            </CardHeader>
            <div className="max-h-[360px] overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F8FAFC]">
                    <TableHead className="sticky top-0 h-9 bg-[#F8FAFC] px-4 text-[12px] font-semibold text-[#475569]">
                      Petugas
                    </TableHead>
                    <TableHead className="sticky top-0 h-9 bg-[#F8FAFC] px-3 text-right text-[12px] font-semibold text-[#475569]">
                      Pelanggan
                    </TableHead>
                    <TableHead className="sticky top-0 h-9 bg-[#F8FAFC] px-3 text-right text-[12px] font-semibold text-[#475569]">
                      Tunggakan
                    </TableHead>
                    <TableHead className="sticky top-0 h-9 bg-[#F8FAFC] px-3 text-right text-[12px] font-semibold text-[#475569]">
                      Realisasi
                    </TableHead>
                    <TableHead className="sticky top-0 h-9 bg-[#F8FAFC] px-4 text-right text-[12px] font-semibold text-[#475569]">
                      Lunas
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.officerPerformance.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-8 text-center text-[13px] text-[#64748B]"
                      >
                        Belum ada data kinerja petugas untuk filter ini.
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.officerPerformance.map((row) => (
                      <TableRow
                        key={row.officerId}
                        className="h-10 border-b border-[#F1F5F9] text-[13px] hover:bg-[#F8FAFC]/80"
                      >
                        <TableCell className="px-4">
                          <div className="font-medium text-[#0F172A]">
                            {row.officerName}
                          </div>
                          <div className="text-[11px] text-[#64748B]">
                            {row.coordinatorName}
                          </div>
                        </TableCell>
                        <TableCell className="px-3 text-right font-medium text-[#0F172A] tabular-nums">
                          {row.totalPelanggan.toLocaleString("id-ID")}
                        </TableCell>
                        <TableCell className="px-3 text-right text-[#334155] tabular-nums">
                          {formatRupiah(row.totalRupiah)}
                        </TableCell>
                        <TableCell className="px-3 text-right tabular-nums">
                          <span className="font-medium text-[#0F766E]">
                            {row.sudahDikunjungi.toLocaleString("id-ID")}
                          </span>{" "}
                          <span className="text-[11px] text-[#64748B]">
                            ({formatPercentId(row.persenRealisasi)})
                          </span>
                        </TableCell>
                        <TableCell className="px-4 text-right font-medium text-[#166534] tabular-nums">
                          {row.lunas.toLocaleString("id-ID")}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </Card>
        </div>

        {/* Kartu Ringkas Anomali Terbaru */}
        <Card className="flex flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white py-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
            <div>
              <CardTitle className="text-[15px] font-semibold text-[#0F172A]">
                Anomali Terbaru
              </CardTitle>
              <p className="text-[12px] text-[#64748B]">
                Belum ditangani diprioritaskan paling atas
              </p>
            </div>
            <Link
              href="/anomali"
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#1D4ED8] hover:underline"
            >
              Lihat semua
              <ArrowRight className="size-3.5" />
            </Link>
          </CardHeader>

          <CardContent className="flex-1 divide-y divide-[#F1F5F9] p-0">
            {data.recentAnomalies.length === 0 ? (
              <div className="flex flex-col items-center px-5 py-12 text-center">
                <CheckCircle2
                  className="size-8 text-[#16A34A]"
                  strokeWidth={1.5}
                />
                <p className="mt-2.5 text-[14px] font-semibold text-[#0F172A]">
                  Tidak ada anomali pada filter ini
                </p>
                <p className="mt-1 text-[12.5px] text-[#64748B]">
                  Semua indikator kehadiran, sinyal, dan jarak bukti dalam kondisi normal.
                </p>
              </div>
            ) : (
              data.recentAnomalies.map((item) => (
                <div
                  key={item.id}
                  className="space-y-1.5 px-5 py-3 transition-colors hover:bg-[#F8FAFC]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <AnomalyTypeBadge type={item.type} />
                      {item.handledAt ? (
                        <StatusBadge label="Ditangani" tone="success" />
                      ) : (
                        <StatusBadge label="Belum Ditangani" tone="warning" />
                      )}
                    </div>
                    <span className="text-[11px] text-[#64748B] tabular-nums">
                      {formatWibDateTime(item.startedAt)}
                    </span>
                  </div>
                  <p className="text-[13px] font-medium text-[#0F172A]">
                    {item.officerName}{" "}
                    {item.coordinatorName ? (
                      <span className="text-[11.5px] font-normal text-[#64748B]">
                        • {item.coordinatorName}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-[12px] text-[#475569]">{item.summary}</p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
