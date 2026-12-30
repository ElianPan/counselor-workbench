/**
 * activityOpsEngine.js — v1.0.5 Full-Lifecycle Activity Operations Engine
 *
 * Modules:
 *  A1. 8 University Activity SOP Blueprints + Reverse Milestone Scheduling (T-14..T+2) & Material/Venue Ledger
 *  A2. Activity Online Enrollment with Capacity Limit, Auto-Waitlist Promotion, Smart Grouping & Insurance XLSX
 *  A4. On-Site Control Center: 15s Anti-Proxy HMAC Dynamic Check-in, Fair Random Draw, Judge Mobile Scoring (Trimmed Mean)
 *  A5. Single-Activity Expense & 3-Piece Invoice Ledger (Invoice + Payment + Detail) + Financial Export ZIP
 *  A6. Second-Class / Comprehensive Credit Auto-Settlement (4-Table Cross-Join + No-Show Detection)
 *  A7. Anonymous Satisfaction Survey Aggregation + One-Click Inspection Archive Mega-ZIP (01_..07_)
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const fileEngine = require('./fileEngine');
const newsEngine = require('./newsEngine');

const SOP_BLUEPRINTS = [
  {
    id: 'sop_gala',
    name: '大型文艺晚会 / 迎新晚会',
    desc: '覆盖节目意识形态审查、礼堂联调、消防安保报备、桌签物料、赛后新闻与报销全流程',
    defaultMaterials: [
      { name: '舞台音响及无线话筒（含备用电池）', qty: 4, unit: '套', price: 0, owner: '文艺部' },
      { name: '领导与评委双面折叠桌签', qty: 12, unit: '张', price: 2, owner: '办公室' },
      { name: '矿泉水与幕后工作餐', qty: 3, unit: '箱', price: 36, owner: '生活权益部' },
      { name: '现场引导荧光棒/手牌与横幅', qty: 1, unit: '批', price: 280, owner: '宣传部' }
    ],
    steps: [
      { offsetDays: -14, t: '完成活动策划案定稿、预算立项及大礼堂/报告厅场地借用申请' },
      { offsetDays: -10, t: '完成节目单初审、主持人选拔与意识形态内容把关' },
      { offsetDays: -7, t: '向保卫处提交大型活动安全预案，发布观众在线报名码并启动物资采买' },
      { offsetDays: -3, t: '组织第一次带妆彩排，核对灯光/音响/背景大屏素材与领导嘉宾名单' },
      { offsetDays: -1, t: '完成全流程合成联排，打印领导桌签、工作人员胸牌并测试现场防代签签到码' },
      { offsetDays: 0, t: '提前 2 小时到场布场检票，安排专人摄影采风与应急秩序维护' },
      { offsetDays: 1, t: '导出签到与二课学分表，24 小时内在「新闻宣传工坊」完成官微与官网发稿' },
      { offsetDays: 3, t: '收齐全部发票+支付截图+购物明细三件套，归还借用物资并打包迎检结项包' }
    ]
  },
  {
    id: 'sop_contest',
    name: '学科竞赛 / 演讲辩论 / 评奖答辩',
    desc: '含报名分组、公平抽签顺序、评委手机打分去极值算分、双段倒计时与获奖公示',
    defaultMaterials: [
      { name: '评委席桌签与评分笔', qty: 7, unit: '套', price: 5, owner: '学习学术部' },
      { name: '翻页激光笔与备用电池', qty: 2, unit: '支', price: 0, owner: '技术组' },
      { name: '获奖荣誉证书封面与内芯', qty: 20, unit: '份', price: 12, owner: '办公室' }
    ],
    steps: [
      { offsetDays: -10, t: '发布竞赛/答辩通知并开启手机在线报名与申报材料提交通道' },
      { offsetDays: -5, t: '确认评委老师名单（核对标准职务）并配置现场评委打分维度权重' },
      { offsetDays: -2, t: '审核参赛材料并通过「现场大屏」完成公平随机抽签锁定出场顺序' },
      { offsetDays: -1, t: '收齐并逐一测试选手答辩 PPT/视频，调试控场大屏倒计时与评委扫码端' },
      { offsetDays: 0, t: '开展现场答辩与评委实时打分，大屏公布去极值最终排名并合影留念' },
      { offsetDays: 1, t: '导出获奖名单与二课加分表，批量生成荣誉证书并完成宣传稿三审三校' },
      { offsetDays: 3, t: '完成活动经费决算归档并一键打包结项材料' }
    ]
  },
  {
    id: 'sop_lecture',
    name: '学术讲座 / 名师讲坛 / 生涯报告',
    desc: '含主讲人背景与课件核验、限流报名防抢票冲突、签到核销与讲座报道',
    defaultMaterials: [
      { name: '主讲嘉宾桌签与茶水', qty: 2, unit: '套', price: 10, owner: '学术部' },
      { name: '讲座宣传易拉宝/海报', qty: 2, unit: '幅', price: 90, owner: '宣传部' },
      { name: '嘉宾感谢信与学院文创伴手礼', qty: 1, unit: '份', price: 120, owner: '办公室' }
    ],
    steps: [
      { offsetDays: -10, t: '落实主讲嘉宾时间、讲题简介及校外专家进校报备与课件意识形态初审' },
      { offsetDays: -5, t: '借用报告厅、制作预告海报并开启限流在线报名（含候补排队）' },
      { offsetDays: -1, t: '提醒报名同学准时参会，测试投影幕布、麦克风及防代签动态签到二维码' },
      { offsetDays: 0, t: '提前迎候嘉宾，开启现场签到与互动提问记录，拍摄全景及特写配图' },
      { offsetDays: 1, t: '结算二课学分并揪出报名未到名单，撰写讲座新闻稿与简报' },
      { offsetDays: 3, t: '办理专家劳务费/交通费报销三件套并归档结项' }
    ]
  },
  {
    id: 'sop_volunteer',
    name: '校外志愿服务 / 社会实践',
    desc: '强安全闭环：全员意外险投保表、车次分组、安全承诺签收与志愿时长证明',
    defaultMaterials: [
      { name: '学院志愿服务队旗与马甲', qty: 30, unit: '套', price: 0, owner: '青年志愿者协会' },
      { name: '便携急救包与饮用水', qty: 2, unit: '套', price: 85, owner: '后勤组' },
      { name: '出征合影横幅', qty: 1, unit: '条', price: 60, owner: '宣传部' }
    ],
    steps: [
      { offsetDays: -10, t: '对接实践基地/社区需求，明确服务岗位、安全预案及学院出行审批' },
      { offsetDays: -5, t: '开放岗位限流报名，一键导出带全套信息《意外险投保名单.xlsx》完成投保' },
      { offsetDays: -2, t: '召开行前安全培训会，发送「重要通知电子签收码」完成全员安全承诺签收' },
      { offsetDays: -1, t: '按大巴车次/岗位自动分组并明确每组组长，清点队旗马甲与急救包' },
      { offsetDays: 0, t: '出发前集合点名签到，全程留存带队影像与返校人数清点报平安' },
      { offsetDays: 2, t: '汇总志愿时长并一键批量生成《志愿服务时长证明.docx》，归还队旗马甲' },
      { offsetDays: 3, t: '完成志愿实践宣传报道、交通/物料发票报销与迎检结项归档' }
    ]
  },
  {
    id: 'sop_class_meeting',
    name: '主题班会 / 主题团日活动',
    desc: '贴合日常思想引领、安全教育、防诈教育与学风建设班团日标准流程',
    defaultMaterials: [
      { name: '主题班会 PPT 与警示教育短片', qty: 1, unit: '套', price: 0, owner: '团支书' },
      { name: '活动横幅或黑板主题板书', qty: 1, unit: '项', price: 0, owner: '宣传委员' }
    ],
    steps: [
      { offsetDays: -5, t: '确定班会/团日主题、核心议题及发言学生代表名单' },
      { offsetDays: -2, t: '借用多媒体教室，审核班委制作的演示文稿与互动环节' },
      { offsetDays: 0, t: '开启 15 秒动态防代签扫码点名，记录发言要点并拍摄全班参与照片' },
      { offsetDays: 1, t: '跟进缺勤同学情况，将班会记录转化为团日新闻快讯并归档' }
    ]
  },
  {
    id: 'sop_sports',
    name: '院运会 / 趣味体育赛事',
    desc: '含分项目限流报名、意外险名单、赛程抽签、医疗后勤与战报快讯',
    defaultMaterials: [
      { name: '秒表、发令哨与记分牌', qty: 6, unit: '套', price: 0, owner: '体育部' },
      { name: '云南白药喷雾、冰袋、创可贴急救箱', qty: 2, unit: '箱', price: 110, owner: '生活部' },
      { name: '运动饮料与奖品奖牌', qty: 1, unit: '批', price: 450, owner: '办公室' }
    ],
    steps: [
      { offsetDays: -12, t: '落实操场/体育馆场地审批、竞赛规程与裁判志愿者招募' },
      { offsetDays: -6, t: '开放分项目报名并核验参赛学生健康状况，导出意外险投保名单' },
      { offsetDays: -2, t: '使用随机抽签确定对战分组与赛道，备齐医疗急救物资与饮用水' },
      { offsetDays: 0, t: '赛前检录签到、提醒热身防拉伤，实时汇总成绩并现场颁奖' },
      { offsetDays: 1, t: '归还体育器材，发布赛场图文战报并结算二课学分与经费报销' }
    ]
  },
  {
    id: 'sop_career',
    name: '就业宣讲 / 企业双选会',
    desc: '含用人单位入校报备、展位桌签、简历投递引导与就业反馈统计',
    defaultMaterials: [
      { name: '用人单位展位桌签与指引立牌', qty: 25, unit: '个', price: 8, owner: '就业服务部' },
      { name: '企业签到表与毕业生求职指南手册', qty: 1, unit: '批', price: 160, owner: '办公室' }
    ],
    steps: [
      { offsetDays: -14, t: '确认参会企业资质、岗位清单与宣讲时间，完成进校车辆与场地报备' },
      { offsetDays: -5, t: '向毕业班发布岗位汇总与报名预约码，导出企业桌签并提前排版打印' },
      { offsetDays: -1, t: '完成展位布置、指示牌摆放与学生志愿者一对一企业对接排班' },
      { offsetDays: 0, t: '组织毕业生有序入场签到投递，收集企业与学生匿名满意度反馈' },
      { offsetDays: 2, t: '汇总就业意向数据、撰写双选会官网通稿并完成结项归档' }
    ]
  },
  {
    id: 'sop_award',
    name: '学院表彰大会 / 学风颁奖礼',
    desc: '含受表彰学生名单核对、领导颁奖顺序、证书批量套打与榜样宣传',
    defaultMaterials: [
      { name: '颁奖托盘、红绸与礼仪手套', qty: 4, unit: '套', price: 0, owner: '礼仪队' },
      { name: '荣誉证书与获奖喜报', qty: 50, unit: '份', price: 10, owner: '学工办' },
      { name: '前排嘉宾席位桌签', qty: 10, unit: '张', price: 2, owner: '办公室' }
    ],
    steps: [
      { offsetDays: -10, t: '复核全部受表彰集体与个人公示无异议名单，起草颁奖词与大会议程' },
      { offsetDays: -5, t: '批量套打全部荣誉证书/聘书并逐份核对姓名学号无误，确认出席领导排位' },
      { offsetDays: -1, t: '打印前排领导桌签，组织获奖代表与礼仪队走台彩排并测试颁奖音乐' },
      { offsetDays: 0, t: '组织全员扫码签到入场、有序颁奖合影，做好高光瞬间摄影记录' },
      { offsetDays: 1, t: '在「新闻宣传工坊」完成表彰推文三审三校发布，并同步归档结项包' }
    ]
  }
];

function pad2(n) { return String(n).padStart(2, '0'); }
function addDaysIso(baseIso, deltaDays) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(baseIso || ''));
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
  d.setDate(d.getDate() + Number(deltaDays || 0));
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function nowStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
function uid(prefix = 'op') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

/* ---------------- A1. SOP Reverse Milestone Generation ---------------- */
function generateSopChecklist(blueprintId, eventDateStr, customBlueprints = []) {
  const all = [...SOP_BLUEPRINTS, ...(Array.isArray(customBlueprints) ? customBlueprints : [])];
  const bp = all.find(b => b.id === blueprintId);
  if (!bp) return { ok: false, error: '未找到指定 SOP 模板' };
  const baseDate = /^\d{4}-\d{2}-\d{2}$/.test(String(eventDateStr || ''))
    ? eventDateStr
    : addDaysIso('', 14);
  const steps = (bp.steps || []).map((st, idx) => ({
    id: uid('ck'),
    t: `[${st.offsetDays === 0 ? '当天' : (st.offsetDays < 0 ? 'T' + st.offsetDays : 'T+' + st.offsetDays)}] ${st.t}`,
    done: false,
    due: addDaysIso(baseDate, st.offsetDays),
    owner: st.owner || '',
    sopOrder: idx + 1
  }));
  const materials = (bp.defaultMaterials || []).map(m => ({
    id: uid('mat'),
    name: m.name || '',
    qty: Number(m.qty || 1),
    unit: m.unit || '件',
    price: Number(m.price || 0),
    owner: m.owner || '',
    venue: m.venue || '',
    status: '待准备'
  }));
  return { ok: true, blueprint: bp, baseDate, steps, materials };
}

