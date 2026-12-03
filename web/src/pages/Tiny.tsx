import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Check, ExternalLink, ListChecks, Play, Plus, RotateCcw, UserRound } from "lucide-react";
import { Mascot } from "../Mascot";
import { useLoad, useStored } from "../hooks";
import {
  movedPct,
  signedPct,
  thaiDate,
  tinyApi,
  type AiItem,
  type CheckedReason,
  type CheckResult,
  type Demo,
  type DemoStock,
  type FeedPreview,
  type ImportResult,
  type Inventory,
  type NewsRow,
  type PullResult,
  type Note,
  type NotedReason,
  type ReasonOption,
  type TraceStep,
} from "../tinyApi";

const THRESHOLDS = [10, 15, 20];
const AUTO_BEAT_MS = 1300;
/** Which news sources this browser's checks use. null means every source. */
const OUTLETS_KEY = "tiny.outlets";
const SIMULATED_NOTE = "LINE บัญชี Trinity และผู้แนะนำการลงทุน เป็นของจำลองในต้นแบบนี้";

type Step = "stock" | "bought" | "reasons" | "rule" | "saved" | "checking" | "checked";

type Msg =
  | { id: number; from: "tiny" | "me"; kind: "text"; text: string; sub?: string }
  | { id: number; from: "tiny"; kind: "card"; note: Note; result: CheckResult }
  | { id: number; from: "tiny"; kind: "consent"; note: Note; result: CheckResult; answered?: "yes" | "no" }
  | { id: number; from: "tiny"; kind: "handoff"; note: Note; result: CheckResult };

/** Omit that keeps each member of a union separate. */
type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** One call to the backend, shown in the behind-the-scenes view. */
interface Call {
  id: number;
  label: string;
  ms: number;
  ok: boolean;
  summary: string;
}

/** What the chat has gathered so far and what the system did with it. */
interface Behind {
  ticker: string | null;
  bought: string | null;
  reasons: NotedReason[];
  threshold: number | null;
  step: Step;
  result: CheckResult | null;
}

const EMPTY_BEHIND: Behind = { ticker: null, bought: null, reasons: [], threshold: null, step: "stock", result: null };

interface LastCheck {
  ticker: string;
  period: { start: string; end: string };
  data_mode: "mock" | "real";
  trace: TraceStep[];
}

/* ------------------------------------------------------------------ pieces */

function DataPill({ mode }: { mode: "mock" | "real" }) {
  return mode === "mock" ? (
    <span className="tn-pill tn-pill-flag">ข้อมูลจำลองสำหรับเดโม</span>
  ) : (
    <span className="tn-pill tn-pill-quiet">ราคาจริง ใช้ในทีมเท่านั้น</span>
  );
}

function StatusPill({ reason }: { reason: CheckedReason }) {
  const tone = reason.status === "same" ? "ok" : reason.status === "changed" || reason.status === "review" ? "flag" : "quiet";
  return <span className={`tn-pill tn-pill-${tone}`}>{reason.status_label}</span>;
}

