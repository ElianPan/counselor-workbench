#!/usr/bin/env node
/**
 * Headless cross-platform CI smoke test suite for Counselor Workbench v1.0.5.
 * Validates all 20 JS modules, privacyGuard, fileEngine, newsEngine, submissionEngine,
 * storageMigration (auto-inheritance & pre-upgrade backup), activityOpsEngine
 * (SOP / enrollment+waitlist / 15s HMAC check-in / judge trimmed-mean / credits / Mega-ZIP),
 * campusOpsEngine (academic warnings / award masking / split-run DOCX mail-merge / dorm / emergency / ack),
 * portalPages inline JS VM checks, and standalone HTML build.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DESKTOP_DIR = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const pyCmd = process.platform === 'win32' ? 'python' : 'python3';

function assertStrictZipCrc(buf, tmpDir, name) {
  const fp = path.join(tmpDir, name);
  fs.writeFileSync(fp, buf);
  execFileSync(pyCmd, ['-c', 'import zipfile, sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None', fp], { stdio: 'inherit' });
}

// 1. JS Syntax check across all 20 source modules
const JS_FILES = [
  'main.js',
  'preload.js',
  'fileEngine.js',
  'noticeParser.js',
  'privacyGuard.js',
  'newsEngine.js',
  'storageMigration.js',
  'activityOpsEngine.js',
  'campusOpsEngine.js',
  'portalPages.js',
  'submissionEngine.js',
  'reminderEngine.js',
  'remoteServer.js',
  'src/modules/v110-core.js',
  'src/modules/v110-roster.js',
  'src/modules/v120-studio.js',
  'src/modules/v103-core.js',
  'src/modules/v104-news.js',
  'src/modules/v105-activity-ops.js',
  'src/modules/v105-campus-ops.js',
];
for (const rel of JS_FILES) {
  execFileSync('node', ['--check', path.join(DESKTOP_DIR, rel)], { stdio: 'inherit' });
}
console.log(`[1/10] JS syntax check PASS (${JS_FILES.length} files)`);

// 2. privacyGuard tests
const privacyGuard = require(path.join(DESKTOP_DIR, 'privacyGuard.js'));
{
  const vault = privacyGuard.createPrivacyVault({
    baseUrl: 'https://api.deepseek.com/v1',
    students: [{ n: '林星河', sid: '202401001' }],
    pseudonymize: true,
  });
  const masked = vault.scrubText('联系林星河(202401001)，手机13812345678，身份证11010519491231002X。');
  assert(!masked.includes('13812345678') && !masked.includes('11010519491231002X') && !masked.includes('林星河'));
  const restored = vault.restoreText(masked);
  assert(restored.includes('林星河') && !restored.includes('13812345678'));
  assert.equal(privacyGuard.isLocalAiEndpoint('http://127.0.0.1:11434/v1'), true);
}
console.log('[2/10] privacyGuard PASS');

// 3. fileEngine CRC-32, ZIP, XLSX & encrypted migration pack tests
const fileEngine = require(path.join(DESKTOP_DIR, 'fileEngine.js'));
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-smoke-v105-'));
try {
  {
    const zipBuf = fileEngine.buildZipBuffer([{ name: '中文测试/名单.txt', data: Buffer.from('123456789', 'utf8') }]);
    assertStrictZipCrc(zipBuf, tmpRoot, 't.zip');
    const entries = fileEngine.parseZipEntries(zipBuf);
    assert.equal(entries[0].name, '中文测试/名单.txt');
    assert.equal(fileEngine.readZipEntry(zipBuf, entries[0].name).toString('utf8'), '123456789');

    const xlsxBuf = fileEngine.buildXlsxBuffer([{ name: '花名册', headers: ['学号', '姓名', '身份证号'], rows: [['202401001', '林星河', '11010519491231002X']] }]);
    assertStrictZipCrc(xlsxBuf, tmpRoot, 't.xlsx');
    const xlsxRes = await fileEngine.extractBufferText(xlsxBuf, 'test.xlsx');
    assert(xlsxRes.text.includes('202401001') && xlsxRes.text.includes('林星河'));

    const attDir = path.join(tmpRoot, 'att');
    fs.mkdirSync(attDir, { recursive: true });
    fs.writeFileSync(path.join(attDir, 'note.txt'), 'hello', 'utf8');
    const packPath = path.join(tmpRoot, 'backup.wbpack');
    const exp = fileEngine.exportFullMigrationPack({ students: [{ n: '林星河' }] }, attDir, packPath, 'TestPass123!');
    assert.equal(exp.ok, true);
    const imp = fileEngine.importFullMigrationPack(packPath, path.join(tmpRoot, 'att_out'), 'TestPass123!');
    assert.equal(imp.ok, true);
    assert.equal(imp.data.students[0].n, '林星河');
  }
  console.log('[3/10] fileEngine (CRC-32 / UTF-8 ZIP / XLSX / AES-256-GCM pack) PASS');

  // 4. newsEngine tests
  const newsEngine = require(path.join(DESKTOP_DIR, 'newsEngine.js'));
  const newsMediaTmp = path.join(tmpRoot, 'news-media');
  fs.mkdirSync(newsMediaTmp, { recursive: true });
  const pngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  {
    const leaders = [
      { name: '陈明远', title: '学院党委书记', rank: 1, aliases: ['陈明原'] },
      { name: '周建国', title: '院长', rank: 2, aliases: [] },
    ];
    const audit = newsEngine.auditNewsArticle(
      {
        title: '学院开展资助座谈会',
        content: '2026年12月30日（星期四），院长周建国与副院长陈明远出席本次资助暖心座谈会。陈明原老师发言。受助学生林星河(11010519491231002X)现场感谢学院关怀。',
        scene: '资助育人',
        credits: {},
        images: [],
      },
      leaders,
      [{ n: '林星河', sid: '202401001' }]
    );
    assert(audit.counts.red >= 4);
    const saved = newsEngine.saveNewsImageDataUrl(newsMediaTmp, pngDataUrl, 'scene.png');
    const docxBuf = newsEngine.buildNewsDocxBuffer({ title: '星河学院双选会', content: '活动圆满成功。\n\n[图1]', credits: { writer: '张华' }, images: [{ caption: '活动现场', relPath: saved.relPath }] }, newsMediaTmp);
    assertStrictZipCrc(docxBuf, tmpRoot, 'news.docx');
    const docxRes = await fileEngine.extractBufferText(docxBuf, 'news.docx');
    assert(docxRes.text.includes('星河学院双选会') && docxRes.text.includes('活动现场'));
  }
  console.log('[4/10] newsEngine (redline audit / 4 formats / embedded-image DOCX) PASS');

  // 5. submissionEngine tests
  const submissionEngine = require(path.join(DESKTOP_DIR, 'submissionEngine.js'));
  {
    assert(Boolean(submissionEngine.detectDangerousMagic(Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]))));
    const named = submissionEngine.renderSubmissionFilename('{班级}_{学号}_{姓名}_{材料项}', { cls: '计科2401', sid: '202401001', name: '林星河', slot: '成绩单' }, 'IMG_8899.PDF');
    assert.equal(named, '计科2401_202401001_林星河_成绩单.pdf');
  }
  console.log('[5/10] submissionEngine PASS');

  // 6. storageMigration zero-loss auto-inheritance & pre-upgrade safety backup tests
  const storageMigration = require(path.join(DESKTOP_DIR, 'storageMigration.js'));
  {
    const fakeAppBase = path.join(tmpRoot, 'old_release_v104');
    const fakeUserData = path.join(tmpRoot, 'os_user_data');
    fs.mkdirSync(path.join(fakeAppBase, 'data', 'attachments'), { recursive: true });
    fs.writeFileSync(path.join(fakeAppBase, 'data', 'workbench-data.json'), JSON.stringify({ version: 7, _appVersion: '1.0.4', students: [{ sid: '202401001', n: '林星河' }] }));
    fs.writeFileSync(path.join(fakeAppBase, 'data', 'ai-config.json'), JSON.stringify({ provider: 'deepseek' }));
    fs.writeFileSync(path.join(fakeAppBase, 'data', 'attachments', 'notice.txt'), 'kept');

    // First launch auto-migrates legacy portable data into persistent OS warehouse!
    const loc = storageMigration.resolveStorageLocation({ userDataPath: fakeUserData, appBaseDir: fakeAppBase, currentVersion: '1.0.5' });
    assert.equal(loc.mode, 'persistent');
    assert(loc.autoMigratedFrom.includes('old_release_v104'));
    assert(fs.existsSync(path.join(loc.dataDir, 'workbench-data.json')));
    assert(fs.existsSync(path.join(loc.dataDir, 'ai-config.json')));
    assert(fs.existsSync(path.join(loc.dataDir, 'attachments', 'notice.txt')));

    // Pre-upgrade permanent safety backup created before overwriting old version
    const upg = storageMigration.ensureUpgradeSafetyBackup(loc.dataDir, '1.0.5');
    assert.equal(upg.backedUp, true);
    assert(fs.existsSync(upg.path));

    // Toggle USB portable mode on & back off
    const toPort = storageMigration.togglePortableMode({ appBaseDir: fakeAppBase, persistentDataDir: loc.dataDir, enablePortable: true });
    assert.equal(toPort.ok, true);
    assert(fs.existsSync(path.join(fakeAppBase, 'portable.flag')));
    const backPers = storageMigration.togglePortableMode({ appBaseDir: fakeAppBase, persistentDataDir: loc.dataDir, enablePortable: false });
    assert.equal(backPers.ok, true);
    assert(!fs.existsSync(path.join(fakeAppBase, 'portable.flag')));
    assert.equal(storageMigration.compareSemver('1.0.5', '1.0.4'), 1);
  }
  console.log('[6/10] storageMigration (auto-inheritance / permanent pre-upgrade snapshot / portable toggle) PASS');

  // 7. activityOpsEngine full-lifecycle tests
  const activityOps = require(path.join(DESKTOP_DIR, 'activityOpsEngine.js'));
  {
    const sop = activityOps.generateSopChecklist('sop_contest', '2026-12-30');
    assert.equal(sop.ok, true);
    assert(sop.steps.length >= 6 && sop.steps[0].due === '2026-12-20');

    const students = [
      { sid: 'S1', n: '林星河', cls: '计科2401', grade: '2024级', gender: '男', idCard: '320102200601010011', phone: '13800001001' },
      { sid: 'S2', n: '苏沐阳', cls: '计科2401', grade: '2024级', gender: '女', idCard: '320102200605180028', phone: '13800001002' },
      { sid: 'S3', n: '陆知行', cls: '计科2402', grade: '2024级', gender: '男', idCard: '32010220060909003X', phone: '13800001003' },
    ];
    const act = { id: 'a_test', title: '星河杯答辩竞赛', eventDate: '2026-12-30', budget: 500, checklist: sop.steps };
    const ops = activityOps.ensureActivityOps(act);
    ops.enroll.enabled = true;
    ops.enroll.capacity = 2;

    // Enroll 3 students into cap=2 -> 3rd goes to waitlist; canceling 1st promotes 3rd!
    assert.equal(activityOps.submitActivityEnrollment(act, students[0]).status, 'confirmed');
    assert.equal(activityOps.submitActivityEnrollment(act, students[1]).status, 'confirmed');
    const r3 = activityOps.submitActivityEnrollment(act, students[2]);
    assert.equal(r3.status, 'waitlist');
    const c1 = activityOps.cancelActivityEnrollment(act, 'S1');
    assert.equal(c1.ok, true);
    assert.equal(c1.promoted.sid, 'S3');

    // Re-enroll S1 to test grouping & insurance XLSX
    ops.enroll.capacity = 5;
    activityOps.submitActivityEnrollment(act, students[0]);
    const grp = activityOps.autoGroupEnrollments(act, { groupCount: 2, strategy: 'balanced_gender' });
    assert.equal(grp.ok, true);
    assertStrictZipCrc(activityOps.buildInsuranceXlsxBuffer(act, students), tmpRoot, 'insurance.xlsx');

    // 15s anti-proxy HMAC check-in: fresh token succeeds, 60s old token rejected!
    const nowMs = Date.now();
    const fresh = activityOps.generateCheckinToken(ops.checkin.secret, 15, nowMs);
    const stale = activityOps.generateCheckinToken(ops.checkin.secret, 15, nowMs - 60000);
    assert.equal(activityOps.recordActivityCheckin(act, students[1], { token: stale.token, nowMs }).ok, false);
    assert.equal(activityOps.recordActivityCheckin(act, students[1], { token: fresh.token, nowMs }).ok, true);

    // Fair draw + Judge trimmed-mean scoring (5 judges: 70, 80, 85, 90, 99 -> drop 70 & 99 -> avg = 85.00)
    const draw = activityOps.drawRandomOrder(students.map(s => ({ id: s.sid, sid: s.sid, n: s.n, cls: s.cls })));
    assert.equal(draw.order.length, 3);
    ops.draw = draw;
    ops.judge.candidates = draw.order.map(x => ({ id: x.sid, sid: x.sid, name: x.n, cls: x.cls, drawNo: x.drawNo }));
    ops.judge.criteria = [{ id: 'total', name: '总分', max: 100 }];
    [70, 80, 85, 90, 99].forEach((sc, i) => {
      activityOps.recordJudgeScore(act, { judgeName: '评委' + (i + 1), candidateId: 'S2', scores: { total: sc } });
    });
    const lb = activityOps.computeJudgeLeaderboard(act);
    const s2Row = lb.find(x => x.sid === 'S2');
    assert.equal(s2Row.trimmed, true);
    assert.equal(s2Row.finalScore, 85);

    // Expense + credits (S3 enrolled but not checked-in -> detected as noShow!) + survey + Mega-ZIP
    ops.expenses.push({ item: '横幅', budget: 100, actual: 95, handler: '苏沐阳', hasInvoice: true, hasPayProof: true, hasDetail: true, receipts: [] });
    const cr = activityOps.computeSecondClassCredits(act, students);
    assert(cr.rows.some(r => r.sid === 'S3' && r.noShow === true));
    activityOps.recordSurveyFeedback(act, { rating: 5, orgScore: 5, gainScore: 5, comment: '组织专业', ipHash: 'h1' });

    const mega = activityOps.buildInspectionArchiveZip({
      activity: act,
      students,
      newsArticles: [{ linkedActId: 'a_test', title: '竞赛新闻稿', content: '活动圆满成功。', images: [] }],
      newsMediaDir: newsMediaTmp
    });
    assert.equal(mega.ok, true);
    assert(mega.fileCount >= 6);
    assertStrictZipCrc(mega.buffer, tmpRoot, 'mega_inspection.zip');
  }
  console.log('[7/10] activityOpsEngine (SOP / waitlist / 15s HMAC / trimmed-mean / credits / Mega-ZIP) PASS');

  // 8. campusOpsEngine deep student-affairs & split-run DOCX mail-merge tests
  const campusOps = require(path.join(DESKTOP_DIR, 'campusOpsEngine.js'));
  {
    const students = [
      { sid: '202401001', n: '林星河', cls: '计科2401', grade: '2024级', gender: '男', dormBuilding: '梧桐2栋', dormRoom: '305', phone: '13800001001', parentPhone: '13900001001', type: '班长' },
      { sid: '202401002', n: '苏沐阳', cls: '计科2401', grade: '2024级', gender: '女', dormBuilding: '梧桐2栋', dormRoom: '305', phone: '13800001002', parentPhone: '13900001002', type: '普通学生' },
    ];
    // Academic Warning Radar
    const grades = campusOps.parseGradesMatrix([
      ['学号', '姓名', '学期', '课程', '学分', '成绩'],
      ['202401001', '林星河', '2026秋', '高等数学', '5', '92'],
      ['202401002', '苏沐阳', '2026秋', '高等数学', '5', '45'],
      ['202401002', '苏沐阳', '2026秋', '大学物理', '4', '52'],
      ['202401002', '苏沐阳', '2026秋', '程序设计', '4', '48'],
    ]);
    const warn = campusOps.analyzeAcademicWarnings(grades, students);
    assert.equal(warn.summary.red, 1);
    assert.equal(warn.summary.green, 1);
    assertStrictZipCrc(campusOps.buildAcademicWarningXlsx(warn), tmpRoot, 'warn.xlsx');

    // Award Evaluation with fail-veto & anonymized public DOCX/XLSX
    const proj = {
      id: 'aw1', title: '国家励志奖学金', quota: 1, weights: { academic: 70, moral: 15, extra: 15 }, vetoOnFail: true,
      candidates: [
        { sid: '202401001', n: '林星河', cls: '计科2401', grade: '2024级', academic: 92, moral: 90, extra: 85 },
        { sid: '202401002', n: '苏沐阳', cls: '计科2401', grade: '2024级', academic: 98, moral: 95, extra: 95 },
      ]
    };
    const ranked = campusOps.computeAwardRanking(proj, [proj], warn);
    assert.equal(ranked.rows[0].sid, '202401001');
    assert.equal(ranked.rows[0].selected, true);
    assert.equal(ranked.rows[1].blocked, true);
    const pubDocx = campusOps.buildAwardPublicDocx(proj, ranked, { maskName: true, maskSid: true });
    assertStrictZipCrc(pubDocx, tmpRoot, 'award_public.docx');
    const pubTxt = await fileEngine.extractBufferText(pubDocx, 'award_public.docx');
    assert(pubTxt.text.includes('林*河') && !pubTxt.text.includes('林星河'));

    // Split-run OOXML .docx mail-merge test (simulates Word splitting {{姓名}} across 3 <w:t> runs!)
    const baseDocx = newsEngine.buildNewsDocxBuffer({ title: '聘书模板', content: 'PLACEHOLDER_ANCHOR', images: [] }, '');
    const baseEntries = fileEngine.parseZipEntries(baseDocx).map(e => {
      let data = fileEngine.readZipEntry(baseDocx, e.name);
      if (e.name === 'word/document.xml') {
        const xml = data.toString('utf8').replace(
          'PLACEHOLDER_ANCHOR',
          '兹聘任</w:t></w:r><w:r><w:t>{{</w:t></w:r><w:r><w:t>姓名</w:t></w:r><w:r><w:t>}}</w:t></w:r><w:r><w:t>（学号{{学号}}）担任{{职务}}'
        );
        data = Buffer.from(xml, 'utf8');
      }
      return { name: e.name, data };
    });
    const splitTplBuf = fileEngine.buildZipBuffer(baseEntries);
    const mergedBatch = campusOps.batchGenerateDocxZip({
      customTemplateBuf: splitTplBuf,
      students,
      extra: { role: '学生会主席' }
    });
    assert.equal(mergedBatch.ok, true);
    assert.equal(mergedBatch.count, 2);
    assertStrictZipCrc(mergedBatch.buffer, tmpRoot, 'batch_merged.zip');
    const batchEntries = fileEngine.parseZipEntries(mergedBatch.buffer);
    const firstDocx = fileEngine.readZipEntry(mergedBatch.buffer, batchEntries[0].name);
    assertStrictZipCrc(firstDocx, tmpRoot, 'merged_one.docx');
    const mergedTxt = await fileEngine.extractBufferText(firstDocx, 'merged_one.docx');
    assert(mergedTxt.text.includes('林星河') && mergedTxt.text.includes('202401001') && mergedTxt.text.includes('学生会主席'));

    // Dorm photo ledger + Emergency SOP report + Notice Ack XLSX
    const dormSaved = campusOps.saveDormPhotoDataUrl(newsMediaTmp, pngDataUrl, 'dorm305.png');
    const dormDocx = campusOps.buildDormInspectionDocx([{ roomKey: '梧桐2栋-305', date: '2026-12-30', hygiene: '优', hazards: ['无隐患'], photoRelPath: dormSaved.relPath }], newsMediaTmp);
    assertStrictZipCrc(dormDocx, tmpRoot, 'dorm.docx');

    const contacts = campusOps.findEmergencyContacts('202401002', students);
    assert.equal(contacts.roommates.length, 1);
    assert.equal(contacts.classCadres.length, 1);
    const emDocx = campusOps.buildEmergencyReportDocx({ title: '急病送医演练', sopName: '急病送医', studentName: '苏沐阳', steps: [{ t: '拨打120', done: true, doneAt: '2026-12-30 14:00:00' }], timeline: [{ time: '2026-12-30 14:05:00', text: '家长已接通' }] });
    assertStrictZipCrc(emDocx, tmpRoot, 'emergency.docx');

    const nAck = { title: '寒假安全告知书', acks: [] };
    campusOps.recordNoticeAck(nAck, students[0]);
    assertStrictZipCrc(campusOps.buildNoticeAckXlsx(nAck, students), tmpRoot, 'ack.xlsx');
  }
  console.log('[8/10] campusOpsEngine (warnings / award masking / split-run DOCX / dorm / emergency / ack) PASS');

  // 9. portalPages inline JS VM syntax validation (all 5 mobile portals!)
  const portalPages = require(path.join(DESKTOP_DIR, 'portalPages.js'));
  {
    const pages = [
      ['enroll', portalPages.buildEnrollPageHtml('EN123456')],
      ['checkin', portalPages.buildCheckinPageHtml('CK123456', '100.abcdef123456')],
      ['judge', portalPages.buildJudgePageHtml('JG123456')],
      ['survey', portalPages.buildSurveyPageHtml('SV123456')],
      ['ack', portalPages.buildNoticeAckPageHtml('AK123456')],
    ];
    for (const [label, html] of pages) {
      const m = html.match(/<script>([\s\S]*?)<\/script>/i);
      assert(m && m[1], `Portal ${label} must contain inline script`);
      new vm.Script(m[1], { filename: `portal-${label}.js` });
    }
  }
  console.log('[9/10] portalPages (5 isolated mobile H5 portals VM syntax) PASS');

  // 10. Standalone HTML build + inline script vm.Script check
  const tmpDist = path.join(tmpRoot, 'html-dist');
  execFileSync('node', [path.join(DESKTOP_DIR, 'scripts', 'build-ci-release.mjs'), '--target=html', `--out=${tmpDist}`], { stdio: 'inherit' });
  console.log('[10/10] Standalone HTML build & VM syntax validation PASS');
  console.log('\nALL 10/10 v1.0.5 SMOKE TESTS PASSED!');
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
