// Applying client payments to the work. The job is a row of "buckets" in
// construction order (phase, then trade, then labor / material / line item),
// each worth its share of the client price.
//
// A payment aimed at a phase, trade or line fills that first. Whatever is left
// over spills into the rest of that phase, then the phases after it, then any
// earlier gaps. A payment with no target fills the oldest unpaid work.

export interface Bucket {
  phaseId: string;
  categoryId: string;
  // The id of the estimate line, and whether it is labor, material or other.
  part: string;
  kind: string;
  priceCents: number;
}

export interface PaymentTarget {
  id: string;
  amountCents: number;
  phaseId: string | null;
  categoryId: string | null;
  part: string | null;
  // Specific lines chosen; when present these replace categoryId and part.
  lineIds?: string[];
}

export interface Allocation {
  // Cents paid into each bucket, same order as the buckets given.
  paid: number[];
  // Where each payment went: payment id -> [{ bucket index, cents }].
  byPayment: Map<string, { bucket: number; cents: number }[]>;
  // Money beyond the whole job price.
  creditCents: number;
}

// `payments` must already be in the order received.
export function allocatePayments(buckets: Bucket[], payments: PaymentTarget[]): Allocation {
  const paid = buckets.map(() => 0);
  const byPayment = new Map<string, { bucket: number; cents: number }[]>();
  const left = new Map<string, number>();

  const pour = (payment: PaymentTarget, order: number[]) => {
    let money = left.get(payment.id)!;
    for (const i of order) {
      if (money <= 0) break;
      const take = Math.min(money, buckets[i].priceCents - paid[i]);
      if (take <= 0) continue;
      paid[i] += take;
      money -= take;
      const list = byPayment.get(payment.id)!;
      const existing = list.find((x) => x.bucket === i);
      if (existing) existing.cents += take;
      else list.push({ bucket: i, cents: take });
    }
    left.set(payment.id, money);
  };

  const all = buckets.map((_, i) => i);
  const matches = (p: PaymentTarget) =>
    all.filter((i) =>
      p.lineIds?.length
        ? buckets[i].phaseId === p.phaseId && p.lineIds.includes(buckets[i].part)
        : buckets[i].phaseId === p.phaseId &&
        (!p.categoryId || buckets[i].categoryId === p.categoryId) &&
        // "LABOR" / "MATERIAL" mean every such line; otherwise one line.
        (!p.part || (p.part === "LABOR" || p.part === "MATERIAL" ? buckets[i].kind === p.part : buckets[i].part === p.part)),
    );

  for (const p of payments) {
    byPayment.set(p.id, []);
    left.set(p.id, p.amountCents);
  }
  // Aimed money lands on its target before anything general can claim it.
  for (const p of payments) if (p.phaseId) pour(p, matches(p));

  for (const p of payments) {
    const inPhase = p.phaseId ? all.filter((i) => buckets[i].phaseId === p.phaseId) : [];
    if (inPhase.length === 0) {
      pour(p, all);
      continue;
    }
    const last = inPhase[inPhase.length - 1];
    pour(p, [...inPhase, ...all.filter((i) => i > last), ...all.filter((i) => i < inPhase[0])]);
  }

  return { paid, byPayment, creditCents: [...left.values()].reduce((s, x) => s + x, 0) };
}

// Splits a phase's client price across its parts in proportion to their cost,
// with the rounding remainder on the last so the parts add up exactly.
export function shareOut(totalCents: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (sum === 0) return weights.map(() => 0);
  const shares = weights.map((w) => Math.floor((totalCents * w) / sum));
  const lastUsed = weights.reduce((idx, w, i) => (w > 0 ? i : idx), 0);
  shares[lastUsed] += totalCents - shares.reduce((s, x) => s + x, 0);
  return shares;
}
