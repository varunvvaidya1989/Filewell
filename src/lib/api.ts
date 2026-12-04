import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { currentUser } from "./auth";
import type { User } from "./db";
import { LimitError } from "./usage";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });

export function handleError(err: unknown) {
  if (err instanceof HttpError) return json({ error: err.message }, err.status);
  if (err instanceof LimitError) return json({ error: err.message, code: "limit" }, 402);
  // `field` names the first invalid field, so forms can point at it.
  if (err instanceof ZodError) return json({ error: err.issues[0]?.message || "Invalid input", field: err.issues[0]?.path.join(".") || undefined }, 400);
  console.error(err);
  return json({ error: err instanceof Error ? err.message : "Server error" }, 500);
}

export async function authed(): Promise<User> {
  const u = await currentUser();
  if (!u) throw new HttpError(401, "Not signed in");
  return u;
}

/** Signed-in agency (owner) account. Client logins get 403 on account-level actions like billing. */
export async function authedOwner(): Promise<User> {
  const u = await authed();
  if (u.account_type === "client") throw new HttpError(403, "This action is only available to the account owner.");
  return u;
}

type Ctx<P> = { params: Promise<P> };

export function route<P = Record<string, never>>(fn: (req: Request, params: P) => Promise<Response>) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      return await fn(req, (await ctx?.params) as P);
    } catch (e) {
      return handleError(e);
    }
  };
}
