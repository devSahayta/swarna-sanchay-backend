import { z } from "zod";
import { ageOn, isDate } from "./dates.js";
import { AppError } from "./errors.js";

/** Parses a request body, answering with the first problem in plain words. */
export function parse(schema, body) {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new AppError(r.error.issues[0].message);
  return r.data;
}

const text = (max = 100) =>
  z
    .string("Check the form and try again.")
    .trim()
    .max(max, "One of the answers is too long.")
    .default("");
const required = (message, max = 100) =>
  z
    .string(message)
    .trim()
    .min(1, message)
    .max(max, "One of the answers is too long.");
const flag = z.boolean("Check the form and try again.").default(false);

export const mobile = z
  .string("Enter a valid 10-digit mobile number.")
  .trim()
  .regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number.");
export const otpRequest = z.object({
  mobile,
  purpose: z.enum(["login", "join"]),
});
export const otpCheck = otpRequest.extend({
  code: z
    .string("Enter the OTP.")
    .trim()
    .regex(/^\d{4,8}$/, "That OTP doesn’t match."),
});
export const uuid = z.uuid("That record was not found.");

const optionalEmail = text().refine(
  (v) => !v || /^\S+@\S+\.\S+$/.test(v),
  "That email doesn’t look right.",
);
const optionalPan = text(10)
  .transform((v) => v.toUpperCase())
  .refine(
    (v) => !v || /^[A-Z]{5}\d{4}[A-Z]$/.test(v),
    "PAN should look like ABCDE1234F.",
  );

const nominee = z.object({
  name: required(
    "Enter the nominee’s name and relation, or untick “Add a nominee”.",
  ),
  rel: required(
    "Enter the nominee’s name and relation, or untick “Add a nominee”.",
  ),
  dob: text(10),
  mobile: text(10),
  phone: text(20),
  email: optionalEmail,
  addr: text(500),
  state: text(),
  pin: text(6),
  pan: optionalPan,
  idType: text(),
});
const G =
  "A minor needs a parent/guardian with name, relation and 10-digit mobile.";
const guardian = nominee.extend({
  name: required(G),
  rel: required(G),
  mobile: z
    .string(G)
    .trim()
    .regex(/^[6-9]\d{9}$/, G),
});

const enrolmentShape = {
    name: required("Enter the subscriber’s full name."),
    dob: z
      .string("Enter a valid date of birth.")
      .refine(
        (v) => isDate(v) && ageOn(v) >= 0 && ageOn(v) < 120,
        "Enter a valid date of birth.",
      ),
    phone: text(20),
    altPhone: text(20),
    email: optionalEmail,
    pan: optionalPan,
    addr: required("Enter the permanent address.", 500),
    state: required("Pick the state."),
    pin: z
      .string("Pincode must be 6 digits.")
      .trim()
      .regex(/^\d{6}$/, "Pincode must be 6 digits."),
    corrSame: z.boolean().default(true),
    corrAddr: text(500),
    corrState: text(),
    corrPin: text(6),
    nominee: nominee.nullable().default(null),
    guardian: guardian.nullable().default(null),
    monthly: z
      .number("Enter the monthly amount.")
      .int()
      .min(3000, "Monthly amount must be at least ₹3,000, in steps of ₹1,000.")
      .max(
        1000000,
        "For a monthly amount this large, please visit the showroom.",
      )
      .multipleOf(
        1000,
        "Monthly amount must be at least ₹3,000, in steps of ₹1,000.",
      ),
    idType: required("Pick a photo ID."),
    idOther: text(),
    idUpload: z.uuid("Upload a copy of the photo ID."),
    photoUpload: z.uuid("Upload a passport-size photo."),
    tc: z.literal(true, "Please accept the terms and conditions to continue."),
    tcVersion: required(
      "Please accept the terms and conditions to continue.",
      40,
    ),
    consent: flag,
};
const enrolmentChecks = (d, ctx) => {
    const fail = (message) => ctx.addIssue({ code: "custom", message });
    if (!d.corrSame && (!d.corrAddr || !/^\d{6}$/.test(d.corrPin)))
      fail("Enter the correspondence address and its 6-digit pincode.");
    if (ageOn(d.dob) < 18 && !d.guardian) fail(G);
    if (d.idType === "Other" && !d.idOther)
      fail("Say which photo ID you are using.");
    // Over ₹2 lakh over the 10-month tenure: PAN and Aadhaar are both mandatory.
    if (d.monthly * 10 > 200000 && (!d.pan || !d.idType.startsWith("Aadhaar")))
      fail("Over ₹2 lakh in 10 months: PAN and Aadhaar are both mandatory.");
};
export const enrolment = z.object(enrolmentShape).superRefine(enrolmentChecks);
// Staff add a member directly: no OTP, with the mobile, A/C No. and opening date.
export const staffEnrolment = z
  .object({
    ...enrolmentShape,
    mobile,
    acNo: required("Give the member an A/C No.", 20).transform((v) =>
      v.toUpperCase(),
    ),
    openDate: z
      .string("Pick the opening date.")
      .refine(isDate, "Pick the opening date."),
  })
  .superRefine(enrolmentChecks);
