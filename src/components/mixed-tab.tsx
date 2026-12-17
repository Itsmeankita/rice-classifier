// @ts-nocheck
// Mixed tab for Annapurna AI.
// Upload a full flatbed scan of mixed rice -> server segments every kernel,
// classifies each one, and this screen shows the variety-wise breakdown.
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Image,
    Platform,
    ScrollView,
    Share,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';

const HISTORY_KEY = '@annapurna/mixed_history';
const POLL_MS = 1500;
const MIN_LONG_SIDE = 2500;

const VARIETY_COLORS = [
  '#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#0aa5a5', '#f032e6',
  '#9a6324', '#808000', '#000075', '#e8b800', '#469990', '#800000', '#7a7a7a',
  '#2e8b57', '#d2691e', '#6a5acd', '#c71585', '#1e90ff',
];
const colorFor = (idx) => VARIETY_COLORS[idx % VARIETY_COLORS.length];
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- networking ----------
function baseUrlFrom(serverUrl) {
  return String(serverUrl || '').replace(/\/predict\/?$/, '').replace(/\/$/, '');
}

async function timedFetch(url, options = {}, ms = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Same idea as smartFetch in index.tsx: on web, fall back to localhost:8000.
async function apiFetch(base, path, options, ms) {
  try {
    return await timedFetch(base + path, options, ms);
  } catch (err) {
    if (Platform.OS === 'web' && !/localhost|127\.0\.0\.1/.test(base)) {
      return await timedFetch('http://localhost:8000' + path, options, ms);
    }
    throw err;
  }
}

async function startMixedJob(base, asset) {
  const formData = new FormData();
  if (Platform.OS === 'web') {
    const blob = await (await fetch(asset.uri)).blob();
    formData.append(
      'file',
      new File([blob], 'scan.jpg', { type: blob.type || asset.mimeType || 'image/jpeg' })
    );
  } else {
    formData.append('file', { uri: asset.uri, name: 'scan.jpg', type: asset.mimeType || 'image/jpeg' });
  }
  const res = await apiFetch(base, '/predict_mixed', { method: 'POST', body: formData }, 300000);
  if (!res.ok) throw new Error(`Server error: ${res.status}`);
  const data = await res.json();
  return data.job_id;
}

// ---------- report text ----------
function buildReport(entry) {
  const lines = entry.rows.map(
    (r, i) => `${String(i + 1).padStart(2, ' ')}. ${r.name}: ${r.count} kernels (${r.pct.toFixed(1)}%)`
  );
  let text =
    `Annapurna AI - Mixed Scan Report\n` +
    `IIT (BHU), Varanasi\n` +
    `${entry.date} ${entry.time}\n\n` +
    `Kernels classified: ${entry.total}\n` +
    `Min confidence filter: ${entry.minConf}% (${entry.excluded} uncertain kernels excluded)\n`;
  if (entry.purity != null) {
    text += `Expected varieties: ${entry.expected.join(', ')}\n` + `Purity: ${entry.purity.toFixed(1)}%\n`;
  }
  text += `\nVariety breakdown:\n${lines.join('\n')}\n`;
  return text;
}

export default function MixedTab({ palette, serverUrl, classNames = [], defaultThreshold = 60 }) {
  const styles = useMemo(() => buildStyles(palette), [palette]);
  const base = baseUrlFrom(serverUrl);

  const [section, setSection] = useState('scan'); // 'scan' | 'history'
  const [asset, setAsset] = useState(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [minConf, setMinConf] = useState(defaultThreshold);
  const [selected, setSelected] = useState(null);
  const [showBoxes, setShowBoxes] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [expected, setExpected] = useState([]);
  const [history, setHistory] = useState([]);
  const [imgW, setImgW] = useState(300);

  const cancelRef = useRef(false);
  const startRef = useRef(0);
  const savedForResult = useRef(null);

  // ---------- history persistence ----------
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(HISTORY_KEY);
        if (raw) setHistory(JSON.parse(raw));
      } catch (e) {
        // ignore corrupted storage
      }
    })();
    return () => {
      cancelRef.current = true;
    };
  }, []);

  const persistHistory = useCallback((next) => {
    setHistory(next);
    AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  // ---------- elapsed timer ----------
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => setElapsed(Math.round((Date.now() - startRef.current) / 1000)), 1000);
    return () => clearInterval(id);
  }, [running]);

  // ---------- picking ----------
  const pick = useCallback(async (fromCamera) => {
    const permission = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission needed', 'Please allow access so a scan can be selected.');
      return;
    }
    const launch = fromCamera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
    // quality 1 = do not re-compress; the pipeline needs the full resolution scan.
    const picked = await launch({ mediaTypes: ['images'], quality: 1 });
    if (picked.canceled) return;
    setAsset(picked.assets[0]);
    setResult(null);
    setSelected(null);
    setError(null);
    setProgress(null);
  }, []);

  const clearAll = useCallback(() => {
    cancelRef.current = true;
    setAsset(null);
    setResult(null);
    setSelected(null);
    setError(null);
    setProgress(null);
    setRunning(false);
  }, []);

  // ---------- derived summary (recomputed when the confidence filter changes) ----------
  const summary = useMemo(() => {
    if (!result) return null;
    const classes = result.classes;
    const accepted = result.kernels.filter((k) => k.p >= minConf);
    const counts = new Array(classes.length).fill(0);
    const confSum = new Array(classes.length).fill(0);
    accepted.forEach((k) => {
      counts[k.c] += 1;
      confSum[k.c] += k.p;
    });
    const total = accepted.length;
    const expectedSet = new Set(expected.map(norm));
    let rows = classes
      .map((name, idx) => ({
        idx,
        name,
        count: counts[idx],
        pct: total ? (100 * counts[idx]) / total : 0,
        avg: counts[idx] ? confSum[idx] / counts[idx] : 0,
        isExpected: expectedSet.has(norm(name)),
      }))
      .filter((r) => r.count > 0 || r.isExpected)
      .sort((a, b) => b.count - a.count);
    const expectedCount = rows.filter((r) => r.isExpected).reduce((s, r) => s + r.count, 0);
    const purity = expected.length && total ? (100 * expectedCount) / total : null;
    const meanConf = total ? accepted.reduce((s, k) => s + k.p, 0) / total : 0;
    return {
      rows,
      total,
      excluded: result.kernels.length - total,
      purity,
      meanConf,
      found: rows.filter((r) => r.count > 0).length,
      idealPct: expected.length ? 100 / expected.length : null,
    };
  }, [result, minConf, expected]);

  const entryFromSummary = useCallback(
    (sum) => ({
      id: Date.now(),
      date: new Date().toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' }),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      total: sum.total,
      excluded: sum.excluded,
      minConf,
      expected,
      purity: sum.purity,
      rows: sum.rows.filter((r) => r.count > 0).map((r) => ({ name: r.name, count: r.count, pct: r.pct })),
    }),
    [minConf, expected]
  );

  // Save to history once per result.
  useEffect(() => {
    if (!result || !summary || savedForResult.current === result) return;
    savedForResult.current = result;
    persistHistory([entryFromSummary(summary), ...history].slice(0, 25));
  }, [result, summary]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- run ----------
  const doRun = useCallback(async () => {
    if (!asset || running) return;
    cancelRef.current = false;
    setRunning(true);
    setError(null);
    setResult(null);
    setSelected(null);
    setZoom(1);
    setProgress({ stage: 'Uploading scan', done: 0, total: 0 });
    startRef.current = Date.now();
    setElapsed(0);
    try {
      const jobId = await startMixedJob(base, asset);
      let failures = 0;
      while (!cancelRef.current) {
        await sleep(POLL_MS);
        let s;
        try {
          const r = await apiFetch(base, `/predict_mixed/${jobId}`, {}, 20000);
          if (r.status === 404) throw new Error('RESTARTED');
          if (!r.ok) throw new Error(`Server error: ${r.status}`);
          s = await r.json();
          failures = 0;
        } catch (e) {
          if (e.message === 'RESTARTED') throw new Error('The server was restarted during the scan. Please run it again.');
          failures += 1;
          if (failures >= 6) throw e;
          continue;
        }
        setProgress({ stage: s.stage, done: s.done, total: s.total });
        if (s.state === 'error') throw new Error(s.error || 'Processing failed');
        if (s.state === 'done') {
          setResult(s.result);
          break;
        }
      }
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setRunning(false);
    }
  }, [asset, running, base]);

  const runScan = doRun;

  const cancelRun = useCallback(() => {
    cancelRef.current = true;
    setRunning(false);
    setProgress(null);
  }, []);

  // ---------- sharing ----------
  const shareCurrent = useCallback(async () => {
    if (!summary) return;
    try {
      await Share.share({ message: buildReport(entryFromSummary(summary)), title: 'Annapurna mixed scan report' });
    } catch (e) {
      Alert.alert('Share failed', e.message || String(e));
    }
  }, [summary, entryFromSummary]);

  const shareEntry = useCallback(async (entry) => {
    try {
      await Share.share({ message: buildReport(entry), title: 'Annapurna mixed scan report' });
    } catch (e) {
      Alert.alert('Share failed', e.message || String(e));
    }
  }, []);

  const clearHistory = useCallback(() => {
    Alert.alert('Clear mixed scan history', 'Remove all saved mixed scan reports from this device?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => persistHistory([]) },
    ]);
  }, [persistHistory]);

  const toggleExpected = (name) =>
    setExpected((prev) => (prev.some((n) => norm(n) === norm(name)) ? prev.filter((n) => norm(n) !== norm(name)) : [...prev, name]));

  // ---------- overlay boxes ----------
  const boxW = imgW * zoom;
  const boxH = result ? boxW / (result.aspect || 0.73) : 0;
  const shownBoxes = useMemo(() => {
    if (!result || !showBoxes) return [];
    if (selected != null) return result.kernels.filter((k) => k.c === selected && k.p >= minConf);
    return result.kernels;
  }, [result, showBoxes, selected, minConf]);

  const chipNames = result ? result.classes : classNames;
  const maxPct = summary && summary.rows.length ? Math.max(...summary.rows.map((r) => r.pct), 1) : 1;
  const progressPct = progress && progress.total ? Math.min(100, (100 * progress.done) / progress.total) : 0;

  // ======================================================================
  return (
    <View>
      {/* Banner */}
      <View style={styles.banner}>
        <View style={styles.bannerIcon}>
          <Ionicons name="layers-outline" size={20} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.bannerTitle}>Mixed rice analysis</Text>
          <Text style={styles.bannerSub}>
            Upload a full scan. Every kernel is segmented, oriented and classified, then summarised variety by variety.
          </Text>
        </View>
      </View>

      {/* Section switch */}
      <View style={styles.segment}>
        {[
          { key: 'scan', label: 'New scan' },
          { key: 'history', label: `History (${history.length})` },
        ].map((s) => (
          <TouchableOpacity
            key={s.key}
            style={[styles.segmentItem, section === s.key && styles.segmentItemActive]}
            onPress={() => setSection(s.key)}
            activeOpacity={0.85}
          >
            <Text style={[styles.segmentText, section === s.key && styles.segmentTextActive]}>{s.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {section === 'scan' && (
        <>
          {/* Capture */}
          <View style={styles.row}>
            <TouchableOpacity style={styles.captureBtn} onPress={() => pick(false)} activeOpacity={0.85} disabled={running}>
              <Ionicons name="images-outline" size={15} color={palette.INK} />
              <Text style={styles.captureText}>Gallery</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.captureBtn} onPress={() => pick(true)} activeOpacity={0.85} disabled={running}>
              <Ionicons name="camera-outline" size={15} color={palette.INK} />
              <Text style={styles.captureText}>Camera</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.dropzone} onPress={() => pick(false)} activeOpacity={0.85} disabled={running}>
            {asset ? (
              <Image source={{ uri: asset.uri }} style={styles.dzImage} resizeMode="contain" />
            ) : (
              <View style={{ alignItems: 'center', padding: 14 }}>
                <Ionicons name="cloud-upload-outline" size={26} color={palette.ACCENT} />
                <Text style={styles.dzText}>Tap to choose a mixed rice scan</Text>
                <Text style={styles.dzSub}>Original flatbed scan, long side 2500px or more</Text>
              </View>
            )}
          </TouchableOpacity>
          {asset && asset.width ? (
            <Text style={styles.metaLine}>
              {asset.width} x {asset.height} px
              {Math.max(asset.width, asset.height) < MIN_LONG_SIDE ? '  (low resolution)' : ''}
            </Text>
          ) : null}

          {/* Expected mix */}
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <Ionicons name="checkmark-done-outline" size={14} color={palette.MUTED} />
              <Text style={styles.cardLabel}>Expected varieties (optional)</Text>
              {expected.length > 0 && (
                <TouchableOpacity onPress={() => setExpected([])}>
                  <Text style={styles.linkText}>Reset</Text>
                </TouchableOpacity>
              )}
            </View>
            <Text style={styles.hint}>
              Select the varieties you mixed. The report then shows purity and how far each variety is from an equal share.
            </Text>
            <View style={styles.chipWrap}>
              {chipNames.map((name) => {
                const on = expected.some((n) => norm(n) === norm(name));
                return (
                  <TouchableOpacity
                    key={name}
                    style={[styles.chip, on && styles.chipOn]}
                    onPress={() => toggleExpected(name)}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{name}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Actions */}
          <View style={styles.row}>
            <TouchableOpacity
              style={[styles.btn, styles.btnPrimary, (!asset || running) && styles.btnDisabled]}
              onPress={runScan}
              disabled={!asset || running}
              activeOpacity={0.85}
            >
              {running ? (
                <>
                  <ActivityIndicator size="small" color="#fff" style={{ marginRight: 7 }} />
                  <Text style={styles.btnPrimaryText}>Analysing</Text>
                </>
              ) : (
                <>
                  <Ionicons name="flash" size={15} color="#fff" style={{ marginRight: 6 }} />
                  <Text style={styles.btnPrimaryText}>Analyse scan</Text>
                </>
              )}
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={clearAll} activeOpacity={0.85}>
              <Ionicons name="refresh-outline" size={15} color={palette.INK} style={{ marginRight: 6 }} />
              <Text style={styles.btnGhostText}>Clear</Text>
            </TouchableOpacity>
          </View>

          {/* Progress */}
          {running && progress && (
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <Ionicons name="hardware-chip-outline" size={14} color={palette.MUTED} />
                <Text style={styles.cardLabel}>{progress.stage}</Text>
                <Text style={styles.metaInline}>{elapsed}s</Text>
              </View>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${progressPct}%` }]} />
              </View>
              <View style={styles.progressFoot}>
                <Text style={styles.hint}>
                  {progress.total ? `${progress.done} / ${progress.total} kernels` : 'Please keep the app open'}
                </Text>
                <TouchableOpacity onPress={cancelRun}>
                  <Text style={styles.linkText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {error ? (
            <View style={[styles.card, { backgroundColor: palette.RUST_BG }]}>
              <Text style={{ color: palette.RUST, fontSize: 11.5, lineHeight: 16 }}>{error}</Text>
            </View>
          ) : null}

          {/* Results */}
          {result && summary && (
            <>
              {summary.rows.length > 0 && summary.rows[0].count > 0 && (
                <View style={styles.headline}>
                  <View style={styles.headlineIcon}>
                    <Ionicons name="ribbon" size={20} color={palette.PINE} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.headlineEyebrow}>
                      {summary.rows[0].pct >= 90 ? 'Identified rice variety' : `Mixed sample, ${summary.found} varieties`}
                    </Text>
                    <Text style={styles.headlineName}>{summary.rows[0].name}</Text>
                    <Text style={styles.headlineSub}>
                      {summary.rows[0].count} of {summary.total} kernels ({summary.rows[0].pct.toFixed(1)}%)
                      {summary.rows.filter((r) => r.count > 0 && r.pct >= 5).length > 1
                        ? `. Also: ${summary.rows
                            .filter((r) => r.count > 0 && r.pct >= 5)
                            .slice(1, 4)
                            .map((r) => r.name)
                            .join(', ')}`
                        : ''}
                    </Text>
                  </View>
                </View>
              )}

              <View style={styles.tileRow}>
                <View style={styles.tile}>
                  <Text style={styles.tileValue}>{summary.total}</Text>
                  <Text style={styles.tileLabel}>Kernels</Text>
                </View>
                <View style={styles.tile}>
                  <Text style={styles.tileValue}>{summary.found}</Text>
                  <Text style={styles.tileLabel}>Varieties</Text>
                </View>
                <View style={styles.tile}>
                  <Text style={styles.tileValue}>{summary.meanConf.toFixed(0)}%</Text>
                  <Text style={styles.tileLabel}>Avg conf</Text>
                </View>
                <View style={styles.tile}>
                  <Text style={[styles.tileValue, summary.purity != null && { color: palette.PINE }]}>
                    {summary.purity != null ? `${summary.purity.toFixed(0)}%` : '-'}
                  </Text>
                  <Text style={styles.tileLabel}>Purity</Text>
                </View>
              </View>

              {/* Confidence filter */}
              <View style={styles.card}>
                <View style={styles.cardHead}>
                  <Ionicons name="options-outline" size={14} color={palette.MUTED} />
                  <Text style={styles.cardLabel}>Minimum confidence</Text>
                </View>
                <View style={styles.stepperRow}>
                  <TouchableOpacity style={styles.stepperBtn} onPress={() => setMinConf((v) => Math.max(0, v - 5))}>
                    <Ionicons name="remove" size={16} color={palette.INK} />
                  </TouchableOpacity>
                  <Text style={styles.stepperValue}>{minConf}%</Text>
                  <TouchableOpacity style={styles.stepperBtn} onPress={() => setMinConf((v) => Math.min(99, v + 5))}>
                    <Ionicons name="add" size={16} color={palette.INK} />
                  </TouchableOpacity>
                  <Text style={[styles.hint, { flex: 1, marginTop: 0 }]}>
                    {summary.excluded} uncertain kernel{summary.excluded === 1 ? '' : 's'} excluded
                  </Text>
                </View>
              </View>

              {/* Image with overlay */}
              <View style={styles.card}>
                <View style={styles.cardHead}>
                  <Ionicons name="scan-outline" size={14} color={palette.MUTED} />
                  <Text style={styles.cardLabel}>Detected kernels</Text>
                  <TouchableOpacity onPress={() => setShowBoxes((v) => !v)} style={styles.iconBtn}>
                    <Ionicons name={showBoxes ? 'eye-outline' : 'eye-off-outline'} size={16} color={palette.ACCENT} />
                  </TouchableOpacity>
                </View>
                <View style={styles.zoomRow}>
                  {[1, 2, 3].map((z) => (
                    <TouchableOpacity
                      key={z}
                      style={[styles.zoomBtn, zoom === z && styles.zoomBtnOn]}
                      onPress={() => setZoom(z)}
                    >
                      <Text style={[styles.zoomText, zoom === z && { color: '#fff' }]}>{z}x</Text>
                    </TouchableOpacity>
                  ))}
                  {selected != null && (
                    <TouchableOpacity style={styles.zoomBtn} onPress={() => setSelected(null)}>
                      <Text style={styles.zoomText}>Show all</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <View onLayout={(e) => setImgW(Math.max(120, e.nativeEvent.layout.width))}>
                  <ScrollView horizontal scrollEnabled={zoom > 1} nestedScrollEnabled showsHorizontalScrollIndicator={zoom > 1}>
                    <View style={{ width: boxW, height: boxH, backgroundColor: '#0f1a14' }}>
                      <Image source={{ uri: result.preview }} style={{ width: boxW, height: boxH }} resizeMode="stretch" />
                      {shownBoxes.map((k, i) => (
                        <View
                          key={i}
                          pointerEvents="none"
                          style={{
                            position: 'absolute',
                            left: k.b[0] * boxW,
                            top: k.b[1] * boxH,
                            width: (k.b[2] - k.b[0]) * boxW,
                            height: (k.b[3] - k.b[1]) * boxH,
                            borderWidth: selected != null ? 2 : 1,
                            borderColor: k.p >= minConf ? colorFor(k.c) : palette.RUST,
                            borderRadius: 2,
                          }}
                        />
                      ))}
                    </View>
                  </ScrollView>
                </View>
                <Text style={styles.hint}>
                  Box colour = predicted variety. Red boxes are below the confidence filter. Tap a variety below to see only its kernels.
                </Text>
              </View>

              {/* Variety breakdown */}
              <View style={styles.card}>
                <View style={styles.cardHead}>
                  <Ionicons name="stats-chart-outline" size={14} color={palette.MUTED} />
                  <Text style={styles.cardLabel}>Variety breakdown</Text>
                </View>
                {summary.rows.map((r) => {
                  const active = selected === r.idx;
                  const unexpected = expected.length > 0 && !r.isExpected;
                  const delta = summary.idealPct != null && r.isExpected ? r.pct - summary.idealPct : null;
                  return (
                    <TouchableOpacity
                      key={r.idx}
                      style={[styles.varRow, active && { backgroundColor: palette.PINE_BG }]}
                      onPress={() => setSelected(active ? null : r.idx)}
                      activeOpacity={0.8}
                    >
                      <View style={styles.varTop}>
                        <View style={[styles.swatch, { backgroundColor: colorFor(r.idx) }]} />
                        <Text style={[styles.varName, unexpected && { color: palette.RUST }]} numberOfLines={1}>
                          {r.name}
                        </Text>
                        <Text style={styles.varCount}>{r.count}</Text>
                        <Text style={styles.varPct}>{r.pct.toFixed(1)}%</Text>
                      </View>
                      <View style={styles.varTrack}>
                        <View
                          style={[
                            styles.varFill,
                            { width: `${(100 * r.pct) / maxPct}%`, backgroundColor: unexpected ? palette.RUST : colorFor(r.idx) },
                          ]}
                        />
                      </View>
                      <Text style={styles.varMeta}>
                        {r.count ? `avg confidence ${r.avg.toFixed(0)}%` : 'not detected'}
                        {unexpected ? '  |  not in expected list' : ''}
                        {delta != null ? `  |  ${delta >= 0 ? '+' : ''}${delta.toFixed(1)} pts vs equal share` : ''}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Segmentation notes */}
              <View style={styles.card}>
                <View style={styles.cardHead}>
                  <Ionicons name="information-circle-outline" size={14} color={palette.MUTED} />
                  <Text style={styles.cardLabel}>Processing notes</Text>
                </View>
                <Text style={styles.hint}>
                  Connected regions: {result.stats.components}. Touching or overlapping kernels skipped: {result.stats.touching_skipped}.
                  Rejected by size (dust or merged blobs): {result.stats.rejected_area}. Processed on {result.device} in {result.elapsed_s}s.
                </Text>
              </View>

              <TouchableOpacity style={[styles.btn, styles.btnPrimary, { marginBottom: 12 }]} onPress={shareCurrent} activeOpacity={0.85}>
                <Ionicons name="share-outline" size={15} color="#fff" style={{ marginRight: 6 }} />
                <Text style={styles.btnPrimaryText}>Share report</Text>
              </TouchableOpacity>
            </>
          )}
        </>
      )}

      {section === 'history' && (
        <>
          {history.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="time-outline" size={22} color={palette.MUTED} />
              <Text style={styles.hint}>No mixed scans yet. Analyse a scan and it is saved here automatically.</Text>
            </View>
          ) : (
            <>
              {history.map((h) => (
                <TouchableOpacity key={h.id} style={styles.card} onPress={() => shareEntry(h)} activeOpacity={0.85}>
                  <View style={styles.cardHead}>
                    <Ionicons name="layers-outline" size={14} color={palette.MUTED} />
                    <Text style={styles.cardLabel}>
                      {h.date} {h.time}
                    </Text>
                    <Ionicons name="share-outline" size={15} color={palette.ACCENT} />
                  </View>
                  <Text style={styles.histMain}>
                    {h.total} kernels, {h.rows.length} varieties
                    {h.purity != null ? `, purity ${h.purity.toFixed(0)}%` : ''}
                  </Text>
                  <Text style={styles.hint} numberOfLines={2}>
                    {h.rows.slice(0, 4).map((r) => `${r.name} ${r.count}`).join(' | ')}
                  </Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity style={[styles.btn, styles.btnGhost, { marginBottom: 12 }]} onPress={clearHistory} activeOpacity={0.85}>
                <Ionicons name="trash-outline" size={15} color={palette.RUST} style={{ marginRight: 6 }} />
                <Text style={[styles.btnGhostText, { color: palette.RUST }]}>Clear history</Text>
              </TouchableOpacity>
            </>
          )}
        </>
      )}
    </View>
  );
}

function buildStyles(p) {
  const shadow = {
    shadowColor: '#0b1610',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  };
  return StyleSheet.create({
    banner: {
      flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: p.INK, borderRadius: 16,
      padding: 15, marginBottom: 12, ...shadow,
    },
    bannerIcon: { width: 38, height: 38, borderRadius: 11, backgroundColor: p.PINE, alignItems: 'center', justifyContent: 'center' },
    bannerTitle: { fontSize: 15, fontWeight: '800', color: '#fff' },
    bannerSub: { fontSize: 10.5, color: '#c7ceca', marginTop: 2, lineHeight: 15 },

    segment: {
      flexDirection: 'row', backgroundColor: p.SURFACE, borderRadius: 12, padding: 4, borderWidth: 1,
      borderColor: p.BORDER, marginBottom: 12,
    },
    segmentItem: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
    segmentItemActive: { backgroundColor: p.PINE },
    segmentText: { fontSize: 12, fontWeight: '700', color: p.MUTED },
    segmentTextActive: { color: '#fff' },

    row: { flexDirection: 'row', gap: 8, marginBottom: 10 },
    captureBtn: {
      flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
      backgroundColor: p.SURFACE, borderWidth: 1, borderColor: p.BORDER, borderRadius: 10, paddingVertical: 9,
    },
    captureText: { fontSize: 11.5, color: p.INK, fontWeight: '700' },

    dropzone: {
      width: '100%', height: 190, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: p.BORDER,
      overflow: 'hidden', backgroundColor: '#0f1a14', alignItems: 'center', justifyContent: 'center', marginBottom: 6,
    },
    dzImage: { width: '100%', height: '100%' },
    dzText: { fontSize: 12.5, color: '#dfe6d5', fontWeight: '700', marginTop: 8 },
    dzSub: { fontSize: 10, color: '#8b9587', marginTop: 3 },
    metaLine: { fontSize: 10.5, color: p.MUTED, marginBottom: 10, textAlign: 'center' },

    card: { backgroundColor: p.SURFACE, borderRadius: 16, padding: 14, marginBottom: 12, ...shadow },
    cardHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
    cardLabel: {
      fontSize: 11, color: p.MUTED, textTransform: 'uppercase', letterSpacing: 0.5, fontWeight: '700', flex: 1,
    },
    metaInline: { fontSize: 11, color: p.ACCENT, fontWeight: '800' },
    linkText: { fontSize: 11.5, color: p.ACCENT, fontWeight: '800' },
    hint: { fontSize: 10.5, color: p.MUTED, lineHeight: 15, marginTop: 4 },
    iconBtn: { padding: 2 },

    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
    chip: {
      paddingHorizontal: 10, paddingVertical: 6, borderRadius: 100, borderWidth: 1, borderColor: p.BORDER,
      backgroundColor: p.PAPER,
    },
    chipOn: { backgroundColor: p.PINE, borderColor: p.PINE },
    chipText: { fontSize: 11, color: p.INK_SECONDARY, fontWeight: '700' },
    chipTextOn: { color: '#fff' },

    btn: { flex: 1, flexDirection: 'row', paddingVertical: 12, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    btnPrimary: { backgroundColor: p.PINE, ...shadow },
    btnPrimaryText: { color: '#fff', fontWeight: '800', fontSize: 13 },
    btnGhost: { backgroundColor: p.SURFACE, borderWidth: 1, borderColor: p.BORDER },
    btnGhostText: { color: p.INK, fontWeight: '800', fontSize: 13 },
    btnDisabled: { opacity: 0.5 },

    track: { height: 7, borderRadius: 100, backgroundColor: p.BORDER, overflow: 'hidden' },
    fill: { height: '100%', backgroundColor: p.PINE, borderRadius: 100 },
    progressFoot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },

    headline: {
      flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: p.PINE_BG, borderRadius: 16,
      padding: 14, marginBottom: 12,
    },
    headlineIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: p.SURFACE, alignItems: 'center', justifyContent: 'center' },
    headlineEyebrow: { fontSize: 10, color: p.PINE, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
    headlineName: { fontSize: 19, fontWeight: '800', color: p.INK, marginTop: 1 },
    headlineSub: { fontSize: 11, color: p.INK_SECONDARY, marginTop: 2, lineHeight: 15 },

    tileRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
    tile: { flex: 1, backgroundColor: p.SURFACE, borderRadius: 14, paddingVertical: 12, alignItems: 'center', ...shadow },
    tileValue: { fontSize: 18, fontWeight: '800', color: p.INK },
    tileLabel: { fontSize: 9.5, color: p.MUTED, marginTop: 2, fontWeight: '700', textTransform: 'uppercase' },

    stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    stepperBtn: {
      width: 32, height: 32, borderRadius: 9, backgroundColor: p.PAPER, borderWidth: 1, borderColor: p.BORDER,
      alignItems: 'center', justifyContent: 'center',
    },
    stepperValue: { fontSize: 15, fontWeight: '800', color: p.INK, minWidth: 46, textAlign: 'center' },

    zoomRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
    zoomBtn: {
      paddingHorizontal: 11, paddingVertical: 5, borderRadius: 100, borderWidth: 1, borderColor: p.BORDER,
      backgroundColor: p.PAPER,
    },
    zoomBtnOn: { backgroundColor: p.PINE, borderColor: p.PINE },
    zoomText: { fontSize: 11, fontWeight: '800', color: p.INK_SECONDARY },

    varRow: { paddingVertical: 8, paddingHorizontal: 6, borderRadius: 10 },
    varTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    swatch: { width: 10, height: 10, borderRadius: 3 },
    varName: { flex: 1, fontSize: 12.5, fontWeight: '700', color: p.INK },
    varCount: { fontSize: 12.5, fontWeight: '800', color: p.INK, minWidth: 34, textAlign: 'right' },
    varPct: { fontSize: 11.5, color: p.MUTED, fontWeight: '700', minWidth: 46, textAlign: 'right' },
    varTrack: { height: 5, borderRadius: 100, backgroundColor: p.BORDER, overflow: 'hidden', marginTop: 6 },
    varFill: { height: '100%', borderRadius: 100 },
    varMeta: { fontSize: 10, color: p.MUTED, marginTop: 4 },

    empty: { alignItems: 'center', gap: 6, padding: 26, backgroundColor: p.SURFACE, borderRadius: 16, marginBottom: 12 },
    histMain: { fontSize: 13, fontWeight: '800', color: p.INK },
  });
}