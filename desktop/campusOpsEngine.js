/**
 * campusOpsEngine.js — v1.0.5 Deep Student-Affairs Operations & Native DOCX Mail-Merge Engine
 *
 * Modules:
 *  B1. Academic Transcript Importer & Early-Warning Radar (GPA / Failed Credits / Parent Notice / XLSX)
 *  B2. Scholarship & Comprehensive Evaluation Workbench (Weights / Veto & Mutual-Exclusion / Anonymized Public DOCX & XLSX)
 *  B3. Zero-Dependency OOXML .docx Template Mail-Merge Engine (Handles Split <w:t> Runs Cleanly) + 8 Built-in University Templates
 *  B4. Dormitory Inspection Photo Archiver, Coverage Analytics & Illustrated DOCX / XLSX Ledger
 *  B5. Campus Emergency SOP Blueprints (6 Scenarios) + Auto Contact Aggregation + Official Timeline Incident Report (.docx)
 *  B6. Important Notice Digital Acknowledgement & Signed Receipt XLSX
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const fileEngine = require('./fileEngine');
const newsEngine = require('./newsEngine');

function pad2(n) { return String(n).padStart(2, '0'); }
function localDateStr(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function cnDateStr(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || localDateStr()));
  if (!m) return String(iso || localDateStr());
  return `${m[1]}年${Number(m[2])}月${Number(m[3])}日`;
}
function nowStamp() {
  const d = new Date();
  return `${localDateStr(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
function xmlEsc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/* ============================================================================
 * B1. Academic Transcript Import & Early-Warning Radar
 * ==========================================================================*/
function parseScoreNumeric(raw) {
  const s = String(raw || '').trim();
  if (!s) return { score: null, passed: true, label: '' };
  const num = Number(s);
  if (Number.isFinite(num)) {
    return { score: num, passed: num >= 60, label: s };
  }
  const map = { '优秀': 95, '优': 95, '良好': 85, '良': 85, '中等': 75, '中': 75, '及格': 65, '合格': 65, '通过': 75, '不及格': 45, '不合格': 45, '缺考': 0, '缓考': null, '作弊': 0, '违纪': 0 };
  for (const [k, v] of Object.entries(map)) {
    if (s.includes(k)) {
      return { score: v, passed: v === null ? true : v >= 60, label: s };
    }
  }
  return { score: null, passed: !/不及格|不通过|缺考|挂科|F/i.test(s), label: s };
}

function scoreToGpa(score) {
  if (score === null || !Number.isFinite(score)) return null;
  if (score < 60) return 0;
  return Math.round(Math.max(1.0, Math.min(4.0, (score - 50) / 10)) * 100) / 100;
}

function parseGradesMatrix(rows, defaultSemester = '') {
  if (!Array.isArray(rows) || rows.length < 2) return [];
  const headers = rows[0].map(c => String(c || '').trim());
  const findCol = re => headers.findIndex(h => re.test(h));
  const cSid = findCol(/学号|sid|student.?id/i);
  const cName = findCol(/姓名|名字|name/i);
  const cSem = findCol(/学期|学年|semester|term/i);
  const cCourse = findCol(/课程|科目|course/i);
  const cCredit = findCol(/学分|credit/i);
  const cScore = findCol(/成绩|分数|总评|score|grade/i);
  const cGpa = findCol(/绩点|gpa/i);

  if (cSid < 0 && cName < 0) return [];
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const sid = cSid >= 0 ? String(r[cSid] || '').trim() : '';
    const name = cName >= 0 ? String(r[cName] || '').trim() : '';
    const course = cCourse >= 0 ? String(r[cCourse] || '').trim() : '';
    if (!sid && !name) continue;
    if (!course && cScore < 0) continue;
    const credit = cCredit >= 0 ? (Number(r[cCredit]) || 0) : 2;
    const parsed = parseScoreNumeric(cScore >= 0 ? r[cScore] : '');
    const rawGpa = cGpa >= 0 && String(r[cGpa] || '').trim() !== '' ? Number(r[cGpa]) : null;
    const gpa = Number.isFinite(rawGpa) ? rawGpa : scoreToGpa(parsed.score);
    out.push({
      id: 'gr_' + i + '_' + crypto.randomBytes(2).toString('hex'),
      sid,
      n: name,
      semester: (cSem >= 0 ? String(r[cSem] || '').trim() : '') || defaultSemester || '本学期',
      course: course || '课程成绩',
      credit: Math.round(credit * 100) / 100,
      scoreRaw: parsed.label,
      score: parsed.score,
      passed: parsed.passed,
      gpa: gpa === null ? null : Math.round(gpa * 100) / 100
    });
  }
  return out;
}

function parseGradesFromFile(filePath, defaultSemester = '') {
  const ext = path.extname(filePath || '').toLowerCase();
  const buf = fs.readFileSync(filePath);
  if (ext === '.xlsx') {
    const sheets = fileEngine.extractXlsxSheets(buf);
    let all = [];
    for (const sh of sheets) {
      all = all.concat(parseGradesMatrix(sh.rows || [], defaultSemester || sh.name));
    }
    return { ok: true, records: all, sheetCount: sheets.length };
  }
  const text = fileEngine.decodeSmart(buf);
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  const delim = lines[0] && lines[0].includes('\t') ? '\t' : ',';
  const rows = lines.map(line => line.split(delim).map(c => c.replace(/^"|"$/g, '').trim()));
  return { ok: true, records: parseGradesMatrix(rows, defaultSemester), sheetCount: 1 };
}

