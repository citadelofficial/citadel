import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { TrueSheet } from '@lodev09/react-native-true-sheet';
import { BlurView } from 'expo-blur';
import { GlassView } from 'expo-glass-effect';
import { ClassCover } from './ClassCover';
import { GlassIconButton, canUseLiquidGlass, useReduceTransparency } from './GlassIconButton';
import { resolveClassImage } from '../data/classImages';
import { supabase } from '../lib/supabase';
import { colors, fonts } from '../theme';
import { tap } from '../utils/haptics';

export interface ClassPreviewTarget {
  code: string;
  title: string;
  teacher?: string | null;
  block?: string | null;
  school?: string | null;
  memberCount: number;
  image?: string | null;
}

interface PreviewUnit {
  title: string;
  noteCount: number;
}

interface PreviewData {
  title: string;
  teacher: string;
  block: string;
  school: string;
  memberCount: number;
  fileCount: number;
  units: PreviewUnit[];
}

interface Props {
  visible: boolean;
  target: ClassPreviewTarget | null;
  isAlreadyAdded: boolean;
  onClose: () => void;
  onJoin: (target: ClassPreviewTarget) => Promise<void> | void;
  onOpenClass?: (target: ClassPreviewTarget) => void;
}

function isMissingPreviewRpc(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === 'PGRST202' || err.code === '42883') return true;
  return /could not find the function|does not exist/i.test(err.message || '');
}

/**
 * Preview sheet shown before joining a class: cover banner, class details,
 * unit summary counts (notes & files), and a prominent Join / Open CTA.
 */
