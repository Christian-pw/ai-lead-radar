# RadarLead AI — Sistem AI Lead Generation & CRM Prospek Indonesia (Versi Rp0)

**RadarLead AI** adalah aplikasi web mandiri (*standalone*) berbahasa Indonesia untuk menemukan calon klien B2B/UMKM berniat beli tinggi (*high-intent leads*), menyaring kecocokannya terhadap profil jasa Anda (**ICP**), membuat draf pesan personal berbasis *value-first* secara otomatis, dan mengirim outreach secara **anti-ban** (WhatsApp & Email) dengan kendali penuh di tangan Anda (*Human-in-the-Loop*).

---

## URL Produksi Live

- **URL Kustom Gratis:** https://radarlead-ai.cloud.run
- **URL Bawaan Cloud Run:** https://radarlead-ai-rpew3ob3ca-el.a.run.app
- **Region & Infrastruktur:** Google Cloud Run (`asia-south1`, Starter Tier) + Cloud Firestore Enterprise (`radarlead-db`) + Firebase Authentication (Google Sign-In)

---

## Ringkasan Masalah yang Diselesaikan

Banyak agensi, freelancer, maupun *AI Builder* kesulitan mencari klien secara konsisten tanpa terkena blokir akun (*ban*) atau terbebani biaya langganan alat asing ratusan dolar per bulan. **RadarLead AI** menyatukan seluruh alur tersebut dalam satu dashboard minimalis bergaya **White UI (Conceptzilla CRM + Milkinside)** dengan aksen oranye (`#F97316`):

1. **Deteksi Sinyal 6 Kanal Publik:** Google Maps, Threads, X (Twitter), LinkedIn, Instagram, dan E-Commerce (Shopee/Tokopedia) melalui **Serper API** (`/maps` & `/search` — kuota gratis 2.500 pencarian).
2. **Penilaian AI** memakai kutipan Gemini yang dicocokkan dengan judul atau cuplikan Serper. Skor dihitung di server. Draf memakai pilihan layanan dari profil pengguna dan ajakan terbatas.
3. **Kirim Aman Anti-Ban (Human-in-the-Loop):** Tombol 1-klik membuka `wa.me` / `mailto:` dengan pesan siap kirim, pengingat batas harian yang bisa diatur (5–25 kontak/hari), dan pelacakan status pipeline (`BARU` → `SIAP_KIRIM` → `DIKONTAK` → `DIBALAS` → `MEETING` → `CLOSING` / `SKIP`).
4. **Umpan balik** menggunakan maksimal lima contoh terbaru dari setiap status SKIP, DIBALAS, MEETING dan CLOSING milik pengguna sebagai konteks prompt.
5. **Login Google & Persistensi Cloud Penuh:** Dashboard terkunci pribadi menggunakan **Firebase Authentication (Google Sign-In)**, setiap endpoint `/api/*` memverifikasi ID Token lewat `firebase-admin/auth`, dan seluruh data (prospek, catatan, riwayat radar, profil ICP, serta API key) tersimpan permanen per akun di **Cloud Firestore Enterprise (`radarlead-db`)** dengan cache lokal SQLite (`/tmp/radarlead-data` di Cloud Run) sehingga tidak hilang saat *cold start*.
### Penilaian dan batasan

Bobot maksimum meliputi niat beli 30, kecocokan 25, kendala 20, nominal anggaran 10, publikasi 30 hari terakhir 10 dan format kontak 5. Tanpa kecocokan atau niat eksplisit skor dibatasi 49. Ambang riset 50, siap kirim 70 dan prioritas Telegram 85. Angka ini adalah skor aturan, bukan peluang transaksi. Verifikasi sumber dan kontak secara manual sebelum mengirim. Tidak ada audit situs atau konfirmasi pemilik nomor.

Tanpa Serper pemindaian berhenti. Tanpa bukti atau jawaban Gemini yang valid, data live disimpan sebagai Belum dinilai (0 di penyimpanan). Ulangi pencarian untuk menilai kembali prospek baru tanpa skor. Simulasi lama disaring dari daftar berdasarkan ID dan pola nama yang dikenal. Skor lama tidak dipakai untuk menentukan prioritas.

Jalankan uji lokal dengan perintah berikut setelah dependensi terpasang.

    node --test radar.test.mjs

