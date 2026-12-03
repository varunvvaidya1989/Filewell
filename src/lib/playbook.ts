/**
 * The playbook: plain-text business rules for an agentic assistant. Templates are only pre-filled text
 * for common kinds of business; there is no code per business. Pure, used on server and client.
 */

export const PLAYBOOK_MAX = 8000;
export const CONSENT_MAX = 1000;

export const PLAYBOOK_TEMPLATES = {
  clinic: {
    label: "Clinic",
    text: `About appointments
- Patients can ask about our doctors, timings, fees and services.
- Don't ask for symptoms or medical history in chat. Ask only for the patient's name, phone number and preferred day and time.
- Never give a diagnosis or suggest medicines. For anything urgent, ask them to call us or go to the nearest emergency department.

Leads and callbacks
- If someone wants a consultation or a price we haven't listed, take their name and phone number for a callback.
- If a patient asks for the doctor or the front desk, hand the chat to the team.`,
  },
  salon: {
    label: "Salon",
    text: `Services
- Customers can ask about services, prices, stylists and timings.
- If they want a service that isn't on our list, take their details and say the team will get back to them.

Bookings
- Ask for their name, phone number, the service, and a preferred day and time.
- Bridal and group bookings always need a call from the team: take details and request a callback.

Tone
- Friendly and quick. Suggest a popular add-on only once, and only when it fits what they asked.`,
  },
  restaurant: {
    label: "Restaurant",
    text: `Menu and orders
- Answer questions about the menu, prices, veg/non-veg/Jain options and timings from our information.
- For allergies, say ingredients can vary and suggest calling us to confirm.

Tables and events
- For table bookings or parties, take the name, phone number, date, time and number of guests, and request a callback from the team.
- For large orders or catering, take details as a lead.`,
  },
  shop: {
    label: "Shop",
    text: `Products
- Answer questions about products, prices, stock and delivery from our information. If you don't know whether something is in stock, say so and offer a callback.

Orders and returns
- For order status, returns or complaints, take the customer's name, phone number and order number, and hand the chat to the team.
- For bulk orders or special requests, take their details as a lead.`,
  },
} as const;

export type PlaybookTemplate = keyof typeof PLAYBOOK_TEMPLATES;
export const PLAYBOOK_TEMPLATE_IDS = Object.keys(PLAYBOOK_TEMPLATES) as PlaybookTemplate[];

export const DEFAULT_CONSENT =
  "We use the details you share here (like your name and phone number) only to reply to you and help with your request.";

/** The playbook as a prompt block; empty string when there is none. */
export function playbookPrompt(playbook: string, brand: string): string {
  const text = playbook.trim().slice(0, PLAYBOOK_MAX);
  if (!text) return "";
  return `<playbook>\n${brand}'s rules for how you help customers and when to use tools:\n${text}\n</playbook>`;
}
