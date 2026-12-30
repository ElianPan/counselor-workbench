/**
 * storageMigration.js — v1.0.5 Zero-Loss Auto-Inheritance Storage & Upgrade Manager
 *
 * Goals:
 *  1. Default to a persistent user data warehouse (OS userData/data) so extracting ANY new release
 *     anywhere on disk automatically inherits 100% of roster, activities, attachments, news media,
 *     dorm photos, receipts, AI keys, lock PIN, remote config and custom submission root.
 *  2. Keep 100% compatibility with USB portable mode via an explicit `portable.flag` next to the app.
 *  3. On first launch in persistent mode, if the persistent warehouse is empty while a legacy
 *     app-adjacent `data/workbench-data.json` exists, automatically & losslessly inherit it.
 *  4. Support one-click manual import from any older release folder (e.g., 辅导员工作台-v1.0.4).
 *  5. Before any version upgrade overwrites legacy data, take a permanent (non-pruned) safety snapshot.
 *  6. Provide lightweight manual GitHub Releases update check (never blocks offline usage).
 */
const fs = require('fs');
const path = require('path');

const PORTABLE_FLAG_NAME = 'portable.flag';
const DATA_FILE_NAME = 'workbench-data.json';
const KNOWN_CONFIG_FILES = [
  'ai-config.json',
  'remote-config.json',
  'reminder-config.json',
  'lock-config.json',
  'window-state.json',
  'storage-config.json'
];
const KNOWN_SUBDIRS = [
  'attachments',
  'news-media',
  'dorm-media',
  'activity-receipts',
  'doc-templates',
  'backups',
  'bin'
];

function stampStr(d = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function getAppBaseDir({ defaultApp, execPath, dirname, platform }) {
  if (defaultApp === true) return dirname;
  if (platform === 'darwin') {
    const marker = '.app/Contents/MacOS/';
    const idx = String(execPath || '').indexOf(marker);
    return idx !== -1 ? path.dirname(execPath.slice(0, idx)) : path.dirname(execPath || dirname);
  }
  return path.dirname(execPath || dirname);
}

function isDirWritable(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const testFile = path.join(dirPath, `.write-test-${process.pid}`);
    fs.writeFileSync(testFile, 'ok');
    fs.unlinkSync(testFile);
    return true;
  } catch (e) {
    return false;
  }
}

function hasMeaningfulDataFile(dataDir) {
  const fp = path.join(dataDir, DATA_FILE_NAME);
  if (!fs.existsSync(fp)) return false;
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return false;
    const count =
      (Array.isArray(parsed.students) ? parsed.students.length : 0) +
      (Array.isArray(parsed.activities) ? parsed.activities.length : 0) +
      (Array.isArray(parsed.tasks) ? parsed.tasks.length : 0) +
      (Array.isArray(parsed.talks) ? parsed.talks.length : 0) +
      (Array.isArray(parsed.unionEvents) ? parsed.unionEvents.length : 0) +
      (Array.isArray(parsed.newsArticles) ? parsed.newsArticles.length : 0) +
      (Array.isArray(parsed.emergencyCases) ? parsed.emergencyCases.length : 0);
    return count > 0 || Boolean(parsed._rev && Number(parsed._rev) > 0);
  } catch (e) {
    return false;
  }
}

function copyTreeMerge(srcDir, dstDir, { overwriteFiles = false } = {}) {
  let copiedFiles = 0;
  let copiedBytes = 0;
  if (!fs.existsSync(srcDir)) return { copiedFiles, copiedBytes };
  fs.mkdirSync(dstDir, { recursive: true });
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (ent.name === '.DS_Store' || ent.name.startsWith('._')) continue;
    const s = path.join(srcDir, ent.name);
    const d = path.join(dstDir, ent.name);
    if (ent.isDirectory()) {
      const sub = copyTreeMerge(s, d, { overwriteFiles });
      copiedFiles += sub.copiedFiles;
      copiedBytes += sub.copiedBytes;
    } else if (ent.isFile()) {
      if (!overwriteFiles && fs.existsSync(d)) continue;
      fs.copyFileSync(s, d);
      copiedFiles++;
      try { copiedBytes += fs.statSync(d).size; } catch (e) {}
    }
  }
  return { copiedFiles, copiedBytes };
}

