"""Private, allowlisted builtin validation; not a general expression service.

Only the repository's normative builtin dictionary and the fixed Format 4.29-35
assertions below can reach this executor. Document/custom/module formulas are
never executed. This implements no calc command/capability, defaults or models.
"""

from uwmd_binding_sources import finite
from uwmd_builtin_field_homes import removed_hospitality_fields
from uwmd_calc import evaluate_calc, evaluate_expression
from uwmd_calc_errors import CalcError, CalcUnavailable
from uwmd_spec_data import metric_dictionary, schema as spec_schema
from uwmd_validation_selection import current_blocks, select_section, field

_SCHEMAS = {
    "data_center": {"dc_capacity":"section-dc-capacity.schema.json", "dc_power":"section-dc-power.schema.json",
                    "dc_revenue":"section-dc-revenue.schema.json"},
    "hospitality": {"rent_roll":"rent-roll-hospitality.schema.json", "hotel_metrics":"section-hotel-metrics.schema.json",
                    "hotel_brand":"section-hotel-brand.schema.json", "hotel_food_beverage":"section-hotel-food-beverage.schema.json"},
    "manufactured_housing": {"mhc_sites":"section-mhc-sites.schema.json"},
}
# RFC 0080 folds these class-specific calculation inventories into core.
# Generic income/debt dictionary reproduction is a separate verifier surface,
# not an invitation to report unrelated metric errors during class validation.
_CALCULATIONS = {
    "data_center": frozenset(("utilization", "commissioned_share", "facility_load_kw",
        "annual_facility_kwh", "annual_power_cost", "power_cost_per_kw_month",
        "annual_rent_revenue", "blended_revenue_per_kw_month", "mark_to_market",
        "price_per_commissioned_kw", "noi_per_commissioned_kw")),
    "hospitality": frozenset(("revpar", "total_room_revenue", "room_revenue_per_key",
        "revpar_index", "fb_gross_margin")),
    "manufactured_housing": frozenset(("physical_occupancy", "annual_pad_rent_potential",
        "poh_share", "annual_poh_home_rent_potential", "price_per_site", "noi_per_site")),
}
_RULES = {
    "data_center": (
        ("CC-DC-01","error","dc_capacity.design_pue >= 1"),
        ("CC-DC-02","warning","dc_capacity.design_pue <= 1.6"),
        ("CC-DC-03","error","dc_capacity.critical_it_load_kw <= dc_capacity.planned_it_load_kw"),
        ("CC-DC-04","warning","dc_capacity.contracted_it_load_kw <= dc_capacity.critical_it_load_kw"),
        ("CC-DC-05","warning","facility_load_kw <= dc_capacity.utility_feed_kw"),
        ("CC-DC-06","warning","dc_capacity.measured_pue == null || dc_capacity.measured_pue <= dc_capacity.design_pue * 1.15"),
        ("CC-DC-07","warning","dc_revenue.market_rent_per_kw_month == null || mark_to_market <= round(1 / 0.85 - 1, 4)"),
    ),
    "hospitality": (
        ("CC-HOSP-01","warning","hotel_metrics.market_revpar == null || revpar >= hotel_metrics.market_revpar * 0.85"),
        ("CC-HOSP-02","error","rent_roll.occupancy == null || (rent_roll.occupancy >= 0 && rent_roll.occupancy <= 1)"),
        ("CC-HOSP-03","warning","hotel_brand.franchise_fee_pct_of_rooms + hotel_brand.marketing_fund_pct + hotel_brand.loyalty_program_pct <= 0.13"),
        ("CC-HOSP-05","warning","rent_roll.adr == null || rent_roll.occupancy == null || rent_roll.available_room_nights == null || noi_model.income.rooms_revenue == null || noi_model.income.rooms_revenue == 0 || abs(rent_roll.adr * rent_roll.occupancy * rent_roll.available_room_nights - noi_model.income.rooms_revenue) <= 0.01 * abs(noi_model.income.rooms_revenue)"),
    ),
    "manufactured_housing": (
        ("CC-MH-01","error","mhc_sites == null || (mhc_sites.total_sites != null && mhc_sites.total_sites >= 1 && round(mhc_sites.total_sites, 0) == mhc_sites.total_sites)"),
        ("CC-MH-02","error","mhc_sites == null || (mhc_sites.occupied_sites != null && mhc_sites.occupied_sites >= 0 && round(mhc_sites.occupied_sites, 0) == mhc_sites.occupied_sites && mhc_sites.occupied_sites <= mhc_sites.total_sites)"),
        ("CC-MH-03","error","mhc_sites == null || (mhc_sites.park_owned_homes != null && mhc_sites.park_owned_homes >= 0 && round(mhc_sites.park_owned_homes, 0) == mhc_sites.park_owned_homes && mhc_sites.park_owned_homes <= mhc_sites.total_sites)"),
        ("CC-MH-04","error","mhc_sites == null || (mhc_sites.weighted_pad_rent_monthly != null && mhc_sites.weighted_pad_rent_monthly >= 0)"),
        ("CC-MH-05","error","mhc_sites == null || mhc_sites.as_of_date != null"),
        ("CC-MH-06","error","mhc_sites == null || mhc_sites.park_owned_homes != 0 || mhc_sites.poh_home_rent_monthly == null"),
        ("CC-MH-07","error","mhc_sites == null || mhc_sites.park_owned_homes == null || mhc_sites.park_owned_homes <= 0 || (mhc_sites.poh_home_rent_monthly != null && mhc_sites.poh_home_rent_monthly >= 0)"),
    ),
}


