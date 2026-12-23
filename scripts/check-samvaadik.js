// Lists the approved templates on the Samvaadik account and checks the one set for OTPs.
// Add a mobile to send a real test code: npm run samvaadik:check -- 9876543210
import { config } from '../src/config.js';
import { sendOtp } from '../src/lib/samvaadik.js';

if (!config.samvaadik) throw new Error('Set OTP_DELIVERY=whatsapp and the SAMVAADIK_ values in .env first.');
const { baseUrl, apiKey, template, language } = config.samvaadik;
const res = await fetch(`${baseUrl}/v1/templates`, { headers: { 'X-API-Key': apiKey } });
const body = await res.json();
if (!res.ok) throw new Error(`Samvaadik answered ${res.status}: ${JSON.stringify(body)}`);
for (const t of body.data) console.log(`${t.name}  ${t.language}  ${t.category}`);
const found = body.data.some((t) => t.name === template && t.language === language);
console.log(found ? `\nOK: ${template} (${language}) is approved.` : `\nPROBLEM: no approved template ${template} (${language}).`);

const mobile = process.argv[2];
if (mobile && found) {
  await sendOtp(mobile, '123456');
  console.log(`Test code 123456 sent to ${mobile}.`);
}
