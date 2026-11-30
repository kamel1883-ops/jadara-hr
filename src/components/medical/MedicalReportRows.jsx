import React from 'react';
import { Button } from '@/components/ui/button';
import { FileText } from 'lucide-react';
import { medicalReportRequest, medicalReportError } from '@/components/medical/medicalReportClient';
import { useDocViewer } from '@/components/DocViewer';

// كان الفتح في تبويب جديد يترك شاشة بيضاء على الجوال؛ الآن يُعرض التقرير داخل
// نافذة في النظام مع سبب واضح عند التعذّر وزر تنزيل.
export default function MedicalReportRows({ items, employeeId, session, isAr }) {
  const viewer = useDocViewer(isAr);

  const openReport = (report) => {
    viewer.openDoc({
      value: report.doc_ref,
      resolve: async () => {
        try {
          const result = await medicalReportRequest(employeeId, { action: 'open', doc_ref: report.doc_ref }, session);
          if (result?.download_url) return { url: result.download_url };
          return { error: medicalReportError(new Error(result?.error || 'unavailable'), isAr) };
        } catch (err) {
          return { error: medicalReportError(err, isAr) };
        }
      },
    });
  };

  return <div className="space-y-2">
    {(items || []).map(report => <div key={report.doc_ref} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
      <div className="min-w-0 text-sm"><div className="truncate">{report.file_name || (isAr ? 'تقرير طبي' : 'Medical report')}</div>
        <div className="text-xs text-muted-foreground">{report.start_date ? `${report.start_date} — ${report.end_date}` : String(report.uploaded_at || '').slice(0, 10)}</div>
        {!report.leave_id && <div className="text-xs text-muted-foreground">{isAr ? 'محفوظ للموظف، غير مربوط بطلب محدد' : 'Employee archive, not linked to a specific request'}</div>}
        {!report.available && <div className="text-xs text-destructive">{isAr ? 'الملف غير موجود في الأرشيف' : 'File missing from archive'}</div>}
      </div>
      <Button variant="outline" size="sm" disabled={!report.available} onClick={() => openReport(report)}>
        <FileText />{isAr ? 'عرض التقرير' : 'Open report'}
      </Button>
    </div>)}
    {viewer.dialog}
  </div>;
}
