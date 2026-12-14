import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "../store.js";

// Emailurile contului (confirmare, resetare parolă, invitații). Deocamdată nu pleacă nicăieri: se scriu în
// data/outbox/ (ignorat de git) și în consola serverului, cu linkul de deschis. Un furnizor real (SMTP, Postmark...)
// se pune doar în `deliver`.

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Ultimele emailuri trimise, pentru teste. */
export const sentMail: Mail[] = [];

export function appUrl(pathAndQuery: string): string {
  return `${(process.env.APP_URL ?? "http://localhost:5173").replace(/\/$/, "")}${pathAndQuery}`;
}

function deliver(mail: Mail) {
  if (process.env.DB_FILE === ":memory:") return; // teste: doar în memorie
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
  deliver(mail);
}

const SIGN = "\n\n— Saveity";

export const mails = {
  verify: (to: string, name: string, link: string): Mail => ({
    to,
    subject: "Confirmă adresa de email",
    text: `Bună, ${name}!\n\nConfirmă adresa de email a contului Saveity deschizând linkul (valabil 48 de ore):\n${link}\n\nDacă nu ți-ai făcut tu contul, ignoră acest email.${SIGN}`,
  }),
  reset: (to: string, name: string, link: string): Mail => ({
    to,
    subject: "Resetarea parolei",
    text: `Bună, ${name}!\n\nAi cerut o parolă nouă. Linkul e valabil o oră și merge o singură dată:\n${link}\n\nDacă n-ai cerut tu, ignoră emailul: parola rămâne aceeași.${SIGN}`,
  }),
  changeEmail: (to: string, name: string, link: string): Mail => ({
    to,
    subject: "Confirmă noua adresă de email",
    text: `Bună, ${name}!\n\nConfirmă că vrei să folosești această adresă pentru contul Saveity (link valabil 24 de ore):\n${link}${SIGN}`,
  }),
  emailChanged: (to: string, name: string, newEmail: string): Mail => ({
    to,
    subject: "Adresa de email a contului s-a schimbat",
    text: `Bună, ${name}!\n\nContul tău Saveity folosește acum adresa ${newEmail}. Dacă nu ai făcut tu schimbarea, scrie-ne imediat.${SIGN}`,
  }),
  passwordChanged: (to: string, name: string): Mail => ({
    to,
    subject: "Parola a fost schimbată",
    text: `Bună, ${name}!\n\nParola contului tău Saveity a fost schimbată și toate celelalte sesiuni au fost închise. Dacă nu ai fost tu, resetează parola imediat.${SIGN}`,
  }),
  invite: (to: string, inviter: string, org: string, role: string, link: string): Mail => ({
    to,
    subject: `Invitație în ${org} pe Saveity`,
    text: `${inviter} te invită în ${org} pe Saveity, cu rolul „${role}”.\n\nAcceptă invitația (valabilă 7 zile):\n${link}${SIGN}`,
  }),
};
