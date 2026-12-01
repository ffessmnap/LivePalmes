"""Qualify and activate writes on the already installed national history service."""

from copy import deepcopy
from pathlib import Path
import importlib.util
import json
import os
import re
import sys
import urllib.error
import urllib.request

SPEC = importlib.util.spec_from_file_location("history_install", Path(__file__).with_name("history-identity-production-install.py"))
install = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(install)
require = install.require
FUNCTION = install.FUNCTION
TARGET = install.PREFIX + FUNCTION
FLAG = "LIVEPALMES_HISTORY_IDENTITY_WRITES"
INSTALL_RUN = 46672462483
STOPPED_PREFLIGHT_RUN = 46684429914
STOPPED_PREFLIGHT_HEAD = "d06689930d3534c58a302325261b280b9c02c3d3"
TEST_WORKFLOW = ".github/workflows/livepalmes-test-common.yml"
APPROVAL = {
    "threadId": "01a131b4-e6a6-73e2-bbea-b53cc3f4cb6d",
    "messageId": "01a2323b-83ba-7db3-a8aa-db77eeae132d",
    "text": "Non je veux que tout sois activé.",
}
UI = {
    "assets/livepalmes-environment.js": "2ddb7fa42899b2778cb490d0bab9d47011e65c6b",
    "portail.html": "fd1f183d9647d4ccd67a7ce11705c8e53abaf4b3",
}


def request_for(candidate, test_run):
    contract = install.contract()
    return {"schema": 1, "candidate": candidate, "testRun": test_run,
            "productionCommit": contract["productionCommit"], "productionHosting": contract["productionHosting"],
            "historyIdentityActivation": {"service": TARGET, "previousRun": INSTALL_RUN,
                                          "from": "false", "to": "true", "approval": APPROVAL}}


def verify_test(cycle, candidate, test_run, plan):
    require(cycle.latest_run("livepalmes-test-common.yml") == test_run, "Preuve TEST remplacée")
    test = plan / "test"
    info = cycle.artifact(test_run, "test-proof", test, TEST_WORKFLOW)
    proof = cycle.read(test / "test-proof.json")
    contract = install.contract()
    require(info["head_sha"] == candidate and cycle.reusable_verification(proof, candidate)
            and sum(f["state"] == "ACTIVE" and f["name"].endswith("/" + FUNCTION)
                    for f in proof["state"]["functions"]) == 1, "TEST commun du candidat exact non prouvé")
    cycle.git("merge-base", "--is-ancestor", candidate, os.environ["GITHUB_SHA"])
    changed = cycle.git("diff", "--name-only", "--no-renames", contract["candidate"], candidate).splitlines()
    require({p for p in changed if not p.startswith((".github/", "docs/", "tools/", "tests/"))} == UI.keys()
            and all(cycle.git("rev-parse", candidate + ":" + path) == blob for path, blob in UI.items())
            and cycle.history_identity_fingerprint(candidate) == cycle.history_identity_fingerprint(contract["candidate"]),
            "Interface ou archive de la fonction hors périmètre")


def require_previous_install(cycle, run):
    previous = cycle.latest_run_info("livepalmes-production-release.yml", skip=run)
    if previous["id"] == INSTALL_RUN:
        require(previous["conclusion"] == "success", "Installation de référence non réussie")
        return
    require(previous["id"] == STOPPED_PREFLIGHT_RUN and previous["head_sha"] == STOPPED_PREFLIGHT_HEAD
            and previous["status"] == "completed" and previous["conclusion"] == "failure"
            and previous["run_attempt"] == 1 and previous["path"] == install.PRODUCTION,
            "Référence PROD différente de l'installation en aperçu")
    api = f"repos/ffessmnap/LivePalmes/actions/runs/{STOPPED_PREFLIGHT_RUN}"
    jobs = cycle.gh(api + "/attempts/1/jobs?per_page=100")
    observed = jobs["jobs"]
    failure = [job for job in observed if job["name"] == "history_identity_preflight"]
    require(jobs["total_count"] == len(observed) == 8 and len(failure) == 1
            and failure[0]["conclusion"] == "failure"
            and any(step["name"] == "Authentifier le candidat TEST national et l'installation en aperçu"
                    and step["conclusion"] == "failure" for step in failure[0]["steps"])
            and any(job["name"] == "history_identity_install" for job in observed)
            and all(job["conclusion"] == "skipped" and not job["steps"] for job in observed if job not in failure)
            and cycle.gh(api + "/artifacts?per_page=1")["total_count"] == 0,
            "L'arrêt de préflight sans accès PROD n'est pas prouvé")
    runs = cycle.gh("repos/ffessmnap/LivePalmes/actions/workflows/livepalmes-production-release.yml"
                    "/runs?branch=main&event=workflow_dispatch&per_page=5")["workflow_runs"]
    require([item["id"] for item in runs[:3]] == [run, STOPPED_PREFLIGHT_RUN, INSTALL_RUN]
            and runs[2]["status"] == "completed" and runs[2]["conclusion"] == "success",
            "Installation de référence non confirmée")


