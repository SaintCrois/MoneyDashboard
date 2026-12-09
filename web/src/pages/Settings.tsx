import { useState, type FormEvent } from "react";
import { LEVELS, type Level } from "../api";
import { useLoad } from "../hooks";
import { tinyApi } from "../tinyApi";
import { looksLikeKey, maskedKey, saveAiKey, useAiKey } from "../tiny/aiKey";
import { Phrases } from "../tiny/Phrases";

/**
 * The visitor's own AI key. It lets anyone use the AI reading without the team's code and
 * without spending the team's allowance. The key stays in this browser.
 */
function AiKeyPanel() {
  const kept = useAiKey();
  const [session] = useLoad(() => tinyApi.session(), []);
  const [typed, setTyped] = useState("");
  const [told, setTold] = useState("");
  const own = session.status === "ready" ? session.data.own_key : undefined;

  function save(event: FormEvent) {
    event.preventDefault();
    if (!looksLikeKey(typed)) {
      setTold("คีย์นี้รูปแบบไม่ถูก คีย์มีแต่ตัวอักษรอังกฤษ ตัวเลข จุด ขีดกลาง และขีดล่าง ยาว 20 ตัวขึ้นไป ลองดูว่าคัดลอกมาครบ และไม่มีช่องว่างปนมา");
      return;
    }
    setTold(saveAiKey(typed) ? "เก็บคีย์ไว้ในเบราว์เซอร์นี้แล้ว" : "เบราว์เซอร์นี้ไม่ยอมให้เก็บ ลองปิดโหมดส่วนตัวแล้วใส่ใหม่");
    setTyped("");
  }

  return (
    <section className="card setting" aria-labelledby="ai-key-h">
      <div className="card-head">
        <h2 id="ai-key-h">คีย์ AI ของคุณเอง</h2>
        <p>
          ใส่คีย์ของ {own?.provider ?? "Google Gemini"} แล้วกดให้ AI อ่านข่าวได้เลย ไม่ต้องใช้รหัสของทีม และใช้โควตาของคีย์คุณเอง
          {own ? ` โมเดลที่ใช้คือ ${own.model}` : ""}
        </p>
      </div>
      {kept ? (
        <div className="tn-row">
          <p className="tn-fine">มีคีย์เก็บอยู่ในเบราว์เซอร์นี้ {maskedKey(kept)}</p>
          <button
            type="button"
            className="tn-btn tn-btn-ghost"
            onClick={() => {
              saveAiKey(null);
              setTold("ลบคีย์ออกจากเบราว์เซอร์นี้แล้ว");
            }}
          >
            ลบคีย์
          </button>
        </div>
      ) : (
        <form className="tn-row" onSubmit={save}>
          <label className="tn-field tn-field-grow">
            <span>คีย์ AI</span>
            <input type="password" value={typed} maxLength={200} autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
          </label>
          <button type="submit" className="tn-btn tn-btn-primary" disabled={!typed.trim()}>
            เก็บคีย์ในเบราว์เซอร์นี้
          </button>
        </form>
      )}
      {told ? (
        <p className="tn-fine" role="status">
          {told}
        </p>
      ) : null}
      <ul className="tn-limits">
        {[
          "คีย์เก็บในเบราว์เซอร์ของเครื่องนี้เท่านั้น ไม่อยู่ในบันทึกหุ้น และไม่อยู่ในลิงก์",
          "คีย์ถูกส่งไปที่เซิร์ฟเวอร์ของไทนี่ เฉพาะตอนที่คุณกดให้ AI อ่านหรือจับคู่ เซิร์ฟเวอร์ใช้กับคำขอนั้นครั้งเดียว ไม่เก็บ และไม่เขียนลงบันทึกของระบบ",
          "ถ้าใช้เครื่องร่วมกับคนอื่น ให้ลบคีย์เมื่อใช้เสร็จ",
          "ขอคีย์ได้ฟรีที่ Google AI Studio (aistudio.google.com) โดยกด Get API key",
        ].map((line) => (
          <li key={line}>
            <Phrases text={line} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SettingsPage({ level, onLevel }: { level: Level; onLevel: (l: Level) => void }) {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>ตั้งค่า</h1>
          <p className="lede">ตั้งครั้งเดียวใช้ได้ทุกหน้า และจำไว้ในเครื่องนี้</p>
        </div>
      </div>

      <AiKeyPanel />

      <section className="card setting" aria-labelledby="level-h">
        <div className="card-head">
          <h2 id="level-h">ความเข้มในการจับคู่ข่าวกับหุ้น</h2>
          <p>ยิ่งหลวมยิ่งเจอข่าวเยอะ แต่จะมีข่าวที่เกี่ยวแค่ทางอ้อมปนมาด้วย</p>
        </div>
        <div className="options" role="radiogroup" aria-labelledby="level-h">
          {LEVELS.map((l) => (
            <label key={l.key} className="option">
              <input type="radio" name="level" checked={l.key === level} onChange={() => onLevel(l.key)} />
              <span className="option-text">
                <strong>{l.name}</strong>
                <span>{l.rule}</span>
              </span>
            </label>
          ))}
        </div>
      </section>
    </>
  );
}
