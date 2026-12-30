"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Lock,
  MapPin,
  ShieldCheck,
  UserRound,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type { ReportApprovalItem, ReportPhotoItem } from "@/lib/approvals/queries";
import {
  formatCoordinate,
  formatPeriodLabel,
  formatPhonePlain,
  formatRupiah,
} from "@/lib/format";
import { formatWibDateTime } from "@/lib/time";
import {
  FieldStatusBadge,
  ReviewStatusBadge,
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

interface ReportReviewSheetProps {
  report: ReportApprovalItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReviewed: (updated: ReportApprovalItem) => void;
}

export function ReportReviewSheet({
  report,
  open,
  onOpenChange,
  onReviewed,
}: ReportReviewSheetProps) {
  const [zoomedPhoto, setZoomedPhoto] = React.useState<ReportPhotoItem | null>(
    null
  );
  const [approveConfirmOpen, setApproveConfirmOpen] = React.useState(false);
  const [rejectDialogOpen, setRejectDialogOpen] = React.useState(false);
  const [rejectNote, setRejectNote] = React.useState("");
  const [rejectError, setRejectError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  // Reset modal lokal saat ganti laporan tanpa setState di dalam useEffect
  const [trackedReportId, setTrackedReportId] = React.useState<string | undefined>(
    report?.id
  );
  if (trackedReportId !== report?.id) {
    setTrackedReportId(report?.id);
    setApproveConfirmOpen(false);
    setRejectDialogOpen(false);
    setRejectNote("");
    setRejectError(null);
    setZoomedPhoto(null);
  }

  async function submitDecision(
    decision: "disahkan" | "ditolak",
    reviewNote?: string
  ) {
    if (!report) return;

    if (decision === "ditolak") {
      const trimmed = (reviewNote ?? "").trim();
      if (trimmed.length < 5) {
        setRejectError("Alasan penolakan wajib diisi minimal 5 karakter.");
        return;
      }
    }

    setSubmitting(true);
    setRejectError(null);
    try {
      const res = await fetch(`/api/reports/${report.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          reviewNote: decision === "ditolak" ? (reviewNote ?? "").trim() : null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg =
          typeof json.error === "string"
            ? json.error
            : "Gagal menyimpan keputusan pengesahan.";
        if (decision === "ditolak") {
          setRejectError(msg);
        } else {
          toast.error(msg);
        }
        return;
      }

      toast.success(
        typeof json.message === "string"
          ? json.message
          : decision === "disahkan"
            ? "Laporan berhasil disahkan."
            : "Laporan telah ditolak."
      );
      setApproveConfirmOpen(false);
      setRejectDialogOpen(false);
      setRejectNote("");
      if (json.data) {
        onReviewed(json.data as ReportApprovalItem);
      }
    } catch {
      const msg = "Koneksi terganggu saat mengirim keputusan pengesahan.";
      if (decision === "ditolak") {
        setRejectError(msg);
      } else {
        toast.error(msg);
      }
    } finally {
      setSubmitting(false);
    }
  }

  const promotedList = React.useMemo(() => {
    if (!report) return [];
    const items: string[] = [];
    if (report.willPromote.nik) items.push("NIK KTP (terenkripsi)");
    if (report.willPromote.phone1) items.push("Nomor HP 1");
    if (report.willPromote.phone2) items.push("Nomor HP 2");
    return items;
  }, [report]);

  const canActNow =
    Boolean(report) &&
    report?.reviewStatus === "menunggu" &&
    report?.canReview === true;

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 border-l border-[#E2E8F0] bg-white p-0 sm:max-w-[580px] data-[side=right]:sm:max-w-[580px]"
        >
          {report ? (
            <>
              {/* Header Sheet */}
              <SheetHeader className="shrink-0 border-b border-[#E2E8F0] bg-[#F8FAFC] py-4 pl-5 pr-12">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md border border-[#CBD5E1] bg-white px-2 py-0.5 font-mono text-[12px] font-semibold text-[#0F172A] tabular-nums">
                    {report.idpel}
                  </span>
                  <StageBadge stage={report.stage} />
                  <FieldStatusBadge status={report.status} />
                  <ReviewStatusBadge status={report.reviewStatus} />
                </div>

                <SheetTitle className="mt-1.5 text-[17px] font-semibold text-[#0F172A]">
                  {report.customerName}
                </SheetTitle>

                <SheetDescription className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#475569]">
                  <span>
                    Periode{" "}
                    <span className="font-mono font-medium text-[#0F172A]">
                      {report.blAwal}–{report.blAkhir}
                    </span>{" "}
                    ({formatPeriodLabel(report.blAkhir)}) •{" "}
                    <span className="font-semibold text-[#0F172A] tabular-nums">
                      {formatRupiah(report.total)}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    {report.status === "padam" ||
                    report.status === "copot_mcb" ||
                    report.status === "bongkar" ? (
                      <a
                        href={`/api/pdf/ba-bongkar/${report.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 text-[11.5px] font-medium text-[#991B1B] transition-colors hover:bg-[#FEE2E2]"
                      >
                        <FileText className="size-3.5" />
                        Cetak BA
                      </a>
                    ) : null}
                    <Link
                      href={`/pelanggan/${report.customerId}?returnTo=/pengesahan`}
                      className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:underline"
                    >
                      Detail Pelanggan
                      <ExternalLink className="size-3.5" />
                    </Link>
                  </span>
                </SheetDescription>
              </SheetHeader>

              {/* Konten Scrollable */}
              <div className="flex-1 space-y-5 overflow-y-auto py-4 pl-5 pr-6 [scrollbar-gutter:stable]">
                {/* Banner Read-Only lintas koordinator */}
                {!report.canReview ? (
                  <div className="flex items-start gap-2.5 rounded-lg border border-[#CBD5E1] bg-[#F1F5F9] px-3.5 py-2.5 text-[12px] text-[#334155]">
                    <Lock className="mt-0.5 size-4 shrink-0 text-[#475569]" />
                    <div>
                      <p className="font-semibold text-[#0F172A]">
                        Mode Hanya Lihat (Tim Koordinator Lain)
                      </p>
                      <p className="mt-0.5">
                        Laporan ini ditangani oleh petugas di bawah{" "}
                        <strong>{report.coordinatorName ?? "koordinator lain"}</strong>.
                        Anda dapat meninjau rincian dan foto, namun tidak dapat
                        mengesahkan atau menolak.
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* Banner Peringatan Jarak Bukti > 100 m */}
                {report.isFarEvidence ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-[12px] text-[#92400E]"
                  >
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#D97706]" />
                    <div>
                      <p className="font-semibold">
                        Peringatan Bukti Jauh (&gt; {report.evidenceRadiusM} m)
                      </p>
                      <p className="mt-0.5 tabular-nums">
                        Jarak titik laporan ke koordinat pelanggan tercatat{" "}
                        <strong>
                          {report.distanceM !== null
                            ? `${Math.round(report.distanceM).toLocaleString("id-ID")} meter`
                            : "melebihi batas"}
                        </strong>
                        . Periksa foto dan lokasi sebelum mengesahkan.
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* Ringkasan Keputusan Jika Sudah Diputuskan */}
                {report.reviewStatus === "disahkan" ? (
                  <div className="flex items-start gap-2.5 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-[12px] text-[#166534]">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#16A34A]" />
                    <div>
                      <p className="font-semibold">
                        Disahkan oleh {report.reviewerName ?? "Pengesah"}
                      </p>
                      <p className="mt-0.5 tabular-nums">
                        Waktu pengesahan: {formatWibDateTime(report.reviewedAt)}
                      </p>
                      {report.reviewNote ? (
                        <p className="mt-1 text-[#14532D]">
                          Catatan: {report.reviewNote}
                        </p>
                      ) : null}
                    </div>
                  </div>
                ) : report.reviewStatus === "ditolak" ? (
                  <div className="flex items-start gap-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-[12px] text-[#991B1B]">
                    <XCircle className="mt-0.5 size-4 shrink-0 text-[#DC2626]" />
                    <div>
                      <p className="font-semibold">
                        Ditolak oleh {report.reviewerName ?? "Pengesah"}
                      </p>
                      <p className="mt-0.5 tabular-nums">
                        Waktu penolakan: {formatWibDateTime(report.reviewedAt)}
                      </p>
                      {report.reviewNote ? (
                        <p className="mt-1 font-medium text-[#7F1D1D]">
                          Alasan penolakan: {report.reviewNote}
                        </p>
                      ) : null}
                    </div>
                  </div>
                ) : report.previousRejection ? (
                  <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2.5 text-[12px] text-[#1E40AF]">
                    <p className="font-semibold">
                      Laporan Perbaikan dari Penolakan Sebelumnya
                    </p>
                    <p className="mt-0.5 tabular-nums">
                      Diperbaiki petugas pada{" "}
                      {formatWibDateTime(report.previousRejection.editedAt)}.
                    </p>
                    {report.previousRejection.reviewNote ? (
                      <p className="mt-1 text-[#1E3A8A]">
                        Alasan penolakan sebelumnya: &ldquo;
                        {report.previousRejection.reviewNote}&rdquo;
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {/* Informasi Petugas, Waktu WIB & Jarak */}
                <section className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                  <div className="grid grid-cols-1 gap-3 text-[12px] sm:grid-cols-2">
                    <div className="flex items-start gap-2">
                      <UserRound className="mt-0.5 size-4 shrink-0 text-[#64748B]" />
                      <div>
                        <p className="text-[11px] font-medium text-[#64748B]">
                          Petugas &amp; Koordinator
                        </p>
                        <p className="font-semibold text-[#0F172A]">
                          {report.officerName}{" "}
                          <span className="font-mono text-[11px] font-normal text-[#64748B]">
                            (@{report.officerUsername})
                          </span>
                        </p>
                        <p className="text-[#475569]">
                          Kodir: {report.coordinatorName ?? "—"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2">
                      <Clock className="mt-0.5 size-4 shrink-0 text-[#64748B]" />
                      <div className="space-y-0.5">
                        <p className="text-[11px] font-medium text-[#64748B]">
                          Waktu Ambil vs Terima (WIB)
                        </p>
                        <p className="text-[#0F172A] tabular-nums">
                          Ambil: {formatWibDateTime(report.capturedAt)}
                        </p>
                        <p className="text-[#475569] tabular-nums">
                          Terima: {formatWibDateTime(report.receivedAt)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 sm:col-span-2">
                      <MapPin className="mt-0.5 size-4 shrink-0 text-[#64748B]" />
                      <div className="w-full space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#64748B]">
                            Koordinat Bukti &amp; Jarak ke Pelanggan
                          </span>
                          {report.distanceM !== null ? (
                            <StatusBadge
                              label={`${Math.round(report.distanceM).toLocaleString("id-ID")} m`}
                              tone={report.isFarEvidence ? "warning" : "success"}
                              className="tabular-nums"
                            />
                          ) : (
                            <StatusBadge
                              label="Tanpa Titik Pelanggan"
                              tone="neutral"
                            />
                          )}
                        </div>
                        <p className="font-mono text-[11px] text-[#0F172A] tabular-nums">
                          Laporan: {formatCoordinate(report.latitude, report.longitude)}
                        </p>
                        {report.customerCoordinate ? (
                          <p className="font-mono text-[11px] text-[#475569] tabular-nums">
                            Pelanggan (
                            {report.customerCoordinate.source === "tagged"
                              ? "Live Tagging"
                              : "Sumber Excel"}
                            ):{" "}
                            {formatCoordinate(
                              report.customerCoordinate.lat,
                              report.customerCoordinate.lng
                            )}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {report.note ? (
                    <div className="mt-3 border-t border-[#E2E8F0] pt-2.5">
                      <p className="text-[11px] font-medium text-[#64748B]">
                        Catatan Petugas
                      </p>
                      <p className="mt-0.5 text-[13px] text-[#0F172A]">
                        {report.note}
                      </p>
                    </div>
                  ) : null}
                </section>

                {/* Galeri Foto Bukti Terautentikasi */}
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#0F172A]">
                      <Camera className="size-4 text-[#475569]" />
                      Foto Bukti ({report.photos.length} foto)
                    </h3>
                    <span className="text-[11px] text-[#64748B]">
                      Klik foto untuk memperbesar
                    </span>
                  </div>

                  {report.photos.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-[12px] text-[#64748B]">
                      Tidak ada berkas foto pada laporan ini.
                    </div>
                  ) : (
                    <div
                      className={
                        report.photos.length === 1
                          ? "grid grid-cols-1 gap-3"
                          : "grid grid-cols-1 gap-3 sm:grid-cols-2"
                      }
                    >
                      {report.photos.map((photo) => (
                        <button
                          key={photo.slot}
                          type="button"
                          onClick={() => setZoomedPhoto(photo)}
                          aria-label={`Perbesar Foto Bukti ${photo.slot}`}
                          title={`Perbesar Foto Bukti ${photo.slot}`}
                          className="group overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-left transition-colors hover:border-[#1D4ED8] focus-visible:ring-2 focus-visible:ring-[#3B82F6] focus-visible:outline-none"
                        >
                          <div className="relative aspect-[16/10] w-full bg-[#0F172A]/5">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={photo.url}
                              alt={`Foto Bukti ${photo.slot}`}
                              className="size-full object-cover transition-transform group-hover:scale-105"
                            />
                            <span className="absolute top-2 left-2 rounded-md bg-[#0F172A]/80 px-2 py-0.5 text-[11px] font-medium text-white">
                              Foto Bukti {photo.slot}
                            </span>
                          </div>
                          <div className="space-y-1 px-3 py-2 text-[11px] leading-snug text-[#475569]">
                            <p className="font-medium text-[#0F172A] tabular-nums">
                              {formatWibDateTime(photo.capturedAt)}
                            </p>
                            <p className="font-mono text-[11px] text-[#475569] tabular-nums">
                              {formatCoordinate(photo.latitude, photo.longitude)}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {/* Perbandingan Snapshot Laporan vs Master Pelanggan */}
                <section className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#0F172A]">
                      <ShieldCheck className="size-4 text-[#1D4ED8]" />
                      Perbandingan Data Snapshot vs Master Pelanggan
                    </h3>
                    {report.reviewStatus === "menunggu" &&
                    promotedList.length > 0 ? (
                      <span className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-medium text-[#1E40AF]">
                        Promosi otomatis saat disahkan
                      </span>
                    ) : null}
                  </div>

                  <div className="overflow-hidden rounded-lg border border-[#E2E8F0]">
                    <table className="w-full border-collapse text-left text-[12px]">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                          <th className="w-[32%] px-3 py-2 whitespace-nowrap">
                            Kolom
                          </th>
                          <th className="w-[34%] px-3 py-2 whitespace-nowrap">
                            Master Saat Ini
                          </th>
                          <th className="w-[34%] px-3 py-2 whitespace-nowrap">
                            Snapshot Laporan
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        <tr>
                          <td className="px-3 py-2 font-medium text-[#475569] whitespace-nowrap">
                            Tahap
                          </td>
                          <td className="px-3 py-2">
                            <StageBadge stage={report.masterCustomer.stage} />
                          </td>
                          <td className="px-3 py-2">
                            <StageBadge stage={report.snapshot.stage} />
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-medium text-[#475569] whitespace-nowrap">
                            NIK KTP (Tersamar)
                          </td>
                          <td className="px-3 py-2 font-mono text-[#334155] whitespace-nowrap tabular-nums">
                            {report.masterCustomer.hasNik
                              ? report.masterCustomer.maskedNik
                              : "—"}
                          </td>
                          <td className="px-3 py-2">
                            {report.snapshot.hasNik ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-semibold text-[#0F172A] whitespace-nowrap tabular-nums">
                                  {report.snapshot.maskedNik}
                                </span>
                                {report.reviewStatus === "menunggu" ? (
                                  <span className="rounded bg-[#F0FDF4] px-1.5 py-0.5 text-[10px] font-medium text-[#166534] whitespace-nowrap">
                                    Akan diperbarui
                                  </span>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-[#64748B] whitespace-nowrap">
                                Tidak diubah
                              </span>
                            )}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-medium text-[#475569] whitespace-nowrap">
                            Nomor HP 1
                          </td>
                          <td className="px-3 py-2 font-mono text-[#334155] whitespace-nowrap tabular-nums">
                            {formatPhonePlain(report.masterCustomer.phone1)}
                          </td>
                          <td className="px-3 py-2">
                            {report.snapshot.phone1 ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-semibold text-[#0F172A] whitespace-nowrap tabular-nums">
                                  {formatPhonePlain(report.snapshot.phone1)}
                                </span>
                                {report.reviewStatus === "menunggu" ? (
                                  <span className="rounded bg-[#F0FDF4] px-1.5 py-0.5 text-[10px] font-medium text-[#166534] whitespace-nowrap">
                                    Akan diperbarui
                                  </span>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-[#64748B] whitespace-nowrap">
                                Tidak diubah
                              </span>
                            )}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2 font-medium text-[#475569] whitespace-nowrap">
                            Nomor HP 2
                          </td>
                          <td className="px-3 py-2 font-mono text-[#334155] whitespace-nowrap tabular-nums">
                            {formatPhonePlain(report.masterCustomer.phone2)}
                          </td>
                          <td className="px-3 py-2">
                            {report.snapshot.phone2 ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-semibold text-[#0F172A] whitespace-nowrap tabular-nums">
                                  {formatPhonePlain(report.snapshot.phone2)}
                                </span>
                                {report.reviewStatus === "menunggu" ? (
                                  <span className="rounded bg-[#F0FDF4] px-1.5 py-0.5 text-[10px] font-medium text-[#166534] whitespace-nowrap">
                                    Akan diperbarui
                                  </span>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-[#64748B] whitespace-nowrap">
                                Tidak diubah
                              </span>
                            )}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <p className="text-[11px] text-[#64748B]">
                    NIK selalu ditampilkan tersamar demi privasi. Koordinat
                    sumber Excel dan status lunas tidak diubah oleh pengesahan
                    laporan.
                  </p>
                </section>
              </div>

              {/* Footer Aksi */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3.5">
                <span className="text-[11px] text-[#64748B] tabular-nums">
                  Edit hari ini (WIB): {report.editsTodayRegular}/
                  {report.maxEditsPerDay} reguler
                  {report.editsTodayTotal > report.editsTodayRegular
                    ? ` (+${report.editsTodayTotal - report.editsTodayRegular} izin)`
                    : ""}
                </span>

                {canActNow ? (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={submitting}
                      onClick={() => {
                        setRejectError(null);
                        setRejectDialogOpen(true);
                      }}
                      className="h-9 gap-1.5 border-[#FECACA] bg-white text-[13px] font-medium text-[#991B1B] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                    >
                      <XCircle className="size-4" />
                      Tolak
                    </Button>
                    <Button
                      type="button"
                      disabled={submitting}
                      onClick={() => setApproveConfirmOpen(true)}
                      className="h-9 gap-1.5 bg-[#16A34A] text-[13px] font-medium text-white hover:bg-[#15803D]"
                    >
                      <CheckCircle2 className="size-4" />
                      Sahkan Laporan
                    </Button>
                  </div>
                ) : report.reviewStatus === "menunggu" && !report.canReview ? (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#475569]">
                    <Lock className="size-3.5" />
                    Hanya Lihat (Di luar tim Anda)
                  </span>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onOpenChange(false)}
                    className="h-9 border-[#CBD5E1] bg-white text-[13px]"
                  >
                    Tutup
                  </Button>
                )}
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>

      {/* AlertDialog Konfirmasi Pengesahan */}
      <AlertDialog
        open={approveConfirmOpen}
        onOpenChange={(next) => {
          if (!submitting) setApproveConfirmOpen(next);
        }}
      >
        <AlertDialogContent className="border border-[#E2E8F0] bg-white sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[16px] font-semibold text-[#0F172A]">
              Konfirmasi Pengesahan Laporan
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[13px] text-[#475569]">
              {report ? (
                <>
                  Sahkan laporan untuk IDPEL{" "}
                  <span className="font-mono font-semibold text-[#0F172A]">
                    {report.idpel}
                  </span>{" "}
                  ({report.customerName})? Setelah disahkan, laporan bersifat
                  final dan tidak dapat diubah lagi oleh petugas.
                  {promotedList.length > 0 ? (
                    <span className="mt-2 block rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-2 text-[12px] text-[#166534]">
                      Data master pelanggan akan diperbarui dari snapshot:{" "}
                      <strong>{promotedList.join(", ")}</strong>.
                    </span>
                  ) : null}
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting} className="h-9 border-[#CBD5E1]">
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={submitting}
              onClick={(e) => {
                e.preventDefault();
                void submitDecision("disahkan");
              }}
              className="h-9 bg-[#16A34A] text-white hover:bg-[#15803D]"
            >
              {submitting ? "Mengesahkan..." : "Ya, Sahkan Laporan"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog Penolakan Wajib Alasan (FR-30) */}
      <Dialog
        open={rejectDialogOpen}
        onOpenChange={(next) => {
          if (!submitting) {
            setRejectDialogOpen(next);
            setRejectError(null);
          }
        }}
      >
        <DialogContent className="border border-[#E2E8F0] bg-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[16px] font-semibold text-[#0F172A]">
              Tolak Laporan Lapangan
            </DialogTitle>
            <DialogDescription className="text-[13px] text-[#475569]">
              {report ? (
                <>
                  Penolakan untuk IDPEL{" "}
                  <span className="font-mono font-semibold text-[#0F172A]">
                    {report.idpel}
                  </span>{" "}
                  wajib disertai alasan jelas agar petugas dapat memperbaiki
                  laporan.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitDecision("ditolak", rejectNote);
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label
                htmlFor="reject-review-note"
                className="text-[13px] font-medium text-[#334155]"
              >
                Alasan Penolakan <span className="text-[#DC2626]">*</span>
              </Label>
              <textarea
                id="reject-review-note"
                rows={4}
                value={rejectNote}
                onChange={(e) => {
                  setRejectNote(e.target.value);
                  if (rejectError) setRejectError(null);
                }}
                placeholder="Contoh: Foto meteran kurang jelas dan posisi pengambilan bukti terlalu jauh dari lokasi rumah."
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-[13px] text-[#0F172A] placeholder:text-[#64748B] focus-visible:border-[#3B82F6] focus-visible:ring-3 focus-visible:ring-[#3B82F6]/30 focus-visible:outline-none"
                disabled={submitting}
              />
              <div className="flex items-center justify-between text-[11px]">
                {rejectError ? (
                  <p className="font-medium text-[#DC2626]">{rejectError}</p>
                ) : (
                  <p className="text-[#64748B]">Minimal 5 karakter.</p>
                )}
                <span className="text-[#64748B] tabular-nums">
                  {rejectNote.trim().length}/1000
                </span>
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => setRejectDialogOpen(false)}
                className="h-9 border-[#CBD5E1]"
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={submitting || rejectNote.trim().length < 5}
                className="h-9 bg-[#DC2626] text-white hover:bg-[#B91C1C]"
              >
                {submitting ? "Menolak..." : "Tolak Laporan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Zoom Foto */}
      <Dialog
        open={Boolean(zoomedPhoto)}
        onOpenChange={(next) => {
          if (!next) setZoomedPhoto(null);
        }}
      >
        <DialogContent className="border border-[#E2E8F0] bg-white sm:max-w-xl">
          {zoomedPhoto ? (
            <>
              <DialogHeader>
                <DialogTitle className="text-[15px] font-semibold text-[#0F172A]">
                  Foto Bukti {zoomedPhoto.slot}
                </DialogTitle>
                <DialogDescription className="font-mono text-[12px] text-[#475569]">
                  {formatWibDateTime(zoomedPhoto.capturedAt)} •{" "}
                  {formatCoordinate(zoomedPhoto.latitude, zoomedPhoto.longitude)}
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
              <p className="truncate font-mono text-[11px] text-[#64748B]">
                SHA-256: {zoomedPhoto.sha256}
              </p>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
