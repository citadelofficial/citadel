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
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { BlurView } from 'expo-blur';
import {
  GlassContainer,
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from 'expo-glass-effect';
import { colors } from '../theme';
import { select, tap } from '../utils/haptics';

interface GlassIconButtonProps {
  icon: keyof typeof Ionicons.glyphMap;
  sfSymbol?: SFSymbol;
  onPress: () => void;
  accessibilityLabel: string;
  size?: number;
  tint?: string;
  haptic?: 'select' | 'light';
}

interface GlassGroupProps {
  children: React.ReactNode;
  spacing?: number;
  style?: StyleProp<ViewStyle>;
}

const DEFAULT_SF_SYMBOLS: Partial<Record<keyof typeof Ionicons.glyphMap, SFSymbol>> = {
  'chevron-back': 'chevron.left',
  pencil: 'pencil',
};

export function useReduceTransparency(): boolean {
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

export function canUseLiquidGlass(): boolean {
  return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
}

/** Floating circular icon button using iOS 26 Liquid Glass with blur and Reduce Transparency fallbacks. */
export function GlassIconButton({
  icon,
  sfSymbol,
  onPress,
  accessibilityLabel,
  size = 44,
  tint,
  haptic = 'light',
}: GlassIconButtonProps) {
  const reduceTransparency = useReduceTransparency();
  const useGlass = !reduceTransparency && canUseLiquidGlass();
  const hitSlop = size < 44 ? Math.ceil((44 - size) / 2) : undefined;
  const resolvedSymbol = sfSymbol ?? DEFAULT_SF_SYMBOLS[icon];

  const circleStyle: ViewStyle = {
    width: size,
    height: size,
    borderRadius: size / 2,
    alignItems: 'center',
    justifyContent: 'center',
  };

  const fallbackIcon = <Ionicons name={icon} size={18} color={colors.textPrimary} />;
  const iconEl = resolvedSymbol ? (
    <SymbolView
      name={resolvedSymbol}
      size={17}
      weight="semibold"
      tintColor={colors.textPrimary}
      fallback={fallbackIcon}
    />
  ) : (
    fallbackIcon
  );

  return (
    <Pressable
      onPress={() => {
        if (haptic === 'light') tap('light');
        else select();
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
          tint="systemChromeMaterial"
          intensity={40}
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
    borderColor: 'rgba(255,255,255,0.35)',
  },
  solidFallback: {
    backgroundColor: '#fffaf5',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
