// Usage: npm run set-plan -- you@example.com agency
// Sets a user's plan directly (free | growth | agency), e.g. for testing without Razorpay.
// It does not create a subscription: a Razorpay webhook for that user can change it again.
import Database from "better-sqlite3";
const [email, plan] = process.argv.slice(2);
const PLANS = ["free", "growth", "agency"];
if (!email || !PLANS.includes(plan)) {
  console.error(`Usage: npm run set-plan -- <email> <${PLANS.join(" | ")}>`);
  process.exit(1);
}
const db = new Database(process.env.DATABASE_PATH || "./data/filewell.db");
const r = db.prepare("UPDATE users SET plan = ? WHERE email = ?").run(plan, email.toLowerCase());
console.log(r.changes ? `${email} is now on the ${plan} plan.` : `No user with email ${email}. Sign up first.`);
