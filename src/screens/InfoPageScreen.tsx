import React, { useRef, useEffect } from 'react';
import {
    View,
    Text,
    ScrollView,
    StyleSheet,
    Animated,
    Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from '../theme';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { getPrivacyPolicy, getTermsOfService } from '../content/legal';

type PageType = 'help' | 'terms' | 'privacy';

interface Props {
    page: PageType;
    onBack: () => void;
    supportEmail: string;
}

const PAGE_DATA: Record<PageType, { title: string; icon: keyof typeof Ionicons.glyphMap }> = {
    help: { title: 'Help & Support', icon: 'help-circle-outline' },
    terms: { title: 'Terms of Service', icon: 'document-text-outline' },
    privacy: { title: 'Privacy Policy', icon: 'shield-outline' },
};

export function InfoPageScreen({ page, onBack, supportEmail }: Props) {
    const fade = useRef(new Animated.Value(0)).current;
    const slide = useRef(new Animated.Value(20)).current;

    useEffect(() => {
        Animated.parallel([
            Animated.timing(fade, { toValue: 1, duration: 350, useNativeDriver: true }),
            Animated.spring(slide, { toValue: 0, useNativeDriver: true, speed: 14, bounciness: 6 }),
        ]).start();
    }, [fade, slide]);

    const { title, icon } = PAGE_DATA[page];

    return (
        <View style={styles.container}>
            <View style={styles.topRow}>
                <AnimatedPressable onPress={onBack} style={styles.backBtn} scaleDown={0.88} accessibilityRole="button" accessibilityLabel="Go back">
                    <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
                </AnimatedPressable>
                <Text style={styles.pageTitle}>{title}</Text>
                <View style={{ width: 42 }} />
            </View>

            <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                <Animated.View style={{ opacity: fade, transform: [{ translateY: slide }] }}>

                    {/* Page Icon */}
                    <View style={styles.heroIcon}>
                        <Ionicons name={icon} size={40} color={colors.maroon} />
                    </View>

                    {page === 'help' && (
                        <>
                            <Text style={styles.heading}>How can we help?</Text>
                            <Text style={styles.paragraph}>
                                Citadel is built to make studying easier and more collaborative. If you're having any issues, we're here to help!
                            </Text>

                            <View style={styles.card}>
                                <View style={styles.faqItem}>
                                    <Text style={styles.faqQ}>How do I create a class?</Text>
                                    <Text style={styles.faqA}>Tap the "Add a Class" card on the home screen. Search your school to join a class, add from your schedule, or create a new one with a name and block.</Text>
                                </View>
                                <View style={styles.separator} />
                                <View style={styles.faqItem}>
                                    <Text style={styles.faqQ}>How do I invite classmates?</Text>
                                    <Text style={styles.faqA}>Open any class → tap "Invite" → share your class code. They can join by entering the code on their home screen.</Text>
                                </View>
                                <View style={styles.separator} />
                                <View style={styles.faqItem}>
                                    <Text style={styles.faqQ}>Can I upload notes from my phone?</Text>
                                    <Text style={styles.faqA}>Yes! Open a class → go to a unit section → tap "Add Note". You can upload from your files tab or scan directly from your camera.</Text>
                                </View>
                                <View style={styles.separator} />
                                <View style={styles.faqItem}>
                                    <Text style={styles.faqQ}>How do I add a friend?</Text>
                                    <Text style={styles.faqA}>Go to the Friends tab → tap "Discover" → browse suggested classmates and send a friend request!</Text>
                                </View>
                            </View>

                            <Text style={styles.subheading}>Still need help?</Text>
                            <Text style={styles.paragraph}>
                                Send us an email and we'll get back to you as soon as possible.
                            </Text>

                            <AnimatedPressable
                                style={styles.emailBtn}
                                onPress={() => Linking.openURL(`mailto:${supportEmail}`)}
                                scaleDown={0.96}
                            >
                                <Ionicons name="mail" size={18} color="white" />
                                <Text style={styles.emailBtnText}>{supportEmail}</Text>
                            </AnimatedPressable>
                        </>
                    )}

                    {page === 'terms' && (() => {
                        const doc = getTermsOfService(supportEmail);
                        return (
                            <>
                                <Text style={styles.heading}>{doc.title}</Text>
                                <Text style={styles.metaDate}>{doc.lastUpdated}</Text>
                                <Text style={styles.paragraph}>{doc.intro}</Text>
                                {doc.sections.map((section, idx) => (
                                    <View key={idx}>
                                        <Text style={styles.subheading}>{section.title}</Text>
                                        {section.body && <Text style={styles.paragraph}>{section.body}</Text>}
                                        {section.bullets?.map((bullet, bIdx) => (
                                            <Text key={bIdx} style={styles.bulletItem}>•  {bullet}</Text>
                                        ))}
                                        {section.footer && <Text style={styles.paragraph}>{section.footer}</Text>}
                                    </View>
                                ))}
                            </>
                        );
                    })()}

                    {page === 'privacy' && (() => {
                        const doc = getPrivacyPolicy(supportEmail);
                        return (
                            <>
                                <Text style={styles.heading}>{doc.title}</Text>
                                <Text style={styles.metaDate}>{doc.lastUpdated}</Text>
                                <Text style={styles.paragraph}>{doc.intro}</Text>
                                {doc.sections.map((section, idx) => (
                                    <View key={idx}>
                                        <Text style={styles.subheading}>{section.title}</Text>
                                        {section.body && <Text style={styles.paragraph}>{section.body}</Text>}
                                        {section.bullets?.map((bullet, bIdx) => (
                                            <Text key={bIdx} style={styles.bulletItem}>•  {bullet}</Text>
                                        ))}
                                        {section.footer && <Text style={styles.paragraph}>{section.footer}</Text>}
                                    </View>
                                ))}
                            </>
                        );
                    })()}


                    <View style={{ height: 40 }} />
                </Animated.View>
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#FFF8F2' },
    scroll: { flex: 1 },
    scrollContent: { paddingBottom: 40 },

    topRow: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, paddingTop: 56, paddingBottom: 16,
    },
    backBtn: {
        width: 42, height: 42, borderRadius: 16, backgroundColor: 'white',
        alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#F0E0D0',
    },
    pageTitle: { fontSize: 20, fontFamily: fonts.bold, color: colors.textPrimary },

    heroIcon: {
        alignSelf: 'center', width: 72, height: 72, borderRadius: 28,
        backgroundColor: `${colors.maroon}12`, alignItems: 'center', justifyContent: 'center',
        marginBottom: 20, marginTop: 8,
    },

    heading: {
        fontSize: 22, fontFamily: fonts.bold, color: colors.textPrimary,
        textAlign: 'center', marginBottom: 12, paddingHorizontal: 20,
    },
    subheading: {
        fontSize: 16, fontFamily: fonts.bold, color: colors.textPrimary,
        marginTop: 20, marginBottom: 6, paddingHorizontal: 24,
    },
    paragraph: {
        fontSize: 14, fontFamily: fonts.regular, color: colors.textSecondary,
        lineHeight: 22, paddingHorizontal: 24, marginBottom: 4,
    },
    metaDate: {
        fontSize: 12, fontFamily: fonts.medium, color: colors.textTertiary,
        textAlign: 'center', marginBottom: 16,
    },
    bulletItem: {
        fontSize: 14, fontFamily: fonts.regular, color: colors.textSecondary,
        lineHeight: 22, paddingHorizontal: 32, marginBottom: 4,
    },
    linkText: {
        color: colors.maroon, textDecorationLine: 'underline' as const,
    },

    card: {
        backgroundColor: 'white', borderRadius: 20, marginHorizontal: 20,
        borderWidth: 2, borderColor: '#F0E0D0', overflow: 'hidden', marginTop: 8,
    },
    separator: { height: 1, backgroundColor: '#F0E0D0', marginLeft: 16 },

    faqItem: { paddingHorizontal: 16, paddingVertical: 14 },
    faqQ: { fontSize: 14, fontFamily: fonts.bold, color: colors.textPrimary, marginBottom: 4 },
    faqA: { fontSize: 13, fontFamily: fonts.regular, color: colors.textSecondary, lineHeight: 20 },

    emailBtn: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
        gap: 10, marginHorizontal: 24, marginTop: 16, height: 50,
        borderRadius: 18, backgroundColor: colors.maroon,
    },
    emailBtnText: { fontSize: 14, fontFamily: fonts.bold, color: 'white' },
});
