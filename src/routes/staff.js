import crypto from "node:crypto";
import { Router } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import {
  checkPassword,
  hashPassword,
  issueToken,
  requireStaff,
} from "../lib/auth.js";
import { ageOn, today } from "../lib/dates.js";
import {
  db,
  fetchAll,
  getMember,
  getSettings,
  memberByMobile,
  paymentsOf,
} from "../lib/db.js";
import { AppError, unwrap } from "../lib/errors.js";
import {
  assertOwnUpload,
  receiveFile,
  saveUpload,
  signedLink,
} from "../lib/files.js";
import { notifyMemberAdded, notifyPaymentCredited } from "../lib/notify.js";
import { credit, passbook } from "../lib/scheme.js";
import * as v from "../lib/validate.js";

export const staff = Router();

const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) =>
    `${ipKeyGenerator(req.ip)}|${String(req.body?.username).toLowerCase().slice(0, 100)}`,
  message: { error: "Too many wrong tries. Please wait 15 minutes." },
});

staff.post("/login", loginLimit, async (req, res) => {
  const { username, password } = v.parse(v.staffLogin, req.body);
  const row = unwrap(
    await db
      .from("staff")
      .select("*")
      .eq("username", username)
      .eq("active", true)
      .maybeSingle(),
  );
  // Check against a dummy when there is no such user, so both cases take the same time.
  const ok = await checkPassword(
    password,
    row?.password_hash || `${"0".repeat(32)}:${"0".repeat(128)}`,
  );
  if (!row || !ok) throw new AppError("Wrong username or password.", 401);
  res.json({ token: issueToken("staff", row.id) });
});

staff.use(requireStaff);

const kyc = (m) => ({
  id: m.id,
  name: m.name,
  acNo: m.ac_no,
  status: m.status,
  openDate: m.open_date,
  monthly: m.monthly,
  mobile: m.mobile,
  dob: m.dob,
  age: ageOn(m.dob),
  phone: m.phone,
  altPhone: m.alt_phone,
  email: m.email,
  pan: m.pan,
  addr: m.addr,
  state: m.state,
  pin: m.pin,
  corrSame: m.corr_same,
  corrAddr: m.corr_addr,
  corrState: m.corr_state,
  corrPin: m.corr_pin,
  nominee: m.nominee,
  guardian: m.guardian,
  idType: m.id_type,
  idOther: m.id_other,
  idUpload: m.id_upload,
  photoUpload: m.photo_upload,
  consent: m.consent,
  created: m.created_at,
  rejectReason: m.reject_reason,
});

const reviewed = (req) => ({
  reviewed_by: req.staff.id,
  reviewed_at: new Date().toISOString(),
});
const byId = (req) => v.parse(v.uuid, req.params.id);
const requireAdmin = (req) => {
  if (req.staff.role !== "admin")
    throw new AppError("Only an admin can do this.", 403);
};
const newPassword = () => crypto.randomBytes(9).toString("base64url");

/** Header of the staff area: who is logged in, the rate, and the counts on the tabs. */
staff.get("/summary", async (req, res) => {
  const count = async (q) => {
    const { count: n, error } = await q;
    if (error) throw new Error(`Database error: ${error.message}`);
    return n;
  };
  const head = { count: "exact", head: true };
  const [s, pendingMembers, pendingPayments, members] = await Promise.all([
    getSettings(),
    count(db.from("members").select("id", head).eq("status", "pending")),
    count(db.from("payments").select("id", head).eq("status", "pending")),
    count(db.from("members").select("id", head)),
  ]);
  res.json({
    staff: { name: req.staff.name, role: req.staff.role },
    settings: {
      rate: s.board_rate,
      rateDate: s.rate_date,
      upi: s.upi_id,
      payee: s.payee,
      adminMobile: s.admin_mobile,
    },
    today: today(),
    approvals: pendingMembers + pendingPayments,
    members,
  });
});

staff.get("/approvals", async (req, res) => {
  const [members, payments, nextAc] = await Promise.all([
    fetchAll(() =>
      db
        .from("members")
        .select("*")
        .eq("status", "pending")
        .order("created_at")
        .order("id"),
    ),
    fetchAll(() =>
      db
        .from("payments")
        .select("*, member:members(name, mobile, ac_no, status)")
        .eq("status", "pending")
        .order("submitted_at")
        .order("id"),
    ),
    db.rpc("next_ac_no").then(unwrap),
  ]);
  // The database blocks a UTR that is in use, so a repeat here was rejected earlier: worth a second look.
  const repeated = new Set();
  const utrs = payments.map((p) => p.utr).filter(Boolean);
  for (let i = 0; i < utrs.length; i += 200) {
    const rows = unwrap(
      await db
        .from("payments")
        .select("utr")
        .eq("status", "rejected")
        .in("utr", utrs.slice(i, i + 200)),
    );
    rows.forEach((r) => repeated.add(r.utr));
  }
  res.json({
    nextAc,
    members: members.map(kyc),
    payments: payments.map((p) => ({
      id: p.id,
      kind: p.kind,
      month: p.month,
      amount: p.amount,
      utr: p.utr,
      utrRepeated: repeated.has(p.utr),
      submitted: p.submitted,
      shot: p.shot_upload,
      member: {
        name: p.member.name,
        mobile: p.member.mobile,
        acNo: p.member.ac_no,
        status: p.member.status,
      },
    })),
  });
});