function copyFullDataDirectory(srcDataDir, dstDataDir, { overwriteMain = true, overwriteConfigs = true } = {}) {
  fs.mkdirSync(dstDataDir, { recursive: true });
  let totalFiles = 0;
  let totalBytes = 0;

  const srcMain = path.join(srcDataDir, DATA_FILE_NAME);
  const dstMain = path.join(dstDataDir, DATA_FILE_NAME);
  if (fs.existsSync(srcMain) && (overwriteMain || !fs.existsSync(dstMain))) {
    fs.copyFileSync(srcMain, dstMain);
    totalFiles++;
    try { totalBytes += fs.statSync(dstMain).size; } catch (e) {}
  }

  for (const cfg of KNOWN_CONFIG_FILES) {
    const s = path.join(srcDataDir, cfg);
    const d = path.join(dstDataDir, cfg);
    if (fs.existsSync(s) && (overwriteConfigs || !fs.existsSync(d))) {
      fs.copyFileSync(s, d);
      totalFiles++;
      try { totalBytes += fs.statSync(d).size; } catch (e) {}
    }
  }

  for (const sub of KNOWN_SUBDIRS) {
    const sSub = path.join(srcDataDir, sub);
    if (fs.existsSync(sSub)) {
      const r = copyTreeMerge(sSub, path.join(dstDataDir, sub), { overwriteFiles: false });
      totalFiles += r.copiedFiles;
      totalBytes += r.copiedBytes;
    }
  }

  return { copiedFiles: totalFiles, copiedBytes: totalBytes };
}

/**
 * Resolve active data directory with automatic zero-loss inheritance.
 */
function resolveStorageLocation({ userDataPath, appBaseDir, currentVersion = '1.0.5', forceDevPortable = false }) {
  const portableFlagPath = path.join(appBaseDir, PORTABLE_FLAG_NAME);
  const portableDataDir = path.join(appBaseDir, 'data');
  const persistentDataDir = path.join(userDataPath, 'data');
  const inTranslocation = String(appBaseDir || '').includes('/AppTranslocation/');

  // Explicit USB portable mode (or dev test override)
  if ((fs.existsSync(portableFlagPath) || forceDevPortable) && !inTranslocation && isDirWritable(portableDataDir)) {
    return {
      dataDir: portableDataDir,
      mode: 'portable',
      isFallback: false,
      persistentDataDir,
      portableDataDir,
      portableFlagPath,
      autoMigratedFrom: ''
    };
  }

  // Default: Persistent OS userData warehouse (auto-inherited across all future versions!)
  if (isDirWritable(persistentDataDir)) {
    let autoMigratedFrom = '';
    const persistentHasData = hasMeaningfulDataFile(persistentDataDir);
    const portableHasData = !inTranslocation && path.resolve(portableDataDir) !== path.resolve(persistentDataDir) && hasMeaningfulDataFile(portableDataDir);

    if (!persistentHasData && portableHasData) {
      try {
        copyFullDataDirectory(portableDataDir, persistentDataDir, { overwriteMain: true, overwriteConfigs: true });
        autoMigratedFrom = portableDataDir;
      } catch (e) {}
    } else if (!inTranslocation && path.resolve(portableDataDir) !== path.resolve(persistentDataDir)) {
      // Also preserve bundled cloudflared binary if present in app-adjacent data/bin
      const srcBin = path.join(portableDataDir, 'bin');
      const dstBin = path.join(persistentDataDir, 'bin');
      if (fs.existsSync(srcBin)) {
        try { copyTreeMerge(srcBin, dstBin, { overwriteFiles: false }); } catch (e) {}
      }
    }

    return {
      dataDir: persistentDataDir,
      mode: 'persistent',
      isFallback: false,
      persistentDataDir,
      portableDataDir,
      portableFlagPath,
      autoMigratedFrom
    };
  }

  // Fallback to portable directory if userData somehow unwritable
  fs.mkdirSync(portableDataDir, { recursive: true });
  return {
    dataDir: portableDataDir,
    mode: 'portable',
    isFallback: true,
    persistentDataDir,
    portableDataDir,
    portableFlagPath,
    autoMigratedFrom: ''
  };
}

/**
 * Create a permanent (never auto-pruned) safety snapshot before upgrading an older schema/app version.
 */
