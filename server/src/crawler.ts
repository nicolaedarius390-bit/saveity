import * as cheerio from "cheerio";
import type { SourceFormat, SourceSeed } from "./types.js";

// Crawler: găsește UNDE sunt listele. Nu extrage date (asta face extract/).

const USER_AGENT = "RoyaltyRadarBot/0.1 (hackathon prototype; respects robots.txt)";
const DELAY_MS = 800;
const MAX_DEPTH = 2;
const MAX_PAGES = 40;

export interface Candidate {
  seedId: string;
  url: string;
  /** null: link de descărcare fără extensie; formatul se află după descărcare (sniffFormat). */
  format: SourceFormat | null;
  linkText: string;
  foundOn: string;
  /** Luna publicării scrisă pe pagină deasupra linkului („Iunie 2026” → 2026-06-01). */
  publishedAt?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const MONTHS = ["ianuarie", "februarie", "martie", "aprilie", "mai", "iunie", "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie"];

/** Prima dată „ZZ.LL.AAAA” dintr-un text („26.08.2026  T2  2026  RADIO-TV” → „2026-08-26”). */
export function dayDate(text: string): string | undefined {
  // fără \b: celulele de tabel se lipesc în text („26.08.2026T22026”)
  const m = text.match(/(?<!\d)(\d{1,2})\.(\d{1,2})\.(20\d{2})(?!\d)/);
  if (!m) return undefined;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), m[3]];
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return undefined;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** „Iunie 2026” → „2026-06-01”; altceva → undefined. */
export function monthHeading(text: string): string | undefined {
  const m = text.trim().toLowerCase().match(/^([a-zăîâșşțţ]+)\s+(20\d{2})$/);
  if (!m) return undefined;
  const i = MONTHS.indexOf(m[1]);
  return i < 0 ? undefined : `${m[2]}-${String(i + 1).padStart(2, "0")}-01`;
}

/** Formatul real al unui fișier descărcat, după primii octeți. */
export function sniffFormat(buf: Buffer): SourceFormat {
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (buf[0] === 0x50 && buf[1] === 0x4b) return "xlsx";
  if (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) throw new Error("fișier Excel vechi (.xls), nesuportat");
  const head = buf.subarray(0, 512).toString("utf8").toLowerCase();
  return head.includes("<html") || head.includes("<!doctype html") ? "html" : "csv";
}

function formatOf(url: string): SourceFormat | null {
  const p = url.toLowerCase().split("?")[0];
  if (p.endsWith(".pdf")) return "pdf";
  if (p.endsWith(".xlsx") || p.endsWith(".xls")) return "xlsx";
  if (p.endsWith(".csv")) return "csv";
  return null;
}

async function disallowedPaths(origin: string): Promise<string[]> {
  try {
    const res = await fetch(`${origin}/robots.txt`, { headers: { "user-agent": USER_AGENT } });
    if (!res.ok) return [];
    const lines = (await res.text()).split(/\r?\n/);
    const out: string[] = [];
    let applies = false;
    for (const line of lines) {
      const [k, ...rest] = line.split(":");
      const v = rest.join(":").trim();
      if (/^user-agent$/i.test(k.trim())) applies = v === "*";
      else if (applies && /^disallow$/i.test(k.trim()) && v) out.push(v);
    }
    return out;
  } catch {
    return [];
  }
}

/** „Wed, 26 Aug 2026 11:02:25 GMT” → „2026-08-26”; altceva → undefined. */
export function lastModifiedDate(header: string | null | undefined): string | undefined {
  if (!header) return undefined;
  const d = new Date(header);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString().slice(0, 10);
}

/** Câte linkuri fără dată primesc data din `Last-Modified` (o cerere HEAD fiecare, cu pauză). */
const MAX_HEAD = 30;

function matchesKeywords(text: string, keywords: string[]): boolean {
  const t = text.toLowerCase();
  return keywords.some((k) => t.includes(k.toLowerCase()));
}

