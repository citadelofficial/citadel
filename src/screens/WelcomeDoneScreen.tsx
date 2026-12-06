import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import StudentIdCard from '../components/StudentIdCard';
import { ONBOARDING_DARK, OnboardingPrimaryButton } from '../components/OnboardingChrome';
import { fonts } from '../theme';
import { supabase } from '../lib/supabase';
import {
  AVATAR_COLORS,
  DEFAULT_AVATAR_COLOR,
  getContrastInkForAvatar,
  getNameInitials,
} from '../lib/pickAvatar';
import { success as hapticSuccess } from '../utils/haptics';

interface ClassmateAvatar {
  id: string;
  name: string;
  avatarUrl: string | null;
}

interface Props {
  name: string;
  username: string;
  grade: string;
  school: string;
  photoUri?: string | null;
  avatarColor?: string;
  userId?: string | null;
  onAddClasses: () => void;
  onMaybeLater: () => void;
}

export default function WelcomeDoneScreen({
  name,
  username,
  grade,
  school,
  photoUri,
  avatarColor = DEFAULT_AVATAR_COLOR,
  userId,
  onAddClasses,
  onMaybeLater,
}: Props) {
  const [reduceMotion, setReduceMotion] = useState(false);
  const [classmates, setClassmates] = useState<ClassmateAvatar[]>([]);
  const [classmatesCount, setClassmatesCount] = useState(0);

  const cardEntranceOpacity = useRef(new Animated.Value(0)).current;
  const cardEntranceY = useRef(new Animated.Value(12)).current;

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => setReduceMotion(enabled))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      cardEntranceOpacity.setValue(1);
      cardEntranceY.setValue(0);
      return;
    }

    cardEntranceOpacity.setValue(0);
    cardEntranceY.setValue(12);
    Animated.parallel([
      Animated.timing(cardEntranceOpacity, {
        toValue: 1,
        duration: 300,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(cardEntranceY, {
        toValue: 0,
        duration: 300,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();

    const hapticTimer = setTimeout(() => {
      hapticSuccess();
    }, 320);
    return () => clearTimeout(hapticTimer);
  }, [reduceMotion, cardEntranceOpacity, cardEntranceY]);

  useEffect(() => {
    const primarySchool = (school || '').trim();
    if (!primarySchool) return;

    let cancelled = false;
    (async () => {
      try {
        let currentUid = userId ?? null;
        if (!currentUid) {
          const { data: sessionData } = await supabase.auth.getSession();
          currentUid = sessionData?.session?.user?.id ?? null;
        }

        const [byPrimaryRes, byArrayRes] = await Promise.all([
          supabase
            .from('profiles')
            .select('id, display_name, username, avatar_url')
            .eq('school', primarySchool)
            .limit(50),
          supabase
            .from('profiles')
            .select('id, display_name, username, avatar_url')
            .contains('schools', [primarySchool])
            .limit(50),
        ]);

        if (cancelled) return;
        if (byPrimaryRes.error && byArrayRes.error) return;

        const mergedMap = new Map<string, ClassmateAvatar>();
        const rows = [...(byPrimaryRes.data || []), ...(byArrayRes.data || [])];
        for (const row of rows) {
          if (!row?.id || row.id === currentUid) continue;
          const displayName = (row.display_name || row.username || '').trim();
          if (!displayName) continue;
          if (!mergedMap.has(row.id)) {
            mergedMap.set(row.id, {
              id: row.id,
              name: displayName,
              avatarUrl: row.avatar_url || null,
            });
          }
        }

        const allClassmates = Array.from(mergedMap.values());
        setClassmatesCount(allClassmates.length);
        setClassmates(allClassmates.slice(0, 4));
      } catch {
        // Hide quietly on error
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [school, userId]);

  const firstName = useMemo(() => {
    const trimmed = (name || '').trim();
    if (!trimmed) return '';
    return trimmed.split(/\s+/)[0];
  }, [name]);

  const trimmedSchool = (school || '').trim();

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View
          style={[
            styles.cardStage,
            {
              opacity: cardEntranceOpacity,
              transform: [{ translateY: cardEntranceY }],
            },
          ]}
        >
          <StudentIdCard
            name={name}
            username={username}
            grade={grade}
            school={trimmedSchool}
            photoUri={photoUri}
            avatarColor={avatarColor}
            verified
            interactiveTilt
          />
        </Animated.View>

        <View style={styles.textBlock}>
          <Text
            style={styles.headline}
            numberOfLines={2}
            adjustsFontSizeToFit
            minimumFontScale={0.72}
          >
            {firstName ? `You're in, ${firstName}.` : "You're in."}
          </Text>
          <Text style={styles.subtitle}>
            {trimmedSchool ? `Welcome to ${trimmedSchool}.` : 'Your Citadel pass is ready.'}
          </Text>
        </View>

        {classmatesCount > 0 && (
          <View
            style={styles.classmatesRow}
            accessible
            accessibilityLabel={`${classmatesCount} ${classmatesCount === 1 ? 'classmate' : 'classmates'} already here`}
          >
            <View style={styles.avatarsStack}>
              {classmates.map((cm, idx) => {
                const bg = AVATAR_COLORS[idx % AVATAR_COLORS.length];
                const ink = getContrastInkForAvatar(bg);
                const initials = getNameInitials(cm.name) || '?';
                return (
                  <View
                    key={cm.id}
                    style={[
                      styles.classmateAvatarWrap,
                      { marginLeft: idx === 0 ? 0 : -10, zIndex: 10 - idx },
                    ]}
                  >
                    {cm.avatarUrl ? (
                      <Image source={{ uri: cm.avatarUrl }} style={styles.classmateAvatarImg} />
                    ) : (
                      <View style={[styles.classmateAvatarFallback, { backgroundColor: bg }]}>
                        <Text style={[styles.classmateInitials, { color: ink }]}>{initials}</Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
            <Text style={styles.classmatesText}>
              <Text style={styles.classmatesCountStrong}>
                {classmatesCount} {classmatesCount === 1 ? 'classmate' : 'classmates'}
              </Text>{' '}
              already here
            </Text>
          </View>
        )}
      </ScrollView>

      <View style={styles.bottomActions}>
        <OnboardingPrimaryButton
          title="Add My Classes"
          onPress={onAddClasses}
          leadingSymbol="plus"
        />
        <TouchableOpacity
          onPress={onMaybeLater}
          activeOpacity={0.75}
          style={styles.maybeLaterBtn}
          accessibilityRole="button"
          accessibilityLabel="Maybe Later"
        >
          <Text style={styles.maybeLaterText}>Maybe Later</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: ONBOARDING_DARK.bg,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 32,
    paddingTop: 24,
    paddingBottom: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardStage: {
    width: '100%',
    alignItems: 'center',
    marginBottom: 40,
  },
  textBlock: {
    alignItems: 'center',
    gap: 12,
  },
  headline: {
    fontFamily: fonts.serif,
    fontSize: 52,
    lineHeight: 57,
    color: ONBOARDING_DARK.ink,
    textAlign: 'center',
    letterSpacing: -0.5,
  },
  subtitle: {
    fontFamily: fonts.regular,
    fontSize: 17,
    lineHeight: 24,
    color: ONBOARDING_DARK.muted,
    textAlign: 'center',
  },
  classmatesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 32,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: ONBOARDING_DARK.surface,
    borderWidth: 1,
    borderColor: ONBOARDING_DARK.border,
  },
  avatarsStack: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  classmateAvatarWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: ONBOARDING_DARK.bg,
    overflow: 'hidden',
  },
  classmateAvatarImg: {
    width: '100%',
    height: '100%',
  },
  classmateAvatarFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  classmateInitials: {
    fontFamily: fonts.bold,
    fontSize: 11,
  },
  classmatesText: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: ONBOARDING_DARK.muted,
  },
  classmatesCountStrong: {
    fontFamily: fonts.semiBold,
    color: ONBOARDING_DARK.ink,
  },
  bottomActions: {
    paddingHorizontal: 32,
    paddingBottom: 16,
    gap: 8,
  },
  maybeLaterBtn: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  maybeLaterText: {
    fontFamily: fonts.semiBold,
    fontSize: 15,
    color: ONBOARDING_DARK.muted,
  },
});
