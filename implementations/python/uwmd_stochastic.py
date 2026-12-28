"""Seeded stochastic calculations (Protocol VIII.8), written from the normative text.

The declared inputs are drawn from one PCG-XSL-RR-128/64 stream in declared
order; each draw is an ordinary evaluation with overrides. The document is
never written. Where the text leaves a choice open, the reading taken is
stated beside the code as a reading, not as an additional rule.
"""
import math

from uwmd_calc import evaluate_expression, parse_context
from uwmd_calc_errors import CalcError
from uwmd_expressions import ExpressionError
from uwmd_fdlibm import pinned_log
from uwmd_periods import PeriodError
from uwmd_sensitivity import effective_places, report_value

MASK_128 = (1 << 128) - 1
MASK_64 = (1 << 64) - 1
# VIII.8.2 names the generator and its seeding but prints no constants. These
# are the published PCG reference 128-bit default multiplier and increment.
MULTIPLIER = (2549297995355413924 << 64) | 4865540595714422341
INCREMENT = (6364136223846793005 << 64) | 1442695040888963407
# RFC 0005 lists these nine; the Protocol says only "an unknown statistic".
STATISTICS = ("mean", "median", "p10", "p25", "p75", "p90", "min", "max", "stddev")
PERCENTILES = {"median": 50, "p10": 10, "p25": 25, "p75": 75, "p90": 90}
PARAMETERS = {"uniform": ("min", "max"), "triangular": ("min", "mode", "max"), "normal": ("mean", "stddev")}


class Pcg64:
    """PCG-XSL-RR-128/64: zero the state, step, add the seed, step again."""

    def __init__(self, seed):
        self.state = 0
        self._step()
        self.state = (self.state + seed) & MASK_128  # A negative seed wraps modulo 2^128.
        self._step()

    def _step(self):
        self.state = (self.state * MULTIPLIER + INCREMENT) & MASK_128

    def next_raw(self):
        self._step()
        folded = (self.state >> 64) ^ (self.state & MASK_64)
        rotation = self.state >> 122
        return ((folded >> rotation) | (folded << (64 - rotation))) & MASK_64

    def next_double(self):
        """Top 53 bits of a draw over 2^53: in [0, 1), never 1."""
        return (self.next_raw() >> 11) / 9007199254740992.0


# Acklam's rational approximation to the standard normal inverse CDF. The text
# names the method; the coefficients and the 0.02425 breakpoints are his.
_A = (-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
      1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00)
_B = (-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
      6.680131188771972e+01, -1.328068155288572e+01)
_C = (-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
      -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00)
_D = (7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00)
_LOW = 0.02425


def _tail(q):
    return ((((((_C[0] * q + _C[1]) * q + _C[2]) * q + _C[3]) * q + _C[4]) * q + _C[5])
            / ((((_D[0] * q + _D[1]) * q + _D[2]) * q + _D[3]) * q + 1.0))


def _standard_normal(p):
    if p < _LOW:
        # VIII.5.2 pins the natural logarithm for every financial procedure, so
        # the tail uses it. At p == 0 there is no finite quantile.
        return -math.inf if p <= 0.0 else _tail(math.sqrt(-2.0 * pinned_log(p)))
    if p > 1.0 - _LOW:
        return -_tail(math.sqrt(-2.0 * pinned_log(1.0 - p)))
    q = p - 0.5
    r = q * q
    return ((((((_A[0] * r + _A[1]) * r + _A[2]) * r + _A[3]) * r + _A[4]) * r + _A[5]) * q
            / (((((_B[0] * r + _B[1]) * r + _B[2]) * r + _B[3]) * r + _B[4]) * r + 1.0))


def inverse_cdf(distribution, u):
    """Invert the distribution's CDF at uniform draw `u`.

    VIII.8.3 fixes the method, not the order of operations. Read here as the
    textbook closed forms evaluated left to right.
    """
    kind = distribution["kind"]
    if kind == "uniform":
        low, high = float(distribution["min"]), float(distribution["max"])
        return low + u * (high - low)
    if kind == "triangular":
        low, mode, high = (float(distribution[name]) for name in ("min", "mode", "max"))
        if u < (mode - low) / (high - low):
            return low + math.sqrt(u * (high - low) * (mode - low))
        return high - math.sqrt((1.0 - u) * (high - low) * (high - mode))
    return float(distribution["mean"]) + float(distribution["stddev"]) * _standard_normal(u)


def _number(value):
    return type(value) in (int, float) and math.isfinite(value)


def _integer(value):
    return _number(value) and float(value).is_integer()


