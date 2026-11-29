// Usage: npm run make-admin -- you@example.com
import Database from "better-sqlite3";
const email = process.argv[2];
if (!email) {
  console.error("Usage: npm run make-admin -- <email>");
  process.exit(1);
}
const db = new Database(process.env.DATABASE_PATH || "./data/filewell.db");
const r = db.prepare("UPDATE users SET role = 'admin' WHERE email = ?").run(email.toLowerCase());
console.log(r.changes ? `${email} is now an admin.` : `No user with email ${email}. Sign up first.`);
