import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { ONBOARDING_DARK, OnboardingPrimaryButton } from './OnboardingChrome';
import { fonts } from '../theme';

interface DemoCard {
  id: string;
  title: string;
  subtitle: string;
  color: string;
  symbol: string;
  height: 230 | 250;
  dots: [string, string, string];
}

const COLUMN_ONE_CARDS: DemoCard[] = [
  {
    id: 'apush',
    title: 'AP US History',
    subtitle: 'Mr. Brooks · Block 4',
    color: '#8A6224',
    symbol: 'flag.fill',
    height: 230,
    dots: ['#E9C8A6', '#F1DD9B', '#D9B684'],
  },
  {
    id: 'apphysics1',
    title: 'AP Physics 1',
    subtitle: 'Dr. Okafor · Block 1',
    color: '#3F5E4B',
    symbol: 'atom',
    height: 250,
    dots: ['#B9D3C2', '#D8EAE0', '#9FC4AC'],
  },
  {
    id: 'apart',
    title: 'AP Art & Design',
    subtitle: 'Mr. Nguyen · Block 7',
    color: '#A65A40',
    symbol: 'paintpalette.fill',
    height: 230,
    dots: ['#E6C1D6', '#F1C6B7', '#D99E8B'],
  },
  {
    id: 'appsych',
    title: 'AP Psychology',
    subtitle: 'Ms. Reed · Block 2',
    color: '#5A4632',
    symbol: 'brain.head.profile',
    height: 250,
    dots: ['#E9C8A6', '#D9C5B2', '#BFA58C'],
  },
];

const COLUMN_TWO_CARDS: DemoCard[] = [
  {
    id: 'apcalcbc',
    title: 'AP Calculus BC',
    subtitle: 'Mr. Bennett · Block 2',
    color: '#2E4560',
    symbol: 'sum',
    height: 250,
    dots: ['#BFCBE6', '#D7E0F2', '#9DB2D9'],
  },
  {
    id: 'aplang',
    title: 'AP English Lang',
    subtitle: 'Mrs. Alvarez · Block 3',
    color: '#730A0A',
    symbol: 'quote.opening',
    height: 230,
    dots: ['#F2B8B5', '#E9C8A6', '#D67B7B'],
  },
  {
    id: 'apcsa',
    title: 'AP Comp Sci A',
    subtitle: 'Ms. Patel · Block 6',
    color: '#2A2828',
    symbol: 'chevron.left.forwardslash.chevron.right',
    height: 250,
    dots: ['#9E9A95', '#D9D4CE', '#706C68'],
  },
  {
    id: 'chemh',
    title: 'Chemistry Honors',
    subtitle: 'Mr. Shah · Block 3',
    color: '#34506B',
    symbol: 'flask.fill',
    height: 230,
    dots: ['#BFCBE6', '#B9D3C2', '#97B4CF'],
  },
];

const COLUMN_THREE_CARDS: DemoCard[] = [
  {
    id: 'spanish4',
    title: 'Spanish 4',
    subtitle: 'Sra. Morales · Block 5',
    color: '#4A2A45',
    symbol: 'text.bubble.fill',
    height: 230,
    dots: ['#E6C1D6', '#D2A6CC', '#B482AE'],
  },
  {
    id: 'apworld',
    title: 'AP World History',
    subtitle: 'Mr. Diaz · Block 6',
    color: '#8A6224',
    symbol: 'globe.americas.fill',
    height: 250,
    dots: ['#F1DD9B', '#E9C8A6', '#D4B475'],
  },
  {
    id: 'apbio',
    title: 'AP Biology',
    subtitle: 'Ms. Carter · Block 1',
    color: '#3F5E4B',
    symbol: 'leaf.fill',
    height: 230,
    dots: ['#B9D3C2', '#D4E8DC', '#8BB89C'],
  },
  {
    id: 'apmacro',
    title: 'AP Macro',
    subtitle: 'Mr. Kim · Block 7',
    color: '#7A5A2A',
    symbol: 'chart.line.uptrend.xyaxis',
    height: 250,
    dots: ['#F1DD9B', '#E9C8A6', '#C7A973'],
  },
];

