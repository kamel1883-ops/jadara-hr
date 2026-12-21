import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { createRateLimiter } from '../../shared/turnstile.ts';

// نطق ردود مساعد جداره صوتياً — عملية ضيقة محددة: صوت ثابت ("storm") ونص محدود الطول
// ولغات مسموحة فقط، مع تقييد معدّل لكل IP لمنع استنزاف أرصدة التوليد الصوتي.
const RL = createRateLimiter(10 * 60 * 1000, 25);
const ALLOWED_LANGS = ['ar', 'en', 'hi', 'fil', 'ur'];
const MAX_CHARS = 700;

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    if (RL.rateLimited(RL.clientIp(req))) return Response.json({ error: 'rate_limited' }, { status: 429 });

    const body = await req.json().catch(() => ({}));
    const text = String(body.text || '').trim().slice(0, MAX_CHARS);
    if (!text) return Response.json({ error: 'missing' }, { status: 400 });
    const lang = ALLOWED_LANGS.includes(String(body.lang || '')) ? String(body.lang) : 'ar';

    const res = await base44.asServiceRole.integrations.Core.GenerateSpeech({
      text,
      language_code: lang,
      voice: 'storm',
    });
    const url = res?.url || res?.data?.url || '';
    if (!url) return Response.json({ error: 'speech_failed' }, { status: 502 });
    return Response.json({ ok: true, url });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}