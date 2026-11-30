import React, { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Download, FileText, Loader2 } from "lucide-react";
import { resolveStoredDocUrl, vaultFailureMessage } from "@/lib/vaultDocuments";

/**
 * عارض المستندات داخل النظام (الخزنة السعودية).
 *
 * سبب وجوده: فتح رابط المستند في تبويب جديد كان يترك «شاشة بيضاء» — خصوصاً على
 * جوالات أندرويد حيث لا يعرض كروم ملفات PDF داخل التبويب بل ينزّلها ويُبقي التبويب
 * فارغاً، وحيث تمنع بعض المتصفحات نوافذ window.open بعد انتظار الشبكة.
 *
 * هنا: نافذة فيها حالة تحميل، وسبب الفشل الحقيقي عند التعذّر (بدل رسالة عامة أو
 * صفحة فارغة)، والتقرير نفسه داخل الصفحة، مع زر صريح للتنزيل/الفتح في تبويب.
 */

export default function DocViewer({ open, onOpenChange, value = "", url = "", resolve = null, isAr = true }) {
  const [state, setState] = useState({ status: "loading", url: "", error: "" });
  // نحفظ الدالة في مرجع حتى لا يُعاد الجلب مع كل إعادة رسم للوالد
  const resolveRef = useRef(resolve);
  resolveRef.current = resolve;

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setState({ status: "loading", url: "", error: "" });
    (async () => {
      try {
        const r = resolveRef.current
          ? await resolveRef.current()
          : await resolveStoredDocUrl(url || value);
        if (!alive) return;
        if (r?.url) {
          setState({ status: "ready", url: r.url, error: "" });
          return;
        }
        const text = r?.error || (await vaultFailureMessage(r?.code || "unknown", isAr));
        if (!alive) return;
        setState({ status: "error", url: "", error: text });
      } catch {
        const text = await vaultFailureMessage("unknown", isAr);
        if (alive) setState({ status: "error", url: "", error: text });
      }
    })();
    return () => { alive = false; };
  }, [open, value, url, isAr]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl" dir={isAr ? "rtl" : "ltr"}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText size={18} className="text-violet-600" />
            {isAr ? "التقرير الطبي" : "Medical report"}
          </DialogTitle>
          <DialogDescription>
            {isAr ? "يُعرض المستند داخل النظام من الخزنة السعودية." : "The document is shown from the Saudi vault."}
          </DialogDescription>
        </DialogHeader>

        {state.status === "loading" && (
          <div className="h-56 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 size={22} className="animate-spin" />
            {isAr ? "جارٍ فتح المستند..." : "Opening the document..."}
          </div>
        )}

        {state.status === "error" && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-sm p-3 leading-relaxed whitespace-pre-line">
            {state.error}
          </div>
        )}

        {state.status === "ready" && (
          <>
            <div className="rounded-lg border border-border overflow-hidden bg-slate-50">
              <iframe
                src={state.url}
                title={isAr ? "التقرير الطبي" : "Medical report"}
                className="w-full h-[65vh] bg-white"
              />
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {isAr
                ? "إذا لم يظهر الملف داخل الصفحة (بعض الجوالات لا تعرض PDF داخلها) استخدم زر التنزيل."
                : "If the file does not appear here (some phones do not render PDFs inline), use the download button."}
            </p>
            <a
              href={state.url}
              target="_blank"
              rel="noopener noreferrer"
              download
              className="inline-flex items-center justify-center gap-1.5 self-start rounded-md border border-border bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50"
            >
              <Download size={16} /> {isAr ? "تنزيل / فتح في نافذة جديدة" : "Download / open in a new tab"}
            </a>
          </>
        )}

        <div className="flex justify-end">
          <Button variant="outline" onClick={() => onOpenChange?.(false)}>
            {isAr ? "إغلاق" : "Close"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * يفتح العارض من أي زر: `openDoc(doc_ref)` أو `openDoc({ value, resolve })`
 * حين يحتاج المستند مساراً خاصاً (مثل تقارير الموظف الطبية).
 */
export function useDocViewer(isAr = true) {
  const [target, setTarget] = useState(null);
  const openDoc = (next) => setTarget(typeof next === "string" ? { value: next } : next || null);
  const dialog = (
    <DocViewer
      open={!!target}
      value={target?.value || ""}
      url={target?.url || ""}
      resolve={target?.resolve || null}
      onOpenChange={(o) => { if (!o) setTarget(null); }}
      isAr={isAr}
    />
  );
  return { openDoc, dialog };
}
