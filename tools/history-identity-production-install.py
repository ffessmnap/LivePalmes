"""Closed first publication of the standalone history identities callable."""

import hashlib
import importlib.util
from functools import lru_cache
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
CONTRACT = ROOT / ".github/releases/evidence/20261201-history-identity-install.json"
CONTRACT_SHA = "7a7d61892abda5cb83e8adcd7d08ba8e11ec120c8f79cda1a6c026f5f98ed608"
PRODUCTION = ".github/workflows/livepalmes-production-release.yml"
PREFIX = "projects/livepalmes/locations/europe-west1/functions/"
FUNCTION = "manageNapHistoryIdentity"
DONOR = PREFIX + "getNapPerformanceAdministration"
PROJECT_PERMISSIONS = (
    "cloudfunctions.functions.create", "cloudfunctions.functions.setIamPolicy",
    "cloudfunctions.functions.get", "cloudfunctions.functions.list", "cloudfunctions.operations.get",
    "cloudfunctions.functions.sourceCodeGet", "cloudfunctions.functions.sourceCodeSet",
    "run.services.getIamPolicy", "run.services.setIamPolicy",
)
SHA256 = re.compile("[0-9a-f]{64}")


@lru_cache(maxsize=12)
def load(filename):
    spec = importlib.util.spec_from_file_location(filename, ROOT / "tools" / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def require(condition, detail):
    if not condition:
        raise ValueError(detail)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def contract():
    content = CONTRACT.read_bytes().replace(b"\r\n", b"\n")
    require(sha(content) == CONTRACT_SHA, "Contrat de création différent")
    return json.loads(content)


def request_for(c):
    return {k: c[k] for k in ("candidate", "productionCommit", "productionHosting", "testRun")} | {
        "schema": 1, "historyIdentityInstall": CONTRACT_SHA
    }


def rows(items, count):
    indexed = {f["name"]: f for f in items}
    require(len(indexed) == len(items) == count and all(
        r["name"].startswith(PREFIX) and r["state"] == "ACTIVE" and r["revision"] and r["updateTime"]
        for r in indexed.values()), "Inventaire de révisions invalide")
    return indexed


def prior(cycle, directory):
    c = contract()
    before = cycle.read(directory / "initial-plan/request.json")
    after = cycle.read(directory / "initial-after/production-after.json")
    hosting = cycle.read(directory / "initial-hosting/production-hosting-after.json")
    require(before["candidate"] == after["candidate"] == c["productionCommit"]
            and after["errors"] == [] and hosting["version"] == c["productionHosting"],
            "Reçu initial PROD hors contrat")
    require(cycle.read(directory / "initial-plan/selection.json") == [], "La référence doit être Hosting seul")
    previous = rows(cycle.read(directory / "initial-plan/prod-before.json")["functions"], c["inventoryCount"])
    functions = rows(after["functions"], c["inventoryCount"])
    require(previous.keys() == functions.keys() and PREFIX + FUNCTION not in functions and DONOR in functions
            and all(row == {k: previous[name][k] for k in ("name", "state", "updateTime", "revision")}
                    and re.fullmatch("[0-9a-f]{40}", previous[name]["commit"] or "")
                    for name, row in functions.items()), "Révisions PROD initiales incohérentes")
    return {"functions": previous, "hosting": hosting | {
        "message": f"LivePalmes {c['productionCommit']} run {c['productionRun']}"
    }}


def initial_artifacts(cycle, directory):
    c = contract()
    for name, folder in (("release-plan", "initial-plan"), ("production-after", "initial-after"),
                         ("production-hosting-after", "initial-hosting")):
        cycle.artifact(c["productionRun"], name, directory / folder, PRODUCTION)
    return prior(cycle, directory)


def pack(candidate, directory, cycle):
    stage = directory / "staging"
    subprocess.run(["node", str(candidate / "tools/prepare-history-identity-production.js"),
                    str(candidate), str(stage), "false"], cwd=candidate, check=True,
                   env={**os.environ, "TARGET_FIREBASE_PROJECT": "livepalmes"})
    require((stage / "selector.txt").read_text(encoding="utf-8").splitlines() == ["functions:" + FUNCTION],
            "Le paquet ne sélectionne pas exclusivement le service des identités")
    source = stage / "functions"
    env = (source / ".env.livepalmes").read_text(encoding="utf-8").splitlines()
    require(env == ["LIVEPALMES_ENFORCE_APP_CHECK=false", "LIVEPALMES_HISTORY_IDENTITY_WRITES=false"]
            and not (source / "backend-index.js").exists(), "Paquet hors mode aperçu")
    target = directory / "source.zip"
    with ZipFile(target, "x", ZIP_DEFLATED) as archive:
        for path in sorted(source.rglob("*")):
            require(not path.is_symlink(), "Lien interdit dans le paquet")
            if path.is_file():
                relative = path.relative_to(source).as_posix()
                require(relative == ".env.livepalmes" or all(not p.startswith(".") for p in path.relative_to(source).parts),
                        "Fichier privé inattendu dans le paquet")
                archive.writestr(ZipInfo(relative), path.read_bytes(), compress_type=ZIP_DEFLATED)
    cycle.write(directory / "package-receipt.json", {"candidate": contract()["candidate"],
                "sourceSha256": sha(target.read_bytes()), "historyWrites": False, "function": FUNCTION})


def prepare(candidate, directory, cycle):
    c = contract()
    require(cycle.latest_run("livepalmes-production-release.yml", skip=int(os.environ["GITHUB_RUN_ID"])) == c["productionRun"],
            "Dernière publication PROD différente du contrat")
    require(subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=candidate, text=True).strip() == c["candidate"]
            and not subprocess.check_output(["git", "status", "--porcelain"], cwd=candidate),
            "Checkout du candidat différent ou modifié")
    ci = cycle.gh(f"repos/ffessmnap/LivePalmes/actions/runs/{c['candidateCi']}")
    require(ci["head_sha"] == c["candidate"] and ci["head_branch"] == "main" and ci["run_attempt"] == 1
            and ci["conclusion"] == "success" and ci["path"] == ".github/workflows/livepalmes-verification-preview.yml",
            "CI du paquet exact absente")
    require(cycle.latest_run("livepalmes-test-common.yml") == c["testRun"], "Dernier TEST commun différent du contrat")
    test = directory / "test"
    cycle.artifact(c["testRun"], "test-proof", test, ".github/workflows/livepalmes-test-common.yml")
    evidence = cycle.read(test / "test-proof.json")
    require(cycle.reusable_verification(evidence, c["testCandidate"])
            and evidence["candidate"] == c["testCandidate"]
            and sum(f["state"] == "ACTIVE" and f["name"].endswith("/" + FUNCTION)
                    for f in evidence["state"]["functions"]) == 1, "Preuve TEST incompatible")
    changed = cycle.git("diff", "--name-only", c["testCandidate"], c["candidate"]).splitlines()
    require([p for p in changed if not p.startswith(("docs/", "tests/", "tools/"))] ==
            ["functions/nap-history-identity-production.js"], "Écart applicatif au-delà de l'entrée PROD")
    before = initial_artifacts(cycle, directory)
    for kind in ("backend", "hosting"):
        dest = directory / ("discovery-" + kind)
        cycle.artifact(c["discoveryRun"], "production-discovery-" + kind, dest,
                       ".github/workflows/livepalmes-production-readiness.yml")
        report = cycle.read(dest / f"production-discovery-{kind}.json")
        require(report["candidate"] == c["discoveryCandidate"] and report["run"] == c["discoveryRun"]
                and report["kind"] == kind and report["readOnly"] and report["discoveryComplete"]
                and report["missingPermissions"] == [], "Prérequis de découverte incomplets")
        if kind == "backend":
            install = report["historyIdentityInstall"]
            require(install["function"] == PREFIX + FUNCTION and install["alreadyPresent"] is False
                    and install["runtimeReference"] == DONOR and install["canUseRuntime"]
                    and {"run.services.getIamPolicy", "run.services.setIamPolicy"} <= set(report["requiredPermissions"]),
                    "Droits du nouveau service non prouvés")
            require(rows(report["functions"], c["inventoryCount"]) == before["functions"],
                    "Origines PROD différentes dans la découverte")
        else:
            require(report["hosting"]["name"] == before["hosting"]["name"]
                    and report["hosting"]["version"]["name"] == before["hosting"]["version"],
                    "Hosting différent dans la découverte")
    cycle.write(directory / "request.json", request_for(c))
    cycle.write(directory / "prod-before.json", {"hosting": before["hosting"], "functions": list(before["functions"].values())})
    cycle.write(directory / "selection.json", [FUNCTION])
    pack(candidate, directory, cycle)


