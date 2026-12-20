import { Link } from "react-router-dom";
import { COMPANY, isTodo } from "../legal/company";
import { openConsent } from "../legal/consent";

export const LEGAL_LINKS = [
  ["/termeni", "Termeni și condiții"],
  ["/confidentialitate", "Confidențialitate"],
  ["/cookie-uri", "Cookie-uri"],
  ["/rambursare", "Abonamente și rambursări"],
  ["/accesibilitate", "Accesibilitate"],
  ["/informatii-legale", "Informații legale"],
] as const;

/** Subsolul cu linkurile legale și datele firmei, pe toate paginile (și fără cont). */
export default function LegalFooter({ note }: { note?: string }) {
  const company = isTodo(COMPANY.name) ? "Saveity" : COMPANY.name;
  return (
    <footer className="relative z-[1] border-t border-line py-5 text-sm text-muted">
      <div className="mx-auto max-w-[1240px] space-y-2 px-5">
        {note && <p className="m-0">{note}</p>}
        <nav aria-label="Informații legale" className="flex flex-wrap gap-x-4 gap-y-1">
          {LEGAL_LINKS.map(([to, label]) => (
            <Link key={to} to={to} className="underline-offset-2 hover:text-fg hover:underline">
              {label}
            </Link>
          ))}
          <button type="button" className="underline-offset-2 hover:text-fg hover:underline" onClick={openConsent}>
            Setări cookie-uri
          </button>
          <a href="https://anpc.ro/ce-este-sal/" target="_blank" rel="noreferrer" className="underline-offset-2 hover:text-fg hover:underline">
            ANPC · SAL
          </a>
        </nav>
        <p className="m-0">
          © {new Date().getFullYear()} {company}
          {!isTodo(COMPANY.cui) && ` · CUI ${COMPANY.cui}`}
          {!isTodo(COMPANY.regCom) && ` · ${COMPANY.regCom}`}
          {!isTodo(COMPANY.email) && (
            <>
              {" · "}
              <a className="underline" href={`mailto:${COMPANY.email}`}>
                {COMPANY.email}
              </a>
            </>
          )}
          . Saveity nu este afiliat cu UCMR-ADA, UPFR, CREDIDAM sau alte organisme de gestiune colectivă.
        </p>
      </div>
    </footer>
  );
}
