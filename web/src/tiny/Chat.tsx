import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ImageUp, Plus, RotateCcw, Sparkles } from "lucide-react";
import { Mascot } from "../Mascot";
import { useStored } from "../hooks";
import { checkProblem, forStage, stageWords, thaiDate, tinyApi, type AiAsk, type AiSession, type CheckResult, type Demo, type DemoStock, type IdeaFrom, type Note, type NoteAlerts, type NotedReason, type NotePlan, type PageRead, type PostSplit, type ReasonOption, type Stage } from "../tinyApi";
import { AiAccess } from "./AiAccess";
import { CheckCard, DataPill, HandoffPreview } from "./CheckCard";
import { latestRecords, moneyWithReasons, portfolioRows, readNotes, weightOf } from "./insight";
import { AUTO_BEAT_MS, type Behind, type Call, DEFAULT_MONTHS, DEFAULT_RISE_PCT, EXTRA_SIGNALS, type ExtraSignal, FULL_CHECK_KEY, type Holding, IDEA_LABEL, IDEA_SOURCES, type LastCheck, LEVEL_LIMITS, type Msg, OUTLETS_KEY, PLAN_CHOICES, planText, type Portfolio, PORTFOLIO_KEY, SAMPLE_AMOUNTS, type Step, THRESHOLDS, typedLevel, type Without } from "./model";
import { Phrases } from "./Phrases";
import { PortfolioList, PortfolioShot, SAMPLE_NOTE } from "./Portfolio";
import { PostBreakdown, samplePost, touchedOptions } from "./PostSplit";

/**
 * The chat with Tiny: a fixed script that records a purchase (or a stock being watched) and
 * then runs the check.
 *
 * It is written for LINE: every question is a short message answered with one tap or a few
 * typed words, and the result is one small card. Anything bigger opens as a web page.
 */

/** The per-share figure each number-based reason is checked on, in everyday words. */
const FIGURE_NAME: Record<string, string> = { dividend: "ปันผลต่อหุ้น", cheap_pe: "กำไรต่อหุ้น", cheap_pbv: "มูลค่าทางบัญชีต่อหุ้น" };

export const OPENING: Msg[] = [
  {
    id: 1,
    from: "tiny",
    kind: "text",
    text: "สวัสดี ไทนี่เป็นระบบอัตโนมัติ ช่วยจดว่าคุณซื้อหรือสนใจหุ้นเพราะอะไร แล้วกลับมาเช็กเหตุผลนั้นให้เมื่อสัญญาณที่คุณตั้งไว้เกิดขึ้น",
    sub: "ไทนี่ไม่แนะนำให้ซื้อ ขาย หรือถือ",
  },
  { id: 2, from: "tiny", kind: "text", text: "ซื้อหรือกำลังดูหุ้นตัวไหนอยู่" },
];

/** Clock time as "09:41", for the stamp beside a bubble. */
function clock(): string {
  return new Date().toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false });
}

/** Tiny's picture beside a bubble. Later bubbles in the same run keep the space but not the picture. */
function TinyFace({ show }: { show: boolean }) {
  return <span className={`tn-msg-face${show ? " is-shown" : ""}`}>{show ? <Mascot size={26} plain /> : null}</span>;
}

/** What was chosen at the "what would make this wrong, and when to come back" step, kept until the plan is set. */
interface Pending {
  threshold: number;
  alerts: NoteAlerts;
  chosen: string[];
}

