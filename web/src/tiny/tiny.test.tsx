import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { safeUrl } from "../api";
import { App } from "../App";
import { useStored } from "../hooks";
import { SettingsPage } from "../pages/Settings";
import { TinyAlertsPage, TinyCheckPage, TinyNotesPage, TinyPage } from "../pages/Tiny";
import { AI_KEY_STORE, looksLikeKey } from "./aiKey";
import { weekStart } from "./Alerts";
import { AiBrief, HandoffPreview, ReasonRow } from "./CheckCard";
import { moneyWithReasons, portfolioRows, recordSummary, sharedReasons, weightOf } from "./insight";
import { FULL_CHECK_KEY, LEVEL_LIMITS, PORTFOLIO_KEY, typedLevel } from "./model";
import { units } from "./Phrases";
import { ApiError, checkProblem, forStage, isNote, movedPct, signedPct, thaiDate, type CheckResult, type Demo, type Inventory, type Note } from "../tinyApi";

/** A made-up value with the shape of a provider key. Used only inside these tests. */
const OWN_KEY = "made-up-key-for-tests-only-0001";
/** The body of every POST the page made, newest last. */
let sent: { url: string; body: Record<string, unknown> }[] = [];

const DEMO: Demo = {
  data_mode: "mock",
  price_days: { first: "2024-12-02", last: "2026-11-30" },
  stocks: [{ ticker: "AOT", name: "Airports of Thailand", window: { start: "2026-01-05", end: "2026-05-11", change_pct: -30 }, news: { in_window: 3, named: 1, related: 2 } }],
  how_picked: "ช่วงที่ลงแรงที่สุด",
  simulated: ["LINE"],
  editable: false,
};

const REASONS = [
  { id: "business:tourism", text: "การท่องเที่ยวและการเดินทางกำลังฟื้น", kind: "news", checkable: true, how_checked: "ดูข่าวเรื่องท่องเที่ยว" },
  { id: "dividend", text: "ปันผลน่าสนใจ", kind: "metric", checkable: true, how_checked: "เทียบปันผลต่อหุ้น" },
];

const INVENTORY: Inventory = {
  sources: {
    prices: { mode: "mock", stocks: 20, first_day: "2024-12-02", last_day: "2026-11-30" },
    news: { articles: 3, first_day: "2025-02-10", last_day: "2025-06-01", outlets: 1, how: "ดึงจาก RSS", by_outlet: [] },
    sectors: { sectors: [], source: null, read_on: null },
    companies: 10,
  },
  ai: { connected: true, model: "stand-in", note: "AI อ่านเฉพาะข้อความ" },
  storage: "อยู่ในเบราว์เซอร์",
};

function result(locked: boolean): CheckResult {
  return {
    ticker: "AOT",
    company: "Airports of Thailand",
    period: { start: "2026-01-05", end: "2026-05-11" },
    data_mode: "mock",
    rule: { type: "price_drop", threshold_pct: 15, change_pct: -30, hit: true },
    reasons: [
      { id: "business:tourism", text: "การท่องเที่ยวและการเดินทางกำลังฟื้น", kind: "news", status: "review", status_label: "มีข่าวที่เกี่ยวข้องให้อ่าน ไทนี่ยังไม่ได้ตัดสิน", data_date: "2026-05-11",
        news: [{ id: 1, title: "ข่าวจากลิงก์ที่ไม่ใช่เว็บ", source: "Test Post", url: "javascript:alert(1)", published: "2025-03-14" }], news_count: 1 },
    ],
    triggers: [
      { key: "drop", label: "ราคาลงเกิน 15% นับจากวันที่ซื้อ", state: "fired", when: "2026-02-13", detail: "" },
      { key: "news", label: "มีข่าวที่เกี่ยวกับเหตุผลที่จด", state: "waiting", when: null, detail: "ยังไม่พบข่าวเรื่องนี้" },
      { key: "typed", label: "ผู้บริหารเปลี่ยน", state: "uncheckable", when: null, detail: "คุณพิมพ์ข้อนี้เอง" },
    ],
    summary: { move: "ราคาลง 30.0%", reasons: "เหตุผลที่จด 1 ข้อ", note: "นี่คือตัวเลขจากข้อมูล" },
    evidence: {
      relevance: { news: [], count: 0, meaning: "ข่าวที่เอ่ยชื่อบริษัท" },
      potential_impact: [],
      market: { stock_pct: -30,
        bars: [{ key: "stock", label: "AOT", pct: -30 }, { key: "market", label: "ตลาด (หุ้น 20 ตัวในไฟล์ราคา)", pct: -8.5 }],
        gaps: [{ key: "market", label: "เทียบกับตลาด", points: -21.5, text: "ลงมากกว่า 21.5 จุด" }],
        explain: "ในช่วงเดียวกัน AOT ลง 30.0%", caution: "นี่คือการเทียบ ไม่ใช่คำอธิบายสาเหตุ", how_calculated: "ทุกตัวคิดจากราคาปิด", method: "proxy", group: null },
    },
    trace: [1, 2, 3, 4, 5, 6, 7].map((step) => ({ step, name: `ขั้น ${step}`, by: step === 7 ? ("ai" as const) : ("code" as const), source: "s", input: "i", output: "o" })),
    ai: locked
      ? { connected: true, state: "locked", model: "stand-in", items: [], locked: true, needs_code: true, read: { articles: 1, reasons: 1 },
          note: "ไทนี่ยังไม่ได้ให้ AI อ่านข่าวของการเช็กครั้งนี้ AI ทำงานเฉพาะเมื่อคุณสั่ง และต้องใส่รหัสของทีมทุกครั้ง" }
      : { connected: true, state: "called", model: "stand-in", read: { articles: 1, reasons: 1 },
          overview: [{ reason_id: "business:tourism", lean: "contradicts", lean_label: "ข่าวโดยรวมขัดกับเหตุผล", summary: "ข่าวรายงานว่าผู้โดยสารลดลง", view: "การเดินทางยังไม่ฟื้นตามที่จดไว้ แต่มีข่าวชิ้นเดียว", based_on: 1 }],
          items: [{ article_id: 1, reason_id: "business:tourism", relation: "contradicts", relation_label: "ข่าวนี้ขัดกับเหตุผล", why: "ข่าวบอกว่าผู้โดยสารลดลง", title: "AOT passenger numbers fall", source: "Test Post", url: "https://x.example/1", published: "2025-03-14" }] },
    fundamentals: {
      available: true,
      flagged: 1,
      threshold_pct: 20,
      note: "ตัวเลขมาจากผลประกอบการที่บริษัทประกาศ",
      items: [
        { period: "ไตรมาส 1/69", announced: "2026-04-30", state: "down" as const, state_label: "กำไรลดลงเกิน 20%", text: "กำไรสุทธิ 800 ล้านบาท ลดลง 29% จากงวดเดียวกันปีก่อน",
          net_profit_mb: 800, change_pct: -29, revenue_mb: null, source: "Test Post", url: "https://x.example/q1" },
        { period: "ทั้งปี 68", announced: "2026-02-10", state: "same" as const, state_label: "กำไรใกล้เคียงปีก่อน", text: "กำไรสุทธิ 4,000 ล้านบาท เพิ่มขึ้น 2% จากงวดเดียวกันปีก่อน",
          net_profit_mb: 4000, change_pct: 2, revenue_mb: null, source: "Test Post", url: "javascript:alert(1)" },
        { period: "9 เดือน ปี 68", announced: "2025-11-01", state: "told" as const, state_label: "ประกาศแล้ว", text: "กำไรสุทธิ 3,000 ล้านบาท",
          net_profit_mb: 3000, change_pct: null, revenue_mb: null, source: "Test Post", url: "https://x.example/9m" },
      ],
    },
    limits: [],
    disclaimer: "ไม่ใช่คำแนะนำ",
  };
}

