import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import type {
  ExamPageImage,
  Rubric,
  StudentExamResult,
  TeacherProfile,
} from './types';
import { SYRIAN_GRADE_LEVELS } from './data/syrianPresets';
import { auth } from './firebase';
import { AuthScreen } from './components/AuthScreen';
import { Header, type AppView } from './components/Header';
import { BottomToolbar } from './components/BottomToolbar';
import { TeacherGuideModal } from './components/TeacherGuideModal';
import { AccountModal } from './components/AccountModal';
import { SimplifiedGradingFlow } from './components/SimplifiedGradingFlow';
import {
  HandwritingToPrintConverter,
  type PrintedItem,
} from './components/HandwritingToPrintConverter';
import { ResultsLedger } from './components/ResultsLedger';
import { ArchitectureBlueprint } from './components/ArchitectureBlueprint';
import { OfflineIndicator } from './components/OfflineIndicator';
import { exportResultsToExcel } from './utils/excelExport';
import {
  deleteResultFromFirestore,
  deleteRubricFromFirestore,
  fetchResultsFromFirestore,
  fetchRubricsFromFirestore,
  fetchTeacherProfileFromFirestore,
  getSavedTeacherSession,
  logoutTeacherAccount,
  saveResultToFirestore,
  saveRubricToFirestore,
  saveTeacherSession,
  updateTeacherProfileInFirestore,
  type TeacherSession,
} from './utils/firebaseService';
import {
  enqueueOfflineMutation,
  flushOfflineQueue,
  loadLocalSnapshot,
  persistLocalProfile,
  persistLocalResults,
  persistLocalRubrics,
  upsertLocalResultList,
  upsertLocalRubricList,
} from './utils/offlineStore';

const DEFAULT_PROFILE: TeacherProfile = {
  teacherName: '',
  schoolName: '',
  governorate: 'دمشق',
  defaultSubject: 'التربية الدينية الإسلامية',
};

function mergeById<T extends { id: string }>(primary: T[], secondary: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of secondary) map.set(item.id, item);
  for (const item of primary) map.set(item.id, item);
  return Array.from(map.values());
}

function filterTeacherRubrics(list: Rubric[], subject: string): Rubric[] {
  return list.filter(
    (r) => !r.id.startsWith('preset-') && r.subject === subject
  );
}

const ACTIVE_VIEW_STORAGE_KEY = 'sullam_active_view_v1';
const PRINT_SUBMODE_STORAGE_KEY = 'sullam_print_submode_v1';
const ACTIVE_RUBRIC_STORAGE_KEY = 'sullam_active_rubric_v1';

const VALID_APP_VIEWS: readonly AppView[] = [
  'flow',
  'print',
  'results',
  'architecture',
];

function getSavedActiveView(): AppView {
  try {
    const saved = localStorage.getItem(ACTIVE_VIEW_STORAGE_KEY);
    if (saved && VALID_APP_VIEWS.includes(saved as AppView)) {
      return saved as AppView;
    }
  } catch {
    // Ignore storage errors
  }
  return 'flow';
}

