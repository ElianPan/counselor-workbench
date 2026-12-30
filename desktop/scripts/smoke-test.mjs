#!/usr/bin/env node
/**
 * Headless cross-platform CI smoke test suite for Counselor Workbench.
 * Validates syntax, privacyGuard, fileEngine (CRC-32 / ZIP / XLSX / encrypted pack),
 * newsEngine (three-review redline audit / 4-format generation / embedded-image .docx),
 * submissionEngine (magic-byte executable guard & template naming), and standalone HTML.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DESKTOP_DIR = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

// 1. JS Syntax check across all source modules
const JS_FILES = [
  'main.js',
  'preload.js',
  'fileEngine.js',
  'noticeParser.js',
  'privacyGuard.js',
  'newsEngine.js',
  'submissionEngine.js',
  'reminderEngine.js',
  'remoteServer.js',
  'src/modules/v110-core.js',
  'src/modules/v110-roster.js',
  'src/modules/v120-studio.js',
  'src/modules/v103-core.js',
  'src/modules/v104-news.js',
];
for (const rel of JS_FILES) {
  execFileSync('node', ['--check', path.join(DESKTOP_DIR, rel)], { stdio: 'inherit' });
}
console.log(`[1/6] JS syntax check PASS (${JS_FILES.length} files)`);

// 2. privacyGuard tests
const privacyGuard = require(path.join(DESKTOP_DIR, 'privacyGuard.js'));
{
  const vault = privacyGuard.createPrivacyVault({
    baseUrl: 'https://api.deepseek.com/v1',
    students: [{ n: '林星河', sid: '202401001' }],
    pseudonymize: true,
  });
  const sample = '联系林星河(202401001)，手机13812345678，身份证11010519491231002X。';
  const masked = vault.scrubText(sample);
  assert(!masked.includes('13812345678'), 'Mobile phone must be stripped');
  assert(!masked.includes('11010519491231002X'), 'ID card must be stripped');
  assert(!masked.includes('林星河'), 'Student name should be pseudonymized');
  const restored = vault.restoreText(masked);
  assert(restored.includes('林星河'), 'Pseudonym should be restored locally');
  assert(!restored.includes('13812345678'), 'Stripped phone must never reappear');

  assert.equal(privacyGuard.isLocalAiEndpoint('http://127.0.0.1:11434/v1'), true);
  assert.equal(privacyGuard.isLocalAiEndpoint('https://api.deepseek.com/v1'), false);
  const localVault = privacyGuard.createPrivacyVault({
    baseUrl: 'http://127.0.0.1:11434/v1',
    students: [{ n: '林星河', sid: '202401001' }],
    pseudonymize: true,
  });
  assert.equal(localVault.scrubText('林星河'), '林星河');
}
console.log('[2/6] privacyGuard PASS');

// 3. fileEngine CRC-32, ZIP, XLSX & encrypted migration pack tests
const fileEngine = require(path.join(DESKTOP_DIR, 'fileEngine.js'));
{
  const zipBuf = fileEngine.buildZipBuffer([
    { name: '中文测试/名单.txt', data: Buffer.from('123456789', 'utf8') },
  ]);
  const entries = fileEngine.parseZipEntries(zipBuf);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, '中文测试/名单.txt');
  assert.equal(fileEngine.readZipEntry(zipBuf, entries[0].name).toString('utf8'), '123456789');

  const xlsxBuf = fileEngine.buildXlsxBuffer([
    {
      name: '花名册',
      headers: ['学号', '姓名', '身份证号'],
      rows: [['202401001', '林星河', '11010519491231002X']],
    },
  ]);
  const xlsxRes = await fileEngine.extractBufferText(xlsxBuf, 'test.xlsx');
  assert(xlsxRes.text.includes('202401001') && xlsxRes.text.includes('林星河'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-smoke-'));
  try {
    const attDir = path.join(tmpDir, 'attachments');
    fs.mkdirSync(attDir, { recursive: true });
    fs.writeFileSync(path.join(attDir, 'note.txt'), 'hello', 'utf8');
    const packPath = path.join(tmpDir, 'backup.wbpack');
    const exp = fileEngine.exportFullMigrationPack({ students: [{ n: '林星河' }] }, attDir, packPath, 'TestPass123!');
    assert.equal(exp.ok, true);
    assert.equal(exp.encrypted, true);

    const restoreAtt = path.join(tmpDir, 'restored_att');
    const imp = fileEngine.importFullMigrationPack(packPath, restoreAtt, 'TestPass123!');
    assert.equal(imp.ok, true);
    assert.equal(imp.data.students[0].n, '林星河');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
console.log('[3/6] fileEngine (CRC-32 / UTF-8 ZIP / XLSX / AES-256-GCM pack) PASS');

// 4. newsEngine redline audit, 4-format offline drafting & embedded-image .docx export
const newsEngine = require(path.join(DESKTOP_DIR, 'newsEngine.js'));
{
  const leaders = [
    { name: '陈明远', title: '学院党委书记', rank: 1, aliases: ['陈明原'] },
    { name: '周建国', title: '院长', rank: 2, aliases: [] },
  ];
  const dirtyText =
    '2026年12月30日（星期四），院长周建国与副院长陈明远出席本次资助暖心座谈会。' +
    '会上强调要融会贯通、发扬艰苦朴素作风，同学们反映收获很大。陈明原老师随后发言。' +
    '受助学生林星河(11010519491231002X)现场感谢学院关怀。';
  const audit = newsEngine.auditNewsArticle(
    {
      title: '学院开展资助座谈会',
      content: dirtyText,
      scene: '资助育人',
      credits: { writer: '', photo: '', reviewer1: '', reviewer2: '', reviewer3: '' },
      images: [],
    },
    leaders,
    [{ n: '林星河', sid: '202401001' }]
  );
  assert(audit.counts.red >= 4, `Expected >=4 red redlines, got ${audit.counts.red}`);
  assert(audit.issues.some((i) => /星期三/.test(i.title + (i.detail || '') + (i.fixText || ''))), 'Should flag weekday mismatch');
  assert(audit.issues.some((i) => /排序/.test((i.category || '') + i.title)), 'Should flag leader rank inversion');
  assert(audit.issues.some((i) => /身份证/.test(i.title)), 'Should flag ID card leakage');

  for (const fmt of ['official', 'wechat', 'brief', 'flash']) {
    const draft = newsEngine.buildLocalNewsDraft({
      title: '星河学院举办春季双选会',
      scene: '学风建设',
      format: fmt,
      eventDate: '2026-04-15',
      location: '学术报告厅',
      organizer: '学院学工办',
      audience: '2026届本科毕业生',
      headcount: '180余名',
      highlights: '共有25家重点企业来校宣讲，现场投递简历300余份。',
    });
    assert(draft.title && draft.content && draft.content.length > 30, `Format ${fmt} should be generated`);
  }

  // 1x1 PNG pixel saved to temp newsMediaDir for embedded-image .docx verification
  const tmpMedia = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-news-media-'));
  try {
    const pngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const saved = newsEngine.saveNewsImageDataUrl(tmpMedia, pngDataUrl, 'scene.png');
    assert.equal(saved.ok, true);
    const docxBuf = newsEngine.buildNewsDocxBuffer(
      {
        title: '星河学院举办春季双选会',
        content: '为进一步促进毕业生高质量充分就业。\n\n[图1]\n\n本次双选会取得了圆满成功。',
        credits: { writer: '张华', photo: '李明', reviewer1: '王老师', reviewer2: '周建国', reviewer3: '陈明远' },
        images: [{ caption: '双选会活动现场', relPath: saved.relPath }],
      },
      tmpMedia
    );
    const docxEntries = fileEngine.parseZipEntries(docxBuf);
    assert(docxEntries.some((e) => e.name.startsWith('word/media/image1.')), 'DOCX should embed image1');
    const docxRes = await fileEngine.extractBufferText(docxBuf, 'news.docx');
    assert(docxRes.text.includes('星河学院举办春季双选会') && docxRes.text.includes('双选会活动现场'));

    // Strict Python zipfile CRC-32 check on DOCX
    const docxFile = path.join(tmpMedia, 'out.docx');
    fs.writeFileSync(docxFile, docxBuf);
    const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
    execFileSync(pyCmd, ['-c', `import zipfile, sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None`, docxFile], { stdio: 'inherit' });
  } finally {
    fs.rmSync(tmpMedia, { recursive: true, force: true });
  }
}
console.log('[4/6] newsEngine (redline audit / 4 formats / embedded-image DOCX + CRC-32) PASS');

// 5. submissionEngine executable magic-byte guard & naming template
const submissionEngine = require(path.join(DESKTOP_DIR, 'submissionEngine.js'));
{
  const fakeExe = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]); // PE MZ header disguised as .pdf
  const danger = submissionEngine.detectDangerousMagic(fakeExe);
  assert(Boolean(danger), 'Disguised PE executable must be blocked by magic bytes');

  const named = submissionEngine.renderSubmissionFilename(
    '{班级}_{学号}_{姓名}_{材料项}',
    {
      cls: '计科2401',
      sid: '202401001',
      name: '林星河',
      grade: '2024级',
      activityTitle: '国家励志奖学金评审',
      slot: '成绩单',
    },
    'IMG_8899.PDF'
  );
  assert.equal(named, '计科2401_202401001_林星河_成绩单.pdf');
}
console.log('[5/6] submissionEngine (magic-byte guard & naming template) PASS');

// 6. Standalone HTML build + inline script vm.Script check
const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-html-smoke-'));
try {
  execFileSync('node', [path.join(DESKTOP_DIR, 'scripts', 'build-ci-release.mjs'), '--target=html', `--out=${tmpDist}`], {
    stdio: 'inherit',
  });
} finally {
  fs.rmSync(tmpDist, { recursive: true, force: true });
}
console.log('[6/6] Standalone HTML build & VM syntax validation PASS');
console.log('\nALL SMOKE TESTS PASSED!');
