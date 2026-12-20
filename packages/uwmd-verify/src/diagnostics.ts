// RFC 0136 capability conventions. Omit capability for the default entry.
// CHK-02 defaults to arithmetic (financing/distribution), use identity for
// structural disagreement. NUM-02 defaults to arithmetic, use validate for
// source fields. CHK-03 and UNIT-01 use validate. PATCH uses patch.
// DQ-04 and DQ-06 default to readiness (info), with optional {stage}.
// Legacy validation uses validate and {} unless the entry permits evidence.
// Unknown code/capability pairs return undefined. Never retry by prefix.

import type { ValidationSeverity } from './types.js';

type StringRule = { type: 'string'; minLength?: number; pattern?: string; enum?: readonly string[] };
type Rule = StringRule | { type: 'integer'; minimum: number } | { type: 'number' }
  | { type: 'array'; items: StringRule; minItems: number };

interface ParamsSchema {
  type: 'object';
  additionalProperties: false;
  properties: Record<string, Rule>;
  required: string[];
  dependentSchemas?: { unit: { properties: Record<string, StringRule> } };
}

interface Classification {
  code: string;
  capability: string;
  domain: string;
  severity: ValidationSeverity;
  reason: string;
  action: string;
}

export interface DiagnosticEntry extends Classification {
  params_schema: ParamsSchema;
  since: string;
  retired_in?: string;
}

export interface Diagnostic extends Classification {
  path: string;
  params: Record<string, unknown>;
  message?: string;
  period?: string;
  related_paths?: string[];
  expected?: string;
  actual?: string;
  span?: { start: number; end: number };
}

const string: StringRule = { type: 'string', minLength: 1 };
// The empty pointer addresses the root. A token may itself be empty.
const pointer: StringRule = { type: 'string', pattern: '^(?:/(?:[^~/]|~[01])*)*(?![\\s\\S])' };
const decimal: StringRule = { type: 'string', pattern: '^-?(?:0|[1-9][0-9]*)(?:[.][0-9]+)?(?:[eE][+-]?[0-9]+)?(?![\\s\\S])' };
const choice = (...values: string[]): StringRule => ({ type: 'string', enum: values });
const list = (items: StringRule, minItems = 1): Rule => ({ type: 'array', items, minItems });

function closed(required: Record<string, Rule> = {}, optional: Record<string, Rule> = {}): ParamsSchema {
  return { type: 'object', additionalProperties: false, properties: { ...required, ...optional }, required: Object.keys(required) };
}

const entries: DiagnosticEntry[] = [];
const byCode = new Map<string, Map<string, DiagnosticEntry>>();
function register(code: string, capability: string, domain: string, severity: ValidationSeverity,
  reason: string, action: string, params_schema = closed(), retired_in?: string): void {
  const variants = byCode.get(code) ?? new Map<string, DiagnosticEntry>();
  if (variants.has(capability)) throw new Error(`Duplicate diagnostic ${capability}/${code}`);
  const entry = { code, domain, capability, severity, reason, action, params_schema, since: '1.0', ...(retired_in && { retired_in }) };
  entries.push(entry);
  variants.set(capability, entry);
  byCode.set(code, variants);
}

// Legacy issues carry their address and prose outside params. Only allow
// scalar evidence at known sites. Never forward an arbitrary issue.value.
const numeric = closed({}, { value: { type: 'number' } });
const stage = closed({}, { stage: choice('scope', 'screening', 'term_sheet', 'full_underwrite', 'credit_approval', 'closing', 'monitoring') });
const flag = closed({}, { band: choice('warning', 'error'), value: { type: 'number' }, min: { type: 'number' }, max: { type: 'number' } });
const parse = closed({}, { line: { type: 'integer', minimum: 1 }, feature: string });
const receipt = closed({}, { calc_id: string });
const noParams = closed();

// Explicit identifiers only. A code without a separate reason name uses
// its own stable identifier in snake case, including its numeric suffix.
function legacy(capability: string, domain: string, severity: ValidationSeverity, action: string,
  schema: ParamsSchema, codes: readonly (string | [string, string])[]): void {
  for (const item of codes) {
    const [code, reason] = typeof item === 'string' ? [item, item.toLowerCase().replaceAll('-', '_')] : item;
    register(code, capability, domain, severity, reason, action, schema);
  }
}

