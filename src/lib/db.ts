import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import type {
  AppSettings,
  DashboardStats,
  IcpProfile,
  Lead,
  LeadNote,
  LeadSource,
  LeadStatus,
  RadarRun,
} from "./types";
import {
  deleteLeadFromFirestore,
  fetchUserWorkspaceFromFirestore,
  getFirebaseConfig,
  syncIcpToFirestore,
  syncLeadToFirestore,
  syncNoteToFirestore,
  syncRadarRunToFirestore,
  syncSettingsToFirestore,
} from "./firestore-sync";

export const DEFAULT_OWNER_ID = "workspace-owner";

function resolveDataDir(): string {
  const preferred =
    process.env.RADARLEAD_DATA_DIR ||
    (process.env.K_SERVICE ? "/tmp/radarlead-data" : path.join(process.cwd(), "data"));
  try {
    if (!fs.existsSync(preferred)) {
      fs.mkdirSync(preferred, { recursive: true });
    }
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    const fallback = "/tmp/radarlead-data";
    if (!fs.existsSync(fallback)) {
      fs.mkdirSync(fallback, { recursive: true });
    }
    return fallback;
  }
}

let dbInstance: Database.Database | null = null;

function todayDateStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function ensureColumn(db: Database.Database, table: string, column: string, def: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
  }
}

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;

  const dataDir = resolveDataDir();
  const dbPath = path.join(dataDir, "lead-radar.db");

  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  db.exec(`
    CREATE TABLE IF NOT EXISTS leads (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL DEFAULT 'workspace-owner',
      name TEXT NOT NULL,
      company TEXT NOT NULL,
      role TEXT DEFAULT '',
      source TEXT NOT NULL,
      city TEXT DEFAULT '',
      signal_title TEXT NOT NULL,
      signal_excerpt TEXT DEFAULT '',
      signal_url TEXT DEFAULT '',
      website_url TEXT DEFAULT '',
      detected_problem TEXT NOT NULL,
      whatsapp TEXT DEFAULT '',
      email TEXT DEFAULT '',
      social_handle TEXT DEFAULT '',
      fit_score INTEGER NOT NULL DEFAULT 80,
      fit_reason TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'BARU',
      draft_wa TEXT DEFAULT '',
      draft_email TEXT DEFAULT '',
      draft_reply TEXT DEFAULT '',
      is_favorite INTEGER NOT NULL DEFAULT 0,
      not_fit_reason TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      contacted_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lead_notes (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL DEFAULT 'workspace-owner',
      lead_id TEXT NOT NULL,
      content TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT 'Anda',
      created_at TEXT NOT NULL,
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_icp_profiles (
      owner_id TEXT PRIMARY KEY,
      business_name TEXT NOT NULL,
      website_url TEXT DEFAULT '',
      service_offer TEXT NOT NULL,
      target_niche TEXT NOT NULL,
      target_locations TEXT NOT NULL,
      target_keywords TEXT NOT NULL,
      avoid_keywords TEXT NOT NULL,
      tone TEXT NOT NULL DEFAULT 'santai',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_app_settings (
      owner_id TEXT PRIMARY KEY,
      gemini_api_key TEXT DEFAULT '',
      serper_api_key TEXT DEFAULT '',
      apify_token TEXT DEFAULT '',
      telegram_bot_token TEXT DEFAULT '',
      telegram_chat_id TEXT DEFAULT '',
      gemini_model TEXT NOT NULL DEFAULT 'gemini-2.5-flash-lite',
      daily_safe_limit INTEGER NOT NULL DEFAULT 15,
      serper_used INTEGER NOT NULL DEFAULT 0,
      serper_limit INTEGER NOT NULL DEFAULT 2500,
      sent_today INTEGER NOT NULL DEFAULT 0,
      sent_today_date TEXT NOT NULL,
      auto_telegram_digest INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS radar_runs (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL DEFAULT 'workspace-owner',
      prompt TEXT NOT NULL,
      source TEXT NOT NULL,
      total_found INTEGER NOT NULL DEFAULT 0,
      total_qualified INTEGER NOT NULL DEFAULT 0,
      mode TEXT NOT NULL DEFAULT 'simulasi',
      created_at TEXT NOT NULL
    );
  `);

  ensureColumn(db, "leads", "owner_id", "TEXT NOT NULL DEFAULT 'workspace-owner'");
  ensureColumn(db, "lead_notes", "owner_id", "TEXT NOT NULL DEFAULT 'workspace-owner'");
  ensureColumn(db, "radar_runs", "owner_id", "TEXT NOT NULL DEFAULT 'workspace-owner'");
  ensureColumn(db, "user_app_settings", "auto_telegram_digest", "INTEGER NOT NULL DEFAULT 1");

  dbInstance = db;
  return db;
}

