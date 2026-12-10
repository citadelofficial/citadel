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
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts } from '../theme';
import { select } from '../utils/haptics';
import { supabase } from '../lib/supabase';
import { askNotesWithAI, type AskNoteExcerpt } from '../lib/gemini';
import { noteToPreviewSnippet } from '../lib/notePreview';
import { fetchBlockedUserIds, isAuthorBlocked, normalizeTombstoneUnitTitle } from '../lib/classSync';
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
  blockedUserIds?: Set<string>;
  currentUsername?: string;
  currentUserName?: string;
  onCourseOpen: (classId: string) => void;
  onOpenFile: (classId: string, fileId: number) => void;
  onPersonOpen: (person: FriendData) => void;
  onScanOpen?: () => void;
  onFilesOpen?: () => void;
  onFriendsOpen?: () => void;
  aiConsentAt?: string | null;
  aiOptedOut?: boolean;
  requireAIConsent?: (featureName?: string) => Promise<boolean>;
}

interface AskSourceItem {
  key: string;
  index: number;
  title: string;
  classId: string;
  className: string;
  author: string;
  fileId?: number;
}

interface AskAnswerState {
  answer: string;
  sources: AskSourceItem[];
}

const QUESTION_START_REGEX =
  /^(who|what|when|where|why|how|which|explain|define|compare|summarize)\b/i;

const ASK_STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'between', 'but',
  'by', 'can', 'compare', 'could', 'define', 'did', 'do', 'does', 'during',
  'else', 'explain', 'for', 'from', 'had', 'has', 'have', 'he', 'her', 'here',
  'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'like', 'may', 'me',
  'might', 'must', 'my', 'no', 'not', 'of', 'on', 'or', 'our', 'out', 'over',
  's', 'she', 'should', 'so', 'some', 'such', 'summarize', 't', 'than', 'that',
  'the', 'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those',
  'through', 'to', 'under', 'was', 'we', 'were', 'what', 'when', 'where',
  'which', 'who', 'why', 'will', 'with', 'would', 'you', 'your',
]);

function isQuestionQuery(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return trimmed.endsWith('?') || QUESTION_START_REGEX.test(trimmed);
}

function stripMarkdown(input: string, title?: string): string {
  return noteToPreviewSnippet(input, title);
}

function extractQuestionKeywords(query: string): string[] {
  const tokens = normalizeText(query)
    .split(' ')
    .filter((w) => w.length > 0 && !ASK_STOP_WORDS.has(w));
  return Array.from(new Set(tokens));
}

