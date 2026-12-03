import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ExternalLink, ListChecks, Plus, RotateCcw, UserRound } from "lucide-react";
import { Mascot } from "../Mascot";
import { useLoad, useStored } from "../hooks";
import {
  movedPct,
  signedPct,
  thaiDate,
  tinyApi,
  type CheckedReason,
  type CheckResult,
  type Demo,
  type DemoStock,
  type Note,
  type NotedReason,
  type ReasonOption,
  type TraceStep,
} from "../tinyApi";

const THRESHOLDS = [10, 15, 20];
const SIMULATED_NOTE = "LINE บัญชี Trinity และผู้แนะนำการลงทุน เป็นของจำลองในต้นแบบนี้";

type Step = "stock" | "bought" | "reasons" | "rule" | "saved" | "checking" | "checked";

type Msg =
  | { id: number; from: "tiny" | "me"; kind: "text"; text: string; sub?: string }
  | { id: number; from: "tiny"; kind: "card"; note: Note; result: CheckResult }
  | { id: number; from: "tiny"; kind: "consent"; note: Note; result: CheckResult; answered?: "yes" | "no" }
  | { id: number; from: "tiny"; kind: "handoff"; note: Note; result: CheckResult };

/** Omit that keeps each member of a union separate. */
type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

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

function ReasonRow({ reason }: { reason: CheckedReason }) {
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

      <section>
        <h4>เหตุผลที่คุณจดไว้</h4>
        <ul className="tn-reasons">
          {result.reasons.map((reason) => (
            <ReasonRow key={reason.id} reason={reason} />
          ))}
        </ul>
        <p className="tn-fine">ข้อมูล ณ {thaiDate(result.period.end)}</p>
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

function Chat({ demo, onSaved }: { demo: Demo; onSaved: (note: Note) => void }) {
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
  const startedAt = useRef(0);
  const nextId = useRef(OPENING.length + 1);
  const lastRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);

  const push = (...items: Without<Msg, "id">[]) =>
    setMsgs((current) => [...current, ...items.map((item) => ({ ...item, id: nextId.current++ }) as Msg)]);

  // The thread grows with the page. After each turn, bring the next thing to act on into view:
  // the top of a result card when one has just arrived, otherwise the controls for the next answer.
  useEffect(() => {
    if (msgs.length <= OPENING.length) return;
    const latest = msgs[msgs.length - 1];
    if (latest.kind === "card" || latest.kind === "handoff") {
      lastRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    } else {
      controlsRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [msgs.length, step]);

  function chooseStock(choice: DemoStock) {
    startedAt.current = Date.now();
    setStock(choice);
    setBought(choice.window.start);
    setOptions(null);
    setPicked([]);
    tinyApi
      .reasons(choice.ticker)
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
    push(
      { from: "me", kind: "text", text: picked.map((r) => r.text).join(" กับ ") },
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
    tinyApi
      .check(note, asOf)
      .then((result) => {
        const { change_pct: change, hit, threshold_pct: threshold } = result.rule;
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

      <div className="tn-thread" role="log" aria-live="polite">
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

      <div className="tn-controls" ref={controlsRef}>
        {controls}
      </div>
    </section>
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
  return (
    <LoadGate>
      {(demo) => (
        <div className="tn">
          <section className="tn-intro">
            <div className="tn-intro-text">
              <h1>
                <span>จดไว้ว่าซื้อเพราะอะไร</span> <span>พอราคาลง ไทนี่กลับมาเช็กให้</span>
              </h1>
              <p>
                <span>น้องไทนี่ช่วยนักลงทุนมือใหม่</span> <span>จดเหตุผลตอนซื้อหุ้น</span> <span>แล้วเอาเหตุผลนั้นมาเทียบกับราคาและข่าว</span>{" "}
                <span>ในวันที่ราคาลงถึงระดับที่ตั้งไว้เอง</span>
              </p>
              <p className="tn-intro-note">ต้นแบบสำหรับ Trinity Hackathon 2026 {SIMULATED_NOTE}</p>
            </div>
            <Mascot size={132} label="น้องไทนี่ มาสคอตรูปสามเหลี่ยมถือกระดาษโน้ต" />
          </section>

          <div className="tn-layout">
            <Chat demo={demo} onSaved={(note) => setNotes([note, ...notes].slice(0, 30))} />

            <aside className="tn-side">
              <section className="tn-panel">
                <h2>ที่จดไว้ในเครื่องนี้</h2>
                {notes.length ? (
                  <ul className="tn-mini">
                    {notes.slice(0, 3).map((note) => (
                      <li key={note.id}>
                        <strong>{note.ticker}</strong>
                        <span>
                          ซื้อ {thaiDate(note.bought_on)} จดไว้ {note.reasons.length} ข้อ
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="tn-fine">ยังไม่ได้จดหุ้นตัวไหน เริ่มจากแชตทางซ้ายได้เลย</p>
                )}
                <a className="tn-link" href="#/notes">
                  ดูทั้งหมด
                  <ArrowRight aria-hidden size={14} />
                </a>
              </section>

              <section className="tn-panel">
                <h2>อะไรทำงานจริง อะไรจำลอง</h2>
                <dl className="tn-facts">
                  <dt>ทำงานจริง</dt>
                  <dd>
                    <span>อ่านราคา</span> <span>คิดว่าหุ้นขยับเท่าไร</span> <span>แยกว่ามาจากไหน</span> <span>หาข่าวในช่วงที่ถือ</span>{" "}
                    <span>เทียบกับเหตุผลที่จด</span>
                  </dd>
                  <dt>จำลอง</dt>
                  <dd>
                    {demo.simulated.map((item) => (
                      <span key={item}>{item} </span>
                    ))}
                    <span>การที่ไทนี่ทักมาเอง</span>
                  </dd>
                  <dt>วันที่ใส่ไว้ให้</dt>
                  <dd>
                    <span>ช่วงที่หุ้นแต่ละตัว</span> <span>ลงแรงที่สุด</span> <span>ภายใน 90 วันทำการ</span> <span>ในข้อมูลราคาที่ใช้อยู่</span>
                  </dd>
                </dl>
                <a className="tn-link" href="#/how">
                  ดูขั้นตอนของระบบ
                  <ArrowRight aria-hidden size={14} />
                </a>
              </section>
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

  function run() {
    if (!asOf || asOf <= note.bought_on) return;
    setState({ status: "loading" });
    tinyApi
      .check(note, asOf)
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
  ["อ่านราคา", "โค้ดอ่านราคาปิดรายวันของหุ้นที่จด ตั้งแต่วันที่ซื้อถึงวันที่เช็ก"],
  ["แยกว่าราคาขยับมาจากไหน", "คิดว่าหุ้นขยับเท่าไร แล้วแยกเป็นส่วนของตลาด ของหุ้นกลุ่มเดียวกัน และของบริษัทเอง สามส่วนบวกกันได้เท่ากับที่หุ้นขยับ"],
  ["เทียบกับระดับที่ตั้งไว้", "ถ้าราคาลงเกินระดับที่ผู้ใช้ตั้งเอง ไทนี่จึงกลับมาเช็ก"],
  ["เลือกข่าวในช่วงที่ถือ", "เอาเฉพาะข่าวที่ออกระหว่างวันที่ซื้อกับวันที่เช็ก"],
  ["จับคู่ข่าวกับบริษัท", "ใช้คำสำคัญของบริษัทและของกลุ่มธุรกิจ แยกข่าวที่เอ่ยชื่อตรง ๆ ออกจากข่าวที่เกี่ยวกับธุรกิจ"],
  ["เทียบกับเหตุผลที่จด", "เหตุผลแบบตัวเลขเทียบปันผล กำไร และมูลค่าทางบัญชีต่อหุ้น เหตุผลแบบธุรกิจหาข่าวเรื่องนั้นมาให้อ่าน"],
  ["ให้ AI อ่านข่าวเทียบกับเหตุผล", "ขั้นนี้ยังไม่ทำงาน ตอนนี้ผลทั้งหมดมาจากการคำนวณของโค้ด"],
];

export function TinyHowPage() {
  const [last] = useStored<LastCheck | null>("tiny.lastCheck", null);
  const [notes] = useStored<Note[]>("tiny.notes", []);
  const average = useMemo(() => (notes.length ? Math.round(notes.reduce((sum, n) => sum + n.seconds, 0) / notes.length) : null), [notes]);
  return (
    <div className="tn">
      <header className="tn-head">
        <h1>ระบบทำงานยังไง</h1>
        <p>ทุกครั้งที่เช็ก ไทนี่ทำเจ็ดขั้นนี้ตามลำดับ ตัวเลขทุกตัวมาจากโค้ด ส่วน AI จะมีหน้าที่อ่านข้อความเท่านั้น</p>
      </header>

      <ol className="tn-steps">
        {PIPELINE.map(([name, text], index) => (
          <li key={name} className="tn-panel">
            <span className="tn-trace-n">{index + 1}</span>
            <div>
              <h2>{name}</h2>
              <p className="tn-fine">{text}</p>
            </div>
            <span className={`tn-pill ${index === 6 ? "tn-pill-flag" : "tn-pill-quiet"}`}>{index === 6 ? "AI ยังไม่ต่อ" : "โค้ด"}</span>
          </li>
        ))}
      </ol>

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
