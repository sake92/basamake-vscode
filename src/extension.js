"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vscode = require("vscode");
const lc = require("vscode-languageclient/node");
const { resolveJarPath } = require("./download");
const { resolveJava } = require("./java");
const { launch, rerunLast, runAtCursor } = require("./launches");
const { showImplementations } = require("./implementations");
const { showParent } = require("./parent");
const { addArgumentLenses, runWithArguments } = require("./arguments");
const { terminate } = require("./process");
const { findLogFile } = require("./log");
const { Doctor } = require("./doctor");

/** @type {lc.LanguageClient | undefined} */
let client;
/** @type {import("child_process").ChildProcess | undefined} */
let serverProcess;

const JVM_ARGS_FILE_NAME = "jvmargs.txt";
const JVM_ARGS_DIR_NAME = ".basamake";
const PID_PLACEHOLDER = "# PID:       <pending>";

/**
 * Writes the JVM args mirror file `<workspace>/.basamake/jvmargs.txt`.
 * Java ignores `#` comment lines, so the file doubles as a readable
 * "which server is this" note: workspace, jar, start time, and PID
 * (filled in after spawn).
 * Returns the absolute file path, or undefined if writing failed
 * (caller then falls back to inline JVM args).
 */
function writeJvmArgsFile(workspacePath, jarPath, jvmArgs) {
  const dir = path.join(workspacePath, JVM_ARGS_DIR_NAME);
  const file = path.join(dir, JVM_ARGS_FILE_NAME);
  const lines = [
    "# basamake-vscode server mirror - safe to delete, regenerated on start",
    `# Workspace: ${workspacePath}`,
    `# Server:    ${jarPath}`,
    `# Started:   ${new Date().toLocaleString()}`,
    PID_PLACEHOLDER,
    "# --- JVM args below (informational; edit does nothing) ---",
    ...jvmArgs,
    "",
  ];
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, lines.join("\n"), "utf8");
    return file;
  } catch (_) {
    return undefined;
  }
}

/**
 * Absolute path of the workspace to hand to the basamake server.
 * Uses the first workspace folder; falls back to the active file's
 * directory when no folder is open. Returns undefined if neither exists.
 */
function getWorkspacePath() {
  const folders = vscode.workspace.workspaceFolders;
  if (folders && folders.length > 0) {
    return folders[0].uri.fsPath;
  }
  const activeDoc = vscode.window.activeTextEditor?.document;
  if (activeDoc && activeDoc.uri.scheme === "file") {
    return path.dirname(activeDoc.uri.fsPath);
  }
  return undefined;
}

/** For the doctor: `{java?, jarPath?, problem?}` of the last start. */
let lastStartInfo = {};

/** Starts and restarts run one after the other. */
let lastStart = Promise.resolve();

/** Called when extension activates. */
async function activate(context) {
  const outputChannel = vscode.window.createOutputChannel("Basamake");
  const fileEvents = vscode.workspace.createFileSystemWatcher("**/*.{scala,sc,java}");
  const start = () => startServer(context, outputChannel, fileEvents);
  context.subscriptions.push(outputChannel, fileEvents);

  // registered before the server starts, so that a failed start can be looked into and retried
  registerCommands(context, outputChannel, () => {
    lastStart = lastStart.then(stopServer).then(start);
    return lastStart;
  });

  lastStart = start();
  await lastStart;
}

function registerCommands(context, outputChannel, restart) {
  const argFilesDir = context.globalStorageUri.fsPath;
  const register = (id, handler) =>
    context.subscriptions.push(vscode.commands.registerCommand(id, handler));

  const memory = context.workspaceState;
  register("basamake.run", (lens) => launch(vscode, client, argFilesDir, memory, "run", lens));
  register("basamake.test", (lens) => launch(vscode, client, argFilesDir, memory, "test", lens));
  register("basamake.rerunLast", () => rerunLast(vscode, client, argFilesDir, memory));
  register("basamake.runAtCursor", () => runAtCursor(vscode, client, argFilesDir, memory));
  register("basamake.runWithArguments", (lens) => runWithArguments(vscode, client, argFilesDir, memory, lens));
  register("basamake.showImplementations", (lens) => showImplementations(vscode, lens));
  register("basamake.showParent", (lens) => showParent(vscode, client, lens));
  const doctor = new Doctor(vscode, () => client, () => ({ ...lastStartInfo, running: client?.isRunning() ?? false }));
  context.subscriptions.push(doctor);
  // the server's own commands, such as basamake.doctor, are registered by the language client
  register("basamake.showDoctor", () => doctor.show());
  register("basamake.doctorRestartBuildServer", (bspFile) => doctor.restartBuildServer(bspFile));
  register("basamake.doctorStopBuildServer", (bspFile) => doctor.stopBuildServer(bspFile));
  register("basamake.openConfig", () => doctor.openConfig());
  register("basamake.openSettings", () =>
    vscode.commands.executeCommand("workbench.action.openSettings", "@ext:sake92.basamake-vscode")
  );
  register("basamake.restartServer", async () => {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: "Restarting Basamake" },
      restart
    );
    await doctor.refresh();
  });
  register("basamake.showLog", async () => {
    const logFile = findLogFile(getWorkspacePath());
    if (logFile) await vscode.window.showTextDocument(vscode.Uri.file(logFile));
    else outputChannel.show();
  });
}