/* ---------------- A2. Activity Enrollment (Capacity + Auto-Waitlist + Smart Grouping) ---------------- */
function ensureActivityOps(act) {
  if (!act || typeof act !== 'object') return {};
  if (!act.ops || typeof act.ops !== 'object') act.ops = {};
  const ops = act.ops;
  if (!ops.enroll || typeof ops.enroll !== 'object') {
    ops.enroll = {
      enabled: false,
      code: 'EN' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      capacity: 60,
      allowWaitlist: true,
      allowCancel: true,
      customFields: ['意向岗位/备注'],
      entries: []
    };
  }
  if (!Array.isArray(ops.enroll.entries)) ops.enroll.entries = [];
  if (!Array.isArray(ops.materials)) ops.materials = [];
  if (!ops.checkin || typeof ops.checkin !== 'object') {
    ops.checkin = {
      enabled: false,
      code: 'CK' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      secret: crypto.randomBytes(16).toString('hex'),
      rotateSec: 15,
      records: []
    };
  }
  if (!ops.checkin.secret) ops.checkin.secret = crypto.randomBytes(16).toString('hex');
  if (!Array.isArray(ops.checkin.records)) ops.checkin.records = [];
  if (!ops.draw || typeof ops.draw !== 'object') ops.draw = { locked: false, drawnAt: '', order: [] };
  if (!ops.judge || typeof ops.judge !== 'object') {
    ops.judge = {
      enabled: false,
      code: 'JG' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      trimExtremes: true,
      criteria: [
        { id: 'c1', name: '主题内容', max: 40 },
        { id: 'c2', name: '表达台风', max: 30 },
        { id: 'c3', name: '创新亮点', max: 30 }
      ],
      candidates: [],
      scores: []
    };
  }
  if (!Array.isArray(ops.judge.scores)) ops.judge.scores = [];
  if (!Array.isArray(ops.expenses)) ops.expenses = [];
  if (!ops.credits || typeof ops.credits !== 'object') {
    ops.credits = {
      organizerPts: 0.5,
      firstPts: 0.8,
      secondPts: 0.6,
      thirdPts: 0.4,
      attendeePts: 0.2,
      noShowPenalty: -0.2,
      staffSids: []
    };
  }
  if (!ops.survey || typeof ops.survey !== 'object') {
    ops.survey = {
      enabled: false,
      code: 'SV' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      responses: []
    };
  }
  if (!Array.isArray(ops.survey.responses)) ops.survey.responses = [];
  return ops;
}

