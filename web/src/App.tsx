import { useEffect, useRef } from "react";
import { Bell, Briefcase, LayoutDashboard, ListChecks, MessageCircle, Monitor, Newspaper, Settings, Smartphone } from "lucide-react";
import { type Level } from "./api";
import { useRoute, useStored } from "./hooks";
import { HoldingsPage } from "./pages/Holdings";
import { StockPage } from "./pages/Stock";
import { NewsPage } from "./pages/News";
import { AlertsPage } from "./pages/Alerts";
import { SettingsPage } from "./pages/Settings";
import { TinyHowPage, TinyNotesPage, TinyPage } from "./pages/Tiny";
import { Mascot } from "./Mascot";

const DEFAULT_HOLDINGS = ["PTT", "KBANK", "IVL", "CPALL"];

// Tiny's pages lead. WhyMove's pages follow: they are the news engine behind Tiny.
// The bottom dock on narrow screens shows the first five; the rest are linked from the "ระบบ" page.
const NAV = [
  { key: "", label: "ไทนี่", icon: MessageCircle },
  { key: "notes", label: "ภาพรวม", icon: LayoutDashboard },
  { key: "how", label: "ระบบ", icon: ListChecks },
  { key: "holdings", label: "หุ้นที่ถือ", icon: Briefcase },
  { key: "news", label: "ข่าววันนี้", icon: Newspaper },
  { key: "alerts", label: "แจ้งเตือน", icon: Bell },
  { key: "settings", label: "ตั้งค่า", icon: Settings },
];
const DOCK = NAV.slice(0, 5);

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
  const [holdings, setHoldings] = useStored<string[]>("whymove.holdings", DEFAULT_HOLDINGS);
  const [device, setDevice] = useStored<string>("whymove.device", "desktop");
  const mainRef = useRef<HTMLElement>(null);

  const section = route[0] ?? "";
  const navKey = section === "stock" ? "holdings" : section;

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [route.join("/")]);

  let page;
  if (section === "stock" && route[1]) {
    page = <StockPage ticker={route[1]} level={level} onLevel={setLevel} />;
  } else if (section === "news") {
    page = <NewsPage level={level} holdings={holdings} />;
  } else if (section === "alerts") {
    page = <AlertsPage holdings={holdings} />;
  } else if (section === "settings") {
    page = <SettingsPage level={level} onLevel={setLevel} />;
  } else if (section === "holdings") {
    page = <HoldingsPage level={level} holdings={holdings} onHoldings={setHoldings} />;
  } else if (section === "notes") {
    page = <TinyNotesPage />;
  } else if (section === "how") {
    page = <TinyHowPage />;
  } else {
    page = <TinyPage />;
  }

  return (
    <div className="stage" data-device={device}>
      <div className="app">
        <div className="shell">
          <nav className="rail" aria-label="เมนูหลัก">
            <a className="rail-logo" href="#/">
              <BrandMark />
              <span className="rail-name">ไทนี่</span>
            </a>
            {NAV.map(({ key, label, icon: Icon }) => (
              <a key={key} className="rail-item" href={`#/${key}`} aria-current={navKey === key ? "page" : undefined}>
                <Icon aria-hidden size={20} strokeWidth={1.75} />
                {label}
              </a>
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

          <main className={section === "" ? "main main-fill" : "main"} ref={mainRef}>
            <div className="page">{page}</div>
            <p className="disclaimer">
              ไทนี่ช่วยให้ทบทวนเหตุผลของตัวเอง และ WhyMove ช่วยให้เห็นว่าข่าวเกี่ยวกับหุ้นยังไง ทั้งสองอย่างไม่ได้แนะนำให้ซื้อ ขาย หรือถือ ตอนนี้ระบบจับคู่ข่าวจากคำที่อยู่ในข่าว ยังไม่ได้ใช้ AI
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
