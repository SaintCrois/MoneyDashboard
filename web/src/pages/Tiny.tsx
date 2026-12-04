import { useMemo, useRef, useState, type ReactNode } from "react";
import { useLoad, useStored } from "../hooks";
import { isNote, thaiDate, tinyApi, type Demo, type Inventory, type Note } from "../tinyApi";
import { BehindPanel } from "../tiny/BehindPanel";
import { FlowMap } from "../tiny/FlowMap";
import { Chat } from "../tiny/Chat";
import { DataPill, TraceList } from "../tiny/CheckCard";
import { GuideBar } from "../tiny/GuideBar";
import { Overview } from "../tiny/Overview";
import { NewsCollector } from "../tiny/NewsCollector";
import { SourcePicker } from "../tiny/SourcePicker";
import { type Behind, type Call, type CardPart, EMPTY_BEHIND, SHOW_PART_EVENT, type LastCheck, SIMULATED_NOTE } from "../tiny/model";

/** Tiny's three pages: the chat, the dashboard of what was recorded, and how the system works. */

function LoadGate({ children }: { children: (demo: Demo) => ReactNode }) {
  const [demo, reload] = useLoad(() => tinyApi.demo(), []);
  if (demo.status === "loading") return <p className="tn-hint">กำลังเปิดไทนี่</p>;
  if (demo.status === "error") {
    return (
      <div className="tn-panel">
        <p>ไทนี่ต่อกับระบบข้างหลังไม่ได้ ลองใหม่อีกครั้ง</p>
        <button type="button" className="tn-btn tn-btn-primary" onClick={reload}>
          ลองใหม่
        </button>
      </div>
    );
  }
  return <>{children(demo.data)}</>;
}

export function TinyPage() {
  const [notes, setNotes] = useStored<Note[]>("tiny.notes", []);
  const [inventory] = useLoad(() => tinyApi.pipeline(), []);
  const [behind, setBehind] = useState<Behind>(EMPTY_BEHIND);
  const [calls, setCalls] = useState<Call[]>([]);
  const [view, setView] = useState<"chat" | "behind">("chat");
  const [run, setRun] = useState(0);
  const [auto, setAuto] = useState(false);
  const callId = useRef(1);

  /** Start the chat again from its first message, optionally playing the example by itself. */
  function restart(play: boolean) {
    setBehind(EMPTY_BEHIND);
    setCalls([]);
    setView("chat");
    setAuto(play);
    setRun((n) => n + 1);
  }
  /** Ask the newest result card in the chat to bring one of its parts into view. */
  function showOnCard(part: CardPart) {
    setView("chat");
    window.requestAnimationFrame(() => window.dispatchEvent(new CustomEvent(SHOW_PART_EVENT, { detail: part })));
  }

  return (
    <LoadGate>
      {(demo) => (
        <div className="tn tn-home">
          <GuideBar step={behind.step} playing={auto} onPlay={() => restart(true)} onRestart={() => restart(false)} />

          <div className="tn-switch" role="group" aria-label="เลือกมุมที่จะดู">
            <button type="button" aria-pressed={view === "chat"} onClick={() => setView("chat")}>
              แชตกับไทนี่
            </button>
            <button type="button" aria-pressed={view === "behind"} onClick={() => setView("behind")}>
              เบื้องหลัง
            </button>
          </div>

          <div className="tn-layout" data-view={view}>
            <Chat
              key={run}
              demo={demo}
              auto={auto}
              onAutoDone={() => setAuto(false)}
              onSaved={(note) => setNotes([note, ...(Array.isArray(notes) ? notes : [])].slice(0, 30))}
              onBehind={(patch) => setBehind((current) => ({ ...current, ...patch }))}
              onCall={(call) => setCalls((current) => [{ ...call, id: callId.current++ }, ...current].slice(0, 6))}
            />
            <aside className="tn-side">
              <BehindPanel inventory={inventory.status === "ready" ? inventory.data : null} behind={behind} calls={calls} onShow={showOnCard} />
            </aside>
          </div>
        </div>
      )}
    </LoadGate>
  );
}

export function TinyNotesPage() {
  const [stored, setNotes] = useStored<Note[]>("tiny.notes", []);
  // Browser storage can hold anything; show only entries that still look like a note.
  const notes = Array.isArray(stored) ? stored.filter(isNote) : [];
  return (
    <LoadGate>
      {(demo) => (
        <div className="tn">
          <header className="tn-head">
            <h1>ภาพรวมหุ้นที่จดไว้</h1>
            <p>รายการนี้เก็บในเบราว์เซอร์ของเครื่องนี้เท่านั้น เซิร์ฟเวอร์รับไปคิดแล้วไม่เก็บไว้</p>
          </header>
          <Overview demo={demo} notes={notes} setNotes={setNotes} />
        </div>
      )}
    </LoadGate>
  );
}

