"""RFC 0138 convention resolution for the Reader and profile inventory."""
from uwmd_spec_data import schema


def _registry():
    return schema("pro-forma-claim.schema.json")["properties"]["conventions"]["properties"]


def convention_choice(key, value):
    registry = _registry()
    if key in ("debt_yield_income", "debt_yield_balance"):
        registry = registry["debt_yield_basis"]["properties"]
        key = key.removeprefix("debt_yield_")
    return isinstance(value, str) and value in registry.get(key, {}).get("enum", ())


def invalid_record_choices(choices):
    if not isinstance(choices, dict):
        return [""]
    errors = [key for key, value in choices.items() if not convention_choice(key, value)]
    pair = ("debt_yield_income", "debt_yield_balance")
    if any(key in choices for key in pair):
        errors.extend(key for key in pair if key not in choices)
    return errors


def valid_conventions(choices):
    if not isinstance(choices, dict):
        return False
    for key, value in choices.items():
        if key == "debt_yield_basis":
            if not isinstance(value, dict) or set(value) != {"income", "balance"} or not all(
                    convention_choice("debt_yield_" + k, v) for k, v in value.items()):
                return False
        elif key not in _registry() or not convention_choice(key, value):
            return False
    return True


def effective_conventions(record, profile, relationship):
    """Reject bad layers before whole-key replacement. Pass {} for an absent layer."""
    if invalid_record_choices(record) or not valid_conventions(profile) or not valid_conventions(relationship):
        return None
    result = record.copy()
    if "debt_yield_income" in result:
        result["debt_yield_basis"] = dict(income=result.pop("debt_yield_income"),
                                          balance=result.pop("debt_yield_balance"))
    return {**result, **profile, **relationship}