/** A stand-in backend: answers the calls the page makes. The AI reading comes only with the right code in the request. */
function fakeBackend() {
  const calls: string[] = [];
  const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (init?.body) sent.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
    if (url === "/api/tiny/demo") return reply(DEMO);
    if (url === "/api/tiny/stocks") {
      return reply({ stocks: [
        { ticker: "AOT", name: "Airports of Thailand", market: "TH", window: { start: "2026-06-01", end: "2026-11-30", change_pct: null } },
        { ticker: "KBANK", name: "Kasikornbank", market: "TH", window: { start: "2026-06-01", end: "2026-11-30", change_pct: null } },
      ] });
    }
    if (url === "/api/tiny/pipeline") return reply(INVENTORY);
    if (url === "/api/tiny/overview") {
      const asked = JSON.parse(String(init?.body)).holdings as { id: string; ticker: string; bought_on: string; threshold: number }[];
      return reply({
        as_of: "2026-11-30",
        data_mode: "mock",
        totals: { holdings: asked.length, hit: asked.length, changed_reasons: 0, related_news: 2 },
        holdings: asked.map((h) => ({
          ...h,
          name: "Airports of Thailand",
          period: { start: h.bought_on, end: "2026-11-30" },
          days_held: 600,
          change_pct: -37,
          hit: true,
          crossed_on: "2026-02-13",
          triggers: [
            { key: "drop", label: `ราคาลงเกิน ${h.threshold}% นับจากวันที่ซื้อ`, state: "fired", when: "2026-02-13", detail: "" },
            { key: "time", label: "ครบทุก 6 เดือน", state: "waiting", when: null, detail: "" },
          ],
          news_days: [
            { day: "2026-03-04", count: 1, named: 0, items: [{ id: 10, title: "ข่าวท่องเที่ยวทั่วไป", source: "Test Post", url: "https://x.example/10", named: false }] },
            { day: "2026-03-02", count: 2, named: 1, items: [
              { id: 9, title: "ข่าวของหุ้นที่จด", source: "Test Post", url: "https://x.example/9", named: true },
              { id: 11, title: "ข่าวสนามบินทั่วไป", source: "Test Post", url: "https://x.example/11", named: false },
            ] },
          ],
          bars: [{ key: "stock", label: h.ticker, pct: -37 }, { key: "market", label: "ตลาด (หุ้น 25 ตัวในไฟล์ราคา)", pct: -9.9 }],
          gaps: [{ key: "market", label: "เทียบกับตลาด", points: -27.1, text: "ลงมากกว่า 27.1 จุด" }],
          reasons: [{ id: "dividend", text: "ปันผลน่าสนใจ", kind: "metric", status: "same", status_label: "ยังไม่พบข้อมูลที่ขัดกับเหตุผลนี้" }],
          news: { in_period: 5, named: 1, related: 2, latest: [] },
          series: { days: ["2026-01-05", "2026-02-13", "2026-11-30"], stock: [0, -16, -37], market: [0, -4, -9.9], peers: null },
        })),
        feed: [{ id: 9, title: "ข่าวของหุ้นที่จด", source: "Test Post", url: "https://x.example/9", published: "2026-11-20", tickers: ["AOT"] }],
        note: "หน้านี้คิดด้วยโค้ดทั้งหมด ไม่ได้เรียก AI",
      });
    }
    if (url.startsWith("/api/tiny/reasons/")) return reply({ ticker: "AOT", company: "Airports of Thailand", reasons: REASONS });
    if (url === "/api/tiny/check") {
      const asked = JSON.parse(String(init?.body)) as { ai_code?: string; ai_key?: string };
      if (asked.ai_key) return reply(result(false));          // a visitor's own key needs no code
      if (asked.ai_code === undefined) return reply(result(true));
      return asked.ai_code === "the-test-code" ? reply(result(false)) : reply({ detail: "รหัสไม่ถูกต้อง" }, 401);
    }
    if (url === "/api/tiny/match") return reply({ connected: true, options: [REASONS[1]] });
    if (url === "/api/tiny/link") {
      const asked = JSON.parse(String(init?.body)) as { url: string };
      if (asked.url.includes("blocked")) return reply({ detail: "เปิดลิงก์นี้ไม่ได้" }, 422);
      return reply({ url: asked.url, title: "AOT ปันผลสม่ำเสมอ ผู้โดยสารเพิ่มขึ้น", site: "Test Post", published: "2026-03-01",
                     description: "บริษัทจ่ายปันผลทุกปี นักวิเคราะห์มองว่าปีหน้ากำไรน่าจะโตต่อ" });
    }
    if (url === "/api/tiny/post") {
      const asked = JSON.parse(String(init?.body)) as { text: string; ai_key?: string; ai_code?: string };
      const withAi = !!asked.ai_key || asked.ai_code === "the-test-code";
      const lines = asked.text.split("\n").filter(Boolean);
      const claims = withAi
        ? [
            { quote: "ปันผลสม่ำเสมอทุกปี", kind: "fact", option_id: "dividend" },
            { quote: "ปีหน้ากำไรน่าจะโตอีกเยอะ", kind: "forecast", option_id: "" },
          ]
        : lines.map((quote, index) => ({ quote, kind: index === 1 ? "fact" : "opinion", option_id: index === 1 ? "dividend" : "" }));
      const counts = { fact: 0, opinion: 0, forecast: 0, unsorted: 0 } as Record<string, number>;
      for (const claim of claims) counts[claim.kind] += 1;
      return reply({
        ticker: "AOT",
        by: withAi ? "ai" : "rule",
        claims,
        counts,
        missing: [{ id: REASONS[0].id, text: REASONS[0].text }],
        kinds: { fact: "ข้อเท็จจริงที่ตรวจกับข้อมูลได้", opinion: "ความเห็นหรือคำชวน", forecast: "คำทำนาย", unsorted: "ยังไม่ได้จัดกลุ่ม" },
        ai: withAi ? { connected: true, state: "called", model: "stand-in", dropped: 1 } : { connected: true, state: "locked" },
        note: "ไทนี่ไม่ได้ตัดสินว่าโพสต์นี้จริงหรือไม่จริง",
      });
    }
    if (url === "/api/tiny/session") {
      return reply({ ai_connected: true, code_required: true, can_ask: true, own_key: { allowed: true, provider: "Google Gemini", model: "stand-in" } });
    }
    return reply({ detail: "not found" }, 404);
  });
  return calls;
}

