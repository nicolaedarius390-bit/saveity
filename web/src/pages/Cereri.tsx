import { useEffect, useState } from "react";
import { api, fmtMoney, type Claim, type MatchView, type PriorClaim } from "../api";
import { useView } from "../App";
import { AiTag, DaysLeft, Empty, TrackCell } from "../components/ui";

export default function Cereri() {
  const { artist, version, bump } = useView();
  const [ready, setReady] = useState<MatchView[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([api.matches(artist), api.claims()]).then(([m, c]) => {
      setClaims(c);
      const claimed = new Set(c.filter((x) => !artist || x.holder === artist).flatMap((x) => x.matchIds));
      // piesele din cererile depuse deja nu intră în cererea nouă
      setReady(m.filter((x) => (x.status === "auto" || x.status === "confirmed") && !claimed.has(x.id) && !x.priorClaimId));
    });
  }, [artist, version]);

  async function generate() {
    setBusy(true);
    try {
      await api.createClaims(ready.map((m) => m.id), artist);
      bump();
    } finally {
      setBusy(false);
    }
  }

  const visible = artist ? claims.filter((c) => c.holder === artist) : claims;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="m-0 text-[clamp(28px,4.5vw,44px)] font-extrabold leading-[1.05]">Pachete de revendicare</h1>
          <p className="mt-1 text-sm text-muted">
            O cerere pentru fiecare titular, organism și listă, cu toate piesele găsite pe ea.{" "}
            {artist ? "Ca interpret, cererea merge la CREDIDAM (cu mandat)." : "Labelul o depune din contul lui."}
          </p>
        </div>
        <button className="btn-primary" disabled={busy || ready.length === 0} onClick={generate}>
          {busy ? "Generez…" : `Generează cererile (${ready.length} ${ready.length === 1 ? "potrivire" : "potriviri"})`}
        </button>
      </header>

      <PriorClaims />

      {visible.length > 0 && <ClaimsTotal claims={visible} />}

      {visible.length === 0 ? (
        <Empty>Nicio cerere încă. Confirmă potrivirile, apoi generează.</Empty>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          {visible.map((c) => (
            <ClaimCard key={c.id} c={c} onChange={bump} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Totalul tuturor cererilor afișate, pe monede, plus câte sunt aprobate și câte expiră curând. */
function ClaimsTotal({ claims }: { claims: Claim[] }) {
  const byCurrency = new Map<string, { low: number; high: number }>();
  for (const c of claims) {
    const cur = byCurrency.get(c.estimate.currency) ?? { low: 0, high: 0 };
    cur.low += c.estimate.low;
    cur.high += c.estimate.high;
    byCurrency.set(c.estimate.currency, cur);
  }
  const approved = claims.filter((c) => c.status !== "draft").length;
  const soon = claims.filter((c) => c.deadline.daysLeft != null && c.deadline.daysLeft < 90).length;
  const rows = claims.reduce((s, c) => s + c.matchIds.length, 0);
  return (
    <section className="flex flex-wrap items-center gap-x-8 gap-y-2 rounded-2xl bg-panel px-5 py-4">
      <div>
        <div className="text-xs uppercase tracking-wide text-muted">Total de revendicat</div>
        <div className="mt-1 text-[clamp(32px,5vw,48px)] font-extrabold leading-none underline decoration-neon decoration-[6px] underline-offset-8">
          {[...byCurrency].map(([cur, v]) => fmtMoney(v.low, v.high, cur)).join(" + ")}
        </div>
      </div>
      <div className="text-sm text-muted">
        {claims.length} {claims.length === 1 ? "cerere" : "cereri"} · {rows} {rows === 1 ? "rând" : "rânduri"} pe liste
      </div>
      <div className="text-sm text-muted">{approved} din {claims.length} aprobate</div>
      {soon > 0 && <div className="text-sm text-warn">{soon} cu termen în mai puțin de 90 de zile</div>}
    </section>
  );
}

/** Piesele unei cereri, fiecare o dată, cu numărul de rânduri (difuzări) de pe listă. */
function tracksOf(c: Claim, all: MatchView[]): { m: MatchView; uses: number }[] {
  const ids = new Set(c.matchIds);
  const byTrack = new Map<string, { m: MatchView; uses: number }>();
  for (const m of all) {
    if (!ids.has(m.id)) continue;
    const cur = byTrack.get(m.trackId);
    if (cur) cur.uses++;
    else byTrack.set(m.trackId, { m, uses: 1 });
  }
  return [...byTrack.values()];
}

function ClaimCard({ c, onChange }: { c: Claim; onChange: () => void }) {
  const [tracks, setTracks] = useState<{ m: MatchView; uses: number }[]>([]);
  useEffect(() => {
    api.matches().then((all) => setTracks(tracksOf(c, all)));
  }, [c]);
  const source = tracks[0]?.m.row.location.url;
  return (
    <div className="space-y-3 rounded-2xl border-[1.5px] border-line bg-panel p-5">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-xl font-extrabold">{c.ogc} <span className="text-sm font-normal text-muted">{c.country}</span></div>
          <div className="text-xs text-muted">{c.holder} · {c.holderRole} · cotă {c.share}%</div>
        </div>
        <span className={`tag ${c.status === "draft" ? "bg-white/5 text-muted" : "bg-accent/15 text-accent"}`}>{c.status === "draft" ? "ciornă" : c.status === "approved" ? "aprobată" : "exportată"}</span>
      </div>
      <div className="space-y-2">
        <div className="text-xs text-muted">
          {tracks.length} {tracks.length === 1 ? "piesă" : "piese"} · {c.matchIds.length} {c.matchIds.length === 1 ? "rând" : "rânduri"} pe listă
          {source && (
            <>
              {" · "}
              <a className="underline decoration-dotted hover:text-slate-200" href={source} target="_blank" rel="noreferrer">sursa</a>
            </>
          )}
        </div>
        {tracks.map(({ m, uses }) => (
          <div key={m.trackId} className="flex items-center justify-between gap-3">
            <TrackCell m={m} />
            {uses > 1 && <span className="shrink-0 font-mono text-xs text-muted">× {uses}</span>}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between border-t border-line pt-3 text-sm">
        <span className="font-mono">{fmtMoney(c.estimate.low, c.estimate.high, c.estimate.currency)}</span>
        <DaysLeft d={c.deadline} />
      </div>
      {c.coverLetter && (
        <details className="rounded-lg border border-line bg-ink p-3 text-xs">
          <summary className="cursor-pointer">Scrisoare de însoțire <AiTag /></summary>
          <p className="mt-2 whitespace-pre-wrap text-slate-300">{c.coverLetter}</p>
        </details>
      )}
      <div className="flex gap-2">
        <a className="btn-ghost" href={api.pdfUrl(c.id)} target="_blank" rel="noreferrer">PDF</a>
        <a className="btn-ghost" href={api.csvUrl(c.id)} download title="Anexa ca tabel (Excel): un rând pentru fiecare rând de pe listă">CSV</a>
        {c.status === "draft" && (
          <button className="btn-primary" onClick={() => api.approveClaim(c.id).then(onChange)}>Aprob</button>
        )}
      </div>
    </div>
  );
}

/** Cereri depuse deja: PDF-ul vechi se citește în cod (fără AI, poate avea date personale), iar piesele din el sunt sărite. */
function PriorClaims() {
  const { artist, version, bump } = useView();
  const [list, setList] = useState<PriorClaim[]>([]);
  const [ogcs, setOgcs] = useState<string[]>([]);
  const [ogc, setOgc] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error?: boolean }>();

  useEffect(() => {
    api.priorClaims(artist).then(setList);
    api.ogcs().then(setOgcs);
  }, [artist, version]);

  async function upload(file: File) {
    setBusy(true);
    setMsg(undefined);
    try {
      const pc = await api.uploadPriorClaim(file, ogc || undefined, artist);
      setMsg({
        text: pc.duplicate
          ? `„${pc.fileName}” e deja încărcată.`
          : pc.hits.length === 0
            ? `${pc.ogc}: n-am recunoscut nicio piesă din catalog în „${pc.fileName}”.`
            : `${pc.ogc}: ${pc.hits.length} ${pc.hits.length === 1 ? "piesă revendicată deja" : "piese revendicate deja"}; nu mai intră în cereri noi.`,
        error: !pc.duplicate && pc.hits.length === 0,
      });
      bump();
    } catch (e) {
      setMsg({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card space-y-3 p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold">Cereri depuse deja</h2>
          <p className="mt-1 text-xs text-muted">
            Încarcă PDF-ul unei cereri vechi {artist ? `a lui ${artist}` : "a labelului"}. Piesele din ea nu mai intră în cererile noi la
            același organism. PDF-ul se citește local, nu ajunge la AI, și nu îl păstrăm: rămân doar piesele recunoscute.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <select className="rounded-lg border border-line bg-ink px-2 py-1.5 text-sm" value={ogc} onChange={(e) => setOgc(e.target.value)}>
            <option value="">Organism: din PDF</option>
            {ogcs.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
          <label className={`btn-ghost cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}>
            {busy ? "Citesc…" : "Încarcă PDF"}
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void upload(f);
              }}
            />
          </label>
        </div>
      </div>
      {msg && <p className={`text-xs ${msg.error ? "text-warn" : "text-accent"}`}>{msg.text}</p>}
      {list.length > 0 && (
        <ul className="space-y-2 text-sm">
          {list.map((pc) => (
            <li key={pc.id} className="rounded-lg border border-line p-3">
              <div className="flex items-center justify-between">
                <span>
                  <span className="font-medium">{pc.ogc}</span> <span className="text-muted">· {pc.fileName} · {pc.hits.length} piese</span>
                </span>
                <button
                  className="text-xs text-muted hover:text-slate-200"
                  onClick={() => api.deletePriorClaim(pc.id).then(bump)}
                  title="Piesele din ea intră din nou în cererile noi"
                >
                  Șterge
                </button>
              </div>
              {pc.hits.length > 0 && (
                <div className="mt-1 text-xs text-muted">
                  {pc.hits.map((h) => `${h.evidence} (p. ${h.page})`).join(" · ")}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
