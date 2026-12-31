"use strict";

const path = require("node:path");

const REFRESH_MS = 2000;
const DOCS = "https://sake92.github.io/basamake";

const escape = (text) =>
  String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A link that runs one of COMMANDS; the page has no scripts. */
function button(title, command, ...args) {
  const query = args.length ? `?${encodeURIComponent(JSON.stringify(args))}` : "";
  return `<a class="button" href="command:${command}${escape(query)}">${escape(title)}</a>`;
}

/** The only commands that links in the page can run. */
const COMMANDS = [
  "basamake.restartServer",
  "basamake.showLog",
  "basamake.openConfig",
  "basamake.openSettings",
  "basamake.doctorRestartBuildServer",
  "basamake.doctorStopBuildServer",
];

const ok = (text) => `<span class="ok">✓</span> ${escape(text)}`;
const bad = (text) => `<span class="bad">✗</span> ${escape(text)}`;
const neutral = (text) => `<span class="neutral">○</span> ${escape(text)}`;
const row = (name, value) => `<tr><th>${escape(name)}</th><td>${value}</td></tr>`;

/**
 * `server` is what the extension knows: `{running, problem?, java?: {command, version, source}, jarPath?}`.
 * `report` is the server's answer to basamake.doctor (Doctor.scala), or undefined with a `reportProblem`.
 */