beforeEach(() => {
  localStorage.clear();
  sent = [];
  window.location.hash = "";
  Element.prototype.scrollTo = () => {};
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("helpers", () => {
  it("writes dates and moves the way the page shows them", () => {
    expect(thaiDate("2026-01-05")).toBe("5 ม.ค. 69");
    expect(signedPct(-30.04)).toBe("-30.0%");
    expect(signedPct(3.14)).toBe("+3.1%");
    expect(movedPct(-30)).toBe("ลง 30.0%");
  });
  it("only lets web links become links", () => {
    expect(safeUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("not a link")).toBeNull();
  });
  it("tells a missing price apart from a failed check", () => {
    expect(checkProblem(new ApiError("404", 404))).toContain("หาราคา");
    expect(checkProblem(new ApiError("500", 500))).toContain("ไม่สำเร็จ");
    expect(checkProblem(new TypeError("network"))).toContain("ไม่สำเร็จ");
  });
  it("rejects stored notes that lost their shape", () => {
    expect(isNote({ id: "a", ticker: "AOT", bought_on: "2026-01-05", threshold: 15, reasons: [{ id: "dividend", text: "ปันผล" }] })).toBe(true);
    expect(isNote({ id: "a", ticker: "AOT" })).toBe(false);
    expect(isNote(null)).toBe(false);
  });
});

describe("levels the user types", () => {
  it("accepts a number inside the limits and nothing else", () => {
    expect(typedLevel("12", LEVEL_LIMITS.drop)).toBe(12);
    expect(typedLevel(" 7.5% ", LEVEL_LIMITS.drop)).toBe(7.5);
    expect(typedLevel("0", LEVEL_LIMITS.drop)).toBeNull();
    expect(typedLevel("95", LEVEL_LIMITS.drop)).toBeNull();
    expect(typedLevel("-5", LEVEL_LIMITS.drop)).toBeNull();
    expect(typedLevel("สิบ", LEVEL_LIMITS.drop)).toBeNull();
    expect(typedLevel("2.5", LEVEL_LIMITS.months, true)).toBeNull();
    expect(typedLevel("6", LEVEL_LIMITS.months, true)).toBe(6);
  });
});

describe("what the AI read, shown on the card", () => {
  const withAi = (ai: CheckResult["ai"]) => ({ ai }) as CheckResult;

  it("says what the news are about even when none of them speaks to the recorded reason", () => {
    render(
      <AiBrief
        result={withAi({
          connected: true,
          state: "called",
          items: [],
          overview: [],
          counts: { related: 0, unrelated: 11 },
          brief: { summary: "ข่าวพูดถึงสัญญาเช่าพื้นที่ของบริษัท", not_recorded: "เรื่องสัญญาเช่าพื้นที่กระทบรายได้ส่วนหนึ่ง" },
          dropped: { มีการคาดการณ์ราคาหุ้น: 1 },
        })}
      />,
    );
    const box = screen.getByLabelText("สิ่งที่ AI อ่านได้จากข่าว").textContent ?? "";
    expect(box).toContain("เกี่ยวกับเหตุผลที่จด 0 ชิ้น ไม่เกี่ยว 11 ชิ้น");
    expect(box).toContain("ข่าวพูดถึงสัญญาเช่าพื้นที่ของบริษัท");
    expect(box).toContain("เรื่องในข่าวที่ไม่อยู่ในเหตุผลที่คุณจด");
    expect(box).toContain("ไทนี่ตัดข้อความของ AI ออก 1 ข้อ เพราะมีการคาดการณ์ราคาหุ้น");
  });

  it("says in one place when keywords found news that the AI read as not about the reason", () => {
    const reason = { id: "business:tourism", text: "การท่องเที่ยวและการเดินทางกำลังฟื้น", kind: "news", status: "review",
      status_label: "มีข่าวที่เกี่ยวข้องให้อ่าน ไทนี่ยังไม่ได้ตัดสิน", news_count: 4,
      news: [{ title: "ข่าวสนามบิน", url: "https://example.com/a", source: "สำนักข่าว", published: "2026-02-13" }] } as unknown as CheckResult["reasons"][number];
    const view = { reason_id: reason.id, lean: "unclear" as const, lean_label: "ข่าวยังไม่พอให้บอกได้", summary: "ข่าวพูดเรื่องอื่น", view: "ยังบอกไม่ได้", based_on: 0 };
    const { container, unmount } = render(<ul><ReasonRow reason={reason} read={[]} view={view} full={false} /></ul>);
    expect(container.textContent).toContain("โค้ดจับคู่ด้วยคำสำคัญได้ 4 ข่าว แต่ AI อ่านเนื้อข่าวแล้วเห็นว่าไม่ได้พูดถึงเหตุผลข้อนี้");
    expect(container.textContent).not.toContain("มีข่าวที่เกี่ยวข้องให้อ่าน");
    unmount();
    // Before the AI has read anything, the row keeps the status the code gave it.
    const plain = render(<ul><ReasonRow reason={reason} read={[]} full={false} /></ul>);
    expect(plain.container.textContent).toContain("มีข่าวที่เกี่ยวข้องให้อ่าน ไทนี่ยังไม่ได้ตัดสิน");
    expect(plain.container.textContent).toContain("ข่าวเรื่องนี้ในช่วงนี้ 4 ข่าว");
  });

  it("never leaves the card silent after the AI was used, and shows nothing when it was not", () => {
    const { unmount } = render(<AiBrief result={withAi({ connected: true, state: "called", items: [], overview: [] })} />);
    expect(screen.getByLabelText("สิ่งที่ AI อ่านได้จากข่าว").textContent).toContain("ไม่มีข้อความที่ผ่านการตรวจให้แสดง");
    unmount();
    render(<AiBrief result={withAi({ connected: true, state: "locked", locked: true })} />);
    expect(screen.queryByLabelText("สิ่งที่ AI อ่านได้จากข่าว")).toBeNull();
  });
});

describe("the chat, from picking a stock to the result card", () => {
  /** The whole recording, one tap per question the way a LINE chat would ask it, then the check. */
  async function record(options: { stage?: "watching"; plan?: RegExp } = {}) {
    render(<TinyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "AOT" }));
    if (options.stage) fireEvent.click(await screen.findByRole("button", { name: "ยังไม่ซื้อ กำลังดูอยู่" }));
    fireEvent.click(await screen.findByRole("button", { name: /ใช้วันนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "คลิปหรือโพสต์ในโซเชียล" }));
    fireEvent.click(await screen.findByRole("button", { name: "ข้าม" }));          // the post step is optional
    fireEvent.click(await screen.findByRole("button", { name: "การท่องเที่ยวและการเดินทางกำลังฟื้น" }));
    fireEvent.click(screen.getByRole("button", { name: /จดเหตุผลนี้/ }));
  }
  async function recordAndCheck(options: { stage?: "watching" } = {}) {
    await record(options);
    fireEvent.click(await screen.findByRole("button", { name: "ตั้งเอง" }));               // the full set of fields opens on request
    fireEvent.click(await screen.findByRole("button", { name: "ราคาลงเกิน 15%" }));
    fireEvent.change(screen.getByLabelText(/อย่างอื่นที่จะทำให้เหตุผลนี้ไม่จริง/), { target: { value: "ผู้บริหารเปลี่ยน" } });
    fireEvent.click(screen.getByRole("button", { name: /ตั้งตามนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "กลับมาทบทวนเองก่อน" }));
    fireEvent.click(await screen.findByRole("button", { name: /ดูผลเช็ก/ }));
    return screen.findByRole("article", { name: "ผลเช็กเหตุผลของ AOT" });
  }
  /** Press the card's button that opens the web page, then show that page as the app would. */
  function openFull(card: HTMLElement) {
    fireEvent.click([...card.querySelectorAll("button")].find((button) => /เปิดดูเต็มในเว็บ/.test(button.textContent ?? ""))!);
    expect(window.location.hash).toBe("#/check");
    render(<TinyCheckPage />);
    return document.querySelector<HTMLElement>(".tn-card-full")!;
  }

  it("saves the typed fall, rise and months instead of fixed ones", async () => {
    fakeBackend();
    await record();
    fireEvent.click(await screen.findByRole("button", { name: "ตั้งเอง" }));               // the full set of fields opens on request
    const save = await screen.findByRole("button", { name: /ตั้งตามนี้/ });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    const fall = screen.getByLabelText(/ราคาลงเกินกี่เปอร์เซ็นต์/);
    fireEvent.change(fall, { target: { value: "120" } });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(fall, { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: /ราคาขึ้นเกิน/ }));
    fireEvent.change(screen.getByLabelText(/ราคาขึ้นเกินกี่เปอร์เซ็นต์/), { target: { value: "35" } });
    fireEvent.click(screen.getByRole("button", { name: /ครบทุก/ }));
    fireEvent.change(screen.getByLabelText(/ให้กลับมาทุกกี่เดือน/), { target: { value: "6" } });
    fireEvent.click(save);
    fireEvent.click(await screen.findByRole("button", { name: "ยังไม่ตั้งแผน" }));
    await screen.findByRole("button", { name: /ดูผลเช็ก/ });
    const saved = JSON.parse(localStorage.getItem("tiny.notes") ?? "[]");
    expect(saved[0]).toMatchObject({ threshold: 12, alerts: { rise_pct: 35, every_months: 6 } });
    expect(saved[0].plan).toBeUndefined();
  });

  it("records the purchase with the user's own answers and shows a card that leads with the reasons", async () => {
    const calls = fakeBackend();
    const card = await recordAndCheck();
    // The card leads with the recorded reasons, not with the loss since the purchase.
    expect(card.querySelector("h3")?.textContent).toBe("AOT เช็กเหตุผลที่คุณจดไว้ 1 ข้อ");
    expect(card.querySelector("h3")?.textContent).not.toContain("30.0%");
    const order = [...card.querySelectorAll("[data-part]")].map((part) => part.getAttribute("data-part"));
    expect(order.indexOf("reasons")).toBeLessThan(order.indexOf("parts"));
    // The move is shown as a comparison, never as a cause. In the chat it is three figures; the bars are on the full page.
    expect(card.querySelectorAll(".tn-compare-num")).toHaveLength(2);
    expect(card.querySelectorAll(".tn-compare-bar")).toHaveLength(0);
    expect(card.textContent).toContain("ไม่ได้บอกว่าราคาขยับเพราะอะไร");
    expect(card.textContent).not.toContain("ตัวบริษัทเอง");
    const saved = JSON.parse(localStorage.getItem("tiny.notes") ?? "[]");
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ ticker: "AOT", bought_on: "2026-01-05", threshold: 15, stage: "holding", idea_from: "social", plan: { choice: "review" } });
    // What can prove a business reason wrong is news about it, so that signal is on without being asked for.
    expect(saved[0].alerts).toMatchObject({ news: true, evidence: false, typed: "ผู้บริหารเปลี่ยน" });
    // What the user said themselves is repeated back, in their words.
    const own = card.querySelector('[data-part="own"]')?.textContent ?? "";
    expect(own).toContain("คลิปหรือโพสต์ในโซเชียล");
    expect(own).toContain("ผู้บริหารเปลี่ยน");
    expect(own).toContain("กลับมาทบทวนเองก่อน");
    expect(own).toContain("ไม่ได้แนะนำว่าควรทำอะไร");
    expect(card.textContent).toContain("สัญญาณที่คุณตั้งไว้ เกิดขึ้นแล้ว 1 จาก 3 ข้อ");
    expect(card.textContent).toContain("เกิดขึ้นแล้ว 13 ก.พ. 69");
    expect(calls).toContain("POST /api/tiny/check");
  });

  it("shows the results the company announced in the period, newest first, each with its source", async () => {
    fakeBackend();
    const card = await recordAndCheck();
    const funda = card.querySelector('[data-part="funda"]') as HTMLElement;
    expect(funda.textContent).toContain("พื้นฐานเปลี่ยน 1 งวด");
    expect(funda.textContent).toContain("กำไรสุทธิ 800 ล้านบาท ลดลง 29% จากงวดเดียวกันปีก่อน");
    expect(funda.querySelectorAll("li")).toHaveLength(2);                              // the chat shows the two newest
    expect(funda.textContent).toContain("อีก 1 งวด ดูได้ในหน้าเต็ม");
    expect(funda.querySelector('a[href="https://x.example/q1"]')).not.toBeNull();
    expect([...funda.querySelectorAll("a")].some((a) => (a.getAttribute("href") ?? "").startsWith("javascript:"))).toBe(false);
    expect(funda.textContent).not.toMatch(/ควรซื้อ|ควรขาย|ควรถือ/);
  });

  it("keeps the chat card small and opens everything else as a web page", async () => {
    fakeBackend();
    const card = await recordAndCheck();
    // The map: four sources, seven steps, and one line for every source a step reads.
    expect(document.querySelectorAll(".tn-fm-sources li")).toHaveLength(4);
    expect(document.querySelectorAll(".tn-fm-steps li")).toHaveLength(7);
    expect(document.querySelectorAll(".tn-fm-lines path").length).toBeGreaterThanOrEqual(10);
    expect(document.querySelector('.tn-fm-sources li[data-source="note"]')?.textContent).toContain("AOT");
    // In the chat: no sources, no news list, no step log, and only the signals that happened.
    expect(card.querySelectorAll(".tn-from")).toHaveLength(0);
    expect(card.querySelector('[data-part="news"]')).toBeNull();
    expect(card.querySelector(".tn-trace")).toBeNull();
    expect(card.textContent).not.toContain("ไทนี่เฝ้าดูให้ไม่ได้");
    expect(card.textContent).not.toContain("AOT ลงมากกว่า 21.5 จุด");
    // The full page has all of it, and each part names its sources.
    const full = openFull(card);
    const from = [...full.querySelectorAll(".tn-from")].map((el) => el.textContent ?? "");
    expect(from.length).toBeGreaterThanOrEqual(3);
    expect(from.some((text) => text.includes("ไฟล์ราคาหุ้น"))).toBe(true);
    expect(full.querySelector('[data-part="parts"] .tn-from')?.textContent).not.toContain("รายชื่อหุ้นในหมวด"); // this stock has no sector list
    expect(full.textContent).toContain("นี่คือการเทียบ ไม่ใช่คำอธิบายสาเหตุ");
    expect(full.textContent).toContain("AOT ลงมากกว่า 21.5 จุด");
    expect(full.textContent).toContain("ไทนี่เฝ้าดูให้ไม่ได้");
    expect(full.querySelector(".tn-trace")).not.toBeNull();
    expect(full.querySelectorAll(".tn-compare-bar")).toHaveLength(2);
    expect(full.textContent).not.toContain("เปิดดูเต็มในเว็บ");
    // Pointing at a source dims the steps that do not read it.
    fireEvent.mouseEnter(document.querySelector('.tn-fm-sources li[data-source="news"]')!);
    const dimmed = [...document.querySelectorAll(".tn-fm-steps li")].map((li) => li.className.includes("is-dim"));
    expect(dimmed).toEqual([true, true, true, false, false, false, false]);
  });

  it("shows a link that is not a web address as plain text", async () => {
    fakeBackend();
    const full = openFull(await recordAndCheck());
    expect(full.textContent).toContain("ข่าวจากลิงก์ที่ไม่ใช่เว็บ");
    expect([...full.querySelectorAll("a")].some((a) => (a.getAttribute("href") ?? "").startsWith("javascript:"))).toBe(false);
  });

  it("never uses the AI by itself: the person asks on the card and types the code each time", async () => {
    const calls = fakeBackend();
    const card = await recordAndCheck();
    expect(card.textContent).toContain("AI ทำงานเฉพาะเมื่อคุณสั่ง");
    expect(card.textContent).not.toContain("ความเห็นของ AI");

    // In the chat the AI sits behind one button; pressing it shows the code field.
    fireEvent.click([...card.querySelectorAll("button")].find((button) => button.textContent?.trim() === "ให้ AI อ่านข่าว")!);
    const code = card.querySelector('input[type="password"]') as HTMLInputElement;
    fireEvent.change(code, { target: { value: "a-wrong-code" } });
    fireEvent.click(screen.getByRole("button", { name: "ให้ AI อ่านข่าว" }));
    expect((await screen.findByRole("alert")).textContent).toBe("รหัสไม่ถูกต้อง");

    fireEvent.change(code, { target: { value: "the-test-code" } });
    fireEvent.click(screen.getByRole("button", { name: "ให้ AI อ่านข่าว" }));
    await waitFor(() => expect(screen.getAllByRole("article", { name: "ผลเช็กเหตุผลของ AOT" })).toHaveLength(2));
    const second = screen.getAllByRole("article", { name: "ผลเช็กเหตุผลของ AOT" })[1];
    // The message leads with the model's view of the reason; the article-by-article readings are on the full page.
    expect(second.textContent).toContain("ความเห็นของ AI");
    expect(second.textContent).toContain("ข่าวโดยรวมขัดกับเหตุผล");
    expect(second.textContent).toContain("การเดินทางยังไม่ฟื้นตามที่จดไว้");
    expect(second.textContent).not.toContain("AI อ่านแล้ว: ข่าวนี้ขัดกับเหตุผล");
    const full = openFull(second);
    expect(full.textContent).toContain("AI อ่านแล้ว: ข่าวนี้ขัดกับเหตุผล");
    expect(full.textContent).toContain("การเช็กครั้งนี้ใช้ AI อ่านข่าว 1 ชิ้น");
    expect(calls.filter((call) => call === "POST /api/tiny/check")).toHaveLength(3); // plain, wrong code, right code
    expect(JSON.stringify(localStorage)).not.toContain("the-test-code");
    for (const key of Object.keys(localStorage)) expect(localStorage.getItem(key)).not.toContain("the-test-code");
    // The code is not remembered: the field on the new card is empty again.
    expect(document.cookie).toBe("");
  });

  it("lets a visitor use a key of their own instead of the team's code, and keeps the key out of everything it saves", async () => {
    localStorage.setItem(AI_KEY_STORE, OWN_KEY);
    fakeBackend();
    const card = await recordAndCheck();
    expect(card.querySelector('input[type="password"]')).toBeNull();           // no code is asked for
    expect(card.textContent).toContain("ใช้คีย์ AI ของคุณเองที่เก็บในเบราว์เซอร์นี้");
    expect(sent.filter((call) => call.url === "/api/tiny/check").every((call) => !("ai_key" in call.body))).toBe(true); // not sent until asked
    fireEvent.click(screen.getByRole("button", { name: "ให้ AI อ่านข่าว" }));
    await waitFor(() => expect(screen.getAllByRole("article", { name: "ผลเช็กเหตุผลของ AOT" })).toHaveLength(2));
    const asked = sent.filter((call) => call.url === "/api/tiny/check").pop()!.body;
    expect(asked.ai_key).toBe(OWN_KEY);
    expect("ai_code" in asked).toBe(false);
    openFull(screen.getAllByRole("article", { name: "ผลเช็กเหตุผลของ AOT" })[1]);
    for (const key of Object.keys(localStorage)) {
      if (key !== AI_KEY_STORE) expect(localStorage.getItem(key)).not.toContain(OWN_KEY);
    }
    expect(window.location.href).not.toContain(OWN_KEY);
  });

  it("records a stock that is only being watched, and words everything from the day watching started", async () => {
    fakeBackend();
    const card = await recordAndCheck({ stage: "watching" });
    const saved = JSON.parse(localStorage.getItem("tiny.notes") ?? "[]");
    expect(saved[0]).toMatchObject({ stage: "watching", bought_on: "2026-01-05" });
    expect(sent.filter((call) => call.url === "/api/tiny/check").pop()!.body.stage).toBe("watching");
    expect(card.textContent).toContain("นับจากวันที่คุณเริ่มดู ยังไม่ได้ซื้อ");
    expect(forStage("ราคาลงเกิน 15% นับจากวันที่ซื้อ", "watching")).toBe("ราคาลงเกิน 15% นับจากวันที่เริ่มดู");
    expect(forStage("ราคาลงเกิน 15% นับจากวันที่ซื้อ", "holding")).toBe("ราคาลงเกิน 15% นับจากวันที่ซื้อ");
  });

  it("asks whether the earlier reasons still hold when the stock was recorded before, and keeps them when they do", async () => {
    fakeBackend();
    const earlier = { id: "AOT-old", ticker: "AOT", name: "Airports of Thailand", bought_on: "2025-06-02", threshold: 15, created_at: "2026-12-01T00:00:00Z", seconds: 9,
      reasons: [{ id: "business:tourism", text: "การท่องเที่ยวและการเดินทางกำลังฟื้น", typed: false }] };
    localStorage.setItem("tiny.notes", JSON.stringify([earlier]));
    render(<TinyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "AOT" }));
    await screen.findByRole("button", { name: /ใช้วันนี้/ });
    expect(document.body.textContent).toContain("คุณเคยจด AOT ไว้แล้ว ตอนซื้อ 2 มิ.ย. 68");
    fireEvent.click(screen.getByRole("button", { name: /ใช้วันนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "คิดและหาข้อมูลเอง" }));
    expect(document.body.textContent).toContain("ตอนนี้เหตุผลเดิมยังอยู่ไหม");
    fireEvent.click(await screen.findByRole("button", { name: "ยังอยู่ ใช้เหตุผลเดิม" }));
    const kept = await screen.findByRole("button", { name: "การท่องเที่ยวและการเดินทางกำลังฟื้น" });
    expect(kept.getAttribute("aria-pressed")).toBe("true");                       // chosen for them, and they can still take it out
    fireEvent.click(screen.getByRole("button", { name: /จดเหตุผลนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "ใช้ค่าที่แนะนำ" }));
    fireEvent.click(await screen.findByRole("button", { name: "กลับมาทบทวนเองก่อน" }));
    await screen.findByRole("button", { name: /ดูผลเช็ก/ });
    const saved = JSON.parse(localStorage.getItem("tiny.notes") ?? "[]");
    expect(saved).toHaveLength(2);                                                  // a second purchase is a second record; the first is kept
    expect(saved[0].reasons).toEqual(earlier.reasons);
  });

  it("starts from an empty list when the user says the reasons are new", async () => {
    fakeBackend();
    localStorage.setItem("tiny.notes", JSON.stringify([{ id: "AOT-old", ticker: "AOT", name: "Airports of Thailand", bought_on: "2026-01-05", threshold: 15,
      created_at: "2026-12-01T00:00:00Z", seconds: 9, reasons: [{ id: "business:tourism", text: "การท่องเที่ยวและการเดินทางกำลังฟื้น", typed: false }] }]));
    render(<TinyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "AOT" }));
    fireEvent.click(await screen.findByRole("button", { name: /ใช้วันนี้/ }));
    expect(document.body.textContent).toContain("วันเดียวกับที่จดไว้ก่อนหน้า รอบนี้จะใช้แทนของเดิม");
    fireEvent.click(await screen.findByRole("button", { name: "คิดและหาข้อมูลเอง" }));
    fireEvent.click(await screen.findByRole("button", { name: "มีเหตุผลใหม่" }));
    const option = await screen.findByRole("button", { name: "การท่องเที่ยวและการเดินทางกำลังฟื้น" });
    expect(option.getAttribute("aria-pressed")).toBe("false");
  });

  it("takes any stock with prices by its ticker, not only the demo buttons, and starts six months back", async () => {
    fakeBackend();
    render(<TinyPage />);
    await screen.findByRole("button", { name: "AOT" });
    const field = await screen.findByLabelText("หุ้นตัวอื่น พิมพ์ชื่อย่อ");
    fireEvent.change(field, { target: { value: "zzz" } });
    fireEvent.click(screen.getByRole("button", { name: /^เลือก/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("ไม่มี ZZZ ในข้อมูลราคา");
    fireEvent.change(field, { target: { value: "kbank" } });
    fireEvent.click(screen.getByRole("button", { name: /^เลือก/ }));
    await screen.findByRole("button", { name: /ใช้วันนี้/ });
    expect(document.body.textContent).toContain("KBANK ซื้อแล้ว หรือยังดูอยู่");
    expect(document.body.textContent).toContain("หกเดือนก่อนวันล่าสุดที่มีราคา");
    expect(document.body.textContent).toContain("1 มิ.ย. 69");                      // the day is also written the Thai way next to the field
  });

  it("puts the person's signals first in the chat card, and lists the newest headlines to read without AI", async () => {
    fakeBackend();
    const card = await recordAndCheck();
    const parts = [...card.querySelectorAll("[data-part]")].map((part) => part.getAttribute("data-part"));
    expect(parts.indexOf("signals")).toBeLessThan(parts.indexOf("reasons"));
    const reasons = card.querySelector('[data-part="reasons"]') as HTMLElement;
    expect(reasons.querySelectorAll(".tn-news li").length).toBeGreaterThan(0);
    expect(reasons.textContent).toContain("อ่านเองได้เลย");
    // On a phone the headlines fold behind one button; the button says how many and opens them.
    const fold = reasons.querySelector(".tn-news-toggle") as HTMLButtonElement;
    expect(fold.textContent).toMatch(/^ดูหัวข่าว \d+ ข่าว$/);
    fireEvent.click(fold);
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(reasons.querySelector(".tn-news-fold")?.hasAttribute("data-open")).toBe(true);
  });

  it("takes where the idea came from in the user's own words when no offered answer fits", async () => {
    fakeBackend();
    render(<TinyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "AOT" }));
    fireEvent.click(await screen.findByRole("button", { name: /ใช้วันนี้/ }));
    const use = await screen.findByRole("button", { name: /ใช้คำตอบนี้/ });
    expect((use as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("หรือพิมพ์เอง"), { target: { value: "ฟังจากงานสัมมนาของมหาวิทยาลัย" } });
    fireEvent.click(use);
    fireEvent.click(await screen.findByRole("button", { name: "การท่องเที่ยวและการเดินทางกำลังฟื้น" }));
    fireEvent.click(screen.getByRole("button", { name: /จดเหตุผลนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "ตั้งเอง" }));               // the full set of fields opens on request
    fireEvent.click(await screen.findByRole("button", { name: "ราคาลงเกิน 15%" }));
    fireEvent.click(screen.getByRole("button", { name: /ตั้งตามนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "ยังไม่ตั้งแผน" }));
    fireEvent.click(await screen.findByRole("button", { name: /ดูผลเช็ก/ }));
    const card = await screen.findByRole("article", { name: "ผลเช็กเหตุผลของ AOT" });
    const saved = JSON.parse(localStorage.getItem("tiny.notes") ?? "[]");
    expect(saved[0]).toMatchObject({ idea_from: "other", idea_text: "ฟังจากงานสัมมนาของมหาวิทยาลัย" });
    expect(card.querySelector('[data-part="own"]')?.textContent).toContain("ฟังจากงานสัมมนาของมหาวิทยาลัย");
  });

  it("takes a picture of the portfolio as a scripted step, says it is a sample, and keeps the portfolio in this browser", async () => {
    fakeBackend();
    render(<TinyPage />);
    fireEvent.click(await screen.findByRole("button", { name: /ส่งรูปหน้าพอร์ต/ }));
    // Tiny says plainly that nothing was read from a real picture.
    await waitFor(() => expect(document.body.textContent).toContain("ไทนี่อ่านจากรูปได้ 1 ตัว"));
    expect(document.body.textContent).toContain("ยังไม่ได้อ่านรูปจริง");
    expect(localStorage.getItem(PORTFOLIO_KEY)).toBeNull();             // nothing is kept before the user agrees
    fireEvent.click(screen.getByRole("button", { name: "ใช่ ตามนี้" }));
    const kept = JSON.parse(localStorage.getItem(PORTFOLIO_KEY) ?? "null");
    expect(kept).toMatchObject({ source: "sample", items: [{ ticker: "AOT", amount: 40000 }] });
    expect(sent).toHaveLength(0);                                        // no picture and no portfolio went to the server
    // The stock is then recorded as usual; the money in it comes from the portfolio.
    fireEvent.click(await screen.findByRole("button", { name: "AOT" }));
    fireEvent.click(await screen.findByRole("button", { name: /ใช้วันนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "คนรู้จักบอก" }));
    fireEvent.click(await screen.findByRole("button", { name: "การท่องเที่ยวและการเดินทางกำลังฟื้น" }));
    fireEvent.click(screen.getByRole("button", { name: /จดเหตุผลนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "ตั้งเอง" }));               // the full set of fields opens on request
    fireEvent.click(await screen.findByRole("button", { name: "ราคาลงเกิน 15%" }));
    fireEvent.click(screen.getByRole("button", { name: /ตั้งตามนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "ขอคุยกับผู้แนะนำ" }));
    fireEvent.click(await screen.findByRole("button", { name: /ดูผลเช็ก/ }));
    const card = await screen.findByRole("article", { name: "ผลเช็กเหตุผลของ AOT" });
    expect(JSON.parse(localStorage.getItem("tiny.notes") ?? "[]")[0]).toMatchObject({ ticker: "AOT", amount: 40000 });
    // The card shows the share of the money, never the loss in baht.
    const own = card.querySelector('[data-part="own"]')?.textContent ?? "";
    expect(own).toContain("100% ของเงินในพอร์ต");
    // (The only baht on the card are the company's own announced results.)
    for (const part of ["own", "parts", "signals"]) expect(card.querySelector(`[data-part="${part}"]`)?.textContent ?? "").not.toContain("บาท");
    // The consultant sees the portfolio only after the user agrees, and it is marked as a sample.
    fireEvent.click([...card.querySelectorAll("button")].find((button) => /ขอคุยกับผู้แนะนำ/.test(button.textContent ?? ""))!);
    expect(await screen.findByText(/พอร์ตที่คุณส่งรูปมา กับผลเช็กครั้งนี้/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "ยอมให้ส่ง" }));
    const handoff = document.querySelector(".tn-handoff")?.textContent ?? "";
    expect(handoff).toContain("พอร์ตที่ลูกค้าส่งรูปมา");
    expect(handoff).toContain("40,000 บาท");
    expect(handoff).toContain("เหตุผลที่จดไว้: การท่องเที่ยวและการเดินทางกำลังฟื้น");
    expect(handoff).toContain("ยังไม่ได้อ่านรูปจริง");
    // The consultant sees the announced results that changed, from the same check the customer saw.
    expect(handoff).toContain("ไตรมาส 1/69: กำไรสุทธิ 800 ล้านบาท ลดลง 29% จากงวดเดียวกันปีก่อน");
    expect(handoff).not.toContain("ทั้งปี 68:");
  });

  it("lets a key be given right where the AI is asked for, without visiting the settings page", async () => {
    fakeBackend();
    const card = await recordAndCheck();
    expect(card.querySelector('input[type="password"]')).toBeNull();                 // nothing to type into until asked
    // In the chat the AI sits behind one button; pressing it shows the code field.
    fireEvent.click([...card.querySelectorAll("button")].find((button) => button.textContent?.trim() === "ให้ AI อ่านข่าว")!);
    fireEvent.click([...card.querySelectorAll("button")].find((button) => /ใส่คีย์ AI ของคุณเองตรงนี้/.test(button.textContent ?? ""))!);
    const field = card.querySelector('.tn-access-key input[type="password"]') as HTMLInputElement;
    fireEvent.change(field, { target: { value: "bad key" } });
    fireEvent.click(screen.getByRole("button", { name: "เก็บคีย์" }));
    expect((await screen.findByRole("alert")).textContent).toContain("รูปแบบไม่ถูก");
    expect(localStorage.getItem(AI_KEY_STORE)).toBeNull();
    // The field stays open after a refused key, so the person can correct it.
    fireEvent.change(card.querySelector('.tn-access-key input[type="password"]') as HTMLInputElement, { target: { value: OWN_KEY } });
    fireEvent.click(screen.getByRole("button", { name: "เก็บคีย์" }));
    expect(localStorage.getItem(AI_KEY_STORE)).toBe(OWN_KEY);
    await waitFor(() => expect(card.textContent).toContain("ใช้คีย์ AI ของคุณเองที่เก็บในเบราว์เซอร์นี้"));
    expect(card.querySelector('input[type="password"]')).toBeNull();     // neither the code nor the key field is left on the card
    fireEvent.click(screen.getByRole("button", { name: "ให้ AI อ่านข่าว" }));
    await waitFor(() => expect(screen.getAllByRole("article", { name: "ผลเช็กเหตุผลของ AOT" })).toHaveLength(2));
    expect(sent.filter((call) => call.url === "/api/tiny/check").pop()!.body.ai_key).toBe(OWN_KEY);
  });

  it("reads a pasted link, takes its headline apart, and keeps the link with the record", async () => {
    fakeBackend();
    render(<TinyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "AOT" }));
    fireEvent.click(await screen.findByRole("button", { name: /ใช้วันนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "คลิปหรือโพสต์ในโซเชียล" }));
    const link = await screen.findByLabelText("ลิงก์ของข่าวหรือโพสต์");
    fireEvent.change(link, { target: { value: "https://x.example/blocked" } });
    fireEvent.click(screen.getByRole("button", { name: "อ่านจากลิงก์" }));
    expect((await screen.findByRole("alert")).textContent).toContain("เปิดลิงก์นี้ไม่ได้");
    fireEvent.change(link, { target: { value: "https://x.example/news/1" } });
    fireEvent.click(screen.getByRole("button", { name: "อ่านจากลิงก์" }));
    await screen.findByRole("region", { name: "โพสต์ที่แยกแล้ว" });
    expect(document.body.textContent).toContain("อ่านจากลิงก์ได้: AOT ปันผลสม่ำเสมอ ผู้โดยสารเพิ่มขึ้น");
    const sorted = sent.filter((call) => call.url === "/api/tiny/post").pop()!.body;
    expect(sorted.text).toBe("AOT ปันผลสม่ำเสมอ ผู้โดยสารเพิ่มขึ้น\nบริษัทจ่ายปันผลทุกปี นักวิเคราะห์มองว่าปีหน้ากำไรน่าจะโตต่อ");
    fireEvent.click(screen.getByRole("button", { name: /ไปเลือกเหตุผลของคุณ/ }));
    fireEvent.click(await screen.findByRole("button", { name: "ปันผลน่าสนใจ" }));
    fireEvent.click(screen.getByRole("button", { name: /จดเหตุผลนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: /ใช้ค่าที่แนะนำ/ }));
    fireEvent.click(await screen.findByRole("button", { name: "กลับมาทบทวนเองก่อน" }));
    await screen.findByRole("button", { name: /ดูผลเช็ก/ });
    const saved = JSON.parse(localStorage.getItem("tiny.notes") ?? "[]")[0];
    expect(saved.idea_link).toEqual({ url: "https://x.example/news/1", title: "AOT ปันผลสม่ำเสมอ ผู้โดยสารเพิ่มขึ้น", site: "Test Post", published: "2026-03-01" });
    fireEvent.click(screen.getByRole("button", { name: /ดูผลเช็ก/ }));
    const card = await screen.findByRole("article", { name: "ผลเช็กเหตุผลของ AOT" });
    expect(card.querySelector('[data-part="own"] a[href="https://x.example/news/1"]')).not.toBeNull();
  });

  it("offers one recommended setting for when to come back, and saves it in one press", async () => {
    fakeBackend();
    render(<TinyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "AOT" }));
    fireEvent.click(await screen.findByRole("button", { name: /ใช้วันนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "คนรู้จักบอก" }));
    fireEvent.click(await screen.findByRole("button", { name: "ปันผลน่าสนใจ" }));
    fireEvent.click(screen.getByRole("button", { name: /จดเหตุผลนี้/ }));
    const use = await screen.findByRole("button", { name: /ใช้ค่าที่แนะนำ/ });
    // The sentence names the figure behind the reason, in plain words.
    expect(document.querySelector(".tn-rule-plain")?.textContent).toContain("ราคาลงเกิน 15% นับจากวันที่ซื้อ หรือ ปันผลต่อหุ้นเปลี่ยน");
    expect(screen.queryByLabelText(/ราคาลงเกินกี่เปอร์เซ็นต์/)).toBeNull();          // the fields stay folded
    fireEvent.click(use);
    fireEvent.click(await screen.findByRole("button", { name: "กลับมาทบทวนเองก่อน" }));
    await screen.findByRole("button", { name: /ดูผลเช็ก/ });
    const saved = JSON.parse(localStorage.getItem("tiny.notes") ?? "[]")[0];
    expect(saved).toMatchObject({ threshold: 15, alerts: { evidence: true, news: false, rise_pct: null, every_months: null } });
    // After the card, the next thing to do leads and another day is a side road.
    fireEvent.click(screen.getByRole("button", { name: /ดูผลเช็ก/ }));
    await screen.findByRole("article", { name: "ผลเช็กเหตุผลของ AOT" });
    expect(screen.getByRole("button", { name: /จดหุ้นตัวใหม่/ }).className).toContain("tn-btn-primary");
    expect(screen.queryByRole("button", { name: /ดูผลเช็ก/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ลองดูผลของวันอื่น" }));
    expect(screen.getByRole("button", { name: /ดูผลเช็ก/ })).toBeTruthy();
  });

  it("takes a pasted post apart by rule first, by AI only when asked, and never calls it true or false", async () => {
    fakeBackend();
    render(<TinyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "AOT" }));
    fireEvent.click(await screen.findByRole("button", { name: /ใช้วันนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "คลิปหรือโพสต์ในโซเชียล" }));
    const sort = await screen.findByRole("button", { name: "แยกโพสต์นี้" });
    expect((sort as HTMLButtonElement).disabled).toBe(true);                        // nothing to sort yet
    fireEvent.click(screen.getByRole("button", { name: "ใช้โพสต์ตัวอย่าง" }));
    fireEvent.click(sort);
    const byRule = await screen.findByRole("region", { name: "โพสต์ที่แยกแล้ว" });
    expect(byRule.textContent).toContain("แยกด้วยกฎคำ ไม่ได้ใช้ AI");
    expect(byRule.textContent).toContain("จริงหรือไม่จริง");
    expect(byRule.textContent).toContain("เรื่องที่โพสต์ไม่ได้พูดถึง");
    const first = sent.filter((call) => call.url === "/api/tiny/post");
    expect(first).toHaveLength(1);
    expect(first[0].body.ai_code).toBeUndefined();                                    // the first sorting asks for no AI
    expect(first[0].body.ai_key).toBeUndefined();

    // Asking for AI takes the code (or an own key) and shows a second, finer sorting.
    fireEvent.change(screen.getByLabelText("รหัสของทีม"), { target: { value: "the-test-code" } });
    fireEvent.click(screen.getByRole("button", { name: "ให้ AI แยกให้ละเอียดขึ้น" }));
    await waitFor(() => expect(screen.getAllByRole("region", { name: "โพสต์ที่แยกแล้ว" })).toHaveLength(2));
    const byAi = screen.getAllByRole("region", { name: "โพสต์ที่แยกแล้ว" })[1];
    expect(byAi.textContent).toContain("AI แยกให้");
    expect(byAi.textContent).toContain("ตัดออก 1 ข้อความ");
    expect(sent.filter((call) => call.url === "/api/tiny/post").pop()!.body.ai_code).toBe("the-test-code");

    // The reason the post touches is marked, not chosen: the user still picks.
    fireEvent.click(screen.getByRole("button", { name: /ไปเลือกเหตุผลของคุณ/ }));
    const touched = await screen.findByRole("button", { name: "ปันผลน่าสนใจ" });
    expect(touched.getAttribute("data-suggested")).toBe("true");
    expect(touched.getAttribute("aria-pressed")).not.toBe("true");
  });

  it("offers the checkable reasons close to what the user typed, and leaves the choice to the user", async () => {
    localStorage.setItem(AI_KEY_STORE, OWN_KEY);
    fakeBackend();
    render(<TinyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "AOT" }));
    fireEvent.click(await screen.findByRole("button", { name: /ใช้วันนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "ถาม AI" }));
    fireEvent.change(await screen.findByLabelText(/เหตุผลของคุณเอง/), { target: { value: "บริษัทนี้จ่ายเงินให้ผู้ถือหุ้นสม่ำเสมอ" } });
    fireEvent.click(screen.getByRole("button", { name: /ให้ AI จับคู่/ }));
    fireEvent.click(await screen.findByRole("button", { name: "ให้ AI หาข้อที่ตรวจได้ที่ใกล้กับที่พิมพ์" }));
    await waitFor(() => expect(document.body.textContent).toContain('ที่คุณพิมพ์ใกล้กับข้อ "ปันผลน่าสนใจ"'));
    const match = sent.find((call) => call.url === "/api/tiny/match")!.body;
    expect(match).toMatchObject({ ticker: "AOT", text: "บริษัทนี้จ่ายเงินให้ผู้ถือหุ้นสม่ำเสมอ", ai_key: OWN_KEY });
    // The suggestion is marked, not selected: the typed words are kept, and the user decides about the option.
    const suggestion = screen.getByRole("button", { name: "ปันผลน่าสนใจ" });
    expect(suggestion.getAttribute("data-suggested")).toBe("true");
    expect(suggestion.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: "บริษัทนี้จ่ายเงินให้ผู้ถือหุ้นสม่ำเสมอ" }).getAttribute("aria-pressed")).toBe("true");
  });
});

