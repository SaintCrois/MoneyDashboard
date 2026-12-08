import { type CheckResult, type IdeaFrom, type Note, type NotedReason, type NotePlan, type PostSplit, type TraceStep } from "../tinyApi";

/** Shared constants and shapes for Tiny's chat and its behind-the-scenes view. */

/** Quick picks for the fall that brings Tiny back. Any level in LEVEL_LIMITS can be typed instead. */
export const THRESHOLDS = [10, 15, 20];
/** What the backend accepts for each number the user may type. */
export const LEVEL_LIMITS = { drop: { min: 1, max: 90 }, rise: { min: 1, max: 500 }, months: { min: 1, max: 24 } } as const;
export const DEFAULT_RISE_PCT = 20;
export const DEFAULT_MONTHS = 3;

/** The number typed in a level field, or null when it is empty, not a number or outside the limits. */
export function typedLevel(text: string, limits: { min: number; max: number }, whole = false): number | null {
  const cleaned = text.trim().replace("%", "");
  if (!/^\d+(\.\d)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (whole && !Number.isInteger(value)) return null;
  return value >= limits.min && value <= limits.max ? value : null;
}
/** The other signals a user can add when recording a purchase. Each is checked by code. */
export const EXTRA_SIGNALS = [
  { key: "evidence", label: "ตัวเลขของเหตุผลเปลี่ยน", hint: "เช่น ปันผลต่อหุ้นหรือกำไรต่อหุ้นลดลง แม้ราคายังไม่ลง" },
  { key: "news", label: "มีข่าวที่เกี่ยวกับเหตุผล", hint: "ข่าวใหม่ในเรื่องที่คุณจดไว้เป็นเหตุผล" },
  { key: "rise", label: "ราคาขึ้นเกินระดับที่ตั้ง", hint: "ตอนกำไรก็ควรถามว่าเหตุผลเดิมยังอยู่ไหม" },
  { key: "time", label: "ครบรอบตามเวลา", hint: "ทบทวนตามรอบ แม้ไม่มีอะไรเกิดขึ้น" },
] as const;
export type ExtraSignal = (typeof EXTRA_SIGNALS)[number]["key"];
export const AUTO_BEAT_MS = 1300;
/** Which news sources this browser's checks use. null means every source. */
export const OUTLETS_KEY = "tiny.outlets";
export const SIMULATED_NOTE = "LINE บัญชี Trinity ผู้แนะนำการลงทุน และการอ่านรูปหน้าพอร์ต เป็นของจำลองในต้นแบบนี้";

/**
 * The user's portfolio, as Tiny would read it from a picture of their broker's portfolio
 * screen. In this prototype nothing is read from a picture: pressing the button sends a
 * prepared sample, and every place that shows it says so. It stays in this browser.
 */
export const PORTFOLIO_KEY = "tiny.portfolio";
export interface Holding {
  ticker: string;
  name: string;
  /** Money put into the stock, in baht. */
  amount: number;
}
export interface Portfolio {
  items: Holding[];
  source: "sample";
  at: string;
}
/** Round amounts for the sample portfolio, largest first. Made up; they come from no data file. */
export const SAMPLE_AMOUNTS = [40000, 30000, 20000, 10000];

export type Step = "stock" | "port" | "bought" | "idea" | "post" | "reasons" | "rule" | "plan" | "saved" | "checking" | "checked";

/** Where the idea came from. One tap; it is the user's own answer, not a reason and not judged. */
export const IDEA_SOURCES: { key: IdeaFrom; label: string }[] = [
  { key: "self", label: "คิดและหาข้อมูลเอง" },
  { key: "friend", label: "คนรู้จักบอก" },
  { key: "social", label: "คลิปหรือโพสต์ในโซเชียล" },
  { key: "research", label: "บทวิเคราะห์ของโบรกเกอร์" },
  { key: "ai", label: "ถาม AI" },
];
export const IDEA_LABEL = { ...Object.fromEntries(IDEA_SOURCES.map((item) => [item.key, item.label])), other: "อื่น ๆ ที่พิมพ์เอง" } as Record<IdeaFrom, string>;

/** Where the idea came from, as the user said it: the option they tapped, or the words they typed. */
export function ideaText(note: Pick<Note, "idea_from" | "idea_text">): string {
  if (!note.idea_from) return "";
  return note.idea_from === "other" ? (note.idea_text ?? "").trim() || IDEA_LABEL.other : IDEA_LABEL[note.idea_from];
}

/**
 * What the user intends to do if the reason stops being true. These are the user's own
 * plans; Tiny repeats them back on the day of the check and never suggests one.
 */
export const PLAN_CHOICES: { key: "review" | "talk"; label: string }[] = [
  { key: "review", label: "กลับมาทบทวนเองก่อน" },
  { key: "talk", label: "ขอคุยกับผู้แนะนำ" },
];

/** The plan in the user's words, or "" when none was set. */
export function planText(plan?: NotePlan): string {
  if (!plan) return "";
  const chosen = PLAN_CHOICES.find((item) => item.key === plan.choice)?.label ?? "";
  const typed = (plan.text ?? "").trim();
  return [chosen, typed].filter(Boolean).join(" และ ");
}

/** Where the check a person opened in full is kept, so the full page shows exactly what the chat showed. */
export const FULL_CHECK_KEY = "tiny.fullCheck";
export interface FullCheck {
  note: Note;
  result: CheckResult;
}

/** `at` is the clock time the message appeared, shown beside the bubble as in a messaging app. */
export type Msg =
  | { id: number; at?: string; from: "tiny" | "me"; kind: "text"; text: string; sub?: string; link?: { href: string; label: string } }
  | { id: number; at?: string; from: "me"; kind: "shot"; items: Holding[] }
  | { id: number; at?: string; from: "tiny"; kind: "port"; items: Holding[] }
  | { id: number; at?: string; from: "tiny"; kind: "post"; split: PostSplit }
  | { id: number; at?: string; from: "tiny"; kind: "card"; note: Note; result: CheckResult }
  | { id: number; at?: string; from: "tiny"; kind: "consent"; note: Note; result: CheckResult; answered?: "yes" | "no" }
  | { id: number; at?: string; from: "tiny"; kind: "handoff"; note: Note; result: CheckResult };

/** Omit that keeps each member of a union separate. */
export type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** One call to the backend, shown in the behind-the-scenes view. */
export interface Call {
  id: number;
  label: string;
  ms: number;
  ok: boolean;
  summary: string;
}

/** What the chat has gathered so far and what the system did with it. */
export interface Behind {
  ticker: string | null;
  bought: string | null;
  reasons: NotedReason[];
  threshold: number | null;
  step: Step;
  result: CheckResult | null;
  /** True once the chat holds more than Tiny's opening messages, so there is something to clear. */
  started: boolean;
}

export const EMPTY_BEHIND: Behind = { ticker: null, bought: null, reasons: [], threshold: null, step: "stock", result: null, started: false };

/** The flow map sends this event to the newest result card, naming the part to bring into view. */
export const SHOW_PART_EVENT = "tiny:show-part";

export interface LastCheck {
  /** True when a model's reading was shown in that check. */
  ai_used?: boolean;
  ticker: string;
  period: { start: string; end: string };
  data_mode: "mock" | "real";
  trace: TraceStep[];
}

export const PIPELINE = [
  ["อ่านราคา", "โค้ดอ่านราคาปิดรายวันของหุ้นที่จด ตั้งแต่วันที่ซื้อถึงวันที่เช็ก", "ราคาหุ้นรายวัน"],
  [
    "เทียบกับตลาดและหุ้นกลุ่มเดียวกัน",
    "คิดว่าหุ้นขยับเท่าไร แล้ววางเทียบกับที่ตลาดและหุ้นกลุ่มเดียวกันขยับในช่วงเดียวกัน เป็นการเทียบ ไม่ใช่การหาสาเหตุ",
    "ราคาหุ้นรายวัน กับรายชื่อหุ้นในหมวดธุรกิจ",
  ],
  ["เทียบกับระดับที่ตั้งไว้", "ถ้าราคาลงเกินระดับที่ผู้ใช้ตั้งเอง ไทนี่จึงกลับมาเช็ก", "สิ่งที่ผู้ใช้จด"],
  ["เลือกข่าวในช่วงที่ถือ", "เอาเฉพาะข่าวที่ออกระหว่างวันที่ซื้อกับวันที่เช็ก", "ข่าว"],
  ["จับคู่ข่าวกับบริษัท", "ใช้คำสำคัญของบริษัทและของกลุ่มธุรกิจ แยกข่าวที่เอ่ยชื่อตรง ๆ ออกจากข่าวที่เกี่ยวกับธุรกิจ", "ข่าว กับคำสำคัญของแต่ละบริษัท"],
  [
    "เทียบกับเหตุผลที่จด",
    "เหตุผลแบบตัวเลขเทียบปันผล กำไร และมูลค่าทางบัญชีต่อหุ้น เหตุผลแบบธุรกิจหาข่าวเรื่องนั้นมาให้อ่าน",
    "ผลของขั้นที่ 1 ถึง 5 กับสิ่งที่ผู้ใช้จด",
  ],
  ["ให้ AI อ่านข่าวเทียบกับเหตุผล", "ขั้นนี้ยังไม่ทำงาน ตอนนี้ผลทั้งหมดมาจากการคำนวณของโค้ด", "ข่าว กับเหตุผลที่จด"],
];

export const BEHIND_NOW: Record<Step, string> = {
  stock: "รอผู้ใช้เลือกหุ้น ยังไม่มีอะไรถูกส่งไปที่เซิร์ฟเวอร์",
  port: "รอผู้ใช้ยืนยันพอร์ตที่อ่านได้ ในต้นแบบเป็นพอร์ตตัวอย่าง ไม่มีรูปถูกส่งไปที่ไหน",
  bought: "ระบบไปถามเซิร์ฟเวอร์ว่าหุ้นตัวนี้มีเหตุผลข้อไหนที่เช็กได้ ดูบรรทัดล่างสุด",
  idea: "คำตอบว่าได้ไอเดียมาจากไหนอยู่ในเบราว์เซอร์ของผู้ใช้ ไม่ได้ส่งไปไหน",
  post: "ข้อความโพสต์ที่วางถูกส่งไปแยกด้วยกฎคำ ไม่ถูกเก็บ และถูกส่งให้ AI เฉพาะเมื่อผู้ใช้กดขอ",
  reasons: "เหตุผลที่เลือกอยู่ในเบราว์เซอร์ของผู้ใช้ ข้อความที่พิมพ์เองถูกส่งให้ AI เฉพาะเมื่อผู้ใช้กดขอให้จับคู่",
  rule: "รอคำตอบว่าอะไรจะทำให้เหตุผลไม่จริง และจะให้กลับมาเมื่อไร",
  plan: "รอแผนของผู้ใช้เอง ครบแล้วจะจดเก็บไว้ในเบราว์เซอร์",
  saved: "จดเสร็จแล้ว รอวันที่จะเช็ก พอกดข้ามวัน ระบบจะทำเจ็ดขั้นในภาพข้างล่าง",
  checking: "กำลังทำเจ็ดขั้นในภาพข้างล่าง",
  checked: "ทำครบเจ็ดขั้นแล้ว เส้นในภาพบอกว่าแต่ละขั้นอ่านข้อมูลอย่างไหน",
};

/** The four things a check reads. Each has one colour, used on the map and on the result card. */
export type SourceKey = "prices" | "sectors" | "note" | "news";
export const SOURCE_ORDER: SourceKey[] = ["prices", "sectors", "note", "news"];
export const SOURCE_LABEL: Record<SourceKey, string> = {
  prices: "ไฟล์ราคาหุ้น",
  sectors: "รายชื่อหุ้นในหมวด",
  note: "สิ่งที่คุณจด",
  news: "ข่าว",
};

/** Which sources each of the seven steps reads, in the order of PIPELINE. */
export const STEP_READS: SourceKey[][] = [
  ["prices"],
  ["prices", "sectors"],
  ["note"],
  ["news"],
  ["news"],
  ["prices", "note", "news"],
  ["note", "news"],
];

/** The parts of the result card, and which part each step ends up in. */
export type CardPart = "summary" | "reasons" | "news" | "parts" | "signals";
export const STEP_FEEDS: CardPart[] = ["parts", "parts", "signals", "news", "news", "reasons", "reasons"];
