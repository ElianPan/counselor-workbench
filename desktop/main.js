const { app, BrowserWindow, Tray, Menu, Notification, dialog, ipcMain, nativeImage, shell, session, screen, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const fileEngine = require('./fileEngine');
const noticeParser = require('./noticeParser');
const submissionEngine = require('./submissionEngine');
const privacyGuard = require('./privacyGuard');
const newsEngine = require('./newsEngine');
const storageMigration = require('./storageMigration');
const activityOpsEngine = require('./activityOpsEngine');
const campusOpsEngine = require('./campusOpsEngine');
const { createRemoteController } = require('./remoteServer');
const { createReminderManager } = require('./reminderEngine');

const APP_NAME = '辅导员工作台';
const APP_VERSION = '1.0.5';
app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId('com.counselor.workbench');

let mainWindow = null;
let tray = null;
let remoteCtrl = null;
let reminderMgr = null;
let dataDir = '';
let storageMeta = null;
let upgradeBackupInfo = null;
let isFallbackDataDir = false;
let dataFile = '';
let backupDir = '';
let attachDir = '';
let newsMediaDir = '';
let dormMediaDir = '';
let receiptsRootDir = '';
let docTemplatesDir = '';
let aiConfigFile = '';
let lockConfigFile = '';
let windowStateFile = '';
let windowStateTimer = null;
let trayRefreshTimer = null;
let isQuitting = false;
let lastDueSig = '';
let trayHintShown = false;
let writeQueue = Promise.resolve();
let lastKnownRev = 0;

const iconPath = path.join(__dirname, 'src', 'icon.png');
const htmlPath = path.join(__dirname, 'src', 'workbench.html');

function localDateStr(d) {
  const m = ('0' + (d.getMonth() + 1)).slice(-2);
  const dd = ('0' + d.getDate()).slice(-2);
  return d.getFullYear() + '-' + m + '-' + dd;
}

/* ---------------- 数据目录（v1.0.5 固定数据仓自动继承 + 便携模式双轨制） ---------------- */
function resolveDataDir() {
  const appBaseDir = storageMigration.getAppBaseDir({
    defaultApp: process.defaultApp,
    execPath: process.execPath,
    dirname: __dirname,
    platform: process.platform
  });
  const res = storageMigration.resolveStorageLocation({
    userDataPath: app.getPath('userData'),
    appBaseDir,
    currentVersion: APP_VERSION
  });
  storageMeta = Object.assign({ appBaseDir }, res);
  isFallbackDataDir = !!res.isFallback;
  return res.dataDir;
}

function readData() {
  try {
    const parsed = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    if (parsed && typeof parsed === 'object' && Number.isFinite(Number(parsed._rev))) {
      lastKnownRev = Math.max(lastKnownRev, Number(parsed._rev));
    }
    return parsed;
  } catch (e) { return null; }
}

function uniqueTmpPath() {
  return dataFile + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
}

function writeData(data) {
  try {
    if (!data || typeof data !== 'object' || !dataFile) return false;
    fs.mkdirSync(dataDir, { recursive: true });
    const nextRev = Math.max(Number(data._rev) || 0, lastKnownRev) + 1;
    data._rev = nextRev;
    data._appVersion = APP_VERSION;
    lastKnownRev = nextRev;
    const tmp = uniqueTmpPath();
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    try {
      fs.renameSync(tmp, dataFile);
    } catch (e) {
      fs.copyFileSync(tmp, dataFile);
      try { fs.unlinkSync(tmp); } catch (e2) {}
    }
    return true;
  } catch (e) {
    return false;
  }
}

async function writeDataAsync(data) {
  try {
    if (!data || typeof data !== 'object' || !dataFile) return false;
    await fs.promises.mkdir(dataDir, { recursive: true });
    const nextRev = Math.max(Number(data._rev) || 0, lastKnownRev) + 1;
    data._rev = nextRev;
    data._appVersion = APP_VERSION;
    lastKnownRev = nextRev;
    const tmp = uniqueTmpPath();
    await fs.promises.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
    try {
      await fs.promises.rename(tmp, dataFile);
    } catch (e) {
      await fs.promises.copyFile(tmp, dataFile);
      try { await fs.promises.unlink(tmp); } catch (e2) {}
    }
    return true;
  } catch (e) {
    return false;
  }
}

/* Protect concurrent student mobile submissions from being overwritten by desktop 400ms debounced save */
function mergeDesktopSaveWithDisk(incoming, disk, baseRev) {
  if (!incoming || !disk || typeof disk !== 'object') return { data: incoming, merged: false };
  const diskRev = Number(disk._rev || 0);
  const clientRev = Number(baseRev || 0);
  if (!diskRev || diskRev <= clientRev) return { data: incoming, merged: false };

  let merged = false;
  const incActs = Array.isArray(incoming.activities) ? incoming.activities : [];
  const diskActs = Array.isArray(disk.activities) ? disk.activities : [];
  const diskActMap = new Map();
  for (const da of diskActs) {
    if (da && da.id) diskActMap.set(da.id, da);
  }

  for (const ia of incActs) {
    if (!ia || !ia.id) continue;
    const da = diskActMap.get(ia.id);
    if (!da || !Array.isArray(da.participantsList) || !da.participantsList.length) continue;
    ia.participantsList = Array.isArray(ia.participantsList) ? ia.participantsList : [];

    for (const dp of da.participantsList) {
      if (!dp) continue;
      const dFiles = Array.isArray(dp.files) ? dp.files : [];
      let ip = ia.participantsList.find(p => p && ((dp.stuId && p.stuId === dp.stuId) || (dp.sid && p.sid === dp.sid)));
      if (!ip) {
        // Student self-submitted after desktop snapshot was taken
        if (dFiles.some(f => f && f.source === 'mobile' && !f.clearedFromDisk)) {
          ia.participantsList.push(JSON.parse(JSON.stringify(dp)));
          merged = true;
        }
        continue;
      }
      ip.files = Array.isArray(ip.files) ? ip.files : [];
      const incFileIds = new Set(ip.files.map(f => f && f.id).filter(Boolean));
      const newMobileFiles = dFiles.filter(f => f && f.id && !incFileIds.has(f.id) && f.source === 'mobile' && !f.clearedFromDisk);
      if (newMobileFiles.length) {
        for (const nf of newMobileFiles) {
          ip.files.push(JSON.parse(JSON.stringify(nf)));
        }
        if (ip.reviewStatus === 'not_submitted' || ip.reviewStatus === 'rejected') {
          ip.reviewStatus = 'pending';
        }
        merged = true;
      }
    }

    // Merge v1.0.5 concurrent mobile portal writes (enroll / checkin / judge / survey)
    if (da.ops && typeof da.ops === 'object') {
      ia.ops = ia.ops && typeof ia.ops === 'object' ? ia.ops : {};
      const mergeArrByKey = (targetArr, diskArr, keyFn) => {
        const out = Array.isArray(targetArr) ? targetArr : [];
        const existing = new Set(out.map(keyFn).filter(Boolean));
        let added = false;
        for (const item of (Array.isArray(diskArr) ? diskArr : [])) {
          const k = keyFn(item);
          if (k && !existing.has(k)) { out.push(JSON.parse(JSON.stringify(item))); existing.add(k); added = true; }
        }
        return { out, added };
      };
      if (da.ops.enroll && Array.isArray(da.ops.enroll.entries)) {
        ia.ops.enroll = ia.ops.enroll || Object.assign({}, da.ops.enroll, { entries: [] });
        const r = mergeArrByKey(ia.ops.enroll.entries, da.ops.enroll.entries, x => x && x.id);
        ia.ops.enroll.entries = r.out;
        if (r.added) merged = true;
      }
      if (da.ops.checkin && Array.isArray(da.ops.checkin.records)) {
        ia.ops.checkin = ia.ops.checkin || Object.assign({}, da.ops.checkin, { records: [] });
        const r = mergeArrByKey(ia.ops.checkin.records, da.ops.checkin.records, x => x && (x.id || x.sid));
        ia.ops.checkin.records = r.out;
        if (r.added) merged = true;
      }
      if (da.ops.judge && Array.isArray(da.ops.judge.scores)) {
        ia.ops.judge = ia.ops.judge || Object.assign({}, da.ops.judge, { scores: [] });
        const r = mergeArrByKey(ia.ops.judge.scores, da.ops.judge.scores, x => x && x.id);
        ia.ops.judge.scores = r.out;
        if (r.added) merged = true;
      }
      if (da.ops.survey && Array.isArray(da.ops.survey.responses)) {
        ia.ops.survey = ia.ops.survey || Object.assign({}, da.ops.survey, { responses: [] });
        const r = mergeArrByKey(ia.ops.survey.responses, da.ops.survey.responses, x => x && x.id);
        ia.ops.survey.responses = r.out;
        if (r.added) merged = true;
      }
    }
  }

  // Merge v1.0.5 concurrent digital notice acknowledgements
  if (Array.isArray(disk.noticeAcks) && Array.isArray(incoming.noticeAcks)) {
    const dAckMap = new Map(disk.noticeAcks.filter(x => x && x.id).map(x => [x.id, x]));
    for (const inN of incoming.noticeAcks) {
      if (!inN || !inN.id) continue;
      const dN = dAckMap.get(inN.id);
      if (!dN || !Array.isArray(dN.acks)) continue;
      inN.acks = Array.isArray(inN.acks) ? inN.acks : [];
      const seen = new Set(inN.acks.map(a => a && a.sid).filter(Boolean));
      for (const da of dN.acks) {
        if (da && da.sid && !seen.has(da.sid)) {
          inN.acks.push(JSON.parse(JSON.stringify(da)));
          seen.add(da.sid);
          merged = true;
        }
      }
    }
  }
  return { data: incoming, merged };
}

function mutateDataAtomically(mutatorFn) {
  const run = writeQueue.then(async () => {
    let disk = readData();
    if (!disk || typeof disk !== 'object') {
      disk = { students: [], activities: [], tasks: [], plans: [], cares: [], talks: [], unionEvents: [], leaves: [], trash: [] };
    }
    const result = await mutatorFn(disk);
    if (result && result.abort === true) {
      return { ok: false, aborted: true, result, data: disk, rev: Number(disk._rev || lastKnownRev) };
    }
    const toWrite = (result && result.replaceData && typeof result.replaceData === 'object') ? result.replaceData : disk;
    const ok = await writeDataAsync(toWrite);
    return { ok, data: toWrite, rev: Number(toWrite._rev || lastKnownRev), result };
  });
  writeQueue = run.catch(() => {});
  return run;
}

function readAiConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(aiConfigFile, 'utf8'));
    return {
      enabled: !!raw.enabled,
      provider: String(raw.provider || 'deepseek_v41_flash'),
      baseUrl: String(raw.baseUrl || 'https://api.deepseek.com/v1'),
      model: String(raw.model || 'deepseek-flash'),
      apiKey: String(raw.apiKey || ''),
      reasoningEffort: ['off', 'low', 'medium', 'high'].includes(raw.reasoningEffort) ? raw.reasoningEffort : 'medium',
      pseudonymize: raw.pseudonymize !== false,
      sttUrl: String(raw.sttUrl || ''),
      sttModel: String(raw.sttModel || ''),
      sttApiKey: String(raw.sttApiKey || '')
    };
  } catch (e) {
    return {
      enabled: false,
      provider: 'deepseek_v41_flash',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      apiKey: '',
      reasoningEffort: 'medium',
      pseudonymize: true,
      sttUrl: '',
      sttModel: '',
      sttApiKey: ''
    };
  }
}

function writeAiConfig(cfg) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const clean = {
      enabled: !!(cfg && cfg.enabled),
      provider: String((cfg && cfg.provider) || 'deepseek'),
      baseUrl: String((cfg && cfg.baseUrl) || '').trim(),
      model: String((cfg && cfg.model) || '').trim(),
      apiKey: String((cfg && cfg.apiKey) || '').trim(),
      reasoningEffort: ['off', 'low', 'medium', 'high'].includes(cfg && cfg.reasoningEffort) ? cfg.reasoningEffort : 'medium',
      pseudonymize: !(cfg && cfg.pseudonymize === false),
      sttUrl: String((cfg && cfg.sttUrl) || '').trim(),
      sttModel: String((cfg && cfg.sttModel) || '').trim(),
      sttApiKey: String((cfg && cfg.sttApiKey) || '').trim()
    };
    fs.writeFileSync(aiConfigFile, JSON.stringify(clean, null, 2), 'utf8');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
}

/* ---------------- 办公室隐私锁屏配置（独立存储，永不随数据导出） ---------------- */
function hashLockPin(pin, salt) {
  return crypto.createHash('sha256').update(String(salt) + ':' + String(pin)).digest('hex');
}
function readLockConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(lockConfigFile, 'utf8'));
    return {
      enabled: !!raw.enabled,
      salt: String(raw.salt || ''),
      pinHash: String(raw.pinHash || ''),
      idleMinutes: Number.isFinite(Number(raw.idleMinutes)) ? Math.max(0, Number(raw.idleMinutes)) : 10
    };
  } catch (e) {
    return { enabled: false, salt: '', pinHash: '', idleMinutes: 10 };
  }
}
function readLockConfigSafe() {
  const c = readLockConfig();
  return {
    enabled: !!c.enabled && !!c.pinHash,
    hasPin: !!c.pinHash,
    idleMinutes: c.idleMinutes
  };
}
function writeLockConfig(patch) {
  const prev = readLockConfig();
  const next = Object.assign({}, prev);
  if (patch && typeof patch.idleMinutes !== 'undefined') {
    next.idleMinutes = Math.max(0, Math.min(240, Number(patch.idleMinutes) || 0));
  }
  if (patch && patch.clearPin) {
    next.enabled = false;
    next.salt = '';
    next.pinHash = '';
  } else {
    if (patch && patch.newPin && String(patch.newPin).trim()) {
      const cleanPin = String(patch.newPin).trim();
      if (!/^\d{4,6}$/.test(cleanPin)) {
        return { ok: false, error: '锁屏 PIN 码须为 4~6 位纯数字' };
      }
      next.salt = crypto.randomBytes(12).toString('hex');
      next.pinHash = hashLockPin(cleanPin, next.salt);
    }
    if (patch && typeof patch.enabled === 'boolean') {
      if (patch.enabled && !next.pinHash) {
        return { ok: false, error: '启用锁屏前请先设置 4~6 位数字 PIN 码' };
      }
      next.enabled = patch.enabled;
    }
  }
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(lockConfigFile, JSON.stringify(next, null, 2), 'utf8');
  return { ok: true, config: readLockConfigSafe() };
}
function verifyLockPin(pin) {
  const c = readLockConfig();
  if (!c.pinHash || !c.salt) return true;
  const candidate = hashLockPin(String(pin || '').trim(), c.salt);
  try {
    return crypto.timingSafeEqual(Buffer.from(candidate, 'hex'), Buffer.from(c.pinHash, 'hex'));
  } catch (e) {
    return candidate === c.pinHash;
  }
}

