# PRD: Web Monitoring Penagihan Tunggakan PLN (PT DEI)

| Item | Keterangan |
| --- | --- |
| Versi | 2.0 (draf) |
| Tanggal | 30 Desember 2026 |
| Sumber | Request List Aplikasi, diagram alur kerja, contoh Excel, dan jawaban pemilik proyek |
| Cakupan | Aplikasi **web** dan API untuk aplikasi mobile |
| Di luar cakupan | Pembuatan aplikasi mobile (proyek berikutnya), pembayaran listrik, koneksi langsung ke sistem PLN |

**Istilah**

| Istilah | Arti |
| --- | --- |
| IDPEL | ID Pelanggan, 12 karakter |
| Pratul | Pra-TUL: tahap penagihan atau peringatan awal |
| TUL | Tata Usaha Langganan: tahap eksekusi formal |
| Kodir | Koordinator |
| Apkater | Aplikasi petugas yang dipakai sekarang, akan diganti aplikasi mobile baru |
| BA | Berita Acara |
| Eksekusi | Padam, copot MCB, atau bongkar |

---

## 1. Overview

### 1.1 Masalah yang Diselesaikan

- Banyak petugas lapangan bolos atau tidak benar-benar turun ke lokasi.
- Data tunggakan datang sebagai file Excel dari PLN pusat, sehingga pembagian dan pemantauan kerja perlu satu tempat.
- Hasil lapangan (foto, lokasi, status) perlu masuk secara *realtime* dan bisa dicari.
- QA, pengesahan Kodir, dan rekonsiliasi pembayaran perlu dilakukan di satu sistem.

### 1.2 Tujuan Utama Aplikasi

Satu web untuk **mengunggah data tunggakan, membaginya ke petugas, memantau kehadiran dan lokasi, menerima bukti lapangan, mengesahkan hasil, dan mencocokkannya dengan pembayaran**.

Aplikasi ini mendeteksi indikasi bolos. Keputusan tetap di tangan Koordinator karena GPS bisa meleset.

### 1.3 Ukuran Keberhasilan

Target berikut adalah **usulan**. Ukur kondisi awal selama 2 minggu, lalu sesuaikan.

| Ukuran | Cara hitung | Target usulan |
| --- | --- | --- |
| Kehadiran | Petugas absen valid / petugas terjadwal | ≥ 95% |
| Realisasi kunjungan | IDPEL dikunjungi / IDPEL ditugaskan per periode | ≥ 90% |
| Bukti valid | Laporan berfoto dalam radius 100 m dari titik pelanggan / total laporan berfoto | ≥ 90% |
| Cakupan titik koordinat | Pelanggan yang punya koordinat / total pelanggan | ≥ 95% |
| Keberhasilan import | Baris masuk tanpa perbaikan manual / total baris | ≥ 98% |
| Waktu rekap | Filter sampai file terunduh (s.d. 10.000 baris) | < 1 menit |
| Penagihan | Rupiah lunas / total rupiah tunggakan per periode | Naik dibanding baseline |

Keberhasilan prototipe: simulator menjalankan alur penuh (absen → tracking → laporan → pengesahan → rekon) dan hasilnya benar di web.

### 1.4 Asumsi dan Pertanyaan Terbuka

Bagian bertanda **(konfirmasi)** belum dijawab PT DEI. Jangan anggap final.

| No | Asumsi yang dipakai | Status |
| --- | --- | --- |
| 1 | "Kode Lokasi" = kolom `KODE BACA` | konfirmasi |
| 2 | "First Input" = tanggal input pertama dari petugas | konfirmasi |
| 3 | Status pilihan petugas: janji bayar, sudah bayar, rumah kosong, menolak, tidak ditemukan, padam, copot MCB, bongkar | konfirmasi |
| 4 | Data baru mulai di tahap Pratul. Perpindahan ke TUL dipilih Koordinator atau petugas | konfirmasi |
| 5 | Batas edit 2x berlaku per laporan per hari | konfirmasi |
| 6 | Foto maksimal 3, minimal 1 | konfirmasi |
| 7 | SPV/MU memakai akun role Admin | konfirmasi |
| 8 | Lunas ditetapkan lewat rekonsiliasi, bukan dari klaim petugas | konfirmasi |
| 9 | Format rekening koran belum ada contohnya | **dibutuhkan** |
| 10 | Format PDF (laporan, BA Bongkar, surat per pelanggan) belum ada contohnya | **dibutuhkan** |
| 11 | Arti kolom kosong di Excel (`TO CETAK1`, `TO CETAK2`, `LUNAS ALAMI`, `SEGMENTASI`, dll.) | **dibutuhkan** |
| 12 | Isi dua format pesan WhatsApp | **dibutuhkan** |

