import React, { useCallback, useRef } from 'react';
import {
  Animated,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { fonts } from '../theme';
import { tap } from '../utils/haptics';

const ACTION_WIDTH = 88;

interface SwipeableRowProps {
  children: React.ReactNode;
  onDelete: () => void;
  onOpen?: (close: () => void) => void;
  onClose?: () => void;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}

/** Left-swipeable row revealing a Delete action with single-open-row coordination. */
export function SwipeableRow({
  children,
  onDelete,
  onOpen,
  onClose,
  borderRadius = 18,
  style,
}: SwipeableRowProps) {
  const translateX = useRef(new Animated.Value(0)).current;
  const offsetRef = useRef(0);
  const isOpenRef = useRef(false);

  const close = useCallback(() => {
    const wasOpen = isOpenRef.current;
    isOpenRef.current = false;
    offsetRef.current = 0;
    Animated.spring(translateX, {
      toValue: 0,
      useNativeDriver: true,
    }).start();
    if (wasOpen) {
      onClose?.();
    }
  }, [translateX, onClose]);

  const callbacksRef = useRef({ onOpen, onClose, close });
  callbacksRef.current = { onOpen, onClose, close };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponderCapture: () => isOpenRef.current,
      onMoveShouldSetPanResponder: (_evt, gs) => {
        if (isOpenRef.current) {
          return Math.abs(gs.dx) > 6 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.5;
        }
        return gs.dx < -8 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.5;
      },
      onPanResponderGrant: () => {
        translateX.stopAnimation((value) => {
          offsetRef.current = value;
        });
      },
      onPanResponderMove: (_evt, gs) => {
        const raw = offsetRef.current + gs.dx;
        const clamped =
          raw > 0
            ? 0
            : raw < -ACTION_WIDTH
              ? -ACTION_WIDTH + (raw + ACTION_WIDTH) * 0.25
              : raw;
        translateX.setValue(clamped);
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_evt, gs) => {
        if (isOpenRef.current && Math.abs(gs.dx) < 6 && Math.abs(gs.dy) < 6) {
          callbacksRef.current.close();
          return;
        }

        const projected = offsetRef.current + gs.dx;
        if (projected < -44 || gs.vx < -0.3) {
          const wasClosed = !isOpenRef.current;
          isOpenRef.current = true;
          offsetRef.current = -ACTION_WIDTH;
          Animated.spring(translateX, {
            toValue: -ACTION_WIDTH,
            useNativeDriver: true,
          }).start();
          if (wasClosed) {
            tap('light');
            callbacksRef.current.onOpen?.(callbacksRef.current.close);
          }
        } else {
          callbacksRef.current.close();
        }
      },
      onPanResponderTerminate: () => {
        if (!isOpenRef.current) {
          callbacksRef.current.close();
        }
      },
    })
  ).current;

  return (
    <View style={[styles.container, { borderRadius }, style]}>
      <TouchableOpacity
        style={[styles.deleteAction, { borderRadius }]}
        onPress={() => {
          close();
          onDelete();
        }}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Delete"
      >
        <Text style={styles.deleteText}>Delete</Text>
      </TouchableOpacity>
      <Animated.View
        {...panResponder.panHandlers}
        style={[styles.foreground, { transform: [{ translateX }] }]}
        accessibilityActions={[{ name: 'delete', label: 'Delete' }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'delete') {
            onDelete();
          }
        }}
      >
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
  },
  deleteAction: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: ACTION_WIDTH,
    backgroundColor: '#d92d20',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteText: {
    color: 'white',
    fontSize: 15,
    fontFamily: fonts.semiBold,
  },
  foreground: {
    width: '100%',
  },
});