function ensureOwnerBaseRows(db: Database.Database, ownerId: string) {
  const now = new Date().toISOString();
  const today = todayDateStr();

  const existingIcp = db
    .prepare("SELECT owner_id FROM user_icp_profiles WHERE owner_id = ?")
    .get(ownerId);
  if (!existingIcp) {
    db.prepare(`
      INSERT INTO user_icp_profiles (
        owner_id, business_name, website_url, service_offer, target_niche,
        target_locations, target_keywords, avoid_keywords, tone, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ownerId,
      "Studio AI & Otomasi Bisnis",
      "https://portfolio-christian.vercel.app",
      "Jasa Pembuatan AI Customer Service 24/7 (WhatsApp/IG), Website Konversi Tinggi, & Sistem Otomasi CRM/Klaim",
      "Klinik Kecantikan & Gigi, Brand Skincare/Fashion UMKM, Kontraktor Interior, Properti, & Agensi B2B",
      "Jakarta, Tangerang, Bandung, Surabaya, Bali",
      "cari jasa website, butuh admin CS, rekomendasi chatbot WA, admin lambat balas, butuh CRM omnichannel",
      "lowongan magang, mahasiswa tugas akhir, gratis selamanya, jual beli akun, kompetitor agensi",
      "santai",
      now
    );
  }

  const existingSettings = db
    .prepare("SELECT owner_id FROM user_app_settings WHERE owner_id = ?")
    .get(ownerId);
  if (!existingSettings) {
    db.prepare(`
      INSERT INTO user_app_settings (
        owner_id, gemini_api_key, serper_api_key, apify_token, telegram_bot_token,
        telegram_chat_id, gemini_model, daily_safe_limit, serper_used,
        serper_limit, sent_today, sent_today_date, auto_telegram_digest
      ) VALUES (?, '', '', '', '', '', 'gemini-2.5-flash-lite', 15, 0, 2500, 0, ?, 1)
    `).run(ownerId, today);
  }
}

function seedDemoLeadsForOwner(db: Database.Database, ownerId: string) {
  const leadCount = db
    .prepare("SELECT COUNT(*) as c FROM leads WHERE owner_id = ?")
    .get(ownerId) as { c: number };
  if (leadCount.c > 0) return;
  const suffix = ownerId === DEFAULT_OWNER_ID ? "" : `-${ownerId.slice(0, 6)}`;
  {
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3600 * 1000).toISOString();

    const seedLeads: Omit<Lead, "is_favorite">[] = [
      {
        id: "lead-001",
        name: "dr. Nadia Kusuma",
        company: "Lumiere Aesthetic Clinic",
        role: "Founder & Medical Director",
        source: "Google Maps",
        city: "Jakarta Selatan",
        signal_title: "Rating 4.6 (418 ulasan) — 5 ulasan terbaru keluhkan admin WA slow response",
        signal_excerpt: "Pelayanan dokter bagus banget, cuma agak susah booking via WA kalau malam hari baru dibalas besok siang.",
        signal_url: "https://maps.google.com/?q=Lumiere+Aesthetic+Clinic+Jakarta+Selatan",
        website_url: "",
        detected_problem: "Belum punya website booking resmi & admin WA lambat balas di luar jam kerja",
        whatsapp: "6281288901122",
        email: "partnership@lumiereclinic.id",
        social_handle: "@lumiereclinic.jkt",
        fit_score: 96,
        fit_reason: "Klinik high-ticket di Jakarta Selatan dengan volume chat tinggi, belum memiliki website booking, dan keluhan respon WA terlihat langsung di ulasan publik.",
        status: "SIAP_KIRIM",
        draft_wa: "Halo Dok Nadia / Tim Lumiere Aesthetic Clinic, saya sempat lihat ulasan klinik di Google Maps yang rating-nya bagus banget (4.6 dari 400+ pasien). Cuma terlihat beberapa pasien mengeluh chat WA malam hari baru dibalas besok siang. Saya sempat buatkan demo singkat 1 menit AI CS WhatsApp yang bisa bantu jawab pricelist & catat booking pasien otomatis 24 jam. Boleh saya kirim link demonya buat gambaran? Gratis kok Dok.",
        draft_email: "Subjek: Ide bantu respon booking WA 24 jam di Lumiere Aesthetic Clinic\n\nHalo Tim Lumiere,\n\nSaya memperhatikan ulasan pasien Lumiere di Google Maps sangat positif, namun beberapa pasien baru mengeluhkan respon chat booking di luar jam operasional.\n\nSaya membantu klinik memasang AI Customer Service WhatsApp yang menjawab pertanyaan treatment, pricelist, hingga penjadwalan otomatis 24/7.\n\nJika berkenan, saya bisa kirimkan demo interaktif berdurasi 1 menit khusus untuk alur booking Lumiere (gratis, tanpa komitmen).\n\nSalam hangat,\nChristian",
        draft_reply: "Halo tim Lumiere! Keren banget ratingnya 4.6. Kalau butuh bantuan sistem AI CS WA biar booking malam hari otomatis terlayani, boleh banget kita diskusi santai.",
        not_fit_reason: "",
        created_at: hoursAgo(2),
        contacted_at: null,
        updated_at: hoursAgo(2),
      },
      {
        id: "lead-002",
        name: "Raka Pratama",
        company: "Vela Living Interior",
        role: "Co-Founder",
        source: "Threads",
        city: "Tangerang",
        signal_title: "Posting di Threads mencari jasa pembuatan website portofolio & kalkulator estimasi",
        signal_excerpt: "Ada rekomendasi developer yang bisa bikin website interior yang clean + ada form estimasi budget otomatis masuk WA? Lagi butuh buat Q1 nih.",
        signal_url: "https://www.threads.net/@rakapratama.interior",
        website_url: "https://instagram.com/velaliving.id",
        detected_problem: "Sedang aktif mencari jasa web portofolio + integrasi estimasi ke WhatsApp",
        whatsapp: "628119234567",
        email: "raka@velaliving.id",
        social_handle: "@rakapratama.interior",
        fit_score: 94,
        fit_reason: "Sinyal niat beli langsung (explicit intent) di Threads 3 jam lalu dari pemilik bisnis desain interior high-ticket.",
        status: "SIAP_KIRIM",
        draft_wa: "Halo Mas Raka, saya lihat postingan Mas di Threads soal cari jasa website interior + kalkulator estimasi budget yang langsung masuk WA. Kebetulan saya sering bangun web bisnis + automasi WA seperti itu. Kalau boleh, saya buatkan preview mockup halaman depan Vela Living dalam 24 jam biar Mas bisa lihat cocok atau tidaknya?",
        draft_email: "Subjek: Rekomendasi Website Portofolio + Kalkulator Estimasi Vela Living\n\nHalo Mas Raka,\n\nSaya melihat postingan Mas di Threads terkait kebutuhan website portofolio dengan kalkulator estimasi otomatis ke WhatsApp.\n\nSaya siap bantu buatkan konsep cepat sekaligus contoh demo sistem yang pernah saya kerjakan.\n\nSalam,\nChristian",
        draft_reply: "Halo Mas Raka! Kebetulan saya spesialis bikin website bisnis + integrasi kalkulator estimasi otomatis ke WA. Boleh saya kirim contoh portofolio & estimasi waktunya via DM/WA?",
        not_fit_reason: "",
        created_at: hoursAgo(3),
        contacted_at: null,
        updated_at: hoursAgo(3),
      },
      {
        id: "lead-003",
        name: "Sinta Maharani",
        company: "AuraGlow Official Store",
        role: "Owner Brand Skincare",
        source: "E-Commerce",
        city: "Bandung",
        signal_title: "12.400+ terjual di Shopee — ulasan bintang 2 soroti chat komplain & klaim retur lambat",
        signal_excerpt: "Produknya cocok, tapi pas paket bocor proses klaim garansinya ribet dan admin balasnya lama banget sampai 2 hari.",
        signal_url: "https://shopee.co.id/search?keyword=AuraGlow",
        website_url: "https://auraglow.id",
        detected_problem: "Volume order tinggi di marketplace, tapi proses CS & klaim retur masih manual/lambat",
        whatsapp: "6285720193344",
        email: "halo@auraglow.id",
        social_handle: "@auraglow.official",
        fit_score: 92,
        fit_reason: "Brand skincare dengan omzet terbukti tinggi dan punya masalah spesifik pada layanan CS & sistem klaim garansi—sangat cocok dengan AI CS + Auto Claim.",
        status: "BARU",
        draft_wa: "Halo Kak Sinta / Tim AuraGlow, salam kenal! Saya lihat penjualan AuraGlow di Shopee luar biasa ramai. Waktu cek ulasan, produknya disukai banget tapi ada beberapa pembeli komplain proses klaim paket rusak agak lama dibalas admin. Saya kebetulan sudah membangun sistem AI CS + Auto-Claim khusus brand online yang bisa verifikasi foto/resi klaim otomatis dalam 30 detik. Boleh saya kirim video demo 1 menitnya Kak?",
        draft_email: "Subjek: Solusi Otomasi CS & Klaim Retur untuk AuraGlow\n\nHalo Tim AuraGlow,\n\nSelamat atas pertumbuhan penjualan AuraGlow. Saya melihat ada celah optimasi pada penanganan chat komplain & klaim retur agar rating toko tetap terjaga di 4.9+.\n\nSaya memiliki sistem AI CS + Auto-Claim yang dapat mempercepat proses verifikasi klaim otomatis. Boleh saya kirimkan demo singkatnya?\n\nTerima kasih,\nChristian",
        draft_reply: "Halo Kak Sinta, keren banget pertumbuhan AuraGlow! Kalau tim butuh otomasi penanganan klaim/retur biar admin nggak kewalahan, saya punya demo sistem Auto-Claim yang siap dicoba.",
        not_fit_reason: "",
        created_at: hoursAgo(5),
        contacted_at: null,
        updated_at: hoursAgo(5),
      },
      {
        id: "lead-004",
        name: "Budi Santoso",
        company: "Karya Mandiri Properti",
        role: "Head of Sales",
        source: "LinkedIn",
        city: "Surabaya",
        signal_title: "Komentar di postingan LinkedIn soal leads iklan Meta banyak yang tidak ter-follow up",
        signal_excerpt: "Setuju banget, tim sales kami kewalahan follow up ratusan chat masuk dari iklan properti tiap minggu, banyak yang keburu dingin.",
        signal_url: "https://www.linkedin.com/feed/",
        website_url: "https://karyamandiriproperti.co.id",
        detected_problem: "Leads iklan Meta tinggi tapi bocor karena telat follow-up & belum pakai CRM AI",
        whatsapp: "6281330554499",
        email: "budi.santoso@karyamandiriproperti.co.id",
        social_handle: "linkedin.com/in/budisantoso-prop",
        fit_score: 90,
        fit_reason: "Pengambil keputusan sales properti (nilai transaksi besar) yang secara terbuka mengeluhkan kebocoran leads dari iklan.",
        status: "DIBALAS",
        draft_wa: "Halo Pak Budi, saya baca komentar Bapak di LinkedIn soal leads iklan properti yang sering keburu dingin karena tim sales kewalahan balas cepat. Saya bantu pasang AI Sales Assistant + CRM Omnichannel yang merespons prospek dalam 5 detik, mengkualifikasi budget/lokasi, lalu meneruskan yang serius ke sales Bapak. Kapan Bapak ada waktu 10 menit buat lihat demonya?",
        draft_email: "Subjek: Menekan Leads Bocor dari Iklan Properti Karya Mandiri\n\nHalo Pak Budi,\n\nMembaca komentar Bapak di LinkedIn terkait tantangan follow-up cepat untuk leads iklan properti, saya ingin berbagi demo singkat AI Sales Qualifier + Omnichannel CRM yang dirancang khusus untuk tim sales properti.\n\nSalam,\nChristian",
        draft_reply: "Setuju Pak Budi! Biasanya 60% leads iklan dingin kalau lewat 15 menit nggak dibalas. Kami biasa bantu tim properti pasang AI qualifier di WA supaya sales tinggal fokus closing yang serius.",
        not_fit_reason: "",
        created_at: hoursAgo(14),
        contacted_at: hoursAgo(10),
        updated_at: hoursAgo(4),
      },
      {
        id: "lead-005",
        name: "Dimas Wijaya",
        company: "ScaleUp Digital Agency",
        role: "Managing Partner",
        source: "X",
        city: "Jakarta Pusat",
        signal_title: "Tweet mencari partner teknis untuk bangun dashboard CRM & AI CS untuk klien agensi",
        signal_excerpt: "Lagi cari tech partner/builder yang udah punya pengalaman bikin Omnichannel AI CRM buat klien UMKM & klinik kami. Drop portofolio dong!",
        signal_url: "https://x.com/dimaswijaya_mkt",
        website_url: "https://scaleupagency.id",
        detected_problem: "Agensi digital butuh partner teknis white-label untuk AI CS & CRM klien mereka",
        whatsapp: "628180998877",
        email: "dimas@scaleupagency.id",
        social_handle: "@dimaswijaya_mkt",
        fit_score: 95,
        fit_reason: "Peluang kolaborasi B2B berulang (1 agensi = banyak klien) dan kebutuhan 100% cocok dengan portofolio AI CS & CRM.",
        status: "MEETING",
        draft_wa: "Halo Mas Dimas, saya lihat tweet Mas soal cari tech partner yang sudah berpengalaman bikin Omnichannel AI CRM & AI CS. Kebetulan saya sudah punya sistem jadi yang siap didemokan langsung. Boleh saya kirim link live demo + jadwal ngobrol santai 15 menit minggu ini?",
        draft_email: "Subjek: Partner Teknis Omnichannel AI CRM — Portofolio & Demo\n\nHalo Mas Dimas,\n\nMenanggapi tweet Mas di X, saya seorang AI & Web builder yang sudah membangun sistem Omnichannel AI CRM dan AI CS.\n\nTerlampir tautan portofolio saya, siap untuk sesi demo singkat kapan pun Mas berkenan.\n\nSalam,\nChristian",
        draft_reply: "Halo Mas Dimas! Saya sudah bangun Omnichannel AI CRM + AI Customer Service yang siap pakai untuk UMKM & klinik. Boleh saya DM link demo & portofolionya?",
        not_fit_reason: "",
        created_at: hoursAgo(26),
        contacted_at: hoursAgo(20),
        updated_at: hoursAgo(6),
      },
      {
        id: "lead-006",
        name: "drg. Clara Tan",
        company: "SmileCraft Dental Studio",
        role: "Pemilik Klinik",
        source: "Instagram",
        city: "Jakarta Barat",
        signal_title: "Akun IG 24K followers aktif jalankan Meta Ads — link bio masih Linktree standar",
        signal_excerpt: "Iklan promo veneer & aligner ramai komentar 'cek harga dok' tapi banyak komentar belum terbalas lebih dari 12 jam.",
        signal_url: "https://instagram.com/smilecraft.dental",
        website_url: "",
        detected_problem: "Sudah bakar budget iklan IG tapi tidak punya landing page khusus & auto-reply komentar",
        whatsapp: "6281299443311",
        email: "hello@smilecraftdental.id",
        social_handle: "@smilecraft.dental",
        fit_score: 88,
        fit_reason: "Sudah punya budget marketing (iklan aktif) dan margin layanan tinggi, namun konversi iklan bocor di komentar dan link bio.",
        status: "DIKONTAK",
        draft_wa: "Halo Dok Clara / Tim SmileCraft Dental, saya lihat iklan promo aligner-nya ramai banget yang komen tanya harga. Cuma sayang banget beberapa komentar belum sempat terbalas cepat. Kalau dipasang auto-DM resmi IG + landing page booking khusus promo, konversi iklannya bisa naik signifikan tanpa tambah budget iklan. Boleh saya kirimkan gambaran singkatnya Dok?",
        draft_email: "Subjek: Optimasi Konversi Iklan IG SmileCraft Dental\n\nHalo Tim SmileCraft Dental,\n\nSaya melihat engagement iklan aligner Anda sangat tinggi di Instagram. Saya ingin menawarkan solusi landing page khusus promo + integrasi AI CS agar setiap komentar tanya harga langsung tertangani otomatis.\n\nSalam,\nChristian",
        draft_reply: "Keren banget hasil veneer-nya Dok! Kalau tim butuh bantuan otomasi balas komentar 'cek harga' biar nggak ada calon pasien terlewat, kabari ya.",
        not_fit_reason: "",
        created_at: hoursAgo(30),
        contacted_at: hoursAgo(18),
        updated_at: hoursAgo(18),
      },
      {
        id: "lead-007",
        name: "Hendra Gunawan",
        company: "Sentosa Logistik Cargo",
        role: "Operations Director",
        source: "Google Maps",
        city: "Surabaya",
        signal_title: "Website lama belum mobile-friendly & pelanggan sering tanya cek resi via WA manual",
        signal_excerpt: "Ekspedisi amanah dan cepat, tapi kalau mau cek posisi barang harus chat admin berkali-kali.",
        signal_url: "https://maps.google.com/?q=Sentosa+Logistik+Surabaya",
        website_url: "http://sentosacargo-example.co.id",
        detected_problem: "Website usang (non-HTTPS/tidak responsif) & beban admin tinggi untuk pertanyaan cek resi/tarif",
        whatsapp: "628113450098",
        email: "ops@sentosacargo.co.id",
        social_handle: "",
        fit_score: 85,
        fit_reason: "Bisnis B2B logistik mapan dengan volume pertanyaan berulang (cek tarif & resi) yang ideal diotomatisasi pakai AI CS + pembaruan website.",
        status: "SIAP_KIRIM",
        draft_wa: "Halo Pak Hendra / Tim Sentosa Logistik, saya sempat cek profil Sentosa Cargo di Google Maps—ulasan pengirimannya sangat bagus. Cuma saya lihat websitenya agak sulit dibuka di HP dan banyak pelanggan menanyakan status resi lewat chat admin. Saya bisa bantu perbarui websitenya sekaligus pasang bot AI WA untuk cek tarif & resi otomatis. Boleh saya kirimkan contoh simulasinya Pak?",
        draft_email: "Subjek: Otomasi Cek Tarif & Resi WhatsApp untuk Sentosa Logistik\n\nHalo Pak Hendra,\n\nSaya melihat peluang efisiensi besar di tim operasional Sentosa Cargo melalui pembaruan website mobile-friendly dan AI WhatsApp untuk cek tarif/resi otomatis.\n\nSalam,\nChristian",
        draft_reply: "",
        not_fit_reason: "",
        created_at: hoursAgo(42),
        contacted_at: null,
        updated_at: hoursAgo(42),
      },
      {
        id: "lead-008",
        name: "Maya Putri",
        company: "Kopi Senja Roastery",
        role: "Owner",
        source: "Google Maps",
        city: "Bandung",
        signal_title: "Roastery B2B supply biji kopi ke kafe — belum ada katalog online & form pemesanan grosir",
        signal_excerpt: "Biji kopinya konsisten buat kedai kami, cuma kalau mau reorder stok harus tunggu pricelist PDF dikirim manual.",
        signal_url: "https://maps.google.com/?q=Kopi+Senja+Roastery+Bandung",
        website_url: "",
        detected_problem: "Supplier B2B aktif tanpa katalog website & pemesanan ulang masih manual lewat PDF",
        whatsapp: "6282120887766",
        email: "b2b@kopisenjaroastery.id",
        social_handle: "@kopisenjaroastery",
        fit_score: 81,
        fit_reason: "Punya segmen B2B berulang (supply kafe) yang bisa sangat terbantu oleh web katalog grosir + AI CS reorder.",
        status: "BARU",
        draft_wa: "Halo Mba Maya / Tim Kopi Senja Roastery, saya lihat Kopi Senja banyak supply ke kafe-kafe di Bandung. Kalau belum ada katalog web khusus klien B2B supaya pemilik kafe bisa langsung cek stok, harga grosir, & reorder otomatis via WA, saya bisa bantu buatkan contoh tampilannya gratis dulu buat gambaran. Minat lihat Mba?",
        draft_email: "Subjek: Katalog Grosir Online untuk Klien Kafe Kopi Senja\n\nHalo Mba Maya,\n\nSaya ingin menawarkan ide sederhana untuk mempermudah klien kafe melakukan pemesanan ulang biji kopi melalui web katalog & notifikasi WA otomatis.\n\nSalam,\nChristian",
        draft_reply: "",
        not_fit_reason: "",
        created_at: hoursAgo(50),
        contacted_at: null,
        updated_at: hoursAgo(50),
      },
      {
        id: "lead-009",
        name: "Fajar Nugroho",
        company: "Bintang Motor Workshop",
        role: "Manajer Bengkel",
        source: "Threads",
        city: "Jakarta Timur",
        signal_title: "Tanya di Threads soal cara kirim pengingat servis rutin otomatis ke WhatsApp pelanggan",
        signal_excerpt: "Teman-teman yang punya bengkel mobil, kalian pakai aplikasi apa ya buat reminder servis berkala otomatis ke WA pelanggan biar pada balik lagi?",
        signal_url: "https://www.threads.net/@fajarnugroho.auto",
        website_url: "",
        detected_problem: "Mencari sistem CRM sederhana + pengingat servis otomatis ke WhatsApp",
        whatsapp: "6281588772211",
        email: "fajar@bintangmotor.id",
        social_handle: "@fajarnugroho.auto",
        fit_score: 87,
        fit_reason: "Menanyakan langsung solusi CRM & automasi WA di Threads; tingkat urgensi tinggi.",
        status: "DIKONTAK",
        draft_wa: "Halo Pak Fajar, saya lihat pertanyaan Bapak di Threads soal reminder servis rutin otomatis ke WA pelanggan bengkel. Saya sudah biasa bangun alur CRM + WhatsApp reminder seperti itu yang gampang dipakai admin bengkel. Boleh saya tunjukkan demo singkat alurnya Pak?",
        draft_email: "Subjek: Sistem Reminder Servis Otomatis WhatsApp untuk Bengkel\n\nHalo Pak Fajar,\n\nMenjawab pertanyaan Bapak di Threads, berikut gambaran singkat sistem CRM reminder servis otomatis berbasis WhatsApp yang mudah dijalankan tim bengkel.\n\nSalam,\nChristian",
        draft_reply: "Halo Pak Fajar! Paling simpel bisa pakai CRM ringan yang otomatis kirim pengingat H-7 jadwal ganti oli/servis ke WA pelanggan + langsung kasih tombol booking slot. Kalau mau lihat contoh alurnya boleh saya share ya Pak.",
        not_fit_reason: "",
        created_at: hoursAgo(62),
        contacted_at: hoursAgo(40),
        updated_at: hoursAgo(36),
      },
      {
        id: "lead-010",
        name: "Andi Reseller Gadget",
        company: "Toko Aksesoris Murah",
        role: "Dropshipper",
        source: "E-Commerce",
        city: "Bekasi",
        signal_title: "Akun dropshipper skala kecil dengan margin produk di bawah Rp25.000",
        signal_excerpt: "Jual casing HP grosir satuan harga Rp15.000.",
        signal_url: "https://tokopedia.com",
        website_url: "",
        detected_problem: "Margin terlalu tipis untuk berlangganan sistem otomasi kustom",
        whatsapp: "",
        email: "",
        social_handle: "@aksesoris.murah.bks",
        fit_score: 48,
        fit_reason: "Skor rendah karena margin produk sangat kecil dan kemungkinan besar tidak masuk anggaran jasa pembuatan sistem kustom.",
        status: "SKIP",
        draft_wa: "",
        draft_email: "",
        draft_reply: "",
        not_fit_reason: "Margin bisnis terlalu kecil (bukan target high-ticket)",
        created_at: hoursAgo(70),
        contacted_at: null,
        updated_at: hoursAgo(68),
      },
    ];

    const insertLead = db.prepare(`
      INSERT OR IGNORE INTO leads (
        id, owner_id, name, company, role, source, city, signal_title, signal_excerpt,
        signal_url, website_url, detected_problem, whatsapp, email, social_handle,
        fit_score, fit_reason, status, draft_wa, draft_email, draft_reply,
        is_favorite, not_fit_reason, created_at, contacted_at, updated_at
      ) VALUES (
        @id, @owner_id, @name, @company, @role, @source, @city, @signal_title, @signal_excerpt,
        @signal_url, @website_url, @detected_problem, @whatsapp, @email, @social_handle,
        @fit_score, @fit_reason, @status, @draft_wa, @draft_email, @draft_reply,
        @is_favorite, @not_fit_reason, @created_at, @contacted_at, @updated_at
      )
    `);

    const insertMany = db.transaction(() => {
      for (const l of seedLeads) {
        insertLead.run({
          ...l,
          id: `${l.id}${suffix}`,
          owner_id: ownerId,
          is_favorite: l.fit_score >= 94 ? 1 : 0,
        });
      }
    });
    insertMany();

    // Seed initial notes
    db.prepare(`
      INSERT OR IGNORE INTO lead_notes (id, owner_id, lead_id, content, author, created_at)
      VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)
    `).run(
      `note-001${suffix}`,
      ownerId,
      `lead-004${suffix}`,
      "Pak Budi membalas WA dan minta dikirimkan estimasi biaya + demo alur CRM untuk 6 sales properti.",
      "Anda",
      hoursAgo(4),
      `note-002${suffix}`,
      ownerId,
      `lead-005${suffix}`,
      "Jadwal demo Zoom dikonfirmasi hari Kamis jam 14:00 WIB dengan Mas Dimas.",
      "Anda",
      hoursAgo(6)
    );

    // Seed initial radar run log
    db.prepare(`
      INSERT OR IGNORE INTO radar_runs (id, owner_id, prompt, source, total_found, total_qualified, mode, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `run-001${suffix}`,
      ownerId,
      "Klinik kecantikan & dental di Jakarta Selatan dengan ulasan respon WA lambat",
      "Google Maps",
      14,
      6,
      "simulasi",
      hoursAgo(2),
      `run-002${suffix}`,
      ownerId,
      "Pemilik bisnis cari jasa website & AI CS di Threads & X",
      "Threads",
      12,
      4,
      "simulasi",
      hoursAgo(5)
    );
  }
}

