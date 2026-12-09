import { RotateCcw } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useLoad, useStored } from "../hooks";
import { checkProblem, isNote, thaiDate, tinyApi, type AiAsk, type Demo, type Inventory, type Note } from "../tinyApi";
import { BehindPanel } from "../tiny/BehindPanel";
import { FlowMap } from "../tiny/FlowMap";
import { Chat } from "../tiny/Chat";
import { CheckCard, DataPill, TraceList } from "../tiny/CheckCard";
import { GuideBar, RESTART_HINT } from "../tiny/GuideBar";
import { Overview } from "../tiny/Overview";
import { Alerts } from "../tiny/Alerts";
import { NewsCollector } from "../tiny/NewsCollector";
import { SourcePicker } from "../tiny/SourcePicker";
import { type Behind, type Call, type CardPart, EMPTY_BEHIND, FULL_CHECK_KEY, type FullCheck, OUTLETS_KEY, type Portfolio, PORTFOLIO_KEY, SHOW_PART_EVENT, type LastCheck, SIMULATED_NOTE } from "../tiny/model";
import { Countable, LineAndWeb, ResponsibleChecks } from "../tiny/Responsible";
import { ConflictGuards, CustomerPortfolio, HandoffSample, RevenueLines, TrinityGains, WhyTheyBought } from "../tiny/TrinityView";
import { weightOf } from "../tiny/insight";

/**
 * Tiny's pages: the chat, the full view of one check, the dashboard of what was recorded,
 * what the broker gets, and how the system works.
 */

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
  // Wide screens: the chat stands alone until someone asks to see what happens behind it.
  const [behindOpen, setBehindOpen] = useStored<boolean>("tiny.behindOpen", false);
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
          <GuideBar
            step={behind.step}
            playing={auto}
            started={behind.started}
            behindOpen={behindOpen === true}
            onBehind={() => setBehindOpen(behindOpen !== true)}
            onPlay={() => restart(true)}
            onRestart={() => restart(false)}
          />

          <div className="tn-home-bar">
            <div className="tn-switch" role="group" aria-label="เลือกมุมที่จะดู">
              <button type="button" aria-pressed={view === "chat"} onClick={() => setView("chat")}>
                แชตกับไทนี่
              </button>
              <button type="button" aria-pressed={view === "behind"} onClick={() => setView("behind")}>
                เบื้องหลัง
              </button>
            </div>
            {/* On a narrow screen the guide is folded, so the button that clears the chat sits here. */}
            {behind.started && !auto ? (
              <button type="button" className="tn-btn tn-btn-ghost tn-home-reset" title={RESTART_HINT} onClick={() => restart(false)}>
                <RotateCcw aria-hidden size={15} />
                เริ่มใหม่
              </button>
            ) : null}
          </div>

          <div className="tn-layout" data-view={view} data-behind={behindOpen === true}>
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

