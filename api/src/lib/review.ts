// Where a job won and lost against its estimate, and what to do differently.
// Plain rules over the job's own numbers: the same figures always give the same
// feedback, and nothing here invents a reason the numbers don't show.

export interface ReviewInput {
  done: boolean;
  totals: {
    estimateCostCents: number;
    profitCents: number;
    contingencyCents: number;
    priceCents: number;
    costCents: number;
    owedCents: number;
    unassignedCostCents: number;
  };
  phases: {
    name: string;
    estimateCents: number;
    costCents: number;
    priceCents: number;
    trades: {
      name: string;
      estimateCents: number;
      costCents: number;
      lines: { title: string; amountCents: number; spentCents: number; quoted: boolean }[];
    }[];
  }[];
}

export interface ReviewPoint {
  tone: "good" | "bad" | "note";
  text: string;
}

export interface Review {
  done: boolean;
  plannedProfitCents: number;
  actualProfitCents: number;
  headline: ReviewPoint;
  points: ReviewPoint[];
}

const money = (cents: number) => (Math.abs(cents) / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;
const list = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}` : (items[0] ?? ""));

// Worth naming: more than $250 and either more than 5% off or more than $1,000.
const notable = (estimate: number, difference: number) => difference > 25_000 && (difference > estimate * 0.05 || difference > 100_000);

export function reviewJob(input: ReviewInput): Review {
  const { done, totals: t, phases } = input;
  const planned = t.priceCents - t.estimateCostCents;
  const actual = t.priceCents - t.costCents;
  const points: ReviewPoint[] = [];

  const trades = phases.flatMap((p) => p.trades.map((x) => ({ ...x, phase: p.name })));
  const over = trades
    .map((x) => ({ ...x, by: x.costCents - x.estimateCents }))
    .filter((x) => x.estimateCents > 0 && notable(x.estimateCents, x.by))
    .sort((a, b) => b.by - a.by);
  const unplanned = trades.filter((x) => x.estimateCents === 0 && x.costCents > 0);
  const under = trades
    .map((x) => ({ ...x, by: x.estimateCents - x.costCents }))
    .filter((x) => x.costCents > 0 && notable(x.estimateCents, x.by))
    .sort((a, b) => b.by - a.by);
  // Every overrun counts against contingency, including ones too small to name.
  const totalOver = trades.reduce((s, x) => s + Math.max(0, x.costCents - x.estimateCents), 0);

  let headline: ReviewPoint;
  if (t.costCents === 0) {
    headline = { tone: "note", text: "No costs are recorded yet, so there's nothing to compare." };
  } else if (actual < 0) {
    headline = {
      tone: "bad",
      text: `This job ${done ? "lost" : "is losing"} ${money(actual)}. Costs of ${money(t.costCents)} are more than the ${money(t.priceCents)} price.`,
    };
  } else if (!done) {
    headline = {
      tone: over.length ? "bad" : "note",
      text: `The job is still open. ${money(t.costCents)} of the ${money(t.estimateCostCents)} cost estimate has been spent, and profit so far depends on what is still to come. Mark the project Completed for the final verdict.`,
    };
  } else if (actual >= planned) {
    headline = {
      tone: "good",
      text: `This job went well. It made ${money(actual)}, which is ${actual === planned ? "exactly" : `${money(actual - planned)} more than`} the ${money(planned)} planned.${
        over.length ? ` You hit your profit number, but take another look at ${list(over.slice(0, 3).map((x) => x.name))} next time.` : ""
      }`,
    };
  } else {
    headline = {
      tone: "bad",
      text: `This job made ${money(actual)}, which is ${money(planned - actual)} short of the ${money(planned)} planned.`,
    };
  }

  if (t.costCents > 0) {
    for (const x of over.slice(0, 4)) {
      const unquoted = x.lines.filter((l) => l.spentCents > l.amountCents && !l.quoted).length;
      points.push({
        tone: "bad",
        text: `${x.name} (${x.phase}) cost ${money(x.costCents)} against ${money(x.estimateCents)}: ${money(x.by)} over, or ${percent(x.by, x.estimateCents)}. ${
          unquoted ? "The overrun was on figures with no contractor quote, so get one before pricing it next time." : "Price it higher next time."
        }`,
      });
    }
    if (unplanned.length) {
      points.push({
        tone: "bad",
        text: `${money(unplanned.reduce((s, x) => s + x.costCents, 0))} went to things that weren't estimated: ${list(unplanned.map((x) => x.name))}. Add them to your starting list for this kind of job.`,
      });
    }
    // Money not yet spent on an open job isn't money saved.
    if (done && under.length) {
      points.push({
        tone: "good",
        text: `Came in under on ${list(under.slice(0, 3).map((x) => `${x.name} (${money(x.by)})`))}. If that repeats, you can price these a little tighter.`,
      });
    }

    if (t.contingencyCents === 0) {
      if (totalOver > 0) points.push({ tone: "bad", text: `There was no contingency to cover ${money(totalOver)} of overruns. Add one next time.` });
    } else if (totalOver > t.contingencyCents) {
      // Past a fifth of the cost, more contingency isn't the answer.
      const advice =
        totalOver > t.estimateCostCents * 0.2
          ? "That's too far off for contingency to fix, so rework the estimate itself for a job like this."
          : `Consider about ${percent(totalOver, t.estimateCostCents)} contingency on a job like this.`;
      points.push({ tone: "bad", text: `Overruns of ${money(totalOver)} used up the ${money(t.contingencyCents)} contingency. ${advice}` });
    } else if (done) {
      points.push({
        tone: "good",
        text: totalOver > 0 ? `The ${money(t.contingencyCents)} contingency covered the ${money(totalOver)} of overruns.` : `No overruns: the ${money(t.contingencyCents)} contingency stayed as profit.`,
      });
    }

    if (done && t.priceCents > 0 && actual >= 0) {
      const margin = actual / t.priceCents;
      if (margin < 0.2) {
        points.push({
          tone: "note",
          text: `Profit was ${Math.round(margin * 100)}% of the price${actual >= planned ? ", even though the job hit its numbers" : ""}. Consider a higher profit figure next time.`,
        });
      }
    }
  }

  if (t.unassignedCostCents > 0) {
    points.push({ tone: "note", text: `${money(t.unassignedCostCents)} of costs aren't assigned to a phase, so the phase figures leave them out.` });
  }
  if (done && t.owedCents > 0) {
    points.push({ tone: "note", text: `The client still owes ${money(t.owedCents)}. The profit above assumes you collect it.` });
  }

  return { done, plannedProfitCents: planned, actualProfitCents: actual, headline, points };
}
