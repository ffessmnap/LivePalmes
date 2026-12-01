"use strict";
// Static analysis only. Never require or execute application code.
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { isBuiltin } = require("node:module");
const path = require("node:path");
const acorn = require(path.join(__dirname, "../tests/firestore-rules/node_modules/acorn"));
const hash = value => crypto.createHash("sha256").update(value).digest("hex");
const registrations = new Set(["onCall", "onRequest", "onSchedule", "onTaskDispatched", "onDocumentCreated", "onDocumentUpdated", "onDocumentWritten", "onDocumentDeleted"]);

function walk(node, visit) {
  if (!node || typeof node !== "object") return;
  if (node.type) visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(child => walk(child, visit));
    else if (value && typeof value === "object") walk(value, visit);
  }
}

// Only declarations whose initialization cannot call application code are isolated.
// Imports, mutable top-level state, class initialization and all other statements
// stay common. Identifier collection deliberately over-approximates dependencies:
// even shadowed names and property keys count, so ambiguity can add work, not omit it.
function inert(node) {
  if (!node) return false;
  if (["Literal", "FunctionExpression", "ArrowFunctionExpression"].includes(node.type)) return true;
  if (node.type === "ArrayExpression") return node.elements.every(n => !n || inert(n));
  if (node.type === "ObjectExpression") return node.properties.every(p =>
    p.type === "Property" && !p.computed && p.kind === "init" && inert(p.value));
  if (node.type === "UnaryExpression") return ["-", "+", "!", "~", "void"].includes(node.operator) && inert(node.argument);
  return false;
}

function identifiers(node) {
  const names = new Set();
  walk(node, child => { if (child.type === "Identifier") names.add(child.name); });
  return names;
}

// TEST opt-in only. Numeric primitives cannot invoke getters/coercion or throw
// BigInt arithmetic errors. Identifiers, calls, strings and objects stay broad.
function numericConstant(node) {
  if (node?.type === "Literal") return typeof node.value === "number" && Number.isFinite(node.value);
  if (node?.type === "UnaryExpression") return ["+", "-", "~"].includes(node.operator) && numericConstant(node.argument);
  return node?.type === "BinaryExpression" && ["+", "-", "*", "/", "%", "**", "<<", ">>", ">>>", "&", "|", "^"].includes(node.operator)
    && numericConstant(node.left) && numericConstant(node.right);
}

