import { useState, useEffect, useRef, useCallback } from "react";
import {
  ArrowRight,
  Radar,
  Bell,
  Bookmark,
  ExternalLink,
  Sparkles,
  Settings2,
  Check,
  Search,
  CalendarClock,
} from "lucide-react";
import { auth, authFetch } from "@/lib/firebase-client";
import type {
  AppSettings,
  Lead,
  LeadSource,
  LeadStatus,
  RadarRun,
} from "@/lib/types";
export type Page =
  | "home"
  | "search"
  | "hot"
  | "pipeline"
  | "guide"
  | "leads"
  | "overview"
  | "queue"
  | "icp"
  | "settings"
  | "history";
const sources: LeadSource[] = [
  "Threads",
  "X",
  "LinkedIn",
  "Instagram",
  "Google Maps",
  "E-Commerce",
];
const presets = [
  "Website",
  "AI Customer Service",
  "Otomasi",
  "E-Commerce",
  "Landing Page",
];
const stages: Record<LeadStatus, string> = {
  BARU: "Baru",
  SIAP_KIRIM: "Siap kirim",
  DIKONTAK: "Dikontak",
  DIBALAS: "Dibalas",
  MEETING: "Meeting",
  CLOSING: "Closing",
  SKIP: "Lewati",
};
const initial = {
  topic: "Website",
  query: "",
  global: false,
  days: 0,
  minScore: 0,
  minBudget: 0,
  channels: sources.slice(0, 3),
};
type SearchPlan = typeof initial;
const money = (n: number) => "Rp" + n.toLocaleString("id-ID");
const day = () => new Date().toLocaleDateString("sv-SE");
export const isDue = (l: Lead) =>
  !!l.follow_up &&
  l.follow_up <= day() &&
  !["SKIP", "CLOSING"].includes(l.status);