---

## 2. Requirements

### 2.1 Hierarki dan Hak Akses

```mermaid
flowchart TD
    S[Superuser] --> A[Admin]
    S --> K[Koordinator / Kodir]
    S --> P[Petugas]
    A --> K
    A --> P
    K -. membawahi .-> P
```

| Aksi | Superuser | Admin | Koordinator | Petugas (mobile) |
| --- | --- | --- | --- | --- |
| Kelola akun Admin | Ya | Tidak | Tidak | Tidak |
| Kelola akun Koordinator dan Petugas | Ya | Ya | Tidak | Tidak |
| Upload Excel, CRUD data | Ya | Ya | Tidak | Tidak |
| Pindahkan IDPEL antar petugas | Ya | Ya | Petugas sendiri | Tidak |
| Lihat data petugas sendiri | Ya | Ya | Ya | Data sendiri |
| Lihat data petugas koordinator lain | Ya | Ya | Hanya lihat | **Tidak** |
| Input hasil lapangan | Ya | Ya | Tidak | Ya |
| Setujui edit di atas 2x | Ya | Ya | Petugas sendiri | Tidak |
| Pengesahan laporan | Ya | Ya | Petugas sendiri | Tidak |
| Rekonsiliasi pembayaran (SPV/MU) | Ya | Ya | Tidak | Tidak |
| Lihat riwayat perubahan | Ya | Ya | Tidak | Tidak |

Aplikasi mobile **hanya untuk Petugas**. Web untuk tiga role lainnya.

### 2.2 Requirements Fungsional

**Akun**

- FR-01: Login dan logout dengan username dan password.
- FR-02: Superuser pertama dibuat lewat seeding.
- FR-03: Kelola akun sesuai tabel hak akses. Setiap petugas punya tepat satu Koordinator dan satu kantor.
- FR-04: Hapus akun bersifat *soft delete*.

**Import Excel**

- FR-05: Upload `.xlsx` dengan format kolom seperti di bagian 6.3, tampilkan pratinjau sebelum disimpan.
- FR-06: Nama `PETUGAS` dan `KODIR` dicocokkan ke akun. Nama yang belum cocok dipetakan manual sekali, lalu diingat.
- FR-07: Nilai `#N/A` dianggap kosong. Baris bermasalah ditampilkan dengan alasannya (IDPEL tidak valid, ganda, angka salah, petugas belum dipetakan).
- FR-08: Upload ulang periode yang sama memperbarui data tanpa membuat duplikat dan tanpa menghapus hasil lapangan.

**Data pelanggan**

- FR-09: Pencarian dengan **5 angka terakhir IDPEL**.
- FR-10: Urutkan berdasarkan rupiah atau IDPEL.
- FR-11: Filter berdasarkan Kode Lokasi, First Input, Nama Petugas, tahap (Pratul/TUL), kategori, dan status.
- FR-12: Halaman detail pelanggan berisi tunggakan, foto, NIK, nomor HP, status, peta, dan riwayat.

**Absen dan tracking**

- FR-13: Absen hanya diterima dalam radius **100 m dari titik kantor**. Jarak dihitung di server.
- FR-14: Absen menyimpan foto, koordinat, dan waktu server. Web menampilkan ketiganya.
- FR-15: Lokasi petugas direkam selama bertugas dan tampil sebagai penanda *bubble* di peta, beserta rute harian.
- FR-16: Lokasi palsu ditolak dan dicatat (tanda *mock location* dari HP, serta lompatan jarak yang tidak masuk akal di server).
- FR-17: Anomali otomatis: tidak absen, sinyal hilang > 15 menit, diam > 60 menit di satu titik, bukti > 100 m dari pelanggan, lokasi palsu. Batas bisa diubah Admin.

