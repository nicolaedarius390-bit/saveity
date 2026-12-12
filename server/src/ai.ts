import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { DATA_DIR } from "./store.js";

export const MODEL = "claude-opus-5-5";
const CACHE_DIR = path.join(DATA_DIR, "cache", "ai");

export class AiUnavailable extends Error {}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  client ??= new Anthropic();
  return client;
}

function offline(): boolean {
  return process.env.AI_OFFLINE === "1";
}

/** Fiecare răspuns e salvat după hash-ul cererii, ca demo-ul să meargă și fără internet. */
async function cached<T>(task: string, input: unknown, run: () => Promise<T>): Promise<T> {
  const key = crypto.createHash("sha256").update(task + JSON.stringify(input)).digest("hex").slice(0, 24);
  const file = path.join(CACHE_DIR, `${task}-${key}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  if (offline()) throw new AiUnavailable(`AI_OFFLINE=1 și nu există cache pentru ${task}`);
  const result = await run();
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(result, null, 2));
  return result;
}

async function ask<S extends z.ZodTypeAny>(
  schema: S,
  system: string,
  content: Anthropic.MessageParam["content"],
  effort: "low" | "medium" | "high" = "low",
): Promise<z.infer<S>> {
  const response = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 16000,
    system,
    messages: [{ role: "user", content }],
    output_config: { format: zodOutputFormat(schema), effort },
  });
  if (response.stop_reason === "refusal") throw new Error("Claude a refuzat cererea");
  if (!response.parsed_output) throw new Error("Răspuns JSON invalid de la Claude");
  return response.parsed_output as z.infer<S>;
}

// 1. Separă artistul de titlu în rândurile de radio scrise prost

const SplitSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      artists: z.array(z.string()),
      featured: z.array(z.string()),
      title: z.string(),
      version: z.string().nullable(),
    }),
  ),
});
export type SplitResult = z.infer<typeof SplitSchema>["items"];

export function splitArtistTitle(items: { id: string; text: string }[], knownArtists: string[]): Promise<SplitResult> {
  return cached("split", { items, knownArtists }, async () => {
    const out = await ask(
      SplitSchema,
      "Primești rânduri din playlist-uri de radio în care artistul și titlul sunt amestecate și scrise greșit. " +
        "Pentru fiecare rând întoarce artiștii principali, invitații (feat.), titlul curat și versiunea (Remix, A Cappella, Live, Radio Edit) sau null. " +
        "Folosește lista de artiști cunoscuți doar ca indiciu. Nu inventa: dacă nu poți separa, pune tot textul în titlu și artists gol.",
      JSON.stringify({ knownArtists, items }),
    );
    return out.items;
  });
}

// 2. Decide cazurile nesigure (scor 0,6-0,9)

const VerdictSchema = z.object({
  verdicts: z.array(
    z.object({
      id: z.string(),
      same: z.boolean(),
      confidence: z.number(),
      reasons: z.array(z.string()),
    }),
  ),
});
export type Verdict = z.infer<typeof VerdictSchema>["verdicts"][number];

export interface PairInput {
  id: string;
  row: { title: string; artist?: string; isrc?: string; broadcaster?: string };
  track: { title: string; artists: string[]; featured: string[]; version?: string; isrc: string };
  fuzzyScore: number;
}

export function adjudicate(pairs: PairInput[]): Promise<Verdict[]> {
  return cached("adjudicate", pairs, async () => {
    const out = await ask(
      VerdictSchema,
      "Ești auditor de drepturi muzicale. Pentru fiecare pereche decide dacă rândul din lista de fonograme neidentificate " +
        "este aceeași înregistrare ca piesa din catalog. Ține cont de diacritice, transliterări, feat., greșeli de tipar și versiuni " +
        "(un remix sau un live NU este aceeași înregistrare ca originalul). confidence între 0 și 1. " +
        "reasons: 1-3 motive scurte, în română, pe care le poate citi un om.",
      JSON.stringify(pairs),
    );
    return out.verdicts;
  });
}

// 3. Extrage rândurile dintr-un PDF

const PdfRowsSchema = z.object({
  rows: z.array(
    z.object({
      page: z.number(),
      title: z.string(),
      artist: z.string().nullable(),
      isrc: z.string().nullable(),
      broadcaster: z.string().nullable(),
      plays: z.number().nullable(),
      hours: z.number().nullable(),
      amount: z.number().nullable(),
    }),
  ),
  period: z.string().nullable(),
  publishedAt: z.string().nullable(),
});
export type PdfRows = z.infer<typeof PdfRowsSchema>;

export function extractPdfRows(pdf: Buffer, hint: string): Promise<PdfRows> {
  return cached("pdf", { hash: crypto.createHash("sha256").update(pdf).digest("hex"), hint }, () =>
    ask(
      PdfRowsSchema,
      "Extragi tabelul dintr-o listă publică de fonograme sau opere neidentificate a unui organism de gestiune colectivă. " +
        "Un obiect per rând de tabel, cu numărul paginii. Copiază titlul și artistul exact cum apar, cu greșeli cu tot. " +
        "Câmpurile care lipsesc sunt null. period = perioada de difuzare la care se referă lista; publishedAt = data publicării (YYYY-MM-DD) dacă apare.",
      [
        { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf.toString("base64") } },
        { type: "text", text: `Sursă: ${hint}` },
      ],
      "medium",
    ),
  );
}

// 4. Verifică dacă un document găsit de crawler e o listă de neidentificate

const ClassifySchema = z.object({
  isUnidentifiedList: z.boolean(),
  period: z.string().nullable(),
  publishedAt: z.string().nullable(),
  reason: z.string(),
});
export type Classification = z.infer<typeof ClassifySchema>;

export function classifyDocument(input: { url: string; linkText: string; snippet: string }): Promise<Classification> {
  return cached("classify", input, () =>
    ask(
      ClassifySchema,
      "Primești un link găsit pe site-ul unui organism de gestiune colectivă (drepturi de autor / conexe) și un fragment din document. " +
        "Spune dacă e o listă de fonograme, opere sau difuzări neidentificate / nerepartizate (în orice limbă). " +
        "reason: o propoziție în română.",
      JSON.stringify(input),
    ),
  );
}

// 5. Scrisoarea de însoțire a cererii (etichetată „Generat cu AI” în PDF)

const LetterSchema = z.object({ letter: z.string() });

export function coverLetter(input: {
  ogc: string;
  holder: string;
  holderRole: string;
  tracks: { title: string; artists: string; isrc: string; period?: string }[];
}): Promise<string> {
  return cached("letter", input, async () => {
    const out = await ask(
      LetterSchema,
      "Scrii o scrisoare scurtă și formală, în română, prin care titularul revendică fonogramele de pe lista publică de neidentificate a OGC-ului. " +
        "Nu inventa sume, date, numere de contract sau date personale. Maximum 150 de cuvinte. Fără semnătură.",
      JSON.stringify(input),
    );
    return out.letter;
  });
}
