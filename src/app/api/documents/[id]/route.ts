import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { db, type DocumentRow } from "@/lib/db";

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  const d = db().prepare("SELECT * FROM documents WHERE id = ?").get(id) as DocumentRow | undefined;
  if (!d) throw new HttpError(404, "Document not found");
  requireAssistantApi(user, d.assistant_id, "knowledge", "Document not found");
  const chunks = db().prepare("SELECT idx, content FROM chunks WHERE document_id = ? ORDER BY idx").all(id);
  return json({ document: d, chunks });
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  const d = db().prepare("SELECT * FROM documents WHERE id = ?").get(id) as DocumentRow | undefined;
  if (!d) throw new HttpError(404, "Document not found");
  requireAssistantApi(user, d.assistant_id, "knowledge", "Document not found");
  db().prepare("DELETE FROM documents WHERE id = ?").run(id);
  return json({ ok: true });
});
