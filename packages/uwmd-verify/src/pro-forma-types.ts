// RFC 0092: closed bounded profile contract. Financial support remains gated
// independently of these vocabulary and wire declarations.
import type { ProtocolError } from './protocol.js';
import type { ValidationMessage } from './types.js';

export const PRO_FORMA_REGISTRY = 'uwmd.pro-forma.l1.1' as const;
export const PRO_FORMA_IDENTITIES = Object.freeze([
  'total_net', 'moic', 'xnpv', 'xirr', 'coverage', 'blended_coverage',
  'debt_yield_through', 'ltc_through', 'ltv_through', 'weighted_cost',
  'net_cash_flow', 'final_occupied_sf', 'final_occupancy_rate', 'ltv',
  'declared_ledger_membership',
] as const);
export const PRO_FORMA_FAMILIES = Object.freeze([
  'growth', 'revenue', 'expenses', 'noi', 'ncf', 'debt_service',
  'interest_principal', 'balance_balloon', 'dscr', 'debt_yield', 'ltv',
  'exit', 'equity_sale_proceeds', 'cash_flows', 'irr', 'equity_multiple',
  'cash_on_cash', 'npv', 'unclassified',
] as const);
export type ProFormaIdentity = typeof PRO_FORMA_IDENTITIES[number];
export type ProFormaFamily = typeof PRO_FORMA_FAMILIES[number];
export type ProFormaState = 'verified' | 'failed' | 'unverifiable';

export interface ProFormaAddress {
  section: string;
  variant: string | null;
  /** RFC 6901, resolved before canonicalization. Empty selects the block payload. */
  pointer: string;
}
export interface ProFormaRow {
  address: ProFormaAddress;
  family?: string;
  kind?: 'computed' | 'input' | 'assumption';
}
/** RFC0128: the loan input is the sole authored loan selector. */
export interface ProFormaSelectors {
  over?: string;
  through?: number;
  period?: string;
}
export interface ProFormaRelationship {
  id?: string;
  identity: string;
  procedure_version: '1';
  target: ProFormaAddress;
  inputs: Array<{ role: string; address: ProFormaAddress }>;
  unit: string;
  currency?: string;
  conventions?: Record<string, unknown>;
  selectors?: ProFormaSelectors;
  applicability?: { applicable: boolean; reason?: string };
}
export interface ProFormaLedger {
  universe: Array<{ event: ProFormaAddress; role: string; required: boolean }>;
  bindings: Array<{ event: ProFormaAddress; role: string; target?: ProFormaAddress }>;
  exclusions: Array<{ event: ProFormaAddress; role: string; reason: string }>;
}
export interface ProFormaClaim {
  profile: 'pro-forma';
  level: 'L1';
  convention_registry: string;
  rows: ProFormaRow[];
  relationships: ProFormaRelationship[];
  conventions?: Record<string, unknown>;
  timeline?: Record<string, unknown>;
  ledger?: ProFormaLedger;
}
/** Structural report identity, not a digest or cross-revision identifier. */
export interface ProFormaTarget {
  block_address_kind: 'source' | 'model';
  block_address: number | Array<string | number>;
  section_id: string;
  variant: string | null;
  target_pointer: string;
  period_key: string | null;
  loan_ref: string | null;
}
export interface ProFormaFinding {
  code: string;
  severity: 'error' | 'indeterminate';
  reason: string;
  origins: string[];
  error?: ProtocolError;
}
export interface ProFormaRelationshipResult {
  assertion_key: string;
  identity: string;
  origins: string[];
  declaration: unknown;
  state: ProFormaState;
  reason?: string;
  computed: number | null;
  local_state: ProFormaState;
  findings: unknown[];
  dependencies: string[];
}
export interface ProFormaAssertion {
  key: string;
  target: ProFormaTarget | null;
  address: ProFormaAddress;
  origins: string[];
  row_family: ProFormaFamily;
  stated: number | null;
  state: ProFormaState;
  reasons: string[];
  relationships: number[];
}
export interface ProFormaInput {
  address: ProFormaAddress;
  target: ProFormaTarget | null;
  origins: string[];
  row_family: ProFormaFamily;
  reason: 'input' | 'assumption';
}
export interface ProFormaCounts {
  total: number;
  verified: number;
  failed: number;
  unverifiable: number;
}
export interface ProFormaReport {
  status: 'completed';
  profile: 'pro-forma';
  level: 'L1';
  selection: { operation: 'source' | 'model'; claim: ProFormaTarget };
  assertions: ProFormaAssertion[];
  relationships: ProFormaRelationshipResult[];
  inputs: ProFormaInput[];
  input_count: number;
  coverage: {
    total: number;
    by_verdict: Record<ProFormaState, number>;
    by_row_family: Partial<Record<ProFormaFamily, ProFormaCounts>>;
  };
  gaps: Array<{ event: ProFormaAddress; role: string; required: boolean; reason: string; origins: string[] }>;
  exclusions: Array<{ origin: string; reason: string }>;
  profile_claim_findings: ProFormaFinding[];
  validation: ValidationMessage[];
  exit_code: 0 | 1;
}
export interface ProFormaRefusal {
  status: 'refused';
  error: ProtocolError;
}

