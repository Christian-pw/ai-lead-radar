import {
  createLead,
  getIcpProfile,
  getNotFitFeedback,
  getSettingsRaw,
  incrementSerperUsed,
  recordRadarRun,
} from "./db";
import type { IcpProfile, Lead, LeadSource, MessageTone } from "./types";

interface RawCandidate {
  name: string;
  company: string;
  role: string;
  source: LeadSource;
  city: string;
  signal_title: string;
  signal_excerpt: string;
  signal_url: string;
  website_url: string;
  whatsapp: string;
  email: string;
  social_handle: string;
}

export function normalizeIndonesianPhone(raw: string): string {
  const isExplicitWaUrl = /wa\.me|whatsapp\.com/i.test(raw);
  const withoutQuery = raw.split("?")[0].split("#")[0];
  let digits = withoutQuery.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith("8")) digits = `62${digits}`;

  if (digits.length < 10 || digits.length > 15) return "";
  // For plain Indonesian phone numbers (not explicit wa.me links), require mobile prefix 628...
  if (!isExplicitWaUrl && digits.startsWith("62") && !digits.startsWith("628")) {
    return "";
  }
  return digits;
}

function buildSearchQuery(prompt: string, source: LeadSource | "Semua"): {
  endpoint: "maps" | "search";
  query: string;
  resolvedSource: LeadSource;
} {
  const cleanPrompt = prompt.trim();

  if (source === "Google Maps") {
    return {
      endpoint: "maps",
      query: cleanPrompt,
      resolvedSource: "Google Maps",
    };
  }

  const siteMap: Record<Exclude<LeadSource, "Google Maps">, string> = {
    Threads: "site:threads.net",
    X: "site:x.com",
    LinkedIn: "site:linkedin.com/posts",
    Instagram: "site:instagram.com",
    "E-Commerce": "(site:shopee.co.id OR site:tokopedia.com)",
  };

  if (source !== "Semua") {
    return {
      endpoint: "search",
      query: `${siteMap[source]} ${cleanPrompt}`,
      resolvedSource: source,
    };
  }

  // Auto-detect best source from Indonesian prompt text
  const lower = cleanPrompt.toLowerCase();
  if (lower.includes("maps") || lower.includes("klinik") || lower.includes("kafe") || lower.includes("bengkel") || lower.includes("kontraktor")) {
    return { endpoint: "maps", query: cleanPrompt, resolvedSource: "Google Maps" };
  }
  if (lower.includes("threads")) {
    return { endpoint: "search", query: `site:threads.net ${cleanPrompt}`, resolvedSource: "Threads" };
  }
  if (lower.includes("linkedin")) {
    return { endpoint: "search", query: `site:linkedin.com/posts ${cleanPrompt}`, resolvedSource: "LinkedIn" };
  }
  if (lower.includes("shopee") || lower.includes("tokopedia") || lower.includes("e-commerce")) {
    return {
      endpoint: "search",
      query: `(site:shopee.co.id OR site:tokopedia.com) ${cleanPrompt}`,
      resolvedSource: "E-Commerce",
    };
  }
  if (lower.includes("instagram") || /\big\b/.test(lower)) {
    return { endpoint: "search", query: `site:instagram.com ${cleanPrompt}`, resolvedSource: "Instagram" };
  }
  return { endpoint: "maps", query: cleanPrompt, resolvedSource: "Google Maps" };
}

