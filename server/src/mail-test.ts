// `npm run mail:test -- adresa@exemplu.ro`: trimite un email de test cu setările SMTP din .env și spune dacă a mers.
import { sendTestMail, smtpConfigured } from "./auth/mailer.js";

const to = process.argv[2] ?? process.env.SMTP_USER;
if (!to) {
  console.error("Scrie adresa: npm run mail:test -- adresa@exemplu.ro");
  process.exit(1);
}
if (!smtpConfigured()) {
  console.log("SMTP_HOST nu e setat în .env: emailul s-a scris doar în data/outbox/. Vezi .env.example, secțiunea Email.");
  await sendTestMail(to);
  process.exit(1);
}
console.log(`Trimit un email de test către ${to} prin ${process.env.SMTP_HOST}…`);
const ok = await sendTestMail(to);
console.log(ok ? "Gata: verifică inboxul (și Spam, la primul email)." : "Nu a mers: vezi eroarea de mai sus.");
process.exit(ok ? 0 : 1);
