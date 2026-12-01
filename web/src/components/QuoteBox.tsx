// The "Quote In" tick. Drawn by hand because a phone's own empty checkbox all
// but disappears on a dark background.

export function QuoteBox({ checked, disabled, label, onChange }: { checked: boolean; disabled?: boolean; label: string; onChange: (checked: boolean) => void }) {
  return (
    <span className="relative flex h-6 w-6 justify-self-center">
      <input
        type="checkbox"
        className="peer h-6 w-6 appearance-none rounded border-2 border-slate-500 bg-white checked:border-emerald-600 checked:bg-emerald-600 disabled:opacity-60"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={label}
      />
      <svg
        viewBox="0 0 24 24"
        className="pointer-events-none absolute inset-0 m-auto hidden h-4 w-4 text-white peer-checked:block"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M5 12l5 5L19 7" />
      </svg>
    </span>
  );
}