async function fetchFromSerper(
  apiKey: string,
  prompt: string,
  source: LeadSource | "Semua",
  ownerId: string
): Promise<{ candidates: RawCandidate[]; resolvedSource: LeadSource }> {
  const { endpoint, query, resolvedSource } = buildSearchQuery(prompt, source);
  const url = `https://google.serper.dev/${endpoint}`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "X-API-KEY": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      q: query,
      gl: "id",
      hl: "id",
      num: 10,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Serper API error (${res.status}): ${errText.slice(0, 160)}`);
  }

  incrementSerperUsed(1, ownerId);
  const data = (await res.json()) as Record<string, unknown>;
  const candidates: RawCandidate[] = [];

  if (endpoint === "maps" && Array.isArray(data.places)) {
    for (const p of data.places as Record<string, unknown>[]) {
      const title = String(p.title || "Bisnis Lokal");
      const address = String(p.address || "");
      const bookingLinks = Array.isArray(p.bookingLinks) ? (p.bookingLinks as string[]) : [];
      const waBooking = bookingLinks.find((lnk) => /wa\.me|whatsapp\.com/i.test(String(lnk)));
      const phone = normalizeIndonesianPhone(
        waBooking ? String(waBooking) : String(p.phoneNumber || "")
      );
      const website = String(p.website || "");
      const rating = p.rating ? `Rating ${p.rating}` : "Terdaftar di Maps";
      const ratingCount = p.ratingCount ? `(${p.ratingCount} ulasan)` : "";
      const category = String(p.type || p.category || "Bisnis Lokal");

      candidates.push({
        name: `Tim ${title}`,
        company: title,
        role: category,
        source: "Google Maps",
        city: address.split(",").slice(-3, -1).join(", ").trim() || "Indonesia",
        signal_title: `${rating} ${ratingCount} — ${website ? "Website terdeteksi" : "Belum punya website resmi"}`.trim(),
        signal_excerpt: `${category} di ${address}. ${website ? `Website: ${website}` : "Belum mencantumkan website pada profil Google Maps."}`,
        signal_url: `https://maps.google.com/?q=${encodeURIComponent(title + " " + address)}`,
        website_url: website,
        whatsapp: phone,
        email: "",
        social_handle: "",
      });
    }
  } else if (Array.isArray(data.organic)) {
    for (const item of data.organic as Record<string, unknown>[]) {
      const title = String(item.title || "Prospek Medsos");
      const snippet = String(item.snippet || "");
      const link = String(item.link || "");
      const phoneMatch = snippet.match(/(?:\+62|62|08)[0-9\-\s]{8,14}/);
      const emailMatch = snippet.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
      const handleMatch = link.match(/@[a-zA-Z0-9._-]+/);

      candidates.push({
        name: title.split(/[|\-–—:]/)[0].trim().slice(0, 60) || "Pemilik Akun",
        company: title.split(/[|\-–—:]/)[0].trim().slice(0, 60) || resolvedSource,
        role: `Pengguna ${resolvedSource}`,
        source: resolvedSource,
        city: "Indonesia",
        signal_title: title.slice(0, 120),
        signal_excerpt: snippet,
        signal_url: link,
        website_url: link.startsWith("http") && !link.includes("threads.net") && !link.includes("x.com") ? link : "",
        whatsapp: phoneMatch ? normalizeIndonesianPhone(phoneMatch[0]) : "",
        email: emailMatch ? emailMatch[0] : "",
        social_handle: handleMatch ? handleMatch[0] : "",
      });
    }
  }

  return { candidates, resolvedSource };
}

interface GeminiScoredItem {
  index: number;
  fit_score: number;
  fit_reason: string;
  detected_problem: string;
  draft_wa: string;
  draft_email: string;
  draft_reply: string;
}