describe("the visitor's own AI key, in settings", () => {
  it("refuses a key of the wrong shape, keeps a good one in this browser only, and removes it on request", async () => {
    fakeBackend();
    render(<SettingsPage level="medium" onLevel={() => {}} />);
    const field = screen.getByLabelText("คีย์ AI") as HTMLInputElement;
    expect(field.type).toBe("password");
    fireEvent.change(field, { target: { value: "too short" } });
    fireEvent.click(screen.getByRole("button", { name: "เก็บคีย์ในเบราว์เซอร์นี้" }));
    expect(screen.getByRole("status").textContent).toContain("รูปแบบไม่ถูก");
    expect(localStorage.getItem(AI_KEY_STORE)).toBeNull();
    fireEvent.change(field, { target: { value: OWN_KEY } });
    fireEvent.click(screen.getByRole("button", { name: "เก็บคีย์ในเบราว์เซอร์นี้" }));
    expect(localStorage.getItem(AI_KEY_STORE)).toBe(OWN_KEY);
    // Only the last four characters are ever shown.
    expect(document.body.textContent).toContain(`ลงท้ายด้วย ${OWN_KEY.slice(-4)}`);
    expect(document.body.textContent).not.toContain(OWN_KEY);
    fireEvent.click(await screen.findByRole("button", { name: "ลบคีย์" }));
    expect(localStorage.getItem(AI_KEY_STORE)).toBeNull();
  });
});

