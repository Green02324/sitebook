// A phased job's estimate: phases, the trades in each, labor/material figures,
// extra items, profit and contingency, and the payment schedule.
// Mounted at /api/projects/:id/plan — req.project is already loaded and scoped
// to the viewer, and writes only ever reach the signed-in user's own jobs.

import { Router } from "express";
import type { Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ah } from "../lib/asyncHandler";
import { percentAmounts, priceFor, suggestPayments } from "../lib/estimate";
import { shareOut } from "../lib/allocate";
import { buildClientDocumentPdf, buildInternalEstimatePdf } from "../lib/pdf";
import { contractorBlock, contractorDisplay, licenseLine } from "../lib/contractor";
import { DEFAULT_CONTRACT_TERMS, DEFAULT_ESTIMATE_TERMS, termsList } from "../lib/documentTerms";
import { numberedLines, ownLine } from "../lib/lineNumbers";

const router = Router({ mergeParams: true });

function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, 80);
  return trimmed === "" ? null : trimmed;
}

function wholeCents(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2_000_000_000;
}

// The category change order lines are filed under in their phase.
export const CHANGE_ORDERS = "Change Orders";

export const changeOrderCode = (jobNumber: string | null, number: number) => (jobNumber ? `${jobNumber}-CO${number}` : `CO${number}`);

// Lines owned by a change order are only edited through it.
const isChangeLine = async (projectId: string, lineIds: string[]) =>
  (await prisma.changeOrder.count({ where: { projectId, lineId: { in: lineIds } } })) > 0;

const hasChangeOrders = async (projectId: string, where: { phaseId: string; categoryId?: string }) => {
  const rows = await prisma.transaction.findMany({ where: { projectId, mode: "ESTIMATE", ...where }, select: { id: true } });
  return rows.length > 0 && isChangeLine(projectId, rows.map((r) => r.id));
};

