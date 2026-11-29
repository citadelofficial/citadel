import React, { useEffect, useRef, useState } from 'react';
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
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { colors, fonts } from '../theme';
import { supabase } from '../lib/supabase';
import { containsObjectionableContent } from '../lib/contentFilter';
import { AppleSignInButton } from '../components/AppleSignInButton';
import { GoogleSignInButton } from '../components/GoogleSignInButton';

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
}

export function SignInScreen({ onSignIn, onBack, onBeforeSignUp, onGoToSignUp, signInOnly, userName, userUsername, userGrade, userSchool, userSchools }: Props) {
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
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);

  // OTP Verification state
  const [showOtp, setShowOtp] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendLoading, setResendLoading] = useState(false);
  const [showUnconfirmedPrompt, setShowUnconfirmedPrompt] = useState(false);
  const otpInputRef = useRef<any>(null);

  // H-1: Login rate limiting — brute-force protection
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState(0);

  // H-2: Forgot password flow
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [forgotPasswordLoading, setForgotPasswordLoading] = useState(false);
  const [forgotPasswordMessage, setForgotPasswordMessage] = useState<string | null>(null);
  const [forgotPasswordCooldown, setForgotPasswordCooldown] = useState(0);

  // H-3: OTP attempt limiting
  const [otpAttempts, setOtpAttempts] = useState(0);

  const introOpacity = useRef(new Animated.Value(0)).current;
  const introTranslate = useRef(new Animated.Value(18)).current;
  const avatarPulse = useRef(new Animated.Value(0)).current;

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
  }, [mode, showOtp, introOpacity, introTranslate]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  // H-2: Forgot password cooldown timer
  useEffect(() => {
    if (forgotPasswordCooldown <= 0) return;
    const interval = setInterval(() => {
      setForgotPasswordCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [forgotPasswordCooldown]);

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

        if (signUpError) {
          setError(signUpError.message);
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
    const cleaned = text.replace(/[^0-9]/g, '').slice(0, 6);
    setOtpCode(cleaned);
    setOtpError(null);
    if (cleaned.length === 6) {
      verifyOtpCode(cleaned);
    }
  };

  const verifyOtpCode = async (codeToVerify: string) => {
    if (otpLoading) return;
    // H-3: Block after too many failed OTP attempts
    if (otpAttempts >= 5) {
      setOtpError('Too many failed attempts. Please request a new code.');
      return;
    }
    setOtpLoading(true);
    setOtpError(null);
    try {
      let { data, error: verifyError } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: codeToVerify.trim(),
        type: 'email',
      });

      if (verifyError && verifyError.message?.toLowerCase().includes('type')) {
        const fallback = await supabase.auth.verifyOtp({
          email: email.trim(),
          token: codeToVerify.trim(),
          type: 'signup' as any,
        });
        data = fallback.data;
        verifyError = fallback.error;
      }

      if (verifyError) {
        setOtpAttempts(prev => prev + 1); // H-3: Track failed OTP attempts
        setOtpError(verifyError.message || 'Invalid or expired code. Please try again.');
        setOtpLoading(false);
        return;
      }

      // Successful verification! onAuthStateChange will trigger in App.tsx
      onSignIn(profilePicture, displayName.trim() || undefined, true);
    } catch (err: any) {
      setOtpError(err?.message || 'Verification failed. Please try again.');
    } finally {
      setOtpLoading(false);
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

  // H-2: Forgot password handler with cooldown
  const handleForgotPassword = async () => {
    if (forgotPasswordCooldown > 0 || forgotPasswordLoading) return;
    const resetEmail = email.trim();
    if (!resetEmail) {
      setForgotPasswordMessage('Please enter your email address above first.');
      return;
    }
    setForgotPasswordLoading(true);
    setForgotPasswordMessage(null);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(resetEmail);
      if (resetError) {
        setForgotPasswordMessage(resetError.message);
      } else {
        setForgotPasswordMessage('Password reset link sent! Check your email.');
        setForgotPasswordCooldown(60);
      }
    } catch (err: any) {
      setForgotPasswordMessage(err?.message || 'Failed to send reset email.');
    } finally {
      setForgotPasswordLoading(false);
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
        <TouchableOpacity onPress={showOtp ? () => setShowOtp(false) : onBack} style={styles.backBtn} accessibilityRole="button" accessibilityLabel={showOtp ? 'Go back to sign in form' : 'Go back'}>
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>

        <View style={styles.logoRow}>
          <Image source={require('../../assets/citadel-logo.png')} style={styles.logoImg} />
          <Text style={styles.logoText}>Citadel</Text>
        </View>

        {!signInOnly && !showOtp && (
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
          {showOtp ? (
            <View>
              <View style={styles.otpHeaderCard}>
                <View style={styles.otpIconBadge}>
                  <Ionicons name="mail-unread" size={30} color={colors.maroon} />
                </View>
                <Text style={styles.h1}>Check your email</Text>
                <Text style={styles.subtitle}>
                  We sent a 6-digit confirmation code to{'\n'}
                  <Text style={{ fontFamily: fonts.bold, color: colors.textPrimary }}>{email.trim()}</Text>
                </Text>
              </View>

              <View style={styles.otpCard}>
                <Text style={styles.otpInstructions}>
                  Enter the 6-digit code to verify your email and finish creating your account.
                </Text>

                <View style={styles.otpInputContainer}>
                  <View style={styles.otpBoxesRow}>
                    {[0, 1, 2, 3, 4, 5].map((index) => {
                      const char = otpCode[index] || '';
                      const isCurrent = otpCode.length === index;
                      return (
                        <View
                          key={index}
                          style={[
                            styles.otpBox,
                            char ? styles.otpBoxFilled : null,
                            isCurrent ? styles.otpBoxActive : null,
                          ]}
                        >
                          <Text style={styles.otpBoxText}>{char}</Text>
                        </View>
                      );
                    })}
                  </View>

                  <TextInput
                    ref={otpInputRef}
                    style={styles.otpHiddenInput}
                    value={otpCode}
                    onChangeText={handleOtpChange}
                    keyboardType="number-pad"
                    maxLength={6}
                    textContentType="oneTimeCode"
                    autoFocus={true}
                    accessibilityLabel="Enter 6-digit verification code"
                    accessibilityHint="Type the code sent to your email"
                  />
                </View>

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

                  <TouchableOpacity
                    onPress={() => { setShowOtp(false); setOtpError(null); }}
                    style={{ marginTop: 6, paddingVertical: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Change email address"
                  >
                    <Text style={{ fontSize: 13, fontFamily: fonts.semiBold, color: colors.maroon }}>
                      Change email address
                    </Text>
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
              <TouchableOpacity onPress={() => { setShowForgotPassword(!showForgotPassword); setForgotPasswordMessage(null); }}>
                <Text style={{ color: colors.maroon, fontSize: 13, fontFamily: fonts.medium, textAlign: 'right' }}>
                  Forgot Password?
                </Text>
              </TouchableOpacity>
              {showForgotPassword && (
                <View style={{ marginTop: 10, padding: 14, backgroundColor: colors.bgSecondary, borderRadius: 12, borderWidth: 1, borderColor: colors.warmBorder }}>
                  <Text style={{ color: colors.textSecondary, fontSize: 13, fontFamily: fonts.regular, marginBottom: 10 }}>
                    We'll send a reset link to: {email.trim() || '(enter your email above)'}
                  </Text>
                  <TouchableOpacity
                    onPress={handleForgotPassword}
                    disabled={forgotPasswordLoading || forgotPasswordCooldown > 0}
                    style={{
                      backgroundColor: forgotPasswordCooldown > 0 ? colors.warmBorder : colors.maroon,
                      paddingVertical: 10,
                      borderRadius: 10,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ color: '#fff', fontFamily: fonts.semiBold, fontSize: 14 }}>
                      {forgotPasswordLoading ? 'Sending...' : forgotPasswordCooldown > 0 ? `Resend in ${forgotPasswordCooldown}s` : 'Send Reset Link'}
                    </Text>
                  </TouchableOpacity>
                  {forgotPasswordMessage && (
                    <Text style={{ color: forgotPasswordMessage.includes('sent') ? '#4CAF50' : '#dc2626', fontSize: 12, fontFamily: fonts.regular, marginTop: 8, textAlign: 'center' }}>
                      {forgotPasswordMessage}
                    </Text>
                  )}
                </View>
              )}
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

          {/* Neutral Birth Year Picker Modal */}
          <Modal visible={showBirthYearModal} animationType="slide" presentationStyle="pageSheet">
            <View style={styles.privacyModalContainer}>
              <View style={styles.privacyModalHeader}>
                <View>
                  <Text style={styles.privacyModalTitle}>Select Birth Year</Text>
                  <Text style={{ fontSize: 12, fontFamily: fonts.regular, color: colors.textSecondary, marginTop: 2 }}>
                    Citadel is designed for students 13 and older
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setShowBirthYearModal(false)} style={styles.privacyModalClose}>
                  <Ionicons name="close" size={22} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>
              <ScrollView style={{ flex: 1 }}>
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
            </View>
          </Modal>

          {/* Privacy Policy Modal */}
          <Modal visible={showPrivacyModal} animationType="slide" presentationStyle="pageSheet">
            <View style={styles.privacyModalContainer}>
              <View style={styles.privacyModalHeader}>
                <Text style={styles.privacyModalTitle}>Privacy Policy</Text>
                <TouchableOpacity onPress={() => setShowPrivacyModal(false)} style={styles.privacyModalClose}>
                  <Ionicons name="close" size={22} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>
              <ScrollView style={styles.privacyModalScroll} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>
                <Text style={styles.privacyModalDate}>Last updated November 29, 2026</Text>
                <Text style={styles.privacyModalBody}>
                  Citadel helps students capture, combine, and study their class notes together. This policy covers the Citadel iOS app and mycitadel.us (together, "Citadel"). It explains what we collect, why, and the choices you have. Citadel is run by a small student team. You can reach us at my.citadel.official@gmail.com.
                </Text>
                <Text style={styles.privacyModalSub}>What We Collect</Text>
                <Text style={styles.privacyModalBody}>
                  • Account info: your name, email, username, grade, school, and profile photo.{'\n'}
                  • Your content: notes you write or capture, photos, messages, friends, and study sessions.{'\n'}
                  • Technical data: basic device and connection details necessary to operate the service.
                </Text>
                <Text style={styles.privacyModalSub}>How We Use It</Text>
                <Text style={styles.privacyModalBody}>
                  We use your information to run Citadel. That means syncing and backing up your content, powering search and AI features, keeping accounts secure, answering support requests, and improving the app. We never sell your personal information, and we don't use your notes for advertising.
                </Text>
                <Text style={styles.privacyModalSub}>Your Notes and Uploads</Text>
                <Text style={styles.privacyModalBody}>
                  Your content is private to you and the classmates or friends you choose to share it with. It is encrypted in transit and at rest in private cloud storage. You can delete any note or upload at any time.
                </Text>
                <Text style={styles.privacyModalSub}>AI Features</Text>
                <Text style={styles.privacyModalBody}>
                  Citadel uses Google Gemini as its AI provider for processing scans, merging study notes, generating quizzes, and organizing class materials. Content sent for AI processing is used solely to generate your requested study results and is not used to train models. AI output can be imperfect, so always review it before relying on it for exams.
                </Text>
                <Text style={styles.privacyModalSub}>Who We Share With</Text>
                <Text style={styles.privacyModalBody}>
                  We share data only with the service providers that run Citadel: Supabase (database, storage, auth), Google Gemini (AI note processing), and Expo (app delivery). Each provider processes data strictly to provide their respective service. We may also disclose information if required by law or to protect user safety.
                </Text>
                <Text style={styles.privacyModalSub}>Students and Children</Text>
                <Text style={styles.privacyModalBody}>
                  Citadel is for students 13 and older. If you're under 18, use Citadel with a parent or guardian's permission. We don't knowingly collect data from children under 13. If we learn we have, we delete it immediately. Parents can contact us at any time to review or delete their child's data.
                </Text>
                <Text style={styles.privacyModalSub}>Keeping and Deleting Data</Text>
                <Text style={styles.privacyModalBody}>
                  We keep your content while your account is active. You can delete your account at any time in the app under Settings. When you do, we immediately and permanently remove your data, files, and account.
                </Text>
                <Text style={styles.privacyModalSub}>Your Rights</Text>
                <Text style={styles.privacyModalBody}>
                  You can access, correct, export, or delete your information, and you can withdraw any consent you've given. To make a request, email my.citadel.official@gmail.com.
                </Text>
                <Text style={styles.privacyModalSub}>Security</Text>
                <Text style={styles.privacyModalBody}>
                  We use industry-standard technical and organizational safeguards to protect your information.
                </Text>
                <Text style={styles.privacyModalSub}>Contact</Text>
                <Text style={styles.privacyModalBody}>
                  my.citadel.official@gmail.com
                </Text>
              </ScrollView>
              <View style={{ paddingHorizontal: 20, paddingBottom: 34, paddingTop: 12, backgroundColor: '#FFF8F2' }}>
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
          <Modal visible={showTermsModal} animationType="slide" presentationStyle="pageSheet">
            <View style={styles.privacyModalContainer}>
              <View style={styles.privacyModalHeader}>
                <Text style={styles.privacyModalTitle}>Terms of Service</Text>
                <TouchableOpacity onPress={() => setShowTermsModal(false)} style={styles.privacyModalClose}>
                  <Ionicons name="close" size={22} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>
              <ScrollView style={styles.privacyModalScroll} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>
                <Text style={styles.privacyModalDate}>Last updated November 29, 2026</Text>
                <Text style={styles.privacyModalBody}>
                  These Terms cover your use of the Citadel iOS app and mycitadel.us (together, "Citadel"). By creating an account or using Citadel, you agree to them and to our Privacy Policy.
                </Text>
                <Text style={styles.privacyModalSub}>Zero Tolerance for Objectionable Content</Text>
                <Text style={styles.privacyModalBody}>
                  Citadel has zero tolerance for objectionable content or abusive users. We review reports within 24 hours and remove violating content and accounts.
                </Text>
                <Text style={styles.privacyModalSub}>Who Can Use Citadel</Text>
                <Text style={styles.privacyModalBody}>
                  You must be at least 13 years of age. If you're under 18, a parent or guardian must agree to these Terms for you. Keep your account details accurate and your login secure. You're responsible for activity on your account.
                </Text>
                <Text style={styles.privacyModalSub}>Your Content</Text>
                <Text style={styles.privacyModalBody}>
                  You own the notes and files you add. You give Citadel a limited license to store, process, and display that content only to run the service for you and for the classmates you share it with. Only upload material you have the right to share.
                </Text>
                <Text style={styles.privacyModalSub}>Acceptable Use</Text>
                <Text style={styles.privacyModalBody}>
                  Don't use Citadel to:{'\n'}
                  • Cheat or break your school's academic integrity rules{'\n'}
                  • Upload illegal, harassing, hateful, sexual, or violent content{'\n'}
                  • Share other people's personal information without their consent{'\n'}
                  • Spam, spread malware, or try to hack, disrupt, or reverse engineer Citadel
                </Text>
                <Text style={styles.privacyModalBody}>
                  You can report content or users directly in the app or by emailing my.citadel.official@gmail.com. We review reports within 24 hours and will remove content or suspend accounts that break these rules.
                </Text>
                <Text style={styles.privacyModalSub}>AI Features</Text>
                <Text style={styles.privacyModalBody}>
                  AI-generated study guides, summaries, and quizzes are powered by Google Gemini. AI output can be inaccurate or incomplete. Check them before relying on them for coursework.
                </Text>
                <Text style={styles.privacyModalSub}>College Board Disclaimer</Text>
                <Text style={styles.privacyModalBody}>
                  AP and SAT are trademarks of the College Board, which is not affiliated with and does not endorse Citadel.
                </Text>
                <Text style={styles.privacyModalSub}>Third-Party Services</Text>
                <Text style={styles.privacyModalBody}>
                  Citadel relies on third-party infrastructure including Supabase and Google Gemini.
                </Text>
                <Text style={styles.privacyModalSub}>Ending Your Account</Text>
                <Text style={styles.privacyModalBody}>
                  You can delete your account at any time in Settings. Deleting your account permanently erases your personal data, files, and login.
                </Text>
                <Text style={styles.privacyModalSub}>Contact</Text>
                <Text style={styles.privacyModalBody}>
                  my.citadel.official@gmail.com
                </Text>
              </ScrollView>
              <View style={{ paddingHorizontal: 20, paddingBottom: 34, paddingTop: 12, backgroundColor: '#FFF8F2' }}>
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
});
