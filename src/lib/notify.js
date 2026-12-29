// WhatsApp messages sent through Samvaadik. Customers get theirs on their registered mobile;
// every admin message goes to the number set under Rate & UPI in the staff area.
//
// The notify functions never throw: the record is already saved by then, so a WhatsApp problem is
// only logged. Await them before answering the request, because Vercel can pause the function after that.
import { config } from "../config.js";
import { niceDate } from "./dates.js";
import { getSettings } from "./db.js";

const TEMPLATES = {
  joinCustomer:
    process.env.SAMVAADIK_JOIN_CUSTOMER_TEMPLATE ||
    "swarna_sanchay_join_customer",
  joinAdmin:
    process.env.SAMVAADIK_JOIN_ADMIN_TEMPLATE || "swarna_sanchay_join_admin",
  paymentCustomer:
    process.env.SAMVAADIK_PAYMENT_CUSTOMER_TEMPLATE ||
    "swarna_sanchay_payment_customer",
  paymentAdmin:
    process.env.SAMVAADIK_PAYMENT_ADMIN_TEMPLATE ||
    "swarna_sanchay_payment_admin",
};
const LANGUAGE = process.env.SAMVAADIK_JOIN_LANGUAGE || "en_US";

const rupees = (n) =>
  Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const now = () =>
  new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
const paymentFor = (p) =>
  p.kind === "inst" ? `Instalment ${p.month} of 10` : "Extra payment";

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

/** Use this for every message to the admin, so they all follow the number in the staff area. */
async function toAdmin(template, values) {
  try {
    const { admin_mobile: number } = await getSettings();
    if (number) await sendTemplate(number, template, values);
    else
      console.log(
        `${template} not sent: no admin number is set in the staff area.`,
      );
  } catch (e) {
    console.error(`${template} not sent:`, e.message);
  }
}

/** Only customers who left the WhatsApp consent box ticked get messages. */
async function toCustomer({ mobile, consent }, template, values) {
  if (!consent) return;
  try {
    await sendTemplate(mobile, template, values);
  } catch (e) {
    console.error(`${template} not sent:`, e.message);
  }
}

/** A customer submitted the join form. */
export async function notifyJoin({ name, mobile, monthly, consent }) {
  await Promise.all([
    toAdmin(TEMPLATES.joinAdmin, [name, mobile, rupees(monthly), now()]),
    toCustomer({ mobile, consent }, TEMPLATES.joinCustomer, [
      name,
      rupees(monthly),
    ]),
  ]);
}

/** Staff added a member directly: welcome the member, same as the join form (no admin copy). */
export async function notifyMemberAdded({ name, mobile, monthly, consent }) {
  await toCustomer({ mobile, consent }, TEMPLATES.joinCustomer, [
    name,
    rupees(monthly),
  ]);
}

/** A customer submitted a payment that staff must verify. payment is { kind, month, amount, utr }. */
export async function notifyPaymentSubmitted(member, payment) {
  await toAdmin(TEMPLATES.paymentAdmin, [
    member.name,
    member.mobile,
    paymentFor(payment),
    rupees(payment.amount),
    payment.utr,
    now(),
  ]);
}

/** Staff credited a payment. payment is { kind, month, amount, paid_on, grams, rate }. */
export async function notifyPaymentCredited(member, payment) {
  await toCustomer(member, TEMPLATES.paymentCustomer, [
    member.name,
    paymentFor(payment),
    rupees(payment.amount),
    niceDate(payment.paid_on),
    payment.grams.toFixed(3),
    rupees(payment.rate),
  ]);
}
