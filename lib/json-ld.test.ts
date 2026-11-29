import assert from "node:assert/strict";
import test from "node:test";
import { serializeJsonLd } from "./json-ld";

test("escapes values that could terminate a JSON-LD script", () => {
  const output = serializeJsonLd({ name: "</script><script>alert(1)</script>" });
  assert.equal(output.includes("<"), false);
  assert.match(output, /\\u003c\/script>/);
});

test("escapes JavaScript line separator characters", () => {
  const output = serializeJsonLd({ text: `one\u2028two\u2029three` });
  assert.equal(output.includes("\u2028"), false);
  assert.equal(output.includes("\u2029"), false);
  assert.match(output, /\\u2028/);
  assert.match(output, /\\u2029/);
});
