import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { TrueSheet } from '@lodev09/react-native-true-sheet';
import { BlurView } from 'expo-blur';
import { GlassView } from 'expo-glass-effect';
import { SymbolView } from 'expo-symbols';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { GlassIconButton, canUseLiquidGlass, useReduceTransparency } from './GlassIconButton';
import { ClassPreviewSheet, type ClassPreviewTarget } from './ClassPreviewSheet';
import { SchoolPicker } from './SchoolPicker';
import { colors, fonts } from '../theme';
import type { ClassData, UserData } from '../types';
import {
  claimNewClassCode,
  findExistingClasses,
  getClassMemberCount,
  lookupClassByCode,
  normalizeClassCode,
  type ExistingClassMatch,
} from '../lib/classCodes';
import { appendUserSchools } from '../lib/schoolUtils';
import {
  blockNumber,
  classesMatchTiered,
  resolveScheduleClassSchool,
  titleKey,
} from '../lib/matching';
import { getAPCourseFramework } from '../data/apCourseFrameworks';
import { buildAPUnits, buildStarterUnits, classTemplateLabel, pickClassTemplate } from '../lib/classTemplates';
import { getClassImage } from '../data/classImages';
import { parseScheduleImage, type ScheduleClass } from '../lib/gemini';
import { error as hapticError, select, success, tap } from '../utils/haptics';
import { supabase } from '../lib/supabase';

type SchoolClassRow = {
  title: string;
  block: string;
  teacher: string;
  code: string;
  memberCount: number;
  isMember: boolean;
};

type AddClassView = 'choice' | 'search' | 'create' | 'code' | 'school' | 'schedule';
type ScheduleStage = 'idle' | 'ai-off' | 'reading' | 'review' | 'error';

type ScheduleRow = {
  id: string;
  title: string;
  teacher: string;
  block: number | null;
  room: string | null;
  school: string | null;
  detectedSchool: string | null;
  selected: boolean;
  status: 'ready' | 'added' | 'failed';
  error?: string;
  match: SchoolClassRow | null;
  candidates: SchoolClassRow[];
  ambiguous: boolean;
  choosing: boolean;
  editing: boolean;
};

type PendingSchoolTarget =
  | { mode: 'row'; rowId: string }
  | { mode: 'section'; fromSchool: string | null };

interface Props {
  visible: boolean;
  onClose: () => void;
  school?: string;
  schools?: string[];
  classes: ClassData[];
  userName?: string;
  aiConsentAt?: string | null;
  aiOptedOut?: boolean;
  requireAIConsent?: (featureName?: string) => Promise<boolean>;
  onUpdateProfile?: (updates: Partial<UserData>) => Promise<void> | void;
  onAddClass: (cls: ClassData) => void;
  onOpenClass: (classId: string) => void;
  onClassCreated?: (classId: string) => void;
  initialBlock?: string;
}

const BLOCKS = [1, 2, 3, 4, 5, 6, 7, 8];
const MIN_CLASS_CODE_LENGTH = 5;

let schoolClassCacheVersion = 0;

/**
 * Invalidates AddClassSheet's cached school class lists so the next open
 * re-fetches fresh class/member data (e.g. after deleting a class).
 */
export function invalidateAddClassSchoolCache(): void {
  schoolClassCacheVersion += 1;
}

function blockValue(num: number): string {
  return `Block ${num}`;
}

function memberLabel(count: number): string {
  if (!count || count < 1) return 'Join';
  return `Join · ${count} ${count === 1 ? 'classmate' : 'classmates'}`;
}

/**
 * Queries get_school_classes for one school and parses the normalized class rows.
 */
async function fetchSchoolClassesFor(schoolName: string): Promise<SchoolClassRow[]> {
  const { data, error } = await supabase.rpc('get_school_classes', {
    p_school: schoolName.trim(),
  });
  if (error || !Array.isArray(data)) {
    throw error ?? new Error('invalid_school_classes');
  }
  return (data as any[])
    .map((row) => ({
      title: String(row?.title || '').trim(),
      block: String(row?.block || '').trim(),
      teacher: String(row?.teacher || '').trim(),
      code: String(row?.class_code || '').trim(),
      memberCount: Number(row?.member_count) || 0,
      isMember: Boolean(row?.is_member),
    }))
    .filter((row) => row.title && row.code);
}

interface GlassActionPillProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  busyLabel?: string;
  accessibilityLabel: string;
  fullWidth?: boolean;
  useGlass: boolean;
  reduceTransparency: boolean;
}

