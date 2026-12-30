import type { ReactNode } from 'react';

const PATHS = {
  map: <path d="M9 4 3 6.5v13L9 17l6 2.5 6-2.5V4l-6 2.5L9 4Zm0 0v13m6-10.5v13" />,
  journal: <path d="M6 3h12v18H6zM6 3v18M9.5 8h5.5M9.5 12h5.5M3.5 7H7M3.5 12H7M3.5 17H7" />,
  backpack: <path d="M7 9a5 5 0 0 1 10 0v11H7zM9.5 4.8V3.5h5v1.3M9 14h6v6M9 14v6M9.5 10h5" />,
  people: (
    <path d="M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11Zm-6 8.5c.4-3.6 2.8-5.6 6-5.6s5.6 2 6 5.6M16 10.6a2.7 2.7 0 1 0-.6-5.3M17 14c2.3.4 3.7 2.1 4 4.6" />
  ),
  smile: (
    <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.5 14.2c1 1.5 2.2 2.2 3.5 2.2s2.5-.7 3.5-2.2M9 9.5v.6M15 9.5v.6" />
  ),
  phone: (
    <path d="M8 2.5h8A1.5 1.5 0 0 1 17.5 4v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5ZM10.5 18.5h3" />
  ),
  camera: (
    <path d="M4 7.5h3.5L9 5h6l1.5 2.5H20v11H4zM12 16.2a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8Z" />
  ),
  calendar: <path d="M4.5 6h15v14h-15zM4.5 10.5h15M8.5 3.5V7M15.5 3.5V7M8.5 14h2M13.5 14h2" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  mic: (
    <path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3ZM6 11a6 6 0 0 0 12 0M12 17v4" />
  ),
  micOff: (
    <path d="M9 9.5V11a3 3 0 0 0 4.6 2.5M15 11V6a3 3 0 0 0-5.7-1.3M6 11a6 6 0 0 0 9.4 4.9M18 11c0 .9-.2 1.8-.5 2.5M12 17v4M4 4l16 16" />
  ),
  chat: <path d="M4 5h16v11H11l-4.5 4V16H4zM8 9h8M8 12h5" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  back: <path d="M19 12H5m6-6-6 6 6 6" />,
  next: <path d="M5 12h14m-6-6 6 6-6 6" />,
  ahead: <path d="M12 20V4m-6 6 6-6 6 6" />,
  left: <path d="M18 20v-6a4 4 0 0 0-4-4H5m5-5-5 5 5 5" />,
  right: <path d="M6 20v-6a4 4 0 0 1 4-4h9m-5-5 5 5-5 5" />,
  stairs: <path d="M3 20h4.5v-4.5H12V11h4.5V6.5H21" />,
  door: <path d="M6 21V3.5h12V21M3.5 21h17M14.5 12v1.5" />,
  bus: (
    <path d="M5 17V6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5V17zM5 12h14M8 17v2.5M16 17v2.5M8 14.6v.1M16 14.6v.1" />
  ),
  target: (
    <path d="M12 18.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M12 12v.1" />
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  pin: (
    <path d="M12 21s6.5-6.2 6.5-11.2A6.5 6.5 0 0 0 5.5 9.8C5.5 14.8 12 21 12 21Zm0-9a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z" />
  ),
  flag: <path d="M6 21V4h11l-2 4 2 4H6" />,
  feather: (
    <path d="M4 20c2-5 5-9 9-12M20 4c-6-.5-11 1.5-12.5 6.5-.6 2-.4 3.7.5 5.5 6 .5 10-1.5 11-6 .4-2 .7-4 1-6ZM9 13h5M11.5 10H17" />
  ),
  sun: (
    <path d="M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
  ),
  moon: <path d="M19 14.5A7.6 7.6 0 0 1 9.5 5 7.6 7.6 0 1 0 19 14.5Z" />,
  cloud: <path d="M7 18.5h9.8a3.7 3.7 0 0 0 .4-7.4 5.3 5.3 0 0 0-10.2-1A4.3 4.3 0 0 0 7 18.5Z" />,
  storm: (
    <path d="M7 14.5a4.3 4.3 0 0 1 .1-8.4 5.3 5.3 0 0 1 10.1 1 3.7 3.7 0 0 1-.3 7.4M12.8 10.5l-3 4.6h4l-2.6 4.9" />
  ),
  fog: <path d="M4 8h11M18 8h2M4 12h3M10 12h10M4 16h9M16 16h4" />,
  snow: (
    <path d="M12 3.5v17M4.6 7.8l14.8 8.4M19.4 7.8 4.6 16.2M9.8 4.8 12 7l2.2-2.2M9.8 19.2 12 17l2.2 2.2" />
  ),
  rain: (
    <path d="M7 14.5h9.8a3.4 3.4 0 0 0 .4-6.8A5.3 5.3 0 0 0 7 6.8a3.9 3.9 0 0 0 0 7.7ZM8.5 17.5 7.5 20M12.5 17.5l-1 2.5M16.5 17.5l-1 2.5" />
  ),
  turn: <path d="M19 12a7 7 0 1 1-2.2-5.1M19 3.5v4h-4" />,
  turnLeft: <path d="M4 9h10a5 5 0 0 1 0 10h-3M4 9l4-4M4 9l4 4" />,
  turnRight: <path d="M20 9H10a5 5 0 0 0 0 10h3M20 9l-4-4M20 9l-4 4" />,
  shuffle: (
    <path d="M4 7h3.5l8 10H20M4 17h3.5l2.4-3M13.2 9.6 15.5 7H20M17.5 4.5 20 7l-2.5 2.5M17.5 14.5 20 17l-2.5 2.5" />
  ),
  star: <path d="m12 4 2.4 5.1 5.6.7-4.1 3.8 1.1 5.5L12 16.4l-5 2.7 1.1-5.5L4 9.8l5.6-.7L12 4Z" />,
  bell: <path d="M6.5 16V11a5.5 5.5 0 0 1 11 0v5l1.5 2H5l1.5-2ZM10 20.5h4" />,
  shield: <path d="M12 3.5 19 6v5.5c0 4.4-2.8 7.4-7 9-4.2-1.6-7-4.6-7-9V6l7-2.5Z" />,
  search: <path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.5 15.5 20 20" />,
  sliders: (
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 9.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM9 19.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z" />
  ),
  shirt: (
    <path d="m8 4-5 3.5 2 3.5 2-1v10h10V10l2 1 2-3.5L16 4c-.7 1.6-2.2 2.5-4 2.5S8.7 5.6 8 4Z" />
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

/** Line icons drawn for OwlWorld. Decorative: the control around them carries the name. */
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}

export function OwlMark({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path
        d="M7 7c4 1 7 3 9 5a18 18 0 0 1 16 0c2-2 5-4 9-5-1 5-1 8 0 12 2 13-6 23-17 23S5 32 7 19c1-4 1-7 0-12Z"
        fill="#5b7bb0"
      />
      <circle cx="16.5" cy="22" r="7.6" fill="#fbf6ea" />
      <circle cx="31.5" cy="22" r="7.6" fill="#fbf6ea" />
      <circle cx="17.5" cy="22.5" r="3.4" fill="#232a45" />
      <circle cx="30.5" cy="22.5" r="3.4" fill="#232a45" />
      <path d="m24 25 3.6 4.6L24 34l-3.6-4.4L24 25Z" fill="#e9a72f" />
    </svg>
  );
}
