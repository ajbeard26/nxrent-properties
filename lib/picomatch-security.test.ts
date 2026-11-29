import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
test("root security override also rejects the exploit", () => {
  assert.throws(() => require("picomatch").makeRe("+(*a)"), /Unbounded repetition/);
});
const consumers = ["micromatch", "knip", "tinyglobby"];
for (const consumer of consumers) {
  const caller = createRequire(require.resolve(consumer));
  const modulePath = caller.resolve("picomatch");
  test(consumer + " rejects repeated wildcard globs without backtracking", () => {
    const source = `const assert = require('node:assert/strict');
      const pm = require(process.argv[1]);
      for (const pattern of ['+(*)', '+(*a)', 'prefix+(*a)suffix', '*(*a)', '+(@(*a))', '+(a|*b)', '+(a+)', '+(ab|abab)', '+((ab|abab))', '+(a[bc]|ab)', '+(a|a)']) {
        for (const options of [{}, {maxExtglobRecursion: false}, {fastpaths: false}, {capture: true}, {contains: true}, {nobracket: true}, {literalBrackets: true}, {unescape: true}, {regex: true}, {bash: true}]) {
          assert.throws(() => pm.makeRe(pattern, options).test('a'.repeat(1000)+'!'), /Unbounded repetition/, pattern + JSON.stringify(options));
          assert.throws(() => pm.parse(pattern, options), /Unbounded repetition/, pattern + JSON.stringify(options));
        }
      }`;
    const result = spawnSync(process.execPath, ["-e", source, modulePath], { timeout: 3000, encoding: "utf8" });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  });
  test(consumer + " retains ordinary glob and bounded extglob behavior", () => {
    const pm = require(modulePath);
    assert.equal(require(modulePath.replace(/index\.js$/, "package.json")).version.split(".")[0], consumer === "micromatch" ? "2" : "4");
    for (const [pattern, input, expected] of [
      ["**/*.ts", "lib/example.ts", true], ["**/*.ts", "lib/example.js", false],
      ["*.{js,ts}", "example.ts", true], ["@(js|ts)", "ts", true],
      ["+(ab|cd)", "abcdab", true], ["*(ab)", "abab", true],
      ["!(*.test).ts", "example.ts", true], ["+(a[+*])", "a+a*", true],
    ] as const) assert.equal(pm.isMatch(input, pattern), expected, pattern);
  });
}
