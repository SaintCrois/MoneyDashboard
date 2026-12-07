import { Fragment, type ReactNode } from "react";

/**
 * The phrases of a text. A number stays with the word it counts ("4 ตัว", "70% ของพอร์ต"),
 * and a date stays in one piece ("16 มิ.ย. 68"). The text itself is not changed.
 */
export function units(text: string): string[] {
  // `open` is false once a date has its year: the next word starts a new phrase.
  const out: { text: string; open: boolean }[] = [];
  for (const part of text.split(" ").filter(Boolean)) {
    const last = out[out.length - 1];
    const before = last?.text.split(" ").pop() ?? "";
    if (last?.open && /^\d{2,4}$/.test(part) && before.endsWith(".")) {
      last.text += ` ${part}`;
      last.open = false;
    } else if (last?.open && /^[\d.,+-]+%?$/.test(before)) {
      last.text += ` ${part}`;
    } else {
      out.push({ text: part, open: true });
    }
  }
  return out.map((unit) => unit.text);
}

/**
 * Thai has no spaces between words, so a browser may end a line in the middle of a phrase.
 * The copy in this app puts a space between phrases; this keeps each phrase whole, so a
 * line can only end at one of those spaces. A phrase longer than the line still wraps.
 * A `lead` (a label such as "ทำไม") stays on the same line as the first phrase it introduces.
 */
export function Phrases({ text, lead }: { text: string; lead?: ReactNode }) {
  const parts = units(text);
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          <span className="tn-ph">
            {index === 0 && lead ? <>{lead} </> : null}
            {part}
          </span>
          {index < parts.length - 1 ? " " : null}
        </Fragment>
      ))}
    </>
  );
}
