import { useMemo } from "react";
import { ArrowRight, BellRing } from "lucide-react";
import { useLoad, useStored } from "../hooks";
import { isNote, thaiDate, tinyApi, type Note, type OverviewHolding, type Trigger } from "../tinyApi";
import { DataPill } from "./CheckCard";
import { latestRecords } from "./insight";
import { OUTLETS_KEY } from "./model";
import { Phrases } from "./Phrases";

/**
 * What a customer would receive once Tiny is tied to their Trinity account: one message each time a
 * signal they set happens. In this prototype nothing is sent. The page lists, from the stocks recorded
 * in this browser, the messages that would have gone out since each record, and the ones still waiting.
 */

interface Sent {
  holding: OverviewHolding;
  trigger: Trigger;
}

export function Alerts() {
  const [stored] = useStored<Note[]>("tiny.notes", []);
  const notes = useMemo(() => latestRecords(Array.isArray(stored) ? stored.filter(isNote) : []), [stored]);
  const [outlets] = useStored<string[] | null>(OUTLETS_KEY, null);
  const key = notes.map((note) => note.id).join("|");
  const [state] = useLoad(() => (notes.length ? tinyApi.overview(notes, outlets) : Promise.resolve(null)), [key, outlets?.join("|")]);
  const data = state.status === "ready" ? state.data : null;
  const holdings = data ? data.holdings.filter((h): h is OverviewHolding => !("error" in h)) : [];
  // Newest first: the message a person would have read last sits on top.
  const sent: Sent[] = holdings
    .flatMap((holding) => (holding.triggers ?? []).filter((t) => t.state === "fired" && t.when).map((trigger) => ({ holding, trigger })))
    .sort((a, b) => (b.trigger.when ?? "").localeCompare(a.trigger.when ?? ""));
  const waiting = holdings
    .map((holding) => ({ holding, left: (holding.triggers ?? []).filter((t) => t.state === "waiting") }))
    .filter((row) => row.left.length);
  const reasonsOf = (id: string) => notes.find((note) => note.id === id)?.reasons.map((reason) => reason.text).join(" กับ ") ?? "";

  return (
    <div className="tn-alerts">
      <section className="tn-panel tn-alerts-link" aria-label="ต่อกับบัญชี Trinity">
        <div className="tn-alerts-linkhead">
          <h2>ต่อกับบัญชี Trinity</h2>
          <span className="tn-pill tn-pill-flag">ตัวอย่าง ยังไม่ได้ต่อจริง</span>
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
        <>
          <section className="tn-panel" aria-label="ข้อความที่ไทนี่จะส่ง">
            <h2>ข้อความที่ไทนี่จะส่ง</h2>
            <p className="tn-fine tn-ov-asof">
              <Phrases
                text={
                  sent.length
                    ? `ถ้าต่อไว้ตั้งแต่วันที่จด ไทนี่จะทักคุณแล้ว ${sent.length} ครั้ง จากหุ้น ${new Set(sent.map((row) => row.holding.ticker)).size} ตัว`
                    : "ยังไม่มีสัญญาณไหนเกิด ไทนี่ยังไม่ต้องทักคุณ"
                }
              />{" "}
              <DataPill mode={data.data_mode} />
            </p>
            {sent.length ? (
              <ol className="tn-alerts-feed">
                {sent.map(({ holding, trigger }) => (
                  <li key={`${holding.id}-${trigger.key}`} className="tn-alerts-msg">
                    <span className="tn-alerts-icon" aria-hidden>
                      <BellRing size={16} />
                    </span>
                    <div>
                      <p className="tn-alerts-when">{thaiDate(trigger.when!)}</p>
                      <p>
                        <b>{holding.ticker}</b> <Phrases text={trigger.label} />
                      </p>
                      {reasonsOf(holding.id) ? (
                        <p className="tn-fine">
                          <Phrases text={`เหตุผลที่คุณจดไว้: ${reasonsOf(holding.id)} ยังจริงอยู่ไหม`} />
                        </p>
                      ) : null}
                      <a className="tn-link" href="#/notes">
                        เปิดดูกับไทนี่
                        <ArrowRight aria-hidden size={14} />
                      </a>
                    </div>
                  </li>
                ))}
              </ol>
            ) : null}
          </section>

          {waiting.length ? (
            <section className="tn-panel" aria-label="สัญญาณที่ยังรอดูอยู่">
              <h2>ยังรอดูอยู่</h2>
              <ul className="tn-ov-reasons">
                {waiting.map(({ holding, left }) => (
                  <li key={holding.id}>
                    <b>{holding.ticker}</b>
                    <span>{left.map((t) => t.label).join(" / ")}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
