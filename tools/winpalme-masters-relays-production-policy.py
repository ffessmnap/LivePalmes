"""Immutable production contract for WinPalme Masters relay categories."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location("closed_source_policy", ROOT / "tools/closed-source-production-policy.py")
shared = module_from_spec(spec)
spec.loader.exec_module(shared)

MARKER = "winpalmeMastersRelaysRelease"
KIND = "winpalme-masters-relays-existing-sources-v1"
CONTRACT_SHA = "7d5508a7c46c3a5e7cf1ec58a13d6eab0f21b441bb0fbef042db849b8862d90f"
policy = shared.ClosedSourcePolicy(
    ROOT / ".github/releases/evidence/20261204-winpalme-masters-relays-production-contract.json",
    CONTRACT_SHA,
    MARKER,
    KIND,
    "Relais Masters WinPalme",
)


if __name__ == "__main__":
    shared.require(len(sys.argv) == 5 and sys.argv[1] == "readiness", "Commande inconnue")
    policy.require_readiness(*sys.argv[2:])
