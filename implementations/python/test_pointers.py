import unittest

from uwmd_pointers import resolve_pointer


class PointerTests(unittest.TestCase):
    def test_actual_shape_and_literal_keys(self):
        root = {"sections": {"rent": {"only": {"content": {"a/b~": 0}}}},
                "extensions": {"x": {"blocks": [{"block": {"prose": "text"}}]}},
                "superseded": {"rent": [{"annotation": {"variant": "old"}}]},
                "": {"~1": None, "01": True, "-": False, "%20": 1, "__proto__": 2}}
        self.assertIs(resolve_pointer(root, ""), root)
        self.assertEqual(resolve_pointer(root, "/sections/rent/only/content/a~1b~0"), 0)
        self.assertEqual(resolve_pointer(root, "/extensions/x/blocks/0/block/prose"), "text")
        self.assertEqual(resolve_pointer(root, "/superseded/rent/0/annotation/variant"), "old")
        for key, value in root[""].items():
            self.assertIs(resolve_pointer(root, "//" + key.replace("~", "~0")), value)
        with self.assertRaises(ValueError):
            resolve_pointer(root, "/sections/rent/content")

    def test_refusal(self):
        root = {"~": 1, "~2": 1, "rows": [None]}
        for path in ["#/", "rows", "/~", "/~2", "/missing", "/rows/0/x"] + [
                "/rows/" + i for i in ("", "-", "01", "+0", "0\n", "٠", "1", "length", "9" * 5000)]:
            with self.assertRaises(ValueError):
                resolve_pointer(root, path)
