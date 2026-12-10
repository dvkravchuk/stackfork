#!/usr/bin/env python3
"""Filter an `aspire describe --format Json` result down to name/state/health/targets.

Strips the two things that actually blow up context: per-resource env var
maps and full exception stack traces on unhealthy health checks.

Usage:
    resource_state.py <file> [name-substring ...]
    cat dump.json | resource_state.py - [name-substring ...]

Reads whatever you redirected to disk from `aspire describe --format Json`
-- leading banner/progress lines before the JSON body are skipped
automatically. No name given -> summarizes every resource, still without
the noise.
"""
import json
import sys


def load_resources(raw: str) -> list[dict]:
    starts = [i for i in (raw.find("{"), raw.find("[")) if i != -1]
    if not starts:
        sys.exit(f"no JSON in the describe output (is the AppHost running? `sfk ls`):\n{raw.strip()[:300]}")
    data = json.loads(raw[min(starts):])
    return data["resources"] if isinstance(data, dict) and "resources" in data else data


def summarize(resource: dict, with_commands: bool) -> dict:
    targets = {
        key: value
        for key, value in resource.get("properties", {}).items()
        if key.startswith("target.")
    }
    summary = {
        "name": resource["name"],
        "state": resource["state"],
        "health": resource.get("healthStatus"),
        "targets": targets or None,
    }
    if with_commands:
        summary["commands"] = sorted(resource.get("commands") or {})
    return summary


def main() -> None:
    args = sys.argv[1:]
    if not args:
        print(__doc__, file=sys.stderr)
        sys.exit(1)

    source, *needles = args
    raw = sys.stdin.read() if source == "-" else open(source).read()
    resources = load_resources(raw)

    if needles:
        lowered = [n.lower() for n in needles]
        resources = [
            r for r in resources
            if any(n in r["name"].lower() or n in r.get("displayName", "").lower() for n in lowered)
        ]

    for r in resources:
        print(json.dumps(summarize(r, with_commands=bool(needles))))


if __name__ == "__main__":
    main()
