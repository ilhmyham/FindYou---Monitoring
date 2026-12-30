"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRightLeft,
  Camera,
  ChevronRight,
  ClipboardList,
  Eye,
  EyeOff,
  FileDown,
  FileText,
  History,
  Lock,
  MapPin,
  Navigation,
  Phone,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import type { FieldStatus, ReviewStatus, Stage, UserRole } from "@/db/schema";
import type { AuditAction } from "@/lib/audit";
import {
  formatCoordinate,
  formatPeriodLabel,
  formatPhonePlain,
  formatRupiah,
} from "@/lib/format";
import { formatWibCompact, formatWibDateTime } from "@/lib/time";
import {
  AuditActionBadge,
  FieldStatusBadge,
  ReviewStatusBadge,
  RoleBadge,
  StageBadge,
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface CustomerDetailPayload {
  customer: {
    id: number;
    idpel: string;
    name: string;
    address: string | null;
    gol: string | null;
    tarif: string | null;
    daya: number | null;
    noRbm: string | null;
    gardu: string | null;
    kodeBaca: string | null;
    hariBaca: string | null;
    sourceLat: number | null;
    sourceLng: number | null;
    taggedLat: number | null;
    taggedLng: number | null;
    taggedAt: string | null;
    activeCoordinate: {
      lat: number;
      lng: number;
      source: "tagged" | "source";
      taggedAt: string | null;
    } | null;
    phone1: string | null;
    phone2: string | null;
    hasNik: boolean;
    maskedNik: string;
    canUnmaskNik: boolean;
  };
  arrears: Array<{
    id: number;
    batchId: number;
    batchFileName: string;
    blAwal: string;
    blAkhir: string;
    lbr: number;
    rptag: number;
    rpbk: number;
    total: number;
    cluster2: string | null;
    cluster3: string | null;
    kategori: string | null;
    stage: Stage;
    firstInputAt: string | null;
    paidAt: string | null;
    officerId: number;
    officerName: string;
    officerUsername: string;
    officerIsActive: boolean;
    coordinatorId: number | null;
    coordinatorName: string | null;
    isOwnedByTeam: boolean;
    canReassign: boolean;
  }>;
  reassignableOfficers: Array<{
    id: number;
    name: string;
    username: string;
    coordinatorId: number | null;
    coordinatorName: string | null;
  }>;
  reports: Array<{
    id: string;
    arrearsId: number;
    blAkhir: string | null;
    officerId: number;
    officerName: string;
    stage: Stage;
    status: FieldStatus;
    submittedPhone1: string | null;
    submittedPhone2: string | null;
    note: string | null;
    latitude: number;
    longitude: number;
    distanceM: number | null;
    capturedAt: string;
    receivedAt: string;
    reviewStatus: ReviewStatus;
    reviewedBy: number | null;
    reviewerName: string | null;
    reviewedAt: string | null;
    reviewNote: string | null;
    photos: Array<{
      reportId: string;
      slot: number;
      url: string;
      latitude: number;
      longitude: number;
      capturedAt: string;
    }>;
  }>;
  auditLogs: Array<{
    id: number;
    actorName: string;
    actorUsername: string;
    actorRole: UserRole;
    action: AuditAction;
    entity: string;
    entityId: string;
    beforeData: Record<string, unknown> | null;
    afterData: Record<string, unknown> | null;
    createdAt: string;
  }> | null;
  meta: {
    currentUserId: number;
    currentUserRole: UserRole;
  };
}

interface CustomerDetailClientProps {
  initialData: CustomerDetailPayload;
  returnTo: string;
  googleMapsApiKey: string | null;
}

function summarizeCustomerAudit(log: NonNullable<CustomerDetailPayload["auditLogs"]>[number]): string {
  if (log.action === "unmask") {
    return "Membuka masker NIK pelanggan";
  }
  if (log.action === "export") {
    return `Mencetak / mengekspor dokumen (${log.entity})`;
  }
  if (
    log.entity === "arrears" &&
    log.beforeData &&
    log.afterData &&
    log.beforeData.officer_id !== log.afterData.officer_id
  ) {
    const oldName = String(
      log.beforeData.officer_name ?? `#${log.beforeData.officer_id}`
    );
    const newName = String(
      log.afterData.officer_name ?? `#${log.afterData.officer_id}`
    );
    return `Memindahkan petugas: ${oldName} → ${newName}`;
  }
  if (
    log.entity === "customers" &&
    log.afterData &&
    typeof log.afterData.promotedFromReportId === "string"
  ) {
    return "Mempromosikan data kontak/NIK dari laporan yang disahkan ke master pelanggan";
  }
  if (
    log.entity === "reports" &&
    log.afterData &&
    (log.afterData.reviewStatus === "disahkan" ||
      log.afterData.reviewStatus === "ditolak")
  ) {
    return log.afterData.reviewStatus === "disahkan"
      ? "Mengesahkan laporan lapangan"
      : "Menolak laporan lapangan";
  }
  if (log.action === "create") {
    return `Menambahkan data ${log.entity} #${log.entityId}`;
  }
  if (log.action === "delete") {
    return `Menonaktifkan ${log.entity} #${log.entityId}`;
  }
  return `Memperbarui ${log.entity} #${log.entityId}`;
}

export function CustomerDetailClient({
  initialData,
  returnTo,
  googleMapsApiKey,
}: CustomerDetailClientProps) {
  const [detail, setDetail] = React.useState<CustomerDetailPayload>(initialData);

  // State unmask NIK (tidak pernah di-cache; hilang saat sembunyikan/navigasi)
  const [revealedNik, setRevealedNik] = React.useState<string | null>(null);
  const [unmaskLoading, setUnmaskLoading] = React.useState(false);

  // State dialog Pindahkan Petugas
  const [reassignTarget, setReassignTarget] = React.useState<
    CustomerDetailPayload["arrears"][number] | null
  >(null);
  const [selectedOfficerId, setSelectedOfficerId] = React.useState<string>("");
  const [reassignSubmitting, setReassignSubmitting] = React.useState(false);
  const [reassignError, setReassignError] = React.useState<string | null>(null);

  // State zoom foto bukti
  const [zoomedPhoto, setZoomedPhoto] = React.useState<{
    url: string;
    slot: number;
    latitude: number;
    longitude: number;
    capturedAt: string;
  } | null>(null);

  const { customer, arrears, reassignableOfficers, reports, auditLogs, meta } =
    detail;

  const latestArrear = arrears[0] ?? null;
  const latestReport = reports[0] ?? null;
  const latestPhotos =
    reports.find((rep) => rep.photos.length > 0)?.photos.slice(0, 3) ?? [];

  const isReadOnlyForCoordinator =
    meta.currentUserRole === "koordinator" &&
    arrears.length > 0 &&
    arrears.every((a) => !a.isOwnedByTeam);

  async function reloadDetail() {
    try {
      const res = await fetch(`/api/customers/${customer.id}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json.data) {
        setDetail(json.data);
      }
    } catch {
      // Abaikan jika refresh ringan gagal
    }
  }

  async function handleToggleNik() {
    if (revealedNik !== null) {
      setRevealedNik(null);
      return;
    }

    setUnmaskLoading(true);
    try {
      const res = await fetch(`/api/customers/${customer.id}/unmask-nik`, {
        method: "POST",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          typeof json.error === "string"
            ? json.error
            : "Gagal membuka masker NIK."
        );
        return;
      }
      if (typeof json.data?.nik === "string") {
        setRevealedNik(json.data.nik);
        toast.success("NIK ditampilkan. Akses telah dicatat ke riwayat audit.");
        // Muat ulang agar ringkasan audit untuk superuser/admin langsung memuat entri unmask
        if (meta.currentUserRole === "superuser" || meta.currentUserRole === "admin") {
          void reloadDetail();
        }
      }
    } catch {
      toast.error("Tidak dapat terhubung ke server.");
    } finally {
      setUnmaskLoading(false);
    }
  }

  function openReassignDialog(arrear: CustomerDetailPayload["arrears"][number]) {
    setReassignTarget(arrear);
    setSelectedOfficerId("");
    setReassignError(null);
  }

  async function handleConfirmReassign(e: React.FormEvent) {
    e.preventDefault();
    if (!reassignTarget) return;

    const nextOfficerNum = Number(selectedOfficerId);
    if (!Number.isInteger(nextOfficerNum) || nextOfficerNum <= 0) {
      setReassignError("Pilih petugas tujuan terlebih dahulu.");
      return;
    }

    setReassignSubmitting(true);
    setReassignError(null);
    try {
      const res = await fetch(`/api/arrears/${reassignTarget.id}/assign`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newOfficerId: nextOfficerNum }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReassignError(
          typeof json.error === "string"
            ? json.error
            : "Gagal memindahkan petugas."
        );
        return;
      }

      toast.success(
        typeof json.message === "string"
          ? json.message
          : "Petugas berhasil dipindahkan."
      );
      setReassignTarget(null);
      await reloadDetail();
    } catch {
      setReassignError("Tidak dapat terhubung ke server.");
    } finally {
      setReassignSubmitting(false);
    }
  }

  const availableTargetOfficers = React.useMemo(() => {
    if (!reassignTarget) return [];
    return reassignableOfficers.filter((o) => o.id !== reassignTarget.officerId);
  }, [reassignTarget, reassignableOfficers]);

  const selectedOfficerLabel = React.useMemo(() => {
    if (!selectedOfficerId) return "Pilih petugas tujuan...";
    const found = availableTargetOfficers.find(
      (o) => String(o.id) === selectedOfficerId
    );
    if (!found) return "Pilih petugas tujuan...";
    return found.coordinatorName
      ? `${found.name} (${found.coordinatorName})`
      : found.name;
  }, [availableTargetOfficers, selectedOfficerId]);

  const mapEmbedUrl = React.useMemo(() => {
    if (!googleMapsApiKey || !customer.activeCoordinate) return null;
    const { lat, lng } = customer.activeCoordinate;
    return `https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(googleMapsApiKey)}&q=${lat},${lng}&zoom=17`;
  }, [customer.activeCoordinate, googleMapsApiKey]);

  return (
    <div className="space-y-5">
      {/* Breadcrumb & Header Ringkas */}
      <div className="space-y-3">
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-[12px] text-[#64748B]"
        >
          <Link
            href={returnTo}
            className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:underline"
          >
            <ArrowLeft className="size-3.5" />
            {returnTo.startsWith("/pengesahan") ? "Pengesahan" : "Data Pelanggan"}
          </Link>
          <ChevronRight className="size-3.5 text-[#94A3B8]" />
          <span className="font-mono font-medium text-[#0F172A]">
            {customer.idpel}
          </span>
        </nav>

        <div className="flex flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-2 py-0.5 font-mono text-[13px] font-semibold text-[#0F172A] tabular-nums">
                {customer.idpel}
              </span>
              {latestArrear ? <StageBadge stage={latestArrear.stage} /> : null}
              {latestReport ? (
                <FieldStatusBadge status={latestReport.status} />
              ) : (
                <StatusBadge label="Belum Dikunjungi" tone="neutral" />
              )}
              {latestArrear?.paidAt ? (
                <StatusBadge label="Lunas" tone="success" />
              ) : null}
              {isReadOnlyForCoordinator ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#334155]">
                  <Lock className="size-3" />
                  Hanya Lihat (Tim Lain)
                </span>
              ) : null}
            </div>

            <h1 className="text-[21px] font-semibold tracking-tight text-[#0F172A]">
              {customer.name}
            </h1>
            <p className="text-[13px] text-[#475569]">
              {customer.address || "Alamat belum tercatat"}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <a
              href={`/api/pdf/customer/${customer.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#1E40AF]"
            >
              <FileDown className="size-4" />
              Cetak PDF
            </a>
            <Link
              href={returnTo}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[13px] font-medium text-[#334155] transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A]"
            >
              <ArrowLeft className="size-4" />
              {returnTo.startsWith("/pengesahan")
                ? "Kembali ke Pengesahan"
                : "Kembali ke Daftar"}
            </Link>
          </div>
        </div>
      </div>

      {/* Grid 2 Kolom di Desktop, 1 Kolom Rapi di Tablet */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* KOLOM KIRI (7/12): Tunggakan, Identitas + NIK + HP, Riwayat Laporan, Audit */}
        <div className="space-y-5 lg:col-span-7">
          {/* 1. Ringkasan Tunggakan per Periode */}
          <section className="rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0F172A]">
                  Ringkasan Tunggakan per Periode
                </h2>
                <p className="text-[12px] text-[#64748B]">
                  {arrears.length} periode tercatat
                </p>
              </div>
            </div>

            <div className="divide-y divide-[#E2E8F0]">
              {arrears.length === 0 ? (
                <div className="px-5 py-8 text-center text-[13px] text-[#64748B]">
                  Belum ada catatan tunggakan untuk pelanggan ini.
                </div>
              ) : (
                arrears.map((arrear) => (
                  <div key={arrear.id} className="space-y-3.5 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[13px] font-semibold text-[#0F172A] tabular-nums">
                          {arrear.blAwal} – {arrear.blAkhir}
                        </span>
                        <span className="text-[12px] text-[#64748B]">
                          ({formatPeriodLabel(arrear.blAwal)} –{" "}
                          {formatPeriodLabel(arrear.blAkhir)})
                        </span>
                        <StageBadge stage={arrear.stage} />
                        {arrear.kategori ? (
                          <span className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                            {arrear.kategori}
                          </span>
                        ) : null}
                        {arrear.paidAt ? (
                          <StatusBadge label="Lunas" tone="success" />
                        ) : (
                          <StatusBadge label="Belum Lunas" tone="warning" />
                        )}
                      </div>

                      {arrear.canReassign ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openReassignDialog(arrear)}
                          className="h-8 gap-1.5 border-[#CBD5E1] bg-white text-[12px] font-medium text-[#1D4ED8] hover:border-[#BFDBFE] hover:bg-[#EFF6FF]"
                        >
                          <ArrowRightLeft className="size-3.5" />
                          Pindahkan Petugas
                        </Button>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1 text-[11px] text-[#64748B]"
                          title="Pemindahan hanya tersedia untuk petugas di bawah tim Anda"
                        >
                          <Lock className="size-3" />
                          Hanya lihat
                        </span>
                      )}
                    </div>

                    {/* Grid Nominal & LBR */}
                    <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 sm:grid-cols-4">
                      <div>
                        <p className="text-[11px] font-medium text-[#64748B]">
                          RPTAG
                        </p>
                        <p className="mt-0.5 text-[14px] font-semibold text-[#0F172A] tabular-nums">
                          {formatRupiah(arrear.rptag)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-medium text-[#64748B]">
                          RPBK
                        </p>
                        <p className="mt-0.5 text-[14px] font-semibold text-[#0F172A] tabular-nums">
                          {formatRupiah(arrear.rpbk)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-medium text-[#64748B]">
                          TOTAL
                        </p>
                        <p className="mt-0.5 text-[15px] font-bold text-[#1D4ED8] tabular-nums">
                          {formatRupiah(arrear.total)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-medium text-[#64748B]">
                          Lembar (LBR)
                        </p>
                        <p className="mt-0.5 text-[14px] font-semibold text-[#0F172A] tabular-nums">
                          {arrear.lbr} bulan
                        </p>
                      </div>
                    </div>

                    {/* Metadata penugasan & waktu WIB */}
                    <div className="grid grid-cols-1 gap-2.5 text-[13px] sm:grid-cols-2">
                      <div className="flex items-start gap-2">
                        <UserRound className="mt-0.5 size-4 shrink-0 text-[#64748B]" />
                        <div>
                          <p className="text-[11px] font-medium text-[#64748B]">
                            Petugas &amp; Koordinator
                          </p>
                          <p className="font-medium text-[#0F172A]">
                            {arrear.officerName}{" "}
                            <span className="font-mono text-[11px] font-normal text-[#64748B]">
                              (@{arrear.officerUsername})
                            </span>
                          </p>
                          <p className="text-[12px] text-[#475569]">
                            Kodir: {arrear.coordinatorName ?? "—"}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-1 text-[12px]">
                        <div>
                          <span className="text-[#64748B]">
                            First Input (WIB):{" "}
                          </span>
                          <span className="font-medium text-[#0F172A] tabular-nums">
                            {formatWibDateTime(arrear.firstInputAt)}
                          </span>
                        </div>
                        {arrear.paidAt ? (
                          <div>
                            <span className="text-[#64748B]">
                              Tanggal Lunas (WIB):{" "}
                            </span>
                            <span className="font-medium text-[#166534] tabular-nums">
                              {formatWibDateTime(arrear.paidAt)}
                            </span>
                          </div>
                        ) : null}
                        {arrear.cluster2 || arrear.cluster3 ? (
                          <div className="text-[#64748B]">
                            Cluster:{" "}
                            <span className="text-[#334155]">
                              {[arrear.cluster2, arrear.cluster3]
                                .filter(Boolean)
                                .join(" • ")}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* 2. Data Identitas PLN, NIK Tersamar, dan Nomor HP */}
          <section className="rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="border-b border-[#E2E8F0] px-5 py-3.5">
              <h2 className="text-[15px] font-semibold text-[#0F172A]">
                Identitas PLN &amp; Kontak Pelanggan
              </h2>
            </div>

            <div className="space-y-4 p-5">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px] sm:grid-cols-3">
                <div>
                  <dt className="text-[11px] font-medium text-[#64748B]">
                    GOL
                  </dt>
                  <dd className="mt-0.5 font-medium text-[#0F172A]">
                    {customer.gol || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-[#64748B]">
                    Tarif
                  </dt>
                  <dd className="mt-0.5 font-medium text-[#0F172A]">
                    {customer.tarif || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-[#64748B]">
                    Daya
                  </dt>
                  <dd className="mt-0.5 font-medium text-[#0F172A] tabular-nums">
                    {customer.daya !== null
                      ? `${customer.daya.toLocaleString("id-ID")} VA`
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-[#64748B]">
                    Gardu
                  </dt>
                  <dd className="mt-0.5 font-mono text-[12px] font-medium text-[#0F172A]">
                    {customer.gardu || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-[#64748B]">
                    Kode Baca
                  </dt>
                  <dd className="mt-0.5 font-mono text-[12px] font-medium text-[#0F172A]">
                    {customer.kodeBaca || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium text-[#64748B]">
                    Hari Baca / No. RBM
                  </dt>
                  <dd className="mt-0.5 text-[#0F172A]">
                    <span className="tabular-nums">
                      {customer.hariBaca || "—"}
                    </span>
                    {customer.noRbm ? (
                      <span className="ml-1.5 font-mono text-[12px] text-[#475569]">
                        ({customer.noRbm})
                      </span>
                    ) : null}
                  </dd>
                </div>
              </dl>

              {/* Blok NIK & Nomor HP */}
              <div className="grid grid-cols-1 gap-3 border-t border-[#F1F5F9] pt-4 sm:grid-cols-2">
                {/* NIK Tersamar */}
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#334155]">
                      <ShieldCheck className="size-3.5 text-[#1D4ED8]" />
                      NIK KTP
                    </span>

                    {customer.hasNik && customer.canUnmaskNik ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={unmaskLoading}
                        onClick={() => void handleToggleNik()}
                        aria-label={
                          revealedNik ? "Sembunyikan NIK" : "Lihat NIK asli"
                        }
                        title={
                          revealedNik ? "Sembunyikan NIK" : "Lihat NIK asli"
                        }
                        className="h-7 gap-1 border-[#CBD5E1] bg-white px-2 text-[11px] font-medium text-[#334155]"
                      >
                        {revealedNik ? (
                          <>
                            <EyeOff className="size-3" />
                            Sembunyikan
                          </>
                        ) : (
                          <>
                            <Eye className="size-3" />
                            {unmaskLoading ? "Memuat..." : "Lihat NIK"}
                          </>
                        )}
                      </Button>
                    ) : null}
                  </div>

                  <p className="mt-2 font-mono text-[14px] font-semibold tracking-wider text-[#0F172A] tabular-nums">
                    {customer.hasNik
                      ? revealedNik ?? customer.maskedNik
                      : "Belum tersedia"}
                  </p>

                  <p className="mt-1 text-[11px] text-[#64748B]">
                    {!customer.hasNik
                      ? "NIK diinput petugas melalui laporan lapangan."
                      : customer.canUnmaskNik
                        ? revealedNik
                          ? "NIK asli tampil sementara. Akses telah dicatat di riwayat audit."
                          : "Terenkripsi AES-256-GCM. Membuka masker dicatat ke audit."
                        : "Tersamar (di luar tim Anda)."}
                  </p>
                </div>

                {/* Nomor HP 1 & 2 — teks biasa saja, tanpa tautan WA */}
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#334155]">
                    <Phone className="size-3.5 text-[#475569]" />
                    Nomor Telepon / HP
                  </span>
                  <div className="mt-2 space-y-1.5 text-[13px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] text-[#64748B]">HP 1</span>
                      <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                        {formatPhonePlain(customer.phone1)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] text-[#64748B]">HP 2</span>
                      <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                        {formatPhonePlain(customer.phone2)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 3. Riwayat Laporan Lapangan */}
          <section className="rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <ClipboardList className="size-4 text-[#475569]" />
                <h2 className="text-[15px] font-semibold text-[#0F172A]">
                  Riwayat Laporan &amp; Status Lapangan
                </h2>
              </div>
              <span className="text-[12px] text-[#64748B] tabular-nums">
                {reports.length} laporan
              </span>
            </div>

            {reports.length === 0 ? (
              <div className="flex flex-col items-center px-5 py-10 text-center">
                <ClipboardList
                  className="size-8 text-[#94A3B8]"
                  strokeWidth={1.5}
                />
                <p className="mt-2 text-[14px] font-semibold text-[#0F172A]">
                  Belum ada laporan lapangan
                </p>
                <p className="mt-1 max-w-sm text-[13px] text-[#64748B]">
                  Riwayat kunjungan, status lapangan, dan hasil pengesahan
                  Koordinator akan muncul di sini setelah petugas mengirim
                  laporan.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {reports.map((report) => (
                  <div key={report.id} className="space-y-2 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <FieldStatusBadge status={report.status} />
                        <ReviewStatusBadge status={report.reviewStatus} />
                        <StageBadge stage={report.stage} />
                        {report.blAkhir ? (
                          <span className="font-mono text-[11px] text-[#64748B]">
                            BL {report.blAkhir}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        {report.status === "padam" ||
                        report.status === "copot_mcb" ||
                        report.status === "bongkar" ? (
                          <a
                            href={`/api/pdf/ba-bongkar/${report.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-2 text-[11.5px] font-medium text-[#991B1B] transition-colors hover:bg-[#FEE2E2]"
                          >
                            <FileText className="size-3" />
                            BA Bongkar / Eksekusi
                          </a>
                        ) : null}
                        <span className="text-[12px] text-[#475569] tabular-nums">
                          {formatWibDateTime(report.capturedAt)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[#475569]">
                      <span>
                        Petugas:{" "}
                        <strong className="font-medium text-[#0F172A]">
                          {report.officerName}
                        </strong>
                      </span>
                      <span className="font-mono text-[11px]">
                        Titik: {formatCoordinate(report.latitude, report.longitude)}
                      </span>
                      {report.distanceM !== null ? (
                        <span
                          className={`tabular-nums ${
                            report.distanceM > 100
                              ? "font-medium text-[#92400E]"
                              : ""
                          }`}
                        >
                          Jarak: {Math.round(report.distanceM)} m
                          {report.distanceM > 100 ? " (> 100 m)" : ""}
                        </span>
                      ) : null}
                    </div>

                    {report.note ? (
                      <p className="rounded-md bg-[#F8FAFC] px-3 py-2 text-[13px] text-[#334155]">
                        {report.note}
                      </p>
                    ) : null}

                    {report.reviewStatus === "ditolak" ? (
                      <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]">
                        <p className="font-semibold">
                          Ditolak
                          {report.reviewerName
                            ? ` oleh ${report.reviewerName}`
                            : ""}
                          {report.reviewedAt
                            ? ` pada ${formatWibCompact(report.reviewedAt)}`
                            : ""}
                        </p>
                        {report.reviewNote ? (
                          <p className="mt-0.5 text-[#7F1D1D]">
                            Alasan: {report.reviewNote}
                          </p>
                        ) : null}
                      </div>
                    ) : report.reviewStatus === "disahkan" ? (
                      <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[12px] text-[#166534]">
                        <p className="font-medium">
                          Disahkan
                          {report.reviewerName
                            ? ` oleh ${report.reviewerName}`
                            : ""}
                          {report.reviewedAt
                            ? ` pada ${formatWibCompact(report.reviewedAt)}`
                            : ""}
                        </p>
                        {report.reviewNote ? (
                          <p className="mt-0.5 text-[#14532D]">
                            Catatan: {report.reviewNote}
                          </p>
                        ) : null}
                      </div>
                    ) : report.reviewerName ? (
                      <p className="text-[12px] text-[#64748B]">
                        Ditinjau oleh{" "}
                        <span className="font-medium text-[#334155]">
                          {report.reviewerName}
                        </span>
                        {report.reviewedAt
                          ? ` pada ${formatWibCompact(report.reviewedAt)}`
                          : ""}
                        {report.reviewNote ? ` — "${report.reviewNote}"` : ""}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 4. Ringkasan Audit Log (khusus superuser & admin) */}
          {auditLogs !== null ? (
            <section className="rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <History className="size-4 text-[#475569]" />
                  <h2 className="text-[15px] font-semibold text-[#0F172A]">
                    Ringkasan Riwayat Perubahan
                  </h2>
                </div>
                <Link
                  href="/riwayat"
                  className="text-[12px] font-medium text-[#1D4ED8] hover:underline"
                >
                  Lihat semua audit
                </Link>
              </div>

              {auditLogs.length === 0 ? (
                <div className="px-5 py-6 text-center text-[13px] text-[#64748B]">
                  Belum ada catatan audit khusus untuk pelanggan ini.
                </div>
              ) : (
                <div className="divide-y divide-[#F1F5F9]">
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-col gap-1.5 px-5 py-3 text-[12px] sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <AuditActionBadge action={log.action} />
                          <span className="font-medium text-[#0F172A]">
                            {log.actorName}
                          </span>
                          <RoleBadge role={log.actorRole} />
                        </div>
                        <p className="text-[#475569]">
                          {summarizeCustomerAudit(log)}
                        </p>
                      </div>
                      <span className="shrink-0 text-[#64748B] tabular-nums">
                        {formatWibCompact(log.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : null}
        </div>

        {/* KOLOM KANAN (5/12): Galeri Foto Bukti (maks 3) & Lokasi Koordinat */}
        <div className="space-y-5 lg:col-span-5">
          {/* 1. Galeri Foto Bukti (maks. 3 foto) */}
          <section className="rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Camera className="size-4 text-[#475569]" />
                <h2 className="text-[15px] font-semibold text-[#0F172A]">
                  Galeri Foto Bukti
                </h2>
              </div>
              <span className="text-[12px] text-[#64748B] tabular-nums">
                {latestPhotos.length} / 3 foto
              </span>
            </div>

            <div className="p-5">
              {latestPhotos.length === 0 ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2.5">
                    {[1, 2, 3].map((slot) => (
                      <div
                        key={slot}
                        className="flex aspect-square flex-col items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-center"
                      >
                        <Camera
                          className="size-5 text-[#94A3B8]"
                          strokeWidth={1.5}
                        />
                        <span className="mt-1 text-[11px] text-[#64748B]">
                          Foto {slot}
                        </span>
                      </div>
                    ))}
                  </div>
                  <p className="text-center text-[12px] text-[#64748B]">
                    Belum ada foto bukti lapangan. Foto terautentikasi akan
                    tampil otomatis setelah petugas mengirim laporan lapangan.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2.5">
                  {latestPhotos.map((photo) => (
                    <button
                      key={`${photo.reportId}-${photo.slot}`}
                      type="button"
                      onClick={() => setZoomedPhoto(photo)}
                      aria-label={`Perbesar foto bukti slot ${photo.slot}`}
                      title={`Perbesar foto bukti slot ${photo.slot}`}
                      className="group relative aspect-square overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-left focus-visible:ring-2 focus-visible:ring-[#3B82F6] focus-visible:outline-none"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photo.url}
                        alt={`Foto bukti lapangan ${photo.slot}`}
                        className="size-full object-cover transition-transform group-hover:scale-105"
                      />
                      <span className="absolute right-1.5 bottom-1.5 rounded bg-[#0F172A]/80 px-1.5 py-0.5 text-[10px] font-medium text-white">
                        Slot {photo.slot}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 2. Lokasi & Koordinat Pelanggan */}
          <section className="rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <MapPin className="size-4 text-[#475569]" />
                <h2 className="text-[15px] font-semibold text-[#0F172A]">
                  Lokasi &amp; Koordinat Pelanggan
                </h2>
              </div>
              {customer.activeCoordinate ? (
                customer.activeCoordinate.source === "tagged" ? (
                  <StatusBadge label="Live Tagging" tone="success" />
                ) : (
                  <StatusBadge label="Sumber Excel" tone="info" />
                )
              ) : (
                <StatusBadge label="Tanpa Koordinat" tone="neutral" />
              )}
            </div>

            <div className="space-y-4 p-5">
              {/* Daftar Sumber Koordinat */}
              <div className="space-y-2.5 text-[12px]">
                <div
                  className={`rounded-lg border p-3 ${
                    customer.activeCoordinate?.source === "tagged"
                      ? "border-[#BBF7D0] bg-[#F0FDF4]"
                      : "border-[#E2E8F0] bg-[#F8FAFC]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A]">
                      <Navigation className="size-3.5 text-[#16A34A]" />
                      Koordinat Live Tagging
                    </span>
                    {customer.activeCoordinate?.source === "tagged" ? (
                      <span className="rounded bg-[#166534] px-1.5 py-0.5 text-[10px] font-medium text-white">
                        Prioritas Aktif
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 font-mono text-[13px] font-medium text-[#0F172A] tabular-nums">
                    {formatCoordinate(customer.taggedLat, customer.taggedLng)}
                  </p>
                  {customer.taggedAt ? (
                    <p className="mt-0.5 text-[11px] text-[#475569]">
                      Ditandai: {formatWibDateTime(customer.taggedAt)}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[11px] text-[#64748B]">
                      Belum ada titik live tagging dari petugas lapangan.
                    </p>
                  )}
                </div>

                <div
                  className={`rounded-lg border p-3 ${
                    customer.activeCoordinate?.source === "source"
                      ? "border-[#BFDBFE] bg-[#EFF6FF]"
                      : "border-[#E2E8F0] bg-[#F8FAFC]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A]">
                      <MapPin className="size-3.5 text-[#1D4ED8]" />
                      Koordinat Sumber Excel
                    </span>
                    {customer.activeCoordinate?.source === "source" ? (
                      <span className="rounded bg-[#1E40AF] px-1.5 py-0.5 text-[10px] font-medium text-white">
                        Aktif Dipakai
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 font-mono text-[13px] font-medium text-[#0F172A] tabular-nums">
                    {formatCoordinate(customer.sourceLat, customer.sourceLng)}
                  </p>
                </div>
              </div>

              {/* Embed Peta atau Fallback Rapi */}
              {!customer.activeCoordinate ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-8 text-center">
                  <MapPin
                    className="size-7 text-[#94A3B8]"
                    strokeWidth={1.5}
                  />
                  <p className="mt-2 text-[13px] font-semibold text-[#0F172A]">
                    Koordinat belum tersedia
                  </p>
                  <p className="mt-1 text-[12px] text-[#64748B]">
                    Data Excel tidak mencantumkan titik lokasi dan petugas belum
                    melakukan live tagging.
                  </p>
                </div>
              ) : mapEmbedUrl ? (
                <div className="overflow-hidden rounded-lg border border-[#E2E8F0]">
                  <iframe
                    title={`Peta lokasi pelanggan ${customer.idpel}`}
                    src={mapEmbedUrl}
                    className="h-[260px] w-full border-0"
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
              ) : (
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]">
                      <MapPin className="size-4.5" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-[13px] font-semibold text-[#0F172A]">
                        Pratinjau Peta Belum Dikonfigurasi
                      </p>
                      <p className="font-mono text-[12px] text-[#334155] tabular-nums">
                        Titik aktif:{" "}
                        {formatCoordinate(
                          customer.activeCoordinate.lat,
                          customer.activeCoordinate.lng
                        )}
                      </p>
                      <p className="text-[12px] text-[#64748B]">
                        Isi{" "}
                        <code className="rounded bg-[#E2E8F0]/70 px-1 py-0.5 font-mono text-[11px] text-[#0F172A]">
                          NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
                        </code>{" "}
                        di file environment untuk menampilkan peta Google Maps
                        interaktif.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Dialog Pindahkan Petugas */}
      <Dialog
        open={Boolean(reassignTarget)}
        onOpenChange={(open) => {
          if (!open && !reassignSubmitting) {
            setReassignTarget(null);
            setReassignError(null);
          }
        }}
      >
        <DialogContent className="border border-[#E2E8F0] bg-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[16px] font-semibold text-[#0F172A]">
              Pindahkan Petugas Penagihan
            </DialogTitle>
            <DialogDescription className="text-[13px] text-[#475569]">
              {reassignTarget ? (
                <>
                  IDPEL{" "}
                  <span className="font-mono font-semibold text-[#0F172A]">
                    {customer.idpel}
                  </span>{" "}
                  periode{" "}
                  <span className="font-mono font-medium text-[#0F172A]">
                    {reassignTarget.blAkhir}
                  </span>{" "}
                  saat ini ditangani oleh{" "}
                  <strong className="text-[#0F172A]">
                    {reassignTarget.officerName}
                  </strong>
                  .
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmReassign} className="space-y-4">
            <div className="space-y-1.5">
              <Label
                htmlFor="reassign-officer-select"
                className="text-[13px] font-medium text-[#334155]"
              >
                Petugas Tujuan (Aktif)
              </Label>

              {availableTargetOfficers.length === 0 ? (
                <p className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[12px] text-[#92400E]">
                  Tidak ada petugas aktif lain yang tersedia untuk menerima
                  pemindahan dalam lingkup tim Anda.
                </p>
              ) : (
                <Select
                  value={selectedOfficerId}
                  onValueChange={(val) => {
                    setSelectedOfficerId(val ?? "");
                    setReassignError(null);
                  }}
                >
                  <SelectTrigger
                    id="reassign-officer-select"
                    aria-label="Pilih petugas tujuan"
                    className="h-9 w-full border-[#CBD5E1] bg-white text-[13px]"
                  >
                    <SelectValue>{() => selectedOfficerLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {availableTargetOfficers.map((o) => (
                      <SelectItem key={o.id} value={String(o.id)}>
                        {o.name}
                        {o.coordinatorName ? ` — ${o.coordinatorName}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {reassignError ? (
                <p className="text-[12px] text-[#DC2626]">{reassignError}</p>
              ) : null}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={reassignSubmitting}
                onClick={() => setReassignTarget(null)}
                className="h-9 border-[#CBD5E1]"
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={
                  reassignSubmitting ||
                  !selectedOfficerId ||
                  availableTargetOfficers.length === 0
                }
                className="h-9 bg-[#1D4ED8] text-white hover:bg-[#1E40AF]"
              >
                {reassignSubmitting ? "Memindahkan..." : "Simpan Pemindahan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Zoom Foto Bukti */}
      <Dialog
        open={Boolean(zoomedPhoto)}
        onOpenChange={(open) => {
          if (!open) setZoomedPhoto(null);
        }}
      >
        <DialogContent className="border border-[#E2E8F0] bg-white sm:max-w-xl">
          {zoomedPhoto ? (
            <>
              <DialogHeader>
                <DialogTitle className="text-[15px] font-semibold text-[#0F172A]">
                  Foto Bukti Lapangan — Slot {zoomedPhoto.slot}
                </DialogTitle>
                <DialogDescription className="font-mono text-[12px] text-[#475569]">
                  {formatWibDateTime(zoomedPhoto.capturedAt)} •{" "}
                  {formatCoordinate(
                    zoomedPhoto.latitude,
                    zoomedPhoto.longitude
                  )}
                </DialogDescription>
              </DialogHeader>
              <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#0F172A]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={zoomedPhoto.url}
                  alt={`Foto bukti lapangan slot ${zoomedPhoto.slot}`}
                  className="max-h-[70vh] w-full object-contain"
                />
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
