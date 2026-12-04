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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts } from '../theme';
import { select } from '../utils/haptics';
import { supabase } from '../lib/supabase';
import { useTabBottomPadding } from '../lib/activeTaskStore';
import type { ClassData, FriendData } from '../types';

const RECENT_SEARCHES_KEY = 'citadel_recent_searches';
const MAX_RECENT_SEARCHES = 6;
const ACCENT = '#730A0A';
const TOP_SECTION_LIMIT = 3;

type SearchFilter = 'all' | 'classes' | 'notes' | 'files' | 'people';
type SectionKey = 'people' | 'classes' | 'notes' | 'files';

interface RemotePersonResult {
  id: string;
  username: string;
  display_name?: string | null;
  avatar_url?: string | null;
  school?: string | null;
  score?: number;
}

interface PeopleEntry {
  key: string;
  person: FriendData;
  subtitle: string;
  rank: number;
}

interface ClassEntry {
  cls: ClassData;
  subtitle: string;
  rank: number;
}

interface NoteEntry {
  key: string;
  classId: string;
  title: string;
  subtitle: string;
  matchContext?: string;
  rank: number;
}

interface FileEntry {
  key: string;
  classId: string;
  fileId: number;
  title: string;
  subtitle: string;
  rank: number;
}

interface Props {
  classes: ClassData[];
  friends: FriendData[];
  currentUsername?: string;
  onCourseOpen: (classId: string) => void;
  onOpenFile: (classId: string, fileId: number) => void;
  onPersonOpen: (person: FriendData) => void;
  onScanOpen?: () => void;
  onFilesOpen?: () => void;
  onFriendsOpen?: () => void;
}

const FILTER_OPTIONS: { key: SearchFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'classes', label: 'Classes' },
  { key: 'notes', label: 'Notes' },
  { key: 'files', label: 'Files' },
  { key: 'people', label: 'People' },
];

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshteinAtMostOne(a: string, b: string): boolean {
  const lenDiff = Math.abs(a.length - b.length);
  if (lenDiff > 1) return false;
  if (a === b) return true;

  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
    } else {
      edits += 1;
      if (edits > 1) return false;
      if (a.length > b.length) i += 1;
      else if (b.length > a.length) j += 1;
      else {
        i += 1;
        j += 1;
      }
    }
  }
  if (i < a.length || j < b.length) edits += 1;
  return edits <= 1;
}

/**
 * Ranks local match quality:
 * 4 = exact, 3 = prefix, 2 = substring, 1 = typo (Levenshtein <= 1 for 4+ char words), 0 = no match
 */
function scoreFuzzyMatch(rawQuery: string, fields: Array<string | undefined | null>): number {
  const normQuery = normalizeText(rawQuery);
  if (!normQuery) return 0;

  const normFields = fields.map((f) => normalizeText(String(f || ''))).filter(Boolean);
  if (normFields.length === 0) return 0;

  if (normFields.some((f) => f === normQuery)) return 4;

  const queryWords = normQuery.split(' ').filter(Boolean);
  const allWords = normFields.flatMap((f) => f.split(' ').filter(Boolean));
  const combined = normFields.join(' ');

  if (
    normFields.some((f) => f.startsWith(normQuery)) ||
    queryWords.every((qw) => allWords.some((fw) => fw.startsWith(qw)))
  ) {
    return 3;
  }

  if (
    combined.includes(normQuery) ||
    queryWords.every((qw) => combined.includes(qw))
  ) {
    return 2;
  }

  const allWordsFuzzyMatch = queryWords.every((qw) => {
    if (combined.includes(qw)) return true;
    if (qw.length < 4) return false;
    return allWords.some((fw) => fw.length >= 3 && levenshteinAtMostOne(qw, fw));
  });

  return allWordsFuzzyMatch ? 1 : 0;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function HighlightedText({
  text,
  query,
  style,
  numberOfLines,
}: {
  text: string;
  query: string;
  style: any;
  numberOfLines?: number;
}) {
  const tokens = useMemo(() => {
    const cleaned = query
      .trim()
      .replace(/^@/, '')
      .split(/\s+/)
      .map((w) => w.replace(/[^a-zA-Z0-9_.]/g, ''))
      .filter((w) => w.length > 0);
    return Array.from(new Set(cleaned)).sort((a, b) => b.length - a.length);
  }, [query]);

  if (!text || tokens.length === 0) {
    return (
      <Text style={style} numberOfLines={numberOfLines}>
        {text}
      </Text>
    );
  }

  const pattern = new RegExp(`(${tokens.map(escapeRegExp).join('|')})`, 'gi');
  const parts = text.split(pattern);

  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {parts.map((part, idx) => {
        if (!part) return null;
        const isMatch = tokens.some((t) => part.toLowerCase() === t.toLowerCase());
        return isMatch ? (
          <Text key={idx} style={styles.highlightMatch}>
            {part}
          </Text>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        );
      })}
    </Text>
  );
}

