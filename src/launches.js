"use strict";

const { pickTarget, runMain, runTest } = require("./run");

const LAST_LAUNCH = "lastLaunch";

/**
 * Runs the main class or test of `lens` and remembers it for rerunLast, with the chosen build
 * target. `memory` is a vscode.Memento, so it is remembered after a restart too.
 */
async function launch(vscode, client, argFilesDir, memory, type, lens, programArguments = []) {
  const target = await pickTarget(vscode, lens);
  if (!target) return;
  const last = { type, lens: { ...lens, targets: [target] }, programArguments };
  // before it runs: rerunning is most useful after a compile error
  await memory.update(LAST_LAUNCH, last);
  await start(vscode, client, argFilesDir, last);
}

/** Runs the app or test that was started last, from any file. */
async function rerunLast(vscode, client, argFilesDir, memory) {
  const last = memory.get(LAST_LAUNCH);
  if (last) await start(vscode, client, argFilesDir, last);
  else vscode.window.showInformationMessage("Basamake: nothing to rerun yet. Run an app or a test first.");
}

/** Clicks the closest "▶ Run" or "▶ Test" code lens at or above the cursor, else the first one below. */
async function runAtCursor(vscode, client, argFilesDir, memory) {
  const editor = vscode.window.activeTextEditor;
  const lenses = editor
    ? await vscode.commands.executeCommand("vscode.executeCodeLensProvider", editor.document.uri)
    : [];
  const types = { "basamake.run": "run", "basamake.test": "test" };
  const launchable = (lenses ?? [])
    .filter((l) => types[l.command?.command])
    .sort((a, b) => a.range.start.line - b.range.start.line);
  const line = editor?.selection.active.line;
  const lens = launchable.filter((l) => l.range.start.line <= line).pop() ?? launchable[0];
  if (!lens) {
    vscode.window.showInformationMessage(
      "Basamake: nothing to run in the current file. Apps and tests are found after their module compiles."
    );
    return;
  }
  await launch(vscode, client, argFilesDir, memory, types[lens.command.command], lens.command.arguments[0]);
}

function start(vscode, client, argFilesDir, { type, lens, programArguments }) {
  return type === "test"
    ? runTest(vscode, client, argFilesDir, lens)
    : runMain(vscode, client, argFilesDir, lens, programArguments);
}

module.exports = { launch, rerunLast, runAtCursor };
