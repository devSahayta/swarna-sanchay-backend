// WhatsApp messages sent through Samvaadik when someone submits the join form:
// one to the customer and one to each admin number in ADMIN_MOBILE.
import { config } from "../config.js";

const CUSTOMER_TEMPLATE =
  process.env.SAMVAADIK_JOIN_CUSTOMER_TEMPLATE ||
  "swarna_sanchay_join_customer";
const ADMIN_TEMPLATE =
  process.env.SAMVAADIK_JOIN_ADMIN_TEMPLATE || "swarna_sanchay_join_admin";
const LANGUAGE = process.env.SAMVAADIK_JOIN_LANGUAGE || "en_US";

// 10-digit mobiles, comma separated
const admins = (process.env.ADMIN_MOBILE || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

// WhatsApp rejects values with line breaks, tabs or long runs of spaces
const clean = (value) => String(value).replace(/\s+/g, " ").trim();

async function sendTemplate(mobile, template, values) {
  const parameters = values.map(clean);
  if (!config.samvaadik) {
    console.log(`[whatsapp] ${mobile} ${template}: ${parameters.join(" | ")}`);
    return;
  }
  const res = await fetch(`${config.samvaadik.baseUrl}/v1/messages/template`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": config.samvaadik.apiKey,
    },
    body: JSON.stringify({
      phone: `91${mobile}`,
      template_name: template,
      language: LANGUAGE,
      parameters,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok)
    throw new Error(
      `Samvaadik answered ${res.status}: ${(await res.text()).slice(0, 500)}`,
    );
}

/**
 * Tells the customer and the admins that a join form was submitted.
 * Never throws: the form is already saved, so a WhatsApp problem is only logged.
 * Await it before answering the request, because Vercel can pause the function after that.
 */
export async function notifyJoin({ name, mobile, monthly, consent }) {
  const amount = Number(monthly).toLocaleString("en-IN");
  const time = new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });

  const messages = admins.map((admin) => [
    "admin",
    admin,
    ADMIN_TEMPLATE,
    [name, mobile, amount, time],
  ]);
  if (!admins.length)
    console.error("Join message to admin not sent: ADMIN_MOBILE is not set.");
  // Only customers who left the WhatsApp consent box ticked
  if (consent)
    messages.push(["customer", mobile, CUSTOMER_TEMPLATE, [name, amount]]);

  await Promise.all(
    messages.map(([who, ...message]) =>
      sendTemplate(...message).catch((e) =>
        console.error(`Join message to ${who} not sent:`, e.message),
      ),
    ),
  );
}
