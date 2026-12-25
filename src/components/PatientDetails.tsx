/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo } from 'react';
import { Patient, Visit, Appointment, CounselingTrack } from '../types';
import {
  formatDate,
  cn,
  getPatientVlStatus,
  getPostEacRepeatVlStatus,
  buildPatientVlHistory,
  VlHistoryPoint,
} from '../utils';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { subscribeToVisits, getPatientVisits } from '../services/firestoreService';
import { useAuth } from '../contexts/AuthContext';
import { useSettings } from '../contexts/SettingsContext';
import {
  User,
  Calendar,
  Phone,
  MapPin,
  Clock,
  CheckCircle2,
  AlertCircle,
  History,
  ArrowRightLeft,
  GraduationCap,
  FileText,
  ArrowLeft,
  ChevronRight,
  Heart,
  Baby,
  TestTube,
  TrendingDown,
  TrendingUp,
  Activity,
  FlaskConical,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';

interface PatientDetailsProps {
  patient: Patient;
  appointments?: Appointment[];
  tracks?: CounselingTrack[];
  onClose: () => void;
  onEdit: (patient: Patient) => void;
  onRecordVisit: (patient: Patient, type?: string) => void;
  onScheduleAppointment?: (patient: Patient) => void;
  onTransferOut: (patient: Patient) => void;
  onActivate: (patient: Patient) => void;
  backLabel?: string;
}

function CustomVlTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: VlHistoryPoint }>;
}) {
  if (!active || !payload || !payload.length) return null;
  const pt = payload[0].payload;
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 shadow-lg text-xs">
      <div className="flex items-center justify-between gap-4 mb-1">
        <span className="font-semibold text-slate-900 dark:text-white">
          {formatDate(pt.date)}
        </span>
        <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
          {pt.source}
        </span>
      </div>
      <div className="flex items-center gap-2 mt-1">
        <span
          className={cn(
            'text-base font-bold',
            pt.suppressed
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400'
          )}
        >
          {pt.value.toLocaleString()} c/mL
        </span>
        <span
          className={cn(
            'rounded-full px-2 py-0.5 text-[10px] font-bold',
            pt.suppressed
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
          )}
        >
          {pt.suppressed ? 'Suppressed (<50)' : 'Unsuppressed (>=50)'}
        </span>
      </div>
      {pt.notes && (
        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 max-w-[220px] line-clamp-2">
          {pt.notes}
        </p>
      )}
    </div>
  );
}