describe("what the broker would see", () => {
  const note = (over: Partial<Note>): Note => ({ id: "x", ticker: "AOT", name: "", bought_on: "2026-01-05", threshold: 15, created_at: "", seconds: 20,
    reasons: [{ id: "dividend", text: "ปันผลน่าสนใจ", typed: false }], ...over });

  it("shows the consultant what the customer said and which of their signals happened, and says it offers no product", () => {
    localStorage.setItem(FULL_CHECK_KEY, "");
    const held = note({ idea_from: "social", plan: { choice: "talk", text: null }, alerts: { typed: "ผู้บริหารเปลี่ยน" } });
    render(<HandoffPreview note={held} result={result(false)} />);
    const screenText = document.querySelector(".tn-handoff")?.textContent ?? "";
    expect(screenText).toContain("ลูกค้าได้ไอเดียมาจาก");
    expect(screenText).toContain("คลิปหรือโพสต์ในโซเชียล");
    expect(screenText).toContain("ราคาลงเกิน 15% นับจากวันที่ซื้อ (13 ก.พ. 69)");
    expect(screenText).toContain("ขอคุยกับผู้แนะนำ");
    expect(screenText).toContain("ไม่เสนอสินค้าใด");
    expect(screenText).toContain("ยังไม่ได้ส่งจริง");
  });

  it("shows the portfolio on the dashboard before any stock has been recorded", async () => {
    fakeBackend();
    localStorage.setItem(PORTFOLIO_KEY, JSON.stringify({ source: "sample", at: "", items: [{ ticker: "AOT", name: "Airports of Thailand", amount: 40000 }] }));
    render(<TinyNotesPage />);
    expect(await screen.findByRole("heading", { name: "ยังไม่ได้จดหุ้นตัวไหน" })).toBeTruthy();
    const panel = screen.getByRole("region", { name: "พอร์ตที่คุณส่งรูปมา" });
    expect(panel.textContent).toContain("40,000 บาท");
    expect(panel.textContent).toContain("ยังไม่ได้จดเหตุผล");
    expect(panel.textContent).not.toContain("เงิน 0%");                  // no "0% has a reason" line when nothing is recorded
    fireEvent.click(screen.getByRole("button", { name: "ลบพอร์ตนี้ออกจากเครื่อง" }));
    expect(screen.queryByRole("region", { name: "พอร์ตที่คุณส่งรูปมา" })).toBeNull();
    expect(localStorage.getItem(PORTFOLIO_KEY)).toBe("null");
  });

  it("keeps the chat as it was left while another page is open, and clears it only on restart", async () => {
    fakeBackend();
    const goTo = (hash: string) =>
      act(() => {
        window.location.hash = hash;
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "AOT" }));
    await screen.findByRole("button", { name: /ใช้วันนี้/ });
    const thread = () => document.querySelector(".tn-thread")?.textContent ?? "";
    const before = thread();
    expect(before).toContain("AOT");

    goTo("#/settings");
    expect(await screen.findByRole("heading", { name: "ตั้งค่า" })).toBeTruthy();
    expect(document.querySelector(".tn-thread")?.closest("[hidden]")).not.toBeNull();   // alive, not shown
    goTo("#/");
    expect(document.querySelector(".tn-thread")?.closest("[hidden]")).toBeNull();
    expect(thread()).toBe(before);                                                      // same messages, same step
    expect(screen.getByRole("button", { name: /ใช้วันนี้/ })).toBeTruthy();

    // The restart button clears it. One sits in the guide bar and one above the chat for narrow screens.
    fireEvent.click(screen.getAllByRole("button", { name: "เริ่มใหม่" })[0]);
    await waitFor(() => expect(thread()).not.toContain("AOT"));
    expect(await screen.findByRole("button", { name: "AOT" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "เริ่มใหม่" })).toBeNull();               // nothing left to clear
  });

  it("shows a stored value written by one component in every other component that reads it", () => {
    function Reader() {
      const [value] = useStored<string[]>("tiny.test", []);
      return <p data-testid="reader">{value.join(",")}</p>;
    }
    function Writer() {
      const [, setValue] = useStored<string[]>("tiny.test", []);
      return (
        <button type="button" onClick={() => setValue(["a", "b"])}>
          write
        </button>
      );
    }
    render(
      <>
        <Reader />
        <Writer />
      </>,
    );
    expect(screen.getByTestId("reader").textContent).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "write" }));
    expect(screen.getByTestId("reader").textContent).toBe("a,b");
  });

  it("keeps a number with the word it counts and a date in one piece, without changing the text", () => {
    expect(units("ไทนี่อ่านจากรูปได้ 4 ตัว ถูกไหม")).toEqual(["ไทนี่อ่านจากรูปได้", "4 ตัว", "ถูกไหม"]);
    expect(units("ใส่ 16 มิ.ย. 68 ไว้ให้ก่อน")).toEqual(["ใส่", "16 มิ.ย. 68", "ไว้ให้ก่อน"]);
    expect(units("เงิน 70% ของพอร์ต อยู่ในหุ้น")).toEqual(["เงิน", "70% ของพอร์ต", "อยู่ในหุ้น"]);
    const text = "เลือกเหตุผลที่คุณเชื่อเอง ทุกข้อที่ให้เลือก ไทนี่เช็กให้ได้";
    expect(units(text).join(" ")).toBe(text);
  });

  it("splits a portfolio by money and says how much of it has a recorded reason", () => {
    const portfolio = { source: "sample" as const, at: "", items: [{ ticker: "AOT", name: "", amount: 30000 }, { ticker: "IVL", name: "", amount: 10000 }] };
    const rows = portfolioRows(portfolio, [note({ ticker: "AOT" })]);
    expect(rows.map((row) => [row.ticker, row.weight, row.reasons.length])).toEqual([["AOT", 75, 1], ["IVL", 25, 0]]);
    expect(moneyWithReasons(rows)).toBe(75);
    expect(weightOf(portfolio, "IVL")).toBe(25);
    expect(weightOf(portfolio, "PTTEP")).toBeNull();
    expect(portfolioRows(null, [])).toEqual([]);
  });

  it("counts which reasons several stocks rest on, and how the records were completed", () => {
    const notes = [
      note({ id: "a", ticker: "AOT", idea_from: "social", plan: { choice: "review" }, alerts: { news: true } }),
      note({ id: "b", ticker: "PTTEP", stage: "watching", reasons: [{ id: "dividend", text: "ปันผลน่าสนใจ", typed: false }, { id: "typed:x", text: "x", typed: true }] }),
      note({ id: "c", ticker: "IVL", seconds: 0 }),                       // a sample record, not made by a person
    ];
    expect(sharedReasons(notes)).toEqual([{ label: "ปันผลน่าสนใจ", count: 3, tickers: ["AOT", "IVL", "PTTEP"] }]);
    const summary = recordSummary(notes);
    expect(summary.made).toBe(2);
    expect(summary.average).toBe(20);
    expect(summary.rows.map((row) => row.count)).toEqual([1, 1, 1, 1, 0]);
  });
});

