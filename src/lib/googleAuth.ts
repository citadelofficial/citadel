import { Alert } from 'react-native';
import { supabase } from './supabase';

let GoogleSignin: any = null;
let statusCodes: any = null;

try {
  // Safe load so missing TurboModule in Expo Go does not crash app on launch
  const googleSigninModule = require('@react-native-google-signin/google-signin');
  GoogleSignin = googleSigninModule.GoogleSignin;
  statusCodes = googleSigninModule.statusCodes;

  if (GoogleSignin) {
    const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
    const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;

    if (!iosClientId) {
      console.error(
        'Google Sign-In: EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is not set. ' +
        'Google Sign-In will not work until this environment variable is configured.'
      );
      GoogleSignin = null; // Disable Google Sign-In if credentials are missing
    } else {
      GoogleSignin.configure({
        iosClientId,
        ...(webClientId ? { webClientId } : {}),
      });
    }
  }
} catch (e) {
  console.log('Google Sign-In native module not available (e.g. Expo Go). Requires an EAS or development build.');
}

export function isGoogleSignInSupported(): boolean {
  return !!GoogleSignin;
}

export async function signInWithGoogle() {
  if (!GoogleSignin) {
    Alert.alert(
      'Google Sign-In Unavailable',
      'Google Sign-In is currently unavailable. Please continue with Apple or your email.'
    );
    return;
  }

  try {
    await GoogleSignin.hasPlayServices();
    const res = await GoogleSignin.signIn();
    if (res?.type === 'cancelled') {
      return;
    }

    const idToken = res.data?.idToken || (res as any)?.idToken;
    if (!idToken) throw new Error('No ID token from Google');

    const { error } = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token: idToken,
    });
    if (error) throw error;
  } catch (e: any) {
    console.log('Google sign-in error', e);
    // Ignore user cancellations and duplicate in-progress triggers
    if (
      (statusCodes &&
        (e?.code === statusCodes.SIGN_IN_CANCELLED || e?.code === statusCodes.IN_PROGRESS)) ||
      e?.code === 'SIGN_IN_CANCELLED' ||
      e?.code === 'IN_PROGRESS' ||
      e?.code === '12501' ||
      e?.code === -5
    ) {
      return;
    }
    Alert.alert('Google Sign-In', e?.message || 'Could not complete Google sign-in.');
  }
}

export async function signOutFromGoogle() {
  try {
    if (GoogleSignin) {
      await GoogleSignin.signOut();
    }
  } catch (e) {
    // Ignore error if user wasn't signed in with Google
  }
}
