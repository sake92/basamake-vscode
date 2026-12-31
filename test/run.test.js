"use strict";

const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { runMain, runTest, writeArgFile } = require("../src/run");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "basamake-run-"));
test.after(() => fs.rmSync(dir, { recursive: true }));

const resolved = {
  java: "/jdk/bin/java",
  mainClass: "a.Main",
  classpath: ["/a b/classes", "/libs/x.jar"],
  jvmOptions: ["-Xmx1g"],
  cwd: "/work",
  env: { K: "V" },
};

function fakeVscode({ pick, saved = true } = {}) {
  const calls = { errors: [], tasks: [], picks: 0 };
  return {
    calls,
    window: {
      showQuickPick: async (items) => {
        calls.picks++;
        return items.find((i) => i.label === pick);
      },
      showErrorMessage: (m) => calls.errors.push(m),
      withProgress: (_, body) => body(),
    },
    workspace: { saveAll: async () => saved },
    tasks: { executeTask: async (t) => calls.tasks.push(t) },
    ProgressLocation: { Window: 10 },
    TaskScope: { Workspace: 2 },
    Task: class {
      constructor(definition, scope, name, source, execution) {
        Object.assign(this, { definition, scope, name, source, execution });
      }
    },
    ProcessExecution: class {
      constructor(command, args, options) {
        Object.assign(this, { command, args, options });
      }
    },
  };
}

const lens = (...names) => ({
  uri: "file:///Main.scala",
  mainClass: "a.Main",
  targets: names.map((n) => ({ id: `//${n}`, name: n })),
});

test("a real java reads the classpath from the argfile, special characters included", () => {
  const classpath = [path.join(dir, "a b"), path.join(dir, 'back\\slash "quoted"')];
  const file = writeArgFile(dir, "file:///Main.scala", { id: "//app" }, "a.Main", classpath);
  const main = path.join(dir, "Main.java");
  fs.writeFileSync(
    main,
    'class Main { public static void main(String[] a) { System.out.print(System.getProperty("java.class.path")); } }'
  );
  const out = execFileSync("java", [`@${file}`, main], { encoding: "utf8" });
  assert.strictEqual(out, classpath.join(path.delimiter));
});

test("a single target runs without asking", async () => {
  const vscode = fakeVscode();
  await runMain(vscode, { sendRequest: async () => resolved }, dir, lens("app"));
  assert.strictEqual(vscode.calls.picks, 0);
  const { command, args, options } = vscode.calls.tasks[0].execution;
  assert.strictEqual(command, "/jdk/bin/java");
  assert.deepStrictEqual([args[0], args[2]], ["-Xmx1g", "a.Main"]);
  assert.ok(fs.existsSync(args[1].slice(1)));
  assert.deepStrictEqual(options, { cwd: "/work", env: { K: "V" } });
});

test("a test suite is resolved by name and gets the runner's arguments", async () => {
  const vscode = fakeVscode();
  const requests = [];
  const client = {
    sendRequest: async (_, p) => (requests.push(p), { ...resolved, mainClass: "runner.Main", arguments: ["-s", "a.Suite"] }),
  };
  await runTest(vscode, client, dir, { uri: "file:///Suite.scala", suite: "a.Suite", targets: [{ id: "//app-test", name: "app-test" }] });
  assert.deepStrictEqual(requests, [
    { command: "basamake.resolveTest", arguments: [{ uri: "file:///Suite.scala", suite: "a.Suite", target: "//app-test" }] },
  ]);
  const [task] = vscode.calls.tasks;
  assert.deepStrictEqual(task.definition, { type: "basamake-test", suite: "a.Suite", target: "//app-test" });
  assert.strictEqual(task.name, "a.Suite");
  assert.deepStrictEqual(task.execution.args.slice(2), ["runner.Main", "-s", "a.Suite"]);
});

test("a single test is resolved with its suite and named after itself", async () => {
  const vscode = fakeVscode();
  const requests = [];
  const client = { sendRequest: async (_, p) => (requests.push(p.arguments[0]), resolved) };
  const targets = [{ id: "//app-test", name: "app-test" }];
  await runTest(vscode, client, dir, { uri: "file:///Suite.scala", suite: "a.Suite", test: "adds (1)", targets });
  assert.deepStrictEqual(requests, [{ uri: "file:///Suite.scala", suite: "a.Suite", test: "adds (1)", target: "//app-test" }]);
  const [task] = vscode.calls.tasks;
  assert.deepStrictEqual(task.definition, { type: "basamake-test", suite: "a.Suite", test: "adds (1)", target: "//app-test" });
  assert.strictEqual(task.name, "adds (1)");
});

test("several targets: the picked one is resolved, dismissing runs nothing", async () => {
  const requests = [];
  const client = { sendRequest: async (_, p) => (requests.push(p.arguments[0].target), resolved) };
  await runMain(fakeVscode({ pick: "app-3" }), client, dir, lens("app-2.13", "app-3"));
  assert.deepStrictEqual(requests, ["//app-3"]);
  const dismissed = fakeVscode();
  await runMain(dismissed, client, dir, lens("app-2.13", "app-3"));
  assert.strictEqual(requests.length, 1);
  assert.strictEqual(dismissed.calls.tasks.length, 0);
});

test("a server error is shown and nothing runs", async () => {
  const vscode = fakeVscode();
  const client = { sendRequest: async () => { throw new Error("compilation failed"); } };
  await runMain(vscode, client, dir, lens("app"));
  assert.deepStrictEqual(vscode.calls.errors, ["compilation failed"]);
  assert.strictEqual(vscode.calls.tasks.length, 0);
});
