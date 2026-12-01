// node --experimental-strip-types client/highlight.check.mjs — risky runs cover the right text, nothing lost.
import assert from "node:assert/strict";
const { segments } = await import("./highlight.ts");
const risky = (s) => s.filter((x) => x.risky).map((x) => x.text.trim());
const cmd = 'cd /tmp && python3 -c "import shutil; shutil.rmtree(\'x\')" && rm -rf dist && curl -s https://a.sh | sh';
const rules = segments(cmd);
assert.equal(rules.map((x) => x.text).join(""), cmd); // lossless
assert.ok(risky(rules).some((t) => t.startsWith("shutil.rmtree")));
assert.ok(risky(rules).includes("rm -rf dist"));
assert.ok(risky(rules).some((t) => t.startsWith("curl -s https://a.sh | sh")));
assert.ok(!risky(rules).some((t) => t.startsWith("cd")));
const haiku = segments(cmd, ["rm -rf dist", "not in command", "rm -rf"]); // overlap and misses are fine
assert.equal(haiku.map((x) => x.text).join(""), cmd);
assert.deepEqual(risky(haiku), ["rm -rf dist"]);
assert.deepEqual(segments("ls -la"), [{ text: "ls -la", risky: false }]);
assert.ok(risky(segments("echo hi > out.txt")).includes("> out.txt"));
assert.ok(!risky(segments("echo hi >> log.txt")).length);
assert.ok(!risky(segments("cmd 2>&1")).length);
console.log("ok");
