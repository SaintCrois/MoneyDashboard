import { useMemo } from "react";
import { useLoad, useStored } from "../hooks";
import { isNote, tinyApi, type Note } from "../tinyApi";
import { recordsAsText, recordSummary } from "./insight";

/**
 * Three honest tables for the system page: how Tiny stands against the six checks for AI
 * that talks to investors, which parts live in a LINE chat and which open as a web page,
 * and the figures that can be counted again.
 */

const CHECKS: { ask: string; does: string; state: "ทำแล้ว" | "ทำบางส่วน" | "ยังไม่ทำ" }[] = [
  {
    ask: "บอกผู้ใช้ว่ากำลังคุยกับ AI และมีทางเลือกให้คุยกับเจ้าหน้าที่",
    does: "แชตเขียนไว้ว่าเป็นระบบอัตโนมัติ ไม่ใช่คน ทุกข้อความที่ AI เขียนมีป้าย ใช้ AI หรือ ความเห็นของ AI และการ์ดมีปุ่ม ขอคุยกับผู้แนะนำ ซึ่งในต้นแบบยังเป็นภาพตัวอย่าง",
    state: "ทำบางส่วน",
  },
  {
    ask: "งานที่กระทบลูกค้า ให้มีคนร่วมตัดสินใจหรือคอยกำกับ",
    does: "ไทนี่ไม่ตัดสินใจแทนและไม่แนะนำ ผู้ใช้ตัดสินใจเอง คำแนะนำมาจากผู้แนะนำที่มีใบอนุญาต ข้อความของ AI ถูกตรวจด้วยโค้ดก่อนแสดง แต่ยังไม่มีคนอ่านทวนก่อนแสดง",
    state: "ทำบางส่วน",
  },
  {
    ask: "คำแนะนำการลงทุนต้องเหมาะกับระดับความเสี่ยงของลูกค้า",
    does: "ไทนี่ไม่ให้คำแนะนำการลงทุน จึงไม่ได้ประเมินความเหมาะสม ข้อนี้เป็นหน้าที่ของผู้แนะนำเมื่อรับช่วง ต้นแบบยังไม่ได้ส่งระดับความเสี่ยงของลูกค้าไปด้วย",
    state: "ทำบางส่วน",
  },
  {
    ask: "อธิบายได้ว่าคำตอบมาจากข้อมูลไหน ย้อนรอยได้ และเก็บ log",
    does: "ทุกส่วนของผลเช็กบอกที่มา ข่าวทุกชิ้นมีลิงก์ต้นฉบับ หน้าเต็มมีรายการข่าวที่ส่งให้ AI และบันทึกเจ็ดขั้น ผลที่ AI อ่านถูกเก็บพร้อมเวลาและชื่อโมเดล แต่ยังไม่เก็บบันทึกว่าผู้ใช้คนไหนเห็นอะไรเมื่อไร",
    state: "ทำบางส่วน",
  },
  {
    ask: "prompt, log และผลลัพธ์อาจเป็นข้อมูลส่วนบุคคล ประเมินความเสี่ยงก่อนเริ่ม",
    does: "บันทึกของผู้ใช้อยู่ในเบราว์เซอร์ของเขา เซิร์ฟเวอร์รับไปคิดแล้วไม่เก็บ AI ได้รับเฉพาะข้อความข่าวกับเหตุผลที่เลือก ข้อความที่พิมพ์เองถูกส่งให้ AI เฉพาะเมื่อผู้ใช้กดขอให้จับคู่ ยังไม่ได้ทำเอกสารประเมินความเสี่ยงตามแนวทางของคณะกรรมการคุ้มครองข้อมูลส่วนบุคคล",
    state: "ทำบางส่วน",
  },
  {
    ask: "ไม่อ้างความสามารถเกินจริง ทุกตัวเลขต้องวัดซ้ำได้",
    does: "AI ใช้ในขั้นเดียวและการ์ดบอกทุกครั้งว่าใช้หรือไม่ใช้ ตัวเลขการใช้ AI และจำนวนข้อความที่ถูกตัดนับจากฐานข้อมูลได้ แต่ยังไม่มีตัวเลขความแม่นของการจับคู่ข่าวกับบริษัท",
    state: "ทำบางส่วน",
  },
];

