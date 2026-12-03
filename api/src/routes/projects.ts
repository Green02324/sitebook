import { Router } from "express";
import { randomUUID } from "crypto";
import type { Request } from "express";
import { prisma } from "../lib/prisma";
import { ah } from "../lib/asyncHandler";
import { requireAuth, withEffectiveUser } from "../lib/auth";
import { buildProjectReportPdf, buildEstimatePdf, buildComparisonPdf, type ReportData } from "../lib/pdf";
import { profitPercent } from "../lib/money";
import categoriesRouter from "./categories";
import transactionsRouter from "./transactions";
import planRouter, { loadPlan } from "./plan";
import jobRouter from "./job";
import changeOrdersRouter from "./changeOrders";
import sharingRouter, { historyRouter } from "./sharing";
import { trackChanges, note, whoIs } from "../lib/history";
import { parseOutline } from "../lib/outline";
import { contractorDisplay } from "../lib/contractor";
import type { Prisma, ProjectStatus } from "@prisma/client";

interface ProjectFieldsInput {
  name?: string;
  description?: string;
  status?: ProjectStatus;
  clientName?: string | null;
  clientPhone?: string | null;
  clientEmail?: string | null;
  address?: string | null;
  startDate?: string | null;
  targetCompletionDate?: string | null;
  contractAmountCents?: number | null;
}

const router = Router();
router.use(requireAuth, withEffectiveUser);

router.param("id", (req, res, next, id) => {
  prisma.project
    // The owner, or anyone the job has been shared with.
    .findFirst({ where: { id, OR: [{ userId: req.effectiveUserId }, { collaborators: { some: { userId: req.effectiveUserId } } }] } })
    .then((project) => {
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      req.project = project;
      next();
    })
    .catch(next);
});

router.get(
  "/",
  ah(async (req, res) => {
    const projects = await prisma.project.findMany({
      where: { OR: [{ userId: req.effectiveUserId }, { collaborators: { some: { userId: req.effectiveUserId } } }] },
      orderBy: { createdAt: "asc" },
      include: { _count: { select: { transactions: true } }, user: { select: { name: true } }, collaborators: { select: { userId: true } } },
    });
    res.json(
      projects.map(({ user, collaborators, ...project }) => ({
        ...project,
        isOwner: project.userId === req.effectiveUserId,
        ownerName: user.name,
        sharedWithCount: collaborators.length,
      })),
    );
  }),
);

router.post(
  "/",
  ah(async (req, res) => {
    const body = req.body as ProjectFieldsInput;
    if (!body.name) {
      res.status(400).json({ error: "Name is required" });
      return;
    }
    const project = await prisma.project.create({
      data: {
        name: body.name,
        description: body.description,
        status: body.status ?? "PLANNING",
        clientName: body.clientName,
        clientPhone: body.clientPhone,
        clientEmail: body.clientEmail,
        address: body.address,
        startDate: body.startDate ? new Date(body.startDate) : undefined,
        targetCompletionDate: body.targetCompletionDate ? new Date(body.targetCompletionDate) : undefined,
        contractAmountCents: body.contractAmountCents ?? undefined,
        userId: req.user!.id,
      },
    });
    await note(project.id, await whoIs(req.user!.id), "Project", "Created the job");
    res.status(201).json(project);
  }),
);

// Next free "YYYY-NNN" for this user.
async function nextJobNumber(userId: string): Promise<string> {
  const year = new Date().getUTCFullYear();
  const rows = await prisma.project.findMany({
    where: { userId, jobNumber: { startsWith: `${year}-` } },
    select: { jobNumber: true },
  });
  const highest = rows.reduce((m, r) => Math.max(m, Number(r.jobNumber!.slice(5)) || 0), 0);
  return `${year}-${String(highest + 1).padStart(3, "0")}`;
}

router.get(
  "/next-job-number",
  ah(async (req, res) => {
    res.json({ jobNumber: await nextJobNumber(req.user!.id) });
  }),
);

interface Contact {
  name?: string;
  phone?: string;
  email?: string;
}

