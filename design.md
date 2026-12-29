# DESIGN.md — Web Monitoring Penagihan Tunggakan PLN (PT DEI)

Dokumen ini menjadi acuan visual tunggal untuk seluruh halaman web di proyek ini (Next.js App Router + Tailwind CSS + shadcn/ui + Lucide Icons + Recharts + Google Maps). Rujuk file ini bersama `PRD-Web-Monitoring-Petugas-PLN.md` dan `AGENTS.md` pada setiap tahap pengerjaan.

## 1. Arah Visual & Prinsip Desain

- **Karakter:** Dashboard operasional bersih, terang (*light mode* saja pada versi awal), tenang, padat data, dan mudah dibaca berjam-jam di monitor kantor maupun tablet.
- **Yang diadopsi dari referensi layout:**
  - Latar kanvas abu-abu sangat muda dengan kartu putih bersih.
  - Sidebar putih tetap di sisi kiri dengan indikator menu aktif berbentuk pil membulat, serta blok profil pengguna dan tombol keluar di bagian kiri bawah.
  - Header halaman sederhana: judul di kiri, filter periode/tanggal atau aksi utama di kanan.
  - Baris 4 kartu KPI ringkas di bagian atas dashboard dengan wadah ikon membulat lembut, angka besar tebal, dan label pendek.
  - Tata letak grafik berpasangan di dashboard (grafik tren/perbandingan lebih lebar di kiri, grafik proporsi *donut* lebih ringkas di kanan).
- **Penyesuaian untuk operasional PLN (menggantikan nuansa e-commerce):**
  - Gunakan palet **slate + biru operasional (navy/blue)** yang tegas dan konsisten. **Hilangkan** gradasi biru–ungu–pink serta warna pastel warna-warni yang dekoratif.
  - Seluruh kartu, tabel, dan panel wajib memakai **border tipis 1 px** (`#E2E8F0`) agar batas elemen tetap jelas di monitor berkontras rendah; bayangan dibuat sangat halus (`shadow-xs` atau flat).
  - Gunakan **kerapatan baris *compact*** untuk semua tabel operasional, bukan jarak lebar bergaya daftar pesanan toko online.
  - **Tanpa konten e-commerce:** jangan menyalin teks bahasa Inggris, logo contoh, rating bintang, foto produk, atau menu yang tidak ada di PRD.
- **Cakupan aktif:** Seluruh antarmuka wajib berbahasa Indonesia. Menu dan halaman **WA Blast (`/wa`) ditunda** sehingga tidak boleh muncul di sidebar maupun tombol halaman mana pun sampai diaktifkan kembali.

## 2. Token Warna & Pemetaan Tema

Petakan token berikut ke variabel CSS pada `src/app/globals.css` (selaraskan dengan format tema `shadcn/ui` yang sudah terpasang; jangan mematahkan token bawaan atau menulis warna acak langsung di tiap komponen).

### 2.1 Warna Dasar & Permukaan

| Token Semantik | Nilai Hex | Penggunaan |
| --- | --- | --- |
| Background / Canvas | `#F4F6F9` | Latar belakang utama halaman di luar kartu |
| Surface / Card | `#FFFFFF` | Kartu, tabel, sidebar, modal, header atas |
| Surface Subtle | `#F8FAFC` | Header tabel, baris *hover* lembut, panel info sekunder |
| Border Default | `#E2E8F0` | Garis tepi kartu, sidebar, divider utama |
| Border Subtle | `#F1F5F9` | Pemisah antarbaris tabel |
| Border Input | `#CBD5E1` | Garis tepi input, select, tombol outline |
| Text Primary | `#0F172A` | Judul, angka KPI, teks isi utama |
| Text Secondary | `#475569` | Label tabel, deskripsi, ikon menu tidak aktif |
| Text Muted | `#64748B` | Teks bantu, timestamp, placeholder, label kolom minor |

### 2.2 Warna Brand & Aksi

| Token | Nilai Hex | Penggunaan |
| --- | --- | --- |
| Primary | `#1D4ED8` | Tombol aksi utama, tautan aktif, indikator fokus |
| Primary Hover | `#1E40AF` | State hover tombol utama |
| Primary Soft Bg | `#EFF6FF` | Latar item menu sidebar aktif, highlight seleksi lembut |
| Primary Soft Border | `#BFDBFE` | Garis tepi penekanan informasi ringan |
| Focus Ring | `#3B82F6` | Ring aksesibilitas navigasi keyboard |

