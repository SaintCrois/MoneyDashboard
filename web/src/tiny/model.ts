import { type CheckResult, type Note, type NotedReason, type TraceStep } from "../tinyApi";

/** Shared constants and shapes for Tiny's chat and its behind-the-scenes view. */

export const THRESHOLDS = [10, 15, 20];
export const AUTO_BEAT_MS = 1300;
/** Which news sources this browser's checks use. null means every source. */
export const OUTLETS_KEY = "tiny.outlets";
export const SIMULATED_NOTE = "LINE บัญชี Trinity และผู้แนะนำการลงทุน เป็นของจำลองในต้นแบบนี้";

export type Step = "stock" | "bought" | "reasons" | "rule" | "saved" | "checking" | "checked";

/** `at` is the clock time the message appeared, shown beside the bubble as in a messaging app. */
export type Msg =
  | { id: number; at?: string; from: "tiny" | "me"; kind: "text"; text: string; sub?: string }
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
}

export const EMPTY_BEHIND: Behind = { ticker: null, bought: null, reasons: [], threshold: null, step: "stock", result: null };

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
  bought: "ระบบไปถามเซิร์ฟเวอร์ว่าหุ้นตัวนี้มีเหตุผลข้อไหนที่เช็กได้ ดูบรรทัดล่างสุด",
  reasons: "เหตุผลที่เลือกอยู่ในเบราว์เซอร์ของผู้ใช้ ยังไม่ได้ส่งไปไหน",
  rule: "รอระดับราคา ครบแล้วจะจดเก็บไว้ในเบราว์เซอร์",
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
export type CardPart = "summary" | "reasons" | "news" | "parts";
export const STEP_FEEDS: CardPart[] = ["summary", "parts", "summary", "news", "news", "reasons", "reasons"];
