import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  GoogleAuthProvider,
  signOut,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { auth, db } from '../firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';

export interface User {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: string;
}

export interface RecentAccount {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  provider: 'google' | 'email';
  lastUsedAt: string;
}

interface AuthContextType {
  user: User | null;
  isAdmin: boolean;
  loading: boolean;
  isAuthenticating: boolean;
  recentAccounts: RecentAccount[];
  authRedirectError: string | null;
  clearAuthRedirectError: () => void;
  removeRecentAccount: (email: string) => void;
  loginWithGoogle: (loginHint?: string) => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  logout: () => Promise<void>;
}

const RECENT_ACCOUNTS_STORAGE_KEY = 'otz_recent_accounts';

function loadRecentAccounts(): RecentAccount[] {
  try {
    const raw = localStorage.getItem(RECENT_ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecentAccount =>
        item &&
        typeof item.email === 'string' &&
        item.email.length > 0 &&
        typeof item.displayName === 'string'
    );
  } catch {
    return [];
  }
}

function persistRecentAccounts(accounts: RecentAccount[]) {
  try {
    localStorage.setItem(RECENT_ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

function formatFirebaseAuthError(error: any): string {
  const code = error?.code || '';
  switch (code) {
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Please allow popups or open the app in a full browser tab.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in was cancelled before completing. Please try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized in Firebase Authentication. Add this URL under Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.';
    case 'auth/network-request-failed':
      return 'Network error while connecting to authentication service. Please check your connection.';
    default:
      return error?.message || 'Authentication failed. Please try again.';
  }
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [recentAccounts, setRecentAccounts] = useState<RecentAccount[]>(() => loadRecentAccounts());
  const [authRedirectError, setAuthRedirectError] = useState<string | null>(null);

  const upsertRecentAccount = useCallback((account: RecentAccount) => {
    setRecentAccounts((prev) => {
      const filtered = prev.filter(
        (item) => item.email.toLowerCase() !== account.email.toLowerCase()
      );
      const updated = [account, ...filtered].slice(0, 5);
      persistRecentAccounts(updated);
      return updated;
    });
  }, []);

  const removeRecentAccount = useCallback((email: string) => {
    setRecentAccounts((prev) => {
      const updated = prev.filter(
        (item) => item.email.toLowerCase() !== email.toLowerCase()
      );
      persistRecentAccounts(updated);
      return updated;
    });
  }, []);

  const clearAuthRedirectError = useCallback(() => {
    setAuthRedirectError(null);
  }, []);

  useEffect(() => {
    let isMounted = true;
    let redirectResolved = false;
    let authStateResolved = false;

    const finishLoadingIfReady = () => {
      if (isMounted && redirectResolved && authStateResolved) {
        setLoading(false);
      }
    };

    // Resolve any pending Google signInWithRedirect result on mount
    getRedirectResult(auth)
      .catch((error) => {
        console.error('Google redirect auth failed:', error);
        if (isMounted) {
          setAuthRedirectError(formatFirebaseAuthError(error));
        }
      })
      .finally(() => {
        redirectResolved = true;
        finishLoadingIfReady();
      });

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!isMounted) return;

      if (firebaseUser) {
        const isGoogleProvider = firebaseUser.providerData.some(
          (p) => p.providerId === 'google.com'
        );

        try {
          const userDocRef = doc(db, 'users', firebaseUser.uid);
          const userSnap = await getDoc(userDocRef);

          let role = 'staff';
          if (firebaseUser.email === 'admin@otzclinic.com') {
            role = 'admin';
          }

          if (userSnap.exists()) {
            role = userSnap.data().role || role;
          } else {
            await setDoc(userDocRef, {
              uid: firebaseUser.uid,
              email: firebaseUser.email || '',
              displayName: firebaseUser.displayName || '',
              photoURL: firebaseUser.photoURL || '',
              role: role,
              createdAt: new Date().toISOString(),
              lastLogin: new Date().toISOString(),
            });
          }

          const currentUser: User = {
            uid: firebaseUser.uid,
            email: firebaseUser.email || '',
            displayName:
              firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User',
            photoURL: firebaseUser.photoURL || '',
            role,
          };

          if (isMounted) {
            setUser(currentUser);
            setIsAdmin(role === 'admin');
            if (currentUser.email) {
              upsertRecentAccount({
                uid: currentUser.uid,
                email: currentUser.email,
                displayName: currentUser.displayName,
                photoURL: currentUser.photoURL,
                provider: isGoogleProvider ? 'google' : 'email',
                lastUsedAt: new Date().toISOString(),
              });
            }
          }
        } catch (error) {
          console.error('Error loading user profile from Firestore:', error);
          const currentUser: User = {
            uid: firebaseUser.uid,
            email: firebaseUser.email || '',
            displayName:
              firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User',
            photoURL: firebaseUser.photoURL || '',
            role: firebaseUser.email === 'admin@otzclinic.com' ? 'admin' : 'staff',
          };
          if (isMounted) {
            setUser(currentUser);
            setIsAdmin(currentUser.role === 'admin');
            if (currentUser.email) {
              upsertRecentAccount({
                uid: currentUser.uid,
                email: currentUser.email,
                displayName: currentUser.displayName,
                photoURL: currentUser.photoURL,
                provider: isGoogleProvider ? 'google' : 'email',
                lastUsedAt: new Date().toISOString(),
              });
            }
          }
        }
      } else {
        setUser(null);
        setIsAdmin(false);
      }

      authStateResolved = true;
      finishLoadingIfReady();
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [upsertRecentAccount]);

  const loginWithGoogle = async (loginHint?: string) => {
    if (isAuthenticating) return;
    setIsAuthenticating(true);
    setAuthRedirectError(null);
    try {
      const provider = new GoogleAuthProvider();
      const customParams: Record<string, string> = {
        prompt: 'select_account',
      };
      if (loginHint) {
        customParams.login_hint = loginHint;
      }
      provider.setCustomParameters(customParams);

      // Use full-page Google redirect when running top-level (desktop & mobile browsers).
      // Inside embedded preview iframes, accounts.google.com blocks iframe navigation,
      // so we safely fall back to popup there.
      const isTopLevelWindow = window.self === window.top;
      if (isTopLevelWindow) {
        await signInWithRedirect(auth, provider);
        return;
      } else {
        await signInWithPopup(auth, provider);
      }
    } catch (error: any) {
      console.error('Google Auth login failed:', error);
      throw new Error(formatFirebaseAuthError(error));
    } finally {
      setIsAuthenticating(false);
    }
  };

  const loginWithEmail = async (email: string, password: string) => {
    if (isAuthenticating) return;
    setIsAuthenticating(true);
    setAuthRedirectError(null);
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error: any) {
      console.error('Email login failed:', error);
      throw new Error(formatFirebaseAuthError(error));
    } finally {
      setIsAuthenticating(false);
    }
  };

  const signUpWithEmail = async (email: string, password: string, displayName: string) => {
    if (isAuthenticating) return;
    setIsAuthenticating(true);
    setAuthRedirectError(null);
    try {
      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      if (userCredential.user) {
        await updateProfile(userCredential.user, { displayName });
      }
    } catch (error: any) {
      console.error('Email signup failed:', error);
      throw new Error(formatFirebaseAuthError(error));
    } finally {
      setIsAuthenticating(false);
    }
  };

  const logout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error('Google Auth logout failed:', error);
      throw error;
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAdmin,
        loading,
        isAuthenticating,
        recentAccounts,
        authRedirectError,
        clearAuthRedirectError,
        removeRecentAccount,
        loginWithGoogle,
        loginWithEmail,
        signUpWithEmail,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