6. **Ekspor Google Sheets & CSV + Notifikasi Telegram Otomatis:**
   - **Salin ke Sheets:** 1 klik menyalin format TSV (termasuk link `wa.me` siap klik & draf WA) untuk langsung di-paste (`Ctrl+V`) ke Google Sheets.
   - **Ekspor CSV (UTF-8 BOM):** Siap buka rapi di Microsoft Excel & Google Sheets (baik dari sisi klien maupun endpoint `/api/leads/export`).
   - **Telegram Digest Otomatis & Manual:** Mengirim ringkasan 5 prospek panas teratas langsung ke Telegram secara otomatis setelah scan Radar Live selesai, atau kapan saja lewat tombol 1-klik **Telegram**.

---

## Arsitektur Sistem & Tech Stack

| Lapisan | Teknologi | Peran |
| :--- | :--- | :--- |
| **Frontend & UI** | Next.js 16.5.3 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS 4 | Dashboard responsif, tabel semantik, native `<dialog>` slide-over drawer & modal, SVG visual widgets (`Sparkline`, `ArcGauge`, `TrendAreaChart`, `ScoreTicks`), self-hosted font (`@fontsource-variable/inter`, `@fontsource-variable/plus-jakarta-sans`), ikon `lucide-react` |
| **Autentikasi** | Firebase Auth (`firebase/auth` + `firebase-admin/auth`) | Google Sign-In via `signInWithPopup` (dengan guard `127.0.0.1` → `localhost` & fallback tab browser), verifikasi `Authorization: Bearer <idToken>` di seluruh API route |
| **Database Cloud** | Cloud Firestore Enterprise (`radarlead-db`, region `asia-south1`) | Persistensi permanen terisolasi per `ownerId` untuk `leads`, `leadNotes`, `icpProfiles`, `radarRuns`, dan `userSettings`, dilindungi `firestore.rules` |
| **Cache Lokal** | SQLite (`better-sqlite3`, mode WAL) | Cache baca/tulis cepat; otomatis memakai `./data/lead-radar.db` di lokal dan `/tmp/radarlead-data/lead-radar.db` di Cloud Run dengan hidrasi awal otomatis dari Firestore |
| **Mesin Pencari Sinyal** | Serper API (`/maps` & `/search`) | Menarik data bisnis lokal, nomor telepon/WhatsApp (`bookingLinks` + normalisasi `62...` bersih tanpa query string), website, dan sinyal medsos/e-commerce |
| **Otak AI** | Google Gemini API | Ekstraksi bukti dan pilihan layanan untuk draf |
| **Notifikasi** | Telegram Bot API (`parse_mode: HTML`) | Pengiriman otomatis/manual ringkasan 5 prospek prioritas dengan tombol aksi langsung |
| **Hosting** | Google Cloud Run (`asia-south1`, runtime `nodejs22`, `--no-build`) | Serverless gratis pada Starter Tier dengan domain kustom `radarlead-ai.cloud.run` |

---

## Daftar Fitur Lengkap per Halaman

1. **Halaman Login Google (Auth Gate)**
   - Melindungi seluruh prospek dan kunci API pribadi per akun Google.
   - Mendukung fallback tautan *"Buka di Browser untuk Login"* jika dibuka di webview/iframe terbatas.
2. **Prospek (Halaman Utama)**
   - **AI Command Bar:** Masukkan target prospek dalam bahasa alami + pilih sumber (`Semua`, `Google Maps`, `Threads`, `X`, `LinkedIn`, `Instagram`, `E-Commerce`).
   - **4-Column KPI Strip:** Prospek Baru (24 Jam), Lolos Saringan AI ≥ 70%, Siap Kirim Hari Ini, dan Tingkat Balasan (*Reply Rate*).
   - **Filter & Tab Cepat:** `Semua`, `Panas ≥85%`, `Favorit`, `Baru`, `Siap Kirim`, `Dibalas`, `Skip`, plus pencarian teks & filter sumber.
   - **Toolbar Aksi Cepat:** `Salin ke Sheets`, `CSV`, `Telegram`, dan `Tambah Prospek` manual.
   - **Floating Bulk-Action Bar:** Ubah status massal (`Siap Kirim`, `Dikontak`, `Skip`) atau hapus massal beberapa prospek sekaligus.
   - **Slide-Over Detail Drawer (`<dialog>`):** Edit & simpan 3 jenis draf pesan, buat ulang draf AI sesuai gaya bahasa, kirim 1-klik WA/Email, lihat bukti sinyal & kontak asli, catat log follow-up, serta tandai *Tidak Cocok* untuk melatih AI.
