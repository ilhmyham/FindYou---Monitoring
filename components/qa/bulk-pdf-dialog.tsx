"use client";

import * as React from "react";
import { AlertTriangle, FileDown, FileSpreadsheet, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const BULK_PDF_MAX_ROWS = 100;

interface BulkPdfDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  totalFiltered: number;
  filterQueryString: string;
  filterSummaryItems: Array<{ label: string; value: string }>;
  excelExportHref?: string;
}

export function BulkPdfDialog({
  open,
  onOpenChange,
  totalFiltered,
  filterQueryString,
  filterSummaryItems,
  excelExportHref,
}: BulkPdfDialogProps) {
  const exceedsLimit = totalFiltered > BULK_PDF_MAX_ROWS;
  const isEmpty = totalFiltered <= 0;
  const pdfHref = filterQueryString
    ? `/api/pdf/bulk?${filterQueryString}`
    : "/api/pdf/bulk";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border border-[#E2E8F0] bg-white sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[16px] font-semibold text-[#0F172A]">
            <Printer className="size-4 text-[#1D4ED8]" />
            Cetak PDF Massal Terfilter
          </DialogTitle>
          <DialogDescription className="text-[13px] text-[#475569]">
            Menghasilkan dokumen PDF daftar pelanggan &amp; rincian tunggakan
            sesuai filter aktif saat ini (maksimal {BULK_PDF_MAX_ROWS} pelanggan
            per dokumen).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3.5 py-1">
          {/* Ringkasan jumlah data */}
          <div className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
            <span className="text-[13px] font-medium text-[#475569]">
              Jumlah data sesuai filter
            </span>
            <span
              className={`text-[18px] font-bold tabular-nums ${
                exceedsLimit
                  ? "text-[#92400E]"
                  : isEmpty
                    ? "text-[#64748B]"
                    : "text-[#0F172A]"
              }`}
            >
              {totalFiltered.toLocaleString("id-ID")} baris
            </span>
          </div>

          {/* Ringkasan filter aktif */}
          {filterSummaryItems.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-[12px] font-medium text-[#475569]">
                Filter yang diterapkan:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {filterSummaryItems.map((item) => (
                  <span
                    key={`${item.label}-${item.value}`}
                    className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-white px-2 py-0.5 text-[11.5px] text-[#334155]"
                  >
                    <span className="text-[#64748B]">{item.label}:</span>
                    <span className="font-medium text-[#0F172A]">
                      {item.value}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-[12px] text-[#64748B]">
              Belum ada filter khusus yang dipilih (mencakup seluruh data pada
              cakupan aktif).
            </p>
          )}

          {/* Peringatan bila melebihi batas aman */}
          {exceedsLimit ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[12.5px] text-[#92400E]"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#D97706]" />
              <div className="space-y-1">
                <p className="font-semibold">
                  Jumlah data melebihi batas aman ({BULK_PDF_MAX_ROWS} pelanggan)
                </p>
                <p>
                  Silakan persempit filter (misalnya berdasarkan Kode Baca,
                  Petugas, atau tanggal First Input WIB) hingga maksimal{" "}
                  <strong>{BULK_PDF_MAX_ROWS} baris</strong>, atau gunakan fitur{" "}
                  <strong>Ekspor Excel (.xlsx)</strong> untuk mengunduh seluruh{" "}
                  {totalFiltered.toLocaleString("id-ID")} baris sekaligus.
                </p>
              </div>
            </div>
          ) : isEmpty ? (
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[12.5px] text-[#475569]">
              Tidak ada data pelanggan yang cocok dengan filter saat ini.
            </div>
          ) : (
            <p className="text-[12px] text-[#64748B]">
              Dokumen PDF memakai template sementara PT DEI, waktu dalam zona
              WIB, dan NIK selalu tersamar sesuai ketentuan privasi UU PDP.
            </p>
          )}
        </div>

        <DialogFooter className="flex flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="h-9 border-[#CBD5E1]"
          >
            Tutup
          </Button>

          {exceedsLimit && excelExportHref ? (
            <a
              href={excelExportHref}
              onClick={() => onOpenChange(false)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#15803D]"
            >
              <FileSpreadsheet className="size-4" />
              Ekspor Excel (.xlsx)
            </a>
          ) : null}

          {!exceedsLimit && !isEmpty ? (
            <a
              href={pdfHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onOpenChange(false)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#1E40AF]"
            >
              <FileDown className="size-4" />
              Unduh PDF ({totalFiltered} baris)
            </a>
          ) : (
            <Button type="button" disabled className="h-9 gap-1.5">
              <FileDown className="size-4" />
              Unduh PDF
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