export async function loadPlan(projectId: string) {
  const [project, phases, lines, milestones, orders] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id: projectId } }),
    prisma.projectPhase.findMany({
      where: { projectId },
      orderBy: { sortOrder: "asc" },
      include: { trades: { orderBy: { sortOrder: "asc" }, include: { category: true } } },
    }),
    prisma.transaction.findMany({
      where: { projectId, mode: "ESTIMATE", type: "DEBIT" },
      orderBy: [{ sortOrder: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    }),
    prisma.paymentMilestone.findMany({ where: { projectId }, orderBy: { sortOrder: "asc" } }),
    prisma.changeOrder.findMany({ where: { projectId }, orderBy: { number: "asc" } }),
  ]);
  const orderByLine = new Map(orders.map((o) => [o.lineId, o]));

  const phaseViews = phases.map((phase) => {
    // Change orders sit after the original categories, so those keep their numbers.
    const links = [...phase.trades].sort((a, b) => Number(a.category.name === CHANGE_ORDERS) - Number(b.category.name === CHANGE_ORDERS));
    const trades = links.map((t) => {
      const flat = lines
        .filter((l) => l.phaseId === phase.id && l.categoryId === t.categoryId)
        .map((l) => ({
          id: l.id,
          title: l.description ?? (l.costKind === "LABOR" ? "Labor" : l.costKind === "MATERIAL" ? "Material" : "Item"),
          kind: l.costKind ?? "OTHER",
          amountCents: l.amountCents,
          notes: l.notes,
          quoted: l.quoted,
          parentId: l.parentLineId as string | null,
          changeOrderId: orderByLine.get(l.id)?.id ?? null,
          // A change order line is priced by agreement, not marked up.
          fixedPriceCents: orderByLine.get(l.id)?.priceCents ?? null,
        }));
      // Each line followed by everything under it (sub-lines, then their
      // sub-sub-lines), with the full total of its branch.
      const ids = new Set(flat.map((l) => l.id));
      type Arranged = (typeof flat)[number] & { depth: number; hasSubs: boolean; totalCents: number };
      const branch = (line: (typeof flat)[number], depth: number): Arranged[] => {
        const below = depth < 2 ? flat.filter((l) => l.parentId === line.id).flatMap((child) => branch(child, depth + 1)) : [];
        const totalCents = below.reduce((sum, l) => sum + l.amountCents, line.amountCents);
        return [{ ...line, parentId: depth === 0 ? null : line.parentId, depth, hasSubs: below.length > 0, totalCents }, ...below];
      };
      const mine = flat.filter((l) => !l.parentId || !ids.has(l.parentId)).flatMap((top) => branch(top, 0));
      return {
        categoryId: t.categoryId,
        name: t.category.name,
        notes: t.notes,
        sqft: t.sqft,
        lines: mine,
        totalCents: mine.reduce((s, l) => s + l.amountCents, 0),
      };
    });
    const linesCents = trades.reduce((s, t) => s + t.totalCents, 0);
    const changes = trades.flatMap((t) => t.lines).filter((l) => l.fixedPriceCents !== null);
    const changeCostCents = changes.reduce((s, l) => s + l.amountCents, 0);
    const changePriceCents = changes.reduce((s, l) => s + (l.fixedPriceCents ?? 0), 0);
    // Profit and contingency are worked on the original scope only.
    const baseCostCents = linesCents - changeCostCents;
    return {
      id: phase.id,
      name: phase.name,
      trades,
      ...priceFor(baseCostCents, project.profitBps, project.contingencyBps),
      linesCents,
      baseCostCents,
      changeCostCents,
      changePriceCents,
    };
  });

  // A flat profit or contingency figure replaces its percentage, split by each
  // phase's cost.
  const split = (fixed: number | null, key: "profitCents" | "contingencyCents") => {
    if (fixed === null || fixed === undefined) return;
    const shares = shareOut(
      fixed,
      phaseViews.map((p) => p.baseCostCents),
    );
    phaseViews.forEach((p, i) => {
      p[key] = shares[i];
      p.priceCents = p.baseCostCents + p.profitCents + p.contingencyCents;
    });
  };
  split(project.profitFixedCents, "profitCents");
  split(project.contingencyFixedCents, "contingencyCents");

  // Then each change order adds its agreed price; what it clears over cost is profit.
  for (const p of phaseViews) {
    p.priceCents += p.changePriceCents;
    p.profitCents += p.changePriceCents - p.changeCostCents;
  }

  const total = (key: "linesCents" | "profitCents" | "contingencyCents" | "priceCents" | "changeCostCents" | "changePriceCents") =>
    phaseViews.reduce((s, p) => s + p[key], 0);
  // The draws cover the original price; change orders are billed separately.
  const drawPhases = phaseViews.map((p) => ({ id: p.id, priceCents: p.priceCents - p.changePriceCents }));
  const suggested = suggestPayments(milestones, drawPhases);
  const byPercent = percentAmounts(
    milestones.map((m) => m.percentBps ?? 0),
    total("priceCents") - total("changePriceCents"),
  );

  const placed = new Map(
    phaseViews.flatMap((p) => p.trades.flatMap((t) => t.lines.map((l) => [l.id, { phaseId: p.id, costCents: l.amountCents }] as const))),
  );
  const changeOrders = orders.flatMap((o) => {
    const line = placed.get(o.lineId);
    if (!line) return [];
    return [
      {
        id: o.id,
        number: o.number,
        code: changeOrderCode(project.jobNumber, o.number),
        date: o.date.toISOString().slice(0, 10),
        description: o.description,
        priceCents: o.priceCents,
        costCents: line.costCents,
        lineId: o.lineId,
        phaseId: line.phaseId,
        timing: o.timing,
        duePhaseId: o.duePhaseId,
      },
    ];
  });

  return {
    profitBps: project.profitBps,
    profitFixedCents: project.profitFixedCents,
    contingencyBps: project.contingencyBps,
    contingencyFixedCents: project.contingencyFixedCents,
    typeNames: project.typeNames,
    status: project.status,
    drawMode: project.drawMode,
    phases: phaseViews,
    totals: {
      linesCents: total("linesCents"),
      profitCents: total("profitCents"),
      contingencyCents: total("contingencyCents"),
      priceCents: total("priceCents"),
      changeCostCents: total("changeCostCents"),
      changePriceCents: total("changePriceCents"),
    },
    changeOrders,
    milestones: milestones.map((m, i) => ({
      percentBps: m.percentBps,
      // What this payment comes to, however the schedule is written.
      dueCents: project.drawMode === "PERCENT" ? byPercent[i] : (m.amountCents ?? suggested.get(m.id) ?? 0),
      id: m.id,
      label: m.label,
      timing: m.timing,
      phaseId: m.phaseId,
      amountCents: m.amountCents,
      suggestedCents: suggested.get(m.id) ?? 0,
    })),
  };
}

