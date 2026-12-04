import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, ExternalLink, UserRound } from "lucide-react";
import { safeUrl } from "../api";
import { movedPct, signedPct, thaiDate, type AiItem, type AiOverview, type CheckedReason, type CheckResult, type Note, type TraceStep } from "../tinyApi";
import { AiAccess } from "./AiAccess";
import { From } from "./FlowMap";
import { type CardPart, SHOW_PART_EVENT } from "./model";

/** The result card of one check, its step log, and the preview of what would be handed to a consultant. */

export function DataPill({ mode }: { mode: "mock" | "real" }) {
  return mode === "mock" ? (
    <span className="tn-pill tn-pill-flag">ข้อมูลจำลองสำหรับเดโม</span>
  ) : (
    <span className="tn-pill tn-pill-quiet">ราคาจริง ใช้ในทีมเท่านั้น</span>
  );
}

export function StatusPill({ reason }: { reason: CheckedReason }) {
  const tone = reason.status === "same" ? "ok" : reason.status === "changed" || reason.status === "review" ? "flag" : "quiet";
  return <span className={`tn-pill tn-pill-${tone}`}>{reason.status_label}</span>;
}

/** A news title that opens the original. An address that is not a web link is shown as plain text. */
export function SourceLink({ title, url }: { title: string; url: string }) {
  const href = safeUrl(url);
  if (!href) return <span>{title}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {title}
      <ExternalLink aria-hidden size={13} />
    </a>
  );
}

