import React, { useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { TrueSheet, type TrueSheetProps } from '@lodev09/react-native-true-sheet';
import { colors, fonts } from '../theme';

interface ShortSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  scrollableRef?: TrueSheetProps['scrollableRef'];
  maxContentHeight?: number;
  children: React.ReactNode;
}

/** Native auto-sized bottom sheet wrapper synced to React `visible` state via ref. */
export function ShortSheet({
  visible,
  onClose,
  title,
  actionLabel,
  onAction,
  actionDisabled = false,
  scrollableRef,
  maxContentHeight,
  children,
}: ShortSheetProps) {
  const sheetRef = useRef<TrueSheet>(null);
  const isPresentedRef = useRef(false);

  useEffect(() => {
    if (visible) {
      if (!isPresentedRef.current) {
        isPresentedRef.current = true;
        sheetRef.current?.present().catch(() => {
          isPresentedRef.current = false;
        });
      }
    } else if (isPresentedRef.current) {
      isPresentedRef.current = false;
      sheetRef.current?.dismiss().catch(() => {});
    }
  }, [visible]);

  return (
    <TrueSheet
      ref={sheetRef}
      detents={['auto']}
      grabber={true}
      cornerRadius={24}
      backgroundColor={colors.bgSecondary}
      backgroundStyle={{ backgroundColor: colors.bgSecondary }}
      scrollableRef={scrollableRef}
      maxContentHeight={maxContentHeight}
      onDidPresent={() => {
        isPresentedRef.current = true;
      }}
      onDidDismiss={() => {
        isPresentedRef.current = false;
        onClose();
      }}
    >
      <View style={styles.content}>
        <View style={styles.headerRow}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {actionLabel && onAction ? (
            <TouchableOpacity
              onPress={onAction}
              disabled={actionDisabled}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={actionLabel}
              accessibilityState={{ disabled: actionDisabled }}
            >
              <Text style={[styles.actionText, actionDisabled && styles.actionDisabled]}>
                {actionLabel}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {children}
      </View>
    </TrueSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 32,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  title: {
    flex: 1,
    fontSize: 18,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
    letterSpacing: -0.3,
    marginRight: 12,
  },
  actionText: {
    fontSize: 16,
    fontFamily: fonts.bold,
    color: colors.maroon,
  },
  actionDisabled: {
    opacity: 0.4,
  },
});
