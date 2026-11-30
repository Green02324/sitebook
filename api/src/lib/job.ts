// The live money picture of a phased job: price, payments, costs and profit by
// phase and trade. The actuals screen, the reports screen and the report PDF
// all read this, so they can't disagree.

import { prisma } from "./prisma";
import { allocatePayments, shareOut, type Bucket } from "./allocate";
import { loadPlan } from "../routes/plan";

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

export async function loadJob(projectId: string) {
  const plan = await loadPlan(projectId);
  const [rows, categories] = await Promise.all([
    prisma.transaction.findMany({ where: { projectId, mode: "ACTUAL" }, orderBy: [{ date: "asc" }, { createdAt: "asc" }] }),
    prisma.category.findMany({ where: { projectId } }),
  ]);
  const tradeName = new Map(categories.map((c) => [c.id, c.name]));
  const costs = rows.filter((r) => r.type === "DEBIT");
  const payments = rows.filter((r) => r.type === "CREDIT");

  // One bucket per priced part, in construction order.
  const buckets: Bucket[] = [];
  const partLabel: string[] = [];
  for (const phase of plan.phases) {
    const parts = phase.trades.flatMap((t) => [
      { categoryId: t.categoryId, part: "LABOR", label: "Labor", cost: t.laborCents },
      { categoryId: t.categoryId, part: "MATERIAL", label: "Material", cost: t.materialCents },
      ...t.items.map((i) => ({ categoryId: t.categoryId, part: i.id, label: i.description ?? "Item", cost: i.amountCents })),
    ]);
    const priced = shareOut(
      phase.priceCents,
      parts.map((p) => p.cost),
    );
    parts.forEach((p, i) => {
      buckets.push({ phaseId: phase.id, categoryId: p.categoryId, part: p.part, priceCents: priced[i] });
      partLabel.push(p.label);
    });
  }

  const allocation = allocatePayments(
    buckets,
    payments.map((p) => ({
      id: p.id,
      amountCents: p.amountCents,
      phaseId: p.phaseId,
      categoryId: p.phaseId ? p.categoryId : null,
      part: p.phaseId ? (p.targetItemId ?? p.costKind) : null,
    })),
  );

  const sumWhere = (keep: (b: Bucket) => boolean, values: number[]) => buckets.reduce((s, b, i) => (keep(b) ? s + values[i] : s), 0);
  const prices = buckets.map((b) => b.priceCents);
  const costFor = (keep: (c: (typeof costs)[number]) => boolean) => costs.filter(keep).reduce((s, c) => s + c.amountCents, 0);
  const phaseIds = new Set(plan.phases.map((p) => p.id));

  const phases = plan.phases.map((phase) => {
    // Costs can be logged against a trade that was never estimated; show it too.
    const listed = new Set(phase.trades.map((t) => t.categoryId));
    const extra = [...new Set(costs.filter((c) => c.phaseId === phase.id && c.categoryId && !listed.has(c.categoryId)).map((c) => c.categoryId!))];
    const trades = [
      ...phase.trades.map((t) => ({ categoryId: t.categoryId, name: t.name, estimateCents: t.totalCents, notes: t.notes, items: t.items })),
      ...extra.map((id) => ({ categoryId: id, name: tradeName.get(id) ?? "Trade", estimateCents: 0, notes: null, items: [] })),
    ].map((t) => {
      const mine = (b: Bucket) => b.phaseId === phase.id && b.categoryId === t.categoryId;
      return {
        ...t,
        priceCents: sumWhere(mine, prices),
        paidCents: sumWhere(mine, allocation.paid),
        costCents: costFor((c) => c.phaseId === phase.id && c.categoryId === t.categoryId),
      };
    });
    const inPhase = (b: Bucket) => b.phaseId === phase.id;
    const paidCents = sumWhere(inPhase, allocation.paid);
    const costCents = costFor((c) => c.phaseId === phase.id);
    return {
      id: phase.id,
      name: phase.name,
      estimateCents: phase.linesCents,
      priceCents: phase.priceCents,
      paidCents,
      owedCents: phase.priceCents - paidCents,
      costCents,
      // What's collected less what's been spent, and where this lands if no
      // further costs come in.
      cashCents: paidCents - costCents,
      projectedCents: phase.priceCents - costCents,
      trades,
    };
  });

  const phaseName = new Map(plan.phases.map((p) => [p.id, p.name]));
  const where = (phaseId: string | null, categoryId: string | null, fallbackPhase: string | null) =>
    [phaseId ? phaseName.get(phaseId) : fallbackPhase, categoryId ? tradeName.get(categoryId) : null].filter(Boolean).join(" · ");

  const totalCost = costs.reduce((s, c) => s + c.amountCents, 0);
  const received = payments.reduce((s, p) => s + p.amountCents, 0);

  // The draws in the order they fall due, each filled from money received.
  const position = (m: (typeof plan.milestones)[number]) =>
    m.timing === "SIGNING" ? -1 : m.timing === "END" ? plan.phases.length : plan.phases.findIndex((p) => p.id === m.phaseId);
  let unapplied = received;
  const schedule = [...plan.milestones]
    .sort((a, b) => position(a) - position(b))
    .map((m) => {
      const got = Math.min(unapplied, m.dueCents);
      unapplied -= got;
      return {
        id: m.id,
        label: m.label,
        dueWhen:
          m.timing === "SIGNING" ? "On signing" : m.timing === "END" ? "End of job" : `Before ${phaseName.get(m.phaseId ?? "") ?? "a removed phase"}`,
        dueCents: m.dueCents,
        receivedCents: got,
      };
    });

  return {
    schedule,
    totals: {
      estimateCostCents: plan.totals.linesCents,
      profitCents: plan.totals.profitCents,
      contingencyCents: plan.totals.contingencyCents,
      priceCents: plan.totals.priceCents,
      receivedCents: received,
      owedCents: Math.max(0, plan.totals.priceCents - received),
      creditCents: allocation.creditCents,
      costCents: totalCost,
      cashCents: received - totalCost,
      projectedCents: plan.totals.priceCents - totalCost,
      unassignedCostCents: costFor((c) => !c.phaseId || !phaseIds.has(c.phaseId)),
    },
    phases,
    costs: [...costs].reverse().map((c) => ({
      id: c.id,
      date: iso(c.date),
      amountCents: c.amountCents,
      phaseId: c.phaseId,
      categoryId: c.categoryId,
      appliedTo: where(c.phaseId, c.categoryId, c.phase) || "Not assigned",
      kind: c.costKind,
      vendor: c.vendor,
      note: c.notes ?? c.description,
    })),
    payments: [...payments].reverse().map((p) => {
      // Collapse the split to one figure per phase for a readable trail.
      const split = new Map<string, number>();
      for (const a of allocation.byPayment.get(p.id) ?? []) {
        const name = phaseName.get(buckets[a.bucket].phaseId)!;
        split.set(name, (split.get(name) ?? 0) + a.cents);
      }
      const target = p.targetItemId ?? p.costKind;
      const targetLabel = target
        ? partLabel[buckets.findIndex((b) => b.phaseId === p.phaseId && b.categoryId === p.categoryId && b.part === target)]
        : null;
      return {
        id: p.id,
        date: iso(p.date),
        amountCents: p.amountCents,
        phaseId: p.phaseId,
        categoryId: p.categoryId,
        part: target,
        note: p.notes,
        aimedAt: p.phaseId ? [where(p.phaseId, p.categoryId, p.phase), targetLabel].filter(Boolean).join(" · ") : null,
        split: [...split].map(([name, cents]) => ({ name, cents })),
      };
    }),
  };
}