**Input lapangan (lewat API)**

- FR-18: Laporan berisi maksimal 3 foto, masing-masing dengan tanggal dan koordinat otomatis.
- FR-19: Isian NIK KTP, 2 nomor HP baru, dan status pilihan.
- FR-20: *Live tagging*: petugas menyimpan titik koordinat pelanggan dari HP.
- FR-21: Petugas melihat total saldo rupiah, bisa diklik untuk rincian per IDPEL.
- FR-22: Petugas memilih tahap Pratul atau TUL. Eksekusi (padam, copot MCB, bongkar) hanya di tahap TUL.
- FR-23: Petugas hanya bisa input dan edit. Edit maksimal **2x sehari**, selebihnya butuh persetujuan Koordinator.

**Dashboard, komunikasi, cetak**

- FR-24: Data dari petugas tampil di web secara *realtime* (maksimal jeda 10 detik) dan langsung bisa dicari.
- FR-25: Dashboard Pratul/TUL: jumlah pelanggan, rupiah, sudah dikunjungi, lunas, per Koordinator dan petugas.
- FR-26: WA Blast dengan 2 format pesan. Jika ada dua nomor, pengguna memilih nomor tujuan.(ditunda / jagnan dikerjakan)
- FR-27: Cetak PDF massal dengan filter Kode Lokasi, First Input, atau Nama Petugas.
- FR-28: Cetak PDF juga tersedia di halaman detail pelanggan.

**QA, pengesahan, rekonsiliasi**

- FR-29: Halaman QA berbentuk tabel seperti spreadsheet, bisa difilter dan diekspor ke `.xlsx` dengan urutan kolom sama seperti file sumber.
- FR-30: Koordinator mengesahkan atau menolak laporan. Penolakan wajib diberi alasan.
- FR-31: Membuat Laporan dan BA Bongkar (PDF).
- FR-32: SPV/MU mengunggah data pembayaran atau rekening koran, sistem mencocokkannya, lalu menandai lunas setelah disetujui.
- FR-33: Semua tambah, ubah, dan hapus dicatat (siapa, kapan, sebelum, sesudah) dan tidak bisa diubah dari aplikasi.

### 2.3 Pemetaan ke Request List

| Permintaan | FR |
| --- | --- |
| Web 1. Realtime data dari petugas | 24 |
| Web 2. Dashboard Pratul/TUL | 25 |
| Web 3. Data input langsung ketemu | 09, 24 |
| Web 4. Live tagging, tanpa fake GPS | 16, 20 |
| Web 5. Data absen, foto, koordinat | 14 |
| Web 6. Sort rupiah atau IDPEL | 10 |
| Web 7. WA Blast dua format | 26 |
| Web 8. Cetak PDF massal dan filter | 11, 27 |
| Web 9. PDF di detail pelanggan | 28 |
| Web 10. Mapping bubble | 15 |
| Web 11. Cari 5 angka belakang | 09 |
| Aplikasi 1. Saldo rupiah | 21 |
| Aplikasi 2. Absen radius 100 m | 13 |
| Aplikasi 3. Pilihan Pratul/TUL | 22 |
| Input: IDPEL Excel, 3 foto, NIK, 2 HP, status | 05, 18, 19 |
| Batas edit 2x sehari | 23 |
| Hierarki user dan history | 03, 33 |

### 2.4 Requirements Non-Fungsional

| Kode | Kategori | Ketentuan |
| --- | --- | --- |
| NFR-01 | Keamanan | Password di-hash (argon2/bcrypt). Cookie sesi `HttpOnly` dan `Secure` di web, token berbatas waktu di mobile. |
| NFR-02 | Otorisasi | Diperiksa di server pada setiap endpoint. |
| NFR-03 | Privasi | NIK dienkripsi dan ditampilkan tersamar. Data pelanggan, lokasi, dan foto dikelola sesuai UU No. 27 Tahun 2022 (PDP). |
| NFR-04 | Data uji | Pengembangan hanya memakai data fiktif. File Excel asli tidak disimpan di repository. |
| NFR-05 | Retensi | Titik lokasi mentah disimpan 90 hari (usulan). |
| NFR-06 | Performa | Halaman < 3 detik, pencarian < 1 detik, import 10.000 baris < 2 menit. |
| NFR-07 | Ketahanan | API menerima data susulan saat HP offline. Kiriman ulang tidak membuat data ganda. |
| NFR-08 | Upload | Foto JPEG/PNG maks 5 MB, Excel `.xlsx` maks 10 MB. |
| NFR-09 | Tampilan | Bahasa Indonesia, nyaman di desktop dan tablet. |
| NFR-10 | Waktu | Disimpan UTC, ditampilkan WIB. |
| NFR-11 | Operasional | Backup database dan foto setiap hari. |

