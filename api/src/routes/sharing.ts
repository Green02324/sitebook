// Sharing a job with other people, handing it over, and its edit history.
// Mounted under /api/projects/:id, so req.project is already known to be one
// the signed-in person owns or has been given.

import { Router } from "express";
import type { Request } from "express";
import { prisma } from "../lib/prisma";
import { ah } from "../lib/asyncHandler";
import { note, whoIs } from "../lib/history";

const router = Router({ mergeParams: true });

const isOwner = (req: Request) => req.project!.userId === req.effectiveUserId;

// Who has the job, and who the owner could still add (their usual collaborators).
async function sharingState(projectId: string, ownerId: string, viewerIsOwner: boolean) {
  const [owner, rows, usual] = await Promise.all([
    prisma.user.findUnique({ where: { id: ownerId }, select: { id: true, name: true, email: true } }),
    prisma.projectCollaborator.findMany({ where: { projectId }, include: { user: { select: { id: true, name: true, email: true } } }, orderBy: { createdAt: "asc" } }),
    viewerIsOwner
      ? prisma.usualCollaborator.findMany({ where: { userId: ownerId }, include: { collaborator: { select: { id: true, name: true, email: true, deactivatedAt: true } } } })
      : Promise.resolve([]),
  ]);
  const have = new Set(rows.map((r) => r.userId));
  return {
    isOwner: viewerIsOwner,
    owner,
    collaborators: rows.map((r) => r.user),
    // Only people an admin has listed for this owner, and only those not already on the job.
    canAdd: usual.map((u) => u.collaborator).filter((p) => !p.deactivatedAt && !have.has(p.id)).map(({ id, name, email }) => ({ id, name, email })),
  };
}

router.get(
  "/",
  ah(async (req, res) => {
    res.json(await sharingState(req.project!.id, req.project!.userId, isOwner(req)));
  }),
);

router.post(
  "/",
  ah(async (req, res) => {
    if (!isOwner(req)) {
      res.status(403).json({ error: "Only the job owner can share it" });
      return;
    }
    const { userId } = req.body as { userId?: string };
    const allowed = userId
      ? await prisma.usualCollaborator.findFirst({ where: { userId: req.project!.userId, collaboratorId: userId }, include: { collaborator: true } })
      : null;
    if (!allowed || allowed.collaborator.deactivatedAt) {
      res.status(400).json({ error: "That person isn't on your list of collaborators. Ask the admin to add them." });
      return;
    }
    await prisma.projectCollaborator.upsert({
      where: { projectId_userId: { projectId: req.project!.id, userId: userId! } },
      create: { projectId: req.project!.id, userId: userId! },
      update: {},
    });
    await note(req.project!.id, await whoIs(req.user!.id), "Sharing", `Shared the job with ${allowed.collaborator.name}`);
    res.json(await sharingState(req.project!.id, req.project!.userId, true));
  }),
);

router.delete(
  "/:userId",
  ah(async (req, res) => {
    // The owner can remove anyone; anyone else can only take themselves off.
    if (!isOwner(req) && req.params.userId !== req.user!.id) {
      res.status(403).json({ error: "Only the job owner can remove other people" });
      return;
    }
    const row = await prisma.projectCollaborator.findFirst({ where: { projectId: req.project!.id, userId: req.params.userId }, include: { user: true } });
    if (!row) {
      res.status(404).json({ error: "That person isn't on this job" });
      return;
    }
    await prisma.projectCollaborator.deleteMany({ where: { projectId: req.project!.id, userId: req.params.userId } });
    const actor = await whoIs(req.user!.id);
    await note(req.project!.id, actor, "Sharing", row.userId === actor.id ? "Left the job" : `Stopped sharing the job with ${row.user.name}`);
    if (row.userId === req.user!.id) {
      res.status(204).end();
      return;
    }
    res.json(await sharingState(req.project!.id, req.project!.userId, true));
  }),
);

// Make a collaborator the owner. The old owner stays on as a collaborator, so
// they can keep helping.
router.post(
  "/transfer",
  ah(async (req, res) => {
    if (!isOwner(req)) {
      res.status(403).json({ error: "Only the job owner can hand it over" });
      return;
    }
    const { userId } = req.body as { userId?: string };
    const projectId = req.project!.id;
    const person = userId ? await prisma.projectCollaborator.findFirst({ where: { projectId, userId }, include: { user: true } }) : null;
    if (!person) {
      res.status(400).json({ error: "Share the job with them first, then hand it over" });
      return;
    }
    const oldOwnerId = req.project!.userId;
    const oldOwner = await prisma.user.findUnique({ where: { id: oldOwnerId } });
    await prisma.$transaction([
      prisma.project.update({ where: { id: projectId }, data: { userId: person.userId } }),
      prisma.projectCollaborator.deleteMany({ where: { projectId, userId: person.userId } }),
      prisma.projectCollaborator.create({ data: { projectId, userId: oldOwnerId } }),
    ]);
    await note(projectId, await whoIs(req.user!.id), "Sharing", `Handed the job over: ${person.user.name} is now the owner (was ${oldOwner?.name ?? "the previous owner"})`);
    res.json(await sharingState(projectId, person.userId, false));
  }),
);

export const historyRouter = Router({ mergeParams: true });

// Newest first. Everyone on the job can read it.
historyRouter.get(
  "/",
  ah(async (req, res) => {
    const rows = await prisma.projectHistory.findMany({
      where: { projectId: req.project!.id },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    res.json(rows);
  }),
);

export default router;
