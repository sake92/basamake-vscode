# Changelog

## 0.9.1 (2026-12-31)

### ✨ New features

- **Basamake is on the VS Code Marketplace:** install it from the Extensions view, and VS Code keeps it up to date.
- Basamake has a logo.

### 🔧 Internal

- Tagged releases are published to the Marketplace from GitHub Actions.

## 0.9.0 (2026-12-31)

Doctor, scripts and running with arguments need version 0.12.0 or newer of the Basamake server. The default `latest-stable` setting downloads it for you.

### ⚠️ Breaking changes

- **Java 21 or newer is required.** Java 17 was accepted before, but the server then failed to start.
- **The server uses at most 2 GB of heap by default.** If a huge project needs more, raise `-Xmx2g` in the `basamake.jvmArgs` setting.

### ✨ New features

- **Basamake: Doctor** shows what works in your project and why something does not, with buttons to restart Basamake and to start, restart or stop its build servers.
- **Run with arguments:** click `Run with args...` next to `▶ Run`, or use **Basamake: Run with Arguments...**. The last arguments are remembered per main class.
- **Basamake: Rerun Last App or Test** (`Ctrl+Alt+R`) works from any file, also after reopening the project.
- **Basamake: Run App or Test at Cursor** (`Ctrl+Alt+Shift+R`) runs the closest one at or above the cursor.
- **Basamake: Restart Server** and **Basamake: Show Log**.
- **Scala CLI scripts:** `.sc` files are supported.
- **Help with `.basamake/config.json`:** VS Code suggests its fields and marks mistakes.

### 🔧 Internal

- A development window can use a locally built server.

## 0.8.0 (2026-12-31)

### ✨ New features

- **Run tests:** click `▶ Test` above a test suite, or above a single test, to compile it and run it in a VS Code task terminal.
  - If the suite belongs to several build targets, you pick which one to use.
  - Unsaved files are saved first, so the build sees your latest changes.
- **Go to implementations:** click `N implementations` above a trait, class or member. If there is only one, you go straight to it.
- **Go to the overridden member:** click a link such as `↑ Shape.area` above a member that overrides another one.

These need version 0.11.0 or newer of the Basamake server. The default `latest-stable` setting downloads it for you.

## 0.7.0 (2026-12-29)

### ✨ New features

- **Run button for Scala and Java main classes:** click `▶ Run` above a main class to compile it and run it in a VS Code task terminal. This needs a Basamake server version that supports it.
  - If the class belongs to several build targets, you pick which one to run.
  - Unsaved files are saved first, so the build sees your latest changes.

### 🔧 Internal

- Builds from `main` are now published as the [`nightly`](https://github.com/sake92/basamake-vscode/releases/tag/nightly) pre-release. It replaces the old `main` pre-release.

## Older versions

See the [GitHub releases](https://github.com/sake92/basamake-vscode/releases).
