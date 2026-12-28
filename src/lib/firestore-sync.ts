import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import type { AppSettings, IcpProfile, Lead, LeadNote, RadarRun } from "./types";

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
  appId?: string;
}

export function getFirebaseConfig(): {
  projectId: string;
  databaseId: string;
  configured: boolean;
} {
  let fileCfg: FirebaseAppletConfig = {};
  try {
    const p = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(p)) {
      fileCfg = JSON.parse(fs.readFileSync(p, "utf8")) as FirebaseAppletConfig;
    }
  } catch {
    // ignore malformed optional config
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    fileCfg.projectId ||
    "";
  const databaseId =
    process.env.FIRESTORE_DATABASE_ID ||
    fileCfg.firestoreDatabaseId ||
    "radarlead-db";

  return {
    projectId,
    databaseId,
    configured: Boolean(projectId && databaseId),
  };
}

let cachedCliToken: { token: string; expiresAt: number } | null = null;

function getAccessTokenFromEnv(): string | null {
  if (process.env.CLOUDSDK_AUTH_ACCESS_TOKEN) {
    return process.env.CLOUDSDK_AUTH_ACCESS_TOKEN.trim();
  }
  const tokenFile = process.env.CLOUDSDK_AUTH_ACCESS_TOKEN_FILE;
  if (tokenFile && fs.existsSync(tokenFile)) {
    try {
      const val = fs.readFileSync(tokenFile, "utf8").trim();
      if (val) return val;
    } catch {
      // fall through
    }
  }
  if (process.env.K_SERVICE) {
    return null;
  }
  if (cachedCliToken && Date.now() < cachedCliToken.expiresAt) {
    return cachedCliToken.token;
  }
  try {
    const token = execFileSync("gcloud", ["auth", "print-access-token", "--quiet"], {
      encoding: "utf8",
      timeout: 5000,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (token) {
      cachedCliToken = { token, expiresAt: Date.now() + 45 * 60 * 1000 };
      return token;
    }
  } catch {
    return null;
  }
  return null;
}

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null };

function toFirestoreFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (v === null) {
      fields[k] = { nullValue: null };
    } else if (typeof v === "boolean") {
      fields[k] = { booleanValue: v };
    } else if (typeof v === "number") {
      fields[k] = Number.isInteger(v)
        ? { integerValue: String(v) }
        : { doubleValue: v };
    } else {
      fields[k] = { stringValue: String(v) };
    }
  }
  return fields;
}

async function getAdminFirestore() {
  const { projectId, databaseId, configured } = getFirebaseConfig();
  if (!configured) return null;
  try {
    const { getApps, initializeApp, applicationDefault } = await import("firebase-admin/app");
    const { getFirestore } = await import("firebase-admin/firestore");
    const app =
      getApps().length > 0
        ? getApps()[0]
        : initializeApp({
            credential: applicationDefault(),
            projectId,
          });
    return getFirestore(app, databaseId);
  } catch {
    return null;
  }
}

