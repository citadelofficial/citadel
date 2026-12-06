import React from 'react';
import { Linking, StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from '../theme';

interface PermissionDeniedBannerProps {
  message: string | null;
  style?: StyleProp<ViewStyle>;
}

/**
 * Inline permission-denied notice with a direct Settings deep-link button (no Alert).
 */
export function PermissionDeniedBanner({ message, style }: PermissionDeniedBannerProps) {
  if (!message) return null;

  return (
    <View style={[styles.row, style]}>
      <Ionicons name="alert-circle-outline" size={16} color={colors.maroon} />
      <Text style={styles.message}>{message}</Text>
      <TouchableOpacity
        onPress={() => Linking.openSettings().catch(() => {})}
        hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
        style={styles.settingsBtn}
        accessibilityRole="button"
        accessibilityLabel="Open Settings"
      >
        <Text style={styles.settingsText}>Settings</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    backgroundColor: '#FFF5ED',
    borderWidth: 1,
    borderColor: colors.warmBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  message: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textPrimary,
  },
  settingsBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: colors.maroon,
  },
  settingsText: {
    fontFamily: fonts.bold,
    fontSize: 12.5,
    color: '#FFFFFF',
  },
});
