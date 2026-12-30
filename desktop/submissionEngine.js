const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const fileEngine = require('./fileEngine');

const BLOCKED_EXTS = new Set([
  '.exe', '.bat', '.cmd', '.com', '.msi', '.ps1', '.vbs', '.vbe',
  '.js', '.jse', '.wsf', '.wsh', '.scr', '.pif', '.cpl', '.hta',
  '.sh', '.bash', '.zsh', '.app', '.dmg', '.pkg', '.dll', '.so',
  '.dylib', '.reg', '.inf', '.jar', '.lnk'
]);

const STAGE_DIRS = {
  pending: '01_待审核',
  approved: '02_审核通过',
  rejected: '03_已退回旧稿'
};

const DEFAULT_NAMING_TEMPLATE = '{班级}_{学号}_{姓名}_{活动名}';
const DEFAULT_MULTI_SLOT_TEMPLATE = '{班级}_{学号}_{姓名}_{材料项}';

function localDateStr(d) {
  const dt = d || new Date();
  return dt.getFullYear() + '-' + ('0' + (dt.getMonth() + 1)).slice(-2) + '-' + ('0' + dt.getDate()).slice(-2);
}

function localStampStr(d) {
  const dt = d || new Date();
  const p = n => ('0' + n).slice(-2);
  return `${dt.getFullYear()}${p(dt.getMonth() + 1)}${p(dt.getDate())}_${p(dt.getHours())}${p(dt.getMinutes())}${p(dt.getSeconds())}`;
}

function sanitizeSegment(raw, maxLen = 48) {
  let s = String(raw == null ? '' : raw)
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '');
  if (s.length > maxLen) s = s.slice(0, maxLen).trim();
  return s || '未命名';
}

function inferSemesterFolder(dateStr) {
  let dt = new Date();
  if (dateStr) {
    const p = String(dateStr).split('-').map(Number);
    if (p.length >= 3 && !p.some(isNaN)) dt = new Date(p[0], p[1] - 1, p[2]);
  }
  const yr = dt.getFullYear();
  const mo = dt.getMonth() + 1;
  if (mo >= 9) return `${yr}-${yr + 1}第一学期`;
  if (mo <= 2) return `${yr - 1}-${yr}第一学期`;
  return `${yr - 1}-${yr}第二学期`;
}

function isBlockedExtension(filename) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  return !!ext && BLOCKED_EXTS.has(ext);
}

/* ======================== MAGIC BYTES EXECUTABLE GUARD (v1.0.3) ======================== */
function detectDangerousMagic(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 2) return '';
  // Windows PE/EXE/DLL ('MZ')
  if (buf[0] === 0x4D && buf[1] === 0x5A) return 'Windows 可执行程序 (PE/MZ)';
  // Linux ELF ('\x7fELF')
  if (buf.length >= 4 && buf[0] === 0x7F && buf[1] === 0x45 && buf[2] === 0x4C && buf[3] === 0x46) return 'Linux 可执行二进制 (ELF)';
  // macOS Mach-O / Universal binary
  if (buf.length >= 4) {
    const m4 = buf.readUInt32BE(0);
    if (m4 === 0xFEEDFACE || m4 === 0xFEEDFACF || m4 === 0xCEFAEDFE || m4 === 0xCFFAEDFE || m4 === 0xCAFEBABE) {
      return '可执行二进制程序 (Mach-O/Class)';
    }
  }
  // Shell script shebang ('#!')
  if (buf[0] === 0x23 && buf[1] === 0x21) return '可执行脚本文件 (#!)';
  return '';
}