export function ClassPreviewSheet({
  visible,
  target,
  isAlreadyAdded,
  onClose,
  onJoin,
  onOpenClass,
}: Props) {
  const reduceTransparency = useReduceTransparency();
  const useGlass = !reduceTransparency && canUseLiquidGlass();

  const sheetRef = useRef<TrueSheet>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const isPresentedRef = useRef(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [rpcMissing, setRpcMissing] = useState(false);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [joining, setJoining] = useState(false);

  const loadPreview = useCallback(async (classCode: string) => {
    setLoading(true);
    setError(false);
    setRpcMissing(false);
    try {
      const { data, error: rpcError } = await supabase.rpc('get_class_preview', {
        p_code: classCode,
      });

      if (rpcError) {
        if (isMissingPreviewRpc(rpcError)) {
          setRpcMissing(true);
          setPreview(null);
          return;
        }
        setError(true);
        return;
      }

      if (!data || typeof data !== 'object') {
        setError(true);
        return;
      }

      const raw = data as Record<string, any>;
      const rawUnits = Array.isArray(raw.units) ? raw.units : [];
      const units: PreviewUnit[] = rawUnits
        .filter((item): item is Record<string, any> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          title: String(item.title || '').trim() || 'Untitled Unit',
          noteCount: Number(item.note_count) || 0,
        }));

      setPreview({
        title: String(raw.title || '').trim(),
        teacher: String(raw.teacher || '').trim(),
        block: String(raw.block || '').trim(),
        school: String(raw.school || '').trim(),
        memberCount: typeof raw.member_count === 'number' ? raw.member_count : 0,
        fileCount:
          typeof raw.file_count === 'number'
            ? raw.file_count
            : typeof raw.files_count === 'number'
              ? raw.files_count
              : 0,
        units,
      });
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible && target) {
      tap();
      setPreview(null);
      setError(false);
      setRpcMissing(false);
      setJoining(false);
      void loadPreview(target.code);

      if (!isPresentedRef.current) {
        isPresentedRef.current = true;
        sheetRef.current?.present(0).catch(() => {
          isPresentedRef.current = false;
        });
      }
    } else if (isPresentedRef.current) {
      isPresentedRef.current = false;
      sheetRef.current?.dismiss().catch(() => {});
    }
  }, [loadPreview, target, visible]);

  const handleAction = async () => {
    if (!target || joining) return;
    if (isAlreadyAdded) {
      onClose();
      onOpenClass?.(target);
      return;
    }

    setJoining(true);
    try {
      await onJoin(target);
      onClose();
    } finally {
      setJoining(false);
    }
  };

  const title = preview?.title || target?.title || '';
  const teacher = (preview?.teacher ?? target?.teacher ?? '').trim();
  const block = (preview?.block ?? target?.block ?? '').trim();
  const memberCount = preview ? preview.memberCount : (target?.memberCount ?? 0);
  const coverImage = resolveClassImage(target?.image, title);
  const subtitleParts = [teacher, block].filter(Boolean);
  const subtitleText = subtitleParts.join(' · ');
  const memberText = `${memberCount} ${memberCount === 1 ? 'classmate' : 'classmates'}`;
  const headerStatsText = preview
    ? `${memberText} · ${preview.fileCount} ${preview.fileCount === 1 ? 'file' : 'files'}`
    : memberText;

  const ctaLabel = isAlreadyAdded ? 'Open Class' : 'Join Class';
  const ctaContent = (
    <Pressable
      onPress={() => void handleAction()}
      disabled={joining || !target}
      style={({ pressed }) => [styles.ctaPressable, pressed && !joining && { opacity: 0.85 }]}
      accessibilityRole="button"
      accessibilityLabel={ctaLabel}
      accessibilityState={{ disabled: joining || !target, busy: joining }}
    >
      {joining ? (
        <ActivityIndicator size="small" color={colors.cream} />
      ) : (
        <Text style={styles.ctaText}>{ctaLabel}</Text>
      )}
    </Pressable>
  );

  return (
    <TrueSheet
      ref={sheetRef}
      detents={[0.5, 1]}
      grabber
      dismissible={!joining}
      cornerRadius={24}
      backgroundColor={useGlass ? undefined : colors.bgSecondary}
      backgroundStyle={useGlass ? undefined : { backgroundColor: colors.bgSecondary }}
      style={styles.sheet}
      scrollableRef={scrollRef}
      scrollableOptions={{ scrollingExpandsSheet: false }}
      onDidPresent={() => {
        isPresentedRef.current = true;
      }}
      onDidDismiss={() => {
        isPresentedRef.current = false;
        onClose();
      }}
      accessibilityOptions={{ paneTitle: title || 'Class Preview' }}
    >
      <View style={[styles.sheetContent, !useGlass && styles.sheetContentOpaque]}>
        <View style={styles.headerRow}>
          <GlassIconButton
            icon="close"
            sfSymbol="xmark"
            onPress={onClose}
            accessibilityLabel="Close preview"
            size={44}
          />
          <View style={styles.headerSpacer} />
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <ClassCover
            image={coverImage}
            title={title}
            style={styles.coverBanner}
            iconSize="small"
          />

          <View style={styles.metaBlock}>
            <Text style={styles.title}>{title}</Text>
            {subtitleText ? <Text style={styles.subtitle}>{subtitleText}</Text> : null}
            <Text style={styles.members}>{headerStatsText}</Text>
          </View>

          {!rpcMissing && (
            <View style={styles.unitsSection}>
              <Text style={styles.sectionLabel}>Units</Text>
              {loading ? (
                <View style={[styles.groupedCard, useGlass && styles.groupedCardGlass, styles.stateCard]}>
                  <ActivityIndicator size="small" color={colors.maroon} />
                </View>
              ) : error ? (
                <View style={[styles.groupedCard, useGlass && styles.groupedCardGlass, styles.errorCard]}>
                  <Text style={styles.errorText}>Couldn't load a preview.</Text>
                  {target && (
                    <TouchableOpacity
                      style={styles.retryBtn}
                      onPress={() => void loadPreview(target.code)}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel="Retry loading preview"
                    >
                      <Text style={styles.retryText}>Retry</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : !preview || preview.units.length === 0 ? (
                <View style={[styles.groupedCard, useGlass && styles.groupedCardGlass, styles.stateCard]}>
                  <Text style={styles.emptyText}>No notes yet. Be the first to add some.</Text>
                </View>
              ) : (
                <View style={[styles.groupedCard, useGlass && styles.groupedCardGlass]}>
                  {preview.units.map((unit, index) => (
                    <View key={`${unit.title}-${index}`}>
                      {index > 0 && <View style={styles.divider} />}
                      <View style={styles.unitRow}>
                        <Text style={styles.unitTitle} numberOfLines={1}>
                          {unit.title}
                        </Text>
                        <Text style={styles.unitCounts}>
                          {unit.noteCount} {unit.noteCount === 1 ? 'note' : 'notes'}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}
        </ScrollView>

        <View style={[styles.footer, !useGlass && styles.footerOpaque]}>
          {useGlass ? (
            <GlassView
              glassEffectStyle="regular"
              tintColor={colors.maroon}
              isInteractive={!joining}
              style={styles.ctaShell}
            >
              {ctaContent}
            </GlassView>
          ) : !reduceTransparency && Platform.OS === 'ios' ? (
            <BlurView
              intensity={70}
              tint="dark"
              style={[styles.ctaShell, { backgroundColor: 'rgba(115, 10, 10, 0.92)' }]}
            >
              {ctaContent}
            </BlurView>
          ) : (
            <View style={[styles.ctaShell, { backgroundColor: colors.maroon }]}>{ctaContent}</View>
          )}
        </View>
      </View>
    </TrueSheet>
  );
}

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
  },
  sheetContent: {
    flex: 1,
    paddingTop: 22,
    paddingBottom: 20,
  },
  sheetContentOpaque: {
    backgroundColor: colors.bgSecondary,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    height: 44,
    marginBottom: 8,
  },
  headerSpacer: {
    width: 44,
    height: 44,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  coverBanner: {
    width: '100%',
    height: 140,
    borderRadius: 16,
  },
  metaBlock: {
    marginTop: 14,
    gap: 4,
  },
  title: {
    fontSize: 22,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 15,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
  },
  members: {
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
    marginTop: 2,
  },
  unitsSection: {
    marginTop: 20,
  },
  sectionLabel: {
    fontSize: 13,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  groupedCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(60, 60, 67, 0.14)',
  },
  groupedCardGlass: {
    backgroundColor: 'rgba(255, 255, 255, 0.82)',
  },
  stateCard: {
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  errorCard: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  retryBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(115, 10, 10, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    fontSize: 13,
    fontFamily: fonts.bold,
    color: colors.maroon,
  },
  emptyText: {
    fontSize: 14,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  unitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  unitTitle: {
    flex: 1,
    fontSize: 15,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
  },
  unitCounts: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(60, 60, 67, 0.16)',
    marginLeft: 16,
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(60, 60, 67, 0.16)',
  },
  footerOpaque: {
    backgroundColor: colors.bgSecondary,
  },
  ctaShell: {
    width: '100%',
    height: 50,
    borderRadius: 25,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaPressable: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: {
    fontSize: 16,
    fontFamily: fonts.bold,
    color: colors.cream,
  },
});