export function Chat({
  demo,
  onSaved,
  onBehind,
  onCall,
  auto,
  onAutoDone,
}: {
  demo: Demo;
  onSaved: (note: Note) => void;
  onBehind: (patch: Partial<Behind>) => void;
  onCall: (call: Omit<Call, "id">) => void;
  /** When true the chat answers its own questions with the first demo stock, one step at a time. */
  auto: boolean;
  onAutoDone: () => void;
}) {
  const [msgs, setMsgs] = useState<Msg[]>(() => OPENING.map((msg) => ({ ...msg, at: clock() })));
  const [step, setStep] = useState<Step>("stock");
  const [stock, setStock] = useState<DemoStock | null>(null);
  const [options, setOptions] = useState<ReasonOption[] | null>(null);
  const [bought, setBought] = useState("");
  const [stage, setStage] = useState<Stage>("holding");
  const [ideaFrom, setIdeaFrom] = useState<IdeaFrom | null>(null);
  /** Where the idea came from in the user's own words, when none of the offered answers fits. */
  const [ideaTyped, setIdeaTyped] = useState("");
  const [picked, setPicked] = useState<NotedReason[]>([]);
  /** The latest earlier record of the stock being recorded, when there is one. */
  const [prior, setPrior] = useState<Note | null>(null);
  /** True while Tiny waits for the answer to "do the earlier reasons still hold?". */
  const [carryAsk, setCarryAsk] = useState(false);
  const [typed, setTyped] = useState("");
  /** Options the model said are close to what the user typed. The user still decides. */
  const [suggested, setSuggested] = useState<string[]>([]);
  /** The post the user pasted when the idea came from social media, and how it was sorted. */
  const [postText, setPostText] = useState("");
  const [postSplit, setPostSplit] = useState<PostSplit | null>(null);
  const [postBusy, setPostBusy] = useState(false);
  const [postProblem, setPostProblem] = useState("");
  /** A link the user pasted instead of the post's text, and what its page says about itself. */
  const [linkText, setLinkText] = useState("");
  const [postLink, setPostLink] = useState<PageRead | null>(null);
  /** The rule step offers one recommended setting; the full set of fields opens only on request. */
  const [ruleOpen, setRuleOpen] = useState(false);
  /** After a check, trying another day is a side road, so its field stays folded until asked for. */
  const [dayOpen, setDayOpen] = useState(false);
  const [matchOpen, setMatchOpen] = useState(false);
  // The levels are typed, so they are kept as text; the numbers below are null while a field is not usable.
  const [dropText, setDropText] = useState("");
  const [riseText, setRiseText] = useState(String(DEFAULT_RISE_PCT));
  const [monthsText, setMonthsText] = useState(String(DEFAULT_MONTHS));
  const [extras, setExtras] = useState<ExtraSignal[]>([]);
  const [ownSignal, setOwnSignal] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [ownPlan, setOwnPlan] = useState("");
  const [note, setNote] = useState<Note | null>(null);
  const [asOf, setAsOf] = useState("");
  const [session, setSession] = useState<Pick<AiSession, "ai_connected" | "code_required">>({ ai_connected: true, code_required: true });
  const [, setLast] = useStored<LastCheck | null>("tiny.lastCheck", null);
  const [portfolio, setPortfolio] = useStored<Portfolio | null>(PORTFOLIO_KEY, null);
  /** The portfolio Tiny "read" from the picture, waiting for the user to say it is right. */
  const [draft, setDraft] = useState<Holding[] | null>(null);
  const [outlets] = useStored<string[] | null>(OUTLETS_KEY, null);
  /** Every checkable stock, for a stock that is not among the demo buttons. Loaded once. */
  const [others, setOthers] = useState<DemoStock[]>([]);
  const [otherText, setOtherText] = useState("");
  const [otherProblem, setOtherProblem] = useState("");
  const startedAt = useRef(0);
  /** Counts stock choices, so an answer for an earlier choice is ignored when it arrives late. */
  const choiceNo = useRef(0);
  const nextId = useRef(OPENING.length + 1);
  const firstDay = demo.price_days.first ?? undefined;
  const lastDay = demo.price_days.last ?? undefined;
  const lastRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const words = stageWords(stage);

  const push = (...items: Without<Msg, "id">[]) =>
    setMsgs((current) => [...current, ...items.map((item) => ({ ...item, id: nextId.current++, at: clock() }) as Msg)]);

  useEffect(() => {
    tinyApi.stocks().then(
      (got) => setOthers(got.stocks),
      () => undefined,
    );
  }, []);

  /** Pick a stock typed by its ticker. Any stock with prices can be recorded, not only the demo ones. */
  function chooseOther() {
    const wanted = otherText.trim().toUpperCase();
    if (!wanted) return;
    const found = demo.stocks.find((s) => s.ticker === wanted) ?? others.find((s) => s.ticker === wanted);
    if (!found) {
      setOtherProblem(`ไม่มี ${wanted} ในข้อมูลราคาที่ไทนี่ใช้ ลองพิมพ์ชื่อย่อหุ้นอีกครั้ง`);
      return;
    }
    setOtherProblem("");
    setOtherText("");
    chooseStock(found);
  }

  // What asking for AI takes on this server. Unknown is treated as "a code is needed".
  useEffect(() => {
    tinyApi.session().then(
      (told) => setSession({ ai_connected: told.ai_connected, code_required: told.code_required }),
      () => undefined,
    );
  }, []);

  // Only the thread scrolls, inside its own frame; the page stays still.
  // A result card is brought to the top of the thread so it can be read from its first line.
  useEffect(() => {
    const thread = threadRef.current;
    if (!thread || msgs.length <= OPENING.length) return;
    const latest = msgs[msgs.length - 1];
    const wide = latest.kind === "card" || latest.kind === "handoff" || latest.kind === "post";
    const top = wide && lastRef.current ? lastRef.current.offsetTop - 8 : thread.scrollHeight;
    thread.scrollTo({ top, behavior: "smooth" });
  }, [msgs.length, step]);

  // Tell the behind-the-scenes view what has been gathered so far.
  useEffect(() => {
    onBehind({
      ticker: stock?.ticker ?? null,
      bought: stock && step !== "stock" ? bought : null,
      reasons: picked,
      threshold: note?.threshold ?? pending?.threshold ?? null,
      step,
      started: msgs.length > OPENING.length,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stock, bought, picked, note, pending, step, msgs.length]);

  /** Run a backend call and report how long it took and what came back. */
  function timed<T>(label: string, run: () => Promise<T>, describe: (data: T) => string): Promise<T> {
    const started = performance.now();
    return run().then(
      (data) => {
        onCall({ label, ms: Math.round(performance.now() - started), ok: true, summary: describe(data) });
        return data;
      },
      (error) => {
        onCall({ label, ms: Math.round(performance.now() - started), ok: false, summary: "ไม่สำเร็จ" });
        throw error;
      },
    );
  }

  /**
   * The user sends a picture of their portfolio screen and Tiny reads the holdings from it.
   * Scripted in this prototype: the picture and what is "read" are a prepared sample built
   * from the demo stocks with round amounts. No picture leaves the browser and no model is used.
   */
  function sendShot() {
    const items = demo.stocks.slice(0, SAMPLE_AMOUNTS.length).map((item, index) => ({ ticker: item.ticker, name: item.name, amount: SAMPLE_AMOUNTS[index] }));
    if (!items.length) return;
    setDraft(items);
    push(
      { from: "me", kind: "shot", items },
      { from: "tiny", kind: "text", text: `ไทนี่อ่านจากรูปได้ ${items.length} ตัว ถูกไหม`, sub: SAMPLE_NOTE },
      { from: "tiny", kind: "port", items },
    );
    setStep("port");
  }

  function confirmPort(right: boolean) {
    if (!draft) return;
    if (right) {
      setPortfolio({ items: draft, source: "sample", at: new Date().toISOString() });
      push(
        { from: "me", kind: "text", text: "ใช่ ตามนี้" },
        {
          from: "tiny",
          kind: "text",
          text: "เก็บพอร์ตไว้ในเครื่องคุณแล้ว พอร์ตบอกว่าถืออะไร ส่วนเหตุผลเป็นเรื่องของแต่ละตัว อยากเริ่มจดเหตุผลของตัวไหนก่อน",
          link: { href: "#/notes", label: "เปิดภาพรวมของพอร์ตในเว็บ" },
        },
      );
    } else {
      push({ from: "me", kind: "text", text: "ไม่ใช่" }, { from: "tiny", kind: "text", text: "ไม่เก็บพอร์ตนี้ เลือกหุ้นที่จะจดเองได้เลย" });
    }
    setDraft(null);
    setStep("stock");
  }

  function chooseStock(choice: DemoStock) {
    startedAt.current = Date.now();
    const mine = ++choiceNo.current;
    onBehind({ result: null });
    setStock(choice);
    setBought(choice.window.start);
    setStage("holding");
    setOptions(null);
    setPicked([]);
    setSuggested([]);
    setCarryAsk(false);
    const before = latestRecords(readNotes()).find((record) => record.ticker === choice.ticker) ?? null;
    setPrior(before);
    timed(
      `GET /api/tiny/reasons/${choice.ticker}`,
      () => tinyApi.reasons(choice.ticker),
      (data) => `ได้เหตุผลที่เช็กได้ ${data.reasons.length} ข้อ`,
    )
      .then((data) => mine === choiceNo.current && setOptions(data.reasons))
      .catch(() => mine === choiceNo.current && setOptions([]));
    push(
      { from: "me", kind: "text", text: choice.ticker },
      ...(before
        ? [
            {
              from: "tiny",
              kind: "text",
              text: `คุณเคยจด ${choice.ticker} ไว้แล้ว ตอน${before.stage === "watching" ? "เริ่มดู" : "ซื้อ"} ${thaiDate(before.bought_on)}`,
              sub: `เหตุผลที่จดไว้: ${before.reasons.map((reason) => reason.text).join(" กับ ") || "ไม่ได้จด"} เดี๋ยวไทนี่จะถามว่าเหตุผลเดิมยังอยู่ไหม`,
            } as Without<Msg, "id" | "at">,
          ]
        : []),
      {
        from: "tiny",
        kind: "text",
        text: `${choice.ticker} ซื้อแล้ว หรือยังดูอยู่ และเริ่มวันไหน`,
        sub: firstDay && lastDay ? `ต้นแบบมีราคาตั้งแต่ ${thaiDate(firstDay)} ถึง ${thaiDate(lastDay)}` : undefined,
      },
    );
    setStep("bought");
  }

  function confirmBought() {
    if (!bought || !stock) return;
    push(
      { from: "me", kind: "text", text: stage === "watching" ? `ยังไม่ซื้อ เริ่มดู ${thaiDate(bought)}` : `ซื้อ ${thaiDate(bought)}` },
      {
        from: "tiny",
        kind: "text",
        text: `ได้ไอเดียเรื่อง ${stock.ticker} มาจากไหน`,
        sub:
          prior && prior.bought_on === bought
            ? `วันเดียวกับที่จดไว้ก่อนหน้า รอบนี้จะใช้แทนของเดิม ตอบตามจริงได้เลย ไทนี่ไม่ตัดสิน`
            : "ตอบตามจริงได้เลย ไทนี่ไม่ตัดสิน",
      },
    );
    setStep("idea");
  }

  /** `own` is given when the user typed where the idea came from instead of tapping an answer. */
  function chooseIdea(from: IdeaFrom, own = "") {
    const typedSource = own.trim().replace(/\s+/g, " ").slice(0, 120);
    if (from === "other" && !typedSource) return;
    setIdeaFrom(from);
    setIdeaTyped(from === "other" ? typedSource : "");
    const mine: Without<Msg, "id" | "at"> = { from: "me", kind: "text", text: from === "other" ? typedSource : IDEA_LABEL[from] };
    if (from === "social") {
      // An idea from a post: Tiny offers to take the post apart before asking for the user's own reasons.
      setPostText("");
      setPostSplit(null);
      setPostProblem("");
      setLinkText("");
      setPostLink(null);
      push(mine, {
        from: "tiny",
        kind: "text",
        text: "วางข้อความของโพสต์นั้นได้ไหม ไทนี่จะแยกให้ดูว่าส่วนไหนตรวจกับข้อมูลได้ ส่วนไหนเป็นความเห็นหรือคำทำนาย",
        sub: "ไทนี่ไม่ตัดสินว่าโพสต์จริงหรือไม่จริง จะข้ามขั้นนี้ก็ได้",
      });
      setStep("post");
      return;
    }
    push(mine, askReasons(from !== "self"));
    setStep("reasons");
  }

  /** Tiny's question for the user's own reasons. */
  function askReasons(fromOthers: boolean): Without<Msg, "id" | "at"> {
    if (prior && prior.reasons.length) {
      setCarryAsk(true);
      return {
        from: "tiny",
        kind: "text",
        text: `รอบก่อนคุณจดว่า ${prior.reasons.map((reason) => reason.text).join(" กับ ")} ตอนนี้เหตุผลเดิมยังอยู่ไหม`,
        sub: "ถ้ายังอยู่ ไทนี่เลือกข้อเดิมไว้ให้ ข้อไหนไม่จริงแล้วกดออกได้",
      };
    }
    return {
      from: "tiny",
      kind: "text",
      text: stage === "watching" ? "สนใจเพราะอะไร เลือกได้หลายข้อ" : "ซื้อเพราะอะไร เลือกได้หลายข้อ",
      sub: fromOthers
        ? "เลือกเหตุผลที่คุณเชื่อเอง ไม่ใช่แค่ที่เขาบอกมา ทุกข้อที่ให้เลือก ไทนี่เช็กให้ได้ จะพิมพ์เองก็ได้"
        : "ทุกข้อที่ให้เลือก ไทนี่เช็กให้ได้ จะพิมพ์เหตุผลของตัวเองก็ได้",
    };
  }

  /**
   * Sort the pasted post. Without `ask` the server sorts it by rule and no model is used.
   * With `ask` (the team's code or the user's own key) a model sorts it again in finer pieces.
   */
  function sortPost(ask?: AiAsk, given?: string): Promise<void> {
    const text = (given ?? postText).trim().slice(0, 2000);
    if (!stock || text.length < 20) return Promise.resolve();
    setPostBusy(true);
    setPostProblem("");
    return timed(
      ask ? "POST /api/tiny/post ขอให้ AI แยกโพสต์" : "POST /api/tiny/post แยกโพสต์ด้วยกฎคำ",
      () => tinyApi.sortPost(stock.ticker, text, ask),
      (data) => `แยกได้ ${data.claims.length} ส่วน ตรวจกับข้อมูลได้ ${data.counts.fact} ส่วน`,
    )
      .then((data) => {
        if (ask && data.by !== "ai") {
          if (data.ai.state === "locked") throw new Error("ต้องใช้คีย์ AI ของคุณเอง ใส่ได้ที่หน้าตั้งค่า");
          if (!data.ai.connected) throw new Error("เซิร์ฟเวอร์นี้ยังไม่ได้ต่อ AI");
          throw new Error(data.ai.note ?? "AI แยกโพสต์ไม่สำเร็จ ผลที่เห็นแยกด้วยกฎคำ");
        }
        // From a link, the link itself was already said in the chat; from pasted text, the text is.
        const first = postSplit === null && given === undefined;
        setPostSplit(data);
        const shown = text.replace(/\s+/g, " ");
        push(
          ...(first ? [{ from: "me", kind: "text", text: shown.length > 300 ? `${shown.slice(0, 300)}…` : shown } as Without<Msg, "id" | "at">] : []),
          { from: "tiny", kind: "post", split: data },
        );
      })
      .catch((error: unknown) => {
        if (ask) throw error;                     // the AI button shows its own problem
        setPostProblem("แยกโพสต์ไม่สำเร็จ ลองใหม่อีกครั้ง หรือข้ามขั้นนี้");
      })
      .finally(() => setPostBusy(false));
  }

  /**
   * Read a pasted link: the page's own headline, outlet, date and short description become the
   * text that is taken apart, and the link is kept with the record. On a team machine only.
   */
  function readLink() {
    const url = linkText.trim();
    if (!stock || !/^https:\/\/\S+$/.test(url)) {
      setPostProblem("ลิงก์ต้องขึ้นต้นด้วย https://");
      return;
    }
    setPostBusy(true);
    setPostProblem("");
    timed("POST /api/tiny/link อ่านหัวข้อและวันที่จากลิงก์", () => tinyApi.readLink(url), (page) => `${page.site} ${page.published ?? "ไม่มีวันที่"}`)
      .then((page) => {
        setPostLink(page);
        const text = [page.title, page.description].filter(Boolean).join("\n");
        setPostText(text);
        push(
          { from: "me", kind: "text", text: url.length > 90 ? `${url.slice(0, 90)}…` : url },
          {
            from: "tiny",
            kind: "text",
            text: `อ่านจากลิงก์ได้: ${page.title}`,
            sub: `${page.site}${page.published ? ` ลงวันที่ ${thaiDate(page.published)}` : " หน้านี้ไม่ได้บอกวันที่"} ไทนี่อ่านแค่หัวข้อกับคำโปรยที่หน้าเว็บประกาศไว้`,
          },
        );
        setPostBusy(false);
        return sortPost(undefined, text);
      })
      .catch((error: unknown) => {
        setPostBusy(false);
        setPostProblem(error instanceof Error && error.message ? error.message : "อ่านลิงก์นี้ไม่ได้ ลองคัดลอกข้อความมาวางแทน");
      });
  }

  /** Leave the post step. The reasons the post touches are marked, and the user still chooses. */
  function afterPost() {
    const touched = postSplit ? touchedOptions(postSplit) : [];
    setSuggested(touched);
    const ask = askReasons(true);
    push(
      ...(postSplit ? [] : [{ from: "me", kind: "text", text: "ข้าม" } as Without<Msg, "id" | "at">]),
      touched.length && ask.kind === "text" && !(prior && prior.reasons.length)
        ? { ...ask, sub: "ข้อที่มีขอบสีคือเรื่องที่โพสต์พูดถึง เลือกเฉพาะข้อที่คุณเชื่อเอง ไม่ใช่แค่ที่โพสต์บอก จะพิมพ์เองก็ได้" }
        : ask,
    );
    setStep("reasons");
  }

  /** The answer to "do the earlier reasons still hold?". Either way the user can still change the list. */
  function answerCarry(still: boolean) {
    if (!prior) return;
    setCarryAsk(false);
    if (still) setPicked(prior.reasons);
    push(
      { from: "me", kind: "text", text: still ? "ยังอยู่" : "มีเหตุผลใหม่" },
      still
        ? { from: "tiny", kind: "text", text: "เลือกเหตุผลเดิมไว้ให้แล้ว", sub: "ข้อไหนไม่จริงแล้วกดออก หรือเพิ่มข้อใหม่ได้" }
        : { from: "tiny", kind: "text", text: stage === "watching" ? "รอบนี้สนใจเพราะอะไร เลือกได้หลายข้อ" : "รอบนี้ซื้อเพราะอะไร เลือกได้หลายข้อ", sub: "ทุกข้อที่ให้เลือก ไทนี่เช็กให้ได้ จะพิมพ์เหตุผลของตัวเองก็ได้" },
    );
  }

  function toggle(option: ReasonOption) {
    setPicked((current) =>
      current.some((r) => r.id === option.id)
        ? current.filter((r) => r.id !== option.id)
        : [...current, { id: option.id, text: option.text, typed: false }],
    );
  }

  /** Keep what the user typed as a reason in their own words. Returns the cleaned text, or "" when empty. */
  function addTyped(): string {
    const text = typed.trim().replace(/\s+/g, " ").slice(0, 200);
    if (!text) return "";
    setPicked((current) => (current.some((r) => r.text === text) ? current : [...current, { id: `typed:${text}`, text, typed: true }]));
    setTyped("");
    return text;
  }

  /**
   * Ask the model which checkable options are close to the typed reason. The typed words are
   * kept either way, and the user is the one who picks: nothing is selected for them.
   */
  function askMatch(ask: AiAsk): Promise<void> {
    const text = typed.trim().replace(/\s+/g, " ").slice(0, 200);
    if (!stock || !text) return Promise.resolve();
    return timed(
      "POST /api/tiny/match ขอให้ AI จับคู่เหตุผลที่พิมพ์",
      () => tinyApi.match(stock.ticker, text, ask),
      (data) => `ได้ข้อที่ใกล้เคียง ${data.options.length} ข้อ`,
    ).then((data) => {
      if (data.locked) throw new Error("ต้องใช้คีย์ AI ของคุณเอง ใส่ได้ที่หน้าตั้งค่า");
      if (data.used_up) throw new Error("วันนี้ใช้ AI ครบจำนวนที่ตั้งไว้แล้ว");
      if (data.error) throw new Error(data.error);
      if (!data.connected) throw new Error("เซิร์ฟเวอร์นี้ยังไม่ได้ต่อ AI");
      addTyped();
      setMatchOpen(false);
      setSuggested(data.options.map((option) => option.id));
      push(
        { from: "me", kind: "text", text },
        data.options.length
          ? {
              from: "tiny",
              kind: "text",
              text: `ที่คุณพิมพ์ใกล้กับข้อ ${data.options.map((option) => `"${option.text}"`).join(" และ ")} กดเลือกได้ถ้าตรงกับที่คุณคิด`,
              sub: "AI ช่วยจับคู่ให้เท่านั้น คุณเป็นคนเลือก ข้อความที่พิมพ์ไทนี่เก็บไว้ด้วย",
            }
          : { from: "tiny", kind: "text", text: "AI ไม่พบข้อที่ตรวจได้ที่ตรงกับที่คุณพิมพ์ ไทนี่เก็บไว้ตามที่พิมพ์", sub: "ข้อที่พิมพ์เอง ไทนี่ยังเช็กให้ไม่ได้" },
      );
    });
  }

  const kindOf = (reason: NotedReason) => options?.find((option) => option.id === reason.id)?.kind;
  /** The figure behind the reasons the user picked, named: "ปันผลต่อหุ้นเปลี่ยน", not "the reason's number". */
  function figureLabel(): string {
    const names = picked.map((reason) => FIGURE_NAME[reason.id]).filter(Boolean);
    return names.length ? `${[...new Set(names)].join(" หรือ ")}เปลี่ยน` : "ตัวเลขของเหตุผลเปลี่ยน";
  }

  function confirmReasons() {
    if (!picked.length) return;
    // Saying back what will be watched makes each reason something that can turn out wrong.
    const watch = picked
      .map((reason) => {
        const option = options?.find((o) => o.id === reason.id);
        return option ? `${reason.text}: ${forStage(option.how_checked, stage)}` : `${reason.text}: ไทนี่เก็บไว้ตามที่พิมพ์ ยังเช็กให้ไม่ได้`;
      })
      .join(" / ");
    // What can prove a reason wrong depends on its kind: a figure for a number-based reason, news for a business one.
    const ready: ExtraSignal[] = [];
    if (picked.some((reason) => kindOf(reason) === "metric")) ready.push("evidence");
    if (picked.some((reason) => kindOf(reason) === "news")) ready.push("news");
    setExtras(ready);
    push(
      { from: "me", kind: "text", text: picked.map((r) => r.text).join(" กับ ") },
      { from: "tiny", kind: "text", text: "จดแล้ว ไทนี่จะเอาแต่ละข้อมาเทียบกับข้อมูลแบบนี้", sub: watch },
      {
        from: "tiny",
        kind: "text",
        text: "ถ้าเกิดอะไรขึ้น คุณจะกลับมาดูว่าเหตุผลนี้ยังจริงอยู่ไหม",
        sub: "ไทนี่จะทักคุณเมื่อเรื่องนั้นเกิด ราคาลงเป็นแค่เรื่องหนึ่ง เหตุผลอาจเปลี่ยนโดยที่ราคายังไม่ลงก็ได้",
      },
    );
    setStep("rule");
  }

  /** Keep what would make the reasons wrong and when to come back, then ask for the user's own plan. */
  function confirmRule(threshold: number, extras: ExtraSignal[], own: string, risePct = DEFAULT_RISE_PCT, months = DEFAULT_MONTHS) {
    if (!stock) return;
    const typedSignal = own.trim().replace(/\s+/g, " ").slice(0, 200);
    const alerts: NoteAlerts = {
      evidence: extras.includes("evidence"),
      news: extras.includes("news"),
      rise_pct: extras.includes("rise") ? risePct : null,
      every_months: extras.includes("time") ? months : null,
      typed: typedSignal || null,
    };
    const said: Record<ExtraSignal, string> = {
      evidence: figureLabel(),
      news: "มีข่าวที่เกี่ยวกับเหตุผล",
      rise: `ราคาขึ้นเกิน ${risePct}%`,
      time: `ครบทุก ${months} เดือน`,
    };
    // First what would make the reasons wrong, then the moments to come back at.
    const wrongIf = [extras.includes("evidence") ? said.evidence : "", extras.includes("news") ? said.news : "", typedSignal].filter(Boolean);
    const comeBack = [`ราคาลงเกิน ${threshold}%`, extras.includes("rise") ? said.rise : "", extras.includes("time") ? said.time : ""].filter(Boolean);
    const all = [...wrongIf, ...comeBack];
    setPending({ threshold, alerts, chosen: all });
    push(
      { from: "me", kind: "text", text: all.join(" / ") },
      {
        from: "tiny",
        kind: "text",
        text: "ถ้าวันหนึ่งเหตุผลนี้ไม่จริงแล้ว คุณตั้งใจจะทำอะไร",
        sub: "เป็นแผนของคุณเอง ไทนี่จะทวนให้ในวันที่เช็ก ไม่ได้แนะนำว่าควรทำอะไร",
      },
    );
    setStep("plan");
  }

  /** Save the record with the user's own plan (or none). Everything stays in this browser. */
  function savePlan(plan: NotePlan | null) {
    if (!stock || !pending) return;
    const seconds = Math.max(1, Math.round((Date.now() - startedAt.current) / 1000));
    const held = portfolio?.items.find((item) => item.ticker === stock.ticker);
    const saved: Note = {
      id: `${stock.ticker}-${Date.now()}`,
      ticker: stock.ticker,
      name: stock.name,
      bought_on: bought,
      stage,
      ...(ideaFrom ? { idea_from: ideaFrom } : {}),
      ...(ideaFrom === "other" && ideaTyped ? { idea_text: ideaTyped } : {}),
      ...(ideaFrom === "social" && postLink ? { idea_link: { url: postLink.url, title: postLink.title, site: postLink.site, published: postLink.published } } : {}),
      ...(held ? { amount: held.amount } : {}),
      ...(plan ? { plan } : {}),
      reasons: picked,
      threshold: pending.threshold,
      alerts: pending.alerts,
      created_at: new Date().toISOString(),
      seconds,
    };
    const typedSignal = pending.alerts.typed;
    setNote(saved);
    setAsOf(stock.window.end > bought ? stock.window.end : "");
    onSaved(saved);
    push(
      { from: "me", kind: "text", text: planText(plan ?? undefined) || "ยังไม่ตั้งแผน" },
      {
        from: "tiny",
        kind: "text",
        text: `จดให้แล้ว ไทนี่จะกลับมาหาคุณเมื่ออย่างใดอย่างหนึ่งใน ${pending.chosen.length} ข้อนี้เกิดขึ้นกับ ${stock.ticker}`,
        sub: `${typedSignal ? "ข้อที่คุณพิมพ์เอง ไทนี่เก็บไว้ให้เห็นทุกครั้งที่เช็ก แต่ยังเฝ้าดูให้ไม่ได้ " : ""}ใช้เวลาจด ${seconds} วินาที`,
        link: { href: "#/notes", label: "เปิดภาพรวมของหุ้นที่จดไว้ในเว็บ" },
      },
      {
        from: "tiny",
        kind: "text",
        text: "ของจริงไทนี่จะทักมาเองในวันนั้น ในต้นแบบนี้ให้คุณข้ามวันเอง ลองข้ามไปวันที่สัญญาณเกิดดู",
      },
    );
    setStep("saved");
  }

  function runCheck() {
    if (note) void runCheckFor(note, asOf);
  }

  /**
   * Check one record as of one day. `ask` is passed only when the person asked for the AI
   * reading on a card; a refusal is handed back to that card, not to the chat.
   */
  function runCheckFor(note: Note, asOf: string, ask?: AiAsk): Promise<void> {
    if (!asOf) return Promise.resolve();
    if (asOf <= note.bought_on) {
      push({ from: "tiny", kind: "text", text: `วันที่เช็กต้องอยู่หลัง${stageWords(note.stage).day} ลองเลือกวันใหม่` });
      return Promise.resolve();
    }
    const asking = ask !== undefined;
    push({ from: "me", kind: "text", text: asking ? "ให้ AI อ่านข่าวของการเช็กนี้" : `ข้ามไป ${thaiDate(asOf)}` });
    setStep("checking");
    return timed(
      asking ? "POST /api/tiny/check พร้อมขอให้ AI อ่าน" : "POST /api/tiny/check",
      () => tinyApi.check(note, asOf, outlets, ask),
      (result) => `ทำครบ ${result.trace.length} ขั้น`,
    )
      .then((result) => {
        const fired = (result.triggers ?? []).filter((trigger) => trigger.state === "fired").length;
        const { hit, threshold_pct: threshold } = result.rule;
        const happened = result.triggers?.length ? fired > 0 : hit;
        onBehind({ result });
        setLast({
          ticker: result.ticker,
          period: result.period,
          data_mode: result.data_mode,
          trace: result.trace,
          ai_used: result.ai?.state === "called" || result.ai?.state === "stored",
        });
        push(
          {
            from: "tiny",
            kind: "text",
            text: asking
              ? "AI อ่านข่าวแล้ว ผลเช็กพร้อมความเห็นของ AI อยู่ข้างล่าง"
              : happened
                ? result.triggers?.length
                  ? `สัญญาณที่คุณตั้งไว้กับ ${result.ticker} เกิดขึ้นแล้ว ${fired} ข้อ ไทนี่เลยเอาเหตุผลที่จดไว้มาเช็กให้`
                  : `${result.ticker} ถึงระดับ ${threshold}% ที่ตั้งไว้ ไทนี่เลยเอาเหตุผลที่จดไว้มาเช็กให้`
                : `ยังไม่มีสัญญาณข้อไหนของ ${result.ticker} เกิดขึ้น ของจริงไทนี่จะยังไม่ทัก แต่ต้นแบบเปิดผลเช็กให้ดูได้`,
          },
          { from: "tiny", kind: "card", note, result },
        );
        setStep("checked");
      })
      .catch((error: unknown) => {
        if (asking) {
          setStep("checked");
          throw error;                              // the card that asked shows why
        }
        push({ from: "tiny", kind: "text", text: checkProblem(error) });
        setStep("saved");
      });
  }

  /** Open one check on the full page, the way a LINE message opens the web. The page shows exactly this result. */
  function openFull(cardNote: Note, result: CheckResult) {
    try {
      localStorage.setItem(FULL_CHECK_KEY, JSON.stringify({ note: cardNote, result }));
    } catch {
      /* storage unavailable: the full page will say there is nothing to show */
    }
    window.location.hash = "#/check";
  }

  function askHandoff(cardNote: Note, result: CheckResult) {
    push({ from: "tiny", kind: "consent", note: cardNote, result });
  }

  function answerConsent(id: number, answer: "yes" | "no") {
    setMsgs((current) => current.map((m) => (m.id === id && m.kind === "consent" ? { ...m, answered: answer } : m)));
    const consent = msgs.find((m) => m.id === id);
    if (!consent || consent.kind !== "consent") return;
    if (answer === "yes") {
      push({ from: "me", kind: "text", text: "ยอมให้ส่ง" }, { from: "tiny", kind: "handoff", note: consent.note, result: consent.result });
    } else {
      push({ from: "me", kind: "text", text: "ยังไม่ส่ง" }, { from: "tiny", kind: "text", text: "ไม่ส่งให้ใคร สิ่งที่จดไว้ยังอยู่ในเครื่องคุณเท่านั้น" });
    }
  }

  function restart() {
    setStock(null);
    setNote(null);
    setPending(null);
    setIdeaFrom(null);
    setIdeaTyped("");
    setPostText("");
    setPostSplit(null);
    setPostProblem("");
    setLinkText("");
    setPostLink(null);
    setRuleOpen(false);
    setDayOpen(false);
    setDraft(null);
    setStage("holding");
    setPicked([]);
    setPrior(null);
    setCarryAsk(false);
    setTyped("");
    setSuggested([]);
    setMatchOpen(false);
    setDropText("");
    setRiseText(String(DEFAULT_RISE_PCT));
    setMonthsText(String(DEFAULT_MONTHS));
    setExtras([]);
    setOwnSignal("");
    setOwnPlan("");
    push({ from: "tiny", kind: "text", text: "ซื้อหรือกำลังดูหุ้นตัวไหนอีก" });
    setStep("stock");
  }

  // Played example: one answer per beat, slow enough to read. Each beat runs with the
  // current state, so it takes exactly the same path as a person clicking.
  useEffect(() => {
    if (!auto) return;
    const beat = window.setTimeout(() => {
      if (step === "stock") chooseStock(demo.stocks[0]);
      else if (step === "bought") confirmBought();
      else if (step === "idea") chooseIdea("self");
      else if (step === "reasons") {
        if (carryAsk) {
          answerCarry(true);
          return;
        }
        if (options === null) return;
        if (!options.length) onAutoDone();
        else if (!picked.length) setPicked(options.slice(0, 2).map((o) => ({ id: o.id, text: o.text, typed: false })));
        else confirmReasons();
      } else if (step === "rule") confirmRule(15, extras, "");
      else if (step === "plan") savePlan({ choice: "review" });
      else if (step === "saved") runCheck();
      else if (step === "checked") onAutoDone();
    }, AUTO_BEAT_MS);
    return () => window.clearTimeout(beat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, step, options, picked.length, asOf, carryAsk]);

  const lastCardId = [...msgs].reverse().find((msg) => msg.kind === "card")?.id;

  let controls: ReactNode = null;
  if (step === "stock") {
    const inPort = (ticker: string) => !!portfolio?.items.some((item) => item.ticker === ticker);
    // Stocks from the portfolio the user sent come first: those are the ones they hold.
    const ordered = [...demo.stocks].sort((a, b) => Number(inPort(b.ticker)) - Number(inPort(a.ticker)));
    controls = (
      <div className="tn-stack">
        <div className="tn-chips" role="group" aria-label="เลือกหุ้น">
          {ordered.map((item) => (
            <button key={item.ticker} type="button" className="tn-chip" data-held={inPort(item.ticker) || undefined} onClick={() => chooseStock(item)}>
              {item.ticker}
            </button>
          ))}
          {portfolio ? null : (
            <button type="button" className="tn-btn tn-btn-ghost" onClick={sendShot}>
              <ImageUp aria-hidden size={16} />
              ส่งรูปหน้าพอร์ต
            </button>
          )}
        </div>
        {others.length ? (
          <form
            className="tn-row"
            onSubmit={(event) => {
              event.preventDefault();
              chooseOther();
            }}
          >
            <label className="tn-field tn-field-grow">
              <span>หุ้นตัวอื่น พิมพ์ชื่อย่อ</span>
              <input
                type="text"
                list="tn-stock-list"
                value={otherText}
                maxLength={20}
                autoComplete="off"
                placeholder={`เช่น ${others.find((s) => !demo.stocks.some((d) => d.ticker === s.ticker))?.ticker ?? "KBANK"}`}
                onChange={(e) => setOtherText(e.target.value)}
              />
            </label>
            {/* Outside the label, so the field's name stays "หุ้นตัวอื่น พิมพ์ชื่อย่อ" and not every company name. */}
            <datalist id="tn-stock-list">
              {others.map((s) => (
                <option key={s.ticker} value={s.ticker}>
                  {s.name}
                </option>
              ))}
            </datalist>
            <button type="submit" className="tn-btn tn-btn-ghost" disabled={!otherText.trim()}>
              เลือก
              <ArrowRight aria-hidden size={16} />
            </button>
          </form>
        ) : null}
        {otherProblem ? (
          <p className="tn-fine" role="alert">
            {otherProblem}
          </p>
        ) : null}
        <p className="tn-hint">
          <Phrases
            text={
              portfolio
                ? `มีพอร์ตที่ส่งรูปไว้ ${portfolio.items.length} ตัว ตัวที่อยู่ในพอร์ตมีขอบทึบ เลือกตัวที่จะจดเหตุผล`
                : "เลือกหุ้นทีละตัว หรือส่งรูปหน้าพอร์ตจากแอปโบรกเกอร์ ไทนี่จะอ่านให้ว่าถืออะไรอยู่"
            }
          />
          {/* The portfolio itself is on the dashboard; from the chat it is one press away. */}
          {portfolio ? (
            <>
              {" "}
              <a href="#/notes">ดูพอร์ตที่ส่งไว้</a>
            </>
          ) : null}
        </p>
      </div>
    );
  } else if (step === "port" && draft) {
    controls = (
      <div className="tn-chips" role="group" aria-label="พอร์ตที่อ่านได้ถูกไหม">
        <button type="button" className="tn-chip" onClick={() => confirmPort(true)}>
          ใช่ ตามนี้
        </button>
        <button type="button" className="tn-chip" onClick={() => confirmPort(false)}>
          ไม่ใช่
        </button>
      </div>
    );
  } else if (step === "bought" && stock) {
    controls = (
      <div className="tn-stack">
        <div className="tn-chips" role="group" aria-label="ซื้อแล้วหรือยังดูอยู่">
          <button type="button" className="tn-chip" aria-pressed={stage === "holding"} onClick={() => setStage("holding")}>
            ซื้อแล้ว
          </button>
          <button type="button" className="tn-chip" aria-pressed={stage === "watching"} onClick={() => setStage("watching")}>
            ยังไม่ซื้อ กำลังดูอยู่
          </button>
        </div>
        <div className="tn-row">
          <label className="tn-field">
            <span>{words.day}</span>
            <input type="date" value={bought} min={firstDay} max={lastDay} onChange={(e) => setBought(e.target.value)} />
          </label>
          {bought ? <span className="tn-date-th">{thaiDate(bought)}</span> : null}
          <button type="button" className="tn-btn tn-btn-primary" disabled={!bought} onClick={confirmBought}>
            ใช้วันนี้
            <ArrowRight aria-hidden size={16} />
          </button>
          <p className="tn-hint">
            <Phrases
              text={
                stock.window.change_pct === null
                  ? `ใส่ ${thaiDate(stock.window.start)} ไว้ให้ก่อน คือหกเดือนก่อนวันล่าสุดที่มีราคา เปลี่ยนเป็นวันที่คุณซื้อจริงได้`
                  : `ใส่ ${thaiDate(stock.window.start)} ไว้ให้ก่อน เพราะเป็นจุดเริ่มของช่วงที่ ${stock.ticker} ลงแรงที่สุดในข้อมูล จะเปลี่ยนเป็นวันอื่นก็ได้`
              }
            />
          </p>
        </div>
      </div>
    );
  } else if (step === "post") {
    controls = postSplit ? (
      <div className="tn-stack">
        {postSplit.by === "rule" ? (
          <AiAccess
            needsCode={session.code_required}
            serverReady={session.ai_connected}
            onAsk={(ask) => sortPost(ask)}
            label="ให้ AI แยกให้ละเอียดขึ้น"
            busyLabel="AI กำลังอ่านโพสต์"
          />
        ) : null}
        <div className="tn-row">
          <button type="button" className="tn-btn tn-btn-primary" onClick={afterPost}>
            ไปเลือกเหตุผลของคุณ
            <ArrowRight aria-hidden size={16} />
          </button>
        </div>
      </div>
    ) : (
      <div className="tn-stack">
        <div className="tn-row">
          <label className="tn-field tn-field-grow">
            <span>ลิงก์ของข่าวหรือโพสต์</span>
            <input type="url" value={linkText} maxLength={500} placeholder="https://" onChange={(event) => setLinkText(event.target.value)} />
          </label>
          <button type="button" className="tn-btn tn-btn-ghost" disabled={postBusy || !linkText.trim()} onClick={readLink}>
            อ่านจากลิงก์
          </button>
        </div>
        <label className="tn-field">
          <span>หรือวางข้อความของโพสต์</span>
          <textarea
            className="tn-textarea"
            value={postText}
            rows={3}
            maxLength={2000}
            placeholder="วางข้อความจากโพสต์หรือคำบรรยายคลิป"
            onChange={(event) => setPostText(event.target.value)}
          />
        </label>
        <div className="tn-row">
          <button type="button" className="tn-btn tn-btn-primary" disabled={postBusy || postText.trim().length < 20} onClick={() => void sortPost()}>
            {postBusy ? "กำลังแยก" : "แยกโพสต์นี้"}
          </button>
          <button type="button" className="tn-btn tn-btn-ghost" onClick={() => stock && setPostText(samplePost(stock.ticker))}>
            ใช้โพสต์ตัวอย่าง
          </button>
          <button type="button" className="tn-btn tn-btn-ghost" onClick={afterPost}>
            ข้าม
          </button>
        </div>
        {postProblem ? (
          <p className="tn-fine" role="alert">
            {postProblem}
          </p>
        ) : null}
        <p className="tn-hint">
          <Phrases text="ลิงก์ใช้ได้กับเว็บข่าวและบล็อก โพสต์ที่ต้องล็อกอินก่อนอ่านไม่ได้ ให้คัดลอกข้อความมาวางแทน ขั้นนี้แยกด้วยกฎคำ ยังไม่ใช้ AI ข้อความไม่ถูกเก็บ โพสต์ตัวอย่างเป็นข้อความที่ทีมแต่งขึ้น" />
        </p>
      </div>
    );
  } else if (step === "idea") {
    controls = (
      <div className="tn-stack">
        <div className="tn-chips" role="group" aria-label="ได้ไอเดียมาจากไหน">
          {IDEA_SOURCES.map((item) => (
            <button key={item.key} type="button" className="tn-chip" onClick={() => chooseIdea(item.key)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="tn-row">
          <label className="tn-field tn-field-grow">
            <span>หรือพิมพ์เอง</span>
            <input
              type="text"
              value={ideaTyped}
              maxLength={120}
              placeholder="เช่น อ่านจากหนังสือ หรือฟังจากงานสัมมนา"
              onChange={(e) => setIdeaTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") chooseIdea("other", ideaTyped);
              }}
            />
          </label>
          <button type="button" className="tn-btn tn-btn-primary" disabled={!ideaTyped.trim()} onClick={() => chooseIdea("other", ideaTyped)}>
            ใช้คำตอบนี้
            <ArrowRight aria-hidden size={16} />
          </button>
        </div>
      </div>
    );
  } else if (step === "reasons" && carryAsk) {
    controls = (
      <div className="tn-chips" role="group" aria-label="เหตุผลเดิมยังอยู่ไหม">
        <button type="button" className="tn-btn tn-btn-primary" onClick={() => answerCarry(true)}>
          ยังอยู่ ใช้เหตุผลเดิม
        </button>
        <button type="button" className="tn-btn tn-btn-ghost" onClick={() => answerCarry(false)}>
          มีเหตุผลใหม่
        </button>
      </div>
    );
  } else if (step === "reasons") {
    controls = (
      <div className="tn-stack">
        {options === null ? (
          <p className="tn-hint">กำลังหาเหตุผลที่เช็กได้ของหุ้นตัวนี้</p>
        ) : (
          <div className="tn-chips" role="group" aria-label={stage === "watching" ? "เหตุผลที่สนใจ" : "เหตุผลที่ซื้อ"}>
            {options.map((option) => (
              <button
                key={option.id}
                type="button"
                className="tn-chip"
                aria-pressed={picked.some((r) => r.id === option.id)}
                data-suggested={suggested.includes(option.id) || undefined}
                title={forStage(option.how_checked, stage)}
                onClick={() => toggle(option)}
              >
                {option.text}
              </button>
            ))}
            {picked
              .filter((r) => r.typed)
              .map((r) => (
                <button key={r.id} type="button" className="tn-chip" aria-pressed="true" onClick={() => setPicked((c) => c.filter((x) => x.id !== r.id))}>
                  {r.text}
                </button>
              ))}
          </div>
        )}
        <div className="tn-row">
          <label className="tn-field tn-field-grow">
            <span>เหตุผลของคุณเอง พิมพ์หรือวางได้</span>
            <input
              type="text"
              value={typed}
              maxLength={200}
              placeholder="เช่น เพื่อนที่ทำงานสนามบินบอกว่าคนเยอะขึ้น"
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") addTyped();
              }}
            />
          </label>
          <button type="button" className="tn-btn tn-btn-ghost" disabled={!typed.trim()} onClick={addTyped}>
            <Plus aria-hidden size={16} />
            เพิ่ม
          </button>
          <button type="button" className="tn-btn tn-btn-ghost" disabled={!typed.trim()} aria-expanded={matchOpen} onClick={() => setMatchOpen((open) => !open)}>
            <Sparkles aria-hidden size={16} />
            ให้ AI จับคู่
          </button>
          <button type="button" className="tn-btn tn-btn-primary" disabled={!picked.length} onClick={confirmReasons}>
            จดเหตุผลนี้
            <ArrowRight aria-hidden size={16} />
          </button>
        </div>
        {matchOpen && typed.trim() ? (
          <AiAccess
            needsCode={session.code_required}
            serverReady={session.ai_connected}
            onAsk={askMatch}
            label="ให้ AI หาข้อที่ตรวจได้ที่ใกล้กับที่พิมพ์"
            busyLabel="AI กำลังจับคู่"
          />
        ) : (
          <p className="tn-hint">เหตุผลที่พิมพ์เอง ไทนี่เก็บไว้ตามที่พิมพ์ แต่ยังเช็กให้ไม่ได้ ให้ AI จับคู่กับข้อที่เช็กได้ก็ได้ แล้วคุณเป็นคนเลือก</p>
        )}
      </div>
    );
  } else if (step === "rule") {
    const drop = typedLevel(dropText, LEVEL_LIMITS.drop);
    const rise = typedLevel(riseText, LEVEL_LIMITS.rise);
    const months = typedLevel(monthsText, LEVEL_LIMITS.months, true);
    const wantsRise = extras.includes("rise");
    const wantsTime = extras.includes("time");
    const hasMetric = picked.some((reason) => kindOf(reason) === "metric");
    const hasNews = picked.some((reason) => kindOf(reason) === "news");
    // Says which field stops the save, in the order the fields appear.
    const problem =
      drop === null
        ? dropText.trim()
          ? `ระดับราคาลงต้องเป็นตัวเลข ${LEVEL_LIMITS.drop.min} ถึง ${LEVEL_LIMITS.drop.max}`
          : "พิมพ์ระดับราคาลง หรือกดเลือกจากปุ่มข้าง ๆ"
        : wantsRise && rise === null
          ? `ระดับราคาขึ้นต้องเป็นตัวเลข ${LEVEL_LIMITS.rise.min} ถึง ${LEVEL_LIMITS.rise.max}`
          : wantsTime && months === null
            ? `จำนวนเดือนต้องเป็นเลขเต็ม ${LEVEL_LIMITS.months.min} ถึง ${LEVEL_LIMITS.months.max}`
            : "";
    const flip = (key: ExtraSignal) => setExtras((now) => (now.includes(key) ? now.filter((k) => k !== key) : [...now, key]));
    const plain = EXTRA_SIGNALS.filter((signal) => (signal.key === "evidence" && hasMetric) || (signal.key === "news" && hasNews));
    const levelled = EXTRA_SIGNALS.filter((signal) => signal.key === "rise" || signal.key === "time");
    const labelOf = (signal: (typeof EXTRA_SIGNALS)[number]) => (signal.key === "evidence" ? figureLabel() : signal.label);
    const recommended = [`ราคาลงเกิน ${THRESHOLDS[1]}% นับจาก${words.day}`, ...plain.filter((signal) => extras.includes(signal.key)).map(labelOf)];
    controls = !ruleOpen ? (
      <div className="tn-stack">
        <p className="tn-rule-plain">
          <Phrases text="ไทนี่จะทักคุณเมื่อ" /> <b>{recommended.join(" หรือ ")}</b>
        </p>
        <div className="tn-row">
          <button type="button" className="tn-btn tn-btn-primary" onClick={() => confirmRule(THRESHOLDS[1], extras, "")}>
            ใช้ค่าที่แนะนำ
            <ArrowRight aria-hidden size={16} />
          </button>
          <button type="button" className="tn-btn tn-btn-ghost" onClick={() => setRuleOpen(true)}>
            ตั้งเอง
          </button>
        </div>
      </div>
    ) : (
      <div className="tn-stack">
        {plain.length ? (
          <div className="tn-chips tn-chips-mid" role="group" aria-label="สิ่งที่จะทำให้เหตุผลไม่จริง">
            <span className="tn-ask">ทักเมื่อ</span>
            {plain.map((signal) => (
              <button key={signal.key} type="button" className="tn-chip" aria-pressed={extras.includes(signal.key)} title={signal.hint} onClick={() => flip(signal.key)}>
                {labelOf(signal)}
              </button>
            ))}
          </div>
        ) : null}
        <div className="tn-row tn-row-mid">
          <label className="tn-say">
            ทักเมื่อราคาลงเกิน
            <input
              type="text"
              inputMode="decimal"
              value={dropText}
              maxLength={5}
              placeholder="พิมพ์เอง"
              aria-label={`ราคาลงเกินกี่เปอร์เซ็นต์ นับจาก${words.day}`}
              aria-invalid={dropText.trim() !== "" && drop === null}
              onChange={(e) => setDropText(e.target.value)}
            />
            %
          </label>
          <div className="tn-chips" role="group" aria-label="ระดับที่ตั้งกันบ่อย กดแล้วใส่ตัวเลขให้">
            {THRESHOLDS.map((value) => (
              <button
                key={value}
                type="button"
                className="tn-chip tn-chip-short"
                aria-label={`ราคาลงเกิน ${value}%`}
                aria-pressed={drop === value}
                onClick={() => setDropText(String(value))}
              >
                {value}%
              </button>
            ))}
          </div>
        </div>
        <div className="tn-chips tn-chips-mid" role="group" aria-label="จังหวะอื่นที่อยากให้ไทนี่กลับมา เลือกหรือไม่เลือกก็ได้">
          <span className="tn-ask">หรือทักเมื่อ</span>
          {levelled.map((signal) => {
            const on = extras.includes(signal.key);
            // The two signals with a level show it as a field once chosen, so the number can be typed.
            const level =
              signal.key === "rise"
                ? { text: riseText, set: setRiseText, bad: rise === null, before: "ราคาขึ้นเกิน", unit: "%", ask: "ราคาขึ้นเกินกี่เปอร์เซ็นต์", mode: "decimal" as const, max: 5 }
                : { text: monthsText, set: setMonthsText, bad: months === null, before: "ครบทุก", unit: "เดือน", ask: "ให้กลับมาทุกกี่เดือน", mode: "numeric" as const, max: 2 };
            return (
              <span key={signal.key} className="tn-chip-level" data-on={on || undefined}>
                <button type="button" className="tn-chip" aria-pressed={on} title={signal.hint} onClick={() => flip(signal.key)}>
                  {on ? level.before : `${level.before} ${level.text.trim() || "…"}${level.unit === "%" ? "%" : ` ${level.unit}`}`}
                </button>
                {on ? (
                  <label className="tn-say">
                    <input
                      type="text"
                      inputMode={level.mode}
                      value={level.text}
                      maxLength={level.max}
                      aria-label={level.ask}
                      aria-invalid={level.bad}
                      onChange={(e) => level.set(e.target.value)}
                    />
                    {level.unit}
                  </label>
                ) : null}
              </span>
            );
          })}
        </div>
        <div className="tn-row">
          <label className="tn-field tn-field-grow">
            <span>อย่างอื่นที่จะทำให้เหตุผลนี้ไม่จริง (ไม่ใส่ก็ได้)</span>
            <input
              type="text"
              value={ownSignal}
              maxLength={200}
              placeholder="เช่น ผู้บริหารเปลี่ยน หรือคู่แข่งรายใหญ่เข้าตลาด"
              onChange={(e) => setOwnSignal(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="tn-btn tn-btn-primary"
            disabled={problem !== ""}
            onClick={() => drop !== null && !problem && confirmRule(drop, extras, ownSignal, rise ?? DEFAULT_RISE_PCT, months ?? DEFAULT_MONTHS)}
          >
            ตั้งตามนี้
            <ArrowRight aria-hidden size={16} />
          </button>
        </div>
        <p className="tn-hint" role={problem ? "status" : undefined}>
          {problem || "ข้อที่พิมพ์เป็นข้อความ ไทนี่เก็บไว้ให้เห็นทุกครั้งที่เช็ก แต่ยังเฝ้าดูให้ไม่ได้"}
        </p>
      </div>
    );
  } else if (step === "plan") {
    const typedPlan = ownPlan.trim().replace(/\s+/g, " ").slice(0, 200);
    controls = (
      <div className="tn-stack">
        <div className="tn-chips" role="group" aria-label="แผนของคุณเอง">
          {PLAN_CHOICES.map((item) => (
            <button key={item.key} type="button" className="tn-chip" onClick={() => savePlan({ choice: item.key, text: typedPlan || null })}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="tn-row">
          <label className="tn-field tn-field-grow">
            <span>หรือพิมพ์แผนของคุณเอง</span>
            <input type="text" value={ownPlan} maxLength={200} placeholder="เช่น อ่านงบไตรมาสล่าสุดก่อนตัดสินใจ" onChange={(e) => setOwnPlan(e.target.value)} />
          </label>
          <button type="button" className="tn-btn tn-btn-primary" disabled={!typedPlan} onClick={() => savePlan({ choice: null, text: typedPlan })}>
            ใช้แผนที่พิมพ์
            <ArrowRight aria-hidden size={16} />
          </button>
          <button type="button" className="tn-btn tn-btn-ghost" onClick={() => savePlan(null)}>
            ยังไม่ตั้งแผน
          </button>
        </div>
        <p className="tn-hint">ตั้งไว้ตอนใจยังนิ่ง วันที่เช็ก ไทนี่จะทวนคำของคุณให้ ไม่ได้บอกว่าควรทำอะไร</p>
      </div>
    );
  } else if ((step === "saved" || step === "checked" || step === "checking") && note && stock) {
    const dayField = (
      <>
        <label className="tn-field">
          <span>{step === "checked" ? "ดูผลของวันที่ (โหมดเดโม)" : "ข้ามไปวันที่ (โหมดเดโม)"}</span>
          <input type="date" value={asOf} min={note.bought_on} max={lastDay} onChange={(e) => setAsOf(e.target.value)} />
        </label>
        {asOf ? <span className="tn-date-th">{thaiDate(asOf)}</span> : null}
        <button type="button" className={`tn-btn ${step === "checked" ? "tn-btn-ghost" : "tn-btn-primary"}`} disabled={!asOf || step === "checking"} onClick={runCheck}>
          {step === "checking" ? "กำลังเช็ก" : "ดูผลเช็ก"}
          <ArrowRight aria-hidden size={16} />
        </button>
      </>
    );
    controls =
      step === "checked" ? (
        // The card is on screen: what comes next leads, and trying another day is a side road.
        <div className="tn-stack">
          <div className="tn-row">
            <button type="button" className="tn-btn tn-btn-primary" onClick={restart}>
              <RotateCcw aria-hidden size={16} />
              จดหุ้นตัวใหม่
            </button>
            <button type="button" className="tn-btn tn-btn-ghost" aria-expanded={dayOpen} onClick={() => setDayOpen((open) => !open)}>
              ลองดูผลของวันอื่น
            </button>
          </div>
          {dayOpen ? <div className="tn-row">{dayField}</div> : null}
        </div>
      ) : (
        <div className="tn-row">
          {dayField}
          <p className="tn-hint">
            <Phrases
              text={
                stock.window.end > note.bought_on
                  ? `ใส่ ${thaiDate(stock.window.end)} ไว้ให้ก่อน เป็นวันที่ ${stock.ticker} ลงถึงจุดต่ำสุดของช่วงนั้น จะเลือกวันอื่นก็ได้`
                  : `เลือกวันไหนก็ได้หลัง${stageWords(note.stage).day}`
              }
            />
          </p>
        </div>
      );
  }

  return (
    <section className="tn-chat" aria-label="คุยกับน้องไทนี่">
      <header className="tn-chat-head">
        <span className="tn-avatar">
          <Mascot size={34} />
        </span>
        <div>
          <h2>น้องไทนี่</h2>
          <p>ระบบอัตโนมัติ ไม่ใช่คน</p>
        </div>
        <DataPill mode={demo.data_mode} />
      </header>

      <div className="tn-thread" role="log" aria-live="polite" ref={threadRef}>
        {msgs.map((msg, index) => {
          const ref = index === msgs.length - 1 ? lastRef : undefined;
          // Tiny's picture sits beside the first bubble of each run of its messages.
          const previous = msgs[index - 1];
          const opensRun = !previous || previous.from !== "tiny" || previous.kind === "card" || previous.kind === "handoff";
          const time = msg.at ? <time className="tn-time">{msg.at}</time> : null;
          if (msg.kind === "text") {
            return (
              <div key={msg.id} ref={ref} className={`tn-msg tn-msg-${msg.from}`}>
                {msg.from === "tiny" ? <TinyFace show={opensRun} /> : time}
                <div className="tn-bubble">
                  <Phrases text={msg.text} />
                  {msg.sub ? (
                    <span className="tn-sub">
                      <Phrases text={msg.sub} />
                    </span>
                  ) : null}
                  {msg.link ? (
                    <a className="tn-bubble-link" href={msg.link.href}>
                      {msg.link.label}
                    </a>
                  ) : null}
                </div>
                {msg.from === "tiny" ? time : null}
              </div>
            );
          }
          if (msg.kind === "shot") {
            return (
              <div key={msg.id} ref={ref} className="tn-msg tn-msg-me">
                {time}
                <PortfolioShot items={msg.items} />
              </div>
            );
          }
          if (msg.kind === "port") {
            const rows = portfolioRows({ items: msg.items, source: "sample", at: "" }, readNotes());
            return (
              <div key={msg.id} ref={ref} className="tn-msg tn-msg-tiny">
                <TinyFace show={false} />
                <div className="tn-bubble tn-bubble-port">
                  <PortfolioList rows={rows} />
                  <span className="tn-sub">
                    <Phrases text={moneyWithReasons(rows) ? `เงินที่อยู่ในหุ้นที่มีเหตุผลจดไว้แล้ว ${moneyWithReasons(rows)}% ของพอร์ต` : "ยังไม่มีตัวไหนที่จดเหตุผลไว้"} />
                  </span>
                </div>
                {time}
              </div>
            );
          }
          if (msg.kind === "post") {
            return (
              <div key={msg.id} ref={ref} className="tn-msg tn-msg-wide">
                <PostBreakdown split={msg.split} options={options ?? []} />
              </div>
            );
          }
          if (msg.kind === "card") {
            return (
              <div key={msg.id} ref={ref} className="tn-msg tn-msg-wide">
                <CheckCard
                  note={msg.note}
                  result={msg.result}
                  onHandoff={() => askHandoff(msg.note, msg.result)}
                  onAskAi={(ask) => runCheckFor(msg.note, msg.result.period.end, ask)}
                  onOpenFull={() => openFull(msg.note, msg.result)}
                  live={msg.id === lastCardId}
                  weight={weightOf(portfolio, msg.note.ticker)}
                />
              </div>
            );
          }
          if (msg.kind === "consent") {
            return (
              <div key={msg.id} ref={ref} className="tn-msg tn-msg-tiny">
                <TinyFace show={opensRun} />
                <div className="tn-bubble">
                  ไทนี่จะส่งสิ่งที่คุณจดไว้ (หุ้น เหตุผล ที่มาของไอเดีย และแผนของคุณ){portfolio ? " พอร์ตที่คุณส่งรูปมา" : ""} กับผลเช็กครั้งนี้
                  ให้ผู้แนะนำการลงทุนของ Trinity ยอมให้ส่งไหม
                  <span className="tn-sub">ต้นแบบนี้ยังไม่ส่งจริง</span>
                  {msg.answered ? null : (
                    <span className="tn-consent">
                      <button type="button" className="tn-btn tn-btn-primary" onClick={() => answerConsent(msg.id, "yes")}>
                        ยอมให้ส่ง
                      </button>
                      <button type="button" className="tn-btn tn-btn-ghost" onClick={() => answerConsent(msg.id, "no")}>
                        ยังไม่ส่ง
                      </button>
                    </span>
                  )}
                </div>
              </div>
            );
          }
          return (
            <div key={msg.id} ref={ref} className="tn-msg tn-msg-wide">
              <HandoffPreview note={msg.note} result={msg.result} portfolio={portfolioRows(portfolio, readNotes())} />
            </div>
          );
        })}
        {step === "checking" ? (
          <div className="tn-msg tn-msg-tiny">
            <TinyFace show />
            <div className="tn-bubble tn-bubble-wait">ไทนี่กำลังดูราคาและข่าวของช่วงนี้</div>
          </div>
        ) : null}
      </div>

      <div className="tn-controls">{controls}</div>
    </section>
  );
}