function analyzeAcademicWarnings(gradeRecords = [], students = [], thresholds = {}) {
  const yellowFailCount = Math.max(1, Number(thresholds.yellowFailCount || 2));
  const redFailCount = Math.max(yellowFailCount, Number(thresholds.redFailCount || 3));
  const redFailCredits = Math.max(1, Number(thresholds.redFailCredits || 12));

  const stuBySid = new Map();
  const stuByName = new Map();
  for (const s of (students || [])) {
    if (!s) continue;
    if (s.sid) stuBySid.set(String(s.sid).trim(), s);
    if (s.n) stuByName.set(String(s.n).trim(), s);
  }

  const grouped = new Map();
  for (const g of (gradeRecords || [])) {
    if (!g) continue;
    const sid = String(g.sid || '').trim();
    const stu = stuBySid.get(sid) || stuByName.get(String(g.n || '').trim()) || null;
    const key = (stu && stu.sid) || sid || String(g.n || '').trim();
    if (!key) continue;
    if (!grouped.has(key)) {
      grouped.set(key, {
        sid: (stu && stu.sid) || sid,
        n: (stu && stu.n) || g.n || key,
        grade: (stu && stu.grade) || '',
        cls: (stu && stu.cls) || '',
        phone: (stu && stu.phone) || '',
        parentPhone: (stu && stu.parentPhone) || '',
        records: []
      });
    }
    grouped.get(key).records.push(g);
  }

  const results = [];
  for (const item of grouped.values()) {
    const bySem = {};
    let totalCredits = 0;
    let weightedGpaSum = 0;
    let gpaCreditSum = 0;
    let totalFailCount = 0;
    let totalFailCredits = 0;
    const failedCourses = [];

    for (const r of item.records) {
      const sem = r.semester || '本学期';
      if (!bySem[sem]) bySem[sem] = { sem, courses: 0, failCount: 0, failCredits: 0, wGpa: 0, gCred: 0 };
      const cr = Number(r.credit || 0);
      totalCredits += cr;
      bySem[sem].courses++;
      if (r.gpa !== null && Number.isFinite(Number(r.gpa)) && cr > 0) {
        weightedGpaSum += Number(r.gpa) * cr;
        gpaCreditSum += cr;
        bySem[sem].wGpa += Number(r.gpa) * cr;
        bySem[sem].gCred += cr;
      }
      if (!r.passed) {
        totalFailCount++;
        totalFailCredits += cr;
        bySem[sem].failCount++;
        bySem[sem].failCredits += cr;
        failedCourses.push({ semester: sem, course: r.course, credit: cr, scoreRaw: r.scoreRaw });
      }
    }

    const semStats = Object.values(bySem).map(s => ({
      semester: s.sem,
      courses: s.courses,
      failCount: s.failCount,
      failCredits: Math.round(s.failCredits * 100) / 100,
      gpa: s.gCred > 0 ? Math.round((s.wGpa / s.gCred) * 100) / 100 : null
    }));
    const maxSemFail = semStats.reduce((m, s) => Math.max(m, s.failCount), 0);
    const overallGpa = gpaCreditSum > 0 ? Math.round((weightedGpaSum / gpaCreditSum) * 100) / 100 : null;

    let level = 'green';
    let levelLabel = '学业正常';
    if (maxSemFail >= redFailCount || totalFailCredits >= redFailCredits) {
      level = 'red';
      levelLabel = '红色预警（重点约谈/通知家长）';
    } else if (maxSemFail >= yellowFailCount || totalFailCount >= yellowFailCount) {
      level = 'yellow';
      levelLabel = '黄色预警（建议学业帮扶）';
    } else if (totalFailCount > 0) {
      level = 'watch';
      levelLabel = '轻度关注（单科不及格）';
    }

    results.push({
      sid: item.sid,
      n: item.n,
      grade: item.grade,
      cls: item.cls,
      phone: item.phone,
      parentPhone: item.parentPhone,
      totalCourses: item.records.length,
      totalCredits: Math.round(totalCredits * 100) / 100,
      overallGpa,
      totalFailCount,
      totalFailCredits: Math.round(totalFailCredits * 100) / 100,
      maxSemFail,
      level,
      levelLabel,
      failedCourses,
      semStats
    });
  }

  const rankWeight = { red: 0, yellow: 1, watch: 2, green: 3 };
  results.sort((a, b) => rankWeight[a.level] - rankWeight[b.level] || b.totalFailCredits - a.totalFailCredits || b.totalFailCount - a.totalFailCount);
  return {
    students: results,
    summary: {
      total: results.length,
      red: results.filter(r => r.level === 'red').length,
      yellow: results.filter(r => r.level === 'yellow').length,
      watch: results.filter(r => r.level === 'watch').length,
      green: results.filter(r => r.level === 'green').length
    }
  };
}

function buildParentWarningMessage(stuAnalysis, counselorName = '辅导员老师') {
  const courses = (stuAnalysis.failedCourses || []).map(c => `《${c.course}》(${c.credit}学分，成绩：${c.scoreRaw || '不及格'})`).join('、');
  return [
    `尊敬的${stuAnalysis.n}同学家长，您好！`,
    `我是学院${stuAnalysis.cls || ''}班辅导员${counselorName}。近期本学期成绩已发布，系统核查显示${stuAnalysis.n}同学共有 ${stuAnalysis.totalFailCount} 门课程（累计 ${stuAnalysis.totalFailCredits} 学分）未通过：${courses || '详见教务系统'}，目前已触发学院「${stuAnalysis.level === 'red' ? '红色学业预警' : '黄色学业预警'}」。`,
    `学院已为该同学安排一对一学业谈心与朋辈补习帮扶，恳请家长近期多关心孩子的学习状态与作息规律，共同督促其认真准备补考/重修，避免后续影响正常毕业。方便时欢迎随时与我电话沟通，谢谢您的配合！`
  ].join('\n');
}

function buildAcademicWarningXlsx(analysis) {
  const rows = (analysis.students || []).map((s, i) => [
    String(i + 1),
    s.levelLabel,
    s.grade,
    s.cls,
    s.sid,
    s.n,
    s.overallGpa === null ? '-' : s.overallGpa.toFixed(2),
    String(s.totalFailCount),
    s.totalFailCredits.toFixed(1),
    (s.failedCourses || []).map(c => `${c.semester} ${c.course}(${c.scoreRaw})`).join('；'),
    s.phone || '',
    s.parentPhone || ''
  ]);
  return fileEngine.buildXlsxBuffer([
    {
      name: '学业预警汇总台账',
      headers: ['序号', '预警级别', '年级', '班级', '学号', '姓名', '加权GPA', '累计挂科门数', '累计不及格学分', '不及格课程明细', '本人手机', '家长电话'],
      rows
    }
  ]);
}