legacy('bindings', 'structural', 'error', 'correct_record', noParams, [
  'BINDING_BINARY_BODY_REQUIRED', 'BINDING_BODY_UNSUPPORTED', 'BINDING_DEAL_ID_MISMATCH',
  'BINDING_DEAL_ID_REQUIRED', 'BINDING_DIGEST_REQUIRED', 'BINDING_EDIT_REJECTED',
  'BINDING_PRECONDITION_FAILED', 'BINDING_PRECONDITION_REQUIRED', 'BINDING_PROFILE_UNSUPPORTED',
  'BINDING_SELECTION_CONFLICT', 'BINDING_UTF8_INVALID', 'BINDING_VIEW_UNAVAILABLE',
]);
legacy('calc-evaluate', 'arithmetic', 'error', 'review_inputs', noParams, [
  'CALC-CF-ASSEMBLY', 'CALC-CF-SERIES', 'CALC-DIV-ZERO', 'CALC-FORBIDDEN-PROP', 'CALC-IRR-DIVERGE',
  'CALC-LIMIT-001', 'CALC-LU-PROJECTION', 'CALC-PARSE-001', 'CALC-PERIOD-001', 'CALC-PERIOD-002',
  'CALC-PERIOD-003', 'CALC-PRO-FORMA', 'CALC-RESOLVE-001', 'CALC-RESOLVE-002', 'CALC-SENS-001',
  'CALC-SENS-002', 'CALC-SENS-003', 'CALC-SENS-004', 'CALC-SENS-005', 'CALC-STOCH-001', 'CALC-STOCH-002',
  'CALC-STOCH-003', 'CALC-STOCH-004', 'CALC-STOCH-005', 'CALC-STOCH-006', 'CALC-TYPE-001',
  'CALC-UNKNOWN', 'CALC-XIRR-DIVERGE',
]);
legacy('refinement', 'arithmetic', 'error', 'review_inputs', noParams, [
  'REFINE-PERIOD-MISSING', 'REFINE-PERIOD-NONNUMERIC',
]);
legacy('compose', 'structural', 'error', 'correct_record', noParams, [
  'COMP-AMBIGUOUS-INHERIT', 'COMP-COUNT-MISMATCH', 'COMP-CYCLE', 'COMP-DEPTH',
  'COMP-DIRECTIVE-MALFORMED', 'COMP-DUP-KEY', 'COMP-PART-MALFORMED', 'COMP-ROLLUP-DISAGREES',
  'COMP-SECTION-MISMATCH', 'COMP-UNRESOLVED',
]);
legacy('deal-package', 'structural', 'error', 'correct_record', noParams, [
  'FILE_LIMIT', 'PATH_UNSAFE', 'PKG-001', 'PKG-002', 'PKG-003', 'PKG-004', 'PKG-005', 'PKG-006',
  'PKG-007', 'PKG-008', 'PKG-009', 'PKG-010', 'PKG-011', 'PKG-012', 'PKG-013', 'PKG-014', 'PKG-015',
  'PKG-016', 'PKG-017', 'PKGCTX-000', 'PKGCTX-001', 'PKGCTX-002', 'PKGCTX-003', 'PKGCTX-004',
  'PKGCTX-005', 'PKGCTX-006', 'PKGCTX-007', 'PKGCTX-008', 'PKGCTX-009', 'PKGCTX-010', 'PKGCTX-011',
  'PKGVER-001', 'PKGVER-002', 'PKGVER-003', 'PKGZIP-001', 'PKGZIP-002', 'PKGZIP-004', 'PKGZIP-005',
  'PKGZIP-006', 'SIZE_LIMIT', 'ZIP64_UNSUPPORTED', 'ZIP_DUPLICATE', 'ZIP_ENCRYPTED', 'ZIP_FILENAME_UTF8',
  'ZIP_INVALID', 'ZIP_MULTIDISK', 'ZIP_RATIO_LIMIT', 'ZIP_SIZE_LIMIT', 'ZIP_SYMLINK',
]);
legacy('document-facts', 'structural', 'error', 'correct_record', noParams, [
  'DF-001', 'DF-002', 'DF-003', 'DF-004', 'DF-005', 'DF-006', 'DF-007', 'DF-008', 'DF-009', 'DF-010',
  'DF-011', 'DF-012', 'DF-013', 'DF-014', 'DF-PROJECTION-REFUSED',
]);
legacy('document-facts', 'structural', 'info', 'correct_record', noParams, [
  'DF-PROJECTION-OMITTED',
]);
legacy('edit-replace', 'edit', 'error', 'review_edit', noParams, [
  ['POL-01', 'unauthorized_actor'],
  ['POL-02', 'replace_where_supersede_is_required'],
  ['POL-03', 'capability_token_rejected'],
  'PROTO-EDIT-001', 'PROTO-EDIT-002', 'PROTO-EDIT-003', 'PROTO-EDIT-004', 'PROTO-EDIT-005',
  'PROTO-EDIT-006', 'PROTO-EDIT-007', 'PROTO-EDIT-008', 'PROTO-EDIT-009',
]);
legacy('integrity', 'integrity', 'error', 'review_integrity', noParams, [
  ['INT-01', 'parent_hash_mismatch'],
  ['INT-02', 'stale_parent_hash_on_edit'],
  ['INT-05', 'signature_without_content_hash'],
  ['INT-06', 'unknown_signing_key'],
  ['INT-07', 'block_signature_does_not_verify'],
  ['INT-09', 'malformed_document_signature'],
  ['INT-10', 'document_signature_does_not_verify'],
  ['INT-11', 'document_snapshot_changed'],
  ['INT-12', 'unsigned_document_snapshot'],
  ['INT-13', 'document_signature_unchecked'],
  ['INT-14', 'unsupported_document_signature_version'],
  ['INT-15', 'unauthenticatable_source'],
]);
legacy('integrity', 'integrity', 'warning', 'review_integrity', noParams, [
  ['INT-03', 'partially_hashed_chain'],
  ['INT-04', 'content_hash_does_not_recompute'],
  ['INT-08', 'deprecated_signature_algorithm'],
]);
legacy('lease-abstract', 'structural', 'error', 'correct_record', noParams, [
  'LEASE-001', 'LEASE-002', 'LEASE-003', 'LEASE-004', 'LEASE-005', 'LEASE-006', 'LEASE-007', 'LEASE-008',
  'LEASE-009', 'LEASE-010', 'LEASE-011', 'LEASE-012',
]);
legacy('lite', 'structural', 'error', 'correct_record', noParams, [
  'LITE_ATTRIBUTE_DUPLICATE', 'LITE_ATTRIBUTE_KEY_RESERVED', 'LITE_ATTRIBUTE_SYNTAX',
  'LITE_CANONICALIZATION_BLOCKED', 'LITE_COMPILE_DOCUMENT_PROFILE_UNSUPPORTED',
  'LITE_COMPILE_FIELD_UNKNOWN', 'LITE_COMPILE_FRONTMATTER_REQUIRED', 'LITE_COMPILE_PERIOD_UNSUPPORTED',
  'LITE_COMPILE_SCENARIO_UNSUPPORTED', 'LITE_COMPILE_TARGET_CONFLICT', 'LITE_COMPILE_UNIT_MISMATCH',
  'LITE_FIELD_DUPLICATE', 'LITE_FIELD_SYNTAX', 'LITE_FRONTMATTER_DUPLICATE',
  'LITE_FRONTMATTER_KEY_RESERVED', 'LITE_FRONTMATTER_NESTING_UNSUPPORTED', 'LITE_FRONTMATTER_REQUIRED',
  'LITE_FRONTMATTER_SYNTAX', 'LITE_MAPPING_INVALID', 'LITE_UNCLOSED_FRONTMATTER', 'LITE_VALUE_INVALID',
  'LITE_VERSION_REQUIRED', 'LITE_VERSION_UNSUPPORTED',
]);
legacy('market-data', 'structural', 'error', 'correct_record', noParams, [
  'MD-001', 'MD-002', 'MD-003', 'MD-004', 'MD-005', 'MD-006', 'MD-007', 'MD-008', 'MD-009', 'MD-010',
  'MD-011', 'MD-012', 'MD-013', 'MD-014', 'MD-015', 'MD-016', 'MD-017', 'MD-018', 'MD-019', 'MD-020',
  'MD-021', 'MD-022',
]);
legacy('module-load', 'structural', 'error', 'correct_record', noParams, [
  ['MOD-ASSET-CLASS-CONFLICT-001', 'two_modules_declare_the_same_asset_class'],
  ['MOD-MISSING-001', 'asset_class_unresolvable'],
  ['MOD-SECTION-MISSING', 'required_module_section_missing'],
  'PROTO-MOD-001', 'PROTO-MOD-002', 'PROTO-MOD-003', 'PROTO-MOD-004', 'PROTO-MOD-005', 'PROTO-MOD-006',
  'PROTO-MOD-007', 'PROTO-MOD-008', 'PROTO-MOD-009', 'PROTO-MOD-010', 'PROTO-MOD-011', 'PROTO-MOD-012',
  'PROTO-MOD-013', 'PROTO-MOD-014', 'PROTO-MOD-015', 'PROTO-MOD-016', 'PROTO-MOD-017', 'PROTO-MOD-018',
  'PROTO-MOD-019', 'PROTO-MOD-020', 'PROTO-MOD-021', 'PROTO-MOD-022', 'PROTO-MOD-023', 'PROTO-MOD-024',
  'PROTO-MOD-025', 'PROTO-MOD-026', 'PROTO-MOD-027', 'PROTO-MOD-028', 'PROTO-MOD-029', 'PROTO-MOD-030',
  'PROTO-MOD-031', 'PROTO-MOD-032', 'PROTO-MOD-033', 'PROTO-MOD-034', 'PROTO-MOD-035', 'PROTO-MOD-036',
  'PROTO-MOD-037', 'PROTO-MOD-038', 'PROTO-MOD-039', 'PROTO-MOD-040', 'PROTO-MOD-041', 'PROTO-MOD-042',
  'PROTO-MOD-043', 'PROTO-MOD-044', 'PROTO-MOD-045', 'PROTO-MOD-046', 'PROTO-MOD-047', 'PROTO-MOD-048',
  'PROTO-MOD-049', 'PROTO-MOD-050', 'PROTO-MOD-051', 'PROTO-MOD-052', 'PROTO-MOD-053', 'PROTO-MOD-054',
  'PROTO-MOD-061', 'PROTO-MOD-062', 'PROTO-MOD-063', 'PROTO-MOD-064', 'PROTO-MOD-065', 'PROTO-MOD-066',
  'PROTO-MOD-067', 'PROTO-MOD-068', 'PROTO-MOD-069', 'PROTO-MOD-070', 'PROTO-MOD-071', 'PROTO-MOD-072',
  'PROTO-MOD-073', 'PROTO-MOD-074', 'PROTO-MOD-075', 'PROTO-MOD-076', 'PROTO-MOD-077', 'PROTO-MOD-078',
  'PROTO-MOD-079', 'PROTO-MOD-080', 'PROTO-MOD-081', 'PROTO-MOD-082', 'PROTO-MOD-083', 'PROTO-MOD-084',
]);
legacy('module-load', 'structural', 'info', 'correct_record', noParams, [
  ['MOD-DISPLAY-CONFLICT-001', 'two_asset_classes_share_a_display_name'],
]);
legacy('module-load', 'structural', 'warning', 'correct_record', noParams, [
  ['MOD-FALLBACK-001', 'asset_class_rendered_via_fallback'],
]);
legacy('parse', 'structural', 'error', 'correct_record', parse, [
  'INVALID_FRONTMATTER_SCOPE', 'RESERVED_SELECTION_KEY',
  ['SOURCE_BLOCK_MALFORMED', 'structured_block_is_not_an_i_json_object'],
  'UNCLOSED_SECTION_FENCE',
  ['UNSUPPORTED_FORMAT_VERSION', 'unsupported_format_version'],
  ['UNSUPPORTED_YAML_FEATURE', 'unsupported_yaml_feature_in_frontmatter'],
]);
legacy('portfolio-relationships', 'structural', 'error', 'correct_record', noParams, [
  'PORT-001', 'PORT-002', 'PORT-003', 'PORT-004', 'PORT-005', 'PORT-006', 'PORT-007', 'PORT-008',
  'PORT-009', 'PORT-010', 'PORT-011',
]);
legacy('pro-forma-verify', 'structural', 'error', 'correct_record', noParams, [
  'invalid_claim_member', 'invalid_convention', 'invalid_exclusion', 'invalid_ledger',
  'invalid_ledger_member', 'invalid_relationship', 'invalid_row', 'invalid_timeline',
  'out_of_universe_binding', 'unsupported_registry',
]);
legacy('pro-forma-verify', 'structural', 'info', 'correct_record', noParams, [
  'unrecognized_family',
]);
legacy('readiness', 'readiness', 'info', 'request_input', closed({}, { ...stage.properties, one_of: list(pointer) }), [
  ['DQ-04', 'missing_field'],
]);
legacy('readiness', 'readiness', 'info', 'request_input', stage, [
  ['DQ-06', 'missing_section'],
]);
legacy('representation', 'structural', 'error', 'correct_record', noParams, [
  'CODEC_DUPLICATE_ID', 'CODEC_DUPLICATE_MEDIA_TYPE', 'CODEC_NOT_FOUND', 'CSV_HASH_MISMATCH',
  'CSV_INVALID', 'CSV_SIZE_MISMATCH', 'ENVELOPE_INVALID_ANNOTATION', 'ENVELOPE_INVALID_BLOCK',
  'ENVELOPE_INVALID_DIGEST', 'ENVELOPE_INVALID_EXTENSION', 'ENVELOPE_INVALID_IDENTITY',
  'ENVELOPE_INVALID_PROSE', 'ENVELOPE_INVALID_SCHEMA', 'ENVELOPE_INVALID_SUPERSEDED',
  'ENVELOPE_INVALID_VARIANTS', 'ENVELOPE_MISSING_COLLECTION', 'ENVELOPE_MISSING_FORMAT_VERSION',
  'ENVELOPE_MISSING_FRONTMATTER', 'ENVELOPE_MISSING_META', 'ENVELOPE_MISSING_SECTIONS',
  'ENVELOPE_NOT_OBJECT', 'ENVELOPE_SOURCE_ACCOUNTING', 'ENVELOPE_UNSUPPORTED_OPTION',
  'ENVELOPE_UNSUPPORTED_VERSION', 'JSON_DIGEST_MISMATCH', 'JSON_DIGEST_MISSING', 'JSON_INVALID',
  'JSON_VALUE_INVALID', 'REPRESENTATION_NOT_ACCEPTABLE', 'REPRESENTATION_UNSUPPORTED_MEDIA_TYPE',
  'SOURCE_CONTENT_MISMATCH', 'SOURCE_REPRESENTATION_AMBIGUOUS', 'SOURCE_REPRESENTATION_UNKNOWN',
  'UWX_EXTENSION_ID_MISMATCH', 'UWX_MODEL_NOT_REPRESENTABLE', 'XML_INVALID',
]);
legacy('validate', 'structural', 'error', 'correct_record', noParams, [
  ['COVERAGE-001', 'invalid_coverage_declaration'],
  ['BED-01', 'invalid_bed_count'],
  ['BED-02', 'bed_capacity_exceeded'],
  ['BED-03', 'invalid_occupancy_date'],
  ['BED-04', 'missing_prelease_date'],
  ['BED-05', 'invalid_prelease_date'],
  ['BED-06', 'invalid_prelease_order'],
  ['CAPX-01', 'invalid_renovation'],
  ['CAPX-02', 'contingency_overrun'],
  ['CAPX-03', 'invalid_drawn_amount'],
  ['CAPX-04', 'contingency_balance_mismatch'],
  ['CAPX-06', 'invalid_expense_target'],
  ['CAPX-07', 'missing_savings_disclosure'],
  ['CAPX-08', 'invalid_payback'],
  ['CF-01', 'cash_flow_row_outside_the_grammar'],
  ['CF-02', 'cash_flow_series_empty_or_out_of_order'],
  ['CF-03', 'stated_xirr_with_no_sign_change'],
  ['CLS-04', 'invalid_class_field'],
  ['CS-01', 'malformed_capital_stack_tranche'],
  ['CS-02', 'tranche_rate_does_not_match_its_class'],
  ['CS-02b', 'split_coupon_is_malformed'],
  ['CS-03', 'malformed_capital_stack_sizing_claim'],
  ['CS-04', 'capital_stack_states_no_point_in_time'],
  ['CS-WATERFALL-UNSUPPORTED', 'distribution_waterfall_is_out_of_scope'],
  ['CUR-01', 'malformed_currency_identity'],
  ['DQ-02', 'provisional_value_consumed_at_incompatible_stage'],
  ['DS-01', 'invalid_debt_structure_point_in_time'],
  ['ESC-01', 'invalid_escrow'],
  ['ESC-02', 'missing_escrow_label'],
  ['ESC-04', 'replacement_funding_missing_or_contradictory'],
  ['HDG-01', 'invalid_hedge'],
  ['HDG-02', 'unsupported_hedge'],
  ['HDG-03', 'incompatible_rate_type'],
  ['HDG-06', 'invalid_expiry_assumption'],
  ['HDG-07', 'invalid_replacement_funding'],
  ['HDG-08', 'invalid_replacement_payment_reference'],
  ['HDG-09', 'stale_replacement_payment_commitment'],
  ['HDG-10', 'invalid_replacement_payment_sign_or_date'],
  ['INT-16', 'malformed_integrity_input_hash'],
  ['INVALID-ASSET-CLASS-001', 'malformed_asset_class_identifier'],
  ['INVALID-ASSET-CLASS-002', 'asset_class_identifier_shadows_a_builtin'],
  ['INVALID-DEAL-STAGE-001', 'invalid_declared_stage'],
  ['INVALID-RECOMMENDATION-001', 'invalid_declared_recommendation'],
  ['INVALID-STATUS-001', 'invalid_declared_status'],
  ['INVALID-TIER-001', 'invalid_declared_tier'],
  ['LOC-01', 'unsupported_display_locale'],
  ['LSE-01', 'invalid_escalation'],
  ['LSE-02', 'escalation_outside_term'],
  ['LSE-03', 'incompatible_escalation_type'],
  ['LSE-04', 'invalid_termination_option'],
  ['LSE-05', 'invalid_penalty_components'],
  ['LSE-06', 'invalid_cotenancy'],
  ['LSE-07', 'invalid_cotenancy_trigger'],
  ['LSE-08', 'invalid_cotenancy_remedy'],
  ['LSE-09', 'invalid_unamortized_balance'],
  ['LU-01', 'lease_up_period_outside_the_grammar'],
  ['LU-02', 'lease_up_periods_not_contiguous'],
  ['LU-03', 'empty_or_inverted_lease_up_schedule'],
  ['LU-05', 'malformed_lease_up_payload'],
  ['META-01', 'block_is_not_in_the_format_3_0_shape'],
  ['META-02', 'required_review_flag_is_not_boolean'],
  ['META-03', 'required_superseded_flag_is_not_boolean'],
  ['META-04', 'present_metadata_leaf_is_invalid'],
  ['META-05', 'optional_metadata_or_override_annotation_is_invalid'],
  ['META-06', 'conditional_identity_or_provenance_reference_is_missing_or_invalid'],
  ['MOD-CALC-ERROR', 'module_calculation_failed_to_evaluate'],
  ['MOD-RULE-ERROR', 'module_validation_rule_failed_to_evaluate'],
  ['MU-01', 'too_few_components'],
  ['MU-02', 'inadmissible_component_class'],
  ['MU-03', 'component_class_key_mismatch'],
  ['MU-04', 'component_missing_noi'],
  ['MU-05', 'component_allocation_does_not_sum_to_1_0'],
  ['MU-06', 'component_level_debt_not_allowed'],
  'PROTO-VALIDATION-CLOCK', 'VAL-INSTITUTION-CONFIG-UNREADABLE', 'VAL-INSTITUTION-CONFIG-MALFORMED',
  ['PS-02', 'duplicate_period_identity'],
  ['REC-01', 'invalid_pro_rata_share'],
  ['REC-02', 'invalid_recovery_method'],
  ['REC-03', 'invalid_recovery_pool'],
  ['REC-04', 'invalid_true_up_period'],
  ['REC-05', 'unsettled_true_up_period'],
  ['REC-06', 'uncapped_share_mismatch'],
  ['REC-07', 'cap_increases_share'],
  ['REC-08', 'true_up_mismatch'],
  ['REC-09', 'unresolved_cash_flow_reference'],
  ['REC-11', 'malformed_recovery_declaration'],
  ['ROLE-01', 'invalid_block_role'],
  ['RSV-01', 'invalid_reserve_account_shape_amount_currency_or_source_provenance'],
  ['RSV-02', 'duplicate_reserve_account_period_or_movement_identity'],
  ['RSV-03', 'invalid_reserve_statement_or_movement_calendar_dates'],
  ['RSV-04', 'unsupported_reserve_class_or_unclassified_movement'],
  ['RSV-05', 'unordered_reserve_periods_movements_or_invalid_continuity_claim'],
  ['RT-01', 'unregistered_return_tax_basis'],
  ['SIZE-01', 'size_count_area_or_rent_breaks_its_contract'],
  ['SIZE-02', 'malformed_area_measurement'],
  ['SRC-01', 'unrecognized_actor_source'],
  ['SRC-02', 'resolution_tag_in_the_actor_field'],
  ['SRC-03', 'unknown_resolution_method'],
  ['TAX-01', 'invalid_reassessment'],
  ['TAX-02', 'invalid_indicated_tax'],
  ['TAX-03', 'reassessment_mismatch'],
  ['TAX-05', 'invalid_abatement_schedule'],
  ['TAX-06', 'invalid_abatement'],
  ['TAX-07', 'invalid_stabilization'],
  ['TAX-08', 'invalid_terminal_tax'],
  ['WF-01', 'waterfall_ladder_outside_the_grammar'],
  ['WF-02', 'waterfall_cash_reference_does_not_resolve'],
  ['WF-03', 'waterfall_over_a_series_with_no_capital'],
  ['WF-10', 'invalid_clawback_basis'],
  ['WF-11', 'missing_preferred_tier'],
  ['WF-12', 'invalid_clawback_cap'],
  ['WF-13', 'invalid_tax_rate'],
  ['WF-16', 'malformed_waterfall_claim'],
]);
legacy('validate', 'structural', 'error', 'review_conflict', noParams, [
  ['CC-11', 'components_section_on_a_non_mixed_use_document'],
  ['CC-DC-01', 'invalid_pue'],
  ['CC-DC-03', 'commissioned_load_exceeds_plan'],
  ['CC-DC-08', 'inconsistent_size'],
  ['CC-HOSP-02', 'invalid_occupancy'],
  ['CC-MH-01', 'invalid_site_count'],
  ['CC-MH-02', 'invalid_occupied_sites'],
  ['CC-MH-03', 'invalid_home_count'],
  ['CC-MH-04', 'invalid_pad_rent'],
  ['CC-MH-05', 'missing_as_of_date'],
  ['CC-MH-06', 'unexpected_home_rent'],
  ['CC-MH-07', 'invalid_home_rent'],
  ['CC-MH-08', 'inconsistent_size'],
]);
legacy('validate', 'structural', 'error', 'review_conflict', numeric, [
  ['CC-03', 'senior_loan_does_not_reconcile'],
  ['CC-04', 'sources_uses_imbalance'],
  ['CC-10', 'purchase_price_differs_between_sources_uses_and_valuation'],
  ['CC-12', 'components_do_not_foot_to_property_noi'],
  ['CC-17', 'frontmatter_purchase_price_differs_from_valuation'],
]);
legacy('validate', 'structural', 'error', 'review_inputs', flag, [
  ['FV-04', 'dscr_below_threshold'],
  ['FV-09', 'ltv_above_threshold'],
  ['FV-15', 'loan_to_cost_above_threshold'],
]);
legacy('validate', 'structural', 'info', 'correct_record', noParams, [
  ['DQ-05', 'stale_gap'],
  'META_LOW_CONFIDENCE_NO_REVIEW_FLAG',
]);
legacy('validate', 'structural', 'info', 'review_conflict', noParams, [
  ['CC-16', 'section_unresolvable_for_cross_checking'],
]);
legacy('validate', 'structural', 'warning', 'correct_record', noParams, [
  ['DQ-01', 'provisional_block_without_gap_entry'],
  ['DQ-03', 'partial_block_without_field_level_enumeration'],
  ['DQ-07', 'unrecognized_business_plan'],
  ['DQ-08', 'btr_subtype_carriers_disagree'],
  ['DQ-09', 'btr_subtype_outside_multifamily'],
  ['LU-04', 'turnover_model_with_no_rent_roll'],
  'META_FIELD_MISSING_CONFIDENCE', 'META_FIELD_MISSING_SECTION', 'META_FIELD_MISSING_SOURCE',
  'META_FIELD_MISSING_TIMESTAMP', 'META_FIELD_MISSING_VERSION', 'META_MISSING',
  ['MOD-DEPENDENCY-UNDECLARED', 'module_dependency_not_declared'],
  ['PS-01', 'malformed_period_series'],
  ['PS-03', 'period_kind_mismatch'],
  ['WF-15', 'missing_clawback'],
]);
legacy('validate', 'structural', 'warning', 'review_conflict', noParams, [
  ['CC-13', 'primary_size_field_not_stated'],
  ['CC-14', 'property_section_missing'],
  ['CC-DC-02', 'high_design_pue'],
  ['CC-DC-04', 'contracted_load_exceeds_capacity'],
  ['CC-DC-05', 'insufficient_utility_feed'],
  ['CC-DC-06', 'high_measured_pue'],
  ['CC-DC-07', 'below_market_rent'],
  ['CC-HOSP-01', 'below_market_revpar'],
  ['CC-HOSP-03', 'high_franchise_fee'],
  ['CC-HOSP-04', 'revpar_unavailable'],
  ['CC-HOSP-05', 'rooms_revenue_mismatch'],
]);
legacy('validate', 'structural', 'warning', 'review_conflict', numeric, [
  ['CC-15', 'lease_up_endpoint_disagrees_with_stabilized_noi'],
  ['CC-01', 'rent_roll_gpr_does_not_match_the_operating_statement'],
  ['CC-02', 'stated_ltv_does_not_match_the_declared_basis'],
  ['CC-05', 'dscr_noi_does_not_match_the_noi_model'],
  ['CC-06', 'dcf_year_1_noi_does_not_match_the_noi_model'],
  ['CC-07', 'exit_cap_rate_differs_between_dcf_and_stress_tests'],
  ['CC-08', 'appraised_value_differs_between_due_diligence_and_valuation'],
  ['CC-09', 'annual_debt_service_differs_between_stress_tests_and_debt_structure'],
]);
legacy('validate', 'structural', 'warning', 'review_inputs', flag, [
  ['FV-01', 'cap_rate_below_threshold'],
  ['FV-02', 'cap_rate_above_threshold'],
  ['FV-03', 'debt_yield_below_threshold'],
  ['FV-05', 'equity_multiple_below_minimum'],
  ['FV-06', 'equity_multiple_above_maximum'],
  ['FV-07', 'irr_below_threshold'],
  ['FV-08', 'irr_above_threshold'],
  ['FV-10', 'opex_ratio_below_minimum'],
  ['FV-11', 'opex_ratio_above_maximum'],
  ['FV-12', 'annual_rent_growth_above_threshold'],
  ['FV-13', 'vacancy_below_minimum'],
  ['FV-14', 'vacancy_above_maximum'],
]);
legacy('verify-capital-stack', 'arithmetic', 'error', 'review_conflict', noParams, [
  'CS-SIZING-DISAGREES',
]);
legacy('verify-capital-stack', 'arithmetic', 'info', 'review_inputs', noParams, [
  'CS-SIZING-UNEVALUABLE',
]);
legacy('verify-cash-flows', 'arithmetic', 'error', 'review_conflict', noParams, [
  'CF-METRIC-DISAGREES', 'CF-PROCEDURE-REFUSES',
]);
legacy('verify-cash-flows', 'arithmetic', 'info', 'review_inputs', noParams, [
  'CF-UNEVALUABLE',
]);
legacy('verify-lease-up', 'arithmetic', 'error', 'review_conflict', noParams, [
  'LU-NCF-DISAGREES', 'LU-SUMMARY-DISAGREES',
]);
legacy('verify-lease-up', 'arithmetic', 'info', 'review_inputs', noParams, [
  'LU-UNEVALUABLE',
]);
legacy('verify-receipts', 'receipt', 'error', 'review_receipt', receipt, [
  ['RCP-01', 'invalid_receipt'],
  ['RCP-02', 'calculation_set_mismatch'],
  ['RCP-03', 'result_mismatch'],
  ['RCP-04', 'digest_mismatch'],
  ['RCP-12', 'external_input_mismatch'],
  ['RCP-13', 'rule_set_mismatch'],
  'RCP_COMPILE_FAILED', 'RCP_COMPUTATION_FAILED', 'RCP_MALFORMED', 'RCP_NO_CALCULATIONS',
  'RCP_PACK_UNRESOLVED', 'RCP_PACK_UNVERSIONED', 'RCP_PARSE_ERRORS',
]);
legacy('verify-receipts', 'receipt', 'info', 'review_receipt', receipt, [
  ['RCP-05', 'missing_pack'],
  ['RCP-06', 'pack_version_mismatch'],
  ['RCP-07', 'engine_version_mismatch'],
  ['RCP-08', 'missing_backend'],
  ['RCP-09', 'canonicalization_failed'],
  ['RCP-10', 'canonicalization_version_mismatch'],
  ['RCP-11', 'missing_external_input'],
]);
legacy('verify-reserve-accounts', 'arithmetic', 'error', 'correct_record', noParams, [
  ['RSV-06', 'reserve_ending_balance_disagrees_at_the_currency_quantum'],
  ['RSV-07', 'claimed_consecutive_reserve_opening_balance_disagrees'],
  ['RSV-08', 'reserve_arithmetic_cannot_be_represented_finitely'],
]);
legacy('verify-reserve-draws', 'arithmetic', 'error', 'correct_record', noParams, [
  ['RDB-01', 'invalid_reserve_draw_binding_plan_shape_or_declaration'],
  ['RDB-02', 'reserve_draw_binding_source_digest_is_stale'],
  ['RDB-03', 'exact_reserve_draw_or_gross_expenditure_reference_is_unresolved'],
  ['RDB-04', 'selected_reserve_or_expenditure_source_is_invalid_or_unverified'],
  ['RDB-05', 'duplicate_reserve_draw_expenditure_identity_or_allocation_edge'],
  ['RDB-06', 'draw_class_gross_sign_category_or_currency_disagrees'],
  ['RDB-07', 'selected_reserve_draw_is_not_fully_allocated'],
  ['RDB-08', 'stated_expenditure_funding_disagrees_or_exceeds_gross_expenditure'],
  ['RDB-09', 'reserve_draw_allocation_arithmetic_is_nonfinite'],
]);
legacy('verify-waterfall', 'arithmetic', 'error', 'review_conflict', noParams, [
  'WF-OUTCOME-DISAGREES', 'WF-PROCEDURE-REFUSES', 'WF-SCHEDULE-DISAGREES',
]);
legacy('verify-waterfall', 'arithmetic', 'info', 'review_inputs', noParams, [
  'WF-UNEVALUABLE',
]);

