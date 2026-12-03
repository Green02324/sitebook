export type Role = "ADMIN" | "ADMIN_READONLY" | "USER";

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Admin",
  ADMIN_READONLY: "Admin (read-only)",
  USER: "User",
};
export type ProjectStatus = "PLANNING" | "ACTIVE" | "COMPLETED";
export type TransactionType = "DEBIT" | "CREDIT";
export type TransactionMode = "ESTIMATE" | "ACTUAL";

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  role: Role;
  createdAt: string;
  // Set when the account has been switched off; its data is untouched.
  deactivatedAt: string | null;
  // Fallback hourly rate for consulting engagements without their own.
  consultingRateCents: number | null;
  // Printed on estimates, contracts and change orders.
  companyName: string | null;
  companyAddress: string | null;
  companyPhone: string | null;
  hicNumber: string | null;
  cslNumber: string | null;
  // Whether a company logo is saved (the picture is fetched separately).
  hasLogo?: boolean;
  // Custom wording; null means the standard text.
  estimateTerms: string | null;
  contractTerms: string | null;
}

export interface UserWithProjectCount extends User {
  projectCount: number;
}

export interface Project {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  clientName: string | null;
  clientPhone: string | null;
  clientEmail: string | null;
  address: string | null;
  startDate: string | null;
  targetCompletionDate: string | null;
  contractAmountCents: number | null;
  // Set up through the walkthrough: estimated by phase and trade.
  isPhased: boolean;
  jobNumber: string | null;
  typeNames: string[];
  extraContacts: { name: string; phone: string; email: string }[] | null;
  createdAt: string;
  updatedAt: string;
  _count?: { transactions: number };
  // Sharing: whether the signed-in person owns the job, who does, and how many others have it.
  isOwner?: boolean;
  ownerName?: string | null;
  sharedWithCount?: number;
}

export interface Person {
  id: string;
  name: string;
  email: string;
}

export interface SharingState {
  isOwner: boolean;
  owner: Person;
  collaborators: Person[];
  canAdd: Person[];
}

export interface HistoryEntry {
  id: string;
  actorName: string;
  area: "Estimate" | "Actuals" | "Change orders" | "Project" | "Sharing";
  summary: string;
  createdAt: string;
}

export interface Category {
  id: string;
  projectId: string;
  name: string;
  createdAt: string;
}