async function reply(req: Request, res: Response, status = 200) {
  res.status(status).json(await loadPlan(req.project!.id));
}

router.use((req, res, next) => {
  if (!req.project!.isPhased) {
    res.status(400).json({ error: "This job doesn't use phases" });
    return;
  }
  next();
});

router.get(
  "/",
  ah(async (req, res) => reply(req, res)),
);

router.put(
  "/settings",
  ah(async (req, res) => {
    const { profitBps, contingencyBps } = req.body as { profitBps?: number; contingencyBps?: number };
    const data: Prisma.ProjectUpdateInput = {};
    for (const [key, value] of Object.entries({ profitBps, contingencyBps })) {
      if (value === undefined) continue;
      if (!Number.isInteger(value) || value < 0 || value > 100000) {
        res.status(400).json({ error: "Percentages must be between 0 and 1000" });
        return;
      }
      data[key as "profitBps" | "contingencyBps"] = value;
    }
    const { profitFixedCents } = req.body as { profitFixedCents?: number | null };
    // Choosing one way of stating profit switches off the other.
    if (profitBps !== undefined) data.profitFixedCents = null;
    else if (profitFixedCents !== undefined) {
      if (profitFixedCents !== null && !wholeCents(profitFixedCents)) {
        res.status(400).json({ error: "Profit must be a positive amount" });
        return;
      }
      data.profitFixedCents = profitFixedCents;
    }
    const { contingencyFixedCents } = req.body as { contingencyFixedCents?: number | null };
    if (contingencyBps !== undefined) data.contingencyFixedCents = null;
    else if (contingencyFixedCents !== undefined) {
      if (contingencyFixedCents !== null && !wholeCents(contingencyFixedCents)) {
        res.status(400).json({ error: "Contingency must be a positive amount" });
        return;
      }
      data.contingencyFixedCents = contingencyFixedCents;
    }
    await prisma.project.update({ where: { id: req.project!.id }, data });
    await reply(req, res);
  }),
);

// --- Phases ----------------------------------------------------------------

const findPhase = (req: Request) =>
  prisma.projectPhase.findFirst({ where: { id: req.params.phaseId, projectId: req.project!.id } });

router.post(
  "/phases",
  ah(async (req, res) => {
    const name = cleanName(req.body?.name);
    if (!name) {
      res.status(400).json({ error: "Phase name is required" });
      return;
    }
    const existing = await prisma.projectPhase.findMany({ where: { projectId: req.project!.id } });
    if (existing.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      res.status(409).json({ error: "That phase is already on this job" });
      return;
    }
    const sortOrder = existing.reduce((m, p) => Math.max(m, p.sortOrder), -1) + 1;
    await prisma.projectPhase.create({ data: { projectId: req.project!.id, name, sortOrder } });
    await reply(req, res, 201);
  }),
);

router.put(
  "/phases/:phaseId",
  ah(async (req, res) => {
    const phase = await findPhase(req);
    if (!phase) {
      res.status(404).json({ error: "Phase not found" });
      return;
    }
    const { move } = req.body as { move?: "up" | "down" };
    const name = req.body?.name === undefined ? null : cleanName(req.body.name);
    if (name) {
      await prisma.$transaction([
        prisma.projectPhase.update({ where: { id: phase.id }, data: { name } }),
        prisma.transaction.updateMany({ where: { phaseId: phase.id }, data: { phase: name } }),
      ]);
    }
    if (move === "up" || move === "down") {
      const all = await prisma.projectPhase.findMany({ where: { projectId: req.project!.id }, orderBy: { sortOrder: "asc" } });
      const from = all.findIndex((p) => p.id === phase.id);
      const to = move === "up" ? from - 1 : from + 1;
      if (to >= 0 && to < all.length) {
        [all[from], all[to]] = [all[to], all[from]];
        await prisma.$transaction(all.map((p, i) => prisma.projectPhase.update({ where: { id: p.id }, data: { sortOrder: i } })));
      }
    }
    await reply(req, res);
  }),
);

