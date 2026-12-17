import MixedTab from '@/components/mixed-tab';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  FlatList,
  Image,
  LayoutAnimation,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  UIManager,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// On web, constrain everything to a phone-width frame so the app always
// *looks* like a mobile app, even on a wide desktop browser. On an actual
// phone (iOS/Android) this frame disappears and the screen fills edge to edge.
const { width: SCREEN_W } = Dimensions.get('window');
const PHONE_WIDTH = Platform.OS === 'web' ? Math.min(SCREEN_W, 430) : SCREEN_W;

// ---------- Persistence keys ----------
const STORAGE_KEYS = {
  HISTORY: '@annapurna/history',
  CLASSES: '@annapurna/classes',
  SETTINGS: '@annapurna/settings',
};

// NOTE: this LAN IP is only valid while your phone and laptop share the
// same WiFi/hotspot. Update it in Settings -> "Phone (WiFi)" preset
// whenever the network changes.
const LAN_FALLBACK_IP = 'http://10.191.51.214:8000/predict';
const LOCALHOST_URL = 'http://localhost:8000/predict';

const DEFAULT_SETTINGS = {
  serverUrl: Platform.OS === 'web' ? LOCALHOST_URL : LAN_FALLBACK_IP,
  savedPhoneUrl: LAN_FALLBACK_IP,
  darkMode: false,
  confidenceThreshold: 60,
  language: 'en', // 'en' | 'hi'
};

// ---------- Data: 19 rice varieties (EXACT order the model was trained on — do not reorder) ----------
const BASE_CLASSES = [
  { name: 'Govind Bhog', count: 0, status: 'pending', type: 'Aromatic', note: 'Short-grain aromatic rice, traditionally grown in eastern India.' },
  { name: 'MP-PUSA', count: 0, status: 'pending', type: 'Hybrid', note: 'High-yield hybrid cultivar developed for central Indian plains.' },
  { name: 'PUSA 1121', count: 0, status: 'pending', type: 'Basmati', note: 'Extra-long grain basmati, prized for elongation on cooking.' },
  { name: 'PUSA 1401', count: 0, status: 'pending', type: 'Aromatic', note: 'Aromatic variety with medium-slender grain and good yield.' },
  { name: 'PUSA 1509', count: 0, status: 'pending', type: 'Basmati', note: 'Early-maturing basmati line, shorter duration than PUSA 1121.' },
  { name: 'PUSA 1718', count: 0, status: 'pending', type: 'Basmati', note: 'Disease-resistant basmati improvement line.' },
  { name: 'PUSA 1847', count: 0, status: 'pending', type: 'Basmati', note: 'Newer basmati release with improved grain quality traits.' },
  { name: 'PUSA 1885', count: 0, status: 'pending', type: 'Non-basmati', note: 'High-yield non-basmati variety for irrigated conditions.' },
  { name: 'PUSA 1886', count: 0, status: 'pending', type: 'Non-basmati', note: 'Semi-dwarf variety bred for lodging resistance.' },
  { name: 'PUSA Basmati-1', count: 0, status: 'pending', type: 'Basmati', note: 'Foundational basmati cultivar widely grown in NW India.' },
  { name: 'Parmal-11 14', count: 0, status: 'pending', type: 'Non-basmati', note: 'Coarse-grain non-basmati, common table rice variety.' },
  { name: 'Parmal-26', count: 0, status: 'pending', type: 'Non-basmati', note: 'High-yield coarse grain variety for staple consumption.' },
  { name: 'Ponni', count: 0, status: 'pending', type: 'Non-basmati', note: 'Popular South Indian short-grain variety, soft on cooking.' },
  { name: 'RH-10', count: 0, status: 'pending', type: 'Hybrid', note: 'Early hybrid rice line bred for northern plains.' },
  { name: 'Ranbir', count: 1840, status: 'completed', type: 'Traditional', note: 'Regional traditional variety with distinct grain profile.' },
  { name: 'Sharbati', count: 0, status: 'pending', type: 'Aromatic', note: 'Aromatic variety valued for flavour in regional cuisine.' },
  { name: 'Sona Masoori', count: 0, status: 'pending', type: 'Non-basmati', note: 'Lightweight medium-grain rice, popular across South India.' },
  { name: 'Sugandha', count: 0, status: 'pending', type: 'Aromatic', note: 'Aromatic long-grain rice with mild fragrance on cooking.' },
  { name: 'Traditional (HBC-19)', count: 0, status: 'pending', type: 'Traditional', note: 'Heirloom cultivar preserved for genetic reference.' },
];

const STAGES = [
  { label: 'Scan', icon: 'scan-outline' },
  { label: 'Upload', icon: 'cloud-upload-outline' },
  { label: 'Blob', icon: 'server-outline' },
  { label: 'Inference', icon: 'hardware-chip-outline' },
  { label: 'Result', icon: 'checkmark-done-outline' },
];

const TABS = [
  { key: 'scan', label: 'Scan', icon: 'scan-outline' },
  { key: 'mixed', label: 'Mixed', icon: 'layers-outline' },
  { key: 'registry', label: 'Registry', icon: 'list-outline' },
  { key: 'dashboard', label: 'Insights', icon: 'bar-chart-outline' },
  { key: 'history', label: 'History', icon: 'time-outline' },
  { key: 'about', label: 'About', icon: 'information-circle-outline' },
  { key: 'settings', label: 'Settings', icon: 'settings-outline' },
];

const STRINGS = {
  en: {
    connected: 'Connected', offline: 'Offline', ready: 'Ready',
    sampleIntake: 'Sample intake', gallery: 'Gallery', camera: 'Camera', batch: 'Batch',
    runClassification: 'Run classification', runBatch: 'Run batch scan', analysing: 'Analysing…', clear: 'Clear',
    result: 'Result', awaitingSample: 'Awaiting a sample', tapForBreakdown: 'Tap to see full breakdown',
    classRegistry: 'Class registry — 19 varietals', searchVarietal: 'Search varietal',
    modelInsights: 'Model insights', totalScans: 'Total scans', avgConfidence: 'Avg confidence', lowConf: 'Low-conf scans',
    recentScans: 'Recent scans', noScans: 'No samples classified yet.', exportReport: 'Export report', clearAll: 'Clear all',
  },
  hi: {
    connected: 'Judaa hua', offline: 'Offline', ready: 'Tayyar',
    sampleIntake: 'Sample daalo', gallery: 'Gallery', camera: 'Camera', batch: 'Batch',
    runClassification: 'Classify karo', runBatch: 'Batch scan chalao', analysing: 'Ho raha hai…', clear: 'Saaf karo',
    result: 'Nateeja', awaitingSample: 'Sample ka intezaar hai', tapForBreakdown: 'Poora breakdown dekhne ke liye tap karo',
    classRegistry: 'Class registry — 19 kisme', searchVarietal: 'Kisam dhoondo',
    modelInsights: 'Model insights', totalScans: 'Kul scans', avgConfidence: 'Average confidence', lowConf: 'Kam-confidence scans',
    recentScans: 'Haal ke scans', noScans: 'Abhi tak koi sample classify nahi hua.', exportReport: 'Report export karo', clearAll: 'Sab saaf karo',
  },
};

// ---------- Networking helpers (timeout + single retry) ----------
const REQUEST_TIMEOUT_MS = 15000;

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWithRetry(url, options = {}, retries = 1) {
  try {
    return await fetchWithTimeout(url, options);
  } catch (err) {
    if (retries > 0) {
      await new Promise((r) => setTimeout(r, 800));
      return fetchWithRetry(url, options, retries - 1);
    }
    throw err;
  }
}

// Tries the configured URL first; on web, if that fails, silently falls back
// to localhost:8000 (the most common reason "Failed to fetch" happens on a
// laptop browser is that the URL still points at the phone's LAN IP).
async function smartFetch(primaryUrl, options, onFallbackUsed) {
  try {
    return await fetchWithRetry(primaryUrl, options, 0);
  } catch (err) {
    if (Platform.OS === 'web' && !primaryUrl.includes('localhost') && !primaryUrl.includes('127.0.0.1')) {
      const fallbackUrl = primaryUrl.replace(/https?:\/\/[^/]+/, 'http://localhost:8000');
      try {
        const res = await fetchWithRetry(fallbackUrl, options, 0);
        onFallbackUsed && onFallbackUsed(fallbackUrl);
        return res;
      } catch (err2) {
        throw err2;
      }
    }
    throw err;
  }
}

async function testServerConnection(serverUrl, onFallbackUsed) {
  const healthUrl = serverUrl.replace('/predict', '/health');
  const res = await smartFetch(healthUrl, {}, onFallbackUsed);
  if (!res.ok) throw new Error(`Server responded with status ${res.status}`);
  return res.json();
}

async function classifySample(asset, serverUrl, onFallbackUsed) {
  const formData = new FormData();

  if (Platform.OS === 'web') {
    // Web needs a real File (Blob subclass) — Expo's fetch/FormData
    // polyfill throws "Unsupported FormDataPart implementation" on a
    // bare Blob.
    const fetched = await fetch(asset.uri);
    const blob = await fetched.blob();
    const file = new File([blob], 'scan.jpg', {
      type: blob.type || asset.mimeType || 'image/jpeg',
    });
    formData.append('file', file);
  } else {
    // Native (iOS/Android): use the classic RN FormData object shape.
    formData.append('file', {
      uri: asset.uri,
      name: 'scan.jpg',
      type: asset.mimeType || 'image/jpeg',
    });
  }

  const response = await smartFetch(serverUrl, { method: 'POST', body: formData }, onFallbackUsed);

  if (!response.ok) {
    throw new Error(`Server error: ${response.status}`);
  }

  const data = await response.json();
  return data.predictions;
}

function confidenceColorFor(pct, palette) {
  if (pct >= 80) return { fg: palette.PINE, bg: palette.PINE_BG };
  if (pct >= 60) return { fg: palette.GOLD, bg: palette.GOLD_BG };
  return { fg: palette.RUST, bg: palette.RUST_BG };
}

function confidenceGrade(pct) {
  if (pct >= 90) return 'A+';
  if (pct >= 80) return 'A';
  if (pct >= 65) return 'B';
  if (pct >= 50) return 'C';
  return 'D';
}

function makeScanId() {
  return 'GRN-' + Math.random().toString(36).slice(2, 7).toUpperCase();
}

