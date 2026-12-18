import type { PluginComposerItemProps } from "@getpaseo/plugin/client";
import { useComposer, usePaseo, useRpc, useWorkspace } from "@getpaseo/plugin/client";
import { Combobox, type ComboboxItem } from "@getpaseo/plugin/client/ui";
import { Platform } from "react-native";
import { searchFiles } from "../shared/search";
import { matchesWords, quotePath, sessionReference, workspaceIdFromPath } from "./composer-text";

/** The control's title; the shortcut finds it in the page by it. */
export const TOOLBAR_TITLE = "참조 검색";
const FILES_SHOWN = 20;
const SESSIONS_SHOWN = 5;

type Pick = ComboboxItem & { reference: string };

/**
 * "참조 검색" in the composer toolbar, which is also there before a session's first message. Other sessions on this host lead, then files; a pick goes into the prompt at the cursor.
 */
export function ReferenceSearch(_props: PluginComposerItemProps) {
  const composer = useComposer();
  const paseo = usePaseo();
  const search = useRpc(searchFiles);
  // shortcut: the composer does not say which workspace it is in, so files come from the workspace in
  // the URL (web and desktop); phones and the New workspace screen find sessions only.
  const workspaceId = Platform.OS === "web" ? workspaceIdFromPath((globalThis as { location?: { pathname: string } }).location?.pathname ?? "") : null;
  const cwd = useWorkspace(workspaceId ?? "", (workspace) => workspace?.directory);
  return (
    <Combobox<Pick>
      title={TOOLBAR_TITLE}
      icon="Search"
      value={null}
      search={async ({ query }) => {
        const words = query.trim();
        // shortcut: only the first 100 live agents on this host; page through them if sessions go missing.
        const { entries } = await paseo.agents.list({ page: { limit: 100 }, filter: { includeArchived: false } });
        const sessions = entries
          .map(({ agent }) => agent)
          .filter((agent) => agent.title && !agent.internal && !agent.archivedAt && (!words || matchesWords(agent.title, words)))
          .sort((a, b) => (b.lastUserMessageAt ?? b.createdAt).localeCompare(a.lastUserMessageAt ?? a.createdAt))
          .slice(0, SESSIONS_SHOWN)
          .map((agent): Pick => ({ id: `session:${agent.id}`, label: `💬 ${agent.title}`, description: agent.cwd.split("/").pop(), reference: sessionReference(agent.title!, agent.id) }));
        if (!words || !cwd) return sessions;
        const { files } = await search({ cwd, query: words, limit: FILES_SHOWN });
        return [
          ...sessions,
          ...files.map(({ path, kind }): Pick => {
            const slash = path.lastIndexOf("/");
            return { id: path, label: path.slice(slash + 1) + (kind === "directory" ? "/" : ""), description: slash >= 0 ? path.slice(0, slash) : undefined, reference: quotePath(path) };
          }),
        ];
      }}
      onSelect={async ({ item }) => {
        composer.insertText(`${composer.prompt && !/\s$/.test(composer.prompt) ? " " : ""}${item.reference} `);
        await composer.focus();
      }}
    />
  );
}
