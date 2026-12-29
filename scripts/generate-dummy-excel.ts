import { promises as fs } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";

/**
 * 37 kolom persis PRD Bagian 6.3.
 * Sengaja memberi spasi trailing pada "PRATUL " dan "LUNAS " seperti file PLN nyata
 * agar pengujian memastikan importer memangkas spasi header.
 */
const HEADERS_WITH_TRAILING_SPACES = [
  "NO",
  "IDPEL",
  "NO RBM",
  "NAMA GARDU",
  "KODE BACA",
  "HARI BACA",
  "PETUGAS",
  "KODIR",
  "NAMA PELANGGAN",
  "ALAMAT",
  "GOL",
  "TRF",
  "DAYA",
  "BL Awal",
  "BL Akhir",
  "LBR",
  "RPTAG",
  "RPBK",
  "TOTAL",
  "LATITUDE",
  "LONGITUDE",
  "CLUSTER 2",
  "CLUSTER 3",
  "TGL BAYAR",
  "STATUS",
  "KATEGORI",
  "PRATUL ",
  "TO CETAK1",
  "TO CETAK2",
  "CETAK PRATUL",
  "LUNAS ALAMI",
  "KET LUNAS ALAMI",
  "LUNAS ",
  "SEGMENTASI SEPT",
  "SEGMENTASI",
  "KETERANGAN JAM PRATUL",
  "JAM LUNAS",
];

if (HEADERS_WITH_TRAILING_SPACES.length !== 37) {
  throw new Error(
    `Jumlah header harus tepat 37 kolom, saat ini ${HEADERS_WITH_TRAILING_SPACES.length}`
  );
}

const OUTPUT_DIR = path.resolve(process.cwd(), "tmp");

