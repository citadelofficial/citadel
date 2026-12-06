import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  Image,
  ImageSourcePropType,
  PanResponder,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { ONBOARDING_DARK, OnboardingPrimaryButton } from './OnboardingChrome';
import { fonts } from '../theme';

const FACES: ImageSourcePropType[] = [
  require('../../assets/onboarding-faces/face-01.jpg'),
  require('../../assets/onboarding-faces/face-02.jpg'),
  require('../../assets/onboarding-faces/face-03.jpg'),
  require('../../assets/onboarding-faces/face-04.jpg'),
  require('../../assets/onboarding-faces/face-05.jpg'),
  require('../../assets/onboarding-faces/face-06.jpg'),
  require('../../assets/onboarding-faces/face-07.jpg'),
  require('../../assets/onboarding-faces/face-08.jpg'),
  require('../../assets/onboarding-faces/face-09.jpg'),
];

type CardBack =
  | {
      type: 'merge';
      topics: string[];
      pill: string;
    }
  | {
      type: 'friends';
    }
  | {
      type: 'quiz';
      question: string;
      options: { text: string; correct?: boolean }[];
    };

interface DemoCard {
  id: string;
  title: string;
  teacher: string;
  block: string;
  color: string;
  symbol: string;
  fallbackIcon: keyof typeof Ionicons.glyphMap;
  faceIndices: number[];
  back: CardBack;
}

const COLUMN_ONE_CARDS: DemoCard[] = [
  {
    id: 'apbio',
    title: 'AP Biology',
    teacher: 'Ms. Thornbury',
    block: 'Block 1',
    color: '#3F5E4B',
    symbol: 'leaf',
    fallbackIcon: 'leaf-outline',
    faceIndices: [0, 1, 2, 3],
    back: {
      type: 'merge',
      topics: ['Glycolysis', 'Krebs cycle', 'Electron chain'],
      pill: 'Unit 4 Notes',
    },
  },
  {
    id: 'apworld',
    title: 'AP World History',
    teacher: 'Mr. Delacroix',
    block: 'Block 6',
    color: '#8A6326',
    symbol: 'globe',
    fallbackIcon: 'globe-outline',
    faceIndices: [4, 5, 6],
    back: {
      type: 'merge',
      topics: ['Silk Roads', 'Indian Ocean', 'Mongol Empire'],
      pill: 'Unit 2 Notes',
    },
  },
  {
    id: 'spanish4',
    title: 'Spanish 4',
    teacher: 'Sra. Echeverría',
    block: 'Block 5',
    color: '#5A2C4C',
    symbol: 'character.bubble',
    fallbackIcon: 'chatbubble-outline',
    faceIndices: [7, 8, 0, 1],
    back: {
      type: 'quiz',
      question: 'Yo ___ a la playa ayer.',
      options: [
        { text: 'voy' },
        { text: 'fui', correct: true },
        { text: 'iba' },
      ],
    },
  },
  {
    id: 'apphysics1',
    title: 'AP Physics 1',
    teacher: 'Dr. Okafor',
    block: 'Block 1',
    color: '#3A5A50',
    symbol: 'atom',
    fallbackIcon: 'planet-outline',
    faceIndices: [5, 6, 4],
    back: {
      type: 'merge',
      topics: ['Velocity', 'Acceleration', 'Free fall'],
      pill: 'Kinematics Notes',
    },
  },
];

const COLUMN_TWO_CARDS: DemoCard[] = [
  {
    id: 'apcalcbc',
    title: 'AP Calculus BC',
    teacher: 'Mr. Vasquez-Hale',
    block: 'Block 2',
    color: '#2E4258',
    symbol: 'sum',
    fallbackIcon: 'calculator-outline',
    faceIndices: [4, 5, 6],
    back: { type: 'friends' },
  },
  {
    id: 'chemh',
    title: 'Chemistry Honors',
    teacher: 'Dr. Raghunathan',
    block: 'Block 3',
    color: '#33475E',
    symbol: 'flask',
    fallbackIcon: 'flask-outline',
    faceIndices: [7, 8, 0, 1],
    back: {
      type: 'quiz',
      question: 'What is the charge of a neutron?',
      options: [
        { text: 'Positive' },
        { text: 'Neutral', correct: true },
        { text: 'Negative' },
      ],
    },
  },
  {
    id: 'apcsa',
    title: 'AP Computer Science A',
    teacher: 'Mr. Kowalczyk',
    block: 'Block 4',
    color: '#2B2A2A',
    symbol: 'chevron.left.forwardslash.chevron.right',
    fallbackIcon: 'code-slash-outline',
    faceIndices: [2, 3, 4],
    back: {
      type: 'merge',
      topics: ['For loops', 'ArrayLists', 'Recursion'],
      pill: 'Unit 6 Notes',
    },
  },
  {
    id: 'precalc',
    title: 'Precalculus',
    teacher: 'Ms. Lindqvist',
    block: 'Block 2',
    color: '#55606B',
    symbol: 'chart.xyaxis.line',
    fallbackIcon: 'trending-up-outline',
    faceIndices: [0, 1, 2, 3],
    back: { type: 'friends' },
  },
];

