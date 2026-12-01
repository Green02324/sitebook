// The outline a new estimate starts from: phases > trades > line items, with no
// prices. Claude drafts it when an API key is configured; otherwise (or if the
// call fails) it comes from the contractor's own starter template.

import Anthropic from "@anthropic-ai/sdk";
import { STANDARD_PHASES, mergePhases, type TemplatePhase } from "./templateDefaults";

export type LineKind = "LABOR" | "MATERIAL" | "OTHER";

export interface OutlineLine {
  title: string;
  kind: LineKind;
  // Items that make up this line, when it breaks down further.
  subLines?: { title: string; kind: LineKind }[];
}

export interface OutlinePhase {
  name: string;
  trades: { name: string; lines: OutlineLine[] }[];
}

const PHASE_NAMES = STANDARD_PHASES.map((p) => p.name);

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

function parseLines(value: unknown) {
  return (Array.isArray(value) ? value.slice(0, 30) : [])
    .map((raw: { title?: unknown; kind?: unknown; subLines?: unknown }) => ({
      title: clean(raw?.title, 160),
      kind: (raw?.kind === "LABOR" || raw?.kind === "MATERIAL" ? raw.kind : "OTHER") as LineKind,
      raw: raw ?? {},
    }))
    .filter((l) => l.title);
}

// Validates an outline from anywhere (the model, or the browser sending it
// back to be saved): trims, caps sizes, drops blanks and duplicate names.
export function parseOutline(value: unknown): OutlinePhase[] | null {
  if (!Array.isArray(value)) return null;
  const phases: OutlinePhase[] = [];
  for (const rawPhase of value.slice(0, 20)) {
    const name = clean(rawPhase?.name, 80);
    if (!name || !Array.isArray(rawPhase.trades) || phases.some((p) => p.name === name)) continue;
    const trades: OutlinePhase["trades"] = [];
    for (const rawTrade of rawPhase.trades.slice(0, 40)) {
      const tradeName = clean(rawTrade?.name, 80);
      if (!tradeName || trades.some((t) => t.name.toLowerCase() === tradeName.toLowerCase())) continue;
      const lines = parseLines(rawTrade.lines).map((l) => {
        const subLines = parseLines(l.raw.subLines).map(({ title, kind }) => ({ title, kind }));
        return { title: l.title, kind: l.kind, ...(subLines.length > 0 ? { subLines } : {}) };
      });
      trades.push({ name: tradeName, lines });
    }
    phases.push({ name, trades });
  }
  return phases;
}

// Trades that are one thing to price rather than labor plus material.
const SINGLE_ITEM = new Set(["Dumpsters", "Portable Toilet", "Cleaning", "Punch List", "Misc. Labor"]);

// From a starter template: soft costs are single fees, everything else gets a
// labor line and a material line.
export function outlineFromTemplate(templates: TemplatePhase[][]): OutlinePhase[] {
  return mergePhases(templates.length > 0 ? templates : [STANDARD_PHASES]).map((phase) => ({
    name: phase.name,
    trades: phase.trades.map((name) => ({
      name,
      lines:
        phase.name === "Soft Costs" || SINGLE_ITEM.has(name)
          ? [{ title: name, kind: "OTHER" as const }]
          : [
              { title: "Labor", kind: "LABOR" as const },
              { title: "Material", kind: "MATERIAL" as const },
            ],
    })),
  }));
}

const OUTLINE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["phases"],
  properties: {
    phases: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "trades"],
        properties: {
          name: { type: "string", enum: PHASE_NAMES },
          trades: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["name", "lines"],
              properties: {
                name: { type: "string" },
                lines: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["title", "kind", "subLines"],
                    properties: {
                      title: { type: "string" },
                      kind: { type: "string", enum: ["LABOR", "MATERIAL", "OTHER"] },
                      subLines: {
                        type: "array",
                        items: {
                          type: "object",
                          additionalProperties: false,
                          required: ["title", "kind"],
                          properties: { title: { type: "string" }, kind: { type: "string", enum: ["LABOR", "MATERIAL", "OTHER"] } },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};

const SYSTEM = `You help a residential remodeling contractor in New England start an estimate. Given a project title, type and scope summary, lay out the work as phases, the trades in each phase, and the line items under each trade that the contractor will put prices against.

Read the title and summary closely and let them drive the plan. Every piece of work, material, fixture or feature they mention needs a line, carrying any size, count or product given ("8 vinyl double-hung windows"). Work out what that scope implies even where it isn't said, such as subcontractors, materials and inspections.

The phases, in construction order, are: ${PHASE_NAMES.join(", ")}. Use only the phases this job actually needs. Soft Costs covers plans, engineering, surveys, permits and similar fees. Roughs is mechanical, electrical, plumbing and low-voltage rough-in; their finish work belongs in Finish.

Think through the whole job from start to finish, including things that are easy to forget: protection, demolition, disposal, inspections, patching where new meets old, cleanup. Leave out work this kind of job doesn't involve — a roofing job has no cabinets.

Trade names are short and plain ("Plumbing", "Gutters"), and the same name may appear in more than one phase. Line items are specific things to price, with labor and material on separate lines (for example "Framing labor", "Wall lumber and sheathing"). Use LABOR, MATERIAL, or OTHER for fees, rentals and flat allowances. A trade that is a single thing to price (a permit, dumpsters, a quoted package) gets exactly one line, named the same as the trade. Otherwise usually two to five lines. When one line is made of separate things the contractor would price or be billed for individually (a Title 5 line made of the confidential inspection and any repair), list them as its subLines; otherwise leave subLines empty. Do not include prices or quantities you weren't given.`;

export function aiConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

// Only the project title and type, the scope summary and the contractor's usual
// trade names are sent — never the client, address or contact fields.
export async function draftOutline(input: { title: string; projectType: string; details: string; usual: TemplatePhase[] }): Promise<OutlinePhase[]> {
  const client = new Anthropic({ timeout: 4 * 60 * 1000, maxRetries: 1 });
  const usual = input.usual.map((p) => `${p.name}: ${p.trades.join(", ")}`).join("\n");
  const content = [
    input.title ? `Project title: ${input.title}` : "",
    `Project type: ${input.projectType}`,
    input.details ? `Scope summary:\n${input.details}` : "No scope summary given; plan a typical job of this type.",
    usual ? `The contractor's usual trades for this type of job. Start from these, drop any that don't apply, and add what's missing:\n${usual}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const message = await client.beta.messages
    .stream({
      model: "claude-opus-5-5",
      max_tokens: 32000,
      // If the safety system declines, retry on the recommended fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: "medium", format: { type: "json_schema", schema: OUTLINE_SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content }],
    })
    .finalMessage();

  if (message.stop_reason === "refusal" || message.stop_reason === "max_tokens") {
    throw new Error(`Planning stopped early (${message.stop_reason})`);
  }
  // After a fallback, only what follows the switch is the answer.
  const switched = message.content.map((b) => b.type).lastIndexOf("fallback");
  const text = message.content
    .slice(switched + 1)
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("");

  const phases = parseOutline(JSON.parse(text).phases);
  if (!phases || phases.length === 0) throw new Error("Planning returned nothing");
  return phases.sort((a, b) => PHASE_NAMES.indexOf(a.name) - PHASE_NAMES.indexOf(b.name));
}