function submitActivityEnrollment(act, student, extraAnswers = {}) {
  const ops = ensureActivityOps(act);
  const en = ops.enroll;
  const sid = String(student.sid || '').trim();
  const name = String(student.n || student.name || '').trim();
  if (!sid || !name) return { ok: false, error: '学号与姓名不能为空' };

  const existing = en.entries.find(e => e.sid === sid && e.status !== 'canceled');
  if (existing) {
    existing.answers = Object.assign({}, existing.answers || {}, extraAnswers || {});
    existing.updatedAt = nowStamp();
    return { ok: true, updated: true, entry: existing, status: existing.status };
  }

  const confirmedCount = en.entries.filter(e => e.status === 'confirmed').length;
  const cap = Number(en.capacity || 0);
  let status = 'confirmed';
  if (cap > 0 && confirmedCount >= cap) {
    if (!en.allowWaitlist) {
      return { ok: false, error: `本次活动报名名额已满（上限 ${cap} 人），暂未开启候补队列。` };
    }
    status = 'waitlist';
  }

  const entry = {
    id: uid('en'),
    sid,
    n: name,
    cls: student.cls || '',
    grade: student.grade || '',
    gender: student.gender || '',
    phone: student.phone || '',
    status,
    group: '',
    answers: extraAnswers || {},
    createdAt: nowStamp(),
    updatedAt: nowStamp()
  };
  en.entries.push(entry);
  return {
    ok: true,
    updated: false,
    entry,
    status,
    waitlistRank: status === 'waitlist' ? en.entries.filter(e => e.status === 'waitlist').length : 0
  };
}

