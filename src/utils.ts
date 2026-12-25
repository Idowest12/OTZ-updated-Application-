/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { format, parseISO, differenceInDays, isValid } from 'date-fns';
import type { Patient, Visit, CounselingTrack } from './types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(date: string | Date | undefined) {
  if (!date) return 'N/A';
  const d = typeof date === 'string' ? parseISO(date) : date;
  if (!isValid(d)) return typeof date === 'string' ? date : 'N/A';
  return format(d, 'MMM d, yyyy');
}

export function getDaysUntil(date: string | undefined) {
  if (!date) return null;
  const d = parseISO(date);
  const today = new Date();
  return differenceInDays(d, today);
}

export function getLtfuStatus(lastVisitDate: string | undefined, thresholdDays = 90) {
  if (!lastVisitDate) return 'Active';
  const d = parseISO(lastVisitDate);
  const today = new Date();
  const daysSinceLastVisit = differenceInDays(today, d);
  return daysSinceLastVisit > thresholdDays ? 'LTFU' : 'Active';
}

export function maskName(name: string | undefined, privacyMode: boolean): string {
  if (!name) return 'N/A';
  if (!privacyMode) return name;
  const parts = name.trim().split(/\s+/);
  return parts
    .map((part) => {
      if (part.length <= 1) return part;
      return part[0] + '*'.repeat(Math.max(1, part.length - 1));
    })
    .join(' ');
}

export function maskPhone(phone: string | undefined, privacyMode: boolean): string {
  if (!phone) return 'N/A';
  if (!privacyMode) return phone;
  if (phone.length <= 4) return '***';
  const visibleLast = phone.slice(-4);
  const prefix = phone.slice(0, 3);
  return `${prefix} **** ${visibleLast}`;
}

export function maskId(idStr: string | undefined, privacyMode: boolean): string {
  if (!idStr) return 'N/A';
  if (!privacyMode) return idStr;
  if (idStr.length <= 4) return '***';
  return idStr.slice(0, 2) + '*'.repeat(Math.max(2, idStr.length - 4)) + idStr.slice(-2);
}

export type VLSuppressionStatus = 'Suppressed' | 'Unsuppressed' | 'Pending';

export interface VLMetrics {
  suppressed: number;
  unsuppressed: number;
  pending: number;
  tested: number;
  suppressionRate: number;
  unsuppressionRate: number;
  total: number;
  coverageRate: number;
}

/**
 * Determines exact viral load suppression status for a patient.
 * Suppressed is strictly < 50 c/mL (or explicit boolean true).
 * Unsuppressed is >= 50 c/mL (or explicit boolean false).
 * Pending is when no valid viral load result has been recorded yet.
 */
export function getPatientVlStatus(patient: {
  vlSuppressed?: boolean | null;
  lastVlResult?: number | string | null;
  viralLoadResult?: number | string | null;
  baselineVlResult?: number | string | null;
  isBaselineNil?: boolean | null;
  baselineVlStatus?: string | null;
}): VLSuppressionStatus {
  // 1. Explicit boolean on patient record
  if (patient.vlSuppressed === true) return 'Suppressed';
  if (patient.vlSuppressed === false) return 'Unsuppressed';

  // 2. Latest routine VL result
  const routineVl = patient.lastVlResult ?? patient.viralLoadResult;
  if (routineVl !== undefined && routineVl !== null && routineVl !== '') {
    const num = Number(routineVl);
    if (!isNaN(num)) {
      return num < 50 ? 'Suppressed' : 'Unsuppressed';
    }
  }

  // 3. Baseline VL if routine test is not yet performed
  if (!patient.isBaselineNil && patient.baselineVlStatus !== 'Nil' && patient.baselineVlResult !== undefined && patient.baselineVlResult !== null && patient.baselineVlResult !== '') {
    const num = Number(patient.baselineVlResult);
    if (!isNaN(num)) {
      return num < 50 ? 'Suppressed' : 'Unsuppressed';
    }
  }

  return 'Pending';
}

/**
 * Accurately calculates viral load metrics and percentage rates.
 * The suppression rate is calculated solely among tested clients (tested = suppressed + unsuppressed).
 * The coverage rate is calculated as the proportion of eligible clients tested (tested / total).
 * Pending clients are not miscalculated as unsuppressed.
 */
