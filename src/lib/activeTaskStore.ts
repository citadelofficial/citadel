import { useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';
import { BottomTabBarHeightContext } from 'react-native-bottom-tabs';

export type ActiveTaskType = 'merge' | 'autosort' | 'quiz';

export interface ActiveTask {
  type: ActiveTaskType;
  title: string;
  subtitle: string;
  progress: number; // 0 to 1
  onPress?: () => void;
}

let currentTask: ActiveTask | null = null;
const listeners = new Set<() => void>();

const clampProgress = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
};

const emit = () => {
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = () => currentTask;

export function getActiveTask(): ActiveTask | null {
  return currentTask;
}

export function setActiveTask(task: ActiveTask | null): void {
  currentTask = task
    ? { ...task, progress: clampProgress(task.progress) }
    : null;
  emit();
}

export function updateActiveTask(patch: Partial<ActiveTask>): void {
  if (!currentTask) return;
  currentTask = {
    ...currentTask,
    ...patch,
    progress:
      patch.progress !== undefined
        ? clampProgress(patch.progress)
        : currentTask.progress,
  };
  emit();
}

export function clearActiveTask(): void {
  if (currentTask === null) return;
  currentTask = null;
  emit();
}

export function useActiveTask(): ActiveTask | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useReduceTransparency(): boolean {
  const [reduceTransparency, setReduceTransparency] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceTransparencyEnabled()
      .then((enabled) => {
        if (mounted) setReduceTransparency(enabled);
      })
      .catch(() => {});

    const sub = AccessibilityInfo.addEventListener(
      'reduceTransparencyChanged',
      (enabled) => {
        setReduceTransparency(enabled);
      }
    );

    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  return reduceTransparency;
}

export function useTabBottomPadding() {
  const tabBarHeight = useContext(BottomTabBarHeightContext) ?? 0;
  const activeTask = useActiveTask();
  const extraTaskHeight = activeTask ? 56 : 0;
  const bottomPadding = tabBarHeight + 24 + extraTaskHeight;
  return {
    tabBarHeight,
    bottomPadding,
    scrollIndicatorInsets: { bottom: bottomPadding },
  };
}
