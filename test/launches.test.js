"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { launch, rerunLast, runAtCursor } = require("../src/launches");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "basamake-launches-"));
test.after(() => fs.rmSync(dir, { recursive: true }));

function memento() {
  const values = new Map();
  // VS Code keeps values as JSON
  return { get: (k) => values.has(k) ? JSON.parse(values.get(k)) : undefined, update: async (k, v) => void values.set(k, JSON.stringify(v)) };
}

function fake({ lenses = [], line = 0, pick } = {}) {
  const calls = { messages: [], tasks: [], picks: 0, requests: [] };
  const vscode = {
    window: {
      activeTextEditor: { document: { uri: "file:///Suite.scala" }, selection: { active: { line } } },
      showInformationMessage: (m) => calls.messages.push(m),
      showErrorMessage: (m) => calls.messages.push(m),
      showQuickPick: async (items) => (calls.picks++, items.find((i) => i.label === pick)),
      withProgress: (_, body) => body(),
    },
    commands: { executeCommand: async () => lenses },
    workspace: { saveAll: async () => true },
    tasks: { executeTask: async (t) => calls.tasks.push(t.execution.args.slice(1)) },
    ProgressLocation: {},
    TaskScope: {},
    Task: class { constructor(...a) { this.execution = a[4]; } },
    ProcessExecution: class { constructor(_, args) { this.args = args; } },
  };
  const client = {
    sendRequest: async (_, p) => {
      calls.requests.push(p.arguments[0]);
      if (calls.compileError) throw new Error("compilation failed");
      return { java: "java", mainClass: "M", classpath: [], jvmOptions: [], env: {} };
    },
  };
  return { vscode, client, calls };
}

const target = (name) => ({ id: `//${name}`, name });
const testLens = (line, name) => ({
  range: { start: { line } },
  command: { command: "basamake.test", arguments: [{ uri: "file:///Suite.scala", suite: "a.Suite", test: name, targets: [target("t")] }] },
});

test("rerun repeats the last launch with its target and arguments, without asking", async () => {
  const memory = memento();
  const { vscode, client, calls } = fake({ pick: "app-3" });
  await rerunLast(vscode, client, dir, memory);
  assert.match(calls.messages[0], /nothing to rerun/);

  const lens = { uri: "file:///Main.scala", mainClass: "a.Main", targets: [target("app-2.13"), target("app-3")] };
  await launch(vscode, client, dir, memory, "run", lens, ["x y"]);
  await rerunLast(vscode, client, dir, memory);
  assert.strictEqual(calls.picks, 1);
  assert.deepStrictEqual(calls.requests.map((r) => r.target), ["//app-3", "//app-3"]);
  assert.deepStrictEqual(calls.tasks, [["M", "x y"], ["M", "x y"]]);
});

test("a launch that did not compile can be rerun; a dismissed one is not remembered", async () => {
  const memory = memento();
  const { vscode, client, calls } = fake();
  calls.compileError = true;
  await launch(vscode, client, dir, memory, "test", testLens(0, "adds").command.arguments[0]);
  assert.strictEqual(calls.tasks.length, 0);
  await launch(vscode, client, dir, memory, "run", { uri: "u", mainClass: "b.B", targets: [target("a"), target("b")] });
  calls.compileError = false;
  await rerunLast(vscode, client, dir, memory);
  assert.strictEqual(calls.tasks.length, 1);
  assert.strictEqual(calls.requests.at(-1).test, "adds");
});

test("the closest test at or above the cursor runs, else the first one", async () => {
  const lenses = [testLens(8, "second"), { range: { start: { line: 9 } }, command: { command: "basamake.showParent" } }, testLens(3, "first")];
  for (const [line, expected] of [[0, "first"], [3, "first"], [7, "first"], [8, "second"], [20, "second"]]) {
    const { vscode, client, calls } = fake({ lenses, line });
    await runAtCursor(vscode, client, dir, memento());
    assert.strictEqual(calls.requests[0].test, expected, `line ${line}`);
  }
  const { vscode, client, calls } = fake();
  await runAtCursor(vscode, client, dir, memento());
  assert.match(calls.messages[0], /nothing to run/);
});
