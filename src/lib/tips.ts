import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const CITADEL_TIPS_SEEN_KEY = 'citadel_tips_seen';
export const CITADEL_TIPS_MIGRATED_KEY = 'citadel_tips_migrated';

export type TipId =
  | 'add_class'
  | 'open_class'
  | 'class_hub'
  | 'files_workspace'
  | 'smart_scan'
  | 'friends_discover';

export const ALL_TIP_IDS: TipId[] = [
  'add_class',
  'open_class',
  'class_hub',
  'files_workspace',
  'smart_scan',
  'friends_discover',
];

let tipsMigrationCompleted = false;
const migrationListeners = new Set<() => void>();

function notifyMigrationCompleted() {
  tipsMigrationCompleted = true;
  migrationListeners.forEach((cb) => cb());
}

export function isTipsMigrationCompleted(): boolean {
  return tipsMigrationCompleted;
}

export async function loadSeenTips(): Promise<TipId[]> {
  try {
    const raw = await AsyncStorage.getItem(CITADEL_TIPS_SEEN_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is TipId => typeof item === 'string');
  } catch {
    return [];
  }
}

export async function markTipSeenInStorage(id: TipId): Promise<TipId[]> {
  const current = await loadSeenTips();
  if (current.includes(id)) return current;
  const next = [...current, id];
  try {
    await AsyncStorage.setItem(CITADEL_TIPS_SEEN_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export async function clearSeenTips(): Promise<void> {
  try {
    await AsyncStorage.removeItem(CITADEL_TIPS_SEEN_KEY);
  } catch {}
}

/**
 * One-time per-install migration so existing users who completed the old
 * 7-step Home tutorial or already have classes don't see the new contextual tips.
 */
export async function migrateTipsForExistingUsers(options?: {
  userId?: string | null;
  hasClasses?: boolean;
}): Promise<TipId[]> {
  try {
    const alreadyMigrated = await AsyncStorage.getItem(CITADEL_TIPS_MIGRATED_KEY);
    if (alreadyMigrated === '1') {
      const seen = await loadSeenTips();
      notifyMigrationCompleted();
      return seen;
    }

    const existingSeen = await loadSeenTips();

    let hasOldCompletionFlag = false;
    if (options?.userId) {
      const oldVal = await AsyncStorage.getItem(`tutorial_seen_${options.userId}`);
      hasOldCompletionFlag = Boolean(oldVal);
    } else {
      const keys = await AsyncStorage.getAllKeys();
      for (const key of keys) {
        if (key.startsWith('tutorial_seen_')) {
          const val = await AsyncStorage.getItem(key);
          if (val) {
            hasOldCompletionFlag = true;
            break;
          }
        }
      }
    }

    let nextSeen = existingSeen;
    if (hasOldCompletionFlag || options?.hasClasses) {
      nextSeen = Array.from(new Set<TipId>([...existingSeen, ...ALL_TIP_IDS]));
      await AsyncStorage.setItem(CITADEL_TIPS_SEEN_KEY, JSON.stringify(nextSeen));
    }

    await AsyncStorage.setItem(CITADEL_TIPS_MIGRATED_KEY, '1');
    notifyMigrationCompleted();
    return nextSeen;
  } catch {
    const seen = await loadSeenTips();
    notifyMigrationCompleted();
    return seen;
  }
}

/**
 * Manages a one-time contextual tip bubble for a screen/area.
 * Persists seen state in AsyncStorage (`citadel_tips_seen`) on view and dismiss.
 * Waits until both tipsLoaded and the one-time user migration finish before showing.
 */
export function useOneTimeTip(
  tipId: TipId,
  seenTips: TipId[],
  tipsLoaded: boolean,
  tipsResetVersion: number,
  onMarkTipSeen: (id: TipId) => void,
  enabled = true
): [boolean, () => void] {
  const [visible, setVisible] = useState(false);
  const [migrated, setMigrated] = useState(tipsMigrationCompleted);
  const shownForVersionRef = useRef(-1);
  const pendingSeenRef = useRef(false);
  const onMarkTipSeenRef = useRef(onMarkTipSeen);
  onMarkTipSeenRef.current = onMarkTipSeen;

  useEffect(() => {
    if (tipsMigrationCompleted) {
      setMigrated(true);
      return;
    }
    let mounted = true;
    const onDone = () => {
      if (mounted) setMigrated(true);
    };
    migrationListeners.add(onDone);
    AsyncStorage.getItem(CITADEL_TIPS_MIGRATED_KEY)
      .then((val) => {
        if (mounted && val === '1') {
          tipsMigrationCompleted = true;
          setMigrated(true);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
      migrationListeners.delete(onDone);
    };
  }, []);

  useEffect(() => {
    if (!tipsLoaded || !migrated || !enabled) {
      if (!enabled) setVisible(false);
      return;
    }
    if (shownForVersionRef.current === tipsResetVersion) return;
    shownForVersionRef.current = tipsResetVersion;

    if (!seenTips.includes(tipId)) {
      pendingSeenRef.current = true;
      setVisible(true);
      markTipSeenInStorage(tipId);
    } else {
      pendingSeenRef.current = false;
      setVisible(false);
    }
  }, [tipId, seenTips, tipsLoaded, migrated, tipsResetVersion, enabled]);

  useEffect(() => {
    return () => {
      if (pendingSeenRef.current) {
        pendingSeenRef.current = false;
        onMarkTipSeenRef.current(tipId);
      }
    };
  }, [tipId]);

  const dismiss = useCallback(() => {
    pendingSeenRef.current = false;
    setVisible(false);
    onMarkTipSeenRef.current(tipId);
  }, [tipId]);

  return [visible, dismiss];
}
