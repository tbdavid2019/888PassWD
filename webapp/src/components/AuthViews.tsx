import { useEffect, useRef, useState } from 'preact/hooks';
import { AlertTriangle, ArrowLeft, Eye, EyeOff, KeyRound, LoaderCircle, Lock, LogIn, LogOut, Mail, ShieldCheck, Unlock, UserPlus } from 'lucide-preact';
import StandalonePageFrame from '@/components/StandalonePageFrame';
import { t } from '@/lib/i18n';
import { getCurrentNetworkStatus, subscribeNetworkStatus, type NetworkStatus } from '@/lib/network-status';
import { useImeComposition } from '@/utils/ime';

interface LoginValues {
  email: string;
  password: string;
}

interface RegisterValues {
  name: string;
  email: string;
  password: string;
  password2: string;
  passwordHint: string;
  inviteCode: string;
}

interface AuthViewsProps {
  mode: 'login' | 'register' | 'locked';
  relaxedLoginInput?: boolean;
  authPlaceholder?: string;
  unlockPlaceholder?: string;
  pendingAction: 'login' | 'passkey' | 'register' | 'unlock' | null;
  unlockReady: boolean;
  unlockPreparing: boolean;
  sessionRefreshError?: string;
  loginValues: LoginValues;
  pendingPasskeyPasswordEmail?: string | null;
  passkeyPassword: string;
  registerValues: RegisterValues;
  registrationInviteRequired?: boolean;
  unlockPassword: string;
  emailForLock: string;
  loginHintLoading: boolean;
  onChangeLogin: (next: LoginValues) => void;
  onChangePasskeyPassword: (password: string) => void;
  onChangeRegister: (next: RegisterValues) => void;
  onChangeUnlock: (password: string) => void;
  onSubmitLogin: () => void;
  onSubmitEmailOtpLogin: (email: string, otpCode: string, password: string) => void;
  onSendOtp: (email: string) => Promise<{ ok: boolean; retryAfter?: number; error?: string }>;
  onSubmitPasskey: () => void;
  onSubmitPasskeyUnlock: () => void;
  onSubmitPasskeyPassword: () => void;
  onSubmitRegister: () => void;
  onSubmitUnlock: () => void;
  onGotoLogin: () => void;
  onGotoRegister: () => void;
  onLogout: () => void;
  onTogglePasswordHint: () => void;
  onShowLockedPasswordHint: () => void;
  onRetrySessionRefresh: () => void;
}

function PasswordField(props: {
  label: string;
  value: string;
  onInput: (v: string) => void;
  autoFocus?: boolean;
  autoComplete?: string;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <label className="field">
      <span>{props.label}</span>
      <div className="password-wrap">
        <input
          className="input"
          type={show ? 'text' : 'password'}
          value={props.value}
          onInput={(e) => props.onInput((e.currentTarget as HTMLInputElement).value)}
          autoFocus={props.autoFocus}
          autoComplete={props.autoComplete || 'new-password'}
          data-1p-ignore="true"
          data-lpignore="true"
          data-bwignore="true"
          data-form-type="other"
          autoCapitalize="off"
          autoCorrect="off"
          spellcheck={false}
          placeholder={props.placeholder}
        />
        <button type="button" className="eye-btn" onClick={() => setShow((v) => !v)}>
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </label>
  );
}

