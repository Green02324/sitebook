// Money math for phased estimates, in one place so the screen, the client
// printout and (later) the payment tracking agree to the penny.
//
// Each phase carries its own profit and contingency, worked out on that
// phase's lines, and the job total is the sum of the phase prices — so the
// parts always add up to the whole.

export function bpsOf(cents: number, bps: number): number {
  return Math.round((cents * bps) / 10000);
}

export interface PhasePrice {
  linesCents: number;
  profitCents: number;
  contingencyCents: number;
  priceCents: number;
}

export function priceFor(linesCents: number, profitBps: number, contingencyBps: number): PhasePrice {
  const profitCents = bpsOf(linesCents, profitBps);
  const contingencyCents = bpsOf(linesCents, contingencyBps);
  return { linesCents, profitCents, contingencyCents, priceCents: linesCents + profitCents + contingencyCents };
}

export type MilestoneTiming = "SIGNING" | "BEFORE_PHASE" | "END";

export interface MilestoneInput {
  id: string;
  timing: string;
  phaseId: string | null;
  amountCents: number | null;
  sortOrder: number;
}

// Suggests what each payment should be: a payment funds the work from the
// point it's due until the next one is due. "On signing" starts at the first
// phase, "before X" starts at X, and "end of job" covers the final phase. The
// first payment also picks up anything ahead of it, so the suggestions always
// total the job price.
export function suggestPayments(milestones: MilestoneInput[], phases: { id: string; priceCents: number }[]): Map<string, number> {
  const result = new Map<string, number>();
  if (milestones.length === 0 || phases.length === 0) {
    for (const m of milestones) result.set(m.id, 0);
    return result;
  }

  const startOf = (m: MilestoneInput): number => {
    if (m.timing === "SIGNING") return 0;
    if (m.timing === "END") return phases.length - 1;
    const i = phases.findIndex((p) => p.id === m.phaseId);
    // A payment whose phase was removed has nothing to anchor to.
    return i === -1 ? phases.length : i;
  };

  const ordered = [...milestones].sort((a, b) => startOf(a) - startOf(b) || a.sortOrder - b.sortOrder);
  ordered.forEach((m, i) => {
    const from = i === 0 ? 0 : startOf(m);
    const to = i === ordered.length - 1 ? phases.length : startOf(ordered[i + 1]);
    const sum = phases.slice(from, Math.max(from, to)).reduce((s, p) => s + p.priceCents, 0);
    result.set(m.id, sum);
  });
  return result;
}

// Dollar figures for a schedule written in percentages. When the shares total
// 100% the last payment takes the rounding, so the draws add up to the price.
export function percentAmounts(percents: number[], priceCents: number): number[] {
  const amounts = percents.map((bps) => bpsOf(priceCents, bps));
  if (percents.length > 0 && percents.reduce((s, x) => s + x, 0) === 10000) {
    amounts[amounts.length - 1] = priceCents - amounts.slice(0, -1).reduce((s, x) => s + x, 0);
  }
  return amounts;
}