/** Prominent trailing or primary pill CTA rendered with Liquid Glass on iOS 26+. */
function GlassActionPill({
  label,
  onPress,
  disabled = false,
  busy = false,
  busyLabel,
  accessibilityLabel,
  fullWidth = false,
  useGlass,
  reduceTransparency,
}: GlassActionPillProps) {
  const isTinted = !disabled || busy;
  const isBlocked = disabled || busy;
  const height = fullWidth ? 50 : 44;
  const radius = height / 2;

  const content = (
    <Pressable
      onPress={() => {
        if (isBlocked) return;
        tap();
        onPress();
      }}
      disabled={isBlocked}
      hitSlop={4}
      style={({ pressed }) => [
        styles.pillPressable,
        fullWidth ? styles.pillPressableFull : styles.pillPressableCompact,
        { minHeight: height },
        pressed && !isBlocked && { opacity: 0.8 },
      ]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: isBlocked, busy }}
    >
      {busy ? (
        <View style={styles.pillBusyRow}>
          <ActivityIndicator size="small" color="#FFFFFF" />
          {busyLabel ? <Text style={[styles.glassPillText, styles.glassPillTextActive]}>{busyLabel}</Text> : null}
        </View>
      ) : (
        <Text
          style={[
            styles.glassPillText,
            isTinted ? styles.glassPillTextActive : styles.glassPillTextDisabled,
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );

  if (useGlass) {
    return (
      <GlassView
        glassEffectStyle="regular"
        tintColor={isTinted ? colors.maroon : undefined}
        isInteractive={!isBlocked}
        style={[
          styles.glassPillShell,
          fullWidth ? styles.glassPillFull : styles.glassPillCompact,
          { borderRadius: radius, minHeight: height },
        ]}
      >
        {content}
      </GlassView>
    );
  }

  if (!reduceTransparency && Platform.OS === 'ios') {
    return (
      <BlurView
        intensity={70}
        tint={isTinted ? 'dark' : 'light'}
        style={[
          styles.glassPillShell,
          fullWidth ? styles.glassPillFull : styles.glassPillCompact,
          {
            borderRadius: radius,
            minHeight: height,
            backgroundColor: isTinted ? 'rgba(115, 10, 10, 0.88)' : 'rgba(255, 255, 255, 0.55)',
            borderWidth: isTinted ? 0 : StyleSheet.hairlineWidth,
            borderColor: 'rgba(60, 60, 67, 0.18)',
          },
        ]}
      >
        {content}
      </BlurView>
    );
  }

  return (
    <View
      style={[
        styles.glassPillShell,
        fullWidth ? styles.glassPillFull : styles.glassPillCompact,
        {
          borderRadius: radius,
          minHeight: height,
          backgroundColor: isTinted ? colors.maroon : 'rgba(120, 120, 128, 0.16)',
        },
      ]}
    >
      {content}
    </View>
  );
}

/**
 * One sheet for every Add Class entry point: Home's card, Scan's New Class,
 * and the School page's add button.
 */
export function AddClassSheet({
  visible,
  onClose,
  school,
  schools = [],
  classes,
  userName,
  aiConsentAt,
  aiOptedOut = false,
  requireAIConsent,
  onUpdateProfile,
  onAddClass,
  onOpenClass,
  onClassCreated,
  initialBlock,
}: Props) {
  const reduceTransparency = useReduceTransparency();
  const useGlass = !reduceTransparency && canUseLiquidGlass();

  const sheetRef = useRef<TrueSheet>(null);
  const isPresentedRef = useRef(false);
  const inFlightRef = useRef(false);
  const searchListRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const formScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const searchInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const codeInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const viewRef = useRef<AddClassView>('choice');
  const codeOriginRef = useRef<'choice' | 'search'>('choice');
  const schoolPickerReturnRef = useRef<'search' | 'schedule' | null>(null);
  const pendingSchoolTargetRef = useRef<PendingSchoolTarget | null>(null);
  const schoolClassCacheRef = useRef<Map<string, SchoolClassRow[]>>(new Map());
  const schoolClassPromiseRef = useRef<Map<string, Promise<SchoolClassRow[]>>>(new Map());
  const scheduleRowsRef = useRef<ScheduleRow[]>([]);
  const addedCodesRef = useRef<Set<string>>(new Set());
  const lastCacheVersionRef = useRef(schoolClassCacheVersion);
  const detentRef = useRef(0);

  const userSchools = useMemo(
    () => (schools || []).map((item) => item.trim()).filter(Boolean),
    [schools]
  );

  const preferredSchool = useMemo(() => {
    const trimmed = (school || '').trim();
    if (trimmed && userSchools.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      return userSchools.find((item) => item.toLowerCase() === trimmed.toLowerCase()) || trimmed;
    }
    return userSchools[0] || '';
  }, [school, userSchools]);

  const [view, setView] = useState<AddClassView>('choice');
  const [selectedSchool, setSelectedSchool] = useState(preferredSchool);
  const [schoolClasses, setSchoolClasses] = useState<SchoolClassRow[]>([]);
  const [loadingClasses, setLoadingClasses] = useState(false);
  const [classesError, setClassesError] = useState('');
  const [classesReloadKey, setClassesReloadKey] = useState(0);
  const [query, setQuery] = useState('');

  const [joiningCode, setJoiningCode] = useState<string | null>(null);
  const [joinError, setJoinError] = useState('');

  const [createName, setCreateName] = useState('');
  const [createTeacher, setCreateTeacher] = useState('');
  const [createBlock, setCreateBlock] = useState('');
  const [createBusy, setCreateBusy] = useState<'checking' | 'creating' | null>(null);
  const [createError, setCreateError] = useState('');
  const [duplicateMatch, setDuplicateMatch] = useState<ExistingClassMatch | null>(null);

  const [codeValue, setCodeValue] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);

  const [scheduleStage, setScheduleStage] = useState<ScheduleStage>('idle');
  const [scheduleRows, setScheduleRows] = useState<ScheduleRow[]>([]);
  scheduleRowsRef.current = scheduleRows;
  const [scheduleError, setScheduleError] = useState('');
  const [schedulePermissionDenied, setSchedulePermissionDenied] = useState(false);
  const [scheduleProgress, setScheduleProgress] = useState('');
  const [addingSchedule, setAddingSchedule] = useState(false);
  const [addingRowId, setAddingRowId] = useState<string | null>(null);
  const [previewTarget, setPreviewTarget] = useState<
    (ClassPreviewTarget & { scheduleRowId?: string; candidate?: SchoolClassRow }) | null
  >(null);

  // ── Present / dismiss ─────────────────────────────────────────
  useEffect(() => {
    if (visible) {
      setView('choice');
      viewRef.current = 'choice';
      codeOriginRef.current = 'choice';
      schoolPickerReturnRef.current = null;
      pendingSchoolTargetRef.current = null;
      schoolClassCacheRef.current.clear();
      schoolClassPromiseRef.current.clear();
      if (lastCacheVersionRef.current !== schoolClassCacheVersion) {
        lastCacheVersionRef.current = schoolClassCacheVersion;
        setClassesReloadKey((key) => key + 1);
      }
      setSelectedSchool(preferredSchool);
      setQuery('');
      setSchoolClasses([]);
      setLoadingClasses(false);
      setClassesError('');
      setJoinError('');
      setJoiningCode(null);
      setCreateName('');
      setCreateTeacher('');
      setCreateBlock(initialBlock || '');
      setCreateBusy(null);
      setCreateError('');
      setDuplicateMatch(null);
      setCodeValue('');
      setCodeBusy(false);
      setScheduleStage('idle');
      setScheduleRows([]);
      setScheduleError('');
      setScheduleProgress('');
      setAddingSchedule(false);
      setAddingRowId(null);
      setPreviewTarget(null);
      inFlightRef.current = false;
      addedCodesRef.current.clear();

      if (!isPresentedRef.current) {
        isPresentedRef.current = true;
        detentRef.current = 0;
        sheetRef.current?.present(0).catch(() => {
          isPresentedRef.current = false;
        });
      }
    } else if (isPresentedRef.current) {
      isPresentedRef.current = false;
      addedCodesRef.current.clear();
      sheetRef.current?.dismiss().catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Only move the sheet when the target detent actually changes. Repeated
  // resize calls while the keyboard animates caused the sheet to jump.
  const resizeSheet = useCallback((index: number) => {
    if (!isPresentedRef.current) return;
    const next = index === 1 ? 1 : 0;
    if (detentRef.current === next) return;
    detentRef.current = next;
    sheetRef.current?.resize(next).catch(() => {
      if (detentRef.current === next) detentRef.current = -1;
    });
  }, []);

  // Keep the keyboard listener's view in sync before React commits the new
  // view. Otherwise unmounting the search field can hide the keyboard and
  // resize to medium for one frame before the pushed view grows to large.
  const changeView = useCallback(
    (next: AddClassView) => {
      viewRef.current = next;
      setView(next);
      // Choice and find views open at medium detent; keyboard grows the sheet.
      resizeSheet(next === 'choice' || next === 'search' ? 0 : 1);
    },
    [resizeSheet]
  );

  // The sheet grows when the keyboard opens.
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => {
      resizeSheet(1);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      if (viewRef.current === 'choice' || viewRef.current === 'search') resizeSheet(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [resizeSheet]);

  // ── School classes ────────────────────────────────────────────
  const retryClasses = useCallback(() => {
    setClassesReloadKey((key) => key + 1);
  }, []);

  useEffect(() => {
    if (!visible || !selectedSchool) {
      setSchoolClasses([]);
      setClassesError('');
      setLoadingClasses(false);
      return;
    }
    const schoolName = selectedSchool;
    let cancelled = false;
    setSchoolClasses([]);
    setClassesError('');
    setLoadingClasses(true);
    (async () => {
      try {
        const rows = await fetchSchoolClassesFor(schoolName);
        if (cancelled) return;
        setSchoolClasses(rows);
      } catch {
        if (!cancelled) {
          setSchoolClasses([]);
          setClassesError("Couldn't load classes for this school. Check your connection and try again.");
        }
      } finally {
        if (!cancelled) setLoadingClasses(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [classesReloadKey, selectedSchool, visible]);

  const localClassForCode = useCallback(
    (code: string): ClassData | undefined => {
      const normalized = normalizeClassCode(code);
      if (!normalized) return undefined;
      return classes.find((item) => normalizeClassCode(item.classCode) === normalized);
    },
    [classes]
  );

  const closeAndOpen = useCallback(
    (classId: string) => {
      onClose();
      setTimeout(() => onOpenClass(classId), 240);
    },
    [onClose, onOpenClass]
  );

  const goBackToSearch = useCallback(() => {
    changeView('search');
    setDuplicateMatch(null);
    setCreateError('');
    setJoinError('');
    setScheduleError('');
    setScheduleStage('idle');
    setScheduleRows([]);
  }, [changeView]);

  const handleBack = useCallback(() => {
    if (addingSchedule) return;
    Keyboard.dismiss();
    if (view === 'create') {
      goBackToSearch();
      return;
    }
    if (view === 'code') {
      setJoinError('');
      changeView(codeOriginRef.current);
      return;
    }
    if (view === 'school') {
      const returnTo = schoolPickerReturnRef.current || 'search';
      schoolPickerReturnRef.current = null;
      pendingSchoolTargetRef.current = null;
      changeView(returnTo);
      return;
    }
    if (view === 'schedule') {
      setScheduleError('');
      setScheduleStage('idle');
      setScheduleRows([]);
      pendingSchoolTargetRef.current = null;
      changeView('choice');
      return;
    }
    setJoinError('');
    changeView('choice');
  }, [addingSchedule, changeView, goBackToSearch, view]);

  // ── Joining ───────────────────────────────────────────────────
  const addJoinedClass = useCallback(
    (joined: ClassData, onDone?: () => void) => {
      const classSchool = (joined.school || '').trim();
      const isKnownSchool = userSchools.some(
        (item) => item.toLowerCase() === classSchool.toLowerCase()
      );

      if (classSchool && !isKnownSchool && onUpdateProfile) {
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
                  const merged = appendUserSchools(userSchools, [classSchool], selectedSchool);
                  await onUpdateProfile({
                    schools: merged.schools,
                    primarySchool: merged.primarySchool,
                  });
                  onAddClass(joined);
                  success();
                  if (onDone) onDone();
                  else closeAndOpen(joined.id);
                } catch {
                  hapticError();
                  setJoinError('Could not join the school. Check your connection and try again.');
                }
              },
            },
          ]
        );
        return;
      }

      onAddClass(joined);
      success();
      if (onDone) onDone();
      else closeAndOpen(joined.id);
    },
    [closeAndOpen, onAddClass, onUpdateProfile, selectedSchool, userSchools]
  );

  const joinClassCode = useCallback(
    async (rawCode: string): Promise<boolean> => {
      const normalized = normalizeClassCode(rawCode);
      if (!normalized) {
        setJoinError('Enter a class code to continue.');
        return false;
      }

      const localMatch = localClassForCode(rawCode);
      if (localMatch) {
        tap();
        closeAndOpen(localMatch.id);
        return true;
      }

      const joined = await lookupClassByCode(rawCode, userName);
      if (!joined) {
        hapticError();
        return false;
      }
      tap();
      addJoinedClass(joined);
      return true;
    },
    [addJoinedClass, closeAndOpen, localClassForCode, userName]
  );

  const handleRowJoin = useCallback(
    async (row: SchoolClassRow) => {
      if (joiningCode) return;
      setJoinError('');
      const localMatch = localClassForCode(row.code);
      if (localMatch) {
        tap();
        closeAndOpen(localMatch.id);
        return;
      }
      setJoiningCode(row.code);
      try {
        const ok = await joinClassCode(row.code);
        if (!ok) {
          setJoinError('Couldn’t join that class. Check your connection and try again.');
        }
      } catch {
        setJoinError('Couldn’t join that class. Check your connection and try again.');
        hapticError();
      } finally {
        setJoiningCode(null);
      }
    },
    [closeAndOpen, joinClassCode, joiningCode, localClassForCode]
  );

  const submitCode = useCallback(async () => {
    if (codeBusy) return;
    const raw = codeValue.trim();
    if (!raw) {
      setJoinError('Enter a class code to continue.');
      return;
    }
    if (normalizeClassCode(raw).length < MIN_CLASS_CODE_LENGTH) {
      setJoinError('That code looks too short. Enter the full class code.');
      return;
    }
    setCodeBusy(true);
    setJoinError('');
    try {
      const ok = await joinClassCode(raw);
      if (!ok) {
        setJoinError('Class code not found. Double-check the code and try again.');
      }
    } catch {
      setJoinError('Something went wrong. Check your connection and try again.');
      hapticError();
    } finally {
      setCodeBusy(false);
    }
  }, [codeBusy, codeValue, joinClassCode]);

  // ── Creating ──────────────────────────────────────────────────
  const openCreate = useCallback(
    (prefill: string) => {
      setCreateName(prefill.trim());
      setCreateTeacher('');
      setCreateBlock(initialBlock || '');
      setCreateError('');
      setDuplicateMatch(null);
      changeView('create');
    },
    [changeView, initialBlock]
  );

  const createClass = useCallback(async (): Promise<boolean> => {
    const title = createName.trim();
    const block = createBlock;
    if (!title || !block) return false;

    const claimResult = await claimNewClassCode({
      title,
      block,
      teacher: createTeacher.trim(),
      school: selectedSchool,
    });
    if (!claimResult) {
      setCreateError("Couldn't create the class. Check your connection and try again.");
      hapticError();
      return false;
    }

    if (claimResult.joinedExisting) {
      const existingLocal = localClassForCode(claimResult.code);
      if (existingLocal) {
        success();
        closeAndOpen(existingLocal.id);
        Alert.alert('Joined Class', 'This class already exists. You joined it.');
        return true;
      }
      const joined = await lookupClassByCode(claimResult.code, userName);
      if (!joined) {
        setCreateError("Couldn't join the existing class. Check your connection and try again.");
        hapticError();
        return false;
      }
      onAddClass(joined);
      success();
      closeAndOpen(joined.id);
      Alert.alert('Joined Class', 'This class already exists. You joined it.');
      return true;
    }

    const claimedCode = claimResult.code;
    const template = pickClassTemplate(title);
    const apFramework = getAPCourseFramework(title);
    const newClass: ClassData = {
      id: Date.now().toString(),
      title,
      block,
      classCode: claimedCode,
      image: getClassImage(title),
      classmates: 1,
      classmateNames: userName ? [userName] : [],
      documents: 0,
      color: colors.maroon,
      description: `${classTemplateLabel(template)} class`,
      files: [],
      units: apFramework ? buildAPUnits(apFramework) : buildStarterUnits(template),
      school: selectedSchool || undefined,
      teacher: createTeacher.trim() || undefined,
      template,
    };

    onAddClass(newClass);
    success();
    onClassCreated?.(newClass.id);
    closeAndOpen(newClass.id);
    return true;
  }, [
    closeAndOpen,
    createBlock,
    createName,
    createTeacher,
    localClassForCode,
    onAddClass,
    onClassCreated,
    selectedSchool,
    userName,
  ]);

  const blockIsSet = Boolean(createBlock);
  const canCreate = Boolean(createName.trim()) && blockIsSet && !createBusy;

  const handleCreate = useCallback(async () => {
    if (inFlightRef.current || !createName.trim() || !createBlock) return;
    inFlightRef.current = true;
    setCreateError('');
    setCreateBusy('checking');
    try {
      const teacher = createTeacher.trim();
      let pool = schoolClasses;
      if (pool.length === 0 && selectedSchool) {
        try {
          pool = await fetchSchoolClassesFor(selectedSchool);
        } catch {
          pool = [];
        }
      }
      const localDup = pool.find((row) =>
        classesMatchTiered({ title: createName, teacher, block: createBlock }, row)
      );
      if (localDup) {
        setDuplicateMatch({
          class_code: localDup.code,
          title: localDup.title,
          block: localDup.block,
          teacher: localDup.teacher,
          school: selectedSchool,
        });
        setCreateBusy(null);
        return;
      }

      if (teacher) {
        let matches: ExistingClassMatch[] = [];
        try {
          matches = await findExistingClasses(selectedSchool, createName.trim(), teacher);
        } catch {
          matches = [];
        }
        const rpcDup = matches.find((match) =>
          classesMatchTiered({ title: createName, teacher, block: createBlock }, match)
        );
        if (rpcDup) {
          setDuplicateMatch(rpcDup);
          setCreateBusy(null);
          return;
        }
      }

      setCreateBusy('creating');
      try {
        await createClass();
      } catch {
        setCreateError("Couldn't create the class. Check your connection and try again.");
        hapticError();
      }
    } finally {
      inFlightRef.current = false;
      setCreateBusy(null);
    }
  }, [createBlock, createClass, createName, createTeacher, schoolClasses, selectedSchool]);

  const handleCreateAnyway = useCallback(async () => {
    if (inFlightRef.current || !createName.trim() || !createBlock) return;
    inFlightRef.current = true;
    setCreateBusy('creating');
    setCreateError('');
    try {
      await createClass();
    } catch {
      setCreateError("Couldn't create the class. Check your connection and try again.");
      hapticError();
    } finally {
      inFlightRef.current = false;
      setCreateBusy(null);
    }
  }, [createBlock, createClass, createName]);

  const joinDuplicate = useCallback(async () => {
    if (!duplicateMatch || inFlightRef.current) return;
    inFlightRef.current = true;
    setCreateBusy('creating');
    setCreateError('');
    try {
      const ok = await joinClassCode(duplicateMatch.class_code);
      if (!ok) {
        setCreateError("Couldn't join that class. Check your connection and try again.");
      }
    } catch {
      setCreateError("Couldn't join that class. Check your connection and try again.");
      hapticError();
    } finally {
      inFlightRef.current = false;
      setCreateBusy(null);
    }
  }, [duplicateMatch, joinClassCode]);

  // ── Schedule parsing ──────────────────────────────────────────
  const resolveMatch = useCallback(
    async (
      title: string,
      teacher: string,
      block: number | null,
      pool: SchoolClassRow[],
      schoolName: string
    ): Promise<{ candidates: SchoolClassRow[]; match: SchoolClassRow | null; ambiguous: boolean }> => {
      const key = titleKey(title);
      if (!key) return { candidates: [], match: null, ambiguous: false };

      const target = { title, teacher, block };
      let candidates = pool.filter((row) => classesMatchTiered(target, row));

      if (candidates.length === 0 && schoolName && teacher.trim()) {
        try {
          const rpcMatches = await findExistingClasses(schoolName, title, teacher);
          for (const item of rpcMatches) {
            const code = (item.class_code || '').trim();
            if (!code) continue;
            const itemTeacher = (item.teacher || '').trim();
            const itemTitle = (item.title || title).trim();
            if (
              !classesMatchTiered(target, {
                title: itemTitle,
                teacher: itemTeacher,
                block: item.block,
              })
            ) {
              continue;
            }
            if (candidates.some((row) => normalizeClassCode(row.code) === normalizeClassCode(code))) {
              continue;
            }
            const count = await getClassMemberCount(code);
            candidates = [
              ...candidates,
              {
                title: itemTitle,
                block: (item.block || '').trim(),
                teacher: itemTeacher || teacher,
                code,
                memberCount: count ?? 1,
                isMember: false,
              },
            ];
          }
        } catch {
          // Keep the local matches when the RPC is unavailable.
        }
      }

      if (candidates.length === 1) {
        return { candidates, match: candidates[0], ambiguous: false };
      }
      if (candidates.length > 1) {
        if (block !== null) {
          const sameBlock = candidates.filter((row) => blockNumber(row.block) === block);
          if (sameBlock.length === 1) return { candidates, match: sameBlock[0], ambiguous: false };
        }
        return { candidates, match: null, ambiguous: true };
      }
      return { candidates: [], match: null, ambiguous: false };
    },
    []
  );

  const loadCachedSchoolClasses = useCallback(
    async (schoolName: string, forceRefresh = false): Promise<SchoolClassRow[]> => {
      const clean = schoolName.trim();
      if (!clean) return [];
      const key = clean.toLowerCase();
      if (forceRefresh) {
        schoolClassCacheRef.current.delete(key);
        schoolClassPromiseRef.current.delete(key);
      }
      const cached = schoolClassCacheRef.current.get(key);
      if (cached) return cached;

      const pending = schoolClassPromiseRef.current.get(key);
      if (pending) return pending;

      const request = (async () => {
        try {
          const rows = await fetchSchoolClassesFor(clean);
          schoolClassCacheRef.current.set(key, rows);
          return rows;
        } catch {
          return key === selectedSchool.trim().toLowerCase() ? schoolClasses : [];
        } finally {
          schoolClassPromiseRef.current.delete(key);
        }
      })();
      schoolClassPromiseRef.current.set(key, request);
      return request;
    },
    [schoolClasses, selectedSchool]
  );

  const buildScheduleRows = useCallback(
    async (parsed: ScheduleClass[], topLevelSchool: string | null) => {
      const stagedRaw = parsed
        .map((item, index) => {
          const title = String(item.title || '').trim().slice(0, 80);
          if (!title) return null;
          const teacher = String(item.teacher || '').trim().slice(0, 60);
          const parsedBlock = typeof item.block === 'number' ? item.block : null;
          const block =
            parsedBlock !== null && parsedBlock >= 1 && parsedBlock <= 12 ? parsedBlock : null;
          const { resolvedSchool, rawCandidate } = resolveScheduleClassSchool(
            item.school,
            topLevelSchool,
            userSchools
          );
          return {
            id: `schedule-${index}-${Date.now()}`,
            title,
            teacher,
            block,
            room: item.room ? String(item.room).trim().slice(0, 40) : null,
            school: resolvedSchool,
            detectedSchool: resolvedSchool ? null : rawCandidate,
            needsBlockEdit: false,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      // Merge duplicate title + teacher entries before matching (e.g. A/B day repeats)
      const staged: typeof stagedRaw = [];
      const mergedByKey = new Map<string, typeof stagedRaw[number]>();
      for (const item of stagedRaw) {
        const key = `${titleKey(item.title)}|${titleKey(item.teacher)}`;
        const existing = mergedByKey.get(key);
        if (!existing) {
          mergedByKey.set(key, item);
          staged.push(item);
        } else {
          if (existing.block !== null && item.block !== null && existing.block !== item.block) {
            existing.block = Math.min(existing.block, item.block);
            existing.needsBlockEdit = true;
          } else if (existing.block === null && item.block !== null) {
            existing.block = item.block;
          }
          if (!existing.room && item.room) existing.room = item.room;
          if (!existing.school && item.school) {
            existing.school = item.school;
            existing.detectedSchool = null;
          } else if (!existing.detectedSchool && item.detectedSchool) {
            existing.detectedSchool = item.detectedSchool;
          }
        }
      }

      // Block sanity check: if 3+ rows share the same block and there are 4+ rows, clear that block
      if (staged.length >= 4) {
        const blockCounts = new Map<number, number>();
        for (const item of staged) {
          if (item.block !== null) {
            blockCounts.set(item.block, (blockCounts.get(item.block) || 0) + 1);
          }
        }
        for (const item of staged) {
          if (item.block !== null && (blockCounts.get(item.block) || 0) >= 3) {
            item.block = null;
          }
        }
      }

      const uniqueSchools = Array.from(
        new Set(
          staged
            .map((item) => item.school)
            .filter((item): item is string => Boolean(item))
        )
      );
      await Promise.all(uniqueSchools.map((name) => loadCachedSchoolClasses(name)));

      const rows: ScheduleRow[] = [];
      const seenResolvedCodes = new Set<string>();
      for (const item of staged) {
        const { needsBlockEdit, ...rowBase } = item;
        if (!item.school) {
          rows.push({
            ...rowBase,
            selected: true,
            status: 'ready',
            match: null,
            candidates: [],
            ambiguous: false,
            choosing: false,
            editing: needsBlockEdit,
          });
          continue;
        }

        const pool = schoolClassCacheRef.current.get(item.school.toLowerCase()) || [];
        const resolved = await resolveMatch(
          item.title,
          item.teacher,
          item.block,
          pool,
          item.school
        );
        const normMatchCode = resolved.match ? normalizeClassCode(resolved.match.code) : '';
        const local = resolved.match ? localClassForCode(resolved.match.code) : undefined;
        const alreadyAdded = Boolean(local) || (Boolean(normMatchCode) && seenResolvedCodes.has(normMatchCode));
        const canCreate = !resolved.match && item.block !== null;
        const shouldSelect = !alreadyAdded && !resolved.ambiguous && (Boolean(resolved.match) || canCreate);
        if (normMatchCode && !alreadyAdded && !resolved.ambiguous) {
          seenResolvedCodes.add(normMatchCode);
        }

        rows.push({
          ...rowBase,
          selected: shouldSelect,
          status: alreadyAdded ? 'added' : 'ready',
          match: resolved.match,
          candidates: resolved.candidates,
          ambiguous: resolved.ambiguous,
          choosing: false,
          editing: needsBlockEdit,
        });
      }
      setScheduleRows(rows);
    },
    [loadCachedSchoolClasses, localClassForCode, resolveMatch, userSchools]
  );

  const assignSchoolToRows = useCallback(
    async (rowIds: string[], targetSchool: string, forceRefresh = false) => {
      const cleanSchool = targetSchool.trim();
      if (!cleanSchool || rowIds.length === 0) return;
      const targetIdSet = new Set(rowIds);

      setScheduleRows((prev) =>
        prev.map((row) =>
          targetIdSet.has(row.id)
            ? {
                ...row,
                school: cleanSchool,
                detectedSchool: null,
                match: null,
                candidates: [],
                ambiguous: false,
                choosing: false,
                status: 'ready',
                error: undefined,
              }
            : row
        )
      );

      const pool = await loadCachedSchoolClasses(cleanSchool, forceRefresh);
      const currentRows = scheduleRowsRef.current;

      const resolvedById = new Map<
        string,
        {
          match: SchoolClassRow | null;
          candidates: SchoolClassRow[];
          ambiguous: boolean;
          alreadyAdded: boolean;
          selected: boolean;
        }
      >();

      for (const row of currentRows) {
        if (!targetIdSet.has(row.id)) continue;
        const resolved = await resolveMatch(row.title, row.teacher, row.block, pool, cleanSchool);
        const local = resolved.match ? localClassForCode(resolved.match.code) : undefined;
        const alreadyAdded = Boolean(local);
        const canCreate = !resolved.match && row.block !== null;
        resolvedById.set(row.id, {
          match: resolved.match,
          candidates: resolved.candidates,
          ambiguous: resolved.ambiguous,
          alreadyAdded,
          selected: !alreadyAdded && !resolved.ambiguous && (Boolean(resolved.match) || canCreate),
        });
      }

      setScheduleRows((prev) =>
        prev.map((row) => {
          const updated = resolvedById.get(row.id);
          if (!updated) return row;
          return {
            ...row,
            school: cleanSchool,
            detectedSchool: null,
            match: updated.match,
            candidates: updated.candidates,
            ambiguous: updated.ambiguous,
            choosing: false,
            status: updated.alreadyAdded ? 'added' : 'ready',
            selected: updated.selected,
            error: undefined,
          };
        })
      );
    },
    [loadCachedSchoolClasses, localClassForCode, resolveMatch]
  );

  const openSchoolPickerForTarget = useCallback(
    (target: PendingSchoolTarget) => {
      pendingSchoolTargetRef.current = target;
      schoolPickerReturnRef.current = 'schedule';
      changeView('school');
    },
    [changeView]
  );

  const openSchoolChoiceSheet = useCallback(
    (title: string, target: PendingSchoolTarget, onSelectExisting: (schoolName: string) => void) => {
      const options = [...userSchools, 'Find another school', 'Cancel'];
      if (Platform.OS === 'ios') {
        ActionSheetIOS.showActionSheetWithOptions(
          {
            title,
            options,
            cancelButtonIndex: options.length - 1,
          },
          (index) => {
            if (index >= 0 && index < userSchools.length) {
              onSelectExisting(userSchools[index]);
            } else if (index === userSchools.length) {
              openSchoolPickerForTarget(target);
            }
          }
        );
        return;
      }

      Alert.alert(title, undefined, [
        ...userSchools.map((item) => ({
          text: item,
          onPress: () => onSelectExisting(item),
        })),
        { text: 'Find another school', onPress: () => openSchoolPickerForTarget(target) },
        { text: 'Cancel', style: 'cancel' },
      ]);
    },
    [openSchoolPickerForTarget, userSchools]
  );

  const promptRowSchool = useCallback(
    (rowId: string) => {
      openSchoolChoiceSheet('Choose School', { mode: 'row', rowId }, (picked) => {
        void assignSchoolToRows([rowId], picked);
      });
    },
    [assignSchoolToRows, openSchoolChoiceSheet]
  );

  const promptSectionMove = useCallback(
    (fromSchool: string | null) => {
      const targetIds = scheduleRowsRef.current
        .filter((row) => (fromSchool === null ? row.school === null : row.school === fromSchool))
        .map((row) => row.id);
      if (targetIds.length === 0) return;

      openSchoolChoiceSheet(
        'Move all to...',
        { mode: 'section', fromSchool },
        (picked) => {
          void assignSchoolToRows(targetIds, picked);
        }
      );
    },
    [assignSchoolToRows, openSchoolChoiceSheet]
  );

  const captureSchedule = useCallback(
    async (source: 'camera' | 'library') => {
      setScheduleStage('reading');
      setScheduleError('');
      setSchedulePermissionDenied(false);
      setScheduleRows([]);
      schoolClassCacheRef.current.clear();
      schoolClassPromiseRef.current.clear();
      try {
        let result: ImagePicker.ImagePickerResult;
        if (source === 'camera') {
          const permission = await ImagePicker.requestCameraPermissionsAsync();
          if (!permission.granted) {
            setScheduleStage('error');
            setSchedulePermissionDenied(true);
            setScheduleError('Camera access is off. Turn it on in Settings.');
            return;
          }
          result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
        } else {
          const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!permission.granted) {
            setScheduleStage('error');
            setSchedulePermissionDenied(true);
            setScheduleError('Photo library access is off. Turn it on in Settings.');
            return;
          }
          result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 1,
          });
        }

        if (result.canceled || !result.assets[0]) {
          setScheduleStage('idle');
          return;
        }

        const asset = result.assets[0];
        const width = asset.width || 0;
        const height = asset.height || 0;
        const longEdge = Math.max(width, height);
        const actions: ImageManipulator.Action[] = [];
        if (longEdge > 1600 && width > 0 && height > 0) {
          if (width >= height) actions.push({ resize: { width: 1600 } });
          else actions.push({ resize: { height: 1600 } });
        }

        const processed = await ImageManipulator.manipulateAsync(asset.uri, actions, {
          compress: 0.7,
          format: ImageManipulator.SaveFormat.JPEG,
          base64: true,
        });

        if (!processed.base64) {
          setScheduleStage('error');
          setScheduleError("Couldn't read that image. Check your connection and try again.");
          return;
        }

        // The image stays in this local variable: it is never stored, uploaded, or logged.
        const parsed = await parseScheduleImage(processed.base64, selectedSchool);

        if (!parsed.ok) {
          if (parsed.kind === 'ai_disabled') {
            setScheduleStage('ai-off');
            return;
          }
          if (parsed.kind === 'no_classes') {
            setScheduleStage('error');
            setScheduleError(
              "Couldn't find classes in that image. Try a clearer screenshot of your schedule."
            );
            return;
          }
          if (parsed.kind === 'too_large') {
            setScheduleStage('error');
            setScheduleError('That image is too large. Try a smaller screenshot of your schedule.');
            return;
          }
          setScheduleStage('error');
          setScheduleError("Couldn't read that image. Check your connection and try again.");
          return;
        }

        await buildScheduleRows(parsed.classes, parsed.school);
        setScheduleStage('review');
      } catch {
        setScheduleStage('error');
        setScheduleError("Couldn't read that image. Check your connection and try again.");
      }
    },
    [buildScheduleRows, selectedSchool]
  );

  const showScheduleSourceSheet = useCallback(() => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ['Take Photo', 'Choose from Library', 'Cancel'],
          cancelButtonIndex: 2,
          title: 'Add from Schedule',
        },
        (index) => {
          if (index === 0) void captureSchedule('camera');
          else if (index === 1) void captureSchedule('library');
        }
      );
      return;
    }

    Alert.alert('Add from Schedule', 'Choose a screenshot or photo of your schedule.', [
      { text: 'Take Photo', onPress: () => void captureSchedule('camera') },
      { text: 'Choose from Library', onPress: () => void captureSchedule('library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [captureSchedule]);

  // Wait for a consent alert to finish dismissing before presenting the native
  // photo action sheet; iOS cannot present both at once.
  const openScheduleSourceAfterAlert = useCallback(() => {
    setTimeout(() => {
      if (isPresentedRef.current && viewRef.current === 'schedule') {
        showScheduleSourceSheet();
      }
    }, 300);
  }, [showScheduleSourceSheet]);

  const beginSchedule = useCallback(async () => {
    changeView('schedule');
    setScheduleStage('idle');
    setScheduleRows([]);
    setScheduleError('');

    if (aiOptedOut && !aiConsentAt) {
      setScheduleStage('ai-off');
      return;
    }
    if (!aiConsentAt) {
      const allowed = requireAIConsent ? await requireAIConsent('Add from Schedule') : false;
      if (!allowed) {
        setScheduleStage('ai-off');
        return;
      }
      openScheduleSourceAfterAlert();
      return;
    }
    showScheduleSourceSheet();
  }, [aiConsentAt, aiOptedOut, changeView, openScheduleSourceAfterAlert, requireAIConsent, showScheduleSourceSheet]);

  const enableAIAndRetry = useCallback(async () => {
    // Always go through the existing consent disclosure instead of writing
    // consent directly from this row.
    const allowed = requireAIConsent ? await requireAIConsent('Add from Schedule') : false;
    if (!allowed) return;
    setScheduleStage('idle');
    openScheduleSourceAfterAlert();
  }, [openScheduleSourceAfterAlert, requireAIConsent]);

  const toggleRowSelected = useCallback((rowId: string) => {
    select();
    setScheduleRows((prev) =>
      prev.map((row) => (row.id === rowId && row.status !== 'added' ? { ...row, selected: !row.selected } : row))
    );
  }, []);

  const startRowChoice = useCallback((rowId: string) => {
    tap();
    setScheduleRows((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, choosing: !row.choosing, editing: false } : row))
    );
  }, []);

  const chooseCandidate = useCallback(
    (rowId: string, candidate: SchoolClassRow) => {
      tap();
      setScheduleRows((prev) =>
        prev.map((row) => {
          if (row.id !== rowId) return row;
          const local = localClassForCode(candidate.code);
          const alreadyAdded = Boolean(local);
          return {
            ...row,
            match: candidate,
            ambiguous: false,
            choosing: false,
            selected: !alreadyAdded,
            status: alreadyAdded ? 'added' : 'ready',
          };
        })
      );
    },
    [localClassForCode]
  );

  const updateScheduleRow = useCallback((rowId: string, patch: Partial<ScheduleRow>) => {
    setScheduleRows((prev) => prev.map((row) => (row.id === rowId ? { ...row, ...patch } : row)));
  }, []);

  const finishRowEdit = useCallback(
    async (rowId: string) => {
      const row = scheduleRows.find((item) => item.id === rowId);
      if (!row) return;
      updateScheduleRow(rowId, { editing: false });
      if (!row.school) {
        updateScheduleRow(rowId, {
          match: null,
          candidates: [],
          ambiguous: false,
          choosing: false,
          status: 'ready',
          error: undefined,
        });
        return;
      }

      const pool = await loadCachedSchoolClasses(row.school);
      const resolved = await resolveMatch(
        row.title,
        row.teacher,
        row.block,
        pool,
        row.school
      );
      const local = resolved.match ? localClassForCode(resolved.match.code) : undefined;
      const alreadyAdded = Boolean(local);
      updateScheduleRow(rowId, {
        match: resolved.match,
        candidates: resolved.candidates,
        ambiguous: resolved.ambiguous,
        choosing: false,
        status: alreadyAdded ? 'added' : 'ready',
        selected: alreadyAdded
          ? false
          : !resolved.ambiguous && (Boolean(resolved.match) || row.block !== null),
        error: undefined,
      });
    },
    [loadCachedSchoolClasses, localClassForCode, resolveMatch, scheduleRows, updateScheduleRow]
  );

  const addScheduleRow = useCallback(
    async (row: ScheduleRow): Promise<'added' | 'joined_existing' | false> => {
      setAddingRowId(row.id);
      const targetSchool = row.school || '';
      let outcome: 'added' | 'joined_existing' = 'added';
      try {
        if (!targetSchool) throw new Error('school_missing');
        if (row.match) {
          const matchCodeNorm = normalizeClassCode(row.match.code);
          const local = localClassForCode(row.match.code);
          if (!local && (!matchCodeNorm || !addedCodesRef.current.has(matchCodeNorm))) {
            const joined = await lookupClassByCode(row.match.code, userName);
            if (!joined) throw new Error('join_failed');
            onAddClass(joined);
            if (matchCodeNorm) addedCodesRef.current.add(matchCodeNorm);
          }
        } else {
          if (row.ambiguous) throw new Error('choose_first');
          const title = row.title.trim();
          if (!title) throw new Error('title_missing');
          if (row.block === null) throw new Error('block_missing');
          const block = blockValue(row.block);
          const claimResult = await claimNewClassCode({
            title,
            block,
            teacher: row.teacher.trim(),
            school: targetSchool,
          });
          if (!claimResult) throw new Error('create_failed');

          const claimedCodeNorm = normalizeClassCode(claimResult.code);
          if (claimResult.joinedExisting) {
            outcome = 'joined_existing';
            const localExisting = localClassForCode(claimResult.code);
            if (!localExisting && (!claimedCodeNorm || !addedCodesRef.current.has(claimedCodeNorm))) {
              const joined = await lookupClassByCode(claimResult.code, userName);
              if (!joined) throw new Error('join_failed');
              onAddClass(joined);
              if (claimedCodeNorm) addedCodesRef.current.add(claimedCodeNorm);
            }
          } else if (!claimedCodeNorm || !addedCodesRef.current.has(claimedCodeNorm)) {
            if (!localClassForCode(claimResult.code)) {
              const template = pickClassTemplate(title);
              const apFramework = getAPCourseFramework(title);
              const newClass: ClassData = {
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                title,
                block,
                classCode: claimResult.code,
                image: getClassImage(row.title),
                classmates: 1,
                classmateNames: userName ? [userName] : [],
                documents: 0,
                color: colors.maroon,
                description: `${classTemplateLabel(template)} class`,
                files: [],
                units: apFramework ? buildAPUnits(apFramework) : buildStarterUnits(template),
                school: targetSchool,
                teacher: row.teacher.trim() || undefined,
                template,
              };
              onAddClass(newClass);
            }
            if (claimedCodeNorm) addedCodesRef.current.add(claimedCodeNorm);
          }
        }

        setScheduleRows((prev) => prev.filter((item) => item.id !== row.id));
        return outcome;
      } catch (err) {
        const errCode = (err as Error)?.message;
        const message =
          errCode === 'school_missing'
            ? 'Pick a school first.'
            : errCode === 'choose_first'
              ? 'Choose a class first.'
              : errCode === 'block_missing'
                ? 'Choose a block to create this class.'
                : errCode === 'title_missing'
                  ? 'Enter a class name first.'
                  : "Couldn't add this class. Tap Retry.";
        setScheduleRows((prev) =>
          prev.map((item) =>
            item.id === row.id
              ? { ...item, status: 'failed', error: message, selected: true }
              : item
          )
        );
        return false;
      } finally {
        setAddingRowId(null);
      }
    },
    [localClassForCode, onAddClass, userName]
  );

  const addSelectedSchedule = useCallback(async () => {
    if (addingSchedule) return;
    const selectedRows = scheduleRows.filter((row) => row.selected && row.status !== 'added');
    if (selectedRows.length === 0 || selectedRows.some((row) => !row.school)) return;

    setAddingSchedule(true);
    let failures = 0;
    let joinedExistingCount = 0;
    const processedCodes = new Set<string>();
    for (let index = 0; index < selectedRows.length; index += 1) {
      const row = selectedRows[index];
      const code = row.match?.code.toLowerCase();
      if (code) {
        if (processedCodes.has(code)) {
          setScheduleRows((prev) => prev.filter((item) => item.id !== row.id));
          continue;
        }
        processedCodes.add(code);
      }
      setScheduleProgress(`Adding ${index + 1} of ${selectedRows.length}…`);
      const result = await addScheduleRow(row);
      if (result === false) failures += 1;
      else if (result === 'joined_existing') joinedExistingCount += 1;
    }
    setScheduleProgress('');
    setAddingSchedule(false);

    if (failures === 0) {
      success();
      onClose();
      if (joinedExistingCount > 0) {
        Alert.alert('Joined Class', 'This class already exists. You joined it.');
      }
    } else {
      hapticError();
      if (joinedExistingCount > 0) {
        Alert.alert('Joined Class', 'This class already exists. You joined it.');
      }
    }
  }, [addScheduleRow, addingSchedule, onClose, scheduleRows]);

  const retryScheduleRow = useCallback(
    async (row: ScheduleRow) => {
      if (addingSchedule) return;
      setAddingSchedule(true);
      setScheduleProgress('Retrying…');
      const result = await addScheduleRow(row);
      setScheduleProgress('');
      setAddingSchedule(false);
      if (result !== false) {
        if (result === 'joined_existing') {
          Alert.alert('Joined Class', 'This class already exists. You joined it.');
        }
        if (scheduleRows.filter((item) => item.id !== row.id).length === 0) {
          success();
          onClose();
        }
      }
    },
    [addScheduleRow, addingSchedule, onClose, scheduleRows]
  );

  // ── Derived lists ─────────────────────────────────────────────
  const filteredClasses = useMemo(() => {
    const clean = query.trim().toLowerCase();
    if (!clean) return schoolClasses;
    return schoolClasses.filter(
      (row) =>
        row.title.toLowerCase().includes(clean) || row.teacher.toLowerCase().includes(clean)
    );
  }, [query, schoolClasses]);

  const teacherSuggestions = useMemo(() => {
    const typed = createTeacher.trim().toLowerCase();
    const seen = new Set<string>();
    const suggestions: string[] = [];
    for (const row of schoolClasses) {
      const teacher = row.teacher.trim();
      const key = teacher.toLowerCase();
      if (!teacher || seen.has(key)) continue;
      if (typed && !key.includes(typed)) continue;
      seen.add(key);
      suggestions.push(teacher);
      if (suggestions.length >= 5) break;
    }
    return suggestions;
  }, [createTeacher, schoolClasses]);

  const selectedScheduleCount = scheduleRows.filter(
    (row) => row.selected && row.status !== 'added'
  ).length;

  const unresolvedSelectedCount = scheduleRows.filter(
    (row) => row.selected && row.status !== 'added' && !row.school
  ).length;

  const scheduleSections = useMemo(() => {
    const unknownRows: ScheduleRow[] = [];
    const bySchool = new Map<string, ScheduleRow[]>();
    for (const row of scheduleRows) {
      if (!row.school) {
        unknownRows.push(row);
        continue;
      }
      const existing = bySchool.get(row.school);
      if (existing) existing.push(row);
      else bySchool.set(row.school, [row]);
    }
    const sections: { title: string; school: string | null; rows: ScheduleRow[] }[] = [];
    if (unknownRows.length > 0) {
      sections.push({ title: 'Which school?', school: null, rows: unknownRows });
    }
    for (const [schoolName, rows] of bySchool.entries()) {
      sections.push({ title: schoolName, school: schoolName, rows });
    }
    return sections;
  }, [scheduleRows]);

  const createLabel = query.trim()
    ? `Create “${query.trim()}”`
    : 'Create a New Class';

  const codeIsReady = normalizeClassCode(codeValue).length >= MIN_CLASS_CODE_LENGTH;

  // ── Header ────────────────────────────────────────────────────
  const headerTitle =
    view === 'school'
      ? 'Add a School'
      : view === 'schedule' && scheduleStage === 'review'
        ? 'Your Schedule'
        : 'Add a Class';

  const renderHeader = () => {
    const isRoot = view === 'choice';
    return (
      <View style={styles.headerRow}>
        <View
          style={addingSchedule && !isRoot ? { opacity: 0.5 } : undefined}
          pointerEvents={addingSchedule && !isRoot ? 'none' : 'auto'}
        >
          {isRoot ? (
            <GlassIconButton
              icon="close"
              sfSymbol="xmark"
              onPress={onClose}
              accessibilityLabel="Cancel"
              size={44}
            />
          ) : (
            <GlassIconButton
              icon="chevron-back"
              sfSymbol="chevron.left"
              onPress={handleBack}
              accessibilityLabel="Back"
              size={44}
            />
          )}
        </View>

        <View style={styles.headerTitleWrap} pointerEvents="none">
          <Text style={styles.headerTitle} numberOfLines={1}>
            {headerTitle}
          </Text>
        </View>

        {view === 'create' ? (
          <GlassActionPill
            label="Create"
            onPress={() => void handleCreate()}
            disabled={!canCreate}
            busy={createBusy !== null}
            accessibilityLabel="Create class"
            useGlass={useGlass}
            reduceTransparency={reduceTransparency}
          />
        ) : view === 'code' ? (
          <GlassActionPill
            label="Join"
            onPress={() => void submitCode()}
            disabled={!codeIsReady || codeBusy}
            busy={codeBusy}
            accessibilityLabel="Join class"
            useGlass={useGlass}
            reduceTransparency={reduceTransparency}
          />
        ) : (
          <View style={styles.sideBtnRight} />
        )}
      </View>
    );
  };

  // ── Choice view ───────────────────────────────────────────────
  const renderChoice = () => (
    <ScrollView
      ref={formScrollRef}
      style={styles.list}
      contentContainerStyle={styles.choiceContent}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <Pressable
        onPress={() => {
          tap();
          void beginSchedule();
        }}
        style={({ pressed }) => [
          styles.choiceCard,
          useGlass && styles.choiceCardGlassSurface,
          pressed && styles.choiceCardPressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel="Scan Your Schedule. Snap or pick a screenshot and we'll add every class."
      >
        <View style={styles.choiceIconWrap}>
          <SymbolView
            name="camera.viewfinder"
            size={24}
            tintColor={colors.maroon}
            fallback={<Ionicons name="camera-outline" size={24} color={colors.maroon} />}
          />
        </View>
        <View style={styles.choiceTextWrap}>
          <Text style={styles.choiceTitle}>Scan Your Schedule</Text>
          <Text style={styles.choiceSub} numberOfLines={2}>
            Snap or pick a screenshot and we'll add every class.
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
      </Pressable>

      <Pressable
        onPress={() => {
          tap();
          goBackToSearch();
        }}
        style={({ pressed }) => [
          styles.choiceCard,
          useGlass && styles.choiceCardGlassSurface,
          pressed && styles.choiceCardPressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel="Add Manually. Search your school's classes or create one."
      >
        <View style={styles.choiceIconWrap}>
          <SymbolView
            name="plus.magnifyingglass"
            size={24}
            tintColor={colors.maroon}
            fallback={<Ionicons name="search" size={24} color={colors.maroon} />}
          />
        </View>
        <View style={styles.choiceTextWrap}>
          <Text style={styles.choiceTitle}>Add Manually</Text>
          <Text style={styles.choiceSub} numberOfLines={2}>
            Search your school's classes or create one.
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
      </Pressable>

      <TouchableOpacity
        style={styles.codeButton}
        onPress={() => {
          tap();
          codeOriginRef.current = 'choice';
          changeView('code');
          setJoinError('');
          setTimeout(() => codeInputRef.current?.focus(), 260);
        }}
        accessibilityRole="button"
        accessibilityLabel="Join with a Code"
      >
        <Text style={styles.codeButtonText}>Join with a Code</Text>
      </TouchableOpacity>
    </ScrollView>
  );

  // ── Search view ───────────────────────────────────────────────
  const renderSearch = () => (
    <>
      {userSchools.length > 1 && (
        <ScrollView
          horizontal
          style={styles.schoolChipsScroll}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.schoolChips}
          keyboardShouldPersistTaps="handled"
        >
          {userSchools.map((item) => {
            const active = item === selectedSchool;
            return (
              <TouchableOpacity
                key={item}
                onPress={() => {
                  select();
                  setSelectedSchool(item);
                }}
                style={[styles.schoolChip, active && styles.schoolChipActive]}
                hitSlop={{ top: 5, bottom: 5 }}
                accessibilityRole="button"
                accessibilityLabel={`Search ${item}`}
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.schoolChipText, active && styles.schoolChipTextActive]} numberOfLines={1}>
                  {item}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={colors.textTertiary} />
        <TextInput
          ref={searchInputRef}
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder={selectedSchool ? `Search classes at ${selectedSchool}` : 'Search classes'}
          placeholderTextColor={colors.textTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel={selectedSchool ? `Search classes at ${selectedSchool}` : 'Search classes'}
        />
        {query.length > 0 && (
          <TouchableOpacity
            onPress={() => setQuery('')}
            hitSlop={13}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
          </TouchableOpacity>
        )}
      </View>

      <ScrollView
        ref={searchListRef}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
      >
        {userSchools.length === 0 && (
          <TouchableOpacity
            style={styles.joinSchoolRow}
            onPress={() => {
              schoolPickerReturnRef.current = 'search';
              changeView('school');
            }}
            accessibilityRole="button"
            accessibilityLabel="Join a school to see its classes"
          >
            <Ionicons name="school-outline" size={20} color={colors.maroon} />
            <Text style={styles.joinSchoolText}>Join a school to see its classes</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
          </TouchableOpacity>
        )}

        {userSchools.length > 0 && loadingClasses && (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors.maroon} />
            <Text style={styles.loadingText}>Loading classes…</Text>
          </View>
        )}

        {userSchools.length > 0 && !loadingClasses && classesError.length > 0 && (
          <View style={styles.classesErrorRow}>
            <Text style={styles.classesErrorText}>{classesError}</Text>
            <TouchableOpacity
              style={styles.retryBtn}
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={retryClasses}
              accessibilityRole="button"
              accessibilityLabel="Retry loading school classes"
            >
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        {userSchools.length > 0 &&
          !loadingClasses &&
          classesError.length === 0 &&
          filteredClasses.length === 0 && (
            <View style={styles.emptyRow}>
              <Text style={styles.emptyText}>
                {query.trim()
                  ? `No classes match “${query.trim()}”.`
                  : `No classes found at ${selectedSchool}.`}
              </Text>
              {!query.trim() && (
                <TouchableOpacity
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  onPress={retryClasses}
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading school classes"
                >
                  <Text style={styles.retryText}>Retry</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

        {filteredClasses.map((row) => {
          const local = localClassForCode(row.code);
          const joined = Boolean(local);
          const busy = joiningCode === row.code;
          if (joined) {
            return (
              <TouchableOpacity
                key={row.code}
                style={styles.classRow}
                onPress={() => void handleRowJoin(row)}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={`${row.title}${row.teacher ? `, ${row.teacher}` : ''}${row.block ? `, ${row.block}` : ''}, joined`}
                accessibilityState={{ busy }}
              >
                <View style={styles.classRowText}>
                  <Text style={styles.classRowTitle} numberOfLines={1}>
                    {row.title}
                  </Text>
                  <Text style={styles.classRowSub} numberOfLines={1}>
                    {row.teacher ? `${row.teacher} · ${row.block || 'No block'}` : row.block || 'No block'}
                  </Text>
                </View>
                <View style={styles.joinedPill}>
                  <Ionicons name="checkmark" size={13} color="#059669" />
                  <Text style={styles.joinedPillText}>Joined</Text>
                </View>
                <Ionicons name="chevron-forward" size={17} color={colors.textTertiary} />
              </TouchableOpacity>
            );
          }

          return (
            <View key={row.code} style={styles.classRow}>
              <TouchableOpacity
                style={styles.classRowText}
                onPress={() =>
                  setPreviewTarget({
                    code: row.code,
                    title: row.title,
                    teacher: row.teacher,
                    block: row.block,
                    school: selectedSchool,
                    memberCount: row.memberCount,
                  })
                }
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={`Preview ${row.title}${row.teacher ? `, ${row.teacher}` : ''}${row.block ? `, ${row.block}` : ''}, ${row.memberCount} ${row.memberCount === 1 ? 'classmate' : 'classmates'}`}
              >
                <Text style={styles.classRowTitle} numberOfLines={1}>
                  {row.title}
                </Text>
                <Text style={styles.classRowSub} numberOfLines={1}>
                  {[
                    row.teacher || null,
                    row.block || 'No block',
                    `${row.memberCount} ${row.memberCount === 1 ? 'classmate' : 'classmates'}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.searchJoinBtn}
                onPress={() => void handleRowJoin(row)}
                disabled={busy}
                hitSlop={{ top: 6, bottom: 6, left: 4, right: 6 }}
                accessibilityRole="button"
                accessibilityLabel={`Join ${row.title}`}
                accessibilityState={{ busy }}
              >
                {busy ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text style={styles.searchJoinBtnText}>Join</Text>
                )}
              </TouchableOpacity>
            </View>
          );
        })}

        {joinError.length > 0 && <Text style={styles.errorText}>{joinError}</Text>}

        <TouchableOpacity
          style={styles.actionRow}
          onPress={() => openCreate(query)}
          accessibilityRole="button"
          accessibilityLabel={createLabel}
        >
          <View style={styles.actionIcon}>
            <Ionicons name="add" size={21} color={colors.maroon} />
          </View>
          <Text style={styles.actionText} numberOfLines={1}>
            {createLabel}
          </Text>
          <Ionicons name="chevron-forward" size={17} color={colors.textTertiary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.codeButton}
          onPress={() => {
            codeOriginRef.current = 'search';
            changeView('code');
            setJoinError('');
            setTimeout(() => codeInputRef.current?.focus(), 260);
          }}
          accessibilityRole="button"
          accessibilityLabel="Join with a Code"
        >
          <Text style={styles.codeButtonText}>Join with a Code</Text>
        </TouchableOpacity>
      </ScrollView>
    </>
  );

  // ── Create view ───────────────────────────────────────────────
  const renderCreate = () => (
    <ScrollView
      ref={formScrollRef}
      style={styles.list}
      contentContainerStyle={styles.formContent}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      showsVerticalScrollIndicator={false}
      automaticallyAdjustKeyboardInsets
    >
      {duplicateMatch && (
        <View style={styles.duplicateCard}>
          <Text style={styles.duplicateText}>
            Already on Citadel: {duplicateMatch.title}
            {duplicateMatch.teacher ? `, ${duplicateMatch.teacher}` : ''}
            {duplicateMatch.block ? `, ${duplicateMatch.block}` : ''} · Join
          </Text>
          <View style={styles.duplicateActions}>
            <TouchableOpacity
              style={styles.primarySmall}
              onPress={() => void joinDuplicate()}
              disabled={createBusy !== null}
              accessibilityRole="button"
              accessibilityLabel="Join this class"
            >
              {createBusy ? (
                <ActivityIndicator size="small" color="white" />
              ) : (
                <Text style={styles.primarySmallText}>Join</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.secondarySmall}
              onPress={() => void handleCreateAnyway()}
              disabled={createBusy !== null}
              accessibilityRole="button"
              accessibilityLabel="Create anyway"
            >
              <Text style={styles.secondarySmallText}>Create Anyway</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <Text style={styles.label}>Class Name</Text>
      <TextInput
        style={styles.input}
        value={createName}
        onChangeText={(value) => {
          setCreateName(value);
          setDuplicateMatch(null);
          setCreateError('');
        }}
        placeholder="e.g. AP Biology"
        placeholderTextColor={colors.textTertiary}
        autoFocus
        editable={createBusy === null}
        returnKeyType="next"
        accessibilityLabel="Class Name"
      />

      <Text style={styles.label}>Teacher</Text>
      <TextInput
        style={styles.input}
        value={createTeacher}
        onChangeText={(value) => {
          setCreateTeacher(value);
          setDuplicateMatch(null);
          setCreateError('');
        }}
        placeholder="e.g. Mr. Smith (optional)"
        placeholderTextColor={colors.textTertiary}
        autoCapitalize="words"
        editable={createBusy === null}
        returnKeyType="done"
        accessibilityLabel="Teacher"
      />
      {teacherSuggestions.length > 0 && (
        <View style={styles.suggestionRow}>
          {teacherSuggestions.map((teacher) => (
            <TouchableOpacity
              key={teacher}
              style={styles.suggestionChip}
              hitSlop={{ top: 5, bottom: 5 }}
              disabled={createBusy !== null}
              onPress={() => {
                select();
                setCreateTeacher(teacher);
                setDuplicateMatch(null);
                setCreateError('');
              }}
              accessibilityRole="button"
              accessibilityLabel={`Use teacher ${teacher}`}
            >
              <Text style={styles.suggestionText}>{teacher}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <Text style={styles.label}>Block</Text>
      <View style={styles.blockWrap}>
        {BLOCKS.map((num) => {
          const value = blockValue(num);
          const active = createBlock === value;
          return (
            <TouchableOpacity
              key={num}
              style={[styles.blockChip, active && styles.blockChipActive]}
              disabled={createBusy !== null}
              onPress={() => {
                select();
                setCreateBlock(value);
                setDuplicateMatch(null);
                setCreateError('');
              }}
              accessibilityRole="button"
              accessibilityLabel={`Block ${num}`}
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.blockChipText, active && styles.blockChipTextActive]}>{num}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {createError.length > 0 && <Text style={styles.errorText}>{createError}</Text>}
    </ScrollView>
  );

  // ── Code view ─────────────────────────────────────────────────
  const renderCode = () => (
    <ScrollView
      ref={formScrollRef}
      style={styles.list}
      contentContainerStyle={styles.formContent}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      automaticallyAdjustKeyboardInsets
    >
      <Text style={styles.label}>Class Code</Text>
      <TextInput
        ref={codeInputRef}
        style={[styles.input, styles.codeInput]}
        value={codeValue}
        onChangeText={(value) => {
          setCodeValue(value);
          setJoinError('');
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder="Ex: HUG-4B9P"
        placeholderTextColor={colors.textTertiary}
        autoFocus
        returnKeyType="go"
        onSubmitEditing={() => void submitCode()}
        accessibilityLabel="Class Code"
      />
      <Text style={styles.codeHint}>Use the exact class code shared by your teacher or a classmate.</Text>
      {joinError.length > 0 && <Text style={styles.errorText}>{joinError}</Text>}
    </ScrollView>
  );

  // ── School picker view ────────────────────────────────────────
  const renderSchoolPicker = () => (
    <ScrollView
      ref={formScrollRef}
      style={styles.list}
      contentContainerStyle={styles.formContent}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      automaticallyAdjustKeyboardInsets
    >
      <SchoolPicker
        selectedSchools={userSchools}
        onAdd={(name) => {
          void (async () => {
            const trimmed = name.trim();
            if (!trimmed) return;
            const merged = appendUserSchools(userSchools, [trimmed], selectedSchool);
            if (onUpdateProfile) {
              await onUpdateProfile({
                schools: merged.schools,
                primarySchool: merged.primarySchool,
              });
            }
            setSelectedSchool(trimmed);
            if (schoolPickerReturnRef.current === 'schedule') {
              const target = pendingSchoolTargetRef.current;
              pendingSchoolTargetRef.current = null;
              schoolPickerReturnRef.current = null;
              changeView('schedule');
              if (target) {
                const targetIds =
                  target.mode === 'row'
                    ? [target.rowId]
                    : scheduleRowsRef.current
                        .filter((row) =>
                          target.fromSchool === null
                            ? row.school === null
                            : row.school === target.fromSchool
                        )
                        .map((row) => row.id);
                if (targetIds.length > 0) {
                  void assignSchoolToRows(targetIds, trimmed, true);
                }
              }
              return;
            }
            schoolPickerReturnRef.current = null;
            changeView('search');
          })();
        }}
        onRemove={(name) => {
          void (async () => {
            const next = userSchools.filter(
              (item) => item.toLowerCase() !== name.trim().toLowerCase()
            );
            if (next.length === 0) return;
            if (onUpdateProfile) {
              await onUpdateProfile({ schools: next, primarySchool: next[0] });
            }
            if (selectedSchool.toLowerCase() === name.trim().toLowerCase()) {
              setSelectedSchool(next[0]);
            }
          })();
        }}
        autoFocusZip
      />
    </ScrollView>
  );

  // ── Schedule views ────────────────────────────────────────────
  const renderAiOff = () => (
    <View style={styles.inlineNotice}>
      <Ionicons name="sparkles-outline" size={20} color={colors.maroon} />
      <Text style={styles.inlineNoticeText}>
        Add from Schedule uses AI. Turn on AI features in Profile to use it.
      </Text>
      <TouchableOpacity
        style={styles.turnOnBtn}
        hitSlop={{ top: 4, bottom: 4 }}
        onPress={() => void enableAIAndRetry()}
        accessibilityRole="button"
        accessibilityLabel="Turn on AI features"
      >
        <Text style={styles.turnOnBtnText}>Turn On</Text>
      </TouchableOpacity>
    </View>
  );

  const renderScheduleRow = (row: ScheduleRow) => {
    const disabled = row.status === 'added' || addingSchedule;
    const subtext =
      row.status === 'added'
        ? 'Already added'
        : row.status === 'failed'
          ? row.error || "Couldn't add this class. Tap Retry."
          : !row.school
            ? row.detectedSchool
              ? `Choose a school (${row.detectedSchool})`
              : 'Choose a school'
            : row.ambiguous
              ? 'Choose'
              : row.match
                ? memberLabel(row.match.memberCount)
                : row.block === null
                  ? 'Create new · Choose a block'
                  : 'Create new';

    return (
      <View key={row.id} style={styles.scheduleRowWrap}>
        <View style={styles.scheduleRow}>
          <TouchableOpacity
            onPress={() => {
              if (row.ambiguous && !row.match) startRowChoice(row.id);
              else toggleRowSelected(row.id);
            }}
            disabled={disabled}
            style={styles.checkboxHit}
            accessibilityRole="checkbox"
            accessibilityLabel={`Include ${row.title}`}
            accessibilityState={{
              checked: row.selected,
              disabled,
            }}
          >
            <Ionicons
              name={row.selected ? 'checkmark-circle' : 'ellipse-outline'}
              size={24}
              color={
                row.status === 'added'
                  ? colors.textTertiary
                  : row.selected
                    ? colors.maroon
                    : colors.textTertiary
              }
            />
          </TouchableOpacity>

          <View style={styles.scheduleRowBodyWrap}>
            <TouchableOpacity
              style={styles.scheduleRowBody}
              onPress={() => updateScheduleRow(row.id, { editing: !row.editing, choosing: false })}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${row.title}`}
            >
              <Text
                style={[styles.scheduleTitle, row.status === 'added' && styles.scheduleTitleAdded]}
                numberOfLines={1}
              >
                {row.title}
              </Text>
              <Text
                style={[
                  styles.scheduleSub,
                  !row.school && styles.scheduleSubMissingSchool,
                  row.status === 'failed' && styles.scheduleSubError,
                  row.status === 'added' && styles.scheduleSubAdded,
                ]}
                numberOfLines={row.status === 'failed' ? 3 : 1}
              >
                {subtext}
              </Text>
              {row.teacher || row.block ? (
                <Text style={styles.scheduleMeta} numberOfLines={1}>
                  {[row.teacher, row.block ? `Block ${row.block}` : null, row.room]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              ) : null}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.rowSchoolBtn}
              onPress={() => {
                tap();
                promptRowSchool(row.id);
              }}
              disabled={addingSchedule || row.status === 'added'}
              hitSlop={{ top: 4, bottom: 6, left: 4, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={
                row.school
                  ? `School: ${row.school}. Tap to change`
                  : `Set school for ${row.title}`
              }
            >
              <Ionicons
                name="school-outline"
                size={12}
                color={row.school ? colors.textSecondary : colors.maroon}
              />
              <Text
                style={[styles.rowSchoolText, !row.school && styles.rowSchoolTextMissing]}
                numberOfLines={1}
              >
                {row.school || 'Set school'}
              </Text>
              <Ionicons
                name="chevron-down"
                size={11}
                color={row.school ? colors.textTertiary : colors.maroon}
              />
            </TouchableOpacity>
          </View>

          {row.status === 'failed' ? (
            <TouchableOpacity
              style={styles.retryBtn}
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => void retryScheduleRow(row)}
              disabled={addingSchedule}
              accessibilityRole="button"
              accessibilityLabel={`Retry ${row.title}`}
            >
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          ) : addingRowId === row.id ? (
            <ActivityIndicator size="small" color={colors.maroon} />
          ) : row.ambiguous && !row.match ? (
            <TouchableOpacity
              style={styles.chooseBtn}
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => startRowChoice(row.id)}
              accessibilityRole="button"
              accessibilityLabel={`Choose a class for ${row.title}`}
            >
              <Text style={styles.chooseText}>Choose</Text>
            </TouchableOpacity>
          ) : (
            <Ionicons name="pencil-outline" size={16} color={colors.textTertiary} />
          )}
        </View>

        {row.choosing && row.candidates.length > 1 && (
          <View style={styles.chooseList}>
            {row.candidates.map((candidate) => {
              const local = localClassForCode(candidate.code);
              const alreadyAdded = Boolean(local);
              if (alreadyAdded) {
                return (
                  <TouchableOpacity
                    key={candidate.code}
                    style={styles.chooseRow}
                    onPress={() => chooseCandidate(row.id, candidate)}
                    accessibilityRole="button"
                    accessibilityLabel={`${candidate.title} ${candidate.block} ${candidate.teacher}, already added`}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.chooseRowTitle}>{candidate.title}</Text>
                      <Text style={styles.chooseRowSub}>
                        {[candidate.block || 'No block', candidate.teacher, 'Already added']
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                    <Ionicons name="checkmark" size={16} color="#059669" />
                  </TouchableOpacity>
                );
              }
              return (
                <View key={candidate.code} style={styles.chooseRow}>
                  <TouchableOpacity
                    style={{ flex: 1 }}
                    onPress={() =>
                      setPreviewTarget({
                        code: candidate.code,
                        title: candidate.title,
                        teacher: candidate.teacher,
                        block: candidate.block,
                        school: row.school,
                        memberCount: candidate.memberCount,
                        scheduleRowId: row.id,
                        candidate,
                      })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`Preview ${candidate.title} ${candidate.block} ${candidate.teacher}`}
                  >
                    <Text style={styles.chooseRowTitle}>{candidate.title}</Text>
                    <Text style={styles.chooseRowSub}>
                      {[
                        candidate.block || 'No block',
                        candidate.teacher,
                        `${candidate.memberCount} ${candidate.memberCount === 1 ? 'classmate' : 'classmates'}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.chooseBtn}
                    onPress={() => chooseCandidate(row.id, candidate)}
                    hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${candidate.title}`}
                  >
                    <Text style={styles.chooseText}>Select</Text>
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}

        {row.editing && (
          <View style={styles.editor}>
            <Text style={styles.editorLabel}>Class Name</Text>
            <TextInput
              style={styles.input}
              value={row.title}
              onChangeText={(value) => updateScheduleRow(row.id, { title: value })}
              placeholder="Class name"
              placeholderTextColor={colors.textTertiary}
              accessibilityLabel={`Edit name for ${row.title}`}
            />
            <Text style={styles.editorLabel}>Teacher</Text>
            <TextInput
              style={styles.input}
              value={row.teacher}
              onChangeText={(value) => updateScheduleRow(row.id, { teacher: value })}
              placeholder="Teacher (optional)"
              placeholderTextColor={colors.textTertiary}
              accessibilityLabel={`Edit teacher for ${row.title}`}
            />
            <Text style={styles.editorLabel}>Block</Text>
            <View style={styles.blockWrap}>
              {[...BLOCKS, ...(row.block && row.block > 8 ? [row.block] : [])].map((num) => {
                const active = row.block === num;
                return (
                  <TouchableOpacity
                    key={num}
                    style={[styles.blockChip, styles.blockChipSmall, active && styles.blockChipActive]}
                    hitSlop={{ top: 3, bottom: 3 }}
                    onPress={() => updateScheduleRow(row.id, { block: num, status: 'ready', error: undefined })}
                    accessibilityRole="button"
                    accessibilityLabel={`Block ${num} for ${row.title}`}
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.blockChipText, active && styles.blockChipTextActive]}>{num}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TouchableOpacity
              style={styles.doneBtn}
              onPress={() => void finishRowEdit(row.id)}
              accessibilityRole="button"
              accessibilityLabel="Done editing"
            >
              <Text style={styles.doneBtnText}>Done</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  const renderSchedule = () => {
    if (scheduleStage === 'ai-off') {
      return (
        <ScrollView
          ref={formScrollRef}
          style={styles.list}
          contentContainerStyle={styles.scheduleBody}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {renderAiOff()}
        </ScrollView>
      );
    }

    if (scheduleStage === 'idle') {
      return (
        <ScrollView
          ref={formScrollRef}
          style={styles.list}
          contentContainerStyle={styles.loadingState}
          showsVerticalScrollIndicator={false}
        >
          <Ionicons name="calendar-outline" size={30} color={colors.maroon} />
          <Text style={styles.loadingTitle}>Add from Schedule</Text>
          <Text style={styles.loadingText}>
            Take a photo or choose a screenshot of your class schedule.
          </Text>
          <TouchableOpacity
            style={styles.tryAgainBtn}
            onPress={showScheduleSourceSheet}
            accessibilityRole="button"
            accessibilityLabel="Choose a schedule image"
          >
            <Text style={styles.tryAgainText}>Choose Image</Text>
          </TouchableOpacity>
        </ScrollView>
      );
    }

    if (scheduleStage === 'reading') {
      return (
        <ScrollView
          ref={formScrollRef}
          style={styles.list}
          contentContainerStyle={styles.loadingState}
          showsVerticalScrollIndicator={false}
        >
          <ActivityIndicator size="large" color={colors.maroon} />
          <Text style={styles.loadingTitle}>Reading your schedule…</Text>
          <Text style={styles.loadingText}>This usually takes a few seconds.</Text>
        </ScrollView>
      );
    }

    if (scheduleStage === 'error') {
      return (
        <ScrollView
          ref={formScrollRef}
          style={styles.list}
          contentContainerStyle={styles.scheduleBody}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.inlineNotice}>
            <Ionicons name="image-outline" size={20} color={colors.maroon} />
            <Text style={styles.inlineNoticeText}>{scheduleError}</Text>
          </View>
          {schedulePermissionDenied && (
            <TouchableOpacity
              style={[styles.tryAgainBtn, { marginBottom: 8 }]}
              onPress={() => Linking.openSettings().catch(() => {})}
              accessibilityRole="button"
              accessibilityLabel="Open Settings"
            >
              <Text style={styles.tryAgainText}>Settings</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.tryAgainBtn}
            onPress={() => {
              setSchedulePermissionDenied(false);
              setScheduleStage('idle');
              showScheduleSourceSheet();
            }}
            accessibilityRole="button"
            accessibilityLabel="Try again"
          >
            <Text style={styles.tryAgainText}>Try Again</Text>
          </TouchableOpacity>
        </ScrollView>
      );
    }

    if (scheduleStage !== 'review') {
      return (
        <ScrollView
          ref={formScrollRef}
          style={styles.list}
          contentContainerStyle={styles.loadingState}
          showsVerticalScrollIndicator={false}
        >
          <ActivityIndicator size="small" color={colors.maroon} />
        </ScrollView>
      );
    }

    const canSubmitSchedule =
      selectedScheduleCount > 0 && unresolvedSelectedCount === 0 && !addingSchedule;

    return (
      <>
        <ScrollView
          ref={formScrollRef}
          style={styles.list}
          contentContainerStyle={styles.scheduleList}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          <Text style={styles.scheduleHint}>Review each class before adding it.</Text>
          {scheduleRows.length === 0 ? (
            <View style={styles.inlineNotice}>
              <Ionicons name="checkmark-circle-outline" size={20} color="#059669" />
              <Text style={styles.inlineNoticeText}>All of these classes are already on Citadel.</Text>
            </View>
          ) : (
            scheduleSections.map((section) => (
              <View key={section.school ?? '__unknown__'} style={styles.scheduleSection}>
                <TouchableOpacity
                  style={styles.scheduleSectionHeader}
                  onPress={() => {
                    tap();
                    promptSectionMove(section.school);
                  }}
                  disabled={addingSchedule}
                  accessibilityRole="button"
                  accessibilityLabel={
                    section.school
                      ? `${section.title}. Tap to move all classes to another school`
                      : 'Which school? Tap to assign a school to all classes here'
                  }
                >
                  <Ionicons
                    name={section.school ? 'school-outline' : 'help-circle-outline'}
                    size={16}
                    color={section.school ? colors.maroon : '#B45309'}
                  />
                  <Text
                    style={[
                      styles.scheduleSectionTitle,
                      !section.school && styles.scheduleSectionTitleUnknown,
                    ]}
                    numberOfLines={1}
                  >
                    {section.title}
                  </Text>
                  <Text style={styles.scheduleSectionAction}>Move all</Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                </TouchableOpacity>
                {section.rows.map(renderScheduleRow)}
              </View>
            ))
          )}
        </ScrollView>

        <View style={[styles.footer, !useGlass && styles.footerOpaque]}>
          {unresolvedSelectedCount > 0 ? (
            <Text style={styles.footerWarning}>
              Pick a school for {unresolvedSelectedCount}{' '}
              {unresolvedSelectedCount === 1 ? 'class' : 'classes'}
            </Text>
          ) : null}
          <GlassActionPill
            fullWidth
            label={`Add ${selectedScheduleCount} ${selectedScheduleCount === 1 ? 'Class' : 'Classes'}`}
            busyLabel={scheduleProgress || 'Adding…'}
            onPress={() => void addSelectedSchedule()}
            disabled={!canSubmitSchedule}
            busy={addingSchedule}
            accessibilityLabel={
              unresolvedSelectedCount > 0
                ? `Pick a school for ${unresolvedSelectedCount} ${unresolvedSelectedCount === 1 ? 'class' : 'classes'}`
                : `Add ${selectedScheduleCount} ${selectedScheduleCount === 1 ? 'Class' : 'Classes'}`
            }
            useGlass={useGlass}
            reduceTransparency={reduceTransparency}
          />
        </View>
      </>
    );
  };

  return (
    <TrueSheet
      ref={sheetRef}
      detents={[0.5, 1]}
      grabber
      dismissible={!addingSchedule}
      cornerRadius={24}
      backgroundColor={useGlass ? undefined : colors.bgSecondary}
      backgroundStyle={useGlass ? undefined : { backgroundColor: colors.bgSecondary }}
      style={styles.sheet}
      scrollableRef={view === 'search' ? searchListRef : formScrollRef}
      scrollableOptions={{ scrollingExpandsSheet: false }}
      onDetentChange={(event) => {
        detentRef.current = event.nativeEvent.index;
      }}
      onDragEnd={(event) => {
        detentRef.current = event.nativeEvent.index;
      }}
      onDidPresent={(event) => {
        isPresentedRef.current = true;
        detentRef.current = event?.nativeEvent?.index ?? 0;
        if (Keyboard.isVisible() || (viewRef.current !== 'choice' && viewRef.current !== 'search')) {
          resizeSheet(1);
        }
      }}
      onDidDismiss={() => {
        isPresentedRef.current = false;
        onClose();
      }}
      accessibilityOptions={{ paneTitle: 'Add a Class' }}
    >
      <View style={[styles.sheetContent, !useGlass && styles.sheetContentOpaque]}>
        {renderHeader()}
        {view === 'choice' && renderChoice()}
        {view === 'search' && renderSearch()}
        {view === 'create' && renderCreate()}
        {view === 'code' && renderCode()}
        {view === 'school' && renderSchoolPicker()}
        {view === 'schedule' && renderSchedule()}

        <ClassPreviewSheet
          visible={previewTarget !== null}
          target={previewTarget}
          isAlreadyAdded={Boolean(previewTarget && localClassForCode(previewTarget.code))}
          onClose={() => setPreviewTarget(null)}
          onJoin={async (target) => {
            if (previewTarget?.scheduleRowId && previewTarget.candidate) {
              const joined = await lookupClassByCode(target.code, userName);
              if (joined) {
                onAddClass(joined);
                success();
              }
              chooseCandidate(previewTarget.scheduleRowId, previewTarget.candidate);
              return;
            }
            const matchingRow = filteredClasses.find(
              (item) => normalizeClassCode(item.code) === normalizeClassCode(target.code)
            );
            if (matchingRow) {
              await handleRowJoin(matchingRow);
            } else {
              await joinClassCode(target.code);
            }
          }}
          onOpenClass={(target) => {
            const local = localClassForCode(target.code);
            if (local) {
              closeAndOpen(local.id);
            }
          }}
        />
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
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    height: 44,
    marginBottom: 10,
  },
  sideBtnRight: {
    width: 44,
    height: 44,
  },
  headerTitleWrap: {
    position: 'absolute',
    left: 88,
    right: 88,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    textAlign: 'center',
    fontSize: 17,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  glassPillShell: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  glassPillCompact: {
    minWidth: 74,
  },
  glassPillFull: {
    width: '100%',
  },
  pillPressable: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillPressableCompact: {
    paddingHorizontal: 16,
  },
  pillPressableFull: {
    width: '100%',
    paddingHorizontal: 20,
  },
  pillBusyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  glassPillText: {
    fontSize: 15,
    fontFamily: fonts.bold,
    letterSpacing: -0.1,
  },
  glassPillTextActive: {
    color: '#FFFFFF',
  },
  glassPillTextDisabled: {
    color: colors.textSecondary,
  },
  choiceContent: {
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 16,
    gap: 12,
  },
  choiceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 74,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(60, 60, 67, 0.12)',
  },
  choiceCardGlassSurface: {
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
  },
  choiceCardPressed: {
    opacity: 0.72,
  },
  choiceIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(115, 10, 10, 0.09)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceTextWrap: {
    flex: 1,
    gap: 2,
  },
  choiceTitle: {
    fontSize: 17,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  choiceSub: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  schoolChipsScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  schoolChips: {
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  schoolChip: {
    maxWidth: 220,
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    backgroundColor: 'white',
    justifyContent: 'center',
  },
  schoolChipActive: {
    backgroundColor: colors.maroon,
    borderColor: colors.maroon,
  },
  schoolChipText: {
    fontSize: 13,
    fontFamily: fonts.semiBold,
    color: colors.textSecondary,
  },
  schoolChipTextActive: {
    color: 'white',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    marginHorizontal: 20,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: colors.inputBg,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
    paddingVertical: 10,
  },
  list: {
    flex: 1,
    marginTop: 10,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 18,
  },
  loadingText: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
  },
  emptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  emptyText: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    paddingVertical: 16,
  },
  classesErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  classesErrorText: {
    flex: 1,
    fontSize: 13,
    fontFamily: fonts.medium,
    color: '#dc2626',
    lineHeight: 18,
  },
  classRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 62,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.warmBorder,
  },
  classRowText: {
    flex: 1,
  },
  classRowTitle: {
    fontSize: 17,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
  },
  classRowSub: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginTop: 2,
  },
  memberCount: {
    fontSize: 12,
    fontFamily: fonts.medium,
    color: colors.textTertiary,
  },
  searchJoinBtn: {
    minWidth: 56,
    minHeight: 32,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: colors.maroon,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchJoinBtnText: {
    fontSize: 13,
    fontFamily: fonts.bold,
    color: 'white',
  },
  joinedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#D1FAE5',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  joinedPillText: {
    fontSize: 11,
    fontFamily: fonts.bold,
    color: '#059669',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    borderBottomWidth: 1,
    borderBottomColor: colors.warmBorder,
  },
  actionIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    flex: 1,
    fontSize: 16,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
  },
  codeButton: {
    alignSelf: 'center',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  codeButtonText: {
    fontSize: 14,
    fontFamily: fonts.semiBold,
    color: colors.textSecondary,
    textDecorationLine: 'underline',
  },
  joinSchoolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 56,
    marginTop: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: 'white',
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
  },
  joinSchoolText: {
    flex: 1,
    fontSize: 15,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
  },
  formContent: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 24,
  },
  label: {
    fontSize: 12,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
    letterSpacing: 0.3,
    marginTop: 18,
    marginBottom: 8,
  },
  input: {
    minHeight: 50,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    backgroundColor: 'white',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
  },
  codeInput: {
    letterSpacing: 2,
  },
  suggestionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  suggestionChip: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: 17,
    backgroundColor: colors.cream,
    borderWidth: 1,
    borderColor: colors.warmBorder,
    justifyContent: 'center',
  },
  suggestionText: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.maroon,
  },
  blockWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  blockChip: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockChipSmall: {
    width: 38,
    height: 38,
    borderRadius: 12,
  },
  blockChipActive: {
    backgroundColor: colors.maroon,
    borderColor: colors.maroon,
  },
  blockChipText: {
    fontSize: 15,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
  },
  blockChipTextActive: {
    color: 'white',
  },
  errorText: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: '#dc2626',
    marginTop: 12,
    lineHeight: 18,
  },
  codeHint: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginTop: 10,
    lineHeight: 18,
  },
  duplicateCard: {
    backgroundColor: '#FFF5ED',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    padding: 14,
    marginTop: 6,
  },
  duplicateText: {
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
    lineHeight: 20,
  },
  duplicateActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  primarySmall: {
    flex: 1,
    minHeight: 44,
    borderRadius: 14,
    backgroundColor: colors.maroon,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primarySmallText: {
    fontSize: 14,
    fontFamily: fonts.bold,
    color: 'white',
  },
  secondarySmall: {
    flex: 1,
    minHeight: 44,
    borderRadius: 14,
    backgroundColor: 'white',
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondarySmallText: {
    fontSize: 14,
    fontFamily: fonts.semiBold,
    color: colors.textSecondary,
  },
  inlineNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.cream,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    padding: 14,
    marginTop: 8,
  },
  inlineNoticeText: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
    lineHeight: 20,
  },
  turnOnBtn: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: colors.maroon,
    alignItems: 'center',
    justifyContent: 'center',
  },
  turnOnBtnText: {
    fontSize: 13,
    fontFamily: fonts.bold,
    color: 'white',
  },
  scheduleBody: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 24,
  },
  tryAgainBtn: {
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: colors.maroon,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    marginTop: 14,
  },
  tryAgainText: {
    fontSize: 15,
    fontFamily: fonts.bold,
    color: 'white',
  },
  loadingState: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  loadingTitle: {
    fontSize: 17,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
    marginTop: 6,
  },
  scheduleList: {
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  scheduleHint: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    paddingVertical: 8,
  },
  scheduleRowWrap: {
    borderBottomWidth: 1,
    borderBottomColor: colors.warmBorder,
  },
  scheduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 64,
    paddingVertical: 10,
  },
  checkboxHit: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -10,
  },
  scheduleRowBodyWrap: {
    flex: 1,
    gap: 4,
  },
  scheduleRowBody: {
    paddingVertical: 2,
  },
  scheduleTitle: {
    fontSize: 16,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
  },
  scheduleTitleAdded: {
    color: colors.textSecondary,
  },
  scheduleSub: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
    marginTop: 2,
  },
  scheduleSubMissingSchool: {
    color: '#B45309',
  },
  scheduleSubError: {
    color: '#dc2626',
  },
  scheduleSubAdded: {
    color: colors.textTertiary,
  },
  scheduleMeta: {
    fontSize: 11,
    fontFamily: fonts.regular,
    color: colors.textTertiary,
    marginTop: 2,
  },
  retryBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    fontSize: 13,
    fontFamily: fonts.bold,
    color: '#b91c1c',
  },
  chooseBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.cream,
    borderWidth: 1,
    borderColor: colors.warmBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chooseText: {
    fontSize: 13,
    fontFamily: fonts.bold,
    color: colors.maroon,
  },
  chooseList: {
    marginLeft: 34,
    marginBottom: 10,
    borderRadius: 14,
    backgroundColor: 'white',
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    overflow: 'hidden',
  },
  chooseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.warmBorder,
  },
  chooseRowTitle: {
    fontSize: 14,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
  },
  chooseRowSub: {
    fontSize: 12,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginTop: 1,
  },
  editor: {
    marginLeft: 34,
    marginBottom: 14,
    padding: 12,
    borderRadius: 16,
    backgroundColor: colors.cream,
    borderWidth: 1,
    borderColor: colors.warmBorder,
  },
  editorLabel: {
    fontSize: 11,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
    letterSpacing: 0.3,
    marginTop: 8,
    marginBottom: 6,
  },
  doneBtn: {
    alignSelf: 'flex-end',
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 14,
    backgroundColor: colors.maroon,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  doneBtnText: {
    fontSize: 14,
    fontFamily: fonts.bold,
    color: 'white',
  },
  scheduleSection: {
    marginTop: 10,
  },
  scheduleSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(60, 60, 67, 0.06)',
    marginBottom: 4,
  },
  scheduleSectionTitle: {
    flex: 1,
    fontSize: 13,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
    letterSpacing: -0.1,
  },
  scheduleSectionTitleUnknown: {
    color: '#B45309',
  },
  scheduleSectionAction: {
    fontSize: 12,
    fontFamily: fonts.semiBold,
    color: colors.maroon,
  },
  rowSchoolBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(60, 60, 67, 0.06)',
    marginTop: 2,
  },
  rowSchoolText: {
    fontSize: 12,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
    maxWidth: 190,
  },
  rowSchoolTextMissing: {
    color: colors.maroon,
    fontFamily: fonts.semiBold,
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(60, 60, 67, 0.16)',
  },
  footerWarning: {
    textAlign: 'center',
    fontSize: 12,
    fontFamily: fonts.semiBold,
    color: '#B45309',
    marginBottom: 8,
  },
  footerOpaque: {
    backgroundColor: colors.bgSecondary,
  },
});
