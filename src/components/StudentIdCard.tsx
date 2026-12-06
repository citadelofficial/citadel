import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Platform,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { fonts } from '../theme';
import {
  DEFAULT_AVATAR_COLOR,
  deriveClassOf,
  getContrastInkForAvatar,
  getNameInitials,
} from '../lib/pickAvatar';
import { select as hapticSelect } from '../utils/haptics';

export type StudentIdActiveField = 'name' | 'username' | 'grade' | 'school' | 'photo' | null;

export interface StudentIdCardProps {
  name: string;
  username: string;
  grade: string;
  school: string;
  photoUri?: string | null;
  avatarColor?: string;
  activeField?: StudentIdActiveField;
  verified?: boolean;
  compact?: boolean;
  /** Explicit scale override (e.g. 0.72 or 0.56 while keyboard is open); animates cleanly. */
  scale?: number;
  scaleDurationMs?: number;
  /** Used to fire subtle confirmation haptic at most once per step/field fill. */
  liveStepKey?: number | string;
}

const CARD_MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' });
const CREAM = '#fffaf5';

export default function StudentIdCard({
  name,
  username,
  grade,
  school,
  photoUri,
  avatarColor = DEFAULT_AVATAR_COLOR,
  activeField = null,
  verified = false,
  compact = false,
  scale,
  scaleDurationMs = 250,
  liveStepKey,
}: StudentIdCardProps) {
  const { width: screenWidth } = useWindowDimensions();
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => setReduceMotion(enabled))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      setReduceMotion(enabled);
    });
    return () => sub.remove();
  }, []);

  const cardWidth = Math.min(400, Math.max(260, screenWidth - 80));
  const cardHeight = Math.round((cardWidth * 540) / 900);
  const scaleFactor = scale ?? (compact ? 0.72 : 1);
  const targetWrapperHeight = Math.round(cardHeight * scaleFactor);

  const scaleAnim = useRef(new Animated.Value(scaleFactor)).current;
  const wrapperHeightAnim = useRef(new Animated.Value(targetWrapperHeight)).current;

  useEffect(() => {
    if (reduceMotion) {
      scaleAnim.setValue(scaleFactor);
      wrapperHeightAnim.setValue(targetWrapperHeight);
      return;
    }
    Animated.parallel([
      Animated.timing(scaleAnim, {
        toValue: scaleFactor,
        duration: scaleDurationMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(wrapperHeightAnim, {
        toValue: targetWrapperHeight,
        duration: scaleDurationMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
    ]).start();
  }, [scaleFactor, targetWrapperHeight, scaleDurationMs, reduceMotion, scaleAnim, wrapperHeightAnim]);

  const trimmedName = (name || '').trim();
  const trimmedUsername = (username || '').trim().replace(/^@+/, '');
  const classOf = useMemo(() => deriveClassOf(grade), [grade]);
  const trimmedSchool = (school || '').trim();
  const initials = useMemo(() => getNameInitials(trimmedName), [trimmedName]);
  const avatarInk = useMemo(() => getContrastInkForAvatar(avatarColor), [avatarColor]);

  // Empty -> filled 180ms cross-fade (no spring pop)
  const nameOpacity = useRef(new Animated.Value(1)).current;
  const usernameOpacity = useRef(new Animated.Value(1)).current;
  const gradeOpacity = useRef(new Animated.Value(1)).current;
  const schoolOpacity = useRef(new Animated.Value(1)).current;
  const verifiedOpacity = useRef(new Animated.Value(verified ? 1 : 0)).current;

  const prevFilled = useRef({
    name: Boolean(trimmedName),
    username: Boolean(trimmedUsername),
    grade: Boolean(classOf),
    school: Boolean(trimmedSchool),
    photo: Boolean(photoUri),
  });
  const lastHapticKey = useRef<string | null>(null);

  const triggerFillFeedback = (field: string, animValue?: Animated.Value) => {
    if (animValue) {
      if (reduceMotion) {
        animValue.setValue(1);
      } else {
        animValue.setValue(0.25);
        Animated.timing(animValue, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }).start();
      }
    }
    const key = `${liveStepKey ?? 's'}:${field}`;
    if (lastHapticKey.current !== key) {
      lastHapticKey.current = key;
      hapticSelect();
    }
  };

  useEffect(() => {
    const nowFilled = Boolean(trimmedName);
    if (nowFilled && !prevFilled.current.name) {
      triggerFillFeedback('name', nameOpacity);
    }
    prevFilled.current.name = nowFilled;
  }, [trimmedName]);

  useEffect(() => {
    const nowFilled = Boolean(trimmedUsername);
    if (nowFilled && !prevFilled.current.username) {
      triggerFillFeedback('username', usernameOpacity);
    }
    prevFilled.current.username = nowFilled;
  }, [trimmedUsername]);

  useEffect(() => {
    const nowFilled = Boolean(classOf);
    if (nowFilled && !prevFilled.current.grade) {
      triggerFillFeedback('grade', gradeOpacity);
    }
    prevFilled.current.grade = nowFilled;
  }, [classOf]);

  useEffect(() => {
    const nowFilled = Boolean(trimmedSchool);
    if (nowFilled && !prevFilled.current.school) {
      triggerFillFeedback('school', schoolOpacity);
    }
    prevFilled.current.school = nowFilled;
  }, [trimmedSchool]);

  useEffect(() => {
    const nowFilled = Boolean(photoUri);
    if (nowFilled && !prevFilled.current.photo) {
      triggerFillFeedback('photo');
    }
    prevFilled.current.photo = nowFilled;
  }, [photoUri]);

  useEffect(() => {
    if (!verified) {
      verifiedOpacity.setValue(0);
      return;
    }
    if (reduceMotion) {
      verifiedOpacity.setValue(1);
      return;
    }
    verifiedOpacity.setValue(0);
    const timer = setTimeout(() => {
      Animated.timing(verifiedOpacity, {
        toValue: 1,
        duration: 240,
        useNativeDriver: true,
      }).start();
    }, 320);
    return () => clearTimeout(timer);
  }, [verified, reduceMotion, verifiedOpacity]);

  const accessibilitySummary = useMemo(() => {
    const parts = [
      trimmedName ? `Name ${trimmedName}` : 'Name not entered',
      trimmedUsername ? `Username @${trimmedUsername}` : 'Username not entered',
      classOf ? `Class of ${classOf}` : 'Class year not selected',
      trimmedSchool ? `School ${trimmedSchool}` : 'School not selected',
    ];
    if (verified) parts.push('Verified');
    return `Citadel Student ID preview. ${parts.join('. ')}.`;
  }, [classOf, trimmedName, trimmedSchool, trimmedUsername, verified]);

  return (
    <Animated.View
      accessible
      accessibilityRole="summary"
      accessibilityLabel={accessibilitySummary}
      style={[styles.outerStage, { height: wrapperHeightAnim }]}
    >
      <Animated.View
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.cardShadowWrapper,
          {
            width: cardWidth,
            height: cardHeight,
            transform: [{ scale: scaleAnim }],
          },
        ]}
      >
        <View style={styles.cardSurface}>
          <View style={styles.cardInner}>
            {/* Top row */}
            <View style={styles.topRow}>
              <Text style={styles.brandWordmark} numberOfLines={1}>
                Citadel
              </Text>
              {verified ? (
                <Animated.View style={[styles.verifiedPill, { opacity: verifiedOpacity }]}>
                  {Platform.OS === 'ios' && (
                    <SymbolView name="checkmark.seal.fill" size={13} tintColor={CREAM} />
                  )}
                  <Text style={styles.verifiedPillText}>VERIFIED</Text>
                </Animated.View>
              ) : (
                <Text style={styles.studentIdTag}>STUDENT ID</Text>
              )}
            </View>

            {/* Middle row: Avatar + Name/Username */}
            <View style={styles.middleRow}>
              <View style={styles.avatarColumn}>
                <View style={styles.avatarContainer}>
                  {photoUri ? (
                    <Image source={{ uri: photoUri }} style={styles.avatarImage} />
                  ) : initials ? (
                    <View style={[styles.avatarCircle, { backgroundColor: avatarColor || DEFAULT_AVATAR_COLOR }]}>
                      <Text style={[styles.avatarInitials, { color: avatarInk }]}>{initials}</Text>
                    </View>
                  ) : (
                    <View style={styles.avatarEmpty}>
                      {Platform.OS === 'ios' && (
                        <SymbolView name="person.fill" size={28} tintColor="rgba(255,250,245,0.45)" />
                      )}
                    </View>
                  )}
                </View>
                {activeField === 'photo' && <View style={styles.activeUnderlineAvatar} />}
              </View>

              <View style={styles.identityCol}>
                <Animated.View style={[styles.fieldBlockWrap, { opacity: nameOpacity }]}>
                  {trimmedName ? (
                    <Text
                      style={styles.nameValue}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.62}
                    >
                      {trimmedName}
                    </Text>
                  ) : (
                    <View style={styles.namePlaceholderBar} />
                  )}
                  {activeField === 'name' && <View style={styles.activeUnderline} />}
                </Animated.View>

                <Animated.View style={[styles.fieldBlockWrap, { opacity: usernameOpacity, marginTop: 6 }]}>
                  {trimmedUsername ? (
                    <Text style={styles.usernameValue} numberOfLines={1} ellipsizeMode="tail">
                      @{trimmedUsername}
                    </Text>
                  ) : (
                    <View style={styles.usernamePlaceholderBar} />
                  )}
                  {activeField === 'username' && <View style={styles.activeUnderline} />}
                </Animated.View>
              </View>
            </View>

            {/* Divider & Bottom Metadata */}
            <View>
              <View style={styles.divider} />
              <View style={styles.bottomRow}>
                <View style={styles.metaColLeft}>
                  <Text style={styles.metaLabel}>CLASS OF</Text>
                  <Animated.View style={{ opacity: gradeOpacity, marginTop: 2, alignSelf: 'flex-start' }}>
                    {classOf ? (
                      <Text
                        style={styles.metaValue}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.68}
                      >
                        {classOf}
                      </Text>
                    ) : (
                      <View style={styles.metaPlaceholderBarShort} />
                    )}
                    {activeField === 'grade' && <View style={styles.activeUnderline} />}
                  </Animated.View>
                </View>

                <View style={styles.metaColRight}>
                  <Text style={styles.metaLabel}>SCHOOL</Text>
                  <Animated.View style={{ opacity: schoolOpacity, marginTop: 2, alignSelf: 'flex-start', maxWidth: '100%' }}>
                    {trimmedSchool ? (
                      <Text
                        style={styles.metaValue}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.58}
                      >
                        {trimmedSchool}
                      </Text>
                    ) : (
                      <View style={styles.metaPlaceholderBarLong} />
                    )}
                    {activeField === 'school' && <View style={styles.activeUnderline} />}
                  </Animated.View>
                </View>
              </View>
            </View>
          </View>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  outerStage: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  cardShadowWrapper: {
    borderRadius: 24,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  cardSurface: {
    flex: 1,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#730A0A',
    borderWidth: 1,
    borderColor: 'rgba(255, 250, 245, 0.14)',
  },
  cardInner: {
    flex: 1,
    paddingHorizontal: 18,
    paddingVertical: 14,
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandWordmark: {
    fontFamily: fonts.serif,
    fontSize: 26,
    lineHeight: 30,
    color: CREAM,
    letterSpacing: -0.3,
  },
  studentIdTag: {
    fontFamily: CARD_MONO_FONT,
    fontSize: 11,
    letterSpacing: 1.5,
    color: 'rgba(255, 250, 245, 0.78)',
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 250, 245, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 250, 245, 0.3)',
  },
  verifiedPillText: {
    fontFamily: CARD_MONO_FONT,
    fontSize: 10,
    letterSpacing: 1.2,
    color: CREAM,
  },
  middleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarColumn: {
    alignItems: 'center',
  },
  avatarContainer: {
    width: 68,
    height: 68,
  },
  avatarImage: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 250, 245, 0.35)',
  },
  avatarCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 250, 245, 0.3)',
  },
  avatarInitials: {
    fontFamily: fonts.bold,
    fontSize: 24,
    letterSpacing: -0.5,
  },
  avatarEmpty: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(255, 250, 245, 0.12)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 250, 245, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeUnderlineAvatar: {
    width: 36,
    height: 2,
    borderRadius: 1,
    backgroundColor: CREAM,
    marginTop: 4,
  },
  identityCol: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  fieldBlockWrap: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  nameValue: {
    fontFamily: fonts.serif,
    fontSize: 28,
    lineHeight: 32,
    color: CREAM,
    letterSpacing: -0.3,
  },
  namePlaceholderBar: {
    width: 132,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 250, 245, 0.18)',
  },
  usernameValue: {
    fontFamily: fonts.medium,
    fontSize: 16,
    color: 'rgba(255, 250, 245, 0.84)',
  },
  usernamePlaceholderBar: {
    width: 88,
    height: 12,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 250, 245, 0.14)',
  },
  activeUnderline: {
    height: 2,
    borderRadius: 1,
    backgroundColor: CREAM,
    marginTop: 4,
    width: '100%',
    minWidth: 36,
  },
  divider: {
    height: 1,
    backgroundColor: 'rgba(255, 250, 245, 0.18)',
    marginBottom: 8,
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
  },
  metaColLeft: {
    flex: 0.42,
    minWidth: 0,
  },
  metaColRight: {
    flex: 0.58,
    minWidth: 0,
  },
  metaLabel: {
    fontFamily: CARD_MONO_FONT,
    fontSize: 10,
    letterSpacing: 1.2,
    color: 'rgba(255, 250, 245, 0.65)',
  },
  metaValue: {
    fontFamily: fonts.bold,
    fontSize: 18,
    lineHeight: 22,
    color: CREAM,
    letterSpacing: -0.3,
  },
  metaPlaceholderBarShort: {
    width: 56,
    height: 14,
    borderRadius: 7,
    marginTop: 3,
    backgroundColor: 'rgba(255, 250, 245, 0.16)',
  },
  metaPlaceholderBarLong: {
    width: 118,
    height: 14,
    borderRadius: 7,
    marginTop: 3,
    backgroundColor: 'rgba(255, 250, 245, 0.16)',
  },
});