function createTempUploadPath(dataDir) {
  const root = getSubmissionRoot(dataDir);
  const tmpDir = path.join(root, '.tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  return path.join(tmpDir, 'up_' + Date.now().toString(36) + '_' + crypto.randomBytes(6).toString('hex') + '.part');
}

/* ======================== STORAGE CONFIG (INDEPENDENT, NEVER EXPORTED) ======================== */
function storageConfigFile(dataDir) {
  return path.join(dataDir, 'storage-config.json');
}

function readStorageConfig(dataDir) {
  const defaultRoot = path.join(dataDir, 'submissions');
  try {
    const raw = JSON.parse(fs.readFileSync(storageConfigFile(dataDir), 'utf8'));
    const customRoot = String((raw && raw.customSubmissionRoot) || '').trim();
    return {
      customSubmissionRoot: customRoot,
      effectiveRoot: customRoot || defaultRoot,
      defaultRoot
    };
  } catch (e) {
    return {
      customSubmissionRoot: '',
      effectiveRoot: defaultRoot,
      defaultRoot
    };
  }
}

function writeStorageConfig(dataDir, patch) {
  const prev = readStorageConfig(dataDir);
  const customRoot = patch && typeof patch.customSubmissionRoot === 'string'
    ? patch.customSubmissionRoot.trim()
    : prev.customSubmissionRoot;
  if (customRoot) {
    fs.mkdirSync(customRoot, { recursive: true });
    const probe = path.join(customRoot, '.wb-write-check');
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
  }
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(storageConfigFile(dataDir), JSON.stringify({
    customSubmissionRoot: customRoot
  }, null, 2), 'utf8');
  return readStorageConfig(dataDir);
}

function getSubmissionRoot(dataDir) {
  const cfg = readStorageConfig(dataDir);
  try {
    fs.mkdirSync(cfg.effectiveRoot, { recursive: true });
    return cfg.effectiveRoot;
  } catch (e) {
    fs.mkdirSync(cfg.defaultRoot, { recursive: true });
    return cfg.defaultRoot;
  }
}

/* ======================== ORGANIZED DIRECTORY TREE (FLAT PER ACTIVITY + 3 STATUS VAULTS) ======================== */
function getActivityBaseDir(dataDir, activity) {
  const root = getSubmissionRoot(dataDir);
  const sem = sanitizeSegment(
    (activity && activity.semester) ? String(activity.semester).replace(/\s+/g, '') : inferSemesterFolder((activity && (activity.eventDate || activity.deadline || activity.createdAt)) || ''),
    24
  );
  const mainCat = sanitizeSegment((activity && activity.mainCat) === '学生会' ? '学生会' : '班级', 12);
  const datePart = sanitizeSegment((activity && (activity.createdAt || activity.deadline || localDateStr())).slice(0, 10), 12);
  const titlePart = sanitizeSegment((activity && activity.title) || '未命名活动', 34);
  const idTag = sanitizeSegment(String((activity && activity.id) || 'act').slice(-6), 8);
  const folderName = `${datePart}_${titlePart}_${idTag}`;
  return path.join(root, sem, mainCat, folderName);
}

function ensureActivityDirs(dataDir, activity) {
  const baseDir = getActivityBaseDir(dataDir, activity);
  const dirs = {
    baseDir,
    pending: path.join(baseDir, STAGE_DIRS.pending),
    approved: path.join(baseDir, STAGE_DIRS.approved),
    rejected: path.join(baseDir, STAGE_DIRS.rejected)
  };
  fs.mkdirSync(dirs.pending, { recursive: true });
  fs.mkdirSync(dirs.approved, { recursive: true });
  fs.mkdirSync(dirs.rejected, { recursive: true });
  return dirs;
}

/* ======================== SMART NAMING TEMPLATE ENGINE ======================== */
function getEffectiveNamingTemplate(activity) {
  const custom = activity && activity.collection && String(activity.collection.namingTemplate || '').trim();
  const slots = getActivitySlots(activity);
  if (custom) return custom;
  return slots.length > 1 ? DEFAULT_MULTI_SLOT_TEMPLATE : DEFAULT_NAMING_TEMPLATE;
}

function getActivitySlots(activity) {
  const raw = activity && activity.collection && Array.isArray(activity.collection.materialSlots)
    ? activity.collection.materialSlots
    : [];
  const cleaned = raw.map(s => String(s || '').trim()).filter(Boolean);
  return cleaned.length ? cleaned : ['材料'];
}

function renderSubmissionFilename(template, ctx, origFilename) {
  const ext = path.extname(String(origFilename || '')).toLowerCase();
  const origStem = path.basename(String(origFilename || 'file'), ext);
  const slots = Array.isArray(ctx.slots) ? ctx.slots : ['材料'];
  let tpl = String(template || '').trim() || (slots.length > 1 ? DEFAULT_MULTI_SLOT_TEMPLATE : DEFAULT_NAMING_TEMPLATE);

  // If multi-slot activity and template doesn't include {材料项}, automatically append _{材料项} to prevent collisions
  if (slots.length > 1 && !tpl.includes('{材料项}') && ctx.slot) {
    tpl = tpl + '_{材料项}';
  }

  const dormFull = ctx.dormFull || [ctx.dormBuilding, ctx.dormRoom, ctx.dormBed].filter(Boolean).join('-');
  const map = {
    '{年级}': ctx.grade || '',
    '{班级}': ctx.cls || '',
    '{学号}': ctx.sid || '',
    '{姓名}': ctx.n || ctx.name || '',
    '{宿舍}': dormFull || '',
    '{活动名}': sanitizeSegment(ctx.activityTitle || '活动', 26),
    '{材料项}': sanitizeSegment(ctx.slot || '材料', 20),
    '{提交日期}': ctx.submitDate || localDateStr(),
    '{序号}': ctx.seq ? String(ctx.seq).padStart(2, '0') : '',
    '{原文件名}': sanitizeSegment(origStem, 26)
  };

  let stem = tpl;
  for (const [token, val] of Object.entries(map)) {
    stem = stem.split(token).join(sanitizeSegment(val, 36).replace(/^未命名$/, ''));
  }
  // Tidy consecutive separators from empty tokens
  stem = stem
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/([_\-\+]){2,}/g, '$1')
    .replace(/^[_\-\+\s]+|[_\-\+\s]+$/g, '');
  if (!stem) stem = sanitizeSegment(`${ctx.cls || ''}_${ctx.sid || ''}_${ctx.n || origStem}`, 60);
  if (stem.length > 96) stem = stem.slice(0, 96).trim();
  return stem + ext;
}

