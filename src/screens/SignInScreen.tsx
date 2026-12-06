import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { SymbolView } from 'expo-symbols';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { TrueSheet } from '@lodev09/react-native-true-sheet';
import DateTimePicker from '@react-native-community/datetimepicker';
import { fonts } from '../theme';
import { supabase } from '../lib/supabase';
import { containsObjectionableContent } from '../lib/contentFilter';
import { AppleSignInButton } from '../components/AppleSignInButton';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import LegalSheetModal from '../components/LegalSheetModal';
import {
  ONBOARDING_DARK,
  OnboardingDarkHeader,
  OnboardingPrimaryButton,
  useKeyboardTransition,
} from '../components/OnboardingChrome';
import SignUpDarkSteps, { SignUpSubStep } from '../components/SignUpDarkSteps';
import { DEFAULT_AVATAR_COLOR } from '../lib/pickAvatar';
import { error as hapticError } from '../utils/haptics';
import { getPrivacyPolicy, getTermsOfService, DEFAULT_SUPPORT_EMAIL } from '../content/legal';
import { setRecoveryInProgress } from '../lib/passwordRecovery';

const CURRENT_YEAR = new Date().getFullYear();
const MIN_AGE = 13;
const MAX_ALLOWED_BIRTH_YEAR = CURRENT_YEAR - MIN_AGE;

interface Props {
  onSignIn: (profilePicture: string | null, displayName?: string, isNewAccount?: boolean) => void;
  onBack: () => void;
  onBeforeSignUp?: () => void;
  onCancelSignUp?: () => void;
  onGoToSignUp?: () => void;
  signInOnly?: boolean;
  initialSubStep?: SignUpSubStep;
  initialSubStepKey?: number;
  userName?: string;
  userUsername?: string;
  userGrade?: string;
  userSchool?: string;
  userSchools?: string[];
  initialProfilePicture?: string | null;
  initialAvatarColor?: string;
  initialError?: string | null;
  supportEmail?: string;
}

function DarkErrorRow({ message }: { message: string }) {
  return (
    <View style={styles.errorRow}>
      {Platform.OS === 'ios' ? (
        <SymbolView
          name="exclamationmark.circle.fill"
          size={16}
          tintColor={ONBOARDING_DARK.red}
        />
      ) : (
        <Ionicons name="alert-circle" size={16} color={ONBOARDING_DARK.red} />
      )}
      <Text style={styles.errorText}>{message}</Text>
    </View>
  );
}

