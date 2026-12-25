/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Sidebar, View } from './components/Sidebar';

interface HistoryState {
  view: View;
  patientId?: string;
  previousView?: View;
  modal?: 'patient' | 'visit' | 'appointment' | 'transfer' | null;
  isRoot?: boolean;
}
import { Dashboard } from './components/Dashboard';
import { PatientList } from './components/PatientList';
import { AppointmentCalendar } from './components/AppointmentCalendar';
import { Reports } from './components/Reports';
import { ViralLoadManager } from './components/ViralLoadManager';
import { AdminPanel } from './components/AdminPanel';
import { Settings } from './components/Settings';
import { Modal } from './components/ui/Modal';
import { PatientForm } from './components/PatientForm';
import { VisitForm } from './components/VisitForm';
import { PatientDetails } from './components/PatientDetails';
import { PendingVLPage } from './components/PendingVLPage';
import { TransferForm } from './components/TransferForm';
import { AppointmentForm } from './components/AppointmentForm';
import { Patient, Visit, CounselingTrack, Appointment } from './types';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from './contexts/AuthContext';
import { useSettings } from './contexts/SettingsContext';
import { useToast } from './contexts/ToastContext';
import { Button } from './components/ui/Button';
import { AuthScreen } from './components/AuthScreen';
import { GlobalQuickSearch } from './components/GlobalQuickSearch';
import { Eye, EyeOff, ShieldCheck, Menu } from 'lucide-react';
import { cn, getPatientVlStatus, getPostEacRepeatVlQueue } from './utils';
import { 
  subscribeToPatients, 
  getPatients,
  addPatient, 
  bulkAddPatients,
  updatePatient, 
  deletePatient,
  addVisit, 
  getAllVisits,
  subscribeToAppointments,
  updateAppointmentStatus,
  addAppointment,
  subscribeToAllVisits,
  subscribeToCounselingTracks,
  extractReadableFirestoreError,
  BatchVLEntry
} from './services/firestoreService';

