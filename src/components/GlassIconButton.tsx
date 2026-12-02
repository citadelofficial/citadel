import React, { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import {
  GlassContainer,
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from 'expo-glass-effect';
import { colors } from '../theme';
import { select } from '../utils/haptics';

interface GlassIconButtonProps {
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  accessibilityLabel: string;
  size?: number;
  tint?: string;
}

interface GlassGroupProps {
  children: React.ReactNode;
  spacing?: number;
  style?: StyleProp<ViewStyle>;
}

function useReduceTransparency() {
  const [reduceTransparency, setReduceTransparency] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceTransparencyEnabled()
      .then((enabled) => {
        if (mounted) setReduceTransparency(enabled);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', (enabled) => {
      setReduceTransparency(enabled);
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  return reduceTransparency;
}

function canUseLiquidGlass() {
  return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
}

/** Floating circular icon button using iOS 26 Liquid Glass with blur and Reduce Transparency fallbacks. */
export function GlassIconButton({
  icon,
  onPress,
  accessibilityLabel,
  size = 44,
  tint,
}: GlassIconButtonProps) {
  const reduceTransparency = useReduceTransparency();
  const useGlass = !reduceTransparency && canUseLiquidGlass();
  const hitSlop = size < 44 ? Math.ceil((44 - size) / 2) : undefined;

  const circleStyle: ViewStyle = {
    width: size,
    height: size,
    borderRadius: size / 2,
    alignItems: 'center',
    justifyContent: 'center',
  };

  const iconEl = <Ionicons name={icon} size={20} color={colors.textPrimary} />;

  return (
    <Pressable
      onPress={() => {
        select();
        onPress();
      }}
      hitSlop={hitSlop}
      style={styles.pressable}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      {reduceTransparency ? (
        <View style={[circleStyle, styles.solidFallback]}>
          {iconEl}
        </View>
      ) : useGlass ? (
        <GlassView
          glassEffectStyle="regular"
          isInteractive
          tintColor={tint}
          style={circleStyle}
        >
          {iconEl}
        </GlassView>
      ) : (
        <BlurView
          tint="systemThinMaterialLight"
          intensity={60}
          style={[circleStyle, styles.blurFallback]}
        >
          {iconEl}
        </BlurView>
      )}
    </Pressable>
  );
}

/** Row container that merges neighboring Liquid Glass controls when available. */
export function GlassGroup({ children, spacing = 8, style }: GlassGroupProps) {
  const reduceTransparency = useReduceTransparency();
  const useGlass = !reduceTransparency && canUseLiquidGlass();

  if (useGlass) {
    return (
      <GlassContainer spacing={spacing} style={[styles.groupRow, { gap: spacing }, style]}>
        {children}
      </GlassContainer>
    );
  }

  return <View style={[styles.groupRow, { gap: spacing }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  pressable: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blurFallback: {
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.06)',
  },
  solidFallback: {
    backgroundColor: colors.bgPrimary,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.06)',
  },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
