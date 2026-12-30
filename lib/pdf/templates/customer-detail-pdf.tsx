/**
 * TEMPLATE SEMENTARA — Dokumen Detail Pelanggan (FR-28).
 * Tata letak PDF ini bersifat sementara sesuai Asumsi #10 Bagian 1.4 PRD
 * sampai format/contoh resmi PT DEI diterima. Modul terisolasi agar mudah diganti.
 * Menggunakan font built-in PDF (Helvetica & Courier) agar aman di Docker offline.
 */
import React from "react";
import {
  Document,
  Image,
  Page,
  StyleSheet,
  Text,
  View,
} from "@react-pdf/renderer";
import type { EmbeddedPdfPhoto } from "@/lib/pdf/helpers";

export interface CustomerDetailPdfData {
  printedAtWib: string;
  printedByName: string;
  customer: {
    idpel: string;
    name: string;
    address: string;
    gol: string;
    tarif: string;
    dayaText: string;
    noRbm: string;
    gardu: string;
    kodeBaca: string;
    hariBaca: string;
    maskedNik: string;
    phone1: string;
    phone2: string;
    activeCoordinateText: string;
    sourceCoordinateText: string;
    taggedCoordinateText: string;
  };
  arrears: Array<{
    periodRange: string;
    lbr: number;
    rptagText: string;
    rpbkText: string;
    totalText: string;
    stageLabel: string;
    kategori: string;
    officerName: string;
    coordinatorName: string;
    firstInputWib: string;
    paidStatusText: string;
  }>;
  reports: Array<{
    capturedAtWib: string;
    officerName: string;
    stageLabel: string;
    fieldStatusLabel: string;
    reviewStatusLabel: string;
    coordinateText: string;
    distanceText: string;
    note: string;
    reviewSummary: string;
  }>;
  photos: EmbeddedPdfPhoto[];
}

const styles = StyleSheet.create({
  page: {
    fontFamily: "Helvetica",
    fontSize: 9,
    color: "#0F172A",
    paddingTop: 28,
    paddingBottom: 38,
    paddingHorizontal: 30,
    backgroundColor: "#FFFFFF",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    borderBottomWidth: 1.5,
    borderBottomColor: "#0F172A",
    paddingBottom: 8,
    marginBottom: 12,
  },
  company: {
    fontSize: 12,
    fontFamily: "Helvetica-Bold",
    color: "#0F172A",
  },
  subtitle: {
    fontSize: 8.5,
    color: "#475569",
    marginTop: 2,
  },
  docBadge: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    alignItems: "flex-end",
  },
  docTitle: {
    fontSize: 9.5,
    fontFamily: "Helvetica-Bold",
    color: "#1E40AF",
  },
  docMeta: {
    fontSize: 7.5,
    color: "#475569",
    marginTop: 2,
  },
  section: {
    marginBottom: 11,
  },
  sectionTitle: {
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    color: "#0F172A",
    backgroundColor: "#F1F5F9",
    borderLeftWidth: 3,
    borderLeftColor: "#1D4ED8",
    paddingVertical: 4,
    paddingHorizontal: 7,
    marginBottom: 6,
  },
  gridTwo: {
    flexDirection: "row",
    gap: 12,
  },
  col: {
    flex: 1,
  },
  kvRow: {
    flexDirection: "row",
    paddingVertical: 2.2,
    borderBottomWidth: 0.5,
    borderBottomColor: "#E2E8F0",
  },
  kvLabel: {
    width: 92,
    fontSize: 8.5,
    color: "#475569",
  },
  kvValue: {
    flex: 1,
    fontSize: 8.5,
    color: "#0F172A",
  },
  mono: {
    fontFamily: "Courier",
    fontSize: 8.5,
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#F8FAFC",
    borderWidth: 0.75,
    borderColor: "#CBD5E1",
    paddingVertical: 4,
    paddingHorizontal: 4,
    fontFamily: "Helvetica-Bold",
    fontSize: 7.8,
    color: "#334155",
  },
  tableRow: {
    flexDirection: "row",
    borderLeftWidth: 0.75,
    borderRightWidth: 0.75,
    borderBottomWidth: 0.75,
    borderColor: "#E2E8F0",
    paddingVertical: 4,
    paddingHorizontal: 4,
    fontSize: 7.8,
  },
  right: {
    textAlign: "right",
  },
  reportCard: {
    borderWidth: 0.75,
    borderColor: "#CBD5E1",
    borderRadius: 4,
    padding: 6,
    marginBottom: 5,
    backgroundColor: "#F8FAFC",
  },
  reportHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 3,
  },
  reportStatus: {
    fontFamily: "Helvetica-Bold",
    fontSize: 8.5,
    color: "#0F172A",
  },
  reportMeta: {
    fontSize: 7.8,
    color: "#475569",
  },
  photoGrid: {
    flexDirection: "row",
    gap: 8,
  },
  photoBox: {
    flex: 1,
    borderWidth: 0.75,
    borderColor: "#CBD5E1",
    borderRadius: 4,
    padding: 5,
    backgroundColor: "#FFFFFF",
  },
  photoImg: {
    width: "100%",
    height: 110,
    objectFit: "cover",
    borderRadius: 2,
    marginBottom: 4,
  },
  photoFallback: {
    height: 110,
    backgroundColor: "#F1F5F9",
    justifyContent: "center",
    alignItems: "center",
    padding: 6,
    marginBottom: 4,
  },
  photoCaption: {
    fontSize: 7.2,
    color: "#475569",
  },
  footer: {
    position: "absolute",
    bottom: 14,
    left: 30,
    right: 30,
    borderTopWidth: 0.5,
    borderTopColor: "#CBD5E1",
    paddingTop: 5,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7.2,
    color: "#64748B",
  },
});