// Protocol §III.6a assigns some rules to multiple capabilities.
for (const entry of entries.slice()) {
  const { code, domain, severity, reason, action, params_schema } = entry;
  const owners: string[] = [];
  if (code.startsWith('POL-') || code.startsWith('PROTO-EDIT-')) owners.push('edit-supersede');
  if (code === 'INT-16') owners.push('integrity');
  if (code === 'MOD-CALC-ERROR' || code === 'MOD-RULE-ERROR' || code === 'MOD-DEPENDENCY-UNDECLARED') owners.push('module-load');
  if (code.startsWith('RSV-') || code === 'UNSUPPORTED_FORMAT_VERSION' || entry.capability === 'readiness') owners.push('validate');
  for (const owner of owners) {
    if (owner !== entry.capability) register(code, owner, domain, severity, reason, action, params_schema);
  }
}

// Already withdrawn when registry 1.0 was first published (Protocol §III.6a).
for (const code of [
  'HDG-04', 'HDG-05', 'ESC-03', 'CAPX-05', 'REC-10', 'TAX-04', 'CLS-01', 'CLS-02', 'CLS-03', 'CLS-05',
  'PROTO-MOD-055', 'PROTO-MOD-056', 'PROTO-MOD-057', 'PROTO-MOD-058', 'PROTO-MOD-059', 'PROTO-MOD-060',
  'META-V2-IN-V1', 'META-V1-IN-V2',
]) {
  register(code, code.startsWith('PROTO-') ? 'module-load' : 'validate', 'structural', 'error',
    code.toLowerCase().replaceAll('-', '_'), 'review_record', noParams, '1.0');
}