async function scoreWithGemini(
  apiKey: string,
  model: string,
  icp: IcpProfile,
  candidates: RawCandidate[],
  negativeFeedback: string[]
): Promise<{ items: GeminiScoredItem[]; modelUsed: string | null }> {
  const systemPrompt = `Kamu adalah AI Sales Qualifier & Copywriter B2B Indonesia yang tajam dan realistis.
Profil Bisnis Pengguna (ICP):
- Nama Bisnis: ${icp.business_name}
- Jasa Ditawarkan: ${icp.service_offer}
- Target Niche: ${icp.target_niche}
- Lokasi Target: ${icp.target_locations}
- Kata Kunci Sinyal Bagus: ${icp.target_keywords}
- Hindari: ${icp.avoid_keywords}
- Gaya Bahasa: ${icp.tone}
${negativeFeedback.length ? `- Umpan Balik "Tidak Cocok" Sebelumnya (HINDARI POLA INI):\n  ${negativeFeedback.join("\n  ")}` : ""}

Tugasmu: Evaluasi setiap kandidat di bawah. Berikan skor 0-100 berdasarkan seberapa kuat potensi mereka membutuhkan jasa pengguna.
Tulis draf pesan Bahasa Indonesia yang NATURAL, PENDEK, tidak kaku seperti robot, dan memakai pendekatan VALUE-FIRST (menyinggung bukti spesifik mereka + tawarkan demo/audit mini gratis, BUKAN hard selling).
Kembalikan JSON array dengan skema:
[{"index": 0, "fit_score": 88, "fit_reason": "...", "detected_problem": "...", "draft_wa": "...", "draft_email": "...", "draft_reply": "..."}]`;

  const modelChain = Array.from(
    new Set([model, "gemini-2.5-flash-lite", "gemini-3.5-flash-lite", "gemini-3.8-flash"])
  );

  for (const m of modelChain) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      m
    )}:generateContent`;

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(20000),
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { text: systemPrompt },
                {
                  text: `Daftar kandidat:\n${JSON.stringify(
                    candidates.map((c, index) => ({
                      index,
                      company: c.company,
                      source: c.source,
                      city: c.city,
                      signal_title: c.signal_title,
                      signal_excerpt: c.signal_excerpt,
                      website_url: c.website_url,
                    }))
                  )}`,
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.4,
          },
        }),
      });

      if (res.status === 503 || res.status === 429 || res.status === 404) {
        continue;
      }

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 160)}`);
      }

      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || "[]";
      const parsed = JSON.parse(rawText) as GeminiScoredItem[];
      return { items: Array.isArray(parsed) ? parsed : [], modelUsed: m };
    } catch {
      continue;
    }
  }

  return { items: [], modelUsed: null };
}

