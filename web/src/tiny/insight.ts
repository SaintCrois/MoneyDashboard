import { isNote, type IdeaFrom, type Note } from "../tinyApi";
import { IDEA_LABEL, ideaText, planText, type Portfolio } from "./model";

/**
 * Counts over the records kept in this browser: which reasons were written down, where the
 * ideas came from, and how the records were completed. The same counting serves two views:
 * the user sees which of their stocks lean on one reason, and the broker's view shows, in
 * aggregate and without names, why customers bought.
 */

export interface Tally {
  label: string;
  count: number;
  /** The stocks behind this row, for the user's own view. */
  tickers: string[];
}

function tally(rows: { label: string; ticker: string }[]): Tally[] {
  const byLabel = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!byLabel.has(row.label)) byLabel.set(row.label, new Set());
    byLabel.get(row.label)!.add(row.ticker);
  }
  return [...byLabel.entries()]
    .map(([label, tickers]) => ({ label, count: tickers.size, tickers: [...tickers].sort() }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "th"));
}

/** How many different stocks rest on each recorded reason. A typed reason counts under "พิมพ์เอง". */
export function reasonTally(notes: Note[]): Tally[] {
  return tally(notes.flatMap((note) => note.reasons.map((reason) => ({ label: reason.typed ? "เหตุผลที่พิมพ์เอง" : reason.text, ticker: note.ticker }))));
}

/** Reasons that more than one of the user's stocks rest on. */
export function sharedReasons(notes: Note[]): Tally[] {
  return reasonTally(notes.filter((note) => note.reasons.length)).filter((row) => row.count > 1 && row.label !== "เหตุผลที่พิมพ์เอง");
}

/** Where the ideas came from, among the records that say. */
export function ideaTally(notes: Note[]): Tally[] {
  return tally(notes.filter((note) => note.idea_from).map((note) => ({ label: IDEA_LABEL[note.idea_from as IdeaFrom], ticker: note.id })));
}

/** How the records made by a person (not the sample ones) were completed, for the user test. */
export function recordSummary(notes: Note[]) {
  const made = notes.filter((note) => note.seconds > 0);
  const share = (count: number) => (made.length ? Math.round((count / made.length) * 100) : 0);
  const withSource = made.filter((note) => note.idea_from).length;
  const withWrongIf = made.filter((note) => note.alerts?.evidence || note.alerts?.news || (note.alerts?.typed ?? "").trim()).length;
  const withPlan = made.filter((note) => planText(note.plan)).length;
  const watching = made.filter((note) => note.stage === "watching").length;
  const typedOnly = made.filter((note) => note.reasons.length > 0 && note.reasons.every((reason) => reason.typed)).length;
  return {
    made: made.length,
    average: made.length ? Math.round(made.reduce((sum, note) => sum + note.seconds, 0) / made.length) : null,
    rows: [
      { label: "บอกว่าได้ไอเดียมาจากไหน", count: withSource, share: share(withSource) },
      { label: "บอกว่าอะไรจะทำให้เหตุผลไม่จริง", count: withWrongIf, share: share(withWrongIf) },
      { label: "ตั้งแผนของตัวเอง", count: withPlan, share: share(withPlan) },
      { label: "จดหุ้นที่ยังไม่ซื้อ", count: watching, share: share(watching) },
      { label: "มีแต่เหตุผลที่พิมพ์เอง ซึ่งระบบยังเช็กให้ไม่ได้", count: typedOnly, share: share(typedOnly) },
    ],
  };
}

/** One line per record, tab-separated, for pasting into a sheet. No names: only what was recorded. */
export function recordsAsText(notes: Note[]): string {
  const head = ["หุ้น", "สถานะ", "ที่มาของไอเดีย", "จำนวนเหตุผล", "เหตุผลที่พิมพ์เอง", "สิ่งที่จะทำให้เหตุผลไม่จริง", "แผนของตัวเอง", "วินาทีที่ใช้จด"];
  const lines = notes
    .filter((note) => note.seconds > 0)
    .map((note) =>
      [
        note.ticker,
        note.stage === "watching" ? "กำลังดู" : "ซื้อแล้ว",
        ideaText(note),
        String(note.reasons.length),
        String(note.reasons.filter((reason) => reason.typed).length),
        [note.alerts?.evidence ? "ตัวเลขเปลี่ยน" : "", note.alerts?.news ? "มีข่าว" : "", (note.alerts?.typed ?? "").trim()].filter(Boolean).join(" และ "),
        planText(note.plan),
        String(note.seconds),
      ]
        .map((cell) => cell.replace(/[\t\n]/g, " "))
        .join("\t"),
    );
  return [head.join("\t"), ...lines].join("\n");
}

/** The records kept in this browser, read when asked. Anything that lost its shape is left out. */
export function readNotes(): Note[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem("tiny.notes") ?? "[]");
    return Array.isArray(stored) ? stored.filter(isNote) : [];
  } catch {
    return [];
  }
}

/** A stock recorded twice for the same day is one record; the newer one replaces the older. */
export const sameRecord = (note: Note) => `${note.ticker}|${note.bought_on}`;

/** Notes are kept newest first, so the first of each stock and day is the latest record. */
export function latestRecords(notes: Note[]): Note[] {
  const seen = new Set<string>();
  return notes.filter((note) => !seen.has(sameRecord(note)) && seen.add(sameRecord(note)));
}

/** One stock of the portfolio with its share of the money, and the reasons recorded for it (none when not recorded yet). */
export interface PortfolioRow {
  ticker: string;
  name: string;
  amount: number;
  /** Percent of the money in the portfolio, a whole number. */
  weight: number;
  reasons: string[];
}

export function portfolioRows(portfolio: Portfolio | null, notes: Note[]): PortfolioRow[] {
  const items = portfolio?.items ?? [];
  const total = items.reduce((sum, item) => sum + item.amount, 0);
  if (!total) return [];
  // Every screen that shows the portfolio reads the same records, so it lists the same reasons.
  const kept = latestRecords(notes);
  return items.map((item) => ({
    ...item,
    weight: Math.round((item.amount / total) * 100),
    reasons: [...new Set(kept.filter((note) => note.ticker === item.ticker).flatMap((note) => note.reasons.map((reason) => reason.text)))],
  }));
}

/** Percent of the portfolio's money that sits in stocks with at least one recorded reason. */
export function moneyWithReasons(rows: PortfolioRow[]): number {
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  return total ? Math.round((rows.filter((row) => row.reasons.length).reduce((sum, row) => sum + row.amount, 0) / total) * 100) : 0;
}

/** This stock's share of the money in the portfolio, or null when it is not in it. */
export function weightOf(portfolio: Portfolio | null, ticker: string): number | null {
  return portfolioRows(portfolio, []).find((row) => row.ticker === ticker)?.weight ?? null;
}
