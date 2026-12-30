# 参与贡献 (Contributing Guide)

欢迎高校辅导员、学生骨干及开源开发者一起完善「辅导员工作台」！

## 本地开发环境

要求：**Node.js >= 20**、**Python 3**（仅构建 UTF-8 ZIP 校验使用）。

```bash
git clone https://github.com/ElianPan/counselor-workbench.git
cd counselor-workbench/desktop
npm install
npm start
```

## 运行冒烟测试与打包

```bash
# 运行跨平台无头回归测试（语法 / 隐私防火墙 / CRC-32 / DOCX / XLSX / 改名引擎 / HTML 构建）
npm test

# 构建自包含单文件 HTML 预览版（输出至 ../dist/）
npm run build:html

# 在对应系统上构建便携安装包（输出至 ../dist/）
npm run build:win   # Windows
npm run build:mac   # macOS (Apple Silicon)
```

## 源码目录结构

```text
desktop/
├── main.js               # Electron 主进程（原子写盘队列 / 定位天气 / IPC 路由）
├── preload.js            # contextBridge 安全桥接
├── fileEngine.js         # 零依赖 ZIP / OOXML .xlsx / .docx / PDF / 加密迁移包引擎
├── privacyGuard.js       # 主进程统一 AI 隐私防火墙
├── noticeParser.js       # 微信/QQ 通知解析与 AI Tool Calling 副驾驶
├── submissionEngine.js   # 学生手机交件自动分仓整理、改名与离线 6 维预审
├── newsEngine.js         # 新闻宣传一稿四变、三审三校红线排雷与含图 .docx 导出
├── reminderEngine.js     # 定时/循环/防漏提醒与 7 通道脱敏推送
├── remoteServer.js       # 管理员远程控制与物理隔离学生提交端
├── assets/               # 多端应用图标 (icon.ico / icon.icns)
├── scripts/              # 自动化测试与双端发版脚本
└── src/
    ├── workbench.html    # 单文件工作台主界面
    └── modules/          # 模块化功能增强样式与脚本（单文件 HTML 打包时自动内联）
```

## 开发与提交红线

1. **零新增臃肿生产依赖**：核心能力优先采用 Node.js / 浏览器原生能力实现，保持轻量与离线可用；
2. **纯国内校园网友好**：不依赖必须翻墙才能访问的外部服务，联网能力必须具备优雅离线降级；
3. **100% 纯空初始态**：严禁在源码、测试或截图中混入任何真实师生个人信息、API Key 或校内敏感文档；
4. **提交 PR 前请确保 `npm test` 全部通过**。
