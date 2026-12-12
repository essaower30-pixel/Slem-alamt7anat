import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { SYRIAN_SUBJECTS } from '../data/syrianPresets';
import type { Rubric, StudentExamResult, TeacherProfile } from '../types';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';

export const TEACHER_SESSION_KEY = 'sullam_teacher_session_v1';
const LOCAL_ACCOUNTS_KEY = 'sullam_local_teachers_v1';

export interface TeacherSession {
  uid: string;
  fullName: string;
  subject: string;
  contact: string;
  schoolName: string;
  governorate: string;
}

interface LocalRegisteredAccount extends TeacherSession {
  authKey: string;
  password: string;
}

function getLocalAccounts(): LocalRegisteredAccount[] {
  try {
    const raw = localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalAccount(account: LocalRegisteredAccount): void {
  try {
    const list = getLocalAccounts().filter(
      (a) => a.authKey !== account.authKey
    );
    localStorage.setItem(
      LOCAL_ACCOUNTS_KEY,
      JSON.stringify([account, ...list])
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function getSavedTeacherSession(): TeacherSession | null {
  try {
    const raw = localStorage.getItem(TEACHER_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TeacherSession>;
    if (parsed.uid && parsed.fullName && parsed.subject) {
      return {
        uid: parsed.uid,
        fullName: parsed.fullName,
        subject: parsed.subject,
        contact: parsed.contact || '',
        schoolName: parsed.schoolName || '',
        governorate: parsed.governorate || 'دمشق',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveTeacherSession(session: TeacherSession): void {
  try {
    localStorage.setItem(TEACHER_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearTeacherSession(): void {
  try {
    localStorage.removeItem(TEACHER_SESSION_KEY);
  } catch {
    // Ignore
  }
}

function normalizeArabicDigits(str: string): string {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  return str.replace(/[٠-٩]/g, (d) => String(arabicIndic.indexOf(d)));
}

/**
 * Supports both email addresses and phone numbers cleanly.
 */
export function normalizeContactToAuthEmail(rawInput: string): {
  authEmail: string;
  displayContact: string;
  isPhone: boolean;
} {
  const trimmed = normalizeArabicDigits(rawInput.trim());
  if (trimmed.includes('@')) {
    return {
      authEmail: trimmed.toLowerCase(),
      displayContact: trimmed,
      isPhone: false,
    };
  }
  const digits = trimmed.replace(/[^\d+]/g, '').replace(/^\+/, '');
  if (digits.length < 4) {
    throw new Error(
      'يرجى إدخال بريد إلكتروني صحيح أو رقم هاتف مكوّن من 4 أرقام على الأقل.'
    );
  }
  return {
    authEmail: `phone_${digits}@sullam-teacher.app`,
    displayContact: trimmed,
    isPhone: true,
  };
}

/**
 * Firebase Auth enforces a 6-character minimum internally; pad shorter passwords
 * deterministically so teachers can freely use short passwords like "1234".
 */
function deriveFirebasePassword(rawPassword: string): string {
  return rawPassword.length >= 6 ? rawPassword : `${rawPassword}__sullam_v1`;
}

function makeLocalUid(authKey: string): string {
  let hash = 0;
  for (let i = 0; i < authKey.length; i++) {
    hash = (hash * 31 + authKey.charCodeAt(i)) >>> 0;
  }
  return `teacher_${hash.toString(36)}_${Date.now().toString(36)}`;
}

export async function registerTeacherAccount(params: {
  fullName: string;
  contact: string;
  password: string;
  subject: string;
}): Promise<TeacherSession> {
  const fullName = params.fullName.trim();
  const subject = params.subject.trim() || SYRIAN_SUBJECTS[0];
  const password = params.password;
  if (fullName.length < 2) {
    throw new Error('يرجى إدخال الاسم الكامل للمدرس.');
  }
  if (!password || password.length < 1) {
    throw new Error('يرجى إدخال كلمة المرور.');
  }

  const { authEmail, displayContact } = normalizeContactToAuthEmail(
    params.contact
  );
  const fbPassword = deriveFirebasePassword(password);

  // 1. Try Firebase Auth seamlessly when enabled; silently skip if disabled (operation-not-allowed) or offline
  let firebaseUid = '';
  let firebaseSucceeded = false;
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const cred = await createUserWithEmailAndPassword(
        auth,
        authEmail,
        fbPassword
      );
      firebaseUid = cred.user.uid;
      firebaseSucceeded = true;
      await updateProfile(cred.user, { displayName: fullName }).catch(() => {});
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/email-already-in-use') {
        throw new Error(
          'هذا البريد أو رقم الهاتف مسجّل مسبقاً. انتقل إلى تبويب «تسجيل الدخول».'
        );
      }
      // For auth/operation-not-allowed or network errors, fall through silently without any warning!
    }
  }

  if (firebaseSucceeded && firebaseUid) {
    const teacherPath = `teachers/${firebaseUid}`;
    try {
      await setDoc(doc(db, 'teachers', firebaseUid), {
        uid: firebaseUid,
        fullName,
        subject,
        contact: displayContact,
        schoolName: '',
        governorate: 'دمشق',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        handleFirestoreError(err, OperationType.CREATE, teacherPath);
      }
    }

    const session: TeacherSession = {
      uid: firebaseUid,
      fullName,
      subject,
      contact: displayContact,
      schoolName: '',
      governorate: 'دمشق',
    };
    saveLocalAccount({ ...session, authKey: authEmail, password });
    saveTeacherSession(session);
    return session;
  }

  // 2. Seamless Direct Registration (Server Store + Local Device Store) without Firebase Auth blocker
  let session: TeacherSession | null = null;
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          contact: displayContact,
          authKey: authEmail,
          password,
          subject,
        }),
      });
      const data = await res.json();
      if (res.status === 409) {
        throw new Error(
          data.error ||
            'هذا البريد أو رقم الهاتف مسجّل مسبقاً. يمكنك الدخول من تبويب «تسجيل الدخول».'
        );
      }
      if (res.ok && data.session) {
        session = data.session as TeacherSession;
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('مسجّل مسبقاً')) {
        throw err;
      }
    }
  }

  if (!session) {
    const existingLocal = getLocalAccounts().find(
      (a) => a.authKey === authEmail
    );
    if (existingLocal) {
      throw new Error(
        'هذا البريد أو رقم الهاتف مسجّل مسبقاً. انتقل إلى تبويب «تسجيل الدخول».'
      );
    }
    session = {
      uid: makeLocalUid(authEmail),
      fullName,
      subject,
      contact: displayContact,
      schoolName: '',
      governorate: 'دمشق',
    };
  }

  saveLocalAccount({ ...session, authKey: authEmail, password });
  saveTeacherSession(session);
  return session;
}

export async function loginTeacherAccount(params: {
  contact: string;
  password: string;
}): Promise<TeacherSession> {
  const password = params.password;
  if (!password) {
    throw new Error('يرجى إدخال كلمة المرور.');
  }
  const { authEmail, displayContact } = normalizeContactToAuthEmail(
    params.contact
  );
  const fbPassword = deriveFirebasePassword(password);

  // 1. Check Firebase Auth if online and enabled
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const cred = await signInWithEmailAndPassword(
        auth,
        authEmail,
        fbPassword
      );
      const uid = cred.user.uid;
      const fallbackName = cred.user.displayName || 'مدرس';
      let session: TeacherSession | null = null;
      const teacherPath = `teachers/${uid}`;
      try {
        const snap = await getDoc(doc(db, 'teachers', uid));
        if (snap.exists()) {
          const data = snap.data() as Partial<TeacherSession>;
          session = {
            uid,
            fullName: String(data.fullName || fallbackName),
            subject: String(data.subject || SYRIAN_SUBJECTS[0]),
            contact: String(data.contact || displayContact),
            schoolName: String(data.schoolName || ''),
            governorate: String(data.governorate || 'دمشق'),
          };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.GET, teacherPath);
        }
      }

      if (!session) {
        session = {
          uid,
          fullName: fallbackName,
          subject: SYRIAN_SUBJECTS[0],
          contact: displayContact,
          schoolName: '',
          governorate: 'دمشق',
        };
      }
      saveLocalAccount({ ...session, authKey: authEmail, password });
      saveTeacherSession(session);
      return session;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-credential'
      ) {
        // Also check local/server store in case account was created via direct registration
      }
      // Fall through cleanly to server/local account login
    }
  }

  // 2. Check Server Account Store
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contact: displayContact,
          authKey: authEmail,
          password,
        }),
      });
      const data = await res.json();
      if (res.ok && data.session) {
        const session = data.session as TeacherSession;
        saveLocalAccount({ ...session, authKey: authEmail, password });
        saveTeacherSession(session);
        return session;
      }
      if (res.status === 401) {
        throw new Error(data.error || 'كلمة المرور غير صحيحة.');
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('كلمة المرور')) {
        throw err;
      }
    }
  }

  // 3. Check Local Device Account Registry (supports offline login too!)
  const localAcc = getLocalAccounts().find((a) => a.authKey === authEmail);
  if (!localAcc) {
    throw new Error(
      'لم يتم العثور على هذا الحساب. يمكنك إنشاء حساب جديد من تبويب «تسجيل مدرس جديد».'
    );
  }
  if (localAcc.password !== password) {
    throw new Error('كلمة المرور غير صحيحة.');
  }

  const session: TeacherSession = {
    uid: localAcc.uid,
    fullName: localAcc.fullName,
    subject: localAcc.subject,
    contact: localAcc.contact,
    schoolName: localAcc.schoolName,
    governorate: localAcc.governorate,
  };
  saveTeacherSession(session);
  return session;
}