// Removing a phase takes its estimate figures with it. Actual entries are never
// deleted here — only estimate lines.
router.delete(
  "/phases/:phaseId",
  ah(async (req, res) => {
    const phase = await findPhase(req);
    if (!phase) {
      res.status(404).json({ error: "Phase not found" });
      return;
    }
    if (await hasChangeOrders(req.project!.id, { phaseId: phase.id })) {
      res.status(409).json({ error: "This phase has change orders. Move or delete them first." });
      return;
    }
    await prisma.$transaction([
      prisma.transaction.deleteMany({ where: { phaseId: phase.id, mode: "ESTIMATE" } }),
      prisma.projectPhase.delete({ where: { id: phase.id } }),
    ]);
    await reply(req, res);
  }),
);

// --- Trades within a phase -------------------------------------------------

router.post(
  "/phases/:phaseId/trades",
  ah(async (req, res) => {
    const phase = await findPhase(req);
    const name = cleanName(req.body?.name);
    if (!phase || !name) {
      res.status(400).json({ error: "A phase and category name are required" });
      return;
    }
    const projectId = req.project!.id;
    const category = await prisma.category.upsert({
      where: { projectId_name: { projectId, name } },
      create: { projectId, name },
      update: {},
    });
    const count = await prisma.phaseTrade.count({ where: { phaseId: phase.id } });
    const existing = await prisma.phaseTrade.findUnique({ where: { phaseId_categoryId: { phaseId: phase.id, categoryId: category.id } } });
    if (!existing) {
      await prisma.$transaction([
        prisma.phaseTrade.create({ data: { phaseId: phase.id, categoryId: category.id, sortOrder: count } }),
        // One line, shown as the trade's own row; sub-lines are added if wanted.
        prisma.transaction.create({
          data: {
            projectId,
            phaseId: phase.id,
            phase: phase.name,
            categoryId: category.id,
            type: "DEBIT",
            mode: "ESTIMATE",
            costKind: "OTHER",
            description: name,
            amountCents: 0,
            sortOrder: 0,
          },
        }),
      ]);
    }
    await reply(req, res, 201);
  }),
);

async function findTrade(req: Request) {
  const phase = await findPhase(req);
  if (!phase) return null;
  const link = await prisma.phaseTrade.findUnique({
    where: { phaseId_categoryId: { phaseId: phase.id, categoryId: req.params.categoryId } },
  });
  return link ? { phase, link } : null;
}

router.delete(
  "/phases/:phaseId/trades/:categoryId",
  ah(async (req, res) => {
    const found = await findTrade(req);
    if (!found) {
      res.status(404).json({ error: "Category not found" });
      return;
    }
    if (await hasChangeOrders(req.project!.id, { phaseId: found.phase.id, categoryId: req.params.categoryId })) {
      res.status(409).json({ error: "This holds change orders. Move or delete them first." });
      return;
    }
    await prisma.$transaction([
      prisma.transaction.deleteMany({ where: { phaseId: found.phase.id, categoryId: req.params.categoryId, mode: "ESTIMATE" } }),
      prisma.phaseTrade.delete({ where: { id: found.link.id } }),
    ]);
    await reply(req, res);
  }),
);

// --- Line items ------------------------------------------------------------

// Reads whichever line fields were sent; a string is the complaint to show.
function lineFields(body: Record<string, unknown>) {
  const data: { description?: string; amountCents?: number; costKind?: string; notes?: string | null; quoted?: boolean } = {};
  if (body.title !== undefined) {
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 160) : "";
    if (!title) return "Give the line a name";
    data.description = title;
  }
  if (body.amountCents !== undefined) {
    if (!wholeCents(body.amountCents)) return "Amounts must be positive numbers";
    data.amountCents = body.amountCents;
  }
  if (body.kind !== undefined) data.costKind = body.kind === "LABOR" || body.kind === "MATERIAL" ? body.kind : "OTHER";
  if (body.notes !== undefined) data.notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.slice(0, 4000) : null;
  if (body.quoted !== undefined) data.quoted = body.quoted === true;
  return data;
}

