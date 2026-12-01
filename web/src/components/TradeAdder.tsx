import { useState } from "react";

const NEW = "__new__";

// Pick a trade from the library, or type one that isn't there yet.
export function TradeAdder({ library, existing, onAdd }: { library: string[]; existing: string[]; onAdd: (name: string) => void }) {
  const [typing, setTyping] = useState(false);
  const [value, setValue] = useState("");
  const options = library.filter((t) => !existing.includes(t));
  const field = "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm";

  if (typing) {
    return (
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const name = value.trim();
          if (name && !existing.some((t) => t.toLowerCase() === name.toLowerCase())) onAdd(name);
          setValue("");
          setTyping(false);
        }}
      >
        <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} className={field} placeholder="New category name" />
        <button className="rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-700">Add</button>
      </form>
    );
  }

  return (
    <select
      value=""
      onChange={(e) => {
        if (e.target.value === NEW) setTyping(true);
        else if (e.target.value) onAdd(e.target.value);
      }}
      className={`${field} text-slate-600`}
      aria-label="Add a category"
    >
      <option value="">+ Add a category…</option>
      <option value={NEW}>Type a new one…</option>
      {options.map((t) => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </select>
  );
}