function timeNow() {
  const d = new Date();
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function dateNow() {
  const d = new Date();
  return d.toLocaleDateString([], { day: '2-digit', month: 'short' });
}

function isoDateNow() {
  return new Date().toISOString().slice(0, 10);
}

// Buckets for the confidence histogram on the Insights tab.
const CONF_BUCKETS = [
  { label: '0-20', min: 0, max: 20 },
  { label: '20-40', min: 20, max: 40 },
  { label: '40-60', min: 40, max: 60 },
  { label: '60-80', min: 60, max: 80 },
  { label: '80-100', min: 80, max: 101 },
];

// Last 7 days (oldest -> newest) as short weekday labels, used for the
// activity mini bar chart.
function last7Days() {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push({ iso: d.toISOString().slice(0, 10), label: d.toLocaleDateString([], { weekday: 'short' }).slice(0, 2) });
  }
  return days;
}

// ---------- Decorative signature: scattered grain texture ----------
const GRAIN_SPECKS = [
  { x: 8, y: 10, r: 12, s: 1.0 }, { x: 34, y: 6, r: -18, s: 0.8 },
  { x: 58, y: 22, r: 30, s: 1.1 }, { x: 20, y: 34, r: -8, s: 0.9 },
  { x: 78, y: 8, r: 10, s: 0.7 }, { x: 90, y: 30, r: -22, s: 1.0 },
  { x: 46, y: 44, r: 16, s: 0.85 }, { x: 68, y: 46, r: -12, s: 0.75 },
  { x: 4, y: 50, r: 24, s: 0.9 }, { x: 96, y: 50, r: -6, s: 0.65 },
];

function GrainTexture() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {GRAIN_SPECKS.map((g, i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            left: `${g.x}%`,
            top: `${g.y}%`,
            width: 14 * g.s,
            height: 5 * g.s,
            borderRadius: 3,
            backgroundColor: 'rgba(232,224,196,0.10)',
            transform: [{ rotate: `${g.r}deg` }],
          }}
        />
      ))}
    </View>
  );
}

// ---------- Bottom sheet style modal wrapper ----------
function SheetModal({ visible, onClose, children, styles }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.sheetBackdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.sheetHandle} />
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ---------- UI pieces ----------
function PipelineStrip({ activeIdx, styles, palette }) {
  return (
    <View style={styles.pipelineRow}>
      {STAGES.map((stage, i) => {
        const active = i === activeIdx;
        const done = activeIdx > i;
        const isLast = i === STAGES.length - 1;
        return (
          <View key={stage.label} style={styles.pipelineItem}>
            <View style={styles.pipelineNode}>
              <View
                style={[
                  styles.pipelineCircle,
                  active && styles.pipelineCircleActive,
                  done && styles.pipelineCircleDone,
                ]}
              >
                {done ? (
                  <Ionicons name="checkmark" size={12} color="#fff" />
                ) : (
                  <Ionicons name={stage.icon} size={12} color={active ? '#fff' : palette.MUTED} />
                )}
              </View>
              <Text style={[styles.pipelineStepText, active && styles.pipelineStepTextActive]}>
                {stage.label}
              </Text>
            </View>
            {!isLast && (
              <View style={[styles.pipelineConnector, done && styles.pipelineConnectorDone]} />
            )}
          </View>
        );
      })}
    </View>
  );
}

function ConfidenceBar({ name, pct, isTop, rank, styles }) {
  const widthAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(widthAnim, {
      toValue: Math.max(pct, 2),
      duration: 550,
      delay: rank * 70,
      useNativeDriver: false,
    }).start();
  }, [pct]);

  return (
    <View style={styles.barRow}>
      <Text style={styles.barRank}>{rank + 1}</Text>
      <Text style={[styles.barName, isTop && styles.barNameTop]} numberOfLines={1}>
        {name}
      </Text>
      <View style={styles.barTrack}>
        <Animated.View
          style={[
            styles.barFill,
            {
              width: widthAnim.interpolate({
                inputRange: [0, 100],
                outputRange: ['0%', '100%'],
              }),
            },
            isTop ? styles.barFillTop : styles.barFillOther,
          ]}
        />
      </View>
      <Text style={styles.barPct}>{pct.toFixed(1)}%</Text>
    </View>
  );
}