// Only static local imports with declarative initialization can be isolated.
// Unknown top-level calls, mutations and dynamic imports remain shared.
function moduleGraph(files = {}, options = {}) {
  const cache = new Map();
  const resolve = (owner, request) => {
    if (!request.startsWith(".")) return null;
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(owner), request));
    const name = [base, base + ".js", base + ".json", base + "/index.js"].find(n => files[n]);
    if (!name || !name.startsWith("functions/")) throw new Error("Import local non resolu: " + owner + " -> " + request);
    return name;
  };
  const imports = (node, owner) => {
    const names = new Set();
    walk(node, child => {
      if (child.type !== "CallExpression" || child.callee.name !== "require") return;
      if (child.arguments.length !== 1 || child.arguments[0].type !== "Literal" ||
          typeof child.arguments[0].value !== "string") throw new Error("Import dynamique");
      const name = resolve(owner, child.arguments[0].value);
      if (name) names.add(name);
    });
    return [...names].sort();
  };
  // Freeze is inert only on a fresh data literal and the unshadowed builtin.
  // Never accept a getter, spread, computed key, identifier or application call.
  let builtinObject = true;
  const literalData = node => {
    if (!node) return false;
    if (node.type === "Literal") return true;
    if (node.type === "ArrayExpression") return node.elements.every(n => !n || literalData(n));
    if (node.type === "UnaryExpression") return ["-", "+", "!", "~", "void"].includes(node.operator) && literalData(node.argument);
    return node.type === "ObjectExpression" && node.properties.every(p => p.type === "Property" &&
      !p.computed && !p.method && p.kind === "init" && (p.key.name || p.key.value) !== "__proto__" && literalData(p.value));
  };
  const bindsObject = node => { let found = false; walk(node, n => { if (n.type === "Identifier" && n.name === "Object") found = true; }); return found; };
  const declarative = node => {
    if (!node) return true;
    if (options.testNumericConstants && numericConstant(node)) return true;
    if (inert(node) || node.type === "Identifier") return true;
    if (node.type === "ArrayExpression") return node.elements.every(declarative);
    if (node.type === "ObjectExpression") return node.properties.every(p =>
      p.type === "Property" && !p.computed && p.kind === "init" && declarative(p.value));
    if (builtinObject && node.type === "CallExpression" && node.callee.type === "MemberExpression" &&
        !node.callee.computed && node.callee.object.name === "Object" && node.callee.property.name === "freeze" &&
        node.arguments.length === 1 && ["ObjectExpression", "ArrayExpression"].includes(node.arguments[0].type) &&
        literalData(node.arguments[0])) return true;
    if (node.type === "CallExpression" && node.callee.name === "require") return (
      node.arguments.length === 1 && node.arguments[0].type === "Literal" && typeof node.arguments[0].value === "string");
    if (node.type === "NewExpression" && ["Set", "Map"].includes(node.callee.name))
      return node.arguments.every(arg => arg.type === "ArrayExpression" && declarative(arg));
    return false;
  };
  const inspect = (name, active = new Set()) => {
    if (cache.has(name)) return cache.get(name);
    if (active.has(name)) return { pure: false, files: [name], externals: [] };
    const file = files[name];
    if (name.endsWith(".json")) {
      const result = { pure: true, files: [name], externals: [] }; cache.set(name, result); return result;
    }
    const ast = acorn.parse(file.source, { ecmaVersion: "latest", sourceType: "script" });
    builtinObject = true;
    walk(ast, node => {
      if (node.type === "VariableDeclarator" && bindsObject(node.id) ||
          ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"].includes(node.type) &&
            (bindsObject(node.id) || node.params.some(bindsObject)) ||
          ["ClassDeclaration", "ClassExpression"].includes(node.type) && bindsObject(node.id) ||
          node.type === "CatchClause" && bindsObject(node.param) ||
          node.type === "AssignmentExpression" && bindsObject(node.left) ||
          node.type === "UpdateExpression" && bindsObject(node.argument)) builtinObject = false;
    });
    let pure = ast.body.every(node =>
      node.type === "FunctionDeclaration" ||
      node.type === "ExpressionStatement" && node.directive ||
      node.type === "VariableDeclaration" && node.kind === "const" && node.declarations.every(d => declarative(d.init)) ||
      node.type === "ExpressionStatement" && node.expression.type === "AssignmentExpression" &&
        node.expression.operator === "=" &&
        (node.expression.left.type === "MemberExpression" &&
          (node.expression.left.object.name === "exports" ||
           node.expression.left.object.name === "module" && node.expression.left.property.name === "exports")) &&
        declarative(node.expression.right));
    const external = new Set();
    for (const statement of ast.body) {
      if (statement.type === "FunctionDeclaration") continue;
      const roots = statement.type === "VariableDeclaration"
        ? statement.declarations.map(d => d.init).filter(init => init && !["FunctionExpression", "ArrowFunctionExpression"].includes(init.type))
        : [statement];
      for (const root of roots) walk(root, node => {
        if (node.type === "CallExpression" && node.callee.name === "require" &&
            node.arguments.length === 1 && typeof node.arguments[0].value === "string" &&
            !node.arguments[0].value.startsWith(".") && !isBuiltin(node.arguments[0].value))
          external.add(name + ":initializer:" + hash(file.source.slice(statement.start, statement.end)));
      });
    }
    walk(ast, node => {
      if ((node.type === "FunctionDeclaration" || node.type === "VariableDeclarator") &&
          ["Set", "Map", "require"].includes(node.id?.name)) pure = false;
      if (node.type === "Identifier" && ["eval", "global", "globalThis"].includes(node.name)) pure = false;
      if (node.type === "CallExpression" && node.callee.name === "require" &&
          node.arguments.length === 1 && typeof node.arguments[0].value === "string" &&
          !node.arguments[0].value.startsWith(".") && !isBuiltin(node.arguments[0].value)) external.add(node.arguments[0].value);
    });
    let children;
    try { children = imports(ast, name); } catch (error) {
      if (error.message !== "Import dynamique") throw error;
      pure = false; children = Object.keys(files);
    }
    const reached = new Set([name]);
    for (const child of children) {
      if (active.has(child) || child === name) { pure = false; reached.add(child); continue; }
      const info = inspect(child, new Set([...active, name]));
      pure = pure && info.pure;
      info.files.forEach(f => reached.add(f));
      info.externals.forEach(f => external.add(f));
    }
    const result = { pure, files: [...reached].sort(), externals: [...external].sort() };
    cache.set(name, result); return result;
  };
  const signature = names => [...new Set(names.flatMap(n => inspect(n).files))].sort()
    .map(name => [name, files[name].sha || hash(files[name].source)]);
  return { imports, inspect, signature };
}

