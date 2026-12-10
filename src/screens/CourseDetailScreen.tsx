import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { getClassMemberCount } from '../lib/classCodes';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  StyleSheet,
  Modal,
  TextInput,
  Alert,
  Share,
  Animated,
  Dimensions,
  Easing,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ActionSheetIOS,
  AccessibilityInfo,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { GlassView } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { ClassCover } from '../components/ClassCover';
import { TipBubble } from '../components/TipBubble';
import { PermissionDeniedBanner } from '../components/PermissionDeniedBanner';
import { useOneTimeTip, type TipId } from '../lib/tips';
import { NoteBodyWebView } from '../components/NoteBodyWebView';
import { noteToPreviewSnippet } from '../lib/notePreview';
import { exportNoteAsPdf } from '../lib/notePdf';
import AIWorkingSteps, { AIRotatingStepRow } from '../components/AIWorkingSteps';
import { SheetHeader } from '../components/SheetHeader';
import { ShortSheet } from '../components/ShortSheet';
import { EdgeSwipeBack } from '../components/EdgeSwipeBack';
import { SwipeBackUnderlay } from '../components/SwipeBackUnderlay';
import { GlassIconButton, canUseLiquidGlass } from '../components/GlassIconButton';
import { tap, select, success, warning, error } from '../utils/haptics';
import { colors, fonts } from '../theme';
import { friendsDirectory } from '../data/friends';
import { getAPCourseFramework } from '../data/apCourseFrameworks';
import { CLASS_TEMPLATES, buildAPUnits, pickClassTemplate, type ClassTemplateId } from '../lib/classTemplates';
import { isCustomClassPhoto, resolveClassImage } from '../data/classImages';
import { RateLimitError, hadRecentScan, mergeNotesWithAI, extractTextFromImage, extractTextFromMultipleImages, generateQuizFromNotes, generateQuizHint, generateAPPracticeTest, generateAnswerExplanation, generateQuizAdvice, classifyNotesIntoUnits, cloneUnitsForClassification, placeClassifiedNoteInUnits, resolveClassifiedExistingTarget, generateClassSummary } from '../lib/gemini';

const MAX_SCAN_PAGES = 8;
const PAGE_LIMIT_MESSAGE = 'You can scan up to 8 pages at a time.';
import { uploadScanImage } from '../lib/storage';
import {
  fetchBlockedUserIds,
  isAuthorBlocked,
  normalizeTombstoneUnitTitle,
  resolveRemoteNoteAuthorId,
  withDeletedTombstones,
} from '../lib/classSync';
import { setActiveTask, updateActiveTask, clearActiveTask, useTabBottomPadding } from '../lib/activeTaskStore';
import * as FileSystemLegacy from 'expo-file-system/legacy';
import type { ClassData, FileData, SubUnitNote, UnitData, Quiz, QuizQuestion, QuizAttempt } from '../types';

interface Props {
  classData: ClassData;
  onBack: () => void;
  onUpdateClass: (updatedClass: ClassData, options?: { immediate?: boolean }) => void;
  onPersonOpen?: (name: string) => void;
  unitProgress: Record<string, boolean>;
  onUpdateProgress: (progress: Record<string, boolean>) => void;
  userName?: string;
  onSendClassInvite?: (toUserId: string, classes: ClassData[]) => void;
  currentUserId?: string | null;
  blockedUserIds?: Set<string>;
  pendingScanNote?: { title: string; content: string; thumbnail: string } | null;
  onClearPendingScanNote?: () => void;
  onRequestAIConsent?: (featureName?: string) => Promise<boolean>;
  requireAIConsent?: (featureName?: string) => Promise<boolean>;
  hasAIConsent?: boolean;
  showInviteBanner?: boolean;
  onDismissInviteBanner?: () => void;
  backSwipeProgress?: Animated.Value;
  seenTips?: TipId[];
  tipsLoaded?: boolean;
  tipsResetVersion?: number;
  onMarkTipSeen?: (id: TipId) => void;
}

const AP_PRACTICE_COUNTS = [10, 18, 25, 40];
const AP_PRACTICE_DIFFICULTIES = [
  { value: 'mixed', label: 'Mixed' },
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
] as const;
type APPracticeDifficulty = typeof AP_PRACTICE_DIFFICULTIES[number]['value'];
const EMPTY_AP_UNITS: never[] = [];

function formatToday() {
  const now = new Date();
  return `${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')}/${now.getFullYear()}`;
}

