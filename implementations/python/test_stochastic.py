"""Stochastic profile controls (Protocol VIII.8), from the text and input files only.

The raw stream figures come from a separate oracle: NumPy 1.26.4's compiled
PCG64 performed every step and output, seeded as VIII.8.2 states (zero, step,
add the seed, step). Uniform doubles are those draws' top 53 bits over 2^53.
Summary figures are worked by hand in the comments beside them.
"""
import json
from pathlib import Path
import unittest

from uwmd_calc_errors import CalcError
from uwmd_reader import parse
from uwmd_stochastic import Pcg64, evaluate_stochastic, inverse_cdf, summarize

ROOT = Path(__file__).resolve().parents[2]
CASES = ROOT / "conformance" / "stochastic"
NOI, CAP = "noi_model.net_operating_income", "dcf.exit_cap_rate"
UNIT = {"kind": "uniform", "min": 0, "max": 1}
ORACLE = {
    42: [2915081201720324186, 13533757442135995717, 13172715927431628928,
         13789878565430171748, 8308839764963933125, 11940931540510907511],
    0: [74029666500212977, 8088122161323000979, 16521829690994476282,
        10814004662382438494, 9052198920789078554, 7381380909356947872],
    7: [2314236103276969522, 16242248372244286679, 9455988229017472731,
        17741684227826049295, 17420983643630952265, 8759385563903505690],
}
UNIFORM_42 = [0.15802686859384152, 0.7336664610327854, 0.7140943613027889, 0.7475508149475342]


def load(case):
    path = CASES / case / "deal.uwx.md"
    return parse(path.read_bytes(), filename=path.name), json.loads((CASES / case / "stochastic.json").read_text(encoding="utf-8"))


