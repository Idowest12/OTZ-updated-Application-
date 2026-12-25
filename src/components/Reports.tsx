/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { Card } from '@/src/components/ui/Card';
import { Button } from '@/src/components/ui/Button';
import {
  FileText,
  Download,
  Calendar,
  Users,
  Activity,
  AlertCircle,
  FlaskConical,
  Heart,
  FileSpreadsheet,
  Printer,
  PhoneCall,
  CheckSquare,
  Square
} from 'lucide-react';
import { Patient, Visit, CounselingTrack, Appointment } from '@/src/types';
import {
  format,
  parseISO,
  subDays,
  isBefore,
  subMonths,
  startOfMonth,
  differenceInDays
} from 'date-fns';
import { cn, getPatientVlStatus, calculateVlMetrics } from '@/src/utils';
import { useToast } from '@/src/contexts/ToastContext';

type PeriodMode = 'monthly' | 'custom' | 'cumulative';

const CUSTOM_EXPORT_FIELDS = [
  'Patient Demographics',
  'Visit History',
  'VL Results',
  'Appointments',
  'LTFU Status',
  'Drug Pickups',
  'Clinical Notes',
  'Counseling Records'
] as const;

type CustomExportField = (typeof CUSTOM_EXPORT_FIELDS)[number];

interface ReportsProps {
  patients: Patient[];
  visits: Visit[];
  tracks?: CounselingTrack[];
  appointments?: Appointment[];
}

function autoFitColumns(rows: Record<string, any>[]): { wch: number }[] {
  if (!rows.length) return [];
  const keys = Object.keys(rows[0]);
  return keys.map((key) => {
    const maxLen = rows.reduce((max, row) => {
      const val = row[key] === null || row[key] === undefined ? '' : String(row[key]);
      return Math.max(max, val.length);
    }, key.length);
    return { wch: Math.min(Math.max(maxLen + 3, 12), 45) };
  });
}

function safeDateStr(raw?: string): string {
  if (!raw) return '';
  return raw.slice(0, 10);
}

