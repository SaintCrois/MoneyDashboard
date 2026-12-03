/** Types and calls for Tiny's endpoints (see docs/tiny-api.md). */

export interface DemoStock {
  ticker: string;
  name: string;
  window: { start: string; end: string; change_pct: number };
  /** News stored for that window: any, naming the company, and about its business. */
  news: { in_window: number; named: number; related: number };
}

export interface Demo {
  data_mode: "mock" | "real";
  stocks: DemoStock[];
  how_picked: string;
  simulated: string[];
  editable: boolean;
}

export interface NewsRow {
  published: string;
  source: string;
  title: string;
  url: string;
  summary: string;
}

export interface ImportResult {
  added: number;
  skipped_duplicate: number;
  errors: { row: number; problem: string }[];
}

export interface ReasonOption {
  id: string;
  text: string;
  kind: string;
  checkable: boolean;
  how_checked: string;
}

export interface NewsRef {
  id: number;
  title: string;
  source: string;
  url: string;
  published: string;
}

export type ReasonStatus = "same" | "changed" | "review" | "no_data" | "uncheckable";

export interface CheckedReason {
  id: string;
  text: string;
  kind: "metric" | "news" | "typed" | "none" | "unknown";
  status: ReasonStatus;
  status_label: string;
  data_date: string;
  note?: string;
  label?: string;
  unit?: string;
  at_buy?: number | null;
  latest?: number | null;
  ratio_label?: string;
  ratio_unit?: string;
  ratio_at_buy?: number | null;
  ratio_latest?: number | null;
  derived?: string;
  news?: NewsRef[];
  news_count?: number;
}

/** One sentence a model wrote about one news item and one recorded reason, after the checks. */
export interface AiItem {
  article_id: number;
  reason_id: string;
  relation: "supports" | "contradicts" | "unclear";
  relation_label: string;
  why: string;
  title: string;
  source: string;
  url: string;
  published: string;
}

export interface AiRead {
  connected: boolean;
  model?: string;
  items?: AiItem[];
  dropped?: Record<string, number>;
  read?: { articles: number; reasons: number };
  error?: string;
}

export interface MovePart {
  key: "market" | "group" | "company";
  label: string;
  pct: number;
}

export interface TraceStep {
  step: number;
  name: string;
  by: "code" | "ai";
  source: string;
  input: string;
  output: string | { reason: string; how: string; result: string }[];
}

export interface CheckResult {
  ticker: string;
  company: string;
  period: { start: string; end: string };
  data_mode: "mock" | "real";
  rule: { type: string; threshold_pct: number; change_pct: number; hit: boolean };
  reasons: CheckedReason[];
  summary: { move: string; reasons: string; note: string };
  evidence: {
    relevance: { news: NewsRef[]; count: number; meaning: string };
    potential_impact: {
      group: string;
      label: string;
      explanation: string;
      to_check: string[] | string;
      assumption: string;
      based_on_news: number;
    }[];
    market: {
      stock_pct: number;
      parts: MovePart[];
      explain: string;
      how_calculated: string;
      method: string;
      group: { code: string; name: string; peers: string[]; method: string } | null;
    };
  };
  trace: TraceStep[];
  ai: AiRead;
  limits: string[];
  disclaimer: string;
}

/** What the system reads, for the behind-the-scenes view. Counts and dates only. */
export interface Inventory {
  sources: {
    prices: { mode: "mock" | "real"; stocks: number; first_day: string | null; last_day: string | null };
    news: {
      articles: number;
      first_day: string | null;
      last_day: string | null;
      outlets: number;
      how: string;
      by_outlet: {
        source: string;
        articles: number;
        first_day: string | null;
        last_day: string | null;
        site: string | null;
        feed_host: string | null;
        last_checked: string | null;
        duplicates_skipped: number | null;
      }[];
    };
    sectors: { sectors: { code: string; name: string; stocks: number }[]; source: string | null; read_on: string | null };
    companies: number;
  };
  ai: { connected: boolean; model: string | null; note: string };
  storage: string;
}

