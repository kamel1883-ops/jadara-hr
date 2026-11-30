import React from "react";
import { Button } from "@/components/ui/button";
import { FileText, Download } from "lucide-react";
import { useDocViewer } from "@/components/DocViewer";

/**
 * VaultDocLink — عرض/تنزيل مستند مؤرشف في الخزنة السعودية.
 * - إن كان الحقل رابطاً قديماً (http) → يُعرض كما هو (توافق مع البيانات السابقة).
 * - إن كان رمز خزنة (doc_ref) → يُجلب رابط مؤقت ويُعرض داخل نافذة في النظام.
 *
 * كان الفتح في تبويب جديد يترك شاشة بيضاء على جوالات كثيرة (لا تعرض PDF داخل
 * التبويب)، فأصبح العرض داخل نافذة فيها سبب الفشل الحقيقي وزر تنزيل صريح.
 */
export default function VaultDocLink({ value, label = "فتح المستند", className = "", isAr = true }) {
  const viewer = useDocViewer(isAr);
  if (!value) return <span className="text-xs text-muted-foreground">—</span>;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => viewer.openDoc(value)}
        className={`gap-1.5 ${className}`}
        title={isAr ? "عرض المستند من الخزنة" : "View from vault"}
      >
        <Download size={14} />
        <FileText size={14} /> {label}
      </Button>
      {viewer.dialog}
    </>
  );
}

/** زر يفتح رابطاً قديماً أو رمز خزنة مع الإبقاء على شكل الزر في الصفحة */
export function StoredDocButton({ value, className = "", children, isAr = true, label = "" }) {
  const viewer = useDocViewer(isAr);
  if (!value) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => viewer.openDoc(value)}
        className={className}
        title={label || (isAr ? "فتح المستند" : "Open document")}
      >
        {children}
      </button>
      {viewer.dialog}
    </>
  );
}