Deteksi lokasi palsu mempersulit kecurangan, tetapi tidak bisa menjamin 100%.

---

## 3. Core Features

| Prioritas | Fitur | Isi |
| --- | --- | --- |
| P0 | Login, role, pengguna, audit log | Hierarki 4 role |
| P0 | Import Excel | Pratinjau, pemetaan nama, pembagian otomatis ke petugas |
| P0 | Data pelanggan | Cari, sort, filter, detail |
| P0 | API mobile dan simulator | Absen, lokasi, laporan, tagging |
| P0 | Pengesahan Kodir | Setujui, tolak, persetujuan edit |
| P1 | Peta dan absen | Bubble, rute, foto absen, anomali |
| P1 | Dashboard Pratul/TUL | Ringkasan dan grafik |
| P1 | QA dan cetak | Tabel QA, ekspor Excel, PDF, BA Bongkar |
| P2 | WA Blast | 2 format, pilih nomor |
| P2 | Rekonsiliasi | Cocokkan pembayaran |

**Urutan vibe coding** (uji tiap tahap sebelum lanjut):

1. Database, login, role, pengguna, audit log.
2. Import Excel.
3. Daftar dan detail pelanggan.
4. API mobile dan simulator.
5. Pengesahan dan batas edit.
6. Peta, absen, anomali.
7. Dashboard, QA, ekspor, PDF.
8. WA Blast dan rekonsiliasi.

**WA Blast:** versi awal memakai tautan `wa.me` (pesan terisi otomatis, dikirim manual satu per satu). Kirim massal otomatis sebaiknya lewat WhatsApp Business Platform resmi, yang punya biaya serta syarat persetujuan penerima dan template. Jangan pakai pustaka tidak resmi karena nomor bisa diblokir.

**Halaman web:** `/login`, `/dashboard`, `/import`, `/pelanggan`, `/pelanggan/[id]`, `/peta`, `/absen`, `/pengesahan`, `/qa`, `/rekon`, `/anomali`, `/wa`, `/pengguna`, `/riwayat`, `/pengaturan`.

---

## 4. User Flow

### 4.1 Alur Kerja (mengikuti diagram PT DEI)

```mermaid
flowchart TD
    X[Excel dari PLN pusat] --> U[Admin upload ke web]
    U --> H[Data tampil di HP petugas]
    H --> F{Flagging per pelanggan}
    F --> Q[Spreadsheet QA]
    F --> E[Eviden: padam, copot MCB, bongkar]
    F --> K[Pengesahan Kodir]
    E --> Q
    E --> B1[Laporan dan BA Bongkar]
    B1 --> K
    Q --> B2[Laporan dan BA Bongkar]
    B2 --> Z[Selesai]
    K --> L[Laporan]
    L --> R[Rekon rekening koran oleh SPV/MU]
    R --> Z
```

### 4.2 Admin

1. Upload Excel, petakan nama yang belum dikenal, simpan.
2. Pantau dashboard dan QA.
3. Ekspor atau cetak laporan.
4. Unggah data pembayaran dan setujui hasil rekon (sebagai SPV/MU).
5. Buka riwayat perubahan jika perlu.

### 4.3 Koordinator

1. Login, cek absen dan anomali.
2. Pantau peta dan progres petugasnya.
3. Setujui permintaan edit tambahan.
4. Sahkan atau tolak laporan.
5. Kirim WA dan cetak PDF.

### 4.4 Petugas (mobile)