class StochasticTests(unittest.TestCase):
    def setUp(self):
        self.document, self.fixture = load("01-uniform-determinism")
        self.base = {"id": "t", "base_formula": NOI, "inputs": [{"variable": NOI, "distribution": UNIT}],
                     "samples": 2, "seed": 42, "summarize": ["mean"]}

    def refusal(self, **changes):
        declaration = {**self.base, **changes}
        for key in [key for key, value in changes.items() if value is ...]:
            del declaration[key]
        with self.assertRaises(CalcError) as caught:
            evaluate_stochastic(declaration, self.document)
        return caught.exception.code

    def test_container_distribution_kinds_are_typed_refusals(self):
        import tempfile
        from uwmd import main
        for kind in ([], {}):
            with self.subTest(kind=kind):
                declaration={**self.base, 'inputs':[{'variable':NOI,'distribution':{'kind':kind}}]}
                with self.assertRaises(CalcError) as caught:
                    evaluate_stochastic(declaration,self.document)
                self.assertEqual(caught.exception.code,'CALC-STOCH-003')
                with tempfile.TemporaryDirectory() as directory:
                    path=Path(directory)/'stochastic.json'
                    path.write_text(json.dumps(declaration))
                    report,code=main(['stochastic',str(CASES/'01-uniform-determinism'/'deal.uwx.md'),str(path)])
                    self.assertEqual(code,1)
                    self.assertEqual(report['error']['code'],'CALC-STOCH-003')

    def test_stream_matches_the_independent_oracle(self):
        for seed, raw in ORACLE.items():
            generator = Pcg64(seed)
            self.assertEqual([generator.next_raw() for _ in raw], raw)
        generator = Pcg64(42)
        self.assertEqual([generator.next_double() for _ in UNIFORM_42], UNIFORM_42)

    def test_inverse_cdfs_at_hand_points(self):
        self.assertEqual(inverse_cdf({"kind": "uniform", "min": 10, "max": 20}, 0.25), 12.5)
        triangle = {"kind": "triangular", "min": 0, "mode": 1, "max": 2}
        # F(mode) = 1/2. Below: sqrt(0.125*2*1) = 0.5. Above: 2 - sqrt(0.125*2*1) = 1.5.
        self.assertEqual(inverse_cdf(triangle, 0.125), 0.5)
        self.assertEqual(inverse_cdf(triangle, 0.875), 1.5)
        normal = {"kind": "normal", "mean": 100, "stddev": 10}
        self.assertEqual(inverse_cdf(normal, 0.5), 100.0)
        # Standard normal quantiles 1.959963985 and -2.326347874; Acklam is good to about 1.15e-9 relative.
        self.assertAlmostEqual(inverse_cdf(normal, 0.975), 119.59963985, delta=1e-6)
        self.assertAlmostEqual(inverse_cdf(normal, 0.025), 80.40036015, delta=1e-6)
        self.assertAlmostEqual(inverse_cdf(normal, 0.01), 76.73652126, delta=1e-6)   # lower tail
        self.assertAlmostEqual(inverse_cdf(normal, 0.99), 123.26347874, delta=1e-6)  # upper tail

    def test_summaries_by_hand(self):
        # Sorted 1,2,3,4. Nearest rank sorted[ceil(k/100*n)-1]: p10 -> ceil(0.4)=1 -> 1;
        # p25 -> 1; median (p50) -> ceil(2)=2 -> 2; p75 -> 3; p90 -> ceil(3.6)=4 -> 4.
        # Mean 10/4 = 2.5. Sample variance (2.25+0.25+0.25+2.25)/3 = 5/3; sqrt = 1.29099...
        names = ["mean", "median", "p10", "p25", "p75", "p90", "min", "max", "stddev"]
        self.assertEqual(summarize([3.0, 1.0, 4.0, 2.0], names, 4),
                         {"mean": 2.5, "median": 2.0, "p10": 1.0, "p25": 1.0, "p75": 3.0, "p90": 4.0,
                          "min": 1.0, "max": 4.0, "stddev": 1.291})
        # Every draw failed: each requested statistic is present and null.
        self.assertEqual(summarize([], ["mean", "p90"], 2), {"mean": None, "p90": None})
        # One draw has no spread to report.
        self.assertEqual(summarize([5.0], ["mean", "stddev"], 2), {"mean": 5.0, "stddev": None})
        # Nearest rank uses the exact product: p10 of 30 samples is the 3rd, not the 4th.
        self.assertEqual(summarize([float(index) for index in range(1, 31)], ["p10"], 0), {"p10": 3.0})

    def test_one_stream_feeds_inputs_in_declared_order(self):
        # Two draws of one input: u1, u2. Mean (0.158026868... + 0.733666461...)/2 = 0.445846664...
        result = evaluate_stochastic({**self.base, "summarize": ["min", "max", "mean", "median"], "round_to": 6}, self.document)
        self.assertEqual(result["summary"], {"min": 0.158027, "max": 0.733666, "mean": 0.445847, "median": 0.158027})
        self.assertEqual(result["failed_samples"], 0)
        # Two inputs: draw 1 is u1 - u2 = -0.575639592..., draw 2 is u3 - u4 = -0.033456453...
        two = {**self.base, "base_formula": NOI + " - " + CAP, "summarize": ["min", "max"], "round_to": 6,
               "inputs": [{"variable": NOI, "distribution": UNIT}, {"variable": CAP, "distribution": UNIT}]}
        self.assertEqual(evaluate_stochastic(two, self.document)["summary"], {"min": -0.57564, "max": -0.033456})
        # Reordering the list changes every sample: now u2 - u1 and u4 - u3.
        two["inputs"].reverse()
        self.assertEqual(evaluate_stochastic(two, self.document)["summary"], {"min": 0.033456, "max": 0.57564})

    def test_same_seed_repeats_and_another_seed_differs(self):
        first = evaluate_stochastic(self.fixture, self.document)
        self.assertEqual(evaluate_stochastic(self.fixture, self.document), first)
        _, other = load("02-different-seed-differs")
        self.assertNotEqual(evaluate_stochastic(other, self.document)["summary"], first["summary"])
        self.assertEqual(sorted(first["summary"]), sorted(self.fixture["summarize"]))
        # 540000/0.07 and 660000/0.05 bound every draw.
        self.assertGreaterEqual(first["summary"]["min"], 7714285.71)
        self.assertLessEqual(first["summary"]["max"], 13200000.0)

    def test_failed_draws_are_excluded_not_zero(self):
        # Division by a cap rate fixed at zero fails every draw.
        declaration = {**self.base, "base_formula": NOI + " / 0", "summarize": ["mean", "stddev"], "samples": 5}
        result = evaluate_stochastic(declaration, self.document)
        self.assertEqual((result["failed_samples"], result["summary"]), (5, {"mean": None, "stddev": None}))

    def test_samples_are_withheld_unless_requested(self):
        self.assertNotIn("samples", evaluate_stochastic(self.base, self.document))
        result = evaluate_stochastic({**self.base, "return_samples": True}, self.document)
        self.assertEqual(result["samples"], UNIFORM_42[:2])

    def test_refusals(self):
        _, missing_seed = load("05-refuse-missing-seed")
        _, no_inputs = load("06-refuse-no-random-inputs")
        for declaration, code in ((missing_seed, "CALC-STOCH-001"), (no_inputs, "CALC-STOCH-005")):
            with self.assertRaises(CalcError) as caught:
                evaluate_stochastic(declaration, self.document)
            self.assertEqual(caught.exception.code, code)
        self.assertEqual(self.refusal(seed=1.5), "CALC-STOCH-001")
        self.assertEqual(self.refusal(seed="42"), "CALC-STOCH-001")
        for samples in (1, 100001, 2.5, ...):
            self.assertEqual(self.refusal(samples=samples), "CALC-STOCH-002")
        twice = [{"variable": NOI, "distribution": UNIT}, {"variable": NOI, "distribution": UNIT}]
        self.assertEqual(self.refusal(inputs=twice), "CALC-STOCH-003")
        for malformed in ({"variable": "", "distribution": UNIT}, {"variable": NOI},
                          {"variable": NOI, "distribution": {"kind": "lognormal", "mean": 1, "stddev": 1}},
                          {"variable": NOI, "distribution": {"kind": "uniform", "min": 1}},
                          {"variable": NOI, "distribution": {"kind": "uniform", "min": 2, "max": 1}},
                          {"variable": NOI, "distribution": {"kind": "triangular", "min": 0, "mode": 3, "max": 2}},
                          {"variable": NOI, "distribution": {"kind": "normal", "mean": 0, "stddev": -1}}):
            self.assertEqual(self.refusal(inputs=[malformed]), "CALC-STOCH-003")
        self.assertEqual(self.refusal(summarize=[]), "CALC-STOCH-004")
        self.assertEqual(self.refusal(summarize=["mean", "mode"]), "CALC-STOCH-004")
        self.assertEqual(self.refusal(inputs=...), "CALC-STOCH-005")
        self.assertEqual(self.refusal(round_to=13), "CALC-STOCH-006")
        # Table order when several triggers are present.
        self.assertEqual(self.refusal(seed=..., samples=1, round_to=13), "CALC-STOCH-001")
        self.assertEqual(self.refusal(samples=1, inputs=[], round_to=13), "CALC-STOCH-002")

    def test_document_is_not_written(self):
        path = CASES / "01-uniform-determinism" / "deal.uwx.md"
        before = path.read_bytes()
        evaluate_stochastic(self.fixture, self.document)
        self.assertEqual(path.read_bytes(), before)


if __name__ == "__main__":
    unittest.main()