def verify_delta(before, after, new_name, count):
    expected = rows(before, count)
    observed = rows(after, count + 1)
    require(new_name not in expected and observed.keys() == expected.keys() | {new_name}
            and all(observed[name] == value for name, value in expected.items()),
            "Le résultat change des révisions existantes")
    return observed[new_name]


def qualify(directory, live, inventory, backup=None):
    cycle = load("release-cycle.py")
    state = load("production-release-state.py")
    c = contract()
    expected = cycle.read(directory / "prod-before.json")
    require(cycle.read(directory / "request.json") == request_for(c)
            and expected["hosting"] == live["hosting"]
            and rows(expected["functions"], c["inventoryCount"]) == rows(live["functions"], c["inventoryCount"]),
            "Dérive PROD avant écriture")
    current = {item["name"]: item for item in inventory}
    require(len(current) == len(inventory) == c["inventoryCount"] and set(current) ==
            set(rows(expected["functions"], c["inventoryCount"])), "Inventaire complet différent")
    for item in expected["functions"]:
        require(state.identity(current[item["name"]]) == {k: item[k] for k in ("name", "revision", "updateTime", "state")}
                and current[item["name"]].get("labels", {}).get("livepalmes-commit") == item["commit"],
                "Identité de fonction modifiée")
    if backup is not None:
        original = {f["name"]: f for f in cycle.read(backup / "functions.json")}
        require(original.keys() == current.keys() and all(
            configuration(original[n]) == configuration(current[n]) for n in current),
            "Configuration modifiée depuis la sauvegarde")
    donor = current[DONOR]
    binding = [s for s in donor["serviceConfig"].get("secretEnvironmentVariables", [])
               if s.get("key") == "LIVEPALMES_NAP_PASSWORD"]
    discovery = cycle.read(directory / "discovery-backend/production-discovery-backend.json")
    account = discovery["historyIdentityInstall"]["runtimeAccount"]
    require(donor["buildConfig"]["runtime"] == "nodejs22"
            and donor["serviceConfig"]["serviceAccountEmail"] == account
            and len(binding) == 1 and binding[0]["secret"] == "LIVEPALMES_NAP_PASSWORD",
            "Identité d'exécution ou liaison NAP différente")
    return account, binding[0], current