function NewsLinks({ items }: { items: { id: number; title: string; source: string; url: string; published: string }[] }) {
  if (!items.length) return null;
  return (
    <ul className="tn-news">
      {items.map((item) => (
        <li key={item.id}>
          <a href={item.url} target="_blank" rel="noreferrer">
            {item.title}
            <ExternalLink aria-hidden size={13} />
          </a>
          <span>
            {item.source} {thaiDate(item.published)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ReasonRow({ reason, read }: { reason: CheckedReason; read: AiItem[] }) {
  const isMetric = reason.kind === "metric";
  const ratio = (value: number) => `${value.toFixed(2)}${reason.ratio_unit === "%" ? "%" : ` ${reason.ratio_unit}`}`;
  return (
    <li className="tn-reason">
      <div className="tn-reason-head">
        <span className="tn-reason-text">{reason.text}</span>
        <StatusPill reason={reason} />
      </div>
      {isMetric && reason.at_buy != null ? (
        <p className="tn-fine">
          {reason.label} {reason.at_buy.toFixed(2)} บาท ณ วันที่ซื้อ
          {reason.latest != null ? ` และ ${reason.latest.toFixed(2)} บาท ล่าสุด` : " ส่วนล่าสุดไม่มีค่า"}
        </p>
      ) : null}
      {reason.kind === "news" && reason.news?.length ? <NewsLinks items={reason.news} /> : null}
      {isMetric ? (
        <details className="tn-details">
          <summary>ไทนี่เช็กข้อนี้ยังไง</summary>
          {reason.note ? <p>{reason.note}</p> : null}
          {reason.derived ? <p>{reason.derived}</p> : null}
          {reason.ratio_at_buy != null && reason.ratio_latest != null ? (
            <p>
              {reason.ratio_label} ขยับจาก {ratio(reason.ratio_at_buy)} เป็น {ratio(reason.ratio_latest)}
            </p>
          ) : null}
        </details>
      ) : reason.note ? (
        <p className="tn-fine">{reason.note}</p>
      ) : null}
      {read.length ? (
        <ul className="tn-ai">
          {read.map((item) => (
            <li key={item.article_id}>
              <span className={`tn-pill ${item.relation === "contradicts" ? "tn-pill-flag" : item.relation === "supports" ? "tn-pill-ok" : "tn-pill-quiet"}`}>
                AI อ่านแล้ว: {item.relation_label}
              </span>
              <span>{item.why}</span>
              <a href={item.url} target="_blank" rel="noreferrer">
                {item.title}
                <ExternalLink aria-hidden size={13} />
              </a>
              <span className="tn-fine">
                {item.source} {thaiDate(item.published)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function Parts({ result }: { result: CheckResult }) {
  const { parts, stock_pct, explain, how_calculated, group } = result.evidence.market;
  const widest = Math.max(...parts.map((p) => Math.abs(p.pct)), 1);
  return (
    <div className="tn-parts">
      <ul>
        {parts.map((part) => (
          <li key={part.key}>
            <span className="tn-part-label">{part.label}</span>
            <span className="tn-part-num">{signedPct(part.pct)}</span>
            <span className="tn-part-track">
              <i
                className={`tn-part-bar tn-part-${part.key}${part.pct > 0 ? " is-up" : ""}`}
                style={{ transform: `scaleX(${Math.max(Math.abs(part.pct) / widest, 0.02)})` }}
              />
            </span>
          </li>
        ))}
        <li className="tn-part-total">
          <span className="tn-part-label">รวมเท่ากับที่หุ้นขยับ</span>
          <span className="tn-part-num">{signedPct(stock_pct)}</span>
        </li>
      </ul>
      <p className="tn-fine">{explain}</p>
      <details className="tn-details">
        <summary>คิดยังไง</summary>
        <p>{how_calculated}</p>
        {group ? (
          <p>
            หุ้นกลุ่ม{group.name}ที่ใช้เทียบ: {group.peers.join(" ")} ({group.method})
          </p>
        ) : null}
      </details>
    </div>
  );
}

export function TraceList({ trace }: { trace: TraceStep[] }) {
  return (
    <ol className="tn-trace">
      {trace.map((step) => (
        <li key={step.step} className={step.by === "ai" ? "is-ai" : undefined}>
          <div className="tn-trace-head">
            <span className="tn-trace-n">{step.step}</span>
            <span className="tn-trace-name">{step.name}</span>
            <span className={`tn-pill ${step.by === "ai" ? "tn-pill-flag" : "tn-pill-quiet"}`}>{step.by === "ai" ? "AI" : "โค้ด"}</span>
          </div>
          <dl>
            <dt>ข้อมูลจาก</dt>
            <dd>{step.source}</dd>
            <dt>รับเข้า</dt>
            <dd>{step.input}</dd>
            <dt>ได้ผล</dt>
            <dd>
              {typeof step.output === "string" ? (
                step.output
              ) : (
                <ul>
                  {step.output.map((row) => (
                    <li key={row.reason}>
                      {row.reason}: {row.result} ({row.how})
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </dl>
        </li>
      ))}
    </ol>
  );
}

export function CheckCard({ note, result, onHandoff }: { note: Note; result: CheckResult; onHandoff?: () => void }) {
  const [showTrace, setShowTrace] = useState(false);
  const { relevance, potential_impact: impact } = result.evidence;
  return (
    <article className="tn-card" aria-label={`ผลเช็กเหตุผลของ ${result.ticker}`}>
      <header className="tn-card-head">
        <div>
          <h3>{result.ticker} ตั้งแต่วันที่คุณซื้อ</h3>
          <p>
            {thaiDate(result.period.start)} ถึง {thaiDate(result.period.end)} ราคา{movedPct(result.rule.change_pct)}
          </p>
        </div>
        <DataPill mode={result.data_mode} />
      </header>

      <div className="tn-summary">
        <p className="tn-fine">ตัวเลขจากข้อมูล</p>
        <p>{result.summary.move}</p>
        <p>{result.summary.reasons}</p>
        <p className="tn-fine">{result.summary.note}</p>
      </div>

      <section>
        <h4>เหตุผลที่คุณจดไว้</h4>
        <ul className="tn-reasons">
          {result.reasons.map((reason) => (
            <ReasonRow key={reason.id} reason={reason} read={(result.ai?.items ?? []).filter((item) => item.reason_id === reason.id)} />
          ))}
        </ul>
        <p className="tn-fine">
          ข้อมูล ณ {thaiDate(result.period.end)}{" "}
          {result.ai?.connected
            ? result.ai.error ?? "ข้อความจาก AI ถูกตรวจแล้วว่าไม่มีตัวเลขนอกข่าวและไม่มีคำแนะนำซื้อขาย"
            : "ยังไม่ได้ต่อ AI ผลทั้งหมดมาจากการคำนวณของโค้ด"}
        </p>
      </section>

      <section>
        <h4>ข้อมูลสามชั้น</h4>
        <div className="tn-layer">
          <p className="tn-layer-title">
            <b>1</b>ข่าวที่เอ่ยถึงบริษัทตรง ๆ
          </p>
          {relevance.count ? <NewsLinks items={relevance.news} /> : <p className="tn-fine">ยังไม่พบข่าวที่เอ่ยชื่อบริษัทในช่วงนี้</p>}
        </div>
        <div className="tn-layer">
          <p className="tn-layer-title">
            <b>2</b>เรื่องที่อาจกระทบธุรกิจ
          </p>
          {impact.length ? (
            <ul className="tn-impact">
              {impact.map((item) => (
                <li key={item.group}>
                  <strong>
                    {item.label} ({item.based_on_news} ข่าว)
                  </strong>
                  <span>{item.explanation}</span>
                  <span className="tn-fine">{item.assumption}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="tn-fine">ยังไม่พบข่าวที่เกี่ยวกับธุรกิจของบริษัทในช่วงนี้</p>
          )}
        </div>
        <div className="tn-layer">
          <p className="tn-layer-title">
            <b>3</b>ที่ราคา{movedPct(result.rule.change_pct)} มาจากไหนบ้าง
          </p>
          <Parts result={result} />
        </div>
      </section>

      <details className="tn-details">
        <summary>ข้อจำกัดของข้อมูลนี้</summary>
        <ul>
          {result.limits.map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
        </ul>
      </details>

      <p className="tn-disclaimer">{result.disclaimer}</p>

      <footer className="tn-card-actions">
        <button type="button" className="tn-btn tn-btn-ghost" aria-expanded={showTrace} onClick={() => setShowTrace((v) => !v)}>
          <ListChecks aria-hidden size={16} />
          {showTrace ? "ซ่อนขั้นตอน" : "ดูว่าระบบทำอะไรบ้าง"}
        </button>
        {onHandoff ? (
          <button type="button" className="tn-btn tn-btn-ghost" onClick={onHandoff}>
            <UserRound aria-hidden size={16} />
            ขอคุยกับผู้แนะนำ
          </button>
        ) : null}
      </footer>
      {showTrace ? <TraceList trace={result.trace} /> : null}
    </article>
  );
}

function HandoffPreview({ note, result }: { note: Note; result: CheckResult }) {
  return (
    <figure className="tn-handoff">
      <figcaption>
        <span className="tn-pill tn-pill-flag">ภาพตัวอย่าง ยังไม่ได้ส่งจริง</span>
        จอที่ผู้แนะนำการลงทุนของ Trinity จะเห็น
      </figcaption>
      <dl>
        <dt>ลูกค้าถือ</dt>
        <dd>
          {note.ticker} ซื้อ {thaiDate(note.bought_on)} ตอนนี้ราคา{movedPct(result.rule.change_pct)}
        </dd>
        <dt>เหตุผลที่ลูกค้าจดไว้เอง</dt>
        <dd>
          <ul>
            {result.reasons.map((reason) => (
              <li key={reason.id}>
                {reason.text}: {reason.status_label}
              </li>
            ))}
          </ul>
        </dd>
        <dt>ลูกค้าขอคุยเมื่อ</dt>
        <dd>ราคาลงถึงระดับที่เขาตั้งไว้เอง ({note.threshold}%) และเปิดผลเช็กแล้ว</dd>
      </dl>
      <p className="tn-fine">ผู้แนะนำการลงทุนเป็นคนให้คำแนะนำ ไทนี่ส่งให้แค่ข้อมูลที่ลูกค้ายอมให้ส่ง</p>
    </figure>
  );
}

/* ------------------------------------------------------------------ chat */

const OPENING: Msg[] = [
  {
    id: 1,
    from: "tiny",
    kind: "text",
    text: "สวัสดี ไทนี่เป็นระบบอัตโนมัติ ช่วยจดว่าคุณซื้อหุ้นเพราะอะไร แล้วกลับมาเช็กเหตุผลนั้นให้ตอนราคาลง",
    sub: "ไทนี่ไม่แนะนำให้ซื้อ ขาย หรือถือ",
  },
  { id: 2, from: "tiny", kind: "text", text: "เพิ่งซื้อหุ้นตัวไหนมา" },
];

function Chat({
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
  const [msgs, setMsgs] = useState<Msg[]>(OPENING);
  const [step, setStep] = useState<Step>("stock");
  const [stock, setStock] = useState<DemoStock | null>(null);
  const [options, setOptions] = useState<ReasonOption[] | null>(null);
  const [bought, setBought] = useState("");
  const [picked, setPicked] = useState<NotedReason[]>([]);
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState<Note | null>(null);
  const [asOf, setAsOf] = useState("");
  const [, setLast] = useStored<LastCheck | null>("tiny.lastCheck", null);
  const [outlets] = useStored<string[] | null>(OUTLETS_KEY, null);
  const startedAt = useRef(0);
  const nextId = useRef(OPENING.length + 1);
  const lastRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  const push = (...items: Without<Msg, "id">[]) =>
    setMsgs((current) => [...current, ...items.map((item) => ({ ...item, id: nextId.current++ }) as Msg)]);

  // Only the thread scrolls, inside its own frame; the page stays still.
  // A result card is brought to the top of the thread so it can be read from its first line.
  useEffect(() => {
    const thread = threadRef.current;
    if (!thread || msgs.length <= OPENING.length) return;
    const latest = msgs[msgs.length - 1];
    const wide = latest.kind === "card" || latest.kind === "handoff";
    const top = wide && lastRef.current ? lastRef.current.offsetTop - 8 : thread.scrollHeight;
    thread.scrollTo({ top, behavior: "smooth" });
  }, [msgs.length, step]);

  // Tell the behind-the-scenes view what has been gathered so far.
  useEffect(() => {
    onBehind({
      ticker: stock?.ticker ?? null,
      bought: stock && step !== "stock" ? bought : null,
      reasons: picked,
      threshold: note?.threshold ?? null,
      step,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stock, bought, picked, note, step]);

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

  function chooseStock(choice: DemoStock) {
    startedAt.current = Date.now();
    onBehind({ result: null });
    setStock(choice);
    setBought(choice.window.start);
    setOptions(null);
    setPicked([]);
    timed(
      `GET /api/tiny/reasons/${choice.ticker}`,
      () => tinyApi.reasons(choice.ticker),
      (data) => `ได้เหตุผลที่เช็กได้ ${data.reasons.length} ข้อ`,
    )
      .then((data) => setOptions(data.reasons))
      .catch(() => setOptions([]));
    push(
      { from: "me", kind: "text", text: choice.ticker },
      { from: "tiny", kind: "text", text: `ซื้อ ${choice.ticker} วันไหน`, sub: "ต้นแบบมีราคาตั้งแต่ ธ.ค. 67 ถึง พ.ย. 69" },
    );
    setStep("bought");
  }

  function confirmBought() {
    if (!bought) return;
    push(
      { from: "me", kind: "text", text: `ซื้อ ${thaiDate(bought)}` },
      { from: "tiny", kind: "text", text: "ซื้อเพราะอะไร เลือกได้หลายข้อ", sub: "ทุกข้อที่ให้เลือก ไทนี่เช็กให้ได้ จะพิมพ์เหตุผลของตัวเองก็ได้" },
    );
    setStep("reasons");
  }

  function toggle(option: ReasonOption) {
    setPicked((current) =>
      current.some((r) => r.id === option.id)
        ? current.filter((r) => r.id !== option.id)
        : [...current, { id: option.id, text: option.text, typed: false }],
    );
  }

  function addTyped() {
    const text = typed.trim().replace(/\s+/g, " ").slice(0, 200);
    if (!text) return;
    setPicked((current) => (current.some((r) => r.text === text) ? current : [...current, { id: `typed:${text}`, text, typed: true }]));
    setTyped("");
  }

  function confirmReasons() {
    if (!picked.length) return;
    // Saying back what will be watched makes each reason something that can turn out wrong.
    const watch = picked
      .map((reason) => {
        const option = options?.find((o) => o.id === reason.id);
        return option ? `${reason.text}: ${option.how_checked}` : `${reason.text}: ไทนี่เก็บไว้ตามที่พิมพ์ ยังเช็กให้ไม่ได้`;
      })
      .join(" / ");
    push(
      { from: "me", kind: "text", text: picked.map((r) => r.text).join(" กับ ") },
      { from: "tiny", kind: "text", text: "จดแล้ว วันที่ราคาลง ไทนี่จะเอาแต่ละข้อมาเทียบกับข้อมูลแบบนี้", sub: watch },
      { from: "tiny", kind: "text", text: "ให้ไทนี่กลับมาเช็กเมื่อราคาลงเกินเท่าไร นับจากวันที่ซื้อ" },
    );
    setStep("rule");
  }

  function chooseRule(threshold: number) {
    if (!stock) return;
    const seconds = Math.max(1, Math.round((Date.now() - startedAt.current) / 1000));
    const saved: Note = {
      id: `${stock.ticker}-${Date.now()}`,
      ticker: stock.ticker,
      name: stock.name,
      bought_on: bought,
      reasons: picked,
      threshold,
      created_at: new Date().toISOString(),
      seconds,
    };
    setNote(saved);
    setAsOf(stock.window.end > bought ? stock.window.end : "");
    onSaved(saved);
    push(
      { from: "me", kind: "text", text: `ลงเกิน ${threshold}%` },
      {
        from: "tiny",
        kind: "text",
        text: `จดให้แล้ว ไทนี่จะไม่ทักจนกว่า ${stock.ticker} จะลงเกิน ${threshold}%`,
        sub: `ใช้เวลาจด ${seconds} วินาที`,
      },
      {
        from: "tiny",
        kind: "text",
        text: "ของจริงไทนี่จะทักมาเองในวันนั้น ในต้นแบบนี้ให้คุณข้ามวันเอง ลองข้ามไปวันที่ราคาลงดู",
      },
    );
    setStep("saved");
  }

  function runCheck() {
    if (!note || !asOf) return;
    if (asOf <= note.bought_on) {
      push({ from: "tiny", kind: "text", text: "วันที่เช็กต้องอยู่หลังวันที่ซื้อ ลองเลือกวันใหม่" });
      return;
    }
    push({ from: "me", kind: "text", text: `ข้ามไป ${thaiDate(asOf)}` });
    setStep("checking");
    timed(
      "POST /api/tiny/check",
      () => tinyApi.check(note, asOf, outlets),
      (result) => `ราคา${movedPct(result.rule.change_pct)} ทำครบ ${result.trace.length} ขั้น`,
    )
      .then((result) => {
        const { change_pct: change, hit, threshold_pct: threshold } = result.rule;
        onBehind({ result });
        setLast({ ticker: result.ticker, period: result.period, data_mode: result.data_mode, trace: result.trace });
        push(
          {
            from: "tiny",
            kind: "text",
            text: hit
              ? `${result.ticker} ${movedPct(change)} นับจากวันที่คุณซื้อ เกิน ${threshold}% ที่ตั้งไว้ ไทนี่เลยเอาเหตุผลที่จดไว้มาเช็กให้`
              : `${result.ticker} ${movedPct(change)} ยังไม่ถึงระดับ ${threshold}% ที่ตั้งไว้ ของจริงไทนี่จะยังไม่ทัก แต่ต้นแบบเปิดผลเช็กให้ดูได้`,
          },
          { from: "tiny", kind: "card", note, result },
        );
        setStep("checked");
      })
      .catch(() => {
        push({ from: "tiny", kind: "text", text: "ไทนี่หาราคาของช่วงนี้ไม่เจอ ลองเลือกวันอื่น" });
        setStep("saved");
      });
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
    setPicked([]);
    setTyped("");
    push({ from: "tiny", kind: "text", text: "ซื้อหุ้นตัวไหนมาอีก" });
    setStep("stock");
  }

  // Played example: one answer per beat, slow enough to read. Each beat runs with the
  // current state, so it takes exactly the same path as a person clicking.
  useEffect(() => {
    if (!auto) return;
    const beat = window.setTimeout(() => {
      if (step === "stock") chooseStock(demo.stocks[0]);
      else if (step === "bought") confirmBought();
      else if (step === "reasons") {
        if (options === null) return;
        if (!options.length) onAutoDone();
        else if (!picked.length) setPicked(options.slice(0, 2).map((o) => ({ id: o.id, text: o.text, typed: false })));
        else confirmReasons();
      } else if (step === "rule") chooseRule(15);
      else if (step === "saved") runCheck();
      else if (step === "checked") onAutoDone();
    }, AUTO_BEAT_MS);
    return () => window.clearTimeout(beat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, step, options, picked.length, asOf]);

  let controls: ReactNode = null;
  if (step === "stock") {
    controls = (
      <div className="tn-chips" role="group" aria-label="เลือกหุ้น">
        {demo.stocks.map((item) => (
          <button key={item.ticker} type="button" className="tn-chip" onClick={() => chooseStock(item)}>
            {item.ticker}
          </button>
        ))}
      </div>
    );
  } else if (step === "bought" && stock) {
    controls = (
      <div className="tn-row">
        <label className="tn-field">
          <span>วันที่ซื้อ</span>
          <input type="date" value={bought} min="2024-12-02" max="2026-11-29" onChange={(e) => setBought(e.target.value)} />
        </label>
        <button type="button" className="tn-btn tn-btn-primary" disabled={!bought} onClick={confirmBought}>
          ใช้วันนี้
          <ArrowRight aria-hidden size={16} />
        </button>
        <p className="tn-hint">
          ใส่ {thaiDate(stock.window.start)} ไว้ให้ก่อน เพราะเป็นจุดเริ่มของช่วงที่ {stock.ticker} ลงแรงที่สุดในข้อมูล จะเปลี่ยนเป็นวันอื่นก็ได้
        </p>
      </div>
    );
  } else if (step === "reasons") {
    controls = (
      <div className="tn-stack">
        {options === null ? (
          <p className="tn-hint">กำลังหาเหตุผลที่เช็กได้ของหุ้นตัวนี้</p>
        ) : (
          <div className="tn-chips" role="group" aria-label="เหตุผลที่ซื้อ">
            {options.map((option) => (
              <button
                key={option.id}
                type="button"
                className="tn-chip"
                aria-pressed={picked.some((r) => r.id === option.id)}
                title={option.how_checked}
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
            <span>เหตุผลของคุณเอง</span>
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
          <button type="button" className="tn-btn tn-btn-primary" disabled={!picked.length} onClick={confirmReasons}>
            จดเหตุผลนี้
            <ArrowRight aria-hidden size={16} />
          </button>
        </div>
        <p className="tn-hint">เหตุผลที่พิมพ์เอง ไทนี่เก็บไว้ตามที่พิมพ์ แต่ยังเช็กให้ไม่ได้</p>
      </div>
    );
  } else if (step === "rule") {
    controls = (
      <div className="tn-chips" role="group" aria-label="ระดับที่ให้ไทนี่กลับมาเช็ก">
        {THRESHOLDS.map((value) => (
          <button key={value} type="button" className="tn-chip" onClick={() => chooseRule(value)}>
            ลงเกิน {value}%
          </button>
        ))}
      </div>
    );
  } else if ((step === "saved" || step === "checked" || step === "checking") && note && stock) {
    controls = (
      <div className="tn-row">
        <label className="tn-field">
          <span>ข้ามไปวันที่</span>
          <input type="date" value={asOf} min={note.bought_on} max="2026-11-30" onChange={(e) => setAsOf(e.target.value)} />
        </label>
        <button type="button" className="tn-btn tn-btn-primary" disabled={!asOf || step === "checking"} onClick={runCheck}>
          {step === "checking" ? "กำลังเช็ก" : "ข้ามไปวันนี้"}
          <ArrowRight aria-hidden size={16} />
        </button>
        {step === "checked" ? (
          <button type="button" className="tn-btn tn-btn-ghost" onClick={restart}>
            <RotateCcw aria-hidden size={16} />
            จดหุ้นตัวใหม่
          </button>
        ) : null}
        <p className="tn-hint">
          {stock.window.end > note.bought_on
            ? `ใส่ ${thaiDate(stock.window.end)} ไว้ให้ก่อน เป็นวันที่ ${stock.ticker} ลงถึงจุดต่ำสุดของช่วงนั้น จะเลือกวันอื่นก็ได้ ระบบคิดใหม่ทุกครั้ง`
            : "เลือกวันไหนก็ได้หลังวันที่ซื้อ ระบบคิดใหม่ทุกครั้ง"}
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
          if (msg.kind === "text") {
            return (
              <div key={msg.id} ref={ref} className={`tn-msg tn-msg-${msg.from}`}>
                <div className="tn-bubble">
                  {msg.text}
                  {msg.sub ? <span className="tn-sub">{msg.sub}</span> : null}
                </div>
              </div>
            );
          }
          if (msg.kind === "card") {
            return (
              <div key={msg.id} ref={ref} className="tn-msg tn-msg-wide">
                <CheckCard note={msg.note} result={msg.result} onHandoff={() => askHandoff(msg.note, msg.result)} />
              </div>
            );
          }
          if (msg.kind === "consent") {
            return (
              <div key={msg.id} ref={ref} className="tn-msg tn-msg-tiny">
                <div className="tn-bubble">
                  ไทนี่จะส่งสามอย่างให้ผู้แนะนำการลงทุนของ Trinity คือหุ้นที่คุณจด เหตุผลที่จด และผลเช็กครั้งนี้ ยอมให้ส่งไหม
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
              <HandoffPreview note={msg.note} result={msg.result} />
            </div>
          );
        })}
        {step === "checking" ? (
          <div className="tn-msg tn-msg-tiny">
            <div className="tn-bubble tn-bubble-wait">ไทนี่กำลังดูราคาและข่าวของช่วงนี้</div>
          </div>
        ) : null}
      </div>

      <div className="tn-controls">{controls}</div>
    </section>
  );
}

/* ------------------------------------------------------------------ guide */

/** The four things a visitor does, in order, each with the reason it exists. */
const GUIDE = [
  {
    label: "เลือกหุ้นและวันที่ซื้อ",
    todo: "กดชื่อหุ้นในแชต แล้วกด ใช้วันนี้",
    why: "ไทนี่ต้องรู้ว่าจะเริ่มนับราคาจากวันไหน",
  },
  {
    label: "บอกว่าซื้อเพราะอะไร",
    todo: "กดเหตุผลที่ตรงกับคุณ หรือพิมพ์เอง แล้วกด จดเหตุผลนี้",
    why: "มือใหม่ส่วนมากไม่ได้จดเหตุผลไว้ พอราคาลงจึงไม่มีอะไรให้ย้อนกลับไปดู",
  },
  {
    label: "ตั้งว่าลงเท่าไรให้ไทนี่กลับมา",
    todo: "กดระดับที่ต้องการ",
    why: "ตั้งไว้ล่วงหน้าตอนใจยังนิ่ง ดีกว่ามาตัดสินใจตอนราคากำลังลง",
  },
  {
    label: "ข้ามไปวันที่ราคาลง แล้วอ่านผล",
    todo: "กด ข้ามไปวันนี้ ใต้แชต",
    why: "ของจริงไทนี่จะทักมาเองในวันนั้น ในต้นแบบนี้คุณกดข้ามวันเอง",
  },
];

const BEHIND_NOW: Record<Step, string> = {
  stock: "รอผู้ใช้เลือกหุ้น ยังไม่มีอะไรถูกส่งไปที่เซิร์ฟเวอร์",
  bought: "ระบบไปถามเซิร์ฟเวอร์ว่าหุ้นตัวนี้มีเหตุผลข้อไหนที่เช็กได้ ดูบรรทัดล่างสุด",
  reasons: "เหตุผลที่เลือกอยู่ในเบราว์เซอร์ของผู้ใช้ ยังไม่ได้ส่งไปไหน",
  rule: "รอระดับราคา ครบแล้วจะจดเก็บไว้ในเบราว์เซอร์",
  saved: "จดเสร็จแล้ว รอวันที่จะเช็ก พอกดข้ามวัน ระบบจะทำเจ็ดขั้นข้างล่าง",
  checking: "กำลังทำเจ็ดขั้นข้างล่าง",
  checked: "ทำครบเจ็ดขั้นแล้ว กดที่ขั้นไหนก็ได้เพื่อดูว่าอ่านอะไรและได้อะไร",
};

function guideIndex(step: Step): number {
  if (step === "stock" || step === "bought") return 0;
  if (step === "reasons") return 1;
  if (step === "rule") return 2;
  if (step === "saved" || step === "checking") return 3;
  return 4;
}

function GuideBar({ step, playing, onPlay, onRestart }: { step: Step; playing: boolean; onPlay: () => void; onRestart: () => void }) {
  const current = guideIndex(step);
  const done = current >= GUIDE.length;
  return (
    <header className="tn-guide">
      <div className="tn-guide-top">
        <Mascot size={36} label="น้องไทนี่ มาสคอตรูปสามเหลี่ยมถือกระดาษโน้ต" />
        <div className="tn-guide-title">
          <h1>
            <span>จดไว้ว่าซื้อเพราะอะไร</span> <span>พอราคาลง ไทนี่กลับมาเช็กให้</span>
          </h1>
          <p>ต้นแบบ {SIMULATED_NOTE}</p>
        </div>
        <div className="tn-guide-actions">
          <button type="button" className="tn-btn tn-btn-light" disabled={playing} onClick={onPlay}>
            <Play aria-hidden size={15} />
            {playing ? "กำลังเล่นตัวอย่าง" : "เล่นตัวอย่างให้ดู"}
          </button>
          {step !== "stock" && !playing ? (
            <button type="button" className="tn-btn tn-btn-glass" onClick={onRestart}>
              <RotateCcw aria-hidden size={15} />
              เริ่มใหม่
            </button>
          ) : null}
        </div>
      </div>

      <ol className="tn-guide-steps" aria-label="ขั้นของการลองใช้">
        {GUIDE.map((item, index) => (
          <li key={item.label} className={index < current ? "is-done" : index === current ? "is-now" : undefined} aria-current={index === current ? "step" : undefined}>
            <span className="tn-guide-n">{index < current ? <Check aria-hidden size={13} /> : index + 1}</span>
            <span className="tn-guide-label">{item.label}</span>
          </li>
        ))}
      </ol>

      <p className="tn-guide-now" aria-live="polite">
        {done ? (
          <>
            <b>อ่านการ์ดในแชต</b> <span>บนสุดคือเหตุผลที่จดกับสถานะของข้อมูล</span> <span>ชั้น 3 บอกว่าที่ราคาลงมาจากตลาด กลุ่ม หรือบริษัท</span>{" "}
            <span>ไทนี่ไม่บอกว่าควรทำอะไร ถ้าอยากได้คำแนะนำ กด ขอคุยกับผู้แนะนำ</span>
          </>
        ) : (
          <>
            <b>
              ขั้น {current + 1} จาก {GUIDE.length} ทำอะไร
            </b>{" "}
            <span>{GUIDE[current].todo}</span> <b>ทำไม</b> <span>{GUIDE[current].why}</span>
          </>
        )}
      </p>
    </header>
  );
}

/* ------------------------------------------------------------------ behind the scenes */

function dayRange(first: string | null, last: string | null) {
  return first && last ? `${thaiDate(first)} ถึง ${thaiDate(last)}` : "ยังไม่มีข้อมูล";
}

export function Sources({ inventory }: { inventory: Inventory }) {
  const { prices, news, sectors } = inventory.sources;
  return (
    <ul className="tn-sources">
      <li>
        <strong>ราคาหุ้นรายวัน</strong>
        <span>
          {prices.stocks} หุ้น {dayRange(prices.first_day, prices.last_day)}
        </span>
        <DataPill mode={prices.mode} />
      </li>
      <li>
        <strong>ข่าว</strong>
        <span>
          {news.articles} ข่าว จาก {news.outlets} สำนัก {dayRange(news.first_day, news.last_day)}
        </span>
        <span className="tn-pill tn-pill-quiet">ระบบข่าวของ WhyMove</span>
      </li>
      <li>
        <strong>รายชื่อหุ้นในหมวดธุรกิจ</strong>
        <span>
          {sectors.sectors.length} หมวด{sectors.read_on ? ` อ่านจากเว็บ SET เมื่อ ${thaiDate(sectors.read_on)}` : ""}
        </span>
        <span className="tn-pill tn-pill-quiet">ข้อมูลสาธารณะ</span>
      </li>
      <li>
        <strong>สิ่งที่ผู้ใช้จด</strong>
        <span>{inventory.storage}</span>
        <span className="tn-pill tn-pill-quiet">อยู่ในเครื่องผู้ใช้</span>
      </li>
    </ul>
  );
}

function BehindPanel({ inventory, behind, calls }: { inventory: Inventory | null; behind: Behind; calls: Call[] }) {
  const [outlets] = useStored<string[] | null>(OUTLETS_KEY, null);
  const trace = behind.result?.trace;
  const waiting = behind.step === "checking" ? "กำลังทำ" : "รอการเช็ก";
  const sources = inventory?.sources;
  const reasons = behind.reasons.map((reason) => `${reason.text}${reason.typed ? " (พิมพ์เอง)" : ""}`).join(" กับ ");
  return (
    <section className="tn-panel tn-behind" aria-label="เบื้องหลังของระบบ">
      <header>
        <h2>เบื้องหลัง</h2>
        <p className="tn-behind-now" aria-live="polite">
          <b>ตอนนี้</b> {BEHIND_NOW[behind.step]}
        </p>
      </header>

      <div>
        <h3>ข้อมูลที่ระบบอ่าน</h3>
        {sources ? (
          <ul className="tn-lines">
            <li>
              <span>ราคา</span>
              <span>
                {sources.prices.stocks} หุ้น {dayRange(sources.prices.first_day, sources.prices.last_day)}
              </span>
              <DataPill mode={sources.prices.mode} />
            </li>
            <li>
              <span>ข่าว</span>
              <span>
                {sources.news.articles} ข่าว จาก {sources.news.outlets} สำนัก {dayRange(sources.news.first_day, sources.news.last_day)}
              </span>
              <a href="#/how">{outlets ? `ใช้ ${outlets.length} แหล่ง เปลี่ยนได้` : "เลือกแหล่งข่าว"}</a>
            </li>
            <li>
              <span>หมวดธุรกิจ</span>
              <span>รายชื่อหุ้น {sources.sectors.sectors.length} หมวด จากเว็บ SET</span>
            </li>
          </ul>
        ) : (
          <p className="tn-fine">กำลังนับข้อมูลที่มี</p>
        )}
      </div>

      <div>
        <h3>แชตเก็บอะไรได้แล้ว</h3>
        <dl className="tn-draft">
          <div>
            <dt>หุ้น</dt>
            <dd>{behind.ticker ?? "รอ"}</dd>
          </div>
          <div>
            <dt>วันที่ซื้อ</dt>
            <dd>{behind.bought ? thaiDate(behind.bought) : "รอ"}</dd>
          </div>
          <div>
            <dt>เหตุผล</dt>
            <dd title={reasons || undefined}>{behind.reasons.length ? `${behind.reasons.length} ข้อ` : "รอ"}</dd>
          </div>
          <div>
            <dt>ระดับที่ตั้ง</dt>
            <dd>{behind.threshold ? `ลงเกิน ${behind.threshold}%` : "รอ"}</dd>
          </div>
        </dl>
      </div>

      <div>
        <h3>เจ็ดขั้นของการเช็ก กดที่ขั้นเพื่อดูรายละเอียด</h3>
        <ol className="tn-flow">
          {PIPELINE.map(([name, , reads], index) => {
            const done = trace?.[index];
            const isAi = index === PIPELINE.length - 1;
            const output = done ? (typeof done.output === "string" ? done.output : `เทียบแล้ว ${done.output.length} ข้อ`) : waiting;
            const aiOff = isAi && !(behind.result ? behind.result.ai?.connected : inventory?.ai.connected);
            return (
              <li key={name} className={done ? (isAi && !behind.result?.ai?.connected ? "is-ai" : "is-done") : "is-wait"}>
                <details>
                  <summary>
                    <span className="tn-trace-n">{index + 1}</span>
                    <span className="tn-flow-name">{name}</span>
                    <span className="tn-flow-out">{aiOff ? "AI ยังไม่ต่อ" : output}</span>
                  </summary>
                  <p>อ่านจาก {reads}</p>
                  <p>{aiOff ? "ขั้นนี้ยังไม่ทำงาน ผลทั้งหมดมาจากการคำนวณของโค้ด" : `ได้ผล: ${output}`}</p>
                </details>
              </li>
            );
          })}
        </ol>
      </div>

      <div>
        <h3>เรียกระบบข้างหลัง</h3>
        {calls.length ? (
          <ul className="tn-calls">
            {calls.slice(0, 3).map((call) => (
              <li key={call.id} title={call.summary}>
                <code>{call.label}</code>
                <span>{call.ok ? `${call.ms} มิลลิวินาที` : "ไม่สำเร็จ"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="tn-fine">ยังไม่มีการเรียก เริ่มจากเลือกหุ้นในแชต</p>
        )}
      </div>

      <a className="tn-link" href="#/how">
        ดูทางเดินของข้อมูลทั้งหมด
        <ArrowRight aria-hidden size={14} />
      </a>
    </section>
  );
}

/* ------------------------------------------------------------------ news sources */

function SourcePicker() {
  const [state, reload] = useLoad(() => tinyApi.sources(), []);
  const [chosen, setChosen] = useStored<string[] | null>(OUTLETS_KEY, null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<"" | "preview" | "add" | "pull">("");
  const [found, setFound] = useState<FeedPreview | null>(null);
  const [pulled, setPulled] = useState<PullResult | null>(null);
  const [problem, setProblem] = useState("");

  if (state.status === "loading") return <p className="tn-fine">กำลังอ่านรายชื่อแหล่งข่าว</p>;
  if (state.status === "error") return <p className="tn-fine">อ่านรายชื่อแหล่งข่าวไม่ได้ ลองเปิดหน้านี้ใหม่</p>;
  const { sources, editable } = state.data;
  const all = sources.map((source) => source.name);
  const used = chosen ?? all;

  function toggle(target: string) {
    const next = used.includes(target) ? used.filter((n) => n !== target) : [...used, target];
    setChosen(next.length === all.length ? null : next);
  }

  /** Run one team-only action, showing the backend's own words when it refuses. */
  function run(kind: "preview" | "add" | "pull", action: () => Promise<void>) {
    setBusy(kind);
    setProblem("");
    action()
      .catch((error: Error) => setProblem(/^\d+$/.test(error.message) ? "ทำไม่สำเร็จ ลองอีกครั้ง" : error.message))
      .finally(() => setBusy(""));
  }

  const pullable = sources.filter((source) => source.pulling && used.includes(source.name)).map((source) => source.name);

  return (
    <div className="tn-stack">
      <p className="tn-fine">
        ติ๊กแหล่งที่อยากให้ไทนี่ใช้ตอนเช็ก ตอนนี้ใช้ {used.length} จาก {all.length} แหล่ง ตัวเลือกนี้เก็บในเบราว์เซอร์ของคุณ และมีผลกับการเช็กครั้งถัดไป
      </p>
      <div className="tn-row">
        <button type="button" className="tn-btn tn-btn-ghost" disabled={chosen === null} onClick={() => setChosen(null)}>
          ใช้ทุกแหล่ง
        </button>
        <button type="button" className="tn-btn tn-btn-ghost" disabled={used.length === 0} onClick={() => setChosen([])}>
          ไม่ใช้สักแหล่ง
        </button>
      </div>

      <div className="tn-table-wrap">
        <table className="tn-table">
          <thead>
            <tr>
              <th>ใช้</th>
              <th>แหล่งข่าว</th>
              <th>เว็บต้นทาง</th>
              <th>ข่าวที่เก็บไว้</th>
              <th>ช่วงวันที่ของข่าว</th>
              <th>ดึงอัตโนมัติ</th>
            </tr>
          </thead>
          <tbody>
            {sources.map((source) => (
              <tr key={source.name}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`ใช้ข่าวจาก ${source.name}`}
                    checked={used.includes(source.name)}
                    onChange={() => toggle(source.name)}
                  />
                </td>
                <td>
                  {source.name}
                  {source.custom ? <span className="tn-pill tn-pill-quiet">เพิ่มเอง</span> : null}
                </td>
                <td>{source.site ?? "ไม่ได้บันทึก"}</td>
                <td>{source.articles}</td>
                <td>{dayRange(source.first_day, source.last_day)}</td>
                <td>
                  {source.pulling ? "ดึงจาก RSS" : "ไม่ได้ดึง"}
                  {source.custom && editable ? (
                    <button
                      type="button"
                      className="tn-linkbtn"
                      onClick={() => run("add", () => tinyApi.removeSource(source.name).then(() => reload()))}
                    >
                      เอาออก
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editable ? (
        <div className="tn-stack">
          <h3>เพิ่มแหล่งข่าวใหม่</h3>
          <div className="tn-row">
            <label className="tn-field">
              <span>ชื่อแหล่ง</span>
              <input type="text" value={name} maxLength={60} placeholder="เช่น ข่าวหุ้น ก" onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="tn-field tn-field-grow">
              <span>ที่อยู่ RSS หรือ Atom (ขึ้นต้นด้วย https://)</span>
              <input
                type="url"
                value={url}
                maxLength={500}
                placeholder="https://"
                onChange={(e) => {
                  setUrl(e.target.value);
                  setFound(null);
                }}
              />
            </label>
            <button
              type="button"
              className="tn-btn tn-btn-ghost"
              disabled={!url.trim() || busy !== ""}
              onClick={() => run("preview", () => tinyApi.previewSource(url).then(setFound))}
            >
              {busy === "preview" ? "กำลังลองดึง" : "ลองดึงก่อน"}
            </button>
            <button
              type="button"
              className="tn-btn tn-btn-primary"
              disabled={!found || name.trim().length < 2 || busy !== ""}
              onClick={() =>
                run("add", () =>
                  tinyApi.addSource(name, url).then(() => {
                    setName("");
                    setUrl("");
                    setFound(null);
                    reload();
                  }),
                )
              }
            >
              เพิ่มแหล่งนี้
            </button>
          </div>
          {found ? (
            <p className="tn-fine">
              อ่านได้ {found.items} ข่าว {dayRange(found.oldest, found.newest)} เช่น {found.samples.join(" / ")}
            </p>
          ) : null}

          <div className="tn-row">
            <button
              type="button"
              className="tn-btn tn-btn-ghost"
              disabled={!pullable.length || busy !== ""}
              onClick={() =>
                run("pull", () =>
                  tinyApi.pullSources(pullable).then((result) => {
                    setPulled(result);
                    reload();
                  }),
                )
              }
            >
              {busy === "pull" ? "กำลังดึงข่าว" : `ดึงข่าวล่าสุดจาก ${pullable.length} แหล่งที่ติ๊ก`}
            </button>
          </div>
          {pulled ? (
            <p className="tn-fine">
              ได้ข่าวใหม่ {pulled.ingested} ข่าว ข้ามข่าวซ้ำ {pulled.skipped_duplicate} ข่าว{" "}
              {pulled.sources.filter((r) => r.error).length ? `ดึงไม่สำเร็จ ${pulled.sources.filter((r) => r.error).length} แหล่ง` : ""}
            </p>
          ) : null}
          <p className="tn-fine">RSS ให้เฉพาะข่าวล่าสุดของแต่ละแหล่ง ข่าวย้อนหลังของปี 67 ถึง 68 ต้องเพิ่มด้วยวิธีอื่น</p>
        </div>
      ) : (
        <p className="tn-fine">การเพิ่มแหล่งใหม่และการสั่งดึงข่าวเปิดเฉพาะตอนรันในเครื่องของทีม ลิงก์นี้เลือกได้ว่าจะใช้แหล่งไหน</p>
      )}
      {problem ? (
        <p className="tn-problem" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ hand-collected news */

const EMPTY_ROW: NewsRow = { published: "", source: "", title: "", url: "", summary: "" };
const CSV_TEMPLATE =
  "published,source,title,url,summary\n2025-03-14,ชื่อสำนักข่าว,หัวข้อข่าวตามต้นทาง,https://example.com/news/123,สรุปสั้น ๆ ด้วยคำของเราเอง (เว้นว่างได้)\n";
const NEWS_GOAL = 10;

function NewsCollector() {
  const [demo, reload] = useLoad(() => tinyApi.demo(), []);
  const [row, setRow] = useState<NewsRow>(EMPTY_ROW);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [problem, setProblem] = useState("");

  if (demo.status !== "ready") return <p className="tn-fine">กำลังนับข่าวของช่วงที่ใช้สาธิต</p>;
  const { stocks, editable } = demo.data;
  const complete = row.published && row.source.trim() && row.title.trim().length >= 5 && row.url.trim();

  function send(action: () => Promise<ImportResult>, after?: () => void) {
    setBusy(true);
    setProblem("");
    action()
      .then((done) => {
        setResult(done);
        after?.();
        reload();
      })
      .catch((error: Error) => setProblem(/^\d+$/.test(error.message) ? "ทำไม่สำเร็จ ลองอีกครั้ง" : error.message))
      .finally(() => setBusy(false));
  }

  const field = (key: keyof NewsRow) => (event: { target: { value: string } }) => setRow({ ...row, [key]: event.target.value });

  return (
    <div className="tn-stack">
      <p className="tn-fine">
        RSS ให้เฉพาะข่าวล่าสุด ข่าวของช่วงที่หุ้นลงจึงต้องมีคนรวบรวมมา เป้าคือหุ้นละอย่างน้อย {NEWS_GOAL} ข่าวที่เอ่ยชื่อบริษัท
      </p>
      <div className="tn-table-wrap">
        <table className="tn-table">
          <thead>
            <tr>
              <th>หุ้น</th>
              <th>ช่วงที่ใช้สาธิต</th>
              <th>ข่าวที่เก็บไว้ในช่วงนี้</th>
              <th>เอ่ยชื่อบริษัท</th>
              <th>เกี่ยวกับธุรกิจ</th>
              <th>เทียบกับเป้า</th>
            </tr>
          </thead>
          <tbody>
            {stocks.map((stock) => (
              <tr key={stock.ticker}>
                <td>{stock.ticker}</td>
                <td>{dayRange(stock.window.start, stock.window.end)}</td>
                <td>{stock.news.in_window}</td>
                <td>{stock.news.named}</td>
                <td>{stock.news.related}</td>
                <td>
                  <span className={`tn-pill ${stock.news.named >= NEWS_GOAL ? "tn-pill-ok" : "tn-pill-flag"}`}>
                    {stock.news.named >= NEWS_GOAL ? "ครบแล้ว" : `ขาดอีก ${NEWS_GOAL - stock.news.named}`}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editable ? (
        <div className="tn-stack">
          <h3>เพิ่มข่าวทีละชิ้น</h3>
          <div className="tn-row">
            <label className="tn-field">
              <span>วันที่ของข่าว</span>
              <input type="date" value={row.published} max="2026-12-31" onChange={field("published")} />
            </label>
            <label className="tn-field">
              <span>สำนักข่าว</span>
              <input type="text" value={row.source} maxLength={120} onChange={field("source")} />
            </label>
            <label className="tn-field tn-field-grow">
              <span>หัวข้อข่าวตามต้นทาง</span>
              <input type="text" value={row.title} maxLength={500} onChange={field("title")} />
            </label>
          </div>
          <div className="tn-row">
            <label className="tn-field tn-field-grow">
              <span>ลิงก์ไปที่ข่าวต้นทาง</span>
              <input type="url" value={row.url} maxLength={2000} placeholder="https://" onChange={field("url")} />
            </label>
            <label className="tn-field tn-field-grow">
              <span>สรุปด้วยคำของเราเอง (เว้นว่างได้)</span>
              <input type="text" value={row.summary} maxLength={2000} onChange={field("summary")} />
            </label>
            <button
              type="button"
              className="tn-btn tn-btn-primary"
              disabled={!complete || busy}
              onClick={() => send(() => tinyApi.addNews(row), () => setRow({ ...EMPTY_ROW, source: row.source }))}
            >
              เพิ่มข่าวนี้
            </button>
          </div>

          <h3>หรือนำเข้าหลายชิ้นจากไฟล์ CSV</h3>
          <div className="tn-row">
            <label className="tn-field">
              <span>ไฟล์ที่มีคอลัมน์ published, source, title, url, summary</span>
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) file.text().then((text) => send(() => tinyApi.importNews(text)));
                }}
              />
            </label>
            <a className="tn-btn tn-btn-ghost" download="replay_news_template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`}>
              ดาวน์โหลดไฟล์ตัวอย่าง
            </a>
          </div>
          {result ? (
            <p className="tn-fine">
              เพิ่มได้ {result.added} ข่าว ข้ามข่าวที่มีลิงก์ซ้ำ {result.skipped_duplicate} ข่าว
              {result.errors.length
                ? ` มีปัญหา ${result.errors.length} แถว: ${result.errors
                    .slice(0, 4)
                    .map((error) => `แถว ${error.row} ${error.problem}`)
                    .join(" / ")}`
                : ""}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="tn-fine">การเพิ่มข่าวเปิดเฉพาะตอนรันในเครื่องของทีม</p>
      )}
      {problem ? (
        <p className="tn-problem" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ pages */

function LoadGate({ children }: { children: (demo: Demo) => ReactNode }) {
  const [demo, reload] = useLoad(() => tinyApi.demo(), []);
  if (demo.status === "loading") return <p className="tn-hint">กำลังเปิดไทนี่</p>;
  if (demo.status === "error") {
    return (
      <div className="tn-panel">
        <p>ไทนี่ต่อกับระบบข้างหลังไม่ได้ ลองใหม่อีกครั้ง</p>
        <button type="button" className="tn-btn tn-btn-primary" onClick={reload}>
          ลองใหม่
        </button>
      </div>
    );
  }
  return <>{children(demo.data)}</>;
}

export function TinyPage() {
  const [notes, setNotes] = useStored<Note[]>("tiny.notes", []);
  const [inventory] = useLoad(() => tinyApi.pipeline(), []);
  const [behind, setBehind] = useState<Behind>(EMPTY_BEHIND);
  const [calls, setCalls] = useState<Call[]>([]);
  const [view, setView] = useState<"chat" | "behind">("chat");
  const [run, setRun] = useState(0);
  const [auto, setAuto] = useState(false);
  const callId = useRef(1);

  /** Start the chat again from its first message, optionally playing the example by itself. */
  function restart(play: boolean) {
    setBehind(EMPTY_BEHIND);
    setCalls([]);
    setView("chat");
    setAuto(play);
    setRun((n) => n + 1);
  }
  return (
    <LoadGate>
      {(demo) => (
        <div className="tn tn-home">
          <GuideBar step={behind.step} playing={auto} onPlay={() => restart(true)} onRestart={() => restart(false)} />

          <div className="tn-switch" role="group" aria-label="เลือกมุมที่จะดู">
            <button type="button" aria-pressed={view === "chat"} onClick={() => setView("chat")}>
              แชตกับไทนี่
            </button>
            <button type="button" aria-pressed={view === "behind"} onClick={() => setView("behind")}>
              เบื้องหลัง
            </button>
          </div>

          <div className="tn-layout" data-view={view}>
            <Chat
              key={run}
              demo={demo}
              auto={auto}
              onAutoDone={() => setAuto(false)}
              onSaved={(note) => setNotes([note, ...notes].slice(0, 30))}
              onBehind={(patch) => setBehind((current) => ({ ...current, ...patch }))}
              onCall={(call) => setCalls((current) => [{ ...call, id: callId.current++ }, ...current].slice(0, 6))}
            />
            <aside className="tn-side">
              <BehindPanel inventory={inventory.status === "ready" ? inventory.data : null} behind={behind} calls={calls} />
            </aside>
          </div>
        </div>
      )}
    </LoadGate>
  );
}

function NoteItem({ note, stock, onRemove }: { note: Note; stock?: DemoStock; onRemove: () => void }) {
  const preset = stock && stock.window.end > note.bought_on ? stock.window.end : "";
  const [asOf, setAsOf] = useState(preset);
  const [state, setState] = useState<{ status: "idle" | "loading" | "error" } | { status: "ready"; result: CheckResult }>({ status: "idle" });
  const [outlets] = useStored<string[] | null>(OUTLETS_KEY, null);

  function run() {
    if (!asOf || asOf <= note.bought_on) return;
    setState({ status: "loading" });
    tinyApi
      .check(note, asOf, outlets)
      .then((result) => setState({ status: "ready", result }))
      .catch(() => setState({ status: "error" }));
  }

  return (
    <li className="tn-panel tn-note">
      <header>
        <div>
          <h2>{note.ticker}</h2>
          <p className="tn-fine">
            ซื้อ {thaiDate(note.bought_on)} ให้เช็กเมื่อลงเกิน {note.threshold}% ใช้เวลาจด {note.seconds} วินาที
          </p>
        </div>
        <button type="button" className="tn-btn tn-btn-ghost" onClick={onRemove}>
          ลบรายการนี้
        </button>
      </header>
      <ul className="tn-tags">
        {note.reasons.map((reason) => (
          <li key={reason.id}>
            {reason.text}
            {reason.typed ? <span> (พิมพ์เอง)</span> : null}
          </li>
        ))}
      </ul>
      <div className="tn-row">
        <label className="tn-field">
          <span>เช็ก ณ วันที่</span>
          <input type="date" value={asOf} min={note.bought_on} max="2026-11-30" onChange={(e) => setAsOf(e.target.value)} />
        </label>
        <button type="button" className="tn-btn tn-btn-primary" disabled={!asOf || asOf <= note.bought_on || state.status === "loading"} onClick={run}>
          {state.status === "loading" ? "กำลังเช็ก" : "เช็กเหตุผล"}
        </button>
      </div>
      {state.status === "error" ? <p className="tn-fine">ไทนี่หาราคาของช่วงนี้ไม่เจอ ลองเลือกวันอื่น</p> : null}
      {state.status === "ready" ? <CheckCard note={note} result={state.result} /> : null}
    </li>
  );
}

export function TinyNotesPage() {
  const [notes, setNotes] = useStored<Note[]>("tiny.notes", []);
  return (
    <LoadGate>
      {(demo) => (
        <div className="tn">
          <header className="tn-head">
            <h1>ที่จดไว้</h1>
            <p>รายการนี้เก็บในเบราว์เซอร์ของเครื่องนี้เท่านั้น ไทนี่ไม่ได้ส่งไปที่ไหน</p>
          </header>
          {notes.length ? (
            <ul className="tn-notes">
              {notes.map((note) => (
                <NoteItem
                  key={note.id}
                  note={note}
                  stock={demo.stocks.find((s) => s.ticker === note.ticker)}
                  onRemove={() => setNotes(notes.filter((n) => n.id !== note.id))}
                />
              ))}
            </ul>
          ) : (
            <div className="tn-panel">
              <p>ยังไม่ได้จดหุ้นตัวไหน</p>
              <a className="tn-btn tn-btn-primary" href="#/">
                ไปจดเหตุผลแรก
                <ArrowRight aria-hidden size={16} />
              </a>
            </div>
          )}
        </div>
      )}
    </LoadGate>
  );
}

const PIPELINE = [
  ["อ่านราคา", "โค้ดอ่านราคาปิดรายวันของหุ้นที่จด ตั้งแต่วันที่ซื้อถึงวันที่เช็ก", "ราคาหุ้นรายวัน"],
  [
    "แยกว่าราคาขยับมาจากไหน",
    "คิดว่าหุ้นขยับเท่าไร แล้วแยกเป็นส่วนของตลาด ของหุ้นกลุ่มเดียวกัน และของบริษัทเอง สามส่วนบวกกันได้เท่ากับที่หุ้นขยับ",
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

export function TinyHowPage() {
  const [inventory] = useLoad(() => tinyApi.pipeline(), []);
  const [last] = useStored<LastCheck | null>("tiny.lastCheck", null);
  const [notes] = useStored<Note[]>("tiny.notes", []);
  const average = useMemo(() => (notes.length ? Math.round(notes.reduce((sum, n) => sum + n.seconds, 0) / notes.length) : null), [notes]);
  const aiOn = inventory.status === "ready" && inventory.data.ai.connected;
  return (
    <div className="tn">
      <header className="tn-head">
        <h1>ระบบทำงานยังไง</h1>
        <p>ทุกครั้งที่เช็ก ไทนี่ทำเจ็ดขั้นนี้ตามลำดับ ตัวเลขทุกตัวมาจากโค้ด ส่วน AI จะมีหน้าที่อ่านข้อความเท่านั้น</p>
      </header>

      <div className="tn-map">
        <section className="tn-panel">
          <h2>แหล่งข้อมูล</h2>
          {inventory.status === "ready" ? <Sources inventory={inventory.data} /> : <p className="tn-fine">กำลังนับข้อมูลที่มี</p>}
          <p className="tn-fine">หน้านี้แสดงเฉพาะจำนวนและช่วงวันที่ ราคารายวันอยู่ที่เซิร์ฟเวอร์เท่านั้น</p>
        </section>

        <section className="tn-panel">
          <h2>ระบบทำเจ็ดขั้น</h2>
          <ol className="tn-steps">
            {PIPELINE.map(([name, text, reads], index) => (
              <li key={name}>
                <span className="tn-trace-n">{index + 1}</span>
                <div>
                  <h3>
                    {name}
                    <span className={`tn-pill ${index === 6 && !aiOn ? "tn-pill-flag" : "tn-pill-quiet"}`}>
                      {index === 6 ? (aiOn ? "AI" : "AI ยังไม่ต่อ") : "โค้ด"}
                    </span>
                  </h3>
                  <p className="tn-fine">{index === 6 && inventory.status === "ready" ? inventory.data.ai.note : text}</p>
                  <p className="tn-fine">อ่านจาก {reads}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="tn-panel">
          <h2>ผู้ใช้ได้อะไร</h2>
          <ul className="tn-outs">
            <li>
              <strong>การ์ดผลเช็ก</strong>
              <span>เหตุผลที่จดพร้อมสถานะของข้อมูล ข้อมูลสามชั้น และราคาที่ขยับแยกเป็นส่วน</span>
            </li>
            <li>
              <strong>บันทึกทีละขั้น</strong>
              <span>แต่ละขั้นอ่านอะไร ได้ผลอะไร และเป็นโค้ดหรือ AI</span>
            </li>
            <li>
              <strong>ภาพตัวอย่างส่งต่อ</strong>
              <span>สิ่งที่ผู้แนะนำการลงทุนจะเห็น เมื่อผู้ใช้ยอมให้ส่ง</span>
            </li>
          </ul>
        </section>
      </div>

      <section className="tn-panel">
        <h2>ข่าวของช่วงที่ใช้สาธิต</h2>
        <NewsCollector />
      </section>

      <section className="tn-panel">
        <h2>ข่าวมาจากไหน และจะใช้แหล่งไหน</h2>
        {inventory.status === "ready" ? <p className="tn-fine">{inventory.data.sources.news.how}</p> : null}
        <SourcePicker />
      </section>

      <section className="tn-panel">
        <h2>การเช็กครั้งล่าสุดในเครื่องนี้</h2>
        {last ? (
          <>
            <p className="tn-fine">
              {last.ticker} ช่วง {thaiDate(last.period.start)} ถึง {thaiDate(last.period.end)} <DataPill mode={last.data_mode} />
            </p>
            <TraceList trace={last.trace} />
          </>
        ) : (
          <p className="tn-fine">ยังไม่มีการเช็ก ลองจดเหตุผลแล้วข้ามไปวันที่ราคาลงในหน้าไทนี่ก่อน</p>
        )}
      </section>

      <section className="tn-panel">
        <h2>ตัวเลขจากการลองใช้ในเครื่องนี้</h2>
        <p className="tn-fine">
          จดจนจบแล้ว {notes.length} รายการ{average !== null ? ` ใช้เวลาเฉลี่ย ${average} วินาทีต่อรายการ` : ""}
        </p>
        <p className="tn-fine">ต้นแบบนับเวลาตั้งแต่เลือกหุ้นจนกดระดับราคา และเก็บไว้ในเครื่องนี้ ยังไม่ได้ส่งขึ้นระบบกลาง</p>
      </section>

      <section className="tn-panel">
        <h2>ส่วนที่เป็นของจำลอง</h2>
        <p className="tn-fine">{SIMULATED_NOTE} และการที่ไทนี่ทักมาเองเมื่อราคาลง ซึ่งในต้นแบบผู้ใช้กดข้ามวันเอง</p>
        <p className="tn-fine">
          หน้าอื่นของ WhyMove ซึ่งเป็นระบบตามข่าวข้างหลังไทนี่: <a href="#/holdings">หุ้นที่ถือ</a> <a href="#/news">ข่าววันนี้</a>{" "}
          <a href="#/alerts">แจ้งเตือน</a> <a href="#/settings">ตั้งค่า</a>
        </p>
      </section>
    </div>
  );
}
