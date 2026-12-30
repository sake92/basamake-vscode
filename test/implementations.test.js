"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { showImplementations } = require("../src/implementations");

function fakeVscode(found) {
  const shown = [];
  return {
    shown,
    Uri: { parse: (s) => ({ uri: s }) },
    Position: class {
      constructor(line, character) {
        Object.assign(this, { line, character });
      }
    },
    Location: class {
      constructor(uri, range) {
        Object.assign(this, { uri, range });
      }
    },
    workspace: { getConfiguration: () => ({ get: () => "goto" }) },
    commands: {
      executeCommand: async (name, ...args) => {
        if (name === "vscode.executeImplementationProvider") return found;
        shown.push([name, ...args]);
      },
    },
  };
}

const lens = { uri: "file:///Shape.scala", position: { line: 1, character: 6 } };

test("implementations at the lens are shown as the user configured, links included", async () => {
  const location = { uri: "a", range: "r1" };
  const link = { targetUri: "b", targetRange: "whole", targetSelectionRange: "r2" };
  const vscode = fakeVscode([location, link]);
  await showImplementations(vscode, lens);
  const [command, uri, position, locations, multiple] = vscode.shown[0];
  assert.strictEqual(command, "editor.action.goToLocations");
  assert.deepStrictEqual(uri, { uri: lens.uri });
  assert.deepStrictEqual({ ...position }, lens.position);
  assert.deepStrictEqual(locations.map((l) => ({ ...l })), [location, { uri: "b", range: "r2" }]);
  assert.strictEqual(multiple, "goto");
});

test("no answer still tells the user that nothing was found", async () => {
  const vscode = fakeVscode(undefined);
  await showImplementations(vscode, lens);
  assert.deepStrictEqual(vscode.shown[0][3], []);
});