// Horizontal distribution bar used on the Insights/Dashboard tab
function DistBar({ name, value, max, styles, color }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  return (
    <View style={styles.distRow}>
      <Text style={styles.distName} numberOfLines={1}>{name}</Text>
      <View style={styles.distTrack}>
        <View style={[styles.distFill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
      <Text style={styles.distValue}>{value}</Text>
    </View>
  );
}

// Vertical mini bar used by the 7-day activity chart on Insights.
function MiniBar({ label, value, max, styles, isToday }) {
  const h = max > 0 ? Math.max((value / max) * 46, value > 0 ? 6 : 2) : 2;
  return (
    <View style={styles.miniBarCol}>
      <Text style={styles.miniBarValue}>{value > 0 ? value : ''}</Text>
      <View style={styles.miniBarTrack}>
        <View style={[styles.miniBarFill, { height: h }, isToday && styles.miniBarFillToday]} />
      </View>
      <Text style={[styles.miniBarLabel, isToday && styles.miniBarLabelToday]}>{label}</Text>
    </View>
  );
}

// Registry row that expands in place (accordion) instead of always
// needing the modal — shows the variety note + quick stats inline.
function ClassRow({ item, index, expanded, onToggle, styles, palette }) {
  const isCompleted = item.status === 'completed';
  return (
    <View style={[styles.classRow, index % 2 === 1 && styles.classRowAlt]}>
      <TouchableOpacity style={styles.classRowHeader} onPress={() => onToggle(item.name)} activeOpacity={0.6}>
        <Text style={styles.classIdx}>{String(index + 1).padStart(2, '0')}</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.className} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={styles.classType}>{item.type}</Text>
        </View>
        <Text style={styles.classCount}>{item.count ? item.count.toLocaleString() : '—'}</Text>
        <View style={[styles.badge, isCompleted ? styles.badgeCompleted : styles.badgePending]}>
          <Ionicons
            name={isCompleted ? 'checkmark-circle' : 'time-outline'}
            size={11}
            color={isCompleted ? palette.PINE : palette.GOLD}
          />
          <Text
            style={[styles.badgeText, isCompleted ? styles.badgeTextCompleted : styles.badgeTextPending]}
          >
            {isCompleted ? 'Done' : 'Pending'}
          </Text>
        </View>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={14}
          color={palette.MUTED}
          style={{ marginLeft: 4 }}
        />
      </TouchableOpacity>
      {expanded && (
        <View style={styles.classExpandBody}>
          <Text style={styles.classExpandNote}>{item.note}</Text>
          <View style={styles.classExpandStatsRow}>
            <View style={styles.classExpandStat}>
              <Text style={styles.classExpandStatLabel}>Samples logged</Text>
              <Text style={styles.classExpandStatValue}>{item.count ? item.count.toLocaleString() : '0'}</Text>
            </View>
            <View style={styles.classExpandStat}>
              <Text style={styles.classExpandStatLabel}>Category</Text>
              <Text style={styles.classExpandStatValue}>{item.type}</Text>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

// ---------- Main screen ----------
export default function RiceClassifierScreen() {
  const [tab, setTab] = useState('scan');
  const [asset, setAsset] = useState(null);
  const [batch, setBatch] = useState([]); // multiple picked assets for batch mode
  const [batchMode, setBatchMode] = useState(false);
  const [batchProgress, setBatchProgress] = useState(null); // { done, total }
  const [imgRatio, setImgRatio] = useState(4 / 3);
  const [stage, setStage] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [classes, setClasses] = useState(BASE_CLASSES);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [expandedClass, setExpandedClass] = useState(null);
  const [historyFilter, setHistoryFilter] = useState('All');
  const [collapsedDays, setCollapsedDays] = useState({});
  const [errorMsg, setErrorMsg] = useState(null);
  const [connStatus, setConnStatus] = useState(null);
  const [scanId, setScanId] = useState(null);
  const [resultModalOpen, setResultModalOpen] = useState(false);
  const [selectedHistory, setSelectedHistory] = useState(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [serverUrlDraft, setServerUrlDraft] = useState(DEFAULT_SETTINGS.serverUrl);
  const [hydrated, setHydrated] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const resultFade = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const celebrateAnim = useRef(new Animated.Value(0)).current;

  const palette = useMemo(() => buildPalette(settings.darkMode), [settings.darkMode]);
  const styles = useMemo(() => buildStyles(palette), [palette]);
  const t = STRINGS[settings.language] || STRINGS.en;

  // ---------- Load persisted state on mount ----------
  useEffect(() => {
    (async () => {
      try {
        const [rawHistory, rawClasses, rawSettings] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.HISTORY),
          AsyncStorage.getItem(STORAGE_KEYS.CLASSES),
          AsyncStorage.getItem(STORAGE_KEYS.SETTINGS),
        ]);
        if (rawHistory) setHistory(JSON.parse(rawHistory));
        if (rawClasses) setClasses(JSON.parse(rawClasses));
        if (rawSettings) {
          const parsed = { ...DEFAULT_SETTINGS, ...JSON.parse(rawSettings) };
          setSettings(parsed);
          setServerUrlDraft(parsed.serverUrl);
        }
      } catch (e) {
        // First run / corrupted storage — fall back to defaults silently.
      } finally {
        setHydrated(true);
      }
    })();
  }, []);

  // ---------- Persist on change (skip the very first hydration pass) ----------
  useEffect(() => {
    if (!hydrated) return;
    AsyncStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(history)).catch(() => {});
  }, [history, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    AsyncStorage.setItem(STORAGE_KEYS.CLASSES, JSON.stringify(classes)).catch(() => {});
  }, [classes, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    AsyncStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings)).catch(() => {});
  }, [settings, hydrated]);

  useEffect(() => {
    if (!busy) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 0, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [busy]);

  // Handles the case where smartFetch silently switched to localhost —
  // keeps the saved setting pointed at whatever actually worked so the
  // next request doesn't have to fall back again.
  const handleFallbackUsed = useCallback((workingUrl) => {
    setSettings((prev) => (prev.serverUrl === workingUrl ? prev : { ...prev, serverUrl: workingUrl }));
    setServerUrlDraft(workingUrl);
  }, []);

  const checkConnection = useCallback(async () => {
    setConnStatus('checking');
    setErrorMsg(null);
    try {
      const info = await testServerConnection(settings.serverUrl, handleFallbackUsed);
      setConnStatus('ok');
      setErrorMsg(`Connected. Model has ${info.classes} classes, accuracy ${(info.val_accuracy * 100).toFixed(1)}%.`);
    } catch (err) {
      setConnStatus('fail');
      setErrorMsg(
        `Could not reach server at ${settings.serverUrl.replace('/predict', '/health')}. ` +
        `Try the quick presets in Settings (Laptop / Phone WiFi). ${err.message || err}`
      );
    }
  }, [settings.serverUrl, handleFallbackUsed]);

  const filteredClasses = classes
    .filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase()))
    .filter((c) => typeFilter === 'All' || c.type === typeFilter);
  const classTypes = useMemo(() => ['All', ...Array.from(new Set(BASE_CLASSES.map((c) => c.type)))], []);
  const completedCount = classes.filter((c) => c.status === 'completed').length;
  const progressPct = (completedCount / classes.length) * 100;

  // ---------- Dashboard / Insights derived stats ----------
  const insights = useMemo(() => {
    if (history.length === 0) {
      return {
        total: 0, avgConfidence: 0, topVariety: null, worstVariety: null,
        distribution: [], lowConfCount: 0, histogram: CONF_BUCKETS.map((b) => ({ ...b, count: 0 })),
        weekly: last7Days().map((d) => ({ ...d, count: 0 })),
      };
    }
    const total = history.length;
    const avgConfidence = history.reduce((s, h) => s + h.pct, 0) / total;
    const freq = {};
    history.forEach((h) => {
      freq[h.name] = (freq[h.name] || 0) + 1;
    });
    const distribution = Object.entries(freq)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
    const topVariety = distribution[0]?.name || null;
    const worstVariety = distribution[distribution.length - 1]?.name || null;
    const lowConfCount = history.filter((h) => h.pct < settings.confidenceThreshold).length;

    const histogram = CONF_BUCKETS.map((b) => ({
      ...b,
      count: history.filter((h) => h.pct >= b.min && h.pct < b.max).length,
    }));

    const days = last7Days();
    const weekly = days.map((d) => ({
      ...d,
      count: history.filter((h) => h.isoDate === d.iso).length,
    }));

    return { total, avgConfidence, topVariety, worstVariety, distribution, lowConfCount, histogram, weekly };
  }, [history, settings.confidenceThreshold]);

  const historyVarieties = useMemo(() => {
    const names = Array.from(new Set(history.map((h) => h.name)));
    return ['All', ...names];
  }, [history]);

  const filteredHistory = useMemo(() => {
    if (historyFilter === 'All') return history;
    return history.filter((h) => h.name === historyFilter);
  }, [history, historyFilter]);

  // Groups history into collapsible day sections (newest day first).
  const historyByDay = useMemo(() => {
    const groups = {};
    filteredHistory.forEach((h) => {
      const key = h.date || 'Unknown date';
      if (!groups[key]) groups[key] = [];
      groups[key].push(h);
    });
    return Object.entries(groups);
  }, [filteredHistory]);

  const animateLayout = () => LayoutAnimation.easeInEaseOut();

  const switchTab = (key) => {
    animateLayout();
    setTab(key);
  };

  const toggleClassExpand = useCallback((name) => {
    animateLayout();
    setExpandedClass((prev) => (prev === name ? null : name));
  }, []);

  const toggleDayCollapsed = useCallback((key) => {
    animateLayout();
    setCollapsedDays((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const pickImage = useCallback(async (fromCamera = false, multiple = false) => {
    const permission = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission needed', fromCamera
        ? 'Please allow camera access to capture a grain scan.'
        : 'Please allow gallery access so you can upload a grain scan.');
      return;
    }

    const launch = fromCamera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
    const pickerResult = await launch({
      mediaTypes: ['images'],
      quality: 0.8,
      allowsMultipleSelection: multiple && !fromCamera,
    });
    if (pickerResult.canceled) return;

    animateLayout();
    if (multiple && pickerResult.assets.length > 1) {
      setBatchMode(true);
      setBatch(pickerResult.assets.map((a) => ({ ...a, status: 'queued' })));
      setAsset(null);
      setResult(null);
      setStage(1);
    } else {
      const picked = pickerResult.assets[0];
      setBatchMode(false);
      setBatch([]);
      setAsset(picked);
      setScanId(makeScanId());
      if (picked.width && picked.height) {
        setImgRatio(picked.width / picked.height);
      }
      setResult(null);
      setStage(1);
    }
  }, []);

  const clearSample = useCallback(() => {
    animateLayout();
    setAsset(null);
    setBatch([]);
    setBatchMode(false);
    setBatchProgress(null);
    setResult(null);
    setStage(-1);
    setScanId(null);
    resultFade.setValue(0);
  }, []);

  const bumpClassCount = useCallback((name) => {
    setClasses((prev) =>
      prev.map((c) =>
        c.name === name ? { ...c, count: (c.count || 0) + 1, status: 'completed' } : c
      )
    );
  }, []);

  const fireCelebration = useCallback(() => {
    celebrateAnim.setValue(0);
    Animated.sequence([
      Animated.timing(celebrateAnim, { toValue: 1, duration: 260, useNativeDriver: true }),
      Animated.timing(celebrateAnim, { toValue: 0, duration: 500, useNativeDriver: true }),
    ]).start();
  }, [celebrateAnim]);

  const runClassification = useCallback(async () => {
    if (!asset || busy) return;
    setBusy(true);
    setStage(2);
    setErrorMsg(null);
    setTimeout(() => setStage(3), 400);

    try {
      const top5 = await classifySample(asset, settings.serverUrl, handleFallbackUsed);
      animateLayout();
      setResult(top5);
      setStage(4);
      bumpClassCount(top5[0].name);
      setHistory((prev) =>
        [{ name: top5[0].name, pct: top5[0].pct, id: Date.now(), time: timeNow(), date: dateNow(), isoDate: isoDateNow(), full: top5 }, ...prev].slice(0, 200)
      );
      resultFade.setValue(0);
      Animated.timing(resultFade, { toValue: 1, duration: 400, useNativeDriver: true }).start();
      if (top5[0].pct >= 85) fireCelebration();
    } catch (err) {
      setErrorMsg(`Classification failed: ${err.message || err}`);
      setStage(1);
    } finally {
      setBusy(false);
    }
  }, [asset, busy, settings.serverUrl, bumpClassCount, handleFallbackUsed, fireCelebration]);

  // Sequentially classifies every image in the batch queue, updating progress as it goes.
  const runBatchClassification = useCallback(async () => {
    if (batch.length === 0 || busy) return;
    setBusy(true);
    setStage(2);
    setErrorMsg(null);
    setBatchProgress({ done: 0, total: batch.length });

    const updated = [...batch];
    for (let i = 0; i < updated.length; i++) {
      try {
        setStage(3);
        const top5 = await classifySample(updated[i], settings.serverUrl, handleFallbackUsed);
        updated[i] = { ...updated[i], status: 'done', result: top5 };
        bumpClassCount(top5[0].name);
        setHistory((prev) =>
          [{ name: top5[0].name, pct: top5[0].pct, id: Date.now() + i, time: timeNow(), date: dateNow(), isoDate: isoDateNow(), full: top5 }, ...prev].slice(0, 200)
        );
      } catch (err) {
        updated[i] = { ...updated[i], status: 'failed', error: err.message || String(err) };
      }
      setBatchProgress({ done: i + 1, total: updated.length });
      setBatch([...updated]);
    }
    setStage(4);
    setBusy(false);
  }, [batch, busy, settings.serverUrl, bumpClassCount, handleFallbackUsed]);

  const exportHistoryReport = useCallback(async () => {
    if (history.length === 0) {
      Alert.alert('Nothing to export', 'Run at least one scan before exporting a report.');
      return;
    }
    const lines = history
      .slice(0, 20)
      .map((h, i) => `${i + 1}. ${h.name} — ${h.pct.toFixed(1)}% (${h.date || ''} ${h.time})`)
      .join('\n');
    const summary =
      `Annapurna AI — Grain Inspection Report\n` +
      `IIT (BHU), Varanasi\n\n` +
      `Total scans logged: ${insights.total}\n` +
      `Average confidence: ${insights.avgConfidence.toFixed(1)}%\n` +
      `Most frequent variety: ${insights.topVariety || 'N/A'}\n\n` +
      `Recent scans:\n${lines}`;
    try {
      await Share.share({ message: summary, title: 'Annapurna scan report' });
    } catch (e) {
      Alert.alert('Export failed', e.message || String(e));
    }
  }, [history, insights]);

  const clearHistory = useCallback(() => {
    Alert.alert('Clear history', 'This removes all logged scans on this device. Continue?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => setHistory([]) },
    ]);
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await checkConnection();
    setRefreshing(false);
  }, [checkConnection]);

  const saveSettings = useCallback(() => {
    if (!serverUrlDraft.trim()) {
      Alert.alert('Invalid URL', 'Server URL cannot be empty.');
      return;
    }
    setSettings((prev) => ({ ...prev, serverUrl: serverUrlDraft.trim() }));
    setConnStatus(null);
    setErrorMsg(null);
    Alert.alert('Saved', 'Server settings updated.');
  }, [serverUrlDraft]);

  // Quick presets — the single most common source of confusion was
  // manually retyping the IP every time the network changed, so these
  // one-tap buttons cover the two setups used during development/demo.
  const applyPreset = useCallback((preset) => {
    const url = preset === 'laptop' ? LOCALHOST_URL : (settings.savedPhoneUrl || LAN_FALLBACK_IP);
    setServerUrlDraft(url);
    setSettings((prev) => ({ ...prev, serverUrl: url }));
    setConnStatus(null);
    setErrorMsg(null);
  }, [settings.savedPhoneUrl]);

  const savePhoneIpFromDraft = useCallback(() => {
    if (!serverUrlDraft.trim()) return;
    setSettings((prev) => ({ ...prev, savedPhoneUrl: serverUrlDraft.trim(), serverUrl: serverUrlDraft.trim() }));
    Alert.alert('Saved', 'This URL is now remembered as your Phone (WiFi) preset.');
  }, [serverUrlDraft]);

  const topColor = result ? confidenceColorFor(result[0].pct, palette) : null;
  const isLowConfidence = result ? result[0].pct < settings.confidenceThreshold : false;
  const dzHeight = Math.min(240, Math.max(150, PHONE_WIDTH / Math.max(imgRatio, 0.6)));
  const maxDist = insights.distribution.length ? insights.distribution[0].value : 0;
  const maxHistogram = Math.max(...insights.histogram.map((b) => b.count), 1);
  const maxWeekly = Math.max(...insights.weekly.map((d) => d.count), 1);
  const todayIso = isoDateNow();

  return (
    <View style={styles.pageBackdrop}>
      <SafeAreaView style={styles.phoneFrame}>
        <StatusBar barStyle="light-content" backgroundColor={palette.INK} />

        {/* Header (stays fixed above the tab content) */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={styles.brandMark}>
              <Ionicons name="leaf" size={18} color="#fff" />
            </View>
            <View>
              <Text style={styles.eyebrow}>Grain inspection</Text>
              <Text style={styles.title}>Annapurna</Text>
            </View>
          </View>
          <View style={styles.headerRight}>
            <TouchableOpacity
              style={styles.langToggle}
              onPress={() => setSettings((p) => ({ ...p, language: p.language === 'en' ? 'hi' : 'en' }))}
              activeOpacity={0.8}
            >
              <Text style={styles.langToggleText}>{settings.language === 'en' ? 'EN' : 'हि'}</Text>
            </TouchableOpacity>
            <View style={styles.statusPill}>
              <View style={[styles.statusDot, connStatus === 'fail' && { backgroundColor: palette.RUST }]} />
              <Text style={styles.statusText}>
                {connStatus === 'ok' ? t.connected : connStatus === 'fail' ? t.offline : t.ready}
              </Text>
            </View>
          </View>
        </View>

        {/* Tab bar */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabBarScroll} contentContainerStyle={styles.tabBar}>
          {TABS.map((tItem) => {
            const active = tab === tItem.key;
            return (
              <TouchableOpacity
                key={tItem.key}
                style={[styles.tabItem, active && styles.tabItemActive]}
                onPress={() => switchTab(tItem.key)}
                activeOpacity={0.8}
              >
                <Ionicons name={tItem.icon} size={15} color={active ? '#fff' : palette.MUTED} />
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{tItem.label}</Text>
                {tItem.key === 'registry' && completedCount > 0 && (
                  <View style={styles.tabCountDot}>
                    <Text style={styles.tabCountText}>{completedCount}</Text>
                  </View>
                )}
                {tItem.key === 'history' && history.length > 0 && (
                  <View style={styles.tabCountDot}>
                    <Text style={styles.tabCountText}>{history.length}</Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <ScrollView
          contentContainerStyle={styles.container}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.PINE} />}
        >
          {/* ---------------- SCAN TAB ---------------- */}
          {tab === 'scan' && (
            <>
              <View style={styles.instituteBanner}>
                <GrainTexture />
                <View style={styles.instituteTopRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.instituteTitle}>Annapurna AI</Text>
                    <Text style={styles.instituteSub}>Intelligent Grain Quality Solutions</Text>
                  </View>
                  <View style={styles.modelChip}>
                    <Ionicons name="hardware-chip-outline" size={11} color={palette.PAPER_SOFT} />
                    <Text style={styles.modelChipText}>19-class · v1</Text>
                  </View>
                </View>
                <View style={styles.instituteDivider} />
                <Text style={styles.instituteLine}>Visual Computing and Analytics (VCA) Lab</Text>
                <Text style={styles.instituteLine}>Dept. of Computer Science &amp; Engineering</Text>
                <Text style={styles.instituteLine}>IIT (BHU), Varanasi, India</Text>
              </View>

              <PipelineStrip activeIdx={stage} styles={styles} palette={palette} />

              <TouchableOpacity style={styles.testBtn} onPress={checkConnection} activeOpacity={0.85}>
                <Ionicons
                  name={connStatus === 'ok' ? 'checkmark-circle' : connStatus === 'fail' ? 'close-circle' : 'wifi-outline'}
                  size={14}
                  color={connStatus === 'ok' ? palette.PINE : connStatus === 'fail' ? palette.RUST : palette.ACCENT}
                />
                <Text style={styles.testBtnText}>
                  {connStatus === 'checking' ? 'Checking…' : 'Test server connection'}
                </Text>
              </TouchableOpacity>
              {errorMsg ? (
                <View
                  style={[
                    styles.errorBox,
                    { backgroundColor: connStatus === 'ok' ? palette.PINE_BG : palette.RUST_BG },
                  ]}
                >
                  <Text style={[styles.errorText, { color: connStatus === 'ok' ? palette.PINE : palette.RUST }]}>
                    {errorMsg}
                  </Text>
                </View>
              ) : null}

              <View style={styles.sectionHeadRow}>
                <Ionicons name="image-outline" size={14} color={palette.MUTED} />
                <Text style={styles.sectionLabel}>{t.sampleIntake}</Text>
                {scanId && !batchMode && <Text style={styles.scanIdTag}>{scanId}</Text>}
              </View>

              {/* Single vs batch capture controls */}
              <View style={styles.captureRow}>
                <TouchableOpacity style={styles.captureBtn} onPress={() => pickImage(false, false)} activeOpacity={0.85}>
                  <Ionicons name="images-outline" size={15} color={palette.INK} />
                  <Text style={styles.captureBtnText}>{t.gallery}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.captureBtn} onPress={() => pickImage(true, false)} activeOpacity={0.85}>
                  <Ionicons name="camera-outline" size={15} color={palette.INK} />
                  <Text style={styles.captureBtnText}>{t.camera}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.captureBtn} onPress={() => pickImage(false, true)} activeOpacity={0.85}>
                  <Ionicons name="copy-outline" size={15} color={palette.INK} />
                  <Text style={styles.captureBtnText}>{t.batch}</Text>
                </TouchableOpacity>
              </View>

              {!batchMode ? (
                <TouchableOpacity
                  style={[styles.dropzone, { height: asset ? dzHeight : 150 }]}
                  onPress={() => pickImage(false, false)}
                  activeOpacity={0.85}
                >
                  {asset ? (
                    <>
                      <Image source={{ uri: asset.uri }} style={styles.dzImage} resizeMode="contain" />
                      {busy && (
                        <Animated.View
                          style={[
                            styles.scanLine,
                            {
                              opacity: pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.9] }),
                              transform: [
                                {
                                  translateY: pulseAnim.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: [10, dzHeight - 10],
                                  }),
                                },
                              ],
                            },
                          ]}
                        />
                      )}
                      <View style={styles.dzChangeBadge}>
                        <Ionicons name="swap-horizontal" size={12} color="#fff" />
                        <Text style={styles.dzChangeText}>Replace</Text>
                      </View>
                    </>
                  ) : (
                    <View style={styles.dzEmpty}>
                      <View style={styles.dzIconWrap}>
                        <Ionicons name="cloud-upload-outline" size={24} color={palette.ACCENT} />
                      </View>
                      <Text style={styles.dzEmptyText}>Tap to upload a grain scan</Text>
                      <Text style={styles.dzEmptySub}>JPG or PNG · full image preserved</Text>
                    </View>
                  )}
                </TouchableOpacity>
              ) : (
                <View style={styles.batchWrap}>
                  {batchProgress && (
                    <View style={styles.batchProgressRow}>
                      <View style={styles.progressTrack}>
                        <View
                          style={[
                            styles.progressFill,
                            { width: `${(batchProgress.done / batchProgress.total) * 100}%` },
                          ]}
                        />
                      </View>
                      <Text style={styles.progressLabel}>
                        {batchProgress.done} / {batchProgress.total} processed
                      </Text>
                    </View>
                  )}
                  <FlatList
                    data={batch}
                    keyExtractor={(item, i) => item.uri + i}
                    scrollEnabled={false}
                    renderItem={({ item, index }) => (
                      <View style={styles.batchItem}>
                        <Image source={{ uri: item.uri }} style={styles.batchThumb} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.batchItemTitle}>Sample {index + 1}</Text>
                          {item.status === 'done' && item.result ? (
                            <Text style={styles.batchItemSub}>
                              {item.result[0].name} · {item.result[0].pct.toFixed(1)}%
                            </Text>
                          ) : item.status === 'failed' ? (
                            <Text style={[styles.batchItemSub, { color: palette.RUST }]}>Failed — {item.error}</Text>
                          ) : (
                            <Text style={styles.batchItemSub}>Queued</Text>
                          )}
                        </View>
                        <Ionicons
                          name={
                            item.status === 'done'
                              ? 'checkmark-circle'
                              : item.status === 'failed'
                              ? 'close-circle'
                              : 'time-outline'
                          }
                          size={16}
                          color={item.status === 'done' ? palette.PINE : item.status === 'failed' ? palette.RUST : palette.MUTED}
                        />
                      </View>
                    )}
                  />
                </View>
              )}

              <View style={styles.actionsRow}>
                <TouchableOpacity
                  style={[
                    styles.btn,
                    styles.btnPrimary,
                    ((!batchMode && !asset) || (batchMode && batch.length === 0) || busy) && styles.btnDisabled,
                  ]}
                  onPress={batchMode ? runBatchClassification : runClassification}
                  disabled={(!batchMode && !asset) || (batchMode && batch.length === 0) || busy}
                  activeOpacity={0.85}
                >
                  {busy ? (
                    <>
                      <ActivityIndicator size="small" color="#fff" style={{ marginRight: 7 }} />
                      <Text style={styles.btnPrimaryText}>{t.analysing}</Text>
                    </>
                  ) : (
                    <>
                      <Ionicons name="flash" size={15} color="#fff" style={{ marginRight: 6 }} />
                      <Text style={styles.btnPrimaryText}>{batchMode ? t.runBatch : t.runClassification}</Text>
                    </>
                  )}
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={clearSample} activeOpacity={0.85}>
                  <Ionicons name="refresh-outline" size={15} color={palette.INK} style={{ marginRight: 6 }} />
                  <Text style={styles.btnGhostText}>{t.clear}</Text>
                </TouchableOpacity>
              </View>

              {!batchMode && (
                <>
                  <View style={styles.sectionHeadRow}>
                    <Ionicons name="analytics-outline" size={14} color={palette.MUTED} />
                    <Text style={styles.sectionLabel}>{t.result}</Text>
                  </View>
                  {result ? (
                    <Animated.View style={{ opacity: resultFade }}>
                      {isLowConfidence && (
                        <View style={styles.lowConfBanner}>
                          <Ionicons name="warning-outline" size={14} color={palette.RUST} />
                          <Text style={styles.lowConfText}>
                            Below {settings.confidenceThreshold}% threshold — recommend manual review.
                          </Text>
                        </View>
                      )}
                      {result[0].pct >= 85 && (
                        <Animated.View
                          style={[
                            styles.celebrateBanner,
                            {
                              opacity: celebrateAnim,
                              transform: [
                                { scale: celebrateAnim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
                              ],
                            },
                          ]}
                        >
                          <Ionicons name="sparkles" size={13} color={palette.PINE} />
                          <Text style={styles.celebrateText}>High-confidence match!</Text>
                        </Animated.View>
                      )}
                      <TouchableOpacity
                        style={styles.resultCard}
                        activeOpacity={0.85}
                        onPress={() => setResultModalOpen(true)}
                      >
                        <View style={[styles.resultAccent, { backgroundColor: topColor.fg }]} />
                        <View style={styles.resultTop}>
                          <View style={styles.resultIconWrap}>
                            <Ionicons name="ribbon" size={18} color={topColor.fg} />
                          </View>
                          <View style={{ flex: 1, marginRight: 8 }}>
                            <Text style={styles.resultClass}>{result[0].name}</Text>
                            <Text style={styles.resultSub}>Agriculture · paddy / rice grain</Text>
                          </View>
                          <View style={[styles.confPill, { backgroundColor: topColor.bg }]}>
                            <Text style={[styles.confPillText, { color: topColor.fg }]}>
                              {result[0].pct.toFixed(1)}%
                            </Text>
                          </View>
                        </View>
                        <View style={styles.divider} />
                        {result.slice(0, 2).map((r, i) => (
                          <ConfidenceBar key={r.name} name={r.name} pct={r.pct} isTop={i === 0} rank={i} styles={styles} />
                        ))}
                        <View style={styles.expandHint}>
                          <Text style={styles.expandHintText}>{t.tapForBreakdown}</Text>
                          <Ionicons name="chevron-forward" size={13} color={palette.ACCENT} />
                        </View>
                      </TouchableOpacity>
                    </Animated.View>
                  ) : (
                    <View style={styles.resultEmpty}>
                      <Ionicons name="scan-outline" size={22} color={palette.MUTED} />
                      <Text style={styles.resultEmptyText}>{t.awaitingSample}</Text>
                    </View>
                  )}
                </>
              )}
              <View style={{ height: 8 }} />
            </>
          )}

          {/* ---------------- MIXED TAB ---------------- */}
          {/* Always mounted (only hidden) so a running scan and its result survive tab switches. */}
          <View style={tab === 'mixed' ? undefined : { display: 'none' }}>
            <MixedTab
              palette={palette}
              serverUrl={settings.serverUrl}
              classNames={BASE_CLASSES.map((c) => c.name)}
              defaultThreshold={settings.confidenceThreshold}
            />
          </View>

          {/* ---------------- REGISTRY TAB ---------------- */}
          {tab === 'registry' && (
            <>
              <View style={styles.sectionHeadRow}>
                <Ionicons name="list-outline" size={14} color={palette.MUTED} />
                <Text style={styles.sectionLabel}>{t.classRegistry}</Text>
              </View>
              <View style={styles.searchWrap}>
                <Ionicons name="search-outline" size={15} color={palette.MUTED} style={{ marginLeft: 10 }} />
                <TextInput
                  style={styles.searchBox}
                  placeholder={t.searchVarietal}
                  placeholderTextColor={palette.MUTED}
                  value={search}
                  onChangeText={setSearch}
                />
              </View>

              {/* Type filter chips — quick way to slice the registry by category */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                {classTypes.map((ty) => {
                  const active = typeFilter === ty;
                  return (
                    <TouchableOpacity
                      key={ty}
                      style={[styles.filterChip, active && styles.filterChipActive]}
                      onPress={() => { animateLayout(); setTypeFilter(ty); }}
                    >
                      <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{ty}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <View style={styles.progressRow}>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
                </View>
                <Text style={styles.progressLabel}>
                  {completedCount} / {classes.length} completed
                </Text>
              </View>

              <View style={styles.classTable}>
                {filteredClasses.length === 0 ? (
                  <Text style={styles.historyEmpty}>No varietal matches "{search}".</Text>
                ) : (
                  filteredClasses.map((item, index) => (
                    <ClassRow
                      key={item.name}
                      item={item}
                      index={index}
                      expanded={expandedClass === item.name}
                      onToggle={toggleClassExpand}
                      styles={styles}
                      palette={palette}
                    />
                  ))
                )}
              </View>
              <View style={{ height: 8 }} />
            </>
          )}

          {/* ---------------- DASHBOARD / INSIGHTS TAB ---------------- */}
          {tab === 'dashboard' && (
            <>
              <View style={styles.sectionHeadRow}>
                <Ionicons name="bar-chart-outline" size={14} color={palette.MUTED} />
                <Text style={styles.sectionLabel}>{t.modelInsights}</Text>
              </View>

              <View style={styles.statCardsRow}>
                <View style={styles.statCard}>
                  <Ionicons name="scan-outline" size={16} color={palette.ACCENT} />
                  <Text style={styles.statValue}>{insights.total}</Text>
                  <Text style={styles.statLabel}>{t.totalScans}</Text>
                </View>
                <View style={styles.statCard}>
                  <Ionicons name="speedometer-outline" size={16} color={palette.PINE} />
                  <Text style={styles.statValue}>{insights.avgConfidence.toFixed(1)}%</Text>
                  <Text style={styles.statLabel}>{t.avgConfidence}</Text>
                </View>
                <View style={styles.statCard}>
                  <Ionicons name="alert-circle-outline" size={16} color={palette.RUST} />
                  <Text style={styles.statValue}>{insights.lowConfCount}</Text>
                  <Text style={styles.statLabel}>{t.lowConf}</Text>
                </View>
              </View>

              {(insights.topVariety || insights.worstVariety) && (
                <View style={styles.bestWorstRow}>
                  {insights.topVariety && (
                    <View style={styles.topVarietyCard}>
                      <Ionicons name="trophy-outline" size={16} color={palette.GOLD} />
                      <Text style={styles.topVarietyText} numberOfLines={2}>
                        Most detected{'\n'}
                        <Text style={{ fontWeight: '800' }}>{insights.topVariety}</Text>
                      </Text>
                    </View>
                  )}
                  {insights.worstVariety && insights.worstVariety !== insights.topVariety && (
                    <View style={[styles.topVarietyCard, { backgroundColor: palette.RUST_BG }]}>
                      <Ionicons name="trending-down-outline" size={16} color={palette.RUST} />
                      <Text style={[styles.topVarietyText, { color: palette.RUST }]} numberOfLines={2}>
                        Least detected{'\n'}
                        <Text style={{ fontWeight: '800' }}>{insights.worstVariety}</Text>
                      </Text>
                    </View>
                  )}
                </View>
              )}

              {/* 7-day activity chart */}
              <View style={styles.sectionHeadRow}>
                <Ionicons name="calendar-outline" size={14} color={palette.MUTED} />
                <Text style={styles.sectionLabel}>Last 7 days activity</Text>
              </View>
              <View style={styles.weeklyCard}>
                {insights.weekly.map((d) => (
                  <MiniBar key={d.iso} label={d.label} value={d.count} max={maxWeekly} styles={styles} isToday={d.iso === todayIso} />
                ))}
              </View>

              {/* Confidence histogram */}
              <View style={styles.sectionHeadRow}>
                <Ionicons name="stats-chart-outline" size={14} color={palette.MUTED} />
                <Text style={styles.sectionLabel}>Confidence spread</Text>
              </View>
              {insights.total === 0 ? (
                <View style={styles.resultEmpty}>
                  <Ionicons name="stats-chart-outline" size={22} color={palette.MUTED} />
                  <Text style={styles.resultEmptyText}>Run some scans to see this chart.</Text>
                </View>
              ) : (
                <View style={styles.distCard}>
                  {insights.histogram.map((b) => (
                    <DistBar
                      key={b.label}
                      name={`${b.label}%`}
                      value={b.count}
                      max={maxHistogram}
                      styles={styles}
                      color={b.min >= 80 ? palette.PINE : b.min >= 60 ? palette.GOLD : palette.RUST}
                    />
                  ))}
                </View>
              )}

              <View style={styles.sectionHeadRow}>
                <Ionicons name="podium-outline" size={14} color={palette.MUTED} />
                <Text style={styles.sectionLabel}>Variety distribution (this device)</Text>
              </View>
              {insights.distribution.length === 0 ? (
                <View style={styles.resultEmpty}>
                  <Ionicons name="bar-chart-outline" size={22} color={palette.MUTED} />
                  <Text style={styles.resultEmptyText}>Run some scans to see trends here.</Text>
                </View>
              ) : (
                <View style={styles.distCard}>
                  {insights.distribution.map((d, i) => (
                    <DistBar
                      key={d.name}
                      name={d.name}
                      value={d.value}
                      max={maxDist}
                      styles={styles}
                      color={i === 0 ? palette.PINE : palette.ACCENT}
                    />
                  ))}
                </View>
              )}
              <View style={{ height: 8 }} />
            </>
          )}

          {/* ---------------- HISTORY TAB ---------------- */}
          {tab === 'history' && (
            <>
              <View style={styles.sectionHeadRow}>
                <Ionicons name="time-outline" size={14} color={palette.MUTED} />
                <Text style={styles.sectionLabel}>{t.recentScans}</Text>
              </View>

              {history.length > 0 && (
                <>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                    {historyVarieties.map((v) => {
                      const active = historyFilter === v;
                      return (
                        <TouchableOpacity
                          key={v}
                          style={[styles.filterChip, active && styles.filterChipActive]}
                          onPress={() => setHistoryFilter(v)}
                        >
                          <Text style={[styles.filterChipText, active && styles.filterChipTextActive]} numberOfLines={1}>
                            {v}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>

                  <View style={styles.historyActionsRow}>
                    <TouchableOpacity style={styles.historyActionBtn} onPress={exportHistoryReport}>
                      <Ionicons name="share-outline" size={14} color={palette.INK} />
                      <Text style={styles.historyActionText}>{t.exportReport}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.historyActionBtn} onPress={clearHistory}>
                      <Ionicons name="trash-outline" size={14} color={palette.RUST} />
                      <Text style={[styles.historyActionText, { color: palette.RUST }]}>{t.clearAll}</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}

              {filteredHistory.length === 0 ? (
                <View style={styles.resultEmpty}>
                  <Ionicons name="time-outline" size={22} color={palette.MUTED} />
                  <Text style={styles.resultEmptyText}>{t.noScans}</Text>
                </View>
              ) : (
                historyByDay.map(([day, items]) => {
                  const collapsed = collapsedDays[day];
                  return (
                    <View key={day} style={styles.dayGroup}>
                      <TouchableOpacity style={styles.dayGroupHeader} onPress={() => toggleDayCollapsed(day)} activeOpacity={0.7}>
                        <Ionicons name="calendar-outline" size={13} color={palette.ACCENT} />
                        <Text style={styles.dayGroupTitle}>{day}</Text>
                        <View style={styles.dayGroupCountPill}>
                          <Text style={styles.dayGroupCountText}>{items.length}</Text>
                        </View>
                        <Ionicons name={collapsed ? 'chevron-down' : 'chevron-up'} size={14} color={palette.MUTED} />
                      </TouchableOpacity>
                      {!collapsed && items.map((h) => {
                        const c = confidenceColorFor(h.pct, palette);
                        return (
                          <TouchableOpacity
                            key={h.id}
                            style={styles.historyRow}
                            activeOpacity={0.7}
                            onPress={() => setSelectedHistory(h)}
                          >
                            <View style={styles.historySwatch}>
                              <Ionicons name="leaf-outline" size={14} color={palette.PINE} />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.historyName} numberOfLines={1}>
                                {h.name}
                              </Text>
                              <Text style={styles.historyTime}>{h.time}</Text>
                            </View>
                            <View style={[styles.historyPctPill, { backgroundColor: c.bg }]}>
                              <Text style={[styles.historyPct, { color: c.fg }]}>{h.pct.toFixed(1)}%</Text>
                            </View>
                            <Ionicons name="chevron-forward" size={14} color={palette.MUTED} style={{ marginLeft: 6 }} />
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  );
                })
              )}
              <View style={{ height: 8 }} />
            </>
          )}

          {/* ---------------- ABOUT TAB ---------------- */}
          {tab === 'about' && (
            <>
              <View style={styles.instituteBanner}>
                <GrainTexture />
                <View style={styles.instituteTopRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.instituteTitle}>Annapurna AI</Text>
                    <Text style={styles.instituteSub}>Intelligent Grain Quality Solutions</Text>
                  </View>
                </View>
                <View style={styles.instituteDivider} />
                <Text style={styles.instituteLine}>Visual Computing and Analytics (VCA) Lab</Text>
                <Text style={styles.instituteLine}>Dept. of Computer Science &amp; Engineering</Text>
                <Text style={styles.instituteLine}>IIT (BHU), Varanasi, India</Text>
              </View>

              <View style={styles.sectionHeadRow}>
                <Ionicons name="people-outline" size={14} color={palette.MUTED} />
                <Text style={styles.sectionLabel}>Project team</Text>
              </View>
              <View style={styles.settingsCard}>
                <View style={styles.aboutRow}>
                  <Ionicons name="school-outline" size={15} color={palette.PINE} />
                  <Text style={styles.aboutRowText}>Supervisor: Dr. Indra Deep Mastan</Text>
                </View>
                <View style={styles.aboutRow}>
                  <Ionicons name="flask-outline" size={15} color={palette.PINE} />
                  <Text style={styles.aboutRowText}>PhD scholar: Avanish Pratap Singh</Text>
                </View>
                <View style={styles.aboutRow}>
                  <Ionicons name="person-outline" size={15} color={palette.PINE} />
                  <Text style={styles.aboutRowText}>Intern: Ankita (VCA Lab, May–Jul 2026)</Text>
                </View>
              </View>

              <View style={styles.sectionHeadRow}>
                <Ionicons name="hardware-chip-outline" size={14} color={palette.MUTED} />
                <Text style={styles.sectionLabel}>Model</Text>
              </View>
              <View style={styles.settingsCard}>
                <Text style={styles.settingsHint}>
                  ConvNeXt-Tiny backbone fine-tuned to classify 19 rice varieties, served from a FastAPI
                  backend and consumed by this Expo / React Native frontend across web and mobile.
                </Text>
              </View>

              <View style={styles.sectionHeadRow}>
                <Ionicons name="document-text-outline" size={14} color={palette.MUTED} />
                <Text style={styles.sectionLabel}>Related research</Text>
              </View>
              <View style={styles.settingsCard}>
                <Text style={styles.settingsHint}>
                  Grain-level anomaly detection referenced during this internship draws on MANTA
                  (CVPR 2025) — a multi-view approach for detecting tiny anomalies, informing the
                  multi-angle capture ideas explored alongside this classifier.
                </Text>
              </View>
              <View style={{ height: 8 }} />
            </>
          )}

          {/* ---------------- SETTINGS TAB ---------------- */}
          {tab === 'settings' && (
            <>
              <View style={styles.sectionHeadRow}>
                <Ionicons name="server-outline" size={14} color={palette.MUTED} />
                <Text style={styles.sectionLabel}>Model server</Text>
              </View>

              {/* Quick presets — one tap to switch between testing on this
                  laptop's browser vs. testing on the phone over WiFi. */}
              <View style={styles.presetRow}>
                <TouchableOpacity style={styles.presetBtn} onPress={() => applyPreset('laptop')} activeOpacity={0.85}>
                  <Ionicons name="laptop-outline" size={14} color={palette.INK} />
                  <Text style={styles.presetBtnText}>Laptop (localhost)</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.presetBtn} onPress={() => applyPreset('phone')} activeOpacity={0.85}>
                  <Ionicons name="phone-portrait-outline" size={14} color={palette.INK} />
                  <Text style={styles.presetBtnText}>Phone (WiFi)</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.settingsCard}>
                <Text style={styles.settingsLabel}>Server URL</Text>
                <TextInput
                  style={styles.settingsInput}
                  value={serverUrlDraft}
                  onChangeText={setServerUrlDraft}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="http://<your-ip>:8000/predict"
                  placeholderTextColor={palette.MUTED}
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity style={[styles.settingsSaveBtn, { flex: 1 }]} onPress={saveSettings} activeOpacity={0.85}>
                    <Ionicons name="save-outline" size={14} color="#fff" />
                    <Text style={styles.settingsSaveText}>Save</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.settingsSaveBtn, { flex: 1, backgroundColor: palette.SURFACE, borderWidth: 1, borderColor: palette.BORDER }]}
                    onPress={savePhoneIpFromDraft}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="bookmark-outline" size={14} color={palette.INK} />
                    <Text style={[styles.settingsSaveText, { color: palette.INK }]}>Remember as Phone</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.settingsHint}>
                  Tip: on the laptop browser use "localhost:8000". On the phone (Expo Go), use this
                  laptop's WiFi IP — find it with `ipconfig` (Windows) and look under your WiFi
                  adapter's "IPv4 Address". Both devices must share the same network.
                </Text>
              </View>

              <View style={styles.sectionHeadRow}>
                <Ionicons name="options-outline" size={14} color={palette.MUTED} />
                <Text style={styles.sectionLabel}>Detection</Text>
              </View>
              <View style={styles.settingsCard}>
                <Text style={styles.settingsLabel}>Low-confidence threshold</Text>
                <View style={styles.stepperRow}>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => setSettings((p) => ({ ...p, confidenceThreshold: Math.max(0, p.confidenceThreshold - 5) }))}
                  >
                    <Ionicons name="remove" size={16} color={palette.INK} />
                  </TouchableOpacity>
                  <Text style={styles.stepperValue}>{settings.confidenceThreshold}%</Text>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => setSettings((p) => ({ ...p, confidenceThreshold: Math.min(100, p.confidenceThreshold + 5) }))}
                  >
                    <Ionicons name="add" size={16} color={palette.INK} />
                  </TouchableOpacity>
                </View>
                <Text style={styles.settingsHint}>
                  Scans below this score are flagged for manual review.
                </Text>
              </View>

              <View style={styles.sectionHeadRow}>
                <Ionicons name="color-palette-outline" size={14} color={palette.MUTED} />
                <Text style={styles.sectionLabel}>Appearance</Text>
              </View>
              <View style={styles.settingsCard}>
                <View style={styles.switchRow}>
                  <Text style={styles.settingsLabel}>Dark mode</Text>
                  <Switch
                    value={settings.darkMode}
                    onValueChange={(v) => setSettings((p) => ({ ...p, darkMode: v }))}
                    trackColor={{ false: '#ccc', true: palette.PINE }}
                    thumbColor="#fff"
                  />
                </View>
                <View style={[styles.switchRow, { marginTop: 12 }]}>
                  <Text style={styles.settingsLabel}>Hindi labels</Text>
                  <Switch
                    value={settings.language === 'hi'}
                    onValueChange={(v) => setSettings((p) => ({ ...p, language: v ? 'hi' : 'en' }))}
                    trackColor={{ false: '#ccc', true: palette.PINE }}
                    thumbColor="#fff"
                  />
                </View>
              </View>
              <View style={{ height: 8 }} />
            </>
          )}

          <Text style={styles.footerTag}>Annapurna AI · IIT (BHU) Varanasi</Text>
          <View style={{ height: 16 }} />
        </ScrollView>
      </SafeAreaView>

      {/* ---------------- Result detail modal ---------------- */}
      <SheetModal visible={resultModalOpen} onClose={() => setResultModalOpen(false)} styles={styles}>
        {result && (
          <>
            <View style={styles.sheetHeaderRow}>
              <View style={[styles.sheetIconWrap, { backgroundColor: topColor.bg }]}>
                <Ionicons name="ribbon" size={18} color={topColor.fg} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetTitle}>{result[0].name}</Text>
                <Text style={styles.sheetSubtitle}>Full confidence breakdown</Text>
              </View>
              <View style={[styles.gradeBadge, { backgroundColor: topColor.bg }]}>
                <Text style={[styles.gradeBadgeText, { color: topColor.fg }]}>
                  {confidenceGrade(result[0].pct)}
                </Text>
              </View>
            </View>
            <View style={styles.sheetDivider} />
            {result.map((r, i) => (
              <ConfidenceBar key={r.name} name={r.name} pct={r.pct} isTop={i === 0} rank={i} styles={styles} />
            ))}
            {scanId && <Text style={styles.sheetFootnote}>Scan ID · {scanId}</Text>}
          </>
        )}
      </SheetModal>

      {/* ---------------- History detail modal ---------------- */}
      <SheetModal visible={!!selectedHistory} onClose={() => setSelectedHistory(null)} styles={styles}>
        {selectedHistory && (
          <>
            <View style={styles.sheetHeaderRow}>
              <View style={styles.sheetIconWrap}>
                <Ionicons name="time" size={18} color={palette.PINE} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetTitle}>{selectedHistory.name}</Text>
                <Text style={styles.sheetSubtitle}>
                  Scanned {selectedHistory.date ? `on ${selectedHistory.date} ` : ''}at {selectedHistory.time}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedHistory(null)}>
                <Ionicons name="close-circle" size={22} color={palette.MUTED} />
              </TouchableOpacity>
            </View>
            <View style={styles.sheetDivider} />
            {(selectedHistory.full || []).map((r, i) => (
              <ConfidenceBar key={r.name} name={r.name} pct={r.pct} isTop={i === 0} rank={i} styles={styles} />
            ))}
          </>
        )}
      </SheetModal>
    </View>
  );
}