const COLUMN_THREE_CARDS: DemoCard[] = [
  {
    id: 'aplang',
    title: 'AP English Language',
    teacher: 'Mrs. Whitlock',
    block: 'Block 3',
    color: '#730A0A',
    symbol: 'book',
    fallbackIcon: 'book-outline',
    faceIndices: [7, 8, 0, 1],
    back: {
      type: 'quiz',
      question: "Which appeal uses the speaker's credibility?",
      options: [
        { text: 'Pathos' },
        { text: 'Ethos', correct: true },
        { text: 'Logos' },
      ],
    },
  },
  {
    id: 'apart',
    title: 'AP Art & Design',
    teacher: 'Ms. Ferreira',
    block: 'Block 7',
    color: '#9A4F37',
    symbol: 'paintpalette',
    fallbackIcon: 'color-palette-outline',
    faceIndices: [2, 3, 4],
    back: { type: 'friends' },
  },
  {
    id: 'appsych',
    title: 'AP Psychology',
    teacher: 'Dr. Abernathy',
    block: 'Block 8',
    color: '#4B3F63',
    symbol: 'brain.head.profile',
    fallbackIcon: 'bulb-outline',
    faceIndices: [5, 6, 7],
    back: {
      type: 'quiz',
      question: 'Which lobe handles vision?',
      options: [
        { text: 'Frontal' },
        { text: 'Occipital', correct: true },
        { text: 'Temporal' },
      ],
    },
  },
  {
    id: 'apmacro',
    title: 'AP Macroeconomics',
    teacher: 'Mr. Achterberg',
    block: 'Block 5',
    color: '#6E5A2A',
    symbol: 'building.columns',
    fallbackIcon: 'business-outline',
    faceIndices: [4, 7, 8],
    back: {
      type: 'quiz',
      question: 'Which measures inflation?',
      options: [
        { text: 'GDP' },
        { text: 'CPI', correct: true },
        { text: 'M2' },
      ],
    },
  },
];

const CARD_WIDTH = 152;
const COLUMN_GAP = 12;
const CARD_VERTICAL_GAP = 12;
const CREAM = '#fffaf5';
const LOGO_NATURAL_WIDTH = 1077;
const LOGO_NATURAL_HEIGHT = 865;
const SERIF_CAP_RATIO = 0.74;
const SERIF_TOP_OFFSET_RATIO = 0.25;

// Play the welcome entrance only once per app launch.
let hasPlayedWelcomeEntrance = false;