function rowToLead(row: Record<string, unknown>): Lead {
  const { owner_id: _ownerId, ...rest } = row;
  void _ownerId;
  return {
    ...(rest as unknown as Lead),
    is_favorite: Boolean(row.is_favorite),
  };
}

const hydratedOwners = new Map<string, Promise<void>>();

export async function hydrateUserFromFirestore(
  ownerId: string,
  ownerEmail = ""
): Promise<void> {
  const db = getDb();
  ensureOwnerBaseRows(db, ownerId);

  const existing = hydratedOwners.get(ownerId);
  if (existing) return existing;

  const task = (async () => {
    let hydratedOk = false;
    let hasExistingRemoteData = false;
    try {
      const remote = await fetchUserWorkspaceFromFirestore(ownerId, ownerEmail);
      hydratedOk = true;
      hasExistingRemoteData = Boolean(
        remote.icp || remote.settings || remote.leads.length > 0 || remote.runs.length > 0
      );

      if (remote.icp) {
        db.prepare(`
          UPDATE user_icp_profiles SET
            business_name = @business_name,
            website_url = @website_url,
            service_offer = @service_offer,
            target_niche = @target_niche,
            target_locations = @target_locations,
            target_keywords = @target_keywords,
            avoid_keywords = @avoid_keywords,
            tone = @tone,
            updated_at = @updated_at
          WHERE owner_id = @owner_id
        `).run({ ...remote.icp, owner_id: ownerId });
      }

      if (remote.settings) {
        db.prepare(`
          UPDATE user_app_settings SET
            gemini_api_key = @gemini_api_key,
            serper_api_key = @serper_api_key,
            apify_token = @apify_token,
            telegram_bot_token = @telegram_bot_token,
            telegram_chat_id = @telegram_chat_id,
            gemini_model = @gemini_model,
            daily_safe_limit = @daily_safe_limit,
            serper_used = @serper_used,
            serper_limit = @serper_limit,
            sent_today = @sent_today,
            sent_today_date = @sent_today_date,
            auto_telegram_digest = @auto_telegram_digest
          WHERE owner_id = @owner_id
        `).run({
          owner_id: ownerId,
          gemini_api_key: remote.settings.gemini_api_key || "",
          serper_api_key: remote.settings.serper_api_key || "",
          apify_token: remote.settings.apify_token || "",
          telegram_bot_token: remote.settings.telegram_bot_token || "",
          telegram_chat_id: remote.settings.telegram_chat_id || "",
          gemini_model: remote.settings.gemini_model || "gemini-2.5-flash-lite",
          daily_safe_limit: Number(remote.settings.daily_safe_limit ?? 15) || 15,
          serper_used: Number(remote.settings.serper_used ?? 0) || 0,
          serper_limit: Number(remote.settings.serper_limit ?? 2500) || 2500,
          sent_today: Number(remote.settings.sent_today ?? 0) || 0,
          sent_today_date: remote.settings.sent_today_date || todayDateStr(),
          auto_telegram_digest: remote.settings.auto_telegram_digest === false ? 0 : 1,
        });
      }

      if (remote.leads.length > 0) {
        const upsert = db.prepare(`
          INSERT OR REPLACE INTO leads (
            id, owner_id, name, company, role, source, city, signal_title, signal_excerpt,
            signal_url, website_url, detected_problem, whatsapp, email, social_handle,
            fit_score, fit_reason, status, draft_wa, draft_email, draft_reply,
            is_favorite, not_fit_reason, created_at, contacted_at, updated_at
          ) VALUES (
            @id, @owner_id, @name, @company, @role, @source, @city, @signal_title, @signal_excerpt,
            @signal_url, @website_url, @detected_problem, @whatsapp, @email, @social_handle,
            @fit_score, @fit_reason, @status, @draft_wa, @draft_email, @draft_reply,
            @is_favorite, @not_fit_reason, @created_at, @contacted_at, @updated_at
          )
        `);
        const tx = db.transaction((items: Lead[]) => {
          for (const l of items) {
            upsert.run({
              ...l,
              owner_id: ownerId,
              is_favorite: l.is_favorite ? 1 : 0,
            });
          }
        });
        tx(remote.leads);
      }

      if (remote.notes.length > 0) {
        const upsertNote = db.prepare(`
          INSERT OR IGNORE INTO lead_notes (id, owner_id, lead_id, content, author, created_at)
          VALUES (@id, @owner_id, @lead_id, @content, @author, @created_at)
        `);
        const txNotes = db.transaction((items: LeadNote[]) => {
          for (const n of items) {
            try {
              upsertNote.run({ ...n, owner_id: ownerId });
            } catch {
              // ignore orphan note if lead deleted
            }
          }
        });
        txNotes(remote.notes);
      }

      if (remote.runs.length > 0) {
        const upsertRun = db.prepare(`
          INSERT OR IGNORE INTO radar_runs (
            id, owner_id, prompt, source, total_found, total_qualified, mode, created_at
          ) VALUES (
            @id, @owner_id, @prompt, @source, @total_found, @total_qualified, @mode, @created_at
          )
        `);
        const txRuns = db.transaction((items: RadarRun[]) => {
          for (const r of items) {
            upsertRun.run({ ...r, owner_id: ownerId });
          }
        });
        txRuns(remote.runs);
      }
    } catch {
      // Allow retry on next request if Firestore was temporarily unreachable
      hydratedOwners.delete(ownerId);
    } finally {
      if (!hydratedOk || !hasExistingRemoteData) {
        seedDemoLeadsForOwner(db, ownerId);
      }
    }
  })();

  hydratedOwners.set(ownerId, task);
  return task;
}

