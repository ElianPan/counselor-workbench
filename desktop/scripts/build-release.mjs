#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DESKTOP_DIR = path.resolve(__dirname, '..');
const WORK_ROOT = path.resolve(DESKTOP_DIR, '..');
const RELEASE_DIR = path.join(WORK_ROOT, '发布');
const WIN_BASE = path.join(RELEASE_DIR, '辅导员工作台');
const MAC_BASE_APP = path.join(RELEASE_DIR, '辅导员工作台-Mac版', '辅导员工作台.app');

const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP_DIR, 'package.json'), 'utf8'));
const verTag = 'v' + pkg.version;
const overwrite = process.argv.includes('--overwrite');

const OUT_HTML = path.join(WORK_ROOT, `辅导员工作台-${verTag}.html`);
const OUT_WIN_ZIP = path.join(RELEASE_DIR, `辅导员工作台-Windows绿色版-${verTag}.zip`);
const OUT_MAC_ZIP = path.join(RELEASE_DIR, `辅导员工作台-Mac版-arm64-${verTag}.zip`);
const OUT_MAC_DIR = path.join(RELEASE_DIR, `辅导员工作台-Mac版-${verTag}`);

if (!overwrite) {
  for (const p of [OUT_WIN_ZIP, OUT_MAC_ZIP]) {
    if (fs.existsSync(p)) {
      console.error(`目标包已存在（保护历史版本不被覆盖）：${p}\n如需重新打包同一版本，请传入 --overwrite`);
      process.exit(1);
    }
  }
}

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
  'src/modules/v105-campus-ops.js'
];
const PROD_DEPS = ['qrcode-generator', 'unpdf'];