function writeBackup() {
  try {
    if (!fs.existsSync(dataFile)) return;
    fs.mkdirSync(backupDir, { recursive: true });
    const target = path.join(backupDir, 'workbench-data-' + localDateStr(new Date()) + '.json');
    if (fs.existsSync(target)) return;
    fs.copyFileSync(dataFile, target);
    const files = fs.readdirSync(backupDir).filter(f => /^workbench-data-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    while (files.length > 14) {
      const old = files.shift();
      try { fs.unlinkSync(path.join(backupDir, old)); } catch (e) {}
    }
  } catch (e) {}
}

/* ---------------- 可视化快照管理（每日自动 + 操作前安全快照，不导出敏感配置） ---------------- */
function createNamedSnapshot(reason) {
  try {
    if (!fs.existsSync(dataFile)) return { ok: false, error: '当前暂无已保存的数据文件' };
    fs.mkdirSync(backupDir, { recursive: true });
    const now = new Date();
    const pad = n => ('0' + n).slice(-2);
    const stamp = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
    const safeReason = String(reason || 'manual').replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]/g, '').slice(0, 24) || 'manual';
    const filename = `snapshot-${stamp}-${safeReason}.json`;
    const target = path.join(backupDir, filename);
    fs.copyFileSync(dataFile, target);
    // Keep up to 24 named snapshots
    const snaps = fs.readdirSync(backupDir).filter(f => /^snapshot-.*\.json$/.test(f)).sort();
    while (snaps.length > 24) {
      const old = snaps.shift();
      try { fs.unlinkSync(path.join(backupDir, old)); } catch (e) {}
    }
    return { ok: true, filename };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
}

function summarizeDataObj(obj) {
  const d = obj && typeof obj === 'object' ? obj : {};
  return {
    students: Array.isArray(d.students) ? d.students.length : 0,
    activities: Array.isArray(d.activities) ? d.activities.length : 0,
    tasks: Array.isArray(d.tasks) ? d.tasks.length : 0,
    talks: Array.isArray(d.talks) ? d.talks.length : 0,
    unionEvents: Array.isArray(d.unionEvents) ? d.unionEvents.length : 0
  };
}

function listBackups() {
  try {
    if (!backupDir || !fs.existsSync(backupDir)) return [];
    const files = fs.readdirSync(backupDir).filter(f =>
      /^(workbench-data-\d{4}-\d{2}-\d{2}|snapshot-[a-zA-Z0-9_\-\u4e00-\u9fa5]+)\.json$/.test(f)
    );
    const items = [];
    for (const f of files) {
      const fp = path.join(backupDir, f);
      try {
        const st = fs.statSync(fp);
        if (!st.isFile()) continue;
        let counts = { students: 0, activities: 0, tasks: 0, talks: 0, unionEvents: 0 };
        try { counts = summarizeDataObj(JSON.parse(fs.readFileSync(fp, 'utf8'))); } catch (e2) {}
        const isSnap = f.startsWith('snapshot-');
        let tag = '每日自动快照';
        if (isSnap) {
          const m = f.match(/^snapshot-\d{8}-\d{6}-(.+)\.json$/);
          const rawTag = m ? m[1] : 'manual';
          const tagMap = {
            'manual': '手动快照',
            'before-restore': '恢复前自动保护',
            'before-import': '导入备份前保护',
            'before-roster-import': '覆盖花名册前保护',
            'before-migration': '恢复迁移包前保护'
          };
          tag = tagMap[rawTag] || ('快照·' + rawTag);
        }
        items.push({
          filename: f,
          kind: isSnap ? 'snapshot' : 'daily',
          tag,
          size: st.size,
          mtime: st.mtime.toISOString(),
          mtimeMs: st.mtimeMs,
          counts
        });
      } catch (e1) {}
    }
    items.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return items;
  } catch (e) {
    return [];
  }
}

function restoreBackup(filename) {
  try {
    const safeName = path.basename(String(filename || ''));
    if (!safeName || safeName !== filename || !/^(workbench-data-\d{4}-\d{2}-\d{2}|snapshot-[a-zA-Z0-9_\-\u4e00-\u9fa5]+)\.json$/.test(safeName)) {
      return { ok: false, error: '非法的快照文件名' };
    }
    const fp = path.join(backupDir, safeName);
    if (!fs.existsSync(fp)) return { ok: false, error: '找不到指定的快照文件' };
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: '快照文件格式损坏' };
    }
    // Always protect current state before overwriting
    const guard = createNamedSnapshot('before-restore');
    if (!writeData(parsed)) return { ok: false, error: '写入恢复数据失败' };
    updateTray();
    return { ok: true, data: parsed, guardSnapshot: guard.ok ? guard.filename : '' };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
}

/* ---------------- 窗口尺寸、位置与最大化状态记忆（多显示器边界安全校验） ---------------- */
function loadWindowState() {
  const fallback = { width: 1400, height: 900, maximized: false };
  try {
    if (!windowStateFile || !fs.existsSync(windowStateFile)) return fallback;
    const raw = JSON.parse(fs.readFileSync(windowStateFile, 'utf8'));
    const width = Math.max(1024, Math.min(3840, Number(raw.width) || 1400));
    const height = Math.max(680, Math.min(2400, Number(raw.height) || 900));
    const maximized = !!raw.maximized;
    if (Number.isFinite(raw.x) && Number.isFinite(raw.y)) {
      const displays = screen.getAllDisplays();
      const visible = displays.some(d => {
        const wa = d.workArea;
        return raw.x + 80 >= wa.x && raw.x <= wa.x + wa.width - 80 && raw.y >= wa.y && raw.y <= wa.y + wa.height - 60;
      });
      if (visible) return { x: Math.round(raw.x), y: Math.round(raw.y), width, height, maximized };
    }
    return { width, height, maximized };
  } catch (e) {
    return fallback;
  }
}

function saveWindowStateNow() {
  try {
    if (!mainWindow || mainWindow.isDestroyed() || !windowStateFile) return;
    const maximized = mainWindow.isMaximized();
    const bounds = maximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    if (!bounds || bounds.width < 400 || bounds.height < 300) return;
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(windowStateFile, JSON.stringify({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      maximized
    }, null, 2), 'utf8');
  } catch (e) {}
}

function scheduleSaveWindowState() {
  clearTimeout(windowStateTimer);
  windowStateTimer = setTimeout(saveWindowStateNow, 350);
}

/* ---------------- 到期统计 / 通知 ---------------- */
function computeDue() {
  const d = readData();
  if (!d) return null;
  const today = localDateStr(new Date());
  const now = new Date();
  const tasks = (d.tasks || []).filter(t => t && !t.archived && t.status === 'todo' && String(t.date || '') <= today).length;
  const plans = (d.plans || []).filter(p => p && !p.done && String(p.date || '') <= today).length;
  const cares = (d.cares || []).filter(c => c && !c.done && String(c.d || '') <= today).length;
  const unionDue = (d.unionEvents || []).filter(u => u && !u.archived && u.stage !== '报销归档' && u.date && String(u.date) <= today).length;
  const actDue = (d.activities || []).filter(a => {
    if (!a || a.archived) return false;
    const dl = a.deadline && String(a.deadline) <= today;
    const ck = (a.checklist || []).some(c => c && !c.done && c.due && String(c.due) <= today);
    return dl || ck;
  }).length;
  const leaveOverdue = (d.leaves || []).filter(lv => {
    if (!lv || lv.returned || !lv.returnDate) return false;
    const dp = String(lv.returnDate).split('-').map(Number);
    const tp = String(lv.returnTime || '22:00').split(':').map(Number);
    if (dp.length < 3 || dp.some(isNaN)) return false;
    return now > new Date(dp[0], dp[1] - 1, dp[2], tp[0] || 22, tp[1] || 0, 0);
  }).length;
  return { tasks, plans, cares, unionDue, actDue, leaveOverdue, sig: [today, tasks, plans, cares, unionDue, actDue, leaveOverdue].join('|') };
}
function dueText(d) {
  const parts = [];
  if (d.leaveOverdue) parts.push('超期未销假 ' + d.leaveOverdue + ' 人');
  if (d.actDue) parts.push('活动专项 ' + d.actDue + ' 项');
  if (d.tasks) parts.push('每日必办 ' + d.tasks + ' 项');
  if (d.plans) parts.push('学生跟进 ' + d.plans + ' 项');
  if (d.cares) parts.push('学生关怀 ' + d.cares + ' 项');
  if (d.unionDue) parts.push('学生会活动 ' + d.unionDue + ' 项');
  return parts.join(' · ');
}
function getAutoLaunchStatus() {
  try {
    if (process.defaultApp === true) return false;
    const st = app.getLoginItemSettings();
    return !!(st && st.openAtLogin);
  } catch (e) {
    return false;
  }
}
function updateTray() {
  if (!tray) return;
  const d = computeDue();
  const total = d ? d.tasks + d.plans + d.cares + d.unionDue + d.actDue : 0;
  tray.setToolTip(total ? APP_NAME + ' · 今日待处理：' + dueText(d) : APP_NAME + ' · 今日暂无到期事项');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开工作台', click: () => showWindow() },
    { label: '手机远程控制 / 扫码连接', click: () => { showWindow(); if (mainWindow) mainWindow.webContents.send('wb:open-mobile'); } },
    { type: 'separator' },
    { label: '打开数据与附件文件夹', click: () => { try { shell.openPath(dataDir); } catch (e) {} } },
    { type: 'separator' },
    { label: '退出工作台', click: () => { isQuitting = true; app.quit(); } }
  ]));
}
function checkDueNotify(force) {
  const d = computeDue();
  if (!d) return;
  if (!(d.tasks + d.plans + d.cares + d.unionDue + d.actDue)) return;
  const h = new Date().getHours();
  if (!force && (h < 7 || h >= 23)) return;
  if (d.sig === lastDueSig) return;
  lastDueSig = d.sig;
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: APP_NAME + ' · 今日提醒', body: dueText(d), icon: iconPath });
  n.on('click', () => showWindow());
  n.show();
}

/* ---------------- 窗口 / 托盘 ---------------- */
function showWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}
function createWindow() {
  const ws = loadWindowState();
  const winOpts = {
    width: ws.width, height: ws.height, minWidth: 1024, minHeight: 680,
    title: APP_NAME, icon: iconPath, backgroundColor: '#f3f5f9',
    autoHideMenuBar: process.platform !== 'darwin', show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, spellcheck: false
    }
  };
  if (typeof ws.x === 'number' && typeof ws.y === 'number') {
    winOpts.x = ws.x;
    winOpts.y = ws.y;
  }
  mainWindow = new BrowserWindow(winOpts);
  if (process.platform !== 'darwin') mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(htmlPath);
  mainWindow.once('ready-to-show', () => {
    if (ws.maximized) mainWindow.maximize();
    mainWindow.show();
  });
  mainWindow.on('resize', scheduleSaveWindowState);
  mainWindow.on('move', scheduleSaveWindowState);
  mainWindow.on('maximize', scheduleSaveWindowState);
  mainWindow.on('unmaximize', scheduleSaveWindowState);
  mainWindow.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') mainWindow.webContents.toggleDevTools();
  });
  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
      if (!trayHintShown) {
        trayHintShown = true;
        if (Notification.isSupported()) {
          const n = new Notification({
            title: APP_NAME + ' 仍在后台运行',
            body: process.platform === 'darwin'
              ? '窗口已隐藏到后台，手机远程访问与到期提醒照常运行。点顶部菜单栏图标可重新打开，按 Command+Q 彻底退出。'
              : '窗口已最小化到右下角托盘，手机远程访问与到期提醒照常运行。右键托盘图标可退出。',
            icon: iconPath
          });
          n.on('click', () => showWindow());
          n.show();
        }
      }
    }
  });
}
function trayImage() {
  try {
    let img = nativeImage.createFromPath(iconPath);
    if (process.platform === 'darwin') img = img.resize({ width: 18, height: 18 });
    else img = img.resize({ width: 32, height: 32 });
    return img;
  } catch (e) { return nativeImage.createEmpty(); }
}
function createTray() {
  try {
    tray = new Tray(trayImage());
    tray.on('click', () => { if (mainWindow && mainWindow.isVisible()) mainWindow.focus(); else showWindow(); });
    tray.on('double-click', () => showWindow());
    updateTray();
  } catch (e) { tray = null; }
}

/* ---------------- 双解析与 AI 协同调度 ---------------- */
async function runDualParse(text, fileName, preferAi, fileManifest) {
  const aiCfg = readAiConfig();
  const d = readData();
  const catConfig = (d && d.catConfig) || noticeParser.DEFAULT_CAT_CONFIG;
  const students = (d && Array.isArray(d.students)) ? d.students : [];
  let aiError = '';
  if (preferAi !== false && aiCfg.enabled && aiCfg.apiKey && aiCfg.baseUrl && aiCfg.model && text && text.trim().length >= 12) {
    try {
      const parsed = await noticeParser.parseNoticeWithAI(text, fileName, aiCfg, fileManifest, catConfig, students);
      return { parsed, aiError: '', privacyReport: parsed && parsed.privacyReport };
    } catch (err) {
      aiError = 'AI 解析暂不可用（' + String((err && err.message) || err) + '），已自动切换本地离线解析';
    }
  }
  const parsed = noticeParser.parseNoticeLocally(text, fileName, fileManifest, catConfig);
  return { parsed, aiError };
}

