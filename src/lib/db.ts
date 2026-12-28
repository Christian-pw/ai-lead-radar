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
      fit_score INTEGER NOT NULL DEFAULT 0,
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
      gemini_model TEXT NOT NULL DEFAULT 'gemini-flash-lite-latest',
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

  ensureColumn(db, "leads", "published_at", "TEXT DEFAULT ''");
  ensureColumn(db, "leads", "evidence_kind", "TEXT DEFAULT ''");
  ensureColumn(db, "leads", "budget_idr", "INTEGER DEFAULT 0");
  ensureColumn(db, "leads", "follow_up", "TEXT DEFAULT ''");
  ensureColumn(db, "leads", "deal_value", "INTEGER DEFAULT 0");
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
      "",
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
      ) VALUES (?, '', '', '', '', '', 'gemini-flash-lite-latest', 15, 0, 2500, 0, ?, 1)
    `).run(ownerId, today);
  }
}

function rowToLead(row: Record<string, unknown>): Lead {
  const { owner_id: _ownerId, ...rest } = row;
  void _ownerId;
  const legacy = !String(row.fit_reason).startsWith("AI v2 ·") &&
    !String(row.fit_reason).startsWith("Belum dinilai");
  return {
    ...(rest as unknown as Lead),
    ...(legacy ? {
      fit_score: 0,
      fit_reason: "Belum dinilai · Data lama. Periksa bukti dan draf sebelum menghubungi.",
      status: row.status === "SIAP_KIRIM" ? "BARU" as const : row.status as LeadStatus,
    } : {}),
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
    try {
      const remote = await fetchUserWorkspaceFromFirestore(ownerId, ownerEmail);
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
          gemini_model: remote.settings.gemini_model || "gemini-flash-lite-latest",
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
            is_favorite, published_at, evidence_kind, budget_idr, follow_up, deal_value, not_fit_reason, created_at, contacted_at, updated_at
          ) VALUES (
            @id, @owner_id, @name, @company, @role, @source, @city, @signal_title, @signal_excerpt,
            @signal_url, @website_url, @detected_problem, @whatsapp, @email, @social_handle,
            @fit_score, @fit_reason, @status, @draft_wa, @draft_email, @draft_reply,
            @is_favorite, @published_at, @evidence_kind, @budget_idr, @follow_up, @deal_value, @not_fit_reason, @created_at, @contacted_at, @updated_at
          )
        `);
        const tx = db.transaction((items: Lead[]) => {
          for (const l of items) {
            upsert.run({
              published_at: "",
              evidence_kind: "",
              budget_idr: 0,
              follow_up: "",
              deal_value: 0,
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
  const conditions: string[] = [
    "owner_id = @owner_id",
    "id NOT GLOB 'lead-00[1-9]' AND id NOT GLOB 'lead-00[1-9]-*'",
    "id != 'lead-010' AND id NOT LIKE 'lead-010-%'",
    "company NOT GLOB 'DermaPrime Clinic * #[0-9]*' AND company NOT GLOB 'Nusantara Modular Interior #[0-9]*' AND company NOT GLOB 'Velvet Botanica Store #[0-9]*'",
  ];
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
      conditions.push("fit_reason LIKE 'AI v2 ·%' AND fit_score >= 85 AND status != 'SKIP'");
      break;
    case "favorit":
      conditions.push("is_favorite = 1");
      break;
    case "baru":
      conditions.push("status = 'BARU'");
      break;
    case "siap_kirim":
      conditions.push("status = 'SIAP_KIRIM' AND fit_score >= 70 AND fit_reason LIKE 'AI v2 ·%'");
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

  const byPost = input.source !== "Google Maps" && input.signal_url;
  const existing = db
    .prepare(
      byPost ? "SELECT id FROM leads WHERE owner_id = ? AND signal_url = ? AND source = ?" : "SELECT id FROM leads WHERE owner_id = ? AND LOWER(company) = LOWER(?) AND source = ?"
    )
    .get(ownerId, byPost || input.company, input.source) as { id: string } | undefined;

  if (existing) {
    const existingLead = getLeadById(existing.id, ownerId);
    if (existingLead) return existingLead;
  }

  db.prepare(`
    INSERT INTO leads (
      id, owner_id, name, company, role, source, city, signal_title, signal_excerpt,
      signal_url, website_url, detected_problem, whatsapp, email, social_handle,
      fit_score, fit_reason, status, draft_wa, draft_email, draft_reply,
      is_favorite, published_at, evidence_kind, budget_idr, follow_up, deal_value, not_fit_reason, created_at, contacted_at, updated_at
    ) VALUES (
      @id, @owner_id, @name, @company, @role, @source, @city, @signal_title, @signal_excerpt,
      @signal_url, @website_url, @detected_problem, @whatsapp, @email, @social_handle,
      @fit_score, @fit_reason, @status, @draft_wa, @draft_email, @draft_reply,
      @is_favorite, @published_at, @evidence_kind, @budget_idr, @follow_up, @deal_value, @not_fit_reason, @created_at, NULL, @updated_at
    )
  `).run({
    published_at: "",
    evidence_kind: "",
    budget_idr: 0,
    follow_up: "",
    deal_value: 0,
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
  const requested = patch.status ?? current.status;
  const nextStatus = requested === "SIAP_KIRIM" && (patch.fit_score ?? current.fit_score) < 70
    ? current.status : requested;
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
    published_at: patch.published_at ?? current.published_at ?? "",
    evidence_kind: patch.evidence_kind ?? current.evidence_kind ?? "",
    budget_idr: patch.budget_idr ?? current.budget_idr ?? 0,
    follow_up: patch.follow_up ?? current.follow_up ?? "",
    deal_value: patch.deal_value ?? current.deal_value ?? 0,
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
      published_at = @published_at,
      evidence_kind = @evidence_kind,
      budget_idr = @budget_idr,
      follow_up = @follow_up,
      deal_value = @deal_value,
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
    gemini_model: String(row.gemini_model || "gemini-flash-lite-latest"),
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

export function getOutcomeFeedback(ownerId: string) {
  const history = listLeads(undefined, ownerId)
    .sort((a,b) => b.updated_at.localeCompare(a.updated_at));
  return ["SKIP", "DIBALAS", "MEETING", "CLOSING"].flatMap(status =>
    history.filter(l => l.status === status).slice(0, 5).map(l => ({
      status, source: l.source, category: l.role.slice(0, 80),
      signal: l.signal_title.slice(0, 120),
      reason: status === "SKIP" ? l.not_fit_reason.slice(0, 150) : "",
    }))
  );
}

export function getDashboardStats(ownerId = DEFAULT_OWNER_ID): DashboardStats {
  const leads = listLeads(undefined, ownerId);
  const settings = getSettingsRaw(ownerId);
  const activeLeads = leads.filter((l) => l.status !== "SKIP");

  const oneDayAgo = Date.now() - 24 * 3600 * 1000;
  const newToday = activeLeads.filter(
    (l) => new Date(l.created_at).getTime() >= oneDayAgo
  ).length;

  const qualified = activeLeads.filter((l) => l.fit_score >= 70);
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
      const rated = items.filter(l => l.fit_score > 0);
      return {
        source,
        count: items.length,
        avgScore: rated.length
          ? Math.round(rated.reduce((s, x) => s + x.fit_score, 0) / rated.length)
          : 0,
      };
    })
    .filter((s) => s.count > 0);

  // Build 7-day trend from saved leads
  const days = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
  const now = new Date();
  const dailyTrend = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(now);
    d.setDate(now.getDate() - (6 - idx));
    const dateKey = d.toISOString().slice(0, 10);
    const matching = activeLeads.filter((l) => l.created_at.slice(0, 10) === dateKey);
    const label = idx === 6 ? "Hari ini" : days[d.getDay() === 0 ? 6 : d.getDay() - 1];
    return {
      label,
      found: matching.length,
      qualified: matching.filter(m => m.status !== "SKIP" && m.fit_score >= 70).length,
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
