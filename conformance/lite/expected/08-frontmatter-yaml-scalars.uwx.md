---
uw_version: "3.0"
deal_id: "uw_lite_o'brien"
deal_name: "Café \"Tower\" at C:\\deals #2"
created: "2026-07-29T00:00:00Z"
last_modified: "2026-07-29T00:00:00Z"
asset_class: multifamily
---

```json uw:section=valuation confidence=high source=manual ts=2026-07-29T00:00:00Z v=1
{
  "_meta": {
    "lifecycle": {
      "revision": 1,
      "superseded": false
    },
    "provenance": {
      "actor": "unknown",
      "agent_id": null,
      "agent_version": null,
      "notes": null,
      "source": "manual",
      "timestamp": "2026-07-29T00:00:00Z"
    },
    "quality": {
      "confidence": "high",
      "flags": [],
      "human_review_required": false,
      "partial": false,
      "provisional": false
    },
    "section": "valuation"
  },
  "going_in_cap_rate": 0.0550,
  "purchase_price": 12500000
}
```

```json uw:section=x_uw_lite_source confidence=high source=manual ts=2026-07-29T00:00:00Z v=1
{
  "_meta": {
    "lifecycle": {
      "revision": 1,
      "superseded": false
    },
    "provenance": {
      "actor": "unknown",
      "agent_id": null,
      "agent_version": null,
      "notes": null,
      "source": "manual",
      "timestamp": "2026-07-29T00:00:00Z"
    },
    "quality": {
      "confidence": "high",
      "flags": [],
      "human_review_required": false,
      "partial": false,
      "provisional": false
    },
    "section": "x_uw_lite_source"
  },
  "markdown": "---\nuw_version: \"3.0\"\nuw_lite_version: 1.0 # the representation version\ndeal_name: \"Caf\\u00e9 \\\"Tower\\\" at C:\\\\deals #2\"\ndeal_id: 'uw_lite_o''brien'\ncreated: 2026-07-29T00:00:00Z\nasset_class: multifamily # a plain token with a comment\n---\n\n# Acquisition\n\n- Purchase price: $12,500,000 <!-- uw:acquisition.purchase_price -->\n\n# Valuation\n\n- Going-in cap rate: 5.50% <!-- uw:valuation.going_in_cap_rate scenario=base -->\n\nThese values are user-supplied. A verification receipt can establish integrity\nand deterministic consistency, but not the truth of these inputs.\n",
  "profile": "deal-summary-v1",
  "representation": "uw-lite-markdown",
  "representation_version": "1.0"
}
```
