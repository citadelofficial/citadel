import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  Image,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { DeviceMotion } from 'expo-sensors';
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
  /** Enables interactive touch + device-motion tilt, glare, and shadow shift (last onboarding screen). */
  interactiveTilt?: boolean;
}

const CARD_MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' });
const CREAM = '#fffaf5';
const MAX_TILT_DEG = 8;
const RAD_TO_DEG = 180 / Math.PI;

let hasPlayedCardHintWiggle = false;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function shortestAngleDiffRad(current: number, base: number): number {
  let diff = current - base;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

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
  interactiveTilt = false,
}: StudentIdCardProps) {
  const { width: screenWidth } = useWindowDimensions();
  const [reduceMotion, setReduceMotion] = useState(false);
  const reduceMotionRef = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        reduceMotionRef.current = enabled;
        setReduceMotion(enabled);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      reduceMotionRef.current = enabled;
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

  // Normalized tilt values [-1, 1] shared by touch tilt, DeviceMotion, glare, and shadow
  const nxAnim = useRef(new Animated.Value(0)).current;
  const nyAnim = useRef(new Animated.Value(0)).current;
  const shadowXAnim = useRef(new Animated.Value(0)).current;
  const shadowYAnim = useRef(new Animated.Value(8)).current;

  const isTouchingRef = useRef(false);
  const isReturningRef = useRef(false);
  const isWigglingRef = useRef(false);
  const motionAvailableRef = useRef(false);
  const smoothedNxRef = useRef(0);
  const smoothedNyRef = useRef(0);
  const baseBetaRef = useRef<number | null>(null);
  const baseGammaRef = useRef<number | null>(null);
  const wiggleAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const releaseAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const cardSizeRef = useRef({ width: cardWidth, height: cardHeight });
  cardSizeRef.current = { width: cardWidth, height: cardHeight };

  const applyTiltValues = (nx: number, ny: number) => {
    nxAnim.setValue(nx);
    nyAnim.setValue(ny);
    shadowXAnim.setValue(-nx * 10);
    shadowYAnim.setValue(8 + ny * 8);
  };

  // Reset flat whenever Reduce Motion turns on or interactiveTilt turns off
  useEffect(() => {
    if (!interactiveTilt || reduceMotion) {
      wiggleAnimRef.current?.stop();
      releaseAnimRef.current?.stop();
      isTouchingRef.current = false;
      isReturningRef.current = false;
      isWigglingRef.current = false;
      smoothedNxRef.current = 0;
      smoothedNyRef.current = 0;
      baseBetaRef.current = null;
      baseGammaRef.current = null;
      applyTiltValues(0, 0);
    }
  }, [interactiveTilt, reduceMotion, nxAnim, nyAnim, shadowXAnim, shadowYAnim]);

  // One-time hint wiggle when interactiveTilt mounts (with Reduce Motion off), then motion takes over
  useEffect(() => {
    if (!interactiveTilt || reduceMotion || hasPlayedCardHintWiggle) return;

    const timer = setTimeout(() => {
      if (reduceMotionRef.current || isTouchingRef.current || hasPlayedCardHintWiggle) return;
      hasPlayedCardHintWiggle = true;
      isWigglingRef.current = true;

      const anim = Animated.sequence([
        Animated.parallel([
          Animated.timing(nxAnim, { toValue: 0.45, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(nyAnim, { toValue: 0.22, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(shadowXAnim, { toValue: -4.5, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: false }),
          Animated.timing(shadowYAnim, { toValue: 9.76, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: false }),
        ]),
        Animated.parallel([
          Animated.timing(nxAnim, { toValue: -0.35, duration: 280, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(nyAnim, { toValue: -0.18, duration: 280, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(shadowXAnim, { toValue: 3.5, duration: 280, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
          Animated.timing(shadowYAnim, { toValue: 6.56, duration: 280, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
        ]),
        Animated.parallel([
          Animated.timing(nxAnim, { toValue: smoothedNxRef.current, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.timing(nyAnim, { toValue: smoothedNyRef.current, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.timing(shadowXAnim, { toValue: -smoothedNxRef.current * 10, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
          Animated.timing(shadowYAnim, { toValue: 8 + smoothedNyRef.current * 8, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
        ]),
      ]);
      wiggleAnimRef.current = anim;
      anim.start(() => {
        isWigglingRef.current = false;
        wiggleAnimRef.current = null;
      });
    }, 450);

    return () => {
      clearTimeout(timer);
      wiggleAnimRef.current?.stop();
      wiggleAnimRef.current = null;
      isWigglingRef.current = false;
    };
  }, [interactiveTilt, reduceMotion, nxAnim, nyAnim, shadowXAnim, shadowYAnim]);

  // DeviceMotion listener (mounted + active AppState + available + !reduceMotion)
  useEffect(() => {
    if (!interactiveTilt || reduceMotion) return;

    let isMounted = true;
    let subscription: { remove: () => void } | null = null;

    const removeSensor = () => {
      if (subscription) {
        subscription.remove();
        subscription = null;
      }
      baseBetaRef.current = null;
      baseGammaRef.current = null;
    };

    const startSensor = async () => {
      try {
        const available = await DeviceMotion.isAvailableAsync();
        if (!isMounted || !available || reduceMotionRef.current || AppState.currentState !== 'active') {
          motionAvailableRef.current = available;
          return;
        }
        motionAvailableRef.current = true;
        removeSensor();
        DeviceMotion.setUpdateInterval(16);
        subscription = DeviceMotion.addListener((reading) => {
          const rotation = reading?.rotation;
          if (!rotation || typeof rotation.beta !== 'number' || typeof rotation.gamma !== 'number') {
            return;
          }
          if (baseBetaRef.current === null || baseGammaRef.current === null) {
            baseBetaRef.current = rotation.beta;
            baseGammaRef.current = rotation.gamma;
          } else {
            const diffBeta = shortestAngleDiffRad(rotation.beta, baseBetaRef.current);
            const diffGamma = shortestAngleDiffRad(rotation.gamma, baseGammaRef.current);
            baseBetaRef.current += diffBeta * 0.02;
            baseGammaRef.current += diffGamma * 0.02;
          }

          const degY = clamp(
            shortestAngleDiffRad(rotation.gamma, baseGammaRef.current) * RAD_TO_DEG * 0.6,
            -MAX_TILT_DEG,
            MAX_TILT_DEG
          );
          const degX = clamp(
            -shortestAngleDiffRad(rotation.beta, baseBetaRef.current) * RAD_TO_DEG * 0.6,
            -MAX_TILT_DEG,
            MAX_TILT_DEG
          );

          const targetNx = degY / MAX_TILT_DEG;
          const targetNy = degX / MAX_TILT_DEG;

          smoothedNxRef.current += (targetNx - smoothedNxRef.current) * 0.15;
          smoothedNyRef.current += (targetNy - smoothedNyRef.current) * 0.15;

          if (!isTouchingRef.current && !isReturningRef.current && !isWigglingRef.current) {
            applyTiltValues(smoothedNxRef.current, smoothedNyRef.current);
          }
        });
      } catch {
        motionAvailableRef.current = false;
      }
    };

    if (AppState.currentState === 'active') {
      startSensor();
    }

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        startSensor();
      } else {
        removeSensor();
      }
    });

    return () => {
      isMounted = false;
      appSub.remove();
      removeSensor();
    };
  }, [interactiveTilt, reduceMotion]);

  const panResponder = useMemo(() => {
    const updateTouchTilt = (locationX: number, locationY: number) => {
      const { width, height } = cardSizeRef.current;
      const touchNx = clamp((locationX - width / 2) / (width / 2), -1, 1);
      const touchNy = clamp(-(locationY - height / 2) / (height / 2), -1, 1);
      applyTiltValues(touchNx, touchNy);
    };

    const handleTouchEnd = () => {
      isTouchingRef.current = false;
      if (!interactiveTilt || reduceMotionRef.current) return;
      const restNx = motionAvailableRef.current ? smoothedNxRef.current : 0;
      const restNy = motionAvailableRef.current ? smoothedNyRef.current : 0;
      isReturningRef.current = true;
      const springBack = Animated.parallel([
        Animated.spring(nxAnim, { toValue: restNx, tension: 120, friction: 10, useNativeDriver: true }),
        Animated.spring(nyAnim, { toValue: restNy, tension: 120, friction: 10, useNativeDriver: true }),
        Animated.spring(shadowXAnim, { toValue: -restNx * 10, tension: 120, friction: 10, useNativeDriver: false }),
        Animated.spring(shadowYAnim, { toValue: 8 + restNy * 8, tension: 120, friction: 10, useNativeDriver: false }),
      ]);
      releaseAnimRef.current = springBack;
      springBack.start(() => {
        isReturningRef.current = false;
        releaseAnimRef.current = null;
      });
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: () => interactiveTilt && !reduceMotionRef.current,
      onMoveShouldSetPanResponder: () => interactiveTilt && !reduceMotionRef.current,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        if (!interactiveTilt || reduceMotionRef.current) return;
        isTouchingRef.current = true;
        isReturningRef.current = false;
        isWigglingRef.current = false;
        wiggleAnimRef.current?.stop();
        releaseAnimRef.current?.stop();
        updateTouchTilt(e.nativeEvent.locationX, e.nativeEvent.locationY);
      },
      onPanResponderMove: (e) => {
        if (!interactiveTilt || reduceMotionRef.current || !isTouchingRef.current) return;
        updateTouchTilt(e.nativeEvent.locationX, e.nativeEvent.locationY);
      },
      onPanResponderRelease: handleTouchEnd,
      onPanResponderTerminate: handleTouchEnd,
    });
  }, [interactiveTilt, nxAnim, nyAnim, shadowXAnim, shadowYAnim]);

  const rotateYDeg = nxAnim.interpolate({
    inputRange: [-1, 1],
    outputRange: [`-${MAX_TILT_DEG}deg`, `${MAX_TILT_DEG}deg`],
  });
  const rotateXDeg = nyAnim.interpolate({
    inputRange: [-1, 1],
    outputRange: [`-${MAX_TILT_DEG}deg`, `${MAX_TILT_DEG}deg`],
  });
  const glareTranslateX = nxAnim.interpolate({
    inputRange: [-1, 1],
    outputRange: [-cardWidth * 0.28, cardWidth * 0.28],
  });
  const glareTranslateY = nyAnim.interpolate({
    inputRange: [-1, 1],
    outputRange: [cardHeight * 0.22, -cardHeight * 0.22],
  });
  const glareOpacityX = nxAnim.interpolate({
    inputRange: [-1, 0, 1],
    outputRange: [0.16, 0, 0.16],
  });
  const glareOpacityY = nyAnim.interpolate({
    inputRange: [-1, 0, 1],
    outputRange: [0.12, 0, 0.12],
  });
  const glareOpacity = Animated.add(glareOpacityX, glareOpacityY);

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
      {...(interactiveTilt ? panResponder.panHandlers : {})}
    >
      <Animated.View
        importantForAccessibility="no-hide-descendants"
        style={{
          width: cardWidth,
          height: cardHeight,
          transform: [
            { perspective: 900 },
            { scale: scaleAnim },
            ...(interactiveTilt && !reduceMotion
              ? [{ rotateX: rotateXDeg }, { rotateY: rotateYDeg }]
              : []),
          ],
        }}
      >
        <Animated.View
          style={[
            styles.cardShadowWrapper,
            {
              flex: 1,
              shadowOffset: interactiveTilt && !reduceMotion
                ? ({ width: shadowXAnim, height: shadowYAnim } as any)
                : { width: 0, height: 8 },
            },
          ]}
        >
          <View style={styles.cardSurface}>
            {interactiveTilt && !reduceMotion && (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.glareOverlay,
                  {
                    opacity: glareOpacity,
                    transform: [
                      { translateX: glareTranslateX },
                      { translateY: glareTranslateY },
                      { rotate: '-25deg' },
                    ],
                  },
                ]}
              >
                <LinearGradient
                  colors={[
                    'rgba(255, 250, 245, 0)',
                    'rgba(255, 250, 245, 0.3)',
                    'rgba(255, 250, 245, 0)',
                  ]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={StyleSheet.absoluteFill}
                />
              </Animated.View>
            )}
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
  glareOverlay: {
    position: 'absolute',
    top: -60,
    bottom: -60,
    left: -40,
    right: -40,
    zIndex: 2,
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