def configuration(function):
    policy = load("standard-source-policy.py")
    return policy.configuration(function) | {"labels": function.get("labels", {}),
                                            "source": function["buildConfig"].get("source")}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def google(url, body=None):
    parsed = urllib.parse.urlsplit(url)
    require(parsed.scheme == "https" and parsed.hostname in {"run.googleapis.com", "cloudresourcemanager.googleapis.com"},
            "API de qualification hors contrat")
    token = subprocess.check_output(["gcloud", "auth", "application-default", "print-access-token"],
                                    text=True, stderr=subprocess.DEVNULL).strip()
    request = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(),
                                    headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=30) as response:
        return json.load(response)


def verify_permissions():
    observed = google("https://cloudresourcemanager.googleapis.com/v1/projects/livepalmes:testIamPermissions",
                      {"permissions": list(PROJECT_PERMISSIONS)})
    require(set(PROJECT_PERMISSIONS) <= set(observed["permissions"]), "Permissions d'installation ou d'attestation absentes")


def install(plan, backup, directory, cycle):
    c = contract()
    state = load("production-release-state.py")
    verify_permissions()
    original_backup = cycle.read(backup / "report.json")
    require(original_backup["candidate"] == c["candidate"] and
            original_backup["errors"] == original_backup["functions"] == original_backup["newFunctions"] == [],
            "Sauvegarde initiale non conforme")
    backup_link = cycle.read(plan / f"code-backup-link-{os.environ['GITHUB_RUN_ID']}.json")
    require(backup_link["candidate"] == c["candidate"] and backup_link["type"] == "original",
            "Preuve de sauvegarde rechiffrée hors candidat")
    original_hosting = cycle.read(backup / "hosting.json")
    require(original_hosting["name"] == cycle.read(plan / "prod-before.json")["hosting"]["name"]
            and original_hosting["version"]["name"] == c["productionHosting"], "Hosting hors sauvegarde")
    account, binding, before = qualify(plan, cycle.snapshot("livepalmes"), state.inventory(), backup)
    receipt = cycle.read(plan / "package-receipt.json")
    source = (plan / "source.zip").read_bytes()
    require(receipt == {"candidate": c["candidate"], "function": FUNCTION,
                        "sourceSha256": sha(source), "historyWrites": False}, "Archive hors préflight")
    endpoint = state.API + "projects/livepalmes/locations/europe-west1/functions"
    upload = state.request(endpoint + ":generateUploadUrl", "POST", {})
    url = urllib.parse.urlsplit(upload["uploadUrl"])
    require(url.scheme == "https" and (url.hostname == "storage.googleapis.com" or
                                      (url.hostname or "").endswith(".storage.googleapis.com")), "Hôte d'archive interdit")
    with urllib.request.build_opener(NoRedirect()).open(urllib.request.Request(upload["uploadUrl"], data=source,
            method="PUT", headers={"Content-Type": "application/zip"}), timeout=120):
        pass
    environment = {"LIVEPALMES_HISTORY_IDENTITY_WRITES": "false", "LIVEPALMES_ENFORCE_APP_CHECK": "false",
                   "GCLOUD_PROJECT": "livepalmes", "FIREBASE_CONFIG": '{"projectId":"livepalmes"}'}
    build = {"runtime": "nodejs22", "entryPoint": FUNCTION, "source": {"storageSource": upload["storageSource"]}}
    service = {"serviceAccountEmail": account, "secretEnvironmentVariables": [binding],
               "environmentVariables": environment, "timeoutSeconds": 90, "maxInstanceRequestConcurrency": 2,
               "maxInstanceCount": 1, "availableMemory": "256Mi", "availableCpu": "1", "ingressSettings": "ALLOW_ALL"}
    state.wait_operation(state.request(endpoint + "?functionId=" + FUNCTION, "POST", {
        "name": PREFIX + FUNCTION, "environment": "GEN_2", "buildConfig": build, "serviceConfig": service,
        "labels": {"livepalmes-commit": c["candidate"]},
    }))
    target = state.request(state.API + PREFIX + FUNCTION)
    cycle.write(directory / "history-identity-stage.json", {"candidate": c["candidate"], "contractSha256": CONTRACT_SHA,
                "run": int(os.environ["GITHUB_RUN_ID"]), "target": state.identity(target), "stage": "created-private"})
    require(target["name"] == PREFIX + FUNCTION and target["state"] == "ACTIVE"
            and target["environment"] == "GEN_2" and not target.get("eventTrigger")
            and target["labels"]["livepalmes-commit"] == c["candidate"]
            and all(target["buildConfig"].get(k) == build[k] for k in ("runtime", "entryPoint"))
            and all(target["serviceConfig"].get(k) == service[k] for k in ("serviceAccountEmail",
                "secretEnvironmentVariables", "timeoutSeconds", "maxInstanceRequestConcurrency", "maxInstanceCount",
                "ingressSettings"))
            and all(target["serviceConfig"]["environmentVariables"].get(k) == v for k, v in environment.items())
            and not target["serviceConfig"].get("secretVolumes")
            and not target["serviceConfig"].get("vpcConnector")
            and not target["serviceConfig"].get("directVpcNetworkInterface"), "Service créé hors contrat")
    attestation = load("standard-source-publish.py").attest(target, source, state)
    service_name = target["serviceConfig"]["service"]
    require(re.fullmatch(r"projects/(?:livepalmes|718081132564)/locations/europe-west1/services/managenaphistoryidentity",
                         service_name), "Service Cloud Run différent de la fonction approuvée")
    policy_url = "https://run.googleapis.com/v2/" + service_name
    policy_before = google(policy_url + ":getIamPolicy")
    require(not policy_before.get("bindings") and policy_before.get("etag"), "Liaison initiale du service inattendue")
    new_binding = {"role": "roles/run.invoker", "members": ["allUsers"]}
    google(policy_url + ":setIamPolicy", {"policy": {**policy_before, "bindings": [new_binding]},
                                          "updateMask": "bindings,etag"})
    require(google(policy_url + ":getIamPolicy").get("bindings") == [new_binding], "Droit HTTPS différent")
    cycle.write(directory / "history-identity-stage.json", {"candidate": c["candidate"], "contractSha256": CONTRACT_SHA,
                "run": int(os.environ["GITHUB_RUN_ID"]), "target": state.identity(target), "stage": "invocation-bound"})
    request = urllib.request.Request("https://europe-west1-livepalmes.cloudfunctions.net/" + FUNCTION,
                                     data=b'{"data":{"operation":"search","type":"history","query":""}}',
                                     headers={"Content-Type": "application/json"})
    try:
        urllib.request.build_opener(NoRedirect()).open(request, timeout=30)
        require(False, "Requête sans session acceptée")
    except urllib.error.HTTPError as error:
        require(error.code == 401 and json.loads(error.read(4096)).get("error", {}).get("status") == "UNAUTHENTICATED",
                "Refus Firebase Auth sans session non confirmé")
    last = cycle.snapshot("livepalmes")
    expected = cycle.read(plan / "prod-before.json")
    new = verify_delta(expected["functions"], last["functions"], PREFIX + FUNCTION, c["inventoryCount"])
    require(last["hosting"] == expected["hosting"] and new["commit"] == c["candidate"]
            and {k: new[k] for k in ("name", "revision", "updateTime", "state")} == attestation["identity"],
            "Hosting ou identité du service différents")
    fresh = {f["name"]: f for f in state.inventory()}
    require(fresh.keys() == before.keys() | {PREFIX + FUNCTION} and all(
            configuration(fresh[n]) == configuration(v) and state.identity(fresh[n]) == state.identity(v)
            for n, v in before.items()), "Configuration d'une fonction existante modifiée")
    cycle.write(directory / "production-after.json", {"candidate": c["candidate"], "functions": last["functions"], "errors": []})
    cycle.write(directory / "production-hosting-after.json", expected["hosting"])
    cycle.write(directory / "history-identity-install.json", {"schema": 1, "contractSha256": CONTRACT_SHA,
                "run": int(os.environ["GITHUB_RUN_ID"]), "previousRun": c["productionRun"], "new": new,
                "previousCount": c["inventoryCount"], "hosting": last["hosting"], "backup": backup_link,
                "archive": attestation, "writesEnabled": False, "anonymousRejected": True, "applicationWrites": 0})


