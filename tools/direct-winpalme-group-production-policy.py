"""Immutable production contract for the grouped Direct and WinPalme delivery."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location("closed_source_policy", ROOT / "tools/closed-source-production-policy.py")
shared = module_from_spec(spec)
spec.loader.exec_module(shared)

MARKER = "directWinPalmeGroupRelease"
KIND = "direct-winpalme-group-existing-sources-v1"
CONTRACT_SHA = "445fa3f4f89bf08b3f7e6cb44c078a86a631779e720535d052580d0e8bc8b01b"
policy = shared.ClosedSourcePolicy(ROOT / ".github/releases/evidence/20261204-direct-winpalme-group-production-contract.json", CONTRACT_SHA, MARKER, KIND, "Direct–WinPalme groupé")


if __name__ == "__main__":
    shared.require(len(sys.argv) == 5 and sys.argv[1] == "readiness", "Commande inconnue")
    policy.require_readiness(*sys.argv[2:])
