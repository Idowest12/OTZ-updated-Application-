/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useMemo, useRef, useEffect } from 'react';
import { Search, X, Plus, FlaskConical, User } from 'lucide-react';
import { Patient, CounselingTrack, Visit } from '../types';
import { cn, getPatientVlStatus, getPostEacRepeatVlQueue } from '../utils';
import { useSettings } from '../contexts/SettingsContext';

interface GlobalQuickSearchProps {
  patients: Patient[];
  tracks: CounselingTrack[];
  visits: Visit[];
  onSelectPatient: (patient: Patient) => void;
  onRecordVisit: (patient: Patient, type?: string) => void;
}

export function GlobalQuickSearch({
  patients,
  tracks,
  visits,
  onSelectPatient,
  onRecordVisit,
}: GlobalQuickSearchProps) {
  const { maskText } = useSettings();
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const postEacDueIds = useMemo(() => {
    const list = getPostEacRepeatVlQueue(patients, tracks, visits);
    return new Set(list.map((item) => item.patient.id));
  }, [patients, tracks, visits]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return patients
      .filter((p) => {
        const fullName = `${p.firstName} ${p.lastName}`.toLowerCase();
        const clinicNo = (p.clinicNumber || '').toLowerCase();
        const phone = (p.phone || '').toLowerCase();
        return fullName.includes(q) || clinicNo.includes(q) || phone.includes(q);
      })
      .sort((a, b) => {
        // Prioritize exact or prefix clinic number matches first
        const aClinic = (a.clinicNumber || '').toLowerCase();
        const bClinic = (b.clinicNumber || '').toLowerCase();
        const aStarts = aClinic.startsWith(q) ? 0 : 1;
        const bStarts = bClinic.startsWith(q) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        return `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
      })
      .slice(0, 8);
  }, [patients, query]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query]);

  // Global Ctrl+K / Cmd+K shortcut to jump straight into quick search
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, []);

  const handleSelect = (patient: Patient) => {
    setIsOpen(false);
    setQuery('');
    inputRef.current?.blur();
    onSelectPatient(patient);
  };

  const handleQuickVisit = (e: React.MouseEvent, patient: Patient) => {
    e.stopPropagation();
    setIsOpen(false);
    setQuery('');
    inputRef.current?.blur();
    onRecordVisit(patient);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && query.trim()) setIsOpen(true);
    if (e.key === 'Escape') {
      setIsOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (matches.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % matches.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + matches.length) % matches.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = matches[highlightedIndex];
      if (target) handleSelect(target);
    }
  };

  const showDropdown = isOpen && query.trim().length > 0;

  return (
    <div ref={containerRef} className="relative flex-1 max-w-md print:hidden">
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Quick search client name, MH No, phone..."
          aria-label="Global client quick search"
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-800/80 pl-9 pr-16 py-1.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            className="absolute right-2.5 rounded-md p-1 text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-700 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <kbd className="pointer-events-none hidden sm:inline-flex items-center gap-0.5 absolute right-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-400">
            Ctrl K
          </kbd>
        )}
      </div>

      {showDropdown && (
        <div className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl">
          {matches.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No clients matching &ldquo;{query}&rdquo;
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
              {matches.map((patient, idx) => {
                const vlStatus = getPatientVlStatus(patient);
                const isPostEacDue = postEacDueIds.has(patient.id);
                const isActiveRow = idx === highlightedIndex;

                return (
                  <div
                    key={patient.id}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => handleSelect(patient)}
                    className={cn(
                      'flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer transition-colors',
                      isActiveRow
                        ? 'bg-indigo-50/80 dark:bg-indigo-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                        <User className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {maskText(`${patient.firstName} ${patient.lastName}`, 'name')}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">
                            {maskText(patient.clinicNumber, 'id')}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {patient.age}y • {patient.gender}
                          </span>
                          <span
                            className={cn(
                              'rounded-full px-1.5 py-0.2 text-[10px] font-bold',
                              vlStatus === 'Suppressed'
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : vlStatus === 'Unsuppressed'
                                ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                            )}
                          >
                            {vlStatus === 'Suppressed'
                              ? 'VL Suppressed'
                              : vlStatus === 'Unsuppressed'
                              ? 'High VL'
                              : 'VL Pending'}
                          </span>
                          {isPostEacDue && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-purple-100 dark:bg-purple-900/60 px-1.5 py-0.2 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                              <FlaskConical className="h-2.5 w-2.5" />
                              Repeat VL Due
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handleQuickVisit(e, patient)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors cursor-pointer"
                      title="Record a clinic visit for this client"
                    >
                      <Plus className="h-3 w-3" />
                      Visit
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-1.5 text-[10px] text-slate-400">
            <span>Enter to open profile</span>
            <span>Esc to close</span>
          </div>
        </div>
      )}
    </div>
  );
}
