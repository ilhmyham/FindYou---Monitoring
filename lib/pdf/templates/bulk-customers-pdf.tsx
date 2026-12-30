/**
 * TEMPLATE SEMENTARA — Cetak PDF Massal Terfilter (FR-27).
 * Tata letak PDF ini bersifat sementara sesuai Asumsi #10 Bagian 1.4 PRD
 * sampai format/contoh resmi PT DEI diterima. Modul terisolasi agar mudah diganti.
 * Menggunakan font built-in PDF (Helvetica & Courier) agar aman di Docker offline.
 */
import React from "react";
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

export interface BulkCustomerPdfRow {
  no: number;
  idpel: string;
  customerName: string;
  address: string;
  kodeBaca: string;
  periodRange: string;
  lbr: number;
  totalText: string;
  stageLabel: string;
  officerName: string;
  coordinatorName: string;
  firstInputWib: string;
  statusText: string;
}

export interface BulkCustomersPdfData {
  printedAtWib: string;
  printedByName: string;
  filterSummaryText: string;
  totalCount: number;
  totalRupiahText: string;
  rows: BulkCustomerPdfRow[];
}

const styles = StyleSheet.create({
  page: {
    fontFamily: "Helvetica",
    fontSize: 8,
    color: "#0F172A",
    paddingTop: 24,
    paddingBottom: 34,
    paddingHorizontal: 22,
    backgroundColor: "#FFFFFF",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderBottomWidth: 1.5,
    borderBottomColor: "#0F172A",
    paddingBottom: 7,
    marginBottom: 8,
  },
  title: {
    fontSize: 11.5,
    fontFamily: "Helvetica-Bold",
    color: "#0F172A",
  },
  subtitle: {
    fontSize: 8,
    color: "#475569",
    marginTop: 2,
  },
  summaryBox: {
    flexDirection: "row",
    justifyContent: "space-between",
    backgroundColor: "#F8FAFC",
    borderWidth: 0.75,
    borderColor: "#CBD5E1",
    borderRadius: 4,
    paddingVertical: 5,
    paddingHorizontal: 8,
    marginBottom: 8,
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    borderWidth: 0.75,
    borderColor: "#CBD5E1",
    paddingVertical: 4,
    paddingHorizontal: 4,
    fontFamily: "Helvetica-Bold",
    fontSize: 7.4,
    color: "#334155",
  },
  tableRow: {
    flexDirection: "row",
    borderLeftWidth: 0.75,
    borderRightWidth: 0.75,
    borderBottomWidth: 0.5,
    borderColor: "#CBD5E1",
    paddingVertical: 3.5,
    paddingHorizontal: 4,
    fontSize: 7.2,
  },
  altRow: {
    backgroundColor: "#FAFCFF",
  },
  mono: {
    fontFamily: "Courier",
  },
  right: {
    textAlign: "right",
  },
  footer: {
    position: "absolute",
    bottom: 12,
    left: 22,
    right: 22,
    borderTopWidth: 0.5,
    borderTopColor: "#CBD5E1",
    paddingTop: 4,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7,
    color: "#64748B",
  },
});

export function BulkCustomersPdfDocument({
  data,
}: {
  data: BulkCustomersPdfData;
}) {
  return (
    <Document
      title="Daftar Pelanggan Tunggakan PLN (Massal)"
      author="Web Monitoring Penagihan PLN - PT DEI"
    >
      <Page size="A4" orientation="landscape" style={styles.page}>
        <View style={styles.header} fixed>
          <View>
            <Text style={styles.title}>
              PT DEI — DAFTAR PENAGIHAN TUNGGAKAN PELANGGAN (CETAK MASSAL)
            </Text>
            <Text style={styles.subtitle}>
              Filter: {data.filterSummaryText}
            </Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 8.5 }}>
              Total: {data.totalCount.toLocaleString("id-ID")} Pelanggan
            </Text>
            <Text style={styles.subtitle}>Dicetak: {data.printedAtWib}</Text>
          </View>
        </View>

        <View style={styles.summaryBox}>
          <Text>
            Jumlah Baris:{" "}
            <Text style={{ fontFamily: "Helvetica-Bold" }}>
              {data.totalCount.toLocaleString("id-ID")}
            </Text>
          </Text>
          <Text>
            Akumulasi Total Tunggakan:{" "}
            <Text style={{ fontFamily: "Helvetica-Bold" }}>
              {data.totalRupiahText}
            </Text>
          </Text>
          <Text>Zona Waktu: WIB (Asia/Jakarta)</Text>
        </View>

        {/* Header Tabel */}
        <View style={styles.tableHeader} fixed>
          <Text style={[{ width: "4%" }, styles.right]}>NO</Text>
          <Text style={{ width: "11%", paddingLeft: 4 }}>IDPEL</Text>
          <Text style={{ width: "19%" }}>NAMA &amp; ALAMAT</Text>
          <Text style={{ width: "7%" }}>KD BACA</Text>
          <Text style={{ width: "9%" }}>PERIODE</Text>
          <Text style={[{ width: "4%" }, styles.right]}>LBR</Text>
          <Text style={[{ width: "11%" }, styles.right]}>TOTAL (RP)</Text>
          <Text style={{ width: "6%", paddingLeft: 4 }}>TAHAP</Text>
          <Text style={{ width: "13%" }}>PETUGAS / KODIR</Text>
          <Text style={{ width: "16%" }}>STATUS &amp; FIRST INPUT</Text>
        </View>

        {data.rows.map((row, idx) => (
          <View
            key={row.no}
            style={[styles.tableRow, idx % 2 === 1 ? styles.altRow : {}]}
            wrap={false}
          >
            <Text style={[{ width: "4%" }, styles.right]}>{row.no}</Text>
            <Text style={[{ width: "11%", paddingLeft: 4 }, styles.mono]}>
              {row.idpel}
            </Text>
            <View style={{ width: "19%", paddingRight: 4 }}>
              <Text style={{ fontFamily: "Helvetica-Bold" }}>
                {row.customerName}
              </Text>
              <Text style={{ fontSize: 6.7, color: "#475569" }}>
                {row.address}
              </Text>
            </View>
            <Text style={[{ width: "7%" }, styles.mono]}>{row.kodeBaca}</Text>
            <Text style={[{ width: "9%" }, styles.mono]}>
              {row.periodRange}
            </Text>
            <Text style={[{ width: "4%" }, styles.right]}>{row.lbr}</Text>
            <Text
              style={[
                { width: "11%", fontFamily: "Helvetica-Bold" },
                styles.right,
              ]}
            >
              {row.totalText}
            </Text>
            <Text style={{ width: "6%", paddingLeft: 4 }}>
              {row.stageLabel}
            </Text>
            <View style={{ width: "13%", paddingRight: 4 }}>
              <Text>{row.officerName}</Text>
              <Text style={{ fontSize: 6.7, color: "#64748B" }}>
                {row.coordinatorName}
              </Text>
            </View>
            <View style={{ width: "16%" }}>
              <Text>{row.statusText}</Text>
              <Text style={{ fontSize: 6.7, color: "#64748B" }}>
                {row.firstInputWib}
              </Text>
            </View>
          </View>
        ))}

        <View style={styles.footer} fixed>
          <Text>
            Template sementara PT DEI (Asumsi #10 PRD) • NIK tersamar / tidak
            ditampilkan • Dicetak oleh {data.printedByName}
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