describe("the dashboard of recorded stocks", () => {
  const NOTE = { id: "AOT-1", ticker: "AOT", name: "Airports of Thailand", bought_on: "2026-01-05", threshold: 15, created_at: "2026-12-04T00:00:00Z", seconds: 12,
    reasons: [{ id: "dividend", text: "ปันผลน่าสนใจ", typed: false }] };

  it("offers the sample stocks when nothing is recorded, and fills the dashboard in one press", async () => {
    const calls = fakeBackend();
    render(<TinyNotesPage />);
    fireEvent.click(await screen.findByRole("button", { name: /ใส่หุ้นตัวอย่าง 1 ตัว/ }));
    expect((await screen.findByText("-37.0%", { selector: ".tn-ov-big" })).className).toContain("is-down");
    expect(calls).toContain("POST /api/tiny/overview");
    expect(calls.some((call) => call.includes("/api/tiny/check"))).toBe(false);     // the dashboard never asks for a check or the AI by itself
  });

  it("shows one record once, with its chart, level, reasons and news", async () => {
    fakeBackend();
    // The same stock bought on the same day, recorded twice with different reasons and levels: one holding.
    localStorage.setItem("tiny.notes", JSON.stringify([NOTE, { ...NOTE, id: "AOT-2", threshold: 20, reasons: [] }]));
    render(<TinyNotesPage />);
    await screen.findByText("-37.0%", { selector: ".tn-ov-big" });
    expect(document.querySelectorAll(".tn-ov-stock")).toHaveLength(1);
    expect(document.body.textContent).toContain("จึงซ่อนไว้ 1 รายการ");
    expect(document.body.textContent).toContain("AOT ได้ -37.0% ส่วนตลาดได้ -9.9% จึงต่างกัน -27.1 จุด");
    expect(document.querySelectorAll(".tn-ov-line")).toHaveLength(2);                           // the stock and the market; no sector list here
    expect(document.body.textContent).toContain("ถึงครั้งแรก 13 ก.พ. 69");
    expect(document.body.textContent).toContain("ข่าวของหุ้นที่จด");
    expect(document.body.textContent).toContain("ไม่ได้เรียก AI");
  });
});

