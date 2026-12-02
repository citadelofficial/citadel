import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Animated, Easing, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from '../theme';

type Props = {
  title: string;
  steps: string[];
  activeStep?: number;   // pass real progress when you have it
  stepMs?: number;       // otherwise auto-advance, default 1400
  visible: boolean;
  compact?: boolean;
  subtitle?: string;
  finished?: boolean;
  overlay?: boolean;
};

function StepRow({
  label,
  status,
  compact,
}: {
  label: string;
  status: 'done' | 'active' | 'pending';
  compact?: boolean;
}) {
  const labelOpacity = useRef(new Animated.Value(status === 'active' ? 0.3 : 1)).current;

  useEffect(() => {
    if (status === 'active') {
      labelOpacity.setValue(0.25);
      Animated.timing(labelOpacity, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else {
      labelOpacity.setValue(1);
    }
  }, [status, labelOpacity]);

  const iconName: keyof typeof Ionicons.glyphMap =
    status === 'done'
      ? 'checkmark-circle'
      : status === 'active'
        ? 'sparkles'
        : 'ellipse-outline';

  const activeColor = status === 'pending' ? colors.textTertiary : colors.maroon;

  return (
    <View style={[s.row, compact && s.rowCompact]}>
      <Ionicons name={iconName} size={compact ? 16 : 18} color={activeColor} />
      <Animated.Text
        style={[
          s.label,
          compact && s.labelCompact,
          status === 'pending' && { color: colors.textTertiary },
          { opacity: labelOpacity },
        ]}
      >
        {label}
      </Animated.Text>
    </View>
  );
}

export default function AIWorkingSteps({
  title,
  steps,
  activeStep,
  stepMs = 1400,
  visible,
  compact = false,
  subtitle,
  finished = false,
  overlay = false,
}: Props) {
  const [shown, setShown] = useState(false);
  const [autoStep, setAutoStep] = useState(0);
  const progress = useRef(new Animated.Value(0.12)).current; // goal gradient
  const cardOpacity = useRef(new Animated.Value(0)).current;
  const rawStep = activeStep ?? autoStep;
  const displayStep = finished ? steps.length : rawStep;

  // Spinner delay: only appear if the work takes longer than 300ms
  useEffect(() => {
    if (!visible) {
      setShown(false);
      setAutoStep(0);
      progress.setValue(0.12);
      cardOpacity.setValue(0);
      return;
    }
    const t = setTimeout(() => setShown(true), 300);
    return () => clearTimeout(t);
  }, [visible, progress, cardOpacity]);

  // Soft fade-in when the card appears (< 250ms)
  useEffect(() => {
    if (!shown) return;
    cardOpacity.setValue(0);
    Animated.timing(cardOpacity, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [shown, cardOpacity]);

  // Auto-advance, but never past the last step (it waits there until done)
  useEffect(() => {
    if (!shown || activeStep !== undefined || finished) return;
    const t = setInterval(() => setAutoStep((cur) => Math.min(cur + 1, steps.length - 1)), stepMs);
    return () => clearInterval(t);
  }, [shown, activeStep, steps.length, stepMs, finished]);

  useEffect(() => {
    if (!shown) return;
    if (finished) {
      Animated.timing(progress, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
      return;
    }
    const target = 0.12 + 0.8 * (rawStep / Math.max(steps.length - 1, 1)); // caps at 92% until done
    Animated.timing(progress, {
      toValue: target,
      duration: 500,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [shown, rawStep, steps.length, finished, progress]);

  if (!shown) {
    return overlay && visible
      ? <View style={[StyleSheet.absoluteFill, { zIndex: 9999 }]} pointerEvents="auto" />
      : null;
  }

  const card = (
    <Animated.View style={[s.card, compact && s.cardCompact, { opacity: cardOpacity }]}>
      <Text style={[s.title, compact && s.titleCompact]}>{title}</Text>
      {steps.map((label, i) => {
        const status: 'done' | 'active' | 'pending' =
          i < displayStep ? 'done' : i === displayStep ? 'active' : 'pending';
        return <StepRow key={label} label={label} status={status} compact={compact} />;
      })}
      {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
      <View style={[s.track, compact && s.trackCompact]}>
        <Animated.View
          style={[
            s.fill,
            {
              width: progress.interpolate({
                inputRange: [0, 1],
                outputRange: ['0%', '100%'],
              }),
            },
          ]}
        />
      </View>
    </Animated.View>
  );

  if (overlay) {
    return (
      <Animated.View style={[s.overlayBackdrop, { opacity: cardOpacity }]}>
        {card}
      </Animated.View>
    );
  }

  return card;
}

/**
 * Compact single-row rotating step indicator for inline list items (e.g. quiz generation).
 * Shares the 300ms delay and subtle <250ms fade between steps.
 */
export function AIRotatingStepRow({
  steps,
  stepMs = 1400,
  color = colors.maroon,
  finished = false,
}: {
  steps: string[];
  stepMs?: number;
  color?: string;
  finished?: boolean;
}) {
  const [shown, setShown] = useState(false);
  const [step, setStep] = useState(0);
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const t = setTimeout(() => setShown(true), 300);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!shown || finished) return;
    const t = setInterval(() => setStep((cur) => Math.min(cur + 1, steps.length - 1)), stepMs);
    return () => clearInterval(t);
  }, [shown, steps.length, stepMs, finished]);

  useEffect(() => {
    if (!shown) return;
    fade.setValue(0.25);
    Animated.timing(fade, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [shown, step, finished, fade]);

  if (!shown) {
    return (
      <View style={s.inlineRow}>
        <Text style={s.inlineText}> </Text>
      </View>
    );
  }

  const currentLabel = finished ? steps[steps.length - 1] : `${steps[step]}…`;

  return (
    <Animated.View style={[s.inlineRow, { opacity: fade }]}>
      <Ionicons
        name={finished ? 'checkmark-circle' : 'sparkles'}
        size={15}
        color={color}
      />
      <Text style={s.inlineText}>{currentLabel}</Text>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  overlayBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 9999,
    padding: 24,
  },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: 28,
    padding: 24,
    width: '100%',
    maxWidth: 320,
  },
  cardCompact: {
    backgroundColor: colors.inputBg,
    borderRadius: 16,
    padding: 14,
    maxWidth: undefined,
    borderWidth: 1,
    borderColor: colors.warmBorder,
    marginBottom: 10,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 18,
    color: colors.textPrimary,
    marginBottom: 14,
  },
  titleCompact: {
    fontSize: 15,
    marginBottom: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  rowCompact: {
    gap: 8,
    marginBottom: 7,
  },
  label: {
    fontFamily: fonts.medium,
    fontSize: 14,
    color: colors.textPrimary,
    flexShrink: 1,
  },
  labelCompact: {
    fontSize: 13,
  },
  subtitle: {
    fontFamily: fonts.medium,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
    marginBottom: 4,
  },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.warmBorder,
    marginTop: 6,
    overflow: 'hidden',
  },
  trackCompact: {
    height: 5,
    borderRadius: 2.5,
    marginTop: 4,
  },
  fill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.maroon,
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inlineText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.textSecondary,
    flexShrink: 1,
  },
});