async function runMergeUpdate(activity, updateText) {
  const aiCfg = readAiConfig();
  const d = readData();
  const students = (d && Array.isArray(d.students)) ? d.students : [];
  let aiError = '';
  if (aiCfg.enabled && aiCfg.apiKey && aiCfg.baseUrl && aiCfg.model && updateText && updateText.trim().length >= 8) {
    try {
      const merged = await noticeParser.mergeActivityUpdateWithAI(activity, updateText, aiCfg, students);
      return { merged, aiError: '', privacyReport: merged && merged.privacyReport };
    } catch (err) {
      aiError = 'AI 整合暂不可用（' + String((err && err.message) || err) + '），已切换本地智能合并';
    }
  }
  const merged = noticeParser.mergeActivityUpdateLocally(activity, updateText);
  return { merged, aiError };
}

/* ---------------- 纯国内 IP 城市定位 & 腾讯国内直连天气 + 极端预警引擎 (v1.0.3 A1) ---------------- */
const CN_CITY_META = {
  '北京': ['北京', 39.9042, 116.4074], '上海': ['上海', 31.2304, 121.4737], '天津': ['天津', 39.3434, 117.3616], '重庆': ['重庆', 29.4316, 106.9123],
  '南京': ['江苏', 32.0603, 118.7969], '杭州': ['浙江', 30.2741, 120.1551], '苏州': ['江苏', 31.2989, 120.5853], '武汉': ['湖北', 30.5928, 114.3055],
  '成都': ['四川', 30.5728, 104.0668], '西安': ['陕西', 34.3416, 108.9398], '广州': ['广东', 23.1291, 113.2644], '深圳': ['广东', 22.5431, 114.0579],
  '长沙': ['湖南', 28.2282, 112.9388], '合肥': ['安徽', 31.8206, 117.2272], '郑州': ['河南', 34.7466, 113.6253], '济南': ['山东', 36.6512, 117.1201],
  '青岛': ['山东', 36.0671, 120.3826], '厦门': ['福建', 24.4798, 118.0894], '福州': ['福建', 26.0745, 119.2965], '沈阳': ['辽宁', 41.8057, 123.4315],
  '大连': ['辽宁', 38.9140, 121.6147], '长春': ['吉林', 43.8171, 125.3235], '哈尔滨': ['黑龙江', 45.8038, 126.5350], '昆明': ['云南', 25.0389, 102.7183],
  '兰州': ['甘肃', 36.0611, 103.8343], '太原': ['山西', 37.8706, 112.5489], '石家庄': ['河北', 38.0428, 114.5149], '南昌': ['江西', 28.6820, 115.8579],
  '南宁': ['广西', 22.8170, 108.3665], '贵阳': ['贵州', 26.6470, 106.6302], '海口': ['海南', 20.0440, 110.1999], '呼和浩特': ['内蒙古', 40.8426, 111.7492],
  '乌鲁木齐': ['新疆', 43.8256, 87.6168], '银川': ['宁夏', 38.4872, 106.2309], '西宁': ['青海', 36.6171, 101.7782], '拉萨': ['西藏', 29.6500, 91.1000],
  '无锡': ['江苏', 31.4912, 120.3119], '宁波': ['浙江', 29.8683, 121.5440], '徐州': ['江苏', 34.2044, 117.2841], '扬州': ['江苏', 32.3942, 119.4129],
  '常州': ['江苏', 31.8106, 119.9741], '烟台': ['山东', 37.4638, 121.4479], '珠海': ['广东', 22.2710, 113.5767], '佛山': ['广东', 23.0215, 113.1214],
  '桂林': ['广西', 25.2736, 110.2900], '秦皇岛': ['河北', 39.9354, 119.6005], '保定': ['河北', 38.8739, 115.4648], '洛阳': ['河南', 34.6197, 112.4540],
  '温州': ['浙江', 27.9938, 120.6994], '南通': ['江苏', 31.9802, 120.8943], '镇江': ['江苏', 32.1879, 119.4258], '芜湖': ['安徽', 31.3529, 118.4329],
  '泉州': ['福建', 24.8741, 118.6757], '东莞': ['广东', 23.0207, 113.7518], '绵阳': ['四川', 31.4675, 104.6791], '襄阳': ['湖北', 32.0090, 112.1224],
  '宜昌': ['湖北', 30.6919, 111.2865], '湘潭': ['湖南', 27.8297, 112.9440], '株洲': ['湖南', 27.8274, 113.1338], '赣州': ['江西', 25.8318, 114.9335],
  '潍坊': ['山东', 36.7069, 119.1618], '威海': ['山东', 37.5131, 122.1204], '淄博': ['山东', 36.8135, 118.0550], '唐山': ['河北', 39.6309, 118.1802],
  '邯郸': ['河北', 36.6256, 114.5390], '开封': ['河南', 34.7972, 114.3076], '新乡': ['河南', 35.3030, 113.9268], '咸阳': ['陕西', 34.3296, 108.7090]
};

const WMO_MAP = {
  0: ['晴', '☀️'], 1: ['晴间多云', '🌤️'], 2: ['多云', '⛅'], 3: ['阴', '☁️'],
  45: ['雾', '🌫️'], 48: ['冻雾', '🌫️'], 51: ['毛毛雨', '🌦️'], 53: ['小雨', '🌦️'], 55: ['中雨', '🌧️'],
  61: ['小雨', '🌧️'], 63: ['中雨', '🌧️'], 65: ['大雨', '🌧️'], 66: ['冻雨', '🌨️'], 67: ['强冻雨', '🌨️'],
  71: ['小雪', '❄️'], 73: ['中雪', '❄️'], 75: ['大雪', '❄️'], 77: ['雪粒', '❄️'],
  80: ['阵雨', '🌦️'], 81: ['中阵雨', '🌧️'], 82: ['暴雨', '⛈️'], 85: ['阵雪', '🌨️'], 86: ['暴雪', '❄️'],
  95: ['雷阵雨', '⛈️'], 96: ['雷阵雨伴冰雹', '⛈️'], 99: ['强雷暴', '⛈️']
};

const weatherCache = new Map();

async function fetchWithTimeout(url, ms, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 6000);
  try {
    const r = await fetch(url, Object.assign({
      signal: ctrl.signal,
      headers: Object.assign({ 'User-Agent': 'Mozilla/5.0 CounselorWorkbench/1.0.3' }, opts.headers || {})
    }, opts));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r;
  } finally { clearTimeout(t); }
}

async function fetchJsonWithTimeout(url, ms) {
  const r = await fetchWithTimeout(url, ms || 6500);
  return await r.json();
}

function classifyWeatherIcon(desc) {
  const s = String(desc || '');
  if (/雷|暴|冰雹|台风/.test(s)) return { icon: '⛈️', type: 'storm' };
  if (/雪|雨夹雪|冻雨/.test(s)) return { icon: '❄️', type: 'snow' };
  if (/大雨|中雨|阵雨/.test(s)) return { icon: '🌧️', type: 'rain' };
  if (/小雨|毛毛雨|雨/.test(s)) return { icon: '🌦️', type: 'rain' };
  if (/雾|霾|沙|尘/.test(s)) return { icon: '🌫️', type: 'fog' };
  if (/阴/.test(s)) return { icon: '☁️', type: 'cloud' };
  if (/多云/.test(s)) return { icon: '⛅', type: 'cloud' };
  if (/晴/.test(s)) return { icon: '☀️', type: 'sun' };
  return { icon: '⛅', type: 'cloud' };
}

