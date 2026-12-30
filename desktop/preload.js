const { contextBridge, ipcRenderer, webUtils } = require('electron');

function loadData() {
  try {
    return ipcRenderer.sendSync('wb:load-data') || null;
  } catch (e) {
    return null;
  }
}

function saveData(obj) {
  try {
    return ipcRenderer.sendSync('wb:save-data', obj) === true;
  } catch (e) {
    return false;
  }
}

function saveDataAsync(obj, baseRev) {
  return ipcRenderer.invoke('wb:save-data-async', { data: obj, baseRev });
}

function getPathForFile(file) {
  try {
    if (webUtils && typeof webUtils.getPathForFile === 'function') {
      return webUtils.getPathForFile(file) || '';
    }
    return (file && file.path) || '';
  } catch (e) {
    return (file && file.path) || '';
  }
}

contextBridge.exposeInMainWorld('wbDesktop', {
  isDesktop: true,
  loadData,
  saveData,
  saveDataAsync,
  getPathForFile,
  getAppInfo: () => ipcRenderer.invoke('wb:get-app-info'),
  openDataDir: () => ipcRenderer.invoke('wb:open-data-dir'),
  openExternal: (url) => ipcRenderer.invoke('wb:open-external', url),
  getWeather: (city, opts) => ipcRenderer.invoke('wb:get-weather', Object.assign({ city }, opts || {})),
  detectCity: () => ipcRenderer.invoke('wb:detect-city'),

  // Notice, multi-file & ZIP ingestion + activity tools
  pickNoticeFile: () => ipcRenderer.invoke('wb:pick-notice-files'),
  pickNoticeFiles: () => ipcRenderer.invoke('wb:pick-notice-files'),
  ingestNoticeFile: (filePath, preferAi) => ipcRenderer.invoke('wb:ingest-notice-bundle', { filePaths: [filePath], preferAi }),
  ingestNoticeBundle: (filePaths, preferAi, extraText) => ipcRenderer.invoke('wb:ingest-notice-bundle', { filePaths, preferAi, extraText }),
  parseNoticeText: (text, fileName, preferAi) => ipcRenderer.invoke('wb:parse-notice-text', { text, fileName, preferAi }),
  appendActivityFiles: (filePaths) => ipcRenderer.invoke('wb:append-activity-files', { filePaths }),
  mergeActivityUpdate: (activity, updateText, filePaths) => ipcRenderer.invoke('wb:merge-activity-update', { activity, updateText, filePaths }),
  generateActivityMaterial: (activity, kind) => ipcRenderer.invoke('wb:generate-activity-material', { activity, kind }),
  exportActivityZip: (activity) => ipcRenderer.invoke('wb:export-activity-zip', { activity }),
  openAttachment: (relPath) => ipcRenderer.invoke('wb:open-attachment', relPath),
  pickFilesForRename: () => ipcRenderer.invoke('wb:pick-files-for-rename'),
  batchRenameFiles: (filePaths, students, materialTag) => ipcRenderer.invoke('wb:batch-rename-files', { filePaths, students, materialTag }),

  // Third-party AI config, assistant & copilot tool calling
  getAiConfig: () => ipcRenderer.invoke('wb:get-ai-config'),
  saveAiConfig: (cfg) => ipcRenderer.invoke('wb:save-ai-config', cfg),
  testAiConfig: (cfg) => ipcRenderer.invoke('wb:test-ai-config', cfg),
  askAiAssistant: (question, contextSummary) => ipcRenderer.invoke('wb:ask-ai-assistant', { question, contextSummary }),
  runAiCopilot: (messages, workspaceContext, catConfig, opts) => ipcRenderer.invoke('wb:ai-copilot-turn', Object.assign({ messages, workspaceContext, catConfig }, opts || {})),
  pickAiFiles: () => ipcRenderer.invoke('wb:pick-ai-files'),
  readAiFiles: (filePaths) => ipcRenderer.invoke('wb:read-ai-files', { filePaths }),
  transcribeAudio: (audioBase64, mimeType) => ipcRenderer.invoke('wb:transcribe-audio', { audioBase64, mimeType }),
  generateDebriefReport: (reportStats, periodLabel) => ipcRenderer.invoke('wb:ai-debrief-report', { reportStats, periodLabel }),

  // Reminders & mobile webhook push (A2)
  getReminderConfig: () => ipcRenderer.invoke('wb:get-reminder-config'),
  saveReminderConfig: (cfg) => ipcRenderer.invoke('wb:save-reminder-config', cfg),
  testReminderPush: (cfg) => ipcRenderer.invoke('wb:test-reminder-push', cfg),
  checkRemindersNow: () => ipcRenderer.invoke('wb:check-reminders-now'),

  // Privacy Lock (B1)
  getLockConfig: () => ipcRenderer.invoke('wb:get-lock-config'),
  saveLockConfig: (cfg) => ipcRenderer.invoke('wb:save-lock-config', cfg),
  verifyLockPin: (pin) => ipcRenderer.invoke('wb:verify-lock-pin', { pin }),

  // Roster, Backup, 14-day Snapshots, Native .xlsx, Full Encrypted Migration Pack (B5) & PDF
  exportData: (data) => ipcRenderer.invoke('wb:export', data),
  importData: () => ipcRenderer.invoke('wb:import'),
  listBackups: () => ipcRenderer.invoke('wb:list-backups'),
  createSnapshot: (reason) => ipcRenderer.invoke('wb:create-snapshot', { reason }),
  restoreBackup: (filename) => ipcRenderer.invoke('wb:restore-backup', { filename }),
  exportXlsx: (filename, sheets) => ipcRenderer.invoke('wb:export-xlsx', { filename, sheets }),
  setZoomFactor: (factor) => ipcRenderer.invoke('wb:set-zoom-factor', { factor }),

  // v1.2.0 Student self-submission, organized vault, smart rename & storage governance
  getStorageConfig: () => ipcRenderer.invoke('wb:get-storage-config'),
  pickSubmissionRoot: () => ipcRenderer.invoke('wb:pick-submission-root'),
  resetSubmissionRoot: () => ipcRenderer.invoke('wb:reset-submission-root'),
  getStorageStats: (activities) => ipcRenderer.invoke('wb:get-storage-stats', { activities }),
  openSubmissionDir: (activity) => ipcRenderer.invoke('wb:open-submission-dir', { activity }),
  openSubmissionFile: (absPath) => ipcRenderer.invoke('wb:open-submission-file', { absPath }),
  previewSubmissionFile: (absPath) => ipcRenderer.invoke('wb:preview-submission-file', { absPath }),
  preAuditParticipant: (activity, participant, useAi) => ipcRenderer.invoke('wb:pre-audit-participant', { activity, participant, useAi }),
  reviewSubmission: (activity, participant, status) => ipcRenderer.invoke('wb:review-submission', { activity, participant, status }),
  reapplyNamingRule: (activity, students) => ipcRenderer.invoke('wb:reapply-naming-rule', { activity, students }),
  pickOfflineSubmissions: () => ipcRenderer.invoke('wb:pick-offline-submissions'),
  ingestOfflineSubmissions: (activity, filePaths, students, slotName) => ipcRenderer.invoke('wb:ingest-offline-submissions', { activity, filePaths, students, slotName }),
  exportApprovedZip: (activity) => ipcRenderer.invoke('wb:export-approved-zip', { activity }),
  cleanupActivitySubmissions: (activity, mode) => ipcRenderer.invoke('wb:cleanup-activity-submissions', { activity, mode }),
  getSubmitShareInfo: (code) => ipcRenderer.invoke('wb:get-submit-share-info', { code }),

  // v1.0.4 Newsroom: 3-review auditor, 4-format writer, image vault & native .docx export
  auditNewsArticle: (article, leaders, students) => ipcRenderer.invoke('wb:audit-news-article', { article, leaders, students }),
  generateNewsArticle: (input, preferAi) => ipcRenderer.invoke('wb:generate-news-article', { input, preferAi }),
  polishNewsArticle: (article, mode, targetFormat, extraHint) => ipcRenderer.invoke('wb:polish-news-article', { article, mode, targetFormat, extraHint }),
  pickNewsImages: () => ipcRenderer.invoke('wb:pick-news-images'),
  saveNewsImage: (dataUrl, origName) => ipcRenderer.invoke('wb:save-news-image', { dataUrl, origName }),
  readNewsImage: (relPath) => ipcRenderer.invoke('wb:read-news-image', { relPath }),
  deleteNewsImage: (relPath) => ipcRenderer.invoke('wb:delete-news-image', { relPath }),
  exportNewsDocx: (article) => ipcRenderer.invoke('wb:export-news-docx', { article }),
  exportMigrationPack: (data, password) => ipcRenderer.invoke('wb:export-migration-pack', { data, password }),
  pickMigrationPack: () => ipcRenderer.invoke('wb:pick-migration-pack'),
  importMigrationPack: (filePath, password) => ipcRenderer.invoke('wb:import-migration-pack', { filePath, password }),
  exportText: (filename, content, bom) => ipcRenderer.invoke('wb:export-text', { filename, content, bom }),
  importCsv: () => ipcRenderer.invoke('wb:import-roster-file'),
  importRosterFile: () => ipcRenderer.invoke('wb:import-roster-file'),
  readRosterByPath: (filePath) => ipcRenderer.invoke('wb:read-roster-by-path', { filePath }),
  printHtmlPdf: (filename, htmlContent) => ipcRenderer.invoke('wb:print-html-pdf', { filename, htmlContent }),

  // Remote mobile control & auto-launch
  getMobileInfo: () => ipcRenderer.invoke('wb:remote-status'),
  getRemoteStatus: () => ipcRenderer.invoke('wb:remote-status'),
  saveRemoteConfig: (cfg) => ipcRenderer.invoke('wb:remote-save-config', cfg),
  startRemoteTunnel: (opts) => ipcRenderer.invoke('wb:remote-start-tunnel', opts),
  stopRemoteTunnel: () => ipcRenderer.invoke('wb:remote-stop-tunnel'),
  importCloudflaredBin: () => ipcRenderer.invoke('wb:import-cloudflared-bin'),
  revokeRemoteSessions: (rotateQr) => ipcRenderer.invoke('wb:remote-revoke-sessions', { rotateQr }),
  getAutoLaunch: () => ipcRenderer.invoke('wb:get-auto-launch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('wb:set-auto-launch', { enabled }),

  onOpenMobile: (cb) => {
    ipcRenderer.on('wb:open-mobile', () => {
      try { cb(); } catch (e) {}
    });
  },
  onRemoteStateUpdated: (cb) => {
    ipcRenderer.on('wb:remote-state-updated', (e, payload) => {
      try { cb(payload); } catch (err) {}
    });
  },
  onReminderFired: (cb) => {
    ipcRenderer.on('wb:reminder-fired', (e, alert) => {
      try { cb(alert); } catch (err) {}
    });
  }
});
