import { useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Plus, RefreshCw, Trash2 } from "lucide-react";
import { api } from "../api";
import { useLoad, useStored } from "../hooks";
import { StockLogo } from "../pages/shared";
import {
  checkProblem,
  signedPct,
  stageWords,
  thaiDate,
  tinyApi,
  type AiAsk,
  type CheckResult,
  type Demo,
  type Note,
  type Overview as OverviewData,
  type OverviewHolding,
} from "../tinyApi";
import { CheckCard, DataPill, SourceLink, Triggers } from "./CheckCard";
import { latestRecords, moneyWithReasons, portfolioRows, sameRecord, sharedReasons } from "./insight";
import { OUTLETS_KEY, type Portfolio, PORTFOLIO_KEY } from "./model";
import { Phrases } from "./Phrases";
import { PortfolioList, SAMPLE_NOTE } from "./Portfolio";

/**
 * The dashboard of everything the user recorded: each stock since its purchase, next to the
 * market and its sector, the level the user set, the state of each reason, and the news
 * tied to the company. Code only; the AI reading is asked for on a full check, one at a time.
 */

const pct = (value: number) => signedPct(value);

/**
 * One holding is one stock bought on one day. Recording it again (easy to do while trying the
 * chat, even with other reasons) does not make a second holding: the newest record stands for it.
 */

/** A step for the chart's horizontal lines that gives a handful of them over the range. */
function tickStep(span: number): number {
  return [5, 10, 20, 25, 50, 100].find((step) => span / step <= 5) ?? 200;
}

