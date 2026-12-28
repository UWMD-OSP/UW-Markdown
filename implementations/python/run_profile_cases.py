"""Compare the Python optional-profile implementations with the conformance expectations.

The profile modules were written from spec/, docs/rfcs/ and the fixtures' input
files. This script is the only place that reads an expected.json, and it was
added after each profile's first version was committed. It never edits either
side. A disagreement that the normative text does not settle is reported as a
TAP TODO line naming the gap; it is listed, not hidden and not copied.

    python -B implementations/python/run_profile_cases.py [--profile NAME,...]

Exit 0 when every check passes or is a listed gap, 1 otherwise.
"""
import argparse
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
CONFORMANCE = ROOT / "conformance"


class Report:
    def __init__(self):
        self.lines, self.passed, self.failed, self.gaps = [], 0, 0, 0

    def check(self, name, ok, detail="", gap=None):
        if ok:
            self.passed += 1
            self.lines.append("ok - " + name)
        elif gap:
            self.gaps += 1
            self.lines.append("not ok - " + name + " # TODO gap: " + gap)
        else:
            self.failed += 1
            self.lines.append("not ok - " + name)
        if detail and not ok:
            self.lines.append("  # " + detail)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def document(path):
    from uwmd_reader import parse
    return parse(path.read_bytes(), filename=path.name)


def sensitivity(report):
    from uwmd_calc_errors import CalcError
    from uwmd_sensitivity import evaluate_sensitivity
    for case in sorted(path for path in (CONFORMANCE / "sensitivity").iterdir() if path.is_dir()):
        name = "sensitivity/" + case.name + ": "
        expected = read_json(case / "expected.json")
        before = (case / "deal.uwx.md").read_bytes()
        parsed = document(case / "deal.uwx.md")
        try:
            result, code = evaluate_sensitivity(read_json(case / "sensitivity.json"), parsed), None
        except CalcError as error:
            result, code = None, error.code
        for path, stated in expected.get("assert_unchanged", {}).items():
            from uwmd_calc import evaluate_expression
            report.check(name + "still reads " + path, evaluate_expression(path, parsed) == stated)
        report.check(name + "accepted or refused", (result is not None) == expected["ok"], "refused " + str(code))
        if not expected["ok"]:
            report.check(name + "refusal code", code == expected["expected_code"], str(code) + " != " + expected["expected_code"])
            continue
        if result is None:
            continue
        values = [[cell.get("value") for cell in row] for row in result["grid"]]
        report.check(name + "cell values", values == expected["grid"], json.dumps(values))
        report.check(name + "failed_cells", result["failed_cells"] == expected["failed_cells"])
        report.check(name + "round_to", result["round_to"] == expected["round_to"])
        errors = [dict(row=r, col=c, code=cell["error"]["code"]) for r, row in enumerate(result["grid"])
                  for c, cell in enumerate(row) if "error" in cell]
        report.check(name + "cell error codes", errors == expected.get("expected_cell_errors", []), json.dumps(errors))
        report.check(name + "source bytes unchanged", (case / "deal.uwx.md").read_bytes() == before)
        # The baseline's grid holds bare numbers and null; this side's cells are
        # {value} or {error} objects. VIII.7.3 gives no result schema.
        report.check(name + "result wire shape", result["grid"] == expected["grid"] and result.get("ok") is True,
                     "cells are {value}|{error}; baseline has bare values, null for a failed cell and ok:true",
                     gap="S1 sensitivity result has no schema (VIII.7.3)")


