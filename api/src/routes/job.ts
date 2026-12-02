// Money actually spent and received on a phased job.
// Mounted at /api/projects/:id/job. Costs and payments are ordinary ACTUAL
// transactions, so the dashboard, comparison and annual report see them too.

import { Router } from "express";
import type { Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { ah } from "../lib/asyncHandler";
import { loadJob } from "../lib/job";
import { buildJobReportPdf } from "../lib/pdf";
import { contractorDisplay, licenseLine } from "../lib/contractor";

const router = Router({ mergeParams: true });

router.use((req, res, next) => {
  if (!req.project!.isPhased) {
    res.status(400).json({ error: "This job doesn't use phases" });
    return;
  }
  next();
});

const text = (v: unknown, max = 500): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

async function reply(req: Request, res: Response, status = 200) {
  res.status(status).json(await loadJob(req.project!.id));
}

interface Entry {
  date: Date;
  amountCents: number;
  phaseId: string | null;
  phase: string | null;
  categoryId: string | null;
  // Set for a bill entered against an estimate line.
  line: { id: string; costKind: string | null } | null;
}

// Shared checks: a date, a positive amount, and a phase/trade that really
// belong to this job.
async function parseEntry(req: Request): Promise<Entry | string> {
  const { date, amountCents, phaseId, categoryId } = req.body as Record<string, unknown>;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "A date is required";
  if (typeof amountCents !== "number" || !Number.isInteger(amountCents) || amountCents <= 0 || amountCents > 2_000_000_000) {
    return "Enter an amount greater than zero";
  }
  const projectId = req.project!.id;
  // A bill against a line takes its phase, trade and type from that line.
  const lineId = (req.body as { lineId?: unknown }).lineId;
  if (lineId) {
    const line = await prisma.transaction.findFirst({ where: { id: String(lineId), projectId, mode: "ESTIMATE" } });
    if (!line) return "That line isn't on this job's estimate";
    return {
      date: new Date(date),
      amountCents,
      phaseId: line.phaseId,
      phase: line.phase,
      categoryId: line.categoryId,
      line: { id: line.id, costKind: line.costKind },
    };
  }
  const phase = phaseId ? await prisma.projectPhase.findFirst({ where: { id: String(phaseId), projectId } }) : null;
  if (phaseId && !phase) return "That phase isn't on this job";
  if (categoryId && !(await prisma.category.findFirst({ where: { id: String(categoryId), projectId } }))) return "That category isn't on this job";
  // "Other": a category typed in while entering the bill.
  const typed = text((req.body as { newCategory?: unknown }).newCategory, 80);
  let chosenId = categoryId ? String(categoryId) : null;
  if (typed) {
    if (!phase) return "Choose the phase it belongs to";
    const made = await prisma.category.upsert({ where: { projectId_name: { projectId, name: typed } }, create: { projectId, name: typed }, update: {} });
    chosenId = made.id;
  }
  return {
    date: new Date(date),
    amountCents,
    phaseId: phase?.id ?? null,
    phase: phase?.name ?? null,
    categoryId: chosenId,
    line: null,
  };
}

router.get(
  "/",
  ah(async (req, res) => reply(req, res)),
);

for (const kind of ["costs", "payments"] as const) {
  const type = kind === "costs" ? ("DEBIT" as const) : ("CREDIT" as const);

  const fields = (req: Request, { line, ...entry }: Entry) => {
    const body = req.body as Record<string, unknown>;
    if (kind === "costs") {
      const chosen = body.kind === "LABOR" || body.kind === "MATERIAL" || body.kind === "OTHER" ? body.kind : null;
      return {
        ...entry,
        // A labor or material line decides; any other line takes what was picked.
        costKind: !line ? chosen : line.costKind === "LABOR" || line.costKind === "MATERIAL" ? line.costKind : (chosen ?? line.costKind),
        vendor: text(body.vendor, 120),
        notes: text(body.note),
        // What was bought, e.g. "2x10s" or "3 days labor".
        description: text(body.item, 160),
        targetItemId: line?.id ?? null,
      };
    }
    // Chosen line items win over any trade or part.
    const lineIds = entry.phaseId && Array.isArray(body.lineIds) ? body.lineIds.filter((x): x is string => typeof x === "string").slice(0, 200) : [];
    if (lineIds.length > 0) {
      return { ...entry, categoryId: null, costKind: null, targetItemId: null, targetLineIds: lineIds, notes: text(body.note), vendor: null };
    }
    // A payment's target: a whole phase, a trade in it, or one part of that trade.
    const part = entry.phaseId && entry.categoryId ? text(body.part, 60) : null;
    const isKind = part === "LABOR" || part === "MATERIAL";
    return {
      ...entry,
      categoryId: entry.phaseId ? entry.categoryId : null,
      costKind: isKind ? part : null,
      targetItemId: part && !isKind ? part : null,
      targetLineIds: [],
      notes: text(body.note),
      vendor: null,
    };
  };

  router.post(
    `/${kind}`,
    ah(async (req, res) => {
      const entry = await parseEntry(req);
      if (typeof entry === "string") {
        res.status(400).json({ error: entry });
        return;
      }
      await prisma.transaction.create({ data: { ...fields(req, entry), projectId: req.project!.id, type, mode: "ACTUAL" } });
      await reply(req, res, 201);
    }),
  );

  router.put(
    `/${kind}/:entryId`,
    ah(async (req, res) => {
      const entry = await parseEntry(req);
      if (typeof entry === "string") {
        res.status(400).json({ error: entry });
        return;
      }
      await prisma.transaction.updateMany({
        where: { id: req.params.entryId, projectId: req.project!.id, type, mode: "ACTUAL" },
        data: fields(req, entry),
      });
      await reply(req, res);
    }),
  );

  router.delete(
    `/${kind}/:entryId`,
    ah(async (req, res) => {
      await prisma.transaction.deleteMany({ where: { id: req.params.entryId, projectId: req.project!.id, type, mode: "ACTUAL" } });
      await reply(req, res);
    }),
  );
}

router.get(
  "/report-pdf",
  ah(async (req, res) => {
    const project = req.project!;
    const job = await loadJob(project.id);
    const owner = await prisma.user.findUnique({ where: { id: project.userId } });
    const bytes = await buildJobReportPdf({
      projectName: project.name,
      jobNumber: project.jobNumber,
      contractorName: contractorDisplay(owner),
      licenses: licenseLine(owner),
      logo: owner?.companyLogo,
      clientName: project.clientName,
      address: project.address,
      generatedAt: new Date().toISOString().slice(0, 10),
      job,
    });
    const safeName = project.name.replace(/[^a-z0-9-_ ]/gi, "");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}-job-report.pdf"`);
    res.send(Buffer.from(bytes));
  }),
);

export default router;