/* ============================================================================
 * B2. Scholarship & Comprehensive Evaluation Workbench (With Anonymized Public Output)
 * ==========================================================================*/
function maskNamePublic(name) {
  const s = String(name || '').trim();
  if (s.length <= 1) return s;
  if (s.length === 2) return s[0] + '*';
  return s[0] + '*'.repeat(s.length - 2) + s[s.length - 1];
}
function maskSidPublic(sid) {
  const s = String(sid || '').trim();
  if (s.length <= 5) return s;
  return s.slice(0, 3) + '****' + s.slice(-3);
}

function computeAwardRanking(project, allProjects = [], academicAnalysis = null) {
  const proj = project || {};
  const w = proj.weights || { academic: 70, moral: 15, extra: 15 };
  const wSum = (Number(w.academic || 0) + Number(w.moral || 0) + Number(w.extra || 0)) || 100;
  const quota = Math.max(0, Number(proj.quota || 0));
  const vetoOnFail = proj.vetoOnFail !== false;
  const exclusiveIds = Array.isArray(proj.exclusiveProjectIds) ? proj.exclusiveProjectIds : [];

  // Map failed students from academicAnalysis
  const failMap = new Map();
  if (academicAnalysis && Array.isArray(academicAnalysis.students)) {
    for (const st of academicAnalysis.students) {
      if (st.totalFailCount > 0) failMap.set(String(st.sid).trim(), st.totalFailCount);
    }
  }

  // Map mutually exclusive winners
  const exclusiveMap = new Map();
  for (const op of (allProjects || [])) {
    if (!op || op.id === proj.id || !exclusiveIds.includes(op.id)) continue;
    for (const c of (op.candidates || [])) {
      if (c && c.sid && c.selected) {
        exclusiveMap.set(String(c.sid).trim(), op.title || '互斥奖项');
      }
    }
  }

  const rows = (proj.candidates || []).map(c => {
    const sid = String(c.sid || '').trim();
    const ac = Number(c.academic || 0);
    const mo = Number(c.moral || 0);
    const ex = Number(c.extra || 0);
    const total = Math.round(((ac * Number(w.academic || 0) + mo * Number(w.moral || 0) + ex * Number(w.extra || 0)) / wSum) * 100) / 100;
    const alerts = [];
    let blocked = false;
    const fails = c.hasFail ? 1 : (failMap.get(sid) || 0);
    if (vetoOnFail && fails > 0) {
      alerts.push(`存在不及格课程(${fails}门)触及一票否决`);
      blocked = true;
    }
    if (c.hasDiscipline) {
      alerts.push('存在违纪处分记录一票否决');
      blocked = true;
    }
    if (exclusiveMap.has(sid)) {
      alerts.push(`已获「${exclusiveMap.get(sid)}」（不可兼得互斥）`);
      blocked = true;
    }
    return Object.assign({}, c, {
      sid,
      academic: ac,
      moral: mo,
      extra: ex,
      totalScore: total,
      blocked,
      alerts
    });
  });

  rows.sort((a, b) => Number(a.blocked) - Number(b.blocked) || b.totalScore - a.totalScore || b.academic - a.academic);
  let validRank = 0;
  rows.forEach(r => {
    if (r.blocked) {
      r.rank = 0;
      r.resultStatus = '一票否决/互斥拦截';
      r.selected = false;
    } else {
      validRank++;
      r.rank = validRank;
      if (quota > 0 && validRank <= quota) {
        r.resultStatus = '拟推荐入选';
        r.selected = true;
      } else if (quota > 0 && validRank <= quota + 3) {
        r.resultStatus = '候补递补';
        r.selected = false;
      } else {
        r.resultStatus = '参评未入围';
        r.selected = false;
      }
    }
  });
  return {
    rows,
    stats: {
      total: rows.length,
      selected: rows.filter(r => r.selected).length,
      blocked: rows.filter(r => r.blocked).length
    }
  };
}

function buildAwardInternalXlsx(project, ranked) {
  const rows = (ranked.rows || []).map(r => [
    r.rank ? String(r.rank) : '-',
    r.resultStatus,
    r.grade || '',
    r.cls || '',
    r.sid || '',
    r.n || '',
    r.academic.toFixed(2),
    r.moral.toFixed(2),
    r.extra.toFixed(2),
    r.totalScore.toFixed(2),
    (r.alerts || []).join('；'),
    r.note || ''
  ]);
  return fileEngine.buildXlsxBuffer([
    {
      name: '内部评审汇总版',
      headers: ['名次', '拟定结论', '年级', '班级', '学号', '姓名', '智育分', '德育分', '文体科创分', '综合总分', '红线核查提示', '备注'],
      rows
    }
  ]);
}

function buildAwardPublicXlsx(project, ranked, { maskName = true, maskSid = true, onlySelected = true } = {}) {
  const list = onlySelected ? (ranked.rows || []).filter(r => r.selected) : (ranked.rows || []).filter(r => !r.blocked);
  const rows = list.map((r, i) => [
    String(i + 1),
    r.grade || '',
    r.cls || '',
    maskSid ? maskSidPublic(r.sid) : r.sid,
    maskName ? maskNamePublic(r.n) : r.n,
    r.totalScore.toFixed(2),
    r.resultStatus
  ]);
  return fileEngine.buildXlsxBuffer([
    {
      name: '脱敏公示名单',
      headers: ['序号', '年级', '班级', '学号(脱敏)', '姓名(脱敏)', '综合得分', '拟定结果'],
      rows
    }
  ]);
}

