import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bell, Building2, LayoutDashboard, ListChecks, MessageCircle, Monitor, Settings, Smartphone } from "lucide-react";
import { type Level } from "./api";
import { useRoute, useStored } from "./hooks";
import { StockPage } from "./pages/Stock";
import { NewsPage } from "./pages/News";
import { SettingsPage } from "./pages/Settings";
import { TinyAlertsPage, TinyCheckPage, TinyHowPage, TinyNotesPage, TinyPage, TinyTrinityPage } from "./pages/Tiny";
import { Mascot } from "./Mascot";
import { isNote } from "./tinyApi";

/**
 * "My stocks" is one list: the stocks recorded with Tiny, kept in this browser. The news and
 * alert pages read it here. (An earlier separate list of held stocks was folded into the dashboard.)
 */
function recordedTickers(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem("tiny.notes") ?? "[]");
    return Array.isArray(stored) ? [...new Set(stored.filter(isNote).map((note) => note.ticker))] : [];
  } catch {
    return [];
  }
}

// The menu has two groups. First what a user of Tiny needs: the chat, their dashboard, settings.
// Then the pages that show how the product works, for people judging it. The older WhyMove pages
// (today's news) is still at #/news and is linked from the "ระบบ" page. On a phone the bottom bar
// holds five places at most, so "ระบบ" stays in the side menu only; the chat's "ดูเบื้องหลัง" links to it.
const NAV = [
  { key: "", label: "ไทนี่", icon: MessageCircle, group: "user" },
  { key: "notes", label: "ภาพรวม", icon: LayoutDashboard, group: "user" },
  { key: "alerts", label: "แจ้งเตือน", icon: Bell, group: "user" },
  { key: "settings", label: "ตั้งค่า", icon: Settings, group: "user" },
  { key: "trinity", label: "Trinity", icon: Building2, group: "judge" },
  { key: "how", label: "ระบบ", icon: ListChecks, group: "judge" },
];
const DOCK = NAV.filter((item) => item.key !== "how");

/** Desktop or phone-width preview of the app, for the demo. */
function DeviceSwitch({ device, onChange }: { device: string; onChange: (d: string) => void }) {
  return (
    <div className="device-switch" role="group" aria-label="ขนาดหน้าจอที่แสดง">
      <button type="button" aria-pressed={device === "desktop"} onClick={() => onChange("desktop")}>
        <Monitor aria-hidden size={16} />
        จอคอม
      </button>
      <button type="button" aria-pressed={device === "phone"} onClick={() => onChange("phone")}>
        <Smartphone aria-hidden size={16} />
        มือถือ
      </button>
    </div>
  );
}

function BrandMark() {
  return (
    <span className="brand-mark">
      <Mascot size={32} plain />
    </span>
  );
}

export function App() {
  const route = useRoute();
  const [level, setLevel] = useStored<Level>("whymove.level", "medium");
  const [device, setDevice] = useStored<string>("whymove.device", "desktop");
  const mainRef = useRef<HTMLElement>(null);

  const section = route[0] ?? "";
  // Old links to the holdings page land on the dashboard that replaced it.
  // The full view of one check belongs to the chat it was opened from.
  const navKey = section === "stock" || section === "holdings" ? "notes" : section === "check" ? "" : section;
  // Read again on every page change, so a stock recorded in the chat shows up on the other pages.
  const holdings = useMemo(recordedTickers, [route.join("/")]);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [route.join("/")]);

  let page: ReactNode = null;
  if (section === "stock" && route[1]) {
    page = <StockPage ticker={route[1]} level={level} onLevel={setLevel} />;
  } else if (section === "news") {
    page = <NewsPage level={level} holdings={holdings} />;
  } else if (section === "alerts") {
    page = <TinyAlertsPage />;
  } else if (section === "settings") {
    page = <SettingsPage level={level} onLevel={setLevel} />;
  } else if (section === "notes" || section === "holdings") {
    page = <TinyNotesPage />;
  } else if (section === "how") {
    page = <TinyHowPage />;
  } else if (section === "trinity") {
    page = <TinyTrinityPage />;
  } else if (section === "check") {
    page = <TinyCheckPage />;
  }
  // Any other address is the chat. Once it has been opened it stays alive, hidden, while other
  // pages are open, so coming back finds the conversation as it was left. A reload starts it again.
  const home = page === null;
  const [chatOpened, setChatOpened] = useState(home);
  useEffect(() => {
    if (home) setChatOpened(true);
  }, [home]);

  return (
    <div className="stage" data-device={device}>
      <div className="app">
        <div className="shell">
          <nav className="rail" aria-label="เมนูหลัก">
            <a className="rail-logo" href="#/">
              <BrandMark />
              <span className="rail-name">ไทนี่</span>
            </a>
            {NAV.map(({ key, label, icon: Icon, group }, index) => (
              <Fragment key={key}>
                {group === "judge" && NAV[index - 1]?.group !== "judge" ? <p className="rail-group">เบื้องหลัง</p> : null}
                <a className="rail-item" href={`#/${key}`} aria-current={navKey === key ? "page" : undefined}>
                  <Icon aria-hidden size={20} strokeWidth={1.75} />
                  {label}
                </a>
              </Fragment>
            ))}
            <div className="rail-foot">
              <DeviceSwitch device={device} onChange={setDevice} />
            </div>
          </nav>

          <header className="topbar">
            <a className="brand" href="#/">
              <BrandMark />
              น้องไทนี่
            </a>
            <DeviceSwitch device={device} onChange={setDevice} />
          </header>

          <main className={home ? "main main-fill" : "main"} ref={mainRef}>
            {home || chatOpened ? (
              <div className="page" hidden={!home}>
                <TinyPage />
              </div>
            ) : null}
            {home ? null : <div className="page">{page}</div>}
            <p className="disclaimer">
              ไทนี่ช่วยให้ทบทวนเหตุผลของตัวเอง และ WhyMove ช่วยให้เห็นว่าข่าวเกี่ยวกับหุ้นยังไง ทั้งสองอย่างไม่ได้แนะนำให้ซื้อ ขาย หรือถือ ระบบจับคู่ข่าวจากคำที่อยู่ในข่าว และใช้ AI อ่านเฉพาะเมื่อคุณกดขอ
            </p>
          </main>

          <nav className="tabbar" aria-label="เมนูหลัก">
            {DOCK.map(({ key, label, icon: Icon }) => (
              <a key={key} href={`#/${key}`} aria-current={navKey === key ? "page" : undefined}>
                <Icon aria-hidden size={20} strokeWidth={1.75} />
                {label}
              </a>
            ))}
          </nav>
        </div>
      </div>
    </div>
  );
}
