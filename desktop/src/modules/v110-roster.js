/* ==========================================================================
   辅导员工作台 v1.1.0 — 引导、学年全历预设、花名册深度增强与零公式 VLOOKUP
   包含：
   1. 纯空态 3 步引导卡 + 一键可彻底清空的体验沙盒数据
   2. 按需导入高校学年工作全历预设包（初始 0 条，用户显式勾选后导入）
   3. GB11643 身份证校验与花名册数据体检仪
   4. 导入冲突差异预览（智能合并 / 仅补空 / 跳过 / 覆盖前自动安全快照）
   5. 学籍异动 (在籍/休学/入伍/交换/已毕业) + 整届毕业归档 + 查未交分母排除
   6. 花名册多选复选框 (Shift 连选) + 浮动批量条 + 列排序 + 超 80 人分页
   7. 零公式 VLOOKUP 名单智能补全助手（重名消歧 + 列序调节 + 脱敏开关 + TSV/XLSX）
   ========================================================================== */
(function(){
  'use strict';

  window.ENROLL_STATUSES = ['在籍', '休学', '入伍', '交换', '已毕业'];
  var PAGE_SIZE = 80;

  /* ======================== 1. PURE EMPTY-STATE 3-STEP ONBOARDING & SANDBOX ======================== */
  window.sandboxBannerHTML = function(){
    if(!state.sandboxActive) return '';
    return '<div class="sandbox-banner">' +
      '<div><b>🧪 当前正处于体验沙盒模式</b>（已载入 3 条虚构演示数据，方便您零顾虑试玩花名册体检、VLOOKUP、回收站与活动中心）</div>' +
      '<button class="btn btn-danger btn-xs" onclick="clearSandboxSample()">🧹 一键彻底清空沙盒恢复纯净空白</button>' +
    '</div>';
  };

  window.onboardingCardHTML = function(){
    if(IS_MOBILE) return '';
    if(state.sandboxActive) return window.sandboxBannerHTML();
    var isEmpty = students.length === 0 && activities.length === 0 && tasks.length === 0;
    if(!isEmpty || state.onboardDismissed) return '';
    return '<div class="onboard-card" id="v110OnboardCard">' +
      '<div class="onboard-head">' +
        '<h3><span>👋 欢迎使用辅导员工作台（纯净空白起步）</span><span class="src-tag src-green">3 步快速上手</span></h3>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
          '<button class="btn btn-soft btn-xs" onclick="loadSandboxSample()">🧪 加载 3 条虚构数据试玩（可一键清空）</button>' +
          '<button class="btn btn-gho btn-xs" onclick="dismissOnboarding()">暂不显示</button>' +
        '</div>' +
      '</div>' +
      '<div class="onboard-steps">' +
        '<div class="onboard-step">' +
          '<div class="onboard-step-t"><span class="onboard-num">1</span> 导入您的班级花名册</div>' +
          '<p>直接拖入学校导出的 Excel (.xlsx) 或 CSV，多工作表自动分届分班，支持身份证号脱敏保护与一键复制。</p>' +
          '<div class="onboard-acts">' +
            '<button class="btn btn-pri btn-xs" onclick="setWbTab(\'crm\');openImportStudentsModal()">📥 导入 Excel/CSV</button>' +
            '<button class="btn btn-gho btn-xs" onclick="downloadStudentTpl()">下载标准模板</button>' +
          '</div>' +
        '</div>' +
        '<div class="onboard-step">' +
          '<div class="onboard-step-t"><span class="onboard-num">2</span> 拖入通知建活动 / 导入学年节点</div>' +
          '<p>把微信/QQ 通知、Word/PDF 或压缩包拖入下方投递区，自动生成活动作战室、执行清单与学生转发通知。</p>' +
          '<div class="onboard-acts">' +
            '<button class="btn btn-pri btn-xs" onclick="openNoticeIngestModal()">+ 导入通知/压缩包</button>' +
            '<button class="btn btn-gho btn-xs" onclick="openAcademicPresetModal()">📚 导入学年工作全历</button>' +
          '</div>' +
        '</div>' +
        '<div class="onboard-step">' +
          '<div class="onboard-step-t"><span class="onboard-num">3</span> 按需开启 AI 副驾驶与手机远程</div>' +
          '<p>接入 DeepSeek/千问/Kimi 一句话驱动工作台，或手机扫码校外随时查花名册与推进活动。所有密钥只存本机。</p>' +
          '<div class="onboard-acts">' +
            '<button class="btn btn-purple btn-xs" onclick="openAiConfigModal()">✨ 配置 AI API</button>' +
            '<button class="btn btn-gho btn-xs dt-only" onclick="openMobileModal()">📱 手机远程扫码</button>' +
            '<button class="btn btn-gho btn-xs" onclick="openDisplaySettingsModal()">🌙 深色/字号</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  };

  window.dismissOnboarding = function(){
    state.onboardDismissed = true;
    try{ localStorage.setItem(STORE_KEY + '_onboard_dismissed', '1'); }catch(e){}
    renderWB();
  };

  window.loadSandboxSample = function(){
    var s1 = normalizeStudent({ id: uid('sb_s'), grade: '2024级', cls: '计科2401', sid: '2024010101', n: '林致远', gender: '男', phone: '13800138001', dormBuilding: '梅园3栋', dormRoom: '412', dormBed: '1号床', idCard: '320102200605151231', parentPhone: '13900139001', type: '班干部', politics: '共青团员', enrollStatus: '在籍', status: '正常', note: '体验沙盒示例·班长', _sandbox: true });
    var s2 = normalizeStudent({ id: uid('sb_s'), grade: '2024级', cls: '计科2401', sid: '2024010102', n: '周清欢', gender: '女', phone: '13800138002', dormBuilding: '竹园2栋', dormRoom: '305', dormBed: '2号床', idCard: '320102200609082341', parentPhone: '13900139002', type: '普通学生', politics: '入党积极分子', enrollStatus: '在籍', status: '正常', note: '体验沙盒示例', _sandbox: true });
    var s3 = normalizeStudent({ id: uid('sb_s'), grade: '2024级', cls: '软工2402', sid: '2024020201', n: '林致远', gender: '男', phone: '13800138003', dormBuilding: '梅园3栋', dormRoom: '518', dormBed: '3号床', idCard: '320102200511203416', parentPhone: '13900139003', type: '重点关注', politics: '共青团员', enrollStatus: '休学', statusDueDate: addDays(18), status: '休学待复学', note: '体验沙盒示例·用于体验跨班重名消歧与休学排除', _sandbox: true });
    students.push(s1, s2, s3);

    var actId = uid('sb_act');
    var ueId = uid('sb_ue');
    activities.unshift(normalizeActivity({
      id: actId, title: '【体验示例】春季学风建设主题班会暨评优动员',
      mainCat: '班级', subCat: getSubCats('班级')[0] || '班会团日',
      dept: '学院学工办', audience: '2024级全体本科生',
      deadline: addDays(3), eventDate: addDays(5), location: '教三 201 报告厅',
      owner: '林致远', contact: '13800138001', budget: 300,
      summary: '体验沙盒示例活动：可测试 checklist 打勾、3 秒查未交（自动排除休学学生）、一键复制通知与双向关联学生会。',
      checklist: [
        { id: uid('sb_ck'), t: '转发班会通知至各班群并确认到场名单', done: true, due: todayStr() },
        { id: uid('sb_ck'), t: '收集各班学风建设承诺书（试试 3 秒查未交）', done: false, due: addDays(2) },
        { id: uid('sb_ck'), t: '活动结束后一键归档至历史档案库', done: false, due: addDays(5) }
      ],
      groupNotice: '【班级通知】请2024级各位同学于 ' + addDays(5) + ' 晚 19:00 在教三201参加学风建设主题班会，请班长提前点名并提交签到表。',
      linkedUnionId: ueId, engine: 'sandbox', _sandbox: true
    }));
    unionEvents.unshift(normalizeUnionEvent({
      id: ueId, title: '【体验示例】春季学风建设主题班会暨评优动员',
      dept: '学术部', owner: '林致远', date: addDays(5), budget: 300,
      stage: '老师初审', reimburseStatus: '未开票', venue: '教三 201 报告厅',
      note: '与活动中心双向联动示例', linkedActivityId: actId, _sandbox: true
    }));
    tasks.unshift(normalizeTask({
      id: uid('sb_t'), t: '【体验示例】核对 2024 级花名册数据体检结果并导出原生 Excel',
      date: todayStr(), status: 'todo', mainCat: '班级', subCat: getSubCats('班级')[0] || '日常事务', prio: '高', _sandbox: true
    }));
    state.sandboxActive = true;
    renderWB();
    window.scheduleSave(false);
    toast('🧪 已加载 3 条虚构体验数据，可随时点顶部黄色按钮一键彻底清空！');
  };

  window.clearSandboxSample = function(){
    students = students.filter(function(x){ return !x._sandbox; });
    activities = activities.filter(function(x){ return !x._sandbox; });
    unionEvents = unionEvents.filter(function(x){ return !x._sandbox; });
    tasks = tasks.filter(function(x){ return !x._sandbox; });
    window.trashItems = (window.trashItems || []).filter(function(tr){ return !(tr && tr.item && tr.item._sandbox); });
    state.sandboxActive = false;
    state.stuClass = '全部';
    state.stuGrade = '全部';
    if(String(state.wbTab).indexOf('act:') === 0 && !activities.some(function(a){ return 'act:' + a.id === state.wbTab; })){
      state.wbTab = 'overview';
    }
    window.updateTrashBadge();
    renderWB();
    window.scheduleSave(true);
    toast('🧹 已彻底清除全部体验沙盒数据，恢复纯净状态');
  };

  /* ======================== 2. OPT-IN ACADEMIC YEAR PRESET CALENDAR ======================== */
  function nextOccurrenceDate(month, day){
    var now = new Date();
    var y = now.getFullYear();
    var cand = new Date(y, month - 1, day);
    if(cand.getTime() < now.getTime() - 15 * 86400000) cand = new Date(y + 1, month - 1, day);
    return fmtDate(cand);
  }

  var ACADEMIC_PRESET_GROUPS = [
    {
      id: 'freshman', label: '🌱 大一迎新与适应期',
      items: [
        { title: '新生报到接待与首轮全覆盖查寝走访', cat: '安全管理', m: 9, d: 5 },
        { title: '新生入学教育、校纪校规学习与学籍核查', cat: '学风建设', m: 9, d: 15 },
        { title: '军训总结、首次班委选举与团支部组建', cat: '党团工作', m: 9, d: 26 },
        { title: '大一适应期心理普查与首轮重点谈心谈话', cat: '安全管理', m: 10, d: 20 }
      ]
    },
    {
      id: 'mid', label: '🏅 大二/大三学风、综测与资助',
      items: [
        { title: '家庭经济困难学生认定与助学金评审启动', cat: '资助评优', m: 9, d: 18 },
        { title: '学年综合素质测评与国家奖助学金评定公示', cat: '资助评优', m: 10, d: 10 },
        { title: '学业预警学生排查、家校联系与结对帮扶', cat: '学风建设', m: 11, d: 5 },
        { title: '推优入党积极分子考察与评优表彰申报', cat: '党团工作', m: 4, d: 15 }
      ]
    },
    {
      id: 'senior', label: '🎓 大四考研、就业与毕业离校',
      items: [
        { title: '毕业生就业/升学/考公去向第一轮摸底台账', cat: '学风建设', m: 10, d: 15 },
        { title: '考研复试调剂指导与春季双选会岗位精准推送', cat: '学风建设', m: 3, d: 10 },
        { title: '毕业资格与学分清查预警（防延期毕业）', cat: '学风建设', m: 4, d: 20 },
        { title: '毕业生文明离校、团组织关系与档案转递核对', cat: '其他', m: 6, d: 15 }
      ]
    },
    {
      id: 'safety', label: '🛡 通用全年安全红线与假期节点',
      items: [
        { title: '寒假前安全主题班会、离校去向统计与宿舍封条检查', cat: '安全管理', m: 1, d: 8 },
        { title: '春季开学返校报到统计与未返校学生逐一核实', cat: '安全管理', m: 2, d: 25 },
        { title: '五一/清明小长假安全提醒与离校请销假清点', cat: '安全管理', m: 4, d: 28 },
        { title: '期末诚信考试动员大会与考风考纪警示教育', cat: '学风建设', m: 6, d: 10 },
        { title: '国庆长假离校去向摸排与返校销假核查', cat: '安全管理', m: 9, d: 28 },
        { title: '冬季宿舍用电消防专项排查与防诈骗宣讲', cat: '安全管理', m: 11, d: 15 }
      ]
    }
  ];

  window.openAcademicPresetModal = function(){
    var html =
      '<div class="note-bar" style="margin-top:0;margin-bottom:12px">本工作台坚持 <b>100% 纯净空白起步</b>，不会擅自预塞模板。您可以按所带年级自由勾选需要的高校学年高频节点，一键导入到「学期节点」倒计时，之后可任意删改日期。</div>' +
      '<div style="max-height:420px;overflow-y:auto">' +
      ACADEMIC_PRESET_GROUPS.map(function(g){
        return '<div class="vlookup-panel" style="margin-bottom:10px">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">' +
            '<b style="font-size:13px">' + esc(g.label) + '</b>' +
            '<button class="btn btn-gho btn-xs" onclick="togglePresetGroup(\'' + g.id + '\')">全选 / 取消本组</button>' +
          '</div>' +
          g.items.map(function(it, idx){
            var dt = nextOccurrenceDate(it.m, it.d);
            var exists = milestones.some(function(m){ return m.title === it.title; });
            return '<label style="display:flex;align-items:center;gap:8px;padding:5px 4px;font-size:12.5px;cursor:pointer">' +
              '<input type="checkbox" class="acad-preset-chk" data-grp="' + g.id + '" data-title="' + esc(it.title) + '" data-cat="' + esc(it.cat) + '" data-date="' + dt + '" ' + (exists ? 'disabled' : (g.id === 'safety' ? 'checked' : '')) + '>' +
              '<span style="flex:1">' + esc(it.title) + (exists ? ' <span class="src-tag src-green">已存在</span>' : '') + '</span>' +
              '<span class="src-tag src-auto">' + esc(it.cat) + '</span>' +
              '<span style="font-size:11.5px;color:var(--ink3)">' + dt + '</span>' +
            '</label>';
          }).join('') +
        '</div>';
      }).join('') +
      '</div>' +
      '<div class="mfoot"><button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="importSelectedAcademicPresets()">导入勾选节点</button></div>';
    openModal('📚 按需导入高校学年工作全历预设包', html, true);
  };

  window.togglePresetGroup = function(grpId){
    var chks = Array.prototype.slice.call(document.querySelectorAll('.acad-preset-chk[data-grp="' + grpId + '"]:not(:disabled)'));
    var allOn = chks.length && chks.every(function(c){ return c.checked; });
    chks.forEach(function(c){ c.checked = !allOn; });
  };

  window.importSelectedAcademicPresets = function(){
    var chks = Array.prototype.slice.call(document.querySelectorAll('.acad-preset-chk:checked:not(:disabled)'));
    if(!chks.length){ toast('请至少勾选 1 个学年节点'); return; }
    var added = 0;
    chks.forEach(function(c){
      var title = c.dataset.title;
      if(milestones.some(function(m){ return m.title === title; })) return;
      milestones.push({ id: uid('ms'), title: title, cat: c.dataset.cat || '其他', date: c.dataset.date || todayStr() });
      added++;
    });
    closeModal();
    if(state.selected.indexOf('toolkit') >= 0){
      state.toolkitView = '学期节点';
      setWbTab('toolkit');
    } else {
      renderWB();
    }
    window.scheduleSave(false);
    toast('📚 已按需导入 ' + added + ' 个学年工作节点（可随时微调日期）');
  };

  /* ======================== 3. GB11643 ID CHECKSUM & ROSTER HEALTH CHECKER ======================== */
  window.verifyCnIdCard = function(raw){
    var s = String(raw || '').trim().toUpperCase();
    if(!s) return { valid: true, empty: true };
    if(!/^\d{17}[\dX]$/.test(s)) return { valid: false, reason: '长度非 18 位或含非法字符' };
    var y = parseInt(s.slice(6, 10), 10);
    var m = parseInt(s.slice(10, 12), 10);
    var d = parseInt(s.slice(12, 14), 10);
    var dt = new Date(y, m - 1, d);
    if(y < 1970 || y > 2020 || dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d){
      return { valid: false, reason: '出生日期不合法 (' + s.slice(6, 14) + ')' };
    }
    var weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    var codes = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
    var sum = 0;
    for(var i = 0; i < 17; i++) sum += parseInt(s.charAt(i), 10) * weights[i];
    var expect = codes[sum % 11];
    if(s.charAt(17) !== expect){
      return { valid: false, reason: 'GB11643 校验码错误（末位应为 ' + expect + '）' };
    }
    return { valid: true, empty: false };
  };

  window.runRosterHealthScan = function(){
    var res = { badIdCard: [], dupSid: [], dupName: [], badPhone: [], noDorm: [], noParent: [] };
    var sidMap = {}, clsNameMap = {};
    students.forEach(function(s){
      if(s.sid){
        (sidMap[s.sid] = sidMap[s.sid] || []).push(s);
      }
      var cnKey = (s.cls || '') + '||' + (s.n || '');
      if(s.n){
        (clsNameMap[cnKey] = clsNameMap[cnKey] || []).push(s);
      }
      if(s.idCard && !s.idCardProtected){
        var chk = window.verifyCnIdCard(s.idCard);
        if(!chk.valid) res.badIdCard.push({ stu: s, detail: chk.reason });
      }
      if(s.phone){
        var pClean = String(s.phone).replace(/[\s\-]/g, '');
        if(!/^1[3-9]\d{9}$/.test(pClean)) res.badPhone.push({ stu: s, detail: '手机号「' + s.phone + '」非标准 11 位' });
      } else {
        res.badPhone.push({ stu: s, detail: '未填写联系方式' });
      }
      if(!s.dormBuilding && !s.dormRoom && !s.dorm){
        res.noDorm.push({ stu: s, detail: '未填写宿舍楼/房号' });
      }
      if(!s.parentPhone){
        res.noParent.push({ stu: s, detail: '未填写家长/紧急联系电话' });
      }
    });
    Object.keys(sidMap).forEach(function(k){
      if(sidMap[k].length > 1){
        sidMap[k].forEach(function(s){ res.dupSid.push({ stu: s, detail: '学号 ' + k + ' 重复（共 ' + sidMap[k].length + ' 条）' }); });
      }
    });
    Object.keys(clsNameMap).forEach(function(k){
      if(clsNameMap[k].length > 1){
        clsNameMap[k].forEach(function(s){ res.dupName.push({ stu: s, detail: '同班「' + s.cls + '」存在重名（共 ' + clsNameMap[k].length + ' 条）' }); });
      }
    });
    return res;
  };

  window.openRosterHealthModal = function(){
    var r = window.runRosterHealthScan();
    var sections = [
      { key: 'badIdCard', title: '🪪 身份证号校验异常', color: 'var(--red)', list: r.badIdCard },
      { key: 'dupSid', title: '🔁 重复学号', color: 'var(--red)', list: r.dupSid },
      { key: 'dupName', title: '👥 同班重名', color: 'var(--amber)', list: r.dupName },
      { key: 'badPhone', title: '📱 手机号缺失/格式异常', color: 'var(--amber)', list: r.badPhone },
      { key: 'noDorm', title: '🏠 缺失宿舍信息', color: 'var(--purple)', list: r.noDorm },
      { key: 'noParent', title: '📞 缺失家长紧急电话', color: 'var(--brand)', list: r.noParent }
    ];
    var totalIssues = sections.reduce(function(acc, s){ return acc + s.list.length; }, 0);
    var html =
      '<div class="note-bar" style="margin-top:0;margin-bottom:12px">纯本机离线体检，共扫描 <b>' + students.length + '</b> 名学生档案：' +
        (totalIssues ? '发现 <b style="color:var(--red)">' + totalIssues + '</b> 处待核查项，点击任意条目可直接编辑或一键筛选。' : '<b style="color:var(--green)">🎉 全部体检项 100% 健康无异常！</b>') +
      '</div>' +
      '<div class="health-grid">' +
      sections.map(function(sec){
        return '<div class="health-card">' +
          '<div class="hv" style="color:' + (sec.list.length ? sec.color : 'var(--green)') + '">' + sec.list.length + '</div>' +
          '<div class="hl">' + sec.title + '</div>' +
          (sec.list.length ? '<button class="btn btn-soft btn-xs" style="margin-top:8px" onclick="filterRosterByHealth(\'' + sec.key + '\')">在花名册中筛选</button>' : '<span style="font-size:11px;color:var(--green)">✓ 全部正常</span>') +
        '</div>';
      }).join('') +
      '</div>';

    if(totalIssues){
      html += '<div style="max-height:320px;overflow-y:auto">';
      sections.forEach(function(sec){
        if(!sec.list.length) return;
        html += '<div class="grp-label">' + sec.title + '（' + sec.list.length + '）</div>';
        sec.list.slice(0, 25).forEach(function(it){
          html += '<div class="trash-row" style="padding:7px 10px;margin-bottom:5px">' +
            '<div style="font-size:12.5px"><b>' + esc(it.stu.n) + '</b> <span class="src-tag src-crm">' + esc(it.stu.cls) + '</span> <span style="color:var(--ink2)">' + esc(it.stu.sid || '无学号') + ' · ' + esc(it.detail) + '</span></div>' +
            '<button class="btn btn-pri btn-xs" onclick="closeModal();openStudentModal(\'' + it.stu.id + '\')">立即编辑</button>' +
          '</div>';
        });
        if(sec.list.length > 25){
          html += '<div style="font-size:11.5px;color:var(--ink3);margin-bottom:8px">… 其余 ' + (sec.list.length - 25) + ' 条请点击上方「在花名册中筛选」查看</div>';
        }
      });
      html += '</div>';
    }
    html += '<div class="mfoot"><button class="btn btn-pri" onclick="closeModal()">关闭</button></div>';
    openModal('🩺 花名册数据体检仪（纯本地 GB11643 校验）', html, true);
  };

  window.filterRosterByHealth = function(key){
    var r = window.runRosterHealthScan();
    var list = r[key] || [];
    var idSet = {};
    list.forEach(function(it){ idSet[it.stu.id] = true; });
    state.stuHealthFilterIds = idSet;
    state.stuHealthFilterLabel = { badIdCard: '身份证异常', dupSid: '重复学号', dupName: '同班重名', badPhone: '手机号异常', noDorm: '缺宿舍', noParent: '缺家长电话' }[key] || '体检问题';
    state.stuGrade = '全部'; state.stuClass = '全部'; state.stuType = '全部'; state.stuEnrollFilter = '全部'; state.stuPage = 1;
    closeModal();
    state.crmView = '学生列表';
    setWbTab('crm');
    toast('已筛选出 ' + Object.keys(idSet).length + ' 名待修正学生');
  };

  /* ======================== 4. IMPORT CONFLICT DIFF PREVIEW ======================== */
  function extractPendingImportRecords(){
    var datasets = [];
    if(_impSheets && _impSheets.length){
      if(_impSelectedSheet === '__ALL__') datasets = _impSheets;
      else {
        var one = _impSheets.find(function(x){ return x.name === _impSelectedSheet; });
        if(one) datasets = [one];
      }
    } else {
      var raw = (document.getElementById('impStuText') && document.getElementById('impStuText').value || '').trim();
      if(raw) datasets = [{ name: '', rows: parseTableText(raw) }];
    }
    var records = [];
    datasets.forEach(function(ds){
      var rows = ds.rows || [];
      if(!rows.length) return;
      var det = detectRosterCols(rows), cm = det.colMap;
      if(cm.n < 0) return;
      var fallbackCls = (ds.name && !/^sheet\d*$/i.test(ds.name)) ? ds.name : '默认班';
      for(var r = det.startIdx; r < rows.length; r++){
        var row = rows[r], name = String(row[cm.n] || '').trim();
        if(!name || name === '姓名') continue;
        var sid = cm.sid >= 0 ? String(row[cm.sid] || '').trim() : '';
        var cls = cm.cls >= 0 && row[cm.cls] ? String(row[cm.cls]).trim() : fallbackCls;
        records.push(normalizeStudent({
          grade: cm.grade >= 0 ? row[cm.grade] : '',
          sid: sid, n: name,
          gender: cm.gender >= 0 ? row[cm.gender] : '',
          cls: cls,
          dorm: cm.dorm >= 0 ? row[cm.dorm] : '',
          dormBuilding: cm.dormBuilding >= 0 ? row[cm.dormBuilding] : '',
          dormRoom: cm.dormRoom >= 0 ? row[cm.dormRoom] : '',
          dormBed: cm.dormBed >= 0 ? row[cm.dormBed] : '',
          idCard: cm.idCard >= 0 ? row[cm.idCard] : '',
          phone: cm.phone >= 0 ? row[cm.phone] : '',
          parentPhone: cm.parentPhone >= 0 ? row[cm.parentPhone] : '',
          type: cm.type >= 0 && row[cm.type] ? row[cm.type] : '',
          politics: cm.politics >= 0 && row[cm.politics] ? row[cm.politics] : '',
          origin: cm.origin >= 0 && row[cm.origin] ? row[cm.origin] : '',
          status: cm.status >= 0 && row[cm.status] ? row[cm.status] : '',
          note: cm.note >= 0 && row[cm.note] ? row[cm.note] : ''
        }));
      }
    });
    return records;
  }

  var _origRenderRosterPreview = window.renderRosterImportPreview;
  window.renderRosterImportPreview = function(){
    if(typeof _origRenderRosterPreview === 'function') _origRenderRosterPreview();
    var box = document.getElementById('rosterPreviewBox');
    if(!box) return;
    var recs = extractPendingImportRecords();
    if(!recs.length) return;
    var newCnt = 0, conflicts = [];
    var diffFields = [['cls', '班级'], ['phone', '手机'], ['dorm', '宿舍'], ['idCard', '身份证'], ['parentPhone', '家长电话'], ['note', '备注']];
    recs.forEach(function(rec){
      var ex = students.find(function(x){ return (rec.sid && x.sid && x.sid === rec.sid) || (x.n === rec.n && x.cls === rec.cls); });
      if(!ex){ newCnt++; return; }
      var diffs = [];
      diffFields.forEach(function(pair){
        var k = pair[0], lb = pair[1];
        var oldV = String(ex[k] || '').trim(), newV = String(rec[k] || '').trim();
        if(newV && newV !== oldV){
          var showOld = (k === 'idCard' || k === 'phone') && oldV ? (k === 'idCard' ? maskIdCard(oldV) : maskPhone(oldV)) : (oldV || '空');
          var showNew = (k === 'idCard' || k === 'phone') && newV ? (k === 'idCard' ? maskIdCard(newV) : maskPhone(newV)) : newV;
          diffs.push(lb + ': ' + showOld + ' → ' + showNew);
        }
      });
      conflicts.push({ ex: ex, rec: rec, diffs: diffs });
    });
    var diffHtml = '<div style="margin-top:8px;padding:10px 12px;border-radius:10px;background:var(--panel);border:1px solid var(--line);font-size:12px">' +
      '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
        '<b>📊 导入差异预检：</b>' +
        '<span class="src-tag src-green">预计新增 ' + newCnt + ' 人</span>' +
        (conflicts.length ? '<span class="src-tag src-manual">检测到已有重复/冲突 ' + conflicts.length + ' 人</span>' : '<span class="src-tag src-auto">零冲突</span>') +
      '</div>';
    if(conflicts.length){
      diffHtml += '<div style="margin-top:8px;display:flex;gap:12px;flex-wrap:wrap;align-items:center">' +
        '<span style="color:var(--ink2);font-weight:600">冲突合并策略：</span>' +
        '<label><input type="radio" name="impConflictPolicy" value="smart" checked> 智能合并（新非空字段更新）</label>' +
        '<label><input type="radio" name="impConflictPolicy" value="fill_blank"> 仅补充空字段（保留原值）</label>' +
        '<label><input type="radio" name="impConflictPolicy" value="skip"> 跳过冲突（仅导新人）</label>' +
      '</div>';
      var changed = conflicts.filter(function(c){ return c.diffs.length > 0; }).slice(0, 5);
      if(changed.length){
        diffHtml += '<div style="margin-top:6px;padding-top:6px;border-top:1px dashed var(--line);color:var(--ink2)">' +
          '<b>字段变化示例（前 ' + changed.length + ' 条）：</b>' +
          changed.map(function(c){
            return '<div style="margin-top:3px">• <b>' + esc(c.ex.n) + '</b>（' + esc(c.ex.sid || c.ex.cls) + '）：' + esc(c.diffs.join('；')) + '</div>';
          }).join('') +
        '</div>';
      }
    }
    diffHtml += '</div>';
    box.insertAdjacentHTML('beforeend', diffHtml);
  };

  window.runImportStudents = function(){
    var recs = extractPendingImportRecords();
    if(!recs.length){ toast('未能解析出有效学生记录，请检查表头是否包含「姓名」列'); return; }
    var modeEl = document.querySelector('input[name="impMode"]:checked');
    var mode = modeEl ? modeEl.value : 'merge';
    var policyEl = document.querySelector('input[name="impConflictPolicy"]:checked');
    var policy = policyEl ? policyEl.value : 'smart';

    var executeImport = function(){
      if(mode === 'replace') students = [];
      var added = 0, updated = 0, skipped = 0;
      var mergeableKeys = ['grade', 'sid', 'gender', 'cls', 'dormBuilding', 'dormRoom', 'dormBed', 'dorm', 'idCard', 'phone', 'parentPhone', 'type', 'politics', 'origin', 'status', 'note'];
      recs.forEach(function(rec){
        if(!rec.type) rec.type = '普通学生';
        if(!rec.politics) rec.politics = '共青团员';
        if(!rec.status) rec.status = '正常';
        var ex = students.find(function(x){ return (rec.sid && x.sid && x.sid === rec.sid) || (x.n === rec.n && x.cls === rec.cls); });
        if(!ex){
          students.push(normalizeStudent(rec));
          added++;
          return;
        }
        if(policy === 'skip'){ skipped++; return; }
        mergeableKeys.forEach(function(k){
          var nv = String(rec[k] || '').trim();
          var ov = String(ex[k] || '').trim();
          if(policy === 'fill_blank'){
            if(!ov && nv) ex[k] = nv;
          } else {
            if(nv) ex[k] = nv;
          }
        });
        ex.dorm = formatDormFull(ex);
        updated++;
      });
      closeModal();
      renderWB();
      window.scheduleSave(true);
      toast('📥 导入完成：新增 ' + added + ' 人，合并更新 ' + updated + ' 人' + (skipped ? ('，跳过冲突 ' + skipped + ' 人') : ''));
    };

    if(mode === 'replace' && students.length > 0){
      window.uiConfirm({
        title: '确认覆盖现有花名册',
        message: '您选择了「清空并重新导入」，将替换当前全部在册学生（系统会自动为当前数据创建保护快照）。',
        detailHtml: '覆盖前：<b>' + students.length + '</b> 人 → 导入后：<b>' + recs.length + '</b> 人',
        okText: '确认快照保护并覆盖导入',
        danger: true
      }).then(function(ok){
        if(!ok) return;
        if(window.wbDesktop && window.wbDesktop.createSnapshot){
          window.flushSaveNow();
          window.wbDesktop.createSnapshot('before-roster-import').then(executeImport, executeImport);
        } else {
          executeImport();
        }
      });
      return;
    }
    executeImport();
  };

  /* ======================== 5. ENROLLMENT STATUS, GRADUATE ARCHIVE & CHECKER EXCLUSION ======================== */
  window.enrollTagHTML = function(status){
    var st = status || '在籍';
    var cls = st === '在籍' ? 'enroll-active'
      : (st === '休学' ? 'enroll-suspend'
      : (st === '入伍' ? 'enroll-army'
      : (st === '交换' ? 'enroll-exchange' : 'enroll-grad')));
    return '<span class="enroll-tag ' + cls + '">' + esc(st) + '</span>';
  };

  window.openGraduateArchiveModal = function(){
    var grades = allGrades();
    if(!grades.length){ toast('当前暂无可归档的年级学生'); return; }
    var html =
      '<div class="note-bar" style="margin-top:0;margin-bottom:12px">整届毕业归档会将所选年级所有在籍学生统一标记为「<b>已毕业</b>」：他们的历史档案、谈心谈话记录仍完整保留可查，但不再计入日常「3 秒查未交」与活动收缴分母！</div>' +
      '<div class="fgrid">' +
        '<div class="fitem full"><label>选择要整届毕业归档的届别 *</label>' +
          '<select class="sel" id="gradGradeSel">' +
            grades.map(function(g){
              var activeCnt = students.filter(function(s){ return s.grade === g && (s.enrollStatus || '在籍') !== '已毕业'; }).length;
              return '<option value="' + esc(g) + '">' + esc(g) + '（当前未毕业 ' + activeCnt + ' 人）</option>';
            }).join('') +
          '</select>' +
        '</div>' +
      '</div>' +
      '<div class="mfoot"><button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="runGraduateArchiveAction()">执行整届毕业归档</button></div>';
    openModal('🎓 整届毕业归档', html);
  };

  window.runGraduateArchiveAction = function(){
    var g = document.getElementById('gradGradeSel') && document.getElementById('gradGradeSel').value;
    if(!g) return;
    var targets = students.filter(function(s){ return s.grade === g && (s.enrollStatus || '在籍') !== '已毕业'; });
    if(!targets.length){ toast(g + ' 学生已经全部标记为「已毕业」'); return; }
    window.uiConfirm({
      title: '确认整届毕业归档：' + g,
      message: '即将把 ' + g + ' 共 ' + targets.length + ' 名学生学籍状态更新为「已毕业」（档案与谈心记录完全保留，可随时筛选找回或改回在籍）。',
      okText: '确认归档',
      danger: false
    }).then(function(ok){
      if(!ok) return;
      targets.forEach(function(s){ s.enrollStatus = '已毕业'; });
      closeModal();
      renderWB();
      window.scheduleSave(true);
      toast('🎓 已完成 ' + g + ' 整届毕业归档（' + targets.length + ' 人）');
    });
  };

  // Override computeCheckResult & computeActivityCheck to exclude non-active (休学/入伍/交换/已毕业) by default
  window.computeCheckResult = function(){
    var scope = state.checkerClass || '全部';
    var includeInactive = !!state.checkerIncludeInactive;
    var scoped = students.filter(function(s){
      if(scope === '全部') return true;
      if(scope.indexOf('grade:') === 0) return s.grade === scope.slice(6);
      return s.cls === scope;
    });
    var excludedCount = 0;
    var pool = scoped.filter(function(s){
      var active = !s.enrollStatus || s.enrollStatus === '在籍';
      if(!active && !includeInactive){ excludedCount++; return false; }
      return true;
    });
    var raw = (state.checkerRaw || '').toLowerCase();
    var submitted = [], missing = [];
    pool.forEach(function(s){
      var hit = (s.n && raw.indexOf(s.n.toLowerCase()) >= 0) || (s.sid && raw.indexOf(s.sid.toLowerCase()) >= 0);
      if(hit) submitted.push(s); else missing.push(s);
    });
    return { pool: pool, submitted: submitted, missing: missing, total: pool.length, excludedCount: excludedCount };
  };

  window.computeActivityCheck = function(a){
    var scope = (a && a.checkScope) || '全部';
    var includeInactive = !!(a && a.checkIncludeInactive);
    var scoped = students.filter(function(s){
      if(scope === '全部') return true;
      if(scope.indexOf('grade:') === 0) return s.grade === scope.slice(6);
      return s.cls === scope;
    });
    var excludedCount = 0;
    var pool = scoped.filter(function(s){
      var active = !s.enrollStatus || s.enrollStatus === '在籍';
      if(!active && !includeInactive){ excludedCount++; return false; }
      return true;
    });
    var raw = ((a && a.checkRaw) || '').toLowerCase();
    var submitted = [], missing = [];
    pool.forEach(function(s){
      var hit = (s.n && raw.indexOf(s.n.toLowerCase()) >= 0) || (s.sid && raw.indexOf(s.sid.toLowerCase()) >= 0);
      if(hit) submitted.push(s); else missing.push(s);
    });
    return { pool: pool, submitted: submitted, missing: missing, total: pool.length, excludedCount: excludedCount };
  };

  /* ======================== 6. ROSTER MULTI-SELECT, SORTING & PAGINATION ======================== */
  var _lastCheckedStuId = '';

  window.getSortedFilteredStudents = function(){
    var list = filteredStudents().slice();
    // Apply enrollment status filter & health filter
    var ef = state.stuEnrollFilter || '全部';
    if(ef === '在籍') list = list.filter(function(s){ return !s.enrollStatus || s.enrollStatus === '在籍'; });
    else if(ef === '异动') list = list.filter(function(s){ return s.enrollStatus && s.enrollStatus !== '在籍' && s.enrollStatus !== '已毕业'; });
    else if(ef === '已毕业') list = list.filter(function(s){ return s.enrollStatus === '已毕业'; });

    if(state.stuHealthFilterIds){
      list = list.filter(function(s){ return !!state.stuHealthFilterIds[s.id]; });
    }
    if(state.stuSortKey){
      var k = state.stuSortKey;
      var dir = state.stuSortDir === 'desc' ? -1 : 1;
      list.sort(function(a, b){
        var va = k === 'dormFull' ? formatDormFull(a) : String(a[k] || '');
        var vb = k === 'dormFull' ? formatDormFull(b) : String(b[k] || '');
        return va.localeCompare(vb, 'zh-CN', { numeric: true }) * dir;
      });
    }
    return list;
  };

  window.toggleRosterSort = function(key){
    if(state.stuSortKey === key){
      state.stuSortDir = state.stuSortDir === 'asc' ? 'desc' : 'asc';
    } else {
      state.stuSortKey = key;
      state.stuSortDir = 'asc';
    }
    state.stuPage = 1;
    renderWB();
  };

  window.toggleStuSelect = function(stuId, ev){
    if(!state.selectedStuIds) state.selectedStuIds = {};
    var nextVal = !state.selectedStuIds[stuId];
    if(ev && ev.shiftKey && _lastCheckedStuId){
      var list = window.getSortedFilteredStudents();
      var i1 = list.findIndex(function(s){ return s.id === _lastCheckedStuId; });
      var i2 = list.findIndex(function(s){ return s.id === stuId; });
      if(i1 >= 0 && i2 >= 0){
        var lo = Math.min(i1, i2), hi = Math.max(i1, i2);
        for(var i = lo; i <= hi; i++){
          if(nextVal) state.selectedStuIds[list[i].id] = true;
          else delete state.selectedStuIds[list[i].id];
        }
        _lastCheckedStuId = stuId;
        renderWB();
        return;
      }
    }
    if(nextVal) state.selectedStuIds[stuId] = true;
    else delete state.selectedStuIds[stuId];
    _lastCheckedStuId = stuId;
    renderWB();
  };

  window.toggleSelectPageStudents = function(checked, idsJson){
    if(!state.selectedStuIds) state.selectedStuIds = {};
    var ids = [];
    try{ ids = JSON.parse(idsJson || '[]'); }catch(e){}
    ids.forEach(function(id){
      if(checked) state.selectedStuIds[id] = true;
      else delete state.selectedStuIds[id];
    });
    renderWB();
  };

  window.clearSelectedStudents = function(){
    state.selectedStuIds = {};
    _lastCheckedStuId = '';
    renderWB();
  };

  window.getSelectedStudentObjs = function(){
    var sel = state.selectedStuIds || {};
    return students.filter(function(s){ return !!sel[s.id]; });
  };

  window.batchSetStuType = function(val){
    if(!val) return;
    var list = window.getSelectedStudentObjs();
    if(!list.length) return;
    list.forEach(function(s){ s.type = val; });
    renderWB(); window.scheduleSave(false);
    toast('已批量修改 ' + list.length + ' 名学生标签为「' + val + '」');
  };

  window.batchSetStuEnroll = function(val){
    if(!val) return;
    var list = window.getSelectedStudentObjs();
    if(!list.length) return;
    list.forEach(function(s){ s.enrollStatus = val; });
    renderWB(); window.scheduleSave(false);
    toast('已批量更新 ' + list.length + ' 名学生学籍状态为「' + val + '」');
  };

  window.batchCreatePlansForSelected = function(){
    var list = window.getSelectedStudentObjs();
    if(!list.length) return;
    window.uiPrompt({
      title: '为选中的 ' + list.length + ' 名学生批量建跟进计划',
      label: '请输入跟进事项内容（将统一安排到今日并自动同步至每日必办）：',
      placeholder: '例如：期中成绩回访 / 宿舍安全谈心',
      okText: '批量创建'
    }).then(function(txt){
      if(!txt || !txt.trim()) return;
      list.forEach(function(s){
        plans.push({ id: uid('p'), c: s.n, cls: s.cls, t: txt.trim(), date: todayStr(), done: false });
      });
      window.clearSelectedStudents();
      window.scheduleSave(false);
      toast('已为 ' + list.length + ' 名学生创建跟进计划');
    });
  };

  window.batchCopySelectedField = function(field){
    var list = window.getSelectedStudentObjs();
    if(!list.length) return;
    var vals = list.map(function(s){ return field === 'dorm' ? formatDormFull(s) : String(s[field] || '').trim(); }).filter(Boolean);
    if(!vals.length){ toast('选中学生暂无该项信息'); return; }
    copyText(vals.join('\n'), '已复制选中的 ' + vals.length + ' 条记录');
  };

  window.batchDeleteSelectedStudents = function(){
    var list = window.getSelectedStudentObjs();
    if(!list.length) return;
    window.uiConfirm({
      title: '批量移入回收站',
      message: '确定将勾选的 ' + list.length + ' 名学生移入回收站？（30 天内可随时一键还原）',
      detailHtml: '删除前在册：<b>' + students.length + '</b> 人 → 删除后：<b>' + (students.length - list.length) + '</b> 人',
      okText: '移入回收站',
      danger: true
    }).then(function(ok){
      if(!ok) return;
      var idSet = {};
      list.forEach(function(s){ idSet[s.id] = true; });
      students = students.filter(function(s){ return !idSet[s.id]; });
      var tid = window.softDeleteItem('studentBatch', '批量勾选的 ' + list.length + ' 名学生', list);
      state.selectedStuIds = {};
      renderWB(); window.scheduleSave(false);
      window.showUndoToast('已将 ' + list.length + ' 名学生移入回收站', function(){ window.restoreTrashItem(tid); });
    });
  };

  window.rosterBatchBarHTML = function(){
    var list = window.getSelectedStudentObjs();
    if(!list.length) return '';
    return '<div class="batch-bar edit-only">' +
      '<div class="batch-bar-l">' +
        '<b>✓ 已勾选 ' + list.length + ' 人</b>' +
        '<select class="sel sel-sm" onchange="if(this.value){batchSetStuType(this.value);this.value=\'\'}">' +
          '<option value="">🏷 批量改标签…</option>' +
          STU_TYPES.map(function(tp){ return '<option value="' + esc(tp) + '">' + esc(tp) + '</option>'; }).join('') +
        '</select>' +
        '<select class="sel sel-sm" onchange="if(this.value){batchSetStuEnroll(this.value);this.value=\'\'}">' +
          '<option value="">🎓 批量改学籍…</option>' +
          window.ENROLL_STATUSES.map(function(es){ return '<option value="' + esc(es) + '">' + esc(es) + '</option>'; }).join('') +
        '</select>' +
        '<button class="btn btn-soft btn-xs" onclick="batchCreatePlansForSelected()">+ 批量建跟进</button>' +
        '<select class="sel sel-sm" onchange="if(this.value){batchCopySelectedField(this.value);this.value=\'\'}">' +
          '<option value="">📋 批量复制…</option>' +
          '<option value="n">复制姓名</option><option value="sid">复制学号</option><option value="phone">复制手机</option><option value="dorm">复制宿舍</option>' +
        '</select>' +
        '<button class="btn btn-gho btn-xs" onclick="exportStudentsXlsx(false,getSelectedStudentObjs())">📊 导选中 .xlsx</button>' +
      '</div>' +
      '<div class="batch-bar-r">' +
        '<button class="btn btn-danger btn-xs" onclick="batchDeleteSelectedStudents()">🗑 移入回收站</button>' +
        '<button class="btn btn-gho btn-xs" onclick="clearSelectedStudents()">取消勾选</button>' +
      '</div>' +
    '</div>';
  };

  window.getRosterPageSize = function(){ return PAGE_SIZE; };

  /* ======================== 7. ZERO-FORMULA VLOOKUP ROSTER COMPLETER ======================== */
  var VLOOKUP_FIELDS = [
    { key: 'sid', label: '学号', def: true },
    { key: 'n', label: '姓名', def: true },
    { key: 'cls', label: '班级', def: true },
    { key: 'grade', label: '年级', def: false },
    { key: 'phone', label: '联系方式', def: true, sensitive: true },
    { key: 'dormFull', label: '宿舍(楼-房-床)', def: true },
    { key: 'dormBuilding', label: '宿舍楼', def: false },
    { key: 'dormRoom', label: '宿舍号', def: false },
    { key: 'dormBed', label: '床位号', def: false },
    { key: 'idCard', label: '身份证号', def: false, sensitive: true },
    { key: 'parentPhone', label: '家长电话', def: false, sensitive: true },
    { key: 'gender', label: '性别', def: false },
    { key: 'politics', label: '政治面貌', def: false },
    { key: 'enrollStatus', label: '学籍状态', def: false },
    { key: 'type', label: '学生标签', def: false },
    { key: 'origin', label: '生源地', def: false },
    { key: 'note', label: '备注', def: false }
  ];

  var _vlState = {
    rawInput: '',
    extraRows: null,
    keyColIdx: 0,
    selectedCols: ['sid', 'n', 'cls', 'phone', 'dormFull'],
    maskSensitive: true,
    picks: {} // rowIdx -> studentId (disambiguation)
  };

  function getVlookupFieldVal(stu, key, mask){
    if(!stu) return '';
    if(key === 'dormFull') return formatDormFull(stu);
    if(key === 'enrollStatus') return stu.enrollStatus || '在籍';
    var v = String(stu[key] || '');
    if(mask && v){
      if(key === 'idCard') return maskIdCard(v);
      if(key === 'phone' || key === 'parentPhone') return maskPhone(v);
    }
    return v;
  }

  function parseVlookupInputLines(){
    var text = String(_vlState.rawInput || '').trim();
    if(!text) return [];
    var lines = text.split(/\r?\n/).map(function(l){ return l.trim(); }).filter(Boolean);
    return lines.map(function(line){
      var cols = line.indexOf('\t') >= 0 ? line.split('\t') : [line];
      var rawKey = String(cols[_vlState.keyColIdx] || cols[0] || '').trim();
      // Strip leading numbering like "1." "1、" "①"
      var cleanKey = rawKey.replace(/^[\d①②③④⑤⑥⑦⑧⑨⑩]+[\.、\)\s]+/, '').trim();
      return { rawLine: line, key: cleanKey, origCols: cols };
    }).filter(function(x){ return !!x.key; });
  }

  function computeVlookupMatches(){
    var items = parseVlookupInputLines();
    return items.map(function(it, idx){
      var kw = it.key.trim();
      var candidates = students.filter(function(s){
        return (s.sid && s.sid === kw) || (s.n && s.n === kw);
      });
      if(!candidates.length && kw.length >= 2){
        // Fallback: check if a student name or sid is embedded in the pasted line (e.g., WeChat chain)
        candidates = students.filter(function(s){
          return (s.sid && kw.indexOf(s.sid) >= 0) || (s.n && s.n.length >= 2 && kw.indexOf(s.n) >= 0);
        });
      }
      var chosen = null;
      var ambiguous = false;
      if(candidates.length === 1){
        chosen = candidates[0];
      } else if(candidates.length > 1){
        ambiguous = true;
        var pickedId = _vlState.picks[idx];
        chosen = candidates.find(function(c){ return c.id === pickedId; }) || candidates[0];
      }
      return { idx: idx, inputKey: kw, candidates: candidates, chosen: chosen, ambiguous: ambiguous };
    });
  }

  window.openVlookupModal = function(){
    if(!students.length){
      toast('本地花名册为空，请先导入学生花名册后再使用名单补全');
      setWbTab('crm');
      openImportStudentsModal();
      return;
    }
    var html =
      '<div class="note-bar" style="margin-top:0;margin-bottom:12px">⚡ <b>零公式纯本地 VLOOKUP：</b>把上报表的姓名/学号粘贴到下方（或选 Excel/CSV 文件），立即从本机花名册补齐电话/宿舍/学号/身份证，自动处理跨班重名消歧，全程断网本机计算不外传！</div>' +
      '<div style="display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:8px">' +
        '<b style="font-size:12.5px">① 粘贴待补全名单（每行一个姓名或学号，支持直接粘微信接龙 / Excel 一列）</b>' +
        '<div style="display:flex;gap:6px">' +
          '<button class="btn btn-soft btn-xs" onclick="pickVlookupFileAction()">📂 从 Excel/CSV 读取名单</button>' +
          '<button class="btn btn-gho btn-xs" onclick="clearVlookupInput()">清空</button>' +
        '</div>' +
      '</div>' +
      '<textarea class="txta" id="vlookupRawIn" rows="4" placeholder="例如：\n林致远\n周清欢\n2024010102\n张某某" oninput="onVlookupRawInput(this.value)">' + esc(_vlState.rawInput) + '</textarea>' +
      '<div class="vlookup-panel" style="margin-top:10px">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px">' +
          '<b style="font-size:12.5px">② 勾选要输出/补全的列（点 ← → 可自由调整导出列顺序）</b>' +
          '<label style="font-size:12px;display:inline-flex;align-items:center;gap:5px;cursor:pointer;color:var(--brand);font-weight:600">' +
            '<input type="checkbox" id="vlMaskChk" ' + (_vlState.maskSensitive ? 'checked' : '') + ' onchange="toggleVlookupMask(this.checked)"> 🔒 默认脱敏手机号/身份证（取消则明文输出）' +
          '</label>' +
        '</div>' +
        '<div id="vlookupColChips" class="vlookup-cols"></div>' +
      '</div>' +
      '<div id="vlookupResultBox"></div>' +
      '<div class="mfoot">' +
        '<button class="btn btn-gho" onclick="closeModal()">关闭</button>' +
        '<button class="btn btn-soft" onclick="copyVlookupTsv()">📋 复制结果粘进 Excel / WPS</button>' +
        '<button class="btn btn-pri" onclick="exportVlookupXlsx()">📊 导出原生 Excel (.xlsx)</button>' +
      '</div>';
    openModal('⚡ 零公式 VLOOKUP 名单智能补全助手', html, true);
    renderVlookupChips();
    renderVlookupPreview();
  };

  function renderVlookupChips(){
    var box = document.getElementById('vlookupColChips'); if(!box) return;
    // Selected cols in exact order first, then unselected
    var ordered = _vlState.selectedCols.map(function(k){ return VLOOKUP_FIELDS.find(function(f){ return f.key === k; }); }).filter(Boolean);
    var rest = VLOOKUP_FIELDS.filter(function(f){ return _vlState.selectedCols.indexOf(f.key) < 0; });
    box.innerHTML = ordered.map(function(f, idx){
      return '<span class="vlookup-chip on">' +
        '<span style="cursor:pointer" onclick="toggleVlookupCol(\'' + f.key + '\')">✓ ' + esc(f.label) + '</span>' +
        (idx > 0 ? '<button class="mv-btn" title="左移一列" onclick="moveVlookupCol(\'' + f.key + '\',-1)">←</button>' : '') +
        (idx < ordered.length - 1 ? '<button class="mv-btn" title="右移一列" onclick="moveVlookupCol(\'' + f.key + '\',1)">→</button>' : '') +
      '</span>';
    }).join('') + rest.map(function(f){
      return '<span class="vlookup-chip" style="cursor:pointer" onclick="toggleVlookupCol(\'' + f.key + '\')">+ ' + esc(f.label) + '</span>';
    }).join('');
  }

  function renderVlookupPreview(){
    var box = document.getElementById('vlookupResultBox'); if(!box) return;
    var matches = computeVlookupMatches();
    if(!matches.length){
      box.innerHTML = '<div class="empty-hint" style="padding:18px">在上方粘贴一列姓名或学号，下方将实时完成匹配、标出跨班重名供点选消歧，并支持一键复制进 Excel！</div>';
      return;
    }
    var okCnt = matches.filter(function(m){ return !!m.chosen; }).length;
    var ambCnt = matches.filter(function(m){ return m.ambiguous; }).length;
    var missCnt = matches.filter(function(m){ return !m.chosen; }).length;
    var colDefs = _vlState.selectedCols.map(function(k){ return VLOOKUP_FIELDS.find(function(f){ return f.key === k; }); }).filter(Boolean);

    var h = '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;font-size:12px">' +
      '<span class="src-tag src-green">已匹配 ' + okCnt + ' / ' + matches.length + '</span>' +
      (ambCnt ? '<span class="src-tag src-manual">⚠ 重名需确认 ' + ambCnt + ' 条（请在下拉框选择对应班级）</span>' : '') +
      (missCnt ? '<span class="src-tag src-urg">❌ 未在花名册查到 ' + missCnt + ' 条</span>' : '') +
    '</div>';

    h += '<div class="tbl-wrap" style="max-height:290px;overflow:auto"><table class="crm-table"><thead><tr>' +
      '<th>原输入</th><th>匹配状态</th>' +
      colDefs.map(function(f){ return '<th>' + esc(f.label) + '</th>'; }).join('') +
      '</tr></thead><tbody>' +
      matches.map(function(m){
        var statusTd = '';
        if(!m.chosen){
          statusTd = '<span class="src-tag src-urg">未匹配</span>';
        } else if(m.ambiguous){
          statusTd = '<select class="sel sel-sm" style="min-width:140px;border-color:var(--amber)" onchange="pickVlookupCandidate(' + m.idx + ',this.value)">' +
            m.candidates.map(function(c){
              return '<option value="' + esc(c.id) + '" ' + (m.chosen.id === c.id ? 'selected' : '') + '>' + esc(c.n + ' · ' + c.cls + (c.sid ? ' (' + c.sid.slice(-4) + ')' : '')) + '</option>';
            }).join('') + '</select>';
        } else {
          statusTd = '<span class="src-tag src-green">精确匹配</span>';
        }
        return '<tr style="' + (!m.chosen ? 'background:var(--red-soft)' : (m.ambiguous ? 'background:var(--amber-soft)' : '')) + '">' +
          '<td><b>' + esc(m.inputKey) + '</b></td>' +
          '<td>' + statusTd + '</td>' +
          colDefs.map(function(f){ return '<td>' + esc(getVlookupFieldVal(m.chosen, f.key, _vlState.maskSensitive) || '-') + '</td>'; }).join('') +
        '</tr>';
      }).join('') +
      '</tbody></table></div>';
    box.innerHTML = h;
  }

  window.onVlookupRawInput = function(v){ _vlState.rawInput = v; renderVlookupPreview(); };
  window.clearVlookupInput = function(){ _vlState.rawInput = ''; _vlState.picks = {}; var ta = document.getElementById('vlookupRawIn'); if(ta) ta.value = ''; renderVlookupPreview(); };
  window.toggleVlookupMask = function(checked){ _vlState.maskSensitive = !!checked; renderVlookupPreview(); };
  window.toggleVlookupCol = function(key){
    var idx = _vlState.selectedCols.indexOf(key);
    if(idx >= 0){
      if(_vlState.selectedCols.length <= 1){ toast('至少保留 1 个输出字段'); return; }
      _vlState.selectedCols.splice(idx, 1);
    } else {
      _vlState.selectedCols.push(key);
    }
    renderVlookupChips();
    renderVlookupPreview();
  };
  window.moveVlookupCol = function(key, delta){
    var idx = _vlState.selectedCols.indexOf(key);
    var next = idx + delta;
    if(idx < 0 || next < 0 || next >= _vlState.selectedCols.length) return;
    var tmp = _vlState.selectedCols[idx];
    _vlState.selectedCols[idx] = _vlState.selectedCols[next];
    _vlState.selectedCols[next] = tmp;
    renderVlookupChips();
    renderVlookupPreview();
  };
  window.pickVlookupCandidate = function(rowIdx, stuId){
    _vlState.picks[rowIdx] = stuId;
    renderVlookupPreview();
  };
  window.pickVlookupFileAction = function(){
    var handleRows = function(rows){
      if(!rows || !rows.length){ toast('文件内没有可用行'); return; }
      var det = detectRosterCols(rows);
      var kCol = det.colMap.n >= 0 ? det.colMap.n : (det.colMap.sid >= 0 ? det.colMap.sid : 0);
      var lines = [];
      for(var r = det.startIdx; r < rows.length; r++){
        var val = String((rows[r] && rows[r][kCol]) || '').trim();
        if(val) lines.push(val);
      }
      _vlState.rawInput = lines.join('\n');
      var ta = document.getElementById('vlookupRawIn');
      if(ta) ta.value = _vlState.rawInput;
      renderVlookupPreview();
      toast('已从表格提取 ' + lines.length + ' 条待补全名单');
    };
    if(window.wbDesktop && window.wbDesktop.importRosterFile){
      window.wbDesktop.importRosterFile().then(function(res){
        if(!res || !res.ok) return;
        if(res.kind === 'xlsx' && res.sheets && res.sheets[0]) handleRows(res.sheets[0].rows);
        else if(res.text) handleRows(parseTableText(res.text));
      });
      return;
    }
    var inp = document.getElementById('browserCsvIn');
    inp.onchange = function(){
      var f = inp.files && inp.files[0]; if(!f) return;
      var rd = new FileReader();
      rd.onload = function(){ handleRows(parseTableText(rd.result)); };
      rd.readAsText(f, 'utf-8'); inp.value = '';
    };
    inp.click();
  };

  function buildVlookupOutputTable(){
    var matches = computeVlookupMatches();
    var colDefs = _vlState.selectedCols.map(function(k){ return VLOOKUP_FIELDS.find(function(f){ return f.key === k; }); }).filter(Boolean);
    var headers = ['原输入'].concat(colDefs.map(function(f){ return f.label; }));
    var rows = matches.map(function(m){
      return [m.inputKey].concat(colDefs.map(function(f){ return getVlookupFieldVal(m.chosen, f.key, _vlState.maskSensitive); }));
    });
    return { headers: headers, rows: rows, count: matches.length };
  }

  window.copyVlookupTsv = function(){
    var out = buildVlookupOutputTable();
    if(!out.count){ toast('请先粘贴待补全名单'); return; }
    var tsv = [out.headers.join('\t')].concat(out.rows.map(function(r){ return r.join('\t'); })).join('\n');
    copyText(tsv, '📋 已复制 ' + out.count + ' 行补全结果（TSV 格式，直接 Ctrl+V 粘贴进 Excel/WPS 即可自动分列！）');
  };

  window.exportVlookupXlsx = function(){
    var out = buildVlookupOutputTable();
    if(!out.count){ toast('请先粘贴待补全名单'); return; }
    window.exportXlsxFile('名单智能补全结果-' + todayStr() + '.xlsx', [{ name: '补全名单', headers: out.headers, rows: out.rows }]);
  };
})();