async function generateEdgeCaseFile(): Promise<string> {
  const filePath = path.join(OUTPUT_DIR, "dummy-edge-cases.xlsx");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Tunggakan Edge Case");

  sheet.addRow(HEADERS_WITH_TRAILING_SPACES);

  const rows: Array<Array<string | number | Date>> = [
    // Baris 2 (valid normal, koma desimal koordinat, #N/A pada kolom opsional)
    [
      1,
      "530009000001",
      "RBM-901",
      "GD-91",
      "KB-01A",
      "05",
      "Andi Pratama",
      "Rudi Hartono",
      "  Pelanggan   Edge  Satu  ",
      "Jl. Uji Coba No. 1",
      "R1",
      "R1/1300",
      1300,
      "202610",
      "202612",
      3,
      450000,
      30000,
      480000,
      "-6,210123",
      "106,845123",
      "250rb - 500rb",
      "< 1 Juta",
      "#N/A",
      "#N/A",
      "PRIORITAS",
      "YA",
      "#N/A",
      "#N/A",
      "SUDAH",
      "#N/A",
      "#N/A",
      "BELUM",
      "#N/A",
      "SEG-1",
      "08:00-12:00",
      "#N/A",
    ],
    // Baris 3 (valid: IDPEL dengan leading zero, koordinat #N/A -> null, BL Awal Date Excel, PETUGAS belum dipetakan)
    [
      2,
      "005300090002",
      "RBM-902",
      "GD-92",
      "KB-01B",
      "06",
      "ANDI  LAPANGAN BARU",
      "Rudi Hartono (Kodir Utara)",
      "Pelanggan Leading Zero",
      "Jl. Uji Coba No. 2",
      "R1M",
      "R1M/900",
      900,
      new Date(Date.UTC(2026, 9, 1)), // 202610
      202612,
      2,
      210000,
      10000,
      220000,
      "#N/A",
      "#n/a",
      "100rb - 250rb",
      "< 1 Juta",
      "#N/A",
      "#N/A",
      "HABIT",
      "YA",
      "",
      "",
      "",
      "",
      "",
      "TIDAK",
      "",
      "SEG-2",
      "",
      "",
    ],
    // Baris 4 (valid dengan WARNING: TOTAL != RPTAG + RPBK; PETUGAS cocok via username)
    [
      3,
      "530009000003",
      "RBM-903",
      "GD-93",
      "KB-02A",
      "07",
      "petugas_02",
      "kodir_utara",
      "Pelanggan Selisih Total",
      "Jl. Uji Coba No. 3",
      "R1",
      "R1/2200",
      2200,
      "2026-11",
      "2026-12",
      2,
      250000,
      15000,
      270000, // seharusnya 265000 (selisih +5000)
      "-6.212345",
      "106.847654",
      "250rb - 500rb",
      "< 1 Juta",
      "#N/A",
      "#N/A",
      "EKSTRIM",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ],
    // Baris 5 (valid dengan WARNING: KODIR berbeda dari koordinator petugas Bambang Susilo -> Rudi Hartono)
    [
      4,
      "530009000004",
      "RBM-904",
      "GD-94",
      "KB-02B",
      "08",
      "Bambang Susilo",
      "Sari Wulandari",
      "Pelanggan Beda Kodir",
      "Jl. Uji Coba No. 4",
      "B1",
      "B1/2200",
      2200,
      "202611",
      "202612",
      2,
      600000,
      40000,
      640000,
      "-6.215000",
      "106.849000",
      "500rb - 1 Juta",
      "< 1 Juta",
      "#N/A",
      "#N/A",
      "KHUSUS",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ],
    // Baris 6 (valid: IDPEL milik pelanggan seed pertama untuk uji proteksi field lapangan & overwriteOfficer=false)
    [
      5,
      "530001000001",
      "RBM-101-UPD",
      "GD-11-UPD",
      "KB-01A",
      "02",
      "Candra Wijaya",
      "Rudi Hartono",
      "Agus Santoso 01 (Diperbarui Import)",
      "Jl. Melati Indah No. 1 (Diperbarui)",
      "R1",
      "R1/1300",
      1300,
      "202611",
      "202612",
      2,
      320000,
      20000,
      340000,
      "-6.209111",
      "106.846111",
      "250rb - 500rb",
      "< 1 Juta",
      "2026-12-28",
      "LUNAS",
      "MANDIRI",
      "PRATUL-OK",
      "C1",
      "#N/A",
      "#N/A",
      "#N/A",
      "#N/A",
      "LUNAS-X",
      "SEPT-OK",
      "SEG-SEED",
      "09:00",
      "14:00",
    ],
    // Baris 7 (valid: petugas unmapped kedua untuk uji mapping manual -> Ferry Gunawan)
    [
      6,
      "530009000006",
      "RBM-906",
      "GD-96",
      "KB-03A",
      "09",
      "FERI TIM SELATAN",
      "Sari Wulandari",
      "Pelanggan Alias Selatan",
      "Jl. Uji Coba No. 6",
      "R1",
      "R1/900",
      900,
      "202612",
      "202612",
      1,
      150000,
      5000,
      155000,
      "-6.220000",
      "106.850000",
      "100rb - 250rb",
      "< 1 Juta",
      "#N/A",
      "#N/A",
      "PELANGGAN BARU",
      "YA",
      "",
      "",
      "",
      "",
      "",
      "BELUM",
      "",
      "SEG-3",
      "",
      "",
    ],
    // Baris 8 (ERROR: IDPEL bukan 12 karakter - 10 karakter)
    [
      7,
      "5300090007",
      "RBM-907",
      "GD-97",
      "KB-01A",
      "10",
      "Andi Pratama",
      "Rudi Hartono",
      "Pelanggan IDPEL Pendek",
      "Jl. Uji Error No. 7",
      "R1",
      "R1/900",
      900,
      "202612",
      "202612",
      1,
      100000,
      5000,
      105000,
      "-6.210000",
      "106.845000",
      "100rb - 250rb",
      "< 1 Juta",
      "#N/A",
      "#N/A",
      "HABIT",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ],
    // Baris 9 (ERROR: IDPEL ganda dalam 1 file - duplikat baris 2)
    [
      8,
      "530009000001",
      "RBM-901",
      "GD-91",
      "KB-01A",
      "05",
      "Andi Pratama",
      "Rudi Hartono",
      "Pelanggan Duplikat Satu",
      "Jl. Uji Error No. 8",
      "R1",
      "R1/1300",
      1300,
      "202612",
      "202612",
      1,
      150000,
      5000,
      155000,
      "-6.210123",
      "106.845123",
      "100rb - 250rb",
      "< 1 Juta",
      "#N/A",
      "#N/A",
      "HABIT",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ],
    // Baris 10 (ERROR: angka rusak pada LBR, RPTAG, DAYA)
    [
      9,
      "530009000009",
      "RBM-909",
      "GD-99",
      "KB-02A",
      "11",
      "Dimas Saputra",
      "Sari Wulandari",
      "Pelanggan Angka Rusak",
      "Jl. Uji Error No. 9",
      "R1",
      "R1/900",
      "DAYA_SALAH",
      "202612",
      "202612",
      0,
      "Rp_RUSAK",
      10000,
      200000,
      "-6.210000",
      "106.845000",
      "100rb - 250rb",
      "< 1 Juta",
      "#N/A",
      "#N/A",
      "HABIT",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ],
    // Baris 11 (ERROR: koordinat di luar rentang valid)
    [
      10,
      "530009000010",
      "RBM-910",
      "GD-10",
      "KB-03A",
      "12",
      "Eko Kurniawan",
      "Sari Wulandari",
      "Pelanggan Koordinat Salah",
      "Jl. Uji Error No. 10",
      "R1",
      "R1/1300",
      1300,
      "202612",
      "202612",
      1,
      180000,
      10000,
      190000,
      "125.55",
      "210.99",
      "100rb - 250rb",
      "< 1 Juta",
      "#N/A",
      "#N/A",
      "KHUSUS",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ],
    // Baris 12 (ERROR: IDPEL terlalu panjang 14 karakter & NAMA PELANGGAN #N/A)
    [
      11,
      "53000900001199",
      "RBM-911",
      "GD-11",
      "KB-03A",
      "13",
      "Ferry Gunawan",
      "Sari Wulandari",
      "#N/A",
      "Jl. Uji Error No. 11",
      "R1",
      "R1/1300",
      1300,
      "202612",
      "202612",
      1,
      120000,
      5000,
      125000,
      "#N/A",
      "#N/A",
      "100rb - 250rb",
      "< 1 Juta",
      "#N/A",
      "#N/A",
      "MANDIRI",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ],
  ];

  // Format kolom IDPEL sebagai teks agar Excel tidak mengubah leading zero
  sheet.getColumn(2).numFmt = "@";
  for (const r of rows) {
    sheet.addRow(r);
  }

  await workbook.xlsx.writeFile(filePath);
  return filePath;
}