def prepare(cycle, candidate, test_run, plan):
    require_previous_install(cycle, int(os.environ["GITHUB_RUN_ID"]))
    verify_test(cycle, candidate, test_run, plan)
    baseline = plan / "baseline"
    for artifact, folder in (("release-plan", "production-plan"), ("production-after", "production-state"),
                             ("production-hosting-after", "production-hosting")):
        cycle.artifact(INSTALL_RUN, artifact, baseline / folder, install.PRODUCTION)
    previous = install.preserved_reference(cycle, baseline, INSTALL_RUN)
    cycle.write(plan / "prod-before.json", previous)
    recorded = cycle.read(baseline / "history-identity-install/history-identity-install.json")
    cycle.write(plan / "installed-source.json", recorded["archive"])
    cycle.write(plan / "request.json", request_for(candidate, test_run))
    cycle.write(plan / "selection.json", [])


def permissions():
    required = {"cloudfunctions.functions.get", "cloudfunctions.functions.list", "cloudfunctions.functions.update",
                "cloudfunctions.functions.sourceCodeGet", "cloudfunctions.operations.get", "run.services.getIamPolicy"}
    observed = install.google("https://cloudresourcemanager.googleapis.com/v1/projects/livepalmes:testIamPermissions",
                              {"permissions": sorted(required)})
    require(required <= set(observed["permissions"]), "Permissions de bascule ou de vérification manquantes")


def indexed(items):
    result = {f["name"]: f for f in items}
    require(len(result) == len(items) == 120 and TARGET in result, "Inventaire PROD différent")
    return result


def verified_plan(cycle, plan):
    request = cycle.read(plan / "request.json")
    require(request == request_for(request["candidate"], request["testRun"])
            and cycle.read(plan / "selection.json") == [], "Plan d'activation incompatible")
    prior = cycle.read(plan / "prod-before.json")
    indexed(prior["functions"])
    return request, prior


def live_before(cycle, state, plan):
    _, prior = verified_plan(cycle, plan)
    require(cycle.snapshot("livepalmes") == prior, "Dérive Hosting ou Functions avant bascule")
    current = indexed(state.inventory())
    for name, f in indexed(prior["functions"]).items():
        require(state.identity(current[name]) == {k: f[k] for k in ("name", "state", "updateTime", "revision")}
                and current[name].get("labels", {}).get("livepalmes-commit") == f["commit"], "Origine PROD modifiée")
    selected = current[TARGET]
    require(selected["state"] == "ACTIVE" and selected["environment"] == "GEN_2"
            and not selected.get("eventTrigger") and selected["buildConfig"]["runtime"] == "nodejs22"
            and selected["buildConfig"]["entryPoint"] == FUNCTION
            and selected["serviceConfig"]["environmentVariables"].get(FLAG) == "false"
            and selected["labels"]["livepalmes-commit"] == install.contract()["candidate"], "Service hors mode aperçu initial")
    return current


def invocation_policy(function):
    service = function["serviceConfig"]["service"]
    require(re.fullmatch(r"projects/(?:livepalmes|718081132564)/locations/europe-west1/services/managenaphistoryidentity",
                         service), "Service Cloud Run différent du callable installé")
    policy = install.google("https://run.googleapis.com/v2/" + service + ":getIamPolicy")
    require(policy.get("etag") and policy.get("bindings") == [{"role": "roles/run.invoker", "members": ["allUsers"]}],
            "Liaison HTTPS du callable différente de l'installation")
    return policy


