<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, run `npx --no-install next internal agent-feedback-instructions` once from the directory whose `package.json` declares `next` without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

<!-- END:nextjs-agent-feedback -->

## Aturan Proyek — Web Monitoring Penagihan Tunggakan PLN (PT DEI)

### Dokumen Acuan Wajib
- Kebutuhan bisnis, hak akses, alur kerja, dan skema DB: `PRD-Web-Monitoring-Petugas-PLN.md`.
- Standar visual, token warna, tipografi, layout, badge, dan pola halaman: `DESIGN.md` (wajib dirujuk pada setiap pekerjaan UI; perhatikan penulisan kapital sesuai nama file asli `DESIGN.md`).

### Stack & Struktur Repo
- Gunakan struktur root repo yang sudah ada (`app/`, `components/`, `lib/`, `db/`) serta versi paket di `package.json` (Next.js 16 App Router, Tailwind CSS v4, shadcn/ui preset `base-nova` / `@base-ui/react`, Zod v4, PostgreSQL + Drizzle ORM + `pg`).
- Karena shadcn/ui memakai `@base-ui/react` (`base-nova`), gunakan API Base UI yang sesuai (jangan memakai prop khusus Radix seperti `asChild`).
- Pasang komponen `shadcn/ui` secara bertahap sesuai kebutuhan tiap fase.
- Kerjakan bertahap sesuai Urutan Vibe Coding di Bagian 3 PRD (Tahap 1–8) dan verifikasi setiap tahap sebelum lanjut.

### Database & Migrasi Drizzle
- Kelola perubahan skema lewat `drizzle-kit generate` dan terapkan dengan `drizzle-kit migrate` (jangan gunakan `drizzle-kit push` pada setup/Docker agar trigger dan custom SQL tidak hilang).
- Trigger PostgreSQL (immutability `audit_logs` menolak `UPDATE`/`DELETE`) dan expression index (`right(idpel, 5)`) wajib berada pada file migrasi `--custom`.
- Jangan tambahkan `CHECK (total = rptag + rpbk)` di DB; validasi selisih dilakukan saat preview import.
- Query pencarian 5 angka terakhir IDPEL harus selalu memakai `right(idpel, 5) = $1`.

### Fitur Ditunda (Jangan Dibuat)
- **WA Blast ditunda:** jangan membuat halaman `/wa`, menu sidebar WA, endpoint `/api/wa`, tabel `wa_templates`, maupun tombol/tautan `wa.me`.
- Kolom `phone_1` dan `phone_2` di `customers` serta snapshot-nya di `reports` tetap dipertahankan.

### Keamanan, Privasi & Konvensi Domain
- Jangan pernah meminta atau menyimpan file Excel PLN asli maupun secret asli di repository; seluruh seed dan pengujian hanya memakai data fiktif. `db/seed.ts` tidak boleh menyimpan password default hardcode (fail fast jika `SEED_SUPERUSER_PASSWORD` kosong).
- Autentikasi memakai DB-backed opaque session token (tabel `sessions` dengan `channel`, `expires_at`, index `user_id`, token di-hash SHA-256): cookie `HttpOnly` + `SameSite=Lax` (`Secure` mengikuti env) untuk web dan Bearer token untuk API mobile.
- Cabut seluruh sesi aktif pengguna saat akun di-soft-delete, dinonaktifkan (`is_active = false`), maupun saat password diubah.
- Otorisasi 4 role (`superuser`, `admin`, `koordinator`, `petugas`) wajib diperiksa di server pada setiap route dan endpoint; akun `petugas` ditolak login di web.
- Simpan waktu dalam `timestamptz` UTC; tampilkan UI dan hitung batas harian (absen, kuota edit 2x) dalam `Asia/Jakarta` (WIB).
- Enkripsi NIK memakai AES-256-GCM dengan IV acak per baris; jangan pernah mencatat `password_hash` atau NIK mentah ke `audit_logs`.
- Simpan foto di `UPLOAD_DIR` di luar `public/` dan sajikan hanya lewat API route terautentikasi.
- Jangan hardcode data dummy di komponen UI; selalu baca dari PostgreSQL (melalui seed fiktif saat dev).