async function upsertViaRest(
  collection: string,
  docId: string,
  payload: Record<string, unknown>
): Promise<boolean> {
  const { projectId, databaseId, configured } = getFirebaseConfig();
  if (!configured) return false;
  const token = getAccessTokenFromEnv();
  if (!token) return false;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/${encodeURIComponent(
    collection
  )}/${encodeURIComponent(docId)}`;

  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "X-Goog-User-Project": projectId,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields: toFirestoreFields(payload) }),
    signal: AbortSignal.timeout(5000),
  });

  return res.ok;
}

async function upsertDocument(
  collection: string,
  docId: string,
  payload: Record<string, unknown>
): Promise<boolean> {
  const restOk = await upsertViaRest(collection, docId, payload);
  if (restOk) return true;

  const adminDb = await getAdminFirestore();
  if (!adminDb) return false;
  try {
    await adminDb.collection(collection).doc(docId).set(payload, { merge: true });
    return true;
  } catch {
    return false;
  }
}

const DEFAULT_OWNER_ID = "workspace-owner";
const LEGACY_OWNER_EMAIL = "christianpw95@gmail.com";

export async function syncLeadToFirestore(
  lead: Lead,
  ownerId = DEFAULT_OWNER_ID
): Promise<boolean> {
  return upsertDocument("leads", lead.id, {
    ownerId,
    name: lead.name,
    company: lead.company,
    role: lead.role,
    source: lead.source,
    city: lead.city,
    signal_title: lead.signal_title,
    signal_excerpt: lead.signal_excerpt,
    signal_url: lead.signal_url,
    website_url: lead.website_url,
    detected_problem: lead.detected_problem,
    whatsapp: lead.whatsapp,
    email: lead.email,
    social_handle: lead.social_handle,
    fit_score: lead.fit_score,
    fit_reason: lead.fit_reason,
    status: lead.status,
    draft_wa: lead.draft_wa,
    draft_email: lead.draft_email,
    draft_reply: lead.draft_reply,
    is_favorite: lead.is_favorite,
    published_at: lead.published_at ?? "",
    evidence_kind: lead.evidence_kind ?? "",
    budget_idr: lead.budget_idr ?? 0,
    follow_up: lead.follow_up ?? "",
    deal_value: lead.deal_value ?? 0,
    not_fit_reason: lead.not_fit_reason,
    created_at: lead.created_at,
    contacted_at: lead.contacted_at ?? "",
    updated_at: lead.updated_at,
  });
}

export async function syncNoteToFirestore(
  note: LeadNote,
  ownerId = DEFAULT_OWNER_ID
): Promise<boolean> {
  return upsertDocument("leadNotes", note.id, {
    ownerId,
    lead_id: note.lead_id,
    content: note.content,
    author: note.author,
    created_at: note.created_at,
  });
}

export async function syncIcpToFirestore(
  icp: IcpProfile,
  ownerId = DEFAULT_OWNER_ID
): Promise<boolean> {
  return upsertDocument("icpProfiles", ownerId, {
    ownerId,
    business_name: icp.business_name,
    website_url: icp.website_url,
    service_offer: icp.service_offer,
    target_niche: icp.target_niche,
    target_locations: icp.target_locations,
    target_keywords: icp.target_keywords,
    avoid_keywords: icp.avoid_keywords,
    tone: icp.tone,
    updated_at: icp.updated_at,
  });
}

export async function syncRadarRunToFirestore(
  run: RadarRun,
  ownerId = DEFAULT_OWNER_ID
): Promise<boolean> {
  return upsertDocument("radarRuns", run.id, {
    ownerId,
    prompt: run.prompt,
    source: run.source,
    total_found: run.total_found,
    total_qualified: run.total_qualified,
    mode: run.mode,
    created_at: run.created_at,
  });
}

export async function syncSettingsToFirestore(
  settings: AppSettings,
  ownerId = DEFAULT_OWNER_ID
): Promise<boolean> {
  return upsertDocument("userSettings", ownerId, {
    ownerId,
    gemini_api_key: settings.gemini_api_key || "",
    serper_api_key: settings.serper_api_key || "",
    apify_token: settings.apify_token || "",
    telegram_bot_token: settings.telegram_bot_token || "",
    telegram_chat_id: settings.telegram_chat_id || "",
    gemini_model: settings.gemini_model || "gemini-flash-lite-latest",
    daily_safe_limit: Number(settings.daily_safe_limit) || 15,
    serper_used: Number(settings.serper_used) || 0,
    serper_limit: Number(settings.serper_limit) || 2500,
    sent_today: Number(settings.sent_today) || 0,
    sent_today_date: settings.sent_today_date || new Date().toISOString().slice(0, 10),
    auto_telegram_digest: Boolean(settings.auto_telegram_digest),
    updated_at: new Date().toISOString(),
  });
}

export async function deleteLeadFromFirestore(id: string): Promise<boolean> {
  const { projectId, databaseId, configured } = getFirebaseConfig();
  if (!configured) return false;
  const token = getAccessTokenFromEnv();
  if (token) {
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(databaseId)}/documents/leads/${encodeURIComponent(id)}`;
      const res = await fetch(url, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
          "X-Goog-User-Project": projectId,
        },
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok || res.status === 404) return true;
    } catch {
      // fallback to admin SDK
    }
  }
  const adminDb = await getAdminFirestore();
  if (!adminDb) return false;
  try {
    await adminDb.collection("leads").doc(id).delete();
    return true;
  } catch {
    return false;
  }
}

