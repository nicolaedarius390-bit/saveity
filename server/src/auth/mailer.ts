import fs from "node:fs";
import path from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import { DATA_DIR } from "../store.js";

// Emailurile contului (confirmare, resetare parolă, invitații).
// Cu SMTP_HOST în .env pleacă prin SMTP (Gmail în prima fază, apoi un serviciu pe domeniul nostru: se schimbă doar .env).
// Fără SMTP (dezvoltare locală) se scriu în data/outbox/ (ignorat de git) și în consola serverului, cu linkul de deschis.
// Trimiterea nu blochează cererea: ruta răspunde imediat, emailul pleacă în fundal, cu 3 încercări.

export interface Mail {
  to: string;
  subject: string;
  /** varianta text (o citesc și clienții de email fără HTML) */
  text: string;
  /** varianta HTML, cu buton */
  html: string;
}

/** Ultimele emailuri trimise, pentru teste. */
export const sentMail: Mail[] = [];

export function appUrl(pathAndQuery: string): string {
  return `${(process.env.APP_URL || "http://localhost:5173").replace(/\/$/, "")}${pathAndQuery}`;
}

// ——— trimiterea ———

let transport: Transporter | undefined;

export function smtpConfigured(): boolean {
  // cu gazda completată dar fără cont (SMTP_USER gol) rămânem pe outbox, ca emailurile să nu se piardă
  return !!process.env.SMTP_HOST && !!process.env.SMTP_USER && process.env.DB_FILE !== ":memory:";
}

function smtp(): Transporter {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 465);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465, // 465: TLS de la început; 587: STARTTLS
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transport;
}

