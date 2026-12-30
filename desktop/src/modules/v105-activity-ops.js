/* ==========================================================================
   v105-activity-ops.js — Zero-Loss Storage Inheritance, Update Checker &
   Activity Full-Lifecycle Operations (A1 SOP/Materials, A2 Enroll/Waitlist/Group,
   A3 Seat Table-Tents & Badges PDF, A4 On-Site Fullscreen Control Center,
   A5 Expense & 3-Piece Receipts, A6 Second-Class Credits, A7 Survey & Mega-ZIP)
   ========================================================================== */
(function(){
  'use strict';

  var _opsTab = 'sop'; // sop | enroll | live | expense | credits | survey
  var _stageState = {
    open: false,
    actId: '',
    tab: 'checkin', // checkin | draw | timer | judge
    qrHtml: '',
    portalUrl: '',
    remainSec: 15,
    qrTimer: null,
    secTimer: null,
    timerPhase: 'present', // present | qa
    presentSec: 300,
    qaSec: 180,
    leftSec: 300,
    running: false,
    clockId: null,
    judgeQrHtml: '',
    judgeUrl: '',
    surveyQrHtml: '',
    surveyUrl: ''
  };
  var _cachedSopBlueprints = null;
  var _appInfoCache = null;

  var FALLBACK_SOP_BLUEPRINTS = [
    { id:'sop_gala', name:'大型文艺晚会 / 迎新晚会', steps:[{offsetDays:-14,t:'场地借用与预算立项'},{offsetDays:-7,t:'安全预案与在线报名'},{offsetDays:-1,t:'合成联排与打印桌签'},{offsetDays:0,t:'现场防代签签到与布场'},{offsetDays:1,t:'新闻发稿与二课结算'}] },
    { id:'sop_contest', name:'学科竞赛 / 演讲辩论 / 评奖答辩', steps:[{offsetDays:-10,t:'发布通知并开启材料收件'},{offsetDays:-5,t:'确认评委名单与评分维度'},{offsetDays:-2,t:'大屏随机抽签锁定顺序'},{offsetDays:0,t:'现场答辩倒计时与评委手机打分'},{offsetDays:1,t:'导出排名表并套打荣誉证书'}] },
    { id:'sop_lecture', name:'学术讲座 / 名师讲坛', steps:[{offsetDays:-10,t:'嘉宾报备与课件初审'},{offsetDays:-5,t:'开放限流报名'},{offsetDays:0,t:'现场防代签签到与采风'},{offsetDays:1,t:'新闻通稿与报销归档'}] },
    { id:'sop_volunteer', name:'校外志愿服务 / 社会实践', steps:[{offsetDays:-10,t:'对接实践基地与安全预案'},{offsetDays:-5,t:'限流报名并导出意外险投保表'},{offsetDays:-2,t:'全员电子签收安全承诺书'},{offsetDays:0,t:'集合签到与平安返校'},{offsetDays:2,t:'批量套打志愿服务时长证明'}] },
    { id:'sop_class_meeting', name:'主题班会 / 主题团日活动', steps:[{offsetDays:-5,t:'确定班会主题与发言代表'},{offsetDays:0,t:'15秒动态扫码点名与合影'},{offsetDays:1,t:'缺勤跟进与快讯归档'}] }
  ];

  function genCode(prefix){
    var chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    var out = prefix || 'OP';
    for(var i=0;i<6;i++) out += chars[Math.floor(Math.random()*chars.length)];
    return out;
  }

  function ensureActOpsClient(a){
    if(!a) return null;
    if(!a.ops || typeof a.ops !== 'object') a.ops = {};
    var o = a.ops;
    if(!o.enroll) o.enroll = { enabled:false, code:genCode('EN'), capacity:60, allowWaitlist:true, allowCancel:true, customFields:['意向岗位/备注'], entries:[] };
    if(!Array.isArray(o.enroll.entries)) o.enroll.entries = [];
    if(!Array.isArray(o.materials)) o.materials = [];
    if(!o.checkin) o.checkin = { enabled:false, code:genCode('CK'), secret:genCode('SEC') + genCode('K'), rotateSec:15, records:[] };
    if(!o.checkin.secret) o.checkin.secret = genCode('SEC') + genCode('K');
    if(!Array.isArray(o.checkin.records)) o.checkin.records = [];
    if(!o.draw) o.draw = { locked:false, drawnAt:'', order:[] };
    if(!o.judge) o.judge = {
      enabled:false, code:genCode('JG'), trimExtremes:true,
      criteria:[{id:'c1',name:'主题内容',max:40},{id:'c2',name:'表达台风',max:30},{id:'c3',name:'创新亮点',max:30}],
      candidates:[], scores:[]
    };
    if(!Array.isArray(o.judge.scores)) o.judge.scores = [];
    if(!Array.isArray(o.expenses)) o.expenses = [];
    if(!o.credits) o.credits = { organizerPts:0.5, firstPts:0.8, secondPts:0.6, thirdPts:0.4, attendeePts:0.2, noShowPenalty:-0.2, staffSids:[] };
    if(!o.survey) o.survey = { enabled:false, code:genCode('SV'), responses:[] };
    if(!Array.isArray(o.survey.responses)) o.survey.responses = [];
    return o;
  }

  function getAct(actId){
    var list = (typeof activities !== 'undefined' && Array.isArray(activities)) ? activities : (window.activities || []);
    return list.find(function(x){ return x && x.id === actId; }) || null;
  }
  function getStus(){
    return (typeof students !== 'undefined' && Array.isArray(students)) ? students : (window.students || []);
  }

  function persistOps(){
    if(typeof saveState === 'function') saveState();
    if(typeof renderWB === 'function') renderWB();
  }

  /* ==========================================================================
   * 0. ZERO-LOSS STORAGE AUTO-INHERITANCE & RELEASE UPDATE CENTER
   * ========================================================================*/
  window.openStorageUpgradeCenterModal = async function(){
    var info = _appInfoCache || { version:'1.0.5', storageMode:'persistent', dataDir:'浏览器本地存储', persistentDataDir:'', portableDataDir:'' };
    if(window.wbDesktop && window.wbDesktop.getAppInfo){
      try{ info = await window.wbDesktop.getAppInfo(); _appInfoCache = info; }catch(e){}
    }
    var isPort = info.storageMode === 'portable';
    var h =
      '<div class="v105-storage-card">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
          '<b>🛡 当前数据存放模式：' + (isPort ? 'U 盘便携模式（随程序目录）' : '✅ 固定数据仓模式（跨版本自动继承）') + '</b>' +
          '<span class="v105-chip ' + (isPort ? 'amber' : 'green') + '">当前版本 v' + esc(info.version || '1.0.5') + '</span>' +
        '</div>' +
        '<div class="v105-storage-path">' + esc(info.dataDir || '浏览器 localStorage') + '</div>' +
        '<div style="font-size:12px;color:var(--ink2)">' +
          (isPort
            ? '当前处于便携模式（检测到 portable.flag），数据保存在程序同级 data 目录；更换新版本文件夹时需携带 data 目录或使用下方「一键继承旧版」。'
            : '固定数据仓已激活：今后下载任意新版本（v1.0.6、v1.0.7…）解压到电脑任意位置直接双击，<b>自动无缝继承全部花名册、活动、附件、新闻配图与 AI/锁屏配置，绝不丢失！</b>') +
        '</div>' +
        (info.upgradeBackupInfo && info.upgradeBackupInfo.backedUp
          ? '<div style="margin-top:8px;font-size:11.5px;color:var(--green)">🔐 已在本次版本升级前自动留存永久保险快照（不参与 14 天滚删）：' + esc(info.upgradeBackupInfo.fromVersion) + ' → ' + esc(info.upgradeBackupInfo.toVersion) + '</div>'
          : '') +
      '</div>';

    if(window.wbDesktop){
      h +=
        '<div class="v105-mode-grid">' +
          '<div class="v105-mode-opt ' + (!isPort ? 'on' : '') + '" onclick="switchStorageModeAction(false)">' +
            '<div style="font-weight:700;font-size:13.5px;margin-bottom:4px">🏠 固定数据仓（强烈推荐）</div>' +
            '<div style="font-size:11.5px;color:var(--ink2)">固定存在本机系统目录，后续所有版本升级解压即自动继承，无需手动拷 data 文件夹。</div>' +
          '</div>' +
          '<div class="v105-mode-opt ' + (isPort ? 'on' : '') + '" onclick="switchStorageModeAction(true)">' +
            '<div style="font-weight:700;font-size:13.5px;margin-bottom:4px">💾 U 盘便携模式</div>' +
            '<div style="font-size:11.5px;color:var(--ink2)">数据随程序目录存放（生成 portable.flag），适合整包拷进加密 U 盘随身带着走。</div>' +
          '</div>' +
        '</div>' +
        '<div class="v105-storage-card">' +
          '<div style="font-weight:700;font-size:13.5px;margin-bottom:6px">📦 从旧版本文件夹一键无损继承（v1.0.0 ~ v1.0.4）</div>' +
          '<div style="font-size:12px;color:var(--ink2);margin-bottom:10px">如果你之前在旧绿色版文件夹里用过工作台，直接选中旧文件夹（或里面的 data 目录），一键把全部业务数据、附件、新闻配图与配置安全迁入当前数据仓（迁入前自动拍摄保险快照）。</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button class="btn btn-pri btn-sm" onclick="pickAndImportLegacyFolderAction()">📂 选择旧版本文件夹并一键继承</button>' +
            '<button class="btn btn-gho btn-sm" onclick="window.wbDesktop.openDataDir()">📁 打开当前数据目录</button>' +
            '<button class="btn btn-gho btn-sm" onclick="closeModal();if(typeof openSnapshotsModal===\'function\')openSnapshotsModal()">⏪ 查看 14 天与升级保险快照</button>' +
          '</div>' +
        '</div>' +
        '<div class="v105-storage-card" id="v105UpdateBox">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
            '<div><b>🔄 检查新版本（GitHub Releases）</b><div style="font-size:11.5px;color:var(--ink3)">仅在您主动点击时检查，平时 100% 静默零打扰、纯校园网离线不影响使用</div></div>' +
            '<button class="btn btn-soft btn-sm" onclick="runCheckUpdateAction()">立即检查更新</button>' +
          '</div>' +
          '<div id="v105UpdateResult" style="margin-top:8px;font-size:12px;color:var(--ink2)"></div>' +
        '</div>';
    } else {
      h += '<div class="empty-hint">单文件 HTML 预览版数据存放在浏览器 localStorage，如需自动跨版本文件级继承与全套本地功能，请下载 Windows / Mac 桌面版。</div>';
    }

    openModal('🛡 数据自动继承 · 升级保障与检查更新', h, '<button class="btn btn-gho" onclick="closeModal()">关闭</button>', { wide: true });
  };

  window.switchStorageModeAction = async function(enablePortable){
    if(!window.wbDesktop || !window.wbDesktop.togglePortableMode) return;
    var ok = await (typeof wbConfirm === 'function'
      ? wbConfirm(enablePortable ? '切换至 U 盘便携模式并自动同步当前全部数据？切换后建议重启应用生效。' : '切换至固定数据仓模式（推荐，后续升级自动继承）并自动同步当前全部数据？')
      : Promise.resolve(true));
    if(!ok) return;
    var res = await window.wbDesktop.togglePortableMode(enablePortable, true);
    if(!res || !res.ok){ toast((res && res.error) || '切换失败'); return; }
    toast('✅ 已切换至' + (enablePortable ? 'U 盘便携模式' : '固定数据仓模式') + '并同步数据，重启工作台后即在新目录运行');
    _appInfoCache = null;
    openStorageUpgradeCenterModal();
  };

  window.pickAndImportLegacyFolderAction = async function(){
    if(!window.wbDesktop || !window.wbDesktop.pickLegacyFolder) return;
    var probe = await window.wbDesktop.pickLegacyFolder();
    if(!probe || probe.canceled) return;
    if(!probe.ok){ toast(probe.error || '未检测到旧版数据'); return; }
    var c = probe.counts || {};
    var summary = '检测到旧版数据（' + (probe.appVersion || '早期版本') + '）：\n' +
      '• 学生花名册：' + (c.students || 0) + ' 人\n' +
      '• 活动板块：' + (c.activities || 0) + ' 项\n' +
      '• 新闻稿件：' + (c.newsArticles || 0) + ' 篇\n' +
      '• 附件与配图文件：' + (c.mediaFiles || 0) + ' 个\n' +
      '• 本地配置（AI/锁屏/远程等）：' + (c.configFiles || 0) + ' 项\n\n' +
      '确认全部无损继承到当前数据仓吗？（导入前系统会自动保存当前数据保险快照）';
    var ok = await (typeof wbConfirm === 'function' ? wbConfirm(summary) : Promise.resolve(true));
    if(!ok) return;
    var imp = await window.wbDesktop.importLegacyFolder(probe.sourceDataDir, true);
    if(!imp || !imp.ok){ toast((imp && imp.error) || '迁移失败'); return; }
    if(imp.data && typeof applyStored === 'function'){
      applyStored(imp.data);
      if(typeof syncSwatches === 'function') syncSwatches();
      renderWB();
    }
    toast('🎉 已成功无损继承旧版全部数据与 ' + (imp.copiedFiles || 0) + ' 个文件！');
    closeModal();
  };

  window.runCheckUpdateAction = async function(){
    var box = document.getElementById('v105UpdateResult');
    if(!window.wbDesktop || !window.wbDesktop.checkUpdate) return;
    if(box) box.innerHTML = '⏳ 正在连接 GitHub Releases 查询最新版本…';
    var r = await window.wbDesktop.checkUpdate();
    if(!box) return;
    if(!r || !r.ok){
      box.innerHTML = '<span style="color:var(--amber)">⚠️ ' + esc((r && r.error) || '检查失败') + '</span> ' +
        (r && r.releasesUrl ? '<button class="btn btn-gho btn-xs" onclick="window.wbDesktop.openExternal(' + jsArg(r.releasesUrl) + ')">浏览器打开下载页</button>' : '');
      return;
    }
    if(r.hasUpdate){
      box.innerHTML =
        '<div style="padding:10px;border-radius:10px;background:var(--brand-soft);border:1px solid var(--brand)">' +
          '<div style="font-weight:700;color:var(--brand);margin-bottom:4px">🎉 发现新版本：v' + esc(r.latestVersion) + '（当前 v' + esc(r.currentVersion) + ' · 发布于 ' + esc(r.publishedAt || '') + '）</div>' +
          '<div style="font-size:11.5px;color:var(--ink2);margin-bottom:8px">安心提示：您的全部数据已保存在固定数据仓，下载新版解压打开即可自动继承，零丢失！</div>' +
          '<button class="btn btn-pri btn-xs" onclick="window.wbDesktop.openExternal(' + jsArg(r.releaseUrl) + ')">⬇️ 前往 Releases 下载新版</button>' +
        '</div>';
    } else {
      box.innerHTML = '<span style="color:var(--green);font-weight:600">✅ 当前已是最新正式版（v' + esc(r.currentVersion) + '）</span>';
    }
  };

  /* ==========================================================================
   * A1~A7. ACTIVITY FULL-LIFECYCLE OPERATIONS PANEL (Embedded in Activity Detail)
   * ========================================================================*/
  window.activityOpsToolbarButtonsHTML = function(actId){
    return '<button class="btn btn-purple btn-sm" onclick="openActivityLiveStage(\'' + actId + '\',\'checkin\')">📺 现场控场大屏</button>' +
      '<button class="btn btn-soft btn-sm" onclick="openActivityTentBadgeModal(\'' + actId + '\')">🪑 席位桌签/胸牌</button>' +
      '<button class="btn btn-green btn-sm dt-only" onclick="exportInspectionMegaZipAction(\'' + actId + '\')">📦 迎检结项大礼包</button>';
  };

  window.activityOpsPanelHTML = function(a){
    var o = ensureActOpsClient(a);
    var confirmedEn = o.enroll.entries.filter(function(e){ return e.status === 'confirmed'; });
    var waitEn = o.enroll.entries.filter(function(e){ return e.status === 'waitlist'; });
    var expTotal = o.expenses.reduce(function(s, e){ return s + Number(e.actual || 0); }, 0);
    var tabs = [
      ['sop', '📋 SOP排期 & 物资 (' + o.materials.length + ')'],
      ['enroll', '🙋 在线报名 & 分组 (' + confirmedEn.length + (o.enroll.capacity > 0 ? '/' + o.enroll.capacity : '') + ')'],
      ['live', '📺 现场签到 & 评委 (' + o.checkin.records.length + '签/' + o.judge.scores.length + '评)'],
      ['expense', '💰 经费三件套 (¥' + expTotal.toFixed(0) + ')'],
      ['credits', '🎓 二课学分结算'],
      ['survey', '💬 满意度反馈 (' + o.survey.responses.length + ')']
    ];

    var h = '<div class="act-box" id="v105ActivityOpsBox">' +
      '<h3><span>🚀 活动全链路执行工坊（筹备 · 报名 · 控场 · 报销 · 结项）</span>' +
      '<span style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button class="btn btn-purple btn-xs" onclick="openActivityLiveStage(\'' + a.id + '\',\'checkin\')">📺 打开全屏控场大屏</button>' +
        '<button class="btn btn-green btn-xs dt-only" onclick="exportInspectionMegaZipAction(\'' + a.id + '\')">📦 一键迎检大礼包</button>' +
      '</span></h3>' +
      '<div class="v105-ops-tabs">' +
        tabs.map(function(t){
          return '<button class="v105-ops-tab ' + (_opsTab === t[0] ? 'on' : '') + '" onclick="setV105OpsTab(\'' + t[0] + '\')">' + t[1] + '</button>';
        }).join('') +
      '</div>';

    if(_opsTab === 'sop'){
      h += renderSopMaterialsTab(a, o);
    } else if(_opsTab === 'enroll'){
      h += renderEnrollTab(a, o, confirmedEn, waitEn);
    } else if(_opsTab === 'live'){
      h += renderLiveSummaryTab(a, o);
    } else if(_opsTab === 'expense'){
      h += renderExpenseTab(a, o);
    } else if(_opsTab === 'credits'){
      h += renderCreditsTab(a, o);
    } else {
      h += renderSurveyTab(a, o);
    }

    h += '</div>';
    return h;
  };

  window.setV105OpsTab = function(t){ _opsTab = t; renderWB(); };

  /* ---- A1. SOP & Materials ---- */
  function renderSopMaterialsTab(a, o){
    var bps = _cachedSopBlueprints || FALLBACK_SOP_BLUEPRINTS;
    var unreturned = o.materials.filter(function(m){ return m.status === '已借出/领用'; }).length;
    var h =
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;padding:10px 12px;background:var(--bg);border-radius:10px;border:1px solid var(--line)">' +
        '<span style="font-size:12px;font-weight:700">⚡ 按举办日期 T 倒推 SOP 排期：</span>' +
        '<select class="sel sel-sm" id="v105SopSel">' +
          bps.map(function(b){ return '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>'; }).join('') +
        '</select>' +
        '<input type="date" class="inp inp-sm" id="v105SopDate" value="' + esc(a.eventDate || a.deadline || todayStr()) + '">' +
        '<button class="btn btn-pri btn-xs edit-only" onclick="applySopBlueprintAction(\'' + a.id + '\')">一键倒推生成步骤与物资</button>' +
      '</div>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:8px;flex-wrap:wrap">' +
        '<span style="font-size:12.5px;font-weight:700">📦 物资采买与场地借还台账' + (unreturned ? ' <span class="v105-chip amber">待归还 ' + unreturned + ' 项</span>' : '') + '</span>' +
        '<button class="btn btn-soft btn-xs edit-only" onclick="openAddMaterialModal(\'' + a.id + '\')">+ 添加物资/借用器材</button>' +
      '</div>';

    if(!o.materials.length){
      h += '<div class="empty-hint">暂无物资与借还清单。可选择上方高校 SOP 蓝图一键生成，或手动登记横幅、相机、对讲机、院旗等借还记录。</div>';
    } else {
      h += '<div class="v105-tbl-wrap"><table class="v105-tbl"><thead><tr><th>物资/器材</th><th>数量</th><th>单价</th><th>领用/负责人</th><th>状态</th><th class="edit-only">操作</th></tr></thead><tbody>' +
        o.materials.map(function(m, idx){
          var stCls = m.status === '已归还' || m.status === '已到位' ? 'green' : (m.status === '已借出/领用' ? 'amber' : 'gray');
          return '<tr><td><b>' + esc(m.name) + '</b>' + (m.venue ? '<div style="font-size:11px;color:var(--ink3)">场地：' + esc(m.venue) + '</div>' : '') + '</td>' +
            '<td>' + esc(m.qty) + ' ' + esc(m.unit || '件') + '</td>' +
            '<td>' + (Number(m.price || 0) > 0 ? '¥' + Number(m.price).toFixed(0) : '借用') + '</td>' +
            '<td>' + esc(m.owner || '-') + '</td>' +
            '<td><span class="v105-chip ' + stCls + '">' + esc(m.status || '待准备') + '</span></td>' +
            '<td class="edit-only" style="white-space:nowrap">' +
              '<button class="btn btn-gho btn-xs" onclick="cycleMaterialStatusAction(\'' + a.id + '\',' + idx + ')">切状态</button> ' +
              '<button class="op-btn del" onclick="delMaterialAction(\'' + a.id + '\',' + idx + ')">删</button>' +
            '</td></tr>';
        }).join('') +
      '</tbody></table></div>';
    }
    return h;
  }

  window.applySopBlueprintAction = async function(actId){
    var a = getAct(actId); if(!a) return;
    var o = ensureActOpsClient(a);
    var bpId = (document.getElementById('v105SopSel') || {}).value || 'sop_gala';
    var evDate = (document.getElementById('v105SopDate') || {}).value || a.eventDate || todayStr();
    var res = null;
    if(window.wbDesktop && window.wbDesktop.generateSopSteps){
      res = await window.wbDesktop.generateSopSteps(bpId, evDate, []);
    } else {
      var bp = FALLBACK_SOP_BLUEPRINTS.find(function(x){ return x.id === bpId; }) || FALLBACK_SOP_BLUEPRINTS[0];
      res = { ok:true, steps: bp.steps.map(function(s, i){ return { id:'ck_'+Date.now()+'_'+i, t:'[T'+s.offsetDays+'] '+s.t, done:false, due:evDate }; }), materials:[] };
    }
    if(!res || !res.ok){ toast((res && res.error) || '生成失败'); return; }
    a.eventDate = evDate;
    a.checklist = (a.checklist || []).concat(res.steps || []);
    if(Array.isArray(res.materials) && res.materials.length){
      o.materials = o.materials.concat(res.materials);
    }
    persistOps();
    toast('✅ 已倒推生成 ' + (res.steps || []).length + ' 条阶段步骤' + (res.materials && res.materials.length ? '与 ' + res.materials.length + ' 项物资清单' : ''));
  };

  window.openAddMaterialModal = function(actId){
    var body = '<div class="fgrid">' +
      '<div class="fitem full"><label>物资 / 借用器材名称 *</label><input class="inp" id="v105MatName" placeholder="例如：学院相机佳能R6 / 无线话筒 / 院旗"></div>' +
      '<div class="fitem"><label>数量</label><input class="inp" type="number" id="v105MatQty" value="1"></div>' +
      '<div class="fitem"><label>单位</label><input class="inp" id="v105MatUnit" value="套"></div>' +
      '<div class="fitem"><label>预算单价（借用填0）</label><input class="inp" type="number" id="v105MatPrice" value="0"></div>' +
      '<div class="fitem"><label>领用/借用负责人</label><input class="inp" id="v105MatOwner" placeholder="如：宣传部 程景明"></div>' +
      '<div class="fitem full"><label>使用场地 / 归还备注</label><input class="inp" id="v105MatVenue" placeholder="如：大礼堂后台，赛后交回学工办302"></div>' +
    '</div>';
    openModal('📦 新增活动物资 / 器材借还项', body,
      '<button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="saveAddMaterialAction(\'' + actId + '\')">保存</button>');
  };
  window.saveAddMaterialAction = function(actId){
    var a = getAct(actId); if(!a) return;
    var o = ensureActOpsClient(a);
    var name = (document.getElementById('v105MatName').value || '').trim();
    if(!name) return toast('请填写物资名称');
    o.materials.push({
      id: 'mat_' + Date.now().toString(36),
      name: name,
      qty: Number(document.getElementById('v105MatQty').value || 1),
      unit: (document.getElementById('v105MatUnit').value || '件').trim(),
      price: Number(document.getElementById('v105MatPrice').value || 0),
      owner: (document.getElementById('v105MatOwner').value || '').trim(),
      venue: (document.getElementById('v105MatVenue').value || '').trim(),
      status: '待准备'
    });
    closeModal();
    persistOps();
    toast('已加入物资借还清单');
  };
  window.cycleMaterialStatusAction = function(actId, idx){
    var a = getAct(actId); if(!a) return;
    var o = ensureActOpsClient(a);
    var seq = ['待准备', '已到位', '已借出/领用', '已归还'];
    var m = o.materials[idx]; if(!m) return;
    m.status = seq[(seq.indexOf(m.status) + 1) % seq.length];
    persistOps();
  };
  window.delMaterialAction = function(actId, idx){
    var a = getAct(actId); if(!a) return;
    ensureActOpsClient(a).materials.splice(idx, 1);
    persistOps();
  };

  /* ---- A2. Online Enrollment, Auto-Waitlist, Smart Grouping & Insurance XLSX ---- */
  function renderEnrollTab(a, o, confirmedEn, waitEn){
    var en = o.enroll;
    var h =
      '<div class="v105-kpi-row">' +
        '<div class="v105-kpi brand"><div class="kv">' + confirmedEn.length + (en.capacity > 0 ? ' / ' + en.capacity : '') + '</div><div class="kl">正式报名人数</div></div>' +
        '<div class="v105-kpi amber"><div class="kv">' + waitEn.length + '</div><div class="kl">候补排队（退报自动转正）</div></div>' +
        '<div class="v105-kpi ' + (en.enabled ? 'green' : '') + '"><div class="kv">' + (en.enabled ? '已开启' : '未开启') + '</div><div class="kl">手机免登报名通道</div></div>' +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;padding:10px 12px;background:var(--bg);border-radius:10px;border:1px solid var(--line)">' +
        '<button class="btn ' + (en.enabled ? 'btn-soft' : 'btn-pri') + ' btn-xs edit-only" onclick="toggleActEnrollAction(\'' + a.id + '\')">' + (en.enabled ? '⏹ 暂停在线报名' : '▶ 开启手机扫码报名') + '</button>' +
        '<button class="btn btn-soft btn-xs dt-only" onclick="openPortalQrModal(\'enroll\',\'' + a.id + '\')">📱 显示报名二维码/链接</button>' +
        '<label style="font-size:12px;display:inline-flex;align-items:center;gap:4px">名额上限 <input type="number" class="inp inp-sm" style="width:68px" value="' + Number(en.capacity || 0) + '" onchange="updateEnrollCapAction(\'' + a.id + '\',this.value)"></label>' +
        '<button class="btn btn-gho btn-xs edit-only" onclick="openAutoGroupModal(\'' + a.id + '\')">🧩 一键自动分组/分车次</button>' +
        '<button class="btn btn-gho btn-xs edit-only" onclick="openManualEnrollModal(\'' + a.id + '\')">+ 手动补录</button>' +
        '<button class="btn btn-green btn-xs dt-only" onclick="exportInsuranceXlsxAction(\'' + a.id + '\')">🛡 导意外险投保名单 (.xlsx)</button>' +
      '</div>';

    if(!o.enroll.entries.length){
      h += '<div class="empty-hint">暂无学生报名。开启「手机扫码报名」后把二维码发到年级群，学生输学号+姓名即可 3 秒报名，超额自动进候补队列！</div>';
    } else {
      h += '<div class="v105-tbl-wrap"><table class="v105-tbl"><thead><tr><th>状态</th><th>分组</th><th>班级</th><th>学号</th><th>姓名</th><th>报名备注</th><th>时间</th><th class="edit-only">操作</th></tr></thead><tbody>' +
        o.enroll.entries.filter(function(e){ return e.status !== 'canceled'; }).map(function(e){
          var ans = Object.keys(e.answers || {}).map(function(k){ return e.answers[k]; }).filter(Boolean).join(' / ');
          return '<tr>' +
            '<td><span class="v105-chip ' + (e.status === 'confirmed' ? 'green' : 'amber') + '">' + (e.status === 'confirmed' ? '正式' : '候补') + '</span></td>' +
            '<td>' + esc(e.group || '-') + '</td>' +
            '<td>' + esc(e.cls || '-') + '</td>' +
            '<td>' + esc(e.sid) + '</td>' +
            '<td><b>' + esc(e.n) + '</b></td>' +
            '<td>' + esc(ans || '-') + '</td>' +
            '<td style="font-size:11px;color:var(--ink3)">' + esc(e.createdAt || '') + '</td>' +
            '<td class="edit-only" style="white-space:nowrap">' +
              (e.status === 'waitlist' ? '<button class="btn btn-soft btn-xs" onclick="promoteWaitlistAction(\'' + a.id + '\',\'' + e.id + '\')">转正</button> ' : '') +
              '<button class="op-btn del" onclick="removeEnrollAction(\'' + a.id + '\',\'' + e.id + '\')">退报</button>' +
            '</td></tr>';
        }).join('') +
      '</tbody></table></div>';
    }
    return h;
  }

  window.toggleActEnrollAction = function(actId){
    var a = getAct(actId); if(!a) return;
    var o = ensureActOpsClient(a);
    o.enroll.enabled = !o.enroll.enabled;
    persistOps();
    toast(o.enroll.enabled ? '✅ 活动手机在线报名通道已开启' : '已暂停在线报名');
  };
  window.updateEnrollCapAction = function(actId, val){
    var a = getAct(actId); if(!a) return;
    ensureActOpsClient(a).enroll.capacity = Math.max(0, Number(val || 0));
    persistOps();
  };
  window.promoteWaitlistAction = function(actId, entryId){
    var a = getAct(actId); if(!a) return;
    var hit = ensureActOpsClient(a).enroll.entries.find(function(e){ return e.id === entryId; });
    if(hit){ hit.status = 'confirmed'; persistOps(); toast('已手动转正：' + hit.n); }
  };
  window.removeEnrollAction = function(actId, entryId){
    var a = getAct(actId); if(!a) return;
    var en = ensureActOpsClient(a).enroll;
    var hit = en.entries.find(function(e){ return e.id === entryId; });
    if(!hit) return;
    var wasConfirmed = hit.status === 'confirmed';
    hit.status = 'canceled';
    if(wasConfirmed){
      var nextWait = en.entries.find(function(e){ return e.status === 'waitlist'; });
      if(nextWait){ nextWait.status = 'confirmed'; toast('已取消 ' + hit.n + '，并自动递补候补同学：' + nextWait.n); }
    }
    persistOps();
  };
  window.openManualEnrollModal = function(actId){
    var opts = getStus().map(function(s){
      return '<option value="' + esc(s.sid) + '">' + esc(s.cls + ' · ' + s.n + ' (' + s.sid + ')') + '</option>';
    }).join('');
    var body = '<div class="fgrid">' +
      '<div class="fitem full"><label>从花名册快选学生</label><select class="sel" id="v105ManStu"><option value="">-- 可直接选择 --</option>' + opts + '</select></div>' +
      '<div class="fitem full"><label>备注/意向岗位</label><input class="inp" id="v105ManNote" placeholder="选填"></div>' +
    '</div>';
    openModal('🙋 手动补录活动报名', body,
      '<button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="saveManualEnrollAction(\'' + actId + '\')">确认补录</button>');
  };
  window.saveManualEnrollAction = function(actId){
    var a = getAct(actId); if(!a) return;
    var sid = (document.getElementById('v105ManStu') || {}).value;
    var stu = getStus().find(function(s){ return s.sid === sid; });
    if(!stu) return toast('请先选择一名学生');
    var o = ensureActOpsClient(a);
    if(o.enroll.entries.some(function(e){ return e.sid === stu.sid && e.status !== 'canceled'; })) return toast('该生已在报名名单中');
    var cap = Number(o.enroll.capacity || 0);
    var cur = o.enroll.entries.filter(function(e){ return e.status === 'confirmed'; }).length;
    var st = (cap > 0 && cur >= cap) ? 'waitlist' : 'confirmed';
    o.enroll.entries.push({
      id: 'en_' + Date.now().toString(36),
      sid: stu.sid, n: stu.n, cls: stu.cls, grade: stu.grade, gender: stu.gender, phone: stu.phone,
      status: st, group: '', answers: { '备注': (document.getElementById('v105ManNote').value || '').trim() },
      createdAt: todayStr() + ' ' + new Date().toTimeString().slice(0,5)
    });
    closeModal();
    persistOps();
    toast(st === 'waitlist' ? '名额已满，已自动加入候补队列' : '已补录正式报名：' + stu.n);
  };
  window.openAutoGroupModal = function(actId){
    var body = '<div class="fgrid">' +
      '<div class="fitem"><label>目标分组/大巴车次数</label><input class="inp" type="number" id="v105GrpCnt" value="4" min="1" max="30"></div>' +
      '<div class="fitem"><label>分组均衡策略</label><select class="sel" id="v105GrpStrat">' +
        '<option value="balanced_gender">男女均衡 + 跨年级蛇形打散</option>' +
        '<option value="mix_grade">跨届混编</option>' +
        '<option value="by_class">尽量同班聚合</option>' +
      '</select></div>' +
      '<div class="fitem"><label>组名前缀</label><input class="inp" id="v105GrpPre" value="第"></div>' +
      '<div class="fitem"><label>组名后缀</label><input class="inp" id="v105GrpSuf" value="组"></div>' +
    '</div>';
    openModal('🧩 一键智能分组 / 排车次', body,
      '<button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="runAutoGroupAction(\'' + actId + '\')">立即分组</button>');
  };
  window.runAutoGroupAction = function(actId){
    var a = getAct(actId); if(!a) return;
    var o = ensureActOpsClient(a);
    var active = o.enroll.entries.filter(function(e){ return e.status === 'confirmed'; });
    if(!active.length) return toast('暂无正式报名学生');
    var k = Math.max(1, Math.min(30, Number(document.getElementById('v105GrpCnt').value || 4)));
    var strat = document.getElementById('v105GrpStrat').value;
    var pre = document.getElementById('v105GrpPre').value || '第';
    var suf = document.getElementById('v105GrpSuf').value || '组';
    var list = active.slice();
    if(strat === 'balanced_gender') list.sort(function(x,y){ return String(x.gender||'').localeCompare(String(y.gender||'')) || String(x.grade||'').localeCompare(String(y.grade||'')); });
    else if(strat === 'by_class') list.sort(function(x,y){ return String(x.cls||'').localeCompare(String(y.cls||'')); });
    else list.sort(function(x,y){ return String(x.grade||'').localeCompare(String(y.grade||'')); });
    if(strat === 'by_class'){
      var per = Math.ceil(list.length / k);
      list.forEach(function(m, i){ m.group = pre + (Math.min(k-1, Math.floor(i/per)) + 1) + suf; });
    } else {
      list.forEach(function(m, i){
        var row = Math.floor(i/k), col = i%k;
        var gIdx = row % 2 === 0 ? col : (k - 1 - col);
        m.group = pre + (gIdx + 1) + suf;
      });
    }
    closeModal();
    persistOps();
    toast('✅ 已将 ' + list.length + ' 名同学均衡编入 ' + k + ' 个分组');
  };
  window.exportInsuranceXlsxAction = async function(actId){
    var a = getAct(actId); if(!a) return;
    if(!window.wbDesktop || !window.wbDesktop.exportInsuranceXlsx) return toast('请在桌面端导出 .xlsx 意外险投保名单');
    var r = await window.wbDesktop.exportInsuranceXlsx(a, window.students || []);
    if(r && r.ok) toast('🛡 已导出意外险投保名单（含全套身份证与紧急联系人）');
  };

  /* ---- A4. Live Summary & Fullscreen Control Stage ---- */
  function computeLocalJudgeBoard(a){
    var o = ensureActOpsClient(a);
    var jg = o.judge;
    var cands = (jg.candidates && jg.candidates.length)
      ? jg.candidates
      : ((o.draw && o.draw.order && o.draw.order.length)
        ? o.draw.order.map(function(x){ return { id:x.id||x.sid||x.label, name:x.n||x.label, cls:x.cls||'', sid:x.sid||'', drawNo:x.drawNo }; })
        : o.enroll.entries.filter(function(e){ return e.status==='confirmed'; }).map(function(e,i){ return { id:e.sid, name:e.n, cls:e.cls, sid:e.sid, drawNo:i+1 }; }));
    var rows = cands.map(function(c, idx){
      var cId = String(c.id || c.sid || c.name || idx);
      var list = (jg.scores || []).filter(function(s){ return String(s.candidateId) === cId; });
      var totals = list.map(function(s){ return Number(s.total || 0); }).sort(function(x,y){ return x - y; });
      var fin = 0, trimmed = false, dMin = null, dMax = null;
      if(totals.length >= 3 && jg.trimExtremes !== false){
        dMin = totals[0]; dMax = totals[totals.length - 1];
        var mid = totals.slice(1, -1);
        fin = Math.round((mid.reduce(function(p,q){return p+q;},0) / mid.length) * 100) / 100;
        trimmed = true;
      } else if(totals.length){
        fin = Math.round((totals.reduce(function(p,q){return p+q;},0) / totals.length) * 100) / 100;
      }
      return { candidateId:cId, drawNo:c.drawNo||idx+1, sid:c.sid||'', name:c.name||c.n||cId, cls:c.cls||'', judgeCount:list.length, trimmed:trimmed, droppedMin:dMin, droppedMax:dMax, finalScore:fin, details:list };
    });
    rows.sort(function(x,y){ return y.finalScore - x.finalScore || y.judgeCount - x.judgeCount || x.drawNo - y.drawNo; });
    rows.forEach(function(r, i){ r.rank = r.judgeCount > 0 ? i + 1 : 0; });
    return rows;
  }

  function renderLiveSummaryTab(a, o){
    var board = computeLocalJudgeBoard(a);
    return '<div class="v105-kpi-row">' +
      '<div class="v105-kpi green"><div class="kv">' + o.checkin.records.length + '</div><div class="kl">15秒防代签实到人数</div></div>' +
      '<div class="v105-kpi brand"><div class="kv">' + (o.draw.order.length || 0) + '</div><div class="kl">已锁定抽签选手</div></div>' +
      '<div class="v105-kpi amber"><div class="kv">' + o.judge.scores.length + '</div><div class="kl">评委累计打分条数</div></div>' +
    '</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">' +
      '<button class="btn btn-purple btn-sm" onclick="openActivityLiveStage(\'' + a.id + '\',\'checkin\')">🛡 投屏 15 秒防代签签到</button>' +
      '<button class="btn btn-pri btn-sm" onclick="openActivityLiveStage(\'' + a.id + '\',\'draw\')">🎲 投屏公平抽签排序</button>' +
      '<button class="btn btn-soft btn-sm" onclick="openActivityLiveStage(\'' + a.id + '\',\'timer\')">⏱ 投屏答辩倒计时</button>' +
      '<button class="btn btn-green btn-sm" onclick="openActivityLiveStage(\'' + a.id + '\',\'judge\')">⚖️ 投屏评委打分实时榜</button>' +
      '<button class="btn btn-gho btn-sm dt-only" onclick="exportActivityOpsXlsxAction(\'' + a.id + '\',\'checkin\')">📊 导签到表</button>' +
      '<button class="btn btn-gho btn-sm dt-only" onclick="exportActivityOpsXlsxAction(\'' + a.id + '\',\'judge\')">🏆 导评委排名表</button>' +
    '</div>' +
    (board.length
      ? '<div class="v105-tbl-wrap"><table class="v105-tbl"><thead><tr><th>名次</th><th>出场号</th><th>选手/团队</th><th>班级</th><th>评委数</th><th>计分规则</th><th>最终得分</th></tr></thead><tbody>' +
        board.slice(0, 12).map(function(r){
          return '<tr><td><b>' + (r.rank ? '第 ' + r.rank + ' 名' : '-') + '</b></td><td>' + r.drawNo + '号</td><td><b>' + esc(r.name) + '</b></td><td>' + esc(r.cls || '-') + '</td><td>' + r.judgeCount + '</td><td>' + (r.trimmed ? '去极值均分' : '直接均分') + '</td><td><b style="color:var(--brand)">' + (r.judgeCount ? r.finalScore.toFixed(2) : '-') + '</b></td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="empty-hint">点击上方任意「投屏」按钮即可一键进入全屏现场控场大屏（投影仪极清适配，支持 15 秒动态防代签、公平抽签、双段倒计时与评委手机实时打分去极值）。</div>');
  }

  window.openActivityLiveStage = function(actId, tab){
    var a = getAct(actId); if(!a) return;
    var o = ensureActOpsClient(a);
    if(tab === 'checkin' && !o.checkin.enabled){ o.checkin.enabled = true; if(typeof saveState === 'function') saveState(); }
    if(tab === 'judge' && !o.judge.enabled){ o.judge.enabled = true; if(typeof saveState === 'function') saveState(); }
    _stageState.open = true;
    _stageState.actId = actId;
    _stageState.tab = tab || 'checkin';
    renderLiveStageOverlay();
    startStagePollers();
  };

  window.closeActivityLiveStage = function(){
    _stageState.open = false;
    stopStagePollers();
    var el = document.getElementById('v105StageOverlay');
    if(el) el.remove();
    renderWB();
  };

  function stopStagePollers(){
    if(_stageState.qrTimer){ clearInterval(_stageState.qrTimer); _stageState.qrTimer = null; }
    if(_stageState.secTimer){ clearInterval(_stageState.secTimer); _stageState.secTimer = null; }
    if(_stageState.clockId){ clearInterval(_stageState.clockId); _stageState.clockId = null; }
    _stageState.running = false;
  }

  async function refreshStageQr(){
    var a = getAct(_stageState.actId); if(!a || !_stageState.open) return;
    var o = ensureActOpsClient(a);
    if(!window.wbDesktop || !window.wbDesktop.getPortalShareInfo) return;
    if(_stageState.tab === 'checkin'){
      var r = await window.wbDesktop.getPortalShareInfo('checkin', o.checkin.code, { secret: o.checkin.secret, rotateSec: o.checkin.rotateSec || 15 });
      if(r && r.ok){
        _stageState.qrHtml = r.qrSvg || '';
        _stageState.portalUrl = r.primaryUrl || '';
        _stageState.remainSec = (r.tokenInfo && r.tokenInfo.remainSec) || 15;
        var qBox = document.getElementById('v105StageQrBox');
        if(qBox) qBox.innerHTML = _stageState.qrHtml;
        var uEl = document.getElementById('v105StageUrl');
        if(uEl) uEl.textContent = _stageState.portalUrl;
      }
    } else if(_stageState.tab === 'judge'){
      var jr = await window.wbDesktop.getPortalShareInfo('judge', o.judge.code);
      if(jr && jr.ok){
        _stageState.judgeQrHtml = jr.qrSvg || '';
        _stageState.judgeUrl = jr.primaryUrl || '';
        var jq = document.getElementById('v105JudgeQrBox');
        if(jq) jq.innerHTML = _stageState.judgeQrHtml;
        var ju = document.getElementById('v105JudgeUrl');
        if(ju) ju.textContent = _stageState.judgeUrl;
      }
    }
  }

  function startStagePollers(){
    stopStagePollers();
    refreshStageQr();
    if(_stageState.tab === 'checkin'){
      _stageState.secTimer = setInterval(function(){
        if(!_stageState.open || _stageState.tab !== 'checkin') return;
        _stageState.remainSec--;
        if(_stageState.remainSec <= 0){
          refreshStageQr();
        }
        var cEl = document.getElementById('v105QrCountdown');
        if(cEl) cEl.textContent = Math.max(1, _stageState.remainSec) + 's 后自动刷新防代签码';
      }, 1000);
    }
  }

  window.switchLiveStageTab = function(tab){
    var a = getAct(_stageState.actId);
    if(a){
      var o = ensureActOpsClient(a);
      if(tab === 'checkin' && !o.checkin.enabled){ o.checkin.enabled = true; if(typeof saveState === 'function') saveState(); }
      if(tab === 'judge' && !o.judge.enabled){ o.judge.enabled = true; if(typeof saveState === 'function') saveState(); }
    }
    _stageState.tab = tab;
    renderLiveStageOverlay();
    startStagePollers();
  };

  function beepTone(freq, ms){
    try{
      var AC = window.AudioContext || window.webkitAudioContext;
      var ctx = new AC();
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = freq || 880;
      g.gain.setValueAtTime(0.18, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (ms || 260) / 1000);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + (ms || 260) / 1000);
    }catch(e){}
  }

  window.stageTimerControl = function(op){
    if(op === 'toggle'){
      if(_stageState.running){
        clearInterval(_stageState.clockId); _stageState.clockId = null; _stageState.running = false;
      } else {
        _stageState.running = true;
        _stageState.clockId = setInterval(function(){
          _stageState.leftSec--;
          if(_stageState.leftSec === 30) beepTone(660, 220);
          if(_stageState.leftSec === 0){ beepTone(980, 600); }
          renderLiveStageOverlay();
        }, 1000);
      }
      renderLiveStageOverlay();
    } else if(op === 'reset'){
      clearInterval(_stageState.clockId); _stageState.clockId = null; _stageState.running = false;
      _stageState.leftSec = _stageState.timerPhase === 'present' ? _stageState.presentSec : _stageState.qaSec;
      renderLiveStageOverlay();
    } else if(op === 'phase_present'){
      _stageState.timerPhase = 'present';
      _stageState.leftSec = _stageState.presentSec;
      renderLiveStageOverlay();
    } else if(op === 'phase_qa'){
      _stageState.timerPhase = 'qa';
      _stageState.leftSec = _stageState.qaSec;
      renderLiveStageOverlay();
    }
  };
  window.stageSetDurations = function(){
    var p = Math.max(10, Number((document.getElementById('v105DurPres') || {}).value || 5) * 60);
    var q = Math.max(10, Number((document.getElementById('v105DurQa') || {}).value || 3) * 60);
    _stageState.presentSec = p;
    _stageState.qaSec = q;
    _stageState.leftSec = _stageState.timerPhase === 'present' ? p : q;
    renderLiveStageOverlay();
  };

  window.stageRunFairDraw = async function(){
    var a = getAct(_stageState.actId); if(!a) return;
    var o = ensureActOpsClient(a);
    var pool = [];
    var rawText = (document.getElementById('v105DrawPool') || {}).value;
    if(rawText && rawText.trim()){
      pool = rawText.trim().split(/\r?\n/).map(function(l, i){ return { id:'dr_'+i, label:l.trim(), n:l.trim() }; }).filter(function(x){ return x.label; });
    } else {
      pool = o.enroll.entries.filter(function(e){ return e.status === 'confirmed'; }).map(function(e){ return { id:e.sid, sid:e.sid, n:e.n, cls:e.cls, label:e.n + (e.cls ? ' (' + e.cls + ')' : '') }; });
    }
    if(!pool.length) return toast('请先有活动报名名单，或在左侧文本框每行输入一名选手/队伍');
    var res = (window.wbDesktop && window.wbDesktop.drawRandomOrder)
      ? await window.wbDesktop.drawRandomOrder(pool)
      : { ok:true, drawnAt:todayStr() + ' ' + new Date().toTimeString().slice(0,8), order: pool.sort(function(){ return Math.random() - 0.5; }).map(function(x,i){ x.drawNo=i+1; return x; }) };
    if(res && res.ok){
      o.draw = { locked:true, drawnAt:res.drawnAt, auditHash:res.auditHash || '', order:res.order };
      o.judge.candidates = res.order.map(function(x){ return { id:x.id||x.sid||x.label, sid:x.sid||'', name:x.n||x.label, cls:x.cls||'', drawNo:x.drawNo }; });
      if(typeof saveState === 'function') saveState();
      beepTone(784, 180);
      renderLiveStageOverlay();
      toast('🎲 公平抽签已完成并锁存顺序（已同步至评委打分席）');
    }
  };

  function renderLiveStageOverlay(){
    if(!_stageState.open) return;
    var a = getAct(_stageState.actId); if(!a) return;
    var o = ensureActOpsClient(a);
    var host = document.getElementById('v105StageOverlay');
    if(!host){
      host = document.createElement('div');
      host.id = 'v105StageOverlay';
      host.className = 'v105-stage-overlay';
      document.body.appendChild(host);
    }

    var bodyHtml = '';
    if(_stageState.tab === 'checkin'){
      var recs = o.checkin.records || [];
      var enrolled = o.enroll.entries.filter(function(e){ return e.status === 'confirmed'; });
      bodyHtml =
        '<div class="v105-stage-grid">' +
          '<div class="v105-stage-card" style="text-align:center">' +
            '<div style="font-size:16px;font-weight:800;margin-bottom:4px">🛡 微信/浏览器扫码现场签到</div>' +
            '<div id="v105QrCountdown" style="font-size:13px;color:#38bdf8;font-weight:700">' + _stageState.remainSec + 's 后自动刷新防代签码</div>' +
            '<div class="v105-qr-box" id="v105StageQrBox">' + (_stageState.qrHtml || '<span style="color:#64748b;font-size:13px">加载二维码中…</span>') + '</div>' +
            '<div id="v105StageUrl" style="font-size:11.5px;color:#94a3b8;word-break:break-all">' + esc(_stageState.portalUrl || '需在桌面端自动生成校内局域网/公网二维码') + '</div>' +
          '</div>' +
          '<div class="v105-stage-card">' +
            '<div style="display:flex;align-items:baseline;justify-content:space-between;border-bottom:1px solid rgba(148,163,184,.2);padding-bottom:12px">' +
              '<div><span style="font-size:14px;color:#94a3b8">已实到签到人数</span><div style="font-size:48px;font-weight:900;color:#34d399;line-height:1.1">' + recs.length + (enrolled.length ? ' <span style="font-size:20px;color:#94a3b8">/ ' + enrolled.length + '</span>' : '') + '</div></div>' +
              '<button class="btn btn-soft btn-sm dt-only" onclick="exportActivityOpsXlsxAction(\'' + a.id + '\',\'checkin\')">导出签到与缺勤表 (.xlsx)</button>' +
            '</div>' +
            '<div class="v105-wall-tags">' +
              (recs.length ? recs.slice().reverse().slice(0, 60).map(function(r){
                return '<span class="v105-wall-tag">✓ ' + esc(r.n) + (r.cls ? ' · ' + esc(r.cls) : '') + '</span>';
              }).join('') : '<div style="color:#94a3b8;padding:30px 0;font-size:14px">等待第一位同学扫码签到上墙…</div>') +
            '</div>' +
          '</div>' +
        '</div>';
    } else if(_stageState.tab === 'draw'){
      var defaultPool = o.enroll.entries.filter(function(e){ return e.status === 'confirmed'; }).map(function(e){ return e.n + (e.cls ? ' (' + e.cls + ')' : ''); }).join('\n');
      bodyHtml =
        '<div class="v105-stage-grid">' +
          '<div class="v105-stage-card">' +
            '<div style="font-size:16px;font-weight:800;margin-bottom:8px">🎲 公平抽签选手池</div>' +
            '<div style="font-size:12px;color:#94a3b8;margin-bottom:8px">默认自动带入本活动正式报名名单，也可手动编辑（每行一位选手或一支队伍）：</div>' +
            '<textarea id="v105DrawPool" rows="10" style="width:100%;background:#0f172a;color:#f8fafc;border:1px solid rgba(148,163,184,.3);border-radius:10px;padding:10px;font-size:13px">' + esc(defaultPool) + '</textarea>' +
            '<button class="btn btn-pri" style="width:100%;margin-top:12px;padding:12px;font-size:15px" onclick="stageRunFairDraw()">🎲 一键真随机抽签并锁定顺序</button>' +
          '</div>' +
          '<div class="v105-stage-card">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">' +
              '<b style="font-size:17px">📋 出场顺序公示榜</b>' +
              '<span style="font-size:12px;color:#94a3b8">' + (o.draw.drawnAt ? ('锁存时间：' + esc(o.draw.drawnAt) + (o.draw.auditHash ? ' · 校验码 ' + esc(o.draw.auditHash) : '')) : '尚未抽签') + '</span>' +
            '</div>' +
            (o.draw.order.length ? o.draw.order.map(function(it){
              return '<div class="v105-draw-slot"><div style="display:flex;align-items:center"><span class="v105-draw-num">' + it.drawNo + '</span><b>' + esc(it.n || it.label) + '</b></div><span style="font-size:12.5px;color:#94a3b8">' + esc(it.cls || '') + '</span></div>';
            }).join('') : '<div style="color:#94a3b8;padding:30px 0">点击左侧「一键真随机抽签」即刻排定出场顺序并同步至评委打分席</div>') +
          '</div>' +
        '</div>';
    } else if(_stageState.tab === 'timer'){
      var neg = _stageState.leftSec < 0;
      var absSec = Math.abs(_stageState.leftSec);
      var mm = String(Math.floor(absSec / 60)).padStart(2, '0');
      var ss = String(absSec % 60).padStart(2, '0');
      var cls = neg ? 'over' : (_stageState.leftSec <= 30 ? 'warn' : '');
      bodyHtml =
        '<div class="v105-stage-card" style="width:100%;max-width:860px;text-align:center">' +
          '<div style="display:flex;justify-content:center;gap:10px;margin-bottom:12px">' +
            '<button class="v105-stage-tab ' + (_stageState.timerPhase === 'present' ? 'on' : '') + '" onclick="stageTimerControl(\'phase_present\')">🎙 展示陈述阶段（' + Math.round(_stageState.presentSec/60) + ' 分钟）</button>' +
            '<button class="v105-stage-tab ' + (_stageState.timerPhase === 'qa' ? 'on' : '') + '" onclick="stageTimerControl(\'phase_qa\')">💬 评委提问阶段（' + Math.round(_stageState.qaSec/60) + ' 分钟）</button>' +
          '</div>' +
          '<div class="v105-timer-digits ' + cls + '">' + (neg ? '-' : '') + mm + ':' + ss + '</div>' +
          '<div style="font-size:15px;color:' + (neg ? '#f87171' : (_stageState.leftSec <= 30 ? '#fbbf24' : '#94a3b8')) + ';margin-bottom:20px;font-weight:700">' +
            (neg ? '🔔 已超时！请主持人礼貌示意结束' : (_stageState.leftSec <= 30 ? '⚠️ 剩余不足 30 秒，请抓紧收尾！' : '计时平稳进行中')) +
          '</div>' +
          '<div style="display:flex;justify-content:center;gap:12px;flex-wrap:wrap;margin-bottom:18px">' +
            '<button class="btn ' + (_stageState.running ? 'btn-soft' : 'btn-pri') + '" style="min-width:150px;padding:12px 24px;font-size:16px" onclick="stageTimerControl(\'toggle\')">' + (_stageState.running ? '⏸ 暂停计时' : '▶ 开始计时') + '</button>' +
            '<button class="btn btn-gho" style="min-width:120px;padding:12px 20px;font-size:15px;background:rgba(30,41,59,.85);color:#f8fafc;border-color:rgba(148,163,184,.4)" onclick="stageTimerControl(\'reset\')">↺ 重置本段</button>' +
          '</div>' +
          '<div style="display:flex;justify-content:center;gap:12px;align-items:center;flex-wrap:wrap;font-size:13px;color:#cbd5e1">' +
            '<span>展示(分) <input id="v105DurPres" type="number" value="' + Math.round(_stageState.presentSec/60) + '" style="width:58px;padding:5px;border-radius:8px;background:#0f172a;color:#fff;border:1px solid #475569"></span>' +
            '<span>提问(分) <input id="v105DurQa" type="number" value="' + Math.round(_stageState.qaSec/60) + '" style="width:58px;padding:5px;border-radius:8px;background:#0f172a;color:#fff;border:1px solid #475569"></span>' +
            '<button class="btn btn-soft btn-xs" onclick="stageSetDurations()">应用时长</button>' +
          '</div>' +
        '</div>';
    } else {
      var board = computeLocalJudgeBoard(a);
      bodyHtml =
        '<div class="v105-stage-grid">' +
          '<div class="v105-stage-card" style="text-align:center">' +
            '<div style="font-size:16px;font-weight:800;margin-bottom:4px">⚖️ 评委手机扫码打分入口</div>' +
            '<div style="font-size:12.5px;color:#a78bfa">≥3 位评委时自动去掉一个最高分与一个最低分</div>' +
            '<div class="v105-qr-box" id="v105JudgeQrBox">' + (_stageState.judgeQrHtml || '<span style="color:#64748b;font-size:13px">加载评委二维码…</span>') + '</div>' +
            '<div id="v105JudgeUrl" style="font-size:11.5px;color:#94a3b8;word-break:break-all">' + esc(_stageState.judgeUrl || '') + '</div>' +
          '</div>' +
          '<div class="v105-stage-card">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">' +
              '<b style="font-size:18px">🏆 实时去极值最终排名榜</b>' +
              '<button class="btn btn-green btn-xs dt-only" onclick="exportActivityOpsXlsxAction(\'' + a.id + '\',\'judge\')">导出获奖排名表 (.xlsx)</button>' +
            '</div>' +
            (board.length ? board.map(function(r){
              var tCls = r.rank === 1 ? 'top1' : (r.rank === 2 ? 'top2' : (r.rank === 3 ? 'top3' : ''));
              return '<div class="v105-rank-row ' + tCls + '">' +
                '<div style="display:flex;align-items:center;gap:12px">' +
                  '<span style="font-size:20px;font-weight:900;min-width:34px;text-align:center">' + (r.rank === 1 ? '🥇' : (r.rank === 2 ? '🥈' : (r.rank === 3 ? '🥉' : (r.rank || '-')))) + '</span>' +
                  '<div><b style="font-size:16px">' + r.drawNo + '号 · ' + esc(r.name) + '</b><div style="font-size:12px;color:#94a3b8">' + esc(r.cls || '') + ' · 已有 ' + r.judgeCount + ' 位评委打分' + (r.trimmed ? '（已去高 ' + r.droppedMax + ' / 去低 ' + r.droppedMin + '）' : '') + '</div></div>' +
                '</div>' +
                '<div style="font-size:26px;font-weight:900;color:#38bdf8">' + (r.judgeCount ? r.finalScore.toFixed(2) : '--') + '</div>' +
              '</div>';
            }).join('') : '<div style="color:#94a3b8;padding:30px 0">请先在「公平抽签」或「在线报名」中添加参赛选手名单</div>') +
          '</div>' +
        '</div>';
    }

    host.innerHTML =
      '<div class="v105-stage-head">' +
        '<div><div style="font-size:17px;font-weight:800">📺 现场控场大屏 · ' + esc(a.title) + '</div></div>' +
        '<div class="v105-stage-tabs">' +
          [['checkin','🛡 15秒防代签签到'],['draw','🎲 公平抽签'],['timer','⏱ 答辩倒计时'],['judge','⚖️ 评委实时榜']].map(function(t){
            return '<button class="v105-stage-tab ' + (_stageState.tab === t[0] ? 'on' : '') + '" onclick="switchLiveStageTab(\'' + t[0] + '\')">' + t[1] + '</button>';
          }).join('') +
        '</div>' +
        '<button class="btn btn-gho btn-sm" style="background:rgba(30,41,59,.85);color:#f8fafc;border-color:rgba(148,163,184,.45)" onclick="closeActivityLiveStage()">✕ 退出大屏 (Esc)</button>' +
      '</div>' +
      '<div class="v105-stage-body">' + bodyHtml + '</div>';
  }

  /* ---- A5. Single-Activity Expense & 3-Piece Invoice Ledger ---- */
  function renderExpenseTab(a, o){
    var sumAct = o.expenses.reduce(function(s, e){ return s + Number(e.actual || 0); }, 0);
    var sumBud = Number(a.budget || 0) || o.expenses.reduce(function(s, e){ return s + Number(e.budget || 0); }, 0);
    var okCnt = o.expenses.filter(function(e){ return e.hasInvoice && e.hasPayProof && e.hasDetail; }).length;
    var over = sumBud > 0 && sumAct > sumBud;

    var h =
      '<div class="v105-kpi-row">' +
        '<div class="v105-kpi brand"><div class="kv">¥' + sumBud.toFixed(0) + '</div><div class="kl">活动立项预算</div></div>' +
        '<div class="v105-kpi ' + (over ? 'red' : 'green') + '"><div class="kv">¥' + sumAct.toFixed(2) + '</div><div class="kl">' + (over ? '🚨 已超预算！' : '累计实际支出') + '</div></div>' +
        '<div class="v105-kpi ' + (okCnt === o.expenses.length && o.expenses.length ? 'green' : 'amber') + '"><div class="kv">' + okCnt + ' / ' + o.expenses.length + '</div><div class="kl">财务三件套齐全笔数</div></div>' +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
        '<button class="btn btn-pri btn-xs edit-only" onclick="openAddExpenseModal(\'' + a.id + '\')">+ 登记一笔开支</button>' +
        '<button class="btn btn-green btn-xs dt-only" onclick="exportActivityOpsXlsxAction(\'' + a.id + '\',\'expense\')">📊 导出经费决算表 (.xlsx)</button>' +
        '<button class="btn btn-soft btn-xs edit-only" onclick="syncExpenseToUnionAction(\'' + a.id + '\')">🔗 同步实支至学生会预算池</button>' +
      '</div>';

    if(!o.expenses.length){
      h += '<div class="empty-hint">暂无开支记录。逐笔记录买矿泉水、印海报、讲课费并打卡「发票 + 支付截图 + 购物明细」三件套，财务报销不丢单！</div>';
    } else {
      h += '<div class="v105-tbl-wrap"><table class="v105-tbl"><thead><tr><th>事项</th><th>实际支出</th><th>经办人</th><th>报销三件套（点击打卡）</th><th>归档票据</th><th class="edit-only">操作</th></tr></thead><tbody>' +
        o.expenses.map(function(e, idx){
          return '<tr>' +
            '<td><b>' + esc(e.item) + '</b><div style="font-size:11px;color:var(--ink3)">' + esc(e.date || '') + ' · ' + esc(e.category || '物料') + '</div></td>' +
            '<td><b>¥' + Number(e.actual || 0).toFixed(2) + '</b></td>' +
            '<td>' + esc(e.handler || '-') + '</td>' +
            '<td style="white-space:nowrap">' +
              '<button class="v105-chip ' + (e.hasInvoice ? 'green' : 'gray') + '" style="border:none;cursor:pointer" onclick="toggleExpCheckAction(\'' + a.id + '\',' + idx + ',\'hasInvoice\')">' + (e.hasInvoice ? '✓ 发票' : '○ 发票') + '</button> ' +
              '<button class="v105-chip ' + (e.hasPayProof ? 'green' : 'gray') + '" style="border:none;cursor:pointer" onclick="toggleExpCheckAction(\'' + a.id + '\',' + idx + ',\'hasPayProof\')">' + (e.hasPayProof ? '✓ 支付' : '○ 支付') + '</button> ' +
              '<button class="v105-chip ' + (e.hasDetail ? 'green' : 'gray') + '" style="border:none;cursor:pointer" onclick="toggleExpCheckAction(\'' + a.id + '\',' + idx + ',\'hasDetail\')">' + (e.hasDetail ? '✓ 明细' : '○ 明细') + '</button>' +
            '</td>' +
            '<td>' + ((e.receipts || []).map(function(r){ return '<a href="javascript:void(0)" style="font-size:11.5px;color:var(--brand);margin-right:6px" onclick="openExpReceiptAction(' + jsArg(r.relPath) + ')">📎 ' + esc(r.origName || r.fileName) + '</a>'; }).join('') || '<span style="color:var(--ink3);font-size:11.5px">无</span>') + '</td>' +
            '<td class="edit-only" style="white-space:nowrap">' +
              '<button class="btn btn-gho btn-xs dt-only" onclick="attachExpReceiptAction(\'' + a.id + '\',' + idx + ')">+ 票据</button> ' +
              '<button class="op-btn del" onclick="delExpenseAction(\'' + a.id + '\',' + idx + ')">删</button>' +
            '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    return h;
  }

  window.openAddExpenseModal = function(actId){
    var body = '<div class="fgrid">' +
      '<div class="fitem full"><label>费用事项 *</label><input class="inp" id="v105ExpItem" placeholder="例如：制作活动横幅与展板"></div>' +
      '<div class="fitem"><label>实际金额（元）*</label><input class="inp" type="number" step="0.01" id="v105ExpActual" value="0"></div>' +
      '<div class="fitem"><label>预算金额（元）</label><input class="inp" type="number" step="0.01" id="v105ExpBudget" value="0"></div>' +
      '<div class="fitem"><label>类别</label><select class="sel" id="v105ExpCat"><option>物料采买</option><option>印刷宣传</option><option>场地设备</option><option>奖品证书</option><option>交通劳务</option><option>其他</option></select></div>' +
      '<div class="fitem"><label>经办干事</label><input class="inp" id="v105ExpHandler" placeholder="如：江晚晴"></div>' +
    '</div>';
    openModal('💰 登记单场活动开支', body,
      '<button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="saveAddExpenseAction(\'' + actId + '\')">保存</button>');
  };
  window.saveAddExpenseAction = function(actId){
    var a = getAct(actId); if(!a) return;
    var item = (document.getElementById('v105ExpItem').value || '').trim();
    if(!item) return toast('请填写费用事项');
    ensureActOpsClient(a).expenses.push({
      id: 'exp_' + Date.now().toString(36),
      date: todayStr(), item: item,
      category: document.getElementById('v105ExpCat').value,
      actual: Number(document.getElementById('v105ExpActual').value || 0),
      budget: Number(document.getElementById('v105ExpBudget').value || 0),
      handler: (document.getElementById('v105ExpHandler').value || '').trim(),
      hasInvoice: false, hasPayProof: false, hasDetail: false, receipts: []
    });
    closeModal(); persistOps(); toast('已登记活动开支');
  };
  window.toggleExpCheckAction = function(actId, idx, key){
    var a = getAct(actId); if(!a) return;
    var e = ensureActOpsClient(a).expenses[idx]; if(!e) return;
    e[key] = !e[key]; persistOps();
  };
  window.attachExpReceiptAction = async function(actId, idx){
    var a = getAct(actId); if(!a) return;
    if(!window.wbDesktop || !window.wbDesktop.pickExpenseReceipt) return;
    var res = await window.wbDesktop.pickExpenseReceipt(actId);
    if(!res || !res.ok || !res.files || !res.files.length) return;
    var e = ensureActOpsClient(a).expenses[idx];
    e.receipts = (e.receipts || []).concat(res.files);
    e.hasInvoice = true;
    persistOps();
    toast('📎 已归档 ' + res.files.length + ' 份电子发票/凭证');
  };
  window.openExpReceiptAction = function(relPath){
    if(window.wbDesktop && window.wbDesktop.openExpenseReceipt) window.wbDesktop.openExpenseReceipt(relPath);
  };
  window.delExpenseAction = function(actId, idx){
    var a = getAct(actId); if(!a) return;
    ensureActOpsClient(a).expenses.splice(idx, 1); persistOps();
  };
  window.syncExpenseToUnionAction = function(actId){
    var a = getAct(actId); if(!a) return;
    var sum = ensureActOpsClient(a).expenses.reduce(function(s,e){ return s + Number(e.actual || 0); }, 0);
    a.actualSpend = Math.round(sum * 100) / 100;
    var uList = (typeof unionEvents !== 'undefined' && Array.isArray(unionEvents)) ? unionEvents : (window.unionEvents || []);
    if(a.linkedUnionId && uList.length){
      var u = uList.find(function(x){ return x.id === a.linkedUnionId; });
      if(u) u.budget = a.actualSpend || u.budget;
    }
    persistOps();
    toast('✅ 已将本场实际支出 ¥' + a.actualSpend.toFixed(2) + ' 同步至归档与学生会账本');
  };

  /* ---- A6. Second-Class / Comprehensive Credit Settlement ---- */
  function computeLocalCredits(a){
    var o = ensureActOpsClient(a);
    var cfg = o.credits;
    var stuMap = {}; getStus().forEach(function(s){ if(s && s.sid) stuMap[s.sid] = s; });
    var enMap = {}; o.enroll.entries.filter(function(e){ return e.status==='confirmed'; }).forEach(function(e){ enMap[e.sid] = e; });
    var ckMap = {}; o.checkin.records.forEach(function(r){ ckMap[r.sid] = r; });
    var staffSet = {}; (cfg.staffSids || []).forEach(function(s){ staffSet[s] = true; });
    var rankMap = {}; computeLocalJudgeBoard(a).forEach(function(b){ if(b.sid && b.rank > 0) rankMap[b.sid] = b.rank; });
    var allSids = Object.keys(Object.assign({}, enMap, ckMap, staffSet, rankMap));
    return allSids.map(function(sid){
      var s = stuMap[sid] || {}, en = enMap[sid], ck = ckMap[sid], isStaff = !!staffSet[sid], rk = rankMap[sid] || 0;
      var roles = [], pts = 0, noShow = false;
      if(isStaff){ roles.push('组织工作人员'); pts = Math.max(pts, Number(cfg.organizerPts || 0.5)); }
      if(rk === 1){ roles.push('一等奖'); pts = Math.max(pts, Number(cfg.firstPts || 0.8)); }
      else if(rk === 2 || rk === 3){ roles.push('二等奖'); pts = Math.max(pts, Number(cfg.secondPts || 0.6)); }
      else if(rk >= 4 && rk <= 6){ roles.push('三等奖'); pts = Math.max(pts, Number(cfg.thirdPts || 0.4)); }
      if(ck){ if(!roles.length){ roles.push('现场实到'); pts = Number(cfg.attendeePts || 0.2); } }
      else if(en && !isStaff && !rk){ noShow = true; roles.push('报名未到(爽约)'); pts = Number(cfg.noShowPenalty || -0.2); }
      return { sid:sid, n:s.n||(en&&en.n)||(ck&&ck.n)||sid, cls:s.cls||(en&&en.cls)||(ck&&ck.cls)||'', grade:s.grade||'', noShow:noShow, roleLabel:roles.join(' + ')||'参与', credits:Math.round(pts*100)/100 };
    }).sort(function(x,y){ return Number(x.noShow)-Number(y.noShow) || y.credits - x.credits; });
  }

  function renderCreditsTab(a, o){
    var rows = computeLocalCredits(a);
    var noShows = rows.filter(function(r){ return r.noShow; });
    var h =
      '<div class="v105-kpi-row">' +
        '<div class="v105-kpi brand"><div class="kv">' + rows.length + '</div><div class="kl">核算参与总人次</div></div>' +
        '<div class="v105-kpi green"><div class="kv">' + (rows.length - noShows.length) + '</div><div class="kl">可授学分人数</div></div>' +
        '<div class="v105-kpi red"><div class="kv">' + noShows.length + '</div><div class="kl">报名未到（爽约）</div></div>' +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
        '<button class="btn btn-green btn-xs dt-only" onclick="exportActivityOpsXlsxAction(\'' + a.id + '\',\'credits\')">📊 导出二课/综测加分表 (.xlsx)</button>' +
        '<button class="btn btn-soft btn-xs" onclick="writeActivityGrowthLogAction(\'' + a.id + '\')">🌱 写入学生档案成长履历</button>' +
        '<button class="btn btn-purple btn-xs" onclick="jumpActivityBatchCertAction(\'' + a.id + '\')">🧾 批量生成志愿证明 / 荣誉证书 (.docx)</button>' +
      '</div>';
    if(!rows.length){
      h += '<div class="empty-hint">当活动产生「在线报名」「现场防代签签到」或「评委获奖」记录后，系统自动四表交叉结算每人二课学分并揪出爽约名单！</div>';
    } else {
      h += '<div class="v105-tbl-wrap"><table class="v105-tbl"><thead><tr><th>班级</th><th>学号</th><th>姓名</th><th>身份 / 获奖</th><th>建议二课学分</th></tr></thead><tbody>' +
        rows.map(function(r){
          return '<tr><td>' + esc(r.cls||'-') + '</td><td>' + esc(r.sid) + '</td><td><b>' + esc(r.n) + '</b></td><td><span class="v105-chip ' + (r.noShow ? 'red' : 'blue') + '">' + esc(r.roleLabel) + '</span></td><td><b style="color:' + (r.credits < 0 ? 'var(--red)' : 'var(--green)') + '">' + (r.credits > 0 ? '+' : '') + r.credits.toFixed(2) + '</b></td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    return h;
  }

  window.writeActivityGrowthLogAction = function(actId){
    var a = getAct(actId); if(!a) return;
    var rows = computeLocalCredits(a).filter(function(r){ return !r.noShow; });
    if(!rows.length) return toast('暂无可记入履历的实到学生');
    var updated = 0;
    rows.forEach(function(r){
      var s = getStus().find(function(x){ return x.sid === r.sid; });
      if(!s) return;
      var tag = '【' + (a.eventDate || todayStr()) + ' ' + a.title + '(' + r.roleLabel + ')】';
      if((s.note || '').indexOf(tag) < 0){
        s.note = (s.note ? s.note + '；' : '') + tag;
        updated++;
      }
    });
    persistOps();
    toast('🌱 已将本次活动成长履历写入 ' + updated + ' 名学生档案备注');
  };

  window.jumpActivityBatchCertAction = function(actId){
    var a = getAct(actId); if(!a) return;
    var rows = computeLocalCredits(a).filter(function(r){ return !r.noShow; });
    window._v105PrefillMailMerge = {
      activityTitle: a.title,
      sids: rows.map(function(r){ return r.sid; }),
      templateId: /志愿|实践/.test(a.title + a.subCat) ? 'tpl_volunteer_cert' : 'tpl_honor_cert'
    };
    state.toolkitView = '证明/聘书套打';
    setWbTab('toolkit');
    toast('已自动带入本次活动实到/获奖人员至 Word 批量套打台');
  };

  /* ---- A7. Anonymous Survey ---- */
  function renderSurveyTab(a, o){
    var list = o.survey.responses || [];
    var avg = list.length ? (list.reduce(function(s,x){ return s + Number(x.rating||0); },0) / list.length).toFixed(2) : '0.00';
    var sat = list.length ? Math.round(list.filter(function(x){ return Number(x.rating||0) >= 4; }).length * 100 / list.length) : 0;
    return '<div class="v105-kpi-row">' +
      '<div class="v105-kpi brand"><div class="kv">' + list.length + '</div><div class="kl">回收匿名问卷份数</div></div>' +
      '<div class="v105-kpi green"><div class="kv">' + avg + ' ★</div><div class="kl">综合满意度均值</div></div>' +
      '<div class="v105-kpi amber"><div class="kv">' + sat + '%</div><div class="kl">好评满意率 (≥4星)</div></div>' +
    '</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
      '<button class="btn ' + (o.survey.enabled ? 'btn-soft' : 'btn-pri') + ' btn-xs edit-only" onclick="toggleSurveyAction(\'' + a.id + '\')">' + (o.survey.enabled ? '⏹ 关闭评价问卷' : '▶ 开启 10 秒匿名评价码') + '</button>' +
      '<button class="btn btn-soft btn-xs dt-only" onclick="openPortalQrModal(\'survey\',\'' + a.id + '\')">📱 显示匿名评价二维码</button>' +
    '</div>' +
    (list.length
      ? list.slice().reverse().slice(0, 12).map(function(x){
          return '<div class="v105-tl-item"><b>' + '★'.repeat(x.rating || 5) + '</b> <span style="font-size:11px;color:var(--ink3)">' + esc(x.submittedAt || '') + ' · 组织 ' + x.orgScore + '分 / 收获 ' + x.gainScore + '分</span><div>' + esc(x.comment || '（未填文字建议）') + '</div></div>';
        }).join('')
      : '<div class="empty-hint">活动尾声投屏 10 秒匿名评价二维码，自动统计满意率并写进「一键迎检结项大礼包」复盘报告！</div>');
  }
  window.toggleSurveyAction = function(actId){
    var a = getAct(actId); if(!a) return;
    var o = ensureActOpsClient(a);
    o.survey.enabled = !o.survey.enabled;
    persistOps();
    toast(o.survey.enabled ? '✅ 活动匿名满意度评价已开启' : '已关闭满意度评价');
  };

  /* ---- Shared Portal QR Modal & Exports ---- */
  window.openPortalQrModal = async function(kind, actOrNoticeId){
    if(!window.wbDesktop || !window.wbDesktop.getPortalShareInfo) return toast('请在桌面端生成扫码二维码');
    var code = '', title = '';
    if(kind === 'ack'){
      var n = (window.noticeAcks || []).find(function(x){ return x.id === actOrNoticeId; });
      if(!n) return;
      code = n.code; title = '重要通知电子签收码 · ' + n.title;
    } else {
      var a = getAct(actOrNoticeId); if(!a) return;
      var o = ensureActOpsClient(a);
      if(kind === 'enroll'){ o.enroll.enabled = true; code = o.enroll.code; title = '活动在线报名码 · ' + a.title; }
      else if(kind === 'survey'){ o.survey.enabled = true; code = o.survey.code; title = '10 秒匿名满意度反馈码 · ' + a.title; }
      else if(kind === 'judge'){ o.judge.enabled = true; code = o.judge.code; title = '评委手机打分码 · ' + a.title; }
      if(typeof saveState === 'function') saveState();
    }
    var r = await window.wbDesktop.getPortalShareInfo(kind, code);
    if(!r || !r.ok) return toast((r && r.error) || '生成二维码失败');
    var body =
      '<div style="text-align:center">' +
        '<div style="display:inline-flex;background:#fff;padding:14px;border-radius:14px;border:1px solid var(--line);width:230px;height:230px">' + (r.qrSvg || '') + '</div>' +
        '<div style="margin-top:10px;font-size:12px;color:var(--ink2);word-break:break-all"><b>手机访问链接：</b>' + esc(r.primaryUrl) + '</div>' +
        '<div style="margin-top:10px;display:flex;justify-content:center;gap:8px;flex-wrap:wrap">' +
          '<button class="btn btn-pri btn-sm" onclick="copyText(' + jsArg(r.primaryUrl) + ',\'已复制手机扫码链接\')">📋 复制链接发群</button>' +
        '</div>' +
        '<div style="margin-top:8px;font-size:11.5px;color:var(--ink3)">' + (r.tunnelRunning ? '✅ 当前已启用公网/校外穿透链接，全网可扫' : '📶 当前为校园网局域网直连链接（与办公室电脑连同一校园网即可秒开；如需校外扫码请在顶部开启穿透）') + '</div>' +
      '</div>';
    openModal(title, body, '<button class="btn btn-gho" onclick="closeModal()">关闭</button>');
  };

  window.exportActivityOpsXlsxAction = async function(actId, kind){
    var a = getAct(actId); if(!a) return;
    if(!window.wbDesktop || !window.wbDesktop.exportActivityOpsXlsx) return toast('请在桌面端导出 .xlsx 表格');
    var r = await window.wbDesktop.exportActivityOpsXlsx(a, kind, window.students || []);
    if(r && r.ok) toast('✅ 已导出规范 Excel 台账：' + r.path);
  };

  window.exportInspectionMegaZipAction = async function(actId){
    var a = getAct(actId); if(!a) return;
    if(!window.wbDesktop || !window.wbDesktop.exportInspectionMegaZip) return toast('请在桌面端生成迎检结项大礼包');
    toast('📦 正在汇总 7 大模块生成迎检结项大礼包…');
    var r = await window.wbDesktop.exportInspectionMegaZip(a, window.students || [], window.newsArticles || []);
    if(r && r.ok) toast('🎉 迎检结项大礼包已生成（共打包 ' + r.fileCount + ' 个规范文件）！');
    else if(r && !r.canceled) toast('打包失败：' + (r.error || ''));
  };

  /* ==========================================================================
   * A3. DOUBLE-SIDED FOLDING SEAT TABLE-TENTS & STAFF BADGES PDF GENERATOR
   * ========================================================================*/
  window.openActivityTentBadgeModal = function(actId){
    var a = getAct(actId);
    var leaders = (window.newsLeaders || []).map(function(l){ return (l.name || '') + ' | ' + (l.title || ''); });
    var defText = leaders.length ? leaders.join('\n') : '陈明远 | 学院党委书记\n周建国 | 院长\n林清雅 | 党委副书记';
    var body =
      '<div class="fgrid">' +
        '<div class="fitem"><label>制作类型</label><select class="sel" id="v105PrintKind"><option value="tent">🪑 双面镜像折叠席位桌签（A4对折两面皆正）</option><option value="badge">🪪 工作人员/嘉宾胸牌（A4 4合1排版）</option></select></div>' +
        '<div class="fitem"><label>主题配色</label><select class="sel" id="v105PrintTheme"><option value="red">党建庄重红</option><option value="blue">高校学院蓝</option><option value="gold">典雅礼仪金</option></select></div>' +
        '<div class="fitem full"><label>活动标题（印于角标/胸牌顶部）</label><input class="inp" id="v105PrintTitle" value="' + esc((a && a.title) || '学院专项活动') + '"></div>' +
        '<div class="fitem full"><label>嘉宾/工作人员名单（每行一人，格式：姓名 | 职务或角色，已自动带入《领导标准名录》防错头衔）</label><textarea class="txta" id="v105PrintList" rows="7">' + esc(defText) + '</textarea></div>' +
      '</div>';
    openModal('🪑 席位桌签 & 工作人员胸牌一键直出 PDF', body,
      '<button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="generateTentBadgePdfAction()">🖨 生成打印版 PDF</button>', { wide: true });
  };

  window.generateTentBadgePdfAction = async function(){
    var kind = document.getElementById('v105PrintKind').value;
    var theme = document.getElementById('v105PrintTheme').value;
    var actTitle = (document.getElementById('v105PrintTitle').value || '').trim();
    var lines = (document.getElementById('v105PrintList').value || '').trim().split(/\r?\n/).filter(Boolean);
    if(!lines.length) return toast('请至少填写一位姓名');
    var people = lines.map(function(l){
      var ps = l.split(/[|｜\t,，]/);
      return { name: (ps[0] || '').trim(), role: (ps[1] || '').trim() };
    }).filter(function(p){ return p.name; });

    var palette = theme === 'red' ? { pri:'#b91c1c', bg:'#fff5f5', bd:'#dc2626' }
      : (theme === 'gold' ? { pri:'#92400e', bg:'#fffbeb', bd:'#d97706' } : { pri:'#1d4ed8', bg:'#eff6ff', bd:'#2563eb' });

    var html = '';
    if(kind === 'tent'){
      html = '<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page{size:A4 landscape;margin:0}body{margin:0;font-family:"SimSun","Songti SC","Microsoft YaHei",serif}.page{width:297mm;height:210mm;display:flex;flex-direction:column;page-break-after:always;box-sizing:border-box}.half{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;border:6mm solid ' + palette.pri + ';background:' + palette.bg + ';position:relative;box-sizing:border-box}.half.top{transform:rotate(180deg);border-bottom:1px dashed #94a3b8}.name{font-size:66pt;font-weight:900;letter-spacing:14px;color:' + palette.pri + ';margin:6mm 0 2mm}.role{font-size:22pt;font-weight:700;color:#334155;letter-spacing:3px}.act{position:absolute;bottom:6mm;font-size:11pt;color:#64748b}</style></head><body>' +
        people.map(function(p){
          var inner = '<div class="name">' + esc(p.name) + '</div>' + (p.role ? '<div class="role">' + esc(p.role) + '</div>' : '') + '<div class="act">' + esc(actTitle) + '</div>';
          return '<div class="page"><div class="half top">' + inner + '</div><div class="half">' + inner + '</div></div>';
        }).join('') + '</body></html>';
    } else {
      html = '<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page{size:A4 portrait;margin:10mm}body{margin:0;font-family:"Microsoft YaHei","PingFang SC",sans-serif}.grid{display:grid;grid-template-columns:1fr 1fr;gap:10mm}.card{height:122mm;border:2px solid ' + palette.bd + ';border-radius:10px;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;background:#fff;page-break-inside:avoid}.hd{background:' + palette.pri + ';color:#fff;padding:12px 14px;text-align:center;font-weight:800;font-size:13pt}.bd{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:14px;text-align:center}.nm{font-size:30pt;font-weight:900;color:#0f172a;margin-bottom:8px}.rl{display:inline-block;padding:4px 16px;border-radius:999px;background:' + palette.bg + ';color:' + palette.pri + ';font-size:13pt;font-weight:700;border:1px solid ' + palette.bd + '}.ft{padding:8px;text-align:center;font-size:9.5pt;color:#64748b;border-top:1px dashed #cbd5e1}</style></head><body><div class="grid">' +
        people.map(function(p){
          return '<div class="card"><div class="hd">' + esc(actTitle) + '</div><div class="bd"><div class="nm">' + esc(p.name) + '</div><div class="rl">' + esc(p.role || '工作人员') + '</div></div><div class="ft">请佩戴于胸前显眼位置 · 辅导员工作台排版</div></div>';
        }).join('') + '</div></body></html>';
    }

    if(window.wbDesktop && window.wbDesktop.printHtmlPdf){
      var fn = (kind === 'tent' ? '折叠席位桌签_' : '活动胸牌_') + actTitle.slice(0, 20) + '_' + todayStr() + '.pdf';
      var r = await window.wbDesktop.printHtmlPdf(fn, html);
      if(r && r.ok){ closeModal(); toast('🖨 PDF 已生成并打开，可直接打印！'); }
    } else {
      var w = window.open('', '_blank');
      if(w){ w.document.write(html); w.document.close(); setTimeout(function(){ w.print(); }, 250); }
    }
  };

  /* ---- Live Stage Auto-Refresh on SSE / Mobile Portal Mutations ---- */
  window.refreshV105LiveStageIfOpen = function(){
    if(_stageState.open) renderLiveStageOverlay();
  };

  /* ---- Auto-init SOP Blueprints & Auto-Migration Banner ---- */
  window.initV105ActivityOps = async function(){
    if(window.wbDesktop && window.wbDesktop.getSopBlueprints){
      try{
        var r = await window.wbDesktop.getSopBlueprints();
        if(r && r.ok && Array.isArray(r.blueprints)) _cachedSopBlueprints = r.blueprints;
      }catch(e){}
    }
    if(window.wbDesktop && window.wbDesktop.getAppInfo){
      try{
        var info = await window.wbDesktop.getAppInfo();
        _appInfoCache = info;
        if(info && info.autoMigratedFrom){
          setTimeout(function(){
            toast('🎉 已自动从旧版本文件夹无损继承全部历史数据至固定数据仓！');
          }, 900);
        }
      }catch(e){}
    }
    document.addEventListener('keydown', function(e){
      if(e.key === 'Escape' && _stageState.open){
        e.stopPropagation();
        closeActivityLiveStage();
      }
    });
  };
})();
