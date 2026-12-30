import ExcelJS from "exceljs";
import { PassThrough } from "node:stream";
import type { AuthenticatedUser } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import {
  ARREARS_EXTRA_COLUMNS,
  EXCEL_TEMPLATE_COLUMNS,
} from "@/lib/imports/constants";
import {
  buildQaWhereClause,
  iterateQaExportBatches,
  type QaFilterParams,
  type QaRowItem,
} from "@/lib/qa/queries";

const FORMULA_INJECTION_REGEX = /^[=+\-@\t\r]/;

/**
 * Cegah Excel Formula Injection (CSV/XLSX injection) pada sel teks dari input user/Excel.
 * Jangan pernah dipanggil untuk angka numerik atau koordinat negatif.
 */
export function neutralizeExcelFormula(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (str.length === 0) return "";
  if (FORMULA_INJECTION_REGEX.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Konversi 1 baris QA menjadi larik 37 nilai sel persis urutan Bagian 6.3 PRD.
 */
export function buildQaExcelRowValues(
  rowNumber: number,
  row: QaRowItem
): (string | number | null)[] {
  const extraValues = ARREARS_EXTRA_COLUMNS.map((col) =>
    neutralizeExcelFormula(row.extra[col] ?? "")
  );

  return [
    rowNumber, // 1. NO (numerik)
    neutralizeExcelFormula(row.idpel), // 2. IDPEL (teks 12 karakter)
    neutralizeExcelFormula(row.noRbm), // 3. NO RBM
    neutralizeExcelFormula(row.gardu), // 4. NAMA GARDU
    neutralizeExcelFormula(row.kodeBaca), // 5. KODE BACA
    neutralizeExcelFormula(row.hariBaca), // 6. HARI BACA
    neutralizeExcelFormula(row.petugas), // 7. PETUGAS
    neutralizeExcelFormula(row.kodir), // 8. KODIR
    neutralizeExcelFormula(row.namaPelanggan), // 9. NAMA PELANGGAN
    neutralizeExcelFormula(row.alamat), // 10. ALAMAT
    neutralizeExcelFormula(row.gol), // 11. GOL
    neutralizeExcelFormula(row.trf), // 12. TRF
    row.daya !== null ? Number(row.daya) : null, // 13. DAYA (numerik)
    neutralizeExcelFormula(row.blAwal), // 14. BL Awal
    neutralizeExcelFormula(row.blAkhir), // 15. BL Akhir
    Number(row.lbr), // 16. LBR (numerik)
    Number(row.rptag), // 17. RPTAG (numerik)
    Number(row.rpbk), // 18. RPBK (numerik)
    Number(row.total), // 19. TOTAL (numerik)
    row.latitude !== null ? Number(row.latitude) : null, // 20. LATITUDE (numerik, boleh negatif)
    row.longitude !== null ? Number(row.longitude) : null, // 21. LONGITUDE (numerik, boleh negatif)
    neutralizeExcelFormula(row.cluster2), // 22. CLUSTER 2
    neutralizeExcelFormula(row.cluster3), // 23. CLUSTER 3
    neutralizeExcelFormula(row.tglBayar ?? ""), // 24. TGL BAYAR (WIB dari sistem)
    neutralizeExcelFormula(row.status), // 25. STATUS (dari sistem)
    neutralizeExcelFormula(row.kategori), // 26. KATEGORI
    ...extraValues, // 27-37. Extra JSONB
  ];
}

const COLUMN_WIDTHS: number[] = [
  7, // NO
  16, // IDPEL
  14, // NO RBM
  18, // NAMA GARDU
  12, // KODE BACA
  11, // HARI BACA
  22, // PETUGAS
  24, // KODIR
  28, // NAMA PELANGGAN
  36, // ALAMAT
  10, // GOL
  10, // TRF
  10, // DAYA
  10, // BL Awal
  10, // BL Akhir
  7, // LBR
  15, // RPTAG
  15, // RPBK
  16, // TOTAL
  14, // LATITUDE
  14, // LONGITUDE
  16, // CLUSTER 2
  16, // CLUSTER 3
  20, // TGL BAYAR
  28, // STATUS
  16, // KATEGORI
  14, // PRATUL
  14, // TO CETAK1
  14, // TO CETAK2
  15, // CETAK PRATUL
  14, // LUNAS ALAMI
  18, // KET LUNAS ALAMI
  12, // LUNAS
  18, // SEGMENTASI SEPT
  16, // SEGMENTASI
  24, // KETERANGAN JAM PRATUL
  14, // JAM LUNAS
];

/**
 * Bangun Web ReadableStream .xlsx secara streaming (ExcelJS WorkbookWriter)
 * langsung ke HTTP response tanpa menulis file sementara ke disk/public.
 */
export function createQaExcelWebStream(
  actor: AuthenticatedUser,
  rawParams: QaFilterParams
): ReadableStream<Uint8Array> {
  const passThrough = new PassThrough();

  const webStream = new ReadableStream<Uint8Array>({
    start(controller) {
      passThrough.on("data", (chunk: Buffer) => {
        controller.enqueue(new Uint8Array(chunk));
      });
      passThrough.on("end", () => {
        controller.close();
      });
      passThrough.on("error", (err) => {
        controller.error(err);
      });
    },
    cancel() {
      passThrough.destroy();
    },
  });

  // Jalankan penulisan streaming secara asinkron
  void (async () => {
    try {
      const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
        stream: passThrough,
        useStyles: true,
        useSharedStrings: false,
      });

      const worksheet = workbook.addWorksheet("Data QA", {
        views: [{ state: "frozen", ySplit: 1, xSplit: 2 }],
      });

      // Set kolom persis 37 header Bagian 6.3 PRD
      worksheet.columns = EXCEL_TEMPLATE_COLUMNS.map((header, idx) => ({
        header,
        key: `col_${idx + 1}`,
        width: COLUMN_WIDTHS[idx] ?? 15,
      }));

      // Styling header baris 1
      const headerRow = worksheet.getRow(1);
      headerRow.font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
      headerRow.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFF1F5F9" },
      };
      headerRow.commit();

      const built = buildQaWhereClause(actor, rawParams);
      let rowNum = 0;

      for await (const batch of iterateQaExportBatches(actor, rawParams, 1000)) {
        for (const item of batch) {
          rowNum += 1;
          const values = buildQaExcelRowValues(rowNum, item);
          const excelRow = worksheet.addRow(values);

          // Pastikan IDPEL (kolom 2) dan BL Awal/Akhir (kolom 14,15) berformat teks '@'
          excelRow.getCell(2).numFmt = "@";
          excelRow.getCell(14).numFmt = "@";
          excelRow.getCell(15).numFmt = "@";

          // Format angka standar untuk nominal & daya
          excelRow.getCell(13).numFmt = "#,##0";
          excelRow.getCell(16).numFmt = "#,##0";
          excelRow.getCell(17).numFmt = "#,##0";
          excelRow.getCell(18).numFmt = "#,##0";
          excelRow.getCell(19).numFmt = "#,##0";

          excelRow.commit();
        }
      }

      await worksheet.commit();
      await workbook.commit();

      // Catat audit log ekspor (siapa, kapan, filter, jumlah baris)
      try {
        await writeAuditLog({
          actorId: actor.id,
          action: "export",
          entity: "qa_export",
          entityId: `xlsx-${Date.now()}`,
          afterData: {
            format: "xlsx",
            rowCount: rowNum,
            columnsCount: EXCEL_TEMPLATE_COLUMNS.length,
            filters: built.appliedSummary,
          },
        });
      } catch (auditErr) {
        console.error("[QA Export] Gagal mencatat audit log ekspor:", auditErr);
      }
    } catch (err) {
      console.error("[QA Export] Gagal membuat stream Excel:", err);
      passThrough.destroy(err instanceof Error ? err : new Error(String(err)));
    }
  })();

  return webStream;
}