export function calculateVlMetrics(patients: Array<any>): VLMetrics {
  let suppressed = 0;
  let unsuppressed = 0;
  let pending = 0;

  for (const p of patients) {
    const status = getPatientVlStatus(p);
    if (status === 'Suppressed') {
      suppressed++;
    } else if (status === 'Unsuppressed') {
      unsuppressed++;
    } else {
      pending++;
    }
  }

  const tested = suppressed + unsuppressed;
  const suppressionRate = tested > 0 ? Math.round((suppressed / tested) * 100) : 0;
  const unsuppressionRate = tested > 0 ? 100 - suppressionRate : 0;
  const coverageRate = patients.length > 0 ? Math.round((tested / patients.length) * 100) : 0;

  return {
    suppressed,
    unsuppressed,
    pending,
    tested,
    suppressionRate,
    unsuppressionRate,
    total: patients.length,
    coverageRate,
  };
}

export interface PostEacRepeatVlAlert {
  isDue: boolean;
  isOverdue: boolean;
  daysSinceEacCompletion: number;
  eacCompletionDate: string;
  triggerVlResult: number;
  track: CounselingTrack;
}

export interface PostEacRepeatVlQueueItem {
  patient: Patient;
  alert: PostEacRepeatVlAlert;
}

function normalizeIsoDate(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  const parsed = parseISO(trimmed);
  if (isValid(parsed)) return format(parsed, 'yyyy-MM-dd');
  return '';
}

/**
 * Flags high-VL clients who completed their 3-session EAC counseling cycle
 * and have NOT yet recorded a follow-up (repeat) Viral Load test afterward.
 * Clients become due immediately upon EAC completion and overdue after 30 days.
 */
export function getPostEacRepeatVlStatus(
  patient: Patient,
  tracks: CounselingTrack[],
  visits: Visit[] = []
): PostEacRepeatVlAlert | null {
  if (!patient.id || patient.ltfuStatus !== 'Active') return null;

  const completedTracks = tracks
    .filter(
      (t) =>
        t.patientId === patient.id &&
        (t.completed ||
          (t.session1?.status === 'Completed' &&
            t.session2?.status === 'Completed' &&
            t.session3?.status === 'Completed'))
    )
    .map((t) => ({
      track: t,
      completionDate:
        normalizeIsoDate(t.completionDate) ||
        normalizeIsoDate(t.session3?.date) ||
        normalizeIsoDate(t.startDate),
    }))
    .filter((item) => Boolean(item.completionDate))
    .sort((a, b) => b.completionDate.localeCompare(a.completionDate));

  if (completedTracks.length === 0) return null;

  const latest = completedTracks[0];
  const eacCompletionDate = latest.completionDate;

  // Check if a repeat VL test has already been recorded after EAC completion
  const patientLastVlVal = patient.lastVlResult ?? patient.viralLoadResult;
  const patientLastVlDate = normalizeIsoDate(patient.lastVlDate);
  const hasPostEacPatientVl =
    patientLastVlVal !== undefined &&
    patientLastVlVal !== null &&
    !isNaN(Number(patientLastVlVal)) &&
    Boolean(patientLastVlDate) &&
    (patientLastVlDate > eacCompletionDate ||
      (patientLastVlDate === eacCompletionDate &&
        Number(patientLastVlVal) !== Number(latest.track.vlResult)));

  if (hasPostEacPatientVl) return null;

  const hasPostEacVisitVl = visits.some((v) => {
    if (v.patientId !== patient.id) return false;
    if (v.vlResult === undefined || v.vlResult === null || String(v.vlResult) === '') return false;
    const visitDate = normalizeIsoDate(v.date);
    if (!visitDate) return false;
    if (visitDate > eacCompletionDate) return true;
    return visitDate === eacCompletionDate && Number(v.vlResult) !== Number(latest.track.vlResult);
  });

  if (hasPostEacVisitVl) return null;

  const parsedCompletion = parseISO(eacCompletionDate);
  const daysSinceEacCompletion = isValid(parsedCompletion)
    ? Math.max(0, differenceInDays(new Date(), parsedCompletion))
    : 0;

  return {
    isDue: true,
    isOverdue: daysSinceEacCompletion >= 30,
    daysSinceEacCompletion,
    eacCompletionDate,
    triggerVlResult: Number(latest.track.vlResult) || 0,
    track: latest.track,
  };
}

