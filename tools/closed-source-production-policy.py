"""Shared guards for individually pinned existing-source production contracts."""
import hashlib
import json
import os
from functools import cached_property
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location("closed_source_v2", ROOT / "tools/standard-source-policy-v2.py")
v2 = module_from_spec(spec)
spec.loader.exec_module(v2)
require, digest, configuration = v2.require, v2.digest, v2.configuration
assert_retained = v2.assert_retained
OPTION = "standardSources"
PREFIX = "projects/livepalmes/locations/europe-west1/functions/"
PERMISSIONS = ["cloudfunctions.functions.sourceCodeGet", "cloudfunctions.functions.sourceCodeSet"]


def fingerprint_inventory(rows):
    fields = ("name", "state", "updateTime", "revision", "commit")
    return digest([{k: row[k] for k in fields} for row in sorted(rows, key=lambda f: f["name"])])


class ClosedSourcePolicy:
    PERMISSIONS = PERMISSIONS
    configuration = staticmethod(configuration)
    digest = staticmethod(digest)
    assert_retained = staticmethod(assert_retained)
    binding_changes = False
    update_mask = ("build_config.source", "labels")
    check_source_paths = staticmethod(v2.source_paths)

    def __init__(self, path, contract_sha, marker, kind, label):
        self.path = path
        self.contract_sha = contract_sha
        self.marker = marker
        self.kind = kind
        self.label = label

    @cached_property
    def contract(self):
        raw = self.path.read_bytes().replace(b"\r\n", b"\n")
        require(hashlib.sha256(raw).hexdigest() == self.contract_sha, f"Contrat {self.label} modifié")
        c = json.loads(raw)
        require(c["schema"] == 1 and c["id"] == self.kind and c["updateMask"] == list(self.update_mask)
                and c["resumeAllowed"] is False, f"Contrat {self.label} incompatible")
        v2.approval(c["approval"])
        return c

    def enabled(self, request):
        return v2.enabled(request) and self.marker in request[OPTION]

    def approved(self, request):
        c = self.contract
        keys = {"schema", "candidate", "productionCommit", "productionHosting", "testRun",
                "changes", "excludedBackendReview", "excludedBackendEvidence", OPTION, "freezeTestCandidate"}
        require(set(request) <= keys and request.get("schema") == 1 and request.get("freezeTestCandidate") is True
                and all(request.get(k) == c[k] for k in ("candidate", "productionCommit", "productionHosting", "testRun"))
                and request.get(OPTION) == {"schema": 2, self.marker: self.contract_sha, "functions": c["allowedFunctions"],
                                            "productionRun": c["productionRun"], "approval": c["approval"]},
                f"Candidat, référence ou accord {self.label} hors contrat")
        return c["allowedFunctions"]

    def paths(self, request, changed, git):
        self.approved(request)
        c = self.contract
        actual = git("diff", "--name-only", "--no-renames", c["productionCommit"], c["candidate"]).splitlines()
        application = sorted(p for p in actual if not p.startswith((".github/", "docs/", "tools/", "tests/")))
        require(sorted(changed) == sorted(actual) and application == c["applicationPaths"],
                f"Diff complet {self.label} hors contrat")
        self.check_source_paths(c["productionCommit"], c["candidate"], actual, git)

    def validate_manifest(self, value):
        c = self.contract
        require(value["kind"] == self.kind and value["selected"] == c["allowedFunctions"]
                and all(value[key] == c[key] for key in ("candidate", "productionRun", "productionCommit",
                                                        "productionHosting", "testRun", "approval", "inventoryCount"))
                and len(value["origins"]) == c["inventoryCount"] and fingerprint_inventory(value["origins"]) == c["originsSha256"]
                and value["configurationChanges"] is value["bindingChanges"] is self.binding_changes
                and value["newFunctions"] == value["deletedFunctions"] == [],
                f"Manifeste, sélection ou origines {self.label} incompatibles")
        return value

    def freeze(self, request, baseline, functions, selected, precise, conservative, git, changed):
        self.paths(request, changed, git)
        value = v2.freeze_selected(request, baseline, functions, selected, precise,
                                   conservative, git, changed, self.approved(request), self.kind)
        value.update(configurationChanges=self.binding_changes, bindingChanges=self.binding_changes)
        return self.validate_manifest(value)

    def manifest(self, directory, request=None):
        root = Path(directory)
        request = request or json.loads((root / "request.json").read_bytes())
        return self.validate_manifest(v2.read_manifest(root, request, self.approved(request), self.kind,
                                                      binding_changes=self.binding_changes))

    def guard(self, directory, after=False):
        root = Path(directory)
        require(not (root / "previous").exists(), f"Reprise générique {self.label} interdite")
        self.manifest(root)
        c = self.contract
        proof = json.loads((root / "test-proof.json").read_bytes())
        state = proof["state"]
        require(proof["candidate"] == c["candidate"] and state["hosting"]["version"] == c["testHosting"]
                and len(state["functions"]) == c["testInventoryCount"]
                and fingerprint_inventory(state["functions"]) == c["testOriginsSha256"],
                f"Preuve TEST commune {self.label} incompatible")

    def restore_witness(self, directory, source):
        raise ValueError(f"Reprise générique {self.label} interdite")

    def runtime(self, function):
        name = function["name"].split("/")[-1]
        require(name in self.contract["allowedFunctions"] and function["name"] == PREFIX + name
                and function["state"] == "ACTIVE" and function["environment"] == "GEN_2"
                and function["buildConfig"]["runtime"] == "nodejs22"
                and function["buildConfig"]["entryPoint"] == name, f"Fonction existante {self.label} incompatible : " + name)

    def initial(self, functions, value):
        v2.initial(functions, value, self.runtime)
        origins = {row["name"]: row["commit"] for row in value["origins"]}
        require(all(f.get("labels", {}).get("livepalmes-commit") == origins[f["name"]] for f in functions),
                f"Origine actuelle différente du plan {self.label}")

    def assert_selected(self, before, after, candidate):
        v2.assert_selected(before, after, candidate, self.runtime)

    def require_readiness(self, directory, preparation, readiness):
        root = Path(directory)
        request = json.loads((root / "request.json").read_bytes())
        if not self.enabled(request):
            return
        value = self.manifest(root, request)
        require(str(preparation).isdigit() and str(readiness).isdigit() and int(preparation) > 0 and int(readiness) > 0,
                "Préflight et prérequis officiels requis")
        cycle = v2.load("release-cycle.py")
        for kind in ("backend", "hosting"):
            path = root / (self.marker + "-readiness-" + kind)
            cycle.artifact(int(readiness), "production-prerequisites-" + kind, path,
                           ".github/workflows/livepalmes-production-readiness.yml")
            row = cycle.read(path / f"prerequisites-{kind}.json")
            require(row.get("schema") == 1 and row.get("kind") == kind and row.get("candidate") == value["candidate"]
                    and row.get("planRun") == int(preparation) and row.get("ready") is True and row.get("readOnly") is True
                    and row.get("missingPermissions") == [], f"Prérequis {self.label} incompatibles : " + kind)
            if kind == "backend":
                proof = row["standardSources"]
                require(proof["manifestSha256"] == digest(value) and proof["existingSources"] == value["selected"]
                        and proof["retainedFunctions"] == value["inventoryCount"] - len(value["selected"]),
                        f"Prérequis backend {self.label} hors manifeste")
                if self.binding_changes:
                    require(proof["configurationChanges"] is proof["bindingChanges"] is True,
                            "Liaisons hors prérequis")

    def state_dispatch(self, args):
        mode, directory, destination, *outcome = args
        backup, after_file = Path(directory), Path(destination)

        def saved(name):
            return json.loads((backup / name).read_bytes())

        require(json.loads(Path(os.environ["GOOGLE_APPLICATION_CREDENTIALS"]).read_bytes())["project_id"] == "livepalmes",
                "Identité PROD nécessaire")
        value = self.validate_manifest(saved("standard-source-manifest.json"))
        report = saved("report.json")
        selected = {PREFIX + name for name in value["selected"]}
        require(report["sourcePolicyKind"] == self.kind and report["standardSourceManifestSha256"] == digest(value)
                and report["candidate"] == value["candidate"] and len(report["functions"]) == len(selected)
                and {row["name"] for row in report["functions"]} == selected
                and report["newFunctions"] == report["errors"] == [], f"Sauvegarde {self.label} hors contrat")
        state = v2.load("production-release-state.py")
        if mode in {"hosting-state", "hosting-rollback"} and not outcome:
            if mode == "hosting-rollback":
                require(saved("hosting.json")["version"]["name"] == value["productionHosting"],
                        "Version Hosting de retour différente")
            return state.hosting(backup, after_file, mode == "hosting-rollback")

        before_list = saved("functions.json")
        self.initial(before_list, value)
        before = {row["name"]: row for row in before_list}
        planned = self.expected_after(before) if self.binding_changes else before
        rows = state.inventory()
        current = {row["name"]: row for row in rows}
        if mode == "check" and outcome in (["success"], ["failure"]):
            errors = []
            try:
                require(len(rows) == len(current), "Inventaire final dupliqué")
                assert_retained(before, current, selected, state)
                for name in sorted(selected):
                    self.assert_selected(planned[name], current[name], value["candidate"])
                require(outcome == ["success"], f"Publication des sources {self.label} non réussie")
            except ValueError as error:
                errors.append(str(error))
            result = {"candidate": value["candidate"], "functions": [state.identity(row) for row in rows], "errors": errors}
            if self.binding_changes and not errors:
                result.update(self.binding_receipt())
            after_file.write_text(json.dumps(result), encoding="utf-8")
            require(not errors, f"Contrôle final {self.label} en échec")
            return

        require(mode in {"validate-rollback", "rollback"} and not outcome
                and os.environ.get("CONFIRM_CODE_ROLLBACK") == "livepalmes"
                and os.environ.get("B_RESTORE_HOSTING") == "true", "Retour coordonné sources et Hosting non confirmé")
        prior = json.loads(after_file.read_bytes())
        expected = {row["name"]: row for row in prior["functions"]}
        require(prior["candidate"] == value["candidate"] and prior["errors"] == []
                and len(rows) == len(current) == len(expected) == len(prior["functions"]) == value["inventoryCount"]
                and current.keys() == expected.keys() == before.keys()
                and all(state.identity(f) == expected[n] for n, f in current.items()), f"Dérive avant le retour {self.label}")
        assert_retained(before, current, selected, state)
        for name in sorted(selected):
            self.assert_selected(planned[name], current[name], value["candidate"])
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
            self.assert_selected(planned[name], actual, value["candidate"])
            mask = "build_config.source,labels"
            body = {
                "name": name, "buildConfig": {"source": {"storageSource": uploads[archives[name]]}},
                "labels": before[name]["labels"],
            }
            if self.binding_changes:
                mask = self.add_bindings_to_patch(body, mask, before[name])
            operation = state.request(state.API + name + "?updateMask=" + mask, "PATCH", body)
            state.wait_operation(operation)
            restored = state.request(state.API + name)
            self.assert_selected(before[name], restored, before[name]["labels"]["livepalmes-commit"])
            transport.attest(restored, payloads[archives[name]], state)
        assert_retained(before, {row["name"]: row for row in state.inventory()}, selected, state)
