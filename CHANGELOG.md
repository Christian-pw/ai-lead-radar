# Changelog — RadarLead AI

Catatan lengkap perjalanan pengembangan **RadarLead AI** dari inisialisasi awal hingga versi produksi live di Google Cloud Run.

---

## [1.4.1] — Audit Kelayakan QA & Perbaikan Keamanan/Keandalan Produksi

### Diperbaiki
- **Keamanan Hapus Lintas Akun (`src/lib/db.ts`):** `deleteLeads` kini memverifikasi kepemilikan `owner_id` di SQLite terlebih dahulu sebelum menghapus dokumen dari Cloud Firestore `radarlead-db`.
- **Filter Telepon Kantor/Landline (`src/lib/radar-engine.ts`):** `normalizeIndonesianPhone` kini menolak nomor telepon kantor lokal (`(021)...`, `(022)...`) dan call center pendek (`1500...`) kecuali berasal dari tautan `wa.me` resmi, sehingga tombol **WA** tidak menghasilkan tautan WhatsApp tidak valid.
- **Auto-Fallback Gemini pada "Buat Ulang AI" (`src/lib/radar-engine.ts`):** `regenerateDraftsForLead` kini menggunakan rantai fallback model (`model pilihan` → `gemini-2.5-flash-lite` → `gemini-3.5-flash-lite` → `gemini-3.8-flash`) agar tahan terhadap `HTTP 503`.
- **Ketahanan Hidrasi Firestore (`src/lib/db.ts`):** Jika hidrasi awal gagal sementara, cache tidak dikunci permanen sehingga permintaan berikutnya otomatis mencoba ulang; data demo juga tidak ditanam ulang pada akun yang sudah aktif.
- **Sanitasi Tautan `wa.me`:** Membersihkan karakter non-angka sebelum membentuk URL `wa.me` di Ekspor CSV, Salin ke Google Sheets, dan Telegram Digest.

---

## [1.4.0] — Login Google (Firebase Auth), Persistensi Pengaturan Cloud, Domain `.cloud.run`, Ekspor Google Sheets & Telegram Otomatis

### Ditambahkan
- **Autentikasi Google Sign-In (`Firebase Auth`):**
  - Integrasi Firebase Web SDK (`src/lib/firebase-client.ts`) dengan `signInWithPopup`, normalisasi otomatis `127.0.0.1` → `localhost`, serta tautan fallback *"Buka di Browser untuk Login"* untuk webview/iframe.
  - Verifikasi ID Token sisi server (`src/lib/auth-server.ts`) menggunakan `firebase-admin/auth` pada seluruh 9 endpoint `/api/*` (`401 Unauthorized` jika belum login).
  - Halaman **Login Google** terproteksi di `DashboardApp.tsx` serta tampilan profil pengguna + tombol **Keluar** di footer sidebar.
- **Persistensi Penuh per Akun di Cloud Firestore (`radarlead-db`):**
  - Menambahkan koleksi baru `/userSettings/{userId}` di `firebase-blueprint.json`, `firestore.rules`, `src/lib/firestore-sync.ts`, dan `src/lib/db.ts`.
  - Seluruh data (`leads`, `leadNotes`, `icpProfiles`, `radarRuns`, `userSettings` termasuk API key Gemini/Serper/Telegram, batas aman kirim, dan sisa kuota Serper) diisolasi per `ownerId` dan otomatis terhidrasi saat Cloud Run *cold start*.
  - Hidrasi otomatis prospek live awal untuk akun pemilik utama agar data hasil scan sebelumnya tidak hilang.
- **URL Kustom Gratis Google Cloud Run:**
  - Memetakan domain kustom `https://radarlead-ai.cloud.run` ke layanan `radarlead-ai` di `asia-south1` dan mengotorisasi seluruh domain (`radarlead-ai.cloud.run`, `.run.app`, `localhost`) di Firebase Auth.
- **Ekspor Google Sheets & CSV UTF-8 BOM:**
  - Tombol **Salin ke Sheets** di toolbar Prospek (format TSV termasuk link `wa.me` siap klik & draf pesan, tinggal `Ctrl+V` di Google Sheets).
  - Tombol **CSV** ditingkatkan dengan UTF-8 BOM + kolom Jabatan, Link WA, Website, dan URL Sinyal.
  - Endpoint baru `GET /api/leads/export` terautentikasi untuk unduhan langsung CSV UTF-8 BOM.
- **Notifikasi Telegram Otomatis & 1-Klik:**
  - Toggle **Notifikasi Telegram Otomatis** di halaman *Pengaturan API* (`auto_telegram_digest`) yang otomatis mengirim ringkasan 5 prospek panas (skor ≥ 80%) setiap selesai scan Radar Live.
  - Tombol **Telegram** 1-klik langsung di toolbar halaman Prospek.
  - Beralih ke `parse_mode: "HTML"` dengan escaping aman di `sendTelegramDigest` agar nama bisnis dengan karakter khusus tidak menyebabkan error parsing Telegram.
- **Dokumentasi GitHub Lengkap:**
  - Pembaruan menyeluruh `README.md` berbahasa Indonesia dan penambahan `CHANGELOG.md`.

