/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Card } from '@/src/components/ui/Card';
import { Button } from '@/src/components/ui/Button';
import { Appointment, Patient, Visit } from '@/src/types';
import { cn } from '@/src/utils';
import { logOutreachCall, extractReadableFirestoreError } from '@/src/services/firestoreService';
import { useSettings } from '@/src/contexts/SettingsContext';
import { useToast } from '@/src/contexts/ToastContext';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  CheckCircle2,
  XCircle,
  Phone,
  MessageSquare,
  Plus,
  Search,
  UserCheck,
  PhoneCall,
  AlertTriangle,
  Download,
  Loader2,
  FileText,
} from 'lucide-react';
import { useState, useMemo, useEffect } from 'react';
import {
  format,
  parseISO,
  startOfMonth,
  endOfMonth,
  isWithinInterval,
  differenceInCalendarDays,
  isValid,
} from 'date-fns';

interface AppointmentCalendarProps {
  appointments: Appointment[];
  visits?: Visit[];
  patients?: Patient[];
  initialTab?: 'schedule' | 'call-list';
  onUpdateStatus: (id: string, status: string) => Promise<void>;
  onOpenVisit?: (patient: Patient, appointmentId?: string) => void;
  onSelectPatient?: (patient: Patient) => void;
}

interface DefaulterEntry {
  key: string;
  appointmentId?: string;
  patientId: string;
  patientName: string;
  clinicNumber: string;
  phone?: string;
  missedDate: string;
  daysOverdue: number;
  sourceLabel: string;
  lastOutreachOutcome?: string;
  lastOutreachDate?: string;
  lastOutreachNotes?: string;
  patient?: Patient;
}

const OUTREACH_OUTCOMES = [
  'Reached - Promised to Attend',
  'Reached - Rescheduled',
  'No Answer',
  'Phone Switched Off / Unreachable',
  'Wrong Number',
  'Transferred / Relocated',
  'Home Visit Needed',
];

