import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { createRateLimiter } from '../../shared/turnstile.ts';

const RL = createRateLimiter(10 * 60 * 1000, 30);

// توليد نص عرض وظيفي رسمي — عملية ضيقة محددة: الحقول محدودة الطول والصياغة تُبنى خادمياً.
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (RL.rateLimited(RL.clientIp(req))) return Response.json({ error: 'rate_limited' }, { status: 429 });

    const body = await req.json().catch(() => ({}));
    const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
    const establishment = clip(body.establishment, 150);
    const applicant = clip(body.applicant_name, 150);
    const jobTitle = clip(body.job_title, 150);
    const department = clip(body.department, 120);
    const isAr = body.lang !== 'en';

    const prompt = isAr
      ? "اكتب نص عرض وظيفي رسمي بالعربية الفصحى، من غير عنوان ومن غير جدول. " +
        "المنشأة: " + establishment + ". " +
        "المرشح: " + applicant + ". " +
        "الوظيفة: " + jobTitle + ". " +
        (department ? "الإدارة: " + department + ". " : "") +
        "لا تذكر مدة العقد ولا الراتب ولا البدلات ولا عدد أيام الإجازة ولا التأمين، لأن مسؤول الموارد البشرية يثبّتها في جدول مستقل. " +
        "لا تخترع بنوداً مالية أو نسباً. لا تستخدم أقواساً. اختم بطلب الرد عبر البريد الإلكتروني. أعد JSON فيه الحقل body فقط."
      : "Write a formal Arabic job-offer letter with no heading and no table. " +
        "Establishment: " + establishment + ". Candidate: " + applicant + ". Role: " + jobTitle + ". " +
        (department ? "Department: " + department + ". " : "") +
        "Do not mention contract length, salary, allowances, leave days, or insurance, because HR fixes those in a separate table. " +
        "Do not invent financial terms or percentages. Do not use parentheses. Close by asking for a reply by email. Return JSON with a body field only.";

    const res = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt,
      response_json_schema: {
        type: 'object',
        properties: { body: { type: 'string' } },
        required: ['body'],
      },
    });
    const text = typeof res === 'string' ? res : (res?.body || res?.response || '');
    return Response.json({ ok: true, body: String(text || '').trim() });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}