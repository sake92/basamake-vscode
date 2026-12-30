"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { showParent } = require("../src/parent");

function fakeVscode() {
  const calls = { opened: [], messages: [] };
  return {
    calls,
    Uri: { parse: (s) => ({ uri: s }) },
    Range: class {
      constructor(...ends) {
        this.ends = ends;
      }
    },
    window: {
      showTextDocument: async (uri, options) => calls.opened.push([uri.uri, options.selection.ends]),
      showInformationMessage: (m) => calls.messages.push(m),
    },
  };
}

const lens = { uri: "file:///Circle.scala", symbol: "_empty_/Shape#area()." };

test("the overridden member is opened and selected", async () => {
  const vscode = fakeVscode();
  const range = { start: { line: 1, character: 6 }, end: { line: 1, character: 10 } };
  const requests = [];
  const client = { sendRequest: async (_, p) => (requests.push(p), { uri: "file:///Shape.scala", range }) };
  await showParent(vscode, client, lens);
  assert.deepStrictEqual(requests, [{ command: "basamake.resolveParent", arguments: [lens] }]);
  assert.deepStrictEqual(vscode.calls.opened, [["file:///Shape.scala", [1, 6, 1, 10]]]);
});

test("the server's explanation is shown when there is no source", async () => {
  const vscode = fakeVscode();
  const client = { sendRequest: async () => { throw new Error("try again shortly"); } };
  await showParent(vscode, client, lens);
  assert.deepStrictEqual(vscode.calls.messages, ["try again shortly"]);
  assert.strictEqual(vscode.calls.opened.length, 0);
});
