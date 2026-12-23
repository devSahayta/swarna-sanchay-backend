export class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const UNIQUE = {
  members_mobile_live_key: 'This number is already a member. Open your passbook instead.',
  members_ac_no_key: 'That A/C No. is already used.',
  payments_inst_approved_key: 'That instalment is already credited.',
  payments_inst_pending_key: 'This instalment is already waiting for verification.',
  payments_utr_live_key: 'This UTR has already been submitted.',
};

/** Unwraps a supabase-js result, turning known database errors into messages for the user. */
export function unwrap({ data, error }) {
  if (!error) return data;
  if (error.code === 'P0001') throw new AppError(error.message, 429); // raised by otp_issue
  if (error.code === '23505') {
    const key = Object.keys(UNIQUE).find((k) => error.message.includes(k));
    if (key) throw new AppError(UNIQUE[key], 409);
  }
  throw new Error(`Database error ${error.code || ''}: ${error.message}`);
}