function registrationBranch(node) {
  const test = node?.test;
  if (!(node.type === "IfStatement" && !node.alternate && node.consequent.type === "BlockStatement" &&
    test?.type === "BinaryExpression" && test.operator === "===" &&
    test.left.type === "MemberExpression" && !test.left.computed &&
    test.left.object.name === "ENVIRONMENT" && test.right.type === "Literal")) return null;
  if (test.left.property.name === "projectId" && test.right.value === "livepalmes-test") return "test";
  if (test.left.property.name === "sportingDataSource" && test.right.value === "nap") return "nap";
  return null;
}

function fingerprints(source, common, files = {}, options = {}) {
  const ast = acorn.parse(source, { ecmaVersion: "latest", sourceType: "script" });
  const graph = moduleGraph(files, options);
  const owner = "functions/index.js";
  const groups = new Map();
  // Recognize declarations inside the two literal environment guards without
  // assuming either guard is true. Their condition remains in every guarded hash.
  // Unknown conditions, else branches and cross-export references stay broad.
  const branchShared = new Map();
  const entries = ast.body.flatMap(node => {
    const group = registrationBranch(node);
    if (!group) return [{ node, group: "global" }];
    if (!branchShared.has(group)) branchShared.set(group, []);
    branchShared.get(group).push(node.test);
    return node.consequent.body.map(child => ({ node: child, group }));
  });
  const share = (node, group) => (group === "global" ? shared : branchShared.get(group)).push(node);
  const exportGroups = new Map();
  const exports = new Map();
  const shared = [];
  const declarations = new Map();
  const allowedExportNodes = new Set();
  const factories = new Set();
  const secretFactories = new Set();
  const secretDeclarations = new Set();
  for (const { node } of entries) {
    if (node.type !== "VariableDeclaration" || node.kind !== "const") continue;
    for (const declaration of node.declarations) {
      const init = declaration.init;
      if (declaration.id.type === "ObjectPattern" && init?.type === "CallExpression" && init.callee.name === "require" &&
          init.arguments.length === 1 && init.arguments[0].value === "firebase-functions/params") {
        for (const prop of declaration.id.properties) {
          if (prop.type === "Property" && !prop.computed && prop.key.name === "defineSecret" && prop.value.type === "Identifier")
            secretFactories.add(prop.value.name);
        }
        secretDeclarations.add(declaration);
      }
      if (declaration.id.type !== "ObjectPattern" || init?.type !== "CallExpression" ||
        init.callee.name !== "require" || init.arguments.length !== 1 ||
        !/^firebase-functions\/v2\/(https|firestore|scheduler|tasks)$/.test(init.arguments[0].value || "")) continue;
      for (const prop of declaration.id.properties) {
        if (prop.type === "Property" && !prop.computed && registrations.has(prop.key.name) && prop.value.type === "Identifier") factories.add(prop.value.name);
      }
    }
  }
  let conservative = Boolean(options.testConservative);
  for (const { node, group } of entries) {
    if (group !== "nap") continue;
    const safeInitializer = init => !init || inert(init) ||
      init.type === "CallExpression" && init.callee.type === "Identifier" &&
        secretFactories.has(init.callee.name) && init.arguments.length === 1 &&
        init.arguments[0].type === "Literal" && typeof init.arguments[0].value === "string" ||
      init.type === "CallExpression" && init.callee.name === "require" &&
        init.arguments.length === 1 && typeof init.arguments[0].value === "string" &&
        init.arguments[0].value.startsWith(".") && Object.keys(files).length &&
        graph.imports(init, owner).every(name => graph.inspect(name).pure);
    // Extending recognition to the NAP guard must not isolate arbitrary
    // initializers that could affect even unguarded endpoints.
    if (node.type === "FunctionDeclaration" ||
        node.type === "VariableDeclaration" && node.declarations.every(d => safeInitializer(d.init))) continue;
    const expression = node.type === "ExpressionStatement" && node.expression;
    if (expression?.type === "AssignmentExpression" && expression.operator === "=" &&
        expression.left.type === "MemberExpression" && !expression.left.computed &&
        expression.left.object.name === "exports") continue; // registration checked below
    conservative = true;
  }
  for (const { node } of entries) {
    if (node.type === "FunctionDeclaration" && secretFactories.has(node.id?.name)) conservative = true;
    if (node.type === "VariableDeclaration") for (const declaration of node.declarations) {
      if (!secretDeclarations.has(declaration) && [...identifiers(declaration.id)].some(name => secretFactories.has(name))) conservative = true;
    }
  }
  for (const { node, group } of entries) {
    const a = node.type === "ExpressionStatement" && node.expression;
    const left = a && a.type === "AssignmentExpression" && a.operator === "=" && a.left;
    if (left && left.type === "MemberExpression" && !left.computed && left.object.name === "exports" && left.property.type === "Identifier") {
      const name = left.property.name;
      if (exports.has(name)) throw new Error("Export duplique");
      exports.set(name, node);
      exportGroups.set(name, group);
      allowedExportNodes.add(left.object);
      // Only known Firebase registrations, with no eager arbitrary calls in their arguments.
      const rhs = a.right;
      if (rhs.type !== "CallExpression" || !factories.has(rhs.callee.name)) conservative = true;
      for (const arg of rhs.arguments || []) {
        if (["ArrowFunctionExpression", "FunctionExpression", "Identifier", "Literal"].includes(arg.type)) continue;
        walk(arg, child => {
          // Firebase's statically named secret descriptor belongs to this endpoint.
          // Arbitrary option factories and dynamic secret names remain shared.
          const descriptor = child.type === "CallExpression" && child.callee.type === "Identifier" &&
            secretFactories.has(child.callee.name) && child.arguments.length === 1 &&
            child.arguments[0].type === "Literal" && typeof child.arguments[0].value === "string";
          if (["CallExpression", "NewExpression", "AssignmentExpression", "UpdateExpression"].includes(child.type) && !descriptor) conservative = true;
        });
      }
    } else if (node.type === "FunctionDeclaration" && node.id) {
      if (declarations.has(node.id.name)) throw new Error("Declaration dupliquee");
      declarations.set(node.id.name, node);
      groups.set(node.id.name, group);
    } else if (node.type === "VariableDeclaration" && node.kind === "const" &&
      node.declarations.length === 1 && node.declarations[0].id.type === "Identifier" && inert(node.declarations[0].init)) {
      const name = node.declarations[0].id.name;
      if (declarations.has(name)) throw new Error("Declaration dupliquee");
      declarations.set(name, node);
      groups.set(name, group);
    } else if (node.type === "VariableDeclaration" && node.kind === "const" && node.declarations.length === 1 &&
      node.declarations[0].init?.type === "CallExpression" && node.declarations[0].init.callee.name === "require" &&
      node.declarations[0].init.arguments.length === 1 && typeof node.declarations[0].init.arguments[0].value === "string" &&
      node.declarations[0].init.arguments[0].value.startsWith(".") && Object.keys(files).length &&
      graph.imports(node, owner).every(name => graph.inspect(name).pure)) {
      const id = node.declarations[0].id;
      const names = id.type === "Identifier" ? [id.name] : id.type === "ObjectPattern"
        ? id.properties.map(p => p.type === "Property" && p.value.type === "Identifier" ? p.value.name : null) : [];
      if (!names.length || names.some(n => !n)) { share(node, group); continue; }
      for (const name of names) {
        if (declarations.has(name)) throw new Error("Declaration dupliquee");
        declarations.set(name, node); groups.set(name, group);
      }
    } else share(node, group);
  }
  walk(ast, node => {
    // Aliased/cross-export references or dynamic execution defeat local independence.
    if (node.type === "Identifier" && ["eval", "Function", "module", "exports", "global", "globalThis", "__filename", "constructor"].includes(node.name) && !allowedExportNodes.has(node)) conservative = true;
    if (node.type === "MemberExpression" && node.computed && node.property.type === "Literal" && node.property.value === "constructor") conservative = true;
    if (node.type === "CallExpression" && node.callee.name === "require" &&
      (node.arguments.length !== 1 || node.arguments[0].type !== "Literal" ||
       typeof node.arguments[0].value !== "string" || ["vm", "node:vm"].includes(node.arguments[0].value))) conservative = true;
    if (node.type === "WithStatement") conservative = true;
  });
  if (!exports.size) throw new Error("Aucun export statique");
  const text = node => source.slice(node.start, node.end);
  const refs = new Map([...declarations].map(([name, node]) => [name, identifiers(node)]));
  const closure = (roots, group = "global") => {
    const reached = new Set();
    const pending = roots.flatMap(node => [...identifiers(node)]);
    while (pending.length) {
      const name = pending.pop();
      if (!declarations.has(name) || reached.has(name)) continue;
      if (groups.get(name) !== "global" && groups.get(name) !== group) continue;
      reached.add(name);
      pending.push(...refs.get(name));
    }
    return [...reached].sort();
  };
  // Eager initialization is common, including every helper it can reference.
  const commonNames = closure(shared);
  const moduleNames = nodes => Object.keys(files).length ? [...new Set(nodes.flatMap(node => graph.imports(node, owner)))] : [];
  const commonModules = moduleNames(shared.concat(commonNames.map(name => declarations.get(name))));
  // Dependency additions remain common when they change eager external imports.
  const externalImports = Object.keys(files).length ? [...new Set(moduleNames([ast]).flatMap(name => graph.inspect(name).externals))].sort() : [];
  const baseline = hash(JSON.stringify([common, conservative ? source :
    [shared.map(text), commonNames.map(name => [name, text(declarations.get(name))])],
    graph.signature(commonModules), externalImports]));
  const dependencies = {};
  const functions = {};
  for (const [name, node] of exports) {
    const group = exportGroups.get(name);
    const contextual = branchShared.get(group) || [];
    dependencies[name] = conservative ? [...declarations.keys()].sort() : closure([node, ...contextual], group);
    const modules = conservative ? Object.keys(files) : moduleNames([node, ...contextual, ...dependencies[name].map(dep => declarations.get(dep))]);
    functions[name] = hash(JSON.stringify([baseline, text(node),
      dependencies[name].map(dep => [dep, text(declarations.get(dep))]),
      contextual.map(text), graph.signature(modules)]));
  }
  return { mode: conservative ? "whole-backend" : "dependency-closure", functions, dependencies, commonDeclarations: commonNames };
}

