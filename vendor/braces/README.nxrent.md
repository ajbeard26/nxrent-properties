# Vendored braces (CVE-2026-93687 / GHSA-vfj7-8cjw-p6xm)

Patched `braces@3.0.3` with nesting-depth guards from micromatch/braces#72
(stack-exhaustion DoS via deeply nested patterns).

Upstream has not published a fixed release yet. This package is versioned
`3.0.4` so npm audit’s “through 3.0.3” range clears while we wait.

Wired via root `package.json` overrides (`"braces": "file:vendor/braces"`).
`fill-range` is also a root devDependency so Node can resolve it from this
file: package.

Remove this vendor override once an official `braces` release > 3.0.3 ships.
