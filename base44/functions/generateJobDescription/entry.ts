import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { createRateLimiter } from '../../shared/turnstile.ts';

const RL = createRateLimiter(10 * 60 * 1000, 30);

// توليد وصف وظيفي عبر الذكاء الاصطناعي — عملية ضيقة محددة:
// إما لنموذج الموظف (scope=employee) أو لنموذج إعلان الوظيفة (scope=job).
// النص يُبنى خادمياً من حقول محدودة الطول، ولا يُقبل أي نص حر من العميل.
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (RL.rateLimited(RL.clientIp(req))) return Response.json({ error: 'rate_limited' }, { status: 429 });

    const body = await req.json().catch(() => ({}));
    const scope = String(body.scope || '');
    const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

    let prompt = '';
    if (scope === 'employee') {
      const isAr = body.lang !== 'en';
      const roleKey = clip(body.role_level, 20);
      const arLabels = { owner: 'مالك', executive: 'تنفيذي', manager: 'مدير', supervisor: 'مشرف', employee: 'موظف', worker: 'عامل' };
      const enLabels = { owner: 'owner', executive: 'executive', manager: 'manager', supervisor: 'supervisor', employee: 'employee', worker: 'worker' };
      const role = isAr ? (arLabels[roleKey] || roleKey) : (enLabels[roleKey] || roleKey);
      const position = clip(body.position, 120) || role;
      const department = clip(body.department, 120) || (isAr ? 'غير محددة' : 'unspecified');
      if (!position) return Response.json({ error: 'missing' }, { status: 400 });
      prompt = isAr
        ? `اكتب وصفاً وظيفياً احترافياً ومفصلاً باللغة العربية لموظف يشغل المسمى الوظيفي "${position}" في إدارة "${department}" بمستوى وظيفي "${role}". ` +
          `يتضمن: ملخصاً موجزاً للدور، ثم المهام والمسؤوليات الرئيسية (٦ إلى ٨ نقاط واضحة)، ثم المؤهلات والمهارات المطلوبة، ثم المهارات المرغوبة، ثم الجهات التي يتعامل معها داخل وخارج المنشأة. ` +
          `اكتب النص مباشرة دون مقدمات، واستخدم نقاطاً مرقمة واضحة، واجعله جاهزاً للتعديل.`
        : `Write a professional, detailed job description for an employee holding the job title "${position}" in the "${department}" department at "${role}" role level. ` +
          `Include: a brief role summary, main duties and responsibilities (6 to 8 clear points), required qualifications and skills, desirable skills, and internal/external contacts. ` +
          `Write the text directly with no preamble, use clear numbered bullet points, make it ready to edit.`;
    } else if (scope === 'job') {
      const title = clip(body.title, 150);
      if (!title) return Response.json({ error: 'title_required' }, { status: 400 });
      const profession = clip(body.profession, 120);
      const grade = clip(body.grade, 80);
      const jobType = clip(body.job_type, 30);
      const salary = Number(body.salary) || 0;
      const nationality = clip(body.nationality_req, 30);
      const qualifications = clip(body.qualifications, 1500);
      const tasks = clip(body.tasks, 1500);
      prompt = `أنت خبير موارد بشرية. اكتب وصفاً وظيفياً كاملاً واحترافياً باللغة العربية للوظيفة التالية:\nالمسمى: ${title}\nالمهنة: ${profession}\nالدرجة: ${grade}\nنوع الوظيفة: ${jobType}\nالراتب: ${salary}\nالمطلوب: ${nationality}\nالمؤهلات: ${qualifications}\nالمهام: ${tasks}\nيتضمن: ملخص الوظيفة، المسؤوليات والمهام التفصيلية، المؤهلات والمهارات المطلوبة، الشروط والضوابط.`;
    } else {
      return Response.json({ error: 'invalid_scope' }, { status: 400 });
    }

    const res = await base44.asServiceRole.integrations.Core.InvokeLLM({ prompt });
    const text = typeof res === 'string' ? res : (res?.response || res?.text || '');
    return Response.json({ ok: true, text: String(text || '').trim() });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}