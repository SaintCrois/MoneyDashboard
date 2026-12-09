import { useMemo } from "react";
import { ArrowRight, BellRing, Newspaper, Zap } from "lucide-react";
import { useLoad, useStored } from "../hooks";
import { safeUrl } from "../api";
import { isNote, thaiDate, tinyApi, type Note, type OverviewHolding } from "../tinyApi";
import { DataPill } from "./CheckCard";
import { latestRecords } from "./insight";
import { OUTLETS_KEY } from "./model";
import { Phrases } from "./Phrases";

/**
 * What a customer would receive once Tiny is tied to their Trinity account, in the plan they pick.
 *
 * Three plans (free for everyone, and two for Trinity customers) decide how often news is
 * summed up; the signals a person set (a fall to their level, a rise, a date) go out at once in
 * every plan. A customer with a consultant can also let the consultant see the same messages.
 * In this prototype nothing is sent: the page rebuilds, from the stocks recorded in this browser,
 * the messages each plan would have sent since each record.
 */

export type AlertPlan = "weekly" | "daily" | "instant";
export const ALERT_PLAN_KEY = "tiny.alertPlan";
export const ALERT_SHARE_KEY = "tiny.alertShare";

export const PLANS: { key: AlertPlan; label: string; tier: string; free: boolean; text: string }[] = [
  { key: "weekly", label: "สรุปรายสัปดาห์", tier: "ฟรี", free: true, text: "สัปดาห์ละครั้ง เฉพาะสัปดาห์ที่มีข่าวเกี่ยวกับหุ้นที่คุณจด" },
  { key: "daily", label: "สรุปรายวัน", tier: "ลูกค้า Trinity", free: false, text: "วันละไม่เกินหนึ่งครั้ง เฉพาะวันที่มีข่าวเกี่ยวกับหุ้นที่คุณจด" },
  {
    key: "instant",
    label: "สรุปรายวัน และเตือนทันที",
    tier: "ลูกค้า Trinity",
    free: false,
    text: "ข่าวที่เอ่ยชื่อบริษัทตรง ๆ ส่งทันทีไม่ต้องรอสรุป ของจริงให้ AI อ่านก่อน แล้วส่งทันทีเฉพาะข่าวที่ขัดกับเหตุผลของคุณ",
  },
];

export interface AlertMsg {
  kind: "signal" | "digest" | "instant";
  /** The day the message would go out. */
  when: string;
  title: string;
  sub?: string;
  links?: { title: string; url: string }[];
}

/** Monday of the week a day falls in, as an ISO date. */
export function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/**
 * Every message a plan would have sent for these holdings, newest first. Signals are the same in
 * every plan; news is summed up per week or per day, and the instant plan also sends each item that
 * names the company. A stock recorded twice counts its news once.
 */
