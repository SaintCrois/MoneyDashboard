import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Plus, RotateCcw } from "lucide-react";
import { Mascot } from "../Mascot";
import { useStored } from "../hooks";
import { checkProblem, movedPct, thaiDate, tinyApi, type CheckResult, type Demo, type DemoStock, type Note, type NoteAlerts, type NotedReason, type ReasonOption } from "../tinyApi";
import { CheckCard, DataPill, HandoffPreview } from "./CheckCard";
import { AUTO_BEAT_MS, type Behind, type Call, DEFAULT_MONTHS, DEFAULT_RISE_PCT, EXTRA_SIGNALS, type ExtraSignal, type LastCheck, LEVEL_LIMITS, type Msg, OUTLETS_KEY, type Step, THRESHOLDS, typedLevel, type Without } from "./model";

/** The chat with Tiny: a fixed script that records a purchase and then runs the check. */

export const OPENING: Msg[] = [
  {
    id: 1,
    from: "tiny",
    kind: "text",
    text: "สวัสดี ไทนี่เป็นระบบอัตโนมัติ ช่วยจดว่าคุณซื้อหุ้นเพราะอะไร แล้วกลับมาเช็กเหตุผลนั้นให้ตอนราคาลง",
    sub: "ไทนี่ไม่แนะนำให้ซื้อ ขาย หรือถือ",
  },
  { id: 2, from: "tiny", kind: "text", text: "เพิ่งซื้อหุ้นตัวไหนมา" },
];

/** Clock time as "09:41", for the stamp beside a bubble. */
function clock(): string {
  return new Date().toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false });
}

