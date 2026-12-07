"""Publish the validated common release with one narrowly scoped binding change."""
from copy import deepcopy
from functools import cached_property
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location("closed_source_policy", ROOT / "tools/closed-source-production-policy.py")
shared = module_from_spec(spec)
spec.loader.exec_module(shared)

MARKER = "decisionRecapRelease"
KIND = "decision-recap-existing-sources-v1"
CONTRACT_SHA = "ca2e3782078efccc778d9d1cae8b97208f0f215b5d864126b95e74ec4c3a7e24"
TARGET = "resolveEngagementSwimmerChangeRequest"
REFERENCE = "processNapNotificationTask"
NAP = "LIVEPALMES_NAP_PASSWORD"
SMTP = {
    "LIVEPALMES_MAIL_FROM", "LIVEPALMES_SMTP_HOST", "LIVEPALMES_SMTP_PASS",
    "LIVEPALMES_SMTP_PORT", "LIVEPALMES_SMTP_SECURE", "LIVEPALMES_SMTP_USER",
}


def existing_bindings(service):
    rows = service.get("secretEnvironmentVariables", [])
    by_key = {row["key"]: row for row in rows}
    shared.require(len(rows) == len(by_key) and all(
        row.get("secret") == key and str(row.get("projectId")) in {"livepalmes", "718081132564"}
        and re.fullmatch(r"latest|[1-9][0-9]*", str(row.get("version")))
        for key, row in by_key.items()), "Références de liaisons PROD ambiguës ou externes")
    return by_key


class DecisionRecapPolicy(shared.ClosedSourcePolicy):
    binding_changes = True
    update_mask = (*shared.ClosedSourcePolicy.update_mask, "service_config.secret_environment_variables")

    @cached_property
    def contract(self):
        value = super().contract
        shared.require(value["bindingTarget"] == TARGET and value["bindingReference"] == REFERENCE
                       and value["bindingKeys"] == sorted(SMTP)
                       and {TARGET, REFERENCE} <= set(value["allowedFunctions"]),
                       "Périmètre des liaisons du contrat invalide")
        return value

    @staticmethod
    def check_source_paths(production, candidate, paths, git):
        # The complete candidate and application diff are pinned by the contract.
        # The reviewed resolver declaration is the only protected blob allowed to differ.
        shared.require("functions/index.js" in paths, "Déclaration du résolveur absente")
        for name in set(shared.v2.legacy.PROTECTED) - {"functions/index.js"}:
            shared.require(git("rev-parse", production + ":" + name) == git("rev-parse", candidate + ":" + name),
                           "Configuration ou dépendance hors contrat : " + name)

    def expected_after(self, before):
        resolver = deepcopy(before[shared.PREFIX + TARGET])
        target = resolver["serviceConfig"]
        donor = before[shared.PREFIX + REFERENCE]["serviceConfig"]
        reference = existing_bindings(donor)
        kept = existing_bindings(target)
        shared.require(target.get("serviceAccountEmail") and target["serviceAccountEmail"] == donor.get("serviceAccountEmail")
                       and not target.get("secretVolumes") and set(kept) == {NAP} and SMTP <= reference.keys()
                       and not SMTP.intersection(target.get("environmentVariables", {})),
                       "Compte runtime ou liaisons initiales du résolveur hors contrat")
        target["secretEnvironmentVariables"] = [kept[NAP], *(deepcopy(reference[key]) for key in sorted(SMTP))]
        return {**before, resolver["name"]: resolver}

    def initial(self, functions, value):
        super().initial(functions, value)
        self.expected_after({row["name"]: row for row in functions})

    def add_bindings_to_patch(self, body, mask, desired):
        if body["name"] != shared.PREFIX + TARGET:
            return mask
        shared.require(desired["name"] == body["name"] and mask == "build_config.source,labels"
                       and "serviceConfig" not in body, "PATCH du résolveur hors contrat")
        bindings = existing_bindings(desired["serviceConfig"])
        shared.require(set(bindings) in ({NAP}, {NAP} | SMTP), "Liaisons du résolveur hors contrat")
        body["serviceConfig"] = {"secretEnvironmentVariables": list(bindings.values())}
        return ",".join(self.update_mask)

    def binding_receipt(self):
        return {"decisionRecapBindings": {"target": TARGET, "reference": REFERENCE, "addedKeys": sorted(SMTP),
                                         "napBindingPreserved": True, "otherConfigurationsUnchanged": True}}


policy = DecisionRecapPolicy(
    ROOT / ".github/releases/evidence/20261207-decision-recap-production-contract.json",
    CONTRACT_SHA, MARKER, KIND, "Confirmations, récapitulatifs et Direct",
)


if __name__ == "__main__":
    shared.require(len(sys.argv) == 5 and sys.argv[1] == "readiness", "Commande inconnue")
    policy.require_readiness(*sys.argv[2:])