export function listLeads(
  filters?: {
    tab?: string;
    source?: string;
    search?: string;
  },
  ownerId = DEFAULT_OWNER_ID
): Lead[] {
  const db = getDb();
  ensureOwnerBaseRows(db, ownerId);
  const conditions: string[] = ["owner_id = @owner_id"];
  const params: Record<string, unknown> = { owner_id: ownerId };

  if (filters?.source && filters.source !== "ALL") {
    conditions.push("source = @source");
    params.source = filters.source;
  }

  if (filters?.search && filters.search.trim()) {
    conditions.push(
      "(name LIKE @q OR company LIKE @q OR detected_problem LIKE @q OR city LIKE @q OR signal_title LIKE @q)"
    );
    params.q = `%${filters.search.trim()}%`;
  }

  switch (filters?.tab) {
    case "panas":
      conditions.push("fit_score >= 85 AND status != 'SKIP'");
      break;
    case "favorit":
      conditions.push("is_favorite = 1");
      break;
    case "baru":
      conditions.push("status = 'BARU'");
      break;
    case "siap_kirim":
      conditions.push("status = 'SIAP_KIRIM'");
      break;
    case "dibalas":
      conditions.push("status IN ('DIBALAS', 'MEETING', 'CLOSING')");
      break;
    case "skip":
      conditions.push("status = 'SKIP'");
      break;
    default:
      break;
  }

  const where = `WHERE ${conditions.join(" AND ")}`;
  const rows = db
    .prepare(`SELECT * FROM leads ${where} ORDER BY fit_score DESC, created_at DESC`)
    .all(params) as Record<string, unknown>[];

  return rows.map(rowToLead);
}

