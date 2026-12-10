import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Dimensions,
  Easing,
  Linking,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts, SpaceGrotesk_400Regular, SpaceGrotesk_500Medium, SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import { InstrumentSerif_400Regular } from '@expo-google-fonts/instrument-serif';
import { SplashScreen } from './src/screens/SplashScreen';
import { OnboardingScreen, OnboardingResultData } from './src/screens/OnboardingScreen';
import { SignInScreen } from './src/screens/SignInScreen';
import WelcomeDoneScreen from './src/screens/WelcomeDoneScreen';
import { DEFAULT_AVATAR_COLOR } from './src/lib/pickAvatar';
import { HomeScreen } from './src/screens/HomeScreen';
import { CourseDetailScreen } from './src/screens/CourseDetailScreen';
import { FilesScreen } from './src/screens/FilesScreen';
import { ScanScreen } from './src/screens/ScanScreen';
import { FriendsScreen } from './src/screens/FriendsScreen';
import { SearchScreen } from './src/screens/SearchScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { PersonProfileScreen } from './src/screens/PersonProfileScreen';
import { InfoPageScreen } from './src/screens/InfoPageScreen';
import { SchoolScreen } from './src/screens/SchoolScreen';
import { invalidateAddClassSchoolCache } from './src/components/AddClassSheet';
import { NativeTabs, isTabScreen, type TabScreen } from './src/components/NativeTabs';
import { EdgeSwipeBack } from './src/components/EdgeSwipeBack';
import { SwipeBackUnderlay } from './src/components/SwipeBackUnderlay';
import type { Screen, FriendData, ClassInvite } from './src/types';
import type { UserData, ClassData, FileData, UnitData } from './src/types';
import { defaultClasses } from './src/data/defaultClasses';
import { supabase } from './src/lib/supabase';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from './src/theme';
import { uploadAvatar } from './src/lib/storage';
import { invokeDeleteAccount } from './src/lib/deleteAccount';
import { signOutFromGoogle } from './src/lib/googleAuth';
import { Session } from '@supabase/supabase-js';
import { sortClassesByBlock, resolveClassImage } from './src/data/classImages';
import { getClassMemberCount, normalizeClassCode } from './src/lib/classCodes';
import { fetchBlockedUserIds } from './src/lib/classSync';
import { appendUserSchools } from './src/lib/schoolUtils';
import { isRecoveryInProgress, setRecoveryInProgress } from './src/lib/passwordRecovery';
import { success, tap, warning, error as hapticError } from './src/utils/haptics';
import {
  CITADEL_TIPS_MIGRATED_KEY,
  CITADEL_TIPS_SEEN_KEY,
  clearSeenTips,
  loadSeenTips,
  markTipSeenInStorage,
  migrateTipsForExistingUsers,
  type TipId,
} from './src/lib/tips';

const SUPPORT_EMAIL = 'my.citadel.official@gmail.com';

type ShortcutItem = {
  id: string;
  type: 'class' | 'school';
  label: string;
  refId?: string;
};

type FriendRequest = {
  id: string;
  from_user_id: string;
  to_user_id: string;
  from_username: string;
  from_display_name: string;
  from_school?: string;
  status: 'pending' | 'accepted' | 'declined';
  created_at: string;
  direction: 'incoming' | 'outgoing';
  to_username?: string;
  to_display_name?: string;
};