1. Login, setujui pemberitahuan pelacakan lokasi.
2. Absen dengan foto di radius 100 m dari kantor.
3. Lihat saldo rupiah dan daftar IDPEL.
4. Datangi pelanggan, pilih Pratul/TUL, ambil foto, isi NIK, nomor HP, status, dan titik lokasi.
5. Kirim. Data tampil di web.
6. Absen pulang. Pelacakan berhenti.

### 4.5 Status Laporan

```mermaid
stateDiagram-v2
    [*] --> menunggu: petugas kirim
    menunggu --> disahkan: Kodir setuju
    menunggu --> ditolak: Kodir tolak
    ditolak --> menunggu: petugas perbaiki
    disahkan --> [*]
```

---

## 5. Architecture

### 5.1 Gambaran Sistem

```mermaid
flowchart LR
    XL[File Excel pusat]
    W[Web: Superuser, Admin, Koordinator]
    M[Mobile Petugas - proyek berikutnya]
    SIM[Simulator]

    subgraph Server[Docker Compose]
        APP[Next.js: UI dan API]
        DET[Pemeriksa anomali]
        DB[(PostgreSQL)]
        FS[(Volume foto)]
    end

    GM[Google Maps API]
    WA[WhatsApp](ditunda / jangan dikerjakan)

    XL --> W
    W -->|HTTPS| APP
    W --> GM
    W -->|tautan wa.me| WA
    M -->|HTTPS dan token| APP
    SIM --> APP
    APP --> DB
    APP --> FS
    DET --> DB
```

**API mobile**

| Method | Endpoint | Fungsi |
| --- | --- | --- |
| POST | `/api/mobile/login` | Token |
| GET | `/api/mobile/arrears` | Daftar IDPEL dan saldo |
| POST | `/api/mobile/attendance/check-in` | Absen masuk (foto, lokasi) |
| POST | `/api/mobile/attendance/check-out` | Absen pulang |
| POST | `/api/mobile/locations` | Kumpulan titik lokasi |
| POST | `/api/mobile/reports` | Laporan baru (UUID dari HP) |
| PATCH | `/api/mobile/reports/:id` | Edit laporan |
| POST | `/api/mobile/reports/:id/edit-requests` | Minta izin edit tambahan |

**API web:** `/api/auth`, `/api/users`, `/api/imports`, `/api/customers`, `/api/arrears`, `/api/reports`, `/api/edit-requests`, `/api/tracking`, `/api/attendance`, `/api/anomalies`, `/api/dashboard`, `/api/exports`, `/api/pdf`, `/api/wa`, `/api/reconciliation`, `/api/audit-logs`, `/api/settings`.

Pembaruan *realtime* memakai *polling* tiap 10 detik. Lokasi dikirim HP tiap 60 detik.

### 5.2 Sequence: Import Excel

```mermaid
sequenceDiagram
    actor A as Admin
    participant W as Web
    participant API as Next.js API
    participant DB as PostgreSQL

    A->>W: Pilih file xlsx
    W->>API: POST /imports/preview
    API->>API: Validasi kolom dan baris
    API->>DB: Cocokkan nama petugas dan IDPEL
    API-->>W: Pratinjau, error, nama belum dipetakan
    A->>W: Petakan nama, konfirmasi
    W->>API: POST /imports/commit
    API->>DB: Simpan batch, pelanggan, tunggakan (1 transaksi)
    API->>DB: Tulis audit log
    API-->>W: Ringkasan hasil
```

### 5.3 Sequence: Absen dan Tracking

```mermaid
sequenceDiagram
    actor P as Petugas
    participant M as Mobile/Simulator
    participant API as Next.js API
    participant DB as PostgreSQL
    participant W as Web

    P->>M: Absen dengan foto
    M->>API: POST /attendance/check-in
    API->>API: Cek lokasi palsu dan jarak ke kantor
    alt Jarak maksimal 100 m
        API->>DB: Simpan absen
        API-->>M: Berhasil
        loop Tiap 60 detik selama bertugas
            M->>API: POST /locations
            API->>DB: Simpan titik
        end
        W->>API: GET /tracking
        API-->>W: Posisi petugas sesuai hak akses
    else Di luar radius atau lokasi palsu
        API-->>M: Ditolak dengan alasan
    end
```

### 5.4 Sequence: Laporan, Pengesahan, Rekon