/** One news source: a feed the system pulls, or an outlet that already has stored articles. */
export interface SourceRow {
  name: string;
  site: string | null;
  has_feed: boolean;
  pulling: boolean;
  custom: boolean;
  articles: number;
  first_day: string | null;
  last_day: string | null;
}

export interface FeedPreview {
  items: number;
  oldest: string | null;
  newest: string | null;
  samples: string[];
}

export interface PullResult {
  ingested: number;
  skipped_duplicate: number;
  sources: { name: string; ingested: number; skipped: number; parsed: number; status: string; error: string | null }[];
}

/** A reason the user recorded: an option from the list, or text they typed. */
export interface NotedReason {
  id: string;
  text: string;
  typed: boolean;
}

/** One recorded purchase. Kept in this browser only. */
export interface Note {
  id: string;
  ticker: string;
  name: string;
  bought_on: string;
  reasons: NotedReason[];
  threshold: number;
  created_at: string;
  /** Seconds from choosing the stock to saving, for the user test. */
  seconds: number;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    // The backend explains a refusal in plain words; pass that on to the screen.
    const detail = await res.json().then((body) => body?.detail, () => null);
    throw new Error(typeof detail === "string" ? detail : String(res.status));
  }
  return res.json() as Promise<T>;
}

const post = (path: string, body: unknown) =>
  fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const tinyApi = {
  demo: () => fetch("/api/tiny/demo").then((r) => json<Demo>(r)),
  pipeline: () => fetch("/api/tiny/pipeline").then((r) => json<Inventory>(r)),
  reasons: (ticker: string) =>
    fetch(`/api/tiny/reasons/${encodeURIComponent(ticker)}`).then((r) =>
      json<{ ticker: string; company: string; reasons: ReasonOption[] }>(r),
    ),
  /** `outlets` limits the news to the sources the visitor chose; null uses every source. */
  check: (note: Pick<Note, "ticker" | "bought_on" | "reasons" | "threshold">, asOf: string, outlets: string[] | null = null) =>
    post("/api/tiny/check", {
      ticker: note.ticker,
      bought_on: note.bought_on,
      as_of: asOf,
      reason_ids: note.reasons.map((r) => r.id),
      drop_threshold_pct: note.threshold,
      outlets,
    }).then((r) => json<CheckResult>(r)),
  sources: () => fetch("/api/tiny/sources").then((r) => json<{ editable: boolean; sources: SourceRow[] }>(r)),
  previewSource: (url: string) => post("/api/tiny/sources/preview", { url }).then((r) => json<FeedPreview>(r)),
  addSource: (name: string, url: string) => post("/api/tiny/sources", { name, url }).then((r) => json<FeedPreview & { name: string }>(r)),
  removeSource: (name: string) =>
    fetch(`/api/tiny/sources/${encodeURIComponent(name)}`, { method: "DELETE" }).then((r) => json<{ removed: string }>(r)),
  addNews: (row: NewsRow) => post("/api/tiny/news", row).then((r) => json<ImportResult>(r)),
  importNews: (csv: string) => post("/api/tiny/news/import", { csv }).then((r) => json<ImportResult>(r)),
  pullSources: (names: string[]) => post("/api/tiny/sources/pull", { names }).then((r) => json<PullResult>(r)),
};

const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/** "2025-02-05" -> "5 ก.พ. 68" (Buddhist year, two digits). */
export function thaiDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1]} ${String((y + 543) % 100).padStart(2, "0")}`;
}

/** "-52.0%" with an explicit sign, one decimal. */
export function signedPct(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)}%`;
}

/** "ลง 52.0%" or "ขึ้น 3.1%", for sentences. */
export function movedPct(value: number): string {
  return `${value < 0 ? "ลง" : "ขึ้น"} ${Math.abs(value).toFixed(1)}%`;
}
