import React, { useState } from 'react';
import {
  TouchableOpacity,
  Text,
  Image,
  StyleSheet,
  ActivityIndicator,
  StyleProp,
  ViewStyle,
  TextStyle,
  Platform,
} from 'react-native';
import { signInWithGoogle } from '../lib/googleAuth';
import { fonts } from '../theme';

interface Props {
  onSuccess?: () => void;
  onCancel?: () => void;
  onError?: (error: any) => void;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  variant?: 'light' | 'dark';
  disabled?: boolean;
  onBeforeSignIn?: () => boolean;
}

export function GoogleSignInButton({
  onSuccess,
  onCancel,
  onError,
  style,
  textStyle,
  variant = 'light',
  disabled,
  onBeforeSignIn,
}: Props) {
  const [loading, setLoading] = useState(false);

  const handlePress = async () => {
    if (loading || disabled) return;
    if (onBeforeSignIn && !onBeforeSignIn()) return;
    setLoading(true);
    try {
      const res = await signInWithGoogle();
      if (res.status === 'success') {
        onSuccess?.();
      } else if (res.status === 'cancelled') {
        onCancel?.();
      } else {
        onError?.(new Error(res.message || 'Could not complete Google sign-in.'));
      }
    } catch (e: any) {
      onError?.(e);
    } finally {
      setLoading(false);
    }
  };

  const isDark = variant === 'dark';

  return (
    <TouchableOpacity
      style={[
        styles.button,
        isDark && styles.buttonDark,
        style,
        (disabled || loading) && styles.disabled,
      ]}
      onPress={handlePress}
      activeOpacity={0.85}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      accessibilityState={{ disabled: disabled || loading }}
    >
      {loading ? (
        <ActivityIndicator size="small" color={isDark ? '#fffaf5' : '#1F2937'} />
      ) : (
        <>
          <Image
            source={require('../../assets/google-g.png')}
            style={styles.logo}
            resizeMode="contain"
          />
          <Text style={[styles.text, isDark && styles.textDark, textStyle]}>Continue with Google</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    width: '100%',
    height: 52,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#E5E7EB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOpacity: 0.04,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
      },
      android: {
        elevation: 1,
      },
    }),
  },
  buttonDark: {
    backgroundColor: '#1D1B1B',
    borderColor: 'rgba(255, 250, 245, 0.2)',
    borderWidth: 1,
  },
  logo: {
    width: 20,
    height: 20,
  },
  text: {
    fontSize: 15,
    fontFamily: fonts.semiBold,
    color: '#1F2937',
    letterSpacing: -0.2,
  },
  textDark: {
    color: '#fffaf5',
  },
  disabled: {
    opacity: 0.7,
  },
});