/** Starts the server with the current settings. Problems are shown to the user, not thrown. */
async function startServer(context, outputChannel, fileEvents) {
  lastStartInfo = { problem: "starting" };

  // Java first: no point downloading a 60MB jar without a JVM to run it.
  const config = vscode.workspace.getConfiguration("basamake");
  const javaHome = config.get("javaHome", "");
  let java;
  try {
    java = await resolveJava({ javaHome });
  } catch (err) {
    lastStartInfo = { problem: err.message };
    // not awaited: a restart has to work while the message is still open
    vscode.window.showErrorMessage(err.message, "Open Settings").then((pick) => {
      if (pick === "Open Settings") {
        vscode.commands.executeCommand("workbench.action.openSettings", "basamake.javaHome");
      }
    });
    return; // do not start server
  }
  lastStartInfo.java = java;
  outputChannel.appendLine(`Using Java: ${java.command} (${java.version}, via ${java.source})`);

  let jarPath;
  try {
    jarPath = await resolveJarPath(context);
    lastStartInfo.jarPath = jarPath;
  } catch (err) {
    lastStartInfo.problem = err.message;
    vscode.window.showErrorMessage(err.message);
    return; // do not start server
  }

  const jvmArgs = config.get("jvmArgs"); // the defaults are in package.json

  // lmdbjava (used for the dep/JDK symbol index cache) needs these on JDK 17+.
  const requiredJvmArgs = [
    "--add-opens=java.base/java.nio=ALL-UNNAMED",
    "--add-opens=java.base/sun.nio.ch=ALL-UNNAMED",
  ];

  // basamake expects --workspace as the first program argument.
  // Absolute path of the first workspace folder; fall back to the
  // active file's directory when no folder is open.
  const workspacePath = getWorkspacePath();
  const allJvmArgs = [...requiredJvmArgs, ...jvmArgs];

  // Mirror the JVM args into a workspace file and pass them via
  // `java @file` so the file can be opened at a glance to see
  // which server is running here. On failure, fall back to inline args.
  let jvmArgsFile;
  if (workspacePath) {
    jvmArgsFile = writeJvmArgsFile(workspacePath, jarPath, allJvmArgs);
    if (!jvmArgsFile) {
      vscode.window.showWarningMessage(
        "Basamake: could not write .basamake/jvmargs.txt, using inline JVM args."
      );
    }
  }

  let args;
  if (jvmArgsFile) {
    args = [`@${jvmArgsFile}`, "-jar", jarPath];
  } else {
    args = [...allJvmArgs, "-jar", jarPath];
  }
  if (workspacePath) {
    args.push("--workspace", workspacePath);
  }

  const serverOptions = {
    command: java.command,
    args,
    transport: lc.TransportKind.stdio,
  };

  const clientOptions = {
    // makes the server send "▶ Run", "▶ Test", "N implementations" and "↑ parent" code lenses,
    // handled by basamake.run, basamake.test, basamake.showImplementations and basamake.showParent below
    initializationOptions: { runCommands: true, testCommands: true, singleTests: true, implementationLenses: true, parentLenses: true },
    documentSelector: [
      { scheme: "file", language: "scala" },
      { scheme: "file", language: "java" },
    ],
    synchronize: { fileEvents },
    middleware: {
      provideCodeLenses: async (document, token, next) => addArgumentLenses(await next(document, token)),
    },
    // else each start would add another "Basamake" output channel
    outputChannel,
  };

  client = new lc.LanguageClient(
    "basamake",
    "Basamake",
    serverOptions,
    clientOptions
  );

  try {
    await client.start();
  } catch (err) {
    serverProcess = client._serverProcess;
    lastStartInfo.problem = `failed to start: ${err.message}`;
    outputChannel.appendLine(`Server start failed: ${err.message}`);
    vscode.window.showErrorMessage(`Basamake: failed to start the language server — ${err.message}`);
    return;
  }
  serverProcess = client._serverProcess;
  delete lastStartInfo.problem;

  // Fill in the PID of the just-started server (java reads the file
  // only at launch, so this is safe). Skip silently if the file was
  // deleted or hand-edited in the meantime.
  if (jvmArgsFile && serverProcess && serverProcess.pid) {
    try {
      const content = fs.readFileSync(jvmArgsFile, "utf8");
      const updated = content.replace(
        PID_PLACEHOLDER,
        `# PID:       ${serverProcess.pid}`
      );
      if (updated !== content) {
        fs.writeFileSync(jvmArgsFile, updated, "utf8");
      }
    } catch (_) {
      // File gone or unreadable - nothing to do.
    }
  }

  // AI added, no idea if needed
  // Defense-in-depth: kill the server process if this extension is disposed.
  /*context.subscriptions.push({
    dispose: () => {
      if (serverProcess && serverProcess.pid) {
        try {
          serverProcess.kill("SIGKILL");
        } catch (_) {
          // Already dead — that is the goal.
        }
      }
    },
  });*/

  vscode.window.showInformationMessage("Basamake started");
}

/** Stops the server, if there is one, and waits until its process is gone. */
async function stopServer() {
  const stopping = client;
  // the client starts a new process by itself when the server crashes, so ask it first
  const child = stopping?._serverProcess ?? serverProcess;
  client = undefined;
  serverProcess = undefined;

  // Attempt graceful LSP shutdown
  if (stopping) {
    try {
      await Promise.race([
        stopping.stop(),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("client stop timed out")), 1000),
        ),
      ]);
    } catch (_) {
      // stop() timed out or failed — expected during fast shutdown.
    }
  }

  // Guarantee: kill the JVM process NOW, not seconds from now.
  if (child?.pid) await terminate(child);
}

/** Called when extension deactivates. */
function deactivate() {
  return stopServer();
}

module.exports = { activate, deactivate };
