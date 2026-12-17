# Releasing

## Every release

1. GitHub > Actions > "Release new version" > Run workflow, with a version like `0.2.0`.
2. It sets that version in `extension.toml`, `Cargo.toml`, `Cargo.lock` and `server/package.json`, commits to `main`, tags `v0.2.0`, and starts the `release` workflow.
3. `release` builds and tests the server and publishes a GitHub release with `beautiful-csv-server.js`. The extension downloads this file on first use.

Pushing a `vX.Y.Z` tag by hand also runs `release`. The tag must match the version in `extension.toml`.

## Zed extension store

Zed installs extensions only from its registry, [zed-industries/extensions](https://github.com/zed-industries/extensions), or from a local folder as a dev extension.

First listing (manual, once):

1. Fork `zed-industries/extensions`.
2. In the fork: `git submodule add https://github.com/jsjain/zed_beautiful_csv.git extensions/beautiful-csv`, and add to `extensions.toml`:
   ```toml
   [beautiful-csv]
   submodule = "extensions/beautiful-csv"
   version = "0.1.0"
   ```
3. Run `pnpm sort-extensions` and open a PR.

Later versions (automatic): set the repository variable `ZED_EXTENSIONS_FORK` (for example `jsjain/extensions`) and the secret `COMMITTER_TOKEN` (a personal access token with `repo` and `workflow` scopes). The `release` workflow then opens the version-bump PR with [huacnlee/zed-extension-action](https://github.com/huacnlee/zed-extension-action).