/** When the AI is used, what asking for it takes, and how much of today's allowance is used. */
function AiStatus({ inventory }: { inventory: Inventory | null }) {
  const [session] = useLoad(() => tinyApi.session(), []);
  if (!inventory || session.status !== "ready") return null;
  const { ai } = inventory;
  const { code_required: needsCode, can_ask: canAsk } = session.data;
  const used = ai.usage_today;
  return (
    <section className="tn-panel">
      <h2>การใช้ AI</h2>
      {!ai.connected ? (
        <p className="tn-fine">เซิร์ฟเวอร์นี้ยังไม่ได้ต่อ AI ทุกผลมาจากการคำนวณของโค้ด</p>
      ) : (
        <div className="tn-stack">
          <p>
            การจดและการเช็กทำด้วยโค้ดและเปิดให้ทุกคน AI ไม่ทำงานเอง จะอ่านข่าวก็ต่อเมื่อมีคนกดปุ่ม ให้ AI อ่านข่าว บนการ์ดผลเช็ก
            {needsCode ? " และต้องใส่รหัสของทีมทุกครั้ง ระบบไม่จำรหัสและไม่จำว่าใครเคยใส่" : ""}
          </p>
          <p className="tn-fine">ข่าวชุดที่ AI เคยอ่านไว้แล้วจะไม่ถูกเรียกซ้ำ จึงไม่ใช้โควตาเพิ่ม แต่ยังต้องใส่รหัสจึงจะเห็น</p>
          {used ? (
            <p className="tn-fine">
              วันนี้เรียก AI ไปแล้ว {used.calls} ครั้ง จากเพดาน {used.daily_limit} ครั้งต่อวัน ส่งข้อความเข้า {used.input_tokens.toLocaleString("th-TH")}{" "}
              โทเคน ได้คำตอบ {used.output_tokens.toLocaleString("th-TH")} โทเคน
            </p>
          ) : null}
          {!canAsk ? <p className="tn-fine">เซิร์ฟเวอร์นี้ยังไม่ได้ตั้งรหัสเข้าใช้ จึงยังไม่มีใครเรียก AI ได้</p> : null}
        </div>
      )}
    </section>
  );
}

