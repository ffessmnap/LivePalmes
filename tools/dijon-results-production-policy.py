"""Immutable production contract for the Dijon Clubs and Masters results import."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location("closed_source_policy", ROOT / "tools/closed-source-production-policy.py")
shared = module_from_spec(spec)
spec.loader.exec_module(shared)

MARKER = "dijonResultsRelease"
KIND = "dijon-results-existing-sources-v1"
CONTRACT_SHA = "b894320c237c4a45dd3d50e07d73ed8b57cd93ff979752cc7a2eca3865d8afa8"
policy = shared.ClosedSourcePolicy(
    ROOT / ".github/releases/evidence/20261213-dijon-results-production-contract.json",
    CONTRACT_SHA,
    MARKER,
    KIND,
    "Résultats Dijon Clubs et Clubs Masters",
)


if __name__ == "__main__":
    shared.require(len(sys.argv) == 5 and sys.argv[1] == "readiness", "Commande inconnue")
    policy.require_readiness(*sys.argv[2:])
