"use strict";

/**
 * Handles a click on a "↑ parent" code lens: opens the overridden member.
 * `lens` is `{uri, symbol}`.
 */
async function showParent(vscode, client, lens) {
  let location;
  try {
    location = await client.sendRequest("workspace/executeCommand", {
      command: "basamake.resolveParent",
      arguments: [lens],
    });
  } catch (err) {
    vscode.window.showInformationMessage(err.message);
    return;
  }
  const { start, end } = location.range;
  const selection = new vscode.Range(start.line, start.character, end.line, end.character);
  await vscode.window.showTextDocument(vscode.Uri.parse(location.uri), { selection });
}

module.exports = { showParent };