def _well_formed(distribution):
    """`Malformed` is not defined by the text. Read as: an unknown kind, a
    missing or non-finite parameter, or parameters for which the inverse CDF
    above is not defined (bounds reversed, a mode outside its bounds, a
    triangle of zero width, a negative spread)."""
    if not isinstance(distribution, dict) or not isinstance(distribution.get("kind"), str) or distribution["kind"] not in PARAMETERS:
        return False
    if not all(_number(distribution.get(name)) for name in PARAMETERS[distribution["kind"]]):
        return False
    if distribution["kind"] == "uniform":
        return distribution["min"] <= distribution["max"]
    if distribution["kind"] == "triangular":
        return distribution["min"] <= distribution["mode"] <= distribution["max"] and distribution["min"] < distribution["max"]
    return distribution["stddev"] >= 0


def summarize(values, statistics, places):
    """VIII.8.4 over the finite draws, in draw order; one quantization per statistic."""
    count = len(values)
    ordered = sorted(values)
    summary = {}
    for name in statistics:
        if not count:
            value = None
        elif name == "mean":
            value = _mean(values)
        elif name == "min":
            value = ordered[0]
        elif name == "max":
            value = ordered[-1]
        elif name == "stddev":
            # Sample form (n - 1). One draw has no spread; 0 would claim certainty.
            if count < 2:
                value = None
            else:
                mean, total = _mean(values), 0.0
                for sample in values:
                    total += (sample - mean) * (sample - mean)
                value = math.sqrt(total / (count - 1))
        else:
            # Nearest rank sorted[ceil(k/100 * n) - 1], with the product taken
            # exactly so a binary rounding of k/100 cannot move the rank. The
            # median is read as the 50th percentile: never interpolated.
            rank = -((-PERCENTILES[name] * count) // 100)
            value = ordered[rank - 1]
        summary[name] = None if value is None else report_value(value, places)
    return summary


def _mean(values):
    total = 0.0
    for sample in values:  # Draw order, left to right.
        total += sample
    return total / len(values)


def _check(declaration):
    seed = declaration.get("seed")
    if not _integer(seed):
        raise CalcError("CALC-STOCH-001", "seed is required and must be an integer")
    samples = declaration.get("samples")
    if not _integer(samples) or not 2 <= samples <= 100000:
        raise CalcError("CALC-STOCH-002", "samples must be an integer in [2, 100000]")
    inputs = declaration.get("inputs", [])
    if not isinstance(inputs, list):
        raise CalcError("CALC-STOCH-003", "inputs requires an array")
    seen = set()
    for entry in inputs:
        variable = entry.get("variable") if isinstance(entry, dict) else None
        if not isinstance(variable, str) or not variable:
            raise CalcError("CALC-STOCH-003", "An input path is empty")
        if variable in seen:
            raise CalcError("CALC-STOCH-003", variable + " is drawn twice")
        seen.add(variable)
        if not _well_formed(entry.get("distribution")):
            raise CalcError("CALC-STOCH-003", variable + " has a malformed distribution")
    statistics = declaration.get("summarize")
    if not isinstance(statistics, list) or not statistics or any(name not in STATISTICS for name in statistics if isinstance(name, str)) \
            or not all(isinstance(name, str) for name in statistics):
        raise CalcError("CALC-STOCH-004", "summarize is empty or names an unknown statistic")
    if not inputs:
        raise CalcError("CALC-STOCH-005", "No random inputs")
    return int(seed), int(samples), inputs, statistics, effective_places(declaration, "CALC-STOCH-006")


def evaluate_stochastic(declaration, document, *, context=None):
    """Return the distribution summary, or raise the VIII.8.5 refusal.

    Refusals are tested in the order of the VIII.8.5 table.
    """
    if not isinstance(declaration, dict):
        raise CalcError("CALC-STOCH-001", "Stochastic declaration requires an object")
    seed, count, inputs, statistics, places = _check(declaration)
    context = parse_context(dict(context) if context is not None else {})
    shared = dict(context.get("overrides", {}))
    generator = Pcg64(seed)
    values, failed = [], 0
    for _ in range(count):
        overrides = dict(shared)
        finite = True
        for entry in inputs:  # One stream, declared order; every input consumes one draw.
            drawn = inverse_cdf(entry["distribution"], generator.next_double())
            finite = finite and math.isfinite(drawn)
            overrides[entry["variable"]] = drawn
        try:
            if not finite:
                raise CalcError("CALC-TYPE-001", "A drawn input is not finite")
            value = evaluate_expression(declaration.get("base_formula"), document,
                                        context={**context, "overrides": overrides})
        except (CalcError, ExpressionError, PeriodError):
            value = None
        if type(value) in (int, float) and math.isfinite(value):
            values.append(float(value))
        else:
            failed += 1  # Excluded from the summary, never folded in as zero.
    result = {"id": declaration.get("id"), "round_to": places, "seed": seed, "sample_count": count,
              "failed_samples": failed, "summary": summarize(values, statistics, places)}
    for key in ("label", "unit"):
        if isinstance(declaration.get(key), str):
            result[key] = declaration[key]
    if declaration.get("return_samples") is True:
        result["samples"] = values  # Raw: unquantized, draw order, failed draws left out.
    return result