### 2.3 Warna Semantik & Visualisasi Data (Recharts)

| Kategori | Teks | Latar Lembut | Border | Aksen Grafik / Solid |
| --- | --- | --- | --- | --- |
| **Success** (Disahkan, Lunas, Valid, Cocok) | `#166534` | `#F0FDF4` | `#BBF7D0` | `#16A34A` |
| **Warning** (Menunggu, Pratul, Selisih, Perhatian) | `#92400E` | `#FFFBEB` | `#FDE68A` | `#D97706` |
| **Orange / Eksekusi Ringan** (Menolak, Padam) | `#9A3412` | `#FFF7ED` | `#FED7AA` | `#EA580C` |
| **Danger** (Ditolak, Anomali Berat, Bongkar) | `#991B1B` | `#FEF2F2` | `#FECACA` | `#DC2626` |
| **Info** (TUL, Admin, Proses) | `#1E40AF` | `#EFF6FF` | `#BFDBFE` | `#2563EB` |
| **Teal** (Perbandingan grafik seri ke-2) | `#115E59` | `#F0FDFA` | `#99F6E4` | `#0F766E` |
| **Neutral** (Nonaktif, Kosong, Tidak Ditemukan) | `#334155` | `#F1F5F9` | `#CBD5E1` | `#64748B` |
| **Dark Slate** (Khusus badge `superuser`) | `#FFFFFF` | `#0F172A` | `#0F172A` | `#0F172A` |

Untuk Recharts: gunakan garis tegas dengan ketebalan `2px`, sudut batang ringan (`radius={[4, 4, 0, 0]}`), grid horizontal tipis `#E2E8F0` (`vertical={false}`), dan tooltip putih ber-border `#CBD5E1` (bukan bubble hitam pekat).

## 3. Tipografi, Angka & Format Lokal

- **Font utama:** `Inter` (melalui `next/font/google`), fallback sistem sans-serif.
- **Font monospace:** `JetBrains Mono` atau monospace bawaan untuk **IDPEL (12 karakter)**, **kode koordinat**, **potongan diff JSON pada audit log**, dan **nomor alias**.
- **Angka tabular wajib (`tabular-nums`):** terapkan pada semua nominal Rupiah, IDPEL, hitungan KPI, jarak (meter), persentase, dan kolom numerik tabel agar sejajar vertikal.
- **Skala ukuran:**
  - Judul halaman (`H1`): `20px–22px`, `font-semibold`, `tracking-tight`, `#0F172A`.
  - Judul kartu / section (`H2`/`H3`): `15px–16px`, `font-semibold`.
  - Angka KPI utama: `24px–28px`, `font-bold`, `tabular-nums`.
  - Teks isi & form: `14px`, `font-normal`.
  - Teks sel tabel operasional: `13px` (ringkas dan tajam); header tabel `12px`, `font-semibold`, `#475569`, rata kiri untuk teks dan rata kanan untuk angka/Rupiah.
  - Badge, caption, timestamp minor: `11px–12px`, `font-medium`.
- **Format data Indonesia & zona waktu:**
  - Mata uang: `Rp 1.250.000` (rata kanan di tabel, tanpa desimal `,00` kecuali diperlukan rekonsiliasi).
  - Waktu: semua nilai disimpan UTC di DB dan **ditampilkan WIB (`Asia/Jakarta`)**, format standar `30 Des 2026, 09.15 WIB` atau `30/12/2026 09:15 WIB` di sel tabel padat.
  - Tanggal filter: format `dd/MM/yyyy` (label Bahasa Indonesia).
  - Nomor HP: format terbaca (contoh `0812-xxxx-xxxx`); NIK selalu ditampilkan tersamar secara default (contoh `3372••••••••0001`).

## 4. Layout Shell & Struktur Navigasi

### 4.1 Ukuran & Kerangka

