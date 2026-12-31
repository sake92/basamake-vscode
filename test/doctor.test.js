"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { Doctor, render } = require("../src/doctor");

const module_ = { name: "app", languages: ["scala"], scalaVersion: "3.7.4", preciseNavigation: true };
const report = (buildServers) => ({
  java: { version: "21", home: "/jdk", usedHeapMb: 100, maxHeapMb: 2048 },
  workspace: "/ws",
  indexed: true,
  buildServers,
});
const server = { running: true, java: { version: "21", source: "PATH" }, jarPath: "/jars/basamake-v1.0.0.jar" };

test("text from the build is escaped, also in links", () => {
  const evil = `<img src=x onerror="alert(1)">`;
  const html = render({
    server,
    report: report([{ name: evil, bspFile: `.bsp/"><b>.json`, state: "failed", problem: evil, modules: [{ ...module_, name: evil, compilerProblem: evil }] }]),
  });
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("<b>"));
});

test("each build server state has its message and action", () => {
  const page = (state, more = {}) => render({ server, report: report([{ name: "sbt", bspFile: ".bsp/sbt.json", state, modules: [], ...more }]) });
  for (const state of ["notRunning", "stopped", "failed"]) {
    assert.match(page(state), />Start</);
    assert.doesNotMatch(page(state), />(Stop|Restart)</);
  }
  assert.match(page("connected"), />Restart<[^]*>Stop</);
  assert.match(page("connected", { modules: [module_] }), /3\.7\.4[^]*available[^]*from compiler output/);
  assert.match(page("failed", { problem: "disk full" }), /disk full[^]*>Start</);
  for (const state of ["starting", "disabled"]) assert.doesNotMatch(page(state), /doctor(Restart|Stop)BuildServer/);
  assert.match(render({ server, report: report([]) }), /No BSP configuration/);
});

test("a server that did not start shows why", () => {
  const html = render({ server: { running: false, problem: "Java 21+ not found" } });
  assert.match(html, /Java 21\+ not found/);
  assert.match(html, /command:basamake\.restartServer/);
});

function fakePage(answer) {
  const updates = [];
  const panel = {
    visible: true,
    reveal() {},
    onDidDispose(f) { this.dispose = f; },
    webview: { set html(value) { updates.push(value); } },
  };
  const vscode = { window: { createWebviewPanel: () => panel }, ViewColumn: {} };
  return { doctor: new Doctor(vscode, () => ({ sendRequest: answer }), () => server), updates };
}

test("the page is replaced only when something other than memory use changed", async () => {
  let used = 1;
  let servers = [];
  const { doctor, updates } = fakePage(async () => ({ ...report(servers), java: { usedHeapMb: used++, maxHeapMb: 9 } }));
  try {
    await doctor.show();
    await doctor.refresh();
    assert.strictEqual(updates.length, 1);
    servers = [{ name: "sbt", bspFile: "x", state: "starting", modules: [] }];
    await doctor.refresh();
    assert.strictEqual(updates.length, 2);
  } finally {
    doctor.dispose();
  }
});

test("an older server without the command is explained", async () => {
  const { doctor, updates } = fakePage(async () => { throw new Error("Unknown command: basamake.doctor"); });
  try {
    await doctor.show();
    assert.match(updates[0], /a newer one can/);
  } finally {
    doctor.dispose();
  }
});
