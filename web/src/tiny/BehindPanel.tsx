import { ArrowRight } from "lucide-react";
import { useStored } from "../hooks";
import { thaiDate, type Inventory } from "../tinyApi";
import { FlowMap } from "./FlowMap";
import { BEHIND_NOW, type Behind, type Call, type CardPart, OUTLETS_KEY } from "./model";

/** Behind the scenes: the data the system reads and what it did for the current check. */

export function dayRange(first: string | null, last: string | null) {
  return first && last ? `${thaiDate(first)} ถึง ${thaiDate(last)}` : "ยังไม่มีข้อมูล";
}

export function BehindPanel({
  inventory,
  behind,
  calls,
  onShow,
}: {
  inventory: Inventory | null;
  behind: Behind;
  calls: Call[];
  /** Brings one part of the latest result card into view. */
  onShow?: (part: CardPart) => void;
}) {
  const [outlets] = useStored<string[] | null>(OUTLETS_KEY, null);
  const trace = behind.result?.trace;
  const waiting = behind.step === "checking" ? "กำลังทำ" : "รอการเช็ก";
  // What the chat has gathered so far: this is the "what you recorded" source on the map.
  const noteLines = behind.ticker
    ? [
        `${behind.ticker}${behind.bought ? ` ซื้อ ${thaiDate(behind.bought)}` : ""}`,
        [behind.reasons.length ? `${behind.reasons.length} เหตุผล` : "", behind.threshold ? `ลงเกิน ${behind.threshold}%` : ""].filter(Boolean).join(" ") || "รอเหตุผล",
      ]
    : [];
  return (
    <section className="tn-panel tn-behind" aria-label="เบื้องหลังของระบบ">
      <header>
        <h2>เบื้องหลัง</h2>
        <p className="tn-behind-now" aria-live="polite">
          <b>ตอนนี้</b> {BEHIND_NOW[behind.step]}
        </p>
      </header>

      <div>
        <h3>ข้อมูลไหลจากไหนไปไหน</h3>
        <FlowMap
          inventory={inventory}
          noteLines={noteLines}
          trace={trace ?? null}
          hasGroup={behind.result ? behind.result.evidence.market.group !== null : true}
          aiOn={behind.result ? !!behind.result.ai?.connected : !!inventory?.ai.connected}
          aiUsed={behind.result?.ai?.state === "called" || behind.result?.ai?.state === "stored"}
          waiting={waiting}
          newsLink={<a href="#/how">{outlets ? `ใช้ ${outlets.length} แหล่ง เปลี่ยนได้` : "เลือกแหล่งข่าว"}</a>}
          onShow={onShow}
        />
        <p className="tn-fine">ชี้ที่แหล่งข้อมูลเพื่อดูว่าถูกใช้ในขั้นไหน {trace ? "กดที่ขั้นเพื่อดูผลของขั้นนั้นบนการ์ด" : "เส้นประจะเป็นเส้นทึบเมื่อเช็กแล้ว"}</p>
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