export function AppointmentCalendar({
  appointments,
  visits = [],
  patients = [],
  initialTab = 'schedule',
  onUpdateStatus,
  onOpenVisit,
  onSelectPatient,
}: AppointmentCalendarProps) {
  const { maskText } = useSettings();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<'schedule' | 'call-list'>(initialTab);
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [statusFilter, setStatusFilter] = useState<'All' | 'Pending' | 'Completed' | 'Missed'>('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Defaulter call list state
  const [riskFilter, setRiskFilter] = useState<'all' | '1-7' | '8-28' | '29+'>('all');
  const [callSearch, setCallSearch] = useState('');
  const [openLogKey, setOpenLogKey] = useState<string | null>(null);
  const [logOutcome, setLogOutcome] = useState(OUTREACH_OUTCOMES[0]);
  const [logRescheduleDate, setLogRescheduleDate] = useState('');
  const [logNotes, setLogNotes] = useState('');
  const [isSavingCall, setIsSavingCall] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  // 1. Appointments scheduled for this calendar month
  const monthlyAppointments = useMemo(() => {
    return appointments.filter((a) => {
      try {
        const date = parseISO(a.date);
        return isValid(date) && isWithinInterval(date, { start: monthStart, end: monthEnd });
      } catch {
        return false;
      }
    });
  }, [appointments, monthStart, monthEnd]);

  // 2. Actual physical visits opened/recorded during this calendar month
  const monthlyVisits = useMemo(() => {
    return visits.filter((v) => {
      try {
        const date = parseISO(v.date);
        return isValid(date) && isWithinInterval(date, { start: monthStart, end: monthEnd });
      } catch {
        return false;
      }
    });
  }, [visits, monthStart, monthEnd]);

  // 3. Unique client IDs who actually visited the clinic this month
  const uniqueClientsVisitedThisMonth = useMemo(() => {
    const visitedPatientIds = new Set<string>();

    monthlyVisits.forEach((v) => {
      if (v.patientId) visitedPatientIds.add(v.patientId);
    });

    monthlyAppointments.forEach((a) => {
      if (a.status === 'Completed' && a.patientId) {
        visitedPatientIds.add(a.patientId);
      }
    });

    return visitedPatientIds.size;
  }, [monthlyVisits, monthlyAppointments]);

  const pendingCount = monthlyAppointments.filter((a) => a.status === 'Pending').length;
  const completedCount = monthlyAppointments.filter((a) => a.status === 'Completed').length;
  const missedCount = monthlyAppointments.filter((a) => a.status === 'Missed').length;
  const totalCount = monthlyAppointments.length;

  // Build unified Missed Appointment & Defaulter Call List (across all dates)
  const defaulterCallList = useMemo<DefaulterEntry[]>(() => {
    const today = new Date();
    const byPatient = new Map<string, DefaulterEntry>();

    // Helper: check if patient already has a newer future Pending appointment scheduled
    const hasFuturePendingAppt = (patientId: string) =>
      appointments.some((a) => a.patientId === patientId && a.status === 'Pending' && a.date > todayStr);

    // A. Overdue Pending appointments (< today) & Missed appointments without newer visit
    appointments.forEach((appt) => {
      if (!appt.date) return;
      const isOverduePending = appt.status === 'Pending' && appt.date < todayStr;
      const isMarkedMissed = appt.status === 'Missed';
      if (!isOverduePending && !isMarkedMissed) return;

      const matchedPatient = patients.find(
        (p) => p.id === appt.patientId || (appt.clinicNumber && p.clinicNumber === appt.clinicNumber)
      );

      // Skip inactive clients (Dead, Transferred Out, Graduated)
      if (
        matchedPatient &&
        ['Dead', 'Transferred Out', 'Graduated'].includes(matchedPatient.ltfuStatus)
      ) {
        return;
      }

      // Skip if client already visited on or after the missed appointment date
      if (matchedPatient?.lastVisitDate && matchedPatient.lastVisitDate >= appt.date) {
        return;
      }

      // If marked Missed and already rescheduled to a future date, keep them out of urgent missed unless overdue
      if (isMarkedMissed && hasFuturePendingAppt(appt.patientId)) {
        return;
      }

      const parsed = parseISO(appt.date);
      const daysOverdue = isValid(parsed) ? Math.max(1, differenceInCalendarDays(today, parsed)) : 1;
      const key = matchedPatient?.id || appt.patientId || appt.id;

      const existing = byPatient.get(key);
      if (!existing || daysOverdue > existing.daysOverdue) {
        byPatient.set(key, {
          key,
          appointmentId: appt.id,
          patientId: matchedPatient?.id || appt.patientId,
          patientName: matchedPatient
            ? `${matchedPatient.firstName} ${matchedPatient.lastName}`
            : appt.patientName,
          clinicNumber: matchedPatient?.clinicNumber || appt.clinicNumber,
          phone: matchedPatient?.phone || appt.phone,
          missedDate: appt.date,
          daysOverdue,
          sourceLabel: isOverduePending ? 'Overdue Appointment' : 'Missed Appointment',
          lastOutreachOutcome: appt.lastOutreachOutcome || matchedPatient?.lastOutreachOutcome,
          lastOutreachDate: appt.lastOutreachDate || matchedPatient?.lastOutreachDate,
          lastOutreachNotes: appt.lastOutreachNotes || matchedPatient?.lastOutreachNotes,
          patient: matchedPatient,
        });
      }
    });

    // B. Active clients with no clinic visit in 90+ days (LTFU risk) not already in list
    patients.forEach((p) => {
      if (p.ltfuStatus !== 'Active' && p.ltfuStatus !== 'LTFU') return;
      if (byPatient.has(p.id)) return;
      if (hasFuturePendingAppt(p.id)) return;

      const referenceDate = p.nextAppointmentDate || p.lastVisitDate;
      if (!referenceDate) return;
      const parsed = parseISO(referenceDate);
      if (!isValid(parsed)) return;

      const daysSince = differenceInCalendarDays(today, parsed);
      const isOverdueByNextAppt = Boolean(p.nextAppointmentDate && p.nextAppointmentDate < todayStr);
      const isNoVisit90Days = !p.nextAppointmentDate && daysSince >= 90;

      if (isOverdueByNextAppt || isNoVisit90Days) {
        byPatient.set(p.id, {
          key: p.id,
          patientId: p.id,
          patientName: `${p.firstName} ${p.lastName}`,
          clinicNumber: p.clinicNumber,
          phone: p.phone,
          missedDate: referenceDate,
          daysOverdue: Math.max(1, daysSince),
          sourceLabel: isOverdueByNextAppt ? 'Overdue Next Appt' : 'No Visit 90+ Days',
          lastOutreachOutcome: p.lastOutreachOutcome,
          lastOutreachDate: p.lastOutreachDate,
          lastOutreachNotes: p.lastOutreachNotes,
          patient: p,
        });
      }
    });

    return Array.from(byPatient.values()).sort((a, b) => b.daysOverdue - a.daysOverdue);
  }, [appointments, patients, todayStr]);

  const riskCounts = useMemo(() => {
    return {
      all: defaulterCallList.length,
      early: defaulterCallList.filter((d) => d.daysOverdue >= 1 && d.daysOverdue <= 7).length,
      mid: defaulterCallList.filter((d) => d.daysOverdue >= 8 && d.daysOverdue <= 28).length,
      high: defaulterCallList.filter((d) => d.daysOverdue >= 29).length,
    };
  }, [defaulterCallList]);

  const filteredCallList = useMemo(() => {
    return defaulterCallList.filter((item) => {
      if (riskFilter === '1-7' && !(item.daysOverdue >= 1 && item.daysOverdue <= 7)) return false;
      if (riskFilter === '8-28' && !(item.daysOverdue >= 8 && item.daysOverdue <= 28)) return false;
      if (riskFilter === '29+' && item.daysOverdue < 29) return false;

      if (callSearch.trim()) {
        const q = callSearch.toLowerCase();
        return (
          item.patientName.toLowerCase().includes(q) ||
          item.clinicNumber.toLowerCase().includes(q) ||
          (item.phone && item.phone.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [defaulterCallList, riskFilter, callSearch]);

  // Prioritize Pending appointments at the very top, sorted chronologically (earliest first)
  const sortedAndFilteredAppointments = useMemo(() => {
    const sorted = [...monthlyAppointments].sort((a, b) => {
      if (a.status === 'Pending' && b.status !== 'Pending') return -1;
      if (a.status !== 'Pending' && b.status === 'Pending') return 1;

      if (a.status === 'Pending' && b.status === 'Pending') {
        return new Date(a.date).getTime() - new Date(b.date).getTime();
      }

      return new Date(b.date).getTime() - new Date(a.date).getTime();
    });

    return sorted.filter((a) => {
      const matchesStatus = statusFilter === 'All' ? true : a.status === statusFilter;
      const matchesSearch =
        searchQuery === '' ||
        (a.patientName && a.patientName.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (a.clinicNumber && a.clinicNumber.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (a.phone && a.phone.includes(searchQuery));
      return matchesStatus && matchesSearch;
    });
  }, [monthlyAppointments, statusFilter, searchQuery]);

  const handlePrevMonth = () => {
    setCurrentMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const openCallLogger = (entry: DefaulterEntry) => {
    if (openLogKey === entry.key) {
      setOpenLogKey(null);
      return;
    }
    setOpenLogKey(entry.key);
    setLogOutcome(entry.lastOutreachOutcome || OUTREACH_OUTCOMES[0]);
    setLogRescheduleDate('');
    setLogNotes(entry.lastOutreachNotes || '');
  };

  const handleSaveCallOutcome = async (entry: DefaulterEntry) => {
    if (isSavingCall) return;
    setIsSavingCall(true);
    try {
      await logOutreachCall({
        patientId: entry.patientId,
        patientName: entry.patientName,
        appointmentId: entry.appointmentId,
        outcome: logOutcome,
        notes: logNotes,
        rescheduleDate: logRescheduleDate || undefined,
        clinicNumber: entry.clinicNumber,
        phone: entry.phone,
      });
      toast.success(
        `Logged "${logOutcome}" for ${entry.patientName}${
          logRescheduleDate ? ` (rescheduled to ${logRescheduleDate})` : ''
        }.`,
        'Follow-Up Call Saved'
      );
      setOpenLogKey(null);
      setLogRescheduleDate('');
      setLogNotes('');
    } catch (error) {
      toast.error(
        extractReadableFirestoreError(error, 'Could not save follow-up call outcome.'),
        'Call Log Error'
      );
    } finally {
      setIsSavingCall(false);
    }
  };

  const handleExportCallListCsv = () => {
    if (filteredCallList.length === 0) {
      toast.warning('No missed appointments or defaulters to export for this filter.');
      return;
    }
    const headers = [
      'MH_NO',
      'ClientName',
      'Phone',
      'MissedOrLastDate',
      'DaysOverdue',
      'RiskTier',
      'Reason',
      'LastCallOutcome',
      'LastCallDate',
      'Notes',
    ];
    const rows = filteredCallList.map((d) => [
      d.clinicNumber,
      d.patientName,
      d.phone || 'N/A',
      d.missedDate,
      d.daysOverdue,
      d.daysOverdue >= 29 ? 'High Risk (29+ days)' : d.daysOverdue >= 8 ? 'Moderate (8-28 days)' : 'Early Missed (1-7 days)',
      d.sourceLabel,
      d.lastOutreachOutcome || 'Not Called',
      d.lastOutreachDate || 'N/A',
      d.lastOutreachNotes || '',
    ]);

    const csv = [
      headers.join(','),
      ...rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')),
    ].join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Missed_Defaulter_Call_List_${todayStr}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredCallList.length} client${filteredCallList.length === 1 ? '' : 's'} to CSV.`);
  };

  const buildPatientFallback = (entry: {
    patientId: string;
    clinicNumber: string;
    patientName: string;
    date: string;
    phone?: string;
    patient?: Patient;
  }): Patient => {
    if (entry.patient) return entry.patient;
    const matched = patients.find(
      (p) => p.id === entry.patientId || (entry.clinicNumber && p.clinicNumber === entry.clinicNumber)
    );
    if (matched) return matched;
    return {
      id: entry.patientId,
      clinicNumber: entry.clinicNumber,
      firstName: entry.patientName.split(' ')[0] || entry.patientName,
      lastName: entry.patientName.split(' ').slice(1).join(' ') || '',
      age: 0,
      gender: 'Female',
      enrollmentDate: entry.date,
      ltfuStatus: 'Active',
      phone: entry.phone,
    };
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Appointments &amp; Follow-Up
          </h1>
          <p className="text-slate-500 dark:text-slate-400">
            Track upcoming visits and follow up missed appointments &amp; defaulters.
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {/* Top View Switcher */}
          <div className="flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('schedule')}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap',
                activeTab === 'schedule'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              )}
            >
              <CalendarIcon className="h-3.5 w-3.5" />
              <span>Monthly Schedule</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('call-list')}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap',
                activeTab === 'call-list'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              )}
            >
              <PhoneCall className="h-3.5 w-3.5 text-rose-500" />
              <span>Missed &amp; Defaulter Call List</span>
              {defaulterCallList.length > 0 && (
                <span className="rounded-full bg-rose-100 dark:bg-rose-900/50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                  {defaulterCallList.length}
                </span>
              )}
            </button>
          </div>

          {activeTab === 'schedule' && (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" className="h-10 w-10 p-0 dark:text-slate-300" onClick={handlePrevMonth}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-sm font-semibold text-slate-900 dark:text-white min-w-[120px] text-center">
                {format(currentMonth, 'MMMM yyyy')}
              </span>
              <Button variant="outline" size="sm" className="h-10 w-10 p-0 dark:text-slate-300" onClick={handleNextMonth}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </div>

      {activeTab === 'call-list' ? (
        <div className="space-y-6">
          {/* Risk Summary Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Card
              onClick={() => setRiskFilter('all')}
              className={cn(
                'p-4 cursor-pointer transition-all',
                riskFilter === 'all' && 'ring-2 ring-indigo-500'
              )}
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total To Follow Up</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{riskCounts.all}</p>
              <p className="text-[11px] text-slate-400 mt-1">All overdue &amp; missed clients</p>
            </Card>
            <Card
              onClick={() => setRiskFilter('1-7')}
              className={cn(
                'p-4 cursor-pointer transition-all',
                riskFilter === '1-7' && 'ring-2 ring-amber-500'
              )}
            >
              <p className="text-xs font-medium text-amber-600 dark:text-amber-400">1–7 Days Missed</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{riskCounts.early}</p>
              <p className="text-[11px] text-slate-400 mt-1">Quick reminder call</p>
            </Card>
            <Card
              onClick={() => setRiskFilter('8-28')}
              className={cn(
                'p-4 cursor-pointer transition-all',
                riskFilter === '8-28' && 'ring-2 ring-orange-500'
              )}
            >
              <p className="text-xs font-medium text-orange-600 dark:text-orange-400">8–28 Days Missed</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{riskCounts.mid}</p>
              <p className="text-[11px] text-slate-400 mt-1">Priority defaulter tracking</p>
            </Card>
            <Card
              onClick={() => setRiskFilter('29+')}
              className={cn(
                'p-4 cursor-pointer transition-all',
                riskFilter === '29+' && 'ring-2 ring-rose-500'
              )}
            >
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">29+ Days (LTFU Risk)</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{riskCounts.high}</p>
              <p className="text-[11px] text-slate-400 mt-1">Urgent outreach / home visit</p>
            </Card>
          </div>

          {/* Call List Table / Cards */}
          <Card>
            <div className="mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search call list by name, MH No, or phone..."
                  value={callSearch}
                  onChange={(e) => setCallSearch(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportCallListCsv}
                className="gap-2 whitespace-nowrap self-start sm:self-auto"
              >
                <Download className="h-4 w-4" />
                Export Call List CSV
              </Button>
            </div>

            {filteredCallList.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-center">
                <CheckCircle2 className="mb-3 h-10 w-10 text-emerald-500" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  No missed appointments or defaulters in this view
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  All active clients matching this filter are up to date with their visits.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredCallList.map((entry) => {
                  const isLogging = openLogKey === entry.key;
                  const severityClass =
                    entry.daysOverdue >= 29
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                      : entry.daysOverdue >= 8
                      ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300 border-orange-200 dark:border-orange-800'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border-amber-200 dark:border-amber-800';

                  return (
                    <div
                      key={entry.key}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 transition-colors hover:border-slate-300 dark:hover:border-slate-700"
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="flex items-start gap-3.5 min-w-0">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400">
                            <AlertTriangle className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                onClick={() => {
                                  if (onSelectPatient && entry.patient) onSelectPatient(entry.patient);
                                }}
                                className={cn(
                                  'text-sm font-bold text-slate-900 dark:text-white text-left',
                                  onSelectPatient && entry.patient && 'hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline cursor-pointer'
                                )}
                              >
                                {maskText(entry.patientName, 'name')}
                              </button>
                              <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                {maskText(entry.clinicNumber, 'id')}
                              </span>
                              <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold', severityClass)}>
                                <Clock className="h-3 w-3" />
                                {entry.daysOverdue} day{entry.daysOverdue === 1 ? '' : 's'} overdue
                              </span>
                              <span className="text-[11px] text-slate-400">{entry.sourceLabel}</span>
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                              <span>
                                Missed / Ref Date: <strong className="text-slate-700 dark:text-slate-300">{entry.missedDate}</strong>
                              </span>
                              {entry.phone ? (
                                <span className="inline-flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 font-semibold">
                                  <Phone className="h-3 w-3" />
                                  {maskText(entry.phone, 'phone')}
                                  <a
                                    href={`tel:${entry.phone}`}
                                    className="rounded-md bg-emerald-50 dark:bg-emerald-900/30 px-1.5 py-0.5 text-[11px] text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                                    title="Call client"
                                  >
                                    Call
                                  </a>
                                  <a
                                    href={`sms:${entry.phone}`}
                                    className="rounded-md bg-indigo-50 dark:bg-indigo-900/30 px-1.5 py-0.5 text-[11px] text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100"
                                    title="Send SMS"
                                  >
                                    SMS
                                  </a>
                                </span>
                              ) : (
                                <span className="text-slate-400">No phone on file</span>
                              )}
                            </div>

                            {entry.lastOutreachOutcome && (
                              <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700 px-2.5 py-1 text-[11px] text-slate-600 dark:text-slate-300">
                                <FileText className="h-3 w-3 text-indigo-500 shrink-0" />
                                <span>
                                  Last call ({entry.lastOutreachDate || 'Recent'}): <strong>{entry.lastOutreachOutcome}</strong>
                                  {entry.lastOutreachNotes ? ` — ${entry.lastOutreachNotes}` : ''}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openCallLogger(entry)}
                            className="gap-1.5 text-xs whitespace-nowrap"
                          >
                            <PhoneCall className="h-3.5 w-3.5" />
                            {isLogging ? 'Close Log' : 'Log Call'}
                          </Button>
                          {onOpenVisit && (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() =>
                                onOpenVisit(
                                  buildPatientFallback({
                                    patientId: entry.patientId,
                                    clinicNumber: entry.clinicNumber,
                                    patientName: entry.patientName,
                                    date: entry.missedDate,
                                    phone: entry.phone,
                                    patient: entry.patient,
                                  }),
                                  entry.appointmentId
                                )
                              }
                              className="gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs whitespace-nowrap"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Record Visit
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* Inline Call Outcome Logger */}
                      {isLogging && (
                        <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                          <div className="md:col-span-4">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              Call Outcome
                            </label>
                            <select
                              value={logOutcome}
                              onChange={(e) => setLogOutcome(e.target.value)}
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                            >
                              {OUTREACH_OUTCOMES.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="md:col-span-3">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              Reschedule Date (Optional)
                            </label>
                            <input
                              type="date"
                              value={logRescheduleDate}
                              onChange={(e) => setLogRescheduleDate(e.target.value)}
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                            />
                          </div>
                          <div className="md:col-span-3">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              Notes
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. Will come Friday morning"
                              value={logNotes}
                              onChange={(e) => setLogNotes(e.target.value)}
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                            />
                          </div>
                          <div className="md:col-span-2 flex justify-end">
                            <Button
                              type="button"
                              size="sm"
                              disabled={isSavingCall}
                              onClick={() => handleSaveCallOutcome(entry)}
                              className="w-full gap-1.5 whitespace-nowrap"
                            >
                              {isSavingCall ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  Saving...
                                </>
                              ) : (
                                'Save Call'
                              )}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <div className="mb-5 flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <span>Upcoming Appointments</span>
                    {pendingCount > 0 && (
                      <span className="rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 px-2 py-0.5 text-[11px] font-bold">
                        {pendingCount} Pending at Top
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Pending visits appear at the top so you don&apos;t have to scroll.
                  </p>
                </div>

                {/* Status Filter Buttons */}
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl self-start sm:self-auto flex-wrap">
                  <button
                    type="button"
                    onClick={() => setStatusFilter('All')}
                    className={cn(
                      'px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer',
                      statusFilter === 'All'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    )}
                  >
                    All ({totalCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter('Pending')}
                    className={cn(
                      'flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer',
                      statusFilter === 'Pending'
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                    )}
                  >
                    <Clock className="h-3 w-3" />
                    Pending ({pendingCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter('Completed')}
                    className={cn(
                      'flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer',
                      statusFilter === 'Completed'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                    )}
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    Completed ({completedCount})
                  </button>
                  {missedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setStatusFilter('Missed')}
                      className={cn(
                        'flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer',
                        statusFilter === 'Missed'
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                      )}
                    >
                      <XCircle className="h-3 w-3" />
                      Missed ({missedCount})
                    </button>
                  )}
                </div>
              </div>

              {monthlyAppointments.length > 3 && (
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Quick filter by patient name, clinic number, or phone..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              )}
            </div>
            <div className="space-y-4">
              {sortedAndFilteredAppointments.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <CalendarIcon className="mb-2 h-12 w-12 text-slate-200 dark:text-slate-700" />
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {searchQuery || statusFilter !== 'All'
                      ? 'No appointments found matching this filter.'
                      : 'No appointments scheduled for this month.'}
                  </p>
                </div>
              ) : (
                sortedAndFilteredAppointments.map((appointment) => (
                  <div
                    key={appointment.id}
                    className={cn(
                      'flex items-center justify-between rounded-xl border p-4 transition-colors',
                      appointment.status === 'Pending'
                        ? 'border-amber-200 bg-amber-50/20 dark:border-amber-900/40 dark:bg-amber-950/10 hover:bg-amber-50/40'
                        : 'border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    )}
                  >
                    <div className="flex items-center gap-4">
                      <div
                        className={cn(
                          'flex h-12 w-12 flex-col items-center justify-center rounded-lg font-bold',
                          appointment.status === 'Pending'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 ring-1 ring-amber-300 dark:ring-amber-700'
                            : 'bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400'
                        )}
                      >
                        <span className="text-xs uppercase tracking-tighter">
                          {format(parseISO(appointment.date), 'MMM')}
                        </span>
                        <span className="text-lg leading-none">
                          {format(parseISO(appointment.date), 'd')}
                        </span>
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white">
                            {maskText(appointment.patientName, 'name')}
                          </p>
                          {appointment.status === 'Pending' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300 px-2 py-0.5 text-[10px] font-bold">
                              <Clock className="h-2.5 w-2.5" />
                              Pending
                            </span>
                          )}
                          {appointment.type && (
                            <span
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider',
                                appointment.type === 'Counseling'
                                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
                                  : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400'
                              )}
                            >
                              {appointment.type}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                          <span>MH NO: {maskText(appointment.clinicNumber, 'id')}</span>
                          {appointment.phone && (
                            <div className="flex items-center gap-3 mt-0.5">
                              <span className="flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-medium">
                                <Phone className="h-3 w-3" />
                                {maskText(appointment.phone, 'phone')}
                              </span>
                              <div className="flex items-center gap-1">
                                <a
                                  href={`tel:${appointment.phone}`}
                                  className="rounded-full p-1 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-900/20 dark:hover:text-emerald-400 transition-colors"
                                  title="Call Patient"
                                >
                                  <Phone className="h-3 w-3" />
                                </a>
                                <a
                                  href={`sms:${appointment.phone}`}
                                  className="rounded-full p-1 text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-900/20 dark:hover:text-indigo-400 transition-colors"
                                  title="Send SMS"
                                >
                                  <MessageSquare className="h-3 w-3" />
                                </a>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {appointment.status === 'Pending' ? (
                        <>
                          {onOpenVisit && (
                            <Button
                              size="sm"
                              className="gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs h-8 px-2.5 shadow-xs font-semibold whitespace-nowrap"
                              onClick={() => {
                                const patientToOpen = buildPatientFallback({
                                  patientId: appointment.patientId,
                                  clinicNumber: appointment.clinicNumber,
                                  patientName: appointment.patientName,
                                  date: appointment.date,
                                  phone: appointment.phone,
                                });
                                onOpenVisit(patientToOpen, appointment.id);
                              }}
                              title="Open visit form (auto-completes pending appointment when visit is saved)"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Open Visit
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0 text-emerald-600 dark:text-emerald-500 dark:hover:bg-emerald-900/20"
                            onClick={() => onUpdateStatus(appointment.id, 'Completed')}
                            title="Mark as Completed"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0 text-rose-600 dark:text-rose-500 dark:hover:bg-rose-900/20"
                            onClick={() => onUpdateStatus(appointment.id, 'Missed')}
                            title="Mark as Missed"
                          >
                            <XCircle className="h-4 w-4" />
                          </Button>
                        </>
                      ) : appointment.status === 'Completed' ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-900/30 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Visited
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 dark:bg-rose-900/30 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800">
                          <XCircle className="h-3.5 w-3.5" />
                          Missed
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card className="space-y-6">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white">Monthly Summary</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {format(currentMonth, 'MMMM yyyy')} attendance and clinical activity
              </p>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-50 dark:border-slate-800 pb-4 bg-emerald-50/60 dark:bg-emerald-950/20 -mx-6 px-6 py-3 border-y border-emerald-100 dark:border-emerald-900/40">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                    <UserCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-emerald-900 dark:text-emerald-300">Total Visited This Month</p>
                    <p className="text-lg font-extrabold text-emerald-700 dark:text-emerald-400 leading-tight">
                      {uniqueClientsVisitedThisMonth}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-100/80 dark:bg-emerald-900/40 px-2 py-0.5 rounded-full">
                    <CheckCircle2 className="h-3 w-3" />
                    Visits Opened
                  </span>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    {monthlyVisits.length} recorded visit{monthlyVisits.length === 1 ? '' : 's'}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between border-b border-slate-50 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 dark:bg-indigo-900/20">
                    <CalendarIcon className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Scheduled Appointments</p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{totalCount}</p>
                  </div>
                </div>
                <span className="text-xs text-slate-400 dark:text-slate-500">Booked for month</span>
              </div>

              <div className="flex items-center justify-between border-b border-slate-50 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 dark:bg-emerald-900/20">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Scheduled &amp; Completed</p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{completedCount}</p>
                  </div>
                </div>
                <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                  {Math.round((completedCount / (totalCount || 1)) * 100)}%
                </span>
              </div>

              <div className="flex items-center justify-between border-b border-slate-50 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-900/20">
                    <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Pending Appointments</p>
                    <p className="text-sm font-bold text-amber-600 dark:text-amber-400">{pendingCount}</p>
                  </div>
                </div>
                <span className="text-xs text-amber-600 dark:text-amber-400 font-semibold">
                  {Math.round((pendingCount / (totalCount || 1)) * 100)}%
                </span>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-50 dark:bg-rose-900/20">
                    <XCircle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Missed Appointments</p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{missedCount}</p>
                  </div>
                </div>
                <span className="text-xs text-rose-600 dark:text-rose-400 font-semibold">
                  {Math.round((missedCount / (totalCount || 1)) * 100)}%
                </span>
              </div>
            </div>

            {defaulterCallList.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('call-list')}
                className="w-full flex items-center justify-between rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/50 p-3.5 text-left hover:bg-rose-100/70 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <PhoneCall className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-rose-900 dark:text-rose-200">
                      {defaulterCallList.length} Client{defaulterCallList.length === 1 ? '' : 's'} Need Follow-Up
                    </p>
                    <p className="text-[11px] text-rose-700 dark:text-rose-400">
                      Open Missed &amp; Defaulter Call List &rarr;
                    </p>
                  </div>
                </div>
              </button>
            )}

            <div className="rounded-xl bg-amber-50 dark:bg-amber-900/20 p-4 border border-amber-100 dark:border-amber-900/30">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-400 mb-2">
                <Clock className="h-4 w-4" />
                <h4 className="text-xs font-bold uppercase tracking-wider">Attendance Note</h4>
              </div>
              <p className="text-xs text-amber-700 dark:text-amber-500 leading-relaxed">
                When a patient attends a clinic visit (even if their appointment was missed from a previous month or unscheduled), opening and saving their visit counts toward this month&apos;s physical attendance.
              </p>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