3. **Ringkasan (Overview)**
   - Grafik tren penemuan prospek 7 hari (`TrendAreaChart`), meteran kualitas kecocokan ICP (`ArcGauge`), meteran batas aman kirim harian anti-ban, rincian performa per sumber sinyal, dan riwayat pemindaian Radar AI.
4. **Antrean Kirim (Outreach Queue)**
   - Tampilan fokus kartu prospek berstatus `SIAP_KIRIM` & `BARU` untuk eksekusi kirim WhatsApp manual satu per satu dengan indikator kuota harian anti-ban.
5. **Target & ICP**
   - Formulir konfigurasi identitas bisnis/agensi, URL portofolio, jasa utama, gaya bahasa default, target niche, kota fokus, kata kunci sinyal positif, dan kata kunci yang harus dihindari AI (tersimpan ke `icpProfiles/{uid}`).
6. **Pengaturan API**
   - Input aman (tersamar di UI) untuk `Gemini API Key`, pilihan model Gemini, `Serper API Key`, `Telegram Bot Token`, `Telegram Chat ID`, toggle **Notifikasi Telegram Otomatis**, slider batas aman kirim harian (5–25/hari), status koneksi live (Firestore, Gemini, Serper, Telegram), dan monitor sisa kuota gratis Serper.

---

## Struktur Proyek

```text
ai-lead-radar/
├── .firebaserc                              # Pemetaan project GCP/Firebase (cryptic-chalice-ktpdm)
├── .gcloudignore                            # Aturan paket upload Cloud Run --no-build (mengecualikan .git, data/, .env*)
├── .env.example                             # Contoh variabel environment opsional
├── CHANGELOG.md                             # Riwayat lengkap seluruh fase pembuatan & pembaruan
├── README.md                                # Dokumentasi lengkap aplikasi
├── firebase-applet-config.json              # Konfigurasi Firebase Web SDK & firestoreDatabaseId (radarlead-db)
├── firebase-blueprint.json                  # Skema entitas & koleksi Cloud Firestore
├── firestore.rules                          # Aturan keamanan Cloud Firestore (owner-scoped & teraudit)
├── next.config.mjs                          # Konfigurasi Next.js 16 (serverExternalPackages & Turbopack)
├── package.json                             # Dependensi & script start bound ke 0.0.0.0:$PORT
└── src/
    ├── app/
    │   ├── layout.tsx                       # Root layout, metadata Indonesia, self-hosted Inter & Plus Jakarta Sans
    │   ├── globals.css                      # Token warna White UI + Vibrant Orange, tabel responsif, animasi dialog
    │   ├── page.tsx                         # Entry point halaman utama (auth-gated)
    │   └── api/
    │       ├── icp/route.ts                 # GET/PUT profil ICP per pengguna
    │       ├── leads/route.ts               # GET/POST/PATCH/DELETE prospek + hidrasi Firestore
    │       ├── leads/export/route.ts        # GET unduh CSV UTF-8 BOM terautentikasi
    │       ├── leads/[id]/route.ts          # GET/PATCH/DELETE detail prospek & catatan
    │       ├── leads/[id]/notes/route.ts    # POST tambah catatan follow-up prospek
    │       ├── leads/[id]/regenerate/route.ts # POST tulis ulang draf pesan via Gemini AI
    │       ├── radar/run/route.ts           # POST pencarian Serper dan penilaian Gemini
    │       ├── settings/route.ts            # GET/PUT pengaturan API key, batas aman, & Telegram
    │       └── telegram/test/route.ts       # POST kirim ringkasan 5 prospek panas ke Telegram
    ├── components/
    │   ├── DashboardApp.tsx                 # Shell utama, Login Google, navigasi sidebar, AI bar, tabel, export & Telegram
    │   ├── LeadDetailDrawer.tsx             # Panel samping detail prospek, draf AI, bukti sinyal, catatan & feedback
    │   ├── AddLeadModal.tsx                 # Modal native <dialog> tambah prospek manual
    │   ├── ViewsSecondary.tsx               # Halaman Ringkasan, Antrean Kirim, Target & ICP, dan Pengaturan API
    │   └── VisualWidgets.tsx                # Komponen SVG (Sparkline, ArcGauge, TrendAreaChart, ScoreTicks, badges)
    └── lib/
        ├── auth-server.ts                   # Verifikasi Firebase ID Token (firebase-admin/auth) untuk seluruh API route
        ├── db.ts                            # Lapisan SQLite owner-scoped + hidrasi otomatis dari Firestore
        ├── firebase-client.ts               # Inisialisasi Firebase Web SDK, signInWithPopup, authFetch, error handler
        ├── firestore-sync.ts                # Sinkronisasi dua arah Cloud Firestore Enterprise (radarlead-db)
        ├── radar-engine.ts                  # Integrasi Serper /maps & /search, normalisasi nomor WA, Gemini fallback, Telegram
        └── types.ts                         # Definisi tipe TypeScript bersama
```