function resolveUniquePath(dir, filename, selfAbsPath) {
  const ext = path.extname(filename);
  const stem = filename.slice(0, filename.length - ext.length);
  let cand = path.join(dir, filename);
  if (selfAbsPath && path.resolve(cand) === path.resolve(selfAbsPath)) {
    return { absPath: cand, storedName: filename };
  }
  let n = 2;
  while (fs.existsSync(cand)) {
    if (selfAbsPath && path.resolve(cand) === path.resolve(selfAbsPath)) {
      return { absPath: cand, storedName: path.basename(cand) };
    }
    const nextName = `${stem}_${String(n).padStart(2, '0')}${ext}`;
    cand = path.join(dir, nextName);
    n++;
  }
  return { absPath: cand, storedName: path.basename(cand) };
}

function safeMoveFile(src, dst) {
  if (!src || !dst || !fs.existsSync(src)) return false;
  if (path.resolve(src) === path.resolve(dst)) return true;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  try {
    fs.renameSync(src, dst);
    return true;
  } catch (e) {
    fs.copyFileSync(src, dst);
    try { fs.unlinkSync(src); } catch (e2) {}
    return true;
  }
}

function calcDirBytes(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return 0;
  let total = 0;
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const fp = path.join(dirPath, ent.name);
      if (ent.isDirectory()) total += calcDirBytes(fp);
      else if (ent.isFile()) {
        try { total += fs.statSync(fp).size; } catch (e) {}
      }
    }
  } catch (e) {}
  return total;
}

function pruneEmptyDirsUp(startDir, stopRoot) {
  try {
    let cur = path.resolve(startDir);
    const root = path.resolve(stopRoot);
    while (cur.startsWith(root) && cur !== root) {
      if (!fs.existsSync(cur)) {
        cur = path.dirname(cur);
        continue;
      }
      const items = fs.readdirSync(cur).filter(n => n !== '.DS_Store');
      if (items.length === 0) {
        try { fs.rmSync(cur, { recursive: true, force: true }); } catch (e) { break; }
        cur = path.dirname(cur);
      } else {
        break;
      }
    }
  } catch (e) {}
}

/* ======================== SAVE / REVIEW / RE-RENAME / OFFLINE INGEST / ZIP / CLEANUP ======================== */
function saveSubmittedFile({ dataDir, activity, student, slot, origName, buffer, source = 'mobile', participant }) {
  const col = (activity && activity.collection) || {};
  const maxFileMB = Math.max(1, Math.min(200, Number(col.maxFileSizeMB || 50)));
  const maxTotalMB = Math.max(50, Math.min(20480, Number(col.maxTotalSizeMB || 2048)));
  const overwriteOld = col.overwriteOld !== false;

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { ok: false, error: '上传文件内容为空' };
  }
  if (buffer.length > maxFileMB * 1024 * 1024) {
    return { ok: false, error: `单个文件不能超过 ${maxFileMB} MB（当前 ${(buffer.length / 1024 / 1024).toFixed(1)} MB）` };
  }
  const cleanOrig = path.basename(String(origName || '未命名文件'));
  if (isBlockedExtension(cleanOrig)) {
    return { ok: false, error: `安全限制：不允许提交可执行或脚本类型文件（${path.extname(cleanOrig)}）` };
  }
  const magicWarn = detectDangerousMagic(buffer);
  if (magicWarn) {
    return { ok: false, error: `安全限制：检测到伪装的${magicWarn}，已拦截入库` };
  }

  const dirs = ensureActivityDirs(dataDir, activity);
  const currentBytes = calcDirBytes(dirs.baseDir);
  if (currentBytes + buffer.length > maxTotalMB * 1024 * 1024) {
    return { ok: false, error: `本活动收件总容量已达上限（${maxTotalMB} MB），请联系辅导员清理旧稿或调大限额` };
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const slots = getActivitySlots(activity);
  const slotName = String(slot || slots[0] || '材料').trim() || '材料';
  const prevFiles = (participant && Array.isArray(participant.files)) ? participant.files : [];

  // SHA-256 content dedup for same student + same slot (active file on disk)
  const dupHit = prevFiles.find(f =>
    f && !f.archivedOld && !f.clearedFromDisk && f.slot === slotName && f.sha256 === sha256 && f.absPath && fs.existsSync(f.absPath)
  );
  if (dupHit) {
    return { ok: true, duplicate: true, fileRec: dupHit, archivedOldIds: [] };
  }

  // If overwriteOld is ON, move previous active file(s) of the same slot to 03_已退回旧稿/
  const archivedOldIds = [];
  if (overwriteOld) {
    for (const old of prevFiles) {
      if (!old || old.archivedOld || old.clearedFromDisk || old.slot !== slotName) continue;
      if (old.absPath && fs.existsSync(old.absPath)) {
        const ext = path.extname(old.storedName || old.origName || '');
        const stem = path.basename(old.storedName || old.origName || 'old', ext);
        const rejName = `${stem}_旧稿_${localStampStr()}${ext}`;
        const dst = resolveUniquePath(dirs.rejected, rejName);
        safeMoveFile(old.absPath, dst.absPath);
        old.absPath = dst.absPath;
        old.relPath = path.relative(getSubmissionRoot(dataDir), dst.absPath).replace(/\\/g, '/');
        old.storedName = dst.storedName;
        old.folderStage = 'rejected';
      }
      old.archivedOld = true;
      archivedOldIds.push(old.id);
    }
  }

  const tpl = getEffectiveNamingTemplate(activity);
  const desiredName = renderSubmissionFilename(tpl, {
    grade: student.grade,
    cls: student.cls,
    sid: student.sid,
    n: student.n,
    dormFull: student.dorm,
    dormBuilding: student.dormBuilding,
    dormRoom: student.dormRoom,
    dormBed: student.dormBed,
    activityTitle: activity.title,
    slot: slotName,
    slots,
    submitDate: localDateStr(),
    seq: prevFiles.filter(f => f && !f.archivedOld).length + 1
  }, cleanOrig);

  const resolved = resolveUniquePath(dirs.pending, desiredName);
  fs.writeFileSync(resolved.absPath, buffer);

  const fileRec = {
    id: 'sf_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex'),
    slot: slotName,
    origName: cleanOrig,
    storedName: resolved.storedName,
    absPath: resolved.absPath,
    relPath: path.relative(getSubmissionRoot(dataDir), resolved.absPath).replace(/\\/g, '/'),
    folderStage: 'pending',
    size: buffer.length,
    sha256,
    uploadedAt: new Date().toISOString(),
    source,
    archivedOld: false,
    clearedFromDisk: false
  };
  return { ok: true, duplicate: false, fileRec, archivedOldIds };
}