export function TinyHowPage() {
  const [inventory] = useLoad(() => tinyApi.pipeline(), []);
  const [last] = useStored<LastCheck | null>("tiny.lastCheck", null);
  const [notes] = useStored<Note[]>("tiny.notes", []);
  // Sample stocks added from the dashboard were not typed by a person, so they are left out of the timing.
  const timed = useMemo(() => (Array.isArray(notes) ? notes.filter((n) => n.seconds > 0) : []), [notes]);
  const average = useMemo(() => (timed.length ? Math.round(timed.reduce((sum, n) => sum + n.seconds, 0) / timed.length) : null), [timed]);
  const aiOn = inventory.status === "ready" && inventory.data.ai.connected;
  return (
    <div className="tn">
      <header className="tn-head">
        <h1>ระบบทำงานยังไง</h1>
        <p>ทุกครั้งที่เช็ก ไทนี่ทำเจ็ดขั้นนี้ตามลำดับ ตัวเลขทุกตัวมาจากโค้ด ส่วน AI จะมีหน้าที่อ่านข้อความเท่านั้น</p>
      </header>

      <section className="tn-panel">
        <h2>ข้อมูลไหลจากไหนไปไหน</h2>
        <p className="tn-fine">
          ซ้ายคือข้อมูลสี่อย่างที่ระบบอ่าน ขวาคือเจ็ดขั้นที่ระบบทำ เส้นบอกว่าขั้นไหนอ่านข้อมูลอย่างไหน ชี้ที่แหล่งข้อมูลหรือที่ขั้นเพื่อดูเฉพาะเส้นของมัน
        </p>
        <FlowMap
          wide
          inventory={inventory.status === "ready" ? inventory.data : null}
          noteLines={last ? [`${last.ticker} ${thaiDate(last.period.start)} ถึง ${thaiDate(last.period.end)}`, "การเช็กครั้งล่าสุดในเครื่องนี้"] : ["เก็บในเบราว์เซอร์ของผู้ใช้", "เซิร์ฟเวอร์รับมาเช็กแล้วไม่เก็บ"]}
          trace={last ? last.trace : null}
          aiOn={aiOn}
          aiUsed={!!last?.ai_used}
          aiText={inventory.status === "ready" ? inventory.data.ai.note : undefined}
          waiting="ยังไม่ได้เช็กในเครื่องนี้"
        />
        <p className="tn-fine">
          {last ? "ผลในแต่ละขั้นมาจากการเช็กครั้งล่าสุดในเครื่องนี้ " : ""}หน้านี้แสดงเฉพาะจำนวนและช่วงวันที่ ราคารายวันอยู่ที่เซิร์ฟเวอร์เท่านั้น
        </p>
      </section>

      <div className="tn-map">
        <AiStatus inventory={inventory.status === "ready" ? inventory.data : null} />

        <section className="tn-panel">
          <h2>ผู้ใช้ได้อะไร</h2>
          <ul className="tn-outs">
            <li>
              <strong>การ์ดผลเช็ก</strong>
              <span>ราคาเทียบกับตลาดและหุ้นกลุ่มเดียวกัน เหตุผลที่จดพร้อมสถานะของข้อมูล และข่าวในช่วงที่ถือ</span>
            </li>
            <li>
              <strong>บันทึกทีละขั้น</strong>
              <span>แต่ละขั้นอ่านอะไร ได้ผลอะไร และเป็นโค้ดหรือ AI</span>
            </li>
            <li>
              <strong>ภาพตัวอย่างส่งต่อ</strong>
              <span>สิ่งที่ผู้แนะนำการลงทุนจะเห็น เมื่อผู้ใช้ยอมให้ส่ง</span>
            </li>
          </ul>
        </section>

        <section className="tn-panel">
          <h2>Trinity ได้อะไร</h2>
          <ul className="tn-outs">
            <li>
              <strong>คุยกับลูกค้าในจังหวะที่เขาขอคุยเอง</strong>
              <span>ลูกค้ากด ขอคุยกับผู้แนะนำ จากการ์ดผลเช็ก ตอนที่สัญญาณที่เขาตั้งไว้เกิดขึ้น ไม่ใช่การโทรหาแบบไม่รู้จังหวะ</span>
            </li>
            <li>
              <strong>ผู้แนะนำการลงทุนมีข้อมูลครบก่อนคุย</strong>
              <span>หุ้นที่ลูกค้าจด เหตุผลที่เขาเขียนเอง และผลเช็กล่าสุด ส่งให้เฉพาะเมื่อลูกค้ากดยอมให้ส่งในครั้งนั้น</span>
            </li>
            <li>
              <strong>คำแนะนำยังเป็นงานของคนที่มีใบอนุญาต</strong>
              <span>ไทนี่ไม่บอกให้ซื้อ ขาย หรือถือ และ AI ทำงานเฉพาะเมื่อมีคนสั่งพร้อมรหัส ค่าใช้จ่าย AI จึงคุมได้และนับได้ทุกครั้ง</span>
            </li>
          </ul>
          <p className="tn-fine">ในต้นแบบนี้ การส่งต่อให้ผู้แนะนำการลงทุนยังเป็นภาพตัวอย่าง ยังไม่ได้ส่งจริง</p>
        </section>
      </div>

      <section className="tn-panel">
        <h2>ข่าวของช่วงที่ใช้สาธิต</h2>
        <NewsCollector />
      </section>

      <section className="tn-panel">
        <h2>ข่าวมาจากไหน และจะใช้แหล่งไหน</h2>
        {inventory.status === "ready" ? <p className="tn-fine">{inventory.data.sources.news.how}</p> : null}
        <SourcePicker />
      </section>

      <section className="tn-panel">
        <h2>การเช็กครั้งล่าสุดในเครื่องนี้</h2>
        {last ? (
          <>
            <p className="tn-fine">
              {last.ticker} ช่วง {thaiDate(last.period.start)} ถึง {thaiDate(last.period.end)} <DataPill mode={last.data_mode} />
            </p>
            <TraceList trace={last.trace} />
          </>
        ) : (
          <p className="tn-fine">ยังไม่มีการเช็ก ลองจดเหตุผลแล้วข้ามไปวันที่ราคาลงในหน้าไทนี่ก่อน</p>
        )}
      </section>

      <section className="tn-panel">
        <h2>ตัวเลขจากการลองใช้ในเครื่องนี้</h2>
        <p className="tn-fine">
          จดจนจบแล้ว {notes.length} รายการ{average !== null ? ` ใช้เวลาเฉลี่ย ${average} วินาทีต่อรายการ` : ""}
        </p>
        <p className="tn-fine">ต้นแบบนับเวลาตั้งแต่เลือกหุ้นจนกดระดับราคา และเก็บไว้ในเครื่องนี้ ยังไม่ได้ส่งขึ้นระบบกลาง</p>
      </section>

      <section className="tn-panel">
        <h2>ส่วนที่เป็นของจำลอง</h2>
        <p className="tn-fine">{SIMULATED_NOTE} และการที่ไทนี่ทักมาเองเมื่อราคาลง ซึ่งในต้นแบบผู้ใช้กดข้ามวันเอง</p>
        <p className="tn-fine">
          หน้าอื่นของ WhyMove ซึ่งเป็นระบบตามข่าวข้างหลังไทนี่: <a href="#/news">ข่าววันนี้</a>{" "}
          <a href="#/alerts">แจ้งเตือน</a> <a href="#/settings">ตั้งค่า</a>
        </p>
      </section>
    </div>
  );
}
