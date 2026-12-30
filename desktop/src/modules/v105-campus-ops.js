/* ==========================================================================
   v105-campus-ops.js — Deep Student-Affairs Operations & Annual Heatmap
   B1. Academic Transcript Importer & Early-Warning Radar (CRM tab)
   B2. Scholarship & Evaluation Workbench + Anonymized Public Output (CRM tab)
   B3. Word (.docx) Batch Mail-Merge Generator (Toolkit tab)
   B4. Dormitory Inspection Photo & Coverage Ledger (CRM tab)
   B5. Campus Emergency SOP & Real-Time Timeline Board (Dedicated 'emergency' board)
   B6. Digital Notice Acknowledgement (Toolkit tab) & Annual Work Heatmap (History/Overview)
   ========================================================================== */
(function(){
  'use strict';

  // Persistent v1.0.5 top-level data stores (100% pure empty initial state!)
  window.gradeRecords = [];
  window.academicThresholds = { yellowFailCount: 2, redFailCount: 3, redFailCredits: 12 };
  window.awardProjects = [];
  window.dormInspections = [];
  window.emergencyCases = [];
  window.noticeAcks = [];

  var _ui = {
    activeAwardId: '',
    activeEmId: '',
    emFilter: 'all',
    docTemplates: null,
    selTplId: 'tpl_enroll_cert',
    selDocSids: {},
    dormBatchFilter: '全部',
    dormPhotoCache: {},
    hmYear: new Date().getFullYear()
  };

  var FALLBACK_DOC_TEMPLATES = [
    { id:'tpl_enroll_cert', name:'本科生在读证明', category:'学籍证明', filePattern:'在读证明_{{班级}}_{{学号}}_{{姓名}}' },
    { id:'tpl_politics', name:'学生政治审查表说明', category:'党团政审', filePattern:'政审意见_{{班级}}_{{学号}}_{{姓名}}' },
    { id:'tpl_hardship', name:'家庭经济困难情况核实证明', category:'资助育人', filePattern:'困难说明_{{班级}}_{{学号}}_{{姓名}}' },
    { id:'tpl_intern_rec', name:'本科生实习 / 实践推荐信', category:'就业实习', filePattern:'实习推荐信_{{班级}}_{{学号}}_{{姓名}}' },
    { id:'tpl_union_appoint', name:'学院学生会骨干聘书', category:'学生会聘书', filePattern:'聘书_{{班级}}_{{姓名}}_{{职务}}' },
    { id:'tpl_volunteer_cert', name:'志愿服务时长证明', category:'活动证明', filePattern:'志愿证明_{{班级}}_{{学号}}_{{姓名}}' },
    { id:'tpl_honor_cert', name:'活动获奖荣誉证书', category:'获奖证书', filePattern:'荣誉证书_{{班级}}_{{姓名}}_{{获奖等级}}' },
    { id:'tpl_academic_warn', name:'本科生学业预警告知书', category:'学业帮扶', filePattern:'学业预警告知书_{{班级}}_{{学号}}_{{姓名}}' }
  ];

  var FALLBACK_EM_SOPS = [
    { id:'em_missing', name:'学生失联 / 夜不归宿应急处置', level:'紧急', steps:['拨打本人手机并向室友/班长核实行踪','查请销假与宿管门禁记录','30分钟失联立即联系家长','向学院副书记及保卫处值班室报告','确认安全后谈心安抚并撰写情况说明'] },
    { id:'em_medical', name:'学生突发急病 / 意外受伤送医', level:'特急', steps:['立即拨打120与校医院并安排专人看护','辅导员火速赴急诊协助开通绿色通道','第一时间致电家长告知医院与病情','同步向学院值班领导及学工部报备','持续跟进康复、留存病历并办缓考病假'] },
    { id:'em_psych', name:'心理危机预警与紧急干预', level:'特急', steps:['启动24小时稳妥陪伴确保人身安全','联动校心理中心专业评估（严格保密）','向学院领导汇报并尽快通知监护人到校','高风险时协同保卫处与120送医评估','形成保密时间线并落实后续复学评估'] },
    { id:'em_fire', name:'宿舍火情 / 停电漏水 / 设施险情', level:'紧急', steps:['组织断电疏散，火情拨119及保卫处','清点楼层人数核查伤情','联系宿管、后勤及学院值班领导处置','安抚受影响同学并协调临时住宿物资','整理现场照片与整改清单开展安全教育'] },
    { id:'em_fraud', name:'电信网络诈骗报案与止损', level:'高优', steps:['立即制止继续转账，拨96110/110启动止付','完整保存聊天记录、转账回单与涉诈账号','陪同派出所/保卫处做笔录并心理安抚','核实是否涉网贷借钱并视情沟通家长','脱敏复盘并向班级发布反诈警示提醒'] },
    { id:'em_conflict', name:'学生肢体冲突 / 宿舍矛盾升级', level:'高优', steps:['立即隔离双方并优先检查外伤送医验伤','分别倾听各方与证人陈述客观记录','向学院领导汇报并配合保卫处/警方调解','及时沟通家长并安排临时调宿隔离','依规完成教育调解并归档时间线说明'] }
  ];

  function nowFull(){
    var d = new Date();
    var p = function(n){ return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth()+1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function getStus(){ return (typeof students !== 'undefined' && Array.isArray(students)) ? students : (window.students || []); }
  function getActs(){ return (typeof activities !== 'undefined' && Array.isArray(activities)) ? activities : (window.activities || []); }
  function getTasks(){ return (typeof tasks !== 'undefined' && Array.isArray(tasks)) ? tasks : (window.tasks || []); }
  function getTalks(){ return (typeof talks !== 'undefined' && Array.isArray(talks)) ? talks : (window.talks || []); }
  function getUnions(){ return (typeof unionEvents !== 'undefined' && Array.isArray(unionEvents)) ? unionEvents : (window.unionEvents || []); }
  function saveAll(){
    if(typeof saveState === 'function') saveState();
    if(typeof renderWB === 'function') renderWB();
  }

  /* ==========================================================================
   * B1. ACADEMIC TRANSCRIPT IMPORTER & EARLY-WARNING RADAR
   * ========================================================================*/
  function computeAcademicClient(){
    var th = window.academicThresholds || { yellowFailCount:2, redFailCount:3, redFailCredits:12 };
    var stuBySid = {}; getStus().forEach(function(s){ if(s && s.sid) stuBySid[String(s.sid).trim()] = s; });
    var grouped = {};
    (window.gradeRecords || []).forEach(function(g){
      if(!g) return;
      var sid = String(g.sid || '').trim();
      var stu = stuBySid[sid] || getStus().find(function(x){ return x && x.n === g.n; }) || null;
      var key = (stu && stu.sid) || sid || g.n;
      if(!key) return;
      if(!grouped[key]){
        grouped[key] = {
          sid:(stu&&stu.sid)||sid, n:(stu&&stu.n)||g.n||key, grade:(stu&&stu.grade)||'', cls:(stu&&stu.cls)||'',
          phone:(stu&&stu.phone)||'', parentPhone:(stu&&stu.parentPhone)||'', records:[]
        };
      }
      grouped[key].records.push(g);
    });
    var list = Object.keys(grouped).map(function(k){
      var it = grouped[k], bySem = {}, wGpa = 0, gCr = 0, fCnt = 0, fCr = 0, failed = [];
      it.records.forEach(function(r){
        var sem = r.semester || '本学期';
        if(!bySem[sem]) bySem[sem] = { sem:sem, failCount:0, wGpa:0, gCr:0 };
        var cr = Number(r.credit || 0);
        if(r.gpa !== null && r.gpa !== undefined && cr > 0){
          wGpa += Number(r.gpa) * cr; gCr += cr;
          bySem[sem].wGpa += Number(r.gpa) * cr; bySem[sem].gCr += cr;
        }
        if(r.passed === false){
          fCnt++; fCr += cr; bySem[sem].failCount++;
          failed.push({ semester:sem, course:r.course, credit:cr, scoreRaw:r.scoreRaw });
        }
      });
      var maxSemFail = Object.keys(bySem).reduce(function(m, s){ return Math.max(m, bySem[s].failCount); }, 0);
      var gpa = gCr > 0 ? Math.round((wGpa / gCr) * 100) / 100 : null;
      var level = 'green', label = '学业正常';
      if(maxSemFail >= th.redFailCount || fCr >= th.redFailCredits){ level = 'red'; label = '🔴 红色预警'; }
      else if(maxSemFail >= th.yellowFailCount || fCnt >= th.yellowFailCount){ level = 'yellow'; label = '🟡 黄色预警'; }
      else if(fCnt > 0){ level = 'watch'; label = '🟠 单科关注'; }
      return {
        sid:it.sid, n:it.n, grade:it.grade, cls:it.cls, phone:it.phone, parentPhone:it.parentPhone,
        totalCourses:it.records.length, overallGpa:gpa, totalFailCount:fCnt,
        totalFailCredits:Math.round(fCr*100)/100, level:level, levelLabel:label, failedCourses:failed
      };
    });
    var ord = { red:0, yellow:1, watch:2, green:3 };
    list.sort(function(a,b){ return ord[a.level] - ord[b.level] || b.totalFailCredits - a.totalFailCredits; });
    return {
      students: list,
      summary: {
        total: list.length,
        red: list.filter(function(x){ return x.level === 'red'; }).length,
        yellow: list.filter(function(x){ return x.level === 'yellow'; }).length,
        watch: list.filter(function(x){ return x.level === 'watch'; }).length,
        green: list.filter(function(x){ return x.level === 'green'; }).length
      }
    };
  }

  window.crmAcademicWarningHTML = function(){
    var res = computeAcademicClient();
    var th = window.academicThresholds || { yellowFailCount:2, redFailCount:3, redFailCredits:12 };
    var h =
      '<div class="v105-kpi-row">' +
        '<div class="v105-kpi red"><div class="kv">' + res.summary.red + '</div><div class="kl">🔴 红色学业预警</div></div>' +
        '<div class="v105-kpi amber"><div class="kv">' + res.summary.yellow + '</div><div class="kl">🟡 黄色学业预警</div></div>' +
        '<div class="v105-kpi brand"><div class="kv">' + res.summary.watch + '</div><div class="kl">🟠 单科不及格关注</div></div>' +
        '<div class="v105-kpi green"><div class="kv">' + res.summary.green + '</div><div class="kl">🟢 全部通过 (' + res.summary.total + '人已导入)</div></div>' +
      '</div>' +
      '<div class="toolrow" style="background:var(--bg);padding:9px 12px;border-radius:10px;border:1px solid var(--line)">' +
        '<button class="btn btn-pri btn-sm edit-only dt-only" onclick="importGradesFileAction()">📥 导入教务成绩单 (.xlsx / .csv)</button>' +
        '<button class="btn btn-soft btn-sm edit-only" onclick="openPasteGradesModal()">📋 粘贴教务成绩表</button>' +
        '<button class="btn btn-gho btn-sm edit-only" onclick="batchCreateWarningTalksAction()">💬 为红/黄警一键建谈心待办</button>' +
        '<button class="btn btn-green btn-sm dt-only" onclick="exportAcademicWarningXlsxAction()">📊 导出预警台账 (.xlsx)</button>' +
        (window.gradeRecords.length ? '<button class="btn btn-gho btn-sm edit-only" onclick="clearGradesAction()">清空成绩</button>' : '') +
        '<span style="margin-left:auto;font-size:11.5px;color:var(--ink2);display:inline-flex;gap:8px;align-items:center;flex-wrap:wrap">' +
          '黄警≥<input type="number" class="inp inp-sm" style="width:48px" value="' + th.yellowFailCount + '" onchange="academicThresholds.yellowFailCount=Math.max(1,Number(this.value)||2);saveAll()">门 ' +
          '红警≥<input type="number" class="inp inp-sm" style="width:48px" value="' + th.redFailCount + '" onchange="academicThresholds.redFailCount=Math.max(1,Number(this.value)||3);saveAll()">门或 ' +
          '累计挂科学分≥<input type="number" class="inp inp-sm" style="width:52px" value="' + th.redFailCredits + '" onchange="academicThresholds.redFailCredits=Math.max(1,Number(this.value)||12);saveAll()">' +
        '</span>' +
      '</div>';

    if(!res.students.length){
      h += '<div class="empty-hint">尚未导入成绩单。点击上方「📥 导入教务成绩单」选择教务系统导出的 Excel/CSV（含学号、姓名、课程、学分、成绩列），自动归并花名册并秒出红/黄预警雷达！</div>';
    } else {
      h += '<div class="v105-tbl-wrap"><table class="v105-tbl"><thead><tr><th>预警级别</th><th>班级</th><th>学号 / 姓名</th><th>加权GPA</th><th>挂科门数 / 学分</th><th>不及格课程明细</th><th>一键联动</th></tr></thead><tbody>' +
        res.students.map(function(s){
          var cls = s.level === 'red' ? 'red' : (s.level === 'yellow' ? 'amber' : (s.level === 'watch' ? 'blue' : 'green'));
          var fTxt = s.failedCourses.map(function(c){ return c.course + '(' + c.scoreRaw + ')'; }).join('、') || '全部通过';
          return '<tr>' +
            '<td><span class="v105-chip ' + cls + '">' + esc(s.levelLabel) + '</span></td>' +
            '<td>' + esc(s.cls || '-') + '</td>' +
            '<td><b>' + esc(s.n) + '</b><div style="font-size:11px;color:var(--ink3)">' + esc(s.sid) + '</div></td>' +
            '<td><b>' + (s.overallGpa === null ? '-' : s.overallGpa.toFixed(2)) + '</b></td>' +
            '<td><b style="color:' + (s.totalFailCount ? 'var(--red)' : 'var(--green)') + '">' + s.totalFailCount + ' 门</b> / ' + s.totalFailCredits + ' 学分</td>' +
            '<td style="max-width:260px;font-size:11.5px">' + esc(fTxt) + '</td>' +
            '<td style="white-space:nowrap">' +
              (s.totalFailCount ? '<button class="btn btn-soft btn-xs" onclick="copyParentWarnMsgAction(' + jsArg(s.sid) + ')">📱 复制家长沟通文案</button> ' : '') +
              (s.totalFailCount ? '<button class="btn btn-gho btn-xs" onclick="openWarnDocxForStudent(' + jsArg(s.sid) + ')">🧾 开告知书</button>' : '') +
            '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    return h;
  };

  window.importGradesFileAction = async function(){
    if(!window.wbDesktop || !window.wbDesktop.pickGradesFile) return;
    var r = await window.wbDesktop.pickGradesFile(typeof inferSemester === 'function' ? inferSemester(todayStr()) : '本学期');
    if(!r || r.canceled) return;
    if(!r.ok || !r.records || !r.records.length) return toast((r && r.error) || '未识别到有效成绩行，请确认表格包含「学号/姓名、课程、成绩」列');
    window.gradeRecords = window.gradeRecords.concat(r.records);
    saveAll();
    toast('📊 成功导入 ' + r.records.length + ' 条课程成绩记录，学业预警雷达已更新！');
  };

  window.openPasteGradesModal = function(){
    var body = '<div style="font-size:12px;color:var(--ink2);margin-bottom:6px">直接从教务 Excel 框选复制粘贴（首行含列名：学号、姓名、学期、课程、学分、成绩）：</div>' +
      '<textarea class="txta" id="v105GradePaste" rows="8" placeholder="学号\t姓名\t学期\t课程\t学分\t成绩\n202401001\t林星河\t2026秋\t高等数学\t5\t52\n202401001\t林星河\t2026秋\t大学物理\t4\t48"></textarea>';
    openModal('📋 粘贴教务成绩表', body,
      '<button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="savePastedGradesAction()">解析并导入</button>');
  };
  window.savePastedGradesAction = function(){
    var txt = (document.getElementById('v105GradePaste').value || '').trim();
    if(!txt) return toast('请先粘贴成绩内容');
    var lines = txt.split(/\r?\n/).filter(function(l){ return l.trim(); });
    var delim = lines[0].indexOf('\t') >= 0 ? '\t' : ',';
    var rows = lines.map(function(l){ return l.split(delim).map(function(c){ return c.replace(/^"|"$/g,'').trim(); }); });
    var hd = rows[0];
    var fCol = function(re){ return hd.findIndex(function(h){ return re.test(h); }); };
    var cSid = fCol(/学号|sid/i), cName = fCol(/姓名|name/i), cSem = fCol(/学期/i), cCourse = fCol(/课程|科目/i), cCred = fCol(/学分/i), cScore = fCol(/成绩|分数|总评/i);
    if(cSid < 0 && cName < 0) return toast('未识别到「学号」或「姓名」列标题');
    var added = 0;
    for(var i=1;i<rows.length;i++){
      var r = rows[i]; if(!r.length) continue;
      var raw = cScore >= 0 ? r[cScore] : '';
      var num = Number(raw);
      var passed = Number.isFinite(num) ? num >= 60 : !/不及格|不合格|缺考|挂科|F/i.test(raw);
      var gpa = Number.isFinite(num) ? (num < 60 ? 0 : Math.round(Math.max(1, Math.min(4, (num - 50)/10))*100)/100) : null;
      window.gradeRecords.push({
        id: 'gr_' + Date.now().toString(36) + '_' + i,
        sid: cSid >= 0 ? r[cSid] : '', n: cName >= 0 ? r[cName] : '',
        semester: (cSem >= 0 && r[cSem]) ? r[cSem] : '本学期',
        course: (cCourse >= 0 && r[cCourse]) ? r[cCourse] : '课程',
        credit: cCred >= 0 ? (Number(r[cCred]) || 2) : 2,
        scoreRaw: raw, score: Number.isFinite(num) ? num : null, passed: passed, gpa: gpa
      });
      added++;
    }
    closeModal(); saveAll();
    toast('📊 已解析导入 ' + added + ' 条成绩记录');
  };

  window.copyParentWarnMsgAction = function(sid){
    var res = computeAcademicClient();
    var s = res.students.find(function(x){ return x.sid === sid; }); if(!s) return;
    var courses = s.failedCourses.map(function(c){ return '《' + c.course + '》(' + c.credit + '学分，成绩：' + c.scoreRaw + ')'; }).join('、');
    var msg = '尊敬的' + s.n + '同学家长，您好！我是学院' + (s.cls || '') + '辅导员' + ((state.profile && state.profile.name) || '老师') + '。本阶段成绩核查显示，' + s.n + '同学有 ' + s.totalFailCount + ' 门课程（共 ' + s.totalFailCredits + ' 学分）未通过：' + courses + '。学院已安排一对一学业帮扶与谈心，请家长近期共同关心督促其认真备考补考/重修，方便时欢迎随时电话沟通！';
    copyText(msg, '📱 已复制规范家长学业预警沟通文案');
  };

  window.batchCreateWarningTalksAction = function(){
    var res = computeAcademicClient();
    var warns = res.students.filter(function(s){ return s.level === 'red' || s.level === 'yellow'; });
    if(!warns.length) return toast('当前暂无红/黄色学业预警学生');
    var cnt = 0;
    warns.forEach(function(s){
      var title = '学业预警约谈：' + s.n + '（' + s.totalFailCount + '门不及格/' + s.totalFailCredits + '学分）';
      if(!getTasks().some(function(t){ return t.t === title && t.status !== 'done'; })){
        getTasks().unshift({ id:'t_'+Date.now().toString(36)+'_'+cnt, t:title, date:todayStr(), status:'todo', mainCat:'班级', subCat:'学风建设', prio:s.level==='red'?'高':'中' });
        cnt++;
      }
    });
    saveAll();
    toast('💬 已为 ' + cnt + ' 名预警学生批量生成学业约谈待办');
  };

  window.openWarnDocxForStudent = function(sid){
    var res = computeAcademicClient();
    var s = res.students.find(function(x){ return x.sid === sid; });
    window._v105PrefillMailMerge = {
      templateId: 'tpl_academic_warn',
      sids: [sid],
      reason: s ? ('累计 ' + s.totalFailCount + ' 门课程（' + s.totalFailCredits + '学分）未通过：' + s.failedCourses.map(function(c){return c.course;}).join('、')) : ''
    };
    state.toolkitView = '证明/聘书套打';
    setWbTab('toolkit');
  };

  window.exportAcademicWarningXlsxAction = async function(){
    if(!window.wbDesktop || !window.wbDesktop.exportAcademicWarningXlsx) return;
    var r = await window.wbDesktop.exportAcademicWarningXlsx(window.gradeRecords, getStus(), window.academicThresholds);
    if(r && r.ok) toast('📊 已导出学业预警汇总台账：' + r.path);
  };
  window.clearGradesAction = async function(){
    var ok = await (typeof wbConfirm === 'function' ? wbConfirm('确认清空已导入的成绩单记录吗？') : Promise.resolve(true));
    if(!ok) return;
    window.gradeRecords = []; saveAll(); toast('已清空成绩记录');
  };

  /* ==========================================================================
   * B2. SCHOLARSHIP & COMPREHENSIVE EVALUATION WORKBENCH
   * ========================================================================*/
  function computeAwardLocal(proj){
    var w = proj.weights || { academic:70, moral:15, extra:15 };
    var wSum = (Number(w.academic||0) + Number(w.moral||0) + Number(w.extra||0)) || 100;
    var quota = Math.max(0, Number(proj.quota || 0));
    var vetoOnFail = proj.vetoOnFail !== false;
    var ac = computeAcademicClient();
    var failMap = {}; ac.students.forEach(function(s){ if(s.totalFailCount > 0) failMap[s.sid] = s.totalFailCount; });
    var exIds = Array.isArray(proj.exclusiveProjectIds) ? proj.exclusiveProjectIds : [];
    var exMap = {};
    (window.awardProjects || []).forEach(function(op){
      if(!op || op.id === proj.id || exIds.indexOf(op.id) < 0) return;
      (op.candidates || []).forEach(function(c){ if(c && c.sid && c.selected) exMap[c.sid] = op.title; });
    });

    var rows = (proj.candidates || []).map(function(c){
      var acS = Number(c.academic||0), moS = Number(c.moral||0), exS = Number(c.extra||0);
      var tot = Math.round(((acS*Number(w.academic||0) + moS*Number(w.moral||0) + exS*Number(w.extra||0)) / wSum) * 100) / 100;
      var alerts = [], blocked = false;
      var fCnt = c.hasFail ? 1 : (failMap[c.sid] || 0);
      if(vetoOnFail && fCnt > 0){ alerts.push('挂科(' + fCnt + '门)一票否决'); blocked = true; }
      if(c.hasDiscipline){ alerts.push('违纪处分一票否决'); blocked = true; }
      if(exMap[c.sid]){ alerts.push('与「' + exMap[c.sid] + '」互斥'); blocked = true; }
      return Object.assign({}, c, { academic:acS, moral:moS, extra:exS, totalScore:tot, blocked:blocked, alerts:alerts });
    });
    rows.sort(function(a,b){ return Number(a.blocked)-Number(b.blocked) || b.totalScore - a.totalScore || b.academic - a.academic; });
    var rk = 0;
    rows.forEach(function(r){
      if(r.blocked){ r.rank = 0; r.resultStatus = '红线拦截'; r.selected = false; }
      else {
        rk++; r.rank = rk;
        if(quota > 0 && rk <= quota){ r.resultStatus = '拟推荐入选'; r.selected = true; }
        else if(quota > 0 && rk <= quota + 3){ r.resultStatus = '候补递补'; r.selected = false; }
        else { r.resultStatus = '未入围'; r.selected = false; }
      }
    });
    // Sync selection back so mutual exclusion works live
    var selMap = {}; rows.forEach(function(r){ selMap[r.sid] = r.selected; });
    (proj.candidates || []).forEach(function(c){ c.selected = !!selMap[c.sid]; });
    return rows;
  }

  window.crmAwardEvalHTML = function(){
    var projs = window.awardProjects || [];
    if(!_ui.activeAwardId && projs.length) _ui.activeAwardId = projs[0].id;
    var cur = projs.find(function(p){ return p.id === _ui.activeAwardId; }) || null;

    var h = '<div class="toolrow" style="justify-content:space-between">' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
        '<select class="sel sel-sm" onchange="selectAwardProjAction(this.value)">' +
          (projs.length ? projs.map(function(p){ return '<option value="' + esc(p.id) + '" ' + (cur && cur.id === p.id ? 'selected' : '') + '>' + esc(p.title) + '（名额 ' + (p.quota || 0) + '）</option>'; }).join('') : '<option value="">-- 暂无评奖/综测项目 --</option>') +
        '</select>' +
        '<button class="btn btn-pri btn-sm edit-only" onclick="openNewAwardProjModal()">+ 新建奖助/综测项目</button>' +
      '</div>' +
      (cur ? '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button class="btn btn-soft btn-xs edit-only" onclick="importAllStudentsToAwardAction(\'' + cur.id + '\')">👥 从花名册导入参评人</button>' +
        '<button class="btn btn-gho btn-xs dt-only" onclick="exportAwardAction(\'' + cur.id + '\',\'internal_xlsx\')">📊 导内部完整版 (.xlsx)</button>' +
        '<button class="btn btn-green btn-xs dt-only" onclick="exportAwardAction(\'' + cur.id + '\',\'public_xlsx\')">🛡 导脱敏公示表 (.xlsx)</button>' +
        '<button class="btn btn-purple btn-xs dt-only" onclick="exportAwardAction(\'' + cur.id + '\',\'public_docx\')">📄 导脱敏公示红头文件 (.docx)</button>' +
      '</div>' : '') +
    '</div>';

    if(!cur){
      return h + '<div class="empty-hint">暂无奖助评优/综测项目。新建后支持自定义「智育/德育/文体科创」加权公式、联动学业预警自动挂科一票否决、同学年国奖/励志互斥校验，以及一键导出合规脱敏公示表！</div>';
    }
    var ranked = computeAwardLocal(cur);
    var w = cur.weights || { academic:70, moral:15, extra:15 };
    h +=
      '<div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;padding:9px 12px;background:var(--bg);border-radius:10px;border:1px solid var(--line);margin-bottom:10px;font-size:12px">' +
        '<span>权重：智育 <input type="number" class="inp inp-sm" style="width:52px" value="' + w.academic + '" onchange="updateAwardWeightAction(\'' + cur.id + '\',\'academic\',this.value)">%</span>' +
        '<span>德育 <input type="number" class="inp inp-sm" style="width:52px" value="' + w.moral + '" onchange="updateAwardWeightAction(\'' + cur.id + '\',\'moral\',this.value)">%</span>' +
        '<span>文体科创 <input type="number" class="inp inp-sm" style="width:52px" value="' + w.extra + '" onchange="updateAwardWeightAction(\'' + cur.id + '\',\'extra\',this.value)">%</span>' +
        '<span>名额线 <input type="number" class="inp inp-sm" style="width:52px" value="' + (cur.quota || 0) + '" onchange="updateAwardQuotaAction(\'' + cur.id + '\',this.value)"> 人</span>' +
        '<label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" ' + (cur.vetoOnFail !== false ? 'checked' : '') + ' onchange="toggleAwardVetoAction(\'' + cur.id + '\',this.checked)"> 挂科一票否决</label>' +
      '</div>';

    if(!ranked.length){
      h += '<div class="empty-hint">点击右上角「👥 从花名册导入参评人」即可开始录入各维分数与自动排名。</div>';
    } else {
      h += '<div class="v105-tbl-wrap"><table class="v105-tbl"><thead><tr><th>名次</th><th>结论</th><th>班级 / 学生</th><th>智育分</th><th>德育分</th><th>文体科创</th><th>加权总分</th><th>红线/互斥核查</th></tr></thead><tbody>' +
        ranked.map(function(r){
          var stCls = r.selected ? 'green' : (r.blocked ? 'red' : (r.resultStatus === '候补递补' ? 'amber' : 'gray'));
          return '<tr>' +
            '<td><b>' + (r.rank ? '#' + r.rank : '-') + '</b></td>' +
            '<td><span class="v105-chip ' + stCls + '">' + esc(r.resultStatus) + '</span></td>' +
            '<td><b>' + esc(r.n) + '</b><div style="font-size:11px;color:var(--ink3)">' + esc(r.cls) + ' · ' + esc(r.sid) + '</div></td>' +
            '<td><input type="number" step="0.1" class="inp inp-sm" style="width:68px" value="' + r.academic + '" onchange="updateAwardCandScore(\'' + cur.id + '\',' + jsArg(r.sid) + ',\'academic\',this.value)"></td>' +
            '<td><input type="number" step="0.1" class="inp inp-sm" style="width:68px" value="' + r.moral + '" onchange="updateAwardCandScore(\'' + cur.id + '\',' + jsArg(r.sid) + ',\'moral\',this.value)"></td>' +
            '<td><input type="number" step="0.1" class="inp inp-sm" style="width:68px" value="' + r.extra + '" onchange="updateAwardCandScore(\'' + cur.id + '\',' + jsArg(r.sid) + ',\'extra\',this.value)"></td>' +
            '<td><b style="color:var(--brand);font-size:14px">' + r.totalScore.toFixed(2) + '</b></td>' +
            '<td style="font-size:11.5px;color:' + (r.blocked ? 'var(--red)' : 'var(--ink3)') + '">' + (r.alerts.length ? esc(r.alerts.join('；')) : '<label style="cursor:pointer"><input type="checkbox" ' + (r.hasDiscipline ? 'checked' : '') + ' onchange="toggleAwardDisc(\'' + cur.id + '\',' + jsArg(r.sid) + ',this.checked)"> 标违纪</label>') + '</td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>';
    }
    return h;
  };

  window.selectAwardProjAction = function(id){ _ui.activeAwardId = id; renderWB(); };
  window.openNewAwardProjModal = function(){
    var otherChecks = (window.awardProjects || []).map(function(p){
      return '<label style="display:inline-flex;align-items:center;gap:4px;margin-right:10px;font-size:12px"><input type="checkbox" class="v105ExChk" value="' + esc(p.id) + '"> ' + esc(p.title) + '</label>';
    }).join('');
    var body = '<div class="fgrid">' +
      '<div class="fitem full"><label>评奖 / 综测项目名称 *</label><input class="inp" id="v105AwTitle" placeholder="例如：2026学年国家励志奖学金评审"></div>' +
      '<div class="fitem"><label>拟推荐名额上限</label><input class="inp" type="number" id="v105AwQuota" value="5"></div>' +
      '<div class="fitem"><label>智育 / 德育 / 文体权重</label><div style="display:flex;gap:6px"><input class="inp" type="number" id="v105AwW1" value="70"><input class="inp" type="number" id="v105AwW2" value="15"><input class="inp" type="number" id="v105AwW3" value="15"></div></div>' +
      (otherChecks ? '<div class="fitem full"><label>不可兼得互斥奖项（如国奖与励志互斥）</label><div>' + otherChecks + '</div></div>' : '') +
    '</div>';
    openModal('🏆 新建奖助评优 / 综测算分项目', body,
      '<button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="saveNewAwardProjAction()">创建</button>');
  };
  window.saveNewAwardProjAction = function(){
    var title = (document.getElementById('v105AwTitle').value || '').trim();
    if(!title) return toast('请填写项目名称');
    var exIds = []; document.querySelectorAll('.v105ExChk:checked').forEach(function(el){ exIds.push(el.value); });
    var proj = {
      id: 'aw_' + Date.now().toString(36), title: title,
      quota: Math.max(1, Number(document.getElementById('v105AwQuota').value || 5)),
      weights: { academic:Number(document.getElementById('v105AwW1').value||70), moral:Number(document.getElementById('v105AwW2').value||15), extra:Number(document.getElementById('v105AwW3').value||15) },
      vetoOnFail: true, exclusiveProjectIds: exIds, candidates: [], createdAt: todayStr()
    };
    window.awardProjects.unshift(proj);
    _ui.activeAwardId = proj.id;
    closeModal(); saveAll(); toast('🏆 已创建评奖/综测项目');
  };
  window.importAllStudentsToAwardAction = function(projId){
    var proj = (window.awardProjects || []).find(function(p){ return p.id === projId; }); if(!proj) return;
    var active = getStus().filter(function(s){ return s && (!s.enrollStatus || s.enrollStatus === '在籍'); });
    var ac = computeAcademicClient();
    var gpaMap = {}; ac.students.forEach(function(s){ if(s.overallGpa !== null) gpaMap[s.sid] = Math.round((s.overallGpa * 10 + 50) * 100) / 100; });
    var added = 0;
    active.forEach(function(s){
      if(proj.candidates.some(function(c){ return c.sid === s.sid; })) return;
      proj.candidates.push({ sid:s.sid, n:s.n, cls:s.cls, grade:s.grade, academic:gpaMap[s.sid] || 85, moral:88, extra:80, hasFail:false, hasDiscipline:false, selected:false });
      added++;
    });
    saveAll(); toast('已从花名册导入 ' + added + ' 名在籍学生（已自动带入成绩单折算智育分）');
  };
  window.updateAwardWeightAction = function(id, k, v){ var p = (window.awardProjects||[]).find(function(x){return x.id===id;}); if(p){ p.weights[k]=Number(v||0); saveAll(); } };
  window.updateAwardQuotaAction = function(id, v){ var p = (window.awardProjects||[]).find(function(x){return x.id===id;}); if(p){ p.quota=Math.max(0,Number(v||0)); saveAll(); } };
  window.toggleAwardVetoAction = function(id, v){ var p = (window.awardProjects||[]).find(function(x){return x.id===id;}); if(p){ p.vetoOnFail=!!v; saveAll(); } };
  window.updateAwardCandScore = function(id, sid, k, v){ var p = (window.awardProjects||[]).find(function(x){return x.id===id;}); if(!p) return; var c = p.candidates.find(function(x){return x.sid===sid;}); if(c){ c[k]=Number(v||0); saveAll(); } };
  window.toggleAwardDisc = function(id, sid, v){ var p = (window.awardProjects||[]).find(function(x){return x.id===id;}); if(!p) return; var c = p.candidates.find(function(x){return x.sid===sid;}); if(c){ c.hasDiscipline=!!v; saveAll(); } };
  window.exportAwardAction = async function(projId, mode){
    var p = (window.awardProjects || []).find(function(x){ return x.id === projId; }); if(!p) return;
    if(!window.wbDesktop || !window.wbDesktop.exportAwardFiles) return toast('请在桌面端导出');
    var r = await window.wbDesktop.exportAwardFiles(p, window.awardProjects, computeAcademicClient(), mode, { maskName:true, maskSid:true });
    if(r && r.ok) toast('✅ 导出成功：' + r.path);
  };

  /* ==========================================================================
   * B3. ZERO-DEPENDENCY WORD (.docx) TEMPLATE BATCH MAIL-MERGE (Toolkit tab)
   * ========================================================================*/
  window.toolkitDocMergeHTML = function(){
    if(window._v105PrefillMailMerge){
      var pf = window._v105PrefillMailMerge;
      if(pf.templateId) _ui.selTplId = pf.templateId;
      if(Array.isArray(pf.sids)){
        _ui.selDocSids = {};
        pf.sids.forEach(function(s){ _ui.selDocSids[s] = true; });
      }
      window._v105LastMailExtra = pf;
      window._v105PrefillMailMerge = null;
    }
    var tpls = _ui.docTemplates || { builtins: FALLBACK_DOC_TEMPLATES, customs: [] };
    var allTpls = (tpls.builtins || []).concat(tpls.customs || []);
    var selCount = Object.keys(_ui.selDocSids).filter(function(k){ return _ui.selDocSids[k]; }).length;
    var lastEx = window._v105LastMailExtra || {};

    var h =
      '<div class="note-bar" style="margin-top:0;margin-bottom:12px"><b>🧾 Word 批量套打引擎（纯本地零依赖）：</b>支持直接选用 8 套高校高频公文/证明/聘书模板，或上传您本校的任意 <code>.docx</code> 模板（在 Word 中写 <code>{{姓名}}</code>、<code>{{学号}}</code>、<code>{{班级}}</code>、<code>{{职务}}</code>、<code>{{今日中文日期}}</code> 等占位符，100% 保留原版式与表格，1 秒批量生成 50 份并打包 ZIP）！</div>' +
      '<div class="fgrid" style="background:var(--card);padding:14px;border-radius:12px;border:1px solid var(--line);margin-bottom:12px">' +
        '<div class="fitem"><label>1. 选择模板（内置 8 套 + 本校自定义）</label><select class="sel" id="v105TplSel" onchange="selectDocTplAction(this.value)">' +
          allTpls.map(function(t){ return '<option value="' + esc(t.id) + '" ' + (_ui.selTplId === t.id ? 'selected' : '') + '>' + (t.custom ? '📄 [自定义] ' : '🏛 [' + esc(t.category || '内置') + '] ') + esc(t.name) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="fitem"><label>或上传本校 Word 模板 (.docx)</label><button class="btn btn-soft btn-sm dt-only" style="width:100%" onclick="uploadCustomDocxTplAction()">📤 上传自定义 .docx 模板</button></div>' +
        '<div class="fitem"><label>学院名称 ({{学院名称}})</label><input class="inp" id="v105DocCollege" value="计算机与信息学院"></div>' +
        '<div class="fitem"><label>签发人 / 辅导员 ({{签发人}})</label><input class="inp" id="v105DocIssuer" value="' + esc((state.profile && state.profile.name) || '辅导员老师') + '"></div>' +
        '<div class="fitem"><label>活动名称 ({{活动名称}})</label><input class="inp" id="v105DocAct" value="' + esc(lastEx.activityTitle || '学院专项活动') + '"></div>' +
        '<div class="fitem"><label>职务 / 获奖等级 / 志愿时长</label><div style="display:flex;gap:6px"><input class="inp" id="v105DocRole" placeholder="职务" value="学生骨干"><input class="inp" id="v105DocAward" placeholder="获奖等级" value="一等奖"><input class="inp" style="width:72px" id="v105DocHours" value="4" title="志愿时长"></div></div>' +
        '<div class="fitem full"><label>办理事由 / 预警说明 ({{事由}})</label><input class="inp" id="v105DocReason" value="' + esc(lastEx.reason || '校内业务办理与资格审核') + '"></div>' +
      '</div>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px">' +
        '<b>2. 勾选目标学生（已选 ' + selCount + ' / ' + getStus().length + ' 人）</b>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button class="btn btn-gho btn-xs" onclick="toggleAllDocStudentsAction(true)">全选在籍</button>' +
          '<button class="btn btn-gho btn-xs" onclick="toggleAllDocStudentsAction(false)">清空选择</button>' +
          '<button class="btn btn-pri btn-sm dt-only" onclick="runBatchDocxGenerateAction()">⚡ 一键批量套打生成 Word (' + (selCount || 1) + '份)</button>' +
        '</div>' +
      '</div>' +
      '<div class="v105-tbl-wrap" style="max-height:280px;overflow:auto"><table class="v105-tbl"><thead><tr><th style="width:36px">选</th><th>班级</th><th>学号</th><th>姓名</th><th>职务/标签</th></tr></thead><tbody>' +
        (getStus().length ? getStus().map(function(s){
          var ck = !!_ui.selDocSids[s.sid];
          return '<tr><td><input type="checkbox" ' + (ck ? 'checked' : '') + ' onchange="toggleOneDocStudentAction(' + jsArg(s.sid) + ',this.checked)"></td><td>' + esc(s.cls) + '</td><td>' + esc(s.sid) + '</td><td><b>' + esc(s.n) + '</b></td><td>' + esc(s.type || '-') + '</td></tr>';
        }).join('') : '<tr><td colspan="5" style="text-align:center;color:var(--ink3)">花名册为空，点击上方可直接按示例学生预览生成 1 份模板</td></tr>') +
      '</tbody></table></div>';
    return h;
  };

  window.selectDocTplAction = function(id){ _ui.selTplId = id; renderWB(); };
  window.toggleOneDocStudentAction = function(sid, v){ _ui.selDocSids[sid] = !!v; renderWB(); };
  window.toggleAllDocStudentsAction = function(all){
    _ui.selDocSids = {};
    if(all) getStus().filter(function(s){ return !s.enrollStatus || s.enrollStatus === '在籍'; }).forEach(function(s){ _ui.selDocSids[s.sid] = true; });
    renderWB();
  };
  window.uploadCustomDocxTplAction = async function(){
    if(!window.wbDesktop || !window.wbDesktop.uploadCustomDocxTemplate) return;
    var r = await window.wbDesktop.uploadCustomDocxTemplate();
    if(!r || r.canceled) return;
    if(!r.ok) return toast(r.error || '导入模板失败');
    _ui.selTplId = r.id;
    if(window.wbDesktop.getDocTemplates) _ui.docTemplates = await window.wbDesktop.getDocTemplates();
    renderWB();
    toast('📄 已导入自定义 Word 模板：' + r.name);
  };
  window.runBatchDocxGenerateAction = async function(){
    if(!window.wbDesktop || !window.wbDesktop.batchGenerateDocx) return toast('请在桌面端执行 Word 批量套打');
    var picked = getStus().filter(function(s){ return !!_ui.selDocSids[s.sid]; });
    var extra = {
      collegeName: (document.getElementById('v105DocCollege') || {}).value || '',
      issuer: (document.getElementById('v105DocIssuer') || {}).value || '',
      activityTitle: (document.getElementById('v105DocAct') || {}).value || '',
      role: (document.getElementById('v105DocRole') || {}).value || '',
      awardLevel: (document.getElementById('v105DocAward') || {}).value || '',
      volunteerHours: (document.getElementById('v105DocHours') || {}).value || '4',
      reason: (document.getElementById('v105DocReason') || {}).value || ''
    };
    var r = await window.wbDesktop.batchGenerateDocx({ templateId: _ui.selTplId, students: picked, extra: extra });
    if(r && r.ok) toast('🎉 批量套打成功！已生成 ' + r.count + ' 份规范 Word 文档');
    else if(r && !r.canceled) toast('套打失败：' + (r.error || ''));
  };

  /* ==========================================================================
   * B4. DORMITORY INSPECTION PHOTO & COVERAGE LEDGER (CRM tab)
   * ========================================================================*/
  function calcDormCoverageClient(){
    var rooms = {};
    getStus().forEach(function(s){
      if(!s || (s.enrollStatus && s.enrollStatus !== '在籍')) return;
      var k = [s.dormBuilding, s.dormRoom].filter(Boolean).join('-') || String(s.dorm || '').replace(/-\d+号床$/, '');
      if(k) rooms[k] = true;
    });
    var visited = {}, issues = 0;
    (window.dormInspections || []).forEach(function(r){
      if(r.roomKey) visited[r.roomKey] = true;
      if(Array.isArray(r.hazards) && r.hazards.some(function(h){ return h && h !== '无隐患'; })) issues++;
    });
    var tot = Math.max(Object.keys(rooms).length, Object.keys(visited).length);
    var vCnt = Object.keys(visited).length;
    return { totalRooms: tot, visitedRooms: vCnt, pct: tot ? Math.round(vCnt * 1000 / tot) / 10 : 0, issueCount: issues, roomKeys: Object.keys(rooms).sort() };
  }

  window.crmDormInspectHTML = function(){
    var cov = calcDormCoverageClient();
    var list = window.dormInspections || [];
    var h =
      '<div class="v105-kpi-row">' +
        '<div class="v105-kpi brand"><div class="kv">' + cov.visitedRooms + ' / ' + cov.totalRooms + '</div><div class="kl">已走访覆盖寝室</div></div>' +
        '<div class="v105-kpi green"><div class="kv">' + cov.pct + '%</div><div class="kl">宿舍走访覆盖率</div></div>' +
        '<div class="v105-kpi ' + (cov.issueCount ? 'red' : 'green') + '"><div class="kv">' + cov.issueCount + '</div><div class="kl">发现安全/卫生隐患寝室</div></div>' +
      '</div>' +
      '<div class="toolrow">' +
        '<button class="btn btn-pri btn-sm edit-only" onclick="openAddDormInspectModal()">🌙 登记一间查寝走访（可附现场照）</button>' +
        '<button class="btn btn-green btn-sm dt-only" onclick="exportDormLedgerAction(\'xlsx\')">📊 导迎检台账 (.xlsx)</button>' +
        '<button class="btn btn-purple btn-sm dt-only" onclick="exportDormLedgerAction(\'docx\')">📄 导含现场照走访报告 (.docx)</button>' +
      '</div>';

    if(!list.length){
      h += '<div class="empty-hint">暂无查寝走访记录。点击「🌙 登记一间查寝走访」（电脑或手机远程端均可操作），记录卫生评级、安全隐患、缺寝学生与现场照片，月底一键生成带照片的迎检 Word 台账！</div>';
    } else {
      h += '<div class="v105-dorm-grid">' + list.slice().reverse().map(function(r){
        var hasIss = Array.isArray(r.hazards) && r.hazards.some(function(x){ return x && x !== '无隐患'; });
        var imgSrc = r.photoDataUrl || (r.photoRelPath && _ui.dormPhotoCache[r.photoRelPath]) || '';
        if(r.photoRelPath && !imgSrc && window.wbDesktop && window.wbDesktop.readDormPhoto){
          window.wbDesktop.readDormPhoto(r.photoRelPath).then(function(res){
            if(res && res.ok && res.dataUrl){ _ui.dormPhotoCache[r.photoRelPath] = res.dataUrl; renderWB(); }
          });
        }
        return '<div class="v105-dorm-card">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">' +
            '<b>🏠 ' + esc(r.roomKey) + '</b>' +
            '<span class="v105-chip ' + (hasIss ? 'red' : 'green') + '">卫生：' + esc(r.hygiene || '良') + '</span>' +
          '</div>' +
          '<div style="font-size:11.5px;color:var(--ink3);margin:4px 0">' + esc(r.date) + ' · ' + esc(r.batchName || '常规查寝') + '</div>' +
          '<div style="font-size:12px;margin:4px 0">安全：' + (hasIss ? '<span style="color:var(--red);font-weight:700">' + esc(r.hazards.join('、')) + '</span>' : '<span style="color:var(--green)">✓ 无隐患</span>') + '</div>' +
          '<div style="font-size:12px;color:var(--ink2)">考勤：' + (r.absentNames && r.absentNames.length ? '<span style="color:var(--red)">缺寝：' + esc(r.absentNames.join('、')) + '</span>' : '全员在寝') + '</div>' +
          (r.note ? '<div style="font-size:12px;color:var(--ink2);margin-top:4px">' + esc(r.note) + '</div>' : '') +
          (imgSrc ? '<img class="v105-dorm-thumb" src="' + imgSrc + '" alt="查寝现场照">' : '') +
          '<div style="text-align:right;margin-top:6px"><button class="op-btn del edit-only" onclick="delDormInspectAction(\'' + r.id + '\')">删除</button></div>' +
        '</div>';
      }).join('') + '</div>';
    }
    return h;
  };

  window._v105PendingDormPhoto = '';
  window.openAddDormInspectModal = function(){
    window._v105PendingDormPhoto = '';
    var cov = calcDormCoverageClient();
    var body = '<div class="fgrid">' +
      '<div class="fitem"><label>查寝批次名称</label><input class="inp" id="v105DmBatch" value="' + todayStr().slice(0,7) + ' 月宿舍安全查寝"></div>' +
      '<div class="fitem"><label>宿舍楼-房间号 *</label><input class="inp" id="v105DmRoom" list="v105RoomList" placeholder="例如：梧桐2栋-305"><datalist id="v105RoomList">' + cov.roomKeys.map(function(k){ return '<option value="' + esc(k) + '">'; }).join('') + '</datalist></div>' +
      '<div class="fitem"><label>卫生评级</label><select class="sel" id="v105DmHyg"><option>优</option><option selected>良</option><option>中</option><option>需整改</option></select></div>' +
      '<div class="fitem"><label>走访日期</label><input type="date" class="inp" id="v105DmDate" value="' + todayStr() + '"></div>' +
      '<div class="fitem full"><label>安全隐患勾选（多选）</label><div style="display:flex;gap:10px;flex-wrap:wrap;font-size:12.5px">' +
        ['无隐患','违规大功率电器','插线板落地/床头隐患','卫生脏乱','晚归/夜不归宿','消防通道堆物'].map(function(h){
          return '<label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" class="v105DmHz" value="' + h + '" ' + (h === '无隐患' ? 'checked' : '') + '> ' + h + '</label>';
        }).join('') +
      '</div></div>' +
      '<div class="fitem full"><label>缺寝/晚归学生姓名（逗号分隔，无则留空）</label><input class="inp" id="v105DmAbs" placeholder="例如：张三、李四"></div>' +
      '<div class="fitem full"><label>整改说明 / 谈话备注</label><input class="inp" id="v105DmNote" placeholder="例如：已现场提醒人走断电，整体整洁"></div>' +
      '<div class="fitem full"><label>现场走访照片（选填，自动压缩归档）</label><input type="file" accept="image/*" onchange="onPickDormPhotoFile(this)"></div>' +
    '</div>';
    openModal('🌙 登记宿舍查寝走访', body,
      '<button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="saveDormInspectAction()">保存记录</button>');
  };
  window.onPickDormPhotoFile = function(input){
    var f = input && input.files && input.files[0]; if(!f) return;
    var rd = new FileReader();
    rd.onload = function(){
      var img = new Image();
      img.onload = function(){
        var maxW = 1080, scale = Math.min(1, maxW / img.width);
        var cv = document.createElement('canvas'); cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        window._v105PendingDormPhoto = cv.toDataURL('image/jpeg', 0.8);
        toast('📷 查寝现场照已压缩就绪');
      };
      img.src = rd.result;
    };
    rd.readAsDataURL(f);
  };
  window.saveDormInspectAction = async function(){
    var room = (document.getElementById('v105DmRoom').value || '').trim();
    if(!room) return toast('请填写宿舍楼-房间号');
    var hazards = []; document.querySelectorAll('.v105DmHz:checked').forEach(function(el){ hazards.push(el.value); });
    if(hazards.length > 1) hazards = hazards.filter(function(h){ return h !== '无隐患'; });
    var abs = (document.getElementById('v105DmAbs').value || '').split(/[,，、\s]+/).map(function(x){return x.trim();}).filter(Boolean);
    var rec = {
      id: 'dm_' + Date.now().toString(36),
      batchName: (document.getElementById('v105DmBatch').value || '常规查寝').trim(),
      roomKey: room,
      hygiene: document.getElementById('v105DmHyg').value,
      date: document.getElementById('v105DmDate').value || todayStr(),
      hazards: hazards.length ? hazards : ['无隐患'],
      absentNames: abs,
      note: (document.getElementById('v105DmNote').value || '').trim(),
      inspector: (state.profile && state.profile.name) || '辅导员',
      photoRelPath: ''
    };
    if(window._v105PendingDormPhoto){
      if(window.wbDesktop && window.wbDesktop.saveDormPhoto){
        var sv = await window.wbDesktop.saveDormPhoto(window._v105PendingDormPhoto, room + '.jpg');
        if(sv && sv.ok){ rec.photoRelPath = sv.relPath; _ui.dormPhotoCache[sv.relPath] = window._v105PendingDormPhoto; }
      } else {
        rec.photoDataUrl = window._v105PendingDormPhoto;
      }
    }
    window.dormInspections.push(rec);
    closeModal(); saveAll(); toast('🌙 已保存宿舍走访记录：' + room);
  };
  window.delDormInspectAction = function(id){
    window.dormInspections = (window.dormInspections || []).filter(function(x){ return x.id !== id; });
    saveAll();
  };
  window.exportDormLedgerAction = async function(fmt){
    if(!window.wbDesktop || !window.wbDesktop.exportDormLedger) return toast('请在桌面端导出');
    var r = await window.wbDesktop.exportDormLedger(window.dormInspections, getStus(), fmt, '辅导员深入宿舍走访迎检台账');
    if(r && r.ok) toast('✅ 已导出查寝迎检台账：' + r.path);
  };

  /* ==========================================================================
   * B5. CAMPUS EMERGENCY SOP & REAL-TIME TIMELINE BOARD (Dedicated 'emergency' board)
   * ========================================================================*/
  window.emergencyBoardHTML = function(){
    var list = window.emergencyCases || [];
    if(!_ui.activeEmId && list.length) _ui.activeEmId = list[0].id;
    var cur = list.find(function(x){ return x.id === _ui.activeEmId; }) || null;

    var h =
      '<div class="toolrow" style="justify-content:space-between">' +
        '<div style="font-size:12.5px;color:var(--ink2)">🚨 <b>校园突发事件应急 SOP 留痕台：</b>勾选每一步自动打精确时间戳，右侧从花名册 1 秒聚合家长/室友/班长电话，事后一键生成规范《情况说明.docx》</div>' +
        '<button class="btn btn-pri btn-sm edit-only" onclick="openNewEmergencyModal()">🚨 启动新突发事件应急 SOP</button>' +
      '</div>';

    if(!list.length){
      return h + '<div class="empty-hint" style="padding:32px">当前平安无突发事件 🎉<br><br>如需演练或遇紧急情况（学生失联、急病送医、心理危机、宿舍火情、电诈报案、冲突矛盾），点右上角「🚨 启动新突发事件应急 SOP」1 秒调出标准处置清单与应急联络卡。</div>';
    }

    // Emergency contacts aggregated from roster
    var stu = cur && getStus().find(function(s){ return s && (s.sid === cur.studentSid || s.n === cur.studentName); });
    var roomKey = stu ? [stu.dormBuilding, stu.dormRoom].filter(Boolean).join('-') : '';
    var roommates = stu && roomKey ? getStus().filter(function(s){ return s && s.sid !== stu.sid && [s.dormBuilding, s.dormRoom].filter(Boolean).join('-') === roomKey; }) : [];
    var cadres = stu ? getStus().filter(function(s){ return s && s.sid !== stu.sid && s.cls === stu.cls && /班长|团支书|心理|委员|主席/.test(String(s.type||'')+String(s.note||'')); }) : [];

    h += '<div class="v105-em-grid">' +
      // Left: Cases list
      '<div class="v105-em-panel">' +
        '<div style="font-weight:800;font-size:13.5px;margin-bottom:10px">📋 应急处置档案 (' + list.length + ')</div>' +
        list.map(function(c){
          var doneCnt = (c.steps || []).filter(function(s){ return s.done; }).length;
          return '<div class="v105-em-card ' + (cur && cur.id === c.id ? 'on' : '') + '" onclick="selectEmCaseAction(\'' + c.id + '\')">' +
            '<div style="display:flex;justify-content:space-between;gap:6px"><b style="font-size:13px">' + esc(c.title) + '</b><span class="v105-chip ' + (c.status === '已办结' ? 'green' : 'red') + '">' + esc(c.status || '处置中') + '</span></div>' +
            '<div style="font-size:11.5px;color:var(--ink3);margin-top:4px">' + esc(c.studentName || '-') + ' · ' + esc(c.occurredAt || '') + ' · SOP ' + doneCnt + '/' + (c.steps || []).length + '</div>' +
          '</div>';
        }).join('') +
      '</div>' +

      // Middle: SOP Checklist + Timestamped Timeline
      '<div class="v105-em-panel">' +
        (cur ? (
          '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:12px">' +
            '<div><h3 style="margin:0;font-size:16px">' + esc(cur.title) + '</h3><div style="font-size:12px;color:var(--ink3)">类型：' + esc(cur.sopName) + ' ｜ 涉事学生：' + esc(cur.studentName) + '（' + esc(cur.studentCls || '-') + '）｜ 发生：' + esc(cur.occurredAt) + '</div></div>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
              '<button class="btn btn-soft btn-xs edit-only" onclick="toggleEmStatusAction(\'' + cur.id + '\')">' + (cur.status === '已办结' ? '重启处置' : '✅ 标记办结') + '</button>' +
              '<button class="btn btn-pri btn-xs dt-only" onclick="exportEmReportDocxAction(\'' + cur.id + '\')">📄 导出《情况说明.docx》</button>' +
              '<button class="op-btn del edit-only" onclick="delEmCaseAction(\'' + cur.id + '\')">删</button>' +
            '</div>' +
          '</div>' +
          '<div style="font-weight:700;font-size:13px;margin-bottom:8px">🛡 标准应急处置 SOP 清单（勾选自动打精确时间戳）</div>' +
          (cur.steps || []).map(function(st, i){
            return '<div class="trow"><div class="tcheck ' + (st.done ? 'done' : '') + '" onclick="toggleEmStepAction(\'' + cur.id + '\',' + i + ')">' + (st.done ? '✓' : '') + '</div>' +
              '<div class="tinfo"><div class="tt ' + (st.done ? 'done' : '') + '">' + esc(st.t) + '</div>' +
              (st.doneAt ? '<div style="font-size:11px;color:var(--green)">✓ 已于 ' + esc(st.doneAt) + ' 落实</div>' : '') + '</div></div>';
          }).join('') +
          '<div style="font-weight:700;font-size:13px;margin:14px 0 8px">⏱ 实时进展时间线留痕</div>' +
          '<div class="addrow" style="margin-bottom:10px"><input id="v105EmTlIn" placeholder="随手记录关键通话/到场/送医/家长反馈，回车自动打精确时间…" onkeydown="if(event.key===\'Enter\')addEmTimelineAction(\'' + cur.id + '\')"><button onclick="addEmTimelineAction(\'' + cur.id + '\')">记入时间轴</button></div>' +
          ((cur.timeline || []).length ? cur.timeline.slice().reverse().map(function(tl){
            return '<div class="v105-tl-item"><div style="font-size:11px;color:var(--brand);font-weight:700">' + esc(tl.time) + '</div><div>' + esc(tl.text) + '</div></div>';
          }).join('') : '<div class="empty-hint">暂无补充时间线记录</div>')
        ) : '') +
      '</div>' +

      // Right: 1-Second Auto Emergency Contact Card
      '<div class="v105-em-panel">' +
        '<div style="font-weight:800;font-size:13.5px;margin-bottom:10px">📞 1 秒应急联络卡（自动联动花名册）</div>' +
        (stu ? (
          '<div class="v105-contact-box"><b>👤 学生本人：' + esc(stu.n) + '</b><div style="color:var(--ink2)">' + esc(stu.cls) + ' · ' + esc(stu.dorm || '-') + '</div>' +
            '<div style="margin-top:4px;display:flex;justify-content:space-between;align-items:center"><b>' + esc(stu.phone || '未录手机') + '</b>' + (stu.phone ? '<button class="btn btn-soft btn-xs" onclick="copyText(' + jsArg(stu.phone) + ',\'已复制本人手机\')">复制</button>' : '') + '</div></div>' +
          '<div class="v105-contact-box" style="border-color:var(--red)"><b>👨‍👩‍👧 学生家长 / 紧急联系人</b>' +
            '<div style="margin-top:4px;display:flex;justify-content:space-between;align-items:center"><b style="color:var(--red);font-size:14px">' + esc(stu.parentPhone || '花名册未填家长电话') + '</b>' + (stu.parentPhone ? '<button class="btn btn-pri btn-xs" onclick="copyText(' + jsArg(stu.parentPhone) + ',\'已复制家长电话\')">一键复制</button>' : '') + '</div></div>' +
          '<div class="v105-contact-box"><b>🏠 同寝室友 (' + roommates.length + '人)</b>' +
            (roommates.length ? roommates.map(function(rm){
              return '<div style="display:flex;justify-content:space-between;margin-top:4px"><span>' + esc(rm.n) + '</span><a href="javascript:void(0)" style="color:var(--brand)" onclick="copyText(' + jsArg(rm.phone || rm.n) + ',\'已复制室友电话\')">' + esc(rm.phone || '无号') + '</a></div>';
            }).join('') : '<div style="color:var(--ink3);margin-top:4px">花名册暂无同寝室友记录</div>') + '</div>' +
          '<div class="v105-contact-box"><b>🎖 本班班委骨干 (' + cadres.length + '人)</b>' +
            (cadres.length ? cadres.map(function(cd){
              return '<div style="display:flex;justify-content:space-between;margin-top:4px"><span>' + esc(cd.n) + ' (' + esc(cd.type || '班委') + ')</span><a href="javascript:void(0)" style="color:var(--brand)" onclick="copyText(' + jsArg(cd.phone || cd.n) + ',\'已复制班委电话\')">' + esc(cd.phone || '无号') + '</a></div>';
            }).join('') : '<div style="color:var(--ink3);margin-top:4px">未标注班委标签</div>') + '</div>'
        ) : '<div class="empty-hint">涉事学生未匹配花名册，可在启动事件时直接选择花名册学生以自动调出家长与室友电话。</div>') +
        '<div class="v105-contact-box"><b>🚑 常用紧急电话备忘</b><div style="margin-top:4px;line-height:1.8">报警 110 ｜ 急救 120 ｜ 火警 119<br>反诈专线 96110 ｜ 心理援助 12356</div></div>' +
      '</div>' +
    '</div>';
    return h;
  };

  window.selectEmCaseAction = function(id){ _ui.activeEmId = id; renderWB(); };
  window.openNewEmergencyModal = function(){
    var stuOpts = getStus().map(function(s){ return '<option value="' + esc(s.sid) + '">' + esc(s.cls + ' · ' + s.n + ' (' + s.sid + ')') + '</option>'; }).join('');
    var body = '<div class="fgrid">' +
      '<div class="fitem full"><label>选择突发事件 SOP 场景 *</label><select class="sel" id="v105EmSop">' +
        FALLBACK_EM_SOPS.map(function(s){ return '<option value="' + s.id + '">[' + s.level + '] ' + esc(s.name) + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="fitem full"><label>关联涉事学生（选定后自动调出家长/室友/班长电话）</label><select class="sel" id="v105EmStu"><option value="">-- 可从花名册快选或下方手填 --</option>' + stuOpts + '</select></div>' +
      '<div class="fitem full"><label>事件标题 *</label><input class="inp" id="v105EmTitle" placeholder="例如：计科2402 某同学夜间突发高烧送医处置"></div>' +
      '<div class="fitem full"><label>初始情况简述</label><textarea class="txta" id="v105EmSum" rows="3" placeholder="简述接报时间、来源及初步情况"></textarea></div>' +
    '</div>';
    openModal('🚨 启动突发事件应急 SOP', body,
      '<button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="saveNewEmergencyAction()">立即启动并打时间戳</button>');
  };
  window.saveNewEmergencyAction = function(){
    var sopId = document.getElementById('v105EmSop').value;
    var sop = FALLBACK_EM_SOPS.find(function(x){ return x.id === sopId; }) || FALLBACK_EM_SOPS[0];
    var sid = document.getElementById('v105EmStu').value;
    var stu = getStus().find(function(s){ return s.sid === sid; });
    var title = (document.getElementById('v105EmTitle').value || '').trim() || ((stu ? stu.n + ' ' : '') + sop.name);
    var c = {
      id: 'em_' + Date.now().toString(36),
      sopId: sop.id, sopName: sop.name, title: title, status: '处置中',
      studentSid: stu ? stu.sid : '', studentName: stu ? stu.n : '', studentCls: stu ? stu.cls : '',
      handler: (state.profile && state.profile.name) || '值班辅导员',
      occurredAt: nowFull(),
      summary: (document.getElementById('v105EmSum').value || '').trim(),
      steps: sop.steps.map(function(t){ return { t:t, done:false, doneAt:'' }; }),
      timeline: [{ time: nowFull(), text: '启动「' + sop.name + '」应急响应流程' }]
    };
    window.emergencyCases.unshift(c);
    _ui.activeEmId = c.id;
    closeModal(); saveAll(); toast('🚨 应急 SOP 已启动并开始实时时间轴留痕');
  };
  window.toggleEmStepAction = function(id, idx){
    var c = (window.emergencyCases || []).find(function(x){ return x.id === id; }); if(!c || !c.steps[idx]) return;
    c.steps[idx].done = !c.steps[idx].done;
    c.steps[idx].doneAt = c.steps[idx].done ? nowFull() : '';
    saveAll();
  };
  window.addEmTimelineAction = function(id){
    var c = (window.emergencyCases || []).find(function(x){ return x.id === id; }); if(!c) return;
    var inp = document.getElementById('v105EmTlIn');
    var txt = (inp && inp.value || '').trim(); if(!txt) return;
    c.timeline = c.timeline || [];
    c.timeline.push({ time: nowFull(), text: txt });
    inp.value = '';
    saveAll();
  };
  window.toggleEmStatusAction = function(id){
    var c = (window.emergencyCases || []).find(function(x){ return x.id === id; }); if(!c) return;
    c.status = c.status === '已办结' ? '处置中' : '已办结';
    c.timeline.push({ time: nowFull(), text: c.status === '已办结' ? '事件平稳处置办结归档' : '重新开启跟进处置' });
    saveAll();
  };
  window.delEmCaseAction = async function(id){
    var ok = await (typeof wbConfirm === 'function' ? wbConfirm('确认删除该条应急档案吗？') : Promise.resolve(true));
    if(!ok) return;
    window.emergencyCases = (window.emergencyCases || []).filter(function(x){ return x.id !== id; });
    if(_ui.activeEmId === id) _ui.activeEmId = '';
    saveAll();
  };
  window.exportEmReportDocxAction = async function(id){
    var c = (window.emergencyCases || []).find(function(x){ return x.id === id; }); if(!c) return;
    if(!window.wbDesktop || !window.wbDesktop.exportEmergencyDocx) return toast('请在桌面端导出《情况说明.docx》');
    var r = await window.wbDesktop.exportEmergencyDocx(c, '学院学生工作办公室');
    if(r && r.ok) toast('📄 已生成规范时间轴版《情况说明.docx》');
  };

  /* ==========================================================================
   * B6. IMPORTANT NOTICE DIGITAL ACK & ANNUAL WORK HEATMAP (With PNG Export)
   * ========================================================================*/
  window.toolkitNoticeAckHTML = function(){
    var list = window.noticeAcks || [];
    var activeStus = getStus().filter(function(s){ return s && (!s.enrollStatus || s.enrollStatus === '在籍'); });
    var h =
      '<div class="toolrow" style="justify-content:space-between">' +
        '<div style="font-size:12.5px;color:var(--ink2)">✅ <b>重要通知电子签收：</b>放假离校安全须知、反诈承诺、违纪警示等生成扫码签收码，学生勾选知悉即生成可归档签收单，未看名单 1 秒查清！</div>' +
        '<button class="btn btn-pri btn-sm edit-only" onclick="openNewNoticeAckModal()">+ 发起重要通知电子签收</button>' +
      '</div>';

    if(!list.length){
      return h + '<div class="empty-hint">暂无重要通知签收任务。点击右上角发起后，把生成的二维码发至年级/班级群即可实时回收电子签收回执。</div>';
    }
    h += list.map(function(n){
      var signed = (n.acks || []).length;
      var total = activeStus.length || signed;
      var pct = total ? Math.min(100, Math.round(signed * 100 / total)) : 0;
      var signedSet = {}; (n.acks || []).forEach(function(a){ signedSet[a.sid] = true; });
      var unsigned = activeStus.filter(function(s){ return !signedSet[s.sid]; });
      return '<div class="act-box" style="margin-bottom:12px">' +
        '<h3><span>📌 ' + esc(n.title) + ' <span class="v105-chip green">已签收 ' + signed + ' / ' + total + ' (' + pct + '%)</span></span>' +
        '<span style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button class="btn btn-pri btn-xs dt-only" onclick="openPortalQrModal(\'ack\',\'' + n.id + '\')">📱 显示签收二维码</button>' +
          '<button class="btn btn-soft btn-xs" onclick="copyUnsignedAckAction(\'' + n.id + '\')">📣 复制未签名单催看 (' + unsigned.length + ')</button>' +
          '<button class="btn btn-green btn-xs dt-only" onclick="exportNoticeAckXlsxAction(\'' + n.id + '\')">📊 导签收确认单 (.xlsx)</button>' +
          '<button class="op-btn del edit-only" onclick="delNoticeAckAction(\'' + n.id + '\')">删</button>' +
        '</span></h3>' +
        '<div class="progress-track" style="height:7px;margin-bottom:8px"><i style="width:' + pct + '%"></i></div>' +
        '<div style="font-size:12px;color:var(--ink2);white-space:pre-wrap;max-height:76px;overflow:hidden">' + esc(n.content) + '</div>' +
      '</div>';
    }).join('');
    return h;
  };

  window.openNewNoticeAckModal = function(){
    var body = '<div class="fgrid">' +
      '<div class="fitem full"><label>重要通知标题 *</label><input class="inp" id="v105AckTitle" placeholder="例如：2027年寒假离校安全与反诈防骗告知书"></div>' +
      '<div class="fitem full"><label>通知全文内容 *</label><textarea class="txta" id="v105AckContent" rows="5" placeholder="粘贴需要每位学生逐字阅读知悉的安全须知或通知全文…"></textarea></div>' +
      '<div class="fitem full"><label>学生勾选确认承诺语</label><input class="inp" id="v105AckPledge" value="本人已认真阅读以上通知全文，知悉全部安全与纪律要求并承诺严格遵守。"></div>' +
    '</div>';
    openModal('✅ 发起重要通知电子签收', body,
      '<button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="saveNewNoticeAckAction()">创建并生成签收码</button>');
  };
  window.saveNewNoticeAckAction = function(){
    var title = (document.getElementById('v105AckTitle').value || '').trim();
    var content = (document.getElementById('v105AckContent').value || '').trim();
    if(!title || !content) return toast('请填写通知标题与正文');
    var chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ', code = 'AK';
    for(var i=0;i<6;i++) code += chars[Math.floor(Math.random()*chars.length)];
    window.noticeAcks.unshift({
      id: 'nack_' + Date.now().toString(36), code: code, title: title, content: content,
      pledge: (document.getElementById('v105AckPledge').value || '').trim(),
      enabled: true, createdAt: todayStr(), acks: []
    });
    closeModal(); saveAll(); toast('✅ 已发起重要通知电子签收');
  };
  window.copyUnsignedAckAction = function(id){
    var n = (window.noticeAcks || []).find(function(x){ return x.id === id; }); if(!n) return;
    var signedSet = {}; (n.acks || []).forEach(function(a){ signedSet[a.sid] = true; });
    var miss = getStus().filter(function(s){ return s && (!s.enrollStatus || s.enrollStatus === '在籍') && !signedSet[s.sid]; });
    if(!miss.length) return toast('🎉 全员已完成电子签收！');
    var msg = '【签收提醒】《' + n.title + '》尚有以下 ' + miss.length + ' 位同学未完成阅读签收，请尽快扫码确认：\n' + miss.map(function(s){ return s.n + '(' + s.cls + ')'; }).join('、');
    copyText(msg, '📣 已复制未签收催看名单');
  };
  window.exportNoticeAckXlsxAction = async function(id){
    var n = (window.noticeAcks || []).find(function(x){ return x.id === id; }); if(!n) return;
    if(!window.wbDesktop || !window.wbDesktop.exportNoticeAckXlsx) return toast('请在桌面端导出');
    var r = await window.wbDesktop.exportNoticeAckXlsx(n, window.students || []);
    if(r && r.ok) toast('📊 已导出电子签收确认单：' + r.path);
  };
  window.delNoticeAckAction = function(id){
    window.noticeAcks = (window.noticeAcks || []).filter(function(x){ return x.id !== id; });
    saveAll();
  };

  /* ---- 🔥 Annual Counselor Work Heatmap ---- */
  function collectAnnualWorkCounts(year){
    var map = {};
    var add = function(dateStr, label){
      var m = /^(\d{4}-\d{2}-\d{2})/.exec(String(dateStr || ''));
      if(!m || Number(m[1].slice(0,4)) !== year) return;
      var k = m[1];
      if(!map[k]) map[k] = { count:0, items:[] };
      map[k].count++;
      if(map[k].items.length < 6) map[k].items.push(label);
    };
    getActs().forEach(function(a){
      add(a.createdAt || a.eventDate, '活动:' + a.title);
      (a.checklist || []).forEach(function(c){ if(c.done) add(c.due || a.eventDate, '步骤:' + c.t); });
    });
    getTasks().forEach(function(t){ add(t.date, '任务:' + t.t); });
    getTalks().forEach(function(tk){ add(tk.date, '谈心:' + (tk.studentName || tk.stu || '学生')); });
    (window.newsArticles || []).forEach(function(n){ add(n.eventDate || n.updatedAt, '新闻:' + n.title); });
    (window.dormInspections || []).forEach(function(d){ add(d.date, '查寝:' + d.roomKey); });
    (window.emergencyCases || []).forEach(function(e){ add(e.occurredAt, '应急:' + e.title); });
    getUnions().forEach(function(u){ add(u.date, '学生会:' + u.title); });
    return map;
  }

  window.annualHeatmapCardHTML = function(){
    var yr = _ui.hmYear || new Date().getFullYear();
    var map = collectAnnualWorkCounts(yr);
    var totalOps = 0, activeDays = 0;
    Object.keys(map).forEach(function(k){ activeDays++; totalOps += map[k].count; });

    var cells = [];
    var d = new Date(yr, 0, 1);
    var pad = d.getDay();
    for(var p=0; p<pad; p++) cells.push('<div class="v105-hm-cell" style="opacity:0;pointer-events:none"></div>');
    while(d.getFullYear() === yr){
      var iso = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
      var rec = map[iso];
      var cnt = rec ? rec.count : 0;
      var lv = cnt === 0 ? '' : (cnt === 1 ? 'l1' : (cnt <= 3 ? 'l2' : (cnt <= 6 ? 'l3' : 'l4')));
      var tip = iso + ' · 共 ' + cnt + ' 项工作记录' + (rec && rec.items.length ? ('（' + rec.items.join('；') + '）') : '');
      cells.push('<div class="v105-hm-cell ' + lv + '" title="' + esc(tip) + '"></div>');
      d.setDate(d.getDate() + 1);
    }

    return '<div class="v105-heatmap-card">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px">' +
        '<div><b>🔥 ' + yr + ' 年度辅导员工作热力图</b> <span style="font-size:12px;color:var(--ink2);margin-left:6px">全年活跃 <b>' + activeDays + '</b> 天 · 累计沉淀 <b>' + totalOps + '</b> 项工作实绩（悬停格查看当日明细）</span></div>' +
        '<div style="display:flex;gap:6px;align-items:center">' +
          '<button class="btn btn-gho btn-xs" onclick="shiftHeatmapYear(-1)">◀ ' + (yr - 1) + '</button>' +
          '<button class="btn btn-gho btn-xs" onclick="shiftHeatmapYear(1)">' + (yr + 1) + ' ▶</button>' +
          '<button class="btn btn-soft btn-xs" onclick="exportHeatmapPngAction(' + yr + ')">📸 导出高清 PNG 贴述职 PPT</button>' +
        '</div>' +
      '</div>' +
      '<div class="v105-hm-wrap"><div class="v105-hm-grid">' + cells.join('') + '</div></div>' +
    '</div>';
  };

  window.shiftHeatmapYear = function(delta){ _ui.hmYear = (_ui.hmYear || new Date().getFullYear()) + delta; renderWB(); };
  window.exportHeatmapPngAction = function(yr){
    var map = collectAnnualWorkCounts(yr);
    var totalOps = 0, activeDays = 0;
    Object.keys(map).forEach(function(k){ activeDays++; totalOps += map[k].count; });
    var cv = document.createElement('canvas');
    cv.width = 1120; cv.height = 290;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 22px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText(yr + ' 年度辅导员工作实绩热力图 · 辅导员工作台', 34, 46);
    ctx.fillStyle = '#475569'; ctx.font = '14px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText('全年活跃 ' + activeDays + ' 天 · 累计推进任务 / 活动 / 谈心 / 查寝 / 宣传实绩共 ' + totalOps + ' 项', 34, 74);

    var colors = ['#e2e8f0', '#bbf7d0', '#4ade80', '#16a34a', '#14532d'];
    var d = new Date(yr, 0, 1);
    var pad = d.getDay();
    var idx = pad;
    while(d.getFullYear() === yr){
      var iso = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
      var cnt = (map[iso] && map[iso].count) || 0;
      var lv = cnt === 0 ? 0 : (cnt === 1 ? 1 : (cnt <= 3 ? 2 : (cnt <= 6 ? 3 : 4)));
      var col = Math.floor(idx / 7), row = idx % 7;
      ctx.fillStyle = colors[lv];
      ctx.fillRect(34 + col * 19.5, 102 + row * 21, 15, 15);
      idx++;
      d.setDate(d.getDate() + 1);
    }
    var a = document.createElement('a');
    a.href = cv.toDataURL('image/png');
    a.download = '辅导员年度工作热力图_' + yr + '.png';
    a.click();
    toast('📸 已导出年度工作热力图高清 PNG，可直接拖进述职 PPT！');
  };

  /* ==========================================================================
   * HOOKS: State Persistence (schema v8), Board Auto-Upgrade & Templates Load
   * ========================================================================*/
  var _origCollect = window.collectState;
  if(typeof _origCollect === 'function'){
    window.collectState = function(){
      var payload = _origCollect();
      payload.version = 8;
      payload.gradeRecords = window.gradeRecords || [];
      payload.academicThresholds = window.academicThresholds || { yellowFailCount:2, redFailCount:3, redFailCredits:12 };
      payload.awardProjects = window.awardProjects || [];
      payload.dormInspections = window.dormInspections || [];
      payload.emergencyCases = window.emergencyCases || [];
      payload.noticeAcks = window.noticeAcks || [];
      return payload;
    };
  }

  var _origApply = window.applyStored;
  if(typeof _origApply === 'function'){
    window.applyStored = function(d){
      _origApply(d);
      if(d && typeof d === 'object'){
        window.gradeRecords = Array.isArray(d.gradeRecords) ? d.gradeRecords : [];
        if(d.academicThresholds && typeof d.academicThresholds === 'object') window.academicThresholds = Object.assign({ yellowFailCount:2, redFailCount:3, redFailCredits:12 }, d.academicThresholds);
        window.awardProjects = Array.isArray(d.awardProjects) ? d.awardProjects : [];
        window.dormInspections = Array.isArray(d.dormInspections) ? d.dormInspections : [];
        window.emergencyCases = Array.isArray(d.emergencyCases) ? d.emergencyCases : [];
        window.noticeAcks = Array.isArray(d.noticeAcks) ? d.noticeAcks : [];
      }
      // Seamlessly auto-add 'emergency' board on upgrade from v1.0.4 or older!
      if(state && Array.isArray(state.selected) && state.selected.indexOf('emergency') < 0 && (!d || !d.version || d.version < 8)){
        var cIdx = state.selected.indexOf('care');
        if(cIdx >= 0) state.selected.splice(cIdx + 1, 0, 'emergency');
        else state.selected.push('emergency');
      }
      if(typeof window.refreshV105LiveStageIfOpen === 'function') window.refreshV105LiveStageIfOpen();
    };
  }

  window.initV105CampusOps = async function(){
    if(state && Array.isArray(state.selected) && state.selected.indexOf('emergency') < 0){
      var cIdx = state.selected.indexOf('care');
      if(cIdx >= 0) state.selected.splice(cIdx + 1, 0, 'emergency');
      else state.selected.push('emergency');
    }
    if(window.wbDesktop && window.wbDesktop.getDocTemplates){
      try{ _ui.docTemplates = await window.wbDesktop.getDocTemplates(); }catch(e){}
    }
    if(typeof window.initV105ActivityOps === 'function') window.initV105ActivityOps();
  };
})();
