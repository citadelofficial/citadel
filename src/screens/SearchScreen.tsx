import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from '../theme';
import { select } from '../utils/haptics';
import { supabase } from '../lib/supabase';
import type { ClassData, FriendData } from '../types';

const RECENT_SEARCHES_KEY = 'citadel_recent_searches';
const MAX_RECENT_SEARCHES = 6;
const ACCENT = '#730A0A';

interface RemotePersonResult {
  id: string;
  username: string;
  display_name?: string | null;
  avatar_url?: string | null;
  school?: string | null;
  grade?: string | null;
}

interface NoteMatch {
  key: string;
  classId: string;
  classTitle: string;
  title: string;
  subtitle: string;
  kind: 'file' | 'note';
  fileId?: number;
}

interface Props {
  classes: ClassData[];
  friends: FriendData[];
  currentUsername?: string;
  onCourseOpen: (classId: string) => void;
  onOpenFile: (classId: string, fileId: number) => void;
  onPersonOpen: (person: FriendData) => void;
}

export function SearchScreen({
  classes,
  friends,
  currentUsername,
  onCourseOpen,
  onOpenFile,
  onPersonOpen,
}: Props) {
  const [query, setQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [remotePerson, setRemotePerson] = useState<RemotePersonResult | null>(null);
  const [remoteSearching, setRemoteSearching] = useState(false);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    AsyncStorage.getItem(RECENT_SEARCHES_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setRecentSearches(parsed.filter((item) => typeof item === 'string'));
        }
      })
      .catch(() => {});
  }, []);

  const saveRecentSearch = (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    setRecentSearches((prev) => {
      const next = [trimmed, ...prev.filter((item) => item.toLowerCase() !== trimmed.toLowerCase())].slice(
        0,
        MAX_RECENT_SEARCHES
      );
      AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const clearRecentSearches = () => {
    select();
    setRecentSearches([]);
    AsyncStorage.removeItem(RECENT_SEARCHES_KEY).catch(() => {});
  };

  const trimmedQuery = query.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();
  const usernameLookupQuery = normalizedQuery.replace(/^@/, '');

  useEffect(() => {
    if (usernameLookupQuery.length < 2 || /\s/.test(usernameLookupQuery)) {
      setRemotePerson(null);
      setRemoteSearching(false);
      return;
    }

    const ownUsername = (currentUsername || '').trim().toLowerCase();
    if (ownUsername && usernameLookupQuery === ownUsername) {
      setRemotePerson(null);
      setRemoteSearching(false);
      return;
    }

    let cancelled = false;
    setRemoteSearching(true);

    const timer = setTimeout(async () => {
      try {
        const { data, error } = await supabase.rpc('find_user_by_username', {
          p_username: usernameLookupQuery,
        });
        if (cancelled) return;
        if (error) {
          setRemotePerson(null);
          return;
        }
        const match = Array.isArray(data) ? data[0] : data;
        if (match && match.id) {
          setRemotePerson(match as RemotePersonResult);
        } else {
          setRemotePerson(null);
        }
      } catch {
        if (!cancelled) setRemotePerson(null);
      } finally {
        if (!cancelled) setRemoteSearching(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [usernameLookupQuery, currentUsername]);

  const matchedClasses = useMemo(() => {
    if (!normalizedQuery) return [];
    return classes.filter((cls) =>
      [cls.title, cls.teacher, cls.block, cls.classCode, cls.school]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(normalizedQuery))
    );
  }, [classes, normalizedQuery]);

  const matchedNotes = useMemo(() => {
    if (!normalizedQuery) return [];
    const results: NoteMatch[] = [];

    for (const cls of classes) {
      for (const file of cls.files || []) {
        const title = file.previewTitle || file.name;
        const haystack = `${title} ${file.name} ${file.previewText || ''}`.toLowerCase();
        if (haystack.includes(normalizedQuery)) {
          results.push({
            key: `file-${cls.id}-${file.id}`,
            classId: cls.id,
            classTitle: cls.title,
            title,
            subtitle: `${cls.title} · File · ${file.date}`,
            kind: 'file',
            fileId: file.id,
          });
        }
      }

      for (const unit of cls.units || []) {
        for (const sub of unit.subUnits || []) {
          for (const note of sub.notes || []) {
            const haystack = `${note.title} ${note.content} ${note.author} ${unit.title} ${sub.title}`.toLowerCase();
            if (haystack.includes(normalizedQuery)) {
              results.push({
                key: `note-${cls.id}-${sub.id}-${note.id}`,
                classId: cls.id,
                classTitle: cls.title,
                title: note.title,
                subtitle: `${cls.title} · ${unit.title}`,
                kind: 'note',
              });
            }
          }
        }
      }
    }

    return results.slice(0, 20);
  }, [classes, normalizedQuery]);

  const matchedFriends = useMemo(() => {
    if (!normalizedQuery) return [];
    return friends.filter((friend) =>
      [friend.name, friend.school, friend.grade, friend.course]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(normalizedQuery))
    );
  }, [friends, normalizedQuery]);

  const showRemotePerson =
    remotePerson && !matchedFriends.some((friend) => friend.id === remotePerson.id);

  const hasAnyResults =
    matchedClasses.length > 0 ||
    matchedNotes.length > 0 ||
    matchedFriends.length > 0 ||
    !!showRemotePerson;

  const openRemotePerson = (person: RemotePersonResult) => {
    select();
    saveRecentSearch(trimmedQuery);
    onPersonOpen({
      id: person.id,
      name: person.display_name || person.username,
      color: ACCENT,
      status: 'offline',
      school: person.school || undefined,
      grade: person.grade || undefined,
      avatarUrl: person.avatar_url || null,
    });
  };

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.largeTitle}>Search</Text>

        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={colors.textTertiary} />
          <TextInput
            ref={inputRef}
            style={styles.searchInput}
            placeholder="Classes, notes, or @username"
            placeholderTextColor={colors.textTertiary}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => saveRecentSearch(trimmedQuery)}
            accessibilityLabel="Search classes, notes, and people"
          />
          {trimmedQuery.length > 0 && (
            <TouchableOpacity
              onPress={() => {
                select();
                setQuery('');
                inputRef.current?.focus();
              }}
              style={styles.clearBtn}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
            </TouchableOpacity>
          )}
        </View>

        {trimmedQuery.length === 0 ? (
          <>
            {recentSearches.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Recent</Text>
                  <TouchableOpacity
                    onPress={clearRecentSearches}
                    style={styles.clearRecentsBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Clear recent searches"
                  >
                    <Text style={styles.clearRecentsText}>Clear</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.chipWrap}>
                  {recentSearches.map((term) => (
                    <TouchableOpacity
                      key={term}
                      style={styles.recentChip}
                      onPress={() => {
                        select();
                        setQuery(term);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Search ${term}`}
                    >
                      <Ionicons name="time-outline" size={14} color={colors.textSecondary} />
                      <Text style={styles.recentChipText}>{term}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>
                {classes.length > 0 ? 'Suggested Classes' : 'Quick Search'}
              </Text>
              {classes.length > 0 ? (
                classes.slice(0, 6).map((cls) => (
                  <TouchableOpacity
                    key={cls.id}
                    style={styles.rowCard}
                    onPress={() => {
                      select();
                      onCourseOpen(cls.id);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${cls.title}`}
                  >
                    <View
                      style={[
                        styles.rowIconBox,
                        { backgroundColor: `${cls.color || ACCENT}18` },
                      ]}
                    >
                      <Ionicons name="book" size={18} color={cls.color || ACCENT} />
                    </View>
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {cls.title}
                      </Text>
                      <Text style={styles.rowSubtitle} numberOfLines={1}>
                        {[cls.block, cls.teacher].filter(Boolean).join(' · ') || 'Open course'}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))
              ) : (
                <View style={styles.emptyCard}>
                  <Ionicons name="sparkles-outline" size={22} color={ACCENT} />
                  <Text style={styles.emptyTitle}>Find classes, notes, and classmates</Text>
                  <Text style={styles.emptySubtitle}>
                    Search across your notes or enter a classmate’s @username above.
                  </Text>
                </View>
              )}
            </View>
          </>
        ) : (
          <>
            {matchedClasses.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Classes</Text>
                {matchedClasses.map((cls) => (
                  <TouchableOpacity
                    key={cls.id}
                    style={styles.rowCard}
                    onPress={() => {
                      select();
                      saveRecentSearch(trimmedQuery);
                      onCourseOpen(cls.id);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${cls.title}`}
                  >
                    <View
                      style={[
                        styles.rowIconBox,
                        { backgroundColor: `${cls.color || ACCENT}18` },
                      ]}
                    >
                      <Ionicons name="book" size={18} color={cls.color || ACCENT} />
                    </View>
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {cls.title}
                      </Text>
                      <Text style={styles.rowSubtitle} numberOfLines={1}>
                        {[cls.block, cls.teacher, cls.classCode].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {matchedNotes.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Notes & Files</Text>
                {matchedNotes.map((item) => (
                  <TouchableOpacity
                    key={item.key}
                    style={styles.rowCard}
                    onPress={() => {
                      select();
                      saveRecentSearch(trimmedQuery);
                      if (item.kind === 'file' && item.fileId !== undefined) {
                        onOpenFile(item.classId, item.fileId);
                      } else {
                        onCourseOpen(item.classId);
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${item.title}`}
                  >
                    <View style={[styles.rowIconBox, { backgroundColor: '#FFF5ED' }]}>
                      <Ionicons
                        name={item.kind === 'file' ? 'folder-open' : 'document-text'}
                        size={18}
                        color={ACCENT}
                      />
                    </View>
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={styles.rowSubtitle} numberOfLines={1}>
                        {item.subtitle}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {(matchedFriends.length > 0 || showRemotePerson || remoteSearching) && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>People</Text>
                {matchedFriends.map((friend) => (
                  <TouchableOpacity
                    key={friend.id}
                    style={styles.rowCard}
                    onPress={() => {
                      select();
                      saveRecentSearch(trimmedQuery);
                      onPersonOpen(friend);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${friend.name}`}
                  >
                    {friend.avatarUrl ? (
                      <Image source={{ uri: friend.avatarUrl }} style={styles.avatar} />
                    ) : (
                      <View style={[styles.rowIconBox, { backgroundColor: `${friend.color || ACCENT}18` }]}>
                        <Ionicons name="person" size={18} color={friend.color || ACCENT} />
                      </View>
                    )}
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {friend.name}
                      </Text>
                      <Text style={styles.rowSubtitle} numberOfLines={1}>
                        {friend.school || friend.grade || 'Friend'}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))}

                {showRemotePerson && remotePerson && (
                  <TouchableOpacity
                    style={styles.rowCard}
                    onPress={() => openRemotePerson(remotePerson)}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${remotePerson.display_name || remotePerson.username}`}
                  >
                    {remotePerson.avatar_url ? (
                      <Image source={{ uri: remotePerson.avatar_url }} style={styles.avatar} />
                    ) : (
                      <View style={[styles.rowIconBox, { backgroundColor: `${ACCENT}16` }]}>
                        <Ionicons name="person-add" size={18} color={ACCENT} />
                      </View>
                    )}
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {remotePerson.display_name || remotePerson.username}
                      </Text>
                      <Text style={styles.rowSubtitle} numberOfLines={1}>
                        {`@${remotePerson.username}${remotePerson.school ? ` · ${remotePerson.school}` : ''}`}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                  </TouchableOpacity>
                )}

                {remoteSearching && (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator size="small" color={ACCENT} />
                    <Text style={styles.loadingText}>Looking up @{usernameLookupQuery}...</Text>
                  </View>
                )}
              </View>
            )}

            {!hasAnyResults && !remoteSearching && (
              <View style={styles.emptyCard}>
                <Ionicons name="search-outline" size={24} color={colors.textTertiary} />
                <Text style={styles.emptyTitle}>No results for “{trimmedQuery}”</Text>
                <Text style={styles.emptySubtitle}>
                  Try another keyword, class name, or an exact @username.
                </Text>
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bgSecondary,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 56,
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  largeTitle: {
    fontSize: 32,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
    marginBottom: 14,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgPrimary,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    paddingHorizontal: 14,
    minHeight: 48,
    gap: 10,
    marginBottom: 20,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: fonts.regular,
    color: colors.textPrimary,
    paddingVertical: 10,
  },
  clearBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -10,
  },
  section: {
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 13,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 10,
  },
  clearRecentsBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
    marginTop: -10,
  },
  clearRecentsText: {
    fontSize: 13,
    fontFamily: fonts.semiBold,
    color: ACCENT,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  recentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
  },
  recentChipText: {
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    marginBottom: 10,
  },
  rowIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.inputBg,
  },
  rowBody: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 15,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
  },
  rowSubtitle: {
    fontSize: 12,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginTop: 2,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  loadingText: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 20,
    borderRadius: 20,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
    textAlign: 'center',
    marginTop: 4,
  },
  emptySubtitle: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
});
