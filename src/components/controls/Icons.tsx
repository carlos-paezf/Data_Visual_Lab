import type { ReactElement } from 'react';

const PATHS: Record<string, ReactElement> = {
  play: <path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none" />,
  pause: <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none" />,
  restart: <path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5" />,
  stepBack: <path d="M17 6l-7 6 7 6zM7 6v12" />,
  stepFwd: <path d="M7 6l7 6-7 6zM17 6v12" />,
  prev: <path d="M11 6l-6 6 6 6M19 6l-6 6 6 6" />,
  next: <path d="M13 6l6 6-6 6M5 6l6 6-6 6" />,
  full: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  code: <path d="M9 7l-5 5 5 5M15 7l5 5-5 5" />,
  chart: <path d="M4 20V5M4 20h16M8 16v-4M12 16V8M16 16v-6" />,
  teacher: <path d="M12 4l9 5-9 5-9-5zM6 11.5V16c2 2 10 2 12 0v-4.5" />,
  screen: <path d="M3 5h18v11H3zM9 20h6M12 16v4" />,
  guide: <path d="M5 4v16M5 5h12l-3 4 3 4H5" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  motion: <path d="M3 12h4l2-6 4 12 2-6h6" />,
  alert: <path d="M12 4l9 16H3zM12 10v4M12 17v.5" />,
  clock: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2" />,
  question: <path d="M9 9a3 3 0 1 1 4.5 2.6c-.9.5-1.5 1.1-1.5 2.4M12 17.5v.5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" />,
  sliders: <path d="M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6" />,
  note: <path d="M6 3h9l4 4v14H6zM9 9h7M9 13h7M9 17h4" />,
};

export function Icon({ name, size = 18 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
