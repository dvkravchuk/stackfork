Every release of the `stackfork` npm package, the `Stackfork.Hosting` NuGet package and the agent plugins. They share one version. Before 1.0, a breaking change raises the minor version (0.1 → 0.2).

## Unreleased

<!-- Add a line under ### Breaking changes, ### Added, ### Changed or ### Fixed. A breaking change says what the user has to do. -->

## 0.2.1 (2026-12-28)

### Added

- Keywords on the npm package, so it shows up in npm search.

### Changed

- `Stackfork.Hosting` and the AppHost stackfork generates use Aspire 17.0.2 (was 17.0.1).

### Fixed

- `Stackfork.Hosting` uses YamlDotNet 18.1.2 instead of the 18.1.0 that Aspire brings, which has a known vulnerability (GHSA-r5w3-c3gf-w53h).
- README and docs: the comparison with plain Aspire covers `aspire start --isolated`, Aspire's agent skills and its Go AppHost, and says that Tilt can run without a cluster.
- The docs site shows the stackfork icon in Safari instead of a letter placeholder.

## 0.2.0 (2026-12-12)

### Added

- Cloud agent sessions (Claude Code on the web): `sfk up` and `sfk down` run the stack as main on its usual ports over the session's clones, under the session name `cloud-<8 hex>`, with secrets from environment variables, `cloud` targets and skip in `stack.jsonc`, and `sfk cloud script` / `sfk cloud env` to set up the environment. Local mode is unchanged.

### Changed

- The web UI describes actions in plain words instead of showing the `sfk` command behind each one.

## 0.1.0 (2026-12-11)

### Added

- First public release: the `sfk` CLI, the `Stackfork.Hosting` package, and plugins for Claude Code, Codex, Copilot CLI, Cursor and Gemini CLI.
