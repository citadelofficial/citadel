import { Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

export const AVATAR_COLORS = [
  '#E9C8A6',
  '#B9D3C2',
  '#BFCBE6',
  '#E6C1D6',
  '#F1DD9B',
  '#D9D4CE',
] as const;

export const DEFAULT_AVATAR_COLOR = AVATAR_COLORS[0];

/**
 * Derive graduation year or label ("2027".."2031", "College", "Other") from grade string.
 * School year flips on August 1 (month >= 7 in 0-indexed JS Date).
 * Returns null when no grade is selected so the card renders its placeholder bar.
 */
export function deriveClassOf(grade: string, now: Date = new Date()): string | null {
  const trimmed = (grade || '').trim();
  if (!trimmed) return null;

  const match = trimmed.match(/^(\d+)/);
  if (match) {
    const gradeNumber = parseInt(match[1], 10);
    const schoolYearEnd = now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear();
    return String(schoolYearEnd + (12 - gradeNumber));
  }

  if (trimmed === 'College' || trimmed === 'Other') return trimmed;
  if (trimmed.toLowerCase().includes('college')) return 'College';
  return 'Other';
}

/**
 * Extract 1-2 uppercase initials from a display name.
 */
export function getNameInitials(name: string): string {
  const parts = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

/**
 * Return dark maroon ink for bright pastel swatches and cream ink for darker fills.
 */
export function getContrastInkForAvatar(hexColor: string): string {
  const clean = (hexColor || '').replace('#', '');
  if (clean.length !== 6) return '#730A0A';
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.45 ? '#730A0A' : '#fffaf5';
}

export type PickAvatarResult =
  | { status: 'ok'; uri: string }
  | { status: 'denied'; source: 'camera' | 'library' }
  | { status: 'canceled' }
  | { status: 'error' };

export async function pickAvatarFromLibraryResult(): Promise<PickAvatarResult> {
  try {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      return { status: 'denied', source: 'library' };
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (!result.canceled && result.assets[0]?.uri) {
      return { status: 'ok', uri: result.assets[0].uri };
    }
    return { status: 'canceled' };
  } catch {
    return { status: 'error' };
  }
}

export async function takeAvatarPhotoResult(): Promise<PickAvatarResult> {
  try {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      return { status: 'denied', source: 'camera' };
    }
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
      cameraType: ImagePicker.CameraType.front,
    });
    if (!result.canceled && result.assets[0]?.uri) {
      return { status: 'ok', uri: result.assets[0].uri };
    }
    return { status: 'canceled' };
  } catch {
    return { status: 'error' };
  }
}

export async function pickAvatarFromLibrary(): Promise<string | null> {
  const res = await pickAvatarFromLibraryResult();
  if (res.status === 'ok') return res.uri;
  if (res.status === 'denied') {
    Alert.alert('Permission Needed', 'Please allow photo library access in Settings.');
  }
  return null;
}

export async function takeAvatarPhoto(): Promise<string | null> {
  const res = await takeAvatarPhotoResult();
  if (res.status === 'ok') return res.uri;
  if (res.status === 'denied') {
    Alert.alert('Permission Needed', 'Please allow camera access in Settings.');
  }
  return null;
}
