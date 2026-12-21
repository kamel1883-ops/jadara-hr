/**
 * حدّ معدّل دائم (لا يضيع مع إعادة تشغيل النسخة) — يُستخدم مع الحدّ في الذاكرة
 * لحماية عمليات الذكاء الاصطناعي العامة من استنزاف الأرصدة.
 */
export async function allowPersistent(
  base44: any,
  key: string,
  limit: number,
  windowMs: number
): Promise<boolean> {
  try {
    const now = Date.now();
    const page = await base44.asServiceRole.entities.RateLimit.filter(
      { key },
      { sort: "-created_date", limit: 1 }
    );
    const rows = Array.isArray(page) ? page : page?.items || [];
    const row = rows[0];
    if (row && now - Number(row.window_start || 0) < windowMs) {
      if (Number(row.count || 0) >= limit) return false;
      await base44.asServiceRole.entities.RateLimit.update(row.id, { count: Number(row.count || 0) + 1 });
      return true;
    }
    if (row) await base44.asServiceRole.entities.RateLimit.update(row.id, { window_start: now, count: 1 });
    else await base44.asServiceRole.entities.RateLimit.create({ key, window_start: now, count: 1 });
    return true;
  } catch {
    // تعذّر التخزين لا يمنع الخدمة؛ يبقى الحدّ في الذاكرة فعّالاً
    return true;
  }
}