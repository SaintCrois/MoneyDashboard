import { useState } from "react";
import { useLoad } from "../hooks";
import { tinyApi, todayIso, type ImportResult, type NewsRow } from "../tinyApi";
import { dayRange } from "./BehindPanel";

/** Team mode: add hand-collected news for an earlier period, one article or a CSV. */

export const EMPTY_ROW: NewsRow = { published: "", source: "", title: "", url: "", summary: "" };
export const CSV_TEMPLATE =
  "published,source,title,url,summary\n2025-03-14,ชื่อสำนักข่าว,หัวข้อข่าวตามต้นทาง,https://example.com/news/123,สรุปสั้น ๆ ด้วยคำของเราเอง (เว้นว่างได้)\n";
export const NEWS_GOAL = 10;

export function NewsCollector() {
  const [demo, reload] = useLoad(() => tinyApi.demo(), []);
  const [row, setRow] = useState<NewsRow>(EMPTY_ROW);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [problem, setProblem] = useState("");

  if (demo.status !== "ready") return <p className="tn-fine">กำลังนับข่าวของช่วงที่ใช้สาธิต</p>;
  const { stocks, editable } = demo.data;
  const complete = row.published && row.source.trim() && row.title.trim().length >= 5 && row.url.trim();

  function send(action: () => Promise<ImportResult>, after?: () => void) {
    setBusy(true);
    setProblem("");
    action()
      .then((done) => {
        setResult(done);
        after?.();
        reload();
      })
      .catch((error: Error) => setProblem(/^\d+$/.test(error.message) ? "ทำไม่สำเร็จ ลองอีกครั้ง" : error.message))
      .finally(() => setBusy(false));
  }

  const field = (key: keyof NewsRow) => (event: { target: { value: string } }) => setRow({ ...row, [key]: event.target.value });

  return (
    <div className="tn-stack">
      <p className="tn-fine">
        RSS ให้เฉพาะข่าวล่าสุด ข่าวของช่วงที่หุ้นลงจึงต้องมีคนรวบรวมมา เป้าคือหุ้นละอย่างน้อย {NEWS_GOAL} ข่าวที่เอ่ยชื่อบริษัท
      </p>
      <div className="tn-table-wrap">
        <table className="tn-table">
          <thead>
            <tr>
              <th>หุ้น</th>
              <th>ช่วงที่ใช้สาธิต</th>
              <th>ข่าวที่เก็บไว้ในช่วงนี้</th>
              <th>เอ่ยชื่อบริษัท</th>
              <th>เกี่ยวกับธุรกิจ</th>
              <th>เทียบกับเป้า</th>
            </tr>
          </thead>
          <tbody>
            {stocks.map((stock) => (
              <tr key={stock.ticker}>
                <td>{stock.ticker}</td>
                <td>{dayRange(stock.window.start, stock.window.end)}</td>
                <td>{stock.news.in_window}</td>
                <td>{stock.news.named}</td>
                <td>{stock.news.related}</td>
                <td>
                  <span className={`tn-pill ${stock.news.named >= NEWS_GOAL ? "tn-pill-ok" : "tn-pill-flag"}`}>
                    {stock.news.named >= NEWS_GOAL ? "ครบแล้ว" : `ขาดอีก ${NEWS_GOAL - stock.news.named}`}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editable ? (
        <div className="tn-stack">
          <h3>เพิ่มข่าวทีละชิ้น</h3>
          <div className="tn-row">
            <label className="tn-field">
              <span>วันที่ของข่าว</span>
              <input type="date" value={row.published} max={todayIso()} onChange={field("published")} />
            </label>
            <label className="tn-field">
              <span>สำนักข่าว</span>
              <input type="text" value={row.source} maxLength={120} onChange={field("source")} />
            </label>
            <label className="tn-field tn-field-grow">
              <span>หัวข้อข่าวตามต้นทาง</span>
              <input type="text" value={row.title} maxLength={500} onChange={field("title")} />
            </label>
          </div>
          <div className="tn-row">
            <label className="tn-field tn-field-grow">
              <span>ลิงก์ไปที่ข่าวต้นทาง</span>
              <input type="url" value={row.url} maxLength={2000} placeholder="https://" onChange={field("url")} />
            </label>
            <label className="tn-field tn-field-grow">
              <span>สรุปด้วยคำของเราเอง (เว้นว่างได้)</span>
              <input type="text" value={row.summary} maxLength={2000} onChange={field("summary")} />
            </label>
            <button
              type="button"
              className="tn-btn tn-btn-primary"
              disabled={!complete || busy}
              onClick={() => send(() => tinyApi.addNews(row), () => setRow({ ...EMPTY_ROW, source: row.source }))}
            >
              เพิ่มข่าวนี้
            </button>
          </div>

          <h3>หรือนำเข้าหลายชิ้นจากไฟล์ CSV</h3>
          <div className="tn-row">
            <label className="tn-field">
              <span>ไฟล์ที่มีคอลัมน์ published, source, title, url, summary</span>
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) file.text().then((text) => send(() => tinyApi.importNews(text)));
                }}
              />
            </label>
            <a className="tn-btn tn-btn-ghost" download="replay_news_template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`}>
              ดาวน์โหลดไฟล์ตัวอย่าง
            </a>
          </div>
          {result ? (
            <p className="tn-fine">
              เพิ่มได้ {result.added} ข่าว ข้ามข่าวที่มีลิงก์ซ้ำ {result.skipped_duplicate} ข่าว
              {result.errors.length
                ? ` มีปัญหา ${result.errors.length} แถว: ${result.errors
                    .slice(0, 4)
                    .map((error) => `แถว ${error.row} ${error.problem}`)
                    .join(" / ")}`
                : ""}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="tn-fine">การเพิ่มข่าวเปิดเฉพาะตอนรันในเครื่องของทีม</p>
      )}
      {problem ? (
        <p className="tn-problem" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
