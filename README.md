<div align="center">

<img src="desktop/src/icon.png" alt="辅导员工作台 Logo" width="96" height="96" />

# 辅导员工作台 (Counselor Workbench)

**面向高校本科生辅导员与学院学生会指导老师的本地离线优先全流程桌面工作台**

[![Release](https://img.shields.io/github/v/release/ElianPan/counselor-workbench?style=flat-square&color=2563eb)](https://github.com/ElianPan/counselor-workbench/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/ElianPan/counselor-workbench/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/ElianPan/counselor-workbench/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-16a34a.svg?style=flat-square)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20(arm64)%20%7C%20HTML-64748b?style=flat-square)](#快速下载与使用)

*Local-first, campus-intranet-friendly Electron desktop workbench for university student affairs counselors & student union advisors — roster management, activity ingestion, student mobile file collection, redline-checked newsroom, privacy-shielded AI copilot, and mobile remote control.*

</div>

---

## ✨ 为什么做这个工具？

高校辅导员日常同时面向 **多届多个本科班级 + 学院学生会 + 各类上级临时活动 + 新闻宣传稿撰写**，信息分散在微信群、QQ 群、压缩包、Word、Excel 和手机相册里。本工作台以 **「纯本地离线优先、校园网免翻墙、100% 纯空初始态、极简零臃肿依赖」** 为原则，把辅导员高频工作流整合到一个绿色免安装的桌面应用中：

- **🌐 纯国内校园网免翻墙**：所有核心办公、三审三校排雷、配图处理、Word/Excel 导出均 **100% 离线可用**；天气与 IP 定位直连国内公益接口（腾讯天气 + 3 级国内 HTTPS 定位），不依赖任何代理。
- **🔒 隐私与数据安全为先**：所有学生档案、谈心台账、附件与配置仅存在你电脑的本地 `data/` 目录；云端 AI 交互默认经主进程统一隐私防火墙（[privacyGuard.js](desktop/privacyGuard.js)）硬屏蔽身份证号、手机号、座机与银行卡号。
- **📦 绿色免安装 & 跨平台**：提供 Windows 绿色免安装版、macOS (Apple Silicon) 版与单文件 HTML 浏览器预览版，**生产依赖仅 2 个 MIT 包**（`qrcode-generator`、`unpdf`），全部 ZIP / Word / Excel / 加密迁移包引擎均为原生实现。

---

## 📸 界面预览

> 以下截图均采用 100% 虚构演示数据渲染；实际下载打开为 **纯净空白初始态**。

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/01-overview-eyecare.png" alt="首页驾驶舱（护眼柔光模式）" />
      <p align="center"><b>首页驾驶舱 · 护眼柔光模式</b><br/>国内直连天气 + 静态节假日迷你日历 + 通知/压缩包一键投递</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/02-roster.png" alt="多届多班精细花名册" />
      <p align="center"><b>多届多班精细花名册</b><br/>17 列显隐控制 + 敏感字段默认脱敏 + 零公式 VLOOKUP 补全 + GB11643 体检</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/03-activity-review.png" alt="活动全流程作战室与收件审核" />
      <p align="center"><b>活动中心作战室 · 参选审核与手机收件</b><br/>一键转发群通知 + 一键带入写新闻稿 + 学生手机免登交件与自动改名</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/04-newsroom-dark.png" alt="新闻宣传工坊与三审三校红线排雷（深色模式）" />
      <p align="center"><b>📰 新闻宣传工坊 · 三审三校排雷（深色模式）</b><br/>一稿四变 + 领导职务排序/日期星期/错字隐私排雷 + 一键修正 + 含图 Word 导出</p>
    </td>
  </tr>
</table>

---

## 🧩 核心功能一览

| 板块 | 核心能力 |
| :--- | :--- |
| **🎯 活动中心 & 全链路现场控场** | 文件 + 微信/QQ 二合一导入与 ZIP 自动拆包；8 套高校活动 SOP 蓝图按举办日 `T` 倒推排期 + 物资借还台账；**在线报名限流（含候补自动递补 + 智能蛇形分组 + 意外险投保表）**；**📺 现场控场大屏四件套**（15 秒防代签动态 HMAC 扫码签到 / 公平随机抽签 / 双段答辩倒计时 / 评委手机扫码打分自动去最高最低分算排名）；**🪑 席位折叠桌签与胸牌打印 PDF**；学生手机免登收件 (`/submit/:code`) 自动分仓与积木改名；单场经费与发票三件套账本；二课学分自动结算（含爽约检测）；匿名满意度问卷 + **📦 一键生成 7 目录迎检结项终极大礼包 ZIP** |
| **📋 多届多班花名册 & 带班深度业务** | Excel/CSV 导入与冲突预览；17 列显隐与脱敏复制；宿舍网格与**🌙 手机查寝拍照走访台账（含图 Word/Excel）**；GB11643 体检与零公式 VLOOKUP 补全；**📊 教务成绩单导入 & 学业预警雷达**（红/黄警分层、家长沟通文案、谈心联动）；**🏆 奖助评优 & 综测算分公示台**（加权/挂科一票否决/互斥拦截/一键导出合规脱敏公示 Word & Excel）；请销假超期告警与学籍异动毕业归档 |
| **🚨 应急 SOP · Word 批量套打 · 签收与热力图** | **🚨 独立应急处置 SOP 板块**（6 类高校突发事件标准清单、勾选自动打精确时间戳、1 秒从花名册聚合本人/家长/室友/班长联络卡、一键生成时间轴版《情况说明.docx》）；**🧾 零依赖 Word `.docx` 模板批量套打**（8 套高校高频证明/聘书内置模板 + 支持上传本校 `.docx` 跨 XML run 精准替换，1 秒生成 50 份打包 ZIP）；**✅ 重要通知电子签收码**（已读率与未签催看）；**🔥 年度辅导员工作热力图**（可导出高清 PNG 直接贴述职 PPT） |
| **📰 新闻宣传工坊** | 从活动卡片/作战室一键带入要素起稿；11 类高校常见宣传场景 + **「一稿四变」独立存稿**（学院官网通稿 / 微信公众号推文 / 校学工部·团委简报 / 班级群·朋友圈快讯）；**纯本地「三审三校」红线排雷仪**（《学院领导与老师标准职务名录》全文逐次检查错写职务、人名一字笔误与同句出场排序倒置、日期与真实星期硬核校验、48+ 错别字与涉政红线、学生隐私与资助/心理实名防误露、一键修正与三审留痕）；Canvas 压图/16:9 裁切/涂抹马赛克/学院水印；**4 套高校官微皮肤一键复制富文本直粘微信后台**；零依赖导出**原生含真图 `.docx` Word**；「照去年写今年」克隆改写；发稿考核统计看板 + `.xlsx` 导出 + 学期述职报告自动联动 |
| **🤖 右侧 AI 副驾驶（可选）** | 预置 DeepSeek、通义千问、Kimi、智谱、豆包、硅基流动、本地 Ollama 及任意 OpenAI 兼容接口；支持模型切换、4 档推理强度、拖拽附加文档与语音输入；支持原生 Tool Calling（17 项写工具 + 2 项全量只读检索工具），变更先预览可一键撤销；全程经主进程隐私防火墙脱敏 |
| **🏛 学院学生会 · 谈心 · 历史档案** | 学生会活动与活动中心双向联动、年度预算池进度与报销四态追踪；结构化谈心谈话台账（可导出 Excel/PDF）；两大类（班级/学生会）× 自定义子类统一归类；全站 30 天软删回收站 + 5 秒撤销 + 14 天自动快照时间轴；一键生成学期述职/复盘报告 |
| **📱 手机远程控制 & 全场景提醒** | 办公室电脑托盘常驻，支持局域网扫码、蒲公英/Tailscale 虚拟内网、自定义国内穿透域名及一键 Cloudflare HTTPS 隧道；口令防爆破锁定 + 30s 短效附件票据 + SSE 实时推送；定时/循环/早晚防漏提醒 + 7 通道手机脱敏推送；办公室隐私锁屏（`Ctrl/Cmd+L`）；浅色 / 护眼柔光 / 深色夜间 / 跟随系统四态外观与左侧/右侧栏自由拖拽调宽 |

---

## 🚀 快速下载与使用

### 方式一：直接下载成品（推荐，无需编程环境）

前往 [**GitHub Releases**](https://github.com/ElianPan/counselor-workbench/releases) 下载最新正式版：

| 平台 | 文件名 | 使用方法 |
| :--- | :--- | :--- |
| **Windows 10/11 (x64)** | `Counselor-Workbench-Windows-x64-Portable-v*.zip` | 解压到非系统盘目录（如 `D:\辅导员工作台`），双击 `辅导员工作台.exe` 运行 |
| **macOS Apple Silicon (M1–M4)** | `Counselor-Workbench-macOS-arm64-v*.zip` | 解压后双击 `辅导员工作台.app`；若系统拦截，右键 App →「打开」，或终端运行 `xattr -cr <解压文件夹>` |
| **全平台免安装预览** | `Counselor-Workbench-Standalone-v*.html` | 直接双击用 Chrome / Edge / Safari 离线打开即可体验核心界面与本地功能 |

### 方式二：从源码运行（开发者）

要求 **Node.js >= 20**：

```bash
git clone https://github.com/ElianPan/counselor-workbench.git
cd counselor-workbench/desktop
npm install
npm start
```

运行无头自动化回归测试与本地构建：

```bash
npm test          # 语法校验 + 隐私防火墙 + CRC-32/ZIP/XLSX/DOCX + 排雷引擎 + 单文件 HTML 校验
npm run build:html # 生成自包含单文件 HTML（输出至 dist/）
npm run build:win  # 在 Windows 上生成绿色便携 UTF-8 ZIP（输出至 dist/）
npm run build:mac  # 在 Apple Silicon Mac 上生成严格签名 arm64 ZIP（输出至 dist/）
```

---

## 🔄 版本升级如何 100% 零丢失自动继承旧数据？（`v1.0.5` 全面升级）

自 **`v1.0.5`** 起，桌面端默认启用 **「固定数据仓自动继承 + 升级前永久保险快照」** 体系：

1. **今后所有新版本（`v1.0.5` → `v1.0.6` → `v1.0.7`…）解压双击即用，自动 100% 继承全部历史数据、附件、新闻配图与本地配置**（无需再手动复制 `data` 文件夹！）；
2. **首次从 `v1.0.0 ~ v1.0.4` 旧绿色版过渡**：点击顶部 **「🔄 数据继承/更新」** → 选择旧版文件夹即可一键无损迁入全部历史数据与附件（迁入前自动留存永久保险快照）；
3. 如需拷贝进 U 盘随身携带，可在「数据继承/更新」中心一键切换至 **「💾 U 盘便携模式」**（同级写入 `portable.flag`）；跨电脑搬家亦支持 AES-256-GCM **全量加密迁移包（`.wbpack`）**。

---

## 🛡 隐私合规与免责声明

1. 本软件为**纯本地运行工具**，不设任何中心化后端服务器，作者不会也无法收集用户的任何师生数据、文档或 API Key。
2. 第三方 AI 接口、手机推送通道与远程穿透隧道均默认关闭，由用户按需自行配置；接入云端 AI 时主进程会自动剥离身份证号与手机号等高敏信息，但仍建议在使用前了解所在高校的数据管理规范。
3. 天气与 IP 定位默认调用国内公开公益接口，如遇网络限流可随时手动指定城市或纯离线办公，不影响任何核心功能。
4. 更多安全机制与漏洞反馈方式请参阅 [SECURITY.md](SECURITY.md)。

---

## 🤝 参与贡献 & 开源协议

- 欢迎高校一线辅导员与开发者提交 [Issue](https://github.com/ElianPan/counselor-workbench/issues) 或 Pull Request，开发规范见 [CONTRIBUTING.md](CONTRIBUTING.md)。
- 本项目基于 [**MIT License**](LICENSE) 开源，可自由使用、修改与分发。
