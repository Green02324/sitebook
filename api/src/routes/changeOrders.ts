// Change orders: added work agreed after the estimate. Each is numbered by job,
// carries its cost as a line in a phase, and has its own client price and due
// date. Mounted at /api/projects/:id/change-orders.

import { Router } from "express";
import type { Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ah } from "../lib/asyncHandler";
import { buildChangeOrderPdf } from "../lib/pdf";
import { CHANGE_ORDERS, loadPlan } from "./plan";
import { contractorDisplay, licenseLine } from "../lib/contractor";

const router = Router({ mergeParams: true });

router.use((req, res, next) => {
  if (!req.project!.isPhased) {
    res.status(400).json({ error: "This job doesn't use phases" });
    return;
  }
  next();
});

async function reply(req: Request, res: Response, status = 200) {
  res.status(status).json(await loadPlan(req.project!.id));
}

const cents = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 2_000_000_000;

// The checked form fields, or the complaint to show.
async function parse(req: Request) {
  const body = req.body as Record<string, unknown>;
  const projectId = req.project!.id;
  const { date, costCents, priceCents, timing } = body;
  const description = typeof body.description === "string" ? body.description.trim().slice(0, 4000) : "";
  if (!description) return "Describe the change";
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "A date is required";
  if (!cents(costCents)) return "Enter your cost (0 if there is none)";
  if (!cents(priceCents) || priceCents === 0) return "Enter the price to the client";
  const phases = await prisma.projectPhase.findMany({ where: { projectId } });
  const phase = phases.find((p) => p.id === body.phaseId);
  if (!phase) return "Choose the phase it belongs to";
  const due = timing === "BEFORE_PHASE" ? phases.find((p) => p.id === body.duePhaseId) : null;
  if (timing !== "SIGNING" && timing !== "END" && !due) return "Choose when it is due";
  return { phase, description, date: new Date(date), costCents, priceCents, timing: String(timing), duePhaseId: due?.id ?? null };
}

// "CO2: Add skylight", from the first line of the description.
const lineTitle = (number: number, description: string) => `CO${number}: ${description.split(/\r?\n/)[0]}`.slice(0, 160);

// The phase's "Change Orders" category, created the first time it's needed.
async function fileUnder(tx: Prisma.TransactionClient, projectId: string, phaseId: string) {
  const category = await tx.category.upsert({
    where: { projectId_name: { projectId, name: CHANGE_ORDERS } },
    create: { projectId, name: CHANGE_ORDERS },
    update: {},
  });
  const link = await tx.phaseTrade.findUnique({ where: { phaseId_categoryId: { phaseId, categoryId: category.id } } });
  if (!link) await tx.phaseTrade.create({ data: { phaseId, categoryId: category.id, sortOrder: await tx.phaseTrade.count({ where: { phaseId } }) } });
  return category.id;
}

// Takes the category back out of a phase once its last change order has left.
async function tidy(tx: Prisma.TransactionClient, phaseId: string | null, categoryId: string | null) {
  if (!phaseId || !categoryId) return;
  const category = await tx.category.findUnique({ where: { id: categoryId } });
  if (category?.name !== CHANGE_ORDERS) return;
  if ((await tx.transaction.count({ where: { phaseId, categoryId, mode: "ESTIMATE" } })) > 0) return;
  await tx.phaseTrade.deleteMany({ where: { phaseId, categoryId } });
}

const find = (req: Request) => prisma.changeOrder.findFirst({ where: { id: req.params.orderId, projectId: req.project!.id } });

router.post(
  "/",
  ah(async (req, res) => {
    const form = await parse(req);
    if (typeof form === "string") {
      res.status(400).json({ error: form });
      return;
    }
    const projectId = req.project!.id;
    const { phase, costCents, ...order } = form;
    await prisma.$transaction(async (tx) => {
      const { changeOrderCount: number } = await tx.project.update({ where: { id: projectId }, data: { changeOrderCount: { increment: 1 } } });
      const categoryId = await fileUnder(tx, projectId, phase.id);
      const line = await tx.transaction.create({
        data: {
          projectId,
          phaseId: phase.id,
          phase: phase.name,
          categoryId,
          type: "DEBIT",
          mode: "ESTIMATE",
          costKind: "OTHER",
          description: lineTitle(number, order.description),
          amountCents: costCents,
          sortOrder: number,
        },
      });
      await tx.changeOrder.create({ data: { ...order, projectId, number, lineId: line.id } });
    });
    await reply(req, res, 201);
  }),
);

