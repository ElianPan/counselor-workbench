#!/usr/bin/env node
/**
 * Cross-platform CI & open-source release builder for Counselor Workbench.
 * Builds self-contained HTML preview, Windows x64 portable UTF-8 ZIP, and
 * macOS arm64 ad-hoc strict-signed ZIP directly from npm-installed Electron.
 *
 * Usage:
 *   node scripts/build-ci-release.mjs --target=html [--out=../dist]
 *   node scripts/build-ci-release.mjs --target=win  [--out=../dist]
 *   node scripts/build-ci-release.mjs --target=mac  [--out=../dist]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DESKTOP_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(DESKTOP_DIR, '..');

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] ?? 'true'] : [a, 'true'];
  })
);
const TARGET = args.target || 'html';
const OUT_DIR = path.resolve(DESKTOP_DIR, args.out || path.join(REPO_ROOT, 'dist'));

const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP_DIR, 'package.json'), 'utf8'));
const ver = pkg.version;
const verTag = `v${ver}`;

const APP_FILES = [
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
  'package.json',
  'src/workbench.html',
  'src/icon.png',
  'src/modules/v110-theme-ux.css',
  'src/modules/v110-core.js',
  'src/modules/v110-roster.js',
  'src/modules/v120-ux.css',
  'src/modules/v120-studio.js',
  'src/modules/v103-ux-motion.css',
  'src/modules/v103-core.js',
  'src/modules/v104-news.css',
  'src/modules/v104-news.js',
  'src/modules/v105-ops.css',
  'src/modules/v105-activity-ops.js',
  'src/modules/v105-campus-ops.js',
];
const PROD_DEPS = ['qrcode-generator', 'unpdf'];

const WIN_README = `辅导员工作台（Windows 绿色免安装版 ${verTag}）
=====================================================

一、快速启动
1. 请将本压缩包完整解压到非系统盘或文档目录（如 D:\\辅导员工作台 或桌面），双击「辅导员工作台.exe」运行。
2. 首次运行若提示“Windows 已保护你的电脑”，点击「更多信息」→「仍要运行」；如弹出防火墙提示请勾选允许访问（手机远程控制与学生扫码交件需要）。

二、${verTag} 核心特性
- 精细化多届多班花名册：支持 Excel/CSV 导入、17 列显隐、敏感信息脱敏与单项明文复制、GB11643 身份证体检、零公式 VLOOKUP 补全与学籍异动。
- 活动全生命周期作战室：支持 ZIP/Word/PDF/Excel 与微信/QQ 通知二合一导入、自动整理学生手机免登提交文件并按积木模板改名、离线 6 维+AI 双引擎预审。
- 新闻宣传工坊：活动一键带入起稿、一稿四变（官网/官微/简报/快讯）、纯本地三审三校红线排雷仪、配图瘦身与马赛克水印、4 皮肤公众号直粘排版、原生含图 .docx Word 导出。
- 纯国内校园网免翻墙：国内直连定位与腾讯天气、静态节假日、主进程 AI 隐私防火墙、办公室隐私锁屏、手机远程控制与 14 天自动快照。

三、数据存放与版本升级自动继承（v1.0.5 全面升级）
- 默认启用「固定数据仓模式」（数据自动保存在本机用户目录，今后升级 v1.0.6、v1.0.7… 解压双击即自动 100% 继承全部历史数据、附件与配置，无需再手动复制 data 文件夹！）；
- 首次从旧版绿色文件夹升级时，可直接在软件内点「🔄 数据继承/更新」一键无损迁入旧版文件夹，升级前自动留存永久保险快照；也支持随时切换 U 盘便携模式。
- 项目开源主页：https://github.com/ElianPan/counselor-workbench
`;

const MAC_README = `辅导员工作台（Mac 桌面版 ${verTag} · Apple Silicon arm64）
===========================================================

适用机型：Apple 芯片 Mac（M1 / M2 / M3 / M4 系列）。

一、怎么打开
1. 解压后把整个文件夹放到桌面或「文稿」，双击「辅导员工作台.app」即可运行。
2. 如经微信/浏览器下载后提示“无法验证开发者”或“已损坏”，请右键 App →「打开」，或在终端执行：
   xattr -cr <解压后的文件夹路径>

二、数据存放与版本升级自动继承（v1.0.5 全面升级）
- 默认启用「固定数据仓模式」（~/Library/Application Support/辅导员工作台/data），今后升级任意新版解压打开即自动 100% 继承全部历史数据、附件与配置；也可在软件内「🔄 数据继承/更新」一键迁入旧版目录或切换 U 盘便携模式。
- 点左上角红色关闭按钮会隐藏至顶部菜单栏后台运行（便于提醒与手机连接）；按 Command + Q 彻底退出。
- 项目开源主页：https://github.com/ElianPan/counselor-workbench
`;

function copyDirClean(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (ent.name === '.DS_Store' || ent.name.startsWith('._')) continue;
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isSymbolicLink()) {
      fs.symlinkSync(fs.readlinkSync(s), d);
    } else if (ent.isDirectory()) {
      copyDirClean(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

function syncAppCode(targetAppDir) {
  fs.rmSync(targetAppDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(targetAppDir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(targetAppDir, 'node_modules'), { recursive: true });

  for (const rel of APP_FILES) {
    const src = path.join(DESKTOP_DIR, rel);
    const dst = path.join(targetAppDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
  for (const dep of PROD_DEPS) {
    copyDirClean(
      path.join(DESKTOP_DIR, 'node_modules', dep),
      path.join(targetAppDir, 'node_modules', dep)
    );
  }
}

function getPythonCmd() {
  for (const cmd of process.platform === 'win32' ? ['python', 'python3', 'py'] : ['python3', 'python']) {
    try {
      execFileSync(cmd, ['--version'], { stdio: 'ignore' });
      return cmd;
    } catch {}
  }
  throw new Error('Python 3 is required for deterministic UTF-8 ZIP packaging.');
}

function buildStandaloneHtml(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const outHtml = path.join(outDir, `Counselor-Workbench-Standalone-${verTag}.html`);
  let html = fs.readFileSync(path.join(DESKTOP_DIR, 'src', 'workbench.html'), 'utf8');
  html = html.replace(
    /<link\s+rel="stylesheet"\s+href="modules\/([a-zA-Z0-9._-]+\.css)">/g,
    (_, fname) => {
      const css = fs.readFileSync(path.join(DESKTOP_DIR, 'src', 'modules', fname), 'utf8');
      return `<style>\n/* inlined: modules/${fname} */\n${css}\n</style>`;
    }
  );
  html = html.replace(
    /<script\s+src="modules\/([a-zA-Z0-9._-]+\.js)"><\/script>/g,
    (_, fname) => {
      const js = fs.readFileSync(path.join(DESKTOP_DIR, 'src', 'modules', fname), 'utf8');
      return `<script>\n/* inlined: modules/${fname} */\n${js}\n</script>`;
    }
  );
  if (/<link[^>]+href="modules\/|<script[^>]+src="modules\//.test(html)) {
    throw new Error('Standalone HTML still contains unresolved modules/ references.');
  }

  // Validate every inline <script> block with Node vm.Script
  const scriptMatches = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  if (scriptMatches.length < 6) {
    throw new Error(`Expected >= 6 inline scripts, got ${scriptMatches.length}`);
  }
  scriptMatches.forEach((m, idx) => {
    new vm.Script(m[1], { filename: `inline-script-${idx + 1}.js` });
  });

  fs.writeFileSync(outHtml, html, 'utf8');
  const kb = (fs.statSync(outHtml).size / 1024).toFixed(1);
  console.log(`HTML_OK path=${outHtml} size=${kb}KB scripts=${scriptMatches.length}`);
  return outHtml;
}

function ensureElectronBinary() {
  const distDir = path.join(DESKTOP_DIR, 'node_modules', 'electron', 'dist');
  const marker = process.platform === 'darwin'
    ? path.join(distDir, 'Electron.app')
    : path.join(distDir, 'electron.exe');
  if (!fs.existsSync(marker)) {
    console.log('Electron binary missing; running node_modules/electron/install.js ...');
    execFileSync(process.execPath, [path.join(DESKTOP_DIR, 'node_modules', 'electron', 'install.js')], {
      cwd: DESKTOP_DIR,
      stdio: 'inherit',
    });
  }
  if (!fs.existsSync(marker)) {
    throw new Error(`Electron binary still not found at ${marker}`);
  }
  return distDir;
}

function buildWindowsPortable(outDir) {
  if (process.platform !== 'win32') {
    throw new Error('Windows CI portable build should run on windows-latest (process.platform === "win32").');
  }
  const electronDist = ensureElectronBinary();
  fs.mkdirSync(outDir, { recursive: true });
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), `wb-ci-win-${verTag}-`));
  try {
    const winStage = path.join(stageDir, '辅导员工作台');
    copyDirClean(electronDist, winStage);

    // Customize executable name, icon and version metadata via resedit-cli (direct Node call avoids cmd.exe UTF-8 issues)
    const srcExe = path.join(winStage, 'electron.exe');
    const dstExe = path.join(winStage, '辅导员工作台.exe');
    const icoPath = path.join(DESKTOP_DIR, 'assets', 'icon.ico');
    const reseditCli = path.join(DESKTOP_DIR, 'node_modules', 'resedit-cli', 'dist', 'cli.js');
    const ver4 = `${ver}.0`;
    execFileSync(
      process.execPath,
      [
        reseditCli,
        '--in', srcExe,
        '--out', dstExe,
        '--ignore-signed',
        '--icon', `1,${icoPath}`,
        '--product-name', '辅导员工作台',
        '--file-description', '高校本科生辅导员暨学院学生会专属工作台',
        '--company-name', 'Counselor Workbench Contributors',
        '--product-version', ver4,
        '--file-version', ver4,
        '--original-filename', '辅导员工作台.exe',
      ],
      { stdio: 'inherit' }
    );
    fs.unlinkSync(srcExe);

    // Replace default_app.asar with our unpacked app sources + prod deps
    const defaultAsar = path.join(winStage, 'resources', 'default_app.asar');
    if (fs.existsSync(defaultAsar)) fs.unlinkSync(defaultAsar);
    syncAppCode(path.join(winStage, 'resources', 'app'));

    fs.writeFileSync(path.join(winStage, '使用说明.txt'), '\uFEFF' + WIN_README.replace(/\n/g, '\r\n'), 'utf8');

    const outZip = path.join(outDir, `Counselor-Workbench-Windows-x64-Portable-${verTag}.zip`);
    const py = getPythonCmd();
    const pyZipWin = `