function cancelActivityEnrollment(act, sid) {
  const ops = ensureActivityOps(act);
  const en = ops.enroll;
  const hit = en.entries.find(e => e.sid === String(sid || '').trim() && e.status !== 'canceled');
  if (!hit) return { ok: false, error: '未找到该学号的生效报名记录' };
  const wasConfirmed = hit.status === 'confirmed';
  hit.status = 'canceled';
  hit.canceledAt = nowStamp();

  let promoted = null;
  if (wasConfirmed) {
    const cap = Number(en.capacity || 0);
    const curConfirmed = en.entries.filter(e => e.status === 'confirmed').length;
    if (cap <= 0 || curConfirmed < cap) {
      const nextWait = en.entries.find(e => e.status === 'waitlist');
      if (nextWait) {
        nextWait.status = 'confirmed';
        nextWait.promotedAt = nowStamp();
        promoted = nextWait;
      }
    }
  }
  return { ok: true, canceled: hit, promoted };
}

function autoGroupEnrollments(act, { groupCount = 4, strategy = 'balanced_gender', prefix = '第', suffix = '组' } = {}) {
  const ops = ensureActivityOps(act);
  const active = ops.enroll.entries.filter(e => e.status === 'confirmed');
  const k = Math.max(1, Math.min(50, Number(groupCount || 4)));
  if (!active.length) return { ok: false, error: '暂无已确认报名学生可分组' };

  const list = active.slice();
  if (strategy === 'balanced_gender') {
    list.sort((a, b) => String(a.gender || '').localeCompare(String(b.gender || '')) || String(a.grade || '').localeCompare(String(b.grade || '')));
  } else if (strategy === 'mix_grade') {
    list.sort((a, b) => String(a.grade || '').localeCompare(String(b.grade || '')) || String(a.cls || '').localeCompare(String(b.cls || '')));
  } else if (strategy === 'by_class') {
    list.sort((a, b) => String(a.cls || '').localeCompare(String(b.cls || '')) || String(a.sid || '').localeCompare(String(b.sid || '')));
  }

  const buckets = Array.from({ length: k }, (_, i) => ({ name: `${prefix}${i + 1}${suffix}`, members: [] }));
  if (strategy === 'by_class') {
    const per = Math.ceil(list.length / k);
    list.forEach((m, i) => {
      const gIdx = Math.min(k - 1, Math.floor(i / per));
      m.group = buckets[gIdx].name;
      buckets[gIdx].members.push(m);
    });
  } else {
    // Snake draft guarantees balanced gender & grade across groups
    list.forEach((m, i) => {
      const row = Math.floor(i / k);
      const col = i % k;
      const gIdx = row % 2 === 0 ? col : (k - 1 - col);
      m.group = buckets[gIdx].name;
      buckets[gIdx].members.push(m);
    });
  }
  return { ok: true, groupCount: k, buckets };
}

function buildInsuranceXlsxBuffer(act, studentsList = []) {
  const ops = ensureActivityOps(act);
  const stuMap = new Map();
  for (const s of (studentsList || [])) {
    if (s && s.sid) stuMap.set(String(s.sid).trim(), s);
  }
  const confirmed = ops.enroll.entries.filter(e => e.status === 'confirmed');
  const rows = confirmed.map((e, i) => {
    const s = stuMap.get(String(e.sid).trim()) || {};
    return [
      String(i + 1),
      e.group || '未分组',
      s.grade || e.grade || '',
      s.cls || e.cls || '',
      e.sid || '',
      s.n || e.n || '',
      s.gender || e.gender || '',
      s.idCard || '',
      s.phone || e.phone || '',
      s.parentPhone || '',
      e.createdAt || ''
    ];
  });
  return fileEngine.buildXlsxBuffer([
    {
      name: '活动意外险投保名单',
      headers: ['序号', '分组/车次', '年级', '班级', '学号', '姓名', '性别', '身份证号（投保必填）', '本人手机', '紧急联系人/家长电话', '报名时间'],
      rows
    }
  ]);
}

/* ---------------- A4. 15s Anti-Proxy Dynamic Check-in & Fair Draw & Judge Trimmed Mean ---------------- */
function generateCheckinToken(secret, rotateSec = 15, nowMs = Date.now()) {
  const step = Math.max(5, Number(rotateSec || 15));
  const bucket = Math.floor(nowMs / 1000 / step);
  const sig = crypto.createHmac('sha256', String(secret || 'wb')).update(String(bucket)).digest('hex').slice(0, 12);
  const remainSec = step - (Math.floor(nowMs / 1000) % step);
  return { token: `${bucket}.${sig}`, bucket, rotateSec: step, remainSec };
}

function verifyCheckinToken(secret, tokenStr, rotateSec = 15, nowMs = Date.now()) {
  const parts = String(tokenStr || '').split('.');
  if (parts.length !== 2) return { ok: false, error: '签到二维码无效，请重新扫描大屏实时二维码' };
  const bucket = Number(parts[0]);
  const sig = parts[1];
  if (!Number.isInteger(bucket)) return { ok: false, error: '签到令牌格式错误' };
  const step = Math.max(5, Number(rotateSec || 15));
  const curBucket = Math.floor(nowMs / 1000 / step);
  // Allow current window & previous window (15s~30s max freshness) to protect weak Wi-Fi while blocking screenshot sharing
  if (Math.abs(curBucket - bucket) > 1) {
    return { ok: false, error: '该二维码已过期（防代签机制每 15 秒刷新），请扫描大屏最新二维码' };
  }
  const expected = crypto.createHmac('sha256', String(secret || 'wb')).update(String(bucket)).digest('hex').slice(0, 12);
  if (sig !== expected) return { ok: false, error: '签到二维码校验失败，请扫描现场大屏二维码' };
  return { ok: true, bucket };
}