describe("the alerts page", () => {
  const ONE = [{ id: "AOT-1", ticker: "AOT", name: "Airports of Thailand", bought_on: "2026-01-05", threshold: 15,
    created_at: "2026-12-04T00:00:00Z", seconds: 12, reasons: [{ id: "dividend", text: "ปันผลน่าสนใจ", typed: false }] }];

  it("starts as a free user on the weekly plan, unlocks the other plans by role, and counts each plan's messages", async () => {
    const calls = fakeBackend();
    localStorage.setItem("tiny.notes", JSON.stringify(ONE));
    render(<TinyAlertsPage />);
    await screen.findByRole("region", { name: "ข้อความที่ไทนี่จะส่ง" });
    const text = () => document.body.textContent ?? "";
    expect(text()).toContain("ยังไม่ได้ต่อ (ตัวอย่าง)");
    // One signal goes out in every plan. News: one weekly summary, or two daily ones, plus one instant alert for the item that names the company.
    expect((screen.getByRole("radio", { name: /สรุปรายสัปดาห์/ }) as HTMLInputElement).checked).toBe(true);
    expect(text()).toContain("ไทนี่จะทักคุณแล้ว 2 ครั้ง");
    expect(text()).toContain("ราคาลงเกิน 15% นับจากวันที่ซื้อ");
    expect(text()).toContain("เหตุผลที่คุณจดไว้: ปันผลน่าสนใจ ยังจริงอยู่ไหม");
    // Shown as a free user, the customer plans and the consultant option are locked.
    expect((screen.getByRole("radio", { name: /สรุปรายวัน และเตือนทันที/ }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("checkbox", { name: /ให้ผู้แนะนำของคุณเห็นข้อความเหล่านี้ด้วย/ }) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "ลูกค้า Trinity" }));
    fireEvent.click(screen.getByRole("radio", { name: /สรุปรายวัน และเตือนทันที/ }));
    expect(text()).toContain("ไทนี่จะทักคุณแล้ว 4 ครั้ง");
    expect(text()).toContain("AOT: ข่าวของหุ้นที่จด");
    expect(text()).not.toContain("ผู้แนะนำเห็นด้วย");
    fireEvent.click(screen.getByRole("button", { name: "ลูกค้าที่มีผู้แนะนำ" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /ให้ผู้แนะนำของคุณเห็นข้อความเหล่านี้ด้วย/ }));
    expect(text()).toContain("ผู้แนะนำเห็นด้วย");
    fireEvent.click(screen.getByRole("button", { name: "ผู้ใช้ฟรี" }));                    // back to free: weekly again, nobody else sees it
    expect(text()).toContain("ไทนี่จะทักคุณแล้ว 2 ครั้ง");
    expect(text()).not.toContain("ผู้แนะนำเห็นด้วย");
    expect(JSON.parse(localStorage.getItem("tiny.alertPlan") ?? "null")).toBe("instant");          // the choice is kept in this browser
    expect(text()).toContain("ไม่แนะนำให้ซื้อ ขาย หรือถือ");
    expect(calls.some((call) => call.includes("/api/tiny/check"))).toBe(false);
  });

  it("points to the chat when nothing is recorded", async () => {
    fakeBackend();
    render(<TinyAlertsPage />);
    expect(await screen.findByText("ยังไม่มีอะไรให้แจ้งเตือน")).toBeTruthy();
  });

  it("puts days of one week in one weekly summary, starting on Monday", () => {
    expect(weekStart("2026-03-04")).toBe("2026-03-02");
    expect(weekStart("2026-03-08")).toBe("2026-03-02");     // Sunday belongs to the week that began on Monday
    expect(weekStart("2026-03-09")).toBe("2026-03-09");
  });
});

describe("the shape of a visitor's own key", () => {
  it("accepts newer keys that carry a dot, and still refuses spaces", () => {
    expect(looksLikeKey("AQ.made-up-key-for-tests-only-0002")).toBe(true);
    expect(looksLikeKey("  made-up-key-for-tests-only-0001  ")).toBe(true);   // stray spaces around it are trimmed
    expect(looksLikeKey("made up key with spaces 0001")).toBe(false);
  });
});