def stochastic(report):
    from uwmd_calc_errors import CalcError
    from uwmd_numeric import quantize
    from uwmd_stochastic import evaluate_stochastic
    gap = "T1 where round_to applies to a distribution is unstated (VIII.8.4 against VIII.5)"
    summaries = {}
    for case in sorted(path for path in (CONFORMANCE / "stochastic").iterdir() if path.is_dir()):
        name = "stochastic/" + case.name + ": "
        expected = read_json(case / "expected.json")
        declaration = read_json(case / "stochastic.json")
        parsed = document(case / "deal.uwx.md")
        try:
            result, code = evaluate_stochastic({**declaration, "return_samples": True}, parsed), None
        except CalcError as error:
            result, code = None, error.code
        report.check(name + "accepted or refused", (result is not None) == expected["ok"], "refused " + str(code))
        if not expected["ok"]:
            report.check(name + "refusal code", code == expected["expected_code"], str(code) + " != " + expected["expected_code"])
            continue
        if result is None:
            continue
        summaries[case.name] = result["summary"]
        tolerance = expected.get("relative_tolerance", 0) if expected["exactness"] == "tolerance" else 0
        close = lambda mine, stated: mine == stated or abs(mine - stated) <= tolerance * abs(stated)
        places = result["round_to"]
        # The other reading: quantize each draw, then summarize without a second quantization.
        rounded = [quantize(sample, places) for sample in result["samples"]]
        mean = sum_in_order(rounded) / len(rounded)
        spread = 0.0
        for sample in rounded:
            spread += (sample - mean) * (sample - mean)
        other = {"mean": mean, "stddev": (spread / (len(rounded) - 1)) ** 0.5}
        for statistic, stated in expected["summary"].items():
            mine = result["summary"][statistic]
            if statistic in other:
                report.check(name + statistic + " as reported", close(mine, stated), repr(mine) + " != " + repr(stated), gap=gap)
                report.check(name + statistic + " equal under the per-draw quantization reading", close(other[statistic], stated),
                             repr(other[statistic]) + " != " + repr(stated))
            else:
                report.check(name + statistic + " (observed sample)", close(mine, stated), repr(mine) + " != " + repr(stated))
            if tolerance and statistic not in other:
                report.check(name + statistic + " also bit-exact with the pinned logarithm", mine == stated)
        for statistic, (low, high) in expected.get("assert_within", {}).items():
            report.check(name + statistic + " within stated bounds", low <= result["summary"][statistic] <= high)
        if expected.get("assert_reproducible"):
            again = evaluate_stochastic({**declaration, "return_samples": True}, parsed)
            report.check(name + "same seed reproduces", again == result)
        if "differs_from" in expected:
            report.check(name + "differs from " + expected["differs_from"], result["summary"] != summaries[expected["differs_from"]])
        sampled = expected.get("expected_sampled")
        if sampled:
            report.check(name + "echoed count and seed", (result["sample_count"], result["seed"]) == (sampled["count"], sampled["seed"]))
            report.check(name + "result wire shape", result.get("sampled") == sampled,
                         "this side reports sample_count and seed; the baseline reports sampled{count,seed,algorithm}",
                         gap="T2 stochastic result has no schema (VIII.8)")


def sum_in_order(values):
    total = 0.0
    for value in values:
        total += value
    return total


def portfolio(report):
    from uwmd_portfolio import (entity_edges_to_portfolio_edges, project_package_links_to_entity_edges,
                                validate_portfolio_profile)
    for case in sorted(path for path in (CONFORMANCE / "portfolio-relationships").iterdir() if path.is_dir()):
        name = "portfolio/" + case.name + ": "
        expected = read_json(case / "expected.json")
        if (case / "package-manifest.json").exists():
            edges = entity_edges_to_portfolio_edges(project_package_links_to_entity_edges(read_json(case / "package-manifest.json")))
            report.check(name + "projected edge types", [edge["type"] for edge in edges] == expected["projected_types"],
                         json.dumps([edge["type"] for edge in edges]) + " != " + json.dumps(expected["projected_types"]),
                         gap="P1 which member links project to entity edges is unstated (RFC 0018 section 5)")
            report.check(name + "generated ids", [edge["id"] for edge in edges] == expected["projected_edge_ids"][:len(edges)])
            report.check(name + "member-only type does not project", all(edge["type"] != "abstracts" for edge in edges))
            report.check(name + "every projected edge carries provenance naming the package",
                         all(edge["provenance"] and edge["provenance"][0]["source"] == "pkg-austin-2026" for edge in edges))
            continue
        profile = read_json(case / "profile.json")
        result = validate_portfolio_profile(profile)
        report.check(name + "valid or refused", result["valid"] == expected["ok"])
        if "expected_codes" in expected:
            found = sorted({issue["code"] for issue in result["issues"]})
            report.check(name + "refusal codes", found == sorted(expected["expected_codes"]), json.dumps(found))
        if "edge_count" in expected:
            report.check(name + "edge count", len(profile["edges"]) == expected["edge_count"])
        if "edges_touching" in expected:
            report.check(name + "edges touching an entity", False,
                         "this side has no relationship query: the text names one and states no semantics",
                         gap="P2 the named relationship query has no stated behavior (Part XV)")
        if "uninterpreted" in expected:
            report.check(name + "uninterpreted types", result["uninterpreted"] == expected["uninterpreted"])
        for path in expected.get("preserved_paths", ()):
            head, field = path.split(".")
            collection, index = head[:-1].split("[")
            report.check(name + "preserved " + path, field in profile[collection][int(index)])


