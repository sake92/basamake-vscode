"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { terminate } = require("../src/process");
const { findLogFile } = require("../src/log");

async function start(code) {
  const child = spawn(process.execPath, ["-e", `${code}; setInterval(() => {}, 1000); console.log("up")`]);
  await once(child.stdout, "data");
  return child;
}

test("a process is gone after terminate, also one that ignores SIGTERM", async () => {
  const polite = await start("");
  await terminate(polite);
  assert.notStrictEqual(polite.exitCode ?? polite.signalCode, null);
  await terminate(polite); // already gone

  const stubborn = await start('process.on("SIGTERM", () => {})');
  await terminate(stubborn, 200);
  assert.notStrictEqual(stubborn.exitCode ?? stubborn.signalCode, null);
});

test("the log is found in the opened folder or a parent", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "basamake-log-"));
  try {
    const sub = path.join(root, "a", "b");
    fs.mkdirSync(sub, { recursive: true });
    assert.strictEqual(findLogFile(undefined), undefined);
    const log = path.join(root, ".basamake", "logs", "basamake.log");
    fs.mkdirSync(path.dirname(log), { recursive: true });
    fs.writeFileSync(log, "");
    assert.strictEqual(findLogFile(sub), log);
    assert.strictEqual(findLogFile(root), log);
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});
