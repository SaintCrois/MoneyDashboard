import { useState } from "react";
import { useLoad, useStored } from "../hooks";
import { tinyApi, type FeedPreview, type PullResult } from "../tinyApi";
import { dayRange } from "./BehindPanel";
import { OUTLETS_KEY } from "./model";

/** Choose which news sources a check uses; in team mode, add feeds and pull them. */

export function SourcePicker() {
  const [state, reload] = useLoad(() => tinyApi.sources(), []);
  const [chosen, setChosen] = useStored<string[] | null>(OUTLETS_KEY, null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<"" | "preview" | "add" | "pull">("");
  const [found, setFound] = useState<FeedPreview | null>(null);
  const [pulled, setPulled] = useState<PullResult | null>(null);
  const [problem, setProblem] = useState("");

  if (state.status === "loading") return <p className="tn-fine">กำลังอ่านรายชื่อแหล่งข่าว</p>;
  if (state.status === "error") return <p className="tn-fine">อ่านรายชื่อแหล่งข่าวไม่ได้ ลองเปิดหน้านี้ใหม่</p>;
  const { sources, editable } = state.data;
  const all = sources.map((source) => source.name);
  const used = chosen ?? all;

  function toggle(target: string) {
    const next = used.includes(target) ? used.filter((n) => n !== target) : [...used, target];
    setChosen(next.length === all.length ? null : next);
  }

  /** Run one team-only action, showing the backend's own words when it refuses. */
  function run(kind: "preview" | "add" | "pull", action: () => Promise<void>) {
    setBusy(kind);
    setProblem("");
    action()
      .catch((error: Error) => setProblem(/^\d+$/.test(error.message) ? "ทำไม่สำเร็จ ลองอีกครั้ง" : error.message))
      .finally(() => setBusy(""));
  }

  const pullable = sources.filter((source) => source.pulling && used.includes(source.name)).map((source) => source.name);

  return (
    <div className="tn-stack">
      <p className="tn-fine">
        ติ๊กแหล่งที่อยากให้ไทนี่ใช้ตอนเช็ก ตอนนี้ใช้ {used.length} จาก {all.length} แหล่ง ตัวเลือกนี้เก็บในเบราว์เซอร์ของคุณ และมีผลกับการเช็กครั้งถัดไป
      </p>
      <div className="tn-row">
        <button type="button" className="tn-btn tn-btn-ghost" disabled={chosen === null} onClick={() => setChosen(null)}>
          ใช้ทุกแหล่ง
        </button>
        <button type="button" className="tn-btn tn-btn-ghost" disabled={used.length === 0} onClick={() => setChosen([])}>
          ไม่ใช้สักแหล่ง
        </button>
      </div>

      <div className="tn-table-wrap">
        <table className="tn-table">
          <thead>
            <tr>
              <th>ใช้</th>
              <th>แหล่งข่าว</th>
              <th>เว็บต้นทาง</th>
              <th>ข่าวที่เก็บไว้</th>
              <th>ช่วงวันที่ของข่าว</th>
              <th>ดึงอัตโนมัติ</th>
            </tr>
          </thead>
          <tbody>
            {sources.map((source) => (
              <tr key={source.name}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`ใช้ข่าวจาก ${source.name}`}
                    checked={used.includes(source.name)}
                    onChange={() => toggle(source.name)}
                  />
                </td>
                <td>
                  {source.name}
                  {source.custom ? <span className="tn-pill tn-pill-quiet">เพิ่มเอง</span> : null}
                </td>
                <td>{source.site ?? "ไม่ได้บันทึก"}</td>
                <td>{source.articles}</td>
                <td>{dayRange(source.first_day, source.last_day)}</td>
                <td>
                  {source.pulling ? "ดึงจาก RSS" : "ไม่ได้ดึง"}
                  {source.custom && editable ? (
                    <button
                      type="button"
                      className="tn-linkbtn"
                      onClick={() => run("add", () => tinyApi.removeSource(source.name).then(() => reload()))}
                    >
                      เอาออก
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editable ? (
        <div className="tn-stack">
          <h3>เพิ่มแหล่งข่าวใหม่</h3>
          <div className="tn-row">
            <label className="tn-field">
              <span>ชื่อแหล่ง</span>
              <input type="text" value={name} maxLength={60} placeholder="เช่น ข่าวหุ้น ก" onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="tn-field tn-field-grow">
              <span>ที่อยู่ RSS หรือ Atom (ขึ้นต้นด้วย https://)</span>
              <input
                type="url"
                value={url}
                maxLength={500}
                placeholder="https://"
                onChange={(e) => {
                  setUrl(e.target.value);
                  setFound(null);
                }}
              />
            </label>
            <button
              type="button"
              className="tn-btn tn-btn-ghost"
              disabled={!url.trim() || busy !== ""}
              onClick={() => run("preview", () => tinyApi.previewSource(url).then(setFound))}
            >
              {busy === "preview" ? "กำลังลองดึง" : "ลองดึงก่อน"}
            </button>
            <button
              type="button"
              className="tn-btn tn-btn-primary"
              disabled={!found || name.trim().length < 2 || busy !== ""}
              onClick={() =>
                run("add", () =>
                  tinyApi.addSource(name, url).then(() => {
                    setName("");
                    setUrl("");
                    setFound(null);
                    reload();
                  }),
                )
              }
            >
              เพิ่มแหล่งนี้
            </button>
          </div>
          {found ? (
            <p className="tn-fine">
              อ่านได้ {found.items} ข่าว {dayRange(found.oldest, found.newest)} เช่น {found.samples.join(" / ")}
            </p>
          ) : null}

          <div className="tn-row">
            <button
              type="button"
              className="tn-btn tn-btn-ghost"
              disabled={!pullable.length || busy !== ""}
              onClick={() =>
                run("pull", () =>
                  tinyApi.pullSources(pullable).then((result) => {
                    setPulled(result);
                    reload();
                  }),
                )
              }
            >
              {busy === "pull" ? "กำลังดึงข่าว" : `ดึงข่าวล่าสุดจาก ${pullable.length} แหล่งที่ติ๊ก`}
            </button>
          </div>
          {pulled ? (
            <p className="tn-fine">
              ได้ข่าวใหม่ {pulled.ingested} ข่าว ข้ามข่าวซ้ำ {pulled.skipped_duplicate} ข่าว{" "}
              {pulled.sources.filter((r) => r.error).length ? `ดึงไม่สำเร็จ ${pulled.sources.filter((r) => r.error).length} แหล่ง` : ""}
            </p>
          ) : null}
          <p className="tn-fine">RSS ให้เฉพาะข่าวล่าสุดของแต่ละแหล่ง ข่าวย้อนหลังของปี 67 ถึง 68 ต้องเพิ่มด้วยวิธีอื่น</p>
        </div>
      ) : (
        <p className="tn-fine">การเพิ่มแหล่งใหม่และการสั่งดึงข่าวเปิดเฉพาะตอนรันในเครื่องของทีม ลิงก์นี้เลือกได้ว่าจะใช้แหล่งไหน</p>
      )}
      {problem ? (
        <p className="tn-problem" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