export const staffUpload = z.object({ mobile });

const money = (message) =>
  z
    .number(message)
    .positive(message)
    .max(10000000, "That amount is too large.")
    .multipleOf(0.01, "Use at most two decimal places.");

export const customerPayment = z.object({
  kind: z.enum(["inst", "extra"]),
  month: z.number().int().min(1).max(10).nullable().default(null),
  amount: money("Enter an amount of at least ₹100.")
    .min(100, "Enter an amount of at least ₹100.")
    .nullable()
    .default(null),
  utr: z
    .string("The UTR / UPI reference number has 12 digits.")
    .trim()
    .regex(/^\d{12}$/, "The UTR / UPI reference number has 12 digits."),
  shot: z.uuid("Upload the screenshot again.").nullable().default(null),
});

const rate = money("Enter the board rate for that date.");
export const creditInput = z.object({
  date: z.string("Pick the date the money was realised."),
  rate,
});
export const counterPayment = z
  .object({
    kind: z.enum(["inst", "extra"]),
    month: z.number().int().min(1).max(10).nullable().default(null),
    amount: money("Enter the amount."),
    method: z.enum([
      "Cash",
      "UPI at counter",
      "Local cheque",
      "DD",
      "Electronic transfer",
    ]),
    ref: text(),
    date: z.string("Pick the date the money was realised."),
    rate,
  })
  .refine(
    (d) => d.kind === "extra" || d.month,
    "Pick an instalment from 1 to 10.",
  );

export const approveMember = z.object({
  acNo: required("Give the member an A/C No.", 20).transform((v) =>
    v.toUpperCase(),
  ),
  openDate: z
    .string("Pick the opening date.")
    .refine(isDate, "Pick the opening date."),
});
export const rejection = z.object({ reason: text(300) });
export const staffLogin = z.object({
  username: required("Enter your username.").transform((v) => v.toLowerCase()),
  password: z
    .string("Enter your password.")
    .min(1, "Enter your password.")
    .max(200, "Wrong username or password."),
});
export const newStaff = z.object({
  username: required("Enter a username.", 50)
    .transform((v) => v.toLowerCase())
    .refine(
      (v) => /^[a-z0-9._-]{3,50}$/.test(v),
      "Username must be 3–50 characters: lowercase letters, numbers, dot, dash or underscore.",
    ),
  name: required("Enter the staff member’s name."),
  role: z.enum(["staff", "admin"]).default("staff"),
});
export const activeFlag = z.object({
  active: z.boolean("Choose whether the account is on or off."),
});

export const settingsInput = z.object({
  rate: money("Enter today’s board rate."),
  upi: text().refine(
    (v) => !v || /^[\w.-]{2,}@[A-Za-z]{2,}$/.test(v),
    "That UPI ID doesn’t look right (name@bank).",
  ),
  payee: text().transform((v) => v || "Navratna Jewellers"),
});
// Blank turns the admin alerts off.
export const adminMobileInput = z.object({
  adminMobile: z.union(
    [z.literal(""), mobile],
    "Enter a valid 10-digit mobile number.",
  ),
});