function recordActivityCheckin(act, student, { token, bypassToken = false, nowMs = Date.now(), ip = '' } = {}) {
  const ops = ensureActivityOps(act);
  const ck = ops.checkin;
  if (!bypassToken) {
    const v = verifyCheckinToken(ck.secret, token, ck.rotateSec || 15, nowMs);
    if (!v.ok) return v;
  }
  const sid = String(student.sid || '').trim();
  const name = String(student.n || student.name || '').trim();
  if (!sid || !name) return { ok: false, error: '请输入学号与姓名' };
  const dup = ck.records.find(r => r.sid === sid);
  if (dup) {
    return { ok: true, duplicate: true, record: dup, total: ck.records.length };
  }
  const rec = {
    id: uid('ckr'),
    sid,
    n: name,
    cls: student.cls || '',
    grade: student.grade || '',
    checkedAt: nowStamp(),
    ip: String(ip || '').slice(0, 64)
  };
  ck.records.push(rec);
  return { ok: true, duplicate: false, record: rec, total: ck.records.length };
}

function drawRandomOrder(items = []) {
  const arr = (items || []).map(x => (typeof x === 'string' ? { id: x, label: x } : Object.assign({}, x)));
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  const order = arr.map((item, idx) => Object.assign({}, item, { drawNo: idx + 1 }));
  return {
    ok: true,
    drawnAt: nowStamp(),
    auditHash: crypto.createHash('sha256').update(JSON.stringify(order.map(o => o.label || o.n || o.id)) + Date.now()).digest('hex').slice(0, 12),
    order
  };
}

function recordJudgeScore(act, { judgeName, candidateId, scores = {}, comment = '' }) {
  const ops = ensureActivityOps(act);
  const jg = ops.judge;
  const jName = String(judgeName || '').trim();
  const cId = String(candidateId || '').trim();
  if (!jName || !cId) return { ok: false, error: '请填写评委姓名并选择打分选手' };
  const criteria = Array.isArray(jg.criteria) && jg.criteria.length ? jg.criteria : [{ id: 'total', name: '综合分', max: 100 }];

  const cleanScores = {};
  let total = 0;
  for (const c of criteria) {
    const raw = Number(scores[c.id]);
    const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(Number(c.max || 100), raw)) : 0;
    cleanScores[c.id] = Math.round(clamped * 100) / 100;
    total += cleanScores[c.id];
  }
  total = Math.round(total * 100) / 100;

  let hit = jg.scores.find(s => s.judgeName === jName && s.candidateId === cId);
  if (hit) {
    hit.scores = cleanScores;
    hit.total = total;
    hit.comment = String(comment || '').slice(0, 200);
    hit.updatedAt = nowStamp();
  } else {
    hit = {
      id: uid('js'),
      judgeName: jName,
      candidateId: cId,
      scores: cleanScores,
      total,
      comment: String(comment || '').slice(0, 200),
      updatedAt: nowStamp()
    };
    jg.scores.push(hit);
  }
  return { ok: true, entry: hit, leaderboard: computeJudgeLeaderboard(act) };
}

function computeJudgeLeaderboard(act) {
  const ops = ensureActivityOps(act);
  const jg = ops.judge;
  const trim = jg.trimExtremes !== false;
  const cands = Array.isArray(jg.candidates) && jg.candidates.length
    ? jg.candidates
    : (ops.draw && Array.isArray(ops.draw.order) && ops.draw.order.length
      ? ops.draw.order.map(o => ({ id: o.id || o.sid || o.label, name: o.n || o.label, cls: o.cls || '', sid: o.sid || '', drawNo: o.drawNo }))
      : ops.enroll.entries.filter(e => e.status === 'confirmed').map((e, i) => ({ id: e.sid, name: e.n, cls: e.cls, sid: e.sid, drawNo: i + 1 })));

  const rows = cands.map((cand, idx) => {
    const cId = String(cand.id || cand.sid || cand.name || idx);
    const list = jg.scores.filter(s => String(s.candidateId) === cId);
    const totals = list.map(s => Number(s.total || 0)).sort((a, b) => a - b);
    let finalScore = 0;
    let droppedMin = null;
    let droppedMax = null;
    let trimmed = false;
    if (totals.length >= 3 && trim) {
      droppedMin = totals[0];
      droppedMax = totals[totals.length - 1];
      const mid = totals.slice(1, -1);
      finalScore = Math.round((mid.reduce((a, b) => a + b, 0) / mid.length) * 100) / 100;
      trimmed = true;
    } else if (totals.length > 0) {
      finalScore = Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 100) / 100;
    }
    return {
      candidateId: cId,
      drawNo: cand.drawNo || idx + 1,
      sid: cand.sid || '',
      name: cand.name || cand.n || cId,
      cls: cand.cls || '',
      judgeCount: list.length,
      trimmed,
      droppedMin,
      droppedMax,
      finalScore,
      details: list
    };
  });

  rows.sort((a, b) => b.finalScore - a.finalScore || b.judgeCount - a.judgeCount || (a.drawNo - b.drawNo));
  rows.forEach((r, i) => { r.rank = r.judgeCount > 0 ? i + 1 : 0; });
  return rows;
}