const CARD_GAP = 14;
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' });
const CREAM = '#fffaf5';

function darkenHex(hex: string, amount = 0.2): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const factor = Math.max(0, Math.min(1, 1 - amount));
  const r = Math.round(parseInt(clean.slice(0, 2), 16) * factor);
  const g = Math.round(parseInt(clean.slice(2, 4), 16) * factor);
  const b = Math.round(parseInt(clean.slice(4, 6), 16) * factor);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function DemoClassCard({ card }: { card: DemoCard }) {
  const darker = useMemo(() => darkenHex(card.color, 0.2), [card.color]);

  return (
    <LinearGradient
      colors={[card.color, darker]}
      start={{ x: 0.5, y: 0 }}
      end={{ x: 0.5, y: 1 }}
      style={[styles.demoCard, { height: card.height }]}
    >
      <View style={styles.demoCardTopRow}>
        <Text style={styles.demoCitadelTag}>CITADEL</Text>
        <View style={styles.demoTopDot} />
      </View>

      <View style={styles.demoSymbolWrap}>
        {Platform.OS === 'ios' && (
          <SymbolView
            name={card.symbol as any}
            size={64}
            tintColor={CREAM}
            style={{ opacity: 0.25 }}
          />
        )}
      </View>

      <View style={styles.demoCardBottom}>
        <Text
          style={styles.demoTitle}
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.72}
        >
          {card.title}
        </Text>
        <Text
          style={styles.demoSubtitle}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.78}
        >
          {card.subtitle}
        </Text>
        <View style={styles.demoHairline} />
        <View style={styles.demoDotsRow}>
          {card.dots.map((dotColor, idx) => (
            <View
              key={idx}
              style={[
                styles.demoAvatarDot,
                {
                  backgroundColor: dotColor,
                  marginLeft: idx === 0 ? 0 : -7,
                  zIndex: 3 - idx,
                },
              ]}
            />
          ))}
        </View>
      </View>
    </LinearGradient>
  );
}