function enrichWeatherAlerts(w) {
  const alerts = [];
  const rawAlarms = Array.isArray(w.alarms) ? w.alarms : [];
  for (const al of rawAlarms) {
    if (!al) continue;
    const title = al.title || ((al.type_name || '气象') + (al.level_name || '') + '预警');
    const level = /红/.test(title) ? 'red' : (/橙/.test(title) ? 'orange' : 'yellow');
    alerts.push({ level, title, detail: String(al.detail || '').slice(0, 140), official: true });
  }
  const desc = String(w.desc || '');
  const temp = Number(w.temp);
  const aqi = Number(w.aqi || 0);
  const windPower = Number(w.windPower || 0);
  const windKmh = Number(w.wind || 0);
  const d0 = (Array.isArray(w.daily) && w.daily[0]) || null;
  const d1 = (Array.isArray(w.daily) && w.daily[1]) || null;
  const tempSwing = d0 ? Math.abs(Number(d0.max || 0) - Number(d0.min || 0)) : 0;
  const nextDrop = (d0 && d1) ? (Number(d0.max || 0) - Number(d1.max || 0)) : 0;

  if (/暴雨|雷|冰雹|台风|暴雪|冻雨/.test(desc)) {
    alerts.push({ level: 'red', title: `极端降水预警（${desc}）`, detail: '建议暂停或转移户外学生活动，提醒同学远离积水、广告牌及施工区域。' });
  } else if (/大雨|中雨|大雪/.test(desc)) {
    alerts.push({ level: 'yellow', title: `雨雪出行提醒（${desc}）`, detail: '户外活动建议启用室内备选场地，提醒同学带伞防滑。' });
  }
  if (windPower >= 6 || windKmh >= 39) {
    alerts.push({ level: 'orange', title: `大风预警（${windPower ? windPower + '级' : windKmh + 'km/h'}）`, detail: '请注意防范高空坠物、室外展板倾倒，提醒宿舍关好门窗。' });
  }
  if (Number.isFinite(temp) && temp >= 35) {
    alerts.push({ level: 'orange', title: `高温防暑提醒（${temp}°C）`, detail: '避免午间暴晒开展体育或户外活动，做好防暑饮水保障。' });
  } else if (Number.isFinite(temp) && temp <= -5) {
    alerts.push({ level: 'orange', title: `严寒低温提醒（${temp}°C）`, detail: '提醒学生防寒保暖，严禁宿舍使用违规大功率取暖电器。' });
  }
  if (tempSwing >= 10 || nextDrop >= 8) {
    alerts.push({ level: 'yellow', title: `大幅降温/温差提醒（温差 ${Math.max(tempSwing, nextDrop)}°C）`, detail: '早晚温差较大或次日明显降温，提醒同学及时增减衣物预防感冒。' });
  }
  if (aqi >= 150) {
    alerts.push({ level: aqi >= 200 ? 'red' : 'orange', title: `空气污染提醒（AQI ${aqi}）`, detail: '空气质量较差，建议减少室外长跑或户外集体锻炼，外出佩戴口罩。' });
  }

  // Deduplicate similar titles
  const seen = new Set();
  const deduped = alerts.filter(a => {
    const k = a.title.slice(0, 6);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  const hasRed = deduped.some(a => a.level === 'red');
  const hasOrange = deduped.some(a => a.level === 'orange');
  const outdoorRisk = hasRed ? 'high' : ((hasOrange || /雨|雪|雾|霾/.test(desc)) ? 'warn' : 'safe');

  // Generate ready-to-send WeChat safety reminder for counselor
  const cityLabel = w.city || '本地';
  let safetyNoticeDraft = '';
  if (deduped.length) {
    const lines = deduped.slice(0, 3).map((a, i) => `${i + 1}. ${a.title}：${a.detail}`);
    safetyNoticeDraft = `【班级安全与天气温馨提醒】\n各位同学好，今日${cityLabel}天气「${desc}」（当前 ${temp}°C${d0 ? `，今日 ${d0.min}~${d0.max}°C` : ''}${aqi ? `，AQI ${aqi}` : ''}），请注意：\n${lines.join('\n')}\n请大家合理安排出行与户外活动，注意宿舍用电与人身安全，如有突发情况请第一时间联系辅导员或班委。`;
  } else {
    safetyNoticeDraft = `【今日天气温馨提醒】\n各位同学好，今日${cityLabel}天气「${desc}」（当前 ${temp}°C${d0 ? `，${d0.min}~${d0.max}°C` : ''}），${w.tip || '天气平稳，适合正常开展学习与校园活动'}，祝大家学习顺利！`;
  }

  const cls = classifyWeatherIcon(desc);
  return Object.assign({}, w, {
    icon: w.icon || cls.icon,
    weatherType: cls.type,
    tempSwing,
    outdoorRisk,
    extremeAlerts: deduped,
    safetyNoticeDraft
  });
}

/* Pure-domestic HTTPS IP city detection (Tencent -> PConline -> IPIP.net, 3.2s timeout, zero overseas APIs) */
async function detectCityByDomesticIp() {
  const cleanCityName = (s) => String(s || '').replace(/(特别行政区|自治州|地区|盟|市|区|县)$/g, '').trim();
  const isCernetText = (s) => /教育网|CERNET|赛尔|大学|学院|高校|校园网/i.test(String(s || ''));
  const browserHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
  };

  // Channel 1: Tencent domestic HTTPS ip2city (UTF-8 JSON, China mainland direct)
  try {
    const r = await fetchWithTimeout('https://r.inews.qq.com/api/ip2city', 3200, { headers: browserHeaders });
    const obj = await r.json();
    const city = cleanCityName((obj && (obj.city || obj.province)) || '');
    const province = cleanCityName((obj && obj.province) || '');
    const isp = [obj && obj.province, obj && obj.city, obj && obj.isp].filter(Boolean).join(' ');
    if (obj && obj.ret === 0 && city && city !== '中国') {
      return {
        ok: true,
        city,
        province: province || city,
        isp,
        isCernet: isCernetText(isp),
        source: 'tencent-ip'
      };
    }
  } catch (e) {}

  // Channel 2: PConline domestic HTTPS (GB18030 JSON with browser headers & Referer)
  try {
    const r = await fetchWithTimeout('https://whois.pconline.com.cn/ipJson.jsp?json=true', 3200, {
      headers: Object.assign({ 'Referer': 'https://whois.pconline.com.cn/' }, browserHeaders)
    });
    const buf = Buffer.from(await r.arrayBuffer());
    let rawText = '';
    try { rawText = new TextDecoder('gb18030').decode(buf); }
    catch (e) { rawText = buf.toString('utf8'); }
    const obj = JSON.parse(rawText.trim());
    const city = cleanCityName(obj.city || obj.pro || '');
    const province = cleanCityName(obj.pro || '');
    const addr = String(obj.addr || '');
    if (city) {
      return {
        ok: true,
        city,
        province: province || city,
        isp: addr,
        isCernet: isCernetText(addr),
        source: 'pconline'
      };
    }
  } catch (e) {}

  // Channel 3: IPIP.net domestic HTTPS JSON fallback
  try {
    const r = await fetchWithTimeout('https://myip.ipip.net/json', 3200, { headers: browserHeaders });
    const obj = await r.json();
    const loc = obj && obj.data && Array.isArray(obj.data.location) ? obj.data.location : [];
    const province = cleanCityName(loc[1] || '');
    const city = cleanCityName(loc[2] || loc[1] || '');
    const isp = loc.filter(Boolean).join(' ');
    if (city && city !== '中国') {
      return {
        ok: true,
        city,
        province: province || city,
        isp,
        isCernet: isCernetText(isp),
        source: 'ipip'
      };
    }
  } catch (e) {}

  return { ok: false, error: '当前校园网内网环境未能自动识别公网城市，请在下方快速选择并锁定常驻校区城市' };
}

/* Primary Domestic Weather Engine: Tencent Weather PC API (wis.qq.com) -> Open-Meteo -> wttr.in */
async function fetchTencentWeather(cleanCity) {
  let province = (CN_CITY_META[cleanCity] && CN_CITY_META[cleanCity][0]) || '';
  let city = cleanCity;

  if (!province) {
    const like = await fetchJsonWithTimeout(`https://wis.qq.com/city/like?source=pc&city=${encodeURIComponent(cleanCity)}`, 4500);
    const vals = like && like.data ? Object.values(like.data) : [];
    if (vals.length) {
      const parts = String(vals[0]).split(',').map(x => x.trim()).filter(Boolean);
      if (parts.length >= 2) {
        province = parts[0];
        city = parts[1];
      } else if (parts.length === 1) {
        province = parts[0];
        city = parts[0];
      }
    }
  }
  if (!province) throw new Error('未匹配到国内城市编码');

  const url = `https://wis.qq.com/weather/common?source=pc&weather_type=observe|forecast_24h|air|index|alarm|tips&province=${encodeURIComponent(province)}&city=${encodeURIComponent(city)}`;
  const res = await fetchJsonWithTimeout(url, 5500);
  const d = res && res.data;
  if (!d || !d.observe || !d.observe.degree) throw new Error('腾讯天气返回空数据');

  const obs = d.observe;
  const desc = String(obs.weather || obs.weather_short || '多云');
  const temp = Math.round(Number(obs.degree || 0));
  const hum = Math.round(Number(obs.humidity || 0));
  const windPower = Number(obs.wind_power || 0);
  const windKmh = windPower ? Math.round(windPower * 6.5) : 0;
  const cls = classifyWeatherIcon(desc);

  const daily = [];
  const f24 = d.forecast_24h || {};
  const keys = Object.keys(f24).sort((a, b) => Number(a) - Number(b));
  for (const k of keys) {
    const item = f24[k];
    if (!item || !item.time) continue;
    // Skip yesterday (key "0" if before today)
    const todayStr = localDateStr(new Date());
    if (String(item.time) < todayStr) continue;
    const dDesc = String(item.day_weather || item.day_weather_short || desc);
    const dCls = classifyWeatherIcon(dDesc);
    daily.push({
      date: item.time,
      desc: dDesc,
      icon: dCls.icon,
      weatherType: dCls.type,
      max: Math.round(Number(item.max_degree || temp)),
      min: Math.round(Number(item.min_degree || temp))
    });
    if (daily.length >= 4) break;
  }

  const air = d.air || {};
  const aqi = Number(air.aqi || 0);
  const aqiLabel = String(air.aqi_name || '');
  const idx = d.index || {};
  const uv = (idx.ultraviolet && idx.ultraviolet.info) || '';
  const clothes = (idx.clothes && idx.clothes.detail) || (idx.clothes && idx.clothes.info) || '';
  const alarmsObj = d.alarm || {};
  const alarms = Array.isArray(alarmsObj) ? alarmsObj : Object.values(alarmsObj).filter(x => x && typeof x === 'object');

  let tip = clothes || '天气平稳，适合正常开展室内外学生活动';
  if (/雨|雷/.test(desc)) tip = '今日有降水，户外活动请提前备好室内备用场地并提醒学生带伞';
  else if (/雪/.test(desc)) tip = '今日降雪路滑，提醒晚归和外出同学注意交通安全与防寒保暖';
  else if (temp <= 5) tip = '气温较低，可在班级群顺手提醒同学们防寒添衣、宿舍安全用电';
  else if (temp >= 32) tip = '气温较高，户外文体活动请注意防暑降温与饮水保障';

  return enrichWeatherAlerts({
    ok: true,
    city,
    province,
    temp,
    feels: temp,
    hum,
    wind: windKmh,
    windPower,
    windDir: String(obs.wind_direction_name || ''),
    desc,
    icon: cls.icon,
    daily: daily.slice(0, 3),
    aqi,
    aqiLabel,
    uv,
    clothes,
    alarms,
    tip,
    source: 'tencent',
    updatedAt: new Date().toTimeString().slice(0, 5)
  });
}

async function fetchWeatherCached(rawCityInput, opts = {}) {
  const rawCity = String(rawCityInput || '北京').trim() || '北京';
  const cleanCity = rawCity.replace(/[市区县]$/, '');
  const coords = opts && opts.coords && typeof opts.coords.lat === 'number' && typeof opts.coords.lon === 'number' ? opts.coords : null;
  const cacheKey = coords ? `${cleanCity}@${coords.lat.toFixed(2)},${coords.lon.toFixed(2)}` : cleanCity;
  const now = Date.now();
  if (!opts.force && weatherCache.has(cacheKey)) {
    const hit = weatherCache.get(cacheKey);
    if (hit && (now - hit.ts) < 30 * 60 * 1000) return hit.data;
  }

  // Tier 1: Pure Domestic Direct (Tencent Weather PC API)
  try {
    const tw = await fetchTencentWeather(cleanCity);
    if (tw && tw.ok) {
      weatherCache.set(cacheKey, { ts: now, data: tw });
      return tw;
    }
  } catch (e) {}

  // Tier 2: Open-Meteo fallback
  try {
    let lat = coords ? coords.lat : undefined;
    let lon = coords ? coords.lon : undefined;
    let displayCity = cleanCity;
    if (typeof lat !== 'number' && CN_CITY_META[cleanCity]) {
      lat = CN_CITY_META[cleanCity][1];
      lon = CN_CITY_META[cleanCity][2];
    } else if (typeof lat !== 'number') {
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleanCity)}&count=1&language=zh&format=json`;
      const geo = await fetchJsonWithTimeout(geoUrl, 6000);
      if (geo && geo.results && geo.results[0]) {
        lat = geo.results[0].latitude;
        lon = geo.results[0].longitude;
        displayCity = geo.results[0].name || cleanCity;
      }
    }
    if (typeof lat === 'number' && typeof lon === 'number') {
      const fUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=3`;
      const data = await fetchJsonWithTimeout(fUrl, 6500);
      if (data && data.current) {
        const code = Number(data.current.weather_code || 0);
        const meta = WMO_MAP[code] || ['多云', '⛅'];
        const daily = [];
        if (data.daily && Array.isArray(data.daily.time)) {
          for (let i = 0; i < data.daily.time.length; i++) {
            const dc = Number((data.daily.weather_code || [])[i] || 0);
            const dm = WMO_MAP[dc] || ['多云', '⛅'];
            daily.push({
              date: data.daily.time[i],
              desc: dm[0],
              icon: dm[1],
              max: Math.round(Number((data.daily.temperature_2m_max || [])[i] || 0)),
              min: Math.round(Number((data.daily.temperature_2m_min || [])[i] || 0))
            });
          }
        }
        const temp = Math.round(Number(data.current.temperature_2m || 0));
        const feels = Math.round(Number(data.current.apparent_temperature || temp));
        const hum = Math.round(Number(data.current.relative_humidity_2m || 0));
        const wind = Math.round(Number(data.current.wind_speed_10m || 0));
        let tip = '天气平稳，适合正常开展室内外学生活动';
        if (/雨|雷/.test(meta[0])) tip = '今日有降水，户外活动请提前备好室内备用场地并提醒学生带伞';
        else if (/雪/.test(meta[0])) tip = '今日降雪路滑，提醒晚归和外出同学注意交通安全与防寒保暖';
        else if (temp <= 5) tip = '气温较低，可在班级群顺手提醒同学们防寒添衣、宿舍安全用电';
        else if (temp >= 32) tip = '气温较高，户外文体活动请注意防暑降温与饮水保障';
        const res = enrichWeatherAlerts({
          ok: true, city: displayCity, temp, feels, hum, wind,
          desc: meta[0], icon: meta[1], daily, tip,
          source: 'open-meteo',
          updatedAt: new Date().toTimeString().slice(0, 5)
        });
        weatherCache.set(cacheKey, { ts: now, data: res });
        return res;
      }
    }
  } catch (e) {}

  return { ok: false, error: '当前校园网或离线环境暂无法连接天气接口（点此重试）' };
}

