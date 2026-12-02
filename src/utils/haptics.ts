import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

const isIOS = Platform.OS === 'ios';

export function tap(style: 'light' | 'medium' = 'light') {
  if (!isIOS) return;
  try {
    const impactStyle =
      style === 'medium'
        ? Haptics.ImpactFeedbackStyle.Medium
        : Haptics.ImpactFeedbackStyle.Light;
    Haptics.impactAsync(impactStyle).catch(() => {});
  } catch {}
}

export function select() {
  if (!isIOS) return;
  try {
    Haptics.selectionAsync().catch(() => {});
  } catch {}
}

export function success() {
  if (!isIOS) return;
  try {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  } catch {}
}

export function warning() {
  if (!isIOS) return;
  try {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  } catch {}
}

export function error() {
  if (!isIOS) return;
  try {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
  } catch {}
}
