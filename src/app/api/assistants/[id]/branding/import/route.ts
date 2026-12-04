import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { BrandImportError, importBrand } from "@/lib/brand-import";
import { rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";

const body = z.object({ url: z.string().trim().min(1, "Enter your website address").max(300) });

/** "Match my website": suggests a logo, colours, font and name from the site. Saves nothing. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "manage");
  if (!rateLimit(`brand-import:${user.id}`, 10, 10 * 60_000)) throw new HttpError(429, "Too many website checks. Try again in a few minutes.");
  const { url } = body.parse(await req.json());
  try {
    return json({ suggestion: await importBrand(url) });
  } catch (e) {
    if (e instanceof BrandImportError) throw new HttpError(422, e.message);
    throw e;
  }
});