/** The stock, its sector and the market since the purchase, with the level the user set. */
function MoveChart({ holding }: { holding: OverviewHolding }) {
  const { series, threshold, crossed_on: crossedOn } = holding;
  const W = 640, H = 250, L = 46, R = 14, T = 12, B = 26;
  const lines = [
    { key: "market", values: series.market },
    { key: "peers", values: series.peers },
    { key: "stock", values: series.stock },
  ].filter((line): line is { key: string; values: (number | null)[] } => !!line.values);
  const all = lines.flatMap((line) => line.values).filter((v): v is number => v != null);
  const low = Math.min(...all, -threshold, 0), high = Math.max(...all, 0);
  const step = tickStep(high - low);
  const min = Math.floor(low / step) * step, max = Math.ceil(high / step) * step || step;
  const n = series.days.length;
  const x = (i: number) => L + (i / Math.max(n - 1, 1)) * (W - L - R);
  const y = (v: number) => T + ((max - v) / (max - min)) * (H - T - B);
  const path = (values: (number | null)[]) =>
    values.map((v, i) => (v == null ? "" : `${i === 0 || values[i - 1] == null ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join(" ");
  const ticks: number[] = [];
  for (let v = min; v <= max; v += step) ticks.push(v);
  const crossedAt = crossedOn ? series.days.findIndex((day) => day >= crossedOn) : -1;
  const mid = Math.floor((n - 1) / 2);
  return (
    <figure className="tn-ov-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`กราฟ ${holding.ticker} เทียบกับตลาดและหุ้นกลุ่มเดียวกัน ตั้งแต่${stageWords(holding.stage).day}`}>
        {ticks.map((v) => (
          <g key={v}>
            <line className={v === 0 ? "tn-ov-zero" : "tn-ov-grid"} x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
            <text className="tn-ov-tick" x={L - 6} y={y(v) + 4} textAnchor="end">
              {v > 0 ? "+" : ""}
              {v}%
            </text>
          </g>
        ))}
        <line className="tn-ov-level" x1={L} x2={W - R} y1={y(-threshold)} y2={y(-threshold)} />
        <text className="tn-ov-level-text" x={W - R} y={y(-threshold) - 5} textAnchor="end">
          ระดับที่คุณตั้ง ลง {threshold}%
        </text>
        {lines.map((line) => (
          <path key={line.key} className={`tn-ov-line is-${line.key}`} d={path(line.values)} />
        ))}
        {crossedAt >= 0 ? <circle className="tn-ov-cross" cx={x(crossedAt)} cy={y(series.stock[crossedAt])} r="4.5" /> : null}
        {[0, mid, n - 1].map((i, at) => (
          <text key={i} className="tn-ov-tick" x={x(i)} y={H - 6} textAnchor={at === 0 ? "start" : at === 2 ? "end" : "middle"}>
            {thaiDate(series.days[i])}
          </text>
        ))}
      </svg>
    </figure>
  );
}

/** One reason with the state of its evidence, in the same words as the result card. */
function ReasonState({ reason }: { reason: OverviewHolding["reasons"][number] }) {
  const tone = reason.status === "same" ? "ok" : reason.status === "changed" || reason.status === "review" ? "flag" : "quiet";
  return (
    <li>
      <span>{reason.text}</span>
      <span className={`tn-pill tn-pill-${tone}`}>{reason.status_label}</span>
    </li>
  );
}

function Detail({ holding, note, asOf, onRemove }: { holding: OverviewHolding; note: Note; asOf: string; onRemove: () => void }) {
  const [outlets] = useStored<string[] | null>(OUTLETS_KEY, null);
  const [full, setFull] = useState<{ status: "idle" | "loading" } | { status: "error"; problem: string } | { status: "ready"; result: CheckResult }>({
    status: "idle",
  });
  const others = holding.bars.slice(1);

  function check(ask?: AiAsk): Promise<void> {
    if (ask === undefined) setFull({ status: "loading" });
    return tinyApi.check(note, asOf, outlets, ask).then(
      (result) => setFull({ status: "ready", result }),
      (error: unknown) => {
        if (ask !== undefined) throw error;
        setFull({ status: "error", problem: checkProblem(error) });
      },
    );
  }

  return (
    <section className="tn-panel tn-ov-detail" aria-label={`รายละเอียดของ ${holding.ticker}`}>
      <header className="tn-ov-figure">
        <div className="tn-ov-who">
          <StockLogo ticker={holding.ticker} large />
          <div>
            <h2>{holding.ticker}</h2>
            <p className="tn-ov-label">
              {holding.stage === "watching" ? "ยังไม่ซื้อ กำลังดูอยู่ " : ""}ตั้งแต่{stageWords(holding.stage).day} {thaiDate(holding.period.start)} ถึง{" "}
              {thaiDate(holding.period.end)}
            </p>
          </div>
        </div>
        <p className={`tn-ov-big${holding.change_pct <= -0.05 ? " is-down" : holding.change_pct >= 0.05 ? " is-up" : ""}`}>{pct(holding.change_pct)}</p>
        <ul className="tn-ov-versus">
          {others.map((bar) => (
            <li key={bar.key}>
              <i className={`tn-ov-swatch is-${bar.key}`} aria-hidden />
              <span>{bar.label}</span>
              <b>{pct(bar.pct)}</b>
            </li>
          ))}
          <li>
            <i className="tn-ov-swatch is-stock" aria-hidden />
            <span>
              {holding.gaps[0].label} {holding.ticker}
            </span>
            <b>{holding.gaps[0].text}</b>
          </li>
        </ul>
      </header>

      <MoveChart holding={holding} />
      <p className="tn-fine">เป็นการเทียบว่าหุ้นขยับไปพร้อมกับตลาดและกลุ่มหรือไม่ ไม่ได้บอกว่าราคาขยับเพราะอะไร</p>

      <Triggers triggers={holding.triggers ?? []} />

      <dl className="tn-ov-tiles">
        <div>
          <dt>ระดับที่คุณตั้งไว้ ลง {holding.threshold}%</dt>
          <dd>{holding.crossed_on ? `ถึงครั้งแรก ${thaiDate(holding.crossed_on)}` : "ยังไม่เคยถึง"}</dd>
        </div>
        <div>
          <dt>ถือมาแล้ว</dt>
          <dd>{holding.days_held.toLocaleString("th-TH")} วัน</dd>
        </div>
        <div>
          <dt>ข่าวที่เกี่ยวกับธุรกิจ</dt>
          <dd>
            {holding.news.related} ข่าว เอ่ยชื่อบริษัท {holding.news.named} ข่าว
          </dd>
        </div>
      </dl>
      <a className="tn-link" href={`#/stock/${holding.ticker}`}>
        อ่านข่าวทั้งหมดของ {holding.ticker}
        <ArrowRight aria-hidden size={14} />
      </a>

      <div>
        <h3>เหตุผลที่จดไว้ กับข้อมูลล่าสุด</h3>
        {holding.reasons.length ? (
          <ul className="tn-ov-reasons">
            {holding.reasons.map((reason) => (
              <ReasonState key={reason.id} reason={reason} />
            ))}
          </ul>
        ) : (
          <p className="tn-fine">รายการนี้ไม่ได้จดเหตุผลไว้</p>
        )}
      </div>

      <div className="tn-row">
        <button type="button" className="tn-btn tn-btn-primary" disabled={full.status === "loading"} onClick={() => void check()}>
          {full.status === "loading" ? "กำลังเช็ก" : "เปิดผลเช็กเต็ม"}
          <ArrowRight aria-hidden size={16} />
        </button>
        <button type="button" className="tn-btn tn-btn-ghost" onClick={onRemove}>
          <Trash2 aria-hidden size={16} />
          ลบรายการนี้
        </button>
      </div>
      {full.status === "error" ? <p className="tn-fine">{full.problem}</p> : null}
      {full.status === "ready" ? (
        <div className="tn-note">
          <CheckCard note={note} result={full.result} onAskAi={(ask) => check(ask)} variant="full" />
        </div>
      ) : null}
    </section>
  );
}

/** The portfolio the user sent as a picture: what they hold, how the money is split, and which holdings have a reason. */
function PortfolioPanel({ portfolio, notes, onRemove }: { portfolio: Portfolio | null; notes: Note[]; onRemove: () => void }) {
  const held = portfolioRows(portfolio, notes);
  if (!held.length) return null;
  const covered = moneyWithReasons(held);
  return (
    <section className="tn-panel tn-ov-port" aria-label="พอร์ตที่คุณส่งรูปมา">
      <h2>พอร์ตที่คุณส่งรูปมา</h2>
      <div className="tn-port-split">
        <PortfolioList rows={held} />
        <div className="tn-stack">
          <p>
            <Phrases text={covered ? `เงิน ${covered}% ของพอร์ต อยู่ในหุ้นที่คุณจดเหตุผลไว้แล้ว` : "ยังไม่ได้จดเหตุผล ของหุ้นตัวไหนในพอร์ต"} />
          </p>
          <p className="tn-fine">
            <Phrases text="ตัวที่ยังไม่ได้จด" />{" "}
            <span className="tn-ph">
              จดได้ที่หน้า <a href="#/">ไทนี่</a>
            </span>
          </p>
          <p className="tn-fine">
            <span className="tn-pill tn-pill-flag">พอร์ตตัวอย่าง</span> <Phrases text={SAMPLE_NOTE} />
          </p>
          <p className="tn-fine">
            <button type="button" className="tn-linkbtn tn-linkbtn-first" onClick={onRemove}>
              ลบพอร์ตนี้ออกจากเครื่อง
            </button>
          </p>
        </div>
      </div>
    </section>
  );
}

export function Overview({ demo, notes: every, setNotes }: { demo: Demo; notes: Note[]; setNotes: (notes: Note[]) => void }) {
  const [portfolio, setPortfolio] = useStored<Portfolio | null>(PORTFOLIO_KEY, null);
  // Notes are kept newest first, so the first record of each stock and purchase day is the latest one.
  const notes = useMemo(() => {
    return latestRecords(every);
  }, [every]);
  const repeats = every.length - notes.length;
  const [outlets] = useStored<string[] | null>(OUTLETS_KEY, null);
  const [picked, setPicked] = useState<string | null>(null);
  const [stocksOpen, setStocksOpen] = useState(true);
  const detailRef = useRef<HTMLDivElement>(null);
  const [filling, setFilling] = useState(false);
  const key = notes.map((note) => note.id).join("|");
  const [refresh, setRefresh] = useState<{ busy: boolean; said: string }>({ busy: false, said: "" });
  const [state, reload] = useLoad<OverviewData | null>(() => (notes.length ? tinyApi.overview(notes, outlets) : Promise.resolve(null)), [key, outlets?.join("|")]);
  const data = state.status === "ready" ? state.data : null;
  const good = useMemo(() => (data ? data.holdings.filter((h): h is OverviewHolding => !("error" in h)) : []), [data]);
  const current = good.find((h) => h.id === picked) ?? good[0];
  const noteOf = (id: string) => notes.find((note) => note.id === id);

  /** Show the picked stock. Its detail sits below every card, so on a long list or a phone it would open out of sight: bring it into view. */
  function pick(id: string) {
    setPicked(id);
    requestAnimationFrame(() => {
      const box = detailRef.current;
      if (!box) return;
      const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      box.scrollIntoView?.({ behavior: still ? "auto" : "smooth", block: "start" });
      box.focus({ preventScroll: true });
    });
  }

  /** Pull the newest items from the news feeds, then recount. On the public site this is skipped when the feeds were checked recently. */
  async function pullNews() {
    setRefresh({ busy: true, said: "" });
    try {
      const got = await api.ingest();
      setRefresh({ busy: false, said: got.ingested > 0 ? `ได้ข่าวใหม่ ${got.ingested} ข่าว` : "ยังไม่มีข่าวใหม่" });
      reload();
    } catch {
      setRefresh({ busy: false, said: "ดึงข่าวไม่สำเร็จ ลองอีกครั้ง" });
    }
  }

  /** One click fills the dashboard with the demo stocks, each bought at the start of its steepest fall. */
  async function addSamples() {
    setFilling(true);
    try {
      const made = await Promise.all(
        demo.stocks.map(async (stock): Promise<Note> => {
          const { reasons } = await tinyApi.reasons(stock.ticker);
          const chosen = [reasons.find((r) => r.kind === "news"), reasons.find((r) => r.id === "dividend")].filter((r) => !!r);
          return {
            id: `${stock.ticker}-sample`,
            ticker: stock.ticker,
            name: stock.name,
            bought_on: stock.window.start,
            reasons: chosen.map((r) => ({ id: r.id, text: r.text, typed: false })),
            threshold: 15,
            created_at: new Date().toISOString(),
            seconds: 0,
          };
        }),
      );
      setNotes([...made, ...every.filter((note) => !made.some((m) => m.id === note.id))].slice(0, 30));
    } finally {
      setFilling(false);
    }
  }

  // The portfolio does not depend on any stock being recorded, so every state of this page shows it.
  const portfolioPanel = <PortfolioPanel portfolio={portfolio} notes={notes} onRemove={() => setPortfolio(null)} />;

  if (!notes.length) {
    return (
      <>
        {portfolioPanel}
        <div className="tn-panel tn-ov-empty">
          <h2>ยังไม่ได้จดหุ้นตัวไหน</h2>
          <p>หน้านี้จะรวมหุ้นทุกตัวที่จดไว้ให้ดูพร้อมกัน ว่าตั้งแต่ซื้อมาขยับเท่าไรเทียบกับตลาด ถึงระดับที่ตั้งไว้หรือยัง และมีข่าวอะไรที่เกี่ยวข้อง</p>
          <div className="tn-row">
            <a className="tn-btn tn-btn-primary" href="#/">
              ไปจดเหตุผลแรก
              <ArrowRight aria-hidden size={16} />
            </a>
            <button type="button" className="tn-btn tn-btn-ghost" disabled={filling} onClick={() => void addSamples()}>
              <Plus aria-hidden size={16} />
              {filling ? "กำลังใส่" : `ใส่หุ้นตัวอย่าง ${demo.stocks.length} ตัว`}
            </button>
          </div>
        </div>
      </>
    );
  }
  if (state.status === "loading") {
    return (
      <>
        {portfolioPanel}
        <p className="tn-hint">กำลังรวมข้อมูลของหุ้นที่จดไว้</p>
      </>
    );
  }
  if (!data) {
    return (
      <>
        {portfolioPanel}
        <p className="tn-panel">รวมข้อมูลไม่สำเร็จ ลองเปิดหน้านี้ใหม่อีกครั้ง</p>
      </>
    );
  }

  const failed = data.holdings.filter((h) => "error" in h);
  const shared = sharedReasons(notes);
  // A real row to explain the "ต่างตลาด" column with: the one being looked at.
  const marketBar = current?.bars.find((bar) => bar.key === "market");
  const marketGap = current?.gaps.find((gap) => gap.key === "market");
  const example = current && marketBar && marketGap ? { ticker: current.ticker, change_pct: current.change_pct, market: marketBar.pct, points: marketGap.points } : null;
  return (
    <div className="tn-ov">
      <dl className="tn-ov-kpis" aria-label="สรุปของหุ้นที่จดไว้">
        <div>
          <dd>{data.totals.holdings}</dd>
          <dt>หุ้นที่จดไว้</dt>
        </div>
        <div>
          <dd>{good.filter((h) => (h.triggers ?? []).some((trigger) => trigger.state === "fired")).length}</dd>
          <dt>ตัวที่มีสัญญาณที่ตั้งไว้เกิดขึ้นแล้ว</dt>
        </div>
        <div>
          <dd>{data.totals.changed_reasons}</dd>
          <dt>เหตุผลที่ข้อมูลต่างจากวันที่จด</dt>
        </div>
        <div>
          <dd>{data.totals.related_news.toLocaleString("th-TH")}</dd>
          <dt>ข่าวที่เกี่ยวกับธุรกิจของหุ้นที่จด</dt>
        </div>
      </dl>
      <p className="tn-fine tn-ov-asof">
        ข้อมูลถึง {thaiDate(data.as_of)} <DataPill mode={data.data_mode} /> {data.note}
      </p>
      {portfolioPanel}
      {shared.length ? (
        <section className="tn-panel tn-ov-shared" aria-label="เหตุผลที่หุ้นหลายตัวของคุณพึ่งร่วมกัน">
          <h2>เหตุผลที่หุ้นหลายตัวของคุณพึ่งร่วมกัน</h2>
          <ul>
            {shared.map((row) => (
              <li key={row.label}>
                <b>{row.label}</b> {row.count} ตัว: {row.tickers.join(" ")}
              </li>
            ))}
          </ul>
          <p className="tn-fine">ถ้าเหตุผลข้อเดียวไม่จริงขึ้นมา หุ้นทุกตัวในแถวนั้นถูกกระทบพร้อมกัน เป็นการนับจากสิ่งที่คุณจด ไม่ใช่คำแนะนำ</p>
        </section>
      ) : null}

      <section className="tn-panel tn-ov-list" aria-label="หุ้นที่จดไว้ทั้งหมด">
        <div className="tn-ov-listhead">
          <div>
            <h2>หุ้นที่จดไว้ทั้งหมด</h2>
            {stocksOpen ? <p className="tn-fine"><Phrases text="กดหุ้นตัวไหน กราฟ เหตุผล และข่าวของตัวนั้น จะขึ้นด้านล่าง" /></p> : null}
          </div>
          <div className="tn-ov-listactions">
            <a className="tn-link" href="#/">
              จดหุ้นเพิ่ม
              <ArrowRight aria-hidden size={14} />
            </a>
            <button
              type="button"
              className="tn-btn tn-btn-ghost tn-ov-collapse"
              aria-expanded={stocksOpen}
              aria-controls="tn-ov-stock-cards"
              onClick={() => setStocksOpen((open) => !open)}
            >
              {stocksOpen ? "ย่อ" : "ขยาย"}
              {stocksOpen ? <ArrowUp aria-hidden size={15} /> : <ArrowDown aria-hidden size={15} />}
            </button>
          </div>
        </div>
        {stocksOpen ? <div className="tn-ov-cards" id="tn-ov-stock-cards" role="group" aria-label="เลือกหุ้นที่ต้องการดู">
          {good.map((h) => {
            const peers = h.bars.find((bar) => bar.key === "peers");
            const market = h.bars.find((bar) => bar.key === "market");
            const gap = h.gaps.find((g) => g.key === "market");
            const triggers = h.triggers ?? [];
            const fired = triggers.filter((trigger) => trigger.state === "fired").length;
            return (
              <button
                key={h.id}
                type="button"
                className="tn-ov-stock"
                aria-pressed={h.id === current?.id}
                onClick={() => pick(h.id)}
              >
                <span className="tn-ov-stocktop">
                  <StockLogo ticker={h.ticker} />
                  <span className="tn-ov-name">
                    <b>{h.ticker}</b>
                    <span>{h.stage === "watching" ? "เริ่มดู" : "ซื้อ"} {thaiDate(h.bought_on)}</span>
                  </span>
                  <strong className={`tn-ov-stockchange${h.change_pct < 0 ? " is-down" : h.change_pct > 0 ? " is-up" : ""}`}>{pct(h.change_pct)}</strong>
                </span>
                <span className="tn-ov-stockstats">
                  <span>กลุ่ม <b>{peers ? pct(peers.pct) : "ไม่มี"}</b></span>
                  <span>ตลาด <b>{market ? pct(market.pct) : "ไม่มี"}</b></span>
                  <span>ต่างตลาด <b>{gap ? `${gap.points > 0 ? "+" : ""}${gap.points.toFixed(1)} จุด` : "ไม่มี"}</b></span>
                  <span aria-label={`สัญญาณที่ตั้งไว้ เกิดแล้ว ${fired} จาก ${triggers.length} ข้อ`}>สัญญาณเกิด <b>{fired} จาก {triggers.length}</b></span>
                  <span>ข่าว <b>{h.news.related}</b></span>
                </span>
              </button>
            );
          })}
        </div> : null}
        {stocksOpen && repeats ? <p className="tn-fine">หุ้นตัวเดียวกันที่ซื้อวันเดียวกันนับเป็นรายการเดียว ใช้รายการที่จดล่าสุด จึงซ่อนไว้ {repeats} รายการ</p> : null}
        {stocksOpen && example ? (
          <p className="tn-fine">
            <b>ต่างตลาด</b> คือหุ้นนี้ลบด้วยตลาดในช่วงเดียวกัน เช่น {example.ticker} ได้ {pct(example.change_pct)} ส่วนตลาดได้ {pct(example.market)} จึงต่างกัน{" "}
            {example.points > 0 ? "+" : ""}{example.points.toFixed(1)} จุด แปลว่า{example.points < 0 ? "หุ้นนี้ทำได้แย่กว่าตลาด" : "หุ้นนี้ทำได้ดีกว่าตลาด"} ตลาดในที่นี้คือหุ้นทุกตัวในไฟล์ราคารวมกัน ไม่ใช่ดัชนี SET
          </p>
        ) : null}
        {stocksOpen && failed.length ? <p className="tn-fine">รวมไม่ได้ {failed.length} รายการ: {failed.map((h) => `${h.ticker} (${"error" in h ? h.error : ""})`).join(" ")}</p> : null}
      </section>

      {current && noteOf(current.id) ? (
        <div ref={detailRef} tabIndex={-1} className="tn-ov-detailbox">
        <Detail
          key={current.id}
          holding={current}
          note={noteOf(current.id)!}
          asOf={data.as_of}
          onRemove={() => {
            const gone = sameRecord(noteOf(current.id)!);
            setNotes(every.filter((note) => sameRecord(note) !== gone));
          }}
        />
        </div>
      ) : null}

      <section className="tn-panel">
        <header className="tn-ov-newshead">
          <h2>ข่าวล่าสุดที่เกี่ยวกับหุ้นที่จดไว้</h2>
          <button type="button" className="tn-btn tn-btn-ghost" disabled={refresh.busy} onClick={() => void pullNews()}>
            <RefreshCw aria-hidden size={15} />
            {refresh.busy ? "กำลังดึงข่าว" : "ดึงข่าวล่าสุด"}
          </button>
          {refresh.said ? (
            <span className="tn-fine" role="status">
              {refresh.said}
            </span>
          ) : null}
        </header>
        {data.feed.length ? (
          <ul className="tn-ov-feed">
            {data.feed.map((item) => (
              <li key={item.id}>
                <SourceLink title={item.title} url={item.url} />
                <span>
                  {item.source} {thaiDate(item.published)}
                </span>
                <span className="tn-ov-tags">
                  {item.tickers.map((ticker) => (
                    <button key={ticker} type="button" onClick={() => setPicked(good.find((h) => h.ticker === ticker)?.id ?? null)}>
                      {ticker}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="tn-fine">ยังไม่มีข่าวที่จับคู่กับหุ้นที่จดไว้ในช่วงที่ถือ</p>
        )}
        <p className="tn-fine">
          จับคู่ข่าวกับบริษัทด้วยคำสำคัญ ยังไม่ได้ใช้ AI <a href="#/how">เลือกแหล่งข่าว</a>
        </p>
      </section>
    </div>
  );
}