export function getLeadById(id: string, ownerId = DEFAULT_OWNER_ID): Lead | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM leads WHERE id = ? AND owner_id = ?")
    .get(id, ownerId) as Record<string, unknown> | undefined;
  return row ? rowToLead(row) : null;
}

export function createLead(
  input: Omit<Lead, "id" | "created_at" | "updated_at" | "contacted_at">,
  ownerId = DEFAULT_OWNER_ID
): Lead {
  const db = getDb();
  ensureOwnerBaseRows(db, ownerId);
  const now = new Date().toISOString();
  const id = `lead-${crypto.randomBytes(4).toString("hex")}`;

  // Anti-duplication check by owner + company + source
  const existing = db
    .prepare(
      "SELECT id FROM leads WHERE owner_id = ? AND LOWER(company) = LOWER(?) AND source = ?"
    )
    .get(ownerId, input.company, input.source) as { id: string } | undefined;

  if (existing) {
    const existingLead = getLeadById(existing.id, ownerId);
    if (existingLead) return existingLead;
  }

  db.prepare(`
    INSERT INTO leads (
      id, owner_id, name, company, role, source, city, signal_title, signal_excerpt,
      signal_url, website_url, detected_problem, whatsapp, email, social_handle,
      fit_score, fit_reason, status, draft_wa, draft_email, draft_reply,
      is_favorite, not_fit_reason, created_at, contacted_at, updated_at
    ) VALUES (
      @id, @owner_id, @name, @company, @role, @source, @city, @signal_title, @signal_excerpt,
      @signal_url, @website_url, @detected_problem, @whatsapp, @email, @social_handle,
      @fit_score, @fit_reason, @status, @draft_wa, @draft_email, @draft_reply,
      @is_favorite, @not_fit_reason, @created_at, NULL, @updated_at
    )
  `).run({
    ...input,
    id,
    owner_id: ownerId,
    is_favorite: input.is_favorite ? 1 : 0,
    created_at: now,
    updated_at: now,
  });

  const saved = getLeadById(id, ownerId)!;
  void syncLeadToFirestore(saved, ownerId).catch(() => {});
  return saved;
}