// The walkthrough's "create" button: the job, its phases and trades, and the
// payment schedule, all or nothing.
router.post(
  "/phased",
  ah(async (req, res) => {
    const body = req.body as ProjectFieldsInput & {
      jobNumber?: string;
      typeNames?: string[];
      phases?: unknown;
      extraContacts?: Contact[];
      milestones?: { label?: string; timing?: string; phaseName?: string | null; percentBps?: number | null }[];
      drawMode?: string;
    };
    const name = body.name?.trim();
    const phases = parseOutline(body.phases);
    if (!name) {
      res.status(400).json({ error: "Give the job a name" });
      return;
    }
    if (!phases || phases.length === 0) {
      res.status(400).json({ error: "Choose at least one phase" });
      return;
    }
    const byPercent = body.drawMode === "PERCENT" && (body.milestones?.length ?? 0) > 0;
    if (byPercent && body.milestones!.reduce((s, m) => s + (Number.isInteger(m.percentBps) ? m.percentBps! : 0), 0) !== 10000) {
      res.status(400).json({ error: "Percentages must add up to 100%" });
      return;
    }
    const userId = req.user!.id;
    const jobNumber = body.jobNumber?.trim() || (await nextJobNumber(userId));
    const extraContacts = (body.extraContacts ?? [])
      .map((c) => ({ name: c.name?.trim() || "", phone: c.phone?.trim() || "", email: c.email?.trim() || "" }))
      .filter((c) => c.name || c.phone || c.email);

    const projectId = await prisma.$transaction(
      async (tx) => {
        const project = await tx.project.create({
          data: {
            userId,
            name,
            jobNumber,
            isPhased: true,
            drawMode: byPercent ? "PERCENT" : "AMOUNT",
            typeNames: (body.typeNames ?? []).filter((t) => typeof t === "string"),
            description: body.description?.trim() || null,
            clientName: body.clientName?.trim() || null,
            clientPhone: body.clientPhone?.trim() || null,
            clientEmail: body.clientEmail?.trim() || null,
            address: body.address?.trim() || null,
            startDate: body.startDate ? new Date(body.startDate) : null,
            targetCompletionDate: body.targetCompletionDate ? new Date(body.targetCompletionDate) : null,
            extraContacts: extraContacts.length > 0 ? extraContacts : undefined,
          },
        });

        const tradeNames = [...new Set(phases.flatMap((p) => p.trades.map((t) => t.name)))];
        await tx.category.createMany({ data: tradeNames.map((t) => ({ projectId: project.id, name: t })) });
        const categories = await tx.category.findMany({ where: { projectId: project.id } });
        const categoryId = new Map(categories.map((c) => [c.name, c.id]));

        const phaseId = new Map<string, string>();
        for (const [index, phase] of phases.entries()) {
          const created = await tx.projectPhase.create({ data: { projectId: project.id, name: phase.name, sortOrder: index } });
          phaseId.set(phase.name, created.id);
          await tx.phaseTrade.createMany({
            data: phase.trades.map((t, i) => ({ phaseId: created.id, categoryId: categoryId.get(t.name)!, sortOrder: i })),
          });
          // Every line starts unpriced, ready for figures and quotes.
          await tx.transaction.createMany({
            data: phase.trades.flatMap((t) => {
              const shared = {
                projectId: project.id,
                phaseId: created.id,
                phase: phase.name,
                categoryId: categoryId.get(t.name)!,
                type: "DEBIT" as const,
                mode: "ESTIMATE" as const,
                amountCents: 0,
              };
              let position = 0;
              return t.lines.flatMap((line) => {
                // The id is made here so sub-lines can point at their line.
                const id = randomUUID();
                return [
                  { ...shared, id, costKind: line.kind, description: line.title, sortOrder: position++ },
                  ...(line.subLines ?? []).map((sub) => ({
                    ...shared,
                    costKind: sub.kind,
                    description: sub.title,
                    parentLineId: id,
                    sortOrder: position++,
                  })),
                ];
              });
            }),
          });
        }

        const milestones = (body.milestones ?? []).filter(
          (m) => m.label?.trim() && (m.timing === "SIGNING" || m.timing === "END" || (m.timing === "BEFORE_PHASE" && phaseId.has(m.phaseName ?? ""))),
        );
        if (milestones.length > 0) {
          await tx.paymentMilestone.createMany({
            data: milestones.map((m, i) => ({
              projectId: project.id,
              label: m.label!.trim(),
              timing: m.timing!,
              phaseId: m.timing === "BEFORE_PHASE" ? phaseId.get(m.phaseName!)! : null,
              percentBps: byPercent ? (m.percentBps ?? 0) : null,
              sortOrder: i,
            })),
          });
        }
        return project.id;
      },
      { timeout: 30000 },
    );

    const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
    await note(project.id, await whoIs(req.user!.id), "Project", "Created the job");
    res.status(201).json(project);
  }),
);