function OfflineModeNotice() {
  const [status, setStatus] = useState<NetworkStatus>(getCurrentNetworkStatus);

  useEffect(() => subscribeNetworkStatus(setStatus), []);

  if (status !== 'offline') return null;

  return (
    <div className="offline-mode-notice" role="alert" aria-live="assertive">
      <div>
        <strong>{t('txt_offline_mode_notice_title')}</strong>
        <div className="offline-shortcut-list">
          <div className="offline-shortcut-row">
            <span className="offline-shortcut-label">{t('txt_offline_mode_notice_windows')}</span>
            <span className="offline-shortcut-value">
              <span className="offline-shortcut-chord"><kbd>Ctrl</kbd><span>+</span><kbd>F5</kbd></span>
            </span>
          </div>
          <div className="offline-shortcut-row">
            <span className="offline-shortcut-label">{t('txt_offline_mode_notice_macos')}</span>
            <span className="offline-shortcut-value">
              <span className="offline-shortcut-chord"><kbd>Command</kbd><span>+</span><kbd>Shift</kbd><span>+</span><kbd>R</kbd></span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AuthViews(props: AuthViewsProps) {
  const loginBusy = props.pendingAction === 'login';
  const passkeyBusy = props.pendingAction === 'passkey';
  const registerBusy = props.pendingAction === 'register';
  const unlockBusy = props.pendingAction === 'unlock';
  const passkeyPasswordPending = !!props.pendingPasskeyPasswordEmail;
  const showInviteCodeField = props.registrationInviteRequired !== false || !!props.registerValues.inviteCode.trim();

  const [otpStep, setOtpStep] = useState<'request' | 'verify'>('request');
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpCountdown, setOtpCountdown] = useState(0);
  const [otpSending, setOtpSending] = useState(false);
  const otpInputRef = useRef<HTMLInputElement>(null);
  const unlockIme = useImeComposition();
  const registerIme = useImeComposition();
  const loginIme = useImeComposition();

  useEffect(() => {
    if (otpCountdown <= 0) return;
    const timer = window.setInterval(() => {
      setOtpCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpCountdown]);

  async function handleSendOtp() {
    if (otpSending || otpCountdown > 0) return;
    const email = props.loginValues.email.trim();
    if (!email) return;
    setOtpSending(true);
    try {
      const result = await props.onSendOtp(email);
      if (result.ok) {
        setOtpCountdown(60);
        setOtpStep('verify');
        window.setTimeout(() => {
          otpInputRef.current?.focus();
        }, 80);
      } else if (result.retryAfter) {
        setOtpCountdown(result.retryAfter);
        setOtpStep('verify');
        window.setTimeout(() => {
          otpInputRef.current?.focus();
        }, 80);
      }
    } finally {
      setOtpSending(false);
    }
  }

  if (props.mode === 'locked') {
    return (
      <div className="auth-page">
        <StandalonePageFrame title={t('txt_unlock_vault')}>
          <form
            autoComplete="off"
            data-1p-ignore="true"
            data-lpignore="true"
            data-bwignore="true"
            data-form-type="other"
            onCompositionStart={unlockIme.onCompositionStart}
            onCompositionEnd={unlockIme.onCompositionEnd}
            onKeyDown={(e) => {
              unlockIme.preventSubmitOnKeyDown(e);
            }}
            onSubmit={(e) => {
              e.preventDefault();
              if (unlockIme.isComposingNow()) return;
              props.onSubmitUnlock();
            }}
          >
            <OfflineModeNotice />
            <p className="muted standalone-muted">{props.emailForLock}</p>
            <input type="text" value={props.emailForLock} autoComplete="off" readOnly hidden tabIndex={-1} aria-hidden="true" />

            {/* === 方案 A：Passkey 解鎖置頂優先 === */}
            <div className="passkey-hero-section">
              <button
                type="button"
                className="btn-passkey-primary"
                onClick={props.onSubmitPasskeyUnlock}
                disabled={unlockBusy || passkeyBusy || props.unlockPreparing || !props.unlockReady}
                aria-label={t('txt_unlock_with_passkey')}
              >
                <KeyRound size={20} className="btn-icon" />
                <span>{passkeyBusy ? t('txt_unlocking') : t('txt_unlock_with_passkey')}</span>
              </button>
            </div>

            <div className="auth-divider">
              <span className="auth-divider-line" />
              <span className="auth-divider-text">{t('txt_or')}</span>
              <span className="auth-divider-line" />
            </div>

            <PasswordField
              label={t('txt_master_password')}
              value={props.unlockPassword}
              autoFocus
              autoComplete="new-password"
              placeholder={props.unlockPlaceholder}
              onInput={props.onChangeUnlock}
            />
            <div className="auth-support-row">
              <span className="browser-defense-hint">
                <ShieldCheck size={13} className="text-emerald-500 shrink-0" />
                <span>防瀏覽器儲存隔離</span>
              </span>
              <button
                type="button"
                className="auth-link-btn"
                onClick={props.onShowLockedPasswordHint}
                disabled={unlockBusy || props.unlockPreparing}
              >
                {t('txt_show_password_hint')}
              </button>
            </div>
            {props.unlockPreparing ? (
              <p className="muted standalone-muted">{t('txt_loading')}</p>
            ) : null}
            {props.sessionRefreshError ? (
              <div className="offline-mode-notice" role="alert" aria-live="polite">
                <AlertTriangle size={18} />
                <div>
                  <strong>{props.sessionRefreshError}</strong>
                  <div>
                    <button type="button" className="auth-link-btn" onClick={props.onRetrySessionRefresh}>
                      {t('txt_refresh')}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
            <button type="submit" className="btn btn-secondary full" disabled={unlockBusy || passkeyBusy || props.unlockPreparing || !props.unlockReady}>
              <Unlock size={16} className="btn-icon" />
              {unlockBusy ? t('txt_unlocking') : props.unlockPreparing ? t('txt_loading') : t('txt_unlock')}
            </button>
            <div className="or">{t('txt_or')}</div>
            <button type="button" className="btn btn-secondary full" onClick={props.onLogout} disabled={unlockBusy || passkeyBusy}>
              <LogOut size={16} className="btn-icon" />
              {t('txt_log_out')}
            </button>
          </form>
        </StandalonePageFrame>
      </div>
    );
  }

  if (props.mode === 'register') {
    return (
      <div className="auth-page">
        <StandalonePageFrame title={t('txt_create_account')}>
          <form
            autoComplete="off"
            data-1p-ignore="true"
            data-lpignore="true"
            data-bwignore="true"
            data-form-type="other"
            onCompositionStart={registerIme.onCompositionStart}
            onCompositionEnd={registerIme.onCompositionEnd}
            onKeyDown={(e) => {
              registerIme.preventSubmitOnKeyDown(e);
            }}
            onSubmit={(e) => {
              e.preventDefault();
              if (registerIme.isComposingNow()) return;
              props.onSubmitRegister();
            }}
          >
            <label className="field">
              <span>{t('txt_name')}</span>
              <input
                className="input"
                value={props.registerValues.name}
                autoComplete="name"
                onInput={(e) =>
                  props.onChangeRegister({ ...props.registerValues, name: (e.currentTarget as HTMLInputElement).value })
                }
              />
            </label>
            <label className="field">
              <span>{t('txt_email')}</span>
              <input
                className="input"
                type="email"
                value={props.registerValues.email}
                autoComplete="email"
                onInput={(e) =>
                  props.onChangeRegister({ ...props.registerValues, email: (e.currentTarget as HTMLInputElement).value })
                }
              />
            </label>
            <PasswordField
              label={t('txt_master_password')}
              value={props.registerValues.password}
              autoComplete="new-password"
              onInput={(v) => props.onChangeRegister({ ...props.registerValues, password: v })}
            />
            <PasswordField
              label={t('txt_confirm_master_password')}
              value={props.registerValues.password2}
              autoComplete="new-password"
              onInput={(v) => props.onChangeRegister({ ...props.registerValues, password2: v })}
            />
            <label className="field">
              <span>{t('txt_password_hint_optional')}</span>
              <input
                className="input"
                maxLength={120}
                value={props.registerValues.passwordHint}
                placeholder={t('txt_password_hint_register_placeholder')}
                onInput={(e) =>
                  props.onChangeRegister({ ...props.registerValues, passwordHint: (e.currentTarget as HTMLInputElement).value })
                }
              />
            </label>
            {showInviteCodeField ? (
              <label className="field">
                <span>{t('txt_invite_code_required')}</span>
                <input
                  className="input"
                  value={props.registerValues.inviteCode}
                  autoComplete="off"
                  onInput={(e) =>
                    props.onChangeRegister({ ...props.registerValues, inviteCode: (e.currentTarget as HTMLInputElement).value })
                  }
                />
              </label>
            ) : null}
            <button type="submit" className="btn btn-primary full" disabled={registerBusy}>
              <UserPlus size={16} className="btn-icon" />
              {registerBusy ? t('txt_registering') : t('txt_create_account')}
            </button>
            <div className="or">{t('txt_or')}</div>
            <button type="button" className="btn btn-secondary full" onClick={props.onGotoLogin} disabled={registerBusy}>
              <ArrowLeft size={16} className="btn-icon" />
              {t('txt_back_to_login')}
            </button>
          </form>
        </StandalonePageFrame>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <StandalonePageFrame>
        <form
          autoComplete="off"
          data-1p-ignore="true"
          data-lpignore="true"
          data-bwignore="true"
          data-form-type="other"
          onCompositionStart={loginIme.onCompositionStart}
          onCompositionEnd={loginIme.onCompositionEnd}
          onKeyDown={(e) => {
            loginIme.preventSubmitOnKeyDown(e);
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (loginIme.isComposingNow()) return;
            if (passkeyPasswordPending) {
              props.onSubmitPasskeyPassword();
              return;
            }
            if (showPasswordForm) {
              props.onSubmitLogin();
              return;
            }
            if (otpStep === 'request') {
              void handleSendOtp();
              return;
            }
            if (otpStep === 'verify') {
              props.onSubmitEmailOtpLogin(props.loginValues.email, otpCode, props.loginValues.password);
              return;
            }
          }}
        >
          <OfflineModeNotice />
          {passkeyPasswordPending ? (
            <>
              <p className="muted standalone-muted">{props.pendingPasskeyPasswordEmail}</p>
              <input type="text" value={props.pendingPasskeyPasswordEmail || ''} autoComplete="off" readOnly hidden tabIndex={-1} aria-hidden="true" />
              <PasswordField
                label={t('txt_master_password')}
                value={props.passkeyPassword}
                autoFocus
                autoComplete="new-password"
                placeholder={props.authPlaceholder}
                onInput={props.onChangePasskeyPassword}
              />
              <button type="submit" className="btn btn-primary full" disabled={loginBusy}>
                <Unlock size={16} className="btn-icon" />
                {loginBusy ? t('txt_unlocking') : t('txt_unlock')}
              </button>
              <div className="or">{t('txt_or')}</div>
              <button type="button" className="btn btn-secondary full" onClick={props.onGotoLogin} disabled={loginBusy}>
                <ArrowLeft size={16} className="btn-icon" />
                {t('txt_back_to_login')}
              </button>
            </>
          ) : (
            <>
              {/* === 1. Passkey 登入 === */}
              <div className="passkey-hero-section">
                <button
                  type="button"
                  className="btn-passkey-primary"
                  onClick={props.onSubmitPasskey}
                  disabled={loginBusy || passkeyBusy}
                  aria-label={t('txt_login_with_passkey')}
                >
                  <KeyRound size={20} className="btn-icon" />
                  <span>{passkeyBusy ? t('txt_logging_in') : t('txt_login_with_passkey')}</span>
                </button>
              </div>

              <div className="auth-divider">
                <span className="auth-divider-line" />
                <span className="auth-divider-text">
                  {showPasswordForm
                    ? `${t('txt_or')} ${t('txt_login_tab_password')}`
                    : `${t('txt_or')} ${t('txt_login_tab_email_otp')}`}
                </span>
                <span className="auth-divider-line" />
              </div>

              {/* === 2. Email OTP 登入 (分步漸進揭露) === */}
              {otpStep === 'request' ? (
                <div className="auth-step-section">
                  <div className="auth-field-compact">
                    <input
                      className="input"
                      type={props.relaxedLoginInput ? 'text' : 'email'}
                      value={props.loginValues.email}
                      autoComplete="email"
                      aria-label={t('txt_email')}
                      data-1p-ignore="true"
                      data-lpignore="true"
                      data-bwignore="true"
                      data-form-type="other"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellcheck={false}
                      placeholder={t('txt_email')}
                      autoFocus
                      onInput={(e) =>
                        props.onChangeLogin({
                          ...props.loginValues,
                          email: (e.currentTarget as HTMLInputElement).value,
                        })
                      }
                    />
                  </div>

                  {showPasswordForm ? (
                    <>
                      <PasswordField
                        label={t('txt_master_password')}
                        value={props.loginValues.password}
                        autoComplete="new-password"
                        placeholder={props.authPlaceholder}
                        onInput={(v) => props.onChangeLogin({ ...props.loginValues, password: v })}
                      />
                      <div className="auth-support-row">
                        <span className="browser-defense-hint">
                          <ShieldCheck size={14} className="text-emerald-500 shrink-0" />
                          <span>防瀏覽器儲存隔離</span>
                        </span>
                        <button
                          type="button"
                          className="auth-link-btn"
                          onClick={props.onTogglePasswordHint}
                          disabled={loginBusy || props.loginHintLoading || !props.loginValues.email.trim()}
                        >
                          {props.loginHintLoading
                            ? t('txt_loading_password_hint')
                            : t('txt_show_password_hint')}
                        </button>
                      </div>
                      <button
                        type="submit"
                        className="btn btn-primary full"
                        disabled={loginBusy || passkeyBusy || !props.loginValues.email.trim() || !props.loginValues.password}
                      >
                        <LogIn size={16} className="btn-icon" />
                        <span>{loginBusy ? t('txt_logging_in') : t('txt_log_in')}</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="submit"
                      className="btn btn-secondary full font-bold"
                      disabled={otpSending || !props.loginValues.email.trim() || loginBusy || passkeyBusy}
                    >
                      {otpSending ? (
                        <>
                          <LoaderCircle size={16} className="btn-icon animate-spin" />
                          <span>{t('txt_sending_code')}</span>
                        </>
                      ) : (
                        <>
                          <Mail size={16} className="btn-icon" />
                          <span>{t('txt_send_verification_code')}</span>
                        </>
                      )}
                    </button>
                  )}

                  {/* 次要切換連結（完全平鋪，無卡片嵌套） */}
                  <div className="auth-footer-nav">
                    <button
                      type="button"
                      className="auth-nav-link"
                      onClick={() => setShowPasswordForm(!showPasswordForm)}
                    >
                      <Lock size={13} className="auth-nav-icon" />
                      <span>{showPasswordForm ? t('txt_login_tab_email_otp') : t('txt_login_tab_password')}</span>
                    </button>
                    <span className="auth-nav-dot">·</span>
                    <button
                      type="button"
                      className="auth-nav-link"
                      onClick={props.onGotoRegister}
                      disabled={loginBusy || passkeyBusy}
                    >
                      <UserPlus size={13} className="auth-nav-icon" />
                      <span>{t('txt_create_account')}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="auth-step-section">
                  {/* 驗證碼發送確認卡片 */}
                  <div className="otp-sent-banner">
                    <div className="otp-sent-info">
                      <Mail size={18} className="otp-sent-icon" />
                      <div className="otp-sent-text">
                        <span className="otp-sent-label">{t('txt_code_sent_to')}</span>
                        <span className="otp-sent-email">{props.loginValues.email}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="otp-change-email-btn"
                      onClick={() => setOtpStep('request')}
                    >
                      {t('txt_change_email')}
                    </button>
                  </div>

                  {/* 6 位數 OTP 驗證碼輸入欄 */}
                  <label className="field">
                    <div className="flex items-center justify-between">
                      <span>{t('txt_email_otp_code_label')}</span>
                      {otpCountdown > 0 ? (
                        <span className="otp-cooldown-timer">
                          {t('txt_resend_code_cooldown', { seconds: otpCountdown })}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="auth-link-btn"
                          onClick={() => void handleSendOtp()}
                          disabled={otpSending}
                        >
                          {otpSending ? t('txt_sending_code') : t('txt_resend_verification_code')}
                        </button>
                      )}
                    </div>
                    <input
                      ref={otpInputRef}
                      className="input otp-input"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      value={otpCode}
                      autoComplete="one-time-code"
                      data-1p-ignore="true"
                      data-lpignore="true"
                      data-bwignore="true"
                      data-form-type="other"
                      placeholder="· · · · · ·"
                      autoFocus
                      onInput={(e) =>
                        setOtpCode((e.currentTarget as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6))
                      }
                    />
                  </label>

                  {/* 主密碼（零知識本地解鎖） */}
                  <PasswordField
                    label={t('txt_master_password_vault_decrypt')}
                    value={props.loginValues.password}
                    autoComplete="new-password"
                    placeholder={props.authPlaceholder}
                    onInput={(v) => props.onChangeLogin({ ...props.loginValues, password: v })}
                  />

                  {/* 防瀏覽器記憶與密碼提示 */}
                  <div className="auth-support-row">
                    <span className="browser-defense-hint">
                      <ShieldCheck size={14} className="text-emerald-500 shrink-0" />
                      <span>防瀏覽器儲存隔離</span>
                    </span>
                    <button
                      type="button"
                      className="auth-link-btn"
                      onClick={props.onTogglePasswordHint}
                      disabled={loginBusy || props.loginHintLoading || !props.loginValues.email.trim()}
                    >
                      {props.loginHintLoading
                        ? t('txt_loading_password_hint')
                        : t('txt_show_password_hint')}
                    </button>
                  </div>

                  {/* 零知識安全說明 */}
                  <div className="auth-zk-note">
                    <ShieldCheck size={14} className="shrink-0 text-emerald-500" />
                    <span>{t('txt_email_otp_security_notice')}</span>
                  </div>

                  {/* 驗證 OTP 並登入 按鈕 */}
                  <button
                    type="submit"
                    className="btn btn-primary full"
                    disabled={
                      loginBusy ||
                      passkeyBusy ||
                      !props.loginValues.email.trim() ||
                      otpCode.trim().length !== 6 ||
                      !props.loginValues.password
                    }
                  >
                    {loginBusy ? (
                      <>
                        <LoaderCircle size={16} className="btn-icon animate-spin" />
                        <span>{t('txt_logging_in')}</span>
                      </>
                    ) : (
                      <>
                        <Mail size={16} className="btn-icon" />
                        <span>{t('txt_email_otp_login_button')}</span>
                      </>
                    )}
                  </button>

                  {/* 返回重新輸入信箱 */}
                  <button
                    type="button"
                    className="btn btn-secondary full"
                    onClick={() => setOtpStep('request')}
                    disabled={loginBusy || passkeyBusy}
                  >
                    <ArrowLeft size={16} className="btn-icon" />
                    {t('txt_back_to_email_step')}
                  </button>
                </div>
              )}
            </>
          )}
        </form>
      </StandalonePageFrame>
    </div>
  );
}

