// The live money picture of a phased job: price, payments, costs and profit by
// phase and trade. The actuals screen, the reports screen and the report PDF
// all read this, so they can't disagree.

import { prisma } from "./prisma";
import { allocatePayments, shareOut, type Bucket } from "./allocate";
import { loadPlan } from "../routes/plan";
import { reviewJob } from "./review";
import { jobCharts } from "./jobCharts";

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
    const parts = phase.trades.flatMap((t) =>
      t.lines.map((l) => ({ categoryId: t.categoryId, part: l.id, kind: l.kind, label: l.title, cost: l.amountCents, fixed: l.fixedPriceCents })),
    );
    // A change order keeps its agreed price; the rest of the phase is shared by cost.
    const priced = shareOut(
      phase.priceCents - phase.changePriceCents,
      parts.map((p) => (p.fixed === null ? p.cost : 0)),
    );
    parts.forEach((p, i) => {
      buckets.push({ phaseId: phase.id, categoryId: p.categoryId, part: p.part, kind: p.kind, priceCents: p.fixed ?? priced[i] });
      partLabel.push(p.label);
    });
  }

  // Everything under each line, however deep.
  const allLines = plan.phases.flatMap((p) => p.trades.flatMap((t) => t.lines));
  const below = (id: string): string[] => allLines.filter((l) => l.parentId === id).flatMap((l) => [l.id, ...below(l.id)]);

  const allocation = allocatePayments(
    buckets,
    payments.map((p) => ({
      id: p.id,
      amountCents: p.amountCents,
      phaseId: p.phaseId,
      categoryId: p.phaseId ? p.categoryId : null,
      part: p.phaseId ? (p.targetItemId ?? p.costKind) : null,
      lineIds: p.targetLineIds?.flatMap((id) => [id, ...below(id)]),
    })),
  );

  const sumWhere = (keep: (b: Bucket) => boolean, values: number[]) => buckets.reduce((s, b, i) => (keep(b) ? s + values[i] : s), 0);
  const prices = buckets.map((b) => b.priceCents);
  const costFor = (keep: (c: (typeof costs)[number]) => boolean) => costs.filter(keep).reduce((s, c) => s + c.amountCents, 0);
  const phaseIds = new Set(plan.phases.map((p) => p.id));

  const bill = (c: (typeof costs)[number]) => ({
    kind: c.costKind,
    id: c.id,
    date: iso(c.date),
    amountCents: c.amountCents,
    vendor: c.vendor,
    item: c.description,
    note: c.notes,
  });

  const phases = plan.phases.map((phase) => {
    // Costs can be logged against a trade that was never estimated; show it too.
    const listed = new Set(phase.trades.map((t) => t.categoryId));
    const extra = [...new Set(costs.filter((c) => c.phaseId === phase.id && c.categoryId && !listed.has(c.categoryId)).map((c) => c.categoryId!))];
    const trades = [
      ...phase.trades.map((t) => ({ categoryId: t.categoryId, name: t.name, estimateCents: t.totalCents, notes: t.notes, sqft: t.sqft, lines: t.lines })),
      ...extra.map((id) => ({
        categoryId: id,
        name: tradeName.get(id) ?? "Category",
        estimateCents: 0,
        notes: null,
        sqft: null,
        lines: [] as (typeof phase.trades)[number]["lines"],
      })),
    ].map((t) => {
      const mine = (b: Bucket) => b.phaseId === phase.id && b.categoryId === t.categoryId;
      const tradeCosts = costs.filter((c) => c.phaseId === phase.id && c.categoryId === t.categoryId);
      const lineIds = new Set(t.lines.map((l) => l.id));
      const spent = (kind: string) => tradeCosts.filter((c) => c.costKind === kind).reduce((s, c) => s + c.amountCents, 0);
      const estimated = (kind: string) => t.lines.filter((l) => l.kind === kind).reduce((s, l) => s + l.amountCents, 0);
      const withMoney = t.lines.map((l) => {
          const bills = tradeCosts.filter((c) => c.targetItemId === l.id).map(bill);
          const mineOnly = (b: Bucket) => b.part === l.id;
          return {
            ...l,
            bills,
            spentCents: bills.reduce((s, x) => s + x.amountCents, 0),
            priceCents: sumWhere(mineOnly, prices),
            paidCents: sumWhere(mineOnly, allocation.paid),
          };
        });
      return {
        ...t,
        // A main line's totals include everything under it.
        lines: withMoney.map((l) => {
          const ids = new Set([l.id, ...below(l.id)]);
          const family = withMoney.filter((x) => ids.has(x.id));
          const sum = (key: "spentCents" | "priceCents" | "paidCents") => family.reduce((total, x) => total + x[key], 0);
          return { ...l, totalSpentCents: sum("spentCents"), totalPriceCents: sum("priceCents"), totalPaidCents: sum("paidCents") };
        }),
        laborCostCents: spent("LABOR"),
        materialCostCents: spent("MATERIAL"),
        laborEstimateCents: estimated("LABOR"),
        materialEstimateCents: estimated("MATERIAL"),
        // Bills for something that wasn't a line on the estimate.
        otherBills: tradeCosts.filter((c) => !c.targetItemId || !lineIds.has(c.targetItemId)).map(bill),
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

  const phaseName = new Map(plan.phases.map((p, i) => [p.id, `Phase ${i + 1}: ${p.name}`]));
  const where = (phaseId: string | null, categoryId: string | null, fallbackPhase: string | null) =>
    [phaseId ? phaseName.get(phaseId) : fallbackPhase, categoryId ? tradeName.get(categoryId) : null].filter(Boolean).join(" · ");

  const lineTitle = new Map(plan.phases.flatMap((p) => p.trades.flatMap((t) => t.lines.map((l) => [l.id, l.title] as const))));

  const totalCost = costs.reduce((s, c) => s + c.amountCents, 0);
  const received = payments.reduce((s, p) => s + p.amountCents, 0);

  // The draws in the order they fall due, each filled from money received.
  // Change orders are payments of their own, after any draw due at the same time.
  const position = (m: { timing: string; phaseId: string | null }) =>
    m.timing === "SIGNING" ? -1 : m.timing === "END" ? plan.phases.length : plan.phases.findIndex((p) => p.id === m.phaseId);
  let unapplied = received;
  const schedule = [
    ...plan.milestones,
    ...plan.changeOrders.map((o) => ({ id: o.id, label: `Change order ${o.code}`, timing: o.timing, phaseId: o.duePhaseId, dueCents: o.priceCents })),
  ]
    .sort((a, b) => position(a) - position(b))
    .map((m) => {
      const got = Math.min(unapplied, m.dueCents);
      unapplied -= got;
      return {
        id: m.id,
        label: m.label,
        dueWhen:
          m.timing === "SIGNING"
            ? "On signing"
            : m.timing === "END"
              ? "End of job"
              : `Before ${phaseName.get(m.phaseId ?? "") ?? "a removed phase"}`,
        dueCents: m.dueCents,
        receivedCents: got,
      };
    });

  const result = {
    schedule,
    changeOrders: plan.changeOrders,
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
      lineId: c.targetItemId && lineTitle.has(c.targetItemId) ? c.targetItemId : null,
      appliedTo: [where(c.phaseId, c.categoryId, c.phase), lineTitle.get(c.targetItemId ?? "")].filter(Boolean).join(" · ") || "Not assigned",
      kind: c.costKind,
      vendor: c.vendor,
      item: c.description,
      note: c.notes,
    })),
    payments: [...payments].reverse().map((p) => {
      // Collapse the split to one figure per phase for a readable trail.
      const split = new Map<string, number>();
      for (const a of allocation.byPayment.get(p.id) ?? []) {
        const name = phaseName.get(buckets[a.bucket].phaseId)!;
        split.set(name, (split.get(name) ?? 0) + a.cents);
      }
      const target = p.targetItemId ?? p.costKind;
      const targetLabel =
        target === "LABOR"
          ? "Labor"
          : target === "MATERIAL"
            ? "Material"
            : target
              ? partLabel[buckets.findIndex((b) => b.part === target)]
              : null;
      return {
        id: p.id,
        date: iso(p.date),
        amountCents: p.amountCents,
        phaseId: p.phaseId,
        categoryId: p.categoryId,
        part: target,
        lineIds: p.targetLineIds ?? [],
        note: p.notes,
        aimedAt: p.phaseId
          ? [where(p.phaseId, p.categoryId, p.phase), p.targetLineIds?.length ? p.targetLineIds.map((id) => lineTitle.get(id) ?? "a removed line").join(", ") : targetLabel]
              .filter(Boolean)
              .join(" · ")
          : null,
        split: [...split].map(([name, cents]) => ({ name, cents })),
      };
    }),
  };

  // The review reads each main line as one figure, sub-lines included.
  const labelled = result.phases.map((p, i) => ({
    ...p,
    name: `Phase ${i + 1}: ${p.name}`,
    trades: p.trades.map((t) => ({
      ...t,
      lines: t.lines
        .filter((l) => !l.parentId)
        .map((l) => ({
          title: l.title,
          amountCents: l.totalCents,
          spentCents: l.totalSpentCents,
          quoted: l.quoted || (l.hasSubs && t.lines.filter((x) => x.parentId === l.id).every((x) => x.quoted)),
        })),
    })),
  }));
  const done = plan.status === "COMPLETED";
  const charts = jobCharts({
    done,
    totals: result.totals,
    phases: result.phases.map((p, i) => ({ name: `Phase ${i + 1}: ${p.name}`, estimateCents: p.estimateCents, costCents: p.costCents })),
    costs: result.costs.map((c) => ({ date: c.date, amountCents: c.amountCents })),
    payments: result.payments.map((p) => ({ date: p.date, amountCents: p.amountCents })),
    // The job's own calendar is New England's.
    today: new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }),
  });
  return { ...result, charts, review: reviewJob({ done, totals: result.totals, phases: labelled }) };
}