export function TinyAlertsPage() {
  return (
    <div className="tn">
      <header className="tn-head">
        <h1>แจ้งเตือน</h1>
        <p>เมื่อสัญญาณที่คุณตั้งไว้เกิดขึ้น ไทนี่จะส่งข้อความหา ให้กลับมาดูว่าเหตุผลที่จดไว้ยังจริงอยู่ไหม</p>
      </header>
      <Alerts />
    </div>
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

/**
 * One check in full: what the button on the chat card opens, the way a LINE message opens
 * the web. It shows exactly the result the chat showed, and can ask for the AI reading too.
 */
export function TinyCheckPage() {
  const [full, setFull] = useStored<FullCheck | null>(FULL_CHECK_KEY, null);
  const [outlets] = useStored<string[] | null>(OUTLETS_KEY, null);
  const [portfolio] = useStored<Portfolio | null>(PORTFOLIO_KEY, null);
  const [problem, setProblem] = useState("");
  const usable = !!full && isNote(full.note) && !!full.result?.reasons && !!full.result?.evidence;

  function askAi(ask: AiAsk): Promise<void> {
    if (!full) return Promise.resolve();
    setProblem("");
    return tinyApi.check(full.note, full.result.period.end, outlets, ask).then((result) => setFull({ note: full.note, result }));
  }
  function runAgain() {
    if (!full) return;
    tinyApi.check(full.note, full.result.period.end, outlets).then(
      (result) => setFull({ note: full.note, result }),
      (error: unknown) => setProblem(checkProblem(error)),
    );
  }

  return (
    <div className="tn">
      <header className="tn-head">
        <h1>ผลเช็กแบบเต็ม</h1>
        <p>
          หน้านี้คือสิ่งที่เปิดจากปุ่มบนการ์ดในแชต มีทุกสัญญาณ วิธีเทียบราคา รายการข่าว ข้อจำกัด และบันทึกทีละขั้น <a href="#/">กลับไปที่แชต</a>
        </p>
      </header>
      {usable && full ? (
        <>
          <div className="tn-note">
            <CheckCard note={full.note} result={full.result} onAskAi={askAi} variant="full" weight={weightOf(portfolio, full.note.ticker)} />
          </div>
          <p className="tn-fine">
            ผลนี้เป็นของการเช็ก ณ {thaiDate(full.result.period.end)}{" "}
            <button type="button" className="tn-linkbtn" onClick={runAgain}>
              เช็กใหม่อีกครั้ง
            </button>{" "}
            {problem}
          </p>
        </>
      ) : (
        <section className="tn-panel">
          <p>ยังไม่มีผลเช็กให้เปิด</p>
          <p className="tn-fine">
            ไปที่หน้า <a href="#/">ไทนี่</a> จดเหตุผลแล้วเช็ก จากนั้นกด เปิดดูเต็มในเว็บ บนการ์ด
          </p>
        </section>
      )}
    </div>
  );
}

/** What the broker gets: three gains, which line of revenue each touches, the guards, and two views from the broker's side. */
export function TinyTrinityPage() {
  return (
    <div className="tn">
      <header className="tn-head">
        <h1>Trinity ได้อะไรจากไทนี่</h1>
        <p>ผู้ใช้ได้เครื่องมือที่จำเหตุผลและเช็กให้ ส่วนหน้านี้คือสิ่งที่บริษัทหลักทรัพย์ได้ และสิ่งที่ยังต้องพิสูจน์</p>
      </header>

      <section className="tn-panel">
        <h2>สามอย่างที่ Trinity ได้</h2>
        <TrinityGains />
      </section>

      <section className="tn-panel">
        <h2>ลูกค้าซื้อเพราะอะไร</h2>
        <WhyTheyBought />
      </section>

      <section className="tn-panel">
        <h2>พอร์ตของลูกค้า</h2>
        <CustomerPortfolio />
      </section>

      <section className="tn-panel">
        <h2>จอที่ผู้แนะนำการลงทุนเห็นตอนรับช่วง</h2>
        <HandoffSample />
      </section>

      <section className="tn-panel">
        <h2>เกี่ยวกับรายได้แถวไหน</h2>
        <RevenueLines />
      </section>

      <section className="tn-panel">
        <h2>กันผลประโยชน์ทับซ้อนยังไง</h2>
        <ConflictGuards />
      </section>
    </div>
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
          {!canAsk ? <p className="tn-fine">เซิร์ฟเวอร์นี้ยังไม่ได้ตั้งรหัสเข้าใช้ จึงยังไม่มีใครเรียก AI ด้วยคีย์ของเซิร์ฟเวอร์ได้</p> : null}
        </div>
      )}
      <p className="tn-fine">
        ใครก็ใช้คีย์ AI ของตัวเองได้ โดยใส่ที่ <a href="#/settings">หน้าตั้งค่า</a> คีย์เก็บในเบราว์เซอร์ของเขา ส่งมาเฉพาะตอนกดให้ AI อ่าน
        เซิร์ฟเวอร์ไม่เก็บ และไม่นับรวมในเพดานของวัน
      </p>
    </section>
  );
}

export function TinyHowPage() {
  const [inventory] = useLoad(() => tinyApi.pipeline(), []);
  const [last] = useStored<LastCheck | null>("tiny.lastCheck", null);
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
              <span>เหตุผลที่จดพร้อมสถานะของข้อมูล สิ่งที่ผู้ใช้บอกไว้เอง สัญญาณที่เกิดแล้ว และราคาเทียบกับตลาดและหุ้นกลุ่มเดียวกัน</span>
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
          <p>
            มีเรื่องที่จะทักลูกค้าที่เงียบไป ผู้แนะนำได้คุยกับลูกค้าที่ขอคุยเองพร้อมข้อมูลครบ และรู้ว่าลูกค้าซื้อเพราะอะไร รายละเอียดและสิ่งที่ยังต้องพิสูจน์อยู่ที่{" "}
            <a href="#/trinity">หน้า Trinity</a>
          </p>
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
          <p className="tn-fine">ยังไม่มีการเช็ก ลองจดเหตุผลแล้วข้ามไปวันที่สัญญาณเกิดในหน้าไทนี่ก่อน</p>
        )}
      </section>

      <section className="tn-panel">
        <h2>ตัวเลขที่นับซ้ำได้</h2>
        <Countable />
      </section>

      <section className="tn-panel">
        <h2>เทียบกับหกข้อของการใช้ AI คุยกับนักลงทุน</h2>
        <ResponsibleChecks />
      </section>

      <section className="tn-panel">
        <h2>ส่วนไหนอยู่ในแชต ส่วนไหนเปิดเว็บ</h2>
        <LineAndWeb />
      </section>

      <section className="tn-panel">
        <h2>ส่วนที่เป็นของจำลอง</h2>
        <p className="tn-fine">{SIMULATED_NOTE} และการที่ไทนี่ทักมาเองเมื่อสัญญาณเกิด ซึ่งในต้นแบบผู้ใช้กดข้ามวันเอง</p>
        <p className="tn-fine">
          หน้าอื่นของ WhyMove ซึ่งเป็นระบบตามข่าวข้างหลังไทนี่: <a href="#/news">ข่าววันนี้</a>{" "}
          <a href="#/settings">ตั้งค่า</a>
        </p>
      </section>
    </div>
  );
}
