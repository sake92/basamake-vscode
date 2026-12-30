"use strict";

/**
 * Handles a click on an "N implementations" code lens: jumps to the only
 * implementation, or lists them the way the user configured for the editor.
 * `lens` is `{uri, position: {line, character}}`.
 */
async function showImplementations(vscode, lens) {
  const uri = vscode.Uri.parse(lens.uri);
  const position = new vscode.Position(lens.position.line, lens.position.character);
  const found = await vscode.commands.executeCommand("vscode.executeImplementationProvider", uri, position);
  // providers may answer with LocationLinks, which goToLocations does not take
  const locations = (found ?? []).map((l) =>
    l.targetUri ? new vscode.Location(l.targetUri, l.targetSelectionRange ?? l.targetRange) : l
  );
  const multiple = vscode.workspace
    .getConfiguration("editor.gotoLocation", uri)
    .get("multipleImplementations", "peek");
  await vscode.commands.executeCommand(
    "editor.action.goToLocations", uri, position, locations, multiple, "No implementations found"
  );
}

module.exports = { showImplementations };