export function alertMessages(holdings: OverviewHolding[], plan: AlertPlan, reasonsOf: (id: string) => string): AlertMsg[] {
  const out: AlertMsg[] = [];
  for (const holding of holdings) {
    for (const trigger of holding.triggers ?? []) {
      // News is covered by the summaries below, so the one-off "news appeared" signal is left out here.
      if (trigger.state !== "fired" || !trigger.when || trigger.key === "news") continue;
      const why = reasonsOf(holding.id);
      out.push({ kind: "signal", when: trigger.when, title: `${holding.ticker} ${trigger.label}`, sub: why ? `เหตุผลที่คุณจดไว้: ${why} ยังจริงอยู่ไหม` : undefined });
    }
  }
  // One count per stock and day, so a stock recorded on two purchase days is not counted twice.
  const perDay = new Map<string, Map<string, { count: number; items: NonNullable<OverviewHolding["news_days"]>[number]["items"] }>>();
  for (const holding of holdings) {
    for (const entry of holding.news_days ?? []) {
      const day = perDay.get(entry.day) ?? new Map();
      const known = day.get(holding.ticker);
      if (!known || known.count < entry.count) day.set(holding.ticker, { count: entry.count, items: entry.items });
      perDay.set(entry.day, day);
    }
  }
  const buckets = new Map<string, { count: number; tickers: Map<string, number>; links: { title: string; url: string }[] }>();
  for (const [day, stocks] of perDay) {
    const key = plan === "weekly" ? weekStart(day) : day;
    const bucket = buckets.get(key) ?? { count: 0, tickers: new Map<string, number>(), links: [] as { title: string; url: string }[] };
    for (const [ticker, { count, items }] of stocks) {
      bucket.count += count;
      bucket.tickers.set(ticker, (bucket.tickers.get(ticker) ?? 0) + count);
      for (const item of items) {
        const href = safeUrl(item.url);
        if (href && bucket.links.length < 2) bucket.links.push({ title: `${ticker}: ${item.title}`, url: href });
        if (plan === "instant" && item.named) {
          out.push({ kind: "instant", when: day, title: `${ticker}: ${item.title}`, sub: "ข่าวนี้เอ่ยชื่อบริษัทตรง ๆ ลองดูว่าเหตุผลที่คุณจดไว้ยังจริงอยู่ไหม", links: href ? [{ title: item.source, url: href }] : [] });
        }
      }
    }
    buckets.set(key, bucket);
  }
  for (const [key, bucket] of buckets) {
    const split = [...bucket.tickers].sort((a, b) => b[1] - a[1]).map(([ticker, count]) => `${ticker} ${count} ชิ้น`).join(" ");
    out.push({
      kind: "digest",
      when: key,
      title: plan === "weekly" ? `สรุปสัปดาห์: ข่าวที่เกี่ยวกับหุ้นที่คุณจด ${bucket.count} ชิ้น` : `สรุปวันนี้: ข่าวที่เกี่ยวกับหุ้นที่คุณจด ${bucket.count} ชิ้น`,
      sub: split,
      links: bucket.links,
    });
  }
  return out.sort((a, b) => b.when.localeCompare(a.when) || a.kind.localeCompare(b.kind));
}

/** Who the demo is being shown as. The real product would know this from the person's account. */
export type DemoRole = "free" | "customer" | "advised";
export const DEMO_ROLE_KEY = "tiny.demoRole";
export const ROLES: { key: DemoRole; label: string }[] = [
  { key: "free", label: "ผู้ใช้ฟรี" },
  { key: "customer", label: "ลูกค้า Trinity" },
  { key: "advised", label: "ลูกค้าที่มีผู้แนะนำ" },
];

const SHOWN = 15;
const ICON = { signal: BellRing, digest: Newspaper, instant: Zap };