function copyDirClean(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (ent.name === '.DS_Store' || ent.name === '._*') continue;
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

const WIN_README = `辅导员工作台（Windows 绿色免安装版 ${verTag}）
=====================================================

一、快速启动
1. 请将本压缩包完整解压到非系统盘或文档目录（如 D:\\辅导员工作台 或桌面），双击「辅导员工作台.exe」运行。
2. 首次运行若提示“Windows 已保护你的电脑”，点击「更多信息」→「仍要运行」；如弹出防火墙提示请勾选允许访问（手机远程控制需要）。

二、${verTag} 核心功能亮点（📰 高校新闻宣传工坊全套落地 + 完整继承 v1.0.3 全部纯校园网能力）
1. 【一稿四变 · 智能起稿工坊（深度挂接活动中心）】：
   - 活动卡片与活动作战室一键点击「📰 写新闻稿」，自动带入活动时间、地点、部门、人数与摘要，支持 11 种高校经典宣传场景与「官网通稿 / 官微推文 / 上级简报 / 班级快讯」一稿四变独立切换（离线模板保底 + 可选 DeepSeek 隐私脱敏润色），支持右侧 AI 副驾驶直接创建新闻草稿。
2. 【高校宣传红线「三审三校」本地离线排雷仪】：
   - 内置《学院领导与老师标准职务名录》，自动核查领导姓名错写、头衔写错与同句出场排序倒置；
   - 自动交叉核验正文日期与真实星期几是否一致、48 条高校高频错别字与涉政宣传红线、学生身份证/手机号/学号及资助/心理类真名防误露，支持错字/星期错误「⚡ 一键修正」与三审三校留痕落款。
3. 【现场配图一键瘦身打码水印 + 公众号直粘排版 + 原生含图 Word (.docx) 导出】：
   - 多选现场原图自动压成 ≤1080px 微信秒传清晰图（可选统一 16:9 横图），内置鼠标涂抹马赛克打码与学院角标文字水印画板、排序与图注管理；
   - 内置 4 套高校官微精美皮肤（党建红 / 学院蓝 / 青碧绿 / 极简雅黑），一键复制富文本直接粘贴进微信公众号后台出完整排版；支持零依赖导出真实内嵌配图、首行缩进公文格式与三审三校落款的原生 .docx Word 文档。
4. 【宣传稿件库 · 照去年写今年 · 考核统计直出与述职自动并入】：
   - 按渠道/场景/状态沉淀全部历史新闻稿并记录发稿链接，支持往年同款一键克隆改写今年新版；
   - 内置高校育人金句语料库与自定义收藏；按学期统计渠道分布与撰稿排行榜，支持原生 .xlsx 宣传考核台账导出并自动汇总并入「学期述职报告」。
5. 【完整继承 v1.0.3 全部纯校园网免翻墙能力】：
   - 纯国内 IP 定位与腾讯天气直连+节假日、20 路并发零丢失流式收件与自动整理改名、主进程 AI 隐私防火墙、宿舍 NAT 友好限流、左侧栏智能调宽、深色/护眼全清白、双引擎材料预审与趣味微动效。

三、数据隐私与备份
- 所有数据与原通知附件保存在 exe 同级 data\\ 目录（API Key 与远程口令独立保存，不随普通备份导出）；
- 每天自动在 data\\backups\\ 保留最近 14 天快照；关闭窗口默认最小化到右下角托盘继续后台运行与支持手机连接，右键托盘图标可彻底退出。
`;

const MAC_README = `辅导员工作台（Mac 桌面版 ${verTag} · Apple 芯片 arm64）
===========================================================

适用机型：Apple 芯片 Mac（M1 / M2 / M3 / M4 / M5 系列）。

一、怎么打开
1. 解压后把整个文件夹放到桌面或「文稿」，双击「辅导员工作台.app」即可运行。
2. 如通过微信/网盘传输后系统提示“无法验证开发者”：右键 App →「打开」→ 弹窗中再点「打开」，或在终端执行：xattr -cr <本文件夹路径>

二、${verTag} 核心特性（与 Windows 绿色版功能完全一致，迁移包与 JSON 备份完全互通）
- 📰 高校新闻宣传工坊全套能力：活动作战室一键带入素材起稿 + 「官网通稿 / 官微推文 / 上级简报 / 班级快讯」一稿四变 + 11 场景模板与高校金句库；
- 🛡 三审三校红线本地离线排雷仪：支持《学院领导与老师标准职务名录》核查姓名错写/头衔写错/同句出场排序、日期星期交叉校验、48 条错别字与涉政红线、学生隐私与资助真名防误露，一键修正并记录审稿意见；
- 🖼 现场配图与多端输出：Canvas 自动瘦身压缩与统一 16:9 裁切、交互式涂抹马赛克打码与学院文字水印、4 套高校官微皮肤一键复制富文本直粘微信公众号后台、原生零依赖含图规范公文 Word (.docx) 导出；
- 📚 宣传稿件库与考核：往年同款一键克隆改写今年新版、发稿渠道与撰稿人统计看板、原生 .xlsx 宣传考核台账导出并自动汇总并入「学期述职报告」；
- 完整继承 v1.0.3 全部纯国内校园网免翻墙定位天气/节假日、并发流式收件整理、AI 隐私防火墙、双引擎材料预审、左侧栏智能调宽与趣味微动效。

三、退出方式
- 点窗口左上角红色 × 隐藏到顶部菜单栏后台继续运行（方便手机远程访问与到期提醒）；按 Command + Q 彻底退出。
`;

// 1. Pre-flight syntax checks
console.log('1/6 Checking JS syntax...');
for (const f of ['fileEngine.js', 'noticeParser.js', 'privacyGuard.js', 'newsEngine.js', 'storageMigration.js', 'activityOpsEngine.js', 'campusOpsEngine.js', 'portalPages.js', 'submissionEngine.js', 'reminderEngine.js', 'remoteServer.js', 'preload.js', 'main.js', 'src/modules/v110-core.js', 'src/modules/v110-roster.js', 'src/modules/v120-studio.js', 'src/modules/v103-core.js', 'src/modules/v104-news.js', 'src/modules/v105-activity-ops.js', 'src/modules/v105-campus-ops.js']) {
  execFileSync('node', ['--check', path.join(DESKTOP_DIR, f)], { stdio: 'inherit' });
}

// 2. Sync standalone HTML preview (inlining src/modules/* so single-file preview works 100% offline!)
console.log('2/6 Writing self-contained standalone HTML preview:', OUT_HTML);
let standaloneHtml = fs.readFileSync(path.join(DESKTOP_DIR, 'src', 'workbench.html'), 'utf8');
standaloneHtml = standaloneHtml.replace(
  /<link\s+rel="stylesheet"\s+href="modules\/([a-zA-Z0-9._-]+\.css)">/g,
  (_, fname) => {
    const css = fs.readFileSync(path.join(DESKTOP_DIR, 'src', 'modules', fname), 'utf8');
    return `<style>\n/* inlined: modules/${fname} */\n${css}\n</style>`;
  }
);
standaloneHtml = standaloneHtml.replace(
  /<script\s+src="modules\/([a-zA-Z0-9._-]+\.js)"><\/script>/g,
  (_, fname) => {
    const js = fs.readFileSync(path.join(DESKTOP_DIR, 'src', 'modules', fname), 'utf8');
    return `<script>\n/* inlined: modules/${fname} */\n${js}\n</script>`;
  }
);
if (/<link[^>]+href="modules\/|<script[^>]+src="modules\//.test(standaloneHtml)) {
  throw new Error('Standalone HTML still contains unresolved modules/ references!');
}
fs.writeFileSync(OUT_HTML, standaloneHtml, 'utf8');

// 3. Build in non-iCloud temp directory (prevents macOS FileProvider codesign detritus error)
const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), `wb-release-${verTag}-`));
console.log('3/6 Staging in clean local tmp:', stageDir);