def preserved_reference(cycle, root, run_id):
    c = contract()
    plan = root / "production-plan"
    require(cycle.read(plan / "request.json") == request_for(c)
            and cycle.read(plan / "selection.json") == [FUNCTION], "Installation des identités hors contrat")
    output = root / "history-identity-install"
    cycle.artifact(run_id, "production-history-identity-install", output, PRODUCTION)
    receipt = cycle.read(output / "history-identity-install.json")
    original = cycle.read(plan / "prod-before.json")
    require(original["hosting"]["version"] == c["productionHosting"]
            and original["hosting"]["message"] == f"LivePalmes {c['productionCommit']} run {c['productionRun']}",
            "Origine Hosting conservée incorrecte")
    after = cycle.read(root / "production-state/production-after.json")
    hosting = cycle.read(root / "production-hosting/production-hosting-after.json")
    new = verify_delta(original["functions"], after["functions"], PREFIX + FUNCTION, c["inventoryCount"])
    require(after["candidate"] == c["candidate"] and after["errors"] == []
            and receipt["schema"] == 1 and receipt["contractSha256"] == CONTRACT_SHA
            and receipt["run"] == run_id and receipt["previousRun"] == c["productionRun"]
            and receipt["previousCount"] == c["inventoryCount"] and receipt["new"] == new
            and new["commit"] == c["candidate"] and receipt["anonymousRejected"] is True
            and receipt["writesEnabled"] is False and receipt["applicationWrites"] == 0
            and receipt["archive"]["allPathsAndFileBytesIdentical"] is True
            and receipt["archive"]["generationReadAndReferencesRechecked"] is True
            and receipt["archive"]["identity"] == {k: new[k] for k in ("name", "revision", "updateTime", "state")}
            and receipt["backup"] == cycle.read(plan / f"code-backup-link-{run_id}.json")
            and receipt["backup"]["producerRun"] == run_id and receipt["backup"]["type"] == "original"
            and SHA256.fullmatch(receipt["backup"]["ciphertextSha256"])
            and receipt["hosting"] == hosting == original["hosting"], "Reçu d'installation incomplet ou incompatible")
    cycle.write(root / "baseline.json", {"productionRun": run_id, "productionCommit": c["productionCommit"],
                "source": "verified-publication-artifacts"})
    return {"hosting": hosting, "functions": sorted(after["functions"], key=lambda f: f["name"])}


def main():
    cycle = load("release-cycle.py")
    mode, *args = sys.argv[1:]
    require(os.environ["GITHUB_REPOSITORY"] == "ffessmnap/LivePalmes"
            and os.environ["GITHUB_WORKFLOW_REF"] == "ffessmnap/LivePalmes/" + PRODUCTION + "@refs/heads/main"
            and os.environ["GITHUB_RUN_ATTEMPT"] == "1"
            and os.environ.get("HISTORY_IDENTITY_INSTALL") == "true", "Contexte d'installation non autorisé")
    if mode == "prepare":
        candidate, directory = map(Path, args)
        prepare(candidate, directory, cycle)
    elif mode == "check":
        plan, = map(Path, args)
        state = load("production-release-state.py")
        verify_permissions()
        qualify(plan, cycle.snapshot("livepalmes"), state.inventory())
    elif mode == "install":
        plan, backup, directory = map(Path, args)
        install(plan, backup, directory, cycle)
    else:
        require(False, "Mode inconnu")


if __name__ == "__main__":
    main()