- **Desktop (`>= 1024px`):** Sidebar kiri tetap selebar `248px` (bisa diciutkan ke `68px` hanya jika dibutuhkan nanti), latar `#FFFFFF`, border kanan `1px solid #E2E8F0`. Area konten memiliki *padding* `20px–24px` di atas latar `#F4F6F9`, lebar penuh hingga `max-w-[1440px]` (khusus `/qa` dan `/peta` gunakan lebar penuh tanpa batas sempit).
- **Tablet (`768px–1023px`):** Sidebar berubah menjadi *drawer/sheet* yang dibuka dari tombol menu di header atas (`60px`). Filter dan kartu KPI turun ke grid 2 kolom (`grid-cols-2`).
- **Header atas area konten:** Sticky ringan atau menyatu dengan judul halaman, breadcrumb singkat (khusus halaman detail seperti `/pelanggan/[id]`), serta slot aksi utama (misalnya filter periode, tombol *Ekspor Excel*, atau tombol *Tambah Pengguna*).
- **Blok bawah sidebar:** Nama pengguna, badge role, indikator kantor (bila ada), dan tombol **Keluar** (Logout) yang selalu mudah dijangkau.

### 4.2 Pengelompokan Sidebar (12 Menu Aktif)

Gunakan ikon `lucide-react` berukuran `18px` (`strokeWidth={1.75}`). Halaman `/login` berdiri tanpa sidebar, dan `/pelanggan/[id]` diakses dari daftar/peta (bukan item sidebar). Menu `/wa` **belum dibuat**.

| Grup | Menu | Route | Role yang Melihat |
| --- | --- | --- | --- |
| **Utama** | Dashboard | `/dashboard` | Superuser, Admin, Koordinator |
| **Operasional** | Data Pelanggan | `/pelanggan` | Superuser, Admin, Koordinator |
| | Peta & Tracking | `/peta` | Superuser, Admin, Koordinator |
| | Absensi | `/absen` | Superuser, Admin, Koordinator |
| | Anomali | `/anomali` | Superuser, Admin, Koordinator |
| **Tindak Lanjut & Data** | Import Excel | `/import` | Superuser, Admin |
| | Pengesahan | `/pengesahan` | Superuser, Admin, Koordinator |
| | Tabel QA | `/qa` | Superuser, Admin, Koordinator |
| | Rekonsiliasi | `/rekon` | Superuser, Admin |
| **Sistem** | Pengguna | `/pengguna` | Superuser, Admin |
| | Riwayat Audit | `/riwayat` | Superuser, Admin |
| | Pengaturan | `/pengaturan` | Superuser, Admin |

> **Aturan bertahap:** Menu yang halamannya belum dibangun pada tahap pengerjaan saat ini sebaiknya **disembunyikan** atau ditampilkan *disabled* berlabel `"Segera"` agar tidak menghasilkan tautan 404. Visibilitas menu hanya untuk kerapian UI; otorisasi asli tetap wajib diperiksa di server pada setiap endpoint dan route.

## 5. Standar Komponen Inti (`shadcn/ui`)

Pasang komponen `shadcn/ui` **secara bertahap sesuai kebutuhan tiap fase** (jangan mengunduh semua komponen sekaligus).

- **Kartu (`Card`):** `bg-white border border-slate-200 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)]`, padding `16px–20px`. Hindari radius berlebih (`rounded-3xl`) pada kartu tabel/form.
- **Kartu KPI (4 kolom di desktop, 2 kolom di tablet):**
  - Wadah ikon `40px × 40px` `rounded-lg` dengan latar warna lembut dan ikon semantik.
  - Angka metrik utama besar & `tabular-nums`, label 1 baris singkat, dan baris perbandingan opsional (misalnya persentase atau nominal) di bawahnya.