function buildAwardPublicDocx(project, ranked, { maskName = true, maskSid = true, collegeName = '学院学生工作办公室', publicDays = 5 } = {}) {
  const winners = (ranked.rows || []).filter(r => r.selected);
  const lines = [
    `根据学校相关评奖评优与综合测评实施细则，经学生本人申请、班级民主评议、学院评审工作小组严格审核（已完成学业成绩与违纪互斥核验），现将「${project.title || '奖助评优项目'}」拟推荐名单予以公示（已按隐私保护要求做合规脱敏处理）：`,
    ...winners.map((w, i) => `${i + 1}. ${w.cls || ''}  ${maskSid ? maskSidPublic(w.sid) : w.sid}  ${maskName ? maskNamePublic(w.n) : w.n}（综合测评：${w.totalScore.toFixed(2)} 分）`),
    `公示期为 ${publicDays} 个工作日（自 ${cnDateStr(localDateStr())} 起）。公示期间如对上述拟推荐结果有异议，请以书面或实名方式向${collegeName}反映，逾期不予受理。`,
    `特此公示。`,
    `${collegeName}\n${cnDateStr(localDateStr())}`
  ].join('\n\n');
  return newsEngine.buildNewsDocxBuffer({
    title: `关于${project.title || '奖助评优'}拟推荐名单的公示`,
    content: lines,
    credits: {},
    images: []
  }, '');
}

/* ============================================================================
 * B3. Zero-Dependency OOXML .docx Template Mail-Merge Engine (Split-Run Safe)
 * ==========================================================================*/
const BUILTIN_DOC_TEMPLATES = [
  {
    id: 'tpl_enroll_cert',
    name: '本科生在读证明',
    category: '学籍证明',
    filePattern: '在读证明_{{班级}}_{{学号}}_{{姓名}}',
    title: '在 读 证 明',
    body: [
      '兹证明 {{姓名}}（性别：{{性别}}，身份证号：{{身份证号}}），系我校 {{学院名称}} {{年级}} {{班级}} 在籍全日制本科生，学号：{{学号}}。该生在校期间遵守校纪校规，表现良好。',
      '本证明仅用于 {{事由}}，不作他用。',
      '特此证明。',
      '{{学院名称}}学生工作办公室\n{{今日中文日期}}'
    ]
  },
  {
    id: 'tpl_politics',
    name: '学生政治审查表说明',
    category: '党团政审',
    filePattern: '政审意见_{{班级}}_{{学号}}_{{姓名}}',
    title: '本科生政治审查意见',
    body: [
      '经核查学籍档案及在校现实表现，{{姓名}}（学号：{{学号}}，性别：{{性别}}，政治面貌：{{政治面貌}}，班级：{{班级}}，身份证号：{{身份证号}}）在我院就读期间，拥护中国共产党的领导，思想积极上进，遵守国家法律法规及学校各项规章制度，无任何违法违纪及不良处分记录。',
      '审查用途：{{事由}}。',
      '审查结论：政治审查合格。',
      '辅导员签字：{{签发人}}\n{{学院名称}}党委\n{{今日中文日期}}'
    ]
  },
  {
    id: 'tpl_hardship',
    name: '家庭经济困难情况核实证明',
    category: '资助育人',
    filePattern: '困难说明_{{班级}}_{{学号}}_{{姓名}}',
    title: '学生在校资助情况说明',
    body: [
      '兹证明 {{姓名}}（学号：{{学号}}，班级：{{班级}}，生源地：{{生源地}}）系我院全日制在读本科生。经学院家庭经济困难学生认定工作小组民主评议与核查，该生家庭经济条件确属困难，在校期间勤俭节约、刻苦学习，无铺张浪费行为。',
      '补充说明：{{事由}}。',
      '特此说明，敬请予以支持。',
      '联系人：{{签发人}}\n{{学院名称}}学生工作办公室\n{{今日中文日期}}'
    ]
  },
  {
    id: 'tpl_intern_rec',
    name: '本科生实习 / 实践推荐信',
    category: '就业实习',
    filePattern: '实习推荐信_{{班级}}_{{学号}}_{{姓名}}',
    title: '本科生实习推荐信',
    body: [
      '尊敬的用人单位领导：',
      '您好！兹推荐我院 {{年级}} {{班级}} 本科生 {{姓名}}（学号：{{学号}}，联系方式：{{联系方式}}）前往贵单位参加 {{事由}}。',
      '该生在校期间专业基础扎实、责任心强、善于团队协作，曾积极参与学院各类学术科研与实践活动，具备良好的综合素质与执行力。恳请贵单位给予指导与锻炼机会，并协助做好实习期间的安全管理与考核评价。',
      '此致\n敬礼！',
      '推荐人：{{签发人}}\n{{学院名称}}学生工作办公室\n{{今日中文日期}}'
    ]
  },
  {
    id: 'tpl_union_appoint',
    name: '学院学生会骨干聘书',
    category: '学生会聘书',
    filePattern: '聘书_{{班级}}_{{姓名}}_{{职务}}',
    title: '聘  书',
    body: [
      '{{姓名}} 同学（{{班级}}，学号：{{学号}}）：',
      '经学院团委及学生会换届选拔与综合考察，现正式聘任你担任 {{学院名称}} 学生会「{{职务}}」一职，聘期自 {{今日中文日期}} 起至下一届学生会换届止。',
      '希望你牢记全心全意服务同学的宗旨，恪尽职守、锐意创新，为学院学生工作高质量发展贡献青春力量！',
      '编号：{{编号}}\n{{学院名称}}团委 · 学生会\n{{今日中文日期}}'
    ]
  },
  {
    id: 'tpl_volunteer_cert',
    name: '志愿服务时长证明',
    category: '活动证明',
    filePattern: '志愿证明_{{班级}}_{{学号}}_{{姓名}}',
    title: '志愿服务时长证明',
    body: [
      '兹证明 {{学院名称}} {{班级}} 本科生 {{姓名}}（学号：{{学号}}），积极参与「{{活动名称}}」志愿服务活动，工作认真负责、圆满完成既定服务任务，核定志愿服务时长 {{志愿时长}} 小时。',
      '特发此证，以资鼓励。',
      '证明编号：{{编号}}\n核定人：{{签发人}}\n{{学院名称}}青年志愿者协会\n{{今日中文日期}}'
    ]
  },
  {
    id: 'tpl_honor_cert',
    name: '活动获奖荣誉证书',
    category: '获奖证书',
    filePattern: '荣誉证书_{{班级}}_{{姓名}}_{{获奖等级}}',
    title: '荣 誉 证 书',
    body: [
      '{{姓名}} 同学（{{班级}}，学号：{{学号}}）：',
      '在 {{学院名称}} 举办的「{{活动名称}}」中，表现优异、成绩突出，荣获「{{获奖等级}}」。',
      '特发此证，以资鼓励！',
      '证书编号：{{编号}}\n{{学院名称}}学生工作办公室\n{{今日中文日期}}'
    ]
  },
  {
    id: 'tpl_academic_warn',
    name: '本科生学业预警告知书',
    category: '学业帮扶',
    filePattern: '学业预警告知书_{{班级}}_{{学号}}_{{姓名}}',
    title: '本科生学业预警告知书',
    body: [
      '{{姓名}} 同学（{{年级}} {{班级}}，学号：{{学号}}）及家长：',
      '根据学校本科生学籍管理与学业预警实施办法，经核查你本阶段修读成绩，现向你发出学业预警提示：{{事由}}。',
      '请你高度重视学业进度，自收到本告知书起 3 个工作日内主动联系班主任与辅导员（{{签发人}}）制定个人学业帮扶计划，合理安排重修与补考，切实避免影响正常毕业。',
      '学生本人签收：______________    家长知情确认：______________\n{{学院名称}}学生工作办公室\n{{今日中文日期}}'
    ]
  }
];