/* ---------------- IPC ---------------- */
function registerIpc() {
  ipcMain.on('wb:load-data', (e) => { e.returnValue = readData(); });
  ipcMain.on('wb:save-data', (e, data) => {
    const ok = writeData(data);
    e.returnValue = ok;
    if (ok) {
      writeBackup();
      if (remoteCtrl && remoteCtrl.broadcastSse) {
        remoteCtrl.broadcastSse({ rev: Number(data._rev || lastKnownRev), source: 'desktop' });
      }
      clearTimeout(trayRefreshTimer);
      trayRefreshTimer = setTimeout(() => {
        updateTray();
        checkDueNotify(false);
      }, 600);
    }
  });
  ipcMain.handle('wb:save-data-async', async (e, payload) => {
    try {
      const incoming = payload && payload.data;
      const baseRev = payload && payload.baseRev;
      if (!incoming || typeof incoming !== 'object') return { ok: false, error: '无效数据' };
      const res = await mutateDataAtomically(async (disk) => {
        const { data: safeObj, merged } = mergeDesktopSaveWithDisk(incoming, disk, baseRev);
        return { replaceData: safeObj, merged };
      });
      if (res.ok) {
        writeBackup();
        if (remoteCtrl && remoteCtrl.broadcastSse) {
          remoteCtrl.broadcastSse({ rev: res.rev, source: 'desktop' });
        }
        clearTimeout(trayRefreshTimer);
        trayRefreshTimer = setTimeout(() => {
          updateTray();
          checkDueNotify(false);
        }, 600);
      }
      const mergedFromDisk = !!(res.result && res.result.merged);
      return {
        ok: res.ok,
        rev: res.rev,
        mergedFromDisk,
        mergedData: mergedFromDisk ? res.data : undefined
      };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:get-app-info', async () => ({
    version: APP_VERSION,
    dataDir,
    attachDir,
    isFallback: isFallbackDataDir,
    platform: process.platform,
    storageMode: (storageMeta && storageMeta.mode) || 'persistent',
    persistentDataDir: (storageMeta && storageMeta.persistentDataDir) || dataDir,
    portableDataDir: (storageMeta && storageMeta.portableDataDir) || '',
    autoMigratedFrom: (storageMeta && storageMeta.autoMigratedFrom) || '',
    upgradeBackupInfo: upgradeBackupInfo || null
  }));
  ipcMain.handle('wb:open-data-dir', async () => {
    try { await shell.openPath(dataDir); return { ok: true }; }
    catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });
  ipcMain.handle('wb:open-external', async (e, url) => {
    try {
      if (typeof url !== 'string' || !/^https?:\/\/.+/i.test(url.trim())) {
        return { ok: false, error: '仅支持打开 http:// 或 https:// 网址' };
      }
      await shell.openExternal(url.trim());
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  /* ---- Domestic IP City Detection & Live Weather Service (v1.0.3 A1) ---- */
  ipcMain.handle('wb:detect-city', async () => {
    try { return await detectCityByDomesticIp(); }
    catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });
  ipcMain.handle('wb:get-weather', async (e, payload) => {
    return await fetchWeatherCached(payload && payload.city, {
      coords: payload && payload.coords,
      force: !!(payload && payload.force)
    });
  });

  /* ---- Multi-file / ZIP / Notice ingestion ---- */
  ipcMain.handle('wb:pick-notice-files', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '选择上级活动通知文件或压缩包（支持多选）',
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: '常见通知与压缩包 (ZIP / Word / PDF / Excel / 文本)', extensions: ['zip', 'docx', 'pdf', 'xlsx', 'txt', 'md', 'doc', 'html', 'htm', 'png', 'jpg', 'jpeg', 'rar', '7z'] },
          { name: '所有文件', extensions: ['*'] }
        ]
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      return { ok: true, filePaths: r.filePaths, filePath: r.filePaths[0] };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:ingest-notice-bundle', async (e, payload) => {
    try {
      const filePaths = Array.isArray(payload && payload.filePaths) ? payload.filePaths.filter(Boolean) : [];
      const extraText = String((payload && payload.extraText) || '').trim();
      if (!filePaths.length && !extraText) return { ok: false, error: '请至少添加通知文件或粘贴通知文字' };

      let bundle = { combinedText: '', primaryName: '', attachments: [], fileManifest: [], warning: '' };
      if (filePaths.length) {
        bundle = await fileEngine.ingestFilesBundle(filePaths, attachDir);
      }

      // Combine pasted WeChat/QQ text (top priority!) + extracted file contents seamlessly
      const sections = [];
      if (extraText) {
        sections.push('【通知补充说明 / 微信QQ文字】\n' + extraText);
      }
      if (bundle.combinedText && bundle.combinedText.trim()) {
        sections.push('【导入文件与压缩包正文】\n' + bundle.combinedText.trim());
      }
      const mergedText = sections.join('\n\n');
      const primaryName = bundle.primaryName || (extraText ? '文字与文件联合导入' : '');
      const { parsed, aiError } = await runDualParse(mergedText, primaryName, payload && payload.preferAi, bundle.fileManifest);
      return {
        ok: true,
        parsed,
        attachments: bundle.attachments,
        attachment: bundle.attachments[0] || null,
        fileManifest: bundle.fileManifest,
        warning: bundle.warning || '',
        aiError
      };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:parse-notice-text', async (e, payload) => {
    try {
      const text = String((payload && payload.text) || '').trim();
      if (!text) return { ok: false, error: '通知内容为空' };
      const { parsed, aiError } = await runDualParse(text, (payload && payload.fileName) || '', payload && payload.preferAi, []);
      return { ok: true, parsed, aiError };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:append-activity-files', async (e, payload) => {
    try {
      const filePaths = Array.isArray(payload && payload.filePaths) ? payload.filePaths.filter(Boolean) : [];
      if (!filePaths.length) return { ok: false, error: '未选择附件' };
      const bundle = await fileEngine.ingestFilesBundle(filePaths, attachDir);
      return {
        ok: true,
        attachments: bundle.attachments,
        combinedText: bundle.combinedText,
        warning: bundle.warning || ''
      };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:merge-activity-update', async (e, payload) => {
    try {
      const activity = payload && payload.activity;
      if (!activity) return { ok: false, error: '缺少活动对象' };
      let text = String((payload && payload.updateText) || '').trim();
      let newAttachments = [];
      let warning = '';
      const filePaths = Array.isArray(payload && payload.filePaths) ? payload.filePaths.filter(Boolean) : [];
      if (filePaths.length) {
        const bundle = await fileEngine.ingestFilesBundle(filePaths, attachDir);
        newAttachments = bundle.attachments || [];
        warning = bundle.warning || '';
        if (bundle.combinedText) {
          text = text ? (text + '\n\n' + bundle.combinedText) : bundle.combinedText;
        }
      }
      if (!text && !newAttachments.length) return { ok: false, error: '请粘贴补充通知文字或拖入补充文件' };
      const { merged, aiError } = await runMergeUpdate(activity, text || '补充了活动附件材料');
      return { ok: true, merged, newAttachments, warning, aiError };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:generate-activity-material', async (e, payload) => {
    try {
      const activity = payload && payload.activity;
      const kind = (payload && payload.kind) || 'summary';
      if (!activity) return { ok: false, error: '缺少活动信息' };
      const aiCfg = readAiConfig();
      const d = readData();
      const students = (d && Array.isArray(d.students)) ? d.students : [];
      if (aiCfg.enabled && aiCfg.apiKey && aiCfg.baseUrl && aiCfg.model) {
        try {
          const r = await noticeParser.generateActivityMaterialWithAI(activity, kind, aiCfg, students);
          return { ok: true, text: r.text, engine: r.engine, privacyReport: r.privacyReport };
        } catch (err) {
          const fallback = noticeParser.generateActivityMaterialLocally(activity, kind);
          return { ok: true, text: fallback, engine: 'local', aiError: 'AI 生成失败（' + String((err && err.message) || err) + '），已改用本地模板生成' };
        }
      }
      return { ok: true, text: noticeParser.generateActivityMaterialLocally(activity, kind), engine: 'local' };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:export-activity-zip', async (e, payload) => {
    try {
      const a = payload && payload.activity;
      if (!a) return { ok: false, error: '缺少活动信息' };
      const safeTitle = String(a.title || '活动归档').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
      const r = await dialog.showSaveDialog(mainWindow, {
        title: '一键打包导出活动归档 ZIP',
        defaultPath: `${safeTitle}-归档包-${localDateStr(new Date())}.zip`,
        filters: [{ name: 'ZIP 归档压缩包', extensions: ['zip'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };

      const items = [];
      const summaryMd = noticeParser.generateActivityMaterialLocally(a, 'summary')
        + '\n\n---\n\n'
        + noticeParser.generateActivityMaterialLocally(a, 'plan')
        + (a.groupNotice ? '\n\n---\n\n## 群通知文案\n' + a.groupNotice : '')
        + (a.rawText ? '\n\n---\n\n## 原通知文本留档\n' + a.rawText : '');
      items.push({ name: `${safeTitle}/00_活动总览与总结.md`, data: Buffer.from('\uFEFF' + summaryMd, 'utf8') });

      const attList = Array.isArray(a.attachments) && a.attachments.length
        ? a.attachments
        : (a.attachment ? [a.attachment] : []);
      const usedNames = new Set();
      for (const att of attList) {
        if (!att || !att.relPath) continue;
        const full = path.join(attachDir, path.basename(att.relPath));
        if (!fs.existsSync(full)) continue;
        const catFolder = String(att.category || '附件材料').replace(/[\\/:*?"<>|]/g, '_');
        let fname = String(att.name || path.basename(full)).replace(/[\\/:*?"<>|]/g, '_');
        let entryPath = `${safeTitle}/${catFolder}/${fname}`;
        let k = 2;
        while (usedNames.has(entryPath.toLowerCase())) {
          const ext = path.extname(fname);
          const stem = fname.slice(0, fname.length - ext.length);
          entryPath = `${safeTitle}/${catFolder}/${stem}_${k}${ext}`;
          k++;
        }
        usedNames.add(entryPath.toLowerCase());
        items.push({ name: entryPath, data: fs.readFileSync(full) });
      }

      const zipBuf = fileEngine.buildZipBuffer(items);
      fs.writeFileSync(r.filePath, zipBuf);
      return { ok: true, path: r.filePath, count: items.length };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:open-attachment', async (e, relPath) => {
    try {
      if (!relPath || typeof relPath !== 'string') return { ok: false, error: '无附件记录' };
      const safeRel = path.basename(relPath);
      const fullPath = path.join(attachDir, safeRel);
      if (!fs.existsSync(fullPath)) return { ok: false, error: '附件文件不存在，可能已被移动' };
      const errMsg = await shell.openPath(fullPath);
      if (errMsg) return { ok: false, error: errMsg };
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:pick-files-for-rename', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '选择收到的学生作业/申请表文件（支持多选）',
        properties: ['openFile', 'multiSelections']
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      return { ok: true, filePaths: r.filePaths };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:batch-rename-files', async (e, payload) => {
    try {
      const filePaths = Array.isArray(payload && payload.filePaths) ? payload.filePaths : [];
      const students = Array.isArray(payload && payload.students) ? payload.students : [];
      const materialTag = (payload && payload.materialTag) || '';
      if (!filePaths.length) return { ok: false, error: '未选择待整理文件' };
      const outPick = await dialog.showOpenDialog(mainWindow, {
        title: '选择整理后规范命名文件的输出文件夹（原文件不会改动）',
        properties: ['openDirectory', 'createDirectory']
      });
      if (outPick.canceled || !outPick.filePaths || !outPick.filePaths.length) return { ok: false, canceled: true };
      const folderName = (materialTag ? materialTag.replace(/[\\/:*?"<>|]/g, '_') + '-' : '') + '规范整理-' + localDateStr(new Date());
      const outDir = path.join(outPick.filePaths[0], folderName);
      const res = fileEngine.batchRenameByRoster(filePaths, students, outDir, materialTag);
      if (res.matched.length) {
        try { shell.openPath(outDir); } catch (e2) {}
      }
      return res;
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  /* ---- AI config, test & assistant ---- */
  ipcMain.handle('wb:get-ai-config', async () => {
    const cfg = readAiConfig();
    return {
      enabled: cfg.enabled,
      provider: cfg.provider,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      reasoningEffort: cfg.reasoningEffort,
      pseudonymize: cfg.pseudonymize !== false,
      isLocalEndpoint: privacyGuard.isLocalAiEndpoint(cfg.baseUrl),
      hasKey: !!cfg.apiKey,
      apiKeyMasked: cfg.apiKey ? (cfg.apiKey.slice(0, 4) + '••••' + cfg.apiKey.slice(-4)) : '',
      sttUrl: cfg.sttUrl,
      sttModel: cfg.sttModel,
      hasSttKey: !!cfg.sttApiKey,
      sttApiKeyMasked: cfg.sttApiKey ? (cfg.sttApiKey.slice(0, 4) + '••••' + cfg.sttApiKey.slice(-4)) : ''
    };
  });

  ipcMain.handle('wb:save-ai-config', async (e, cfg) => {
    const prev = readAiConfig();
    const merged = Object.assign({}, prev, cfg || {});
    if (cfg && cfg.keepExistingKey && prev.apiKey) {
      merged.apiKey = prev.apiKey;
    }
    if (cfg && cfg.keepExistingSttKey && prev.sttApiKey) {
      merged.sttApiKey = prev.sttApiKey;
    }
    return writeAiConfig(merged);
  });

  ipcMain.handle('wb:test-ai-config', async (e, cfg) => {
    try {
      const prev = readAiConfig();
      const testCfg = {
        baseUrl: String((cfg && cfg.baseUrl) || prev.baseUrl || '').trim(),
        model: String((cfg && cfg.model) || prev.model || '').trim(),
        apiKey: (cfg && cfg.apiKey && String(cfg.apiKey).trim()) ? String(cfg.apiKey).trim() : prev.apiKey
      };
      return await noticeParser.testAiConnection(testCfg);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:ask-ai-assistant', async (e, payload) => {
    try {
      const aiCfg = readAiConfig();
      if (!aiCfg.apiKey || !aiCfg.baseUrl || !aiCfg.model) {
        return { ok: false, error: '请先在左侧「第三方 AI 设置」中填写 DeepSeek 等第三方 API Key' };
      }
      const d = readData();
      const students = (d && Array.isArray(d.students)) ? d.students : [];
      const res = await noticeParser.askAssistantWithAI(payload.question, payload.contextSummary, aiCfg, students);
      return { ok: true, reply: res.reply, engine: res.engine, elapsedMs: res.elapsedMs, privacyReport: res.privacyReport };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:ai-copilot-turn', async (e, payload) => {
    try {
      const aiCfg = readAiConfig();
      if (!aiCfg.apiKey || !aiCfg.baseUrl || !(aiCfg.model || (payload && payload.modelOverride))) {
        return { ok: false, error: '请先在左侧「第三方 AI 设置」中填写 DeepSeek 等 API Key 并保存' };
      }
      const d = readData();
      const catCfg = (payload && payload.catConfig) || (d && d.catConfig) || noticeParser.DEFAULT_CAT_CONFIG;
      return await noticeParser.runAiCopilotTurn(
        (payload && payload.messages) || [],
        (payload && payload.workspaceContext) || '',
        catCfg,
        aiCfg,
        {
          modelOverride: (payload && payload.modelOverride) || '',
          reasoningEffort: (payload && payload.reasoningEffort) || aiCfg.reasoningEffort || 'medium',
          attachments: (payload && payload.attachments) || [],
          workspaceData: d || {}
        }
      );
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:pick-ai-files', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '选择要发给 AI 副驾驶分析的文件（支持多选）',
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: '文档与压缩包 (Word / PDF / Excel / ZIP / CSV / TXT)', extensions: ['docx', 'pdf', 'xlsx', 'zip', 'csv', 'txt', 'md', 'json', 'html', 'htm'] },
          { name: '所有文件', extensions: ['*'] }
        ]
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      const files = await fileEngine.extractFilesForAi(r.filePaths);
      return { ok: true, files };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:read-ai-files', async (e, payload) => {
    try {
      const fps = Array.isArray(payload && payload.filePaths) ? payload.filePaths.filter(Boolean) : [];
      if (!fps.length) return { ok: false, error: '未检测到有效文件' };
      const files = await fileEngine.extractFilesForAi(fps);
      return { ok: true, files };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:transcribe-audio', async (e, payload) => {
    try {
      const aiCfg = readAiConfig();
      return await noticeParser.transcribeAudioWithAI(
        (payload && payload.audioBase64) || '',
        (payload && payload.mimeType) || 'audio/webm',
        aiCfg
      );
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:ai-debrief-report', async (e, payload) => {
    try {
      const aiCfg = readAiConfig();
      if (!aiCfg.apiKey || !aiCfg.baseUrl || !aiCfg.model) {
        return { ok: false, error: '请先在左侧「第三方 AI 设置」中填写 API Key 再使用 AI 润色述职报告' };
      }
      const d = readData();
      const students = (d && Array.isArray(d.students)) ? d.students : [];
      const r = await noticeParser.generateDebriefReportWithAI(
        (payload && payload.reportStats) || {},
        (payload && payload.periodLabel) || '本学期',
        aiCfg,
        students
      );
      return { ok: true, text: r.text, engine: r.engine, privacyReport: r.privacyReport };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  /* ---- Reminders & Mobile Webhook Push (A2) ---- */
  ipcMain.handle('wb:get-reminder-config', async () => {
    return reminderMgr ? reminderMgr.readConfigSafe() : null;
  });
  ipcMain.handle('wb:save-reminder-config', async (e, cfg) => {
    try {
      if (!reminderMgr) return { ok: false, error: '提醒引擎未初始化' };
      const saved = reminderMgr.writeConfig(cfg || {});
      return { ok: true, config: saved };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:test-reminder-push', async (e, cfg) => {
    try {
      if (!reminderMgr) return { ok: false, error: '提醒引擎未初始化' };
      return await reminderMgr.testPush(cfg || {});
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:check-reminders-now', async () => {
    try {
      if (!reminderMgr) return { ok: true, triggered: [] };
      const list = reminderMgr.checkOnce(new Date());
      return { ok: true, triggered: list };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  /* ---- Office Privacy Lock (B1) ---- */
  ipcMain.handle('wb:get-lock-config', async () => readLockConfigSafe());
  ipcMain.handle('wb:save-lock-config', async (e, cfg) => writeLockConfig(cfg || {}));
  ipcMain.handle('wb:verify-lock-pin', async (e, payload) => {
    const ok = verifyLockPin((payload && payload.pin) || '');
    return { ok };
  });

  /* ---- Backup, Roster (.xlsx / .csv) & PDF ---- */
  ipcMain.handle('wb:export', async (e, data) => {
    try {
      const d = new Date();
      const stamp = localDateStr(d) + '-' + ('0' + d.getHours()).slice(-2) + ('0' + d.getMinutes()).slice(-2);
      const r = await dialog.showSaveDialog(mainWindow, {
        title: '导出完整备份',
        defaultPath: '辅导员工作台备份-' + stamp + '.json',
        filters: [{ name: 'JSON 备份文件', extensions: ['json'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(r.filePath, JSON.stringify(data, null, 2), 'utf8');
      return { ok: true, path: r.filePath };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:import', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '导入 JSON 备份',
        properties: ['openFile'],
        filters: [{ name: 'JSON 备份文件', extensions: ['json'] }]
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      const raw = fs.readFileSync(r.filePaths[0], 'utf8');
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: '文件内容不对' };
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  /* ---- Full Migration Pack (Data + Attachments, Optional AES-256-GCM Encryption) ---- */
  ipcMain.handle('wb:export-migration-pack', async (e, payload) => {
    try {
      const data = (payload && payload.data) || readData() || {};
      const password = String((payload && payload.password) || '').trim();
      const d = new Date();
      const stamp = localDateStr(d) + '-' + ('0' + d.getHours()).slice(-2) + ('0' + d.getMinutes()).slice(-2);
      const ext = password ? 'wbpack' : 'zip';
      const r = await dialog.showSaveDialog(mainWindow, {
        title: password ? '导出加密全量迁移包（数据 + 全部附件）' : '导出全量迁移包（数据 + 全部附件 ZIP）',
        defaultPath: `辅导员工作台全量迁移包-${stamp}.${ext}`,
        filters: password
          ? [{ name: '加密全量迁移包 (.wbpack)', extensions: ['wbpack'] }]
          : [{ name: '全量迁移包 (.zip)', extensions: ['zip'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      return fileEngine.exportFullMigrationPack(data, attachDir, r.filePath, password);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:pick-migration-pack', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '选择全量迁移包 (.wbpack 或 .zip)',
        properties: ['openFile'],
        filters: [{ name: '工作台全量迁移包 (.wbpack / .zip)', extensions: ['wbpack', 'zip'] }]
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      const fp = r.filePaths[0];
      return {
        ok: true,
        filePath: fp,
        fileName: path.basename(fp),
        encrypted: fileEngine.isEncryptedMigrationFile(fp)
      };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:import-migration-pack', async (e, payload) => {
    try {
      const fp = payload && payload.filePath;
      if (!fp || !fs.existsSync(fp)) return { ok: false, error: '找不到指定的迁移包文件' };
      const res = fileEngine.importFullMigrationPack(fp, attachDir, (payload && payload.password) || '');
      if (res.ok && res.data) {
        createNamedSnapshot('before-migration');
        writeData(res.data);
        writeBackup();
        updateTray();
      }
      return res;
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  /* ---- 14-Day Backup Snapshots, Native .xlsx Export & Window Zoom (v1.1.0) ---- */
  ipcMain.handle('wb:list-backups', async () => ({
    ok: true,
    backups: listBackups(),
    current: summarizeDataObj(readData())
  }));
  ipcMain.handle('wb:create-snapshot', async (e, payload) => {
    return createNamedSnapshot((payload && payload.reason) || 'manual');
  });
  ipcMain.handle('wb:restore-backup', async (e, payload) => {
    return restoreBackup(payload && payload.filename);
  });
  ipcMain.handle('wb:export-xlsx', async (e, payload) => {
    try {
      const filename = String((payload && payload.filename) || ('导出表-' + localDateStr(new Date()) + '.xlsx'));
      const finalName = /\.xlsx$/i.test(filename) ? filename : (filename.replace(/\.[^.]+$/, '') + '.xlsx');
      const sheets = (payload && payload.sheets) || [];
      const r = await dialog.showSaveDialog(mainWindow, {
        title: '导出原生 Excel (.xlsx) 表格',
        defaultPath: finalName,
        filters: [{ name: 'Excel 工作簿 (.xlsx)', extensions: ['xlsx'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      const buf = fileEngine.buildXlsxBuffer(sheets);
      fs.writeFileSync(r.filePath, buf);
      return { ok: true, path: r.filePath, size: buf.length };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:set-zoom-factor', async (e, payload) => {
    try {
      const factor = Math.max(0.85, Math.min(1.35, Number(payload && payload.factor) || 1));
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.setZoomFactor(factor);
      }
      return { ok: true, factor };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  /* ---- v1.2.0 Student Submissions, Organized Vault, Smart Rename & Storage Governance ---- */
  ipcMain.handle('wb:get-storage-config', async () => {
    return { ok: true, config: submissionEngine.readStorageConfig(dataDir) };
  });
  ipcMain.handle('wb:pick-submission-root', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '选择学生提交材料存放根目录（建议选 D 盘或大容量本地目录）',
        properties: ['openDirectory', 'createDirectory']
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      const cfg = submissionEngine.writeStorageConfig(dataDir, { customSubmissionRoot: r.filePaths[0] });
      return { ok: true, config: cfg };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:reset-submission-root', async () => {
    try {
      const cfg = submissionEngine.writeStorageConfig(dataDir, { customSubmissionRoot: '' });
      return { ok: true, config: cfg };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:get-storage-stats', async (e, payload) => {
    try {
      const acts = (payload && Array.isArray(payload.activities)) ? payload.activities : ((readData() || {}).activities || []);
      return submissionEngine.getStorageStats(dataDir, acts);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:open-submission-dir', async (e, payload) => {
    try {
      const act = payload && payload.activity;
      const target = act
        ? submissionEngine.ensureActivityDirs(dataDir, act).baseDir
        : submissionEngine.getSubmissionRoot(dataDir);
      await shell.openPath(target);
      return { ok: true, path: target };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:open-submission-file', async (e, payload) => {
    try {
      const fp = payload && payload.absPath;
      if (!fp || !fs.existsSync(fp)) return { ok: false, error: '该文件已被清理或移动，无法直接打开' };
      const errMsg = await shell.openPath(fp);
      if (errMsg) return { ok: false, error: errMsg };
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  /* ---- v1.0.3 Inline Submission File Preview & Dual-Engine Pre-Auditor (B7 + N1) ---- */
  ipcMain.handle('wb:preview-submission-file', async (e, payload) => {
    try {
      const fp = String((payload && payload.absPath) || '');
      if (!fp || !fs.existsSync(fp)) return { ok: false, error: '该文件已被清理或移动' };
      const resolved = path.resolve(fp);
      const subRoot = path.resolve(submissionEngine.getSubmissionRoot(dataDir));
      const attRoot = path.resolve(attachDir);
      if (!resolved.startsWith(subRoot) && !resolved.startsWith(attRoot)) {
        return { ok: false, error: '出于安全限制，仅支持预览工作台归档目录内的材料文件' };
      }
      const st = fs.statSync(resolved);
      const name = path.basename(resolved);
      const ext = path.extname(name).toLowerCase();
      const imgMime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp' };
      if (imgMime[ext]) {
        if (st.size > 8 * 1024 * 1024) {
          return { ok: true, kind: 'unsupported', name, size: st.size, reason: '图片大于 8MB，请点击「系统默认打开」查看原图' };
        }
        const b64 = fs.readFileSync(resolved).toString('base64');
        return { ok: true, kind: 'image', name, size: st.size, dataUrl: `data:${imgMime[ext]};base64,${b64}` };
      }
      if (['.docx', '.pdf', '.xlsx', '.txt', '.md', '.csv', '.json', '.html', '.htm'].includes(ext)) {
        const buf = fs.readFileSync(resolved);
        const ex = await fileEngine.extractBufferText(buf, name);
        const fullText = String((ex && ex.text) || '').trim();
        const limit = 12000;
        return {
          ok: true,
          kind: 'text',
          name,
          size: st.size,
          text: fullText.slice(0, limit),
          truncated: fullText.length > limit,
          warning: (ex && ex.warning) || (fullText ? '' : '未能从该文档中提取出可识别文字（可能是纯图片扫描件）')
        };
      }
      return { ok: true, kind: 'unsupported', name, size: st.size, reason: `暂不支持应用内直接渲染 ${ext || '该'} 格式，请点击「系统默认打开」查看` };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:pre-audit-participant', async (e, payload) => {
    try {
      const act = payload && payload.activity;
      const part = payload && payload.participant;
      const useAi = !!(payload && payload.useAi);
      if (!act || !part) return { ok: false, error: '缺少活动或参选学生信息' };

      // Stage 1: Offline 6-dim fast audit (zero API cost)
      const offline = await submissionEngine.preAuditParticipantOffline(act, part);
      if (!useAi || !offline.extractedText) {
        return { ok: true, engine: 'offline', offline, level: offline.level, badge: offline.badge, issues: offline.issues, suggestedNote: offline.suggestedNote, fileDetails: offline.fileDetails };
      }

      // Stage 2: Optional AI compliance audit (strictly routed through privacyGuard!)
      const aiCfg = readAiConfig();
      if (!aiCfg.enabled || !aiCfg.apiKey || !aiCfg.baseUrl || !aiCfg.model) {
        return {
          ok: true,
          engine: 'offline',
          offline,
          level: offline.level,
          badge: offline.badge,
          issues: offline.issues,
          suggestedNote: offline.suggestedNote,
          fileDetails: offline.fileDetails,
          aiNotice: '未配置第三方 AI，已为您完成 6 维本地离线体检'
        };
      }
      const d = readData();
      const students = (d && Array.isArray(d.students)) ? d.students : [];
      try {
        const aiRes = await noticeParser.preAuditSubmissionWithAI(act, part, offline.extractedText, aiCfg, students);
        const mergedIssues = offline.issues.concat((aiRes.issues || []).filter(x => !offline.issues.includes(x)));
        const rank = { green: 0, yellow: 1, red: 2 };
        const finalLevel = (rank[aiRes.level] || 0) > (rank[offline.level] || 0) ? aiRes.level : offline.level;
        const finalBadge = finalLevel === 'green' ? '🟢 AI+离线双审通过' : (finalLevel === 'yellow' ? '🟡 建议人工复核' : '🔴 发现合规/缺漏问题');
        return {
          ok: true,
          engine: 'hybrid',
          offline,
          ai: aiRes,
          level: finalLevel,
          badge: finalBadge,
          summary: aiRes.summary || '',
          issues: mergedIssues,
          suggestedNote: aiRes.suggestedNote || offline.suggestedNote,
          fileDetails: offline.fileDetails,
          privacyReport: aiRes.privacyReport
        };
      } catch (aiErr) {
        return {
          ok: true,
          engine: 'offline',
          offline,
          level: offline.level,
          badge: offline.badge,
          issues: offline.issues,
          suggestedNote: offline.suggestedNote,
          fileDetails: offline.fileDetails,
          aiNotice: 'AI 复审暂不可用（' + String((aiErr && aiErr.message) || aiErr) + '），已展示 6 维离线预审结果'
        };
      }
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:review-submission', async (e, payload) => {
    try {
      const act = payload && payload.activity;
      const part = payload && payload.participant;
      const status = (payload && payload.status) || 'pending';
      const movedRes = submissionEngine.syncParticipantFilesOnReview(dataDir, act, part, status);
      return { ok: true, moved: movedRes.moved, participant: part };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:reapply-naming-rule', async (e, payload) => {
    try {
      const act = payload && payload.activity;
      const studentsList = (payload && payload.students) || [];
      const res = submissionEngine.reapplyNamingRule(dataDir, act, studentsList);
      return Object.assign(res, { participantsList: (act && act.participantsList) || [] });
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:pick-offline-submissions', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '选择线下收集的学生材料文件（支持多选，自动匹配学号/姓名并按活动规则重命名）',
        properties: ['openFile', 'multiSelections']
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      return { ok: true, filePaths: r.filePaths };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:ingest-offline-submissions', async (e, payload) => {
    try {
      const act = payload && payload.activity;
      const filePaths = (payload && payload.filePaths) || [];
      const studentsList = (payload && payload.students) || [];
      const slotName = (payload && payload.slotName) || '';
      return submissionEngine.ingestOfflineFilesForActivity(dataDir, act, filePaths, studentsList, slotName);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:export-approved-zip', async (e, payload) => {
    try {
      const act = payload && payload.activity;
      const safeTitle = submissionEngine.sanitizeSegment((act && act.title) || '活动', 32);
      const r = await dialog.showSaveDialog(mainWindow, {
        title: '打包导出「审核通过」的学生规范材料 ZIP',
        defaultPath: `${safeTitle}-审核通过材料-${localDateStr(new Date())}.zip`,
        filters: [{ name: 'ZIP 归档压缩包', extensions: ['zip'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      return submissionEngine.exportApprovedZip(dataDir, act, r.filePath);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:cleanup-activity-submissions', async (e, payload) => {
    try {
      const act = payload && payload.activity;
      const mode = (payload && payload.mode) || 'rejected_only';
      return submissionEngine.cleanupActivityFiles(dataDir, act, mode);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:get-submit-share-info', async (e, payload) => {
    try {
      return await remoteCtrl.getSubmitShareInfo(payload && payload.code);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  /* ---- v1.0.4 Newsroom: 3-Review Auditor, AI/Local 4-Format Writer, Image Vault & Native .docx Export ---- */
  ipcMain.handle('wb:audit-news-article', async (e, payload) => {
    try {
      const d = readData() || {};
      const article = (payload && payload.article) || {};
      const leaders = (payload && Array.isArray(payload.leaders)) ? payload.leaders : (d.newsLeaders || []);
      const students = (payload && Array.isArray(payload.students)) ? payload.students : (d.students || []);
      return newsEngine.auditNewsArticle(article, leaders, students);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:generate-news-article', async (e, payload) => {
    try {
      const input = (payload && payload.input) || {};
      const preferAi = !(payload && payload.preferAi === false);
      const aiCfg = readAiConfig();
      const d = readData() || {};
      const students = Array.isArray(d.students) ? d.students : [];
      if (preferAi && aiCfg.enabled && aiCfg.apiKey && aiCfg.baseUrl && aiCfg.model) {
        try {
          return await noticeParser.generateNewsArticleWithAI(input, aiCfg, students);
        } catch (aiErr) {
          const fb = newsEngine.buildLocalNewsDraft(input);
          fb.aiError = 'AI 采编暂不可用（' + String((aiErr && aiErr.message) || aiErr) + '），已为您生成本地规范稿件';
          return fb;
        }
      }
      return newsEngine.buildLocalNewsDraft(input);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:polish-news-article', async (e, payload) => {
    try {
      const article = (payload && payload.article) || {};
      const mode = (payload && payload.mode) || 'polish';
      const targetFormat = (payload && payload.targetFormat) || article.format || 'official';
      const extraHint = String((payload && payload.extraHint) || '').trim();
      const aiCfg = readAiConfig();
      const d = readData() || {};
      const students = Array.isArray(d.students) ? d.students : [];
      if (aiCfg.enabled && aiCfg.apiKey && aiCfg.baseUrl && aiCfg.model) {
        try {
          return await noticeParser.polishNewsWithAI(article, mode, targetFormat, extraHint, aiCfg, students);
        } catch (aiErr) {
          if (mode === 'convert') {
            const fb = newsEngine.buildLocalNewsDraft({
              activityTitle: article.title,
              scene: article.scene,
              format: targetFormat,
              eventDate: article.eventDate,
              highlights: article.content
            });
            fb.aiError = 'AI 转换暂不可用（' + String((aiErr && aiErr.message) || aiErr) + '），已使用本地模板转换';
            return fb;
          }
          return { ok: false, error: 'AI 润色失败：' + String((aiErr && aiErr.message) || aiErr) };
        }
      }
      if (mode === 'convert') {
        const fb = newsEngine.buildLocalNewsDraft({
          activityTitle: article.title,
          scene: article.scene,
          format: targetFormat,
          eventDate: article.eventDate,
          highlights: article.content
        });
        fb.aiError = '当前未配置第三方 AI Key，已使用本地离线引擎完成口径转换';
        return fb;
      }
      return { ok: false, error: '深度 AI 润色需先在「第三方 AI 设置」中配置 DeepSeek 等 API Key（本地离线口径转换与三审三校排雷可免 Key 直接使用）' };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:pick-news-images', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '选择新闻稿活动现场照片（支持多选，自动压缩至适合微信发送的清晰体积）',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: '现场图片 (JPG / PNG / WebP)', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'] }]
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      const items = [];
      for (const fp of r.filePaths.slice(0, 12)) {
        try {
          const st = fs.statSync(fp);
          if (st.size > 30 * 1024 * 1024) continue;
          const ext = path.extname(fp).toLowerCase();
          const mime = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg');
          const b64 = fs.readFileSync(fp).toString('base64');
          items.push({ name: path.basename(fp), size: st.size, dataUrl: `data:${mime};base64,${b64}` });
        } catch (e1) {}
      }
      return { ok: true, items };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:save-news-image', async (e, payload) => {
    try {
      return newsEngine.saveNewsImageDataUrl(newsMediaDir, payload && payload.dataUrl, payload && payload.origName);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:read-news-image', async (e, payload) => {
    try {
      return newsEngine.readNewsImageAsDataUrl(newsMediaDir, payload && payload.relPath);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:delete-news-image', async (e, payload) => {
    try {
      const safe = path.basename(String((payload && payload.relPath) || ''));
      if (!safe) return { ok: false };
      const fp = path.join(newsMediaDir, safe);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:export-news-docx', async (e, payload) => {
    try {
      const art = (payload && payload.article) || {};
      const safeTitle = String(art.title || '学院新闻通稿').replace(/[\\/:*?"<>|]/g, '_').slice(0, 42);
      const r = await dialog.showSaveDialog(mainWindow, {
        title: '导出规范公文排版新闻稿 Word (.docx)',
        defaultPath: `${safeTitle}-${localDateStr(new Date())}.docx`,
        filters: [{ name: 'Word 文档 (.docx)', extensions: ['docx'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      const buf = newsEngine.buildNewsDocxBuffer(art, newsMediaDir);
      fs.writeFileSync(r.filePath, buf);
      try { shell.openPath(r.filePath); } catch (e2) {}
      return { ok: true, path: r.filePath, size: buf.length };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  /* ---- v1.0.5 Storage Auto-Inheritance, Legacy Import, Mode Toggle & Release Update Check ---- */
  ipcMain.handle('wb:pick-legacy-folder', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '选择旧版本工作台文件夹（例如 辅导员工作台-v1.0.4 或其中的 data 目录）',
        properties: ['openDirectory']
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      return storageMigration.inspectLegacyFolder(r.filePaths[0]);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:import-legacy-folder', async (e, payload) => {
    try {
      const folderPath = payload && payload.folderPath;
      const includeConfigs = !(payload && payload.includeConfigs === false);
      const res = storageMigration.importFromLegacyFolder(folderPath, dataDir, { includeConfigs });
      if (res.ok) {
        updateTray();
        if (reminderMgr) reminderMgr.start();
      }
      return res;
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:toggle-portable-mode', async (e, payload) => {
    try {
      if (!storageMeta) return { ok: false, error: '存储元信息未就绪' };
      return storageMigration.togglePortableMode({
        appBaseDir: storageMeta.appBaseDir,
        persistentDataDir: storageMeta.persistentDataDir,
        enablePortable: !!(payload && payload.enablePortable),
        copyCurrentData: !(payload && payload.copyCurrentData === false)
      });
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:check-update', async () => {
    return storageMigration.checkGithubReleaseUpdate(APP_VERSION);
  });

  /* ---- v1.0.5 Activity Full-Lifecycle Ops (SOP / Enroll / 15s Check-in / Judge / Expense / Credits / Mega-ZIP) ---- */
  ipcMain.handle('wb:get-portal-share-info', async (e, payload) => {
    try {
      const kind = (payload && payload.kind) || 'submit';
      const code = (payload && payload.code) || '';
      let queryStr = String((payload && payload.query) || '');
      let tokenInfo = null;
      if (kind === 'checkin' && payload && payload.secret) {
        tokenInfo = activityOpsEngine.generateCheckinToken(payload.secret, payload.rotateSec || 15);
        queryStr = `t=${encodeURIComponent(tokenInfo.token)}`;
      }
      const info = await remoteCtrl.getPortalShareInfo(kind, code, queryStr);
      return Object.assign({}, info, { tokenInfo });
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:get-sop-blueprints', async () => ({ ok: true, blueprints: activityOpsEngine.SOP_BLUEPRINTS }));

  ipcMain.handle('wb:generate-sop-steps', async (e, payload) => {
    return activityOpsEngine.generateSopChecklist(
      payload && payload.blueprintId,
      payload && payload.eventDate,
      (payload && payload.customBlueprints) || []
    );
  });

  ipcMain.handle('wb:draw-random-order', async (e, payload) => {
    return activityOpsEngine.drawRandomOrder((payload && payload.items) || []);
  });

  ipcMain.handle('wb:export-insurance-xlsx', async (e, payload) => {
    try {
      const act = (payload && payload.activity) || {};
      const stus = (payload && payload.students) || (readData() || {}).students || [];
      const safe = String(act.title || '活动').replace(/[\\/:*?"<>|]/g, '_').slice(0, 36);
      const r = await dialog.showSaveDialog(mainWindow, {
        title: '导出活动意外险投保名单 (.xlsx)',
        defaultPath: `意外险投保名单_${safe}_${localDateStr(new Date())}.xlsx`,
        filters: [{ name: 'Excel 工作簿 (.xlsx)', extensions: ['xlsx'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      const buf = activityOpsEngine.buildInsuranceXlsxBuffer(act, stus);
      fs.writeFileSync(r.filePath, buf);
      return { ok: true, path: r.filePath, size: buf.length };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:export-activity-ops-xlsx', async (e, payload) => {
    try {
      const act = (payload && payload.activity) || {};
      const kind = (payload && payload.kind) || 'checkin';
      const stus = (payload && payload.students) || (readData() || {}).students || [];
      const safe = String(act.title || '活动').replace(/[\\/:*?"<>|]/g, '_').slice(0, 36);
      const labels = { checkin: '报名与签到汇总', judge: '评委打分排名榜', expense: '活动经费决算明细', credits: '二课学分与综测结算' };
      const r = await dialog.showSaveDialog(mainWindow, {
        title: `导出${labels[kind] || '活动台账'} (.xlsx)`,
        defaultPath: `${labels[kind] || '活动台账'}_${safe}_${localDateStr(new Date())}.xlsx`,
        filters: [{ name: 'Excel 工作簿 (.xlsx)', extensions: ['xlsx'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      let buf;
      if (kind === 'judge') buf = activityOpsEngine.buildJudgeLeaderboardXlsx(act);
      else if (kind === 'expense') buf = activityOpsEngine.buildExpenseLedgerXlsx(act);
      else if (kind === 'credits') buf = activityOpsEngine.buildCreditsXlsx(act, stus);
      else buf = activityOpsEngine.buildCheckinXlsxBuffer(act);
      fs.writeFileSync(r.filePath, buf);
      return { ok: true, path: r.filePath, size: buf.length };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:pick-expense-receipt', async (e, payload) => {
    try {
      const actId = (payload && payload.actId) || 'act';
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '选择活动电子发票 / 支付截图 / 消费明细',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: '发票与凭证 (PDF / 图片)', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp'] }]
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      const saved = [];
      for (const fp of r.filePaths.slice(0, 10)) {
        const buf = fs.readFileSync(fp);
        if (buf.length > 25 * 1024 * 1024) continue;
        const res = activityOpsEngine.saveExpenseReceipt(receiptsRootDir, actId, { origName: path.basename(fp), buffer: buf });
        if (res.ok) saved.push(Object.assign(res, { origName: path.basename(fp) }));
      }
      return { ok: true, files: saved };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:open-expense-receipt', async (e, payload) => {
    try {
      const rel = String((payload && payload.relPath) || '').replace(/\.\./g, '');
      const full = path.join(receiptsRootDir, rel);
      if (!fs.existsSync(full)) return { ok: false, error: '找不到该票据文件' };
      await shell.openPath(full);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:export-inspection-mega-zip', async (e, payload) => {
    try {
      const d = readData() || {};
      const act = (payload && payload.activity) || {};
      const stus = (payload && payload.students) || d.students || [];
      const news = (payload && payload.newsArticles) || d.newsArticles || [];
      const built = activityOpsEngine.buildInspectionArchiveZip({
        activity: act,
        students: stus,
        newsArticles: news,
        attachDir,
        newsMediaDir,
        receiptsRoot: receiptsRootDir
      });
      const r = await dialog.showSaveDialog(mainWindow, {
        title: '保存迎检结项终极大礼包 (.zip)',
        defaultPath: built.fileName,
        filters: [{ name: 'ZIP 归档包 (.zip)', extensions: ['zip'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(r.filePath, built.buffer);
      try { shell.showItemInFolder(r.filePath); } catch (e2) {}
      return { ok: true, path: r.filePath, fileCount: built.fileCount, size: built.buffer.length };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  /* ---- v1.0.5 Campus Ops: Academic Warning, Award/Eval, DOCX Mail-Merge, Dorm Photos, Emergency SOP & Notice Ack ---- */
  ipcMain.handle('wb:pick-grades-file', async (e, payload) => {
    try {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '选择教务系统导出的本科生成绩单 (.xlsx / .csv)',
        properties: ['openFile'],
        filters: [{ name: '成绩单表格 (Excel / CSV)', extensions: ['xlsx', 'csv', 'tsv', 'txt'] }]
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      return campusOpsEngine.parseGradesFromFile(r.filePaths[0], (payload && payload.defaultSemester) || '');
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:export-academic-warning-xlsx', async (e, payload) => {
    try {
      const analysis = campusOpsEngine.analyzeAcademicWarnings(
        (payload && payload.gradeRecords) || [],
        (payload && payload.students) || [],
        (payload && payload.thresholds) || {}
      );
      const r = await dialog.showSaveDialog(mainWindow, {
        title: '导出学业预警汇总台账 (.xlsx)',
        defaultPath: `学业预警汇总台账_${localDateStr(new Date())}.xlsx`,
        filters: [{ name: 'Excel 工作簿 (.xlsx)', extensions: ['xlsx'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      const buf = campusOpsEngine.buildAcademicWarningXlsx(analysis);
      fs.writeFileSync(r.filePath, buf);
      return { ok: true, path: r.filePath, size: buf.length };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:export-award-files', async (e, payload) => {
    try {
      const project = (payload && payload.project) || {};
      const allProjects = (payload && payload.allProjects) || [];
      const academicAnalysis = (payload && payload.academicAnalysis) || null;
      const mode = (payload && payload.mode) || 'internal_xlsx';
      const opts = (payload && payload.opts) || {};
      const ranked = campusOpsEngine.computeAwardRanking(project, allProjects, academicAnalysis);
      const safe = String(project.title || '奖助评优').replace(/[\\/:*?"<>|]/g, '_').slice(0, 36);
      const isDocx = mode === 'public_docx';
      const label = mode === 'internal_xlsx' ? '内部评审汇总版' : (isDocx ? '合规脱敏公示稿' : '脱敏公示表');
      const r = await dialog.showSaveDialog(mainWindow, {
        title: `导出${label}`,
        defaultPath: `${safe}_${label}_${localDateStr(new Date())}.${isDocx ? 'docx' : 'xlsx'}`,
        filters: [isDocx ? { name: 'Word 文档 (.docx)', extensions: ['docx'] } : { name: 'Excel 工作簿 (.xlsx)', extensions: ['xlsx'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      const buf = isDocx
        ? campusOpsEngine.buildAwardPublicDocx(project, ranked, opts)
        : (mode === 'public_xlsx' ? campusOpsEngine.buildAwardPublicXlsx(project, ranked, opts) : campusOpsEngine.buildAwardInternalXlsx(project, ranked));
      fs.writeFileSync(r.filePath, buf);
      try { shell.openPath(r.filePath); } catch (e2) {}
      return { ok: true, path: r.filePath, size: buf.length };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:get-doc-templates', async () => {
    const customList = [];
    try {
      fs.mkdirSync(docTemplatesDir, { recursive: true });
      for (const fn of fs.readdirSync(docTemplatesDir)) {
        if (/\.docx$/i.test(fn)) {
          const st = fs.statSync(path.join(docTemplatesDir, fn));
          customList.push({ id: 'custom:' + fn, name: fn.replace(/\.docx$/i, ''), fileName: fn, size: st.size, custom: true });
        }
      }
    } catch (e) {}
    return { ok: true, builtins: campusOpsEngine.BUILTIN_DOC_TEMPLATES, customs: customList };
  });

  ipcMain.handle('wb:upload-custom-docx-template', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '导入自定义 Word 公文/证书模板 (.docx，内含 {{姓名}} 等占位符)',
        properties: ['openFile'],
        filters: [{ name: 'Word 模板 (.docx)', extensions: ['docx'] }]
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      const src = r.filePaths[0];
      const origName = path.basename(src);
      fs.mkdirSync(docTemplatesDir, { recursive: true });
      const safeName = origName.replace(/[\\/:*?"<>|]/g, '_');
      fs.copyFileSync(src, path.join(docTemplatesDir, safeName));
      return { ok: true, id: 'custom:' + safeName, fileName: safeName, name: safeName.replace(/\.docx$/i, '') };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:batch-generate-docx', async (e, payload) => {
    try {
      const tplId = String((payload && payload.templateId) || 'tpl_enroll_cert');
      let customBuf = null;
      if (tplId.startsWith('custom:')) {
        const fn = path.basename(tplId.slice(7));
        const fp = path.join(docTemplatesDir, fn);
        if (!fs.existsSync(fp)) return { ok: false, error: '找不到该自定义模板文件' };
        customBuf = fs.readFileSync(fp);
      }
      const res = campusOpsEngine.batchGenerateDocxZip({
        templateId: tplId.startsWith('custom:') ? '' : tplId,
        customTemplateBuf: customBuf,
        filePattern: (payload && payload.filePattern) || '',
        students: (payload && payload.students) || [],
        extra: (payload && payload.extra) || {}
      });
      const r = await dialog.showSaveDialog(mainWindow, {
        title: res.single ? '保存套打 Word 文档 (.docx)' : `保存批量套打压缩包（共 ${res.count} 份 .docx）`,
        defaultPath: res.fileName,
        filters: [res.single ? { name: 'Word 文档 (.docx)', extensions: ['docx'] } : { name: 'ZIP 压缩包 (.zip)', extensions: ['zip'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(r.filePath, res.buffer);
      try { shell.showItemInFolder(r.filePath); } catch (e2) {}
      return { ok: true, path: r.filePath, count: res.count, size: res.buffer.length };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:save-dorm-photo', async (e, payload) => {
    try {
      return campusOpsEngine.saveDormPhotoDataUrl(dormMediaDir, payload && payload.dataUrl, payload && payload.origName);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:read-dorm-photo', async (e, payload) => {
    try {
      return newsEngine.readNewsImageAsDataUrl(dormMediaDir, payload && payload.relPath);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:export-dorm-ledger', async (e, payload) => {
    try {
      const records = (payload && payload.records) || [];
      const students = (payload && payload.students) || [];
      const fmt = (payload && payload.format) || 'xlsx';
      const batchTitle = (payload && payload.title) || '辅导员深入宿舍走访迎检台账';
      const coverage = campusOpsEngine.computeDormCoverage(records, students);
      const isDocx = fmt === 'docx';
      const r = await dialog.showSaveDialog(mainWindow, {
        title: isDocx ? '导出含现场照宿舍走访迎检 Word (.docx)' : '导出宿舍走访迎检 Excel (.xlsx)',
        defaultPath: `${batchTitle}_${localDateStr(new Date())}.${isDocx ? 'docx' : 'xlsx'}`,
        filters: [isDocx ? { name: 'Word 文档 (.docx)', extensions: ['docx'] } : { name: 'Excel 工作簿 (.xlsx)', extensions: ['xlsx'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      const buf = isDocx
        ? campusOpsEngine.buildDormInspectionDocx(records, dormMediaDir, batchTitle)
        : campusOpsEngine.buildDormInspectionXlsx(records, coverage);
      fs.writeFileSync(r.filePath, buf);
      try { shell.openPath(r.filePath); } catch (e2) {}
      return { ok: true, path: r.filePath, size: buf.length };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:get-emergency-sops', async () => ({ ok: true, sops: campusOpsEngine.EMERGENCY_SOPS }));

  ipcMain.handle('wb:export-emergency-docx', async (e, payload) => {
    try {
      const emCase = (payload && payload.emCase) || {};
      const collegeName = (payload && payload.collegeName) || '学院学生工作办公室';
      const safe = String(emCase.title || '突发事件').replace(/[\\/:*?"<>|]/g, '_').slice(0, 36);
      const r = await dialog.showSaveDialog(mainWindow, {
        title: '导出规范时间轴《突发事件处置经过与情况说明.docx》',
        defaultPath: `情况说明_${safe}_${localDateStr(new Date())}.docx`,
        filters: [{ name: 'Word 文档 (.docx)', extensions: ['docx'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      const buf = campusOpsEngine.buildEmergencyReportDocx(emCase, collegeName);
      fs.writeFileSync(r.filePath, buf);
      try { shell.openPath(r.filePath); } catch (e2) {}
      return { ok: true, path: r.filePath, size: buf.length };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:export-notice-ack-xlsx', async (e, payload) => {
    try {
      const notice = (payload && payload.notice) || {};
      const stus = (payload && payload.students) || [];
      const safe = String(notice.title || '重要通知').replace(/[\\/:*?"<>|]/g, '_').slice(0, 36);
      const r = await dialog.showSaveDialog(mainWindow, {
        title: '导出学生重要通知电子签收表 (.xlsx)',
        defaultPath: `知情签收表_${safe}_${localDateStr(new Date())}.xlsx`,
        filters: [{ name: 'Excel 工作簿 (.xlsx)', extensions: ['xlsx'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      const buf = campusOpsEngine.buildNoticeAckXlsx(notice, stus);
      fs.writeFileSync(r.filePath, buf);
      return { ok: true, path: r.filePath, size: buf.length };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:export-text', async (e, payload) => {
    try {
      const filename = (payload && payload.filename) || '导出表.csv';
      const content = String((payload && payload.content) || '');
      const withBom = payload && payload.bom !== false;
      const ext = path.extname(filename).replace(/^\./, '') || 'csv';
      const r = await dialog.showSaveDialog(mainWindow, {
        title: '导出表格 / 文本',
        defaultPath: filename,
        filters: ext === 'csv'
          ? [{ name: 'Excel 兼容 CSV 表格', extensions: ['csv'] }]
          : [{ name: '文本文件', extensions: [ext, 'txt'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(r.filePath, (withBom ? '\uFEFF' : '') + content, 'utf8');
      return { ok: true, path: r.filePath };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:import-roster-file', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: '导入班级花名册（直接支持 Excel .xlsx / CSV / TXT）',
        properties: ['openFile'],
        filters: [
          { name: 'Excel / CSV 花名册', extensions: ['xlsx', 'csv', 'tsv', 'txt'] },
          { name: '所有文件', extensions: ['*'] }
        ]
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      return fileEngine.readRosterFile(r.filePaths[0]);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:read-roster-by-path', async (e, payload) => {
    try {
      const fp = payload && payload.filePath;
      if (!fp || !fs.existsSync(fp)) return { ok: false, error: '找不到该花名册文件' };
      return fileEngine.readRosterFile(fp);
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('wb:print-html-pdf', async (e, payload) => {
    let win = null;
    try {
      const filename = (payload && payload.filename) || ('辅导员台账-' + localDateStr(new Date()) + '.pdf');
      const htmlContent = String((payload && payload.htmlContent) || '');
      const r = await dialog.showSaveDialog(mainWindow, {
        title: '导出规范打印版 PDF',
        defaultPath: filename,
        filters: [{ name: 'PDF 文档', extensions: ['pdf'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };

      win = new BrowserWindow({
        show: false,
        width: 900,
        height: 1200,
        webPreferences: { contextIsolation: true, nodeIntegration: false }
      });
      await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(htmlContent));
      const pdfBuf = await win.webContents.printToPDF({
        printBackground: true,
        margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 },
        pageSize: 'A4'
      });
      fs.writeFileSync(r.filePath, pdfBuf);
      try { shell.openPath(r.filePath); } catch (e2) {}
      return { ok: true, path: r.filePath };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    } finally {
      if (win && !win.isDestroyed()) win.destroy();
    }
  });

  /* ---- Remote Mobile Control & Auto Launch ---- */
  ipcMain.handle('wb:remote-status', async () => {
    return remoteCtrl.getRemoteStatus();
  });
  ipcMain.handle('wb:remote-save-config', async (e, cfg) => {
    remoteCtrl.writeRemoteConfig(cfg);
    return remoteCtrl.getRemoteStatus();
  });
  ipcMain.handle('wb:remote-start-tunnel', async (e, opts) => {
    const r = await remoteCtrl.startPublicTunnel(opts || {});
    const status = await remoteCtrl.getRemoteStatus();
    return Object.assign({}, r, { status });
  });
  ipcMain.handle('wb:remote-stop-tunnel', async () => {
    remoteCtrl.stopPublicTunnel();
    return remoteCtrl.getRemoteStatus();
  });
  ipcMain.handle('wb:import-cloudflared-bin', async () => {
    try {
      const r = await dialog.showOpenDialog(mainWindow, {
        title: process.platform === 'win32' ? '选择已下载的 cloudflared.exe 程序' : '选择已下载的 cloudflared 可执行文件',
        properties: ['openFile'],
        filters: process.platform === 'win32'
          ? [{ name: '可执行文件 (.exe)', extensions: ['exe'] }, { name: '所有文件', extensions: ['*'] }]
          : [{ name: '所有文件', extensions: ['*'] }]
      });
      if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
      const src = r.filePaths[0];
      const binDir = path.join(dataDir, 'bin');
      fs.mkdirSync(binDir, { recursive: true });
      const dst = path.join(binDir, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
      fs.copyFileSync(src, dst);
      if (process.platform !== 'win32') {
        try { fs.chmodSync(dst, 0o755); } catch (e2) {}
      }
      const status = await remoteCtrl.getRemoteStatus();
      return { ok: true, path: dst, status };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('wb:remote-revoke-sessions', async (e, payload) => {
    remoteCtrl.revokeAllSessions(!!(payload && payload.rotateQr));
    return remoteCtrl.getRemoteStatus();
  });
  ipcMain.handle('wb:get-auto-launch', async () => ({
    supported: process.defaultApp !== true,
    enabled: getAutoLaunchStatus()
  }));
  ipcMain.handle('wb:set-auto-launch', async (e, payload) => {
    try {
      const enabled = !!(payload && payload.enabled);
      if (process.defaultApp === true) {
        return { ok: false, error: '开发调试模式不支持设置开机自启，请使用正式打包版开启' };
      }
      app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: false });
      return { ok: true, enabled: getAutoLaunchStatus() };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
}

/* ---------------- 启动 ---------------- */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    if (process.platform === 'darwin' && app.dock) {
      try { app.dock.setIcon(nativeImage.createFromPath(iconPath)); } catch (e) {}
    }
    try {
      session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
        if (permission === 'media' || permission === 'audioCapture' || permission === 'clipboard-read') {
          callback(true);
        } else {
          callback(false);
        }
      });
    } catch (e) {}
    dataDir = resolveDataDir();
    upgradeBackupInfo = storageMigration.ensureUpgradeSafetyBackup(dataDir, APP_VERSION);
    dataFile = path.join(dataDir, 'workbench-data.json');
    backupDir = path.join(dataDir, 'backups');
    attachDir = path.join(dataDir, 'attachments');
    newsMediaDir = path.join(dataDir, 'news-media');
    dormMediaDir = path.join(dataDir, 'dorm-media');
    receiptsRootDir = path.join(dataDir, 'activity-receipts');
    docTemplatesDir = path.join(dataDir, 'doc-templates');
    aiConfigFile = path.join(dataDir, 'ai-config.json');
    lockConfigFile = path.join(dataDir, 'lock-config.json');
    windowStateFile = path.join(dataDir, 'window-state.json');
    fs.mkdirSync(attachDir, { recursive: true });
    fs.mkdirSync(newsMediaDir, { recursive: true });
    fs.mkdirSync(dormMediaDir, { recursive: true });
    fs.mkdirSync(receiptsRootDir, { recursive: true });
    fs.mkdirSync(docTemplatesDir, { recursive: true });

    reminderMgr = createReminderManager({
      getDataDir: () => dataDir,
      readData,
      onTrigger: (alert) => {
        if (Notification.isSupported()) {
          try {
            const n = new Notification({
              title: alert.title || (APP_NAME + ' · 提醒'),
              body: alert.body || '',
              icon: iconPath,
              urgency: alert.urgent ? 'critical' : 'normal'
            });
            n.on('click', () => showWindow());
            n.show();
          } catch (e) {}
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('wb:reminder-fired', alert);
        }
      }
    });

    remoteCtrl = createRemoteController({
      htmlPath,
      getDataDir: () => dataDir,
      getAttachDir: () => attachDir,
      readData,
      writeData,
      mutateDataAtomically,
      fetchWeatherCached,
      runDualParse,
      runMergeUpdate,
      onRemoteMutated: (note) => {
        writeBackup();
        updateTray();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('wb:remote-state-updated', { note, data: readData() });
        }
      },
      onStudentSubmitted: (ev) => {
        writeBackup();
        updateTray();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('wb:remote-state-updated', { note: ev.note, data: readData(), isSubmission: true, actId: ev.actId });
        }
      }
    });

    // Auto-recover public tunnel after office PC wakes from sleep (v1.0.3 B4)
    try {
      powerMonitor.on('resume', () => {
        if (remoteCtrl && typeof remoteCtrl.handleSystemResume === 'function') {
          remoteCtrl.handleSystemResume();
        }
      });
    } catch (e) {}

    // Always start local remote server quietly in background so office PC is always ready
    remoteCtrl.startServer().then(() => {
      const rcfg = remoteCtrl.readRemoteConfig();
      if (rcfg.autoStartTunnel) {
        remoteCtrl.startPublicTunnel().catch(() => {});
      }
    });

    registerIpc();
    createWindow();
    createTray();
    reminderMgr.start();
    setTimeout(() => { writeBackup(); updateTray(); checkDueNotify(true); }, 2500);
    setInterval(() => { writeBackup(); updateTray(); checkDueNotify(false); }, 15 * 60 * 1000);
  });
  app.on('second-instance', () => showWindow());
  app.on('activate', () => showWindow());
  app.on('window-all-closed', () => { /* 保持托盘与远程服务常驻 */ });
  app.on('before-quit', () => {
    isQuitting = true;
    saveWindowStateNow();
    if (reminderMgr) reminderMgr.stop();
    if (remoteCtrl) remoteCtrl.shutdown();
  });
}