staff.get("/members", async (req, res) => {
  const rows = await fetchAll(() =>
    db
      .from("member_summary")
      .select("*")
      .order("ac_no", { nullsFirst: false })
      .order("id"),
  );
  res.json(
    rows.map((m) => ({
      id: m.id,
      name: m.name,
      mobile: m.mobile,
      acNo: m.ac_no,
      status: m.status,
      instalments: m.instalments,
      grams: m.grams,
    })),
  );
});

staff.get("/members/:id", async (req, res) => {
  const m = await getMember(byId(req));
  if (!m) throw new AppError("That member was not found.", 404);
  res.json({ member: kyc(m), book: passbook(m, await paymentsOf(m.id)) });
});

/** Next free A/C No., to pre-fill the add-member form. */
staff.get("/next-ac", async (req, res) => {
  res.json({ nextAc: unwrap(await db.rpc("next_ac_no")) });
});

/** Staff upload a member's ID or photo while adding them, tagged to that mobile. */
staff.post("/uploads", receiveFile, async (req, res) => {
  const { mobile } = v.parse(v.staffUpload, req.body);
  const kind = req.body?.kind;
  if (!["id", "photo"].includes(kind))
    throw new AppError("Choose a file to upload.");
  res.status(201).json(await saveUpload(mobile, kind, req.file));
});

/** Staff add a new member directly (no OTP), active straight away. */
staff.post("/members", async (req, res) => {
  const d = v.parse(v.staffEnrolment, req.body);
  if (d.openDate > today())
    throw new AppError("The opening date can’t be in the future.");
  if (await memberByMobile(d.mobile))
    throw new AppError("This mobile number is already a member.", 409);
  await assertOwnUpload(
    d.idUpload,
    d.mobile,
    "id",
    "Upload a copy of the photo ID.",
  );
  await assertOwnUpload(
    d.photoUpload,
    d.mobile,
    "photo",
    "Upload a passport-size photo.",
  );
  const row = unwrap(
    await db
      .from("members")
      .insert({
        mobile: d.mobile,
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
        status: "active",
        ac_no: d.acNo,
        open_date: d.openDate,
        ...reviewed(req),
      })
      .select("id")
      .single(),
  );
  // Welcome the member on WhatsApp, same as the online join. Never throws.
  await notifyMemberAdded({
    name: d.name,
    mobile: d.mobile,
    monthly: d.monthly,
    consent: d.consent,
  });
  res.status(201).json({ id: row.id, acNo: d.acNo });
});

// Files uploaded by members and payments live in this storage bucket.
const BUCKET = "documents";

/** Permanently removes a member with their payments and uploaded files. Admin only. */
staff.delete("/members/:id", async (req, res) => {
  requireAdmin(req);
  const id = byId(req);
  const m = await getMember(id);
  if (!m) throw new AppError("That member was not found.", 404);
  // One database function deletes the payments, the member and the upload rows
  // together, and returns the storage paths so the files can be removed too.
  const rows = unwrap(await db.rpc("delete_member", { p_member_id: id }));
  const paths = (rows || []).map((r) => r.path).filter(Boolean);
  if (paths.length) {
    const { error } = await db.storage.from(BUCKET).remove(paths);
    // The records are already gone; a failed file cleanup shouldn't fail the request.
    if (error)
      console.error("Member delete: storage cleanup failed:", error.message);
  }
  res.json({ ok: true });
});

/** The staff accounts, for an admin to manage. */
staff.get("/staff", async (req, res) => {
  requireAdmin(req);
  const rows = await fetchAll(() =>
    db
      .from("staff")
      .select("id, username, name, role, active, created_at")
      .order("created_at")
      .order("id"),
  );
  res.json(
    rows.map((s) => ({
      id: s.id,
      username: s.username,
      name: s.name,
      role: s.role,
      active: s.active,
      created: s.created_at,
      self: s.id === req.staff.id,
    })),
  );
});

/** Creates a staff account and returns a one-time password to hand over. Admin only. */
staff.post("/staff", async (req, res) => {
  requireAdmin(req);
  const { username, name, role } = v.parse(v.newStaff, req.body);
  const existing = unwrap(
    await db.from("staff").select("id").eq("username", username).maybeSingle(),
  );
  if (existing) throw new AppError("That username is already taken.", 409);
  const password = newPassword();
  unwrap(
    await db.from("staff").insert({
      username,
      name,
      role,
      active: true,
      password_hash: await hashPassword(password),
    }),
  );
  res.status(201).json({ username, password });
});