def same_inventory(state, original, current):
    require(original.keys() == current.keys() and all(
        state.identity(current[name]) == state.identity(row)
        and install.configuration(current[name]) == install.configuration(row)
        for name, row in original.items()), "Configuration ou identité hors de la sauvegarde")


def capture_backup(cycle, state, plan, backup):
    current = live_before(cycle, state, plan)
    original = indexed(cycle.read(backup / "functions.json"))
    same_inventory(state, original, current)
    target = current[TARGET]
    source = backup / "sources" / (FUNCTION + ".zip")

    def capture(data):
        source.write_bytes(data)
        return True

    archive = install.load("standard-source-publish.py").attest_content(target, state, capture)
    require(archive == cycle.read(plan / "installed-source.json"), "Archive initiale différente du reçu d'installation")
    cycle.write(backup / "history-identity-before.json", {"flag": "false", "archive": archive,
                "invocation": invocation_policy(target), "restoreMask": "serviceConfig.environmentVariables"})


def patch_body(current):
    env = current["serviceConfig"]["environmentVariables"]
    require(env.get(FLAG) == "false", "La valeur de repli attendue est false")
    return {"name": TARGET, "serviceConfig": {"environmentVariables": {**env, FLAG: "true"}}}


def validate_after(before, after):
    previous, current = indexed(before), indexed(after)
    require(current.keys() == previous.keys() and all(current[n] == v for n, v in previous.items() if n != TARGET),
            "L'activation modifie une autre identité de fonction")
    value = current[TARGET]
    original = previous[TARGET]
    require(value["state"] == "ACTIVE" and value["revision"] and value["revision"] != original["revision"]
            and value["updateTime"] and value["updateTime"] != original["updateTime"]
            and value["commit"] == original["commit"], "Révision du callable non confirmée")
    return value


def check_anonymous():
    request = urllib.request.Request("https://europe-west1-livepalmes.cloudfunctions.net/" + FUNCTION,
                                     data=b'{"data":{"operation":"history"}}',
                                     headers={"Content-Type": "application/json"})
    try:
        urllib.request.build_opener(install.NoRedirect()).open(request, timeout=30)
        require(False, "Requête sans session acceptée")
    except urllib.error.HTTPError as error:
        require(error.code == 401 and json.loads(error.read(4096)).get("error", {}).get("status") == "UNAUTHENTICATED",
                "Refus Firebase Auth sans session non confirmé")


def activate(cycle, state, plan, backup, output):
    request, prior = verified_plan(cycle, plan)
    require(cycle.latest_run("livepalmes-test-common.yml") == request["testRun"], "TEST a changé avant écriture")
    run = int(os.environ["GITHUB_RUN_ID"])
    link = cycle.read(plan / f"code-backup-link-{run}.json")
    require(link["candidate"] == request["candidate"] and link["type"] == "original" and link["producerRun"] == run
            and install.SHA256.fullmatch(link["ciphertextSha256"]), "Sauvegarde chiffrée hors activation")
    original = indexed(cycle.read(backup / "functions.json"))
    saved = cycle.read(backup / "history-identity-before.json")
    source = (backup / "sources" / (FUNCTION + ".zip")).read_bytes()
    require(saved["flag"] == "false" and saved["restoreMask"] == "serviceConfig.environmentVariables"
            and install.sha(source) == saved["archive"]["archiveSha256"], "Source de repli différente")
    current = live_before(cycle, state, plan)
    same_inventory(state, original, current)
    target = current[TARGET]
    require(invocation_policy(target) == saved["invocation"], "Dérive accès HTTPS avant écriture")
    body = patch_body(target)
    cycle.write(output / "history-identity-stage.json", {"stage": "before-patch", "run": run,
                "function": state.identity(target), "backup": link})
    state.wait_operation(state.request(state.API + TARGET + "?updateMask=serviceConfig.environmentVariables", "PATCH", body))
    fresh = indexed(state.inventory())
    changed = fresh[TARGET]
    cycle.write(output / "history-identity-stage.json", {"stage": "after-patch", "run": run,
                "function": state.identity(changed), "backup": link})
    expected = deepcopy(target)
    expected["serviceConfig"]["environmentVariables"] = body["serviceConfig"]["environmentVariables"]
    same_inventory(state, {n: v for n, v in original.items() if n != TARGET},
                   {n: v for n, v in fresh.items() if n != TARGET})
    require(install.configuration(changed) == install.configuration(expected)
            and invocation_policy(changed) == saved["invocation"], "Delta de configuration différent du seul indicateur")
    archive = install.load("standard-source-publish.py").attest(changed, source, state)
    check_anonymous()
    final = cycle.snapshot("livepalmes")
    revision = validate_after(prior["functions"], final["functions"])
    require(final["hosting"] == prior["hosting"] and archive["identity"] ==
            {k: revision[k] for k in ("name", "state", "updateTime", "revision")}, "Dérive Hosting ou révision finale")
    cycle.write(output / "production-after.json", {"candidate": request["candidate"], "functions": final["functions"], "errors": []})
    cycle.write(output / "production-hosting-after.json", final["hosting"])
    cycle.write(output / "history-identity-activation.json", {"schema": 1, "run": run, "previousRun": INSTALL_RUN,
                "function": revision, "before": "false", "after": "true", "hosting": final["hosting"],
                "source": archive, "initialArchive": saved["archive"], "backup": link,
                "anonymousRejected": True, "applicationWrites": 0})



