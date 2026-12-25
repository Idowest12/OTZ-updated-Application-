import { useState, useMemo } from 'react';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { Patient } from '../types';
import {
  updatePatientVL,
  batchUpdatePatientVL,
  BatchVLEntry,
  extractReadableFirestoreError,
} from '../services/firestoreService';
import { useToast } from '../contexts/ToastContext';
import {
  Activity,
  CheckCircle2,
  ArrowLeft,
  Search,
  Calendar,
  User,
  Check,
  ExternalLink,
  AlertCircle,
  Loader2,
  Layers,
  RotateCcw,
} from 'lucide-react';
import { formatDate } from '../utils';

interface PendingVLPageProps {
  patients: Patient[];
  onBack: () => void;
  onViewPatient?: (patient: Patient) => void;
  onPatientUpdated?: (patientId: string, vlResult: number, date: string) => void;
  onBatchPatientsUpdated?: (entries: BatchVLEntry[]) => void;
}

export function PendingVLPage({
  patients,
  onBack,
  onViewPatient,
  onPatientUpdated,
  onBatchPatientsUpdated,
}: PendingVLPageProps) {
  const toast = useToast();
  const todayStr = new Date().toISOString().split('T')[0];

  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [isBatchSaving, setIsBatchSaving] = useState(false);
  const [successIds, setSuccessIds] = useState<Record<string, boolean>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [batchError, setBatchError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [batchDefaultDate, setBatchDefaultDate] = useState(todayStr);
  const [vlInputs, setVlInputs] = useState<Record<string, { result: string; date: string }>>({});

  const clearRowError = (patientId: string) => {
    setBatchError(null);
    setRowErrors((prev) => {
      if (!prev[patientId]) return prev;
      const next = { ...prev };
      delete next[patientId];
      return next;
    });
  };

  const handleInputChange = (patientId: string, field: 'result' | 'date', value: string) => {
    clearRowError(patientId);
    setVlInputs((prev) => ({
      ...prev,
      [patientId]: {
        ...prev[patientId],
        [field]: value,
        date: field === 'date' ? value : prev[patientId]?.date || batchDefaultDate,
      },
    }));
  };

  const applyBatchDateToEntered = () => {
    if (!batchDefaultDate) return;
    let updatedCount = 0;
    setVlInputs((prev) => {
      const next = { ...prev };
      for (const patientId of Object.keys(next)) {
        if (next[patientId]?.result !== undefined && next[patientId].result.trim() !== '') {
          next[patientId] = { ...next[patientId], date: batchDefaultDate };
          updatedCount++;
        }
      }
      return next;
    });
    if (updatedCount > 0) {
      toast.info(`Applied ${batchDefaultDate} to ${updatedCount} entered row${updatedCount === 1 ? '' : 's'}.`);
    } else {
      toast.info(`Default test date set to ${batchDefaultDate} for new entries.`);
    }
  };

  const enteredValidEntries = useMemo(() => {
    const activeIds = new Set(patients.map((p) => p.id));
    const list: { patient: Patient; resultRaw: string; date: string }[] = [];
    for (const [patientId, input] of Object.entries(vlInputs)) {
      if (!activeIds.has(patientId)) continue;
      if (!input || input.result.trim() === '') continue;
      const patient = patients.find((p) => p.id === patientId);
      if (!patient) continue;
      list.push({
        patient,
        resultRaw: input.result.trim(),
        date: input.date || batchDefaultDate,
      });
    }
    return list;
  }, [vlInputs, patients, batchDefaultDate]);

  const handleSave = async (patient: Patient) => {
    if (loadingId === patient.id || isBatchSaving) return;
    const input = vlInputs[patient.id];
    const effectiveDate = input?.date || batchDefaultDate;

    if (!input || input.result.trim() === '' || !effectiveDate) {
      setRowErrors((prev) => ({
        ...prev,
        [patient.id]: 'Please enter both a Viral Load result and test date.',
      }));
      return;
    }

    const vlResult = parseInt(input.result, 10);
    if (isNaN(vlResult) || vlResult < 0) {
      setRowErrors((prev) => ({
        ...prev,
        [patient.id]: 'Please enter a valid non-negative number for Viral Load.',
      }));
      return;
    }

    clearRowError(patient.id);
    setLoadingId(patient.id);
    try {
      await updatePatientVL(patient.id, vlResult, effectiveDate);
      setSuccessIds((prev) => ({ ...prev, [patient.id]: true }));
      toast.success(
        `Saved VL (${vlResult} c/mL) for ${patient.firstName} ${patient.lastName}.`,
        'Viral Load Updated'
      );

      if (onPatientUpdated) {
        onPatientUpdated(patient.id, vlResult, effectiveDate);
      }

      setVlInputs((prev) => {
        const newInputs = { ...prev };
        delete newInputs[patient.id];
        return newInputs;
      });
      setTimeout(() => {
        setSuccessIds((prev) => {
          const updated = { ...prev };
          delete updated[patient.id];
          return updated;
        });
      }, 3000);
    } catch (error) {
      const reason = extractReadableFirestoreError(
        error,
        'Failed to update Viral Load. Please try again.'
      );
      setRowErrors((prev) => ({ ...prev, [patient.id]: reason }));
      toast.error(reason, 'Viral Load Save Failed');
    } finally {
      setLoadingId(null);
    }
  };

  const handleBatchSave = async () => {
    if (isBatchSaving || loadingId || enteredValidEntries.length === 0) return;

    const validationErrors: Record<string, string> = {};
    const validBatch: BatchVLEntry[] = [];

    for (const item of enteredValidEntries) {
      const vlResult = parseInt(item.resultRaw, 10);
      if (isNaN(vlResult) || vlResult < 0) {
        validationErrors[item.patient.id] = 'Enter a valid non-negative number for Viral Load.';
        continue;
      }
      if (!item.date) {
        validationErrors[item.patient.id] = 'Select a valid result/test date.';
        continue;
      }
      validBatch.push({
        patientId: item.patient.id,
        vlResult,
        vlDate: item.date,
      });
    }

    if (Object.keys(validationErrors).length > 0) {
      setRowErrors((prev) => ({ ...prev, ...validationErrors }));
      setBatchError('Please fix the highlighted rows before saving the batch.');
      return;
    }

    setBatchError(null);
    setIsBatchSaving(true);
    try {
      const savedCount = await batchUpdatePatientVL(validBatch);

      if (onBatchPatientsUpdated) {
        onBatchPatientsUpdated(validBatch);
      } else if (onPatientUpdated) {
        validBatch.forEach((entry) =>
          onPatientUpdated(entry.patientId, entry.vlResult, entry.vlDate)
        );
      }

      // Clear saved inputs
      setVlInputs((prev) => {
        const next = { ...prev };
        validBatch.forEach((entry) => {
          delete next[entry.patientId];
        });
        return next;
      });

      const unsuppressedCount = validBatch.filter((e) => e.vlResult >= 50).length;
      toast.success(
        `Saved ${savedCount} Viral Load result${savedCount === 1 ? '' : 's'} atomically${
          unsuppressedCount > 0 ? ` (${unsuppressedCount} enrolled in High VL counseling)` : ''
        }.`,
        'Batch VL Entry Complete'
      );
    } catch (error) {
      const reason = extractReadableFirestoreError(
        error,
        'Batch save failed. No partial changes were applied.'
      );
      setBatchError(reason);
      toast.error(reason, 'Batch VL Save Failed');
    } finally {
      setIsBatchSaving(false);
    }
  };

  const filteredPatients = patients.filter((patient) => {
    const query = searchQuery.toLowerCase();
    const fullName = `${patient.firstName} ${patient.lastName}`.toLowerCase();
    const clinicNum = (patient.clinicNumber || '').toLowerCase();
    const phone = (patient.phone || '').toLowerCase();
    return fullName.includes(query) || clinicNum.includes(query) || phone.includes(query);
  });

  return (
    <div className="space-y-6">
      {/* Top Navigation & Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200/80 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={onBack}
            className="gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Dashboard
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
              <Activity className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
              Pending Viral Load Entries
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Enter single or multiple lab results below and save them together in one atomic batch.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800">
            {patients.length} Awaiting Results
          </span>
        </div>
      </div>

      {/* Batch Entry Action Bar */}
      {patients.length > 0 && (
        <Card className="p-4 border-indigo-200/70 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-300">
                  Batch Entry Mode
                </span>
              </div>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="batch-default-date"
                  className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap"
                >
                  Lab Date:
                </label>
                <input
                  id="batch-default-date"
                  type="date"
                  value={batchDefaultDate}
                  onChange={(e) => setBatchDefaultDate(e.target.value)}
                  disabled={isBatchSaving}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBatchSaving}
                  onClick={applyBatchDateToEntered}
                  className="text-xs whitespace-nowrap"
                >
                  Apply to Entered
                </Button>
              </div>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              {enteredValidEntries.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isBatchSaving}
                  onClick={() => {
                    setVlInputs({});
                    setRowErrors({});
                    setBatchError(null);
                  }}
                  className="gap-1.5 text-xs text-slate-600 dark:text-slate-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Clear ({enteredValidEntries.length})
                </Button>
              )}
              <Button
                type="button"
                disabled={isBatchSaving || Boolean(loadingId) || enteredValidEntries.length === 0}
                onClick={handleBatchSave}
                className="gap-2 whitespace-nowrap bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                {isBatchSaving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving {enteredValidEntries.length} Results...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Save All Entered ({enteredValidEntries.length})
                  </>
                )}
              </Button>
            </div>
          </div>

          {batchError && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
              <span>{batchError}</span>
            </div>
          )}
        </Card>
      )}

      {/* Search and Helper Banner */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search by client name, clinic ID, or phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:text-white"
          />
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/60 px-3.5 py-2 rounded-xl">
          <Calendar className="h-4 w-4 text-indigo-500 shrink-0" />
          <span>Type results across multiple clients, then click Save All Entered or save row by row.</span>
        </div>
      </div>

      {/* Main Content Area */}
      {filteredPatients.length === 0 ? (
        <Card className="py-16 text-center">
          <div className="flex flex-col items-center justify-center max-w-md mx-auto">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 mb-4 shadow-xs">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-1">
              {searchQuery ? 'No matching patients found' : 'All Viral Load Results Up to Date!'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">
              {searchQuery
                ? `No pending patients matched "${searchQuery}". Try a different search term.`
                : 'There are currently no active patients with pending viral load entries in the clinic.'}
            </p>
            <Button onClick={onBack} variant="outline" className="gap-2">
              <ArrowLeft className="h-4 w-4" />
              Return to Dashboard
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredPatients.map((patient) => {
            const isSaved = successIds[patient.id];
            const isLoading = loadingId === patient.id;
            const currentInput = vlInputs[patient.id] || { result: '', date: batchDefaultDate };
            const hasTypedValue = currentInput.result.trim() !== '';

            return (
              <Card
                key={patient.id}
                className={`p-5 transition-all duration-200 ${
                  hasTypedValue
                    ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/20 dark:bg-indigo-950/10'
                    : 'hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                  {/* Patient Info */}
                  <div className="flex items-start gap-4 flex-1">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400">
                      <User className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h4 className="font-bold text-slate-900 dark:text-white text-base">
                          {patient.firstName} {patient.lastName}
                        </h4>
                        <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 border border-indigo-200/50 dark:border-indigo-800/50">
                          {patient.clinicNumber}
                        </span>
                        {hasTypedValue && (
                          <span className="inline-flex items-center rounded-full bg-indigo-100 dark:bg-indigo-900/50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                            Queued for batch
                          </span>
                        )}
                        {onViewPatient && (
                          <button
                            onClick={() => {
                              const freshPatient = patients.find((p) => p.id === patient.id) || patient;
                              onViewPatient(freshPatient);
                            }}
                            className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 font-medium hover:underline cursor-pointer ml-1"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Open Client Dashboard
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <span>
                          Age: <strong className="text-slate-700 dark:text-slate-300">{patient.age}y</strong> / {patient.gender}
                        </span>
                        <span>•</span>
                        <span>
                          Phone: <strong className="text-slate-700 dark:text-slate-300">{patient.phone || 'N/A'}</strong>
                        </span>
                        <span>•</span>
                        <span>
                          Last Visit:{' '}
                          <strong className="text-slate-700 dark:text-slate-300">
                            {patient.lastVisitDate ? formatDate(patient.lastVisitDate) : 'No visit recorded'}
                          </strong>
                        </span>
                        {patient.lastVlDate && (
                          <>
                            <span>•</span>
                            <span>Previous VL Date: {formatDate(patient.lastVlDate)}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Input Form Actions */}
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-3">
                    <div className="w-full sm:w-44">
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Viral Load (copies/mL)
                      </label>
                      <input
                        type="number"
                        placeholder="e.g. 20 or 450"
                        disabled={isLoading || isBatchSaving}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:text-white disabled:opacity-60"
                        value={currentInput.result ?? ''}
                        onChange={(e) => handleInputChange(patient.id, 'result', e.target.value)}
                      />
                    </div>

                    <div className="w-full sm:w-40">
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Result / Test Date
                      </label>
                      <input
                        type="date"
                        disabled={isLoading || isBatchSaving}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:text-white disabled:opacity-60"
                        value={currentInput.date ?? ''}
                        onChange={(e) => handleInputChange(patient.id, 'date', e.target.value)}
                      />
                    </div>

                    <div className="w-full sm:w-auto pt-4 sm:pt-4">
                      <Button
                        onClick={() => handleSave(patient)}
                        disabled={isLoading || isBatchSaving || !hasTypedValue}
                        className={`w-full sm:w-auto shrink-0 gap-1.5 whitespace-nowrap transition-all ${
                          isSaved ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : ''
                        }`}
                      >
                        {isLoading ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Saving...
                          </>
                        ) : isSaved ? (
                          <>
                            <Check className="h-4 w-4" />
                            Saved
                          </>
                        ) : (
                          'Save Result'
                        )}
                      </Button>
                    </div>
                  </div>
                </div>

                {rowErrors[patient.id] && (
                  <div
                    role="alert"
                    className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
                    <span>{rowErrors[patient.id]}</span>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
