import "server-only";
import { generateText, Output } from "ai";
import { z } from "zod";
import { MODEL } from "./llm";
import { TRANSLATED_LOCALES, WIDGET_LOCALES } from "./i18n/widget";

const schema = z.object(Object.fromEntries(TRANSLATED_LOCALES.map((l) => [l, z.string().min(1).max(600)])) as Record<(typeof TRANSLATED_LOCALES)[number], z.ZodString>);

/**
 * Translates a widget welcome message into every supported Indian language in one call.
 * Names, brands, emoji and Markdown are kept as they are.
 */
export async function translateWelcome(text: string, keep: { brand: string; character: string }) {
  const languages = TRANSLATED_LOCALES.map((l) => `${l}: ${WIDGET_LOCALES[l].label}`).join(", ");
  const { output } = await generateText({
    model: MODEL(),
    output: Output.object({ schema }),
    system:
      "You translate short customer-facing chat greetings for Indian businesses. Write natural, warm, everyday language as a local customer service person would, not literal or bookish translations. Use the native script of each language. Keep brand names, people's names, emoji, URLs, phone numbers and Markdown formatting exactly as they are. Prefer gender-neutral phrasing.",
    prompt: `Translate this welcome message into each language (${languages}).\nKeep these names unchanged: "${keep.brand}", "${keep.character}".\n\n<message>\n${text}\n</message>`,
  });
  // Trim and cap to the same 500 characters the settings form allows.
  return Object.fromEntries(Object.entries(output).map(([k, v]) => [k, String(v).trim().slice(0, 500)])) as Record<string, string>;
}
