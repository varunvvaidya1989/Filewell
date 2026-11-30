// Usage: npm run reset-link -- someone@example.com
// Prints a single-use password reset link (valid 24 hours) for any account, so the operator
// can help an agency owner who forgot their password. Send the link to them privately.
// Same format as links created in the app (see src/lib/password-reset.ts).
import crypto from "node:crypto";
import Database from "better-sqlite3";

const email = (process.argv[2] || "").trim().toLowerCase();
if (!email) {
  console.error("Usage: npm run reset-link -- <email>");
  process.exit(1);
}
const db = new Database(process.env.DATABASE_PATH || "./data/filewell.db");
const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'password_resets'").get();
if (!hasTable) {
  console.error("The database hasn't been upgraded yet. Start the app once (it migrates on start), then try again.");
  process.exit(1);
}
const user = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
if (!user) {
  console.error(`No user with email ${email}.`);
  process.exit(1);
}
const token = crypto.randomBytes(32).toString("base64url");
const t = Date.now();
const id = `rst_${crypto.randomBytes(8).toString("hex")}`;
db.transaction(() => {
  db.prepare("UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL").run(t, user.id);
  db.prepare("INSERT INTO password_resets (id, user_id, token_hash, created_by, created_at, expires_at) VALUES (?, ?, ?, NULL, ?, ?)").run(
    id,
    user.id,
    crypto.createHash("sha256").update(token).digest("hex"),
    t,
    t + 24 * 60 * 60 * 1000,
  );
})();
const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
console.log(`Reset link for ${email} (single use, valid 24 hours):\n${base}/reset/${token}`);
