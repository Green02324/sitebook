// The edit history of a job. Rather than hooking every place that saves
// something, the job is photographed before and after each change and the two
// photographs are compared, so every edit shows up (including ones added later)
// and each is written as a plain sentence: who, what, from what to what.

import type { NextFunction, Request, Response } from "express";
import { prisma } from "./prisma";

type Value = string | number | boolean | null;
interface Item {
  area: "Estimate" | "Actuals" | "Change orders" | "Project";
  // What a person calls it, e.g. `Framing labor (Frame › Framing)`.
  label: string;
  // What kind of thing it is, e.g. "estimate line".
  kind: string;
  fields: Record<string, Value>;
}
export type Snapshot = Map<string, Item>;

const money = (cents: number) => `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d: Date | string | null) => (d ? new Date(d).toISOString().slice(0, 10) : null);

// How each field is named and shown in a sentence. Anything not listed here is
// not tracked (positions, timestamps and the like are just noise).
const FIELDS: Record<string, { name: string; show?: (v: Value) => string }> = {
  amount: { name: "amount", show: (v) => money(Number(v)) },
  description: { name: "description" },
  title: { name: "name" },
  quoted: { name: "quote in", show: (v) => (v ? "yes" : "no") },
  kind: { name: "type" },
  notes: { name: "notes", show: (v) => (v ? "edited" : "cleared") },
  sqft: { name: "square feet" },
  vendor: { name: "paid to" },
  date: { name: "date" },
  name: { name: "name" },
  status: { name: "status", show: (v) => ({ PLANNING: "Planning", ACTIVE: "Active", COMPLETED: "Completed" })[String(v)] ?? String(v) },
  clientName: { name: "client name" },
  clientPhone: { name: "client phone" },
  clientEmail: { name: "client email" },
  address: { name: "address" },
  startDate: { name: "start date" },
  targetCompletionDate: { name: "target completion" },
  contractAmount: { name: "contract amount", show: (v) => money(Number(v)) },
  jobNumber: { name: "job number" },
  profitPercent: { name: "profit", show: (v) => `${v}%` },
  profitFixed: { name: "profit", show: (v) => money(Number(v)) },
  contingencyPercent: { name: "contingency", show: (v) => `${v}%` },
  contingencyFixed: { name: "contingency", show: (v) => money(Number(v)) },
  drawMode: { name: "payment schedule", show: (v) => (v === "PERCENT" ? "by percent" : "by amount") },
  label: { name: "name" },
  timing: { name: "due", show: (v) => ({ SIGNING: "at signing", END: "at the end", BEFORE_PHASE: "before a phase" })[String(v)] ?? String(v) },
  percent: { name: "percent", show: (v) => `${v}%` },
  price: { name: "price", show: (v) => money(Number(v)) },
};

const KINDS: Record<string, string> = { LABOR: "labor", MATERIAL: "material", OTHER: "other" };

export async function takeSnapshot(projectId: string): Promise<Snapshot | null> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) return null;
  const [phases, categories, transactions, milestones, orders] = await Promise.all([
    prisma.projectPhase.findMany({ where: { projectId } }),
    prisma.category.findMany({ where: { projectId } }),
    prisma.transaction.findMany({ where: { projectId } }),
    prisma.paymentMilestone.findMany({ where: { projectId } }),
    prisma.changeOrder.findMany({ where: { projectId } }),
  ]);
  const trades = await prisma.phaseTrade.findMany({ where: { phaseId: { in: phases.map((p) => p.id) } } });
  const phaseName = new Map(phases.map((p) => [p.id, p.name]));
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));
  const parentOf = new Map(transactions.map((t) => [t.id, t.description ?? ""]));
  const out: Snapshot = new Map();

  out.set("project", {
    area: "Project",
    label: project.name,
    kind: "job",
    fields: {
      name: project.name,
      description: project.description ?? null,
      status: project.status,
      clientName: project.clientName,
      clientPhone: project.clientPhone,
      clientEmail: project.clientEmail,
      address: project.address,
      startDate: day(project.startDate),
      targetCompletionDate: day(project.targetCompletionDate),
      contractAmount: project.contractAmountCents,
      jobNumber: project.jobNumber,
      profitPercent: project.profitFixedCents == null ? project.profitBps / 100 : null,
      profitFixed: project.profitFixedCents,
      contingencyPercent: project.contingencyFixedCents == null ? project.contingencyBps / 100 : null,
      contingencyFixed: project.contingencyFixedCents,
      drawMode: project.drawMode,
    },
  });
  for (const p of phases) out.set(`phase:${p.id}`, { area: "Estimate", label: `"${p.name}"`, kind: "phase", fields: { name: p.name } });
  for (const t of trades) {
    out.set(`trade:${t.id}`, {
      area: "Estimate",
      label: `${categoryName.get(t.categoryId) ?? "Trade"} (${phaseName.get(t.phaseId) ?? "phase"})`,
      kind: "trade",
      fields: { notes: t.notes ?? null, sqft: t.sqft ?? null },
    });
  }
  for (const t of transactions) {
    const where = [phaseName.get(t.phaseId ?? "") ?? t.phase, categoryName.get(t.categoryId ?? "")].filter(Boolean).join(" › ");
    if (t.mode === "ESTIMATE") {
      if (t.type !== "DEBIT") continue;
      const title = t.description || "Estimate line";
      const parent = t.parentLineId ? parentOf.get(t.parentLineId) : null;
      out.set(`line:${t.id}`, {
        area: "Estimate",
        label: `"${parent ? `${parent} › ${title}` : title}"${where ? ` (${where})` : ""}`,
        kind: "estimate line",
        fields: { amount: t.amountCents, description: t.description ?? null, quoted: t.quoted, kind: t.costKind ? (KINDS[t.costKind] ?? t.costKind) : null, notes: t.notes ?? null },
      });
    } else if (t.type === "DEBIT") {
      out.set(`cost:${t.id}`, {
        area: "Actuals",
        label: `${t.vendor ? `${t.vendor}` : t.description || "cost"}${where ? ` (${where})` : ""}`,
        kind: "cost",
        fields: { amount: t.amountCents, date: day(t.date), vendor: t.vendor ?? null, description: t.description ?? null, notes: t.notes ?? null },
      });
    } else {
      out.set(`payment:${t.id}`, {
        area: "Actuals",
        label: t.description || "client payment",
        kind: "client payment",
        fields: { amount: t.amountCents, date: day(t.date), description: t.description ?? null },
      });
    }
  }
  for (const m of milestones) {
    out.set(`milestone:${m.id}`, {
      area: "Estimate",
      label: `"${m.label}"`,
      kind: "payment in the schedule",
      fields: { label: m.label, amount: m.amountCents ?? null, percent: m.percentBps == null ? null : m.percentBps / 100, timing: m.timing },
    });
  }
  for (const o of orders) {
    out.set(`order:${o.id}`, {
      area: "Change orders",
      label: `Change order ${o.number}`,
      kind: "change order",
      fields: { description: o.description, price: o.priceCents, date: day(o.date), timing: o.timing },
    });
  }
  return out;
}

const clip = (v: Value) => (String(v).length > 60 ? `${String(v).slice(0, 57)}…` : String(v));
const shown = (field: string, v: Value) => (v === null || v === "" ? "blank" : FIELDS[field]?.show ? FIELDS[field].show!(v) : `"${clip(v)}"`);

export interface Change {
  area: Item["area"];
  summary: string;
}

// What is different between two photographs, one sentence per difference.
export function compare(before: Snapshot, after: Snapshot): Change[] {
  const changes: Change[] = [];
  for (const [key, item] of after) {
    const old = before.get(key);
    const worth = (it: Item) => Object.entries(it.fields).filter(([, v]) => v !== null && v !== "" && v !== false);
    if (!old) {
      if (key === "project") continue;
      const detail = worth(item)
        .filter(([f]) => f === "amount" || f === "price")
        .map(([f, v]) => ` — ${shown(f, v)}`)
        .join("");
      changes.push({ area: item.area, summary: `Added ${item.kind} ${item.label}${detail}` });
      continue;
    }
    const parts: string[] = [];
    for (const field of Object.keys(item.fields)) {
      if (!FIELDS[field] || item.fields[field] === old.fields[field]) continue;
      parts.push(`${FIELDS[field].name} ${shown(field, old.fields[field] ?? null)} → ${shown(field, item.fields[field])}`);
    }
    if (parts.length === 0) continue;
    const what = key === "project" ? "Changed job details" : `Changed ${item.kind} ${item.label}`;
    changes.push({ area: item.area, summary: `${what}: ${parts.join("; ")}` });
  }
  for (const [key, item] of before) {
    if (after.has(key) || key === "project") continue;
    const detail = [...Object.entries(item.fields)]
      .filter(([f, v]) => (f === "amount" || f === "price") && v !== null)
      .map(([f, v]) => ` — was ${shown(f, v)}`)
      .join("");
    changes.push({ area: item.area, summary: `Removed ${item.kind} ${item.label}${detail}` });
  }
  return changes;
}

export async function record(projectId: string, actor: { id: string; name: string }, entries: Change[]) {
  if (entries.length === 0) return;
  await prisma.projectHistory.createMany({
    data: entries.map((e) => ({ projectId, userId: actor.id, actorName: actor.name, area: e.area, summary: e.summary })),
  });
}

// For things that aren't photographed: sharing, handing over, creating the job.
export const note = (projectId: string, actor: { id: string; name: string }, area: "Sharing" | "Project", summary: string) =>
  prisma.projectHistory.create({ data: { projectId, userId: actor.id, actorName: actor.name, area, summary } });

export async function whoIs(userId: string): Promise<{ id: string; name: string }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  return { id: userId, name: user?.name ?? "Someone" };
}

// Sits in front of every job route. Anything that changes the job is
// photographed before and after, and the differences are written down.
export async function trackChanges(req: Request, res: Response, next: NextFunction) {
  if (req.method === "GET" || req.method === "HEAD" || !req.project) return next();
  const projectId = req.project.id;
  let before: Snapshot | null = null;
  try {
    before = await takeSnapshot(projectId);
  } catch {
    // History is a convenience; never let it stop the change itself.
  }
  const actor = await whoIs(req.user!.id);
  res.on("finish", () => {
    if (!before || res.statusCode >= 400) return;
    takeSnapshot(projectId)
      .then(async (after) => {
        if (!after) return;
        const changes = compare(before!, after);
        // A big import (a whole template, say) is one line, not a hundred.
        if (changes.length > 30) {
          await record(projectId, actor, [{ area: changes[0].area, summary: `Made ${changes.length} changes at once` }]);
        } else {
          await record(projectId, actor, changes);
        }
      })
      .catch(() => undefined);
  });
  next();
}
