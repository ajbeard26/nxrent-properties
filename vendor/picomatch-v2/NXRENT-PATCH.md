# Local security patch

CVE-2026-112366 / GHSA-fc5q-39xc-vjpf: upstream has no patched release as of 2026-11-17. Original package version and MIT license are preserved.

`lib/parse.js`, at `extglobClose`, inspects emitted regex tokens and rejects nested quantifiers/groups and ambiguous alternatives inside repeated extglobs before emitting a regular expression. This guard also runs with `maxExtglobRecursion: false`. Unsafe patterns throw SyntaxError; ordinary globs, prefix-disjoint literal alternatives, character classes, and escaped or quoted literals retain upstream behavior. Compound repeated wildcard globs are deliberately unsupported rather than silently reinterpreted.

The v2 copy preserves micromatch internal APIs; the v4 copy preserves Knip/tinyglobby APIs. npm file overrides install these sources on clean installs. Regression tests: `lib/picomatch-security.test.ts`. Remove the local overrides only after adopting and verifying an upstream patched release.