/**
 * Replace `{{key}}` placeholders inside a single OOXML `<w:p>...</w:p>` paragraph safely,
 * even when Microsoft Word / WPS split a placeholder across multiple `<w:r><w:t>` runs!
 */
function replacePlaceholdersInParagraphXml(paraXml, dataMap) {
  const tMatches = [];
  const tRe = /(<w:t(?:\s+[^>]*)?>)([\s\S]*?)(<\/w:t>)/g;
  let m;
  while ((m = tRe.exec(paraXml)) !== null) {
    tMatches.push({
      start: m.index,
      end: m.index + m[0].length,
      openTag: m[1],
      text: m[2],
      closeTag: m[3]
    });
  }
  if (!tMatches.length) return paraXml;

  // Unescape minimal XML entities for reliable placeholder detection
  const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const plainParts = tMatches.map(tm => unesc(tm.text));
  const fullText = plainParts.join('');
  if (!fullText.includes('{{')) return paraXml;

  const phRe = /\{\{([^{}]+)\}\}/g;
  const replacements = [];
  let pm;
  while ((pm = phRe.exec(fullText)) !== null) {
    const key = pm[1].trim();
    if (Object.prototype.hasOwnProperty.call(dataMap, key)) {
      replacements.push({
        start: pm.index,
        end: pm.index + pm[0].length,
        value: String(dataMap[key] == null ? '' : dataMap[key])
      });
    }
  }
  if (!replacements.length) return paraXml;

  // Map each character index in fullText back to (partIndex, charOffset)
  const partRanges = [];
  let cursor = 0;
  for (let i = 0; i < plainParts.length; i++) {
    partRanges.push({ start: cursor, end: cursor + plainParts[i].length });
    cursor += plainParts[i].length;
  }

  // Apply replacements from right to left so offsets remain stable
  const nextParts = plainParts.slice();
  for (let rIdx = replacements.length - 1; rIdx >= 0; rIdx--) {
    const rep = replacements[rIdx];
    const firstPart = partRanges.findIndex(pr => rep.start >= pr.start && rep.start < pr.end);
    const lastPart = partRanges.findIndex(pr => rep.end > pr.start && rep.end <= pr.end);
    if (firstPart < 0 || lastPart < 0) continue;
    const startOff = rep.start - partRanges[firstPart].start;
    const endOff = rep.end - partRanges[lastPart].start;

    if (firstPart === lastPart) {
      const s = nextParts[firstPart];
      nextParts[firstPart] = s.slice(0, startOff) + rep.value + s.slice(endOff);
    } else {
      const sFirst = nextParts[firstPart];
      const sLast = nextParts[lastPart];
      nextParts[firstPart] = sFirst.slice(0, startOff) + rep.value;
      for (let k = firstPart + 1; k < lastPart; k++) nextParts[k] = '';
      nextParts[lastPart] = sLast.slice(endOff);
    }
  }

  // Rebuild paragraph XML preserving every run property & XML attribute
  let out = '';
  let lastPos = 0;
  for (let i = 0; i < tMatches.length; i++) {
    const tm = tMatches[i];
    out += paraXml.slice(lastPos, tm.start);
    const open = tm.openTag.includes('xml:space') ? tm.openTag : '<w:t xml:space="preserve">';
    out += open + xmlEsc(nextParts[i]) + tm.closeTag;
    lastPos = tm.end;
  }
  out += paraXml.slice(lastPos);
  return out;
}

function replacePlaceholdersInXml(xmlStr, dataMap) {
  return String(xmlStr || '').replace(/<w:p\b[\s\S]*?<\/w:p>/g, para => replacePlaceholdersInParagraphXml(para, dataMap));
}

function buildDocxFromTemplateBuffer(templateDocxBuf, dataMap = {}) {
  const entries = fileEngine.parseZipEntries(templateDocxBuf);
  if (!entries.length) throw new Error('无效的 .docx 模板文件（无法解析 ZIP 结构）');
  const outEntries = entries.map(ent => {
    const raw = fileEngine.readZipEntry(templateDocxBuf, ent.name);
    if (/^word\/(document|header\d*|footer\d*)\.xml$/i.test(ent.name)) {
      const updated = replacePlaceholdersInXml(raw.toString('utf8'), dataMap);
      return { name: ent.name, data: Buffer.from(updated, 'utf8') };
    }
    return { name: ent.name, data: raw };
  });
  return fileEngine.buildZipBuffer(outEntries);
}