export function CourseDetailScreen({
  classData,
  onBack,
  onUpdateClass,
  onPersonOpen,
  unitProgress,
  onUpdateProgress,
  userName,
  onSendClassInvite,
  currentUserId: currentUserIdProp,
  blockedUserIds: blockedUserIdsProp,
  pendingScanNote,
  onClearPendingScanNote,
  onRequestAIConsent,
  requireAIConsent: requireAIConsentProp,
  hasAIConsent = false,
  showInviteBanner = false,
  onDismissInviteBanner,
  backSwipeProgress,
  seenTips = [],
  tipsLoaded = false,
  tipsResetVersion = 0,
  onMarkTipSeen = () => { },
}: Props) {
  const insets = useSafeAreaInsets();
  const { bottomPadding, scrollIndicatorInsets } = useTabBottomPadding();
  const { width: windowWidth } = useWindowDimensions();
  const screenWidth = windowWidth > 0 ? windowWidth : Dimensions.get('window').width;
  const scrollY = useRef(new Animated.Value(0)).current;
  const unitScrollY = useRef(new Animated.Value(0)).current;
  const unitBackX = useRef(new Animated.Value(Dimensions.get('window').width)).current;
  const [reduceTransparency, setReduceTransparency] = useState(false);
  const reduceMotionRef = useRef(false);
  const [darkStatusBar, setDarkStatusBar] = useState(false);
  const darkStatusBarRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceTransparencyEnabled()
      .then((enabled) => {
        if (mounted) setReduceTransparency(enabled);
      })
      .catch(() => {});
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) reduceMotionRef.current = enabled;
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', (enabled) => {
      setReduceTransparency(enabled);
    });
    const motionSub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      reduceMotionRef.current = enabled;
    });
    return () => {
      mounted = false;
      sub.remove();
      motionSub.remove();
    };
  }, []);

  const [headerButtonSize, setHeaderButtonSize] = useState(44);
  const heroHeight = 300 + insets.top;
  const effectiveButtonSize = Math.max(44, headerButtonSize);
  const barHeight = insets.top + 6 + effectiveButtonSize + 10;
  const compactBarFadeStart = heroHeight - barHeight;
  const compactBarFadeEnd = compactBarFadeStart + 40;
  const useLiquidGlass = !reduceTransparency && canUseLiquidGlass();

  const heroTranslateY = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [-heroHeight, 0, heroHeight],
        outputRange: [-heroHeight / 2, 0, heroHeight * 0.4],
        extrapolateLeft: 'extend',
        extrapolateRight: 'clamp',
      }),
    [scrollY, heroHeight]
  );

  const heroScale = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [-heroHeight, 0, 1],
        outputRange: [2, 1, 1],
        extrapolateLeft: 'extend',
        extrapolateRight: 'clamp',
      }),
    [scrollY, heroHeight]
  );

  const compactBarOpacity = useMemo(
    () =>
      scrollY.interpolate({
        inputRange: [compactBarFadeStart, compactBarFadeEnd],
        outputRange: [0, 1],
        extrapolate: 'clamp',
      }),
    [scrollY, compactBarFadeStart, compactBarFadeEnd]
  );

  useEffect(() => {
    const id = scrollY.addListener(({ value }) => {
      const shouldBeDark = value >= compactBarFadeEnd;
      if (shouldBeDark !== darkStatusBarRef.current) {
        darkStatusBarRef.current = shouldBeDark;
        setDarkStatusBar(shouldBeDark);
      }
    });
    return () => {
      scrollY.removeListener(id);
    };
  }, [scrollY, compactBarFadeEnd]);

  const requireAIConsent = requireAIConsentProp || onRequestAIConsent;
  const authUserIdRef = useRef<string | undefined>(currentUserIdProp || undefined);
  if (currentUserIdProp) authUserIdRef.current = currentUserIdProp;
  const [fallbackBlockedIds, setFallbackBlockedIds] = useState<Set<string>>(new Set());
  const effectiveBlockedUserIds = blockedUserIdsProp ?? fallbackBlockedIds;
  const blockedUserIdsRef = useRef(effectiveBlockedUserIds);
  blockedUserIdsRef.current = effectiveBlockedUserIds;

  useEffect(() => {
    let active = true;
    (async () => {
      let uid = currentUserIdProp || authUserIdRef.current;
      if (!uid) {
        const { data } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
        uid = data?.user?.id;
        if (active && uid) authUserIdRef.current = uid;
      }
      if (active && uid && !blockedUserIdsProp) {
        const ids = await fetchBlockedUserIds(uid);
        if (active) setFallbackBlockedIds(ids);
      }
    })();
    return () => { active = false; };
  }, [currentUserIdProp, blockedUserIdsProp]);

  const classAccent = classData.color || colors.maroon;
  const apCourseFramework = useMemo(() => getAPCourseFramework(classData.title), [classData.title]);
  const apPracticeUnits = useMemo(() => apCourseFramework?.units ?? EMPTY_AP_UNITS, [apCourseFramework]);
  const isAPClass = !!apCourseFramework || /^AP\b/i.test(classData.title.trim()) || /AP Class/i.test(classData.description);
  const themeColorChoices = [
    { hex: colors.maroon, label: 'Maroon' },
    { hex: '#0f766e', label: 'Teal' },
    { hex: '#1d4ed8', label: 'Royal' },
    { hex: '#7c3aed', label: 'Purple' },
    { hex: '#b45309', label: 'Amber' },
    { hex: '#be185d', label: 'Rose' },
    { hex: '#059669', label: 'Emerald' },
    { hex: '#4338ca', label: 'Indigo' },
    { hex: '#dc2626', label: 'Coral' },
    { hex: '#475569', label: 'Slate' },
    { hex: '#166534', label: 'Forest' },
    { hex: '#7f1d1d', label: 'Wine' },
  ];

  const [selectedUnit, setSelectedUnit] = useState<UnitData | null>(null);

  // AI-generated class summary
  const [classSummary, setClassSummary] = useState<string | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  useEffect(() => {
    const totalNotes = classData.units.reduce((a, u) => a + u.subUnits.reduce((b, s) => b + s.notes.length, 0), 0);
    const totalSections = classData.units.reduce((a, u) => a + u.subUnits.length, 0);
    const completedSects = classData.units.reduce((a, u) =>
      a + u.subUnits.filter((s) => unitProgress[`${classData.id}-${u.id}-${s.id}`]).length, 0);
    const cacheKey = `citadel_class_summary_${classData.id}-${totalNotes}-${totalSections}-${completedSects}`;

    const loadSummary = async () => {
      try {
        const AsyncStorage = require('@react-native-async-storage/async-storage').default;
        const cached = await AsyncStorage.getItem(cacheKey);
        if (cached) { setClassSummary(cached); return; }
      } catch {}
    };

    loadSummary();
  }, [classData.id, classData.units, classData.title]);

  const handleGenerateClassSummary = async () => {
    if (summaryLoading) return;
    if (requireAIConsent) {
      const ok = await requireAIConsent('Class Summary');
      if (!ok) return;
    }

    setSummaryLoading(true);
    try {
      const totalNotes = classData.units.reduce((a, u) => a + u.subUnits.reduce((b, s) => b + s.notes.length, 0), 0);
      const totalSections = classData.units.reduce((a, u) => a + u.subUnits.length, 0);
      const completedSects = classData.units.reduce((a, u) =>
        a + u.subUnits.filter((s) => unitProgress[`${classData.id}-${u.id}-${s.id}`]).length, 0);
      const cacheKey = `citadel_class_summary_${classData.id}-${totalNotes}-${totalSections}-${completedSects}`;

      const result = await generateClassSummary(
        classData.title, classData.teacher, classData.units,
        totalNotes, completedSects, totalSections,
      );
      if (result.success && result.summary) {
        setClassSummary(result.summary);
        try {
          const AsyncStorage = require('@react-native-async-storage/async-storage').default;
          await AsyncStorage.setItem(cacheKey, result.summary);
        } catch {}
      } else {
        Alert.alert('Summary Notice', result.error || 'Could not generate summary.');
      }
    } catch {
      Alert.alert('Summary Error', 'Failed to generate class summary.');
    }
    setSummaryLoading(false);
  };

  // Refs to avoid stale closures in setTimeout callbacks
  const classDataRef = useRef(classData);
  classDataRef.current = classData;
  const selectedUnitRef = useRef(selectedUnit);
  selectedUnitRef.current = selectedUnit;
  const [showEditModal, setShowEditModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showClassmatesModal, setShowClassmatesModal] = useState(false);
  const [showBlockEditModal, setShowBlockEditModal] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState(false);
  const [teacherDraft, setTeacherDraft] = useState(classData.teacher || '');
  const [copyStatus, setCopyStatus] = useState('');
  const copyCodeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [invitedFriends, setInvitedFriends] = useState<string[]>([]);

  const [draftTitle, setDraftTitle] = useState(classData.title);
  const [draftBlock, setDraftBlock] = useState(classData.block);
  const [draftDescription, setDraftDescription] = useState(classData.description);
  const [draftTemplate, setDraftTemplate] = useState<ClassTemplateId>(
    classData.template || pickClassTemplate(classData.title)
  );
  const [draftImage, setDraftImage] = useState(classData.image);
  const [draftColor, setDraftColor] = useState(classData.color || colors.maroon);

  // === Scan-to-Unit Picker ===
  const [showScanUnitPicker, setShowScanUnitPicker] = useState(false);
  const [scanPickerUnitId, setScanPickerUnitId] = useState<number | null>(null);
  const [scanPickerSubUnitId, setScanPickerSubUnitId] = useState<string | null>(null);
  const [scanNewUnitTitle, setScanNewUnitTitle] = useState('');
  const [scanPickerSuggesting, setScanPickerSuggesting] = useState(false);
  const scanPickerUserTouchedRef = useRef(false);

  useEffect(() => {
    if (!pendingScanNote) {
      setScanPickerSuggesting(false);
      return;
    }

    let cancelled = false;
    scanPickerUserTouchedRef.current = false;
    setScanNewUnitTitle('');

    let units = classDataRef.current.units;
    if (units.length === 0 && apCourseFramework) {
      units = buildAPUnits(apCourseFramework);
      seededAPClassIdsRef.current.add(classDataRef.current.id);
      const updated = { ...classDataRef.current, units };
      classDataRef.current = updated;
      onUpdateClass(updated);
    }

    setShowScanUnitPicker(true);

    if (selectedUnitRef.current) {
      const currentOpenUnit = units.find((u) => u.id === selectedUnitRef.current?.id) || selectedUnitRef.current;
      setScanPickerUnitId(currentOpenUnit.id);
      setScanPickerSubUnitId(currentOpenUnit.subUnits[0]?.id || null);
      setScanPickerSuggesting(false);
      return;
    }

    setScanPickerUnitId(null);
    setScanPickerSubUnitId(null);

    if (units.length > 0 && hasAIConsent) {
      setScanPickerSuggesting(true);
      const existingUnitsForAI = units.map((u) => ({
        title: u.title,
        subUnits: u.subUnits.map((s) => ({ title: s.title })),
      }));
      classifyNotesIntoUnits(
        [{ title: pendingScanNote.title, content: pendingScanNote.content }],
        existingUnitsForAI,
      )
        .then((res) => {
          if (cancelled) return;
          setScanPickerSuggesting(false);
          if (scanPickerUserTouchedRef.current) return;
          if (!res.success || res.classifications.length === 0) return;
          const pick = res.classifications[0];
          if (pick.isNewUnit) return;
          const target = resolveClassifiedExistingTarget(units, pick);
          if (target) {
            setScanPickerUnitId(target.unit.id);
            setScanPickerSubUnitId(target.subUnit?.id || target.unit.subUnits[0]?.id || null);
          }
        })
        .catch(() => {
          if (!cancelled) setScanPickerSuggesting(false);
        });
    } else {
      setScanPickerSuggesting(false);
    }

    return () => {
      cancelled = true;
    };
  }, [pendingScanNote]);

  const confirmScanToUnit = () => {
    if (!pendingScanNote) return;

    let updatedClass = { ...classDataRef.current };

    // If no unit selected, we need to create one
    if (!scanPickerUnitId && scanNewUnitTitle.trim()) {
      const existingUnits = updatedClass.units;
      const newUnitId = existingUnits.length > 0 ? Math.max(...existingUnits.map((u) => u.id)) + 1 : 1;
      const nowIso = new Date().toISOString();
      const newUnit: UnitData = {
        id: newUnitId,
        title: scanNewUnitTitle.trim(),
        pages: 0,
        collaborators: 0,
        examDate: 'TBD',
        daysLeft: 0,
        subUnits: [
          { id: `${newUnitId}.1`, title: `${newUnitId}.1`, notes: [{ id: Date.now() + 1, title: pendingScanNote.title, author: userName || 'You', authorId: authUserIdRef.current, updatedAt: nowIso, date: formatToday(), pages: 1, content: pendingScanNote.content }] },
          { id: `${newUnitId}.2`, title: `${newUnitId}.2`, notes: [] },
          { id: `${newUnitId}.3`, title: `${newUnitId}.3`, notes: [] },
        ],
      };
      updatedClass = { ...updatedClass, units: [...updatedClass.units, newUnit] };
    } else if (scanPickerUnitId && scanPickerSubUnitId) {
      const nowIso = new Date().toISOString();
      // Add to existing unit/subunit
      updatedClass = {
        ...updatedClass,
        units: updatedClass.units.map((unit) =>
          unit.id === scanPickerUnitId
            ? {
              ...unit,
              subUnits: unit.subUnits.map((sub) =>
                sub.id === scanPickerSubUnitId
                  ? {
                    ...sub,
                    notes: [...sub.notes, { id: Date.now() + 1, title: pendingScanNote.title, author: userName || 'You', authorId: authUserIdRef.current, updatedAt: nowIso, date: formatToday(), pages: 1, content: pendingScanNote.content }],
                  }
                  : sub
              ),
            }
            : unit
        ),
      };
    }

    onUpdateClass(updatedClass);
    success();
    setShowScanUnitPicker(false);
    setScanPickerUnitId(null);
    setScanPickerSubUnitId(null);
    setScanNewUnitTitle('');
    onClearPendingScanNote?.();
  };

  const [showUnitEditModal, setShowUnitEditModal] = useState(false);
  const [editingUnitId, setEditingUnitId] = useState<number | null>(null);
  const [unitDraftTitle, setUnitDraftTitle] = useState('');
  const [unitDraftExamDate, setUnitDraftExamDate] = useState('');
  const [unitDraftDaysLeft, setUnitDraftDaysLeft] = useState('');

  const [showAddNoteModal, setShowAddNoteModal] = useState(false);
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [activeSubUnitId, setActiveSubUnitId] = useState<string | null>(null);
  const activeSubUnitIdRef = useRef(activeSubUnitId);
  activeSubUnitIdRef.current = activeSubUnitId;
  const [noteSource, setNoteSource] = useState<'filesTab' | 'phone'>('filesTab');
  const [selectedClassFileId, setSelectedClassFileId] = useState<number | null>(classData.files[0]?.id || null);
  const [localUpload, setLocalUpload] = useState<{ name: string; content: string; pages: number } | null>(null);
  const [newNoteAuthor, setNewNoteAuthor] = useState(userName || 'You');
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteContent, setNewNoteContent] = useState('');
  const [noteStep, setNoteStep] = useState<1 | 2 | 3>(1);
  // Multi-page scan state for unit note adding
  type ScannedNotePage = { uri: string; base64: string; mimeType: string };
  const [scannedNotePages, setScannedNotePages] = useState<ScannedNotePage[]>([]);
  const [ocrProcessingNote, setOcrProcessingNote] = useState(false);
  const [selectedMergeNoteIds, setSelectedMergeNoteIds] = useState<number[]>([]);
  const [isMerging, setIsMerging] = useState(false);
  const [mergeFinished, setMergeFinished] = useState(false);
  const [mergingNoteCount, setMergingNoteCount] = useState(0);
  const [finishingQuizIds, setFinishingQuizIds] = useState<number[]>([]);
  const [mergedResult, setMergedResult] = useState<{ title: string; content: string } | null>(null);
  const [showMergedViewer, setShowMergedViewer] = useState(false);
  const pendingMergedResultRef = useRef<{ title: string; content: string } | null>(null);
  const mergeDismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingAutoSortResultsRef = useRef<{ noteTitle: string; unitTitle: string; isNew: boolean }[] | null>(null);
  const autoSortDismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTaskTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMergingRef = useRef(false);
  const autoSortProcessingRef = useRef(false);
  const showAutoSortCaptureRef = useRef(false);
  const [activeNote, setActiveNote] = useState<{ note: SubUnitNote; sectionTitle: string } | null>(null);
  const [noteActionStatus, setNoteActionStatus] = useState('');
  // Edit note state
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [editNoteTitle, setEditNoteTitle] = useState('');
  const [editNoteContent, setEditNoteContent] = useState('');
  // Pending scan target — when user taps "Scan Now" from add-note
  const [pendingScanTarget, setPendingScanTarget] = useState<{ unitId: number; subUnitId: string } | null>(null);
  const [collapsedUnits, setCollapsedUnits] = useState<Set<number>>(new Set());
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());

  // === Auto-Sort State ===
  type AutoSortPage = { uri: string; base64: string; mimeType: string };
  const [showAutoSortCapture, setShowAutoSortCapture] = useState(false);
  const [autoSortPages, setAutoSortPages] = useState<AutoSortPage[]>([]);
  const [pickingImage, setPickingImage] = useState(false);
  const [autoSortProcessing, setAutoSortProcessing] = useState(false);
  const [autoSortFinished, setAutoSortFinished] = useState(false);
  const [autoSortTotal, setAutoSortTotal] = useState(0);
  const [autoSortProgress, setAutoSortProgress] = useState({ current: 0, total: 0, phase: '', step: 0 });
  const [autoSortResults, setAutoSortResults] = useState<{ noteTitle: string; unitTitle: string; isNew: boolean }[] | null>(null);

  const setUnitProgress = (updater: Record<string, boolean> | ((prev: Record<string, boolean>) => Record<string, boolean>)) => {
    if (typeof updater === 'function') {
      onUpdateProgress(updater(unitProgress));
    } else {
      onUpdateProgress(updater);
    }
  };




  // === Plane animation ===
  const planeX = useRef(new Animated.Value(0)).current;
  const planeY = useRef(new Animated.Value(0)).current;
  const planeOpacity = useRef(new Animated.Value(0)).current;
  const [showPlane, setShowPlane] = useState(false);

  const flyPlane = () => {
    setShowPlane(true);
    planeX.setValue(-30);
    planeY.setValue(0);
    planeOpacity.setValue(1);
    Animated.parallel([
      Animated.timing(planeX, { toValue: 300, duration: 800, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.sequence([
        Animated.timing(planeY, { toValue: -20, duration: 400, useNativeDriver: true }),
        Animated.timing(planeY, { toValue: 10, duration: 400, useNativeDriver: true }),
      ]),
      Animated.sequence([
        Animated.delay(600),
        Animated.timing(planeOpacity, { toValue: 0, duration: 200, useNativeDriver: true }),
      ]),
    ]).start(() => setShowPlane(false));
  };

  // === Quizzes ===
  const [showAddQuiz, setShowAddQuiz] = useState(false);
  const [quizTitle, setQuizTitle] = useState('');
  const [quizQuestionCount, setQuizQuestionCount] = useState('5');
  const [editingQuizId, setEditingQuizId] = useState<number | null>(null);
  const [editingQuizSubUnitId, setEditingQuizSubUnitId] = useState<string | null>(null);

  // Quiz-taking state
  const [activeQuiz, setActiveQuiz] = useState<Quiz | null>(null);
  const [activeQuizSubUnitId, setActiveQuizSubUnitId] = useState<string | null>(null);
  const [quizCurrentQ, setQuizCurrentQ] = useState(0);
  const [quizAnswers, setQuizAnswers] = useState<(number | null)[]>([]);
  const [quizEliminated, setQuizEliminated] = useState<Record<number, number[]>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizScore, setQuizScore] = useState<number | null>(null);
  const [quizHintsShown, setQuizHintsShown] = useState<Set<number>>(new Set());
  const [dynamicHints, setDynamicHints] = useState<Record<number, string>>({});
  const [hintLoading, setHintLoading] = useState(false);
  const [answerExplanations, setAnswerExplanations] = useState<Record<string, string>>({});
  const [explanationLoadingKey, setExplanationLoadingKey] = useState<string | null>(null);
  const [quizAdvice, setQuizAdvice] = useState<string | null>(null);
  const [quizAdviceLoading, setQuizAdviceLoading] = useState(false);
  const [apPracticeLoading, setApPracticeLoading] = useState(false);
  const [showAPPracticeSetup, setShowAPPracticeSetup] = useState(false);
  const [apPracticeQuestionCount, setAPPracticeQuestionCount] = useState(18);
  const [apPracticeDifficulty, setAPPracticeDifficulty] = useState<APPracticeDifficulty>('mixed');
  const [apPracticeUnitIds, setAPPracticeUnitIds] = useState<string[]>(() => apPracticeUnits.map((unit) => unit.id));

  // Score history modal
  const [scoreHistoryQuiz, setScoreHistoryQuiz] = useState<Quiz | null>(null);
  const [scoreHistorySubUnitId, setScoreHistorySubUnitId] = useState<string | null>(null);

  const openQuizAttemptReview = useCallback((quiz: Quiz, attempt: QuizAttempt, subUnitId: string | null = null) => {
    if (!quiz.questionData || quiz.questionData.length === 0) return;
    setScoreHistoryQuiz(null);
    setScoreHistorySubUnitId(null);
    setActiveQuiz(quiz);
    setActiveQuizSubUnitId(subUnitId);
    setQuizCurrentQ(0);
    setQuizAnswers([...attempt.answers]);
    setQuizEliminated({});
    setQuizSubmitted(true);
    setQuizScore(attempt.score);
    setQuizHintsShown(new Set());
    setDynamicHints({});
    setQuizAdvice(quiz.lastAdvice || null);
    setQuizAdviceLoading(false);
  }, []);

  const openLatestQuizAttempt = useCallback((quiz: Quiz, subUnitId: string | null = null) => {
    const latestAttempt = quiz.scoreHistory?.[quiz.scoreHistory.length - 1];
    if (latestAttempt) {
      openQuizAttemptReview(quiz, latestAttempt, subUnitId);
    }
  }, [openQuizAttemptReview]);

  const openScoreHistory = useCallback((quiz: Quiz, subUnitId: string | null = null) => {
    setScoreHistoryQuiz(quiz);
    setScoreHistorySubUnitId(subUnitId);
  }, []);

  const explainQuizQuestion = useCallback(async (question: QuizQuestion, selectedIndex: number | null, key: string) => {
    if (answerExplanations[key] || explanationLoadingKey) return;
    if (requireAIConsent) {
      const ok = await requireAIConsent('Answer Explanation');
      if (!ok) return;
    }
    setExplanationLoadingKey(key);
    const explanation = await generateAnswerExplanation(
      question.question,
      [...question.options],
      question.correctIndex,
      selectedIndex,
    );
    setAnswerExplanations((prev) => ({ ...prev, [key]: explanation }));
    setExplanationLoadingKey(null);
  }, [answerExplanations, explanationLoadingKey, requireAIConsent]);

  const [showClassHubTip, dismissClassHubTip] = useOneTimeTip(
    'class_hub',
    seenTips,
    tipsLoaded,
    tipsResetVersion,
    onMarkTipSeen
  );
  const [autoSortPermissionMsg, setAutoSortPermissionMsg] = useState<string | null>(null);
  const [noteScanPermissionMsg, setNoteScanPermissionMsg] = useState<string | null>(null);
  const [coverPermissionMsg, setCoverPermissionMsg] = useState<string | null>(null);

  useEffect(() => {
    setAPPracticeUnitIds((prev) => {
      const next = apPracticeUnits.map((unit) => unit.id);
      return prev.length === next.length && prev.every((id, i) => id === next[i]) ? prev : next;
    });
  }, [apPracticeUnits, classData.id]);

  const updateQuizById = useCallback(
    (quizId: number, updater: ((quiz: Quiz) => Quiz) | null): { unit: UnitData; subUnitId: string; quiz: Quiz } | null => {
      const currentData = classDataRef.current;
      let didChange = false;
      let foundMatch: { unit: UnitData; subUnitId: string; quiz: Quiz } | null = null;

      const updatedUnits = currentData.units.map((unit) => {
        let unitChanged = false;
        const nextSubUnits = unit.subUnits.map((sub) => {
          const quizzes = sub.quizzes || [];
          if (!quizzes.some((q) => q.id === quizId)) return sub;
          didChange = true;
          unitChanged = true;
          const nextQuizzes: Quiz[] = [];
          for (const q of quizzes) {
            if (q.id !== quizId) {
              nextQuizzes.push(q);
              continue;
            }
            if (updater) {
              const nextQuiz = updater(q);
              foundMatch = { unit, subUnitId: sub.id, quiz: nextQuiz };
              nextQuizzes.push(nextQuiz);
            }
          }
          return { ...sub, quizzes: nextQuizzes };
        });
        if (!unitChanged) return unit;
        const updatedUnit = { ...unit, subUnits: nextSubUnits };
        if (foundMatch && foundMatch.unit.id === unit.id) {
          foundMatch = { ...foundMatch, unit: updatedUnit };
        }
        return updatedUnit;
      });

      if (!didChange) return null;

      const updatedClass = { ...currentData, units: updatedUnits };
      classDataRef.current = updatedClass;
      onUpdateClass(updatedClass);

      const openUnit = selectedUnitRef.current;
      if (openUnit) {
        const refreshed = updatedUnits.find((u) => u.id === openUnit.id);
        if (refreshed) setSelectedUnit(refreshed);
      }

      return foundMatch;
    },
    [onUpdateClass],
  );

  const addQuiz = async () => {
    if (!selectedUnit || !activeSubUnitId) return;

    const targetUnitId = selectedUnit.id;
    const targetSubUnitId = activeSubUnitId;

    if (requireAIConsent) {
      const ok = await requireAIConsent('Quiz Generation');
      if (!ok) {
        setShowAddQuiz(false);
        return;
      }
    }

    // Gather all notes from this sub-unit
    const subUnit = selectedUnit.subUnits.find((s) => s.id === targetSubUnitId);
    if (!subUnit || subUnit.notes.length === 0) {
      Alert.alert('No Notes', 'Add some notes to this section first, then generate a quiz from them.');
      return;
    }

    const count = parseInt(quizQuestionCount) || 5;
    const quizId = Date.now();
    const newQuiz: Quiz = {
      id: quizId,
      title: 'Generating quiz…',
      questions: count,
      authorId: authUserIdRef.current,
      updatedAt: new Date().toISOString(),
      date: formatToday(),
      status: 'generating',
    };

    updateSelectedUnit((unit) => ({
      ...unit,
      subUnits: unit.subUnits.map((sub) =>
        sub.id === targetSubUnitId
          ? { ...sub, quizzes: [...(sub.quizzes || []), newQuiz] }
          : sub
      ),
    }));
    setShowAddQuiz(false);
    setQuizTitle('');

    // Call Gemini with timeout + auto-retry (clearing timeout when result wins)
    const QUIZ_TIMEOUT_MS = 30_000;
    const noteInputs = subUnit.notes.map((n) => ({ title: n.title, content: n.content }));

    const generateWithTimeout = async () => {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          generateQuizFromNotes(noteInputs, count, {
            waitForSlot: hadRecentScan(),
            onWaiting: () => updateActiveTask({ subtitle: 'Waiting a moment…' }),
          }),
          new Promise<{ success: false; questions: []; title: string; error: string }>((resolve) => {
            timeoutId = setTimeout(
              () => resolve({ success: false, questions: [], title: 'Quiz', error: 'timeout' }),
              QUIZ_TIMEOUT_MS,
            );
          }),
        ]);
      } finally {
        if (timeoutId !== undefined) clearTimeout(timeoutId);
      }
    };

    const startedAt = Date.now();
    const noteCountLabel = `${subUnit.notes.length} ${subUnit.notes.length === 1 ? 'note' : 'notes'}`;
    setActiveTask({
      type: 'quiz',
      title: `Building ${count}-question quiz`,
      subtitle: `Reading ${noteCountLabel}`,
      progress: 0.15,
      onPress: () => setActiveSubUnitId(targetSubUnitId),
    });

    const quizStageTimer = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      if (elapsed > 4000) {
        updateActiveTask({ subtitle: 'Formatting questions & hints', progress: 0.85 });
      } else if (elapsed > 1800) {
        updateActiveTask({ subtitle: 'Writing questions', progress: 0.55 });
      }
    }, 800);

    let result: Awaited<ReturnType<typeof generateWithTimeout>>;
    try {
      result = await generateWithTimeout();

      // Auto-retry once on timeout
      if (!result.success && result.error === 'timeout') {
        updateActiveTask({ subtitle: 'Retrying quiz generation...', progress: 0.65 });
        result = await generateWithTimeout();
      }

      if (result.success) {
        const stillInUnitAndSection =
          selectedUnitRef.current?.id === targetUnitId &&
          activeSubUnitIdRef.current === targetSubUnitId;

        if (Date.now() - startedAt >= 300) {
          setFinishingQuizIds((prev) => [...prev, quizId]);
          await new Promise((r) => setTimeout(r, 350));
          setFinishingQuizIds((prev) => prev.filter((id) => id !== quizId));
        }

        const updatedEntry = updateQuizById(quizId, (q) => ({
          ...q,
          title: result.title,
          updatedAt: new Date().toISOString(),
          status: 'ready' as const,
          questions: result.questions.length,
          questionData: result.questions.map((rq) => ({
            question: rq.question,
            options: rq.options,
            correctIndex: rq.correctIndex,
            hint: rq.hint,
          })),
        }));

        const openNow =
          selectedUnitRef.current?.id === targetUnitId &&
          activeSubUnitIdRef.current === targetSubUnitId;

        if ((stillInUnitAndSection || openNow) && updatedEntry) {
          updateActiveTask({ subtitle: 'Quiz ready!', progress: 1, onPress: undefined });
          startQuiz(targetSubUnitId, updatedEntry.quiz);
          clearTaskTimerRef.current = setTimeout(() => {
            clearActiveTask();
          }, 500);
        } else if (updatedEntry) {
          updateActiveTask({
            subtitle: 'Quiz ready! Tap to start',
            progress: 1,
            onPress: () => {
              setSelectedUnit(updatedEntry.unit);
              setActiveSubUnitId(targetSubUnitId);
              startQuiz(targetSubUnitId, updatedEntry.quiz);
              clearActiveTask();
            },
          });
          clearTaskTimerRef.current = setTimeout(() => {
            clearActiveTask();
          }, 4000);
        } else {
          updateActiveTask({ subtitle: 'Quiz ready!', progress: 1, onPress: undefined });
          clearTaskTimerRef.current = setTimeout(() => {
            clearActiveTask();
          }, 500);
        }
      } else {
        clearActiveTask();
        error();
        updateQuizById(quizId, null);
        Alert.alert(
          'Quiz Generation Failed',
          result.error === 'timeout'
            ? 'Quiz took too long to generate. Please try again.'
            : (result.error || 'Please try again.'),
        );
      }
    } catch (err: any) {
      clearActiveTask();
      error();
      updateQuizById(quizId, null);
      Alert.alert(
        'Quiz Generation Failed',
        err?.message && typeof err.message === 'string' ? err.message : 'Please try again.',
      );
    } finally {
      clearInterval(quizStageTimer);
    }
  };

  const startQuiz = (subUnitId: string | null, quiz: Quiz) => {
    if (!quiz.questionData || quiz.questionData.length === 0) return;
    setActiveQuiz(quiz);
    setActiveQuizSubUnitId(subUnitId);
    setQuizCurrentQ(0);
    setQuizAnswers(new Array(quiz.questionData.length).fill(null));
    setQuizEliminated({});
    setQuizSubmitted(false);
    setQuizScore(null);
    setQuizHintsShown(new Set());
    setDynamicHints({});
  };

  const startAPPractice = useCallback(async () => {
    if (apPracticeLoading) return;

    if (requireAIConsent) {
      const ok = await requireAIConsent('AP Practice Test');
      if (!ok) {
        setShowAPPracticeSetup(false);
        return;
      }
    }

    const selectedFrameworkUnits = apPracticeUnits.length > 0 ? apPracticeUnits : [{
      id: 'standard-ap-framework',
      title: `${classData.title} full course framework`,
      sections: [],
    }];
    const selectedUnitIds = apPracticeUnitIds.length > 0
      ? apPracticeUnitIds
      : selectedFrameworkUnits.map((unit) => unit.id);
    const selectedOutline = selectedFrameworkUnits
      .filter((unit) => selectedUnitIds.includes(unit.id))
      .map((unit) => ({
        unitTitle: unit.title,
        sections: unit.sections,
      }));
    const questionCount = Math.max(5, Math.min(40, apPracticeQuestionCount));

    setShowAPPracticeSetup(false);
    setApPracticeLoading(true);

    // Timeout + auto-retry for AP practice (longer timeout since AP tests are larger)
    const AP_TIMEOUT_MS = 45_000;
    const generateWithTimeout = () =>
      Promise.race([
        generateAPPracticeTest(classData.title, selectedOutline, questionCount, apPracticeDifficulty),
        new Promise<{ success: false; questions: []; title: string; error: string }>((resolve) =>
          setTimeout(() => resolve({ success: false, questions: [], title: '', error: 'timeout' }), AP_TIMEOUT_MS)
        ),
      ]);

    let result = await generateWithTimeout();

    // Auto-retry once on timeout
    if (!result.success && result.error === 'timeout') {
      result = await generateWithTimeout();
    }

    setApPracticeLoading(false);

    if (!result.success || result.questions.length === 0) {
      error();
      Alert.alert(
        'Could Not Build AP Practice',
        result.error === 'timeout'
          ? 'AP practice took too long to generate. Please try again.'
          : (result.error || 'Please try again in a moment.'),
      );
      return;
    }

    const practiceQuiz: Quiz = {
      id: Date.now(),
      title: result.title || `AP Practice: ${classData.title}`,
      questions: result.questions.length,
      authorId: authUserIdRef.current,
      updatedAt: new Date().toISOString(),
      date: formatToday(),
      type: 'ap-practice',
      status: 'ready',
      questionData: result.questions,
    };

    onUpdateClass({
      ...classData,
      apPracticeTests: [practiceQuiz, ...(classData.apPracticeTests || [])],
    });
    setActiveQuiz(practiceQuiz);
    setActiveQuizSubUnitId(null);
    setQuizCurrentQ(0);
    setQuizAnswers(new Array(result.questions.length).fill(null));
    setQuizEliminated({});
    setQuizSubmitted(false);
    setQuizScore(null);
    setQuizHintsShown(new Set());
    setDynamicHints({});
  }, [apPracticeDifficulty, apPracticeLoading, apPracticeQuestionCount, apPracticeUnitIds, apPracticeUnits, classData, onUpdateClass, requireAIConsent]);

  const submitQuiz = async () => {
    if (!activeQuiz?.questionData) return;

    let correct = 0;
    activeQuiz.questionData.forEach((q, i) => {
      if (quizAnswers[i] === q.correctIndex) correct++;
    });
    const totalQ = activeQuiz.questionData.length;
    const score = Math.round((correct / totalQ) * 100);

    setQuizScore(score);
    setQuizSubmitted(true);
    success();

    // Generate AI study advice only if AI consent is active
    setQuizAdvice(null);
    if (hasAIConsent) {
      setQuizAdviceLoading(true);
      generateQuizAdvice(activeQuiz.questionData, quizAnswers)
        .then((advice) => {
          setQuizAdvice(advice);
          // Persist advice into quiz data
          setActiveQuiz((prev) => prev ? { ...prev, lastAdvice: advice } : prev);
          // Save to class data — use classDataRef.current to avoid overwriting concurrent grading save
          const freshData = classDataRef.current;
          if (!activeQuizSubUnitId) {
            // AP practice test path
            onUpdateClass({
              ...freshData,
              apPracticeTests: (freshData.apPracticeTests || []).map((q) =>
                q.id === activeQuiz.id ? { ...q, lastAdvice: advice } : q
              ),
            });
          } else {
            // Section quiz path
            const updatedUnits = freshData.units.map((unit) => ({
              ...unit,
              subUnits: unit.subUnits.map((sub) =>
                sub.id === activeQuizSubUnitId
                  ? {
                    ...sub,
                    quizzes: (sub.quizzes || []).map((q) =>
                      q.id === activeQuiz.id ? { ...q, lastAdvice: advice } : q
                    ),
                  }
                  : sub
              ),
            }));
            onUpdateClass({ ...freshData, units: updatedUnits });
          }
        })
        .finally(() => setQuizAdviceLoading(false));
    } else {
      setQuizAdviceLoading(false);
    }

    // Get current user info for the attempt record
    let userId = 'unknown';
    try {
      const { data: userData } = await supabase.auth.getUser();
      userId = userData?.user?.id || 'unknown';
    } catch { /* fallback */ }

    const attempt: QuizAttempt = {
      userId,
      userName: userName || 'You',
      score,
      correct,
      total: totalQ,
      date: formatToday(),
      answers: [...quizAnswers],
    };

    if (!activeQuizSubUnitId) {
      const history = [...(activeQuiz.scoreHistory || []), attempt];
      const userAttempts = history.filter((a) => a.userId === userId);
      const bestScore = Math.max(...userAttempts.map((a) => a.score));
      const updatedPracticeQuiz: Quiz = {
        ...activeQuiz,
        score: bestScore,
        status: 'graded',
        scoreHistory: history,
        questionData: activeQuiz.questionData.map((qd, i) => ({
          ...qd,
          selectedIndex: quizAnswers[i] ?? undefined,
        })),
      };

      onUpdateClass({
        ...classDataRef.current,
        apPracticeTests: (classDataRef.current.apPracticeTests || []).some((quiz) => quiz.id === activeQuiz.id)
          ? (classDataRef.current.apPracticeTests || []).map((quiz) =>
            quiz.id === activeQuiz.id ? updatedPracticeQuiz : quiz
          )
          : [updatedPracticeQuiz, ...(classDataRef.current.apPracticeTests || [])],
      });
      setActiveQuiz(updatedPracticeQuiz);
      return;
    }

    // Save attempt to score history and update best score
    // Use onUpdateClass directly (not updateSelectedUnit) to avoid silent failures when selectedUnit is null
    const currentData = classDataRef.current;
    const updatedUnits = currentData.units.map((unit) => ({
      ...unit,
      subUnits: unit.subUnits.map((sub) =>
        sub.id === activeQuizSubUnitId
          ? {
            ...sub,
            quizzes: (sub.quizzes || []).map((q) => {
              if (q.id !== activeQuiz.id) return q;
              const history = [...(q.scoreHistory || []), attempt];
              const userAttempts = history.filter((a) => a.userId === userId);
              const bestScore = Math.max(...userAttempts.map((a) => a.score));
              return {
                ...q,
                score: bestScore,
                status: 'graded' as const,
                scoreHistory: history,
                questionData: q.questionData?.map((qd, i) => ({
                  ...qd,
                  selectedIndex: quizAnswers[i] ?? undefined,
                })),
              };
            }),
          }
          : sub
      ),
    }));
    onUpdateClass({ ...currentData, units: updatedUnits });
    // Keep selectedUnit in sync if it's active
    if (selectedUnit) {
      const refreshed = updatedUnits.find((u) => u.id === selectedUnit.id);
      if (refreshed) setSelectedUnit(refreshed);
    }
  };

  const retakeQuiz = () => {
    if (!activeQuiz?.questionData) return;
    setQuizCurrentQ(0);
    setQuizAnswers(new Array(activeQuiz.questionData.length).fill(null));
    setQuizEliminated({});
    setQuizSubmitted(false);
    setQuizScore(null);
    setQuizHintsShown(new Set());
    setDynamicHints({});
    setQuizAdvice(null);
    setQuizAdviceLoading(false);
  };

  const closeQuizModal = useCallback(() => {
    setActiveQuiz(null);
    setActiveQuizSubUnitId(null);
    setQuizCurrentQ(0);
    setQuizAnswers([]);
    setQuizEliminated({});
    setQuizSubmitted(false);
    setQuizScore(null);
    setQuizHintsShown(new Set());
    setDynamicHints({});
    setQuizAdvice(null);
    setQuizAdviceLoading(false);
  }, []);

  const selectQuizAnswer = useCallback((questionIndex: number, optionIndex: number) => {
    select();
    setQuizAnswers((prev) => {
      const next = [...prev];
      next[questionIndex] = optionIndex;
      return next;
    });
    setQuizEliminated((prev) => {
      const current = prev[questionIndex] || [];
      if (!current.includes(optionIndex)) return prev;
      const remaining = current.filter((idx) => idx !== optionIndex);
      const next = { ...prev };
      if (remaining.length > 0) next[questionIndex] = remaining;
      else delete next[questionIndex];
      return next;
    });
  }, []);

  const toggleEliminatedAnswer = useCallback((questionIndex: number, optionIndex: number) => {
    setQuizEliminated((prev) => {
      const current = prev[questionIndex] || [];
      const nextForQuestion = current.includes(optionIndex)
        ? current.filter((idx) => idx !== optionIndex)
        : [...current, optionIndex];
      const next = { ...prev };
      if (nextForQuestion.length > 0) next[questionIndex] = nextForQuestion;
      else delete next[questionIndex];
      return next;
    });
    setQuizAnswers((prev) => {
      if (prev[questionIndex] !== optionIndex) return prev;
      const next = [...prev];
      next[questionIndex] = null;
      return next;
    });
  }, []);

  const openEditQuiz = (quiz: Quiz, subUnitId: string) => {
    setEditingQuizId(quiz.id);
    setEditingQuizSubUnitId(subUnitId);
    setQuizTitle(quiz.title);
    setQuizQuestionCount(String(quiz.questions));
    setShowAddQuiz(true);
  };

  const saveQuizEdit = () => {
    if (!selectedUnit || !editingQuizSubUnitId || !quizTitle.trim()) return;
    updateSelectedUnit((unit) => ({
      ...unit,
      subUnits: unit.subUnits.map((sub) =>
        sub.id === editingQuizSubUnitId
          ? {
            ...sub,
            quizzes: (sub.quizzes || []).map((q) =>
              q.id === editingQuizId
                ? { ...q, title: quizTitle.trim(), questions: parseInt(quizQuestionCount) || 5, updatedAt: new Date().toISOString() }
                : q
            ),
          }
          : sub
      ),
    }));
    setShowAddQuiz(false);
    setEditingQuizId(null);
    setEditingQuizSubUnitId(null);
    setQuizTitle('');
  };

  const deleteQuiz = (subUnitId: string, quizId: number) => {
    const openUnitId = selectedUnitRef.current?.id ?? null;
    warning();
    Alert.alert('Delete Quiz', 'Remove this quiz? This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          const current = classDataRef.current;
          const updatedUnits = current.units.map((unit) =>
            openUnitId === null || unit.id === openUnitId
              ? {
                  ...unit,
                  subUnits: unit.subUnits.map((sub) =>
                    sub.id === subUnitId
                      ? { ...sub, quizzes: (sub.quizzes || []).filter((q) => q.id !== quizId) }
                      : sub
                  ),
                }
              : unit
          );
          const updated: ClassData = {
            ...current,
            units: updatedUnits,
            deleted: withDeletedTombstones(current, { quizzes: [quizId] }),
          };
          classDataRef.current = updated;
          onUpdateClass(updated, { immediate: true });
          syncNotesToRegistry(updated);
          if (selectedUnitRef.current && openUnitId !== null) {
            const refreshed = updatedUnits.find((u) => u.id === openUnitId);
            if (refreshed) setSelectedUnit(refreshed);
          }
        },
      },
    ]);
  };

  const deleteAPPractice = (quizId: number) => {
    warning();
    Alert.alert('Delete AP Practice', 'Remove this AP practice test and its scores?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          const current = classDataRef.current;
          const updated: ClassData = {
            ...current,
            apPracticeTests: (current.apPracticeTests || []).filter((quiz) => quiz.id !== quizId),
            deleted: withDeletedTombstones(current, { apTests: [quizId] }),
          };
          classDataRef.current = updated;
          onUpdateClass(updated, { immediate: true });
          syncNotesToRegistry(updated);
        },
      },
    ]);
  };

  // === Copy icon morph microinteraction ===
  const [copyIconDone, setCopyIconDone] = useState(false);
  const copyIconScale = useRef(new Animated.Value(1)).current;

  // === Checkbox completion ripple ===
  const checkRippleScale = useRef(new Animated.Value(0)).current;
  const checkRippleOpacity = useRef(new Animated.Value(0)).current;
  const [checkRippleKey, setCheckRippleKey] = useState<string | null>(null);

  type LiveClassmate = { id: string; name: string; username?: string; avatarUrl?: string | null };
  const [liveClassmates, setLiveClassmates] = useState<LiveClassmate[] | null>(null);
  const [liveMemberCount, setLiveMemberCount] = useState<number | null>(null);

  useEffect(() => {
    let mounted = true;
    const normalizedCode = classData.classCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (!normalizedCode) {
      setLiveClassmates([]);
      setLiveMemberCount(null);
      return;
    }

    (async () => {
      try {
        const { data: memberRows, error: memberErr } = await supabase
          .from('class_members')
          .select('user_id')
          .eq('class_code', normalizedCode);

        if (memberErr) {
          if (mounted) {
            setLiveClassmates([]);
            setLiveMemberCount(null);
          }
          return;
        }

        const memberIds = Array.from(
          new Set((memberRows || []).map((row: any) => row.user_id).filter(Boolean))
        );
        if (mounted) setLiveMemberCount(memberIds.length);
        if (memberIds.length === 0) {
          if (mounted) setLiveClassmates([]);
          return;
        }

        const { data: profiles, error: profilesErr } = await supabase
          .from('profiles')
          .select('id, display_name, username, avatar_url')
          .in('id', memberIds);

        if (!mounted) return;
        if (profilesErr || !profiles) {
          setLiveClassmates([]);
          return;
        }

        const verified: LiveClassmate[] = [];
        const seen = new Set<string>();
        for (const p of profiles as any[]) {
          const displayName = (p.display_name || p.username || '').trim();
          if (!p.id || !displayName || seen.has(p.id)) continue;
          seen.add(p.id);
          verified.push({
            id: p.id,
            name: displayName,
            username: p.username || undefined,
            avatarUrl: p.avatar_url || null,
          });
        }
        setLiveClassmates(verified);
      } catch {
        if (mounted) setLiveClassmates([]);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [classData.classCode, showClassmatesModal]);

  const isNewClass = liveClassmates !== null ? liveClassmates.length === 0 && classData.classmates === 0 : classData.classmates === 0;
  const classmatesList = useMemo(
    () => liveClassmates ?? [],
    [liveClassmates]
  );

  const selectedUnitTotalSections = selectedUnit?.subUnits.length || 0;
  const selectedUnitCompletedSections = useMemo(() => {
    if (!selectedUnit) return 0;
    return selectedUnit.subUnits.filter((sub) => unitProgress[`${classData.id}-${selectedUnit.id}-${sub.id}`]).length;
  }, [selectedUnit, unitProgress]);

  const selectedUnitProgress =
    selectedUnitTotalSections > 0 ? selectedUnitCompletedSections / selectedUnitTotalSections : 0;

  const canSaveAddedNote = useMemo(() => {
    if (!activeSubUnitId) return false;
    const hasTypedText = newNoteContent.trim().length > 0 || newNoteTitle.trim().length > 0;
    return hasTypedText || !!localUpload;
  }, [activeSubUnitId, localUpload, newNoteContent, newNoteTitle]);

  useEffect(() => {
    if (!selectedUnit) return;
    const refreshed = classData.units.find((unit) => unit.id === selectedUnit.id);
    if (refreshed) setSelectedUnit(refreshed);
  }, [classData, selectedUnit]);

  const updateClassUnits = (updater: (units: UnitData[]) => UnitData[]) => {
    onUpdateClass({ ...classData, units: updater(classData.units) });
  };

  const openEditModal = () => {
    setDraftTitle(classData.title);
    setDraftBlock(classData.block);
    setDraftDescription(classData.description);
    setDraftTemplate(classData.template || pickClassTemplate(classData.title));
    setDraftImage(classData.image);
    setDraftColor(classData.color || colors.maroon);
    setShowEditModal(true);
  };

  const saveClassEdits = () => {
    onUpdateClass({
      ...classData,
      title: draftTitle.trim() || classData.title,
      block: draftBlock.trim() || classData.block,
      description: draftDescription.trim() || classData.description,
      template: draftTemplate,
      image: resolveClassImage(draftImage, draftTitle.trim() || classData.title),
      color: draftColor || classData.color,
    });
    success();
    setShowEditModal(false);
  };

  const openBlockEditModal = () => {
    setDraftBlock(classData.block);
    setShowBlockEditModal(true);
  };

  const saveBlockEdit = () => {
    onUpdateClass({
      ...classData,
      block: draftBlock.trim() || classData.block,
    });
    success();
    setShowBlockEditModal(false);
  };

  const copyClassCode = async () => {
    await Clipboard.setStringAsync(classData.classCode);
    success();
    setCopyIconDone(true);
    setCopyStatus('Class code copied!');
    if (copyCodeTimerRef.current) clearTimeout(copyCodeTimerRef.current);
    // Icon morph: scale down, swap icon, pop back up
    copyIconScale.setValue(0);
    Animated.spring(copyIconScale, {
      toValue: 1,
      useNativeDriver: true,
      speed: 14,
      bounciness: 16,
    }).start();
    copyCodeTimerRef.current = setTimeout(() => {
      setCopyIconDone(false);
      setCopyStatus('');
      copyIconScale.setValue(0);
      Animated.spring(copyIconScale, {
        toValue: 1,
        useNativeDriver: true,
        speed: 14,
        bounciness: 10,
      }).start();
    }, 1500);
  };

  const addUnit = () => {
    const current = classDataRef.current;
    const nextId = current.units.length > 0 ? Math.max(...current.units.map((unit) => unit.id)) + 1 : 1;
    const existingTitles = new Set(current.units.map((unit) => unit.title.toLowerCase().trim()));
    let titleNum = nextId;
    while (existingTitles.has(`unit ${titleNum}`)) {
      titleNum += 1;
    }
    const newUnit: UnitData = {
      id: nextId,
      title: `Unit ${titleNum}`,
      pages: 0,
      collaborators: 0,
      examDate: 'TBD',
      daysLeft: 0,
      subUnits: [
        { id: `${nextId}.1`, title: 'Core Concepts', notes: [] },
        { id: `${nextId}.2`, title: 'Review Questions', notes: [] },
      ],
    };

    onUpdateClass({ ...current, units: [...current.units, newUnit] });
  };

  // === Auto-Sort Functions ===
  const autoSortCaptureFromCamera = async () => {
    setAutoSortPermissionMsg(null);
    if (autoSortPages.length >= MAX_SCAN_PAGES) {
      Alert.alert('Page Limit', PAGE_LIMIT_MESSAGE);
      return;
    }
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      setAutoSortPermissionMsg('Camera access is off. Turn it on in Settings.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.7, mediaTypes: ['images'], base64: true });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    let base64 = asset.base64 || '';
    if (!base64 && asset.uri) {
      const { default: FileSystem } = await import('expo-file-system');
      base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
    }
    const mimeType = asset.uri?.includes('.png') ? 'image/png' : 'image/jpeg';
    setAutoSortPages((prev) => [...prev, { uri: asset.uri, base64, mimeType }]);
  };

  const autoSortCaptureFromLibrary = async () => {
    setAutoSortPermissionMsg(null);
    if (autoSortPages.length >= MAX_SCAN_PAGES) {
      Alert.alert('Page Limit', PAGE_LIMIT_MESSAGE);
      return;
    }
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      setAutoSortPermissionMsg('Photo library access is off. Turn it on in Settings.');
      return;
    }
    setPickingImage(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        quality: 0.7,
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        base64: true,
      });
      if (result.canceled || !result.assets?.length) return;
      const remainingSlots = Math.max(0, MAX_SCAN_PAGES - autoSortPages.length);
      if (result.assets.length > remainingSlots) {
        Alert.alert('Page Limit', PAGE_LIMIT_MESSAGE);
      }
      const allowedAssets = result.assets.slice(0, remainingSlots);
      const added: AutoSortPage[] = [];
      for (const asset of allowedAssets) {
        let base64 = asset.base64 || '';
        if (!base64 && asset.uri) {
          const { default: FileSystem } = await import('expo-file-system');
          base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
        }
        const mimeType = asset.uri?.includes('.png') ? 'image/png' : 'image/jpeg';
        added.push({ uri: asset.uri, base64, mimeType });
      }
      if (added.length > 0) {
        setAutoSortPages((prev) => [...prev, ...added]);
      }
    } finally {
      setPickingImage(false);
    }
  };

  const handleAutoSort = async () => {
    if (autoSortProcessing) return;
    if (autoSortPages.length === 0) return;

    if (requireAIConsent) {
      const ok = await requireAIConsent('Auto-Sort');
      if (!ok) return;
    }

    const totalPages = autoSortPages.length;
    showAutoSortCaptureRef.current = false;
    setShowAutoSortCapture(false);
    setAutoSortTotal(totalPages);
    setAutoSortFinished(false);
    setAutoSortProgress({ current: 1, total: totalPages, phase: `Scanning note 1 of ${totalPages}...`, step: 0 });
    autoSortProcessingRef.current = true;
    setAutoSortProcessing(true);
    if (clearTaskTimerRef.current) {
      clearTimeout(clearTaskTimerRef.current);
      clearTaskTimerRef.current = null;
    }
    setActiveTask({
      type: 'autosort',
      title: `Sorting ${totalPages} ${totalPages === 1 ? 'note' : 'notes'}`,
      subtitle: `Scanning note 1 of ${totalPages}...`,
      progress: 0.08,
      onPress: () => {
        if (autoSortProcessingRef.current) {
          showAutoSortCaptureRef.current = true;
          setShowAutoSortCapture(true);
        }
      },
    });
    const startedAt = Date.now();
    const ocrResults: { title: string; content: string }[] = [];
    let succeeded = false;

    try {
      const onWaiting = () => {
        setAutoSortProgress((prev) => ({ ...prev, phase: 'Waiting a moment…' }));
        updateActiveTask({ subtitle: 'Waiting a moment…' });
      };

      // Phase 1: OCR each page individually
      for (let i = 0; i < autoSortPages.length; i++) {
        const phaseLabel = `Scanning note ${i + 1} of ${totalPages}...`;
        setAutoSortProgress({ current: i + 1, total: totalPages, phase: phaseLabel, step: 0 });
        updateActiveTask({
          subtitle: phaseLabel,
          progress: 0.1 + ((i + 0.5) / totalPages) * 0.55,
        });
        const page = autoSortPages[i];
        let result = await extractTextFromImage(page.base64, page.mimeType, {
          waitForSlot: true,
          onWaiting,
        });
        let rateRetries = 0;
        while (!result.success && result.rateLimited && rateRetries < 2) {
          rateRetries += 1;
          onWaiting();
          await new Promise((resolve) => setTimeout(resolve, 8000));
          result = await extractTextFromImage(page.base64, page.mimeType, {
            waitForSlot: true,
            onWaiting,
          });
        }
        if (!result.success && result.rateLimited) {
          throw new RateLimitError(result.text);
        }
        if (result.success) {
          ocrResults.push({ title: result.title, content: result.text });
        } else {
          ocrResults.push({ title: `Note ${i + 1}`, content: 'Could not extract text from this image.' });
        }
        if (i < autoSortPages.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
      }

      // Phase 2: Classify notes into units
      setAutoSortProgress({ current: totalPages, total: totalPages, phase: 'Sorting into units...', step: 1 });
      updateActiveTask({ subtitle: 'Matching to units...', progress: 0.72 });
      const existingUnits = classData.units.map((u) => ({
        title: u.title,
        subUnits: u.subUnits.map((s) => ({ title: s.title })),
      }));

      const classification = await classifyNotesIntoUnits(ocrResults, existingUnits, {
        waitForSlot: true,
        onWaiting,
      });

      if (!classification.success) {
        Alert.alert(
          'Sort Failed',
          classification.error || 'Could not classify notes. Try again.',
          [{ text: 'OK', onPress: () => setShowAutoSortCapture(true) }]
        );
        return;
      }

      // Phase 3: Apply classifications
      setAutoSortProgress({ current: totalPages, total: totalPages, phase: 'Organizing notes...', step: 2 });
      updateActiveTask({ subtitle: 'Placing each note...', progress: 0.9 });

      const latestClass = classDataRef.current;
      const initialUnitCount = latestClass.units.length;
      const updatedUnits = cloneUnitsForClassification(latestClass.units);
      const newFiles: FileData[] = [];
      const results: { noteTitle: string; unitTitle: string; isNew: boolean }[] = [];
      const handledNoteIndices = new Set<number>();
      const dateStr = formatToday();

      for (const cls of classification.classifications) {
        const ocrNote = ocrResults[cls.noteIndex];
        if (!ocrNote) continue;
        handledNoteIndices.add(cls.noteIndex);

        const noteTitle = cls.suggestedNoteTitle || ocrNote.title;

        const fileId = Date.now() + cls.noteIndex;
        const newFile: FileData = {
          id: fileId,
          name: `${noteTitle.replace(/[^a-zA-Z0-9 ]/g, '').slice(0, 30)}.jpg`,
          date: dateStr,
          thumbnail: autoSortPages[cls.noteIndex]?.uri || '',
          pages: 1,
          size: '0.5MB',
          readTime: '2 Min Read',
          previewTitle: noteTitle,
          previewText: ocrNote.content,
          source: 'camera' as const,
          pageImages: [autoSortPages[cls.noteIndex]?.uri || ''],
        };
        newFiles.push(newFile);

        const newNote = {
          id: Date.now() + cls.noteIndex + 1000,
          title: noteTitle,
          author: userName || 'You',
          authorId: authUserIdRef.current,
          updatedAt: new Date().toISOString(),
          date: dateStr,
          pages: 1,
          content: ocrNote.content,
        };

        const placed = placeClassifiedNoteInUnits(updatedUnits, initialUnitCount, cls, newNote);
        results.push({ noteTitle, unitTitle: placed.unitTitle, isNew: placed.isNew });
      }

      for (let i = 0; i < ocrResults.length; i++) {
        if (handledNoteIndices.has(i)) continue;
        const ocrNote = ocrResults[i];
        const noteTitle = ocrNote.title;
        newFiles.push({
          id: Date.now() + i,
          name: `${noteTitle.replace(/[^a-zA-Z0-9 ]/g, '').slice(0, 30)}.jpg`,
          date: dateStr,
          thumbnail: autoSortPages[i]?.uri || '',
          pages: 1,
          size: '0.5MB',
          readTime: '2 Min Read',
          previewTitle: noteTitle,
          previewText: ocrNote.content,
          source: 'camera' as const,
          pageImages: [autoSortPages[i]?.uri || ''],
        });
        const placed = placeClassifiedNoteInUnits(
          updatedUnits,
          initialUnitCount,
          { noteIndex: i, unitIndex: null, subUnitIndex: null, isNewUnit: false, suggestedNoteTitle: noteTitle },
          { id: Date.now() + i + 1000, title: noteTitle, author: userName || 'You', authorId: authUserIdRef.current, updatedAt: new Date().toISOString(), date: dateStr, pages: 1, content: ocrNote.content },
        );
        results.push({ noteTitle, unitTitle: placed.unitTitle, isNew: placed.isNew });
      }

      // Apply changes
      const updatedClass = { ...latestClass, units: updatedUnits, files: [...newFiles, ...latestClass.files], documents: latestClass.documents + newFiles.length };
      onUpdateClass(updatedClass);

      if (Date.now() - startedAt >= 300) {
        updateActiveTask({ subtitle: 'Done!', progress: 1, onPress: undefined });
        setAutoSortFinished(true);
        await new Promise((r) => setTimeout(r, 350));
      } else {
        updateActiveTask({ subtitle: 'Done!', progress: 1, onPress: undefined });
      }

      setAutoSortPages([]);
      succeeded = true;
      autoSortProcessingRef.current = false;
      setAutoSortProcessing(false);
      setAutoSortFinished(false);

      if (showAutoSortCaptureRef.current) {
        pendingAutoSortResultsRef.current = results;
        showAutoSortCaptureRef.current = false;
        setShowAutoSortCapture(false);
        autoSortDismissTimerRef.current = setTimeout(() => {
          flushPendingAutoSortResults();
        }, 400);
      } else {
        setAutoSortResults(results);
        clearTaskTimerRef.current = setTimeout(() => {
          clearActiveTask();
        }, 500);
      }
    } catch (err) {
      clearActiveTask();
      error();
      Alert.alert(
        'Error',
        'An error occurred during auto-sort. Please try again.',
        [{ text: 'OK', onPress: () => { showAutoSortCaptureRef.current = true; setShowAutoSortCapture(true); } }]
      );
    } finally {
      if (!succeeded) {
        clearActiveTask();
      }
      autoSortProcessingRef.current = false;
      setAutoSortProcessing(false);
      setAutoSortFinished(false);
    }
  };

  const flushPendingAutoSortResults = useCallback(() => {
    if (autoSortDismissTimerRef.current) {
      clearTimeout(autoSortDismissTimerRef.current);
      autoSortDismissTimerRef.current = null;
    }
    const pending = pendingAutoSortResultsRef.current;
    if (!pending) return;
    pendingAutoSortResultsRef.current = null;
    setAutoSortResults(pending);
    clearTaskTimerRef.current = setTimeout(() => {
      clearActiveTask();
    }, 500);
  }, []);

  const openUnitEditor = (unit: UnitData) => {
    setEditingUnitId(unit.id);
    setUnitDraftTitle(unit.title);
    setUnitDraftExamDate(unit.examDate);
    setUnitDraftDaysLeft(unit.daysLeft > 0 ? String(unit.daysLeft) : '');
    setShowUnitEditModal(true);
  };

  const saveUnitEdits = () => {
    if (!editingUnitId) return;
    const parsedDays = Number.parseInt(unitDraftDaysLeft, 10);

    updateClassUnits((units) =>
      units.map((unit) =>
        unit.id === editingUnitId
          ? {
            ...unit,
            title: unitDraftTitle.trim() || unit.title,
            examDate: unitDraftExamDate.trim() || unit.examDate,
            daysLeft: Number.isFinite(parsedDays) && parsedDays > 0 ? parsedDays : 0,
          }
          : unit
      )
    );

    if (selectedUnit?.id === editingUnitId) {
      setSelectedUnit((prev) =>
        prev
          ? {
            ...prev,
            title: unitDraftTitle.trim() || prev.title,
            examDate: unitDraftExamDate.trim() || prev.examDate,
            daysLeft: Number.isFinite(parsedDays) && parsedDays > 0 ? parsedDays : 0,
          }
          : prev
      );
    }

    success();
    setShowUnitEditModal(false);
    setEditingUnitId(null);
  };

  const deleteUnit = (unitId: number) => {
    warning();
    Alert.alert('Delete Unit', 'This will remove the unit and all notes inside it. Continue?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          const current = classDataRef.current;
          const targetUnit = current.units.find((unit) => unit.id === unitId);
          const childNoteIds = targetUnit
            ? targetUnit.subUnits.flatMap((s) => s.notes.map((n) => n.id))
            : [];
          const childQuizIds = targetUnit
            ? targetUnit.subUnits.flatMap((s) => (s.quizzes || []).map((q) => q.id))
            : [];
          const updated: ClassData = {
            ...current,
            units: current.units.filter((unit) => unit.id !== unitId),
            deleted: withDeletedTombstones(current, {
              units: targetUnit ? [targetUnit.title] : [],
              notes: childNoteIds,
              quizzes: childQuizIds,
            }),
          };
          classDataRef.current = updated;
          onUpdateClass(updated, { immediate: true });
          syncNotesToRegistry(updated);
          if (selectedUnitRef.current?.id === unitId) {
            setSelectedUnit(null);
          }
        },
      },
    ]);
  };

  const pickClassBackground = async () => {
    setCoverPermissionMsg(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setCoverPermissionMsg('Photo library access is off. Turn it on in Settings.');
      return;
    }

    setPickingImage(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.9,
        aspect: [3, 2],
      });

      if (!result.canceled && result.assets[0]) {
        setDraftImage(result.assets[0].uri);
      }
    } finally {
      setPickingImage(false);
    }
  };

  const updateSelectedUnit = (updater: (unit: UnitData) => UnitData) => {
    if (!selectedUnit) return;
    const updatedUnits = classData.units.map((unit) => (unit.id === selectedUnit.id ? updater(unit) : unit));
    const refreshed = updatedUnits.find((unit) => unit.id === selectedUnit.id) || selectedUnit;
    onUpdateClass({ ...classData, units: updatedUnits });
    setSelectedUnit(refreshed);
  };

  // Deferred version that reads from refs — safe to call inside setTimeout
  const updateSelectedUnitDeferred = useCallback((updater: (unit: UnitData) => UnitData) => {
    const currentUnit = selectedUnitRef.current;
    const currentData = classDataRef.current;
    if (!currentUnit) return;
    const updatedUnits = currentData.units.map((unit) => (unit.id === currentUnit.id ? updater(unit) : unit));
    const refreshed = updatedUnits.find((unit) => unit.id === currentUnit.id) || currentUnit;
    onUpdateClass({ ...currentData, units: updatedUnits });
    setSelectedUnit(refreshed);
  }, [onUpdateClass]);

  const openAddNoteModal = (subUnitId: string) => {
    setActiveSubUnitId(subUnitId);
    setNoteSource('phone');
    setLocalUpload(null);
    setNewNoteAuthor(userName || 'You');
    setNewNoteTitle('');
    setNewNoteContent('');
    setScannedNotePages([]);
    setNoteScanPermissionMsg(null);
    setOcrProcessingNote(false);
    setNoteStep(1);
    setShowAddNoteModal(true);
  };

  const [isScanningNote, setIsScanningNote] = useState(false);

  // Multi-page scan: capture first page with camera and go to staging step
  const scanNoteWithCamera = async () => {
    setNoteScanPermissionMsg(null);
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setNoteScanPermissionMsg('Camera access is off. Turn it on in Settings.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      quality: 0.85,
      mediaTypes: ['images'],
      base64: true,
    });

    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];

    let base64Data = asset.base64 || undefined;
    if (!base64Data && asset.uri) {
      try {
        base64Data = await FileSystemLegacy.readAsStringAsync(asset.uri, {
          encoding: FileSystemLegacy.EncodingType.Base64,
        });
      } catch { /* fallback */ }
    }

    if (base64Data) {
      const mimeType = asset.uri?.toLowerCase().includes('.png') ? 'image/png' : 'image/jpeg';
      setScannedNotePages([{ uri: asset.uri, base64: base64Data, mimeType }]);
      setNoteStep(2); // Go to multi-page staging step
    }
  };

  // Multi-page scan: pick first page from library and go to staging step
  const scanNoteFromLibrary = async () => {
    setNoteScanPermissionMsg(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setNoteScanPermissionMsg('Photo library access is off. Turn it on in Settings.');
      return;
    }

    setPickingImage(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        quality: 0.85,
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        base64: true,
      });

      if (result.canceled || !result.assets?.length) return;
      if (result.assets.length > MAX_SCAN_PAGES) {
        Alert.alert('Page Limit', PAGE_LIMIT_MESSAGE);
      }
      const selectedAssets = result.assets.slice(0, MAX_SCAN_PAGES);
      const pages: ScannedNotePage[] = [];
      for (const asset of selectedAssets) {
        let base64Data = asset.base64 || undefined;
        if (!base64Data && asset.uri) {
          try {
            base64Data = await FileSystemLegacy.readAsStringAsync(asset.uri, {
              encoding: FileSystemLegacy.EncodingType.Base64,
            });
          } catch { /* fallback */ }
        }
        if (base64Data) {
          const mimeType = asset.uri?.toLowerCase().includes('.png') ? 'image/png' : 'image/jpeg';
          pages.push({ uri: asset.uri, base64: base64Data, mimeType });
        }
      }
      if (pages.length > 0) {
        setScannedNotePages(pages);
        setNoteStep(2); // Go to multi-page staging step
      }
    } finally {
      setPickingImage(false);
    }
  };

  // Add additional page from camera
  const addNotePageFromCamera = async () => {
    setNoteScanPermissionMsg(null);
    if (scannedNotePages.length >= MAX_SCAN_PAGES) {
      Alert.alert('Page Limit', PAGE_LIMIT_MESSAGE);
      return;
    }
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setNoteScanPermissionMsg('Camera access is off. Turn it on in Settings.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      quality: 0.85,
      mediaTypes: ['images'],
      base64: true,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      let base64Data = asset.base64 || undefined;
      if (!base64Data && asset.uri) {
        try {
          base64Data = await FileSystemLegacy.readAsStringAsync(asset.uri, { encoding: FileSystemLegacy.EncodingType.Base64 });
        } catch { /* fallback */ }
      }
      if (base64Data) {
        const mimeType = asset.uri?.toLowerCase().includes('.png') ? 'image/png' : 'image/jpeg';
        setScannedNotePages(prev => [...prev, { uri: asset.uri, base64: base64Data!, mimeType }]);
      }
    }
  };

  // Add additional page from photo library
  const addNotePageFromLibrary = async () => {
    setNoteScanPermissionMsg(null);
    if (scannedNotePages.length >= MAX_SCAN_PAGES) {
      Alert.alert('Page Limit', PAGE_LIMIT_MESSAGE);
      return;
    }
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setNoteScanPermissionMsg('Photo library access is off. Turn it on in Settings.');
      return;
    }
    setPickingImage(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        quality: 0.85,
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        base64: true,
      });
      if (!result.canceled && result.assets?.length) {
        const remainingSlots = Math.max(0, MAX_SCAN_PAGES - scannedNotePages.length);
        if (result.assets.length > remainingSlots) {
          Alert.alert('Page Limit', PAGE_LIMIT_MESSAGE);
        }
        const allowedAssets = result.assets.slice(0, remainingSlots);
        const added: ScannedNotePage[] = [];
        for (const asset of allowedAssets) {
          let base64Data = asset.base64 || undefined;
          if (!base64Data && asset.uri) {
            try {
              base64Data = await FileSystemLegacy.readAsStringAsync(asset.uri, { encoding: FileSystemLegacy.EncodingType.Base64 });
            } catch { /* fallback */ }
          }
          if (base64Data) {
            const mimeType = asset.uri?.toLowerCase().includes('.png') ? 'image/png' : 'image/jpeg';
            added.push({ uri: asset.uri, base64: base64Data, mimeType });
          }
        }
        if (added.length > 0) {
          setScannedNotePages(prev => [...prev, ...added]);
        }
      }
    } finally {
      setPickingImage(false);
    }
  };

  // Remove a page from the staging area
  const removeNotePage = (index: number) => {
    setScannedNotePages(prev => prev.filter((_, i) => i !== index));
  };

  // Finalize: run OCR on all scanned pages if AI consent granted, or save as plain file if not
  const finalizeNotePages = async () => {
    if (scannedNotePages.length === 0 || !selectedUnit || !activeSubUnitId) return;

    let hasConsent = false;
    if (requireAIConsent) {
      hasConsent = await requireAIConsent('Scan Text Extraction');
    }

    setShowAddNoteModal(false);
    setIsScanningNote(true);

    let noteTitle = scannedNotePages.length > 1 ? `Scanned Notes — ${formatToday()}` : `Scanned Note — ${formatToday()}`;
    let noteContent = '';

    try {
      if (hasConsent) {
        setOcrProcessingNote(true);
        try {
          if (scannedNotePages.length === 1) {
            const ocrResult = await extractTextFromImage(scannedNotePages[0].base64, scannedNotePages[0].mimeType);
            if (ocrResult.success && ocrResult.text.trim().length > 0) {
              noteTitle = ocrResult.title;
              noteContent = ocrResult.text;
            }
          } else {
            const ocrResult = await extractTextFromMultipleImages(
              scannedNotePages.map(p => ({ base64: p.base64, mimeType: p.mimeType }))
            );
            if (ocrResult.success && ocrResult.text.trim().length > 0) {
              noteTitle = ocrResult.title;
              noteContent = ocrResult.text;
            }
          }
        } catch (ocrErr) {
          console.warn('OCR failed:', ocrErr);
        }
        setOcrProcessingNote(false);

        if (!noteContent.trim()) {
          noteContent = 'OCR could not extract text from these images. The scanned images are saved.';
          Alert.alert('OCR Notice', 'Could not extract text from the images. The scan has been saved, but you may want to re-scan with clearer text.');
        }
      } else {
        noteContent = 'Turn on AI features in Profile to extract text.';
      }

      const scanName = `Scan_${Date.now()}.jpg`;
      const wordCount = noteContent.trim().split(/\s+/).filter(Boolean).length;
      const readTime = Math.max(1, Math.ceil(wordCount / 180));

      // Upload first page image to private 'notes' bucket so owner and classmates can view it
      let storagePath = scannedNotePages[0].uri;
      try {
        const uploadedPath = await uploadScanImage(scannedNotePages[0].uri, `note_${Date.now()}`);
        if (uploadedPath) {
          storagePath = uploadedPath;
        }
      } catch (e) {
        console.log('Note image upload failed, using local URI:', e);
      }

      // Save as file in class files tab (stores private storage path)
      const file = {
        id: Date.now(),
        name: scanName,
        date: formatToday(),
        thumbnail: storagePath,
        pages: scannedNotePages.length,
        size: '1.0MB',
        readTime: `${readTime} Min Read`,
        previewTitle: noteTitle,
        previewText: noteContent,
        source: 'camera' as const,
      };

      // Save as note in the target unit/subUnit
      const updatedUnits = classData.units.map((unit) =>
        unit.id === selectedUnit.id
          ? {
            ...unit,
            subUnits: unit.subUnits.map((sub) =>
              sub.id === activeSubUnitId
                ? {
                  ...sub,
                  notes: [
                    ...sub.notes,
                    {
                      id: Date.now() + 1,
                      title: noteTitle,
                      author: userName || 'You',
                      authorId: authUserIdRef.current,
                      updatedAt: new Date().toISOString(),
                      date: formatToday(),
                      pages: scannedNotePages.length,
                      content: noteContent,
                    },
                  ],
                }
                : sub
            ),
          }
          : unit
      );

      const updatedClass = {
        ...classData,
        units: updatedUnits,
        files: [file, ...classData.files],
        documents: classData.documents + 1,
      };

      onUpdateClass(updatedClass);
      setSelectedUnit(updatedUnits.find((u) => u.id === selectedUnit.id) || selectedUnit);
      setScannedNotePages([]);
    } finally {
      setIsScanningNote(false);
      setOcrProcessingNote(false);
    }
  };

  const pickNoteFromPhone = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: false,
      type: ['application/pdf', 'image/*', 'text/plain'],
    });

    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      const pages = asset.mimeType === 'application/pdf' ? 3 : 1;
      const trimmedName = asset.name.replace(/\.[^/.]+$/, '');

      setLocalUpload({
        name: asset.name,
        pages,
        content: `${trimmedName} was uploaded from phone storage. Key points are ready to annotate and merge with class notes.`,
      });
    }
  };

  // Sync notes to class_notes for cross-user sharing (member-only)
  const syncNotesToRegistry = async (updatedClassData: ClassData) => {
    try {
      const normalized = updatedClassData.classCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const { data: userData } = await supabase.auth.getUser();
      const currentUserId = userData?.user?.id;
      if (!currentUserId || !normalized) return;

      await supabase.from('class_notes').upsert({
        class_code: normalized,
        user_id: currentUserId,
        class_data: updatedClassData,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'class_code,user_id' });
    } catch (e) {
      // Silently catch
    }
  };

  // ─── Comprehensive Sync: merge ALL data from classmates ────────────────
  const isSyncingRef = useRef(false);

  const syncClassFromPeers = useCallback(async (silent = false) => {
    if (isSyncingRef.current) return;
    isSyncingRef.current = true;
    try {
      const base = classDataRef.current;
      const normalized = base.classCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const { data: userData } = await supabase.auth.getUser();
      const currentUserId = userData?.user?.id;

      const { data, error } = await supabase
        .from('class_notes')
        .select('class_data, user_id')
        .eq('class_code', normalized);

      if (error || !data || data.length === 0) {
        isSyncingRef.current = false;
        return;
      }

      // Collect all remote class data from classmates along with peer user_id
      const remoteEntries: { userId?: string; data: ClassData }[] = [];
      for (const row of data) {
        if (currentUserId && (row as any).user_id === currentUserId) continue;
        const rc = row.class_data as ClassData;
        if (rc) remoteEntries.push({ userId: (row as any).user_id as string | undefined, data: rc });
      }
      const remoteClasses = remoteEntries.map((entry) => entry.data);

      if (remoteEntries.length === 0) {
        isSyncingRef.current = false;
        return;
      }

      let hasChanges = false;

      // Resolve blocked user IDs and peer profile display names
      const blockedSet =
        blockedUserIdsRef.current.size > 0
          ? blockedUserIdsRef.current
          : currentUserId
            ? await fetchBlockedUserIds(currentUserId)
            : new Set<string>();

      const peerIds = Array.from(
        new Set(remoteEntries.map((e) => e.userId).filter((id): id is string => Boolean(id)))
      );
      const peerProfileNameById = new Map<string, string>();
      if (peerIds.length > 0) {
        try {
          const { data: profileRows } = await supabase
            .from('profiles')
            .select('id, display_name')
            .in('id', peerIds);
          if (Array.isArray(profileRows)) {
            for (const p of profileRows) {
              const pname = (p as { id?: string; display_name?: string }).display_name;
              const pid = (p as { id?: string }).id;
              if (pid && pname) peerProfileNameById.set(pid, pname);
            }
          }
        } catch {}
      }

      // Collect local tombstones + author-deleted IDs reported by peers
      const deletedNotes = new Set<number>(base.deleted?.notes || []);
      const deletedQuizzes = new Set<number>(base.deleted?.quizzes || []);
      const deletedFiles = new Set<string | number>(base.deleted?.files || []);
      const deletedAPTests = new Set<number>(base.deleted?.apTests || []);
      const deletedUnits = new Set<string>(
        (base.deleted?.units || []).map(normalizeTombstoneUnitTitle)
      );

      const peerDeletedNotesByPeer = new Map<string, Set<number>>();
      const peerDeletedQuizzesByPeer = new Map<string, Set<number>>();
      const peerDeletedAPByPeer = new Map<string, Set<number>>();
      for (const entry of remoteEntries) {
        if (!entry.userId) continue;
        if (entry.data.deleted?.notes?.length) {
          peerDeletedNotesByPeer.set(entry.userId, new Set(entry.data.deleted.notes));
        }
        if (entry.data.deleted?.quizzes?.length) {
          peerDeletedQuizzesByPeer.set(entry.userId, new Set(entry.data.deleted.quizzes));
        }
        if (entry.data.deleted?.apTests?.length) {
          peerDeletedAPByPeer.set(entry.userId, new Set(entry.data.deleted.apTests));
        }
      }

      const isAuthorDeletedNote = (note: { id: number; authorId?: string }) =>
        Boolean(note.authorId && peerDeletedNotesByPeer.get(note.authorId)?.has(note.id));
      const isAuthorDeletedQuiz = (quiz: { id: number; authorId?: string }) =>
        Boolean(quiz.authorId && peerDeletedQuizzesByPeer.get(quiz.authorId)?.has(quiz.id));
      const isAuthorDeletedAP = (quiz: { id: number; authorId?: string }) =>
        Boolean(quiz.authorId && peerDeletedAPByPeer.get(quiz.authorId)?.has(quiz.id));

      const newlyTombstonedNotes: number[] = [];
      const newlyTombstonedQuizzes: number[] = [];
      const newlyTombstonedAP: number[] = [];

      // ── 1. Merge units, sub-units, notes, and quizzes (deep copy so React state is never mutated in place) ──
      const peerAPFramework = getAPCourseFramework(base.title);
      const frameworkUnitTitles = peerAPFramework
        ? new Set(peerAPFramework.units.map((u) => normalizeTombstoneUnitTitle(u.title)))
        : null;
      const mergedUnits: UnitData[] = base.units.map((u) => ({
        ...u,
        subUnits: u.subUnits.map((s) => ({
          ...s,
          notes: s.notes.map((n) => ({ ...n })),
          quizzes: s.quizzes ? s.quizzes.map((q) => ({ ...q })) : undefined,
        })),
      }));

      // Remove local items deleted by their original author
      for (const unit of mergedUnits) {
        for (const sub of unit.subUnits) {
          const keptNotes = sub.notes.filter((n) => {
            if (isAuthorDeletedNote(n)) {
              deletedNotes.add(n.id);
              newlyTombstonedNotes.push(n.id);
              hasChanges = true;
              return false;
            }
            return true;
          });
          sub.notes = keptNotes;

          if (sub.quizzes && sub.quizzes.length > 0) {
            sub.quizzes = sub.quizzes.filter((q) => {
              if (isAuthorDeletedQuiz(q)) {
                deletedQuizzes.add(q.id);
                newlyTombstonedQuizzes.push(q.id);
                hasChanges = true;
                return false;
              }
              return true;
            });
          }
        }
      }

      const localUnitMap = new Map(mergedUnits.map((u) => [normalizeTombstoneUnitTitle(u.title), u]));

      for (const entry of remoteEntries) {
        const rc = entry.data;
        const peerProfileName = entry.userId ? peerProfileNameById.get(entry.userId) : undefined;
        if (!rc.units) continue;
        for (const remoteUnit of rc.units) {
          const localKey = normalizeTombstoneUnitTitle(remoteUnit.title);
          if (deletedUnits.has(localKey)) continue;
          const localUnit = localUnitMap.get(localKey);

          const prepareRemoteNotes = (notesList: typeof remoteUnit.subUnits[number]['notes']) =>
            (notesList || [])
              .map((n) => resolveRemoteNoteAuthorId(n, entry.userId, peerProfileName))
              .filter(
                (n) =>
                  !deletedNotes.has(n.id) &&
                  !isAuthorDeletedNote(n) &&
                  !isAuthorBlocked(n.authorId, blockedSet)
              )
              .map((n) => ({ ...n }));

          const prepareRemoteQuizzes = (quizzesList: typeof remoteUnit.subUnits[number]['quizzes']) =>
            quizzesList
              ? quizzesList
                  .filter(
                    (q) =>
                      q.status === 'ready' &&
                      !deletedQuizzes.has(q.id) &&
                      !isAuthorDeletedQuiz(q) &&
                      !isAuthorBlocked(q.authorId, blockedSet)
                  )
                  .map((q) => ({ ...q, score: undefined, scoreHistory: [] }))
              : undefined;

          if (!localUnit) {
            const remoteHasContent = (remoteUnit.subUnits || []).some(
              (s) =>
                prepareRemoteNotes(s.notes).length > 0 ||
                (prepareRemoteQuizzes(s.quizzes)?.length || 0) > 0
            );
            if (frameworkUnitTitles && !remoteHasContent && !frameworkUnitTitles.has(localKey)) {
              continue;
            }
            // New unit from classmate — assign fresh id and rewrite section ids to avoid collisions
            const newUnitId = mergedUnits.length > 0 ? Math.max(...mergedUnits.map((u) => u.id)) + 1 : 1;
            const newUnit: UnitData = {
              ...remoteUnit,
              id: newUnitId,
              subUnits: (remoteUnit.subUnits || []).map((s, idx) => ({
                ...s,
                id: `${newUnitId}.${idx + 1}`,
                notes: prepareRemoteNotes(s.notes),
                quizzes: prepareRemoteQuizzes(s.quizzes),
              })),
            };
            mergedUnits.push(newUnit);
            localUnitMap.set(localKey, newUnit);
            hasChanges = true;
            continue;
          }

          // Existing unit — merge sub-units
          const localSubMap = new Map(localUnit.subUnits.map((s) => [s.id, s]));
          const localSubTitleMap = new Map(localUnit.subUnits.map((s) => [s.title.toLowerCase().trim(), s]));

          for (const remoteSub of remoteUnit.subUnits) {
            const localSub = localSubMap.get(remoteSub.id) || localSubTitleMap.get(remoteSub.title.toLowerCase().trim());

            if (!localSub) {
              // New sub-unit from classmate — keep section id scoped under localUnit.id
              const nextSubIdx = localUnit.subUnits.length + 1;
              const existingSubIds = new Set(localUnit.subUnits.map((s) => s.id));
              const candidateId = `${localUnit.id}.${nextSubIdx}`;
              const safeSubId = existingSubIds.has(remoteSub.id) ? candidateId : `${localUnit.id}.${nextSubIdx}`;
              const newSub: UnitData['subUnits'][number] = {
                ...remoteSub,
                id: remoteSub.id.startsWith(`${localUnit.id}.`) && !existingSubIds.has(remoteSub.id) ? remoteSub.id : safeSubId,
                notes: prepareRemoteNotes(remoteSub.notes),
                quizzes: prepareRemoteQuizzes(remoteSub.quizzes),
              };
              localUnit.subUnits.push(newSub);
              localSubMap.set(newSub.id, newSub);
              localSubTitleMap.set(newSub.title.toLowerCase().trim(), newSub);
              hasChanges = true;
              continue;
            }

            // Merge notes into existing sub-unit (and accept newer edits from original author)
            const parseTimestampMs = (iso?: string) => {
              if (!iso) return 0;
              const ms = Date.parse(iso);
              return Number.isFinite(ms) ? ms : 0;
            };
            const localNoteIndexMap = new Map(localSub.notes.map((n, idx) => [n.id, idx]));
            for (const rawNote of remoteSub.notes) {
              const rn = resolveRemoteNoteAuthorId(rawNote, entry.userId, peerProfileName);
              if (deletedNotes.has(rn.id) || isAuthorDeletedNote(rn) || isAuthorBlocked(rn.authorId, blockedSet)) {
                continue;
              }
              const existingIdx = localNoteIndexMap.get(rn.id);
              if (existingIdx === undefined) {
                localNoteIndexMap.set(rn.id, localSub.notes.length);
                localSub.notes.push({ ...rn });
                hasChanges = true;
              } else {
                const localNote = localSub.notes[existingIdx];
                const expectedAuthorId = localNote.authorId ?? rn.authorId;
                const peerIsAuthor = Boolean(entry.userId && expectedAuthorId && entry.userId === expectedAuthorId);
                if (peerIsAuthor && parseTimestampMs(rn.updatedAt) > parseTimestampMs(localNote.updatedAt)) {
                  localSub.notes[existingIdx] = { ...rn };
                  hasChanges = true;
                }
              }
            }

            // Merge quizzes into existing sub-unit
            if (remoteSub.quizzes && remoteSub.quizzes.length > 0) {
              if (!localSub.quizzes) localSub.quizzes = [];
              const localQuizIds = new Set(localSub.quizzes.map((q) => q.id));
              for (const rq of remoteSub.quizzes) {
                if (deletedQuizzes.has(rq.id) || isAuthorDeletedQuiz(rq) || isAuthorBlocked(rq.authorId, blockedSet)) continue;
                if (!localQuizIds.has(rq.id) && rq.status === 'ready') {
                  localSub.quizzes.push({ ...rq, score: undefined, scoreHistory: [] });
                  localQuizIds.add(rq.id);
                  hasChanges = true;
                }
              }
            }
          }
        }
      }

      // ── 2. Merge files ──
      const localFileIds = new Set(base.files.map((f) => f.id));
      const mergedFiles = base.files.map((f) => ({ ...f }));
      for (const rc of remoteClasses) {
        if (!rc.files) continue;
        for (const rf of rc.files) {
          if (deletedFiles.has(rf.id)) continue;
          if (!localFileIds.has(rf.id)) {
            mergedFiles.push({ ...rf });
            localFileIds.add(rf.id);
            hasChanges = true;
          }
        }
      }

      // ── 3. Merge AP practice tests ──
      const mergedAP = (base.apPracticeTests || [])
        .filter((t) => {
          if (isAuthorDeletedAP(t)) {
            deletedAPTests.add(t.id);
            newlyTombstonedAP.push(t.id);
            hasChanges = true;
            return false;
          }
          return true;
        })
        .map((t) => ({ ...t }));
      const localAPIds = new Set(mergedAP.map((t) => t.id));
      for (const rc of remoteClasses) {
        if (!rc.apPracticeTests) continue;
        for (const rt of rc.apPracticeTests) {
          if (deletedAPTests.has(rt.id) || isAuthorDeletedAP(rt) || isAuthorBlocked(rt.authorId, blockedSet)) continue;
          if (!localAPIds.has(rt.id) && rt.status === 'ready') {
            mergedAP.push({ ...rt, score: undefined, scoreHistory: [] });
            localAPIds.add(rt.id);
            hasChanges = true;
          }
        }
      }

      // ── 4. Sync classmate count from class_members ──
      const realMemberCount = await getClassMemberCount(normalized);
      const totalMembers =
        realMemberCount !== null && realMemberCount > 0 ? realMemberCount : base.classmates;
      const classmateNames = new Set(base.classmateNames || []);
      for (const rc of remoteClasses) {
        if (rc.classmateNames) {
          for (const name of rc.classmateNames) classmateNames.add(name);
        }
      }

      if (hasChanges || base.classmates !== totalMembers || classmateNames.size !== (base.classmateNames || []).length) {
        const nextDeleted =
          newlyTombstonedNotes.length > 0 || newlyTombstonedQuizzes.length > 0 || newlyTombstonedAP.length > 0
            ? withDeletedTombstones(base, {
                ...(newlyTombstonedNotes.length > 0 ? { notes: newlyTombstonedNotes } : {}),
                ...(newlyTombstonedQuizzes.length > 0 ? { quizzes: newlyTombstonedQuizzes } : {}),
                ...(newlyTombstonedAP.length > 0 ? { apTests: newlyTombstonedAP } : {}),
              })
            : base.deleted;
        onUpdateClass({
          ...base,
          units: mergedUnits,
          files: mergedFiles,
          apPracticeTests: mergedAP,
          deleted: nextDeleted,
          classmates: totalMembers,
          classmateNames: Array.from(classmateNames),
        });
      }

    } catch (e) {
      // Silently fail
    } finally {
      isSyncingRef.current = false;
    }
  }, [onUpdateClass]);

  const syncPeersRef = useRef(syncClassFromPeers);
  syncPeersRef.current = syncClassFromPeers;
  const seededAPClassIdsRef = useRef<Set<string>>(new Set());

  // Remove stale "generating" quiz placeholders (> 3 minutes old) on mount
  useEffect(() => {
    const STALE_QUIZ_MS = 3 * 60 * 1000;
    const now = Date.now();
    const current = classDataRef.current;
    let removedAny = false;

    const cleanedUnits = current.units.map((unit) => {
      let unitChanged = false;
      const nextSubUnits = unit.subUnits.map((sub) => {
        if (!sub.quizzes || sub.quizzes.length === 0) return sub;
        let subChanged = false;
        const filtered = sub.quizzes.filter((q) => {
          const isStale =
            q.status === 'generating' &&
            typeof q.id === 'number' &&
            now - q.id > STALE_QUIZ_MS;
          if (isStale) {
            removedAny = true;
            unitChanged = true;
            subChanged = true;
            return false;
          }
          return true;
        });
        return subChanged ? { ...sub, quizzes: filtered } : sub;
      });
      return unitChanged ? { ...unit, subUnits: nextSubUnits } : unit;
    });

    if (removedAny) {
      const updated = { ...current, units: cleanedUnits };
      classDataRef.current = updated;
      onUpdateClass(updated);
    }
  }, []);

  // Seed official College Board units once per AP class when empty of notes/quizzes
  useEffect(() => {
    const current = classDataRef.current;
    if (!apCourseFramework || seededAPClassIdsRef.current.has(current.id)) return;
    seededAPClassIdsRef.current.add(current.id);
    const hasAnyContent = current.units.some((u) =>
      u.subUnits.some((s) => (s.notes && s.notes.length > 0) || (s.quizzes && s.quizzes.length > 0))
    );
    if (hasAnyContent) return;
    const apUnits = buildAPUnits(apCourseFramework);
    const alreadySeeded =
      current.units.length === apUnits.length &&
      current.units.every((u, idx) => u.title === apUnits[idx].title);
    if (alreadySeeded) return;
    const updated = { ...current, units: apUnits };
    classDataRef.current = updated;
    onUpdateClass(updated);
  }, [classData.id, apCourseFramework, onUpdateClass]);

  // Sync on mount + live real-time sync
  useEffect(() => {
    syncPeersRef.current(true);

    const normalized = classDataRef.current.classCode?.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (normalized) {
      const channel = supabase
        .channel(`class-live-sync-${normalized}`)
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'class_notes',
          filter: `class_code=eq.${normalized}`,
        }, () => {
          syncPeersRef.current(true);
        })
        .subscribe();
      return () => { supabase.removeChannel(channel); };
    }
  }, []);

  const saveSectionNote = () => {
    if (!selectedUnit || !activeSubUnitId) return;

    const sourceTitle = localUpload
      ? `From Phone: ${localUpload.name}`
      : 'New Note';

    const sourceContent = localUpload?.content || '';
    const sourcePages = Math.max(1, localUpload?.pages || 1);

    const title = newNoteTitle.trim() || sourceTitle;
    const content = newNoteContent.trim() || sourceContent || 'New class note added.';

    const updatedUnits = classData.units.map((unit) =>
      unit.id === selectedUnit.id
        ? {
          ...unit,
          subUnits: unit.subUnits.map((sub) =>
            sub.id === activeSubUnitId
              ? {
                ...sub,
                notes: [
                  ...sub.notes,
                  {
                    id: Date.now(),
                    title,
                    author: newNoteAuthor.trim() || userName || 'You',
                    authorId: authUserIdRef.current,
                    updatedAt: new Date().toISOString(),
                    date: formatToday(),
                    pages: sourcePages,
                    content,
                  },
                ],
              }
              : sub
          ),
        }
        : unit
    );

    const updatedClass = { ...classData, units: updatedUnits };
    onUpdateClass(updatedClass);
    setSelectedUnit(updatedUnits.find((u) => u.id === selectedUnit.id) || selectedUnit);

    // Sync to registry for other class members to see
    syncNotesToRegistry(updatedClass);

    success();
    setShowAddNoteModal(false);
  };

  const openMergeNotesModal = async (subUnitId: string) => {
    if (requireAIConsent) {
      const ok = await requireAIConsent('Smart Merge');
      if (!ok) return;
    }
    setActiveSubUnitId(subUnitId);
    setSelectedMergeNoteIds([]);
    setShowMergeModal(true);
  };

  const toggleMergeNote = (id: number) => {
    setSelectedMergeNoteIds((prev) => (prev.includes(id) ? prev.filter((noteId) => noteId !== id) : [...prev, id]));
  };

  const flushPendingMergeViewer = useCallback(() => {
    if (mergeDismissTimerRef.current) {
      clearTimeout(mergeDismissTimerRef.current);
      mergeDismissTimerRef.current = null;
    }
    const pending = pendingMergedResultRef.current;
    if (!pending) return;
    pendingMergedResultRef.current = null;
    setMergedResult(pending);
    setShowMergedViewer(true);
    clearTaskTimerRef.current = setTimeout(() => {
      clearActiveTask();
    }, 500);
  }, []);

  useEffect(() => {
    return () => {
      if (mergeDismissTimerRef.current) clearTimeout(mergeDismissTimerRef.current);
      if (autoSortDismissTimerRef.current) clearTimeout(autoSortDismissTimerRef.current);
      if (clearTaskTimerRef.current) clearTimeout(clearTaskTimerRef.current);
    };
  }, []);

  const mergeSelectedNotes = async () => {
    if (!selectedUnit || !activeSubUnitId || selectedMergeNoteIds.length < 2) return;

    if (requireAIConsent) {
      const ok = await requireAIConsent('Smart Merge');
      if (!ok) {
        setShowMergeModal(false);
        return;
      }
    }

    const sub = selectedUnit.subUnits.find((s) => s.id === activeSubUnitId);
    if (!sub) return;
    const chosen = sub.notes.filter((note) => selectedMergeNoteIds.includes(note.id));

    if (clearTaskTimerRef.current) {
      clearTimeout(clearTaskTimerRef.current);
      clearTaskTimerRef.current = null;
    }
    setMergingNoteCount(chosen.length);
    setMergeFinished(false);
    isMergingRef.current = true;
    setIsMerging(true);
    const startedAt = Date.now();
    setActiveTask({
      type: 'merge',
      title: `Merging ${chosen.length} notes`,
      subtitle: `Reading ${chosen.length} notes...`,
      progress: 0.15,
      onPress: () => {
        if (isMergingRef.current) {
          setShowMergeModal(true);
        }
      },
    });
    const mergeStageTimer = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      if (elapsed > 3600) {
        updateActiveTask({ subtitle: 'Writing one clean version...', progress: 0.85 });
      } else if (elapsed > 2200) {
        updateActiveTask({ subtitle: 'Keeping every unique detail...', progress: 0.65 });
      } else if (elapsed > 1000) {
        updateActiveTask({ subtitle: 'Finding what overlaps...', progress: 0.4 });
      }
    }, 700);
    let result: { success: boolean; title: string; content: string };
    try {
      result = await mergeNotesWithAI(
        chosen.map((n) => ({ title: n.title, content: n.content, author: n.author }))
      );
      if (result.success) {
        updateActiveTask({ subtitle: 'Done!', progress: 1, onPress: undefined });
        if (Date.now() - startedAt >= 300) {
          setMergeFinished(true);
          await new Promise((r) => setTimeout(r, 350));
        }
      }
    } catch {
      result = { success: false, title: 'Merged Study Guide', content: 'Merge failed. Try again.' };
    } finally {
      clearInterval(mergeStageTimer);
      isMergingRef.current = false;
      setIsMerging(false);
      setMergeFinished(false);
    }

    if (!result.success) {
      pendingMergedResultRef.current = null;
      clearActiveTask();
      setShowMergeModal(false);
      setNoteActionStatus(result.content);
      setTimeout(() => setNoteActionStatus(''), 2500);
      return;
    }

    updateSelectedUnit((unit) => ({
      ...unit,
      subUnits: unit.subUnits.map((s) => {
        if (s.id !== activeSubUnitId) return s;
        return {
          ...s,
          notes: [
            ...s.notes,
            {
              id: Date.now(),
              title: result.title,
              author: 'Citadel AI',
              authorId: authUserIdRef.current,
              updatedAt: new Date().toISOString(),
              date: formatToday(),
              pages: 1,
              content: result.content,
            },
          ],
        };
      }),
    }));

    success();
    pendingMergedResultRef.current = { title: result.title, content: result.content };
    setShowMergeModal(false);
    if (mergeDismissTimerRef.current) clearTimeout(mergeDismissTimerRef.current);
    mergeDismissTimerRef.current = setTimeout(() => {
      flushPendingMergeViewer();
    }, 400);
  };

  const downloadMergedToDevice = async () => {
    if (!mergedResult) return;
    const res = await exportNoteAsPdf({
      title: mergedResult.title,
      sectionTitle: classData.title,
      content: mergedResult.content,
      accentColor: classAccent,
      mode: 'download',
    });
    if (!res.ok) {
      setNoteActionStatus(res.error || 'Could not save to device.');
      setTimeout(() => setNoteActionStatus(''), 1400);
    }
  };

  const shareMergedNote = async () => {
    if (!mergedResult) return;
    const res = await exportNoteAsPdf({
      title: mergedResult.title,
      sectionTitle: classData.title,
      content: mergedResult.content,
      accentColor: classAccent,
      mode: 'share',
    });
    if (!res.ok) {
      setNoteActionStatus(res.error || 'Could not share note.');
      setTimeout(() => setNoteActionStatus(''), 1400);
    }
  };

  const openNoteModal = (note: SubUnitNote, sectionTitle: string) => {
    setActiveNote({ note, sectionTitle });
    setNoteActionStatus('');
    setIsEditingNote(false);
  };

  const closeActiveNote = () => {
    if (activeNote && isEditingNote) {
      saveEditNote();
    }
    setActiveNote(null);
    setIsEditingNote(false);
  };
  const shareActiveNote = async () => {
    if (!activeNote) return;
    const res = await exportNoteAsPdf({
      title: activeNote.note.title,
      author: activeNote.note.author,
      date: activeNote.note.date,
      sectionTitle: activeNote.sectionTitle,
      content: activeNote.note.content,
      accentColor: classAccent,
      mode: 'share',
    });
    if (!res.ok) {
      setNoteActionStatus(res.error || 'Could not share note.');
      setTimeout(() => setNoteActionStatus(''), 1400);
    }
  };

  const downloadActiveNote = async () => {
    if (!activeNote) return;
    const res = await exportNoteAsPdf({
      title: activeNote.note.title,
      author: activeNote.note.author,
      date: activeNote.note.date,
      sectionTitle: activeNote.sectionTitle,
      content: activeNote.note.content,
      accentColor: classAccent,
      mode: 'download',
    });
    if (!res.ok) {
      setNoteActionStatus(res.error || 'Could not download note.');
      setTimeout(() => setNoteActionStatus(''), 1400);
    }
  };

  const startEditNote = () => {
    if (!activeNote) return;
    setEditNoteTitle(activeNote.note.title);
    setEditNoteContent(activeNote.note.content);
    setIsEditingNote(true);
  };

  const saveEditNote = () => {
    if (!activeNote || !selectedUnit) return;
    const newTitle = editNoteTitle.trim() || activeNote.note.title;
    const newContent = editNoteContent.trim() || activeNote.note.content;
    const editedAt = new Date().toISOString();

    const current = classDataRef.current;
    const updatedUnits = current.units.map((unit) =>
      unit.id === selectedUnit.id
        ? {
            ...unit,
            subUnits: unit.subUnits.map((sub) => ({
              ...sub,
              notes: sub.notes.map((note) =>
                note.id === activeNote.note.id
                  ? { ...note, title: newTitle, content: newContent, updatedAt: editedAt }
                  : note
              ),
            })),
          }
        : unit
    );
    const updatedClass = { ...current, units: updatedUnits };
    classDataRef.current = updatedClass;
    onUpdateClass(updatedClass);
    syncNotesToRegistry(updatedClass);
    const refreshed = updatedUnits.find((u) => u.id === selectedUnit.id);
    if (refreshed) setSelectedUnit(refreshed);

    setActiveNote({
      ...activeNote,
      note: { ...activeNote.note, title: newTitle, content: newContent, updatedAt: editedAt },
    });
    setIsEditingNote(false);
    setNoteActionStatus('Note updated.');
    setTimeout(() => setNoteActionStatus(''), 1400);
  };

  const deleteNote = () => {
    if (!activeNote || !selectedUnit) return;
    const targetNoteId = activeNote.note.id;
    const openUnitId = selectedUnit.id;
    warning();
    Alert.alert(
      'Delete Note',
      `Are you sure you want to delete "${activeNote.note.title}"? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            const current = classDataRef.current;
            const updatedUnits = current.units.map((unit) =>
              unit.id === openUnitId
                ? {
                    ...unit,
                    subUnits: unit.subUnits.map((sub) => ({
                      ...sub,
                      notes: sub.notes.filter((note) => note.id !== targetNoteId),
                    })),
                  }
                : unit
            );
            const updated: ClassData = {
              ...current,
              units: updatedUnits,
              deleted: withDeletedTombstones(current, { notes: [targetNoteId] }),
            };
            classDataRef.current = updated;
            onUpdateClass(updated, { immediate: true });
            syncNotesToRegistry(updated);
            if (selectedUnitRef.current?.id === openUnitId) {
              const refreshed = updatedUnits.find((u) => u.id === openUnitId);
              if (refreshed) setSelectedUnit(refreshed);
            }
            setActiveNote(null);
          },
        },
      ]
    );
  };

  const handleReportActiveNote = () => {
    if (!activeNote) return;
    Alert.alert(
      'Report Note',
      'Select a reason for reporting this note:',
      [
        {
          text: 'Inappropriate Content',
          onPress: () => submitNoteReport('inappropriate_content'),
        },
        {
          text: 'Academic Dishonesty / Cheating',
          onPress: () => submitNoteReport('cheating'),
        },
        {
          text: 'Harassment or Bullying',
          onPress: () => submitNoteReport('harassment'),
        },
        {
          text: 'Other',
          onPress: () => submitNoteReport('other'),
        },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  };

  const submitNoteReport = async (reason: string) => {
    if (!activeNote) return;
    try {
      const { data: authData } = await supabase.auth.getUser();
      const userId = authData?.user?.id;
      if (!userId) {
        Alert.alert('Error', 'Please sign in to report notes.');
        return;
      }
      const { error: reportErr } = await supabase.from('reports').insert({
        reporter_id: userId,
        reason,
        content_type: 'note',
        content_id: String(activeNote.note.id),
        content_text: `${activeNote.note.title}\nBy: ${activeNote.note.author}\n${activeNote.note.content}`,
      });
      if (reportErr) {
        Alert.alert('Report Error', 'Could not submit report. Please try again.');
        return;
      }
      supabase.functions.invoke('send-report-notification', {
        body: {
          table: 'reports',
          reporter_id: userId,
          reason,
          content_type: 'note',
          content_id: String(activeNote.note.id),
          content_text: `${activeNote.note.title}\nBy: ${activeNote.note.author}\n${activeNote.note.content}`,
        },
      }).catch(() => {});

      const reportedNoteId = activeNote.note.id;
      const current = classDataRef.current;
      const updatedUnits = current.units.map((unit) => ({
        ...unit,
        subUnits: unit.subUnits.map((sub) => ({
          ...sub,
          notes: sub.notes.filter((note) => note.id !== reportedNoteId),
        })),
      }));
      const updated: ClassData = {
        ...current,
        units: updatedUnits,
        deleted: withDeletedTombstones(current, { notes: [reportedNoteId] }),
      };
      classDataRef.current = updated;
      onUpdateClass(updated, { immediate: true });
      syncNotesToRegistry(updated);
      if (selectedUnitRef.current) {
        const refreshed = updatedUnits.find((u) => u.id === selectedUnitRef.current?.id);
        if (refreshed) setSelectedUnit(refreshed);
      }
      setActiveNote(null);
      setIsEditingNote(false);
      Alert.alert('Report Submitted', "Reported. You won't see this note again.");
    } catch {
      Alert.alert('Report Error', 'Could not submit report. Please try again.');
    }
  };

  const edgeSwipeEnabled =
    !showAddQuiz &&
    !activeQuiz &&
    !scoreHistoryQuiz &&
    !showAddNoteModal &&
    !showMergeModal &&
    !showMergedViewer &&
    !activeNote &&
    !isScanningNote &&
    !showAPPracticeSetup &&
    !showEditModal &&
    !showUnitEditModal &&
    !showBlockEditModal &&
    !showInviteModal &&
    !showClassmatesModal &&
    !(showScanUnitPicker && !!pendingScanNote) &&
    !showAutoSortCapture &&
    !autoSortProcessing &&
    !autoSortResults &&
    !pickingImage;

  const prevHasUnitRef = useRef(false);
  useLayoutEffect(() => {
    const hasUnit = !!selectedUnit;
    if (hasUnit && !prevHasUnitRef.current) {
      unitScrollY.setValue(0);
      if (reduceMotionRef.current) {
        unitBackX.setValue(0);
      } else {
        unitBackX.setValue(screenWidth);
        Animated.timing(unitBackX, {
          toValue: 0,
          duration: 350,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      }
    } else if (!hasUnit) {
      unitBackX.setValue(screenWidth);
    }
    prevHasUnitRef.current = hasUnit;
  }, [selectedUnit, unitBackX, screenWidth]);

  const renderUnitView = () => {
    if (!selectedUnit) return null;
    const mergeCandidates = (selectedUnit.subUnits.find((sub) => sub.id === activeSubUnitId)?.notes || [])
      .filter((note) => !isAuthorBlocked(note.authorId, effectiveBlockedUserIds));

    return (
      <EdgeSwipeBack
        onBack={() => setSelectedUnit(null)}
        progress={unitBackX}
        enabled={edgeSwipeEnabled}
      >
        <View collapsable={false} style={styles.container}>
        <Animated.ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPadding }]}
          contentInsetAdjustmentBehavior="automatic"
          scrollIndicatorInsets={scrollIndicatorInsets}
          onScroll={Animated.event(
            [{ nativeEvent: { contentOffset: { y: unitScrollY } } }],
            { useNativeDriver: true }
          )}
          scrollEventThrottle={16}
        >
          <View style={[styles.unitHeader, { paddingTop: insets.top + 8 }]}>
            <View style={styles.unitHeaderText}>
              <Text style={styles.unitTitle}>{selectedUnit.title}</Text>
              <Text style={styles.unitMeta}>{classData.title}</Text>
            </View>
          </View>

          <View style={styles.unitOverviewCard}>
            <Text style={styles.unitOverviewTitle}>Unit Progress</Text>
            <View style={styles.progressRow}>
              <Text style={[styles.progressValue, { color: classAccent }]}>{Math.round(selectedUnitProgress * 100)}%</Text>
              <Text style={styles.progressSub}>
                {selectedUnitCompletedSections}/{selectedUnitTotalSections} sections complete
              </Text>
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round(selectedUnitProgress * 100)}%`, backgroundColor: classAccent }]} />
            </View>

            <View style={styles.unitStatsRow}>
              <View style={styles.unitStatCard}>
                <Ionicons name="document-text" size={16} color={classAccent} />
                <Text style={styles.unitStatValue}>{selectedUnit.subUnits.reduce((a, s) => a + s.notes.length, 0)}</Text>
                <Text style={styles.unitStatLabel}>Notes</Text>
              </View>
              <View style={styles.unitStatCard}>
                <Ionicons name="people" size={16} color={classAccent} />
                <Text style={styles.unitStatValue}>{selectedUnit.collaborators}</Text>
                <Text style={styles.unitStatLabel}>Collaborators</Text>
              </View>
              <View style={styles.unitStatCard}>
                <Ionicons name="calendar" size={16} color={classAccent} />
                <Text style={styles.unitStatValue}>{selectedUnit.daysLeft}</Text>
                <Text style={styles.unitStatLabel}>Days Left</Text>
              </View>
            </View>
          </View>

          <View style={styles.sectionHeaderStack}>
            <Text style={styles.sectionTitle}>Sections</Text>
            <Text style={styles.sectionSub}>Track completion and upload notes from files or scans.</Text>
          </View>



          <View style={styles.flightPath}>
            {selectedUnit.subUnits.map((subUnit, idx) => {
              const key = `${classData.id}-${selectedUnit.id}-${subUnit.id}`;
              const done = !!unitProgress[key];
              const isLast = idx === selectedUnit.subUnits.length - 1;
              const visibleNotes = subUnit.notes.filter((note) => !isAuthorBlocked(note.authorId, effectiveBlockedUserIds));
              const quizzes = (subUnit.quizzes || []).filter((quiz) => !isAuthorBlocked(quiz.authorId, effectiveBlockedUserIds));
              return (
                <View key={subUnit.id} style={styles.flightNode}>
                  {/* Dashed connector */}
                  {idx > 0 && (
                    <View style={styles.flightLineContainer}>
                      {[0, 1, 2, 3, 4].map((d) => (
                        <View key={d} style={[styles.flightDash, { backgroundColor: done ? classAccent : '#E0D0C8' }]} />
                      ))}
                    </View>
                  )}

                  {/* Waypoint */}
                  <AnimatedPressable
                    style={[
                      styles.flightWaypoint,
                      done && { backgroundColor: classAccent, borderColor: classAccent },
                    ]}
                    onPress={() => {
                      const willBeChecked = !done;
                      setUnitProgress((prev) => ({ ...prev, [key]: willBeChecked }));
                      if (willBeChecked) {
                        flyPlane();
                        setCheckRippleKey(key);
                        checkRippleScale.setValue(0.5);
                        checkRippleOpacity.setValue(0.5);
                        Animated.parallel([
                          Animated.timing(checkRippleScale, { toValue: 3, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
                          Animated.timing(checkRippleOpacity, { toValue: 0, duration: 500, useNativeDriver: true }),
                        ]).start(() => setCheckRippleKey(null));
                      }
                    }}
                    scaleDown={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={done ? `Unit ${idx + 1} complete` : `Mark unit ${idx + 1} complete`}
                  >
                    {done ? (
                      <Ionicons name="checkmark" size={18} color="white" />
                    ) : (
                      <Text style={styles.flightWaypointNum}>{idx + 1}</Text>
                    )}
                  </AnimatedPressable>

                  {/* Section info card */}
                  <View style={styles.flightInfo}>
                    <TouchableOpacity
                      style={styles.flightInfoTop}
                      onPress={() => {
                        setCollapsedSections((prev) => {
                          const next = new Set(prev);
                          if (next.has(subUnit.id)) next.delete(subUnit.id);
                          else next.add(subUnit.id);
                          return next;
                        });
                      }}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.flightInfoTitle}>{subUnit.title}</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Text style={[styles.flightInfoMeta, { marginTop: 0 }]}>
                          {visibleNotes.length} note{visibleNotes.length !== 1 ? 's' : ''}{quizzes.length > 0 ? ` • ${quizzes.length} quiz${quizzes.length !== 1 ? 'zes' : ''}` : ''}
                        </Text>
                        <Ionicons
                          name={collapsedSections.has(subUnit.id) ? 'chevron-down' : 'chevron-up'}
                          size={14}
                          color={colors.textTertiary}
                        />
                      </View>
                    </TouchableOpacity>

                    {!collapsedSections.has(subUnit.id) && (
                      <>
                        {/* Action buttons */}
                        <View style={[styles.subUnitActionsRow, { marginTop: 8 }]}>
                          <TouchableOpacity style={[styles.subUnitAction, { backgroundColor: `${classAccent}12` }]} onPress={() => openAddNoteModal(subUnit.id)}>
                            <Ionicons name="add" size={14} color={classAccent} />
                            <Text style={[styles.subUnitActionText, { color: classAccent }]}>Note</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.subUnitAction, { backgroundColor: `${classAccent}12` }, visibleNotes.length < 2 && styles.subUnitActionDisabled]}
                            onPress={() => openMergeNotesModal(subUnit.id)}
                            disabled={visibleNotes.length < 2}
                          >
                            <Ionicons name="git-merge" size={14} color={visibleNotes.length < 2 ? colors.textTertiary : classAccent} />
                            <Text style={[styles.subUnitActionText, { color: classAccent }, visibleNotes.length < 2 && styles.subUnitActionTextDisabled]}>Merge</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.subUnitAction, { backgroundColor: `${classAccent}12` }]}
                            onPress={() => { setActiveSubUnitId(subUnit.id); setQuizTitle(''); setShowAddQuiz(true); }}
                          >
                            <Ionicons name="school" size={14} color={classAccent} />
                            <Text style={[styles.subUnitActionText, { color: classAccent }]}>Quiz</Text>
                          </TouchableOpacity>
                        </View>

                        {/* Notes list */}
                        {visibleNotes.length > 0 && (
                          <View style={[styles.notesList, { marginTop: 8 }]}>
                            {visibleNotes.map((note) => (
                              <TouchableOpacity key={note.id} style={styles.noteCard} onPress={() => openNoteModal(note, subUnit.title)}>
                                <View style={styles.noteTopRow}>
                                  <Text style={styles.noteTitle}>{note.title}</Text>
                                  <Text style={[styles.noteAuthorPill, { color: classAccent, backgroundColor: `${classAccent}12` }]}>{note.author}</Text>
                                </View>
                                <Text style={styles.noteMeta}>{note.date}</Text>
                                <Text style={styles.noteContent} numberOfLines={2}>{noteToPreviewSnippet(note.content, note.title)}</Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        )}

                        {/* Quizzes */}
                        {quizzes.length > 0 && (
                          <View style={{ marginTop: 8 }}>
                            {quizzes.map((quiz) => {
                              const isGenerating = quiz.status === 'generating';
                              const isGrading = quiz.status === 'grading';
                              const isGraded = quiz.status === 'graded';
                              const isReady = !quiz.status || quiz.status === 'ready';
                              return (
                                <TouchableOpacity
                                  key={quiz.id}
                                  style={[styles.quizRow, (isGenerating || isGrading) && styles.quizRowPending]}
                                  activeOpacity={isGraded && (quiz.scoreHistory?.length || 0) > 0 ? 0.72 : 1}
                                  onPress={() => isGraded ? openLatestQuizAttempt(quiz, subUnit.id) : undefined}
                                  disabled={isGenerating || isGrading}
                                >
                                  <View style={styles.quizIconSlot}>
                                    {isGrading ? (
                                      <ActivityIndicator size="small" color={classAccent} />
                                    ) : isGenerating ? (
                                      <Ionicons name="school" size={14} color={colors.textTertiary} />
                                    ) : (
                                      <Ionicons name="school" size={14} color={classAccent} />
                                    )}
                                  </View>
                                  <View style={styles.quizBody}>
                                    <View style={styles.quizTextBlock}>
                                      {isGenerating ? (
                                        <AIRotatingStepRow
                                          steps={[
                                            'Reading your notes',
                                            'Picking key ideas',
                                            `Writing ${quiz.questions} questions`,
                                            'Checking answers',
                                          ]}
                                          color={classAccent}
                                          finished={finishingQuizIds.includes(quiz.id)}
                                        />
                                      ) : (
                                        <>
                                          <Text style={[styles.quizTitle, isGrading && { color: colors.textTertiary }]}>
                                            {isGrading ? 'Grading…' : quiz.title}
                                          </Text>
                                          <Text style={styles.quizMeta}>{quiz.questions} questions • {quiz.date}</Text>
                                        </>
                                      )}
                                    </View>
                                    {isGenerating || isGrading ? null : isGraded ? (
                                      <View style={styles.quizActions}>
                                        {quiz.score !== undefined && (
                                          <View style={[styles.quizScorePill, { backgroundColor: quiz.score >= 80 ? '#D1FAE5' : '#FEF3C7' }]}>
                                            <Text maxFontSizeMultiplier={1.4} style={[styles.quizScoreText, { color: quiz.score >= 80 ? '#047857' : '#92400E' }]}>{quiz.score}%</Text>
                                          </View>
                                        )}
                                        {quiz.score === undefined && (
                                          <View style={[styles.quizScorePill, { backgroundColor: '#EDE9FE' }]}>
                                            <Text maxFontSizeMultiplier={1.4} style={[styles.quizScoreText, { color: '#7c3aed' }]}>Awaiting AI</Text>
                                          </View>
                                        )}
                                        {(quiz.scoreHistory?.length || 0) > 0 && (
                                          <TouchableOpacity
                                            style={[styles.quizTakeBtn, { backgroundColor: '#F3ECE6' }]}
                                            onPress={() => openLatestQuizAttempt(quiz, subUnit.id)}
                                            hitSlop={6}
                                          >
                                            <Text maxFontSizeMultiplier={1.4} style={[styles.quizTakeBtnText, { color: colors.textPrimary }]}>Review</Text>
                                          </TouchableOpacity>
                                        )}
                                        <TouchableOpacity style={styles.quizTakeBtn} onPress={() => startQuiz(subUnit.id, quiz)} hitSlop={6}>
                                          <Text maxFontSizeMultiplier={1.4} style={styles.quizTakeBtnText}>Retake</Text>
                                        </TouchableOpacity>
                                        {(quiz.scoreHistory?.length || 0) > 1 && (
                                          <TouchableOpacity
                                            onPress={() => openScoreHistory(quiz, subUnit.id)}
                                            hitSlop={14}
                                            style={styles.quizIconAction}
                                            accessibilityRole="button"
                                            accessibilityLabel="Score history"
                                          >
                                            <Ionicons name="stats-chart" size={15} color={colors.textSecondary} />
                                          </TouchableOpacity>
                                        )}
                                        <TouchableOpacity
                                          onPress={() => deleteQuiz(subUnit.id, quiz.id)}
                                          hitSlop={14}
                                          style={styles.quizIconAction}
                                          accessibilityRole="button"
                                          accessibilityLabel="Delete quiz"
                                        >
                                          <Ionicons name="trash-outline" size={15} color={colors.textTertiary} />
                                        </TouchableOpacity>
                                      </View>
                                    ) : isReady ? (
                                      <View style={styles.quizActions}>
                                        <TouchableOpacity style={styles.quizTakeBtn} onPress={() => startQuiz(subUnit.id, quiz)} hitSlop={6}>
                                          <Text maxFontSizeMultiplier={1.4} style={styles.quizTakeBtnText}>Take</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                          onPress={() => openEditQuiz(quiz, subUnit.id)}
                                          hitSlop={14}
                                          style={styles.quizIconAction}
                                          accessibilityRole="button"
                                          accessibilityLabel="Edit quiz"
                                        >
                                          <Ionicons name="pencil" size={15} color={colors.textTertiary} />
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                          onPress={() => deleteQuiz(subUnit.id, quiz.id)}
                                          hitSlop={14}
                                          style={styles.quizIconAction}
                                          accessibilityRole="button"
                                          accessibilityLabel="Delete quiz"
                                        >
                                          <Ionicons name="trash-outline" size={15} color={colors.textTertiary} />
                                        </TouchableOpacity>
                                      </View>
                                    ) : null}
                                  </View>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        )}
                      </>
                    )}
                  </View>
                </View>
              );
            })}

            {/* Test checkpoint at end */}
            <View style={styles.flightNode}>
              <View style={styles.flightLineContainer}>
                {[0, 1, 2].map((d) => (
                  <View key={d} style={[styles.flightDash, { backgroundColor: '#E0D0C8' }]} />
                ))}
              </View>
              <View style={[styles.flightWaypoint, styles.flightFlagNode, { backgroundColor: classAccent, borderColor: classAccent }]}>
                <Ionicons name="checkmark-done" size={18} color="white" />
              </View>
              <View style={styles.flightInfo}>
                <Text style={[styles.flightInfoTitle, { color: classAccent }]}>Unit Test ✅</Text>
                <Text style={styles.flightInfoMeta}>Complete all sections to ace the test!</Text>
              </View>
            </View>
          </View>


        </Animated.ScrollView>
        <StatusBar style="dark" />

        {/* Add / Edit Quiz Modal */}
        <Modal
          visible={showAddQuiz}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => { setShowAddQuiz(false); setEditingQuizId(null); setEditingQuizSubUnitId(null); }}
        >
          <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
            <SheetHeader
              title={editingQuizId ? 'Edit Quiz' : 'Generate Quiz'}
              onCancel={() => { setShowAddQuiz(false); setEditingQuizId(null); setEditingQuizSubUnitId(null); }}
              actionLabel={editingQuizId ? 'Save' : 'Generate'}
              onAction={editingQuizId ? saveQuizEdit : addQuiz}
            />
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              automaticallyAdjustKeyboardInsets
            >
              <Text style={styles.sosSubtitle}>
                {editingQuizId
                  ? 'Update the quiz details below.'
                  : 'AI will generate multiple-choice questions from your notes in this section.'}
              </Text>

              {editingQuizId ? (
                <>
                  <Text style={[styles.modalLabel, { marginTop: 14 }]}>Quiz Title</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Quiz title"
                    placeholderTextColor={colors.textTertiary}
                    value={quizTitle}
                    onChangeText={setQuizTitle}
                  />
                  <Text style={[styles.modalLabel, { marginTop: 14 }]}>Number of Questions</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Number of questions"
                    placeholderTextColor={colors.textTertiary}
                    value={quizQuestionCount}
                    onChangeText={setQuizQuestionCount}
                    keyboardType="numeric"
                  />
                </>
              ) : (
                <>
                  <Text style={[styles.modalLabel, { marginTop: 14, marginBottom: 8 }]}>Number of Questions</Text>
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    {['3', '5', '8', '10'].map((n) => (
                      <TouchableOpacity
                        key={n}
                        style={[
                          styles.quizCountChip,
                          quizQuestionCount === n && { backgroundColor: classAccent, borderColor: classAccent },
                        ]}
                        onPress={() => { select(); setQuizQuestionCount(n); }}
                      >
                        <Text style={[styles.quizCountChipText, quizQuestionCount === n && { color: 'white' }]}>{n}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              )}

              <TouchableOpacity
                style={[styles.modalSaveBtn, { backgroundColor: classAccent, marginTop: 20 }]}
                onPress={editingQuizId ? saveQuizEdit : addQuiz}
              >
                <Ionicons name={editingQuizId ? 'checkmark' : 'sparkles'} size={16} color="white" />
                <Text style={styles.modalSaveBtnText}>  {editingQuizId ? 'Save Changes' : 'Generate with AI'}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </Modal>

        {/* Quiz-Taking Modal */}
        <Modal visible={!!activeQuiz} transparent animationType="slide" onRequestClose={closeQuizModal}>
          <View style={styles.quizModalBackdrop}>
            <View style={styles.quizModalCard}>
              {activeQuiz?.questionData && (() => {
                const questions = activeQuiz.questionData!;
                const currentQuestion = questions[quizCurrentQ];
                const totalQ = questions.length;
                const isLast = quizCurrentQ === totalQ - 1;
                const allAnswered = quizAnswers.every((a) => a !== null);

                if (quizSubmitted && quizScore !== null) {
                  // Results view
                  const correct = questions.filter((q, i) => quizAnswers[i] === q.correctIndex).length;
                  return (
                    <View style={{ flex: 1 }}>
                      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
                        {/* Score Header */}
                        <View style={styles.quizResultHeader}>
                          <TouchableOpacity
                            style={styles.quizResultCloseBtn}
                            onPress={closeQuizModal}
                            accessibilityRole="button"
                            accessibilityLabel="Close quiz review"
                          >
                            <Ionicons name="close" size={20} color={colors.textPrimary} />
                          </TouchableOpacity>
                          <Text style={styles.quizResultScore}>{quizScore}%</Text>
                          <Text style={styles.quizResultSub}>{correct}/{totalQ} correct</Text>
                          <Text style={[styles.quizResultLabel, { color: quizScore >= 70 ? '#059669' : '#d97706' }]}>
                            {quizScore >= 90 ? 'Outstanding!' : quizScore >= 70 ? 'Great job!' : quizScore >= 50 ? 'Good effort!' : 'Keep studying!'}
                          </Text>
                        </View>

                        {/* AI Study Advice */}
                        <View style={[styles.quizAdviceCard, { borderColor: `${classAccent}30` }]}>
                          <View style={styles.quizAdviceHeader}>
                            <Ionicons name="sparkles" size={15} color={classAccent} />
                            <Text style={[styles.quizAdviceTitle, { color: classAccent }]}>Study Tip</Text>
                          </View>
                          {quizAdviceLoading ? (
                            <View style={styles.quizAdviceLoadingRow}>
                              <ActivityIndicator size="small" color={classAccent} />
                              <Text style={styles.quizAdviceLoadingText}>Analyzing your results...</Text>
                            </View>
                          ) : (
                            <Text style={styles.quizAdviceText}>{quizAdvice || 'Review the concepts you missed and try again!'}</Text>
                          )}
                        </View>

                        {/* Section Label */}
                        <View style={styles.quizResultSectionRow}>
                          <Ionicons name="list" size={16} color={colors.textSecondary} />
                          <Text style={styles.quizResultSectionLabel}>Review Answers</Text>
                        </View>

                        {/* Review each question */}
                        {questions.map((q, qi) => {
                          const userAnswer = quizAnswers[qi];
                          const isCorrect = userAnswer === q.correctIndex;
                          const explanationKey = `${activeQuiz.id}-${qi}-${userAnswer ?? 'none'}`;
                          const explanation = answerExplanations[explanationKey];
                          const explanationLoading = explanationLoadingKey === explanationKey;
                          return (
                            <View key={qi} style={[styles.quizReviewCard, { borderColor: isCorrect ? '#D1FAE5' : '#FEE2E2' }]}>
                              <View style={[styles.quizReviewAccent, { backgroundColor: isCorrect ? '#059669' : '#dc2626' }]} />
                              <View style={styles.quizReviewContent}>
                                <View style={styles.quizReviewHeader}>
                                  <View style={[styles.quizReviewBadge, { backgroundColor: isCorrect ? '#D1FAE5' : '#FEE2E2' }]}>
                                    <Ionicons name={isCorrect ? 'checkmark-circle' : 'close-circle'} size={16} color={isCorrect ? '#059669' : '#dc2626'} />
                                    <Text style={[styles.quizReviewBadgeText, { color: isCorrect ? '#059669' : '#dc2626' }]}>
                                      {isCorrect ? 'Correct' : 'Incorrect'}
                                    </Text>
                                  </View>
                                  <Text style={styles.quizReviewQNum}>Question {qi + 1}</Text>
                                </View>
                                <Text style={styles.quizReviewQ}>{q.question}</Text>
                                <View style={styles.quizReviewOptsContainer}>
                                  {q.options.map((opt, oi) => {
                                    const isUserPick = userAnswer === oi;
                                    const isCorrectOpt = q.correctIndex === oi;
                                    const isNeutral = !isUserPick && !isCorrectOpt;
                                    return (
                                      <View key={oi} style={[
                                        styles.quizReviewOpt,
                                        isCorrectOpt && { backgroundColor: '#ECFDF5', borderColor: '#059669' },
                                        isUserPick && !isCorrectOpt && { backgroundColor: '#FEF2F2', borderColor: '#dc2626' },
                                        isNeutral && { opacity: 0.6 },
                                      ]}>
                                        <View style={[
                                          styles.quizReviewLetterCircle,
                                          isCorrectOpt && { backgroundColor: '#059669' },
                                          isUserPick && !isCorrectOpt && { backgroundColor: '#dc2626' },
                                        ]}>
                                          <Text style={[
                                            styles.quizReviewOptLetter,
                                            (isCorrectOpt || (isUserPick && !isCorrectOpt)) && { color: 'white' },
                                          ]}>
                                            {['A', 'B', 'C', 'D'][oi]}
                                          </Text>
                                        </View>
                                        <Text style={[
                                          styles.quizReviewOptText,
                                          isCorrectOpt && { color: '#065F46', fontFamily: fonts.semiBold },
                                          isUserPick && !isCorrectOpt && { color: '#991B1B' },
                                        ]}>
                                          {opt}
                                        </Text>
                                        {isCorrectOpt && <Ionicons name="checkmark-circle" size={16} color="#059669" />}
                                        {isUserPick && !isCorrectOpt && <Ionicons name="close-circle" size={16} color="#dc2626" />}
                                        {isUserPick && isCorrectOpt && (
                                          <View style={styles.quizReviewYourAnswer}>
                                            <Text style={styles.quizReviewYourAnswerText}>Your answer</Text>
                                          </View>
                                        )}
                                      </View>
                                    );
                                  })}
                                </View>
                                {explanation ? (
                                  <View style={[styles.quizExplanationBox, { backgroundColor: `${classAccent}08`, borderColor: `${classAccent}25` }]}>
                                    <Ionicons name="sparkles" size={15} color={classAccent} />
                                    <Text style={[styles.quizExplanationText, { color: classAccent }]}>{explanation}</Text>
                                  </View>
                                ) : (
                                  <TouchableOpacity
                                    style={[styles.quizExplainBtn, { backgroundColor: `${classAccent}10`, borderColor: `${classAccent}30` }]}
                                    onPress={() => explainQuizQuestion(q, userAnswer, explanationKey)}
                                    disabled={!!explanationLoadingKey}
                                  >
                                    {explanationLoading ? (
                                      <ActivityIndicator size="small" color={classAccent} />
                                    ) : (
                                      <Ionicons name="sparkles-outline" size={14} color={classAccent} />
                                    )}
                                    <Text style={[styles.quizExplainBtnText, { color: classAccent }]}>
                                      {explanationLoading ? 'Explaining...' : 'Explain answer'}
                                    </Text>
                                  </TouchableOpacity>
                                )}
                              </View>
                            </View>
                          );
                        })}
                      </ScrollView>

                      {/* Sticky Bottom Action Bar */}
                      <View style={styles.quizResultActionBar}>
                        <TouchableOpacity style={styles.quizResultDoneBtn} onPress={closeQuizModal}>
                          <Ionicons name="checkmark" size={18} color={colors.textPrimary} />
                          <Text style={styles.quizResultDoneBtnText}>Done</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[styles.quizResultRetakeBtn, { backgroundColor: classAccent }]} onPress={retakeQuiz}>
                          <Ionicons name="refresh" size={18} color="white" />
                          <Text style={styles.quizResultRetakeBtnText}>Retake Quiz</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                }

                // Question view
                return (
                  <>
                    <View style={styles.quizTopBar}>
                      <TouchableOpacity onPress={closeQuizModal}>
                        <Ionicons name="close" size={24} color={colors.textPrimary} />
                      </TouchableOpacity>
                      <Text style={styles.quizTopTitle}>{activeQuiz.title}</Text>
                      <Text style={styles.quizTopProgress}>{quizCurrentQ + 1}/{totalQ}</Text>
                    </View>

                    {/* Progress bar */}
                    <View style={styles.quizProgressBar}>
                      <View style={[styles.quizProgressFill, { width: `${((quizCurrentQ + 1) / totalQ) * 100}%`, backgroundColor: classAccent }]} />
                    </View>

                    <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
                      <Text style={styles.quizQuestionText}>{currentQuestion.question}</Text>

                      <View style={styles.quizOptionsContainer}>
                        {currentQuestion.options.map((option, oi) => {
                          const isSelected = quizAnswers[quizCurrentQ] === oi;
                          const isEliminated = (quizEliminated[quizCurrentQ] || []).includes(oi);
                          return (
                            <TouchableOpacity
                              key={oi}
                              style={[
                                styles.quizOptionBtn,
                                isSelected && { backgroundColor: `${classAccent}15`, borderColor: classAccent, borderWidth: 2 },
                                isEliminated && styles.quizOptionEliminated,
                              ]}
                              onPress={() => selectQuizAnswer(quizCurrentQ, oi)}
                            >
                              <View style={[styles.quizOptionLetter, isSelected && { backgroundColor: classAccent }, isEliminated && styles.quizOptionLetterEliminated]}>
                                <Text style={[styles.quizOptionLetterText, isSelected && { color: 'white' }, isEliminated && styles.quizOptionTextEliminated]}>
                                  {['A', 'B', 'C', 'D'][oi]}
                                </Text>
                              </View>
                              <Text style={[styles.quizOptionText, isSelected && { color: classAccent, fontFamily: fonts.semiBold }, isEliminated && styles.quizOptionTextEliminated]}>
                                {option}
                              </Text>
                              <TouchableOpacity
                                style={[styles.quizEliminateBtn, isEliminated && styles.quizEliminateBtnActive]}
                                onPress={() => toggleEliminatedAnswer(quizCurrentQ, oi)}
                                hitSlop={8}
                                accessibilityRole="button"
                                accessibilityLabel={isEliminated ? `Restore answer ${['A', 'B', 'C', 'D'][oi]}` : `Cross out answer ${['A', 'B', 'C', 'D'][oi]}`}
                              >
                                <Ionicons
                                  name={isEliminated ? 'close-circle' : 'close-circle-outline'}
                                  size={18}
                                  color={isEliminated ? '#B45309' : colors.textTertiary}
                                />
                              </TouchableOpacity>
                            </TouchableOpacity>
                          );
                        })}
                      </View>

                      {/* Hint button */}
                      {(() => {
                        const hintText = currentQuestion.hint || dynamicHints[quizCurrentQ];
                        const isRevealed = quizHintsShown.has(quizCurrentQ);
                        if (isRevealed && hintText) {
                          return (
                            <View style={{
                              marginTop: 12, padding: 14, borderRadius: 14,
                              backgroundColor: '#FFF7ED', borderWidth: 1, borderColor: '#FDBA74',
                              flexDirection: 'row', alignItems: 'flex-start', gap: 10,
                            }}>
                              <Ionicons name="bulb" size={18} color="#F59E0B" style={{ marginTop: 1 }} />
                              <Text style={{ flex: 1, fontSize: 13, fontFamily: fonts.regular, color: '#92400E', lineHeight: 19 }}>
                                {hintText}
                              </Text>
                            </View>
                          );
                        }
                        return (
                          <TouchableOpacity
                            style={{
                              marginTop: 12, alignSelf: 'center',
                              flexDirection: 'row', alignItems: 'center', gap: 6,
                              paddingVertical: 8, paddingHorizontal: 16,
                              borderRadius: 20, backgroundColor: '#FFF7ED',
                              borderWidth: 1, borderColor: '#FDE68A',
                              opacity: hintLoading ? 0.6 : 1,
                            }}
                            disabled={hintLoading}
                            onPress={async () => {
                              if (currentQuestion.hint) {
                                // Pre-generated hint exists, just reveal
                                setQuizHintsShown(prev => { const n = new Set(prev); n.add(quizCurrentQ); return n; });
                              } else {
                                if (requireAIConsent) {
                                  const ok = await requireAIConsent('Quiz Hint');
                                  if (!ok) return;
                                }
                                // Generate hint on-the-fly
                                setHintLoading(true);
                                const hint = await generateQuizHint(currentQuestion.question, [...currentQuestion.options]);
                                setDynamicHints(prev => ({ ...prev, [quizCurrentQ]: hint }));
                                setQuizHintsShown(prev => { const n = new Set(prev); n.add(quizCurrentQ); return n; });
                                setHintLoading(false);
                              }
                            }}
                          >
                            <Ionicons name={hintLoading ? 'hourglass-outline' : 'bulb-outline'} size={16} color="#F59E0B" />
                            <Text style={{ fontSize: 13, fontFamily: fonts.medium, color: '#B45309' }}>
                              {hintLoading ? 'Generating hint…' : 'Need a hint?'}
                            </Text>
                          </TouchableOpacity>
                        );
                      })()}
                    </ScrollView>

                    <View style={styles.quizNavRow}>
                      {quizCurrentQ > 0 && (
                        <TouchableOpacity style={[styles.quizNavBtn, { backgroundColor: '#F0E0D0' }]} onPress={() => setQuizCurrentQ((q) => q - 1)}>
                          <Ionicons name="arrow-back" size={16} color={colors.textPrimary} />
                          <Text style={[styles.quizNavBtnText, { color: colors.textPrimary }]}>Back</Text>
                        </TouchableOpacity>
                      )}
                      <View style={{ flex: 1 }} />
                      {isLast ? (
                        <TouchableOpacity
                          style={[styles.quizNavBtn, { backgroundColor: allAnswered ? classAccent : '#D8C8B8' }]}
                          onPress={submitQuiz}
                          disabled={!allAnswered}
                        >
                          <Ionicons name="checkmark-circle" size={16} color="white" />
                          <Text style={styles.quizNavBtnText}>Submit</Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={[styles.quizNavBtn, { backgroundColor: quizAnswers[quizCurrentQ] !== null ? classAccent : '#D8C8B8' }]}
                          onPress={() => setQuizCurrentQ((q) => q + 1)}
                          disabled={quizAnswers[quizCurrentQ] === null}
                        >
                          <Text style={styles.quizNavBtnText}>Next</Text>
                          <Ionicons name="arrow-forward" size={16} color="white" />
                        </TouchableOpacity>
                      )}
                    </View>
                  </>
                );
              })()}
            </View>
          </View>
        </Modal>

        {/* Score History Modal */}
        <Modal
          visible={!!scoreHistoryQuiz}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => { setScoreHistoryQuiz(null); setScoreHistorySubUnitId(null); }}
        >
          <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
            <SheetHeader
              title="Quiz Scores"
              cancelLabel="Done"
              onCancel={() => { setScoreHistoryQuiz(null); setScoreHistorySubUnitId(null); }}
            />
            {scoreHistoryQuiz && (
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.viewerTitle}>{scoreHistoryQuiz.title}</Text>
                <View style={styles.viewerMetaRow}>
                  <Ionicons name="school" size={12} color={colors.textTertiary} />
                  <Text style={styles.viewerMeta}>
                    {scoreHistoryQuiz.questions} questions • {(scoreHistoryQuiz.scoreHistory || []).length} total attempt{(scoreHistoryQuiz.scoreHistory || []).length !== 1 ? 's' : ''}
                  </Text>
                </View>

                <View style={{ marginTop: 14 }}>
                  {(() => {
                    const history = scoreHistoryQuiz.scoreHistory || [];
                    const grouped = new Map<string, QuizAttempt[]>();
                    for (const attempt of history) {
                      const key = attempt.userId;
                      if (!grouped.has(key)) grouped.set(key, []);
                      grouped.get(key)!.push(attempt);
                    }
                    const entries = Array.from(grouped.entries()).sort((a, b) => {
                      const bestA = Math.max(...a[1].map((x) => x.score));
                      const bestB = Math.max(...b[1].map((x) => x.score));
                      return bestB - bestA;
                    });

                    if (entries.length === 0) {
                      return (
                        <View style={{ alignItems: 'center', paddingVertical: 24 }}>
                          <Ionicons name="school-outline" size={32} color={colors.textTertiary} />
                          <Text style={{ fontFamily: fonts.medium, color: colors.textSecondary, marginTop: 8 }}>No attempts yet</Text>
                        </View>
                      );
                    }

                    return entries.map(([userId, attempts], groupIdx) => {
                      const best = Math.max(...attempts.map((a) => a.score));
                      const personName = attempts[0].userName;
                      return (
                        <View key={userId} style={{ marginBottom: groupIdx < entries.length - 1 ? 16 : 0 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                            <View style={{
                              width: 28, height: 28, borderRadius: 14,
                              backgroundColor: `${classAccent}20`, alignItems: 'center', justifyContent: 'center',
                            }}>
                              <Ionicons name="person" size={14} color={classAccent} />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={{ fontFamily: fonts.semiBold, fontSize: 14, color: colors.textPrimary }}>{personName}</Text>
                              <Text style={{ fontFamily: fonts.regular, fontSize: 11, color: colors.textTertiary }}>
                                {attempts.length} attempt{attempts.length !== 1 ? 's' : ''} • Best: {best}%
                              </Text>
                            </View>
                            <View style={[styles.quizScorePill, { backgroundColor: best >= 80 ? '#D1FAE5' : best >= 50 ? '#FEF3C7' : '#FEE2E2' }]}>
                              <Text maxFontSizeMultiplier={1.4} style={[styles.quizScoreText, { color: best >= 80 ? '#047857' : best >= 50 ? '#92400E' : '#dc2626' }]}>{best}%</Text>
                            </View>
                          </View>
                          {attempts.map((attempt, ai) => {
                            const prev = ai > 0 ? attempts[ai - 1].score : null;
                            const diff = prev !== null ? attempt.score - prev : 0;
                            return (
                              <TouchableOpacity key={ai} style={{
                                flexDirection: 'row', alignItems: 'center', gap: 8,
                                paddingLeft: 36, paddingVertical: 4,
                              }} onPress={() => scoreHistoryQuiz && openQuizAttemptReview(scoreHistoryQuiz, attempt, scoreHistorySubUnitId)}>
                                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textTertiary, width: 60 }}>
                                  #{ai + 1} • {attempt.date}
                                </Text>
                                <View style={{
                                  flex: 1, height: 6, borderRadius: 3,
                                  backgroundColor: '#F0E0D0',
                                }}>
                                  <View style={{
                                    width: `${attempt.score}%`, height: 6, borderRadius: 3,
                                    backgroundColor: attempt.score >= 80 ? '#047857' : attempt.score >= 50 ? '#92400E' : '#dc2626',
                                  }} />
                                </View>
                                <Text style={{
                                  fontFamily: fonts.semiBold, fontSize: 12, width: 36, textAlign: 'right',
                                  color: attempt.score >= 80 ? '#047857' : attempt.score >= 50 ? '#92400E' : '#dc2626',
                                }}>{attempt.score}%</Text>
                                {diff > 0 && <Text style={{ fontFamily: fonts.medium, fontSize: 11, color: '#059669' }}>↑{diff}</Text>}
                                {diff < 0 && <Text style={{ fontFamily: fonts.medium, fontSize: 11, color: '#dc2626' }}>↓{Math.abs(diff)}</Text>}
                                {diff === 0 && ai > 0 && <Text style={{ fontFamily: fonts.medium, fontSize: 11, color: colors.textTertiary }}>—</Text>}
                              </TouchableOpacity>
                            );
                          })}
                          {groupIdx < entries.length - 1 && (
                            <View style={{ height: 1, backgroundColor: '#F0E0D0', marginTop: 12 }} />
                          )}
                        </View>
                      );
                    });
                  })()}
                </View>
              </ScrollView>
            )}
          </View>
        </Modal>

        <Modal
          visible={showAddNoteModal}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => { setShowAddNoteModal(false); setScannedNotePages([]); }}
        >
          <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
            <SheetHeader
              title="Add Note"
              onCancel={() => { setShowAddNoteModal(false); setScannedNotePages([]); }}
              actionLabel={
                noteStep === 2 && scannedNotePages.length > 0
                  ? 'Analyze'
                  : noteStep === 3
                    ? 'Add'
                    : undefined
              }
              onAction={
                noteStep === 2 && scannedNotePages.length > 0
                  ? finalizeNotePages
                  : noteStep === 3
                    ? saveSectionNote
                    : undefined
              }
            />
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              automaticallyAdjustKeyboardInsets
            >

              {/* Step indicators */}
              <View style={styles.wizardSteps}>
                {(scannedNotePages.length > 0 ? [
                  { num: 1, label: 'Source' },
                  { num: 2, label: 'Pages' },
                ] : [
                  { num: 1, label: 'Source' },
                  { num: 3, label: 'Details' },
                ]).map((stepInfo, idx, arr) => (
                  <View key={stepInfo.num} style={styles.wizardStepRow}>
                    <View style={[
                      styles.wizardStepDot,
                      noteStep >= stepInfo.num && { backgroundColor: classAccent, borderColor: classAccent },
                    ]}>
                      {noteStep > stepInfo.num ? (
                        <Ionicons name="checkmark" size={12} color="white" />
                      ) : (
                        <Text style={[styles.wizardStepNum, noteStep >= stepInfo.num && { color: 'white' }]}>{idx + 1}</Text>
                      )}
                    </View>
                    <Text style={[styles.wizardStepLabel, noteStep >= stepInfo.num && { color: classAccent }]}>
                      {stepInfo.label}
                    </Text>
                    {idx < arr.length - 1 && <View style={[styles.wizardStepLine, noteStep > stepInfo.num && { backgroundColor: classAccent }]} />}
                  </View>
                ))}
              </View>

              {/* Step 1: Choose Source */}
              {noteStep === 1 && (
                <View>
                  <Text style={styles.wizardStepTitle}>How do you want to add your note?</Text>

                  <TouchableOpacity
                    style={[styles.sourceActionCard, { borderColor: `${classAccent}40` }]}
                    onPress={scanNoteWithCamera}
                  >
                    <View style={[styles.sourceActionIcon, { backgroundColor: `${classAccent}12` }]}>
                      <Ionicons name="camera" size={20} color={classAccent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sourceActionTitle}>Scan with Camera</Text>
                      <Text style={styles.sourceActionSub}>Capture one or more pages of notes</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.sourceActionCard, { borderColor: `${classAccent}40` }]}
                    onPress={scanNoteFromLibrary}
                  >
                    <View style={[styles.sourceActionIcon, { backgroundColor: `${classAccent}12` }]}>
                      <Ionicons name="images" size={20} color={classAccent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sourceActionTitle}>Scan from Photos</Text>
                      <Text style={styles.sourceActionSub}>Pick note images from your gallery</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.sourceActionCard, { borderColor: `${classAccent}40` }]}
                    onPress={async () => {
                      await pickNoteFromPhone();
                      setNoteStep(3);
                    }}
                  >
                    <View style={[styles.sourceActionIcon, { backgroundColor: `${classAccent}12` }]}>
                      <Ionicons name="folder-open" size={20} color={classAccent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sourceActionTitle}>Upload from Phone</Text>
                      <Text style={styles.sourceActionSub}>Pick a PDF, image, or text file</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.sourceActionCard, { borderColor: `${classAccent}40` }]}
                    onPress={() => setNoteStep(3)}
                  >
                    <View style={[styles.sourceActionIcon, { backgroundColor: `${classAccent}12` }]}>
                      <Ionicons name="create" size={20} color={classAccent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sourceActionTitle}>Write Manually</Text>
                      <Text style={styles.sourceActionSub}>Type your own note content</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                  </TouchableOpacity>

                  <PermissionDeniedBanner message={noteScanPermissionMsg} style={{ marginTop: 8 }} />
                </View>
              )}

              {/* Step 2: Multi-Page Staging */}
              {noteStep === 2 && scannedNotePages.length > 0 && (
                <View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                    <Text style={styles.wizardStepTitle}>
                      {scannedNotePages.length} Page{scannedNotePages.length > 1 ? 's' : ''} Scanned
                    </Text>
                    <TouchableOpacity onPress={() => { setScannedNotePages([]); setNoteStep(1); }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                      <Text style={{ fontSize: 13, fontFamily: fonts.medium, color: colors.textTertiary }}>Clear All</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={{ fontSize: 13, fontFamily: fonts.regular, color: colors.textSecondary, marginBottom: 12 }}>
                    Add more pages or tap "Analyze" when ready. AI will combine all pages into one note.
                  </Text>

                  {/* Page thumbnails */}
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 8 }}>
                    {scannedNotePages.map((page, idx) => (
                      <View key={idx} style={{ position: 'relative' }}>
                        <Image source={{ uri: page.uri }} style={{ width: 80, height: 110, borderRadius: 10, backgroundColor: '#F3F4F6' }} />
                        <TouchableOpacity
                          onPress={() => removeNotePage(idx)}
                          style={{
                            position: 'absolute', top: -6, right: -6,
                            width: 22, height: 22, borderRadius: 11,
                            backgroundColor: '#EF4444', alignItems: 'center', justifyContent: 'center',
                            borderWidth: 2, borderColor: 'white',
                          }}
                        >
                          <Ionicons name="close" size={12} color="white" />
                        </TouchableOpacity>
                        <View style={{
                          position: 'absolute', bottom: 4, left: 4,
                          backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 6,
                          paddingHorizontal: 6, paddingVertical: 2,
                        }}>
                          <Text style={{ fontSize: 10, fontFamily: fonts.bold, color: 'white' }}>P{idx + 1}</Text>
                        </View>
                      </View>
                    ))}
                  </ScrollView>

                  {/* Add more pages buttons */}
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                    <TouchableOpacity
                      style={{
                        flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
                        paddingVertical: 12, borderRadius: 12, borderWidth: 1.5, borderColor: '#E5E7EB', borderStyle: 'dashed',
                      }}
                      onPress={addNotePageFromCamera}
                    >
                      <Ionicons name="camera-outline" size={18} color={classAccent} />
                      <Text style={{ fontSize: 13, fontFamily: fonts.medium, color: colors.textPrimary }}>Add Page</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={{
                        flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
                        paddingVertical: 12, borderRadius: 12, borderWidth: 1.5, borderColor: '#E5E7EB', borderStyle: 'dashed',
                      }}
                      onPress={addNotePageFromLibrary}
                    >
                      <Ionicons name="images-outline" size={18} color={classAccent} />
                      <Text style={{ fontSize: 13, fontFamily: fonts.medium, color: colors.textPrimary }}>From Gallery</Text>
                    </TouchableOpacity>
                  </View>

                  <PermissionDeniedBanner message={noteScanPermissionMsg} style={{ marginTop: 10 }} />

                  {/* Action buttons */}
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                    <TouchableOpacity
                      style={[styles.wizardBackBtn, { borderColor: `${classAccent}40` }]}
                      onPress={() => { setScannedNotePages([]); setNoteStep(1); }}
                    >
                      <Text style={[styles.wizardBackBtnText, { color: classAccent }]}>← Back</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={{
                        flex: 1, backgroundColor: classAccent, borderRadius: 14,
                        paddingVertical: 14, alignItems: 'center', flexDirection: 'row',
                        justifyContent: 'center', gap: 8,
                      }}
                      onPress={finalizeNotePages}
                    >
                      <Ionicons name="sparkles" size={18} color="white" />
                      <Text style={{ fontSize: 15, fontFamily: fonts.bold, color: 'white' }}>
                        Analyze {scannedNotePages.length} Page{scannedNotePages.length > 1 ? 's' : ''}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* Step 3: Details + Save (for manual / upload notes) */}
              {noteStep === 3 && (
                <View>
                  <Text style={styles.wizardStepTitle}>Note details</Text>

                  {localUpload && (
                    <View style={styles.uploadedFileBanner}>
                      <Ionicons name="document-attach" size={14} color={classAccent} />
                      <Text style={[styles.uploadedFileText, { color: classAccent }]} numberOfLines={1}>
                        {localUpload.name} ({localUpload.pages} page{localUpload.pages > 1 ? 's' : ''})
                      </Text>
                    </View>
                  )}

                  <Text style={styles.modalLabel}>Contributor Name</Text>
                  <TextInput style={styles.modalInput} value={newNoteAuthor} onChangeText={setNewNoteAuthor} placeholder="Your name" placeholderTextColor="#999999" />
                  <Text style={styles.modalLabel}>Note Title</Text>
                  <TextInput
                    style={styles.modalInput}
                    value={newNoteTitle}
                    onChangeText={setNewNoteTitle}
                    placeholder="Give this note a title"
                    placeholderTextColor="#999999"
                  />
                  <Text style={styles.modalLabel}>Content / Context</Text>
                  <TextInput
                    style={styles.modalInputMultiline}
                    value={newNoteContent}
                    onChangeText={setNewNoteContent}
                    placeholder="Add note content, highlights, or context"
                    placeholderTextColor="#999999"
                    multiline
                  />

                  <View style={styles.wizardNavRow}>
                    <TouchableOpacity
                      style={[styles.wizardBackBtn, { borderColor: `${classAccent}40` }]}
                      onPress={() => { setNoteStep(1); setLocalUpload(null); }}
                    >
                      <Text style={[styles.wizardBackBtnText, { color: classAccent }]}>← Back</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.modalSaveBtn, { backgroundColor: classAccent, flex: 1 }]}
                      onPress={saveSectionNote}
                    >
                      <Text style={styles.modalSaveBtnText}>Add to Section ✓</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </ScrollView>
          </View>
        </Modal>

        <Modal
          visible={showMergeModal}
          transparent
          animationType="fade"
          onDismiss={flushPendingMergeViewer}
          onRequestClose={() => { if (!isMerging) setShowMergeModal(false); }}
        >
          <View style={styles.modalBackdropCentered}>
            <View style={styles.noteModalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Merge Notes</Text>
                <TouchableOpacity onPress={() => { if (!isMerging) setShowMergeModal(false); }} disabled={isMerging}>
                  <Ionicons name="close" size={22} color={isMerging ? colors.textTertiary : colors.textPrimary} />
                </TouchableOpacity>
              </View>
              {!isMerging && (
                <Text style={styles.mergeHint}>Select 2 or more notes to combine into one merged summary.</Text>
              )}

              {isMerging ? (
                <View style={{ paddingVertical: 12, alignItems: 'center' }}>
                  <AIWorkingSteps
                    visible={isMerging}
                    finished={mergeFinished}
                    title="Merging your notes"
                    steps={[
                      `Reading ${mergingNoteCount || selectedMergeNoteIds.length} notes`,
                      'Finding what overlaps',
                      'Keeping every unique detail',
                      'Writing one clean version',
                    ]}
                  />
                </View>
              ) : (
                <ScrollView style={styles.mergeList}>
                  {mergeCandidates.map((note) => {
                    const selected = selectedMergeNoteIds.includes(note.id);
                    return (
                      <TouchableOpacity key={note.id} style={styles.mergeItem} onPress={() => toggleMergeNote(note.id)}>
                        <View style={[styles.mergeCheckbox, selected && [styles.mergeCheckboxActive, { borderColor: classAccent, backgroundColor: classAccent }]]}>
                          {selected && <Ionicons name="checkmark" size={14} color="white" />}
                        </View>
                        <View style={styles.mergeItemInfo}>
                          <Text style={styles.mergeItemTitle}>{note.title}</Text>
                          <Text style={styles.mergeItemMeta}>
                            {note.author} • {note.date}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              <TouchableOpacity
                style={[styles.modalSaveBtn, { backgroundColor: classAccent }, (selectedMergeNoteIds.length < 2 || isMerging) && styles.modalSaveBtnDisabled]}
                onPress={mergeSelectedNotes}
                disabled={selectedMergeNoteIds.length < 2 || isMerging}
              >
                <Text style={styles.modalSaveBtnText}>{isMerging ? 'Merging…' : '✨ Merge with AI'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* Merged Note Viewer */}
        <Modal visible={showMergedViewer} transparent animationType="slide" onRequestClose={() => setShowMergedViewer(false)}>
          <View style={styles.viewerBackdrop}>
            <View style={styles.viewerCard}>
              <View style={styles.viewerHeader}>
                <View style={styles.viewerHeaderLeft}>
                  <View style={[styles.viewerBadge, { backgroundColor: classAccent }]}>
                    <Ionicons name="sparkles" size={14} color="white" />
                  </View>
                  <Text style={styles.viewerLabel}>AI Merged Note</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TouchableOpacity
                    onPress={() => {
                      if (!mergedResult) return;
                      Alert.alert(
                        'Report Merged Guide',
                        'Report this AI study guide for inappropriate content?',
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Report',
                            style: 'destructive',
                            onPress: async () => {
                              try {
                                const { data: authData } = await supabase.auth.getUser();
                                const userId = authData?.user?.id;
                                if (!userId) return;
                                const { error } = await supabase.from('reports').insert({
                                  reporter_id: userId,
                                  reason: 'Inappropriate merged note content',
                                  content_type: 'merged_note',
                                  content_id: classData.id,
                                  content_text: `${mergedResult.title}\n${mergedResult.content}`,
                                });
                                if (error) {
                                  Alert.alert('Report Error', 'Could not submit report.');
                                  return;
                                }
                                supabase.functions.invoke('send-report-notification', {
                                  body: {
                                    table: 'reports',
                                    reporter_id: userId,
                                    reason: 'Inappropriate merged note content',
                                    content_type: 'merged_note',
                                    content_text: `${mergedResult.title}\n${mergedResult.content}`,
                                  },
                                }).catch(() => {});
                                Alert.alert('Report Submitted', 'Thank you for reporting. Our moderation team reviews all reports within 24 hours.');
                              } catch {
                                Alert.alert('Report Error', 'Could not submit report.');
                              }
                            },
                          },
                        ]
                      );
                    }}
                    style={styles.viewerCloseBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Report merged guide"
                  >
                    <Ionicons name="flag-outline" size={16} color={colors.textSecondary} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setShowMergedViewer(false)} style={styles.viewerCloseBtn} accessibilityRole="button" accessibilityLabel="Close viewer">
                    <Ionicons name="close" size={22} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>
              </View>

              {mergedResult && (
                <>
                  <Text style={styles.viewerTitle}>{mergedResult.title}</Text>
                  <View style={styles.viewerMetaRow}>
                    <Ionicons name="document-text" size={12} color={colors.textTertiary} />
                    <Text style={styles.viewerMeta}>
                      {mergedResult.content.trim().split(/\s+/).length} words • {classData.title}
                    </Text>
                  </View>

                  <ScrollView style={styles.viewerScroll} showsVerticalScrollIndicator={false}>
                    <NoteBodyWebView content={mergedResult.content} accentColor={classAccent} />
                  </ScrollView>

                  {noteActionStatus.length > 0 && <Text style={styles.noteActionStatus}>{noteActionStatus}</Text>}

                  <View style={styles.viewerActions}>
                    <TouchableOpacity
                      style={[styles.noteActionBtn, { borderColor: `${classAccent}35`, backgroundColor: `${classAccent}10` }]}
                      onPress={downloadMergedToDevice}
                    >
                      <Ionicons name="download-outline" size={14} color={classAccent} />
                      <Text style={[styles.noteActionText, { color: classAccent }]}>Download</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.noteActionBtn, { borderColor: `${classAccent}35`, backgroundColor: `${classAccent}10` }]}
                      onPress={shareMergedNote}
                    >
                      <Ionicons name="share-social-outline" size={14} color={classAccent} />
                      <Text style={[styles.noteActionText, { color: classAccent }]}>Share</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
          </View>
        </Modal>

        <Modal
          visible={!!activeNote}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={closeActiveNote}
          onDismiss={closeActiveNote}
        >
          <View style={{ flex: 1, backgroundColor: '#FFF8F2' }}>
            <View style={{ flex: 1, padding: 22, paddingBottom: 40 }}>
              <View style={styles.viewerHeader}>
                <View style={styles.viewerHeaderLeft}>
                  <View style={[styles.viewerBadge, { backgroundColor: classAccent }]}>
                    <Ionicons name="document-text" size={14} color="white" />
                  </View>
                  <Text style={styles.viewerLabel}>{isEditingNote ? 'Edit Note' : 'Note'}</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TouchableOpacity onPress={handleReportActiveNote} style={styles.viewerCloseBtn} accessibilityRole="button" accessibilityLabel="Report note">
                    <Ionicons name="flag-outline" size={16} color={colors.textSecondary} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={closeActiveNote} style={styles.viewerCloseBtn} accessibilityRole="button" accessibilityLabel="Close note">
                    <Ionicons name="close" size={22} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>
              </View>

              {activeNote && (
                <>
                  {isEditingNote ? (
                    <>
                      <Text style={styles.modalLabel}>Title</Text>
                      <TextInput
                        style={styles.modalInput}
                        value={editNoteTitle}
                        onChangeText={setEditNoteTitle}
                        placeholder="Note title"
                        placeholderTextColor="#999999"
                      />
                      <Text style={[styles.modalLabel, { marginTop: 8 }]}>Content</Text>
                      <TextInput
                        style={[styles.modalInputMultiline, { minHeight: 200 }]}
                        value={editNoteContent}
                        onChangeText={setEditNoteContent}
                        placeholder="Note content"
                        placeholderTextColor="#999999"
                        multiline
                      />
                      <View style={[styles.noteActionsRow, { marginTop: 14 }]}>
                        <TouchableOpacity
                          style={[styles.noteActionBtn, { borderColor: '#E0D0C0' }]}
                          onPress={() => setIsEditingNote(false)}
                        >
                          <Text style={[styles.noteActionText, { color: colors.textSecondary }]}>Cancel</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.noteActionBtn, { backgroundColor: classAccent, borderColor: classAccent }]}
                          onPress={saveEditNote}
                        >
                          <Ionicons name="checkmark" size={14} color="white" />
                          <Text style={[styles.noteActionText, { color: 'white' }]}>Save</Text>
                        </TouchableOpacity>
                      </View>
                    </>
                  ) : (
                    <>
                      <Text style={styles.viewerTitle}>{activeNote.note.title}</Text>
                      <View style={styles.viewerMetaRow}>
                        <Ionicons name="person" size={12} color={colors.textTertiary} />
                        <Text style={styles.viewerMeta}>
                          {activeNote.note.author} • {activeNote.sectionTitle} • {activeNote.note.date}
                        </Text>
                      </View>

                      <ScrollView style={[styles.viewerScroll, { maxHeight: undefined, flexShrink: 1 }]} showsVerticalScrollIndicator={false}>
                        <NoteBodyWebView content={activeNote.note.content} accentColor={classAccent} />
                      </ScrollView>

                      {noteActionStatus.length > 0 && <Text style={styles.noteActionStatus}>{noteActionStatus}</Text>}

                      <View style={styles.noteActionsRow}>
                        <TouchableOpacity
                          style={[styles.noteActionBtn, { borderColor: `${classAccent}35`, backgroundColor: `${classAccent}10` }]}
                          onPress={startEditNote}
                        >
                          <Ionicons name="pencil" size={14} color={classAccent} />
                          <Text style={[styles.noteActionText, { color: classAccent }]}>Edit</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.noteActionBtn, { borderColor: `${classAccent}35`, backgroundColor: `${classAccent}10` }]}
                          onPress={downloadActiveNote}
                        >
                          <Ionicons name="download-outline" size={14} color={classAccent} />
                          <Text style={[styles.noteActionText, { color: classAccent }]}>Download</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.noteActionBtn, { borderColor: `${classAccent}35`, backgroundColor: `${classAccent}10` }]}
                          onPress={shareActiveNote}
                        >
                          <Ionicons name="share-social-outline" size={14} color={classAccent} />
                          <Text style={[styles.noteActionText, { color: classAccent }]}>Share</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.noteActionBtn, { borderColor: '#fecaca', backgroundColor: '#fef2f2' }]}
                          onPress={deleteNote}
                        >
                          <Ionicons name="trash-outline" size={14} color="#dc2626" />
                          <Text style={[styles.noteActionText, { color: '#dc2626' }]}>Delete</Text>
                        </TouchableOpacity>
                      </View>
                    </>
                  )}
                </>
              )}
            </View>
          </View>
        </Modal>

        <View style={[styles.heroBarWrap, { height: insets.top + 56 }]} pointerEvents="box-none">
          <Animated.View
            style={[
              styles.heroBarBg,
              {
                height: insets.top + 56,
                opacity: unitScrollY.interpolate({
                  inputRange: [24, 72],
                  outputRange: [0, 1],
                  extrapolate: 'clamp',
                }),
              },
            ]}
            pointerEvents="none"
          >
            <LinearGradient
              colors={
                reduceTransparency
                  ? [colors.bgPrimary, colors.bgPrimary]
                  : ['rgba(255,255,255,0.85)', 'rgba(255,255,255,0)']
              }
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
          </Animated.View>
          <View style={[styles.heroBar, { top: insets.top + 8 }]} pointerEvents="box-none">
            <GlassIconButton
              icon="chevron-back"
              onPress={() => setSelectedUnit(null)}
              accessibilityLabel="Back"
            />
            <Animated.Text
              style={[
                styles.heroBarTitle,
                {
                  opacity: unitScrollY.interpolate({
                    inputRange: [36, 76],
                    outputRange: [0, 1],
                    extrapolate: 'clamp',
                  }),
                },
              ]}
              numberOfLines={1}
              maxFontSizeMultiplier={1.4}
              pointerEvents="none"
            >
              {selectedUnit.title}
            </Animated.Text>
            <View style={styles.heroRightSpacer} pointerEvents="none" />
          </View>
        </View>

        {/* Scanning OCR overlay */}
        {isScanningNote && (
          <View style={styles.scanOverlay}>
            <View style={styles.scanOverlayCard}>
              <ActivityIndicator size="large" color={classAccent} />
              <Text style={styles.scanOverlayTitle}>
                {scannedNotePages.length > 1
                  ? `Analyzing ${scannedNotePages.length} pages…`
                  : 'Reading your notes…'}
              </Text>
              <Text style={styles.scanOverlaySub}>
                {scannedNotePages.length > 1
                  ? 'AI is combining all pages into one note'
                  : 'AI is extracting text from your scan'}
              </Text>
            </View>
          </View>
        )}
      </View>
      </EdgeSwipeBack>
    );
  };

  return (
    <View collapsable={false} style={{ flex: 1 }}>
      <SwipeBackUnderlay progress={unitBackX} active={!!selectedUnit}>
        <EdgeSwipeBack
          onBack={onBack}
          progress={backSwipeProgress}
          enabled={edgeSwipeEnabled && !selectedUnit}
        >
          <View collapsable={false} style={styles.container} pointerEvents={selectedUnit ? 'none' : 'auto'}>
            <Animated.ScrollView
              style={styles.scroll}
              contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPadding }]}
              contentInsetAdjustmentBehavior="never"
              automaticallyAdjustsScrollIndicatorInsets={false}
              scrollIndicatorInsets={{ bottom: bottomPadding }}
              showsVerticalScrollIndicator={false}
              onScroll={Animated.event(
                [{ nativeEvent: { contentOffset: { y: scrollY } } }],
                { useNativeDriver: true }
              )}
              scrollEventThrottle={16}
            >
              <View style={[styles.hero, { height: heroHeight }]}>
                <View style={styles.heroOverscrollBack} />
                <Animated.View
                  style={[
                    styles.heroMedia,
                    {
                      transform: [{ translateY: heroTranslateY }, { scale: heroScale }],
                    },
                  ]}
                >
                  <ClassCover
                    image={resolveClassImage(classData.image, classData.title)}
                    title={classData.title}
                    style={styles.heroImage}
                    iconSize="large"
                  />
                  {isCustomClassPhoto(resolveClassImage(classData.image, classData.title)) && (
                    <View style={styles.heroOverlay} />
                  )}
                </Animated.View>
              </View>

        <View style={styles.sheet}>
          {showInviteBanner && (
            <View style={styles.inviteBanner}>
              <View style={styles.inviteBannerHeader}>
                <View style={styles.inviteBannerIcon}>
                  <Ionicons name="person-add" size={17} color={colors.maroon} />
                </View>
                <Text style={styles.inviteBannerTitle}>Invite classmates</Text>
                <TouchableOpacity
                  onPress={onDismissInviteBanner}
                  hitSlop={14}
                  accessibilityRole="button"
                  accessibilityLabel="Dismiss invite banner"
                >
                  <Ionicons name="close" size={18} color={colors.textTertiary} />
                </TouchableOpacity>
              </View>
              <Text style={styles.inviteBannerSub}>Share the class code so classmates can join.</Text>
              <View style={styles.inviteBannerActions}>
                <TouchableOpacity
                  style={styles.inviteBannerBtn}
                  onPress={copyClassCode}
                  accessibilityRole="button"
                  accessibilityLabel="Copy class code"
                >
                  <Ionicons name={copyIconDone ? 'checkmark' : 'copy-outline'} size={16} color={colors.maroon} />
                  <Text style={styles.inviteBannerBtnText}>{copyIconDone ? 'Copied!' : 'Copy Code'}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.inviteBannerBtn}
                  onPress={() => {
                    void Share.share({
                      message: `Join my class "${classData.title}" on Citadel! Use code: ${classData.classCode}`,
                    });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Share class code"
                >
                  <Ionicons name="share-outline" size={16} color={colors.maroon} />
                  <Text style={styles.inviteBannerBtnText}>Share</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
          <Text style={styles.courseTitle}>{classData.title}</Text>
          <View style={styles.badgeRow}>
            <TouchableOpacity
              style={styles.badge}
              onPress={openBlockEditModal}
              activeOpacity={0.7}
              hitSlop={{ top: 6, bottom: 6 }}
              accessibilityRole="button"
              accessibilityLabel={`Change block, ${classData.block}`}
            >
              <Text maxFontSizeMultiplier={1.4} style={styles.badgeText}>{classData.block}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.codePill, { backgroundColor: '#F3ECE6' }]}
              onPress={copyClassCode}
              activeOpacity={0.7}
              hitSlop={{ top: 6, bottom: 6 }}
              accessibilityRole="button"
              accessibilityLabel={`Class code ${classData.classCode}`}
              accessibilityHint="Copies the code"
            >
              <Ionicons
                name={copyIconDone ? 'checkmark' : 'key'}
                size={13}
                color={copyIconDone ? '#059669' : colors.textPrimary}
              />
              <Text
                maxFontSizeMultiplier={1.4}
                style={[styles.codeText, { color: copyIconDone ? '#059669' : colors.textPrimary }]}
              >
                {copyIconDone ? 'Copied' : classData.classCode}
              </Text>
            </TouchableOpacity>
            {!isNewClass && (
              <TouchableOpacity
                style={[styles.codePill, { backgroundColor: '#F3ECE6', paddingHorizontal: 10 }]}
                onPress={() => setShowInviteModal(true)}
                activeOpacity={0.7}
                hitSlop={{ top: 6, bottom: 6 }}
                accessibilityRole="button"
                accessibilityLabel="Invite classmates"
              >
                <Ionicons name="person-add" size={13} color={colors.textPrimary} />
                <Text maxFontSizeMultiplier={1.4} style={[styles.codeText, { color: colors.textPrimary }]}>Invite</Text>
              </TouchableOpacity>
            )}
          </View>

          {!isNewClass && (() => {
            const totalNotes = classData.units.reduce(
              (a, u) =>
                a +
                u.subUnits.reduce(
                  (b, s) => b + s.notes.filter((n) => !isAuthorBlocked(n.authorId, effectiveBlockedUserIds)).length,
                  0
                ),
              0
            );
            const totalFiles = classData.files.length;
            const docCount = totalNotes + totalFiles;
            return (
              <View style={styles.stats}>
                {(() => {
                  const classmateCount = liveMemberCount !== null ? liveMemberCount : classData.classmates;
                  return (
                    <TouchableOpacity style={[styles.stat, styles.statPressable]} onPress={() => setShowClassmatesModal(true)} activeOpacity={0.8}>
                      <Ionicons name="people" size={16} color={colors.textSecondary} />
                      <Text style={styles.statText}>{classmateCount} {classmateCount === 1 ? 'Classmate' : 'Classmates'}</Text>
                      <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                    </TouchableOpacity>
                  );
                })()}
                <View style={styles.stat}>
                  <Ionicons name="document-text" size={16} color={colors.textSecondary} />
                  <Text style={styles.statText}>{docCount} Documents</Text>
                </View>
              </View>
            );
          })()}


          {/* Teacher row */}
          {!isNewClass && (
            <View style={styles.teacherRow}>
              <Ionicons name="school-outline" size={16} color={colors.textSecondary} />
              {editingTeacher ? (
                <View style={styles.teacherEditRow}>
                  <TextInput
                    style={styles.teacherInput}
                    value={teacherDraft}
                    onChangeText={setTeacherDraft}
                    placeholder="Teacher name"
                    placeholderTextColor={colors.textTertiary}
                    autoFocus
                  />
                  <TouchableOpacity
                    style={[styles.teacherSaveBtn, { backgroundColor: colors.maroon }]}
                    onPress={() => {
                      onUpdateClass({ ...classData, teacher: teacherDraft.trim() || undefined });
                      setEditingTeacher(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Save teacher"
                  >
                    <Ionicons name="checkmark" size={14} color="white" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => { setEditingTeacher(false); setTeacherDraft(classData.teacher || ''); }}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel editing teacher"
                  >
                    <Ionicons name="close" size={18} color={colors.textTertiary} />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.teacherDisplay}
                  onPress={() => { setTeacherDraft(classData.teacher || ''); setEditingTeacher(true); }}
                  hitSlop={{ top: 6, bottom: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel="Edit teacher"
                >
                  <Text style={styles.teacherText}>
                    {classData.teacher ? classData.teacher : 'Add Teacher'}
                  </Text>
                  <Ionicons name="pencil" size={12} color={colors.textTertiary} />
                </TouchableOpacity>
              )}
            </View>
          )}

          {isAPClass && (
            <View style={styles.apPracticeSection}>
              <TouchableOpacity
                style={[styles.apPracticeCard, { borderColor: '#F0E0D0', backgroundColor: '#FFF5ED' }]}
                onPress={() => setShowAPPracticeSetup(true)}
                activeOpacity={0.85}
                disabled={apPracticeLoading}
              >
                <View style={[styles.apPracticeIcon, { backgroundColor: classAccent }]}>
                  {apPracticeLoading ? (
                    <ActivityIndicator size="small" color="white" />
                  ) : (
                    <Ionicons name="ribbon" size={18} color="white" />
                  )}
                </View>
                <View style={styles.apPracticeText}>
                  <Text style={styles.apPracticeTitle}>
                    {apPracticeLoading ? 'Building AP practice...' : 'Practice for AP Test'}
                  </Text>
                  <Text style={styles.apPracticeBody}>
                    Comprehensive AI questions from the course topics, not class notes.
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
              </TouchableOpacity>

              {(() => {
                const visibleAPTests = (classData.apPracticeTests || []).filter(
                  (quiz) => !isAuthorBlocked(quiz.authorId, effectiveBlockedUserIds)
                );
                if (visibleAPTests.length === 0) return null;
                return (
                <View style={styles.apPracticeHistory}>
                  {visibleAPTests.map((quiz) => {
                    const latestAttempt = quiz.scoreHistory?.[quiz.scoreHistory.length - 1];
                    const isGraded = quiz.status === 'graded' && latestAttempt;
                    const apQuizActions: { label: string; destructive?: boolean; run: () => void }[] = [
                      ...(isGraded && latestAttempt
                        ? [{ label: 'Review', run: () => openQuizAttemptReview(quiz, latestAttempt, null) }]
                        : []),
                      { label: quiz.scoreHistory?.length ? 'Retake' : 'Take', run: () => startQuiz(null, quiz) },
                      ...((quiz.scoreHistory?.length || 0) > 1
                        ? [{ label: 'Score History', run: () => openScoreHistory(quiz, null) }]
                        : []),
                      { label: 'Delete', destructive: true, run: () => deleteAPPractice(quiz.id) },
                    ];
                    return (
                      <TouchableOpacity
                        key={quiz.id}
                        style={styles.quizRow}
                        activeOpacity={isGraded ? 0.72 : 1}
                        onPress={() => isGraded ? openLatestQuizAttempt(quiz, null) : undefined}
                        delayLongPress={350}
                        onLongPress={
                          Platform.OS === 'ios'
                            ? () => {
                                select();
                                const options = [...apQuizActions.map((a) => a.label), 'Cancel'];
                                const destructiveButtonIndex = apQuizActions.findIndex((a) => a.destructive);
                                const cancelButtonIndex = options.length - 1;
                                ActionSheetIOS.showActionSheetWithOptions(
                                  {
                                    title: quiz.title,
                                    options,
                                    destructiveButtonIndex,
                                    cancelButtonIndex,
                                  },
                                  (buttonIndex) => {
                                    if (buttonIndex < apQuizActions.length) {
                                      apQuizActions[buttonIndex].run();
                                    }
                                  }
                                );
                              }
                            : undefined
                        }
                      >
                        <View style={styles.quizIconSlot}>
                          <Ionicons name="ribbon" size={14} color={colors.textSecondary} />
                        </View>
                        <View style={styles.quizBody}>
                          <View style={styles.quizTextBlock}>
                            <Text style={styles.quizTitle}>{quiz.title}</Text>
                            <Text style={styles.quizMeta}>
                              {quiz.questions} questions • {quiz.date}{latestAttempt ? ` • Last: ${latestAttempt.score}%` : ''}
                            </Text>
                          </View>
                          <View style={styles.quizActions}>
                            {quiz.score !== undefined && (
                              <View style={[styles.quizScorePill, { backgroundColor: quiz.score >= 80 ? '#D1FAE5' : quiz.score >= 50 ? '#FEF3C7' : '#FEE2E2' }]}>
                                <Text maxFontSizeMultiplier={1.4} style={[styles.quizScoreText, { color: quiz.score >= 80 ? '#047857' : quiz.score >= 50 ? '#92400E' : '#dc2626' }]}>{quiz.score}%</Text>
                              </View>
                            )}
                            {(quiz.scoreHistory?.length || 0) > 0 && latestAttempt && (
                              <TouchableOpacity
                                style={[styles.quizTakeBtn, { backgroundColor: '#F3ECE6' }]}
                                onPress={() => openQuizAttemptReview(quiz, latestAttempt, null)}
                                hitSlop={6}
                              >
                                <Text maxFontSizeMultiplier={1.4} style={[styles.quizTakeBtnText, { color: colors.textPrimary }]}>Review</Text>
                              </TouchableOpacity>
                            )}
                            <TouchableOpacity style={styles.quizTakeBtn} onPress={() => startQuiz(null, quiz)} hitSlop={6}>
                              <Text maxFontSizeMultiplier={1.4} style={styles.quizTakeBtnText}>{quiz.scoreHistory?.length ? 'Retake' : 'Take'}</Text>
                            </TouchableOpacity>
                            {(quiz.scoreHistory?.length || 0) > 1 && (
                              <TouchableOpacity
                                onPress={() => openScoreHistory(quiz, null)}
                                hitSlop={14}
                                style={styles.quizIconAction}
                                accessibilityRole="button"
                                accessibilityLabel="Score history"
                              >
                                <Ionicons name="stats-chart" size={15} color={colors.textSecondary} />
                              </TouchableOpacity>
                            )}
                            <TouchableOpacity
                              onPress={() => deleteAPPractice(quiz.id)}
                              hitSlop={14}
                              style={styles.quizIconAction}
                              accessibilityRole="button"
                              accessibilityLabel="Delete quiz"
                            >
                              <Ionicons name="trash-outline" size={15} color={colors.textTertiary} />
                            </TouchableOpacity>
                          </View>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                );
              })()}
            </View>
          )}

          {isNewClass ? (
            <View style={styles.emptyBox}>
              <Ionicons name="document-text" size={24} color={classAccent} />
              <Text style={styles.emptyTitle}>Fresh Start</Text>
              <Text style={styles.emptyText}>
                This class is brand new. Invite classmates with your class code and upload your first materials.
              </Text>
              <TouchableOpacity style={[styles.inviteBtn, { backgroundColor: classAccent }]} onPress={() => setShowInviteModal(true)}>
                <Ionicons name="people" size={16} color="white" />
                <Text style={styles.inviteBtnText}>Invite Classmates</Text>
              </TouchableOpacity>
            </View>
          ) : classSummary ? (
            <Text style={styles.desc}>{classSummary}</Text>
          ) : summaryLoading ? (
            <Text style={[styles.desc, { color: colors.textTertiary }]}>Generating summary...</Text>
          ) : (
            <View style={{ marginBottom: 6 }}>
              <Text style={styles.desc}>{classData.title} — {classData.units.length} units</Text>
              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  marginTop: 6,
                  alignSelf: 'flex-start',
                  paddingVertical: 6,
                  paddingHorizontal: 12,
                  backgroundColor: '#F3ECE6',
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: '#E5DDD5',
                }}
                onPress={handleGenerateClassSummary}
                accessibilityRole="button"
                accessibilityLabel="Generate class summary"
              >
                <Ionicons name="sparkles" size={13} color={colors.textSecondary} />
                <Text style={{ fontSize: 12, fontFamily: fonts.medium, color: colors.textSecondary }}>Generate summary</Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { marginBottom: 4 }]}>Path</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity
                style={[styles.addUnitBtn, { backgroundColor: '#F3ECE6' }]}
                onPress={() => { setAutoSortPages([]); setAutoSortResults(null); setAutoSortPermissionMsg(null); setShowAutoSortCapture(true); }}
              >
                <Ionicons name="sparkles" size={14} color={colors.textPrimary} />
                <Text maxFontSizeMultiplier={1.4} style={[styles.addUnitBtnText, { lineHeight: 16, color: colors.textPrimary }]}>Auto-Sort</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.addUnitBtn, { backgroundColor: classAccent }]} onPress={addUnit}>
                <Ionicons name="add" size={16} color="white" />
                <Text maxFontSizeMultiplier={1.4} style={[styles.addUnitBtnText, { lineHeight: 16 }]}>New Unit</Text>
              </TouchableOpacity>
            </View>
          </View>

          <TipBubble
            visible={showClassHubTip}
            title="Organize by unit"
            body="Units keep notes, quizzes, and shared files grouped together by topic."
            onDismiss={dismissClassHubTip}
            style={{ marginBottom: 14 }}
          />

          {classData.units.length > 0 ? (
            <View style={styles.flightPath}>
              {classData.units.map((unit, idx) => {
                const totalNotes = unit.subUnits.reduce((a, s) => a + s.notes.length, 0);
                const sectionCount = unit.subUnits.length;
                const completedSections = unit.subUnits.filter(
                  (sub) => unitProgress[`${classData.id}-${unit.id}-${sub.id}`]
                ).length;
                const unitProg = sectionCount > 0 ? completedSections / sectionCount : 0;
                const isComplete = unitProg === 1;
                const isLast = idx === classData.units.length - 1;

                // Find "current" unit = first incomplete
                const isCurrentUnit = !isComplete && (idx === 0 || classData.units.slice(0, idx).every((u) => {
                  const c = u.subUnits.filter((s) => unitProgress[`${classData.id}-${u.id}-${s.id}`]).length;
                  return u.subUnits.length > 0 && c === u.subUnits.length;
                }));

                return (
                  <View key={unit.id} style={styles.flightNode}>
                    {/* Dashed connector line */}
                    {idx > 0 && (
                      <View style={styles.flightLineContainer}>
                        {[0, 1, 2, 3, 4].map((d) => (
                          <View key={d} style={[styles.flightDash, { backgroundColor: isComplete ? classAccent : '#E0D0C8' }]} />
                        ))}
                      </View>
                    )}

                    {/* Student avatar on current node */}
                    {isCurrentUnit && (
                      <View style={[styles.flightAvatar, { borderColor: classAccent }]}>
                        <Ionicons name="person" size={14} color={classAccent} />
                      </View>
                    )}

                    {/* Waypoint node */}
                    <TouchableOpacity
                      style={[
                        styles.flightWaypoint,
                        isComplete && { backgroundColor: classAccent, borderColor: classAccent },
                        isCurrentUnit && { borderColor: classAccent, borderWidth: 3 },
                      ]}
                      onPress={() => setSelectedUnit(unit)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={isComplete ? `Unit ${idx + 1} complete` : `Mark unit ${idx + 1} complete`}
                    >
                      {isComplete ? (
                        <Ionicons name="checkmark" size={18} color="white" />
                      ) : (
                        <Text style={[styles.flightWaypointNum, isCurrentUnit && { color: classAccent }]}>{idx + 1}</Text>
                      )}
                    </TouchableOpacity>

                    {/* Unit info card */}
                    <TouchableOpacity
                      style={[styles.flightInfo, { flex: 1 }]}
                      onPress={() => setSelectedUnit(unit)}
                      activeOpacity={0.7}
                      delayLongPress={350}
                      onLongPress={
                        Platform.OS === 'ios'
                          ? () => {
                              select();
                              ActionSheetIOS.showActionSheetWithOptions(
                                {
                                  title: unit.title,
                                  options: ['Rename', 'Delete', 'Cancel'],
                                  destructiveButtonIndex: 1,
                                  cancelButtonIndex: 2,
                                },
                                (buttonIndex) => {
                                  if (buttonIndex === 0) {
                                    openUnitEditor(unit);
                                  } else if (buttonIndex === 1) {
                                    deleteUnit(unit.id);
                                  }
                                }
                              );
                            }
                          : undefined
                      }
                    >
                      <Text style={styles.flightInfoTitle}>{unit.title}</Text>
                      <Text style={styles.flightInfoMeta}>
                        {sectionCount} sections • {totalNotes} notes
                      </Text>
                      {/* Mini progress bar */}
                      <View style={styles.flightProgress}>
                        <View style={[styles.flightProgressFill, { width: `${Math.round(unitProg * 100)}%`, backgroundColor: classAccent }]} />
                      </View>
                      <View style={styles.flightInfoBottom}>
                        <Text maxFontSizeMultiplier={1.4} style={[styles.flightInfoDays, { color: isCurrentUnit ? classAccent : colors.textSecondary }]}>
                          {unit.daysLeft > 0 ? `${unit.daysLeft}d left` : 'TBD'}
                        </Text>
                        <Text style={styles.flightInfoExam}>{unit.examDate}</Text>
                      </View>
                    </TouchableOpacity>
                  </View>
                );
              })}

              {/* Final destination: Exam flag */}
              <View style={styles.flightNode}>
                <View style={styles.flightLineContainer}>
                  {[0, 1, 2].map((d) => (
                    <View key={d} style={[styles.flightDash, { backgroundColor: '#E0D0C8' }]} />
                  ))}
                </View>
                <View style={[styles.flightWaypoint, styles.flightFlagNode, { backgroundColor: classAccent, borderColor: classAccent }]}>
                  <Ionicons name="flag" size={18} color="white" />
                </View>
                <View style={styles.flightInfo}>
                  <Text style={[styles.flightInfoTitle, { color: classAccent }]}>End of Course</Text>
                  <Text style={styles.flightInfoMeta}>You're done! Congrats.</Text>
                </View>
              </View>
            </View>
          ) : (
            <View style={styles.emptyUnits}>
              <Ionicons name="book" size={32} color={colors.textTertiary} />
              <Text style={styles.emptyUnitsText}>No units yet.</Text>
              <TouchableOpacity style={[styles.addUnitInlineBtn, { backgroundColor: classAccent }]} onPress={addUnit}>
                <Ionicons name="add" size={16} color="white" />
                <Text style={styles.addUnitBtnText}>Create First Unit</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </Animated.ScrollView>
      {!selectedUnit && <StatusBar style={darkStatusBar ? 'dark' : 'light'} />}

      <Modal
        visible={showAPPracticeSetup}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowAPPracticeSetup(false)}
      >
        <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
          <SheetHeader
            title="AP Practice Setup"
            onCancel={() => setShowAPPracticeSetup(false)}
            actionLabel={apPracticeLoading ? 'Generating' : 'Generate'}
            onAction={startAPPractice}
            actionDisabled={apPracticeLoading}
          />
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.apSetupSub}>
              Build a comprehensive AP-style set from {apCourseFramework?.course || classData.title} units, separate from your class organization.
            </Text>

            <Text style={styles.modalLabel}>Number of Questions</Text>
            <View style={styles.apSetupChipGrid}>
              {AP_PRACTICE_COUNTS.map((count) => (
                <TouchableOpacity
                  key={count}
                  style={[styles.filePickChip, apPracticeQuestionCount === count && styles.filePickChipActive]}
                  onPress={() => { select(); setAPPracticeQuestionCount(count); }}
                >
                  <Text style={[styles.filePickChipText, apPracticeQuestionCount === count && styles.filePickChipTextActive]}>
                    {count}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.modalLabel}>Difficulty</Text>
            <View style={styles.apSetupChipGrid}>
              {AP_PRACTICE_DIFFICULTIES.map((difficulty) => (
                <TouchableOpacity
                  key={difficulty.value}
                  style={[styles.filePickChip, apPracticeDifficulty === difficulty.value && styles.filePickChipActive]}
                  onPress={() => { select(); setAPPracticeDifficulty(difficulty.value); }}
                >
                  <Text style={[styles.filePickChipText, apPracticeDifficulty === difficulty.value && styles.filePickChipTextActive]}>
                    {difficulty.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.modalLabel}>Units to Include</Text>
            <View style={{ gap: 8, marginTop: 4, marginBottom: 18 }}>
              {apPracticeUnits.length > 0 ? apPracticeUnits.map((unit) => {
                const selected = apPracticeUnitIds.includes(unit.id);
                return (
                  <TouchableOpacity
                    key={unit.id}
                    style={[styles.apUnitRow, selected && { borderColor: classAccent, backgroundColor: `${classAccent}10` }]}
                    onPress={() => {
                      select();
                      setAPPracticeUnitIds((prev) => {
                        if (prev.includes(unit.id)) {
                          return prev.length > 1 ? prev.filter((id) => id !== unit.id) : prev;
                        }
                        return [...prev, unit.id];
                      });
                    }}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.apUnitCheck, selected && { backgroundColor: classAccent, borderColor: classAccent }]}>
                      {selected && <Ionicons name="checkmark" size={13} color="white" />}
                    </View>
                    <View style={styles.apUnitText}>
                      <Text style={styles.apUnitTitle}>{unit.title}</Text>
                      <Text style={styles.apUnitMeta}>
                        {apCourseFramework?.course || 'AP course framework'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              }) : (
                <Text style={styles.apSetupEmpty}>Citadel could not match this class to a known AP subject, so it will use the standard AP framework for the class title.</Text>
              )}
            </View>

            <TouchableOpacity
              style={[styles.modalSaveBtn, { backgroundColor: classAccent }, apPracticeLoading && { opacity: 0.7 }]}
              onPress={startAPPractice}
              disabled={apPracticeLoading}
            >
              {apPracticeLoading ? (
                <ActivityIndicator size="small" color="white" />
              ) : (
                <Ionicons name="sparkles" size={16} color="white" />
              )}
              <Text style={styles.modalSaveBtnText}>
                {apPracticeLoading ? 'Generating...' : 'Generate Practice'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>

      {/* Quiz-Taking Modal */}
      <Modal visible={!!activeQuiz} transparent animationType="slide" onRequestClose={closeQuizModal}>
        <View style={styles.quizModalBackdrop}>
          <View style={styles.quizModalCard}>
            {activeQuiz?.questionData && (() => {
              const questions = activeQuiz.questionData!;
              const currentQuestion = questions[quizCurrentQ];
              const totalQ = questions.length;
              const isLast = quizCurrentQ === totalQ - 1;
              const allAnswered = quizAnswers.every((a) => a !== null);

              if (quizSubmitted && quizScore !== null) {
                const correct = questions.filter((q, i) => quizAnswers[i] === q.correctIndex).length;
                return (
                  <View style={{ flex: 1 }}>
                    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
                      {/* Score Header */}
                      <View style={styles.quizResultHeader}>
                        <TouchableOpacity
                          style={styles.quizResultCloseBtn}
                          onPress={closeQuizModal}
                          accessibilityRole="button"
                          accessibilityLabel="Close quiz review"
                        >
                          <Ionicons name="close" size={20} color={colors.textPrimary} />
                        </TouchableOpacity>
                        <Text style={styles.quizResultScore}>{quizScore}%</Text>
                        <Text style={styles.quizResultSub}>{correct}/{totalQ} correct</Text>
                        <Text style={[styles.quizResultLabel, { color: quizScore >= 70 ? '#059669' : '#d97706' }]}>
                          {quizScore >= 90 ? 'Outstanding!' : quizScore >= 70 ? 'Great job!' : quizScore >= 50 ? 'Good effort!' : 'Keep studying!'}
                        </Text>
                      </View>

                      {/* AI Study Advice */}
                      <View style={[styles.quizAdviceCard, { borderColor: `${classAccent}30` }]}>
                        <View style={styles.quizAdviceHeader}>
                          <Ionicons name="sparkles" size={15} color={classAccent} />
                          <Text style={[styles.quizAdviceTitle, { color: classAccent }]}>Study Tip</Text>
                        </View>
                        {quizAdviceLoading ? (
                          <View style={styles.quizAdviceLoadingRow}>
                            <ActivityIndicator size="small" color={classAccent} />
                            <Text style={styles.quizAdviceLoadingText}>Analyzing your results...</Text>
                          </View>
                        ) : (
                          <Text style={styles.quizAdviceText}>{quizAdvice || 'Review the concepts you missed and try again!'}</Text>
                        )}
                      </View>

                      {/* Section Label */}
                      <View style={styles.quizResultSectionRow}>
                        <Ionicons name="list" size={16} color={colors.textSecondary} />
                        <Text style={styles.quizResultSectionLabel}>Review Answers</Text>
                      </View>

                      {questions.map((q, qi) => {
                        const userAnswer = quizAnswers[qi];
                        const isCorrect = userAnswer === q.correctIndex;
                        const explanationKey = `${activeQuiz.id}-${qi}-${userAnswer ?? 'none'}`;
                        const explanation = answerExplanations[explanationKey];
                        const explanationLoading = explanationLoadingKey === explanationKey;
                        return (
                          <View key={qi} style={[styles.quizReviewCard, { borderColor: isCorrect ? '#D1FAE5' : '#FEE2E2' }]}>
                            <View style={[styles.quizReviewAccent, { backgroundColor: isCorrect ? '#059669' : '#dc2626' }]} />
                            <View style={styles.quizReviewContent}>
                              <View style={styles.quizReviewHeader}>
                                <View style={[styles.quizReviewBadge, { backgroundColor: isCorrect ? '#D1FAE5' : '#FEE2E2' }]}>
                                  <Ionicons name={isCorrect ? 'checkmark-circle' : 'close-circle'} size={16} color={isCorrect ? '#059669' : '#dc2626'} />
                                  <Text style={[styles.quizReviewBadgeText, { color: isCorrect ? '#059669' : '#dc2626' }]}>
                                    {isCorrect ? 'Correct' : 'Incorrect'}
                                  </Text>
                                </View>
                                <Text style={styles.quizReviewQNum}>Question {qi + 1}</Text>
                              </View>
                              <Text style={styles.quizReviewQ}>{q.question}</Text>
                              <View style={styles.quizReviewOptsContainer}>
                                {q.options.map((opt, oi) => {
                                  const isUserPick = userAnswer === oi;
                                  const isCorrectOpt = q.correctIndex === oi;
                                  const isNeutral = !isUserPick && !isCorrectOpt;
                                  return (
                                    <View key={oi} style={[
                                      styles.quizReviewOpt,
                                      isCorrectOpt && { backgroundColor: '#ECFDF5', borderColor: '#059669' },
                                      isUserPick && !isCorrectOpt && { backgroundColor: '#FEF2F2', borderColor: '#dc2626' },
                                      isNeutral && { opacity: 0.6 },
                                    ]}>
                                      <View style={[
                                        styles.quizReviewLetterCircle,
                                        isCorrectOpt && { backgroundColor: '#059669' },
                                        isUserPick && !isCorrectOpt && { backgroundColor: '#dc2626' },
                                      ]}>
                                        <Text style={[
                                          styles.quizReviewOptLetter,
                                          (isCorrectOpt || (isUserPick && !isCorrectOpt)) && { color: 'white' },
                                        ]}>
                                          {['A', 'B', 'C', 'D'][oi]}
                                        </Text>
                                      </View>
                                      <Text style={[
                                        styles.quizReviewOptText,
                                        isCorrectOpt && { color: '#065F46', fontFamily: fonts.semiBold },
                                        isUserPick && !isCorrectOpt && { color: '#991B1B' },
                                      ]}>
                                        {opt}
                                      </Text>
                                      {isCorrectOpt && <Ionicons name="checkmark-circle" size={16} color="#059669" />}
                                      {isUserPick && !isCorrectOpt && <Ionicons name="close-circle" size={16} color="#dc2626" />}
                                      {isUserPick && isCorrectOpt && (
                                        <View style={styles.quizReviewYourAnswer}>
                                          <Text style={styles.quizReviewYourAnswerText}>Your answer</Text>
                                        </View>
                                      )}
                                    </View>
                                  );
                                })}
                              </View>
                              {explanation ? (
                                <View style={[styles.quizExplanationBox, { backgroundColor: `${classAccent}08`, borderColor: `${classAccent}25` }]}>
                                  <Ionicons name="sparkles" size={15} color={classAccent} />
                                  <Text style={[styles.quizExplanationText, { color: classAccent }]}>{explanation}</Text>
                                </View>
                              ) : (
                                <TouchableOpacity
                                  style={[styles.quizExplainBtn, { backgroundColor: `${classAccent}10`, borderColor: `${classAccent}30` }]}
                                  onPress={() => explainQuizQuestion(q, userAnswer, explanationKey)}
                                  disabled={!!explanationLoadingKey}
                                >
                                  {explanationLoading ? (
                                    <ActivityIndicator size="small" color={classAccent} />
                                  ) : (
                                    <Ionicons name="sparkles-outline" size={14} color={classAccent} />
                                  )}
                                  <Text style={[styles.quizExplainBtnText, { color: classAccent }]}>
                                    {explanationLoading ? 'Explaining...' : 'Explain answer'}
                                  </Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          </View>
                        );
                      })}
                    </ScrollView>

                    {/* Sticky Bottom Action Bar */}
                    <View style={styles.quizResultActionBar}>
                      <TouchableOpacity style={styles.quizResultDoneBtn} onPress={closeQuizModal}>
                        <Ionicons name="checkmark" size={18} color={colors.textPrimary} />
                        <Text style={styles.quizResultDoneBtnText}>Done</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={[styles.quizResultRetakeBtn, { backgroundColor: classAccent }]} onPress={retakeQuiz}>
                        <Ionicons name="refresh" size={18} color="white" />
                        <Text style={styles.quizResultRetakeBtnText}>Retake Quiz</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              }

              return (
                <>
                  <View style={styles.quizTopBar}>
                    <TouchableOpacity onPress={closeQuizModal}>
                      <Ionicons name="close" size={24} color={colors.textPrimary} />
                    </TouchableOpacity>
                    <Text style={styles.quizTopTitle}>{activeQuiz.title}</Text>
                    <Text style={styles.quizTopProgress}>{quizCurrentQ + 1}/{totalQ}</Text>
                  </View>

                  <View style={styles.quizProgressBar}>
                    <View style={[styles.quizProgressFill, { width: `${((quizCurrentQ + 1) / totalQ) * 100}%`, backgroundColor: classAccent }]} />
                  </View>

                  <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
                    <Text style={styles.quizQuestionText}>{currentQuestion.question}</Text>

                    <View style={styles.quizOptionsContainer}>
                      {currentQuestion.options.map((option, oi) => {
                        const isSelected = quizAnswers[quizCurrentQ] === oi;
                        const isEliminated = (quizEliminated[quizCurrentQ] || []).includes(oi);
                        return (
                          <TouchableOpacity
                            key={oi}
                            style={[
                              styles.quizOptionBtn,
                              isSelected && { backgroundColor: `${classAccent}15`, borderColor: classAccent, borderWidth: 2 },
                              isEliminated && styles.quizOptionEliminated,
                            ]}
                            onPress={() => selectQuizAnswer(quizCurrentQ, oi)}
                          >
                            <View style={[styles.quizOptionLetter, isSelected && { backgroundColor: classAccent }, isEliminated && styles.quizOptionLetterEliminated]}>
                              <Text style={[styles.quizOptionLetterText, isSelected && { color: 'white' }, isEliminated && styles.quizOptionTextEliminated]}>
                                {['A', 'B', 'C', 'D'][oi]}
                              </Text>
                            </View>
                            <Text style={[styles.quizOptionText, isSelected && { color: classAccent, fontFamily: fonts.semiBold }, isEliminated && styles.quizOptionTextEliminated]}>
                              {option}
                            </Text>
                            <TouchableOpacity
                              style={[styles.quizEliminateBtn, isEliminated && styles.quizEliminateBtnActive]}
                              onPress={() => toggleEliminatedAnswer(quizCurrentQ, oi)}
                              hitSlop={8}
                              accessibilityRole="button"
                              accessibilityLabel={isEliminated ? `Restore answer ${['A', 'B', 'C', 'D'][oi]}` : `Cross out answer ${['A', 'B', 'C', 'D'][oi]}`}
                            >
                              <Ionicons
                                name={isEliminated ? 'close-circle' : 'close-circle-outline'}
                                size={18}
                                color={isEliminated ? '#B45309' : colors.textTertiary}
                              />
                            </TouchableOpacity>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {(() => {
                      const hintText = currentQuestion.hint || dynamicHints[quizCurrentQ];
                      const isRevealed = quizHintsShown.has(quizCurrentQ);
                      if (isRevealed && hintText) {
                        return (
                          <View style={{
                            marginTop: 12, padding: 14, borderRadius: 14,
                            backgroundColor: '#FFF7ED', borderWidth: 1, borderColor: '#FDBA74',
                            flexDirection: 'row', alignItems: 'flex-start', gap: 10,
                          }}>
                            <Ionicons name="bulb" size={18} color="#F59E0B" style={{ marginTop: 1 }} />
                            <Text style={{ flex: 1, fontSize: 13, fontFamily: fonts.regular, color: '#92400E', lineHeight: 19 }}>
                              {hintText}
                            </Text>
                          </View>
                        );
                      }
                      return (
                        <TouchableOpacity
                          style={{
                            marginTop: 12, alignSelf: 'center',
                            flexDirection: 'row', alignItems: 'center', gap: 6,
                            paddingVertical: 8, paddingHorizontal: 16,
                            borderRadius: 20, backgroundColor: '#FFF7ED',
                            borderWidth: 1, borderColor: '#FDE68A',
                            opacity: hintLoading ? 0.6 : 1,
                          }}
                          disabled={hintLoading}
                          onPress={async () => {
                            if (currentQuestion.hint) {
                              setQuizHintsShown(prev => { const n = new Set(prev); n.add(quizCurrentQ); return n; });
                            } else {
                              if (requireAIConsent) {
                                const ok = await requireAIConsent('Quiz Hint');
                                if (!ok) return;
                              }
                              setHintLoading(true);
                              const hint = await generateQuizHint(currentQuestion.question, [...currentQuestion.options]);
                              setDynamicHints(prev => ({ ...prev, [quizCurrentQ]: hint }));
                              setQuizHintsShown(prev => { const n = new Set(prev); n.add(quizCurrentQ); return n; });
                              setHintLoading(false);
                            }
                          }}
                        >
                          <Ionicons name={hintLoading ? 'hourglass-outline' : 'bulb-outline'} size={16} color="#F59E0B" />
                          <Text style={{ fontSize: 13, fontFamily: fonts.medium, color: '#B45309' }}>
                            {hintLoading ? 'Generating hint…' : 'Need a hint?'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })()}
                  </ScrollView>

                  <View style={styles.quizNavRow}>
                    {quizCurrentQ > 0 && (
                      <TouchableOpacity style={[styles.quizNavBtn, { backgroundColor: '#F0E0D0' }]} onPress={() => setQuizCurrentQ((q) => q - 1)}>
                        <Ionicons name="arrow-back" size={16} color={colors.textPrimary} />
                        <Text style={[styles.quizNavBtnText, { color: colors.textPrimary }]}>Back</Text>
                      </TouchableOpacity>
                    )}
                    <View style={{ flex: 1 }} />
                    {isLast ? (
                      <TouchableOpacity
                        style={[styles.quizNavBtn, { backgroundColor: allAnswered ? classAccent : '#D8C8B8' }]}
                        onPress={submitQuiz}
                        disabled={!allAnswered}
                      >
                        <Ionicons name="checkmark-circle" size={16} color="white" />
                        <Text style={styles.quizNavBtnText}>Submit</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={[styles.quizNavBtn, { backgroundColor: quizAnswers[quizCurrentQ] !== null ? classAccent : '#D8C8B8' }]}
                        onPress={() => setQuizCurrentQ((q) => q + 1)}
                        disabled={quizAnswers[quizCurrentQ] === null}
                      >
                        <Text style={styles.quizNavBtnText}>Next</Text>
                        <Ionicons name="arrow-forward" size={16} color="white" />
                      </TouchableOpacity>
                    )}
                  </View>
                </>
              );
            })()}
          </View>
        </View>
      </Modal>

      <Modal
        visible={showEditModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowEditModal(false)}
      >
        <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
          <SheetHeader
            title="Edit Class"
            onCancel={() => setShowEditModal(false)}
            actionLabel="Save"
            onAction={saveClassEdits}
          />
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            automaticallyAdjustKeyboardInsets
          >
            <Text style={styles.modalLabel}>Class Name</Text>
            <TextInput style={styles.modalInput} value={draftTitle} onChangeText={setDraftTitle} />
            <Text style={styles.modalLabel}>Block</Text>
            <TextInput style={styles.modalInput} value={draftBlock} onChangeText={setDraftBlock} />
            <Text style={styles.modalLabel}>Description</Text>
            <TextInput style={styles.modalInput} value={draftDescription} onChangeText={setDraftDescription} />
            <Text style={styles.modalLabel}>Template</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {CLASS_TEMPLATES.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={[styles.filePickChip, draftTemplate === item.id && styles.filePickChipActive]}
                  onPress={() => { select(); setDraftTemplate(item.id); }}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.label} template`}
                  accessibilityState={{ selected: draftTemplate === item.id }}
                >
                  <Text
                    style={[
                      styles.filePickChipText,
                      draftTemplate === item.id && styles.filePickChipTextActive,
                    ]}
                  >
                    {item.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.modalLabel}>Background Image</Text>
            <View style={styles.imagePickerRow}>
              <TouchableOpacity
                style={[styles.imagePickerBtn, { flex: 1, borderColor: `${classAccent}40`, backgroundColor: `${classAccent}10` }]}
                onPress={pickClassBackground}
                accessibilityRole="button"
                accessibilityLabel="Choose Photo"
              >
                <Ionicons name="image" size={16} color={classAccent} />
                <Text style={[styles.imagePickerBtnText, { color: classAccent }]}>Choose Photo</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.imagePickerBtn, { flex: 1, borderColor: '#E5DDD5', backgroundColor: 'white' }]}
                onPress={() => {
                  select();
                  setCoverPermissionMsg(null);
                  setDraftImage(resolveClassImage(undefined, draftTitle.trim() || classData.title));
                }}
                accessibilityRole="button"
                accessibilityLabel="Use Default Cover"
              >
                <Ionicons name="sparkles-outline" size={15} color={colors.textSecondary} />
                <Text style={[styles.imagePickerBtnText, { color: colors.textPrimary }]}>Use Default Cover</Text>
              </TouchableOpacity>
            </View>
            <PermissionDeniedBanner message={coverPermissionMsg} style={{ marginBottom: 10 }} />
            <ClassCover
              image={resolveClassImage(draftImage, draftTitle || classData.title)}
              title={draftTitle || classData.title}
              style={styles.editImagePreview}
              iconSize="small"
            />

            <Text style={styles.modalLabel}>Theme Color</Text>
            <View style={styles.colorGrid}>
              {themeColorChoices.map(({ hex, label }) => (
                <TouchableOpacity
                  key={hex}
                  style={[styles.colorSwatch, { backgroundColor: hex }, draftColor === hex && styles.colorSwatchActive]}
                  onPress={() => { select(); setDraftColor(hex); }}
                >
                  {draftColor === hex && (
                    <Ionicons name="checkmark" size={16} color="white" />
                  )}
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity style={[styles.modalSaveBtn, { backgroundColor: draftColor || classAccent }]} onPress={saveClassEdits}>
              <Text style={styles.modalSaveBtnText}>Save Changes</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>

      <ShortSheet
        visible={showUnitEditModal}
        onClose={() => setShowUnitEditModal(false)}
        title="Edit Unit"
        actionLabel="Save"
        onAction={saveUnitEdits}
      >
        <Text style={styles.modalLabel}>Unit Title</Text>
        <TextInput style={styles.modalInput} value={unitDraftTitle} onChangeText={setUnitDraftTitle} />
        <Text style={styles.modalLabel}>Exam Date</Text>
        <TextInput style={styles.modalInput} value={unitDraftExamDate} onChangeText={setUnitDraftExamDate} placeholder="Ex: 05/10/2026" />
        <Text style={styles.modalLabel}>Days Left</Text>
        <TextInput
          style={styles.modalInput}
          value={unitDraftDaysLeft}
          onChangeText={setUnitDraftDaysLeft}
          placeholder="Ex: 28"
          keyboardType="number-pad"
        />
      </ShortSheet>

      <ShortSheet
        visible={showBlockEditModal}
        onClose={() => setShowBlockEditModal(false)}
        title="Change Block"
        actionLabel="Save"
        onAction={saveBlockEdit}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {['Block 1', 'Block 2', 'Block 3', 'Block 4', 'Block 5', 'Block 6', 'Block 7', 'Block 8'].map((block) => (
            <TouchableOpacity
              key={block}
              style={[styles.filePickChip, draftBlock === block && styles.filePickChipActive]}
              onPress={() => { select(); setDraftBlock(block); }}
            >
              <Text style={[styles.filePickChipText, draftBlock === block && styles.filePickChipTextActive]}>{block}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </ShortSheet>

      <Modal
        visible={showInviteModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowInviteModal(false)}
      >
        <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
          <SheetHeader
            title="Invite Classmates"
            cancelLabel="Done"
            onCancel={() => setShowInviteModal(false)}
          />
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.inviteLabel}>Share this custom class code:</Text>
            <View style={styles.codeCard}>
              <Ionicons name="key" size={18} color={classAccent} />
              <Text style={[styles.codeCardText, { color: classAccent }]}>{classData.classCode}</Text>
            </View>

            {copyStatus.length > 0 && <Text style={styles.copyStatus}>{copyStatus}</Text>}

            <View style={styles.inviteActions}>
              <AnimatedPressable style={styles.inviteActionBtn} onPress={copyClassCode} scaleDown={0.92}>
                <Animated.View style={{ transform: [{ scale: copyIconScale }] }}>
                  <Ionicons name={copyIconDone ? 'checkmark-circle' : 'copy-outline'} size={16} color={copyIconDone ? '#059669' : classAccent} />
                </Animated.View>
                <Text style={[styles.inviteActionText, { color: copyIconDone ? '#059669' : classAccent }]}>
                  {copyIconDone ? 'Copied!' : 'Copy Code'}
                </Text>
              </AnimatedPressable>
              <TouchableOpacity style={styles.inviteActionBtn} onPress={async () => {
                await Share.share({
                  message: `Join my class "${classData.title}" on Citadel! Use code: ${classData.classCode}`,
                });
              }}>
                <Ionicons name="share-outline" size={16} color={classAccent} />
                <Text style={[styles.inviteActionText, { color: classAccent }]}>Share</Text>
              </TouchableOpacity>
            </View>

            {friendsDirectory.length > 0 && (
              <View style={styles.friendsSection}>
                <Text style={styles.sosSectionLabel}>Or invite a friend:</Text>
                <View style={{ marginTop: 8 }}>
                  {friendsDirectory.map((friend) => {
                    const isSent = invitedFriends.includes(friend.id);
                    return (
                      <View key={friend.id} style={styles.friendRow}>
                        <View style={[styles.friendAvatar, { backgroundColor: friend.color + '20' }]}>
                          <Text style={[styles.friendInitial, { color: friend.color }]}>{friend.name.charAt(0)}</Text>
                        </View>
                        <Text style={styles.friendName}>{friend.name}</Text>
                        <TouchableOpacity
                          style={[styles.friendInviteBtn, isSent && styles.friendInviteBtnSent]}
                          onPress={() => {
                            if (!isSent) {
                              success();
                              setInvitedFriends((prev) => [...prev, friend.id]);
                              if (onSendClassInvite) {
                                onSendClassInvite(friend.id, [classData]);
                              }
                            }
                          }}
                          activeOpacity={0.7}
                        >
                          <Text style={[styles.friendInviteText, isSent && styles.friendInviteTextSent]}>
                            {isSent ? 'Sent' : 'Invite'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      </Modal>

      <Modal
        visible={showClassmatesModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowClassmatesModal(false)}
      >
        <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
          <SheetHeader
            title={`Classmates (${classmatesList.length})`}
            cancelLabel="Done"
            onCancel={() => setShowClassmatesModal(false)}
          />
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.classmatesSub}>Everyone currently in this class.</Text>

            <View style={{ marginTop: 4 }}>
              {classmatesList.length === 0 ? (
                <Text style={[styles.classmatesSub, { marginTop: 12 }]}>No classmates found yet.</Text>
              ) : (
                classmatesList.map((member) => (
                  <TouchableOpacity
                    key={member.id}
                    style={styles.classmateRow}
                    onPress={() => { setShowClassmatesModal(false); onPersonOpen?.(member.name); }}
                    activeOpacity={0.7}
                  >
                    {member.avatarUrl ? (
                      <Image source={{ uri: member.avatarUrl }} style={styles.classmateAvatar} />
                    ) : (
                      <View style={[styles.classmateAvatar, { backgroundColor: `${classAccent}16` }]}>
                        <Ionicons name="person" size={16} color={classAccent} />
                      </View>
                    )}
                    <Text style={styles.classmateName}>{member.name}</Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))
              )}
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Scan-to-Unit Picker Sheet */}
      <ShortSheet
        visible={showScanUnitPicker && !!pendingScanNote}
        onClose={() => { setShowScanUnitPicker(false); onClearPendingScanNote?.(); }}
        title="Add Note to Unit"
        actionLabel="Add"
        onAction={confirmScanToUnit}
        actionDisabled={(!scanPickerUnitId || !scanPickerSubUnitId) && !scanNewUnitTitle.trim()}
      >
        <Text style={scanToUnitStyles.sub}>"{pendingScanNote?.title}" — choose where to save it</Text>
        {scanPickerSuggesting && (
          <Text style={[scanToUnitStyles.sub, { marginTop: -4, marginBottom: 10, fontStyle: 'italic' }]}>
            Finding the best unit...
          </Text>
        )}

        {classData.units.length > 0 ? (
          <View>
            <Text style={scanToUnitStyles.label}>Unit</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {classData.units.map((unit) => (
                <TouchableOpacity
                  key={unit.id}
                  style={[scanToUnitStyles.chip, scanPickerUnitId === unit.id && scanToUnitStyles.chipActive]}
                  onPress={() => {
                    select();
                    scanPickerUserTouchedRef.current = true;
                    setScanPickerUnitId(unit.id);
                    setScanPickerSubUnitId(unit.subUnits[0]?.id || null);
                  }}
                >
                  <Text style={[scanToUnitStyles.chipText, scanPickerUnitId === unit.id && scanToUnitStyles.chipTextActive]}>{unit.title}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {scanPickerUnitId && (() => {
              const unit = classData.units.find(u => u.id === scanPickerUnitId);
              if (!unit || unit.subUnits.length === 0) return null;
              return (
                <View style={{ marginTop: 14 }}>
                  <Text style={scanToUnitStyles.label}>Section</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {unit.subUnits.map((sub) => (
                      <TouchableOpacity
                        key={sub.id}
                        style={[scanToUnitStyles.chip, scanPickerSubUnitId === sub.id && scanToUnitStyles.chipActive]}
                        onPress={() => { select(); scanPickerUserTouchedRef.current = true; setScanPickerSubUnitId(sub.id); }}
                      >
                        <Text style={[scanToUnitStyles.chipText, scanPickerSubUnitId === sub.id && scanToUnitStyles.chipTextActive]}>{sub.title}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              );
            })()}
          </View>
        ) : (
          <View>
            <Text style={scanToUnitStyles.label}>No units yet — create one</Text>
            <TextInput
              style={scanToUnitStyles.input}
              placeholder="Unit name (e.g. Unit 1: Basics)"
              placeholderTextColor="#B8A090"
              value={scanNewUnitTitle}
              onChangeText={(text) => {
                scanPickerUserTouchedRef.current = true;
                setScanNewUnitTitle(text);
              }}
              autoFocus
            />
          </View>
        )}
      </ShortSheet>

      {/* Auto-Sort Capture Modal */}
      <Modal
        visible={showAutoSortCapture}
        transparent
        animationType="slide"
        onDismiss={flushPendingAutoSortResults}
        onRequestClose={() => { showAutoSortCaptureRef.current = false; setShowAutoSortCapture(false); setAutoSortPages([]); }}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: 'white', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, maxHeight: '80%' }}>
            <View style={{ width: 36, height: 4, backgroundColor: '#E0D0C8', borderRadius: 2, alignSelf: 'center', marginBottom: 16 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <Ionicons name="sparkles" size={20} color={classAccent} />
              <Text style={{ color: colors.textPrimary, fontFamily: fonts.bold, fontSize: 20 }}>Auto-Sort Notes</Text>
            </View>
            <Text style={{ color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 13, marginBottom: 20 }}>
              Capture photos of notes — each will be scanned and sorted into the right unit automatically.
            </Text>

            {/* Capture buttons */}
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
              <TouchableOpacity
                style={{ flex: 1, backgroundColor: '#FFF5ED', borderWidth: 2, borderColor: '#F0E0D0', borderRadius: 18, paddingVertical: 16, alignItems: 'center', gap: 6 }}
                onPress={autoSortCaptureFromCamera}
              >
                <Ionicons name="camera" size={24} color={colors.maroon} />
                <Text style={{ color: colors.textPrimary, fontFamily: fonts.semiBold, fontSize: 13 }}>Camera</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ flex: 1, backgroundColor: '#FFF5ED', borderWidth: 2, borderColor: '#F0E0D0', borderRadius: 18, paddingVertical: 16, alignItems: 'center', gap: 6 }}
                onPress={autoSortCaptureFromLibrary}
              >
                <Ionicons name="images" size={24} color={colors.maroon} />
                <Text style={{ color: colors.textPrimary, fontFamily: fonts.semiBold, fontSize: 13 }}>Photos</Text>
              </TouchableOpacity>
            </View>

            <PermissionDeniedBanner message={autoSortPermissionMsg} style={{ marginBottom: 12 }} />

            {/* Staged pages */}
            {autoSortPages.length > 0 && (
              <View style={{ marginBottom: 16 }}>
                <Text style={{ color: colors.textTertiary, fontFamily: fonts.semiBold, fontSize: 12, marginBottom: 8 }}>
                  {autoSortPages.length} {autoSortPages.length === 1 ? 'note' : 'notes'} captured
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {autoSortPages.map((page, i) => (
                    <View key={i} style={{ position: 'relative' }}>
                      <Image source={{ uri: page.uri }} style={{ width: 64, height: 84, borderRadius: 8, backgroundColor: '#FFF5ED' }} />
                      <View style={{ position: 'absolute', top: 2, left: 2, backgroundColor: `${classAccent}12`, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 }}>
                        <Text style={{ color: classAccent, fontFamily: fonts.bold, fontSize: 9 }}>P{i + 1}</Text>
                      </View>
                      <TouchableOpacity
                        style={{ position: 'absolute', top: -4, right: -4, backgroundColor: '#EF4444', borderRadius: 10, width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }}
                        onPress={() => setAutoSortPages((prev) => prev.filter((_, idx) => idx !== i))}
                      >
                        <Ionicons name="close" size={12} color="#FFF" />
                      </TouchableOpacity>
                    </View>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Actions */}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                style={{ flex: 1, backgroundColor: '#FFF5ED', borderWidth: 2, borderColor: '#F0E0D0', paddingVertical: 14, borderRadius: 14, alignItems: 'center' }}
                onPress={() => { setShowAutoSortCapture(false); setAutoSortPages([]); }}
              >
                <Text style={{ color: colors.textSecondary, fontFamily: fonts.semiBold, fontSize: 14 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ flex: 2, backgroundColor: autoSortPages.length > 0 ? classAccent : '#D8C8B8', paddingVertical: 14, borderRadius: 14, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 6 }}
                onPress={handleAutoSort}
                disabled={autoSortPages.length === 0}
              >
                <Ionicons name="sparkles" size={16} color="white" />
                <Text style={{ color: 'white', fontFamily: fonts.bold, fontSize: 14 }}>
                  Auto-Sort {autoSortPages.length > 0 ? `${autoSortPages.length} ${autoSortPages.length === 1 ? 'Note' : 'Notes'}` : ''}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Auto-Sort Processing Overlay */}
      <AIWorkingSteps
        visible={autoSortProcessing}
        finished={autoSortFinished}
        overlay
        title="Sorting your notes"
        steps={[
          `Reading ${autoSortTotal} ${autoSortTotal === 1 ? 'note' : 'notes'}`,
          'Matching to units',
          'Placing each note',
        ]}
        activeStep={autoSortProgress.step}
        subtitle={autoSortProgress.total > 0 ? `${autoSortProgress.current} of ${autoSortProgress.total}` : undefined}
      />

      {/* Auto-Sort Results Modal */}
      {autoSortResults && !autoSortProcessing && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center', zIndex: 9999 }}>
          <View style={{ backgroundColor: '#FFF8F2', borderRadius: 28, padding: 24, width: '85%', maxWidth: 360, maxHeight: '70%' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 }}>
              <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: '#D1FAE5', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="checkmark-circle" size={20} color="#059669" />
              </View>
              <Text style={{ color: colors.textPrimary, fontFamily: fonts.bold, fontSize: 18 }}>Notes Sorted!</Text>
            </View>
            <ScrollView style={{ maxHeight: 300 }}>
              {autoSortResults.map((r, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: i < autoSortResults.length - 1 ? 1 : 0, borderBottomColor: '#FFF5ED', gap: 10 }}>
                  <Ionicons name="document-text" size={18} color={colors.textTertiary} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.textPrimary, fontFamily: fonts.semiBold, fontSize: 14 }} numberOfLines={1}>{r.noteTitle}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                      <Ionicons name="folder-open" size={12} color={colors.textTertiary} />
                      <Text style={{ color: colors.textSecondary, fontFamily: fonts.regular, fontSize: 12 }}>{r.unitTitle}</Text>
                      {r.isNew && (
                        <View style={{ backgroundColor: `${classAccent}12`, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, marginLeft: 4 }}>
                          <Text style={{ color: classAccent, fontFamily: fonts.bold, fontSize: 9 }}>NEW</Text>
                        </View>
                      )}
                    </View>
                  </View>
                </View>
              ))}
            </ScrollView>
            <TouchableOpacity
              style={{ backgroundColor: classAccent, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: 16 }}
              onPress={() => setAutoSortResults(null)}
            >
              <Text style={{ color: 'white', fontFamily: fonts.bold, fontSize: 15 }}>Done ✓</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {pickingImage && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.3)', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <View style={{ backgroundColor: 'white', borderRadius: 20, padding: 24, alignItems: 'center', gap: 12 }}>
            <ActivityIndicator size="large" color={colors.maroon} />
            <Text style={{ fontSize: 14, fontFamily: fonts.medium, color: colors.textPrimary }}>Opening photos...</Text>
          </View>
        </View>
      )}

      <View style={[styles.heroBarWrap, { height: barHeight + 16 }]} pointerEvents="box-none">
        <Animated.View
          style={[
            styles.heroBarBg,
            {
              height: barHeight + 16,
              opacity: compactBarOpacity,
            },
          ]}
          pointerEvents="none"
        >
          {reduceTransparency ? (
            <View style={[styles.heroBarBlurBodySolid, { height: barHeight }]} />
          ) : useLiquidGlass ? (
            <GlassView glassEffectStyle="regular" style={[styles.heroBarBlurBody, { height: barHeight }]} />
          ) : (
            <BlurView
              tint="systemChromeMaterial"
              intensity={45}
              style={[styles.heroBarBlurBody, { height: barHeight }]}
            />
          )}
          <LinearGradient
            colors={
              reduceTransparency
                ? ['#fffaf5', 'rgba(255,250,245,0)']
                : ['rgba(255,250,245,0.72)', 'rgba(255,250,245,0)']
            }
            style={[styles.heroBarEdgeMask, { top: barHeight }]}
            pointerEvents="none"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.heroBarTitleWrap,
            {
              top: insets.top + 6,
              height: effectiveButtonSize,
              opacity: compactBarOpacity,
            },
          ]}
          pointerEvents="none"
        >
          <Text
            style={styles.heroBarTitleCentered}
            numberOfLines={1}
            ellipsizeMode="tail"
            maxFontSizeMultiplier={1.4}
          >
            {classData.title}
          </Text>
        </Animated.View>

        <View
          style={[styles.heroButtonLeft, { top: insets.top + 6 }]}
          pointerEvents="box-none"
          onLayout={(e) => {
            const h = Math.ceil(e.nativeEvent.layout.height);
            if (h > headerButtonSize) setHeaderButtonSize(h);
          }}
        >
          <GlassIconButton
            icon="chevron-back"
            sfSymbol="chevron.left"
            haptic="light"
            onPress={onBack}
            accessibilityLabel="Back"
          />
        </View>

        <View
          style={[styles.heroButtonRight, { top: insets.top + 6 }]}
          pointerEvents="box-none"
          onLayout={(e) => {
            const h = Math.ceil(e.nativeEvent.layout.height);
            if (h > headerButtonSize) setHeaderButtonSize(h);
          }}
        >
          <GlassIconButton
            icon="pencil"
            sfSymbol="pencil"
            haptic="light"
            onPress={openEditModal}
            accessibilityLabel="Edit Class"
          />
        </View>
      </View>
          </View>
        </EdgeSwipeBack>
      </SwipeBackUnderlay>
      {selectedUnit && (
        <View style={StyleSheet.absoluteFill}>
          {renderUnitView()}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF8F2' },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 24 },

  hero: { height: 300, width: '100%', backgroundColor: '#111111', overflow: 'visible' },
  heroOverscrollBack: {
    position: 'absolute',
    top: -400,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#111111',
  },
  heroMedia: { ...StyleSheet.absoluteFill },
  heroImage: { ...StyleSheet.absoluteFill },
  heroOverlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.28)' },
  heroBarWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
  },
  heroBarBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  heroBarBlurBody: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  heroBarBlurBodySolid: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: '#fffaf5',
  },
  heroBarEdgeMask: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 16,
  },
  heroBar: {
    position: 'absolute',
    top: 48,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 20,
  },
  heroBarTitleWrap: {
    position: 'absolute',
    left: 72,
    right: 72,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  heroBarTitleCentered: {
    textAlign: 'center',
    fontFamily: fonts.semiBold,
    fontSize: 17,
    color: colors.textPrimary,
  },
  heroBarTitle: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fonts.semiBold,
    fontSize: 17,
    color: colors.textPrimary,
    marginHorizontal: 12,
  },
  heroButtonLeft: {
    position: 'absolute',
    left: 16,
    zIndex: 21,
  },
  heroButtonRight: {
    position: 'absolute',
    right: 16,
    zIndex: 21,
  },
  heroBtns: { flexDirection: 'row', gap: 8 },
  heroRightSpacer: { width: 44 },
  heroTutorialWrap: {
    marginTop: -78,
    paddingHorizontal: 24,
    zIndex: 3,
  },

  sheet: {
    backgroundColor: '#FFF8F2',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    marginTop: -28,
    zIndex: 2,
    paddingHorizontal: 24,
    paddingTop: 32,
    paddingBottom: 24,
  },
  sheetWithTutorial: {
    marginTop: -10,
    paddingTop: 40,
  },
  courseTitle: { fontSize: 26, fontFamily: fonts.bold, color: colors.textPrimary, letterSpacing: -0.5 },
  badgeRow: { flexDirection: 'row', gap: 10, marginTop: 10, flexWrap: 'wrap' },
  badge: { backgroundColor: '#FFF5ED', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 2, borderColor: '#F0E0D0' },
  badgeText: { fontSize: 12, fontFamily: fonts.semiBold, color: colors.textSecondary },
  codePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: `${colors.maroon}10`,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  codeText: { fontSize: 12, fontFamily: fonts.bold, color: colors.maroon },
  stats: { flexDirection: 'row', gap: 20, marginTop: 20, flexWrap: 'wrap' },
  stat: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statPressable: { paddingVertical: 2 },
  statText: { fontSize: 12, color: colors.textSecondary, fontFamily: fonts.medium },
  desc: { fontSize: 14, color: colors.textSecondary, marginTop: 24, lineHeight: 22, fontFamily: fonts.regular },
  descBold: { fontFamily: fonts.bold, color: colors.textPrimary },
  apPracticeSection: {
    marginTop: 18,
    gap: 8,
  },
  apPracticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  apPracticeHistory: {
    gap: 6,
  },
  apPracticeIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  apPracticeText: {
    flex: 1,
    minWidth: 0,
  },
  apPracticeTitle: {
    fontSize: 14,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
  },
  apPracticeBody: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 17,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
  },
  apSetupSub: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginBottom: 6,
  },
  apSetupChipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 6,
  },
  apSetupUnits: {
    maxHeight: 230,
  },
  apSetupEmpty: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    paddingVertical: 10,
  },
  apUnitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'white',
    borderWidth: 1.5,
    borderColor: '#F0E0D0',
    borderRadius: 16,
    padding: 12,
    marginBottom: 8,
  },
  apUnitCheck: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#D8C8B8',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF8F2',
  },
  apUnitText: {
    flex: 1,
    minWidth: 0,
  },
  apUnitTitle: {
    fontSize: 13,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
  },
  apUnitMeta: {
    marginTop: 2,
    fontSize: 11,
    fontFamily: fonts.regular,
    color: colors.textTertiary,
  },

  emptyBox: { backgroundColor: 'white', borderRadius: 28, padding: 24, alignItems: 'center', marginTop: 24, borderWidth: 2, borderColor: '#F0E0D0' },
  emptyTitle: { fontSize: 16, fontFamily: fonts.bold, color: colors.textPrimary, marginTop: 12 },
  emptyText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center', marginTop: 8, lineHeight: 20, fontFamily: fonts.regular },
  inviteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
    height: 46,
    paddingHorizontal: 24,
    backgroundColor: colors.maroon,
    borderRadius: 18,
  },
  inviteBtnText: { fontSize: 14, fontFamily: fonts.semiBold, color: 'white' },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 28,
    marginBottom: 14,
  },
  sectionHeaderStack: { marginHorizontal: 24, marginTop: 18, marginBottom: 10 },
  sectionTitle: { fontSize: 20, fontFamily: fonts.bold, color: colors.textPrimary, letterSpacing: -0.3 },
  sectionSub: { marginTop: 4, fontSize: 12, color: colors.textSecondary, fontFamily: fonts.regular },
  addUnitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.maroon,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 38,
  },
  addUnitBtnText: { fontSize: 12, fontFamily: fonts.bold, color: 'white' },

  unitsRow: { gap: 12, paddingRight: 24 },
  unitCard: {
    width: 226,
    backgroundColor: 'white',
    borderRadius: 24,
    padding: 16,
    borderWidth: 2,
    borderColor: '#F0E0D0',
  },
  unitCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  unitCardTitle: { fontSize: 16, fontFamily: fonts.bold, color: colors.textPrimary, flex: 1, marginRight: 8 },
  unitCardActions: { flexDirection: 'row', gap: 6 },
  unitCardActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 12,
    backgroundColor: '#FFF5ED',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unitCardBody: { marginTop: 10 },
  unitCardDaysPill: {
    alignSelf: 'flex-start',
    backgroundColor: `${colors.maroon}12`,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  unitCardDaysText: { fontSize: 12, color: colors.maroon, fontFamily: fonts.bold },
  unitCardMeta: { fontSize: 12, color: colors.textSecondary, marginTop: 8, fontFamily: fonts.medium },
  unitCardFooter: { marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  unitCardExam: { fontSize: 12, color: colors.textTertiary, fontFamily: fonts.medium },

  emptyUnits: { alignItems: 'center', paddingVertical: 32, backgroundColor: 'white', borderRadius: 28, borderWidth: 2, borderColor: '#F0E0D0' },
  emptyUnitsText: { fontSize: 14, color: colors.textSecondary, marginTop: 8, fontFamily: fonts.medium },
  addUnitInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
    height: 42,
    paddingHorizontal: 20,
    backgroundColor: colors.maroon,
    borderRadius: 18,
  },

  unitHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 76,
    paddingRight: 24,
    paddingTop: 56,
    paddingBottom: 16,
  },
  unitHeaderText: { flex: 1 },
  unitTitle: { fontSize: 24, fontFamily: fonts.bold, color: colors.textPrimary, letterSpacing: -0.5 },
  unitMeta: { fontSize: 13, color: colors.textSecondary, marginTop: 2, fontFamily: fonts.regular },
  unitOverviewCard: {
    marginHorizontal: 24,
    backgroundColor: 'white',
    borderRadius: 24,
    padding: 18,
    borderWidth: 2,
    borderColor: '#F0E0D0',
  },
  unitOverviewTitle: { fontSize: 16, fontFamily: fonts.bold, color: colors.textPrimary },
  progressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 10 },
  progressValue: { fontSize: 26, fontFamily: fonts.bold, color: colors.maroon },
  progressSub: { fontSize: 12, color: colors.textSecondary, fontFamily: fonts.medium },
  progressTrack: { height: 8, backgroundColor: '#F0E0D0', borderRadius: 999, marginTop: 10, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: colors.maroon, borderRadius: 999 },
  unitStatsRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  unitStatCard: { flex: 1, backgroundColor: '#FFF5ED', borderRadius: 16, padding: 10, alignItems: 'center' },
  unitStatValue: { fontSize: 16, fontFamily: fonts.bold, color: colors.textPrimary, marginTop: 4 },
  unitStatLabel: { fontSize: 10, color: colors.textSecondary, fontFamily: fonts.medium },

  subUnitCard: {
    backgroundColor: 'white',
    borderRadius: 24,
    padding: 16,
    marginBottom: 12,
    marginHorizontal: 24,
    borderWidth: 2,
    borderColor: '#F0E0D0',
  },
  subUnitHeader: { flexDirection: 'row', alignItems: 'center' },
  checkbox: {
    width: 26,
    height: 26,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#E0D0C0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxDone: { backgroundColor: colors.maroon, borderColor: colors.maroon },
  subUnitInfo: { flex: 1, marginLeft: 10 },
  subUnitTitle: { fontSize: 14, fontFamily: fonts.bold, color: colors.textPrimary },
  subUnitCount: { fontSize: 11, color: colors.textSecondary, marginTop: 2, fontFamily: fonts.regular },
  subUnitActionsRow: { marginTop: 10, flexDirection: 'row', gap: 8 },
  subUnitAction: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 36,
    borderRadius: 14,
    backgroundColor: `${colors.maroon}12`,
    paddingHorizontal: 10,
  },
  subUnitActionDisabled: { backgroundColor: '#FFF5ED' },
  subUnitActionText: { fontSize: 12, color: colors.maroon, fontFamily: fonts.bold },
  subUnitActionTextDisabled: { color: colors.textTertiary },

  notesList: { marginTop: 12, gap: 8 },
  noteCard: { backgroundColor: '#FFF5ED', borderRadius: 16, padding: 12 },
  noteTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  noteTitle: { fontSize: 14, fontFamily: fonts.semiBold, color: colors.textPrimary, flex: 1, marginRight: 8 },
  noteAuthorPill: {
    fontSize: 10,
    fontFamily: fonts.bold,
    color: colors.maroon,
    backgroundColor: `${colors.maroon}12`,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  noteMeta: { fontSize: 11, color: colors.textTertiary, marginTop: 4, fontFamily: fonts.regular },
  noteContent: { fontSize: 12, color: colors.textSecondary, marginTop: 8, lineHeight: 18, fontFamily: fonts.regular },
  noteTapHint: { marginTop: 8, fontSize: 10, color: colors.maroon, fontFamily: fonts.bold },
  emptySectionHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    backgroundColor: '#FFF5ED',
    borderRadius: 14,
    padding: 10,
  },
  emptySectionText: { fontSize: 12, color: colors.textSecondary, flex: 1, fontFamily: fonts.regular },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalBackdropCentered: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: { backgroundColor: '#FFF8F2', borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 22, paddingBottom: 30 },
  inviteCard: { width: '100%', backgroundColor: '#FFF8F2', borderRadius: 28, padding: 22 },
  noteModalCard: { width: '100%', backgroundColor: '#FFF8F2', borderRadius: 28, padding: 22, maxHeight: '88%' },
  classmatesCard: { width: '100%', backgroundColor: '#FFF8F2', borderRadius: 28, padding: 22, maxHeight: '84%' },
  classmatesSub: { fontSize: 12, color: colors.textSecondary, marginBottom: 12, fontFamily: fonts.regular },
  classmatesList: { maxHeight: 360 },
  classmateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F0E0D0',
  },
  classmateAvatar: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  classmateName: { fontSize: 14, color: colors.textPrimary, fontFamily: fonts.semiBold },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  modalTitle: { fontSize: 22, fontFamily: fonts.bold, color: colors.textPrimary, letterSpacing: -0.3 },
  modalLabel: { fontSize: 12, color: colors.textSecondary, fontFamily: fonts.bold, marginTop: 8, marginBottom: 6 },
  modalInput: {
    height: 50,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    backgroundColor: 'white',
    paddingHorizontal: 14,
    fontSize: 14,
    color: colors.textPrimary,
    fontFamily: fonts.medium,
  },
  modalInputMultiline: {
    minHeight: 92,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    backgroundColor: 'white',
    paddingHorizontal: 14,
    paddingTop: 10,
    fontSize: 14,
    color: colors.textPrimary,
    textAlignVertical: 'top',
    fontFamily: fonts.medium,
  },
  modalSaveBtn: {
    flexDirection: 'row',
    marginTop: 16,
    height: 52,
    borderRadius: 20,
    backgroundColor: colors.maroon,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  modalSaveBtnDisabled: { backgroundColor: '#D8C8B8' },
  modalSaveBtnText: { color: 'white', fontSize: 15, fontFamily: fonts.bold },

  noteMethodRow: { flexDirection: 'row', gap: 8, marginTop: 6, marginBottom: 8 },
  noteMethodBtn: {
    flex: 1,
    height: 40,
    borderRadius: 16,
    backgroundColor: '#FFF5ED',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#F0E0D0',
  },
  noteMethodBtnActive: { backgroundColor: colors.maroon, borderColor: colors.maroon },
  noteMethodText: { fontSize: 12, color: colors.textSecondary, fontFamily: fonts.bold },
  noteMethodTextActive: { color: 'white' },

  sourceActionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 2,
    backgroundColor: 'white',
    marginTop: 8,
  },
  sourceActionIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourceActionTitle: { fontSize: 14, fontFamily: fonts.bold, color: colors.textPrimary },
  sourceActionSub: { fontSize: 12, fontFamily: fonts.regular, color: colors.textSecondary, marginTop: 2 },

  uploadedFileBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#FFF5ED',
    borderWidth: 1,
    borderColor: '#F0E0D0',
    marginBottom: 8,
  },
  uploadedFileText: { fontSize: 12, fontFamily: fonts.semiBold, flex: 1 },

  scanOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 999,
  },
  scanOverlayCard: {
    backgroundColor: 'white',
    borderRadius: 24,
    padding: 32,
    alignItems: 'center',
    gap: 12,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 20,
    elevation: 10,
  },
  scanOverlayTitle: { fontSize: 16, fontFamily: fonts.bold, color: colors.textPrimary },
  scanOverlaySub: { fontSize: 13, fontFamily: fonts.regular, color: colors.textSecondary, textAlign: 'center' },

  sourceRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  sourceChip: {
    flex: 1,
    height: 36,
    borderRadius: 14,
    backgroundColor: '#FFF5ED',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#F0E0D0',
  },
  sourceChipActive: { backgroundColor: `${colors.maroon}15`, borderWidth: 2, borderColor: `${colors.maroon}40` },
  sourceChipText: { fontSize: 12, color: colors.textSecondary, fontFamily: fonts.bold },
  sourceChipTextActive: { color: colors.maroon },
  filePickRow: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  filePickChip: {
    maxWidth: 180,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    backgroundColor: 'white',
  },
  filePickChipActive: { borderColor: colors.maroon, backgroundColor: `${colors.maroon}12` },
  filePickChipText: { fontSize: 12, color: colors.textSecondary, fontFamily: fonts.semiBold },
  filePickChipTextActive: { color: colors.maroon },
  phonePickBtn: {
    height: 40,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: `${colors.maroon}40`,
    backgroundColor: `${colors.maroon}10`,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  phonePickBtnText: { color: colors.maroon, fontSize: 12, fontFamily: fonts.bold },
  sourceHint: { fontSize: 12, color: colors.textSecondary, marginTop: 8, lineHeight: 18, fontFamily: fonts.regular },

  mergeHint: { fontSize: 12, color: colors.textSecondary, lineHeight: 18, marginBottom: 10, fontFamily: fonts.regular },
  mergeList: { maxHeight: 220 },
  mergeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F0E0D0',
  },
  mergeCheckbox: {
    width: 24,
    height: 24,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#E0D0C0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mergeCheckboxActive: { borderColor: colors.maroon, backgroundColor: colors.maroon },
  mergeItemInfo: { flex: 1 },
  mergeItemTitle: { fontSize: 13, color: colors.textPrimary, fontFamily: fonts.bold },
  mergeItemMeta: { fontSize: 11, color: colors.textSecondary, marginTop: 2, fontFamily: fonts.regular },
  detailNoteTitle: { fontSize: 16, fontFamily: fonts.bold, color: colors.textPrimary, marginTop: 4 },
  detailNoteMeta: { fontSize: 12, color: colors.textSecondary, marginTop: 4, fontFamily: fonts.regular },
  detailNoteScroll: { marginTop: 10, maxHeight: 180, borderRadius: 16, backgroundColor: '#FFF5ED', padding: 12 },
  detailNoteBody: { fontSize: 13, color: colors.textPrimary, lineHeight: 20, fontFamily: fonts.regular },
  noteActionStatus: { marginTop: 10, fontSize: 12, color: '#047857', fontFamily: fonts.bold },
  noteActionsRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  noteActionBtn: {
    flex: 1,
    height: 40,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: `${colors.maroon}35`,
    backgroundColor: `${colors.maroon}10`,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    flexDirection: 'row',
  },
  noteActionText: { fontSize: 12, fontFamily: fonts.bold, color: colors.maroon },

  imagePickerRow: {
    marginTop: 4,
    flexDirection: 'row',
    gap: 10,
  },
  imagePickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 44,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: `${colors.maroon}40`,
    backgroundColor: `${colors.maroon}10`,
  },
  imagePickerBtnText: { color: colors.maroon, fontSize: 13, fontFamily: fonts.bold },
  editImagePreview: { marginTop: 8, width: '100%', height: 100, borderRadius: 16, backgroundColor: '#FFF5ED' },
  colorRow: { flexDirection: 'row', gap: 12, marginTop: 8 },
  colorDot: { width: 30, height: 30, borderRadius: 12, borderWidth: 3, borderColor: 'transparent' },
  colorDotActive: { borderColor: '#111' },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
  },
  colorSwatch: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.5,
    borderColor: 'transparent',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
  },
  colorSwatchActive: {
    borderColor: '#111',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    transform: [{ scale: 1.08 }],
  },

  inviteLabel: { fontSize: 13, color: colors.textSecondary, marginTop: 4, fontFamily: fonts.regular },
  codeCard: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFF5ED',
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderWidth: 2,
    borderColor: '#F0E0D0',
  },
  codeCardText: { fontSize: 20, letterSpacing: 1, fontFamily: fonts.bold, color: colors.maroon },
  copyStatus: { marginTop: 10, fontSize: 12, color: '#047857', fontFamily: fonts.semiBold },
  inviteActions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  inviteActionBtn: {
    flex: 1,
    height: 46,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  inviteActionText: { fontSize: 13, color: colors.maroon, fontFamily: fonts.bold },

  friendsSection: { marginTop: 20, borderTopWidth: 2, borderTopColor: '#F0E0D0', paddingTop: 16 },
  friendsScroll: { maxHeight: 180, marginTop: 8 },
  friendRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  friendAvatar: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  friendInitial: { fontSize: 14, fontFamily: fonts.bold },
  friendName: { flex: 1, fontSize: 14, color: colors.textPrimary, fontFamily: fonts.semiBold },
  friendInviteBtn: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: `${colors.maroon}15`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendInviteBtnSent: { backgroundColor: '#FFF5ED', borderWidth: 1, borderColor: '#F0E0D0' },
  friendInviteText: { fontSize: 12, color: colors.maroon, fontFamily: fonts.bold },
  friendInviteTextSent: { color: colors.textTertiary },

  // === Flight Path ===
  flightPath: { paddingLeft: 20, paddingRight: 20, paddingBottom: 8, paddingTop: 12 },
  flightNode: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 4 },
  flightLineContainer: {
    position: 'absolute',
    left: 20,
    top: -38,
    width: 2,
    height: 38,
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  flightDash: { width: 2, height: 5, borderRadius: 1 },
  flightAvatar: {
    position: 'absolute',
    left: 5,
    top: -20,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'white',
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  flightWaypoint: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'white',
    borderWidth: 2,
    borderColor: '#E0D0C8',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    zIndex: 5,
  },
  flightWaypointNum: { fontSize: 15, fontFamily: fonts.bold, color: colors.textTertiary },
  flightFlagNode: { borderWidth: 0 },
  flightInfo: {
    flex: 1,
    backgroundColor: 'white',
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    padding: 14,
    marginBottom: 8,
  },
  flightInfoTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  flightInfoTitle: { fontSize: 14, fontFamily: fonts.bold, color: colors.textPrimary, flex: 1 },
  flightInfoMeta: { fontSize: 12, fontFamily: fonts.regular, color: colors.textSecondary, marginTop: 4 },
  flightProgress: {
    height: 4,
    backgroundColor: '#F0E0D0',
    borderRadius: 2,
    marginTop: 8,
    overflow: 'hidden' as const,
  },
  flightProgressFill: { height: 4, borderRadius: 2 },
  flightInfoBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  flightInfoDays: { fontSize: 12, fontFamily: fonts.bold },
  flightInfoExam: { fontSize: 12, fontFamily: fonts.regular, color: colors.textTertiary },

  // === Unit Action Bar ===
  unitActionBar: {
    position: 'absolute',
    bottom: 90,
    left: 20,
    right: 20,
    flexDirection: 'row',
    gap: 10,
    zIndex: 20,
  },
  unitActionBtn: {
    flex: 1,
    height: 44,
    borderRadius: 16,
    borderWidth: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  unitActionBtnText: { fontSize: 13, fontFamily: fonts.bold },
  sosBtn: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 16,
    backgroundColor: '#dc2626',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    shadowColor: '#dc2626',
    shadowOpacity: 0.4,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  sosBtnText: { fontSize: 13, fontFamily: fonts.bold, color: 'white' },

  // === Study Sheet Modal ===
  studySheetCard: {
    flex: 1,
    marginTop: 60,
    backgroundColor: 'white',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 20,
  },
  studySheetSub: { fontSize: 13, fontFamily: fonts.regular, color: colors.textSecondary, marginTop: 2, marginBottom: 12 },
  studySheetScroll: { flex: 1 },
  studySection: { marginBottom: 20 },
  studySectionTitle: { fontSize: 16, fontFamily: fonts.bold, color: colors.textPrimary, textTransform: 'uppercase' as const, letterSpacing: 1 },
  studySectionDivider: { height: 2, backgroundColor: '#F0E0D0', borderRadius: 1, marginTop: 6, marginBottom: 12 },
  studyNoteBlock: { marginBottom: 14, paddingLeft: 8 },
  studyNoteHeading: { fontSize: 14, fontFamily: fonts.semiBold, color: colors.maroon },
  studyNoteAuthor: { fontSize: 11, fontFamily: fonts.regular, color: colors.textTertiary, marginBottom: 6 },
  studyBullet: { flexDirection: 'row', gap: 8, marginBottom: 4, paddingRight: 8 },
  studyBulletDot: { fontSize: 14, lineHeight: 20, color: colors.maroon, fontFamily: fonts.bold },
  studyBulletText: { fontSize: 13, lineHeight: 20, color: colors.textPrimary, fontFamily: fonts.regular, flex: 1 },

  // === SOS Modal ===
  sosCard: {
    width: '88%',
    backgroundColor: 'white',
    borderRadius: 28,
    padding: 20,
    maxHeight: '80%',
  },
  sosSubtitle: { fontSize: 13, fontFamily: fonts.regular, color: colors.textSecondary, marginBottom: 16 },
  sosSentContainer: { alignItems: 'center', paddingVertical: 30, gap: 8 },
  sosSentTitle: { fontSize: 20, fontFamily: fonts.bold, color: '#059669' },
  sosSentSub: { fontSize: 13, fontFamily: fonts.regular, color: colors.textSecondary, textAlign: 'center' as const },
  sosSectionLabel: { fontSize: 14, fontFamily: fonts.bold, color: colors.textPrimary, marginTop: 10, marginBottom: 8 },
  sosPersonList: { marginBottom: 8 },
  sosPersonRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  sosPersonDot: { width: 8, height: 8, borderRadius: 4 },
  sosPersonName: { flex: 1, fontSize: 13, fontFamily: fonts.medium, color: colors.textPrimary },
  sosPersonStatus: { fontSize: 11, fontFamily: fonts.regular, color: colors.textTertiary },
  sosSendBtn: {
    marginTop: 14,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#dc2626',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  sosSendBtnText: { fontSize: 14, fontFamily: fonts.bold, color: 'white' },

  // === Quiz styles ===
  quizRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    backgroundColor: `${colors.maroon}12`,
    borderRadius: 14,
    marginBottom: 6,
  },
  quizIconSlot: {
    width: 18,
    minHeight: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  quizBody: {
    flex: 1,
    minWidth: 0,
    gap: 8,
  },
  quizTextBlock: {
    minWidth: 0,
  },
  quizTitle: { fontSize: 13, lineHeight: 18, fontFamily: fonts.bold, color: colors.textPrimary },
  quizMeta: { fontSize: 12, fontFamily: fonts.regular, color: colors.textTertiary, marginTop: 2 },
  quizScorePill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  quizScoreText: { fontSize: 12, fontFamily: fonts.bold },
  quizTakeBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.maroon,
  },
  quizTakeBtnText: { fontSize: 12, fontFamily: fonts.bold, color: 'white' },

  // Quiz count chips
  quizCountChip: {
    paddingHorizontal: 20, paddingVertical: 12, borderRadius: 14,
    backgroundColor: 'white', borderWidth: 2, borderColor: '#F0E0D0',
    minWidth: 52, alignItems: 'center',
  },
  quizCountChipText: { fontSize: 16, fontFamily: fonts.bold, color: colors.textSecondary },

  // Quiz-taking modal
  quizModalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  quizModalCard: {
    backgroundColor: '#FFF8F2', borderTopLeftRadius: 32, borderTopRightRadius: 32,
    padding: 22, paddingBottom: 40, maxHeight: '94%', flex: 1,
  },
  quizTopBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12,
  },
  quizTopTitle: { fontSize: 16, fontFamily: fonts.bold, color: colors.textPrimary },
  quizTopProgress: { fontSize: 13, fontFamily: fonts.semiBold, color: colors.textSecondary },
  quizProgressBar: { height: 6, backgroundColor: '#F0E0D0', borderRadius: 3, marginBottom: 24, overflow: 'hidden' },
  quizProgressFill: { height: '100%', borderRadius: 3 },
  quizDismissZone: {
    minHeight: 44,
    marginTop: -6,
    marginBottom: 4,
  },
  quizTopCloseBtn: {
    position: 'absolute',
    right: 0,
    top: 4,
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#F0E0D0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  quizQuestionText: { fontSize: 18, fontFamily: fonts.bold, color: colors.textPrimary, lineHeight: 26, marginBottom: 20 },
  quizOptionsContainer: { gap: 12 },
  quizOptionBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: 'white', borderRadius: 18, padding: 16,
    borderWidth: 2, borderColor: '#F0E0D0',
  },
  quizOptionEliminated: {
    backgroundColor: '#F8F2EC',
    borderColor: '#E7D5C5',
    opacity: 0.76,
  },
  quizOptionLetter: {
    width: 32, height: 32, borderRadius: 10, backgroundColor: '#F0E0D0',
    alignItems: 'center', justifyContent: 'center',
  },
  quizOptionLetterEliminated: {
    backgroundColor: '#E7D5C5',
  },
  quizOptionLetterText: { fontSize: 14, fontFamily: fonts.bold, color: colors.textSecondary },
  quizOptionText: { flex: 1, fontSize: 14, fontFamily: fonts.regular, color: colors.textPrimary, lineHeight: 20 },
  quizOptionTextEliminated: {
    color: colors.textTertiary,
    textDecorationLine: 'line-through',
  },
  quizEliminateBtn: {
    width: 32,
    height: 32,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF8F2',
    borderWidth: 1,
    borderColor: '#F0E0D0',
  },
  quizEliminateBtnActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FCD34D',
  },
  quizNavRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16 },
  quizNavBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 20, paddingVertical: 12, borderRadius: 16,
  },
  quizNavBtnText: { fontSize: 14, fontFamily: fonts.bold, color: 'white' },

  // Results — Header
  quizResultHeader: {
    alignItems: 'center' as const,
    paddingTop: 8,
    paddingBottom: 20,
    position: 'relative' as const,
  },
  quizResultCloseBtn: {
    position: 'absolute' as const,
    right: 0,
    top: 4,
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#F0E0D0',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    zIndex: 10,
  },
  quizResultScore: {
    fontSize: 44,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
    marginTop: 4,
  },
  quizResultSub: {
    fontSize: 15,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
    marginTop: 2,
  },
  quizResultLabel: {
    fontSize: 17,
    fontFamily: fonts.bold,
    marginTop: 6,
  },

  // Results — AI Advice Card
  quizAdviceCard: {
    backgroundColor: 'white',
    borderRadius: 16,
    padding: 14,
    marginBottom: 18,
    borderWidth: 1,
  },
  quizAdviceHeader: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    marginBottom: 8,
  },
  quizAdviceTitle: {
    fontSize: 13,
    fontFamily: fonts.bold,
  },
  quizAdviceText: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textPrimary,
    lineHeight: 19,
  },
  quizAdviceLoadingRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
  },
  quizAdviceLoadingText: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textTertiary,
    fontStyle: 'italic' as const,
  },

  // Results — Section Label
  quizResultSectionRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    marginBottom: 14,
    paddingHorizontal: 2,
  },
  quizResultSectionLabel: {
    fontSize: 15,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
  },

  // Results — Sticky Action Bar
  quizResultActionBar: {
    position: 'absolute' as const,
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row' as const,
    gap: 10,
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 20,
    backgroundColor: '#FFF8F2',
    borderTopWidth: 1,
    borderTopColor: '#F0E0D0',
  },
  quizResultDoneBtn: {
    flex: 1,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: '#F0E0D0',
  },
  quizResultDoneBtnText: {
    fontSize: 15,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
  },
  quizResultRetakeBtn: {
    flex: 1.3,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    paddingVertical: 14,
    borderRadius: 16,
  },
  quizResultRetakeBtnText: {
    fontSize: 15,
    fontFamily: fonts.bold,
    color: 'white',
  },

  // Review
  quizReviewCard: {
    backgroundColor: 'white', borderRadius: 18, marginBottom: 14,
    borderWidth: 1.5, overflow: 'hidden' as const,
    flexDirection: 'row' as const,
  },
  quizReviewAccent: {
    width: 5,
    borderTopLeftRadius: 18,
    borderBottomLeftRadius: 18,
  },
  quizReviewContent: {
    flex: 1,
    padding: 16,
  },
  quizReviewHeader: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    marginBottom: 10,
  },
  quizReviewBadge: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  quizReviewBadgeText: {
    fontSize: 11,
    fontFamily: fonts.bold,
  },
  quizReviewQNum: {
    fontSize: 11,
    fontFamily: fonts.medium,
    color: colors.textTertiary,
  },
  quizReviewQ: { fontSize: 14, fontFamily: fonts.semiBold, color: colors.textPrimary, lineHeight: 20, marginBottom: 12 },
  quizReviewOptsContainer: {
    gap: 6,
  },
  quizReviewOpt: {
    flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10,
    paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12,
    borderWidth: 1.5, borderColor: '#F0E0D0',
    backgroundColor: '#FDFCFB',
  },
  quizReviewLetterCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: '#E7D5C5',
  },
  quizReviewOptLetter: { fontSize: 12, fontFamily: fonts.bold, color: colors.textSecondary },
  quizReviewOptText: { flex: 1, fontSize: 13, fontFamily: fonts.regular, color: colors.textPrimary, lineHeight: 18 },
  quizReviewYourAnswer: {
    backgroundColor: '#D1FAE5',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  quizReviewYourAnswerText: {
    fontSize: 10,
    fontFamily: fonts.bold,
    color: '#059669',
  },
  quizExplainBtn: {
    marginTop: 12,
    alignSelf: 'flex-start' as const,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
  },
  quizExplainBtnText: { fontSize: 12, fontFamily: fonts.semiBold, color: '#7c3aed' },
  quizExplanationBox: {
    marginTop: 12,
    flexDirection: 'row' as const,
    alignItems: 'flex-start' as const,
    gap: 8,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
  },
  quizExplanationText: { flex: 1, fontSize: 12, lineHeight: 18, fontFamily: fonts.regular, color: '#4c1d95' },

  // Teacher
  teacherRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, marginBottom: 4,
    paddingHorizontal: 4,
  },
  teacherDisplay: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  teacherText: { fontSize: 13, fontFamily: fonts.medium, color: colors.textSecondary },
  teacherEditRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  teacherInput: {
    flex: 1, fontSize: 13, fontFamily: fonts.medium, color: colors.textPrimary,
    backgroundColor: 'white', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6,
    borderWidth: 1, borderColor: '#F0E0D0',
  },
  teacherSaveBtn: { width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  quizRowPending: { opacity: 0.6 },
  quizActions: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    flexWrap: 'wrap' as const,
    gap: 8,
  },
  quizIconAction: {
    width: 28,
    height: 28,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.45)',
  },

  // === Inline Action Bar (inside scroll) ===
  unitActionBarInline: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
    marginBottom: 20,
    paddingHorizontal: 20,
  },

  // === Input (for quiz modal) ===
  input: {
    height: 46,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    paddingHorizontal: 14,
    fontSize: 14,
    fontFamily: fonts.regular,
    color: colors.textPrimary,
    backgroundColor: '#FFF8F2',
  },

  // === Wizard Steps (Add Note) ===
  wizardSteps: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginBottom: 16,
    marginTop: 4,
  },
  wizardStepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  wizardStepDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: '#E0D0C0',
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
  },
  wizardStepNum: {
    fontSize: 11,
    fontFamily: fonts.bold,
    color: colors.textTertiary,
  },
  wizardStepLabel: {
    fontSize: 11,
    fontFamily: fonts.semiBold,
    color: colors.textTertiary,
  },
  wizardStepLine: {
    width: 20,
    height: 2,
    backgroundColor: '#E0D0C0',
    borderRadius: 1,
    marginHorizontal: 2,
  },
  wizardStepTitle: {
    fontSize: 14,
    fontFamily: fonts.semiBold,
    color: colors.textSecondary,
    marginBottom: 12,
  },
  wizardNavRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  wizardBackBtn: {
    height: 52,
    paddingHorizontal: 20,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  wizardBackBtnText: {
    fontSize: 14,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
  },
  wizardPreviewCard: {
    backgroundColor: '#FFF5ED',
    borderRadius: 18,
    padding: 16,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    marginTop: 4,
  },
  wizardPreviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  wizardPreviewLabel: {
    fontSize: 12,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
  },
  wizardPreviewValue: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
    flex: 1,
    textAlign: 'right',
    marginLeft: 12,
  },

  mergingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },

  // Merged Note Viewer
  viewerBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  viewerCard: { backgroundColor: '#FFF8F2', borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 22, paddingBottom: 40, maxHeight: '92%' },
  viewerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  viewerHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  viewerBadge: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  viewerLabel: { fontSize: 14, fontFamily: fonts.bold, color: colors.textSecondary },
  viewerCloseBtn: { width: 36, height: 36, borderRadius: 14, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#F0E0D0' },
  viewerTitle: { fontSize: 22, fontFamily: fonts.bold, color: colors.textPrimary, letterSpacing: -0.3, marginBottom: 6 },
  viewerMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 14 },
  viewerMeta: { fontSize: 12, fontFamily: fonts.regular, color: colors.textTertiary },
  viewerScroll: { maxHeight: 380, marginBottom: 16 },
  viewerBody: { fontSize: 15, fontFamily: fonts.regular, color: colors.textPrimary, lineHeight: 24 },
  viewerActions: { flexDirection: 'row', gap: 8 },
  inviteBanner: {
    marginTop: 18,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    backgroundColor: colors.cream,
    padding: 14,
  },
  inviteBannerHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inviteBannerIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteBannerTitle: { flex: 1, fontSize: 15, fontFamily: fonts.bold, color: colors.textPrimary },
  inviteBannerSub: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginTop: 6,
  },
  inviteBannerActions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  inviteBannerBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: 'white',
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  inviteBannerBtnText: { fontSize: 13, fontFamily: fonts.bold, color: colors.maroon },
});

const scanToUnitStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: 'white',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 24,
    paddingBottom: 40,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E0D0C8',
    alignSelf: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
  },
  sub: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginTop: 4,
    marginBottom: 20,
  },
  label: {
    fontSize: 12,
    fontFamily: fonts.bold,
    color: colors.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E8E0D8',
    backgroundColor: '#FAFAF8',
  },
  chipActive: {
    borderColor: colors.maroon,
    backgroundColor: `${colors.maroon}0D`,
  },
  chipText: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: colors.maroon,
    fontFamily: fonts.bold,
  },
  input: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E8E0D8',
    backgroundColor: '#FAFAF8',
    paddingHorizontal: 14,
    fontSize: 15,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 24,
  },
  cancelBtn: {
    flex: 1,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#FFF5ED',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 14,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
  },
  confirmBtn: {
    flex: 2,
    height: 48,
    borderRadius: 16,
    backgroundColor: colors.maroon,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  confirmBtnText: {
    fontSize: 14,
    fontFamily: fonts.bold,
    color: 'white',
  },
});
