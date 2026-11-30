import { createClientFromRequest } from "npm:@base44/sdk@0.8.40";
import { signToken } from "../../shared/portalToken.ts";
import { verifyTurnstile, createRateLimiter } from "../../shared/turnstile.ts";
import { verifyPassword } from "../../shared/ownerAuth.ts";
import { resolvePortalEmployee } from "../../shared/portalIdentity.ts";
import { organizationForEmployee } from "../../shared/companyScope.ts";

// بوابة الموظف الذاتية — دخول برقم الإقامة + كلمة المرور + كابتشا.
// تاريخ الميلاد لم يعد يُستخدم للدخول بل للتسجيل الأول لمرة واحدة (registerEmployeePortal).
// عند المطابقة يُوقّع رمز جلسة (HMAC) يُستخدم للوصول لـ portalData.

// سقف لكل شبكة/فرع — موظفو الشركة يتشاركون عنوان إنترنت واحداً، فحدّ صغير
// كان يمنع الشركة كلها صباحاً. الحماية الفعلية: الكابتشا + حدّ المحاولات لكل هوية.
const rl = createRateLimiter(10 * 60 * 1000, 150);
const rlId = createRateLimiter(10 * 60 * 1000, 15);
// جلسة موحّدة لكل مستخدمي البوابة (٣٠ يوماً) — بما فيهم المدير المباشر وموارد البشرية.
// كانت جلسة المعتمِد ٨ ساعات فقط، فيُطالب بالدخول من جديد كل يوم رغم تفعيل البصمة.
// لا يوجد قفل خمول تلقائي في البوابة (أُوقف سابقاً بطلب الإدارة)، فلا يُطالب المستخدم
// بالدخول إلا عند انتهاء الرمز أو مسحه من الجهاز. الحماية: البصمة/رمز الجهاز عند الدخول
// + حدّ المحاولات لكل شبكة ولكل هوية.
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;

export default async function (req) {
  try {
    const ip = rl.clientIp(req);
    if (rl.rateLimited(ip))
      return Response.json({ ok: false, error: "rate_limited", retry: true }, { status: 429 });

    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const nid = String(body.national_id || "").trim();
    const password = String(body.password || "");
    if (!nid || !password)
      return Response.json({ ok: false, error: "missing" }, { status: 400 });
    if (rlId.rateLimited(nid))
      return Response.json({ ok: false, error: "rate_limited", retry: true }, { status: 429 });

    // التحقق البشري اختياري: تعذّر تحميل ودجة Cloudflare عند بعض الموظفين كان يمنع
    // الدخول كلياً. الحماية الفعلية: حدّ المحاولات لكل شبكة ولكل هوية أدناه.
    // إن أرسل العميل رمزاً يُتحقق منه فعلياً، وغيابه لا يمنع الدخول.
    const captchaToken = String(body.captcha_token || "");
    if (captchaToken && !(await verifyTurnstile(captchaToken)))
      return Response.json({ ok: false, error: "captcha_failed" }, { status: 403 });

    const emp = await resolvePortalEmployee(base44, nid);
    if (!emp) return Response.json({ ok: false, error: "invalid_credentials" });
    if (emp.status && emp.status !== "active" && emp.status !== "on_leave")
      return Response.json({ ok: false, error: "inactive" });

    // منع دخول سجل مُعَدّ كـ "owner" عبر بوابة الموظف — المالك يدخل بوابة المالك فقط
    if ((emp.role_level || "") === "owner")
      return Response.json({ ok: false, error: "owner_use_owner_portal" }, { status: 403 });

    if (!emp.portal_password_enabled || !emp.portal_password_hash || !emp.portal_password_salt)
      return Response.json({ ok: false, error: "needs_registration" });

    const ok = await verifyPassword(password, emp.portal_password_salt, emp.portal_password_hash);
    if (!ok) return Response.json({ ok: false, error: "invalid_credentials" });

    const ttl = SESSION_TTL_MS;
    const token = await signToken(emp.id, ttl);

    let org = null;
    try { org = await organizationForEmployee(base44, emp); } catch { org = null; }

    return Response.json({
      ok: true,
      token,
      expires_at: Date.now() + ttl,
      employee: {
        id: emp.id,
        full_name: emp.full_name,
        employee_number: emp.employee_number,
        position: emp.position,
        department: emp.department,
        unified_number: emp.unified_number || "",
        role_level: emp.role_level || "employee",
        is_approver_manager: !!emp.is_approver_manager,
        is_approver_finance: !!emp.is_approver_finance,
        is_approver_hr: !!emp.is_approver_hr,
      },
      org: org ? { name: org.name, logo_url: org.logo_url, unified_number: org.unified_number || emp.unified_number || "" } : null,
    });
  } catch (error) {
    return Response.json({ ok: false, error: error.message }, { status: 500 });
  }
}