"""Closed production promotion of the validated Dijon and WinPalme sources."""
import hashlib
import json
import os
from functools import lru_cache
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location("dijon_winpalme_v2", ROOT / "tools/standard-source-policy-v2.py")
v2 = module_from_spec(spec)
spec.loader.exec_module(v2)
require, digest, configuration = v2.require, v2.digest, v2.configuration
assert_retained = v2.assert_retained
OPTION = "standardSources"
MARKER = "dijonWinPalmeRelease"
KIND = "dijon-winpalme-existing-sources-v1"
CONTRACT_SHA = "2ca62c042cfc4b9c16f1f780c25ff224eba9dacf560bb1c4b41717c596c6a232"
CONTRACT = ROOT / ".github/releases/evidence/20261203-dijon-winpalme-production-contract.json"
PREFIX = "projects/livepalmes/locations/europe-west1/functions/"
PERMISSIONS = ["cloudfunctions.functions.sourceCodeGet", "cloudfunctions.functions.sourceCodeSet"]


@lru_cache(maxsize=1)
def contract():
    raw = CONTRACT.read_bytes().replace(b"\r\n", b"\n")
    require(hashlib.sha256(raw).hexdigest() == CONTRACT_SHA, "Contrat Dijon–WinPalme modifié")
    c = json.loads(raw)
    require(c["schema"] == 1 and c["id"] == KIND and c["updateMask"] == ["build_config.source", "labels"]
            and c["resumeAllowed"] is False, "Contrat Dijon–WinPalme incompatible")
    v2.approval(c["approval"])
    return c


def enabled(request):
    return v2.enabled(request) and MARKER in request[OPTION]


def approved(request):
    c = contract()
    keys = {"schema", "candidate", "productionCommit", "productionHosting", "testRun",
            "changes", "excludedBackendReview", "excludedBackendEvidence", OPTION, "freezeTestCandidate"}
    require(set(request) <= keys and request.get("schema") == 1 and request.get("freezeTestCandidate") is True
            and all(request.get(k) == c[k] for k in ("candidate", "productionCommit", "productionHosting", "testRun"))
            and request.get(OPTION) == {"schema": 2, MARKER: CONTRACT_SHA, "functions": c["allowedFunctions"],
                                        "productionRun": c["productionRun"], "approval": c["approval"]},
            "Candidat, référence ou accord Dijon–WinPalme hors contrat")
    return c["allowedFunctions"]


def paths(request, changed, git):
    approved(request)
    c = contract()
    actual = git("diff", "--name-only", "--no-renames", c["productionCommit"], c["candidate"]).splitlines()
    application = sorted(p for p in actual if not p.startswith((".github/", "docs/", "tools/", "tests/")))
    require(sorted(changed) == sorted(actual) and application == c["applicationPaths"],
            "Diff complet Dijon–WinPalme hors contrat")
    v2.source_paths(c["productionCommit"], c["candidate"], actual, git)


def fingerprint_inventory(rows):
    fields = ("name", "state", "updateTime", "revision", "commit")
    return digest([{k: row[k] for k in fields} for row in sorted(rows, key=lambda f: f["name"])])


def validate_manifest(value):
    c = contract()
    require(value["kind"] == KIND and value["selected"] == c["allowedFunctions"]
            and all(value[key] == c[key] for key in ("candidate", "productionRun", "productionCommit",
                                                    "productionHosting", "testRun", "approval", "inventoryCount"))
            and len(value["origins"]) == c["inventoryCount"] and fingerprint_inventory(value["origins"]) == c["originsSha256"]
            and value["configurationChanges"] is value["bindingChanges"] is False
            and value["newFunctions"] == value["deletedFunctions"] == [],
            "Manifeste, sélection ou origines Dijon–WinPalme incompatibles")
    return value


def freeze(request, baseline, functions, selected, precise, conservative, git, changed):
    paths(request, changed, git)
    return validate_manifest(v2.freeze_selected(request, baseline, functions, selected, precise,
                                                conservative, git, changed, approved(request), KIND))


