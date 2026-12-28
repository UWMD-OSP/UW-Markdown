"""Portfolio profile controls (Protocol Part XV, RFC 0015, RFC 0018 section 5).

Written from the text and the conformance input files only. Each expectation
is the rule the text states for that input; nothing here is a computed figure.
"""
import copy
import json
from pathlib import Path
import subprocess
import sys
import unittest

from uwmd_portfolio import (entity_edges_to_portfolio_edges, project_package_links_to_entity_edges,
                            uninterpreted_portfolio_types, validate_portfolio_profile)

ROOT = Path(__file__).resolve().parents[2]
CASES = ROOT / "conformance" / "portfolio-relationships"


def load(case, name="profile.json"):
    return json.loads((CASES / case / name).read_text(encoding="utf-8"))


def codes(profile):
    return [issue["code"] for issue in validate_portfolio_profile(profile)["issues"]]


class PortfolioTests(unittest.TestCase):
    def setUp(self):
        self.valid = load("01-valid-multi-deal")

    def edited(self, edit):
        profile = copy.deepcopy(self.valid)
        edit(profile)
        return profile

    def test_container_edge_endpoints_are_findings(self):
        for name in ('from','to'):
            for value in ([], {}):
                with self.subTest(name=name,value=value):
                    profile=copy.deepcopy(self.valid)
                    profile['edges'][0][name]=value
                    self.assertIn('PORT-007',codes(profile))

    def test_malformed_endpoint_keeps_other_endpoint_findings(self):
        for value in (None, [], {}):
            with self.subTest(value=value):
                profile={'portfolio_version':'1.0','portfolio_id':'synthetic',
                         'entities':[{'id':'b','type':'borrower'}],
                         'edges':[{'id':'e','type':'owns','from':value,'to':'b','provenance':[{'source':'synthetic'}]}]}
                self.assertIn('PORT-007',codes(profile))
                self.assertIn('PORT-011',codes(profile))

    def test_container_link_types_are_not_projected(self):
        for value in ([], {}):
            with self.subTest(value=value):
                self.assertEqual(project_package_links_to_entity_edges({'package_id':'synthetic','links':[{'type':value}]}),[])

    def test_valid_profile(self):
        result = validate_portfolio_profile(self.valid)
        self.assertEqual((result["valid"], result["issues"]), (True, []))
        self.assertEqual(uninterpreted_portfolio_types(self.valid), {"entity_types": [], "edge_types": []})

    def test_input_cases(self):
        self.assertEqual(codes(load("02-missing-provenance")), ["PORT-009"])
        self.assertEqual(codes(load("03-duplicate-id")), ["PORT-006"])
        self.assertEqual(codes(load("04-dangling-edge")), ["PORT-008"])
        self.assertEqual(codes(load("06-wrong-layer")), ["PORT-010"])

    def test_unknown_types_and_fields_are_preserved_never_refused(self):
        profile = load("05-unknown-preservation")
        before = copy.deepcopy(profile)
        result = validate_portfolio_profile(profile)
        self.assertEqual((result["valid"], result["issues"]), (True, []))
        self.assertEqual(uninterpreted_portfolio_types(profile),
                         {"entity_types": ["x_fund"], "edge_types": ["x_cross_collateralized"]})
        self.assertEqual(profile, before)  # Validation retains every unknown field.

    def test_ids_are_one_opaque_case_sensitive_namespace(self):
        self.assertEqual(codes(self.edited(lambda p: p["edges"][0].update(id="borrower:acme"))), ["PORT-006"])
        self.assertEqual(codes(self.edited(lambda p: p["edges"][0].update(id="EDGE:2"))), [])
        self.assertEqual(codes(self.edited(lambda p: p["entities"][3].update(id=""))), ["PORT-006", "PORT-008"])

    def test_edge_requirements(self):
        self.assertEqual(codes(self.edited(lambda p: p["edges"][0].pop("from"))), ["PORT-007"])
        self.assertEqual(codes(self.edited(lambda p: p["edges"][0].pop("provenance"))), ["PORT-009"])
        self.assertEqual(codes(self.edited(lambda p: p["edges"][0].update(provenance=[{"locator": "p.2"}]))), ["PORT-009"])
        self.assertEqual(codes(self.edited(lambda p: p["edges"][0].update(to="property:AUSTIN"))), ["PORT-008"])

    def test_entity_kind_constraints(self):
        # owns is borrower -> property; a borrower cannot own a loan.
        self.assertEqual(codes(self.edited(lambda p: p["edges"][0].update({"to": "loan:senior"}))), ["PORT-011"])
        # secures is property -> loan. Reversed, each endpoint is its own violation.
        self.assertEqual(codes(self.edited(lambda p: p["edges"][2].update({"from": "loan:senior", "to": "property:austin"}))),
                         ["PORT-011", "PORT-011"])
        # guarantees on the entity layer is borrower -> loan.
        self.assertEqual(codes(self.edited(lambda p: p["edges"][0].update({"type": "guarantees", "to": "loan:senior"}))), [])
        self.assertEqual(codes(self.edited(lambda p: p["edges"][0].update({"type": "guarantees"}))), ["PORT-011"])
        # related_to is any -> any.
        self.assertEqual(codes(self.edited(lambda p: p["edges"][0].update({"type": "related_to", "from": "loan:senior"}))), [])

    def test_extension_endpoint_is_outside_the_constraint_vocabulary(self):
        profile = load("05-unknown-preservation")
        profile["edges"][0]["to"] = "fund:hype"  # owns: borrower -> x_fund
        self.assertEqual(codes(profile), [])
        profile["edges"][0]["from"] = "loan:senior"  # the registered endpoint is still checked
        self.assertEqual(codes(profile), ["PORT-011"])

    def test_every_member_layer_type_is_refused_on_the_entity_layer(self):
        for name in ("abstracts", "amends", "supersedes", "contributes_to"):
            self.assertEqual(codes(self.edited(lambda p: p["edges"][3].update(type=name))), ["PORT-010"])

    def test_profile_shape(self):
        self.assertFalse(validate_portfolio_profile([])["valid"])
        for key in ("portfolio_version", "entities", "edges"):
            self.assertFalse(validate_portfolio_profile(self.edited(lambda p: p.pop(key)))["valid"])
        self.assertFalse(validate_portfolio_profile(self.edited(lambda p: p.update(portfolio_version="2.0")))["valid"])
        self.assertTrue(validate_portfolio_profile(self.edited(lambda p: p.pop("portfolio_id")))["valid"])  # RECOMMENDED only
        self.assertFalse(validate_portfolio_profile(self.edited(lambda p: p["entities"][0].pop("type")))["valid"])

    def test_projection_carries_attributable_provenance_and_validates(self):
        manifest = load("07-package-projection", "package-manifest.json")
        before = copy.deepcopy(manifest)
        edges = project_package_links_to_entity_edges(manifest)
        self.assertEqual(manifest, before)
        # Only a type registered on both layers has a declared projection.
        self.assertEqual([(edge["type"], edge["from"], edge["to"]) for edge in edges], [("supports", "lease", "deal")])
        entry = edges[0]["provenance"][0]
        self.assertEqual(entry["source"], "pkg-austin-2026")
        self.assertTrue("lease" in json.dumps(entry) and "deal" in json.dumps(entry))
        carried = entity_edges_to_portfolio_edges(edges)
        self.assertEqual(len({edge["id"] for edge in carried}), len(carried))
        profile = {"portfolio_version": "1.0", "edges": carried,
                   "entities": [{"id": "lease", "type": "document"}, {"id": "deal", "type": "deal"}]}
        self.assertEqual(validate_portfolio_profile(profile)["issues"], [])

    def test_cli(self):
        for case, status in (("01-valid-multi-deal", 0), ("04-dangling-edge", 1)):
            process = subprocess.run([sys.executable, "-B", str(ROOT / "implementations/python/uwmd.py"), "portfolio",
                                      "validate", str(CASES / case / "profile.json"), "--json"],
                                     capture_output=True, encoding="utf-8", timeout=60)
            self.assertEqual((process.returncode, process.stderr), (status, ""))
            self.assertEqual(json.loads(process.stdout)["valid"], status == 0)


if __name__ == "__main__":
    unittest.main()