export function updateLead(
  id: string,
  patch: Partial<Omit<Lead, "id" | "created_at">>,
  ownerId = DEFAULT_OWNER_ID
): Lead | null {
  const db = getDb();
  const current = getLeadById(id, ownerId);
  if (!current) return null;

  const now = new Date().toISOString();
  const nextStatus = patch.status ?? current.status;
  let contactedAt = current.contacted_at;

  // Increment safe daily send counter when transitioning to DIKONTAK
  if (patch.status === "DIKONTAK" && current.status !== "DIKONTAK") {
    contactedAt = now;
    incrementSentToday(ownerId);
  }

  const fields: Record<string, unknown> = {
    id,
    owner_id: ownerId,
    name: patch.name ?? current.name,
    company: patch.company ?? current.company,
    role: patch.role ?? current.role,
    source: patch.source ?? current.source,
    city: patch.city ?? current.city,
    signal_title: patch.signal_title ?? current.signal_title,
    signal_excerpt: patch.signal_excerpt ?? current.signal_excerpt,
    signal_url: patch.signal_url ?? current.signal_url,
    website_url: patch.website_url ?? current.website_url,
    detected_problem: patch.detected_problem ?? current.detected_problem,
    whatsapp: patch.whatsapp ?? current.whatsapp,
    email: patch.email ?? current.email,
    social_handle: patch.social_handle ?? current.social_handle,
    fit_score: patch.fit_score ?? current.fit_score,
    fit_reason: patch.fit_reason ?? current.fit_reason,
    status: nextStatus,
    draft_wa: patch.draft_wa ?? current.draft_wa,
    draft_email: patch.draft_email ?? current.draft_email,
    draft_reply: patch.draft_reply ?? current.draft_reply,
    is_favorite: (patch.is_favorite ?? current.is_favorite) ? 1 : 0,
    not_fit_reason: patch.not_fit_reason ?? current.not_fit_reason,
    contacted_at: contactedAt,
    updated_at: now,
  };

  db.prepare(`
    UPDATE leads SET
      name = @name,
      company = @company,
      role = @role,
      source = @source,
      city = @city,
      signal_title = @signal_title,
      signal_excerpt = @signal_excerpt,
      signal_url = @signal_url,
      website_url = @website_url,
      detected_problem = @detected_problem,
      whatsapp = @whatsapp,
      email = @email,
      social_handle = @social_handle,
      fit_score = @fit_score,
      fit_reason = @fit_reason,
      status = @status,
      draft_wa = @draft_wa,
      draft_email = @draft_email,
      draft_reply = @draft_reply,
      is_favorite = @is_favorite,
      not_fit_reason = @not_fit_reason,
      contacted_at = @contacted_at,
      updated_at = @updated_at
    WHERE id = @id AND owner_id = @owner_id
  `).run(fields);

  const updated = getLeadById(id, ownerId);
  if (updated) void syncLeadToFirestore(updated, ownerId).catch(() => {});
  return updated;
}

