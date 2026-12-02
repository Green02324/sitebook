// Numbers the lines under a category the way the screens do: 1, 2, 3 for the
// categories in a phase, "1.1" for the lines under category 1 and "1.1.1" for
// their sub-lines. A category's own line (its only main line, named like it) is
// the category's row, so it takes no number.

interface Line {
  id: string;
  title: string;
  parentId: string | null;
  depth: number;
}

export function ownLine<L extends Line>(trade: { name: string; lines: L[] }): L | undefined {
  const mains = trade.lines.filter((l) => !l.parentId);
  return mains.length === 1 && mains[0].title.toLowerCase() === trade.name.toLowerCase() ? mains[0] : undefined;
}

// Each line with its number and how far in it sits (1 = "1.1", 2 = "1.1.1").
export function numberedLines<L extends Line>(trade: { name: string; lines: L[] }, categoryNumber: number) {
  const own = ownLine(trade);
  const counts: number[] = [];
  const out: { line: L; number: string; level: number }[] = [];
  for (const line of trade.lines) {
    if (line.id === own?.id) continue;
    const level = Math.max(0, own ? line.depth - 1 : line.depth);
    counts[level] = (counts[level] ?? 0) + 1;
    counts.length = level + 1;
    out.push({ line, number: [categoryNumber, ...counts].join("."), level: level + 1 });
  }
  return out;
}
