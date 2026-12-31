"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

/**
 * Writes the classpath to a java `@argfile`, since it can exceed command-line
 * limits. Each main class or test suite of a target reuses one file. Returns its path.
 */
function writeArgFile(dir, uri, target, className, classpath) {
  const key = JSON.stringify([uri, target.id, className]);
  const hash = crypto.createHash("sha256").update(key).digest("hex").slice(0, 16);
  const file = path.join(dir, `run-${hash}.args`);
  // inside quotes java treats a backslash as an escape
  const quoted = classpath.join(path.delimiter).replace(/[\\"]/g, "\\$&");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, `-cp "${quoted}"\n`, "utf8");
  return file;
}

/**
 * Handles a click on a "▶ Run" code lens.
 * `lens` is `{uri, mainClass, targets: [{id, name}]}`, `argFilesDir` is ours to write to.
 * `programArguments` are passed to the main class.
 */
function runMain(vscode, client, argFilesDir, lens, programArguments = []) {
  return launch(vscode, client, argFilesDir, lens, {
    className: lens.mainClass,
    classField: "mainClass",
    command: "basamake.resolveRun",
    taskType: "basamake-run",
    programArguments,
  });
}

/**
 * Handles a click on a "▶ Test" code lens.
 * `lens` is `{uri, suite, test?, targets: [{id, name}]}`, where `test` is a single test of the
 * suite. `argFilesDir` is ours to write to.
 */
function runTest(vscode, client, argFilesDir, lens) {
  return launch(vscode, client, argFilesDir, lens, {
    className: lens.suite,
    classField: "suite",
    command: "basamake.resolveTest",
    taskType: "basamake-test",
    test: lens.test,
  });
}

/** The build target to run `lens` from; asks when there are several. Undefined when dismissed. */
async function pickTarget(vscode, lens) {
  if (lens.targets.length === 1) return lens.targets[0];
  const pick = await vscode.window.showQuickPick(
    lens.targets.map((t) => ({ label: t.name, target: t })),
    { placeHolder: `Run ${lens.test ?? lens.suite ?? lens.mainClass} from which build target?` }
  );
  return pick?.target;
}

/** Compiles `className`, then starts it in a terminal. `classField` is its name in the server's protocol. */
async function launch(vscode, client, argFilesDir, lens, { className, classField, command, taskType, test, programArguments = [] }) {
  const label = test ?? className;
  // absent rather than undefined, which would become null in JSON
  const names = { [classField]: className, ...(test === undefined ? {} : { test }) };
  const target = await pickTarget(vscode, lens);
  if (!target) return;

  // the build compiles files as saved on disk
  if (!(await vscode.workspace.saveAll(false))) return;

  let resolved;
  let argFile;
  try {
    resolved = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: `Compiling ${className}` },
      () =>
        client.sendRequest("workspace/executeCommand", {
          command,
          arguments: [{ uri: lens.uri, ...names, target: target.id }],
        })
    );
    argFile = writeArgFile(argFilesDir, lens.uri, target, className, resolved.classpath);
  } catch (err) {
    vscode.window.showErrorMessage(err.message);
    return;
  }

  const args = [...resolved.jvmOptions, `@${argFile}`, resolved.mainClass, ...(resolved.arguments ?? []), ...programArguments];
  const task = new vscode.Task(
    { type: taskType, ...names, target: target.id },
    vscode.TaskScope.Workspace,
    label,
    "basamake",
    new vscode.ProcessExecution(resolved.java, args, { cwd: resolved.cwd, env: resolved.env })
  );
  task.presentationOptions = { focus: true, clear: true };
  await vscode.tasks.executeTask(task);
}

module.exports = { pickTarget, runMain, runTest, writeArgFile };
