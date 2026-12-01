// node --experimental-strip-types client/hosts.check.mjs — two host bundles share one panel; leader hands off.
import assert from "node:assert/strict";
const { registerHost } = await import("./hosts.ts");
const log = [];
const inst = (id) => ({ serverId: id, mount: () => (log.push(`mount ${id}`), () => log.push(`unmount ${id}`)) });
const releaseA = registerHost(inst("A"));
const releaseB = registerHost(inst("B"));
assert.deepEqual(log, ["mount A"]); // only one overlay
assert.equal(globalThis.__paseoSessionWatchHosts.hostKey, "A\nB");
releaseA();
assert.deepEqual(log, ["mount A", "unmount A", "mount B"]); // handoff
assert.equal(globalThis.__paseoSessionWatchHosts.hostKey, "B");
releaseA(); // idempotent
releaseB();
assert.deepEqual(log.at(-1), "unmount B");
assert.equal(globalThis.__paseoSessionWatchHosts.hostKey, "");
// An older bundle (no version) that already leads must hand the overlay to a newer one, and stay behind it.
log.length = 0;
const shared = globalThis.__paseoSessionWatchHosts;
const old = inst("old");
shared.instances.push(old);
shared.active = { instance: old, unmount: old.mount() };
const releaseNew = registerHost(inst("new"));
assert.deepEqual(log, ["mount old", "unmount old", "mount new"]);
assert.deepEqual(shared.instances.map((i) => i.serverId), ["new", "old"]);
releaseNew();
console.log("ok");
