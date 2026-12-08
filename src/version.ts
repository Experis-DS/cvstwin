/**
 * Release identity shown in the top bar and the call panel. Bump with
 * `tools/release.sh <patch|minor|major>` — it moves package.json, checks
 * CHANGELOG.md has the entry, commits and tags. See README → Releasing.
 */
export const VERSION = __APP_VERSION__;
export const BUILD_SHA = __BUILD_SHA__;
export const BUILD_DATE = __BUILD_DATE__;
export const versionLabel = `v${VERSION}`;
export const buildLabel = `v${VERSION} · ${BUILD_SHA} · ${BUILD_DATE}`;
