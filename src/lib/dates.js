// Dates are 'YYYY-MM-DD' strings. "Today" is always the date in India.
const parse = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const format = (d) => d.toISOString().slice(0, 10);

export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(+parse(s)) && format(parse(s)) === s;
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

export const addDays = (s, n) => {
  const d = parse(s);
  d.setUTCDate(d.getUTCDate() + n);
  return format(d);
};

/** Same day n months on; a 31st becomes the last day of a shorter month. */
export const addMonths = (s, n) => {
  const d = parse(s);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return format(d);
};

export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);

export const ageOn = (dob, on = today()) => {
  const age = +on.slice(0, 4) - +dob.slice(0, 4);
  return on.slice(5) < dob.slice(5) ? age - 1 : age;
};

export const niceDate = (s) =>
  parse(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