function generateSimulatedCandidates(
  prompt: string,
  source: LeadSource | "Semua",
  icp: IcpProfile
): Omit<Lead, "id" | "created_at" | "updated_at" | "contacted_at">[] {
  const lower = prompt.toLowerCase();
  const cityMatch =
    ["Jakarta Selatan", "Jakarta Barat", "Jakarta Pusat", "Bandung", "Surabaya", "Tangerang", "Bali", "Yogyakarta", "Semarang", "Medan"].find(
      (c) => lower.includes(c.toLowerCase())
    ) || "Jakarta Selatan";

  const resolvedSource: LeadSource =
    source !== "Semua"
      ? source
      : lower.includes("maps") || lower.includes("klinik") || lower.includes("kafe") || lower.includes("bengkel") || lower.includes("kontraktor")
      ? "Google Maps"
      : lower.includes("threads")
      ? "Threads"
      : lower.includes("linkedin")
      ? "LinkedIn"
      : lower.includes("shopee") || lower.includes("tokopedia") || lower.includes("e-commerce")
      ? "E-Commerce"
      : lower.includes("instagram") || /\big\b/.test(lower)
      ? "Instagram"
      : /\bx\b/.test(lower) || lower.includes("twitter")
      ? "X"
      : "Google Maps";

  const suffix = Math.floor(100 + Math.random() * 899);
  const topicLabel = prompt.trim().slice(0, 48) || icp.target_niche.split(",")[0];

  const templates = [
    {
      name: "dr. Clarissa Wijaya",
      company: `DermaPrime Clinic ${cityMatch} #${suffix}`,
      role: "Clinic Owner",
      problem: "Belum punya halaman booking online & pasien mengeluh respon WA lambat saat jam sibuk",
      signal_title: `Sinyal baru untuk "${topicLabel}" — 320+ ulasan & antrean chat tinggi`,
      signal_excerpt: `Hasil pemindaian radar untuk "${prompt}": bisnis aktif dengan volume pertanyaan pelanggan tinggi namun belum memakai sistem otomatis.`,
      score: 93,
      reason: `Sangat cocok dengan penawaran "${icp.service_offer.slice(0, 65)}..." dan memiliki nilai transaksi tinggi di ${cityMatch}.`,
      wa: `628127700${suffix}`,
      email: `halo@dermaprime${suffix}.id`,
      handle: `@dermaprime.${suffix}`,
    },
    {
      name: "Reza Mahendra",
      company: `Nusantara Modular Interior #${suffix}`,
      role: "Founder",
      problem: "Mencari cara menyaring prospek serius dari iklan IG/Threads otomatis ke WhatsApp",
      signal_title: `Diskusi aktif terkait "${topicLabel}" di ${resolvedSource}`,
      signal_excerpt: `Pemilik bisnis secara terbuka menanyakan rekomendasi sistem web/otomasi untuk menangani calon klien yang masuk setiap hari.`,
      score: 89,
      reason: "Menunjukkan kebutuhan spesifik (high-intent) dan sudah menjalankan aktivitas pemasaran aktif.",
      wa: `628118899${suffix}`,
      email: `reza@nusantarainterior${suffix}.id`,
      handle: `@rezamahendra_${suffix}`,
    },
    {
      name: "Putri Anggraini",
      company: `Velvet Botanica Store #${suffix}`,
      role: "Brand Manager",
      problem: "Order ramai namun penanganan chat pertanyaan stok & klaim retur masih manual",
      signal_title: `Celah layanan pelanggan terdeteksi pada "${topicLabel}"`,
      signal_excerpt: `Ulasan pembeli memuji kualitas produk namun menyoroti kecepatan balas admin pada akhir pekan.`,
      score: 84,
      reason: "Brand dengan permintaan pasar terbukti sehingga ROI pemasangan AI CS/Automasi sangat jelas.",
      wa: `628561122${suffix}`,
      email: `partner@velvetbotanica${suffix}.id`,
      handle: `@velvetbotanica.${suffix}`,
    },
  ];

  return templates.map((t) => ({
    name: t.name,
    company: t.company,
    role: t.role,
    source: resolvedSource,
    city: cityMatch,
    signal_title: t.signal_title,
    signal_excerpt: t.signal_excerpt,
    signal_url:
      resolvedSource === "Google Maps"
        ? `https://maps.google.com/?q=${encodeURIComponent(t.company)}`
        : resolvedSource === "Threads"
        ? "https://www.threads.net/"
        : resolvedSource === "LinkedIn"
        ? "https://www.linkedin.com/feed/"
        : "https://google.com",
    website_url: "",
    detected_problem: t.problem,
    whatsapp: t.wa,
    email: t.email,
    social_handle: t.handle,
    fit_score: t.score,
    fit_reason: t.reason,
    status: t.score >= 85 ? "SIAP_KIRIM" : "BARU",
    draft_wa: `Halo ${t.name} / Tim ${t.company}, salam kenal! Saya sempat melihat profil bisnis Anda terkait ${topicLabel}. Terlihat ada peluang besar di bagian ${t.problem.toLowerCase()}. Saya sudah buatkan gambaran singkat 1 menit bagaimana sistem kami bisa bantu menanganinya otomatis — boleh saya kirimkan gratis buat referensi?`,
    draft_email: `Subjek: Ide cepat untuk ${t.company}\n\nHalo ${t.name},\n\nSaya melihat potensi besar pada ${t.company}, terutama untuk mengatasi tantangan: ${t.problem}.\n\nJika berkenan, saya bisa kirimkan demo singkat (1 menit) yang sudah disesuaikan dengan alur bisnis Anda — tanpa komitmen apa pun.\n\nSalam hangat,\n${icp.business_name}`,
    draft_reply: `Halo ${t.name}! Menarik banget bahasannya soal ${topicLabel}. Kalau butuh referensi demo sistem yang bisa langsung bantu handle otomatis, boleh saya kirimkan link contohnya?`,
    is_favorite: t.score >= 92,
    not_fit_reason: "",
  }));
}