async function generateTenThousandRowsFile(): Promise<string> {
  const filePath = path.join(OUTPUT_DIR, "dummy-10k.xlsx");
  const writer = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename: filePath,
    useStyles: false,
    useSharedStrings: true,
  });

  const sheet = writer.addWorksheet("Tunggakan 10K");
  sheet.addRow(HEADERS_WITH_TRAILING_SPACES).commit();

  const officers = [
    { name: "Andi Pratama", kodir: "Rudi Hartono" },
    { name: "Bambang Susilo", kodir: "Rudi Hartono" },
    { name: "Candra Wijaya", kodir: "Rudi Hartono" },
    { name: "Dimas Saputra", kodir: "Sari Wulandari" },
    { name: "Eko Kurniawan", kodir: "Sari Wulandari" },
    { name: "Ferry Gunawan", kodir: "Sari Wulandari" },
  ];

  const categories = [
    "EKSTRIM",
    "HABIT",
    "KHUSUS",
    "MANDIRI",
    "PELANGGAN BARU",
    "PRIORITAS",
  ];
  const kodeBacas = ["KB-01A", "KB-01B", "KB-02A", "KB-02B", "KB-03A"];
  const tarifs = [
    { gol: "R1", trf: "R1/900", daya: 900 },
    { gol: "R1M", trf: "R1M/900", daya: 900 },
    { gol: "R1", trf: "R1/1300", daya: 1300 },
    { gol: "R1", trf: "R1/2200", daya: 2200 },
    { gol: "B1", trf: "B1/2200", daya: 2200 },
  ];

  const totalCount = 10000;
  for (let i = 1; i <= totalCount; i++) {
    const idpel = `54${String(i).padStart(10, "0")}`;
    const off = officers[(i - 1) % officers.length];
    const cat = categories[(i - 1) % categories.length];
    const trf = tarifs[(i - 1) % tarifs.length];
    const kb = kodeBacas[(i - 1) % kodeBacas.length];
    const lbr = (i % 4) + 1;
    const rptag = 75000 * lbr + (i % 20) * 5000;
    const rpbk = 5000 * lbr;
    const total = rptag + rpbk;
    const hasCoord = i % 10 !== 0;
    const lat = hasCoord ? (-6.18 - (i % 100) * 0.0005).toFixed(6) : "#N/A";
    const lng = hasCoord ? (106.8 + (i % 100) * 0.0005).toFixed(6) : "#N/A";

    sheet
      .addRow([
        i,
        idpel,
        `RBM-${100 + (i % 50)}`,
        `GD-${10 + (i % 25)}`,
        kb,
        String((i % 20) + 1).padStart(2, "0"),
        off.name,
        off.kodir,
        `Pelanggan Fiktif ${String(i).padStart(5, "0")}`,
        `Jl. Performa Fiktif No. ${i}`,
        trf.gol,
        trf.trf,
        trf.daya,
        "202611",
        "202612",
        lbr,
        rptag,
        rpbk,
        total,
        lat,
        lng,
        total >= 500000 ? "500rb - 1 Juta" : "100rb - 500rb",
        "< 1 Juta",
        "#N/A",
        "#N/A",
        cat,
        i % 3 === 0 ? "YA" : "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        `SEG-${(i % 4) + 1}`,
        "",
        "",
      ])
      .commit();
  }

  sheet.commit();
  await writer.commit();
  return filePath;
}

async function main() {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const t0 = Date.now();
  const edgePath = await generateEdgeCaseFile();
  const t1 = Date.now();
  const perfPath = await generateTenThousandRowsFile();
  const t2 = Date.now();

  const [edgeStat, perfStat] = await Promise.all([
    fs.stat(edgePath),
    fs.stat(perfPath),
  ]);

  console.log(
    `File edge-case dibuat: ${edgePath} (${(edgeStat.size / 1024).toFixed(1)} KB, ${t1 - t0} ms)`
  );
  console.log(
    `File 10.000 baris dibuat: ${perfPath} (${(perfStat.size / 1024).toFixed(1)} KB, ${t2 - t1} ms)`
  );
}

main().catch((err) => {
  console.error("Gagal membuat file Excel fiktif:", err);
  process.exitCode = 1;
});