// ---------- Palette: paddy-field lab theme (light + dark variants) ----------
function buildPalette(dark) {
  if (!dark) {
    return {
      INK: '#141f19', INK_SECONDARY: '#42513f', MUTED: '#8a9186',
      PAPER: '#f3f5ec', PAPER_SOFT: '#dfe6d5', SURFACE: '#ffffff', BORDER: '#e1e6d6',
      PINE: '#1f6e4d', PINE_BG: '#e0f0e5', GOLD: '#a3781f', GOLD_BG: '#f5ecd6',
      RUST: '#b5573f', RUST_BG: '#f4e2dd', ACCENT: '#2f8f68',
    };
  }
  return {
    INK: '#eef1ea', INK_SECONDARY: '#c3ccbe', MUTED: '#8b9587',
    PAPER: '#10160f', PAPER_SOFT: '#1c2419', SURFACE: '#1a2118', BORDER: '#2a3325',
    PINE: '#3fa375', PINE_BG: '#173424', GOLD: '#d1a94a', GOLD_BG: '#332a13',
    RUST: '#e0755d', RUST_BG: '#3a1f19', ACCENT: '#4bbf8c',
  };
}

const cardShadow = {
  shadowColor: '#0b1610',
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.08,
  shadowRadius: 12,
  elevation: 3,
};