OBSERVED_RUN = 46686698255
OBSERVED_HEAD = "25b6ebd8445d9260e7c68bd3ea258c11cc081e42"
OBSERVED_ARTIFACTS = {
    "release-plan": (15509776038, "de700b5bc4c4ae293aef754d3b7ae712e2a2a4fc3cb123377b4220c89cd51240", "plan"),
    "production-history-identity-stage": (15508767517, "65a5cefb0490b6ae527eac4ce61910ec7194cdb2f566ecbcc422f7e266a4782b", "plan"),
    "production-code-backup": (15509926428, "4efa31194726a3a32af142783210aa547f95041d782351e2e9e41f46bf7b37ad", "encrypted"),
}


def observation_inputs(cycle, directory):
    repo = "repos/ffessmnap/LivePalmes/actions"
    api = f"{repo}/runs/{OBSERVED_RUN}"
    run = cycle.gh(api)
    require(run["head_sha"] == OBSERVED_HEAD and run["path"] == install.PRODUCTION and run["head_branch"] == "main"
            and run["event"] == "workflow_dispatch" and run["run_attempt"] == 1
            and run["status"] == "completed" and run["conclusion"] == "failure", "Run à observer différent")
    jobs = cycle.gh(api + "/attempts/1/jobs?per_page=100")["jobs"]
    job, = [j for j in jobs if j["name"] == "history_identity_install"]
    steps = job["steps"]
    failed = [step["name"] for step in steps if step["conclusion"] == "failure"]
    require(job["id"] == 142783355530 and failed == ["Activer les écritures du seul service national et vérifier la révision"]
            and any(step["name"] == "Chiffrer, rouvrir et comparer la sauvegarde" and step["conclusion"] == "success"
                    for step in steps), "Sauvegarde ou opération initiale non attestées")
    rows = cycle.gh(api + "/artifacts?per_page=100")["artifacts"]
    for name, (identifier, digest, folder) in OBSERVED_ARTIFACTS.items():
        matches = [a for a in rows if a["name"] == name and not a["expired"]]
        require(len(matches) == 1 and matches[0]["id"] == identifier and matches[0]["digest"] == "sha256:" + digest,
                "Preuve originale incompatible : " + name)
        require(cycle.artifact(OBSERVED_RUN, name, directory / folder) == run, "Artefact hors tentative")
    plan = directory / "plan"
    request, _ = verified_plan(cycle, plan)
    stage = cycle.read(plan / "history-identity-stage.json")
    require(request["testRun"] == 46682714728 and request["candidate"] == "d06689930d3534c58a302325261b280b9c02c3d3"
            and stage["run"] == OBSERVED_RUN and stage["stage"] == "after-patch"
            and stage["backup"] == cycle.read(plan / f"code-backup-link-{OBSERVED_RUN}.json")
            and stage["backup"]["producerRun"] == OBSERVED_RUN, "Opération partielle sans identité ni sauvegarde")
    return request


def different_fields(expected, observed, prefix=""):
    if isinstance(expected, dict) and isinstance(observed, dict):
        return [field for key in sorted(expected.keys() | observed.keys())
                for field in different_fields(expected.get(key), observed.get(key), prefix + "." + key)]
    return [prefix.lstrip(".")] if expected != observed else []


