import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { config } from "../config.js";
import {
  hashOtp,
  issueToken,
  newOtp,
  requireCustomer,
  requireJoin,
  requireJoinOrCustomer,
} from "../lib/auth.js";
import { today } from "../lib/dates.js";
import { db, getSettings, memberByMobile, paymentsOf } from "../lib/db.js";
import { AppError, unwrap } from "../lib/errors.js";
import { assertOwnUpload, receiveFile, saveUpload } from "../lib/files.js";
import { sendOtp } from "../lib/samvaadik.js";
import { notifyJoin, notifyPaymentSubmitted } from "../lib/notify.js";
import { passbook } from "../lib/scheme.js";
import * as v from "../lib/validate.js";

export const customer = Router();

const otpLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many tries. Please wait a few minutes." },
});

customer.get("/config", async (req, res) => {
  const s = await getSettings();
  res.json({ upiId: s.upi_id, payee: s.payee, otpLength: config.otpLength });
});

async function checkMobile(mobile, purpose) {
  const member = await memberByMobile(mobile);
  if (purpose === "login" && !member)
    throw new AppError(
      "No Swarna Sanchay membership is registered to this number.",
      404,
    );
  if (purpose === "join" && member)
    throw new AppError(
      "This number is already a member. Open your passbook instead.",
      409,
    );
  return member;
}

customer.post("/auth/otp", otpLimit, async (req, res) => {
  const { mobile, purpose } = v.parse(v.otpRequest, req.body);
  await checkMobile(mobile, purpose);
  const code = newOtp();
  const id = unwrap(
    await db.rpc("otp_issue", {
      p_mobile: mobile,
      p_purpose: purpose,
      p_hash: hashOtp(mobile, purpose, code),
      p_ttl_seconds: config.otpTtlSeconds,
    }),
  );
  try {
    await sendOtp(mobile, code);
  } catch (e) {
    console.error("OTP not sent:", e.message);
    await db.from("otp_requests").delete().eq("id", id); // so they can try again straight away
    throw new AppError(
      "We couldn’t send the OTP on WhatsApp. Please try again.",
      502,
    );
  }
  res.json({ sent: true });
});

customer.post("/auth/verify", otpLimit, async (req, res) => {
  const { mobile, purpose, code } = v.parse(v.otpCheck, req.body);
  const result = unwrap(
    await db.rpc("otp_verify", {
      p_mobile: mobile,
      p_purpose: purpose,
      p_hash: hashOtp(mobile, purpose, code),
    }),
  );
  if (result === "wrong") throw new AppError("That OTP doesn’t match.");
  if (result === "locked")
    throw new AppError("Too many wrong tries. Ask for a new OTP.");
  if (result !== "ok")
    throw new AppError("That OTP has expired. Ask for a new one.");
  const member = await checkMobile(mobile, purpose);
  res.json({
    token:
      purpose === "login"
        ? issueToken("customer", member.id)
        : issueToken("join", mobile),
  });
});

customer.post(
  "/uploads",
  requireJoinOrCustomer,
  receiveFile,
  async (req, res) => {
    const kind = req.body?.kind;
    if (!["id", "photo", "shot"].includes(kind))
      throw new AppError("Choose a file to upload.");
    res.status(201).json(await saveUpload(req.mobile, kind, req.file));
  },
);

customer.post("/enrol", requireJoin, async (req, res) => {
  const d = v.parse(v.enrolment, req.body);
  await assertOwnUpload(
    d.idUpload,
    req.mobile,
    "id",
    "Upload a copy of the photo ID.",
  );
  await assertOwnUpload(
    d.photoUpload,
    req.mobile,
    "photo",
    "Upload a passport-size photo.",
  );
  const row = unwrap(
    await db
      .from("members")
      .insert({
        mobile: req.mobile,
        name: d.name,
        dob: d.dob,
        phone: d.phone,
        alt_phone: d.altPhone,
        email: d.email,
        pan: d.pan,
        addr: d.addr,
        state: d.state,
        pin: d.pin,
        corr_same: d.corrSame,
        corr_addr: d.corrSame ? "" : d.corrAddr,
        corr_state: d.corrSame ? "" : d.corrState,
        corr_pin: d.corrSame ? "" : d.corrPin,
        nominee: d.nominee,
        guardian: d.guardian,
        monthly: d.monthly,
        id_type: d.idType,
        id_other: d.idType === "Other" ? d.idOther : "",
        id_upload: d.idUpload,
        photo_upload: d.photoUpload,
        consent: d.consent,
        tc_version: d.tcVersion,
      })
      .select("id")
      .single(),
  );
  await notifyJoin({
    name: d.name,
    mobile: req.mobile,
    monthly: d.monthly,
    consent: d.consent,
  });
  res.status(201).json({ token: issueToken("customer", row.id) });
});

customer.get("/me", requireCustomer, async (req, res) => {
  const m = req.member;
  res.json({
    member: {
      name: m.name,
      acNo: m.ac_no,
      status: m.status,
      openDate: m.open_date,
      monthly: m.monthly,
    },
    book: passbook(m, await paymentsOf(m.id)),
  });
});

customer.post("/payments", requireCustomer, async (req, res) => {
  const d = v.parse(v.customerPayment, req.body);
  const m = req.member;
  const { canPay } = passbook(m, await paymentsOf(m.id));
  if (d.kind === "inst" && canPay.inst?.month !== d.month)
    throw new AppError("This instalment can’t be paid now.");
  if (d.kind === "extra" && !canPay.extra)
    throw new AppError("Extra payments are closed.");
  if (d.kind === "extra" && !d.amount)
    throw new AppError("Enter an amount of at least ₹100.");
  if (d.shot)
    await assertOwnUpload(
      d.shot,
      m.mobile,
      "shot",
      "Upload the screenshot again.",
    );
  const payment = {
    kind: d.kind,
    month: d.kind === "inst" ? d.month : null,
    amount: d.kind === "inst" ? m.monthly : d.amount, // the instalment amount is never taken from the browser
    utr: d.utr,
  };
  unwrap(
    await db
      .from("payments")
      .insert({
        member_id: m.id,
        ...payment,
        shot_upload: d.shot,
        submitted: today(),
      }),
  );
  await notifyPaymentSubmitted(m, payment);
  res.status(201).json({ submitted: true });
});
