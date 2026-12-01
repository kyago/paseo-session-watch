import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** What Haiku says about a shell command an agent asks to run: a summary and the parts worth a second look. */
export const explanationSchema = z.object({
  summary: z.string(),
  /** `text` is copied verbatim from the command so the card can highlight it. */
  risks: z.array(z.object({ text: z.string(), reason: z.string() })),
});
export type Explanation = z.infer<typeof explanationSchema>;

export const explainRpc = defineRpc({
  name: "permission.explain",
  input: z.object({ requestId: z.string().min(1), command: z.string().min(1).max(20_000) }),
  output: z.object({ explanation: explanationSchema.nullable() }),
});
