import React, { useEffect, useState } from 'react';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Platform, StyleProp, ViewStyle } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';

interface Props {
  onSuccess?: () => void;
  onCancel?: () => void;
  onError?: (error: any) => void;
  style?: StyleProp<ViewStyle>;
  onBeforeSignIn?: () => boolean;
  buttonStyle?: 'black' | 'white';
  cornerRadius?: number;
  height?: number;
}

export function AppleSignInButton({
  onSuccess,
  onCancel,
  onError,
  style,
  onBeforeSignIn,
  buttonStyle = 'black',
  cornerRadius = 16,
  height = 52,
}: Props = {}) {
  const [isAvailable, setIsAvailable] = useState(Platform.OS === 'ios');

  useEffect(() => {
    if (Platform.OS === 'ios') {
      AppleAuthentication.isAvailableAsync().then(setIsAvailable).catch(() => setIsAvailable(false));
    }
  }, []);

  if (Platform.OS !== 'ios' || !isAvailable) return null;

  return (
    <AppleAuthentication.AppleAuthenticationButton
      buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
      buttonStyle={
        buttonStyle === 'white'
          ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
          : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
      }
      cornerRadius={cornerRadius}
      style={[{ width: '100%', height }, style]}
      accessibilityLabel="Continue with Apple"
      accessibilityRole="button"
      onPress={async () => {
        if (onBeforeSignIn && !onBeforeSignIn()) return;
        try {
          const credential = await AppleAuthentication.signInAsync({
            requestedScopes: [
              AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
              AppleAuthentication.AppleAuthenticationScope.EMAIL,
            ],
          });
          if (!credential.identityToken) throw new Error('No identity token');

          const { data, error } = await supabase.auth.signInWithIdToken({
            provider: 'apple',
            token: credential.identityToken,
          });
          if (error) throw error;

          const email = data?.session?.user?.email || data?.user?.email;
          if (!email || !email.trim()) {
            await supabase.auth.signOut().catch(() => {});
            throw new Error('Apple did not provide an email address for this account.');
          }

          // Apple only sends the name the FIRST time, so save it now
          const name = [credential.fullName?.givenName, credential.fullName?.familyName]
            .filter(Boolean).join(' ');
          if (name) {
            await AsyncStorage.setItem('citadel_apple_name', name).catch(() => {});
            await supabase.auth.updateUser({ data: { full_name: name, display_name: name } });
          }

          onSuccess?.();
        } catch (e: any) {
          if (e?.code === 'ERR_REQUEST_CANCELED' || e?.code === 'ERR_CANCELED') {
            onCancel?.();
            return;
          }
          console.error(e);
          onError?.(e);
        }
      }}
    />
  );
}
