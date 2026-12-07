import { Check, Play, RotateCcw } from "lucide-react";
import { Mascot } from "../Mascot";
import { SIMULATED_NOTE, type Step } from "./model";

/** The bar above the chat that says which step the visitor is on and why it exists. */

/** The four things a visitor does, in order, each with the reason it exists. */
export const GUIDE = [
  {
    label: "เลือกหุ้น และวันที่ซื้อหรือเริ่มดู",
    todo: "กดชื่อหุ้นในแชต เลือกว่าซื้อแล้วหรือยังดูอยู่ แล้วกด ใช้วันนี้",
    why: "ไทนี่ต้องรู้ว่าจะเริ่มนับจากวันไหน คนที่ยังไม่ซื้อก็จดไว้ก่อนได้",
  },
  {
    label: "บอกที่มาของไอเดีย และเหตุผลของคุณเอง",
    todo: "ตอบว่าได้ไอเดียมาจากไหน กดเหตุผลที่ตรงกับคุณหรือพิมพ์เอง แล้วกด จดเหตุผลนี้",
    why: "ไอเดียมาจากคนอื่นได้ แต่เหตุผลต้องเป็นของเราเอง",
  },
  {
    label: "บอกว่าอะไรจะทำให้เหตุผลไม่จริง และแผนของคุณ",
    todo: "เลือกสิ่งที่จะทำให้เหตุผลไม่จริง ใส่ระดับราคาลง กด ตั้งตามนี้ แล้วเลือกแผนของคุณ",
    why: "ตั้งไว้ตอนใจยังนิ่ง จะได้ไม่ต้องตัดสินใจตอนตกใจ",
  },
  {
    label: "ข้ามไปวันที่สัญญาณเกิด แล้วอ่านผล",
    todo: "กด ข้ามไปวันนี้ ใต้แชต",
    why: "ของจริงไทนี่จะทักมาเองในวันนั้น ในต้นแบบนี้คุณกดข้ามวันเอง",
  },
];

export function guideIndex(step: Step): number {
  if (step === "stock" || step === "port" || step === "bought") return 0;
  if (step === "idea" || step === "reasons") return 1;
  if (step === "rule" || step === "plan") return 2;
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
            <span>จดไว้ว่าซื้อเพราะอะไร</span> <span>พอสัญญาณเกิด ไทนี่กลับมาเช็กให้</span>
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
            <b>อ่านการ์ดล่าสุดในแชต</b> <span>บนสุดคือเหตุผลที่จดกับสถานะของข้อมูล</span> <span>กด เปิดดูเต็มในเว็บ เพื่อดูทุกอย่าง</span>{" "}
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
