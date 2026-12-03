/** น้องไทนี่: the triangle mascot holding a note. Decorative unless a label is given. */
/** `plain` leaves out the note and the shadow, so the figure is symmetric: use it for the logo. */
export function Mascot({ size = 40, label, plain = false }: { size?: number; label?: string; plain?: boolean }) {
  return (
    <svg
      className="mascot"
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {plain ? null : <ellipse className="mascot-shade" cx="60" cy="111" rx="30" ry="5" />}
      <ellipse className="mascot-foot" cx="46" cy="104" rx="9" ry="4.5" />
      <ellipse className="mascot-foot" cx="74" cy="104" rx="9" ry="4.5" />
      <path className="mascot-body" d="M60 22 L100 94 L20 94 Z" strokeWidth="18" strokeLinejoin="round" />
      <ellipse className="mascot-belly" cx="60" cy="86" rx="21" ry="13" />
      <circle className="mascot-eye" cx="48" cy="62" r="5.2" />
      <circle className="mascot-eye" cx="72" cy="62" r="5.2" />
      <circle className="mascot-glint" cx="49.8" cy="60.2" r="1.7" />
      <circle className="mascot-glint" cx="73.8" cy="60.2" r="1.7" />
      <ellipse className="mascot-cheek" cx="39" cy="71" rx="5" ry="3" />
      <ellipse className="mascot-cheek" cx="81" cy="71" rx="5" ry="3" />
      <path className="mascot-mouth" d="M54 71 Q60 77 66 71" fill="none" strokeWidth="2.6" strokeLinecap="round" />
      {plain ? null : (
        <>
        <g transform="rotate(9 98 80)">
          <rect className="mascot-note" x="86" y="64" width="26" height="30" rx="3" strokeWidth="1.5" />
          <path className="mascot-note-lines" d="M91 73 H107 M91 79 H107 M91 85 H101" strokeWidth="1.8" strokeLinecap="round" />
        </g>
        <path className="mascot-arm" d="M84 88 L92 84" strokeWidth="7" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}