export function SearchScreen({
  classes,
  friends,
  currentUsername,
  onCourseOpen,
  onOpenFile,
  onPersonOpen,
  onScanOpen,
  onFilesOpen,
  onFriendsOpen,
}: Props) {
  const insets = useSafeAreaInsets();
  const { bottomPadding, scrollIndicatorInsets } = useTabBottomPadding();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [expandedSections, setExpandedSections] = useState<Set<SectionKey>>(new Set());
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [remotePeople, setRemotePeople] = useState<RemotePersonResult[]>([]);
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

  useEffect(() => {
    setExpandedSections(new Set());
  }, [query, filter]);

  const saveRecentSearch = (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    setRecentSearches((prev) => {
      const next = [
        trimmed,
        ...prev.filter((item) => item.toLowerCase() !== trimmed.toLowerCase()),
      ].slice(0, MAX_RECENT_SEARCHES);
      AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const clearRecentSearches = () => {
    select();
    setRecentSearches([]);
    AsyncStorage.removeItem(RECENT_SEARCHES_KEY).catch(() => {});
  };

  const toggleExpandSection = (section: SectionKey) => {
    select();
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      return next;
    });
  };

  const trimmedQuery = query.trim();
  const cleanPeopleQuery = trimmedQuery.replace(/^@/, '').trim();

  useEffect(() => {
    if (cleanPeopleQuery.length < 2) {
      setRemotePeople([]);
      setRemoteSearching(false);
      return;
    }

    let cancelled = false;
    setRemoteSearching(true);

    const timer = setTimeout(async () => {
      try {
        const { data, error } = await supabase.rpc('search_people', {
          p_query: trimmedQuery,
          p_limit: 10,
        });
        if (cancelled) return;
        if (error || !Array.isArray(data)) {
          setRemotePeople([]);
          return;
        }
        const ownUsername = (currentUsername || '').trim().toLowerCase();
        const filtered = (data as RemotePersonResult[]).filter(
          (row) => row?.id && (!ownUsername || row.username?.toLowerCase() !== ownUsername)
        );
        setRemotePeople(filtered.slice(0, 10));
      } catch {
        if (!cancelled) setRemotePeople([]);
      } finally {
        if (!cancelled) setRemoteSearching(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmedQuery, cleanPeopleQuery, currentUsername]);

  const matchedPeople = useMemo<PeopleEntry[]>(() => {
    if (!trimmedQuery) return [];
    const byId = new Map<string, PeopleEntry>();

    friends.forEach((friend) => {
      const rank = scoreFuzzyMatch(trimmedQuery, [friend.name, friend.username]);
      if (rank > 0) {
        const subParts = [
          friend.username ? `@${friend.username}` : undefined,
          friend.school || friend.grade || 'Friend',
        ].filter(Boolean);
        byId.set(friend.id, {
          key: `friend-${friend.id}`,
          person: friend,
          subtitle: subParts.join(' · '),
          rank: rank * 10 + 1,
        });
      }
    });

    remotePeople.forEach((rp) => {
      if (byId.has(rp.id)) return;
      const person: FriendData = {
        id: rp.id,
        name: rp.display_name || rp.username,
        username: rp.username,
        color: ACCENT,
        status: 'offline',
        school: rp.school || undefined,
        avatarUrl: rp.avatar_url || null,
      };
      byId.set(rp.id, {
        key: `remote-${rp.id}`,
        person,
        subtitle: [`@${rp.username}`, rp.school].filter(Boolean).join(' · '),
        rank: typeof rp.score === 'number' ? rp.score : 1,
      });
    });

    return Array.from(byId.values()).sort((a, b) => b.rank - a.rank).slice(0, 15);
  }, [friends, remotePeople, trimmedQuery]);

  const matchedClasses = useMemo<ClassEntry[]>(() => {
    if (!trimmedQuery) return [];
    return classes
      .map((cls) => {
        const rank = scoreFuzzyMatch(trimmedQuery, [
          cls.title,
          cls.teacher,
          cls.block,
          cls.classCode,
          cls.school,
        ]);
        return {
          cls,
          subtitle: [cls.block, cls.teacher, cls.classCode].filter(Boolean).join(' · ') || 'Course',
          rank,
        };
      })
      .filter((entry) => entry.rank > 0)
      .sort((a, b) => b.rank - a.rank);
  }, [classes, trimmedQuery]);

  const matchedNotes = useMemo<NoteEntry[]>(() => {
    if (!trimmedQuery) return [];
    const results: NoteEntry[] = [];
    const words = normalizeText(trimmedQuery).split(' ').filter(Boolean);

    for (const cls of classes) {
      for (const unit of cls.units || []) {
        for (const sub of unit.subUnits || []) {
          for (const note of sub.notes || []) {
            const rank = scoreFuzzyMatch(trimmedQuery, [
              note.title,
              note.content,
              unit.title,
              sub.title,
            ]);
            if (rank === 0) continue;

            let matchContext: string | undefined;
            if (note.content) {
              const lowerContent = note.content.toLowerCase();
              const hitWord = words.find((w) => lowerContent.includes(w));
              if (hitWord) {
                const idx = lowerContent.indexOf(hitWord);
                const start = Math.max(0, idx - 28);
                const end = Math.min(note.content.length, idx + hitWord.length + 32);
                matchContext =
                  (start > 0 ? '…' : '') +
                  note.content.slice(start, end).replace(/\s+/g, ' ').trim() +
                  (end < note.content.length ? '…' : '');
              }
            }

            results.push({
              key: `note-${cls.id}-${sub.id}-${note.id}`,
              classId: cls.id,
              title: note.title,
              subtitle: `${cls.title} · ${unit.title} · ${sub.title}`,
              matchContext,
              rank,
            });
          }
        }
      }
    }

    return results.sort((a, b) => b.rank - a.rank);
  }, [classes, trimmedQuery]);

  const matchedFiles = useMemo<FileEntry[]>(() => {
    if (!trimmedQuery) return [];
    const results: FileEntry[] = [];

    for (const cls of classes) {
      for (const file of cls.files || []) {
        const displayTitle = file.previewTitle || file.name;
        const rank = scoreFuzzyMatch(trimmedQuery, [file.name, file.previewTitle]);
        if (rank === 0) continue;

        results.push({
          key: `file-${cls.id}-${file.id}`,
          classId: cls.id,
          fileId: file.id,
          title: displayTitle,
          subtitle: `${cls.title} · ${file.name} · ${file.date}`,
          rank,
        });
      }
    }

    return results.sort((a, b) => b.rank - a.rank);
  }, [classes, trimmedQuery]);

  const showPeople = (filter === 'all' || filter === 'people') && (matchedPeople.length > 0 || remoteSearching);
  const showClasses = (filter === 'all' || filter === 'classes') && matchedClasses.length > 0;
  const showNotes = (filter === 'all' || filter === 'notes') && matchedNotes.length > 0;
  const showFiles = (filter === 'all' || filter === 'files') && matchedFiles.length > 0;

  const hasAnyResults =
    (filter === 'all' || filter === 'people' ? matchedPeople.length > 0 : false) ||
    (filter === 'all' || filter === 'classes' ? matchedClasses.length > 0 : false) ||
    (filter === 'all' || filter === 'notes' ? matchedNotes.length > 0 : false) ||
    (filter === 'all' || filter === 'files' ? matchedFiles.length > 0 : false);

  const quickActions = [
    onScanOpen && {
      key: 'action-scan',
      title: 'Scan Notes',
      subtitle: 'Camera, gallery, or document import',
      icon: 'scan-outline' as const,
      onPress: onScanOpen,
    },
    onFilesOpen && {
      key: 'action-files',
      title: 'Browse Files',
      subtitle: 'View all class files & notes',
      icon: 'folder-outline' as const,
      onPress: onFilesOpen,
    },
    onFriendsOpen && {
      key: 'action-friends',
      title: 'People & Chat',
      subtitle: 'Friends, requests, and messaging',
      icon: 'people-outline' as const,
      onPress: onFriendsOpen,
    },
  ].filter(Boolean) as Array<{
    key: string;
    title: string;
    subtitle: string;
    icon: keyof typeof Ionicons.glyphMap;
    onPress: () => void;
  }>;

  const renderSectionHeader = (title: string, totalCount: number, section: SectionKey) => {
    const isExpanded = expandedSections.has(section);
    const canSeeAll = filter === 'all' && totalCount > TOP_SECTION_LIMIT;
    return (
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {canSeeAll && (
          <TouchableOpacity
            onPress={() => toggleExpandSection(section)}
            style={styles.seeAllBtn}
            accessibilityRole="button"
            accessibilityLabel={isExpanded ? `Show fewer ${title.toLowerCase()}` : `See all ${title.toLowerCase()}`}
          >
            <Text style={styles.seeAllText}>{isExpanded ? 'Show Less' : 'See All'}</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  return (
    <View collapsable={false} style={[styles.container, { paddingTop: insets.top }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPadding }]}
        contentInsetAdjustmentBehavior="automatic"
        scrollIndicatorInsets={scrollIndicatorInsets}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerRow}>
          <Text style={styles.largeTitle}>Search</Text>
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={colors.textTertiary} />
          <TextInput
            ref={inputRef}
            style={styles.searchInput}
            placeholder="Search people, classes, notes"
            placeholderTextColor={colors.textTertiary}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => saveRecentSearch(trimmedQuery)}
            accessibilityLabel="Search people, classes, and notes"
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

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
          style={styles.filterScroll}
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => {
                  select();
                  setFilter(opt.key);
                }}
                accessibilityRole="tab"
                accessibilityLabel={`${opt.label} filter`}
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {trimmedQuery.length === 0 ? (
          <>
            {recentSearches.length > 0 && (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Recent</Text>
                  <TouchableOpacity
                    onPress={clearRecentSearches}
                    style={styles.seeAllBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Clear recent searches"
                  >
                    <Text style={styles.seeAllText}>Clear</Text>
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

            {quickActions.length > 0 && (
              <View style={styles.section}>
                <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>Quick Actions</Text>
                {quickActions.map((action) => (
                  <TouchableOpacity
                    key={action.key}
                    style={styles.rowCard}
                    onPress={() => {
                      select();
                      action.onPress();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={action.title}
                  >
                    <View style={[styles.rowIconBox, { backgroundColor: `${ACCENT}14` }]}>
                      <Ionicons name={action.icon} size={18} color={ACCENT} />
                    </View>
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {action.title}
                      </Text>
                      <Text style={styles.rowSubtitle} numberOfLines={1}>
                        {action.subtitle}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))}
              </View>
            )}

            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>
                {classes.length > 0 ? 'Suggested Classes' : 'Start Searching'}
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
                  <Text style={styles.emptyTitle}>Find people, classes, and notes</Text>
                  <Text style={styles.emptySubtitle}>
                    Search across your notes, files, or look up classmates by name or username.
                  </Text>
                </View>
              )}
            </View>
          </>
        ) : (
          <>
            {showPeople && (
              <View style={styles.section}>
                {renderSectionHeader('People', matchedPeople.length, 'people')}
                {(filter === 'all' && !expandedSections.has('people')
                  ? matchedPeople.slice(0, TOP_SECTION_LIMIT)
                  : matchedPeople
                ).map((item) => (
                  <TouchableOpacity
                    key={item.key}
                    style={styles.rowCard}
                    onPress={() => {
                      select();
                      saveRecentSearch(trimmedQuery);
                      onPersonOpen(item.person);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${item.person.name}`}
                  >
                    {item.person.avatarUrl ? (
                      <Image source={{ uri: item.person.avatarUrl }} style={styles.avatar} />
                    ) : (
                      <View style={[styles.rowIconBox, { backgroundColor: `${ACCENT}16` }]}>
                        <Ionicons name="person" size={18} color={ACCENT} />
                      </View>
                    )}
                    <View style={styles.rowBody}>
                      <HighlightedText
                        text={item.person.name}
                        query={trimmedQuery}
                        style={styles.rowTitle}
                        numberOfLines={1}
                      />
                      <HighlightedText
                        text={item.subtitle}
                        query={trimmedQuery}
                        style={styles.rowSubtitle}
                        numberOfLines={1}
                      />
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))}
                {remoteSearching && (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator size="small" color={ACCENT} />
                    <Text style={styles.loadingText}>Searching people…</Text>
                  </View>
                )}
              </View>
            )}

            {showClasses && (
              <View style={styles.section}>
                {renderSectionHeader('Classes', matchedClasses.length, 'classes')}
                {(filter === 'all' && !expandedSections.has('classes')
                  ? matchedClasses.slice(0, TOP_SECTION_LIMIT)
                  : matchedClasses
                ).map((entry) => (
                  <TouchableOpacity
                    key={entry.cls.id}
                    style={styles.rowCard}
                    onPress={() => {
                      select();
                      saveRecentSearch(trimmedQuery);
                      onCourseOpen(entry.cls.id);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${entry.cls.title}`}
                  >
                    <View
                      style={[
                        styles.rowIconBox,
                        { backgroundColor: `${entry.cls.color || ACCENT}18` },
                      ]}
                    >
                      <Ionicons name="book" size={18} color={entry.cls.color || ACCENT} />
                    </View>
                    <View style={styles.rowBody}>
                      <HighlightedText
                        text={entry.cls.title}
                        query={trimmedQuery}
                        style={styles.rowTitle}
                        numberOfLines={1}
                      />
                      <HighlightedText
                        text={entry.subtitle}
                        query={trimmedQuery}
                        style={styles.rowSubtitle}
                        numberOfLines={1}
                      />
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {showNotes && (
              <View style={styles.section}>
                {renderSectionHeader('Notes', matchedNotes.length, 'notes')}
                {(filter === 'all' && !expandedSections.has('notes')
                  ? matchedNotes.slice(0, TOP_SECTION_LIMIT)
                  : matchedNotes
                ).map((item) => (
                  <TouchableOpacity
                    key={item.key}
                    style={styles.rowCard}
                    onPress={() => {
                      select();
                      saveRecentSearch(trimmedQuery);
                      onCourseOpen(item.classId);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${item.title}`}
                  >
                    <View style={[styles.rowIconBox, { backgroundColor: '#FFF5ED' }]}>
                      <Ionicons name="document-text" size={18} color={ACCENT} />
                    </View>
                    <View style={styles.rowBody}>
                      <HighlightedText
                        text={item.title}
                        query={trimmedQuery}
                        style={styles.rowTitle}
                        numberOfLines={1}
                      />
                      <HighlightedText
                        text={item.subtitle}
                        query={trimmedQuery}
                        style={styles.rowSubtitle}
                        numberOfLines={1}
                      />
                      {item.matchContext && (
                        <HighlightedText
                          text={item.matchContext}
                          query={trimmedQuery}
                          style={styles.contextLine}
                          numberOfLines={1}
                        />
                      )}
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {showFiles && (
              <View style={styles.section}>
                {renderSectionHeader('Files', matchedFiles.length, 'files')}
                {(filter === 'all' && !expandedSections.has('files')
                  ? matchedFiles.slice(0, TOP_SECTION_LIMIT)
                  : matchedFiles
                ).map((item) => (
                  <TouchableOpacity
                    key={item.key}
                    style={styles.rowCard}
                    onPress={() => {
                      select();
                      saveRecentSearch(trimmedQuery);
                      onOpenFile(item.classId, item.fileId);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${item.title}`}
                  >
                    <View style={[styles.rowIconBox, { backgroundColor: '#FFF5ED' }]}>
                      <Ionicons name="folder-open" size={18} color={ACCENT} />
                    </View>
                    <View style={styles.rowBody}>
                      <HighlightedText
                        text={item.title}
                        query={trimmedQuery}
                        style={styles.rowTitle}
                        numberOfLines={1}
                      />
                      <HighlightedText
                        text={item.subtitle}
                        query={trimmedQuery}
                        style={styles.rowSubtitle}
                        numberOfLines={1}
                      />
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {!hasAnyResults && !remoteSearching && (
              <View style={styles.emptyCard}>
                <Ionicons name="search-outline" size={24} color={colors.textTertiary} />
                <Text style={styles.emptyTitle}>{`No results for "${trimmedQuery}"`}</Text>
                <Text style={styles.emptySubtitle}>
                  Check the spelling or try a name.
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
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  headerRow: {
    paddingTop: 14,
    marginBottom: 14,
  },
  largeTitle: {
    fontSize: 32,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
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
    marginBottom: 12,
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
  filterScroll: {
    marginBottom: 18,
    marginHorizontal: -24,
  },
  filterRow: {
    paddingHorizontal: 24,
    gap: 8,
  },
  filterChip: {
    minHeight: 38,
    paddingHorizontal: 16,
    borderRadius: 19,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterChipActive: {
    backgroundColor: ACCENT,
    borderColor: ACCENT,
  },
  filterChipText: {
    fontSize: 13,
    fontFamily: fonts.semiBold,
    color: colors.textSecondary,
  },
  filterChipTextActive: {
    color: '#FFFFFF',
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
  },
  seeAllBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
    marginVertical: -10,
  },
  seeAllText: {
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
  contextLine: {
    fontSize: 12,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginTop: 3,
  },
  highlightMatch: {
    fontFamily: fonts.bold,
    color: ACCENT,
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
