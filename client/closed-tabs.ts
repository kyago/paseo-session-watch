/** A closed tab this plugin can bring back. Terminals die on close and drafts are gone, so only these two. */
export type ClosedTab = { kind: "agent"; agentId: string } | { kind: "file"; path: string };

/** Reads Paseo's deterministic tab id (`agent_<id>`, `file_<path>`). */
export function parseTabId(id: string): ClosedTab | null {
  if (id.startsWith("agent_")) return { kind: "agent", agentId: id.slice(6) };
  if (id.startsWith("file_")) return { kind: "file", path: id.slice(5) };
  return null;
}

const LIMIT = 20;

/** New closed-tab stack (most recent last): drops tabs that are open again, adds the ones that just went away. */
export function recordClosed(stack: readonly string[], before: ReadonlySet<string>, now: ReadonlySet<string>): string[] {
  const gone = [...before].filter((id) => !now.has(id));
  return [...stack.filter((id) => !now.has(id) && !gone.includes(id)), ...gone].slice(-LIMIT);
}