function DriftingColumn({
  cards,
  direction,
  durationMs,
  reduceMotion,
  staticOffset = 0,
}: {
  cards: DemoCard[];
  direction: 'up' | 'down';
  durationMs: number;
  reduceMotion: boolean;
  staticOffset?: number;
}) {
  const cycleHeight = useMemo(
    () => cards.reduce((sum, c) => sum + c.height + CARD_GAP, 0),
    [cards]
  );

  const translateY = useRef(
    new Animated.Value(direction === 'up' ? 0 : -cycleHeight)
  ).current;

  useEffect(() => {
    if (reduceMotion) {
      translateY.stopAnimation();
      translateY.setValue(staticOffset);
      return;
    }

    const startVal = direction === 'up' ? 0 : -cycleHeight;
    const endVal = direction === 'up' ? -cycleHeight : 0;
    translateY.setValue(startVal);

    const loop = Animated.loop(
      Animated.timing(translateY, {
        toValue: endVal,
        duration: durationMs,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [cycleHeight, direction, durationMs, reduceMotion, staticOffset, translateY]);

  const duplicated = useMemo(() => [...cards, ...cards], [cards]);

  return (
    <View style={styles.columnContainer}>
      <Animated.View style={{ transform: [{ translateY }] }}>
        {duplicated.map((card, idx) => (
          <DemoClassCard key={`${card.id}-${idx}`} card={card} />
        ))}
      </Animated.View>
    </View>
  );
}

interface Props {
  onContinue: () => void;
  onSignIn?: () => void;
}

export default function WelcomeScreen({ onContinue, onSignIn }: Props) {
  const insets = useSafeAreaInsets();
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => setReduceMotion(enabled))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  return (
    <View style={styles.root}>
      {/* Decorative scrolling class card wall (top ~62%) */}
      <View
        style={styles.wallViewport}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
      >
        <View style={styles.wallColumnsRow}>
          <DriftingColumn
            cards={COLUMN_ONE_CARDS}
            direction="up"
            durationMs={40000}
            reduceMotion={reduceMotion}
            staticOffset={-32}
          />
          <DriftingColumn
            cards={COLUMN_TWO_CARDS}
            direction="down"
            durationMs={42000}
            reduceMotion={reduceMotion}
            staticOffset={-14}
          />
          <DriftingColumn
            cards={COLUMN_THREE_CARDS}
            direction="up"
            durationMs={39000}
            reduceMotion={reduceMotion}
            staticOffset={-48}
          />
        </View>

        <LinearGradient
          colors={['rgba(18, 17, 17, 0)', '#121111']}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.wallBottomFade}
          pointerEvents="none"
        />
      </View>

      {/* Bottom Brand & CTAs */}
      <View style={[styles.bottomContent, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
        <Text
          style={styles.wordmark}
          allowFontScaling={false}
          accessibilityRole="header"
        >
          Citadel
        </Text>
        <Text style={styles.tagline}>Your classes, studied together</Text>

        <View style={styles.ctaSpacer} />

        <View style={styles.ctaWrap}>
          <OnboardingPrimaryButton title="Continue" onPress={onContinue} />
        </View>

        {onSignIn && (
          <TouchableOpacity
            onPress={onSignIn}
            activeOpacity={0.75}
            style={styles.signInLinkBtn}
            accessibilityRole="button"
            accessibilityLabel="Already have an account? Sign In"
          >
            <Text style={styles.signInLinkText}>
              Already have an account?{' '}
              <Text style={styles.signInLinkBold}>Sign In</Text>
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: ONBOARDING_DARK.bg,
    justifyContent: 'flex-end',
  },
  wallViewport: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '62%',
    overflow: 'hidden',
  },
  wallColumnsRow: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    gap: 14,
    marginTop: -40,
  },
  columnContainer: {
    flex: 1,
  },
  demoCard: {
    borderRadius: 26,
    paddingHorizontal: 12,
    paddingVertical: 14,
    marginBottom: CARD_GAP,
    overflow: 'hidden',
  },
  demoCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  demoCitadelTag: {
    fontFamily: MONO_FONT,
    fontSize: 11,
    letterSpacing: 0.8,
    color: CREAM,
    opacity: 0.55,
  },
  demoTopDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: CREAM,
    opacity: 0.9,
  },
  demoSymbolWrap: {
    alignSelf: 'flex-end',
    marginTop: 4,
    marginRight: -2,
  },
  demoCardBottom: {
    marginTop: 'auto',
  },
  demoTitle: {
    fontFamily: fonts.bold,
    fontSize: 20,
    lineHeight: 23,
    color: CREAM,
    letterSpacing: -0.3,
  },
  demoSubtitle: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 17,
    color: CREAM,
    opacity: 0.7,
    marginTop: 3,
  },
  demoHairline: {
    height: 1,
    backgroundColor: 'rgba(255, 250, 245, 0.16)',
    marginTop: 10,
    marginBottom: 10,
  },
  demoDotsRow: {
    flexDirection: 'row',
    alignSelf: 'flex-end',
    alignItems: 'center',
  },
  demoAvatarDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },
  wallBottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '35%',
  },
  bottomContent: {
    paddingHorizontal: 24,
    alignItems: 'center',
  },
  wordmark: {
    fontFamily: fonts.serif,
    fontSize: 96,
    lineHeight: 100,
    color: CREAM,
    letterSpacing: -1,
    textAlign: 'center',
  },
  tagline: {
    fontFamily: fonts.medium,
    fontSize: 22,
    lineHeight: 28,
    color: CREAM,
    textAlign: 'center',
    marginTop: 4,
  },
  ctaSpacer: {
    height: 40,
  },
  ctaWrap: {
    width: '100%',
  },
  signInLinkBtn: {
    minHeight: 44,
    paddingHorizontal: 16,
    marginTop: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signInLinkText: {
    fontFamily: fonts.regular,
    fontSize: 17,
    color: 'rgba(255, 250, 245, 0.7)',
  },
  signInLinkBold: {
    fontFamily: fonts.bold,
    color: CREAM,
  },
});
