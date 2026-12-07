import { Fragment } from "react";
import { type PortfolioRow } from "./insight";
import { type Holding } from "./model";

/** What is said wherever the portfolio appears: it is a prepared sample, not read from a picture. */
export const SAMPLE_NOTE = "ต้นแบบนี้ยังไม่ได้อ่านรูปจริง รูปและพอร์ตเป็นตัวอย่างที่เตรียมไว้";

const baht = (amount: number) => `${amount.toLocaleString("th-TH")} บาท`;

/**
 * The picture the user "sends". A plain table with a caption, not a copy of any broker's
 * screen: the prototype has no real picture to show.
 */
export function PortfolioShot({ items }: { items: Holding[] }) {
  return (
    <figure className="tn-shot">
      <figcaption>
        <span className="tn-pill tn-pill-flag">ภาพตัวอย่าง</span> รูปหน้าพอร์ต
      </figcaption>
      <table>
        <tbody>
          {items.map((item) => (
            <tr key={item.ticker}>
              <th scope="row">{item.ticker}</th>
              <td>{baht(item.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** The portfolio as a short list: each stock, its share of the money, and whether a reason is recorded for it. */
export function PortfolioList({ rows, showReasons = true }: { rows: PortfolioRow[]; showReasons?: boolean }) {
  return (
    <ul className="tn-port">
      {rows.map((row) => (
        <li key={row.ticker}>
          <span className="tn-port-name">{row.ticker}</span>
          <span className="tn-port-num">
            {row.weight}% {baht(row.amount)}
          </span>
          <span className="tn-tally-track">
            <i style={{ transform: `scaleX(${row.weight / 100})` }} />
          </span>
          {showReasons ? (
            <span className="tn-fine">
              {row.reasons.length ? (
                <>
                  <span className="tn-ph">เหตุผลที่จดไว้:</span>{" "}
                  {row.reasons.map((reason, index) => (
                    <Fragment key={reason}>
                      <span className="tn-ph">{index ? `กับ ${reason}` : reason}</span>{" "}
                    </Fragment>
                  ))}
                </>
              ) : (
                "ยังไม่ได้จดเหตุผล"
              )}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
