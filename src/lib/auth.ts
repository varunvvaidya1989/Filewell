import "server-only";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { db, now, type User } from "./db";
import { newId } from "./ids";

const COOKIE = "fw_session";
const MAX_AGE = 60 * 60 * 24 * 30;

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) {
    if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET must be set in production");
    return new TextEncoder().encode("filewell-dev-secret-do-not-use-in-production");
  }
  return new TextEncoder().encode(s);
}

export const adminEmails = () =>
  (process.env.ADMIN_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 11);
}

export function findUserByEmail(email: string): User | undefined {
  return db().prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase()) as User | undefined;
}

export function getUserById(id: string): User | undefined {
  return db().prepare("SELECT * FROM users WHERE id = ?").get(id) as User | undefined;
}

export async function createUser(email: string, password: string, name: string): Promise<User> {
  const id = newId("usr");
  const role = adminEmails().includes(email.toLowerCase()) ? "admin" : "user";
  db()
    .prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, email.toLowerCase(), name, await hashPassword(password), role, now());
  return getUserById(id)!;
}

export async function verifyLogin(email: string, password: string): Promise<User | null> {
  const user = findUserByEmail(email);
  // No account, or one made with Google that has no password: same work, same answer.
  if (!user || !user.password_hash) {
    await bcrypt.compare(password, "$2a$11$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
    return null;
  }
  if (!(await bcrypt.compare(password, user.password_hash))) return null;
  return promoteIfAdmin(user);
}

/** Promotes the user to admin if listed in ADMIN_EMAILS (checked at every sign-in). */
export function promoteIfAdmin(user: User): User {
  if (user.role !== "admin" && adminEmails().includes(user.email)) {
    db().prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(user.id);
    user.role = "admin";
  }
  return user;
}

export async function startSession(userId: string) {
  const token = await new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

/**
 * A session stays valid unless the password was reset after it was issued.
 * JWT "iat" is in whole seconds, so compare at second precision.
 */
export function sessionStillValid(issuedAtSeconds: number | undefined, user: Pick<User, "password_changed_at">): boolean {
  if (!user.password_changed_at) return true;
  if (!issuedAtSeconds) return false;
  return issuedAtSeconds >= Math.floor(user.password_changed_at / 1000);
}

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    const user = payload.sub ? getUserById(payload.sub) : undefined;
    if (!user || !sessionStillValid(payload.iat, user)) return null;
    return user;
  } catch {
    return null;
  }
}

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

/** Pages for the account owner only (billing, analytics, clients). Client logins go back to their assistants. */
export async function requireOwner(): Promise<User> {
  const user = await requireUser();
  if (user.account_type === "client") redirect("/app");
  return user;
}

export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/app");
  return user;
}
