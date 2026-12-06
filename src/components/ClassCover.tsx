import React, { useState } from 'react';
import { Image, StyleSheet, View, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { Ionicons } from '@expo/vector-icons';
import {
  CLASS_COVER_META,
  getClassCoverFamily,
  isCustomClassPhoto,
  parseClassCoverFamily,
} from '../data/classImages';

interface Props {
  image?: string | null;
  title: string;
  style?: StyleProp<ViewStyle & ImageStyle>;
  iconSize?: 'small' | 'large';
}

const COVER_SYMBOL_COLOR = '#fffaf5';

/**
 * Renders either a user-uploaded custom class photo or a subject-family
 * colored cover with a top-to-bottom lighten gradient and two SF Symbols.
 */
export function ClassCover({ image, title, style, iconSize = 'large' }: Props) {
  const flatStyle = StyleSheet.flatten(style);
  const explicitHeight = typeof flatStyle?.height === 'number' ? flatStyle.height : undefined;
  const [measuredHeight, setMeasuredHeight] = useState<number>(
    explicitHeight ?? (iconSize === 'large' ? 320 : 140)
  );

  if (isCustomClassPhoto(image)) {
    return (
      <Image
        source={{ uri: image!.trim() }}
        style={style}
        resizeMode="cover"
        accessible={false}
      />
    );
  }

  const family = parseClassCoverFamily(image) ?? getClassCoverFamily(title);
  const meta = CLASS_COVER_META[family];
  const height = explicitHeight ?? measuredHeight;

  const largeSymbolSize = Math.max(80, Math.round(height * 1.15));
  const largeRight = -Math.round(height * 0.15);
  const largeTop = -Math.round(height * 0.08);

  const smallSymbolSize =
    iconSize === 'large'
      ? 46
      : Math.max(24, Math.min(46, Math.round(height * 0.26)));
  const smallInset =
    iconSize === 'large' || height >= 240
      ? 18
      : Math.max(10, Math.round(height * 0.12));

  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onLayout={(event) => {
        const nextHeight = event.nativeEvent.layout.height;
        if (nextHeight > 0 && Math.abs(nextHeight - measuredHeight) > 1) {
          setMeasuredHeight(nextHeight);
        }
      }}
      style={[
        styles.container,
        style,
        { backgroundColor: meta.color },
      ]}
    >
      <LinearGradient
        colors={['rgba(255,255,255,0.14)', 'rgba(255,255,255,0)']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      <View
        pointerEvents="none"
        style={[
          styles.largeSymbolWrap,
          {
            right: largeRight,
            top: largeTop,
            width: largeSymbolSize,
            height: largeSymbolSize,
          },
        ]}
      >
        <SymbolView
          name={meta.symbol}
          size={largeSymbolSize}
          tintColor={COVER_SYMBOL_COLOR}
          fallback={
            <Ionicons
              name={meta.fallbackIcon}
              size={largeSymbolSize}
              color={COVER_SYMBOL_COLOR}
            />
          }
        />
      </View>

      <View
        pointerEvents="none"
        style={[
          styles.smallSymbolWrap,
          {
            left: smallInset,
            bottom: smallInset,
          },
        ]}
      >
        <SymbolView
          name={meta.symbol}
          size={smallSymbolSize}
          tintColor={COVER_SYMBOL_COLOR}
          fallback={
            <Ionicons
              name={meta.fallbackIcon}
              size={smallSymbolSize}
              color={COVER_SYMBOL_COLOR}
            />
          }
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
  },
  largeSymbolWrap: {
    position: 'absolute',
    opacity: 0.16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallSymbolWrap: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
