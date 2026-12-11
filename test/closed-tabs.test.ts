import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTabId, recordClosed } from "../client/closed-tabs.ts";

test("parseTabId", () => {
  assert.deepEqual(parseTabId("agent_abc"), { kind: "agent", agentId: "abc" });
  assert.deepEqual(parseTabId("file_/a/b_c.ts"), { kind: "file", path: "/a/b_c.ts" });
  assert.equal(parseTabId("terminal_1"), null);
});

test("recordClosed", () => {
  const set = (...ids: string[]) => new Set(ids);
  // closing b puts it on top
  assert.deepEqual(recordClosed(["x"], set("a", "b"), set("a")), ["x", "b"]);
  // a tab that is open again leaves the stack
  assert.deepEqual(recordClosed(["x", "b"], set("a"), set("a", "b")), ["x"]);
  // closing the same tab twice keeps one entry, most recent last
  assert.deepEqual(recordClosed(["b", "x"], set("b"), set()), ["x", "b"]);
  // capped at 20
  const many = Array.from({ length: 30 }, (_, i) => `t${i}`);
  assert.equal(recordClosed(many, set(), set()).length, 20);
});
