import React, { useState } from 'react';
import { Image, StyleSheet, View, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { Ionicons } from '@expo/vector-icons';
import {
  getCourseCoverMeta,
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
 * colored cover with a top-to-bottom lighten gradient and one course-specific SF Symbol.
 */
export function ClassCover({ image, title, style, iconSize = 'large' }: Props) {
  const flatStyle = StyleSheet.flatten(style);
  const explicitWidth = typeof flatStyle?.width === 'number' ? flatStyle.width : undefined;
  const explicitHeight = typeof flatStyle?.height === 'number' ? flatStyle.height : undefined;
  const [measured, setMeasured] = useState<{ width: number; height: number }>({
    width: explicitWidth ?? 320,
    height: explicitHeight ?? (iconSize === 'large' ? 320 : 140),
  });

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

  const overrideFamily = parseClassCoverFamily(image);
  const meta = getCourseCoverMeta(title, overrideFamily);
  const width = explicitWidth ?? measured.width;
  const height = explicitHeight ?? measured.height;
  const shorterSide = Math.min(width, height);

  const symbolSize = Math.max(40, Math.round(shorterSide * 0.62));
  const symbolTop = Math.round(height * 0.10);
  const symbolRight = -Math.round(width * 0.08);

  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onLayout={(event) => {
        const nextWidth = event.nativeEvent.layout.width;
        const nextHeight = event.nativeEvent.layout.height;
        if (
          nextWidth > 0 &&
          nextHeight > 0 &&
          (Math.abs(nextWidth - measured.width) > 1 ||
            Math.abs(nextHeight - measured.height) > 1)
        ) {
          setMeasured({ width: nextWidth, height: nextHeight });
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
          styles.symbolWrap,
          {
            top: symbolTop,
            right: symbolRight,
            width: symbolSize,
            height: symbolSize,
          },
        ]}
      >
        <SymbolView
          name={meta.symbol}
          size={symbolSize}
          weight="regular"
          tintColor={COVER_SYMBOL_COLOR}
          fallback={
            <Ionicons
              name={meta.fallbackIcon}
              size={symbolSize}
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
  symbolWrap: {
    position: 'absolute',
    opacity: 0.18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