import os, zipfile, sys
src_root, out_zip = sys.argv[1], sys.argv[2]
base_parent = os.path.dirname(src_root)
with zipfile.ZipFile(out_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for root, dirs, files in os.walk(src_root):
        dirs[:] = [d for d in dirs if d != '__MACOSX']
        for fn in files:
            if fn == '.DS_Store' or fn.startswith('._'):
                continue
            fp = os.path.join(root, fn)
            arc = os.path.relpath(fp, base_parent).replace(os.sep, '/')
            zi = zipfile.ZipInfo(arc)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.flag_bits |= 0x800
            st = os.stat(fp)
            zi.external_attr = (st.st_mode & 0xFFFF) << 16
            with open(fp, 'rb') as f:
                zf.writestr(zi, f.read())

non_utf8 = 0
with zipfile.ZipFile(out_zip, 'r') as zf:
    for info in zf.infolist():
        if any(ord(c) > 127 for c in info.filename) and (info.flag_bits & 0x800) == 0:
            non_utf8 += 1
print(f"WIN_ZIP_OK path={out_zip} size={os.path.getsize(out_zip)} non_utf8_cn={non_utf8}")
assert non_utf8 == 0
`;
    execFileSync(py, ['-c', pyZipWin, winStage, outZip], {
      stdio: 'inherit',
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    });
    return outZip;
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function buildMacArm64(outDir) {
  if (process.platform !== 'darwin') {
    throw new Error('macOS CI build must run on macos-latest (darwin arm64).');
  }
  const electronDist = ensureElectronBinary();
  const electronApp = path.join(electronDist, 'Electron.app');
  fs.mkdirSync(outDir, { recursive: true });
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), `wb-ci-mac-${verTag}-`));
  try {
    const macFolderName = `辅导员工作台-Mac版-${verTag}`;
    const macStageDir = path.join(stageDir, macFolderName);
    const macStageApp = path.join(macStageDir, '辅导员工作台.app');
    fs.mkdirSync(macStageDir, { recursive: true });
    execFileSync('ditto', ['--norsrc', electronApp, macStageApp], { stdio: 'inherit' });

    // Replace icon & remove default_app.asar
    const resDir = path.join(macStageApp, 'Contents', 'Resources');
    fs.copyFileSync(path.join(DESKTOP_DIR, 'assets', 'icon.icns'), path.join(resDir, 'electron.icns'));
    const defaultAsar = path.join(resDir, 'default_app.asar');
    if (fs.existsSync(defaultAsar)) fs.unlinkSync(defaultAsar);
    syncAppCode(path.join(resDir, 'app'));
    fs.writeFileSync(path.join(macStageDir, '使用说明.txt'), MAC_README, 'utf8');

    // Update Info.plist metadata
    const plistPath = path.join(macStageApp, 'Contents', 'Info.plist');
    const plistUpdates = [
      ['CFBundleDisplayName', '辅导员工作台'],
      ['CFBundleName', '辅导员工作台'],
      ['CFBundleIdentifier', 'com.counselor.workbench'],
      ['CFBundleShortVersionString', ver],
      ['CFBundleVersion', ver],
      ['LSApplicationCategoryType', 'public.app-category.productivity'],
    ];
    for (const [k, v] of plistUpdates) {
      try {
        execFileSync('/usr/libexec/PlistBuddy', ['-c', `Set :${k} ${v}`, plistPath], { stdio: 'ignore' });
      } catch {
        execFileSync('/usr/libexec/PlistBuddy', ['-c', `Add :${k} string ${v}`, plistPath], { stdio: 'ignore' });
      }
    }

    // Ad-hoc deep strict codesign
    execFileSync('xattr', ['-cr', macStageDir], { stdio: 'inherit' });
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', '--identifier', 'com.counselor.workbench', macStageApp], { stdio: 'inherit' });
    execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', macStageApp], { stdio: 'inherit' });

    const outZip = path.join(outDir, `Counselor-Workbench-macOS-arm64-${verTag}.zip`);
    const py = getPythonCmd();
    const pyZipMac = `
import os, stat, zipfile, sys
src_root, out_zip = sys.argv[1], sys.argv[2]
base_parent = os.path.dirname(src_root)
with zipfile.ZipFile(out_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for root, dirs, files in os.walk(src_root, followlinks=False):
        dirs[:] = [d for d in dirs if d != '__MACOSX']
        for name in list(dirs) + list(files):
            if name == '.DS_Store' or name.startswith('._'):
                continue
            fp = os.path.join(root, name)
            st = os.lstat(fp)
            if stat.S_ISLNK(st.st_mode):
                if name in dirs:
                    dirs.remove(name)
                arc = os.path.relpath(fp, base_parent).replace(os.sep, '/')
                zi = zipfile.ZipInfo(arc)
                zi.create_system = 3
                zi.compress_type = zipfile.ZIP_STORED
                zi.flag_bits |= 0x800
                zi.external_attr = (stat.S_IFLNK | 0o777) << 16
                zf.writestr(zi, os.readlink(fp))
            elif stat.S_ISREG(st.st_mode):
                arc = os.path.relpath(fp, base_parent).replace(os.sep, '/')
                zi = zipfile.ZipInfo(arc)
                zi.create_system = 3
                zi.compress_type = zipfile.ZIP_DEFLATED
                zi.flag_bits |= 0x800
                zi.external_attr = (st.st_mode & 0xFFFF) << 16
                with open(fp, 'rb') as f:
                    zf.writestr(zi, f.read())

non_utf8 = 0
symlinks = 0
with zipfile.ZipFile(out_zip, 'r') as zf:
    for info in zf.infolist():
        if any(ord(c) > 127 for c in info.filename) and (info.flag_bits & 0x800) == 0:
            non_utf8 += 1
        if stat.S_ISLNK(info.external_attr >> 16):
            symlinks += 1
print(f"MAC_ZIP_OK path={out_zip} size={os.path.getsize(out_zip)} symlinks={symlinks} non_utf8_cn={non_utf8}")
assert non_utf8 == 0
assert symlinks > 0
`;
    execFileSync(py, ['-c', pyZipMac, macStageDir, outZip], { stdio: 'inherit' });

    // Round-trip unzip and strict re-verify codesign
    const verifyDir = path.join(stageDir, 'verify');
    fs.mkdirSync(verifyDir, { recursive: true });
    execFileSync('ditto', ['-x', '-k', outZip, verifyDir], { stdio: 'inherit' });
    execFileSync('codesign', ['--verify', '--deep', '--strict', path.join(verifyDir, macFolderName, '辅导员工作台.app')], { stdio: 'inherit' });
    console.log('MAC_ROUNDTRIP_CODESIGN_OK');
    return outZip;
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

if (TARGET === 'html') {
  buildStandaloneHtml(OUT_DIR);
} else if (TARGET === 'win') {
  buildWindowsPortable(OUT_DIR);
} else if (TARGET === 'mac') {
  buildMacArm64(OUT_DIR);
} else {
  throw new Error(`Unknown --target=${TARGET} (expected html | win | mac)`);
}
