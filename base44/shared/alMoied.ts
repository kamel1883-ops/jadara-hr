import { secrets } from "base44:runtime";

/**
 * بوابة ميزات شركة آل معيض — تُعرَّف بالرقم الموحّد لا باسم الشركة،
 * وتُمنح لموظف واحد بعينه برقم هويته داخل هذه المنشأة فقط.
 *
 * القيمتان محفوظتان في أسرار التطبيق (AL_MOIED_UNIFIED / AL_MOIED_SUPERVISOR_NID)
 * ولا توجد أي قيمة احتياطية مكتوبة في الكود؛ إن لم تُضبط الأسرار تُغلق الميزة.
 */

export function isAlMoiedCompany(unified: any): boolean {
  const allowed = String(secrets.get("AL_MOIED_UNIFIED") || "").trim();
  if (!allowed) return false;
  return String(unified || "").trim() === allowed;
}

/** هل هذا الموظف هو المسؤول المصرّح له بميزات آل معيض؟ */
export function isAlMoiedSupervisor(emp: any): boolean {
  if (!emp) return false;
  if (!isAlMoiedCompany(emp?.unified_number)) return false;
  const nid = String(secrets.get("AL_MOIED_SUPERVISOR_NID") || "").trim();
  if (!nid) return false;
  return String(emp?.national_id || "").trim() === nid;
}