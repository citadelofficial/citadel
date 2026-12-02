import React from 'react';
import { Animated, StyleSheet, useWindowDimensions } from 'react-native';

interface SwipeBackUnderlayProps {
  progress: Animated.Value;
  active: boolean;
  children: React.ReactNode;
}

/** Renders a parallax underlay driven by the active swipe-back progress value. */
export function SwipeBackUnderlay({ progress, active, children }: SwipeBackUnderlayProps) {
  const { width } = useWindowDimensions();
  const safeWidth = Math.max(width, 1);

  const translateX = active
    ? progress.interpolate({
        inputRange: [0, safeWidth],
        outputRange: [-safeWidth * 0.3, 0],
        extrapolate: 'clamp',
      })
    : 0;

  const dimOpacity = active
    ? progress.interpolate({
        inputRange: [0, safeWidth],
        outputRange: [0.1, 0],
        extrapolate: 'clamp',
      })
    : 0;

  return (
    <Animated.View style={[styles.container, { transform: [{ translateX }] }]}>
      {children}
      <Animated.View
        pointerEvents="none"
        style={[styles.dimOverlay, { opacity: dimOpacity }]}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  dimOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000000',
  },
});
