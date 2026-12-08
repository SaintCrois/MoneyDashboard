import { Check, ChevronDown, PanelRight, Play, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Mascot } from "../Mascot";
import { SIMULATED_NOTE, type Step } from "./model";
import { Phrases } from "./Phrases";

/** The bar above the chat that says which step the visitor is on and why it exists. */

/** The four things a visitor does, in order, each with the reason it exists. */
export const GUIDE = [
  {
    label: "เลือกหุ้น และวันที่ซื้อหรือเริ่มดู",
    todo: "กดชื่อหุ้นในแชต เลือกว่าซื้อแล้วหรือยังดูอยู่ แล้วกด\u00a0ใช้วันนี้",
    why: "ไทนี่ต้องรู้ว่าจะเริ่มนับจากวันไหน คนที่ยังไม่ซื้อก็จดไว้ก่อนได้",
  },
  {
    label: "บอกที่มาของไอเดีย และเหตุผลของคุณเอง",
    todo: "ตอบว่าได้ไอเดียมาจากไหน กดเหตุผลที่ตรงกับคุณ หรือพิมพ์เอง แล้วกด\u00a0จดเหตุผลนี้",
    why: "ไอเดียมาจากคนอื่นได้ แต่เหตุผลต้องเป็นของเราเอง",
  },
  {
    label: "บอกว่าอะไรจะทำให้เหตุผลไม่จริง และแผนของคุณ",
    todo: "กด\u00a0ใช้ค่าที่แนะนำ หรือตั้งเอง แล้วเลือกแผนของคุณ",
    why: "ตั้งไว้ตอนใจยังนิ่ง จะได้ไม่ต้องตัดสินใจตอนตกใจ",
  },
  {
    label: "ข้ามไปวันที่สัญญาณเกิด แล้วอ่านผล",
    todo: "กด\u00a0ดูผลเช็ก ใต้แชต",
    why: "ของจริงไทนี่จะทักมาเองในวันนั้น ในต้นแบบนี้คุณกดข้ามวันเอง",
  },
];

export function guideIndex(step: Step): number {
  if (step === "stock" || step === "port" || step === "bought") return 0;
  if (step === "idea" || step === "post" || step === "reasons") return 1;
  if (step === "rule" || step === "plan") return 2;
  if (step === "saved" || step === "checking") return 3;
  return 4;
}

/** Said on the button that clears the chat, wherever it is shown. */
export const RESTART_HINT = "ล้างแชตแล้วเริ่มจากข้อความแรก รายการที่จดไว้ยังอยู่ในหน้าภาพรวม";

export function GuideBar({
  step,
  playing,
  started,
  behindOpen,
  onBehind,
  onPlay,
  onRestart,
}: {
  step: Step;
  playing: boolean;
  /** True when the chat holds more than its opening messages. */
  started: boolean;
  /** Wide screens: whether the panel that shows what happens behind the chat is open. */
  behindOpen: boolean;
  onBehind: () => void;
  onPlay: () => void;
  onRestart: () => void;
}) {
  const current = guideIndex(step);
  const done = current >= GUIDE.length;
  // On a narrow screen the full guide leaves the chat a few lines, so there it starts folded to
  // one line that names the step, and the visitor opens it when they want the how and the why.
  // Wide screens always show it in full and have no toggle.
  const [open, setOpen] = useState(false);
  return (
    <header className="tn-guide" data-open={open}>
      <div className="tn-guide-top">
        <Mascot size={36} label="น้องไทนี่ มาสคอตรูปสามเหลี่ยมถือกระดาษโน้ต" />
        <div className="tn-guide-title">
          <h1>
            <span>จดไว้ว่าซื้อเพราะอะไร</span> <span>พอสัญญาณเกิด ไทนี่กลับมาเช็กให้</span>
          </h1>
          <p>ต้นแบบ {SIMULATED_NOTE}</p>
        </div>
        <div className="tn-guide-actions">
          <button type="button" className="tn-btn tn-btn-glass tn-guide-behind" aria-pressed={behindOpen} onClick={onBehind}>
            <PanelRight aria-hidden size={15} />
            {behindOpen ? "ซ่อนเบื้องหลัง" : "ดูเบื้องหลัง"}
          </button>
          <button type="button" className="tn-btn tn-btn-light" disabled={playing} onClick={onPlay}>
            <Play aria-hidden size={15} />
            {playing ? "กำลังเล่นตัวอย่าง" : "เล่นตัวอย่างให้ดู"}
          </button>
          {started && !playing ? (
            <button type="button" className="tn-btn tn-btn-glass" title={RESTART_HINT} onClick={onRestart}>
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
            <span>
              <Phrases text="บนสุดคือเหตุผลที่จด กับสถานะของข้อมูล" lead={<b>อ่านการ์ดล่าสุดในแชต</b>} />
            </span>{" "}
            <span>
              <Phrases text={"กด\u00a0เปิดดูเต็มในเว็บ เพื่อดูทุกอย่าง"} />
            </span>{" "}
            <span>
              <Phrases text={"ไทนี่ไม่บอกว่าควรทำอะไร ถ้าอยากได้คำแนะนำ กด\u00a0ขอคุยกับผู้แนะนำ"} />
            </span>
          </>
        ) : (
          <>
            <span>
              <Phrases
                text={GUIDE[current].todo}
                lead={
                  <b>
                    ขั้น {current + 1} จาก {GUIDE.length} ทำอะไร
                  </b>
                }
              />
            </span>{" "}
            <span>
              <Phrases text={GUIDE[current].why} lead={<b>ทำไม</b>} />
            </span>
          </>
        )}
      </p>

      <p className="tn-guide-mini">
        <b>{done ? "ครบ 4 ขั้นแล้ว" : `ขั้น ${current + 1} จาก ${GUIDE.length}`}</b>{" "}
        <Phrases text={done ? "อ่านการ์ดล่าสุดในแชต" : GUIDE[current].label} />
      </p>
      <button type="button" className="tn-guide-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "ย่อคำอธิบาย" : "ดูวิธีทำ"}
        <ChevronDown aria-hidden size={15} />
      </button>
    </header>
  );
}
