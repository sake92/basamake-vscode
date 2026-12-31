"use strict";

const fs = require("node:fs");
const path = require("node:path");

/**
 * Finds the server's log. The server keeps it in the project root, which can be a parent
 * of the opened folder. Returns undefined when there is none.
 */
function findLogFile(workspacePath) {
  let dir = workspacePath;
  while (dir) {
    const file = path.join(dir, ".basamake", "logs", "basamake.log");
    if (fs.existsSync(file)) return file;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
  return undefined;
}

module.exports = { findLogFile };