function getSavedPrintSubMode(): 'handwriting' | 'book_a4' {
  try {
    const saved = localStorage.getItem(PRINT_SUBMODE_STORAGE_KEY);
    if (saved === 'handwriting' || saved === 'book_a4') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'book_a4';
}

function getSavedActiveRubricId(): string {
  try {
    return localStorage.getItem(ACTIVE_RUBRIC_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export default function App() {
  const [teacherSession, setTeacherSession] = useState<TeacherSession | null>(
    () => getSavedTeacherSession()
  );
  const [activeView, setActiveView] = useState<AppView>(() =>
    getSavedActiveView()
  );
  const [rubrics, setRubrics] = useState<Rubric[]>([]);
  const [activeRubricId, setActiveRubricId] = useState<string>(() =>
    getSavedActiveRubricId()
  );
  const [results, setResults] = useState<StudentExamResult[]>([]);
  const [profile, setProfile] = useState<TeacherProfile>(() => {
    const saved = getSavedTeacherSession();
    return saved
      ? {
          teacherName: saved.fullName,
          schoolName: saved.schoolName,
          governorate: saved.governorate || 'دمشق',
          defaultSubject: saved.subject,
        }
      : DEFAULT_PROFILE;
  });
  const [editingResult, setEditingResult] = useState<StudentExamResult | null>(
    null
  );
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [printSourcePages, setPrintSourcePages] = useState<ExamPageImage[]>([]);
  const [printSubMode, setPrintSubMode] = useState<'handwriting' | 'book_a4'>(
    () => getSavedPrintSubMode()
  );
  const [startBlankRubricKey, setStartBlankRubricKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [justSyncedCount, setJustSyncedCount] = useState(0);

  const syncWithBackendAndFirestore = useCallback(
    async (session: TeacherSession, showNotification = false) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return;
      }
      setIsSyncing(true);
      try {
        // 1. Flush offline server queue
        const { syncedCount, remainingQueue } = await flushOfflineQueue();
        setPendingSyncCount(remainingQueue.length);

        // 2. Fetch from Firestore (owner-scoped) if Firebase Auth user is active
        const [fsProfile, fsRubrics, fsResults] = await Promise.all([
          fetchTeacherProfileFromFirestore(session.uid),
          fetchRubricsFromFirestore(session.uid),
          fetchResultsFromFirestore(session.uid),
        ]);

        if (fsProfile) {
          setTeacherSession(fsProfile);
          const mergedProfile: TeacherProfile = {
            teacherName: fsProfile.fullName,
            schoolName: fsProfile.schoolName,
            governorate: fsProfile.governorate || 'دمشق',
            defaultSubject: fsProfile.subject,
          };
          setProfile(mergedProfile);
          await persistLocalProfile(mergedProfile);
        }

        // 3. Also reconcile with local Express endpoints seamlessly
        const [rubricsRes, resultsRes] = await Promise.all([
          fetch('/api/rubrics').catch(() => null),
          fetch('/api/results').catch(() => null),
        ]);

        const apiRubrics: Rubric[] =
          rubricsRes && rubricsRes.ok
            ? ((await rubricsRes.json()).rubrics as Rubric[]) || []
            : [];
        const apiResults: StudentExamResult[] =
          resultsRes && resultsRes.ok
            ? ((await resultsRes.json()).results as StudentExamResult[]) || []
            : [];

        if (remainingQueue.every((m) => m.type !== 'save_rubric')) {
          const mergedRubrics = filterTeacherRubrics(
            mergeById(fsRubrics, apiRubrics),
            session.subject
          );
          setRubrics(mergedRubrics);
          await persistLocalRubrics(mergedRubrics);
          setActiveRubricId((prev) =>
            mergedRubrics.some((r) => r.id === prev)
              ? prev
              : mergedRubrics[0]?.id || ''
          );
        }

        if (
          (fsResults.length > 0 || apiResults.length > 0) &&
          remainingQueue.every(
            (m) => m.type !== 'save_result' && m.type !== 'delete_result'
          )
        ) {
          const mergedResults = mergeById(fsResults, apiResults);
          setResults(mergedResults);
          await persistLocalResults(mergedResults);
        }

        if (showNotification && syncedCount > 0) {
          setJustSyncedCount(syncedCount);
          setTimeout(() => setJustSyncedCount(0), 4000);
        }
      } catch {
        // Offline or unreachable — IndexedDB + Firestore cache remains active
      } finally {
        setIsSyncing(false);
      }
    },
    []
  );

  // Sync Firebase Auth state when available (without clearing localStorage session offline!)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser && !getSavedTeacherSession()) {
        void fetchTeacherProfileFromFirestore(fbUser.uid).then((prof) => {
          if (prof) {
            setTeacherSession(prof);
            setProfile({
              teacherName: prof.fullName,
              schoolName: prof.schoolName,
              governorate: prof.governorate || 'دمشق',
              defaultSubject: prof.subject,
            });
          }
        });
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!teacherSession) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);

    const initOfflineFirst = async () => {
      const snapshot = await loadLocalSnapshot({
        teacherName: teacherSession.fullName,
        schoolName: teacherSession.schoolName,
        governorate: teacherSession.governorate || 'دمشق',
        defaultSubject: teacherSession.subject,
      });

      if (!cancelled) {
        const filteredRubrics = filterTeacherRubrics(
          snapshot.rubrics,
          teacherSession.subject
        );
        setRubrics(filteredRubrics);
        const savedRubricId = getSavedActiveRubricId();
        setActiveRubricId(
          filteredRubrics.some((r) => r.id === savedRubricId)
            ? savedRubricId
            : filteredRubrics[0]?.id || ''
        );
        if (filteredRubrics.length !== snapshot.rubrics.length) {
          void persistLocalRubrics(filteredRubrics);
        }
        setResults(snapshot.results);
        setProfile({
          ...snapshot.profile,
          teacherName: snapshot.profile.teacherName || teacherSession.fullName,
          defaultSubject: teacherSession.subject,
        });
        setPendingSyncCount(snapshot.queue.length);
        setIsLoading(false);
      }

      if (!cancelled && (typeof navigator === 'undefined' || navigator.onLine)) {
        await syncWithBackendAndFirestore(teacherSession, false);
      }
    };

    void initOfflineFirst();

    const handleOnline = () => {
      void syncWithBackendAndFirestore(teacherSession, true);
    };

    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
    };
  }, [teacherSession, syncWithBackendAndFirestore]);

  const handleAuthenticated = async (session: TeacherSession) => {
    saveTeacherSession(session);
    setTeacherSession(session);
    const nextProf: TeacherProfile = {
      teacherName: session.fullName,
      schoolName: session.schoolName,
      governorate: session.governorate || 'دمشق',
      defaultSubject: session.subject,
    };
    setProfile(nextProf);
    await persistLocalProfile(nextProf);
    setActiveView('flow');
  };

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_VIEW_STORAGE_KEY, activeView);
    } catch {
      // Ignore storage errors
    }
  }, [activeView]);

  useEffect(() => {
    try {
      localStorage.setItem(PRINT_SUBMODE_STORAGE_KEY, printSubMode);
    } catch {
      // Ignore storage errors
    }
  }, [printSubMode]);

  useEffect(() => {
    try {
      if (activeRubricId) {
        localStorage.setItem(ACTIVE_RUBRIC_STORAGE_KEY, activeRubricId);
      } else {
        localStorage.removeItem(ACTIVE_RUBRIC_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [activeRubricId]);

  const handleLogout = async () => {
    await logoutTeacherAccount();
    setTeacherSession(null);
    setEditingResult(null);
    setActiveView('flow');
    setPrintSubMode('book_a4');
    setActiveRubricId('');
    try {
      localStorage.removeItem(ACTIVE_VIEW_STORAGE_KEY);
      localStorage.removeItem(PRINT_SUBMODE_STORAGE_KEY);
      localStorage.removeItem(ACTIVE_RUBRIC_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const handleSaveRubric = async (rubric: Rubric) => {
    if (!teacherSession) return;
    const enforcedRubric: Rubric = {
      ...rubric,
      subject: teacherSession.subject,
    };

    const nextLocal = upsertLocalRubricList(rubrics, enforcedRubric);
    setRubrics(nextLocal);
    setActiveRubricId(enforcedRubric.id);
    await persistLocalRubrics(nextLocal);

    // Save to Firestore (auto-queued offline via enableIndexedDbPersistence)
    void saveRubricToFirestore(
      teacherSession.uid,
      enforcedRubric,
      teacherSession.subject
    );

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const q = await enqueueOfflineMutation({
        type: 'save_rubric',
        payload: enforcedRubric,
      });
      setPendingSyncCount(q.length);
      return;
    }

    try {
      const res = await fetch('/api/rubrics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rubric: enforcedRubric }),
      });
      if (!res.ok) throw new Error('offline-fallback');
      const data = await res.json();
      if (Array.isArray(data.rubrics)) {
        const filtered = filterTeacherRubrics(
          data.rubrics,
          teacherSession.subject
        );
        setRubrics(filtered);
        await persistLocalRubrics(filtered);
      }
      if (data.rubric?.id) {
        setActiveRubricId(data.rubric.id);
      }
    } catch {
      const q = await enqueueOfflineMutation({
        type: 'save_rubric',
        payload: enforcedRubric,
      });
      setPendingSyncCount(q.length);
    }
  };

  const handleDeleteRubric = async (id: string) => {
    if (!teacherSession) return;
    const nextLocal = rubrics.filter((r) => r.id !== id);
    setRubrics(nextLocal);
    if (activeRubricId === id) {
      setActiveRubricId(nextLocal[0]?.id || '');
    }
    await persistLocalRubrics(nextLocal);

    void deleteRubricFromFirestore(teacherSession.uid, id);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const q = await enqueueOfflineMutation({
        type: 'delete_rubric',
        payload: { id },
      });
      setPendingSyncCount(q.length);
      return;
    }

    try {
      const res = await fetch(`/api/rubrics/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('offline-fallback');
      const data = await res.json();
      if (Array.isArray(data.rubrics)) {
        const filtered = filterTeacherRubrics(
          data.rubrics,
          teacherSession.subject
        );
        setRubrics(filtered);
        await persistLocalRubrics(filtered);
        setActiveRubricId((prev) =>
          filtered.some((r) => r.id === prev) ? prev : filtered[0]?.id || ''
        );
      }
    } catch {
      const q = await enqueueOfflineMutation({
        type: 'delete_rubric',
        payload: { id },
      });
      setPendingSyncCount(q.length);
    }
  };

  const handleSaveResult = async (result: StudentExamResult) => {
    if (!teacherSession) return;
    const nextLocal = upsertLocalResultList(results, result);
    setResults(nextLocal);
    await persistLocalResults(nextLocal);

    // Save to Firestore (auto-queued offline via enableIndexedDbPersistence)
    void saveResultToFirestore(teacherSession.uid, result);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const q = await enqueueOfflineMutation({
        type: 'save_result',
        payload: result,
      });
      setPendingSyncCount(q.length);
      return;
    }

    try {
      const res = await fetch('/api/results', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ result }),
      });
      if (!res.ok) throw new Error('offline-fallback');
      const data = await res.json();
      if (Array.isArray(data.results)) {
        setResults(data.results);
        await persistLocalResults(data.results);
      }
    } catch {
      const q = await enqueueOfflineMutation({
        type: 'save_result',
        payload: result,
      });
      setPendingSyncCount(q.length);
    }
  };

  const handleDeleteResult = async (id: string) => {
    if (!teacherSession) return;
    const nextLocal = results.filter((r) => r.id !== id);
    setResults(nextLocal);
    await persistLocalResults(nextLocal);

    void deleteResultFromFirestore(teacherSession.uid, id);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const q = await enqueueOfflineMutation({
        type: 'delete_result',
        payload: { id },
      });
      setPendingSyncCount(q.length);
      return;
    }

    try {
      const res = await fetch(`/api/results/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('offline-fallback');
      const data = await res.json();
      if (Array.isArray(data.results)) {
        setResults(data.results);
        await persistLocalResults(data.results);
      }
    } catch {
      const q = await enqueueOfflineMutation({
        type: 'delete_result',
        payload: { id },
      });
      setPendingSyncCount(q.length);
    }
  };

  const handleSaveProfile = async (nextProfile: TeacherProfile) => {
    if (!teacherSession) return;
    const lockedProfile: TeacherProfile = {
      ...nextProfile,
      defaultSubject: teacherSession.subject,
    };
    setProfile(lockedProfile);
    await persistLocalProfile(lockedProfile);

    const updatedSession = await updateTeacherProfileInFirestore(
      teacherSession,
      lockedProfile
    );
    setTeacherSession(updatedSession);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const q = await enqueueOfflineMutation({
        type: 'save_profile',
        payload: lockedProfile,
      });
      setPendingSyncCount(q.length);
      return;
    }

    try {
      const res = await fetch('/api/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: lockedProfile }),
      });
      if (!res.ok) throw new Error('offline-fallback');
      const data = await res.json();
      if (data.profile) {
        setProfile({
          ...data.profile,
          defaultSubject: teacherSession.subject,
        });
        await persistLocalProfile({
          ...data.profile,
          defaultSubject: teacherSession.subject,
        });
      }
    } catch {
      const q = await enqueueOfflineMutation({
        type: 'save_profile',
        payload: lockedProfile,
      });
      setPendingSyncCount(q.length);
    }
  };

  const handleQuickExport = () => {
    if (results.length === 0) {
      setActiveView('results');
      return;
    }
    const activeRubricResults = results.filter(
      (r) => r.rubricId === activeRubricId
    );
    const listToExport =
      activeRubricResults.length > 0 ? activeRubricResults : results;
    const targetRubric = rubrics.find(
      (r) => r.id === listToExport[0].rubricId
    );
    exportResultsToExcel(listToExport, targetRubric, profile);
  };

  // Bypass AuthScreen completely whenever localStorage session exists (online OR offline!)
  if (!teacherSession) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className="min-h-screen w-full overflow-x-hidden flex flex-col bg-slate-50 text-slate-900">
      <Header
        activeView={activeView}
        onNavigate={(view) => {
          if (view !== 'flow') setEditingResult(null);
          setStartBlankRubricKey(0);
          setActiveView(view);
        }}
        resultsCount={results.length}
        teacherName={teacherSession.fullName}
        lockedSubject={teacherSession.subject}
        onLogout={handleLogout}
      />

      <main className="flex-1 w-full pb-20">
        {isLoading ? (
          <div className="max-w-7xl mx-auto px-4 py-16 flex items-center justify-center gap-3 text-slate-600 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-emerald-700" />
            <span>جارٍ تحميل سلالم التصحيح وسجل النتائج...</span>
          </div>
        ) : (
          <>
            {activeView === 'flow' && (
              <SimplifiedGradingFlow
                key={`${teacherSession.uid}-${editingResult ? editingResult.id : 'grading'}`}
                rubrics={rubrics}
                activeRubricId={activeRubricId}
                lockedSubject={teacherSession.subject}
                onSelectRubric={setActiveRubricId}
                editingResult={editingResult}
                onCancelEdit={() => setEditingResult(null)}
                onSaveResult={handleSaveResult}
                onGoToResults={() => setActiveView('results')}
                onDeleteRubric={handleDeleteRubric}
                onOpenRubricsPage={(createNew) => {
                  setStartBlankRubricKey(createNew ? Date.now() : 0);
                  setPrintSubMode('book_a4');
                  setActiveView('print');
                }}
              />
            )}

            {activeView === 'print' && (
              <HandwritingToPrintConverter
                key={`print-${printSubMode}`}
                profile={profile}
                sharedSourcePages={printSourcePages}
                initialSubMode={printSubMode}
                onSubModeChange={setPrintSubMode}
                lockedSubject={teacherSession.subject}
                savedRubrics={rubrics}
                activeRubricId={activeRubricId}
                onSelectRubric={setActiveRubricId}
                onDeleteRubric={handleDeleteRubric}
                startBlankKey={startBlankRubricKey}
                onGoToGrading={() => {
                  setStartBlankRubricKey(0);
                  setActiveView('flow');
                }}
                onSaveBookRubric={async (rubric, options) => {
                  await handleSaveRubric({
                    ...rubric,
                    subject: teacherSession.subject,
                  });
                  if (!options?.stayInBuilder) {
                    setStartBlankRubricKey(0);
                    setActiveView('flow');
                  }
                }}
                onConvertItemsToRubric={async (title, items: PrintedItem[]) => {
                  const active =
                    rubrics.find((r) => r.id === activeRubricId) || rubrics[0];
                  const count = items.length;
                  const target = 100;
                  const halfTotal = target * 2;
                  const baseHalf = Math.floor(halfTotal / Math.max(1, count));
                  const remHalf = halfTotal - baseHalf * count;
                  const now = new Date().toISOString();

                  const newRubric: Rubric = {
                    id: `rubric-print-${Date.now()}`,
                    title: title || 'سلم من النص المطبوع',
                    gradeLevel: active?.gradeLevel || SYRIAN_GRADE_LEVELS[2],
                    subject: teacherSession.subject,
                    totalMarks: target,
                    passPercentage: 40,
                    createdAt: now,
                    updatedAt: now,
                    questions: items.map((item, idx) => ({
                      id: `q-pr-${Date.now()}-${idx}`,
                      order: idx + 1,
                      title: `${item.number ? `${item.number}- ` : ''}${item.text}`,
                      category: 'essay',
                      maxMarks: Math.max(0.5, (baseHalf + (idx < remHalf ? 1 : 0)) / 2),
                      modelAnswer: item.text,
                      gradingNotes: '',
                    })),
                  };
                  await handleSaveRubric(newRubric);
                  setActiveView('flow');
                }}
              />
            )}

            {activeView === 'results' && (
              <ResultsLedger
                results={results}
                rubrics={rubrics}
                activeRubricId={activeRubricId}
                profile={profile}
                onEditResult={(res) => {
                  setEditingResult(res);
                  setActiveRubricId(res.rubricId);
                  setActiveView('flow');
                }}
                onDeleteResult={handleDeleteResult}
                onStartGrading={() => setActiveView('flow')}
              />
            )}

            {activeView === 'architecture' && <ArchitectureBlueprint />}
          </>
        )}
      </main>

      <OfflineIndicator
        pendingSyncCount={pendingSyncCount}
        isSyncing={isSyncing}
        justSyncedCount={justSyncedCount}
      />

      <BottomToolbar
        resultsCount={results.length}
        onExportExcel={handleQuickExport}
        onOpenGuide={() => setIsGuideOpen(true)}
        onOpenAccount={() => setIsAccountOpen(true)}
      />

      <TeacherGuideModal
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
      />

      <AccountModal
        isOpen={isAccountOpen}
        onClose={() => setIsAccountOpen(false)}
        profile={profile}
        onSaveProfile={handleSaveProfile}
        rubricsCount={rubrics.length}
        resultsCount={results.length}
        lockedSubject={teacherSession.subject}
        onLogout={handleLogout}
      />
    </div>
  );
}
