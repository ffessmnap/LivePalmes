"""Closed PROD promotion of the existing national history callable and its tested UI."""
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from importlib.util import module_from_spec, spec_from_file_location

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location("identity_update_v2", ROOT / "tools/standard-source-policy-v2.py")
v2 = module_from_spec(spec)
spec.loader.exec_module(v2)
require, digest, configuration = v2.require, v2.digest, v2.configuration
assert_retained = v2.assert_retained
OPTION = "standardSources"
MARKER = "historyIdentityYearRelease"
KIND = "history-identity-year-existing-v1"
NAME = "manageNapHistoryIdentity"
TARGET = "projects/livepalmes/locations/europe-west1/functions/" + NAME
CANDIDATE = "2bdfe9dbdb5fe73153ba9facebeef3876ed97a22"
BASE = "d06689930d3534c58a302325261b280b9c02c3d3"
HOSTING = "sites/livepalmes/versions/bb20f5672d2c4fda"
ORIGINS = "182eec7d7afb96844874b67e57105bbc2f696063e2c5b66926829d3852f16afc"
OLD_ARCHIVE = "fe464f5fc42fe62e8efe730e4c71d4b17337dc47c8458f7b948d0d68b3c61637"
PRODUCTION_RUN = 46690869133
TEST_RUN = 46704164086
TEST_REVISION = "managenaphistoryidentity-00002-nom"
OLD_REVISION = "managenaphistoryidentity-00002-jal"
MODULES = {"nap-history-identity-plan.js", "nap-history-identity-projection.js", "nap-history-identity-review.js"}
APPROVAL = {"threadId": "01a131b4-e6a6-73e2-bbea-b53cc3f4cb6d",
            "messageId": "01a232fc-6b9e-78a2-add6-23affb842f8c", "text": "oui"}
SCOPE = {"candidate": CANDIDATE, "productionCommit": BASE, "productionHosting": HOSTING, "testRun": TEST_RUN}
PERMISSIONS = ["cloudfunctions.functions.sourceCodeGet", "cloudfunctions.functions.sourceCodeSet",
               "run.services.getIamPolicy"]


def enabled(request):
    return v2.enabled(request) and MARKER in request[OPTION]


def approved(request):
    v2.approval(APPROVAL)
    require(set(request) <= {"schema", "candidate", "productionCommit", "productionHosting", "testRun",
                             "changes", "excludedBackendReview", "excludedBackendEvidence", OPTION, "freezeTestCandidate"}
            and request.get("schema") == 1 and request.get("freezeTestCandidate") is True
            and all(request.get(k) == v for k, v in SCOPE.items())
            and request.get(OPTION) == {"schema": 2, MARKER: True, "functions": [NAME],
                                        "productionRun": PRODUCTION_RUN, "approval": APPROVAL},
            "Contrat de correction d’année hors candidat, référence ou accord")
    return [NAME]


def paths(value, changed, git):
    approved(value)
    actual = git("diff", "--name-only", "--no-renames", BASE, CANDIDATE).splitlines()
    application = {p for p in actual if not p.startswith((".github/", "docs/", "tools/", "tests/"))}
    require(sorted(actual) == sorted(changed)
            and application == {"assets/portal/history-identities.js", "portail.html"} | {"functions/" + p for p in MODULES},
            "Diff applicatif hors correction d’année")
    v2.source_paths(BASE, CANDIDATE, actual, git)
    for tool in ("tools/prepare-history-identity-production.js", "tools/prepare-production-functions.js"):
        require(git("rev-parse", BASE + ":" + tool) == git("rev-parse", CANDIDATE + ":" + tool),
                "Préparateur source modifié")


def validate_manifest(value):
    rows = sorted(value["origins"], key=lambda f: f["name"])
    fields = ("name", "state", "updateTime", "revision", "commit")
    require(value["kind"] == KIND and value["selected"] == [NAME] and value["candidate"] == CANDIDATE
            and value["productionRun"] == PRODUCTION_RUN and len(rows) == value["inventoryCount"] == 120
            and digest([{k: row[k] for k in fields} for row in rows]) == ORIGINS,
            "Inventaire ou origines de la correction différents")
    return value


def freeze(value, baseline, functions, selected, fingerprints, legacy, git, changed):
    paths(value, changed, git)
    return validate_manifest(v2.freeze_selected(value, baseline, functions, selected, fingerprints,
                                                legacy, git, changed, [NAME], KIND))


