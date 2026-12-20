// Acordul pentru cookie-uri (Legea 506/2004, GDPR). Cookie-urile strict necesare (logarea, `rr_session`) nu cer acord.
// Google Analytics pornește doar după „Accept statisticile” și doar dacă e setat `VITE_GA_ID` (ID-ul de măsurare GA4).
// Alegerea se ține 6 luni în localStorage; apoi întrebăm din nou. „Setări cookie-uri” din subsol redeschide bannerul.

import { useEffect, useState } from "react";

const KEY = "saveity-consent";
const VERSION = 1;
const VALID_DAYS = 182;

export interface Consent {
  v: number;
  analytics: boolean;
  /** când a ales (ISO) */
  at: string;
}

export const GA_ID: string | undefined = import.meta.env.VITE_GA_ID || undefined;

export function readConsent(): Consent | undefined {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? "null") as Consent | null;
    if (!c || c.v !== VERSION) return undefined;
    if (Date.now() - new Date(c.at).getTime() > VALID_DAYS * 86_400_000) return undefined;
    return c;
  } catch {
    return undefined;
  }
}

const listeners = new Set<() => void>();
let reopen = false;

export function saveConsent(analytics: boolean) {
  const c: Consent = { v: VERSION, analytics, at: new Date().toISOString() };
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* fără localStorage, alegerea ține doar până la reîncărcare */
  }
  reopen = false;
  applyConsent(c);
  listeners.forEach((l) => l());
}

/** Redeschide bannerul (linkul „Setări cookie-uri”). */
export function openConsent() {
  reopen = true;
  listeners.forEach((l) => l());
}

/** Starea pentru banner: trebuie arătat? și alegerea curentă. */
export function useConsent() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  const consent = readConsent();
  return { consent, show: reopen || !consent };
}

// ——— Google Analytics ———

type Gtag = (...args: unknown[]) => void;
declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Gtag;
  }
}

let loaded = false;

function loadGa(id: string) {
  if (loaded) return;
  loaded = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    // gtag vrea obiectul `arguments`, nu un tablou
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  window.gtag("consent", "default", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "granted" });
  window.gtag("js", new Date());
  // fără reclame și fără semnale Google; adresa IP e anonimizată implicit în GA4
  window.gtag("config", id, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(s);
}

/** Șterge cookie-urile Google Analytics (_ga, _ga_<id>) când acordul e retras. */
function clearGaCookies() {
  const host = location.hostname;
  const domains = ["", host, `.${host}`, `.${host.split(".").slice(-2).join(".")}`];
  for (const name of document.cookie.split(";").map((c) => c.split("=")[0].trim())) {
    if (!name.startsWith("_ga")) continue;
    for (const d of domains) document.cookie = `${name}=; Max-Age=0; path=/${d ? `; domain=${d}` : ""}`;
  }
}

export function applyConsent(c = readConsent()) {
  if (!GA_ID) return;
  if (c?.analytics) {
    loadGa(GA_ID);
    window.gtag?.("consent", "update", { analytics_storage: "granted" });
  } else {
    window.gtag?.("consent", "update", { analytics_storage: "denied" });
    clearGaCookies();
  }
}

/** O vizualizare de pagină (aplicația schimbă paginile fără reîncărcare). Nimic fără acord. */
export function trackPage(path: string) {
  if (!GA_ID || !readConsent()?.analytics || !window.gtag) return;
  window.gtag("event", "page_view", { page_path: path, page_location: location.origin + path, page_title: document.title });
}
