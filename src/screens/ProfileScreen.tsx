import React, { useCallback, useState, useRef, useEffect } from 'react';
import {
    ActionSheetIOS,
    View,
    Text,
    TextInput,
    TouchableOpacity,
    ScrollView,
    Image,
    StyleSheet,
    Alert,
    Animated,
    ActivityIndicator,
    Modal,
    Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { colors, fonts } from '../theme';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { GlassIconButton } from '../components/GlassIconButton';
import { SheetHeader } from '../components/SheetHeader';
import { SchoolPicker } from '../components/SchoolPicker';
import { PermissionDeniedBanner } from '../components/PermissionDeniedBanner';
import { tap, select, success, warning, error as hapticError } from '../utils/haptics';

import { supabase } from '../lib/supabase';
import { invokeDeleteAccount } from '../lib/deleteAccount';
import { uploadAvatar, deleteUserNotes } from '../lib/storage';
import { appendUserSchools } from '../lib/schoolUtils';
import type { UserData, ClassData, FriendData } from '../types';
import { Session } from '@supabase/supabase-js';

interface Props {
    userData: UserData;
    onUpdateProfile: (updates: Partial<UserData>) => Promise<void>;
    onBack: () => void;
    onLogout: () => void;
    onRequireSignIn?: (message?: string) => void | Promise<void>;
    onDeleteAccountStart?: () => void;
    onDeleteAccountEnd?: () => void;
    onDeleteAccountSuccess?: () => void | Promise<void>;
    classes: ClassData[];
    friends?: FriendData[];
    session: Session | null;
    onPersonOpen?: (person: FriendData) => void;
    onInfoPage?: (page: 'help' | 'terms' | 'privacy') => void;

    onShareApp?: () => void;
    onShowTipsAgain?: () => void | Promise<void>;
    onSchoolOpen?: (schoolName: string) => void;
}

export function ProfileScreen({
    userData,
    onUpdateProfile,
    onBack,
    onLogout,
    onRequireSignIn,
    onDeleteAccountStart,
    onDeleteAccountEnd,
    onDeleteAccountSuccess,
    classes,
    session,
    onPersonOpen,
    onInfoPage,

    onShareApp,
    onShowTipsAgain,
    onSchoolOpen,
    friends = [],
}: Props) {
    const insets = useSafeAreaInsets();
    const [editName, setEditName] = useState(userData.name || '');
    const [editUsername, setEditUsername] = useState(userData.username || '');
    const [editEmail, setEditEmail] = useState(userData.email || '');
    const [editGrade, setEditGrade] = useState(userData.grade || '');
    const [showAddSchoolModal, setShowAddSchoolModal] = useState(false);
    const [addSchoolModalKey, setAddSchoolModalKey] = useState(0);
    const [pendingSchools, setPendingSchools] = useState<string[]>([]);
    type EditableField = 'name' | 'username' | 'email' | 'grade';
    const [editingField, setEditingField] = useState<EditableField | null>(null);
    const [editError, setEditError] = useState<string | null>(null);
    const [savingField, setSavingField] = useState(false);

    const [uploadingAvatar, setUploadingAvatar] = useState(false);
    const [pickingImage, setPickingImage] = useState(false);
    const [photoPermissionMsg, setPhotoPermissionMsg] = useState<string | null>(null);
    const [tipsResetNote, setTipsResetNote] = useState(false);
    const [deletingAccount, setDeletingAccount] = useState(false);
    const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
    const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
    const usernameTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);



    // Entrance animation
    const headerFade = useRef(new Animated.Value(0)).current;
    const headerSlide = useRef(new Animated.Value(-30)).current;
    const contentFade = useRef(new Animated.Value(0)).current;
    const contentSlide = useRef(new Animated.Value(20)).current;

    useEffect(() => {
        Animated.parallel([
            Animated.timing(headerFade, { toValue: 1, duration: 250, useNativeDriver: true }),
            Animated.spring(headerSlide, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 4 }),
            Animated.timing(contentFade, { toValue: 1, duration: 250, useNativeDriver: true }),
            Animated.spring(contentSlide, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 4 }),
        ]).start();
    }, [headerFade, headerSlide, contentFade, contentSlide]);

    // Check username uniqueness
    useEffect(() => {
        if (editingField !== 'username') {
            setUsernameStatus('idle');
            return;
        }

        if (usernameTimerRef.current) clearTimeout(usernameTimerRef.current);

        const trimmed = editUsername.trim().toLowerCase();
        if (trimmed.length < 3) {
            setUsernameStatus('idle');
            return;
        }

        if (trimmed === userData.username) {
            setUsernameStatus('available');
            return;
        }

        setUsernameStatus('checking');
        usernameTimerRef.current = setTimeout(async () => {
            try {
                const { data, error } = await supabase
                    .from('profiles')
                    .select('username')
                    .eq('username', trimmed)
                    .maybeSingle();

                if (error) {
                    setUsernameStatus('idle');
                    return;
                }
                setUsernameStatus(data ? 'taken' : 'available');
            } catch {
                setUsernameStatus('idle');
            }
        }, 500);

        return () => {
            if (usernameTimerRef.current) clearTimeout(usernameTimerRef.current);
        };
    }, [editUsername, editingField, userData.username]);

    const handlePickedImage = async (uri: string) => {
        if (session?.user?.id) {
            setUploadingAvatar(true);
            const publicUrl = await uploadAvatar(session.user.id, uri);
            setUploadingAvatar(false);

            if (publicUrl) {
                try {
                    await onUpdateProfile({ profilePicture: publicUrl });
                } catch (err: any) {
                    hapticError();
                    Alert.alert('Couldn’t Save Photo', err?.message || 'Please try again.');
                }
            } else {
                Alert.alert('Upload Failed', 'There was an error uploading your profile picture.');
            }
        } else {
            try {
                await onUpdateProfile({ profilePicture: uri });
            } catch (err: any) {
                hapticError();
                Alert.alert('Couldn’t Save Photo', err?.message || 'Please try again.');
            }
        }
    };

    const pickFromLibrary = async () => {
        setPhotoPermissionMsg(null);
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
            setPhotoPermissionMsg('Photo library access is off. Turn it on in Settings.');
            return;
        }
        setPickingImage(true);
        try {
            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ['images'],
                allowsEditing: true,
                aspect: [1, 1],
                quality: 0.7,
                allowsMultipleSelection: false,
            });
            if (!result.canceled && result.assets[0]?.uri) {
                await handlePickedImage(result.assets[0].uri);
            }
        } finally {
            setPickingImage(false);
        }
    };

    const takePhoto = async () => {
        setPhotoPermissionMsg(null);
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
            setPhotoPermissionMsg('Camera access is off. Turn it on in Settings.');
            return;
        }
        const result = await ImagePicker.launchCameraAsync({
            allowsEditing: true,
            aspect: [1, 1],
            quality: 0.7,
            cameraType: ImagePicker.CameraType.front,
        });
        if (!result.canceled && result.assets[0]?.uri) {
            await handlePickedImage(result.assets[0].uri);
        }
    };

    const pickProfilePicture = () => {
        Alert.alert(
            'Profile Photo',
            'How would you like to add your photo?',
            [
                { text: 'Take Photo', onPress: takePhoto },
                { text: 'Choose from Library', onPress: pickFromLibrary },
                { text: 'Cancel', style: 'cancel' },
            ]
        );
    };

    // === Saved banner feedback ===
    const [savedBanner, setSavedBanner] = useState(false);
    const bannerSlide = useRef(new Animated.Value(-50)).current;
    const bannerOpacity = useRef(new Animated.Value(0)).current;

    const showSavedBanner = useCallback(() => {
        setSavedBanner(true);
        bannerSlide.setValue(-40);
        bannerOpacity.setValue(0);
        Animated.parallel([
            Animated.spring(bannerSlide, { toValue: 0, useNativeDriver: true, speed: 16, bounciness: 10 }),
            Animated.timing(bannerOpacity, { toValue: 1, duration: 200, useNativeDriver: true }),
        ]).start();
        setTimeout(() => {
            Animated.parallel([
                Animated.timing(bannerOpacity, { toValue: 0, duration: 250, useNativeDriver: true }),
                Animated.timing(bannerSlide, { toValue: -30, duration: 250, useNativeDriver: true }),
            ]).start(() => setSavedBanner(false));
        }, 1600);
    }, [bannerSlide, bannerOpacity]);

    const openEditField = useCallback((field: EditableField) => {
        setEditName(userData.name || '');
        setEditUsername(userData.username || '');
        setEditEmail(userData.email || '');
        setEditGrade(userData.grade || '');
        setEditError(null);
        setSavingField(false);
        setEditingField(field);
    }, [userData.name, userData.username, userData.email, userData.grade]);

    const saveField = useCallback(async (field: EditableField) => {
        if (savingField) return;
        setEditError(null);

        if (field === 'name') {
            const trimmed = editName.trim();
            if (!trimmed || trimmed === (userData.name || '').trim()) return;
            setSavingField(true);
            try {
                await onUpdateProfile({ name: trimmed });
                success();
                setEditingField(null);
                showSavedBanner();
            } catch (err: any) {
                hapticError();
                setEditError(err?.message || 'Could not update name. Please try again.');
            } finally {
                setSavingField(false);
            }
            return;
        }

        if (field === 'username') {
            const cleaned = editUsername.trim().toLowerCase();
            if (
                cleaned.length < 3 ||
                cleaned === (userData.username || '').trim().toLowerCase() ||
                usernameStatus === 'taken' ||
                usernameStatus === 'checking'
            ) {
                return;
            }
            setSavingField(true);
            try {
                await onUpdateProfile({ username: cleaned });
                success();
                setEditingField(null);
                showSavedBanner();
            } catch (err: any) {
                hapticError();
                setEditError(err?.message || 'Could not update username. Please try again.');
            } finally {
                setSavingField(false);
            }
            return;
        }

        if (field === 'email') {
            const newEmail = editEmail.trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail) || newEmail === (userData.email || '').trim().toLowerCase()) {
                return;
            }
            setSavingField(true);
            try {
                const { error } = await supabase.auth.updateUser({ email: newEmail });
                if (error) {
                    hapticError();
                    setEditError(error.message || 'Could not update email. Please try again.');
                    return;
                }
                success();
                setEditingField(null);
                showSavedBanner();
                Alert.alert(
                    'Check Your Inbox',
                    'We sent a confirmation link to your new email address. Please confirm it to complete the change.'
                );
            } catch (err: any) {
                hapticError();
                setEditError(err?.message || 'Something went wrong. Please try again.');
            } finally {
                setSavingField(false);
            }
            return;
        }

        if (field === 'grade') {
            const trimmed = editGrade.trim();
            if (trimmed === (userData.grade || '').trim()) return;
            setSavingField(true);
            try {
                await onUpdateProfile({ grade: trimmed });
                success();
                setEditingField(null);
                showSavedBanner();
            } catch (err: any) {
                hapticError();
                setEditError(err?.message || 'Could not update grade. Please try again.');
            } finally {
                setSavingField(false);
            }
        }
    }, [savingField, editName, editUsername, editEmail, editGrade, usernameStatus, userData.name, userData.username, userData.email, userData.grade, onUpdateProfile, showSavedBanner]);

    const openAddSchoolModal = useCallback(() => {
        setPendingSchools([]);
        setAddSchoolModalKey((k) => k + 1);
        setShowAddSchoolModal(true);
    }, []);

    const closeAddSchoolModal = useCallback(() => {
        setPendingSchools([]);
        setShowAddSchoolModal(false);
    }, []);

    const handleAddPickedSchool = useCallback((name: string) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        const existing = userData.schools || [];
        if (existing.some((s) => s.toLowerCase() === trimmed.toLowerCase())) return;
        setPendingSchools((prev) =>
            prev.some((s) => s.toLowerCase() === trimmed.toLowerCase()) ? prev : [...prev, trimmed]
        );
    }, [userData.schools]);

    const handleRemovePickedSchool = useCallback((name: string) => {
        setPendingSchools((prev) => prev.filter((s) => s.toLowerCase() !== name.toLowerCase()));
    }, []);

    const saveAddedSchools = useCallback(async () => {
        const merged = appendUserSchools(
            userData.schools || [],
            pendingSchools,
            userData.primarySchool
        );
        if (merged.addedCount === 0) {
            closeAddSchoolModal();
            return;
        }
        try {
            await onUpdateProfile({
                schools: merged.schools,
                primarySchool: merged.primarySchool,
            });
            success();
            setPendingSchools([]);
            setShowAddSchoolModal(false);
        } catch (err: any) {
            hapticError();
            Alert.alert('Couldn’t Update Schools', err?.message || 'Please try again.');
        }
    }, [userData.schools, userData.primarySchool, pendingSchools, onUpdateProfile, closeAddSchoolModal]);

    const handleLogout = () => {
        warning();
        Alert.alert('Log Out', 'Are you sure you want to log out?', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Log Out', style: 'destructive', onPress: onLogout },
        ]);
    };

    const handleDeleteAccount = () => {
        warning();
        Alert.alert(
            'Delete Account',
            'This will permanently delete your account and all your data. This action cannot be undone.',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete My Account',
                    style: 'destructive',
                    onPress: () => {
                        Alert.alert(
                            'Are you absolutely sure?',
                            'All your classes, notes, messages, and profile data will be permanently deleted.',
                            [
                                { text: 'Go Back', style: 'cancel' },
                                {
                                    text: 'Yes, Delete Everything',
                                    style: 'destructive',
                                    onPress: async () => {
                                        if (deletingAccount) return;
                                        setDeleteAccountError(null);
                                        setDeletingAccount(true);
                                        onDeleteAccountStart?.();
                                        try {
                                            const res = await invokeDeleteAccount();
                                            if (!res.success) {
                                                onDeleteAccountEnd?.();
                                                hapticError();
                                                if (res.requiresSignIn) {
                                                    console.log('Account deletion failed:', res.step, res.error);
const msg = res.step === 'auth' ? 'Please sign in again to delete your account.' : "We couldn't delete your account. Please try again.";
                                                    setDeleteAccountError(msg);
                                                    if (onRequireSignIn) {
                                                        await onRequireSignIn(msg);
                                                    }
                                                    return;
                                                }
                                                console.log('Account deletion failed:', {
                                                    status: res.status,
                                                    step: res.step,
                                                    error: res.error,
                                                });
                                                setDeleteAccountError("We couldn't delete your account. Please try again.");
                                                return;
                                            }
                                            if (onDeleteAccountSuccess) {
                                                await onDeleteAccountSuccess();
                                            } else {
                                                await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
                                                onLogout();
                                            }
                                        } catch (e: any) {
                                            onDeleteAccountEnd?.();
                                            console.log('Account deletion error:', e);
                                            hapticError();
                                            setDeleteAccountError("We couldn't delete your account. Please try again.");
                                        } finally {
                                            setDeletingAccount(false);
                                        }
                                    },
                                },
                            ]
                        );
                    },
                },
            ]
        );
    };

    // Fetch real schoolmates from Supabase (including self for accurate count)
    const [schoolmates, setSchoolmates] = useState<{id: string; name: string; color: string; status: 'online' | 'studying' | 'offline'; schoolList: string[]; avatarUrl?: string | null; isMe?: boolean}[]>([]);
    useEffect(() => {
        if (!userData.schools || userData.schools.length === 0 || !session?.user?.id) return;
        (async () => {
            try {
                // Fetch only profiles from the user's schools
                const schoolPromises = userData.schools.map(async (s) => {
                    const { data: bySchool } = await supabase
                        .from('profiles')
                        .select('id, username, display_name, school, schools, avatar_url')
                        .eq('school', s);
                    const { data: bySchools } = await supabase
                        .from('profiles')
                        .select('id, username, display_name, school, schools, avatar_url')
                        .contains('schools', [s]);
                    return [...(bySchool || []), ...(bySchools || [])];
                });
                const fetched = (await Promise.all(schoolPromises)).flat();
                const seen = new Set<string>();
                const data = fetched.filter(p => {
                    if (seen.has(p.id)) return false;
                    seen.add(p.id);
                    return true;
                });
                if (data) {
                    const mySchoolsLower = userData.schools.map(s => s.toLowerCase());
                    const matching = data.filter((p: any) => {
                        const displayName = (p?.display_name || p?.username || '').trim();
                        if (!p?.id || !displayName) return false;
                        const personSchools: string[] = Array.isArray(p.schools) ? p.schools : (p.school ? [p.school] : []);
                        return personSchools.some(s => mySchoolsLower.includes(s.toLowerCase()));
                    });
                    setSchoolmates(matching.map((p: any) => ({
                        id: p.id,
                        name: (p.display_name || p.username).trim(),
                        color: '#E0E7FF',
                        status: 'offline' as const,
                        schoolList: Array.isArray(p.schools) ? p.schools : (p.school ? [p.school] : []),
                        avatarUrl: p.avatar_url || null,
                        isMe: p.id === session.user.id,
                    })));
                }
            } catch (e) {
                console.log('Error fetching schoolmates:', e);
            }
        })();
    }, [userData.schools, session?.user?.id]);

    const totalDocs = classes.reduce((a, c) => a + c.documents, 0);
    const totalFiles = classes.reduce((a, c) => a + c.files.length, 0);

    return (
        <View style={styles.container}>
            <ScrollView style={styles.scroll} contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + 8 }]} showsVerticalScrollIndicator={false}>

                {/* Header */}
                <Animated.View style={{ opacity: headerFade, transform: [{ translateY: headerSlide }] }}>
                    <View style={styles.topRow}>
                        <View style={{ width: 44 }} />
                        <Text style={styles.pageTitle}>Profile</Text>
                        <View style={{ width: 44 }} />
                    </View>

                    {/* Avatar & Basic Info */}
                    <View style={styles.avatarSection}>
                        <TouchableOpacity style={styles.avatarWrap} onPress={pickProfilePicture} disabled={uploadingAvatar} accessibilityRole="button" accessibilityLabel="Change profile picture">
                            {userData.profilePicture ? (
                                <Image source={{ uri: userData.profilePicture }} style={styles.avatar} />
                            ) : (
                                <View style={styles.avatarPlaceholder}>
                                    <Ionicons name="person" size={44} color="white" />
                                </View>
                            )}
                            {uploadingAvatar ? (
                                <View style={styles.avatarLoadingOverlay}>
                                    <ActivityIndicator size="small" color="white" />
                                </View>
                            ) : (
                                <View style={styles.cameraBadge}>
                                    <Ionicons name="camera" size={14} color="white" />
                                </View>
                            )}
                        </TouchableOpacity>
                        <Text style={styles.displayName}>{userData.name || 'Student'}</Text>
                        <Text style={styles.displaySub}>
                            {userData.username ? `${userData.username} • ` : ''}{userData.primarySchool || 'Add your school'}
                        </Text>
                        <PermissionDeniedBanner
                            message={photoPermissionMsg}
                            style={{ marginTop: 12, alignSelf: 'stretch' }}
                        />
                    </View>

                    {/* Quick Stats */}
                    <View style={styles.statsRow}>
                        <View style={styles.statItem}>
                            <Text style={styles.statValue}>{classes.length}</Text>
                            <Text style={styles.statLabel}>Classes</Text>
                        </View>
                        <View style={styles.statDivider} />
                        <View style={styles.statItem}>
                            <Text style={styles.statValue}>{totalDocs}</Text>
                            <Text style={styles.statLabel}>Documents</Text>
                        </View>
                        <View style={styles.statDivider} />
                        <View style={styles.statItem}>
                            <Text style={styles.statValue}>{totalFiles}</Text>
                            <Text style={styles.statLabel}>Files</Text>
                        </View>
                        <View style={styles.statDivider} />
                        <View style={styles.statItem}>
                            <Text style={styles.statValue}>{friends.length}</Text>
                            <Text style={styles.statLabel}>Friends</Text>
                        </View>
                    </View>
                </Animated.View>

                {/* Content */}
                <Animated.View style={{ opacity: contentFade, transform: [{ translateY: contentSlide }] }}>

                    {/* Profile Info Section */}
                    <Text style={styles.sectionTitle}>Personal Info</Text>
                    <View style={styles.card}>

                        {/* Name */}
                        <TouchableOpacity style={styles.infoRow} onPress={() => openEditField('name')} accessibilityRole="button" accessibilityLabel="Edit name">
                            <View style={styles.infoIcon}><Ionicons name="person-outline" size={18} color={colors.maroon} /></View>
                            <View style={styles.infoContent}>
                                <Text style={styles.infoLabel}>Name</Text>
                                <Text style={styles.infoValue}>{userData.name || 'Not set'}</Text>
                            </View>
                            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>

                        <View style={styles.separator} />

                        {/* Username */}
                        <TouchableOpacity style={styles.infoRow} onPress={() => openEditField('username')} accessibilityRole="button" accessibilityLabel="Edit username">
                            <View style={styles.infoIcon}><Ionicons name="at-outline" size={18} color={colors.maroon} /></View>
                            <View style={styles.infoContent}>
                                <Text style={styles.infoLabel}>Username</Text>
                                <Text style={styles.infoValue}>{userData.username ? `@${userData.username}` : 'Not set'}</Text>
                            </View>
                            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>

                        <View style={styles.separator} />

                        {/* Email */}
                        <TouchableOpacity style={styles.infoRow} onPress={() => openEditField('email')} accessibilityRole="button" accessibilityLabel="Edit email">
                            <View style={styles.infoIcon}><Ionicons name="mail-outline" size={18} color={colors.maroon} /></View>
                            <View style={styles.infoContent}>
                                <Text style={styles.infoLabel}>Email</Text>
                                <Text style={styles.infoValue}>{userData.email || 'Not set'}</Text>
                            </View>
                            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>

                        <View style={styles.separator} />

                        {/* Grade */}
                        <TouchableOpacity style={styles.infoRow} onPress={() => openEditField('grade')} accessibilityRole="button" accessibilityLabel="Edit grade">
                            <View style={styles.infoIcon}><Ionicons name="school-outline" size={18} color={colors.maroon} /></View>
                            <View style={styles.infoContent}>
                                <Text style={styles.infoLabel}>Grade / Year</Text>
                                <Text style={styles.infoValue}>{userData.grade || 'Not set'}</Text>
                            </View>
                            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>

                        <View style={styles.separator} />

                        {/* Schools (Multi-School) */}
                        <View style={styles.infoRow}>
                            <View style={styles.infoIcon}><Ionicons name="business-outline" size={18} color={colors.maroon} /></View>
                            <View style={[styles.infoContent, { flex: 1 }]}>
                                <Text style={styles.infoLabel}>Schools</Text>
                                {userData.schools && userData.schools.length > 0 ? (
                                    <>
                                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                                            {userData.schools.map((s) => (
                                                <TouchableOpacity
                                                    key={s}
                                                    onLongPress={() => {
                                                        const isOnlySchool = userData.schools.length <= 1;
                                                        tap('medium');
                                                        const setAsPrimary = async () => {
                                                            try {
                                                                await onUpdateProfile({
                                                                    primarySchool: s,
                                                                    schools: [s, ...userData.schools.filter((x) => x !== s)],
                                                                });
                                                            } catch (err: any) {
                                                                hapticError();
                                                                Alert.alert('Couldn’t Update Schools', err?.message || 'Please try again.');
                                                            }
                                                        };
                                                        const removeSchool = async () => {
                                                            const remaining = userData.schools.filter((x) => x !== s);
                                                            if (remaining.length === 0) return;
                                                            const nextPrimary =
                                                                userData.primarySchool === s
                                                                    ? remaining[0]
                                                                    : userData.primarySchool && remaining.includes(userData.primarySchool)
                                                                    ? userData.primarySchool
                                                                    : remaining[0];
                                                            try {
                                                                await onUpdateProfile({
                                                                    schools: remaining,
                                                                    primarySchool: nextPrimary,
                                                                });
                                                            } catch (err: any) {
                                                                hapticError();
                                                                Alert.alert('Couldn’t Update Schools', err?.message || 'Please try again.');
                                                            }
                                                        };

                                                        if (Platform.OS === 'ios') {
                                                            if (isOnlySchool) {
                                                                ActionSheetIOS.showActionSheetWithOptions(
                                                                    {
                                                                        title: s,
                                                                        options: ['Set as Primary', 'Cancel'],
                                                                        cancelButtonIndex: 1,
                                                                    },
                                                                    (buttonIndex) => {
                                                                        if (buttonIndex === 0) setAsPrimary();
                                                                    }
                                                                );
                                                            } else {
                                                                ActionSheetIOS.showActionSheetWithOptions(
                                                                    {
                                                                        title: s,
                                                                        options: ['Set as Primary', 'Remove', 'Cancel'],
                                                                        destructiveButtonIndex: 1,
                                                                        cancelButtonIndex: 2,
                                                                    },
                                                                    (buttonIndex) => {
                                                                        if (buttonIndex === 0) setAsPrimary();
                                                                        else if (buttonIndex === 1) removeSchool();
                                                                    }
                                                                );
                                                            }
                                                        } else {
                                                            Alert.alert(
                                                                s,
                                                                'What would you like to do?',
                                                                isOnlySchool
                                                                    ? [
                                                                          { text: 'Set as Primary', onPress: setAsPrimary },
                                                                          { text: 'Cancel', style: 'cancel' },
                                                                      ]
                                                                    : [
                                                                          { text: 'Set as Primary', onPress: setAsPrimary },
                                                                          { text: 'Remove', style: 'destructive', onPress: removeSchool },
                                                                          { text: 'Cancel', style: 'cancel' },
                                                                      ]
                                                            );
                                                        }
                                                    }}
                                                    onPress={() => onSchoolOpen?.(s)}
                                                    style={{
                                                        flexDirection: 'row', alignItems: 'center', gap: 6,
                                                        backgroundColor: s === userData.primarySchool ? `${colors.maroon}14` : '#F3F4F6',
                                                        borderRadius: 12, paddingHorizontal: 12, paddingVertical: 7,
                                                        borderWidth: 1.5, borderColor: s === userData.primarySchool ? colors.maroon : '#E5E7EB',
                                                    }}
                                                >
                                                    <Ionicons name="school" size={13} color={s === userData.primarySchool ? colors.maroon : '#6B7280'} />
                                                    <Text style={{ fontSize: 13, fontFamily: fonts.semiBold, color: s === userData.primarySchool ? colors.maroon : '#374151' }}>{s}</Text>
                                                    {s === userData.primarySchool && (
                                                        <View style={{ backgroundColor: colors.maroon, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 }}>
                                                            <Text style={{ fontSize: 8, fontFamily: fonts.bold, color: 'white' }}>PRIMARY</Text>
                                                        </View>
                                                    )}
                                                </TouchableOpacity>
                                            ))}
                                        </View>
                                        <TouchableOpacity
                                            onPress={openAddSchoolModal}
                                            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}
                                        >
                                            <Ionicons name="add-circle-outline" size={18} color={colors.maroon} />
                                            <Text style={{ fontSize: 13, fontFamily: fonts.semiBold, color: colors.maroon }}>Add School</Text>
                                        </TouchableOpacity>
                                        <Text
                                            style={{
                                                fontSize: 13,
                                                fontFamily: fonts.regular,
                                                color: colors.textSecondary,
                                                marginTop: 6,
                                            }}
                                        >
                                            {userData.schools.length === 1
                                                ? 'You need at least one school. Add another to remove this one.'
                                                : 'Long press a school to set as primary or remove'}
                                        </Text>
                                    </>
                                ) : (
                                    <View style={{ marginTop: 4 }}>
                                        <Text style={styles.infoValue}>No schools added</Text>
                                        <TouchableOpacity
                                            onPress={openAddSchoolModal}
                                            accessibilityRole="button"
                                            accessibilityLabel="Add School"
                                            style={{
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                alignSelf: 'flex-start',
                                                gap: 6,
                                                marginTop: 10,
                                                minHeight: 44,
                                                paddingHorizontal: 14,
                                                paddingVertical: 10,
                                                borderRadius: 12,
                                                backgroundColor: `${colors.maroon}14`,
                                            }}
                                        >
                                            <Ionicons name="add-circle-outline" size={18} color={colors.maroon} />
                                            <Text style={{ fontSize: 14, fontFamily: fonts.semiBold, color: colors.maroon }}>Add School</Text>
                                        </TouchableOpacity>
                                    </View>
                                )}
                            </View>
                        </View>
                    </View>

                    {/* People at your schools — Redesigned */}
                    {userData.schools && userData.schools.length > 0 ? (
                        <>
                            <Text style={[styles.sectionTitle, { marginTop: 24 }]}>Your Schools</Text>
                            {userData.schools.map((schoolName) => {
                                const membersAtSchool = schoolmates.filter(p => 
                                    p.schoolList.some(s => s.toLowerCase() === schoolName.toLowerCase())
                                );
                                const totalCount = membersAtSchool.length;
                                const otherMembers = membersAtSchool.filter(m => !m.isMe);
                                return (
                                    <TouchableOpacity
                                        key={schoolName}
                                        style={{
                                            backgroundColor: 'white', borderRadius: 20, padding: 16,
                                            marginHorizontal: 24, marginBottom: 10,
                                            borderWidth: 1.5, borderColor: schoolName === userData.primarySchool ? colors.maroon : '#F0E0D0',
                                            flexDirection: 'row', alignItems: 'center', gap: 14,
                                        }}
                                        onPress={() => onSchoolOpen?.(schoolName)}
                                        activeOpacity={0.7}
                                    >
                                        <View style={{
                                            width: 48, height: 48, borderRadius: 16,
                                            backgroundColor: schoolName === userData.primarySchool ? `${colors.maroon}18` : '#F3F4F6',
                                            alignItems: 'center', justifyContent: 'center',
                                        }}>
                                            <Ionicons name="school" size={22} color={schoolName === userData.primarySchool ? colors.maroon : '#6B7280'} />
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={{ fontSize: 15, fontFamily: fonts.bold, color: colors.textPrimary, marginBottom: 2 }}>{schoolName}</Text>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                {otherMembers.slice(0, 3).map((m, idx) => (
                                                    <View key={m.id} style={{
                                                        width: 22, height: 22, borderRadius: 11,
                                                        backgroundColor: '#E0E7FF', alignItems: 'center', justifyContent: 'center',
                                                        marginLeft: idx > 0 ? -8 : 0, borderWidth: 2, borderColor: 'white',
                                                        overflow: 'hidden',
                                                    }}>
                                                        {m.avatarUrl ? (
                                                            <Image source={{ uri: m.avatarUrl }} style={{ width: 22, height: 22, borderRadius: 11 }} />
                                                        ) : (
                                                            <Ionicons name="person" size={10} color="#6366f1" />
                                                        )}
                                                    </View>
                                                ))}
                                                <Text style={{ fontSize: 12, fontFamily: fonts.medium, color: colors.textSecondary }}>
                                                    {totalCount > 0 ? `${totalCount} member${totalCount > 1 ? 's' : ''} (incl. you)` : 'No members yet'}
                                                </Text>
                                            </View>
                                        </View>
                                        <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                                    </TouchableOpacity>
                                );
                            })}
                        </>
                    ) : null}

                    {/* Settings */}
                    <Text style={styles.sectionTitle}>Settings</Text>
                    <View style={styles.card}>
                        <TouchableOpacity
                            style={styles.menuRow}
                            onPress={async () => {
                                select();
                                await onShowTipsAgain?.();
                                setTipsResetNote(true);
                                showSavedBanner();
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="Show Tips Again"
                        >
                            <View style={styles.infoIcon}><Ionicons name="bulb-outline" size={18} color={colors.maroon} /></View>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.menuLabel}>Show Tips Again</Text>
                                {tipsResetNote && (
                                    <Text style={{ fontSize: 12, fontFamily: fonts.regular, color: colors.textSecondary, marginTop: 1 }}>
                                        Tips will appear as you visit each screen.
                                    </Text>
                                )}
                            </View>
                            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>
                    </View>

                    {/* More Options */}
                    <Text style={styles.sectionTitle}>Preferences & More</Text>
                    <View style={styles.card}>
                        <TouchableOpacity
                            style={styles.menuRow}
                            onPress={() => {
                                const isEnabled = !!userData.aiConsentAt;
                                if (isEnabled) {
                                    Alert.alert(
                                        'Google Gemini AI Features',
                                        'Disable AI features? Citadel will no longer send note photos or text to Google Gemini for smart scanning, auto-sorting, or quiz generation.',
                                        [
                                            { text: 'Cancel', style: 'cancel' },
                                            {
                                                text: 'Disable',
                                                style: 'destructive',
                                                onPress: async () => {
                                                    try {
                                                        const { data: authData } = await supabase.auth.getUser();
                                                        if (authData?.user?.id) {
                                                            await supabase.from('profiles').update({ ai_consent_at: null }).eq('id', authData.user.id);
                                                            await onUpdateProfile({ aiConsentAt: null });
                                                        }
                                                    } catch {}
                                                },
                                            },
                                        ]
                                    );
                                } else {
                                    Alert.alert(
                                        'Google Gemini AI Features',
                                        'To scan, merge, summarize, or make quizzes, Citadel sends the photos and note text you choose to Google Gemini. You can keep using Citadel without AI features.',
                                        [
                                            { text: 'Not now', style: 'cancel' },
                                            {
                                                text: 'Allow',
                                                onPress: async () => {
                                                    try {
                                                        const { data: authData } = await supabase.auth.getUser();
                                                        if (authData?.user?.id) {
                                                            const now = new Date().toISOString();
                                                            await supabase.from('profiles').update({ ai_consent_at: now }).eq('id', authData.user.id);
                                                            await onUpdateProfile({ aiConsentAt: now });
                                                        }
                                                    } catch {}
                                                },
                                            },
                                        ]
                                    );
                                }
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="Google Gemini AI Features"
                        >
                            <View style={styles.infoIcon}><Ionicons name="sparkles-outline" size={18} color={colors.maroon} /></View>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.menuLabel}>Google Gemini AI</Text>
                                <Text style={{ fontSize: 12, fontFamily: fonts.regular, color: colors.textSecondary, marginTop: 1 }}>
                                    {userData.aiConsentAt ? 'Enabled' : 'Disabled (Tap to manage)'}
                                </Text>
                            </View>
                            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>

                        <View style={styles.separator} />

                        <TouchableOpacity style={styles.menuRow} onPress={() => onInfoPage?.('help')} accessibilityRole="button" accessibilityLabel="Help and Support">
                            <View style={styles.infoIcon}><Ionicons name="help-circle-outline" size={18} color={colors.maroon} /></View>
                            <Text style={styles.menuLabel}>Help & Support</Text>
                            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>

                        <View style={styles.separator} />

                        <TouchableOpacity style={styles.menuRow} onPress={() => onInfoPage?.('terms')} accessibilityRole="button" accessibilityLabel="Terms of Service">
                            <View style={styles.infoIcon}><Ionicons name="document-text-outline" size={18} color={colors.maroon} /></View>
                            <Text style={styles.menuLabel}>Terms of Service</Text>
                            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>

                        <View style={styles.separator} />

                        <TouchableOpacity style={styles.menuRow} onPress={() => onInfoPage?.('privacy')} accessibilityRole="button" accessibilityLabel="Privacy Policy">
                            <View style={styles.infoIcon}><Ionicons name="shield-outline" size={18} color={colors.maroon} /></View>
                            <Text style={styles.menuLabel}>Privacy Policy</Text>
                            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>

                        <View style={styles.separator} />

                        <TouchableOpacity style={styles.menuRow} onPress={onShareApp} accessibilityRole="button" accessibilityLabel="Share with Friends">
                            <View style={styles.infoIcon}><Ionicons name="share-social-outline" size={18} color={colors.maroon} /></View>
                            <Text style={styles.menuLabel}>Share with Friends</Text>
                            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>
                    </View>

                    {/* Log Out */}
                    <AnimatedPressable style={styles.logoutBtn} onPress={handleLogout} scaleDown={0.96} accessibilityRole="button" accessibilityLabel="Log Out">
                        <Ionicons name="log-out-outline" size={18} color="#dc2626" />
                        <Text style={styles.logoutText}>Log Out</Text>
                    </AnimatedPressable>

                    {/* Delete Account */}
                    <TouchableOpacity
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 8,
                            marginTop: 20,
                            paddingVertical: 12,
                            opacity: deletingAccount ? 0.5 : 1,
                        }}
                        onPress={handleDeleteAccount}
                        disabled={deletingAccount}
                        accessibilityRole="button"
                        accessibilityLabel={deletingAccount ? 'Deleting' : 'Delete Account'}
                        accessibilityState={{ disabled: deletingAccount, busy: deletingAccount }}
                    >
                        {deletingAccount && <ActivityIndicator size="small" color={colors.textTertiary} />}
                        <Text style={{ fontSize: 13, fontFamily: fonts.medium, color: colors.textTertiary }}>
                            {deletingAccount ? 'Deleting…' : 'Delete Account'}
                        </Text>
                    </TouchableOpacity>
                    {deleteAccountError && (
                        <Text
                            style={{
                                fontSize: 13,
                                fontFamily: fonts.medium,
                                color: '#dc2626',
                                textAlign: 'center',
                                paddingHorizontal: 24,
                                marginTop: 4,
                                lineHeight: 18,
                            }}
                        >
                            {deleteAccountError}
                        </Text>
                    )}

                    {/* Version & College Board Disclaimer */}
                    <Text style={styles.versionText}>Citadel v1.0.0</Text>
                    <Text style={[styles.versionText, { fontSize: 11, marginTop: 4, paddingHorizontal: 30, lineHeight: 16 }]}>
                        AP and SAT are trademarks of the College Board, which is not affiliated with and does not endorse Citadel.
                    </Text>

                </Animated.View>
            </ScrollView>

            <View style={{ position: 'absolute', top: insets.top + 8, left: 20, zIndex: 20 }} pointerEvents="box-none">
                <GlassIconButton
                    icon="chevron-back"
                    onPress={onBack}
                    accessibilityLabel="Go back"
                />
            </View>

            {/* Saved banner */}
            {savedBanner && (
                <Animated.View
                    style={{
                        position: 'absolute',
                        top: 54,
                        left: 0,
                        right: 0,
                        alignItems: 'center',
                        zIndex: 999,
                        opacity: bannerOpacity,
                        transform: [{ translateY: bannerSlide }],
                    }}
                >
                    <View style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: '#059669',
                        paddingHorizontal: 18,
                        paddingVertical: 10,
                        borderRadius: 16,
                        gap: 8,
                        shadowColor: '#059669',
                        shadowOpacity: 0.3,
                        shadowRadius: 8,
                        shadowOffset: { width: 0, height: 2 },
                    }}>
                        <Ionicons name="checkmark-circle" size={18} color="white" />
                        <Text style={{ color: 'white', fontFamily: fonts.bold, fontSize: 13 }}>Saved!</Text>
                    </View>
                </Animated.View>
            )}

            {pickingImage && (
                <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.3)', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
                    <View style={{ backgroundColor: 'white', borderRadius: 20, padding: 24, alignItems: 'center', gap: 12 }}>
                        <ActivityIndicator size="large" color={colors.maroon} />
                        <Text style={{ fontSize: 14, fontFamily: fonts.medium, color: colors.textPrimary }}>Opening photos...</Text>
                    </View>
                </View>
            )}

            {/* Edit Personal Info Sheet */}
            <Modal
                visible={editingField !== null}
                animationType="slide"
                presentationStyle="pageSheet"
                onRequestClose={() => {
                    if (!savingField) setEditingField(null);
                }}
            >
                {(() => {
                    const fieldTitle =
                        editingField === 'name'
                            ? 'Name'
                            : editingField === 'username'
                                ? 'Username'
                                : editingField === 'email'
                                    ? 'Email'
                                    : 'Grade / Year';
                    const cleanedUsername = editUsername.trim().toLowerCase();
                    const cleanedEmail = editEmail.trim().toLowerCase();
                    const isSaveDisabled =
                        savingField ||
                        !editingField ||
                        (editingField === 'name' &&
                            (editName.trim().length === 0 || editName.trim() === (userData.name || '').trim())) ||
                        (editingField === 'username' &&
                            (cleanedUsername.length < 3 ||
                                cleanedUsername === (userData.username || '').trim().toLowerCase() ||
                                usernameStatus === 'taken' ||
                                usernameStatus === 'checking')) ||
                        (editingField === 'email' &&
                            (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedEmail) ||
                                cleanedEmail === (userData.email || '').trim().toLowerCase())) ||
                        (editingField === 'grade' &&
                            editGrade.trim() === (userData.grade || '').trim());

                    return (
                        <View style={styles.sheetRoot}>
                            <View style={styles.sheetNavBar}>
                                <TouchableOpacity
                                    style={styles.sheetNavBtn}
                                    onPress={() => {
                                        if (!savingField) setEditingField(null);
                                    }}
                                    disabled={savingField}
                                    accessibilityRole="button"
                                    accessibilityLabel="Cancel"
                                >
                                    <Text style={styles.sheetCancelText}>Cancel</Text>
                                </TouchableOpacity>
                                <Text style={styles.sheetTitle} numberOfLines={1}>
                                    {fieldTitle}
                                </Text>
                                <TouchableOpacity
                                    style={[styles.sheetNavBtn, styles.sheetNavBtnRight]}
                                    onPress={() => editingField && saveField(editingField)}
                                    disabled={isSaveDisabled}
                                    accessibilityRole="button"
                                    accessibilityLabel="Save"
                                    accessibilityState={{ disabled: isSaveDisabled }}
                                >
                                    {savingField ? (
                                        <ActivityIndicator size="small" color="#730A0A" />
                                    ) : (
                                        <Text
                                            style={[
                                                styles.sheetSaveText,
                                                isSaveDisabled && styles.sheetSaveDisabled,
                                            ]}
                                        >
                                            Save
                                        </Text>
                                    )}
                                </TouchableOpacity>
                            </View>

                            <View style={styles.sheetBody}>
                                {editingField === 'username' ? (
                                    <View style={[styles.sheetInputRow, editError && styles.sheetInputError]}>
                                        <Text style={styles.sheetPrefix}>@</Text>
                                        <TextInput
                                            style={styles.sheetPrefixInput}
                                            value={editUsername}
                                            onChangeText={(t) => {
                                                setEditUsername(t.replace(/[^a-zA-Z0-9_.]/g, '').toLowerCase());
                                                if (editError) setEditError(null);
                                            }}
                                            placeholder="username"
                                            placeholderTextColor={colors.textTertiary}
                                            autoCapitalize="none"
                                            autoCorrect={false}
                                            autoFocus
                                            accessibilityLabel="Username"
                                        />
                                    </View>
                                ) : (
                                    <TextInput
                                        style={[styles.sheetInput, editError && styles.sheetInputError]}
                                        value={
                                            editingField === 'name'
                                                ? editName
                                                : editingField === 'email'
                                                    ? editEmail
                                                    : editGrade
                                        }
                                        onChangeText={(t) => {
                                            if (editingField === 'name') setEditName(t);
                                            else if (editingField === 'email') setEditEmail(t);
                                            else setEditGrade(t);
                                            if (editError) setEditError(null);
                                        }}
                                        placeholder={
                                            editingField === 'name'
                                                ? 'Full name'
                                                : editingField === 'email'
                                                    ? 'name@example.com'
                                                    : 'e.g., 11th Grade'
                                        }
                                        placeholderTextColor={colors.textTertiary}
                                        autoCapitalize={editingField === 'email' ? 'none' : 'words'}
                                        autoCorrect={editingField !== 'email'}
                                        keyboardType={editingField === 'email' ? 'email-address' : 'default'}
                                        autoFocus
                                        accessibilityLabel={fieldTitle}
                                    />
                                )}

                                {editingField === 'username' ? (
                                    <View style={styles.sheetStatusRow}>
                                        {usernameStatus === 'checking' ? (
                                            <>
                                                <ActivityIndicator size="small" color={colors.textSecondary} />
                                                <Text style={styles.sheetHelperText}>Checking…</Text>
                                            </>
                                        ) : usernameStatus === 'available' ? (
                                            <>
                                                <Ionicons name="checkmark-circle" size={16} color="#059669" />
                                                <Text style={[styles.sheetHelperText, { color: '#059669' }]}>Available</Text>
                                            </>
                                        ) : usernameStatus === 'taken' ? (
                                            <>
                                                <Ionicons name="close-circle" size={16} color="#dc2626" />
                                                <Text style={[styles.sheetHelperText, { color: '#dc2626' }]}>Taken</Text>
                                            </>
                                        ) : (
                                            <>
                                                <Ionicons name="information-circle-outline" size={16} color={colors.textSecondary} />
                                                <Text style={styles.sheetHelperText}>3+ characters, letters, numbers, _ and .</Text>
                                            </>
                                        )}
                                    </View>
                                ) : (
                                    <Text style={styles.sheetHelperTextStandalone}>
                                        {editingField === 'name'
                                            ? 'Shown to classmates and friends on your profile.'
                                            : editingField === 'email'
                                                ? "We'll send a confirmation link to your new email address."
                                                : 'Shown on your profile card (e.g., 11th Grade, Junior).'}
                                    </Text>
                                )}

                                {editError && (
                                    <View style={styles.sheetErrorRow}>
                                        <Ionicons name="alert-circle" size={16} color="#dc2626" />
                                        <Text style={styles.sheetErrorText}>{editError}</Text>
                                    </View>
                                )}
                            </View>
                        </View>
                    );
                })()}
            </Modal>

            {/* Add School Sheet */}
            <Modal
                visible={showAddSchoolModal}
                animationType="slide"
                presentationStyle="pageSheet"
                onRequestClose={closeAddSchoolModal}
            >
                <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
                    <SheetHeader
                        title="Add School"
                        onCancel={closeAddSchoolModal}
                        actionLabel="Done"
                        onAction={saveAddedSchools}
                        actionDisabled={pendingSchools.length === 0}
                    />
                    <ScrollView
                        style={{ flex: 1 }}
                        contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
                        keyboardShouldPersistTaps="handled"
                    >
                        {pendingSchools.length > 0 && (
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                                {pendingSchools.map((s) => (
                                    <View
                                        key={s}
                                        style={{
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            gap: 6,
                                            backgroundColor: `${colors.maroon}14`,
                                            borderRadius: 14,
                                            paddingHorizontal: 14,
                                            paddingVertical: 8,
                                            borderWidth: 1.5,
                                            borderColor: colors.maroon,
                                        }}
                                    >
                                        <Ionicons name="school" size={14} color={colors.maroon} />
                                        <Text style={{ fontSize: 13, fontFamily: fonts.semiBold, color: colors.maroon }}>{s}</Text>
                                        <TouchableOpacity
                                            onPress={() => handleRemovePickedSchool(s)}
                                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                            accessibilityRole="button"
                                            accessibilityLabel={`Remove ${s}`}
                                        >
                                            <Ionicons name="close-circle" size={16} color={colors.maroon} />
                                        </TouchableOpacity>
                                    </View>
                                ))}
                            </View>
                        )}
                        <SchoolPicker
                            key={addSchoolModalKey}
                            selectedSchools={[...(userData.schools || []), ...pendingSchools]}
                            onAdd={handleAddPickedSchool}
                            onRemove={handleRemovePickedSchool}
                            autoFocusZip={showAddSchoolModal}
                        />
                    </ScrollView>
                </View>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#FFF8F2' },
    scroll: { flex: 1 },
    scrollContent: { paddingTop: 56, paddingBottom: 60 },

    topRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 20,
        minHeight: 44,
        marginBottom: 24,
    },
    pageTitle: { fontSize: 20, fontFamily: fonts.bold, color: colors.textPrimary },

    avatarSection: { alignItems: 'center', marginBottom: 12 },
    avatarWrap: { width: 96, height: 96, borderRadius: 36, marginBottom: 14 },
    avatar: { width: 96, height: 96, borderRadius: 36 },
    avatarPlaceholder: {
        width: 96,
        height: 96,
        borderRadius: 36,
        backgroundColor: colors.maroon,
        alignItems: 'center',
        justifyContent: 'center',
    },
    avatarLoadingOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        borderRadius: 36,
        backgroundColor: 'rgba(0,0,0,0.5)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    cameraBadge: {
        position: 'absolute',
        bottom: 0,
        right: 0,
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: colors.maroon,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 3,
        borderColor: '#FFF8F2',
    },
    displayName: { fontSize: 24, fontFamily: fonts.bold, color: colors.textPrimary, letterSpacing: -0.5 },
    displaySub: { fontSize: 14, fontFamily: fonts.regular, color: colors.textSecondary, marginTop: 4 },

    statsRow: {
        flexDirection: 'row',
        backgroundColor: 'white',
        borderRadius: 24,
        marginHorizontal: 20,
        paddingVertical: 18,
        borderWidth: 2,
        borderColor: '#F0E0D0',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 8,
    },
    statItem: { flex: 1, alignItems: 'center' },
    statValue: { fontSize: 20, fontFamily: fonts.bold, color: colors.textPrimary },
    statLabel: { fontSize: 11, fontFamily: fonts.medium, color: colors.textSecondary, marginTop: 2 },
    statDivider: { width: 1, height: 32, backgroundColor: '#F0E0D0' },

    sectionTitle: {
        fontSize: 14,
        fontFamily: fonts.bold,
        color: colors.textSecondary,
        letterSpacing: 0.5,
        marginTop: 24,
        marginBottom: 10,
        paddingHorizontal: 24,
    },

    card: {
        backgroundColor: 'white',
        borderRadius: 20,
        marginHorizontal: 20,
        borderWidth: 2,
        borderColor: '#F0E0D0',
        overflow: 'hidden',
    },

    infoRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    infoIcon: {
        width: 36,
        height: 36,
        borderRadius: 12,
        backgroundColor: `${colors.maroon}10`,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
    },
    infoContent: { flex: 1 },
    infoLabel: { fontSize: 11, fontFamily: fonts.medium, color: colors.textTertiary },
    infoValue: { fontSize: 15, fontFamily: fonts.semiBold, color: colors.textPrimary, marginTop: 2 },

    sheetRoot: {
        flex: 1,
        backgroundColor: colors.bgSecondary,
    },
    sheetNavBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 10,
        borderBottomWidth: 1,
        borderBottomColor: colors.warmBorder,
        backgroundColor: colors.bgSecondary,
    },
    sheetNavBtn: {
        minWidth: 44,
        minHeight: 44,
        justifyContent: 'center',
        alignItems: 'flex-start',
        paddingHorizontal: 4,
    },
    sheetNavBtnRight: {
        alignItems: 'flex-end',
    },
    sheetCancelText: {
        fontSize: 17,
        fontFamily: fonts.regular,
        color: colors.textSecondary,
    },
    sheetTitle: {
        flex: 1,
        textAlign: 'center',
        fontSize: 17,
        fontFamily: fonts.semiBold,
        color: colors.textPrimary,
        marginHorizontal: 8,
    },
    sheetSaveText: {
        fontSize: 17,
        fontFamily: fonts.semiBold,
        color: '#730A0A',
    },
    sheetSaveDisabled: {
        color: '#9CA3AF',
    },
    sheetBody: {
        padding: 20,
    },
    sheetInput: {
        height: 52,
        borderRadius: 12,
        backgroundColor: '#FFFFFF',
        borderWidth: 1.5,
        borderColor: colors.warmBorder,
        paddingHorizontal: 16,
        fontSize: 17,
        fontFamily: fonts.regular,
        color: colors.textPrimary,
    },
    sheetInputRow: {
        height: 52,
        borderRadius: 12,
        backgroundColor: '#FFFFFF',
        borderWidth: 1.5,
        borderColor: colors.warmBorder,
        paddingHorizontal: 16,
        flexDirection: 'row',
        alignItems: 'center',
    },
    sheetInputError: {
        borderColor: '#dc2626',
        backgroundColor: '#fef2f2',
    },
    sheetPrefix: {
        fontSize: 17,
        fontFamily: fonts.semiBold,
        color: colors.textSecondary,
        marginRight: 2,
    },
    sheetPrefixInput: {
        flex: 1,
        fontSize: 17,
        fontFamily: fonts.regular,
        color: colors.textPrimary,
        paddingVertical: 10,
    },
    sheetStatusRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 10,
        paddingHorizontal: 2,
    },
    sheetHelperText: {
        fontSize: 13,
        fontFamily: fonts.medium,
        color: colors.textSecondary,
    },
    sheetHelperTextStandalone: {
        fontSize: 13,
        fontFamily: fonts.regular,
        color: colors.textSecondary,
        marginTop: 10,
        paddingHorizontal: 2,
    },
    sheetErrorRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 10,
        paddingHorizontal: 2,
    },
    sheetErrorText: {
        flex: 1,
        fontSize: 13,
        fontFamily: fonts.medium,
        color: '#dc2626',
    },

    separator: { height: 1, backgroundColor: '#F0E0D0', marginLeft: 64 },

    personRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
    },
    personAvatar: {
        width: 36,
        height: 36,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
    },
    personInfo: { flex: 1 },
    personName: { fontSize: 14, fontFamily: fonts.semiBold, color: colors.textPrimary },
    personStatus: { fontSize: 11, fontFamily: fonts.regular, color: colors.textSecondary, marginTop: 2 },

    emptySchool: { alignItems: 'center', padding: 24, gap: 6 },
    emptySchoolText: { fontSize: 14, fontFamily: fonts.bold, color: colors.textPrimary },
    emptySchoolSub: { fontSize: 12, fontFamily: fonts.regular, color: colors.textSecondary },



    menuRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    menuLabel: { flex: 1, fontSize: 15, fontFamily: fonts.medium, color: colors.textPrimary, marginLeft: 12 },

    logoutBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginHorizontal: 20,
        marginTop: 28,
        height: 52,
        borderRadius: 20,
        backgroundColor: '#fef2f2',
        borderWidth: 2,
        borderColor: '#fecaca',
    },
    logoutText: { fontSize: 15, fontFamily: fonts.bold, color: '#dc2626' },

    versionText: {
        textAlign: 'center',
        fontSize: 12,
        fontFamily: fonts.regular,
        color: colors.textTertiary,
        marginTop: 16,
        marginBottom: 30,
    },
});