function syncParticipantFilesOnReview(dataDir, activity, participant, targetStatus) {
  if (!participant || !Array.isArray(participant.files)) return { moved: 0 };
  const stage = targetStatus === 'approved' ? 'approved' : (targetStatus === 'rejected' ? 'rejected' : 'pending');
  const dirs = ensureActivityDirs(dataDir, activity);
  const targetDir = dirs[stage];
  const root = getSubmissionRoot(dataDir);
  let moved = 0;

  for (const f of participant.files) {
    if (!f || f.archivedOld || f.clearedFromDisk) continue;
    if (!f.absPath || !fs.existsSync(f.absPath)) continue;
    const desiredName = f.storedName || path.basename(f.absPath);
    const dst = resolveUniquePath(targetDir, desiredName, f.absPath);
    if (safeMoveFile(f.absPath, dst.absPath)) {
      f.absPath = dst.absPath;
      f.storedName = dst.storedName;
      f.relPath = path.relative(root, dst.absPath).replace(/\\/g, '/');
      f.folderStage = stage;
      moved++;
    }
  }
  return { moved };
}

function reapplyNamingRule(dataDir, activity, studentsList) {
  const parts = Array.isArray(activity && activity.participantsList) ? activity.participantsList : [];
  const tpl = getEffectiveNamingTemplate(activity);
  const slots = getActivitySlots(activity);
  const root = getSubmissionRoot(dataDir);
  const dirs = ensureActivityDirs(dataDir, activity);
  let renamed = 0, skipped = 0;

  // Two-phase safe rename (first move to temp names if needed, then final names) prevents swap collisions
  const plan = [];
  for (const p of parts) {
    if (!p || !Array.isArray(p.files)) continue;
    const stu = (studentsList || []).find(s => s.id === p.stuId || (p.sid && s.sid === p.sid)) || {
      grade: p.grade || '', cls: p.cls || '', sid: p.sid || '', n: p.n || '', dorm: p.dorm || ''
    };
    let seq = 0;
    for (const f of p.files) {
      if (!f || f.archivedOld || f.clearedFromDisk || !f.absPath || !fs.existsSync(f.absPath)) {
        skipped++;
        continue;
      }
      seq++;
      const stageDir = dirs[f.folderStage] || path.dirname(f.absPath);
      const nextName = renderSubmissionFilename(tpl, {
        grade: stu.grade,
        cls: stu.cls,
        sid: stu.sid,
        n: stu.n,
        dormFull: stu.dorm,
        dormBuilding: stu.dormBuilding,
        dormRoom: stu.dormRoom,
        dormBed: stu.dormBed,
        activityTitle: activity.title,
        slot: f.slot || slots[0],
        slots,
        submitDate: String(f.uploadedAt || '').slice(0, 10) || localDateStr(),
        seq
      }, f.origName || f.storedName);
      plan.push({ f, stageDir, nextName, tmpPath: f.absPath + '.wbrtmp_' + crypto.randomBytes(3).toString('hex') });
    }
  }

  // Phase 1: park to temp names
  const activePlan = [];
  for (const item of plan) {
    try {
      fs.renameSync(item.f.absPath, item.tmpPath);
      activePlan.push(item);
    } catch (e) {
      skipped++;
    }
  }
  // Phase 2: move to clean unique final names
  for (const item of activePlan) {
    const dst = resolveUniquePath(item.stageDir, item.nextName);
    if (safeMoveFile(item.tmpPath, dst.absPath)) {
      item.f.absPath = dst.absPath;
      item.f.storedName = dst.storedName;
      item.f.relPath = path.relative(root, dst.absPath).replace(/\\/g, '/');
      renamed++;
    } else {
      skipped++;
    }
  }
  return { ok: true, renamed, skipped };
}