function renderStudentTokenMap(student = {}, extra = {}, seq = 1) {
  const today = localDateStr();
  const dormFull = student.dorm || [student.dormBuilding, student.dormRoom, student.dormBed].filter(Boolean).join('-');
  const padSeq = String(seq).padStart(3, '0');
  const year = today.slice(0, 4);
  return Object.assign({
    '姓名': student.n || student.name || '',
    '学号': student.sid || '',
    '年级': student.grade || '',
    '班级': student.cls || '',
    '性别': student.gender || '',
    '联系方式': student.phone || '',
    '手机号': student.phone || '',
    '宿舍': dormFull || '',
    '身份证号': student.idCard || '',
    '家长电话': student.parentPhone || '',
    '政治面貌': student.politics || '',
    '生源地': student.origin || '',
    '职务': extra.role || student.type || '学生骨干',
    '学院名称': extra.collegeName || '计算机与信息学院',
    '活动名称': extra.activityTitle || '学院专项活动',
    '事由': extra.reason || '校内业务办理',
    '签发人': extra.issuer || '辅导员老师',
    '志愿时长': String(extra.volunteerHours || '4'),
    '获奖等级': extra.awardLevel || '优秀奖',
    '编号': extra.serialPrefix ? `${extra.serialPrefix}-${padSeq}` : `CW${year}-${padSeq}`,
    '序号': padSeq,
    '今日日期': today,
    '今日中文日期': cnDateStr(today)
  }, extra.customVars || {});
}

function buildBuiltinTemplateDocx(templateId, dataMap = {}) {
  const tpl = BUILTIN_DOC_TEMPLATES.find(t => t.id === templateId) || BUILTIN_DOC_TEMPLATES[0];
  const fill = str => String(str || '').replace(/\{\{([^{}]+)\}\}/g, (_, k) => {
    const key = k.trim();
    return Object.prototype.hasOwnProperty.call(dataMap, key) ? String(dataMap[key] || '') : '';
  });
  const title = fill(tpl.title);
  const content = (tpl.body || []).map(fill).join('\n\n');
  return newsEngine.buildNewsDocxBuffer({ title, content, credits: {}, images: [] }, '');
}