router.post(
  "/phases/:phaseId/trades/:categoryId/items",
  ah(async (req, res) => {
    const found = await findTrade(req);
    const data = lineFields(req.body ?? {});
    if (!found || typeof data === "string" || !data.description) {
      res.status(400).json({ error: typeof data === "string" ? data : "Give the line a name" });
      return;
    }
    const sortOrder = await prisma.transaction.count({ where: { phaseId: found.phase.id, categoryId: req.params.categoryId, mode: "ESTIMATE" } });
    const parentId = typeof req.body?.parentId === "string" ? req.body.parentId : null;
    const parent = parentId
      ? await prisma.transaction.findFirst({
          where: { id: parentId, projectId: req.project!.id, phaseId: found.phase.id, categoryId: req.params.categoryId, mode: "ESTIMATE" },
        })
      : null;
    if (parent && (await isChangeLine(req.project!.id, [parent.id]))) {
      res.status(409).json({ error: "A change order line can't take sub-lines" });
      return;
    }
    // Line, sub-line, sub-sub-line and no further.
    const above = parent?.parentLineId ? await prisma.transaction.findFirst({ where: { id: parent.parentLineId, projectId: req.project!.id } }) : null;
    if (parentId && (!parent || above?.parentLineId)) {
      res.status(400).json({ error: "That line can't take sub-lines" });
      return;
    }
    // Once a line has sub-lines its figure is theirs to carry.
    if (parent && parent.amountCents > 0) await prisma.transaction.update({ where: { id: parent.id }, data: { amountCents: 0 } });
    await prisma.transaction.create({
      data: {
        costKind: parent?.costKind ?? "OTHER",
        amountCents: 0,
        ...data,
        parentLineId: parent?.id ?? null,
        sortOrder,
        projectId: req.project!.id,
        phaseId: found.phase.id,
        phase: found.phase.name,
        categoryId: req.params.categoryId,
        type: "DEBIT",
        mode: "ESTIMATE",
      },
    });
    await reply(req, res, 201);
  }),
);

router.put(
  "/items/:itemId",
  ah(async (req, res) => {
    const data = lineFields(req.body ?? {});
    if (typeof data === "string") {
      res.status(400).json({ error: data });
      return;
    }
    if (await isChangeLine(req.project!.id, [req.params.itemId])) {
      res.status(409).json({ error: "Edit this under Change orders" });
      return;
    }
    // A line with sub-lines totals them; it takes no amount of its own.
    if (data.amountCents !== undefined && (await prisma.transaction.count({ where: { parentLineId: req.params.itemId, projectId: req.project!.id } }))) {
      delete data.amountCents;
    }
    await prisma.transaction.updateMany({ where: { id: req.params.itemId, projectId: req.project!.id, mode: "ESTIMATE" }, data });
    await reply(req, res);
  }),
);

router.delete(
  "/items/:itemId",
  ah(async (req, res) => {
    // The line and everything under it.
    const projectId = req.project!.id;
    const children = await prisma.transaction.findMany({ where: { projectId, mode: "ESTIMATE", parentLineId: req.params.itemId }, select: { id: true } });
    const family = [req.params.itemId, ...children.map((c) => c.id)];
    if (await isChangeLine(projectId, family)) {
      res.status(409).json({ error: "Delete this under Change orders" });
      return;
    }
    await prisma.transaction.deleteMany({
      where: { projectId, mode: "ESTIMATE", OR: [{ id: { in: family } }, { parentLineId: { in: family } }] },
    });
    await reply(req, res);
  }),
);

// --- A trade's name and notes ----------------------------------------------