```mermaid
sequenceDiagram
    actor P as Petugas
    participant API as Next.js API
    participant DB as PostgreSQL
    actor K as Koordinator
    actor S as SPV/MU

    P->>API: Kirim foto, NIK, HP, status, lokasi
    API->>DB: Simpan laporan (menunggu)
    API-->>P: Berhasil
    opt Edit ke-3 dalam sehari
        P->>API: Minta izin edit
        K->>API: Setujui atau tolak
        API-->>P: Keputusan
    end
    K->>API: Sahkan laporan
    API->>DB: Update status, tulis audit log
    S->>API: Upload data pembayaran
    API->>DB: Cocokkan IDPEL dan nominal
    API-->>S: Cocok, selisih, tidak ditemukan
    S->>API: Setujui
    API->>DB: Tandai lunas
```

---

## 6. Database Schema

### 6.1 Relasi

```mermaid
erDiagram
    offices ||--o{ users : "tempat absen"
    users ||--o{ users : "membawahi"
    users ||--o{ officer_aliases : "nama di Excel"
    import_batches ||--o{ arrears : "memuat"
    customers ||--o{ arrears : "menunggak"
    users ||--o{ arrears : "menangani"
    arrears ||--o{ reports : "dilaporkan"
    reports ||--o{ report_photos : "berisi"
    reports ||--o{ report_edits : "diubah"
    users ||--o{ attendances : "absen"
    attendances ||--o{ location_points : "merekam"
    users ||--o{ anomalies : "terkait"
    arrears ||--o{ payments : "dibayar"
    users ||--o{ audit_logs : "melakukan"
```

### 6.2 Skema SQL