function strVal(v: unknown, fb = ""): string {
  return typeof v === "string" ? v : v == null ? fb : String(v);
}

function numVal(v: unknown, fb = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fb;
}

function parseFirestoreLead(id: string, data: Record<string, unknown>): Lead {
  const now = new Date().toISOString();
  return {
    id,
    name: strVal(data.name, "Tim Bisnis"),
    company: strVal(data.company, "Bisnis Tanpa Nama"),
    role: strVal(data.role, ""),
    source: strVal(data.source, "Google Maps") as Lead["source"],
    city: strVal(data.city, ""),
    signal_title: strVal(data.signal_title, ""),
    signal_excerpt: strVal(data.signal_excerpt, ""),
    signal_url: strVal(data.signal_url, ""),
    website_url: strVal(data.website_url, ""),
    detected_problem: strVal(data.detected_problem, ""),
    whatsapp: strVal(data.whatsapp, ""),
    email: strVal(data.email, ""),
    social_handle: strVal(data.social_handle, ""),
    fit_score: Math.max(0, Math.min(100, Math.round(numVal(data.fit_score, 0)))),
    fit_reason: strVal(data.fit_reason, ""),
    status: strVal(data.status, "BARU") as Lead["status"],
    draft_wa: strVal(data.draft_wa, ""),
    draft_email: strVal(data.draft_email, ""),
    draft_reply: strVal(data.draft_reply, ""),
    is_favorite: Boolean(data.is_favorite),
    published_at: strVal(data.published_at, ""),
    evidence_kind: strVal(data.evidence_kind, ""),
    budget_idr: numVal(data.budget_idr, 0),
    follow_up: strVal(data.follow_up, ""),
    deal_value: numVal(data.deal_value, 0),
    not_fit_reason: strVal(data.not_fit_reason, ""),
    created_at: strVal(data.created_at, now),
    contacted_at: strVal(data.contacted_at, "") || null,
    updated_at: strVal(data.updated_at, now),
  };
}

export interface HydratedWorkspaceData {
  leads: Lead[];
  notes: LeadNote[];
  runs: RadarRun[];
  icp: Omit<IcpProfile, "id"> | null;
  settings: Partial<AppSettings> | null;
}