function promptFor(p: SearchPlan, source: LeadSource) {
  const topic = p.global && p.topic === "Otomasi" ? "automation" : p.topic;
  return (
    p.query.trim() ||
    (source === "Google Maps"
      ? topic
      : (p.global
          ? '("looking for" OR "need" OR "seeking") '
          : '("butuh" OR "cari" OR "rekomendasi") ') + topic)
  );
}
export function Workspace({
  page,
  go,
  leads,
  runs,
  settings,
  uid,
  name,
  open,
  refresh,
  toast,
}: {
  page: Page;
  go: (p: Page) => void;
  leads: Lead[];
  runs: RadarRun[];
  settings: AppSettings;
  uid: string;
  name: string;
  open: (l: Lead) => void;
  refresh: () => Promise<void>;
  toast: (s: string) => void;
}) {
  const [plan, set] = useState(initial),
    [busy, show] = useState(""),
    [summary, report] = useState(""),
    [ids, results] = useState<string[]>([]),
    [time, clock] = useState("09:00");
  const key = "radar:daily:" + uid;
  const [schedule, saved] = useState<string>(
    () => localStorage.getItem(key) || "",
  );
  const lock = useRef(false);
  const remaining = Math.max(0, settings.serper_limit - settings.serper_used);
  const ready = settings.has_serper_key && settings.has_gemini_key;
  const run = useCallback(
    async (p: SearchPlan, scheduled = false) => {
      if (lock.current || !p.channels.length || auth.currentUser?.uid !== uid)
        return;
      if (!ready || remaining < p.channels.length) {
        report(
          "Periksa kedua kunci API dan sisa batas Serper di Pengaturan API.",
        );
        return;
      }
      lock.current = true;
      report("");
      results([]);
      const found: Lead[] = [],
        notes: string[] = [];
      try {
        for (const [i, source] of p.channels.entries()) {
          if (auth.currentUser?.uid !== uid) break;
          show(
            "Memeriksa " + source + " · " + (i + 1) + " / " + p.channels.length,
          );
          try {
            const r = await authFetch("/api/radar/run", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ...p,
                source,
                prompt: promptFor(p, source),
                scheduled,
              }),
            });
            const data = await r.json();
            if (!r.ok) {
              notes.push(source + " · " + data.error);
              break;
            }
            found.push(...data.leads);
            notes.push(
              source +
                " · " +
                data.leads.length +
                (data.notice && /gagal|tidak tersedia|kuota/i.test(data.notice)
                  ? " " + data.notice
                  : ""),
            );
          } catch {
            notes.push(source + " gagal terhubung");
            break;
          }
        }
        results(found.map((l) => l.id));
        report(
          notes.join("   /   ") +
            " — " +
            found.length +
            " hasil masuk CRM. " +
            (found.length ? "" : "Coba perluas filter atau ubah kata kunci."),
        );
        await refresh();
        if (scheduled)
          toast(
            "Pencarian harian selesai. Buka Cari Klien untuk melihat hasil.",
          );
      } catch {
        toast("Muat ulang untuk menyinkronkan data.");
      } finally {
        show("");
        lock.current = false;
      }
    },
    [uid, ready, remaining, refresh, toast],
  );
  useEffect(() => {
    if (!schedule || !ready) return;
    function check() {
      if (lock.current || !navigator.onLine || !navigator.locks) return;
      void navigator.locks.request(key, async () => {
        const raw = localStorage.getItem(key);
        if (!raw || lock.current) return;
        const job = JSON.parse(raw);
        if (
          Date.now() < job.next ||
          localStorage.getItem(key + ":last") === day() ||
          remaining < job.plan.channels.length
        )
          return;
        localStorage.setItem(key + ":last", day());
        const next = new Date(day() + "T" + job.time);
        next.setDate(next.getDate() + 1);
        job.next = +next;
        localStorage.setItem(key, JSON.stringify(job));
        saved(JSON.stringify(job));
        await run(job.plan, true);
      });
    }
    check();
    const timer = setInterval(check, 60000);
    return () => clearInterval(timer);
  }, [key, schedule, ready, remaining, run]);
  function toggle() {
    if (schedule) {
      localStorage.removeItem(key);
      saved("");
      return;
    }
    if (
      !navigator.locks ||
      !ready ||
      remaining < plan.channels.length ||
      !time ||
      !plan.channels.length ||
      plan.channels.length > 3
    )
      return toast(
        "Gunakan browser modern, kedua API, dan 1–3 kanal sesuai sisa batas.",
      );
    const next = new Date(day() + "T" + time);
    if (+next <= Date.now() || localStorage.getItem(key + ":last") === day())
      next.setDate(next.getDate() + 1);
    const raw = JSON.stringify({ next: +next, time, plan });
    localStorage.setItem(key, raw);
    saved(raw);
  }
  async function patch(l: Lead, fields: Partial<Lead>) {
    try {
      const r = await authFetch("/api/leads/" + l.id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      if (!r.ok) throw Error();
      await refresh();
    } catch {
      toast("Gagal menyimpan perubahan.");
    }
  }
  const sorted = [...leads].sort((a, b) => b.fit_score - a.fit_score);
  const hot = sorted.filter(
    (l) => l.fit_score >= 85 && ["BARU", "SIAP_KIRIM"].includes(l.status),
  );
  const due = sorted.filter(isDue),
    won = leads.filter((l) => l.status === "CLOSING");
  const revenue = won.reduce((sum, l) => sum + (l.deal_value || 0), 0);
  function cards(rows: Lead[]) {
    return (
      <div className="rcards">
        {rows.map((l) => (
          <article key={l.id}>
            <div className="rline">
              <small>
                {l.source} ·{" "}
                {l.published_at
                  ? new Date(l.published_at).toLocaleDateString("id-ID")
                  : "Tanggal belum diketahui"}
              </small>
              <b className={l.fit_score >= 85 ? "good" : "score"}>
                {l.fit_score || "—"} / 100
              </b>
            </div>
            <h3>{l.company}</h3>
            <p>{l.signal_excerpt || l.signal_title}</p>
            <small>
              {l.evidence_kind || "Cek sumber"} ·{" "}
              {l.budget_idr ? money(l.budget_idr) : "Anggaran belum diketahui"}
              {l.follow_up ? " · Tindak lanjut " + l.follow_up : ""}
            </small>
            <details>
              <summary>Alasan skor</summary>
              {l.fit_reason}
            </details>
            <div className="rrow">
              <button className="ai" onClick={() => open(l)}>
                <Sparkles /> Pesan AI
              </button>
              {/^https?:\/\//i.test(l.signal_url) && (
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={l.signal_url}
                >
                  Buka sumber <ExternalLink />
                </a>
              )}
              <button
                aria-label="Favorit"
                aria-pressed={l.is_favorite}
                onClick={() => patch(l, { is_favorite: !l.is_favorite })}
              >
                <Bookmark />
              </button>
            </div>
          </article>
        ))}
      </div>
    );
  }
  if (
    ![
      "home",
      "search",
      "hot",
      "pipeline",
      "guide",
      "history",
      "overview",
    ].includes(page)
  )
    return null;
  const home = page === "home",
    search = page === "search";
  const job = schedule ? JSON.parse(schedule) : null;
  return (
    <section className="rw">
      {home && (
        <div className="rline">
          <div>
            <h2>Halo, {name.split(" ")[0]}.</h2>
            <p>
              {due.length
                ? due.length + " klien perlu ditindaklanjuti hari ini."
                : "Temukan orang yang sedang mencari layanan Anda."}
            </p>
          </div>
          <button onClick={() => go("guide")}>
            Cara kerja <ArrowRight />
          </button>
        </div>
      )}
      {(home || search) && (
        <div className="composer">
          <div className="orbit" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          <div className="rrow steps">
            {(["search", "hot", "queue"] as Page[]).map((p, i) => (
              <button key={p} onClick={() => go(p)}>
                <b>{i + 1}</b>
                {["Cari klien", "Tinjau", "Hubungi"][i]}
              </button>
            ))}
          </div>
          <h2>Layanan apa yang ingin Anda tawarkan?</h2>
          <div className="rrow">
            {presets.map((t) => (
              <button
                key={t}
                aria-pressed={plan.topic === t && !plan.query}
                onClick={() => set({ ...plan, topic: t, query: "" })}
              >
                {t}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              go("search");
              void run(plan);
            }}
          >
            <Search />
            <input
              aria-label="Kata kunci khusus menggantikan preset"
              value={plan.query}
              placeholder={promptFor(plan, plan.channels[0])}
              onChange={(e) => set({ ...plan, query: e.target.value })}
            />
            <button
              className="primary"
              disabled={!!busy || !plan.channels.length}
            >
              <Radar />
              {busy || "Cari klien"}
            </button>
          </form>
          <div className="rrow">
            {sources.map((s) => (
              <button
                key={s}
                aria-pressed={plan.channels.includes(s)}
                onClick={() =>
                  set({
                    ...plan,
                    channels: plan.channels.includes(s)
                      ? plan.channels.filter((v) => v !== s)
                      : [...plan.channels, s],
                  })
                }
              >
                {plan.channels.includes(s) && <Check />}
                {s}
              </button>
            ))}
          </div>
          <details open={search}>
            <summary>
              <Settings2 /> Filter dan jadwal · {plan.channels.length}{" "}
              permintaan per pencarian
            </summary>
            <div className="rrow">
              <label>
                Pasar
                <select
                  value={Number(plan.global)}
                  onChange={(e) => set({ ...plan, global: !!+e.target.value })}
                >
                  <option value="0">Indonesia</option>
                  <option value="1">Internasional (EN · AS)</option>
                </select>
              </label>
              <label>
                Usia postingan
                <select
                  value={plan.days}
                  onChange={(e) => set({ ...plan, days: +e.target.value })}
                >
                  {[0, 1, 7, 30].map((n) => (
                    <option key={n} value={n}>
                      {n === 0
                        ? "Semua waktu"
                        : n === 1
                          ? "24 jam"
                          : n + " hari"}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Skor minimum
                <select
                  value={plan.minScore}
                  onChange={(e) => set({ ...plan, minScore: +e.target.value })}
                >
                  {[0, 50, 70, 85, 90].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label>
                Anggaran min. (Rp)
                <input
                  type="number"
                  min={0}
                  value={plan.minBudget || ""}
                  placeholder="0"
                  onChange={(e) =>
                    set({
                      ...plan,
                      minBudget: Math.max(0, Math.floor(+e.target.value)),
                    })
                  }
                />
              </label>
            </div>
            <p>
              Usia berlaku untuk postingan bertanggal, kecuali Maps. Kata kunci
              khusus menggantikan preset. Hasil yang lolos filter otomatis masuk
              CRM.
            </p>
            <div className="rrow">
              <CalendarClock />
              {job ? (
                <span>
                  {job.time} · {job.plan.channels.join(", ")} ·{" "}
                  {job.plan.query || job.plan.topic}
                </span>
              ) : (
                <input
                  aria-label="Jam lokal"
                  type="time"
                  value={time}
                  onChange={(e) => clock(e.target.value)}
                />
              )}
              <button onClick={toggle}>
                {job ? "Hentikan jadwal" : "Jadwalkan setiap hari"}
              </button>
            </div>
            <small>
              Maksimal 3 kanal sekali sehari di browser ini saat login. Jadwal
              terlewat dijalankan sekali saat dibuka. Sisa batas aplikasi{" "}
              {remaining}, kuota penyedia bisa berbeda.
            </small>
          </details>
          <div role="status">{busy || summary}</div>
          {!ready && (
            <button onClick={() => go("settings")}>
              Periksa Gemini dan Serper <ArrowRight />
            </button>
          )}
        </div>
      )}
      {search && cards(sorted.filter((l) => ids.includes(l.id)))}
      {(home || page === "overview") && (
        <div className="rkpi">
          {(
            [
              ["Prospek CRM", leads.length, "leads"],
              ["Prioritas 85+", hot.length, "hot"],
              ["Tindak lanjut", due.length, "pipeline"],
              ["Nilai closing", money(revenue), "pipeline"],
            ] as const
          ).map(([label, value, p]) => (
            <button key={label} onClick={() => go(p)}>
              <small>{label} ↗</small>
              <strong>{value}</strong>
            </button>
          ))}
        </div>
      )}
      {(home || page === "hot") && (
        <>
          <div className="rline">
            <h3>Prioritas 85+ · Belum dihubungi</h3>
            <button onClick={() => go(home && hot.length ? "hot" : "leads")}>
              {home && hot.length ? "Lihat semua" : "Buka CRM"} <ArrowRight />
            </button>
          </div>
          {!hot.length && (
            <div className="empty">
              <Radar />
              <h3>Belum ada prospek baru dengan skor 85+</h3>
              <p>
                Periksa cuplikan di CRM atau coba pencarian lain. Skor tinggi
                tetap perlu diperiksa di sumber asli.
              </p>
              <button onClick={() => go("search")}>Atur pencarian</button>
            </div>
          )}
          {cards(home ? hot.slice(0, 4) : hot)}
        </>
      )}
      {(home || page === "pipeline") && due.length > 0 && (
        <>
          <h3>
            <Bell /> Perlu ditindaklanjuti
          </h3>
          {cards(due)}
        </>
      )}
      {page === "pipeline" && (
        <>
          <h2>
            {money(revenue)} · {won.length} closing
          </h2>
          <p>
            Seret kartu atau pilih tahap. Klik nama untuk mengatur tanggal dan
            nilai transaksi.
          </p>
          <div className="rboard">
            {(Object.keys(stages) as LeadStatus[]).map((s) => {
              const rows = leads.filter((l) => l.status === s);
              return (
                <section
                  key={s}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const l = leads.find(
                      (v) => v.id === e.dataTransfer.getData("text/plain"),
                    );
                    if (l) void patch(l, { status: s });
                  }}
                >
                  <h3>
                    {stages[s]} · {rows.length}
                  </h3>
                  {rows.map((l) => (
                    <article
                      key={l.id}
                      draggable
                      onDragStart={(e) =>
                        e.dataTransfer.setData("text/plain", l.id)
                      }
                    >
                      <button onClick={() => open(l)}>{l.company}</button>
                      <small>
                        {l.source} · {l.fit_score}/100 ·{" "}
                        {money(l.deal_value || 0)}
                      </small>
                      <select
                        aria-label={"Tahap " + l.company}
                        value={s}
                        onChange={(e) =>
                          patch(l, { status: e.target.value as LeadStatus })
                        }
                      >
                        {Object.entries(stages).map(([id, label]) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </article>
                  ))}
                </section>
              );
            })}
          </div>
        </>
      )}
      {page === "history" && (
        <>
          <h2>Riwayat pencarian</h2>
          {!runs.length && <p>Belum ada pencarian.</p>}
          {runs.map((r) => (
            <article key={r.id}>
              <small>
                {new Date(r.created_at).toLocaleString("id-ID")} · {r.source}
              </small>
              <h3>{r.prompt}</h3>
              {r.total_found} ditemukan · {r.total_qualified} layak (70+)
            </article>
          ))}
        </>
      )}
      {page === "guide" && (
        <>
          <h2>Dari pencarian sampai closing</h2>
          {(
            [
              [
                "icp",
                "Lengkapi profil",
                "Isi layanan dan tautan HTTPS portofolio Anda. Buat ulang draf lama agar memakai profil terkini.",
              ],
              [
                "search",
                "Cari klien",
                "Pilih layanan dan kanal. Serper mencari hasil publik terindeks. Pilih skor 0 untuk meninjau semua kandidat yang lolos penyaringan.",
              ],
              [
                "leads",
                "Tinjau bukti",
                "Gemini menilai niat 30, kecocokan 25, masalah 20, anggaran 10, kebaruan 10 dan kontak 5. Cuplikan saja maksimal 69. Periksa tanggal dan apakah permintaan masih terbuka.",
              ],
              [
                "queue",
                "Hubungi sendiri",
                "Buka pesan, tinjau portofolio dan sesuaikan sapaan. Kirim sendiri, lalu ubah status ke Dikontak.",
              ],
              [
                "pipeline",
                "Tindak lanjuti",
                "Catat jadwal dan nilai transaksi. Hanya tahap Closing dihitung dalam nilai closing.",
              ],
            ] as const
          ).map(([p, title, desc], i) => (
            <article key={p}>
              <h3>
                {i + 1}. {title}
              </h3>
              <p>{desc}</p>
              <button onClick={() => go(p)}>
                Buka <ArrowRight />
              </button>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