// RFC 0136. The same schemas drive publication and runtime admission.
register('REQ-01', 'arithmetic', 'arithmetic', 'info', 'missing_convention', 'request_input', closed({ allowed: list(string) }));
register('REQ-02', 'arithmetic', 'arithmetic', 'info', 'missing_input', 'request_input', closed({ expected_type: string }, { unit: string }));
register('REQ-03', 'arithmetic', 'arithmetic', 'info', 'null_input', 'request_input', closed({ expected_type: string }));
register('REQ-04', 'arithmetic', 'arithmetic', 'info', 'ambiguous_binding', 'resolve_binding', closed({ candidate_paths: list(pointer) }));
register('REQ-05', 'arithmetic', 'arithmetic', 'info', 'unsupported_rule', 'install_rule', closed({ rule: string }));
register('REQ-06', 'arithmetic', 'arithmetic', 'info', 'missing_precision', 'recover_source', closed({ precision_source: string }));
register('CHK-01', 'arithmetic', 'arithmetic', 'error', 'mismatch', 'review_conflict', {
  ...closed({ expected: string, actual: string }, { unit: string }),
  dependentSchemas: { unit: { properties: { expected: decimal, actual: decimal } } },
});
register('CHK-02', 'arithmetic', 'arithmetic', 'error', 'scope_conflict', 'review_conflict', closed({ conflicting_path: pointer }));
register('CHK-02', 'identity', 'structural', 'error', 'scope_conflict', 'review_conflict', closed({ conflicting_path: pointer }));
register('CHK-03', 'validate', 'structural', 'error', 'retired_metric', 'review_conflict', closed({ metric: string }));
register('UNIT-01', 'validate', 'structural', 'error', 'wrong_unit', 'correct_unit', closed({ expected_unit: string, actual_unit: string }));
register('NUM-01', 'arithmetic', 'arithmetic', 'info', 'zero_denominator', 'review_inputs', closed({ denominator_path: pointer }));
const constraints = closed({ constraint: choice('decimal_grammar', 'calendar_date', 'interval_order',
  'end_of_month_anchor', 'round_scale', 'nonnegative', 'positive_denominator') });
