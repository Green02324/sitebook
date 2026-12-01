// POST /api/estimate-outline — the walkthrough's "plan this job" step.

import { Router } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "../lib/prisma";
import { ah } from "../lib/asyncHandler";
import { requireAuth } from "../lib/auth";
import { aiConfigured, draftOutline, outlineFromTemplate } from "../lib/outline";
import { DEFAULT_TYPES } from "../lib/templateDefaults";
import { parsePhases } from "./templates";

const router = Router();
router.use(requireAuth);

// Each AI draft costs real money, so cap how fast one account can ask.
const HOURLY_LIMIT = 20;
const recent = new Map<string, number[]>();
function overLimit(userId: string): boolean {
  const cutoff = Date.now() - 60 * 60 * 1000;
  const times = (recent.get(userId) ?? []).filter((t) => t > cutoff);
  if (times.length >= HOURLY_LIMIT) return true;
  times.push(Date.now());
  recent.set(userId, times);
  return false;
}

router.post(
  "/",
  ah(async (req, res) => {
    const { title, projectType, templateNames, details } = req.body as {
      title?: unknown;
      projectType?: unknown;
      templateNames?: unknown;
      details?: unknown;
    };
    const type = typeof projectType === "string" ? projectType.trim().slice(0, 120) : "";
    if (!type) {
      res.status(400).json({ error: "Choose a project type" });
      return;
    }
    const names = Array.isArray(templateNames) ? templateNames.filter((n): n is string => typeof n === "string").slice(0, 5) : [];

    // The user's saved templates, falling back to the built-in starter of the same name.
    const saved = await prisma.projectType.findMany({ where: { userId: req.user!.id, name: { in: names } } });
    const templates = names
      .map((name) => {
        const mine = saved.find((s) => s.name === name);
        return (mine ? parsePhases(mine.structure) : null) ?? DEFAULT_TYPES.find((t) => t.name === name)?.phases ?? null;
      })
      .filter((t): t is NonNullable<typeof t> => t !== null);

    const standard = (notice: string) => res.json({ source: "standard", notice, phases: outlineFromTemplate(templates) });

    if (!aiConfigured()) return void standard("AI planning isn't switched on yet, so this is your standard list.");
    if (overLimit(req.user!.id)) return void standard("You've used AI planning a lot this hour, so this is your standard list.");

    try {
      const phases = await draftOutline({
        title: typeof title === "string" ? title.trim().slice(0, 200) : "",
        projectType: type,
        details: typeof details === "string" ? details.trim().slice(0, 12000) : "",
        usual: templates.flat(),
      });
      res.json({ source: "ai", phases });
    } catch (err) {
      console.error("AI planning failed:", err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err);
      const why =
        err instanceof Anthropic.AuthenticationError
          ? "The AI key was rejected."
          : err instanceof Anthropic.RateLimitError
            ? "The AI service is busy."
            : "AI planning didn't work this time.";
      standard(`${why} This is your standard list instead.`);
    }
  }),
);

export default router;