try {
  // ---- Windows Portable Build ----
  const winStage = path.join(stageDir, 'win', '辅导员工作台');
  execFileSync('ditto', ['--norsrc', WIN_BASE, winStage], { stdio: 'inherit' });
  fs.rmSync(path.join(winStage, 'data'), { recursive: true, force: true });
  syncAppCode(path.join(winStage, 'resources', 'app'));
  fs.writeFileSync(path.join(winStage, '使用说明.txt'), '\uFEFF' + WIN_README.replace(/\n/g, '\r\n'), 'utf8');

  console.log('4/6 Packaging Windows UTF-8 ZIP...');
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
print(f"WIN_ZIP_OK size={os.path.getsize(out_zip)} non_utf8_cn={non_utf8}")
assert non_utf8 == 0
`;
  const tmpWinZip = path.join(stageDir, 'win.zip');
  execFileSync('python3', ['-c', pyZipWin, winStage, tmpWinZip], { stdio: 'inherit' });
  fs.copyFileSync(tmpWinZip, OUT_WIN_ZIP);

  // ---- Mac arm64 Build + Strict Codesign ----
  const macFolderName = `辅导员工作台-Mac版-${verTag}`;
  const macStageDir = path.join(stageDir, 'mac', macFolderName);
  const macStageApp = path.join(macStageDir, '辅导员工作台.app');
  fs.mkdirSync(macStageDir, { recursive: true });
  execFileSync('ditto', ['--norsrc', MAC_BASE_APP, macStageApp], { stdio: 'inherit' });
  syncAppCode(path.join(macStageApp, 'Contents', 'Resources', 'app'));
  fs.writeFileSync(path.join(macStageDir, '使用说明.txt'), MAC_README, 'utf8');

  // Update CFBundleShortVersionString / CFBundleVersion in Info.plist if present
  const plistPath = path.join(macStageApp, 'Contents', 'Info.plist');
  if (fs.existsSync(plistPath)) {
    try {
      execFileSync('/usr/libexec/PlistBuddy', ['-c', `Set :CFBundleShortVersionString ${pkg.version}`, plistPath]);
      execFileSync('/usr/libexec/PlistBuddy', ['-c', `Set :CFBundleVersion ${pkg.version}`, plistPath]);
    } catch (e) {}
  }

  console.log('5/6 Stripping xattr & codesigning Mac arm64 app...');
  execFileSync('xattr', ['-cr', macStageDir], { stdio: 'inherit' });
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', '--identifier', 'com.counselor.workbench', macStageApp], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', macStageApp], { stdio: 'inherit' });

  // Package Mac ZIP preserving symlinks (critical for .framework bundles) and setting UTF-8 flag 0x800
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
print(f"MAC_ZIP_OK size={os.path.getsize(out_zip)} symlinks={symlinks} non_utf8_cn={non_utf8}")
assert non_utf8 == 0
assert symlinks > 0
`;
  const tmpMacZip = path.join(stageDir, 'mac.zip');
  execFileSync('python3', ['-c', pyZipMac, macStageDir, tmpMacZip], { stdio: 'inherit' });

  // Unzip Mac ZIP into fresh verify directory and re-verify strict codesign!
  console.log('6/6 Round-trip unzipping Mac ZIP to verify strict codesign...');
  const verifyDir = path.join(stageDir, 'verify-mac');
  fs.mkdirSync(verifyDir, { recursive: true });
  execFileSync('ditto', ['-x', '-k', tmpMacZip, verifyDir], { stdio: 'inherit' });
  const verifiedApp = path.join(verifyDir, macFolderName, '辅导员工作台.app');
  execFileSync('codesign', ['--verify', '--deep', '--strict', verifiedApp], { stdio: 'inherit' });

  fs.copyFileSync(tmpMacZip, OUT_MAC_ZIP);

  // Also copy direct double-click preview folder on Mac (preserving clean bundle)
  fs.rmSync(OUT_MAC_DIR, { recursive: true, force: true });
  execFileSync('ditto', ['--norsrc', macStageDir, OUT_MAC_DIR], { stdio: 'inherit' });

  console.log('\n=== RELEASE BUILD COMPLETE ===');
  console.log('HTML:', OUT_HTML, (fs.statSync(OUT_HTML).size / 1024).toFixed(1), 'KB');
  console.log('WIN ZIP:', OUT_WIN_ZIP, (fs.statSync(OUT_WIN_ZIP).size / 1024 / 1024).toFixed(2), 'MB');
  console.log('MAC ZIP:', OUT_MAC_ZIP, (fs.statSync(OUT_MAC_ZIP).size / 1024 / 1024).toFixed(2), 'MB');
  console.log('MAC APP PREVIEW:', path.join(OUT_MAC_DIR, '辅导员工作台.app'));
} finally {
  fs.rmSync(stageDir, { recursive: true, force: true });
}
