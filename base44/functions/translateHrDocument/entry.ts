import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { createRateLimiter } from '../../shared/turnstile.ts';

const RL = createRateLimiter(10 * 60 * 1000, 30);

// ترجمة عنوان ونص مستند إداري عربي إلى 7 لغات — عملية ضيقة محددة تُستدعى من نماذج القرارات والحوافز.
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (RL.rateLimited(RL.clientIp(req))) return Response.json({ error: 'rate_limited' }, { status: 429 });

    const body = await req.json().catch(() => ({}));
    const titleSafe = String(body.title || '').trim().slice(0, 300) || '—';
    const bodySafe = String(body.body || '').trim().slice(0, 6000) || '—';

    const prompt =
      'You are a professional HR/legal translator. Translate the following Arabic administrative document TITLE and BODY into English, Hindi, Nepali, Bengali, Filipino (Tagalog), and Urdu. Use an official, clear HR tone. Preserve all numbers, dates, amounts, currency, and names exactly. Return ONLY a JSON object. ' +
      'Arabic TITLE: ' + titleSafe + '\n' +
      'Arabic BODY: ' + bodySafe;

    const res = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt,
      response_json_schema: {
        type: 'object',
        properties: {
          title_en: { type: 'string' },
          title_hi: { type: 'string' },
          title_ne: { type: 'string' },
          title_bn: { type: 'string' },
          title_fil: { type: 'string' },
          title_ur: { type: 'string' },
          body_en: { type: 'string' },
          body_hi: { type: 'string' },
          body_ne: { type: 'string' },
          body_bn: { type: 'string' },
          body_fil: { type: 'string' },
          body_ur: { type: 'string' },
        },
      },
    });

    const data = res && res.data ? res.data : res || {};
    return Response.json({ ok: true, title_ar: titleSafe, body_ar: bodySafe, translations: data });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}