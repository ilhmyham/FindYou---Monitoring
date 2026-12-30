/**
 * TEMPLATE SEMENTARA — Laporan Ringkasan Rekap Penagihan Pratul/TUL (FR-31).
 * Tata letak PDF ini bersifat sementara sesuai Asumsi #10 Bagian 1.4 PRD
 * sampai format/contoh resmi PT DEI diterima. Modul terisolasi agar mudah diganti.
 * Menggunakan font built-in PDF (Helvetica & Courier) agar aman di Docker offline.
 */
import React from "react";
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { DashboardPayload } from "@/lib/dashboard/queries";
import {
  formatPercentId,
  formatPeriodLabel,
  formatRupiah,
  formatWibDateId,
} from "@/lib/format";

export interface SummaryReportPdfData {
  printedAtWib: string;
  printedByName: string;
  scopeLabel: string;
  coordinatorFilterLabel: string;
  dashboard: DashboardPayload;
}

const styles = StyleSheet.create({
  page: {
    fontFamily: "Helvetica",
    fontSize: 8.5,
    color: "#0F172A",
    paddingTop: 26,
    paddingBottom: 34,
    paddingHorizontal: 28,
    backgroundColor: "#FFFFFF",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderBottomWidth: 1.5,
    borderBottomColor: "#0F172A",
    paddingBottom: 8,
    marginBottom: 10,
  },
  company: {
    fontSize: 12,
    fontFamily: "Helvetica-Bold",
  },
  subtitle: {
    fontSize: 8,
    color: "#475569",
    marginTop: 2,
  },
  kpiGrid: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 10,
  },
  kpiCard: {
    flex: 1,
    borderWidth: 0.75,
    borderColor: "#CBD5E1",
    borderRadius: 4,
    padding: 7,
    backgroundColor: "#F8FAFC",
  },
  kpiLabel: {
    fontSize: 7.5,
    color: "#475569",
  },
  kpiValue: {
    fontSize: 11.5,
    fontFamily: "Helvetica-Bold",
    marginTop: 3,
    color: "#0F172A",
  },
  kpiSub: {
    fontSize: 7,
    color: "#64748B",
    marginTop: 2,
  },
  section: {
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 9.5,
    fontFamily: "Helvetica-Bold",
    backgroundColor: "#F1F5F9",
    borderLeftWidth: 3,
    borderLeftColor: "#1D4ED8",
    paddingVertical: 3.5,
    paddingHorizontal: 7,
    marginBottom: 5,
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#F8FAFC",
    borderWidth: 0.75,
    borderColor: "#CBD5E1",
    paddingVertical: 4,
    paddingHorizontal: 5,
    fontFamily: "Helvetica-Bold",
    fontSize: 7.6,
    color: "#334155",
  },
  tableRow: {
    flexDirection: "row",
    borderLeftWidth: 0.75,
    borderRightWidth: 0.75,
    borderBottomWidth: 0.5,
    borderColor: "#CBD5E1",
    paddingVertical: 3.5,
    paddingHorizontal: 5,
    fontSize: 7.6,
  },
  right: {
    textAlign: "right",
  },
  opsRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 10,
  },
  opsBox: {
    flex: 1,
    borderWidth: 0.75,
    borderColor: "#E2E8F0",
    borderRadius: 4,
    padding: 5,
    fontSize: 7.5,
  },
  footer: {
    position: "absolute",
    bottom: 12,
    left: 28,
    right: 28,
    borderTopWidth: 0.5,
    borderTopColor: "#CBD5E1",
    paddingTop: 4,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7,
    color: "#64748B",
  },
});