router.put(
  "/:orderId",
  ah(async (req, res) => {
    const existing = await find(req);
    if (!existing) {
      res.status(404).json({ error: "Change order not found" });
      return;
    }
    const form = await parse(req);
    if (typeof form === "string") {
      res.status(400).json({ error: form });
      return;
    }
    const projectId = req.project!.id;
    const { phase, costCents, ...order } = form;
    await prisma.$transaction(async (tx) => {
      const line = await tx.transaction.findFirst({ where: { id: existing.lineId, projectId } });
      const moved = line && line.phaseId !== phase.id;
      const categoryId = moved ? await fileUnder(tx, projectId, phase.id) : line?.categoryId;
      await tx.transaction.updateMany({
        where: { id: existing.lineId, projectId },
        data: { phaseId: phase.id, phase: phase.name, categoryId, amountCents: costCents, description: lineTitle(existing.number, order.description) },
      });
      if (moved) {
        // Bills already entered against it move with it.
        await tx.transaction.updateMany({
          where: { projectId, mode: "ACTUAL", type: "DEBIT", targetItemId: existing.lineId },
          data: { phaseId: phase.id, phase: phase.name, categoryId },
        });
        await tidy(tx, line.phaseId, line.categoryId);
      }
      await tx.changeOrder.update({ where: { id: existing.id }, data: order });
    });
    await reply(req, res);
  }),
);

router.delete(
  "/:orderId",
  ah(async (req, res) => {
    const existing = await find(req);
    if (!existing) {
      res.status(404).json({ error: "Change order not found" });
      return;
    }
    const projectId = req.project!.id;
    await prisma.$transaction(async (tx) => {
      const line = await tx.transaction.findFirst({ where: { id: existing.lineId, projectId } });
      // Bills stay on the books, just no longer tied to a line.
      await tx.transaction.updateMany({ where: { projectId, mode: "ACTUAL", targetItemId: existing.lineId, type: "DEBIT" }, data: { targetItemId: null } });
      await tx.transaction.deleteMany({ where: { id: existing.lineId, projectId, mode: "ESTIMATE" } });
      await tx.changeOrder.delete({ where: { id: existing.id } });
      await tidy(tx, line?.phaseId ?? null, line?.categoryId ?? null);
    });
    await reply(req, res);
  }),
);

router.get(
  "/:orderId/pdf",
  ah(async (req, res) => {
    const project = req.project!;
    const plan = await loadPlan(project.id);
    const order = plan.changeOrders.find((o) => o.id === req.params.orderId);
    if (!order) {
      res.status(404).json({ error: "Change order not found" });
      return;
    }
    const owner = await prisma.user.findUnique({ where: { id: project.userId } });
    const extra = Array.isArray(project.extraContacts) ? (project.extraContacts as { name?: string }[]) : [];
    const phaseName = (id: string | null) => {
      const i = plan.phases.findIndex((p) => p.id === id);
      return i < 0 ? "a removed phase" : `Phase ${i + 1}: ${plan.phases[i].name}`;
    };

    const bytes = await buildChangeOrderPdf({
      code: order.code,
      projectName: project.name,
      jobNumber: project.jobNumber,
      contractorName: contractorDisplay(owner),
      licenses: licenseLine(owner),
      logo: owner?.companyLogo,
      clientNames: [project.clientName, ...extra.map((c) => c.name)].filter((n): n is string => Boolean(n)),
      address: project.address,
      date: order.date,
      phase: phaseName(order.phaseId),
      description: order.description,
      dueWhen: order.timing === "SIGNING" ? "On signing" : order.timing === "END" ? "At end of job" : `Before ${phaseName(order.duePhaseId)}`,
      originalCents: plan.totals.priceCents - plan.totals.changePriceCents,
      earlierCents: plan.changeOrders.filter((o) => o.number < order.number).reduce((s, o) => s + o.priceCents, 0),
      priceCents: order.priceCents,
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="change-order-${order.code.replace(/[^a-z0-9-_]/gi, "")}.pdf"`);
    res.send(Buffer.from(bytes));
  }),
);

export default router;
