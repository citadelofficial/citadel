import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Keyboard,
  KeyboardEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { fonts } from '../theme';

export function useKeyboardTransition(defaultDuration = 250) {
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [keyboardDuration, setKeyboardDuration] = useState(defaultDuration);
  const [reduceMotion, setReduceMotion] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => setReduceMotion(enabled))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const onShow = (e: KeyboardEvent) => {
      const duration = e?.duration && e.duration > 0 ? e.duration : defaultDuration;
      setKeyboardVisible(true);
      setKeyboardDuration(duration);
      if (reduceMotion) {
        progress.setValue(1);
      } else {
        Animated.timing(progress, {
          toValue: 1,
          duration,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }).start();
      }
    };

    const onHide = (e: KeyboardEvent) => {
      const duration = e?.duration && e.duration > 0 ? e.duration : defaultDuration;
      setKeyboardVisible(false);
      setKeyboardDuration(duration);
      if (reduceMotion) {
        progress.setValue(0);
      } else {
        Animated.timing(progress, {
          toValue: 0,
          duration,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }).start();
      }
    };

    const subShow = Keyboard.addListener(showEvent, onShow);
    const subHide = Keyboard.addListener(hideEvent, onHide);
    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, [defaultDuration, progress, reduceMotion]);

  return { keyboardVisible, keyboardDuration, progress, reduceMotion };
}

export const ONBOARDING_DARK = {
  bg: '#121111',
  surface: '#1D1B1B',
  surfaceElevated: '#262323',
  border: 'rgba(255, 250, 245, 0.12)',
  borderStrong: 'rgba(255, 250, 245, 0.28)',
  ink: '#fffaf5',
  muted: 'rgba(255, 250, 245, 0.58)',
  subtle: 'rgba(255, 250, 245, 0.38)',
  maroonAccent: '#A5231E',
  green: '#8FD3A6',
  red: '#FF6B6B',
  caretRed: '#E05A4F',
} as const;

export const TOTAL_PROGRESS_SEGMENTS = 8;

function ProgressSegment({
  filled,
  animateFill,
  reduceMotion,
}: {
  filled: boolean;
  animateFill: boolean;
  reduceMotion: boolean;
}) {
  const anim = useRef(new Animated.Value(filled ? 1 : 0)).current;

  useEffect(() => {
    if (!filled) {
      anim.setValue(0);
      return;
    }
    if (!animateFill || reduceMotion) {
      anim.setValue(1);
      return;
    }
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: 250,
      useNativeDriver: false,
    }).start();
  }, [filled, animateFill, reduceMotion, anim]);

  const widthInterpolate = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <View style={styles.segmentTrack}>
      <Animated.View style={[styles.segmentFill, { width: widthInterpolate }]} />
    </View>
  );
}

export function OnboardingDarkHeader({
  currentSegment = 1,
  totalSegments = TOTAL_PROGRESS_SEGMENTS,
  showProgress = true,
  onBack,
  backLabel = 'Back',
  rightActionLabel,
  onRightAction,
}: {
  currentSegment?: number;
  totalSegments?: number;
  showProgress?: boolean;
  onBack: () => void;
  backLabel?: string;
  rightActionLabel?: string;
  onRightAction?: () => void;
}) {
  const [reduceMotion, setReduceMotion] = useState(false);
  const prevSegmentRef = useRef(currentSegment);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => setReduceMotion(enabled))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  const prevSeg = prevSegmentRef.current;
  useEffect(() => {
    prevSegmentRef.current = currentSegment;
  }, [currentSegment]);

  return (
    <View style={styles.headerRow}>
      <Pressable
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel={backLabel}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.72 }]}
      >
        {Platform.OS === 'ios' ? (
          <SymbolView name="chevron.left" size={18} weight="semibold" tintColor={ONBOARDING_DARK.ink} />
        ) : (
          <Text style={styles.backFallback}>‹</Text>
        )}
      </Pressable>

      {showProgress ? (
        <View
          style={styles.progressContainer}
          accessible
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 1, max: totalSegments, now: currentSegment }}
          accessibilityLabel={`Step ${currentSegment} of ${totalSegments}`}
        >
          {Array.from({ length: totalSegments }).map((_, idx) => {
            const segNumber = idx + 1;
            const filled = segNumber <= currentSegment;
            const isNewlyFilled = filled && segNumber > prevSeg;
            return (
              <ProgressSegment
                key={segNumber}
                filled={filled}
                animateFill={isNewlyFilled}
                reduceMotion={reduceMotion}
              />
            );
          })}
        </View>
      ) : (
        <View style={{ flex: 1 }} />
      )}

      {rightActionLabel && onRightAction ? (
        <TouchableOpacity
          onPress={onRightAction}
          accessibilityRole="button"
          accessibilityLabel={rightActionLabel}
          activeOpacity={0.7}
          style={styles.rightActionBtn}
        >
          <Text style={styles.rightActionText}>{rightActionLabel}</Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.headerSpacer} />
      )}
    </View>
  );
}

export function OnboardingPrimaryButton({
  title,
  onPress,
  disabled = false,
  loading = false,
  trailingSymbol,
  leadingSymbol,
  maxFontSizeMultiplier,
  accessibilityLabel,
  style,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  trailingSymbol?: string;
  leadingSymbol?: string;
  maxFontSizeMultiplier?: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const isDisabled = disabled || loading;

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={[
        styles.primaryBtn,
        isDisabled && styles.primaryBtnDisabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={ONBOARDING_DARK.bg} />
      ) : (
        <View style={styles.primaryBtnInner}>
          {leadingSymbol && Platform.OS === 'ios' && (
            <SymbolView name={leadingSymbol as any} size={18} weight="semibold" tintColor={ONBOARDING_DARK.bg} />
          )}
          <Text
            style={styles.primaryBtnText}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
          >
            {title}
          </Text>
          {trailingSymbol && Platform.OS === 'ios' && (
            <SymbolView name={trailingSymbol as any} size={17} weight="semibold" tintColor={ONBOARDING_DARK.bg} />
          )}
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 8,
    gap: 12,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backFallback: {
    color: ONBOARDING_DARK.ink,
    fontSize: 24,
    fontFamily: fonts.bold,
    lineHeight: 26,
  },
  progressContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  segmentTrack: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 250, 245, 0.14)',
    overflow: 'hidden',
  },
  segmentFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: ONBOARDING_DARK.ink,
  },
  rightActionBtn: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 6,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  rightActionText: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
    color: ONBOARDING_DARK.muted,
  },
  headerSpacer: {
    width: 44,
    height: 44,
  },
  primaryBtn: {
    minHeight: 50,
    borderRadius: 28,
    backgroundColor: ONBOARDING_DARK.ink,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 15,
  },
  primaryBtnDisabled: {
    opacity: 0.35,
  },
  primaryBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: ONBOARDING_DARK.bg,
    letterSpacing: -0.2,
  },
});
