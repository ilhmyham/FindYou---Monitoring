/**
 * TEMPLATE SEMENTARA — Berita Acara Eksekusi / Bongkar (FR-31).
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

export interface BaBongkarPdfData {
  documentNumber: string;
  documentTitle: string;
  actionTypeLabel: string;
  printedAtWib: string;
  printedByName: string;
  customer: {
    idpel: string;
    name: string;
    address: string;
    gol: string;
    tarif: string;
    dayaText: string;
    gardu: string;
    kodeBaca: string;
    maskedNik: string;
    phone1: string;
    phone2: string;
  };
  arrear: {
    periodRange: string;
    lbr: number;
    rptagText: string;
    rpbkText: string;
    totalText: string;
    stageLabel: string;
    kategori: string;
  };
  execution: {
    reportId: string;
    officerName: string;
    officerUsername: string;
    coordinatorName: string;
    capturedAtWib: string;
    receivedAtWib: string;
    reportCoordinateText: string;
    customerCoordinateText: string;
    distanceText: string;
    note: string;
    reviewStatusLabel: string;
    reviewerName: string;
    reviewedAtWib: string;
    reviewNote: string;
  };
  photos: EmbeddedPdfPhoto[];
}

const styles = StyleSheet.create({
  page: {
    fontFamily: "Helvetica",
    fontSize: 9,
    color: "#0F172A",
    paddingTop: 28,
    paddingBottom: 38,
    paddingHorizontal: 32,
    backgroundColor: "#FFFFFF",
  },
  kop: {
    borderBottomWidth: 2,
    borderBottomColor: "#0F172A",
    paddingBottom: 8,
    marginBottom: 12,
    alignItems: "center",
  },
  kopCompany: {
    fontSize: 12.5,
    fontFamily: "Helvetica-Bold",
    letterSpacing: 0.4,
  },
  kopSub: {
    fontSize: 8.5,
    color: "#475569",
    marginTop: 2,
  },
  titleBlock: {
    alignItems: "center",
    marginBottom: 12,
  },
  docTitle: {
    fontSize: 11.5,
    fontFamily: "Helvetica-Bold",
    textDecoration: "underline",
  },
  docNumber: {
    fontFamily: "Courier",
    fontSize: 9,
    color: "#334155",
    marginTop: 3,
  },
  intro: {
    fontSize: 8.8,
    lineHeight: 1.45,
    marginBottom: 10,
    textAlign: "justify",
  },
  sectionTitle: {
    fontSize: 9.5,
    fontFamily: "Helvetica-Bold",
    backgroundColor: "#F1F5F9",
    borderLeftWidth: 3,
    borderLeftColor: "#DC2626",
    paddingVertical: 3.5,
    paddingHorizontal: 7,
    marginBottom: 6,
  },
  section: {
    marginBottom: 10,
  },
  kvRow: {
    flexDirection: "row",
    paddingVertical: 2.3,
    borderBottomWidth: 0.5,
    borderBottomColor: "#E2E8F0",
  },
  kvLabel: {
    width: 130,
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
  reviewBox: {
    borderWidth: 0.75,
    borderColor: "#CBD5E1",
    borderRadius: 4,
    backgroundColor: "#F8FAFC",
    padding: 7,
    marginTop: 4,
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
  },
  photoImg: {
    width: "100%",
    height: 115,
    objectFit: "cover",
    borderRadius: 2,
    marginBottom: 4,
  },
  photoFallback: {
    height: 115,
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
  signRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 18,
    gap: 14,
  },
  signCol: {
    flex: 1,
    alignItems: "center",
  },
  signRole: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    marginBottom: 42,
    textAlign: "center",
  },
  signLine: {
    borderTopWidth: 0.75,
    borderTopColor: "#0F172A",
    width: "90%",
    paddingTop: 3,
    textAlign: "center",
    fontSize: 8.3,
  },
  footer: {
    position: "absolute",
    bottom: 14,
    left: 32,
    right: 32,
    borderTopWidth: 0.5,
    borderTopColor: "#CBD5E1",
    paddingTop: 5,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7.2,
    color: "#64748B",
  },
});

export function BaBongkarPdfDocument({ data }: { data: BaBongkarPdfData }) {
  return (
    <Document
      title={`${data.documentTitle} - ${data.customer.idpel}`}
      author="Web Monitoring Penagihan PLN - PT DEI"
    >
      <Page size="A4" style={styles.page}>
        {/* Kop */}
        <View style={styles.kop}>
          <Text style={styles.kopCompany}>
            PT DEI — OPERASIONAL PENAGIHAN TUNGGAKAN PLN
          </Text>
          <Text style={styles.kopSub}>
            Dokumen Resmi Lapangan (Template Sementara Menunggu Format PT DEI)
          </Text>
        </View>

        {/* Judul & Nomor Dokumen */}
        <View style={styles.titleBlock}>
          <Text style={styles.docTitle}>{data.documentTitle}</Text>
          <Text style={styles.docNumber}>Nomor: {data.documentNumber}</Text>
        </View>

        <Text style={styles.intro}>
          Pada waktu {data.execution.capturedAtWib}, telah dilaksanakan tindakan
          lapangan berupa {data.actionTypeLabel} oleh petugas pelaksana{" "}
          {data.execution.officerName} di bawah pengawasan Koordinator{" "}
          {data.execution.coordinatorName} terhadap pelanggan dengan rincian
          sebagai berikut:
        </Text>

        {/* 1. Data Pelanggan & Tunggakan */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            1. Identitas Pelanggan &amp; Rincian Tunggakan
          </Text>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>ID Pelanggan (IDPEL)</Text>
            <Text
              style={[
                styles.kvValue,
                styles.mono,
                { fontFamily: "Helvetica-Bold" },
              ]}
            >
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
            <Text style={styles.kvLabel}>GOL / Tarif / Daya</Text>
            <Text style={styles.kvValue}>
              {data.customer.gol} / {data.customer.tarif} /{" "}
              {data.customer.dayaText}
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>Gardu / Kode Baca</Text>
            <Text style={styles.kvValue}>
              {data.customer.gardu} / {data.customer.kodeBaca}
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>NIK KTP (Tersamar)</Text>
            <Text style={[styles.kvValue, styles.mono]}>
              {data.customer.maskedNik}
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>Nomor HP</Text>
            <Text style={[styles.kvValue, styles.mono]}>
              {data.customer.phone1} | {data.customer.phone2}
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>Periode &amp; Lembar</Text>
            <Text style={styles.kvValue}>
              {data.arrear.periodRange} ({data.arrear.lbr} bulan) • Tahap{" "}
              {data.arrear.stageLabel} • Kategori {data.arrear.kategori}
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>RPTAG / RPBK / TOTAL</Text>
            <Text style={[styles.kvValue, { fontFamily: "Helvetica-Bold" }]}>
              {data.arrear.rptagText} + {data.arrear.rpbkText} ={" "}
              {data.arrear.totalText}
            </Text>
          </View>
        </View>

        {/* 2. Detail Eksekusi & Pengesahan */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            2. Pelaksanaan Eksekusi &amp; Pengesahan Koordinator
          </Text>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>Tindakan Eksekusi</Text>
            <Text style={[styles.kvValue, { fontFamily: "Helvetica-Bold" }]}>
              {data.actionTypeLabel}
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>Petugas / Koordinator</Text>
            <Text style={styles.kvValue}>
              {data.execution.officerName} (@{data.execution.officerUsername}) /{" "}
              {data.execution.coordinatorName}
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>Waktu Ambil / Terima (WIB)</Text>
            <Text style={styles.kvValue}>
              {data.execution.capturedAtWib} / {data.execution.receivedAtWib}
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>Koordinat &amp; Jarak Bukti</Text>
            <Text style={[styles.kvValue, styles.mono]}>
              {data.execution.reportCoordinateText} (Jarak:{" "}
              {data.execution.distanceText})
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>Koordinat Pelanggan</Text>
            <Text style={[styles.kvValue, styles.mono]}>
              {data.execution.customerCoordinateText}
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>Catatan Lapangan</Text>
            <Text style={styles.kvValue}>{data.execution.note}</Text>
          </View>

          <View style={styles.reviewBox}>
            <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 8.5 }}>
              Status Pengesahan Kodir: {data.execution.reviewStatusLabel}
            </Text>
            <Text style={{ fontSize: 8, color: "#475569", marginTop: 2 }}>
              Pengesah: {data.execution.reviewerName} • Waktu:{" "}
              {data.execution.reviewedAtWib}
            </Text>
            {data.execution.reviewNote ? (
              <Text style={{ fontSize: 8, color: "#334155", marginTop: 2 }}>
                Catatan Pengesahan: {data.execution.reviewNote}
              </Text>
            ) : null}
          </View>
        </View>

        {/* 3. Bukti Foto */}
        <View style={styles.section} wrap={false}>
          <Text style={styles.sectionTitle}>3. Dokumentasi Foto Bukti</Text>
          {data.photos.length === 0 ? (
            <Text style={{ fontSize: 8.5, color: "#64748B" }}>
              Tidak ada foto bukti pada laporan ini.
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

        {/* 4. Kolom Tanda Tangan */}
        <View style={styles.signRow} wrap={false}>
          <View style={styles.signCol}>
            <Text style={styles.signRole}>Petugas Pelaksana</Text>
            <Text style={styles.signLine}>{data.execution.officerName}</Text>
          </View>
          <View style={styles.signCol}>
            <Text style={styles.signRole}>Koordinator (Kodir)</Text>
            <Text style={styles.signLine}>
              {data.execution.coordinatorName}
            </Text>
          </View>
          <View style={styles.signCol}>
            <Text style={styles.signRole}>Pelanggan / Saksi</Text>
            <Text style={styles.signLine}>( ................................ )</Text>
          </View>
        </View>

        <View style={styles.footer} fixed>
          <Text>
            ID Laporan: {data.execution.reportId} • Template sementara PT DEI •
            Dicetak {data.printedAtWib} oleh {data.printedByName}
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