- **Tabel Data Operasional (`Table`):**
  - Tinggi baris padat (`36px–40px` untuk tabel padat `/pelanggan`, `/qa`, `/riwayat`; `44px` jika ada foto mini/dua baris singkat seperti `/pengguna`).
  - Header `bg-slate-50`, `sticky top-0`, border bawah `1px solid #E2E8F0`.
  - Hover baris `bg-slate-50/80`; tidak memakai *zebra striping* pekat kecuali pada `/qa` jika diperlukan.
  - Kolom IDPEL memakai font monospace; nominal Rupiah, angka bulan (`LBR`), dan jarak (`m`) rata kanan.
  - Sediakan bar **pagination** konsisten di bawah kartu tabel: ringkasan `"Menampilkan 1–25 dari 1.240 data"`, pilihan ukuran halaman (`25 / 50 / 100`), dan tombol navigasi halaman.
  - Untuk tabel lebar (`/qa`), bungkus dengan horizontal scroll rapi dan bekukan (*sticky left*) kolom kunci (`IDPEL` dan `NAMA PELANGGAN`).
- **Bar Pencarian & Filter:**
  - Tempatkan langsung di atas tabel dalam satu kartu terpadu (flex wrap yang rapi, tinggi kontrol `36px`).
  - Input pencarian IDPEL harus eksplisit menjelaskan dukungan **5 angka terakhir IDPEL** (contoh placeholder: `"Cari 5 angka akhir IDPEL atau nama..."`).
  - Jika filter aktif lebih dari 0, tampilkan tombol ringan `"Reset filter"`.
- **Tombol (`Button`):** Tinggi default `36px` (`h-9`), `h-8` untuk aksi dalam baris tabel/filter padat, radius `rounded-lg`. Satu tombol aksi utama (`default`) per area header; aksi sekunder memakai `outline` atau `ghost`; aksi destruktif (tolak laporan, nonaktifkan akun) memakai `destructive` atau konfirmasi `AlertDialog`.
- **Form, Dialog & Sheet:**
  - Input standar `h-9`, label selalu terlihat di atas field (`text-[13px] font-medium text-slate-700`), pesan validasi Zod langsung di bawah input dalam Bahasa Indonesia.
  - Gunakan `Dialog` untuk aksi ringkas (tambah/edit akun, tolak laporan wajib alasan, persetujuan edit tambahan).
  - Gunakan `Sheet` (panel samping) untuk inspeksi cepat detail (foto absen, diff JSON audit log, detail cepat petugas di peta) tanpa meninggalkan konteks tabel.
- **State Kosong, Memuat & Error:**
  - *Loading:* gunakan `Skeleton` yang menyerupai bentuk kartu/baris tabel (hindari spinner layar penuh untuk pindah filter).
  - *Empty state:* ikon kecil monokrom, judul jelas (contoh `"Belum ada laporan menunggu pengesahan"`), keterangan singkat, dan tombol reset filter bila akibat pencarian.
  - *Error state:* banner/alert dengan pesan Bahasa Indonesia yang bisa ditindaklanjuti dan tombol `"Coba lagi"` (tanpa menampilkan stack trace).
  - *Indikator realtime:* pada halaman yang melakukan polling 10 detik (`/peta`, `/pelanggan`, `/pengesahan`, `/anomali`), tampilkan label kecil waktu pembaruan terakhir di header (contoh: `"Diperbarui 09.15.40 WIB"` + ikon refresh halus), bukan badge berkedip mencolok.

## 6. Peta Warna Badge Status Domain

Setiap badge menggunakan `rounded-md px-2 py-0.5 text-[11px] font-medium border whitespace-nowrap inline-flex items-center gap-1`. Jangan hanya mengandalkan warna—selalu tampilkan label teks jelas (tambah ikon kecil hanya pada status peringatan/kritis bila membantu pemindaian cepat).

