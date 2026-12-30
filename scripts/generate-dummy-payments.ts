import { promises as fs } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import "../db/register-env";
import { pool } from "../db";

/**
 * Generator file uji pembayaran fiktif (.xlsx dan .csv header non-standar)
 * untuk verifikasi Tahap 8 (Rekonsiliasi Pembayaran SPV/MU).
 *
 * File keluaran disimpan di `tmp/` (termasuk .gitignore, jangan pernah di-commit).
 * Tidak menggunakan data PLN asli maupun NIK asli.
 */

const OUTPUT_DIR = path.resolve(process.cwd(), "tmp");

interface CandidateRow {
  arrears_id: string | number;
  idpel: string;
  customer_name: string;
  bl_akhir: string;
  total: string | number;
  paid_at: Date | null;
  has_paid_claim: boolean;
}

function formatRupiahDot(amount: number): string {
  return amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function csvEscape(val: string | number): string {
  const s = String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function main() {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });

  // 1. Ambil kandidat pelanggan ber-IDPEL nol depan (unpaid) bila tersedia
  const leadingZeroRes = await pool.query<CandidateRow>(
    `SELECT
       a.id AS arrears_id,
       c.idpel,
       c.name AS customer_name,
       trim(a.bl_akhir) AS bl_akhir,
       a.total,
       a.paid_at,
       EXISTS (
         SELECT 1 FROM reports r WHERE r.arrears_id = a.id AND r.status = 'sudah_bayar'
       ) AS has_paid_claim
     FROM arrears a
     INNER JOIN customers c ON c.id = a.customer_id
     WHERE c.deleted_at IS NULL
       AND a.paid_at IS NULL
       AND c.idpel LIKE '0%'
       AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.arrears_id = a.id)
     ORDER BY a.id ASC
     LIMIT 2`
  );

  // 2. Ambil kandidat unpaid yang punya klaim 'sudah_bayar' dari petugas (bila ada)
  const claimedRes = await pool.query<CandidateRow>(
    `SELECT
       a.id AS arrears_id,
       c.idpel,
       c.name AS customer_name,
       trim(a.bl_akhir) AS bl_akhir,
       a.total,
       a.paid_at,
       TRUE AS has_paid_claim
     FROM arrears a
     INNER JOIN customers c ON c.id = a.customer_id
     WHERE c.deleted_at IS NULL
       AND a.paid_at IS NULL
       AND EXISTS (
         SELECT 1 FROM reports r WHERE r.arrears_id = a.id AND r.status = 'sudah_bayar'
       )
       AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.arrears_id = a.id)
     ORDER BY a.id ASC
     LIMIT 2`
  );

  // 3. Ambil kandidat unpaid umum (non-leading-zero, belum punya payment)
  const unpaidRes = await pool.query<CandidateRow>(
    `SELECT
       a.id AS arrears_id,
       c.idpel,
       c.name AS customer_name,
       trim(a.bl_akhir) AS bl_akhir,
       a.total,
       a.paid_at,
       EXISTS (
         SELECT 1 FROM reports r WHERE r.arrears_id = a.id AND r.status = 'sudah_bayar'
       ) AS has_paid_claim
     FROM arrears a
     INNER JOIN customers c ON c.id = a.customer_id
     WHERE c.deleted_at IS NULL
       AND a.paid_at IS NULL
       AND c.idpel NOT LIKE '0%'
       AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.arrears_id = a.id)
     ORDER BY a.id ASC
     LIMIT 12`
  );

  // 4. Ambil 1 kandidat yang sudah lunas (paid_at IS NOT NULL) bila tersedia
  const paidRes = await pool.query<CandidateRow>(
    `SELECT
       a.id AS arrears_id,
       c.idpel,
       c.name AS customer_name,
       trim(a.bl_akhir) AS bl_akhir,
       a.total,
       a.paid_at,
       FALSE AS has_paid_claim
     FROM arrears a
     INNER JOIN customers c ON c.id = a.customer_id
     WHERE c.deleted_at IS NULL
       AND a.paid_at IS NOT NULL
     ORDER BY a.id ASC
     LIMIT 1`
  );

  // Pastikan pelanggan tidak duplikat antar kategori uji
  const usedIdpels = new Set<string>();
  const takeUnique = (list: CandidateRow[]): CandidateRow | null => {
    for (const row of list) {
      if (!usedIdpels.has(row.idpel)) {
        usedIdpels.add(row.idpel);
        return row;
      }
    }
    return null;
  };

  const cocokLeadingZero =
    takeUnique(leadingZeroRes.rows) ?? takeUnique(unpaidRes.rows);
  const cocokClaimedOrRegular =
    takeUnique(claimedRes.rows) ?? takeUnique(unpaidRes.rows);
  const selisihRow = takeUnique(unpaidRes.rows);
  const csvCocok1 = takeUnique(unpaidRes.rows);
  const csvCocok2 = takeUnique(unpaidRes.rows);
  const csvSelisih = takeUnique(unpaidRes.rows);
  const alreadyPaidRow = takeUnique(paidRes.rows);

  if (
    !cocokLeadingZero ||
    !cocokClaimedOrRegular ||
    !selisihRow ||
    !csvCocok1 ||
    !csvCocok2 ||
    !csvSelisih
  ) {
    throw new Error(
      "Data tunggakan belum lunas di database lokal kurang untuk membuat file uji (minimal butuh 6 pelanggan unpaid)."
    );
  }

  // Cari IDPEL 12 digit fiktif yang dijamin tidak ada di tabel customers
  const missingIdpel = "599999999999";

  // =========================================================================
  // FILE 1: tmp/dummy-payments.xlsx (Header standar, auto-detect)
  // =========================================================================
  const xlsxPath = path.join(OUTPUT_DIR, "dummy-payments.xlsx");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Rekening Koran Fiktif");

  sheet.addRow([
    "IDPEL",
    "Nominal Bayar",
    "Tanggal Bayar",
    "No Referensi",
    "BL Akhir",
    "Keterangan",
  ]);
  // Format kolom IDPEL sebagai teks agar nol di depan tidak hilang
  sheet.getColumn(1).numFmt = "@";

  const cocok1Total = Number(cocokLeadingZero.total);
  const cocok2Total = Number(cocokClaimedOrRegular.total);
  const selisihTotal = Number(selisihRow.total);
  const selisihPaidAmount = Math.max(1000, selisihTotal - 25000);

  const xlsxRows: Array<Array<string | number>> = [
    // 1. Cocok #1 (IDPEL nol depan bila ada, format Rp 1.250.000, tanggal DD-MM-YYYY HH:mm WIB)
    [
      cocokLeadingZero.idpel,
      `Rp ${formatRupiahDot(cocok1Total)}`,
      "30-12-2026 09:15",
      "MUT-XLSX-0001",
      cocokLeadingZero.bl_akhir,
      "Uji cocok #1 (leading zero & format Rp)",
    ],
    // 2. Cocok #2 (angka murni, ISO WIB offset)
    [
      cocokClaimedOrRegular.idpel,
      cocok2Total,
      "2026-12-30T10:30:00+07:00",
      "MUT-XLSX-0002",
      cocokClaimedOrRegular.bl_akhir,
      "Uji cocok #2 (angka murni)",
    ],
    // 3. Duplikat intra-file (identik dengan baris Cocok #1)
    [
      cocokLeadingZero.idpel,
      cocok1Total,
      "30/12/2026 09:15",
      "MUT-XLSX-0001",
      cocokLeadingZero.bl_akhir,
      "Uji duplikat dalam file yang sama",
    ],
    // 4. Selisih nominal (kurang Rp 25.000 dari tagihan)
    [
      selisihRow.idpel,
      formatRupiahDot(selisihPaidAmount),
      "30/12/2026 11:05",
      "MUT-XLSX-0003",
      selisihRow.bl_akhir,
      "Uji selisih nominal (-25.000)",
    ],
    // 5. Tidak ditemukan di customers
    [
      missingIdpel,
      175000,
      "30-12-2026 11:45",
      "MUT-XLSX-0004",
      "202612",
      "Uji IDPEL tidak ditemukan",
    ],
    // 6. Invalid #1 (IDPEL bukan 12 digit)
    [
      "53000123",
      200000,
      "30-12-2026 12:00",
      "MUT-XLSX-0005",
      "202612",
      "Uji invalid: IDPEL hanya 8 digit",
    ],
    // 7. Invalid #2 (nominal rusak & tanggal invalid)
    [
      "530001000099",
      "Rp_RUSAK",
      "31/02/2026",
      "MUT-XLSX-0006",
      "202612",
      "Uji invalid: nominal & tanggal tidak valid",
    ],
  ];

  // 8. Opsional: 1 baris sudah_lunas bila tersedia di DB
  if (alreadyPaidRow) {
    xlsxRows.push([
      alreadyPaidRow.idpel,
      Number(alreadyPaidRow.total),
      "30-12-2026 13:00",
      "MUT-XLSX-0007",
      alreadyPaidRow.bl_akhir,
      "Uji tunggakan yang sudah berstatus lunas",
    ]);
  }

  for (const r of xlsxRows) {
    const added = sheet.addRow(r);
    added.getCell(1).numFmt = "@";
  }

  await workbook.xlsx.writeFile(xlsxPath);

  // =========================================================================
  // FILE 2: tmp/dummy-payments-custom.csv (Header non-standar untuk uji mapping manual)
  // =========================================================================
  const csvPath = path.join(OUTPUT_DIR, "dummy-payments-custom.csv");
  const csvHeaders = [
    "No_IDPEL",
    "Kredit_Rp",
    "Tgl_Mutasi",
    "Ref_Bank",
    "Periode_BL",
  ];
  const csvCocok1Total = Number(csvCocok1.total);
  const csvCocok2Total = Number(csvCocok2.total);
  const csvSelisihTotal = Number(csvSelisih.total);
  const csvSelisihPaid = csvSelisihTotal + 15000;

  const csvRows: Array<Array<string | number>> = [
    [
      csvCocok1.idpel,
      `Rp ${formatRupiahDot(csvCocok1Total)}`,
      "30-12-2026 14:10",
      "CSV-BANK-001",
      csvCocok1.bl_akhir,
    ],
    [
      csvCocok2.idpel,
      formatRupiahDot(csvCocok2Total),
      "2026-12-30 14:25:00",
      "CSV-BANK-002",
      csvCocok2.bl_akhir,
    ],
    [
      csvSelisih.idpel,
      csvSelisihPaid,
      "30/12/2026 14:40",
      "CSV-BANK-003",
      csvSelisih.bl_akhir,
    ],
  ];

  const csvLines = [
    csvHeaders.map(csvEscape).join(","),
    ...csvRows.map((row) => row.map(csvEscape).join(",")),
  ];
  await fs.writeFile(csvPath, `${csvLines.join("\n")}\n`, "utf8");

  const manifest = {
    xlsx: {
      path: xlsxPath,
      expected: {
        cocok: [
          {
            idpel: cocokLeadingZero.idpel,
            arrearsId: Number(cocokLeadingZero.arrears_id),
            total: cocok1Total,
            leadingZero: cocokLeadingZero.idpel.startsWith("0"),
          },
          {
            idpel: cocokClaimedOrRegular.idpel,
            arrearsId: Number(cocokClaimedOrRegular.arrears_id),
            total: cocok2Total,
            hasPaidClaim: cocokClaimedOrRegular.has_paid_claim,
          },
        ],
        selisih: {
          idpel: selisihRow.idpel,
          arrearsId: Number(selisihRow.arrears_id),
          expectedTotal: selisihTotal,
          paidAmount: selisihPaidAmount,
        },
        tidakDitemukan: missingIdpel,
        duplikatIntraFile: 1,
        invalid: 2,
        sudahLunas: alreadyPaidRow ? alreadyPaidRow.idpel : null,
      },
    },
    csv: {
      path: csvPath,
      headers: csvHeaders,
      expected: {
        cocok: [
          {
            idpel: csvCocok1.idpel,
            arrearsId: Number(csvCocok1.arrears_id),
            total: csvCocok1Total,
          },
          {
            idpel: csvCocok2.idpel,
            arrearsId: Number(csvCocok2.arrears_id),
            total: csvCocok2Total,
          },
        ],
        selisih: {
          idpel: csvSelisih.idpel,
          arrearsId: Number(csvSelisih.arrears_id),
          expectedTotal: csvSelisihTotal,
          paidAmount: csvSelisihPaid,
        },
      },
    },
  };

  console.log(JSON.stringify(manifest, null, 2));
  await pool.end();
}

main().catch(async (err) => {
  console.error("Gagal membuat file uji pembayaran fiktif:", err);
  await pool.end().catch(() => undefined);
  process.exitCode = 1;
});
