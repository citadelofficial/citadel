import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { normalizeSchoolName } from '../lib/schoolUtils';
import { colors, fonts } from '../theme';

// Schools fetched from NCES EDGE API by zip code
export const NCES_API_URL =
  'https://nces.ed.gov/opengis/rest/services/K12_School_Locations/EDGE_GEOCODE_PUBLICSCH_2324/MapServer/0/query';

export type NCESSchool = {
  name: string;
  city: string;
  state: string;
};

const zipSchoolCache = new Map<string, NCESSchool[]>();

export function getCachedSchoolsForZip(zip: string): NCESSchool[] | undefined {
  return zipSchoolCache.get(zip);
}

function getSchoolSortPriority(name: string): number {
  const lower = name.toLowerCase();
  if (lower.includes('high') || lower.includes('senior')) return 0;
  if (lower.includes('middle') || lower.includes('junior')) return 2;
  return 1;
}

/**
 * Query NCES EDGE school directory by 5-digit ZIP with 20s timeout and session caching.
 */
export async function fetchSchoolsByZip(
  zip: string,
  externalSignal?: AbortSignal
): Promise<NCESSchool[]> {
  const cleanZip = zip.trim();
  if (!/^\d{5}$/.test(cleanZip)) return [];

  const cached = zipSchoolCache.get(cleanZip);
  if (cached) return cached;

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 20000);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      const abortErr = new Error('Aborted');
      (abortErr as any).name = 'AbortError';
      throw abortErr;
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const url = `${NCES_API_URL}?where=ZIP+%3D+%27${cleanZip}%27&outFields=NAME,CITY,STATE&returnGeometry=false&f=json`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`School lookup failed (${res.status})`);
    }
    const json = await res.json();
    if (!json || !Array.isArray(json.features)) {
      if (json?.error) {
        throw new Error(json.error?.message || 'School lookup error');
      }
      zipSchoolCache.set(cleanZip, []);
      return [];
    }

    const seen = new Set<string>();
    const schools: NCESSchool[] = [];
    for (const f of json.features) {
      const rawName = String(f?.attributes?.NAME || '').trim();
      if (!rawName) continue;
      const name = normalizeSchoolName(rawName) || rawName;
      const dedupeKey = name.toLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      schools.push({
        name,
        city: String(f?.attributes?.CITY || '').trim(),
        state: String(f?.attributes?.STATE || '').trim(),
      });
    }

    schools.sort((a, b) => {
      const pa = getSchoolSortPriority(a.name);
      const pb = getSchoolSortPriority(b.name);
      if (pa !== pb) return pa - pb;
      return a.name.localeCompare(b.name);
    });

    zipSchoolCache.set(cleanZip, schools);
    return schools;
  } catch (err: any) {
    if (timedOut) {
      throw new Error('Request timed out');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

interface Props {
  selectedSchools: string[];
  onAdd: (name: string) => void;
  onRemove: (name: string) => void;
  onResultsShown?: () => void;
  autoFocusZip?: boolean;
  allowManualEntry?: boolean;
}

/** Zip-code NCES school search and manual fallback picker for profile & class sheets. */
export function SchoolPicker({
  selectedSchools,
  onAdd,
  onRemove,
  onResultsShown,
  autoFocusZip = false,
  allowManualEntry = true,
}: Props) {
  const [zipCode, setZipCode] = useState('');
  const [ncesSchools, setNcesSchools] = useState<NCESSchool[]>([]);
  const [zipLoading, setZipLoading] = useState(false);
  const [zipSearched, setZipSearched] = useState(false);
  const [customSchoolName, setCustomSchoolName] = useState('');

  const zipInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const zipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resultsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onResultsShownRef = useRef(onResultsShown);
  onResultsShownRef.current = onResultsShown;

  useEffect(() => {
    if (!autoFocusZip) return;
    const t = setTimeout(() => {
      zipInputRef.current?.focus();
    }, 350);
    return () => clearTimeout(t);
  }, [autoFocusZip]);

  // Fetch schools from NCES EDGE API when zip code is 5 digits
  useEffect(() => {
    let cancelled = false;
    if (zipTimerRef.current) clearTimeout(zipTimerRef.current);
    if (resultsTimerRef.current) clearTimeout(resultsTimerRef.current);
    setZipSearched(false);
    setNcesSchools([]);

    const zip = zipCode.trim();
    if (zip.length !== 5 || !/^\d{5}$/.test(zip)) {
      setZipLoading(false);
      return;
    }

    setZipLoading(true);
    zipTimerRef.current = setTimeout(async () => {
      try {
        const url = `${NCES_API_URL}?where=ZIP+%3D+%27${zip}%27&outFields=NAME,CITY,STATE&returnGeometry=false&f=json&resultRecordCount=100`;
        const res = await fetch(url);
        const json = await res.json();
        if (cancelled) return;
        if (json.features && Array.isArray(json.features)) {
          const schools: NCESSchool[] = json.features
            .map((f: any) => ({
              name: (f.attributes?.NAME || '').trim(),
              city: (f.attributes?.CITY || '').trim(),
              state: (f.attributes?.STATE || '').trim(),
            }))
            .filter((s: NCESSchool) => s.name.length > 0);

          // Sort: high schools first, then general schools, then middle schools last
          const getSchoolPriority = (n: string) => {
            const lower = n.toLowerCase();
            if (lower.includes('high') || lower.includes('senior')) return 0;
            if (lower.includes('middle') || lower.includes('junior')) return 2;
            return 1;
          };
          schools.sort((a, b) => {
            const pa = getSchoolPriority(a.name);
            const pb = getSchoolPriority(b.name);
            if (pa !== pb) return pa - pb;
            return a.name.localeCompare(b.name);
          });

          setNcesSchools(schools);

          // Dismiss keyboard so results are visible
          Keyboard.dismiss();
          // Gentle scroll nudge when embedded in onboarding
          resultsTimerRef.current = setTimeout(() => {
            if (!cancelled) onResultsShownRef.current?.();
          }, 300);
        }
      } catch (e) {
        console.log('Error fetching schools from NCES:', e);
      } finally {
        if (!cancelled) {
          setZipLoading(false);
          setZipSearched(true);
        }
      }
    }, 400);

    return () => {
      cancelled = true;
      if (zipTimerRef.current) clearTimeout(zipTimerRef.current);
      if (resultsTimerRef.current) clearTimeout(resultsTimerRef.current);
    };
  }, [zipCode]);

  const addCustomSchoolToList = () => {
    const trimmed = customSchoolName.trim();
    if (trimmed.length < 2) return;
    const normalized = normalizeSchoolName(trimmed);
    if (!normalized) return;
    onAdd(normalized);
    setCustomSchoolName('');
  };

  return (
    <View>
      <Text style={styles.label}>Zip Code</Text>
      <View style={styles.searchInputWrap}>
        <Ionicons name="location" size={18} color={colors.textTertiary} />
        <TextInput
          ref={zipInputRef}
          style={styles.searchInput}
          placeholder="e.g. 22030"
          placeholderTextColor={colors.textTertiary}
          value={zipCode}
          onChangeText={(t) => setZipCode(t.replace(/[^0-9]/g, '').slice(0, 5))}
          keyboardType="number-pad"
          maxLength={5}
          returnKeyType="done"
          onSubmitEditing={() => Keyboard.dismiss()}
        />
        {zipCode.length > 0 && (
          <TouchableOpacity
            onPress={() => setZipCode('')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear zip code"
          >
            <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
          </TouchableOpacity>
        )}
      </View>

      {/* Loading indicator */}
      {zipLoading && (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="small" color={colors.maroon} />
          <Text style={styles.loadingText}>Finding schools...</Text>
        </View>
      )}

      {/* NCES school results */}
      {!zipLoading && zipSearched && ncesSchools.length > 0 && (
        <View style={styles.resultsSection}>
          <Text style={styles.resultsCount}>
            {ncesSchools.length} school{ncesSchools.length !== 1 ? 's' : ''} found
          </Text>
          <View style={styles.suggestionsWrap}>
            <ScrollView style={styles.resultsScroll} nestedScrollEnabled showsVerticalScrollIndicator>
              {ncesSchools.map((item, idx) => {
                const normalized = normalizeSchoolName(item.name);
                const matched = selectedSchools.find(
                  (s) =>
                    (normalized && s.toLowerCase() === normalized.toLowerCase()) ||
                    s.toLowerCase() === item.name.toLowerCase()
                );
                const isSelected = !!matched;
                return (
                  <TouchableOpacity
                    key={`${item.name}-${idx}`}
                    style={[styles.suggestionItem, isSelected && styles.suggestionItemSelected]}
                    onPress={() => (isSelected ? onRemove(matched) : onAdd(normalized || item.name))}
                  >
                    <Ionicons
                      name={isSelected ? 'checkmark-circle' : 'school-outline'}
                      size={16}
                      color={isSelected ? colors.maroon : colors.textSecondary}
                    />
                    <View style={styles.schoolMetaWrap}>
                      <Text
                        style={[
                          styles.suggestionText,
                          isSelected && styles.suggestionTextSelected,
                        ]}
                      >
                        {item.name}
                      </Text>
                      <Text style={styles.locationText}>
                        {item.city}, {item.state}
                      </Text>
                    </View>
                    {isSelected ? (
                      <Ionicons name="checkmark" size={16} color={colors.maroon} />
                    ) : (
                      <Ionicons name="add" size={16} color={colors.textTertiary} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      )}

      {/* No results */}
      {!zipLoading && zipSearched && ncesSchools.length === 0 && (
        <View style={styles.emptyWrap}>
          <Ionicons name="alert-circle-outline" size={24} color={colors.textTertiary} />
          <Text style={styles.emptyText}>No schools found for this zip code</Text>
        </View>
      )}

      {/* Can't find school? Add manually */}
      {allowManualEntry && zipSearched && (
        <View style={styles.manualWrap}>
          <Text style={styles.manualLabel}>Can't find your school?</Text>
          <View style={styles.searchInputWrap}>
            <Ionicons name="create-outline" size={18} color={colors.textTertiary} />
            <TextInput
              style={styles.searchInput}
              placeholder="Type school name manually"
              placeholderTextColor={colors.textTertiary}
              value={customSchoolName}
              onChangeText={setCustomSchoolName}
              autoCapitalize="words"
              returnKeyType="done"
              onSubmitEditing={addCustomSchoolToList}
            />
            {customSchoolName.trim().length > 1 && (
              <TouchableOpacity
                onPress={addCustomSchoolToList}
                accessibilityRole="button"
                accessibilityLabel="Add school"
              >
                <Ionicons name="add-circle" size={22} color={colors.maroon} />
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: 12,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
    marginBottom: 8,
    letterSpacing: 0.3,
  },
  searchInputWrap: {
    height: 56,
    borderRadius: 18,
    backgroundColor: '#FFF5ED',
    borderWidth: 2,
    borderColor: '#F0E0D0',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
  },
  loadingWrap: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  loadingText: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
    marginTop: 8,
  },
  resultsSection: {
    marginTop: 10,
  },
  resultsCount: {
    fontSize: 13,
    fontFamily: fonts.semiBold,
    color: colors.textSecondary,
    marginBottom: 8,
  },
  suggestionsWrap: {
    marginTop: 10,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#F0E0D0',
    overflow: 'hidden',
    backgroundColor: 'white',
  },
  resultsScroll: {
    maxHeight: 260,
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#FFF5ED',
  },
  suggestionItemSelected: {
    backgroundColor: `${colors.maroon}10`,
  },
  schoolMetaWrap: {
    flex: 1,
  },
  suggestionText: {
    fontSize: 14,
    color: colors.textPrimary,
    fontFamily: fonts.medium,
    flex: 1,
  },
  suggestionTextSelected: {
    color: colors.maroon,
    fontFamily: fonts.semiBold,
  },
  locationText: {
    fontSize: 11,
    fontFamily: fonts.regular,
    color: colors.textTertiary,
  },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  emptyText: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
    marginTop: 6,
  },
  manualWrap: {
    marginTop: 12,
  },
  manualLabel: {
    fontSize: 12,
    fontFamily: fonts.semiBold,
    color: colors.textSecondary,
    marginBottom: 6,
  },
});
