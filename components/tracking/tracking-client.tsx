"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  Crosshair,
  MapPin,
  RefreshCw,
  Search,
} from "lucide-react";
import type { UserRole } from "@/db/schema";
import type { TrackingStatus } from "@/app/api/tracking/route";
import {
  TRACKING_STATUS_META,
  TrackingMap,
  type TrackedCustomerPoint,
  type TrackedOffice,
  type TrackedOfficer,
} from "@/components/tracking/tracking-map";
import { StatusBadge } from "@/components/domain/status-badge";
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
import { formatWibTimeOnly } from "@/lib/format";
import { formatWibCompact, getWibDateString } from "@/lib/time";
import { cn } from "@/lib/utils";

interface TrackingClientProps {
  currentUserId: number;
  currentUserRole: UserRole;
}

interface FilterCoordinator {
  id: number;
  name: string;
  username: string;
}

interface TrackingResponse {
  date: string;
  scope: "mine" | "all";
  generatedAt: string;
  thresholds: {
    signalLostMinutes: number;
    idleMinutes: number;
    idleRadiusM: number;
  };
  offices: TrackedOffice[];
  summary: {
    total: number;
    online: number;
    sinyalHilang: number;
    belumAbsen: number;
    sudahPulang: number;
  };
  officers: TrackedOfficer[];
  customerPoints: TrackedCustomerPoint[];
}

const POLL_INTERVAL_MS = 10_000;

