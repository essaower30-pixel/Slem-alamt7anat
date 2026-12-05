/**
 * ============================================================================
 * إعدادات Firebase (Authentication & Firestore) — تطبيق «سلم - مصحح أوراق الامتحانات»
 * ============================================================================
 *
 * يتم تحميل إعدادات المشروع تلقائياً من ملف `firebase-applet-config.json`،
 * ويُعاد تصديرها هنا باسم `firebaseConfig` لسهولة المراجعة والتعديل عند الحاجة.
 *
 * خطوات تفعيل تسجيل الدخول بالبريد وكلمة المرور (Email/Password) في Firebase Console:
 * 1. افتح لوحة تحكم Firebase Console: https://console.firebase.google.com/
 * 2. اختر مشروعك (projectId الموجود في firebase-applet-config.json).
 * 3. من القائمة الجانبية اختر: Build -> Authentication (المصادقة).
 * 4. اضغط على زر Get started (البدء) إذا كانت المصادقة غير مفعّلة بعد.
 * 5. انتقل إلى تبويب Sign-in method (طرق تسجيل الدخول).
 * 6. اضغط على موفّر Email/Password (البريد الإلكتروني/كلمة المرور).
 * 7. فعّل الخيار الأول Enable (تمكين) ثم اضغط Save (حفظ).
 * ============================================================================
 */

import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  setPersistence,
} from 'firebase/auth';
import {
  doc,
  enableIndexedDbPersistence,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import firebaseAppletConfig from '../firebase-applet-config.json';

export const firebaseConfig = firebaseAppletConfig;

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Keep Auth session persisted locally across offline restarts
if (typeof window !== 'undefined') {
  setPersistence(auth, browserLocalPersistence).catch(() => {
    // Fallback to default persistence if storage restricted
  });

  // Enable full offline Firestore caching & local write queue via IndexedDB
  enableIndexedDbPersistence(db).catch((err: { code?: string }) => {
    if (err?.code === 'failed-precondition') {
      console.warn(
        'Firestore offline persistence skipped: multiple tabs open simultaneously.'
      );
    } else if (err?.code === 'unimplemented') {
      console.warn(
        'Firestore offline persistence is not supported by this browser.'
      );
    }
  });
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
