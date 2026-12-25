/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useMemo } from 'react';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { Patient, CounselingTrack, Visit } from '../types';
import {
  formatDate,
  cn,
  calculateVlMetrics,
  getPostEacRepeatVlQueue,
} from '../utils';
import {
  TestTube,
  Search,
  Plus,
  CheckCircle2,
  Clock,
  AlertCircle,
  MessageSquare,
  Calendar,
  ChevronRight,
  Bell,
  FlaskConical,
  Eye,
} from 'lucide-react';
import { updateCounselingTrack } from '../services/firestoreService';
import { Modal } from './ui/Modal';
import { useToast } from '../contexts/ToastContext';
import { useSettings } from '../contexts/SettingsContext';

interface ViralLoadManagerProps {
  patients: Patient[];
  tracks: CounselingTrack[];
  visits?: Visit[];
  onRecordVl: (patient: Patient, type?: string) => void;
  onSelectPatient?: (patient: Patient) => void;
}

export function ViralLoadManager({
  patients,
  tracks,
  visits = [],
  onRecordVl,
  onSelectPatient,
}: ViralLoadManagerProps) {
  const toast = useToast();
  const { maskText } = useSettings();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'Repeat VL Due' | 'Pending' | 'Completed' | 'All'>('Pending');
  const [isPatientSelectOpen, setIsPatientSelectOpen] = useState(false);
  const [patientSearch, setPatientSearch] = useState('');

  const vlMetrics = useMemo(
    () => calculateVlMetrics(patients.filter((p) => p.ltfuStatus === 'Active')),
    [patients]
  );

  const postEacDueList = useMemo(
    () => getPostEacRepeatVlQueue(patients, tracks, visits),
    [patients, tracks, visits]
  );

  const filteredPostEacDue = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return postEacDueList;
    return postEacDueList.filter(({ patient }) => {
      const name = `${patient.firstName} ${patient.lastName}`.toLowerCase();
      return (
        name.includes(q) ||
        (patient.clinicNumber || '').toLowerCase().includes(q) ||
        (patient.phone || '').toLowerCase().includes(q)
      );
    });
  }, [postEacDueList, search]);

  const filteredTracks = useMemo(() => {
    return tracks
      .filter((track) => {
        const q = search.trim().toLowerCase();
        const matchesSearch =
          !q ||
          track.patientName.toLowerCase().includes(q) ||
          track.clinicNumber.toLowerCase().includes(q);

        if (filter === 'All') return matchesSearch;
        if (filter === 'Pending') return matchesSearch && !track.completed;
        if (filter === 'Completed') return matchesSearch && track.completed;
        return matchesSearch;
      })
      .sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime());
  }, [tracks, search, filter]);

  const availablePatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    return patients
      .filter(
        (p) =>
          p.firstName.toLowerCase().includes(q) ||
          p.lastName.toLowerCase().includes(q) ||
          p.clinicNumber.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [patients, patientSearch]);

  const handleUpdateSession = async (
    track: CounselingTrack,
    sessionNum: 1 | 2 | 3,
    status: 'Completed'
  ) => {
    const updatedTrack = { ...track };
    const sessionKey = `session${sessionNum}` as 'session1' | 'session2' | 'session3';

    updatedTrack[sessionKey] = {
      ...updatedTrack[sessionKey],
      status,
      date: new Date().toISOString().split('T')[0],
    };

    const isNowComplete =
      updatedTrack.session1.status === 'Completed' &&
      updatedTrack.session2.status === 'Completed' &&
      updatedTrack.session3.status === 'Completed';

    if (isNowComplete) {
      updatedTrack.completed = true;
      updatedTrack.completionDate = new Date().toISOString().split('T')[0];
    }

    if (track.id) {
      try {
        await updateCounselingTrack(track.id, updatedTrack);
        if (isNowComplete) {
          toast.success(
            `EAC cycle completed for ${maskText(track.patientName, 'name')}. Client is now flagged for Repeat VL.`
          );
        } else {
          toast.success(`Marked EAC Session ${sessionNum} completed.`);
        }
      } catch (err) {
        console.error('Error updating counseling track:', err);
        toast.error('Failed to update EAC session. Please try again.');
      }
    }
  };

  const getProgress = (track: CounselingTrack) => {
    let completed = 0;
    if (track.session1.status === 'Completed') completed++;
    if (track.session2.status === 'Completed') completed++;
    if (track.session3.status === 'Completed') completed++;
    return (completed / 3) * 100;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Viral Load &amp; Counseling
          </h1>
          <p className="text-slate-500 dark:text-slate-400">
            Track unsuppressed clients through EAC and catch post-EAC Repeat Viral Load due dates.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={filter === 'Repeat VL Due' ? 'primary' : 'outline'}
            onClick={() => setFilter('Repeat VL Due')}
            className="gap-2"
          >
            <Bell className="h-4 w-4" />
            <span>Repeat VL Alerts</span>
            {postEacDueList.length > 0 && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[11px] font-bold',
                  filter === 'Repeat VL Due'
                    ? 'bg-white/20 text-white'
                    : 'bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300'
                )}
              >
                {postEacDueList.length}
              </span>
            )}
          </Button>
          <Button onClick={() => setIsPatientSelectOpen(true)} className="gap-2">
            <Plus className="h-4 w-4" />
            Record New VL
          </Button>
        </div>
      </div>

      {/* High-Priority Post-EAC Repeat VL Banner */}
      {postEacDueList.length > 0 && filter !== 'Repeat VL Due' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/80 dark:bg-amber-950/30 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300">
              <FlaskConical className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-amber-950 dark:text-amber-200">
                {postEacDueList.length} high-VL client{postEacDueList.length === 1 ? '' : 's'} completed EAC and{' '}
                {postEacDueList.length === 1 ? 'is' : 'are'} due for a Repeat Viral Load test
              </p>
              <p className="text-xs text-amber-800/90 dark:text-amber-300/80">
                {postEacDueList.filter((i) => i.alert.isOverdue).length} overdue by 30+ days since completing 3-session counseling.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setFilter('Repeat VL Due')}
            className="shrink-0 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50"
          >
            View Repeat VL Queue
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="p-6 lg:col-span-2">
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Search by name or clinic number..."
                className="pl-10"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 dark:border-slate-800 p-1 bg-slate-50/70 dark:bg-slate-800/50">
              {(['Repeat VL Due', 'Pending', 'Completed', 'All'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap',
                    filter === f
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
                  )}
                >
                  <span>{f}</span>
                  {f === 'Repeat VL Due' && postEacDueList.length > 0 && (
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.2 text-[10px] font-bold',
                        filter === f
                          ? 'bg-white/25 text-white'
                          : 'bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300'
                      )}
                    >
                      {postEacDueList.length}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {filter === 'Repeat VL Due' ? (
            <div className="space-y-3">
              {filteredPostEacDue.length === 0 ? (
                <div className="py-12 text-center text-slate-400">
                  <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500/40" />
                  <p className="mt-2 font-medium text-slate-600 dark:text-slate-300">
                    No post-EAC clients awaiting Repeat Viral Load.
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Clients who complete all 3 EAC sessions without a follow-up VL will appear here automatically.
                  </p>
                </div>
              ) : (
                filteredPostEacDue.map(({ patient, alert }) => (
                  <div
                    key={patient.id}
                    className={cn(
                      'rounded-2xl border p-5 transition-all hover:shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4',
                      alert.isOverdue
                        ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20'
                        : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20'
                    )}
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-bold text-slate-900 dark:text-white truncate">
                          {maskText(`${patient.firstName} ${patient.lastName}`, 'name')}
                        </h3>
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                          #{maskText(patient.clinicNumber, 'id')}
                        </span>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                            alert.isOverdue
                              ? 'bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300'
                              : 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300'
                          )}
                        >
                          <Clock className="h-3 w-3" />
                          {alert.isOverdue
                            ? `Overdue (${alert.daysSinceEacCompletion}d post-EAC)`
                            : alert.daysSinceEacCompletion === 0
                            ? 'Due today (EAC completed)'
                            : `Due now (${alert.daysSinceEacCompletion}d post-EAC)`}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                        <span>
                          Trigger VL:{' '}
                          <strong className="text-rose-600 dark:text-rose-400">
                            {alert.triggerVlResult.toLocaleString()} c/mL
                          </strong>
                        </span>
                        <span>EAC Completed: {formatDate(alert.eacCompletionDate)}</span>
                        {patient.phone && (
                          <span>Phone: {maskText(patient.phone, 'phone')}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        onClick={() => onRecordVl(patient, 'Drug Pickup & VL Test')}
                        className="gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
                      >
                        <TestTube className="h-3.5 w-3.5" />
                        Record Repeat VL
                      </Button>
                      {onSelectPatient && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onSelectPatient(patient)}
                          className="gap-1"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Profile
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredTracks.length === 0 ? (
                <div className="py-12 text-center text-slate-400">
                  <TestTube className="mx-auto h-12 w-12 opacity-20" />
                  <p className="mt-2">No counseling tracks found.</p>
                </div>
              ) : (
                filteredTracks.map((track) => {
                  const matchedPatient = patients.find((p) => p.id === track.patientId);
                  const isDueRepeat = postEacDueList.some((item) => item.patient.id === track.patientId);

                  return (
                    <div
                      key={track.id}
                      className="group relative overflow-hidden rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 transition-all hover:border-indigo-100 dark:hover:border-indigo-800 hover:shadow-md"
                    >
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-bold text-slate-900 dark:text-white">
                              {maskText(track.patientName, 'name')}
                            </h3>
                            <span className="text-xs font-medium text-slate-400">
                              #{maskText(track.clinicNumber, 'id')}
                            </span>
                            {isDueRepeat && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-900/50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                <FlaskConical className="h-3 w-3" />
                                Repeat VL Due
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
                            <span className="flex items-center gap-1">
                              <AlertCircle className="h-3 w-3 text-rose-500" />
                              VL:{' '}
                              <span className="font-bold text-rose-600 dark:text-rose-400">
                                {track.vlResult.toLocaleString()} c/mL
                              </span>
                            </span>
                            <span className="flex items-center gap-1">
                              <Calendar className="h-3 w-3" />
                              Started: {formatDate(track.startDate)}
                            </span>
                            {track.nextCounselingDate && !track.completed && (
                              <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold">
                                <Calendar className="h-3 w-3" />
                                Next Appt: {formatDate(track.nextCounselingDate)}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          {matchedPatient && isDueRepeat && (
                            <Button
                              size="sm"
                              onClick={() => onRecordVl(matchedPatient, 'Drug Pickup & VL Test')}
                              className="gap-1.5 text-xs"
                            >
                              <TestTube className="h-3.5 w-3.5" />
                              Record Repeat VL
                            </Button>
                          )}
                          {matchedPatient && onSelectPatient && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => onSelectPatient(matchedPatient)}
                              className="text-xs"
                            >
                              View
                            </Button>
                          )}
                          <div className="flex items-center gap-2">
                            <div className="text-right">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                Progress
                              </p>
                              <p className="text-sm font-bold text-indigo-600 dark:text-indigo-400">
                                {Math.round(getProgress(track))}%
                              </p>
                            </div>
                            <div className="h-10 w-10 rounded-full border-2 border-slate-100 dark:border-slate-800 p-1">
                              <div
                                className="h-full w-full rounded-full bg-indigo-600 transition-all"
                                style={{ clipPath: `inset(${100 - getProgress(track)}% 0 0 0)` }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
                        {/* Session 1 */}
                        <div
                          className={cn(
                            'rounded-xl border p-4 transition-all',
                            track.session1.status === 'Completed'
                              ? 'border-emerald-100 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/25'
                              : 'border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40'
                          )}
                        >
                          <div className="mb-2 flex items-center justify-between">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              1st Online
                            </span>
                            {track.session1.status === 'Completed' ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Clock className="h-4 w-4 text-slate-400" />
                            )}
                          </div>
                          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Initial Counseling
                          </p>
                          {track.session1.status === 'Pending' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="mt-3 w-full h-8 text-[10px] font-bold"
                              onClick={() => handleUpdateSession(track, 1, 'Completed')}
                            >
                              Mark Done
                            </Button>
                          ) : (
                            <p className="mt-3 text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                              Done: {formatDate(track.session1.date)}
                            </p>
                          )}
                        </div>

                        {/* Session 2 */}
                        <div
                          className={cn(
                            'rounded-xl border p-4 transition-all',
                            track.session2.status === 'Completed'
                              ? 'border-emerald-100 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/25'
                              : 'border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40'
                          )}
                        >
                          <div className="mb-2 flex items-center justify-between">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              2nd Online
                            </span>
                            {track.session2.status === 'Completed' ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Clock className="h-4 w-4 text-slate-400" />
                            )}
                          </div>
                          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Follow-up Session
                          </p>
                          {track.session2.status === 'Pending' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="mt-3 w-full h-8 text-[10px] font-bold"
                              disabled={track.session1.status !== 'Completed'}
                              onClick={() => handleUpdateSession(track, 2, 'Completed')}
                            >
                              Mark Done
                            </Button>
                          ) : (
                            <p className="mt-3 text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                              Done: {formatDate(track.session2.date)}
                            </p>
                          )}
                        </div>

                        {/* Session 3 */}
                        <div
                          className={cn(
                            'rounded-xl border p-4 transition-all',
                            track.session3.status === 'Completed'
                              ? 'border-emerald-100 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/25'
                              : 'border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40'
                          )}
                        >
                          <div className="mb-2 flex items-center justify-between">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              Final Clinic
                            </span>
                            {track.session3.status === 'Completed' ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Clock className="h-4 w-4 text-slate-400" />
                            )}
                          </div>
                          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Exit Counseling
                          </p>
                          {track.session3.status === 'Pending' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="mt-3 w-full h-8 text-[10px] font-bold"
                              disabled={track.session2.status !== 'Completed'}
                              onClick={() => handleUpdateSession(track, 3, 'Completed')}
                            >
                              Mark Done
                            </Button>
                          ) : (
                            <p className="mt-3 text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                              Done: {formatDate(track.session3.date)}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card className="p-6">
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-400">
              Quick Actions
            </h3>
            <div className="space-y-3">
              <Button
                className="w-full justify-start gap-3 bg-indigo-600"
                onClick={() => setIsPatientSelectOpen(true)}
              >
                <Plus className="h-4 w-4" />
                Record New VL Result
              </Button>
              <Button
                variant="outline"
                className="w-full justify-start gap-3"
                onClick={() => {
                  const pending = tracks.filter(
                    (t) => !t.completed && t.session1.status === 'Pending'
                  );
                  if (pending.length > 0) {
                    toast.info(
                      `Queued counseling reminders for ${pending.length} pending clients.`
                    );
                  } else {
                    toast.warning('No pending counseling reminders to send.');
                  }
                }}
              >
                <MessageSquare className="h-4 w-4" />
                Send Online Reminder
              </Button>
            </div>
          </Card>

          <Card className="p-6">
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-400">
              VL Suppression Overview
            </h3>
            <div className="space-y-4">
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-900/20 p-3.5 border border-emerald-100 dark:border-emerald-900/30">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                    Suppressed (&lt;50 c/mL)
                  </span>
                  <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    {vlMetrics.suppressionRate}% ({vlMetrics.suppressed})
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-emerald-200 dark:bg-emerald-950 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all"
                    style={{ width: `${vlMetrics.suppressionRate}%` }}
                  />
                </div>
              </div>

              <div className="rounded-xl bg-rose-50 dark:bg-rose-900/20 p-3.5 border border-rose-100 dark:border-rose-900/30">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-rose-800 dark:text-rose-300">
                    Unsuppressed (&ge;50 c/mL)
                  </span>
                  <span className="text-sm font-bold text-rose-700 dark:text-rose-400">
                    {vlMetrics.unsuppressionRate}% ({vlMetrics.unsuppressed})
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-rose-200 dark:bg-rose-950 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-rose-600 transition-all"
                    style={{ width: `${vlMetrics.unsuppressionRate}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1">
                <span>Tested: {vlMetrics.tested} clients</span>
                <span>Pending VL: {vlMetrics.pending}</span>
              </div>
            </div>
          </Card>

          <Card className="p-6">
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-400">
              Counseling &amp; Repeat VL Summary
            </h3>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-600 dark:text-slate-300">Active EAC Tracks</span>
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  {tracks.filter((t) => !t.completed).length}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-600 dark:text-slate-300">
                  Post-EAC Repeat VL Due
                </span>
                <span className="text-sm font-bold text-rose-600 dark:text-rose-400">
                  {postEacDueList.length}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-600 dark:text-slate-300">
                  Completed (This Month)
                </span>
                <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                  {
                    tracks.filter(
                      (t) =>
                        t.completed &&
                        t.completionDate?.startsWith(new Date().toISOString().slice(0, 7))
                    ).length
                  }
                </span>
              </div>
              <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400 font-medium">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {tracks.filter((t) => !t.completed && t.session1.status === 'Pending').length}{' '}
                  clients need 1st counseling
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>

      <Modal
        isOpen={isPatientSelectOpen}
        onClose={() => setIsPatientSelectOpen(false)}
        title="Select Patient for VL Record"
        size="md"
      >
        <div className="space-y-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Search patient by name or clinic number..."
              className="pl-10"
              value={patientSearch}
              onChange={(e) => setPatientSearch(e.target.value)}
              autoFocus
            />
          </div>
          <div className="space-y-2">
            {availablePatients.map((patient) => (
              <button
                key={patient.id}
                onClick={() => {
                  onRecordVl(patient, 'Drug Pickup & VL Test');
                  setIsPatientSelectOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl border border-slate-100 dark:border-slate-800 p-4 text-left transition-all hover:border-indigo-100 dark:hover:border-indigo-800 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30 cursor-pointer"
              >
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">
                    {maskText(`${patient.firstName} ${patient.lastName}`, 'name')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    MH NO: {maskText(patient.clinicNumber, 'id')}
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </button>
            ))}
            {availablePatients.length === 0 && (
              <p className="py-8 text-center text-sm text-slate-500">
                No patients found matching your search.
              </p>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
