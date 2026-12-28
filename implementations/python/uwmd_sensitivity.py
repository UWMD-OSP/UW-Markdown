"""Sensitivity tables (Protocol VIII.7), written from the normative text.

One base formula is evaluated once per (row, column) pair with both axis
variables shadowed by overrides. The document is never written. Where the text
leaves a choice open, the reading taken here is stated beside the code; it is a
reading, not an additional rule.
"""
import math

from uwmd_calc import evaluate_expression, parse_context
from uwmd_calc_errors import CalcError
from uwmd_expressions import ExpressionError
from uwmd_numeric import quantize
from uwmd_periods import PeriodError

MAX_CELLS = 256
MAX_AXIS = 64
DEFAULT_PLACES = {"$": 2, "%": 6, "x": 4}


def _finite_number(value):
    return type(value) in (int, float) and math.isfinite(value)


def effective_places(declaration, code):
    """VIII.5 effective decimal places; `code` names the caller's range refusal."""
    unit = declaration.get("unit")
    places = declaration.get("round_to", DEFAULT_PLACES.get(unit, 6) if isinstance(unit, str) else 6)
    if not _finite_number(places) or not float(places).is_integer() or not 0 <= places <= 12:
        raise CalcError(code, "round_to requires an integer in [0, 12]")
    return int(places)


def report_value(value, places):
    """One VIII.5 quantization of a scalar result; a grid never reports an object."""
    if type(value) in (int, float):
        try:
            return quantize(value, places)
        except ValueError as error:
            raise CalcError("CALC-TYPE-001", "Result is nonfinite or unrepresentable") from error
    if value is not None and type(value) not in (str, bool):
        raise CalcError("CALC-TYPE-001", "Result requires a number, string, boolean or null")
    return value


def _axes(declaration):
    axes = []
    for name in ("row_axis", "col_axis"):
        axis = declaration.get(name)
        if not isinstance(axis, dict) or not isinstance(axis.get("variable"), str) or not axis["variable"]:
            raise CalcError("CALC-SENS-001", name + " is missing or has no variable")
        axes.append(axis)
    for name, axis in zip(("row_axis", "col_axis"), axes):
        values = axis.get("values")
        # The text names "fewer than two values, or a non-finite one". A value
        # that is no number at all is read as not finite.
        if not isinstance(values, list) or len(values) < 2 or not all(_finite_number(value) for value in values):
            raise CalcError("CALC-SENS-002", name + " requires at least two finite values")
    rows, columns = (axis["values"] for axis in axes)
    if len(rows) > MAX_AXIS or len(columns) > MAX_AXIS or len(rows) * len(columns) > MAX_CELLS:
        raise CalcError("CALC-SENS-003", "Grid exceeds 256 cells or 64 values on an axis")
    # Compared as written: an override is keyed by the path's exact spelling.
    if axes[0]["variable"] == axes[1]["variable"]:
        raise CalcError("CALC-SENS-004", "Both axes vary " + axes[0]["variable"])
    return axes


def evaluate_sensitivity(declaration, document, *, context=None):
    """Return the grid, or raise the VIII.7.4 refusal before any cell runs.

    Refusals are tested in the order of the VIII.7.4 table.
    """
    if not isinstance(declaration, dict):
        raise CalcError("CALC-SENS-001", "Sensitivity declaration requires an object")
    row_axis, col_axis = _axes(declaration)
    places = effective_places(declaration, "CALC-SENS-005")
    context = parse_context(dict(context) if context is not None else {})
    shared = dict(context.get("overrides", {}))
    grid, failed = [], 0
    for row_value in row_axis["values"]:
        cells = []
        for col_value in col_axis["values"]:
            overrides = {**shared, row_axis["variable"]: row_value, col_axis["variable"]: col_value}
            try:
                value = evaluate_expression(declaration.get("base_formula"), document,
                                            context={**context, "overrides": overrides})
                cells.append({"value": report_value(value, places)})
            except (CalcError, ExpressionError, PeriodError) as error:
                failed += 1
                cells.append({"error": {"category": "calc", "code": error.code, "message": str(error)}})
        grid.append(cells)
    result = {"id": declaration.get("id"), "round_to": places,
              "row_axis": dict(row_axis), "col_axis": dict(col_axis),
              "grid": grid, "failed_cells": failed}
    for key in ("label", "unit"):
        if isinstance(declaration.get(key), str):
            result[key] = declaration[key]
    return result