// Everything below this line is about one job, so changes to it are written to its history.
router.use("/:id", trackChanges);

router.get(
  "/:id",
  ah(async (req, res) => {
    const owner = await prisma.user.findUnique({ where: { id: req.project!.userId }, select: { name: true } });
    res.json({ ...req.project, isOwner: req.project!.userId === req.effectiveUserId, ownerName: owner?.name ?? null });
  }),
);

router.put(
  "/:id",
  ah(async (req, res) => {
    const body = req.body as ProjectFieldsInput;
    const data: Prisma.ProjectUpdateInput = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.description !== undefined) data.description = body.description;
    if (body.status !== undefined) data.status = body.status;
    if (body.clientName !== undefined) data.clientName = body.clientName;
    if (body.clientPhone !== undefined) data.clientPhone = body.clientPhone;
    if (body.clientEmail !== undefined) data.clientEmail = body.clientEmail;
    if (body.address !== undefined) data.address = body.address;
    if (body.startDate !== undefined) data.startDate = body.startDate ? new Date(body.startDate) : null;
    if (body.targetCompletionDate !== undefined) data.targetCompletionDate = body.targetCompletionDate ? new Date(body.targetCompletionDate) : null;
    if (body.contractAmountCents !== undefined) data.contractAmountCents = body.contractAmountCents;
    const { jobNumber, extraContacts } = req.body as { jobNumber?: string | null; extraContacts?: { name?: string; phone?: string; email?: string }[] };
    if (jobNumber !== undefined) data.jobNumber = jobNumber?.trim() || null;
    if (Array.isArray(extraContacts)) {
      data.extraContacts = extraContacts
        .map((c) => ({ name: c.name?.trim() || "", phone: c.phone?.trim() || "", email: c.email?.trim() || "" }))
        .filter((c) => c.name || c.phone || c.email);
    }
    const project = await prisma.project.update({ where: { id: req.project!.id }, data });
    res.json(project);
  }),
);

router.delete(
  "/:id",
  ah(async (req, res) => {
    if (req.project!.userId !== req.user!.id) {
      res.status(403).json({ error: "Only the job owner can delete it" });
      return;
    }
    await prisma.project.delete({ where: { id: req.project!.id } });
    res.status(204).end();
  }),
);

router.get(
  "/:id/report",
  ah(async (req, res) => {
    const report = await buildReportData(req);
    res.json(report);
  }),
);

router.get(
  "/:id/report/pdf",
  ah(async (req, res) => {
    const report = await buildReportData(req, req.query.detailed === "true");
    const pdfBytes = await buildProjectReportPdf(report);
    const safeName = req.project!.name.replace(/[^a-z0-9-_ ]/gi, "");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}-report.pdf"`);
    res.send(Buffer.from(pdfBytes));
  }),
);

