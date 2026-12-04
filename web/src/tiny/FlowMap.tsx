import { useState, type ReactNode } from "react";
import { Layers, LineChart, Newspaper, NotebookPen } from "lucide-react";
import { thaiDate, type Inventory, type TraceStep } from "../tinyApi";
import { type CardPart, PIPELINE, type SourceKey, SOURCE_LABEL, SOURCE_ORDER, STEP_FEEDS, STEP_READS } from "./model";

/**
 * The picture of one check: the four sources on the left, the seven steps on the
 * right, and a line from each source to every step that reads it.
 *
 * Rows have a fixed height, so the lines are drawn from row numbers alone and
 * need no measuring. Pointing at a source lights the steps it feeds; pointing at
 * a step lights the sources it reads.
 */

const ICON: Record<SourceKey, ReactNode> = {
  prices: <LineChart aria-hidden size={15} />,
  sectors: <Layers aria-hidden size={15} />,
  note: <NotebookPen aria-hidden size={15} />,
  news: <Newspaper aria-hidden size={15} />,
};

/** A dot in the colour of one source. The same dot marks that source on the result card. */
export function SourceDot({ source }: { source: SourceKey }) {
  return <i className="tn-src-dot" data-source={source} aria-hidden />;
}

/** "ที่มา" line under a part of the result card: which sources it came from and who worked it out. */
export function From({ sources, how }: { sources: SourceKey[]; how: string }) {
  return (
    <p className="tn-from">
      <b>ที่มา</b>
      {sources.map((source) => (
        <span key={source} className="tn-from-src">
          <SourceDot source={source} />
          {SOURCE_LABEL[source]}
        </span>
      ))}
      <span className="tn-from-how">{how}</span>
    </p>
  );
}

type Active = { source: SourceKey } | { step: number } | null;

