import { useSyncExternalStore } from "react";
import type { Explanation, Trigger } from "../shared/explain";

/**
 * Every host that has this plugin loads its own client bundle into the same window. They share one
 * registry on globalThis: one bundle (the first registered) owns the single overlay, and the board
 * lists only hosts that registered here, i.e. hosts where the plugin is installed and running.
 */
interface Instance {
  /** Absent on bundles older than VERSION 1. */
  version?: number;
  serverId: string;
  mount: () => () => void;
  /** This host's permission.explain RPC; the overlay lives in one bundle but cards span every host. */
  explain?: (input: { requestId: string; command: string; reason?: string; cwd?: string }) => Promise<{ explanation: Explanation | null }>;
  /** This host's permission.triggers RPC; absent on bundles older than VERSION 2. */
  triggers?: (input: { command: string; cwd: string }) => Promise<{ triggers: Trigger[] }>;
}
interface Shared {
  instances: Instance[];
  active?: { instance: Instance; unmount: () => void };
  hostKey: string;
  listeners: Set<() => void>;
}
/**
 * Bump when the overlay or a shared store (hosts, popover, workspace-popover) gains something older
 * bundles lack; stores must stay readable by older bundles, which still draw the sidebar rows.
 */
const VERSION = 2;
const KEY = "__paseoSessionWatchHosts";
const g = globalThis as { [KEY]?: Shared };
const shared = (g[KEY] ??= { instances: [], hostKey: "", listeners: new Set() });

function sync() {
  const hostKey = [...new Set(shared.instances.map((i) => i.serverId))].sort().join("\n");
  if (hostKey !== shared.hostKey) {
    shared.hostKey = hostKey;
    for (const listener of shared.listeners) listener();
  }
  const leader = shared.instances[0];
  if (shared.active?.instance === leader) return;
  // Unmount before mounting: both use the same overlay element id.
  try {
    shared.active?.unmount();
  } catch (error) {
    // A failed teardown must not keep the next leader from mounting.
    console.warn("[session-watch] overlay unmount failed", error);
  }
  shared.active = leader && { instance: leader, unmount: leader.mount() };
}

/** Registers this host's bundle; returns its release. */
export function registerHost(input: Omit<Instance, "version">): () => void {
  const instance: Instance = { ...input, version: VERSION };
  // Newest bundle first: every bundle's sync() mounts instances[0], and an older leader (another host
  // on an older version) would draw the cards without this version's features.
  const older = shared.instances.findIndex((other) => (other.version ?? 0) < VERSION);
  shared.instances.splice(older < 0 ? shared.instances.length : older, 0, instance);
  try {
    sync();
  } catch (error) {
    // Never leave an instance behind without its release: it would stay leader forever.
    shared.instances.splice(shared.instances.indexOf(instance), 1);
    throw error;
  }
  return () => {
    const index = shared.instances.indexOf(instance);
    if (index < 0) return;
    shared.instances.splice(index, 1);
    sync();
  };
}

/** serverIds of hosts where the plugin is running in this window. */
export function useInstalledHosts(): ReadonlySet<string> {
  const hostKey = useSyncExternalStore(
    (listener) => {
      shared.listeners.add(listener);
      return () => shared.listeners.delete(listener);
    },
    () => shared.hostKey,
  );
  return new Set(hostKey ? hostKey.split("\n") : []);
}

/** The explain RPC of the host that owns a permission request, if that host's bundle registered one. */
export const explainOn = (serverId: string): Instance["explain"] =>
  shared.instances.find((instance) => instance.serverId === serverId && instance.explain)?.explain;

/** The same for the RPC that matches a command against that host's Claude Code ask rules. */
export const triggersOn = (serverId: string): Instance["triggers"] =>
  shared.instances.find((instance) => instance.serverId === serverId && instance.triggers)?.triggers;
