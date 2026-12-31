"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { addArgumentLenses, parseArguments, runWithArguments } = require("../src/arguments");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "basamake-arguments-"));
test.after(() => fs.rmSync(dir, { recursive: true }));

test("arguments are split like in a terminal", () => {
  const cases = [
    ["", []],
    ["  a   b ", ["a", "b"]],
    [`--name "Ada Lovelace" 'x y'`, ["--name", "Ada Lovelace", "x y"]],
    [`--name="Ada L" ""`, ["--name=Ada L", ""]],
    [`"say \\"hi\\"" C:\\dir\\file`, ['say "hi"', "C:\\dir\\file"]],
    [`"it's"`, ["it's"]],
  ];
  for (const [text, expected] of cases) assert.deepStrictEqual(parseArguments(text), expected, text);
  assert.throws(() => parseArguments('a "b'), /closing "/);
});

const main = (mainClass) => ({
  command: { command: "basamake.run", arguments: [{ uri: "file:///Main.scala", mainClass, targets: [{ id: "//app", name: "app" }] }] },
});

function fake({ lenses, input, pick }) {
  const calls = { messages: [], tasks: [], inputs: [] };
  const vscode = {
    window: {
      activeTextEditor: { document: { uri: "file:///Main.scala" } },
      showInformationMessage: (m) => calls.messages.push(m),
      showQuickPick: async (items) => items.find((i) => i.label === pick),
      showInputBox: async (options) => (calls.inputs.push(options.value), input),
      withProgress: (_, body) => body(),
    },
    commands: { executeCommand: async () => lenses },
    workspace: { saveAll: async () => true },
    tasks: { executeTask: async (t) => calls.tasks.push(t.execution.args) },
    ProgressLocation: {},
    TaskScope: {},
    Task: class { constructor(...a) { this.execution = a[4]; } },
    ProcessExecution: class { constructor(_, args) { this.args = args; } },
  };
  return { vscode, calls };
}

const client = { sendRequest: async (_, p) => ({ java: "java", mainClass: p.arguments[0].mainClass, classpath: [], jvmOptions: [], env: {} }) };

function memento() {
  const values = new Map();
  return { get: (k, d) => values.get(k) ?? d, update: async (k, v) => void values.set(k, v) };
}

test("arguments reach the app and are suggested again, per main class", async () => {
  const memory = memento();
  const lenses = [main("a.One"), { command: { command: "basamake.test", arguments: [{}] } }, main("a.Two")];
  const first = fake({ lenses, pick: "a.Two", input: `x "y z"` });
  await runWithArguments(first.vscode, client, dir, memory);
  assert.deepStrictEqual(first.calls.tasks[0].slice(1), ["a.Two", "x", "y z"]);

  const again = fake({ lenses, pick: "a.Two" });
  await runWithArguments(again.vscode, client, dir, memory);
  assert.deepStrictEqual(again.calls.inputs, [`x "y z"`]);
  assert.strictEqual(again.calls.tasks.length, 0, "dismissed");

  const other = fake({ lenses, pick: "a.One" });
  await runWithArguments(other.vscode, client, dir, memory);
  assert.deepStrictEqual(other.calls.inputs, [""]);
});

test("each Run lens is followed by one that asks for the arguments of that main class", async () => {
  const testLens = { command: { command: "basamake.test", arguments: [{}] } };
  const range = { start: { line: 3 } };
  const lenses = addArgumentLenses([testLens, { range, ...main("a.One") }, main("a.Two")]);
  const commands = lenses.map((l) => l.command.command);
  assert.deepStrictEqual(commands, [
    "basamake.test", "basamake.run", "basamake.runWithArguments", "basamake.run", "basamake.runWithArguments",
  ]);
  assert.strictEqual(lenses[2].range, range);
  assert.strictEqual(addArgumentLenses(undefined), undefined);

  const { vscode, calls } = fake({ lenses: [], input: "x" });
  await runWithArguments(vscode, client, dir, memento(), ...lenses[4].command.arguments);
  assert.deepStrictEqual(calls.tasks[0].slice(1), ["a.Two", "x"]);
});

test("a file without main classes gets an explanation", async () => {
  const { vscode, calls } = fake({ lenses: [] });
  await runWithArguments(vscode, client, dir, memento());
  assert.strictEqual(calls.messages.length, 1);
  assert.strictEqual(calls.inputs.length, 0);
});