def differences(actual, expected, path=""):
    """The baseline's own rule: every listed member must match, arrays by length and position."""
    if isinstance(expected, list):
        if not isinstance(actual, list) or len(actual) != len(expected):
            return [path + ": " + json.dumps(actual) + " != " + json.dumps(expected)]
        return [line for index, item in enumerate(expected) for line in differences(actual[index], item, f"{path}/{index}")]
    if isinstance(expected, dict):
        if not isinstance(actual, dict):
            return [path + ": " + json.dumps(actual) + " != " + json.dumps(expected)]
        return [line for key, item in expected.items() for line in differences(actual.get(key), item, f"{path}/{key}")]
    return [] if actual == expected and type(actual) is type(expected) or \
        isinstance(actual, (int, float)) and isinstance(expected, (int, float)) and not isinstance(actual, bool) \
        and actual == expected else [path + ": " + json.dumps(actual) + " != " + json.dumps(expected)]


# Members of the report whose spelling the text leaves to the implementation.
PRO_FORMA_GAPS = (
    ("/origin", "F1 the spelling of an origin string is unstated (pro-forma-report schema: any string)"),
    ("gaps/", "F2 ledger gap reasons other than role_conflict are unnamed (Protocol RFC0092 wire paragraphs)"),
    ("relationships/", "F3 local relationship reasons are unnamed except six (RFC 0092 section 6a, RFC 0128)"),
)


def pro_forma_gap(lines):
    names = [next((gap for mark, gap in PRO_FORMA_GAPS if mark in line.split(": ")[0] and
                   (mark != "relationships/" or "/reason" in line.split(": ")[0])), None) for line in lines]
    return names[0] if names and all(names) else None


def pro_forma(report):
    from uwmd_pro_forma_verify import pro_forma_report
    for case in sorted(path for path in (CONFORMANCE / "pro-forma").iterdir() if path.is_dir()):
        expected = read_json(case / "expected.json")
        before = (case / "deal.uwx.md").read_bytes()
        result, code = pro_forma_report(case / "deal.uwx.md")
        name = "pro-forma/" + case.name + ": "
        for member, stated in expected.items():
            lines = differences(result.get(member), stated, member)
            report.check(name + member, not lines, "; ".join(lines), gap=pro_forma_gap(lines))
        if "exit_code" in expected:
            report.check(name + "process exit equals exit_code", code == expected["exit_code"])
        report.check(name + "source bytes unchanged", (case / "deal.uwx.md").read_bytes() == before)


PROFILES = {"sensitivity": sensitivity, "stochastic": stochastic, "portfolio": portfolio, "pro-forma": pro_forma}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--profile", default=",".join(PROFILES))
    parser.add_argument("--quiet", action="store_true", help="print only the lines that are not ok")
    arguments = parser.parse_args()
    selected = arguments.profile.split(",")
    if any(name not in PROFILES for name in selected):
        print("unknown profile; known: " + ", ".join(PROFILES), file=sys.stderr)
        return 2
    status = 0
    print("TAP version 14")
    for name in selected:
        report = Report()
        PROFILES[name](report)
        for line in report.lines:
            if not arguments.quiet or not line.startswith("ok"):
                print(line)
        print("# " + name + ": " + str(report.passed) + " passed, " + str(report.failed) + " failed, "
              + str(report.gaps) + " listed gaps")
        status = status or int(bool(report.failed))
    return status


if __name__ == "__main__":
    sys.exit(main())
