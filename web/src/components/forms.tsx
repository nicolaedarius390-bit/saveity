import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { LEGAL_LINKS } from "./LegalFooter";
import { openConsent } from "../legal/consent";

export function Field({ label, hint, ...input }: { label: string; hint?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  // indicația (de ex. „Cel puțin 10 caractere”) e legată de câmp, ca s-o citească și cititorul de ecran
  const hintId = useId();
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold">{label}</span>
      <input
        className="min-h-11 w-full rounded-[10px] border-[1.5px] border-line bg-ink px-3 py-2 text-[15px] disabled:opacity-60"
        aria-describedby={hint ? hintId : undefined}
        {...input}
      />
      {hint && (
        <span id={hintId} className="mt-1 block text-[13px] text-muted">
          {hint}
        </span>
      )}
    </label>
  );
}

export function Notice({ kind = "error", children }: { kind?: "error" | "ok" | "info"; children: ReactNode }) {
  if (!children) return null;
  const c = kind === "error" ? "border-danger text-danger" : kind === "ok" ? "border-accent text-accent" : "border-line text-fg";
  return (
    <div role={kind === "error" ? "alert" : "status"} className={`rounded-[10px] border-[1.5px] px-3 py-2 text-sm font-semibold ${c}`}>
      {children}
    </div>
  );
}

/** Ecranele fără cont (logare, înregistrare, linkurile din email): o carte pe mijloc, cu sigla. */
export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="relative z-[1] flex min-h-full items-center justify-center px-5 py-12">
      <div className="w-full max-w-[440px]">
        <Link to="/" className="mb-6 flex justify-center" aria-label="Saveity">
          <img src="/saveity-logo.png" alt="Saveity" className="logo-glow block h-[30px] w-auto rounded-[10px] px-2.5 py-1.5 dark:bg-[#eef0f3]" />
        </Link>
        <div className="card p-7">
          <h1 className="m-0 text-2xl font-extrabold">{title}</h1>
          {subtitle && <p className="mb-0 mt-1.5 text-muted">{subtitle}</p>}
          <div className="mt-5">{children}</div>
        </div>
        {footer && <div className="mt-4 text-center text-sm text-muted">{footer}</div>}
        <nav aria-label="Informații legale" className="mt-6 flex flex-wrap justify-center gap-x-3 gap-y-1 text-[13px] text-muted">
          {LEGAL_LINKS.map(([to, label]) => (
            <Link key={to} to={to} className="hover:text-fg hover:underline">
              {label}
            </Link>
          ))}
          <button type="button" className="hover:text-fg hover:underline" onClick={openConsent}>
            Setări cookie-uri
          </button>
        </nav>
      </div>
    </div>
  );
}

export const PASSWORD_HINT = "Cel puțin 10 caractere.";

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("ro-RO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
