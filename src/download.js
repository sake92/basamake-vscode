"use strict";

const https = require("node:https");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const vscode = require("vscode");

const GH_OWNER = "sake92";
const GH_REPO = "basamake";
const JAR_FILENAME = "basamake.jar";

/**
 * Resolves the absolute path to basamake.jar.
 *
 * Priority:
 * 1. basamake.jar next to package.json, only in an extension development window
 *    (put there by scripts/try-local.sh of the basamake repo)
 * 2. basamake.jarPath config (user override) – returned as-is
 * 3. Cached jar matching basamake.serverVersion (default "latest-stable")
 * 4. Download from GitHub releases, cache, return path
 *
 * Throws if download is needed and fails.
 */
async function resolveJarPath(context) {
  const cfg = vscode.workspace.getConfiguration("basamake");

  // Priority 1: the locally built server
  const localJar = path.join(context.extensionPath, JAR_FILENAME);
  if (context.extensionMode === vscode.ExtensionMode.Development && fs.existsSync(localJar)) {
    return localJar;
  }

  // Priority 2: explicit user override
  const configuredPath = cfg.get("jarPath", "");
  if (configuredPath) {
    return configuredPath;
  }

  // Priority 3 & 4: versioned download flow
  const { tag, refresh } = await resolveVersion(cfg);
  const cachedPath = getCachedJarPath(context, tag);

  if (cachedPath && !refresh) {
    return cachedPath;
  }

  // Download and cache
  await downloadJar(context, tag);

  // Verify it exists now
  const finalPath = getCachedJarPath(context, tag);
  if (!finalPath) {
    throw new Error(
      "Basamake: jar was downloaded but could not be found in cache"
    );
  }
  return finalPath;
}

/**
 * Resolves the configured server version to a Git tag and whether it should
 * bypass the cache. Snapshot releases reuse the mutable latest-snapshot tag,
 * so they are downloaded on every server start.
 */
async function resolveVersion(cfg) {
  const configured = cfg.get("serverVersion", "latest-stable");

  if (configured === "latest-snapshot") {
    return { tag: "latest-snapshot", refresh: true };
  }

  if (configured !== "latest-stable") {
    if (!/^v\d+\.\d+\.\d+$/.test(configured)) {
      throw new Error(
        "Basamake: basamake.serverVersion must be 'latest-stable', " +
        "'latest-snapshot', or an exact version such as 'v0.0.1'"
      );
    }
    return { tag: configured, refresh: false };
  }

  // Resolve latest stable release via GitHub Releases API.
  const apiUrl = `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/releases/latest`;

  const data = await httpsGet(apiUrl, {
    headers: { Accept: "application/vnd.github.v3+json", "User-Agent": "basamake-vscode" },
  });

  let tag;
  try {
    tag = JSON.parse(data).tag_name;
  } catch (e) {
    throw new Error(
      "Basamake: could not parse GitHub API response for latest release"
    );
  }

  if (!tag) {
    throw new Error(
      "Basamake: GitHub API returned no tag_name for latest release"
    );
  }

  if (!/^v\d+\.\d+\.\d+$/.test(tag)) {
    throw new Error(
      `Basamake: latest stable release tag must be vX.Y.Z, got ${tag}`
    );
  }

  return { tag, refresh: false };
}

/**
 * Returns the cached jar path if it exists, otherwise null.
 */
function getCachedJarPath(context, version) {
  const cacheDir = context.globalStorageUri;
  const jarPath = path.join(cacheDir.fsPath, "jars", `basamake-${version}.jar`);

  if (fs.existsSync(jarPath)) {
    return jarPath;
  }
  return null;
}

/**
 * Downloads basamake.jar for the given version from GitHub releases.
 * Writes to a temp file first, then atomically renames on success.
 */
async function downloadJar(context, version) {
  const downloadUrl = `https://github.com/${GH_OWNER}/${GH_REPO}/releases/download/${version}/${JAR_FILENAME}`;

  const cacheDir = context.globalStorageUri;
  const jarsDir = path.join(cacheDir.fsPath, "jars");
  const finalPath = path.join(jarsDir, `basamake-${version}.jar`);
  const tmpPath = finalPath + ".tmp";

  // Ensure jars directory exists
  fs.mkdirSync(jarsDir, { recursive: true });

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Downloading Basamake ${version}...`,
      cancellable: false,
    },
    async () => {
      await httpsGetBuffer(downloadUrl, tmpPath);
    }
  );

  // A snapshot refresh replaces an existing cache entry. POSIX rename replaces
  // it atomically, whereas Windows rejects that rename, so fall back to an
  // overwrite after the complete temporary file is available.
  try {
    fs.renameSync(tmpPath, finalPath);
  } catch (error) {
    if (error.code !== "EEXIST" && error.code !== "EPERM") {
      throw error;
    }
    fs.copyFileSync(tmpPath, finalPath);
    fs.unlinkSync(tmpPath);
  }

  // Store in globalState so we can quick-check later
  await context.globalState.update("cachedVersion", version);
}

/**
 * HTTP GET that follows redirects and returns the response stream.
 * Throws on non-2xx status after exhausting redirects.
 * @param {string} url
 * @param {object} [options] - Optional headers
 * @param {number} [maxRedirects]
 */
function httpsGetResponse(url, options, maxRedirects) {
  let redirectsLeft = maxRedirects == null ? 5 : maxRedirects;
  const headers = Object.assign(
    { "User-Agent": "basamake-vscode" },
    options?.headers
  );

  return new Promise((resolve, reject) => {
    function doRequest(currentUrl) {
      const parsed = new URL(currentUrl);
      const client = parsed.protocol === "https:" ? https : http;

      client
        .get(currentUrl, { headers }, (res) => {
            if ([301, 302, 307, 308].includes(res.statusCode)) {
              if (redirectsLeft <= 0) {
                res.resume();
                reject(
                  new Error("Basamake: too many redirects during download")
                );
                return;
              }
              redirectsLeft--;
              res.resume();
              const location = res.headers.location;
              doRequest(new URL(location, currentUrl).href);
              return;
            }

            if (res.statusCode !== 200) {
              res.resume();
              reject(
                new Error(
                  `Basamake: server responded with status ${res.statusCode}`
                )
              );
              return;
            }
            resolve(res);
          }
        )
        .on("error", (e) =>
          reject(new Error(`Basamake: request failed — ${e.message}`))
        );
    }

    doRequest(url);
  });
}

/**
 * HTTP GET that collects response as string (text mode).
 */
function httpsGet(url, options) {
  return new Promise((resolve, reject) => {
    httpsGetResponse(url, options)
      .then((res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve(body));
        res.on("error", (e) => reject(e));
      })
      .catch(reject);
  });
}

/**
 * HTTP GET that streams response body directly to a file (binary mode).
 */
function httpsGetBuffer(url, destPath) {
  return new Promise((resolve, reject) => {
    httpsGetResponse(url)
      .then((res) => {
        const file = fs.createWriteStream(destPath);
        res.pipe(file);
        file.on("finish", () => {
          file.close();
          resolve();
        });
        file.on("error", (e) => {
          file.close();
          try {
            fs.unlinkSync(destPath);
          } catch (_) {}
          reject(new Error(`Basamake: download failed — ${e.message}`));
        });
      })
      .catch((e) => {
        // Clean up partial file on redirect/network failure
        try {
          fs.unlinkSync(destPath);
        } catch (_) {}
        reject(e);
      });
  });
}

module.exports = { resolveJarPath };