function buildJudgeLeaderboardXlsx(act) {
  const board = computeJudgeLeaderboard(act);
  const rows = board.map(r => [
    r.rank ? String(r.rank) : '-',
    String(r.drawNo || ''),
    r.sid || '',
    r.name || '',
    r.cls || '',
    String(r.judgeCount),
    r.trimmed ? `已去极值（低 ${r.droppedMin} / 高 ${r.droppedMax}）` : '直接均分',
    r.judgeCount ? r.finalScore.toFixed(2) : '未打分',
    r.details.map(d => `${d.judgeName}:${d.total}`).join('；')
  ]);
  return fileEngine.buildXlsxBuffer([
    {
      name: '评委打分排名表',
      headers: ['名次', '出场号', '学号', '姓名/团队', '班级', '有效评委数', '计分方式', '最终得分', '各评委明细'],
      rows
    }
  ]);
}

/* ---------------- A5. Expense & 3-Piece Invoice Ledger ---------------- */
function saveExpenseReceipt(receiptsRoot, actId, { origName, buffer }) {
  const safeAct = String(actId || 'act').replace(/[^a-zA-Z0-9_-]/g, '_');
  const dir = path.join(receiptsRoot, safeAct);
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(origName || '.pdf').toLowerCase() || '.pdf';
  const stem = path.basename(origName || 'receipt', ext).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
  const fileName = `${Date.now().toString(36)}_${stem}${ext}`;
  const fullPath = path.join(dir, fileName);
  fs.writeFileSync(fullPath, buffer);
  return { ok: true, relPath: `${safeAct}/${fileName}`, fileName, size: buffer.length };
}

function computeExpenseSummary(act) {
  const ops = ensureActivityOps(act);
  const list = ops.expenses || [];
  let budgetSum = 0;
  let actualSum = 0;
  let completeCount = 0;
  for (const e of list) {
    budgetSum += Number(e.budget || 0);
    actualSum += Number(e.actual || 0);
    if (e.hasInvoice && e.hasPayProof && e.hasDetail) completeCount++;
  }
  const activityBudget = Number(act.budget || 0) || budgetSum;
  return {
    count: list.length,
    budgetSum: Math.round(budgetSum * 100) / 100,
    actualSum: Math.round(actualSum * 100) / 100,
    activityBudget: Math.round(activityBudget * 100) / 100,
    overBudget: activityBudget > 0 && actualSum > activityBudget,
    completeCount,
    missingCount: list.length - completeCount
  };
}

function buildExpenseLedgerXlsx(act) {
  const ops = ensureActivityOps(act);
  const sum = computeExpenseSummary(act);
  const rows = (ops.expenses || []).map((e, i) => [
    String(i + 1),
    e.date || '',
    e.item || '',
    e.category || '物料采买',
    String(Number(e.budget || 0).toFixed(2)),
    String(Number(e.actual || 0).toFixed(2)),
    e.handler || '',
    e.hasInvoice ? '✓ 已齐' : '✗ 缺发票',
    e.hasPayProof ? '✓ 已齐' : '✗ 缺支付截图',
    e.hasDetail ? '✓ 已齐' : '✗ 缺消费明细',
    (e.receipts || []).map(r => r.fileName || r.origName).join('；'),
    e.note || ''
  ]);
  rows.push(['合计', '', `共 ${sum.count} 笔（三件套齐全 ${sum.completeCount} 笔）`, '', sum.budgetSum.toFixed(2), sum.actualSum.toFixed(2), '', '', '', '', '', sum.overBudget ? '已超预算' : '预算内']);
  return fileEngine.buildXlsxBuffer([
    {
      name: '活动经费决算明细',
      headers: ['序号', '支出日期', '费用事项', '类别', '预算(元)', '实际支出(元)', '经办人', '电子发票', '支付截图', '购物明细', '已归档票据', '备注'],
      rows
    }
  ]);
}

/* ---------------- A6. Second-Class / Comprehensive Credit Auto-Settlement ---------------- */
function computeSecondClassCredits(act, studentsList = []) {
  const ops = ensureActivityOps(act);
  const cfg = ops.credits;
  const stuMap = new Map();
  for (const s of (studentsList || [])) {
    if (s && s.sid) stuMap.set(String(s.sid).trim(), s);
  }

  const enrollConfirmed = new Map();
  for (const e of ops.enroll.entries) {
    if (e.status === 'confirmed') enrollConfirmed.set(String(e.sid).trim(), e);
  }
  const checkedSet = new Map();
  for (const r of ops.checkin.records) {
    checkedSet.set(String(r.sid).trim(), r);
  }
  const staffSet = new Set((cfg.staffSids || []).map(s => String(s).trim()).filter(Boolean));

  const board = computeJudgeLeaderboard(act);
  const rankMap = new Map();
  for (const b of board) {
    if (b.sid && b.rank > 0) rankMap.set(String(b.sid).trim(), b.rank);
  }

  const allSids = new Set([...enrollConfirmed.keys(), ...checkedSet.keys(), ...staffSet, ...rankMap.keys()]);
  const rows = [];
  for (const sid of allSids) {
    const stu = stuMap.get(sid) || {};
    const en = enrollConfirmed.get(sid);
    const ck = checkedSet.get(sid);
    const isStaff = staffSet.has(sid);
    const rank = rankMap.get(sid) || 0;
    const isEnrolled = Boolean(en);
    const isChecked = Boolean(ck);

    const roles = [];
    let pts = 0;
    let noShow = false;

    if (isStaff) {
      roles.push('组织工作人员');
      pts = Math.max(pts, Number(cfg.organizerPts || 0.5));
    }
    if (rank === 1) {
      roles.push('一等奖/第1名');
      pts = Math.max(pts, Number(cfg.firstPts || 0.8));
    } else if (rank === 2 || rank === 3) {
      roles.push(`二等奖/第${rank}名`);
      pts = Math.max(pts, Number(cfg.secondPts || 0.6));
    } else if (rank >= 4 && rank <= 6) {
      roles.push(`三等奖/第${rank}名`);
      pts = Math.max(pts, Number(cfg.thirdPts || 0.4));
    }

    if (isChecked) {
      if (!roles.length) {
        roles.push('现场实到参与');
        pts = Number(cfg.attendeePts || 0.2);
      }
    } else if (isEnrolled && !isStaff && !rank) {
      noShow = true;
      roles.push('报名未到(爽约)');
      pts = Number(cfg.noShowPenalty || 0);
    }

    rows.push({
      sid,
      n: stu.n || (en && en.n) || (ck && ck.n) || sid,
      grade: stu.grade || (en && en.grade) || '',
      cls: stu.cls || (en && en.cls) || (ck && ck.cls) || '',
      enrolled: isEnrolled,
      checkedIn: isChecked,
      isStaff,
      rank,
      noShow,
      roleLabel: roles.join(' + ') || '参与',
      credits: Math.round(pts * 100) / 100
    });
  }

  rows.sort((a, b) => Number(a.noShow) - Number(b.noShow) || b.credits - a.credits || String(a.cls).localeCompare(String(b.cls)));
  return {
    rows,
    stats: {
      total: rows.length,
      checkedIn: rows.filter(r => r.checkedIn).length,
      noShowCount: rows.filter(r => r.noShow).length,
      awardedCount: rows.filter(r => r.rank > 0).length
    }
  };
}