export function SummaryReportPdfDocument({
  data,
}: {
  data: SummaryReportPdfData;
}) {
  const { dashboard } = data;
  const { kpi, operationalMetrics } = dashboard;
  const periodLabel =
    dashboard.filters.applied.period === "all"
      ? "Semua Periode"
      : `${dashboard.filters.applied.period} (${formatPeriodLabel(
          dashboard.filters.applied.period
        )})`;

  return (
    <Document
      title={`Laporan Rekap Penagihan PLN - ${periodLabel}`}
      author="Web Monitoring Penagihan PLN - PT DEI"
    >
      <Page size="A4" style={styles.page}>
        {/* Kop */}
        <View style={styles.header} fixed>
          <View>
            <Text style={styles.company}>
              PT DEI — LAPORAN REKAP PENAGIHAN PRATUL &amp; TUL
            </Text>
            <Text style={styles.subtitle}>
              Periode: {periodLabel} • Cakupan: {data.scopeLabel} • Koordinator:{" "}
              {data.coordinatorFilterLabel}
            </Text>
            {dashboard.filters.applied.dateFrom ||
            dashboard.filters.applied.dateTo ? (
              <Text style={styles.subtitle}>
                Rentang Aktivitas (WIB):{" "}
                {dashboard.filters.applied.dateFrom
                  ? formatWibDateId(dashboard.filters.applied.dateFrom)
                  : "..."}{" "}
                s.d.{" "}
                {dashboard.filters.applied.dateTo
                  ? formatWibDateId(dashboard.filters.applied.dateTo)
                  : "..."}
              </Text>
            ) : null}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 8.5 }}>
              Rekap Operasional
            </Text>
            <Text style={styles.subtitle}>Dicetak: {data.printedAtWib}</Text>
          </View>
        </View>

        {/* 4 KPI */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Total Pelanggan</Text>
            <Text style={styles.kpiValue}>
              {kpi.totalPelanggan.toLocaleString("id-ID")}
            </Text>
            <Text style={styles.kpiSub}>Tunggakan terdaftar</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Total Tunggakan</Text>
            <Text style={[styles.kpiValue, { fontSize: 10 }]}>
              {formatRupiah(kpi.totalRupiahTunggakan)}
            </Text>
            <Text style={styles.kpiSub}>Akumulasi RPTAG + RPBK</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Sudah Dikunjungi</Text>
            <Text style={styles.kpiValue}>
              {kpi.sudahDikunjungi.toLocaleString("id-ID")}
            </Text>
            <Text style={styles.kpiSub}>
              {formatPercentId(kpi.persenDikunjungi)} realisasi kunjungan
            </Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Lunas</Text>
            <Text style={styles.kpiValue}>
              {kpi.lunas.toLocaleString("id-ID")}
            </Text>
            <Text style={styles.kpiSub}>
              {formatRupiah(kpi.rupiahLunas)} (
              {formatPercentId(kpi.persenRupiahLunas)})
            </Text>
          </View>
        </View>

        {/* Indikator Kualitas Operasional */}
        <View style={styles.opsRow}>
          <View style={styles.opsBox}>
            <Text style={{ color: "#64748B" }}>
              Bukti Valid ≤ {operationalMetrics.evidenceRadiusM} m
            </Text>
            <Text style={{ fontFamily: "Helvetica-Bold", marginTop: 2 }}>
              {operationalMetrics.validEvidencePct !== null
                ? `${formatPercentId(operationalMetrics.validEvidencePct)} (${operationalMetrics.validEvidenceCount}/${operationalMetrics.totalReportsWithPhoto})`
                : "Belum ada foto"}
            </Text>
          </View>
          <View style={styles.opsBox}>
            <Text style={{ color: "#64748B" }}>Cakupan Koordinat</Text>
            <Text style={{ fontFamily: "Helvetica-Bold", marginTop: 2 }}>
              {formatPercentId(operationalMetrics.coordinateCoveragePct)} (
              {operationalMetrics.coordinateCoverageCount.toLocaleString("id-ID")}
              )
            </Text>
          </View>
          <View style={styles.opsBox}>
            <Text style={{ color: "#64748B" }}>
              Kehadiran ({operationalMetrics.attendanceDateLabel})
            </Text>
            <Text style={{ fontFamily: "Helvetica-Bold", marginTop: 2 }}>
              {operationalMetrics.attendanceCheckedInCount} /{" "}
              {operationalMetrics.activeOfficersCount} petugas
            </Text>
          </View>
          <View style={styles.opsBox}>
            <Text style={{ color: "#64748B" }}>Anomali Belum Ditangani</Text>
            <Text style={{ fontFamily: "Helvetica-Bold", marginTop: 2 }}>
              {operationalMetrics.unhandledAnomaliesCount} /{" "}
              {operationalMetrics.totalAnomaliesCount}
            </Text>
          </View>
        </View>

        {/* 1. Perbandingan Pratul vs TUL */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>1. Perbandingan Pratul vs TUL</Text>
          <View style={styles.tableHeader}>
            <Text style={{ width: "18%" }}>Tahap</Text>
            <Text style={[{ width: "15%" }, styles.right]}>Pelanggan</Text>
            <Text style={[{ width: "24%" }, styles.right]}>Total Rupiah</Text>
            <Text style={[{ width: "16%" }, styles.right]}>Dikunjungi</Text>
            <Text style={[{ width: "11%" }, styles.right]}>Lunas</Text>
            <Text style={[{ width: "16%" }, styles.right]}>Rupiah Lunas</Text>
          </View>
          {dashboard.stageComparison.map((row) => (
            <View key={row.stage} style={styles.tableRow}>
              <Text style={{ width: "18%", fontFamily: "Helvetica-Bold" }}>
                {row.label}
              </Text>
              <Text style={[{ width: "15%" }, styles.right]}>
                {row.totalPelanggan.toLocaleString("id-ID")}
              </Text>
              <Text style={[{ width: "24%" }, styles.right]}>
                {formatRupiah(row.totalRupiah)}
              </Text>
              <Text style={[{ width: "16%" }, styles.right]}>
                {row.sudahDikunjungi.toLocaleString("id-ID")} (
                {formatPercentId(row.persenDikunjungi)})
              </Text>
              <Text style={[{ width: "11%" }, styles.right]}>
                {row.lunas.toLocaleString("id-ID")}
              </Text>
              <Text style={[{ width: "16%" }, styles.right]}>
                {formatRupiah(row.rupiahLunas)}
              </Text>
            </View>
          ))}
        </View>

        {/* 2. Distribusi Status Lapangan */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            2. Proporsi Status Lapangan — Berdasarkan Laporan Terbaru (
            {kpi.totalPelanggan.toLocaleString("id-ID")} Tunggakan)
          </Text>
          <View style={styles.tableHeader}>
            <Text style={{ width: "54%" }}>Status Lapangan</Text>
            <Text style={[{ width: "23%" }, styles.right]}>Jumlah</Text>
            <Text style={[{ width: "23%" }, styles.right]}>Persentase</Text>
          </View>
          {dashboard.statusDistribution.map((slice) => (
            <View key={slice.key} style={styles.tableRow}>
              <Text style={{ width: "54%" }}>{slice.label}</Text>
              <Text style={[{ width: "23%" }, styles.right]}>
                {slice.count.toLocaleString("id-ID")}
              </Text>
              <Text style={[{ width: "23%" }, styles.right]}>
                {formatPercentId(slice.percentage)}
              </Text>
            </View>
          ))}
        </View>

        {/* 3. Kinerja per Koordinator */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>3. Kinerja per Koordinator</Text>
          <View style={styles.tableHeader}>
            <Text style={{ width: "30%" }}>Koordinator</Text>
            <Text style={[{ width: "13%" }, styles.right]}>Pelanggan</Text>
            <Text style={[{ width: "24%" }, styles.right]}>Total Rupiah</Text>
            <Text style={[{ width: "18%" }, styles.right]}>Dikunjungi</Text>
            <Text style={[{ width: "15%" }, styles.right]}>Lunas</Text>
          </View>
          {dashboard.coordinatorPerformance.map((row) => (
            <View
              key={row.coordinatorId ?? "none"}
              style={styles.tableRow}
              wrap={false}
            >
              <Text style={{ width: "30%", fontFamily: "Helvetica-Bold" }}>
                {row.coordinatorName} ({row.officerCount} ptg)
              </Text>
              <Text style={[{ width: "13%" }, styles.right]}>
                {row.totalPelanggan.toLocaleString("id-ID")}
              </Text>
              <Text style={[{ width: "24%" }, styles.right]}>
                {formatRupiah(row.totalRupiah)}
              </Text>
              <Text style={[{ width: "18%" }, styles.right]}>
                {row.sudahDikunjungi.toLocaleString("id-ID")} (
                {formatPercentId(row.persenRealisasi)})
              </Text>
              <Text style={[{ width: "15%" }, styles.right]}>
                {row.lunas.toLocaleString("id-ID")}
              </Text>
            </View>
          ))}
        </View>

        {/* 4. Kinerja per Petugas */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>4. Kinerja per Petugas</Text>
          <View style={styles.tableHeader} fixed>
            <Text style={{ width: "24%" }}>Petugas</Text>
            <Text style={{ width: "22%" }}>Koordinator</Text>
            <Text style={[{ width: "11%" }, styles.right]}>Pelanggan</Text>
            <Text style={[{ width: "20%" }, styles.right]}>Total Rupiah</Text>
            <Text style={[{ width: "13%" }, styles.right]}>Realisasi</Text>
            <Text style={[{ width: "10%" }, styles.right]}>Lunas</Text>
          </View>
          {dashboard.officerPerformance.map((row) => (
            <View key={row.officerId} style={styles.tableRow} wrap={false}>
              <Text style={{ width: "24%" }}>{row.officerName}</Text>
              <Text style={{ width: "22%", color: "#475569" }}>
                {row.coordinatorName}
              </Text>
              <Text style={[{ width: "11%" }, styles.right]}>
                {row.totalPelanggan.toLocaleString("id-ID")}
              </Text>
              <Text style={[{ width: "20%" }, styles.right]}>
                {formatRupiah(row.totalRupiah)}
              </Text>
              <Text style={[{ width: "13%" }, styles.right]}>
                {row.sudahDikunjungi} ({formatPercentId(row.persenRealisasi)})
              </Text>
              <Text style={[{ width: "10%" }, styles.right]}>
                {row.lunas.toLocaleString("id-ID")}
              </Text>
            </View>
          ))}
        </View>

        <View style={styles.footer} fixed>
          <Text>
            Template sementara PT DEI (Asumsi #10 PRD) • Zona Waktu WIB •
            Dicetak oleh {data.printedByName}
          </Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              `Halaman ${pageNumber} dari ${totalPages}`
            }
          />
        </View>
      </Page>
    </Document>
  );
}
