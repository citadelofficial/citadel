import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { colors, fonts } from '../theme';

interface SheetHeaderProps {
  title: string;
  onCancel: () => void;
  cancelLabel?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  actionColor?: string;
}

export function SheetHeader({
  title,
  onCancel,
  cancelLabel = 'Cancel',
  actionLabel,
  onAction,
  actionDisabled = false,
  actionColor = colors.maroon,
}: SheetHeaderProps) {
  return (
    <View style={styles.header}>
      <TouchableOpacity
        onPress={onCancel}
        hitSlop={10}
        style={styles.sideBtn}
        accessibilityRole="button"
        accessibilityLabel={cancelLabel}
      >
        <Text style={styles.cancelText}>{cancelLabel}</Text>
      </TouchableOpacity>
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      {actionLabel && onAction ? (
        <TouchableOpacity
          onPress={onAction}
          disabled={actionDisabled}
          hitSlop={10}
          style={[styles.sideBtn, styles.sideBtnRight]}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          accessibilityState={{ disabled: actionDisabled }}
        >
          <Text
            style={[
              styles.actionText,
              { color: actionColor },
              actionDisabled && styles.actionDisabled,
            ]}
          >
            {actionLabel}
          </Text>
        </TouchableOpacity>
      ) : (
        <View style={[styles.sideBtn, styles.sideBtnRight]} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.warmBorder,
    backgroundColor: colors.bgSecondary,
  },
  sideBtn: {
    minWidth: 68,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  sideBtnRight: {
    alignItems: 'flex-end',
  },
  cancelText: {
    fontSize: 16,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
    marginHorizontal: 8,
  },
  actionText: {
    fontSize: 16,
    fontFamily: fonts.bold,
  },
  actionDisabled: {
    opacity: 0.4,
  },
});
