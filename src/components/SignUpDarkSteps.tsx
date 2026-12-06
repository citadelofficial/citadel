import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';
import StudentIdCard from './StudentIdCard';
import {
  ONBOARDING_DARK,
  OnboardingDarkHeader,
  OnboardingPrimaryButton,
  useKeyboardTransition,
} from './OnboardingChrome';
import { AppleSignInButton } from './AppleSignInButton';
import { GoogleSignInButton } from './GoogleSignInButton';
import { DEFAULT_AVATAR_COLOR } from '../lib/pickAvatar';
import { fonts } from '../theme';
import { select as hapticSelect } from '../utils/haptics';

export type SignUpSubStep = 'terms' | 'account' | 'verify';

interface Props {
  subStep: SignUpSubStep;
  userName: string;
  userUsername: string;
  userGrade: string;
  userSchool: string;
  profilePicture: string | null;
  avatarColor?: string;
  agreedToTerms: boolean;
  agreedToPrivacy: boolean;
  onToggleLegalAgreed: () => void;
  birthYear: number | null;
  onOpenBirthYearPicker: () => void;
  onOpenTermsModal: () => void;
  onOpenPrivacyModal: () => void;
  aiOptIn: boolean;
  onChangeAiOptIn: (val: boolean) => void;
  onContinueFromTerms: () => void;
  email: string;
  onChangeEmail: (v: string) => void;
  password: string;
  onChangePassword: (v: string) => void;
  showPassword: boolean;
  onToggleShowPassword: () => void;
  loading: boolean;
  error: string | null;
  showAlreadyExists: boolean;
  onSwitchToSignIn: () => void;
  onAlreadyExistsForgotPassword: () => void;
  onSubmitAccount: () => void;
  onBeforeSocialAuth: () => boolean;
  onSocialSuccess: () => void;
  onSocialCancel?: () => void;
  onSocialError: (msg: string) => void;
  otpCode: string;
  onChangeOtpCode: (v: string) => void;
  otpInputRef: React.RefObject<any>;
  otpLoading: boolean;
  otpError: string | null;
  otpShake: Animated.Value;
  resendCooldown: number;
  resendLoading: boolean;
  onVerifyOtp: () => void;
  onResendOtp: () => void;
  onBack: () => void;
}

