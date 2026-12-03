"""Immutable production contract for the WinPalme ZIP timing choice."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location("closed_source_policy", ROOT / "tools/closed-source-production-policy.py")
shared = module_from_spec(spec)
spec.loader.exec_module(shared)

MARKER = "importTimingRelease"
KIND = "import-timing-existing-sources-v1"
CONTRACT_SHA = "03f5cd1bff7ab8db9ba2b77717826fc8c249c2719c6c13ac846712b8b5700815"
policy = shared.ClosedSourcePolicy(ROOT / ".github/releases/evidence/20261203-import-timing-production-contract.json", CONTRACT_SHA, MARKER, KIND, "chronométrage ZIP")


if __name__ == "__main__":
    shared.require(len(sys.argv) == 5 and sys.argv[1] == "readiness", "Commande inconnue")
    policy.require_readiness(*sys.argv[2:])
