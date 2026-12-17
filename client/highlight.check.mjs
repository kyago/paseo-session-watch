// node --experimental-strip-types client/highlight.check.mjs — risky runs cover the right text, nothing lost.
import assert from "node:assert/strict";
const { rangesOf, segments } = await import("./highlight.ts");
const risky = (s) => s.filter((x) => x.risky).map((x) => x.text);
const cmd = "cd /tmp && rm -rf dist && docker rm -f pg 2>/dev/null";
const haiku = segments(cmd, rangesOf(cmd, ["rm -rf dist", "not in command", "rm -rf", ""])); // overlap and misses are fine
assert.equal(haiku.map((x) => x.text).join(""), cmd); // lossless
assert.deepEqual(risky(haiku), ["rm -rf dist"]);
assert.deepEqual(segments("ls -la", []), [{ text: "ls -la", risky: false }]);
console.log("ok");
