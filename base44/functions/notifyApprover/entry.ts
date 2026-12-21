import { createClientFromRequest } from "npm:@base44/sdk@0.8.40";
import { notifyApproverForStatus } from "../../shared/approverNotify.ts";
import { companyOfAppUser } from "../../shared/appUserCompany.ts";
import { secrets } from "base44:runtime";

// يُستدعى من لوحة الإدارة بعد إنشاء طلب (إجازة/سلفة/انتداب) لإرسال تنبيه بريدي
// للمدير المباشر. مسار بوابة الموظف يُعالَج داخل portalData مباشرة (نفس الوحدة المشتركة).
// محمي: لا يُسمح إلا لمسؤول منشأة موثّق، وللموظف الواقع ضمن منشأة المتصل فقط.
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const user = await base44.auth.me().catch((e) => (e?.status === 401 ? null : Promise.reject(e)));
    if (!user || user.role !== "admin") {
      return Response.json({ ok: false, error: "Forbidden" }, { status: 403 });
    }
    const employeeId = String(body.employeeId || "");
    if (!employeeId) {
      return Response.json({ ok: false, error: "missing" }, { status: 400 });
    }
    const ownerEmail = String(secrets.get("OWNER_EMAIL") || "").trim().toLowerCase();
    const isPlatformOwner = !!ownerEmail && String(user.email || "").trim().toLowerCase() === ownerEmail;
    if (!isPlatformOwner) {
      const callerUn = await companyOfAppUser(base44, user);
      const emp = await base44.asServiceRole.entities.Employee.get(employeeId).catch(() => null);
      const empUn = String(emp?.unified_number || "").trim();
      if (!callerUn || !empUn || empUn !== callerUn) {
        return Response.json({ ok: false, error: "Forbidden" }, { status: 403 });
      }
    }
    const res = await notifyApproverForStatus(base44, {
      type: String(body.type || ""),
      employeeId,
      employeeName: String(body.employeeName || ""),
      status: String(body.status || ""),
      employeeNationalId: String(body.employeeNationalId || ""),
      employeeNumber: String(body.employeeNumber || ""),
      position: String(body.position || ""),
      details: String(body.details || ""),
    });
    return Response.json({ ok: true, ...res });
  } catch (error) {
    return Response.json({ ok: false, error: error.message }, { status: 500 });
  }
}