function buildCreditsXlsx(act, studentsList = []) {
  const res = computeSecondClassCredits(act, studentsList);
  const rows = res.rows.map((r, i) => [
    String(i + 1),
    r.grade,
    r.cls,
    r.sid,
    r.n,
    r.enrolled ? '已报名' : '现场直签',
    r.checkedIn ? '已签到' : (r.noShow ? '爽约未到' : '-'),
    r.roleLabel,
    r.credits.toFixed(2)
  ]);
  return fileEngine.buildXlsxBuffer([
    {
      name: '二课学分与综测结算表',
      headers: ['序号', '年级', '班级', '学号', '姓名', '报名状态', '签到核销', '活动身份/获奖', '建议二课学分/加分'],
      rows
    }
  ]);
}

/* ---------------- A7. Anonymous Survey & Inspection Mega-Archive ZIP ---------------- */
function recordSurveyFeedback(act, { rating, orgScore, gainScore, comment, ipHash = '' }) {
  const ops = ensureActivityOps(act);
  const sv = ops.survey;
  const r = Math.max(1, Math.min(5, Math.round(Number(rating || 5))));
  if (ipHash && sv.responses.some(x => x.ipHash && x.ipHash === ipHash)) {
    return { ok: false, error: '您已提交过本次活动满意度评价，感谢参与！' };
  }
  const entry = {
    id: uid('sv'),
    rating: r,
    orgScore: Math.max(1, Math.min(5, Math.round(Number(orgScore || r)))),
    gainScore: Math.max(1, Math.min(5, Math.round(Number(gainScore || r)))),
    comment: String(comment || '').trim().slice(0, 300),
    ipHash,
    submittedAt: nowStamp()
  };
  sv.responses.push(entry);
  return { ok: true, entry, summary: computeSurveySummary(act) };
}

function computeSurveySummary(act) {
  const ops = ensureActivityOps(act);
  const list = ops.survey.responses || [];
  if (!list.length) {
    return { count: 0, avgRating: 0, satisfiedRate: 0, avgOrg: 0, avgGain: 0, comments: [] };
  }
  const sumR = list.reduce((a, b) => a + Number(b.rating || 0), 0);
  const sumO = list.reduce((a, b) => a + Number(b.orgScore || 0), 0);
  const sumG = list.reduce((a, b) => a + Number(b.gainScore || 0), 0);
  const sat = list.filter(x => Number(x.rating || 0) >= 4).length;
  return {
    count: list.length,
    avgRating: Math.round((sumR / list.length) * 100) / 100,
    satisfiedRate: Math.round((sat / list.length) * 1000) / 10,
    avgOrg: Math.round((sumO / list.length) * 100) / 100,
    avgGain: Math.round((sumG / list.length) * 100) / 100,
    comments: list.filter(x => x.comment).map(x => ({ rating: x.rating, comment: x.comment, submittedAt: x.submittedAt }))
  };
}

function buildCheckinXlsxBuffer(act) {
  const ops = ensureActivityOps(act);
  const enrollRows = ops.enroll.entries.map((e, i) => [
    String(i + 1),
    e.status === 'confirmed' ? '正式报名' : (e.status === 'waitlist' ? '候补排队' : '已取消'),
    e.group || '',
    e.grade || '',
    e.cls || '',
    e.sid || '',
    e.n || '',
    e.createdAt || ''
  ]);
  const checkinRows = ops.checkin.records.map((r, i) => [
    String(i + 1),
    r.grade || '',
    r.cls || '',
    r.sid || '',
    r.n || '',
    r.checkedAt || ''
  ]);
  return fileEngine.buildXlsxBuffer([
    { name: '现场签到实到名单', headers: ['序号', '年级', '班级', '学号', '姓名', '防代签扫码时间'], rows: checkinRows },
    { name: '在线报名与候补名单', headers: ['序号', '报名状态', '分组', '年级', '班级', '学号', '姓名', '报名时间'], rows: enrollRows }
  ]);
}