```sql
CREATE TYPE user_role AS ENUM ('superuser','admin','koordinator','petugas');
CREATE TYPE stage AS ENUM ('pratul','tul');
CREATE TYPE field_status AS ENUM ('janji_bayar','sudah_bayar','rumah_kosong','menolak','tidak_ditemukan','padam','copot_mcb','bongkar');
CREATE TYPE review_status AS ENUM ('menunggu','disahkan','ditolak');
CREATE TYPE request_status AS ENUM ('menunggu','disetujui','ditolak','terpakai');

CREATE TABLE offices (
  id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name      TEXT NOT NULL,
  latitude  DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  radius_m  INTEGER NOT NULL DEFAULT 100
);

CREATE TABLE users (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           TEXT NOT NULL,
  username       TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  role           user_role NOT NULL,
  coordinator_id BIGINT REFERENCES users(id),
  office_id      BIGINT REFERENCES offices(id),
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ,
  CHECK ((role = 'petugas') = (coordinator_id IS NOT NULL))
);

CREATE TABLE officer_aliases (
  alias   TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id)
);

CREATE TABLE customers (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  idpel         VARCHAR(12) NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  address       TEXT,
  gol           TEXT,
  tarif         TEXT,
  daya          INTEGER,
  no_rbm        TEXT,
  gardu         TEXT,
  kode_baca     TEXT,
  hari_baca     TEXT,
  source_lat    DOUBLE PRECISION,
  source_lng    DOUBLE PRECISION,
  tagged_lat    DOUBLE PRECISION,
  tagged_lng    DOUBLE PRECISION,
  tagged_at     TIMESTAMPTZ,
  nik_encrypted TEXT,
  phone_1       TEXT,
  phone_2       TEXT,
  deleted_at    TIMESTAMPTZ
);
CREATE INDEX idx_idpel_last5 ON customers (right(idpel, 5));
CREATE INDEX idx_kode_baca ON customers (kode_baca);

CREATE TABLE import_batches (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  file_name   TEXT NOT NULL,
  uploaded_by BIGINT NOT NULL REFERENCES users(id),
  row_count   INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE arrears (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  batch_id       BIGINT NOT NULL REFERENCES import_batches(id),
  customer_id    BIGINT NOT NULL REFERENCES customers(id),
  officer_id     BIGINT NOT NULL REFERENCES users(id),
  bl_awal        CHAR(6) NOT NULL,
  bl_akhir       CHAR(6) NOT NULL,
  lbr            INTEGER NOT NULL CHECK (lbr > 0),
  rptag          BIGINT NOT NULL,
  rpbk           BIGINT NOT NULL,
  total          BIGINT NOT NULL,
  cluster_2      TEXT,
  cluster_3      TEXT,
  kategori       TEXT,
  stage          stage NOT NULL DEFAULT 'pratul',
  first_input_at TIMESTAMPTZ,
  paid_at        TIMESTAMPTZ,
  extra          JSONB NOT NULL DEFAULT '{}',
  UNIQUE (customer_id, bl_akhir),
  CHECK (total = rptag + rpbk)
);
CREATE INDEX idx_arrears_officer ON arrears (officer_id, bl_akhir);

CREATE TABLE reports (
  id            UUID PRIMARY KEY,
  arrears_id    BIGINT NOT NULL REFERENCES arrears(id),
  officer_id    BIGINT NOT NULL REFERENCES users(id),
  status        field_status NOT NULL,
  note          TEXT,
  latitude      DOUBLE PRECISION NOT NULL,
  longitude     DOUBLE PRECISION NOT NULL,
  distance_m    REAL,
  captured_at   TIMESTAMPTZ NOT NULL,
  received_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  review_status review_status NOT NULL DEFAULT 'menunggu',
  reviewed_by   BIGINT REFERENCES users(id),
  reviewed_at   TIMESTAMPTZ,
  review_note   TEXT
);

CREATE TABLE report_photos (
  report_id   UUID NOT NULL REFERENCES reports(id),
  slot        SMALLINT NOT NULL CHECK (slot BETWEEN 1 AND 3),
  file_path   TEXT NOT NULL,
  sha256      TEXT NOT NULL,
  latitude    DOUBLE PRECISION NOT NULL,
  longitude   DOUBLE PRECISION NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (report_id, slot)
);

CREATE TABLE edit_requests (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  report_id    UUID NOT NULL REFERENCES reports(id),
  requested_by BIGINT NOT NULL REFERENCES users(id),
  reason       TEXT NOT NULL,
  status       request_status NOT NULL DEFAULT 'menunggu',
  decided_by   BIGINT REFERENCES users(id),
  decided_at   TIMESTAMPTZ
);

CREATE TABLE report_edits (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  report_id   UUID NOT NULL REFERENCES reports(id),
  edited_by   BIGINT NOT NULL REFERENCES users(id),
  request_id  BIGINT REFERENCES edit_requests(id),
  before_data JSONB NOT NULL,
  edited_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE attendances (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  officer_id   BIGINT NOT NULL REFERENCES users(id),
  work_date    DATE NOT NULL,
  check_in_at  TIMESTAMPTZ NOT NULL,
  latitude     DOUBLE PRECISION NOT NULL,
  longitude    DOUBLE PRECISION NOT NULL,
  distance_m   REAL NOT NULL,
  photo_path   TEXT NOT NULL,
  check_out_at TIMESTAMPTZ,
  UNIQUE (officer_id, work_date)
);

CREATE TABLE location_points (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  attendance_id BIGINT NOT NULL REFERENCES attendances(id),
  latitude      DOUBLE PRECISION NOT NULL,
  longitude     DOUBLE PRECISION NOT NULL,
  accuracy_m    REAL,
  is_mock       BOOLEAN NOT NULL DEFAULT FALSE,
  recorded_at   TIMESTAMPTZ NOT NULL,
  UNIQUE (attendance_id, recorded_at)
);

CREATE TABLE anomalies (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  officer_id BIGINT NOT NULL REFERENCES users(id),
  type       TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  detail     JSONB NOT NULL DEFAULT '{}',
  handled_by BIGINT REFERENCES users(id),
  handled_at TIMESTAMPTZ,
  note       TEXT,
  UNIQUE (officer_id, type, started_at)
);

CREATE TABLE payments (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  arrears_id  BIGINT REFERENCES arrears(id),
  idpel       VARCHAR(12),
  amount      BIGINT NOT NULL,
  paid_at     TIMESTAMPTZ NOT NULL,
  source_file TEXT NOT NULL,
  approved_by BIGINT REFERENCES users(id),
  approved_at TIMESTAMPTZ
);

CREATE TABLE wa_templates ( (ditunda / jangan dikerjakan)
  id   SMALLINT PRIMARY KEY,
  name TEXT NOT NULL,
  body TEXT NOT NULL
);

CREATE TABLE audit_logs (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id    BIGINT NOT NULL REFERENCES users(id),
  action      TEXT NOT NULL CHECK (action IN ('create','update','delete')),
  entity      TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  before_data JSONB,
  after_data  JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value JSONB NOT NULL
);
```