def manifest(directory, request=None):
    directory = Path(directory)
    request = request or json.loads((directory / "request.json").read_bytes())
    return validate_manifest(v2.read_manifest(directory, request, approved(request), KIND))


def guard(directory, after=False):
    directory = Path(directory)
    require(not (directory / "previous").exists(), "Reprise générique interdite pour la correction d’année")
    manifest(directory)
    verify_test_sources(json.loads((directory / "test-proof.json").read_bytes()))


def verify_test_sources(proof):
    target = [f for f in proof["state"]["functions"]
              if f["name"] == TARGET.replace("/livepalmes/", "/livepalmes-test/")]
    require(proof["candidate"] == CANDIDATE and len(target) == 1 and target[0]["state"] == "ACTIVE"
            and target[0]["commit"] == CANDIDATE and target[0]["revision"] == TEST_REVISION,
            "Révision TEST du service différente")


def restore_witness(directory, source):
    raise ValueError("Reprise générique interdite pour la correction d’année")


def runtime(function):
    build = function["buildConfig"]
    service = function["serviceConfig"]
    secrets = service.get("secretEnvironmentVariables", [])
    require(function["name"] == TARGET and function["state"] == "ACTIVE" and function["environment"] == "GEN_2"
            and build["runtime"] == "nodejs22" and build["entryPoint"] == NAME and not function.get("eventTrigger")
            and service["environmentVariables"].get("LIVEPALMES_HISTORY_IDENTITY_WRITES") == "true"
            and len(secrets) == 1 and secrets[0]["key"] == secrets[0]["secret"] == "LIVEPALMES_NAP_PASSWORD"
            and not service.get("secretVolumes"), "Configuration active du service national incompatible")


def initial(functions, value):
    v2.initial(functions, value, runtime)
    target, = (f for f in functions if f["name"] == TARGET)
    require(target["serviceConfig"]["revision"] == OLD_REVISION and target["labels"]["livepalmes-commit"]
            == next(row["commit"] for row in value["origins"] if row["name"] == TARGET), "Origine nationale différente")


def assert_selected(before, after, candidate):
    v2.assert_selected(before, after, candidate, runtime)


def source_archive(candidate, sha):
    require(sha == CANDIDATE and subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=candidate).decode().strip() == sha
            and not subprocess.check_output(["git", "status", "--porcelain"], cwd=candidate),
            "Checkout du candidat national modifié")
    with tempfile.TemporaryDirectory() as directory:
        stage = Path(directory) / "stage"
        subprocess.run(["node", str(ROOT / "tools/prepare-history-identity-production.js"), str(candidate.resolve()),
                        str(stage), "false"], cwd=candidate, check=True,
                       env={**os.environ, "TARGET_FIREBASE_PROJECT": "livepalmes"})
        require((stage / "selector.txt").read_text().splitlines() == ["functions:" + NAME],
                "Paquet national hors export unique")
        source = stage / "functions"
        require(not (source / "backend-index.js").exists(), "Exports communs dans le paquet national")
        data = io.BytesIO()
        with ZipFile(data, "w", ZIP_DEFLATED) as archive:
            for path in sorted(source.rglob("*")):
                require(not path.is_symlink(), "Lien interdit dans le paquet national")
                if path.is_file():
                    archive.writestr(ZipInfo(path.relative_to(source).as_posix()), path.read_bytes(), compress_type=ZIP_DEFLATED)
        return data.getvalue()


def validate_archive_delta(original, candidate):
    reader = v2.load("preflight-production-release.py").archive_manifest
    before, after = reader(original), reader(candidate)
    require(before.keys() == after.keys()
            and {name for name in before if before[name] != after[name]} == MODULES,
            "Des octets autres que les trois modules autorisés diffèrent dans le paquet")


def policy_sha(target):
    runtime(target)
    policy = v2.load("history-identity-production-activation.py").invocation_policy(target)
    return digest({k: v for k, v in policy.items() if k != "etag"})