function from(): string {
  return process.env.MAIL_FROM || `Saveity <${process.env.SMTP_USER || "no-reply@localhost"}>`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Trimite prin SMTP; la eroare temporară reîncearcă (după 2 s și 10 s). Erorile ajung în log, nu la utilizator. */
async function sendSmtp(mail: Mail, waits = [2_000, 10_000]): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    try {
      await smtp().sendMail({ from: from(), to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
      console.log(`[email] trimis către ${mail.to}: ${mail.subject}`);
      return true;
    } catch (e) {
      const err = e as { message?: string; responseCode?: number };
      // 5xx = refuzat definitiv (adresă greșită, autentificare greșită): nu are rost să reîncercăm
      const permanent = (err.responseCode ?? 0) >= 500;
      if (permanent || attempt >= waits.length) {
        console.error(`[email] NU s-a trimis către ${mail.to} (${mail.subject}): ${err.message ?? e}`);
        return false;
      }
      await sleep(waits[attempt]);
    }
  }
}

function writeOutbox(mail: Mail) {
  const dir = path.join(DATA_DIR, "outbox");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const safeTo = mail.to.replace(/[^\w@.-]/g, "_");
  fs.writeFileSync(path.join(dir, `${stamp}_${safeTo}.txt`), `Către: ${mail.to}\nSubiect: ${mail.subject}\n\n${mail.text}\n`);
  console.log(`[email] către ${mail.to}: ${mail.subject}\n${mail.text.split("\n").filter((l) => l.startsWith("http")).join("\n")}`);
}

export function sendMail(mail: Mail): void {
  sentMail.push(mail);
  if (sentMail.length > 50) sentMail.shift();
  if (process.env.DB_FILE === ":memory:") return; // teste: doar în memorie
  if (smtpConfigured()) void sendSmtp(mail);
  else writeOutbox(mail);
}

/** Pentru `npm run mail:test`: trimite acum și spune dacă a mers. */
export async function sendTestMail(to: string): Promise<boolean> {
  const m = compose(to, "Test Saveity: emailurile merg", "Salut!", ["Dacă citești asta, Saveity poate trimite emailuri din contul configurat în .env."], {
    label: "Deschide Saveity",
    url: appUrl("/"),
  });
  if (!smtpConfigured()) {
    writeOutbox(m);
    return false;
  }
  return sendSmtp(m, []);
}

// ——— conținutul ———

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Un email: salut, paragrafe, un buton opțional și o notă la final. HTML simplu, cu stiluri inline și tabele
 * (așa îl afișează corect Gmail, Outlook și aplicațiile de telefon); varianta text are linkul pe rând separat.
 */
function compose(to: string, subject: string, greeting: string, paragraphs: string[], action?: { label: string; url: string }, note?: string): Mail {
  const text = [greeting, "", ...paragraphs.flatMap((p) => [p, ""]), ...(action ? [`${action.label}:`, action.url, ""] : []), ...(note ? [note, ""] : []), "— Saveity"].join("\n");
  const p = (s: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#1f2933">${esc(s)}</p>`;
  const button = action
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:8px 0 18px"><tr><td style="border-radius:10px;background:#12f08c">
         <a href="${esc(action.url)}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:700;color:#06130c;text-decoration:none;border-radius:10px">${esc(action.label)}</a>
       </td></tr></table>
       <p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#5b6472">Dacă butonul nu merge, copiază linkul în browser:<br><a href="${esc(action.url)}" style="color:#056b42;word-break:break-all">${esc(action.url)}</a></p>`
    : "";
  const html = `<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef0f3;font-family:Segoe UI,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#eef0f3;padding:28px 12px"><tr><td align="center">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:28px">
    <tr><td>
      <p style="margin:0 0 20px;font-size:20px;font-weight:800;letter-spacing:.5px;color:#c8104f">Saveity</p>
      ${p(greeting)}
      ${paragraphs.map(p).join("\n      ")}
      ${button}
      ${note ? `<p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#5b6472">${esc(note)}</p>` : ""}
      <p style="margin:18px 0 0;font-size:13px;color:#5b6472">— Saveity</p>
    </td></tr>
  </table>
  <p style="margin:14px 0 0;font-size:12px;color:#5b6472">Primești acest email pentru că există un cont Saveity cu această adresă.</p>
</td></tr></table>
</body></html>`;
  return { to, subject, text, html };
}

export const mails = {
  verify: (to: string, name: string, link: string): Mail =>
    compose(to, "Confirmă adresa de email", `Bună, ${name}!`, ["Confirmă adresa de email a contului Saveity. Linkul e valabil 48 de ore."], { label: "Confirmă adresa", url: link }, "Dacă nu ți-ai făcut tu contul, ignoră acest email."),
  reset: (to: string, name: string, link: string): Mail =>
    compose(to, "Resetarea parolei", `Bună, ${name}!`, ["Ai cerut o parolă nouă. Linkul e valabil o oră și merge o singură dată."], { label: "Alege o parolă nouă", url: link }, "Dacă n-ai cerut tu, ignoră emailul: parola rămâne aceeași."),
  changeEmail: (to: string, name: string, link: string): Mail =>
    compose(to, "Confirmă noua adresă de email", `Bună, ${name}!`, ["Confirmă că vrei să folosești această adresă pentru contul Saveity. Linkul e valabil 24 de ore."], { label: "Confirmă noua adresă", url: link }),
  emailChanged: (to: string, name: string, newEmail: string): Mail =>
    compose(to, "Adresa de email a contului s-a schimbat", `Bună, ${name}!`, [`Contul tău Saveity folosește acum adresa ${newEmail}.`], undefined, "Dacă nu ai făcut tu schimbarea, scrie-ne imediat."),
  passwordChanged: (to: string, name: string): Mail =>
    compose(to, "Parola a fost schimbată", `Bună, ${name}!`, ["Parola contului tău Saveity a fost schimbată și toate celelalte sesiuni au fost închise."], { label: "Intră în cont", url: appUrl("/autentificare") }, "Dacă nu ai fost tu, resetează parola imediat din pagina de logare („Ai uitat parola?”)."),
  invite: (to: string, inviter: string, org: string, role: string, link: string): Mail =>
    compose(to, `Invitație în ${org} pe Saveity`, "Bună!", [`${inviter} te invită în ${org} pe Saveity, cu rolul „${role}”. Invitația e valabilă 7 zile.`], { label: "Acceptă invitația", url: link }),
};