def manifest(directory, request=None):
    root = Path(directory)
    request = request or json.loads((root / "request.json").read_bytes())
    return validate_manifest(v2.read_manifest(root, request, approved(request), KIND))


def guard(directory, after=False):
    root = Path(directory)
    require(not (root / "previous").exists(), "Reprise générique Dijon–WinPalme interdite")
    manifest(root)
    c = contract()
    proof = json.loads((root / "test-proof.json").read_bytes())
    state = proof["state"]
    require(proof["candidate"] == c["candidate"] and state["hosting"]["version"] == c["testHosting"]
            and len(state["functions"]) == c["testInventoryCount"]
            and fingerprint_inventory(state["functions"]) == c["testOriginsSha256"],
            "Preuve TEST commune Dijon–WinPalme incompatible")


def restore_witness(directory, source):
    raise ValueError("Reprise générique Dijon–WinPalme interdite")


def runtime(function):
    name = function["name"].split("/")[-1]
    require(name in contract()["allowedFunctions"] and function["name"] == PREFIX + name
            and function["state"] == "ACTIVE" and function["environment"] == "GEN_2"
            and function["buildConfig"]["runtime"] == "nodejs22"
            and function["buildConfig"]["entryPoint"] == name, "Fonction existante Dijon–WinPalme incompatible : " + name)


def initial(functions, value):
    v2.initial(functions, value, runtime)
    origins = {row["name"]: row["commit"] for row in value["origins"]}
    require(all(f.get("labels", {}).get("livepalmes-commit") == origins[f["name"]] for f in functions),
            "Origine actuelle différente du plan Dijon–WinPalme")


def assert_selected(before, after, candidate):
    v2.assert_selected(before, after, candidate, runtime)


def require_readiness(directory, preparation, readiness):
    root = Path(directory)
    request = json.loads((root / "request.json").read_bytes())
    if not enabled(request):
        return
    value = manifest(root, request)
    require(str(preparation).isdigit() and str(readiness).isdigit() and int(preparation) > 0 and int(readiness) > 0,
            "Préflight et prérequis officiels requis")
    cycle = v2.load("release-cycle.py")
    for kind in ("backend", "hosting"):
        path = root / ("dijon-readiness-" + kind)
        cycle.artifact(int(readiness), "production-prerequisites-" + kind, path,
                       ".github/workflows/livepalmes-production-readiness.yml")
        row = cycle.read(path / f"prerequisites-{kind}.json")
        require(row.get("schema") == 1 and row.get("kind") == kind and row.get("candidate") == value["candidate"]
                and row.get("planRun") == int(preparation) and row.get("ready") is True and row.get("readOnly") is True
                and row.get("missingPermissions") == [], "Prérequis Dijon–WinPalme incompatibles : " + kind)
        if kind == "backend":
            proof = row["standardSources"]
            require(proof["manifestSha256"] == digest(value) and proof["existingSources"] == value["selected"]
                    and proof["retainedFunctions"] == value["inventoryCount"] - len(value["selected"]),
                    "Prérequis backend Dijon–WinPalme hors manifeste")


