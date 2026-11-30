// Starter templates. They are copied into a user's own ProjectType rows the
// first time they're needed, after which every edit is the user's to keep —
// changing this file never rewrites templates someone has already tailored.

export interface TemplatePhase {
  name: string;
  trades: string[];
}

export const STANDARD_PHASES: TemplatePhase[] = [
  { name: "Planning & Engineering", trades: ["Plans", "Plot Plan", "Structural Plans", "Permitting", "HERS"] },
  { name: "Site Work", trades: ["Excavation", "Foundation", "Damp Proofing", "Backfill", "Septic", "Drainage"] },
  { name: "Frame", trades: ["Framing", "Windows", "Doors", "Siding", "Roofing", "Decking"] },
  { name: "Roughs", trades: ["Plumbing", "Electrical", "Heating & Cooling", "Security", "Audio"] },
  { name: "Mids", trades: ["Insulation", "Wallboard", "Plaster", "Primer"] },
  {
    name: "Finish",
    trades: ["Trim", "Interior Paint", "Tile", "Flooring", "Carpet", "Cabinets", "Countertops", "Plumbing", "Electrical", "Heating & Cooling"],
  },
  { name: "End of Build", trades: ["Cleaning", "Punch List"] },
  { name: "Exterior", trades: ["Landscaping", "Driveway", "Exterior Paint", "Fencing"] },
];

const PHASE_ORDER = STANDARD_PHASES.map((p) => p.name);

// Shorthand: only the listed phases, in construction order.
function pick(selection: Record<string, string[]>): TemplatePhase[] {
  return PHASE_ORDER.filter((name) => selection[name]).map((name) => ({ name, trades: selection[name] }));
}

export const DEFAULT_TYPES: { name: string; phases: TemplatePhase[] }[] = [
  { name: "Addition", phases: STANDARD_PHASES },
  { name: "Detached ADU", phases: STANDARD_PHASES },
  {
    name: "Kitchen Remodel",
    phases: pick({
      "Planning & Engineering": ["Plans", "Permitting"],
      Frame: ["Framing", "Windows", "Doors"],
      Roughs: ["Plumbing", "Electrical", "Heating & Cooling"],
      Mids: ["Insulation", "Wallboard", "Plaster", "Primer"],
      Finish: ["Trim", "Interior Paint", "Tile", "Flooring", "Cabinets", "Countertops", "Plumbing", "Electrical", "Appliances"],
      "End of Build": ["Cleaning", "Punch List"],
    }),
  },
  {
    name: "Bathroom Remodel",
    phases: pick({
      "Planning & Engineering": ["Plans", "Permitting"],
      Frame: ["Demolition", "Framing", "Windows"],
      Roughs: ["Plumbing", "Electrical", "Heating & Cooling"],
      Mids: ["Insulation", "Wallboard", "Plaster", "Primer"],
      Finish: ["Trim", "Interior Paint", "Tile", "Cabinets", "Countertops", "Plumbing", "Electrical", "Shower Glass"],
      "End of Build": ["Cleaning", "Punch List"],
    }),
  },
  {
    name: "Siding",
    phases: pick({
      "Planning & Engineering": ["Permitting"],
      Frame: ["Demolition", "Siding", "Exterior Trim"],
      "End of Build": ["Cleaning", "Punch List"],
      Exterior: ["Exterior Paint", "Landscaping"],
    }),
  },
  {
    name: "Roofing",
    phases: pick({
      "Planning & Engineering": ["Permitting"],
      Frame: ["Demolition", "Roofing", "Gutters"],
      "End of Build": ["Cleaning", "Punch List"],
    }),
  },
  {
    name: "Replacement Windows",
    phases: pick({
      "Planning & Engineering": ["Permitting"],
      Frame: ["Windows", "Exterior Trim"],
      Finish: ["Trim", "Interior Paint"],
      "End of Build": ["Cleaning", "Punch List"],
    }),
  },
];

// Merge several templates (a kitchen and a bathroom on one job) into one list,
// keeping construction order and listing each trade once per phase.
export function mergePhases(groups: TemplatePhase[][]): TemplatePhase[] {
  const merged = new Map<string, string[]>();
  for (const phases of groups) {
    for (const phase of phases) {
      const trades = merged.get(phase.name) ?? [];
      for (const trade of phase.trades) if (!trades.includes(trade)) trades.push(trade);
      merged.set(phase.name, trades);
    }
  }
  const rank = (name: string) => {
    const i = PHASE_ORDER.indexOf(name);
    return i === -1 ? PHASE_ORDER.length : i;
  };
  return [...merged.entries()].sort((a, b) => rank(a[0]) - rank(b[0])).map(([name, trades]) => ({ name, trades }));
}