---

## Skema Koleksi Cloud Firestore (`radarlead-db`)

Seluruh koleksi menerapkan isolasi kepemilikan ketat (`ownerId == request.auth.uid`) sesuai [firebase-blueprint.json](./firebase-blueprint.json) dan [firestore.rules](./firestore.rules):

- `/leads/{leadId}` — Data prospek, skor AI, bukti sinyal, kontak, status, dan 3 draf outreach.
- `/leadNotes/{noteId}` — Catatan follow-up per prospek.
- `/icpProfiles/{userId}` — Profil jasa & kriteria klien ideal (ICP) milik masing-masing pengguna.
- `/radarRuns/{runId}` — Riwayat eksekusi pemindaian Radar AI (mode live/simulasi, jumlah ditemukan vs lolos skor).
- `/userSettings/{userId}` — Pengaturan pribadi (API key Gemini/Serper/Telegram, model Gemini, batas aman kirim harian, pemakaian kuota Serper, dan toggle notifikasi Telegram otomatis).

---

## Cara Menjalankan di Lokal

1. **Install dependensi:**
   ```bash
   npm install
   ```
2. **Jalankan server pengembangan:**
   ```bash
   npm run dev
   ```
3. **Buka di browser:**
   Akses `http://localhost:3000` (gunakan `localhost`, bukan `127.0.0.1`, agar Firebase Auth Google Sign-In berjalan normal).
4. **Aktifkan Mode Live (Gratis Rp0):**
   - Login dengan akun Google Anda.
   - Masuk ke menu **Pengaturan API**.
   - Masukkan **Gemini API Key** dari [Google AI Studio](https://aistudio.google.com/apikey) dan **Serper API Key** dari [Serper.dev](https://serper.dev/) (opsional: isi **Telegram Bot Token** & **Chat ID**).
   - Klik **Simpan Pengaturan** — seluruh pengaturan langsung tersinkronisasi ke Cloud Firestore `radarlead-db`.

---

## Cara Deploy Ulang ke Google Cloud Run (Starter Tier)

1. Build produksi dan pangkas *devDependencies* sebelum upload:
   ```bash
   npm run build
   npm prune --omit=dev
   ```
2. Deploy dari source lokal (`--no-build`, runtime `nodejs22`, region `asia-south1`):
   ```bash
   CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy radarlead-ai \
     --project=cryptic-chalice-ktpdm \
     --source . --no-build --base-image=nodejs22 --run-upload \
     --region=asia-south1 --allow-unauthenticated \
     --max=1 --no-cpu-boost \
     --labels=managed-by=antigravity --quiet
   ```
3. Rilis pembaruan aturan keamanan Firestore (jika `firestore.rules` berubah):
   ```bash
   gcloud alpha firebase security-rules release "cloud.firestore/radarlead-db" \
     --source=firestore.rules --project=cryptic-chalice-ktpdm --quiet
   ```
4. Untuk pengembangan lokal kembali setelah prune, jalankan `npm install`.

---

## Catatan Keamanan

- Jangan pernah meng-commit file `.env*`, folder `data/`, atau API key ke GitHub.
- Seluruh API key disimpan per akun di `/userSettings/{userId}` (tidak pernah dikirim via environment variable plaintext publik) dan ditampilkan tersamar (`••••`) di antarmuka web.
- Aturan keamanan `firestore.rules` menerapkan *default deny* untuk seluruh jalur tak terdaftar, validasi kepemilikan ketat, dan batas panjang tipe data pada setiap field.