register('NUM-02', 'arithmetic', 'arithmetic', 'error', 'invalid_domain', 'review_inputs', constraints);
register('NUM-02', 'validate', 'structural', 'error', 'invalid_domain', 'review_inputs', constraints);
register('NUM-03', 'arithmetic', 'arithmetic', 'error', 'resource_limit', 'review_inputs', closed({
  resource: choice('token_bytes', 'exponent_magnitude', 'coefficient_digits', 'scale', 'intermediate_digits', 'output_digits'),
  limit: { type: 'integer', minimum: 1 },
}));
register('PATCH-01', 'patch', 'editor', 'error', 'stale_base', 'reload', closed({ base: string, current: string }));
register('PATCH-02', 'patch', 'editor', 'error', 'ambiguous_target', 'resolve_binding', closed({ candidate_paths: list(pointer, 0) }));
register('PATCH-03', 'patch', 'editor', 'error', 'unsafe_edit', 'review_edit', closed({
  constraint: choice('policy', 'precondition', 'mapping', 'overlap', 'validation', 'unsupported_target'),
}));

function freezeTree(value: object): void {
  if (Object.isFrozen(value)) return;
  for (const child of Object.values(value)) if (child && typeof child === 'object') freezeTree(child);
  Object.freeze(value);
}
freezeTree(entries);
export const diagnosticEntries: readonly DiagnosticEntry[] = entries;