function collectLocalFilesRecursively(pathsIn, limit = 300) {
  const out = [];
  const walk = (p) => {
    if (out.length >= limit || !p || !fs.existsSync(p)) return;
    const st = fs.statSync(p);
    if (st.isFile()) {
      const bn = path.basename(p);
      if (!bn.startsWith('.')) out.push(p);
    } else if (st.isDirectory()) {
      for (const name of fs.readdirSync(p)) {
        if (name.startsWith('.') || name === '__MACOSX') continue;
        walk(path.join(p, name));
      }
    }
  };
  for (const p of (pathsIn || [])) walk(p);
  return out;
}

function ingestOfflineFilesForActivity(dataDir, activity, filePaths, studentsList, slotName) {
  const flat = collectLocalFilesRecursively(filePaths, 300);
  const students = Array.isArray(studentsList) ? studentsList : [];
  const sortedByName = students.slice().sort((a, b) => (b.n || '').length - (a.n || '').length);
  const matched = [];
  const unmatched = [];
  const errors = [];

  activity.participantsList = Array.isArray(activity.participantsList) ? activity.participantsList : [];

  for (const fp of flat) {
    const origName = path.basename(fp);
    const ext = path.extname(origName);
    const stem = origName.slice(0, origName.length - ext.length);

    let hit = students.find(s => s.sid && stem.includes(s.sid));
    if (!hit) {
      hit = sortedByName.find(s => s.n && s.n.length >= 2 && stem.includes(s.n));
    }
    if (!hit) {
      unmatched.push(origName);
      continue;
    }

    let part = activity.participantsList.find(p => p.stuId === hit.id || (hit.sid && p.sid === hit.sid));
    if (!part) {
      part = {
        stuId: hit.id,
        sid: hit.sid || '',
        n: hit.n || '',
        cls: hit.cls || '',
        grade: hit.grade || '',
        dorm: hit.dorm || '',
        reviewStatus: 'pending',
        reviewNote: '',
        reviewedAt: '',
        files: []
      };
      activity.participantsList.push(part);
    }
    part.files = Array.isArray(part.files) ? part.files : [];

    try {
      const buf = fs.readFileSync(fp);
      const res = saveSubmittedFile({
        dataDir,
        activity,
        student: hit,
        slot: slotName || getActivitySlots(activity)[0],
        origName,
        buffer: buf,
        source: 'offline',
        participant: part
      });
      if (!res.ok) {
        errors.push(`${origName}: ${res.error}`);
      } else {
        if (!res.duplicate) {
          part.files.push(res.fileRec);
          if (part.reviewStatus !== 'approved') part.reviewStatus = 'pending';
        }
        matched.push({ origName, storedName: res.fileRec.storedName, student: hit.n, cls: hit.cls, duplicate: !!res.duplicate });
      }
    } catch (err) {
      errors.push(`${origName}: ${String((err && err.message) || err)}`);
    }
  }
  return { ok: true, matched, unmatched, errors, participantsList: activity.participantsList };
}

function exportApprovedZip(dataDir, activity, outPath) {
  const parts = Array.isArray(activity && activity.participantsList) ? activity.participantsList : [];
  const approvedParts = parts.filter(p => p && p.reviewStatus === 'approved');
  const zipEntries = [];
  const usedNames = new Set();

  for (const p of approvedParts) {
    const activeFiles = (p.files || []).filter(f => f && !f.archivedOld && !f.clearedFromDisk && f.absPath && fs.existsSync(f.absPath));
    for (const f of activeFiles) {
      let arcName = f.storedName || path.basename(f.absPath);
      if (usedNames.has(arcName.toLowerCase())) {
        const ext = path.extname(arcName);
        const stem = arcName.slice(0, arcName.length - ext.length);
        let k = 2;
        while (usedNames.has(`${stem}_${k}${ext}`.toLowerCase())) k++;
        arcName = `${stem}_${k}${ext}`;
      }
      usedNames.add(arcName.toLowerCase());
      zipEntries.push({ name: arcName, data: fs.readFileSync(f.absPath) });
    }
  }

  if (!zipEntries.length) {
    return { ok: false, error: '当前没有「审核通过」且在盘的有效学生文件可打包' };
  }

  // Also include an auto-generated _审核汇总台账.xlsx at ZIP root
  const statusMap = { not_submitted: '待提交', pending: '待审核', approved: '审核通过', rejected: '退回修改' };
  const ledgerRows = parts.map(p => {
    const activeFiles = (p.files || []).filter(f => f && !f.archivedOld);
    return [
      p.cls || '', p.sid || '', p.n || '',
      statusMap[p.reviewStatus] || '待提交',
      String(activeFiles.length),
      activeFiles.map(f => f.storedName || f.origName).join('；'),
      p.reviewNote || '',
      p.reviewedAt ? String(p.reviewedAt).slice(0, 16).replace('T', ' ') : ''
    ];
  });
  const xlsxBuf = fileEngine.buildXlsxBuffer([{
    name: '参选与审核台账',
    headers: ['班级', '学号', '姓名', '审核状态', '有效文件数', '规范文件名清单', '审核/退回意见', '审核时间'],
    rows: ledgerRows
  }]);
  zipEntries.push({ name: '_审核汇总台账.xlsx', data: xlsxBuf });

  const zipBuf = fileEngine.buildZipBuffer(zipEntries);
  fs.writeFileSync(outPath, zipBuf);
  return { ok: true, path: outPath, fileCount: zipEntries.length - 1, size: zipBuf.length };
}

