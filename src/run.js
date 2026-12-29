"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

/**
 * Writes the classpath to a java `@argfile`, since it can exceed command-line
 * limits. Each main class of a target reuses one file. Returns its path.
 */
function writeArgFile(dir, lens, target, classpath) {
  const key = JSON.stringify([lens.uri, target.id, lens.mainClass]);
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
 */
async function runMain(vscode, client, argFilesDir, lens) {
  let target = lens.targets[0];
  if (lens.targets.length > 1) {
    const pick = await vscode.window.showQuickPick(
      lens.targets.map((t) => ({ label: t.name, target: t })),
      { placeHolder: `Run ${lens.mainClass} from which build target?` }
    );
    if (!pick) return;
    target = pick.target;
  }

  // the build compiles files as saved on disk
  if (!(await vscode.workspace.saveAll(false))) return;

  let resolved;
  let argFile;
  try {
    resolved = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: `Compiling ${lens.mainClass}` },
      () =>
        client.sendRequest("workspace/executeCommand", {
          command: "basamake.resolveRun",
          arguments: [{ uri: lens.uri, mainClass: lens.mainClass, target: target.id }],
        })
    );
    argFile = writeArgFile(argFilesDir, lens, target, resolved.classpath);
  } catch (err) {
    vscode.window.showErrorMessage(err.message);
    return;
  }

  const args = [...resolved.jvmOptions, `@${argFile}`, resolved.mainClass];
  const task = new vscode.Task(
    { type: "basamake-run", mainClass: lens.mainClass, target: target.id },
    vscode.TaskScope.Workspace,
    lens.mainClass,
    "basamake",
    new vscode.ProcessExecution(resolved.java, args, { cwd: resolved.cwd, env: resolved.env })
  );
  task.presentationOptions = { focus: true, clear: true };
  await vscode.tasks.executeTask(task);
}

module.exports = { runMain, writeArgFile };
