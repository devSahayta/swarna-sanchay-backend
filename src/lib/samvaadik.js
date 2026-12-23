import { config } from '../config.js';

/** Sends the OTP template through Samvaadik's public API (POST /v1/messages/template). */
export async function sendOtp(mobile, code) {
  if (config.otpDelivery === 'console') {
    console.log(`[otp] ${mobile}: ${code}`);
    return;
  }
  const { baseUrl, apiKey, template, language } = config.samvaadik;
  const res = await fetch(`${baseUrl}/v1/messages/template`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify({
      phone: `91${mobile}`,
      template_name: template,
      language,
      parameters: [code],
      // WhatsApp's "copy code" button needs the code a second time.
      // Samvaadik ignores this when the template has no such button.
      button_parameters: [code],
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Samvaadik answered ${res.status}: ${(await res.text()).slice(0, 500)}`);
}
