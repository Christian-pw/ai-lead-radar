import fs from "fs";
import path from "path";
import type { IcpProfile, Lead, LeadNote, RadarRun } from "./types";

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

import { execFileSync } from "child_process";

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

export async function syncLeadToFirestore(lead: Lead, ownerId = DEFAULT_OWNER_ID): Promise<boolean> {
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

function parseFirestoreDoc(id: string, data: Record<string, unknown>): Lead {
  const now = new Date().toISOString();
  const str = (v: unknown, fb = "") => (typeof v === "string" ? v : v == null ? fb : String(v));
  const num = (v: unknown, fb = 80) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fb;
  };
  return {
    id,
    name: str(data.name, "Tim Bisnis"),
    company: str(data.company, "Bisnis Tanpa Nama"),
    role: str(data.role, ""),
    source: str(data.source, "Google Maps") as Lead["source"],
    city: str(data.city, ""),
    signal_title: str(data.signal_title, ""),
    signal_excerpt: str(data.signal_excerpt, ""),
    signal_url: str(data.signal_url, ""),
    website_url: str(data.website_url, ""),
    detected_problem: str(data.detected_problem, ""),
    whatsapp: str(data.whatsapp, ""),
    email: str(data.email, ""),
    social_handle: str(data.social_handle, ""),
    fit_score: Math.max(0, Math.min(100, Math.round(num(data.fit_score, 80)))),
    fit_reason: str(data.fit_reason, ""),
    status: str(data.status, "BARU") as Lead["status"],
    draft_wa: str(data.draft_wa, ""),
    draft_email: str(data.draft_email, ""),
    draft_reply: str(data.draft_reply, ""),
    is_favorite: Boolean(data.is_favorite),
    not_fit_reason: str(data.not_fit_reason, ""),
    created_at: str(data.created_at, now),
    contacted_at: str(data.contacted_at, "") || null,
    updated_at: str(data.updated_at, now),
  };
}

export async function fetchLeadsFromFirestore(limitCount = 150): Promise<Lead[]> {
  const { configured } = getFirebaseConfig();
  if (!configured) return [];

  const adminDb = await getAdminFirestore();
  if (!adminDb) return [];
  try {
    const snap = await Promise.race([
      adminDb.collection("leads").limit(limitCount).get(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Firestore hydration timeout")), 4000)
      ),
    ]);
    const leads: Lead[] = [];
    snap.forEach((doc) => {
      const data = doc.data() as Record<string, unknown>;
      if (data && data.company) {
        leads.push(parseFirestoreDoc(doc.id, data));
      }
    });
    return leads;
  } catch {
    return [];
  }
}