def _field_valid(value, schema):
    if "not" in schema and schema["not"] == {"type":"null"}:
        return value is not None
    types = schema.get("type")
    if isinstance(types, str):types = [types]
    if types:
        matches = ((value is None and "null" in types)
            or isinstance(value, str) and "string" in types
            or finite(value) and "number" in types
            or finite(value) and int(value) == value and "integer" in types)
        if not matches:return False
    if value is None:return True
    if "enum" in schema and value not in schema["enum"]:return False
    if finite(value):
        if "minimum" in schema and value < schema["minimum"]:return False
        if "maximum" in schema and value > schema["maximum"]:return False
    return True


def builtin_rules(ledger):
    document, asset = ledger.document, ledger.document.frontmatter.value.get("asset_class")
    if not isinstance(asset, str) or asset not in _SCHEMAS:return
    for section, filename in _SCHEMAS[asset].items():
        blocks = current_blocks(document, section)
        schema = spec_schema(filename)
        for block in blocks:
            body = block.parsed.value
            for key, definition in schema.get("properties",{}).items():
                if key in body and not _field_valid(body[key], definition) or key not in body and key in schema.get("required",()):
                    ledger.issue("CLS-04", "error", section, key, "Stated official field violates its fixed contract")
            # MHC conditional ownership/rent agreement is reported by the
            # explicit CC-MH-06/07 assertions. Individual stated field types
            # and unconditional required fields retain CLS-04 above.
    if asset == "hospitality":
        # RFC0081G3's five explicit field homes, on the existing property-level
        # selection. Do not widen CLS-04 to every unknown schema member or peer.
        for section in ("rent_roll", "hotel_metrics"):
            selected = select_section(document, section)
            if selected.block is not None:
                for key in removed_hospitality_fields(section, selected.block.parsed.value):
                    ledger.issue("CLS-04", "error", section, key,
                                 "Hospitality field is stated outside its canonical home")
    dictionary = metric_dictionary()
    prior = {}
    prior_decimals = {}
    revpar_currency_refused = False
    for definition in dictionary["calculations"]:
        if asset not in definition["asset_classes"] or definition["id"] not in _CALCULATIONS[asset]:continue
        try:
            result = evaluate_calc(definition, document, prior_results=prior, prior_decimals=prior_decimals)
        except CalcUnavailable:
            # Composition owns unresolved inputs. Do not evaluate an absent
            # payload as zero or turn its absence into a class-rule failure.
            prior[definition["id"]] = None
            continue
        prior[definition["id"]] = result["value"]
        if "decimal" in result:
            prior_decimals[definition["id"]] = result["decimal"]
        if not result["ok"]:
            if definition.get('unit') == '$' and result['error']['code'] in ('REQ-02', 'REQ-05'):
                if definition['id'] == 'revpar':
                    revpar_currency_refused = True
                continue
            ledger.issue("MOD-CALC-ERROR", "error", "", "", "Builtin calculation cannot evaluate from the stated operands",
                         value={"code": result["error"]["code"]})
    rules = list(_RULES[asset])
    if asset in ("data_center", "manufactured_housing"):
        section, key, code = (("dc_capacity", "critical_it_load_kw", "CC-DC-08")
                              if asset == "data_center" else ("mhc_sites", "total_sites", "CC-MH-08"))
        prop, other = select_section(document, "property"), select_section(document, section)
        if (prop.block and other.block and finite(field(prop.block.parsed.value, key))
                and finite(field(other.block.parsed.value, key))):
            rules.append((code, "error", f"property.{key} == {section}.{key}"))
    for code, severity, formula in rules:
        try:
            value = evaluate_expression(formula, document, exact=True, prior_results=prior,
                                        prior_decimals=prior_decimals)
            if value is False:
                ledger.issue(code, severity, "", "", "Stated class facts violate the registered assertion")
            elif value is not None and not isinstance(value, bool):
                raise CalcError("CALC-TYPE-001","Registered assertion must return boolean or null")
        except CalcUnavailable:
            continue
        except CalcError as error:
            ledger.issue("MOD-RULE-ERROR", "error", "", "", "Builtin rule cannot evaluate from the stated operands",
                         value={"code":error.code})
    if asset == "hospitality":
        metrics = select_section(document, "hotel_metrics")
        market = field(metrics.block.parsed.value,"market_revpar") if metrics.block is not None else None
        if market is not None and prior.get("revpar") is None and not revpar_currency_refused:
            ledger.issue("CC-HOSP-04","warning","rent_roll","available_room_nights",
                         "Market RevPAR cannot be compared without usable actual rooms revenue/available room nights")