export function PatientDetails({
  patient,
  appointments = [],
  tracks = [],
  onClose,
  onEdit,
  onRecordVisit,
  onScheduleAppointment,
  onTransferOut,
  onActivate,
  backLabel,
}: PatientDetailsProps) {
  const { isAdmin } = useAuth();
  const { maskText } = useSettings();
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    getPatientVisits(patient.id)
      .then((data) => {
        if (isMounted) {
          setVisits(data as Visit[]);
          setLoading(false);
        }
      })
      .catch(() => {
        if (isMounted) setLoading(false);
      });

    const unsubscribe = subscribeToVisits(patient.id, (data) => {
      if (isMounted) {
        setVisits(data as Visit[]);
        setLoading(false);
      }
    });
    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [patient.id]);

  const displayVisits = useMemo(() => {
    const list = [...visits];
    const patientVL = patient.viralLoadResult ?? patient.lastVlResult;
    if (patient.lastVlDate && patientVL !== undefined && patientVL !== null) {
      const exists = list.some(
        (v) =>
          v.date === patient.lastVlDate &&
          v.vlResult !== undefined &&
          v.vlResult !== null
      );
      if (!exists) {
        list.unshift({
          id: `recorded-${patient.id}-${patient.lastVlDate}`,
          patientId: patient.id,
          date: patient.lastVlDate,
          type: 'Drug Pickup & VL Test',
          vlResult: patientVL,
          notes: `Viral Load Result: ${patientVL} c/mL (Confirmed Record)`,
        });
      }
    }
    return list.sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  }, [
    visits,
    patient.id,
    patient.lastVlDate,
    patient.lastVlResult,
    patient.viralLoadResult,
  ]);

  const vlHistory = useMemo(
    () => buildPatientVlHistory(patient, visits, tracks),
    [patient, visits, tracks]
  );

  const postEacAlert = useMemo(
    () => getPostEacRepeatVlStatus(patient, tracks, visits),
    [patient, tracks, visits]
  );

  const activeEacTrack = useMemo(() => {
    return tracks
      .filter((t) => t.patientId === patient.id && !t.completed)
      .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''))[0];
  }, [tracks, patient.id]);

  const vlTrendSummary = useMemo(() => {
    if (vlHistory.length === 0) return null;
    const latest = vlHistory[vlHistory.length - 1];
    const previous = vlHistory.length >= 2 ? vlHistory[vlHistory.length - 2] : null;
    const lowest = Math.min(...vlHistory.map((p) => p.value));
    const maxVal = Math.max(...vlHistory.map((p) => p.value), 100);

    let trend: 'suppressed' | 'improving' | 'rising' | 'stable' = 'stable';
    if (latest.suppressed) {
      trend = 'suppressed';
    } else if (previous && latest.value < previous.value) {
      trend = 'improving';
    } else if (previous && latest.value > previous.value) {
      trend = 'rising';
    }

    return { latest, previous, lowest, maxVal, trend };
  }, [vlHistory]);

  const isEditable = (createdAt?: any) => {
    if (isAdmin) return true;
    if (!createdAt) return true;
    const createdDate = createdAt.toDate ? createdAt.toDate() : new Date(createdAt);
    const now = new Date();
    const diffInHours = (now.getTime() - createdDate.getTime()) / (1000 * 60 * 60);
    return diffInHours <= 48;
  };

  const isAboutToGraduate = patient.age >= 24;
  const fullName = `${patient.firstName} ${patient.lastName}`;
  const maskedName = maskText(fullName, 'name');
  const maskedClinicNo = maskText(patient.clinicNumber, 'id');
  const maskedPhone = patient.phone ? maskText(patient.phone, 'phone') : 'N/A';

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Back Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200/80 dark:border-slate-800">
        <div className="flex items-center gap-3 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            className="gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            {backLabel || 'Back to Patients'}
          </Button>
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span>Patients</span>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="font-semibold text-slate-900 dark:text-white">
              {maskedName}
            </span>
            <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {maskedClinicNo}
            </span>
          </div>
        </div>
      </div>

      {/* Post-EAC Repeat Viral Load Due Alert */}
      {postEacAlert && (
        <div
          className={cn(
            'rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs',
            postEacAlert.isOverdue
              ? 'border-rose-300 dark:border-rose-800 bg-rose-50/90 dark:bg-rose-950/35'
              : 'border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/35'
          )}
        >
          <div className="flex items-start gap-3.5">
            <div
              className={cn(
                'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
                postEacAlert.isOverdue
                  ? 'bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300'
                  : 'bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300'
              )}
            >
              <FlaskConical className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3
                  className={cn(
                    'text-sm font-bold',
                    postEacAlert.isOverdue
                      ? 'text-rose-950 dark:text-rose-200'
                      : 'text-amber-950 dark:text-amber-200'
                  )}
                >
                  {postEacAlert.isOverdue
                    ? 'Repeat Viral Load Overdue After EAC'
                    : 'Repeat Viral Load Due After EAC'}
                </h3>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                    postEacAlert.isOverdue
                      ? 'bg-rose-600 text-white'
                      : 'bg-amber-600 text-white'
                  )}
                >
                  {postEacAlert.daysSinceEacCompletion === 0
                    ? 'Completed EAC today'
                    : `${postEacAlert.daysSinceEacCompletion}d since EAC completed`}
                </span>
              </div>
              <p
                className={cn(
                  'mt-1 text-xs',
                  postEacAlert.isOverdue
                    ? 'text-rose-800 dark:text-rose-300/90'
                    : 'text-amber-800 dark:text-amber-300/90'
                )}
              >
                Client completed 3-session Enhanced Adherence Counseling on{' '}
                <strong>{formatDate(postEacAlert.eacCompletionDate)}</strong> following high VL (
                <strong>{postEacAlert.triggerVlResult.toLocaleString()} c/mL</strong>). No post-EAC
                repeat Viral Load result has been recorded yet.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={() => onRecordVisit(patient, 'Drug Pickup & VL Test')}
            className={cn(
              'shrink-0 gap-2 text-white',
              postEacAlert.isOverdue
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-amber-600 hover:bg-amber-700'
            )}
          >
            <TestTube className="h-4 w-4" />
            Record Repeat VL
          </Button>
        </div>
      )}

      {/* Header Info */}
      <div className="flex flex-col gap-6 lg:flex-row">
        <Card className="flex-1 p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
                <User className="h-8 w-8" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
                    {maskedName}
                  </h2>
                  {patient.isOtzPlus && (
                    <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold bg-fuchsia-100 dark:bg-fuchsia-950/60 text-fuchsia-800 dark:text-fuchsia-300 border border-fuchsia-200 dark:border-fuchsia-800 shadow-xs">
                      <Heart className="h-3 w-3 fill-fuchsia-600 text-fuchsia-600 dark:fill-fuchsia-400 dark:text-fuchsia-400" />
                      OTZ Plus ({patient.otzPlusType || 'Enrolled'})
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-1.5">
                  <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                    MH NO: {maskedClinicNo}
                  </p>
                  {(patient.viralLoadResult !== undefined || patient.lastVlResult !== undefined) && (
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold border',
                        ((patient.viralLoadResult ?? patient.lastVlResult) ?? 0) < 50
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                      )}
                    >
                      Latest VL: {(patient.viralLoadResult ?? patient.lastVlResult)?.toLocaleString()} c/mL
                      {patient.lastVlDate ? ` (${formatDate(patient.lastVlDate)})` : ''}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => onEdit(patient)}
                disabled={!isEditable(patient.createdAt)}
                title={isEditable(patient.createdAt) ? 'Edit Profile' : 'Edit locked (48h passed)'}
              >
                Edit Profile
              </Button>
              {onScheduleAppointment && (
                <Button variant="outline" size="sm" onClick={() => onScheduleAppointment(patient)}>
                  Schedule Appointment
                </Button>
              )}
              <Button size="sm" onClick={() => onRecordVisit(patient)}>
                Record Visit
              </Button>
            </div>
          </div>

          {/* Active EAC Progress Banner (if currently in counseling cycle) */}
          {activeEacTrack && (
            <div className="mt-5 rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/25 p-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="text-xs font-bold text-amber-950 dark:text-amber-200">
                    Active High-VL EAC Cycle (Trigger VL: {activeEacTrack.vlResult.toLocaleString()} c/mL)
                  </span>
                </div>
                {activeEacTrack.nextCounselingDate && (
                  <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    Next EAC: {formatDate(activeEacTrack.nextCounselingDate)}
                  </span>
                )}
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {[
                  { label: '1st Session', session: activeEacTrack.session1 },
                  { label: '2nd Session', session: activeEacTrack.session2 },
                  { label: '3rd Exit', session: activeEacTrack.session3 },
                ].map(({ label, session }) => {
                  const done = session?.status === 'Completed';
                  return (
                    <div
                      key={label}
                      className={cn(
                        'rounded-xl border px-2.5 py-2 text-xs',
                        done
                          ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                          : 'border-amber-200/70 dark:border-amber-800/50 bg-white/80 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300'
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{label}</span>
                        {done ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Clock className="h-3.5 w-3.5 text-amber-500" />
                        )}
                      </div>
                      <p className="mt-0.5 text-[10px] opacity-80">
                        {done ? formatDate(session.date) : 'Pending'}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* OTZ Plus Alert / Information Banner */}
          {patient.isOtzPlus && (
            <div className="mt-5 rounded-2xl border border-fuchsia-200 dark:border-fuchsia-800/60 bg-gradient-to-r from-fuchsia-50/80 via-pink-50/50 to-purple-50/60 dark:from-fuchsia-950/30 dark:via-pink-950/20 dark:to-purple-950/30 p-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-fuchsia-100 dark:bg-fuchsia-900/60 text-fuchsia-600 dark:text-fuchsia-300">
                    <Baby className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-fuchsia-950 dark:text-fuchsia-200 flex items-center gap-2">
                      OTZ Plus Profile &amp; Tracking
                      <span className="text-xs font-semibold text-fuchsia-700 dark:text-fuchsia-300 bg-fuchsia-100/80 dark:bg-fuchsia-900/50 px-2 py-0.5 rounded-md">
                        {patient.otzPlusType || 'Enrolled'}
                      </span>
                    </h4>
                    <div className="mt-1 flex flex-wrap gap-4 text-xs text-slate-700 dark:text-slate-300">
                      {patient.edd && (
                        <div>
                          <span className="font-semibold text-fuchsia-900 dark:text-fuchsia-300">EDD: </span>
                          <span className="font-medium">{formatDate(patient.edd)}</span>
                        </div>
                      )}
                      {patient.childDob && (
                        <div>
                          <span className="font-semibold text-fuchsia-900 dark:text-fuchsia-300">Child DOB: </span>
                          <span className="font-medium">{formatDate(patient.childDob)}</span>
                        </div>
                      )}
                      {patient.childFeedingMethod && (
                        <div>
                          <span className="font-semibold text-fuchsia-900 dark:text-fuchsia-300">Infant Feeding: </span>
                          <span className="font-medium">{patient.childFeedingMethod}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50 dark:bg-slate-800">
                <Calendar className="h-5 w-5 text-slate-400" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-400 uppercase tracking-wider">Age / Gender</p>
                <p className="font-medium text-slate-900 dark:text-white">{patient.age} years / {patient.gender}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50 dark:bg-slate-800">
                <Phone className="h-5 w-5 text-slate-400" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-400 uppercase tracking-wider">Phone Number</p>
                <p className="font-medium text-slate-900 dark:text-white">{maskedPhone}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50 dark:bg-slate-800">
                <MapPin className="h-5 w-5 text-slate-400" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-400 uppercase tracking-wider">Address</p>
                <p className="font-medium text-slate-900 dark:text-white">{patient.address || 'N/A'}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50 dark:bg-slate-800">
                <Clock className="h-5 w-5 text-slate-400" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-400 uppercase tracking-wider">OTZ Enrollment Date</p>
                <p className="font-medium text-slate-900 dark:text-white">{formatDate(patient.enrollmentDate)}</p>
              </div>
            </div>
          </div>
        </Card>

        <div className="flex flex-col gap-4 lg:w-80">
          <Card className="p-6">
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-400">Current Status</h3>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-600 dark:text-slate-300">ART STATUS</span>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-xs font-bold',
                    patient.ltfuStatus === 'Active'
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                  )}
                >
                  {patient.ltfuStatus}
                </span>
              </div>

              {/* OTZ Category */}
              {patient.gender === 'Female' && (
                <div className="flex items-center justify-between">
                  <span className="text-sm text-slate-600 dark:text-slate-300">OTZ Category</span>
                  {patient.isOtzPlus ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-100 dark:bg-fuchsia-950/60 text-fuchsia-800 dark:text-fuchsia-300 px-2 py-0.5 text-xs font-bold">
                      <Heart className="h-2.5 w-2.5 fill-current" />
                      OTZ Plus
                    </span>
                  ) : (
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Standard OTZ</span>
                  )}
                </div>
              )}

              {/* Baseline VL (Before Joining) */}
              <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
                <div className="flex flex-col">
                  <span className="text-sm text-slate-600 dark:text-slate-300">Baseline VL</span>
                  <span className="text-[10px] text-slate-400">(Before Joining OTZ)</span>
                </div>
                {patient.isBaselineNil || patient.baselineVlStatus === 'Nil' ? (
                  <span className="rounded-md bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-xs font-bold text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                    Nil (No Result)
                  </span>
                ) : patient.baselineVlResult !== undefined ? (
                  <div className="text-right">
                    <span
                      className={cn(
                        'text-xs font-bold',
                        patient.baselineVlResult < 50
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      )}
                    >
                      {patient.baselineVlResult.toLocaleString()} c/mL
                    </span>
                    {patient.baselineVlDate && (
                      <p className="text-[10px] text-slate-400">{formatDate(patient.baselineVlDate)}</p>
                    )}
                  </div>
                ) : (
                  <span className="text-xs text-slate-400">Not recorded</span>
                )}
              </div>

              {/* Latest Routine VL */}
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-600 dark:text-slate-300">Latest Routine VL</span>
                {patient.viralLoadResult !== undefined || patient.lastVlResult !== undefined ? (
                  <span
                    className={cn(
                      'text-xs font-bold',
                      ((patient.viralLoadResult ?? patient.lastVlResult) ?? 0) < 50
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    )}
                  >
                    {(patient.viralLoadResult ?? patient.lastVlResult)?.toLocaleString()} copies/mL
                  </span>
                ) : (
                  <span className="text-xs text-slate-400">Pending / No Record</span>
                )}
              </div>

              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-600 dark:text-slate-300">VL Status</span>
                {(() => {
                  const status = getPatientVlStatus(patient);
                  if (status === 'Suppressed') {
                    return (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" />
                        Suppressed (&lt;50)
                      </span>
                    );
                  }
                  if (status === 'Unsuppressed') {
                    return (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 dark:text-rose-400">
                        <AlertCircle className="h-3 w-3" />
                        Unsuppressed (&ge;50)
                      </span>
                    );
                  }
                  return (
                    <span className="text-xs font-medium text-amber-600 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-800">
                      Pending Test
                    </span>
                  );
                })()}
              </div>

              {patient.lastVlDate && (
                <div className="flex items-center justify-between">
                  <span className="text-sm text-slate-600 dark:text-slate-300">VL Test Date</span>
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {formatDate(patient.lastVlDate)}
                  </span>
                </div>
              )}

              {patient.lastOutreachDate && (
                <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
                  <span className="text-sm text-slate-600 dark:text-slate-300">Last Outreach</span>
                  <div className="text-right">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {patient.lastOutreachOutcome || 'Contacted'}
                    </p>
                    <p className="text-[10px] text-slate-400">{formatDate(patient.lastOutreachDate)}</p>
                  </div>
                </div>
              )}

              {isAboutToGraduate && patient.ltfuStatus === 'Active' && (
                <div className="flex items-center gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 p-3 text-amber-700 dark:text-amber-300">
                  <GraduationCap className="h-5 w-5" />
                  <span className="text-xs font-bold">About to Graduate (Age {patient.age})</span>
                </div>
              )}
            </div>

            <div className="mt-6 pt-6 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <Button
                variant="outline"
                className="w-full gap-2 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 border-rose-100 dark:border-rose-900/50"
                onClick={() => onTransferOut(patient)}
                disabled={patient.ltfuStatus === 'Transferred Out'}
              >
                <ArrowRightLeft className="h-4 w-4" />
                Transfer Out Client
              </Button>

              {patient.ltfuStatus !== 'Active' && (
                <Button
                  variant="outline"
                  className="w-full gap-2 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:text-emerald-700 border-emerald-100 dark:border-emerald-900/50"
                  onClick={() => onActivate(patient)}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Reactivate Client
                </Button>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Viral Load Trend Chart & History Card */}
      <Card className="p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Viral Load Trajectory &amp; History
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Longitudinal VL results against the &lt;50 c/mL suppression target.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {vlTrendSummary && (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold border',
                  vlTrendSummary.trend === 'suppressed'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : vlTrendSummary.trend === 'improving'
                    ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                    : vlTrendSummary.trend === 'rising'
                    ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                )}
              >
                {vlTrendSummary.trend === 'suppressed' && <CheckCircle2 className="h-3.5 w-3.5" />}
                {vlTrendSummary.trend === 'improving' && <TrendingDown className="h-3.5 w-3.5" />}
                {vlTrendSummary.trend === 'rising' && <TrendingUp className="h-3.5 w-3.5" />}
                {vlTrendSummary.trend === 'suppressed'
                  ? 'Virally Suppressed'
                  : vlTrendSummary.trend === 'improving'
                  ? 'Declining Toward Target'
                  : vlTrendSummary.trend === 'rising'
                  ? 'VL Increasing — Review Adherence'
                  : 'Single / Unchanged Reading'}
              </span>
            )}
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => onRecordVisit(patient, 'Drug Pickup & VL Test')}
            >
              <TestTube className="h-3.5 w-3.5" />
              Record VL Test
            </Button>
          </div>
        </div>

        {vlHistory.length === 0 ? (
          <div className="py-10 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 mb-3">
              <TestTube className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              No Viral Load results recorded yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Record a Viral Load test visit or enter a lab result to start tracking suppression trends.
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {/* Compact KPI Strip */}
            {vlTrendSummary && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Results Recorded</p>
                  <p className="text-lg font-bold text-slate-900 dark:text-white">{vlHistory.length}</p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Latest VL</p>
                  <p
                    className={cn(
                      'text-lg font-bold',
                      vlTrendSummary.latest.suppressed
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    )}
                  >
                    {vlTrendSummary.latest.value.toLocaleString()} <span className="text-xs font-normal">c/mL</span>
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Lowest Recorded</p>
                  <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                    {vlTrendSummary.lowest.toLocaleString()} <span className="text-xs font-normal">c/mL</span>
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Last Test Date</p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                    {formatDate(vlTrendSummary.latest.date)}
                  </p>
                </div>
              </div>
            )}

            {/* Recharts Area/Line Trend Chart */}
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={vlHistory}
                  margin={{ top: 14, right: 20, left: 4, bottom: 8 }}
                >
                  <defs>
                    <linearGradient id="vlAreaGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#e2e8f0"
                    opacity={0.5}
                  />
                  <XAxis
                    dataKey="shortDate"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#64748b', fontSize: 12 }}
                    dy={8}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    tickFormatter={(val: number) =>
                      val >= 1000 ? `${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}k` : String(val)
                    }
                    domain={[0, (dataMax: number) => Math.max(100, Math.ceil(dataMax * 1.15))]}
                  />
                  <Tooltip content={<CustomVlTooltip />} />
                  <ReferenceLine
                    y={50}
                    stroke="#10b981"
                    strokeDasharray="5 5"
                    strokeWidth={1.5}
                    label={{
                      value: 'Suppressed (<50)',
                      position: 'insideTopRight',
                      fill: '#10b981',
                      fontSize: 11,
                      fontWeight: 600,
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="#4f46e5"
                    strokeWidth={2.5}
                    fill="url(#vlAreaGradient)"
                    dot={(props: any) => {
                      const { cx, cy, payload } = props;
                      if (cx == null || cy == null) return <g key={payload?.id} />;
                      const fill = payload.suppressed ? '#10b981' : '#e11d48';
                      return (
                        <circle
                          key={payload.id}
                          cx={cx}
                          cy={cy}
                          r={5.5}
                          fill={fill}
                          stroke="#ffffff"
                          strokeWidth={2}
                        />
                      );
                    }}
                    activeDot={{ r: 7, strokeWidth: 2, stroke: '#ffffff' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {/* Chronological VL Milestone Chips */}
            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              {vlHistory.map((pt) => (
                <div
                  key={pt.id}
                  className={cn(
                    'flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs',
                    pt.suppressed
                      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30'
                      : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/30'
                  )}
                >
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {formatDate(pt.date)}
                  </span>
                  <span
                    className={cn(
                      'font-bold',
                      pt.suppressed
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-rose-700 dark:text-rose-300'
                    )}
                  >
                    {pt.value.toLocaleString()} c/mL
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                    {pt.source}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* Appointments History Section */}
      {appointments.length > 0 && (
        <Card className="p-0 overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 p-6 bg-indigo-50/50 dark:bg-indigo-950/25">
            <Calendar className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Appointments</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-6 py-4">Date</th>
                  <th className="px-6 py-4">Type</th>
                  <th className="px-6 py-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                {appointments.map((apt) => (
                  <tr key={apt.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="whitespace-nowrap px-6 py-4 font-medium text-slate-900 dark:text-white">
                      {formatDate(apt.date)}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <span className="inline-flex items-center rounded-full bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                        {apt.type || 'Clinic Visit'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium',
                          apt.status === 'Completed'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                            : apt.status === 'Missed'
                            ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                        )}
                      >
                        {apt.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Clinical History Table */}
      <Card className="p-0 overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 p-6">
          <History className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">Clinical History</h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-6 py-4">Date</th>
                <th className="px-6 py-4">Visit Type</th>
                <th className="px-6 py-4">VL Result</th>
                <th className="px-6 py-4">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center text-slate-400">
                    <div className="flex flex-col items-center gap-2">
                      <div className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
                      Loading history...
                    </div>
                  </td>
                </tr>
              ) : displayVisits.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center text-slate-400">
                    <div className="flex flex-col items-center gap-2">
                      <FileText className="h-8 w-8 opacity-20" />
                      No clinical history found for this patient.
                    </div>
                  </td>
                </tr>
              ) : (
                displayVisits.map((visit) => (
                  <tr key={visit.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="whitespace-nowrap px-6 py-4 font-medium text-slate-900 dark:text-white">
                      {formatDate(visit.date)}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <span className="inline-flex items-center rounded-full bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                        {visit.type}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      {visit.vlResult !== undefined ? (
                        <span
                          className={cn(
                            'font-bold',
                            visit.vlResult < 50
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          )}
                        >
                          {visit.vlResult.toLocaleString()} c/mL
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                      {visit.notes || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