function countKeywordMatches(normText: string, keywords: string[]): number {
  if (!normText) return 0;
  const words = new Set(normText.split(' ').filter(Boolean));
  let hits = 0;
  for (const kw of keywords) {
    if (words.has(kw)) {
      hits += 2;
    } else if (normText.includes(kw)) {
      hits += 1;
    }
  }
  return hits;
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
  blockedUserIds: blockedUserIdsProp,
  currentUsername,
  currentUserName,
  onCourseOpen,
  onOpenFile,
  onPersonOpen,
  onScanOpen,
  onFilesOpen,
  onFriendsOpen,
  aiConsentAt,
  aiOptedOut = false,
  requireAIConsent,
}: Props) {
  const insets = useSafeAreaInsets();
  const { bottomPadding, scrollIndicatorInsets } = useTabBottomPadding();
  const [fallbackBlockedIds, setFallbackBlockedIds] = useState<Set<string>>(new Set());
  const effectiveBlockedUserIds = blockedUserIdsProp ?? fallbackBlockedIds;

  useEffect(() => {
    if (blockedUserIdsProp) return;
    let active = true;
    supabase.auth.getUser().then(async ({ data }) => {
      const uid = data?.user?.id;
      if (active && uid) {
        const ids = await fetchBlockedUserIds(uid);
        if (active) setFallbackBlockedIds(ids);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [blockedUserIdsProp]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [expandedSections, setExpandedSections] = useState<Set<SectionKey>>(new Set());
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [remotePeople, setRemotePeople] = useState<RemotePersonResult[]>([]);
  const [remoteSearching, setRemoteSearching] = useState(false);
  const [askLoading, setAskLoading] = useState(false);
  const [askAnswer, setAskAnswer] = useState<AskAnswerState | null>(null);
  const [askAiOff, setAskAiOff] = useState(false);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const askCacheRef = useRef<Map<string, AskAnswerState | null>>(new Map());
  const askRequestIdRef = useRef(0);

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

  useEffect(() => {
    askRequestIdRef.current += 1;
    setAskLoading(false);
    setAskAnswer(null);
    setAskAiOff(false);
  }, [query]);

  const runAskNotes = async (submittedQuery: string, skipConsentGate = false) => {
    const cleanQuery = submittedQuery.trim();
    if (!cleanQuery || !isQuestionQuery(cleanQuery)) return;

    if (!skipConsentGate && !aiConsentAt) {
      if (aiOptedOut) {
        setAskLoading(false);
        setAskAnswer(null);
        setAskAiOff(true);
        return;
      }
      const allowed = requireAIConsent ? await requireAIConsent('Ask your notes') : false;
      if (!allowed) {
        setAskLoading(false);
        setAskAnswer(null);
        setAskAiOff(true);
        return;
      }
    }

    setAskAiOff(false);

    const cacheKey = cleanQuery.toLowerCase();
    if (askCacheRef.current.has(cacheKey)) {
      const cached = askCacheRef.current.get(cacheKey) || null;
      setAskLoading(false);
      setAskAnswer(cached);
      return;
    }

    const keywords = extractQuestionKeywords(cleanQuery);
    if (keywords.length === 0 || classes.length === 0) {
      setAskLoading(false);
      setAskAnswer(null);
      return;
    }

    const reqId = ++askRequestIdRef.current;
    setAskLoading(true);
    setAskAnswer(null);

    try {
      const seenKeys = new Set<string>();
      const candidates: Array<{
        key: string;
        title: string;
        classId: string;
        className: string;
        author: string;
        text: string;
        fileId?: number;
        score: number;
      }> = [];

      const ownNameLower = (currentUserName || '').trim().toLowerCase();
      const ownHandleLower = (currentUsername || '').trim().toLowerCase().replace(/^@/, '');

      const resolveAuthor = (rawAuthor: string | undefined, isOwnRow: boolean, peerFallback?: string): string => {
        if (isOwnRow) return 'You';
        const trimmedAuthor = (rawAuthor || '').trim();
        const lower = trimmedAuthor.toLowerCase();
        if (!trimmedAuthor || lower === 'you') {
          return peerFallback || 'You';
        }
        if (ownNameLower && lower === ownNameLower) return 'You';
        if (ownHandleLower && lower.replace(/^@/, '') === ownHandleLower) return 'You';
        return trimmedAuthor.split(/\s+/)[0];
      };

      const addCandidate = (entry: {
        dedupeKey: string;
        key: string;
        title: string;
        rawBody: string;
        classId: string;
        className: string;
        author: string;
        fileId?: number;
      }) => {
        if (seenKeys.has(entry.dedupeKey)) return;
        const plainBody = stripMarkdown(entry.rawBody);
        const cleanTitle = (entry.title || '').trim() || 'Untitled Note';
        if (!plainBody && !cleanTitle) return;

        const titleHits = countKeywordMatches(normalizeText(cleanTitle), keywords);
        const bodyHits = countKeywordMatches(normalizeText(plainBody), keywords);
        if (titleHits === 0 && bodyHits === 0) return;

        seenKeys.add(entry.dedupeKey);
        candidates.push({
          key: entry.key,
          title: cleanTitle,
          classId: entry.classId,
          className: entry.className,
          author: entry.author,
          text: plainBody.slice(0, 1500),
          fileId: entry.fileId,
          score: titleHits * 4 + bodyHits,
        });
      };

      const collectClassContent = (
        targetClassId: string,
        targetClassName: string,
        sourceClass: ClassData,
        options: { isOwnRow: boolean; peerFallback?: string; allowFileOpen: boolean; rowPrefix: string },
        tombstones?: ClassData['deleted'],
      ) => {
        const deletedNoteSet = new Set(tombstones?.notes || []);
        const deletedFileSet = new Set(tombstones?.files || []);
        const deletedUnitSet = new Set((tombstones?.units || []).map(normalizeTombstoneUnitTitle));

        for (const unit of sourceClass.units || []) {
          if (deletedUnitSet.has(normalizeTombstoneUnitTitle(unit.title))) continue;
          for (const sub of unit.subUnits || []) {
            for (const note of sub.notes || []) {
              if (deletedNoteSet.has(note.id) || isAuthorBlocked(note.authorId, effectiveBlockedUserIds)) continue;
              const title = (note.title || '').trim() || sub.title || unit.title;
              const plainSnippet = stripMarkdown(note.content || '').slice(0, 80).toLowerCase();
              addCandidate({
                dedupeKey: `${targetClassId}::note::${title.toLowerCase()}::${plainSnippet}`,
                key: `${options.rowPrefix}-${targetClassId}-${sub.id}-${note.id}`,
                title,
                rawBody: note.content || '',
                classId: targetClassId,
                className: targetClassName,
                author: resolveAuthor(note.author, options.isOwnRow, options.peerFallback),
              });
            }
          }
        }

        for (const file of sourceClass.files || []) {
          if (deletedFileSet.has(file.id)) continue;
          if (!file.previewText || !file.previewText.trim()) continue;
          const title = (file.previewTitle || file.name || '').trim() || 'Scanned Note';
          const plainSnippet = stripMarkdown(file.previewText).slice(0, 80).toLowerCase();
          addCandidate({
            dedupeKey: `${targetClassId}::file::${title.toLowerCase()}::${plainSnippet}`,
            key: `${options.rowPrefix}-file-${targetClassId}-${file.id}`,
            title,
            rawBody: file.previewText,
            classId: targetClassId,
            className: targetClassName,
            author: options.isOwnRow ? 'You' : options.peerFallback || 'You',
            fileId: options.allowFileOpen ? file.id : undefined,
          });
        }
      };

      const classByCode = new Map<string, ClassData>();
      for (const cls of classes) {
        const normalizedCode = (cls.classCode || '').trim().toUpperCase();
        if (normalizedCode && !classByCode.has(normalizedCode)) {
          classByCode.set(normalizedCode, cls);
        }
        collectClassContent(cls.id, cls.title, cls, {
          isOwnRow: false,
          allowFileOpen: true,
          rowPrefix: 'local',
        });
      }

      const codes = Array.from(classByCode.keys());
      if (codes.length > 0) {
        try {
          const [authRes, notesRes] = await Promise.all([
            supabase.auth.getUser(),
            supabase
              .from('class_notes')
              .select('class_code, user_id, class_data')
              .in('class_code', codes),
          ]);
          if (reqId !== askRequestIdRef.current) return;

          const currentUserId = authRes.data?.user?.id;
          const rows = Array.isArray(notesRes.data) ? notesRes.data : [];
          rows.forEach((row: any, rowIdx: number) => {
            const code = String(row?.class_code || '').trim().toUpperCase();
            const targetClass = classByCode.get(code);
            if (!targetClass || !row?.class_data) return;

            const isOwnRow = !!currentUserId && row.user_id === currentUserId;
            const peerName = friends.find((f) => f.id === row.user_id)?.name;
            const peerFallback = peerName ? peerName.trim().split(/\s+/)[0] : 'Classmate';

            collectClassContent(targetClass.id, targetClass.title, row.class_data as ClassData, {
              isOwnRow,
              peerFallback,
              allowFileOpen: false,
              rowPrefix: `peer-${rowIdx}`,
            }, targetClass.deleted);
          });
        } catch {
          // Proceed with local class notes if remote query fails
        }
      }

      if (reqId !== askRequestIdRef.current) return;

      const topNotes = candidates
        .sort((a, b) => b.score - a.score || b.text.length - a.text.length)
        .slice(0, 8);

      if (topNotes.length === 0) {
        setAskLoading(false);
        setAskAnswer(null);
        return;
      }

      const excerpts: AskNoteExcerpt[] = topNotes.map((item, idx) => ({
        index: idx + 1,
        title: item.title,
        className: item.className,
        author: item.author,
        text: item.text,
      }));

      const aiResult = await askNotesWithAI({
        question: cleanQuery,
        notes: excerpts,
      });

      if (reqId !== askRequestIdRef.current) return;

      if (!aiResult) {
        askCacheRef.current.set(cacheKey, null);
        setAskLoading(false);
        setAskAnswer(null);
        return;
      }

      const sources: AskSourceItem[] = aiResult.citedIndices
        .map((idx) => {
          const item = topNotes[idx - 1];
          if (!item) return null;
          return {
            key: `src-${idx}-${item.key}`,
            index: idx,
            title: item.title,
            classId: item.classId,
            className: item.className,
            author: item.author,
            fileId: item.fileId,
          } as AskSourceItem;
        })
        .filter((s): s is AskSourceItem => s !== null);

      const finalState: AskAnswerState = {
        answer: aiResult.answer,
        sources,
      };
      askCacheRef.current.set(cacheKey, finalState);
      setAskLoading(false);
      setAskAnswer(finalState);
    } catch {
      if (reqId === askRequestIdRef.current) {
        setAskLoading(false);
        setAskAnswer(null);
      }
    }
  };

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
            if (isAuthorBlocked(note.authorId, effectiveBlockedUserIds)) continue;
            const rank = scoreFuzzyMatch(trimmedQuery, [
              note.title,
              note.content,
              unit.title,
              sub.title,
            ]);
            if (rank === 0) continue;

            let matchContext: string | undefined;
            if (note.content) {
              const cleanContent = noteToPreviewSnippet(note.content, note.title);
              const lowerClean = cleanContent.toLowerCase();
              const hitWord = words.find((w) => lowerClean.includes(w));
              if (hitWord) {
                const idx = lowerClean.indexOf(hitWord);
                const start = Math.max(0, idx - 28);
                const end = Math.min(cleanContent.length, idx + hitWord.length + 32);
                matchContext =
                  (start > 0 ? '…' : '') +
                  cleanContent.slice(start, end).replace(/\s+/g, ' ').trim() +
                  (end < cleanContent.length ? '…' : '');
              } else if (cleanContent) {
                matchContext = cleanContent.slice(0, 80) + (cleanContent.length > 80 ? '…' : '');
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
  }, [classes, trimmedQuery, effectiveBlockedUserIds]);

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
  }, [classes, trimmedQuery, effectiveBlockedUserIds]);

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
            onSubmitEditing={() => {
              saveRecentSearch(trimmedQuery);
              if (isQuestionQuery(trimmedQuery)) {
                void runAskNotes(trimmedQuery);
              }
            }}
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
            {askLoading && (
              <View style={styles.section}>
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={ACCENT} />
                </View>
              </View>
            )}

            {!askLoading && askAiOff && (
              <View style={styles.section}>
                <View style={styles.askAiOffRow}>
                  <Ionicons name="sparkles-outline" size={18} color={ACCENT} />
                  <Text style={styles.askAiOffText}>
                    Ask your notes uses AI. Turn on AI features in Profile to use it.
                  </Text>
                  {requireAIConsent && (
                    <TouchableOpacity
                      style={styles.askTurnOnBtn}
                      hitSlop={{ top: 4, bottom: 4 }}
                      onPress={() => {
                        void (async () => {
                          const ok = await requireAIConsent('Ask your notes');
                          if (ok) {
                            await runAskNotes(trimmedQuery, true);
                          }
                        })();
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Turn on AI features"
                    >
                      <Text style={styles.askTurnOnText}>Turn On</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}

            {!askLoading && askAnswer && (
              <View style={styles.section}>
                <View style={styles.askCard} accessibilityLabel={askAnswer.answer}>
                  <View style={styles.askHeaderRow}>
                    <SymbolView
                      name="sparkles"
                      size={13}
                      weight="semibold"
                      tintColor={ACCENT}
                      fallback={<Ionicons name="sparkles" size={13} color={ACCENT} />}
                    />
                    <Text style={styles.askHeaderLabel}>From your notes</Text>
                  </View>
                  <Text style={styles.askAnswerText} selectable>
                    {askAnswer.answer}
                  </Text>
                  {askAnswer.sources.length > 0 && (
                    <View style={styles.askSourcesBlock}>
                      <Text style={styles.askSourcesHeading}>Sources</Text>
                      {askAnswer.sources.map((src) => (
                        <TouchableOpacity
                          key={src.key}
                          style={styles.askSourceRow}
                          onPress={() => {
                            select();
                            saveRecentSearch(trimmedQuery);
                            if (src.fileId !== undefined) {
                              onOpenFile(src.classId, src.fileId);
                            } else {
                              onCourseOpen(src.classId);
                            }
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${src.title}, ${src.className}, by ${src.author}`}
                        >
                          <View style={styles.askSourceBadge}>
                            <Text style={styles.askSourceBadgeText}>{src.index}</Text>
                          </View>
                          <View style={styles.rowBody}>
                            <Text style={styles.rowTitle} numberOfLines={1}>
                              {src.title}
                            </Text>
                            <Text style={styles.rowSubtitle} numberOfLines={1}>
                              {`${src.className} · ${src.author}`}
                            </Text>
                          </View>
                          <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </View>
              </View>
            )}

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

            {!hasAnyResults && !remoteSearching && !askLoading && !askAnswer && !askAiOff && (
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
  askCard: {
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
    gap: 10,
  },
  askHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  askHeaderLabel: {
    fontSize: 12,
    fontFamily: fonts.bold,
    color: ACCENT,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  askAnswerText: {
    fontSize: 15,
    fontFamily: fonts.regular,
    color: colors.textPrimary,
    lineHeight: 22,
  },
  askSourcesBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.warmBorder,
    paddingTop: 10,
    gap: 4,
  },
  askSourcesHeading: {
    fontSize: 12,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  askSourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingVertical: 6,
  },
  askSourceBadge: {
    width: 24,
    height: 24,
    borderRadius: 8,
    backgroundColor: '#FFF5ED',
    alignItems: 'center',
    justifyContent: 'center',
  },
  askSourceBadgeText: {
    fontSize: 12,
    fontFamily: fonts.bold,
    color: ACCENT,
  },
  askAiOffRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 18,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1.5,
    borderColor: colors.warmBorder,
  },
  askAiOffText: {
    flex: 1,
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
    lineHeight: 19,
  },
  askTurnOnBtn: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  askTurnOnText: {
    fontSize: 13,
    fontFamily: fonts.bold,
    color: '#FFFFFF',
  },
});
