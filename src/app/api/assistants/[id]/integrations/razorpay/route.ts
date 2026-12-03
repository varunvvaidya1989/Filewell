import { route, json, authed } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { connectRazorpay, integrationsSetup, PRESETS_IDS, razorpayInput, razorpaySettingsInput, recheckRazorpay, requireIntegrationsPlan, setIntegrationEnabled, updateRazorpaySettings } from "@/lib/integrations-admin";

export const runtime = "nodejs";

/** Connects a Razorpay account with an API key (checked against Razorpay first; stored encrypted). */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  requireIntegrationsPlan(assistant);
  return json(await connectRazorpay(id, user.id, razorpayInput.parse(await req.json())), 201);
});

/** "Check again" with the stored key. */
export const PUT = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  requireIntegrationsPlan(assistant);
  return json(await recheckRazorpay(id));
});

/** Turn on or off, and limits: the largest amount the assistant may ask for, how long links stay valid. */
export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  const body = razorpaySettingsInput.parse(await req.json());
  if (body.enabled === true) requireIntegrationsPlan(assistant);
  if (body.max_amount !== undefined || body.expiry_days !== undefined) updateRazorpaySettings(id, body);
  return json(body.enabled === undefined ? integrationsSetup(id) : await setIntegrationEnabled(id, PRESETS_IDS.razorpay, body.enabled));
});