export function NewsLinks({ items }: { items: { id: number; title: string; source: string; url: string; published: string }[] }) {
  if (!items.length) return null;
  return (
    <ul className="tn-news">
      {items.map((item) => (
        <li key={item.id}>
          <SourceLink title={item.title} url={item.url} />
          <span>
            {item.source} {thaiDate(item.published)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ReasonRow({ reason, read, view, full }: { reason: CheckedReason; read: AiItem[]; view?: AiOverview; full: boolean }) {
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
      {reason.kind === "news" && reason.news?.length ? (
        full ? (
          <NewsLinks items={reason.news} />
        ) : (
          <p className="tn-fine">ข่าวเรื่องนี้ในช่วงที่ถือ {reason.news_count ?? reason.news.length} ข่าว เปิดรายละเอียดเพื่ออ่าน</p>
        )
      ) : null}
      {!full ? null : isMetric ? (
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
      {view ? (
        <div className="tn-ai-view">
          <p className="tn-ai-view-head">
            <span className="tn-pill tn-pill-flag">ความเห็นของ AI</span>
            <b>{view.lean_label}</b>
            <span>จากข่าว {view.based_on} ชิ้น</span>
          </p>
          <p>{view.summary}</p>
          <p>{view.view}</p>
        </div>
      ) : null}
      {read.length && !full ? <p className="tn-fine">AI อ่านข่าวทีละชิ้นไว้ {read.length} ชิ้น เปิดรายละเอียดเพื่อดูว่าแต่ละชิ้นว่ายังไง</p> : null}
      {read.length && full ? (
        <ul className="tn-ai">
          {read.map((item) => (
            <li key={item.article_id}>
              <span className={`tn-pill ${item.relation === "contradicts" ? "tn-pill-flag" : item.relation === "supports" ? "tn-pill-ok" : "tn-pill-quiet"}`}>
                AI อ่านแล้ว: {item.relation_label}
              </span>
              <span>{item.why}</span>
              <SourceLink title={item.title} url={item.url} />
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

/**
 * The stock's move next to its same-sector peers and the market, on one scale.
 * Three separate moves side by side: a comparison, never a split of one move into causes.
 */
export function Compare({ result }: { result: CheckResult }) {
  const { bars, gaps } = result.evidence.market;
  const widest = Math.max(...bars.map((bar) => Math.abs(bar.pct)), 1);
  return (
    <div className="tn-compare">
      <ul>
        {bars.map((bar) => (
          <li key={bar.key}>
            <span className="tn-compare-label">{bar.label}</span>
            <span className="tn-compare-num">{signedPct(bar.pct)}</span>
            <span className="tn-compare-track">
              <i className={`tn-compare-bar is-${bar.key}`} style={{ transform: `scaleX(${Math.max(Math.abs(bar.pct) / widest, 0.02)})` }} />
            </span>
          </li>
        ))}
      </ul>
      <ul className="tn-compare-gaps">
        {gaps.map((gap) => (
          <li key={gap.key}>
            {gap.label}{" "}
            <b>
              {result.ticker} {gap.text}
            </b>
          </li>
        ))}
      </ul>
      <p className="tn-fine">เป็นการเทียบ ไม่ได้บอกว่าราคาขยับเพราะอะไร</p>
    </div>
  );
}

/** One plain line that says whether the model was used for this check, and why or why not. */
export function AiLine({ result, onAskAi }: { result: CheckResult; onAskAi?: (code: string) => Promise<void> }) {
  const ai = result.ai;
  const read = ai?.read?.articles ?? 0;
  const checked = "ความเห็นของ AI มาจากข่าวที่มีเท่านั้น และอาจผิดได้ ทุกประโยคถูกตรวจแล้วว่าไม่มีตัวเลขนอกข่าว ไม่คาดการณ์ราคาหุ้น และไม่แนะนำให้ซื้อ ขาย หรือถือ";
  const state = ai?.state ?? (ai?.connected ? (ai.locked ? "locked" : ai.stored ? "stored" : "called") : "off");
  if (state === "locked") {
    return (
      <div className="tn-locked">
        <p>
          มีข่าว {read} ชิ้นที่เกี่ยวกับเหตุผลของคุณ {ai?.note}
        </p>
        {onAskAi ? <AiAccess needsCode={ai?.needs_code !== false} onAsk={onAskAi} /> : null}
      </div>
    );
  }
  const text =
    state === "off"
      ? "ยังไม่ได้ต่อ AI ผลทั้งหมดมาจากการคำนวณของโค้ด"
      : state === "nothing_to_read"
        ? "การเช็กครั้งนี้ไม่ได้ใช้ AI เพราะไม่มีข่าวของช่วงนี้ให้อ่าน ผลทั้งหมดมาจากการคำนวณของโค้ด"
        : state === "stored"
          ? `AI อ่านข่าว ${read} ชิ้นไว้แล้ว${ai?.read_on ? `เมื่อ ${thaiDate(ai.read_on)}` : ""} ครั้งนี้ใช้ผลเดิม ไม่ได้เรียกใหม่ ${checked}`
          : state === "called"
            ? `การเช็กครั้งนี้ใช้ AI อ่านข่าว ${read} ชิ้น ${checked}`
            : (ai?.error ?? "AI ไม่ได้ทำงานในการเช็กครั้งนี้ ผลทั้งหมดมาจากการคำนวณของโค้ด");
  const used = state === "called" || state === "stored";
  return (
    <p className="tn-ai-line">
      <span className={`tn-pill ${used ? "tn-pill-flag" : "tn-pill-quiet"}`}>{used ? "ใช้ AI" : "ไม่ได้ใช้ AI"}</span>
      {text}
    </p>
  );
}

export function TraceList({ trace, aiUsed = true }: { trace: TraceStep[]; aiUsed?: boolean }) {
  return (
    <ol className="tn-trace">
      {trace.map((step) => (
        <li key={step.step} className={step.by === "ai" && aiUsed ? "is-ai" : undefined}>
          <div className="tn-trace-head">
            <span className="tn-trace-n">{step.step}</span>
            <span className="tn-trace-name">{step.name}</span>
            {step.by === "ai" ? <span className="tn-pill tn-pill-flag">AI</span> : <span className="tn-pill tn-pill-quiet">โค้ด</span>}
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

/**
 * What Tiny sends back after a check. Read like a chat message: the move next to the
 * market, then each recorded reason with the state of its evidence. Sources, news, limits
 * and the step log wait behind one button.
 */
export function CheckCard({
  note,
  result,
  onHandoff,
  onAskAi,
  live = false,
  startOpen = false,
}: {
  note: Note;
  result: CheckResult;
  onHandoff?: () => void;
  /** Runs the same check again with the AI reading. Called only when the person asks, with the code they typed. */
  onAskAi?: (code: string) => Promise<void>;
  /** True for the newest card in the chat: it answers when the flow map asks to see a part. */
  live?: boolean;
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [shown, setShown] = useState<{ part: CardPart; n: number } | null>(null);
  const root = useRef<HTMLElement>(null);
  const { relevance, potential_impact: impact, market } = result.evidence;
  const { hit, threshold_pct: threshold, change_pct: change } = result.rule;
  const aiUsed = result.ai?.state ? result.ai.state === "called" || result.ai.state === "stored" : !!result.ai?.items?.length;

  // The flow map asks for a part of the card; the news lists live in the details, so open them first.
  useEffect(() => {
    if (!live) return;
    const onAsk = (event: Event) => {
      const part = (event as CustomEvent<CardPart>).detail;
      if (part === "news") setOpen(true);
      setShown({ part, n: Date.now() });
    };
    window.addEventListener(SHOW_PART_EVENT, onAsk);
    return () => window.removeEventListener(SHOW_PART_EVENT, onAsk);
  }, [live]);

  useEffect(() => {
    if (!shown) return;
    const target = root.current?.querySelector<HTMLElement>(`[data-part="${shown.part}"]`);
    const thread = root.current?.closest<HTMLElement>(".tn-thread");
    if (!target) return;
    if (thread) {
      const top = target.getBoundingClientRect().top - thread.getBoundingClientRect().top + thread.scrollTop - 16;
      thread.scrollTo({ top, behavior: "smooth" });
    }
    target.classList.add("is-shown");
    const timer = window.setTimeout(() => target.classList.remove("is-shown"), 2200);
    return () => {
      window.clearTimeout(timer);
      target.classList.remove("is-shown");
    };
  }, [shown]);

  return (
    <article className="tn-card" aria-label={`ผลเช็กเหตุผลของ ${result.ticker}`} ref={root}>
      <header className="tn-card-head" data-part="summary">
        <div>
          <h3>
            {result.ticker} ราคา{movedPct(change)}
          </h3>
          <p>
            {thaiDate(result.period.start)} ถึง {thaiDate(result.period.end)} นับจากวันที่คุณซื้อ
          </p>
          <p>{hit ? `ถึงระดับลง ${threshold}% ที่คุณตั้งไว้` : `ยังไม่ถึงระดับลง ${threshold}% ที่คุณตั้งไว้`}</p>
        </div>
        <DataPill mode={result.data_mode} />
      </header>

      <section data-part="parts">
        <h4>เทียบกับตลาดและหุ้นกลุ่มเดียวกัน ในช่วงเดียวกัน</h4>
        <Compare result={result} />
        {open ? (
          <>
            <From sources={market.group ? ["prices", "sectors"] : ["prices"]} how="โค้ดคิดจากราคาปิด ไม่ได้ใช้ AI" />
            <p className="tn-fine">{market.caution}</p>
            <p className="tn-fine">{market.how_calculated}</p>
            {market.group ? (
              <p className="tn-fine">
                หุ้นกลุ่ม{market.group.name}ที่ใช้เทียบ: {market.group.peers.join(" ")} ({market.group.method})
              </p>
            ) : null}
          </>
        ) : null}
      </section>

      <section data-part="reasons">
        <h4>เหตุผลที่คุณจดไว้ กับข้อมูลล่าสุด</h4>
        {open ? <From sources={["note", "prices", "news"]} how={aiUsed ? "โค้ดเทียบทีละข้อ แล้ว AI อ่านข่าวประกอบ" : "โค้ดเทียบทีละข้อ"} /> : null}
        <ul className="tn-reasons">
          {result.reasons.map((reason) => (
            <ReasonRow
              key={reason.id}
              reason={reason}
              full={open}
              read={(result.ai?.items ?? []).filter((item) => item.reason_id === reason.id)}
              view={result.ai?.overview?.find((entry) => entry.reason_id === reason.id)}
            />
          ))}
        </ul>
        <AiLine result={result} onAskAi={onAskAi} />
      </section>

      {open ? (
        <>
          <section data-part="news">
            <h4>ข่าวในช่วงที่ถือ</h4>
            <From sources={["news"]} how="โค้ดเลือกข่าวในช่วงที่ถือ แล้วจับคู่กับบริษัทด้วยคำสำคัญ" />
            <div className="tn-layer">
              <p className="tn-layer-title">ข่าวที่เอ่ยถึงบริษัทตรง ๆ</p>
              {relevance.count ? <NewsLinks items={relevance.news} /> : <p className="tn-fine">ยังไม่พบข่าวที่เอ่ยชื่อบริษัทในช่วงนี้</p>}
            </div>
            <div className="tn-layer">
              <p className="tn-layer-title">เรื่องที่อาจกระทบธุรกิจ</p>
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
          </section>

          <section>
            <h4>ข้อจำกัดของข้อมูลนี้</h4>
            <ul className="tn-limits">
              {result.limits.map((limit) => (
                <li key={limit}>{limit}</li>
              ))}
            </ul>
          </section>

          <section>
            <h4>ระบบทำอะไรบ้างในการเช็กครั้งนี้</h4>
            <TraceList trace={result.trace} aiUsed={aiUsed} />
          </section>
        </>
      ) : null}

      <p className="tn-disclaimer">{result.disclaimer}</p>

      <footer className="tn-card-actions">
        <button type="button" className="tn-btn tn-btn-ghost" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {open ? <ChevronUp aria-hidden size={16} /> : <ChevronDown aria-hidden size={16} />}
          {open ? "ย่อรายละเอียด" : "ดูรายละเอียดและที่มา"}
        </button>
        {onHandoff ? (
          <button type="button" className="tn-btn tn-btn-ghost" onClick={onHandoff}>
            <UserRound aria-hidden size={16} />
            ขอคุยกับผู้แนะนำ
          </button>
        ) : null}
      </footer>
    </article>
  );
}

export function HandoffPreview({ note, result }: { note: Note; result: CheckResult }) {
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