function cleanupActivityFiles(dataDir, activity, mode) {
  const dirs = ensureActivityDirs(dataDir, activity);
  const root = getSubmissionRoot(dataDir);
  const parts = Array.isArray(activity && activity.participantsList) ? activity.participantsList : [];
  let freedBytes = 0, removedCount = 0;

  if (mode === 'rejected_only') {
    for (const p of parts) {
      if (!p || !Array.isArray(p.files)) continue;
      for (const f of p.files) {
        if (!f || f.clearedFromDisk) continue;
        const isRej = f.archivedOld || f.folderStage === 'rejected';
        if (!isRej) continue;
        if (f.absPath && fs.existsSync(f.absPath)) {
          try {
            freedBytes += fs.statSync(f.absPath).size;
            fs.unlinkSync(f.absPath);
            removedCount++;
          } catch (e) {}
        }
        f.clearedFromDisk = true;
        f.clearedAt = new Date().toISOString();
      }
    }
    // Also clean any stray files inside 03_已退回旧稿/
    if (fs.existsSync(dirs.rejected)) {
      for (const fn of fs.readdirSync(dirs.rejected)) {
        if (fn.startsWith('.')) continue;
        const fp = path.join(dirs.rejected, fn);
        try {
          if (fs.statSync(fp).isFile()) {
            freedBytes += fs.statSync(fp).size;
            fs.unlinkSync(fp);
            removedCount++;
          }
        } catch (e) {}
      }
    }
    return { ok: true, mode, freedBytes, removedCount, participantsList: parts };
  }

  if (mode === 'all_files') {
    for (const p of parts) {
      if (!p || !Array.isArray(p.files)) continue;
      for (const f of p.files) {
        if (!f || f.clearedFromDisk) continue;
        if (f.absPath && fs.existsSync(f.absPath)) {
          try {
            freedBytes += fs.statSync(f.absPath).size;
            fs.unlinkSync(f.absPath);
            removedCount++;
          } catch (e) {}
        }
        f.clearedFromDisk = true;
        f.clearedAt = new Date().toISOString();
      }
    }
    // Remove leftover files inside activity base dir & prune empty folders up to root
    if (fs.existsSync(dirs.baseDir)) {
      const rem = calcDirBytes(dirs.baseDir);
      freedBytes += rem;
      try { fs.rmSync(dirs.baseDir, { recursive: true, force: true }); } catch (e) {}
      pruneEmptyDirsUp(path.dirname(dirs.baseDir), root);
    }
    return { ok: true, mode, freedBytes, removedCount, participantsList: parts };
  }

  return { ok: false, error: '不支持的清理模式：' + mode };
}

function getStorageStats(dataDir, activities) {
  const cfg = readStorageConfig(dataDir);
  const root = getSubmissionRoot(dataDir);
  let freeDiskBytes = -1;
  let totalDiskBytes = -1;
  try {
    if (typeof fs.statfsSync === 'function') {
      const st = fs.statfsSync(root);
      freeDiskBytes = Number(st.bavail) * Number(st.bsize);
      totalDiskBytes = Number(st.blocks) * Number(st.bsize);
    }
  } catch (e) {}

  const perActivity = [];
  let totalUsedBytes = 0;
  for (const act of (activities || [])) {
    if (!act) continue;
    const baseDir = getActivityBaseDir(dataDir, act);
    const pendingBytes = calcDirBytes(path.join(baseDir, STAGE_DIRS.pending));
    const approvedBytes = calcDirBytes(path.join(baseDir, STAGE_DIRS.approved));
    const rejectedBytes = calcDirBytes(path.join(baseDir, STAGE_DIRS.rejected));
    const usedBytes = pendingBytes + approvedBytes + rejectedBytes;
    totalUsedBytes += usedBytes;
    if (usedBytes > 0 || (act.participantsList && act.participantsList.length > 0)) {
      perActivity.push({
        actId: act.id,
        title: act.title || '未命名活动',
        mainCat: act.mainCat || '班级',
        archived: !!act.archived,
        baseDir,
        pendingBytes,
        approvedBytes,
        rejectedBytes,
        usedBytes
      });
    }
  }
  perActivity.sort((a, b) => b.usedBytes - a.usedBytes);
  return {
    ok: true,
    config: cfg,
    effectiveRoot: root,
    totalUsedBytes,
    freeDiskBytes,
    totalDiskBytes,
    perActivity
  };
}

