// Creates the four Filewell subscription plans in your Razorpay account and prints
// the env lines to paste into .env. Run once per Razorpay mode (test, then live):
//   RAZORPAY_KEY_ID=rzp_test_... RAZORPAY_KEY_SECRET=... npm run razorpay:plans
//
// Amounts include 18% GST because Razorpay charges the plan amount as-is.
// Keep these in sync with src/lib/plans.ts.
const PLANS = [
  { env: "RAZORPAY_PLAN_GROWTH_MONTHLY", name: "Filewell Growth (monthly)", period: "monthly", rupees: 1499 },
  { env: "RAZORPAY_PLAN_GROWTH_YEARLY", name: "Filewell Growth (yearly)", period: "yearly", rupees: 14990 },
  { env: "RAZORPAY_PLAN_AGENCY_MONTHLY", name: "Filewell Agency (monthly)", period: "monthly", rupees: 3999 },
  { env: "RAZORPAY_PLAN_AGENCY_YEARLY", name: "Filewell Agency (yearly)", period: "yearly", rupees: 39990 },
];
const GST = 0.18;

const { RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: secret } = process.env;
if (!id || !secret) {
  console.error("Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET first.");
  process.exit(1);
}
const base = (process.env.RAZORPAY_API_BASE || "https://api.razorpay.com/v1").replace(/\/$/, "");
const auth = "Basic " + Buffer.from(`${id}:${secret}`).toString("base64");

const lines = [];
for (const p of PLANS) {
  const amount = Math.round(p.rupees * (1 + GST) * 100); // paise, GST-inclusive
  const res = await fetch(`${base}/plans`, {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({
      period: p.period,
      interval: 1,
      item: { name: p.name, amount, currency: "INR", description: `₹${p.rupees} + 18% GST` },
      notes: { app: "filewell" },
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    console.error(`Failed to create ${p.name}:`, data.error?.description || res.status);
    process.exit(1);
  }
  console.error(`Created ${p.name}: ₹${(amount / 100).toFixed(2)} incl. GST → ${data.id}`);
  lines.push(`${p.env}=${data.id}`);
}
console.log("\n# Paste into .env\n" + lines.join("\n"));