export function CustomerDetailPdfDocument({
  data,
}: {
  data: CustomerDetailPdfData;
}) {
  return (
    <Document
      title={`Detail Pelanggan ${data.customer.idpel}`}
      author="Web Monitoring Penagihan PLN - PT DEI"
    >
      <Page size="A4" style={styles.page}>
        {/* Kop Surat */}
        <View style={styles.header}>
          <View>
            <Text style={styles.company}>PT DEI — MONITORING PENAGIHAN PLN</Text>
            <Text style={styles.subtitle}>
              Dokumen Ringkasan Detail Pelanggan &amp; Bukti Kunjungan Lapangan
            </Text>
          </View>
          <View style={styles.docBadge}>
            <Text style={styles.docTitle}>IDPEL: {data.customer.idpel}</Text>
            <Text style={styles.docMeta}>Dicetak: {data.printedAtWib}</Text>
          </View>
        </View>

        {/* 1. Profil Pelanggan & Koordinat */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>1. Profil Pelanggan &amp; Lokasi</Text>
          <View style={styles.gridTwo}>
            <View style={styles.col}>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>IDPEL</Text>
                <Text style={[styles.kvValue, styles.mono]}>
                  {data.customer.idpel}
                </Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Nama Pelanggan</Text>
                <Text style={[styles.kvValue, { fontFamily: "Helvetica-Bold" }]}>
                  {data.customer.name}
                </Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Alamat</Text>
                <Text style={styles.kvValue}>{data.customer.address}</Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>GOL / TRF / Daya</Text>
                <Text style={styles.kvValue}>
                  {data.customer.gol} / {data.customer.tarif} /{" "}
                  {data.customer.dayaText}
                </Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>NIK (Tersamar)</Text>
                <Text style={[styles.kvValue, styles.mono]}>
                  {data.customer.maskedNik}
                </Text>
              </View>
            </View>

            <View style={styles.col}>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Kode / Hari Baca</Text>
                <Text style={styles.kvValue}>
                  {data.customer.kodeBaca} / {data.customer.hariBaca}
                </Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Gardu / No. RBM</Text>
                <Text style={styles.kvValue}>
                  {data.customer.gardu} / {data.customer.noRbm}
                </Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Nomor HP 1 / 2</Text>
                <Text style={[styles.kvValue, styles.mono]}>
                  {data.customer.phone1} | {data.customer.phone2}
                </Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Koordinat Aktif</Text>
                <Text style={[styles.kvValue, styles.mono]}>
                  {data.customer.activeCoordinateText}
                </Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={styles.kvLabel}>Sumber / Tagging</Text>
                <Text style={[styles.kvValue, { fontSize: 7.5 }]}>
                  Src: {data.customer.sourceCoordinateText} | Tag:{" "}
                  {data.customer.taggedCoordinateText}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* 2. Rincian Tunggakan */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>2. Rincian Tunggakan</Text>
          <View style={styles.tableHeader}>
            <Text style={{ width: "14%" }}>Periode</Text>
            <Text style={[{ width: "6%" }, styles.right]}>LBR</Text>
            <Text style={[{ width: "14%" }, styles.right]}>RPTAG</Text>
            <Text style={[{ width: "12%" }, styles.right]}>RPBK</Text>
            <Text style={[{ width: "15%" }, styles.right]}>TOTAL</Text>
            <Text style={{ width: "11%" }}>Tahap</Text>
            <Text style={{ width: "15%" }}>Petugas / Kodir</Text>
            <Text style={{ width: "13%" }}>Pembayaran</Text>
          </View>
          {data.arrears.length === 0 ? (
            <View style={styles.tableRow}>
              <Text>Tidak ada catatan tunggakan.</Text>
            </View>
          ) : (
            data.arrears.map((item, idx) => (
              <View key={idx} style={styles.tableRow}>
                <Text style={[{ width: "14%" }, styles.mono]}>
                  {item.periodRange}
                </Text>
                <Text style={[{ width: "6%" }, styles.right]}>{item.lbr}</Text>
                <Text style={[{ width: "14%" }, styles.right]}>
                  {item.rptagText}
                </Text>
                <Text style={[{ width: "12%" }, styles.right]}>
                  {item.rpbkText}
                </Text>
                <Text
                  style={[
                    { width: "15%", fontFamily: "Helvetica-Bold" },
                    styles.right,
                  ]}
                >
                  {item.totalText}
                </Text>
                <Text style={{ width: "11%" }}>
                  {item.stageLabel}
                  {item.kategori !== "—" ? `\n${item.kategori}` : ""}
                </Text>
                <Text style={{ width: "15%" }}>
                  {item.officerName}
                  {"\n"}
                  {item.coordinatorName}
                </Text>
                <Text style={{ width: "13%" }}>{item.paidStatusText}</Text>
              </View>
            ))
          )}
        </View>

        {/* 3. Riwayat Laporan Lapangan */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            3. Riwayat Laporan Lapangan Terbaru ({data.reports.length})
          </Text>
          {data.reports.length === 0 ? (
            <Text style={{ fontSize: 8.5, color: "#64748B" }}>
              Belum ada laporan kunjungan lapangan untuk pelanggan ini.
            </Text>
          ) : (
            data.reports.slice(0, 5).map((rep, idx) => (
              <View key={idx} style={styles.reportCard} wrap={false}>
                <View style={styles.reportHeader}>
                  <Text style={styles.reportStatus}>
                    {rep.fieldStatusLabel} — {rep.reviewStatusLabel} (
                    {rep.stageLabel})
                  </Text>
                  <Text style={styles.reportMeta}>{rep.capturedAtWib}</Text>
                </View>
                <Text style={styles.reportMeta}>
                  Petugas: {rep.officerName} • Titik: {rep.coordinateText} •
                  Jarak: {rep.distanceText}
                </Text>
                {rep.note ? (
                  <Text style={{ fontSize: 8.2, marginTop: 2 }}>
                    Catatan: {rep.note}
                  </Text>
                ) : null}
                {rep.reviewSummary ? (
                  <Text
                    style={{ fontSize: 7.8, color: "#334155", marginTop: 2 }}
                  >
                    Pengesahan: {rep.reviewSummary}
                  </Text>
                ) : null}
              </View>
            ))
          )}
        </View>

        {/* 4. Foto Bukti Lapangan (maks 3) */}
        <View style={styles.section} wrap={false}>
          <Text style={styles.sectionTitle}>
            4. Foto Bukti Lapangan Terbaru (Maks. 3 Foto)
          </Text>
          {data.photos.length === 0 ? (
            <Text style={{ fontSize: 8.5, color: "#64748B" }}>
              Belum ada foto bukti terlampir pada laporan pelanggan ini.
            </Text>
          ) : (
            <View style={styles.photoGrid}>
              {data.photos.slice(0, 3).map((photo) => (
                <View key={photo.slot} style={styles.photoBox}>
                  {photo.dataUri ? (
                    // eslint-disable-next-line jsx-a11y/alt-text
                    <Image src={photo.dataUri} style={styles.photoImg} />
                  ) : (
                    <View style={styles.photoFallback}>
                      <Text style={{ fontSize: 7.5, color: "#64748B" }}>
                        {photo.fallbackText}
                      </Text>
                    </View>
                  )}
                  <Text
                    style={[
                      styles.photoCaption,
                      { fontFamily: "Helvetica-Bold", color: "#0F172A" },
                    ]}
                  >
                    Foto Bukti #{photo.slot}
                  </Text>
                  <Text style={styles.photoCaption}>{photo.capturedAtWib}</Text>
                  <Text style={[styles.photoCaption, styles.mono]}>
                    {photo.coordinateText}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Footer */}
        <View style={styles.footer} fixed>
          <Text>
            Template sementara PT DEI (Asumsi #10 PRD) • NIK tersamar (UU PDP) •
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
