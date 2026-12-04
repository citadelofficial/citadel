import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useActiveTask, useReduceTransparency, type ActiveTaskType } from '../lib/activeTaskStore';
import { colors, fonts } from '../theme';
import { select } from '../utils/haptics';

const ACCENT = '#730A0A';
const TRACK = '#DCD4CE';

const INLINE_LABEL: Record<ActiveTaskType, string> = {
  merge: 'Merging',
  autosort: 'Sorting',
  quiz: 'Quiz',
};

interface Props {
  placement: 'inline' | 'expanded' | 'none';
}

export function TaskAccessory({ placement }: Props) {
  const task = useActiveTask();
  const reduceTransparency = useReduceTransparency();
  const animatedProgress = useRef(new Animated.Value(task?.progress ?? 0)).current;

  useEffect(() => {
    if (!task) return;
    Animated.timing(animatedProgress, {
      toValue: task.progress,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [task?.progress, animatedProgress]);

  if (!task) return null;

  const pct = Math.round(task.progress * 100);
  const isInline = placement === 'inline';
  const secondaryColor = reduceTransparency ? '#525252' : 'rgba(17, 17, 17, 0.65)';
  const progressWidth = animatedProgress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
    extrapolate: 'clamp',
  });

  return (
    <Pressable
      style={({ pressed }) => [
        styles.container,
        isInline ? styles.inlineContainer : styles.expandedContainer,
        pressed && styles.pressed,
      ]}
      onPress={() => {
        select();
        task.onPress?.();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${task.title}, ${pct} percent`}
    >
      <View style={styles.row}>
        <View style={styles.badge}>
          <Ionicons name="sparkles" size={16} color="#FFFFFF" />
        </View>

        {isInline ? (
          <Text style={styles.inlineText} numberOfLines={1}>
            {`${INLINE_LABEL[task.type]} · ${pct}%`}
          </Text>
        ) : (
          <>
            <View style={styles.textCol}>
              <Text style={styles.title} numberOfLines={1}>
                {task.title}
              </Text>
              <Text style={[styles.subtitle, { color: secondaryColor }]} numberOfLines={1}>
                {task.subtitle}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={secondaryColor} />
          </>
        )}
      </View>

      <View style={styles.track}>
        <Animated.View style={[styles.fill, { width: progressWidth }]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  expandedContainer: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 6,
  },
  inlineContainer: {
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 5,
  },
  pressed: {
    opacity: 0.78,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  badge: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    fontSize: 15,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
  },
  subtitle: {
    fontSize: 12,
    fontFamily: fonts.regular,
    marginTop: 1,
  },
  inlineText: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
  },
  track: {
    height: 2,
    backgroundColor: TRACK,
    borderRadius: 1,
    overflow: 'hidden',
    marginTop: 6,
  },
  fill: {
    height: 2,
    backgroundColor: ACCENT,
    borderRadius: 1,
  },
});
