import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Image,
  StyleSheet,
  Dimensions,
  FlatList,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Animated,
  Easing,
  Alert,
  LayoutAnimation,
  UIManager,
  AccessibilityInfo,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AddClassSheet } from '../components/AddClassSheet';
import { ClassCover } from '../components/ClassCover';
import { InlineTutorialCard } from '../components/InlineTutorialCard';
import { SATDailyPractice } from '../components/SATDailyPractice';
import { SheetHeader } from '../components/SheetHeader';
import { tap, select, success, warning } from '../utils/haptics';
import { useTabBottomPadding } from '../lib/activeTaskStore';
import { colors, fonts } from '../theme';
import type { ClassData, FriendData, UserData, ClassInvite } from '../types';
import { supabase } from '../lib/supabase';
import DateTimePickerModal from 'react-native-modal-datetime-picker';
import DateTimePicker from '@react-native-community/datetimepicker';
import { isCustomClassPhoto, resolveClassImage, sortClassesByBlock } from '../data/classImages';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const CARD_WIDTH = SCREEN_WIDTH - 48 - 56;
const CARD_GAP = 14;

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const listMove = {
  duration: 280,
  create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
  update: { type: LayoutAnimation.Types.spring, springDamping: 0.85 },
  delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
};

interface TaskItem {
  id: number;
  title: string;
  classId: string | null;
  done: boolean;
  date: string;
  dueDate: string | null;
  supaId?: string;
}

type ShortcutType = 'class' | 'school';

interface ShortcutItem {
  id: string;
  type: ShortcutType;
  label: string;
  refId?: string;
}

interface Props {
  onCourseOpen: (classId: string, noteId?: number) => void;
  onFilesOpen: (classId?: string) => void;
  onScanOpen: () => void;
  onFriendsOpen: () => void;
  onProfileOpen: () => void;
  userName?: string;
  profilePicture?: string | null;
  grade?: string;
  school?: string;
  schools?: string[];
  onUpdateProfile: (updates: Partial<UserData>) => Promise<void> | void;
  classes: ClassData[];
  onAddClass: (cls: ClassData) => void;
  onRemoveClass: (id: string) => void;
  onUpdateClass?: (cls: ClassData) => void;
  shortcuts: ShortcutItem[];
  onUpdateShortcuts: (shortcuts: ShortcutItem[]) => void;
  onSchoolOpen?: (schoolName: string) => void;
  onClassCreated?: (classId: string) => void;
  aiConsentAt?: string | null;
  aiOptedOut?: boolean;
  requireAIConsent?: (featureName?: string) => Promise<boolean>;
  classInvites?: ClassInvite[];
  onAcceptClassInvite?: (inviteId: string) => void;
  onDeclineClassInvite?: (inviteId: string) => void;
  tutorialStep?: number;
  onTutorialNext?: () => void;
  onTutorialBack?: () => void;
  onTutorialSkip?: () => void;
  friendsCount?: number;
  autoOpenAddClass?: boolean;
  onAutoOpenAddClassHandled?: () => void;
}

const blocks = ['Block 1', 'Block 2', 'Block 3', 'Block 4', 'Block 5', 'Block 6', 'Block 7', 'Block 8'];

const TUTORIAL_TOTAL_STEPS = 7;

type GuideContent = {
  step: number;
  title: string;
  body: string;
};

