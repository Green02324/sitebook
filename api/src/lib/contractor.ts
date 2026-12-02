// How a contractor is named on printed documents: the company when there is
// one, with the person behind it, plus the registration numbers.

import type { User } from "@prisma/client";

type Owner = Pick<User, "name" | "companyName" | "companyAddress" | "companyPhone" | "hicNumber" | "cslNumber">;

// "Acme Builders LLC (Dan Greenberg)", or just the name.
export const contractorDisplay = (owner: Pick<User, "name" | "companyName"> | null): string =>
  !owner ? "Unknown" : owner.companyName ? `${owner.companyName} (${owner.name})` : owner.name;

// "HIC Registration #: 123456   CS License #: 654321", or null when neither is set.
export const licenseLine = (owner: Pick<User, "hicNumber" | "cslNumber"> | null): string | null => {
  const parts = [owner?.hicNumber ? `HIC Registration #: ${owner.hicNumber}` : null, owner?.cslNumber ? `CS License #: ${owner.cslNumber}` : null].filter(Boolean);
  return parts.length ? parts.join("   ") : null;
};

export const contractorBlock = (owner: Owner | null) => ({
  company: owner?.companyName ?? null,
  name: owner?.name ?? "Unknown",
  address: owner?.companyAddress ?? null,
  phone: owner?.companyPhone ?? null,
  hic: owner?.hicNumber ?? null,
  csl: owner?.cslNumber ?? null,
});
