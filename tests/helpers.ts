import { db, now, type User } from "@/lib/db";
import { newId, newPublicKey } from "@/lib/ids";
import type { Permission } from "@/lib/access";

export function makeUser(opts: { role?: "user" | "admin"; plan?: "free" | "growth" | "agency" } = {}): User {
  const id = newId("usr");
  db()
    .prepare("INSERT INTO users (id, email, name, password_hash, role, plan, created_at) VALUES (?, ?, ?, 'x', ?, ?, ?)")
    .run(id, `${id}@test.example`, id, opts.role || "user", opts.plan || "free", now());
  return db().prepare("SELECT * FROM users WHERE id = ?").get(id) as User;
}

export function grant(user: User, assistantId: string, permissions: Permission[]) {
  db()
    .prepare("INSERT OR REPLACE INTO assistant_access (assistant_id, user_id, permissions, created_at) VALUES (?, ?, ?, ?)")
    .run(assistantId, user.id, permissions.join(","), now());
}

/** An owner with one assistant, one document and one conversation of each kind. */
export function seed() {
  const owner = makeUser({ plan: "agency" });
  const assistantId = newId("ast");
  db()
    .prepare(
      `INSERT INTO assistants (id, user_id, name, system_prompt, public_key, character_name, avatar_seed, created_at)
       VALUES (?, ?, 'Test bot', 'Be helpful.', ?, 'Tess', 'seed', ?)`,
    )
    .run(assistantId, owner.id, newPublicKey(), now());
  const documentId = newId("doc");
  db()
    .prepare("INSERT INTO documents (id, assistant_id, title, source_type, created_at) VALUES (?, ?, 'Doc', 'text', ?)")
    .run(documentId, assistantId, now());
  const conv = (source: "app" | "widget" | "whatsapp") => {
    const id = newId("cnv");
    db()
      .prepare("INSERT INTO conversations (id, assistant_id, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, assistantId, source, now(), now());
    return id;
  };
  return { owner, assistantId, documentId, appConv: conv("app"), widgetConv: conv("widget"), whatsappConv: conv("whatsapp") };
}
