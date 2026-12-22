import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { secrets } from 'base44:runtime';
import { createRateLimiter } from '../../shared/turnstile.ts';

const RL = createRateLimiter(10 * 60 * 1000, 15);

// استخراج أرقام الهوية وتواريخ انتهاء الإقامة/العقد من ملف PDF أو صورة مرفوعة للخزنة الخاصة.
// عملية ضيقة محددة: الملف يُوقّع خادمياً من مخزن التطبيق الخاص، والصياغة والمخطط ثابتان خادمياً.
const RAW_SCHEMA = {
  type: 'object',
  properties: {
    rows: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          national_id: { type: 'string', description: 'رقم الهوية أو الإقامة كما هو (10 أرقام)' },
          date_raw: { type: 'string', description: 'تاريخ الانتهاء كما هو مكتوب في الملف تماماً، دون تحويل' },
        },
      },
    },
  },
};

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (RL.rateLimited(RL.clientIp(req))) return Response.json({ error: 'rate_limited' }, { status: 429 });

    const body = await req.json().catch(() => ({}));
    const fileUri = String(body.file_uri || '').trim();
    const kind = String(body.kind || 'identity');
    if (!fileUri || fileUri.length > 1000 || !['identity', 'contract'].includes(kind))
      return Response.json({ error: 'missing' }, { status: 400 });

    // التوقيع خادمياً مقصور على مسؤول منشأة، وعلى ملف رفعه هو نفسه في نطاق حسابه الخاص فقط —
    // لا يُوقّع أي مسار خاص يمرّره المتصل من عند نفسه (منع قراءة مستندات منشآت أخرى).
    const appId = String(secrets.get('BASE44_APP_ID') || '');
    const ownPrefix = `mp/private/${appId}/app-users/${user.id}/`;
    const rest = fileUri.startsWith(ownPrefix) ? fileUri.slice(ownPrefix.length) : '';
    if (user.role !== 'admin' || !appId || !rest || rest.includes('/') || rest.includes('..'))
      return Response.json({ error: 'forbidden' }, { status: 403 });

    let signedUrl = '';
    try {
      const signed = await base44.asServiceRole.integrations.Core.CreateFileSignedUrl({ file_uri: fileUri, expires_in: 600 });
      signedUrl = String(signed?.signed_url || '');
    } catch {
      return Response.json({ error: 'invalid_file' }, { status: 400 });
    }
    if (!signedUrl) return Response.json({ error: 'invalid_file' }, { status: 400 });

    const label = kind === 'contract' ? 'تاريخ نهاية العقد' : 'تاريخ انتهاء الهوية أو الإقامة';
    const prompt = `هذا ملف يخص موظفي منشأة. استخرج لكل صف موجود: رقم الهوية الوطنية أو رقم الإقامة (10 أرقام)، و${label} كما هو مكتوب في الملف تماماً (date_raw) دون تحويله ولا تفسيره — سواء كان ميلادياً أو هجرياً. لا تختلق أي رقم أو تاريخ غير موجود في الملف.`;

    let rows = [];
    try {
      const res = await base44.asServiceRole.integrations.Core.ExtractDataFromUploadedFile({ file_url: signedUrl, json_schema: RAW_SCHEMA });
      const out = res?.output;
      rows = Array.isArray(out) ? out : (out?.rows || []);
    } catch { rows = []; }

    if (!rows.length) {
      const res = await base44.asServiceRole.integrations.Core.InvokeLLM({
        prompt, file_urls: [signedUrl], response_json_schema: RAW_SCHEMA,
      });
      rows = Array.isArray(res?.rows) ? res.rows : [];
    }

    return Response.json({ ok: true, rows });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}