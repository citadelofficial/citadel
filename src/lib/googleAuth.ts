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

export type GoogleSignInResult =
  | { status: 'success' }
  | { status: 'cancelled' }
  | { status: 'failed'; message: string };

export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (!GoogleSignin) {
    Alert.alert(
      'Google Sign-In Unavailable',
      'Google Sign-In is currently unavailable. Please continue with Apple or your email.'
    );
    return {
      status: 'failed',
      message: 'Google Sign-In is currently unavailable. Please continue with Apple or your email.',
    };
  }

  try {
    await GoogleSignin.hasPlayServices();
    const res = await GoogleSignin.signIn();
    if (res?.type === 'cancelled') {
      return { status: 'cancelled' };
    }

    const idToken = res.data?.idToken || (res as any)?.idToken;
    if (!idToken) {
      return { status: 'failed', message: 'No ID token from Google' };
    }

    const { data, error } = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token: idToken,
    });
    if (error) {
      return { status: 'failed', message: error.message || 'Could not complete Google sign-in.' };
    }

    const email = data?.session?.user?.email || data?.user?.email;
    if (!email || !email.trim()) {
      await supabase.auth.signOut().catch(() => {});
      return {
        status: 'failed',
        message: 'Google did not provide an email address for this account.',
      };
    }

    return { status: 'success' };
  } catch (e: any) {
    console.log('Google sign-in error', e);
    // Return cancelled for user cancellations and duplicate in-progress triggers
    if (
      (statusCodes &&
        (e?.code === statusCodes.SIGN_IN_CANCELLED || e?.code === statusCodes.IN_PROGRESS)) ||
      e?.code === 'SIGN_IN_CANCELLED' ||
      e?.code === 'IN_PROGRESS' ||
      e?.code === '12501' ||
      e?.code === -5
    ) {
      return { status: 'cancelled' };
    }
    const msg = e?.message || 'Could not complete Google sign-in.';
    Alert.alert('Google Sign-In', msg);
    return { status: 'failed', message: msg };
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