// Only the two explicit retirement registries are selection-only. Keep every
// other declaration, metadata, helper and preparation script in the signature.
// Unexpected syntax or use of either registry falls back to the full source.
function retirementRegistrySignature(source) {
  try {
    const ast = acorn.parse(source, { ecmaVersion: "latest" });
    const names = new Set(["NAP_RETIRED_FUNCTIONS", "NAP_UNUSED_FUNCTIONS"]);
    const permitted = new Set();
    let setNode, exportObject;
    for (const node of ast.body) {
      if (node.type === "VariableDeclaration" && node.declarations.length === 1) {
        const d = node.declarations[0];
        if (names.has(d.id.name)) {
          const init = d.init;
          if (node.kind !== "const" || init?.type !== "CallExpression" ||
              init.callee?.object?.name !== "Object" || init.callee.property?.name !== "freeze" ||
              init.arguments.length !== 1 || init.arguments[0].type !== "ArrayExpression" ||
              !init.arguments[0].elements.every(e => e?.type === "Literal" && typeof e.value === "string")) return source;
          walk(node, n => permitted.add(n));
          init.arguments[0].elements = [];
        }
        if (d.id.name === "retiredNapNames") {
          if (d.init?.type !== "NewExpression" || d.init.callee.name !== "Set" || d.init.arguments.length !== 1) return source;
          const arg = d.init.arguments[0];
          const direct = arg.type === "Identifier" && arg.name === "NAP_RETIRED_FUNCTIONS";
          const combined = arg.type === "ArrayExpression" && arg.elements.length === 2 &&
            arg.elements.every((e, i) => e.type === "SpreadElement" && e.argument.name === ["NAP_RETIRED_FUNCTIONS", "NAP_UNUSED_FUNCTIONS"][i]);
          if (!direct && !combined) return source;
          walk(node, n => permitted.add(n));
          setNode = d.init;
        }
      }
      if (node.type === "ExpressionStatement" && node.expression.type === "AssignmentExpression" &&
          node.expression.left.object?.name === "module" && node.expression.left.property?.name === "exports") {
        exportObject = node.expression.right;
        if (exportObject.type !== "ObjectExpression") return source;
        for (const property of exportObject.properties) {
          if (names.has(property.key?.name)) {
            if (!property.shorthand || property.computed || property.type !== "Property") return source;
            walk(property, n => permitted.add(n));
          }
        }
      }
    }
    if (!setNode || !exportObject) return source;
    let unsafe = false;
    walk(ast, node => { if (node.type === "Identifier" && names.has(node.name) && !permitted.has(node)) unsafe = true; });
    if (unsafe) return source;
    ast.body = ast.body.filter(node => !(node.type === "VariableDeclaration" && node.declarations.length === 1 && node.declarations[0].id.name === "NAP_UNUSED_FUNCTIONS"));
    setNode.arguments = [{ type: "Identifier", name: "NAP_RETIRED_FUNCTIONS" }];
    exportObject.properties = exportObject.properties.filter(p => p.key?.name !== "NAP_UNUSED_FUNCTIONS");
    return JSON.stringify(ast, (key, value) => ["start", "end", "raw"].includes(key) ? undefined : value);
  } catch { return source; }
}

