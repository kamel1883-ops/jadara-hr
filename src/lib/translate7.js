import { base44 } from "@/api/base44Client";

const LANGS = ["ar", "en", "hi", "ne", "bn", "fil", "ur"];

// يُترجم عنواناً ونصاً بالعربية إلى 7 لغات عبر InvokeLLM، ويُعيد:
// { title: {ar,en,hi,ne,bn,fil,ur}, body: {ar,en,hi,ne,bn,fil,ur} }
// مع ضمان وجود كل اللغات (تتراجع للعربية عند الفقد).
export async function translateTo7(arTitle, arBody) {
  const titleSafe = (arTitle || "").toString().trim() || "—";
  const bodySafe = (arBody || "").toString().trim() || "—";
  let d = {};
  try {
    const res = await base44.functions.invoke("translateHrDocument", { title: titleSafe, body: bodySafe });
    d = res?.data?.translations || {};
  } catch (e) {
    return fallback(titleSafe, bodySafe);
  }
  const title = { ar: titleSafe };
  const body = { ar: bodySafe };
  for (const l of LANGS) {
    if (l === "ar") continue;
    title[l] = (d["title_" + l] || titleSafe);
    body[l] = (d["body_" + l] || bodySafe);
  }
  return { title, body };
}

function fallback(title, body) {
  const t = { ar: title }, b = { ar: body };
  for (const l of LANGS) if (l !== "ar") { t[l] = title; b[l] = body; }
  return { title: t, body: b };
}