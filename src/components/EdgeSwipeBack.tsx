import React, { useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  PanResponder,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { colors } from '../theme';
import { tap } from '../utils/haptics';

interface EdgeSwipeBackProps {
  onBack: () => void;
  enabled?: boolean;
  children: React.ReactNode;
}

/** iOS-style interactive left-edge swipe back gesture for custom-navigated pages. */
export function EdgeSwipeBack({ onBack, enabled = true, children }: EdgeSwipeBackProps) {
  const { width } = useWindowDimensions();
  const translateX = useRef(new Animated.Value(0)).current;
  const edgeStartedRef = useRef(false);
  const didCommitRef = useRef(false);
  const reduceMotionRef = useRef(false);

  const latestRef = useRef({ onBack, enabled, width });
  latestRef.current = { onBack, enabled, width };

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (mounted) reduceMotionRef.current = value;
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      reduceMotionRef.current = value;
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponderCapture: (evt) => {
        edgeStartedRef.current =
          latestRef.current.enabled && evt.nativeEvent.pageX <= 24;
        didCommitRef.current = false;
        return false;
      },
      onMoveShouldSetPanResponderCapture: (_evt, gs) => {
        if (!latestRef.current.enabled || !edgeStartedRef.current) return false;
        return gs.dx > 6 && Math.abs(gs.dx) > Math.abs(gs.dy);
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_evt, gs) => {
        if (didCommitRef.current) return;
        const screenWidth = Math.max(latestRef.current.width, 1);
        if (reduceMotionRef.current) {
          if (gs.dx > screenWidth * 0.35) {
            didCommitRef.current = true;
            tap('light');
            translateX.setValue(0);
            latestRef.current.onBack();
          }
          return;
        }
        translateX.setValue(Math.max(0, gs.dx));
      },
      onPanResponderRelease: (_evt, gs) => {
        edgeStartedRef.current = false;
        if (didCommitRef.current) {
          didCommitRef.current = false;
          return;
        }
        const screenWidth = Math.max(latestRef.current.width, 1);
        if (gs.dx > screenWidth * 0.35 || gs.vx > 0.5) {
          tap('light');
          if (reduceMotionRef.current) {
            translateX.setValue(0);
            latestRef.current.onBack();
            return;
          }
          Animated.timing(translateX, {
            toValue: screenWidth,
            duration: 220,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(() => {
            latestRef.current.onBack();
            translateX.setValue(0);
          });
        } else {
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        edgeStartedRef.current = false;
        didCommitRef.current = false;
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  const backdropOpacity = translateX.interpolate({
    inputRange: [0, Math.max(width, 1)],
    outputRange: [0.12, 0],
    extrapolate: 'clamp',
  });

  return (
    <View style={styles.root}>
      <View
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.bgPrimary }]}
        pointerEvents="none"
      />
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: '#000', opacity: backdropOpacity },
        ]}
        pointerEvents="none"
      />
      <Animated.View
        style={[styles.page, { transform: [{ translateX }] }]}
        {...(enabled ? panResponder.panHandlers : {})}
      >
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  page: {
    flex: 1,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: -4, height: 0 },
  },
});