export function FlowMap({
  inventory,
  noteLines,
  trace,
  hasGroup = true,
  aiOn,
  aiUsed = false,
  waiting,
  wide = false,
  aiText,
  newsLink,
  onShow,
}: {
  inventory: Inventory | null;
  /** What the user recorded, in one or two short lines. Empty while nothing is recorded yet. */
  noteLines: string[];
  trace: TraceStep[] | null;
  /** False when this stock has no sector list, so step 2 does not read one. */
  hasGroup?: boolean;
  aiOn: boolean;
  /** True when a model's reading was shown in this check. Only then is the AI step marked. */
  aiUsed?: boolean;
  /** Shown on a step that has not run yet. */
  waiting: string;
  /** The roomy version for the system page: each step also says what it does. */
  wide?: boolean;
  /** What the AI step does on this server right now; replaces the fixed description in the roomy version. */
  aiText?: string;
  newsLink?: ReactNode;
  /** Called with the part of the result card a step feeds, when the step is pressed. */
  onShow?: (part: CardPart) => void;
}) {
  const [active, setActive] = useState<Active>(null);
  const reads = STEP_READS.map((list, index) => (index === 1 && !hasGroup ? list.filter((s) => s !== "sectors") : list));
  const sources = inventory?.sources;

  const days = (first: string | null, last: string | null) => (first && last ? `${thaiDate(first)} ถึง ${thaiDate(last)}` : "");
  const lines: Record<SourceKey, string[]> = {
    prices: sources ? [`${sources.prices.stocks} หุ้น`, sources.prices.mode === "mock" ? "ราคาจำลองสำหรับเดโม" : "ราคาจริง ใช้ในทีมเท่านั้น"] : ["กำลังนับ"],
    sectors: sources ? [`รายชื่อหุ้น ${sources.sectors.sectors.length} หมวด`, "จากเว็บ SET"] : ["กำลังนับ"],
    note: noteLines.length ? noteLines : ["รอผู้ใช้จดในแชต"],
    news: sources ? [`${sources.news.articles} ข่าว จาก ${sources.news.outlets} สำนัก`] : ["กำลังนับ"],
  };
  if (wide && sources) {
    // The roomy version has space to say what each source covers and where it came from.
    lines.prices.push(days(sources.prices.first_day, sources.prices.last_day), "ราคาปิดรายวัน มูลค่าตลาด P/E และอัตราปันผล");
    lines.sectors.push(sources.sectors.read_on ? `อ่านเมื่อ ${thaiDate(sources.sectors.read_on)}` : "", "ใช้หาหุ้นตัวอื่นในกลุ่มเดียวกัน");
    lines.news.push(days(sources.news.first_day, sources.news.last_day), "ดึงจาก RSS ของแต่ละสำนัก และข่าวที่ทีมเก็บด้วยมือ");
  }

  const sourceOn = (key: SourceKey) => !active || ("source" in active ? active.source === key : reads[active.step].includes(key));
  const stepOn = (index: number) => !active || ("step" in active ? active.step === index : reads[index].includes(active.source));
  const linkOn = (key: SourceKey, index: number) => !!active && ("source" in active ? active.source === key : active.step === index);

  return (
    <div className={`tn-fm${wide ? " is-wide" : ""}${trace ? "" : " is-waiting"}`} onMouseLeave={() => setActive(null)}>
      <ul className="tn-fm-sources" aria-label="แหล่งข้อมูล">
        {SOURCE_ORDER.map((key) => (
          <li
            key={key}
            data-source={key}
            className={sourceOn(key) ? undefined : "is-dim"}
            tabIndex={0}
            onMouseEnter={() => setActive({ source: key })}
            onFocus={() => setActive({ source: key })}
            onBlur={() => setActive(null)}
          >
            <strong>
              {ICON[key]}
              {SOURCE_LABEL[key]}
            </strong>
            {lines[key].filter(Boolean).map((line) => (
              <span key={line}>{line}</span>
            ))}
            {key === "news" && newsLink ? newsLink : null}
          </li>
        ))}
      </ul>

      <svg className="tn-fm-lines" viewBox="0 0 100 700" preserveAspectRatio="none" aria-hidden>
        {reads.flatMap((list, index) =>
          list.map((key) => {
            const from = (SOURCE_ORDER.indexOf(key) + 0.5) * (700 / SOURCE_ORDER.length);
            const to = index * 100 + 50;
            const on = linkOn(key, index);
            return (
              <path
                key={`${key}-${index}`}
                d={`M0,${from} C55,${from} 45,${to} 100,${to}`}
                data-source={key}
                className={on ? "is-on" : active ? "is-dim" : undefined}
              />
            );
          }),
        )}
      </svg>

      <ol className="tn-fm-steps" aria-label="เจ็ดขั้นของการเช็ก">
        {PIPELINE.map(([name, text], index) => {
          const done = trace?.[index];
          const isAi = index === PIPELINE.length - 1;
          const output = isAi && !aiOn ? "AI ยังไม่ต่อ" : done ? (typeof done.output === "string" ? done.output : `เทียบแล้ว ${done.output.length} ข้อ`) : waiting;
          const from = reads[index].map((key) => SOURCE_LABEL[key]).join(" กับ ");
          const body = (
            <>
              <span className="tn-trace-n">{index + 1}</span>
              <span className="tn-fm-name">
                {name}
                {isAi ? <span className="tn-pill tn-pill-flag">AI</span> : null}
              </span>
              {wide ? <span className="tn-fm-text">{isAi && aiText ? aiText : text}</span> : null}
              <span className="tn-fm-out" title={output}>
                {reads[index].map((key) => (
                  <SourceDot key={key} source={key} />
                ))}
                {output}
              </span>
            </>
          );
          const state = `${stepOn(index) ? "" : "is-dim "}${done ? (isAi ? (aiUsed ? "is-ai" : "is-skip") : "is-done") : "is-wait"}`;
          const handlers = {
            onMouseEnter: () => setActive({ step: index }),
            onFocus: () => setActive({ step: index }),
            onBlur: () => setActive(null),
          };
          return (
            <li key={name} className={state}>
              {onShow && done ? (
                <button type="button" aria-label={`ขั้น ${index + 1} ${name} อ่านจาก ${from} ได้ผล ${output} กดเพื่อดูส่วนนี้บนการ์ด`} onClick={() => onShow(STEP_FEEDS[index])} {...handlers}>
                  {body}
                </button>
              ) : (
                <div tabIndex={0} aria-label={`ขั้น ${index + 1} ${name} อ่านจาก ${from} ${output}`} {...handlers}>
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
