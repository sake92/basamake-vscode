# Basamake for VS Code

VS Code extension for [Basamake](https://github.com/sake92/basamake), a fast,
lightweight Scala language server for everyday work.

- **Navigate** Scala and Java: definitions, references, implementations, overridden members, outline, symbol search
- **Write** Scala: hover, completion, formatting with scalafmt
- **Run** apps and tests with ▶ Run and ▶ Test, and see compile errors from your build tool

See the [documentation](https://sake92.github.io/basamake) for
[all features](https://sake92.github.io/basamake/index.html#features) and a
[getting started tutorial](https://sake92.github.io/basamake/tutorials/getting-started.html).

## Install

1. Install **Java 21 or newer**.
2. Install [Basamake](https://marketplace.visualstudio.com/items?itemName=sake92.basamake-vscode)
   from the VS Code Marketplace, or run `code --install-extension sake92.basamake-vscode`.

You can also download the VSIX from the [latest release](https://github.com/sake92/basamake-vscode/releases/latest)
and choose **Extensions → ... → Install from VSIX**.

The extension downloads the Basamake server itself. If Metals is installed too, VS Code may ask
which one to use for Scala files.

If you feel brave, use the [nightly release](https://github.com/sake92/basamake-vscode/releases/tag/nightly)
together with `"basamake.serverVersion": "latest-snapshot"`.

## Commands

In the Command Palette:

- **Basamake: Rerun Last App or Test** (`Ctrl+Alt+R`) works from any file, also after reopening the
  project: fix the code, press the key, and the same test runs again.
- **Basamake: Run App or Test at Cursor** (`Ctrl+Alt+Shift+R`) runs the closest one at or above the cursor.
- **Basamake: Run with Arguments...** runs a main class of the current file with program arguments,
  like the **Run with args...** link next to **▶ Run**.
  The last ones are remembered per main class.
- **Basamake: Doctor** shows what works in your project and why something does not: Java, the server,
  build servers and each module. It has buttons to restart them.
- **Basamake: Restart Server** also applies changed `basamake.*` settings.
- **Basamake: Show Log** opens the server's log.

## Server version

`basamake.serverVersion` controls which server JAR the extension runs:

- `latest-stable` (the default) resolves and caches the newest stable `vX.Y.Z` release.
- `latest-snapshot` downloads the mutable `latest-snapshot` build on each server start.
- An exact tag such as `v0.0.1` is downloaded once and then cached.

Set `basamake.jarPath` to use a local JAR instead; it overrides this setting.

## Finding Java

Java is located in this order:

1. `basamake.javaHome` setting (e.g. `/Users/you/.sdkman/candidates/java/current`)
2. `java` on `PATH`
3. `JAVA_HOME`
4. Common install locations: sdkman, Homebrew (`/opt/homebrew/opt`), macOS
   system JDKs (`/Library/Java/JavaVirtualMachines`), Linux `/usr/lib/jvm`,
   Windows Program Files

Note: extensions only see the environment of the process that started VS Code.
On macOS, launching VS Code from the Dock/Finder does not load `~/.zshrc`, so
sdkman's `java` is not on `PATH` — either launch from a terminal (`code .`) or
set `basamake.javaHome`.

## Workspace configuration

`.basamake/config.json` has the settings of one workspace, such as which build servers to use.
VS Code suggests its fields and marks mistakes. See the
[configuration reference](https://sake92.github.io/basamake/reference/configuration.html).

## Memory

The server uses at most 2 GB of heap and gives unused memory back when idle. If a huge project
needs more, change `-Xmx2g` in the `basamake.jvmArgs` setting, then run **Basamake: Restart Server**.

## JVM args mirror file

On server start, the extension writes the JVM args into
`.basamake/jvmargs.txt` in your workspace and passes them to the JVM via
`java @file`. The `#` comment lines are ignored by Java and exist for you:
they show the workspace, server jar, start time and server PID, so when
multiple VS Code windows are running you can tell at a glance which
basamake server belongs to this window (cross-reference with
`ps aux | grep java @`).

The file is left behind when the window closes (safe to delete;
regenerated on next start). Editing it does nothing — JVM args are
configured with the `basamake.jvmArgs` setting. Add `.basamake/` to your
`.gitignore` if you don't want it in git status.