### Keamanan
- Memperbarui dan mengaudit ulang `firestore.rules` untuk koleksi `/userSettings/{userId}` dengan akses ketat `owner-only`, batas ukuran field, validasi tipe data, dan *default deny*.

---

## [1.3.0] — Kesiapan Runtime Google Cloud Run & Deploy Produksi Pertama

### Diubah & Ditambahkan
- Memperbarui script `start` di `package.json` menjadi `next start -H 0.0.0.0 -p ${PORT:-8080}` agar patuh terhadap variabel `$PORT` Cloud Run.
- Mengganti `next.config.ts` menjadi `next.config.mjs` (ESM murni) agar server produksi berjalan ringan tanpa `typescript` setelah `npm prune --omit=dev`.
- Menyesuaikan `src/lib/db.ts` agar otomatis menggunakan direktori tulis `/tmp/radarlead-data` saat berjalan di Cloud Run (`K_SERVICE`), disertai hidrasi awal dari Firestore.
- Menambahkan `.gcloudignore` untuk menjaga ukuran arsip upload `--no-build` tetap ramping (~88 MiB, jauh di bawah batas 250 MiB) serta mengecualikan `.git/`, `data/`, dan `.env*`.
- Berhasil melakukan deploy produksi perdana ke Google Cloud Run (`asia-south1`, Starter Tier).

---

## [1.2.0] — Validasi Mode Live (Serper `/maps` + Gemini Auto-Fallback)

### Diperbaiki & Ditingkatkan
- Mengubah endpoint pencarian Google Maps di `src/lib/radar-engine.ts` dari `/places` ke `/maps` agar nomor telepon dan tautan `bookingLinks` (`wa.me/...`) terekstrak otomatis.
- Memperbaiki `normalizeIndonesianPhone` agar membersihkan query string (`?...` / `#...`) dari tautan `wa.me` sehingga angka URL-encoded seperti `202020` tidak bocor ke nomor telepon.
- Menambahkan rantai *auto-fallback* model Gemini (`model pilihan` → `gemini-2.5-flash-lite` → `gemini-3.5-flash-lite` → `gemini-3.8-flash`) serta `AbortSignal.timeout(20000)` untuk menangani lonjakan trafik `HTTP 503` secara mulus.
- Teruji langsung secara live memindai 30+ klinik nyata di Jakarta Selatan & Bandung beserta sinkronisasi otomatis ke Cloud Firestore `radarlead-db`.

---

## [1.1.0] — Integrasi Cloud Firestore Enterprise & Audit Keamanan

### Ditambahkan
- Penyediaan proyek GCP Starter Tier (`cryptic-chalice-ktpdm`, region `asia-south1`), pendaftaran Firebase Web App (`firebase-applet-config.json`), dan pembuatan database **Cloud Firestore Enterprise** bernama `radarlead-db` (`--free-tier-limited`).
- Pembuatan skema `firebase-blueprint.json` untuk koleksi `leads`, `leadNotes`, `icpProfiles`, dan `radarRuns`.
- Penulisan `src/lib/firestore-sync.ts` dengan dukungan sinkronisasi REST + `firebase-admin` ADC.
- Pembuatan `firestore.rules` dengan pola *owner-scoped*, diaudit oleh `firebase-rules-auditor` (**skor 4/5**, 0 isu kritikal/mayor/moderat), dan dirilis ke `cloud.firestore/radarlead-db`.
- Migrasi autentikasi Gemini API ke header `x-goog-api-key` agar mendukung format kunci terbaru Google AI Studio (`AQ...`).

---

## [1.0.0] — Fondasi Aplikasi & Dashboard RadarLead AI (Versi Gratis Rp0)

### Ditambahkan
- Inisialisasi proyek mandiri Next.js 16.5.3 + TypeScript + Tailwind CSS 4 + SQLite (`better-sqlite3`).
- Desain antarmuka **White UI + Vibrant Orange (`#F97316`)** memadukan tata letak operasional Conceptzilla CRM dan estetika ringan Milkinside:
  - Sidebar kiri sticky 240px konsisten di 5 halaman (`Ringkasan`, `Prospek`, `Antrean Kirim`, `Target & ICP`, `Pengaturan API`).
  - Self-hosted font `@fontsource-variable/inter` dan `@fontsource-variable/plus-jakarta-sans`.
  - Komponen visual SVG murni (`Sparkline`, `ArcGauge`, `TrendAreaChart`, `ScoreTicks`, badge sumber & status).
  - Native `<dialog>` untuk `LeadDetailDrawer` (panel geser kanan dengan 3 tab: Draf Pesan AI, Bukti & Kontak, Catatan) dan `AddLeadModal`.
  - AI Command Bar natural language + Mode Simulasi gratis (10 data contoh pasar Indonesia) sehingga aplikasi langsung dapat diuji tanpa API key.
  - Guardrail anti-ban kirim harian (slider 5–25 kontak/hari), deteksi duplikasi prospek, serta umpan balik *Tidak Cocok (Skip)* untuk melatih filter AI.
- Verifikasi visual dan alur UI end-to-end (perbaikan sticky sidebar, overflow tab horizontal, posisi toast, akurasi bar sisa kuota Serper, dan pencocokan kata kunci `\big\b`).