export default function SignUpDarkSteps({
  subStep,
  userName,
  userUsername,
  userGrade,
  userSchool,
  profilePicture,
  avatarColor = DEFAULT_AVATAR_COLOR,
  agreedToTerms,
  agreedToPrivacy,
  onToggleLegalAgreed,
  birthYear,
  onOpenBirthYearPicker,
  onOpenTermsModal,
  onOpenPrivacyModal,
  aiOptIn,
  onChangeAiOptIn,
  onContinueFromTerms,
  email,
  onChangeEmail,
  password,
  onChangePassword,
  showPassword,
  onToggleShowPassword,
  loading,
  error,
  showAlreadyExists,
  onSwitchToSignIn,
  onAlreadyExistsForgotPassword,
  onSubmitAccount,
  onBeforeSocialAuth,
  onSocialSuccess,
  onSocialCancel,
  onSocialError,
  otpCode,
  onChangeOtpCode,
  otpInputRef,
  otpLoading,
  otpError,
  otpShake,
  resendCooldown,
  resendLoading,
  onVerifyOtp,
  onResendOtp,
  onBack,
}: Props) {
  const [focusedField, setFocusedField] = useState<'email' | 'password' | null>(null);
  const [otpFocused, setOtpFocused] = useState(false);
  const passwordInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const { keyboardVisible, keyboardDuration, progress } = useKeyboardTransition(250);

  const currentSegment = subStep === 'terms' ? 6 : subStep === 'account' ? 7 : 8;
  const legalComplete = agreedToTerms && agreedToPrivacy && birthYear !== null;

  const isTypingStep = subStep === 'account' || subStep === 'verify';
  const cardScale = isTypingStep && keyboardVisible ? 0.56 : 0.72;

  // Minimum 24pt between blocks even while typing
  const cardToTitleGap = isTypingStep
    ? progress.interpolate({ inputRange: [0, 1], outputRange: [40, 24] })
    : 40;
  const subtitleToFieldGap = isTypingStep
    ? progress.interpolate({ inputRange: [0, 1], outputRange: [40, 24] })
    : 40;
  const titleFontSize = isTypingStep
    ? progress.interpolate({ inputRange: [0, 1], outputRange: [44, 36] })
    : 44;
  const titleLineHeight = isTypingStep
    ? progress.interpolate({ inputRange: [0, 1], outputRange: [48, 40] })
    : 48;

  // Password strength rules: 8+ chars + 1 number required; symbol + length/case bonus optional
  const hasLength = password.length >= 8;
  const hasNumber = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);
  const hasMixedOrLong =
    password.length >= 12 || (/[a-z]/.test(password) && /[A-Z]/.test(password));

  let strengthScore = 0;
  if (hasLength) strengthScore += 1;
  if (hasNumber) strengthScore += 1;
  if (hasMixedOrLong && (hasLength || hasNumber)) strengthScore += 1;
  if (hasSymbol && hasLength) strengthScore += 1;

  const strengthMeta =
    password.length === 0
      ? { label: '', color: ONBOARDING_DARK.subtle }
      : strengthScore <= 1
        ? { label: 'Weak', color: ONBOARDING_DARK.red }
        : strengthScore === 2
          ? { label: 'Okay', color: '#F1C27D' }
          : strengthScore === 3
            ? { label: 'Good', color: '#B9D3C2' }
            : { label: 'Strong', color: ONBOARDING_DARK.green };

  const canCreateAccount =
    email.trim().includes('@') && hasLength && hasNumber && !loading;

  const paddedCooldown = `0:${String(Math.max(0, resendCooldown)).padStart(2, '0')}`;

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <OnboardingDarkHeader
        currentSegment={currentSegment}
        totalSegments={8}
        onBack={onBack}
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
        >
          <Animated.View style={[styles.cardStage, { marginTop: 24, marginBottom: cardToTitleGap }]}>
            <StudentIdCard
              compact
              scale={cardScale}
              scaleDurationMs={keyboardDuration}
              name={userName}
              username={userUsername}
              grade={userGrade}
              school={userSchool}
              photoUri={profilePicture}
              avatarColor={avatarColor}
              liveStepKey={`signup:${subStep}`}
            />
          </Animated.View>

          {subStep === 'terms' && (
            <View>
              <Text style={[styles.promptTitle, { fontSize: 44, lineHeight: 48 }]}>
                One quick thing.
              </Text>
              <Text style={styles.promptSubtitle}>
                Review our policies and confirm your age before we create your account.
              </Text>

              <View style={{ marginTop: 40, gap: 24 }}>
                <View style={styles.groupedCard}>
                  <View style={styles.legalRow}>
                    <TouchableOpacity
                      onPress={() => {
                        hapticSelect();
                        onToggleLegalAgreed();
                      }}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: agreedToTerms && agreedToPrivacy }}
                      accessibilityLabel="Accept Terms of Service and Privacy Policy"
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      style={[
                        styles.checkboxBox,
                        agreedToTerms && agreedToPrivacy && styles.checkboxBoxChecked,
                      ]}
                    >
                      {agreedToTerms && agreedToPrivacy &&
                        (Platform.OS === 'ios' ? (
                          <SymbolView name="checkmark" size={14} weight="bold" tintColor={ONBOARDING_DARK.ink} />
                        ) : (
                          <Text style={{ color: ONBOARDING_DARK.ink, fontSize: 13 }}>✓</Text>
                        ))}
                    </TouchableOpacity>

                    <View style={styles.legalTextWrap}>
                      <Text style={styles.legalCopy}>
                        I agree to Citadel's{' '}
                        <Text
                          onPress={onOpenTermsModal}
                          accessibilityRole="link"
                          style={styles.legalLink}
                        >
                          Terms of Service
                        </Text>{' '}
                        and{' '}
                        <Text
                          onPress={onOpenPrivacyModal}
                          accessibilityRole="link"
                          style={styles.legalLink}
                        >
                          Privacy Policy
                        </Text>
                        .
                      </Text>
                    </View>
                  </View>

                  <View style={styles.rowDivider} />

                  <TouchableOpacity
                    onPress={onOpenBirthYearPicker}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={birthYear ? `Birth year ${birthYear}` : 'Select birth year'}
                    style={styles.birthYearRow}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.birthYearLabel}>Birth year</Text>
                      <Text style={styles.birthYearSubLabel}>Must be 13 or older</Text>
                    </View>
                    <View style={styles.birthYearValuePill}>
                      <Text
                        style={[
                          styles.birthYearValueText,
                          birthYear ? { color: ONBOARDING_DARK.ink } : null,
                        ]}
                      >
                        {birthYear ? String(birthYear) : 'Select'}
                      </Text>
                      {Platform.OS === 'ios' && (
                        <SymbolView name="chevron.down" size={13} weight="semibold" tintColor={ONBOARDING_DARK.muted} />
                      )}
                    </View>
                  </TouchableOpacity>
                </View>

                <View style={styles.aiCard}>
                  <View style={styles.aiTextCol}>
                    <Text style={styles.optionalTag}>OPTIONAL</Text>
                    <Text style={styles.aiTitle}>Ask your notes</Text>
                    <Text style={styles.aiBody}>
                      Use Gemini AI to summarize notes, generate practice quizzes, and scan your class schedule.
                    </Text>
                  </View>
                  <Switch
                    value={aiOptIn}
                    onValueChange={(val) => {
                      hapticSelect();
                      onChangeAiOptIn(val);
                    }}
                    trackColor={{ false: '#3A3535', true: ONBOARDING_DARK.maroonAccent }}
                    thumbColor={ONBOARDING_DARK.ink}
                    accessibilityLabel="Enable Ask your notes AI features"
                  />
                </View>
              </View>
            </View>
          )}

          {subStep === 'account' && (
            <View>
              <Animated.Text style={[styles.promptTitle, { fontSize: titleFontSize, lineHeight: titleLineHeight }]}>
                Save your ID.
              </Animated.Text>
              <Text style={styles.promptSubtitle}>Choose how you'll sign in to Citadel.</Text>

              <Animated.View style={{ marginTop: subtitleToFieldGap, gap: 24 }}>
                <View style={styles.socialButtonsStack}>
                  <AppleSignInButton
                    buttonStyle="white"
                    cornerRadius={30}
                    height={60}
                    onBeforeSignIn={onBeforeSocialAuth}
                    onSuccess={onSocialSuccess}
                    onCancel={onSocialCancel}
                    onError={(e) => onSocialError(e?.message || 'Apple sign up failed')}
                  />
                  <GoogleSignInButton
                    variant="dark"
                    style={{ height: 58, borderRadius: 29 }}
                    onBeforeSignIn={onBeforeSocialAuth}
                    onSuccess={onSocialSuccess}
                    onCancel={onSocialCancel}
                    onError={(e) => onSocialError(e?.message || 'Google sign up failed')}
                  />
                </View>

                <View style={styles.orDividerRow}>
                  <View style={styles.orLine} />
                  <Text style={styles.orText}>OR</Text>
                  <View style={styles.orLine} />
                </View>

                <View
                  style={[
                    styles.inputShell,
                    focusedField === 'email' && styles.inputShellFocused,
                  ]}
                >
                  <TextInput
                    style={styles.textInput}
                    value={email}
                    onChangeText={onChangeEmail}
                    placeholder="Email address"
                    placeholderTextColor={ONBOARDING_DARK.subtle}
                    selectionColor={ONBOARDING_DARK.ink}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    textContentType="emailAddress"
                    returnKeyType="next"
                    onFocus={() => setFocusedField('email')}
                    onBlur={() => setFocusedField((prev) => (prev === 'email' ? null : prev))}
                    onSubmitEditing={() => passwordInputRef.current?.focus()}
                    accessibilityLabel="Email address"
                  />
                </View>

                <View
                  style={[
                    styles.inputShell,
                    styles.passwordShell,
                    focusedField === 'password' && styles.inputShellFocused,
                  ]}
                >
                  <TextInput
                    ref={passwordInputRef}
                    style={[styles.textInput, { flex: 1 }]}
                    value={password}
                    onChangeText={onChangePassword}
                    placeholder="Create a password"
                    placeholderTextColor={ONBOARDING_DARK.subtle}
                    selectionColor={ONBOARDING_DARK.ink}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    textContentType="newPassword"
                    returnKeyType="done"
                    onFocus={() => setFocusedField('password')}
                    onBlur={() => setFocusedField((prev) => (prev === 'password' ? null : prev))}
                    onSubmitEditing={() => {
                      if (canCreateAccount) onSubmitAccount();
                    }}
                    accessibilityLabel="Password"
                  />
                  <TouchableOpacity
                    onPress={onToggleShowPassword}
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
                      <Text style={{ color: ONBOARDING_DARK.muted, fontSize: 13 }}>
                        {showPassword ? 'Hide' : 'Show'}
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>

                <View style={styles.strengthContainer}>
                  <View style={styles.strengthHeaderRow}>
                    <View style={styles.strengthBarsRow}>
                      {[1, 2, 3, 4].map((seg) => (
                        <View
                          key={seg}
                          style={[
                            styles.strengthSegment,
                            seg <= strengthScore && { backgroundColor: strengthMeta.color },
                          ]}
                        />
                      ))}
                    </View>
                    {strengthMeta.label ? (
                      <Text style={[styles.strengthLabel, { color: strengthMeta.color }]}>
                        {strengthMeta.label}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.checklistWrap}>
                    <ChecklistItem met={hasLength} label="At least 8 characters" />
                    <ChecklistItem met={hasNumber} label="At least 1 number" />
                    <ChecklistItem met={hasSymbol} label="A symbol (optional)" optional />
                  </View>
                </View>

                {error ? <Text style={styles.errorBanner}>{error}</Text> : null}

                {showAlreadyExists && (
                  <View style={styles.alreadyExistsCard}>
                    <Text style={styles.alreadyExistsTitle}>
                      You already have an account with this email.
                    </Text>
                    <TouchableOpacity
                      onPress={onSwitchToSignIn}
                      style={styles.alreadyExistsBtn}
                      accessibilityRole="button"
                      accessibilityLabel="Sign in instead"
                    >
                      <Text style={styles.alreadyExistsBtnText}>Sign in instead</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={onAlreadyExistsForgotPassword}
                      style={styles.alreadyExistsForgotBtn}
                      accessibilityRole="button"
                      accessibilityLabel="Forgot your password?"
                    >
                      <Text style={styles.alreadyExistsForgotText}>Forgot your password?</Text>
                    </TouchableOpacity>
                  </View>
                )}

                <TouchableOpacity
                  onPress={onSwitchToSignIn}
                  style={styles.switchSignInBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Already have an account? Sign In"
                >
                  <Text style={styles.switchSignInText}>
                    Already have an account? <Text style={styles.switchSignInAccent}>Sign In</Text>
                  </Text>
                </TouchableOpacity>
              </Animated.View>
            </View>
          )}

          {subStep === 'verify' && (
            <View>
              <Animated.Text style={[styles.promptTitle, { fontSize: titleFontSize, lineHeight: titleLineHeight }]}>
                Check your inbox.
              </Animated.Text>
              <Text style={styles.promptSubtitle}>
                We sent a 6-digit code to <Text style={styles.emailHighlight}>{email.trim()}</Text>
              </Text>

              <Animated.View style={{ marginTop: subtitleToFieldGap, gap: 24 }}>
                <Animated.View style={{ transform: [{ translateX: otpShake }] }}>
                  <Pressable
                    onPress={() => otpInputRef.current?.focus()}
                    accessible={false}
                    style={styles.otpPressable}
                  >
                    <View style={styles.otpBoxesRow}>
                      {Array.from({ length: 6 }).map((_, idx) => {
                        const char = otpCode[idx] || '';
                        const isActive = otpFocused && idx === Math.min(otpCode.length, 5) && otpCode.length < 6;
                        return (
                          <View
                            key={idx}
                            style={[
                              styles.otpDigitBox,
                              char !== '' && styles.otpDigitBoxFilled,
                              isActive && styles.otpDigitBoxActive,
                              otpError ? styles.otpDigitBoxError : null,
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
                      ref={otpInputRef}
                      value={otpCode}
                      onChangeText={onChangeOtpCode}
                      keyboardType="number-pad"
                      textContentType="oneTimeCode"
                      autoComplete="sms-otp"
                      maxLength={6}
                      onFocus={() => setOtpFocused(true)}
                      onBlur={() => setOtpFocused(false)}
                      style={styles.otpHiddenInput}
                      accessibilityLabel="6-digit verification code"
                    />
                  </Pressable>
                </Animated.View>

                {otpError ? <Text style={styles.errorBanner}>{otpError}</Text> : null}

                <View style={styles.verifyUtilityRow}>
                  <TouchableOpacity
                    onPress={onResendOtp}
                    disabled={resendCooldown > 0 || resendLoading}
                    style={[
                      styles.verifyUtilityBtn,
                      (resendCooldown > 0 || resendLoading) && { opacity: 0.55 },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={
                      resendCooldown > 0 ? `Resend code in ${paddedCooldown}` : 'Resend Code'
                    }
                  >
                    {resendLoading ? (
                      <ActivityIndicator size="small" color={ONBOARDING_DARK.ink} />
                    ) : (
                      <Text style={styles.verifyUtilityBtnText}>
                        {resendCooldown > 0 ? `Resend code in ${paddedCooldown}` : 'Resend Code'}
                      </Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      Linking.openURL('message://').catch(() => {});
                    }}
                    style={styles.verifyUtilityBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Open Mail"
                  >
                    {Platform.OS === 'ios' && (
                      <SymbolView name="envelope.open.fill" size={15} tintColor={ONBOARDING_DARK.ink} />
                    )}
                    <Text style={styles.verifyUtilityBtnText}>Open Mail</Text>
                  </TouchableOpacity>
                </View>
              </Animated.View>
            </View>
          )}
        </ScrollView>

        <View style={styles.bottomCtaBar}>
          {subStep === 'terms' && (
            <OnboardingPrimaryButton
              title="Agree and Continue"
              onPress={onContinueFromTerms}
              disabled={!legalComplete}
              trailingSymbol="arrow.right"
            />
          )}
          {subStep === 'account' && (
            <OnboardingPrimaryButton
              title="Create Account"
              onPress={onSubmitAccount}
              disabled={!canCreateAccount}
              loading={loading}
              trailingSymbol="arrow.right"
            />
          )}
          {subStep === 'verify' && (
            <OnboardingPrimaryButton
              title="Verify Code"
              onPress={onVerifyOtp}
              disabled={otpCode.length < 6 || otpLoading}
              loading={otpLoading}
              trailingSymbol="checkmark.circle.fill"
            />
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ChecklistItem({
  met,
  label,
  optional = false,
}: {
  met: boolean;
  label: string;
  optional?: boolean;
}) {
  return (
    <View style={styles.checklistItem}>
      {Platform.OS === 'ios' ? (
        <SymbolView
          name={met ? 'checkmark.circle.fill' : 'circle'}
          size={15}
          tintColor={met ? ONBOARDING_DARK.green : ONBOARDING_DARK.subtle}
        />
      ) : (
        <Text style={{ color: met ? ONBOARDING_DARK.green : ONBOARDING_DARK.subtle, fontSize: 13 }}>
          {met ? '✓' : '○'}
        </Text>
      )}
      <Text
        style={[
          styles.checklistLabel,
          met && styles.checklistLabelMet,
          optional && !met && { color: ONBOARDING_DARK.subtle },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: ONBOARDING_DARK.bg,
  },
  scrollContent: {
    paddingHorizontal: 32,
    paddingBottom: 32,
    flexGrow: 1,
  },
  cardStage: {
    alignItems: 'center',
  },
  promptTitle: {
    fontFamily: fonts.serif,
    color: ONBOARDING_DARK.ink,
    letterSpacing: -0.4,
  },
  promptSubtitle: {
    fontFamily: fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    color: ONBOARDING_DARK.muted,
    marginTop: 12,
  },
  emailHighlight: {
    fontFamily: fonts.semiBold,
    color: ONBOARDING_DARK.ink,
  },
  groupedCard: {
    backgroundColor: ONBOARDING_DARK.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    overflow: 'hidden',
  },
  legalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 14,
    minHeight: 60,
  },
  checkboxBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: ONBOARDING_DARK.borderStrong,
    backgroundColor: 'rgba(255, 250, 245, 0.04)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxChecked: {
    backgroundColor: ONBOARDING_DARK.maroonAccent,
    borderColor: ONBOARDING_DARK.maroonAccent,
  },
  legalTextWrap: {
    flex: 1,
  },
  legalCopy: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: ONBOARDING_DARK.ink,
  },
  legalLink: {
    fontFamily: fonts.bold,
    color: '#F3B4AF',
    textDecorationLine: 'underline',
  },
  rowDivider: {
    height: 1,
    backgroundColor: 'rgba(255, 250, 245, 0.08)',
    marginHorizontal: 16,
  },
  birthYearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    minHeight: 60,
    gap: 12,
  },
  birthYearLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
    color: ONBOARDING_DARK.ink,
  },
  birthYearSubLabel: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: ONBOARDING_DARK.muted,
    marginTop: 2,
  },
  birthYearValuePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: ONBOARDING_DARK.surfaceElevated,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
  },
  birthYearValueText: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    color: ONBOARDING_DARK.muted,
  },
  aiCard: {
    backgroundColor: ONBOARDING_DARK.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  aiTextCol: {
    flex: 1,
    gap: 3,
  },
  optionalTag: {
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1,
    color: ONBOARDING_DARK.subtle,
  },
  aiTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
    color: ONBOARDING_DARK.ink,
  },
  aiBody: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    color: ONBOARDING_DARK.muted,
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
    fontSize: 11,
    letterSpacing: 1,
    color: ONBOARDING_DARK.subtle,
  },
  inputShell: {
    minHeight: 60,
    borderRadius: 18,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  inputShellFocused: {
    borderColor: 'rgba(255, 250, 245, 0.4)',
  },
  passwordShell: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 6,
  },
  textInput: {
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
  strengthContainer: {
    gap: 8,
  },
  strengthHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  strengthBarsRow: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
  },
  strengthSegment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 250, 245, 0.12)',
  },
  strengthLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 12,
    minWidth: 44,
    textAlign: 'right',
  },
  checklistWrap: {
    gap: 5,
  },
  checklistItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checklistLabel: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: ONBOARDING_DARK.muted,
  },
  checklistLabelMet: {
    color: ONBOARDING_DARK.ink,
  },
  errorBanner: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: ONBOARDING_DARK.red,
  },
  alreadyExistsCard: {
    backgroundColor: '#241B1B',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 107, 107, 0.45)',
    padding: 16,
    gap: 10,
  },
  alreadyExistsTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    color: ONBOARDING_DARK.ink,
  },
  alreadyExistsBtn: {
    minHeight: 44,
    borderRadius: 22,
    backgroundColor: ONBOARDING_DARK.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alreadyExistsBtnText: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: ONBOARDING_DARK.bg,
  },
  alreadyExistsForgotBtn: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alreadyExistsForgotText: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    color: ONBOARDING_DARK.muted,
  },
  switchSignInBtn: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchSignInText: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: ONBOARDING_DARK.muted,
  },
  switchSignInAccent: {
    fontFamily: fonts.bold,
    color: ONBOARDING_DARK.ink,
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
  verifyUtilityRow: {
    flexDirection: 'row',
    gap: 10,
  },
  verifyUtilityBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 23,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  verifyUtilityBtnText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    color: ONBOARDING_DARK.ink,
  },
  bottomCtaBar: {
    paddingHorizontal: 32,
    paddingTop: 0,
    paddingBottom: 16,
    backgroundColor: ONBOARDING_DARK.bg,
  },
});