export async function logoutTeacherAccount(): Promise<void> {
  clearTeacherSession();
  try {
    await signOut(auth);
  } catch {
    // Offline sign-out still succeeds locally by clearing session
  }
}

export async function fetchTeacherProfileFromFirestore(
  uid: string
): Promise<TeacherSession | null> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return null;
  const path = `teachers/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'teachers', uid));
    if (!snap.exists()) return null;
    const d = snap.data() as Partial<TeacherSession>;
    const session: TeacherSession = {
      uid,
      fullName: String(d.fullName || ''),
      subject: String(d.subject || SYRIAN_SUBJECTS[0]),
      contact: String(d.contact || ''),
      schoolName: String(d.schoolName || ''),
      governorate: String(d.governorate || 'دمشق'),
    };
    saveTeacherSession(session);
    return session;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      handleFirestoreError(err, OperationType.GET, path);
    }
    return null;
  }
}

export async function updateTeacherProfileInFirestore(
  session: TeacherSession,
  nextProfile: TeacherProfile
): Promise<TeacherSession> {
  const updatedSession: TeacherSession = {
    ...session,
    fullName: (nextProfile.teacherName || session.fullName).trim(),
    schoolName: (nextProfile.schoolName || '').trim(),
    governorate: (nextProfile.governorate || 'دمشق').trim(),
    subject: session.subject,
  };
  saveTeacherSession(updatedSession);

  if (!auth.currentUser || auth.currentUser.uid !== session.uid) {
    return updatedSession;
  }

  const docPath = `teachers/${session.uid}`;
  try {
    const ref = doc(db, 'teachers', session.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        fullName: updatedSession.fullName,
        contact: updatedSession.contact || 'teacher',
        schoolName: updatedSession.schoolName,
        governorate: updatedSession.governorate,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: session.uid,
        fullName: updatedSession.fullName,
        subject: updatedSession.subject,
        contact: updatedSession.contact || 'teacher',
        schoolName: updatedSession.schoolName,
        governorate: updatedSession.governorate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      handleFirestoreError(err, OperationType.UPDATE, docPath);
    }
  }

  return updatedSession;
}

function sanitizeDocId(rawId: string, prefix: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  return cleaned || `${prefix}-${Date.now()}`;
}

export async function fetchRubricsFromFirestore(
  uid: string
): Promise<Rubric[]> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return [];
  const path = 'rubrics';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: String(data.id || d.id),
        title: String(data.title || 'سلم تصحيح'),
        gradeLevel: String(data.gradeLevel || ''),
        section: String(data.section || ''),
        examDate:
          typeof data.examDate === 'string' && data.examDate.trim()
            ? data.examDate.trim()
            : undefined,
        subject: String(data.subject || ''),
        books: Array.isArray(data.books)
          ? data.books.map((b) => String(b || '').trim()).filter(Boolean).slice(0, 10)
          : undefined,
        totalMarks: Number(data.totalMarks || 100),
        passPercentage: Number(data.passPercentage ?? 40),
        questions: Array.isArray(data.questions)
          ? (data.questions as Rubric['questions']).slice(0, 50)
          : [],
        createdAt:
          typeof data.createdAt === 'string'
            ? data.createdAt
            : new Date().toISOString(),
        updatedAt:
          typeof data.updatedAt === 'string'
            ? data.updatedAt
            : new Date().toISOString(),
      };
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
    return [];
  }
}

export async function saveRubricToFirestore(
  uid: string,
  rubric: Rubric,
  lockedSubject: string
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const docId = sanitizeDocId(rubric.id, 'rubric');
  const path = `rubrics/${docId}`;
  const cleanBooks = (rubric.books || [])
    .map((b) => String(b || '').trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, 10);

  const cleanQuestions = (rubric.questions || []).slice(0, 50).map((q, idx) => ({
    id: String(q.id || `q-${idx + 1}`),
    order: Number(q.order || idx + 1),
    title: String(q.title || `السؤال ${idx + 1}`).slice(0, 250),
    category: String(q.category || 'essay'),
    maxMarks: Math.max(0.5, Number(q.maxMarks) || 1),
    modelAnswer: String(q.modelAnswer || '').slice(0, 1000),
    gradingNotes: String(q.gradingNotes || '').slice(0, 400),
    ...(q.bookName?.trim()
      ? { bookName: String(q.bookName).trim().slice(0, 60) }
      : {}),
    ...(q.passageTitle?.trim()
      ? { passageTitle: String(q.passageTitle).trim().slice(0, 160) }
      : {}),
    ...(q.passageText?.trim()
      ? { passageText: String(q.passageText).trim().slice(0, 1500) }
      : {}),
  }));

  if (cleanQuestions.length === 0) return;

  const cleanExamDate = String(rubric.examDate || '').trim().slice(0, 40);

  try {
    const ref = doc(db, 'rubrics', docId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        title: String(rubric.title || 'سلم تصحيح').slice(0, 200),
        gradeLevel: String(rubric.gradeLevel || 'الصف السابع').slice(0, 100),
        section: String(rubric.section || '').slice(0, 60),
        examDate: cleanExamDate,
        books: cleanBooks,
        totalMarks: Math.max(1, Math.min(1000, Number(rubric.totalMarks) || 100)),
        passPercentage: Math.max(
          0,
          Math.min(100, Number(rubric.passPercentage ?? 40))
        ),
        questions: cleanQuestions,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: docId,
        ownerId: uid,
        title: String(rubric.title || 'سلم تصحيح').slice(0, 200),
        gradeLevel: String(rubric.gradeLevel || 'الصف السابع').slice(0, 100),
        section: String(rubric.section || '').slice(0, 60),
        examDate: cleanExamDate,
        subject: String(lockedSubject || rubric.subject || SYRIAN_SUBJECTS[0]).slice(
          0,
          80
        ),
        books: cleanBooks,
        totalMarks: Math.max(1, Math.min(1000, Number(rubric.totalMarks) || 100)),
        passPercentage: Math.max(
          0,
          Math.min(100, Number(rubric.passPercentage ?? 40))
        ),
        questions: cleanQuestions,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }
}

export async function deleteRubricFromFirestore(
  uid: string,
  rubricId: string
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const docId = sanitizeDocId(rubricId, 'rubric');
  const path = `rubrics/${docId}`;
  try {
    await deleteDoc(doc(db, 'rubrics', docId));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  }
}

export async function fetchResultsFromFirestore(
  uid: string
): Promise<StudentExamResult[]> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return [];
  const path = 'results';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: String(data.id || d.id),
        rubricId: String(data.rubricId || ''),
        rubricTitle: String(data.rubricTitle || ''),
        gradeLevel: String(data.gradeLevel || ''),
        studentName: String(data.studentName || ''),
        examNumber: String(data.examNumber || ''),
        section: String(data.section || ''),
        totalScore: Number(data.totalScore || 0),
        maxTotalMarks: Number(data.maxTotalMarks || 100),
        percentage: Number(data.percentage || 0),
        passed: Boolean(data.passed),
        gradeLabel: String(data.gradeLabel || ''),
        questionResults: Array.isArray(data.questionResults)
          ? (data.questionResults as StudentExamResult['questionResults']).slice(
              0,
              50
            )
          : [],
        teacherNotes: String(data.teacherNotes || ''),
        gradedAt: String(data.gradedAt || new Date().toISOString()),
      };
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
    return [];
  }
}

export async function saveResultToFirestore(
  uid: string,
  result: StudentExamResult
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const docId = sanitizeDocId(result.id, 'res');
  const rubricId = sanitizeDocId(result.rubricId, 'rubric');
  const path = `results/${docId}`;

  const cleanQuestions = (result.questionResults || [])
    .slice(0, 50)
    .map((q) => ({
      questionId: String(q.questionId || ''),
      questionTitle: String(q.questionTitle || '').slice(0, 200),
      maxMarks: Number(q.maxMarks || 0),
      score: Number(q.score || 0),
      studentAnswerSummary: String(q.studentAnswerSummary || '').slice(0, 350),
      ocrTranscribedText: String(q.ocrTranscribedText || '').slice(0, 400),
      lexicalMatchPercent: Number(q.lexicalMatchPercent ?? 0),
      aiFeedback: String(q.aiFeedback || '').slice(0, 300),
      confidence: q.confidence || 'medium',
    }));

  const sharedPayload = {
    rubricId,
    rubricTitle: String(result.rubricTitle || 'سلم تصحيح').slice(0, 200),
    gradeLevel: String(result.gradeLevel || 'الصف السابع').slice(0, 100),
    studentName: String(result.studentName || 'طالب').slice(0, 120),
    examNumber: String(result.examNumber || '').slice(0, 40),
    section: String(result.section || '').slice(0, 60),
    totalScore: Math.max(0, Math.min(1000, Number(result.totalScore) || 0)),
    maxTotalMarks: Math.max(
      1,
      Math.min(1000, Number(result.maxTotalMarks) || 100)
    ),
    percentage: Math.max(0, Math.min(100, Number(result.percentage) || 0)),
    passed: Boolean(result.passed),
    gradeLabel: String(result.gradeLabel || '').slice(0, 40),
    questionResults: cleanQuestions,
    teacherNotes: String(result.teacherNotes || '').slice(0, 500),
    gradedAt: String(result.gradedAt || new Date().toISOString()).slice(0, 60),
  };

  try {
    const ref = doc(db, 'results', docId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        ...sharedPayload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: docId,
        ownerId: uid,
        ...sharedPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }
}

export async function deleteResultFromFirestore(
  uid: string,
  resultId: string
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const docId = sanitizeDocId(resultId, 'res');
  const path = `results/${docId}`;
  try {
    await deleteDoc(doc(db, 'results', docId));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  }
}