/* ======================== STREAMING COMMIT FROM SAME-DISK TEMP FILE (v1.0.3) ======================== */
function commitStreamedFile({ dataDir, activity, student, slot, origName, tempFilePath, size, sha256, headBytes, source = 'mobile', participant }) {
  const col = (activity && activity.collection) || {};
  const maxFileMB = Math.max(1, Math.min(200, Number(col.maxFileSizeMB || 50)));
  const maxTotalMB = Math.max(50, Math.min(20480, Number(col.maxTotalSizeMB || 2048)));
  const overwriteOld = col.overwriteOld !== false;

  const unlinkTemp = () => { try { if (tempFilePath && fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath); } catch (e) {} };

  if (!tempFilePath || !fs.existsSync(tempFilePath) || !size) {
    unlinkTemp();
    return { ok: false, error: '上传文件内容为空' };
  }
  if (size > maxFileMB * 1024 * 1024) {
    unlinkTemp();
    return { ok: false, error: `单个文件不能超过 ${maxFileMB} MB（当前 ${(size / 1024 / 1024).toFixed(1)} MB）` };
  }
  const cleanOrig = path.basename(String(origName || '未命名文件'));
  if (isBlockedExtension(cleanOrig)) {
    unlinkTemp();
    return { ok: false, error: `安全限制：不允许提交可执行或脚本类型文件（${path.extname(cleanOrig)}）` };
  }
  const magicWarn = detectDangerousMagic(headBytes);
  if (magicWarn) {
    unlinkTemp();
    return { ok: false, error: `安全限制：检测到伪装的${magicWarn}，已拦截入库` };
  }

  const dirs = ensureActivityDirs(dataDir, activity);
  const currentBytes = calcDirBytes(dirs.baseDir);
  if (currentBytes + size > maxTotalMB * 1024 * 1024) {
    unlinkTemp();
    return { ok: false, error: `本活动收件总容量已达上限（${maxTotalMB} MB），请联系辅导员清理旧稿或调大限额` };
  }

  const slots = getActivitySlots(activity);
  const slotName = String(slot || slots[0] || '材料').trim() || '材料';
  const prevFiles = (participant && Array.isArray(participant.files)) ? participant.files : [];

  const dupHit = prevFiles.find(f =>
    f && !f.archivedOld && !f.clearedFromDisk && f.slot === slotName && f.sha256 === sha256 && f.absPath && fs.existsSync(f.absPath)
  );
  if (dupHit) {
    unlinkTemp();
    return { ok: true, duplicate: true, fileRec: dupHit, archivedOldIds: [] };
  }

  const archivedOldIds = [];
  if (overwriteOld) {
    for (const old of prevFiles) {
      if (!old || old.archivedOld || old.clearedFromDisk || old.slot !== slotName) continue;
      if (old.absPath && fs.existsSync(old.absPath)) {
        const ext = path.extname(old.storedName || old.origName || '');
        const stem = path.basename(old.storedName || old.origName || 'old', ext);
        const rejName = `${stem}_旧稿_${localStampStr()}${ext}`;
        const dst = resolveUniquePath(dirs.rejected, rejName);
        safeMoveFile(old.absPath, dst.absPath);
        old.absPath = dst.absPath;
        old.relPath = path.relative(getSubmissionRoot(dataDir), dst.absPath).replace(/\\/g, '/');
        old.storedName = dst.storedName;
        old.folderStage = 'rejected';
      }
      old.archivedOld = true;
      archivedOldIds.push(old.id);
    }
  }

  const tpl = getEffectiveNamingTemplate(activity);
  const desiredName = renderSubmissionFilename(tpl, {
    grade: student.grade,
    cls: student.cls,
    sid: student.sid,
    n: student.n,
    dormFull: student.dorm,
    dormBuilding: student.dormBuilding,
    dormRoom: student.dormRoom,
    dormBed: student.dormBed,
    activityTitle: activity.title,
    slot: slotName,
    slots,
    submitDate: localDateStr(),
    seq: prevFiles.filter(f => f && !f.archivedOld).length + 1
  }, cleanOrig);

  const resolved = resolveUniquePath(dirs.pending, desiredName);
  safeMoveFile(tempFilePath, resolved.absPath);

  const fileRec = {
    id: 'sf_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex'),
    slot: slotName,
    origName: cleanOrig,
    storedName: resolved.storedName,
    absPath: resolved.absPath,
    relPath: path.relative(getSubmissionRoot(dataDir), resolved.absPath).replace(/\\/g, '/'),
    folderStage: 'pending',
    size,
    sha256,
    uploadedAt: new Date().toISOString(),
    source,
    archivedOld: false,
    clearedFromDisk: false
  };
  return { ok: true, duplicate: false, fileRec, archivedOldIds };
}

/* ======================== STAGE-1 OFFLINE 6-DIMENSIONAL PRE-AUDIT ENGINE (N1, ZERO AI NEEDED) ======================== */
const PLACEHOLDER_RES = [
  /在此填写|请填写|点击此处输入|请删除此行|模板示例|某某某|XXX{1,}|待补充|待填写/i
];