export default function App() {
  const { user, isAdmin, loading, logout } = useAuth();
  const { privacyMode, togglePrivacyMode } = useSettings();
  const toast = useToast();

  const [currentView, setCurrentView] = useState<View>('dashboard');
  const [previousView, setPreviousView] = useState<View>('patients');
  const [appointmentsInitialTab, setAppointmentsInitialTab] = useState<'schedule' | 'call-list'>('schedule');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isPatientModalOpen, setIsPatientModalOpen] = useState(false);
  const [isVisitModalOpen, setIsVisitModalOpen] = useState(false);
  const [isAppointmentModalOpen, setIsAppointmentModalOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<Patient | undefined>();
  const [selectedVisitType, setSelectedVisitType] = useState<string | undefined>();
  const [isSubmittingVisit, setIsSubmittingVisit] = useState(false);
  const [visitSubmitError, setVisitSubmitError] = useState<string | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [counselingTracks, setCounselingTracks] = useState<CounselingTrack[]>([]);

  const inFlightVisitSubmissions = useRef<Set<string>>(new Set());
  const inFlightAppointmentSubmissions = useRef<Set<string>>(new Set());

  const activeSelectedPatient = useMemo(() => {
    if (selectedPatient?.id && selectedPatient.firstName) {
      const match = patients.find((p) => p.id === selectedPatient.id);
      if (match) return match;
      return selectedPatient;
    }
    const currentHash = window.location.hash.replace(/^#/, '');
    const [, queryStr] = currentHash.split('?');
    const searchParams = new URLSearchParams(queryStr || '');
    const targetId = window.history.state?.patientId || searchParams.get('patientId') || selectedPatient?.id;
    if (targetId && patients.length > 0) {
      return patients.find(p => p.id === targetId);
    }
    return selectedPatient;
  }, [patients, selectedPatient]);

  const repeatVlDueCount = useMemo(
    () => getPostEacRepeatVlQueue(patients, counselingTracks, visits).length,
    [patients, counselingTracks, visits]
  );

  // Synchronize selectedPatient once activeSelectedPatient has fully resolved from patients
  useEffect(() => {
    if (activeSelectedPatient && activeSelectedPatient.firstName && (!selectedPatient || selectedPatient.id !== activeSelectedPatient.id || !selectedPatient.firstName)) {
      setSelectedPatient(activeSelectedPatient);
    }
  }, [activeSelectedPatient, selectedPatient]);

  useEffect(() => {
    if (!user?.uid) {
      setPatients([]);
      setAppointments([]);
      setVisits([]);
      setCounselingTracks([]);
      return;
    }

    let isActive = true;

    // Immediate direct fetch so state is populated instantly
    getPatients().then((data) => {
      if (isActive && data && data.length > 0) setPatients(data);
    }).catch(() => {});
    getAllVisits().then((data) => {
      if (isActive && data && data.length > 0) setVisits(data);
    }).catch(() => {});

    const unsubscribePatients = subscribeToPatients((data) => {
      if (isActive) setPatients(data as Patient[]);
    });
    const unsubscribeAppointments = subscribeToAppointments((data) => {
      if (isActive) setAppointments(data);
    });
    const unsubscribeVisits = subscribeToAllVisits((data) => {
      if (isActive) setVisits(data as Visit[]);
    });
    const unsubscribeCounseling = subscribeToCounselingTracks((data) => {
      if (isActive) setCounselingTracks(data as CounselingTrack[]);
    });

    return () => {
      isActive = false;
      unsubscribePatients();
      unsubscribeAppointments();
      unsubscribeVisits();
      unsubscribeCounseling();
    };
  }, [user?.uid]);

  // Synchronize browser history and handle browser back / forward navigation
  useEffect(() => {
    const currentHash = window.location.hash.replace(/^#/, '');
    const [hashView, queryStr] = currentHash.split('?');
    const validViews: View[] = [
      'dashboard', 
      'patients', 
      'appointments', 
      'viral-load', 
      'reports', 
      'admin', 
      'settings', 
      'patient-details', 
      'pending-vl'
    ];
    const initialView = validViews.includes(hashView as View) ? (hashView as View) : 'dashboard';
    const searchParams = new URLSearchParams(queryStr || '');
    const initialPatientId = searchParams.get('patientId') || undefined;

    if (!window.history.state || !window.history.state.view) {
      try {
        if (initialView === 'dashboard') {
          window.history.replaceState({
            view: 'dashboard',
            previousView: 'dashboard',
            isRoot: true,
            modal: null
          }, '', '#dashboard');
        } else {
          // Keep root dashboard at the base of the history stack
          window.history.replaceState({
            view: 'dashboard',
            previousView: 'dashboard',
            isRoot: true,
            modal: null
          }, '', '#dashboard');
          window.history.pushState({
            view: initialView,
            patientId: initialPatientId,
            previousView: 'dashboard',
            modal: null
          }, '', window.location.hash || `#${initialView}`);
        }
      } catch (err) {
        console.warn('History API state setup warning:', err);
      }

      if (initialView !== currentView) {
        setCurrentView(initialView);
      }
    }

    const onPopState = (e: PopStateEvent) => {
      const state = e.state as HistoryState | null;
      const popHash = window.location.hash.replace(/^#/, '');
      const [popHashView, popQueryStr] = popHash.split('?');
      const popSearchParams = new URLSearchParams(popQueryStr || '');
      const popPatientId = popSearchParams.get('patientId') || undefined;

      const targetView: View = (state?.view || (validViews.includes(popHashView as View) ? (popHashView as View) : 'dashboard')) as View;
      const targetPatientId = state?.patientId || popPatientId;

      // 1. Sync modal dialogs
      setIsPatientModalOpen(state?.modal === 'patient');
      setIsVisitModalOpen(state?.modal === 'visit');
      setIsAppointmentModalOpen(state?.modal === 'appointment');
      setIsTransferModalOpen(state?.modal === 'transfer');
      if (!state?.modal) {
        setSelectedVisitType(undefined);
      }

      // 2. Sync view state
      setCurrentView(targetView);
      if (state?.previousView) {
        setPreviousView(state.previousView);
      }

      // 3. Sync selected patient
      if (targetPatientId) {
        const found = patients.find(item => item.id === targetPatientId);
        if (found) {
          setSelectedPatient(found);
        } else {
          setSelectedPatient(prev => (prev?.id === targetPatientId ? prev : ({ id: targetPatientId } as Patient)));
        }
      } else if (targetView !== 'patient-details' && !state?.modal) {
        setSelectedPatient(undefined);
      }

      // 4. Prevent accidental exit when popped to root dashboard
      if (state?.isRoot || (!state && targetView === 'dashboard')) {
        try {
          window.history.replaceState({
            view: 'dashboard',
            previousView: 'dashboard',
            isRoot: true,
            modal: null
          }, '', '#dashboard');
        } catch {}
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [patients, currentView]);

  const handleNavigate = useCallback((
    view: View, 
    patient?: Patient, 
    options?: { replace?: boolean; modal?: 'patient' | 'visit' | 'appointment' | 'transfer' | null; fromView?: View }
  ) => {
    const prev = options?.fromView ?? (view !== currentView ? currentView : previousView);
    if (view === 'appointments' && currentView !== 'appointments') {
      setAppointmentsInitialTab('schedule');
    }
    setPreviousView(prev);
    setCurrentView(view);
    if (patient) {
      setSelectedPatient(patient);
    } else if (view !== 'patient-details' && !options?.modal) {
      setSelectedPatient(undefined);
    }

    if (!options?.modal) {
      setIsPatientModalOpen(false);
      setIsVisitModalOpen(false);
      setIsAppointmentModalOpen(false);
      setIsTransferModalOpen(false);
      setSelectedVisitType(undefined);
    }

    const hash = '#' + view + (patient?.id ? `?patientId=${patient.id}` : '');
    const state: HistoryState = {
      view,
      patientId: patient?.id || (view === 'patient-details' ? selectedPatient?.id : undefined),
      previousView: prev,
      modal: options?.modal ?? null
    };

    try {
      if (options?.replace) {
        window.history.replaceState(state, '', hash);
      } else {
        window.history.pushState(state, '', hash);
      }
    } catch (e) {
      console.warn('History API state push warning:', e);
    }
  }, [currentView, previousView, selectedPatient]);

  const handleOpenCallList = useCallback(() => {
    setAppointmentsInitialTab('call-list');
    setPreviousView(currentView);
    setCurrentView('appointments');
    setSelectedPatient(undefined);
    setIsPatientModalOpen(false);
    setIsVisitModalOpen(false);
    setIsAppointmentModalOpen(false);
    setIsTransferModalOpen(false);
    setSelectedVisitType(undefined);
    try {
      window.history.pushState({
        view: 'appointments',
        previousView: currentView,
        modal: null
      }, '', '#appointments');
    } catch {}
  }, [currentView]);

  const openModal = (modal: 'patient' | 'visit' | 'appointment' | 'transfer', patient?: Patient) => {
    if (patient) setSelectedPatient(patient);
    if (modal === 'patient') setIsPatientModalOpen(true);
    if (modal === 'visit') setIsVisitModalOpen(true);
    if (modal === 'appointment') setIsAppointmentModalOpen(true);
    if (modal === 'transfer') setIsTransferModalOpen(true);

    try {
      const hash = window.location.hash || ('#' + currentView);
      window.history.pushState({
        view: currentView,
        patientId: patient?.id || selectedPatient?.id,
        previousView,
        modal
      }, '', hash);
    } catch {}
  };

  const closeModal = (modalName?: 'patient' | 'visit' | 'appointment' | 'transfer') => {
    // Immediately close modal in UI for instantaneous feedback
    if (modalName === 'patient' || !modalName) setIsPatientModalOpen(false);
    if (modalName === 'visit' || !modalName) {
      if (isSubmittingVisit) return;
      setIsVisitModalOpen(false);
      setSelectedVisitType(undefined);
      setVisitSubmitError(null);
    }
    if (modalName === 'appointment' || !modalName) setIsAppointmentModalOpen(false);
    if (modalName === 'transfer' || !modalName) setIsTransferModalOpen(false);

    // If modal was pushed to history, pop it so browser back aligns
    if (window.history.state?.modal === modalName) {
      try {
        window.history.back();
      } catch {}
    }
  };

  const handleGoBack = () => {
    if (window.history.state && window.history.length > 1 && !window.history.state.isRoot) {
      window.history.back();
    } else {
      const targetView = previousView === 'patient-details' ? 'patients' : (previousView || 'dashboard');
      handleNavigate(targetView, undefined, { replace: true });
    }
  };

  const handleAddPatient = () => {
    setSelectedPatient(undefined);
    openModal('patient');
  };

  const handleEditPatient = (patient: Patient) => {
    const latestPatient = patients.find(p => p.id === patient.id) || patient;
    setSelectedPatient(latestPatient);
    openModal('patient', latestPatient);
  };

  const handleViewDetails = (patient: Patient, fromView: View = currentView) => {
    // Look up the freshest record from patients state to guarantee latest VL and visit info
    const latestPatient = patients.find(p => p.id === patient.id) || patient;
    const shouldReplace = Boolean(window.history.state?.modal);
    handleNavigate('patient-details', latestPatient, { fromView, replace: shouldReplace });
  };

  const handleRecordVisit = (patient: Patient, type?: string) => {
    const latestPatient = patients.find(p => p.id === patient.id) || patient;
    setSelectedPatient(latestPatient);
    setSelectedVisitType(type);
    setVisitSubmitError(null);
    openModal('visit', latestPatient);
  };

  const handleScheduleAppointment = (patient: Patient) => {
    const latestPatient = patients.find(p => p.id === patient.id) || patient;
    setSelectedPatient(latestPatient);
    openModal('appointment', latestPatient);
  };

  const handleTransferOut = (patient: Patient) => {
    const latestPatient = patients.find(p => p.id === patient.id) || patient;
    setSelectedPatient(latestPatient);
    openModal('transfer', latestPatient);
  };

  const handleTransferSubmit = async (destination: string) => {
    if (!activeSelectedPatient) return;
    try {
      await updatePatient(activeSelectedPatient.id!, { ltfuStatus: 'Transferred Out' });
      await addVisit(activeSelectedPatient.id!, {
        date: new Date().toISOString().split('T')[0],
        type: 'Transfer Out',
        notes: `Client transferred out to ${destination}.`
      });
      closeModal('transfer');
      toast.success(`Transferred ${activeSelectedPatient.firstName} ${activeSelectedPatient.lastName} to ${destination}.`);
      // Re-fetch patients
      const fresh = await getPatients();
      if (fresh.length > 0) setPatients(fresh);
    } catch (error) {
      console.error('Error transferring out patient:', error);
      toast.error(extractReadableFirestoreError(error, 'Failed to transfer out patient.'));
    }
  };

  const handleActivate = async (patient: Patient) => {
    if (window.confirm(`Are you sure you want to reactivate ${patient.firstName} ${patient.lastName}?`)) {
      try {
        await updatePatient(patient.id!, { ltfuStatus: 'Active' });
        await addVisit(patient.id!, {
          date: new Date().toISOString().split('T')[0],
          type: 'Reactivation',
          notes: 'Client reactivated and returned to care.'
        });
        toast.success(`${patient.firstName} ${patient.lastName} reactivated to Active care.`);
        // Re-fetch patients
        const fresh = await getPatients();
        if (fresh.length > 0) setPatients(fresh);
      } catch (error) {
        console.error('Error reactivating patient:', error);
        toast.error(extractReadableFirestoreError(error, 'Failed to reactivate patient.'));
      }
    }
  };

  const handleDeletePatient = async (id: string) => {
    try {
      await deletePatient(id);
      setPatients(prev => prev.filter(p => p.id !== id));
      toast.success('Patient record removed.');
    } catch (error) {
      console.error('Error deleting patient:', error);
      toast.error(extractReadableFirestoreError(error, 'Failed to delete patient record.'));
    }
  };

  const handleBulkImport = async (patientsData: Omit<Patient, 'id'>[]) => {
    console.log('App: Received bulk import request for', patientsData.length, 'patients');
    try {
      await bulkAddPatients(patientsData);
      console.log('App: Bulk import completed successfully');
      toast.success(`Imported ${patientsData.length} client records.`);
      const fresh = await getPatients();
      if (fresh.length > 0) setPatients(fresh);
    } catch (error) {
      console.error('App: Error bulk importing patients:', error);
      toast.error(extractReadableFirestoreError(error, 'Bulk import failed. Please check the file and try again.'));
      throw error;
    }
  };

  const handlePatientSubmit = async (data: Partial<Patient>) => {
    try {
      const isEdit = Boolean(selectedPatient?.id);
      if (selectedPatient?.id) {
        await updatePatient(selectedPatient.id, data);
        setSelectedPatient(prev => prev ? ({ ...prev, ...data } as Patient) : undefined);
      } else {
        await addPatient(data);
      }
      closeModal('patient');
      toast.success(isEdit ? 'Client profile updated.' : 'New client registered in OTZ Club.');
      const fresh = await getPatients();
      if (fresh.length > 0) setPatients(fresh);
    } catch (error: any) {
      console.error('Error saving patient:', error);
      if (error?.message?.includes('DUPLICATE_CLINIC_NUMBER')) {
        toast.error(error.message.replace('DUPLICATE_CLINIC_NUMBER: ', ''));
      } else {
        toast.error(extractReadableFirestoreError(error, 'Failed to save patient record. Please check the details and try again.'));
      }
    }
  };

  const handlePatientVLUpdate = async (patientId: string, vlResult: number, vlDate: string) => {
    // 1. Immediate optimistic update so UI reacts instantly without delay
    setPatients(prevPatients => prevPatients.map(p => {
      if (p.id !== patientId) return p;
      return {
        ...p,
        lastVlResult: vlResult,
        viralLoadResult: vlResult,
        lastVlDate: vlDate,
        vlSuppressed: vlResult < 50,
      };
    }));

    // 2. Fresh re-fetch from Firestore to synchronize with database
    try {
      const [freshPatients, freshVisits] = await Promise.all([
        getPatients(),
        getAllVisits()
      ]);
      if (freshPatients && freshPatients.length > 0) {
        setPatients(freshPatients);
        setSelectedPatient(prev => {
          if (!prev) return undefined;
          return freshPatients.find(p => p.id === prev.id) || prev;
        });
      }
      if (freshVisits && freshVisits.length > 0) {
        setVisits(freshVisits);
      }
    } catch (err) {
      console.warn('Re-fetch warning after VL update:', err);
    }
  };

  const handleBatchPatientVLUpdate = async (entries: BatchVLEntry[]) => {
    const entryMap = new Map(entries.map((e) => [e.patientId, e]));
    setPatients(prevPatients => prevPatients.map(p => {
      const match = p.id ? entryMap.get(p.id) : undefined;
      if (!match) return p;
      return {
        ...p,
        lastVlResult: match.vlResult,
        viralLoadResult: match.vlResult,
        lastVlDate: match.vlDate,
        vlSuppressed: match.vlResult < 50,
      };
    }));

    try {
      const [freshPatients, freshVisits] = await Promise.all([
        getPatients(),
        getAllVisits()
      ]);
      if (freshPatients && freshPatients.length > 0) {
        setPatients(freshPatients);
      }
      if (freshVisits && freshVisits.length > 0) {
        setVisits(freshVisits);
      }
    } catch (err) {
      console.warn('Background re-fetch warning after batch VL update:', err);
    }
  };

  const handleVisitSubmit = async (data: Partial<Visit>) => {
    if (!selectedPatient?.id) return;
    const patientId = selectedPatient.id;

    // Idempotency lock to prevent double-click submissions
    if (inFlightVisitSubmissions.current.has(patientId)) {
      console.warn('Duplicate visit submission prevented for patient:', patientId);
      return;
    }
    inFlightVisitSubmissions.current.add(patientId);
    setIsSubmittingVisit(true);
    setVisitSubmitError(null);

    // Snapshot previous state so we can roll back cleanly if the atomic Firestore batch fails
    const previousPatients = patients;
    const previousAppointments = appointments;

    try {
      const rawVl = data.vlResult as any;
      const vlResultSafe = rawVl !== undefined && rawVl !== null && rawVl !== ''
        ? Number(rawVl)
        : undefined;
      const hasVlResult = vlResultSafe !== undefined && !isNaN(vlResultSafe);

      // 1. Optimistically update patients & pending appointments
      setPatients(prevPatients => prevPatients.map(p => {
        if (p.id !== patientId) return p;
        const updated = {
          ...p,
          lastVisitDate: data.date || p.lastVisitDate,
          nextAppointmentDate: data.nextAppointmentDate || p.nextAppointmentDate,
          updatedAt: new Date()
        };
        if (hasVlResult) {
          updated.lastVlResult = vlResultSafe;
          updated.viralLoadResult = vlResultSafe;
          updated.lastVlDate = data.date;
          updated.vlSuppressed = vlResultSafe < 50;
        } else if (data.type === 'Drug Pickup & VL Test') {
          updated.lastVlResult = undefined;
          updated.viralLoadResult = undefined;
          updated.lastVlDate = undefined;
          updated.vlSuppressed = undefined;
        }
        return updated;
      }));

      const patientClinicNum = selectedPatient?.clinicNumber;
      setAppointments(prevAppts => prevAppts.map(a =>
        (a.patientId === patientId || (patientClinicNum && a.clinicNumber === patientClinicNum)) && a.status === 'Pending'
          ? { ...a, status: 'Completed' }
          : a
      ));

      // 2. Commit visit, patient update, appointment clearance, counseling & follow-up atomically via Firestore writeBatch
      const idempotencyKey = `${patientId}-${data.date || ''}-${data.type || ''}-${Date.now()}`;
      await addVisit(patientId, data, idempotencyKey);

      // 3. Close modal immediately once atomic batch succeeds, then sync fresh collections in the background
      setIsSubmittingVisit(false);
      setIsVisitModalOpen(false);
      setSelectedVisitType(undefined);
      setVisitSubmitError(null);
      toast.success(`Saved ${data.type || 'clinic visit'} for ${selectedPatient.firstName} ${selectedPatient.lastName}.`);
      if (window.history.state?.modal === 'visit') {
        try {
          window.history.back();
        } catch {}
      }

      Promise.all([getPatients(), getAllVisits()])
        .then(([freshPatients, freshVisits]) => {
          if (freshPatients && freshPatients.length > 0) {
            setPatients(freshPatients);
            setSelectedPatient(prev => {
              if (!prev) return undefined;
              return freshPatients.find(p => p.id === prev.id) || prev;
            });
          }
          if (freshVisits && freshVisits.length > 0) {
            setVisits(freshVisits);
          }
        })
        .catch((refetchErr) => {
          console.warn('Background re-fetch warning after visit submit:', refetchErr);
        });
    } catch (error) {
      console.error('Error saving visit:', error);
      // Roll back optimistic state so UI stays strictly consistent with Firestore
      setPatients(previousPatients);
      setAppointments(previousAppointments);
      const readableError = extractReadableFirestoreError(
        error,
        'Failed to save visit record. Please check your connection and try again.'
      );
      setVisitSubmitError(readableError);
      setIsSubmittingVisit(false);
      throw new Error(readableError);
    } finally {
      inFlightVisitSubmissions.current.delete(patientId);
    }
  };

  const handleAppointmentSubmit = async (date: string, type: 'Clinic Visit' | 'Counseling') => {
    if (!selectedPatient?.id) return;
    const lockKey = `${selectedPatient.id}-${date}-${type}`;

    // Idempotency lock to prevent double-click submissions
    if (inFlightAppointmentSubmissions.current.has(lockKey)) {
      console.warn('Duplicate appointment submission prevented for key:', lockKey);
      return;
    }
    inFlightAppointmentSubmissions.current.add(lockKey);

    try {
      await addAppointment({
        patientId: selectedPatient.id,
        patientName: `${selectedPatient.firstName} ${selectedPatient.lastName}`,
        clinicNumber: selectedPatient.clinicNumber,
        phone: selectedPatient.phone || '',
        date,
        type,
        status: 'Pending'
      });
      await updatePatient(selectedPatient.id, { nextAppointmentDate: date });
      
      // Update local patients state immediately
      setPatients(prev => prev.map(p => p.id === selectedPatient.id ? { ...p, nextAppointmentDate: date } : p));
      
      // Trigger fresh fetch
      getPatients().then(fresh => {
        if (fresh.length > 0) setPatients(fresh);
      }).catch(() => {});

      closeModal('appointment');
      toast.success(`Scheduled ${type} for ${selectedPatient.firstName} ${selectedPatient.lastName} on ${date}.`);
    } catch (error) {
      console.error('Error scheduling appointment:', error);
      toast.error(extractReadableFirestoreError(error, 'Failed to schedule appointment. Please try again.'));
    } finally {
      inFlightAppointmentSubmissions.current.delete(lockKey);
    }
  };

  const renderView = () => {
    switch (currentView) {
      case 'dashboard':
        return (
          <Dashboard 
            patients={patients} 
            appointments={appointments} 
            visits={visits} 
            tracks={counselingTracks}
            onNavigate={handleNavigate}
            onSelectPatient={(p) => handleViewDetails(p, 'dashboard')}
            onOpenCallList={handleOpenCallList}
            onRegisterPatient={handleAddPatient}
            onRecordVisit={handleRecordVisit}
          />
        );
      case 'patients':
        return (
          <PatientList
            patients={patients}
            appointments={appointments}
            onAddPatient={handleAddPatient}
            onEditPatient={handleEditPatient}
            onViewDetails={(p) => handleViewDetails(p, 'patients')}
            onRecordVisit={handleRecordVisit}
            onDeletePatient={handleDeletePatient}
            onBulkImport={handleBulkImport}
            onTransferOut={handleTransferOut}
            onActivate={handleActivate}
          />
        );
      case 'patient-details':
        if (!activeSelectedPatient || !activeSelectedPatient.firstName) {
          const currentHash = window.location.hash.replace(/^#/, '');
          const [, queryStr] = currentHash.split('?');
          const searchParams = new URLSearchParams(queryStr || '');
          const pId = searchParams.get('patientId') || window.history.state?.patientId;

          if (pId && patients.length === 0) {
            return (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <div className="h-10 w-10 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent mb-4" />
                <p className="text-slate-600 dark:text-slate-400 font-medium text-sm">Loading client records...</p>
              </div>
            );
          }

          return (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <p className="text-slate-500 mb-4">No client record selected.</p>
              <Button onClick={handleGoBack}>Back to Patients</Button>
            </div>
          );
        }
        return (
          <PatientDetails
            patient={activeSelectedPatient}
            appointments={appointments.filter(a => a.patientId === activeSelectedPatient.id)}
            tracks={counselingTracks}
            onClose={handleGoBack}
            backLabel={
              previousView === 'dashboard'
                ? 'Back to Dashboard'
                : previousView === 'pending-vl'
                ? 'Back to Pending VL'
                : previousView === 'appointments'
                ? 'Back to Appointments'
                : previousView === 'viral-load'
                ? 'Back to Viral Load'
                : 'Back to Patients'
            }
            onEdit={handleEditPatient}
            onRecordVisit={handleRecordVisit}
            onScheduleAppointment={(p) => handleScheduleAppointment(p)}
            onTransferOut={handleTransferOut}
            onActivate={handleActivate}
          />
        );
      case 'pending-vl':
        return (
          <PendingVLPage
            patients={patients.filter(p => 
              p.ltfuStatus === 'Active' && getPatientVlStatus(p) === 'Pending'
            )}
            onBack={handleGoBack}
            onViewPatient={(p) => handleViewDetails(p, 'pending-vl')}
            onPatientUpdated={handlePatientVLUpdate}
            onBatchPatientsUpdated={handleBatchPatientVLUpdate}
          />
        );
      case 'appointments':
        return (
          <AppointmentCalendar 
            appointments={appointments} 
            visits={visits}
            patients={patients}
            initialTab={appointmentsInitialTab}
            onSelectPatient={(p) => handleViewDetails(p, 'appointments')}
            onUpdateStatus={async (id, status) => {
              try {
                await updateAppointmentStatus(id, status);
                setAppointments(prev => prev.map(a => a.id === id ? { ...a, status: status as any } : a));
                toast.success(`Appointment marked as ${status}.`);
              } catch (error) {
                toast.error(extractReadableFirestoreError(error, 'Failed to update appointment status.'));
              }
            }}
            onOpenVisit={(patient) => {
              handleRecordVisit(patient);
            }}
          />
        );
      case 'viral-load':
        return (
          <ViralLoadManager 
            patients={patients} 
            tracks={counselingTracks}
            visits={visits}
            onRecordVl={handleRecordVisit}
            onSelectPatient={(p) => handleViewDetails(p, 'viral-load')}
          />
        );
      case 'reports':
        return (
          <Reports
            patients={patients}
            visits={visits}
            tracks={counselingTracks}
            appointments={appointments}
          />
        );
      case 'admin':
        return <AdminPanel />;
      case 'settings':
        return <Settings />;
      default:
        return (
          <div className="flex h-[60vh] items-center justify-center">
            <div className="text-center">
              <h2 className="text-xl font-semibold text-slate-900">Coming Soon</h2>
              <p className="text-slate-500">This view is currently under development.</p>
            </div>
          </div>
        );
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#0e0e0e] md:bg-[#1e1f20]">
        <div className="flex flex-col items-center gap-4">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-[#8ab4f8] border-t-transparent" />
          <p className="text-sm font-medium text-[#c4c7c5]">Loading OTZ Clinic System...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  return (
    <div className="flex h-screen bg-slate-50 dark:bg-slate-950 overflow-hidden transition-colors duration-300">
      <Sidebar
        currentView={currentView}
        onViewChange={handleNavigate}
        onLogout={logout}
        appointments={appointments}
        repeatVlDueCount={repeatVlDueCount}
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
      />

      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
        {/* Top Header Bar */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 px-4 sm:px-6 lg:px-8 backdrop-blur-xs print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="flex lg:hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="hidden sm:inline-block text-sm font-bold tracking-wide uppercase text-slate-500 dark:text-slate-400 truncate">
              {currentView === 'patient-details'
                ? 'Client Profile'
                : currentView === 'pending-vl'
                ? 'Pending Viral Loads'
                : currentView.replace('-', ' ')}
            </span>
            {isAdmin && (
              <span className="hidden xl:inline-flex items-center gap-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 px-3 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60 shadow-2xs whitespace-nowrap">
                <ShieldCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                Superuser Mode
              </span>
            )}
          </div>

          {/* Global Client Quick Search */}
          <GlobalQuickSearch
            patients={patients}
            tracks={counselingTracks}
            visits={visits}
            onSelectPatient={(p) => handleViewDetails(p, currentView)}
            onRecordVisit={handleRecordVisit}
          />

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Privacy Mode Toggle */}
            <button
              type="button"
              onClick={togglePrivacyMode}
              title="Toggle Privacy Mode to mask patient names, phone numbers, and IDs on public screens"
              className={cn(
                'flex items-center gap-1.5 rounded-xl px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold transition-all duration-200 border shadow-2xs cursor-pointer',
                privacyMode
                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-800 hover:bg-amber-500/20'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200/70'
              )}
            >
              {privacyMode ? (
                <>
                  <EyeOff className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <span className="hidden md:inline">Privacy: ON</span>
                </>
              ) : (
                <>
                  <Eye className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                  <span className="hidden md:inline">Privacy: OFF</span>
                </>
              )}
            </button>

            {/* User identity info */}
            <div className="flex items-center gap-2 border-l border-slate-200 dark:border-slate-800 pl-2 sm:pl-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 font-bold text-xs">
                {user?.displayName?.charAt(0).toUpperCase() || user?.email?.charAt(0).toUpperCase() || 'U'}
              </div>
              <div className="hidden lg:block text-left">
                <p className="text-xs font-semibold text-slate-900 dark:text-white leading-tight">
                  {user?.displayName || user?.email?.split('@')[0]}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                  {user?.role?.toUpperCase() || (isAdmin ? 'ADMIN' : 'STAFF')}
                </p>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          <div className="mx-auto max-w-7xl">
            <AnimatePresence mode="wait">
              <motion.div
                key={currentView}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
              >
                {renderView()}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      <Modal
        isOpen={isPatientModalOpen}
        onClose={() => closeModal('patient')}
        title={activeSelectedPatient ? 'Edit Patient' : 'Register New Patient'}
        size="xl"
      >
        <PatientForm
          patient={activeSelectedPatient}
          onSubmit={handlePatientSubmit}
          onCancel={() => closeModal('patient')}
        />
      </Modal>

      <Modal
        isOpen={isVisitModalOpen}
        onClose={() => closeModal('visit')}
        title="Record Clinic Visit"
        size="xl"
      >
        {activeSelectedPatient && (
          <VisitForm
            patient={activeSelectedPatient}
            initialType={selectedVisitType}
            onSubmit={handleVisitSubmit}
            onCancel={() => closeModal('visit')}
            isSubmitting={isSubmittingVisit}
            submitError={visitSubmitError}
          />
        )}
      </Modal>

      <Modal
        isOpen={isAppointmentModalOpen}
        onClose={() => closeModal('appointment')}
        title="Schedule Appointment"
        size="md"
      >
        {activeSelectedPatient && (
          <AppointmentForm
            patient={activeSelectedPatient}
            onSubmit={handleAppointmentSubmit}
            onCancel={() => closeModal('appointment')}
          />
        )}
      </Modal>

      <Modal
        isOpen={isTransferModalOpen}
        onClose={() => closeModal('transfer')}
        title="Transfer Out Client"
        size="md"
      >
        {activeSelectedPatient && (
          <TransferForm
            patient={activeSelectedPatient}
            onSubmit={handleTransferSubmit}
            onCancel={() => closeModal('transfer')}
          />
        )}
      </Modal>
    </div>
  );
}
