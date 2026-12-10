import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  StyleSheet,
  TextInput,
  Modal,
  Share,
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TipBubble } from '../components/TipBubble';
import { useOneTimeTip, type TipId } from '../lib/tips';
import { NoteBodyWebView } from '../components/NoteBodyWebView';
import { exportNoteAsPdf } from '../lib/notePdf';
import { SheetHeader } from '../components/SheetHeader';
import { ShortSheet } from '../components/ShortSheet';
import { tap, select, success, warning, error as hapticError } from '../utils/haptics';
import { colors, fonts } from '../theme';
import { useTabBottomPadding } from '../lib/activeTaskStore';
import { mergeNotesWithAI, generateNoteSummary } from '../lib/gemini';
import { getNoteSignedUrls, deleteNoteFiles } from '../lib/storage';
import { supabase } from '../lib/supabase';
import { fetchBlockedUserIds, isAuthorBlocked, withDeletedTombstones } from '../lib/classSync';
import type { ClassData, FileData, UnitData } from '../types';

const EMPTY_FILES: FileData[] = [];

interface Props {
  classes: ClassData[];
  currentUserId?: string | null;
  blockedUserIds?: Set<string>;
  initialClassId: string;
  initialFileId?: number | null;
  onBack: () => void;
  onScan?: () => void;
  onUpdateClass: (updatedClass: ClassData, options?: { immediate?: boolean }) => void;
  onRequestAIConsent?: (featureName?: string) => Promise<boolean>;
  requireAIConsent?: (featureName?: string) => Promise<boolean>;
  hasAIConsent?: boolean;
  seenTips?: TipId[];
  tipsLoaded?: boolean;
  tipsResetVersion?: number;
  onMarkTipSeen?: (id: TipId) => void;
}

type FileFilter = 'all' | 'camera' | 'library' | 'document';
type DetailTab = 'overview' | 'summary' | 'activity';
type ViewMode = 'flat' | 'organized';

interface ClassNoteRef {
  key: string;
  unitId: number;
  subUnitId: string;
  title: string;
  author: string;
  content: string;
}

/** Checks if a thumbnail URL is a remote (HTTP) URL that can be loaded on any device */
function isRemoteUrl(uri?: string): boolean {
  if (!uri) return false;
  return uri.startsWith('http://') || uri.startsWith('https://');
}