export const CONVENTION_VALUES = {
  period_basis: ['monthly', 'annual'], first_period: ['full', 'stub'], cash_flow_timing: ['end', 'dated', 'mid', 'beginning'],
  growth_application: ['anniversary-step', 'calendar-step', 'monthly-compound'], growth_start: ['period-1', 'year-2'],
  vacancy_base: ['gross-potential-rent', 'gross-potential-revenue'], credit_loss_base: ['gross-potential-rent', 'gross-potential-revenue'],
  occupancy_method: ['percent-of-base', 'stated-occupancy-path'], line_class: ['fixed', 'per-unit', 'per-occupied-unit', 'per-sf', 'percent-of-egi'],
  management_fee_base: ['egi', 'egi-excluding-reimbursements'], reserves_placement: ['below-noi', 'above-noi'],
  payment_frequency: ['monthly', 'annual'], interest_accrual: ['30/360us', 'actual/360', 'actual/365f'],
  amortization_after_io: ['full-term', 'remaining-term'], dscr_basis: ['noi', 'ncf'], dscr_debt_service: ['actual', 'amortizing-constant'],
  ltv_basis: ['purchase-price', 'underwritten-value', 'total-project-cost'], exit_noi_basis: ['forward-12', 'trailing-12'],
  exit_noi_measure: ['noi', 'ncf'], disposition_cost_base: ['gross-sale-price'], irr_frequency: ['annual-periodic', 'monthly-compounded', 'xirr'],
  cash_on_cash_numerator: ['before-capex', 'after-capex'],
  debt_yield_income: ['noi', 'ncf'], debt_yield_balance: ['loan-at-close', 'balance-at-period'],
} as const;
for (const choices of Object.values(CONVENTION_VALUES)) Object.freeze(choices);
Object.freeze(CONVENTION_VALUES);

export type FrontmatterConventions = {
  [K in keyof typeof CONVENTION_VALUES]?: typeof CONVENTION_VALUES[K][number];
};
export const COVERAGE_SELECTORS = Object.freeze({
  dscr_noi: 'dscr_debt_service', dscr_ncf: 'dscr_debt_service',
  debt_yield_noi: 'balance', debt_yield_ncf: 'balance',
} as const);

export function conventionChoice(key: string, value: unknown): boolean {
  return Object.hasOwn(CONVENTION_VALUES, key) &&
    (CONVENTION_VALUES[key as keyof typeof CONVENTION_VALUES] as readonly unknown[]).includes(value);
}

function mapping(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function invalidRecordChoices(value: unknown): string[] {
  if (!mapping(value)) return [''];
  const errors = Object.keys(value).filter(key => !conventionChoice(key, value[key]));
  const pair = ['debt_yield_income', 'debt_yield_balance'];
  if (pair.some(key => Object.hasOwn(value, key))) errors.push(...pair.filter(key => !Object.hasOwn(value, key)));
  return errors;
}

export function validConventions(value: unknown): boolean {
  return mapping(value) && Object.entries(value).every(([key, choice]) => key === 'debt_yield_basis'
    ? mapping(choice) && Object.keys(choice).length === 2 && Object.hasOwn(choice, 'income') && Object.hasOwn(choice, 'balance')
      && conventionChoice('debt_yield_income', choice.income) && conventionChoice('debt_yield_balance', choice.balance)
    : key !== 'debt_yield_income' && key !== 'debt_yield_balance' && conventionChoice(key, choice));
}

/** Validate each supplied layer before replacing whole choices. */
export function effectiveConventions(frontmatter: unknown = {}, profile: unknown = {}, relationship: unknown = {}): Record<string, unknown> | null {
  if (invalidRecordChoices(frontmatter).length || !validConventions(profile) || !validConventions(relationship)) return null;
  const { debt_yield_income: income, debt_yield_balance: balance, ...choices } = frontmatter as FrontmatterConventions;
  return { ...choices, ...(income === undefined ? {} : { debt_yield_basis: { income, balance } }),
    ...profile as object, ...relationship as object };
}
