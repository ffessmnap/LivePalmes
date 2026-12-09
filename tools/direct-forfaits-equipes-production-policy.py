"""Immutable production contract for Direct PDF withdrawals and confirmed teams."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location("closed_source_policy", ROOT / "tools/closed-source-production-policy.py")
shared = module_from_spec(spec)
spec.loader.exec_module(shared)

MARKER = "directForfaitsEquipesRelease"
KIND = "direct-forfaits-equipes-existing-sources-v1"
CONTRACT_SHA = "069ca27a6dbe5e15e2034c3c1890a5bdfb1ab7d404e259f1273f53ecfe01cf15"
policy = shared.ClosedSourcePolicy(
    ROOT / ".github/releases/evidence/20261209-direct-forfaits-equipes-production-contract.json",
    CONTRACT_SHA,
    MARKER,
    KIND,
    "Forfaits PDF et équipes engagées",
)


if __name__ == "__main__":
    shared.require(len(sys.argv) == 5 and sys.argv[1] == "readiness", "Commande inconnue")
    policy.require_readiness(*sys.argv[2:])
