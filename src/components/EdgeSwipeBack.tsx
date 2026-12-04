import React, { useEffect, useLayoutEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  PanResponder,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { tap } from '../utils/haptics';
import { SwipeBackUnderlay } from './SwipeBackUnderlay';

interface EdgeSwipeBackProps {
  onBack: () => void;
  enabled?: boolean;
  progress?: Animated.Value;
  underlay?: React.ReactNode;
  children: React.ReactNode;
}

export const EDGE_HIT_WIDTH = 44;

const SPRING_CONFIG = {
  stiffness: 320,
  damping: 34,
  mass: 1,
  overshootClamping: true,
  restDisplacementThreshold: 0.5,
  restSpeedThreshold: 0.5,
  useNativeDriver: true,
} as const;

/** iOS-style interactive left-edge swipe back gesture for custom-navigated pages. */
export function EdgeSwipeBack({
  onBack,
  enabled = true,
  progress,
  underlay,
  children,
}: EdgeSwipeBackProps) {
  const { width } = useWindowDimensions();
  const internalProgress = useRef(new Animated.Value(0)).current;
  const value = progress ?? internalProgress;
  const edgeStartedRef = useRef(false);
  const didCommitRef = useRef(false);
  const reduceMotionRef = useRef(false);

  const latestRef = useRef({ onBack, enabled, width, value });
  latestRef.current = { onBack, enabled, width, value };

  useLayoutEffect(() => {
    if (!progress) {
      internalProgress.setValue(0);
    }
    return () => {
      if (!progress) {
        internalProgress.setValue(0);
      }
    };
  }, [progress, enabled, internalProgress]);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabledSetting) => {
        if (mounted) reduceMotionRef.current = enabledSetting;
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabledSetting) => {
      reduceMotionRef.current = enabledSetting;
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
          latestRef.current.enabled && evt.nativeEvent.pageX <= EDGE_HIT_WIDTH;
        didCommitRef.current = false;
        return false;
      },
      onMoveShouldSetPanResponder: (_evt, gs) => {
        if (!latestRef.current.enabled || !edgeStartedRef.current) return false;
        if (gs.numberActiveTouches > 1) return false;
        return gs.dx > 10 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.5;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_evt, gs) => {
        if (didCommitRef.current) return;
        const screenWidth = Math.max(latestRef.current.width, 1);
        const animValue = latestRef.current.value;
        if (reduceMotionRef.current) {
          if (gs.dx > screenWidth * 0.4) {
            didCommitRef.current = true;
            tap('light');
            animValue.setValue(0);
            latestRef.current.onBack();
          }
          return;
        }
        animValue.setValue(Math.max(0, gs.dx - 10));
      },
      onPanResponderRelease: (_evt, gs) => {
        edgeStartedRef.current = false;
        if (didCommitRef.current) {
          didCommitRef.current = false;
          return;
        }
        const screenWidth = Math.max(latestRef.current.width, 1);
        const animValue = latestRef.current.value;
        if (gs.dx > screenWidth * 0.4 || gs.vx > 0.35) {
          tap('light');
          if (reduceMotionRef.current) {
            animValue.setValue(0);
            latestRef.current.onBack();
            return;
          }
          Animated.spring(animValue, {
            toValue: screenWidth,
            velocity: gs.vx,
            ...SPRING_CONFIG,
          }).start(() => {
            latestRef.current.onBack();
          });
        } else {
          Animated.spring(animValue, {
            toValue: 0,
            velocity: gs.vx,
            ...SPRING_CONFIG,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        edgeStartedRef.current = false;
        didCommitRef.current = false;
        Animated.spring(latestRef.current.value, {
          toValue: 0,
          ...SPRING_CONFIG,
        }).start();
      },
    })
  ).current;

  return (
    <View collapsable={false} style={styles.root}>
      {underlay ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <SwipeBackUnderlay progress={value} active>
            {underlay}
          </SwipeBackUnderlay>
        </View>
      ) : null}
      <Animated.View
        collapsable={false}
        style={[styles.page, { transform: [{ translateX: value }] }]}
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