def delivery_guard(plan, backup, target, archive):
    base = Path(backup) / "sources" / (NAME + ".zip")
    original = base.read_bytes()
    require(hashlib.sha256(original).hexdigest() == OLD_ARCHIVE, "Sauvegarde source différente de l’archive PROD attestée")
    validate_archive_delta(original, archive)
    cycle = v2.load("release-cycle.py")
    run = int(os.environ["READINESS_RUN"])
    preparation = int(os.environ["PREPARATION_RUN"])
    request = cycle.read(plan / "request.json")
    value = manifest(plan, request)
    directory = Path(os.environ["RUNNER_TEMP"]) / "identity-year-readiness"
    for kind in ("hosting", "backend"):
        proof = directory / kind
        cycle.artifact(run, "production-prerequisites-" + kind, proof,
                       ".github/workflows/livepalmes-production-readiness.yml")
        row = cycle.read(proof / f"prerequisites-{kind}.json")
        require(row["candidate"] == CANDIDATE and row["planRun"] == preparation
                and row["kind"] == kind and row["readOnly"] is True and row["ready"] is True
                and row["missingPermissions"] == [], "Prérequis de la correction incomplets")
        if kind == "backend":
            expected = row["historyIdentityInvocationSha256"]
            require(row["standardSources"]["manifestSha256"] == digest(value)
                    and expected == policy_sha(target), "Droit d’invocation différent de la preuve")
    return expected



def state_dispatch(args):
    mode, directory, destination, *outcome = args
    backup, after_file = Path(directory), Path(destination)

    def saved(name):
        return json.loads((backup / name).read_bytes())

    require(json.loads(Path(os.environ["GOOGLE_APPLICATION_CREDENTIALS"]).read_bytes())["project_id"] == "livepalmes",
            "Identité PROD nécessaire")
    value = validate_manifest(saved("standard-source-manifest.json"))
    report = saved("report.json")
    require(report["sourcePolicyKind"] == KIND and report["standardSourceManifestSha256"] == digest(value)
            and report["candidate"] == CANDIDATE and [row["name"] for row in report["functions"]] == [TARGET]
            and report["newFunctions"] == report["errors"] == [], "Sauvegarde hors contrat de l’année")
    state = v2.load("production-release-state.py")
    if mode in {"hosting-state", "hosting-rollback"} and not outcome:
        if mode == "hosting-rollback":
            require(saved("hosting.json")["version"]["name"] == HOSTING, "Version Hosting de retour différente")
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
            assert_retained(before, current, {TARGET}, state)
            assert_selected(before[TARGET], current[TARGET], CANDIDATE)
            require(outcome == ["success"], "Publication de la seule source non réussie")
        except ValueError as error:
            errors.append(str(error))
        after_file.write_text(json.dumps({"candidate": CANDIDATE,
            "functions": [state.identity(row) for row in rows], "errors": errors}), encoding="utf-8")
        require(not errors, "Contrôle final de la correction en échec")
        return

    require(mode in {"validate-rollback", "rollback"} and not outcome
            and os.environ.get("CONFIRM_CODE_ROLLBACK") == "livepalmes"
            and os.environ.get("B_RESTORE_HOSTING") == "true", "Retour coordonné du service et de son interface non confirmé")
    prior = json.loads(after_file.read_bytes())
    expected = {row["name"]: row for row in prior["functions"]}
    require(prior["candidate"] == CANDIDATE and prior["errors"] == []
            and len(rows) == len(current) == len(expected) == len(prior["functions"]) == 120
            and current.keys() == expected.keys() == before.keys()
            and all(state.identity(f) == expected[n] for n, f in current.items()), "Dérive avant le retour des identités")
    assert_retained(before, current, {TARGET}, state)
    assert_selected(before[TARGET], current[TARGET], CANDIDATE)
    archive = (backup / "sources" / (NAME + ".zip")).read_bytes()
    require(hashlib.sha256(archive).hexdigest() == OLD_ARCHIVE and len(report["sources"]) == 1
            and report["sources"][0]["sha256"] == OLD_ARCHIVE, "Archive de retour différente")
    if mode == "validate-rollback":
        return
    transport = v2.load("standard-source-publish.py")
    policy_before = policy_sha(current[TARGET])
    storage = transport.upload_source(state, archive)
    actual = state.request(state.API + TARGET)
    require(state.identity(actual) == expected[TARGET], "Dérive du service avant son retour")
    assert_selected(before[TARGET], actual, CANDIDATE)
    require(policy_sha(actual) == policy_before, "Dérive d’invocation avant retour")
    operation = state.request(state.API + TARGET + "?updateMask=build_config.source,labels", "PATCH", {
        "name": TARGET, "buildConfig": {"source": {"storageSource": storage}},
        "labels": before[TARGET]["labels"],
    })
    state.wait_operation(operation)
    restored = state.request(state.API + TARGET)
    assert_selected(before[TARGET], restored, before[TARGET]["labels"]["livepalmes-commit"])
    require(policy_sha(restored) == policy_before, "Droit d’invocation modifié au retour")
    transport.attest(restored, archive, state)