async function preAuditParticipantOffline(activity, participant) {
  const activeFiles = (participant && Array.isArray(participant.files))
    ? participant.files.filter(f => f && !f.archivedOld && !f.clearedFromDisk)
    : [];
  const slots = getActivitySlots(activity);
  const issues = [];
  const fileDetails = [];
  let combinedExtract = '';

  if (!activeFiles.length) {
    return {
      ok: true,
      level: 'red',
      badge: '未提交',
      issues: ['尚未提交任何有效材料'],
      suggestedNote: '尚未提交活动材料，请按时上传',
      fileDetails: [],
      extractedText: ''
    };
  }

  // Check missing required slots
  const submittedSlots = new Set(activeFiles.map(f => f.slot || '材料'));
  const missingSlots = slots.filter(sl => !submittedSlots.has(sl));
  if (missingSlots.length) {
    issues.push(`缺少材料项：${missingSlots.join('、')}`);
  }

  for (const f of activeFiles) {
    const fIssues = [];
    const ext = path.extname(f.storedName || f.origName || '').toLowerCase();
    if (!f.absPath || !fs.existsSync(f.absPath)) {
      fIssues.push('磁盘原件缺失');
      fileDetails.push({ fileId: f.id, name: f.storedName, level: 'red', issues: fIssues, chars: 0 });
      issues.push(`${f.slot || '材料'}：磁盘原件缺失`);
      continue;
    }
    let buf;
    try { buf = fs.readFileSync(f.absPath); } catch (e) {
      fIssues.push('文件无法读取');
      fileDetails.push({ fileId: f.id, name: f.storedName, level: 'red', issues: fIssues, chars: 0 });
      issues.push(`${f.slot || '材料'}：文件损坏无法读取`);
      continue;
    }

    // Dim 1: Empty / corrupted / suspicious magic
    if (buf.length < 32) {
      fIssues.push('文件过小（疑似空白或损坏）');
    }
    if (detectDangerousMagic(buf)) {
      fIssues.push('检测到异常可执行文件头');
    }

    const isImg = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'].includes(ext);
    let text = '';
    if (!isImg) {
      try {
        const ex = await fileEngine.extractBufferText(buf, f.storedName || f.origName);
        text = String((ex && ex.text) || '').trim();
        if (ex && ex.warning && !text) {
          fIssues.push('纯扫描件/图片 PDF（建议人工核查）');
        }
      } catch (e) {
        fIssues.push('正文解析失败（疑似文件损坏或加密）');
      }

      if (text) {
        combinedExtract += `\n【${f.slot || '材料'}：${f.storedName}】\n${text.slice(0, 3500)}\n`;
        // Dim 2: Length check (suspected blank template)
        const compactLen = text.replace(/\s+/g, '').length;
        if (compactLen < 25) {
          fIssues.push(`正文仅 ${compactLen} 字（疑似空白表）`);
        }
        // Dim 3: Self identity presence (catches submitting wrong person's template)
        const stuName = String(participant.n || '').trim();
        const stuSid = String(participant.sid || '').trim();
        if (stuName.length >= 2 && !text.includes(stuName) && (!stuSid || !text.includes(stuSid))) {
          fIssues.push(`正文中未检测到本人姓名「${stuName}」或学号（防错交他人表）`);
        }
        // Dim 4: Leftover template placeholders
        for (const re of PLACEHOLDER_RES) {
          const hit = text.match(re);
          if (hit) {
            fIssues.push(`残留未删模板占位词「${hit[0]}」`);
            break;
          }
        }
        // Dim 5: Excel empty-cell ratio check
        if (ext === '.xlsx') {
          try {
            const sheets = fileEngine.extractXlsxSheets(buf);
            const firstRows = (sheets[0] && sheets[0].rows) || [];
            if (firstRows.length <= 1) fIssues.push('Excel 仅含表头无填报数据行');
          } catch (e2) {}
        }
      } else if (['.docx', '.txt', '.md', '.csv', '.xlsx'].includes(ext)) {
        fIssues.push('未提取到任何文字内容（疑似空白文档）');
      }
    } else if (buf.length < 5 * 1024) {
      fIssues.push('图片分辨率/体积过小（<5KB，疑似模糊截图）');
    }

    const fLevel = fIssues.some(x => /损坏|缺失|空白|可执行|未检测到本人/.test(x))
      ? 'red'
      : (fIssues.length ? 'yellow' : 'green');
    fileDetails.push({ fileId: f.id, name: f.storedName, slot: f.slot, level: fLevel, issues: fIssues, chars: text.length });
    fIssues.forEach(msg => issues.push(`${f.slot || '材料'}：${msg}`));
  }

  const hasRed = issues.some(x => /缺少材料项|损坏|缺失|空白|可执行|未检测到本人|未提取/.test(x));
  const level = hasRed ? 'red' : (issues.length ? 'yellow' : 'green');
  const badge = level === 'green' ? '🟢 离线体检通过' : (level === 'yellow' ? '🟡 建议人工复核' : '🔴 发现异常问题');
  const suggestedNote = issues.length ? ('预审发现问题：' + issues.slice(0, 3).join('；') + '，请核对修改后重新提交') : '';

  return {
    ok: true,
    level,
    badge,
    issues,
    suggestedNote,
    fileDetails,
    extractedText: combinedExtract.slice(0, 6000)
  };
}

module.exports = {
  BLOCKED_EXTS,
  STAGE_DIRS,
  DEFAULT_NAMING_TEMPLATE,
  DEFAULT_MULTI_SLOT_TEMPLATE,
  sanitizeSegment,
  isBlockedExtension,
  detectDangerousMagic,
  createTempUploadPath,
  readStorageConfig,
  writeStorageConfig,
  getSubmissionRoot,
  getActivityBaseDir,
  ensureActivityDirs,
  getActivitySlots,
  getEffectiveNamingTemplate,
  renderSubmissionFilename,
  saveSubmittedFile,
  commitStreamedFile,
  preAuditParticipantOffline,
  syncParticipantFilesOnReview,
  reapplyNamingRule,
  ingestOfflineFilesForActivity,
  exportApprovedZip,
  cleanupActivityFiles,
  getStorageStats
};