export function HomeScreen({
  onCourseOpen,
  onFilesOpen,
  onScanOpen,
  onFriendsOpen,
  onProfileOpen,
  userName,
  profilePicture,
  grade,
  school,
  schools,
  onUpdateProfile,
  classes,
  onAddClass,
  onRemoveClass,
  onUpdateClass,
  shortcuts,
  onUpdateShortcuts,
  onSchoolOpen,
  onClassCreated,
  aiConsentAt,
  aiOptedOut = false,
  requireAIConsent,
  classInvites = [],
  onAcceptClassInvite,
  onDeclineClassInvite,
  tutorialStep = 0,
  onTutorialNext = () => { },
  onTutorialBack = () => { },
  onTutorialSkip = () => { },
  friendsCount = 0,
  autoOpenAddClass = false,
  onAutoOpenAddClassHandled,
}: Props) {
  const insets = useSafeAreaInsets();
  const { tabBarHeight, bottomPadding, scrollIndicatorInsets } = useTabBottomPadding();
  const bottomOverlayOffset = Math.max(tabBarHeight, insets.bottom + 56) + 12;
  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [likedCards, setLikedCards] = useState<Set<string>>(new Set());

  const [showShortcutModal, setShowShortcutModal] = useState(false);
  const setShortcuts = onUpdateShortcuts;

  const [showAddClass, setShowAddClass] = useState(false);
  const [addClassInitialBlock, setAddClassInitialBlock] = useState<string | undefined>(undefined);
  const [showTitleModal, setShowTitleModal] = useState(false);
  const [showNotificationTray, setShowNotificationTray] = useState(false);
  const [tutorialFocusClassId, setTutorialFocusClassId] = useState<string | null>(null);

  // === Block Manager ===
  const [activeBlock, setActiveBlock] = useState<string | null>(null);
  const [editingBlockClassId, setEditingBlockClassId] = useState<string | null>(null);
  const [editingBlockNewBlock, setEditingBlockNewBlock] = useState('');

  // === Tasks ===
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [justToggledId, setJustToggledId] = useState<number | null>(null);
  const [lastDeleted, setLastDeleted] = useState<{ task: TaskItem; index: number } | null>(null);
  const [undoVisible, setUndoVisible] = useState(false);
  const undoAnim = useRef(new Animated.Value(0)).current;
  const reduceMotionRef = useRef(false);
  const toggleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDelete = useRef<{ task: TaskItem; index: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [showAddTask, setShowAddTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskClassId, setNewTaskClassId] = useState<string | null>(null);
  const [newTaskDueDate, setNewTaskDueDate] = useState<string | null>(null);
  const [showTaskDatePicker, setShowTaskDatePicker] = useState(false);
  const [draftNewTaskDate, setDraftNewTaskDate] = useState(new Date());
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editTaskTitle, setEditTaskTitle] = useState('');
  const [editTaskClassId, setEditTaskClassId] = useState<string | null>(null);
  const [editTaskDueDate, setEditTaskDueDate] = useState<string | null>(null);
  const [showEditTaskDatePicker, setShowEditTaskDatePicker] = useState(false);
  const [draftEditTaskDate, setDraftEditTaskDate] = useState(new Date());

  const formatToday = () => {
    const d = new Date();
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => { reduceMotionRef.current = enabled; })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      reduceMotionRef.current = enabled;
    });
    return () => {
      sub.remove();
    };
  }, []);

  const animateListMove = useCallback(() => {
    if (!reduceMotionRef.current) {
      LayoutAnimation.configureNext(listMove);
    }
  }, []);

  const sortedTasks = useMemo(() => {
    const due = (t: TaskItem) => (t.dueDate ? new Date(t.dueDate).getTime() : Number.POSITIVE_INFINITY);
    return [...tasks].sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;   // open tasks first
      if (due(a) !== due(b)) return due(a) - due(b);   // soonest due first
      return b.id - a.id;                              // newest first
    });
  }, [tasks]);

  const commitDelete = useCallback(async (task: TaskItem) => {
    try {
      if (task.supaId) await supabase.from('homework_tasks').delete().eq('id', task.supaId);
    } catch (e) { console.log(e); }
  }, []);

  useEffect(() => () => {
    if (toggleTimerRef.current) clearTimeout(toggleTimerRef.current);
    if (pendingDelete.current) {
      clearTimeout(pendingDelete.current.timer);
      commitDelete(pendingDelete.current.task);
    }
  }, [commitDelete]);

  // Load tasks from Supabase on mount
  useEffect(() => {
    (async () => {
      try {
        const { data: userData } = await supabase.auth.getUser();
        if (!userData?.user?.id) return;
        const { data, error } = await supabase
          .from('homework_tasks')
          .select('*')
          .eq('user_id', userData.user.id)
          .order('created_at', { ascending: false });
        if (error) { console.log('Error loading tasks:', error); return; }
        if (data) {
          setTasks(data.map((row: any) => ({
            id: row.id,
            title: row.title,
            classId: row.class_id || null,
            done: row.done ?? false,
            date: row.date_label || '',
            dueDate: row.due_date || null,
            supaId: String(row.id),
          })));
        }
      } catch (e) { console.log('Task load error:', e); }
    })();
  }, []);

  const formatDueDate = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  const saveTask = async () => {
    if (!newTaskTitle.trim()) return;
    success();
    const dateLabel = formatToday();
    const localId = Date.now();
    const newItem: TaskItem = { id: localId, title: newTaskTitle.trim(), classId: newTaskClassId, done: false, date: dateLabel, dueDate: newTaskDueDate };
    animateListMove();
    setTasks((prev) => [newItem, ...prev]);
    setNewTaskTitle('');
    setNewTaskClassId(null);
    setNewTaskDueDate(null);
    setShowAddTask(false);

    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData?.user?.id;
      const { data, error } = await supabase.from('homework_tasks').insert({
        title: newItem.title,
        class_id: newItem.classId,
        done: false,
        date_label: dateLabel,
        due_date: newTaskDueDate,
        user_id: userId,
      }).select().single();
      if (error) console.log('Error saving task:', error);
      if (data) setTasks((prev) => prev.map((t) => t.id === localId ? { ...t, supaId: String(data.id) } : t));
    } catch (e) { console.log(e); }
  };

  const openEditTask = (task: TaskItem) => {
    setEditingTask(task);
    setEditTaskTitle(task.title);
    setEditTaskClassId(task.classId);
    setEditTaskDueDate(task.dueDate);
  };

  const saveEditTask = async () => {
    if (!editingTask || !editTaskTitle.trim()) return;
    success();
    const id = editingTask.id;
    animateListMove();
    setTasks((prev) => prev.map((t) => t.id === id ? { ...t, title: editTaskTitle.trim(), classId: editTaskClassId, dueDate: editTaskDueDate } : t));
    setEditingTask(null);
    try {
      if (editingTask.supaId) {
        await supabase.from('homework_tasks').update({
          title: editTaskTitle.trim(),
          class_id: editTaskClassId,
          due_date: editTaskDueDate,
        }).eq('id', editingTask.supaId);
      }
    } catch (e) { console.log(e); }
  };

  const toggleTask = async (id: number) => {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    select();
    const newDone = !task.done;
    if (reduceMotionRef.current) {
      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, done: newDone } : t)));
    } else {
      setJustToggledId(id);
      if (toggleTimerRef.current) clearTimeout(toggleTimerRef.current);
      toggleTimerRef.current = setTimeout(() => {
        animateListMove();
        setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, done: newDone } : t)));
        setJustToggledId(null);
        toggleTimerRef.current = null;
      }, 180);
    }
    try {
      if (task.supaId) await supabase.from('homework_tasks').update({ done: newDone }).eq('id', task.supaId);
    } catch (e) { console.log(e); }
  };

  const removeTask = (id: number) => {
    const index = sortedTasks.findIndex((t) => t.id === id);
    const task = index >= 0 ? sortedTasks[index] : tasks.find((t) => t.id === id);
    if (!task) return;
    warning();
    if (pendingDelete.current) {
      clearTimeout(pendingDelete.current.timer);
      commitDelete(pendingDelete.current.task);
    }
    animateListMove();
    setTasks((prev) => prev.filter((t) => t.id !== id));
    const timer = setTimeout(() => {
      commitDelete(task);
      pendingDelete.current = null;
      setLastDeleted(null);
      setUndoVisible(false);
    }, 4000);
    pendingDelete.current = { task, index, timer };
    setLastDeleted({ task, index });
    setUndoVisible(true);
    if (reduceMotionRef.current) {
      undoAnim.setValue(1);
    } else {
      undoAnim.setValue(0);
      Animated.timing(undoAnim, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
  };

  const undoDelete = () => {
    const p = pendingDelete.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingDelete.current = null;
    setLastDeleted(null);
    setUndoVisible(false);
    animateListMove();
    setTasks((prev) => (prev.some((t) => t.id === p.task.id) ? prev : [...prev, p.task]));
  };

  const flatListRef = useRef<FlatList>(null);

  // === Staggered section entrance ===
  const sectionFade1 = useRef(new Animated.Value(0)).current;
  const sectionSlide1 = useRef(new Animated.Value(24)).current;
  const sectionFade2 = useRef(new Animated.Value(0)).current;
  const sectionSlide2 = useRef(new Animated.Value(24)).current;
  const sectionFade3 = useRef(new Animated.Value(0)).current;
  const sectionSlide3 = useRef(new Animated.Value(24)).current;

  // Stat cards pop in
  const statScale1 = useRef(new Animated.Value(0)).current;
  const statScale2 = useRef(new Animated.Value(0)).current;
  const statScale3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const makeSectionAnim = (fade: Animated.Value, slide: Animated.Value) =>
      Animated.parallel([
        Animated.timing(fade, { toValue: 1, duration: 400, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.spring(slide, { toValue: 0, useNativeDriver: true, speed: 14, bounciness: 6 }),
      ]);

    Animated.stagger(120, [
      makeSectionAnim(sectionFade1, sectionSlide1),
      makeSectionAnim(sectionFade2, sectionSlide2),
      makeSectionAnim(sectionFade3, sectionSlide3),
    ]).start();

    // Stats pop after sections
    setTimeout(() => {
      Animated.stagger(100, [
        Animated.spring(statScale1, { toValue: 1, useNativeDriver: true, speed: 12, bounciness: 16 }),
        Animated.spring(statScale2, { toValue: 1, useNativeDriver: true, speed: 12, bounciness: 16 }),
        Animated.spring(statScale3, { toValue: 1, useNativeDriver: true, speed: 12, bounciness: 16 }),
      ]).start();
    }, 500);
  }, [sectionFade1, sectionSlide1, sectionFade2, sectionSlide2, sectionFade3, sectionSlide3, statScale1, statScale2, statScale3]);

  // === Heart toggle microinteraction ===
  const heartScale = useRef(new Animated.Value(1)).current;
  const heartRingScale = useRef(new Animated.Value(0.5)).current;
  const heartRingOpacity = useRef(new Animated.Value(0)).current;
  const [heartRingPos, setHeartRingPos] = useState<{ top: number; left: number } | null>(null);

  // === Success toast for class creation ===
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const toastSlide = useRef(new Animated.Value(80)).current;
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastScale = useRef(new Animated.Value(0.8)).current;

  const showSuccessToast = useCallback((message: string) => {
    setSuccessToast(message);
    toastSlide.setValue(80);
    toastOpacity.setValue(0);
    toastScale.setValue(0.8);
    Animated.parallel([
      Animated.spring(toastSlide, { toValue: 0, useNativeDriver: true, speed: 14, bounciness: 10 }),
      Animated.timing(toastOpacity, { toValue: 1, duration: 250, useNativeDriver: true }),
      Animated.spring(toastScale, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 12 }),
    ]).start();
    setTimeout(() => {
      Animated.parallel([
        Animated.timing(toastOpacity, { toValue: 0, duration: 300, useNativeDriver: true }),
        Animated.timing(toastSlide, { toValue: 40, duration: 300, useNativeDriver: true }),
      ]).start(() => setSuccessToast(null));
    }, 2200);
  }, [toastSlide, toastOpacity, toastScale]);

  const sortedClasses = useMemo(() => sortClassesByBlock(classes), [classes]);

  const tutorialGuide = useMemo<GuideContent | null>(() => {
    if (tutorialStep === 1) {
      return {
        step: 1,
        title: 'Start with one class',
        body: 'Search your school or add the class you want to organize first. This becomes the home base for notes, files, quizzes, and classmates.',
      };
    }

    if (tutorialStep === 2 && !showAddClass) {
      return {
        step: 2,
        title: 'Open the class hub',
        body: 'Tap the class you just made. Inside, you will see how units, notes, files, and classmates stay connected.',
      };
    }

    return null;
  }, [showAddClass, tutorialFocusClassId, tutorialStep]);

  const shouldHighlightAddCard = tutorialStep === 1 && !showAddClass;

  useEffect(() => {
    if (tutorialStep === 0) {
      setTutorialFocusClassId(null);
    }
  }, [tutorialStep]);

  useEffect(() => {
    if (!shouldHighlightAddCard) return;

    const timer = setTimeout(() => {
      flatListRef.current?.scrollToOffset({
        offset: classes.length * (CARD_WIDTH + CARD_GAP),
        animated: true,
      });
      setCurrentCardIndex(classes.length);
    }, 250);

    return () => clearTimeout(timer);
  }, [classes.length, shouldHighlightAddCard]);

  useEffect(() => {
    if (tutorialStep !== 2 || classes.length === 0) return;

    const targetIndex = tutorialFocusClassId
      ? Math.max(0, classes.findIndex((item) => item.id === tutorialFocusClassId))
      : 0;

    const timer = setTimeout(() => {
      flatListRef.current?.scrollToOffset({
        offset: targetIndex * (CARD_WIDTH + CARD_GAP),
        animated: true,
      });
      setCurrentCardIndex(targetIndex);
    }, 250);

    return () => clearTimeout(timer);
  }, [classes, tutorialFocusClassId, tutorialStep]);

  const openCourse = useCallback((classId: string, noteId?: number) => {
    if (tutorialStep === 2) {
      onTutorialNext();
    }
    onCourseOpen(classId, noteId);
  }, [onCourseOpen, onTutorialNext, tutorialStep]);

  const toggleLike = useCallback((id: string) => {
    const wasLiked = likedCards.has(id);
    setLikedCards((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

    if (!wasLiked) {
      // Heart pop: scale up then bounce back
      heartScale.setValue(0.3);
      Animated.spring(heartScale, {
        toValue: 1,
        useNativeDriver: true,
        speed: 10,
        bounciness: 18,
      }).start();
      // Ring ripple
      heartRingScale.setValue(0.5);
      heartRingOpacity.setValue(0.6);
      Animated.parallel([
        Animated.timing(heartRingScale, { toValue: 2.5, duration: 500, useNativeDriver: true }),
        Animated.timing(heartRingOpacity, { toValue: 0, duration: 500, useNativeDriver: true }),
      ]).start();
    }
  }, [likedCards, heartScale, heartRingScale, heartRingOpacity]);

  const shortcutIcon = (item: ShortcutItem): keyof typeof Ionicons.glyphMap => {
    if (item.type === 'class') return 'document-text';
    if (item.type === 'school') return 'school';
    return 'bookmark';
  };

  const runShortcut = (item: ShortcutItem) => {
    if (item.type === 'class' && item.refId) {
      const classExists = classes.some(c => c.id === item.refId);
      if (!classExists) {
        Alert.alert('Class Not Found', 'This class has been removed.', [
          { text: 'Remove Shortcut', style: 'destructive', onPress: () => setShortcuts(shortcuts.filter(s => s.id !== item.id)) },
          { text: 'OK', style: 'cancel' },
        ]);
        return;
      }
      openCourse(item.refId);
      return;
    }
    if (item.type === 'school' && item.refId && onSchoolOpen) {
      onSchoolOpen(item.refId);
      return;
    }
  };

  const longPressShortcut = (item: ShortcutItem) => {
    tap('medium');
    warning();
    Alert.alert(
      item.label,
      'Remove this shortcut?',
      [
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => setShortcuts(shortcuts.filter(s => s.id !== item.id)),
        },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  };

  const addShortcut = (type: ShortcutType, label: string, refId?: string) => {
    const isDuplicate = shortcuts.some(s => s.type === type && s.refId === refId);
    if (isDuplicate) {
      setShowShortcutModal(false);
      return;
    }
    const item: ShortcutItem = {
      id: `shortcut-${Date.now()}`,
      type,
      label,
      refId,
    };
    setShortcuts([...shortcuts, item]);
    success();
    setShowShortcutModal(false);
  };

  const openAddClassSheet = useCallback((initialBlock?: string) => {
    setAddClassInitialBlock(initialBlock);
    setShowAddClass(true);
  }, []);

  useEffect(() => {
    if (!autoOpenAddClass) return;
    onAutoOpenAddClassHandled?.();
    const timer = setTimeout(() => {
      openAddClassSheet();
    }, 200);
    return () => clearTimeout(timer);
  }, [autoOpenAddClass, onAutoOpenAddClassHandled, openAddClassSheet]);

  const handleClassCreated = useCallback(
    (classId: string) => {
      setTutorialFocusClassId(classId);
      onClassCreated?.(classId);
      if (tutorialStep === 1) {
        onTutorialNext();
      }
    },
    [onClassCreated, onTutorialNext, tutorialStep]
  );

  const handleTutorialAdvance = useCallback(() => {
    if (tutorialStep === 1) {
      openAddClassSheet();
      return;
    }

    if (tutorialStep === 2) {
      const targetClassId = tutorialFocusClassId || classes[0]?.id;
      if (targetClassId) {
        openCourse(targetClassId);
      }
      return;
    }

    onTutorialNext();
  }, [classes, onTutorialNext, openAddClassSheet, openCourse, tutorialFocusClassId, tutorialStep]);

  return (
    <View collapsable={false} style={[styles.container, { paddingTop: insets.top }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPadding }]}
        contentInsetAdjustmentBehavior="automatic"
        scrollIndicatorInsets={scrollIndicatorInsets}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.greeting}>{userName ? `Hello, ${userName}` : 'Welcome Back'}</Text>
            <Text style={styles.subtitle}>Welcome to Citadel</Text>
          </View>
          <TouchableOpacity style={styles.avatarWrap} onPress={onProfileOpen} accessibilityRole="button" accessibilityLabel="Open profile">
            {profilePicture ? (
              <Image source={{ uri: profilePicture }} style={styles.avatar} />
            ) : (
              <Ionicons name="person" size={28} color={colors.textTertiary} />
            )}
            {classInvites.length > 0 && (
              <View style={{
                position: 'absolute', top: -2, right: -2,
                minWidth: 20, height: 20, borderRadius: 10,
                backgroundColor: '#dc2626', alignItems: 'center', justifyContent: 'center',
                paddingHorizontal: 4, borderWidth: 2, borderColor: '#FFF8F2',
              }}>
                <Text style={{ fontSize: 10, fontFamily: fonts.bold, color: 'white' }}>{classInvites.length}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        {/* Notification Banner */}
        {classInvites.length > 0 && (
          <TouchableOpacity
            style={{
              flexDirection: 'row', alignItems: 'center', gap: 12,
              backgroundColor: 'white', borderRadius: 20, padding: 14,
              borderWidth: 2, borderColor: '#F0E0D0', marginTop: 12,
            }}
            onPress={() => setShowNotificationTray(true)}
            activeOpacity={0.7}
          >
            <View style={{
              width: 40, height: 40, borderRadius: 14,
              backgroundColor: '#fef2f2', alignItems: 'center', justifyContent: 'center',
            }}>
              <Ionicons name="notifications" size={18} color="#dc2626" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontFamily: fonts.bold, color: colors.textPrimary }}>
                {classInvites.length} class invite{classInvites.length !== 1 ? 's' : ''}
              </Text>
              <Text style={{ fontSize: 12, fontFamily: fonts.regular, color: colors.textTertiary, marginTop: 1 }}>
                Tap to view and accept
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
          </TouchableOpacity>
        )}

        <Animated.View style={{ opacity: sectionFade1, transform: [{ translateY: sectionSlide1 }] }}>
          <Text style={[styles.sectionTitle, { marginTop: 24 }]}>Shortcuts</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.shortcuts} contentContainerStyle={styles.shortcutsContent}>
            <AnimatedPressable style={styles.shortcutAdd} onPress={() => setShowShortcutModal(true)} scaleDown={0.88}>
              <Ionicons name="add" size={20} color="white" />
            </AnimatedPressable>

            {shortcuts.map((shortcut) => (
              <AnimatedPressable key={shortcut.id} style={styles.shortcut} onPress={() => runShortcut(shortcut)} onLongPress={() => longPressShortcut(shortcut)} scaleDown={0.92}>
                <Ionicons name={shortcutIcon(shortcut)} size={16} color={colors.maroon} />
                <Text style={styles.shortcutLabel} numberOfLines={1}>
                  {shortcut.label}
                </Text>
              </AnimatedPressable>
            ))}
          </ScrollView>
        </Animated.View>

        <Animated.View style={{ opacity: sectionFade2, transform: [{ translateY: sectionSlide2 }] }}>
          <View style={styles.carouselHeader}>
            <View style={styles.classesHeaderLeft}>
              <Text style={styles.sectionTitle}>My Classes</Text>
            </View>
            {classes.length > 0 && (
              <Text style={styles.counter}>
                {currentCardIndex + 1} / {classes.length + 1}
              </Text>
            )}
          </View>

          {tutorialGuide && !showAddClass && (
            <InlineTutorialCard
              step={tutorialGuide.step}
              totalSteps={TUTORIAL_TOTAL_STEPS}
              title={tutorialGuide.title}
              body={tutorialGuide.body}
              onDismiss={onTutorialSkip}
              onPrevious={tutorialStep > 1 ? onTutorialBack : undefined}
              onNext={handleTutorialAdvance}
              nextLabel={tutorialStep === 2 ? 'Open class' : 'Add a class'}
            />
          )}

          <FlatList
            ref={flatListRef}
            data={[...sortedClasses, { id: 'add', isAdd: true }] as (ClassData | { id: string; isAdd: true })[]}
            horizontal
            snapToInterval={CARD_WIDTH + CARD_GAP}
            snapToAlignment="start"
            decelerationRate="fast"
            showsHorizontalScrollIndicator={false}
            nestedScrollEnabled
            initialNumToRender={3}
            maxToRenderPerBatch={3}
            windowSize={3}
            removeClippedSubviews={false}
            getItemLayout={(data, index) => ({
              length: CARD_WIDTH + CARD_GAP,
              offset: (CARD_WIDTH + CARD_GAP) * index,
              index,
            })}
            contentContainerStyle={styles.carouselContent}
            onMomentumScrollEnd={(e) => {
              const index = Math.round(e.nativeEvent.contentOffset.x / (CARD_WIDTH + CARD_GAP));
              setCurrentCardIndex(Math.min(index, sortedClasses.length));
            }}
            keyExtractor={(item, index) => `${item.id}-${index}`}
            renderItem={({ item }) => {
              if ('isAdd' in item && item.isAdd) {
                return (
                  <TouchableOpacity
                    style={[
                      styles.classCard,
                      styles.addCard,
                      { width: CARD_WIDTH },
                      shouldHighlightAddCard && styles.tutorialTargetCard,
                    ]}
                    onPress={() => openAddClassSheet()}
                    accessibilityRole="button"
                    accessibilityLabel="Add a class"
                  >
                    <View style={styles.addCardInner}>
                      {shouldHighlightAddCard && (
                        <View style={styles.tutorialTargetBadge}>
                          <Text style={styles.tutorialTargetBadgeText}>
                            Start here
                          </Text>
                        </View>
                      )}
                      <View style={styles.addCardIcon}>
                        <Ionicons name="add" size={32} color="#730A0A" />
                      </View>
                      <Text style={styles.addCardTitle}>Add a Class</Text>
                    </View>
                  </TouchableOpacity>
                );
              }

              const cls = item as ClassData;
              const isLiked = likedCards.has(cls.id);

              return (
                <AnimatedPressable
                  style={[
                    styles.classCard,
                    { width: CARD_WIDTH, shadowColor: cls.color },
                    tutorialStep === 2 && (!tutorialFocusClassId || tutorialFocusClassId === cls.id) && styles.tutorialTargetCard,
                  ]}
                  onPress={() => openCourse(cls.id)}
                  scaleDown={0.96}
                >
                  <ClassCover
                    image={resolveClassImage(cls.image, cls.title)}
                    title={cls.title}
                    style={styles.classImage}
                    iconSize="large"
                  />
                  {isCustomClassPhoto(resolveClassImage(cls.image, cls.title)) && (
                    <View style={styles.classOverlay} />
                  )}
                  {tutorialStep === 2 && (!tutorialFocusClassId || tutorialFocusClassId === cls.id) && (
                    <View style={styles.tutorialClassBadge}>
                      <Text style={styles.tutorialClassBadgeText}>Open this class</Text>
                    </View>
                  )}
                  <TouchableOpacity style={styles.heartBtn} onPress={() => toggleLike(cls.id)} activeOpacity={1}>
                    <Animated.View style={{ transform: [{ scale: isLiked ? heartScale : 1 }] }}>
                      <Ionicons name={isLiked ? 'heart' : 'heart-outline'} size={18} color={isLiked ? '#ff4d6d' : 'white'} />
                    </Animated.View>
                    {/* Ring ripple */}
                    <Animated.View
                      style={{
                        position: 'absolute',
                        width: 36,
                        height: 36,
                        borderRadius: 18,
                        borderWidth: 2,
                        borderColor: '#ff4d6d',
                        opacity: heartRingOpacity,
                        transform: [{ scale: heartRingScale }],
                      }}
                    />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.trashBtn}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${cls.title}`}
                    onPress={() => {
                      warning();
                      Alert.alert(
                        'Remove from Your Classes?',
                        `Classmates keep "${cls.title}", and the code ${cls.classCode} still works if you want to rejoin.`,
                        [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Remove', style: 'destructive', onPress: () => onRemoveClass(cls.id) },
                        ]
                      );
                    }}
                  >
                    <Ionicons name="trash-outline" size={16} color="rgba(255,255,255,0.8)" />
                  </TouchableOpacity>
                  <View style={styles.classFooter}>
                    <Text style={styles.classBlock}>{cls.block}</Text>
                    <Text style={styles.classTitle}>{cls.title}</Text>
                    <Text style={styles.classDesc}>{cls.description}</Text>
                    <View style={styles.classMeta}>
                      <View style={styles.classMetaItem}>
                        <Ionicons name="key" size={14} color="rgba(255,255,255,0.8)" />
                        <Text style={styles.classMetaText}>{cls.classCode}</Text>
                      </View>
                      <Text style={styles.classMetaText}>{cls.documents > 0 ? `${cls.documents} Documents` : 'No documents yet'}</Text>
                    </View>
                    <View style={styles.classHighlights}>
                      <View style={styles.classHighlightPill}>
                        <Ionicons name="people" size={13} color="white" />
                        <Text style={styles.classHighlightText}>{cls.classmates} {cls.classmates === 1 ? 'classmate' : 'classmates'}</Text>
                      </View>
                      <View style={styles.classHighlightPill}>
                        <Ionicons name="documents" size={13} color="white" />
                        <Text style={styles.classHighlightText}>{cls.files.length} files</Text>
                      </View>
                    </View>
                  </View>
                </AnimatedPressable>
              );
            }}
          />

          <View style={styles.dots}>
            {Array.from({ length: classes.length + 1 }).map((_, i) => (
              <TouchableOpacity
                key={i}
                onPress={() => flatListRef.current?.scrollToOffset({ offset: i * (CARD_WIDTH + CARD_GAP), animated: true })}
              >
                <View style={[styles.dot, currentCardIndex === i && styles.dotActive]} />
              </TouchableOpacity>
            ))}
          </View>
        </Animated.View>

        {/* Schedule & Tasks Section */}
        <View style={{ marginTop: 28 }}>
          <Text style={styles.sectionTitle}>My Schedule</Text>

          {/* Block Schedule Row */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 12 }} contentContainerStyle={{ gap: 10, paddingRight: 24 }}>
            {blocks.map((block) => {
              const blockClasses = classes.filter((c) => c.block === block);
              return (
                <TouchableOpacity
                  key={block}
                  activeOpacity={0.7}
                  onPress={() => setActiveBlock(block)}
                  style={[styles.blockCard, blockClasses.length > 0 && { borderColor: blockClasses[0].color }]}
                >
                  <Text style={[styles.blockLabel, blockClasses.length > 0 && { color: blockClasses[0].color }]}>{block}</Text>
                  {blockClasses.length === 0 ? (
                    <Text style={styles.blockClass} numberOfLines={1}>Free</Text>
                  ) : blockClasses.length === 1 ? (
                    <Text style={styles.blockClass} numberOfLines={1}>{blockClasses[0].title}</Text>
                  ) : (
                    <View style={{ gap: 2 }}>
                      {blockClasses.map((bc) => (
                        <Text key={bc.id} style={[styles.blockClass, { fontSize: 10 }]} numberOfLines={1}>{bc.title}</Text>
                      ))}
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Block Manager Modal */}
          <Modal
            visible={!!activeBlock}
            animationType="slide"
            presentationStyle="pageSheet"
            onRequestClose={() => { setActiveBlock(null); setEditingBlockClassId(null); }}
          >
            <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
              <SheetHeader
                title={activeBlock || 'Block'}
                cancelLabel="Done"
                onCancel={() => { setActiveBlock(null); setEditingBlockClassId(null); }}
              />
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
                keyboardShouldPersistTaps="handled"
              >
                <Text style={styles.blockModalSub}>{(() => {
                  const bc = classes.filter(c => c.block === activeBlock);
                  return bc.length === 0 ? 'No classes in this block' : `${bc.length} class${bc.length > 1 ? 'es' : ''}`;
                })()}</Text>

                {activeBlock && classes.filter(c => c.block === activeBlock).map((cls, idx) => (
                  <View key={`${cls.id}-${idx}`} style={styles.blockModalClassRow}>
                    <View style={[styles.blockModalClassDot, { backgroundColor: cls.color }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.blockModalClassName}>{cls.title}</Text>
                      {cls.teacher ? <Text style={styles.blockModalClassTeacher}>{cls.teacher}</Text> : null}
                    </View>

                    {editingBlockClassId === cls.id ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Text style={{ fontSize: 11, fontFamily: fonts.semiBold, color: colors.textTertiary }}>Move to:</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 4 }}>
                          {blocks.filter(b => b !== activeBlock).map((b) => (
                            <TouchableOpacity
                              key={b}
                              style={[styles.blockMoveBtn, editingBlockNewBlock === b && styles.blockMoveBtnActive]}
                              onPress={() => setEditingBlockNewBlock(b)}
                            >
                              <Text style={[styles.blockMoveBtnText, editingBlockNewBlock === b && styles.blockMoveBtnTextActive]}>{b.replace('Block ', '')}</Text>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>
                        <TouchableOpacity
                          style={[styles.blockMoveConfirm, !editingBlockNewBlock && { opacity: 0.4 }]}
                          disabled={!editingBlockNewBlock}
                          onPress={() => {
                            if (editingBlockNewBlock && onUpdateClass) {
                              onUpdateClass({ ...cls, block: editingBlockNewBlock });
                              setEditingBlockClassId(null);
                              setEditingBlockNewBlock('');
                            }
                          }}
                        >
                          <Ionicons name="checkmark" size={14} color="white" />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => { setEditingBlockClassId(null); setEditingBlockNewBlock(''); }}>
                          <Ionicons name="close" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <TouchableOpacity onPress={() => onCourseOpen(cls.id)} hitSlop={8}>
                          <Ionicons name="open-outline" size={18} color={colors.maroon} />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => { setEditingBlockClassId(cls.id); setEditingBlockNewBlock(''); }} hitSlop={8}>
                          <Ionicons name="swap-horizontal-outline" size={18} color={colors.textSecondary} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={`Remove ${cls.title}`}
                          onPress={() => {
                            warning();
                            Alert.alert(
                              'Remove from Your Classes?',
                              `Classmates keep "${cls.title}", and the code ${cls.classCode} still works if you want to rejoin.`,
                              [
                                { text: 'Cancel', style: 'cancel' },
                                { text: 'Remove', style: 'destructive', onPress: () => onRemoveClass(cls.id) },
                              ]
                            );
                          }}
                          hitSlop={8}
                        >
                          <Ionicons name="trash-outline" size={18} color="#dc2626" />
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                ))}

                <TouchableOpacity
                  style={styles.blockModalAddBtn}
                  onPress={() => {
                    const targetBlock = activeBlock || 'Block 1';
                    setActiveBlock(null);
                    setEditingBlockClassId(null);
                    openAddClassSheet(targetBlock);
                  }}
                >
                  <Ionicons name="add-circle-outline" size={18} color={colors.maroon} />
                  <Text style={styles.blockModalAddBtnText}>Add Class to {activeBlock}</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </Modal>

          {/* Tasks */}
          <View style={{ marginTop: 20 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.schedSubTitle}>Tasks & Homework</Text>
              <TouchableOpacity onPress={() => setShowAddTask(true)} style={styles.addTaskBtn}>
                <Ionicons name="add" size={16} color="white" />
                <Text style={styles.addTaskBtnText}>Add</Text>
              </TouchableOpacity>
            </View>

            {tasks.length === 0 && !showAddTask ? (
              <View style={styles.emptyTasks}>
                <Ionicons name="checkmark-done" size={28} color={colors.textTertiary} />
                <Text style={styles.emptyTasksText}>No tasks yet — add homework or to-dos above.</Text>
              </View>
            ) : (
              <View style={{ marginTop: 10, gap: 8 }}>
                {sortedTasks.flatMap((task, idx) => {
                  const isFirstDone = task.done && (idx === 0 || !sortedTasks[idx - 1].done);
                  const displayDone = task.done !== (justToggledId === task.id);
                  const taskClass = classes.find((c) => c.id === task.classId);
                  const row = (
                    <View key={task.id} style={[styles.taskRow, displayDone && styles.taskRowDone]}>
                      <TouchableOpacity onPress={() => toggleTask(task.id)} style={styles.taskCheck}>
                        <Ionicons name={displayDone ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={displayDone ? '#059669' : colors.textTertiary} />
                      </TouchableOpacity>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.taskTitle, displayDone && styles.taskTitleDone]}>{task.title}</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 }}>
                          {taskClass && (
                            <View style={[styles.taskClassPill, { backgroundColor: `${taskClass.color}14` }]}>
                              <Text style={[styles.taskClassPillText, { color: taskClass.color }]}>{taskClass.title}</Text>
                            </View>
                          )}
                          {task.dueDate && (
                            <View style={styles.dueDatePill}>
                              <Ionicons name="calendar-outline" size={10} color="#b45309" />
                              <Text style={styles.dueDateText}>Due {formatDueDate(task.dueDate)}</Text>
                            </View>
                          )}
                          <Text style={styles.taskDate}>{task.date}</Text>
                        </View>
                      </View>
                      <TouchableOpacity onPress={() => openEditTask(task)} hitSlop={8} style={{ marginRight: 8 }}>
                        <Ionicons name="pencil-outline" size={15} color={colors.textTertiary} />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => removeTask(task.id)} hitSlop={8}>
                        <Ionicons name="trash-outline" size={16} color={colors.textTertiary} />
                      </TouchableOpacity>
                    </View>
                  );
                  return isFirstDone
                    ? [
                        <View key="done-divider" style={styles.doneDividerRow}>
                          <View style={styles.doneDividerLine} />
                          <Text style={styles.doneDividerText}>Done</Text>
                          <View style={styles.doneDividerLine} />
                        </View>,
                        row,
                      ]
                    : [row];
                })}
              </View>
            )}

            {showAddTask && (
              <View style={styles.addTaskRow}>
                <TextInput
                  style={styles.addTaskInput}
                  placeholder="What's due?"
                  placeholderTextColor={colors.textTertiary}
                  value={newTaskTitle}
                  onChangeText={setNewTaskTitle}
                  autoFocus
                />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }} contentContainerStyle={{ gap: 6 }}>
                  <TouchableOpacity
                    style={[styles.taskClassChip, !newTaskClassId && styles.taskClassChipActive]}
                    onPress={() => setNewTaskClassId(null)}
                  >
                    <Text style={[styles.taskClassChipText, !newTaskClassId && styles.taskClassChipTextActive]}>None</Text>
                  </TouchableOpacity>
                  {sortedClasses.map((cls, idx) => (
                    <TouchableOpacity
                      key={`${cls.id}-${idx}`}
                      style={[styles.taskClassChip, newTaskClassId === cls.id && styles.taskClassChipActive]}
                      onPress={() => setNewTaskClassId(cls.id)}
                    >
                      <Text style={[styles.taskClassChipText, newTaskClassId === cls.id && styles.taskClassChipTextActive]}>{cls.title}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                <TouchableOpacity
                  style={styles.dueDatePickerBtn}
                  onPress={() => {
                    setDraftNewTaskDate(new Date());
                    setShowTaskDatePicker(true);
                  }}
                >
                  <Ionicons name="calendar-outline" size={14} color={newTaskDueDate ? '#b45309' : colors.textTertiary} />
                  <Text style={[styles.dueDatePickerText, newTaskDueDate && { color: '#b45309' }]}>
                    {newTaskDueDate ? `Due ${formatDueDate(newTaskDueDate)}` : 'Set due date'}
                  </Text>
                  {newTaskDueDate && (
                    <TouchableOpacity onPress={() => setNewTaskDueDate(null)} hitSlop={6}>
                      <Ionicons name="close-circle" size={14} color={colors.textTertiary} />
                    </TouchableOpacity>
                  )}
                </TouchableOpacity>
                {showTaskDatePicker && Platform.OS === 'ios' && (
                  <View style={{ marginTop: 8, backgroundColor: '#FFF5ED', borderRadius: 16, padding: 12, borderWidth: 2, borderColor: '#F0E0D0', alignItems: 'center', overflow: 'hidden' }}>
                    <DateTimePicker
                      value={draftNewTaskDate}
                      mode="date"
                      display="spinner"
                      onChange={(event, selectedDate) => {
                        if (selectedDate) setDraftNewTaskDate(selectedDate);
                      }}
                      textColor={colors.textPrimary}
                    />
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, alignSelf: 'stretch' }}>
                      <TouchableOpacity
                        style={{ flex: 1, height: 40, borderRadius: 14, backgroundColor: '#FFF5ED', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#F0E0D0' }}
                        onPress={() => setShowTaskDatePicker(false)}
                      >
                        <Text style={{ fontSize: 14, fontFamily: fonts.bold, color: colors.textSecondary }}>Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={{ flex: 1, height: 40, borderRadius: 14, backgroundColor: colors.maroon, alignItems: 'center', justifyContent: 'center' }}
                        onPress={() => {
                          setNewTaskDueDate(draftNewTaskDate.toISOString());
                          setShowTaskDatePicker(false);
                        }}
                      >
                        <Text style={{ fontSize: 14, fontFamily: fonts.bold, color: 'white' }}>Confirm</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
                {showTaskDatePicker && Platform.OS === 'android' && (
                  <DateTimePickerModal
                    isVisible={showTaskDatePicker}
                    mode="date"
                    onConfirm={(date) => {
                      setNewTaskDueDate(date.toISOString());
                      setShowTaskDatePicker(false);
                    }}
                    onCancel={() => setShowTaskDatePicker(false)}
                  />
                )}
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                  <TouchableOpacity style={styles.cancelTaskBtn} onPress={() => { setShowAddTask(false); setNewTaskTitle(''); setNewTaskDueDate(null); }}>
                    <Text style={styles.cancelTaskBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.saveTaskBtn, !newTaskTitle.trim() && { opacity: 0.5 }]} onPress={saveTask} disabled={!newTaskTitle.trim()}>
                    <Text style={styles.saveTaskBtnText}>Save</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        </View>

        {/* Daily SAT Practice */}
        <View style={{ marginTop: 28 }}>
          <Text style={[styles.sectionTitle, { marginBottom: 14 }]}>Daily SAT Practice</Text>
          <SATDailyPractice />
        </View>

        <Animated.View style={{ opacity: sectionFade3, transform: [{ translateY: sectionSlide3 }] }}>
          <Text style={[styles.sectionTitle, { marginTop: 24 }]}>Overview</Text>
          {(() => {
            const notesCount = classes.reduce(
              (a, c) =>
                a +
                (c.units || []).reduce(
                  (b, u) => b + (u.subUnits || []).reduce((d, s) => d + (s.notes || []).length, 0),
                  0
                ),
              0
            );
            return (
              <View style={styles.statsCard}>
                <View
                  style={styles.statCol}
                  accessible
                  accessibilityLabel={`${classes.length} ${classes.length === 1 ? 'class' : 'classes'}`}
                >
                  <SymbolView
                    name="book.closed.fill"
                    size={18}
                    tintColor="#730A0A"
                    fallback={<Ionicons name="book" size={18} color="#730A0A" />}
                  />
                  <Text style={styles.statValue}>{classes.length}</Text>
                  <Text style={styles.statLabel}>Classes</Text>
                </View>
                <View style={styles.statDivider} />
                <View
                  style={styles.statCol}
                  accessible
                  accessibilityLabel={`${notesCount} ${notesCount === 1 ? 'note' : 'notes'}`}
                >
                  <SymbolView
                    name="doc.text.fill"
                    size={18}
                    tintColor="#730A0A"
                    fallback={<Ionicons name="document-text" size={18} color="#730A0A" />}
                  />
                  <Text style={styles.statValue}>{notesCount}</Text>
                  <Text style={styles.statLabel}>Notes</Text>
                </View>
                <View style={styles.statDivider} />
                <View
                  style={styles.statCol}
                  accessible
                  accessibilityLabel={`${friendsCount} ${friendsCount === 1 ? 'friend' : 'friends'}`}
                >
                  <SymbolView
                    name="person.2.fill"
                    size={18}
                    tintColor="#730A0A"
                    fallback={<Ionicons name="people" size={18} color="#730A0A" />}
                  />
                  <Text style={styles.statValue}>{friendsCount}</Text>
                  <Text style={styles.statLabel}>Friends</Text>
                </View>
              </View>
            );
          })()}
          {school ? (
            <View style={styles.schoolBanner}>
              <View style={styles.schoolBannerIcon}>
                <SymbolView
                  name="graduationcap.fill"
                  size={17}
                  tintColor="#FFFFFF"
                  fallback={<Ionicons name="school" size={17} color="#FFFFFF" />}
                />
              </View>
              <View style={styles.schoolBannerMiddle}>
                <Text style={styles.schoolBannerLabel}>School</Text>
                <Text style={styles.schoolBannerName} numberOfLines={1}>{school}</Text>
              </View>
            </View>
          ) : null}
        </Animated.View>
      </ScrollView>

      {/* Success toast */}
      {
        successToast && (
          <Animated.View
            style={{
              position: 'absolute',
              bottom: bottomOverlayOffset,
              left: 30,
              right: 30,
              alignItems: 'center',
              zIndex: 1000,
              opacity: toastOpacity,
              transform: [{ translateY: toastSlide }, { scale: toastScale }],
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: colors.maroon,
                paddingHorizontal: 20,
                paddingVertical: 14,
                borderRadius: 20,
                gap: 10,
                shadowColor: colors.maroon,
                shadowOpacity: 0.3,
                shadowRadius: 12,
                shadowOffset: { width: 0, height: 4 },
              }}
            >
              <Ionicons name="checkmark-circle" size={20} color="white" />
              <Text style={{ color: 'white', fontFamily: fonts.bold, fontSize: 14 }}>{successToast}</Text>
            </View>
          </Animated.View>
        )
      }

      {undoVisible && lastDeleted && (
        <Animated.View
          style={[
            styles.undoSnackbarWrap,
            {
              bottom: bottomOverlayOffset,
              opacity: undoAnim,
              transform: [
                {
                  translateY: undoAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [14, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={styles.undoSnackbar}>
            <Text style={styles.undoSnackbarText}>Task deleted</Text>
            <TouchableOpacity onPress={undoDelete} hitSlop={8} style={styles.undoSnackbarBtn}>
              <Text style={styles.undoSnackbarBtnText}>Undo</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      )}

      {/* Notification Tray Modal */}
      <Modal
        visible={showNotificationTray}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowNotificationTray(false)}
      >
        <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
          <SheetHeader
            title="Notifications"
            cancelLabel="Done"
            onCancel={() => setShowNotificationTray(false)}
          />
          <View style={{ flex: 1, paddingHorizontal: 20, paddingTop: 16 }}>

              {classInvites.length === 0 ? (
                <View style={{ alignItems: 'center', paddingVertical: 30 }}>
                  <View style={{
                    width: 60, height: 60, borderRadius: 20,
                    backgroundColor: '#FFF5ED', alignItems: 'center', justifyContent: 'center', marginBottom: 12,
                  }}>
                    <Ionicons name="checkmark-circle-outline" size={28} color={colors.maroon} />
                  </View>
                  <Text style={{ fontSize: 15, fontFamily: fonts.bold, color: colors.textPrimary }}>All Caught Up!</Text>
                  <Text style={{ fontSize: 13, fontFamily: fonts.regular, color: colors.textTertiary, marginTop: 4, textAlign: 'center' }}>
                    No new notifications. Class invites{"\n"}from friends will appear here.
                  </Text>
                </View>
              ) : (
                <ScrollView style={{ maxHeight: 300 }} showsVerticalScrollIndicator={false}>
                  {classInvites.map((invite) => (
                    <View key={invite.id} style={{
                      backgroundColor: 'white', borderRadius: 18, padding: 14,
                      borderWidth: 2, borderColor: '#F0E0D0', marginBottom: 10,
                    }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                        <View style={{
                          width: 36, height: 36, borderRadius: 12,
                          backgroundColor: (invite.class_data?.color || colors.maroon) + '18',
                          alignItems: 'center', justifyContent: 'center',
                        }}>
                          <Ionicons name="book" size={16} color={invite.class_data?.color || colors.maroon} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 14, fontFamily: fonts.bold, color: colors.textPrimary }}>{invite.class_title}</Text>
                          <Text style={{ fontSize: 12, fontFamily: fonts.regular, color: colors.textTertiary, marginTop: 1 }}>
                            from {invite.from_display_name}
                          </Text>
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <TouchableOpacity
                          style={{
                            flex: 1, height: 38, borderRadius: 14,
                            backgroundColor: colors.maroon, alignItems: 'center', justifyContent: 'center',
                          }}
                          onPress={() => {
                            onAcceptClassInvite?.(invite.id);
                            showSuccessToast(`Joined ${invite.class_title}.`);
                            if (classInvites.length <= 1) setShowNotificationTray(false);
                          }}
                        >
                          <Text style={{ fontSize: 13, fontFamily: fonts.bold, color: 'white' }}>Join Class</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={{
                            height: 38, paddingHorizontal: 16, borderRadius: 14,
                            backgroundColor: '#FFF5ED', alignItems: 'center', justifyContent: 'center',
                            borderWidth: 1.5, borderColor: '#F0E0D0',
                          }}
                          onPress={() => onDeclineClassInvite?.(invite.id)}
                        >
                          <Text style={{ fontSize: 13, fontFamily: fonts.bold, color: colors.textSecondary }}>Decline</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </ScrollView>
              )}
          </View>
        </View>
      </Modal>


      <Modal
        visible={showShortcutModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowShortcutModal(false)}
      >
        <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
          <SheetHeader
            title="Add Shortcut"
            cancelLabel="Done"
            onCancel={() => setShowShortcutModal(false)}
          />
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
            showsVerticalScrollIndicator={false}
          >
            <Text style={{ fontSize: 12, fontFamily: fonts.regular, color: colors.textSecondary, marginBottom: 14 }}>
              Quick-access to your classes and schools from the home screen.
            </Text>
              {/* Classes section */}
              {sortedClasses.length > 0 && (
                <Text style={{ fontSize: 11, fontFamily: fonts.bold, color: colors.textTertiary, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 }}>Classes</Text>
              )}
              {sortedClasses.map((cls, idx) => {
                const alreadyAdded = shortcuts.some(s => s.type === 'class' && s.refId === cls.id);
                return (
                  <TouchableOpacity
                    key={`${cls.id}-${idx}`}
                    style={[styles.shortcutOptionRow, alreadyAdded && { opacity: 0.5 }]}
                    onPress={() => addShortcut('class', cls.title, cls.id)}
                    disabled={alreadyAdded}
                  >
                    <View style={[styles.shortcutOptionIcon, { backgroundColor: `${cls.color}18` }]}>
                      <Ionicons name="document-text" size={18} color={cls.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.shortcutOptionLabel}>{cls.title}</Text>
                      <Text style={styles.shortcutOptionSub}>{cls.block}</Text>
                    </View>
                    {alreadyAdded ? (
                      <Ionicons name="checkmark-circle" size={20} color="#059669" />
                    ) : (
                      <Ionicons name="add-circle-outline" size={20} color={colors.maroon} />
                    )}
                  </TouchableOpacity>
                );
              })}
              {classes.length === 0 && (
                <Text style={{ fontSize: 12, fontFamily: fonts.regular, color: colors.textTertiary, paddingVertical: 8 }}>No classes yet — create one first.</Text>
              )}

              {/* Schools section */}
              {(schools && schools.length > 0) && (
                <>
                  <Text style={{ fontSize: 11, fontFamily: fonts.bold, color: colors.textTertiary, marginTop: 16, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 }}>Schools</Text>
                  {schools.map((schoolName) => {
                    const alreadyAdded = shortcuts.some(s => s.type === 'school' && s.refId === schoolName);
                    return (
                      <TouchableOpacity
                        key={schoolName}
                        style={[styles.shortcutOptionRow, alreadyAdded && { opacity: 0.5 }]}
                        onPress={() => addShortcut('school', schoolName, schoolName)}
                        disabled={alreadyAdded}
                      >
                        <View style={[styles.shortcutOptionIcon, { backgroundColor: '#FFF0E6' }]}>
                          <Ionicons name="school" size={18} color={colors.maroon} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.shortcutOptionLabel}>{schoolName}</Text>
                          <Text style={styles.shortcutOptionSub}>Open school page</Text>
                        </View>
                        {alreadyAdded ? (
                          <Ionicons name="checkmark-circle" size={20} color="#059669" />
                        ) : (
                          <Ionicons name="add-circle-outline" size={20} color={colors.maroon} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </>
              )}
            </ScrollView>
        </View>
      </Modal>

      <AddClassSheet
        visible={showAddClass}
        onClose={() => {
          setShowAddClass(false);
          setAddClassInitialBlock(undefined);
        }}
        school={school}
        schools={schools}
        classes={classes}
        userName={userName}
        aiConsentAt={aiConsentAt}
        aiOptedOut={aiOptedOut}
        requireAIConsent={requireAIConsent}
        onUpdateProfile={onUpdateProfile}
        onAddClass={onAddClass}
        onOpenClass={openCourse}
        onClassCreated={handleClassCreated}
        initialBlock={addClassInitialBlock}
      />

      {/* Edit Task Modal */}
      <Modal
        visible={!!editingTask}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setEditingTask(null)}
      >
        <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
          <SheetHeader
            title="Edit Task"
            onCancel={() => setEditingTask(null)}
            actionLabel="Save"
            onAction={saveEditTask}
            actionDisabled={!editTaskTitle.trim()}
          />
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            automaticallyAdjustKeyboardInsets
          >
            <TextInput
                style={styles.modalInput}
                value={editTaskTitle}
                onChangeText={setEditTaskTitle}
                placeholder="Task name"
                placeholderTextColor={colors.textTertiary}
                autoFocus
              />
              <Text style={styles.modalLabel}>Class</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                <TouchableOpacity
                  style={[styles.taskClassChip, !editTaskClassId && styles.taskClassChipActive]}
                  onPress={() => setEditTaskClassId(null)}
                >
                  <Text style={[styles.taskClassChipText, !editTaskClassId && styles.taskClassChipTextActive]}>None</Text>
                </TouchableOpacity>
                {sortedClasses.map((cls, idx) => (
                  <TouchableOpacity
                    key={`${cls.id}-${idx}`}
                    style={[styles.taskClassChip, editTaskClassId === cls.id && styles.taskClassChipActive]}
                    onPress={() => setEditTaskClassId(cls.id)}
                  >
                    <Text style={[styles.taskClassChipText, editTaskClassId === cls.id && styles.taskClassChipTextActive]}>{cls.title}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <TouchableOpacity
                style={[styles.dueDatePickerBtn, { marginTop: 12 }]}
                onPress={() => {
                  setDraftEditTaskDate(editTaskDueDate ? new Date(editTaskDueDate) : new Date());
                  setShowEditTaskDatePicker(true);
                }}
              >
                <Ionicons name="calendar-outline" size={14} color={editTaskDueDate ? '#b45309' : colors.textTertiary} />
                <Text style={[styles.dueDatePickerText, editTaskDueDate && { color: '#b45309' }]}>
                  {editTaskDueDate ? `Due ${formatDueDate(editTaskDueDate)}` : 'Set due date'}
                </Text>
                {editTaskDueDate && (
                  <TouchableOpacity onPress={() => setEditTaskDueDate(null)} hitSlop={6}>
                    <Ionicons name="close-circle" size={14} color={colors.textTertiary} />
                  </TouchableOpacity>
                )}
              </TouchableOpacity>
              {showEditTaskDatePicker && Platform.OS === 'ios' && (
                <View style={{ marginTop: 8, backgroundColor: '#FFF5ED', borderRadius: 16, padding: 12, borderWidth: 2, borderColor: '#F0E0D0', alignItems: 'center', overflow: 'hidden' }}>
                  <DateTimePicker
                    value={draftEditTaskDate}
                    mode="date"
                    display="spinner"
                    onChange={(event, selectedDate) => {
                      if (selectedDate) setDraftEditTaskDate(selectedDate);
                    }}
                    textColor={colors.textPrimary}
                  />
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, alignSelf: 'stretch' }}>
                    <TouchableOpacity
                      style={{ flex: 1, height: 40, borderRadius: 14, backgroundColor: '#FFF5ED', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#F0E0D0' }}
                      onPress={() => setShowEditTaskDatePicker(false)}
                    >
                      <Text style={{ fontSize: 14, fontFamily: fonts.bold, color: colors.textSecondary }}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={{ flex: 1, height: 40, borderRadius: 14, backgroundColor: colors.maroon, alignItems: 'center', justifyContent: 'center' }}
                      onPress={() => {
                        setEditTaskDueDate(draftEditTaskDate.toISOString());
                        setShowEditTaskDatePicker(false);
                      }}
                    >
                      <Text style={{ fontSize: 14, fontFamily: fonts.bold, color: 'white' }}>Confirm</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
              {showEditTaskDatePicker && Platform.OS === 'android' && (
                <DateTimePickerModal
                  isVisible={showEditTaskDatePicker}
                  mode="date"
                  onConfirm={(date) => {
                    setEditTaskDueDate(date.toISOString());
                    setShowEditTaskDatePicker(false);
                  }}
                  onCancel={() => setShowEditTaskDatePicker(false)}
                />
              )}
              <TouchableOpacity
                style={[styles.modalSaveBtn, { marginTop: 16 }, !editTaskTitle.trim() && { opacity: 0.5 }]}
                onPress={saveEditTask}
                disabled={!editTaskTitle.trim()}
              >
                <Text style={styles.modalSaveBtnText}>Save Changes</Text>
              </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>

    </View >
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF8F2' },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 24, paddingBottom: 24 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingTop: 14 },
  greeting: { fontSize: 30, fontFamily: fonts.bold, color: colors.textPrimary, letterSpacing: -0.5 },
  subtitle: { fontSize: 14, color: colors.textSecondary, marginTop: 4, fontFamily: fonts.regular },
  avatarWrap: {
    width: 52,
    height: 52,
    borderRadius: 20,
    backgroundColor: 'white',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#F0E0D0',
  },
  avatar: { width: '100%', height: '100%' },
  sectionTitle: { fontSize: 22, fontFamily: fonts.bold, color: colors.textPrimary, letterSpacing: -0.3 },
  tutorialCard: {
    marginTop: 16,
    marginBottom: 2,
    padding: 16,
    borderRadius: 22,
    backgroundColor: '#FFF5ED',
    borderWidth: 2,
    borderColor: '#F0D2B6',
  },
  tutorialHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  tutorialEyebrow: {
    fontSize: 11,
    fontFamily: fonts.bold,
    color: colors.maroon,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  tutorialTitle: {
    marginTop: 4,
    fontSize: 18,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  tutorialSkip: {
    fontSize: 12,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
  },
  tutorialBody: {
    marginTop: 10,
    fontSize: 13,
    lineHeight: 20,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  tutorialFooter: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  tutorialStepLabel: {
    fontSize: 12,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
  },
  tutorialProgressRow: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 6,
  },
  tutorialProgressDot: {
    width: 16,
    height: 6,
    borderRadius: 999,
    backgroundColor: '#E8D8C8',
  },
  tutorialProgressDotActive: {
    backgroundColor: colors.maroon,
  },
  shortcuts: { marginTop: 10 },
  shortcutsContent: { paddingRight: 24, gap: 12, flexDirection: 'row', alignItems: 'center' },
  shortcutAdd: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.maroon, alignItems: 'center', justifyContent: 'center' },
  shortcut: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'white', paddingHorizontal: 20, paddingVertical: 14, borderRadius: 20, borderWidth: 2, borderColor: '#F0E0D0' },
  shortcutLabel: { fontSize: 14, fontFamily: fonts.medium, color: colors.textPrimary, maxWidth: 130 },
  shortcutOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#F5EDE5',
  },
  shortcutOptionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shortcutOptionLabel: { fontSize: 14, fontFamily: fonts.semiBold, color: colors.textPrimary },
  shortcutOptionSub: { fontSize: 11, fontFamily: fonts.regular, color: colors.textSecondary, marginTop: 1 },
  carouselHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 26, paddingHorizontal: 0 },
  classesHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  carouselHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  joinClassBtn: {
    height: 36,
    borderRadius: 14,
    backgroundColor: colors.maroon,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  joinClassBtnText: { fontSize: 11, fontFamily: fonts.bold, color: 'white' },
  counter: { fontSize: 12, color: colors.textTertiary, fontFamily: fonts.medium },
  carouselContent: { paddingRight: 24, gap: CARD_GAP, marginTop: 12 },
  classCard: {
    height: 404,
    borderRadius: 32,
    overflow: 'hidden',
    shadowOpacity: 0.3,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  addCard: { backgroundColor: 'white', borderWidth: 2, borderColor: '#F0E0D0', borderStyle: 'dashed' },
  addCardInner: { flex: 1, position: 'relative', alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 24 },
  tutorialTargetCard: {
    borderWidth: 3,
    borderColor: '#C0761E',
    shadowColor: '#C0761E',
    shadowOpacity: 0.28,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  tutorialTargetBadge: {
    position: 'absolute',
    top: 28,
    alignSelf: 'center',
    zIndex: 2,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.maroon,
  },
  tutorialTargetBadgeText: {
    fontSize: 11,
    fontFamily: fonts.bold,
    color: 'white',
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  addCardIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(115, 10, 10, 0.08)', alignItems: 'center', justifyContent: 'center' },
  addCardTitle: { fontSize: 17, fontFamily: fonts.semiBold, color: colors.textPrimary, textAlign: 'center', letterSpacing: -0.2 },
  classImage: { ...StyleSheet.absoluteFill },
  classOverlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.46)' },
  heartBtn: { position: 'absolute', top: 20, right: 20, width: 38, height: 38, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center', zIndex: 10 },
  trashBtn: { position: 'absolute', top: 20, left: 20, width: 38, height: 38, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center', zIndex: 10 },
  tutorialClassBadge: {
    position: 'absolute',
    top: 20,
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FFF8F2',
    zIndex: 12,
  },
  tutorialClassBadgeText: {
    fontSize: 11,
    fontFamily: fonts.bold,
    color: colors.maroon,
  },
  classFooter: { position: 'absolute', bottom: 0, left: 0, right: 0, padding: 24 },
  classBlock: { fontSize: 12, fontFamily: fonts.semiBold, color: 'rgba(255,255,255,0.8)', letterSpacing: 1.5 },
  classTitle: { fontSize: 28, fontFamily: fonts.bold, color: 'white', marginTop: 4, letterSpacing: -0.5 },
  classDesc: { fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: 6, fontFamily: fonts.regular },
  classMeta: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 12, flexWrap: 'wrap' },
  classMetaItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  classMetaText: { fontSize: 12, color: 'rgba(255,255,255,0.82)', fontFamily: fonts.medium },
  classHighlights: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
  classHighlightPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 30,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  classHighlightText: { fontSize: 10, fontFamily: fonts.bold, color: 'white' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 20 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#E8D8C8' },
  dotActive: { width: 28, backgroundColor: colors.maroon, borderRadius: 5 },
  statsCard: {
    flexDirection: 'row',
    marginTop: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingVertical: 18,
    shadowColor: '#3D0C11',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  statCol: {
    flex: 1,
    alignItems: 'center',
  },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(60,60,67,0.18)',
    marginVertical: 6,
  },
  statValue: {
    fontSize: 30,
    fontFamily: fonts.bold,
    color: '#121111',
    marginTop: 6,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: 'rgba(60,60,67,0.6)',
    marginTop: 2,
  },
  schoolBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingHorizontal: 16,
    minHeight: 60,
    shadowColor: '#3D0C11',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  schoolBannerIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#730A0A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  schoolBannerMiddle: {
    marginLeft: 12,
    flex: 1,
  },
  schoolBannerLabel: {
    fontSize: 12,
    fontFamily: fonts.regular,
    color: 'rgba(60,60,67,0.6)',
  },
  schoolBannerName: {
    fontSize: 17,
    fontFamily: fonts.semiBold,
    color: '#121111',
    marginTop: 1,
  },
  modalKeyboard: { flex: 1 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#FFF8F2', borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 22, paddingBottom: 34 },
  modalCardLarge: { flexShrink: 1, backgroundColor: '#FFF8F2', borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 22, paddingBottom: 38, maxHeight: '86%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { fontSize: 22, fontFamily: fonts.bold, color: colors.textPrimary, letterSpacing: -0.3 },
  modalScroll: { marginTop: 10, marginBottom: 16, flexShrink: 1 },
  modalLabel: { fontSize: 12, fontFamily: fonts.bold, color: colors.textSecondary, marginBottom: 6, marginTop: 8 },
  modalInput: { height: 52, borderRadius: 18, borderWidth: 2, borderColor: '#F0E0D0', backgroundColor: 'white', paddingHorizontal: 16, fontSize: 14, color: colors.textPrimary, fontFamily: fonts.medium },
  modalSaveBtn: { marginTop: 16, height: 54, borderRadius: 20, backgroundColor: colors.maroon, alignItems: 'center', justifyContent: 'center' },
  tutorialTargetButton: {
    borderWidth: 2,
    borderColor: '#F3D3A7',
    shadowColor: '#B45309',
    shadowOpacity: 0.24,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  modalSaveBtnText: { color: 'white', fontSize: 15, fontFamily: fonts.bold },
  joinHint: { marginTop: 8, fontSize: 12, color: colors.textSecondary, lineHeight: 18, fontFamily: fonts.regular },
  joinStatus: { marginTop: 8, fontSize: 12, fontFamily: fonts.bold, color: '#b91c1c' },
  createCodeErrorText: { marginTop: 10, fontSize: 13, fontFamily: fonts.medium, color: '#dc2626', textAlign: 'center' },
  duplicateBodyText: { fontSize: 14, fontFamily: fonts.regular, color: colors.textSecondary, lineHeight: 20, marginBottom: 14 },
  duplicateList: { gap: 8 },
  duplicateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'white',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#F0E0D0',
    paddingHorizontal: 16,
    paddingVertical: 14,
    minHeight: 48,
  },
  duplicateRowBlock: { fontSize: 15, fontFamily: fonts.semiBold, color: colors.textPrimary, flex: 1, marginRight: 12 },
  duplicateRowRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  duplicateRowCode: {
    fontSize: 13,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: colors.textSecondary,
  },
  duplicateSecondaryBtn: {
    marginTop: 14,
    height: 48,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.maroon,
    backgroundColor: `${colors.maroon}0D`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  duplicateSecondaryBtnText: { fontSize: 15, fontFamily: fonts.semiBold, color: colors.maroon },
  optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8, marginBottom: 4 },
  optionChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 14, backgroundColor: '#FFF5ED', borderWidth: 2, borderColor: '#F0E0D0' },
  optionChipActive: { backgroundColor: colors.maroon, borderColor: colors.maroon },
  optionChipText: { fontSize: 12, color: colors.textSecondary, fontFamily: fonts.semiBold },
  optionChipTextActive: { color: 'white' },
  pickChip: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 14, borderWidth: 2, borderColor: '#F0E0D0', backgroundColor: 'white' },
  pickChipActive: { borderColor: colors.maroon, backgroundColor: `${colors.maroon}12` },
  pickChipText: { fontSize: 12, color: colors.textSecondary, fontFamily: fonts.semiBold },
  pickChipTextActive: { color: colors.maroon },
  imagePickerBtn: {
    marginTop: 4,
    height: 46,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: `${colors.maroon}40`,
    backgroundColor: `${colors.maroon}10`,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  imagePickerBtnText: { fontSize: 13, color: colors.maroon, fontFamily: fonts.bold },
  newClassImagePreview: {
    marginTop: 8,
    width: '100%',
    height: 110,
    borderRadius: 18,
    backgroundColor: '#FFF5ED',
  },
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
  // === Schedule & Tasks ===
  blockCard: {
    width: 100,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: 'white',
    borderWidth: 2,
    borderColor: '#F0E0D0',
    alignItems: 'center',
  },
  blockLabel: { fontSize: 11, fontFamily: fonts.bold, color: colors.textTertiary, letterSpacing: 0.5 },
  blockClass: { fontSize: 13, fontFamily: fonts.semiBold, color: colors.textPrimary, marginTop: 4, textAlign: 'center' },
  schedSubTitle: { fontSize: 16, fontFamily: fonts.bold, color: colors.textPrimary },
  addTaskBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.maroon,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
  },
  addTaskBtnText: { color: 'white', fontSize: 12, fontFamily: fonts.bold },
  emptyTasks: {
    marginTop: 14,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 24,
    backgroundColor: 'white',
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#F0E0D0',
  },
  emptyTasksText: { fontSize: 13, color: colors.textTertiary, fontFamily: fonts.medium, textAlign: 'center' },

  // Block Manager Modal
  blockModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  blockModalContent: {
    backgroundColor: 'white',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 24,
    paddingBottom: 40,
    minHeight: 200,
  },
  blockModalHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E0D0C8',
    alignSelf: 'center',
    marginBottom: 16,
  },
  blockModalTitle: {
    fontSize: 20,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
  },
  blockModalSub: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textTertiary,
    marginTop: 2,
    marginBottom: 16,
  },
  blockModalClassRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F5F0EB',
  },
  blockModalClassDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  blockModalClassName: {
    fontSize: 15,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
  },
  blockModalClassTeacher: {
    fontSize: 12,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginTop: 1,
  },
  blockMoveBtn: {
    width: 30,
    height: 30,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#E8E0D8',
    backgroundColor: '#FAFAF8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockMoveBtnActive: {
    borderColor: colors.maroon,
    backgroundColor: `${colors.maroon}12`,
  },
  blockMoveBtnText: {
    fontSize: 12,
    fontFamily: fonts.bold,
    color: colors.textTertiary,
  },
  blockMoveBtnTextActive: {
    color: colors.maroon,
  },
  blockMoveConfirm: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: colors.maroon,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockModalAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 20,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: `${colors.maroon}25`,
    backgroundColor: `${colors.maroon}06`,
  },
  blockModalAddBtnText: {
    fontSize: 14,
    fontFamily: fonts.semiBold,
    color: colors.maroon,
  },
  apUnitsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
    marginBottom: 4,
    padding: 14,
    borderRadius: 16,
    backgroundColor: '#FFF5ED',
    borderWidth: 1.5,
    borderColor: '#F0E0D0',
  },
  apUnitsToggleTitle: {
    fontSize: 14,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
  },
  apUnitsToggleSub: {
    fontSize: 11,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginTop: 2,
  },
  apUnitsToggleBtn: {
    width: 48,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#D9D0C8',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  apUnitsToggleBtnActive: {
    backgroundColor: colors.maroon,
  },
  apUnitsToggleDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'white',
  },
  apUnitsToggleDotActive: {
    alignSelf: 'flex-end',
  },
  taskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'white',
    padding: 14,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#F0E0D0',
  },
  taskRowDone: { opacity: 0.55 },
  doneDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
    marginBottom: 2,
    paddingHorizontal: 2,
  },
  doneDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.warmBorder,
  },
  doneDividerText: {
    fontSize: 11,
    fontFamily: fonts.bold,
    color: colors.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  undoSnackbarWrap: {
    position: 'absolute',
    bottom: 106,
    left: 20,
    right: 20,
    zIndex: 1001,
  },
  undoSnackbar: {
    backgroundColor: '#121111',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  undoSnackbarText: {
    color: colors.cream,
    fontSize: 14,
    fontFamily: fonts.medium,
  },
  undoSnackbarBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: 'rgba(254, 245, 236, 0.14)',
  },
  undoSnackbarBtnText: {
    color: colors.cream,
    fontSize: 13,
    fontFamily: fonts.bold,
  },
  taskCheck: { width: 28 },
  taskTitle: { fontSize: 14, fontFamily: fonts.semiBold, color: colors.textPrimary },
  taskTitleDone: { textDecorationLine: 'line-through', color: colors.textTertiary },
  taskClassPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  taskClassPillText: { fontSize: 10, fontFamily: fonts.bold },
  taskDate: { fontSize: 10, color: colors.textTertiary, fontFamily: fonts.medium },
  addTaskRow: {
    marginTop: 10,
    backgroundColor: 'white',
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    padding: 14,
  },
  addTaskInput: { height: 44, borderRadius: 14, borderWidth: 2, borderColor: '#F0E0D0', paddingHorizontal: 14, fontSize: 14, fontFamily: fonts.medium, color: colors.textPrimary },
  taskClassChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12, borderWidth: 2, borderColor: '#F0E0D0', backgroundColor: '#FFF5ED' },
  taskClassChipActive: { borderColor: colors.maroon, backgroundColor: `${colors.maroon}12` },
  taskClassChipText: { fontSize: 11, fontFamily: fonts.semiBold, color: colors.textSecondary },
  taskClassChipTextActive: { color: colors.maroon },
  cancelTaskBtn: { flex: 1, height: 42, borderRadius: 14, backgroundColor: '#FFF5ED', alignItems: 'center', justifyContent: 'center' },
  cancelTaskBtnText: { fontSize: 13, fontFamily: fonts.bold, color: colors.textSecondary },
  saveTaskBtn: { flex: 1, height: 42, borderRadius: 14, backgroundColor: colors.maroon, alignItems: 'center', justifyContent: 'center' },
  saveTaskBtnText: { fontSize: 13, fontFamily: fonts.bold, color: 'white' },
  dueDatePill: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, backgroundColor: '#fef3c7' },
  dueDateText: { fontSize: 10, fontFamily: fonts.bold, color: '#b45309' },
  dueDatePickerBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: '#FFF5ED', borderWidth: 2, borderColor: '#F0E0D0' },
  dueDatePickerText: { fontSize: 12, fontFamily: fonts.medium, color: colors.textTertiary },
});
