import { useEffect, useRef, useState } from "react";
import { ExternalLink, Maximize2, UserRound } from "lucide-react";
import { safeUrl } from "../api";
import { movedPct, signedPct, stageWords, thaiDate, type AiAsk, type AiItem, type AiOverview, type CheckedReason, type CheckResult, type Note, type TraceStep, type Trigger } from "../tinyApi";
import { AiAccess } from "./AiAccess";
import { From } from "./FlowMap";
import { type PortfolioRow } from "./insight";
import { type CardPart, ideaText, planText, SHOW_PART_EVENT } from "./model";
import { Phrases } from "./Phrases";
import { PortfolioList, SAMPLE_NOTE } from "./Portfolio";

/** The result card of one check, its step log, and the preview of what would be handed to a consultant. */

/** Which prices this screen shows. The organiser asked for a label on every case: simulated, real, or both mixed. */
export const DATA_LABEL = {
  mock: { pill: "ราคาจำลอง ข่าวจริง", full: "ราคาหุ้นสร้างขึ้นสำหรับเดโม ไม่ใช่ราคาตลาด ส่วนข่าวเป็นข่าวจริง กดอ่านต้นทางได้" },
  real: { pill: "ราคาจริงจากผู้จัดงาน", full: "ราคาปิดย้อนหลังจากไฟล์ที่ผู้จัดงานให้ใช้ในการแข่งขัน ไม่ใช่ราคาเรียลไทม์" },
} as const;

export function DataPill({ mode }: { mode: "mock" | "real" }) {
  const label = DATA_LABEL[mode];
  return (
    <span className={`tn-pill ${mode === "mock" ? "tn-pill-flag" : "tn-pill-quiet"}`} title={label.full}>
      {label.pill}
    </span>
  );
}

