import type { PluginClientContext } from "@getpaseo/plugin/client";
import { AppRegistry, Platform } from "react-native";
import { clickPill, installTrigger } from "./client/composer";
import { OverlayRoot } from "./client/overlay";
import { installPills, PILL_TITLE } from "./client/pills";
import { SearchBox } from "./client/search-box";
import { SettingsBridge } from "./client/settings-bridge";
import { TriggerSettingsScreen } from "./client/settings-screen";
import { shared } from "./client/shared-state";
import { registerHost } from "./client/hosts";
import { SessionsItem } from "./client/sidebar";
import { WorkspaceSessionsBadge } from "./client/workspace-badge";
import { createOverlayRoot } from "./client/web";
import { explainRpc } from "./shared/explain";
import { hostIdRpc } from "./shared/host";
import { clientLog } from "./shared/search";
import { setI18n, text } from "./client/text";
import { installTitles } from "./client/titles";
import { AboutScreen } from "./client/about-screen";
import { installReopenTab } from "./client/reopen-tab";

const APP_KEY = "paseo-session-watch";

/** Mounts the session list and approval cards in their own root over the window, outside Paseo's layout. */
function mount(): () => void {
  const root = createOverlayRoot();
  if (!root) return () => {};
  AppRegistry.registerComponent(APP_KEY, () => OverlayRoot);
  // react-native-web returns the React root here; its unmountApplicationComponentAtRootTag expects that root, not the element.
  const app = AppRegistry.runApplication(APP_KEY, { rootTag: root.element }) as unknown as { unmount?(): void } | undefined;
  return () => {
    try {
      app?.unmount?.();
    } finally {
      root.remove();
    }
  };
}

/** The "참조 검색" pill above every chat box (files and other sessions), its shortcut and its settings. Phones too. */
function installReferenceSearch(client: PluginClientContext): () => void {
  shared.log = (message) => void client.rpc(clientLog, { message }).catch(() => {});
  const removers = [
    installPills(client, SearchBox),
    client.addSettingsScreen({ id: "trigger", title: "참조 검색", icon: "Keyboard", Component: TriggerSettingsScreen }),
    client.addSidebarFooterItem({ id: "settings-bridge", title: "참조 검색 단축키 설정", Component: SettingsBridge }),
    // The shortcut presses the pill of the open chat. A brand-new session has no agent, so no pill yet.
    installTrigger(() => void clickPill(PILL_TITLE)),
  ];
  return () => {
    for (const remove of removers) void remove();
  };
}

/** The session list and approval cards are desktop only: each host's bundle registers its serverId and one shared panel lists only those hosts. */
export default function contribute(client: PluginClientContext) {
  // Registered first so the feature guide is the plugin's first settings tab.
  const stopAbout = client.addSettingsScreen({ id: "about", title: "기능 안내", icon: "Info", Component: AboutScreen });
  const stopSearchOnly = installReferenceSearch(client);
  const stopTitles = installTitles(client);
  // Cmd/Ctrl+Shift+Y reopens the last closed agent or file tab (formerly the reopen-tab plugin). No-op off web.
  const stopReopen = installReopenTab();
  const stopSearch = () => {
    void stopAbout();
    stopReopen();
    stopSearchOnly();
    stopTitles();
  };
  if (Platform.OS !== "web") return stopSearch;
  setI18n(client.i18n);
  let release: (() => void) | null = null;
  let removeItem: (() => void) | null = null;
  let removeBadge: (() => void) | null = null;
  let stopped = false;
  void client
    .rpc(hostIdRpc, {})
    .then(({ serverId }) => {
      if (stopped) return;
      release = registerHost({ serverId, mount, explain: (input) => client.rpc(explainRpc, input) });
      // Only once this host is in the list, so the row never shows for a host the list leaves out.
      removeItem = client.addSidebarHeaderItem({ id: "sessions", title: text.message("sessions"), Component: SessionsItem });
      // Apps older than this API have no addWorkspaceRowBadgeItem.
      removeBadge = client.addWorkspaceRowBadgeItem?.({
        id: "sessions",
        title: text.message("workspaceBadge"),
        icon: "MessagesSquare",
        Component: WorkspaceSessionsBadge,
      }) ?? null;
    })
    .catch((error) =>
      console.warn("[session-watch] could not start on this host; it stays out of the list", error),
    );
  return () => {
    stopSearch();
    stopped = true;
    release?.();
    removeItem?.();
    removeBadge?.();
  };
}
