import { orgSetting, readJson } from "./store.js";
import type { Deadline, DeadlineRule, Estimate, Track, UnidentifiedRow } from "./types.js";

export interface Assumptions {
  currency: string;
  /** Sumă estimată pe oră de difuzare, pe OGC. IPOTEZĂ, afișată și editabilă în UI. */
  perHour: Record<string, number>;
  /** Sumă estimată pe difuzare, pe OGC. IPOTEZĂ. */
  perPlay: Record<string, number>;
  /** F7.C: tariful pe oră pentru TV/cablu, separat de radio; lipsă = cel de radio. IPOTEZĂ până la tarife cu sursă (F7.B). */
  perHourTv?: Record<string, number>;
  /** Tariful pe difuzare pentru TV/cablu; lipsă = cel de radio. IPOTEZĂ. */
  perPlayTv?: Record<string, number>;
  /** Interval de incertitudine în jurul estimării: [0.6, 1.4] = -40% / +40%. */
  spread: [number, number];
  /** Cota implicită a artistului interpret când nu o știm. */
  defaultPerformerShare: number;
}

export function loadAssumptions(): Assumptions {
  // ipotezele organizației (editate pe Panou), altfel cele implicite din data/assumptions.json
  return orgSetting<Assumptions>("assumptions") ?? readJson<Assumptions>("assumptions.json");
}

/** Rând de televiziune sau cablu (după post, emisiune, perioadă sau fișierul listei): „Pro Tv International”, „…-TV.xlsx”. */
export function isTv(row: UnidentifiedRow): boolean {
  const text = [row.broadcaster, row.program, row.period, row.location.url].filter(Boolean).join(" ");
  return /(^|[^a-z])(tv|televiziune\w*|cablu|cable)([^a-z]|$)/i.test(text);
}

export function shareFor(track: Track, rightType: UnidentifiedRow["rightType"], a: Assumptions): number {
  if (rightType === "producer") return track.producerShare / 100;
  if (rightType === "performer") return a.defaultPerformerShare / 100;
  const writers = track.writers ?? [];
  return writers.reduce((s, w) => s + w.share, 0) / 100 || 1;
}

export function estimate(row: UnidentifiedRow, track: Track, a: Assumptions): Estimate {
  const share = shareFor(track, row.rightType, a);
  if (row.amount != null) {
    const v = row.amount * share;
    return { low: v, high: v, currency: row.currency ?? a.currency, basis: "list_amount" };
  }
  let base = 0;
  let assumption = "";
  // F7.C: TV/cablu are tariful lui, dacă e setat; altfel tariful de radio.
  const tv = isTv(row);
  const perHour = (tv ? a.perHourTv?.[row.ogc] : undefined) ?? a.perHour[row.ogc];
  const perPlay = (tv ? a.perPlayTv?.[row.ogc] : undefined) ?? a.perPlay[row.ogc];
  const where = tv ? `${row.ogc}, TV` : row.ogc;
  if (row.hours != null && perHour != null) {
    base = row.hours * perHour;
    assumption = `${row.hours} ore × ${perHour} ${a.currency}/oră (${where}) × cotă ${Math.round(share * 100)}%`;
  } else if (row.plays != null && perPlay != null) {
    base = row.plays * perPlay;
    assumption = `${row.plays} difuzări × ${perPlay} ${a.currency}/difuzare (${where}) × cotă ${Math.round(share * 100)}%`;
  }
  const v = base * share;
  return {
    low: v * a.spread[0],
    high: v * a.spread[1],
    currency: a.currency,
    basis: "assumption",
    assumption: assumption || "fără date de utilizare în listă",
  };
}

export function loadDeadlineRules(): DeadlineRule[] {
  return readJson<DeadlineRule[]>("deadline-rules.json");
}

export function deadlineFor(row: UnidentifiedRow, rules: DeadlineRule[], today = new Date()): Deadline {
  const rule =
    rules.find((r) => r.country === row.country && r.ogc === row.ogc && r.rightType === row.rightType) ??
    rules.find((r) => r.country === row.country && r.ogc === row.ogc) ??
    rules.find((r) => r.country === row.country);
  if (!rule) return { date: null, daysLeft: null, rule: "fără regulă pentru această țară (de verificat)" };
  if (rule.years == null) return { date: null, daysLeft: null, rule: rule.note };
  if (!row.publishedAt) return { date: null, daysLeft: null, rule: `${rule.note}; lipsește data publicării listei` };
  const d = new Date(row.publishedAt);
  d.setFullYear(d.getFullYear() + rule.years);
  const daysLeft = Math.ceil((d.getTime() - today.getTime()) / 86_400_000);
  return { date: d.toISOString().slice(0, 10), daysLeft, rule: rule.note };
}
