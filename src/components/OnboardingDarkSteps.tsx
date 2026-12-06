import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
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
import { SymbolView } from 'expo-symbols';
import StudentIdCard, { StudentIdActiveField } from './StudentIdCard';
import {
  ONBOARDING_DARK,
  OnboardingDarkHeader,
  OnboardingPrimaryButton,
  useKeyboardTransition,
} from './OnboardingChrome';
import {
  NCESSchool,
  fetchSchoolsByZip,
  getCachedSchoolsForZip,
} from './SchoolPicker';
import { fonts } from '../theme';
import { supabase } from '../lib/supabase';
import { containsObjectionableContent } from '../lib/contentFilter';
import {
  AVATAR_COLORS,
  deriveClassOf,
  getContrastInkForAvatar,
  getNameInitials,
  pickAvatarFromLibraryResult,
  takeAvatarPhotoResult,
} from '../lib/pickAvatar';
import { select as hapticSelect } from '../utils/haptics';

const HIGH_SCHOOL_ROWS = [
  [
    { value: '9th Grade (Freshman)', num: '9th', label: 'Freshman' },
    { value: '10th Grade (Sophomore)', num: '10th', label: 'Sophomore' },
  ],
  [
    { value: '11th Grade (Junior)', num: '11th', label: 'Junior' },
    { value: '12th Grade (Senior)', num: '12th', label: 'Senior' },
  ],
] as const;

interface Props {
  step: number; // 1..5
  name: string;
  onChangeName: (v: string) => void;
  username: string;
  onChangeUsername: (v: string) => void;
  usernameStatus: 'idle' | 'checking' | 'available' | 'taken';
  grade: string;
  onSelectGrade: (g: string) => void;
  selectedSchools: string[];
  onChangeSchools: (schools: string[]) => void;
  photoUri: string | null;
  onChangePhotoUri: (uri: string | null) => void;
  avatarColor: string;
  onChangeAvatarColor: (color: string) => void;
  canProceed: boolean;
  onNext: () => void;
  onBack: () => void;
  onFinish: () => void;
}

function getActiveFieldForStep(step: number): StudentIdActiveField {
  if (step === 1) return 'name';
  if (step === 2) return 'username';
  if (step === 3) return 'grade';
  if (step === 4) return 'school';
  if (step === 5) return 'photo';
  return null;
}

