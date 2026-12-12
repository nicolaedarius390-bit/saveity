import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { DATA_DIR } from "./store.js";

// Toate apelurile la Claude trec prin Claude Code (`claude -p`), pe abonamentul celui logat cu `claude`.
// Nu folosim cheie API. Fiecare apel: fără tool-uri (doar Read pentru PDF), fără MCP, fără setări locale, fără sesiune salvată.

export const MODEL = "claude-opus-5-5";
const CACHE_DIR = path.join(DATA_DIR, "cache", "ai");
const CLAUDE_BIN = process.env.CLAUDE_BIN || "claude";
const TIMEOUT_MS = 5 * 60_000;

export class AiUnavailable extends Error {}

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

interface CliResult {
  is_error?: boolean;
  subtype?: string;
  result?: string;
  structured_output?: unknown;
}

function runClaude(args: string[], stdin: string, cwd: string): Promise<CliResult> {
  // Fără ANTHROPIC_API_KEY în mediu: CLI-ul folosește contul Claude Code (abonamentul), nu facturarea API.
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`claude -p a depășit ${TIMEOUT_MS / 1000}s`));
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(e.code === "ENOENT" ? new AiUnavailable(`nu găsesc „${CLAUDE_BIN}” (instalează Claude Code și rulează \`claude\` o dată ca să te loghezi)`) : e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(out) as CliResult);
      } catch {
        reject(new Error(`claude -p a ieșit cu codul ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(stdin);
  });
}

/** Schema JSON din zod, fără cheia $schema (CLI-ul nu o acceptă). */
function jsonSchema(schema: z.ZodTypeAny): string {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  return JSON.stringify(rest);
}

async function ask<S extends z.ZodTypeAny>(
  schema: S,
  system: string,
  prompt: string,
  opts: { effort?: "low" | "medium" | "high"; files?: { name: string; data: Buffer }[] } = {},
): Promise<z.infer<S>> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "royalty-radar-"));
  try {
    for (const f of opts.files ?? []) fs.writeFileSync(path.join(dir, f.name), f.data);
    const args = [
      "-p",
      "--model", MODEL,
      "--effort", opts.effort ?? "low",
      "--output-format", "json",
      "--json-schema", jsonSchema(schema),
      "--system-prompt", system,
      "--no-session-persistence",
      "--strict-mcp-config",
      "--setting-sources", "",
      ...(opts.files?.length ? ["--tools", "Read", "--allowedTools", "Read"] : ["--tools", ""]),
    ];
    const res = await runClaude(args, prompt, dir);
    if (res.is_error) throw new Error(`Claude Code: ${res.subtype ?? "eroare"} ${res.result ?? ""}`.trim());
    const parsed = schema.safeParse(res.structured_output);
    if (!parsed.success) throw new Error("Răspuns JSON invalid de la Claude");
    return parsed.data as z.infer<S>;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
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
  row: { title: string; artist?: string; authors?: string; isrc?: string; broadcaster?: string };
  track: { title: string; artists: string[]; featured: string[]; version?: string; isrc: string; writers?: string[] };
  fuzzyScore: number;
}

export function adjudicate(pairs: PairInput[]): Promise<Verdict[]> {
  return cached("adjudicate", pairs, async () => {
    const out = await ask(
      VerdictSchema,
      "Ești auditor de drepturi muzicale. Pentru fiecare pereche decide dacă rândul din lista de fonograme neidentificate " +
        "este aceeași înregistrare (sau, în listele de opere cu autori, aceeași operă) ca piesa din catalog. Ține cont de diacritice, transliterări, feat., greșeli de tipar și versiuni " +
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
      ref: z.string().nullable(),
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
      `Citește fișierul document.pdf din directorul curent și extrage tabelul. Sursă: ${hint}`,
      { effort: "medium", files: [{ name: "document.pdf", data: pdf }] },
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
