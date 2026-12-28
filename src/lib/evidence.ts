import { parse, type DefaultTreeAdapterMap } from "parse5";
import type { LeadSource } from "./types";

const hosts: Partial<Record<LeadSource, RegExp>> = {
  Threads: /^(www\.)?threads\.(com|net)$/,
  LinkedIn: /^([a-z]{2,3}\.)?linkedin\.com$/,
  X: /^(www\.)?(x|twitter)\.com$/,
  Instagram: /^(www\.)?instagram\.com$/,
  "E-Commerce": /^(www\.)?(shopee\.co\.id|tokopedia\.com)$/,
};

export function postUrl(raw: string, source: LeadSource) {
  try {
    const u = new URL(raw);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.port ||
      !hosts[source]?.test(u.hostname)
    )
      return "";
    const paths: Partial<Record<LeadSource, RegExp>> = {
      Threads: /^\/@[\w.]+\/post\/[\w-]+/,
      LinkedIn: /^\/(?:posts\/[\w%-]+|feed\/update\/urn:li:activity:\d+)/,
      X: /^\/\w+\/status\/\d+/,
      Instagram: /^\/(?:p|reel)\/[\w-]+/,
    };
    const match = paths[source]?.exec(u.pathname);
    if (paths[source] && !match) return "";
    return u.origin + (match?.[0] || u.pathname);
  } catch {
    return "";
  }
}

export function classify(text: string) {
  if (
    /\b(?:closed|position filled|no longer (?:looking|hiring)|sudah (?:dapat|ketemu|tutup|ada vendor)|ditutup|proyek selesai|tidak (?:lagi )?(?:butuh|mencari)|lowongan ditutup)\b/i.test(
      text,
    )
  )
    return "Ditutup";
  if (
    /\b(?:kami (?:menyediakan|menawarkan|melayani)|saya (?:bisa|siap) bantu|open jasa|jasa kami|we (?:build|offer|provide)|i can help|order sekarang|cek portofolio saya|jasa pembuatan website mulai)\b/i.test(
      text,
    )
  )
    return "Penawaran";
  return "";
}

export function rupiah(text: string) {
  const m = text.match(
    /(?:budget|anggaran|dana)\s*(?:sekitar|maksimal|max|mulai)?\s*[:=.-]?\s*(rp\.?|idr)?\s*(\d[\d.,]*)\s*(juta|jt|ribu|rb|k|miliar)?\b/i,
  );
  if (!m || (!m[1] && !m[3])) return 0;
  const unit = m[3]?.toLowerCase();
  const n = Number(
    m[2].replace(/[.,](?=\d{3}(?:\D|$))/g, "").replace(",", "."),
  );
  const amount = Math.round(
    n *
      (unit === "miliar" ? 1e9 : unit?.startsWith("j") ? 1e6 : unit ? 1000 : 1),
  );
  return Number.isSafeInteger(amount) && amount > 0 ? amount : 0;
}

export function parsePost(html: string) {
  let description = "",
    date = "",
    full = "",
    fallback = "";
  function visit(node: DefaultTreeAdapterMap["node"]) {
    if ("tagName" in node) {
      const attr = (name: string) =>
        node.attrs.find((x) => x.name === name)?.value || "";
      const key = attr("property") || attr("name");
      if (node.tagName === "meta") {
        if (key === "og:description") description = attr("content");
        if (key === "description") fallback = attr("content");
        if (key === "article:published_time") date = attr("content");
      }
      if (node.tagName === "script" && attr("type") === "application/ld+json") {
        const child = node.childNodes[0];
        try {
          const json = JSON.parse(child && "value" in child ? child.value : "");
          const items = Array.isArray(json) ? json : json?.["@graph"] || [json];
          for (const p of items) {
            if (
              ![
                "SocialMediaPosting",
                "DiscussionForumPosting",
                "Article",
              ].includes(p?.["@type"])
            )
              continue;
            const body = p.articleBody || p.text;
            if (typeof body === "string" && body.length > full.length)
              full = body;
            if (typeof p.datePublished === "string") date = p.datePublished;
          }
        } catch {
          /* Dynamic pages may omit structured content. */
        }
      }
    }
    if ("childNodes" in node) node.childNodes.forEach(visit);
  }
  visit(parse(html));
  const body = (full || description || fallback)
    .split(/ \| \d+ comments on LinkedIn/i)[0]
    .replace(/\s+/g, " ")
    .trim();
  return {
    body:
      body.length >= 20 &&
      !/sign in to linkedin|log in to|million\+ members|login • instagram|see posts from/i.test(
        body,
      )
        ? body.slice(0, 3200)
        : "",
    date,
  };
}

export async function readPublicPost(url: string, source: LeadSource) {
  const target = postUrl(url, source);
  if (!target || source === "E-Commerce") return null;
  try {
    const r = await fetch(target, {
      redirect: "error",
      signal: AbortSignal.timeout(4500),
      headers: { Accept: "text/html" },
    });
    if (
      !r.ok ||
      !r.headers.get("content-type")?.includes("text/html") ||
      !r.body
    )
      return null;
    const reader = r.body.getReader(),
      decoder = new TextDecoder();
    let html = "",
      bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 1500000) {
        await reader.cancel();
        break;
      }
      html += decoder.decode(value, { stream: true });
    }
    const parsed = parsePost(html);
    return parsed.body ? parsed : null;
  } catch {
    return null;
  }
}

export function publication(raw: string, url: string, now = Date.now()) {
  const rel = raw
    .trim()
    .match(
      /^(\d+)\s+(menit|jam|hari|minggu|minutes?|hours?|days?|weeks?)\s+(lalu|ago)$/i,
    );
  let time = rel
    ? now -
      Number(rel[1]) *
        (/^(menit|min)/i.test(rel[2])
          ? 60000
          : /^(jam|hour)/i.test(rel[2])
            ? 3600000
            : /^(minggu|week)/i.test(rel[2])
              ? 604800000
              : 86400000)
    : /\d{4}/.test(raw)
      ? Date.parse(raw)
      : NaN;
  const id = url.match(/\/status\/(\d{18,20})|activity-(\d{18,20})/);
  if (!Number.isFinite(time) && id)
    time =
      Number(BigInt(id[1] || id[2]) >> BigInt(22)) +
      (id[1] ? 1288834974657 : 0);
  return Number.isFinite(time) && time <= now && time > 0
    ? new Date(time).toISOString()
    : "";
}