function ensureUpgradeSafetyBackup(dataDir, currentVersion = '1.0.5') {
  const mainFile = path.join(dataDir, DATA_FILE_NAME);
  if (!fs.existsSync(mainFile)) return { backedUp: false, reason: 'no_existing_data' };
  try {
    const raw = fs.readFileSync(mainFile, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { backedUp: false, reason: 'invalid_json' };
    const prevAppVer = String(parsed._appVersion || (parsed.version ? `schema-v${parsed.version}` : 'legacy'));
    if (prevAppVer === currentVersion) return { backedUp: false, reason: 'same_version' };

    const upgDir = path.join(dataDir, 'backups', 'upgrades');
    fs.mkdirSync(upgDir, { recursive: true });
    const safePrev = prevAppVer.replace(/[^a-zA-Z0-9._-]/g, '_');
    const safeCurr = String(currentVersion).replace(/[^a-zA-Z0-9._-]/g, '_');
    const existing = fs.readdirSync(upgDir).find(n => n.startsWith(`pre-upgrade-${safePrev}-to-${safeCurr}`));
    if (existing) return { backedUp: false, reason: 'already_backed_up', path: path.join(upgDir, existing) };

    const outPath = path.join(upgDir, `pre-upgrade-${safePrev}-to-${safeCurr}-${stampStr()}.json`);
    fs.writeFileSync(outPath, raw, 'utf8');
    return { backedUp: true, fromVersion: prevAppVer, toVersion: currentVersion, path: outPath };
  } catch (e) {
    return { backedUp: false, error: String(e.message || e) };
  }
}

/**
 * Inspect a user-chosen legacy release folder (or data folder directly) before importing.
 */
function inspectLegacyFolder(folderPath) {
  if (!folderPath || !fs.existsSync(folderPath)) {
    return { ok: false, error: '所选目录不存在' };
  }
  const candidates = [
    folderPath,
    path.join(folderPath, 'data'),
    path.join(folderPath, '辅导员工作台', 'data')
  ];
  let foundDir = '';
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, DATA_FILE_NAME))) {
      foundDir = c;
      break;
    }
  }
  if (!foundDir) {
    return { ok: false, error: '未在该文件夹下找到旧版数据文件（workbench-data.json），请选择包含 data 目录的旧版文件夹。' };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(foundDir, DATA_FILE_NAME), 'utf8'));
    const configsFound = KNOWN_CONFIG_FILES.filter(f => fs.existsSync(path.join(foundDir, f)));
    let mediaCount = 0;
    for (const sub of ['attachments', 'news-media', 'dorm-media', 'activity-receipts', 'doc-templates']) {
      const sd = path.join(foundDir, sub);
      if (fs.existsSync(sd)) {
        const countFiles = dir => {
          let n = 0;
          for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
            if (ent.name.startsWith('.')) continue;
            if (ent.isDirectory()) n += countFiles(path.join(dir, ent.name));
            else n++;
          }
          return n;
        };
        mediaCount += countFiles(sd);
      }
    }
    return {
      ok: true,
      sourceDataDir: foundDir,
      schemaVersion: Number(parsed.version || 0),
      appVersion: String(parsed._appVersion || '早期版本'),
      counts: {
        students: Array.isArray(parsed.students) ? parsed.students.length : 0,
        activities: Array.isArray(parsed.activities) ? parsed.activities.length : 0,
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks.length : 0,
        talks: Array.isArray(parsed.talks) ? parsed.talks.length : 0,
        newsArticles: Array.isArray(parsed.newsArticles) ? parsed.newsArticles.length : 0,
        mediaFiles: mediaCount,
        configFiles: configsFound.length
      },
      configsFound
    };
  } catch (e) {
    return { ok: false, error: '解析旧版数据文件失败：' + String(e.message || e) };
  }
}

/**
 * Losslessly import an entire legacy data directory into the current active dataDir.
 */
function importFromLegacyFolder(folderPath, targetDataDir, { includeConfigs = true } = {}) {
  const probe = inspectLegacyFolder(folderPath);
  if (!probe.ok) return probe;
  if (path.resolve(probe.sourceDataDir) === path.resolve(targetDataDir)) {
    return { ok: false, error: '所选目录就是当前正在使用的数据目录，无需重复迁移。' };
  }

  // Always snapshot current target data before overwriting
  const currentMain = path.join(targetDataDir, DATA_FILE_NAME);
  let safetyBackupPath = '';
  if (fs.existsSync(currentMain)) {
    const upgDir = path.join(targetDataDir, 'backups', 'upgrades');
    fs.mkdirSync(upgDir, { recursive: true });
    safetyBackupPath = path.join(upgDir, `pre-legacy-import-${stampStr()}.json`);
    fs.copyFileSync(currentMain, safetyBackupPath);
  }

  const copyRes = copyFullDataDirectory(probe.sourceDataDir, targetDataDir, {
    overwriteMain: true,
    overwriteConfigs: Boolean(includeConfigs)
  });

  let importedData = null;
  try {
    importedData = JSON.parse(fs.readFileSync(path.join(targetDataDir, DATA_FILE_NAME), 'utf8'));
  } catch (e) {}

  return {
    ok: true,
    sourceDataDir: probe.sourceDataDir,
    targetDataDir,
    safetyBackupPath,
    copiedFiles: copyRes.copiedFiles,
    copiedBytes: copyRes.copiedBytes,
    counts: probe.counts,
    data: importedData
  };
}