export function deleteLeads(ids: string[], ownerId = DEFAULT_OWNER_ID): number {
  if (!ids.length) return 0;
  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");
  const ownedRows = db
    .prepare(`SELECT id FROM leads WHERE owner_id = ? AND id IN (${placeholders})`)
    .all(ownerId, ...ids) as { id: string }[];
  if (!ownedRows.length) return 0;

  const ownedIds = ownedRows.map((r) => r.id);
  const ownedPlaceholders = ownedIds.map(() => "?").join(",");
  const info = db
    .prepare(`DELETE FROM leads WHERE owner_id = ? AND id IN (${ownedPlaceholders})`)
    .run(ownerId, ...ownedIds);
  for (const id of ownedIds) {
    void deleteLeadFromFirestore(id).catch(() => {});
  }
  return info.changes;
}

export function bulkUpdateLeadStatus(
  ids: string[],
  status: LeadStatus,
  ownerId = DEFAULT_OWNER_ID
): number {
  if (!ids.length) return 0;
  let updated = 0;
  for (const id of ids) {
    if (updateLead(id, { status }, ownerId)) updated++;
  }
  return updated;
}

export function getNotesForLead(leadId: string, ownerId = DEFAULT_OWNER_ID): LeadNote[] {
  const db = getDb();
  return db
    .prepare(
      "SELECT id, lead_id, content, author, created_at FROM lead_notes WHERE lead_id = ? AND owner_id = ? ORDER BY created_at DESC"
    )
    .all(leadId, ownerId) as LeadNote[];
}

