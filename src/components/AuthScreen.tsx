import React, { useState, useEffect } from 'react';
import {
  Activity,
  UserCircle2,
  Mail,
  Eye,
  EyeOff,
  X,
  ArrowLeft,
  ExternalLink,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { useAuth, RecentAccount } from '../contexts/AuthContext';

type AuthMode = 'google' | 'email-signin' | 'email-signup';
type LegalModal = 'privacy' | 'terms' | null;

function GoogleLogo({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

const AVATAR_PALETTES = [
  'bg-[#3949ab] text-[#e8eaf6]',
  'bg-[#00796b] text-[#e0f2f1]',
  'bg-[#5e35b1] text-[#ede7f6]',
  'bg-[#0277bd] text-[#e1f5fe]',
  'bg-[#ad1457] text-[#fce4ec]',
];

function AccountAvatar({ account, index }: { account: RecentAccount; index: number }) {
  const [imgError, setImgError] = useState(false);
  const initial = (account.displayName || account.email || 'U').trim().charAt(0).toUpperCase();
  const palette = AVATAR_PALETTES[index % AVATAR_PALETTES.length];

  if (account.photoURL && !imgError) {
    return (
      <img
        src={account.photoURL}
        alt={account.displayName}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-[#3c4043]"
      />
    );
  }

  return (
    <div
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-medium ${palette}`}
    >
      {initial}
    </div>
  );
}

export function AuthScreen() {
  const {
    isAuthenticating,
    recentAccounts,
    authRedirectError,
    clearAuthRedirectError,
    removeRecentAccount,
    loginWithGoogle,
    loginWithEmail,
    signUpWithEmail,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('google');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [isIframe, setIsIframe] = useState(false);
  const [activeHint, setActiveHint] = useState<string | null>(null);
  const [legalModal, setLegalModal] = useState<LegalModal>(null);

  useEffect(() => {
    setIsIframe(window.self !== window.top);
  }, []);

  const displayedError = localError || authRedirectError;

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setLocalError(null);
    clearAuthRedirectError();
  };

  const handleGoogleSignIn = async (loginHint?: string) => {
    setLocalError(null);
    clearAuthRedirectError();
    setActiveHint(loginHint || 'new');
    try {
      await loginWithGoogle(loginHint);
    } catch (err: any) {
      setLocalError(err?.message || 'Google sign-in failed. Please try again.');
      setActiveHint(null);
    }
  };

  const handleAccountSelect = (account: RecentAccount) => {
    if (account.provider === 'email') {
      setEmail(account.email);
      switchMode('email-signin');
      return;
    }
    handleGoogleSignIn(account.email);
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthRedirectError();

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setLocalError('Please enter your email address and password.');
      return;
    }

    try {
      if (mode === 'email-signup') {
        if (!displayName.trim()) {
          setLocalError('Please enter your full name to create an account.');
          return;
        }
        await signUpWithEmail(trimmedEmail, password, displayName.trim());
      } else {
        await loginWithEmail(trimmedEmail, password);
      }
    } catch (err: any) {
      setLocalError(err?.message || 'Authentication failed. Please check your credentials.');
    }
  };

  const headingTitle =
    mode === 'google'
      ? 'Choose an account'
      : mode === 'email-signup'
      ? 'Create an account'
      : 'Sign in';

  const currentUrl = typeof window !== 'undefined' ? window.location.href : '#';

  return (
    <div className="min-h-[100dvh] w-full bg-[#0e0e0e] md:bg-[#1e1f20] text-[#e3e3e3] flex flex-col md:items-center md:justify-center md:px-6 md:py-10 selection:bg-[#8ab4f8]/30">
      {/* Main Container: Full-bleed dark page on mobile, wide rounded Google-style card on desktop */}
      <div className="relative flex flex-1 md:flex-none w-full md:max-w-[920px] flex-col bg-[#0e0e0e] md:rounded-[28px] md:border md:border-[#3c4043]/60 md:shadow-[0_24px_64px_rgba(0,0,0,0.55)] overflow-hidden">
        {/* Subtle top loading progress line when authenticating / redirecting */}
        {isAuthenticating && (
          <div className="absolute top-0 inset-x-0 h-[3px] bg-[#1e1f20] overflow-hidden z-20">
            <div className="h-full w-1/2 bg-[#8ab4f8] animate-[pulse_1.2s_ease-in-out_infinite] translate-x-1/2" />
          </div>
        )}

        {/* Card Header Bar */}
        <header className="flex items-center justify-between gap-4 border-b border-[#3c4043] px-5 py-4 md:px-10 md:py-4">
          <div className="flex items-center gap-3 min-w-0">
            {mode === 'google' ? (
              <>
                <GoogleLogo className="h-5 w-5 shrink-0" />
                <span className="text-sm font-medium text-[#e3e3e3] truncate">
                  Sign in with Google
                </span>
              </>
            ) : (
              <>
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#4f46e5] to-[#2563eb] text-white">
                  <Activity className="h-3.5 w-3.5" />
                </div>
                <span className="text-sm font-medium text-[#e3e3e3] truncate">
                  OTZ Club Staff Access
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => switchMode(mode === 'google' ? 'email-signin' : 'google')}
            disabled={isAuthenticating}
            className="text-xs font-medium text-[#8ab4f8] hover:text-[#aecbfa] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 py-1 px-2 rounded-md hover:bg-[#8ab4f8]/10"
          >
            {mode === 'google' ? 'Use email instead' : 'Sign in with Google'}
          </button>
        </header>

        {/* Responsive 2-column split on desktop, clean stacked flow on mobile */}
        <div className="flex flex-1 flex-col justify-between px-5 pt-7 pb-8 md:px-10 md:pt-10 md:pb-11">
          <div className="grid grid-cols-1 gap-8 md:grid-cols-12 md:gap-10">
            {/* Left Column: App Identity & Primary Heading */}
            <div className="md:col-span-5 flex flex-col items-start">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-[#4f46e5] via-[#3b5bdb] to-[#1d4ed8] text-white shadow-lg shadow-blue-950/40 ring-1 ring-white/10">
                <Activity className="h-6 w-6" strokeWidth={2.25} />
              </div>

              <h1 className="mt-5 text-[28px] sm:text-[32px] md:text-[36px] font-normal tracking-[-0.015em] leading-[1.18] text-[#e3e3e3]">
                {headingTitle}
              </h1>

              <p className="mt-3 text-[15px] md:text-base text-[#e3e3e3] leading-relaxed">
                to continue to{' '}
                <span className="font-medium text-[#8ab4f8]">OTZ Club</span>
              </p>

              <p className="mt-2.5 text-xs text-[#9aa0a6] leading-relaxed max-w-[300px]">
                Adolescent &amp; Youth One-Stop Clinic Registry. Authorized clinic staff and coordinators only.
              </p>
            </div>

            {/* Right Column: Account Chooser or Email Form */}
            <div className="md:col-span-7 flex flex-col justify-between md:pt-6">
              {displayedError && (
                <div
                  role="alert"
                  className="mb-5 flex items-start gap-3 rounded-xl border border-[#f28b82]/35 bg-[#3b191c] px-4 py-3 text-xs leading-relaxed text-[#f2b8b5]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#f28b82] mt-0.5" />
                  <div className="flex-1">{displayedError}</div>
                  <button
                    type="button"
                    onClick={() => {
                      setLocalError(null);
                      clearAuthRedirectError();
                    }}
                    aria-label="Dismiss error"
                    className="text-[#f2b8b5]/70 hover:text-[#f2b8b5] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {mode === 'google' ? (
                <div className="flex flex-col">
                  {/* Account Chooser List */}
                  <div className="border-t border-[#3c4043]/60 md:border-t-0">
                    {recentAccounts.map((account, idx) => {
                      const isRowLoading =
                        isAuthenticating && activeHint === account.email;
                      return (
                        <div
                          key={account.email}
                          className="group relative flex items-center border-b border-[#3c4043] transition-colors hover:bg-[#1a1b1c] rounded-sm"
                        >
                          <button
                            type="button"
                            disabled={isAuthenticating}
                            onClick={() => handleAccountSelect(account)}
                            className="flex flex-1 items-center gap-3.5 py-3.5 px-2 text-left min-h-[64px] min-w-0 cursor-pointer disabled:opacity-60"
                          >
                            <AccountAvatar account={account} index={idx} />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-[#e3e3e3] truncate">
                                {account.displayName}
                              </p>
                              <p className="text-xs text-[#c4c7c5] truncate mt-0.5">
                                {account.email}
                              </p>
                            </div>
                            {isRowLoading && (
                              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#8ab4f8]" />
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={isAuthenticating}
                            onClick={(e) => {
                              e.stopPropagation();
                              removeRecentAccount(account.email);
                            }}
                            title="Remove account from this device"
                            aria-label={`Remove ${account.email} from this device`}
                            className="mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#9aa0a6] opacity-70 md:opacity-0 md:group-hover:opacity-100 hover:bg-[#3c4043]/60 hover:text-[#e3e3e3] transition-all cursor-pointer"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      );
                    })}

                    {/* Primary Google Sign-In / Use Another Account Row */}
                    <button
                      type="button"
                      disabled={isAuthenticating}
                      onClick={() => handleGoogleSignIn()}
                      className="flex w-full items-center gap-3.5 border-b border-[#3c4043] py-4 px-2 text-left min-h-[60px] transition-colors hover:bg-[#1a1b1c] rounded-sm cursor-pointer disabled:opacity-60"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1f2021] text-[#c4c7c5]">
                        {recentAccounts.length > 0 ? (
                          <UserCircle2 className="h-5 w-5" />
                        ) : (
                          <GoogleLogo className="h-5 w-5" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#e3e3e3]">
                          {isAuthenticating && activeHint === 'new'
                            ? 'Continuing to Google...'
                            : recentAccounts.length > 0
                            ? 'Use another account'
                            : 'Continue with Google'}
                        </p>
                        {recentAccounts.length === 0 && (
                          <p className="text-xs text-[#9aa0a6] mt-0.5">
                            Sign in with your Google account to access the dashboard
                          </p>
                        )}
                      </div>
                      {isAuthenticating && activeHint === 'new' && (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#8ab4f8]" />
                      )}
                    </button>

                    {/* Email & Password Row */}
                    <button
                      type="button"
                      disabled={isAuthenticating}
                      onClick={() => switchMode('email-signin')}
                      className="flex w-full items-center gap-3.5 border-b border-[#3c4043] py-4 px-2 text-left min-h-[60px] transition-colors hover:bg-[#1a1b1c] rounded-sm cursor-pointer disabled:opacity-60"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1f2021] text-[#c4c7c5]">
                        <Mail className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#e3e3e3]">
                          Sign in with email &amp; password
                        </p>
                        <p className="text-xs text-[#9aa0a6] mt-0.5">
                          Or create a new OTZ Club staff account
                        </p>
                      </div>
                    </button>
                  </div>

                  {/* Embedded preview frame info with clean anchor link (no window.open) */}
                  {isIframe && (
                    <div className="mt-5 rounded-xl border border-[#3c4043] bg-[#161718] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-xs text-[#c4c7c5] leading-relaxed">
                        Preview mode detected. Open in a full browser tab for the full-page Google account chooser.
                      </p>
                      <a
                        href={currentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#8ab4f8]/15 hover:bg-[#8ab4f8]/25 border border-[#8ab4f8]/30 px-3.5 py-2 text-xs font-medium text-[#8ab4f8] transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
                      >
                        <span>Open full page</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  )}

                  {/* Legal Notice matching reference screenshot */}
                  <p className="mt-7 text-xs md:text-[13px] leading-relaxed text-[#c4c7c5]">
                    Before using this app, you can review OTZ Club&apos;s{' '}
                    <button
                      type="button"
                      onClick={() => setLegalModal('privacy')}
                      className="font-medium text-[#8ab4f8] hover:underline cursor-pointer"
                    >
                      Privacy Policy
                    </button>{' '}
                    and{' '}
                    <button
                      type="button"
                      onClick={() => setLegalModal('terms')}
                      className="font-medium text-[#8ab4f8] hover:underline cursor-pointer"
                    >
                      Terms of Service
                    </button>
                    .
                  </p>
                </div>
              ) : (
                /* Email Sign-In / Sign-Up Form inside the same dark Google-style card */
                <form onSubmit={handleEmailSubmit} className="flex flex-col space-y-4">
                  {mode === 'email-signup' && (
                    <div>
                      <label
                        htmlFor="auth-fullname"
                        className="block text-xs font-medium text-[#c4c7c5] mb-1.5"
                      >
                        Full name
                      </label>
                      <input
                        id="auth-fullname"
                        type="text"
                        required
                        autoComplete="name"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Enter your full name"
                        className="block w-full min-h-[48px] rounded-lg border border-[#5f6368] bg-transparent px-4 py-3 text-sm text-[#e3e3e3] placeholder-[#8e918f] focus:border-[#8ab4f8] focus:outline-none focus:ring-1 focus:ring-[#8ab4f8] transition-colors"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="auth-email"
                      className="block text-xs font-medium text-[#c4c7c5] mb-1.5"
                    >
                      Email address
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@otzclinic.com"
                      className="block w-full min-h-[48px] rounded-lg border border-[#5f6368] bg-transparent px-4 py-3 text-sm text-[#e3e3e3] placeholder-[#8e918f] focus:border-[#8ab4f8] focus:outline-none focus:ring-1 focus:ring-[#8ab4f8] transition-colors"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-[#c4c7c5] mb-1.5"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete={
                          mode === 'email-signup' ? 'new-password' : 'current-password'
                        }
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="block w-full min-h-[48px] rounded-lg border border-[#5f6368] bg-transparent pl-4 pr-12 py-3 text-sm text-[#e3e3e3] placeholder-[#8e918f] focus:border-[#8ab4f8] focus:outline-none focus:ring-1 focus:ring-[#8ab4f8] transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full text-[#9aa0a6] hover:bg-[#3c4043]/50 hover:text-[#e3e3e3] transition-colors cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        switchMode(
                          mode === 'email-signup' ? 'email-signin' : 'email-signup'
                        )
                      }
                      className="text-sm font-medium text-[#8ab4f8] hover:text-[#aecbfa] transition-colors py-2 px-2 -ml-2 rounded-lg hover:bg-[#8ab4f8]/10 cursor-pointer whitespace-nowrap"
                    >
                      {mode === 'email-signup'
                        ? 'Sign in instead'
                        : 'Create account'}
                    </button>

                    <button
                      type="submit"
                      disabled={isAuthenticating}
                      className="inline-flex items-center justify-center gap-2 rounded-full bg-[#8ab4f8] hover:bg-[#aecbfa] active:bg-[#7aa7f5] px-6 py-2.5 min-h-[44px] text-sm font-medium text-[#041e49] transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {isAuthenticating && (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      )}
                      <span>
                        {isAuthenticating
                          ? 'Please wait...'
                          : mode === 'email-signup'
                          ? 'Create account'
                          : 'Next'}
                      </span>
                    </button>
                  </div>

                  <div className="pt-3 border-t border-[#3c4043]/70 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => switchMode('google')}
                      className="inline-flex items-center gap-2 text-xs font-medium text-[#c4c7c5] hover:text-[#e3e3e3] transition-colors py-1.5 cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Back to Google account chooser</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Subtle Outer Footer (matches Google's dark sign-in layout on desktop & mobile) */}
      <footer className="w-full md:max-w-[920px] flex flex-wrap items-center justify-between gap-4 px-5 py-4 md:px-4 md:py-5 text-xs text-[#9aa0a6] border-t border-[#3c4043]/50 md:border-t-0">
        <span>OTZ Club Registry</span>
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => setLegalModal('privacy')}
            className="hover:text-[#e3e3e3] transition-colors cursor-pointer"
          >
            Privacy
          </button>
          <button
            type="button"
            onClick={() => setLegalModal('terms')}
            className="hover:text-[#e3e3e3] transition-colors cursor-pointer"
          >
            Terms
          </button>
        </div>
      </footer>

      {/* Privacy Policy / Terms of Service Modal */}
      {legalModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="legal-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => setLegalModal(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-[#3c4043] bg-[#161718] p-6 text-[#e3e3e3] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 border-b border-[#3c4043] pb-4">
              <h2 id="legal-modal-title" className="text-base font-medium text-[#e3e3e3]">
                {legalModal === 'privacy'
                  ? 'OTZ Club Privacy Policy'
                  : 'OTZ Club Terms of Service'}
              </h2>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                aria-label="Close modal"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#9aa0a6] hover:bg-[#3c4043]/50 hover:text-[#e3e3e3] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm leading-relaxed text-[#c4c7c5] max-h-[60vh] overflow-y-auto pr-1">
              {legalModal === 'privacy' ? (
                <>
                  <p>
                    OTZ Club collects only the staff account information required to authenticate
                    authorized clinic personnel (name, email address, and profile photo provided by
                    Google or email registration).
                  </p>
                  <p>
                    All adolescent and youth clinical records, viral load entries, and appointment
                    schedules are stored securely in Firebase Firestore with role-based access
                    controls. Staff must enable Privacy Mode whenever viewing records on shared or
                    public screens.
                  </p>
                  <p>
                    Remembered account shortcuts on the sign-in screen are stored locally on your
                    device only and can be removed at any time.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    Access to the OTZ Club One-Stop Clinic Registry is strictly restricted to
                    authorized healthcare staff, case managers, and approved program administrators.
                  </p>
                  <p>
                    By signing in, you agree to protect client confidentiality, maintain accurate
                    visit and viral load documentation, and avoid sharing your credentials or
                    leaving authenticated sessions unattended.
                  </p>
                </>
              )}
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="rounded-full bg-[#8ab4f8] hover:bg-[#aecbfa] px-5 py-2 min-h-[40px] text-sm font-medium text-[#041e49] transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