router.get(
  "/:id/estimate/pdf",
  ah(async (req, res) => {
    const transactions = await prisma.transaction.findMany({
      where: { projectId: req.project!.id, mode: "ESTIMATE" },
      include: { category: true },
      orderBy: [{ sortOrder: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    });

    const toLine = (t: (typeof transactions)[number]) => ({
      phase: t.phase,
      categoryName: t.category?.name ?? "Uncategorized",
      description: t.description,
      amountCents: t.amountCents,
    });
    // A phased job prints in phase order, with profit and contingency under it.
    const plan = req.project!.isPhased ? await loadPlan(req.project!.id) : null;
    if (plan) {
      const rank = new Map(plan.phases.map((p, i) => [p.id, i]));
      transactions.sort(
        (a, b) =>
          (rank.get(a.phaseId ?? "") ?? rank.size) - (rank.get(b.phaseId ?? "") ?? rank.size) ||
          (a.category?.name ?? "").localeCompare(b.category?.name ?? ""),
      );
    }
    const debits = transactions
      .filter((t) => t.type === "DEBIT" && (!plan || t.amountCents > 0))
      .map((t) => {
        const line = toLine(t);
        if (!plan) return line;
        const index = plan.phases.findIndex((p) => p.id === t.phaseId);
        return {
          ...line,
          phase: index < 0 ? line.phase : `Phase ${index + 1}: ${plan.phases[index].name}`,
          description: [
            // A sub-line prints with the lines it sits under.
            transactions.find((x) => x.id === transactions.find((y) => y.id === t.parentLineId)?.parentLineId)?.description,
            transactions.find((x) => x.id === t.parentLineId)?.description,
            t.quoted ? `${line.description ?? ""} (Quote In)` : line.description,
          ]
            .filter(Boolean)
            .join(" - "),
        };
      });
    const credits = transactions.filter((t) => t.type === "CREDIT").map(toLine);
    const owner = await prisma.user.findUnique({ where: { id: req.project!.userId } });

    const pdfBytes = await buildEstimatePdf({
      projectName: req.project!.name,
      contractorName: contractorDisplay(owner),
      logo: owner?.companyLogo,
      clientName: req.project!.clientName,
      address: req.project!.address,
      generatedAt: new Date().toISOString().slice(0, 10),
      debits,
      credits,
      totalDebitCents: debits.reduce((s, l) => s + l.amountCents, 0),
      totalCreditCents: credits.reduce((s, l) => s + l.amountCents, 0),
      markup: plan
        ? { profitCents: plan.totals.profitCents, contingencyCents: plan.totals.contingencyCents, priceCents: plan.totals.priceCents }
        : undefined,
    });

    const safeName = req.project!.name.replace(/[^a-z0-9-_ ]/gi, "");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}-estimate.pdf"`);
    res.send(Buffer.from(pdfBytes));
  }),
);

router.get(
  "/:id/comparison/pdf",
  ah(async (req, res) => {
    const rows = await buildComparisonRows(req.project!.id);
    const owner = await prisma.user.findUnique({ where: { id: req.project!.userId } });

    const pdfBytes = await buildComparisonPdf({
      projectName: req.project!.name,
      contractorName: contractorDisplay(owner),
      logo: owner?.companyLogo,
      generatedAt: new Date().toISOString().slice(0, 10),
      rows,
      totalEstimateDebitCents: rows.reduce((s, r) => s + r.estimateDebitCents, 0),
      totalActualDebitCents: rows.reduce((s, r) => s + r.actualDebitCents, 0),
      totalEstimateCreditCents: rows.reduce((s, r) => s + r.estimateCreditCents, 0),
      totalActualCreditCents: rows.reduce((s, r) => s + r.actualCreditCents, 0),
    });

    const safeName = req.project!.name.replace(/[^a-z0-9-_ ]/gi, "");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}-comparison.pdf"`);
    res.send(Buffer.from(pdfBytes));
  }),
);

// Phases a project has actually used, so the estimate form can offer them
// back without maintaining a separate list to keep in sync.
router.get(
  "/:id/phases",
  ah(async (req, res) => {
    const rows = await prisma.transaction.findMany({
      where: { projectId: req.project!.id, phase: { not: null } },
      distinct: ["phase"],
      select: { phase: true },
      orderBy: { phase: "asc" },
    });
    res.json(rows.map((r) => r.phase).filter((p): p is string => Boolean(p)));
  }),
);

