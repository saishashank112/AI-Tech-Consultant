"""Score both live runs against the same Business Directory audit rubric."""

import json
from pathlib import Path

SOURCE = Path("data/outputs/scope-audit.json")


def score(row):
    initial = row["analysis"] if row["analysis_status"] == 200 else None
    corrected = row["corrected"]
    scope = corrected["proposal"]["scope"]
    mode = scope["requirement_status"]
    tasks = corrected["estimates"]["tasks"]
    follow = row["follow"] if row["follow_status"] == 201 else None
    requirements = initial["analysis"]["requirements"]["functional"] if initial else []
    descriptions = " ".join(r["description"].casefold() for r in requirements)
    results = {
        "business objective extracted": bool(initial["analysis"]["business"]["goals"])
        if initial
        else None,
        "registration extracted": "registration" in descriptions if initial else None,
        "profiles or listings extracted": (
            "profile" in descriptions or "listing" in descriptions
        )
        if initial
        else None,
        "category search extracted": "categor" in descriptions
        and "search" in descriptions
        if initial
        else None,
        "reviews extracted": "review" in descriptions if initial else None,
        "admin management extracted": "admin" in descriptions if initial else None,
        "launch payment exclusion extracted": any(
            r["explicitly_excluded"] and "payment" in r["description"].casefold()
            for r in requirements
        )
        if initial
        else None,
        "clarification question surfaced": bool(
            initial["analysis"]["clarifications"]["questions"]
        )
        if initial
        else None,
        "live supported feature has citations": any(
            m["mode"] in {"existing", "configuration"} and m["citations"]
            for m in initial["knowledge"]["matches"]
        )
        if initial
        else None,
        "live unsupported feature identified": any(
            m["mode"] == "unsupported" for m in initial["knowledge"]["matches"]
        )
        if initial
        else None,
        "regeneration removes R005 implementation": "R005" not in scope["included"],
        "regeneration removes R002 implementation": "R002" not in scope["included"],
        "R005 retains discovery allowance": [
            t["kind"] for t in tasks if t["requirement_id"] == "R005"
        ]
        == ["discovery"],
        "existing feature has verification only": [
            t["kind"] for t in tasks if t["requirement_id"] == "R003"
        ]
        == ["verification"],
        "excluded payment has no task": not any(
            t["requirement_id"] == "R007" for t in tasks
        ),
        "estimate IDs refer to requirements": all(
            t["requirement_id"] in mode for t in tasks
        ),
        "task assumptions present": all(t["assumptions"] for t in tasks),
        "estimate totals reconcile": all(
            sum(t["hours"][end] for t in tasks) == corrected["estimates"]["total"][end]
            for end in ("low", "high")
        ),
        "draft delivery blocked": row["guard_before"] == 409,
        "unsafe historical approval blocked": row["unsafe_approval"] == 409,
        "corrected version approved and deliverable": row["approval"] == 200
        and row["release"] == 200,
    }
    changes = follow["scope_changes"]["changes"] if follow else []
    revised_scope = follow["content"]["proposal"]["scope"] if follow else {}
    revised = follow["content"] if follow else {}
    results.update(
        {
            "payment added to scope": any(
                c["action"] == "added" and c["previous_id"] == "R007" for c in changes
            )
            if follow
            else None,
            "reviews removed": any(
                c["action"] == "removed" and c["previous_id"] == "R005" for c in changes
            )
            if follow
            else None,
            "CSV export added": any(
                c["action"] == "added" and "csv" in c["description"].casefold()
                for c in changes
            )
            if follow
            else None,
            "untouched requirements preserve records": (
                [
                    r
                    for r in revised["analysis"]["requirements"]["functional"]
                    if r["id"] in {"R002", "R003", "R004", "R006"}
                ]
                == [
                    r
                    for r in corrected["analysis"]["requirements"]["functional"]
                    if r["id"] in {"R002", "R003", "R004", "R006"}
                ]
            )
            if follow
            else None,
            "reintroduced payment remains discovery without evidence": revised_scope.get(
                "requirement_status", {}
            ).get("R007")
            == "discovery_required"
            and "R007" not in revised_scope["included"]
            if follow
            else None,
            "incremental totals reconcile": all(
                sum(x["additional"][end] for x in changes)
                == follow["scope_changes"]["additional"][end]
                for end in ("low", "high")
            )
            if follow
            else None,
            "change rationale present": all(c["rationale"] for c in changes)
            if follow
            else None,
            "version three is a draft with lineage": follow["version"] == 3
            and follow["status"] == "draft"
            and [(v["version"], v["parent"]) for v in row["versions"]]
            == [(1, None), (2, 1), (3, 2)]
            if follow
            else None,
            "prior approval cannot deliver latest draft": row["release_after"] == 409
            and row["stale_approval"] == 409
            if follow
            else None,
        }
    )
    return results


if __name__ == "__main__":
    raw = json.loads(SOURCE.read_text(encoding="utf-8"))
    out = {}
    for model, row in raw.items():
        checks = score(row)
        totals = {
            "passed": sum(v is True for v in checks.values()),
            "failed": sum(v is False for v in checks.values()),
            "unmeasured": sum(v is None for v in checks.values()),
        }
        print(model, totals, [key for key, value in checks.items() if value is False])
        out[model] = {
            "totals": totals,
            "initial_seconds": row["analysis_s"],
            "followup_seconds": row["follow_s"],
            "followup_http": row["follow_status"],
            "checks": checks,
        }
    Path("tests/evaluation/scope_integrity_results.json").write_text(
        json.dumps(out, indent=2) + "\n", encoding="utf-8"
    )
