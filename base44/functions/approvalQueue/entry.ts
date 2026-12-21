import { createClientFromRequest } from "npm:@base44/sdk@0.8.40";
import { verifyToken } from "../../shared/portalToken.ts";
import { organizationForEmployee } from "../../shared/companyScope.ts";
import { isAlMoiedSupervisor } from "../../shared/alMoied.ts";

const asList = (page: any): any[] =>
  Array.isArray(page) ? page : (Array.isArray(page?.items) ? page.items : []);

// يعيد طابور الموافقات للموظف — يدعم وضعين:
// 1) بوابة موظف عبر رمز جلسة موقع (portal_token + portal_employee_id).
// 2) مستخدم Base44 مسجّل (المسار القديم).
// يُحدد الدور من علامات سجل الموظف (is_approver_manager / is_approver_finance).

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const portalToken = String(body.portal_token || "");
    const portalEmployeeId = String(body.portal_employee_id || "");

    let myEmp = null;
    let actorId = null;
    let actorName = null;

    if (portalToken && portalEmployeeId) {
      const session = await verifyToken(portalToken);
      if (!session.ok || session.employeeId !== portalEmployeeId)
        return Response.json({ error: "جلسة غير صالحة" }, { status: 401 });
      myEmp = await base44.asServiceRole.entities.Employee.get(portalEmployeeId);
      if (!myEmp) return Response.json({ role: "none", message: "لم يُربط حسابك بسجل موظف بعد." });
      actorId = myEmp.id;
      actorName = myEmp.full_name || "—";
    } else {
      const user = await base44.auth.me();
      if (!user) return Response.json({ error: "يجب تسجيل الدخول" }, { status: 401 });
      const allEmployees = await base44.asServiceRole.entities.Employee.list("-created_date", 500);
      myEmp = (allEmployees || []).find((e) => e.user_id === user.id) || null;
      if (!myEmp) return Response.json({ role: "none", message: "لم يُربط حسابك بسجل موظف بعد." });
      actorId = user.id;
      actorName = user.full_name;
    }

    // خريطة موظف → رقمه الموحّد لتحديد نطاق منشأة المعتمد (منع العبور بين المنشآت).
    // الانتماء من الرقم الموحّد على سجل الموظف فقط. لا يُستنتج من «من أنشأ السجل»
    // لأن سجلات كثيرة أُنشئت بحساب الخدمة نفسه لكل المنشآت، فيخلط موظفي شركة بغيرها.
    const allEmployees = await base44.asServiceRole.entities.Employee.list("-created_date", 2000);
    const idToUn = new Map();
    for (const e of allEmployees || []) {
      if (e.id) idToUn.set(e.id, String(e.unified_number || "").trim());
    }
    let myUn = String(myEmp.unified_number || "").trim();
    if (!myUn && myEmp.user_id) {
      // معتمد بلا رقم على سجله: نطاقه من المنشأة المسجّلة كمسؤول لها فقط.
      try {
        const owned = asList(await base44.asServiceRole.entities.Tenant.filter({ admin_user_id: myEmp.user_id }));
        myUn = String(owned[0]?.unified_number || "").trim();
      } catch { myUn = ""; }
    }
    const sameTenant = (rec) => !!myUn && idToUn.get(rec.employee_id) === myUn && (!String(rec.unified_number || '').trim() || String(rec.unified_number).trim() === myUn);

    // منشأة المعتمد نفسه فقط — لا آخر منشأة سُجّلت في المنصة.
    let myOrg = null;
    try { myOrg = await organizationForEmployee(base44, { ...myEmp, unified_number: myUn || myEmp.unified_number }); } catch { myOrg = null; }

    const idToNat = new Map();
    const idToName = new Map();
    for (const e of allEmployees || []) {
      if (e.id) { idToNat.set(e.id, e.national_id || ""); idToName.set(e.id, e.full_name || ""); }
    }
    // العرض المعتمد: الاسم الكامل أولاً ثم الهوية — يُفضَّل الاسم الحقيقي من سجل الموظف
    // على القيمة المخزّنة في الطلب (الطلبات القديمة من البوابة خزّنت "رقم - مسمى" مؤقتاً).
    const withNat = (arr) => (arr || []).map((r) => ({
      ...r,
      national_id: r.national_id || idToNat.get(r.employee_id) || "",
      employee_name: idToName.get(r.employee_id) || r.employee_name || "",
    }));

    // ميزات شركة آل معيض حصراً: متابعة حضور جميع موظفي الشركة وسجل طلباتهم.
    // مقيّدة بالرقم الموحّد المحفوظ في أسرار التطبيق وبموظف بعينه (رقم الهوية) — لا تمنح أي شركة أخرى.
    const alMoiedSupervisor = isAlMoiedSupervisor({ ...myEmp, unified_number: myUn || myEmp.unified_number });
    const supervisorPayload = async () => {
      if (!alMoiedSupervisor) return {};
      const companyEmployees = (allEmployees || []).filter(
        (e: any) => idToUn.get(e.id) === myUn && String(e?.status || "") !== "terminated"
      );
      const empIds = new Set(companyEmployees.map((e: any) => String(e.id)));
      const allAttendance = asList(
        await base44.asServiceRole.entities.Attendance.list("-date", 800).catch(() => [])
      );
      const attendance = withNat((allAttendance || []).filter((a: any) => empIds.has(String(a?.employee_id || ""))));
      return {
        supervisor: true,
        companyEmployees: companyEmployees.map((e: any) => ({
          id: e.id,
          full_name: e.full_name || "",
          national_id: e.national_id || "",
          employee_number: e.employee_number || "",
          department: e.department || "",
          position: e.position || "",
          status: e.status || "",
        })),
        attendance,
      };
    };

    if (myEmp.is_approver_manager) {
      const subs = (allEmployees || []).filter((e) => {
        if (e.manager_id !== myEmp.id) return false;
        const un = String(e.unified_number || "").trim();
        return myUn ? un === myUn : !un;
      });
      const subIds = new Set(subs.map((s) => s.id));
      const mgrPending = ["pending_manager", "pending"];
      const [allLeaves, allLoans, allTrips, allEquip, allComplaints] = await Promise.all([
        base44.asServiceRole.entities.LeaveRequest.list("-created_date", 500),
        base44.asServiceRole.entities.LoanRequest.list("-created_date", 500),
        base44.asServiceRole.entities.BusinessTrip.list("-created_date", 500),
        base44.asServiceRole.entities.EquipmentRequest.list("-created_date", 500),
        base44.asServiceRole.entities.Complaint.list("-created_date", 500),
      ]);
      const bySub = (arr) => (arr || []).filter((r) => subIds.has(r.employee_id) && sameTenant(r) && mgrPending.includes(r.status));
      // سجلّ معاملات المرؤوسين — كل ما تجاوز مرحلة المدير (إجازات + سلف + انتدابات) لتكون تواريخها وحالاتها ومستنداتها مرئية للمدير المباشر.
      const subName = (id) => subs.find((s) => s.id === id)?.full_name || "";
      const done = (arr) => (arr || [])
        .filter((r) => subIds.has(r.employee_id) && sameTenant(r) && !mgrPending.includes(r.status))
        .map((r) => ({ ...r, national_id: r.national_id || idToNat.get(r.employee_id) || "", employee_name: subName(r.employee_id) || idToName.get(r.employee_id) || r.employee_name || "" }));
      // سجلّات الحضور والانصراف لمرؤوسي المدير — أحدث 300 سجل
      const allAttendance = await base44.asServiceRole.entities.Attendance.list("-date", 300);
      const attendance = withNat((allAttendance || []).filter((a) => subIds.has(a.employee_id)));
      return Response.json({
        role: "manager",
        ...(await supervisorPayload()),
        myEmp, org: myOrg,
        actorId, actorName,
        subordinates: subs.map((s) => ({ id: s.id, full_name: s.full_name, department: s.department, position: s.position, national_id: s.national_id || "", employee_number: s.employee_number || "", hire_date: s.hire_date || "", annual_leave_entitlement: s.annual_leave_entitlement ?? null, prior_used_leave: s.prior_used_leave ?? 0, opening_balance_source: s.opening_balance_source || "", leave_used_manual: s.leave_used_manual ?? null })),
        leaves: withNat(bySub(allLeaves)),
        loans: withNat(bySub(allLoans)),
        trips: withNat(bySub(allTrips)),
        // العهد والشكاوى: تبدأ عند المدير المباشر ثم تُحال للموارد البشرية — لا تمرّ بالمالية.
        equipment: withNat(bySub(allEquip)),
        complaints: withNat(bySub(allComplaints)),
        leaveHistory: withNat(done(allLeaves)),
        loanHistory: withNat(done(allLoans)),
        tripHistory: withNat(done(allTrips)),
        attendance,
        message: subs.length === 0 ? "لا يوجد مرؤوسون مربوطون بك حالياً." : null,
      });
    }

    // معتمد الموارد البشرية للمنشأة — يرى طلبات السلف والانتدابات قبل الصرف المالي،
    // وطلبات الموظف الإدارية (النماذج) التي لا مستحقات فيها: اعتماد أو رفض فقط.
    if (myEmp.is_approver_hr) {
      const [allLoans, allTrips, allHrReq] = await Promise.all([
        base44.asServiceRole.entities.LoanRequest.list("-created_date", 500),
        base44.asServiceRole.entities.BusinessTrip.list("-created_date", 500),
        base44.asServiceRole.entities.HrRequest.list("-created_date", 500),
      ]);
      const loans = (allLoans || []).filter((l) => l.status === "pending" && sameTenant(l));
      const trips = (allTrips || []).filter((t) => t.status === "pending" && sameTenant(t));
      const hrRequests = (allHrReq || []).filter((r) => r.status === "pending_hr" && sameTenant(r));
      return Response.json({ role: "hr", ...(await supervisorPayload()), myEmp, org: myOrg, actorId, actorName, loans: withNat(loans), trips: withNat(trips), hrRequests: withNat(hrRequests) });
    }

    if (myEmp.is_approver_finance) {
      const [allLeaves, allLoans, allTrips, allSettlements] = await Promise.all([
        base44.asServiceRole.entities.LeaveRequest.list("-created_date", 500),
        base44.asServiceRole.entities.LoanRequest.list("-created_date", 500),
        base44.asServiceRole.entities.BusinessTrip.list("-created_date", 500),
        base44.asServiceRole.entities.Settlement.list("-created_date", 500),
      ]);
      const finStatuses = ["awaiting_finance", "hr_approved"];
      const leaves = (allLeaves || []).filter((l) => finStatuses.includes(l.status) && sameTenant(l));
      const loans = (allLoans || []).filter((l) => finStatuses.includes(l.status) && sameTenant(l));
      const trips = (allTrips || []).filter((t) => t.status === "awaiting_finance" && sameTenant(t));
      const settlements = (allSettlements || []).filter((s) => s.status === "awaiting_finance" && sameTenant(s));
      // سجل دائم للمالية — كل ما تجاوز مرحلة الصرف (مدفوع/مرفوض/مكتمل) ليبقى مرجعاً تدقيقياً للمدير المالي.
      const doneFin = (arr) => (arr || [])
        .filter((r) => sameTenant(r) && !finStatuses.includes(r.status) && r.status !== "awaiting_finance")
        .map((r) => ({ ...r, employee_name: r.employee_name || idToName.get(r.employee_id) || "" }));
      return Response.json({
        role: "finance", ...(await supervisorPayload()), myEmp, org: myOrg, actorId, actorName,
        leaves: withNat(leaves), loans: withNat(loans), trips: withNat(trips), settlements: withNat(settlements),
        leaveHistory: withNat(doneFin(allLeaves)),
        loanHistory: withNat(doneFin(allLoans)),
        tripHistory: withNat(doneFin(allTrips)),
        settlementHistory: withNat(doneFin(allSettlements)),
      });
    }

    if (alMoiedSupervisor) {
      return Response.json({
        role: "supervisor",
        ...(await supervisorPayload()),
        myEmp, org: myOrg, actorId, actorName,
      });
    }

    return Response.json({ role: "none" });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}