import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { createRateLimiter } from '../../shared/turnstile.ts';

const RL = createRateLimiter(10 * 60 * 1000, 6);

// إعادة توليد صورة أو فيديو للحملة الإعلانية — للمسؤول فقط (عملية تستهلك أرصدة التوليد).
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });
    if (RL.rateLimited(RL.clientIp(req))) return Response.json({ error: 'rate_limited' }, { status: 429 });

    const body = await req.json().catch(() => ({}));
    const kind = String(body.kind || '');
    const prompt = String(body.prompt || '').trim().slice(0, 2500);
    if (!prompt || !['image', 'video'].includes(kind))
      return Response.json({ error: 'invalid' }, { status: 400 });

    let res;
    if (kind === 'image') {
      res = await base44.asServiceRole.integrations.Core.GenerateImage({ prompt });
    } else {
      res = await base44.asServiceRole.integrations.Core.GenerateVideo({
        prompt,
        duration: 6,
        aspect_ratio: '16:9',
        generate_audio: false,
      });
    }
    const url = res?.url || res?.data?.url || '';
    if (!url) return Response.json({ error: 'generation_failed' }, { status: 502 });
    return Response.json({ ok: true, url });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}