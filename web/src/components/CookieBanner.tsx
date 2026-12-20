import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { saveConsent, useConsent } from "../legal/consent";

/**
 * Bannerul de cookie-uri: apare la prima vizită și când apeși „Setări cookie-uri” în subsol.
 * „Refuz” e la fel de vizibil și la fel de ușor ca „Accept” (cum cer ghidurile EDPB); până la o alegere,
 * statisticile nu pornesc. Nu blochează pagina: poți folosi site-ul și fără să alegi.
 */
export default function CookieBanner() {
  const { consent, show } = useConsent();
  const box = useRef<HTMLDivElement>(null);

  // când e redeschis din subsol, mută focusul pe el, ca să-l găsească și cine folosește tastatura
  useEffect(() => {
    if (show && consent) box.current?.focus();
  }, [show, consent]);

  // cât e deschis, pagina primește spațiu jos, ca bannerul să nu acopere ultimele butoane (de ex. „Creează contul”)
  useEffect(() => {
    if (!show || !box.current) return;
    const el = box.current;
    const pad = () => (document.body.style.paddingBottom = `${el.offsetHeight + 24}px`);
    pad();
    const ro = new ResizeObserver(pad);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.body.style.paddingBottom = "";
    };
  }, [show]);

  if (!show) return null;
  return (
    <div
      ref={box}
      tabIndex={-1}
      role="region"
      aria-label="Cookie-uri"
      className="card fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-[680px] p-4 outline-none sm:p-5"
    >
      <h2 className="m-0 text-base">Cookie-uri</h2>
      <p className="mb-0 mt-1.5 max-w-[62ch] text-sm text-muted">
        Folosim un cookie strict necesar, pentru logare. Cu acordul tău, folosim și Google Analytics, ca să vedem câte vizite are
        site-ul și ce pagini se folosesc. Poți schimba oricând alegerea din „Setări cookie-uri”, jos în pagină.{" "}
        <Link to="/cookie-uri" className="underline">
          Politica de cookie-uri
        </Link>
        {consent && <> · acum: statisticile sunt {consent.analytics ? "acceptate" : "refuzate"}</>}
      </p>
      <div className="mt-3 flex flex-wrap gap-2.5">
        <button className="btn-ink" onClick={() => saveConsent(true)}>
          Accept statisticile
        </button>
        <button className="btn-ink" onClick={() => saveConsent(false)}>
          Refuz
        </button>
      </div>
    </div>
  );
}
