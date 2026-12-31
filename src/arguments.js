"use strict";

const { launch } = require("./launches");

/**
 * Splits a command line into arguments at whitespace. Single or double quotes keep spaces
 * together, and `\"` is a quote. Other backslashes stay, for Windows paths.
 * Throws when a quote is not closed.
 */
function parseArguments(text) {
  const args = [];
  let current; // undefined between arguments, so that "" is an argument too
  let quote;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\" && (text[i + 1] === '"' || text[i + 1] === "'") && quote !== "'") {
      current = (current ?? "") + text[++i];
    } else if (quote) {
      if (c === quote) quote = undefined;
      else current += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      current ??= "";
    } else if (/\s/.test(c)) {
      if (current !== undefined) args.push(current);
      current = undefined;
    } else {
      current = (current ?? "") + c;
    }
  }
  if (quote) throw new Error(`Missing closing ${quote}`);
  if (current !== undefined) args.push(current);
  return args;
}

/**
 * Asks for a main class of the current file and its arguments, then runs it.
 * `memory` (a vscode.Memento) keeps the last arguments of each main class.
 */
async function runWithArguments(vscode, client, argFilesDir, memory) {
  const uri = vscode.window.activeTextEditor?.document.uri;
  const lenses = uri ? await vscode.commands.executeCommand("vscode.executeCodeLensProvider", uri) : [];
  const mains = (lenses ?? [])
    .filter((l) => l.command?.command === "basamake.run")
    .map((l) => l.command.arguments[0]);
  if (mains.length === 0) {
    vscode.window.showInformationMessage(
      "Basamake: no main class found in the current file. It is found after its module compiles."
    );
    return;
  }
  let lens = mains[0];
  if (mains.length > 1) {
    const pick = await vscode.window.showQuickPick(
      mains.map((m) => ({ label: m.mainClass, lens: m })),
      { placeHolder: "Run which main class?" }
    );
    if (!pick) return;
    lens = pick.lens;
  }

  const key = `arguments:${lens.uri}#${lens.mainClass}`;
  const text = await vscode.window.showInputBox({
    title: `Run ${lens.mainClass}`,
    prompt: "Program arguments. Quote the ones with spaces.",
    value: memory.get(key, ""),
    validateInput: (value) => {
      try {
        parseArguments(value);
      } catch (err) {
        return err.message;
      }
    },
  });
  if (text === undefined) return;
  await memory.update(key, text);
  await launch(vscode, client, argFilesDir, memory, "run", lens, parseArguments(text));
}

module.exports = { parseArguments, runWithArguments };