function buildStyles(p) {
  return StyleSheet.create({
    pageBackdrop: {
      flex: 1,
      minHeight: '100%',
      backgroundColor: '#0a110d',
      alignItems: 'center',
      ...(Platform.OS === 'web' ? { paddingVertical: 24 } : {}),
    },
    phoneFrame: {
      flex: 1,
      width: PHONE_WIDTH,
      backgroundColor: p.PAPER,
      ...(Platform.OS === 'web'
        ? {
            maxWidth: 430,
            minHeight: 860,
            borderRadius: 36,
            overflow: 'hidden',
            borderWidth: 8,
            borderColor: '#0a110d',
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 20 },
            shadowOpacity: 0.4,
            shadowRadius: 40,
          }
        : {}),
    },

    container: { padding: 16, paddingBottom: 24 },

    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingTop: 14,
      paddingBottom: 10,
    },
    headerLeft: { flexDirection: 'row', alignItems: 'center' },
    headerRight: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    brandMark: {
      width: 34, height: 34, borderRadius: 10, backgroundColor: p.PINE,
      alignItems: 'center', justifyContent: 'center', marginRight: 9, ...cardShadow,
    },
    eyebrow: { fontSize: 10.5, color: p.MUTED },
    title: { fontSize: 16.5, fontWeight: '800', color: p.INK, letterSpacing: 0.2 },
    langToggle: {
      width: 28, height: 28, borderRadius: 9, backgroundColor: p.SURFACE, borderWidth: 1,
      borderColor: p.BORDER, alignItems: 'center', justifyContent: 'center',
    },
    langToggleText: { fontSize: 10.5, fontWeight: '800', color: p.INK },
    statusPill: {
      flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: p.PINE_BG,
      paddingHorizontal: 9, paddingVertical: 5, borderRadius: 100,
    },
    statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: p.PINE },
    statusText: { fontSize: 10.5, color: p.PINE, fontWeight: '700' },

    tabBarScroll: { flexGrow: 0, marginBottom: 4 },
    tabBar: {
      flexDirection: 'row', marginHorizontal: 16, backgroundColor: p.SURFACE,
      borderRadius: 12, padding: 4, borderWidth: 1, borderColor: p.BORDER, gap: 2,
    },
    tabItem: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
      paddingVertical: 8, paddingHorizontal: 10, borderRadius: 9,
    },
    tabItemActive: { backgroundColor: p.PINE },
    tabLabel: { fontSize: 11.5, fontWeight: '700', color: p.MUTED },
    tabLabelActive: { color: '#fff' },
    tabCountDot: {
      backgroundColor: 'rgba(255,255,255,0.25)', borderRadius: 100, paddingHorizontal: 5,
      minWidth: 16, alignItems: 'center',
    },
    tabCountText: { fontSize: 9, fontWeight: '800', color: '#fff' },

    instituteBanner: { backgroundColor: p.INK, borderRadius: 16, padding: 15, marginBottom: 16, overflow: 'hidden', ...cardShadow },
    instituteTopRow: { flexDirection: 'row', alignItems: 'flex-start' },
    modelChip: {
      flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.08)',
      paddingHorizontal: 8, paddingVertical: 4, borderRadius: 100, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)',
    },
    modelChipText: { fontSize: 9, color: p.PAPER_SOFT, fontWeight: '700' },
    instituteTitle: { fontSize: 15, fontWeight: '800', color: '#fff', letterSpacing: 0.3 },
    instituteSub: { fontSize: 10.5, color: '#a9d9c1', marginTop: 1 },
    instituteDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.12)', marginVertical: 9 },
    instituteLine: { fontSize: 10, color: '#c7ceca', lineHeight: 15 },

    pipelineRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 18, paddingHorizontal: 2 },
    pipelineItem: { flex: 1, flexDirection: 'row', alignItems: 'center' },
    pipelineNode: { flex: 1, alignItems: 'center', gap: 5 },
    pipelineCircle: {
      width: 26, height: 26, borderRadius: 13, backgroundColor: p.SURFACE, borderWidth: 1.5,
      borderColor: p.BORDER, alignItems: 'center', justifyContent: 'center',
    },
    pipelineCircleActive: { backgroundColor: p.ACCENT, borderColor: p.ACCENT },
    pipelineCircleDone: { backgroundColor: p.PINE, borderColor: p.PINE },
    pipelineStepText: { fontSize: 8.5, color: p.MUTED, fontWeight: '700' },
    pipelineStepTextActive: { color: p.PINE },
    pipelineConnector: { flex: 0.4, height: 1.5, backgroundColor: p.BORDER, marginTop: -16 },
    pipelineConnectorDone: { backgroundColor: p.PINE },

    testBtn: {
      flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, backgroundColor: p.SURFACE,
      borderWidth: 1, borderColor: p.BORDER, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 9, marginBottom: 9,
    },
    testBtnText: { fontSize: 11.5, color: p.INK, fontWeight: '700' },
    errorBox: { borderRadius: 10, padding: 10, marginBottom: 9 },
    errorText: { fontSize: 11, lineHeight: 15.5 },

    sectionHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, marginBottom: 9 },
    sectionLabel: {
      fontSize: 11, color: p.MUTED, textTransform: 'uppercase', letterSpacing: 0.5, fontWeight: '700', flex: 1,
    },
    scanIdTag: {
      fontSize: 9.5, color: p.ACCENT, fontWeight: '800', backgroundColor: p.PINE_BG,
      paddingHorizontal: 7, paddingVertical: 2, borderRadius: 100, overflow: 'hidden',
    },

    captureRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
    captureBtn: {
      flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
      backgroundColor: p.SURFACE, borderWidth: 1, borderColor: p.BORDER, borderRadius: 10, paddingVertical: 9,
    },
    captureBtnText: { fontSize: 11.5, color: p.INK, fontWeight: '700' },

    dropzone: {
      width: '100%', borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: p.BORDER,
      overflow: 'hidden', backgroundColor: '#0f1a14', alignItems: 'center', justifyContent: 'center',
    },
    dzImage: { width: '100%', height: '100%' },
    scanLine: {
      position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: p.ACCENT,
      shadowColor: p.ACCENT, shadowOpacity: 0.9, shadowRadius: 6,
    },
    dzChangeBadge: {
      position: 'absolute', right: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 4,
      backgroundColor: 'rgba(18,32,26,0.85)', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 100,
    },
    dzChangeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
    dzEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 5 },
    dzIconWrap: {
      width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(47,143,104,0.15)',
      alignItems: 'center', justifyContent: 'center', marginBottom: 1,
    },
    dzEmptyText: { fontSize: 12.5, color: '#e8ede9', fontWeight: '700' },
    dzEmptySub: { fontSize: 10.5, color: '#7f8b83' },

    batchWrap: { borderRadius: 16, borderWidth: 1, borderColor: p.BORDER, backgroundColor: p.SURFACE, padding: 10 },
    batchProgressRow: { marginBottom: 8 },
    batchItem: {
      flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: p.BORDER,
    },
    batchThumb: { width: 36, height: 36, borderRadius: 8 },
    batchItemTitle: { fontSize: 11.5, fontWeight: '700', color: p.INK },
    batchItemSub: { fontSize: 10, color: p.MUTED, marginTop: 1 },

    actionsRow: { flexDirection: 'row', gap: 9, marginTop: 11, marginBottom: 4 },
    btn: { flex: 1, flexDirection: 'row', paddingVertical: 12, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    btnPrimary: { backgroundColor: p.PINE, ...cardShadow },
    btnPrimaryText: { color: '#fff', fontWeight: '800', fontSize: 13 },
    btnGhost: { backgroundColor: p.SURFACE, borderWidth: 1, borderColor: p.BORDER },
    btnGhostText: { color: p.INK, fontWeight: '800', fontSize: 13 },
    btnDisabled: { opacity: 0.45 },

    lowConfBanner: {
      flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: p.RUST_BG,
      borderRadius: 10, padding: 9, marginBottom: 9,
    },
    lowConfText: { fontSize: 10.5, color: p.RUST, flex: 1, lineHeight: 14.5 },

    celebrateBanner: {
      flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: p.PINE_BG,
      borderRadius: 10, padding: 8, marginBottom: 9, alignSelf: 'flex-start', paddingHorizontal: 12,
    },
    celebrateText: { fontSize: 10.5, color: p.PINE, fontWeight: '800' },

    resultEmpty: {
      height: 120, borderRadius: 16, backgroundColor: p.SURFACE, borderWidth: 1, borderColor: p.BORDER,
      alignItems: 'center', justifyContent: 'center', gap: 6,
    },
    resultEmptyText: { fontSize: 11.5, color: p.MUTED },
    resultCard: { backgroundColor: p.SURFACE, borderRadius: 16, padding: 15, paddingLeft: 18, overflow: 'hidden', ...cardShadow },
    resultAccent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
    resultTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 11 },
    resultIconWrap: {
      width: 34, height: 34, borderRadius: 10, backgroundColor: p.PAPER, alignItems: 'center', justifyContent: 'center', marginRight: 10,
    },
    resultClass: { fontSize: 16, fontWeight: '800', color: p.INK },
    resultSub: { fontSize: 10.5, color: p.MUTED, marginTop: 2 },
    confPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 100 },
    confPillText: { fontSize: 12, fontWeight: '800' },
    divider: { height: 1, backgroundColor: p.BORDER, marginBottom: 11 },
    expandHint: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, marginTop: 6,
      paddingTop: 9, borderTopWidth: 1, borderTopColor: p.BORDER,
    },
    expandHintText: { fontSize: 10.5, color: p.ACCENT, fontWeight: '700' },

    barRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 8 },
    barRank: { width: 12, fontSize: 9.5, color: p.MUTED, fontWeight: '700' },
    barName: { width: 86, fontSize: 10.5, color: p.INK_SECONDARY },
    barNameTop: { color: p.INK, fontWeight: '800' },
    barTrack: { flex: 1, height: 7, borderRadius: 100, backgroundColor: p.BORDER, overflow: 'hidden' },
    barFill: { height: '100%', borderRadius: 100 },
    barFillTop: { backgroundColor: p.PINE },
    barFillOther: { backgroundColor: p.GOLD },
    barPct: { width: 40, fontSize: 10.5, color: p.MUTED, textAlign: 'right', fontVariant: ['tabular-nums'] },

    distRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 9 },
    distName: { width: 100, fontSize: 10.5, color: p.INK_SECONDARY },
    distTrack: { flex: 1, height: 10, borderRadius: 100, backgroundColor: p.BORDER, overflow: 'hidden' },
    distFill: { height: '100%', borderRadius: 100 },
    distValue: { width: 24, fontSize: 10.5, color: p.MUTED, textAlign: 'right', fontWeight: '700' },

    statCardsRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
    statCard: {
      flex: 1, backgroundColor: p.SURFACE, borderRadius: 14, borderWidth: 1, borderColor: p.BORDER,
      padding: 11, alignItems: 'flex-start', gap: 4,
    },
    statValue: { fontSize: 17, fontWeight: '800', color: p.INK },
    statLabel: { fontSize: 9.5, color: p.MUTED, fontWeight: '600' },

    bestWorstRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
    topVarietyCard: {
      flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: p.GOLD_BG,
      borderRadius: 12, padding: 11,
    },
    topVarietyText: { fontSize: 10.5, color: p.INK_SECONDARY, flex: 1, lineHeight: 14 },

    weeklyCard: {
      flexDirection: 'row', justifyContent: 'space-between', backgroundColor: p.SURFACE, borderRadius: 16,
      borderWidth: 1, borderColor: p.BORDER, padding: 14, marginBottom: 14,
    },
    miniBarCol: { alignItems: 'center', gap: 4, width: 30 },
    miniBarValue: { fontSize: 9, color: p.MUTED, fontWeight: '700', height: 12 },
    miniBarTrack: { width: 14, height: 50, justifyContent: 'flex-end', backgroundColor: p.BORDER, borderRadius: 7, overflow: 'hidden' },
    miniBarFill: { width: '100%', backgroundColor: p.ACCENT, borderRadius: 7 },
    miniBarFillToday: { backgroundColor: p.PINE },
    miniBarLabel: { fontSize: 9, color: p.MUTED, fontWeight: '600' },
    miniBarLabelToday: { color: p.PINE, fontWeight: '800' },

    distCard: { backgroundColor: p.SURFACE, borderRadius: 16, borderWidth: 1, borderColor: p.BORDER, padding: 14, marginBottom: 14 },

    searchWrap: {
      flexDirection: 'row', alignItems: 'center', backgroundColor: p.SURFACE, borderWidth: 1,
      borderColor: p.BORDER, borderRadius: 11, marginBottom: 9,
    },
    searchBox: { flex: 1, paddingHorizontal: 8, paddingVertical: 10, fontSize: 12.5, color: p.INK },
    progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 11 },
    progressTrack: { flex: 1, height: 6, borderRadius: 100, backgroundColor: p.BORDER, overflow: 'hidden' },
    progressFill: { height: '100%', backgroundColor: p.PINE, borderRadius: 100 },
    progressLabel: { fontSize: 10.5, color: p.MUTED, fontWeight: '700' },

    classTable: { borderWidth: 1, borderColor: p.BORDER, borderRadius: 16, backgroundColor: p.SURFACE, overflow: 'hidden' },
    classRow: { borderBottomWidth: 1, borderBottomColor: p.BORDER },
    classRowAlt: { backgroundColor: p.PAPER_SOFT },
    classRowHeader: {
      flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 11, gap: 8,
    },
    classExpandBody: { paddingHorizontal: 11, paddingBottom: 12, paddingTop: 2 },
    classExpandNote: { fontSize: 11, color: p.INK_SECONDARY, lineHeight: 16, marginBottom: 10 },
    classExpandStatsRow: { flexDirection: 'row', gap: 8 },
    classExpandStat: { flex: 1, backgroundColor: p.PAPER, borderRadius: 10, padding: 9, borderWidth: 1, borderColor: p.BORDER },
    classExpandStatLabel: { fontSize: 8.5, color: p.MUTED, fontWeight: '700', textTransform: 'uppercase' },
    classExpandStatValue: { fontSize: 12.5, color: p.INK, fontWeight: '800', marginTop: 2 },
    classIdx: { width: 18, fontSize: 10.5, color: p.MUTED, fontVariant: ['tabular-nums'] },
    className: { fontSize: 12.5, color: p.INK, fontWeight: '600' },
    classType: { fontSize: 9.5, color: p.MUTED, marginTop: 1 },
    classCount: { width: 46, fontSize: 10.5, color: p.MUTED, textAlign: 'right' },
    badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 100, marginLeft: 5 },
    badgeCompleted: { backgroundColor: p.PINE_BG },
    badgePending: { backgroundColor: p.GOLD_BG },
    badgeText: { fontSize: 9.5, fontWeight: '800' },
    badgeTextCompleted: { color: p.PINE },
    badgeTextPending: { color: p.GOLD },

    filterChip: {
      paddingHorizontal: 12, paddingVertical: 6, borderRadius: 100, backgroundColor: p.SURFACE,
      borderWidth: 1, borderColor: p.BORDER, marginRight: 7, maxWidth: 140,
    },
    filterChipActive: { backgroundColor: p.PINE, borderColor: p.PINE },
    filterChipText: { fontSize: 10.5, color: p.INK_SECONDARY, fontWeight: '700' },
    filterChipTextActive: { color: '#fff' },

    historyActionsRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
    historyActionBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: p.SURFACE, borderWidth: 1,
      borderColor: p.BORDER, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 7,
    },
    historyActionText: { fontSize: 10.5, fontWeight: '700', color: p.INK },

    historyEmpty: { fontSize: 11.5, color: p.MUTED, textAlign: 'center', paddingVertical: 13 },

    dayGroup: { marginBottom: 12 },
    dayGroupHeader: {
      flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: p.PAPER_SOFT,
      borderRadius: 10, paddingHorizontal: 11, paddingVertical: 8, marginBottom: 7,
    },
    dayGroupTitle: { fontSize: 11.5, fontWeight: '800', color: p.INK, flex: 1 },
    dayGroupCountPill: { backgroundColor: p.SURFACE, borderRadius: 100, paddingHorizontal: 7, paddingVertical: 2 },
    dayGroupCountText: { fontSize: 10, fontWeight: '800', color: p.INK_SECONDARY },

    historyRow: {
      flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 9, paddingHorizontal: 11,
      backgroundColor: p.SURFACE, borderRadius: 12, borderWidth: 1, borderColor: p.BORDER, marginBottom: 7,
    },
    historySwatch: { width: 28, height: 28, borderRadius: 8, backgroundColor: p.PINE_BG, alignItems: 'center', justifyContent: 'center' },
    historyName: { fontSize: 12, color: p.INK, fontWeight: '600' },
    historyTime: { fontSize: 9.5, color: p.MUTED, marginTop: 1 },
    historyPctPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 100 },
    historyPct: { fontSize: 11, fontWeight: '800' },

    aboutRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 10 },
    aboutRowText: { fontSize: 12, color: p.INK, fontWeight: '600', flex: 1 },

    presetRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
    presetBtn: {
      flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
      backgroundColor: p.SURFACE, borderWidth: 1, borderColor: p.BORDER, borderRadius: 10, paddingVertical: 9,
    },
    presetBtnText: { fontSize: 11, color: p.INK, fontWeight: '700' },

    settingsCard: {
      backgroundColor: p.SURFACE, borderRadius: 14, borderWidth: 1, borderColor: p.BORDER, padding: 13, marginBottom: 14,
    },
    settingsLabel: { fontSize: 11.5, fontWeight: '700', color: p.INK, marginBottom: 8 },
    settingsInput: {
      borderWidth: 1, borderColor: p.BORDER, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 9,
      fontSize: 12, color: p.INK, marginBottom: 10, backgroundColor: p.PAPER,
    },
    settingsSaveBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: p.PINE,
      borderRadius: 10, paddingVertical: 10,
    },
    settingsSaveText: { color: '#fff', fontWeight: '800', fontSize: 12.5 },
    settingsHint: { fontSize: 10, color: p.MUTED, marginTop: 8, lineHeight: 14 },
    stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    stepperBtn: {
      width: 32, height: 32, borderRadius: 9, backgroundColor: p.PAPER, borderWidth: 1, borderColor: p.BORDER,
      alignItems: 'center', justifyContent: 'center',
    },
    stepperValue: { fontSize: 15, fontWeight: '800', color: p.INK, minWidth: 46, textAlign: 'center' },
    switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },

    footerTag: { fontSize: 9.5, color: p.MUTED, textAlign: 'center', marginTop: 8 },

    sheetBackdrop: { flex: 1, backgroundColor: 'rgba(10,17,13,0.55)', justifyContent: 'flex-end', alignItems: 'center' },
    sheet: {
      width: '100%', maxWidth: PHONE_WIDTH, backgroundColor: p.SURFACE, borderTopLeftRadius: 22,
      borderTopRightRadius: 22, padding: 18, paddingBottom: 28,
    },
    sheetHandle: { width: 36, height: 4, borderRadius: 100, backgroundColor: p.BORDER, alignSelf: 'center', marginBottom: 14 },
    sheetHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    sheetIconWrap: { width: 38, height: 38, borderRadius: 11, backgroundColor: p.PINE_BG, alignItems: 'center', justifyContent: 'center' },
    sheetTitle: { fontSize: 16, fontWeight: '800', color: p.INK },
    sheetSubtitle: { fontSize: 11, color: p.MUTED, marginTop: 1 },
    sheetDivider: { height: 1, backgroundColor: p.BORDER, marginVertical: 14 },
    gradeBadge: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    gradeBadgeText: { fontSize: 14, fontWeight: '800' },
    sheetFootnote: { fontSize: 10, color: p.MUTED, textAlign: 'center', marginTop: 10 },
  });
}