export function Alerts() {
  const [stored] = useStored<Note[]>("tiny.notes", []);
  const notes = useMemo(() => latestRecords(Array.isArray(stored) ? stored.filter(isNote) : []), [stored]);
  const [outlets] = useStored<string[] | null>(OUTLETS_KEY, null);
  const [roleStored, setRole] = useStored<DemoRole>(DEMO_ROLE_KEY, "free");
  const role: DemoRole = ROLES.some((r) => r.key === roleStored) ? roleStored : "free";
  const customer = role !== "free";
  const [planStored, setPlan] = useStored<AlertPlan>(ALERT_PLAN_KEY, "weekly");
  // A free user is on the weekly plan whatever was picked while shown as a customer.
  const plan: AlertPlan = customer && PLANS.some((p) => p.key === planStored) ? planStored : "weekly";
  const [shareStored, setShare] = useStored<boolean>(ALERT_SHARE_KEY, false);
  const share = role === "advised" && shareStored === true;
  const key = notes.map((note) => note.id).join("|");
  const [state] = useLoad(() => (notes.length ? tinyApi.overview(notes, outlets) : Promise.resolve(null)), [key, outlets?.join("|")]);
  const data = state.status === "ready" ? state.data : null;
  const holdings = useMemo(() => (data ? data.holdings.filter((h): h is OverviewHolding => !("error" in h)) : []), [data]);
  const reasonsOf = (id: string) => notes.find((note) => note.id === id)?.reasons.map((reason) => reason.text).join(" กับ ") ?? "";
  const counts = useMemo(
    () => Object.fromEntries(PLANS.map((p) => [p.key, alertMessages(holdings, p.key, () => "").length])) as Record<AlertPlan, number>,
    [holdings],
  );
  const messages = alertMessages(holdings, plan, reasonsOf);

  return (
    <div className="tn-alerts">
      <div className="tn-role" role="group" aria-label="ดูหน้านี้ในฐานะ">
        <span className="tn-fine">ดูในฐานะ</span>
        <div className="tn-chips">
          {ROLES.map((r) => (
            <button key={r.key} type="button" className="tn-chip" aria-pressed={role === r.key} onClick={() => setRole(r.key)}>
              {r.label}
            </button>
          ))}
        </div>
        <span className="tn-fine">
          <Phrases text="สลับเพื่อเดโม ของจริงไทนี่รู้เองจากบัญชีของคุณ" />
        </span>
      </div>

      <section className="tn-panel tn-alerts-link" aria-label="ต่อกับบัญชี Trinity">
        <div className="tn-alerts-linkhead">
          <h2>ต่อกับบัญชี Trinity</h2>
          <span className="tn-pill tn-pill-flag">{customer ? "ต่อแล้ว (ตัวอย่าง)" : "ยังไม่ได้ต่อ (ตัวอย่าง)"}</span>
        </div>
        <ul className="tn-limits">
          <li>
            <Phrases text="ไทนี่เห็นหุ้นที่คุณถืออยู่ คุณบอกแค่ว่าซื้อเพราะอะไร ไม่ต้องพิมพ์ชื่อหุ้นเอง" />
          </li>
          <li>
            <Phrases text="ซื้อเสร็จใน Streaming ไทนี่ทักถามเหตุผลทันที ตอนที่ยังจำได้ดี ถ้าเป็นหุ้นที่เคยจดไว้ จะถามว่าเหตุผลเดิมยังอยู่ไหม" />
          </li>
          <li>
            <Phrases text="สัญญาณที่คุณตั้งไว้เกิดเมื่อไร ไทนี่ส่งข้อความทาง LINE ของ Trinity พากลับมาดูว่าเหตุผลยังจริงอยู่ไหม" />
          </li>
        </ul>
        <p className="tn-fine">
          <Phrases text="ต่อเมื่อคุณยินยอมเท่านั้น ไทนี่ไม่ส่งคำสั่งซื้อขาย และไม่แนะนำให้ซื้อ ขาย หรือถือ" />
        </p>
      </section>

      <section className="tn-panel" aria-label="อยากให้ไทนี่ทักบ่อยแค่ไหน">
        <h2>อยากให้ไทนี่ทักบ่อยแค่ไหน</h2>
        <fieldset className="tn-plans">
          <legend className="tn-fine">
            <Phrases text="สัญญาณที่คุณตั้งไว้ เช่น ราคาลงถึงระดับ ส่งทันทีในทุกแบบ" />
          </legend>
          {PLANS.map((p) => (
            <label key={p.key} className="tn-plan" data-picked={plan === p.key || undefined} data-locked={(!p.free && !customer) || undefined}>
              <input type="radio" name="tn-plan" value={p.key} checked={plan === p.key} disabled={!p.free && !customer} onChange={() => setPlan(p.key)} />
              <span className="tn-plan-body">
                <span className="tn-plan-head">
                  <b>{p.label}</b>
                  <span className={`tn-pill ${p.free ? "tn-pill-ok" : "tn-pill-flag"}`}>{p.tier}</span>
                </span>
                <span className="tn-fine">
                  <Phrases text={p.text} />
                </span>
                {data ? <span className="tn-plan-count">ตั้งแต่วันที่จด จะได้ข้อความ {counts[p.key].toLocaleString("th-TH")} ครั้ง</span> : null}
                {!p.free && !customer ? <span className="tn-fine">ต่อบัญชี Trinity เพื่อใช้แบบนี้</span> : null}
              </span>
            </label>
          ))}
        </fieldset>
        <label className="tn-plan tn-plan-share" data-picked={share || undefined} data-locked={role !== "advised" || undefined}>
          <input type="checkbox" checked={share} disabled={role !== "advised"} onChange={(e) => setShare(e.target.checked)} />
          <span className="tn-plan-body">
            <span className="tn-plan-head">
              <b>ให้ผู้แนะนำของคุณเห็นข้อความเหล่านี้ด้วย</b>
              <span className="tn-pill tn-pill-flag">ลูกค้าที่มีผู้แนะนำ</span>
            </span>
            <span className="tn-fine">
              <Phrases text="ผู้แนะนำเห็นข้อความเดียวกับคุณ แล้วทักมาเพื่อคุยได้ คุณปิดได้ทุกเมื่อ ไทนี่ไม่ส่งคำสั่งซื้อขาย และไม่แนะนำให้ซื้อ ขาย หรือถือ" />
            </span>
            {role !== "advised" ? <span className="tn-fine">ใช้ได้เมื่อมีผู้แนะนำของ Trinity ดูแลบัญชี</span> : null}
          </span>
        </label>
      </section>

      {!notes.length ? (
        <section className="tn-panel">
          <h2>ยังไม่มีอะไรให้แจ้งเตือน</h2>
          <p>
            <Phrases text="จดหุ้นสักตัวกับไทนี่ก่อน แล้วตั้งว่าเรื่องไหนที่อยากให้ทัก" />
          </p>
          <a className="tn-link" href="#/">
            ไปจดเหตุผลแรก
            <ArrowRight aria-hidden size={14} />
          </a>
        </section>
      ) : state.status === "loading" ? (
        <p className="tn-hint">กำลังดูว่าสัญญาณไหนเกิดแล้วบ้าง</p>
      ) : !data ? (
        <p className="tn-panel">ดูสัญญาณไม่สำเร็จ ลองเปิดหน้านี้ใหม่อีกครั้ง</p>
      ) : (
        <section className="tn-panel" aria-label="ข้อความที่ไทนี่จะส่ง">
          <h2>ข้อความที่ไทนี่จะส่ง</h2>
          <p className="tn-fine tn-ov-asof">
            <Phrases
              text={
                messages.length
                  ? `แบบ${PLANS.find((p) => p.key === plan)!.label} ถ้าต่อไว้ตั้งแต่วันที่จด ไทนี่จะทักคุณแล้ว ${messages.length} ครั้ง`
                  : "ยังไม่มีสัญญาณหรือข่าวไหน ไทนี่ยังไม่ต้องทักคุณ"
              }
            />{" "}
            <DataPill mode={data.data_mode} />
          </p>
          {messages.length ? (
            <ol className="tn-alerts-feed">
              {messages.slice(0, SHOWN).map((msg, index) => {
                const Icon = ICON[msg.kind];
                return (
                  <li key={`${msg.kind}-${msg.when}-${index}`} className="tn-alerts-msg" data-kind={msg.kind}>
                    <span className="tn-alerts-icon" aria-hidden>
                      <Icon size={16} />
                    </span>
                    <div>
                      <p className="tn-alerts-when">
                        {msg.kind === "digest" && plan === "weekly" ? `สัปดาห์ที่เริ่ม ${thaiDate(msg.when)}` : thaiDate(msg.when)}
                        {msg.kind === "instant" ? " เตือนทันที" : msg.kind === "signal" ? " สัญญาณที่คุณตั้งไว้" : ""}
                        {share ? <span className="tn-pill tn-pill-quiet">ผู้แนะนำเห็นด้วย</span> : null}
                      </p>
                      <p>
                        <Phrases text={msg.title} />
                      </p>
                      {msg.sub ? (
                        <p className="tn-fine">
                          <Phrases text={msg.sub} />
                        </p>
                      ) : null}
                      {msg.links?.map((link) => (
                        <a key={link.url + link.title} className="tn-link" href={link.url} target="_blank" rel="noopener noreferrer">
                          {link.title}
                        </a>
                      ))}
                      {msg.kind === "signal" ? (
                        <a className="tn-link" href="#/notes">
                          เปิดดูกับไทนี่
                          <ArrowRight aria-hidden size={14} />
                        </a>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : null}
          {messages.length > SHOWN ? <p className="tn-fine">และอีก {(messages.length - SHOWN).toLocaleString("th-TH")} ข้อความก่อนหน้านี้</p> : null}
        </section>
      )}
    </div>
  );
}