/** Switches a staff account on or off. Off logs them out at once. Admin only. */
staff.post("/staff/:id/active", async (req, res) => {
  requireAdmin(req);
  const id = byId(req);
  const { active } = v.parse(v.activeFlag, req.body);
  if (id === req.staff.id && !active)
    throw new AppError("You can’t switch off your own account.", 400);
  const row = unwrap(
    await db
      .from("staff")
      .update({ active })
      .eq("id", id)
      .select("id")
      .maybeSingle(),
  );
  if (!row) throw new AppError("That staff member was not found.", 404);
  res.json({ ok: true });
});

/** Sets a new one-time password for a staff account. Admin only. */
staff.post("/staff/:id/password", async (req, res) => {
  requireAdmin(req);
  const id = byId(req);
  const row = unwrap(
    await db.from("staff").select("username").eq("id", id).maybeSingle(),
  );
  if (!row) throw new AppError("That staff member was not found.", 404);
  const password = newPassword();
  unwrap(
    await db
      .from("staff")
      .update({ password_hash: await hashPassword(password) })
      .eq("id", id),
  );
  res.json({ username: row.username, password });
});

/** Changes a record only while it is still pending, so two staff can't both decide it. */
async function decide(table, id, values) {
  const row = unwrap(
    await db
      .from(table)
      .update(values)
      .eq("id", id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle(),
  );
  if (!row)
    throw new AppError(
      "Someone has already dealt with this one. Refresh the page.",
      409,
    );
}

staff.post("/members/:id/approve", async (req, res) => {
  const { acNo, openDate } = v.parse(v.approveMember, req.body);
  if (openDate > today())
    throw new AppError("The opening date can’t be in the future.");
  await decide("members", byId(req), {
    status: "active",
    ac_no: acNo,
    open_date: openDate,
    ...reviewed(req),
  });
  res.json({ ok: true });
});

staff.post("/members/:id/reject", async (req, res) => {
  const { reason } = v.parse(v.rejection, req.body);
  await decide("members", byId(req), {
    status: "rejected",
    reject_reason: reason,
    ...reviewed(req),
  });
  res.json({ ok: true });
});

staff.post("/members/:id/payments", async (req, res) => {
  const d = v.parse(v.counterPayment, req.body);
  const m = await getMember(byId(req));
  const entry = credit(m, d, d.date, d.rate);
  unwrap(
    await db.from("payments").insert({
      member_id: m.id,
      kind: d.kind,
      month: d.kind === "inst" ? d.month : null,
      amount: d.amount,
      method: d.method,
      ref: d.ref,
      submitted: d.date,
      status: "approved",
      ...entry,
      ...reviewed(req),
    }),
  );
  await notifyPaymentCredited(m, { ...d, ...entry });
  res.status(201).json({ grams: entry.grams });
});

staff.post("/payments/:id/approve", async (req, res) => {
  const { date, rate } = v.parse(v.creditInput, req.body);
  const p = unwrap(
    await db.from("payments").select("*").eq("id", byId(req)).maybeSingle(),
  );
  if (!p) throw new AppError("That payment was not found.", 404);
  const m = await getMember(p.member_id);
  const entry = credit(m, p, date, rate);
  await decide("payments", p.id, {
    status: "approved",
    ...entry,
    ...reviewed(req),
  });
  await notifyPaymentCredited(m, { ...p, ...entry });
  res.json({ grams: entry.grams });
});

staff.post("/payments/:id/reject", async (req, res) => {
  const { reason } = v.parse(v.rejection, req.body);
  await decide("payments", byId(req), {
    status: "rejected",
    reason: reason || "Payment not found in bank statement",
    ...reviewed(req),
  });
  res.json({ ok: true });
});

staff.put("/settings", async (req, res) => {
  const d = v.parse(v.settingsInput, req.body);
  const now = await getSettings();
  // Whoever controls the UPI ID controls where customers' money goes.
  if (
    req.staff.role !== "admin" &&
    (d.upi !== now.upi_id || d.payee !== now.payee)
  ) {
    throw new AppError(
      "Only an admin can change the UPI ID or payee name.",
      403,
    );
  }
  unwrap(
    await db
      .from("settings")
      .update({
        board_rate: d.rate,
        rate_date: today(),
        upi_id: d.upi,
        payee: d.payee,
        updated_by: req.staff.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", true),
  );
  res.json({ ok: true });
});

// Separate from PUT /settings, which also marks the board rate as set today.
staff.put("/settings/admin-mobile", async (req, res) => {
  const { adminMobile } = v.parse(v.adminMobileInput, req.body);
  // Every admin message goes to this number, with customers' names, mobiles and payments.
  if (req.staff.role !== "admin")
    throw new AppError(
      "Only an admin can change the WhatsApp alert number.",
      403,
    );
  unwrap(
    await db
      .from("settings")
      .update({
        admin_mobile: adminMobile,
        updated_by: req.staff.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", true),
  );
  res.json({ ok: true });
});

staff.get("/uploads/:id", async (req, res) => {
  const row = unwrap(
    await db.from("uploads").select("*").eq("id", byId(req)).maybeSingle(),
  );
  if (!row) throw new AppError("That file was not found.", 404);
  res.json(await signedLink(row));
});
