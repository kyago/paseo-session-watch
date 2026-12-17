import { getPaseoClient, useHosts } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { rangesOf, segments } from "./highlight";
import { explainOn, triggersOn, useInstalledHosts } from "./hosts";
import { type Palette, usePalette } from "./palette";
import { onPermissionShortcut, openAgentRoute } from "./web";
import { t, type TextKey } from "./text";

type PaseoApi = ReturnType<typeof getPaseoClient>;
type Entry = Awaited<ReturnType<PaseoApi["agents"]["list"]>>["entries"][number];
type Agent = Entry["agent"];
type Permission = Agent["pendingPermissions"][number];
type PermissionResponse = Parameters<
  ReturnType<PaseoApi["agents"]["ref"]>["respondToPermission"]
>[0]["response"];

export type Bucket =
  "needs_input" | "failed" | "running" | "attention" | "done";

interface HostEntry {
  serverId: string;
  host: string;
  agent: Agent;
  project: string;
}

export interface BoardItem extends HostEntry {
  bucket: Bucket;
}

/** Same rule as Paseo's sidebar (protocol deriveAgentStateBucket), which plugins cannot import. */
function bucketOf(agent: Agent): Bucket {
  if (
    agent.pendingPermissions.length > 0 ||
    agent.attentionReason === "permission"
  )
    return "needs_input";
  if (agent.status === "error" || agent.attentionReason === "error")
    return "failed";
  if (agent.status === "running") return "running";
  if (agent.requiresAttention) return "attention";
  return "done";
}

/** Sort by the user's last request only (not status or updatedAt), so agent replies don't reshuffle rows under the cursor. */
const requestedAt = (agent: Agent) => agent.lastUserMessageAt ?? agent.createdAt;

const LABEL: Record<Bucket, TextKey> = {
  needs_input: "bucketNeedsInput",
  failed: "bucketFailed",
  running: "bucketRunning",
  attention: "bucketAttention",
  done: "bucketDone",
};
const tint = (bucket: Bucket, colors: Palette) =>
  ({
    needs_input: colors.warning,
    failed: colors.danger,
    running: colors.accent,
    attention: colors.success,
    done: colors.muted,
  })[bucket];

const baseName = (cwd: string) => cwd.split("/").filter(Boolean).at(-1) ?? cwd;

/**
 * Live agents of every online host where this plugin is installed, not just the bundle's own: a client can be connected to several
 * daemons, and each row must navigate and answer on the host that owns it. Subscriptions re-snapshot
 * after a reconnect.
 */
export function useAgentBoard(): BoardItem[] {
  const installed = useInstalledHosts();
  const hosts = useHosts().filter(
    (host) => host.status === "online" && installed.has(host.serverId),
  );
  const hostKey = hosts
    .map((host) => `${host.serverId}\t${host.label}`)
    .join("\n");
  const [entries, setEntries] = useState<Map<string, HostEntry>>(new Map());
  useEffect(() => {
    const lifetime = new AbortController();
    setEntries(new Map());
    for (const line of hostKey ? hostKey.split("\n") : []) {
      const [serverId, host] = line.split("\t");
      const key = (agentId: string) => `${serverId}:${agentId}`;
      const entry = (agent: Agent, project: string): HostEntry => ({
        serverId,
        host,
        agent,
        project,
      });
      void getPaseoClient(serverId)
        .agents.list({
          subscribe: {},
          signal: lifetime.signal,
          sort: [{ key: "updated_at", direction: "desc" }],
          page: { limit: 200 },
        })
        .then(({ subscription }) => {
          subscription.subscribe({
            snapshot: ({ entries: snapshot }) =>
              setEntries((current) => {
                const next = new Map(
                  [...current].filter(
                    ([, value]) => value.serverId !== serverId,
                  ),
                );
                for (const { agent, project } of snapshot)
                  next.set(
                    key(agent.id),
                    entry(agent, project?.projectName ?? baseName(agent.cwd)),
                  );
                return next;
              }),
            update: (message) => {
              if (message.type !== "agent_update") return;
              const update = message.payload;
              setEntries((current) => {
                const next = new Map(current);
                if (update.kind === "upsert") {
                  const project =
                    update.project?.projectName ??
                    current.get(key(update.agent.id))?.project ??
                    baseName(update.agent.cwd);
                  next.set(key(update.agent.id), entry(update.agent, project));
                } else next.delete(key(update.agentId));
                return next;
              });
            },
          });
        })
        .catch((error) => {
          if (!lifetime.signal.aborted)
            console.error(
              `[session-watch] agent list failed on ${host}`,
              error,
            );
        });
    }
    return () => lifetime.abort();
  }, [hostKey]);
  return [...entries.values()]
    .filter(({ agent }) => !agent.archivedAt)
    .map((entry) => ({ ...entry, bucket: bucketOf(entry.agent) }))
    .sort((a, b) => requestedAt(b.agent).localeCompare(requestedAt(a.agent)));
}