export async function runRadarSearch(params: {
  prompt: string;
  source: LeadSource | "Semua";
  ownerId?: string;
}): Promise<{
  mode: "live" | "simulasi";
  leads: Lead[];
  totalFound: number;
  totalQualified: number;
  notice: string;
  telegramSent?: boolean;
}> {
  const ownerId = params.ownerId || "workspace-owner";
  const settings = getSettingsRaw(ownerId);
  const icp = getIcpProfile(ownerId);
  const negativeFeedback = getNotFitFeedback(5, ownerId);

  const hasSerper = Boolean(settings.serper_api_key);
  const hasGemini = Boolean(settings.gemini_api_key);

  // LIVE MODE when Serper API key is configured
  if (hasSerper) {
    const { candidates, resolvedSource } = await fetchFromSerper(
      settings.serper_api_key,
      params.prompt,
      params.source,
      ownerId
    );

    if (candidates.length === 0) {
      recordRadarRun(
        {
          prompt: params.prompt,
          source: resolvedSource,
          total_found: 0,
          total_qualified: 0,
          mode: "live",
        },
        ownerId
      );
      return {
        mode: "live",
        leads: [],
        totalFound: 0,
        totalQualified: 0,
        notice: "Pencarian live Serper tidak menemukan hasil yang cocok. Coba perluas kata kunci atau lokasi.",
      };
    }

    let scored: GeminiScoredItem[] = [];
    let modelUsed: string | null = null;
    if (hasGemini) {
      const resAi = await scoreWithGemini(
        settings.gemini_api_key,
        settings.gemini_model,
        icp,
        candidates,
        negativeFeedback
      );
      scored = resAi.items;
      modelUsed = resAi.modelUsed;
    }

    const savedLeads: Lead[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const ai = scored.find((s) => s.index === i);
      const fitScore = ai ? Math.max(0, Math.min(100, Math.round(ai.fit_score))) : c.website_url ? 78 : 86;

      if (fitScore < 65) continue;

      const problem =
        ai?.detected_problem ||
        (c.website_url
          ? "Potensi optimasi konversi website & kecepatan layanan chat AI"
          : "Belum mencantumkan website resmi pada profil publik");

      const lead = createLead(
        {
          ...c,
          detected_problem: problem,
          fit_score: fitScore,
          fit_reason:
            ai?.fit_reason ||
            `Ditemukan secara live via Serper (${resolvedSource}) dan cocok dengan kata kunci "${params.prompt}".`,
          status: fitScore >= 80 ? "SIAP_KIRIM" : "BARU",
          draft_wa:
            ai?.draft_wa ||
            `Halo ${c.name}, saya melihat profil ${c.company} di ${c.source}. Terlihat ada peluang bagus untuk membantu di bagian ${problem.toLowerCase()}. Boleh saya kirimkan demo singkat 1 menit sebagai gambaran gratis?`,
          draft_email:
            ai?.draft_email ||
            `Subjek: Ide untuk ${c.company}\n\nHalo Tim ${c.company},\n\nSaya melihat profil Anda di ${c.source} dan tertarik berbagi demo singkat untuk membantu ${problem.toLowerCase()}.\n\nSalam,\n${icp.business_name}`,
          draft_reply:
            ai?.draft_reply ||
            `Halo Tim ${c.company}, menarik sekali! Jika butuh demo sistem AI/website untuk mempercepat respon pelanggan, boleh saya kirimkan contoh singkatnya.`,
          is_favorite: fitScore >= 90,
          not_fit_reason: "",
        },
        ownerId
      );
      savedLeads.push(lead);
    }

    const qualifiedCount = savedLeads.filter((l) => l.fit_score >= 80).length;
    recordRadarRun(
      {
        prompt: params.prompt,
        source: resolvedSource,
        total_found: candidates.length,
        total_qualified: qualifiedCount,
        mode: "live",
      },
      ownerId
    );

    let telegramSent = false;
    if (
      settings.auto_telegram_digest &&
      settings.telegram_bot_token &&
      settings.telegram_chat_id &&
      qualifiedCount > 0
    ) {
      const tg = await sendTelegramDigest(
        savedLeads.filter((l) => l.fit_score >= 80),
        ownerId
      );
      telegramSent = tg.ok;
    }

    const baseNotice = modelUsed
      ? `Mode Live aktif (Serper + ${modelUsed}): ${candidates.length} kandidat dipindai, ${savedLeads.length} prospek disimpan.`
      : `Mode Live Serper aktif (Gemini sedang padat/belum diatur): ${savedLeads.length} prospek disimpan dengan skor heuristik.`;

    return {
      mode: "live",
      leads: savedLeads,
      totalFound: candidates.length,
      totalQualified: qualifiedCount,
      telegramSent,
      notice: telegramSent
        ? `${baseNotice} Ringkasan otomatis terkirim ke Telegram.`
        : baseNotice,
    };
  }

  // SIMULATION MODE (Rp0 without API keys yet)
  const simulated = generateSimulatedCandidates(params.prompt, params.source, icp);
  const savedLeads = simulated.map((item) => createLead(item, ownerId));
  const qualifiedCount = savedLeads.filter((l) => l.fit_score >= 80).length;

  recordRadarRun(
    {
      prompt: params.prompt,
      source: params.source,
      total_found: savedLeads.length,
      total_qualified: qualifiedCount,
      mode: "simulasi",
    },
    ownerId
  );

  return {
    mode: "simulasi",
    leads: savedLeads,
    totalFound: savedLeads.length,
    totalQualified: qualifiedCount,
    notice:
      "Berjalan dalam Mode Simulasi (karena Serper API Key belum diisi di Pengaturan). Masukkan API Key gratis untuk menarik data live asli.",
  };
}