function SchoolSkeletonList({ reduceMotion }: { reduceMotion: boolean }) {
  const pulse = useRef(new Animated.Value(reduceMotion ? 0.65 : 0.4)).current;

  useEffect(() => {
    if (reduceMotion) {
      pulse.stopAnimation();
      pulse.setValue(0.65);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.85,
          duration: 750,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.4,
          duration: 750,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);

  return (
    <View style={styles.skeletonList}>
      {[0, 1, 2].map((i) => (
        <Animated.View key={i} style={[styles.skeletonRow, { opacity: pulse }]}>
          <View style={styles.skeletonIcon} />
          <View style={styles.skeletonTextCol}>
            <View style={styles.skeletonLineWide} />
            <View style={styles.skeletonLineNarrow} />
          </View>
          <View style={styles.skeletonRadio} />
        </Animated.View>
      ))}
    </View>
  );
}

export default function OnboardingDarkSteps({
  step,
  name,
  onChangeName,
  username,
  onChangeUsername,
  usernameStatus,
  grade,
  onSelectGrade,
  selectedSchools,
  onChangeSchools,
  photoUri,
  onChangePhotoUri,
  avatarColor,
  onChangeAvatarColor,
  canProceed,
  onNext,
  onBack,
  onFinish,
}: Props) {
  const [focusedField, setFocusedField] = useState<'name' | 'username' | null>(null);
  const { keyboardVisible, keyboardDuration, progress, reduceMotion } = useKeyboardTransition(250);
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  // Step 2: Username suggestions (only confirmed available via RPC)
  const [usernameSuggestions, setUsernameSuggestions] = useState<string[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);

  // Step 4: School ZIP lookup & scroll positioning
  const [zip, setZip] = useState('');
  const [zipFocused, setZipFocused] = useState(false);
  const [zipLoading, setZipLoading] = useState(false);
  const [zipSearched, setZipSearched] = useState(false);
  const [zipError, setZipError] = useState(false);
  const [ncesResults, setNcesResults] = useState<NCESSchool[]>([]);
  const zipInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const zipRequestIdRef = useRef(0);

  const step4SectionYRef = useRef(0);
  const step4FieldsWrapYRef = useRef(0);
  const zipBoxesLocalYRef = useRef(0);
  const resultsLocalYRef = useRef(0);

  // Step 5: Photo picker loading & inline permission denial state
  const [pickerBusy, setPickerBusy] = useState<'camera' | 'library' | 'processing' | null>(null);
  const [permissionDeniedMsg, setPermissionDeniedMsg] = useState<string | null>(null);
  const photoOpacity = useRef(new Animated.Value(1)).current;

  const scrollToResults = useCallback(() => {
    const targetY =
      step4SectionYRef.current + step4FieldsWrapYRef.current + resultsLocalYRef.current - 16;
    if (targetY > 0) {
      scrollViewRef.current?.scrollTo({
        y: Math.max(0, targetY),
        animated: !reduceMotion,
      });
    }
  }, [reduceMotion]);

  const scrollToZipBoxes = useCallback(() => {
    const targetY =
      step4SectionYRef.current + step4FieldsWrapYRef.current + zipBoxesLocalYRef.current - 16;
    scrollViewRef.current?.scrollTo({
      y: Math.max(0, targetY),
      animated: !reduceMotion,
    });
  }, [reduceMotion]);

  // Step 2 username suggestions effect
  useEffect(() => {
    if (step !== 2) return;
    const shouldFetch = usernameStatus === 'taken' || username.trim().length === 0;
    if (!shouldFetch) {
      setUsernameSuggestions([]);
      return;
    }

    const cleanAlphaNum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const tokens = name
      .trim()
      .split(/\s+/)
      .map(cleanAlphaNum)
      .filter(Boolean);
    if (tokens.length === 0) {
      setUsernameSuggestions([]);
      return;
    }

    const first = tokens[0];
    const last = tokens.length > 1 ? tokens[tokens.length - 1] : '';
    const derivedYear = deriveClassOf(grade) || '';
    const year2 = /^\d{4}$/.test(derivedYear) ? derivedYear.slice(-2) : '28';

    const rawCandidates = [
      last ? `${first}.${last}` : '',
      last ? `${first[0]}${last}` : '',
      `${first}${year2}`,
      last ? `${first}_${last}` : '',
      `${first}.${year2}`,
      last ? `${first}${last[0]}${year2}` : `${first}_01`,
    ]
      .map((c) => c.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 20))
      .filter((c) => c.length >= 3 && /^[a-z0-9_.]{3,20}$/.test(c) && !containsObjectionableContent(c));

    const unique = Array.from(new Set(rawCandidates));
    if (unique.length === 0) {
      setUsernameSuggestions([]);
      return;
    }

    let cancelled = false;
    setLoadingSuggestions(true);
    Promise.all(
      unique.map(async (candidate) => {
        try {
          const { data, error } = await supabase.rpc('username_available', {
            check_username: candidate,
          });
          return !error && data === true ? candidate : null;
        } catch {
          return null;
        }
      })
    )
      .then((results) => {
        if (cancelled) return;
        const available = results.filter((r): r is string => Boolean(r)).slice(0, 3);
        setUsernameSuggestions(available);
      })
      .finally(() => {
        if (!cancelled) setLoadingSuggestions(false);
      });

    return () => {
      cancelled = true;
    };
  }, [step, name, grade, username, usernameStatus]);

  const runZipLookup = useCallback(async (targetZip: string) => {
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }

    if (!/^\d{5}$/.test(targetZip)) {
      zipRequestIdRef.current += 1;
      setZipLoading(false);
      setZipSearched(false);
      setZipError(false);
      setNcesResults([]);
      return;
    }

    Keyboard.dismiss();

    const cached = getCachedSchoolsForZip(targetZip);
    if (cached !== undefined) {
      zipRequestIdRef.current += 1;
      setNcesResults(cached);
      setZipError(false);
      setZipSearched(true);
      setZipLoading(false);
      setTimeout(scrollToResults, 80);
      return;
    }

    const myRequestId = ++zipRequestIdRef.current;
    const controller = new AbortController();
    activeAbortRef.current = controller;

    setZipLoading(true);
    setZipError(false);
    setZipSearched(false);
    setNcesResults([]);
    setTimeout(scrollToResults, 90);

    try {
      const results = await fetchSchoolsByZip(targetZip, controller.signal);
      if (zipRequestIdRef.current !== myRequestId) return;
      setNcesResults(results);
      setZipSearched(true);
      setTimeout(scrollToResults, 80);
    } catch {
      if (zipRequestIdRef.current !== myRequestId) return;
      if (controller.signal.aborted && activeAbortRef.current !== controller) return;
      setZipError(true);
      setZipSearched(true);
      setNcesResults([]);
      setTimeout(scrollToResults, 80);
    } finally {
      if (zipRequestIdRef.current === myRequestId) {
        setZipLoading(false);
        if (activeAbortRef.current === controller) {
          activeAbortRef.current = null;
        }
      }
    }
  }, [scrollToResults]);

  useEffect(() => {
    if (step !== 4) {
      if (activeAbortRef.current) {
        activeAbortRef.current.abort();
        activeAbortRef.current = null;
      }
      setZipLoading(false);
      return;
    }
    runZipLookup(zip);
    return () => {
      if (activeAbortRef.current) {
        activeAbortRef.current.abort();
        activeAbortRef.current = null;
      }
    };
  }, [step, zip, runZipLookup]);

  const handleToggleSchool = (schoolName: string) => {
    hapticSelect();
    if (selectedSchools.includes(schoolName)) {
      onChangeSchools(selectedSchools.filter((s) => s !== schoolName));
    } else {
      onChangeSchools([...selectedSchools, schoolName]);
    }
  };

  const handleMakePrimarySchool = (schoolName: string) => {
    hapticSelect();
    onChangeSchools([schoolName, ...selectedSchools.filter((s) => s !== schoolName)]);
  };

  const handleOpenOtherGradeMenu = () => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ['8th Grade', 'College', 'Other', 'Cancel'],
          cancelButtonIndex: 3,
          title: 'Select Grade or Level',
        },
        (index) => {
          if (index === 0) {
            hapticSelect();
            onSelectGrade('8th Grade');
          } else if (index === 1) {
            hapticSelect();
            onSelectGrade('College');
          } else if (index === 2) {
            hapticSelect();
            onSelectGrade('Other');
          }
        }
      );
    } else {
      Alert.alert('Select Grade or Level', undefined, [
        {
          text: '8th Grade',
          onPress: () => {
            hapticSelect();
            onSelectGrade('8th Grade');
          },
        },
        {
          text: 'College',
          onPress: () => {
            hapticSelect();
            onSelectGrade('College');
          },
        },
        {
          text: 'Other',
          onPress: () => {
            hapticSelect();
            onSelectGrade('Other');
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  };

  const runPhotoPick = async (source: 'camera' | 'library') => {
    if (pickerBusy) return;
    setPermissionDeniedMsg(null);
    setPickerBusy(source);
    hapticSelect();

    try {
      const res =
        source === 'camera'
          ? await takeAvatarPhotoResult()
          : await pickAvatarFromLibraryResult();

      if (res.status === 'denied') {
        setPermissionDeniedMsg(
          res.source === 'camera'
            ? 'Camera access is off. Turn it on in Settings.'
            : 'Photo library access is off. Turn it on in Settings.'
        );
        return;
      }

      if (res.status === 'ok') {
        setPickerBusy('processing');
        if (reduceMotion) {
          photoOpacity.setValue(1);
          onChangePhotoUri(res.uri);
        } else {
          photoOpacity.setValue(0);
          onChangePhotoUri(res.uri);
          await new Promise<void>((resolve) => setTimeout(resolve, 90));
          Animated.timing(photoOpacity, {
            toValue: 1,
            duration: 200,
            useNativeDriver: true,
          }).start();
        }
      }
    } finally {
      setPickerBusy(null);
    }
  };

  const handleAvatarPress = () => {
    if (pickerBusy) return;
    if (Platform.OS === 'ios') {
      const options = photoUri
        ? ['Take Photo', 'Choose from Library', 'Remove Photo', 'Cancel']
        : ['Take Photo', 'Choose from Library', 'Cancel'];
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options,
          cancelButtonIndex: options.length - 1,
          destructiveButtonIndex: photoUri ? 2 : undefined,
        },
        (idx) => {
          if (idx === 0) runPhotoPick('camera');
          else if (idx === 1) runPhotoPick('library');
          else if (photoUri && idx === 2) {
            hapticSelect();
            onChangePhotoUri(null);
          }
        }
      );
    } else {
      runPhotoPick('library');
    }
  };

  const cleanUsername = username.trim().toLowerCase();
  const isUsernameValidFormat = /^[a-z0-9_.]{3,20}$/.test(cleanUsername);
  const isUsernameProfane = cleanUsername.length > 0 && containsObjectionableContent(cleanUsername);
  const nameProfane = name.trim().length > 0 && containsObjectionableContent(name);

  const initials = useMemo(() => getNameInitials(name), [name]);
  const avatarInk = useMemo(() => getContrastInkForAvatar(avatarColor), [avatarColor]);
  const isCustomGrade = Boolean(grade) && !HIGH_SCHOOL_ROWS.flat().some((t) => t.value === grade);

  const isTypingStep = step === 1 || step === 2 || step === 4;
  const cardScale = isTypingStep && keyboardVisible ? 0.72 : 1;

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

  const isBusy = Boolean(pickerBusy);

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <OnboardingDarkHeader
        currentSegment={step}
        totalSegments={8}
        onBack={onBack}
        rightActionLabel={step === 5 ? 'Skip' : undefined}
        onRightAction={step === 5 ? onFinish : undefined}
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scrollViewRef}
          style={{ flex: 1 }}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
        >
          <Animated.View style={[styles.cardStage, { marginTop: 24, marginBottom: cardToTitleGap }]}>
            <StudentIdCard
              name={name}
              username={username}
              grade={grade}
              school={selectedSchools[0] || ''}
              photoUri={photoUri}
              avatarColor={avatarColor}
              activeField={getActiveFieldForStep(step)}
              scale={cardScale}
              scaleDurationMs={keyboardDuration}
              liveStepKey={step}
            />
          </Animated.View>

          {step === 1 && (
            <View>
              <Animated.Text style={[styles.promptTitle, { fontSize: titleFontSize, lineHeight: titleLineHeight }]}>
                What's your name?
              </Animated.Text>
              <Text style={styles.promptSubtitle}>Classmates will see this on your profile.</Text>

              <Animated.View style={{ marginTop: subtitleToFieldGap }}>
                <View
                  style={[
                    styles.inputShell,
                    focusedField === 'name' && styles.inputShellFocused,
                    nameProfane && styles.inputShellError,
                  ]}
                >
                  <TextInput
                    style={styles.textInput}
                    value={name}
                    onChangeText={onChangeName}
                    placeholder="Your full name"
                    placeholderTextColor={ONBOARDING_DARK.subtle}
                    selectionColor={ONBOARDING_DARK.ink}
                    autoFocus
                    autoCapitalize="words"
                    autoCorrect={false}
                    textContentType="name"
                    returnKeyType="next"
                    onFocus={() => setFocusedField('name')}
                    onBlur={() => setFocusedField((prev) => (prev === 'name' ? null : prev))}
                    onSubmitEditing={() => {
                      if (canProceed) onNext();
                    }}
                    accessibilityLabel="Full name"
                  />
                </View>

                {nameProfane && (
                  <Text style={[styles.errorText, { marginTop: 10 }]}>Please enter an appropriate name.</Text>
                )}
              </Animated.View>
            </View>
          )}

          {step === 2 && (
            <View>
              <Animated.Text style={[styles.promptTitle, { fontSize: titleFontSize, lineHeight: titleLineHeight }]}>
                Pick your handle.
              </Animated.Text>
              <Text style={styles.promptSubtitle}>This is how classmates find and tag you.</Text>

              <Animated.View style={{ marginTop: subtitleToFieldGap }}>
                <View
                  style={[
                    styles.inputShell,
                    styles.usernameRow,
                    focusedField === 'username' && styles.inputShellFocused,
                    (usernameStatus === 'taken' || isUsernameProfane) && styles.inputShellError,
                    usernameStatus === 'available' && styles.inputShellSuccess,
                  ]}
                >
                  <Text style={styles.atPrefix}>@</Text>
                  <TextInput
                    style={[styles.textInput, { flex: 1 }]}
                    value={username}
                    onChangeText={(text) =>
                      onChangeUsername(text.toLowerCase().replace(/[^a-z0-9_.]/g, ''))
                    }
                    placeholder="username"
                    placeholderTextColor={ONBOARDING_DARK.subtle}
                    selectionColor={ONBOARDING_DARK.ink}
                    autoFocus
                    autoCapitalize="none"
                    autoCorrect={false}
                    textContentType="username"
                    returnKeyType="next"
                    maxLength={20}
                    onFocus={() => setFocusedField('username')}
                    onBlur={() => setFocusedField((prev) => (prev === 'username' ? null : prev))}
                    onSubmitEditing={() => {
                      if (canProceed) onNext();
                    }}
                    accessibilityLabel="Username"
                  />
                  {usernameStatus === 'checking' && (
                    <ActivityIndicator size="small" color={ONBOARDING_DARK.muted} />
                  )}
                  {usernameStatus === 'available' && !isUsernameProfane && Platform.OS === 'ios' && (
                    <SymbolView
                      name="checkmark.circle.fill"
                      size={20}
                      tintColor={ONBOARDING_DARK.green}
                    />
                  )}
                  {(usernameStatus === 'taken' || isUsernameProfane || (cleanUsername.length > 0 && !isUsernameValidFormat)) &&
                    usernameStatus !== 'checking' &&
                    Platform.OS === 'ios' && (
                      <SymbolView
                        name="xmark.circle.fill"
                        size={20}
                        tintColor={ONBOARDING_DARK.red}
                      />
                    )}
                </View>

                <View style={styles.statusFeedbackRow}>
                  {usernameStatus === 'available' && !isUsernameProfane ? (
                    <Text style={styles.availableText}>Available</Text>
                  ) : isUsernameProfane ? (
                    <Text style={styles.errorText}>Please pick a different username</Text>
                  ) : usernameStatus === 'taken' ? (
                    <Text style={styles.errorText}>Taken — try a suggestion below</Text>
                  ) : cleanUsername.length > 0 && !isUsernameValidFormat ? (
                    <Text style={styles.errorText}>Use 3–20 letters, numbers, . or _</Text>
                  ) : null}
                </View>

                {(usernameStatus === 'taken' || cleanUsername.length === 0) &&
                  (usernameSuggestions.length > 0 || loadingSuggestions) && (
                    <View style={styles.suggestionsWrap}>
                      <Text style={styles.suggestionsLabel}>SUGGESTIONS</Text>
                      {loadingSuggestions && usernameSuggestions.length === 0 ? (
                        <ActivityIndicator size="small" color={ONBOARDING_DARK.muted} style={{ alignSelf: 'flex-start' }} />
                      ) : (
                        <View style={styles.suggestionsChipsRow}>
                          {usernameSuggestions.map((candidate) => (
                            <TouchableOpacity
                              key={candidate}
                              onPress={() => {
                                hapticSelect();
                                onChangeUsername(candidate);
                              }}
                              style={styles.suggestionChip}
                              activeOpacity={0.78}
                              accessibilityRole="button"
                              accessibilityLabel={`Use username @${candidate}`}
                            >
                              <Text style={styles.suggestionChipText}>@{candidate}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      )}
                    </View>
                  )}
              </Animated.View>
            </View>
          )}

          {step === 3 && (
            <View>
              <Text style={[styles.promptTitle, { fontSize: 44, lineHeight: 48 }]}>
                What grade are you in?
              </Text>
              <Text style={styles.promptSubtitle}>Sets your Class Of year on your Student ID.</Text>

              <View style={styles.gradeSectionWrap}>
                {HIGH_SCHOOL_ROWS.map((row, rIdx) => (
                  <View key={rIdx} style={styles.gradeRow}>
                    {row.map((tile) => {
                      const selected = grade === tile.value;
                      return (
                        <TouchableOpacity
                          key={tile.value}
                          onPress={() => {
                            hapticSelect();
                            onSelectGrade(tile.value);
                          }}
                          activeOpacity={0.85}
                          accessibilityRole="radio"
                          accessibilityState={{ selected }}
                          accessibilityLabel={`${tile.num} ${tile.label}`}
                          style={[styles.gradeTile, selected && styles.gradeTileSelected]}
                        >
                          {selected && (
                            <View style={styles.gradeCheckBadge}>
                              {Platform.OS === 'ios' ? (
                                <SymbolView name="checkmark" size={14} weight="bold" tintColor={ONBOARDING_DARK.ink} />
                              ) : (
                                <Text style={styles.gradeCheckFallback}>✓</Text>
                              )}
                            </View>
                          )}
                          <Text style={styles.gradeNumeral}>{tile.num}</Text>
                          <Text style={[styles.gradeLabel, selected && { color: ONBOARDING_DARK.ink }]}>
                            {tile.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ))}

                <TouchableOpacity
                  onPress={handleOpenOtherGradeMenu}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="College or other"
                  style={[styles.otherGradeRow, isCustomGrade && styles.otherGradeRowSelected]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.otherGradeTitle}>College or other</Text>
                    {isCustomGrade && <Text style={styles.otherGradeSelectedValue}>{grade}</Text>}
                  </View>
                  {Platform.OS === 'ios' && (
                    <SymbolView name="chevron.right" size={15} weight="semibold" tintColor={ONBOARDING_DARK.muted} />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          )}

          {step === 4 && (
            <View
              onLayout={(e) => {
                step4SectionYRef.current = e.nativeEvent.layout.y;
              }}
            >
              <Animated.Text style={[styles.promptTitle, { fontSize: titleFontSize, lineHeight: titleLineHeight }]}>
                Your school?
              </Animated.Text>
              <Text style={styles.promptSubtitle}>Enter your school ZIP code to find nearby campuses.</Text>

              <Animated.View
                onLayout={(e) => {
                  step4FieldsWrapYRef.current = e.nativeEvent.layout.y;
                }}
                style={{ marginTop: subtitleToFieldGap, gap: 24 }}
              >
                {selectedSchools.length > 0 && (
                  <View style={styles.selectedSchoolsWrap}>
                    {selectedSchools.map((s, idx) => (
                      <View key={s} style={styles.selectedSchoolChip}>
                        <TouchableOpacity
                          onPress={() => handleMakePrimarySchool(s)}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}
                          accessibilityRole="button"
                          accessibilityLabel={idx === 0 ? `${s}, primary school` : `Make ${s} primary school`}
                        >
                          <Text style={styles.selectedSchoolChipText} numberOfLines={1}>
                            {s}
                          </Text>
                          {idx === 0 && (
                            <View style={styles.primaryTag}>
                              <Text style={styles.primaryTagText}>PRIMARY</Text>
                            </View>
                          )}
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleToggleSchool(s)}
                          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove ${s}`}
                          style={styles.removeChipBtn}
                        >
                          {Platform.OS === 'ios' ? (
                            <SymbolView name="xmark" size={11} weight="bold" tintColor={ONBOARDING_DARK.muted} />
                          ) : (
                            <Text style={{ color: ONBOARDING_DARK.muted, fontSize: 13 }}>✕</Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                )}

                {/* 5 digit ZIP boxes backed by 1 hidden postalCode input */}
                <View
                  onLayout={(e) => {
                    zipBoxesLocalYRef.current = e.nativeEvent.layout.y;
                  }}
                >
                  <Pressable
                    onPress={() => {
                      zipInputRef.current?.focus();
                      setTimeout(scrollToZipBoxes, 80);
                    }}
                    style={styles.zipBoxesContainer}
                    accessible={false}
                  >
                    <View style={styles.zipBoxesRow}>
                      {Array.from({ length: 5 }).map((_, i) => {
                        const digit = zip[i] || '';
                        const isActiveBox = zipFocused && i === Math.min(zip.length, 4) && zip.length < 5;
                        return (
                          <View
                            key={i}
                            style={[
                              styles.zipBox,
                              digit !== '' && styles.zipBoxFilled,
                              isActiveBox && styles.zipBoxActive,
                            ]}
                          >
                            {digit ? (
                              <Text style={styles.zipBoxDigit}>{digit}</Text>
                            ) : isActiveBox ? (
                              <View style={styles.zipCaret} />
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                    <TextInput
                      ref={zipInputRef}
                      value={zip}
                      onChangeText={(text) => setZip(text.replace(/[^0-9]/g, '').slice(0, 5))}
                      keyboardType="number-pad"
                      textContentType="postalCode"
                      autoComplete="postal-code"
                      maxLength={5}
                      onFocus={() => {
                        setZipFocused(true);
                        setTimeout(scrollToZipBoxes, 80);
                      }}
                      onBlur={() => setZipFocused(false)}
                      style={styles.zipHiddenInput}
                      accessibilityLabel="School ZIP code"
                    />
                  </Pressable>
                </View>

                <View
                  onLayout={(e) => {
                    resultsLocalYRef.current = e.nativeEvent.layout.y;
                  }}
                >
                  {zipLoading && (
                    <View style={styles.loadingBlock}>
                      <Text style={styles.zipStatusText}>Finding schools near {zip}...</Text>
                      <SchoolSkeletonList reduceMotion={reduceMotion} />
                    </View>
                  )}

                  {!zipLoading && zipError && (
                    <View style={styles.stateResultsCard}>
                      {Platform.OS === 'ios' && (
                        <SymbolView
                          name="wifi.exclamationmark"
                          size={28}
                          tintColor={ONBOARDING_DARK.muted}
                        />
                      )}
                      <Text style={styles.stateCardTitle}>Couldn't load schools</Text>
                      <TouchableOpacity
                        onPress={() => runZipLookup(zip)}
                        activeOpacity={0.82}
                        style={styles.tryAgainBtn}
                        accessibilityRole="button"
                        accessibilityLabel="Try Again"
                      >
                        <Text style={styles.tryAgainBtnText}>Try Again</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {!zipLoading && !zipError && ncesResults.length > 0 && (
                    <View style={styles.schoolResultsList}>
                      {ncesResults.map((item) => {
                        const isSelected = selectedSchools.includes(item.name);
                        return (
                          <TouchableOpacity
                            key={`${item.name}:${item.city}`}
                            onPress={() => handleToggleSchool(item.name)}
                            activeOpacity={0.82}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: isSelected }}
                            accessibilityLabel={`${item.name}, ${item.city}, ${item.state}`}
                            style={[styles.schoolRow, isSelected && styles.schoolRowSelected]}
                          >
                            <View style={styles.schoolBadge}>
                              {Platform.OS === 'ios' ? (
                                <SymbolView
                                  name="building.columns.fill"
                                  size={18}
                                  tintColor={isSelected ? ONBOARDING_DARK.ink : ONBOARDING_DARK.muted}
                                />
                              ) : (
                                <Text style={{ fontSize: 16 }}>🏛️</Text>
                              )}
                            </View>
                            <View style={styles.schoolInfoCol}>
                              <Text style={styles.schoolRowName} numberOfLines={2}>
                                {item.name}
                              </Text>
                              {(item.city || item.state) && (
                                <Text style={styles.schoolRowLocation} numberOfLines={1}>
                                  {[item.city, item.state].filter(Boolean).join(', ')}
                                </Text>
                              )}
                            </View>
                            <View style={[styles.schoolRadio, isSelected && styles.schoolRadioSelected]}>
                              {isSelected &&
                                (Platform.OS === 'ios' ? (
                                  <SymbolView name="checkmark" size={14} weight="bold" tintColor={ONBOARDING_DARK.ink} />
                                ) : (
                                  <Text style={styles.gradeCheckFallback}>✓</Text>
                                ))}
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}

                  {!zipLoading && !zipError && zipSearched && ncesResults.length === 0 && (
                    <View style={styles.stateResultsCard}>
                      {Platform.OS === 'ios' && (
                        <SymbolView
                          name="building.columns"
                          size={28}
                          tintColor={ONBOARDING_DARK.muted}
                        />
                      )}
                      <Text style={styles.stateCardTitle}>No schools found for {zip}</Text>
                      <Text style={styles.stateCardSubtitle}>Check the zip code and try again.</Text>
                    </View>
                  )}
                </View>
              </Animated.View>
            </View>
          )}

          {step === 5 && (
            <View>
              <Text style={[styles.promptTitle, { fontSize: 44, lineHeight: 48 }]}>
                Add a photo (optional)
              </Text>
              <Text style={styles.promptSubtitle}>Or pick a color badge for your Student ID.</Text>

              <View style={{ marginTop: 40, gap: 24 }}>
                <View style={styles.photoPreviewStage}>
                  <TouchableOpacity
                    onPress={handleAvatarPress}
                    disabled={isBusy}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Change profile photo"
                    style={styles.bigAvatarTouchable}
                  >
                    {photoUri ? (
                      <Animated.Image
                        source={{ uri: photoUri }}
                        style={[styles.bigAvatarImage, { opacity: photoOpacity }]}
                      />
                    ) : (
                      <View style={[styles.bigAvatarCircle, { backgroundColor: avatarColor }]}>
                        <Text style={[styles.bigAvatarInitials, { color: avatarInk }]}>
                          {initials || '?'}
                        </Text>
                      </View>
                    )}

                    {isBusy && (
                      <View style={styles.avatarLoadingOverlay}>
                        <ActivityIndicator size="large" color={ONBOARDING_DARK.ink} />
                        {pickerBusy === 'processing' && (
                          <Text style={styles.avatarLoadingText}>Loading photo...</Text>
                        )}
                      </View>
                    )}

                    <View style={styles.cameraCornerBadge}>
                      {Platform.OS === 'ios' ? (
                        <SymbolView name="camera.fill" size={22} tintColor={ONBOARDING_DARK.bg} />
                      ) : (
                        <Text style={{ fontSize: 18 }}>📷</Text>
                      )}
                    </View>
                  </TouchableOpacity>
                </View>

                <View style={styles.swatchesRow}>
                  {AVATAR_COLORS.map((swatch) => {
                    const active = !photoUri && avatarColor === swatch;
                    return (
                      <TouchableOpacity
                        key={swatch}
                        disabled={isBusy}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        onPress={() => {
                          hapticSelect();
                          onChangePhotoUri(null);
                          onChangeAvatarColor(swatch);
                        }}
                        style={styles.swatchTouchTarget}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`Select avatar color ${swatch}`}
                      >
                        <View
                          style={[
                            styles.swatchOuterRing,
                            active && styles.swatchOuterRingActive,
                          ]}
                        >
                          <View style={[styles.swatchDot, { backgroundColor: swatch }]} />
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={styles.photoActionsRow}>
                  <TouchableOpacity
                    onPress={() => runPhotoPick('camera')}
                    disabled={isBusy}
                    activeOpacity={0.82}
                    style={[styles.photoSourceBtn, isBusy && { opacity: 0.65 }]}
                    accessibilityRole="button"
                    accessibilityLabel="Take photo with camera"
                    accessibilityState={{ disabled: isBusy, busy: pickerBusy === 'camera' }}
                  >
                    {pickerBusy === 'camera' ? (
                      <>
                        <ActivityIndicator size="small" color={ONBOARDING_DARK.ink} />
                        <Text style={styles.photoSourceBtnText}>Opening...</Text>
                      </>
                    ) : (
                      <>
                        {Platform.OS === 'ios' && (
                          <SymbolView name="camera.fill" size={18} tintColor={ONBOARDING_DARK.ink} />
                        )}
                        <Text style={styles.photoSourceBtnText}>Camera</Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => runPhotoPick('library')}
                    disabled={isBusy}
                    activeOpacity={0.82}
                    style={[styles.photoSourceBtn, isBusy && { opacity: 0.65 }]}
                    accessibilityRole="button"
                    accessibilityLabel="Choose photo from library"
                    accessibilityState={{ disabled: isBusy, busy: pickerBusy === 'library' }}
                  >
                    {pickerBusy === 'library' ? (
                      <>
                        <ActivityIndicator size="small" color={ONBOARDING_DARK.ink} />
                        <Text style={styles.photoSourceBtnText}>Opening...</Text>
                      </>
                    ) : (
                      <>
                        {Platform.OS === 'ios' && (
                          <SymbolView name="photo.on.rectangle" size={18} tintColor={ONBOARDING_DARK.ink} />
                        )}
                        <Text style={styles.photoSourceBtnText}>Library</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>

                {permissionDeniedMsg && (
                  <View style={styles.permissionRow}>
                    <Text style={styles.permissionText}>{permissionDeniedMsg}</Text>
                    <TouchableOpacity
                      onPress={() => Linking.openSettings().catch(() => {})}
                      style={styles.settingsLinkBtn}
                      accessibilityRole="button"
                      accessibilityLabel="Open Settings"
                    >
                      <Text style={styles.settingsLinkText}>Settings</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </View>
          )}
        </ScrollView>

        <View style={styles.bottomCtaBar}>
          <OnboardingPrimaryButton
            title={step === 5 ? (photoUri ? 'Continue' : 'Skip for Now') : 'Continue'}
            onPress={step === 5 ? onFinish : onNext}
            disabled={(step < 5 && !canProceed) || isBusy}
            trailingSymbol="arrow.right"
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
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
  inputShell: {
    minHeight: 60,
    borderRadius: 18,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    paddingHorizontal: 18,
    justifyContent: 'center',
  },
  inputShellFocused: {
    borderColor: 'rgba(255, 250, 245, 0.4)',
  },
  inputShellError: {
    borderColor: ONBOARDING_DARK.red,
  },
  inputShellSuccess: {
    borderColor: 'rgba(143, 211, 166, 0.55)',
  },
  textInput: {
    fontFamily: fonts.medium,
    fontSize: 17,
    color: ONBOARDING_DARK.ink,
    paddingVertical: 16,
  },
  usernameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  atPrefix: {
    fontFamily: fonts.bold,
    fontSize: 19,
    color: ONBOARDING_DARK.muted,
  },
  statusFeedbackRow: {
    minHeight: 22,
    justifyContent: 'center',
    marginTop: 10,
  },
  availableText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    color: ONBOARDING_DARK.green,
  },
  errorText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: ONBOARDING_DARK.red,
  },
  suggestionsWrap: {
    marginTop: 12,
    gap: 10,
  },
  suggestionsLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 11,
    letterSpacing: 1,
    color: ONBOARDING_DARK.subtle,
  },
  suggestionsChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  suggestionChip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  suggestionChipText: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
    color: ONBOARDING_DARK.ink,
  },
  gradeSectionWrap: {
    marginTop: 40,
    gap: 16,
  },
  gradeRow: {
    flexDirection: 'row',
    gap: 16,
  },
  gradeTile: {
    flex: 1,
    minHeight: 128,
    borderRadius: 22,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1.5,
    borderColor: ONBOARDING_DARK.border,
    padding: 16,
    justifyContent: 'space-between',
    position: 'relative',
  },
  gradeTileSelected: {
    borderColor: ONBOARDING_DARK.ink,
    backgroundColor: '#241B1B',
  },
  gradeCheckBadge: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: ONBOARDING_DARK.maroonAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradeCheckFallback: {
    color: ONBOARDING_DARK.ink,
    fontSize: 14,
    fontFamily: fonts.bold,
  },
  gradeNumeral: {
    fontFamily: fonts.serif,
    fontSize: 48,
    lineHeight: 52,
    color: ONBOARDING_DARK.ink,
  },
  gradeLabel: {
    fontFamily: fonts.medium,
    fontSize: 14,
    color: ONBOARDING_DARK.muted,
  },
  otherGradeRow: {
    minHeight: 56,
    borderRadius: 18,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  otherGradeRowSelected: {
    borderColor: ONBOARDING_DARK.ink,
    backgroundColor: '#241B1B',
  },
  otherGradeTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
    color: ONBOARDING_DARK.ink,
  },
  otherGradeSelectedValue: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: ONBOARDING_DARK.green,
    marginTop: 2,
  },
  selectedSchoolsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  selectedSchoolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 20,
    backgroundColor: ONBOARDING_DARK.surfaceElevated,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.borderStrong,
    maxWidth: '100%',
  },
  selectedSchoolChipText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    color: ONBOARDING_DARK.ink,
    flexShrink: 1,
  },
  primaryTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: ONBOARDING_DARK.maroonAccent,
  },
  primaryTagText: {
    fontFamily: fonts.bold,
    fontSize: 10,
    color: ONBOARDING_DARK.ink,
    letterSpacing: 0.6,
  },
  removeChipBtn: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zipBoxesContainer: {
    position: 'relative',
  },
  zipBoxesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  zipBox: {
    flex: 1,
    maxWidth: 64,
    height: 76,
    borderRadius: 16,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1.5,
    borderColor: ONBOARDING_DARK.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zipBoxFilled: {
    borderColor: ONBOARDING_DARK.borderStrong,
  },
  zipBoxActive: {
    borderColor: ONBOARDING_DARK.ink,
    backgroundColor: '#232020',
  },
  zipBoxDigit: {
    fontFamily: fonts.serif,
    fontSize: 32,
    color: ONBOARDING_DARK.ink,
  },
  zipCaret: {
    width: 2,
    height: 28,
    borderRadius: 1,
    backgroundColor: ONBOARDING_DARK.caretRed,
  },
  zipHiddenInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.01,
    color: 'transparent',
  },
  loadingBlock: {
    gap: 12,
  },
  zipStatusText: {
    fontFamily: fonts.medium,
    fontSize: 14,
    color: ONBOARDING_DARK.muted,
  },
  skeletonList: {
    gap: 12,
  },
  skeletonRow: {
    height: 72,
    borderRadius: 18,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  skeletonIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 250, 245, 0.08)',
  },
  skeletonTextCol: {
    flex: 1,
    gap: 8,
  },
  skeletonLineWide: {
    width: '72%',
    height: 14,
    borderRadius: 7,
    backgroundColor: 'rgba(255, 250, 245, 0.1)',
  },
  skeletonLineNarrow: {
    width: '44%',
    height: 11,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 250, 245, 0.07)',
  },
  skeletonRadio: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 250, 245, 0.08)',
  },
  stateResultsCard: {
    borderRadius: 20,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    paddingHorizontal: 20,
    paddingVertical: 24,
    alignItems: 'center',
    gap: 8,
  },
  stateCardTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
    color: ONBOARDING_DARK.ink,
    textAlign: 'center',
    marginTop: 4,
  },
  stateCardSubtitle: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: ONBOARDING_DARK.muted,
    textAlign: 'center',
  },
  tryAgainBtn: {
    minHeight: 44,
    paddingHorizontal: 22,
    borderRadius: 22,
    backgroundColor: ONBOARDING_DARK.ink,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  tryAgainBtnText: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: ONBOARDING_DARK.bg,
  },
  schoolResultsList: {
    gap: 12,
  },
  schoolRow: {
    minHeight: 72,
    borderRadius: 18,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  schoolRowSelected: {
    borderColor: ONBOARDING_DARK.ink,
    backgroundColor: '#241B1B',
  },
  schoolBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: ONBOARDING_DARK.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  schoolInfoCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  schoolRowName: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
    color: ONBOARDING_DARK.ink,
  },
  schoolRowLocation: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: ONBOARDING_DARK.muted,
  },
  schoolRadio: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: ONBOARDING_DARK.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  schoolRadioSelected: {
    backgroundColor: ONBOARDING_DARK.maroonAccent,
    borderColor: ONBOARDING_DARK.maroonAccent,
  },
  photoPreviewStage: {
    alignItems: 'center',
  },
  bigAvatarTouchable: {
    position: 'relative',
    width: 200,
    height: 200,
  },
  bigAvatarImage: {
    width: 200,
    height: 200,
    borderRadius: 100,
    borderWidth: 2,
    borderColor: ONBOARDING_DARK.borderStrong,
  },
  bigAvatarCircle: {
    width: 200,
    height: 200,
    borderRadius: 100,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: ONBOARDING_DARK.borderStrong,
  },
  bigAvatarInitials: {
    fontFamily: fonts.bold,
    fontSize: 64,
    letterSpacing: -1,
  },
  avatarLoadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 100,
    backgroundColor: 'rgba(18, 17, 17, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  avatarLoadingText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: ONBOARDING_DARK.ink,
  },
  cameraCornerBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: ONBOARDING_DARK.ink,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  swatchesRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
  },
  swatchTouchTarget: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchOuterRing: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchOuterRingActive: {
    borderColor: ONBOARDING_DARK.ink,
  },
  swatchDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  photoActionsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  photoSourceBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 25,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  photoSourceBtnText: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
    color: ONBOARDING_DARK.ink,
  },
  permissionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  permissionText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: ONBOARDING_DARK.red,
    textAlign: 'center',
  },
  settingsLinkBtn: {
    minHeight: 44,
    paddingHorizontal: 6,
    justifyContent: 'center',
  },
  settingsLinkText: {
    fontFamily: fonts.bold,
    fontSize: 13,
    color: ONBOARDING_DARK.ink,
    textDecorationLine: 'underline',
  },
  bottomCtaBar: {
    paddingHorizontal: 32,
    paddingTop: 0,
    paddingBottom: 16,
    backgroundColor: ONBOARDING_DARK.bg,
  },
});