export function FilesScreen({
  classes,
  currentUserId,
  blockedUserIds: blockedUserIdsProp,
  initialClassId,
  initialFileId,
  onBack,
  onScan,
  onUpdateClass,
  onRequestAIConsent,
  requireAIConsent: requireAIConsentProp,
  hasAIConsent = false,
  seenTips = [],
  tipsLoaded = false,
  tipsResetVersion = 0,
  onMarkTipSeen = () => { },
}: Props) {
  const requireAIConsent = requireAIConsentProp || onRequestAIConsent;
  const authUserIdRef = useRef<string | undefined>(currentUserId || undefined);
  if (currentUserId) authUserIdRef.current = currentUserId;
  const [fallbackBlockedIds, setFallbackBlockedIds] = useState<Set<string>>(new Set());
  const effectiveBlockedUserIds = blockedUserIdsProp ?? fallbackBlockedIds;

  useEffect(() => {
    let active = true;
    (async () => {
      let uid = currentUserId || authUserIdRef.current;
      if (!uid) {
        const { data } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
        uid = data?.user?.id;
        if (active && uid) authUserIdRef.current = uid;
      }
      if (active && uid && !blockedUserIdsProp) {
        const ids = await fetchBlockedUserIds(uid);
        if (active) setFallbackBlockedIds(ids);
      }
    })();
    return () => { active = false; };
  }, [currentUserId, blockedUserIdsProp]);
  const initialIndex = Math.max(0, classes.findIndex((c) => c.id === initialClassId));
  const [activeTab, setActiveTab] = useState(initialIndex);
  const [selectedFile, setSelectedFile] = useState<FileData | null>(null);
  const [fileQuery, setFileQuery] = useState('');
  const [fileFilter, setFileFilter] = useState<FileFilter>('all');
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');

  const [showMoveModal, setShowMoveModal] = useState(false);
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [showMenuModal, setShowMenuModal] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');

  const [moveUnitId, setMoveUnitId] = useState<number | null>(null);
  const [moveSubUnitId, setMoveSubUnitId] = useState<string | null>(null);

  const [mergeUnitId, setMergeUnitId] = useState<number | null>(null);
  const [mergeSubUnitId, setMergeSubUnitId] = useState<string | null>(null);
  const [selectedMergeNotes, setSelectedMergeNotes] = useState<string[]>([]);

  const [actionStatus, setActionStatus] = useState('');
  const [isMerging, setIsMerging] = useState(false);
  const [mergedResult, setMergedResult] = useState<{ title: string; content: string } | null>(null);
  const [showMergedViewer, setShowMergedViewer] = useState(false);

  const insets = useSafeAreaInsets();
  const { bottomPadding, scrollIndicatorInsets } = useTabBottomPadding();
  const currentClass = classes[activeTab] || classes[0];
  const currentClassRef = useRef(currentClass);
  currentClassRef.current = currentClass;
  const classAccent = currentClass?.color || colors.maroon;
  const files = useMemo(() => currentClass?.files ?? EMPTY_FILES, [currentClass?.files]);

  // AI-generated summary state
  const [aiSummaryBullets, setAiSummaryBullets] = useState<string[]>([]);
  const [aiSummaryLoading, setAiSummaryLoading] = useState(false);
  const [aiSummaryError, setAiSummaryError] = useState<string | null>(null);
  const summaryCache = useRef<Record<number, string[]>>({});

  // Signed URLs cache for private note images
  const [signedUrlMap, setSignedUrlMap] = useState<Record<string, string>>({});

  // Resolve and refresh signed URLs for private files in the 'notes' bucket
  useEffect(() => {
    let isMounted = true;
    const pathsToResolve = new Set<string>();

    files.forEach((f) => {
      if (f.thumbnail) pathsToResolve.add(f.thumbnail);
      if (f.pageImages) f.pageImages.forEach((p) => pathsToResolve.add(p));
    });

    if (pathsToResolve.size === 0) return;

    const fetchUrls = () => {
      getNoteSignedUrls(Array.from(pathsToResolve), 3600).then((urls) => {
        if (isMounted && Object.keys(urls).length > 0) {
          setSignedUrlMap((prev) => ({ ...prev, ...urls }));
        }
      });
    };

    fetchUrls();

    // Refresh signed URLs every 50 minutes so they remain valid while screen is open
    const refreshInterval = setInterval(fetchUrls, 50 * 60 * 1000);

    return () => {
      isMounted = false;
      clearInterval(refreshInterval);
    };
  }, [files]);

  const resolveImageUri = useCallback((rawUri?: string | null): string => {
    if (!rawUri) return '';
    return signedUrlMap[rawUri] || rawUri;
  }, [signedUrlMap]);

  // Memoize page images for stable FlatList data
  const allPages = useMemo(() => {
    if (!selectedFile) return [];
    let pages: string[] = [];
    if (selectedFile.pageImages && selectedFile.pageImages.length > 0) {
      pages = selectedFile.pageImages;
    } else if (selectedFile.source !== 'document' && selectedFile.thumbnail) {
      pages = [selectedFile.thumbnail];
    }
    return pages.map((p) => resolveImageUri(p));
  }, [selectedFile?.id, selectedFile?.pageImages, selectedFile?.thumbnail, selectedFile?.source, resolveImageUri]);

  // Batch select
  const [batchMode, setBatchMode] = useState(false);
  const [selectedFileIds, setSelectedFileIds] = useState<number[]>([]);
  // Image viewer
  const [viewingImage, setViewingImage] = useState<string | null>(null);
  const [viewerPageIndex, setViewerPageIndex] = useState(0);
  // Pages gallery
  const [showPagesGallery, setShowPagesGallery] = useState(false);
  // View mode
  const [viewMode, setViewMode] = useState<ViewMode>('organized');
  // Track broken thumbnails (e.g. local file:// URIs from other users' devices)
  const [failedThumbnails, setFailedThumbnails] = useState<Set<number>>(new Set());

  const onThumbnailError = useCallback((fileId: number) => {
    setFailedThumbnails(prev => {
      const next = new Set(prev);
      next.add(fileId);
      return next;
    });
  }, []);

  // Auto-select a specific file when navigating from another screen (e.g. Smart Scan recent scans)
  useEffect(() => {
    if (initialFileId != null) {
      // Find the file across the current class's files
      const targetFile = files.find(f => f.id === initialFileId);
      if (targetFile) {
        setSelectedFile(targetFile);
        setDetailTab('overview');
      }
    }
  }, [initialFileId]);

  // Fetch AI summary when the summary tab is selected
  const summaryFetchingRef = useRef(false);
  const selectedFileId = selectedFile?.id ?? null;
  const selectedFileTitle = selectedFile?.previewTitle || selectedFile?.name || '';
  const selectedFileText = selectedFile?.previewText || '';

  useEffect(() => {
    if (detailTab !== 'summary' || selectedFileId === null) return;

    // Use cached result if available
    if (summaryCache.current[selectedFileId]) {
      setAiSummaryBullets(summaryCache.current[selectedFileId]);
      setAiSummaryError(null);
      setAiSummaryLoading(false);
      return;
    }

    // Reset state for un-summarized file
    setAiSummaryBullets([]);
    setAiSummaryError(null);
    setAiSummaryLoading(false);
  }, [detailTab, selectedFileId]);

  const fetchAiSummary = async () => {
    if (!selectedFileId || !selectedFileText || summaryFetchingRef.current) return;

    if (requireAIConsent) {
      const ok = await requireAIConsent('Note Summary');
      if (!ok) return;
    }

    summaryFetchingRef.current = true;
    setAiSummaryLoading(true);
    setAiSummaryError(null);

    try {
      const result = await generateNoteSummary(selectedFileTitle, selectedFileText);
      if (result.success) {
        summaryCache.current[selectedFileId] = result.bullets;
        setAiSummaryBullets(result.bullets);
      } else {
        setAiSummaryError(result.error || 'Could not generate summary.');
      }
    } catch {
      setAiSummaryError('Something went wrong. Please try again.');
    } finally {
      setAiSummaryLoading(false);
      summaryFetchingRef.current = false;
    }
  };

  const toggleBatchSelect = (id: number) => {
    setSelectedFileIds((prev) =>
      prev.includes(id) ? prev.filter((fid) => fid !== id) : [...prev, id]
    );
  };

  const batchDeleteFiles = () => {
    if (selectedFileIds.length === 0) return;
    const count = selectedFileIds.length;
    warning();
    Alert.alert(
      'Delete Files',
      `Delete ${count} selected file${count > 1 ? 's' : ''}? This will also remove any linked notes from your units.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            const filesToDelete = files.filter((f) => selectedFileIds.includes(f.id));
            const titlesToRemove = new Set(filesToDelete.map((f) => f.previewTitle));
            const namesToRemove = new Set(filesToDelete.map((f) => f.name.replace(/\.[^/.]+$/, '')));

            // Delete storage objects from private 'notes' bucket
            const pathsToDelete: string[] = [];
            filesToDelete.forEach((f) => {
              if (f.thumbnail) pathsToDelete.push(f.thumbnail);
              if (f.pageImages) pathsToDelete.push(...f.pageImages);
            });
            deleteNoteFiles(pathsToDelete);

            const removedNoteIds: number[] = [];
            updateCurrentClass((cls) => {
              const updatedUnits = cls.units.map((unit) => ({
                ...unit,
                subUnits: unit.subUnits.map((sub) => ({
                  ...sub,
                  notes: sub.notes.filter((note) => {
                    const shouldRemove = titlesToRemove.has(note.title) || namesToRemove.has(note.title);
                    if (shouldRemove) removedNoteIds.push(note.id);
                    return !shouldRemove;
                  }),
                })),
              }));
              return {
                ...cls,
                files: cls.files.filter((f) => !selectedFileIds.includes(f.id)),
                documents: Math.max(0, cls.documents - count),
                units: updatedUnits,
                deleted: withDeletedTombstones(cls, {
                  files: selectedFileIds,
                  notes: removedNoteIds,
                }),
              };
            }, { immediate: true });
            setSelectedFileIds([]);
            setBatchMode(false);
            setStatus(`${count} file${count > 1 ? 's' : ''} and linked notes deleted.`);
          },
        },
      ]
    );
  };

  // Group files by unit/section for organized view
  const organizedFiles = useMemo(() => {
    if (!currentClass) return [];
    const q = fileQuery.trim().toLowerCase();

    const groups: { unitTitle: string; sectionTitle: string; files: FileData[] }[] = [];
    const assignedFileIds = new Set<number>();

    // Walk each unit/section and find files whose previewTitle matches note titles
    for (const unit of currentClass.units) {
      for (const sub of unit.subUnits) {
        const sectionFiles = files.filter((file) => {
          if (assignedFileIds.has(file.id)) return false;
          // Match by note title or file name containing section info
          const isMatch = sub.notes.some(
            (note) =>
              !isAuthorBlocked(note.authorId, effectiveBlockedUserIds) &&
              (file.previewTitle === note.title ||
              file.name.includes(note.title) ||
              note.title.includes(file.previewTitle))
          );
          return isMatch;
        });

        if (sectionFiles.length > 0) {
          const filtered = sectionFiles.filter((file) => {
            const matchesQuery = `${file.name} ${file.previewTitle}`.toLowerCase().includes(q);
            const matchesFilter = fileFilter === 'all' ? true : (file.source || 'library') === fileFilter;
            return matchesQuery && matchesFilter;
          });
          if (filtered.length > 0) {
            groups.push({ unitTitle: unit.title, sectionTitle: sub.title, files: filtered });
          }
          sectionFiles.forEach((f) => assignedFileIds.add(f.id));
        }
      }
    }

    // Unassigned files
    const unassigned = files.filter((f) => !assignedFileIds.has(f.id)).filter((file) => {
      const matchesQuery = `${file.name} ${file.previewTitle}`.toLowerCase().includes(q);
      const matchesFilter = fileFilter === 'all' ? true : (file.source || 'library') === fileFilter;
      return matchesQuery && matchesFilter;
    });
    if (unassigned.length > 0) {
      groups.push({ unitTitle: 'Unsorted', sectionTitle: 'General', files: unassigned });
    }

    return groups;
  }, [currentClass, files, fileQuery, fileFilter, effectiveBlockedUserIds]);
  const [showFilesTip, dismissFilesTip] = useOneTimeTip(
    'files_workspace',
    seenTips,
    tipsLoaded,
    tipsResetVersion,
    onMarkTipSeen
  );

  const filteredFiles = useMemo(() => {
    const q = fileQuery.trim().toLowerCase();
    return files.filter((file) => {
      const matchesQuery = `${file.name} ${file.previewTitle}`.toLowerCase().includes(q);
      const matchesFilter = fileFilter === 'all' ? true : (file.source || 'library') === fileFilter;
      return matchesQuery && matchesFilter;
    });
  }, [fileFilter, fileQuery, files]);

  const classNotes = useMemo<ClassNoteRef[]>(() => {
    if (!currentClass) return [];
    return currentClass.units.flatMap((unit) =>
      unit.subUnits.flatMap((subUnit) =>
        subUnit.notes
          .filter((note) => !isAuthorBlocked(note.authorId, effectiveBlockedUserIds))
          .map((note) => ({
            key: `${unit.id}-${subUnit.id}-${note.id}`,
            unitId: unit.id,
            subUnitId: subUnit.id,
            title: note.title,
            author: note.author,
            content: note.content,
          }))
      )
    );
  }, [currentClass, effectiveBlockedUserIds]);

  const setStatus = (text: string) => {
    setActionStatus(text);
    setTimeout(() => setActionStatus(''), 1600);
  };

  const updateCurrentClass = (updater: (cls: ClassData) => ClassData, options?: { immediate?: boolean }) => {
    const latest = currentClassRef.current;
    if (!latest) return;
    const next = updater(latest);
    currentClassRef.current = next;
    onUpdateClass(next, options);
  };

  const openMoveToUnit = () => {
    if (!currentClass || !selectedFile) return;
    const firstUnit = currentClass.units[0];
    setMoveUnitId(firstUnit?.id || null);
    setMoveSubUnitId(firstUnit?.subUnits[0]?.id || null);
    setShowMoveModal(true);
  };

  const executeMoveToUnit = () => {
    if (!selectedFile || !currentClass || !moveUnitId || !moveSubUnitId) return;

    updateCurrentClass((cls) => ({
      ...cls,
      units: cls.units.map((unit) =>
        unit.id === moveUnitId
          ? {
            ...unit,
            subUnits: unit.subUnits.map((sub) =>
              sub.id === moveSubUnitId
                ? {
                  ...sub,
                  notes: [
                    ...sub.notes,
                    {
                      id: Date.now(),
                      title: `From File: ${selectedFile.name}`,
                      author: 'You',
                      authorId: authUserIdRef.current,
                      updatedAt: new Date().toISOString(),
                      date: new Date().toLocaleDateString('en-US'),
                      pages: Math.max(1, selectedFile.pages),
                      content: selectedFile.previewText,
                    },
                  ],
                }
                : sub
            ),
          }
          : unit
      ),
    }));

    success();
    setShowMoveModal(false);
    setStatus('Moved into selected unit section.');
  };

  const openMergeModal = async () => {
    if (requireAIConsent) {
      const ok = await requireAIConsent('Smart Merge');
      if (!ok) return;
    }
    if (!currentClass || !selectedFile) return;
    const firstUnit = currentClass.units[0];
    setMergeUnitId(firstUnit?.id || null);
    setMergeSubUnitId(firstUnit?.subUnits[0]?.id || null);
    setSelectedMergeNotes([]);
    setShowMergeModal(true);
  };

  const toggleMergeNote = (key: string) => {
    setSelectedMergeNotes((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
  };

  const executeMerge = async () => {
    if (!selectedFile || !currentClass || !mergeUnitId || !mergeSubUnitId || selectedMergeNotes.length < 2) return;

    if (requireAIConsent) {
      const ok = await requireAIConsent('Smart Merge');
      if (!ok) {
        setShowMergeModal(false);
        return;
      }
    }

    const selectedNotes = classNotes.filter((note) => selectedMergeNotes.includes(note.key));
    setIsMerging(true);

    const result = await mergeNotesWithAI(
      selectedNotes.map((n) => ({ title: n.title, content: n.content, author: n.author }))
    );

    setIsMerging(false);

    if (!result.success) {
      hapticError();
      setShowMergeModal(false);
      setStatus(result.content);
      return;
    }

    const mergedNote = {
      id: Date.now(),
      title: result.title,
      author: 'Citadel AI',
      authorId: authUserIdRef.current,
      updatedAt: new Date().toISOString(),
      date: new Date().toLocaleDateString('en-US'),
      pages: 1,
      content: result.content,
    };

    updateCurrentClass((cls) => ({
      ...cls,
      units: cls.units.map((unit) =>
        unit.id === mergeUnitId
          ? {
            ...unit,
            subUnits: unit.subUnits.map((sub) =>
              sub.id === mergeSubUnitId
                ? { ...sub, notes: [...sub.notes, mergedNote] }
                : sub
            ),
          }
          : unit
      ),
    }));

    success();
    setShowMergeModal(false);
    setMergedResult({ title: result.title, content: result.content });
    setShowMergedViewer(true);
  };

  const downloadMergedToDevice = async () => {
    if (!mergedResult) return;
    const res = await exportNoteAsPdf({
      title: mergedResult.title,
      sectionTitle: currentClass?.title,
      content: mergedResult.content,
      accentColor: classAccent,
      mode: 'download',
    });
    if (!res.ok) {
      setStatus(res.error || 'Could not save to device.');
    }
  };

  const shareFile = async () => {
    if (!selectedFile || !currentClass) return;
    if (selectedFile.previewText?.trim()) {
      const res = await exportNoteAsPdf({
        title: selectedFile.previewTitle || selectedFile.name,
        sectionTitle: currentClass.title,
        date: selectedFile.date,
        content: selectedFile.previewText,
        accentColor: classAccent,
        mode: 'share',
      });
      if (!res.ok) {
        setStatus(res.error || 'Could not share file.');
      }
      return;
    }
    await Share.share({
      message: `${selectedFile.name} (${currentClass.title})\n${selectedFile.previewText}`,
      title: selectedFile.name,
    });
  };

  const submitFileReport = async (reason: string) => {
    if (!selectedFile) return;
    try {
      const { data: authData } = await supabase.auth.getUser();
      const userId = authData?.user?.id;
      if (!userId) return;
      const { error: reportErr } = await supabase.from('reports').insert({
        reporter_id: userId,
        reason,
        content_type: 'file',
        content_id: String(selectedFile.id),
        content_text: `${selectedFile.name}\n${selectedFile.previewText || ''}`,
      });
      if (reportErr) {
        Alert.alert('Report Error', 'Could not submit report. Please try again.');
        return;
      }
      supabase.functions.invoke('send-report-notification', {
        body: {
          table: 'reports',
          reporter_id: userId,
          reason,
          content_type: 'file',
          content_id: String(selectedFile.id),
          content_text: `${selectedFile.name}\n${selectedFile.previewText || ''}`,
        },
      }).catch(() => {});
      Alert.alert('Report Submitted', 'Thank you for reporting. Our moderation team reviews all reports within 24 hours.');
    } catch {
      Alert.alert('Report Error', 'Could not submit report. Please try again.');
    }
  };

  const openFileMenu = () => {
    if (!selectedFile) return;
    setRenameDraft(selectedFile.name);
    setShowMenuModal(true);
  };

  const renameSelectedFile = () => {
    if (!selectedFile || !currentClass) return;
    const newName = renameDraft.trim();
    if (!newName) return;

    updateCurrentClass((cls) => ({
      ...cls,
      files: cls.files.map((file) => (file.id === selectedFile.id ? { ...file, name: newName } : file)),
    }));

    setSelectedFile({ ...selectedFile, name: newName });
    success();
    setStatus('File renamed.');
    setShowMenuModal(false);
  };

  const duplicateSelectedFile = () => {
    if (!selectedFile || !currentClass) return;

    const duplicate: FileData = {
      ...selectedFile,
      id: Date.now(),
      name: `${selectedFile.name.replace(/(\.[^.]+)?$/, '')} (Copy)${selectedFile.name.match(/\.[^.]+$/)?.[0] || ''}`,
      date: new Date().toLocaleDateString('en-US'),
    };

    updateCurrentClass((cls) => ({
      ...cls,
      files: [duplicate, ...cls.files],
      documents: cls.documents + 1,
    }));

    success();
    setStatus('Duplicate created.');
    setShowMenuModal(false);
  };

  const deleteSelectedFile = () => {
    if (!selectedFile || !currentClass) return;

    warning();
    Alert.alert(
      'Delete File',
      'This will also remove any linked notes from your units. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            // Delete storage objects from private 'notes' bucket
            const pathsToDelete: string[] = [];
            if (selectedFile.thumbnail) pathsToDelete.push(selectedFile.thumbnail);
            if (selectedFile.pageImages) pathsToDelete.push(...selectedFile.pageImages);
            deleteNoteFiles(pathsToDelete);

            const removedNoteIds: number[] = [];
            const targetFileId = selectedFile.id;
            const previewTitle = selectedFile.previewTitle;
            const strippedName = selectedFile.name.replace(/\.[^/.]+$/, '');
            updateCurrentClass((cls) => {
              const updatedUnits = cls.units.map((unit) => ({
                ...unit,
                subUnits: unit.subUnits.map((sub) => ({
                  ...sub,
                  notes: sub.notes.filter((note) => {
                    const shouldRemove = note.title === previewTitle || note.title === strippedName;
                    if (shouldRemove) removedNoteIds.push(note.id);
                    return !shouldRemove;
                  }),
                })),
              }));
              return {
                ...cls,
                files: cls.files.filter((file) => file.id !== targetFileId),
                documents: Math.max(0, cls.documents - 1),
                units: updatedUnits,
                deleted: withDeletedTombstones(cls, {
                  files: [targetFileId],
                  notes: removedNoteIds,
                }),
              };
            }, { immediate: true });
            setSelectedFile(null);
            setStatus('File and linked notes deleted.');
            setShowMenuModal(false);
          },
        },
      ]
    );
  };

  if (selectedFile) {
    const mergeSubUnits = currentClass?.units.flatMap((unit) => unit.subUnits.map((sub) => ({ unit, sub }))) || [];

    return (
      <View collapsable={false} style={[styles.container, { paddingTop: insets.top }]}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPadding }]}
          contentInsetAdjustmentBehavior="automatic"
          scrollIndicatorInsets={scrollIndicatorInsets}
        >
          <View style={styles.header}>
            <TouchableOpacity onPress={() => setSelectedFile(null)} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
              <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
            <View style={styles.headerRight}>
              <TouchableOpacity style={styles.iconBtn} onPress={shareFile} accessibilityRole="button" accessibilityLabel="Share file">
                <Ionicons name="share-outline" size={20} color={colors.textPrimary} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.iconBtn} onPress={openFileMenu} accessibilityRole="button" accessibilityLabel="More options">
                <Ionicons name="ellipsis-horizontal" size={20} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
          </View>

          {actionStatus.length > 0 && <Text style={styles.actionStatus}>{actionStatus}</Text>}

          {/* Page Preview — scrollable if multi-page */}
          {allPages.length > 0 && !failedThumbnails.has(selectedFile.id) && (
            <View style={{ marginBottom: 16 }}>
              <FlatList
                data={allPages}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                keyExtractor={(_, i) => `page-${i}`}
                onMomentumScrollEnd={(e) => {
                  const screenW = Dimensions.get('window').width;
                  const previewW = screenW - 48;
                  const idx = Math.round(e.nativeEvent.contentOffset.x / previewW);
                  setViewerPageIndex(idx);
                }}
                renderItem={({ item: uri, index }) => {
                  const screenW = Dimensions.get('window').width;
                  const previewW = screenW - 48;
                  return (
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => {
                        setViewerPageIndex(index);
                        setViewingImage(uri);
                      }}
                      style={{ width: previewW }}
                    >
                      <Image
                        source={{ uri }}
                        style={{ width: previewW, height: 200, borderRadius: 20, backgroundColor: '#FFF5ED' }}
                        resizeMode="cover"
                        onError={() => onThumbnailError(selectedFile.id)}
                      />
                      <View style={[styles.imageExpandBadge, { bottom: 8, right: 8, width: 28, height: 28 }]}>
                        <Ionicons name="expand" size={14} color="white" />
                      </View>
                    </TouchableOpacity>
                  );
                }}
              />
              {allPages.length > 1 && (
                <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 5, marginTop: 8 }}>
                  {allPages.map((_, i) => (
                    <View
                      key={i}
                      style={{
                        width: viewerPageIndex === i ? 18 : 6,
                        height: 6,
                        borderRadius: 3,
                        backgroundColor: viewerPageIndex === i ? classAccent : '#E0D0C0',
                      }}
                    />
                  ))}
                </View>
              )}
            </View>
          )}

          {/* File Meta Card */}
          <View style={styles.fileInfoCard}>
            <View style={styles.fileMeta}>
              <Text style={styles.fileName}>{selectedFile.previewTitle || selectedFile.name}</Text>
              <Text style={styles.fileClass}>{currentClass?.title} • {currentClass?.block}</Text>
              <Text style={styles.fileDate}>Added {selectedFile.date}</Text>
            </View>
          </View>

          <View style={styles.chips}>
            <TouchableOpacity
              style={styles.chip}
              onPress={() => {
                if (allPages.length > 0) setShowPagesGallery(true);
              }}
            >
              <Ionicons name="document-text" size={12} color={classAccent} />
              <Text style={styles.chipText}>{selectedFile.pages} {selectedFile.pages === 1 ? 'Page' : 'Pages'}</Text>
              <Ionicons name="chevron-forward" size={10} color={colors.textTertiary} />
            </TouchableOpacity>
            <View style={styles.chip}><Ionicons name="hardware-chip-outline" size={12} color="#2563eb" /><Text style={styles.chipText}>{selectedFile.size}</Text></View>
            <View style={styles.chip}><Ionicons name="time-outline" size={12} color="#059669" /><Text style={styles.chipText}>{selectedFile.readTime}</Text></View>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.detailTabs}>
            {(['overview', 'summary', 'activity'] as DetailTab[]).map((tab) => (
              <TouchableOpacity
                key={tab}
                style={[styles.detailTab, detailTab === tab && [styles.detailTabActive, { backgroundColor: classAccent }]]}
                onPress={() => setDetailTab(tab)}
              >
                <Text style={[styles.detailTabText, detailTab === tab && styles.detailTabTextActive]}>
                  {tab[0].toUpperCase() + tab.slice(1)}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {detailTab === 'overview' && (
            <View style={styles.detailSection}>
              <Text style={styles.previewHeading}>{selectedFile.previewTitle}</Text>
              <View style={{ marginTop: 8 }}>
                <NoteBodyWebView content={selectedFile.previewText} accentColor={classAccent} />
              </View>

              <View style={styles.quickActionsRow}>
                <TouchableOpacity style={styles.quickActionBtn} onPress={openMoveToUnit}>
                  <Ionicons name="albums" size={16} color={classAccent} />
                  <Text style={[styles.quickActionText, { color: classAccent }]}>Move to Unit</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.quickActionBtn} onPress={openMergeModal}>
                  <Ionicons name="git-merge" size={16} color={classAccent} />
                  <Text style={[styles.quickActionText, { color: classAccent }]}>Merge</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {detailTab === 'summary' && (
            <View style={styles.detailSection}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <Ionicons name="sparkles" size={16} color={classAccent} />
                <Text style={styles.detailSectionTitle}>AI Summary</Text>
              </View>
              {aiSummaryLoading && (
                <View style={{ alignItems: 'center', paddingVertical: 24 }}>
                  <ActivityIndicator size="small" color={classAccent} />
                  <Text style={[styles.summaryText, { marginTop: 8, textAlign: 'center' }]}>Generating summary…</Text>
                </View>
              )}
              {aiSummaryError && !aiSummaryLoading && (
                <View style={{ paddingVertical: 12 }}>
                  <Text style={[styles.summaryText, { color: '#DC2626' }]}>{aiSummaryError}</Text>
                  <TouchableOpacity
                    style={{ marginTop: 8 }}
                    onPress={() => {
                      // Clear cache to force re-fetch
                      if (selectedFile) delete summaryCache.current[selectedFile.id];
                      setAiSummaryError(null);
                      setDetailTab('overview');
                      setTimeout(() => setDetailTab('summary'), 50);
                    }}
                  >
                    <Text style={[styles.quickActionText, { color: classAccent }]}>Retry</Text>
                  </TouchableOpacity>
                </View>
              )}
              {!aiSummaryLoading && !aiSummaryError && aiSummaryBullets.length === 0 && (
                <View style={{ paddingVertical: 16, alignItems: 'center' }}>
                  <Text style={[styles.summaryText, { textAlign: 'center', marginBottom: 12 }]}>
                    Generate key bullet points and review highlights for this file using AI.
                  </Text>
                  <TouchableOpacity
                    style={[styles.modalSaveBtn, { backgroundColor: classAccent, paddingHorizontal: 20, paddingVertical: 10, alignSelf: 'center' }]}
                    onPress={fetchAiSummary}
                    accessibilityRole="button"
                    accessibilityLabel="Generate summary"
                  >
                    <Ionicons name="sparkles" size={14} color="white" />
                    <Text style={styles.modalSaveBtnText}>Generate summary</Text>
                  </TouchableOpacity>
                </View>
              )}
              {!aiSummaryLoading && !aiSummaryError && aiSummaryBullets.map((bullet, idx) => (
                <View key={idx} style={styles.summaryRow}>
                  <Ionicons name="checkmark-circle" size={14} color={classAccent} />
                  <Text style={styles.summaryText}>{bullet}</Text>
                </View>
              ))}
            </View>
          )}

          {detailTab === 'activity' && (
            <View style={styles.detailSection}>
              <Text style={styles.detailSectionTitle}>File Activity</Text>
              <View style={styles.activityItem}>
                <Ionicons
                  name={selectedFile.source === 'camera' ? 'camera-outline' : selectedFile.source === 'document' ? 'document-attach-outline' : 'images-outline'}
                  size={16}
                  color={colors.textSecondary}
                />
                <Text style={styles.activityText}>
                  {selectedFile.source === 'camera' ? 'Scanned with camera' : selectedFile.source === 'document' ? 'Imported from document' : selectedFile.source === 'library' ? 'Added from photo library' : 'File added'}
                </Text>
                <Text style={styles.activityTime}>{selectedFile.date}</Text>
              </View>
              <View style={styles.activityItem}>
                <Ionicons name="sparkles-outline" size={16} color={colors.textSecondary} />
                <Text style={styles.activityText}>AI text extraction completed</Text>
                <Text style={styles.activityTime}>{selectedFile.date}</Text>
              </View>
              <View style={styles.activityItem}>
                <Ionicons name="document-text-outline" size={16} color={colors.textSecondary} />
                <Text style={styles.activityText}>{selectedFile.pages} {selectedFile.pages === 1 ? 'page' : 'pages'} • {selectedFile.size}</Text>
                <Text style={styles.activityTime}>{selectedFile.readTime}</Text>
              </View>
              {currentClass && (
                <View style={styles.activityItem}>
                  <Ionicons name="folder-outline" size={16} color={colors.textSecondary} />
                  <Text style={styles.activityText}>Filed under {currentClass.title}</Text>
                  <Text style={styles.activityTime}>{selectedFile.date}</Text>
                </View>
              )}
            </View>
          )}

          <ShortSheet
            visible={showMoveModal}
            onClose={() => setShowMoveModal(false)}
            title="Move to Unit"
            actionLabel="Move"
            onAction={executeMoveToUnit}
            actionDisabled={!moveUnitId || !moveSubUnitId}
          >
            <Text style={[styles.modalLabel, { marginTop: 0 }]}>Select Unit</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
              {(currentClass?.units || []).map((unit) => (
                <TouchableOpacity
                  key={unit.id}
                  style={[styles.modalChip, moveUnitId === unit.id && styles.modalChipActive]}
                  onPress={() => {
                    select();
                    setMoveUnitId(unit.id);
                    setMoveSubUnitId(unit.subUnits[0]?.id || null);
                  }}
                >
                  <Text style={[styles.modalChipText, moveUnitId === unit.id && styles.modalChipTextActive]}>{unit.title}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.modalLabel}>Select Section</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(currentClass?.units.find((unit) => unit.id === moveUnitId)?.subUnits || []).map((sub) => (
                <TouchableOpacity
                  key={sub.id}
                  style={[styles.modalChip, moveSubUnitId === sub.id && styles.modalChipActive]}
                  onPress={() => { select(); setMoveSubUnitId(sub.id); }}
                >
                  <Text style={[styles.modalChipText, moveSubUnitId === sub.id && styles.modalChipTextActive]}>{sub.title}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </ShortSheet>

          <Modal visible={showMergeModal} transparent animationType="fade" onRequestClose={() => setShowMergeModal(false)}>
            <View style={styles.modalBackdrop}>
              <View style={styles.modalCardLarge}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>Merge Notes</Text>
                  <TouchableOpacity onPress={() => setShowMergeModal(false)}>
                    <Ionicons name="close" size={22} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>

                <Text style={styles.modalLabel}>Destination Unit</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.modalRow}>
                  {(currentClass?.units || []).map((unit) => (
                    <TouchableOpacity
                      key={unit.id}
                      style={[styles.modalChip, mergeUnitId === unit.id && [styles.modalChipActive, { backgroundColor: classAccent }]]}
                      onPress={() => {
                        setMergeUnitId(unit.id);
                        setMergeSubUnitId(unit.subUnits[0]?.id || null);
                      }}
                    >
                      <Text style={[styles.modalChipText, mergeUnitId === unit.id && styles.modalChipTextActive]}>{unit.title}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                <Text style={styles.modalLabel}>Destination Section</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.modalRow}>
                  {mergeSubUnits
                    .filter((item) => item.unit.id === mergeUnitId)
                    .map((item) => (
                      <TouchableOpacity
                        key={`${item.unit.id}-${item.sub.id}`}
                        style={[styles.modalChip, mergeSubUnitId === item.sub.id && [styles.modalChipActive, { backgroundColor: classAccent }]]}
                        onPress={() => setMergeSubUnitId(item.sub.id)}
                      >
                        <Text style={[styles.modalChipText, mergeSubUnitId === item.sub.id && styles.modalChipTextActive]}>
                          {item.sub.title}
                        </Text>
                      </TouchableOpacity>
                    ))}
                </ScrollView>

                <Text style={styles.modalLabel}>Select Notes to Merge (2+)</Text>
                <ScrollView style={styles.mergeList}>
                  {classNotes.map((note) => {
                    const selected = selectedMergeNotes.includes(note.key);
                    return (
                      <TouchableOpacity key={note.key} style={styles.mergeRow} onPress={() => toggleMergeNote(note.key)}>
                        <View style={[styles.mergeCheck, selected && [styles.mergeCheckActive, { borderColor: classAccent, backgroundColor: classAccent }]]}>
                          {selected && <Ionicons name="checkmark" size={14} color="white" />}
                        </View>
                        <View style={styles.mergeInfo}>
                          <Text style={styles.mergeTitle}>{note.title}</Text>
                          <Text style={styles.mergeMeta}>{note.author}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <TouchableOpacity
                  style={[styles.modalSaveBtn, { backgroundColor: classAccent }, (selectedMergeNotes.length < 2 || isMerging) && styles.modalSaveBtnDisabled]}
                  onPress={executeMerge}
                  disabled={selectedMergeNotes.length < 2 || isMerging}
                >
                  {isMerging ? (
                    <View style={styles.mergingRow}>
                      <ActivityIndicator size="small" color="white" />
                      <Text style={styles.modalSaveBtnText}>  AI Merging…</Text>
                    </View>
                  ) : (
                    <Text style={styles.modalSaveBtnText}>✨ Merge with AI</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </Modal>

          {/* Merged Note Viewer */}
          <Modal visible={showMergedViewer} transparent animationType="slide" onRequestClose={() => setShowMergedViewer(false)}>
            <View style={styles.viewerBackdrop}>
              <View style={styles.viewerCard}>
                <View style={styles.viewerHeader}>
                  <View style={styles.viewerHeaderLeft}>
                    <View style={[styles.viewerBadge, { backgroundColor: classAccent }]}>
                      <Ionicons name="sparkles" size={14} color="white" />
                    </View>
                    <Text style={styles.viewerLabel}>AI Merged Note</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => {
                        if (!mergedResult) return;
                        Alert.alert(
                          'Report Merged Guide',
                          'Report this AI study guide for inappropriate content?',
                          [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: 'Report',
                              style: 'destructive',
                              onPress: async () => {
                                try {
                                  const { data: authData } = await supabase.auth.getUser();
                                  const userId = authData?.user?.id;
                                  if (!userId) return;
                                  const { error } = await supabase.from('reports').insert({
                                    reporter_id: userId,
                                    reason: 'Inappropriate merged note content',
                                    content_type: 'merged_note',
                                    content_id: currentClass?.id || '',
                                    content_text: `${mergedResult.title}\n${mergedResult.content}`,
                                  });
                                  if (error) {
                                    Alert.alert('Report Error', 'Could not submit report.');
                                    return;
                                  }
                                  supabase.functions.invoke('send-report-notification', {
                                    body: {
                                      table: 'reports',
                                      reporter_id: userId,
                                      reason: 'Inappropriate merged note content',
                                      content_type: 'merged_note',
                                      content_text: `${mergedResult.title}\n${mergedResult.content}`,
                                    },
                                  }).catch(() => {});
                                  Alert.alert('Report Submitted', 'Thank you for reporting. Our moderation team reviews all reports within 24 hours.');
                                } catch {
                                  Alert.alert('Report Error', 'Could not submit report.');
                                }
                              },
                            },
                          ]
                        );
                      }}
                      style={styles.viewerCloseBtn}
                      accessibilityRole="button"
                      accessibilityLabel="Report merged guide"
                    >
                      <Ionicons name="flag-outline" size={16} color={colors.textSecondary} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setShowMergedViewer(false)} style={styles.viewerCloseBtn} accessibilityRole="button" accessibilityLabel="Close viewer">
                      <Ionicons name="close" size={22} color={colors.textPrimary} />
                    </TouchableOpacity>
                  </View>
                </View>

                {mergedResult && (
                  <>
                    <Text style={styles.viewerTitle}>{mergedResult.title}</Text>
                    <View style={styles.viewerMetaRow}>
                      <Ionicons name="document-text" size={12} color={colors.textTertiary} />
                      <Text style={styles.viewerMeta}>
                        {mergedResult.content.trim().split(/\s+/).length} words • {currentClass?.title}
                      </Text>
                    </View>

                    <ScrollView style={styles.viewerScroll} showsVerticalScrollIndicator={false}>
                      <NoteBodyWebView content={mergedResult.content} accentColor={classAccent} />
                    </ScrollView>

                    <View style={styles.viewerActions}>
                      <TouchableOpacity
                        style={[styles.viewerActionBtn, { backgroundColor: `${classAccent}12`, borderColor: `${classAccent}30` }]}
                        onPress={downloadMergedToDevice}
                      >
                        <Ionicons name="download-outline" size={15} color={classAccent} />
                        <Text style={[styles.viewerActionText, { color: classAccent }]}>Download</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.viewerActionBtn, { backgroundColor: `${classAccent}12`, borderColor: `${classAccent}30` }]}
                        onPress={async () => {
                          if (!mergedResult) return;
                          await exportNoteAsPdf({
                            title: mergedResult.title,
                            sectionTitle: currentClass?.title,
                            content: mergedResult.content,
                            accentColor: classAccent,
                            mode: 'share',
                          });
                        }}
                      >
                        <Ionicons name="share-social-outline" size={15} color={classAccent} />
                        <Text style={[styles.viewerActionText, { color: classAccent }]}>Share</Text>
                      </TouchableOpacity>
                    </View>
                  </>
                )}
              </View>
            </View>
          </Modal>

          <Modal
            visible={showMenuModal}
            animationType="slide"
            presentationStyle="pageSheet"
            onRequestClose={() => setShowMenuModal(false)}
          >
            <View style={{ flex: 1, backgroundColor: colors.bgSecondary }}>
              <SheetHeader
                title="File Actions"
                onCancel={() => setShowMenuModal(false)}
                actionLabel="Save"
                onAction={renameSelectedFile}
                actionDisabled={!renameDraft.trim()}
              />
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="interactive"
                automaticallyAdjustKeyboardInsets
              >
                <Text style={styles.modalLabel}>Rename</Text>
                <TextInput style={styles.modalInput} value={renameDraft} onChangeText={setRenameDraft} />

                <TouchableOpacity style={[styles.modalSaveBtn, { backgroundColor: classAccent }]} onPress={renameSelectedFile}>
                  <Text style={styles.modalSaveBtnText}>Save Name</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.menuActionBtn} onPress={duplicateSelectedFile}>
                  <Text style={styles.menuActionText}>Duplicate File</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.menuActionBtn, styles.menuActionDanger]} onPress={deleteSelectedFile}>
                  <Text style={styles.menuActionDangerText}>Delete File</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.menuActionBtn}
                  onPress={() => {
                    setShowMenuModal(false);
                    Alert.alert(
                      'Report File',
                      'Select a reason for reporting this file:',
                      [
                        {
                          text: 'Inappropriate Content',
                          onPress: () => submitFileReport('inappropriate_content'),
                        },
                        {
                          text: 'Academic Dishonesty / Cheating',
                          onPress: () => submitFileReport('cheating'),
                        },
                        {
                          text: 'Harassment or Bullying',
                          onPress: () => submitFileReport('harassment'),
                        },
                        {
                          text: 'Other',
                          onPress: () => submitFileReport('other'),
                        },
                        { text: 'Cancel', style: 'cancel' },
                      ]
                    );
                  }}
                >
                  <Text style={[styles.menuActionText, { color: colors.maroon }]}>Report File</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </Modal>
        </ScrollView>

        {/* Full Image Viewer with pinch-to-zoom */}
        <Modal visible={!!viewingImage} transparent animationType="fade" onRequestClose={() => setViewingImage(null)}>
          <View style={styles.imageViewerBackdrop}>
            <TouchableOpacity style={styles.imageViewerClose} onPress={() => setViewingImage(null)}>
              <Ionicons name="close" size={28} color="white" />
            </TouchableOpacity>
            {viewingImage && (() => {
              const currentIdx = allPages.indexOf(viewingImage);
              const hasPrev = currentIdx > 0;
              const hasNext = currentIdx < allPages.length - 1;
              const screenW = Dimensions.get('window').width;
              const screenH = Dimensions.get('window').height;

              return (
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', width: '100%' }}>
                  <ScrollView
                    contentContainerStyle={{ alignItems: 'center', justifyContent: 'center', minHeight: screenH * 0.75 }}
                    maximumZoomScale={5}
                    minimumZoomScale={1}
                    bouncesZoom
                    showsVerticalScrollIndicator={false}
                    showsHorizontalScrollIndicator={false}
                  >
                    <Image
                      source={{ uri: viewingImage }}
                      style={{ width: screenW * 0.92, height: screenH * 0.72, borderRadius: 12 }}
                      resizeMode="contain"
                    />
                  </ScrollView>
                  {/* Page counter */}
                  {allPages.length > 1 && (
                    <View style={{
                      position: 'absolute', bottom: 80,
                      backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 14,
                      paddingHorizontal: 14, paddingVertical: 6,
                    }}>
                      <Text style={{ color: 'white', fontFamily: fonts.bold, fontSize: 13 }}>
                        {currentIdx + 1} / {allPages.length}
                      </Text>
                    </View>
                  )}
                  {/* Prev / Next arrows */}
                  {hasPrev && (
                    <TouchableOpacity
                      style={{ position: 'absolute', left: 12, top: '50%', marginTop: -22, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' }}
                      onPress={() => {
                        const prev = allPages[currentIdx - 1];
                        setViewerPageIndex(currentIdx - 1);
                        setViewingImage(prev);
                      }}
                    >
                      <Ionicons name="chevron-back" size={24} color="white" />
                    </TouchableOpacity>
                  )}
                  {hasNext && (
                    <TouchableOpacity
                      style={{ position: 'absolute', right: 12, top: '50%', marginTop: -22, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' }}
                      onPress={() => {
                        const next = allPages[currentIdx + 1];
                        setViewerPageIndex(currentIdx + 1);
                        setViewingImage(next);
                      }}
                    >
                      <Ionicons name="chevron-forward" size={24} color="white" />
                    </TouchableOpacity>
                  )}
                </View>
              );
            })()}
          </View>
        </Modal>

        {/* Pages Gallery Modal */}
        <Modal visible={showPagesGallery} transparent animationType="slide" onRequestClose={() => setShowPagesGallery(false)}>
          <View style={{ flex: 1, backgroundColor: '#FFF8F2' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: Math.max(insets.top + 12, 20), paddingBottom: 16 }}>
              <Text style={{ fontSize: 22, fontFamily: fonts.bold, color: colors.textPrimary }}>All Pages</Text>
              <TouchableOpacity
                style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#F0E0D0' }}
                onPress={() => setShowPagesGallery(false)}
              >
                <Ionicons name="close" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', padding: 16, gap: 12 }}>
              {allPages.map((uri, i) => {
                const tileW = (Dimensions.get('window').width - 56) / 2;
                return (
                  <TouchableOpacity
                    key={i}
                    activeOpacity={0.8}
                    onPress={() => {
                      setShowPagesGallery(false);
                      setViewerPageIndex(i);
                      setViewingImage(uri);
                    }}
                    style={{ width: tileW, borderRadius: 16, overflow: 'hidden', borderWidth: 2, borderColor: '#F0E0D0', backgroundColor: 'white' }}
                  >
                    <Image source={{ uri }} style={{ width: tileW - 4, height: tileW * 1.3, borderRadius: 14 }} resizeMode="cover" />
                    <View style={{ padding: 8, alignItems: 'center' }}>
                      <Text style={{ fontSize: 12, fontFamily: fonts.bold, color: colors.textPrimary }}>Page {i + 1}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </Modal>
      </View>
    );
  }

  return (
    <View collapsable={false} style={[styles.container, { paddingTop: insets.top }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPadding }]}
        contentInsetAdjustmentBehavior="automatic"
        scrollIndicatorInsets={scrollIndicatorInsets}
      >
        <View style={styles.topBar}>
          <TouchableOpacity onPress={onBack} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
          </TouchableOpacity>
          <View style={styles.titleCenter}>
            <Text style={styles.pageTitle}>Files Workspace</Text>
            <Text style={styles.pageSub}>Organize, review, and merge notes</Text>
          </View>
          <TouchableOpacity style={styles.backBtn}>
            <Ionicons name="cloud-done-outline" size={22} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        <TipBubble
          visible={showFilesTip}
          title="Files workspace"
          body="Find all your scans, uploads, and merged notes for each class here."
          onDismiss={dismissFilesTip}
          style={{ marginTop: 12, marginBottom: 4 }}
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
          {classes.map((cls, i) => (
            <TouchableOpacity key={cls.id} style={[styles.tab, activeTab === i && [styles.tabActive, { backgroundColor: cls.color || classAccent }]]} onPress={() => setActiveTab(i)}>
              <Text style={[styles.tabText, activeTab === i && styles.tabTextActive]} numberOfLines={1}>
                {cls.title.length > 14 ? `${cls.title.slice(0, 14)}...` : cls.title}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={16} color={colors.textTertiary} />
            <TextInput
              style={styles.searchInput}
              value={fileQuery}
              onChangeText={setFileQuery}
              placeholder="Search files in this class"
              placeholderTextColor={colors.textTertiary}
            />
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          {(['all', 'camera', 'library', 'document'] as FileFilter[]).map((filter) => (
            <TouchableOpacity
              key={filter}
              style={[styles.filterChip, fileFilter === filter && [styles.filterChipActive, { backgroundColor: classAccent }]]}
              onPress={() => setFileFilter(filter)}
            >
              <Text style={[styles.filterChipText, fileFilter === filter && styles.filterChipTextActive]}>
                {filter[0].toUpperCase() + filter.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Header row with title, view toggle, and batch select */}
        <View style={styles.listHeaderRow}>
          <View>
            <Text style={styles.sectionTitle}>{currentClass?.title || 'No Class'}</Text>
            <Text style={styles.sectionSub}>
              {currentClass?.block} • {filteredFiles.length} file{filteredFiles.length !== 1 ? 's' : ''}
            </Text>
          </View>
          <View style={styles.listHeaderActions}>
            <TouchableOpacity
              style={[styles.viewToggleBtn, { borderColor: `${classAccent}40` }]}
              onPress={() => setViewMode((v) => v === 'flat' ? 'organized' : 'flat')}
            >
              <Ionicons name={viewMode === 'organized' ? 'list' : 'albums'} size={16} color={classAccent} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.viewToggleBtn, batchMode && { backgroundColor: classAccent, borderColor: classAccent }]}
              onPress={() => { setBatchMode(!batchMode); setSelectedFileIds([]); }}
            >
              <Ionicons name="checkmark-circle-outline" size={16} color={batchMode ? 'white' : classAccent} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Batch delete bar */}
        {batchMode && selectedFileIds.length > 0 && (
          <View style={[styles.batchBar, { borderColor: `${classAccent}40` }]}>
            <Text style={styles.batchBarText}>{selectedFileIds.length} selected</Text>
            <TouchableOpacity
              style={[styles.batchBarBtn, { backgroundColor: '#dc2626' }]}
              onPress={batchDeleteFiles}
            >
              <Ionicons name="trash-outline" size={14} color="white" />
              <Text style={styles.batchBarBtnText}>Delete</Text>
            </TouchableOpacity>
          </View>
        )}

        {viewMode === 'organized' ? (
          /* Organized by unit/section */
          organizedFiles.length > 0 ? (
            <View style={styles.fileList}>
              {organizedFiles.map((group, gi) => (
                <View key={`${group.unitTitle}-${group.sectionTitle}-${gi}`}>
                  <View style={styles.groupHeader}>
                    <Ionicons name="folder-open" size={14} color={classAccent} />
                    <Text style={[styles.groupTitle, { color: classAccent }]}>{group.unitTitle}</Text>
                    <Text style={styles.groupSeparator}>›</Text>
                    <Text style={styles.groupSection}>{group.sectionTitle}</Text>
                    <Text style={styles.groupCount}>{group.files.length}</Text>
                  </View>
                  {group.files.map((file) => (
                    <TouchableOpacity
                      key={file.id}
                      style={[styles.fileRow, batchMode && selectedFileIds.includes(file.id) && { borderColor: classAccent, backgroundColor: `${classAccent}08` }]}
                      onPress={() => {
                        if (batchMode) {
                          toggleBatchSelect(file.id);
                        } else {
                          setSelectedFile(file);
                          setDetailTab('overview');
                        }
                      }}
                      onLongPress={() => {
                        if (!batchMode) {
                          tap('medium');
                          setBatchMode(true);
                          setSelectedFileIds([file.id]);
                        }
                      }}
                    >
                      {batchMode && (
                        <View style={[styles.batchCheckbox, selectedFileIds.includes(file.id) && { backgroundColor: classAccent, borderColor: classAccent }]}>
                          {selectedFileIds.includes(file.id) && <Ionicons name="checkmark" size={12} color="white" />}
                        </View>
                      )}
                      <TouchableOpacity
                        onPress={() => {
                          if (file.source === 'camera' && file.thumbnail && !batchMode && !failedThumbnails.has(file.id)) {
                            setViewingImage(resolveImageUri(file.thumbnail));
                          }
                        }}
                        disabled={batchMode || file.source !== 'camera' || failedThumbnails.has(file.id)}
                      >
                        {failedThumbnails.has(file.id) ? (
                          <View style={[styles.fileRowThumb, { alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3F4F6' }]}>
                            <Ionicons name="document-text" size={18} color={colors.textTertiary} />
                          </View>
                        ) : (
                          <Image
                            source={{ uri: resolveImageUri(file.thumbnail) }}
                            style={styles.fileRowThumb}
                            onError={() => onThumbnailError(file.id)}
                          />
                        )}
                        {file.source === 'camera' && !batchMode && !failedThumbnails.has(file.id) && (
                          <View style={styles.imageExpandBadge}>
                            <Ionicons name="expand" size={10} color="white" />
                          </View>
                        )}
                      </TouchableOpacity>
                      <View style={styles.fileRowInfo}>
                        <Text style={styles.fileRowDate}>{file.date}</Text>
                        <Text style={styles.fileRowName} numberOfLines={1}>{file.previewTitle || file.name}</Text>
                        <Text style={styles.fileRowMeta}>{file.pages} pages • {file.size}</Text>
                      </View>
                      {!batchMode && <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />}
                    </TouchableOpacity>
                  ))}
                </View>
              ))}
            </View>
          ) : (
            <View style={styles.empty}>
              <Ionicons name="folder-open" size={28} color={colors.textTertiary} />
              <Text style={styles.emptyTitle}>No Files Match</Text>
              <Text style={styles.emptyText}>Try changing filters or scan a new file for {currentClass?.title || 'this class'}.</Text>
              <TouchableOpacity style={[styles.uploadBtn, { backgroundColor: classAccent }]} onPress={onScan}>
                <Text style={styles.uploadBtnText}>Open Scan</Text>
              </TouchableOpacity>
            </View>
          )
        ) : (
          /* Flat list view */
          filteredFiles.length > 0 ? (
            <View style={styles.fileList}>
              {filteredFiles.map((file) => (
                <TouchableOpacity
                  key={file.id}
                  style={[styles.fileRow, batchMode && selectedFileIds.includes(file.id) && { borderColor: classAccent, backgroundColor: `${classAccent}08` }]}
                  onPress={() => {
                    if (batchMode) {
                      toggleBatchSelect(file.id);
                    } else {
                      setSelectedFile(file);
                      setDetailTab('overview');
                    }
                  }}
                  onLongPress={() => {
                    if (!batchMode) {
                      tap('medium');
                      setBatchMode(true);
                      setSelectedFileIds([file.id]);
                    }
                  }}
                >
                  {batchMode && (
                    <View style={[styles.batchCheckbox, selectedFileIds.includes(file.id) && { backgroundColor: classAccent, borderColor: classAccent }]}>
                      {selectedFileIds.includes(file.id) && <Ionicons name="checkmark" size={12} color="white" />}
                    </View>
                  )}
                  <TouchableOpacity
                    onPress={() => {
                      if (file.source === 'camera' && file.thumbnail && !batchMode && !failedThumbnails.has(file.id)) {
                        setViewingImage(resolveImageUri(file.thumbnail));
                      }
                    }}
                    disabled={batchMode || file.source !== 'camera' || failedThumbnails.has(file.id)}
                  >
                    {failedThumbnails.has(file.id) ? (
                      <View style={[styles.fileRowThumb, { alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3F4F6' }]}>
                        <Ionicons name="document-text" size={18} color={colors.textTertiary} />
                      </View>
                    ) : (
                      <Image
                        source={{ uri: resolveImageUri(file.thumbnail) }}
                        style={styles.fileRowThumb}
                        onError={() => onThumbnailError(file.id)}
                      />
                    )}
                    {file.source === 'camera' && !batchMode && !failedThumbnails.has(file.id) && (
                      <View style={styles.imageExpandBadge}>
                        <Ionicons name="expand" size={10} color="white" />
                      </View>
                    )}
                  </TouchableOpacity>
                  <View style={styles.fileRowInfo}>
                    <Text style={styles.fileRowDate}>{file.date}</Text>
                    <Text style={styles.fileRowName} numberOfLines={1}>{file.previewTitle || file.name}</Text>
                    <Text style={styles.fileRowMeta}>{file.pages} pages • {file.size}</Text>
                  </View>
                  {!batchMode && <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />}
                </TouchableOpacity>
              ))}
            </View>
          ) : (
            <View style={styles.empty}>
              <Ionicons name="folder-open" size={28} color={colors.textTertiary} />
              <Text style={styles.emptyTitle}>No Files Match</Text>
              <Text style={styles.emptyText}>Try changing filters or scan a new file for {currentClass?.title || 'this class'}.</Text>
              <TouchableOpacity style={[styles.uploadBtn, { backgroundColor: classAccent }]} onPress={onScan}>
                <Text style={styles.uploadBtnText}>Open Scan</Text>
              </TouchableOpacity>
            </View>
          )
        )}

        {/* Full Image Viewer */}
        <Modal visible={!!viewingImage} transparent animationType="fade" onRequestClose={() => setViewingImage(null)}>
          <View style={styles.imageViewerBackdrop}>
            <TouchableOpacity style={styles.imageViewerClose} onPress={() => setViewingImage(null)}>
              <Ionicons name="close" size={28} color="white" />
            </TouchableOpacity>
            {viewingImage && (
              <ScrollView
                contentContainerStyle={{ alignItems: 'center', justifyContent: 'center', minHeight: Dimensions.get('window').height * 0.75 }}
                maximumZoomScale={5}
                minimumZoomScale={1}
                bouncesZoom
                showsVerticalScrollIndicator={false}
                showsHorizontalScrollIndicator={false}
              >
                <Image
                  source={{ uri: viewingImage }}
                  style={{ width: Dimensions.get('window').width * 0.92, height: Dimensions.get('window').height * 0.72, borderRadius: 12 }}
                  resizeMode="contain"
                />
              </ScrollView>
            )}
          </View>
        </Modal>

      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF8F2' },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 24, paddingBottom: 24 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 14, marginBottom: 8 },
  backBtn: { width: 42, height: 42, borderRadius: 16, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#F0E0D0' },
  titleCenter: { alignItems: 'center' },
  pageTitle: { fontSize: 20, fontFamily: fonts.bold, color: colors.textPrimary, letterSpacing: -0.3 },
  pageSub: { fontSize: 11, color: colors.textTertiary, marginTop: 2, fontFamily: fonts.regular },
  tabs: { flexDirection: 'row', gap: 8, marginTop: 16 },
  tab: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 16, backgroundColor: 'white', borderWidth: 2, borderColor: '#F0E0D0' },
  tabActive: { backgroundColor: colors.maroon, borderColor: colors.maroon },
  tabText: { fontSize: 14, fontFamily: fonts.medium, color: colors.textSecondary },
  tabTextActive: { color: 'white' },
  searchRow: { marginTop: 12 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'white', borderRadius: 18, paddingHorizontal: 14, height: 50, borderWidth: 2, borderColor: '#F0E0D0' },
  searchInput: { flex: 1, fontSize: 13, color: colors.textPrimary, paddingVertical: 0, fontFamily: fonts.medium },
  filters: { flexDirection: 'row', gap: 8, marginTop: 10 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 14, backgroundColor: 'white', borderWidth: 2, borderColor: '#F0E0D0' },
  filterChipActive: { backgroundColor: colors.maroon, borderColor: colors.maroon },
  filterChipText: { fontSize: 12, color: colors.textSecondary, fontFamily: fonts.semiBold },
  filterChipTextActive: { color: 'white' },

  listHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 20 },
  listHeaderActions: { flexDirection: 'row', gap: 8 },
  viewToggleBtn: {
    width: 36, height: 36, borderRadius: 12, borderWidth: 2, borderColor: '#F0E0D0',
    backgroundColor: 'white', alignItems: 'center', justifyContent: 'center',
  },

  sectionTitle: { fontSize: 22, fontFamily: fonts.bold, color: colors.textPrimary, letterSpacing: -0.3 },
  sectionSub: { fontSize: 12, color: colors.textSecondary, marginTop: 4, fontFamily: fonts.regular },

  batchBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: 'white', borderRadius: 16, padding: 12, marginTop: 12,
    borderWidth: 2,
  },
  batchBarText: { fontSize: 13, fontFamily: fonts.semiBold, color: colors.textPrimary },
  batchBarBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12,
  },
  batchBarBtnText: { fontSize: 12, fontFamily: fonts.bold, color: 'white' },
  batchCheckbox: {
    width: 22, height: 22, borderRadius: 8, borderWidth: 2, borderColor: '#E0D0C0',
    alignItems: 'center', justifyContent: 'center',
  },

  groupHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingVertical: 8, marginTop: 14, marginBottom: 4,
  },
  groupTitle: { fontSize: 13, fontFamily: fonts.bold },
  groupSeparator: { fontSize: 14, color: colors.textTertiary, fontFamily: fonts.regular },
  groupSection: { fontSize: 13, fontFamily: fonts.semiBold, color: colors.textSecondary },
  groupCount: {
    fontSize: 10, fontFamily: fonts.bold, color: 'white',
    backgroundColor: colors.textTertiary, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2,
    overflow: 'hidden', marginLeft: 'auto',
  },

  fileList: { marginTop: 8, gap: 10 },
  fileRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'white', borderRadius: 22, padding: 14, gap: 12, borderWidth: 2, borderColor: '#F0E0D0' },
  fileRowThumb: { width: 60, height: 48, borderRadius: 14, backgroundColor: '#FFF5ED' },
  fileRowInfo: { flex: 1 },
  fileRowDate: { fontSize: 11, color: colors.textTertiary, fontFamily: fonts.regular },
  fileRowName: { fontSize: 14, fontFamily: fonts.bold, color: colors.textPrimary, marginTop: 2 },
  fileRowMeta: { fontSize: 11, color: colors.textSecondary, marginTop: 2, fontFamily: fonts.regular },
  imageExpandBadge: {
    position: 'absolute', bottom: 2, right: 2,
    backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 6,
    width: 18, height: 18, alignItems: 'center', justifyContent: 'center',
  },

  empty: { backgroundColor: 'white', borderRadius: 28, padding: 32, alignItems: 'center', marginTop: 24, borderWidth: 2, borderColor: '#F0E0D0' },
  emptyTitle: { fontSize: 16, fontFamily: fonts.bold, color: colors.textPrimary, marginTop: 16 },
  emptyText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center', marginTop: 8, fontFamily: fonts.regular },
  uploadBtn: { marginTop: 16, height: 44, paddingHorizontal: 20, backgroundColor: colors.maroon, borderRadius: 18, justifyContent: 'center' },
  uploadBtnText: { fontSize: 14, fontFamily: fonts.bold, color: 'white' },

  imageViewerBackdrop: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center', alignItems: 'center',
  },
  imageViewerClose: {
    position: 'absolute', top: 50, right: 20, zIndex: 10,
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center', justifyContent: 'center',
  },
  imageViewerImage: { width: '92%', height: '75%', borderRadius: 12 },

  storage: { backgroundColor: 'white', borderRadius: 24, padding: 20, marginTop: 24, borderWidth: 2, borderColor: '#F0E0D0' },
  storageRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  storageLabel: { fontSize: 14, fontFamily: fonts.medium, color: colors.textPrimary },
  storageValue: { fontSize: 12, color: colors.textTertiary, fontFamily: fonts.regular },
  storageBar: { height: 7, backgroundColor: '#F0E0D0', borderRadius: 4, overflow: 'hidden' },
  storageFill: { height: '100%', backgroundColor: colors.maroon, borderRadius: 4 },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 14, marginBottom: 16 },
  headerRight: { flexDirection: 'row', gap: 8 },
  iconBtn: { width: 42, height: 42, borderRadius: 16, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#F0E0D0' },
  actionStatus: { marginBottom: 8, color: '#047857', fontFamily: fonts.bold, fontSize: 12 },
  fileInfoCard: { flexDirection: 'row', gap: 16, marginBottom: 16, backgroundColor: 'white', borderRadius: 24, padding: 16, borderWidth: 2, borderColor: '#F0E0D0' },
  fileThumb: { width: 72, height: 72, borderRadius: 16, backgroundColor: '#FFF5ED' },
  fileMeta: { flex: 1 },
  fileName: { fontSize: 18, fontFamily: fonts.bold, color: colors.textPrimary },
  fileClass: { fontSize: 12, color: colors.textSecondary, marginTop: 4, fontFamily: fonts.regular },
  fileDate: { fontSize: 11, color: colors.textTertiary, marginTop: 2, fontFamily: fonts.regular },
  chips: { flexDirection: 'row', gap: 8, marginBottom: 16, flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'white', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, borderWidth: 2, borderColor: '#F0E0D0' },
  chipText: { fontSize: 11, fontFamily: fonts.semiBold, color: colors.textPrimary },
  detailTabs: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  detailTab: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 14, backgroundColor: 'white', borderWidth: 2, borderColor: '#F0E0D0' },
  detailTabActive: { backgroundColor: colors.maroon, borderColor: colors.maroon },
  detailTabText: { fontSize: 12, color: colors.textSecondary, fontFamily: fonts.semiBold },
  detailTabTextActive: { color: 'white' },
  detailSection: { backgroundColor: 'white', borderRadius: 24, padding: 18, borderWidth: 2, borderColor: '#F0E0D0' },
  detailSectionTitle: { fontSize: 16, fontFamily: fonts.bold, color: colors.textPrimary, marginBottom: 10 },
  previewHeading: { fontSize: 16, fontFamily: fonts.bold, color: colors.textPrimary },
  previewBody: { fontSize: 14, color: colors.textSecondary, lineHeight: 22, marginTop: 8, fontFamily: fonts.regular },
  quickActionsRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  quickActionBtn: {
    flex: 1,
    minHeight: 46,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    flexDirection: 'row',
  },
  quickActionText: { fontSize: 12, color: colors.maroon, fontFamily: fonts.bold, flexShrink: 1, textAlign: 'center' },
  summaryRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 10 },
  summaryText: { flex: 1, fontSize: 13, color: colors.textSecondary, lineHeight: 19, fontFamily: fonts.regular },
  activityItem: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#F0E0D0' },
  activityText: { flex: 1, fontSize: 13, color: colors.textPrimary, fontFamily: fonts.medium },
  activityTime: { fontSize: 11, color: colors.textTertiary, fontFamily: fonts.regular },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: 18 },
  modalCard: { width: '100%', backgroundColor: '#FFF8F2', borderRadius: 28, padding: 22 },
  modalCardLarge: { width: '100%', backgroundColor: '#FFF8F2', borderRadius: 28, padding: 22, maxHeight: '88%' },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  modalTitle: { fontSize: 20, fontFamily: fonts.bold, color: colors.textPrimary, letterSpacing: -0.3 },
  modalLabel: { fontSize: 12, color: colors.textSecondary, fontFamily: fonts.bold, marginBottom: 6, marginTop: 8 },
  modalRow: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  modalChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 14, backgroundColor: '#FFF5ED', borderWidth: 2, borderColor: '#F0E0D0' },
  modalChipActive: { backgroundColor: colors.maroon, borderColor: colors.maroon },
  modalChipText: { fontSize: 12, color: colors.textSecondary, fontFamily: fonts.semiBold },
  modalChipTextActive: { color: 'white' },
  modalInput: { height: 48, borderRadius: 18, borderWidth: 2, borderColor: '#F0E0D0', backgroundColor: 'white', paddingHorizontal: 14, fontSize: 14, color: colors.textPrimary, fontFamily: fonts.medium },
  modalSaveBtn: { marginTop: 14, height: 50, borderRadius: 20, backgroundColor: colors.maroon, alignItems: 'center', justifyContent: 'center' },
  modalSaveBtnDisabled: { backgroundColor: '#D8C8B8' },
  modalSaveBtnText: { fontSize: 14, color: 'white', fontFamily: fonts.bold },
  mergeList: { maxHeight: 190 },
  mergeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#F0E0D0' },
  mergeCheck: { width: 22, height: 22, borderRadius: 10, borderWidth: 2, borderColor: '#E0D0C0', alignItems: 'center', justifyContent: 'center' },
  mergeCheckActive: { borderColor: colors.maroon, backgroundColor: colors.maroon },
  mergeInfo: { flex: 1 },
  mergeTitle: { fontSize: 13, color: colors.textPrimary, fontFamily: fonts.bold },
  mergeMeta: { fontSize: 11, color: colors.textSecondary, marginTop: 2, fontFamily: fonts.regular },
  menuActionBtn: { marginTop: 10, height: 44, borderRadius: 16, backgroundColor: '#FFF5ED', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#F0E0D0' },
  menuActionText: { fontSize: 13, color: colors.textPrimary, fontFamily: fonts.bold },
  menuActionDanger: { backgroundColor: '#fef2f2', borderColor: '#fecaca' },
  menuActionDangerText: { fontSize: 13, color: '#dc2626', fontFamily: fonts.bold },

  mergingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },

  // Merged Note Viewer
  viewerBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  viewerCard: { backgroundColor: '#FFF8F2', borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 22, paddingBottom: 40, maxHeight: '92%' },
  viewerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  viewerHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  viewerBadge: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  viewerLabel: { fontSize: 14, fontFamily: fonts.bold, color: colors.textSecondary },
  viewerCloseBtn: { width: 36, height: 36, borderRadius: 14, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#F0E0D0' },
  viewerTitle: { fontSize: 22, fontFamily: fonts.bold, color: colors.textPrimary, letterSpacing: -0.3, marginBottom: 6 },
  viewerMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 14 },
  viewerMeta: { fontSize: 12, fontFamily: fonts.regular, color: colors.textTertiary },
  viewerScroll: { maxHeight: 380, marginBottom: 16 },
  viewerBody: { fontSize: 15, fontFamily: fonts.regular, color: colors.textPrimary, lineHeight: 24 },
  viewerActions: { flexDirection: 'row', gap: 8 },
  viewerActionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 46, borderRadius: 16, borderWidth: 2 },
  viewerActionText: { fontSize: 12, fontFamily: fonts.bold },
});