export async function crawl(seed: SourceSeed, log: (msg: string) => void): Promise<Candidate[]> {
  const candidates = new Map<string, Candidate>();
  const visited = new Set<string>();
  const host = new URL(seed.startUrls[0]).host;
  const origin = new URL(seed.startUrls[0]).origin;
  const disallow = await disallowedPaths(origin);
  const queue: { url: string; depth: number }[] = seed.startUrls.map((url) => ({ url, depth: 0 }));

  while (queue.length > 0 && visited.size < MAX_PAGES) {
    const { url, depth } = queue.shift()!;
    if (visited.has(url)) continue;
    const u = new URL(url);
    if (u.host !== host || disallow.some((d) => u.pathname.startsWith(d))) continue;
    visited.add(url);

    log(`${seed.ogc}: citesc ${u.pathname}`);
    let html: string;
    try {
      const res = await fetch(url, { headers: { "user-agent": USER_AGENT } });
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) continue;
      html = await res.text();
    } catch (e) {
      log(`${seed.ogc}: eroare la ${u.pathname}: ${(e as Error).message}`);
      continue;
    }

    const $ = cheerio.load(html);
    const docPattern = seed.documentLinkPattern ? new RegExp(seed.documentLinkPattern, "i") : null;
    let month: string | undefined;
    let found = 0;
    // În ordinea din document: titlurile de lună („Iunie 2026”) datează linkurile de sub ele.
    $("strong, b, h2, h3, h4, a[href]").each((_, el) => {
      if (el.tagName !== "a") {
        month = monthHeading($(el).text()) ?? month;
        return;
      }
      const href = $(el).attr("href");
      if (!href) return;
      let abs: string;
      try {
        abs = new URL(href, url).toString();
      } catch {
        return;
      }
      const text = $(el).text().trim();
      // Un link fără text (o imagine, ca pe CREDIDAM) nu e o listă afișată; ar lua și data paragrafului vecin.
      if (docPattern?.test(abs) && !text) return;
      if (docPattern?.test(abs)) {
        if (!candidates.has(abs)) {
          // Data: titlul de lună de deasupra (UCMR-ADA) sau data din rândul/paragraful linkului (UPFR, CREDIDAM).
          const near = dayDate($(el).closest("tr, li, p").text()) ?? dayDate($(el).parent().parent().text().slice(0, 400));
          candidates.set(abs, { seedId: seed.id, url: abs, format: null, linkText: text, foundOn: url, publishedAt: month ?? near });
          found++;
        }
        return;
      }
      // Sursă cu tipar de linkuri: listele sunt exact acelea, pe paginile de start. Nu căutăm altele și nu ne plimbăm pe site
      // (pe UPFR, „fonograme” ar duce și la listele „alocate”, care nu sunt de neidentificate).
      if (docPattern) return;
      const context = `${text} ${$(el).parent().text().slice(0, 200)} ${abs}`;
      const fmt = formatOf(abs);
      if (fmt && matchesKeywords(context, seed.keywords)) {
        if (!candidates.has(abs)) {
          candidates.set(abs, { seedId: seed.id, url: abs, format: fmt, linkText: text, foundOn: url });
          log(`${seed.ogc}: găsit ${fmt.toUpperCase()} „${text || abs}”`);
        }
      } else if (!fmt && depth < MAX_DEPTH && new URL(abs).host === host && matchesKeywords(context, seed.keywords)) {
        queue.push({ url: abs.split("#")[0], depth: depth + 1 });
      }
    });
    if (found > 0) log(`${seed.ogc}: găsit ${found} linkuri de descărcare pe ${u.pathname}`);

    // Tabelele HTML de pe pagină pot fi ele însele lista.
    if ($("table").length > 0 && matchesKeywords($("body").text().slice(0, 5000), seed.keywords)) {
      candidates.set(url, { seedId: seed.id, url, format: "html", linkText: $("title").text(), foundOn: url });
    }
    await sleep(DELAY_MS);
  }

  // F4.E: unde pagina nu scrie luna (UPFR, CREDIDAM), data publicării vine din `Last-Modified` al fișierului.
  // Doar dacă site-ul nu datează deloc linkurile: la UCMR-ADA (titluri de lună) nu facem sute de cereri HEAD.
  const all = [...candidates.values()];
  const undated = all.filter((c) => !c.publishedAt && c.format !== "html");
  if (undated.length > 0 && !all.some((c) => c.publishedAt)) {
    let dated = 0;
    for (const c of undated.slice(0, MAX_HEAD)) {
      try {
        const res = await fetch(c.url, { method: "HEAD", headers: { "user-agent": USER_AGENT } });
        c.publishedAt = res.ok ? lastModifiedDate(res.headers.get("last-modified")) : undefined;
        if (c.publishedAt) dated++;
      } catch {
        // fără dată: termenul apare ca „lipsește data publicării”
      }
      await sleep(DELAY_MS);
    }
    log(`${seed.ogc}: data publicării din Last-Modified pentru ${dated} din ${undated.length} fișiere`);
  }
  return all;
}

/**
 * Descarcă un document, cu reîncercări. Listele UCMR-ADA au zeci de MB și vin încet (33 MB în ~1 min), iar conexiunea
 * se rupe uneori la mijloc („terminated”). Serverul nu acceptă Range (răspunde 200 cu tot fișierul), deci la o rupere
 * reluăm descărcarea de la capăt. Un fișier mai scurt decât Content-Length e tot o rupere.
 */
export async function download(
  url: string,
  opts: { tries?: number; timeoutMs?: number; maxBytes?: number; retryDelayMs?: number; onRetry?: (msg: string) => void; fetchImpl?: typeof fetch } = {},
): Promise<Buffer & { lastModified?: string }> {
  const { tries = 3, timeoutMs = 180_000, maxBytes = 80 * 1024 * 1024, retryDelayMs = 2000, onRetry, fetchImpl = fetch } = opts;
  let last: Error = new Error("nicio încercare");
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const res = await fetchImpl(url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} la ${url}`);
        // 4xx nu se repară încercând din nou
        if (res.status >= 400 && res.status < 500) throw Object.assign(err, { permanent: true });
        throw err;
      }
      const declared = Number(res.headers.get("content-length") ?? NaN);
      if (declared > maxBytes) throw Object.assign(new Error(`fișier prea mare (${Math.round(declared / 1048576)} MB)`), { permanent: true });
      const buf = Buffer.from(await res.arrayBuffer());
      if (Number.isFinite(declared) && buf.length < declared) {
        throw new Error(`descărcare incompletă (${buf.length} din ${declared} octeți)`);
      }
      // F4.E: data fișierului de pe server, ca rezervă pentru data publicării când pagina nu o scrie.
      return Object.assign(buf, { lastModified: lastModifiedDate(res.headers.get("last-modified")) });
    } catch (e) {
      last = e as Error;
      if ((e as { permanent?: boolean }).permanent || attempt === tries) break;
      const why = last.name === "TimeoutError" ? `nu a terminat în ${timeoutMs / 1000} s` : last.message;
      onRetry?.(`încercarea ${attempt} din ${tries} a eșuat (${why}); reîncerc`);
      await sleep(retryDelayMs * attempt);
    }
  }
  throw last;
}
