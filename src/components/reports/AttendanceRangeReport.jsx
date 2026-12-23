import React, { useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Printer, CalendarRange, Users2, CheckCircle2, Clock, XCircle, CalendarOff, Loader2 } from "lucide-react";
import { printSection } from "@/lib/sectionPrint";
import { cn } from "@/lib/utils";
import { attendanceDisplayStatus, isOrgWeeklyOff, attendanceElapsedMs, formatWorkDuration } from "@/lib/hr";
import { useI18n } from "@/lib/i18n";

const WEEK_DAYS = {
  ar: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (dStr, n) => {
  const d = new Date(`${dStr}T00:00:00`);
  d.setDate(d.getDate() + n);
  return iso(d);
};
// الافتراضي: من 25 من الشهر الماضي إلى 25 من الشهر الحالي (فترة كشوف الرواتب الشائعة)
const defaultRange = () => {
  const now = new Date();
  return {
    from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 25)),
    to: iso(new Date(now.getFullYear(), now.getMonth(), 25)),
  };
};

// تقرير الحضور والانصراف لفترة زمنية مخصّصة (من تاريخ إلى تاريخ) لكل موظفي المنشأة — للطباعة فقط.
// لا يمسّ حساب الرواتب ولا مسير الرواتب الشهري (يبقى الرواتب على أساسه الشهري كما هو).
export default function AttendanceRangeReport({ org }) {
  const { lang } = useI18n();
  const isAr = lang === "ar";
  const [range, setRange] = useState(defaultRange);
  const [records, setRecords] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const t = isAr ? {
    from: "من تاريخ", to: "إلى تاريخ",
    btn: "طباعة تقرير الفترة", exporting: "جارٍ التصدير…",
    loading: "جارٍ تحميل سجلات الفترة…",
    empty: "لا توجد سجلات حضور في هذه الفترة",
    invalid: "تاريخ البداية يجب أن يكون قبل تاريخ النهاية",
    total: "إجمالي السجلات", present: "حاضر", late: "متأخر", absent: "غائب", leave: "إجازة",
    thEmp: "الموظف", thId: "الهوية/الإقامة", thDay: "اليوم", thDate: "التاريخ", thIn: "الحضور", thOut: "الانصراف", thWork: "مدة الدوام", thStatus: "الحالة",
    weeklyOff: "إجازة أسبوعية",
    pdfTitle: (a, b) => `تقرير الحضور والانصراف — من ${a} إلى ${b}`,
    pdfSub: (tot, c) => `إجمالي السجلات: ${tot} — حاضر: ${c.present} · متأخر: ${c.late} · غائب: ${c.absent} · إجازة: ${c.leave}`,
    records: "سجل",
  } : {
    from: "From", to: "To",
    btn: "Print period report", exporting: "Exporting…",
    loading: "Loading period attendance records…",
    empty: "No attendance records in this period",
    invalid: "Start date must be before end date",
    total: "Total records", present: "Present", late: "Late", absent: "Absent", leave: "Leave",
    thEmp: "Employee", thId: "ID / Iqama", thDay: "Day", thDate: "Date", thIn: "Check in", thOut: "Check out", thWork: "Worked", thStatus: "Status",
    weeklyOff: "Weekly off",
    pdfTitle: (a, b) => `Attendance report — from ${a} to ${b}`,
    pdfSub: (tot, c) => `Total records: ${tot} — Present: ${c.present} · Late: ${c.late} · Absent: ${c.absent} · Leave: ${c.leave}`,
    records: "records",
  };

  const { from, to } = range;
  const invalid = !from || !to || from > to;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (invalid) { setRecords([]); setLoading(false); return; }
      setLoading(true);
      try {
        const [data, emps] = await Promise.all([
          base44.entities.Attendance.filter({ date: { $gte: from, $lt: addDays(to, 1) } }, "-date", 2000),
          base44.entities.Employee.list("-created_date", 500),
        ]);
        if (cancelled) return;
        const list = Array.isArray(data) ? data : (data?.items || []);
        setRecords(list);
        setEmployees(emps || []);
      } catch {
        if (!cancelled) setRecords([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [from, to, invalid]);

  const empOf = (id) => employees.find((e) => e.id === id);
  const nameOf = (r) => empOf(r.employee_id)?.full_name || r.employee_name || "—";
  const dayName = (dStr) => {
    const d = new Date(String(dStr).slice(0, 10) + "T00:00:00");
    return isNaN(d.getTime()) ? "" : WEEK_DAYS[isAr ? "ar" : "en"][d.getDay()];
  };

  const rows = useMemo(() => {
    const key = (r) => String(r.date || "").slice(0, 10);
    return [...records].sort((a, b) =>
      key(a).localeCompare(key(b)) ||
      nameOf(a).localeCompare(nameOf(b), isAr ? "ar" : "en")
    );
  }, [records, employees, lang]);

  const counts = useMemo(() => {
    const c = { present: 0, late: 0, absent: 0, leave: 0 };
    rows.forEach((r) => { if (c[r.status] != null) c[r.status] += 1; });
    return c;
  }, [rows]);

  const onPrint = async () => {
    if (invalid) return;
    setExporting(true);
    try {
      const tableRows = rows.map((r) => {
        const s = attendanceDisplayStatus(r);
        const dStr = String(r.date || "").slice(0, 10);
        const weeklyOff = isOrgWeeklyOff(dStr, org);
        return [
          nameOf(r),
          empOf(r.employee_id)?.national_id || r.national_id || "—",
          (dayName(dStr) || "—") + (weeklyOff ? ` (${t.weeklyOff})` : ""),
          dStr || "—",
          r.check_in || "—",
          (r.check_out || "—") + (r.auto_closed ? ` (${isAr ? "تلقائي" : "auto"})` : ""),
          r.check_in ? formatWorkDuration(attendanceElapsedMs(r), lang) : "—",
          s.label,
        ];
      });
      await printSection({
        title: t.pdfTitle(from, to),
        subtitle: t.pdfSub(rows.length, counts),
        isAr,
        org,
        landscape: true,
        columns: [
          { label: t.thEmp }, { label: t.thId }, { label: t.thDay }, { label: t.thDate },
          { label: t.thIn }, { label: t.thOut }, { label: t.thWork }, { label: t.thStatus },
        ],
        rows: tableRows,
        summary: [
          { label: t.total, value: rows.length },
          { label: t.present, value: counts.present },
          { label: t.late, value: counts.late },
          { label: t.absent, value: counts.absent },
          { label: t.leave, value: counts.leave },
        ],
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <div>
          <label className="block text-xs text-muted-foreground mb-1.5">{t.from}</label>
          <Input type="date" value={from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} dir="ltr" className="w-full sm:w-[170px]" />
        </div>
        <div>
          <label className="block text-xs text-muted-foreground mb-1.5">{t.to}</label>
          <Input type="date" value={to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} dir="ltr" className="w-full sm:w-[170px]" />
        </div>
        <Button onClick={onPrint} disabled={exporting || loading || invalid || !rows.length} className="gap-2">
          {exporting ? <Printer size={16} className="animate-spin" /> : <Printer size={16} />}
          {exporting ? t.exporting : t.btn}
        </Button>
      </div>

      {invalid && (
        <div className="mb-4 text-sm rounded-xl border border-rose-200 bg-rose-50 text-rose-700 p-3">{t.invalid}</div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-border p-8 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
          <Loader2 size={16} className="animate-spin" /> {t.loading}
        </div>
      ) : !rows.length ? (
        <div className="bg-white rounded-2xl border border-border p-8 text-center text-sm text-muted-foreground">
          <CalendarRange className="mx-auto mb-3 text-muted-foreground/50" size={28} />
          {t.empty}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-border p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <CalendarRange size={16} className="text-violet-600" /> {from} — {to} · {rows.length} {t.records}
            </h3>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-4">
            <Stat icon={Users2} label={t.total} value={rows.length} tone="violet" />
            <Stat icon={CheckCircle2} label={t.present} value={counts.present} tone="emerald" />
            <Stat icon={Clock} label={t.late} value={counts.late} tone="amber" />
            <Stat icon={XCircle} label={t.absent} value={counts.absent} tone="rose" />
            <Stat icon={CalendarOff} label={t.leave} value={counts.leave} tone="blue" />
          </div>

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.thEmp}</TableHead>
                  <TableHead className="text-center">{t.thId}</TableHead>
                  <TableHead className="text-center">{t.thDay}</TableHead>
                  <TableHead className="text-center">{t.thDate}</TableHead>
                  <TableHead className="text-center">{t.thIn}</TableHead>
                  <TableHead className="text-center">{t.thOut}</TableHead>
                  <TableHead className="text-center">{t.thWork}</TableHead>
                  <TableHead className="text-center">{t.thStatus}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => {
                  const s = attendanceDisplayStatus(r);
                  const dStr = String(r.date || "").slice(0, 10);
                  const weeklyOff = isOrgWeeklyOff(dStr, org);
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">{nameOf(r)}</TableCell>
                      <TableCell className="text-center tabular-nums text-xs">{empOf(r.employee_id)?.national_id || r.national_id || "—"}</TableCell>
                      <TableCell className="text-center text-xs">
                        <span className={cn("px-2 py-0.5 rounded-md", weeklyOff ? "bg-violet-50 text-violet-700 font-medium" : "text-muted-foreground")}>
                          {dayName(dStr) || "—"}
                          {weeklyOff && <span className="block text-[10px] text-violet-500">{t.weeklyOff}</span>}
                        </span>
                      </TableCell>
                      <TableCell className="text-center text-xs tabular-nums" dir="ltr">{dStr || "—"}</TableCell>
                      <TableCell className="text-center tabular-nums">{r.check_in || "—"}</TableCell>
                      <TableCell className="text-center tabular-nums">
                        <div>{r.check_out || "—"}</div>
                        {r.auto_closed && <div className="text-[10px] text-amber-600">{lang === "ar" ? "تلقائي" : "auto"}</div>}
                      </TableCell>
                      <TableCell className="text-center text-xs tabular-nums">{r.check_in ? formatWorkDuration(attendanceElapsedMs(r), lang) : "—"}</TableCell>
                      <TableCell className="text-center">
                        <span className={cn("text-xs px-2.5 py-1 rounded-full font-medium", s.cls)}>{s.label}</span>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value, tone }) {
  const tones = {
    violet: "bg-violet-50 text-violet-700 border-violet-200",
    emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
    amber: "bg-amber-50 text-amber-700 border-amber-200",
    rose: "bg-rose-50 text-rose-700 border-rose-200",
    blue: "bg-blue-50 text-blue-700 border-blue-200",
  };
  return (
    <div className={cn("rounded-xl border p-3", tones[tone] || tones.violet)}>
      <div className="flex items-center gap-1.5 text-xs opacity-80">
        <Icon size={13} /> {label}
      </div>
      <div className="text-lg font-bold mt-0.5">{value}</div>
    </div>
  );
}