def observe(cycle, state, plan, backup, output):
    request, prior = verified_plan(cycle, plan)
    original = indexed(cycle.read(backup / "functions.json"))
    current = indexed(state.inventory())
    same_inventory(state, {n: v for n, v in original.items() if n != TARGET},
                   {n: v for n, v in current.items() if n != TARGET})
    target = current[TARGET]
    stage = cycle.read(plan / "history-identity-stage.json")
    require(state.identity(target) == stage["function"], "Révision différente de la révision issue du PATCH")
    saved = cycle.read(backup / "history-identity-before.json")
    source = (backup / "sources" / (FUNCTION + ".zip")).read_bytes()
    require(saved["archive"] == cycle.read(plan / "installed-source.json")
            and install.sha(source) == saved["archive"]["archiveSha256"]
            and saved["flag"] == "false", "Sauvegarde initiale et archive discordantes")
    old, actual = install.configuration(original[TARGET]), install.configuration(target)
    old["serviceConfig"]["environmentVariables"] = patch_body(original[TARGET])["serviceConfig"]["environmentVariables"]
    previous_source, observed_source = old.pop("source"), actual.pop("source")
    mismatches = different_fields(old, actual)
    access = invocation_policy(target)
    same_policy = {k: v for k, v in access.items() if k != "etag"} == {
        k: v for k, v in saved["invocation"].items() if k != "etag"
    }
    source_origin = previous_source["storageSource"]
    new_origin = observed_source["storageSource"]
    same_source_location = set(previous_source) == set(observed_source) == {"storageSource"} and all(
        source_origin[k] == new_origin[k] for k in ("bucket", "object")
    )
    cycle.write(output / "observation.json", {"fieldsDifferentAfterApprovedFlag": mismatches,
                "sameInvocationPolicy": same_policy, "sameManagedSourceLocation": same_source_location,
                "managedGenerationChanged": source_origin["generation"] != new_origin["generation"],
                "flagEnabled": actual["serviceConfig"]["environmentVariables"].get(FLAG) == "true",
                "expectedRevisionObserved": True, "applicationWrites": 0})
    require(not mismatches and same_policy and same_source_location,
            "Écart constaté hors indicateur autorisé ou génération gérée ; observation seule conservée")
    archive = install.load("standard-source-publish.py").attest(target, source, state)
    check_anonymous()
    final = cycle.snapshot("livepalmes")
    revision = validate_after(prior["functions"], final["functions"])
    require(final["hosting"] == prior["hosting"] and archive["identity"] == stage["function"]
            and archive["identity"] == {k: revision[k] for k in ("name", "state", "updateTime", "revision")},
            "Dérive Hosting ou révision finale")
    cycle.write(output / "production-after.json", {"candidate": request["candidate"], "functions": final["functions"], "errors": []})
    cycle.write(output / "production-hosting-after.json", final["hosting"])
    cycle.write(output / "history-identity-activation.json", {"schema": 1, "run": int(os.environ["GITHUB_RUN_ID"]),
                "previousRun": INSTALL_RUN, "observedRun": OBSERVED_RUN, "function": revision,
                "before": "false", "after": "true", "hosting": final["hosting"], "source": archive,
                "initialArchive": saved["archive"], "backup": stage["backup"],
                "anonymousRejected": True, "applicationWrites": 0})


def observe_main(mode, *args):
    require(os.environ["GITHUB_REPOSITORY"] == "ffessmnap/LivePalmes"
            and os.environ["GITHUB_WORKFLOW_REF"] == "ffessmnap/LivePalmes/" + install.PRODUCTION + "@refs/heads/main"
            and os.environ["GITHUB_RUN_ATTEMPT"] == "1"
            and os.environ.get("HISTORY_IDENTITY_OBSERVATION") == "true", "Contexte d'observation non autorisé")
    cycle = install.load("release-cycle.py")
    run = int(os.environ["GITHUB_RUN_ID"])
    prior = cycle.latest_run_info("livepalmes-production-release.yml", skip=run)
    require(prior["id"] == OBSERVED_RUN and prior["head_sha"] == OBSERVED_HEAD
            and prior["conclusion"] == "failure", "Nouvelle opération PROD détectée")
    if mode == "observation-inputs":
        observation_inputs(cycle, Path(args[0]))
    else:
        plan, backup, output = map(Path, args)
        state = install.load("production-release-state.py")
        observe(cycle, state, plan, backup, output)