// Shared by the comparison tab and its PDF, so the printed sheet can never
// drift from what's on screen.
async function buildComparisonRows(projectId: string) {
  const transactions = await prisma.transaction.findMany({
    where: { projectId },
    include: { category: true },
  });

  type Row = {
    categoryId: string | null;
    categoryName: string;
    estimateDebitCents: number;
    estimateCreditCents: number;
    actualDebitCents: number;
    actualCreditCents: number;
  };
  const rows = new Map<string, Row>();

  for (const tx of transactions) {
    const key = tx.categoryId ?? "uncategorized";
    const row: Row = rows.get(key) ?? {
      categoryId: tx.categoryId,
      categoryName: tx.category?.name ?? "Uncategorized",
      estimateDebitCents: 0,
      estimateCreditCents: 0,
      actualDebitCents: 0,
      actualCreditCents: 0,
    };
    const field = `${tx.mode === "ESTIMATE" ? "estimate" : "actual"}${tx.type === "DEBIT" ? "Debit" : "Credit"}Cents` as
      | "estimateDebitCents"
      | "estimateCreditCents"
      | "actualDebitCents"
      | "actualCreditCents";
    row[field] += tx.amountCents;
    rows.set(key, row);
  }

  return Array.from(rows.values()).map((row) => ({
    ...row,
    varianceDebitCents: row.actualDebitCents - row.estimateDebitCents,
    varianceCreditCents: row.actualCreditCents - row.estimateCreditCents,
  }));
}

router.get(
  "/:id/comparison",
  ah(async (req, res) => {
    res.json(await buildComparisonRows(req.project!.id));
  }),
);

async function buildReportData(req: Request, detailed = false): Promise<ReportData> {
  const projectId = req.project!.id;
  const { dateFrom, dateTo } = req.query as { dateFrom?: string; dateTo?: string };

  const where: Prisma.TransactionWhereInput = { projectId, mode: "ACTUAL" };
  if (dateFrom || dateTo) {
    where.date = {};
    if (dateFrom) where.date.gte = new Date(dateFrom);
    if (dateTo) where.date.lte = new Date(dateTo);
  }

  const transactions = await prisma.transaction.findMany({ where, include: { category: true } });

  const creditsByCategory = new Map<string, number>();
  const debitsByCategory = new Map<string, number>();
  for (const tx of transactions) {
    const name = tx.category?.name ?? "Uncategorized";
    const map = tx.type === "CREDIT" ? creditsByCategory : debitsByCategory;
    map.set(name, (map.get(name) ?? 0) + tx.amountCents);
  }

  const credits = Array.from(creditsByCategory.entries()).map(([categoryName, subtotalCents]) => ({ categoryName, subtotalCents }));
  const debits = Array.from(debitsByCategory.entries()).map(([categoryName, subtotalCents]) => ({ categoryName, subtotalCents }));
  const totalCreditCents = credits.reduce((s, c) => s + c.subtotalCents, 0);
  const totalDebitCents = debits.reduce((s, d) => s + d.subtotalCents, 0);
  const netCents = totalCreditCents - totalDebitCents;

  const owner = await prisma.user.findUnique({ where: { id: req.project!.userId } });

  return {
    projectName: req.project!.name,
    contractorName: contractorDisplay(owner),
    logo: owner?.companyLogo,
    dateFrom: dateFrom ?? null,
    dateTo: dateTo ?? null,
    transactions: detailed
      ? [...transactions]
          .sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0))
          .map((t) => ({
            date: t.date ? t.date.toISOString().slice(0, 10) : "",
            type: t.type,
            categoryName: t.category?.name ?? "Uncategorized",
            description: t.description,
            amountCents: t.amountCents,
          }))
      : undefined,
    generatedAt: new Date().toISOString().slice(0, 10),
    credits,
    debits,
    netCents,
    profitPct: profitPercent(totalCreditCents, totalDebitCents),
  };
}

router.use("/:id/sharing", sharingRouter);
router.use("/:id/history", historyRouter);
router.use("/:id/plan", planRouter);
router.use("/:id/job", jobRouter);
router.use("/:id/change-orders", changeOrdersRouter);
router.use("/:id/categories", categoriesRouter);
router.use("/:id/transactions", transactionsRouter);

export default router;
