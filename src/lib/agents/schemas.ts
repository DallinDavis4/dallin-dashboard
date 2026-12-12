import { z } from "zod";

const slug = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9-_]*$/, "lowercase letters, digits, - and _ only");

const jsonValue: z.ZodType<unknown> = z.lazy(() =>
  z.union([z.string().max(2000), z.number(), z.boolean(), z.null(), z.array(jsonValue).max(50), z.record(z.string().max(64), jsonValue)]),
);

export const cardStatus = z.enum(["ok", "active", "attention", "alert", "idle", "done"]);

export const upsertCardInput = z.object({
  key: slug.describe("Stable slug for the card, e.g. 'pipeline'. Same key updates the same tile."),
  title: z.string().min(1).max(120).optional(),
  section: z.string().min(1).max(40).optional().describe("Left-rail section, e.g. 'Sales', 'Projects', 'Today'"),
  status: cardStatus.optional(),
  body: z.string().max(2000).nullable().optional(),
  data: z
    .record(z.string().max(64), jsonValue)
    .optional()
    .describe(
      "Merged into the card's existing data. Known fields: value (number), unit, delta, metric (metric slug for a sparkline), progress (0-1), items (list of strings).",
    ),
});

export const postActivityInput = z.object({
  kind: z.enum(["update", "alert", "done"]).default("update"),
  title: z.string().min(1).max(200),
  body: z.string().max(2000).nullable().optional(),
  link: z.url({ protocol: /^https?$/ }).max(500).nullable().optional(),
  card_key: slug.nullable().optional().describe("Key of the card this item relates to, if any"),
  source: z.string().max(40).optional().describe("Where it came from: duet, grok, elevenlabs, manual. Defaults to the agent name."),
});

export const recordMetricInput = z.object({
  metric: slug,
  value: z.number().finite(),
  unit: z.string().max(24).nullable().optional(),
});

export const setAgentStatusInput = z.object({
  status: z.enum(["busy", "idle", "down"]),
});

export const ingestBody = z.discriminatedUnion("type", [
  z.object({ type: z.literal("activity") }).extend(postActivityInput.shape),
  z.object({ type: z.literal("card") }).extend(upsertCardInput.shape),
  z.object({ type: z.literal("metric") }).extend(recordMetricInput.shape),
  z.object({ type: z.literal("status") }).extend(setAgentStatusInput.shape),
]);
