import * as cheerio from "cheerio";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { extractPdfRows } from "../ai.js";
import type { SourceFormat } from "../types.js";
import { rowsFromTable, type RawRow } from "./columns.js";

export interface Extracted {
  rows: RawRow[];
  period?: string;
  publishedAt?: string;
}

export function fromHtml(html: string): Extracted {
  const $ = cheerio.load(html);
  const rows: RawRow[] = [];
  $("table").each((_, table) => {
    const grid: string[][] = [];
    $(table)
      .find("tr")
      .each((__, tr) => {
        grid.push($(tr).find("th,td").map((___, c) => $(c).text().trim()).get());
      });
    rows.push(...rowsFromTable(grid));
  });
  return { rows };
}

export async function fromExcel(buf: Buffer): Promise<Extracted> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const rows: RawRow[] = [];
  wb.eachSheet((sheet) => {
    const grid: unknown[][] = [];
    sheet.eachRow({ includeEmpty: true }, (row) => {
      const values = row.values as unknown[];
      grid.push(values.slice(1).map((v) => (v && typeof v === "object" && "text" in v ? (v as { text: string }).text : v)));
    });
    rows.push(...rowsFromTable(grid));
  });
  return { rows };
}

export function fromCsv(text: string): Extracted {
  const parsed = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true });
  return { rows: rowsFromTable(parsed.data) };
}

export async function fromPdf(buf: Buffer, hint: string): Promise<Extracted> {
  const out = await extractPdfRows(buf, hint);
  return {
    rows: out.rows.map((r, i) => ({
      title: r.title,
      artist: r.artist ?? undefined,
      isrc: r.isrc ?? undefined,
      broadcaster: r.broadcaster ?? undefined,
      plays: r.plays ?? undefined,
      hours: r.hours ?? undefined,
      amount: r.amount ?? undefined,
      page: r.page,
      row: i + 1,
    })),
    period: out.period ?? undefined,
    publishedAt: out.publishedAt ?? undefined,
  };
}

export async function extract(format: SourceFormat, buf: Buffer, hint: string): Promise<Extracted> {
  switch (format) {
    case "html":
      return fromHtml(buf.toString("utf8"));
    case "xlsx":
      return fromExcel(buf);
    case "csv":
      return fromCsv(buf.toString("utf8"));
    case "pdf":
      return fromPdf(buf, hint);
  }
}