export function ResponsibleChecks() {
  return (
    <>
      <div className="tn-table-wrap">
        <table className="tn-table tn-table-text">
          <thead>
            <tr>
              <th scope="col">ข้อที่ควรเช็ก</th>
              <th scope="col">ไทนี่ทำอะไร และยังไม่ทำอะไร</th>
              <th scope="col">สถานะ</th>
            </tr>
          </thead>
          <tbody>
            {CHECKS.map((row, index) => (
              <tr key={row.ask}>
                <th scope="row">
                  {index + 1}. {row.ask}
                </th>
                <td>{row.does}</td>
                <td className="tn-nowrap">
                  <span className={`tn-pill ${row.state === "ทำแล้ว" ? "tn-pill-ok" : "tn-pill-quiet"}`}>{row.state}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="tn-fine">
        หกข้อนี้สรุปจากแนวทางของ ธปท. ก.ล.ต. คณะกรรมการคุ้มครองข้อมูลส่วนบุคคล และ IOSCO ตามเอกสารที่ผู้จัดงานให้ทีม ถ้า AI อ่านข่าวผิด ผู้ใช้ตรวจได้จากลิงก์ต้นฉบับ
        และขอคุยกับผู้แนะนำได้จากการ์ด
      </p>
    </>
  );
}

const PLACES = [
  ["คำถามตอนจด ตอบด้วยปุ่มหรือข้อความสั้น", "ในแชต"],
  ["ส่งรูปหน้าพอร์ตให้ไทนี่อ่านว่าถืออะไร ต้นแบบใช้พอร์ตตัวอย่าง ยังไม่ได้อ่านรูปจริง", "ในแชต"],
  ["การ์ดผลเช็กขนาดเล็ก: สถานะของเหตุผล สิ่งที่ผู้ใช้บอกไว้เอง สัญญาณที่เกิดแล้ว และแท่งเทียบราคา", "ในแชต"],
  ["ผลเช็กแบบเต็ม: ทุกสัญญาณ วิธีเทียบ รายการข่าว ข้อจำกัด และบันทึกเจ็ดขั้น", "เปิดเว็บจากปุ่มบนการ์ด"],
  ["ภาพรวมของหุ้นที่จดไว้ทั้งหมด", "เปิดเว็บจากลิงก์ในแชต"],
  ["ตั้งค่าแหล่งข่าว และคีย์ AI ของผู้ใช้เอง", "เปิดเว็บ"],
];

export function LineAndWeb() {
  return (
    <>
      <div className="tn-table-wrap">
        <table className="tn-table tn-table-text">
          <thead>
            <tr>
              <th scope="col">สิ่งที่ผู้ใช้เห็น</th>
              <th scope="col">อยู่ที่ไหน</th>
            </tr>
          </thead>
          <tbody>
            {PLACES.map(([what, where]) => (
              <tr key={what}>
                <td>{what}</td>
                <td>{where}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="tn-fine">
        แชต LINE ส่งได้แค่ข้อความ ปุ่มตอบเร็ว และการ์ดขนาดเล็ก หน้าแชตของต้นแบบจึงทำตามข้อจำกัดเดียวกัน ส่วนที่ใหญ่กว่านั้นเปิดเป็นหน้าเว็บ ต้นแบบนี้ยังไม่ได้ต่อกับ LINE
        จริง
      </p>
    </>
  );
}

/** Figures that can be counted again: what the server stored, and how the records in this browser were made. */
export function Countable() {
  const [stats] = useLoad(() => tinyApi.stats(), []);
  const [stored] = useStored<Note[]>("tiny.notes", []);
  const notes = useMemo(() => (Array.isArray(stored) ? stored.filter(isNote) : []), [stored]);
  const summary = useMemo(() => recordSummary(notes), [notes]);
  return (
    <div className="tn-stack">
      <h3>การใช้ AI นับจากฐานข้อมูลของเซิร์ฟเวอร์นี้</h3>
      {stats.status === "ready" ? (
        <dl className="tn-count">
          <div>
            <dt>วันนี้เรียก AI</dt>
            <dd>
              {stats.data.today.calls} ครั้ง จากเพดาน {stats.data.today.daily_limit}
            </dd>
          </div>
          <div>
            <dt>ผลที่ AI อ่านและเก็บไว้ใช้ซ้ำ</dt>
            <dd>{stats.data.stored.readings} ชุด</dd>
          </div>
          <div>
            <dt>ข้อความของ AI ที่ผ่านการตรวจ</dt>
            <dd>{stats.data.stored.sentences_kept} ข้อ</dd>
          </div>
          <div>
            <dt>ข้อความของ AI ที่ถูกตัดออก</dt>
            <dd>{stats.data.stored.sentences_cut} ข้อ</dd>
          </div>
        </dl>
      ) : (
        <p className="tn-fine">{stats.status === "loading" ? "กำลังนับ" : "นับจากเซิร์ฟเวอร์ไม่ได้ในตอนนี้"}</p>
      )}
      {stats.status === "ready" && Object.keys(stats.data.stored.cut_by_reason).length ? (
        <p className="tn-fine">
          เหตุที่ตัด:{" "}
          {Object.entries(stats.data.stored.cut_by_reason)
            .map(([why, count]) => `${why} ${count} ข้อ`)
            .join(" ")}
        </p>
      ) : null}
      {stats.status === "ready" ? <p className="tn-fine">{stats.data.note}</p> : null}

      <h3>การจดในเบราว์เซอร์นี้ สำหรับการทดสอบกับผู้ใช้</h3>
      {summary.made ? (
        <>
          <p className="tn-fine">
            จดจนจบ {summary.made} รายการ ใช้เวลาเฉลี่ย {summary.average} วินาทีต่อรายการ นับตั้งแต่เลือกหุ้นจนตั้งแผน
          </p>
          <div className="tn-table-wrap">
            <table className="tn-table tn-table-text">
              <thead>
                <tr>
                  <th scope="col">ในรายการที่จดจนจบ</th>
                  <th scope="col">จำนวน</th>
                  <th scope="col">สัดส่วน</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}</td>
                    <td>{row.count}</td>
                    <td>{row.share}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details className="tn-details">
            <summary>ข้อมูลรายรายการ สำหรับคัดลอกไปวางในตาราง</summary>
            <textarea className="tn-copy" readOnly rows={Math.min(summary.made + 1, 8)} value={recordsAsText(notes)} aria-label="ข้อมูลรายรายการ คั่นด้วยแท็บ" />
          </details>
        </>
      ) : (
        <p className="tn-fine">ยังไม่มีรายการที่คนจดเองในเบราว์เซอร์นี้ หุ้นตัวอย่างที่เติมจากหน้าภาพรวมไม่นับ</p>
      )}
      <p className="tn-fine">ตัวเลขชุดนี้อยู่ในเบราว์เซอร์ของเครื่องที่ใช้ทดสอบเท่านั้น ยังไม่ได้ส่งขึ้นระบบกลาง</p>
    </div>
  );
}
