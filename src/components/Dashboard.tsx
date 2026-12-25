/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect } from 'react';
import { Card } from '@/src/components/ui/Card';
import { PatientListModal } from '@/src/components/PatientListModal';
import {
  Users,
  Activity,
  AlertCircle,
  Calendar,
  TrendingUp,
  CheckCircle2,
  FileText,
  GraduationCap,
  ArrowRightLeft,
  UserMinus,
  Heart,
  UserCheck,
  Phone,
  Clock,
  TestTube,
  ArrowRight,
  Plus,
  FlaskConical,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { format, subMonths, isValid, parseISO, differenceInCalendarDays } from 'date-fns';
import { Patient, Visit, CounselingTrack } from '@/src/types';
import { cn, getPatientVlStatus, calculateVlMetrics, getPostEacRepeatVlQueue } from '@/src/utils';
import { useSettings } from '@/src/contexts/SettingsContext';

const getVisitMonthKey = (dateStr?: string): string | null => {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  const isoPrefixMatch = trimmed.match(/^(\d{4}-\d{2})(?:-\d{2}|$)/);
  if (isoPrefixMatch) {
    return isoPrefixMatch[1];
  }
  const parsed = parseISO(trimmed);
  if (isValid(parsed)) {
    return format(parsed, 'yyyy-MM');
  }
  const fallback = new Date(trimmed);
  if (isValid(fallback)) {
    return format(fallback, 'yyyy-MM');
  }
  return null;
};

const getVisitTimestamp = (dateStr?: string): number => {
  if (!dateStr || typeof dateStr !== 'string') return 0;
  const parsed = parseISO(dateStr.trim());
  if (isValid(parsed)) return parsed.getTime();
  const fallback = new Date(dateStr.trim());
  return isValid(fallback) ? fallback.getTime() : 0;
};

const COLORS = ['#10b981', '#ef4444', '#f59e0b', '#4f46e5', '#8b5cf6'];

interface DashboardProps {
  patients: Patient[];
  appointments: any[];
  visits: Visit[];
  tracks?: CounselingTrack[];
  onNavigate?: (view: any) => void;
  onSelectPatient?: (patient: Patient) => void;
  onOpenCallList?: () => void;
  onRegisterPatient?: () => void;
  onRecordVisit?: (patient: Patient, type?: string) => void;
}

export function Dashboard({
  patients,
  appointments,
  visits,
  tracks = [],
  onNavigate,
  onSelectPatient,
  onOpenCallList,
  onRegisterPatient,
  onRecordVisit,
}: DashboardProps) {
  const { maskText } = useSettings();
  const [listModalOpen, setListModalOpen] = useState(false);
  const [listModalTitle, setListModalTitle] = useState('');
  const [listModalPatients, setListModalPatients] = useState<Patient[]>([]);
  const [visitRange, setVisitRange] = useState<'6m' | '12m'>('6m');
  const [actionTab, setActionTab] = useState<'appointments' | 'repeat-vl' | 'vl' | 'counseling'>('appointments');

  const openPatientList = (title: string, filteredPatients: Patient[]) => {
    setListModalTitle(title);
    setListModalPatients(filteredPatients);
    setListModalOpen(true);
    try {
      window.history.pushState({ ...window.history.state, modal: 'patient-list' }, '', window.location.hash);
    } catch {}
  };

  const closePatientList = () => {
    if (window.history.state?.modal === 'patient-list') {
      window.history.back();
    } else {
      setListModalOpen(false);
    }
  };

  useEffect(() => {
    const handlePop = (e: PopStateEvent) => {
      if (listModalOpen && (!e.state || e.state.modal !== 'patient-list')) {
        setListModalOpen(false);
      }
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, [listModalOpen]);

  const activePatientsList = patients.filter(p => p.ltfuStatus === 'Active');
  const activePatients = activePatientsList.length;
  const otzPlusPatients = patients.filter(p => p.isOtzPlus);
  const ltfuPatients = patients.filter(p => p.ltfuStatus === 'LTFU').length;
  const graduatedPatients = patients.filter(p => p.ltfuStatus === 'Graduated').length;
  const transferredOutPatients = patients.filter(p => p.ltfuStatus === 'Transferred Out').length;
  const deadPatients = patients.filter(p => p.ltfuStatus === 'Dead').length;
  const upcomingVisits = appointments.filter(a => a.status === 'Pending').length;
  const pendingCounseling = tracks.filter(t => !t.completed).length;

  // Accurately calculate viral load metrics for active cohort
  const vlMetrics = calculateVlMetrics(activePatientsList);
  const pendingVlPatients = activePatientsList.filter(p => getPatientVlStatus(p) === 'Pending');

  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const activeCounselingTracks = tracks.filter(t => !t.completed);
  const postEacRepeatVlList = getPostEacRepeatVlQueue(patients, tracks, visits);

  // Action queue: overdue & due-today pending appointments (plus marked Missed without newer visit)
  const urgentAppointments = appointments
    .filter((a) => {
      if (!a.date) return false;
      if (a.status === 'Pending' && a.date <= todayStr) return true;
      if (a.status === 'Missed') {
        const patient = patients.find((p) => p.id === a.patientId);
        if (patient?.ltfuStatus && patient.ltfuStatus !== 'Active') return false;
        if (patient?.lastVisitDate && patient.lastVisitDate >= a.date) return false;
        return true;
      }
      return false;
    })
    .map((a) => {
      const parsed = parseISO(a.date);
      const daysOverdue = isValid(parsed)
        ? Math.max(0, differenceInCalendarDays(new Date(), parsed))
        : 0;
      const patient = patients.find(
        (p) => p.id === a.patientId || (a.clinicNumber && p.clinicNumber === a.clinicNumber)
      );
      return { appointment: a, daysOverdue, patient };
    })
    .sort((a, b) => b.daysOverdue - a.daysOverdue);

  const overdueCount = urgentAppointments.filter((u) => u.daysOverdue > 0).length;
  const dueTodayCount = urgentAppointments.filter((u) => u.daysOverdue === 0).length;

  // Filter visits strictly by the visit `date` field (not database `createdAt`)
  const now = new Date();
  const currentMonthKey = format(now, 'yyyy-MM');
  const currentMonthVisits = visits.filter(v => getVisitMonthKey(v.date) === currentMonthKey);
  const currentMonthVisitedIds = new Set(currentMonthVisits.map(v => v.patientId));
  const currentMonthVisitedPatients = patients.filter(p => p.id && currentMonthVisitedIds.has(p.id));

  // Calculate monthly visits strictly by visit `date` field so returning missed-appointment visits
  // are attributed to the month in which the visit actually occurred
  const monthsToShow = visitRange === '12m' ? 12 : 6;
  const monthlyVisitsData = Array.from({ length: monthsToShow }, (_, i) => {
    const monthDate = subMonths(now, monthsToShow - 1 - i);
    const monthName = format(monthDate, 'MMM');
    const monthKey = format(monthDate, 'yyyy-MM');

    const count = visits.filter(v => getVisitMonthKey(v.date) === monthKey).length;

    return { name: monthName, visits: count };
  });

  const stats = [
    {
      label: 'Total Patients',
      value: patients.length.toString(),
      icon: Users,
      color: 'text-indigo-600 dark:text-indigo-400',
      bg: 'bg-indigo-50 dark:bg-indigo-900/20',
      trend: 'Total registered',
      clickable: true,
      onClick: () => openPatientList('All Registered Patients', patients)
    },
    {
      label: 'Active on ART',
      value: activePatients.toString(),
      icon: Activity,
      color: 'text-emerald-600 dark:text-emerald-400',
      bg: 'bg-emerald-50 dark:bg-emerald-900/20',
      trend: `${((activePatients / (patients.length || 1)) * 100).toFixed(1)}% retention`,
      clickable: true,
      onClick: () => openPatientList('Active Patients', patients.filter(p => p.ltfuStatus === 'Active'))
    },
    {
      label: 'OTZ Plus',
      value: otzPlusPatients.length.toString(),
      icon: Heart,
      color: 'text-fuchsia-600 dark:text-fuchsia-400',
      bg: 'bg-fuchsia-50 dark:bg-fuchsia-900/20',
      trend: 'Pregnant / Young Mothers',
      clickable: true,
      onClick: () => openPatientList('OTZ Plus Patients (Pregnant / Young Mothers)', otzPlusPatients)
    },
    {
      label: 'LTFU Patients',
      value: ltfuPatients.toString(),
      icon: AlertCircle,
      color: 'text-rose-600 dark:text-rose-400',
      bg: 'bg-rose-50 dark:bg-rose-900/20',
      trend: 'Require follow-up',
      clickable: true,
      onClick: () => openPatientList('Lost to Follow-Up (LTFU)', patients.filter(p => p.ltfuStatus === 'LTFU'))
    },
    {
      label: 'Graduated',
      value: graduatedPatients.toString(),
      icon: GraduationCap,
      color: 'text-blue-600 dark:text-blue-400',
      bg: 'bg-blue-50 dark:bg-blue-900/20',
      trend: 'Over 25 years',
      clickable: true,
      onClick: () => openPatientList('Graduated Patients', patients.filter(p => p.ltfuStatus === 'Graduated'))
    },
    {
      label: 'Transferred Out',
      value: transferredOutPatients.toString(),
      icon: ArrowRightLeft,
      color: 'text-orange-600 dark:text-orange-400',
      bg: 'bg-orange-50 dark:bg-orange-900/20',
      trend: 'Moved to other facility',
      clickable: true,
      onClick: () => openPatientList('Transferred Out Patients', patients.filter(p => p.ltfuStatus === 'Transferred Out'))
    },
    {
      label: 'Deceased',
      value: deadPatients.toString(),
      icon: UserMinus,
      color: 'text-slate-600 dark:text-slate-400',
      bg: 'bg-slate-100 dark:bg-slate-800',
      trend: 'Mortality',
      clickable: true,
      onClick: () => openPatientList('Deceased Patients', patients.filter(p => p.ltfuStatus === 'Dead'))
    },
    {
      label: 'Pending VL Entry',
      value: pendingVlPatients.length.toString(),
      icon: Activity,
      color: 'text-indigo-600 dark:text-indigo-400',
      bg: 'bg-indigo-50 dark:bg-indigo-900/20',
      trend: 'Needs VL update',
      onClick: () => onNavigate ? onNavigate('pending-vl') : undefined,
      clickable: true
    },
    {
      label: 'Total Visits',
      value: currentMonthVisits.length.toString(),
      icon: UserCheck,
      color: 'text-teal-600 dark:text-teal-400',
      bg: 'bg-teal-50 dark:bg-teal-900/20',
      trend: `${format(now, 'MMM yyyy')} (${currentMonthVisitedPatients.length} clients)`,
      clickable: true,
      onClick: () => openPatientList(`Clients Visited in ${format(now, 'MMMM yyyy')}`, currentMonthVisitedPatients)
    },
    {
      label: 'Upcoming Visits',
      value: upcomingVisits.toString(),
      icon: Calendar,
      color: 'text-amber-600 dark:text-amber-400',
      bg: 'bg-amber-50 dark:bg-amber-900/20',
      trend: overdueCount > 0 ? `${overdueCount} overdue • ${dueTodayCount} today` : 'Pending appointments',
      clickable: true,
      onClick: () => (onNavigate ? onNavigate('appointments') : undefined),
    },
    {
      label: 'High VL Counseling',
      value: pendingCounseling.toString(),
      icon: AlertCircle,
      color: 'text-rose-600 dark:text-rose-400',
      bg: 'bg-rose-50 dark:bg-rose-900/20',
      trend: 'Require counseling',
      clickable: true,
      onClick: () => (onNavigate ? onNavigate('viral-load') : undefined),
    },
  ];

  const vlStatusData = vlMetrics.tested > 0 ? [
    { 
      name: 'Suppressed (<50)', 
      count: vlMetrics.suppressed, 
      value: vlMetrics.suppressionRate, 
      color: '#10b981',
      status: 'Suppressed' as const
    },
    { 
      name: 'Unsuppressed (≥50)', 
      count: vlMetrics.unsuppressed, 
      value: vlMetrics.unsuppressionRate, 
      color: '#ef4444',
      status: 'Unsuppressed' as const
    },
  ] : [
    {
      name: 'Pending VL Tests',
      count: vlMetrics.pending,
      value: 100,
      color: '#f59e0b',
      status: 'Pending' as const
    }
  ];

  const recentVisits = [...visits]
    .sort((a, b) => getVisitTimestamp(b.date) - getVisitTimestamp(a.date))
    .slice(0, 4);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          OTZ DASHBOARD
        </h1>
        <p className="text-slate-500 dark:text-slate-400">
          Overview of clinic performance and patient tracking.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Card 
              key={stat.label} 
              className={cn(
                "relative overflow-hidden",
                stat.clickable && "cursor-pointer hover:ring-2 hover:ring-indigo-500 transition-all"
              )}
              onClick={stat.onClick}
            >
              <div className="flex items-center gap-4">
                <div className={cn('rounded-xl p-3', stat.bg)}>
                  <Icon className={cn('h-6 w-6', stat.color)} />
                </div>
                <div>
                  <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                    {stat.label}
                  </p>
                  <h3 className="text-2xl font-bold text-slate-900 dark:text-white">
                    {stat.value}
                  </h3>
                </div>
              </div>
              <div className="mt-4 flex items-center gap-1 text-xs font-medium text-slate-400 dark:text-slate-500">
                <TrendingUp className="h-3 w-3" />
                <span>{stat.trend}</span>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Clickable Daily Action Queue */}
      <Card>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 dark:border-slate-800 pb-4 mb-4">
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-white">Daily Action Queue</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Priority follow-ups requiring clinic staff attention today.
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 flex-wrap">
            <button
              type="button"
              onClick={() => setActionTab('appointments')}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap',
                actionTab === 'appointments'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              )}
            >
              <Phone className="h-3.5 w-3.5 text-rose-500" />
              <span>Missed &amp; Due Today</span>
              <span className="rounded-full bg-rose-100 dark:bg-rose-900/50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                {urgentAppointments.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActionTab('repeat-vl')}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap',
                actionTab === 'repeat-vl'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              )}
            >
              <FlaskConical className="h-3.5 w-3.5 text-purple-500" />
              <span>Repeat VL (Post-EAC)</span>
              <span className="rounded-full bg-purple-100 dark:bg-purple-900/50 px-1.5 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                {postEacRepeatVlList.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActionTab('vl')}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap',
                actionTab === 'vl'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              )}
            >
              <TestTube className="h-3.5 w-3.5 text-indigo-500" />
              <span>Pending VL</span>
              <span className="rounded-full bg-indigo-100 dark:bg-indigo-900/50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                {pendingVlPatients.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActionTab('counseling')}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap',
                actionTab === 'counseling'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              )}
            >
              <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
              <span>High VL Counseling</span>
              <span className="rounded-full bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                {activeCounselingTracks.length}
              </span>
            </button>
          </div>
        </div>

        {actionTab === 'appointments' && (
          <div className="space-y-3">
            {urgentAppointments.length === 0 ? (
              <div className="flex items-center justify-between rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 px-4 py-3.5">
                <div className="flex items-center gap-2.5 text-sm font-medium text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>No missed or due-today appointments in the queue.</span>
                </div>
                <button
                  type="button"
                  onClick={() => (onOpenCallList ? onOpenCallList() : onNavigate?.('appointments'))}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Open Call List &rarr;
                </button>
              </div>
            ) : (
              <>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {urgentAppointments.slice(0, 5).map(({ appointment, daysOverdue, patient }) => (
                    <div
                      key={appointment.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={cn(
                            'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold whitespace-nowrap',
                            daysOverdue >= 29
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                              : daysOverdue > 0
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                              : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300'
                          )}
                        >
                          <Clock className="h-3 w-3" />
                          {daysOverdue > 0 ? `${daysOverdue}d overdue` : 'Due today'}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {maskText(appointment.patientName, 'name')}
                            <span className="ml-2 font-mono text-xs font-medium text-slate-400">
                              {maskText(appointment.clinicNumber, 'id')}
                            </span>
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            Scheduled: {appointment.date}
                            {(appointment.phone || patient?.phone) &&
                              ` • ${maskText(appointment.phone || patient?.phone || '', 'phone')}`}
                            {appointment.lastOutreachOutcome &&
                              ` • Last call: ${appointment.lastOutreachOutcome}`}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {patient && onRecordVisit && (
                          <button
                            type="button"
                            onClick={() => onRecordVisit(patient)}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Record Visit
                          </button>
                        )}
                        {patient && onSelectPatient && (
                          <button
                            type="button"
                            onClick={() => onSelectPatient(patient)}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            View
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Showing {Math.min(5, urgentAppointments.length)} of {urgentAppointments.length} follow-ups
                  </span>
                  <button
                    type="button"
                    onClick={() => (onOpenCallList ? onOpenCallList() : onNavigate?.('appointments'))}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    <span>Open Missed &amp; Defaulter Call List</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {actionTab === 'repeat-vl' && (
          <div className="space-y-3">
            {postEacRepeatVlList.length === 0 ? (
              <div className="flex items-center justify-between rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 px-4 py-3.5">
                <div className="flex items-center gap-2.5 text-sm font-medium text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>All clients who finished EAC have had a follow-up Repeat VL recorded.</span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate?.('viral-load')}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Open Viral Load &rarr;
                </button>
              </div>
            ) : (
              <>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {postEacRepeatVlList.slice(0, 5).map(({ patient, alert }) => (
                    <div
                      key={patient.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={cn(
                            'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold whitespace-nowrap',
                            alert.isOverdue
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                              : 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300'
                          )}
                        >
                          <FlaskConical className="h-3 w-3" />
                          {alert.isOverdue
                            ? `${alert.daysSinceEacCompletion}d overdue`
                            : alert.daysSinceEacCompletion === 0
                            ? 'Due today'
                            : `${alert.daysSinceEacCompletion}d post-EAC`}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {maskText(`${patient.firstName} ${patient.lastName}`, 'name')}
                            <span className="ml-2 font-mono text-xs font-medium text-slate-400">
                              {maskText(patient.clinicNumber, 'id')}
                            </span>
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            EAC finished: {alert.eacCompletionDate} • Prior VL:{' '}
                            <strong className="text-rose-600 dark:text-rose-400">
                              {alert.triggerVlResult.toLocaleString()} c/mL
                            </strong>
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {onRecordVisit && (
                          <button
                            type="button"
                            onClick={() => onRecordVisit(patient, 'Drug Pickup & VL Test')}
                            className="inline-flex items-center gap-1 rounded-lg bg-purple-600 hover:bg-purple-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <TestTube className="h-3.5 w-3.5" />
                            Record Repeat VL
                          </button>
                        )}
                        {onSelectPatient && (
                          <button
                            type="button"
                            onClick={() => onSelectPatient(patient)}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            View
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Showing {Math.min(5, postEacRepeatVlList.length)} of {postEacRepeatVlList.length} post-EAC repeat VL due
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate?.('viral-load')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    <span>Open Viral Load &amp; Counseling</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {actionTab === 'vl' && (
          <div className="space-y-3">
            {pendingVlPatients.length === 0 ? (
              <div className="flex items-center gap-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 px-4 py-3.5 text-sm font-medium text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>All active clients have Viral Load results recorded.</span>
              </div>
            ) : (
              <>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pendingVlPatients.slice(0, 5).map((patient) => (
                    <div
                      key={patient.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {maskText(`${patient.firstName} ${patient.lastName}`, 'name')}
                          <span className="ml-2 font-mono text-xs font-medium text-slate-400">
                            {maskText(patient.clinicNumber, 'id')}
                          </span>
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Last visit: {patient.lastVisitDate || 'Not recorded'} • Age {patient.age}y ({patient.gender})
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onNavigate?.('pending-vl')}
                          className="rounded-lg bg-indigo-50 dark:bg-indigo-900/30 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Enter VL Result
                        </button>
                        {onSelectPatient && (
                          <button
                            type="button"
                            onClick={() => onSelectPatient(patient)}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            View
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {pendingVlPatients.length} active client{pendingVlPatients.length === 1 ? '' : 's'} awaiting VL entry
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate?.('pending-vl')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    <span>Open Batch VL Entry</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {actionTab === 'counseling' && (
          <div className="space-y-3">
            {activeCounselingTracks.length === 0 ? (
              <div className="flex items-center gap-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 px-4 py-3.5 text-sm font-medium text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>No pending High VL EAC counseling tracks.</span>
              </div>
            ) : (
              <>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activeCounselingTracks.slice(0, 5).map((track) => {
                    const completedSessions =
                      (track.session1?.status === 'Completed' ? 1 : 0) +
                      (track.session2?.status === 'Completed' ? 1 : 0) +
                      (track.session3?.status === 'Completed' ? 1 : 0);
                    const matchedPatient = patients.find((p) => p.id === track.patientId);
                    return (
                      <div
                        key={track.id || track.patientId}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {maskText(track.patientName, 'name')}
                            <span className="ml-2 font-mono text-xs font-medium text-slate-400">
                              {maskText(track.clinicNumber, 'id')}
                            </span>
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            VL: <strong className="text-rose-600 dark:text-rose-400">{track.vlResult} c/mL</strong> • Sessions completed: {completedSessions}/3
                            {track.nextCounselingDate ? ` • Next: ${track.nextCounselingDate}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => onNavigate?.('viral-load')}
                            className="rounded-lg bg-amber-50 dark:bg-amber-900/30 hover:bg-amber-100 dark:hover:bg-amber-900/50 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Update EAC
                          </button>
                          {matchedPatient && onSelectPatient && (
                            <button
                              type="button"
                              onClick={() => onSelectPatient(matchedPatient)}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              View
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {activeCounselingTracks.length} active High VL counseling track{activeCounselingTracks.length === 1 ? '' : 's'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate?.('viral-load')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    <span>Open Viral Load &amp; Counseling</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <div className="mb-6 flex items-center justify-between">
            <h3 className="font-semibold text-slate-900 dark:text-white">Monthly Visits</h3>
            <select
              value={visitRange}
              onChange={(e) => setVisitRange(e.target.value as '6m' | '12m')}
              className="rounded-lg border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="6m">Last 6 months</option>
              <option value="12m">Last year</option>
            </select>
          </div>
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyVisitsData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis
                  dataKey="name"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#64748b', fontSize: 12 }}
                  dy={10}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#64748b', fontSize: 12 }}
                />
                <Tooltip
                  cursor={{ fill: '#f8fafc' }}
                  contentStyle={{
                    borderRadius: '12px',
                    border: 'none',
                    boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)',
                  }}
                />
                <Bar
                  dataKey="visits"
                  fill="#4f46e5"
                  radius={[4, 4, 0, 0]}
                  barSize={40}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <div className="mb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white">Viral Load Suppression & Coverage</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Cohort coverage: <span className="font-semibold text-indigo-600 dark:text-indigo-400">{vlMetrics.coverageRate}%</span> ({vlMetrics.tested} of {activePatients} active clients tested)
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span 
                className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 dark:bg-indigo-900/30 px-2.5 py-1 text-xs font-bold text-indigo-700 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800"
                title={`VL Coverage: ${vlMetrics.tested} tested out of ${activePatients} active clients on ART (${vlMetrics.coverageRate}%)`}
              >
                <Activity className="h-3 w-3" />
                {vlMetrics.coverageRate}% Coverage
              </span>
              {vlMetrics.tested > 0 && (
                <span 
                  className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-900/30 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                  title={`VL Suppression: ${vlMetrics.suppressed} suppressed out of ${vlMetrics.tested} tested clients (<50 c/mL)`}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  {vlMetrics.suppressionRate}% Suppressed
                </span>
              )}
            </div>
          </div>

          {/* Dual Coverage & Suppression Indicators */}
          <div className="grid grid-cols-2 gap-3 mb-5 p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-100 dark:border-slate-800">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-semibold text-slate-600 dark:text-slate-400">VL Coverage</span>
                <span className="font-bold text-indigo-600 dark:text-indigo-400">{vlMetrics.coverageRate}% ({vlMetrics.tested}/{activePatients})</span>
              </div>
              <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-2 overflow-hidden">
                <div 
                  className="bg-indigo-600 dark:bg-indigo-500 h-2 rounded-full transition-all duration-500" 
                  style={{ width: `${Math.min(100, vlMetrics.coverageRate)}%` }} 
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-semibold text-slate-600 dark:text-slate-400">VL Suppression</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {vlMetrics.tested > 0 ? `${vlMetrics.suppressionRate}% (${vlMetrics.suppressed}/${vlMetrics.tested})` : '0%'}
                </span>
              </div>
              <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-2 overflow-hidden">
                <div 
                  className="bg-emerald-500 dark:bg-emerald-400 h-2 rounded-full transition-all duration-500" 
                  style={{ width: `${Math.min(100, vlMetrics.suppressionRate)}%` }} 
                />
              </div>
            </div>
          </div>

          <div className="flex h-[280px] items-center justify-center">
            {vlMetrics.tested === 0 ? (
              <div className="flex flex-col items-center justify-center text-center p-6 space-y-2">
                <Activity className="h-10 w-10 text-amber-500/60" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">No VL Results Recorded Yet</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">0% Coverage: All {activePatients} active patients have pending viral load tests.</p>
                <button
                  onClick={() => onNavigate ? onNavigate('pending-vl') : undefined}
                  className="text-xs font-semibold text-indigo-600 hover:underline mt-2 cursor-pointer"
                >
                  Enter Pending Results &rarr;
                </button>
              </div>
            ) : (
              <>
                <ResponsiveContainer width="55%" height="100%">
                  <PieChart>
                    <Pie
                      data={vlStatusData}
                      cx="50%"
                      cy="50%"
                      innerRadius={55}
                      outerRadius={90}
                      paddingAngle={4}
                      dataKey="value"
                      onClick={(data: any) => {
                        if (data.status === 'Suppressed' || data.name?.includes('Suppressed (<50)')) {
                          openPatientList('Suppressed Patients (<50 c/ml)', activePatientsList.filter(p => getPatientVlStatus(p) === 'Suppressed'));
                        } else if (data.status === 'Unsuppressed' || data.name?.includes('Unsuppressed')) {
                          openPatientList('Unsuppressed Patients (≥50 c/ml)', activePatientsList.filter(p => getPatientVlStatus(p) === 'Unsuppressed'));
                        }
                      }}
                      className="cursor-pointer"
                    >
                      {vlStatusData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: any, name: any, item: any) => [`${item.payload.count} clients (${val}%)`, name]}
                      contentStyle={{
                        borderRadius: '12px',
                        border: 'none',
                        boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="space-y-3 pr-4 flex-1">
                  {vlStatusData.map((item) => (
                    <div 
                      key={item.name} 
                      className="flex items-center justify-between p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-all"
                      onClick={() => {
                        if (item.status === 'Suppressed') {
                          openPatientList('Suppressed Patients (<50 c/ml)', activePatientsList.filter(p => getPatientVlStatus(p) === 'Suppressed'));
                        } else if (item.status === 'Unsuppressed') {
                          openPatientList('Unsuppressed Patients (≥50 c/ml)', activePatientsList.filter(p => getPatientVlStatus(p) === 'Unsuppressed'));
                        }
                      }}
                    >
                      <div className="flex items-center gap-2.5">
                        <div
                          className="h-3 w-3 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          {item.name}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {item.count}
                        </span>
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 ml-1">
                          ({item.value}%)
                        </span>
                      </div>
                    </div>
                  ))}
                  <div 
                    className="flex items-center justify-between p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-all border-t border-slate-100 dark:border-slate-800 pt-2.5"
                    onClick={() => openPatientList('Pending VL Entry', pendingVlPatients)}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="h-3 w-3 rounded-full bg-amber-400 shrink-0" />
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                        Pending VL (Uncovered)
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
                        {vlMetrics.pending}
                      </span>
                      <span className="text-xs text-slate-400 ml-1">
                        ({activePatients > 0 ? Math.round((vlMetrics.pending / activePatients) * 100) : 0}%)
                      </span>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-6 flex items-center justify-between">
            <h3 className="font-semibold text-slate-900 dark:text-white">Recent Activity</h3>
            <button
              type="button"
              onClick={() => onNavigate?.('reports')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 hover:underline cursor-pointer"
            >
              View Reports
            </button>
          </div>
          <div className="space-y-6">
            {recentVisits.length > 0 ? (
              recentVisits.map((visit) => {
                const patient = patients.find(p => p.id === visit.patientId);
                const parsedDate = visit.date ? parseISO(visit.date) : null;
                const displayFullDate = parsedDate && isValid(parsedDate) ? format(parsedDate, 'MMM d, yyyy') : (visit.date || 'N/A');
                const displayShortDate = parsedDate && isValid(parsedDate) ? format(parsedDate, 'MMM d') : (visit.date || 'N/A');
                return (
                  <div
                    key={visit.id}
                    onClick={() => (patient && onSelectPatient ? onSelectPatient(patient) : undefined)}
                    className={cn(
                      'flex items-start gap-4 rounded-xl p-2 -mx-2 transition-colors',
                      patient && onSelectPatient && 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    )}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-50 dark:bg-slate-800">
                      <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                    </div>
                    <div className="flex-1 space-y-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-white">
                        Visit recorded for patient{' '}
                        <span className="text-indigo-600 dark:text-indigo-400">
                          {patient ? maskText(`${patient.firstName} ${patient.lastName}`, 'name') : 'Unknown'}
                        </span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{visit.type} • {displayFullDate}</p>
                    </div>
                    <span className="text-xs text-slate-400 dark:text-slate-500">{displayShortDate}</span>
                  </div>
                );
              })
            ) : (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <p className="text-sm text-slate-500 dark:text-slate-400">No recent activity recorded.</p>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <div className="mb-6">
            <h3 className="font-semibold text-slate-900 dark:text-white">Quick Actions</h3>
          </div>
          <div className="grid grid-cols-1 gap-3">
            <button
              type="button"
              onClick={() => (onRegisterPatient ? onRegisterPatient() : onNavigate?.('patients'))}
              className="flex items-center gap-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 text-left transition-colors hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white dark:bg-slate-900 shadow-sm">
                <Users className="h-5 w-5 text-indigo-600" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Register Patient</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Add a new client to the system</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.('pending-vl')}
              className="flex items-center gap-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 text-left transition-colors hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white dark:bg-slate-900 shadow-sm">
                <TestTube className="h-5 w-5 text-emerald-600" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Batch Enter Viral Loads</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Save multiple pending VL results at once</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => (onOpenCallList ? onOpenCallList() : onNavigate?.('appointments'))}
              className="flex items-center gap-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 text-left transition-colors hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white dark:bg-slate-900 shadow-sm">
                <Phone className="h-5 w-5 text-rose-600" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Defaulter Call List</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Follow up missed appointments &amp; log calls</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.('reports')}
              className="flex items-center gap-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 text-left transition-colors hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white dark:bg-slate-900 shadow-sm">
                <FileText className="h-5 w-5 text-amber-600" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Generate Monthly Report</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Export Excel or custom date range CSV</p>
              </div>
            </button>
          </div>
        </Card>
      </div>

      <PatientListModal
        isOpen={listModalOpen}
        onClose={closePatientList}
        title={listModalTitle}
        patients={listModalPatients}
        onSelectPatient={(p) => {
          setListModalOpen(false);
          if (onSelectPatient) onSelectPatient(p);
        }}
      />
    </div>
  );
}
