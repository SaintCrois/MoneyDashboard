/** Types and calls for Tiny's endpoints (see docs/tiny-api.md). */

export interface DemoStock {
  ticker: string;
  name: string;
  /** For a demo stock, its steepest fall in the data; for any other stock, the last six months (change_pct null). */
  window: { start: string; end: string; change_pct: number | null };
  /** News stored for that window: any, naming the company, and about its business. Not counted for the full stock list (zeros). */
  news: { in_window: number; named: number; related: number };
}

export interface Demo {
  data_mode: "mock" | "real";
  /** First and last day with prices in the data in use. */
  price_days: { first: string | null; last: string | null };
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

/** What a pasted page declares about itself. Read on a team machine only; nothing is stored on the server. */
export interface PageRead {
  url: string;
  title: string;
  site: string;
  published: string | null;
  description?: string;
}

/** One piece of a pasted post: the post's own words, the pile it belongs to, and the checkable reason it touches. */
export interface PostClaim {
  quote: string;
  kind: "fact" | "opinion" | "forecast" | "unsorted";
  /** "" when the piece touches none of the reasons Tiny can check. */
  option_id: string;
}
/** A pasted post, sorted by rule or by a model. Tiny does not say whether the post is true. */
export interface PostSplit {
  ticker: string;
  by: "rule" | "ai";
  claims: PostClaim[];
  counts: Record<PostClaim["kind"], number>;
  missing: { id: string; text: string }[];
  kinds: Record<string, string>;
  ai: { connected: boolean; state: "off" | "locked" | "called" | "limit" | "failed"; note?: string; model?: string; dropped?: number };
  note: string;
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

/** The model's reading of all the news about one recorded reason, after the checks. */
export interface AiOverview {
  reason_id: string;
  lean: "supports" | "contradicts" | "mixed" | "unclear";
  lean_label: string;
  /** What the news say. */
  summary: string;
  /** The model's own view of where the business stands against the reason. Never about the share price. */
  view: string;
  /** How many checked news items this rests on. */
  based_on: number;
}

export interface AiRead {
  connected: boolean;
  overview?: AiOverview[];
  /** The news items that were sent to the model for this reading, so every sentence can be traced. */
  sources?: NewsRef[];
  /** What the news as a whole are about, and what they raise that the person did not record. After the checks. */
  brief?: { summary?: string; not_recorded?: string };
  /** How many of the news items the model tied to a recorded reason, and how many it said are not about any. */
  counts?: { related: number; unrelated: number };
  /** What happened at the AI step of this check. "called" and "stored" are the two cases where a model's reading is shown. */
  state?: "off" | "nothing_to_read" | "locked" | "stored" | "called" | "limit" | "failed";
  model?: string;
  items?: AiItem[];
  dropped?: Record<string, number>;
  read?: { articles: number; reasons: number };
  error?: string;
  /** True when the model was not used because nobody asked for the AI reading of this check. */
  locked?: boolean;
  /** With `locked`: whether asking takes the team's code on this server. */
  needs_code?: boolean;
  note?: string;
  /** True when this is a reading the model made earlier; no new call was made. */
  stored?: boolean;
  read_on?: string | null;
}

/** Whether the model is set up, and what asking for an AI reading takes on this server. */
export interface AiSession {
  ai_connected: boolean;
  code_required: boolean;
  /** False when a code is required but none is set, so nobody can ask for AI here. */
  can_ask: boolean;
  /** A visitor may bring their own provider key; this says which provider and model it is used with. */
  own_key?: { allowed: boolean; provider: string; model: string };
}

/**
 * What a request for an AI reading carries: the team's code, or the visitor's own provider key.
 * Either is sent with that one request only.
 */
export interface AiAsk {
  code?: string;
  key?: string;
}

/** Figures anyone can count again, from the server's own tables. */
export interface AiStats {
  today: { calls: number; input_tokens: number; output_tokens: number; daily_limit: number };
  stored: { readings: number; sentences_kept: number; sentences_cut: number; cut_by_reason: Record<string, number> };
  note: string;
}

/** One bar of the comparison: the stock, its same-sector peers, or the market. */
export interface CompareBar {
  key: "stock" | "peers" | "market";
  label: string;
  pct: number;
}

/** How far the stock moved from the peers or the market, in percentage points, already worded. */
export interface CompareGap {
  key: "peers" | "market";
  label: string;
  points: number;
  text: string;
}

export interface TraceStep {
  step: number;
  name: string;
  by: "code" | "ai";
  source: string;
  input: string;
  output: string | { reason: string; how: string; result: string }[];
}

/** One set of results a company announced: the figures as reported, and where they were read. */
export interface AnnouncedResult {
  period: string;
  announced: string;
  state: "down" | "loss" | "up" | "same" | "told";
  state_label: string;
  text: string;
  net_profit_mb: number | null;
  change_pct: number | null;
  revenue_mb: number | null;
  /** "ล้านบาท" for Thai companies, "ล้านดอลลาร์" for foreign ones. */
  unit?: string;
  source: string;
  url: string;
}
/** Results announced while the user held or watched the stock. Code and a table of figures; no model. */
export interface Fundamentals {
  available: boolean;
  items: AnnouncedResult[];
  /** How many of them show net profit down past the threshold, or a loss. */
  flagged: number;
  threshold_pct?: number;
  note: string;
}

export interface CheckResult {
  fundamentals?: Fundamentals;
  ticker: string;
  company: string;
  period: { start: string; end: string };
  data_mode: "mock" | "real";
  rule: { type: string; threshold_pct: number; change_pct: number; hit: boolean };
  reasons: CheckedReason[];
  triggers?: Trigger[];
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
      bars: CompareBar[];
      gaps: CompareGap[];
      explain: string;
      /** Why this is a comparison and not an explanation of the cause. */
      caution: string;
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
  ai: {
    connected: boolean;
    model: string | null;
    note: string;
    code_required?: boolean;
    usage_today?: { calls: number; input_tokens: number; output_tokens: number; daily_limit: number };
  };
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

/** One recorded purchase on the dashboard, as of the last day with prices. */
export interface OverviewHolding {
  id: string;
  ticker: string;
  name: string;
  bought_on: string;
  threshold: number;
  stage?: Stage;
  period: { start: string; end: string };
  days_held: number;
  change_pct: number;
  hit: boolean;
  /** The first day the stock was down by the user's level or more, or null when it never was. */
  crossed_on: string | null;
  triggers?: Trigger[];
  bars: CompareBar[];
  gaps: CompareGap[];
  reasons: { id: string; text: string; kind: string; status: ReasonStatus; status_label: string }[];
  news: { in_period: number; named: number; related: number; latest: NewsRef[] };
  /** The related news by Thai day, newest first, with up to three of each day's items. "named": the item names the company itself. */
  news_days?: NewsDay[];
  /** Returns since the first day, in percent, at the same sampled days. */
  series: { days: string[]; stock: number[]; market: (number | null)[]; peers: (number | null)[] | null };
}

export interface NewsDay {
  day: string;
  count: number;
  named: number;
  items: { id: number; title: string; source: string; url: string; named: boolean }[];
}

export interface Overview {
  as_of: string;
  data_mode: "mock" | "real";
  totals: { holdings: number; hit: number; changed_reasons: number; related_news: number };
  holdings: (OverviewHolding | { id: string; ticker: string; bought_on: string; threshold: number; error: string })[];
  feed: (NewsRef & { tickers: string[] })[];
  note: string;
}

/** A reason the user recorded: an option from the list, or text they typed. */
export interface NotedReason {
  id: string;
  text: string;
  typed: boolean;
}

/** One recorded purchase. Kept in this browser only. */
/** What the user asked Tiny to come back on, besides the fall in price they always set. */
export interface NoteAlerts {
  rise_pct?: number | null;
  /** A figure behind a recorded reason changed. */
  evidence?: boolean;
  /** News about a recorded reason appeared. */
  news?: boolean;
  every_months?: number | null;
  /** The user's own words. Kept and shown; nothing watches for it. */
  typed?: string | null;
}

/** One signal the user set, and whether it has happened by the day of the check. */
export interface Trigger {
  key: "drop" | "rise" | "evidence" | "news" | "time" | "typed";
  label: string;
  state: "fired" | "waiting" | "uncheckable";
  when: string | null;
  detail: string;
}

/** "holding" is a stock the user bought. "watching" is one they are looking at and have not bought. */
export type Stage = "holding" | "watching";
/** Where the idea came from, in the user's own answer. */
export type IdeaFrom = "self" | "friend" | "social" | "research" | "ai" | "other";
/** What the user said they intend to do if the reason stops being true. Their plan, never Tiny's advice. */
export interface NotePlan {
  choice: "review" | "talk" | null;
  text?: string | null;
}

export interface Note {
  id: string;
  ticker: string;
  name: string;
  /** The purchase day, or for a watched stock the day the user started watching. */
  bought_on: string;
  stage?: Stage;
  idea_from?: IdeaFrom;
  /** With idea_from "other": where the idea came from, in the user's own words. */
  idea_text?: string;
  /** The page the idea came from, when the user pasted its link: what the page says about itself. */
  idea_link?: PageRead;
  /** Money put into this stock, in baht, when the user's portfolio says so. Stays in this browser. */
  amount?: number;
  plan?: NotePlan;
  reasons: NotedReason[];
  /** Call back when the price is down this many percent since the purchase. */
  threshold: number;
  alerts?: NoteAlerts;
  created_at: string;
  /** Seconds from choosing the stock to saving, for the user test. */
  seconds: number;
}

/** A refused or failed call. `status` is the HTTP status, or 0 when the server could not be reached. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** True when a value read back from browser storage still has the shape of a note. */
export function isNote(value: unknown): value is Note {
  const note = value as Partial<Note> | null;
  return (
    !!note &&
    typeof note.id === "string" &&
    typeof note.ticker === "string" &&
    typeof note.bought_on === "string" &&
    typeof note.threshold === "number" &&
    Array.isArray(note.reasons) &&
    note.reasons.every((r) => !!r && typeof r.id === "string" && typeof r.text === "string")
  );
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    // The backend explains a refusal in plain words; pass that on to the screen.
    const detail = await res.json().then((body) => body?.detail, () => null);
    throw new ApiError(typeof detail === "string" ? detail : String(res.status), res.status);
  }
  return res.json() as Promise<T>;
}

/** What to tell the user when a check did not come back. 404 is the backend saying it has no prices there. */
export function checkProblem(error: unknown): string {
  return error instanceof ApiError && error.status === 404
    ? "ไทนี่หาราคาของช่วงนี้ไม่เจอ ลองเลือกวันอื่น"
    : "ไทนี่เช็กไม่สำเร็จ ลองอีกครั้ง";
}

/** The request fields for an AI reading. An own key wins over a code: nothing of the team's is spent. */
function askFields(ask?: AiAsk): { ai_key?: string; ai_code?: string } {
  if (!ask) return {};
  if (ask.key) return { ai_key: ask.key };
  return ask.code === undefined ? {} : { ai_code: ask.code };
}

/** The words for the day counting starts from: the purchase day, or the day the user started watching. */
export function stageWords(stage?: Stage) {
  return stage === "watching"
    ? { day: "วันที่เริ่มดู", since: "นับจากวันที่คุณเริ่มดู", did: "เริ่มดู", during: "ในช่วงที่ดูอยู่", state: "กำลังดูอยู่ ยังไม่ซื้อ" }
    : { day: "วันที่ซื้อ", since: "นับจากวันที่คุณซื้อ", did: "ซื้อ", during: "ในช่วงที่ถือ", state: "ซื้อแล้ว" };
}

/** A sentence the server wrote for a purchase, reworded for a stock that is only being watched. */
export function forStage(text: string, stage?: Stage): string {
  return stage === "watching" ? text.replaceAll("วันที่ซื้อ", "วันที่เริ่มดู").replaceAll("ในช่วงที่ถือ", "ในช่วงที่ดูอยู่") : text;
}

const post = (path: string, body: unknown) =>
  fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const tinyApi = {
  demo: () => fetch("/api/tiny/demo").then((r) => json<Demo>(r)),
  /** Every stock this server can check, for the "another stock" field. */
  stocks: () =>
    fetch("/api/tiny/stocks")
      .then((r) => json<{ stocks: Omit<DemoStock, "news">[] }>(r))
      .then((got) => ({ stocks: got.stocks.map((s): DemoStock => ({ ...s, news: { in_window: 0, named: 0, related: 0 } })) })),
  pipeline: () => fetch("/api/tiny/pipeline").then((r) => json<Inventory>(r)),
  reasons: (ticker: string) =>
    fetch(`/api/tiny/reasons/${encodeURIComponent(ticker)}`).then((r) =>
      json<{ ticker: string; company: string; reasons: ReasonOption[] }>(r),
    ),
  /** `outlets` limits the news to the sources the visitor chose; null uses every source. */
  /**
   * `ask` is given only when the person asked for the AI reading of this check: the team's
   * code they typed, or their own provider key. Without it the check runs on code alone.
   */
  check: (
    note: Pick<Note, "ticker" | "bought_on" | "reasons" | "threshold" | "alerts" | "stage">,
    asOf: string,
    outlets: string[] | null = null,
    ask?: AiAsk,
  ) =>
    post("/api/tiny/check", {
      ticker: note.ticker,
      bought_on: note.bought_on,
      as_of: asOf,
      reason_ids: note.reasons.map((r) => r.id),
      drop_threshold_pct: note.threshold,
      outlets,
      ...(note.alerts ? { alerts: note.alerts } : {}),
      ...(note.stage === "watching" ? { stage: "watching" } : {}),
      ...askFields(ask),
    }).then((r) => json<CheckResult>(r)),
  /** Which checkable options a reason typed in the user's own words is close to. The user decides. */
  match: (ticker: string, text: string, ask: AiAsk) =>
    post("/api/tiny/match", { ticker, text, ...askFields(ask) }).then((r) =>
      json<{ connected: boolean; locked?: boolean; used_up?: boolean; error?: string; options: ReasonOption[] }>(r),
    ),
  /** A pasted post sorted into what can be checked, opinion and forecast. By rule unless `ask` is given. */
  sortPost: (ticker: string, text: string, ask?: AiAsk) =>
    post("/api/tiny/post", { ticker, text, ...(ask ? askFields(ask) : {}) }).then((r) => json<PostSplit>(r)),
  /** Read a pasted link's headline, outlet and date. */
  readLink: (url: string) => post("/api/tiny/link", { url }).then((r) => json<PageRead>(r)),
  stats: () => fetch("/api/tiny/stats").then((r) => json<AiStats>(r)),
  /** Every recorded purchase side by side. Code only: this never asks for the AI reading. */
  overview: (notes: Pick<Note, "id" | "ticker" | "bought_on" | "reasons" | "threshold" | "alerts" | "stage">[], outlets: string[] | null = null) =>
    post("/api/tiny/overview", {
      holdings: notes.slice(0, 30).map((note) => ({
        id: note.id,
        ticker: note.ticker,
        bought_on: note.bought_on,
        threshold: note.threshold,
        reason_ids: note.reasons.map((r) => r.id),
        ...(note.alerts ? { alerts: note.alerts } : {}),
        ...(note.stage === "watching" ? { stage: "watching" } : {}),
      })),
      outlets,
    }).then((r) => json<Overview>(r)),
  sources: () => fetch("/api/tiny/sources").then((r) => json<{ editable: boolean; sources: SourceRow[] }>(r)),
  previewSource: (url: string) => post("/api/tiny/sources/preview", { url }).then((r) => json<FeedPreview>(r)),
  addSource: (name: string, url: string) => post("/api/tiny/sources", { name, url }).then((r) => json<FeedPreview & { name: string }>(r)),
  removeSource: (name: string) =>
    fetch(`/api/tiny/sources/${encodeURIComponent(name)}`, { method: "DELETE" }).then((r) => json<{ removed: string }>(r)),
  addNews: (row: NewsRow) => post("/api/tiny/news", row).then((r) => json<ImportResult>(r)),
  importNews: (csv: string) => post("/api/tiny/news/import", { csv }).then((r) => json<ImportResult>(r)),
  session: () => fetch("/api/tiny/session").then((r) => json<AiSession>(r)),
  pullSources: (names: string[]) => post("/api/tiny/sources/pull", { names }).then((r) => json<PullResult>(r)),
};

/** Today as "2026-12-04" on this device's clock, for the upper bound of a date field. */
export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/** "2026-01-05" -> "5 ม.ค. 69" (Buddhist year, two digits). */
export function thaiDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1]} ${String((y + 543) % 100).padStart(2, "0")}`;
}

/** "-30.0%" with an explicit sign, one decimal. */
export function signedPct(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)}%`;
}

/** "ลง 30.0%" or "ขึ้น 3.1%", for sentences. */
export function movedPct(value: number): string {
  return `${value < 0 ? "ลง" : "ขึ้น"} ${Math.abs(value).toFixed(1)}%`;
}