export async function regenerateDraftsForLead(
  lead: Lead,
  tone: MessageTone,
  ownerId = "workspace-owner"
): Promise<{ draft_wa: string; draft_email: string; draft_reply: string; mode: "live" | "simulasi" }> {
  const settings = getSettingsRaw(ownerId);
  const icp = getIcpProfile(ownerId);

  if (settings.gemini_api_key) {
    const prompt = `Tulis ulang 3 variasi pesan outreach Bahasa Indonesia untuk calon klien ini dengan gaya bahasa "${tone}" (santai = ramah & akrab untuk WA, profesional = rapi & meyakinkan untuk B2B/email, singkat = maksimal 2-3 kalimat padat to-the-point).
Gunakan pendekatan VALUE-FIRST (singgung masalah spesifik mereka, tawarkan demo/audit mini gratis, hindari bahasa sales kaku).

Data Prospek:
- Nama: ${lead.name}
- Bisnis: ${lead.company} (${lead.city})
- Sumber: ${lead.source}
- Sinyal: ${lead.signal_title}
- Masalah Terdeteksi: ${lead.detected_problem}
- Jasa Pengguna: ${icp.service_offer} (${icp.business_name})

Balas dalam JSON murni: {"draft_wa": "...", "draft_email": "...", "draft_reply": "..."}`;

    const modelChain = Array.from(
      new Set([
        settings.gemini_model,
        "gemini-2.5-flash-lite",
        "gemini-3.5-flash-lite",
        "gemini-3.8-flash",
      ])
    );

    for (const candidateModel of modelChain) {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          candidateModel
        )}:generateContent`;

        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": settings.gemini_api_key,
          },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.7 },
          }),
          signal: AbortSignal.timeout(20000),
        });

        if (!res.ok) continue;
        const data = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const parsed = JSON.parse(text) as {
            draft_wa?: string;
            draft_email?: string;
            draft_reply?: string;
          };
          return {
            draft_wa: parsed.draft_wa || lead.draft_wa,
            draft_email: parsed.draft_email || lead.draft_email,
            draft_reply: parsed.draft_reply || lead.draft_reply,
            mode: "live",
          };
        }
      } catch {
        continue;
      }
    }
  }

  // Deterministic high-quality Indonesian tone variants for simulation mode
  if (tone === "singkat") {
    return {
      draft_wa: `Halo ${lead.name}, saya lihat ${lead.company} di ${lead.source} — kelihatan ada celah di ${lead.detected_problem.toLowerCase()}. Saya sudah siapkan demo 1 menit solusinya khusus buat tim Anda, boleh saya kirim link-nya? Gratis kok.`,
      draft_email: `Subjek: Demo 1 menit untuk ${lead.company}\n\nHalo ${lead.name},\n\nSingkat saja — saya melihat peluang membantu ${lead.company} mengatasi ${lead.detected_problem.toLowerCase()}. Boleh saya kirimkan video demo 1 menitnya?\n\nSalam,\n${icp.business_name}`,
      draft_reply: `Halo ${lead.name}! Kalau masih butuh bantuan soal ${lead.detected_problem.toLowerCase()}, saya ada demo singkat yang bisa langsung dicoba. Boleh saya kirim?`,
      mode: "simulasi",
    };
  }

  if (tone === "profesional") {
    return {
      draft_wa: `Selamat siang ${lead.name}, perkenalkan saya dari ${icp.business_name}. Kami memperhatikan profil ${lead.company} di ${lead.source} sangat potensial, namun terlihat tantangan pada ${lead.detected_problem.toLowerCase()}. Apabila berkenan, kami ingin mengirimkan pratinjau solusi 1 menit yang telah disesuaikan untuk ${lead.company} tanpa biaya apa pun.`,
      draft_email: `Subjek: Usulan Optimasi untuk ${lead.company}\n\nYth. ${lead.name},\n\nMelalui profil publik ${lead.company} di ${lead.source}, kami melihat peluang peningkatan efisiensi terkait ${lead.detected_problem.toLowerCase()}.\n\nTim ${icp.business_name} berfokus pada ${icp.service_offer}. Kami dapat menyiapkan simulasi singkat berdurasi 1 menit khusus untuk tim Anda sebagai bahan pertimbangan.\n\nHormat kami,\n${icp.business_name}`,
      draft_reply: `Terima kasih atas sharing-nya ${lead.name}. Apabila tim ${lead.company} sedang mengevaluasi solusi untuk ${lead.detected_problem.toLowerCase()}, kami terbuka untuk mengirimkan studi kasus & demo singkat.`,
      mode: "simulasi",
    };
  }

  return {
    draft_wa: `Halo ${lead.name}, salam kenal! Saya sempat mampir ke profil ${lead.company} di ${lead.source} — keren banget bisnisnya. Cuma saya lihat ada satu celah yang sayang banget dilewatkan: ${lead.detected_problem.toLowerCase()}. Saya sempat bikin contoh demo singkat 1 menit buat gambaran solusinya, boleh saya kirim ke sini? Gratis buat referensi aja.`,
    draft_email: `Subjek: Ide santai buat bantu ${lead.company}\n\nHalo ${lead.name},\n\nSaya sempat lihat ${lead.company} di ${lead.source} dan kepikiran ide simpel untuk bantu bereskan masalah ${lead.detected_problem.toLowerCase()}.\n\nKalau mau lihat demo singkat 1 menitnya, balas saja email ini ya.\n\nSalam hangat,\n${icp.business_name}`,
    draft_reply: `Halo ${lead.name}! Keren banget ${lead.company}. Kebetulan saya sering bantu bisnis serupa soal ${lead.detected_problem.toLowerCase()} — kalau mau lihat contoh demonya, kabari ya!`,
    mode: "simulasi",
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function sendTelegramDigest(
  leads: Lead[],
  ownerId = "workspace-owner"
): Promise<{ ok: boolean; message: string }> {
  const settings = getSettingsRaw(ownerId);
  if (!settings.telegram_bot_token || !settings.telegram_chat_id) {
    return {
      ok: false,
      message: "Token Bot Telegram atau Chat ID belum diisi di halaman Pengaturan.",
    };
  }

  const topLeads = leads
    .filter((l) => l.status !== "SKIP")
    .sort((a, b) => b.fit_score - a.fit_score)
    .slice(0, 5);

  if (topLeads.length === 0) {
    return {
      ok: false,
      message: "Belum ada prospek aktif untuk dikirim ke Telegram.",
    };
  }

  const lines = [
    `<b>📡 RadarLead AI — Ringkasan Prospek Prioritas</b>`,
    `Ditemukan ${topLeads.length} prospek terbaik siap tindak lanjut:\n`,
    ...topLeads.map((l, idx) => {
      const cleanWa = (l.whatsapp || "").replace(/\D/g, "");
      const waLink = cleanWa
        ? `https://wa.me/${cleanWa}?text=${encodeURIComponent(l.draft_wa)}`
        : l.signal_url || "https://radarlead-ai.cloud.run";
      return `${idx + 1}. <b>${escapeHtml(l.company)}</b> (${l.fit_score}% cocok • ${escapeHtml(l.source)})\n   Masalah: ${escapeHtml(l.detected_problem)}\n   👉 <a href="${escapeHtml(waLink)}">Buka Aksi WhatsApp / Sinyal</a>`;
    }),
  ];

  const url = `https://api.telegram.org/bot${settings.telegram_bot_token}/sendMessage`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: settings.telegram_chat_id,
      text: lines.join("\n"),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    const err = await res.text();
    return { ok: false, message: `Gagal kirim Telegram: ${err.slice(0, 140)}` };
  }

  return { ok: true, message: `Ringkasan ${topLeads.length} prospek terbaik berhasil dikirim ke Telegram!` };
}
