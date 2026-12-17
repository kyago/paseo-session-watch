import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** Where an agent's command hits one of the user's Claude Code `ask` rules: offsets into the raw command. */
export const triggerSchema = z.object({ start: z.number(), end: z.number(), rule: z.string() });
export type Trigger = z.infer<typeof triggerSchema>;

export const triggersRpc = defineRpc({
  name: "permission.triggers",
  input: z.object({ command: z.string().min(1).max(20_000), cwd: z.string().min(1) }),
  output: z.object({ triggers: z.array(triggerSchema) }),
});

/** What Haiku says about a shell command an agent asks to run: a summary and the parts worth a second look. */
export const explanationSchema = z.object({
  summary: z.string(),
  /** `text` is copied verbatim from the command so the card can highlight it. */
  risks: z.array(z.object({ text: z.string(), reason: z.string() })),
});
export type Explanation = z.infer<typeof explanationSchema>;

export const explainRpc = defineRpc({
  name: "permission.explain",
  input: z.object({ requestId: z.string().min(1), command: z.string().min(1).max(20_000), reason: z.string().optional(), cwd: z.string().min(1).optional() }),
  output: z.object({ explanation: explanationSchema.nullable() }),
});