| Kelompok | Nilai Enum DB | Label UI | Gaya Warna |
| --- | --- | --- | --- |
| **Role (`user_role`)** | `superuser` | Superuser | Dark Slate (`#0F172A` bg, teks putih) |
| | `admin` | Admin | Info (Biru lembut) |
| | `koordinator` | Koordinator | Teal lembut |
| | `petugas` | Petugas | Neutral (Slate lembut) |
| **Tahap (`stage`)** | `pratul` | Pratul | Warning (Amber lembut) |
| | `tul` | TUL | Info (Biru lembut) |
| **Status Laporan (`review_status`)** | `menunggu` | Menunggu | Warning (Amber lembut) |
| | `disahkan` | Disahkan | Success (Hijau lembut) |
| | `ditolak` | Ditolak | Danger (Merah lembut) |
| **Izin Edit (`request_status`)** | `menunggu` | Menunggu Izin | Warning (Amber lembut) |
| | `disetujui` | Disetujui | Success (Hijau lembut) |
| | `ditolak` | Ditolak | Danger (Merah lembut) |
| | `terpakai` | Terpakai | Neutral (Slate lembut) |
| **Status Lapangan (`field_status`)** | `sudah_bayar` | Sudah Bayar (Klaim) | Success (Hijau lembut) |
| | `janji_bayar` | Janji Bayar | Info (Biru lembut) |
| | `rumah_kosong` | Rumah Kosong | Neutral (Slate lembut) |
| | `tidak_ditemukan` | Tidak Ditemukan | Neutral (Slate lembut) |
| | `menolak` | Menolak | Orange lembut |
| | `padam` | Padam | Orange lembut |
| | `copot_mcb` | Copot MCB | Danger (Merah lembut) |
| | `bongkar` | Bongkar | Danger tegas (`#FEE2E2` bg, `#991B1B` teks, `#FCA5A5` border) |
| **Anomali** | `tidak_absen` | Tidak Absen | Danger (Merah lembut) |
| | `lokasi_palsu` | Lokasi Palsu | Danger tegas |
| | `lompatan_jarak` | Lompatan Jarak | Danger (Merah lembut) |
| | `bukti_jauh` | Bukti > 100 m | Warning (Amber lembut) |
| | `sinyal_hilang` | Sinyal Hilang | Warning (Amber lembut) |
| | `diam_lama` | Diam > 60 mnt | Neutral / Amber ringan |
| **Rekonsiliasi** | cocok / lunas | Cocok / Lunas | Success (Hijau lembut) |
| | selisih | Selisih Nominal | Warning (Amber lembut) |
| | tidak ditemukan | Tidak Ditemukan | Danger (Merah lembut) |
| **Akun** | aktif / soft-deleted | Aktif / Nonaktif | Success (Hijau lembut) / Neutral (Slate, teks redup) |

## 7. Panduan Pola per Halaman

### Prioritas Tahap 1 (Dibangun Pertama)

- **`/login`:** Layar bersih tanpa sidebar. Kartu terpusat (atau *split* ringan: panel kiri slate gelap `#0F172A` berisi identitas sistem PT DEI & nama aplikasi singkat, panel kanan putih berisi form login). Hanya field `Username`, `Password` (dengan tombol lihat/sembunyikan), tombol `Masuk`, dan pesan error netral. Tanpa tombol daftar mandiri dan tanpa gambar stok.
- **`/pengguna`:** Header dengan judul, filter `Role` / `Status` / pencarian nama-username, dan tombol utama `+ Tambah Pengguna`. Tabel compact berisi Nama, Username, Role (badge), Koordinator, Kantor, Status (Aktif/Nonaktif), dan tombol aksi (`Ubah`, `Nonaktifkan` — *soft delete* memakai `AlertDialog`). Form tambah/edit di `Dialog` menampilkan field `Koordinator` & `Kantor` secara wajib saat role `petugas` dipilih.
- **`/riwayat`:** Tampilan audit log baca-saja (*read-only*, tanpa tombol edit/hapus). Filter aktor, aksi (`create` / `update` / `delete`), entitas, dan rentang tanggal WIB. Klik baris membuka `Sheet` detail berisi perbandingan berdampingan `Sebelum` vs `Sesudah` (`before_data` / `after_data`) dalam blok monospace ringan.

### Panduan Halaman Tahap 2–8 (Acuan Konsistensi Lanjutan)

