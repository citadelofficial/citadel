import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Image,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Animated,
  Easing,
  Linking,
  Modal,
  ActivityIndicator,
  Alert,
  AppState,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { colors, fonts } from '../theme';
import { supabase } from '../lib/supabase';
import { containsObjectionableContent } from '../lib/contentFilter';
import { AppleSignInButton } from '../components/AppleSignInButton';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { SheetHeader } from '../components/SheetHeader';
import { ShortSheet } from '../components/ShortSheet';
import { select, error as hapticError } from '../utils/haptics';
import { getPrivacyPolicy, getTermsOfService, DEFAULT_SUPPORT_EMAIL } from '../content/legal';
import { setRecoveryInProgress } from '../lib/passwordRecovery';

const CURRENT_YEAR = new Date().getFullYear();
const MIN_AGE = 13;
const MAX_ALLOWED_BIRTH_YEAR = CURRENT_YEAR - MIN_AGE;
const BIRTH_YEAR_OPTIONS = Array.from({ length: 85 }, (_, i) => CURRENT_YEAR - i);

interface Props {
  onSignIn: (profilePicture: string | null, displayName?: string, isNewAccount?: boolean) => void;
  onBack: () => void;
  onBeforeSignUp?: () => void;
  onGoToSignUp?: () => void;
  signInOnly?: boolean;
  userName?: string;
  userUsername?: string;
  userGrade?: string;
  userSchool?: string;
  userSchools?: string[];
  supportEmail?: string;
}

