export type LeadSource =
  | "Google Maps"
  | "Threads"
  | "X"
  | "LinkedIn"
  | "Instagram"
  | "E-Commerce";

export type LeadStatus =
  | "BARU"
  | "SIAP_KIRIM"
  | "DIKONTAK"
  | "DIBALAS"
  | "MEETING"
  | "CLOSING"
  | "SKIP";

export type MessageTone = "santai" | "profesional" | "singkat";

export interface Lead {
  id: string;
  name: string;
  company: string;
  role: string;
  source: LeadSource;
  city: string;
  signal_title: string;
  signal_excerpt: string;
  signal_url: string;
  website_url: string;
  detected_problem: string;
  whatsapp: string;
  email: string;
  social_handle: string;
  fit_score: number;
  fit_reason: string;
  status: LeadStatus;
  draft_wa: string;
  draft_email: string;
  draft_reply: string;
  is_favorite: boolean;
  published_at?: string;
  evidence_kind?: string;
  budget_idr?: number;
  follow_up?: string;
  deal_value?: number;
  not_fit_reason: string;
  created_at: string;
  contacted_at: string | null;
  updated_at: string;
}

export interface LeadNote {
  id: string;
  lead_id: string;
  content: string;
  author: string;
  created_at: string;
}

export interface IcpProfile {
  id: number;
  business_name: string;
  website_url: string;
  service_offer: string;
  target_niche: string;
  target_locations: string;
  target_keywords: string;
  avoid_keywords: string;
  tone: MessageTone;
  updated_at: string;
}

export interface AppSettings {
  id: number;
  gemini_api_key: string;
  serper_api_key: string;
  apify_token: string;
  telegram_bot_token: string;
  telegram_chat_id: string;
  gemini_model: string;
  daily_safe_limit: number;
  serper_used: number;
  serper_limit: number;
  sent_today: number;
  sent_today_date: string;
  auto_telegram_digest: boolean;
  has_gemini_key?: boolean;
  has_serper_key?: boolean;
  has_apify_token?: boolean;
  has_telegram?: boolean;
  has_firestore?: boolean;
  firestore_database_id?: string;
}

export interface AuthUser {
  uid: string;
  email: string;
  name: string;
  picture: string;
}

export interface RadarRun {
  id: string;
  prompt: string;
  source: string;
  total_found: number;
  total_qualified: number;
  mode: "simulasi" | "live";
  created_at: string;
}

export interface DashboardStats {
  totalLeads: number;
  newToday: number;
  qualifiedCount: number;
  avgScore: number;
  readyToSend: number;
  contactedCount: number;
  repliedCount: number;
  replyRate: number;
  sentToday: number;
  dailySafeLimit: number;
  sourceBreakdown: { source: LeadSource; count: number; avgScore: number }[];
  dailyTrend: { label: string; found: number; qualified: number }[];
}
