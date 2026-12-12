# stackfork

- Every change a user can notice adds a line to `CHANGELOG.md` under `## Unreleased`, in its group: `### Breaking changes`, `### Added`, `### Changed` or `### Fixed`. A breaking change says what the user has to do.
- The npm package, `Stackfork.Hosting` and the plugins share one version. Never edit a version field by hand: `node scripts/release.mjs <version>` sets them all, moves Unreleased into the new version's section, commits and tags. Pushing the tag publishes (`.github/workflows/release.yml`).