function buildInspectionArchiveZip({ activity, students = [], newsArticles = [], attachDir = '', newsMediaDir = '', receiptsRoot = '' }) {
  const ops = ensureActivityOps(activity);
  const items = [];
  const safeTitle = String(activity.title || '活动').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);

  // 01. Notice & Plan & Attachments
  const metaMd = [
    `# ${activity.title || '未命名活动'} — 迎检结项总览`,
    `- 分类：${activity.mainCat || '班级'} / ${activity.subCat || ''}`,
    `- 举办日期：${activity.eventDate || '-'} ｜ 截止日期：${activity.deadline || '-'}`,
    `- 地点：${activity.location || '-'} ｜ 主办/牵头：${activity.dept || '-'}`,
    `- 面向对象：${activity.audience || '-'}`,
    '',
    '## 活动摘要',
    activity.summary || '（无）',
    '',
    '## 执行清单完成情况',
    ...(activity.checklist || []).map(c => `- [${c.done ? 'x' : ' '}] ${c.t} (${c.due || '-'})`)
  ].join('\n');
  items.push({ name: `01_通知与策划/活动总览_${safeTitle}.md`, data: Buffer.from(metaMd, 'utf8') });

  if (attachDir && Array.isArray(activity.attachments)) {
    for (const att of activity.attachments) {
      if (!att || !att.savedName) continue;
      const fp = path.join(attachDir, att.savedName);
      if (fs.existsSync(fp)) {
        items.push({ name: `01_通知与策划/${att.name || att.savedName}`, data: fs.readFileSync(fp) });
      }
    }
  }

  // 02. Enrollment & Check-in XLSX
  items.push({ name: `02_报名与签到/报名与签到汇总_${safeTitle}.xlsx`, data: buildCheckinXlsxBuffer(activity) });

  // 03. Judge Leaderboard XLSX (if any judge scores or candidates)
  const lb = computeJudgeLeaderboard(activity);
  if (lb.length) {
    items.push({ name: `03_评委打分与获奖榜/评委打分排名_${safeTitle}.xlsx`, data: buildJudgeLeaderboardXlsx(activity) });
  }

  // 04. Expense Ledger & Receipts
  items.push({ name: `04_经费决算与发票/活动经费决算表_${safeTitle}.xlsx`, data: buildExpenseLedgerXlsx(activity) });
  if (receiptsRoot && Array.isArray(ops.expenses)) {
    for (const exp of ops.expenses) {
      for (const r of (exp.receipts || [])) {
        if (!r || !r.relPath) continue;
        const fp = path.join(receiptsRoot, r.relPath);
        if (fs.existsSync(fp)) {
          items.push({ name: `04_经费决算与发票/票据原件/${r.fileName || path.basename(fp)}`, data: fs.readFileSync(fp) });
        }
      }
    }
  }

  // 05. Second-Class Credits XLSX
  items.push({ name: `05_二课学分与综测/二课学分结算表_${safeTitle}.xlsx`, data: buildCreditsXlsx(activity, students) });

  // 06. Linked News Articles (Native Embedded-Image .docx)
  const linkedNews = (newsArticles || []).filter(n => n && n.linkedActId === activity.id);
  linkedNews.forEach((art, idx) => {
    const docxBuf = newsEngine.buildNewsDocxBuffer(art, newsMediaDir);
    const nTitle = String(art.title || `新闻稿_${idx + 1}`).replace(/[\\/:*?"<>|]/g, '_').slice(0, 36);
    items.push({ name: `06_宣传新闻稿/${idx + 1}_${nTitle}.docx`, data: docxBuf });
  });

  // 07. Satisfaction Survey & Review Summary (.docx)
  const sv = computeSurveySummary(activity);
  const expSum = computeExpenseSummary(activity);
  const crSum = computeSecondClassCredits(activity, students);
  const summaryLines = [
    `一、活动基本概况`,
    `本次「${activity.title || ''}」于 ${activity.eventDate || '本学期'} 在 ${activity.location || '校内'} 顺利开展，面向对象为 ${activity.audience || '本科生同学'}。`,
    `二、参与与考勤成效`,
    `在线报名有效人数 ${ops.enroll.entries.filter(e => e.status === 'confirmed').length} 人，现场防代签实到 ${ops.checkin.records.length} 人，累计核算二课/综测积分 ${crSum.stats.total} 人次（其中爽约未到 ${crSum.stats.noShowCount} 人）。`,
    `三、经费执行情况`,
    `本场活动累计支出 ${expSum.actualSum.toFixed(2)} 元（共 ${expSum.count} 笔，财务三件套齐全 ${expSum.completeCount} 笔）。`,
    `四、学生满意度反馈`,
    sv.count
      ? `共回收匿名评价 ${sv.count} 份，综合评分 ${sv.avgRating} / 5.00 分，满意率 ${sv.satisfiedRate}%（组织协调 ${sv.avgOrg} 分，活动收获 ${sv.avgGain} 分）。`
      : `暂未收集现场匿名评价问卷。`,
    ...(sv.comments.slice(0, 10).map((c, i) => `反馈 ${i + 1}（${c.rating}★）：${c.comment}`))
  ].join('\n\n');

  const reviewDocx = newsEngine.buildNewsDocxBuffer({
    title: `${activity.title || '活动'}结项复盘与成效评估报告`,
    content: summaryLines,
    credits: { writer: activity.owner || '辅导员工作台自动生成' },
    images: []
  }, '');
  items.push({ name: `07_满意度与复盘总结/结项复盘报告_${safeTitle}.docx`, data: reviewDocx });

  const zipBuf = fileEngine.buildZipBuffer(items);
  return { ok: true, buffer: zipBuf, fileCount: items.length, fileName: `迎检结项大礼包_${safeTitle}.zip` };
}

module.exports = {
  SOP_BLUEPRINTS,
  ensureActivityOps,
  generateSopChecklist,
  submitActivityEnrollment,
  cancelActivityEnrollment,
  autoGroupEnrollments,
  buildInsuranceXlsxBuffer,
  generateCheckinToken,
  verifyCheckinToken,
  recordActivityCheckin,
  drawRandomOrder,
  recordJudgeScore,
  computeJudgeLeaderboard,
  buildJudgeLeaderboardXlsx,
  saveExpenseReceipt,
  computeExpenseSummary,
  buildExpenseLedgerXlsx,
  computeSecondClassCredits,
  buildCreditsXlsx,
  recordSurveyFeedback,
  computeSurveySummary,
  buildCheckinXlsxBuffer,
  buildInspectionArchiveZip
};