function darkenHex(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const factor = Math.max(0, Math.min(1, 1 - amount));
  const r = Math.round(parseInt(clean.slice(0, 2), 16) * factor);
  const g = Math.round(parseInt(clean.slice(2, 4), 16) * factor);
  const b = Math.round(parseInt(clean.slice(4, 6), 16) * factor);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

/**
 * Wrap offset into [-cycleHeight, 0) so the duplicated column content tiles seamlessly
 * in either scroll direction with zero jump at boundaries.
 */
function wrapOffset(value: number, cycleHeight: number): number {
  if (cycleHeight <= 0) return value;
  return (((value % cycleHeight) + cycleHeight) % cycleHeight) - cycleHeight;
}

function clampVelocity(value: number): number {
  return Math.max(-4000, Math.min(4000, value));
}

function CardBackContent({
  card,
  cardHeight,
}: {
  card: DemoCard;
  cardHeight: number;
}) {
  const backBg = useMemo(() => darkenHex(card.color, 0.06), [card.color]);
  const [maxRows, setMaxRows] = useState(3);
  const innerBudget = cardHeight > 0 ? cardHeight - 32 : 999;

  useEffect(() => {
    setMaxRows(3);
  }, [cardHeight]);

  const handleBackContentLayout = (measuredHeight: number) => {
    if (cardHeight > 0 && measuredHeight > innerBudget + 1 && maxRows > 1) {
      setMaxRows((prev) => Math.max(1, prev - 1));
    }
  };

  const { back } = card;

  const headerMeta =
    back.type === 'merge'
      ? {
          symbol: 'arrow.triangle.merge',
          fallback: 'git-merge-outline' as keyof typeof Ionicons.glyphMap,
          label: 'Notes merged',
        }
      : back.type === 'friends'
        ? {
            symbol: 'person.2',
            fallback: 'people-outline' as keyof typeof Ionicons.glyphMap,
            label: 'Study together',
          }
        : {
            symbol: 'checklist',
            fallback: 'checkbox-outline' as keyof typeof Ionicons.glyphMap,
            label: 'Quiz from notes',
          };

  const friendsRows = [
    'Joined the class',
    'Added notes',
    'Shared a photo',
  ];

  return (
    <View style={[styles.demoCardBackInner, { backgroundColor: backBg }]}>
      <View
        onLayout={(e) => handleBackContentLayout(e.nativeEvent.layout.height)}
        style={styles.backContentMeasure}
      >
        {/* Header */}
        <View style={styles.backHeaderRow}>
          <SymbolView
            name={headerMeta.symbol as any}
            size={14}
            weight="regular"
            tintColor={CREAM}
            fallback={<Ionicons name={headerMeta.fallback} size={14} color={CREAM} />}
          />
          <Text style={styles.backHeaderText} numberOfLines={1}>
            {headerMeta.label}
          </Text>
        </View>

        {back.type === 'merge' && (
          <View style={styles.backBodyStack}>
            <View style={styles.backRowsGroup}>
              {back.topics.slice(0, maxRows).map((topic, idx) => {
                const faceIdx = card.faceIndices[idx % card.faceIndices.length];
                return (
                  <View key={topic} style={styles.backRow}>
                    <Image
                      source={FACES[faceIdx % FACES.length]}
                      style={styles.backRowFace}
                      resizeMode="cover"
                    />
                    <Text style={styles.backRowText} numberOfLines={1}>
                      {topic}
                    </Text>
                  </View>
                );
              })}
            </View>

            <View style={styles.mergeArrowWrap}>
              <SymbolView
                name="arrow.down"
                size={10}
                weight="semibold"
                tintColor="rgba(255, 250, 245, 0.72)"
                fallback={
                  <Ionicons name="arrow-down" size={10} color="rgba(255, 250, 245, 0.72)" />
                }
              />
            </View>

            <View style={styles.highlightPill}>
              <SymbolView
                name="doc.text"
                size={12}
                weight="semibold"
                tintColor={card.color}
                fallback={<Ionicons name="document-text" size={12} color={card.color} />}
              />
              <Text style={[styles.highlightPillText, { color: card.color }]} numberOfLines={1}>
                {back.pill}
              </Text>
            </View>
          </View>
        )}

        {back.type === 'friends' && (
          <View style={styles.backBodyStack}>
            <View style={styles.backRowsGroup}>
              {friendsRows.slice(0, maxRows).map((label, idx) => {
                const faceIdx = card.faceIndices[idx % card.faceIndices.length];
                return (
                  <View key={label} style={styles.backRow}>
                    <Image
                      source={FACES[faceIdx % FACES.length]}
                      style={styles.backRowFace}
                      resizeMode="cover"
                    />
                    <Text style={styles.backRowText} numberOfLines={1}>
                      {label}
                    </Text>
                  </View>
                );
              })}
            </View>

            <View style={[styles.highlightPill, { marginTop: 10, justifyContent: 'center' }]}>
              <Text style={[styles.highlightPillText, { color: card.color }]} numberOfLines={1}>
                Invite a friend
              </Text>
            </View>
          </View>
        )}

        {back.type === 'quiz' && (
          <View style={styles.backBodyStack}>
            <Text style={styles.quizQuestion} numberOfLines={2}>
              {back.question}
            </Text>

            <View style={styles.backRowsGroup}>
              {back.options.slice(0, maxRows).map((opt) =>
                opt.correct ? (
                  <View key={opt.text} style={styles.highlightPill}>
                    <Text
                      style={[styles.highlightPillText, { color: card.color, flex: 1 }]}
                      numberOfLines={1}
                    >
                      {opt.text}
                    </Text>
                    <SymbolView
                      name="checkmark.circle"
                      size={14}
                      weight="semibold"
                      tintColor={card.color}
                      fallback={
                        <Ionicons name="checkmark-circle" size={14} color={card.color} />
                      }
                    />
                  </View>
                ) : (
                  <View key={opt.text} style={styles.backRow}>
                    <Text style={styles.backRowText} numberOfLines={1}>
                      {opt.text}
                    </Text>
                  </View>
                )
              )}
            </View>
          </View>
        )}
      </View>
    </View>
  );
}

function DemoClassCard({
  card,
  instanceKey,
  isFlipped,
  reduceMotion,
  onToggleFlip,
}: {
  card: DemoCard;
  instanceKey: string;
  isFlipped: boolean;
  reduceMotion: boolean;
  onToggleFlip: (key: string) => void;
}) {
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const flipAnim = useRef(new Animated.Value(isFlipped ? 1 : 0)).current;
  const hasMountedRef = useRef(false);
  const [cardHeight, setCardHeight] = useState(0);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      flipAnim.setValue(isFlipped ? 1 : 0);
      return;
    }

    if (reduceMotion) {
      Animated.timing(flipAnim, {
        toValue: isFlipped ? 1 : 0,
        duration: 200,
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(flipAnim, {
        toValue: isFlipped ? 1 : 0,
        duration: 450,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
  }, [isFlipped, reduceMotion, flipAnim]);

  const handlePressIn = () => {
    Animated.spring(scaleAnim, {
      toValue: 0.95,
      useNativeDriver: true,
      friction: 5,
      tension: 220,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scaleAnim, {
      toValue: 1,
      useNativeDriver: true,
      friction: 5,
      tension: 220,
    }).start();
  };

  const handlePress = () => {
    if (Platform.OS === 'ios') {
      Haptics.selectionAsync().catch(() => {});
    }
    onToggleFlip(instanceKey);
  };

  const frontRotateY = flipAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });
  const backRotateY = flipAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['180deg', '360deg'],
  });
  const frontFadeOpacity = flipAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
  });
  const backFadeOpacity = flipAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });

  return (
    <Pressable
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      accessible={false}
    >
      <Animated.View
        style={[
          styles.cardShell,
          { transform: [{ scale: scaleAnim }] },
        ]}
      >
        {/* Front Face */}
        <Animated.View
          pointerEvents={isFlipped ? 'none' : 'auto'}
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            if (h > 0 && Math.abs(h - cardHeight) > 1) {
              setCardHeight(h);
            }
          }}
          style={[
            styles.demoCard,
            { backgroundColor: card.color },
            reduceMotion
              ? { opacity: frontFadeOpacity }
              : {
                  backfaceVisibility: 'hidden',
                  transform: [{ perspective: 800 }, { rotateY: frontRotateY }],
                },
          ]}
        >
          <LinearGradient
            colors={['rgba(255,255,255,0.15)', 'rgba(255,255,255,0)']}
            locations={[0, 0.7]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />

          <View style={styles.demoCardTopRow}>
            <View style={styles.iconChip}>
              <SymbolView
                name={card.symbol as any}
                size={18}
                weight="regular"
                tintColor={CREAM}
                fallback={<Ionicons name={card.fallbackIcon} size={18} color={CREAM} />}
              />
            </View>

            <View style={styles.blockPill}>
              <Text style={styles.blockPillText} numberOfLines={1}>
                {card.block}
              </Text>
            </View>
          </View>

          <Text
            style={styles.demoTitle}
            numberOfLines={2}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
          >
            {card.title}
          </Text>

          <Text style={styles.demoTeacher} numberOfLines={1}>
            {card.teacher}
          </Text>

          <View style={styles.avatarStackRow}>
            {card.faceIndices.map((faceIdx, idx) => (
              <View
                key={`${card.id}-face-${faceIdx}-${idx}`}
                style={[
                  styles.avatarCircleWrap,
                  {
                    borderColor: card.color,
                    marginLeft: idx === 0 ? 0 : -9,
                    zIndex: idx + 1,
                  },
                ]}
              >
                <Image
                  source={FACES[faceIdx % FACES.length]}
                  style={styles.avatarImage}
                  resizeMode="cover"
                />
              </View>
            ))}
          </View>
        </Animated.View>

        {/* Back Face (stacked absolutely inside same box) */}
        <Animated.View
          pointerEvents={isFlipped ? 'auto' : 'none'}
          style={[
            styles.demoCardBackOuter,
            reduceMotion
              ? { opacity: backFadeOpacity }
              : {
                  backfaceVisibility: 'hidden',
                  transform: [{ perspective: 800 }, { rotateY: backRotateY }],
                },
          ]}
        >
          <CardBackContent card={card} cardHeight={cardHeight} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

interface ColumnRuntimeState {
  offset: number;
  velocity: number;
  cycleHeight: number;
  direction: 'up' | 'down';
  durationSec: number;
  isDragging: boolean;
  offsetValue: Animated.Value;
}

function InteractiveWallColumn({
  cards,
  colStateRef,
  reduceMotionRef,
  rampActiveRef,
  reduceMotion,
  flippedKey,
  onToggleFlip,
}: {
  cards: DemoCard[];
  colStateRef: React.MutableRefObject<ColumnRuntimeState>;
  reduceMotionRef: React.MutableRefObject<boolean>;
  rampActiveRef: React.MutableRefObject<boolean>;
  reduceMotion: boolean;
  flippedKey: string | null;
  onToggleFlip: (key: string) => void;
}) {
  const dragStartOffsetRef = useRef(0);
  const dragStartDyRef = useRef(0);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gestureState) =>
          Math.abs(gestureState.dy) > 8 &&
          Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
        onPanResponderGrant: (_, gestureState) => {
          rampActiveRef.current = false;
          const state = colStateRef.current;
          state.isDragging = true;
          state.velocity = 0;
          dragStartOffsetRef.current = state.offset;
          dragStartDyRef.current = gestureState.dy;
        },
        onPanResponderMove: (_, gestureState) => {
          const state = colStateRef.current;
          const next = wrapOffset(
            dragStartOffsetRef.current + (gestureState.dy - dragStartDyRef.current),
            state.cycleHeight
          );
          state.offset = next;
          state.offsetValue.setValue(next);
        },
        onPanResponderRelease: (_, gestureState) => {
          const state = colStateRef.current;
          state.isDragging = false;
          if (reduceMotionRef.current) {
            state.velocity = 0;
            return;
          }
          const nextVelocity = clampVelocity(gestureState.vy * 1000);
          state.velocity = nextVelocity;
          if (Platform.OS === 'ios' && Math.abs(nextVelocity) > 300) {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          }
        },
        onPanResponderTerminate: (_, gestureState) => {
          const state = colStateRef.current;
          state.isDragging = false;
          if (reduceMotionRef.current) {
            state.velocity = 0;
            return;
          }
          const nextVelocity = clampVelocity(gestureState.vy * 1000);
          state.velocity = nextVelocity;
          if (Platform.OS === 'ios' && Math.abs(nextVelocity) > 300) {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          }
        },
      }),
    [colStateRef, reduceMotionRef]
  );

  return (
    <View style={styles.columnContainer} {...panResponder.panHandlers}>
      <Animated.View style={{ transform: [{ translateY: colStateRef.current.offsetValue }] }}>
        <View
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            const state = colStateRef.current;
            if (h > 0 && Math.abs(h - state.cycleHeight) > 1) {
              const firstMeasure = state.cycleHeight === 0;
              state.cycleHeight = h;
              state.offset = wrapOffset(state.offset, h);
              state.offsetValue.setValue(state.offset);
              if (firstMeasure && !reduceMotionRef.current) {
                state.velocity = (state.direction === 'up' ? -1 : 1) * (h / state.durationSec);
              }
            }
          }}
        >
          {cards.map((card) => {
            const instanceKey = `${card.id}-a`;
            return (
              <DemoClassCard
                key={instanceKey}
                card={card}
                instanceKey={instanceKey}
                isFlipped={flippedKey === instanceKey}
                reduceMotion={reduceMotion}
                onToggleFlip={onToggleFlip}
              />
            );
          })}
        </View>
        <View>
          {cards.map((card) => {
            const instanceKey = `${card.id}-b`;
            return (
              <DemoClassCard
                key={instanceKey}
                card={card}
                instanceKey={instanceKey}
                isFlipped={flippedKey === instanceKey}
                reduceMotion={reduceMotion}
                onToggleFlip={onToggleFlip}
              />
            );
          })}
        </View>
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
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const shouldPlayEntranceRef = useRef(!hasPlayedWelcomeEntrance);
  if (!hasPlayedWelcomeEntrance) {
    hasPlayedWelcomeEntrance = true;
  }
  const shouldPlayEntrance = shouldPlayEntranceRef.current;

  const reduceMotionRef = useRef(false);
  const rampActiveRef = useRef(shouldPlayEntrance);
  const rampStartTimeRef = useRef(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [flippedKey, setFlippedKey] = useState<string | null>(null);
  const [bottomContentHeight, setBottomContentHeight] = useState(0);
  const [buttonsEnabled, setButtonsEnabled] = useState(!shouldPlayEntrance);

  const logoOpacity = useRef(new Animated.Value(shouldPlayEntrance ? 0 : 1)).current;
  const logoTranslateY = useRef(new Animated.Value(shouldPlayEntrance ? 16 : 0)).current;
  const textOpacity = useRef(new Animated.Value(shouldPlayEntrance ? 0 : 1)).current;
  const textTranslateY = useRef(new Animated.Value(shouldPlayEntrance ? 16 : 0)).current;
  const buttonsOpacity = useRef(new Animated.Value(shouldPlayEntrance ? 0 : 1)).current;
  const buttonsTranslateY = useRef(new Animated.Value(shouldPlayEntrance ? 16 : 0)).current;

  const col1Ref = useRef<ColumnRuntimeState>({
    offset: -70,
    velocity: 0,
    cycleHeight: 0,
    direction: 'up',
    durationSec: 40,
    isDragging: false,
    offsetValue: new Animated.Value(-70),
  });
  const col2Ref = useRef<ColumnRuntimeState>({
    offset: -10,
    velocity: 0,
    cycleHeight: 0,
    direction: 'down',
    durationSec: 42,
    isDragging: false,
    offsetValue: new Animated.Value(-10),
  });
  const col3Ref = useRef<ColumnRuntimeState>({
    offset: -120,
    velocity: 0,
    cycleHeight: 0,
    direction: 'up',
    durationSec: 39,
    isDragging: false,
    offsetValue: new Animated.Value(-120),
  });

  const isSmallHeight = screenHeight < 700;
  const baseWordmarkSize = isSmallHeight ? 72 : 96;
  const brandScale = Math.min(
    1,
    Math.max(0.6, (screenWidth - 64) / (isSmallHeight ? 286 : 362))
  );
  const wordmarkSize = Math.round(baseWordmarkSize * brandScale);
  const logoHeight = Math.round(SERIF_CAP_RATIO * wordmarkSize);
  const logoWidth = Math.round(
    (SERIF_CAP_RATIO * wordmarkSize * LOGO_NATURAL_WIDTH) / LOGO_NATURAL_HEIGHT
  );
  const logoGap = 14;
  const logoMarginTop = Math.round(SERIF_TOP_OFFSET_RATIO * wordmarkSize);

  const desiredWallHeight = Math.round(screenHeight * (isSmallHeight ? 0.65 : 0.75));
  const actualWallHeight =
    bottomContentHeight > 0
      ? Math.min(desiredWallHeight, Math.max(120, screenHeight - bottomContentHeight + 24))
      : desiredWallHeight;

  // Auto flip back after 4 seconds
  useEffect(() => {
    if (!flippedKey) return;
    const timer = setTimeout(() => {
      setFlippedKey(null);
    }, 4000);
    return () => clearTimeout(timer);
  }, [flippedKey]);

  // Reduce Motion listener + entrance sequence + single rAF loop paused when backgrounded
  useEffect(() => {
    let entranceStarted = false;
    let enableBtnTimer: ReturnType<typeof setTimeout> | null = null;
    let animComposite: Animated.CompositeAnimation | null = null;

    const runEntranceIfNeeded = (rmEnabled: boolean) => {
      if (entranceStarted) return;
      entranceStarted = true;

      if (!shouldPlayEntrance) return;

      if (rmEnabled) {
        rampActiveRef.current = false;
        logoTranslateY.setValue(0);
        textTranslateY.setValue(0);
        buttonsTranslateY.setValue(0);
        setButtonsEnabled(true);
        animComposite = Animated.parallel([
          Animated.timing(logoOpacity, { toValue: 1, duration: 200, useNativeDriver: true }),
          Animated.timing(textOpacity, { toValue: 1, duration: 200, useNativeDriver: true }),
          Animated.timing(buttonsOpacity, { toValue: 1, duration: 200, useNativeDriver: true }),
        ]);
        animComposite.start();
        return;
      }

      enableBtnTimer = setTimeout(() => {
        setButtonsEnabled(true);
      }, 900);

      animComposite = Animated.parallel([
        Animated.sequence([
          Animated.delay(600),
          Animated.parallel([
            Animated.timing(logoOpacity, {
              toValue: 1,
              duration: 500,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(logoTranslateY, {
              toValue: 0,
              duration: 500,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
          ]),
        ]),
        Animated.sequence([
          Animated.delay(750),
          Animated.parallel([
            Animated.timing(textOpacity, {
              toValue: 1,
              duration: 500,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(textTranslateY, {
              toValue: 0,
              duration: 500,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
          ]),
        ]),
        Animated.sequence([
          Animated.delay(900),
          Animated.parallel([
            Animated.timing(buttonsOpacity, {
              toValue: 1,
              duration: 500,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(buttonsTranslateY, {
              toValue: 0,
              duration: 500,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
          ]),
        ]),
      ]);
      animComposite.start();
    };

    const syncReduceMotion = (enabled: boolean) => {
      reduceMotionRef.current = enabled;
      setReduceMotion(enabled);
      if (enabled) {
        rampActiveRef.current = false;
        col1Ref.current.velocity = 0;
        col2Ref.current.velocity = 0;
        col3Ref.current.velocity = 0;
      }
      runEntranceIfNeeded(enabled);
    };

    AccessibilityInfo.isReduceMotionEnabled()
      .then(syncReduceMotion)
      .catch(() => runEntranceIfNeeded(false));
    const rmSub = AccessibilityInfo.addEventListener('reduceMotionChanged', syncReduceMotion);

    let rafId: number | null = null;
    let lastTime = 0;
    let isActive = AppState.currentState === 'active';

    const tick = (now: number) => {
      if (!isActive) {
        rafId = null;
        return;
      }
      if (lastTime === 0) {
        lastTime = now;
      }
      const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.05);
      lastTime = now;

      let speedMultiplier = 1;
      if (rampActiveRef.current && !reduceMotionRef.current) {
        if (rampStartTimeRef.current === 0) {
          rampStartTimeRef.current = now;
        }
        const elapsed = now - rampStartTimeRef.current;
        if (elapsed >= 1200) {
          rampActiveRef.current = false;
          speedMultiplier = 1;
        } else {
          const t = Math.max(0, Math.min(1, elapsed / 1200));
          const eased = 1 - Math.pow(1 - t, 3);
          speedMultiplier = 4 - 3 * eased;
        }
      }

      const cols = [col1Ref.current, col2Ref.current, col3Ref.current];
      for (const col of cols) {
        if (col.isDragging || col.cycleHeight <= 0) continue;
        if (reduceMotionRef.current) {
          col.velocity = 0;
          continue;
        }
        const drift = (col.direction === 'up' ? -1 : 1) * (col.cycleHeight / col.durationSec);
        col.offset += col.velocity * speedMultiplier * dt;
        col.velocity += (drift - col.velocity) * (1 - Math.exp(-dt / 0.6));
        col.offset = wrapOffset(col.offset, col.cycleHeight);
        col.offsetValue.setValue(col.offset);
      }

      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (rafId !== null || !isActive) return;
      lastTime = 0;
      rafId = requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    startLoop();

    const appSub = AppState.addEventListener('change', (nextState) => {
      isActive = nextState === 'active';
      if (isActive) {
        startLoop();
      } else {
        stopLoop();
      }
    });

    return () => {
      stopLoop();
      rmSub.remove();
      appSub.remove();
      if (enableBtnTimer) clearTimeout(enableBtnTimer);
      animComposite?.stop();
    };
  }, [
    buttonsOpacity,
    buttonsTranslateY,
    logoOpacity,
    logoTranslateY,
    shouldPlayEntrance,
    textOpacity,
    textTranslateY,
  ]);

  const handleToggleFlip = (key: string) => {
    setFlippedKey((prev) => (prev === key ? null : key));
  };

  const bottomFadeTop = Math.max(0, actualWallHeight - Math.round(actualWallHeight * 0.42));
  const bottomShieldTop =
    bottomContentHeight > 0 ? screenHeight - bottomContentHeight : actualWallHeight;

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" />

      {/* Interactive scrolling class card wall (gives up height first on small/large-text screens) */}
      <View
        style={[styles.wallViewport, { height: actualWallHeight }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <View style={styles.wallColumnsRow}>
          <InteractiveWallColumn
            cards={COLUMN_ONE_CARDS}
            colStateRef={col1Ref}
            reduceMotionRef={reduceMotionRef}
            rampActiveRef={rampActiveRef}
            reduceMotion={reduceMotion}
            flippedKey={flippedKey}
            onToggleFlip={handleToggleFlip}
          />
          <InteractiveWallColumn
            cards={COLUMN_TWO_CARDS}
            colStateRef={col2Ref}
            reduceMotionRef={reduceMotionRef}
            rampActiveRef={rampActiveRef}
            reduceMotion={reduceMotion}
            flippedKey={flippedKey}
            onToggleFlip={handleToggleFlip}
          />
          <InteractiveWallColumn
            cards={COLUMN_THREE_CARDS}
            colStateRef={col3Ref}
            reduceMotionRef={reduceMotionRef}
            rampActiveRef={rampActiveRef}
            reduceMotion={reduceMotion}
            flippedKey={flippedKey}
            onToggleFlip={handleToggleFlip}
          />
        </View>
      </View>

      {/* Smooth bottom fade right into #121111 above the brand/text area */}
      <LinearGradient
        colors={['rgba(18, 17, 17, 0)', 'rgba(18, 17, 17, 0.85)', '#121111']}
        locations={[0, 0.6, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={[
          styles.wallBottomFade,
          { top: bottomFadeTop, height: Math.max(40, bottomShieldTop - bottomFadeTop + 2) },
        ]}
        pointerEvents="none"
      />
      <View style={[styles.wallSolidBottom, { top: bottomShieldTop }]} pointerEvents="auto" />

      {/* Top status bar scrim: solid #121111 first 40%, fade to transparent */}
      <LinearGradient
        colors={['#121111', '#121111', 'rgba(18, 17, 17, 0)']}
        locations={[0, 0.4, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={[styles.wallTopScrim, { height: insets.top + 72 }]}
        pointerEvents="none"
      />

      {/* Bottom Brand, Taglines & CTAs */}
      <View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 0 && Math.abs(h - bottomContentHeight) > 1) {
            setBottomContentHeight(h);
          }
        }}
        style={[styles.bottomContent, { paddingBottom: insets.bottom + 16 }]}
        pointerEvents="box-none"
      >
        <Animated.View
          accessible
          accessibilityRole="header"
          accessibilityLabel="Citadel"
          style={[
            styles.brandRow,
            {
              gap: logoGap,
              opacity: logoOpacity,
              transform: [{ translateY: logoTranslateY }],
            },
          ]}
        >
          <Image
            source={require('../../assets/citadel-logo-white.png')}
            accessible={false}
            resizeMode="contain"
            style={[
              styles.logoMark,
              {
                width: logoWidth,
                height: logoHeight,
                marginTop: logoMarginTop,
              },
            ]}
          />
          <Text
            style={[styles.wordmark, { fontSize: wordmarkSize }]}
            numberOfLines={1}
            maxFontSizeMultiplier={1}
          >
            Citadel
          </Text>
        </Animated.View>

        <Animated.View
          style={{
            width: '100%',
            alignItems: 'center',
            opacity: textOpacity,
            transform: [{ translateY: textTranslateY }],
          }}
        >
          <Text style={styles.tagline} maxFontSizeMultiplier={1.4}>
            Your classes, studied together
          </Text>
        </Animated.View>

        <View style={styles.ctaSpacer} />

        <Animated.View
          pointerEvents={buttonsEnabled ? 'auto' : 'none'}
          style={{
            width: '100%',
            alignItems: 'center',
            opacity: buttonsOpacity,
            transform: [{ translateY: buttonsTranslateY }],
          }}
        >
          <View style={styles.ctaWrap}>
            <OnboardingPrimaryButton
              title="Get Started"
              accessibilityLabel="Get Started"
              maxFontSizeMultiplier={1.4}
              onPress={onContinue}
            />
          </View>

          {onSignIn && (
            <TouchableOpacity
              onPress={onSignIn}
              activeOpacity={0.75}
              style={styles.signInLinkBtn}
              accessibilityRole="button"
              accessibilityLabel="Already have an account? Sign In"
            >
              <Text
                style={styles.signInLinkText}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
                maxFontSizeMultiplier={1.4}
              >
                Already have an account?{' '}
                <Text style={styles.signInLinkBold}>Sign In</Text>
              </Text>
            </TouchableOpacity>
          )}
        </Animated.View>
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
    overflow: 'hidden',
    alignItems: 'center',
    zIndex: 1,
  },
  wallColumnsRow: {
    flexDirection: 'row',
    gap: COLUMN_GAP,
    width: CARD_WIDTH * 3 + COLUMN_GAP * 2,
  },
  columnContainer: {
    width: CARD_WIDTH,
  },
  cardShell: {
    width: CARD_WIDTH,
    marginBottom: CARD_VERTICAL_GAP,
    position: 'relative',
  },
  demoCard: {
    width: CARD_WIDTH,
    borderRadius: 24,
    ...(Platform.OS === 'ios' ? { borderCurve: 'continuous' as const } : {}),
    padding: 16,
    overflow: 'hidden',
  },
  demoCardBackOuter: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 24,
    ...(Platform.OS === 'ios' ? { borderCurve: 'continuous' as const } : {}),
    overflow: 'hidden',
  },
  demoCardBackInner: {
    flex: 1,
    padding: 16,
    borderRadius: 24,
    ...(Platform.OS === 'ios' ? { borderCurve: 'continuous' as const } : {}),
  },
  backContentMeasure: {
    width: '100%',
  },
  backHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backHeaderText: {
    fontFamily: fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    color: CREAM,
    flex: 1,
  },
  backBodyStack: {
    marginTop: 8,
  },
  backRowsGroup: {
    gap: 4,
  },
  backRow: {
    height: 23,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backRowFace: {
    width: 17,
    height: 17,
    borderRadius: 8.5,
  },
  backRowText: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 11,
    color: 'rgba(255, 250, 245, 0.88)',
  },
  mergeArrowWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 3,
  },
  highlightPill: {
    height: 30,
    borderRadius: 11,
    backgroundColor: CREAM,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  highlightPillText: {
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  quizQuestion: {
    fontFamily: fonts.bold,
    fontSize: 12.5,
    lineHeight: 16,
    color: CREAM,
    marginBottom: 8,
  },
  demoCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconChip: {
    width: 32,
    height: 32,
    borderRadius: 10,
    ...(Platform.OS === 'ios' ? { borderCurve: 'continuous' as const } : {}),
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockPill: {
    height: 22,
    paddingHorizontal: 9,
    borderRadius: 11,
    backgroundColor: 'rgba(0, 0, 0, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockPillText: {
    fontFamily: fonts.semiBold,
    fontSize: 11.5,
    color: 'rgba(255, 250, 245, 0.85)',
  },
  demoTitle: {
    fontFamily: fonts.bold,
    fontSize: 18,
    lineHeight: 22,
    color: CREAM,
    marginTop: 28,
    letterSpacing: -0.2,
  },
  demoTeacher: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    lineHeight: 16,
    color: 'rgba(255, 250, 245, 0.67)',
    marginTop: 6,
  },
  avatarStackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 22,
  },
  avatarCircleWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2.5,
    overflow: 'hidden',
    backgroundColor: '#1D1B1B',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  wallBottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 4,
  },
  wallSolidBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: ONBOARDING_DARK.bg,
    zIndex: 4,
  },
  wallTopScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 5,
  },
  bottomContent: {
    paddingHorizontal: 24,
    paddingTop: 8,
    alignItems: 'center',
    zIndex: 10,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  logoMark: {
    tintColor: CREAM,
  },
  wordmark: {
    fontFamily: fonts.serif,
    fontSize: 96,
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
    marginTop: 10,
  },
  ctaSpacer: {
    height: 28,
  },
  ctaWrap: {
    width: '100%',
  },
  signInLinkBtn: {
    minHeight: 44,
    paddingHorizontal: 16,
    marginTop: 12,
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