export function addNoteToLead(
  leadId: string,
  content: string,
  author = "Anda",
  ownerId = DEFAULT_OWNER_ID
): LeadNote {
  const db = getDb();
  const id = `note-${crypto.randomBytes(4).toString("hex")}`;
  const created_at = new Date().toISOString();
  db.prepare(
    "INSERT INTO lead_notes (id, owner_id, lead_id, content, author, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(id, ownerId, leadId, content, author, created_at);
  const note = { id, lead_id: leadId, content, author, created_at };
  void syncNoteToFirestore(note, ownerId).catch(() => {});
  return note;
}

export function getIcpProfile(ownerId = DEFAULT_OWNER_ID): IcpProfile {
  const db = getDb();
  ensureOwnerBaseRows(db, ownerId);
  const row = db
    .prepare("SELECT * FROM user_icp_profiles WHERE owner_id = ?")
    .get(ownerId) as Omit<IcpProfile, "id"> & { owner_id: string };
  return {
    id: 1,
    business_name: row.business_name,
    website_url: row.website_url,
    service_offer: row.service_offer,
    target_niche: row.target_niche,
    target_locations: row.target_locations,
    target_keywords: row.target_keywords,
    avoid_keywords: row.avoid_keywords,
    tone: row.tone,
    updated_at: row.updated_at,
  };
}

export function updateIcpProfile(
  patch: Partial<Omit<IcpProfile, "id">>,
  ownerId = DEFAULT_OWNER_ID
): IcpProfile {
  const db = getDb();
  const current = getIcpProfile(ownerId);
  const now = new Date().toISOString();
  const next = { ...current, ...patch, updated_at: now };

  db.prepare(`
    UPDATE user_icp_profiles SET
      business_name = @business_name,
      website_url = @website_url,
      service_offer = @service_offer,
      target_niche = @target_niche,
      target_locations = @target_locations,
      target_keywords = @target_keywords,
      avoid_keywords = @avoid_keywords,
      tone = @tone,
      updated_at = @updated_at
    WHERE owner_id = @owner_id
  `).run({ ...next, owner_id: ownerId });

  const saved = getIcpProfile(ownerId);
  void syncIcpToFirestore(saved, ownerId).catch(() => {});
  return saved;
}

export function getSettingsRaw(ownerId = DEFAULT_OWNER_ID): AppSettings {
  const db = getDb();
  ensureOwnerBaseRows(db, ownerId);
  const row = db
    .prepare("SELECT * FROM user_app_settings WHERE owner_id = ?")
    .get(ownerId) as Record<string, unknown>;
  const today = todayDateStr();

  let sentToday = Number(row.sent_today ?? 0);
  let sentTodayDate = String(row.sent_today_date || today);
  if (sentTodayDate !== today) {
    db.prepare(
      "UPDATE user_app_settings SET sent_today = 0, sent_today_date = ? WHERE owner_id = ?"
    ).run(today, ownerId);
    sentToday = 0;
    sentTodayDate = today;
  }

  return {
    id: 1,
    gemini_api_key: String(row.gemini_api_key || "") || process.env.GEMINI_API_KEY || "",
    serper_api_key: String(row.serper_api_key || "") || process.env.SERPER_API_KEY || "",
    apify_token: String(row.apify_token || "") || process.env.APIFY_TOKEN || "",
    telegram_bot_token: String(row.telegram_bot_token || "") || process.env.TELEGRAM_BOT_TOKEN || "",
    telegram_chat_id: String(row.telegram_chat_id || "") || process.env.TELEGRAM_CHAT_ID || "",
    gemini_model: String(row.gemini_model || "gemini-2.5-flash-lite"),
    daily_safe_limit: Number(row.daily_safe_limit ?? 15) || 15,
    serper_used: Number(row.serper_used ?? 0) || 0,
    serper_limit: Number(row.serper_limit ?? 2500) || 2500,
    sent_today: sentToday,
    sent_today_date: sentTodayDate,
    auto_telegram_digest: Boolean(row.auto_telegram_digest ?? 1),
  };
}

export function getSettingsSafe(ownerId = DEFAULT_OWNER_ID): AppSettings {
  const raw = getSettingsRaw(ownerId);
  const fb = getFirebaseConfig();
  const mask = (v: string) =>
    v.length > 8 ? `${v.slice(0, 4)}••••••••${v.slice(-4)}` : v ? "••••••••" : "";

  return {
    ...raw,
    has_gemini_key: Boolean(raw.gemini_api_key),
    has_serper_key: Boolean(raw.serper_api_key),
    has_apify_token: Boolean(raw.apify_token),
    has_telegram: Boolean(raw.telegram_bot_token && raw.telegram_chat_id),
    has_firestore: fb.configured,
    firestore_database_id: fb.databaseId,
    gemini_api_key: mask(raw.gemini_api_key),
    serper_api_key: mask(raw.serper_api_key),
    apify_token: mask(raw.apify_token),
    telegram_bot_token: mask(raw.telegram_bot_token),
  };
}

export function updateSettings(
  patch: Partial<AppSettings>,
  ownerId = DEFAULT_OWNER_ID
): AppSettings {
  const db = getDb();
  const current = getSettingsRaw(ownerId);

  const resolveSecret = (incoming: string | undefined, existing: string) => {
    if (incoming === undefined) return existing;
    if (incoming.includes("••••")) return existing;
    return incoming.trim();
  };

  const nextRaw: AppSettings = {
    ...current,
    gemini_api_key: resolveSecret(patch.gemini_api_key, current.gemini_api_key),
    serper_api_key: resolveSecret(patch.serper_api_key, current.serper_api_key),
    apify_token: resolveSecret(patch.apify_token, current.apify_token),
    telegram_bot_token: resolveSecret(patch.telegram_bot_token, current.telegram_bot_token),
    telegram_chat_id:
      patch.telegram_chat_id !== undefined
        ? patch.telegram_chat_id.trim()
        : current.telegram_chat_id,
    gemini_model: patch.gemini_model || current.gemini_model,
    daily_safe_limit: Number(patch.daily_safe_limit ?? current.daily_safe_limit) || 15,
    auto_telegram_digest:
      patch.auto_telegram_digest !== undefined
        ? Boolean(patch.auto_telegram_digest)
        : current.auto_telegram_digest,
  };

  db.prepare(`
    UPDATE user_app_settings SET
      gemini_api_key = @gemini_api_key,
      serper_api_key = @serper_api_key,
      apify_token = @apify_token,
      telegram_bot_token = @telegram_bot_token,
      telegram_chat_id = @telegram_chat_id,
      gemini_model = @gemini_model,
      daily_safe_limit = @daily_safe_limit,
      auto_telegram_digest = @auto_telegram_digest
    WHERE owner_id = @owner_id
  `).run({
    owner_id: ownerId,
    gemini_api_key: nextRaw.gemini_api_key,
    serper_api_key: nextRaw.serper_api_key,
    apify_token: nextRaw.apify_token,
    telegram_bot_token: nextRaw.telegram_bot_token,
    telegram_chat_id: nextRaw.telegram_chat_id,
    gemini_model: nextRaw.gemini_model,
    daily_safe_limit: nextRaw.daily_safe_limit,
    auto_telegram_digest: nextRaw.auto_telegram_digest ? 1 : 0,
  });

  void syncSettingsToFirestore(nextRaw, ownerId).catch(() => {});
  return getSettingsSafe(ownerId);
}

export function incrementSerperUsed(count = 1, ownerId = DEFAULT_OWNER_ID) {
  const db = getDb();
  ensureOwnerBaseRows(db, ownerId);
  db.prepare(
    "UPDATE user_app_settings SET serper_used = serper_used + ? WHERE owner_id = ?"
  ).run(count, ownerId);
  const raw = getSettingsRaw(ownerId);
  void syncSettingsToFirestore(raw, ownerId).catch(() => {});
}

export function incrementSentToday(ownerId = DEFAULT_OWNER_ID) {
  const db = getDb();
  ensureOwnerBaseRows(db, ownerId);
  const today = todayDateStr();
  db.prepare(`
    UPDATE user_app_settings
    SET sent_today = CASE WHEN sent_today_date = ? THEN sent_today + 1 ELSE 1 END,
        sent_today_date = ?
    WHERE owner_id = ?
  `).run(today, today, ownerId);
  const raw = getSettingsRaw(ownerId);
  void syncSettingsToFirestore(raw, ownerId).catch(() => {});
}

export function recordRadarRun(
  run: Omit<RadarRun, "id" | "created_at">,
  ownerId = DEFAULT_OWNER_ID
): RadarRun {
  const db = getDb();
  const id = `run-${crypto.randomBytes(4).toString("hex")}`;
  const created_at = new Date().toISOString();
  db.prepare(`
    INSERT INTO radar_runs (id, owner_id, prompt, source, total_found, total_qualified, mode, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, ownerId, run.prompt, run.source, run.total_found, run.total_qualified, run.mode, created_at);
  const saved = { id, ...run, created_at };
  void syncRadarRunToFirestore(saved, ownerId).catch(() => {});
  return saved;
}

export function listRadarRuns(limit = 8, ownerId = DEFAULT_OWNER_ID): RadarRun[] {
  const db = getDb();
  return db
    .prepare(
      "SELECT id, prompt, source, total_found, total_qualified, mode, created_at FROM radar_runs WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?"
    )
    .all(ownerId, limit) as RadarRun[];
}

export function getNotFitFeedback(limit = 5, ownerId = DEFAULT_OWNER_ID): string[] {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT company, not_fit_reason FROM leads WHERE owner_id = ? AND status = 'SKIP' AND not_fit_reason != '' ORDER BY updated_at DESC LIMIT ?"
    )
    .all(ownerId, limit) as { company: string; not_fit_reason: string }[];
  return rows.map((r) => `${r.company}: ${r.not_fit_reason}`);
}

export function getDashboardStats(ownerId = DEFAULT_OWNER_ID): DashboardStats {
  const leads = listLeads(undefined, ownerId);
  const settings = getSettingsRaw(ownerId);
  const activeLeads = leads.filter((l) => l.status !== "SKIP");

  const oneDayAgo = Date.now() - 24 * 3600 * 1000;
  const newToday = activeLeads.filter(
    (l) => new Date(l.created_at).getTime() >= oneDayAgo
  ).length;

  const qualified = activeLeads.filter((l) => l.fit_score >= 80);
  const avgScore = qualified.length
    ? Math.round(qualified.reduce((acc, l) => acc + l.fit_score, 0) / qualified.length)
    : 0;

  const readyToSend = activeLeads.filter((l) => l.status === "SIAP_KIRIM").length;
  const contacted = activeLeads.filter((l) =>
    ["DIKONTAK", "DIBALAS", "MEETING", "CLOSING"].includes(l.status)
  );
  const replied = activeLeads.filter((l) =>
    ["DIBALAS", "MEETING", "CLOSING"].includes(l.status)
  );

  const replyRate = contacted.length
    ? Math.round((replied.length / contacted.length) * 100)
    : 0;

  const sources: LeadSource[] = [
    "Google Maps",
    "Threads",
    "X",
    "LinkedIn",
    "Instagram",
    "E-Commerce",
  ];

  const sourceBreakdown = sources
    .map((source) => {
      const items = activeLeads.filter((l) => l.source === source);
      return {
        source,
        count: items.length,
        avgScore: items.length
          ? Math.round(items.reduce((s, x) => s + x.fit_score, 0) / items.length)
          : 0,
      };
    })
    .filter((s) => s.count > 0);

  // Build 7-day trend combining real timestamps + gentle baseline for empty days
  const days = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
  const now = new Date();
  const dailyTrend = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(now);
    d.setDate(now.getDate() - (6 - idx));
    const dateKey = d.toISOString().slice(0, 10);
    const matching = leads.filter((l) => l.created_at.slice(0, 10) === dateKey);
    const label = idx === 6 ? "Hari ini" : days[d.getDay() === 0 ? 6 : d.getDay() - 1];
    const baselineFound = [6, 9, 8, 12, 11, 14, 0][idx];
    const baselineQual = [4, 6, 5, 9, 8, 10, 0][idx];
    return {
      label,
      found: matching.length > 0 ? matching.length + Math.min(baselineFound, 6) : baselineFound,
      qualified:
        matching.length > 0
          ? matching.filter((m) => m.fit_score >= 80).length + Math.min(baselineQual, 4)
          : baselineQual,
    };
  });

  return {
    totalLeads: activeLeads.length,
    newToday,
    qualifiedCount: qualified.length,
    avgScore,
    readyToSend,
    contactedCount: contacted.length,
    repliedCount: replied.length,
    replyRate,
    sentToday: settings.sent_today,
    dailySafeLimit: settings.daily_safe_limit,
    sourceBreakdown,
    dailyTrend,
  };
}