export async function fetchUserWorkspaceFromFirestore(
  ownerId: string,
  ownerEmail = ""
): Promise<HydratedWorkspaceData> {
  const empty: HydratedWorkspaceData = {
    leads: [],
    notes: [],
    runs: [],
    icp: null,
    settings: null,
  };
  const { configured } = getFirebaseConfig();
  if (!configured) return empty;

  const adminDb = await getAdminFirestore();
  if (!adminDb) return empty;

  const includeLegacy = ownerEmail.toLowerCase() === LEGACY_OWNER_EMAIL;

  try {
    const work = async (): Promise<HydratedWorkspaceData> => {
      const queries: Promise<unknown>[] = [
        adminDb.collection("leads").where("ownerId", "==", ownerId).limit(200).get(),
        adminDb.collection("leadNotes").where("ownerId", "==", ownerId).limit(200).get(),
        adminDb.collection("radarRuns").where("ownerId", "==", ownerId).limit(50).get(),
        adminDb.collection("icpProfiles").doc(ownerId).get(),
        adminDb.collection("userSettings").doc(ownerId).get(),
      ];

      if (includeLegacy) {
        queries.push(
          adminDb.collection("leads").where("ownerId", "==", DEFAULT_OWNER_ID).limit(200).get(),
          adminDb.collection("radarRuns").where("ownerId", "==", DEFAULT_OWNER_ID).limit(50).get()
        );
      }

      const results = await Promise.all(queries);
      const leadsMap = new Map<string, Lead>();

      const addLeadsSnap = (snap: FirebaseFirestore.QuerySnapshot) => {
        snap.forEach((doc) => {
          const data = doc.data() as Record<string, unknown>;
          if (data && data.company) {
            leadsMap.set(doc.id, parseFirestoreLead(doc.id, data));
          }
        });
      };

      addLeadsSnap(results[0] as FirebaseFirestore.QuerySnapshot);
      if (includeLegacy && results[5]) {
        addLeadsSnap(results[5] as FirebaseFirestore.QuerySnapshot);
      }

      const notes: LeadNote[] = [];
      (results[1] as FirebaseFirestore.QuerySnapshot).forEach((doc) => {
        const d = doc.data() as Record<string, unknown>;
        if (d && d.lead_id && d.content) {
          notes.push({
            id: doc.id,
            lead_id: strVal(d.lead_id),
            content: strVal(d.content),
            author: strVal(d.author, "Anda"),
            created_at: strVal(d.created_at, new Date().toISOString()),
          });
        }
      });

      const runsMap = new Map<string, RadarRun>();
      const addRunsSnap = (snap: FirebaseFirestore.QuerySnapshot) => {
        snap.forEach((doc) => {
          const d = doc.data() as Record<string, unknown>;
          if (d && d.prompt) {
            runsMap.set(doc.id, {
              id: doc.id,
              prompt: strVal(d.prompt),
              source: strVal(d.source, "Semua"),
              total_found: numVal(d.total_found, 0),
              total_qualified: numVal(d.total_qualified, 0),
              mode: strVal(d.mode, "simulasi") === "live" ? "live" : "simulasi",
              created_at: strVal(d.created_at, new Date().toISOString()),
            });
          }
        });
      };
      addRunsSnap(results[2] as FirebaseFirestore.QuerySnapshot);
      if (includeLegacy && results[6]) {
        addRunsSnap(results[6] as FirebaseFirestore.QuerySnapshot);
      }

      const icpSnap = results[3] as FirebaseFirestore.DocumentSnapshot;
      let icp: Omit<IcpProfile, "id"> | null = null;
      if (icpSnap.exists) {
        const d = icpSnap.data() as Record<string, unknown>;
        icp = {
          business_name: strVal(d.business_name, "Studio AI & Otomasi Bisnis"),
          website_url: strVal(d.website_url, ""),
          service_offer: strVal(d.service_offer, ""),
          target_niche: strVal(d.target_niche, ""),
          target_locations: strVal(d.target_locations, ""),
          target_keywords: strVal(d.target_keywords, ""),
          avoid_keywords: strVal(d.avoid_keywords, ""),
          tone: (strVal(d.tone, "santai") as IcpProfile["tone"]) || "santai",
          updated_at: strVal(d.updated_at, new Date().toISOString()),
        };
      }

      const settingsSnap = results[4] as FirebaseFirestore.DocumentSnapshot;
      let settings: Partial<AppSettings> | null = null;
      if (settingsSnap.exists) {
        const d = settingsSnap.data() as Record<string, unknown>;
        settings = {
          gemini_api_key: strVal(d.gemini_api_key, ""),
          serper_api_key: strVal(d.serper_api_key, ""),
          apify_token: strVal(d.apify_token, ""),
          telegram_bot_token: strVal(d.telegram_bot_token, ""),
          telegram_chat_id: strVal(d.telegram_chat_id, ""),
          gemini_model: strVal(d.gemini_model, "gemini-flash-lite-latest"),
          daily_safe_limit: numVal(d.daily_safe_limit, 15),
          serper_used: numVal(d.serper_used, 0),
          serper_limit: numVal(d.serper_limit, 2500),
          sent_today: numVal(d.sent_today, 0),
          sent_today_date: strVal(d.sent_today_date, new Date().toISOString().slice(0, 10)),
          auto_telegram_digest:
            typeof d.auto_telegram_digest === "boolean" ? d.auto_telegram_digest : true,
        };
      }

      return {
        leads: Array.from(leadsMap.values()),
        notes,
        runs: Array.from(runsMap.values()),
        icp,
        settings,
      };
    };

    return await Promise.race([
      work(),
      new Promise<HydratedWorkspaceData>((resolve) => setTimeout(() => resolve(empty), 5000)),
    ]);
  } catch {
    return empty;
  }
}