- **`/dashboard`:** Baris filter periode di header kanan. Baris 1: 4 kartu KPI (`Total Pelanggan`, `Total Tunggakan Rp`, `Sudah Dikunjungi`, `Lunas`). Baris 2: grafik tren/perbandingan Pratul vs TUL (lebar 2/3) + donut proporsi status (lebar 1/3). Baris 3: tabel ringkas kinerja per Koordinator/Petugas + daftar anomali terbaru.
- **`/import`:** Zona unggah `.xlsx` (maks 10 MB) di atas. Setelah pratinjau: ringkasan jumlah baris (valid / error / nama belum dipetakan), panel pemetaan manual `PETUGAS`/`KODIR` yang belum cocok, dan tabel pratinjau dengan baris bermasalah diberi tint merah lembut `#FEF2F2` beserta alasan error di kolom pertama/terakhir.
- **`/pelanggan`:** Bar pencarian 5 angka terakhir IDPEL + filter (`Kode Baca`, `First Input`, `Petugas`, `Tahap`, `Kategori`, `Status`) + sort (`Rupiah` / `IDPEL`). Tabel padat dengan tautan klik ke detail.
- **`/pelanggan/[id]`:** Header ringkas (IDPEL monospace, Nama, badge tahap & status, tombol `Cetak PDF` saat tahap cetak aktif). Grid 2 kolom di desktop: kiri berisi ringkasan tunggakan, data identitas, **NIK tersamar** (tombol buka/tutup masker sesuai izin), 2 nomor HP, dan riwayat laporan/perubahan; kanan berisi galeri maksimal 3 foto bukti (klik untuk zoom beserta koordinat & timestamp WIB) dan peta lokasi titik sumber vs *live tagging*.
- **`/peta`:** *Split-view* tinggi penuh (`calc(100vh - 60px)`): panel kiri sempit (`300px–340px`) daftar petugas aktif, status absen, dan filter Koordinator; area kanan Google Maps dengan penanda *bubble* petugas, rute polyline harian, dan info popup ringkas saat diklik.
- **`/absen`:** Filter tanggal WIB & Koordinator/Petugas. Tabel ringkas menampilkan nama, jam masuk/pulang WIB, jarak ke kantor (`m`), status validasi. Klik baris membuka `Sheet` verifikasi foto selfie absen, koordinat, dan jarak radius 100 m.
- **`/pengesahan`:** Tab segmented untuk `Menunggu Pengesahan` dan `Permintaan Edit (> 2x)`. Kartu/panel review menampilkan foto bukti, data isian, jarak bukti ke pelanggan, dan tombol `Sahkan` (Success) serta `Tolak` (membuka `Dialog` wajib alasan).
- **`/qa`:** Tampilan menyerupai *spreadsheet* lebar penuh dengan horizontal scroll, kolom `IDPEL` & `NAMA PELANGGAN` *sticky left*, header *sticky top*, filter lengkap, serta tombol `Ekspor Excel (.xlsx)` di header kanan.
- **`/rekon`:** Unggah file pembayaran/rekening koran, ringkasan hasil pencocokan (Cocok / Selisih / Tidak Ditemukan), tabel perbandingan nominal tagihan vs mutasi, dan tombol persetujuan akhir SPV/MU.
- **`/anomali`:** Kartu hitungan per jenis anomali di atas, diikuti tabel event anomali (petugas, tipe badge, waktu mulai WIB, detail, status penanganan) dengan aksi tandai sudah ditangani + catatan Koordinator/Admin.
- **`/pengaturan`:** Form terstruktur dalam kartu terpisah (Batas Anomali seperti radius, sinyal hilang, diam lama; Data Kantor & koordinat; Template/konfigurasi sementara yang nanti mudah diperbarui).

## 8. Aksesibilitas & Larangan Utama

- Pastikan kontras teks minimal WCAG AA (`>= 4.5:1` untuk teks normal; jangan menaruh teks `#94A3B8` di atas latar putih untuk data penting).
- Semua tombol ikon saja (logout, tutup modal, zoom foto, aksi baris) wajib memiliki `aria-label` dan `title` Bahasa Indonesia.
- Area klik/sentuh minimum `36px × 36px` agar nyaman di tablet lapangan/kantor.
- **Jangan dilakukan:**
  - Jangan memakai warna ungu/neon, *glassmorphism*, gradasi besar pada background, atau animasi berat yang mengganggu kerja harian.
  - Jangan menyimpan data *dummy* yang di-hardcode di komponen UI; selalu ambil dari PostgreSQL (melalui seed fiktif saat dev).
  - Jangan menampilkan foto privat (`UPLOAD_DIR`) melalui URL publik `/public`; gunakan *API route* terautentikasi.
  - Jangan menaruh menu, tab, atau tombol WA Blast (`/wa` / `wa.me`) sebelum keputusan penundaan dicabut.
