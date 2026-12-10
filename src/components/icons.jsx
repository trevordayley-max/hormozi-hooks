// Small inline icons. All are decorative: the buttons that use them carry their own labels.

const base = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'square', strokeLinejoin: 'miter', 'aria-hidden': true, focusable: false }

export const IconStar = ({ filled = false }) => (
  <svg {...base} fill={filled ? 'currentColor' : 'none'}>
    <path d="M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.2 6.4 20.3l1.2-6.3L3 9.6l6.3-.8z" />
  </svg>
)
export const IconCopy = () => (
  <svg {...base}>
    <path d="M9 9h11v11H9z" />
    <path d="M5 15H4V4h11v1" />
  </svg>
)
export const IconCheck = () => (
  <svg {...base}>
    <path d="M4 12.5l5 5L20 6.5" />
  </svg>
)
export const IconDownload = () => (
  <svg {...base}>
    <path d="M12 4v11M7 11l5 5 5-5M4 20h16" />
  </svg>
)
export const IconChevron = () => (
  <svg {...base} className="chevron">
    <path d="M6 9l6 6 6-6" />
  </svg>
)
export const IconSpark = () => (
  <svg {...base}>
    <path d="M13 3L5 14h6l-1 7 8-11h-6z" />
  </svg>
)
export const IconBooks = () => (
  <svg {...base}>
    <path d="M4 4h5v16H4zM9 4h5v16H9zM15.5 6l4-1 3 14.5-4 1z" />
  </svg>
)
export const IconQuote = () => (
  <svg {...base}>
    <path d="M4 5h16v11h-8l-5 4v-4H4z" />
  </svg>
)
export const IconGear = () => (
  <svg {...base}>
    <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
    <path d="M14 4.5h4v5h-4zM6 14.5h4v5H6z" />
  </svg>
)
export const IconRefresh = () => (
  <svg {...base}>
    <path d="M20 5v6h-6M4 19v-6h6" />
    <path d="M19.5 11A8 8 0 0 0 5.6 7.6M4.5 13a8 8 0 0 0 13.9 3.4" />
  </svg>
)
export const IconUpload = () => (
  <svg {...base} width="28" height="28">
    <path d="M12 16V5M7 9l5-5 5 5M4 20h16" />
  </svg>
)
export const IconFilter = () => (
  <svg {...base}>
    <path d="M3 5h18M6 12h12M10 19h4" />
  </svg>
)
