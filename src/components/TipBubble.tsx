import React from 'react';
import { StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from '../theme';

interface TipBubbleProps {
  visible: boolean;
  title: string;
  body: string;
  onDismiss: () => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * Compact one-time contextual tip bubble rendered next to its target feature.
 */
export function TipBubble({ visible, title, body, onDismiss, style }: TipBubbleProps) {
  if (!visible) return null;

  return (
    <View style={[styles.bubble, style]} accessibilityRole="text">
      <View style={styles.iconBadge}>
        <Ionicons name="sparkles" size={14} color={colors.maroon} />
      </View>
      <View style={styles.textCol}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>{body}</Text>
      </View>
      <TouchableOpacity
        onPress={onDismiss}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        style={styles.closeBtn}
        accessibilityRole="button"
        accessibilityLabel={`Close ${title} tip`}
      >
        <Ionicons name="close" size={15} color={colors.textTertiary} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.warmBorder,
    paddingHorizontal: 12,
    paddingVertical: 11,
    shadowColor: colors.maroon,
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  iconBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: colors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  textCol: {
    flex: 1,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 13.5,
    color: colors.textPrimary,
    marginBottom: 2,
  },
  body: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  closeBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