export default function App() {
  const [fontsLoaded] = useFonts({
    SpaceGrotesk_400Regular,
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
    InstrumentSerif_400Regular,
  });

  const [currentScreen, setCurrentScreen] = useState<Screen>('splash');
  const currentScreenRef = useRef<Screen>('splash');
  useEffect(() => {
    currentScreenRef.current = currentScreen;
  }, [currentScreen]);
  const [signInOnly, setSignInOnly] = useState(false);
  const [signInSubStep, setSignInSubStep] = useState<'terms' | 'account' | 'verify'>('terms');
  const [signInSubStepKey, setSignInSubStepKey] = useState(0);
  const [onboardingKey, setOnboardingKey] = useState(0);
  const [onboardingInitialStep, setOnboardingInitialStep] = useState(0);
  const [onboardingDraft, setOnboardingDraft] = useState<Partial<OnboardingResultData>>({});
  const [autoOpenAddClass, setAutoOpenAddClass] = useState(false);
  const [navigationHistory, setNavigationHistory] = useState<Screen[]>([]);
  const [userData, setUserData] = useState<UserData>({ name: '', username: '', email: '', grade: '', schools: [], primarySchool: '', profilePicture: null, avatarColor: DEFAULT_AVATAR_COLOR });
  const [classes, setClasses] = useState<ClassData[]>(defaultClasses);
  const [shortcuts, setShortcuts] = useState<ShortcutItem[]>([]);
  const [friends, setFriends] = useState<FriendData[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);
  const [classInvites, setClassInvites] = useState<ClassInvite[]>([]);
  const [unitProgress, setUnitProgress] = useState<Record<string, boolean>>({});
  const [selectedClassId, setSelectedClassId] = useState<string>('1');
  const [newClassBannerId, setNewClassBannerId] = useState<string | null>(null);
  const [aiOptedOut, setAIOptedOut] = useState(false);
  const [selectedPerson, setSelectedPerson] = useState<FriendData | null>(null);
  const [activeInfoPage, setActiveInfoPage] = useState<'help' | 'terms' | 'privacy'>('help');
  const [selectedSchool, setSelectedSchool] = useState<string>('');
  const [pendingChatFriendId, setPendingChatFriendId] = useState<string | null>(null);
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const [messageNotification, setMessageNotification] = useState<{ senderName: string; text: string } | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [authInitialized, setAuthInitialized] = useState(false);
  const [tutorialStep, setTutorialStep] = useState(0);
  const [seenTips, setSeenTips] = useState<TipId[]>([]);
  const [tipsLoaded, setTipsLoaded] = useState(false);
  const [tipsMigrated, setTipsMigrated] = useState(false);
  const [tipsResetVersion, setTipsResetVersion] = useState(0);
  const pendingTutorialRef = useRef(false);
  const pendingWelcomeDoneRef = useRef(false);
  const { width: windowWidth } = useWindowDimensions();
  const screenWidth = windowWidth > 0 ? windowWidth : Dimensions.get('window').width;
  const classBackX = useRef(new Animated.Value(Dimensions.get('window').width)).current;
  const pageBackX = useRef(new Animated.Value(Dimensions.get('window').width)).current;
  const reduceMotionRef = useRef(false);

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
    loadSeenTips().then((tips) => {
      if (mounted) {
        setSeenTips(tips);
        setTipsLoaded(true);
      }
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  // Apple 1.2 & 5.1.1(v) Blocked users
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(new Set());

  // Apple 5.1.2(i) AI Disclosure & Consent
  const aiDeclinedThisSessionRef = useRef(false);

  // Apple 5.1.4 Age gate for social logins
  const [pendingSocialUser, setPendingSocialUser] = useState<{
    userId: string;
    userEmail: string;
    metadata: any;
  } | null>(null);
  const [socialBirthYear, setSocialBirthYear] = useState<number | null>(null);
  const [showSocialBirthYearPicker, setShowSocialBirthYearPicker] = useState(false);
  const [socialAgreedTerms, setSocialAgreedTerms] = useState(false);
  const [socialSubmitting, setSocialSubmitting] = useState(false);
  const [socialDeleteError, setSocialDeleteError] = useState<string | null>(null);
  const [signInInitialError, setSignInInitialError] = useState<string | null>(null);
  const [personModalOpen, setPersonModalOpen] = useState(false);

  // Prevent saving to Supabase until initial data is loaded
  const dataLoadedRef = useRef(false);
  const accountDeletionInProgressRef = useRef(false);
  const authEpochRef = useRef(0);
  // Guards for auto-save: skip saves after load, debounce rapid updates, prevent overlapping saves
  const skipClassesSaveRef = useRef(false);
  const classesSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const classesSavingRef = useRef(false);
  const pendingClassesSaveRef = useRef(false);
  const immediateClassesSaveRef = useRef(false);
  const latestClassesRef = useRef<ClassData[]>(classes);
  latestClassesRef.current = classes;
  const lastSavedClassesRef = useRef<ClassData[]>([]);
  const removeActionOccurredRef = useRef(false);
  const saveClassesRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const removedCodesRef = useRef<Set<string>>(new Set());
  const syncedClassSigRef = useRef<Map<string, string>>(new Map());
  const registeredCodesSessionRef = useRef<Set<string>>(new Set());

  const resetOnboardingState = useCallback((incrementKey = true) => {
    AsyncStorage.multiRemove([
      'citadel_pending_onboarding',
      'citadel_pending_ai_consent',
      'citadel_pending_age_verified',
    ]).catch(() => {});
    pendingWelcomeDoneRef.current = false;
    pendingTutorialRef.current = false;
    setAutoOpenAddClass(false);
    setSignInOnly(false);
    setOnboardingDraft({});
    setOnboardingInitialStep(0);
    setUserData({
      name: '',
      username: '',
      email: '',
      grade: '',
      schools: [],
      primarySchool: '',
      profilePicture: null,
      avatarColor: DEFAULT_AVATAR_COLOR,
    });
    if (incrementKey) {
      setOnboardingKey((k) => k + 1);
    }
  }, []);

  // ═══════════════════════════════════════════
  // AUTH
  // ═══════════════════════════════════════════
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: currentSession }, error }) => {
      if (error) {
        // Invalid or expired refresh token — sign out and start fresh
        console.warn('Auth session error, signing out:', error.message);
        supabase.auth.signOut().catch(() => {});
        setSession(null);
        resetOnboardingState(true);
        setAuthInitialized(true);
        return;
      }
      setSession(currentSession);
      if (currentSession?.user) {
        if (isRecoveryInProgress()) {
          setAuthInitialized(true);
        } else {
          fetchProfile(currentSession.user.id);
        }
      } else {
        setAuthInitialized(true);
      }
    }).catch((err) => {
      console.warn('Auth getSession exception:', err);
      setSession(null);
      resetOnboardingState(true);
      setAuthInitialized(true);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, currentSession) => {
      if (accountDeletionInProgressRef.current) {
        return;
      }
      if (event === 'TOKEN_REFRESHED' && !currentSession) {
        // Refresh token was invalid — sign out cleanly
        console.warn('Token refresh failed, signing out');
        authEpochRef.current += 1;
        setRecoveryInProgress(false);
        supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        setSession(null);
        setNavigationHistory([]);
        resetOnboardingState(true);
        setCurrentScreen('onboarding');
        return;
      }
      setSession(currentSession);
      if (currentSession?.user) {
        const sameLoadedUser =
          sessionRef.current?.user?.id === currentSession.user.id && dataLoadedRef.current;
        if (
          event === 'TOKEN_REFRESHED' ||
          event === 'USER_UPDATED' ||
          sameLoadedUser
        ) {
          return;
        }
        if (!isRecoveryInProgress()) {
          fetchProfile(currentSession.user.id);
        }
      } else {
        authEpochRef.current += 1;
        setClasses([]);
        setShortcuts([]);
        setFriends([]);
        setFriendRequests([]);
        setClassInvites([]);
        setBlockedUserIds(new Set());
        setPendingSocialUser(null);
        setNavigationHistory([]);
        setTipsMigrated(false);
        aiDeclinedThisSessionRef.current = false;
        dataLoadedRef.current = false;
        removedCodesRef.current.clear();
        pendingClassesSaveRef.current = false;
        if (currentScreenRef.current !== 'signin' && currentScreenRef.current !== 'onboarding') {
          resetOnboardingState(true);
          setCurrentScreen('onboarding');
        }
      }
    });

    return () => subscription.unsubscribe();
  }, [resetOnboardingState]);

  // ═══════════════════════════════════════════
  // REAL-TIME SUBSCRIPTIONS + FOREGROUND REFRESH
  // ═══════════════════════════════════════════
  // Use a ref so realtime callbacks always call the latest loader functions
  const sessionRef = useRef(session);
  useEffect(() => { sessionRef.current = session; }, [session]);

  useEffect(() => {
    if (!session?.user?.id) return;
    const userId = session.user.id;

    // Subscribe to friend_requests changes (INSERT, UPDATE, DELETE)
    const frChannel = supabase.channel('friend-requests-realtime')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'friend_requests',
        filter: `to_user_id=eq.${userId}`,
      }, () => {
        loadFriendRequests(userId);
        loadFriends(userId);
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'friend_requests',
        filter: `from_user_id=eq.${userId}`,
      }, () => {
        loadFriendRequests(userId);
        loadFriends(userId);
      })
      .subscribe();

    // Subscribe to class_invites changes
    const ciChannel = supabase.channel('class-invites-realtime')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'class_invites',
        filter: `to_user_id=eq.${userId}`,
      }, () => {
        loadClassInvites(userId);
      })
      .subscribe();

    // Subscribe to friends table changes (both sides)
    const friendsChannel = supabase.channel('friends-realtime')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'friends',
        filter: `user_id=eq.${userId}`,
      }, () => {
        loadFriends(userId);
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'friends',
        filter: `friend_id=eq.${userId}`,
      }, () => {
        loadFriends(userId);
      })
      .subscribe();

    // Subscribe to new messages for this user
    const msgChannel = supabase.channel('messages-realtime')
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `receiver_id=eq.${userId}`,
      }, async (payload: any) => {
        const msg = payload.new;
        if (!msg) return;

        // Increment unread count
        setUnreadMessageCount((prev) => prev + 1);

        // Look up sender name for the notification
        try {
          const { data: senderProfile } = await supabase
            .from('profiles')
            .select('display_name, username')
            .eq('id', msg.sender_id)
            .single();

          const senderName = senderProfile?.display_name || senderProfile?.username || 'Someone';
          const preview = (msg.text || '').slice(0, 80) + ((msg.text || '').length > 80 ? '...' : '');

          setMessageNotification({ senderName, text: preview });

          // Auto-dismiss after 4 seconds
          setTimeout(() => {
            setMessageNotification(null);
          }, 4000);
        } catch {
          setMessageNotification({ senderName: 'Someone', text: (msg.text || '').slice(0, 80) });
          setTimeout(() => setMessageNotification(null), 4000);
        }
      })
      .subscribe();

    // Subscribe to study_sessions for session notifications
    const sessionsChannel = supabase.channel('study-sessions-realtime')
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'study_sessions',
      }, async (payload: any) => {
        const session_entry = payload.new;
        if (!session_entry || session_entry.user_id === userId) return;

        // Check if the session's course matches any of the user's classes
        const userClassTitles = classes.map(c => c.title.toLowerCase());
        if (!userClassTitles.includes((session_entry.course || '').toLowerCase())) return;

        // Show notification
        const creatorName = session_entry.attendee_names?.[0] || 'Someone';
        setMessageNotification({
          senderName: creatorName,
          text: `scheduled a study session for ${session_entry.course}`,
        });
        setTimeout(() => setMessageNotification(null), 4000);
      })
      .subscribe();

    // Refresh everything when app comes back to foreground
    const appStateListener = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && sessionRef.current?.user?.id) {
        const uid = sessionRef.current.user.id;
        loadFriendRequests(uid);
        loadClassInvites(uid);
        loadFriends(uid);
      }
    });

    // Periodic poll every 30s as a safety net
    const pollInterval = setInterval(() => {
      if (sessionRef.current?.user?.id) {
        const uid = sessionRef.current.user.id;
        loadFriendRequests(uid);
        loadClassInvites(uid);
        loadFriends(uid);
      }
    }, 30000);

    return () => {
      supabase.removeChannel(frChannel);
      supabase.removeChannel(ciChannel);
      supabase.removeChannel(friendsChannel);
      supabase.removeChannel(msgChannel);
      supabase.removeChannel(sessionsChannel);
      appStateListener.remove();
      clearInterval(pollInterval);
    };
  }, [session?.user?.id]);

  // ═══════════════════════════════════════════
  // BLOCKED USERS & AI CONSENT & SOCIAL AGE GATE
  // ═══════════════════════════════════════════
  const loadBlockedUsers = async (userId: string) => {
    const ids = await fetchBlockedUserIds(userId);
    setBlockedUserIds(ids);
  };

  const handleBlockUser = useCallback(async (targetUserId: string) => {
    setBlockedUserIds((prev) => new Set([...prev, targetUserId]));
    if (session?.user?.id) {
      loadFriends(session.user.id);
      loadFriendRequests(session.user.id);
      loadClassInvites(session.user.id);
    }
  }, [session?.user?.id]);

  // "AI off" and "never consented" both store ai_consent_at = null, so track
  // explicit opt-out per user to show the AI-off row without re-prompting.
  const markAIOptedOut = useCallback((value: boolean) => {
    setAIOptedOut(value);
    const userId = session?.user?.id;
    if (userId) {
      AsyncStorage.setItem(`@ai_opted_out_${userId}`, value ? '1' : '0').catch(() => {});
    }
  }, [session?.user?.id]);

  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) {
      setAIOptedOut(false);
      return;
    }
    let cancelled = false;
    AsyncStorage.getItem(`@ai_opted_out_${userId}`)
      .then((value) => {
        if (!cancelled) setAIOptedOut(value === '1');
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);

  const requireAIConsent = useCallback(async (featureName?: string): Promise<boolean> => {
    // 1. Already allowed: continue
    if (userData.aiConsentAt) return true;

    // 2. Declined this session: show alert with OK and Turn On buttons
    if (aiDeclinedThisSessionRef.current) {
      return new Promise<boolean>((resolve) => {
        Alert.alert(
          'AI Features Off',
          'AI features are off. Turn them on in Profile to use this.',
          [
            {
              text: 'OK',
              style: 'cancel',
              onPress: () => resolve(false),
            },
            {
              text: 'Turn On',
              onPress: async () => {
                const now = new Date().toISOString();
                setUserData((prev) => ({ ...prev, aiConsentAt: now }));
                aiDeclinedThisSessionRef.current = false;
                markAIOptedOut(false);
                if (session?.user?.id) {
                  await supabase.from('profiles').update({ ai_consent_at: now }).eq('id', session.user.id);
                }
                resolve(true);
              },
            },
          ]
        );
      });
    }

    // 3. Never asked, or asked in an earlier session: use native Alert (renders above any RN Modal)
    return new Promise<boolean>((resolve) => {
      Alert.alert(
        'Citadel AI Features',
        "Citadel uses Google Gemini for smart study features like summaries, quizzes, and text from scans. The notes and images you choose are sent to Google's AI services only to create your result.",
        [
          {
            text: 'Not Now',
            style: 'cancel',
            onPress: () => {
              aiDeclinedThisSessionRef.current = true;
              resolve(false);
            },
          },
          {
            text: 'Allow',
            onPress: async () => {
              const now = new Date().toISOString();
              setUserData((prev) => ({ ...prev, aiConsentAt: now }));
              aiDeclinedThisSessionRef.current = false;
              markAIOptedOut(false);
              if (session?.user?.id) {
                try {
                  await supabase.from('profiles').update({ ai_consent_at: now }).eq('id', session.user.id);
                } catch {}
              }
              resolve(true);
            },
          },
        ],
        { cancelable: false }
      );
    });
  }, [markAIOptedOut, userData.aiConsentAt, session?.user?.id]);

  const requestAIConsent = requireAIConsent;

  const CURRENT_YEAR = new Date().getFullYear();
  const MAX_ALLOWED_BIRTH_YEAR = CURRENT_YEAR - 13;

  const handleSelectSocialBirthYear = (year: number) => {
    setShowSocialBirthYearPicker(false);
    if (year > MAX_ALLOWED_BIRTH_YEAR) {
      Alert.alert(
        'Age Policy',
        'Citadel is designed for students 13 and older. We hope to welcome you in the future!',
        [
          {
            text: 'OK',
            onPress: async () => {
              setSocialDeleteError(null);
              setSocialSubmitting(true);
              handleDeleteAccountStart();
              try {
                const res = await invokeDeleteAccount();
                if (!res.success) {
                  handleDeleteAccountEnd();
                  setSocialSubmitting(false);
                  if (res.requiresSignIn) {
                    const msg = res.error || 'Please sign in again to delete your account.';
                    setSocialDeleteError(msg);
                    await handleRequireSignIn(msg);
                    return;
                  }
                  console.log('Under-13 account deletion failed:', {
                    status: res.status,
                    step: res.step,
                    error: res.error,
                  });
                  setSocialDeleteError("We couldn't delete your account. Please try again.");
                  return;
                }
                await handleAccountDeleted();
              } catch (e: any) {
                handleDeleteAccountEnd();
                console.log('Error deleting under-13 user:', e);
                setSocialSubmitting(false);
                setSocialDeleteError("We couldn't delete your account. Please try again.");
              }
            },
          },
        ]
      );
      setSocialBirthYear(null);
      return;
    }
    setSocialBirthYear(year);
  };

  const applyPendingAIConsent = useCallback(async (userId: string) => {
    try {
      const pendingAi = await AsyncStorage.getItem('citadel_pending_ai_consent').catch(() => null);
      if (pendingAi === null) return;
      await AsyncStorage.removeItem('citadel_pending_ai_consent').catch(() => {});
      if (pendingAi === '1') {
        const aiNow = new Date().toISOString();
        await supabase.from('profiles').update({ ai_consent_at: aiNow }).eq('id', userId);
        setUserData((prev) => ({ ...prev, aiConsentAt: aiNow }));
        setAIOptedOut(false);
        await AsyncStorage.setItem(`@ai_opted_out_${userId}`, '0').catch(() => {});
      } else if (pendingAi === '0') {
        setAIOptedOut(true);
        await AsyncStorage.setItem(`@ai_opted_out_${userId}`, '1').catch(() => {});
      }
    } catch (e) {
      console.warn('Error applying pending AI consent:', e);
    }
  }, []);

  const runTipsMigrationForUser = useCallback(async (userId: string, hasClasses: boolean | null) => {
    const oldFlag = await AsyncStorage.getItem(`tutorial_seen_${userId}`).catch(() => null);
    if (hasClasses === null && !oldFlag) {
      return;
    }
    const migrated = await migrateTipsForExistingUsers({
      userId,
      hasClasses: hasClasses === true,
    });
    setSeenTips(migrated);
    setTipsMigrated(true);
  }, []);

  const createProfileForUser = async (userId: string, userEmail: string, metadata: any) => {
    const epoch = authEpochRef.current;
    // Re-check session server-side before creating a profile row
    const { data: authCheck, error: authCheckErr } = await supabase.auth.getUser();
    if (accountDeletionInProgressRef.current || authEpochRef.current !== epoch) return;
    const verifiedUser = authCheck?.user;
    const verifiedEmail = verifiedUser?.email?.trim() || '';
    if (authCheckErr || !verifiedUser || !verifiedEmail) {
      console.warn('Blocking profile write: missing authenticated user or email.');
      pendingWelcomeDoneRef.current = false;
      pendingTutorialRef.current = false;
      setSignInOnly(false);
      setSignInSubStep('account');
      setSignInSubStepKey((k) => k + 1);
      setCurrentScreen('signin');
      return;
    }

    const savedOnboardingStr = await AsyncStorage.getItem('citadel_pending_onboarding').catch(() => null);
    const savedOnboarding = savedOnboardingStr ? JSON.parse(savedOnboardingStr) : null;
    const cachedAppleName = await AsyncStorage.getItem('citadel_apple_name').catch(() => null);

    const defaultUsername = userData.username || savedOnboarding?.username || metadata.username || `user_${userId.substring(0, 6)}`;
    const defaultName = userData.name || savedOnboarding?.name || cachedAppleName || metadata.display_name || metadata.full_name || metadata.name || '';
    const defaultGrade = userData.grade || savedOnboarding?.grade || metadata.grade || '';
    const defaultSchools: string[] = (userData.schools.length > 0 ? userData.schools : null)
      || (savedOnboarding?.schools && savedOnboarding.schools.length > 0 ? savedOnboarding.schools : null)
      || (metadata.school ? [metadata.school] : []);

    const now = new Date().toISOString();

    const { error: insertErr } = await supabase.from('profiles').insert([{
      id: userId,
      username: defaultUsername,
      display_name: defaultName,
      grade: defaultGrade,
      school: defaultSchools[0] || '',
      schools: defaultSchools,
      age_verified_at: now,
    }]);

    if (insertErr) {
      console.warn('Profile insertion note:', insertErr.message);
    }

    setUserData(prev => ({
      ...prev,
      email: userEmail,
      name: defaultName,
      username: defaultUsername,
      grade: defaultGrade,
      schools: defaultSchools,
      primarySchool: defaultSchools[0] || '',
      avatarColor: savedOnboarding?.avatarColor || prev.avatarColor || DEFAULT_AVATAR_COLOR,
      ageVerifiedAt: now,
    }));

    await applyPendingAIConsent(userId);
    await AsyncStorage.removeItem('citadel_pending_onboarding').catch(() => {});
    if (accountDeletionInProgressRef.current || authEpochRef.current !== epoch) return;

    setAuthInitialized(true);
    setCurrentScreen(pendingWelcomeDoneRef.current ? 'welcome-done' : 'home');

    const [hasClasses] = await Promise.all([
      loadClasses(userId),
      loadShortcuts(userId),
      loadFriends(userId),
      loadFriendRequests(userId),
      loadClassInvites(userId),
      loadProgress(userId),
      loadBlockedUsers(userId),
    ]);

    if (accountDeletionInProgressRef.current || authEpochRef.current !== epoch) return;

    await runTipsMigrationForUser(userId, hasClasses);
    dataLoadedRef.current = true;
  };

  const handleFinishSocialAgeGate = async () => {
    if (!pendingSocialUser) return;
    if (!socialBirthYear || socialBirthYear > MAX_ALLOWED_BIRTH_YEAR) {
      hapticError();
      Alert.alert('Birth Year Required', 'Please select a valid birth year (13+).');
      return;
    }
    if (!socialAgreedTerms) {
      hapticError();
      Alert.alert('Agreement Required', 'Please accept the Terms of Service and Privacy Policy to continue.');
      return;
    }

    setSocialSubmitting(true);
    try {
      const { userId, userEmail, metadata } = pendingSocialUser;
      await createProfileForUser(userId, userEmail, metadata);
      setPendingSocialUser(null);
      setSocialBirthYear(null);
      setSocialAgreedTerms(false);
    } catch (e) {
      hapticError();
      Alert.alert('Setup Error', 'Failed to complete profile setup. Please try again.');
    } finally {
      setSocialSubmitting(false);
    }
  };

  // ═══════════════════════════════════════════
  // PENDING CLASS LEAVES RETRY (AsyncStorage)
  // ═══════════════════════════════════════════
  const pendingLeaveKey = (userId: string) => `@pending_leave_classes_${userId}`;

  const addPendingLeave = async (userId: string, rawCode: string) => {
    const normalized = normalizeClassCode(rawCode || '');
    if (!normalized) return;
    try {
      const stored = await AsyncStorage.getItem(pendingLeaveKey(userId));
      const existing: string[] = stored ? JSON.parse(stored) : [];
      if (!existing.some((c) => normalizeClassCode(c) === normalized)) {
        await AsyncStorage.setItem(pendingLeaveKey(userId), JSON.stringify([...existing, rawCode]));
      }
    } catch {}
  };

  const removePendingLeave = async (userId: string, rawCode: string) => {
    const normalized = normalizeClassCode(rawCode || '');
    if (!normalized) return;
    try {
      const stored = await AsyncStorage.getItem(pendingLeaveKey(userId));
      if (!stored) return;
      const existing: string[] = JSON.parse(stored);
      const next = existing.filter((c) => normalizeClassCode(c) !== normalized);
      if (next.length === 0) {
        await AsyncStorage.removeItem(pendingLeaveKey(userId));
      } else {
        await AsyncStorage.setItem(pendingLeaveKey(userId), JSON.stringify(next));
      }
    } catch {}
  };

  const retryPendingLeaves = async (userId: string) => {
    try {
      const stored = await AsyncStorage.getItem(pendingLeaveKey(userId));
      if (!stored) return;
      const pending: string[] = JSON.parse(stored);
      if (!Array.isArray(pending) || pending.length === 0) return;

      const stillFailing: string[] = [];
      let clearedAny = false;
      for (const code of pending) {
        const normalized = normalizeClassCode(code || '');
        if (!normalized) continue;
        removedCodesRef.current.add(normalized);
        try {
          const { error } = await supabase.rpc('leave_class', { p_code: code });
          if (error) {
            stillFailing.push(code);
          } else {
            clearedAny = true;
          }
        } catch {
          stillFailing.push(code);
        }
      }

      if (stillFailing.length === 0) {
        await AsyncStorage.removeItem(pendingLeaveKey(userId));
      } else {
        await AsyncStorage.setItem(pendingLeaveKey(userId), JSON.stringify(stillFailing));
      }
      if (clearedAny) {
        invalidateAddClassSchoolCache();
      }
    } catch {}
  };

  // ═══════════════════════════════════════════
  // FETCH PROFILE + ALL DATA
  // ═══════════════════════════════════════════
  const fetchProfile = async (userId: string) => {
    const epoch = authEpochRef.current;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (accountDeletionInProgressRef.current || authEpochRef.current !== epoch) {
        return;
      }

      const sessionData = await supabase.auth.getSession();
      const userEmail = sessionData.data.session?.user.email || '';
      const metadata = sessionData.data.session?.user.user_metadata || {};

      if (accountDeletionInProgressRef.current || authEpochRef.current !== epoch) {
        return;
      }

      if (data) {
        // Migrate from single school to multi-school
        const dbSchools: string[] = data.schools && Array.isArray(data.schools) && data.schools.length > 0
          ? data.schools
          : (data.school ? [data.school] : []);
        const dbPrimary = dbSchools[0] || '';

        setUserData({
          name: data.display_name || '',
          username: data.username || '',
          email: userEmail,
          grade: data.grade || '',
          schools: dbSchools,
          primarySchool: dbPrimary,
          profilePicture: data.avatar_url || null,
          aiConsentAt: data.ai_consent_at || null,
          ageVerifiedAt: data.age_verified_at || null,
        });

        await applyPendingAIConsent(userId);
        if (accountDeletionInProgressRef.current || authEpochRef.current !== epoch) {
          return;
        }

        // Navigate to home or welcome-done immediately — don't wait for secondary data
        setAuthInitialized(true);
        setCurrentScreen(pendingWelcomeDoneRef.current ? 'welcome-done' : 'home');

        // Retry any failed class removals before loading classes so deleted rows don't reappear
        await retryPendingLeaves(userId);

        // Load all secondary data in parallel in the background
        const [hasClasses] = await Promise.all([
          loadClasses(userId),
          loadShortcuts(userId),
          loadFriends(userId),
          loadFriendRequests(userId),
          loadClassInvites(userId),
          loadProgress(userId),
          loadBlockedUsers(userId),
        ]);

        if (accountDeletionInProgressRef.current || authEpochRef.current !== epoch) {
          return;
        }

        await runTipsMigrationForUser(userId, hasClasses);
        dataLoadedRef.current = true;
      } else {
        // New user! Check if age verified (metadata or pending Step 6 signup flag)
        const pendingAgeVerified = await AsyncStorage.getItem('citadel_pending_age_verified').catch(() => null);
        if (accountDeletionInProgressRef.current || authEpochRef.current !== epoch) {
          return;
        }
        const ageVerified = metadata.age_verified_at || pendingAgeVerified;
        if (!ageVerified) {
          // Social sign-in bypass: user has no profile and no age verification metadata
          setPendingSocialUser({
            userId,
            userEmail,
            metadata,
          });
          setAuthInitialized(true);
          return;
        }
        if (pendingAgeVerified) {
          await AsyncStorage.removeItem('citadel_pending_age_verified').catch(() => {});
        }

        await createProfileForUser(userId, userEmail, { ...metadata, age_verified_at: ageVerified });
      }

      if (accountDeletionInProgressRef.current || authEpochRef.current !== epoch) {
        return;
      }

      // Show tutorial for brand-new sign-ups (deferred if welcome-done screen is shown first)
      if (pendingTutorialRef.current && !pendingWelcomeDoneRef.current) {
        pendingTutorialRef.current = false;
        try {
          const tutorialKey = `tutorial_seen_${userId}`;
          const seen = await AsyncStorage.getItem(tutorialKey);
          if (!seen && !accountDeletionInProgressRef.current && authEpochRef.current === epoch) {
            await AsyncStorage.setItem(tutorialKey, 'true');
            setTimeout(() => {
              if (!accountDeletionInProgressRef.current && authEpochRef.current === epoch) {
                setTutorialStep(1);
              }
            }, 800);
          }
        } catch {}
      }
    } catch (err) {
      console.error('Error fetching profile:', err);
      if (!accountDeletionInProgressRef.current && authEpochRef.current === epoch) {
        const activeUser = sessionRef.current?.user;
        setCurrentScreen(activeUser ? 'home' : 'onboarding');
      }
    } finally {
      setAuthInitialized(true);
    }
  };

  // ═══════════════════════════════════════════
  // CLASSES SYNC
  // ═══════════════════════════════════════════
  const loadClasses = async (userId: string): Promise<boolean | null> => {
    try {
      const { data, error } = await supabase
        .from('user_classes')
        .select('class_data')
        .eq('user_id', userId);

      if (error) {
        return null;
      }

      if (data && data.length > 0) {
        const loadedRaw = data
          .map((row: any) => {
            const cls = row.class_data as ClassData;
            return {
              ...cls,
              image: resolveClassImage(cls.image, cls.title),
            };
          })
          .filter((cls) => {
            const code = normalizeClassCode(cls.classCode || '');
            return !code || !removedCodesRef.current.has(code);
          });

        const countClassNotes = (cls: ClassData): number =>
          (cls.units || []).reduce(
            (sum, u) => sum + (u.subUnits || []).reduce((subSum, s) => subSum + (s.notes?.length || 0), 0),
            0
          );
        const loaded: ClassData[] = [];
        const seenCodeIndex = new Map<string, number>();
        let duplicateClassesRemoved = 0;
        for (const cls of loadedRaw) {
          const code = normalizeClassCode(cls.classCode || '');
          if (!code) {
            loaded.push(cls);
            continue;
          }
          const existingIdx = seenCodeIndex.get(code);
          if (existingIdx === undefined) {
            seenCodeIndex.set(code, loaded.length);
            loaded.push(cls);
          } else {
            duplicateClassesRemoved += 1;
            if (countClassNotes(cls) > countClassNotes(loaded[existingIdx])) {
              loaded[existingIdx] = cls;
            }
          }
        }
        if (duplicateClassesRemoved > 0) {
          console.log(`[Classes] Removed ${duplicateClassesRemoved} duplicate class(es) from loaded classes`);
        }

        const codes = Array.from(
          new Set(
            loaded
              .map((cls) => normalizeClassCode(cls.classCode || ''))
              .filter(Boolean)
          )
        );
        if (codes.length > 0) {
          try {
            const { data: memberRows } = await supabase
              .from('class_members')
              .select('class_code')
              .in('class_code', codes);
            if (Array.isArray(memberRows)) {
              const countsByCode = new Map<string, number>();
              for (const row of memberRows) {
                const code = String((row as any)?.class_code || '').toUpperCase();
                if (code) countsByCode.set(code, (countsByCode.get(code) || 0) + 1);
              }
              loaded.forEach((cls) => {
                const code = normalizeClassCode(cls.classCode || '');
                if (code && countsByCode.has(code)) {
                  cls.classmates = countsByCode.get(code)!;
                }
              });
            }
          } catch {}
        }

        const sorted = sortClassesByBlock(loaded);
        lastSavedClassesRef.current = sorted;
        if (duplicateClassesRemoved === 0) {
          skipClassesSaveRef.current = true;
        }
        setClasses(sorted);
        return sorted.length > 0;
      } else {
        lastSavedClassesRef.current = [];
        skipClassesSaveRef.current = true;
        setClasses([]);
        return false;
      }
    } catch (err) {
      console.error('Error loading classes:', err);
      return null;
    }
  };

  const saveClasses = useCallback(async (classesData: ClassData[], isRetry = false) => {
    if (!session?.user?.id || !dataLoadedRef.current) return;
    const userId = session.user.id;

    if (
      classesData.length === 0 &&
      lastSavedClassesRef.current.length > 0 &&
      !removeActionOccurredRef.current
    ) {
      console.log('[Classes] Skipping empty saveClasses: last known list was non-empty and no remove action occurred');
      return;
    }

    try {
      const sorted =
        classesData.length > 0
          ? sortClassesByBlock(
              classesData.map((cls) => ({
                ...cls,
                image: resolveClassImage(cls.image, cls.title),
              }))
            )
          : [];

      const { error: rpcError } = await supabase.rpc('replace_user_classes', { p_classes: sorted });
      if (rpcError) {
        const isMissingRpc =
          rpcError.code === 'PGRST202' ||
          /function.*not found|could not find the function/i.test(rpcError.message || '');
        if (!isMissingRpc) {
          console.error('Error in replace_user_classes RPC:', rpcError);
          throw rpcError;
        }

        const { error: deleteError } = await supabase.from('user_classes').delete().eq('user_id', userId);
        if (deleteError) {
          console.error('Error deleting user_classes:', deleteError);
          throw deleteError;
        }

        if (sorted.length > 0) {
          const rows = sorted.map((cls) => ({
            user_id: userId,
            class_data: cls,
          }));
          const { error: insertError } = await supabase.from('user_classes').insert(rows);
          if (insertError) {
            console.error('Error inserting user_classes:', insertError);
            const prevClasses = lastSavedClassesRef.current;
            if (prevClasses.length > 0) {
              const prevRows = prevClasses.map((cls) => ({
                user_id: userId,
                class_data: cls,
              }));
              const { error: restoreError } = await supabase.from('user_classes').insert(prevRows);
              if (restoreError) {
                console.error('Error restoring previous user_classes:', restoreError);
              }
            }
            throw insertError;
          }
        }
      }

      lastSavedClassesRef.current = sorted;
      if (saveClassesRetryTimerRef.current) {
        clearTimeout(saveClassesRetryTimerRef.current);
        saveClassesRetryTimerRef.current = null;
      }

      // Sync class codes to the registry for cross-user discovery
      await syncClassCodes(userId, classesData);
    } catch (err) {
      console.error('Error saving classes:', err);
      if (!isRetry) {
        if (saveClassesRetryTimerRef.current) {
          clearTimeout(saveClassesRetryTimerRef.current);
        }
        saveClassesRetryTimerRef.current = setTimeout(() => {
          saveClassesRetryTimerRef.current = null;
          saveClasses(latestClassesRef.current, true);
        }, 3000);
      }
    }
  }, [session?.user?.id]);

  const computeClassSyncSignature = (cls: ClassData): string => {
    const serialized = JSON.stringify(cls);
    let hash = 0;
    for (let i = 0; i < serialized.length; i += 1) {
      hash = (Math.imul(31, hash) + serialized.charCodeAt(i)) | 0;
    }
    return `${serialized.length}:${hash >>> 0}`;
  };

  // Sync class codes via RPC so other users can join by code without direct registry table access
  const syncClassCodes = async (userId: string, classesData: ClassData[]) => {
    for (const cls of classesData) {
      const normalized = normalizeClassCode(cls.classCode || '');
      if (!normalized || removedCodesRef.current.has(normalized)) continue;

      const sig = computeClassSyncSignature(cls);
      if (syncedClassSigRef.current.get(normalized) === sig) continue;

      try {
        // 1. Register & join once per code per app session
        if (!registeredCodesSessionRef.current.has(normalized)) {
          const { data: registeredCode, error: regError } = await supabase.rpc('register_class_code', {
            p_code: cls.classCode,
            p_title: cls.title,
            p_block: cls.block,
            p_teacher: cls.teacher || '',
            p_school: cls.school || '',
          });
          if (regError) {
            console.error(`[Sync] register_class_code failed for ${normalized}:`, regError);
            continue;
          }

          // Stop if this class was removed while register_class_code was in flight
          // or if the server matched an existing class with a different code.
          if (removedCodesRef.current.has(normalized)) continue;
          if (
            typeof registeredCode === 'string' &&
            registeredCode.trim() &&
            normalizeClassCode(registeredCode) !== normalized
          ) {
            continue;
          }

          const { error: joinError } = await supabase.rpc('join_class', { code: normalized });
          if (joinError) {
            console.error(`[Sync] join_class failed for ${normalized}:`, joinError);
            continue;
          }

          registeredCodesSessionRef.current.add(normalized);
        }

        if (removedCodesRef.current.has(normalized)) continue;

        // 2. Sync full notes & units to class_notes (restricted to verified class members)
        const { error: upsertError } = await supabase
          .from('class_notes')
          .upsert(
            { class_code: normalized, user_id: userId, class_data: cls, updated_at: new Date().toISOString() },
            { onConflict: 'class_code,user_id' }
          );
        if (upsertError) {
          console.error(`[Sync] class_notes upsert failed for ${normalized}:`, upsertError);
          continue;
        }

        syncedClassSigRef.current.set(normalized, sig);
      } catch (e) {
        console.error(`[Sync] Error syncing class ${normalized}:`, e);
      }
    }
  };

  const triggerClassesSave = useCallback(
    (classesData: ClassData[]) => {
      if (classesSavingRef.current) {
        pendingClassesSaveRef.current = true;
        return;
      }
      classesSavingRef.current = true;
      saveClasses(classesData).finally(() => {
        classesSavingRef.current = false;
        if (pendingClassesSaveRef.current) {
          pendingClassesSaveRef.current = false;
          triggerClassesSave(latestClassesRef.current);
        }
      });
    },
    [saveClasses]
  );

  // Auto-save classes when they change (debounced to avoid rapid-fire saves)
  useEffect(() => {
    if (skipClassesSaveRef.current) {
      skipClassesSaveRef.current = false;
      return;
    }
    if (!dataLoadedRef.current) return;

    // Clear any pending save timer
    if (classesSaveTimerRef.current) {
      clearTimeout(classesSaveTimerRef.current);
    }

    if (immediateClassesSaveRef.current) {
      immediateClassesSaveRef.current = false;
      triggerClassesSave(latestClassesRef.current);
      return;
    }

    // Debounce: wait 500ms after last change before saving
    classesSaveTimerRef.current = setTimeout(() => {
      triggerClassesSave(latestClassesRef.current);
    }, 500);

    return () => {
      if (classesSaveTimerRef.current) {
        clearTimeout(classesSaveTimerRef.current);
      }
    };
  }, [classes, triggerClassesSave]);

  // ═══════════════════════════════════════════
  // SHORTCUTS SYNC (AsyncStorage — local)
  // ═══════════════════════════════════════════
  const loadShortcuts = async (userId: string) => {
    try {
      const stored = await AsyncStorage.getItem(`@shortcuts_${userId}`);
      if (stored) {
        setShortcuts(JSON.parse(stored) as ShortcutItem[]);
      } else {
        setShortcuts([]);
      }
    } catch (err) {
      console.error('Error loading shortcuts:', err);
      setShortcuts([]);
    }
  };

  const saveShortcuts = useCallback(async (items: ShortcutItem[]) => {
    if (!session?.user?.id || !dataLoadedRef.current) return;
    try {
      await AsyncStorage.setItem(`@shortcuts_${session.user.id}`, JSON.stringify(items));
    } catch (err) {
      console.error('Error saving shortcuts:', err);
    }
  }, [session?.user?.id]);

  // Auto-save shortcuts when they change
  useEffect(() => {
    if (dataLoadedRef.current) {
      saveShortcuts(shortcuts);
    }
  }, [shortcuts, saveShortcuts]);

  const handleUpdateShortcuts = useCallback((newShortcuts: ShortcutItem[]) => {
    setShortcuts(newShortcuts);
  }, []);

  // ═══════════════════════════════════════════
  // UNIT/SECTION PROGRESS SYNC
  // ═══════════════════════════════════════════
  const loadProgress = async (userId: string) => {
    try {
      const { data } = await supabase
        .from('user_progress')
        .select('progress')
        .eq('user_id', userId)
        .maybeSingle();

      if (data?.progress) {
        setUnitProgress(data.progress as Record<string, boolean>);
      } else {
        setUnitProgress({});
      }
    } catch (err) {
      console.error('Error loading progress:', err);
    }
  };

  const saveProgress = useCallback(async (progress: Record<string, boolean>) => {
    if (!session?.user?.id || !dataLoadedRef.current) return;
    const userId = session.user.id;

    try {
      const { data } = await supabase
        .from('user_progress')
        .select('id')
        .eq('user_id', userId)
        .maybeSingle();

      if (data) {
        await supabase.from('user_progress').update({ progress, updated_at: new Date().toISOString() }).eq('user_id', userId);
      } else {
        await supabase.from('user_progress').insert({ user_id: userId, progress });
      }
    } catch (err) {
      console.error('Error saving progress:', err);
    }
  }, [session?.user?.id]);

  // Auto-save progress when it changes
  useEffect(() => {
    if (dataLoadedRef.current) {
      saveProgress(unitProgress);
    }
  }, [unitProgress, saveProgress]);

  const handleUpdateProgress = useCallback((newProgress: Record<string, boolean>) => {
    setUnitProgress(newProgress);
  }, []);

  // ═══════════════════════════════════════════
  // FRIENDS SYNC
  // ═══════════════════════════════════════════
  const loadFriends = useCallback(async (userId: string) => {
    try {
      // Load friends where user is either side of the friendship
      const { data: asUser } = await supabase
        .from('friends')
        .select('friend_id')
        .eq('user_id', userId);

      const { data: asFriend } = await supabase
        .from('friends')
        .select('user_id')
        .eq('friend_id', userId);

      const friendIds = [
        ...(asUser || []).map((row: any) => row.friend_id),
        ...(asFriend || []).map((row: any) => row.user_id),
      ];

      // Deduplicate
      const uniqueIds = [...new Set(friendIds)];

      if (uniqueIds.length > 0) {
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id, username, display_name, school, grade, avatar_url')
          .in('id', uniqueIds);

        if (profiles) {
          const friendData: FriendData[] = (profiles as any[])
            .filter((p) => p?.id && (p.display_name || p.username))
            .map((p) => ({
              id: p.id,
              name: (p.display_name || p.username).trim(),
              username: p.username || undefined,
              color: '#E0E7FF',
              status: 'offline' as const,
              school: p.school || '',
              grade: p.grade || '',
              avatarUrl: p.avatar_url || null,
            }));
          setFriends(friendData);
        }
      } else {
        setFriends([]);
      }
    } catch (err) {
      console.error('Error loading friends:', err);
    }
  }, []);

  // Refresh friends data — can be called by screens to get latest profile data
  const handleRefreshFriends = useCallback(async () => {
    if (session?.user?.id) {
      await loadFriends(session.user.id);
    }
  }, [session?.user?.id, loadFriends]);

  // ═══════════════════════════════════════════
  // FRIEND REQUESTS
  // ═══════════════════════════════════════════
  const loadFriendRequests = async (userId: string) => {
    try {
      // Fetch INCOMING requests (sent to me)
      const { data: incomingData } = await supabase
        .from('friend_requests')
        .select('*')
        .eq('to_user_id', userId)
        .eq('status', 'pending');

      // Fetch OUTGOING requests (sent by me)
      const { data: outgoingData } = await supabase
        .from('friend_requests')
        .select('*')
        .eq('from_user_id', userId)
        .eq('status', 'pending');

      const allRequests: FriendRequest[] = [];

      // Process incoming
      if (incomingData && incomingData.length > 0) {
        const fromIds = incomingData.map((r: any) => r.from_user_id);
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id, username, display_name, school')
          .in('id', fromIds);
        const profileMap = (profiles || []).reduce((acc: any, p: any) => {
          acc[p.id] = p;
          return acc;
        }, {});
        for (const r of incomingData as any[]) {
          const profile = profileMap[r.from_user_id];
          const displayName = (profile?.display_name || profile?.username || '').trim();
          if (!profile || !displayName) continue;
          allRequests.push({
            id: r.id,
            from_user_id: r.from_user_id,
            to_user_id: r.to_user_id,
            from_username: profile.username || '',
            from_display_name: displayName,
            from_school: profile.school || '',
            status: r.status,
            created_at: r.created_at,
            direction: 'incoming',
          });
        }
      }

      // Process outgoing
      if (outgoingData && outgoingData.length > 0) {
        const toIds = outgoingData.map((r: any) => r.to_user_id);
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id, username, display_name, school')
          .in('id', toIds);
        const profileMap = (profiles || []).reduce((acc: any, p: any) => {
          acc[p.id] = p;
          return acc;
        }, {});
        for (const r of outgoingData as any[]) {
          const profile = profileMap[r.to_user_id];
          const displayName = (profile?.display_name || profile?.username || '').trim();
          if (!profile || !displayName) continue;
          allRequests.push({
            id: r.id,
            from_user_id: r.from_user_id,
            to_user_id: r.to_user_id,
            from_username: profile.username || '',
            from_display_name: displayName,
            from_school: profile.school || '',
            to_username: profile.username || '',
            to_display_name: displayName,
            status: r.status,
            created_at: r.created_at,
            direction: 'outgoing',
          });
        }
      }

      setFriendRequests(allRequests);
    } catch (err) {
      console.error('Error loading friend requests:', err);
    }
  };

  // ═══════════════════════════════════════════
  // CLASS INVITES
  // ═══════════════════════════════════════════
  const loadClassInvites = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('class_invites')
        .select('*')
        .eq('to_user_id', userId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false });

      if (error) {
        // Silently ignore network errors (expected when offline)
        if (!error.message?.includes('Network request failed')) {
          console.log('Class invites load error (table may not exist):', error.message);
        }
        return;
      }

      if (data && data.length > 0) {
        // Fetch sender display names
        const fromIds = [...new Set(data.map((r: any) => r.from_user_id))];
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id, display_name, username')
          .in('id', fromIds);

        const profileMap = (profiles || []).reduce((acc: any, p: any) => {
          acc[p.id] = p;
          return acc;
        }, {});

        const invites: ClassInvite[] = [];
        for (const r of data as any[]) {
          const profile = profileMap[r.from_user_id];
          const senderName = (profile?.display_name || profile?.username || '').trim();
          if (!profile || !senderName) continue;
          invites.push({
            id: r.id,
            from_user_id: r.from_user_id,
            to_user_id: r.to_user_id,
            from_display_name: senderName,
            class_title: r.class_title,
            class_code: r.class_code,
            class_data: r.class_data as ClassData,
            status: r.status,
            created_at: r.created_at,
          });
        }
        setClassInvites(invites);
      } else {
        setClassInvites([]);
      }
    } catch {
      // Silently ignore — typically network failures when offline
    }
  };

  const handleSendClassInvite = async (toUserId: string, classesToInvite: ClassData[]) => {
    if (!session?.user?.id) return;
    const userId = session.user.id;
    const senderName = userData.name || userData.username || 'Someone';

    try {
      const rows = classesToInvite.map((cls) => ({
        from_user_id: userId,
        to_user_id: toUserId,
        from_display_name: senderName,
        class_title: cls.title,
        class_code: cls.classCode,
        class_data: cls,
      }));

      const { error } = await supabase.from('class_invites').insert(rows);
      if (error) {
        console.log('Error sending class invite:', error.message);
        Alert.alert('Invite Error', 'Could not send invite. Please try again.');
      }
    } catch (err) {
      console.log('Error sending class invite:', err);
    }
  };

  const handleAcceptClassInvite = async (inviteId: string) => {
    const invite = classInvites.find((i) => i.id === inviteId);
    if (!invite) return;

    const completeJoin = async () => {
      const normalizedCode = normalizeClassCode(invite.class_data.classCode || invite.class_code || '');
      if (normalizedCode) {
        try {
          await supabase.rpc('join_class', { code: normalizedCode });
        } catch {}
      }
      const realCount = normalizedCode ? await getClassMemberCount(normalizedCode) : null;
      const joinedClass: ClassData = {
        ...invite.class_data,
        id: Date.now().toString(),
        classmates: realCount !== null && realCount > 0 ? realCount : (invite.class_data.classmates || 0) + 1,
        classmateNames: [...(invite.class_data.classmateNames || []), ...(userData.name ? [userData.name] : [])],
      };
      handleAddClass(joinedClass);

      try {
        await supabase.from('class_invites').update({ status: 'accepted' }).eq('id', inviteId);
      } catch (err) {
        console.log('Error accepting class invite:', err);
      }

      setClassInvites((prev) => prev.filter((i) => i.id !== inviteId));
      success();
      handleOpenCourse(joinedClass.id);
    };

    // Enforce school membership with quick Join School option
    const classSchool = invite.class_data.school;
    const userSchools = userData.schools || (userData.primarySchool ? [userData.primarySchool] : []);
    if (classSchool && !userSchools.some(s => s.toLowerCase() === classSchool.toLowerCase())) {
      Alert.alert(
        `Join ${classSchool}?`,
        `This class is at ${classSchool}. Add it to your schools to join the class.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Join School',
            isPreferred: true,
            onPress: async () => {
              try {
                const merged = appendUserSchools(userSchools, [classSchool], userData.primarySchool);
                await handleUpdateProfile({
                  schools: merged.schools,
                  primarySchool: merged.primarySchool,
                });
                await completeJoin();
              } catch (err: any) {
                hapticError();
                Alert.alert('Could Not Join School', err?.message || 'Please check your connection and try again.');
              }
            },
          },
        ]
      );
      return;
    }

    await completeJoin();
  };

  const handleDeclineClassInvite = async (inviteId: string) => {
    try {
      await supabase.from('class_invites').update({ status: 'declined' }).eq('id', inviteId);
    } catch (err) {
      console.log('Error declining class invite:', err);
    }
    setClassInvites((prev) => prev.filter((i) => i.id !== inviteId));
  };

  const handleSendRequest = async (username: string): Promise<{ success: boolean; message: string }> => {
    if (!session?.user?.id) return { success: false, message: 'Not logged in.' };
    const userId = session.user.id;
    const clean = username.trim().replace(/^@/, '').toLowerCase();

    try {
      // Can't add yourself
      if (clean === userData.username.trim().toLowerCase()) {
        return { success: false, message: "That's your own username!" };
      }

      // Find user by username via RLS-safe RPC
      const { data, error: searchError } = await supabase.rpc('find_user_by_username', { p_username: clean });
      if (searchError) {
        console.error('Username lookup error:', searchError);
        return { success: false, message: 'Could not search right now. Please try again.' };
      }
      const targetProfile = Array.isArray(data) ? data[0] : data;

      if (!targetProfile) {
        return { success: false, message: `No user found with username "${clean}".` };
      }

      // Check if already friends
      const { data: existingFriend } = await supabase
        .from('friends')
        .select('id')
        .eq('user_id', userId)
        .eq('friend_id', targetProfile.id)
        .maybeSingle();

      if (existingFriend) {
        return { success: false, message: `You're already friends with ${targetProfile.display_name || clean}.` };
      }

      // Check if request already sent
      const { data: existingRequest } = await supabase
        .from('friend_requests')
        .select('id, status')
        .eq('from_user_id', userId)
        .eq('to_user_id', targetProfile.id)
        .maybeSingle();

      if (existingRequest) {
        if (existingRequest.status === 'pending') {
          return { success: false, message: 'Request already sent and pending.' };
        }
      }

      // Send the request
      const { error } = await supabase.from('friend_requests').insert({
        from_user_id: userId,
        to_user_id: targetProfile.id,
      });

      if (error) {
        if (error.code === '23505') return { success: false, message: 'Request already sent.' };
        console.error('Friend request error:', error.message);
        return { success: false, message: 'Could not send request. Please try again.' };
      }

      return { success: true, message: `Request sent to ${targetProfile.display_name || clean}!` };
    } catch (err: any) {
      console.error('Friend request exception:', err);
      return { success: false, message: 'Something went wrong. Please try again.' };
    }
  };

  const handleAcceptRequest = async (requestId: string) => {
    if (!session?.user?.id) return;
    const userId = session.user.id;

    try {
      // Get the request
      const req = friendRequests.find((r) => r.id === requestId);
      if (!req) return;

      // Delete the request (RLS allows to_user_id to DELETE via USING clause)
      await supabase.from('friend_requests').delete().eq('id', requestId);

      // Add friendship — only insert our own row (RLS blocks inserting for other users)
      await supabase.from('friends').insert({ user_id: userId, friend_id: req.from_user_id });

      // Refresh local state
      setFriendRequests((prev) => prev.filter((r) => r.id !== requestId));
      await loadFriends(userId);
    } catch (err) {
      console.error('Error accepting request:', err);
    }
  };

  const handleDeclineRequest = async (requestId: string) => {
    try {
      // Delete the request (RLS allows to_user_id to DELETE via USING clause)
      await supabase.from('friend_requests').delete().eq('id', requestId);
      setFriendRequests((prev) => prev.filter((r) => r.id !== requestId));
    } catch (err) {
      console.error('Error declining request:', err);
    }
  };

  const handleCancelRequest = async (requestId: string) => {
    try {
      await supabase.from('friend_requests').delete().eq('id', requestId);
      setFriendRequests((prev) => prev.filter((r) => r.id !== requestId));
    } catch (err) {
      console.error('Error cancelling request:', err);
    }
  };

  // ═══════════════════════════════════════════
  // SPLASH TIMER
  // ═══════════════════════════════════════════
  useEffect(() => {
    if (currentScreen === 'splash' && authInitialized && fontsLoaded) {
      const timer = setTimeout(() => {
        if (session) {
          setCurrentScreen('home');
        } else {
          setCurrentScreen('onboarding');
        }
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [currentScreen, authInitialized, fontsLoaded, session]);

  // ═══════════════════════════════════════════
  // HANDLERS
  // ═══════════════════════════════════════════
  // Navigate forward: push current screen onto history stack, then go to new screen
  const navigateTo = useCallback((screen: Screen) => {
    setCurrentScreen((prev) => {
      // Don't push auth/splash screens onto the back stack
      if (prev !== 'splash' && prev !== 'onboarding' && prev !== 'signin') {
        setNavigationHistory((hist) => [...hist, prev]);
      }
      return screen;
    });
  }, []);

  // Navigate back: pop the last screen from the history stack
  const goBack = useCallback(() => {
    setNavigationHistory((hist) => {
      if (hist.length === 0) {
        setCurrentScreen('home');
        return hist;
      }
      const newHist = [...hist];
      const prevScreen = newHist.pop()!;
      setCurrentScreen(prevScreen);
      return newHist;
    });
  }, []);

  // Direct navigation (no history push) — for auth flow, splash, tab switches
  const navigateDirect = useCallback((screen: Screen) => {
    setCurrentScreen(screen);
  }, []);

  // Reset navigation to a root screen (clears history)
  const navigateToRoot = useCallback((screen: Screen) => {
    setNavigationHistory([]);
    setCurrentScreen(screen);
  }, []);

  const [pendingScanNote, setPendingScanNote] = useState<{ title: string; content: string; thumbnail: string } | null>(null);
  const handleMarkTipSeen = useCallback((id: TipId) => {
    setSeenTips((prev) => (prev.includes(id) ? prev : [...prev, id]));
    markTipSeenInStorage(id);
  }, []);
  const endTutorial = useCallback(() => {
    setTutorialStep(0);
    handleMarkTipSeen('add_class');
  }, [handleMarkTipSeen]);
  const resetTips = useCallback(async () => {
    await clearSeenTips();
    setSeenTips([]);
    setTipsResetVersion((v) => v + 1);
    if (classes.length === 0) {
      setTutorialStep(1);
    }
  }, [classes.length]);

  const handleOnboardingComplete = (data: OnboardingResultData) => {
    setOnboardingDraft(data);
    setUserData((prev) => ({
      ...prev,
      name: data.name,
      username: data.username,
      grade: data.grade,
      schools: data.schools,
      primarySchool: data.schools[0] || '',
      profilePicture: data.photoUri ?? prev.profilePicture ?? null,
      avatarColor: data.avatarColor ?? prev.avatarColor ?? DEFAULT_AVATAR_COLOR,
    }));
    AsyncStorage.setItem('citadel_pending_onboarding', JSON.stringify(data)).catch(() => {});
    setSignInOnly(false);
    setSignInSubStep('terms');
    setSignInSubStepKey((k) => k + 1);
    navigateDirect('signin');
  };

  const handleBeforeSignUp = () => {
    pendingTutorialRef.current = true;
    pendingWelcomeDoneRef.current = true;
  };

  const handleCancelSignUp = () => {
    pendingTutorialRef.current = false;
    pendingWelcomeDoneRef.current = false;
  };

  const handleSignIn = async (profilePicture: string | null, displayName?: string, isNewAccount?: boolean) => {
    const sessionData = await supabase.auth.getSession();
    const sessionUser = sessionData.data.session?.user;
    const { data: userCheck, error: userCheckErr } = await supabase.auth.getUser();
    const verifiedUser = userCheck?.user;
    const verifiedEmail = verifiedUser?.email?.trim() || sessionUser?.email?.trim() || '';
    const userId = verifiedUser?.id || sessionUser?.id;

    if (!userId || userCheckErr || !verifiedEmail) {
      pendingTutorialRef.current = false;
      pendingWelcomeDoneRef.current = false;
      if (isNewAccount) {
        setSignInOnly(false);
        setSignInSubStep('account');
        setSignInSubStepKey((k) => k + 1);
        setCurrentScreen('signin');
      }
      return;
    }

    setSignInInitialError(null);

    if (isNewAccount) {
      pendingTutorialRef.current = true;
      pendingWelcomeDoneRef.current = true;
    }

    if (!isRecoveryInProgress() && !dataLoadedRef.current) {
      await fetchProfile(userId);
    } else if (isNewAccount) {
      setCurrentScreen('welcome-done');
    }

    const avatarToUpload = profilePicture || onboardingDraft.photoUri || null;
    if (avatarToUpload && userId) {
      const publicUrl = await uploadAvatar(userId, avatarToUpload);
      if (publicUrl) {
        setUserData(prev => ({ ...prev, profilePicture: publicUrl }));
        const { error } = await supabase.from('profiles').update({ avatar_url: publicUrl }).eq('id', userId);
        if (error) console.error('Error saving avatar URL to profile:', error.message);
      }
    }
  };

  const finishWelcomeDone = useCallback(async (openAddClasses: boolean) => {
    pendingWelcomeDoneRef.current = false;
    pendingTutorialRef.current = false;
    if (openAddClasses) {
      setAutoOpenAddClass(true);
    }
    setCurrentScreen('home');
    const uid = session?.user?.id;
    if (uid) {
      try {
        const tutorialKey = `tutorial_seen_${uid}`;
        const seen = await AsyncStorage.getItem(tutorialKey);
        if (!seen) {
          await AsyncStorage.setItem(tutorialKey, 'true');
          setTimeout(() => setTutorialStep(1), 800);
        }
      } catch {}
    }
  }, [session?.user?.id]);

  const handleClassCreated = useCallback((classId: string) => {
    setNewClassBannerId(classId);
  }, []);

  const handleAddClass = (newClass: ClassData) => {
    const incomingCode = newClass.classCode ? normalizeClassCode(newClass.classCode) : '';
    if (incomingCode) {
      removedCodesRef.current.delete(incomingCode);
    }
    if (tutorialStep === 1) {
      setSelectedClassId(newClass.id);
      endTutorial();
    }
    const classWithImage = {
      ...newClass,
      image: resolveClassImage(newClass.image, newClass.title),
    };
    setClasses((prev) => {
      const alreadyExists = prev.some(
        (c) =>
          c.id === newClass.id ||
          (incomingCode && normalizeClassCode(c.classCode || '') === incomingCode)
      );
      if (alreadyExists) return prev;
      return sortClassesByBlock([...prev, classWithImage]);
    });
  };
  const handleRemoveClass = async (id: string) => {
    removeActionOccurredRef.current = true;
    const target = classes.find((c) => c.id === id);
    const normalized = target?.classCode ? normalizeClassCode(target.classCode) : '';
    if (normalized) {
      removedCodesRef.current.add(normalized);
      syncedClassSigRef.current.delete(normalized);
      registeredCodesSessionRef.current.delete(normalized);
    }
    setClasses((prev) => prev.filter((c) => c.id !== id));
    invalidateAddClassSchoolCache();

    if (target?.classCode && session?.user?.id) {
      const uid = session.user.id;
      try {
        const { error } = await supabase.rpc('leave_class', { p_code: target.classCode });
        if (error) {
          console.error('Error leaving class:', error.message);
          await addPendingLeave(uid, target.classCode);
          Alert.alert(
            "Couldn't Remove Class",
            "Couldn't remove this class from your school. Try again."
          );
        } else {
          await removePendingLeave(uid, target.classCode);
          invalidateAddClassSchoolCache();
        }
      } catch (err) {
        console.error('Error leaving class:', err);
        await addPendingLeave(uid, target.classCode);
        Alert.alert(
          "Couldn't Remove Class",
          "Couldn't remove this class from your school. Try again."
        );
      }
    }
  };
  const handleUpdateClass = (updatedClass: ClassData, options?: { immediate?: boolean }) => {
    if (options?.immediate || updatedClass.deleted) {
      const prevTarget = latestClassesRef.current.find((c) => c.id === updatedClass.id);
      if (options?.immediate || (prevTarget && prevTarget.deleted !== updatedClass.deleted)) {
        immediateClassesSaveRef.current = true;
      }
    }
    const classWithImage = {
      ...updatedClass,
      image: resolveClassImage(updatedClass.image, updatedClass.title),
    };
    setClasses((prev) => sortClassesByBlock(prev.map((c) => (c.id === updatedClass.id ? classWithImage : c))));
  };

  const handleUpdateProfile = async (updates: Partial<UserData>) => {
    const cleanedSchools =
      updates.schools !== undefined
        ? updates.schools.map((s) => s.trim()).filter(Boolean)
        : undefined;

    // Never allow an update that would leave the user's school list empty
    if (cleanedSchools !== undefined && cleanedSchools.length === 0) {
      return;
    }

    const sanitizedUpdates: Partial<UserData> = { ...updates };
    if (cleanedSchools !== undefined) {
      sanitizedUpdates.schools = cleanedSchools;
      if (!sanitizedUpdates.primarySchool || !sanitizedUpdates.primarySchool.trim()) {
        sanitizedUpdates.primarySchool = cleanedSchools[0];
      }
    } else if (sanitizedUpdates.primarySchool !== undefined && !sanitizedUpdates.primarySchool.trim()) {
      if (userData.schools.length > 0) {
        sanitizedUpdates.primarySchool = userData.schools[0];
      } else {
        delete sanitizedUpdates.primarySchool;
      }
    }

    const previousUserData = userData;
    if (sanitizedUpdates.aiConsentAt !== undefined) {
      aiDeclinedThisSessionRef.current = false;
      markAIOptedOut(sanitizedUpdates.aiConsentAt === null);
    }
    setUserData((prev) => ({ ...prev, ...sanitizedUpdates }));

    if (session?.user?.id) {
      const dbUpdates: any = {};
      if (sanitizedUpdates.name !== undefined) dbUpdates.display_name = sanitizedUpdates.name;
      if (sanitizedUpdates.username !== undefined) dbUpdates.username = sanitizedUpdates.username;
      if (sanitizedUpdates.grade !== undefined) dbUpdates.grade = sanitizedUpdates.grade;
      if (sanitizedUpdates.schools !== undefined) {
        dbUpdates.schools = sanitizedUpdates.schools;
        dbUpdates.school = sanitizedUpdates.primarySchool || sanitizedUpdates.schools[0];
      }
      if (sanitizedUpdates.primarySchool !== undefined) {
        dbUpdates.school = sanitizedUpdates.primarySchool;
      }
      if (sanitizedUpdates.profilePicture !== undefined) dbUpdates.avatar_url = sanitizedUpdates.profilePicture;

      if (Object.keys(dbUpdates).length > 0) {
        const { error: profileError } = await supabase
          .from('profiles')
          .update(dbUpdates)
          .eq('id', session.user.id);
        if (profileError) {
          setUserData(previousUserData);
          throw new Error(profileError.message || 'Could not update profile.');
        }
      }

      if (sanitizedUpdates.email !== undefined && sanitizedUpdates.email !== userData.email) {
        const { error } = await supabase.auth.updateUser({ email: sanitizedUpdates.email });
        if (error) {
          Alert.alert('Email Update Failed', error.message);
          setUserData((prev) => ({ ...prev, email: userData.email }));
        } else {
          Alert.alert('Check your inbox', 'A confirmation link has been sent to your new email address.');
        }
      }
    }
  };

  const clearUserLocalStorage = useCallback(async (userId?: string) => {
    const keysToRemove = new Set<string>([
      'citadel_pending_onboarding',
      'citadel_pending_ai_consent',
      'citadel_pending_age_verified',
      'citadel_apple_name',
      CITADEL_TIPS_SEEN_KEY,
      CITADEL_TIPS_MIGRATED_KEY,
      'citadel_recent_searches',
    ]);
    if (userId) {
      keysToRemove.add(`tutorial_seen_${userId}`);
      keysToRemove.add(`@ai_opted_out_${userId}`);
      keysToRemove.add(`@shortcuts_${userId}`);
      keysToRemove.add(`@pending_leave_classes_${userId}`);
    }
    try {
      const allKeys = await AsyncStorage.getAllKeys();
      for (const key of allKeys) {
        if (
          key.startsWith('tutorial_seen_') ||
          key.startsWith('@ai_opted_out_') ||
          key.startsWith('@shortcuts_') ||
          key.startsWith('@pending_leave_classes_') ||
          key.startsWith('citadel_class_summary_') ||
          (key.startsWith('sb-') && key.includes('auth-token'))
        ) {
          keysToRemove.add(key);
        }
      }
    } catch {}
    await AsyncStorage.multiRemove(Array.from(keysToRemove)).catch(() => {});
  }, []);

  const handleLogout = async () => {
    authEpochRef.current += 1;
    await signOutFromGoogle().catch(() => {});
    await supabase.auth.signOut().catch(() => {});
    setSession(null);
    setNavigationHistory([]);
    resetOnboardingState(true);
    setSignInInitialError(null);
    setCurrentScreen('onboarding');
  };

  const handleDeleteAccountStart = useCallback(() => {
    accountDeletionInProgressRef.current = true;
    authEpochRef.current += 1;
  }, []);

  const handleDeleteAccountEnd = useCallback(() => {
    accountDeletionInProgressRef.current = false;
  }, []);

  const handleAccountDeleted = useCallback(async () => {
    accountDeletionInProgressRef.current = true;
    authEpochRef.current += 1;
    const deletedUserId =
      sessionRef.current?.user?.id ||
      pendingSocialUser?.userId ||
      undefined;

    if (classesSaveTimerRef.current) {
      clearTimeout(classesSaveTimerRef.current);
      classesSaveTimerRef.current = null;
    }
    if (saveClassesRetryTimerRef.current) {
      clearTimeout(saveClassesRetryTimerRef.current);
      saveClassesRetryTimerRef.current = null;
    }
    lastSavedClassesRef.current = [];
    removeActionOccurredRef.current = false;
    dataLoadedRef.current = false;
    skipClassesSaveRef.current = false;
    pendingClassesSaveRef.current = false;
    immediateClassesSaveRef.current = false;
    removedCodesRef.current.clear();
    syncedClassSigRef.current.clear();
    registeredCodesSessionRef.current.clear();
    aiDeclinedThisSessionRef.current = false;

    await signOutFromGoogle().catch(() => {});
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});

    await clearUserLocalStorage(deletedUserId);

    invalidateAddClassSchoolCache();
    setSession(null);
    setAuthInitialized(true);
    setNavigationHistory([]);
    setClasses(defaultClasses);
    setShortcuts([]);
    setFriends([]);
    setFriendRequests([]);
    setClassInvites([]);
    setUnitProgress({});
    setSelectedClassId('1');
    setNewClassBannerId(null);
    setAIOptedOut(false);
    setSelectedPerson(null);
    setSelectedSchool('');
    setPendingChatFriendId(null);
    setUnreadMessageCount(0);
    setMessageNotification(null);
    setBlockedUserIds(new Set());
    setPendingSocialUser(null);
    setSocialBirthYear(null);
    setShowSocialBirthYearPicker(false);
    setSocialAgreedTerms(false);
    setSocialSubmitting(false);
    setSocialDeleteError(null);
    setSignInInitialError(null);
    setTutorialStep(0);
    setSeenTips([]);
    setTipsLoaded(true);
    setTipsMigrated(false);
    setTipsResetVersion((v) => v + 1);
    resetOnboardingState(true);
    setCurrentScreen('onboarding');
    accountDeletionInProgressRef.current = false;
  }, [clearUserLocalStorage, pendingSocialUser?.userId, resetOnboardingState]);

  const handleRequireSignIn = async (message = 'Please sign in again to delete your account.') => {
    accountDeletionInProgressRef.current = false;
    authEpochRef.current += 1;
    await signOutFromGoogle().catch(() => {});
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    setSession(null);
    setNavigationHistory([]);
    setPendingSocialUser(null);
    setSocialBirthYear(null);
    setSocialAgreedTerms(false);
    setSocialSubmitting(false);
    resetOnboardingState(true);
    setSignInOnly(true);
    setSignInInitialError(message);
    navigateDirect('signin');
  };

  const openPersonProfile = (person: FriendData) => {
    setSelectedPerson(person);
    navigateTo('person-profile');
  };

  const openPersonByName = (name: string) => {
    const found = friends.find(f => f.name.toLowerCase() === name.toLowerCase());
    if (found) {
      openPersonProfile(found);
    } else {
      openPersonProfile({
        id: name.toLowerCase().replace(/\s/g, '-'),
        name,
        color: '#E0E7FF',
        status: 'offline',
      });
    }
  };

  const openInfoPage = (page: 'help' | 'terms' | 'privacy') => {
    setActiveInfoPage(page);
    navigateTo('info-page');
  };

  const openSchool = (schoolName: string) => {
    setSelectedSchool(schoolName);
    navigateTo('school');
  };



  const handleShareApp = async () => {
    try {
      await Share.share({
        message: 'Check out Citadel — the study app that makes school way better! 🎓🔥 Download it now!',
      });
    } catch { }
  };

  const handleOpenCourse = (classId: string) => {
    setNewClassBannerId((prev) => (prev && prev !== classId ? null : prev));
    setSelectedClassId(classId);
    navigateTo('course-detail');
  };

  const [initialFileId, setInitialFileId] = useState<number | null>(null);

  const openFiles = (classId?: string, fileId?: number) => {
    if (classId) setSelectedClassId(classId);
    setInitialFileId(fileId ?? null);
    navigateTo('files');
  };

  const openScan = () => {
    navigateTo('scan');
  };

  const openFriends = () => {
    setUnreadMessageCount(0);
    navigateTo('friends');
  };

  const handleSaveScan = (classId: string, file: FileData) => {
    setClasses((prev) =>
      prev.map((cls) =>
        cls.id === classId
          ? { ...cls, files: [file, ...cls.files], documents: cls.documents + 1 }
          : cls
      )
    );
    setSelectedClassId(classId);
    // Set pending note for unit assignment
    setPendingScanNote({
      title: file.previewTitle || file.name,
      content: file.previewText || '',
      thumbnail: file.thumbnail || '',
    });
    navigateTo('course-detail');
  };

  const handleAutoSort = (classId: string, updatedUnits: UnitData[], newFiles: FileData[]) => {
    setClasses((prev) =>
      prev.map((cls) =>
        cls.id === classId
          ? {
              ...cls,
              units: updatedUnits,
              files: [...newFiles, ...cls.files],
              documents: cls.documents + newFiles.length,
            }
          : cls
      )
    );
    setSelectedClassId(classId);
    navigateTo('course-detail');
  };

  const selectedClass = classes.find((c) => c.id === selectedClassId) || classes[0];

  const activeFriends = useMemo(() => friends.filter((f) => !blockedUserIds.has(f.id)), [friends, blockedUserIds]);
  const activeFriendRequests = useMemo(
    () => friendRequests.filter((r) => !blockedUserIds.has(r.from_user_id) && !blockedUserIds.has(r.to_user_id)),
    [friendRequests, blockedUserIds]
  );
  const activeClassInvites = useMemo(
    () => classInvites.filter((i) => !blockedUserIds.has(i.from_user_id)),
    [classInvites, blockedUserIds]
  );

  const isAuthOrSplash =
    currentScreen === 'splash' ||
    currentScreen === 'onboarding' ||
    currentScreen === 'signin' ||
    currentScreen === 'welcome-done';
  const isPushed = !isAuthOrSplash && !isTabScreen(currentScreen);
  const courseOpen = currentScreen === 'course-detail' && !!selectedClass;

  const prevCourseOpenRef = useRef(false);
  useLayoutEffect(() => {
    if (courseOpen && !prevCourseOpenRef.current) {
      if (reduceMotionRef.current) {
        classBackX.setValue(0);
      } else {
        classBackX.setValue(screenWidth);
        Animated.timing(classBackX, {
          toValue: 0,
          duration: 350,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      }
    } else if (!courseOpen) {
      classBackX.setValue(screenWidth);
    }
    prevCourseOpenRef.current = courseOpen;
  }, [courseOpen, classBackX, screenWidth]);

  const prevPushedStateRef = useRef({
    isPushed: false,
    screen: currentScreen,
    historyLen: navigationHistory.length,
  });
  useLayoutEffect(() => {
    const prev = prevPushedStateRef.current;
    const historyLen = navigationHistory.length;
    if (!isPushed) {
      pageBackX.setValue(screenWidth);
    } else if (!prev.isPushed || (currentScreen !== prev.screen && historyLen >= prev.historyLen)) {
      if (reduceMotionRef.current) {
        pageBackX.setValue(0);
      } else {
        pageBackX.setValue(screenWidth);
        Animated.timing(pageBackX, {
          toValue: 0,
          duration: 350,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      }
    } else if (currentScreen !== prev.screen && historyLen < prev.historyLen) {
      pageBackX.setValue(0);
    }
    prevPushedStateRef.current = { isPushed, screen: currentScreen, historyLen };
  }, [isPushed, currentScreen, navigationHistory.length, pageBackX, screenWidth]);

  const baseTab: TabScreen = useMemo(() => {
    if (isTabScreen(currentScreen)) return currentScreen;
    for (let i = navigationHistory.length - 1; i >= 0; i--) {
      const entry = navigationHistory[i];
      if (isTabScreen(entry)) return entry;
    }
    return 'home';
  }, [currentScreen, navigationHistory]);

  const previousPushedScreen: Screen | null = useMemo(() => {
    if (!isPushed || navigationHistory.length === 0) return null;
    const prev = navigationHistory[navigationHistory.length - 1];
    if (
      isTabScreen(prev) ||
      prev === 'splash' ||
      prev === 'onboarding' ||
      prev === 'signin'
    ) {
      return null;
    }
    return prev;
  }, [isPushed, navigationHistory]);

  const renderPushedPage = (screen: Screen, interactive = true) => {
    const baseEnabled =
      interactive &&
      tutorialStep === 0 &&
      pendingSocialUser === null;

    if (screen === 'profile') {
      return (
        <EdgeSwipeBack
          onBack={goBack}
          progress={interactive ? pageBackX : undefined}
          enabled={baseEnabled}
        >
          <ProfileScreen
            userData={userData}
            onUpdateProfile={handleUpdateProfile}
            onBack={goBack}
            onLogout={handleLogout}
            onRequireSignIn={handleRequireSignIn}
            onDeleteAccountStart={handleDeleteAccountStart}
            onDeleteAccountEnd={handleDeleteAccountEnd}
            onDeleteAccountSuccess={handleAccountDeleted}
            classes={classes}
            friends={activeFriends}
            onPersonOpen={(person) => openPersonProfile(person)}
            onInfoPage={openInfoPage}
            onShareApp={handleShareApp}
            onShowTipsAgain={resetTips}
            session={session}
            onSchoolOpen={(schoolName: string) => openSchool(schoolName)}
          />
        </EdgeSwipeBack>
      );
    }

    if (screen === 'person-profile' && selectedPerson) {
      return (
        <EdgeSwipeBack
          onBack={goBack}
          progress={interactive ? pageBackX : undefined}
          enabled={baseEnabled && !personModalOpen}
        >
          <PersonProfileScreen
            person={selectedPerson}
            onBack={goBack}
            onChat={() => {
              setPendingChatFriendId(selectedPerson.id);
              navigateTo('friends');
            }}
            classes={classes}
            isFriend={activeFriends.some(f => f.id === selectedPerson.id)}
            onBlockUser={handleBlockUser}
            onModalChange={setPersonModalOpen}
            onAddFriend={async (personId) => {
              if (!session?.user?.id) return;
              // Look up the person's username to use the proper send request flow
              const { data: targetProfile } = await supabase
                .from('profiles')
                .select('username, display_name')
                .eq('id', personId)
                .single();
              if (targetProfile?.username) {
                const result = await handleSendRequest(targetProfile.username);
                if (result.success) success(); else hapticError();
                Alert.alert(
                  result.success ? 'Request Sent!' : 'Could Not Send',
                  result.message
                );
              } else {
                // Fallback: direct insert
                const { error } = await supabase.from('friend_requests').insert({
                  from_user_id: session.user.id,
                  to_user_id: personId,
                });
                if (error) {
                  hapticError();
                  Alert.alert('Error', error.code === '23505' ? 'Friend request already sent.' : 'Could not send request. Please try again.');
                } else {
                  success();
                  Alert.alert('Request Sent!', 'Your friend request has been sent.');
                }
              }
            }}
            onRemoveFriend={async (personId) => {
              if (!session?.user?.id) return;
              warning();
              await supabase.from('friends').delete().eq('user_id', session.user.id).eq('friend_id', personId);
              await supabase.from('friends').delete().eq('user_id', personId).eq('friend_id', session.user.id);
              await loadFriends(session.user.id);
              Alert.alert('Removed', 'Friend has been removed.');
            }}
            onSchoolOpen={(schoolName: string) => openSchool(schoolName)}
            onSendClassInvite={(toUserId: string, cls: ClassData[]) => handleSendClassInvite(toUserId, cls)}
            session={session}
          />
        </EdgeSwipeBack>
      );
    }

    if (screen === 'info-page') {
      return (
        <EdgeSwipeBack
          onBack={goBack}
          progress={interactive ? pageBackX : undefined}
          enabled={baseEnabled}
        >
          <InfoPageScreen
            page={activeInfoPage}
            onBack={goBack}
            supportEmail={SUPPORT_EMAIL}
          />
        </EdgeSwipeBack>
      );
    }

    if (screen === 'school') {
      return (
        <EdgeSwipeBack
          onBack={goBack}
          progress={interactive ? pageBackX : undefined}
          enabled={baseEnabled}
        >
          <SchoolScreen
            schoolName={selectedSchool}
            onBack={goBack}
            onPersonOpen={(person) => openPersonProfile(person)}
            classes={classes}
            currentUserId={session?.user?.id || null}
            userSchools={userData.schools}
            primarySchool={userData.primarySchool}
            onUpdateProfile={handleUpdateProfile}
            onAddClass={handleAddClass}
            onCourseOpen={handleOpenCourse}
            aiConsentAt={userData.aiConsentAt}
            aiOptedOut={aiOptedOut}
            requireAIConsent={requestAIConsent}
            onClassCreated={handleClassCreated}
          />
        </EdgeSwipeBack>
      );
    }

    return null;
  };

  if (!fontsLoaded || !authInitialized) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#3D0C11" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <View style={styles.container}>
        <StatusBar style="light" />
        {currentScreen === 'splash' && <SplashScreen />}
        {currentScreen === 'onboarding' && (
          <OnboardingScreen
            key={onboardingKey}
            onGetStarted={handleOnboardingComplete}
            onSignIn={() => {
              pendingWelcomeDoneRef.current = false;
              AsyncStorage.removeItem('citadel_pending_age_verified').catch(() => {});
              setSignInInitialError(null);
              setSignInOnly(true);
              navigateDirect('signin');
            }}
            initialData={onboardingDraft}
            initialStep={onboardingInitialStep}
          />
        )}
        {currentScreen === 'signin' && (
          <SignInScreen
            onSignIn={handleSignIn}
            onBack={() => {
              setSignInInitialError(null);
              if (!signInOnly) {
                setOnboardingInitialStep(5);
              } else {
                setOnboardingInitialStep(0);
              }
              navigateDirect('onboarding');
            }}
            onBeforeSignUp={handleBeforeSignUp}
            onCancelSignUp={handleCancelSignUp}
            signInOnly={signInOnly}
            initialSubStep={signInSubStep}
            initialSubStepKey={signInSubStepKey}
            onGoToSignUp={() => {
              pendingWelcomeDoneRef.current = false;
              setSignInInitialError(null);
              setSignInOnly(false);
              setSignInSubStep('terms');
              setOnboardingInitialStep(1);
              navigateDirect('onboarding');
            }}
            userName={signInOnly ? undefined : userData.name}
            userUsername={signInOnly ? undefined : userData.username}
            userGrade={signInOnly ? undefined : userData.grade}
            userSchool={signInOnly ? undefined : userData.primarySchool}
            userSchools={signInOnly ? undefined : userData.schools}
            initialProfilePicture={signInOnly ? null : onboardingDraft.photoUri ?? userData.profilePicture}
            initialAvatarColor={signInOnly ? undefined : onboardingDraft.avatarColor ?? userData.avatarColor}
            initialError={signInInitialError}
            supportEmail={SUPPORT_EMAIL}
          />
        )}
        {currentScreen === 'welcome-done' && (
          <WelcomeDoneScreen
            name={userData.name}
            username={userData.username}
            grade={userData.grade}
            school={userData.primarySchool}
            photoUri={userData.profilePicture}
            avatarColor={userData.avatarColor}
            userId={session?.user?.id}
            onAddClasses={() => finishWelcomeDone(true)}
            onMaybeLater={() => finishWelcomeDone(false)}
          />
        )}
        {!isAuthOrSplash && (
          <View collapsable={false} style={{ flex: 1 }}>
            <SwipeBackUnderlay
              progress={pageBackX}
              active={isPushed && !previousPushedScreen}
            >
              <View collapsable={false} style={{ flex: 1 }} pointerEvents={isPushed ? 'none' : 'auto'}>
                <NativeTabs
                  currentScreen={baseTab}
                  unreadMessageCount={unreadMessageCount}
                  tutorialStep={tutorialStep}
                  onHome={() => {
                    setInitialFileId(null);
                    if (currentScreen === 'course-detail') {
                      goBack();
                    } else if (currentScreen !== 'home') {
                      navigateToRoot('home');
                    }
                  }}
                  onScan={() => {
                    setInitialFileId(null);
                    openScan();
                  }}
                  onPeople={() => {
                    setInitialFileId(null);
                    openFriends();
                  }}
                  onFiles={() => openFiles()}
                  onSearch={() => {
                    setInitialFileId(null);
                    navigateTo('search');
                  }}
                  renderTabContent={(key) => {
                    if (key === 'home') {
                      const courseOpen = currentScreen === 'course-detail' && !!selectedClass;
                      return (
                        <View collapsable={false} style={{ flex: 1 }}>
                          <SwipeBackUnderlay progress={classBackX} active={courseOpen}>
                            <View collapsable={false} style={{ flex: 1 }} pointerEvents={courseOpen ? 'none' : 'auto'}>
                              <HomeScreen
                                onCourseOpen={handleOpenCourse}
                                onFilesOpen={openFiles}
                                onScanOpen={openScan}
                                onFriendsOpen={openFriends}
                                onProfileOpen={() => navigateTo('profile')}
                                userName={userData.name}
                                profilePicture={userData.profilePicture}
                                grade={userData.grade}
                                school={userData.primarySchool}
                                schools={userData.schools}
                                onUpdateProfile={handleUpdateProfile}
                                classes={classes}
                                onAddClass={handleAddClass}
                                onRemoveClass={handleRemoveClass}
                                onUpdateClass={handleUpdateClass}
                                shortcuts={shortcuts}
                                onUpdateShortcuts={handleUpdateShortcuts}
                                onSchoolOpen={(schoolName: string) => openSchool(schoolName)}
                                onClassCreated={handleClassCreated}
                                aiConsentAt={userData.aiConsentAt}
                                aiOptedOut={aiOptedOut}
                                requireAIConsent={requestAIConsent}
                                classInvites={classInvites}
                                onAcceptClassInvite={handleAcceptClassInvite}
                                onDeclineClassInvite={handleDeclineClassInvite}
                                tutorialStep={tutorialStep}
                                onTutorialComplete={endTutorial}
                                onTutorialSkip={endTutorial}
                                seenTips={seenTips}
                                tipsLoaded={tipsLoaded && tipsMigrated}
                                tipsResetVersion={tipsResetVersion}
                                onMarkTipSeen={handleMarkTipSeen}
                                autoOpenAddClass={autoOpenAddClass}
                                onAutoOpenAddClassHandled={() => setAutoOpenAddClass(false)}
                                friendsCount={activeFriends.length}
                              />
                            </View>
                          </SwipeBackUnderlay>
                          {courseOpen && selectedClass && (
                            <View collapsable={false} style={StyleSheet.absoluteFill}>
                              <CourseDetailScreen
                                classData={selectedClass}
                                currentUserId={session?.user?.id ?? null}
                                blockedUserIds={blockedUserIds}
                                onBack={() => { setNewClassBannerId(null); goBack(); }}
                                showInviteBanner={newClassBannerId === selectedClass.id}
                                onDismissInviteBanner={() => setNewClassBannerId(null)}
                                onUpdateClass={handleUpdateClass}
                                onPersonOpen={(name) => openPersonByName(name)}
                                unitProgress={unitProgress}
                                onUpdateProgress={handleUpdateProgress}
                                userName={userData.name}
                                onSendClassInvite={(toUserId: string, cls: ClassData[]) => handleSendClassInvite(toUserId, cls)}
                                pendingScanNote={pendingScanNote}
                                onClearPendingScanNote={() => setPendingScanNote(null)}
                                onRequestAIConsent={requestAIConsent}
                                requireAIConsent={requireAIConsent}
                                hasAIConsent={!!userData.aiConsentAt}
                                backSwipeProgress={classBackX}
                                seenTips={seenTips}
                                tipsLoaded={tipsLoaded && tipsMigrated}
                                tipsResetVersion={tipsResetVersion}
                                onMarkTipSeen={handleMarkTipSeen}
                              />
                            </View>
                          )}
                        </View>
                      );
                    }
                    if (key === 'files') {
                      return (
                        <FilesScreen
                          classes={classes}
                          currentUserId={session?.user?.id ?? null}
                          blockedUserIds={blockedUserIds}
                          initialClassId={selectedClassId}
                          initialFileId={initialFileId}
                          onBack={() => { setInitialFileId(null); goBack(); }}
                          onScan={() => { setInitialFileId(null); openScan(); }}
                          onUpdateClass={handleUpdateClass}
                          onRequestAIConsent={requestAIConsent}
                          requireAIConsent={requireAIConsent}
                          hasAIConsent={!!userData.aiConsentAt}
                          seenTips={seenTips}
                          tipsLoaded={tipsLoaded && tipsMigrated}
                          tipsResetVersion={tipsResetVersion}
                          onMarkTipSeen={handleMarkTipSeen}
                        />
                      );
                    }
                    if (key === 'scan') {
                      return (
                        <ScanScreen
                          onHome={() => navigateToRoot('home')}
                          classes={classes}
                          currentUserId={session?.user?.id ?? null}
                          onSaveScan={handleSaveScan}
                          onAutoSort={handleAutoSort}
                          onAddClass={handleAddClass}
                          onOpenCourse={handleOpenCourse}
                          onOpenFile={(classId, fileId) => openFiles(classId, fileId)}
                          userName={userData.name}
                          school={userData.primarySchool}
                          schools={userData.schools}
                          onUpdateProfile={handleUpdateProfile}
                          onRequestAIConsent={requestAIConsent}
                          requireAIConsent={requireAIConsent}
                          hasAIConsent={!!userData.aiConsentAt}
                          aiConsentAt={userData.aiConsentAt}
                          aiOptedOut={aiOptedOut}
                          seenTips={seenTips}
                          tipsLoaded={tipsLoaded && tipsMigrated}
                          tipsResetVersion={tipsResetVersion}
                          onMarkTipSeen={handleMarkTipSeen}
                        />
                      );
                    }
                    if (key === 'search') {
                      return (
                        <SearchScreen
                          classes={classes}
                          friends={activeFriends}
                          blockedUserIds={blockedUserIds}
                          currentUsername={userData.username}
                          currentUserName={userData.name}
                          onCourseOpen={handleOpenCourse}
                          onOpenFile={(classId, fileId) => openFiles(classId, fileId)}
                          onPersonOpen={(person) => openPersonProfile(person)}
                          onScanOpen={openScan}
                          onFilesOpen={() => openFiles()}
                          onFriendsOpen={openFriends}
                          aiConsentAt={userData.aiConsentAt}
                          aiOptedOut={aiOptedOut}
                          requireAIConsent={requestAIConsent}
                        />
                      );
                    }
                    return (
                      <FriendsScreen
                        profilePicture={userData.profilePicture}
                        userName={userData.name}
                        userUsername={userData.username}
                        onPersonOpen={(person) => openPersonProfile(person)}
                        onProfileOpen={() => navigateTo('profile')}
                        friends={activeFriends}
                        friendRequests={activeFriendRequests}
                        onSendRequest={handleSendRequest}
                        onAcceptRequest={handleAcceptRequest}
                        onDeclineRequest={handleDeclineRequest}
                        onCancelRequest={handleCancelRequest}
                        classes={classes}
                        userSchool={userData.primarySchool}
                        userSchools={userData.schools}
                        onSchoolOpen={(schoolName: string) => openSchool(schoolName)}
                        classInvites={activeClassInvites}
                        onAcceptClassInvite={handleAcceptClassInvite}
                        onDeclineClassInvite={handleDeclineClassInvite}
                        onRefreshFriends={handleRefreshFriends}
                        onBlockUser={handleBlockUser}
                        initialChatFriendId={pendingChatFriendId}
                        onClearInitialChat={() => setPendingChatFriendId(null)}
                        seenTips={seenTips}
                        tipsLoaded={tipsLoaded && tipsMigrated}
                        tipsResetVersion={tipsResetVersion}
                        onMarkTipSeen={handleMarkTipSeen}
                      />
                    );
                  }}
                />
              </View>
            </SwipeBackUnderlay>
            {isPushed && previousPushedScreen && (
              <View style={StyleSheet.absoluteFill} pointerEvents="none">
                <SwipeBackUnderlay progress={pageBackX} active>
                  {renderPushedPage(previousPushedScreen, false)}
                </SwipeBackUnderlay>
              </View>
            )}
            {isPushed && (
              <View style={StyleSheet.absoluteFill}>
                {renderPushedPage(currentScreen, true)}
              </View>
            )}
          </View>
        )}

        {/* Message Notification Banner */}
        {messageNotification && currentScreen !== 'friends' && (
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={() => {
              setMessageNotification(null);
              setUnreadMessageCount(0);
              navigateTo('friends');
            }}
            style={{
              position: 'absolute', top: 60, left: 16, right: 16,
              backgroundColor: 'white', borderRadius: 20, padding: 14,
              flexDirection: 'row', alignItems: 'center', gap: 10,
              shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 16, shadowOffset: { width: 0, height: 4 },
              elevation: 8, borderWidth: 1.5, borderColor: '#F0E0D0',
            }}
          >
            <View style={{
              width: 38, height: 38, borderRadius: 12,
              backgroundColor: `${colors.maroon}14`,
              alignItems: 'center', justifyContent: 'center',
            }}>
              <Ionicons name="chatbubble" size={16} color={colors.maroon} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13, fontFamily: fonts.bold, color: colors.textPrimary }}>
                {messageNotification.senderName}
              </Text>
              <Text style={{ fontSize: 12, fontFamily: fonts.regular, color: colors.textSecondary }} numberOfLines={1}>
                {messageNotification.text}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setMessageNotification(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={16} color={colors.textTertiary} />
            </TouchableOpacity>
          </TouchableOpacity>
        )}

        {/* Apple 5.1.4 Age Gate & Terms for Social Sign-in Users */}
        <Modal visible={pendingSocialUser !== null} transparent animationType="slide">
          <View style={styles.modalBackdrop}>
            <View style={styles.ageGateCard}>
              <View style={styles.aiConsentIconCircle}>
                <Ionicons name="shield-checkmark" size={28} color={colors.maroon} />
              </View>
              <Text style={styles.aiConsentTitle}>Welcome to Citadel</Text>
              <Text style={styles.ageGateSubtitle}>
                Please confirm your birth year and review our guidelines to complete your account setup.
              </Text>

              {/* Birth Year Button + Inline Picker */}
              <TouchableOpacity
                style={[styles.yearSelectorBtn, showSocialBirthYearPicker && { marginBottom: 8 }]}
                onPress={() => setShowSocialBirthYearPicker((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel={socialBirthYear ? `Birth year ${socialBirthYear}` : 'Select your birth year'}
                accessibilityState={{ expanded: showSocialBirthYearPicker }}
              >
                <Ionicons name="calendar-outline" size={18} color={colors.textSecondary} />
                <Text style={socialBirthYear ? styles.yearSelectorTextSelected : styles.yearSelectorTextPlaceholder}>
                  {socialBirthYear ? `Birth Year: ${socialBirthYear}` : 'Select your birth year'}
                </Text>
                <View style={{ transform: [{ rotate: showSocialBirthYearPicker ? '180deg' : '0deg' }] }}>
                  <Ionicons name="chevron-down" size={18} color={colors.textSecondary} />
                </View>
              </TouchableOpacity>

              {showSocialBirthYearPicker && (
                <ScrollView
                  style={styles.inlineYearScroll}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator
                >
                  {Array.from({ length: CURRENT_YEAR - 1939 }, (_, i) => CURRENT_YEAR - i).map((year) => {
                    const isSelected = socialBirthYear === year;
                    return (
                      <TouchableOpacity
                        key={year}
                        style={styles.inlineYearRow}
                        onPress={() => {
                          tap('light');
                          handleSelectSocialBirthYear(year);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`Birth year ${year}`}
                        accessibilityState={{ selected: isSelected }}
                      >
                        <Text style={[styles.inlineYearText, isSelected && styles.inlineYearTextSelected]}>
                          {year}
                        </Text>
                        {isSelected && <Ionicons name="checkmark" size={18} color={colors.maroon} />}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              {/* Terms Checkbox */}
              <TouchableOpacity
                style={styles.termsRow}
                onPress={() => setSocialAgreedTerms(!socialAgreedTerms)}
                activeOpacity={0.7}
              >
                <View style={[styles.checkbox, socialAgreedTerms && styles.checkboxChecked]}>
                  {socialAgreedTerms && <Ionicons name="checkmark" size={14} color="#FFF" />}
                </View>
                <Text style={styles.termsAgreementText}>
                  I agree to the{' '}
                  <Text
                    style={styles.termsLink}
                    onPress={() => Linking.openURL('https://mycitadel.us/terms').catch(() => {})}
                  >
                    Terms of Service
                  </Text>{' '}
                  and{' '}
                  <Text
                    style={styles.termsLink}
                    onPress={() => Linking.openURL('https://mycitadel.us/privacy').catch(() => {})}
                  >
                    Privacy Policy
                  </Text>
                  . Citadel has zero tolerance for objectionable content or abusive behavior.
                </Text>
              </TouchableOpacity>

              {/* Submit Button */}
              <TouchableOpacity
                style={[
                  styles.completeSetupBtn,
                  (!socialBirthYear || !socialAgreedTerms || socialSubmitting) && styles.btnDisabled,
                ]}
                onPress={handleFinishSocialAgeGate}
                disabled={!socialBirthYear || !socialAgreedTerms || socialSubmitting}
              >
                {socialSubmitting ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Text style={styles.completeSetupBtnText}>Complete Setup</Text>
                )}
              </TouchableOpacity>

              {/* Cancel / Sign Out */}
              {socialDeleteError && (
                <Text
                  style={{
                    color: '#dc2626',
                    fontFamily: fonts.medium,
                    fontSize: 13,
                    textAlign: 'center',
                    marginTop: 10,
                  }}
                >
                  {socialDeleteError}
                </Text>
              )}
              <TouchableOpacity
                style={styles.socialCancelBtn}
                onPress={async () => {
                  await signOutFromGoogle().catch(() => {});
                  await supabase.auth.signOut().catch(() => {});
                  setShowSocialBirthYearPicker(false);
                  setSession(null);
                  setPendingSocialUser(null);
                  resetOnboardingState(true);
                  setCurrentScreen('onboarding');
                }}
              >
                <Text style={styles.socialCancelBtnText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1a1a1a' },
  loadingContainer: { flex: 1, backgroundColor: '#3D0C11', alignItems: 'center', justifyContent: 'center' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  aiConsentIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(61,12,17,0.08)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  aiConsentTitle: {
    fontSize: 20,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
    marginBottom: 12,
    textAlign: 'center',
  },
  ageGateCard: {
    backgroundColor: '#FAF5EE',
    borderRadius: 24,
    padding: 24,
    width: '100%',
    maxWidth: 400,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 8,
  },
  ageGateSubtitle: {
    fontSize: 14,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 20,
  },
  yearSelectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#E8DED2',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 16,
  },
  yearSelectorTextPlaceholder: {
    fontSize: 15,
    fontFamily: fonts.regular,
    color: colors.textTertiary,
  },
  yearSelectorTextSelected: {
    fontSize: 15,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    width: '100%',
    marginBottom: 20,
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#C4B5A5',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    backgroundColor: '#FFF',
  },
  checkboxChecked: {
    backgroundColor: colors.maroon,
    borderColor: colors.maroon,
  },
  termsAgreementText: {
    flex: 1,
    fontSize: 12,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  termsLink: {
    fontFamily: fonts.bold,
    color: colors.maroon,
    textDecorationLine: 'underline',
  },
  completeSetupBtn: {
    width: '100%',
    backgroundColor: colors.maroon,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  completeSetupBtnText: {
    fontSize: 15,
    fontFamily: fonts.bold,
    color: '#FFF',
  },
  btnDisabled: {
    opacity: 0.5,
  },
  socialCancelBtn: {
    paddingVertical: 8,
  },
  socialCancelBtnText: {
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textTertiary,
  },
  inlineYearScroll: {
    width: '100%',
    maxHeight: 240,
    borderRadius: 14,
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: '#E8DED2',
    marginBottom: 16,
  },
  inlineYearRow: {
    height: 44,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E8DED2',
  },
  inlineYearText: {
    fontSize: 15,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
  },
  inlineYearTextSelected: {
    fontFamily: fonts.semiBold,
    color: colors.maroon,
  },
});
