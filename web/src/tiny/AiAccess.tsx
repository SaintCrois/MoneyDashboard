import { useState, type FormEvent } from "react";
import { type AiAsk } from "../tinyApi";
import { useAiKey } from "./aiKey";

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
}: {
  needsCode: boolean;
  onAsk: (ask: AiAsk) => Promise<void>;
  /** False when the server has no model of its own: then only the visitor's own key can be used. */
  serverReady?: boolean;
  label?: string;
  busyLabel?: string;
}) {
  const ownKey = useAiKey();
  const [code, setCode] = useState("");
  const [state, setState] = useState<{ status: "idle" | "sending" } | { status: "problem"; text: string }>({ status: "idle" });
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

  if (!ownKey && !serverReady) {
    return (
      <p className="tn-fine tn-access-note">
        เซิร์ฟเวอร์นี้ยังไม่ได้ต่อ AI ใส่คีย์ AI ของคุณเองได้ที่ <a href="#/settings">หน้าตั้งค่า</a>
      </p>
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
            หรือใช้คีย์ AI ของคุณเอง ตั้งได้ที่ <a href="#/settings">หน้าตั้งค่า</a>
          </>
        )}
      </p>
      {state.status === "problem" ? (
        <p className="tn-fine" role="alert">
          {state.text}
        </p>
      ) : null}
    </form>
  );
}
