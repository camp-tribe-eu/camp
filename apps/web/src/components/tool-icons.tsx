// Icons for the "where to go next" cards on the tools pages. One place, so
// the three pages share the same drawings.
const SVG = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  'aria-hidden': true,
} as const;

export function TentIcon() {
  return (
    <svg {...SVG}>
      <path d="M12 3.5 3 19.5h18L12 3.5Z" strokeLinejoin="round" />
      <path d="M12 9.5 7.5 19.5h9L12 9.5Z" strokeLinejoin="round" />
    </svg>
  );
}

export function ListIcon() {
  return (
    <svg {...SVG}>
      <path d="M8 4.5H6.5A1.5 1.5 0 0 0 5 6v13.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H16" />
      <rect x="8" y="2.5" width="8" height="4" rx="1.2" />
      <path d="m8.5 11.5 1.6 1.6 3.2-3.2M8.5 16.5l1.6 1.6 3.2-3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MapIcon() {
  return (
    <svg {...SVG}>
      <path d="m3 6.5 6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5V6.5Z" strokeLinejoin="round" />
      <path d="M9 4v13.5M15 6.5V20" />
    </svg>
  );
}

export function CalculatorIcon() {
  return (
    <svg {...SVG}>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <rect x="8" y="6" width="8" height="3.5" rx=".6" />
      <path d="M8.5 13h.01M12 13h.01M15.5 13h.01M8.5 17h.01M12 17h.01M15.5 17h.01" strokeLinecap="round" strokeWidth="2" />
    </svg>
  );
}
