import "server-only";
import { db, now, type Assistant, type User } from "./db";
import { newId, newPublicKey } from "./ids";
import { assertCanCreateAssistant } from "./usage";
import { pickCharacterName, randomSeed } from "./character";

export const DEFAULT_SYSTEM_PROMPT = `You are a friendly, knowledgeable support assistant for our business.
Answer customer questions accurately using the knowledge base, keep a warm and professional tone,
and suggest contacting the team when you are not sure.`;

export function listAssistants(userId: string): (Assistant & { doc_count: number; conv_count: number })[] {
  return db()
    .prepare(
      `SELECT a.*, (SELECT COUNT(*) FROM documents d WHERE d.assistant_id = a.id) AS doc_count,
              (SELECT COUNT(*) FROM conversations c WHERE c.assistant_id = a.id) AS conv_count
       FROM assistants a WHERE a.user_id = ? ORDER BY a.created_at DESC`,
    )
    .all(userId) as (Assistant & { doc_count: number; conv_count: number })[];
}

export function getOwnedAssistant(user: User, id: string): Assistant | null {
  const a = db().prepare("SELECT * FROM assistants WHERE id = ?").get(id) as Assistant | undefined;
  if (!a) return null;
  if (a.user_id !== user.id && user.role !== "admin") return null;
  return a;
}

export function getAssistantByPublicKey(key: string): Assistant | null {
  return (db().prepare("SELECT * FROM assistants WHERE public_key = ?").get(key) as Assistant | undefined) || null;
}

export function characterNamesTaken(userId: string, exceptAssistantId?: string): string[] {
  return (
    db().prepare("SELECT character_name FROM assistants WHERE user_id = ? AND id != ?").all(userId, exceptAssistantId || "") as {
      character_name: string;
    }[]
  ).map((r) => r.character_name);
}

export function createAssistant(user: User, name: string): Assistant {
  assertCanCreateAssistant(user);
  const id = newId("ast");
  const character = pickCharacterName(characterNamesTaken(user.id));
  db()
    .prepare(
      `INSERT INTO assistants (id, user_id, name, system_prompt, brand_name, public_key, welcome_message, character_name, avatar_seed, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      user.id,
      name,
      DEFAULT_SYSTEM_PROMPT,
      name,
      newPublicKey(),
      `Hi, I'm ${character}! 👋 How can I help you today?`,
      character,
      randomSeed(),
      now(),
    );
  return db().prepare("SELECT * FROM assistants WHERE id = ?").get(id) as Assistant;
}