export function Reports({
  patients,
  visits,
  tracks = [],
  appointments = []
}: ReportsProps) {
  const toast = useToast();
  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const currentMonthStr = format(new Date(), 'yyyy-MM');
  const firstOfMonthStr = format(startOfMonth(new Date()), 'yyyy-MM-dd');

  const [periodMode, setPeriodMode] = useState<PeriodMode>('monthly');
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthStr);
  const [startDate, setStartDate] = useState<string>(firstOfMonthStr);
  const [endDate, setEndDate] = useState<string>(todayStr);

  const [selectedFields, setSelectedFields] = useState<CustomExportField[]>([
    'Patient Demographics',
    'Visit History',
    'VL Results',
    'Appointments',
    'LTFU Status'
  ]);

  const monthOptions = useMemo(() => {
    return Array.from({ length: 12 }).map((_, i) => {
      const d = subMonths(new Date(), i);
      return {
        value: format(d, 'yyyy-MM'),
        label: format(d, 'MMMM yyyy')
      };
    });
  }, []);

  const isCustomRangeInvalid = periodMode === 'custom' && Boolean(startDate && endDate && startDate > endDate);

  const periodLabel = useMemo(() => {
    if (periodMode === 'cumulative') return 'Cumulative (All Time)';
    if (periodMode === 'monthly') {
      const opt = monthOptions.find((m) => m.value === selectedMonth);
      return opt ? opt.label : selectedMonth;
    }
    if (!startDate || !endDate) return 'Custom Date Range';
    try {
      return `${format(parseISO(startDate), 'MMM d, yyyy')} – ${format(parseISO(endDate), 'MMM d, yyyy')}`;
    } catch {
      return `${startDate} to ${endDate}`;
    }
  }, [periodMode, selectedMonth, startDate, endDate, monthOptions]);

  const periodFileSuffix = useMemo(() => {
    if (periodMode === 'cumulative') return 'Cumulative';
    if (periodMode === 'monthly') return selectedMonth;
    return `${startDate || 'start'}_to_${endDate || 'end'}`;
  }, [periodMode, selectedMonth, startDate, endDate]);

  const isDateInPeriod = (dateStr?: string): boolean => {
    const clean = safeDateStr(dateStr);
    if (!clean) return false;
    if (periodMode === 'cumulative') return true;
    if (periodMode === 'monthly') return clean.startsWith(selectedMonth);
    if (isCustomRangeInvalid) return false;
    if (startDate && clean < startDate) return false;
    if (endDate && clean > endDate) return false;
    return true;
  };

  const patientMap = useMemo(() => {
    const map = new Map<string, Patient>();
    patients.forEach((p) => {
      if (p.id) map.set(p.id, p);
    });
    return map;
  }, [patients]);

  // Period-filtered datasets
  const periodVisits = useMemo(
    () => visits.filter((v) => isDateInPeriod(v.date)),
    [visits, periodMode, selectedMonth, startDate, endDate]
  );

  const periodVlVisits = useMemo(
    () =>
      periodVisits.filter(
        (v) => v.vlResult !== undefined && v.vlResult !== null && String(v.vlResult) !== ''
      ),
    [periodVisits]
  );

  const periodEnrollments = useMemo(
    () =>
      periodMode === 'cumulative'
        ? patients
        : patients.filter((p) => isDateInPeriod(p.enrollmentDate)),
    [patients, periodMode, selectedMonth, startDate, endDate]
  );

  const missedAndDefaulterRows = useMemo(() => {
    const today = new Date();
    const rows: Record<string, any>[] = [];
    const seenPatients = new Set<string>();

    // 1. Overdue Pending or explicitly Missed appointments
    appointments.forEach((a) => {
      const apptDate = safeDateStr(a.date);
      if (!apptDate) return;
      const isOverduePending = a.status === 'Pending' && apptDate < todayStr;
      const isMissed = a.status === 'Missed';
      if (!isOverduePending && !isMissed) return;
      if (periodMode !== 'cumulative' && !isDateInPeriod(apptDate)) return;

      const patient = patientMap.get(a.patientId);
      if (patient && patient.ltfuStatus === 'Transferred Out') return;

      // Skip if patient already visited on or after the appointment date
      const hasNewerVisit = visits.some(
        (v) => v.patientId === a.patientId && safeDateStr(v.date) >= apptDate
      );
      if (hasNewerVisit && a.status === 'Pending') return;

      let daysOverdue = 0;
      try {
        daysOverdue = Math.max(0, differenceInDays(today, parseISO(apptDate)));
      } catch {
        daysOverdue = 0;
      }

      const riskTier =
        daysOverdue >= 29
          ? '29+ Days (LTFU Risk)'
          : daysOverdue >= 8
          ? '8-28 Days (High Priority)'
          : '1-7 Days (Recent Miss)';

      seenPatients.add(a.patientId);
      rows.push({
        MH_NO: patient?.clinicNumber || a.clinicNumber || 'N/A',
        PatientName: patient ? `${patient.firstName} ${patient.lastName}` : a.patientName,
        Age: patient?.age ?? '',
        Gender: patient?.gender ?? '',
        Phone: patient?.phone || a.phone || 'N/A',
        MissedDate: apptDate,
        AppointmentType: a.type,
        DaysOverdue: daysOverdue,
        RiskTier: riskTier,
        LastVisitDate: patient?.lastVisitDate || 'Never',
        LastOutreachDate: a.lastOutreachDate || patient?.lastOutreachDate || 'Not Contacted',
        LastOutreachOutcome: a.lastOutreachOutcome || patient?.lastOutreachOutcome || 'Pending Call',
        OutreachNotes: a.lastOutreachNotes || patient?.lastOutreachNotes || ''
      });
    });

    // 2. Active clients with 90+ days since last visit (LTFU risk) not already in list
    const ninetyDaysAgo = subDays(today, 90);
    patients.forEach((p) => {
      if (!p.id || seenPatients.has(p.id) || p.ltfuStatus === 'Transferred Out') return;
      const isOver90 = !p.lastVisitDate || isBefore(parseISO(p.lastVisitDate), ninetyDaysAgo);
      if (!isOver90) return;
      if (periodMode !== 'cumulative' && p.lastVisitDate && !isDateInPeriod(p.lastVisitDate)) {
        // Still include active 90+ day defaulters only in cumulative or if last visit/next appt fell in period
        const apptInPeriod = p.nextAppointmentDate && isDateInPeriod(p.nextAppointmentDate);
        if (!apptInPeriod) return;
      }

      let daysSince = 90;
      if (p.lastVisitDate) {
        try {
          daysSince = Math.max(0, differenceInDays(today, parseISO(p.lastVisitDate)));
        } catch {
          daysSince = 90;
        }
      }

      rows.push({
        MH_NO: p.clinicNumber,
        PatientName: `${p.firstName} ${p.lastName}`,
        Age: p.age,
        Gender: p.gender,
        Phone: p.phone || 'N/A',
        MissedDate: p.nextAppointmentDate || p.lastVisitDate || 'No Recent Visit',
        AppointmentType: 'No Visit >90 Days',
        DaysOverdue: daysSince,
        RiskTier: '29+ Days (LTFU Risk)',
        LastVisitDate: p.lastVisitDate || 'Never',
        LastOutreachDate: p.lastOutreachDate || 'Not Contacted',
        LastOutreachOutcome: p.lastOutreachOutcome || 'Pending Call',
        OutreachNotes: p.lastOutreachNotes || ''
      });
    });

    return rows.sort((a, b) => Number(b.DaysOverdue) - Number(a.DaysOverdue));
  }, [appointments, patients, visits, patientMap, todayStr, periodMode, selectedMonth, startDate, endDate]);

  // Live Period Summary Metrics
  const summaryMetrics = useMemo(() => {
    const activePatients = patients.filter((p) => p.ltfuStatus === 'Active');
    const cohortVl = calculateVlMetrics(activePatients);

    const uniqueClientsSeen = new Set(periodVisits.map((v) => v.patientId)).size;
    const vlSuppressedInPeriod = periodVlVisits.filter((v) => Number(v.vlResult) < 50).length;
    const vlUnsuppressedInPeriod = periodVlVisits.length - vlSuppressedInPeriod;
    const periodVlSuppressionRate =
      periodVlVisits.length > 0
        ? Math.round((vlSuppressedInPeriod / periodVlVisits.length) * 100)
        : 0;

    const completedCounselingInPeriod = tracks.filter(
      (t) => t.completed && isDateInPeriod(t.completionDate)
    ).length;
    const activeCounselingTracks = tracks.filter((t) => !t.completed).length;

    const otzPlusCount = activePatients.filter((p) => p.isOtzPlus).length;

    return {
      activeCohortCount: activePatients.length,
      totalPatientsCount: patients.length,
      visitsRecorded: periodVisits.length,
      uniqueClientsSeen,
      vlTestsDone: periodVlVisits.length,
      vlSuppressedInPeriod,
      vlUnsuppressedInPeriod,
      periodVlSuppressionRate,
      cohortVlCoverageRate: cohortVl.coverageRate,
      cohortVlSuppressionRate: cohortVl.suppressionRate,
      cohortVlPending: cohortVl.pending,
      missedCount: missedAndDefaulterRows.length,
      newEnrollments: periodEnrollments.length,
      completedCounselingInPeriod,
      activeCounselingTracks,
      otzPlusCount
    };
  }, [
    patients,
    periodVisits,
    periodVlVisits,
    tracks,
    missedAndDefaulterRows,
    periodEnrollments,
    periodMode,
    selectedMonth,
    startDate,
    endDate
  ]);

  // Export helpers
  const downloadCSV = (data: Record<string, any>[], filename: string, label?: string) => {
    if (isCustomRangeInvalid) {
      toast.error('Start date cannot be after end date.');
      return;
    }
    if (data.length === 0) {
      toast.warning(`No records found for ${label || filename} in ${periodLabel}.`);
      return;
    }

    const headers = Object.keys(data[0]);
    const csvContent = [
      headers.join(','),
      ...data.map((row) =>
        headers
          .map((header) => {
            const value = row[header] === null || row[header] === undefined ? '' : row[header];
            return `"${String(value).replace(/"/g, '""')}"`;
          })
          .join(',')
      )
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    const fullFilename = `${filename}_${periodFileSuffix}.csv`;
    link.setAttribute('href', url);
    link.setAttribute('download', fullFilename);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${fullFilename} (${data.length} rows).`);
  };

  const downloadExcel = (
    sheets: Array<{ name: string; data: Record<string, any>[] }>,
    filename: string,
    label?: string
  ) => {
    if (isCustomRangeInvalid) {
      toast.error('Start date cannot be after end date.');
      return;
    }
    const nonEmptySheets = sheets.filter((s) => s.data.length > 0);
    if (nonEmptySheets.length === 0) {
      toast.warning(`No records found for ${label || filename} in ${periodLabel}.`);
      return;
    }

    try {
      const wb = XLSX.utils.book_new();
      nonEmptySheets.forEach((sheet) => {
        const ws = XLSX.utils.json_to_sheet(sheet.data);
        ws['!cols'] = autoFitColumns(sheet.data);
        // Excel sheet names max 31 chars & no special chars
        const safeName = sheet.name.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Sheet';
        XLSX.utils.book_append_sheet(wb, ws, safeName);
      });

      const fullFilename = `${filename}_${periodFileSuffix}.xlsx`;
      XLSX.writeFile(wb, fullFilename);
      const totalRows = nonEmptySheets.reduce((sum, s) => sum + s.data.length, 0);
      toast.success(`Exported Excel workbook ${fullFilename} (${totalRows} rows).`);
    } catch (err) {
      console.error('Excel export error:', err);
      toast.error('Failed to generate Excel workbook. Please try again.');
    }
  };

  // Row builders for each report
  const buildVisitRows = () =>
    periodVisits.map((v) => {
      const patient = patientMap.get(v.patientId);
      return {
        Date: v.date,
        MH_NO: patient?.clinicNumber || 'N/A',
        PatientName: patient ? `${patient.firstName} ${patient.lastName}` : 'Unknown',
        Age: patient?.age ?? '',
        Gender: patient?.gender ?? '',
        VisitType: v.type,
        VLResult: v.vlResult !== undefined && v.vlResult !== null ? v.vlResult : '',
        Suppressed:
          v.vlResult !== undefined && v.vlResult !== null
            ? Number(v.vlResult) < 50
              ? 'Yes'
              : 'No'
            : '',
        NextAppointment: v.nextAppointmentDate || '',
        Notes: v.notes || ''
      };
    });

  const buildVLTestRows = () =>
    periodVlVisits.map((v) => {
      const patient = patientMap.get(v.patientId);
      const val = Number(v.vlResult);
      return {
        Date: v.date,
        MH_NO: patient?.clinicNumber || 'N/A',
        PatientName: patient ? `${patient.firstName} ${patient.lastName}` : 'Unknown',
        Age: patient?.age ?? '',
        Gender: patient?.gender ?? '',
        OTZCategory: patient?.isOtzPlus ? `OTZ Plus (${patient.otzPlusType || 'Enrolled'})` : 'Standard OTZ',
        VLResult: val,
        Suppressed: val < 50 ? 'Yes (<50)' : 'No (>=50)'
      };
    });

  const buildPeriodCounselingStatusRows = () => {
    const completedInPeriod = tracks.filter(
      (t) => t.completed && (periodMode === 'cumulative' || isDateInPeriod(t.completionDate))
    );
    const pendingTracks = tracks.filter((t) => !t.completed);

    return [
      ...completedInPeriod.map((t) => ({
        Period: periodLabel,
        Status: 'Completed',
        ClinicNumber: t.clinicNumber,
        Name: t.patientName,
        VLResult: t.vlResult,
        SessionsDone: 3,
        CompletionDate: t.completionDate || 'N/A'
      })),
      ...pendingTracks.map((t) => ({
        Period: periodLabel,
        Status: 'Pending',
        ClinicNumber: t.clinicNumber,
        Name: t.patientName,
        VLResult: t.vlResult,
        SessionsDone:
          (t.session1.status === 'Completed' ? 1 : 0) +
          (t.session2.status === 'Completed' ? 1 : 0) +
          (t.session3.status === 'Completed' ? 1 : 0),
        CompletionDate: 'In Progress'
      }))
    ];
  };

  const buildDetailedCounselingRows = () =>
    tracks.map((track) => ({
      ClinicNumber: track.clinicNumber,
      PatientName: track.patientName,
      VLResult: track.vlResult,
      StartDate: track.startDate,
      Session1_Status: track.session1.status,
      Session1_Date: track.session1.date || 'N/A',
      Session2_Status: track.session2.status,
      Session2_Date: track.session2.date || 'N/A',
      Session3_Status: track.session3.status,
      Session3_Date: track.session3.date || 'N/A',
      Completed: track.completed ? 'Yes' : 'No',
      CompletionDate: track.completionDate || 'N/A'
    }));

  const buildLTFURows = () => {
    const ninetyDaysAgo = subDays(new Date(), 90);
    return patients
      .filter((p) => {
        if (p.ltfuStatus === 'Transferred Out') return false;
        if (!p.lastVisitDate) return true;
        return isBefore(parseISO(p.lastVisitDate), ninetyDaysAgo);
      })
      .map((p) => ({
        ClinicNumber: p.clinicNumber,
        Name: `${p.firstName} ${p.lastName}`,
        Age: p.age,
        Gender: p.gender,
        Phone: p.phone || 'N/A',
        LastVisit: p.lastVisitDate || 'Never',
        NextAppointment: p.nextAppointmentDate || 'None',
        Status: p.ltfuStatus,
        LastOutreachDate: p.lastOutreachDate || 'Not Contacted',
        LastOutreachOutcome: p.lastOutreachOutcome || 'Pending'
      }));
  };

  const buildVLStatsRows = () =>
    patients.map((p) => ({
      ClinicNumber: p.clinicNumber,
      Name: `${p.firstName} ${p.lastName}`,
      Age: p.age,
      Gender: p.gender,
      ARTStatus: p.ltfuStatus,
      OTZCategory: p.isOtzPlus ? `OTZ Plus (${p.otzPlusType || 'Enrolled'})` : 'Standard OTZ',
      BaselineVL_Status:
        p.isBaselineNil || p.baselineVlStatus === 'Nil'
          ? 'Nil'
          : p.baselineVlResult !== undefined
          ? 'Recorded'
          : 'Not Recorded',
      BaselineVL_Result:
        p.isBaselineNil || p.baselineVlStatus === 'Nil'
          ? 'Nil'
          : p.baselineVlResult !== undefined
          ? p.baselineVlResult
          : 'N/A',
      BaselineVL_Date: p.baselineVlDate || 'N/A',
      LatestVLDate: p.lastVlDate || 'N/A',
      LatestVLResult: p.lastVlResult ?? p.viralLoadResult ?? 'N/A',
      Suppressed:
        getPatientVlStatus(p) === 'Suppressed'
          ? 'Yes'
          : getPatientVlStatus(p) === 'Unsuppressed'
          ? 'No'
          : 'Pending Test'
    }));

  const buildOTZPlusRows = () =>
    patients
      .filter((p) => p.isOtzPlus)
      .map((p) => ({
        ClinicNumber: p.clinicNumber,
        Name: `${p.firstName} ${p.lastName}`,
        Age: p.age,
        Gender: p.gender,
        OTZPlusType: p.otzPlusType || 'Enrolled',
        EDD: p.edd || 'N/A',
        ChildDOB: p.childDob || 'N/A',
        ChildFeedingMethod: p.childFeedingMethod || 'N/A',
        Phone: p.phone || 'N/A',
        EnrollmentDate: p.enrollmentDate,
        ARTStatus: p.ltfuStatus,
        BaselineVL:
          p.isBaselineNil || p.baselineVlStatus === 'Nil'
            ? 'Nil'
            : p.baselineVlResult !== undefined
            ? p.baselineVlResult
            : 'N/A',
        LatestRoutineVL: p.lastVlResult ?? p.viralLoadResult ?? 'Pending Test',
        Suppressed:
          getPatientVlStatus(p) === 'Suppressed'
            ? 'Yes'
            : getPatientVlStatus(p) === 'Unsuppressed'
            ? 'No'
            : 'Pending Test'
      }));

  const buildEnrollmentRows = () =>
    periodEnrollments.map((p) => ({
      ClinicNumber: p.clinicNumber,
      Name: `${p.firstName} ${p.lastName}`,
      EnrollmentDate: p.enrollmentDate,
      Age: p.age,
      Gender: p.gender,
      OTZCategory: p.isOtzPlus ? `OTZ Plus (${p.otzPlusType || 'Enrolled'})` : 'Standard OTZ',
      Phone: p.phone || 'N/A',
      Status: p.ltfuStatus
    }));

  const buildPeriodCounsellingVisitRows = () => {
    const counsellingVisits = visits
      .filter((v) => v.type === 'Counselling')
      .sort((a, b) => parseISO(a.date).getTime() - parseISO(b.date).getTime());

    const patientCounsellingMap = new Map<string, Visit[]>();
    counsellingVisits.forEach((v) => {
      const list = patientCounsellingMap.get(v.patientId) || [];
      list.push(v);
      patientCounsellingMap.set(v.patientId, list);
    });

    return Array.from(patientCounsellingMap.entries())
      .filter(([, pVisits]) =>
        periodMode === 'cumulative' ? true : pVisits.some((v) => isDateInPeriod(v.date))
      )
      .map(([patientId, pVisits]) => {
        const patient = patientMap.get(patientId);
        const firstVisit = pVisits[0];
        const thirdVisit = pVisits[2];
        const startedInPeriod = isDateInPeriod(firstVisit.date);
        const finishedInPeriod = Boolean(thirdVisit && isDateInPeriod(thirdVisit.date));

        let activity = 'Continuing';
        if (startedInPeriod) activity = 'Started';
        if (finishedInPeriod) activity = 'Completed';

        return {
          Period: periodLabel,
          ClinicNumber: patient?.clinicNumber || 'N/A',
          Name: patient ? `${patient.firstName} ${patient.lastName}` : 'Unknown',
          ActivityInPeriod: activity,
          TotalSessions: pVisits.length,
          StartDate: firstVisit.date,
          LastSessionDate: pVisits[pVisits.length - 1].date
        };
      });
  };

  // Master Multi-Sheet Monthly / Period Program Review Workbook
  const handleDownloadFullWorkbook = () => {
    const summaryRows = [
      { Indicator: 'Reporting Period', Value: periodLabel },
      { Indicator: 'Generated On', Value: format(new Date(), 'yyyy-MM-dd HH:mm') },
      { Indicator: 'Total Registered Clients', Value: summaryMetrics.totalPatientsCount },
      { Indicator: 'Active OTZ Clients', Value: summaryMetrics.activeCohortCount },
      { Indicator: 'Active OTZ Plus Clients', Value: summaryMetrics.otzPlusCount },
      { Indicator: 'New Enrollments in Period', Value: summaryMetrics.newEnrollments },
      { Indicator: 'Clinic Visits Recorded in Period', Value: summaryMetrics.visitsRecorded },
      { Indicator: 'Unique Clients Seen in Period', Value: summaryMetrics.uniqueClientsSeen },
      { Indicator: 'Viral Load Tests Done in Period', Value: summaryMetrics.vlTestsDone },
      { Indicator: 'VL Suppressed in Period (<50 c/mL)', Value: summaryMetrics.vlSuppressedInPeriod },
      { Indicator: 'VL Unsuppressed in Period (>=50 c/mL)', Value: summaryMetrics.vlUnsuppressedInPeriod },
      { Indicator: 'Period VL Suppression Rate (%)', Value: `${summaryMetrics.periodVlSuppressionRate}%` },
      { Indicator: 'Active Cohort VL Coverage (%)', Value: `${summaryMetrics.cohortVlCoverageRate}%` },
      { Indicator: 'Active Cohort VL Suppression (%)', Value: `${summaryMetrics.cohortVlSuppressionRate}%` },
      { Indicator: 'Active Cohort Pending VL Count', Value: summaryMetrics.cohortVlPending },
      { Indicator: 'Missed / Overdue Defaulters in Period', Value: summaryMetrics.missedCount },
      { Indicator: 'High VL Counseling Completed in Period', Value: summaryMetrics.completedCounselingInPeriod },
      { Indicator: 'Active High VL Counseling Tracks', Value: summaryMetrics.activeCounselingTracks }
    ];

    downloadExcel(
      [
        { name: 'Program Summary', data: summaryRows },
        { name: 'Clinic Visits', data: buildVisitRows() },
        { name: 'VL Tests', data: buildVLTestRows() },
        { name: 'Missed & Defaulters', data: missedAndDefaulterRows },
        { name: 'Counseling Tracker', data: buildDetailedCounselingRows() },
        { name: 'OTZ Plus Register', data: buildOTZPlusRows() },
        { name: 'Cohort VL Status', data: buildVLStatsRows() }
      ],
      'OTZ_Clinic_Program_Report',
      'Program Review Workbook'
    );
  };

  // Custom Export Builder
  const toggleField = (field: CustomExportField) => {
    setSelectedFields((prev) =>
      prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field]
    );
  };

  const buildCustomMasterRows = () => {
    const visitsByPatient = new Map<string, Visit[]>();
    periodVisits.forEach((v) => {
      const list = visitsByPatient.get(v.patientId) || [];
      list.push(v);
      visitsByPatient.set(v.patientId, list);
    });

    const apptsByPatient = new Map<string, Appointment[]>();
    appointments.forEach((a) => {
      if (periodMode !== 'cumulative' && !isDateInPeriod(a.date)) return;
      const list = apptsByPatient.get(a.patientId) || [];
      list.push(a);
      apptsByPatient.set(a.patientId, list);
    });

    const trackByPatient = new Map<string, CounselingTrack>();
    tracks.forEach((t) => {
      trackByPatient.set(t.patientId, t);
    });

    return patients.map((p) => {
      const row: Record<string, any> = {
        MH_NO: p.clinicNumber,
        PatientName: `${p.firstName} ${p.lastName}`
      };

      const pVisits = visitsByPatient.get(p.id || '') || [];
      const pAppts = apptsByPatient.get(p.id || '') || [];
      const pTrack = trackByPatient.get(p.id || '');

      if (selectedFields.includes('Patient Demographics')) {
        row.Age = p.age;
        row.Gender = p.gender;
        row.Phone = p.phone || '';
        row.Address = p.address || '';
        row.EnrollmentDate = p.enrollmentDate || '';
        row.OTZCategory = p.isOtzPlus ? `OTZ Plus (${p.otzPlusType || 'Enrolled'})` : 'Standard OTZ';
      }

      if (selectedFields.includes('LTFU Status')) {
        row.ARTStatus = p.ltfuStatus;
        row.LastVisitDate = p.lastVisitDate || 'Never';
        row.LastOutreachDate = p.lastOutreachDate || '';
        row.LastOutreachOutcome = p.lastOutreachOutcome || '';
      }

      if (selectedFields.includes('VL Results')) {
        row.BaselineVL =
          p.isBaselineNil || p.baselineVlStatus === 'Nil'
            ? 'Nil'
            : p.baselineVlResult !== undefined
            ? p.baselineVlResult
            : '';
        row.LatestVLResult = p.lastVlResult ?? p.viralLoadResult ?? '';
        row.LatestVLDate = p.lastVlDate || '';
        row.VLStatus = getPatientVlStatus(p);
      }

      if (selectedFields.includes('Visit History')) {
        row.VisitsInPeriod = pVisits.length;
        row.VisitDatesInPeriod = pVisits.map((v) => `${v.date} (${v.type})`).join('; ');
      }

      if (selectedFields.includes('Drug Pickups')) {
        const pickups = pVisits.filter(
          (v) =>
            v.type === 'Drug Pickup (Client)' ||
            v.type === 'Drug Pickup (Proxy)' ||
            v.type === 'Drug Pickup & VL Test'
        );
        row.DrugPickupsInPeriod = pickups.length;
        row.LastDrugPickupInPeriod = pickups.length ? pickups[0].date : '';
      }

      if (selectedFields.includes('Appointments')) {
        row.NextAppointmentDate = p.nextAppointmentDate || '';
        row.AppointmentsInPeriod = pAppts.length;
        row.MissedAppointmentsInPeriod = pAppts.filter(
          (a) => a.status === 'Missed' || (a.status === 'Pending' && safeDateStr(a.date) < todayStr)
        ).length;
      }

      if (selectedFields.includes('Clinical Notes')) {
        row.ClinicalNotesInPeriod = pVisits
          .map((v) => (v.notes ? `${v.date}: ${v.notes}` : ''))
          .filter(Boolean)
          .join(' | ');
      }

      if (selectedFields.includes('Counseling Records')) {
        row.CounselingStatus = pTrack
          ? pTrack.completed
            ? `Completed (${pTrack.completionDate || 'Yes'})`
            : 'In Progress'
          : 'None';
        row.CounselingSessionsDone = pTrack
          ? (pTrack.session1.status === 'Completed' ? 1 : 0) +
            (pTrack.session2.status === 'Completed' ? 1 : 0) +
            (pTrack.session3.status === 'Completed' ? 1 : 0)
          : 0;
      }

      return row;
    });
  };

  const handleCustomExport = (formatType: 'csv' | 'xlsx') => {
    if (selectedFields.length === 0) {
      toast.warning('Select at least one data section to include in your custom export.');
      return;
    }

    const masterRows = buildCustomMasterRows();
    if (formatType === 'csv') {
      downloadCSV(masterRows, 'OTZ_Custom_Export', 'Custom Export');
      return;
    }

    const sheets: Array<{ name: string; data: Record<string, any>[] }> = [
      { name: 'Custom Roster', data: masterRows }
    ];

    if (selectedFields.includes('Visit History')) {
      sheets.push({ name: 'Visit History', data: buildVisitRows() });
    }
    if (selectedFields.includes('VL Results')) {
      sheets.push({ name: 'VL Tests', data: buildVLTestRows() });
    }
    if (selectedFields.includes('Appointments')) {
      const apptRows = appointments
        .filter((a) => periodMode === 'cumulative' || isDateInPeriod(a.date))
        .map((a) => ({
          Date: a.date,
          MH_NO: a.clinicNumber,
          PatientName: a.patientName,
          Phone: a.phone || '',
          Type: a.type,
          Status: a.status,
          OutreachDate: a.lastOutreachDate || '',
          OutreachOutcome: a.lastOutreachOutcome || ''
        }));
      if (apptRows.length) sheets.push({ name: 'Appointments', data: apptRows });
    }
    if (selectedFields.includes('Counseling Records')) {
      const trackRows = buildDetailedCounselingRows();
      if (trackRows.length) sheets.push({ name: 'Counseling Tracker', data: trackRows });
    }

    downloadExcel(sheets, 'OTZ_Custom_Export', 'Custom Export');
  };

  const reports = [
    {
      title: 'Clinic Visit Report',
      description: 'All patient clinic visits filtered strictly by visit date for the selected period.',
      icon: FileText,
      color: 'text-indigo-600 dark:text-indigo-400',
      bg: 'bg-indigo-50 dark:bg-indigo-950/50',
      count: periodVisits.length,
      buildRows: buildVisitRows,
      filename: 'Clinic_Visits',
      sheetName: 'Clinic Visits'
    },
    {
      title: 'Missed Appointments & Defaulters',
      description: 'Overdue pending/missed appointments and 90+ day defaulters with outreach call outcomes.',
      icon: PhoneCall,
      color: 'text-rose-600 dark:text-rose-400',
      bg: 'bg-rose-50 dark:bg-rose-950/50',
      count: missedAndDefaulterRows.length,
      buildRows: () => missedAndDefaulterRows,
      filename: 'Missed_Appointments_Defaulters',
      sheetName: 'Missed & Defaulters'
    },
    {
      title: 'Viral Load Test Report',
      description: 'Clients who recorded a Viral Load result during the selected reporting period.',
      icon: FlaskConical,
      color: 'text-purple-600 dark:text-purple-400',
      bg: 'bg-purple-50 dark:bg-purple-950/50',
      count: periodVlVisits.length,
      buildRows: buildVLTestRows,
      filename: 'VL_Tests',
      sheetName: 'VL Tests'
    },
    {
      title: 'Period Counseling Status',
      description: 'Summary of unsuppressed clients who completed or remain pending in their 3-session EAC cycle.',
      icon: Calendar,
      color: 'text-amber-600 dark:text-amber-400',
      bg: 'bg-amber-50 dark:bg-amber-950/50',
      count: summaryMetrics.completedCounselingInPeriod + summaryMetrics.activeCounselingTracks,
      buildRows: buildPeriodCounselingStatusRows,
      filename: 'Counseling_Status',
      sheetName: 'Counseling Status'
    },
    {
      title: 'Detailed Counseling Tracker',
      description: 'Full 3-session EAC history of all high-VL clients with session statuses and completion dates.',
      icon: Activity,
      color: 'text-emerald-600 dark:text-emerald-400',
      bg: 'bg-emerald-50 dark:bg-emerald-950/50',
      count: tracks.length,
      buildRows: buildDetailedCounselingRows,
      filename: 'Detailed_Counseling_Tracker',
      sheetName: 'Counseling Tracker'
    },
    {
      title: 'Counselling Visit Activity',
      description: 'Track clients who started, continued, or finished EAC counselling sessions in the period.',
      icon: Calendar,
      color: 'text-sky-600 dark:text-sky-400',
      bg: 'bg-sky-50 dark:bg-sky-950/50',
      count: buildPeriodCounsellingVisitRows().length,
      buildRows: buildPeriodCounsellingVisitRows,
      filename: 'Counselling_Activity',
      sheetName: 'Counselling Activity'
    },
    {
      title: 'LTFU Tracking List (90+ Days)',
      description: 'Active clients with no recorded clinic visit for more than 90 days.',
      icon: AlertCircle,
      color: 'text-rose-600 dark:text-rose-400',
      bg: 'bg-rose-50 dark:bg-rose-950/50',
      count: buildLTFURows().length,
      buildRows: buildLTFURows,
      filename: 'LTFU_Tracking_List',
      sheetName: 'LTFU List'
    },
    {
      title: 'Viral Load Cohort Statistics',
      description: 'Full cohort breakdown with baseline VL, latest routine VL, and suppression status.',
      icon: Activity,
      color: 'text-emerald-600 dark:text-emerald-400',
      bg: 'bg-emerald-50 dark:bg-emerald-950/50',
      count: patients.length,
      buildRows: buildVLStatsRows,
      filename: 'Viral_Load_Statistics',
      sheetName: 'VL Cohort Stats'
    },
    {
      title: 'OTZ Plus Register',
      description: 'Dedicated register of pregnant adolescents and mothers with child, EDD, and feeding practice.',
      icon: Heart,
      color: 'text-fuchsia-600 dark:text-fuchsia-400',
      bg: 'bg-fuchsia-50 dark:bg-fuchsia-950/50',
      count: patients.filter((p) => p.isOtzPlus).length,
      buildRows: buildOTZPlusRows,
      filename: 'OTZ_Plus_Register',
      sheetName: 'OTZ Plus'
    },
    {
      title: 'Patient Enrollment Summary',
      description: 'New OTZ club enrollments and demographics for the selected reporting period.',
      icon: Users,
      color: 'text-amber-600 dark:text-amber-400',
      bg: 'bg-amber-50 dark:bg-amber-950/50',
      count: periodEnrollments.length,
      buildRows: buildEnrollmentRows,
      filename: 'Patient_Enrollments',
      sheetName: 'Enrollments'
    }
  ];

  return (
    <div className="space-y-6">
      {/* Header & Period Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Reports & Program Exports
          </h1>
          <p className="text-slate-500 dark:text-slate-400">
            Monthly program summaries, custom date range filters, and expanded Excel / CSV workbooks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 print:hidden">
          {/* Period Mode Segmented Control */}
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 shadow-2xs">
            {(
              [
                { id: 'monthly', label: 'Monthly' },
                { id: 'custom', label: 'Custom Range' },
                { id: 'cumulative', label: 'Cumulative' }
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setPeriodMode(mode.id)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer',
                  periodMode === mode.id
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                )}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {periodMode === 'monthly' && (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 shadow-2xs">
              <Calendar className="h-4 w-4 text-slate-400" />
              <select
                className="bg-transparent border-none text-sm font-medium text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer pr-2"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
              >
                {monthOptions.map((opt) => (
                  <option key={opt.value} value={opt.value} className="dark:bg-slate-900">
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {periodMode === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 shadow-2xs">
              <label className="text-xs font-medium text-slate-500 dark:text-slate-400">From</label>
              <input
                type="date"
                value={startDate}
                max={todayStr}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs font-medium text-slate-800 dark:text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              <label className="text-xs font-medium text-slate-500 dark:text-slate-400">To</label>
              <input
                type="date"
                value={endDate}
                max={todayStr}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs font-medium text-slate-800 dark:text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}
        </div>
      </div>

      {isCustomRangeInvalid && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm font-medium text-rose-700 dark:text-rose-300">
          Start date cannot be later than end date. Please adjust your custom date range.
        </div>
      )}

      {/* Monthly / Period Performance Summary Card */}
      <Card className="border-indigo-100 dark:border-indigo-900/50">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Program Review Summary
            </p>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
              {periodLabel}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button
              size="sm"
              className="gap-2"
              onClick={handleDownloadFullWorkbook}
              disabled={isCustomRangeInvalid}
            >
              <FileSpreadsheet className="h-4 w-4" />
              Download Excel Workbook (.xlsx)
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="gap-2"
              onClick={() => window.print()}
            >
              <Printer className="h-4 w-4" />
              Print / Save PDF
            </Button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 border border-slate-100 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Visits Recorded</p>
            <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
              {summaryMetrics.visitsRecorded}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {summaryMetrics.uniqueClientsSeen} unique clients
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 border border-slate-100 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">VL Tests Done</p>
            <p className="mt-1 text-2xl font-bold text-purple-600 dark:text-purple-400">
              {summaryMetrics.vlTestsDone}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {summaryMetrics.vlSuppressedInPeriod} suppressed ({summaryMetrics.periodVlSuppressionRate}%)
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 border border-slate-100 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Cohort VL Suppression</p>
            <p className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {summaryMetrics.cohortVlSuppressionRate}%
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {summaryMetrics.cohortVlCoverageRate}% coverage ({summaryMetrics.cohortVlPending} pending)
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 border border-slate-100 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Missed / Overdue</p>
            <p className="mt-1 text-2xl font-bold text-rose-600 dark:text-rose-400">
              {summaryMetrics.missedCount}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Defaulters in period
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 border border-slate-100 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">New Enrollments</p>
            <p className="mt-1 text-2xl font-bold text-indigo-600 dark:text-indigo-400">
              {summaryMetrics.newEnrollments}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {summaryMetrics.activeCohortCount} active total
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 border border-slate-100 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">High VL Counseling</p>
            <p className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400">
              {summaryMetrics.activeCounselingTracks}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {summaryMetrics.completedCounselingInPeriod} completed in period
            </p>
          </div>
        </div>
      </Card>

      {/* Individual Report Cards */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 print:hidden">
        {reports.map((report) => {
          const Icon = report.icon;
          return (
            <Card key={report.title} className="group transition-all hover:shadow-md">
              <div className="flex items-start gap-4">
                <div className={cn('rounded-xl p-3 shrink-0', report.bg)}>
                  <Icon className={cn('h-6 w-6', report.color)} />
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                      {report.title}
                    </h3>
                    <span className="shrink-0 rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {report.count} {report.count === 1 ? 'row' : 'rows'}
                    </span>
                  </div>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {report.description}
                  </p>
                </div>
              </div>
              <div className="mt-5 flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3.5">
                <span className="text-xs text-slate-400 dark:text-slate-500">{periodLabel}</span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isCustomRangeInvalid}
                    className="gap-1.5 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400"
                    onClick={() => downloadCSV(report.buildRows(), report.filename, report.title)}
                  >
                    <Download className="h-3.5 w-3.5" />
                    CSV
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isCustomRangeInvalid}
                    className="gap-1.5 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                    onClick={() =>
                      downloadExcel(
                        [{ name: report.sheetName, data: report.buildRows() }],
                        report.filename,
                        report.title
                      )
                    }
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    Excel
                  </Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Custom Field Export Builder */}
      <Card className="print:hidden">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-white">Custom Export Builder</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Choose the exact clinical data sections to include for <span className="font-medium text-slate-700 dark:text-slate-300">{periodLabel}</span>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 text-xs"
              onClick={() => setSelectedFields([...CUSTOM_EXPORT_FIELDS])}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              Select All
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 text-xs"
              onClick={() => setSelectedFields([])}
            >
              <Square className="h-3.5 w-3.5" />
              Clear
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {CUSTOM_EXPORT_FIELDS.map((field) => {
            const isChecked = selectedFields.includes(field);
            return (
              <label
                key={field}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg border p-3 transition-colors cursor-pointer',
                  isChecked
                    ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/50 dark:bg-indigo-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                )}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggleField(field)}
                  className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200">{field}</span>
              </label>
            );
          })}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {selectedFields.length} of {CUSTOM_EXPORT_FIELDS.length} sections selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="md"
              className="gap-2"
              disabled={isCustomRangeInvalid || selectedFields.length === 0}
              onClick={() => handleCustomExport('csv')}
            >
              <Download className="h-4 w-4" />
              Export Custom CSV
            </Button>
            <Button
              size="md"
              className="gap-2"
              disabled={isCustomRangeInvalid || selectedFields.length === 0}
              onClick={() => handleCustomExport('xlsx')}
            >
              <FileSpreadsheet className="h-4 w-4" />
              Export Custom Excel (.xlsx)
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