function batchGenerateDocxZip({ templateId = '', customTemplateBuf = null, filePattern = '', students = [], extra = {} }) {
  const list = Array.isArray(students) && students.length ? students : [{ n: '示例学生', sid: '20240001', cls: '计科2401' }];
  const tplMeta = BUILTIN_DOC_TEMPLATES.find(t => t.id === templateId);
  const pattern = String(filePattern || (tplMeta && tplMeta.filePattern) || '批量文书_{{班级}}_{{学号}}_{{姓名}}');
  const usedNames = new Set();
  const zipItems = [];

  list.forEach((stu, idx) => {
    const map = renderStudentTokenMap(stu, extra, idx + 1);
    const docxBuf = customTemplateBuf
      ? buildDocxFromTemplateBuffer(customTemplateBuf, map)
      : buildBuiltinTemplateDocx(templateId || 'tpl_enroll_cert', map);

    let stem = pattern.replace(/\{\{([^{}]+)\}\}/g, (_, k) => String(map[k.trim()] || '')).replace(/[\\/:*?"<>|]+/g, '_').replace(/_{2,}/g, '_').replace(/^_|_$/g, '') || `文档_${idx + 1}`;
    let fn = `${stem}.docx`;
    let dup = 2;
    while (usedNames.has(fn)) {
      fn = `${stem}_${dup}.docx`;
      dup++;
    }
    usedNames.add(fn);
    zipItems.push({ name: fn, data: docxBuf });
  });

  if (zipItems.length === 1) {
    return { ok: true, single: true, fileName: zipItems[0].name, buffer: zipItems[0].data, count: 1 };
  }
  return {
    ok: true,
    single: false,
    fileName: `批量套打文书_${(tplMeta && tplMeta.name) || '自定义模板'}_${list.length}份.zip`,
    buffer: fileEngine.buildZipBuffer(zipItems),
    count: zipItems.length
  };
}

/* ============================================================================
 * B4. Dormitory Inspection Photo Archiver & Illustrated Ledger
 * ==========================================================================*/
function saveDormPhotoDataUrl(dormMediaDir, dataUrl, origName = 'dorm.jpg') {
  return newsEngine.saveNewsImageDataUrl(dormMediaDir, dataUrl, origName);
}

function computeDormCoverage(dormInspections = [], students = [], monthPrefix = '') {
  const rooms = new Set();
  for (const s of (students || [])) {
    if (!s || (s.enrollStatus && s.enrollStatus !== '在籍')) continue;
    const key = [s.dormBuilding, s.dormRoom].filter(Boolean).join('-') || String(s.dorm || '').replace(/-\d+号床$/, '');
    if (key) rooms.add(key);
  }
  const visited = new Set();
  let issueCount = 0;
  for (const rec of (dormInspections || [])) {
    if (!rec) continue;
    if (monthPrefix && !String(rec.date || '').startsWith(monthPrefix)) continue;
    if (rec.roomKey) visited.add(rec.roomKey);
    if (Array.isArray(rec.hazards) && rec.hazards.some(h => h && h !== '无隐患')) issueCount++;
  }
  const totalRooms = Math.max(rooms.size, visited.size);
  return {
    totalRooms,
    visitedRooms: visited.size,
    coveragePct: totalRooms > 0 ? Math.round((visited.size / totalRooms) * 1000) / 10 : 0,
    issueCount
  };
}

function buildDormInspectionXlsx(dormInspections = [], coverage = {}) {
  const rows = (dormInspections || []).map((r, i) => [
    String(i + 1),
    r.batchName || '常规查寝',
    r.date || '',
    r.roomKey || '',
    r.hygiene || '良',
    (r.hazards || []).join('、') || '无隐患',
    (r.absentNames || []).join('、') || '全员在寝',
    r.note || '',
    r.inspector || '辅导员'
  ]);
  return fileEngine.buildXlsxBuffer([
    {
      name: '辅导员查寝走访台账',
      headers: ['序号', '查寝批次', '走访日期', '宿舍楼-房间', '卫生评级', '安全隐患排查', '晚归/缺寝学生', '整改与谈话记录', '走访人'],
      rows
    },
    {
      name: '覆盖率统计',
      headers: ['总寝室数', '已走访寝室数', '宿舍走访覆盖率', '发现隐患寝室数', '台账导出日期'],
      rows: [[String(coverage.totalRooms || 0), String(coverage.visitedRooms || 0), `${coverage.coveragePct || 0}%`, String(coverage.issueCount || 0), localDateStr()]]
    }
  ]);
}

function buildDormInspectionDocx(dormInspections = [], dormMediaDir = '', batchTitle = '辅导员深入学生宿舍走访迎检台账') {
  const images = [];
  const paragraphs = [];
  paragraphs.push(`本台账共记录宿舍实地走访 ${dormInspections.length} 间次，生成日期：${cnDateStr(localDateStr())}。`);
  dormInspections.forEach((r, idx) => {
    paragraphs.push(
      `${idx + 1}. 【${r.roomKey || '宿舍'}】走访日期：${r.date || '-'} ｜ 卫生评级：${r.hygiene || '良'} ｜ 安全情况：${(r.hazards || []).join('、') || '无隐患'} ｜ 考勤：${(r.absentNames && r.absentNames.length) ? ('缺寝：' + r.absentNames.join('、')) : '全员在寝'}${r.note ? ('。记录：' + r.note) : '。'}`
    );
    if (r.photoRelPath && dormMediaDir) {
      images.push({ relPath: r.photoRelPath, caption: `${r.roomKey || '宿舍'} 现场走访照片（${r.date || ''}）` });
      paragraphs.push(`[图${images.length}]`);
    }
  });
  return newsEngine.buildNewsDocxBuffer({
    title: batchTitle,
    content: paragraphs.join('\n\n'),
    credits: { writer: '辅导员工作台自动整理' },
    images
  }, dormMediaDir);
}

/* ============================================================================
 * B5. Campus Emergency SOP Blueprints + Auto Contact Aggregation + Incident DOCX
 * ==========================================================================*/
const EMERGENCY_SOPS = [
  {
    id: 'em_missing',
    name: '学生失联 / 夜不归宿应急处置',
    level: '紧急',
    steps: [
      '第一时间拨打学生本人手机与微信语音，并向同寝室友、班长、课任老师核实最后行踪与离校时间',
      '查看请销假系统与校园门禁/宿管登记，确认是否存在未报备外出或校外住宿情况',
      '30 分钟内仍无法取得联系的，立即致电学生家长核实去向并保持同步联动',
      '立即向学院分管党委副书记及保卫处值班室口头报告，必要时协调调取校内监控轨迹',
      '确认学生安全后立即安排面对面谈心安抚，补全返校销假及安全教育记录并撰写情况说明'
    ]
  },
  {
    id: 'em_medical',
    name: '学生突发急病 / 意外受伤送医',
    level: '特急',
    steps: [
      '立即拨打 120 急救电话及校医院值班电话，安排室友或班干就近陪同看护，切忌盲目搬动伤患',
      '辅导员火速赶往现场或医院急诊陪同，携带学生基本信息并协助开通绿色通道与垫付紧急挂号',
      '第一时间致电学生家长清晰客观告知病情与就诊医院地址，安抚家长情绪并协调赶赴',
      '同步向学院值班领导、学工部报备就诊进展，留存病历诊断证明与缴费票据以备医保/学平险理赔',
      '住院或休养期间持续跟进康复进展，办好缓考/病假手续并形成完整事件时间线存档'
    ]
  },
  {
    id: 'em_psych',
    name: '心理危机预警与紧急干预',
    level: '特急',
    steps: [
      '启动 24 小时陪伴监护机制，立即安排心理委员/室友/老师稳妥陪伴，确保学生处于绝对安全环境',
      '立即联动校心理健康教育与咨询中心专业教师介入评估，严禁刺激性指责或公开扩散隐私',
      '第一时间向学院党委副书记及学工部汇报，并尽快通知学生监护人到校共同商讨评估与就医方案',
      '如存在自伤/伤人高风险，立即联系保卫处并协同 120/专业精神卫生机构送医评估',
      '做好全程保密与时间线留痕，后续按专业评估结论落实休学就医或返校复学评估闭环'
    ]
  },
  {
    id: 'em_fire',
    name: '宿舍火情 / 停电漏水 / 设施险情',
    level: '紧急',
    steps: [
      '确保同学第一时间断电疏散至安全空旷区域，火情立即拨打 119 及校保卫处 24 小时报警电话',
      '迅速清点本楼层/本班受影响宿舍人数，核查有无人员呛烟或受伤，严禁学生返回火场取贵重物品',
      '联系宿管中心、后勤维修部及学院值班领导到场处置，配合查明原因（如违规电器/线路老化）',
      '妥善安抚受影响同学情绪并协调临时住宿与生活物资保障，及时向班级发布权威通报防谣言',
      '整理现场照片、处置时间轴与安全隐患整改清单，面向全体学生开展针对性宿舍安全教育'
    ]
  },
  {
    id: 'em_fraud',
    name: '电信网络诈骗报案与止损',
    level: '高优',
    steps: [
      '立即叮嘱学生停止一切继续转账或共享屏幕操作，第一时间拨打 96110 / 110 报警并启动银行紧急止付',
      '指导学生完整保存聊天记录、转账电子回单、对方收款账号、涉诈 App/链接截图作为警方证据',
      '陪同或协助前往属地派出所/校保卫处做笔录，同步安抚学生避免因自责产生次生心理危机',
      '核实涉案资金来源（是否涉及网贷/借同学钱），视情及时与家长沟通共同化解经济与心理压力',
      '对涉诈手法做脱敏复盘，第一时间在班级群发布反诈警示提醒防止同宿舍/同班连环受骗'
    ]
  },
  {
    id: 'em_conflict',
    name: '学生肢体冲突 / 宿舍矛盾升级',
    level: '高优',
    steps: [
      '立即赶赴现场或协同保卫处/宿管隔离当事双方，优先检查有无外伤并第一时间送医验伤处理',
      '分别单独倾听各方陈述与目击证人情况，客观记录事实经过，严禁偏听偏信或现场激化矛盾',
      '第一时间向学院分管领导汇报，涉及治安问题依法配合保卫处与派出所调查调解',
      '及时与双方家长沟通事实进展，妥善安排临时调宿隔离，防止夜间再次发生冲突',
      '依校纪校规完成批评教育/处分报批或和解协议签署，完整整理时间线说明材料归档'
    ]
  }
];

function findEmergencyContacts(studentSidOrName, students = []) {
  const key = String(studentSidOrName || '').trim();
  if (!key) return { student: null, roommates: [], classCadres: [] };
  const stu = (students || []).find(s => s && (String(s.sid || '').trim() === key || String(s.n || '').trim() === key));
  if (!stu) return { student: null, roommates: [], classCadres: [] };

  const roomKey = [stu.dormBuilding, stu.dormRoom].filter(Boolean).join('-');
  const roommates = (students || []).filter(s =>
    s && s.sid !== stu.sid && roomKey && [s.dormBuilding, s.dormRoom].filter(Boolean).join('-') === roomKey
  );
  const classCadres = (students || []).filter(s =>
    s && s.sid !== stu.sid && s.cls && s.cls === stu.cls && /班长|团支书|心理|委员|主席|干部/.test(String(s.type || '') + String(s.note || ''))
  );
  return { student: stu, roommates, classCadres };
}

function buildEmergencyReportDocx(emCase = {}, collegeName = '学院学生工作办公室') {
  const c = emCase || {};
  const timeline = Array.isArray(c.timeline) ? c.timeline : [];
  const checkedSteps = (c.steps || []).filter(s => s && s.done);
  const mergedEvents = [
    ...checkedSteps.map(s => ({ time: s.doneAt || c.occurredAt || '-', text: `[SOP核查完成] ${s.t}` })),
    ...timeline.map(t => ({ time: t.time || '-', text: `[进展记录] ${t.text}` }))
  ].sort((a, b) => String(a.time).localeCompare(String(b.time)));

  const paragraphs = [
    `一、事件基本情况`,
    `事件名称：${c.title || '突发事件处置'}（类型：${c.sopName || '校园应急处置'}，当前状态：${c.status || '处置中'}）。`,
    `发生时间：${c.occurredAt || '-'} ｜ 涉事学生：${c.studentName || '-'}（${c.studentCls || ''}，学号：${c.studentSid || '-'}）｜ 经办辅导员：${c.handler || '值班辅导员'}。`,
    `事件简述：${c.summary || '详见下方详细处置时间轴。'}`,
    `二、规范处置详细时间轴`,
    ...(mergedEvents.length
      ? mergedEvents.map((ev, i) => `${i + 1}. 【${ev.time}】${ev.text}`)
      : ['（暂未录入时间轴节点）']),
    `三、当前结果与后续跟进措施`,
    c.outcome || '涉事学生当前情况稳定，学院将持续做好家校协同、安全教育与心理关怀跟进。',
    `特此说明。`,
    `${collegeName}\n经办人：${c.handler || '辅导员'}\n${cnDateStr(localDateStr())}`
  ];

  return newsEngine.buildNewsDocxBuffer({
    title: `关于「${c.title || '突发事件'}」处置经过的情况说明`,
    content: paragraphs.join('\n\n'),
    credits: {},
    images: []
  }, '');
}

/* ============================================================================
 * B6. Important Notice Digital Acknowledgement
 * ==========================================================================*/
function recordNoticeAck(noticeObj, student, ip = '') {
  if (!noticeObj || typeof noticeObj !== 'object') return { ok: false, error: '无效的通知签收任务' };
  if (!Array.isArray(noticeObj.acks)) noticeObj.acks = [];
  const sid = String(student.sid || '').trim();
  const name = String(student.n || student.name || '').trim();
  if (!sid || !name) return { ok: false, error: '请填写学号与姓名' };
  const dup = noticeObj.acks.find(a => a.sid === sid);
  if (dup) return { ok: true, duplicate: true, ack: dup, total: noticeObj.acks.length };
  const ack = {
    id: 'ack_' + Date.now().toString(36) + '_' + crypto.randomBytes(2).toString('hex'),
    sid,
    n: name,
    cls: student.cls || '',
    grade: student.grade || '',
    signedAt: nowStamp(),
    ip: String(ip || '').slice(0, 64)
  };
  noticeObj.acks.push(ack);
  return { ok: true, duplicate: false, ack, total: noticeObj.acks.length };
}

function buildNoticeAckXlsx(noticeObj, students = []) {
  const acks = Array.isArray(noticeObj && noticeObj.acks) ? noticeObj.acks : [];
  const ackMap = new Map(acks.map(a => [String(a.sid).trim(), a]));
  const activeStudents = (students || []).filter(s => s && (!s.enrollStatus || s.enrollStatus === '在籍'));
  const unsigned = activeStudents.filter(s => !ackMap.has(String(s.sid).trim()));

  const signedRows = acks.map((a, i) => [
    String(i + 1), a.grade || '', a.cls || '', a.sid || '', a.n || '', a.signedAt || '', '本人已阅读知悉并承诺遵守'
  ]);
  const unsignedRows = unsigned.map((s, i) => [
    String(i + 1), s.grade || '', s.cls || '', s.sid || '', s.n || '', s.phone || '', '未签收'
  ]);
  return fileEngine.buildXlsxBuffer([
    { name: '已签收确认单', headers: ['序号', '年级', '班级', '学号', '姓名', '电子签收时间', '确认声明'], rows: signedRows },
    { name: '尚未签收名单', headers: ['序号', '年级', '班级', '学号', '姓名', '联系方式', '状态'], rows: unsignedRows }
  ]);
}

module.exports = {
  parseGradesMatrix,
  parseGradesFromFile,
  analyzeAcademicWarnings,
  buildParentWarningMessage,
  buildAcademicWarningXlsx,
  maskNamePublic,
  maskSidPublic,
  computeAwardRanking,
  buildAwardInternalXlsx,
  buildAwardPublicXlsx,
  buildAwardPublicDocx,
  BUILTIN_DOC_TEMPLATES,
  replacePlaceholdersInXml,
  buildDocxFromTemplateBuffer,
  renderStudentTokenMap,
  buildBuiltinTemplateDocx,
  batchGenerateDocxZip,
  saveDormPhotoDataUrl,
  computeDormCoverage,
  buildDormInspectionXlsx,
  buildDormInspectionDocx,
  EMERGENCY_SOPS,
  findEmergencyContacts,
  buildEmergencyReportDocx,
  recordNoticeAck,
  buildNoticeAckXlsx
};