def state_dispatch(args):
    mode, directory, destination, *outcome = args
    backup, after_file = Path(directory), Path(destination)

    def saved(name):
        return json.loads((backup / name).read_bytes())

    require(json.loads(Path(os.environ["GOOGLE_APPLICATION_CREDENTIALS"]).read_bytes())["project_id"] == "livepalmes",
            "Identité PROD nécessaire")
    value = validate_manifest(saved("standard-source-manifest.json"))
    report = saved("report.json")
    selected = {PREFIX + name for name in value["selected"]}
    require(report["sourcePolicyKind"] == KIND and report["standardSourceManifestSha256"] == digest(value)
            and report["candidate"] == value["candidate"] and len(report["functions"]) == len(selected)
            and {row["name"] for row in report["functions"]} == selected
            and report["newFunctions"] == report["errors"] == [], "Sauvegarde Dijon–WinPalme hors contrat")
    state = v2.load("production-release-state.py")
    if mode in {"hosting-state", "hosting-rollback"} and not outcome:
        if mode == "hosting-rollback":
            require(saved("hosting.json")["version"]["name"] == value["productionHosting"],
                    "Version Hosting de retour différente")
        return state.hosting(backup, after_file, mode == "hosting-rollback")

    before_list = saved("functions.json")
    initial(before_list, value)
    before = {row["name"]: row for row in before_list}
    rows = state.inventory()
    current = {row["name"]: row for row in rows}
    if mode == "check" and outcome in (["success"], ["failure"]):
        errors = []
        try:
            require(len(rows) == len(current), "Inventaire final dupliqué")
            assert_retained(before, current, selected, state)
            for name in sorted(selected):
                assert_selected(before[name], current[name], value["candidate"])
            require(outcome == ["success"], "Publication des sources Dijon–WinPalme non réussie")
        except ValueError as error:
            errors.append(str(error))
        after_file.write_text(json.dumps({"candidate": value["candidate"],
            "functions": [state.identity(row) for row in rows], "errors": errors}), encoding="utf-8")
        require(not errors, "Contrôle final Dijon–WinPalme en échec")
        return

    require(mode in {"validate-rollback", "rollback"} and not outcome
            and os.environ.get("CONFIRM_CODE_ROLLBACK") == "livepalmes"
            and os.environ.get("B_RESTORE_HOSTING") == "true", "Retour coordonné sources et Hosting non confirmé")
    prior = json.loads(after_file.read_bytes())
    expected = {row["name"]: row for row in prior["functions"]}
    require(prior["candidate"] == value["candidate"] and prior["errors"] == []
            and len(rows) == len(current) == len(expected) == len(prior["functions"]) == value["inventoryCount"]
            and current.keys() == expected.keys() == before.keys()
            and all(state.identity(f) == expected[n] for n, f in current.items()), "Dérive avant le retour Dijon–WinPalme")
    assert_retained(before, current, selected, state)
    for name in sorted(selected):
        assert_selected(before[name], current[name], value["candidate"])
    archives, payloads = {}, {}
    for entry in report["sources"]:
        names = {PREFIX + n for n in entry["functions"]}
        require(names and not names.intersection(archives) and names <= selected
                and len(names) == len(entry["functions"]), "Sélection des archives de retour différente")
        raw = (backup / "sources" / (entry["functions"][0] + ".zip")).read_bytes()
        sha = hashlib.sha256(raw).hexdigest()
        require(sha == entry["sha256"] and all(before[n]["buildConfig"]["source"]["storageSource"] == entry["source"]
                                               for n in names), "Archive de retour incompatible")
        archives.update(dict.fromkeys(names, sha))
        payloads[sha] = raw
    require(archives.keys() == selected, "Archives de retour incomplètes")
    if mode == "validate-rollback":
        return
    transport = v2.load("standard-source-publish.py")
    uploads = {sha: transport.upload_source(state, raw) for sha, raw in payloads.items()}
    for name in sorted(selected):
        actual = state.request(state.API + name)
        require(state.identity(actual) == expected[name], "Dérive avant le retour de " + name.split("/")[-1])
        assert_selected(before[name], actual, value["candidate"])
        operation = state.request(state.API + name + "?updateMask=build_config.source,labels", "PATCH", {
            "name": name, "buildConfig": {"source": {"storageSource": uploads[archives[name]]}},
            "labels": before[name]["labels"],
        })
        state.wait_operation(operation)
        restored = state.request(state.API + name)
        assert_selected(before[name], restored, before[name]["labels"]["livepalmes-commit"])
        transport.attest(restored, payloads[archives[name]], state)
    assert_retained(before, {row["name"]: row for row in state.inventory()}, selected, state)


if __name__ == "__main__":
    require(len(sys.argv) == 5 and sys.argv[1] == "readiness", "Commande Dijon–WinPalme inconnue")
    require_readiness(*sys.argv[2:])
