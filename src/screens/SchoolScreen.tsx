import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Image,
  StyleSheet,
  Animated,
  Easing,
  ActivityIndicator,
  Share,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts } from '../theme';
import { GlassIconButton } from '../components/GlassIconButton';
import { AddClassSheet } from '../components/AddClassSheet';
import { ClassPreviewSheet, type ClassPreviewTarget } from '../components/ClassPreviewSheet';
import { PermissionDeniedBanner } from '../components/PermissionDeniedBanner';
import { supabase } from '../lib/supabase';
import { getClassMemberCount, normalizeClassCode } from '../lib/classCodes';
import { resolveClassImage } from '../data/classImages';
import { appendUserSchools } from '../lib/schoolUtils';
import { error as hapticError, success } from '../utils/haptics';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';
import type { FriendData, ClassData, UserData } from '../types';

interface SchoolMember {
  id: string;
  name: string;
  username: string;
  grade: string;
  avatarUrl: string | null;
}

interface Props {
  schoolName: string;
  onBack: () => void;
  onPersonOpen: (person: FriendData) => void;
  classes: ClassData[];
  currentUserId: string | null;
  userSchools?: string[];
  primarySchool?: string;
  onUpdateProfile?: (updates: Partial<UserData>) => Promise<void>;
  onAddClass?: (classData: ClassData) => void;
  onCourseOpen?: (classId: string) => void;
  aiConsentAt?: string | null;
  aiOptedOut?: boolean;
  requireAIConsent?: (featureName?: string) => Promise<boolean>;
  onClassCreated?: (classId: string) => void;
}

