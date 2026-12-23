// Adds the sample member from the prototype: mobile 99999 00001, 7 of 10 instalments paid. Development only.
import { config } from '../src/config.js';
import { addDays, addMonths, today } from '../src/lib/dates.js';
import { db, getMember, memberByMobile } from '../src/lib/db.js';
import { unwrap } from '../src/lib/errors.js';
import { credit } from '../src/lib/scheme.js';

if (config.production) throw new Error('Not in production.');
const mobile = '9999900001';
if (await memberByMobile(mobile)) throw new Error('The sample member is already there.');

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const file = async (kind) => {
  const path = `${kind}/demo-${Date.now()}.png`;
  const { error } = await db.storage.from('documents').upload(path, PIXEL, { contentType: 'image/png' });
  if (error) throw error;
  return unwrap(await db.from('uploads').insert({ owner_mobile: mobile, kind, path, mime: 'image/png' }).select('id').single()).id;
};

const open = addDays(addMonths(today(), -6), -3);
const { id } = unwrap(await db.from('members').insert({
  mobile, name: 'Sample Member', dob: '1990-05-14', addr: '12 Main Road, Ranchi', state: 'Jharkhand', pin: '834001', monthly: 5000,
  id_type: 'Aadhaar (preferred)', id_upload: await file('id'), photo_upload: await file('photo'), tc_version: 'demo',
  status: 'active', ac_no: unwrap(await db.rpc('next_ac_no')), open_date: open,
}).select('id').single());

const member = await getMember(id);
const rows = [];
for (let month = 1; month <= 7; month++) rows.push({ kind: 'inst', month, amount: 5000, date: addDays(addMonths(open, month - 1), 2), rate: 11800 + month * 110 });
rows.push({ kind: 'extra', month: null, amount: 10000, date: addDays(open, 40), rate: 11980 });
unwrap(await db.from('payments').insert(rows.map(({ date, rate, ...p }) => ({
  ...p, member_id: id, method: 'Cash', submitted: date, submitted_at: `${date}T06:00:00Z`, status: 'approved', ...credit(member, p, date, rate),
}))));
console.log('Added the sample member: 99999 00001');
