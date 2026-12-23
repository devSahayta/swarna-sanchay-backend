import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';
import { unwrap } from './errors.js';

export const db = createClient(config.supabaseUrl, config.supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** Supabase returns at most 1000 rows a call, so read big lists page by page. */
export async function fetchAll(makeQuery) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const page = unwrap(await makeQuery().range(from, from + 999));
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

export const getMember = async (id) => unwrap(await db.from('members').select('*').eq('id', id).maybeSingle());
export const memberByMobile = async (mobile) =>
  unwrap(await db.from('members').select('*').eq('mobile', mobile).neq('status', 'rejected').maybeSingle());
export const paymentsOf = async (memberId) => unwrap(await db.from('payments').select('*').eq('member_id', memberId));
export const getSettings = async () => unwrap(await db.from('settings').select('*').single());