/** The shell command a permission asks to run: Paseo's normalized detail, else the raw tool input. */
function commandOf(permission: Permission): string | null {
  const raw =
    permission.detail?.type === "shell"
      ? permission.detail.command
      : permission.input?.command;
  return typeof raw === "string" && raw.trim() ? raw : null;
}

/** Newlines decide where a command splits, so matching sees the raw text and only the card folds it. */
const fold = (text: string) => text.replace(/\s+/g, " ");

function ago(iso: string): string {
  const minutes = Math.max(
    0,
    Math.round((Date.now() - Date.parse(iso)) / 60_000),
  );
  if (minutes < 1) return t("now");
  if (minutes < 60) return t("minutesAgo", { n: minutes });
  if (minutes < 60 * 24) return t("hoursAgo", { n: Math.round(minutes / 60) });
  return t("daysAgo", { n: Math.round(minutes / 60 / 24) });
}

export function PermissionRow({
  serverId,
  agent,
  permission,
  shortcuts = false,
}: {
  serverId: string;
  agent: Agent;
  permission: Permission;
  /** This row answers the keyboard shortcuts: only the first request of the first approval card. */
  shortcuts?: boolean;
}) {
  const colors = usePalette();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const command = commandOf(permission);
  // The parts that hit the user's own Claude Code ask rules: the reason for the card, so they win over Haiku's guess.
  const matched = useQuery({
    queryKey: ["triggers", serverId, permission.id],
    queryFn: async () => (await triggersOn(serverId)?.({ command: command!, cwd: agent.cwd }))?.triggers ?? [],
    enabled: !!command && permission.provider === "claude",
    staleTime: Infinity,
    retry: false,
  });
  const triggers = matched.data ?? [];
  // Haiku's summary and risky spots, fetched once per request (the daemon started it when the agent asked).
  const explained = useQuery({
    queryKey: ["explain", serverId, permission.id],
    queryFn: async () =>
      (await explainOn(serverId)?.({ requestId: permission.id, command: command!, reason: permission.description, cwd: permission.provider === "claude" ? agent.cwd : undefined }))?.explanation ?? null,
    enabled: !!command,
    staleTime: Infinity,
    retry: false,
  });
  const explanation = explained.data;
  const risks = triggers.length
    ? triggers.map(({ start, end, rule }) => ({ text: command!.slice(start, end), reason: t("askRule", { rule }) }))
    : (explanation?.risks ?? []);
  const ranges = triggers.length
    ? triggers.map(({ start, end }): [number, number] => [start, end])
    : rangesOf(command ?? "", risks.map((risk) => risk.text));
  // Questions need typed answers, which belong in the session itself.
  const choices: {
    label: string;
    response: PermissionResponse;
    danger?: boolean;
  }[] =
    permission.kind === "question"
      ? []
      : permission.actions?.length
        ? permission.actions.map((action) => ({
            label: action.label,
            response: {
              behavior: action.behavior,
              selectedActionId: action.id,
            },
            danger: action.behavior === "deny",
          }))
        : [
            { label: t("allow"), response: { behavior: "allow" } },
            { label: t("deny"), response: { behavior: "deny" }, danger: true },
          ];
  const respond = async (response: PermissionResponse) => {
    setPending(true);
    setError(null);
    try {
      await getPaseoClient(serverId)
        .agents.ref(agent.id)
        .respondToPermission({ requestId: permission.id, response });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setPending(false);
    }
  };
  const shortcutChoice = {
    allow: choices.find((choice) => !choice.danger),
    deny: choices.find((choice) => choice.danger),
  };
  const respondRef = useRef(respond);
  respondRef.current = respond;
  const choiceRef = useRef(shortcutChoice);
  choiceRef.current = shortcutChoice;
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  useEffect(() => {
    if (!shortcuts) return;
    return onPermissionShortcut((kind) => {
      const choice = kind === "go" ? undefined : choiceRef.current[kind];
      if (!choice || pendingRef.current) return false;
      void respondRef.current(choice.response);
      return true;
    });
  }, [shortcuts]);
  const hint = (choice: (typeof choices)[number]) =>
    !shortcuts ? "" : choice === shortcutChoice.allow ? " ⌘⌥Y" : choice === shortcutChoice.deny ? " ⌘⌥N" : "";
  return (
    <View
      style={{
        marginTop: 6,
        padding: 8,
        borderRadius: 8,
        backgroundColor: colors.raised,
        gap: 6,
      }}
    >
      <Text
        numberOfLines={2}
        style={{ color: colors.foreground, fontSize: 12 }}
      >
        {permission.title ?? permission.name}
      </Text>
      {command ? (
        <>
          {explanation || explained.isFetching ? (
            <Text style={{ color: explanation ? colors.foreground : colors.muted, fontSize: 12 }}>
              {explanation ? explanation.summary : t("explaining")}
            </Text>
          ) : null}
          <Text
            numberOfLines={8}
            ellipsizeMode="tail"
            style={{ color: colors.foreground, fontSize: 11, fontFamily: "monospace" }}
          >
            ${" "}
            {segments(command, ranges).map((segment, index) =>
              segment.risky ? (
                <Text
                  key={index}
                  style={{ color: colors.danger, backgroundColor: "rgba(239,68,68,0.15)", fontWeight: "600" }}
                >
                  {fold(segment.text)}
                </Text>
              ) : (
                fold(segment.text)
              ),
            )}
          </Text>
          {risks.map((risk, index) => (
            <Text key={index} numberOfLines={2} style={{ fontSize: 11, color: colors.muted }}>
              <Text style={{ color: colors.danger }}>⚠ </Text>
              <Text style={{ fontFamily: "monospace", color: colors.foreground }}>
                {risk.text.length > 80 ? `${fold(risk.text).slice(0, 80)}…` : fold(risk.text)}
              </Text>
              {" — "}
              {risk.reason}
            </Text>
          ))}
        </>
      ) : null}
      {permission.description ? (
        <Text numberOfLines={3} style={{ color: colors.muted, fontSize: 11 }}>
          {permission.description}
        </Text>
      ) : null}
      {choices.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {choices.map((choice) => (
            <Pressable
              key={choice.label}
              disabled={pending}
              accessibilityRole="button"
              onPress={() => void respond(choice.response)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 6,
                opacity: pending ? 0.5 : 1,
                backgroundColor: choice.danger ? colors.surface : colors.accent,
                borderWidth: 1,
                borderColor: choice.danger ? colors.border : colors.accent,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  color: choice.danger
                    ? colors.foreground
                    : colors.accentForeground,
                }}
              >
                {choice.label}
                {hint(choice)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={{ color: colors.muted, fontSize: 11 }}>
          {t("answerInSession")}
        </Text>
      )}
      {error ? (
        <Text style={{ color: colors.danger, fontSize: 11 }}>{error}</Text>
      ) : null}
    </View>
  );
}

function AgentRow({ item, showHost }: { item: BoardItem; showHost: boolean }) {
  const colors = usePalette();
  const { agent, bucket, project, serverId, host } = item;
  return (
    <View
      style={{
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("openSession", { title: agent.title ?? t("untitled") })}
        onPress={() => openAgentRoute(serverId, agent.id, agent.workspaceId)}
        style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
      >
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: tint(bucket, colors),
          }}
        />
        <View style={{ flex: 1 }}>
          <Text
            numberOfLines={1}
            style={{ color: colors.foreground, fontSize: 13 }}
          >
            {agent.title ?? t("untitled")}
          </Text>
          <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11 }}>
            {showHost ? `${host} · ` : ""}
            {project} · {t(LABEL[bucket])} ·{" "}
            {ago(agent.attentionTimestamp ?? agent.updatedAt)}
          </Text>
        </View>
      </Pressable>
      {agent.pendingPermissions.map((permission) => (
        <PermissionRow
          key={permission.id}
          serverId={serverId}
          agent={agent}
          permission={permission}
        />
      ))}
    </View>
  );
}

export function AgentBoard({ items }: { items: BoardItem[] }) {
  const colors = usePalette();
  const [showDone, setShowDone] = useState(false);
  const active = items.filter((item) => item.bucket !== "done");
  const done = items.length - active.length;
  const visible = showDone ? items : active;
  const showHost = new Set(items.map((item) => item.serverId)).size > 1;
  return (
    // Shrinks to its rows inside a capped popover, scrolling only past the cap.
    <View style={{ flexShrink: 1 }}>
      <ScrollView style={{ flexGrow: 0 }}>
        {visible.length ? (
          visible.map((item) => (
            <AgentRow
              key={`${item.serverId}:${item.agent.id}`}
              item={item}
              showHost={showHost}
            />
          ))
        ) : (
          <Text style={{ color: colors.muted, padding: 16 }}>
            {t("empty")}
          </Text>
        )}
      </ScrollView>
      {done ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowDone((value) => !value)}
          style={{
            padding: 10,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            alignItems: "center",
          }}
        >
          <Text style={{ color: colors.muted, fontSize: 12 }}>
            {showDone ? t("hideDone") : t("showDone", { n: done })}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
