import { useStored } from "../hooks";
import { isNote, type Note } from "../tinyApi";
import { HandoffPreview } from "./CheckCard";
import { ideaTally, moneyWithReasons, portfolioRows, readNotes, reasonTally, type Tally } from "./insight";
import { FULL_CHECK_KEY, type FullCheck, type Portfolio, PORTFOLIO_KEY } from "./model";
import { Phrases } from "./Phrases";
import { PortfolioList, SAMPLE_NOTE } from "./Portfolio";

/**
 * What the broker gets from Tiny, shown as it would be seen from the broker's side.
 * Everything here that is not built is said to be a plan or a preview.
 */

function TallyList({ rows, unit }: { rows: Tally[]; unit: string }) {
  const most = Math.max(...rows.map((row) => row.count), 1);
  return (
    <ul className="tn-tally">
      {rows.map((row) => (
        <li key={row.label}>
          <span className="tn-tally-label">{row.label}</span>
          <span className="tn-tally-num">
            {row.count} {unit}
          </span>
          <span className="tn-tally-track">
            <i style={{ transform: `scaleX(${row.count / most})` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Why customers bought, counted over the records in this browser. A sample of what the broker would see in aggregate. */
export function WhyTheyBought() {
  const [stored] = useStored<Note[]>("tiny.notes", []);
  const notes = Array.isArray(stored) ? stored.filter(isNote) : [];
  const reasons = reasonTally(notes);
  const ideas = ideaTally(notes);
  if (!notes.length) {
    return (
      <p className="tn-fine">
        ยังไม่มีบันทึกในเบราว์เซอร์นี้ ลองจดในหน้า <a href="#/">ไทนี่</a> หรือเติมหุ้นตัวอย่างในหน้า <a href="#/notes">ภาพรวม</a> ก่อน
      </p>
    );
  }
  return (
    <div className="tn-stack">
      <p className="tn-fine">
        <span className="tn-pill tn-pill-flag">ข้อมูลตัวอย่าง</span> นับจากบันทึก {notes.length} รายการในเบราว์เซอร์นี้ ของจริงต้องได้รับความยินยอมจากลูกค้า
        และแสดงแบบรวมที่ไม่ระบุตัว
      </p>
      <div className="tn-map">
        <div>
          <h3>เหตุผลที่จดไว้ นับตามจำนวนหุ้น</h3>
          <TallyList rows={reasons} unit="ตัว" />
        </div>
        <div>
          <h3>ได้ไอเดียมาจากไหน</h3>
          {ideas.length ? <TallyList rows={ideas} unit="รายการ" /> : <p className="tn-fine">บันทึกชุดนี้ยังไม่มีรายการที่ตอบคำถามนี้</p>}
        </div>
      </div>
    </div>
  );
}

/** The portfolio a customer sent as a picture: what they hold, how the money is split, and which holdings have a reason. */
export function CustomerPortfolio() {
  const [portfolio] = useStored<Portfolio | null>(PORTFOLIO_KEY, null);
  const rows = portfolioRows(portfolio, readNotes());
  if (!rows.length) {
    return (
      <p className="tn-fine">
        ยังไม่มีพอร์ตในเบราว์เซอร์นี้ ในหน้า <a href="#/">ไทนี่</a> กด ส่งรูปหน้าพอร์ต ก่อนเลือกหุ้น แล้วกลับมาดูที่นี่
      </p>
    );
  }
  return (
    <div className="tn-stack">
      <p className="tn-fine">
        <span className="tn-pill tn-pill-flag">พอร์ตตัวอย่าง</span>{" "}
        <Phrases text={`${SAMPLE_NOTE} ของจริงอ่านจากบัญชีได้เมื่อลูกค้าผูกบัญชี และส่งให้ผู้แนะนำเฉพาะเมื่อลูกค้ายินยอม`} />
      </p>
      <div className="tn-port-split">
        <PortfolioList rows={rows} />
        <div className="tn-stack">
          <p>
            <Phrases
              text={
                moneyWithReasons(rows)
                  ? `เงิน ${moneyWithReasons(rows)}% ของพอร์ตนี้ อยู่ในหุ้นที่ลูกค้าจดเหตุผลไว้ อีก ${100 - moneyWithReasons(rows)}% ยังไม่มีเหตุผล`
                  : "ลูกค้ายังไม่ได้จดเหตุผล ของหุ้นตัวไหนในพอร์ตนี้"
              }
            />
          </p>
          <p className="tn-fine">
            <Phrases text="ผู้แนะนำเห็นว่าลูกค้าถืออะไร หนักที่ตัวไหน และตัวไหนที่ลูกค้ายังบอกเหตุผลไม่ได้ ก่อนเริ่มคุย เมื่อรวมหลายพอร์ตแบบไม่ระบุตัว บริษัทเห็นว่าเงินของลูกค้าอยู่กับเรื่องอะไร ซึ่งเป็นข้อมูลประกอบการออกแบบสินค้า เช่น กองทุน ข้อนี้ยังเป็นสมมติฐานของทีม" />
          </p>
        </div>
      </div>
    </div>
  );
}

/** The consultant's screen for the check that was last opened in full, or a note that there is none yet. */
export function HandoffSample() {
  const [full] = useStored<FullCheck | null>(FULL_CHECK_KEY, null);
  const [portfolio] = useStored<Portfolio | null>(PORTFOLIO_KEY, null);
  if (!full || !isNote(full.note) || !full.result?.reasons) {
    return (
      <p className="tn-fine">
        ยังไม่มีผลเช็กให้แสดง ลองเช็กในหน้า <a href="#/">ไทนี่</a> แล้วกด เปิดดูเต็มในเว็บ บนการ์ด จอนี้จะแสดงสิ่งที่ผู้แนะนำจะเห็นจากการเช็กครั้งนั้น
      </p>
    );
  }
  return <HandoffPreview note={full.note} result={full.result} portfolio={portfolioRows(portfolio, readNotes())} />;
}

const GAINS = [
  {
    title: "มีเรื่องที่จะทักลูกค้าที่เงียบไป",
    text: "เมื่อสัญญาณที่ลูกค้าตั้งไว้เองเกิดขึ้น ไทนี่ทักด้วยเรื่องที่ลูกค้าเคยบอกว่าสำคัญกับเขา ไม่ใช่ข้อความขายของ",
    state: "ในต้นแบบ การทักเองยังเป็นของจำลอง ผู้ใช้ข้ามวันเอง",
  },
  {
    title: "ผู้แนะนำได้คุยกับลูกค้าที่ขอคุยเอง พร้อมข้อมูลครบ",
    text: "ลูกค้ากดขอคุยจากการ์ดผลเช็ก ผู้แนะนำเห็นว่าลูกค้าถืออะไร เชื่ออะไรตอนซื้อ สัญญาณไหนเกิดแล้ว และลูกค้าตั้งแผนอะไรไว้ ก่อนเริ่มคุย",
    state: "ในต้นแบบ จอของผู้แนะนำเป็นภาพตัวอย่าง ยังไม่ได้ส่งจริง",
  },
  {
    title: "รู้ว่าลูกค้าซื้อเพราะอะไร",
    text: "ระบบซื้อขายบอกได้ว่าลูกค้าซื้ออะไร แต่ไม่ได้บอกว่าซื้อเพราะอะไร ได้ไอเดียมาจากไหน และถืออะไรอยู่ที่อื่น บันทึกและพอร์ตที่ลูกค้าส่งให้ไทนี่ให้ข้อมูลส่วนนี้ เมื่อลูกค้ายินยอม",
    state: "ในต้นแบบ บันทึกอยู่ในเบราว์เซอร์ของผู้ใช้เท่านั้น ตารางข้างล่างเป็นตัวอย่างจากเครื่องนี้",
  },
];

const REVENUE = [
  {
    line: "ค่านายหน้าซื้อขายหุ้น",
    now: "สัดส่วน 32.7% ของรายได้ อัตราค่าคอมเฉลี่ยลดจาก 0.065% เหลือ 0.062%",
    tiny: "ไทนี่ไม่ได้ทำให้ลูกค้าซื้อขายบ่อยขึ้น และอาจทำให้ขายตอนตกใจน้อยลง สิ่งที่หวังคือลูกค้าใหม่ยังลงทุนต่อหลังขาดทุนครั้งแรก",
  },
  {
    line: "ค่าธรรมเนียมกองทุนรวม",
    now: "สัดส่วน 11.7% โตขึ้น 61.6%",
    tiny: "รายได้แถวนี้ผูกกับเงินที่ลูกค้ายังถืออยู่ วิธีจดเหตุผลแล้วเช็กเมื่อสัญญาณเกิดใช้กับกองทุนได้ แต่ต้นแบบยังทำเฉพาะหุ้นไทย",
  },
  {
    line: "นายหน้าผลิตภัณฑ์ต่างประเทศ",
    now: "สัดส่วน 6.1% โตขึ้น 133.3%",
    tiny: "เป็นแผนต่อยอดแบบเดียวกับกองทุน ยังไม่ได้ทำ",
  },
];

const GUARDS = [
  "ไทนี่ไม่บอกให้ซื้อ ขาย หรือถือ และไม่เสนอสินค้าใด โค้ดตัดประโยคของ AI ที่เป็นคำแนะนำหรือการคาดการณ์ราคาหุ้นออกก่อนแสดง",
  "ไม่มีแต้มหรือรางวัลที่ขึ้นกับจำนวนครั้งที่ซื้อขาย",
  "ส่งต่อให้ผู้แนะนำเฉพาะเมื่อผู้ใช้กดขอเอง และถามความยินยอมทุกครั้งก่อนส่ง",
  "คำแนะนำเป็นงานของผู้แนะนำที่มีใบอนุญาต ซึ่งต้องดูความเหมาะสมกับลูกค้าตามเกณฑ์ของเขาเอง",
];

export function TrinityGains() {
  return (
    <>
      <ul className="tn-outs">
        {GAINS.map((item) => (
          <li key={item.title}>
            <strong>{item.title}</strong>
            <span>{item.text}</span>
            <span className="tn-fine">{item.state}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function RevenueLines() {
  return (
    <>
      <div className="tn-table-wrap">
        <table className="tn-table tn-table-text">
          <thead>
            <tr>
              <th scope="col">รายได้ของบริษัทหลักทรัพย์</th>
              <th scope="col">ครึ่งแรกปี 2569 ทั้งอุตสาหกรรม</th>
              <th scope="col">ไทนี่เกี่ยวยังไง</th>
            </tr>
          </thead>
          <tbody>
            {REVENUE.map((row) => (
              <tr key={row.line}>
                <th scope="row">{row.line}</th>
                <td>{row.now}</td>
                <td>{row.tiny}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="tn-fine">
        ตัวเลขเป็นของทั้งอุตสาหกรรม จากสมาคมบริษัทหลักทรัพย์ไทย ตามเอกสารที่ผู้จัดงานให้ทีม ไม่ใช่ตัวเลขของ Trinity ความเชื่อมโยงกับรายได้เป็นสมมติฐานของทีม
        ยังไม่มีตัวเลขพิสูจน์
      </p>
      <h3>สิ่งที่ต้องวัดเพื่อพิสูจน์</h3>
      <ul className="tn-limits">
        <li>ลูกค้าใหม่ที่จดเหตุผล ยังซื้อขายหรือยังมีเงินลงทุนอยู่หลังผ่านไปหนึ่งปี มากกว่ากลุ่มที่ไม่จดหรือไม่</li>
        <li>สัดส่วนของการ์ดผลเช็กที่ลูกค้ากดขอคุยกับผู้แนะนำ</li>
        <li>เวลาที่ผู้แนะนำใช้เตรียมตัวก่อนคุย เมื่อมีข้อมูลจากไทนี่ เทียบกับเมื่อไม่มี</li>
      </ul>
    </>
  );
}

export function ConflictGuards() {
  return (
    <ul className="tn-limits">
      {GUARDS.map((text) => (
        <li key={text}>{text}</li>
      ))}
    </ul>
  );
}