Aturan di aplikasi: `coordinator_id` harus akun koordinator, `officer_id` harus akun petugas, dan `password_hash` serta NIK tidak boleh masuk audit log dalam bentuk asli.

### 6.3 Pemetaan Kolom Excel

File contoh berisi satu sheet dengan 37 kolom. Satu baris = satu pelanggan dengan akumulasi tunggakan.

| Kolom Excel | Tujuan | Catatan |
| --- | --- | --- |
| `NO` | tidak disimpan | Nomor urut |
| `IDPEL` | `customers.idpel` | Baca sebagai teks |
| `NO RBM`, `NAMA GARDU`, `KODE BACA`, `HARI BACA` | `customers` | |
| `PETUGAS` | `arrears.officer_id` | Lewat `officer_aliases` |
| `KODIR` | `users.coordinator_id` | Dicek, beri peringatan jika berbeda |
| `NAMA PELANGGAN`, `ALAMAT` | `customers` | Rapikan spasi |
| `GOL`, `TRF`, `DAYA` | `customers` | |
| `BL Awal`, `BL Akhir`, `LBR` | `arrears` | Format `YYYYMM`, `LBR` = jumlah bulan |
| `RPTAG`, `RPBK`, `TOTAL` | `arrears` | `TOTAL = RPTAG + RPBK` |
| `LATITUDE`, `LONGITUDE` | `customers.source_lat/lng` | Teks, bisa `#N/A` |
| `CLUSTER 2`, `CLUSTER 3` | `arrears` | Rentang nominal |
| `TGL BAYAR`, `STATUS` | diisi sistem saat ekspor | Di contoh berisi `#N/A` |
| `KATEGORI` | `arrears.kategori` | EKSTRIM, HABIT, KHUSUS, MANDIRI, PELANGGAN BARU, PRIORITAS |
| `PRATUL`, `TO CETAK1`, `TO CETAK2`, `CETAK PRATUL`, `LUNAS ALAMI`, `KET LUNAS ALAMI`, `LUNAS`, `SEGMENTASI SEPT`, `SEGMENTASI`, `KETERANGAN JAM PRATUL`, `JAM LUNAS` | `arrears.extra` | Kosong di contoh, arti perlu dikonfirmasi |

Importer harus memangkas spasi pada judul kolom (contoh: `PRATUL ` dan `LUNAS `).

---

## 7. Tech Stack

| Lapisan | Teknologi | Peran |
| --- | --- | --- |
| Frontend | Next.js (React + TypeScript) | Semua halaman web |
| Styling & UI | Tailwind CSS + shadcn/ui | Tabel, form, kartu, dialog |
| Grafik | Recharts | Grafik Pratul/TUL dan penagihan |
| Peta & Tracking | Google Maps API | Bubble posisi, rute, titik pelanggan |
| Backend | Node.js (API route Next.js) | Validasi, hak akses, import, anomali |
| Database | PostgreSQL | Semua data |
| drizzle-orm | pg | drizzle-kit |
| Autentikasi | Lapisan auth bawaan template, diperluas | Multi-pengguna, 4 role |
| Excel *(tambahan)* | ExcelJS | Baca dan ekspor `.xlsx` |
| PDF *(tambahan)* | @react-pdf/renderer | Laporan, BA Bongkar, cetak massal |
| Penyimpanan foto *(tambahan)* | Docker volume | Foto absen dan bukti |
| Deployment | Docker Compose (app + PostgreSQL) | Server atau lokal |


```env
DATABASE_URL=
AUTH_SECRET=
NIK_ENCRYPTION_KEY=
SEED_SUPERUSER_USERNAME=
SEED_SUPERUSER_PASSWORD=
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=
UPLOAD_DIR=
APP_TIMEZONE=Asia/Jakarta
```

**Data seed:** 1 superuser, 1 admin, 2 koordinator, 6 petugas, 1 kantor, dan 50 pelanggan **fiktif**.