// Only this production-only entry is outside the common Functions index.
const HISTORY_IDENTITY_NAME = "manageNapHistoryIdentity";
const HISTORY_IDENTITY_ENTRY = "functions/nap-history-identity-production.js";
function historyIdentityFingerprint(files, common, readPreparation) {
  if (!files[HISTORY_IDENTITY_ENTRY]) return {};
  const packages = common.filter(row => /\tfunctions\/package(?:-lock)?\.json$/.test(row));
  if (packages.length !== 2) throw new Error("Dependances du service des identites inconnues");
  return { [HISTORY_IDENTITY_NAME]: hash(JSON.stringify([
    "history-identity-standalone-v1",
    moduleGraph(files).signature([HISTORY_IDENTITY_ENTRY]),
    packages,
    readPreparation()
  ])) };
}

function fromGit(root, sha) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error("SHA complet requis");
  const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  const source = git(["show", sha + ":functions/index.js"]);
  const lines = git(["ls-tree", "-r", sha, "--", "functions", "tools/prepare-production-functions.js", "tools/prepare-firebase-test-functions.js", "tools/firebase-test-backend-lots.js"])
    .split("\n").filter(line => line && !line.endsWith("\tfunctions/index.js") && !line.endsWith("/AGENTS.md")).sort();
  const files = {};
  for (const line of lines) {
    const [metadata, name] = line.split("\t");
    if (name.startsWith("functions/") && /\.(js|json)$/.test(name) && !/\/package(?:-lock)?\.json$/.test(name))
      files[name] = { sha: metadata.split(" ")[2], source: name.endsWith(".js") ? git(["show", sha + ":" + name]) : "" };
  }
  const tree = lines.filter(line => !files[line.split("\t")[1]]).map(line => {
    const name = line.split("\t")[1];
    return name === "tools/firebase-test-backend-lots.js"
      ? name + ":" + hash(retirementRegistrySignature(git(["show", sha + ":" + name]))) : line;
  }).sort(); // Normalize before sorting: a selection-only blob hash must not reorder the common signature.
  const result = fingerprints(source, tree, files);
  Object.assign(result.functions, historyIdentityFingerprint(files, tree,
    () => git(["rev-parse", sha + ":tools/prepare-history-identity-production.js"]).trim()));
  return result;
}
module.exports = { fingerprints, fromGit, retirementRegistrySignature, numericConstant, moduleGraph, historyIdentityFingerprint };
if (require.main === module) console.log(JSON.stringify(fromGit(process.argv[2], process.argv[3])));
