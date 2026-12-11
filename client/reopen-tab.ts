import { getPaseoClient } from "@getpaseo/plugin/client";
import { Platform } from "react-native";
import { parseTabId, recordClosed } from "./closed-tabs";

// Typechecks without the DOM library. Declare only what this module uses.
interface El {
  getAttribute(name: string): string | null;
  querySelector(selector: string): El | null;
  querySelectorAll(selector: string): Iterable<El>;
  getBoundingClientRect(): { width: number };
}
interface KeyEvent {
  code: string;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  repeat: boolean;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}
declare const document: El & { body: unknown };
declare const window: {
  location: { pathname: string };
  history: { pushState(data: unknown, unused: string, url: string): void };
  dispatchEvent(event: unknown): boolean;
  addEventListener(type: "keydown", listener: (event: KeyEvent) => void, capture: boolean): void;
  removeEventListener(type: "keydown", listener: (event: KeyEvent) => void, capture: boolean): void;
};
declare const MutationObserver: new (callback: () => void) => {
  observe(target: unknown, options: { childList: boolean; subtree: boolean }): void;
  disconnect(): void;
};
declare const PopStateEvent: new (type: string) => unknown;
declare function btoa(text: string): string;
declare const TextEncoder: new () => { encode(text: string): Uint8Array };

// Paseo's test ids (data-testid on web). They can change with a Paseo update.
const DECK = "workspace-deck-entry-"; // + `${serverId}:${workspaceId}`
const TAB = "workspace-tab-"; // + deterministic tab id
const TABS = `[data-testid^="${TAB}agent_"], [data-testid^="${TAB}file_"]`;

interface Shared {
  installs: number;
  stop?: () => void;
}
// One plugin instance runs per connected host; they share one observer and one key listener.
const root = globalThis as { __paseoReopenTab?: Shared };
const shared: Shared = (root.__paseoReopenTab ??= { installs: 0 });

interface Fiber {
  return: Fiber | null;
  memoizedProps?: { value?: unknown } | null;
}
interface RouteNavigation {
  setParams(params: { open: string }): void;
}

/**
 * The workspace route's own navigation object, found through React's tree above the workspace element.
 * Setting its `open` param is what Paseo's links do. Rewriting the URL instead makes the router rebuild
 * every screen (React Navigation resets its root state for a history entry it did not create).
 */
function routeNavigation(deck: El): RouteNavigation | null {
  const node = deck as unknown as Record<string, Fiber | undefined>;
  const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"));
  for (let fiber = key ? node[key] ?? null : null; fiber; fiber = fiber.return) {
    const value = fiber.memoizedProps?.value as { setParams?: unknown; getState?: unknown } | undefined;
    if (typeof value?.setParams === "function" && typeof value.getState === "function") return value as RouteNavigation;
  }
  return null;
}

const decks = () => [...document.querySelectorAll(`[data-testid^="${DECK}"]`)];
const deckKey = (deck: El) => (deck.getAttribute("data-testid") ?? "").slice(DECK.length);

/** Paseo's URL-safe base64 for the file part of a workspace `?open=file:` intent. */
const base64Url = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

function start(): () => void {
  // shortcut: kept in memory only, so the list is lost when the app reloads; persist it if that hurts.
  const open = new Map<string, Set<string>>();
  const closed = new Map<string, string[]>();

  const scan = () => {
    for (const deck of decks()) {
      // No tab row means the workspace is not drawn yet, not that every tab was closed.
      if (!deck.querySelector('[data-testid="workspace-tabs-row"]')) continue;
      const key = deckKey(deck);
      const now = new Set<string>();
      for (const tab of deck.querySelectorAll(TABS)) now.add((tab.getAttribute("data-testid") ?? "").slice(TAB.length));
      const before = open.get(key);
      if (before) closed.set(key, recordClosed(closed.get(key) ?? [], before, now));
      open.set(key, now);
    }
  };

  const reopen = async (deck: El) => {
    const key = deckKey(deck);
    const id = closed.get(key)?.pop();
    const tab = id ? parseTabId(id) : null;
    const base = /^\/h\/[^/]+\/workspace\/[^/]+/.exec(window.location.pathname)?.[0];
    if (!tab || !base) return;
    let intent = `file:${tab.kind === "file" ? base64Url(tab.path) : ""}`;
    if (tab.kind === "agent") {
      // Closing an agent tab archives the agent; Paseo's own "Unarchive" button is this same reload.
      const agent = getPaseoClient(key.slice(0, key.indexOf(":"))).agents.ref(tab.agentId);
      await agent.refresh();
      if (agent.archivedAt) await agent.reload();
      intent = `agent:${tab.agentId}`;
    }
    // The plugin SDK cannot open a tab, but the workspace route opens whatever its `open` param names.
    const navigation = routeNavigation(deck);
    if (navigation) return navigation.setParams({ open: intent });
    // shortcut: last resort when the route's navigation is not found; it works but redraws the whole screen.
    window.history.pushState(null, "", `${base}?open=${encodeURIComponent(intent)}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
  };

  const onKeyDown = (event: KeyEvent) => {
    if (event.code !== "KeyY" || !event.shiftKey || event.altKey || event.repeat) return;
    if (event.metaKey === event.ctrlKey) return; // Cmd on macOS, Ctrl elsewhere
    const deck = decks().find((d) => d.getBoundingClientRect().width > 0);
    if (!deck) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    scan();
    reopen(deck).catch((error) => console.error("[reopen-tab]", error));
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(scan, 100);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  window.addEventListener("keydown", onKeyDown, true);
  scan();
  return () => {
    clearTimeout(timer);
    observer.disconnect();
    window.removeEventListener("keydown", onKeyDown, true);
  };
}

/** Starts tracking closed tabs and the shortcut. Desktop and web only: phones have no tab bar or keyboard. */
export function installReopenTab(): () => void {
  if (Platform.OS !== "web") return () => {};
  if (shared.installs++ === 0) shared.stop = start();
  return () => {
    if (--shared.installs === 0) shared.stop?.();
  };
}
