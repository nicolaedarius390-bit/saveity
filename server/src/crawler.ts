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
  format: SourceFormat;
  linkText: string;
  foundOn: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
    $("a[href]").each((_, el) => {
      const href = $(el).attr("href");
      if (!href) return;
      let abs: string;
      try {
        abs = new URL(href, url).toString();
      } catch {
        return;
      }
      const text = $(el).text().trim();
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

    // Tabelele HTML de pe pagină pot fi ele însele lista.
    if ($("table").length > 0 && matchesKeywords($("body").text().slice(0, 5000), seed.keywords)) {
      candidates.set(url, { seedId: seed.id, url, format: "html", linkText: $("title").text(), foundOn: url });
    }
    await sleep(DELAY_MS);
  }
  return [...candidates.values()];
}

export async function download(url: string): Promise<Buffer> {
  const res = await fetch(url, { headers: { "user-agent": USER_AGENT } });
  if (!res.ok) throw new Error(`HTTP ${res.status} la ${url}`);
  return Buffer.from(await res.arrayBuffer());
}