export function SignInScreen({
  onSignIn,
  onBack,
  onBeforeSignUp,
  onCancelSignUp,
  onGoToSignUp,
  signInOnly,
  initialSubStep = 'terms',
  initialSubStepKey = 0,
  userName,
  userUsername,
  userGrade,
  userSchool,
  userSchools,
  initialProfilePicture = null,
  initialAvatarColor = DEFAULT_AVATAR_COLOR,
  initialError = null,
  supportEmail,
}: Props) {
  const effectiveSupportEmail = supportEmail || DEFAULT_SUPPORT_EMAIL;
  const privacyDoc = getPrivacyPolicy(effectiveSupportEmail);
  const termsDoc = getTermsOfService(effectiveSupportEmail);
  const [mode, setMode] = useState<'signin' | 'signup'>(signInOnly ? 'signin' : 'signup');
  const [signupSubStep, setSignupSubStep] = useState<SignUpSubStep>(initialSubStep);
  const [aiOptIn, setAiOptIn] = useState(false);
  const [profilePicture] = useState<string | null>(initialProfilePicture ?? null);
  const [showPassword, setShowPassword] = useState(false);
  const [displayName] = useState(userName || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  useEffect(() => {
    if (initialError) {
      setError(initialError);
    }
  }, [initialError]);
  const [agreedToPrivacy, setAgreedToPrivacy] = useState(false);
  const [birthYear, setBirthYear] = useState<number | null>(null);
  const [showBirthYearModal, setShowBirthYearModal] = useState(false);
  const [pendingBirthDate, setPendingBirthDate] = useState<Date>(() => new Date(CURRENT_YEAR - 16, 0, 1));
  const birthYearSheetRef = useRef<TrueSheet>(null);
  const birthYearSheetPresentedRef = useRef(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);

  // "already has account" card (signup Step 7)
  const [showAlreadyExists, setShowAlreadyExists] = useState(false);

  // Sign-in focus & shake
  const [signInFocusedField, setSignInFocusedField] = useState<'email' | 'password' | null>(null);
  const [signInShake] = useState(new Animated.Value(0));
  const signInPasswordRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const { progress } = useKeyboardTransition(250);

  const signInTopGap = 24;
  const signInTitleSize = progress.interpolate({ inputRange: [0, 1], outputRange: [44, 36] });
  const signInTitleLineHeight = progress.interpolate({ inputRange: [0, 1], outputRange: [48, 40] });
  const signInSubtitleToContentGap = progress.interpolate({ inputRange: [0, 1], outputRange: [40, 24] });

  // OTP Verification state (signup Step 8)
  const [showOtp, setShowOtp] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpShake] = useState(new Animated.Value(0));
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendLoading, setResendLoading] = useState(false);
  const [showUnconfirmedPrompt, setShowUnconfirmedPrompt] = useState(false);
  const otpInputRef = useRef<any>(null);

  // Double-submit race prevention (signup OTP)
  const verifyingRef = useRef(false);
  const lastVerifiedCodeRef = useRef('');

  // Login rate limiting
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState(0);

  // OTP attempt limiting
  const [otpAttempts, setOtpAttempts] = useState(0);

  // Password reset by code
  const [resetStep, setResetStep] = useState<'email' | 'code' | 'password' | 'done'>('email');
  const [showReset, setShowReset] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [resetCodeLoading, setResetCodeLoading] = useState(false);
  const [resetCodeError, setResetCodeError] = useState<string | null>(null);
  const [resetPasswordLoading, setResetPasswordLoading] = useState(false);
  const [resetPasswordError, setResetPasswordError] = useState<string | null>(null);
  const [resetPasswordFieldError, setResetPasswordFieldError] = useState(false);
  const [resetCodeShake] = useState(new Animated.Value(0));
  const [resetCodeFocused, setResetCodeFocused] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);
  const [resetResendCooldown, setResetResendCooldown] = useState(0);
  const [resetResendLoading, setResetResendLoading] = useState(false);
  const resetCodeInputRef = useRef<any>(null);
  const newPasswordInputRef = useRef<any>(null);
  const confirmNewPasswordInputRef = useRef<any>(null);
  const resetVerifyingRef = useRef(false);
  const lastResetCodeRef = useRef('');

  const triggerShake = useCallback((anim: Animated.Value) => {
    anim.setValue(0);
    Animated.sequence([
      Animated.timing(anim, { toValue: 10, duration: 60, useNativeDriver: true }),
      Animated.timing(anim, { toValue: -10, duration: 60, useNativeDriver: true }),
      Animated.timing(anim, { toValue: 8, duration: 50, useNativeDriver: true }),
      Animated.timing(anim, { toValue: -8, duration: 50, useNativeDriver: true }),
      Animated.timing(anim, { toValue: 0, duration: 40, useNativeDriver: true }),
    ]).start();
  }, []);

  useEffect(() => {
    if (initialSubStepKey > 0) {
      setMode('signup');
      setShowOtp(initialSubStep === 'verify');
      setSignupSubStep(initialSubStep);
    }
  }, [initialSubStep, initialSubStepKey]);

  useEffect(() => {
    if (showOtp) {
      setSignupSubStep('verify');
    }
  }, [showOtp]);

  useEffect(() => {
    if (showReset && resetStep === 'password') {
      const timer = setTimeout(() => {
        newPasswordInputRef.current?.focus();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [showReset, resetStep]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  useEffect(() => {
    if (resetResendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResetResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [resetResendCooldown]);

  const focusOtp = useCallback(() => {
    otpInputRef.current?.blur();
    requestAnimationFrame(() => {
      otpInputRef.current?.focus();
    });
  }, []);

  const focusResetCode = useCallback(() => {
    resetCodeInputRef.current?.blur();
    requestAnimationFrame(() => {
      resetCodeInputRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (!showOtp && !(showReset && resetStep === 'code')) return;

    let focusTimer: ReturnType<typeof setTimeout> | null = null;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;
      if (focusTimer) clearTimeout(focusTimer);
      focusTimer = setTimeout(() => {
        if (showOtp) {
          if (otpCode.length < 6 && !otpLoading && !verifyingRef.current) {
            focusOtp();
          }
        } else if (showReset && resetStep === 'code') {
          if (resetCode.length < 6 && !resetCodeLoading && !resetVerifyingRef.current) {
            focusResetCode();
          }
        }
      }, 300);
    });

    return () => {
      sub.remove();
      if (focusTimer) clearTimeout(focusTimer);
    };
  }, [
    showOtp,
    showReset,
    resetStep,
    otpCode.length,
    otpLoading,
    resetCode.length,
    resetCodeLoading,
    focusOtp,
    focusResetCode,
  ]);

  const handleSelectBirthYear = (year: number) => {
    setShowBirthYearModal(false);
    if (year > MAX_ALLOWED_BIRTH_YEAR) {
      hapticError();
      Alert.alert(
        'Age Policy',
        'Citadel is designed for students 13 and older. We hope to welcome you in the future!'
      );
      setBirthYear(null);
      return;
    }
    setBirthYear(year);
  };

  const handleAuth = async () => {
    setError(null);

    const failSignIn = (message: string) => {
      hapticError();
      triggerShake(signInShake);
      setError(message);
    };

    if (!email.trim()) {
      if (mode === 'signin') failSignIn('Please enter your email address.');
      else setError('Please enter your email address.');
      return;
    }
    if (!password) {
      if (mode === 'signin') failSignIn('Please enter your password.');
      else setError('Please enter your password.');
      return;
    }

    if (mode === 'signup') {
      if (displayName && containsObjectionableContent(displayName)) {
        setError('Display name contains prohibited language.');
        return;
      }
      if (password.length < 8 || !/\d/.test(password)) {
        setError('Password must be at least 8 characters and include at least 1 number.');
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords don't match.");
        return;
      }
      if (!birthYear || birthYear > MAX_ALLOWED_BIRTH_YEAR) {
        setError('You must be 13 years of age or older to use Citadel.');
        return;
      }
      if (!agreedToPrivacy) {
        setError('Please read and agree to the Privacy Policy.');
        return;
      }
      if (!agreedToTerms) {
        setError('Please read and agree to the Terms of Service.');
        return;
      }
    }

    // Check if user is locked out from too many failed attempts
    if (mode === 'signin') {
      const now = Date.now();
      if (lockoutUntil > now) {
        const remaining = Math.ceil((lockoutUntil - now) / 1000);
        failSignIn(
          `Too many failed attempts. Please wait ${remaining} second${remaining !== 1 ? 's' : ''} and try again.`
        );
        return;
      }
    }

    setLoading(true);

    try {
      if (mode === 'signup') {
        onBeforeSignUp?.();

        const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              display_name: displayName.trim() || userName || '',
              username: userUsername || '',
              grade: userGrade || '',
              school: userSchool || '',
              schools: userSchools || (userSchool ? [userSchool] : []),
              age_verified_at: new Date().toISOString(),
            },
          },
        });

        if (signUpError) {
          if (signUpError.message?.toLowerCase().includes('user already registered')) {
            setShowAlreadyExists(true);
            setLoading(false);
            return;
          }
          setError(signUpError.message);
          setLoading(false);
          return;
        }

        if (signUpData?.user && (signUpData.user.identities?.length ?? 1) === 0) {
          setShowAlreadyExists(true);
          setLoading(false);
          return;
        }

        if (signUpData?.session?.user?.email?.trim()) {
          onSignIn(profilePicture, displayName.trim() || undefined, true);
        } else {
          setShowOtp(true);
          setOtpCode('');
          setOtpError(null);
          setResendCooldown(60);
          setOtpAttempts(0);
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (signInError) {
          if (signInError.message?.toLowerCase().includes('email not confirmed')) {
            setShowUnconfirmedPrompt(true);
          }
          failSignIn(signInError.message);
          setFailedAttempts((prev) => {
            const next = prev + 1;
            if (next >= 8) setLockoutUntil(Date.now() + 300_000);
            else if (next >= 5) setLockoutUntil(Date.now() + 60_000);
            else if (next >= 3) setLockoutUntil(Date.now() + 30_000);
            return next;
          });
          setLoading(false);
          return;
        }

        setFailedAttempts(0);
        setLockoutUntil(0);
        onSignIn(profilePicture, undefined, false);
      }
    } catch (err: any) {
      if (mode === 'signin') failSignIn(err?.message || 'An unexpected error occurred.');
      else setError(err?.message || 'An unexpected error occurred.');
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (text: string) => {
    const cleaned = text.replace(/[\s\-]/g, '').replace(/[^0-9]/g, '').slice(0, 6);
    setOtpCode(cleaned);
    setOtpError(null);
    if (cleaned.length === 6) {
      verifyOtpCode(cleaned);
    }
  };

  const verifyOtpCode = async (codeToVerify: string) => {
    if (verifyingRef.current) return;
    if (codeToVerify === lastVerifiedCodeRef.current && otpLoading) return;
    if (otpAttempts >= 5) {
      setOtpLoading(false);
      verifyingRef.current = false;
      setOtpError('Too many failed attempts. Please request a new code.');
      return;
    }
    verifyingRef.current = true;
    lastVerifiedCodeRef.current = codeToVerify;
    setOtpLoading(true);
    setOtpError(null);
    try {
      let { error: verifyError } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: codeToVerify.trim(),
        type: 'signup' as any,
      });

      if (verifyError) {
        const fallback = await supabase.auth.verifyOtp({
          email: email.trim(),
          token: codeToVerify.trim(),
          type: 'email',
        });
        verifyError = fallback.error;
      }

      if (verifyError) {
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData?.session?.user?.email?.trim()) {
          onSignIn(profilePicture, displayName.trim() || undefined, true);
          return;
        }
        setOtpAttempts((prev) => prev + 1);
        hapticError();
        triggerShake(otpShake);
        setOtpCode('');
        lastVerifiedCodeRef.current = '';
        setTimeout(focusOtp, 100);
        setOtpError("That code didn't work. Check your latest email or tap Resend.");
        return;
      }

      const { data: verifiedSession } = await supabase.auth.getSession();
      if (!verifiedSession?.session?.user?.email?.trim()) {
        onCancelSignUp?.();
        setOtpError('Could not confirm an email session. Please try again.');
        return;
      }

      onSignIn(profilePicture, displayName.trim() || undefined, true);
    } catch (err: any) {
      setOtpError(err?.message || 'Verification failed. Please try again.');
    } finally {
      setOtpLoading(false);
      verifyingRef.current = false;
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || resendLoading) return;
    setResendLoading(true);
    setOtpError(null);
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
      });
      if (resendError) {
        setOtpError(resendError.message);
      } else {
        setResendCooldown(60);
        setOtpAttempts(0);
        Alert.alert('Code Sent', 'A new 6-digit confirmation code has been sent to your email.');
      }
    } catch (err: any) {
      setOtpError(err?.message || 'Could not resend code. Please try again.');
    } finally {
      setResendLoading(false);
    }
  };

  // Password reset — email entry -> code -> new password -> done
  const handleOpenResetEntry = () => {
    setError(null);
    setResetCodeError(null);
    setResetPasswordError(null);
    setResetPasswordFieldError(false);
    if (email.trim()) {
      handleStartReset();
    } else {
      setResetStep('email');
      setShowReset(true);
    }
  };

  const handleStartReset = async () => {
    const resetEmail = email.trim();
    if (!resetEmail) {
      hapticError();
      setError('Please enter your email address first.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(resetEmail);
      if (resetError) {
        hapticError();
        setError(resetError.message);
      } else {
        setResetStep('code');
        setShowReset(true);
        setResetCode('');
        setResetCodeError(null);
        setResetPasswordError(null);
        setResetPasswordFieldError(false);
        setNewPassword('');
        setConfirmNewPassword('');
        setResetResendCooldown(60);
      }
    } catch (err: any) {
      hapticError();
      setError(err?.message || 'Failed to send reset code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetCodeChange = (text: string) => {
    const cleaned = text.replace(/[\s\-]/g, '').replace(/[^0-9]/g, '').slice(0, 6);
    setResetCode(cleaned);
    setResetCodeError(null);
    if (cleaned.length === 6) {
      verifyResetCode(cleaned);
    }
  };

  const verifyResetCode = async (codeToVerify: string) => {
    if (resetVerifyingRef.current) return;
    if (codeToVerify === lastResetCodeRef.current && resetCodeLoading) return;
    resetVerifyingRef.current = true;
    lastResetCodeRef.current = codeToVerify;
    setResetCodeLoading(true);
    setResetCodeError(null);
    setRecoveryInProgress(true);
    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: codeToVerify.trim(),
        type: 'recovery',
      });

      if (verifyError) {
        setRecoveryInProgress(false);
        hapticError();
        triggerShake(resetCodeShake);
        setResetCode('');
        lastResetCodeRef.current = '';
        setTimeout(focusResetCode, 100);
        setResetCodeError("That code didn't work.");
        return;
      }

      setResetCodeError(null);
      setResetPasswordError(null);
      setResetPasswordFieldError(false);
      setResetStep('password');
    } catch {
      setRecoveryInProgress(false);
      hapticError();
      triggerShake(resetCodeShake);
      setResetCode('');
      lastResetCodeRef.current = '';
      setTimeout(focusResetCode, 100);
      setResetCodeError("That code didn't work.");
    } finally {
      setResetCodeLoading(false);
      resetVerifyingRef.current = false;
    }
  };

  const handleSaveResetPassword = async () => {
    if (resetPasswordLoading) return;
    setResetPasswordError(null);
    setResetPasswordFieldError(false);

    if (newPassword.length < 6) {
      hapticError();
      setResetPasswordFieldError(true);
      setResetPasswordError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      hapticError();
      setResetPasswordFieldError(true);
      setResetPasswordError("Passwords don't match.");
      return;
    }

    setResetPasswordLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) {
        hapticError();
        const errorCode = (updateError as { code?: string })?.code;
        const message = updateError.message || '';
        setResetPasswordFieldError(true);
        if (errorCode === 'same_password' || message.toLowerCase().includes('different')) {
          setResetPasswordError("Use a password you haven't used before.");
        } else {
          setResetPasswordError(message || 'Could not update password. Please try again.');
        }
        return;
      }

      setResetPasswordError(null);
      setResetPasswordFieldError(false);
      setResetStep('done');
    } catch (err: any) {
      hapticError();
      setResetPasswordFieldError(true);
      setResetPasswordError(err?.message || 'Could not update password. Please try again.');
    } finally {
      setResetPasswordLoading(false);
    }
  };

  const handleResendResetCode = async () => {
    if (resetResendCooldown > 0 || resetResendLoading) return;
    setResetResendLoading(true);
    setResetCodeError(null);
    try {
      const { error: resendError } = await supabase.auth.resetPasswordForEmail(email.trim());
      if (resendError) {
        setResetCodeError(resendError.message);
      } else {
        setResetResendCooldown(60);
        Alert.alert('Code Sent', 'A new 6-digit reset code has been sent to your email.');
      }
    } catch (err: any) {
      setResetCodeError(err?.message || 'Could not resend code. Please try again.');
    } finally {
      setResetResendLoading(false);
    }
  };

  const handlePersistPendingSignupPrefs = () => {
    AsyncStorage.setItem('citadel_pending_ai_consent', aiOptIn ? '1' : '0').catch(() => {});
    AsyncStorage.setItem('citadel_pending_age_verified', new Date().toISOString()).catch(() => {});
  };

  const handleSocialSignUpSuccess = async () => {
    const { data: sessionData } = await supabase.auth.getSession();
    const sessionUser = sessionData?.session?.user;
    if (!sessionUser || !sessionUser.email?.trim()) {
      onCancelSignUp?.();
      setError('Please continue with an account that provides an email address.');
      return;
    }

    handlePersistPendingSignupPrefs();
    const nowIso = new Date().toISOString();
    try {
      await supabase.auth.updateUser({
        data: {
          ...(userName ? { display_name: userName } : {}),
          ...(userUsername ? { username: userUsername } : {}),
          ...(userGrade ? { grade: userGrade } : {}),
          ...(userSchool ? { school: userSchool } : {}),
          ...(userSchools && userSchools.length > 0 ? { schools: userSchools } : {}),
          age_verified_at: nowIso,
        },
      });
    } catch {}
    onSignIn(profilePicture, displayName.trim() || undefined, true);
  };

  useEffect(() => {
    if (showBirthYearModal) {
      setPendingBirthDate(new Date(birthYear ?? CURRENT_YEAR - 16, 0, 1));
      if (!birthYearSheetPresentedRef.current) {
        birthYearSheetPresentedRef.current = true;
        birthYearSheetRef.current?.present().catch(() => {
          birthYearSheetPresentedRef.current = false;
        });
      }
    } else if (birthYearSheetPresentedRef.current) {
      birthYearSheetPresentedRef.current = false;
      birthYearSheetRef.current?.dismiss().catch(() => {});
    }
  }, [showBirthYearModal, birthYear]);

  const legalModals = (
    <>
      <TrueSheet
        ref={birthYearSheetRef}
        detents={['auto']}
        grabber={true}
        cornerRadius={24}
        backgroundColor={ONBOARDING_DARK.surface}
        backgroundStyle={{ backgroundColor: ONBOARDING_DARK.surface }}
        onDidPresent={() => {
          birthYearSheetPresentedRef.current = true;
        }}
        onDidDismiss={() => {
          birthYearSheetPresentedRef.current = false;
          setShowBirthYearModal(false);
        }}
      >
        <View style={styles.birthSheetContent}>
          <Text style={styles.birthSheetTitle}>When were you born?</Text>
          <Text style={styles.birthSheetSubtitle}>We only keep the year.</Text>

          <DateTimePicker
            mode="date"
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            themeVariant="dark"
            textColor={ONBOARDING_DARK.ink}
            maximumDate={new Date()}
            minimumDate={new Date(1900, 0, 1)}
            value={pendingBirthDate}
            onChange={(_, selected) => {
              if (selected) setPendingBirthDate(selected);
            }}
            style={styles.birthDatePicker}
          />

          <View style={styles.birthSheetFooter}>
            <OnboardingPrimaryButton
              title="Done"
              onPress={() => {
                const chosenYear = pendingBirthDate.getFullYear();
                setShowBirthYearModal(false);
                handleSelectBirthYear(chosenYear);
              }}
            />
          </View>
        </View>
      </TrueSheet>

      <LegalSheetModal
        visible={showPrivacyModal}
        kind="privacy"
        doc={privacyDoc}
        supportEmail={effectiveSupportEmail}
        onClose={() => setShowPrivacyModal(false)}
        onAgree={mode === 'signup' ? () => setAgreedToPrivacy(true) : undefined}
      />

      <LegalSheetModal
        visible={showTermsModal}
        kind="terms"
        doc={termsDoc}
        supportEmail={effectiveSupportEmail}
        onClose={() => setShowTermsModal(false)}
        onAgree={mode === 'signup' ? () => setAgreedToTerms(true) : undefined}
      />
    </>
  );

  // Dark 3-step sign-up flow (Terms -> Account -> Verify)
  if (mode === 'signup' && !signInOnly && !showReset) {
    return (
      <View style={{ flex: 1, backgroundColor: ONBOARDING_DARK.bg }}>
        <SignUpDarkSteps
          subStep={signupSubStep}
          userName={userName || displayName || ''}
          userUsername={userUsername || ''}
          userGrade={userGrade || ''}
          userSchool={userSchool || ''}
          profilePicture={profilePicture}
          avatarColor={initialAvatarColor}
          agreedToTerms={agreedToTerms}
          agreedToPrivacy={agreedToPrivacy}
          onToggleLegalAgreed={() => {
            const next = !(agreedToTerms && agreedToPrivacy);
            setAgreedToTerms(next);
            setAgreedToPrivacy(next);
          }}
          birthYear={birthYear}
          onOpenBirthYearPicker={() => setShowBirthYearModal(true)}
          onOpenTermsModal={() => setShowTermsModal(true)}
          onOpenPrivacyModal={() => setShowPrivacyModal(true)}
          aiOptIn={aiOptIn}
          onChangeAiOptIn={(val) => {
            setAiOptIn(val);
            AsyncStorage.setItem('citadel_pending_ai_consent', val ? '1' : '0').catch(() => {});
          }}
          onContinueFromTerms={() => {
            handlePersistPendingSignupPrefs();
            setError(null);
            setSignupSubStep('account');
          }}
          email={email}
          onChangeEmail={(v) => {
            setEmail(v);
            if (error) setError(null);
          }}
          password={password}
          onChangePassword={(v) => {
            setPassword(v);
            setConfirmPassword(v);
            if (error) setError(null);
          }}
          showPassword={showPassword}
          onToggleShowPassword={() => setShowPassword((prev) => !prev)}
          loading={loading}
          error={error}
          showAlreadyExists={showAlreadyExists}
          onSwitchToSignIn={() => {
            setShowAlreadyExists(false);
            setError(null);
            setPassword('');
            setConfirmPassword('');
            setMode('signin');
          }}
          onAlreadyExistsForgotPassword={() => {
            setShowAlreadyExists(false);
            setMode('signin');
            setError(null);
            setPassword('');
            setConfirmPassword('');
            handleStartReset();
          }}
          onSubmitAccount={() => {
            handlePersistPendingSignupPrefs();
            handleAuth();
          }}
          onBeforeSocialAuth={() => {
            if (!birthYear || birthYear > MAX_ALLOWED_BIRTH_YEAR || !agreedToPrivacy || !agreedToTerms) {
              setSignupSubStep('terms');
              return false;
            }
            onBeforeSignUp?.();
            handlePersistPendingSignupPrefs();
            return true;
          }}
          onSocialSuccess={handleSocialSignUpSuccess}
          onSocialCancel={() => {
            onCancelSignUp?.();
          }}
          onSocialError={(msg) => {
            onCancelSignUp?.();
            setError(msg);
          }}
          otpCode={otpCode}
          onChangeOtpCode={handleOtpChange}
          otpInputRef={otpInputRef}
          otpLoading={otpLoading}
          otpError={otpError}
          otpShake={otpShake}
          resendCooldown={resendCooldown}
          resendLoading={resendLoading}
          onVerifyOtp={() => verifyOtpCode(otpCode)}
          onResendOtp={handleResendOtp}
          onBack={() => {
            if (signupSubStep === 'verify') {
              setShowOtp(false);
              setOtpCode('');
              setOtpError(null);
              setSignupSubStep('account');
            } else if (signupSubStep === 'account') {
              setError(null);
              setSignupSubStep('terms');
            } else {
              onBack();
            }
          }}
        />
        {legalModals}
      </View>
    );
  }

  // Dark Password Reset flow (email -> code -> password -> done)
  if (showReset) {
    const handleResetBack = () => {
      if (resetStep === 'password') {
        setRecoveryInProgress(false);
        supabase.auth.signOut().catch(() => {});
      }
      setShowReset(false);
      setResetStep('email');
      setResetCodeError(null);
      setResetPasswordError(null);
      setResetPasswordFieldError(false);
      setResetCodeLoading(false);
      setResetPasswordLoading(false);
      resetVerifyingRef.current = false;
    };

    return (
      <SafeAreaView style={styles.darkRoot} edges={['top', 'bottom']}>
        <OnboardingDarkHeader showProgress={false} onBack={handleResetBack} backLabel="Back to sign in" />

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.darkScrollContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={false}
          >
            {resetStep === 'email' && (
              <Animated.View style={{ marginTop: signInTopGap }}>
                <Animated.Text style={[styles.darkTitle, { fontSize: signInTitleSize, lineHeight: signInTitleLineHeight }]}>
                  Reset your password
                </Animated.Text>
                <Text style={styles.darkSubtitle}>
                  Enter your email address and we'll send you a 6-digit code.
                </Text>

                <Animated.View style={{ marginTop: signInSubtitleToContentGap, gap: 24 }}>
                  <View style={styles.darkInputShell}>
                    <TextInput
                      style={styles.darkTextInput}
                      value={email}
                      onChangeText={(t) => {
                        setEmail(t);
                        if (error) setError(null);
                      }}
                      placeholder="Email address"
                      placeholderTextColor={ONBOARDING_DARK.subtle}
                      selectionColor={ONBOARDING_DARK.ink}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      textContentType="username"
                      autoComplete="email"
                      autoFocus
                      returnKeyType="done"
                      onSubmitEditing={handleStartReset}
                      accessibilityLabel="Email address"
                    />
                  </View>

                  {error && <DarkErrorRow message={error} />}
                </Animated.View>
              </Animated.View>
            )}

            {resetStep === 'code' && (
              <Animated.View style={{ marginTop: signInTopGap }}>
                <Animated.Text style={[styles.darkTitle, { fontSize: signInTitleSize, lineHeight: signInTitleLineHeight }]}>
                  Reset your password
                </Animated.Text>
                <Text style={styles.darkSubtitle}>
                  Code sent to <Text style={styles.emailHighlight}>{email.trim()}</Text>
                </Text>

                <Animated.View style={{ marginTop: signInSubtitleToContentGap, gap: 24 }}>
                  <TouchableOpacity
                    onPress={handleResetBack}
                    style={styles.wrongEmailBtn}
                    accessibilityRole="button"
                  >
                    <Text style={styles.wrongEmailText}>Wrong email?</Text>
                  </TouchableOpacity>

                  <Animated.View style={{ transform: [{ translateX: resetCodeShake }] }}>
                    <Pressable onPress={focusResetCode} accessible={false} style={styles.otpPressable}>
                      <View style={styles.otpBoxesRow}>
                        {Array.from({ length: 6 }).map((_, idx) => {
                          const char = resetCode[idx] || '';
                          const isActive =
                            resetCodeFocused && idx === Math.min(resetCode.length, 5) && resetCode.length < 6;
                          return (
                            <View
                              key={idx}
                              style={[
                                styles.otpDigitBox,
                                char !== '' && styles.otpDigitBoxFilled,
                                isActive && styles.otpDigitBoxActive,
                                resetCodeError ? styles.otpDigitBoxError : null,
                                resetCodeLoading ? { opacity: 0.55 } : null,
                              ]}
                            >
                              {char ? (
                                <Text style={styles.otpDigitText}>{char}</Text>
                              ) : isActive ? (
                                <View style={styles.otpCaret} />
                              ) : null}
                            </View>
                          );
                        })}
                      </View>

                      <TextInput
                        ref={resetCodeInputRef}
                        value={resetCode}
                        onChangeText={handleResetCodeChange}
                        keyboardType="number-pad"
                        textContentType="oneTimeCode"
                        autoComplete="one-time-code"
                        maxLength={6}
                        autoFocus
                        editable={!resetCodeLoading}
                        onFocus={() => setResetCodeFocused(true)}
                        onBlur={() => setResetCodeFocused(false)}
                        style={styles.otpHiddenInput}
                        accessibilityLabel="Enter 6-digit reset code"
                      />
                    </Pressable>
                  </Animated.View>

                  {resetCodeLoading && (
                    <ActivityIndicator size="small" color={ONBOARDING_DARK.ink} />
                  )}

                  {resetCodeError && <DarkErrorRow message={resetCodeError} />}

                  <TouchableOpacity
                    onPress={handleResendResetCode}
                    disabled={resetResendCooldown > 0 || resetResendLoading}
                    style={styles.resendResetBtn}
                    accessibilityRole="button"
                    accessibilityLabel={
                      resetResendCooldown > 0
                        ? `Resend code in ${resetResendCooldown} seconds`
                        : 'Resend reset code'
                    }
                  >
                    {resetResendLoading ? (
                      <ActivityIndicator size="small" color={ONBOARDING_DARK.ink} />
                    ) : (
                      <Text style={styles.resendResetText}>
                        Didn't receive the code?{' '}
                        <Text
                          style={[
                            styles.resendResetStrong,
                            resetResendCooldown > 0 && { color: ONBOARDING_DARK.subtle },
                          ]}
                        >
                          {resetResendCooldown > 0 ? `Resend in ${resetResendCooldown}s` : 'Resend Code'}
                        </Text>
                      </Text>
                    )}
                  </TouchableOpacity>
                </Animated.View>
              </Animated.View>
            )}

            {resetStep === 'password' && (
              <Animated.View style={{ marginTop: signInTopGap }}>
                <Animated.Text style={[styles.darkTitle, { fontSize: signInTitleSize, lineHeight: signInTitleLineHeight }]}>
                  Choose a new password
                </Animated.Text>
                <Text style={styles.darkSubtitle}>
                  Create a strong password for <Text style={styles.emailHighlight}>{email.trim()}</Text>
                </Text>

                <Animated.View style={{ marginTop: signInSubtitleToContentGap, gap: 24 }}>
                  <View
                    style={[
                      styles.darkInputShell,
                      styles.passwordRow,
                      resetPasswordFieldError && styles.darkInputShellError,
                    ]}
                  >
                    <TextInput
                      ref={newPasswordInputRef}
                      style={[styles.darkTextInput, { flex: 1 }]}
                      placeholder="New password (min 6 characters)"
                      placeholderTextColor={ONBOARDING_DARK.subtle}
                      selectionColor={ONBOARDING_DARK.ink}
                      value={newPassword}
                      onChangeText={(t) => {
                        setNewPassword(t);
                        setResetPasswordError(null);
                        setResetPasswordFieldError(false);
                      }}
                      secureTextEntry={!showNewPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      textContentType="newPassword"
                      returnKeyType="next"
                      onSubmitEditing={() => confirmNewPasswordInputRef.current?.focus()}
                      autoFocus
                      accessibilityLabel="New password"
                    />
                    <TouchableOpacity
                      onPress={() => setShowNewPassword((prev) => !prev)}
                      style={styles.eyeButton}
                      accessibilityRole="button"
                      accessibilityLabel={showNewPassword ? 'Hide password' : 'Show password'}
                    >
                      {Platform.OS === 'ios' ? (
                        <SymbolView
                          name={showNewPassword ? 'eye.slash.fill' : 'eye.fill'}
                          size={18}
                          tintColor={ONBOARDING_DARK.muted}
                        />
                      ) : (
                        <Ionicons name={showNewPassword ? 'eye-off' : 'eye'} size={18} color={ONBOARDING_DARK.muted} />
                      )}
                    </TouchableOpacity>
                  </View>

                  <View
                    style={[
                      styles.darkInputShell,
                      styles.passwordRow,
                      resetPasswordFieldError && styles.darkInputShellError,
                    ]}
                  >
                    <TextInput
                      ref={confirmNewPasswordInputRef}
                      style={[styles.darkTextInput, { flex: 1 }]}
                      placeholder="Repeat new password"
                      placeholderTextColor={ONBOARDING_DARK.subtle}
                      selectionColor={ONBOARDING_DARK.ink}
                      value={confirmNewPassword}
                      onChangeText={(t) => {
                        setConfirmNewPassword(t);
                        setResetPasswordError(null);
                        setResetPasswordFieldError(false);
                      }}
                      secureTextEntry={!showConfirmNewPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      textContentType="newPassword"
                      returnKeyType="done"
                      onSubmitEditing={handleSaveResetPassword}
                      accessibilityLabel="Confirm new password"
                    />
                    <TouchableOpacity
                      onPress={() => setShowConfirmNewPassword((prev) => !prev)}
                      style={styles.eyeButton}
                      accessibilityRole="button"
                      accessibilityLabel={showConfirmNewPassword ? 'Hide password' : 'Show password'}
                    >
                      {Platform.OS === 'ios' ? (
                        <SymbolView
                          name={showConfirmNewPassword ? 'eye.slash.fill' : 'eye.fill'}
                          size={18}
                          tintColor={ONBOARDING_DARK.muted}
                        />
                      ) : (
                        <Ionicons name={showConfirmNewPassword ? 'eye-off' : 'eye'} size={18} color={ONBOARDING_DARK.muted} />
                      )}
                    </TouchableOpacity>
                  </View>

                  {resetPasswordError && <DarkErrorRow message={resetPasswordError} />}
                </Animated.View>
              </Animated.View>
            )}

            {resetStep === 'done' && (
              <View style={styles.resetDoneWrap}>
                <View style={styles.resetDoneIconBadge}>
                  {Platform.OS === 'ios' ? (
                    <SymbolView name="checkmark.circle.fill" size={44} tintColor={ONBOARDING_DARK.green} />
                  ) : (
                    <Ionicons name="checkmark-circle" size={44} color={ONBOARDING_DARK.green} />
                  )}
                </View>
                <Text style={[styles.darkTitle, { textAlign: 'center', fontSize: 44, lineHeight: 48 }]}>
                  Password updated!
                </Text>
                <Text style={[styles.darkSubtitle, { textAlign: 'center' }]}>
                  You're signed in. Welcome back.
                </Text>
              </View>
            )}
          </ScrollView>

          {(resetStep === 'email' || resetStep === 'password' || resetStep === 'done') && (
            <View style={styles.bottomCtaBar}>
              {resetStep === 'email' && (
                <OnboardingPrimaryButton
                  title="Send Reset Code"
                  onPress={handleStartReset}
                  loading={loading}
                  disabled={!email.trim() || loading}
                />
              )}
              {resetStep === 'password' && (
                <OnboardingPrimaryButton
                  title="Set New Password"
                  onPress={handleSaveResetPassword}
                  loading={resetPasswordLoading}
                  disabled={resetPasswordLoading}
                />
              )}
              {resetStep === 'done' && (
                <OnboardingPrimaryButton
                  title="Continue"
                  onPress={() => {
                    setRecoveryInProgress(false);
                    onSignIn(profilePicture, undefined, false);
                  }}
                />
              )}
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  // Dark Sign In Screen
  return (
    <SafeAreaView style={styles.darkRoot} edges={['top', 'bottom']}>
      <OnboardingDarkHeader showProgress={false} onBack={onBack} backLabel="Back" />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.darkScrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
        >
          <Animated.View style={{ marginTop: signInTopGap }}>
            <Animated.Text style={[styles.darkTitle, { fontSize: signInTitleSize, lineHeight: signInTitleLineHeight }]}>
              Welcome back
            </Animated.Text>
            <Text style={styles.darkSubtitle}>Sign in to get to your classes.</Text>
          </Animated.View>

          <Animated.View style={{ marginTop: signInSubtitleToContentGap, gap: 24 }}>
            <View style={styles.socialButtonsStack}>
              <AppleSignInButton
                buttonStyle="white"
                cornerRadius={30}
                height={60}
                onSuccess={() => onSignIn(profilePicture, undefined, false)}
                onError={(e) => {
                  hapticError();
                  setError(e?.message || 'Apple sign in failed');
                }}
              />
              <GoogleSignInButton
                variant="dark"
                style={{ height: 58, borderRadius: 29 }}
                onSuccess={() => onSignIn(profilePicture, undefined, false)}
                onError={(e) => {
                  hapticError();
                  setError(e?.message || 'Google sign in failed');
                }}
              />
            </View>

            <View style={styles.orDividerRow}>
              <View style={styles.orLine} />
              <Text style={styles.orText}>or</Text>
              <View style={styles.orLine} />
            </View>

            <Animated.View style={[styles.fieldsGroup, { transform: [{ translateX: signInShake }] }]}>
              <View
                style={[
                  styles.darkInputShell,
                  signInFocusedField === 'email' && styles.darkInputShellFocused,
                  error ? styles.darkInputShellError : null,
                ]}
              >
                <TextInput
                  style={styles.darkTextInput}
                  value={email}
                  onChangeText={(t) => {
                    setEmail(t);
                    if (error) setError(null);
                    setShowUnconfirmedPrompt(false);
                  }}
                  placeholder="Email"
                  placeholderTextColor={ONBOARDING_DARK.subtle}
                  selectionColor={ONBOARDING_DARK.ink}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="username"
                  autoComplete="email"
                  returnKeyType="next"
                  onFocus={() => setSignInFocusedField('email')}
                  onBlur={() => setSignInFocusedField((prev) => (prev === 'email' ? null : prev))}
                  onSubmitEditing={() => signInPasswordRef.current?.focus()}
                  accessibilityLabel="Email address"
                />
              </View>

              <View
                style={[
                  styles.darkInputShell,
                  styles.passwordRow,
                  signInFocusedField === 'password' && styles.darkInputShellFocused,
                  error ? styles.darkInputShellError : null,
                ]}
              >
                <TextInput
                  ref={signInPasswordRef}
                  style={[styles.darkTextInput, { flex: 1 }]}
                  value={password}
                  onChangeText={(t) => {
                    setPassword(t);
                    if (error) setError(null);
                  }}
                  placeholder="Password"
                  placeholderTextColor={ONBOARDING_DARK.subtle}
                  selectionColor={ONBOARDING_DARK.ink}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="password"
                  autoComplete="password"
                  returnKeyType="done"
                  onFocus={() => setSignInFocusedField('password')}
                  onBlur={() => setSignInFocusedField((prev) => (prev === 'password' ? null : prev))}
                  onSubmitEditing={handleAuth}
                  accessibilityLabel="Password"
                />
                <TouchableOpacity
                  onPress={() => setShowPassword((prev) => !prev)}
                  style={styles.eyeButton}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                >
                  {Platform.OS === 'ios' ? (
                    <SymbolView
                      name={showPassword ? 'eye.slash.fill' : 'eye.fill'}
                      size={18}
                      tintColor={ONBOARDING_DARK.muted}
                    />
                  ) : (
                    <Ionicons
                      name={showPassword ? 'eye-off' : 'eye'}
                      size={18}
                      color={ONBOARDING_DARK.muted}
                    />
                  )}
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                onPress={handleOpenResetEntry}
                disabled={loading}
                style={styles.forgotPasswordBtn}
                accessibilityRole="button"
                accessibilityLabel="Forgot Password?"
              >
                <Text style={styles.forgotPasswordText}>Forgot Password?</Text>
              </TouchableOpacity>
            </Animated.View>

            {error && <DarkErrorRow message={error} />}

            {showUnconfirmedPrompt && (
              <TouchableOpacity
                style={styles.unconfirmedBtn}
                onPress={() => {
                  setMode('signup');
                  setSignupSubStep('verify');
                  setShowOtp(true);
                  setOtpCode('');
                  setOtpError(null);
                }}
                accessibilityRole="button"
              >
                <Text style={styles.unconfirmedBtnText}>Enter 6-digit confirmation code →</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={() => {
                if (onGoToSignUp) {
                  onGoToSignUp();
                } else {
                  setMode('signup');
                  setSignupSubStep('terms');
                  setError(null);
                }
              }}
              style={styles.createAccountBottomBtn}
              accessibilityRole="button"
              accessibilityLabel="New to Citadel? Create Account"
            >
              <Text style={styles.createAccountText}>
                New to Citadel? <Text style={styles.createAccountStrong}>Create Account</Text>
              </Text>
            </TouchableOpacity>
          </Animated.View>
        </ScrollView>

        <View style={styles.bottomCtaBar}>
          <OnboardingPrimaryButton
            title="Sign In"
            onPress={handleAuth}
            loading={loading}
            disabled={loading}
          />
        </View>
      </KeyboardAvoidingView>

      {legalModals}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  darkRoot: {
    flex: 1,
    backgroundColor: ONBOARDING_DARK.bg,
  },
  darkScrollContent: {
    paddingHorizontal: 32,
    paddingBottom: 32,
    flexGrow: 1,
  },
  darkTitle: {
    fontFamily: fonts.serif,
    color: ONBOARDING_DARK.ink,
    letterSpacing: -0.4,
  },
  darkSubtitle: {
    fontFamily: fonts.regular,
    fontSize: 17,
    lineHeight: 24,
    color: 'rgba(255, 250, 245, 0.62)',
    marginTop: 12,
  },
  emailHighlight: {
    fontFamily: fonts.semiBold,
    color: ONBOARDING_DARK.ink,
  },
  socialButtonsStack: {
    gap: 12,
  },
  orDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  orLine: {
    flex: 1,
    height: 1,
    backgroundColor: 'rgba(255, 250, 245, 0.12)',
  },
  orText: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    letterSpacing: 0.6,
    color: ONBOARDING_DARK.subtle,
    textTransform: 'uppercase',
  },
  fieldsGroup: {
    gap: 24,
  },
  darkInputShell: {
    minHeight: 60,
    borderRadius: 18,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  darkInputShellFocused: {
    borderColor: 'rgba(255, 250, 245, 0.4)',
  },
  darkInputShellError: {
    borderColor: ONBOARDING_DARK.red,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 6,
  },
  darkTextInput: {
    fontFamily: fonts.medium,
    fontSize: 16,
    color: ONBOARDING_DARK.ink,
    paddingVertical: 16,
  },
  eyeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  forgotPasswordBtn: {
    minHeight: 44,
    alignSelf: 'flex-end',
    justifyContent: 'center',
    paddingLeft: 12,
    marginTop: -10,
  },
  forgotPasswordText: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
    color: 'rgba(255, 250, 245, 0.7)',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: ONBOARDING_DARK.red,
  },
  unconfirmedBtn: {
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  unconfirmedBtnText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    color: ONBOARDING_DARK.ink,
  },
  createAccountBottomBtn: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createAccountText: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: ONBOARDING_DARK.muted,
  },
  createAccountStrong: {
    fontFamily: fonts.bold,
    color: ONBOARDING_DARK.ink,
  },
  bottomCtaBar: {
    paddingHorizontal: 32,
    paddingTop: 0,
    paddingBottom: 16,
    backgroundColor: ONBOARDING_DARK.bg,
  },
  wrongEmailBtn: {
    minHeight: 44,
    alignSelf: 'flex-start',
    justifyContent: 'center',
  },
  wrongEmailText: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    color: ONBOARDING_DARK.ink,
    textDecorationLine: 'underline',
  },
  otpStage: {
    marginTop: 6,
  },
  otpPressable: {
    position: 'relative',
  },
  otpBoxesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  otpDigitBox: {
    flex: 1,
    maxWidth: 52,
    height: 68,
    borderRadius: 16,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1.5,
    borderColor: ONBOARDING_DARK.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpDigitBoxFilled: {
    borderColor: ONBOARDING_DARK.borderStrong,
  },
  otpDigitBoxActive: {
    borderColor: ONBOARDING_DARK.ink,
    backgroundColor: '#232020',
  },
  otpDigitBoxError: {
    borderColor: ONBOARDING_DARK.red,
  },
  otpDigitText: {
    fontFamily: fonts.serif,
    fontSize: 40,
    color: ONBOARDING_DARK.ink,
  },
  otpCaret: {
    width: 2,
    height: 28,
    borderRadius: 1,
    backgroundColor: ONBOARDING_DARK.caretRed,
  },
  otpHiddenInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.01,
    color: 'transparent',
  },
  resendResetBtn: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  resendResetText: {
    fontFamily: fonts.medium,
    fontSize: 14,
    color: ONBOARDING_DARK.muted,
  },
  resendResetStrong: {
    fontFamily: fonts.bold,
    color: ONBOARDING_DARK.ink,
  },
  resetDoneWrap: {
    alignItems: 'center',
    paddingTop: 48,
    gap: 10,
  },
  resetDoneIconBadge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  birthSheetContent: {
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 24,
  },
  birthSheetTitle: {
    fontFamily: fonts.bold,
    fontSize: 20,
    lineHeight: 24,
    color: ONBOARDING_DARK.ink,
  },
  birthSheetSubtitle: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 21,
    color: 'rgba(255, 250, 245, 0.6)',
    marginTop: 6,
  },
  birthDatePicker: {
    alignSelf: 'center',
    width: '100%',
    marginTop: 8,
    marginBottom: 8,
  },
  birthSheetFooter: {
    marginTop: 8,
  },
});
