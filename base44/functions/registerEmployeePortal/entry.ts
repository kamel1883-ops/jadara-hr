import { createClientFromRequest } from "npm:@base44/sdk@0.8.40";
import { verifyTurnstile, createRateLimiter } from "../../shared/turnstile.ts";
import { hashPassword, generateResetCode, RESET_CODE_TTL_MS } from "../../shared/ownerAuth.ts";
import { wrapEmailContent } from "../../shared/emailFooter.ts";
import { resolvePortalEmployee, birthDateCheck } from "../../shared/portalIdentity.ts";
import { findEmployeesByNationalId } from "../../shared/vaultIdentity.ts";

// التسجيل الأول (مرة واحدة) لبوابة الموظف الذاتية في خطوتين:
// 1) التحقق برقم الإقامة + تاريخ الميلاد من سجل الموارد البشرية، ثم إرسال رمز تحقق
//    (6 أرقام، صالح 10 دقائق) إلى بريد الموظف المسجّل في النظام — عامل خارج القناة
//    لا يعرفه إلا الموظف، فلا يكفي رقم الهوية وتاريخ الميلاد لانتحال حسابه.
// 2) إدخال الرمز مع كلمة المرور الجديدة، ثم يخزّن تجزئة كلمة المرور ويفعّل الحساب.
// إن كان الموظف قد أنشأ كلمة مرور مسبقاً يُرفض (already_registered).
const rl = createRateLimiter(10 * 60 * 1000, 60);
const rlNid = createRateLimiter(10 * 60 * 1000, 6);
const MAX_ATTEMPTS = 5;

export default async function (req) {
  try {
    const ip = rl.clientIp(req);
    if (rl.rateLimited(ip))
      return Response.json({ ok: false, error: "rate_limited", retry: true }, { status: 429 });

    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const nid = String(body.national_id || "").trim();
    const birthDate = String(body.birth_date || "").trim();
    const newPass = String(body.new_password || "");
    const otpCode = String(body.otp_code || "").trim();
    if (!nid || !birthDate || !newPass)
      return Response.json({ ok: false, error: "missing" }, { status: 400 });
    if (newPass.length < 6)
      return Response.json({ ok: false, error: "weak_password" }, { status: 400 });
    if (rlNid.rateLimited(nid))
      return Response.json({ ok: false, error: "rate_limited", retry: true }, { status: 429 });

    // التحقق البشري اختياري (لا يمنع التسجيل عند تعذّر تحميل ودجة Cloudflare).
    // الحماية الفعلية: رمز التحقق على البريد المسجّل + حدّ المحاولات لكل هوية.
    const captchaToken = String(body.captcha_token || "");
    if (captchaToken && !(await verifyTurnstile(captchaToken)))
      return Response.json({ ok: false, error: "captcha_failed" }, { status: 403 });

    const emp = await resolvePortalEmployee(base44, nid);
    if (!emp) return Response.json({ ok: false, error: "not_matched" });
    // تاريخ الميلاد يُطابق من الخزنة لسجل الموظف نفسه — لا يُقبل رقم الهوية وحده
    let birth = await birthDateCheck(base44, emp, birthDate);
    if (!birth.ok) {
      // المطابقة الموثوقة: بحث الخزنة برقم الهوية وتاريخ الميلاد معاً — نفس مصدر
      // التاريخ الذي تعرضه شاشة الموظف، فلا يُرفض تاريخ موجود في النظام.
      const matched = await Promise.race([
        findEmployeesByNationalId(base44, nid, birthDate).catch(() => [] as any[]),
        new Promise<any[]>((resolve) => setTimeout(() => resolve([]), 7000)),
      ]);
      if ((matched || []).length) birth = { ok: true, reason: "ok" };
    }
    if (!birth.ok) return Response.json({ ok: false, error: "not_matched" });
    if (emp.status && emp.status !== "active" && emp.status !== "on_leave")
      return Response.json({ ok: false, error: "inactive" });
    if ((emp.role_level || "") === "owner")
      return Response.json({ ok: false, error: "owner_use_owner_portal" }, { status: 403 });

    if (emp.portal_password_enabled && emp.portal_password_hash)
      return Response.json({ ok: false, error: "already_registered" });

    // الخطوة الأولى: إرسال رمز التفعيل إلى البريد المسجّل للموظف
    if (!otpCode) {
      const email = String(emp.email || "").trim();
      if (!email) return Response.json({ ok: false, error: "no_email" });
      const code = generateResetCode();
      await base44.asServiceRole.entities.Employee.update(emp.id, {
        login_otp: code,
        login_otp_expires_at: Date.now() + RESET_CODE_TTL_MS,
        login_otp_attempts: 0,
      });
      let sent = false;
      try {
        await base44.asServiceRole.integrations.Core.SendEmail({
          to: email,
          subject: "رمز تفعيل بوابة الموظف — جداره",
          ...wrapEmailContent(`رمز التحقق الخاص بك هو: ${code}\nالرمز صالح لمدة 10 دقائق.\nإن لم تطلب إنشاء حساب بوابة الموظف فتجاهل هذه الرسالة.`),
        });
        sent = true;
      } catch {}
      if (!sent) return Response.json({ ok: false, error: "email_failed" }, { status: 502 });
      const [u, d] = email.split("@");
      const masked = (u ? u[0] : "*") + "***@" + (d || "");
      return Response.json({ ok: true, otp_sent: true, email_hint: masked });
    }

    // الخطوة الثانية: التحقق من الرمز ثم إنشاء كلمة المرور
    const attempts = Number(emp.login_otp_attempts) || 0;
    if (attempts >= MAX_ATTEMPTS) {
      if (emp.login_otp)
        await base44.asServiceRole.entities.Employee.update(emp.id, { login_otp: "", login_otp_expires_at: 0 });
      return Response.json({ ok: false, error: "locked" }, { status: 429 });
    }
    if (!emp.login_otp || emp.login_otp !== otpCode) {
      await base44.asServiceRole.entities.Employee.update(emp.id, { login_otp_attempts: attempts + 1 });
      return Response.json({ ok: false, error: "invalid_code" }, { status: 400 });
    }
    if (!emp.login_otp_expires_at || Date.now() > emp.login_otp_expires_at) {
      await base44.asServiceRole.entities.Employee.update(emp.id, {
        login_otp: "", login_otp_expires_at: 0, login_otp_attempts: 0,
      });
      return Response.json({ ok: false, error: "expired_code" }, { status: 400 });
    }

    const { hash, salt } = await hashPassword(newPass);
    await base44.asServiceRole.entities.Employee.update(emp.id, {
      portal_password_hash: hash,
      portal_password_salt: salt,
      portal_password_enabled: true,
      login_otp: "",
      login_otp_expires_at: 0,
      login_otp_attempts: 0,
    });
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ ok: false, error: error.message }, { status: 500 });
  }
}