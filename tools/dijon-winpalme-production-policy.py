"""Immutable production contract for Dijon and WinPalme."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location("closed_source_policy", ROOT / "tools/closed-source-production-policy.py")
shared = module_from_spec(spec)
spec.loader.exec_module(shared)

MARKER = "dijonWinPalmeRelease"
KIND = "dijon-winpalme-existing-sources-v1"
CONTRACT_SHA = "2ca62c042cfc4b9c16f1f780c25ff224eba9dacf560bb1c4b41717c596c6a232"
PREFIX = shared.PREFIX
policy = shared.ClosedSourcePolicy(ROOT / ".github/releases/evidence/20261203-dijon-winpalme-production-contract.json", CONTRACT_SHA, MARKER, KIND, "Dijon–WinPalme")


if __name__ == "__main__":
    shared.require(len(sys.argv) == 5 and sys.argv[1] == "readiness", "Commande inconnue")
    policy.require_readiness(*sys.argv[2:])
