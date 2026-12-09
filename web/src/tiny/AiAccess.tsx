import { useState, type FormEvent } from "react";
import { type AiAsk } from "../tinyApi";
import { looksLikeKey, saveAiKey, useAiKey } from "./aiKey";
import { Phrases } from "./Phrases";

/**
 * Asking for an AI reading. The model is never called by itself: the person presses this.
 *
 * With a key of their own kept in this browser, the press spends that key and nothing else
 * is asked. Without one, the team's code is typed every time; it is sent with that one
 * request and is not kept anywhere, in the page or on the server.
 */
export function AiAccess({
  needsCode,
  onAsk,
  serverReady = true,
  label = "ให้ AI อ่านข่าว",
  busyLabel = "AI กำลังอ่าน",
  folded = false,
}: {
  needsCode: boolean;
  onAsk: (ask: AiAsk) => Promise<void>;
  /** False when the server has no model of its own: then only the visitor's own key can be used. */
  serverReady?: boolean;
  label?: string;
  busyLabel?: string;
  /** In a chat card: start as one button, and show the code field only after it is pressed. */
  folded?: boolean;
}) {
  const ownKey = useAiKey();
  const [unfolded, setUnfolded] = useState(false);
  const [code, setCode] = useState("");
  const [state, setState] = useState<{ status: "idle" | "sending" } | { status: "problem"; text: string }>({ status: "idle" });
  /** The field for a key of the visitor's own, opened in place so nobody has to find the settings page. */
  const [adding, setAdding] = useState(false);
  const [typedKey, setTypedKey] = useState("");

  function keepKey() {
    if (!looksLikeKey(typedKey)) {
      setState({ status: "problem", text: "คีย์นี้รูปแบบไม่ถูก คีย์มีแต่ตัวอักษรอังกฤษ ตัวเลข จุด ขีดกลาง และขีดล่าง ยาว 20 ตัวขึ้นไป ลองดูว่าคัดลอกมาครบ และไม่มีช่องว่างปนมา" });
      return;
    }
    setState(saveAiKey(typedKey) ? { status: "idle" } : { status: "problem", text: "เบราว์เซอร์นี้ไม่ยอมให้เก็บคีย์" });
    setTypedKey("");
    setAdding(false);
  }
  const keyField = adding ? (
    <span className="tn-row tn-access-key">
      <label className="tn-field tn-field-grow">
        <span>
          <Phrases text="คีย์ AI ของคุณ (Google Gemini) เก็บในเบราว์เซอร์นี้เท่านั้น" />
        </span>
        <input type="password" value={typedKey} maxLength={200} autoComplete="off" spellCheck={false} onChange={(e) => setTypedKey(e.target.value)} />
      </label>
      <button type="button" className="tn-btn tn-btn-ghost" disabled={!typedKey.trim()} onClick={keepKey}>
        เก็บคีย์
      </button>
    </span>
  ) : null;
  const askCode = !ownKey && needsCode;
  const ready = ownKey ? true : serverReady && (!needsCode || code.trim().length > 0);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || state.status === "sending") return;
    setState({ status: "sending" });
    onAsk(ownKey ? { key: ownKey } : { code: code.trim() }).then(
      () => {
        setCode("");
        setState({ status: "idle" });
      },
      (error: Error) => setState({ status: "problem", text: /^\d+$/.test(error.message) ? "ให้ AI อ่านไม่สำเร็จ ลองอีกครั้ง" : error.message }),
    );
  }

  // Someone with a key of their own needs no code, so there is nothing to fold away for them.
  if (folded && !unfolded && !ownKey && serverReady) {
    return (
      <div className="tn-row tn-access">
        <button type="button" className="tn-btn tn-btn-ghost" aria-expanded={false} onClick={() => setUnfolded(true)}>
          {label}
        </button>
      </div>
    );
  }
  if (!ownKey && !serverReady) {
    return (
      <div className="tn-row tn-access">
        <p className="tn-fine tn-access-note">
          <Phrases text="ให้ AI ช่วยอ่านข่าวได้ ด้วยคีย์ Google Gemini ของคุณเอง ขอฟรีได้ที่ aistudio.google.com" />{" "}
          <button type="button" className="tn-linkbtn" aria-expanded={adding} onClick={() => setAdding((open) => !open)}>
            ใส่คีย์ตรงนี้
          </button>{" "}
          หรือที่ <a href="#/settings">หน้าตั้งค่า</a>
        </p>
        {keyField}
        {state.status === "problem" ? (
          <p className="tn-fine" role="alert">
            {state.text}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <form className="tn-row tn-access" onSubmit={submit}>
      {askCode ? (
        <label className="tn-field">
          <span>รหัสของทีม</span>
          <input type="password" value={code} maxLength={200} autoComplete="off" onChange={(e) => setCode(e.target.value)} />
        </label>
      ) : null}
      <button type="submit" className="tn-btn tn-btn-primary" disabled={!ready || state.status === "sending"}>
        {state.status === "sending" ? busyLabel : label}
      </button>
      <p className="tn-fine tn-access-note">
        {ownKey ? (
          "ใช้คีย์ AI ของคุณเองที่เก็บในเบราว์เซอร์นี้"
        ) : (
          <>
            หรือ{" "}
            <button type="button" className="tn-linkbtn" aria-expanded={adding} onClick={() => setAdding((open) => !open)}>
              ใส่คีย์ AI ของคุณเองตรงนี้
            </button>{" "}
            <span className="tn-ph">
              (ลบได้ที่ <a href="#/settings">หน้าตั้งค่า</a>)
            </span>
          </>
        )}
      </p>
      {keyField}
      {state.status === "problem" ? (
        <p className="tn-fine" role="alert">
          {state.text}
        </p>
      ) : null}
    </form>
  );
}