def preserved_reference(cycle, root, run_id):
    request, prior = verified_plan(cycle, root / "production-plan")
    cycle.artifact(run_id, "production-history-identity-activation", root / "activation", install.PRODUCTION)
    receipt = cycle.read(root / "activation/history-identity-activation.json")
    after = cycle.read(root / "production-state/production-after.json")
    hosting = cycle.read(root / "production-hosting/production-hosting-after.json")
    revision = validate_after(prior["functions"], after["functions"])
    observed = receipt.get("observedRun")
    backup_run = OBSERVED_RUN if observed == OBSERVED_RUN else run_id
    backup = cycle.read(root / f"production-plan/code-backup-link-{backup_run}.json")
    if observed is not None:
        require(observed == OBSERVED_RUN, "Observation hors run partiel")
        stage = cycle.read(root / "production-plan/history-identity-stage.json")
        require(stage["run"] == OBSERVED_RUN and stage["stage"] == "after-patch"
                and stage["function"] == receipt["source"]["identity"] and stage["backup"] == backup,
                "Observation sans lien au PATCH attesté")
    require(after["candidate"] == request["candidate"] and after["errors"] == []
            and receipt["schema"] == 1 and receipt["run"] == run_id and receipt["previousRun"] == INSTALL_RUN
            and receipt["function"] == revision and receipt["before"] == "false" and receipt["after"] == "true"
            and receipt["anonymousRejected"] is True and receipt["applicationWrites"] == 0
            and receipt["initialArchive"] == cycle.read(root / "production-plan/installed-source.json")
            and receipt["initialArchive"]["identity"] == {k: indexed(prior["functions"])[TARGET][k]
                                                          for k in ("name", "revision", "updateTime", "state")}
            and all(receipt["source"]["storageSource"][k] == receipt["initialArchive"]["storageSource"][k]
                    for k in (("bucket", "object") if observed else ("bucket", "object", "generation")))
            and receipt["source"]["allPathsAndFileBytesIdentical"] is True
            and receipt["source"]["generationReadAndReferencesRechecked"] is True
            and receipt["source"]["identity"] == {k: revision[k] for k in ("name", "revision", "updateTime", "state")}
            and receipt["backup"] == backup and backup["candidate"] == request["candidate"]
            and backup["producerRun"] == backup_run and backup["type"] == "original"
            and install.SHA256.fullmatch(backup["ciphertextSha256"])
            and receipt["hosting"] == hosting == prior["hosting"], "Reçu d'activation incomplet")
    cycle.write(root / "baseline.json", {"productionRun": run_id, "productionCommit": request["productionCommit"],
                "source": "verified-publication-artifacts"})
    return {"hosting": hosting, "functions": sorted(after["functions"], key=lambda f: f["name"])}


def main():
    cycle = install.load("release-cycle.py")
    state = install.load("production-release-state.py")
    mode, *args = sys.argv[1:]
    require(os.environ["GITHUB_REPOSITORY"] == "ffessmnap/LivePalmes"
            and os.environ["GITHUB_WORKFLOW_REF"] == "ffessmnap/LivePalmes/" + install.PRODUCTION + "@refs/heads/main"
            and os.environ["GITHUB_RUN_ATTEMPT"] == "1"
            and os.environ.get("HISTORY_IDENTITY_INSTALL") == "false", "Contexte d'activation non autorisé")
    test_run = int(os.environ["HISTORY_IDENTITY_ACTIVATION_TEST"])
    require(test_run > 0, "Preuve TEST absente")
    if mode == "prepare":
        candidate, folder = args
        prepare(cycle, candidate, test_run, Path(folder))
    else:
        plan, *paths = map(Path, args)
        request, _ = verified_plan(cycle, plan)
        require(test_run == request["testRun"] and os.environ["CANDIDATE_SHA"] == request["candidate"],
                "Candidat ou preuve TEST différents du plan")
        if mode == "before":
            permissions()
            live_before(cycle, state, plan)
        elif mode == "capture":
            capture_backup(cycle, state, plan, *paths)
        elif mode == "activate":
            activate(cycle, state, plan, *paths)
        else:
            require(False, "Mode d'activation inconnu")


if __name__ == "__main__":
    if sys.argv[1] in {"observation-inputs", "observe"}:
        observe_main(*sys.argv[1:])
    else:
        main()