// Renaming applies to this phase only, so "Plumbing" under Roughs can change
// without touching "Plumbing" under Finish.
router.put(
  "/phases/:phaseId/trades/:categoryId",
  ah(async (req, res) => {
    const found = await findTrade(req);
    if (!found) {
      res.status(404).json({ error: "Category not found" });
      return;
    }
    const projectId = req.project!.id;
    const oldId = req.params.categoryId;
    const { notes } = req.body as { notes?: unknown };
    const name = req.body?.name === undefined ? null : cleanName(req.body.name);

    const { sqft } = req.body as { sqft?: unknown };
    if (sqft !== undefined) {
      if (sqft !== null && !(Number.isInteger(sqft) && (sqft as number) >= 0 && (sqft as number) <= 10_000_000)) {
        res.status(400).json({ error: "Square feet must be a whole number" });
        return;
      }
      await prisma.phaseTrade.update({ where: { id: found.link.id }, data: { sqft: (sqft as number | null) || null } });
    }

    if (notes !== undefined) {
      const value = typeof notes === "string" && notes.trim() ? notes.slice(0, 4000) : null;
      await prisma.phaseTrade.update({ where: { id: found.link.id }, data: { notes: value } });
    }

    const current = await prisma.category.findUniqueOrThrow({ where: { id: oldId } });
    if (name && name !== current.name) {
      await prisma.transaction.updateMany({
        where: { phaseId: found.phase.id, categoryId: oldId, mode: "ESTIMATE", description: current.name },
        data: { description: name },
      });
      const elsewhere = await prisma.phaseTrade.count({ where: { categoryId: oldId, phaseId: { not: found.phase.id } } });
      const target = await prisma.category.findUnique({ where: { projectId_name: { projectId, name } } });
      if (target && (await prisma.phaseTrade.count({ where: { phaseId: found.phase.id, categoryId: target.id } }))) {
        res.status(409).json({ error: `${name} is already in this phase` });
        return;
      }
      if (!target && elsewhere === 0) {
        await prisma.category.update({ where: { id: oldId }, data: { name } });
      } else {
        const next = target ?? (await prisma.category.create({ data: { projectId, name } }));
        await prisma.$transaction([
          prisma.phaseTrade.update({ where: { id: found.link.id }, data: { categoryId: next.id } }),
          // This phase's figures, costs and payments move with the new name.
          prisma.transaction.updateMany({ where: { phaseId: found.phase.id, categoryId: oldId }, data: { categoryId: next.id } }),
        ]);
      }
    }
    await reply(req, res);
  }),
);

// --- Payment schedule ------------------------------------------------------

// Saved as a whole, which is what lets percentages be checked against 100%.
router.put(
  "/schedule",
  ah(async (req, res) => {
    const { mode, milestones } = req.body as {
      mode?: string;
      milestones?: { label?: string; timing?: string; phaseId?: string | null; amountCents?: number | null; percentBps?: number | null }[];
    };
    if ((mode !== "AMOUNT" && mode !== "PERCENT") || !Array.isArray(milestones) || milestones.length > 40) {
      res.status(400).json({ error: "Invalid payment schedule" });
      return;
    }
    const projectId = req.project!.id;
    const phaseIds = new Set((await prisma.projectPhase.findMany({ where: { projectId } })).map((p) => p.id));

    const rows = [];
    for (const [index, m] of milestones.entries()) {
      const label = cleanName(m.label);
      if (!label) {
        res.status(400).json({ error: "Every payment needs a name" });
        return;
      }
      if (m.timing !== "SIGNING" && m.timing !== "END" && !(m.timing === "BEFORE_PHASE" && phaseIds.has(m.phaseId ?? ""))) {
        res.status(400).json({ error: `Choose when "${label}" is due` });
        return;
      }
      const percentOk = Number.isInteger(m.percentBps) && m.percentBps! >= 0 && m.percentBps! <= 10000;
      if (mode === "PERCENT" && !percentOk) {
        res.status(400).json({ error: `Give "${label}" a percentage` });
        return;
      }
      if (mode === "AMOUNT" && m.amountCents != null && !wholeCents(m.amountCents)) {
        res.status(400).json({ error: "Amounts must be positive numbers" });
        return;
      }
      rows.push({
        projectId,
        label,
        timing: m.timing,
        phaseId: m.timing === "BEFORE_PHASE" ? m.phaseId! : null,
        amountCents: mode === "AMOUNT" ? (m.amountCents ?? null) : null,
        percentBps: mode === "PERCENT" ? m.percentBps! : null,
        sortOrder: index,
      });
    }
    if (mode === "PERCENT" && rows.length > 0 && rows.reduce((s, r) => s + r.percentBps!, 0) !== 10000) {
      res.status(400).json({ error: "Percentages must add up to 100%" });
      return;
    }

    await prisma.$transaction([
      prisma.paymentMilestone.deleteMany({ where: { projectId } }),
      prisma.paymentMilestone.createMany({ data: rows }),
      prisma.project.update({ where: { id: projectId }, data: { drawMode: mode } }),
    ]);
    await reply(req, res);
  }),
);

// --- Your own copy -----------------------------------------------------------

