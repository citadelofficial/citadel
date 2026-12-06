import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { TrueSheet } from '@lodev09/react-native-true-sheet';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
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
import { buildStarterUnits, classTemplateLabel, pickClassTemplate } from '../lib/classTemplates';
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

type AddClassView = 'search' | 'create' | 'code' | 'school' | 'schedule';
type ScheduleStage = 'idle' | 'ai-off' | 'reading' | 'review' | 'error';

type ScheduleRow = {
  id: string;
  title: string;
  teacher: string;
  block: number | null;
  room: string | null;
  selected: boolean;
  status: 'ready' | 'added' | 'failed';
  error?: string;
  match: SchoolClassRow | null;
  candidates: SchoolClassRow[];
  ambiguous: boolean;
  choosing: boolean;
  editing: boolean;
};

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

function blockValue(num: number): string {
  return `Block ${num}`;
}

/** Extracts the period number from "Block 3", "3", 3, or null. */
function blockNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  const match = String(value).match(/\d+/);
  return match ? Number(match[0]) : null;
}

/** Lowercase, punctuation-free, collapsed key for class-name matching. */
function titleKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Last name of a teacher, lowercase with punctuation removed. */
function teacherLastNameKey(value: string): string {
  const parts = value.trim().split(/\s+/);
  const last = parts[parts.length - 1] || '';
  return last.toLowerCase().replace(/[^a-z]/g, '');
}

