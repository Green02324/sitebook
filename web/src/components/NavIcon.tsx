// The menu's icons: simple line drawings, each with its own colour so the eye
// can find a page before reading it. Drawn here so there's no icon library to
// carry. The sidebar is dark in both themes, so one shade of each works.

const ICONS = {
  dashboard: { color: "text-indigo-400", paths: ["M4 4h6v8H4z", "M14 4h6v5h-6z", "M14 13h6v7h-6z", "M4 16h6v4H4z"] },
  projects: { color: "text-amber-400", paths: ["M3 11.5 12 4l9 7.5", "M5.5 10v10h13V10", "M10 20v-5.5h4V20"] },
  expenses: { color: "text-rose-400", paths: ["M6 3h12v18l-3-1.8-3 1.8-3-1.8L6 21z", "M9 8h6", "M9 12h6", "M9 16h3"] },
  hours: { color: "text-sky-400", paths: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M12 7v5l3.5 2"] },
  report: { color: "text-emerald-400", paths: ["M4 20h16", "M7 20v-6", "M12 20V9", "M17 20V4"] },
  profile: { color: "text-teal-300", paths: ["M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", "M4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5"] },
  admin: { color: "text-violet-400", paths: ["M12 3l7.5 3v5.5c0 4.8-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.7-7.5-9.5V6z", "M8.8 12l2.2 2.2 4.2-4.4"] },
  logout: { color: "text-slate-400", paths: ["M10 4H5v16h5", "M15.5 8l4 4-4 4", "M19.5 12H9"] },
} as const;

export type NavIconName = keyof typeof ICONS;

export function NavIcon({ name }: { name: NavIconName }) {
  const icon = ICONS[name];
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-5 w-5 shrink-0 ${icon.color}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {icon.paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