// Everything, prices and notes included. For the contractor only.
router.get(
  "/internal-pdf",
  ah(async (req, res) => {
    const project = req.project!;
    const plan = await loadPlan(project.id);
    const owner = await prisma.user.findUnique({ where: { id: project.userId } });
    const extra = Array.isArray(project.extraContacts) ? (project.extraContacts as { name?: string }[]) : [];
    const phaseName = (id: string | null) => {
      const i = plan.phases.findIndex((p) => p.id === id);
      return i < 0 ? "a removed phase" : `Phase ${i + 1}: ${plan.phases[i].name}`;
    };
    const dueWhen = (timing: string, phaseId: string | null) =>
      timing === "SIGNING" ? "on signing" : timing === "END" ? "at end of job" : `before ${phaseName(phaseId)}`;
    const position = (timing: string, phaseId: string | null) =>
      timing === "SIGNING" ? -1 : timing === "END" ? plan.phases.length : plan.phases.findIndex((p) => p.id === phaseId);

    const bytes = await buildInternalEstimatePdf({
      projectName: project.name,
      jobNumber: project.jobNumber,
      contractorName: contractorDisplay(owner),
      licenses: licenseLine(owner),
      logo: owner?.companyLogo,
      clientNames: [project.clientName, ...extra.map((c) => c.name)].filter((n): n is string => Boolean(n)),
      address: project.address,
      summary: project.description,
      generatedAt: new Date().toISOString().slice(0, 10),
      totals: {
        costCents: plan.totals.linesCents,
        profitCents: plan.totals.profitCents,
        contingencyCents: plan.totals.contingencyCents,
        priceCents: plan.totals.priceCents,
        changePriceCents: plan.totals.changePriceCents,
      },
      phases: plan.phases.map((p, i) => ({
        number: i + 1,
        name: p.name,
        costCents: p.linesCents,
        profitCents: p.profitCents,
        contingencyCents: p.contingencyCents,
        priceCents: p.priceCents,
        trades: p.trades.map((t, n) => {
          const own = ownLine(t);
          return {
            number: n + 1,
            name: t.name,
            sqft: t.sqft,
            notes: t.notes,
            totalCents: t.totalCents,
            own: own ? { kind: own.kind, quoted: own.quoted, notes: own.notes } : null,
            lines: numberedLines(t, n + 1).map(({ line, number, level }) => ({
              number,
              level,
              title: line.title,
              kind: line.kind,
              quoted: line.quoted,
              totalCents: line.totalCents,
              notes: line.notes,
              changeOrder: line.changeOrderId !== null,
            })),
          };
        }),
      })),
      changeOrders: plan.changeOrders.map((o) => ({
        code: o.code,
        description: o.description,
        costCents: o.costCents,
        priceCents: o.priceCents,
        dueWhen: dueWhen(o.timing, o.duePhaseId),
      })),
      // Draws and change orders in the order they fall due.
      schedule: [
        ...plan.milestones.map((m) => ({
          label: plan.drawMode === "PERCENT" ? `${m.label} ${(m.percentBps ?? 0) / 100}%` : m.label,
          timing: m.timing,
          phaseId: m.phaseId,
          amountCents: m.dueCents,
        })),
        ...plan.changeOrders.map((o) => ({ label: `Change order ${o.code}`, timing: o.timing, phaseId: o.duePhaseId, amountCents: o.priceCents })),
      ]
        .sort((a, b) => position(a.timing, a.phaseId) - position(b.timing, b.phaseId))
        .map((s) => ({ label: s.label, dueWhen: dueWhen(s.timing, s.phaseId), amountCents: s.amountCents })),
    });

    const safeName = project.name.replace(/[^a-z0-9-_ ]/gi, "");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}-internal-estimate.pdf"`);
    res.send(Buffer.from(bytes));
  }),
);

// --- The client's copy -----------------------------------------------------

const longDate = (date: Date, timeZone: string) => date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone });

// The client document, as an estimate or as a full home improvement contract:
// the scope phase by phase (names only), one price, and (only if asked) a price
// for each phase. Line prices, the labor/material split, profit, contingency and
// private notes are never passed to the PDF builder, so none can leak into it.
router.get(
  "/client-pdf",
  ah(async (req, res) => {
    const project = req.project!;
    const plan = await loadPlan(project.id);
    const owner = await prisma.user.findUnique({ where: { id: project.userId } });
    const extra = Array.isArray(project.extraContacts) ? (project.extraContacts as { name?: string }[]) : [];
    const clientNames = [project.clientName, ...extra.map((c) => c.name)].filter((n): n is string => Boolean(n));
    const showPhaseCosts = req.query.phaseCosts === "true";
    const contract = req.query.kind === "contract";
    const originalCents = plan.totals.priceCents - plan.totals.changePriceCents;

    // A contract can't go out with blanks, so say what's missing first.
    if (contract) {
      const missing = [
        !owner?.hicNumber && "your HIC registration number",
        !owner?.companyAddress && "your business address",
        clientNames.length === 0 && "the homeowner's name",
        !project.address && "the project address",
        !project.startDate && "the start date",
        !project.targetCompletionDate && "the completion date",
        plan.milestones.length === 0 && "a payment schedule",
      ].filter(Boolean);
      if (missing.length > 0) {
        res.status(400).json({
          error: `Before you print a contract, add ${missing.join(", ")}. Business details are on your Profile; the address, names and dates are under the project's Edit button.`,
        });
        return;
      }
      const scheduled = plan.milestones.reduce((sum, m) => sum + m.dueCents, 0);
      if (scheduled !== originalCents) {
        const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
        res.status(400).json({ error: `The payment schedule adds up to ${dollars(scheduled)}, not the contract price of ${dollars(originalCents)}. Fix the payment schedule first.` });
        return;
      }
    }

    const phaseName = (id: string | null) => {
      const i = plan.phases.findIndex((p) => p.id === id);
      return i < 0 ? "a removed phase" : `Phase ${i + 1}: ${plan.phases[i].name}`;
    };
    const position = (m: { timing: string; phaseId: string | null }) =>
      m.timing === "SIGNING" ? -1 : m.timing === "END" ? plan.phases.length : plan.phases.findIndex((p) => p.id === m.phaseId);

    const bytes = await buildClientDocumentPdf({
      kind: contract ? "CONTRACT" : "ESTIMATE",
      projectName: project.name,
      jobNumber: project.jobNumber,
      dateText: longDate(new Date(), "America/New_York"),
      summary: project.description,
      contractor: contractorBlock(owner),
      logo: owner?.companyLogo,
      clientNames,
      address: project.address,
      startDateText: project.startDate ? longDate(project.startDate, "UTC") : null,
      completionDateText: project.targetCompletionDate ? longDate(project.targetCompletionDate, "UTC") : null,
      // Only what carries a price, and never the lines a change order owns: an
      // unpriced "Septic" on the client's copy would read as included.
      phases: plan.phases
        .map((p, i) => {
          const trades = p.trades
            .map((t) => {
              const priced = t.lines.filter((l) => l.fixedPriceCents === null && l.totalCents > 0);
              return { name: t.name, priced };
            })
            .filter((t) => t.priced.length > 0)
            .map((t, n) => ({
              number: n + 1,
              name: t.name,
              lines: numberedLines({ name: t.name, lines: t.priced }, n + 1).map(({ line, number, level }) => ({ number, level, title: line.title })),
            }));
          return { number: i + 1, name: p.name, priceCents: showPhaseCosts ? p.priceCents - p.changePriceCents : null, trades };
        })
        .filter((p) => p.trades.length > 0),
      totalCents: originalCents,
      changeOrders: plan.changeOrders.map((o) => ({ code: o.code, description: o.description, priceCents: o.priceCents })),
      payments: [...plan.milestones]
        .sort((x, y) => position(x) - position(y))
        .map((m) => ({
          label: m.label,
          dueWhen: m.timing === "SIGNING" ? "due on signing" : m.timing === "END" ? "due at end of job" : `due before ${phaseName(m.phaseId)}`,
          amountCents: m.dueCents,
        })),
      terms: termsList((contract ? owner?.contractTerms ?? DEFAULT_CONTRACT_TERMS : owner?.estimateTerms ?? DEFAULT_ESTIMATE_TERMS) || ""),
    });

    const safeName = project.name.replace(/[^a-z0-9-_ ]/gi, "");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}-${contract ? "contract" : "estimate"}-for-client.pdf"`);
    res.send(Buffer.from(bytes));
  }),
);

export default router;