export function SignInScreen({ onSignIn, onBack, onBeforeSignUp, onGoToSignUp, signInOnly, userName, userUsername, userGrade, userSchool, userSchools, supportEmail }: Props) {
  const effectiveSupportEmail = supportEmail || DEFAULT_SUPPORT_EMAIL;
  const privacyDoc = getPrivacyPolicy(effectiveSupportEmail);
  const termsDoc = getTermsOfService(effectiveSupportEmail);
  const [mode, setMode] = useState<'signin' | 'signup'>(signInOnly ? 'signin' : 'signup');
  const [profilePicture, setProfilePicture] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState(userName || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agreedToPrivacy, setAgreedToPrivacy] = useState(false);
  const [birthYear, setBirthYear] = useState<number | null>(null);
  const [showBirthYearModal, setShowBirthYearModal] = useState(false);
  const birthYearScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);

  // Bug 1: "already has account" card
  const [showAlreadyExists, setShowAlreadyExists] = useState(false);

  // OTP Verification state (signup)
  const [showOtp, setShowOtp] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpShake] = useState(new Animated.Value(0));
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendLoading, setResendLoading] = useState(false);
  const [showUnconfirmedPrompt, setShowUnconfirmedPrompt] = useState(false);
  const otpInputRef = useRef<any>(null);

  // Bug 3: double-submit race prevention (signup OTP)
  const verifyingRef = useRef(false);
  const lastVerifiedCodeRef = useRef('');

  // H-1: Login rate limiting — brute-force protection
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState(0);

  // H-3: OTP attempt limiting
  const [otpAttempts, setOtpAttempts] = useState(0);

  // Bug 2: Password reset by code
  const [resetStep, setResetStep] = useState<'email' | 'code' | 'password' | 'done'>('email');
  const [showReset, setShowReset] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [resetCodeLoading, setResetCodeLoading] = useState(false);
  const [resetCodeError, setResetCodeError] = useState<string | null>(null);
  const [resetPasswordLoading, setResetPasswordLoading] = useState(false);
  const [resetPasswordError, setResetPasswordError] = useState<string | null>(null);
  const [resetPasswordFieldError, setResetPasswordFieldError] = useState(false);
  const [resetCodeShake] = useState(new Animated.Value(0));
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetResendCooldown, setResetResendCooldown] = useState(0);
  const [resetResendLoading, setResetResendLoading] = useState(false);
  const resetCodeInputRef = useRef<any>(null);
  const newPasswordInputRef = useRef<any>(null);
  // Bug 3: double-submit race prevention (reset OTP)
  const resetVerifyingRef = useRef(false);
  const lastResetCodeRef = useRef('');

  const introOpacity = useRef(new Animated.Value(0)).current;
  const introTranslate = useRef(new Animated.Value(18)).current;
  const avatarPulse = useRef(new Animated.Value(0)).current;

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
    introOpacity.setValue(0);
    introTranslate.setValue(18);

    Animated.parallel([
      Animated.timing(introOpacity, {
        toValue: 1,
        duration: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(introTranslate, {
        toValue: 0,
        duration: 340,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [mode, showOtp, showReset, resetStep, introOpacity, introTranslate]);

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

  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(avatarPulse, {
          toValue: 1,
          duration: 1100,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(avatarPulse, {
          toValue: 0,
          duration: 1100,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );

    if (mode === 'signup') pulseLoop.start();
    return () => pulseLoop.stop();
  }, [mode, avatarPulse]);

  const pickFromLibrary = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission Needed', 'Please allow access to your photo library in Settings.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
      allowsMultipleSelection: false,
    });
    if (!result.canceled && result.assets[0]) {
      setProfilePicture(result.assets[0].uri);
    }
  };

  const takePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission Needed', 'Please allow camera access in Settings to take a photo.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
      cameraType: ImagePicker.CameraType.front,
    });
    if (!result.canceled && result.assets[0]) {
      setProfilePicture(result.assets[0].uri);
    }
  };

  const pickImage = () => {
    Alert.alert(
      'Profile Photo',
      'How would you like to add your photo?',
      [
        { text: 'Take Photo', onPress: takePhoto },
        { text: 'Choose from Library', onPress: pickFromLibrary },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  };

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
    select();
    setBirthYear(year);
  };

  const handleAuth = async () => {
    setError(null);

    // Validation
    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    if (mode === 'signup') {
      if (displayName && containsObjectionableContent(displayName)) {
        setError('Display name contains prohibited language.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords don\'t match.');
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

    if (mode === 'signin') {
      if (!agreedToTerms) {
        setError('Please read and agree to the Terms of Service to sign in.');
        return;
      }
    }

    // H-1: Check if user is locked out from too many failed attempts
    if (mode === 'signin') {
      const now = Date.now();
      if (lockoutUntil > now) {
        const remaining = Math.ceil((lockoutUntil - now) / 1000);
        setError(`Too many failed attempts. Please wait ${remaining} second${remaining !== 1 ? 's' : ''} and try again.`);
        return;
      }
    }

    setLoading(true);

    try {
      if (mode === 'signup') {
        // Signal to App.tsx BEFORE the auth call so the tutorial flag is set
        // before onAuthStateChange fires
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

        // Bug 1: Catch "User already registered" error string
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

        // Bug 1: signUp for existing email with confirmation on returns identities=[]
        if (signUpData?.user && (signUpData.user.identities?.length ?? 1) === 0) {
          setShowAlreadyExists(true);
          setLoading(false);
          return;
        }

        // Check if session was returned immediately (e.g. if email confirmation is disabled in Supabase)
        if (signUpData?.session) {
          onSignIn(profilePicture, displayName.trim() || undefined, true);
        } else {
          // Show 6-digit input for email OTP verification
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
            setError(signInError.message);
            setShowUnconfirmedPrompt(true);
          } else {
            setError(signInError.message);
          }
          // H-1: Track failed login attempts with exponential backoff
          setFailedAttempts(prev => {
            const next = prev + 1;
            if (next >= 8) setLockoutUntil(Date.now() + 300_000);      // 5 min
            else if (next >= 5) setLockoutUntil(Date.now() + 60_000);  // 1 min
            else if (next >= 3) setLockoutUntil(Date.now() + 30_000);  // 30 sec
            return next;
          });
          setLoading(false);
          return;
        }

        // H-1: Reset on successful sign-in
        setFailedAttempts(0);
        setLockoutUntil(0);
        // Sign-in successful — onAuthStateChange in App.tsx will handle navigation
        onSignIn(profilePicture, undefined, false);
      }
    } catch (err: any) {
      setError(err?.message || 'An unexpected error occurred.');
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (text: string) => {
    // Bug 4: paste support — strip spaces, dashes, non-digits
    const cleaned = text.replace(/[\s\-]/g, '').replace(/[^0-9]/g, '').slice(0, 6);
    setOtpCode(cleaned);
    setOtpError(null);
    if (cleaned.length === 6) {
      verifyOtpCode(cleaned);
    }
  };

  const verifyOtpCode = async (codeToVerify: string) => {
    // Bug 3: synchronous lock — prevents double-submit from iOS autofill
    if (verifyingRef.current) return;
    if (codeToVerify === lastVerifiedCodeRef.current && otpLoading) return;
    // H-3: Block after too many failed OTP attempts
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
      // Bug 3: try 'signup' first; fall back to 'email' on ANY error
      let { data, error: verifyError } = await supabase.auth.verifyOtp({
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
        data = fallback.data;
        verifyError = fallback.error;
      }

      // Bug 3: if second attempt also errors, check if session already exists before surfacing
      if (verifyError) {
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData?.session) {
          // A parallel call already verified — just proceed
          onSignIn(profilePicture, displayName.trim() || undefined, true);
          return;
        }
        setOtpAttempts(prev => prev + 1); // H-3: Track failed OTP attempts
        // Bug 4: shake animation + clear code on wrong code
        triggerShake(otpShake);
        setOtpCode('');
        lastVerifiedCodeRef.current = '';
        setTimeout(focusOtp, 100);
        setOtpError("That code didn't work. Check your latest email or tap Resend.");
        return;
      }

      // Successful verification! onAuthStateChange will trigger in App.tsx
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

  // Bug 2: Password reset — send code then verify with 'recovery' type
  const handleStartReset = async () => {
    const resetEmail = email.trim();
    if (!resetEmail) {
      setError('Please enter your email address first.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(resetEmail);
      if (resetError) {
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
    } catch (err: any) {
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
      setResetPasswordFieldError(true);
      setResetPasswordError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setResetPasswordFieldError(true);
      setResetPasswordError("Passwords don't match.");
      return;
    }

    setResetPasswordLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) {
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

  const pulseScale = avatarPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.16],
  });

  const pulseOpacity = avatarPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.28, 0.08],
  });

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.blobTop} />
      <View style={styles.blobBottom} />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <TouchableOpacity
          onPress={
            showReset
              ? () => {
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
                }
              : showOtp
              ? () => {
                  setShowOtp(false);
                  setOtpLoading(false);
                  verifyingRef.current = false;
                }
              : onBack
          }
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel={showReset ? 'Back to sign in' : showOtp ? 'Go back to sign in form' : 'Go back'}
        >
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>

        <View style={styles.logoRow}>
          <Image source={require('../../assets/citadel-logo.png')} style={styles.logoImg} />
          <Text style={styles.logoText}>Citadel</Text>
        </View>

        {!signInOnly && !showOtp && !showReset && (
          <View style={styles.toggleRow}>
            <TouchableOpacity style={[styles.toggleBtn, mode === 'signup' && styles.toggleActive]} onPress={() => { setMode('signup'); setError(null); }} accessibilityRole="tab" accessibilityLabel="Sign Up" accessibilityState={{ selected: mode === 'signup' }}>
              <Text style={[styles.toggleText, mode === 'signup' && styles.toggleTextActive]}>Sign Up</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.toggleBtn, mode === 'signin' && styles.toggleActive]} onPress={() => { setMode('signin'); setError(null); }} accessibilityRole="tab" accessibilityLabel="Sign In" accessibilityState={{ selected: mode === 'signin' }}>
              <Text style={[styles.toggleText, mode === 'signin' && styles.toggleTextActive]}>Sign In</Text>
            </TouchableOpacity>
          </View>
        )}

        <Animated.View
          style={{
            opacity: introOpacity,
            transform: [{ translateY: introTranslate }],
          }}
        >
          {showReset ? (
            /* ── Bug 2: Password Reset by Code ── */
            <View>
              {resetStep === 'code' ? (
                <>
                  <View style={styles.otpHeaderCard}>
                    <View style={styles.otpIconBadge}>
                      <Ionicons name="lock-open" size={30} color={colors.maroon} />
                    </View>
                    <Text style={styles.h1}>Reset your password</Text>
                    <Text style={styles.subtitle}>
                      Code sent to{'\n'}
                      <Text style={{ fontFamily: fonts.bold, color: colors.textPrimary }}>{email.trim()}</Text>
                      {'  '}
                      <Text
                        style={{ color: colors.maroon, fontFamily: fonts.semiBold }}
                        onPress={() => {
                          setRecoveryInProgress(false);
                          setShowReset(false);
                          setResetStep('email');
                          setResetCodeError(null);
                        }}
                      >
                        Wrong email?
                      </Text>
                    </Text>
                  </View>

                  <View style={styles.otpCard}>
                    <Text style={styles.otpInstructions}>
                      Enter the 6-digit code sent to your email.
                    </Text>

                    {/* Bug 4 UX: shake-able OTP boxes for reset */}
                    <Animated.View style={[styles.otpInputContainer, { transform: [{ translateX: resetCodeShake }] }]}>
                      <TouchableOpacity
                        activeOpacity={1}
                        onPress={focusResetCode}
                        style={styles.otpBoxesRow}
                      >
                        {[0, 1, 2, 3, 4, 5].map((index) => {
                          const char = resetCode[index] || '';
                          const isCurrent = resetCode.length === index;
                          return (
                            <View
                              key={index}
                              style={[
                                styles.otpBox,
                                char ? styles.otpBoxFilled : null,
                                isCurrent && !resetCodeLoading ? styles.otpBoxActive : null,
                                resetCodeLoading ? { opacity: 0.5 } : null,
                                resetCodeError ? styles.otpBoxError : null,
                              ]}
                            >
                              <Text style={styles.otpBoxText}>{char}</Text>
                            </View>
                          );
                        })}
                      </TouchableOpacity>

                      <TextInput
                        ref={resetCodeInputRef}
                        style={styles.otpHiddenInput}
                        value={resetCode}
                        onChangeText={handleResetCodeChange}
                        keyboardType="number-pad"
                        maxLength={6}
                        textContentType="oneTimeCode"
                        autoComplete="one-time-code"
                        autoFocus
                        editable={!resetCodeLoading}
                        accessibilityLabel="Enter 6-digit reset code"
                      />
                    </Animated.View>

                    {resetCodeLoading && (
                      <View style={{ alignItems: 'center', marginBottom: 12 }}>
                        <ActivityIndicator size="small" color={colors.maroon} />
                      </View>
                    )}

                    {resetCodeError && (
                      <View style={styles.errorBox}>
                        <Ionicons name="alert-circle" size={16} color="#dc2626" />
                        <Text style={styles.errorText}>{resetCodeError}</Text>
                      </View>
                    )}

                    <View style={{ alignItems: 'center', marginTop: 18 }}>
                      <TouchableOpacity
                        onPress={handleResendResetCode}
                        disabled={resetResendCooldown > 0 || resetResendLoading}
                        style={{ paddingVertical: 8, paddingHorizontal: 12 }}
                        accessibilityRole="button"
                        accessibilityLabel={resetResendCooldown > 0 ? `Resend code in ${resetResendCooldown} seconds` : 'Resend reset code'}
                      >
                        {resetResendLoading ? (
                          <ActivityIndicator size="small" color={colors.maroon} />
                        ) : (
                          <Text style={{ fontSize: 13, fontFamily: fonts.medium, color: colors.textSecondary }}>
                            Didn't receive the code?{' '}
                            <Text style={{ fontFamily: fonts.bold, color: resetResendCooldown > 0 ? colors.textTertiary : colors.maroon }}>
                              {resetResendCooldown > 0 ? `Resend in ${resetResendCooldown}s` : 'Resend Code'}
                            </Text>
                          </Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>
                </>
              ) : resetStep === 'password' ? (
                <>
                  <View style={styles.otpHeaderCard}>
                    <View style={styles.otpIconBadge}>
                      <Ionicons name="key" size={30} color={colors.maroon} />
                    </View>
                    <Text style={styles.h1}>Choose a new password</Text>
                    <Text style={styles.subtitle}>
                      Create a strong password for{' '}
                      <Text style={{ fontFamily: fonts.bold, color: colors.textPrimary }}>{email.trim()}</Text>
                    </Text>
                  </View>

                  <View style={styles.otpCard}>
                    <View style={styles.field}>
                      <Text style={styles.label}>New Password</Text>
                      <View style={styles.passwordWrap}>
                        <TextInput
                          ref={newPasswordInputRef}
                          style={[styles.input, styles.inputPassword, resetPasswordFieldError && styles.inputError]}
                          placeholder="New password (min 6 characters)"
                          placeholderTextColor={colors.textTertiary}
                          value={newPassword}
                          onChangeText={(t) => {
                            setNewPassword(t);
                            setResetPasswordError(null);
                            setResetPasswordFieldError(false);
                          }}
                          secureTextEntry={!showNewPassword}
                          autoFocus
                          accessibilityLabel="New password"
                        />
                        <TouchableOpacity
                          onPress={() => setShowNewPassword(!showNewPassword)}
                          style={styles.eyeBtn}
                          accessibilityRole="button"
                          accessibilityLabel={showNewPassword ? 'Hide password' : 'Show password'}
                        >
                          <Ionicons name={showNewPassword ? 'eye-off' : 'eye'} size={18} color={colors.textTertiary} />
                        </TouchableOpacity>
                      </View>
                    </View>

                    <View style={styles.field}>
                      <Text style={styles.label}>Confirm New Password</Text>
                      <TextInput
                        style={[styles.input, resetPasswordFieldError && styles.inputError]}
                        placeholder="Repeat new password"
                        placeholderTextColor={colors.textTertiary}
                        value={confirmNewPassword}
                        onChangeText={(t) => {
                          setConfirmNewPassword(t);
                          setResetPasswordError(null);
                          setResetPasswordFieldError(false);
                        }}
                        secureTextEntry
                        accessibilityLabel="Confirm new password"
                      />
                    </View>

                    {resetPasswordError && (
                      <View style={styles.errorBox}>
                        <Ionicons name="alert-circle" size={16} color="#dc2626" />
                        <Text style={styles.errorText}>{resetPasswordError}</Text>
                      </View>
                    )}

                    <TouchableOpacity
                      style={[styles.submitBtn, resetPasswordLoading && { opacity: 0.6 }]}
                      onPress={handleSaveResetPassword}
                      activeOpacity={0.88}
                      disabled={resetPasswordLoading}
                      accessibilityRole="button"
                      accessibilityLabel="Set new password"
                    >
                      {resetPasswordLoading ? (
                        <ActivityIndicator size="small" color="white" />
                      ) : (
                        <>
                          <Text style={styles.submitText}>Set New Password</Text>
                          <Ionicons name="arrow-forward" size={18} color="white" />
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </>
              ) : resetStep === 'done' ? (
                <View style={{ alignItems: 'center', paddingTop: 40 }}>
                  <View style={[styles.otpIconBadge, { width: 72, height: 72, borderRadius: 24, marginBottom: 20 }]}>
                    <Ionicons name="checkmark-circle" size={40} color={colors.maroon} />
                  </View>
                  <Text style={[styles.h1, { textAlign: 'center' }]}>Password updated!</Text>
                  <Text style={[styles.subtitle, { textAlign: 'center', marginBottom: 32 }]}>
                    You're signed in. Welcome back.
                  </Text>
                  <TouchableOpacity
                    style={styles.submitBtn}
                    onPress={() => {
                      setRecoveryInProgress(false);
                      onSignIn(profilePicture, undefined, false);
                    }}
                    activeOpacity={0.88}
                    accessibilityRole="button"
                    accessibilityLabel="Continue to Citadel"
                  >
                    <Text style={styles.submitText}>Continue</Text>
                    <Ionicons name="arrow-forward" size={18} color="white" />
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          ) : showOtp ? (
            <View>
              <View style={styles.otpHeaderCard}>
                <View style={styles.otpIconBadge}>
                  <Ionicons name="mail-unread" size={30} color={colors.maroon} />
                </View>
                <Text style={styles.h1}>Check your email</Text>
                {/* Bug 4: "wrong email?" link */}
                <Text style={styles.subtitle}>
                  Code sent to{'\n'}
                  <Text style={{ fontFamily: fonts.bold, color: colors.textPrimary }}>{email.trim()}</Text>
                  {'  '}
                  <Text
                    style={{ color: colors.maroon, fontFamily: fonts.semiBold, fontSize: 13 }}
                    onPress={() => {
                      setShowOtp(false);
                      setOtpError(null);
                      setOtpLoading(false);
                      verifyingRef.current = false;
                    }}
                  >
                    Wrong email?
                  </Text>
                </Text>
              </View>

              <View style={styles.otpCard}>
                <Text style={styles.otpInstructions}>
                  Enter the 6-digit code to verify your email and finish creating your account.
                </Text>

                {/* Bug 4: shake-able OTP boxes + tap-to-focus hidden input */}
                <Animated.View style={[styles.otpInputContainer, { transform: [{ translateX: otpShake }] }]}>
                  <TouchableOpacity
                    activeOpacity={1}
                    onPress={focusOtp}
                    style={styles.otpBoxesRow}
                  >
                    {[0, 1, 2, 3, 4, 5].map((index) => {
                      const char = otpCode[index] || '';
                      const isCurrent = otpCode.length === index;
                      return (
                        <View
                          key={index}
                          style={[
                            styles.otpBox,
                            char ? styles.otpBoxFilled : null,
                            isCurrent && !otpLoading ? styles.otpBoxActive : null,
                            otpLoading ? { opacity: 0.5 } : null,
                            otpError ? styles.otpBoxError : null,
                          ]}
                        >
                          <Text style={styles.otpBoxText}>{char}</Text>
                        </View>
                      );
                    })}
                  </TouchableOpacity>

                  <TextInput
                    ref={otpInputRef}
                    style={styles.otpHiddenInput}
                    value={otpCode}
                    onChangeText={handleOtpChange}
                    keyboardType="number-pad"
                    maxLength={6}
                    textContentType="oneTimeCode"
                    autoComplete="one-time-code"
                    autoFocus={true}
                    editable={!otpLoading}
                    accessibilityLabel="Enter 6-digit verification code"
                    accessibilityHint="Type the code sent to your email"
                  />
                </Animated.View>

                {otpError && (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle" size={16} color="#dc2626" />
                    <Text style={styles.errorText}>{otpError}</Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[
                    styles.submitBtn,
                    otpLoading && styles.submitBtnLoading,
                    otpCode.length < 6 && { opacity: 0.6 },
                  ]}
                  onPress={() => verifyOtpCode(otpCode)}
                  activeOpacity={0.88}
                  disabled={otpLoading || otpCode.length < 6}
                  accessibilityRole="button"
                  accessibilityLabel="Verify and continue"
                  accessibilityState={{ disabled: otpLoading || otpCode.length < 6 }}
                >
                  {otpLoading ? (
                    <ActivityIndicator size="small" color="white" />
                  ) : (
                    <>
                      <Text style={styles.submitText}>Verify & Continue</Text>
                      <Ionicons name="arrow-forward" size={18} color="white" />
                    </>
                  )}
                </TouchableOpacity>

                <View style={{ alignItems: 'center', marginTop: 18 }}>
                  <TouchableOpacity
                    onPress={handleResendOtp}
                    disabled={resendCooldown > 0 || resendLoading}
                    style={{ paddingVertical: 8, paddingHorizontal: 12 }}
                    accessibilityRole="button"
                    accessibilityLabel={resendCooldown > 0 ? `Resend code in ${resendCooldown} seconds` : 'Resend verification code'}
                  >
                    {resendLoading ? (
                      <ActivityIndicator size="small" color={colors.maroon} />
                    ) : (
                      <Text style={{ fontSize: 13, fontFamily: fonts.medium, color: colors.textSecondary }}>
                        Didn't receive the code?{' '}
                        <Text style={{ fontFamily: fonts.bold, color: resendCooldown > 0 ? colors.textTertiary : colors.maroon }}>
                          {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend Code'}
                        </Text>
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ) : (
            <>
              <Text style={styles.h1}>
                {mode === 'signup'
                  ? `Create your account${userName ? `, ${userName}` : ''}`
                  : 'Welcome back'}
              </Text>
          <Text style={styles.subtitle}>
            {mode === 'signup' ? 'Build your study identity in seconds.' : 'Sign in to pick up where you left off.'}
          </Text>

          {mode === 'signup' && (
            <View style={styles.photoCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={styles.photoTitle}>Profile picture</Text>
                <View style={{ backgroundColor: '#F0E0D0', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Text style={{ fontSize: 11, fontFamily: fonts.bold, color: colors.textSecondary }}>OPTIONAL</Text>
                </View>
              </View>
              <Text style={styles.photoSubtitle}>Add a photo so friends can find you — or skip for now.</Text>

              <View style={styles.avatarStage}>
                <Animated.View
                  style={[
                    styles.avatarPulse,
                    {
                      transform: [{ scale: pulseScale }],
                      opacity: pulseOpacity,
                    },
                  ]}
                />

                <TouchableOpacity onPress={pickImage} style={styles.avatarWrap} activeOpacity={0.9}>
                  {profilePicture ? (
                    <Image source={{ uri: profilePicture }} style={styles.avatar} />
                  ) : (
                    <View style={styles.avatarEmpty}>
                      <Ionicons name="person" size={42} color={colors.textTertiary} />
                    </View>
                  )}
                </TouchableOpacity>
              </View>

              <TouchableOpacity onPress={pickImage} style={styles.photoActionBtn} activeOpacity={0.85}>
                <Ionicons name="images" size={18} color="white" />
                <Text style={styles.photoActionBtnText}>{profilePicture ? 'Change Photo' : 'Choose Photo'}</Text>
              </TouchableOpacity>

              {profilePicture && (
                <TouchableOpacity onPress={() => setProfilePicture(null)} style={styles.photoRemoveBtn}>
                  <Ionicons name="trash-outline" size={16} color={colors.textSecondary} />
                  <Text style={styles.photoRemoveText}>Remove</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {mode === 'signup' && (
            <View style={styles.field}>
              <Text style={styles.label}>Full Name</Text>
              <TextInput
                style={styles.input}
                placeholder="Your name"
                placeholderTextColor={colors.textTertiary}
                value={displayName}
                onChangeText={setDisplayName}
                accessibilityLabel="Full name"
              />
            </View>
          )}

          <View style={styles.field}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              placeholder="Email address"
              placeholderTextColor={colors.textTertiary}
              value={email}
              onChangeText={(t) => { setEmail(t); setError(null); }}
              keyboardType="email-address"
              autoCapitalize="none"
              accessibilityLabel="Email address"
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Password</Text>
            <View style={styles.passwordWrap}>
              <TextInput
                style={[styles.input, styles.inputPassword]}
                placeholder="Password"
                placeholderTextColor={colors.textTertiary}
                value={password}
                onChangeText={(t) => { setPassword(t); setError(null); }}
                secureTextEntry={!showPassword}
                accessibilityLabel="Password"
              />
              <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeBtn} accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
                <Ionicons name={showPassword ? 'eye-off' : 'eye'} size={18} color={colors.textTertiary} />
              </TouchableOpacity>
            </View>
          </View>

          {/* H-2: Forgot Password link (sign-in mode only) */}
          {mode === 'signin' && (
            <View style={{ marginTop: 4, marginBottom: 8 }}>
              <TouchableOpacity
                onPress={handleStartReset}
                disabled={loading}
              >
                <Text style={{ color: colors.maroon, fontSize: 13, fontFamily: fonts.medium, textAlign: 'right' }}>
                  Forgot Password?
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {mode === 'signup' && (
            <View style={styles.field}>
              <Text style={styles.label}>Confirm Password</Text>
              <TextInput
                style={styles.input}
                placeholder="Confirm Password"
                placeholderTextColor={colors.textTertiary}
                value={confirmPassword}
                onChangeText={(t) => { setConfirmPassword(t); setError(null); }}
                secureTextEntry
                accessibilityLabel="Confirm password"
              />
            </View>
          )}

          {mode === 'signup' && (
            <View style={styles.consentSection}>
              <TouchableOpacity
                style={[
                  styles.birthYearButton,
                  birthYear ? styles.birthYearButtonSelected : null,
                ]}
                onPress={() => setShowBirthYearModal(true)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Select birth year"
              >
                <Ionicons
                  name="calendar-outline"
                  size={18}
                  color={birthYear ? colors.maroon : colors.textTertiary}
                />
                <Text
                  style={[
                    styles.birthYearButtonText,
                    birthYear ? styles.birthYearButtonTextSelected : null,
                  ]}
                >
                  {birthYear ? `Birth Year: ${birthYear}` : 'Select your birth year'}
                </Text>
                <Ionicons name="chevron-down" size={16} color={colors.textTertiary} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.checkboxRow}
                onPress={() => setAgreedToPrivacy(!agreedToPrivacy)}
                activeOpacity={0.7}
                accessibilityRole="checkbox"
                accessibilityLabel="I agree to the Privacy Policy"
                accessibilityState={{ checked: agreedToPrivacy }}
              >
                <View style={[styles.checkbox, agreedToPrivacy && styles.checkboxChecked]}>
                  {agreedToPrivacy && <Ionicons name="checkmark" size={14} color="white" />}
                </View>
                <Text style={styles.checkboxLabel}>
                  I have read and agree to the{' '}
                  <Text style={styles.privacyLink} onPress={() => setShowPrivacyModal(true)}>Privacy Policy</Text>
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.checkboxRow}
                onPress={() => setAgreedToTerms(!agreedToTerms)}
                activeOpacity={0.7}
                accessibilityRole="checkbox"
                accessibilityLabel="I agree to the Terms of Service"
                accessibilityState={{ checked: agreedToTerms }}
              >
                <View style={[styles.checkbox, agreedToTerms && styles.checkboxChecked]}>
                  {agreedToTerms && <Ionicons name="checkmark" size={14} color="white" />}
                </View>
                <Text style={styles.checkboxLabel}>
                  I have read and agree to the{' '}
                  <Text style={styles.privacyLink} onPress={() => setShowTermsModal(true)}>Terms of Service</Text>
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {mode === 'signin' && (
            <View style={styles.consentSection}>
              <TouchableOpacity
                style={styles.checkboxRow}
                onPress={() => setAgreedToTerms(!agreedToTerms)}
                activeOpacity={0.7}
                accessibilityRole="checkbox"
                accessibilityLabel="I agree to the Terms of Service"
                accessibilityState={{ checked: agreedToTerms }}
              >
                <View style={[styles.checkbox, agreedToTerms && styles.checkboxChecked]}>
                  {agreedToTerms && <Ionicons name="checkmark" size={14} color="white" />}
                </View>
                <Text style={styles.checkboxLabel}>
                  I have read and agree to the{' '}
                  <Text style={styles.privacyLink} onPress={() => setShowTermsModal(true)}>Terms of Service</Text>
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {error && (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle" size={16} color="#dc2626" />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          {/* Bug 1: "already has account" card */}
          {showAlreadyExists && mode === 'signup' && (
            <View style={styles.alreadyExistsCard}>
              <Text style={styles.alreadyExistsTitle}>You already have an account with this email.</Text>
              <TouchableOpacity
                style={styles.alreadyExistsBtn}
                onPress={() => {
                  setShowAlreadyExists(false);
                  setMode('signin');
                  setError(null);
                  setPassword('');
                  setConfirmPassword('');
                }}
                accessibilityRole="button"
                accessibilityLabel="Sign in instead"
              >
                <Text style={styles.alreadyExistsBtnText}>Sign in instead</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ marginTop: 10, alignSelf: 'center' }}
                onPress={() => {
                  setShowAlreadyExists(false);
                  setMode('signin');
                  setError(null);
                  setPassword('');
                  setConfirmPassword('');
                  handleStartReset();
                }}
                accessibilityRole="button"
                accessibilityLabel="Forgot your password?"
              >
                <Text style={{ fontSize: 13, fontFamily: fonts.semiBold, color: colors.maroon }}>
                  Forgot your password?
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {showUnconfirmedPrompt && mode === 'signin' && (
            <TouchableOpacity
              style={styles.unconfirmedBtn}
              onPress={() => {
                setShowOtp(true);
                setOtpCode('');
                setOtpError(null);
              }}
            >
              <Text style={styles.unconfirmedBtnText}>Enter 6-digit confirmation code →</Text>
            </TouchableOpacity>
          )}

          {/* Neutral Birth Year Picker Sheet */}
          <ShortSheet
            visible={showBirthYearModal}
            onClose={() => setShowBirthYearModal(false)}
            title="Select Birth Year"
            scrollableRef={birthYearScrollRef}
            maxContentHeight={420}
          >
            <Text style={{ fontSize: 12, fontFamily: fonts.regular, color: colors.textSecondary, marginBottom: 10 }}>
              Citadel is designed for students 13 and older
            </Text>
            <ScrollView ref={birthYearScrollRef} style={{ maxHeight: 300 }}>
              {BIRTH_YEAR_OPTIONS.map((year) => {
                const isSelected = birthYear === year;
                return (
                  <TouchableOpacity
                    key={year}
                    style={[styles.birthYearItem, isSelected && { backgroundColor: '#FAF2EC' }]}
                    onPress={() => handleSelectBirthYear(year)}
                    accessibilityRole="button"
                    accessibilityLabel={`Birth year ${year}`}
                  >
                    <Text style={[styles.birthYearItemText, isSelected && styles.birthYearItemTextSelected]}>
                      {year}
                    </Text>
                    {isSelected && <Ionicons name="checkmark" size={18} color={colors.maroon} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </ShortSheet>

          {/* Privacy Policy Modal */}
          <Modal
            visible={showPrivacyModal}
            animationType="slide"
            presentationStyle="pageSheet"
            onRequestClose={() => setShowPrivacyModal(false)}
          >
            <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
              <SheetHeader
                title={privacyDoc.title}
                cancelLabel="Close"
                onCancel={() => setShowPrivacyModal(false)}
                actionLabel="Agree"
                onAction={() => { setAgreedToPrivacy(true); setShowPrivacyModal(false); }}
              />
              <ScrollView style={styles.privacyModalScroll} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 40 }}>
                <Text style={styles.privacyModalDate}>{privacyDoc.lastUpdated}</Text>
                <Text style={styles.privacyModalBody}>{privacyDoc.intro}</Text>
                {privacyDoc.sections.map((section, idx) => (
                  <View key={idx}>
                    <Text style={styles.privacyModalSub}>{section.title}</Text>
                    {section.body && <Text style={styles.privacyModalBody}>{section.body}</Text>}
                    {section.bullets?.map((bullet, bIdx) => (
                      <Text key={bIdx} style={styles.bulletItem}>•  {bullet}</Text>
                    ))}
                    {section.footer && <Text style={styles.privacyModalBody}>{section.footer}</Text>}
                  </View>
                ))}
              </ScrollView>
              <View style={{ paddingHorizontal: 20, paddingBottom: 34, paddingTop: 12, backgroundColor: colors.bgSecondary }}>
                <TouchableOpacity
                  style={[styles.submitBtn, { marginTop: 0 }]}
                  onPress={() => { setAgreedToPrivacy(true); setShowPrivacyModal(false); }}
                  activeOpacity={0.88}
                >
                  <Ionicons name="checkmark-circle" size={18} color="white" />
                  <Text style={styles.submitText}>I Agree</Text>
                </TouchableOpacity>
              </View>
            </View>
          </Modal>

          {/* Terms & Conditions Modal */}
          <Modal
            visible={showTermsModal}
            animationType="slide"
            presentationStyle="pageSheet"
            onRequestClose={() => setShowTermsModal(false)}
          >
            <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
              <SheetHeader
                title={termsDoc.title}
                cancelLabel="Close"
                onCancel={() => setShowTermsModal(false)}
                actionLabel="Agree"
                onAction={() => { setAgreedToTerms(true); setShowTermsModal(false); }}
              />
              <ScrollView style={styles.privacyModalScroll} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 40 }}>
                <Text style={styles.privacyModalDate}>{termsDoc.lastUpdated}</Text>
                <Text style={styles.privacyModalBody}>{termsDoc.intro}</Text>
                {termsDoc.sections.map((section, idx) => (
                  <View key={idx}>
                    <Text style={styles.privacyModalSub}>{section.title}</Text>
                    {section.body && <Text style={styles.privacyModalBody}>{section.body}</Text>}
                    {section.bullets?.map((bullet, bIdx) => (
                      <Text key={bIdx} style={styles.bulletItem}>•  {bullet}</Text>
                    ))}
                    {section.footer && <Text style={styles.privacyModalBody}>{section.footer}</Text>}
                  </View>
                ))}
              </ScrollView>
              <View style={{ paddingHorizontal: 20, paddingBottom: 34, paddingTop: 12, backgroundColor: colors.bgSecondary }}>
                <TouchableOpacity
                  style={[styles.submitBtn, { marginTop: 0 }]}
                  onPress={() => { setAgreedToTerms(true); setShowTermsModal(false); }}
                  activeOpacity={0.88}
                >
                  <Ionicons name="checkmark-circle" size={18} color="white" />
                  <Text style={styles.submitText}>I Agree</Text>
                </TouchableOpacity>
              </View>
            </View>
          </Modal>

          <TouchableOpacity
            style={[styles.submitBtn, loading && styles.submitBtnLoading]}
            onPress={handleAuth}
            activeOpacity={0.88}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel={mode === 'signup' ? 'Create Account' : 'Sign In'}
            accessibilityState={{ disabled: loading }}
          >
            {loading ? (
              <ActivityIndicator size="small" color="white" />
            ) : (
              <>
                <Text style={styles.submitText}>{mode === 'signup' ? 'Create Account' : 'Sign In'}</Text>
                <Ionicons name="arrow-forward" size={18} color="white" />
              </>
            )}
          </TouchableOpacity>

          <View style={styles.socialDividerRow}>
            <View style={styles.socialDividerLine} />
            <Text style={styles.socialDividerText}>or</Text>
            <View style={styles.socialDividerLine} />
          </View>

          <View style={styles.socialButtonsContainer}>
            {Platform.OS === 'ios' && (
              <AppleSignInButton
                onBeforeSignIn={() => {
                  if (mode === 'signup') {
                    if (!birthYear || birthYear > MAX_ALLOWED_BIRTH_YEAR) {
                      Alert.alert('Birth Year Required', 'Please select your birth year before creating an account.');
                      setShowBirthYearModal(true);
                      return false;
                    }
                    if (!agreedToPrivacy || !agreedToTerms) {
                      Alert.alert('Agreements Required', 'Please agree to the Terms of Service and Privacy Policy before continuing.');
                      return false;
                    }
                  }
                  return true;
                }}
                onSuccess={() => onSignIn(profilePicture, undefined, false)}
              />
            )}
            <GoogleSignInButton
              style={Platform.OS === 'ios' ? { marginTop: 10 } : undefined}
              onBeforeSignIn={() => {
                if (mode === 'signup') {
                  if (!birthYear || birthYear > MAX_ALLOWED_BIRTH_YEAR) {
                    Alert.alert('Birth Year Required', 'Please select your birth year before creating an account.');
                    setShowBirthYearModal(true);
                    return false;
                  }
                  if (!agreedToPrivacy || !agreedToTerms) {
                    Alert.alert('Agreements Required', 'Please agree to the Terms of Service and Privacy Policy before continuing.');
                    return false;
                  }
                }
                return true;
              }}
              onSuccess={() => onSignIn(profilePicture, undefined, false)}
            />
          </View>

          {signInOnly && onGoToSignUp && (
            <TouchableOpacity style={{ alignItems: 'center', marginTop: 20, paddingVertical: 8 }} onPress={onGoToSignUp}>
              <Text style={{ fontSize: 13, fontFamily: fonts.regular, color: colors.textSecondary }}>
                Meant to sign up?{' '}
                <Text style={{ fontFamily: fonts.bold, color: colors.maroon }}>Create an account</Text>
              </Text>
            </TouchableOpacity>
          )}
            </>
          )}
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF8F2' },
  blobTop: {
    position: 'absolute',
    width: 250,
    height: 250,
    borderRadius: 125,
    backgroundColor: '#F8E0D0',
    top: -130,
    right: -60,
  },
  blobBottom: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: '#FBE8DC',
    bottom: -90,
    left: -30,
  },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 28, paddingTop: 56, paddingBottom: 40 },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 16,
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
    borderWidth: 2,
    borderColor: '#F0E0D0',
  },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 22 },
  logoImg: { width: 28, height: 28, borderRadius: 7 },
  logoText: { fontSize: 24, fontFamily: fonts.serif, color: '#730A0A', letterSpacing: -0.5 },
  toggleRow: {
    flexDirection: 'row',
    backgroundColor: '#F0E0D0',
    borderRadius: 18,
    padding: 4,
    marginBottom: 24,
  },
  toggleBtn: { flex: 1, paddingVertical: 12, borderRadius: 16, alignItems: 'center' },
  toggleActive: { backgroundColor: colors.maroon },
  toggleText: { fontSize: 14, fontFamily: fonts.bold, color: colors.textSecondary },
  toggleTextActive: { color: 'white' },
  h1: { fontSize: 30, fontFamily: fonts.bold, color: colors.textPrimary, marginBottom: 8, letterSpacing: -0.5 },
  subtitle: { fontSize: 14, color: colors.textSecondary, fontFamily: fonts.regular, marginBottom: 22 },
  photoCard: {
    backgroundColor: 'white',
    borderRadius: 28,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    padding: 20,
    marginBottom: 22,
  },
  photoTitle: { fontSize: 18, fontFamily: fonts.bold, color: colors.textPrimary, marginBottom: 4, letterSpacing: -0.3 },
  photoSubtitle: { fontSize: 13, color: colors.textSecondary, fontFamily: fonts.regular, marginBottom: 14 },
  avatarStage: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    minHeight: 130,
  },
  avatarPulse: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: `${colors.maroon}33`,
  },
  avatarWrap: {
    width: 104,
    height: 104,
    borderRadius: 52,
    borderWidth: 3,
    borderColor: `${colors.maroon}55`,
    backgroundColor: '#FFF5ED',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarEmpty: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
  avatar: { width: '100%', height: '100%' },
  photoActionBtn: {
    height: 48,
    borderRadius: 18,
    backgroundColor: colors.maroon,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  photoActionBtnText: { color: 'white', fontSize: 14, fontFamily: fonts.bold },
  photoRemoveBtn: {
    marginTop: 10,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: '#FFF5ED',
  },
  photoRemoveText: { fontSize: 12, color: colors.textSecondary, fontFamily: fonts.semiBold },
  field: { marginBottom: 14 },
  label: { fontSize: 12, fontFamily: fonts.bold, color: colors.textSecondary, marginBottom: 7 },
  input: {
    height: 54,
    paddingHorizontal: 18,
    backgroundColor: 'white',
    borderRadius: 18,
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
    borderWidth: 2,
    borderColor: '#F0E0D0',
  },
  inputError: {
    borderColor: '#dc2626',
    backgroundColor: '#fef2f2',
  },
  passwordWrap: { position: 'relative' },
  inputPassword: { paddingRight: 46 },
  eyeBtn: { position: 'absolute', right: 14, top: 16 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fef2f2',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  errorText: { flex: 1, fontSize: 13, fontFamily: fonts.medium, color: '#dc2626' },
  submitBtn: {
    height: 58,
    backgroundColor: colors.maroon,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    flexDirection: 'row',
    gap: 8,
    shadowColor: colors.maroon,
    shadowOpacity: 0.3,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
  },
  submitBtnLoading: {
    opacity: 0.8,
  },
  submitText: { fontSize: 16, fontFamily: fonts.bold, color: 'white' },

  // Consent checkboxes & birth year picker
  consentSection: { marginTop: 4, marginBottom: 6 },
  birthYearButton: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: 'white',
    borderWidth: 1.5,
    borderColor: '#E8D8CC',
    marginBottom: 8,
    gap: 10,
  },
  birthYearButtonSelected: {
    borderColor: colors.maroon,
    backgroundColor: '#FAF2EC',
  },
  birthYearButtonText: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textTertiary,
  },
  birthYearButtonTextSelected: {
    color: colors.maroon,
    fontFamily: fonts.bold,
  },
  birthYearItem: {
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderBottomWidth: 1,
    borderBottomColor: '#F0E0D0',
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
  },
  birthYearItemText: {
    fontSize: 16,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
  },
  birthYearItemTextSelected: {
    color: colors.maroon,
    fontFamily: fonts.bold,
  },
  checkboxRow: {
    flexDirection: 'row' as const,
    alignItems: 'flex-start' as const,
    gap: 12,
    paddingVertical: 10,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    backgroundColor: 'white',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginTop: 1,
  },
  checkboxChecked: {
    backgroundColor: colors.maroon,
    borderColor: colors.maroon,
  },
  checkboxLabel: {
    flex: 1,
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
    lineHeight: 20,
  },
  privacyLink: {
    color: colors.maroon,
    fontFamily: fonts.bold,
    textDecorationLine: 'underline' as const,
  },

  // Privacy Policy Modal
  privacyModalContainer: { flex: 1, backgroundColor: '#FFF8F2' },
  privacyModalHeader: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F0E0D0',
  },
  privacyModalTitle: { fontSize: 18, fontFamily: fonts.bold, color: colors.textPrimary },
  privacyModalClose: {
    width: 36, height: 36, borderRadius: 14,
    backgroundColor: 'white', borderWidth: 2, borderColor: '#F0E0D0',
    alignItems: 'center' as const, justifyContent: 'center' as const,
  },
  privacyModalScroll: { flex: 1 },
  privacyModalDate: {
    fontSize: 12, fontFamily: fonts.medium, color: colors.textTertiary,
    textAlign: 'center' as const, marginTop: 16, marginBottom: 12,
  },
  privacyModalSub: {
    fontSize: 15, fontFamily: fonts.bold, color: colors.textPrimary,
    marginTop: 18, marginBottom: 6,
  },
  privacyModalBody: {
    fontSize: 13, fontFamily: fonts.regular, color: colors.textSecondary,
    lineHeight: 21, marginBottom: 4,
  },
  bulletItem: {
    fontSize: 13, fontFamily: fonts.regular, color: colors.textSecondary,
    lineHeight: 21, paddingLeft: 12, marginBottom: 4,
  },

  // OTP Verification Styles
  otpHeaderCard: {
    marginBottom: 6,
  },
  otpIconBadge: {
    width: 60,
    height: 60,
    borderRadius: 20,
    backgroundColor: '#FFF0E5',
    borderWidth: 2,
    borderColor: '#F0D8C8',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  otpCard: {
    backgroundColor: 'white',
    borderRadius: 28,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    padding: 22,
    marginTop: 8,
    marginBottom: 20,
  },
  otpInstructions: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginBottom: 18,
    lineHeight: 19,
  },
  otpInputContainer: {
    position: 'relative',
    marginBottom: 18,
  },
  otpBoxesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  otpBox: {
    flex: 1,
    height: 56,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    backgroundColor: '#FFFBF7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpBoxFilled: {
    borderColor: colors.maroon,
    backgroundColor: 'white',
  },
  otpBoxActive: {
    borderColor: colors.maroon,
    backgroundColor: '#FFF5ED',
    borderWidth: 2.5,
  },
  otpBoxError: {
    borderColor: '#dc2626',
    backgroundColor: '#fef2f2',
  },
  otpBoxText: {
    fontSize: 22,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
  },
  otpHiddenInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.01,
    fontSize: 1,
    color: 'transparent',
  },
  unconfirmedBtn: {
    marginTop: 8,
    marginBottom: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#FFF0E5',
    borderWidth: 1.5,
    borderColor: '#F0D8C8',
    alignItems: 'center',
  },
  unconfirmedBtnText: {
    fontSize: 13,
    fontFamily: fonts.bold,
    color: colors.maroon,
  },
  socialDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 18,
    gap: 12,
  },
  socialDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E8D5C4',
  },
  socialDividerText: {
    fontSize: 12,
    fontFamily: fonts.semiBold,
    color: colors.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  socialButtonsContainer: {
    width: '100%',
  },
  // Bug 1: Already exists card
  alreadyExistsCard: {
    marginTop: 8,
    marginBottom: 10,
    padding: 18,
    backgroundColor: '#FFF5ED',
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#F0D8C8',
  },
  alreadyExistsTitle: {
    fontSize: 14,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
    marginBottom: 14,
    lineHeight: 20,
  },
  alreadyExistsBtn: {
    backgroundColor: colors.maroon,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center' as const,
  },
  alreadyExistsBtnText: {
    fontSize: 14,
    fontFamily: fonts.bold,
    color: 'white',
  },
});
