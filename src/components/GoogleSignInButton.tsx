import React, { useState } from 'react';
import {
  TouchableOpacity,
  Text,
  Image,
  StyleSheet,
  ActivityIndicator,
  StyleProp,
  ViewStyle,
  Platform,
} from 'react-native';
import { signInWithGoogle } from '../lib/googleAuth';
import { fonts } from '../theme';

interface Props {
  onSuccess?: () => void;
  onError?: (error: any) => void;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  onBeforeSignIn?: () => boolean;
}

export function GoogleSignInButton({ onSuccess, onError, style, disabled, onBeforeSignIn }: Props) {
  const [loading, setLoading] = useState(false);

  const handlePress = async () => {
    if (loading || disabled) return;
    if (onBeforeSignIn && !onBeforeSignIn()) return;
    setLoading(true);
    try {
      await signInWithGoogle();
      onSuccess?.();
    } catch (e: any) {
      onError?.(e);
    } finally {
      setLoading(false);
    }
  };

  return (
    <TouchableOpacity
      style={[styles.button, style, (disabled || loading) && styles.disabled]}
      onPress={handlePress}
      activeOpacity={0.85}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      accessibilityState={{ disabled: disabled || loading }}
    >
      {loading ? (
        <ActivityIndicator size="small" color="#1F2937" />
      ) : (
        <>
          <Image
            source={require('../../assets/google-g.png')}
            style={styles.logo}
            resizeMode="contain"
          />
          <Text style={styles.text}>Continue with Google</Text>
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
  disabled: {
    opacity: 0.7,
  },
});
