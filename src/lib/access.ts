import "server-only";
import { notFound } from "next/navigation";
import { db, type Assistant, type User } from "./db";
import { HttpError } from "./api";

/**
 * What a signed-in user may do with one assistant.
 *
 * - The assistant's owner (the agency) and platform admins can do everything.
 * - Anyone else needs a row in `assistant_access` listing their permissions:
 *   - `knowledge`: view and edit the knowledge base, and test it in the playground
 *   - `inbox`:     read customer conversations (website widget, WhatsApp)
 *   - `reply`:     reply to customers from the inbox (implies `inbox`)
 *   - `manage`:    settings, embed code, WhatsApp setup, keys, deleting the assistant
 */
export const PERMISSIONS = ["manage", "knowledge", "inbox", "reply"] as const;
export type Permission = (typeof PERMISSIONS)[number];

export type AccessContext = { isOwner: boolean; isAdmin: boolean; grants: ReadonlySet<Permission> };

/** Pure permission check, kept separate from the database so it is easy to test. */
export function can(ctx: AccessContext, need: Permission): boolean {
  if (ctx.isOwner || ctx.isAdmin) return true;
  if (ctx.grants.has("manage")) return true;
  if (need === "inbox" && ctx.grants.has("reply")) return true;
  return ctx.grants.has(need);
}

/** True when the user can see the assistant at all (any permission). */
export function hasAnyAccess(ctx: AccessContext): boolean {
  return ctx.isOwner || ctx.isAdmin || ctx.grants.size > 0;
}

export function parsePermissions(raw: string | null | undefined): Set<Permission> {
  const set = new Set<Permission>();
  for (const p of (raw || "").split(",")) {
    const t = p.trim() as Permission;
    if ((PERMISSIONS as readonly string[]).includes(t)) set.add(t);
  }
  return set;
}

export function accessContext(user: User, assistant: Assistant): AccessContext {
  const isOwner = assistant.user_id === user.id;
  const isAdmin = user.role === "admin";
  if (isOwner || isAdmin) return { isOwner, isAdmin, grants: new Set() };
  const row = db()
    .prepare("SELECT permissions FROM assistant_access WHERE assistant_id = ? AND user_id = ?")
    .get(assistant.id, user.id) as { permissions: string } | undefined;
  return { isOwner, isAdmin, grants: parsePermissions(row?.permissions) };
}

export type AccessResult =
  | { ok: true; assistant: Assistant; ctx: AccessContext }
  | { ok: false; reason: "not_found" | "forbidden" };

/**
 * Loads an assistant and checks one permission. With `need` omitted, any access is enough
 * (used by the assistant layout, which only decides which tabs to show).
 */
export function checkAssistant(user: User, assistantId: string, need?: Permission): AccessResult {
  const assistant = db().prepare("SELECT * FROM assistants WHERE id = ?").get(assistantId) as Assistant | undefined;
  if (!assistant) return { ok: false, reason: "not_found" };
  const ctx = accessContext(user, assistant);
  // Users with no access at all get "not found", so assistant ids can't be probed.
  if (!hasAnyAccess(ctx)) return { ok: false, reason: "not_found" };
  if (need && !can(ctx, need)) return { ok: false, reason: "forbidden" };
  return { ok: true, assistant, ctx };
}

/** For API routes: returns the assistant or throws 404 / 403. */
export function requireAssistantApi(user: User, assistantId: string, need?: Permission, notFoundMessage = "Assistant not found") {
  const r = checkAssistant(user, assistantId, need);
  if (!r.ok) {
    if (r.reason === "forbidden") throw new HttpError(403, "You don't have permission to do that.");
    throw new HttpError(404, notFoundMessage);
  }
  return r;
}

/** For pages: returns the assistant or renders the 404 page (no hint that it exists). */
export function requireAssistantPage(user: User, assistantId: string, need?: Permission) {
  const r = checkAssistant(user, assistantId, need);
  if (!r.ok) notFound();
  return r;
}

/** Which assistant tabs a user may see. */
export function tabsFor(ctx: AccessContext) {
  return {
    playground: can(ctx, "knowledge"),
    knowledge: can(ctx, "knowledge"),
    inbox: can(ctx, "inbox"),
    manage: can(ctx, "manage"),
  };
}