export interface Transaction {
  id: string;
  phase: string | null;
  projectId: string;
  categoryId: string | null;
  category?: Category | null;
  type: TransactionType;
  mode: TransactionMode;
  // Null on estimates, which are organised by phase instead of by date.
  date: string | null;
  amountCents: number;
  description: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardProjectSummary {
  id: string;
  name: string;
  status: ProjectStatus;
  createdAt: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
}

export interface DashboardResponse {
  year: number;
  totalIncomeCents: number;
  totalExpenseCents: number;
  overheadCents: number;
  projects: DashboardProjectSummary[];
  availableYears: number[];
}

export interface DashboardBreakdown {
  debits: { name: string; amountCents: number }[];
}

export interface ReportLine {
  categoryName: string;
  subtotalCents: number;
}

export interface ReportResponse {
  projectName: string;
  contractorName: string;
  dateFrom: string | null;
  dateTo: string | null;
  generatedAt: string;
  credits: ReportLine[];
  debits: ReportLine[];
  netCents: number;
  profitPct: number | null;
}

export interface ComparisonRow {
  categoryId: string | null;
  categoryName: string;
  estimateDebitCents: number;
  estimateCreditCents: number;
  actualDebitCents: number;
  actualCreditCents: number;
  varianceDebitCents: number;
  varianceCreditCents: number;
}

export interface OverheadCategory {
  id: string;
  userId: string;
  name: string;
  createdAt: string;
}

export interface OverheadExpense {
  id: string;
  userId: string;
  categoryId: string | null;
  category?: OverheadCategory | null;
  date: string;
  amountCents: number;
  description: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AnnualSummaryProjectLine {
  name: string;
  status: ProjectStatus;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  profitPct: number | null;
}

export interface AnnualSummaryResponse {
  year: number;
  contractorName: string;
  generatedAt: string;
  projects: AnnualSummaryProjectLine[];
  overheadCents: number;
  grandNetCents: number;
}

export interface DetailedTxLine {
  date: string;
  type: TransactionType;
  categoryName: string;
  amountCents: number;
  description: string | null;
}

export interface AnnualDetailedResponse {
  year: number;
  contractorName: string;
  generatedAt: string;
  projects: { name: string; transactions: DetailedTxLine[] }[];
  overhead: DetailedTxLine[];
}

export interface LedgerLine {
  date: string;
  source: string;
  categoryName: string;
  amountCents: number;
}

export interface AnnualLedgerResponse {
  year: number;
  contractorName: string;
  generatedAt: string;
  credits: LedgerLine[];
  debits: LedgerLine[];
  totalCredits: number;
  totalDebits: number;
  netCents: number;
}

export type PaidStatus = "UNPAID" | "PARTIAL" | "PAID";

export interface ConsultingEntry {
  id: string;
  billId: string;
  date: string;
  minutes: number;
  summary: string | null;
  rateCents: number | null;
  amountCents: number;
  paidCents: number;
  status: PaidStatus;
}

export type ExpenseCategory = "Materials" | "Fee" | "Travel" | "Other";

export interface ConsultingExpense {
  id: string;
  billId: string;
  date: string;
  category: ExpenseCategory;
  description: string | null;
  amountCents: number;
  paidCents: number;
  reimbursedCents: number;
  status: PaidStatus;
}

export interface ConsultingBill {
  id: string;
  number: number;
  closed: boolean;
  closedAt: string | null;
  minutes: number;
  amountCents: number;
  expenseCents: number;
  paidCents: number;
  status: PaidStatus;
  entries: ConsultingEntry[];
  expenses: ConsultingExpense[];
}

export interface ConsultingSummary {
  totalMinutes: number;
  billableCents: number;
  expenseCents: number;
  paidCents: number;
  balanceCents: number;
  creditCents: number;
  unpaidMinutes: number;
  unratedMinutes: number;
  bills: ConsultingBill[];
}

export interface ConsultingEngagementHeadline {
  id: string;
  name: string;
  clientName: string | null;
  clientEmail: string | null;
  rateCents: number | null;
  effectiveRateCents: number | null;
  archivedAt: string | null;
  createdAt: string;
  openBillNumber: number | null;
  lastEntryDate: string | null;
  totalMinutes: number;
  billableCents: number;
  expenseCents: number;
  paidCents: number;
  balanceCents: number;
  creditCents: number;
  unpaidMinutes: number;
  unratedMinutes: number;
}

export interface ConsultingPayment {
  id: string;
  date: string;
  amountCents: number;
  note: string | null;
  // Set when this payment reimbursed one particular expense.
  expenseId: string | null;
}

export interface ConsultingEngagementDetail extends ConsultingEngagementHeadline {
  notes: string | null;
  defaultRateCents: number | null;
  summary: ConsultingSummary;
  payments: ConsultingPayment[];
}

export interface TemplatePhase {
  name: string;
  trades: string[];
}

export interface TemplatesResponse {
  types: { id: string; name: string; phases: TemplatePhase[] }[];
  standardPhases: TemplatePhase[];
  trades: string[];
}

export type LineKind = "LABOR" | "MATERIAL" | "OTHER";

export interface PlanLine {
  id: string;
  title: string;
  kind: LineKind;
  amountCents: number;
  notes: string | null;
  // A real contractor quote, not an estimate.
  quoted: boolean;
  // Set on a sub-line. A line with sub-lines shows their total.
  parentId: string | null;
  // 0 for a line, 1 for a sub-line, 2 for a sub-sub-line.
  depth: number;
  // Set on the line a change order owns; its price is agreed, not marked up.
  changeOrderId: string | null;
  fixedPriceCents: number | null;
  hasSubs: boolean;
  totalCents: number;
}

export interface PlanTrade {
  categoryId: string;
  name: string;
  notes: string | null;
  sqft: number | null;
  lines: PlanLine[];
  totalCents: number;
}

export interface OutlinePhase {
  name: string;
  trades: { name: string; lines: { title: string; kind: LineKind; subLines?: { title: string; kind: LineKind }[] }[] }[];
}

export interface PlanPhase {
  id: string;
  name: string;
  trades: PlanTrade[];
  linesCents: number;
  profitCents: number;
  contingencyCents: number;
  priceCents: number;
  // The part of the price that comes from change orders.
  changePriceCents: number;
}

export interface ChangeOrder {
  id: string;
  number: number;
  // Job number and change order number, e.g. 2026-001-CO1.
  code: string;
  date: string;
  description: string;
  priceCents: number;
  costCents: number;
  lineId: string;
  phaseId: string;
  timing: "SIGNING" | "BEFORE_PHASE" | "END";
  duePhaseId: string | null;
}

export interface PlanMilestone {
  id: string;
  percentBps: number | null;
  dueCents: number;
  label: string;
  timing: "SIGNING" | "BEFORE_PHASE" | "END";
  phaseId: string | null;
  amountCents: number | null;
  suggestedCents: number;
}

export interface ProjectPlan {
  profitBps: number;
  // Set when profit is a flat dollar figure rather than a percentage.
  profitFixedCents: number | null;
  contingencyBps: number;
  contingencyFixedCents: number | null;
  typeNames: string[];
  drawMode: "AMOUNT" | "PERCENT";
  phases: PlanPhase[];
  totals: {
    linesCents: number;
    profitCents: number;
    contingencyCents: number;
    priceCents: number;
    changeCostCents: number;
    changePriceCents: number;
  };
  changeOrders: ChangeOrder[];
  milestones: PlanMilestone[];
}

export interface JobBill {
  id: string;
  date: string;
  amountCents: number;
  vendor: string | null;
  item: string | null;
  note: string | null;
}

export interface JobTrade {
  categoryId: string;
  name: string;
  estimateCents: number;
  priceCents: number;
  paidCents: number;
  costCents: number;
  notes: string | null;
  sqft: number | null;
  laborCostCents: number;
  materialCostCents: number;
  laborEstimateCents: number;
  materialEstimateCents: number;
  lines: (PlanLine & {
    bills: JobBill[];
    spentCents: number;
    priceCents: number;
    paidCents: number;
    totalSpentCents: number;
    totalPriceCents: number;
    totalPaidCents: number;
  })[];
  otherBills: JobBill[];
}

export interface JobPhase {
  id: string;
  name: string;
  estimateCents: number;
  priceCents: number;
  paidCents: number;
  owedCents: number;
  costCents: number;
  cashCents: number;
  projectedCents: number;
  trades: JobTrade[];
}

export interface JobCost {
  id: string;
  date: string;
  amountCents: number;
  phaseId: string | null;
  categoryId: string | null;
  appliedTo: string;
  kind: string | null;
  lineId: string | null;
  vendor: string | null;
  item: string | null;
  note: string | null;
}

export interface JobPayment {
  id: string;
  date: string;
  amountCents: number;
  phaseId: string | null;
  categoryId: string | null;
  part: string | null;
  lineIds: string[];
  note: string | null;
  aimedAt: string | null;
  split: { name: string; cents: number }[];
}

export interface ReviewPoint {
  tone: "good" | "bad" | "note";
  text: string;
}

// The figures behind the report's charts.
export interface ChartSlice {
  label: string;
  kind: "phase" | "other" | "profit";
  // Which phase colour (0-5); null for "other" and profit.
  slot: number | null;
  estimateCents: number;
  actualCents: number;
}
export interface ChartRow {
  label: string;
  kind: "phase" | "profit";
  estimateCents: number;
  actualCents: number;
}
export interface JobCharts {
  split: ChartSlice[];
  compare: ChartRow[];
  history: {
    costs: { date: string; cents: number }[];
    received: { date: string; cents: number }[];
    start: string;
    end: string;
    priceCents: number;
  } | null;
  done: boolean;
}

export interface Job {
  charts: JobCharts;
  review: {
    done: boolean;
    plannedProfitCents: number;
    actualProfitCents: number;
    headline: ReviewPoint;
    points: ReviewPoint[];
  };
  totals: {
    estimateCostCents: number;
    profitCents: number;
    contingencyCents: number;
    priceCents: number;
    receivedCents: number;
    owedCents: number;
    creditCents: number;
    costCents: number;
    cashCents: number;
    projectedCents: number;
    unassignedCostCents: number;
  };
  schedule: { id: string; label: string; dueWhen: string; dueCents: number; receivedCents: number }[];
  changeOrders: ChangeOrder[];
  phases: JobPhase[];
  costs: JobCost[];
  payments: JobPayment[];
}
