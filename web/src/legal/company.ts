// Datele firmei care operează Saveity: apar în paginile legale și în subsol (Legea 365/2002 cere ca ele să fie ușor de găsit).
// Până se înființează firma, câmpurile rămân „[DE COMPLETAT]”, iar paginile legale arată o bandă de avertizare.
// Când ai datele: le scrii aici și schimbi `ready` în true. Nu lansa site-ul public cu „[DE COMPLETAT]”.

const TODO = "[DE COMPLETAT]";

export const COMPANY = {
  /** false cât timp lipsesc datele firmei sau textele n-au fost verificate de un jurist */
  ready: false,
  name: TODO, // ex. „Saveity SRL”
  cui: TODO, // codul unic de înregistrare, ex. „RO12345678”
  regCom: TODO, // nr. de ordine în Registrul Comerțului, ex. „J40/1234/2027”
  address: TODO, // sediul social complet
  email: TODO, // adresa de contact pentru clienți
  privacyEmail: TODO, // adresa pentru cererile privind datele personale (poate fi aceeași)
  phone: TODO,
  /** furnizorul de găzduire (persoană împuternicită GDPR) și țara centrului de date */
  hosting: TODO,
  /** serviciul prin care trimitem emailurile contului */
  emailProvider: TODO,
};

/** Data ultimei actualizări a textelor legale (schimb-o la orice modificare de fond). */
export const LEGAL_UPDATED = "20 decembrie 2026";

export const isTodo = (v: string) => v === TODO;