/** `aiSaysNone`: the keyword search found news for this reason, but the model read them and tied none to it. */
export function StatusPill({ reason, aiSaysNone = false }: { reason: CheckedReason; aiSaysNone?: boolean }) {
  if (aiSaysNone) return <span className="tn-pill tn-pill-quiet">คำสำคัญจับข่าวได้ แต่ AI อ่านแล้วเห็นว่าไม่เกี่ยว</span>;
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

/** The newest headlines of a reason in the chat card. On a phone they stay folded behind one button. */
function FoldedNews({ items }: { items: CheckedReason["news"] }) {
  const [open, setOpen] = useState(false);
  if (!items?.length) return null;
  return (
    <div className="tn-news-fold" data-open={open || undefined}>
      <button type="button" className="tn-linkbtn tn-linkbtn-first tn-news-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "ซ่อนหัวข่าว" : `ดูหัวข่าว ${items.length} ข่าว`}
      </button>
      <NewsLinks items={items} />
    </div>
  );
}

export function ReasonRow({ reason, read, view, full }: { reason: CheckedReason; read: AiItem[]; view?: AiOverview; full: boolean }) {
  const isMetric = reason.kind === "metric";
  const ratio = (value: number) => `${value.toFixed(2)}${reason.ratio_unit === "%" ? "%" : ` ${reason.ratio_unit}`}`;
  const found = reason.news_count ?? reason.news?.length ?? 0;
  // Two readings of the same news can differ: keywords match widely, the model reads the text.
  // When they do, the row says so in one place instead of showing "4 news" above and "0 related" below.
  const aiSaysNone = reason.kind === "news" && found > 0 && !!view && view.based_on === 0;
  return (
    <li className="tn-reason">
      <div className="tn-reason-head">
        <span className="tn-reason-text">{reason.text}</span>
        <StatusPill reason={reason} aiSaysNone={aiSaysNone} />
      </div>
      {isMetric && reason.at_buy != null ? (
        <p className="tn-fine">
          {reason.label} {reason.at_buy.toFixed(2)} บาท ณ วันที่ซื้อ
          {reason.latest != null ? ` และ ${reason.latest.toFixed(2)} บาท ล่าสุด` : " ส่วนล่าสุดไม่มีค่า"}
        </p>
      ) : null}
      {reason.kind === "news" && reason.news?.length ? (
        <>
          {aiSaysNone ? (
            <p className="tn-fine">
              โค้ดจับคู่ด้วยคำสำคัญได้ {found} ข่าว แต่ AI อ่านเนื้อข่าวแล้วเห็นว่าไม่ได้พูดถึงเหตุผลข้อนี้{full ? "" : " อ่านข่าวเองได้ในหน้าเต็ม"}
            </p>
          ) : full ? null : (
            <p className="tn-fine">
              <Phrases
                text={`ข่าวเรื่องนี้ในช่วงนี้ ${found} ข่าว${found > Math.min(3, reason.news.length) ? ` ล่าสุด ${Math.min(3, reason.news.length)} ข่าว` : ""} อ่านเองได้เลย`}
              />
            </p>
          )}
          {full ? <NewsLinks items={reason.news} /> : aiSaysNone ? null : <FoldedNews items={reason.news.slice(0, 3)} />}
        </>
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
      ) : reason.note && !aiSaysNone ? (
        <p className="tn-fine">{reason.note}</p>
      ) : null}
      {view ? (
        <div className="tn-ai-view">
          <p className="tn-ai-view-head">
            <span className="tn-pill tn-pill-flag">ความเห็นของ AI</span>
            <b>{view.lean_label}</b>
            <span>{view.based_on ? `จากข่าว ${view.based_on} ชิ้น` : "ไม่มีข่าวที่ AI เห็นว่าพูดถึงข้อนี้"}</span>
          </p>
          <p>{view.summary}</p>
          <p>{view.view}</p>
        </div>
      ) : null}
      {read.length && !full ? <p className="tn-fine">AI อ่านข่าวทีละชิ้นไว้ {read.length} ชิ้น ดูว่าแต่ละชิ้นว่ายังไงได้ในหน้าเต็ม</p> : null}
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
export function Compare({ result, compact = false }: { result: CheckResult; compact?: boolean }) {
  const { bars, gaps } = result.evidence.market;
  const widest = Math.max(...bars.map((bar) => Math.abs(bar.pct)), 1);
  return (
    <div className={`tn-compare${compact ? " is-compact" : ""}`}>
      <ul>
        {bars.map((bar) => (
          <li key={bar.key}>
            <span className="tn-compare-label">{bar.label}</span>
            <span className="tn-compare-num">{signedPct(bar.pct)}</span>
            {/* In a chat message the three figures are enough; the bars are drawn on the full page. */}
            {compact ? null : (
              <span className="tn-compare-track">
                <i className={`tn-compare-bar is-${bar.key}`} style={{ transform: `scaleX(${Math.max(Math.abs(bar.pct) / widest, 0.02)})` }} />
              </span>
            )}
          </li>
        ))}
      </ul>
      {compact ? null : (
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
      )}
      <p className="tn-fine">เป็นการเทียบ ไม่ได้บอกว่าราคาขยับเพราะอะไร</p>
    </div>
  );
}

/** The signals the user set when recording, each with whether it has happened by the day of the check. */
export function Triggers({ triggers, compact = false }: { triggers: Trigger[]; compact?: boolean }) {
  if (!triggers.length) return null;
  const fired = triggers.filter((trigger) => trigger.state === "fired").length;
  const listed = compact ? triggers.filter((trigger) => trigger.state === "fired") : triggers;
  return (
    <div className="tn-triggers">
      <p className="tn-triggers-head">
        <span className="tn-ph">สัญญาณที่คุณตั้งไว้</span>{" "}
        <span className="tn-ph">
          เกิดขึ้นแล้ว {fired} จาก {triggers.length} ข้อ
        </span>
      </p>
      <ul>
        {listed.map((trigger) => (
          <li key={trigger.key} data-state={trigger.state}>
            <span>{trigger.label}</span>
            <span className={`tn-pill ${trigger.state === "fired" ? "tn-pill-flag" : "tn-pill-quiet"}`}>
              {trigger.state === "fired" ? (trigger.when ? `เกิดขึ้นแล้ว ${thaiDate(trigger.when)}` : "เกิดขึ้นแล้ว") : trigger.state === "waiting" ? "ยังไม่เกิด" : "ไทนี่เฝ้าดูให้ไม่ได้"}
            </span>
            {trigger.detail && !compact ? <span className="tn-fine">{trigger.detail}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One plain line that says whether the model was used for this check, and why or why not. */
/** The model's reading of the news as a whole: what they are about, and what they raise beyond the recorded reasons. */
export function AiBrief({ result, full = false }: { result: CheckResult; full?: boolean }) {
  const ai = result.ai;
  const brief = ai?.brief;
  const shown = ai?.state === "called" || ai?.state === "stored";
  if (!shown) return null;
  const counts = ai?.counts;
  const cut = Object.entries(ai?.dropped ?? {});
  const nothing = !brief?.summary && !brief?.not_recorded && !(ai?.overview?.length || ai?.items?.length);
  return (
    <div className="tn-ai-brief" aria-label="สิ่งที่ AI อ่านได้จากข่าว">
      <p className="tn-ai-view-head">
        <span className="tn-pill tn-pill-flag">AI สรุปข่าวที่อ่าน</span>
        {counts ? (
          <span>
            เกี่ยวกับเหตุผลที่จด {counts.related} ชิ้น ไม่เกี่ยว {counts.unrelated} ชิ้น
          </span>
        ) : null}
      </p>
      {brief?.summary ? <p>{brief.summary}</p> : null}
      {brief?.not_recorded ? (
        <p>
          <b>เรื่องในข่าวที่ไม่อยู่ในเหตุผลที่คุณจด</b> {brief.not_recorded}
        </p>
      ) : null}
      {nothing ? <p>AI อ่านข่าวแล้ว แต่ไม่มีข้อความที่ผ่านการตรวจให้แสดง ลองอ่านข่าวต้นทางในรายละเอียด</p> : null}
      {cut.length ? (
        <p className="tn-fine">
          ไทนี่ตัดข้อความของ AI ออก {cut.reduce((sum, [, n]) => sum + n, 0)} ข้อ เพราะ{cut.map(([why]) => why).join(" และ")}
        </p>
      ) : null}
      {ai?.sources?.length ? (
        full ? (
          <details className="tn-details">
            <summary>ข่าวที่ส่งให้ AI อ่าน {ai.sources.length} ชิ้น</summary>
            <NewsLinks items={ai.sources} />
          </details>
        ) : (
          <p className="tn-fine">AI อ่านจากข่าว {ai.sources.length} ชิ้น รายการข่าวพร้อมลิงก์อยู่ในหน้าเต็ม</p>
        )
      ) : null}
    </div>
  );
}

export function AiLine({ result, onAskAi, compact = false }: { result: CheckResult; onAskAi?: (ask: AiAsk) => Promise<void>; compact?: boolean }) {
  const ai = result.ai;
  const read = ai?.read?.articles ?? 0;
  const checked = "ความเห็นของ AI มาจากข่าวที่มีเท่านั้น และอาจผิดได้ ทุกประโยคถูกตรวจแล้วว่าไม่มีตัวเลขนอกข่าว ไม่คาดการณ์ราคาหุ้น และไม่แนะนำให้ซื้อ ขาย หรือถือ";
  const state = ai?.state ?? (ai?.connected ? (ai.locked ? "locked" : ai.stored ? "stored" : "called") : "off");
  if (state === "locked") {
    return (
      <div className="tn-locked">
        <p>
          {compact ? "ให้ AI ช่วยอ่านว่าข่าวพวกนี้สนับสนุนหรือขัดกับเหตุผลของคุณได้ AI ทำงานเฉพาะเมื่อคุณสั่ง" : `มีข่าว ${read} ชิ้นที่เกี่ยวกับเหตุผลของคุณ ${ai?.note ?? ""}`}
        </p>
        {onAskAi ? <AiAccess needsCode={ai?.needs_code !== false} onAsk={onAskAi} folded={compact} /> : null}
      </div>
    );
  }
  const text =
    state === "off"
      ? "ผลนี้มาจากการคำนวณของโค้ด ยังไม่ได้ให้ AI อ่านข่าว"
      : state === "nothing_to_read"
        ? "การเช็กครั้งนี้ไม่ได้ใช้ AI เพราะไม่มีข่าวของช่วงนี้ให้อ่าน ผลทั้งหมดมาจากการคำนวณของโค้ด"
        : state === "stored"
          ? `AI อ่านข่าว ${read} ชิ้นไว้แล้ว${ai?.read_on ? `เมื่อ ${thaiDate(ai.read_on)}` : ""} ครั้งนี้ใช้ผลเดิม ไม่ได้เรียกใหม่ ${checked}`
          : state === "called"
            ? `การเช็กครั้งนี้ใช้ AI อ่านข่าว ${read} ชิ้น ${checked}`
            : (ai?.error ?? "AI ไม่ได้ทำงานในการเช็กครั้งนี้ ผลทั้งหมดมาจากการคำนวณของโค้ด");
  const used = state === "called" || state === "stored";
  // With no model on the server, or after a failed reading, the person can still ask with a key of their own.
  const canRetry = !!onAskAi && (state === "off" || state === "failed" || state === "limit");
  return (
    <>
      <p className="tn-ai-line">
        <span className={`tn-pill ${used ? "tn-pill-flag" : "tn-pill-quiet"}`}>{used ? "ใช้ AI" : "ไม่ได้ใช้ AI"}</span>
        {text}
      </p>
      {canRetry && onAskAi ? <AiAccess needsCode={ai?.needs_code !== false} serverReady={state !== "off"} onAsk={onAskAi} /> : null}
    </>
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

/** What the user said themselves when recording, repeated back. These are their words, never advice. */
/**
 * What the company announced about its own results in the period. A reason can stop being
 * true without the price moving first, so Tiny watches this whether or not the user asked.
 * The chat shows the two newest; the full page shows all of them with their sources.
 */
export function AnnouncedResults({ result, full = false }: { result: CheckResult; full?: boolean }) {
  const told = result.fundamentals;
  if (!told || (!full && !told.items.length)) return null;
  const shown = full ? told.items : told.items.slice(0, 2);
  const tone = (state: string) => (state === "down" || state === "loss" ? "tn-pill-flag" : state === "up" ? "tn-pill-ok" : "tn-pill-quiet");
  return (
    <section data-part="funda" className="tn-funda">
      <h4>งบที่บริษัทประกาศในช่วงนี้ {told.flagged ? <span className="tn-pill tn-pill-flag">พื้นฐานเปลี่ยน {told.flagged} งวด</span> : null}</h4>
      {told.items.length ? (
        <ul>
          {shown.map((item) => (
            <li key={`${item.period}-${item.announced}`}>
              <span className="tn-funda-head">
                <b>{item.period}</b> <span className={`tn-pill ${tone(item.state)}`}>{item.state_label}</span>
              </span>
              <span>{item.text}</span>
              <span className="tn-fine">
                ประกาศ {thaiDate(item.announced)} ที่มา{" "}
                {safeUrl(item.url) ? (
                  <a href={safeUrl(item.url) as string} target="_blank" rel="noreferrer noopener">
                    {item.source}
                  </a>
                ) : (
                  item.source
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="tn-fine">{told.available ? "ไม่มีงบที่ประกาศในช่วงนี้" : told.note}</p>
      )}
      {!full && told.items.length > shown.length ? <p className="tn-fine">อีก {told.items.length - shown.length} งวด ดูได้ในหน้าเต็ม</p> : null}
      {full && told.available ? <p className="tn-fine">{told.note} ไทนี่เฝ้าเรื่องนี้ให้เอง โดยไม่ใช้ AI</p> : null}
    </section>
  );
}

export function OwnWords({ note, weight = null, compact = false }: { note: Note; weight?: number | null; compact?: boolean }) {
  const plan = planText(note.plan);
  const wrongIf = (note.alerts?.typed ?? "").trim();
  const from = ideaText(note);
  if (!plan && !wrongIf && !from && weight === null) return null;
  if (compact) {
    // In the chat: the person's own words in a few short lines, with the link they pasted when there is one.
    return (
      <section className="tn-own tn-own-line" data-part="own">
        <p>
          {from ? (
            <span className="tn-ph">
              ไอเดียจาก {from}
              {note.idea_link ? (
                <>
                  {" "}
                  <SourceLink title={note.idea_link.title} url={note.idea_link.url} />
                </>
              ) : null}
            </span>
          ) : null}{" "}
          {wrongIf ? <span className="tn-ph">จะไม่จริงเมื่อ {wrongIf}</span> : null}{" "}
          {plan ? <span className="tn-ph">แผนถ้าไม่จริง: {plan}</span> : null}{" "}
          {weight !== null ? <span className="tn-ph">{weight}% ของเงินในพอร์ต</span> : null}
        </p>
        <p className="tn-fine">ไทนี่ทวนคำของคุณให้ ไม่ได้แนะนำว่าควรทำอะไร</p>
      </section>
    );
  }
  return (
    <section className="tn-own" data-part="own">
      <h4>สิ่งที่คุณบอกไว้เองตอนจด</h4>
      <dl>
        {from ? (
          <>
            <dt>ที่มาของไอเดีย</dt>
            <dd>
              {from}
              {note.idea_link ? (
                <span className="tn-own-link">
                  <SourceLink title={note.idea_link.title} url={note.idea_link.url} />
                  <span className="tn-fine">
                    {" "}
                    {note.idea_link.site}
                    {note.idea_link.published ? ` ${thaiDate(note.idea_link.published)}` : ""}
                  </span>
                </span>
              ) : null}
            </dd>
          </>
        ) : null}
        {wrongIf ? (
          <>
            <dt>เหตุผลจะไม่จริงเมื่อ</dt>
            <dd>{wrongIf}</dd>
          </>
        ) : null}
        {plan ? (
          <>
            <dt>แผนของคุณถ้าไม่จริง</dt>
            <dd>{plan}</dd>
          </>
        ) : null}
        {weight !== null ? (
          <>
            {/* The share of the money, never the loss in baht: a loss shown large makes people hold on to losers. */}
            <dt>สัดส่วนในพอร์ตที่ส่งรูปมา</dt>
            <dd>{weight}% ของเงินในพอร์ต</dd>
          </>
        ) : null}
      </dl>
      <p className="tn-fine">ไทนี่ทวนคำของคุณให้ ไม่ได้แนะนำว่าควรทำอะไร</p>
    </section>
  );
}

/**
 * What Tiny sends back after a check, in two sizes.
 *
 * "line" is what fits in a chat message: the state of each recorded reason, what the user
 * said themselves, the signals that have happened, and three bars of price. It never
 * unfolds; one button opens the full page, the way a LINE message opens the web.
 * "full" is that page: every signal, how the comparison was made, the news, the limits
 * and the step log.
 */
export function CheckCard({
  note,
  result,
  onHandoff,
  onAskAi,
  onOpenFull,
  live = false,
  variant = "line",
  weight = null,
}: {
  note: Note;
  result: CheckResult;
  onHandoff?: () => void;
  /** Runs the same check again with the AI reading. Called only when the person asks, with a code or their own key. */
  onAskAi?: (ask: AiAsk) => Promise<void>;
  /** Opens this check on the full page. Given only to the chat-sized card. */
  onOpenFull?: () => void;
  /** True for the newest card in the chat: it answers when the flow map asks to see a part. */
  live?: boolean;
  variant?: "line" | "full";
  /** This stock's share of the money in the portfolio the user sent, when there is one. */
  weight?: number | null;
}) {
  const full = variant === "full";
  const [shown, setShown] = useState<{ part: CardPart; n: number } | null>(null);
  const root = useRef<HTMLElement>(null);
  const { relevance, potential_impact: impact, market } = result.evidence;
  const { hit, threshold_pct: threshold } = result.rule;
  const aiUsed = result.ai?.state ? result.ai.state === "called" || result.ai.state === "stored" : !!result.ai?.items?.length;
  const words = stageWords(note.stage);
  // "เหตุผลที่จด 2 ข้อ: ..." from the server; the part after the colon says how the reasons stand.
  const states = result.summary.reasons.includes(": ") ? result.summary.reasons.split(": ").slice(1).join(": ") : "";

  useEffect(() => {
    if (!live) return;
    const onAsk = (event: Event) => setShown({ part: (event as CustomEvent<CardPart>).detail, n: Date.now() });
    window.addEventListener(SHOW_PART_EVENT, onAsk);
    return () => window.removeEventListener(SHOW_PART_EVENT, onAsk);
  }, [live]);

  // A part that lives only on the full page points at the button that opens it.
  useEffect(() => {
    if (!shown) return;
    const target =
      root.current?.querySelector<HTMLElement>(`[data-part="${shown.part}"]`) ?? root.current?.querySelector<HTMLElement>('[data-part="more"]');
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
    <article className={`tn-card${full ? " tn-card-full" : ""}`} aria-label={`ผลเช็กเหตุผลของ ${result.ticker}`} ref={root}>
      <header className="tn-card-head" data-part="summary">
        <div>
          <h3>
            {result.ticker} เช็กเหตุผลที่คุณจดไว้ {result.reasons.length} ข้อ
          </h3>
          <p>
            {thaiDate(result.period.start)} ถึง {thaiDate(result.period.end)} {words.since}
            {note.stage === "watching" ? " ยังไม่ได้ซื้อ" : ""}
          </p>
          {states && full ? <p className="tn-card-states">{states}</p> : null}
        </div>
        <DataPill mode={result.data_mode} />
      </header>

      {!full ? (
        // In the chat the answer comes first: which of the person's own signals have happened.
        <section data-part="signals" className="tn-card-verdict">
          {result.triggers?.length ? (
            <Triggers triggers={result.triggers} compact />
          ) : (
            <p className="tn-triggers-head">{hit ? `ถึงระดับลง ${threshold}% ที่คุณตั้งไว้` : `ยังไม่ถึงระดับลง ${threshold}% ที่คุณตั้งไว้`}</p>
          )}
        </section>
      ) : null}

      <section data-part="reasons">
        <h4>เหตุผลที่คุณจดไว้ กับข้อมูล ณ {thaiDate(result.period.end)}</h4>
        {full ? <From sources={["note", "prices", "news"]} how={aiUsed ? "โค้ดเทียบทีละข้อ แล้ว AI อ่านข่าวประกอบ" : "โค้ดเทียบทีละข้อ"} /> : null}
        <ul className="tn-reasons">
          {result.reasons.map((reason) => (
            <ReasonRow
              key={reason.id}
              reason={reason}
              full={full}
              read={(result.ai?.items ?? []).filter((item) => item.reason_id === reason.id)}
              view={result.ai?.overview?.find((entry) => entry.reason_id === reason.id)}
            />
          ))}
        </ul>
        <AiBrief result={result} full={full} />
        <AiLine result={result} onAskAi={onAskAi} compact={!full} />
      </section>

      <AnnouncedResults result={result} full={full} />

      <OwnWords note={note} weight={weight} compact={!full} />

      {full ? (
        <section data-part="signals">
          {result.triggers?.length ? (
            <Triggers triggers={result.triggers} />
          ) : (
            <p className="tn-fine">{hit ? `ถึงระดับลง ${threshold}% ที่คุณตั้งไว้` : `ยังไม่ถึงระดับลง ${threshold}% ที่คุณตั้งไว้`}</p>
          )}
        </section>
      ) : null}

      <section data-part="parts">
        {full ? (
          <>
            <h4>ราคาในช่วงเดียวกัน เทียบกับตลาดและหุ้นกลุ่มเดียวกัน</h4>
            <Compare result={result} />
          </>
        ) : (
          // In the chat the prices are one line; the bars and how they are worked out are on the full page.
          <p className="tn-price-line">
            {market.bars.map((bar) => (
              <span key={bar.key} className="tn-ph">
                {bar.label} <span className="tn-compare-num">{signedPct(bar.pct)}</span>
              </span>
            ))}{" "}
            <span className="tn-ph">เป็นการเทียบ ไม่ได้บอกว่าราคาขยับเพราะอะไร</span>
          </p>
        )}
        {full ? (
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

      {full ? (
        <>
          <section data-part="news">
            <h4>ข่าว{words.during}</h4>
            <From sources={["news"]} how={`โค้ดเลือกข่าว${words.during} แล้วจับคู่กับบริษัทด้วยคำสำคัญ`} />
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

      {(!full && onOpenFull) || onHandoff ? (
        <footer className="tn-card-actions" data-part="more">
          {!full && onOpenFull ? (
            <button type="button" className="tn-btn tn-btn-ghost" onClick={onOpenFull}>
              <Maximize2 aria-hidden size={16} />
              เปิดดูเต็มในเว็บ
            </button>
          ) : null}
          {onHandoff ? (
            <button type="button" className="tn-btn tn-btn-ghost" onClick={onHandoff}>
              <UserRound aria-hidden size={16} />
              ขอคุยกับผู้แนะนำ
            </button>
          ) : null}
        </footer>
      ) : null}
    </article>
  );
}

/** What the consultant would see when the user asks to talk and agrees to send it. A preview: nothing is sent. */
export function HandoffPreview({ note, result, portfolio = [] }: { note: Note; result: CheckResult; portfolio?: PortfolioRow[] }) {
  const words = stageWords(note.stage);
  const fired = (result.triggers ?? []).filter((trigger) => trigger.state === "fired");
  const plan = planText(note.plan);
  const wrongIf = (note.alerts?.typed ?? "").trim();
  const beyond = result.ai?.brief?.not_recorded;
  // Announced results that changed against the same period a year earlier: a reason can stop
  // being true before the price moves, and the consultant should see it before calling.
  const changed = (result.fundamentals?.items ?? []).filter((item) => item.state === "down" || item.state === "loss");
  return (
    <figure className="tn-handoff">
      <figcaption>
        <span className="tn-pill tn-pill-flag">ภาพตัวอย่าง ยังไม่ได้ส่งจริง</span>
        จอที่ผู้แนะนำการลงทุนของ Trinity จะเห็น
      </figcaption>
      <dl>
        <dt>{note.stage === "watching" ? "ลูกค้ากำลังดู ยังไม่ได้ซื้อ" : "ลูกค้าถือ"}</dt>
        <dd>
          {note.ticker} {words.did} {thaiDate(note.bought_on)} ตอนนี้ราคา{movedPct(result.rule.change_pct)}
        </dd>
        {note.idea_from ? (
          <>
            <dt>ลูกค้าได้ไอเดียมาจาก</dt>
            <dd>
              {ideaText(note)}
              {note.idea_link ? ` (${note.idea_link.site}: ${note.idea_link.title})` : ""}
            </dd>
          </>
        ) : null}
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
        {wrongIf ? (
          <>
            <dt>สิ่งที่ลูกค้าบอกว่าจะทำให้เหตุผลไม่จริง</dt>
            <dd>{wrongIf}</dd>
          </>
        ) : null}
        <dt>สัญญาณที่ลูกค้าตั้งไว้เองและเกิดขึ้นแล้ว</dt>
        <dd>
          {fired.length ? (
            <ul>
              {fired.map((trigger) => (
                <li key={trigger.key}>
                  {trigger.label}
                  {trigger.when ? ` (${thaiDate(trigger.when)})` : ""}
                </li>
              ))}
            </ul>
          ) : (
            "ยังไม่มีข้อไหนเกิดขึ้น"
          )}
        </dd>
        {result.fundamentals?.available ? (
          <>
            <dt>งบที่บริษัทประกาศ{words.during}</dt>
            <dd>
              {changed.length ? (
                <ul>
                  {changed.map((item) => (
                    <li key={`${item.period}-${item.announced}`}>
                      {item.period}: {item.text} (ประกาศ {thaiDate(item.announced)})
                    </li>
                  ))}
                </ul>
              ) : result.fundamentals.items.length ? (
                `ประกาศ ${result.fundamentals.items.length} งวด ไม่มีงวดที่กำไรลดลงเกิน ${result.fundamentals.threshold_pct ?? 20}% หรือขาดทุน`
              ) : (
                "ไม่มีงบที่ประกาศในช่วงนี้"
              )}
            </dd>
          </>
        ) : null}
        {beyond ? (
          <>
            <dt>เรื่องในข่าวที่ไม่อยู่ในเหตุผลของลูกค้า (AI อ่าน)</dt>
            <dd>{beyond}</dd>
          </>
        ) : null}
        {plan ? (
          <>
            <dt>แผนที่ลูกค้าตั้งไว้เอง</dt>
            <dd>{plan}</dd>
          </>
        ) : null}
        <dt>ลูกค้าขอคุยเมื่อ</dt>
        <dd>เปิดผลเช็กของวันที่ {thaiDate(result.period.end)} แล้วกดขอคุยเอง</dd>
        {portfolio.length ? (
          <>
            <dt className="tn-dl-wide">พอร์ตที่ลูกค้าส่งรูปมา</dt>
            <dd className="tn-dl-wide">
              <PortfolioList rows={portfolio} />
              <span className="tn-fine">
                <Phrases text={`${SAMPLE_NOTE} ของจริงอ่านจากบัญชีได้เมื่อลูกค้าผูกบัญชี`} />
              </span>
            </dd>
          </>
        ) : null}
      </dl>
      <p className="tn-fine">ผู้แนะนำการลงทุนเป็นคนให้คำแนะนำ ไทนี่ส่งให้แค่ข้อมูลที่ลูกค้ายอมให้ส่งในครั้งนี้ และไม่เสนอสินค้าใด</p>
    </figure>
  );
}
