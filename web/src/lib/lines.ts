// How estimate lines relate to their trade.

interface Line {
  id: string;
  title: string;
  parentId: string | null;
  depth: number;
}

// The trade's own line: its only main line, named like the trade. It is shown
// as the trade's row rather than as a second row repeating it.
export function ownLine<L extends Line>(trade: { name: string; lines: L[] }): L | undefined {
  const mains = trade.lines.filter((l) => !l.parentId);
  return mains.length === 1 && mains[0].title.toLowerCase() === trade.name.toLowerCase() ? mains[0] : undefined;
}

// "1", "1.1", "1.1.1" for the lines under a category, in the order shown. The
// category's own line is its heading row, so it takes no number.
export function lineNumbers(trade: { name: string; lines: Line[] }): Map<string, string> {
  const own = ownLine(trade);
  const counts: number[] = [];
  const numbers = new Map<string, string>();
  for (const line of trade.lines) {
    if (line.id === own?.id) continue;
    const level = Math.max(0, own ? line.depth - 1 : line.depth);
    counts[level] = (counts[level] ?? 0) + 1;
    counts.length = level + 1;
    numbers.set(line.id, counts.join("."));
  }
  return numbers;
}

// Is any line above this one in the given set?
export function underAny(lines: Line[], line: Line, ids: string[]): boolean {
  const parent = lines.find((l) => l.id === line.parentId);
  return parent ? ids.includes(parent.id) || underAny(lines, parent, ids) : false;
}
