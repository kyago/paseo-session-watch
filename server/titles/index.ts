import path from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { retitleSession, titleSettings } from "../../shared/titles";
import { readAgentRecords } from "./agents.ts";
import { generateTitle, paseo, type TitleModel } from "./cli.ts";
import { paseoHome } from "./paseo-home.ts";
import { onTurn, TitleStore, titleContext } from "./titles.ts";
import { type Message, readTranscript, transcriptFiles } from "./transcript.ts";

// Same path the former session-titles plugin used, so its per-session state (hand-set titles stay locked) carries over.
const store = new TitleStore(path.join(paseoHome(), "plugin-data", "session-titles", "titles.json"));
const busy = new Set<string>();

// The hook's agent snapshot can carry the title from before our last rename; the record on disk is current.
const recordOf = async (agentId: string) => (await readAgentRecords()).find((record) => record.id === agentId);

async function messagesFor(sessionId: string | null | undefined, fallback: () => Promise<Message[]>): Promise<Message[]> {
  const file = sessionId ? ((await transcriptFiles()).get(sessionId) ?? (await transcriptFiles(true)).get(sessionId)) : undefined;
  return file ? await readTranscript(file) : await fallback();
}

let contextChars = 5000;
let titleModel: TitleModel = { provider: "claude", model: "" };

async function applyTitle(agentId: string, messages: Message[], current: string, previous?: string): Promise<string | null> {
  const title = await generateTitle(titleContext(messages, previous, contextChars), previous, titleModel);
  if (title && title !== current) await paseo(["agent", "update", agentId, "--name", title, "--json"]);
  return title;
}

/** Purpose titles for sessions: after the 1st and 3rd turn and every 10th, plus `/retitle` through the RPC. */
export function installTitles(server: PluginServerContext): () => void {
  const settings = server.registerSettings(titleSettings);
  const apply = (state: Awaited<ReturnType<typeof settings.read>>) => {
    if (state.status !== "ready") return;
    contextChars = state.values.contextChars;
    titleModel = { provider: state.values.provider, model: state.values.model };
  };
  void settings.read().then(apply);
  const stopSettings = settings.subscribe(apply);

  server.handle(retitleSession, async ({ agentId }) => {
    const record = await recordOf(agentId);
    if (!record) throw new Error("세션을 찾지 못했습니다.");
    const messages = await messagesFor(record.sessionId, async () => []);
    if (messages.length === 0) throw new Error("대화 기록이 없어 제목을 지을 수 없습니다.");
    const title = await applyTitle(agentId, messages, record.title);
    const state = await store.get(agentId);
    Object.assign(state, { auto: title ?? state.auto, locked: false });
    await store.save();
    return { title };
  });

  const stopHook = server.addHook("agent.turn.after", async ({ agent, turnId, outcome }, { paseo: sdk }) => {
    if (agent.parentAgentId || outcome.kind !== "completed" || busy.has(agent.id)) return;
    busy.add(agent.id);
    try {
      const record = await recordOf(agent.id);
      const current = record?.title ?? agent.title ?? "";
      const state = await store.get(agent.id);
      // Providers without a readable transcript: the finished turn from Paseo's timeline.
      const fromTimeline = async (): Promise<Message[]> => {
        if (!turnId) return [];
        const page = await sdk.agents.ref(agent.id).timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true });
        return page.entries.flatMap(({ item, turnId: id }) =>
          id === turnId && (item.type === "user_message" || item.type === "assistant_message")
            ? [{ role: item.type === "user_message" ? ("user" as const) : ("assistant" as const), text: item.text }]
            : [],
        );
      };
      const messages = await messagesFor(record?.sessionId, fromTimeline);
      state.first ??= messages.find((message) => message.role === "user")?.text;
      const action = onTurn(state, current, state.first);
      await store.save();
      if (action !== "retitle" || messages.length === 0) return;
      const title = await applyTitle(agent.id, messages, current, state.auto);
      if (title) {
        state.auto = title;
        await store.save();
      }
    } catch (error) {
      console.error(`[session-watch] title for ${agent.id} failed`, error);
    } finally {
      busy.delete(agent.id);
    }
  });

  return () => {
    stopHook();
    stopSettings();
  };
}