/** Tiny's picture beside a bubble. Later bubbles in the same run keep the space but not the picture. */
function TinyFace({ show }: { show: boolean }) {
  return <span className={`tn-msg-face${show ? " is-shown" : ""}`}>{show ? <Mascot size={26} plain /> : null}</span>;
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
  const [picked, setPicked] = useState<NotedReason[]>([]);
  const [typed, setTyped] = useState("");
  // The levels are typed, so they are kept as text; the numbers below are null while a field is not usable.
  const [dropText, setDropText] = useState("");
  const [riseText, setRiseText] = useState(String(DEFAULT_RISE_PCT));
  const [monthsText, setMonthsText] = useState(String(DEFAULT_MONTHS));
  const [extras, setExtras] = useState<ExtraSignal[]>([]);
  const [ownSignal, setOwnSignal] = useState("");
  const [note, setNote] = useState<Note | null>(null);
  const [asOf, setAsOf] = useState("");
  const [, setLast] = useStored<LastCheck | null>("tiny.lastCheck", null);
  const [outlets] = useStored<string[] | null>(OUTLETS_KEY, null);
  const startedAt = useRef(0);
  /** Counts stock choices, so an answer for an earlier choice is ignored when it arrives late. */
  const choiceNo = useRef(0);
  const nextId = useRef(OPENING.length + 1);
  const firstDay = demo.price_days.first ?? undefined;
  const lastDay = demo.price_days.last ?? undefined;
  const lastRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  const push = (...items: Without<Msg, "id">[]) =>
    setMsgs((current) => [...current, ...items.map((item) => ({ ...item, id: nextId.current++, at: clock() }) as Msg)]);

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
    const mine = ++choiceNo.current;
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
      .then((data) => mine === choiceNo.current && setOptions(data.reasons))
      .catch(() => mine === choiceNo.current && setOptions([]));
    push(
      { from: "me", kind: "text", text: choice.ticker },
      { from: "tiny", kind: "text", text: `ซื้อ ${choice.ticker} วันไหน`, sub: firstDay && lastDay ? `ต้นแบบมีราคาตั้งแต่ ${thaiDate(firstDay)} ถึง ${thaiDate(lastDay)}` : undefined },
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
      {
        from: "tiny",
        kind: "text",
        text: "ให้ไทนี่กลับมาเช็กเมื่อไร เลือกได้หลายอย่าง",
        sub: "ราคาลงเป็นแค่สัญญาณหนึ่ง เหตุผลอาจเปลี่ยนโดยที่ราคายังไม่ลงก็ได้",
      },
    );
    setStep("rule");
  }

  /** Save the purchase with the signals to come back on: the fall the user picked, plus any extras. */
  function saveRule(threshold: number, extras: ExtraSignal[], own: string, risePct = DEFAULT_RISE_PCT, months = DEFAULT_MONTHS) {
    if (!stock) return;
    const seconds = Math.max(1, Math.round((Date.now() - startedAt.current) / 1000));
    const typedSignal = own.trim().replace(/\s+/g, " ").slice(0, 200);
    const alerts: NoteAlerts = {
      evidence: extras.includes("evidence"),
      news: extras.includes("news"),
      rise_pct: extras.includes("rise") ? risePct : null,
      every_months: extras.includes("time") ? months : null,
      typed: typedSignal || null,
    };
    const saved: Note = {
      id: `${stock.ticker}-${Date.now()}`,
      ticker: stock.ticker,
      name: stock.name,
      bought_on: bought,
      reasons: picked,
      threshold,
      alerts,
      created_at: new Date().toISOString(),
      seconds,
    };
    const said: Record<ExtraSignal, string> = {
      evidence: "ตัวเลขของเหตุผลเปลี่ยน",
      news: "มีข่าวที่เกี่ยวกับเหตุผล",
      rise: `ราคาขึ้นเกิน ${risePct}%`,
      time: `ครบทุก ${months} เดือน`,
    };
    const chosen = [`ราคาลงเกิน ${threshold}%`, ...EXTRA_SIGNALS.filter((signal) => extras.includes(signal.key)).map((signal) => said[signal.key])];
    if (typedSignal) chosen.push(typedSignal);
    setNote(saved);
    setAsOf(stock.window.end > bought ? stock.window.end : "");
    onSaved(saved);
    push(
      { from: "me", kind: "text", text: chosen.join(" / ") },
      {
        from: "tiny",
        kind: "text",
        text: `จดให้แล้ว ไทนี่จะกลับมาหาคุณเมื่ออย่างใดอย่างหนึ่งใน ${chosen.length} ข้อนี้เกิดขึ้นกับ ${stock.ticker}`,
        sub: `${typedSignal ? "ข้อที่คุณพิมพ์เอง ไทนี่เก็บไว้ให้เห็นทุกครั้งที่เช็ก แต่ยังเฝ้าดูให้ไม่ได้ " : ""}ใช้เวลาจด ${seconds} วินาที`,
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
    if (note) void runCheckFor(note, asOf);
  }

  /** Check one recorded purchase as of one day. Also used to repeat a card's own check. */
  /**
   * Check one recorded purchase as of one day. `aiCode` is passed only when the person asked
   * for the AI reading on a card; a wrong code is handed back to that card, not to the chat.
   */
  function runCheckFor(note: Note, asOf: string, aiCode?: string): Promise<void> {
    if (!asOf) return Promise.resolve();
    if (asOf <= note.bought_on) {
      push({ from: "tiny", kind: "text", text: "วันที่เช็กต้องอยู่หลังวันที่ซื้อ ลองเลือกวันใหม่" });
      return Promise.resolve();
    }
    const asking = aiCode !== undefined;
    push({ from: "me", kind: "text", text: asking ? "ให้ AI อ่านข่าวของการเช็กนี้" : `ข้ามไป ${thaiDate(asOf)}` });
    setStep("checking");
    return timed(
      asking ? "POST /api/tiny/check พร้อมขอให้ AI อ่าน" : "POST /api/tiny/check",
      () => tinyApi.check(note, asOf, outlets, aiCode),
      (result) => `ราคา${movedPct(result.rule.change_pct)} ทำครบ ${result.trace.length} ขั้น`,
    )
      .then((result) => {
        const { change_pct: change, hit, threshold_pct: threshold } = result.rule;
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
              : hit
              ? `${result.ticker} ${movedPct(change)} นับจากวันที่คุณซื้อ เกิน ${threshold}% ที่ตั้งไว้ ไทนี่เลยเอาเหตุผลที่จดไว้มาเช็กให้`
              : `${result.ticker} ${movedPct(change)} ยังไม่ถึงระดับ ${threshold}% ที่ตั้งไว้ ของจริงไทนี่จะยังไม่ทัก แต่ต้นแบบเปิดผลเช็กให้ดูได้`,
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
    setDropText("");
    setRiseText(String(DEFAULT_RISE_PCT));
    setMonthsText(String(DEFAULT_MONTHS));
    setExtras([]);
    setOwnSignal("");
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
      } else if (step === "rule") saveRule(15, ["evidence", "news"], "");
      else if (step === "saved") runCheck();
      else if (step === "checked") onAutoDone();
    }, AUTO_BEAT_MS);
    return () => window.clearTimeout(beat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, step, options, picked.length, asOf]);

  const lastCardId = [...msgs].reverse().find((msg) => msg.kind === "card")?.id;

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
          <input type="date" value={bought} min={firstDay} max={lastDay} onChange={(e) => setBought(e.target.value)} />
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
    const drop = typedLevel(dropText, LEVEL_LIMITS.drop);
    const rise = typedLevel(riseText, LEVEL_LIMITS.rise);
    const months = typedLevel(monthsText, LEVEL_LIMITS.months, true);
    const wantsRise = extras.includes("rise");
    const wantsTime = extras.includes("time");
    // Says which field stops the save, in the order the fields appear.
    const problem =
      drop === null
        ? dropText.trim()
          ? `ระดับราคาลงต้องเป็นตัวเลข ${LEVEL_LIMITS.drop.min} ถึง ${LEVEL_LIMITS.drop.max}`
          : "พิมพ์ระดับราคาลง หรือกดเลือกจากปุ่มด้านบน"
        : wantsRise && rise === null
          ? `ระดับราคาขึ้นต้องเป็นตัวเลข ${LEVEL_LIMITS.rise.min} ถึง ${LEVEL_LIMITS.rise.max}`
          : wantsTime && months === null
            ? `จำนวนเดือนต้องเป็นเลขเต็ม ${LEVEL_LIMITS.months.min} ถึง ${LEVEL_LIMITS.months.max}`
            : "";
    const toggle = (key: ExtraSignal) => setExtras((now) => (now.includes(key) ? now.filter((k) => k !== key) : [...now, key]));
    controls = (
      <div className="tn-stack">
        <div className="tn-row tn-row-mid">
          <label className="tn-say">
            ราคาลงเกิน
            <input
              type="text"
              inputMode="decimal"
              value={dropText}
              maxLength={5}
              placeholder="พิมพ์เอง"
              aria-label="ราคาลงเกินกี่เปอร์เซ็นต์ นับจากวันที่ซื้อ"
              aria-invalid={dropText.trim() !== "" && drop === null}
              onChange={(e) => setDropText(e.target.value)}
            />
            % นับจากวันที่ซื้อ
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
        <div className="tn-chips tn-chips-mid" role="group" aria-label="สัญญาณอื่นที่อยากให้ไทนี่กลับมา เลือกหรือไม่เลือกก็ได้">
          {EXTRA_SIGNALS.map((signal) => {
            const on = extras.includes(signal.key);
            // The two signals with a level show it as a field once chosen, so the number can be typed.
            const level =
              signal.key === "rise"
                ? { text: riseText, set: setRiseText, bad: rise === null, before: "ราคาขึ้นเกิน", unit: "%", ask: "ราคาขึ้นเกินกี่เปอร์เซ็นต์", mode: "decimal" as const, max: 5 }
                : signal.key === "time"
                  ? { text: monthsText, set: setMonthsText, bad: months === null, before: "ครบทุก", unit: "เดือน", ask: "ให้กลับมาทุกกี่เดือน", mode: "numeric" as const, max: 2 }
                  : null;
            if (!level)
              return (
                <button key={signal.key} type="button" className="tn-chip" aria-pressed={on} title={signal.hint} onClick={() => toggle(signal.key)}>
                  {signal.label}
                </button>
              );
            return (
              <span key={signal.key} className="tn-chip-level" data-on={on || undefined}>
                <button type="button" className="tn-chip" aria-pressed={on} title={signal.hint} onClick={() => toggle(signal.key)}>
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
            <span>อย่างอื่นที่อยากให้เตือน (ไม่ใส่ก็ได้)</span>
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
            onClick={() => drop !== null && !problem && saveRule(drop, extras, ownSignal, rise ?? DEFAULT_RISE_PCT, months ?? DEFAULT_MONTHS)}
          >
            ตั้งตามนี้
            <ArrowRight aria-hidden size={16} />
          </button>
        </div>
        <p className="tn-hint" role={problem ? "status" : undefined}>
          {problem || "ตัวเลขทุกช่องพิมพ์เองได้ ข้อที่พิมพ์เป็นข้อความ ไทนี่เก็บไว้ให้เห็นทุกครั้งที่เช็ก แต่ยังเฝ้าดูให้ไม่ได้"}
        </p>
      </div>
    );
  } else if ((step === "saved" || step === "checked" || step === "checking") && note && stock) {
    controls = (
      <div className="tn-row">
        <label className="tn-field">
          <span>ข้ามไปวันที่</span>
          <input type="date" value={asOf} min={note.bought_on} max={lastDay} onChange={(e) => setAsOf(e.target.value)} />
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
          // Tiny's picture sits beside the first bubble of each run of its messages.
          const previous = msgs[index - 1];
          const opensRun = !previous || previous.from !== "tiny" || previous.kind === "card" || previous.kind === "handoff";
          const time = msg.at ? <time className="tn-time">{msg.at}</time> : null;
          if (msg.kind === "text") {
            return (
              <div key={msg.id} ref={ref} className={`tn-msg tn-msg-${msg.from}`}>
                {msg.from === "tiny" ? <TinyFace show={opensRun} /> : time}
                <div className="tn-bubble">
                  {msg.text}
                  {msg.sub ? <span className="tn-sub">{msg.sub}</span> : null}
                </div>
                {msg.from === "tiny" ? time : null}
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
                  onAskAi={(code) => runCheckFor(msg.note, msg.result.period.end, code)}
                  live={msg.id === lastCardId}
                />
              </div>
            );
          }
          if (msg.kind === "consent") {
            return (
              <div key={msg.id} ref={ref} className="tn-msg tn-msg-tiny">
                <TinyFace show={opensRun} />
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
            <TinyFace show />
            <div className="tn-bubble tn-bubble-wait">ไทนี่กำลังดูราคาและข่าวของช่วงนี้</div>
          </div>
        ) : null}
      </div>

      <div className="tn-controls">{controls}</div>
    </section>
  );
}
