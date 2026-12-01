import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ah } from "../lib/asyncHandler";
import { requireAuth } from "../lib/auth";
import { DEFAULT_TYPES, STANDARD_PHASES, TEMPLATE_VERSION, renameSoftCosts, upgradePhases, type TemplatePhase } from "../lib/templateDefaults";

// Templates belong to the signed-in user and only matter when creating or
// editing their own jobs, so there is deliberately no admin drill-in here.
const router = Router();
router.use(requireAuth);

function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, 80);
  return trimmed === "" ? null : trimmed;
}

export function parsePhases(value: unknown): TemplatePhase[] | null {
  if (!Array.isArray(value)) return null;
  const phases: TemplatePhase[] = [];
  for (const raw of value) {
    const name = cleanName((raw as { name?: unknown })?.name);
    const trades = (raw as { trades?: unknown })?.trades;
    if (!name || !Array.isArray(trades)) return null;
    const unique = [...new Set(trades.map(cleanName).filter((t): t is string => t !== null))];
    if (!phases.some((p) => p.name === name)) phases.push({ name, trades: unique });
  }
  return phases;
}

function structureOf(value: Prisma.JsonValue): TemplatePhase[] {
  return parsePhases(value) ?? [];
}

async function ensureDefaults(userId: string) {
  if ((await prisma.projectType.count({ where: { userId } })) > 0) return;
  await prisma.projectType.createMany({
    data: DEFAULT_TYPES.map((t) => ({ userId, name: t.name, structure: t.phases as unknown as Prisma.InputJsonValue, version: TEMPLATE_VERSION })),
    skipDuplicates: true,
  });
}

async function upgradeOld(userId: string) {
  const old = await prisma.projectType.findMany({ where: { userId, version: { lt: TEMPLATE_VERSION } } });
  for (const type of old) {
    // Rename before adding, so new soft-cost trades join the renamed phase.
    let phases = renameSoftCosts(structureOf(type.structure));
    if (type.version < 2) phases = upgradePhases(type.name, phases);
    const structure = phases as unknown as Prisma.InputJsonValue;
    await prisma.projectType.update({ where: { id: type.id }, data: { structure, version: TEMPLATE_VERSION } });
  }
}

router.get(
  "/",
  ah(async (req, res) => {
    const userId = req.user!.id;
    await ensureDefaults(userId);
    await upgradeOld(userId);
    const [types, used] = await Promise.all([
      prisma.projectType.findMany({ where: { userId }, orderBy: { name: "asc" } }),
      prisma.category.findMany({ where: { project: { userId }, phaseTrades: { some: {} } }, distinct: ["name"], select: { name: true } }),
    ]);

    // The trade library: everything in the standard list, in any template, or
    // already used on a job.
    const trades = new Set<string>();
    for (const phase of STANDARD_PHASES) phase.trades.forEach((t) => trades.add(t));
    for (const type of types) structureOf(type.structure).forEach((p) => p.trades.forEach((t) => trades.add(t)));
    used.forEach((c) => trades.add(c.name));

    res.json({
      types: types.map((t) => ({ id: t.id, name: t.name, phases: structureOf(t.structure) })),
      standardPhases: STANDARD_PHASES,
      trades: [...trades].sort((a, b) => a.localeCompare(b)),
    });
  }),
);

// Creates a type, or replaces the phases of an existing one with that name.
router.post(
  "/",
  ah(async (req, res) => {
    const name = cleanName(req.body?.name);
    const phases = parsePhases(req.body?.phases);
    if (!name || !phases) {
      res.status(400).json({ error: "A name and a list of phases are required" });
      return;
    }
    const structure = phases as unknown as Prisma.InputJsonValue;
    const type = await prisma.projectType.upsert({
      where: { userId_name: { userId: req.user!.id, name } },
      create: { userId: req.user!.id, name, structure, version: TEMPLATE_VERSION },
      update: { structure, version: TEMPLATE_VERSION },
    });
    res.status(201).json({ id: type.id, name: type.name, phases });
  }),
);

// Applies one change made on a job back to its template, rather than
// overwriting the whole thing — which matters when a job combines templates.
router.patch(
  "/by-name",
  ah(async (req, res) => {
    const { typeName, op, phaseName, trade } = req.body as { typeName?: string; op?: string; phaseName?: string; trade?: string };
    let type = typeName
      ? await prisma.projectType.findUnique({ where: { userId_name: { userId: req.user!.id, name: typeName } } })
      : null;
    const starter = DEFAULT_TYPES.find((t) => t.name === typeName);
    if (!type && starter) {
      type = await prisma.projectType.create({
        data: { userId: req.user!.id, name: starter.name, structure: starter.phases as unknown as Prisma.InputJsonValue, version: TEMPLATE_VERSION },
      });
    }
    if (!type) {
      res.status(404).json({ error: "Template not found" });
      return;
    }
    const phase = cleanName(phaseName);
    if (!phase) {
      res.status(400).json({ error: "A phase is required" });
      return;
    }
    let phases = structureOf(type.structure);
    const ensurePhase = () => {
      let p = phases.find((x) => x.name === phase);
      if (!p) {
        p = { name: phase, trades: [] };
        phases.push(p);
      }
      return p;
    };
    const tradeName = cleanName(trade);

    if (op === "addPhase") ensurePhase();
    else if (op === "removePhase") phases = phases.filter((p) => p.name !== phase);
    else if (op === "addTrade" && tradeName) {
      const p = ensurePhase();
      if (!p.trades.includes(tradeName)) p.trades.push(tradeName);
    } else if (op === "removeTrade" && tradeName) {
      phases = phases.map((p) => (p.name === phase ? { ...p, trades: p.trades.filter((t) => t !== tradeName) } : p));
    } else {
      res.status(400).json({ error: "Unknown change" });
      return;
    }

    await prisma.projectType.update({ where: { id: type.id }, data: { structure: phases as unknown as Prisma.InputJsonValue } });
    res.json({ ok: true });
  }),
);

router.delete(
  "/:id",
  ah(async (req, res) => {
    await prisma.projectType.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    res.status(204).end();
  }),
);

export default router;