export function getPostEacRepeatVlQueue(
  patients: Patient[],
  tracks: CounselingTrack[],
  visits: Visit[] = []
): PostEacRepeatVlQueueItem[] {
  const queue: PostEacRepeatVlQueueItem[] = [];
  for (const patient of patients) {
    const alert = getPostEacRepeatVlStatus(patient, tracks, visits);
    if (alert) {
      queue.push({ patient, alert });
    }
  }
  return queue.sort(
    (a, b) => b.alert.daysSinceEacCompletion - a.alert.daysSinceEacCompletion
  );
}

export interface VlHistoryPoint {
  id: string;
  date: string;
  shortDate: string;
  value: number;
  source: 'Baseline' | 'Routine VL' | 'Post-EAC Repeat';
  suppressed: boolean;
  notes?: string;
}

/**
 * Builds a clean chronological Viral Load history for a patient by combining
 * their baseline VL, recorded visit VL results, and latest summary VL result.
 */
export function buildPatientVlHistory(
  patient: Patient,
  visits: Visit[],
  tracks: CounselingTrack[] = []
): VlHistoryPoint[] {
  const rawPoints: VlHistoryPoint[] = [];

  const completedEacDates = tracks
    .filter((t) => t.patientId === patient.id && (t.completed || t.session3?.status === 'Completed'))
    .map((t) => normalizeIsoDate(t.completionDate) || normalizeIsoDate(t.session3?.date))
    .filter(Boolean)
    .sort();

  const isPostEacDate = (isoDate: string) =>
    completedEacDates.some((eacDate) => isoDate >= eacDate);

  // 1. Baseline VL (if recorded and not Nil)
  if (
    !patient.isBaselineNil &&
    patient.baselineVlStatus !== 'Nil' &&
    patient.baselineVlResult !== undefined &&
    patient.baselineVlResult !== null &&
    String(patient.baselineVlResult) !== ''
  ) {
    const val = Number(patient.baselineVlResult);
    if (!isNaN(val)) {
      const iso =
        normalizeIsoDate(patient.baselineVlDate) ||
        normalizeIsoDate(patient.enrollmentDate) ||
        '';
      if (iso) {
        const parsed = parseISO(iso);
        rawPoints.push({
          id: `baseline-${iso}`,
          date: iso,
          shortDate: isValid(parsed) ? format(parsed, 'MMM yyyy') : iso,
          value: val,
          source: 'Baseline',
          suppressed: val < 50,
          notes: 'Baseline Viral Load before/at OTZ enrollment',
        });
      }
    }
  }

  // 2. Visit VL entries
  for (const v of visits) {
    if (v.vlResult === undefined || v.vlResult === null || String(v.vlResult) === '') continue;
    const val = Number(v.vlResult);
    if (isNaN(val)) continue;
    const iso = normalizeIsoDate(v.date);
    if (!iso) continue;
    const parsed = parseISO(iso);
    rawPoints.push({
      id: v.id || `visit-${iso}-${val}`,
      date: iso,
      shortDate: isValid(parsed) ? format(parsed, 'MMM d, yy') : iso,
      value: val,
      source: isPostEacDate(iso) ? 'Post-EAC Repeat' : 'Routine VL',
      suppressed: val < 50,
      notes: v.notes,
    });
  }

  // 3. Latest routine VL on patient doc if not already represented
  const latestValRaw = patient.viralLoadResult ?? patient.lastVlResult;
  const latestIso = normalizeIsoDate(patient.lastVlDate);
  if (
    latestValRaw !== undefined &&
    latestValRaw !== null &&
    String(latestValRaw) !== '' &&
    latestIso
  ) {
    const val = Number(latestValRaw);
    if (!isNaN(val)) {
      const exists = rawPoints.some((pt) => pt.date === latestIso && pt.value === val);
      if (!exists) {
        const parsed = parseISO(latestIso);
        rawPoints.push({
          id: `patient-latest-${latestIso}`,
          date: latestIso,
          shortDate: isValid(parsed) ? format(parsed, 'MMM d, yy') : latestIso,
          value: val,
          source: isPostEacDate(latestIso) ? 'Post-EAC Repeat' : 'Routine VL',
          suppressed: val < 50,
          notes: 'Confirmed latest routine VL result',
        });
      }
    }
  }

  // Sort chronologically and deduplicate identical date + value points (keeping Baseline label if same date)
  rawPoints.sort((a, b) => a.date.localeCompare(b.date));
  const deduped: VlHistoryPoint[] = [];
  for (const pt of rawPoints) {
    const existingIdx = deduped.findIndex((d) => d.date === pt.date && d.value === pt.value);
    if (existingIdx === -1) {
      deduped.push(pt);
    }
  }

  return deduped;
}
