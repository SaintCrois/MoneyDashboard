import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { safeUrl } from "../api";
import { TinyNotesPage, TinyPage } from "../pages/Tiny";
import { AiBrief, ReasonRow } from "./CheckCard";
import { LEVEL_LIMITS, typedLevel } from "./model";
import { ApiError, checkProblem, isNote, movedPct, signedPct, thaiDate, type CheckResult, type Demo, type Inventory } from "../tinyApi";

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
    if (url === "/api/tiny/demo") return reply(DEMO);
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
      const code = JSON.parse(String(init?.body)).ai_code as string | undefined;
      if (code === undefined) return reply(result(true));
      return code === "the-test-code" ? reply(result(false)) : reply({ detail: "รหัสไม่ถูกต้อง" }, 401);
    }
    return reply({ detail: "not found" }, 404);
  });
  return calls;
}

beforeEach(() => {
  localStorage.clear();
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
    expect(plain.container.textContent).toContain("ข่าวเรื่องนี้ในช่วงที่ถือ 4 ข่าว");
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
  async function recordAndCheck() {
    render(<TinyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "AOT" }));
    fireEvent.click(await screen.findByRole("button", { name: /ใช้วันนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "การท่องเที่ยวและการเดินทางกำลังฟื้น" }));
    fireEvent.click(screen.getByRole("button", { name: /จดเหตุผลนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "ราคาลงเกิน 15%" }));
    fireEvent.click(screen.getByRole("button", { name: "มีข่าวที่เกี่ยวกับเหตุผล" }));
    fireEvent.change(screen.getByLabelText(/อย่างอื่นที่อยากให้เตือน/), { target: { value: "ผู้บริหารเปลี่ยน" } });
    fireEvent.click(screen.getByRole("button", { name: /ตั้งตามนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: /ข้ามไปวันนี้/ }));
    return screen.findByRole("article", { name: "ผลเช็กเหตุผลของ AOT" });
  }

  it("saves the typed fall, rise and months instead of fixed ones", async () => {
    fakeBackend();
    render(<TinyPage />);
    fireEvent.click(await screen.findByRole("button", { name: "AOT" }));
    fireEvent.click(await screen.findByRole("button", { name: /ใช้วันนี้/ }));
    fireEvent.click(await screen.findByRole("button", { name: "การท่องเที่ยวและการเดินทางกำลังฟื้น" }));
    fireEvent.click(screen.getByRole("button", { name: /จดเหตุผลนี้/ }));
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
    await screen.findByRole("button", { name: /ข้ามไปวันนี้/ });
    const saved = JSON.parse(localStorage.getItem("tiny.notes") ?? "[]");
    expect(saved[0]).toMatchObject({ threshold: 12, alerts: { rise_pct: 35, every_months: 6 } });
  });

  it("records the purchase in this browser and shows the card", async () => {
    const calls = fakeBackend();
    const card = await recordAndCheck();
    expect(card.textContent).toContain("AOT ราคาลง 30.0%");
    // The move is shown as a comparison with the gap in points, never as a cause.
    expect(card.querySelectorAll(".tn-compare-bar")).toHaveLength(2);
    expect(card.textContent).toContain("AOT ลงมากกว่า 21.5 จุด");
    expect(card.textContent).toContain("ไม่ได้บอกว่าราคาขยับเพราะอะไร");
    expect(card.textContent).not.toContain("ตัวบริษัทเอง");
    const saved = JSON.parse(localStorage.getItem("tiny.notes") ?? "[]");
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ ticker: "AOT", bought_on: "2026-01-05", threshold: 15 });
    // More than a fall in price can call Tiny back: what was chosen is saved with the purchase and shown on the card.
    expect(saved[0].alerts).toMatchObject({ news: true, evidence: false, typed: "ผู้บริหารเปลี่ยน" });
    expect(card.textContent).toContain("สัญญาณที่คุณตั้งไว้ เกิดขึ้นแล้ว 1 จาก 3 ข้อ");
    expect(card.textContent).toContain("เกิดขึ้นแล้ว 13 ก.พ. 69");
    expect(card.textContent).toContain("ไทนี่เฝ้าดูให้ไม่ได้");
    expect(calls).toContain("POST /api/tiny/check");
  });

  it("draws where the data comes from, and says so on the card", async () => {
    fakeBackend();
    const card = await recordAndCheck();
    // The map: four sources, seven steps, and one line for every source a step reads.
    expect(document.querySelectorAll(".tn-fm-sources li")).toHaveLength(4);
    expect(document.querySelectorAll(".tn-fm-steps li")).toHaveLength(7);
    expect(document.querySelectorAll(".tn-fm-lines path").length).toBeGreaterThanOrEqual(10);
    expect(document.querySelector('.tn-fm-sources li[data-source="note"]')?.textContent).toContain("AOT");
    // The card is short until asked; opened, each part names its sources.
    expect(card.querySelectorAll(".tn-from")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: /ดูรายละเอียดและที่มา/ }));
    const from = [...card.querySelectorAll(".tn-from")].map((el) => el.textContent ?? "");
    expect(from.length).toBeGreaterThanOrEqual(3);
    expect(from[0]).toContain("ไฟล์ราคาหุ้น");
    expect(card.querySelector('[data-part="parts"] .tn-from')?.textContent).not.toContain("รายชื่อหุ้นในหมวด"); // this stock has no sector list
    expect(card.textContent).toContain("นี่คือการเทียบ ไม่ใช่คำอธิบายสาเหตุ");
    // Pointing at a source dims the steps that do not read it.
    fireEvent.mouseEnter(document.querySelector('.tn-fm-sources li[data-source="news"]')!);
    const dimmed = [...document.querySelectorAll(".tn-fm-steps li")].map((li) => li.className.includes("is-dim"));
    expect(dimmed).toEqual([true, true, true, false, false, false, false]);
  });

  it("shows a link that is not a web address as plain text", async () => {
    fakeBackend();
    const card = await recordAndCheck();
    fireEvent.click(screen.getByRole("button", { name: /ดูรายละเอียดและที่มา/ }));
    expect(card.textContent).toContain("ข่าวจากลิงก์ที่ไม่ใช่เว็บ");
    expect([...card.querySelectorAll("a")].some((a) => (a.getAttribute("href") ?? "").startsWith("javascript:"))).toBe(false);
  });

  it("never uses the AI by itself: the person asks on the card and types the code each time", async () => {
    const calls = fakeBackend();
    const card = await recordAndCheck();
    expect(card.textContent).toContain("AI ทำงานเฉพาะเมื่อคุณสั่ง");
    expect(card.textContent).not.toContain("ความเห็นของ AI");

    const code = card.querySelector('input[type="password"]') as HTMLInputElement;
    fireEvent.change(code, { target: { value: "a-wrong-code" } });
    fireEvent.click(screen.getByRole("button", { name: "ให้ AI อ่านข่าว" }));
    expect((await screen.findByRole("alert")).textContent).toBe("รหัสไม่ถูกต้อง");

    fireEvent.change(code, { target: { value: "the-test-code" } });
    fireEvent.click(screen.getByRole("button", { name: "ให้ AI อ่านข่าว" }));
    await waitFor(() => expect(screen.getAllByRole("article", { name: "ผลเช็กเหตุผลของ AOT" })).toHaveLength(2));
    const second = screen.getAllByRole("article", { name: "ผลเช็กเหตุผลของ AOT" })[1];
    // The message leads with the model's view of the reason; the article-by-article readings wait in the details.
    expect(second.textContent).toContain("ความเห็นของ AI");
    expect(second.textContent).toContain("ข่าวโดยรวมขัดกับเหตุผล");
    expect(second.textContent).toContain("การเดินทางยังไม่ฟื้นตามที่จดไว้");
    expect(second.textContent).not.toContain("AI อ่านแล้ว: ข่าวนี้ขัดกับเหตุผล");
    fireEvent.click(screen.getAllByRole("button", { name: /ดูรายละเอียดและที่มา/ })[1]);
    expect(second.textContent).toContain("AI อ่านแล้ว: ข่าวนี้ขัดกับเหตุผล");
    expect(second.textContent).toContain("การเช็กครั้งนี้ใช้ AI อ่านข่าว 1 ชิ้น");
    expect(calls.filter((call) => call === "POST /api/tiny/check")).toHaveLength(3); // plain, wrong code, right code
    expect(localStorage.getItem("tiny.notes")).not.toContain("the-test-code");
    expect(JSON.stringify(localStorage)).not.toContain("the-test-code");
    // The code is not remembered: the field on the new card is empty again.
    expect(document.cookie).toBe("");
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
    expect(document.querySelectorAll(".tn-ov-table tbody tr")).toHaveLength(1);
    expect(document.body.textContent).toContain("จึงซ่อนไว้ 1 รายการ");
    expect(document.body.textContent).toContain("AOT ได้ -37.0% ส่วนตลาดได้ -9.9% จึงต่างกัน -27.1 จุด");
    expect(document.querySelectorAll(".tn-ov-line")).toHaveLength(2);                           // the stock and the market; no sector list here
    expect(document.body.textContent).toContain("ถึงครั้งแรก 13 ก.พ. 69");
    expect(document.body.textContent).toContain("ข่าวของหุ้นที่จด");
    expect(document.body.textContent).toContain("ไม่ได้เรียก AI");
  });
});