function memberLabel(count: number): string {
  if (!count || count < 1) return 'Join';
  return `Join · ${count} ${count === 1 ? 'classmate' : 'classmates'}`;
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
  const sheetRef = useRef<TrueSheet>(null);
  const isPresentedRef = useRef(false);
  const inFlightRef = useRef(false);
  const searchListRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const formScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const searchInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const codeInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const viewRef = useRef<AddClassView>('search');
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

  const [view, setView] = useState<AddClassView>('search');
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
  const [scheduleError, setScheduleError] = useState('');
  const [scheduleProgress, setScheduleProgress] = useState('');
  const [addingSchedule, setAddingSchedule] = useState(false);
  const [addingRowId, setAddingRowId] = useState<string | null>(null);

  // ── Present / dismiss ─────────────────────────────────────────
  useEffect(() => {
    if (visible) {
      setView('search');
      viewRef.current = 'search';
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
      inFlightRef.current = false;

      if (!isPresentedRef.current) {
        isPresentedRef.current = true;
        detentRef.current = 0;
        sheetRef.current?.present(0).catch(() => {
          isPresentedRef.current = false;
        });
      }
    } else if (isPresentedRef.current) {
      isPresentedRef.current = false;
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
      // The find view is always medium. A keyboard that is still dismissing
      // will be handled by the keyboard listener.
      resizeSheet(next === 'search' ? 0 : 1);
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
      if (viewRef.current === 'search') resizeSheet(0);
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
        const { data, error } = await supabase.rpc('get_school_classes', {
          p_school: schoolName.trim(),
        });
        if (__DEV__) {
          console.log('[AddClassSheet] get_school_classes', {
            school: schoolName,
            count: Array.isArray(data) ? data.length : 0,
            error: error?.message ?? null,
            first: Array.isArray(data) ? data[0] : null,
          });
        }
        if (cancelled) return;
        if (error || !Array.isArray(data)) {
          setSchoolClasses([]);
          setClassesError("Couldn't load classes for this school. Check your connection and try again.");
          return;
        }
        const rows: SchoolClassRow[] = (data as any[])
          .map((row) => ({
            title: String(row?.title || '').trim(),
            block: String(row?.block || '').trim(),
            teacher: String(row?.teacher || '').trim(),
            code: String(row?.class_code || '').trim(),
            memberCount: Number(row?.member_count) || 0,
            isMember: Boolean(row?.is_member),
          }))
          .filter((row) => row.title && row.code);
        setSchoolClasses(rows);
        if (rows.length === 0 && data.length > 0) {
          setClassesError("Couldn't read this school's class list. Tap Retry.");
        }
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

    const claimedCode = await claimNewClassCode({
      title,
      block,
      teacher: createTeacher.trim(),
      school: selectedSchool,
    });
    if (!claimedCode) {
      setCreateError("Couldn't create the class. Check your connection and try again.");
      hapticError();
      return false;
    }

    const template = pickClassTemplate(title);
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
      units: buildStarterUnits(template),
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
      if (teacher) {
        let matches: ExistingClassMatch[] = [];
        try {
          matches = await findExistingClasses(selectedSchool, createName.trim(), teacher);
        } catch {
          matches = [];
        }
        const wantedBlock = blockNumber(createBlock);
        const sameBlock = matches.find((match) => blockNumber(match.block) === wantedBlock);
        if (sameBlock) {
          setDuplicateMatch(sameBlock);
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
  }, [createBlock, createClass, createName, createTeacher, selectedSchool]);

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
      block: number | null
    ): Promise<{ candidates: SchoolClassRow[]; match: SchoolClassRow | null; ambiguous: boolean }> => {
      const key = titleKey(title);
      if (!key) return { candidates: [], match: null, ambiguous: false };

      let candidates = schoolClasses.filter((row) => titleKey(row.title) === key);

      // When the schedule names a teacher, only a class with that teacher's
      // last name is a safe match. Never fall back to title-only here: that
      // would join a class taught by someone else.
      const lastName = teacher ? teacherLastNameKey(teacher) : '';
      if (lastName) {
        candidates = candidates.filter((row) =>
          teacherLastNameKey(row.teacher).includes(lastName)
        );
      }

      if (teacher) {
        try {
          const rpcMatches = await findExistingClasses(selectedSchool, title, teacher);
          for (const item of rpcMatches) {
            const code = (item.class_code || '').trim();
            if (!code) continue;
            if (candidates.some((row) => normalizeClassCode(row.code) === normalizeClassCode(code))) {
              continue;
            }
            const count = await getClassMemberCount(code);
            candidates = [
              ...candidates,
              {
                title: (item.title || title).trim(),
                block: (item.block || '').trim(),
                teacher: (item.teacher || teacher).trim(),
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
          const sameBlock = candidates.find((row) => blockNumber(row.block) === block);
          if (sameBlock) return { candidates, match: sameBlock, ambiguous: false };
        }
        return { candidates, match: null, ambiguous: true };
      }
      return { candidates: [], match: null, ambiguous: false };
    },
    [schoolClasses, selectedSchool]
  );

  const buildScheduleRows = useCallback(
    async (parsed: ScheduleClass[]) => {
      const rows: ScheduleRow[] = [];
      for (let index = 0; index < parsed.length; index += 1) {
        const item = parsed[index];
        const title = String(item.title || '').trim().slice(0, 80);
        if (!title) continue;
        const teacher = String(item.teacher || '').trim().slice(0, 60);
        const parsedBlock = typeof item.block === 'number' ? item.block : null;
        const block =
          parsedBlock !== null && parsedBlock >= 1 && parsedBlock <= 12 ? parsedBlock : null;

        const resolved = await resolveMatch(title, teacher, block);
        const local = resolved.match ? localClassForCode(resolved.match.code) : undefined;
        const alreadyAdded = Boolean(local) || Boolean(resolved.match?.isMember);
        const canCreate = !resolved.match && block !== null;

        rows.push({
          id: `schedule-${index}-${Date.now()}`,
          title,
          teacher,
          block,
          room: item.room ? String(item.room).trim().slice(0, 40) : null,
          selected: !alreadyAdded && !resolved.ambiguous && (Boolean(resolved.match) || canCreate),
          status: alreadyAdded ? 'added' : 'ready',
          match: resolved.match,
          candidates: resolved.candidates,
          ambiguous: resolved.ambiguous,
          choosing: false,
          editing: false,
        });
      }
      setScheduleRows(rows);
    },
    [localClassForCode, resolveMatch]
  );

  const captureSchedule = useCallback(
    async (source: 'camera' | 'library') => {
      setScheduleStage('reading');
      setScheduleError('');
      setScheduleRows([]);
      try {
        let result: ImagePicker.ImagePickerResult;
        if (source === 'camera') {
          const permission = await ImagePicker.requestCameraPermissionsAsync();
          if (!permission.granted) {
            setScheduleStage('error');
            setScheduleError('Camera access is needed to take a photo of your schedule.');
            return;
          }
          result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
        } else {
          const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!permission.granted) {
            setScheduleStage('error');
            setScheduleError('Photo access is needed to choose a screenshot of your schedule.');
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

        await buildScheduleRows(parsed.classes);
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
          const alreadyAdded = Boolean(local) || candidate.isMember;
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
      const resolved = await resolveMatch(row.title, row.teacher, row.block);
      const local = resolved.match ? localClassForCode(resolved.match.code) : undefined;
      const alreadyAdded = Boolean(local) || Boolean(resolved.match?.isMember);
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
    [localClassForCode, resolveMatch, scheduleRows, updateScheduleRow]
  );

  const addScheduleRow = useCallback(
    async (row: ScheduleRow): Promise<boolean> => {
      setAddingRowId(row.id);
      try {
        if (row.match) {
          const local = localClassForCode(row.match.code);
          if (!local) {
            const joined = await lookupClassByCode(row.match.code, userName);
            if (!joined) throw new Error('join_failed');
            onAddClass(joined);
          }
        } else {
          if (row.ambiguous) throw new Error('choose_first');
          const title = row.title.trim();
          if (!title) throw new Error('title_missing');
          if (row.block === null) throw new Error('block_missing');
          const block = blockValue(row.block);
          const claimedCode = await claimNewClassCode({
            title,
            block,
            teacher: row.teacher.trim(),
            school: selectedSchool,
          });
          if (!claimedCode) throw new Error('create_failed');
          const template = pickClassTemplate(title);
          const newClass: ClassData = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title,
            block,
            classCode: claimedCode,
            image: getClassImage(row.title),
            classmates: 1,
            classmateNames: userName ? [userName] : [],
            documents: 0,
            color: colors.maroon,
            description: `${classTemplateLabel(template)} class`,
            files: [],
            units: buildStarterUnits(template),
            school: selectedSchool || undefined,
            teacher: row.teacher.trim() || undefined,
            template,
          };
          onAddClass(newClass);
        }

        setScheduleRows((prev) => prev.filter((item) => item.id !== row.id));
        return true;
      } catch (err) {
        const message =
          (err as Error)?.message === 'choose_first'
            ? 'Choose a class first.'
            : (err as Error)?.message === 'block_missing'
              ? 'Choose a block to create this class.'
              : (err as Error)?.message === 'title_missing'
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
    [localClassForCode, onAddClass, selectedSchool, userName]
  );

  const addSelectedSchedule = useCallback(async () => {
    if (addingSchedule) return;
    const selectedRows = scheduleRows.filter((row) => row.selected && row.status !== 'added');
    if (selectedRows.length === 0) return;

    setAddingSchedule(true);
    let failures = 0;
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
      const ok = await addScheduleRow(row);
      if (!ok) failures += 1;
    }
    setScheduleProgress('');
    setAddingSchedule(false);

    if (failures === 0) {
      success();
      onClose();
    } else {
      hapticError();
    }
  }, [addScheduleRow, addingSchedule, onClose, scheduleRows]);

  const retryScheduleRow = useCallback(
    async (row: ScheduleRow) => {
      if (addingSchedule) return;
      setAddingSchedule(true);
      setScheduleProgress('Retrying…');
      const ok = await addScheduleRow(row);
      setScheduleProgress('');
      setAddingSchedule(false);
      if (ok && scheduleRows.filter((item) => item.id !== row.id).length === 0) {
        success();
        onClose();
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
    const isRoot = view === 'search';
    return (
      <View style={styles.headerRow}>
        <TouchableOpacity
          onPress={isRoot ? onClose : goBackToSearch}
          disabled={addingSchedule}
          style={[styles.sideBtn, addingSchedule && { opacity: 0.5 }]}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={isRoot ? 'Cancel' : 'Back'}
        >
          <Text style={styles.sideBtnText}>{isRoot ? 'Cancel' : 'Back'}</Text>
        </TouchableOpacity>

        <Text style={styles.headerTitle} numberOfLines={1}>
          {headerTitle}
        </Text>

        {view === 'create' ? (
          <TouchableOpacity
            onPress={handleCreate}
            disabled={!canCreate}
            style={[styles.headerPill, !canCreate && styles.headerPillDisabled]}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Create class"
            accessibilityState={{ disabled: !canCreate, busy: createBusy !== null }}
          >
            {createBusy ? (
              <ActivityIndicator size="small" color="white" />
            ) : (
              <Text style={styles.headerPillText}>Create</Text>
            )}
          </TouchableOpacity>
        ) : view === 'code' ? (
          <TouchableOpacity
            onPress={submitCode}
            disabled={!codeIsReady || codeBusy}
            style={[styles.headerPill, (!codeIsReady || codeBusy) && styles.headerPillDisabled]}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Join class"
            accessibilityState={{ disabled: !codeIsReady || codeBusy, busy: codeBusy }}
          >
            {codeBusy ? (
              <ActivityIndicator size="small" color="white" />
            ) : (
              <Text style={styles.headerPillText}>Join</Text>
            )}
          </TouchableOpacity>
        ) : (
          <View style={styles.sideBtnRight} />
        )}
      </View>
    );
  };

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
          autoFocus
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
            onPress={() => changeView('school')}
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
          const joined = Boolean(local) || row.isMember;
          const busy = joiningCode === row.code;
          return (
            <TouchableOpacity
              key={row.code}
              style={styles.classRow}
              onPress={() => void handleRowJoin(row)}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={`${row.title}${row.teacher ? `, ${row.teacher}` : ''}${row.block ? `, ${row.block}` : ''}, ${row.memberCount} ${row.memberCount === 1 ? 'classmate' : 'classmates'}${joined ? ', joined' : ''}`}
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
              {busy ? (
                <ActivityIndicator size="small" color={colors.maroon} />
              ) : joined ? (
                <View style={styles.joinedPill}>
                  <Ionicons name="checkmark" size={13} color="#059669" />
                  <Text style={styles.joinedPillText}>Joined</Text>
                </View>
              ) : (
                <Text style={styles.memberCount}>
                  {row.memberCount} {row.memberCount === 1 ? 'classmate' : 'classmates'}
                </Text>
              )}
              <Ionicons name="chevron-forward" size={17} color={colors.textTertiary} />
            </TouchableOpacity>
          );
        })}

        {joinError.length > 0 && <Text style={styles.errorText}>{joinError}</Text>}

        <TouchableOpacity
          style={styles.actionRow}
          onPress={() => void beginSchedule()}
          accessibilityRole="button"
          accessibilityLabel="Add from Schedule"
        >
          <View style={styles.actionIcon}>
            <Ionicons name="camera-outline" size={19} color={colors.maroon} />
          </View>
          <Text style={styles.actionText}>Add from Schedule</Text>
          <Ionicons name="chevron-forward" size={17} color={colors.textTertiary} />
        </TouchableOpacity>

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
              const alreadyAdded = Boolean(local) || candidate.isMember;
              return (
                <TouchableOpacity
                  key={candidate.code}
                  style={styles.chooseRow}
                  onPress={() => chooseCandidate(row.id, candidate)}
                  accessibilityRole="button"
                  accessibilityLabel={`${candidate.title} ${candidate.block} ${candidate.teacher}${alreadyAdded ? ', already added' : ''}`}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.chooseRowTitle}>{candidate.title}</Text>
                    <Text style={styles.chooseRowSub}>
                      {[candidate.block || 'No block', candidate.teacher, alreadyAdded ? 'Already added' : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  {alreadyAdded ? (
                    <Ionicons name="checkmark" size={16} color="#059669" />
                  ) : (
                    <Ionicons name="chevron-forward" size={15} color={colors.textTertiary} />
                  )}
                </TouchableOpacity>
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
          <TouchableOpacity
            style={styles.tryAgainBtn}
            onPress={() => {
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
            scheduleRows.map(renderScheduleRow)
          )}
        </ScrollView>

        <View style={styles.footer}>
          <TouchableOpacity
            style={[
              styles.addButton,
              (selectedScheduleCount === 0 || addingSchedule) && styles.addButtonDisabled,
            ]}
            onPress={() => void addSelectedSchedule()}
            disabled={selectedScheduleCount === 0 || addingSchedule}
            accessibilityRole="button"
            accessibilityLabel={`Add ${selectedScheduleCount} ${selectedScheduleCount === 1 ? 'Class' : 'Classes'}`}
            accessibilityState={{ disabled: selectedScheduleCount === 0 || addingSchedule, busy: addingSchedule }}
          >
            {addingSchedule ? (
              <>
                <ActivityIndicator size="small" color="white" />
                <Text style={styles.addButtonText}>{scheduleProgress || 'Adding…'}</Text>
              </>
            ) : (
              <Text style={styles.addButtonText}>
                Add {selectedScheduleCount} {selectedScheduleCount === 1 ? 'Class' : 'Classes'}
              </Text>
            )}
          </TouchableOpacity>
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
      backgroundColor={colors.bgSecondary}
      backgroundStyle={{ backgroundColor: colors.bgSecondary }}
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
        if (Keyboard.isVisible() || viewRef.current !== 'search') {
          resizeSheet(1);
        }
      }}
      onDidDismiss={() => {
        isPresentedRef.current = false;
        onClose();
      }}
      accessibilityOptions={{ paneTitle: 'Add a Class' }}
    >
      <View style={styles.sheetContent}>
        {renderHeader()}
        {view === 'search' && renderSearch()}
        {view === 'create' && renderCreate()}
        {view === 'code' && renderCode()}
        {view === 'school' && renderSchoolPicker()}
        {view === 'schedule' && renderSchedule()}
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
    paddingTop: 6,
    paddingBottom: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    minHeight: 48,
    marginBottom: 10,
  },
  sideBtn: {
    minWidth: 68,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  sideBtnRight: {
    minWidth: 68,
    minHeight: 44,
  },
  sideBtnText: {
    fontSize: 16,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
    letterSpacing: -0.3,
    marginHorizontal: 8,
  },
  headerPill: {
    minWidth: 68,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: colors.maroon,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerPillDisabled: {
    opacity: 0.4,
  },
  headerPillText: {
    fontSize: 14,
    fontFamily: fonts.bold,
    color: 'white',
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
  scheduleRowBody: {
    flex: 1,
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
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 6,
    borderTopWidth: 1,
    borderTopColor: colors.warmBorder,
    backgroundColor: colors.bgSecondary,
  },
  addButton: {
    minHeight: 52,
    borderRadius: 18,
    backgroundColor: colors.maroon,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  addButtonDisabled: {
    opacity: 0.4,
  },
  addButtonText: {
    fontSize: 16,
    fontFamily: fonts.bold,
    color: 'white',
  },
});