/**
 * Toggle between Persistent Warehouse mode and USB Portable mode (`portable.flag`).
 */
function togglePortableMode({ appBaseDir, persistentDataDir, enablePortable, copyCurrentData = true }) {
  const flagPath = path.join(appBaseDir, PORTABLE_FLAG_NAME);
  const portableDataDir = path.join(appBaseDir, 'data');

  if (enablePortable) {
    if (!isDirWritable(portableDataDir)) {
      return { ok: false, error: '程序所在目录不可写（例如处于只读磁盘或 macOS 系统隔离区），无法切换至 U 盘便携模式。' };
    }
    if (copyCurrentData && path.resolve(persistentDataDir) !== path.resolve(portableDataDir) && fs.existsSync(persistentDataDir)) {
      copyFullDataDirectory(persistentDataDir, portableDataDir, { overwriteMain: true, overwriteConfigs: true });
    }
    fs.writeFileSync(flagPath, `portable=true\nupdatedAt=${new Date().toISOString()}\n`, 'utf8');
    return { ok: true, mode: 'portable', nextDataDir: portableDataDir, restartRequired: true };
  } else {
    if (!isDirWritable(persistentDataDir)) {
      return { ok: false, error: '系统固定数据仓不可写，无法切换。' };
    }
    if (copyCurrentData && path.resolve(portableDataDir) !== path.resolve(persistentDataDir) && fs.existsSync(portableDataDir)) {
      copyFullDataDirectory(portableDataDir, persistentDataDir, { overwriteMain: true, overwriteConfigs: true });
    }
    try { if (fs.existsSync(flagPath)) fs.unlinkSync(flagPath); } catch (e) {}
    return { ok: true, mode: 'persistent', nextDataDir: persistentDataDir, restartRequired: true };
  }
}

function compareSemver(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

/**
 * Lightweight manual update check against GitHub Releases (gracefully degrades offline).
 */
async function checkGithubReleaseUpdate(currentVersion, repoSlug = 'ElianPan/counselor-workbench') {
  const url = `https://api.github.com/repos/${repoSlug}/releases/latest`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5500);
  try {
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'Accept': 'application/vnd.github+json',
        'User-Agent': `CounselorWorkbench/${currentVersion}`
      }
    });
    if (!resp.ok) {
      return {
        ok: false,
        currentVersion,
        error: `检查更新失败（HTTP ${resp.status}），校园网若暂无法直连 GitHub 可直接离线办公。`,
        releasesUrl: `https://github.com/${repoSlug}/releases`
      };
    }
    const json = await resp.json();
    const latestTag = String(json.tag_name || '').trim();
    const latestVersion = latestTag.replace(/^v/i, '');
    const hasUpdate = latestVersion ? compareSemver(latestVersion, currentVersion) > 0 : false;
    const assets = Array.isArray(json.assets)
      ? json.assets.map(a => ({
          name: a.name,
          label: a.label || a.name,
          size: a.size || 0,
          downloadUrl: a.browser_download_url
        }))
      : [];
    return {
      ok: true,
      currentVersion,
      latestVersion: latestVersion || currentVersion,
      latestTag: latestTag || `v${currentVersion}`,
      hasUpdate,
      releaseName: String(json.name || latestTag),
      releaseNotes: String(json.body || '').slice(0, 2200),
      releaseUrl: json.html_url || `https://github.com/${repoSlug}/releases`,
      publishedAt: String(json.published_at || '').slice(0, 10),
      assets,
      checkedAt: new Date().toISOString()
    };
  } catch (e) {
    return {
      ok: false,
      currentVersion,
      error: '当前网络暂未连接 GitHub（纯校园网环境属正常现象），所有本地功能均不受影响。',
      releasesUrl: `https://github.com/${repoSlug}/releases`
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  PORTABLE_FLAG_NAME,
  DATA_FILE_NAME,
  KNOWN_CONFIG_FILES,
  KNOWN_SUBDIRS,
  getAppBaseDir,
  resolveStorageLocation,
  ensureUpgradeSafetyBackup,
  inspectLegacyFolder,
  importFromLegacyFolder,
  togglePortableMode,
  compareSemver,
  checkGithubReleaseUpdate
};
