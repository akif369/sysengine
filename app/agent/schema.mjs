import { z } from "zod";
const id = z.number().int().positive();
const message = z.string().trim().min(1).max(1200);
const target = z.number().int().positive().max(180);
export const actionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("click"), target }),
  z.strictObject({
    action: z.literal("type"),
    target,
    value: z.string().max(800),
  }),
  z.strictObject({
    action: z.literal("select"),
    target,
    value: z.union([z.string().max(200), id]).transform(String),
  }),
  z.strictObject({
    action: z.literal("press"),
    target,
    key: z.enum([
      "Tab",
      "Enter",
      "Escape",
      "Backspace",
      "ArrowUp",
      "ArrowDown",
    ]),
  }),
  z.strictObject({
    action: z.literal("scroll"),
    direction: z.enum(["up", "down"]),
  }),
  z.strictObject({ action: z.literal("patients"), query: message.max(100) }),
  z.strictObject({
    action: z.literal("availability"),
    day: z.iso.date(),
    doctor: id.optional(),
    patient: id.optional(),
  }),
  z.strictObject({ action: z.literal("point"), target, message }),
  z.strictObject({ action: z.literal("ask"), message }),
  z.strictObject({ action: z.literal("done"), message }),
]);
// Claude's structured output takes a single object, not a union. Offer every
// tool's fields here. actionSchema still checks each action on its own.
export const flatActionSchema = z
  .object({
    ...Object.assign({}, ...actionSchema.options.map((tool) => tool.shape)),
    value: z.string(),
    plan: z.array(z.string()),
    step: z.int(),
  })
  .partial()
  .extend({
    action: z.enum(
      actionSchema.options.map((tool) => tool.shape.action.value),
    ),
  });
