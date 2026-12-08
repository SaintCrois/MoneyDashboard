import { type PostClaim, type PostSplit, type ReasonOption } from "../tinyApi";
import { Phrases } from "./Phrases";

/** A post the team wrote for the demo. It is not a real post and names no real person. */
export function samplePost(ticker: string): string {
  return [
    `${ticker} ตัวนี้ของดี ห้ามพลาด`,
    "ปันผลสม่ำเสมอทุกปี P/E ยังต่ำกว่าค่าเฉลี่ยของกลุ่ม",
    "ปีหน้ากำไรน่าจะโตอีกเยอะ ราคาไปต่อได้อีกไกล",
    "ใครยังไม่มีรีบเก็บก่อนตกรถ",
  ].join("\n");
}

const ORDER: PostClaim["kind"][] = ["fact", "opinion", "forecast", "unsorted"];
const SHORT: Record<PostClaim["kind"], string> = {
  fact: "ตรวจกับข้อมูลได้",
  opinion: "ความเห็นหรือคำชวน",
  forecast: "คำทำนาย",
  unsorted: "ยังไม่ได้จัดกลุ่ม",
};

/** The reasons Tiny can check that the post touches, in the order the post mentions them. */
export function touchedOptions(split: PostSplit): string[] {
  return [...new Set(split.claims.map((claim) => claim.option_id).filter(Boolean))];
}

/**
 * A pasted post, sorted. Every line shown is the post's own words. Tiny does not say whether
 * the post is true: it shows how much of it could be checked against data at all.
 */
export function PostBreakdown({ split, options }: { split: PostSplit; options: ReasonOption[] }) {
  const name = (id: string) => options.find((option) => option.id === id)?.text ?? id;
  const total = split.claims.length;
  return (
    <section className="tn-post" aria-label="โพสต์ที่แยกแล้ว">
      <header>
        <h3>โพสต์นี้แยกได้ {total} ส่วน</h3>
        <span className={`tn-pill ${split.by === "ai" ? "tn-pill-flag" : "tn-pill-quiet"}`}>{split.by === "ai" ? "AI แยกให้" : "แยกด้วยกฎคำ ไม่ได้ใช้ AI"}</span>
      </header>
      <ul className="tn-post-count" aria-label="จำนวนในแต่ละกลุ่ม">
        {ORDER.filter((kind) => split.counts[kind]).map((kind) => (
          <li key={kind} data-kind={kind}>
            <b>{split.counts[kind]}</b> {SHORT[kind]}
          </li>
        ))}
      </ul>
      {ORDER.filter((kind) => split.counts[kind]).map((kind) => (
        <div key={kind} className="tn-post-group" data-kind={kind}>
          <h4>{split.kinds[kind] ?? SHORT[kind]}</h4>
          <ul>
            {split.claims
              .filter((claim) => claim.kind === kind)
              .map((claim) => (
                <li key={claim.quote}>
                  <q>{claim.quote}</q>
                  {claim.option_id ? (
                    <span className="tn-fine">
                      <Phrases text={`ไทนี่เช็กเรื่องนี้ได้ ในข้อ "${name(claim.option_id)}"`} />
                    </span>
                  ) : kind === "fact" ? (
                    <span className="tn-fine">ไทนี่ยังไม่มีข้อมูลไว้ตรวจข้อนี้</span>
                  ) : null}
                </li>
              ))}
          </ul>
        </div>
      ))}
      {split.missing.length ? (
        <div className="tn-post-group" data-kind="missing">
          <h4>เรื่องที่โพสต์ไม่ได้พูดถึง แต่ไทนี่เช็กได้</h4>
          <ul>
            {split.missing.map((option) => (
              <li key={option.id}>{option.text}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="tn-fine">
        <Phrases text={split.note} />
        {split.ai.dropped ? ` ตัดออก ${split.ai.dropped} ข้อความที่ AI ส่งมาแต่ไม่ตรงกับคำในโพสต์` : ""}
      </p>
    </section>
  );
}
