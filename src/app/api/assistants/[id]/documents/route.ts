import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { db } from "@/lib/db";
import { addDocument, extractFromFile, fetchUrl, MAX_FILE_BYTES } from "@/lib/ingest";
import { assertCanAddDocument } from "@/lib/usage";
import { getUserById } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 120;

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "knowledge");
  const docs = db().prepare(`SELECT d.*, COALESCE(NULLIF(u.name, ''), u.email) AS added_by_name FROM documents d LEFT JOIN users u ON u.id = d.added_by
       WHERE d.assistant_id = ? ORDER BY d.created_at DESC`).all(id);
  return json({ documents: docs });
});

const jsonBody = z.union([
  z.object({ url: z.string().url("Enter a valid URL") }),
  z.object({ title: z.string().trim().min(1, "Title is required").max(200), text: z.string().trim().min(20, "Add at least a sentence of text") }),
]);

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "knowledge");
  const owner = getUserById(assistant.user_id)!;
  assertCanAddDocument(owner);

  const ctype = req.headers.get("content-type") || "";
  let docId: string;
  try {
    if (ctype.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) throw new HttpError(400, "No file uploaded");
      if (file.size > MAX_FILE_BYTES) throw new HttpError(413, "File is larger than 10 MB");
      const text = await extractFromFile(file);
      docId = await addDocument({ assistantId: id, title: file.name, sourceType: "file", source: file.name, text, addedBy: user.id });
    } else {
      const body = jsonBody.parse(await req.json());
      if ("url" in body) {
        const { title, text } = await fetchUrl(body.url);
        docId = await addDocument({ assistantId: id, title, sourceType: "url", source: body.url, text, addedBy: user.id });
      } else {
        docId = await addDocument({ assistantId: id, title: body.title, sourceType: "text", source: "", text: body.text, addedBy: user.id });
      }
    }
  } catch (e) {
    if (e instanceof HttpError || e instanceof z.ZodError) throw e;
    throw new HttpError(422, e instanceof Error ? e.message : "Could not process this source");
  }
  return json({ document: { ...(db().prepare("SELECT * FROM documents WHERE id = ?").get(docId) as object), added_by_name: user.name || user.email } }, 201);
});