export function SchoolScreen({
  schoolName,
  onBack,
  onPersonOpen,
  classes,
  currentUserId,
  userSchools = [],
  primarySchool = '',
  onUpdateProfile,
  onAddClass,
  onCourseOpen,
  aiConsentAt,
  aiOptedOut = false,
  requireAIConsent,
  onClassCreated,
}: Props) {
  const insets = useSafeAreaInsets();
  const [showAddClass, setShowAddClass] = useState(false);
  const [members, setMembers] = useState<SchoolMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadPermissionMsg, setUploadPermissionMsg] = useState<string | null>(null);

  // Entrance animations
  const headerFade = useRef(new Animated.Value(0)).current;
  const headerSlide = useRef(new Animated.Value(-30)).current;
  const contentFade = useRef(new Animated.Value(0)).current;
  const contentSlide = useRef(new Animated.Value(20)).current;

  useEffect(() => {
    // Run all entrance animations in parallel to eliminate lag
    Animated.parallel([
      Animated.timing(headerFade, { toValue: 1, duration: 250, useNativeDriver: true }),
      Animated.spring(headerSlide, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 4 }),
      Animated.timing(contentFade, { toValue: 1, duration: 250, useNativeDriver: true }),
      Animated.spring(contentSlide, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 4 }),
    ]).start();
  }, [headerFade, headerSlide, contentFade, contentSlide]);

  // Fetch all members at this school
  useEffect(() => {
    const fetchMembers = async () => {
      setLoading(true);
      try {
        // Run two separate queries to avoid PostgREST .or() parsing issues
        // with school names that contain spaces
        const allProfiles: any[] = [];

        // Query 1: Match on the old `school` string column
        try {
          const { data } = await supabase
            .from('profiles')
            .select('id, username, display_name, grade, avatar_url')
            .eq('school', schoolName);
          if (data) allProfiles.push(...data);
        } catch {}

        // Query 2: Match on the new `schools` JSONB array column
        try {
          const { data } = await supabase
            .from('profiles')
            .select('id, username, display_name, grade, avatar_url')
            .contains('schools', [schoolName]);
          if (data) allProfiles.push(...data);
        } catch {}

        // Deduplicate by id
        const seen = new Set<string>();
        const mapped: SchoolMember[] = [];
        for (const p of allProfiles) {
          const displayName = (p?.display_name || p?.username || '').trim();
          if (!p?.id || !displayName || seen.has(p.id)) continue;
          seen.add(p.id);
          mapped.push({
            id: p.id,
            name: displayName,
            username: p.username || '',
            grade: p.grade || '',
            avatarUrl: p.avatar_url || null,
          });
        }
        setMembers(mapped);
      } catch (err) {
        console.error('Error fetching school members:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchMembers();
  }, [schoolName, currentUserId]);

  const handleReportSchoolPhoto = () => {
    Alert.alert(
      'Report School Photo',
      'Report this photo for inappropriate or offensive content?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Report',
          style: 'destructive',
          onPress: async () => {
            try {
              const { data: authData } = await supabase.auth.getUser();
              const userId = authData?.user?.id;
              if (!userId) {
                Alert.alert('Error', 'Please sign in to report photos.');
                return;
              }
              const { error } = await supabase.from('reports').insert({
                reporter_id: userId,
                reason: 'Inappropriate school photo/banner',
                content_type: 'school_banner',
                content_id: schoolName,
                content_text: schoolImage || '',
              });
              if (error) {
                Alert.alert('Report Error', 'Could not submit report. Please try again.');
                return;
              }
              supabase.functions.invoke('send-report-notification', {
                body: {
                  table: 'reports',
                  reporter_id: userId,
                  reason: 'Inappropriate school photo/banner',
                  content_type: 'school_banner',
                  content_id: schoolName,
                  content_text: schoolImage || '',
                },
              }).catch(() => {});
              Alert.alert('Report Submitted', 'Thank you for reporting. Our moderation team reviews all reports within 24 hours.');
            } catch {
              Alert.alert('Report Error', 'Could not submit report. Please try again.');
            }
          },
        },
      ]
    );
  };

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) => m.name.toLowerCase().includes(q) || m.username.toLowerCase().includes(q)
    );
  }, [members, searchQuery]);

  // School classes loaded from server-verified get_school_classes RPC
  type SchoolClassEntry = {
    title: string;
    block: string;
    code: string;
    memberCount: number;
    teacher?: string;
    isMember: boolean;
    classData?: ClassData;
  };
  const [schoolClasses, setSchoolClasses] = useState<SchoolClassEntry[]>([]);
  const [classSearchQuery, setClassSearchQuery] = useState('');
  const [expandedClassTitle, setExpandedClassTitle] = useState<string | null>(null);
  const [schoolImage, setSchoolImage] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<ClassPreviewTarget | null>(null);

  // Fetch school image from schools_meta
  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase
          .from('schools_meta')
          .select('image_url')
          .eq('school_name', schoolName)
          .maybeSingle();
        if (data?.image_url) setSchoolImage(data.image_url);
      } catch (e) {
        console.log('School image fetch error:', e);
      }
    })();
  }, [schoolName]);

  const classCodesSignature = useMemo(
    () => classes.map((c) => normalizeClassCode(c.classCode || '')).filter(Boolean).sort().join(','),
    [classes]
  );

  const loadSchoolClasses = React.useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('get_school_classes', {
        p_school: schoolName,
      });
      if (error || !Array.isArray(data)) {
        setSchoolClasses([]);
        return;
      }
      setSchoolClasses(
        data
          .map((row: any) => ({
            title: String(row?.title || '').trim(),
            block: String(row?.block || '').trim(),
            code: String(row?.class_code || '').trim(),
            memberCount: Number(row?.member_count) || 1,
            teacher: row?.teacher ? String(row.teacher).trim() : '',
            isMember: Boolean(row?.is_member),
          }))
          .filter((item) => item.code && item.memberCount >= 1)
      );
    } catch {
      setSchoolClasses([]);
    }
  }, [schoolName]);

  useEffect(() => {
    void loadSchoolClasses();
  }, [loadSchoolClasses, currentUserId, classCodesSignature]);

  const joinSchoolClass = async (cls: SchoolClassEntry) => {
    if (!onAddClass) return;
    const normalizedCode = normalizeClassCode(cls.code);
    if (!normalizedCode) return;

    try {
      const { data: joinedOk, error: joinErr } = await supabase.rpc('join_class', {
        code: normalizedCode,
      });
      if (joinErr || joinedOk === false) {
        hapticError();
        Alert.alert('Class Unavailable', 'This class no longer has any active members.');
        void loadSchoolClasses();
        return;
      }

      const realCount = (await getClassMemberCount(normalizedCode)) ?? (cls.memberCount + 1);
      const newClass: ClassData = cls.classData
        ? { ...cls.classData, id: Date.now().toString(), school: schoolName, classmates: realCount }
        : {
          id: Date.now().toString(),
          title: cls.title,
          block: cls.block,
          classCode: cls.code,
          image: resolveClassImage(undefined, cls.title),
          classmates: realCount,
          documents: 0,
          color: colors.maroon,
          description: `Joined from ${schoolName}`,
          files: [],
          units: [],
          school: schoolName,
          teacher: cls.teacher,
        };

      setSchoolClasses((prev) =>
        prev.map((item) =>
          normalizeClassCode(item.code) === normalizedCode
            ? { ...item, memberCount: realCount, isMember: true }
            : item
        )
      );
      onAddClass(newClass);
      success();
      onCourseOpen?.(newClass.id);
    } catch {
      hapticError();
      Alert.alert('Could Not Join Class', 'Please try again.');
    }
  };

  const openClassPreview = (cls: SchoolClassEntry) => {
    setPreviewTarget({
      code: cls.code,
      title: cls.title,
      teacher: cls.teacher,
      block: cls.block,
      school: schoolName,
      memberCount: cls.memberCount,
      image: cls.classData?.image,
    });
  };

  const ensureSchoolMembershipThenJoin = (cls: SchoolClassEntry, afterConfirm?: () => void) => {
    const isSchoolMember = userSchools.some(
      (s) => s.toLowerCase() === schoolName.toLowerCase()
    );
    if (!isSchoolMember && onUpdateProfile) {
      Alert.alert(
        `Join ${schoolName}?`,
        `This class is at ${schoolName}. Add it to your schools to join the class.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Join School',
            isPreferred: true,
            onPress: async () => {
              try {
                const merged = appendUserSchools(userSchools, [schoolName], primarySchool);
                await onUpdateProfile({
                  schools: merged.schools,
                  primarySchool: merged.primarySchool,
                });
                await joinSchoolClass(cls);
                afterConfirm?.();
              } catch (err: any) {
                hapticError();
                Alert.alert('Could Not Join School', err?.message || 'Please try again.');
              }
            },
          },
        ]
      );
      return;
    }
    if (afterConfirm) {
      afterConfirm();
    } else {
      void joinSchoolClass(cls);
    }
  };

  const confirmDirectJoin = (cls: SchoolClassEntry, message: string, joinText: string) => {
    if (!onAddClass) return;
    ensureSchoolMembershipThenJoin(cls, () => {
      Alert.alert(`Join ${cls.title}?`, message, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: joinText,
          onPress: () => {
            void joinSchoolClass(cls);
          },
        },
      ]);
    });
  };

  const joinFromPreview = async (cls: SchoolClassEntry) => {
    const isSchoolMember = userSchools.some(
      (s) => s.toLowerCase() === schoolName.toLowerCase()
    );
    if (!isSchoolMember && onUpdateProfile) {
      ensureSchoolMembershipThenJoin(cls);
      return;
    }
    await joinSchoolClass(cls);
  };

  const filteredClasses = useMemo(() => {
    const q = classSearchQuery.trim().toLowerCase();
    if (!q) return schoolClasses;
    return schoolClasses.filter(c => c.title.toLowerCase().includes(q));
  }, [schoolClasses, classSearchQuery]);

  // Group classes by title for accordion view
  const groupedClasses = useMemo(() => {
    const groups: Record<string, typeof filteredClasses> = {};
    for (const cls of filteredClasses) {
      const key = cls.title.trim();
      if (!groups[key]) groups[key] = [];
      groups[key].push(cls);
    }
    // Sort groups alphabetically
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredClasses]);

  const handleUploadSchoolImage = async () => {
    setUploadPermissionMsg(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setUploadPermissionMsg('Photo library access is off. Turn it on in Settings.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [16, 9],
      quality: 0.7,
    });
    if (result.canceled || !result.assets[0]?.uri) return;

    setUploadingImage(true);
    try {
      // Get authenticated user ID (required by RLS policies on avatars bucket)
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData?.user?.id;
      if (!userId) {
        Alert.alert('Upload Failed', 'You must be logged in to upload a photo.');
        setUploadingImage(false);
        return;
      }

      const fileName = `${userId}/school_${schoolName.replace(/\s/g, '_')}_${Date.now()}.jpg`;
      const base64 = await FileSystem.readAsStringAsync(result.assets[0].uri, {
        encoding: 'base64',
      });
      const buffer = decode(base64);
      // Use 'avatars' bucket — it already has working RLS policies
      const { data, error } = await supabase.storage
        .from('avatars')
        .upload(fileName, buffer, { contentType: 'image/jpeg', upsert: true });

      if (error) {
        console.log('School image upload error:', error.message);
        Alert.alert('Upload Failed', 'Could not upload the school photo. Please try again.');
      } else {
        const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(data.path);
        const imageUrl = `${urlData.publicUrl}?t=${Date.now()}`;
        setSchoolImage(imageUrl);
        const { error: bannerError } = await supabase.rpc('update_school_banner', {
          school_name: schoolName,
          new_image_url: imageUrl,
        });
        if (bannerError) {
          console.log('Error updating school banner:', bannerError.message);
        }
      }
    } catch (e) {
      console.log('School image upload error:', e);
      Alert.alert('Upload Failed', 'Could not upload the school photo. Please try again.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleMemberPress = (member: SchoolMember) => {
    const friendData: FriendData = {
      id: member.id,
      name: member.name,
      color: '#E0E7FF',
      status: 'offline',
      grade: member.grade,
      school: schoolName,
      avatarUrl: member.avatarUrl,
    };
    onPersonOpen(friendData);
  };

  // Color palette for member avatars
  const avatarColors = ['#E0E7FF', '#DBEAFE', '#D1FAE5', '#FEF3C7', '#FCE7F3', '#EDE9FE', '#FFEDD5'];

  // Generate and share invite code
  const handleInvite = async () => {
    try {
      // Generate a short 6-char alphanumeric code from the school name
      let hash = 0;
      for (let i = 0; i < schoolName.length; i++) {
        const char = schoolName.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash; // Convert to 32-bit integer
      }
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no ambiguous chars (0/O, 1/I)
      let code = '';
      let h = Math.abs(hash);
      for (let i = 0; i < 6; i++) {
        code += chars[h % chars.length];
        h = Math.floor(h / chars.length);
      }

      await Share.share({
        message: `Join me at ${schoolName} on Citadel! Use this invite code when you sign up:\n\n${code}\n\nDownload Citadel to get started!`,
      });
    } catch (err) {
      // User cancelled share
    }
  };

  return (
    <View style={styles.container}>
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + 8 }]} showsVerticalScrollIndicator={false}>

        {/* Header */}
        <Animated.View style={{ opacity: headerFade, transform: [{ translateY: headerSlide }] }}>
          <View style={styles.topRow}>
            <View style={{ width: 44 }} />
            <Text style={styles.pageTitle}>School</Text>
            <View style={{ width: 44 }} />
          </View>

          {/* School Hero */}
          <View style={styles.heroCard}>
            <View style={styles.heroGlow} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={styles.heroIconWrap}>
                <Ionicons name="school" size={36} color="white" />
              </View>
              <TouchableOpacity
                style={{
                  width: 36, height: 36, borderRadius: 12,
                  backgroundColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center',
                }}
                onPress={handleUploadSchoolImage}
                disabled={uploadingImage}
              >
                {uploadingImage ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Ionicons name="camera" size={18} color="white" />
                )}
              </TouchableOpacity>
            </View>
            <Text style={styles.heroName}>{schoolName}</Text>
            <View style={styles.heroBadgeRow}>
              <View style={styles.heroBadge}>
                <Ionicons name="people" size={14} color={colors.maroon} />
                <Text style={styles.heroBadgeText}>
                  {loading ? '...' : `${members.length} ${members.length === 1 ? 'member' : 'members'}`}
                </Text>
              </View>
              {schoolClasses.length > 0 && (
                <View style={styles.heroBadge}>
                  <Ionicons name="book" size={14} color={colors.maroon} />
                  <Text style={styles.heroBadgeText}>
                    {schoolClasses.length} {schoolClasses.length === 1 ? 'class' : 'classes'}
                  </Text>
                </View>
              )}
            </View>

            <PermissionDeniedBanner message={uploadPermissionMsg} style={{ marginTop: 12 }} />

            {/* Invite Button */}
            <TouchableOpacity
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                backgroundColor: 'rgba(255,255,255,0.2)',
                borderRadius: 16,
                paddingVertical: 12,
                paddingHorizontal: 20,
                marginTop: 14,
                borderWidth: 1.5,
                borderColor: 'rgba(255,255,255,0.3)',
              }}
              onPress={handleInvite}
              activeOpacity={0.7}
            >
              <Ionicons name="paper-plane" size={16} color="white" />
              <Text style={{ fontSize: 14, fontFamily: fonts.bold, color: 'white' }}>Invite Members</Text>
            </TouchableOpacity>
          </View>

          {/* School Photo Card (separate from hero) */}
          {schoolImage && (
            <View style={styles.schoolImageCard}>
              <Image
                source={{ uri: schoolImage }}
                style={styles.schoolImageThumbnail}
                resizeMode="cover"
              />
              <View style={styles.schoolImageOverlay}>
                <Ionicons name="image" size={14} color="white" />
                <Text style={{ fontSize: 12, fontFamily: fonts.semiBold, color: 'white', flex: 1 }}>School Photo</Text>
                <TouchableOpacity
                  onPress={handleReportSchoolPhoto}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 3, paddingHorizontal: 8, backgroundColor: 'rgba(255,255,255,0.25)', borderRadius: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel="Report school photo"
                >
                  <Ionicons name="flag-outline" size={12} color="white" />
                  <Text style={{ fontSize: 11, fontFamily: fonts.semiBold, color: 'white' }}>Report</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </Animated.View>

        {/* Content */}
        <Animated.View style={{ opacity: contentFade, transform: [{ translateY: contentSlide }] }}>

          {/* Search */}
          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color={colors.textTertiary} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search members..."
              placeholderTextColor={colors.textTertiary}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
              </TouchableOpacity>
            )}
          </View>

          {/* Members */}
          <Text style={styles.sectionTitle}>Members</Text>
          <View style={styles.card}>
            {loading ? (
              <View style={styles.loadingWrap}>
                <ActivityIndicator size="small" color={colors.maroon} />
                <Text style={styles.loadingText}>Loading members...</Text>
              </View>
            ) : filteredMembers.length === 0 ? (
              <View style={styles.emptyWrap}>
                <Ionicons name="people-outline" size={32} color={colors.textTertiary} />
                <Text style={styles.emptyTitle}>
                  {searchQuery ? 'No members found' : 'No other members yet'}
                </Text>
                <Text style={styles.emptySub}>
                  {searchQuery
                    ? 'Try a different search term'
                    : 'Invite friends from your school to join Citadel!'}
                </Text>
              </View>
            ) : (
              filteredMembers.filter(m => m.id !== currentUserId).map((member, index) => (
                <View key={member.id}>
                  {index > 0 && <View style={styles.separator} />}
                  <TouchableOpacity
                    style={styles.memberRow}
                    onPress={() => handleMemberPress(member)}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.memberAvatar, { backgroundColor: avatarColors[index % avatarColors.length] }]}>
                      {member.avatarUrl ? (
                        <Image source={{ uri: member.avatarUrl }} style={styles.memberAvatarImage} />
                      ) : (
                        <Ionicons name="person" size={18} color="#6366f1" />
                      )}
                    </View>
                    <View style={styles.memberInfo}>
                      <Text style={styles.memberName}>{member.name}</Text>
                      <Text style={styles.memberMeta}>
                        {member.username ? `@${member.username}` : ''}
                        {member.username && member.grade ? ' • ' : ''}
                        {member.grade || ''}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>

          {/* School Classes */}
          <View style={styles.classesHeaderRow}>
            <Text style={[styles.sectionTitle, styles.classesHeaderTitle]}>Classes at {schoolName}</Text>
            {onAddClass && (
              <TouchableOpacity
                style={styles.addClassBtn}
                hitSlop={{ top: 4, bottom: 4 }}
                onPress={() => setShowAddClass(true)}
                accessibilityRole="button"
                accessibilityLabel="Add a class"
              >
                <Ionicons name="add" size={16} color="white" />
                <Text style={styles.addClassBtnText}>Add Class</Text>
              </TouchableOpacity>
            )}
          </View>
          <View style={[styles.searchBox, { marginBottom: 12 }]}>
            <Ionicons name="search" size={16} color={colors.textTertiary} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search classes..."
              placeholderTextColor={colors.textTertiary}
              value={classSearchQuery}
              onChangeText={setClassSearchQuery}
            />
          </View>
          {groupedClasses.length > 0 ? (
            <View style={styles.card}>
              {groupedClasses.map(([title, variants], gi) => {
                const isExpanded = expandedClassTitle === title;
                const totalMembers = variants.reduce((a, v) => a + v.memberCount, 0);
                // Check if user is in any variant of this class
                const userVariant = variants.find((v) => {
                  const norm = v.code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
                  return classes.some((c) => c.classCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === norm);
                });

                // Single variant — direct action
                if (variants.length === 1) {
                  const cls = variants[0];
                  const normalizedCode = cls.code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
                  const localClass = classes.find(
                    (c) => c.classCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === normalizedCode
                  );
                  const isJoined = !!localClass;

                  const handleOpenJoined = () => {
                    if (isJoined && localClass && onCourseOpen) {
                      onCourseOpen(localClass.id);
                    }
                  };

                  const handleDirectJoin = () => {
                    confirmDirectJoin(
                      cls,
                      `${cls.block}${cls.teacher ? ` • ${cls.teacher}` : ''}\nThis will add "${cls.title}" to your classes.`,
                      'Join Class'
                    );
                  };

                  return (
                    <View key={cls.code}>
                      {gi > 0 && <View style={styles.separator} />}
                      {isJoined ? (
                        <TouchableOpacity style={styles.classRow} onPress={handleOpenJoined} activeOpacity={0.7}>
                          <View style={[styles.classColorDot, { backgroundColor: colors.maroon }]} />
                          <View style={styles.classInfo}>
                            <Text style={styles.className}>{cls.title}</Text>
                            <Text style={styles.classDetail}>
                              {cls.block}{cls.teacher ? ` • ${cls.teacher}` : ''} • {cls.memberCount} {cls.memberCount === 1 ? 'member' : 'members'}
                            </Text>
                          </View>
                          <View style={styles.joinedBadge}>
                            <Ionicons name="checkmark-circle" size={14} color="#059669" />
                            <Text style={styles.joinedBadgeText}>Joined</Text>
                          </View>
                        </TouchableOpacity>
                      ) : (
                        <View style={styles.classRow}>
                          <TouchableOpacity
                            style={styles.classRowMain}
                            onPress={() => openClassPreview(cls)}
                            activeOpacity={0.7}
                            accessibilityRole="button"
                            accessibilityLabel={`Preview ${cls.title}${cls.block ? `, ${cls.block}` : ''}`}
                          >
                            <View style={[styles.classColorDot, { backgroundColor: colors.maroon }]} />
                            <View style={styles.classInfo}>
                              <Text style={styles.className}>{cls.title}</Text>
                              <Text style={styles.classDetail}>
                                {cls.block}{cls.teacher ? ` • ${cls.teacher}` : ''} • {cls.memberCount} {cls.memberCount === 1 ? 'member' : 'members'}
                              </Text>
                            </View>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.joinBtn}
                            onPress={handleDirectJoin}
                            hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
                            activeOpacity={0.75}
                            accessibilityRole="button"
                            accessibilityLabel={`Join ${cls.title}`}
                          >
                            <Ionicons name="add" size={14} color="white" />
                            <Text style={styles.joinBtnText}>Join</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  );
                }

                // Multiple variants — accordion
                return (
                  <View key={title}>
                    {gi > 0 && <View style={styles.separator} />}
                    <TouchableOpacity
                      style={styles.classRow}
                      onPress={() => setExpandedClassTitle(isExpanded ? null : title)}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.classColorDot, { backgroundColor: colors.maroon }]} />
                      <View style={styles.classInfo}>
                        <Text style={styles.className}>{title}</Text>
                        <Text style={styles.classDetail}>
                          {variants.length} block{variants.length > 1 ? 's' : ''} • {totalMembers} {totalMembers === 1 ? 'member' : 'members'}
                        </Text>
                      </View>
                      {userVariant && (
                        <View style={[styles.joinedBadge, { marginRight: 8 }]}>
                          <Ionicons name="checkmark-circle" size={12} color="#059669" />
                        </View>
                      )}
                      <Ionicons name={isExpanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textTertiary} />
                    </TouchableOpacity>

                    {isExpanded && (
                      <View style={styles.blockList}>
                        {variants.map((cls) => {
                          const normalizedCode = cls.code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
                          const localClass = classes.find(
                            (c) => c.classCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === normalizedCode
                          );
                          const isJoined = !!localClass;

                          const handleOpenJoinedBlock = () => {
                            if (isJoined && localClass && onCourseOpen) {
                              onCourseOpen(localClass.id);
                            }
                          };

                          const handleDirectBlockJoin = () => {
                            confirmDirectJoin(
                              cls,
                              `${cls.block}${cls.teacher ? ` • Teacher: ${cls.teacher}` : ''}\n${cls.memberCount} ${cls.memberCount === 1 ? 'member' : 'members'}`,
                              'Join'
                            );
                          };

                          if (isJoined) {
                            return (
                              <TouchableOpacity key={cls.code} style={styles.blockRow} onPress={handleOpenJoinedBlock} activeOpacity={0.7}>
                                <View style={styles.blockDot} />
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.blockTitle}>{cls.block}</Text>
                                  <Text style={styles.blockSub}>
                                    {cls.teacher ? `${cls.teacher} • ` : ''}{cls.memberCount} {cls.memberCount === 1 ? 'member' : 'members'}
                                  </Text>
                                </View>
                                <View style={styles.joinedBadge}>
                                  <Ionicons name="checkmark-circle" size={14} color="#059669" />
                                  <Text style={styles.joinedBadgeText}>Joined</Text>
                                </View>
                              </TouchableOpacity>
                            );
                          }

                          return (
                            <View key={cls.code} style={styles.blockRow}>
                              <TouchableOpacity
                                style={styles.blockRowMain}
                                onPress={() => openClassPreview(cls)}
                                activeOpacity={0.7}
                                accessibilityRole="button"
                                accessibilityLabel={`Preview ${cls.title} ${cls.block}`}
                              >
                                <View style={styles.blockDot} />
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.blockTitle}>{cls.block}</Text>
                                  <Text style={styles.blockSub}>
                                    {cls.teacher ? `${cls.teacher} • ` : ''}{cls.memberCount} {cls.memberCount === 1 ? 'member' : 'members'}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.joinBtn}
                                onPress={handleDirectBlockJoin}
                                hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
                                activeOpacity={0.75}
                                accessibilityRole="button"
                                accessibilityLabel={`Join ${cls.title} ${cls.block}`}
                              >
                                <Ionicons name="add" size={14} color="white" />
                                <Text style={styles.joinBtnText}>Join</Text>
                              </TouchableOpacity>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={[styles.card, { alignItems: 'center', paddingVertical: 24 }]}>
              <Ionicons name="book-outline" size={28} color={colors.textTertiary} />
              <Text style={{ fontSize: 14, fontFamily: fonts.medium, color: colors.textTertiary, marginTop: 8 }}>No classes found at this school yet</Text>
            </View>
          )}

          <View style={{ height: 40 }} />
        </Animated.View>
      </ScrollView>

      <View style={{ position: 'absolute', top: insets.top + 8, left: 20, zIndex: 20 }} pointerEvents="box-none">
        <GlassIconButton
          icon="chevron-back"
          onPress={onBack}
          accessibilityLabel="Go back"
        />
      </View>

      {onAddClass && (
        <AddClassSheet
          visible={showAddClass}
          onClose={() => setShowAddClass(false)}
          school={schoolName}
          schools={userSchools}
          classes={classes}
          userName={members.find((member) => member.id === currentUserId)?.name}
          aiConsentAt={aiConsentAt}
          aiOptedOut={aiOptedOut}
          requireAIConsent={requireAIConsent}
          onClassCreated={onClassCreated}
          onUpdateProfile={onUpdateProfile}
          onAddClass={onAddClass}
          onOpenClass={(classId) => onCourseOpen?.(classId)}
        />
      )}

      <ClassPreviewSheet
        visible={previewTarget !== null}
        target={previewTarget}
        isAlreadyAdded={Boolean(
          previewTarget &&
            classes.some(
              (c) => normalizeClassCode(c.classCode || '') === normalizeClassCode(previewTarget.code)
            )
        )}
        onClose={() => setPreviewTarget(null)}
        onJoin={async (target) => {
          const entry = schoolClasses.find(
            (item) => normalizeClassCode(item.code) === normalizeClassCode(target.code)
          );
          if (entry) {
            await joinFromPreview(entry);
          }
        }}
        onOpenClass={(target) => {
          const local = classes.find(
            (c) => normalizeClassCode(c.classCode || '') === normalizeClassCode(target.code)
          );
          if (local && onCourseOpen) {
            onCourseOpen(local.id);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF8F2' },
  scroll: { flex: 1 },
  scrollContent: { paddingTop: 56, paddingBottom: 40 },

  topRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, minHeight: 44, marginBottom: 20,
  },
  pageTitle: { fontSize: 20, fontFamily: fonts.bold, color: colors.textPrimary },

  heroCard: {
    marginHorizontal: 20,
    borderRadius: 28,
    padding: 28,
    backgroundColor: colors.maroon,
    alignItems: 'center',
    overflow: 'hidden',
    marginBottom: 20,
  },
  heroGlow: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    right: -60,
    top: -80,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  heroIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  heroName: {
    fontSize: 22,
    fontFamily: fonts.bold,
    color: 'white',
    letterSpacing: -0.5,
    textAlign: 'center',
    marginBottom: 12,
  },
  heroBadgeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  heroBadgeText: {
    fontSize: 12,
    fontFamily: fonts.bold,
    color: colors.maroon,
  },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: 18,
    backgroundColor: 'white',
    borderWidth: 2,
    borderColor: '#F0E0D0',
    paddingHorizontal: 14,
    gap: 8,
    marginHorizontal: 20,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
  },

  classesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: 20,
    marginTop: 20,
    marginBottom: 10,
  },
  classesHeaderTitle: {
    marginTop: 0,
    marginBottom: 0,
  },
  addClassBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: colors.maroon,
  },
  addClassBtnText: {
    fontSize: 13,
    fontFamily: fonts.bold,
    color: 'white',
  },
  sectionTitle: {
    fontSize: 14,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
    letterSpacing: 0.5,
    marginTop: 20,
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

  loadingWrap: {
    alignItems: 'center',
    padding: 32,
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },

  emptyWrap: {
    alignItems: 'center',
    padding: 28,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
  },
  emptySub: {
    fontSize: 12,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    textAlign: 'center',
  },

  separator: { height: 1, backgroundColor: '#F0E0D0', marginLeft: 64 },

  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  memberAvatar: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    overflow: 'hidden',
  },
  memberAvatarImage: {
    width: 40,
    height: 40,
    borderRadius: 14,
  },
  memberInfo: { flex: 1 },
  memberName: {
    fontSize: 15,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
  },
  memberMeta: {
    fontSize: 12,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginTop: 2,
  },

  classRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  classRowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 10,
  },
  classColorDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginRight: 12,
  },
  classInfo: { flex: 1 },
  className: {
    fontSize: 15,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
  },
  classDetail: {
    fontSize: 12,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginTop: 2,
  },

  // === School Photo Card ===
  schoolImageCard: {
    marginHorizontal: 20,
    marginBottom: 16,
    borderRadius: 18,
    overflow: 'hidden',
    height: 140,
    position: 'relative',
  },
  schoolImageThumbnail: {
    width: '100%',
    height: '100%',
    borderRadius: 18,
  },
  schoolImageOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },

  // Join badges
  joinedBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: '#D1FAE5', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5,
  },
  joinedBadgeText: { fontSize: 11, fontFamily: fonts.bold, color: '#059669' },
  joinBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: colors.maroon, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 5,
  },
  joinBtnText: { fontSize: 11, fontFamily: fonts.bold, color: 'white' },

  // Block accordion
  blockList: {
    backgroundColor: '#FFF5ED', paddingLeft: 36, paddingRight: 16,
    paddingTop: 2, paddingBottom: 8,
  },
  blockRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 10, paddingHorizontal: 8,
    backgroundColor: 'white', borderRadius: 14, marginTop: 6,
    borderWidth: 1.5, borderColor: '#F0E0D0',
  },
  blockRowMain: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10,
  },
  blockDot: {
    width: 8, height: 8, borderRadius: 4, backgroundColor: colors.maroon, opacity: 0.6,
  },
  blockTitle: { fontSize: 13, fontFamily: fonts.semiBold, color: colors.textPrimary },
  blockSub: { fontSize: 11, fontFamily: fonts.regular, color: colors.textSecondary, marginTop: 1 },
});