export function TrackingClient({
  currentUserId,
  currentUserRole,
}: TrackingClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const isCoordinator = currentUserRole === "koordinator";
  const todayWib = React.useMemo(() => getWibDateString(), []);

  const date = searchParams.get("date") || todayWib;
  const scope: "mine" | "all" = isCoordinator
    ? searchParams.get("scope") === "all"
      ? "all"
      : "mine"
    : "all";
  const coordinatorId = searchParams.get("coordinatorId") || "all";
  const urlOfficerId = searchParams.get("officerId");
  const includeCustomerPoints =
    searchParams.get("includeCustomerPoints") === "true" ||
    searchParams.get("includeCustomerPoints") === "1";

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<
    TrackingStatus | "all"
  >("all");
  const [selectedOfficerId, setSelectedOfficerId] = React.useState<
    number | null
  >(() => {
    const n = Number(urlOfficerId);
    return Number.isInteger(n) && n > 0 ? n : null;
  });

  const [data, setData] = React.useState<TrackingResponse | null>(null);
  const [coordinators, setCoordinators] = React.useState<FilterCoordinator[]>(
    []
  );
  const [loadedKey, setLoadedKey] = React.useState("");
  const [refreshing, setRefreshing] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = React.useState<string | null>(null);

  const requestKey = `${date}|${scope}|${coordinatorId}|${includeCustomerPoints}`;
  const loading = loadedKey !== requestKey;

  const updateUrlParams = React.useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(updates)) {
        if (v === null || v === "" || v === "all") {
          next.delete(k);
        } else {
          next.set(k, v);
        }
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  // Muat daftar koordinator untuk dropdown filter
  React.useEffect(() => {
    let active = true;
    async function loadCoordinators() {
      try {
        const res = await fetch("/api/customers/filters", { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (active && Array.isArray(json.data?.coordinators)) {
          setCoordinators(json.data.coordinators);
        }
      } catch {
        // Opsi filter opsional
      }
    }
    void loadCoordinators();
    return () => {
      active = false;
    };
  }, []);

  const fetchTracking = React.useCallback(async () => {
    try {
      const params = new URLSearchParams();
      params.set("date", date);
      params.set("scope", scope);
      if (coordinatorId !== "all" && (!isCoordinator || scope === "all")) {
        params.set("coordinatorId", coordinatorId);
      }
      if (includeCustomerPoints) {
        params.set("includeCustomerPoints", "true");
      }

      const res = await fetch(`/api/tracking?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(json.error || "Gagal memuat data peta & tracking.");
        return;
      }
      setData(json as TrackingResponse);
      setErrorMessage(null);
      setLastUpdatedAt(new Date().toISOString());

      // Pastikan petugas terpilih tetap valid
      const list: TrackedOfficer[] = json.officers ?? [];
      setSelectedOfficerId((prev) => {
        if (prev && list.some((o) => o.officerId === prev)) return prev;
        const withPos = list.find((o) => o.lastPosition !== null);
        return withPos?.officerId ?? list[0]?.officerId ?? null;
      });
    } catch {
      setErrorMessage("Koneksi terganggu saat memuat data tracking.");
    } finally {
      setLoadedKey(requestKey);
      setRefreshing(false);
    }
  }, [date, scope, coordinatorId, isCoordinator, includeCustomerPoints, requestKey]);

  const handleManualRefresh = React.useCallback(() => {
    setRefreshing(true);
    void fetchTracking();
  }, [fetchTracking]);

  React.useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const params = new URLSearchParams();
        params.set("date", date);
        params.set("scope", scope);
        if (coordinatorId !== "all" && (!isCoordinator || scope === "all")) {
          params.set("coordinatorId", coordinatorId);
        }
        if (includeCustomerPoints) {
          params.set("includeCustomerPoints", "true");
        }

        const res = await fetch(`/api/tracking?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setErrorMessage(json.error || "Gagal memuat data peta & tracking.");
          setLoadedKey(requestKey);
          return;
        }
        setData(json as TrackingResponse);
        setErrorMessage(null);
        setLastUpdatedAt(new Date().toISOString());

        const list: TrackedOfficer[] = json.officers ?? [];
        setSelectedOfficerId((prev) => {
          if (prev && list.some((o) => o.officerId === prev)) return prev;
          const withPos = list.find((o) => o.lastPosition !== null);
          return withPos?.officerId ?? list[0]?.officerId ?? null;
        });
        setLoadedKey(requestKey);
      } catch {
        if (controller.signal.aborted) return;
        setErrorMessage("Koneksi terganggu saat memuat data tracking.");
        setLoadedKey(requestKey);
      }
    }
    void load();
    return () => controller.abort();
  }, [date, scope, coordinatorId, isCoordinator, includeCustomerPoints, requestKey]);

  // Polling 10 detik halus (jeda saat tab tersembunyi)
  React.useEffect(() => {
    const interval = window.setInterval(() => {
      if (!document.hidden) {
        void fetchTracking();
      }
    }, POLL_INTERVAL_MS);

    const onVisibility = () => {
      if (!document.hidden) {
        void fetchTracking();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchTracking]);

  const filteredOfficers = React.useMemo(() => {
    const list = data?.officers ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((o) => {
      if (statusFilter !== "all" && o.trackingStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        o.officerName.toLowerCase().includes(q) ||
        o.officerUsername.toLowerCase().includes(q) ||
        (o.coordinatorName?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [data?.officers, searchQuery, statusFilter]);

  const summary = data?.summary ?? {
    total: 0,
    online: 0,
    sinyalHilang: 0,
    belumAbsen: 0,
    sudahPulang: 0,
  };

  const selectedCoordinatorLabel =
    coordinatorId === "all"
      ? "Semua Koordinator"
      : coordinators.find((c) => String(c.id) === coordinatorId)?.name ??
        "Koordinator";

  return (
    <div
      data-current-user-id={currentUserId}
      className="flex flex-col gap-3 lg:h-[calc(100vh-32px)] lg:flex-row"
    >
      {/* Panel kiri: filter & daftar petugas */}
      <section className="flex w-full shrink-0 flex-col rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:w-[330px] lg:overflow-hidden">
        {/* Header panel kiri */}
        <div className="border-b border-[#E2E8F0] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin className="size-4.5 text-[#1D4ED8]" strokeWidth={2} />
              <h1 className="text-[17px] font-semibold tracking-tight text-[#0F172A]">
                Peta &amp; Tracking
              </h1>
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Segarkan data peta"
              title="Segarkan data peta"
              disabled={refreshing}
              onClick={handleManualRefresh}
              className="border-[#CBD5E1]"
            >
              <RefreshCw
                className={cn("size-3.5 text-[#475569]", refreshing && "animate-spin")}
              />
            </Button>
          </div>
          <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
            {lastUpdatedAt
              ? `Diperbarui ${formatWibTimeOnly(lastUpdatedAt).replaceAll(".", ":")} • auto 10 dtk`
              : "Memuat posisi petugas..."}
          </p>
        </div>

        {/* Kontrol filter */}
        <div className="space-y-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] p-3">
          {/* Tanggal WIB */}
          <div className="flex items-center gap-2">
            <Label
              htmlFor="tracking-date"
              className="w-16 shrink-0 text-[12px] font-medium text-[#475569]"
            >
              Tanggal
            </Label>
            <Input
              id="tracking-date"
              type="date"
              value={date}
              onChange={(e) =>
                updateUrlParams({ date: e.target.value || todayWib })
              }
              className="h-8 flex-1 border-[#CBD5E1] bg-white text-[13px]"
            />
          </div>

          {/* Toggle scope khusus Koordinator */}
          {isCoordinator ? (
            <div className="flex rounded-lg border border-[#E2E8F0] bg-white p-0.5 text-[12px]">
              <button
                type="button"
                onClick={() =>
                  updateUrlParams({ scope: null, coordinatorId: null })
                }
                className={cn(
                  "flex-1 rounded-md py-1 font-medium transition-colors",
                  scope === "mine"
                    ? "bg-[#EFF6FF] text-[#1D4ED8]"
                    : "text-[#475569] hover:text-[#0F172A]"
                )}
              >
                Tim Saya
              </button>
              <button
                type="button"
                onClick={() => updateUrlParams({ scope: "all" })}
                className={cn(
                  "flex-1 rounded-md py-1 font-medium transition-colors",
                  scope === "all"
                    ? "bg-[#EFF6FF] text-[#1D4ED8]"
                    : "text-[#475569] hover:text-[#0F172A]"
                )}
              >
                Semua Tim
              </button>
            </div>
          ) : null}

          {/* Filter Koordinator */}
          {!isCoordinator || scope === "all" ? (
            <Select
              value={coordinatorId}
              onValueChange={(val) =>
                updateUrlParams({ coordinatorId: val ?? "all" })
              }
            >
              <SelectTrigger
                aria-label="Filter koordinator"
                className="h-8 w-full border-[#CBD5E1] bg-white text-[12px]"
              >
                <SelectValue>{selectedCoordinatorLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Koordinator</SelectItem>
                {coordinators.map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          {/* Pencarian petugas */}
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[#64748B]" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama atau username petugas..."
              aria-label="Cari petugas"
              className="h-8 border-[#CBD5E1] bg-white pl-8 text-[12px]"
            />
          </div>

          {/* Toggle titik pelanggan */}
          <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[#334155]">
            <Checkbox
              checked={includeCustomerPoints}
              onCheckedChange={(checked) =>
                updateUrlParams({
                  includeCustomerPoints: checked ? "true" : null,
                })
              }
            />
            <span>Tampilkan titik pelanggan (maks 150)</span>
          </label>

          {/* Ringkasan status klik-cepat */}
          <div className="grid grid-cols-2 gap-1.5 pt-0.5 text-[11px]">
            {(
              [
                { key: "online", label: "Online", count: summary.online },
                {
                  key: "sinyal_hilang",
                  label: "Sinyal Hilang",
                  count: summary.sinyalHilang,
                },
                {
                  key: "sudah_pulang",
                  label: "Sudah Pulang",
                  count: summary.sudahPulang,
                },
                {
                  key: "belum_absen",
                  label: "Belum Absen",
                  count: summary.belumAbsen,
                },
              ] as const
            ).map((pill) => {
              const active = statusFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() =>
                    setStatusFilter((prev) =>
                      prev === pill.key ? "all" : pill.key
                    )
                  }
                  className={cn(
                    "flex items-center justify-between rounded-md border px-2 py-1 font-medium transition-colors",
                    active
                      ? "border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]"
                      : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
                  )}
                >
                  <span>{pill.label}</span>
                  <span className="font-semibold tabular-nums">
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Daftar kartu petugas */}
        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {errorMessage ? (
            <div
              role="alert"
              className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-[12px] text-[#991B1B]"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-medium">{errorMessage}</p>
                  <button
                    type="button"
                    onClick={handleManualRefresh}
                    className="mt-1 underline"
                  >
                    Coba lagi
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-24 w-full rounded-lg" />
              ))}
            </div>
          ) : filteredOfficers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-5 text-center text-[12px] text-[#64748B]">
              Tidak ada petugas yang sesuai dengan filter saat ini.
            </div>
          ) : (
            filteredOfficers.map((officer) => {
              const statusMeta = TRACKING_STATUS_META[officer.trackingStatus];
              const hasRoutePoints = officer.pointCount > 0;
              const isSelected = selectedOfficerId === officer.officerId;

              return (
                <div
                  key={officer.officerId}
                  onClick={() => setSelectedOfficerId(officer.officerId)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedOfficerId(officer.officerId);
                    }
                  }}
                  className={cn(
                    "cursor-pointer rounded-lg border p-3 transition-colors",
                    isSelected
                      ? "border-[#1D4ED8] bg-[#EFF6FF]/60"
                      : "border-[#E2E8F0] bg-white hover:border-[#CBD5E1] hover:bg-[#F8FAFC]"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-[#0F172A]">
                        {officer.officerName}
                      </p>
                      <p className="truncate text-[11px] text-[#64748B]">
                        {officer.coordinatorName ?? "Tanpa koordinator"}
                      </p>
                    </div>
                    <StatusBadge
                      label={statusMeta.label}
                      tone={statusMeta.tone}
                    />
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#475569]">
                    <span className="tabular-nums">
                      {officer.lastPosition
                        ? `Update: ${formatWibCompact(officer.lastPosition.recordedAt)}`
                        : "Belum ada posisi hari ini"}
                    </span>
                    <span className="font-medium tabular-nums">
                      {officer.pointCount} titik
                    </span>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2">
                    {officer.activeAnomaliesCount > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded bg-[#FEF2F2] px-1.5 py-0.5 text-[11px] font-medium text-[#991B1B]">
                        <AlertTriangle className="size-3" />
                        {officer.activeAnomaliesCount} anomali aktif
                      </span>
                    ) : (
                      <span className="text-[11px] text-[#64748B]">
                        {officer.attendance
                          ? `Absen ${officer.attendance.distanceM} m`
                          : "Belum absen"}
                      </span>
                    )}

                    <Button
                      type="button"
                      variant={
                        isSelected && hasRoutePoints ? "default" : "outline"
                      }
                      size="sm"
                      disabled={!hasRoutePoints}
                      title={
                        hasRoutePoints
                          ? "Fokuskan rute harian petugas di peta"
                          : "Belum ada titik lokasi untuk difokuskan"
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!hasRoutePoints) return;
                        setSelectedOfficerId(officer.officerId);
                      }}
                      className={cn(
                        "h-7 gap-1 px-2 text-[11px]",
                        !hasRoutePoints &&
                          "border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8] opacity-60"
                      )}
                    >
                      <Crosshair className="size-3" />
                      {isSelected && hasRoutePoints
                        ? "Difokuskan"
                        : "Fokus Rute"}
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Panel kanan: Google Maps atau Fallback Visualisasi Koordinat & Rute */}
      <section className="min-w-0 flex-1">
        <TrackingMap
          date={date}
          offices={data?.offices ?? []}
          officers={filteredOfficers}
          customerPoints={data?.customerPoints ?? []}
          selectedOfficerId={selectedOfficerId}
          onSelectOfficer={setSelectedOfficerId}
        />
      </section>
    </div>
  );
}
