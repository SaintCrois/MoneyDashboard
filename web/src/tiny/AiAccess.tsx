import { useState, type FormEvent } from "react";

/**
 * Asking for the AI reading of one check. The model is never called by itself:
 * the person presses this, and types the team's code every time. The code is sent
 * with that one request and is not kept anywhere, in the page or on the server.
 */
export function AiAccess({ needsCode, onAsk }: { needsCode: boolean; onAsk: (code: string) => Promise<void> }) {
  const [code, setCode] = useState("");
  const [state, setState] = useState<{ status: "idle" | "sending" } | { status: "problem"; text: string }>({ status: "idle" });
  const ready = !needsCode || code.trim().length > 0;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || state.status === "sending") return;
    setState({ status: "sending" });
    onAsk(code.trim()).then(
      () => {
        setCode("");
        setState({ status: "idle" });
      },
      (error: Error) => setState({ status: "problem", text: /^\d+$/.test(error.message) ? "ให้ AI อ่านไม่สำเร็จ ลองอีกครั้ง" : error.message }),
    );
  }

  return (
    <form className="tn-row tn-access" onSubmit={submit}>
      {needsCode ? (
        <label className="tn-field">
          <span>รหัสของทีม</span>
          <input type="password" value={code} maxLength={200} autoComplete="off" onChange={(e) => setCode(e.target.value)} />
        </label>
      ) : null}
      <button type="submit" className="tn-btn tn-btn-primary" disabled={!ready || state.status === "sending"}>
        {state.status === "sending" ? "AI กำลังอ่าน" : "ให้ AI อ่านข่าว"}
      </button>
      {state.status === "problem" ? (
        <p className="tn-fine" role="alert">
          {state.text}
        </p>
      ) : null}
    </form>
  );
}
