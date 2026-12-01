// Starter templates. They are copied into a user's own ProjectType rows the
// first time they're needed, after which every edit is the user's to keep —
// changing this file never rewrites templates someone has already tailored.

export interface TemplatePhase {
  name: string;
  trades: string[];
}

export const STANDARD_PHASES: TemplatePhase[] = [
  {
    name: "Soft Costs",
    trades: ["Plans", "Plot Plan", "Structural Plans", "Permitting", "Zoning", "HERS", "As-Builts", "Title 5"],
  },
  {
    name: "Site Work",
    trades: [
      "Demolition",
      "Dumpsters",
      "Portable Toilet",
      "Temp Protection",
      "Excavation",
      "Foundation",
      "Damp Proofing",
      "Crawl Space",
      "Piers & Footings",
      "Concrete Slabs & Pads",
      "Backfill",
      "Septic",
      "Drainage",
    ],
  },
  { name: "Frame", trades: ["Framing", "Windows", "Doors", "Siding", "Exterior Trim", "Roofing", "Gutters", "Decking", "Stairs & Landings", "Railings", "Porch"] },
  { name: "Roughs", trades: ["Plumbing", "Electrical", "Heating & Cooling", "Security", "Audio"] },
  { name: "Mids", trades: ["Insulation", "Wallboard", "Plaster", "Primer"] },
  {
    name: "Finish",
    trades: [
      "Trim",
      "Interior Doors",
      "Hardware",
      "Interior Paint",
      "Tile",
      "Shower",
      "Flooring",
      "Carpet",
      "Cabinets",
      "Vanity",
      "Countertops",
      "Bath Accessories",
      "Plumbing",
      "Electrical",
      "Light Fixtures",
      "Heating & Cooling",
      "Existing House Tie-In",
    ],
  },
  { name: "End of Build", trades: ["Cleaning", "Misc. Labor", "Punch List"] },
  { name: "Exterior", trades: ["Finish Grading", "Landscaping", "Walkways & Pavers", "Driveway", "Exterior Paint", "Fencing"] },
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
      "Soft Costs": ["Plans", "Permitting"],
      "Site Work": ["Demolition", "Dumpsters", "Temp Protection"],
      Frame: ["Framing", "Windows", "Doors"],
      Roughs: ["Plumbing", "Electrical", "Heating & Cooling"],
      Mids: ["Insulation", "Wallboard", "Plaster", "Primer"],
      Finish: ["Trim", "Hardware", "Interior Paint", "Tile", "Flooring", "Cabinets", "Countertops", "Plumbing", "Electrical", "Light Fixtures", "Appliances"],
      "End of Build": ["Cleaning", "Punch List"],
    }),
  },
  {
    name: "Bathroom Remodel",
    phases: pick({
      "Soft Costs": ["Plans", "Permitting"],
      "Site Work": ["Demolition", "Dumpsters", "Temp Protection"],
      Frame: ["Framing", "Windows"],
      Roughs: ["Plumbing", "Electrical", "Heating & Cooling"],
      Mids: ["Insulation", "Wallboard", "Plaster", "Primer"],
      Finish: ["Trim", "Hardware", "Interior Paint", "Tile", "Shower", "Vanity", "Countertops", "Bath Accessories", "Plumbing", "Electrical", "Light Fixtures", "Shower Glass"],
      "End of Build": ["Cleaning", "Punch List"],
    }),
  },
  {
    name: "Finished Basement",
    phases: pick({
      "Soft Costs": ["Plans", "Permitting"],
      "Site Work": ["Demolition", "Dumpsters", "Temp Protection", "Waterproofing", "Drainage", "Sump Pump"],
      Frame: ["Framing", "Egress Window", "Windows", "Doors"],
      Roughs: ["Plumbing", "Electrical", "Heating & Cooling", "Audio"],
      Mids: ["Insulation", "Wallboard", "Plaster", "Primer"],
      Finish: ["Trim", "Interior Doors", "Hardware", "Interior Paint", "Flooring", "Carpet", "Tile", "Cabinets", "Countertops", "Plumbing", "Electrical", "Light Fixtures", "Heating & Cooling"],
      "End of Build": ["Cleaning", "Punch List"],
    }),
  },
  {
    name: "Siding",
    phases: pick({
      "Soft Costs": ["Permitting"],
      Frame: ["Demolition", "Siding", "Exterior Trim", "Gutters"],
      "End of Build": ["Cleaning", "Punch List"],
      Exterior: ["Exterior Paint", "Landscaping"],
    }),
  },
  {
    name: "Roofing",
    phases: pick({
      "Soft Costs": ["Permitting"],
      Frame: ["Demolition", "Roofing", "Gutters"],
      "End of Build": ["Cleaning", "Punch List"],
    }),
  },
  {
    name: "Replacement Windows",
    phases: pick({
      "Soft Costs": ["Permitting"],
      Frame: ["Windows", "Exterior Trim"],
      Finish: ["Trim", "Interior Paint"],
      "End of Build": ["Cleaning", "Punch List"],
    }),
  },
];

// Saved templates are the user's own, so new starter trades reach them through
// a one-time, add-only upgrade: it adds just the trades introduced in that
// version, to phases the template already has (or the phase is added), and
// never runs again for a template once applied.
export const TEMPLATE_VERSION = 3;

// Version 3 renamed the first phase.
export const OLD_SOFT_COSTS = "Planning & Engineering";
export function renameSoftCosts(phases: TemplatePhase[]): TemplatePhase[] {
  return phases.map((p) => (p.name === OLD_SOFT_COSTS ? { ...p, name: "Soft Costs" } : p));
}

const FULL_BUILD_V2: Record<string, string[]> = {
  "Soft Costs": ["Zoning", "As-Builts", "Title 5"],
  "Site Work": ["Demolition", "Dumpsters", "Portable Toilet", "Temp Protection", "Crawl Space", "Piers & Footings", "Concrete Slabs & Pads"],
  Frame: ["Exterior Trim", "Gutters", "Stairs & Landings", "Railings", "Porch"],
  Finish: ["Interior Doors", "Hardware", "Shower", "Vanity", "Bath Accessories", "Light Fixtures", "Existing House Tie-In"],
  "End of Build": ["Misc. Labor"],
  Exterior: ["Finish Grading", "Walkways & Pavers"],
};

const ADDED_V2: Record<string, Record<string, string[]>> = {
  Addition: FULL_BUILD_V2,
  "Detached ADU": FULL_BUILD_V2,
  "Kitchen Remodel": { "Site Work": ["Demolition", "Dumpsters", "Temp Protection"], Finish: ["Hardware", "Light Fixtures"] },
  "Bathroom Remodel": { "Site Work": ["Dumpsters", "Temp Protection"], Finish: ["Hardware", "Shower", "Vanity", "Bath Accessories", "Light Fixtures"] },
  Siding: { Frame: ["Gutters"] },
};

export function upgradePhases(typeName: string, phases: TemplatePhase[]): TemplatePhase[] {
  const added = ADDED_V2[typeName];
  if (!added) return phases;
  // A trade already somewhere in the template (Demolition under Frame, say) is
  // left where the user has it rather than listed twice.
  const present = new Set(phases.flatMap((p) => p.trades));
  const extra = Object.entries(added)
    .map(([name, trades]) => ({ name, trades: trades.filter((t) => !present.has(t)) }))
    .filter((p) => p.trades.length > 0);
  return mergePhases([phases, extra]);
}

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