/** Exact lookup, including tombstones. An unknown pair has no automated disposition. */
export function lookupDiagnostic(code: string, capability?: string): DiagnosticEntry | undefined {
  const variants = byCode.get(code);
  return capability === undefined ? variants?.values().next().value : variants?.get(capability);
}

function matches(rule: Rule, value: unknown): boolean {
  switch (rule.type) {
    case 'string': return typeof value === 'string' && value.length >= (rule.minLength ?? 0)
      && (!rule.enum || rule.enum.includes(value)) && (!rule.pattern || new RegExp(rule.pattern).test(value));
    case 'integer': return typeof value === 'number' && Number.isInteger(value) && value >= rule.minimum;
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'array': return Array.isArray(value) && value.length >= rule.minItems
      && Object.keys(value).length === value.length && value.every(item => matches(rule.items, item));
  }
}

function admits(schema: ParamsSchema, params: Record<string, unknown>): boolean {
  const keys = Object.keys(params);
  if (!schema.required.every(key => keys.includes(key))) return false;
  const extra = keys.includes('unit') ? schema.dependentSchemas?.unit.properties : undefined;
  return keys.every(key => Object.hasOwn(schema.properties, key)
    && matches(extra?.[key] ?? schema.properties[key], params[key]));
}

/** Construct a known diagnostic. Consumers keep unknown wire records opaque. */
export function diagnostic(code: string, path: string, params: Record<string, unknown> = {},
  capability?: string, message?: string): Diagnostic {
  const entry = lookupDiagnostic(code, capability);
  if (!entry || entry.retired_in) throw new RangeError(`Unknown or retired diagnostic ${code}`);
  if (!matches(pointer, path)) throw new TypeError(`Invalid diagnostic pointer for ${code}`);
  if (!params || typeof params !== 'object' || ![null, Object.prototype].includes(Object.getPrototypeOf(params))) {
    throw new TypeError(`Expected a diagnostic parameter object for ${code}`);
  }
  // Only arrays of strings can be nested. Validate the copy that will travel
  // on the wire so subsequent edits to caller-owned arrays cannot leak in.
  const evidence = Object.fromEntries(Object.entries(params).map(([key, value]) =>
    [key, Array.isArray(value) ? [...value] : value]));
  if (!admits(entry.params_schema, evidence)) throw new TypeError(`Invalid diagnostic parameters for ${code}`);
  const { domain, severity, reason, action } = entry;
  return { code, path, params: evidence, domain, capability: entry.capability, severity, reason, action,
    ...(message === undefined ? {} : { message }) };
}
