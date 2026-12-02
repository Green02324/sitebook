// The standard wording printed at the bottom of a client estimate and in a
// client contract. Each paragraph becomes one numbered item. A user can edit
// either text on their profile; until they do, these are what prints.
//
// Written from the Massachusetts Home Improvement Contractor law (M.G.L.
// c. 142A) and the state's sample contract language
// (https://www.mass.gov/info-details/home-improvement-contract-sample-language).
// It is a plain-language starting point, not legal advice: have an attorney
// review it before relying on it.

export const OCABR_NOTICE =
  "Office of Consumer Affairs and Business Regulation, Home Improvement Contractor Program, 1 Federal Street, Suite 0720, Boston, MA 02110, 617-973-8787";

export const DEFAULT_ESTIMATE_TERMS = [
  "This is an estimate, not a contract. In Massachusetts, home improvement work over $1,000 requires a written contract signed by both the owner and the contractor (M.G.L. c. 142A). The contract will state the start and completion dates, the payment schedule and the notices the law requires, including the owner's three-business-day right to cancel. No work will begin until a written contract has been signed and the owner has received a copy.",
  "This estimate is good for 30 days from the date above. Prices are based on current material and labor costs and may change after that.",
  "Scope of work. The price covers only the work described under Scope of Work. Work, materials and finishes that are not listed are not included. Quantities, sizes and selections are based on the information available when this estimate was prepared.",
  "Changes after the contract is signed. Once the contract is signed, any work that is added, removed or changed will be done only under a written change order signed by both the owner and the contractor. Each change order states the change and its price. That price is added to the contract price and is due as stated on the change order. No added work will be started or charged for without a signed change order.",
  "Hidden or unforeseen conditions. The price does not include conditions that cannot be seen before work begins, such as rot, insect damage, mold, asbestos, lead paint, outdated wiring or plumbing, unsuitable soil or ledge, or structural problems. If any are found, the work needed to correct them will be handled by a change order. Code upgrades that were not known when this estimate was prepared are also handled by change order.",
  "Permits. The contractor will obtain the building permits required for this work as the owner's agent. Owners who obtain their own building permits, or who hire an unregistered contractor, are not eligible for the Massachusetts Home Improvement Contractor Guaranty Fund.",
  "Payment. A deposit due before work begins cannot be more than one-third of the contract price, except for the actual cost of special-order or custom-made materials that must be ordered in advance. Payments are due as stated in the contract. Final payment is not due until the work is completed to the satisfaction of both parties.",
  "Homes built before 1978. Federal law requires lead-safe work practices when renovating a home built before 1978, and the owner must receive the EPA's Renovate Right pamphlet before work begins. Lead-safe work can add cost and time.",
  "Schedule. Start and completion dates will be set in the contract. They depend on weather, material availability, inspections, and the owner's timely decisions and site access, and may change for reasons outside the contractor's control.",
  "Owner responsibilities. The owner will provide access to the work area, water and electricity, protect or move belongings, and make selections such as fixtures and finishes in time to keep the work on schedule. Delays caused by late decisions or changed selections may change the price and the schedule.",
  "Warranty. Any warranty will be stated in writing in the contract.",
  `Contractor registration. Massachusetts requires home improvement contractors and subcontractors to be registered. Questions about a registration can be directed to the ${OCABR_NOTICE}.`,
].join("\n\n");

// The general conditions in a contract. The notices the law requires, such as
// the right to cancel and the permit clause, are fixed in the contract itself.
export const DEFAULT_CONTRACT_TERMS = [
  "Scope of work. The contract price covers only the work described under Scope of Work. Work, materials and finishes that are not listed are not included.",
  "Changes after signing. Any work that is added, removed or changed after this contract is signed will be done only under a written change order signed by both the owner and the contractor. Each change order states the change and its price. That price is added to the contract price and is due as stated on the change order. No added work will be started or charged for without a signed change order.",
  "Hidden or unforeseen conditions. The price does not include conditions that cannot be seen before work begins, such as rot, insect damage, mold, asbestos, lead paint, outdated wiring or plumbing, unsuitable soil or ledge, or structural problems. If any are found, the work needed to correct them will be handled by a change order. Code upgrades that were not known when this contract was prepared are also handled by change order.",
  "Schedule. The start and completion dates depend on weather, material availability, inspections, and the owner's timely decisions and site access. They may change for reasons outside the contractor's control.",
  "Owner responsibilities. The owner will provide access to the work area, water and electricity, protect or move belongings, and make selections such as fixtures and finishes in time to keep the work on schedule. Delays caused by late decisions or changed selections may change the price and the schedule.",
  "Homes built before 1978. Federal law requires lead-safe work practices when renovating a home built before 1978, and the owner must receive the EPA's Renovate Right pamphlet before work begins. Lead-safe work can add cost and time.",
].join("\n\n");

// One numbered item per paragraph; blank lines are ignored.
export const termsList = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