function render({ server, report, reportProblem }) {
  const usage = report && `${report.java.usedHeapMb} of at most ${report.java.maxHeapMb} MB`;
  const setup = [
    row("Server", server.running ? ok("running") : bad(server.problem ?? "not running")),
    server.jarPath && row("Server file", `<span title="${escape(server.jarPath)}">${escape(path.basename(server.jarPath))}</span>`),
    server.java && row("Java", escape(`${server.java.version}, from ${server.java.source}`)),
    report && row("Memory", escape(usage)),
    report && row("Workspace", escape(report.workspace)),
    report && row("Configuration", report.configProblem ? bad(`cannot be read, using the defaults: ${report.configProblem}`) : ok("fine")),
    report && row("Index of your code", report.indexed ? ok("complete") : neutral("in progress")),
    reportProblem && row("Details", bad(reportProblem)),
  ].filter(Boolean);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
<title>Basamake Doctor</title>
<style>
  body { padding: 0 1.5rem 2rem; max-width: 60rem; line-height: 1.5; }
  h2 { margin: 2rem 0 .5rem; }
  h3 { margin: 1.5rem 0 .5rem; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; vertical-align: top; padding: .3rem 1rem .3rem 0; border-bottom: 1px solid var(--vscode-panel-border); }
  th { font-weight: 600; }
  .setup th { width: 11rem; }
  pre { white-space: pre-wrap; padding: .6rem; background: var(--vscode-textCodeBlock-background); }
  .ok { color: var(--vscode-testing-iconPassed); }
  .bad { color: var(--vscode-testing-iconFailed); }
  .neutral, .hint { color: var(--vscode-descriptionForeground); }
  .button { display: inline-block; margin: 0 .4rem .4rem 0; padding: .25rem .8rem; border-radius: 4px; text-decoration: none;
    /* Some themes give buttons the color of the page, so the border comes from the text color. */
    border: 1px solid color-mix(in srgb, var(--vscode-foreground) 40%, transparent);
    color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
  .button:hover { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryHoverBackground);
    border-color: var(--vscode-foreground); }
  .button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
</style>
</head>
<body>
<h1>Basamake Doctor</h1>
<p>
${button("Restart Basamake", "basamake.restartServer")}
${button("Show log", "basamake.showLog")}
${report ? button("Open config.json", "basamake.openConfig") : ""}
${button("Settings", "basamake.openSettings")}
</p>
<table class="setup">${setup.join("\n")}</table>
${report ? `<h2>Build servers</h2>\n${buildServers(report.buildServers)}` : ""}
</body>
</html>`;
}

function buildServers(servers) {
  if (servers.length === 0) {
    return `<p>${bad("No BSP configuration found.")} Hover, completion, compile errors, Run and Test need one:
<a href="${DOCS}/how-tos/install-and-configure-bsp.html">set up BSP for your build tool</a>.</p>`;
  }
  return servers.map(buildServer).join("\n");
}

function buildServer(server) {
  const states = {
    connected: ok("connected"),
    starting: neutral("starting…"),
    notRunning: neutral("not running; it starts when you open one of its source files"),
    stopped: neutral("stopped; it stays so until you start it"),
    disabled: neutral("disabled in config.json"),
    failed: bad("failed to start"),
  };
  const start = (title) => button(title, "basamake.doctorRestartBuildServer", server.bspFile);
  const actions = {
    connected: `${start("Restart")}\n${button("Stop", "basamake.doctorStopBuildServer", server.bspFile)}`,
    failed: start("Start"),
    notRunning: start("Start"),
    stopped: start("Start"),
  };
  const compiles =
    server.autoCompile === true ? "Basamake compiles on change."
    : server.autoCompile === false ? "Basamake does not compile on change; your build tool does."
    : "";
  const action = actions[server.state];
  return `<h3>${escape(server.name)} <span class="hint">${escape(server.bspFile)}</span></h3>
<p>${states[server.state] ?? escape(server.state)}. ${compiles}</p>
${server.problem ? `<pre>${escape(server.problem)}</pre>` : ""}
${action ? `<p>${action}</p>` : ""}
${server.modules.length ? modules(server.modules) : ""}`;
}

function modules(list) {
  const rows = list.map((m) => {
    const isScala = m.languages.includes("scala");
    return `<tr><td>${escape(m.name)}</td><td>${escape(m.scalaVersion ?? "–")}</td>
<td>${!isScala ? neutral("Scala only") : m.compilerProblem ? bad(m.compilerProblem) : ok("available")}</td>
<td>${m.preciseNavigation ? ok("from compiler output") : neutral("from parsed sources; compile for precise results")}</td></tr>`;
  });
  return `<table><tr><th>Module</th><th>Scala</th><th>Hover and completion</th><th>Navigation</th></tr>
${rows.join("\n")}</table>`;
}

/**
 * The page "Basamake Doctor". `getClient` and `getServer` give the current language client and
 * what the extension knows about the server (see render); both change on a restart.
 */
class Doctor {
  constructor(vscode, getClient, getServer) {
    Object.assign(this, { vscode, getClient, getServer });
  }

  async show() {
    if (this.panel) {
      this.panel.reveal();
      return;
    }
    const panel = this.vscode.window.createWebviewPanel(
      "basamakeDoctor",
      "Basamake Doctor",
      this.vscode.ViewColumn.Active,
      { enableScripts: false, enableCommandUris: COMMANDS, localResourceRoots: [] }
    );
    this.panel = panel;
    this.shown = undefined;
    const timer = setInterval(() => {
      if (panel.visible) this.refresh();
    }, REFRESH_MS);
    panel.onDidDispose(() => {
      clearInterval(timer);
      this.panel = undefined;
    });
    await this.refresh();
  }

  dispose() {
    this.panel?.dispose();
  }

  /** Updates the page, if it is open and something changed. */
  async refresh() {
    if (!this.panel || this.refreshing) return;
    this.refreshing = true;
    try {
      const state = await this.examine();
      this.workspace = state.report?.workspace;
      // the memory use always changes, and each update scrolls the page to the top
      const report = state.report && { ...state.report, java: { ...state.report.java, usedHeapMb: 0 } };
      const relevant = JSON.stringify({ ...state, report });
      if (this.panel && relevant !== this.shown) {
        this.shown = relevant;
        this.panel.webview.html = render(state);
      }
    } finally {
      this.refreshing = false;
    }
  }

  async examine() {
    const server = this.getServer();
    if (!server.running) return { server };
    try {
      const report = await this.getClient().sendRequest("workspace/executeCommand", { command: "basamake.doctor", arguments: [] });
      return { server, report };
    } catch (err) {
      const reportProblem = /unknown command/i.test(err.message)
        ? "this server version cannot report more; a newer one can"
        : err.message;
      return { server, reportProblem };
    }
  }

  async restartBuildServer(bspFile) {
    const { window, ProgressLocation } = this.vscode;
    const restarting = window.withProgress(
      { location: ProgressLocation.Window, title: "Starting the build server" },
      () => this.getClient().sendRequest("workspace/executeCommand", {
        command: "basamake.restartBuildServer",
        arguments: [{ bspFile }],
      })
    );
    try {
      await restarting;
    } catch (_) {
      // the page shows the reason
    }
    await this.refresh();
  }

  async stopBuildServer(bspFile) {
    const { window, ProgressLocation } = this.vscode;
    try {
      await window.withProgress(
        { location: ProgressLocation.Window, title: "Stopping the build server" },
        () => this.getClient().sendRequest("workspace/executeCommand", {
          command: "basamake.stopBuildServer",
          arguments: [{ bspFile }],
        })
      );
    } catch (err) {
      const reason = /unknown command/i.test(err.message) ? "this server version cannot do it; a newer one can" : err.message;
      window.showErrorMessage(`Basamake: cannot stop the build server: ${reason}`);
    }
    await this.refresh();
  }

  async openConfig() {
    if (!this.workspace) return;
    const file = this.vscode.Uri.file(path.join(this.workspace, ".basamake", "config.json"));
    try {
      await this.vscode.window.showTextDocument(file);
    } catch (err) {
      this.vscode.window.showErrorMessage(`Basamake: cannot open ${file.fsPath}: ${err.message}`);
    }
  }
}

module.exports = { Doctor, render };
