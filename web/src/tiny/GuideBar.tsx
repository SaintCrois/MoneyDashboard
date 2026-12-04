import { Check, Play, RotateCcw } from "lucide-react";
import { Mascot } from "../Mascot";
import { SIMULATED_NOTE, type Step } from "./model";

/** The bar above the chat that says which step the visitor is on and why it exists. */

/** The four things a visitor does, in order, each with the reason it exists. */
export const GUIDE = [
  {
    label: "เลือกหุ้นและวันที่ซื้อ",
    todo: "กดชื่อหุ้นในแชต แล้วกด ใช้วันนี้",
    why: "ไทนี่ต้องรู้ว่าจะเริ่มนับราคาจากวันไหน",
  },
  {
    label: "บอกว่าซื้อเพราะอะไร",
    todo: "กดเหตุผลที่ตรงกับคุณ หรือพิมพ์เอง แล้วกด จดเหตุผลนี้",
    why: "มือใหม่ส่วนมากไม่ได้จดเหตุผลไว้ พอราคาลงจึงไม่มีอะไรให้ย้อนกลับไปดู",
  },
  {
    label: "ตั้งว่าให้ไทนี่กลับมาเมื่อไร",
    todo: "พิมพ์หรือเลือกระดับราคาลง เลือกสัญญาณอื่นเพิ่มได้ แล้วกด ตั้งตามนี้",
    why: "ตั้งไว้ล่วงหน้าตอนใจยังนิ่ง และราคาลงไม่ใช่สัญญาณเดียว เหตุผลอาจเปลี่ยนก่อนที่ราคาจะขยับ",
  },
  {
    label: "ข้ามไปวันที่ราคาลง แล้วอ่านผล",
    todo: "กด ข้ามไปวันนี้ ใต้แชต",
    why: "ของจริงไทนี่จะทักมาเองในวันนั้น ในต้นแบบนี้คุณกดข้ามวันเอง",
  },
];

export function guideIndex(step: Step): number {
  if (step === "stock" || step === "bought") return 0;
  if (step === "reasons") return 1;
  if (step === "rule") return 2;
  if (step === "saved" || step === "checking") return 3;
  return 4;
}

export function GuideBar({ step, playing, onPlay, onRestart }: { step: Step; playing: boolean; onPlay: () => void; onRestart: () => void }) {
  const current = guideIndex(step);
  const done = current >= GUIDE.length;
  return (
    <header className="tn-guide">
      <div className="tn-guide-top">
        <Mascot size={36} label="น้องไทนี่ มาสคอตรูปสามเหลี่ยมถือกระดาษโน้ต" />
        <div className="tn-guide-title">
          <h1>
            <span>จดไว้ว่าซื้อเพราะอะไร</span> <span>พอราคาลง ไทนี่กลับมาเช็กให้</span>
          </h1>
          <p>ต้นแบบ {SIMULATED_NOTE}</p>
        </div>
        <div className="tn-guide-actions">
          <button type="button" className="tn-btn tn-btn-light" disabled={playing} onClick={onPlay}>
            <Play aria-hidden size={15} />
            {playing ? "กำลังเล่นตัวอย่าง" : "เล่นตัวอย่างให้ดู"}
          </button>
          {step !== "stock" && !playing ? (
            <button type="button" className="tn-btn tn-btn-glass" onClick={onRestart}>
              <RotateCcw aria-hidden size={15} />
              เริ่มใหม่
            </button>
          ) : null}
        </div>
      </div>

      <ol className="tn-guide-steps" aria-label="ขั้นของการลองใช้">
        {GUIDE.map((item, index) => (
          <li key={item.label} className={index < current ? "is-done" : index === current ? "is-now" : undefined} aria-current={index === current ? "step" : undefined}>
            <span className="tn-guide-n">{index < current ? <Check aria-hidden size={13} /> : index + 1}</span>
            <span className="tn-guide-label">{item.label}</span>
          </li>
        ))}
      </ol>

      <p className="tn-guide-now" aria-live="polite">
        {done ? (
          <>
            <b>อ่านข้อความล่าสุดในแชต</b> <span>กราฟเทียบหุ้นกับตลาดและหุ้นกลุ่มเดียวกัน</span> <span>ถัดลงมาคือเหตุผลที่จดกับสถานะของข้อมูล</span>{" "}
            <span>ไทนี่ไม่บอกว่าควรทำอะไร ถ้าอยากได้คำแนะนำ กด ขอคุยกับผู้แนะนำ</span>
          </>
        ) : (
          <>
            <b>
              ขั้น {current + 1} จาก {GUIDE.length} ทำอะไร
            </b>{" "}
            <span>{GUIDE[current].todo}</span> <b>ทำไม</b> <span>{GUIDE[current].why}</span>
          </>
        )}
      </p>
    </header>
  );
}
