import React from 'react';
import {
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';
import { LegalDocument } from '../content/legal';
import { ONBOARDING_DARK, OnboardingPrimaryButton } from './OnboardingChrome';
import { fonts } from '../theme';
import { select as hapticSelect } from '../utils/haptics';

interface SummaryRow {
  symbol: string;
  text: string;
}

const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' });
const LINK_PINK = '#E9A6A0';

const TERMS_SHORT_ROWS: SummaryRow[] = [
  { symbol: 'doc.text', text: "Share your own notes, not someone else's work." },
  { symbol: 'hand.raised', text: 'Be kind. No harassment or cheating.' },
  { symbol: 'birthday.cake', text: 'You must be 13 or older.' },
];

const PRIVACY_SHORT_ROWS: SummaryRow[] = [
  { symbol: 'person.2', text: 'Your notes are shared only with your classes.' },
  { symbol: 'sparkles', text: 'AI features are off unless you turn them on.' },
  { symbol: 'trash', text: 'Delete your account anytime in Settings.' },
];

interface Props {
  visible: boolean;
  kind: 'terms' | 'privacy';
  doc: LegalDocument;
  supportEmail: string;
  onClose: () => void;
  /** When passed (from Step 6), shows the sticky "I Agree" footer pill. */
  onAgree?: () => void;
}

function LinkedParagraph({
  text,
  supportEmail,
  style,
}: {
  text: string;
  supportEmail: string;
  style?: any;
}) {
  const escapedEmail = supportEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(mycitadel\\.us|${escapedEmail})`, 'gi');
  const parts = text.split(pattern);

  return (
    <Text selectable style={[styles.bodyText, style]}>
      {parts.map((part, idx) => {
        if (!part) return null;
        if (part.toLowerCase() === 'mycitadel.us') {
          return (
            <Text
              key={idx}
              style={styles.inlineLink}
              onPress={() => Linking.openURL('https://mycitadel.us').catch(() => {})}
            >
              {part}
            </Text>
          );
        }
        if (part.toLowerCase() === supportEmail.toLowerCase()) {
          return (
            <Text
              key={idx}
              style={styles.inlineLink}
              onPress={() => Linking.openURL(`mailto:${supportEmail}`).catch(() => {})}
            >
              {part}
            </Text>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </Text>
  );
}

export default function LegalSheetModal({
  visible,
  kind,
  doc,
  supportEmail,
  onClose,
  onAgree,
}: Props) {
  const effectiveDate = doc.lastUpdated.replace(/^Last updated\s+/i, '');
  const shortRows = kind === 'terms' ? TERMS_SHORT_ROWS : PRIVACY_SHORT_ROWS;

  return (
    <Modal
      visible={visible}
      presentationStyle="pageSheet"
      animationType="slide"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <View style={styles.topBar}>
          <TouchableOpacity
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Done"
            style={styles.doneBtn}
            activeOpacity={0.75}
          >
            <Text style={styles.doneBtnText}>Done</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.eyebrow}>CITADEL</Text>
          <Text style={styles.title}>{doc.title}</Text>
          <Text style={styles.effectiveDate}>Effective {effectiveDate}</Text>

          <View style={styles.shortCard}>
            <Text style={styles.shortCardLabel}>SHORT VERSION</Text>
            <View style={styles.shortRowsList}>
              {shortRows.map((row) => (
                <View key={row.text} style={styles.shortRow}>
                  <View style={styles.shortIconCircle}>
                    {Platform.OS === 'ios' ? (
                      <SymbolView name={row.symbol as any} size={15} tintColor={ONBOARDING_DARK.ink} />
                    ) : (
                      <Text style={{ color: ONBOARDING_DARK.ink, fontSize: 13 }}>•</Text>
                    )}
                  </View>
                  <Text selectable style={styles.shortRowText}>
                    {row.text}
                  </Text>
                </View>
              ))}
            </View>
          </View>

          <View style={styles.introBlock}>
            <LinkedParagraph text={doc.intro} supportEmail={supportEmail} />
          </View>

          {doc.sections.map((section, sIdx) => (
            <View key={sIdx} style={styles.sectionBlock}>
              <Text selectable style={styles.sectionHeading}>
                {section.title}
              </Text>
              {section.body && (
                <LinkedParagraph
                  text={section.body}
                  supportEmail={supportEmail}
                  style={styles.paragraphGap}
                />
              )}
              {section.bullets?.map((bullet, bIdx) => (
                <View key={bIdx} style={[styles.bulletRow, styles.paragraphGap]}>
                  <Text style={styles.bulletGlyph}>•</Text>
                  <LinkedParagraph
                    text={bullet}
                    supportEmail={supportEmail}
                    style={{ flex: 1 }}
                  />
                </View>
              ))}
              {section.footer && (
                <LinkedParagraph
                  text={section.footer}
                  supportEmail={supportEmail}
                  style={styles.paragraphGap}
                />
              )}
            </View>
          ))}
        </ScrollView>

        {onAgree && (
          <View style={styles.stickyFooter}>
            <OnboardingPrimaryButton
              title="I Agree"
              onPress={() => {
                hapticSelect();
                onAgree();
                onClose();
              }}
            />
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: ONBOARDING_DARK.bg,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 4,
  },
  doneBtn: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 8,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  doneBtnText: {
    fontFamily: fonts.semiBold,
    fontSize: 17,
    color: ONBOARDING_DARK.ink,
  },
  scrollContent: {
    paddingHorizontal: 32,
    paddingTop: 8,
    paddingBottom: 48,
  },
  eyebrow: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    letterSpacing: 1.4,
    color: 'rgba(255, 250, 245, 0.6)',
  },
  title: {
    fontFamily: fonts.serif,
    fontSize: 44,
    lineHeight: 49,
    color: ONBOARDING_DARK.ink,
    marginTop: 6,
    letterSpacing: -0.4,
  },
  effectiveDate: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 21,
    color: 'rgba(255, 250, 245, 0.6)',
    marginTop: 8,
  },
  shortCard: {
    backgroundColor: ONBOARDING_DARK.surface,
    borderRadius: 22,
    padding: 20,
    marginTop: 28,
    gap: 16,
  },
  shortCardLabel: {
    fontFamily: MONO_FONT,
    fontSize: 11,
    letterSpacing: 1.2,
    color: 'rgba(255, 250, 245, 0.6)',
  },
  shortRowsList: {
    gap: 14,
  },
  shortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  shortIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#730A0A',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  shortRowText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 17,
    lineHeight: 24,
    color: ONBOARDING_DARK.ink,
  },
  introBlock: {
    marginTop: 28,
  },
  sectionBlock: {
    marginTop: 32,
  },
  sectionHeading: {
    fontFamily: fonts.bold,
    fontSize: 20,
    lineHeight: 26,
    color: ONBOARDING_DARK.ink,
  },
  paragraphGap: {
    marginTop: 14,
  },
  bodyText: {
    fontFamily: fonts.regular,
    fontSize: 17,
    lineHeight: 26,
    color: 'rgba(255, 250, 245, 0.82)',
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingLeft: 4,
  },
  bulletGlyph: {
    fontFamily: fonts.regular,
    fontSize: 17,
    lineHeight: 26,
    color: 'rgba(255, 250, 245, 0.82)',
  },
  inlineLink: {
    color: LINK_PINK,
    textDecorationLine: 'underline',
  },
  stickyFooter: {
    paddingHorizontal: 32,
    paddingTop: 12,
    paddingBottom: 16,
    backgroundColor: ONBOARDING_DARK.bg,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 250, 245, 0.08)',
  },
});
