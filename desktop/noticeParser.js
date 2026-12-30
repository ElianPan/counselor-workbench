const fileEngine = require('./fileEngine');
const privacyGuard = require('./privacyGuard');

function localDateStr(d) {
  const m = ('0' + (d.getMonth() + 1)).slice(-2);
  const dd = ('0' + d.getDate()).slice(-2);
  return d.getFullYear() + '-' + m + '-' + dd;
}

function addDaysStr(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localDateStr(d);
}

/* ======================== WECHAT / QQ CHAT NOTICE CLEANER ======================== */
function cleanChatNoise(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = text.split('\n');
  const cleaned = [];
  for (let line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (cleaned.length && cleaned[cleaned.length - 1] !== '') cleaned.push('');
      continue;
    }
    // Strip QQ/WeChat export timestamp headers like "王老师 2026/12/29 14:22:10" or "李书记 14:22"
    if (/^[\u4e00-\u9fa5A-Za-z0-9_\-()（）]{1,20}\s+(?:20\d{2}[\/\-年]\d{1,2}[\/\-月]\d{1,2}日?\s+)?\d{1,2}:\d{2}(?::\d{2})?$/.test(trimmed)) {
      continue;
    }
    // Strip pure noise markers like "[图片]" "[表情]" "———— 聊天记录 ————"
    if (/^(\[?(?:图片|表情|动画表情|语音|撤回了一条消息)\]?|[-—=]{4,}.*聊天记录.*[-—=]{4,})$/.test(trimmed)) {
      continue;
    }
    // Remove leading @所有人 / @全体成员 prefix while keeping real message
    line = trimmed.replace(/^(?:@所有人|@全体成员|@全体同学|转发自[^\s：:]+[：:]?)\s*/, '');
    if (line) cleaned.push(line);
  }
  return cleaned.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ======================== LOCAL OFFLINE NOTICE PARSER ======================== */
function normalizeDateMatch(y, m, d) {
  const now = new Date();
  let year = y ? parseInt(y, 10) : now.getFullYear();
  if (year < 100) year += 2000;
  const month = parseInt(m, 10);
  const day = parseInt(d, 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (!y && now.getMonth() >= 10 && month <= 2) {
    year = now.getFullYear() + 1;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function extractDatesWithContext(text) {
  const found = [];
  const seen = new Set();
  const lines = text.split('\n');
  const dateRe = /(?:(20\d{2})\s*[年.\-/]\s*)?(\d{1,2})\s*[月.\-/]\s*(\d{1,2})\s*日?/g;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('=====')) continue;
    let m;
    dateRe.lastIndex = 0;
    while ((m = dateRe.exec(line)) !== null) {
      if (!m[1] && !/月|日/.test(m[0]) && /^\d+\.\d+$/.test(m[0])) continue;
      const iso = normalizeDateMatch(m[1], m[2], m[3]);
      if (!iso) continue;
      const key = iso + '|' + line.slice(0, 24);
      if (seen.has(key)) continue;
      seen.add(key);

      const around = line.slice(Math.max(0, m.index - 18), Math.min(line.length, m.index + m[0].length + 22));
      const isDeadline = /截止|截至|前提交|前上报|前报送|前完成|前发|前交|报送时间|提交时间|报名截止|截止时间/.test(around);
      const isEvent = !isDeadline && /举办|召开|开展|举行|活动时间|比赛时间|会议时间|开始时间/.test(around);
      const label = line.length > 44 ? around.trim() : line;
      found.push({ date: iso, label, isDeadline, isEvent });
    }
  }
  return found;
}

const DEFAULT_CAT_CONFIG = {
  '班级': ['班会团日', '奖助评优', '学风建设', '心理安全', '宿舍管理', '日常事务'],
  '学生会': ['文体活动', '学术竞赛', '志愿实践', '宣传招新', '例会制度', '经费报销']
};

function classifyTwoLevel(text, customCatConfig) {
  const cfg = customCatConfig || DEFAULT_CAT_CONFIG;
  const unionScore = (text.match(/学生会|主席团|文艺部|体育部|宣传部|学术部|办公室|实践部|志愿|十佳歌手|迎新晚会|运动会|辩论赛|晚会|社团|团委|文体|推文|海报|策划案|活动经费|文化节|大赛|科创|招新|换届/g) || []).length;
  const classScore = (text.match(/班会|奖学金|助学金|困难生|综测|综合测评|查寝|晚点名|离校|返校|学业预警|挂科|诚信考试|寝室|宿舍|班长|团支书|各班|家长|谈心|资助|入党|团推优|毕业|就业/g) || []).length;
  const mainCat = (unionScore > classScore && unionScore >= 1) ? '学生会' : '班级';
  const subs = Array.isArray(cfg[mainCat]) && cfg[mainCat].length ? cfg[mainCat] : DEFAULT_CAT_CONFIG[mainCat];

  const pickSub = (patterns) => {
    for (const [textRe, subRe] of patterns) {
      if (textRe.test(text)) {
        const hit = subs.find(s => subRe.test(s));
        if (hit) return hit;
      }
    }
    // Direct substring match against any custom subcategory name
    const direct = subs.find(s => s.length >= 2 && text.includes(s));
    if (direct) return direct;
    return subs[subs.length - 1] || subs[0] || '';
  };

  let subCat = '';
  if (mainCat === '班级') {
    subCat = pickSub([
      [/资助|助学金|奖学金|困难生|评优|综测|评定|贷款|勤工/, /奖助|资助|评优/],
      [/宿舍|寝室|查寝|晚归|卫生检查/, /宿舍|安全/],
      [/心理|谈心|关怀|情绪|家校|安全|反诈|消防|离校|返校|请假/, /心理|安全|关怀/],
      [/学风|成绩|挂科|预警|考勤|晚自习|诚信考试|保研|考研/, /学风|学业|考研|保研/],
      [/党|团|青年大学习|推优|思想|主题班会|班会|团日/, /班会|团日|党团|思想/]
    ]);
  } else {
    subCat = pickSub([
      [/十佳歌手|晚会|运动会|球赛|文艺|体育|文体|舞|歌|主持|联谊/, /文体/],
      [/学术|科创|辩论|讲座|分享会|挑战杯|互联网\+|大赛|论文|竞赛/, /学术|竞赛|科创/],
      [/实践|志愿|支教|三下乡|公益|社区|雷锋/, /志愿|实践/],
      [/宣传|推文|公众号|官微|海报|摄影|视频|新闻稿|新媒体|招新|换届/, /宣传|招新|新媒体/],
      [/报销|财务|经费|发票|预算/, /经费|报销/],
      [/例会|主席团|培训|制度|考核|办公室|内建/, /例会|制度|组织/]
    ]);
  }
  if (!subs.includes(subCat)) subCat = subs[0] || subCat;
  return { mainCat, subCat };
}

function parseNoticeLocally(rawText, fileName, fileManifest, customCatConfig) {
  const cleaned = cleanChatNoise(rawText);
  const text = cleaned || String(rawText || '').trim();
  const lines = text.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('====='));
  const cleanFileName = fileName ? fileName.replace(/\.[^.]+$/, '').replace(/^[\d_\-\s]+/, '').trim() : '';

  // 1. Title extraction
  let title = '';
  const noticeMatch = text.match(/(?:关于[^\n。；]{4,56}的(?:通知|方案|公告|安排|倡议|实施细则|评选办法|工作方案|征集令))/);
  if (noticeMatch) {
    title = noticeMatch[0].replace(/^关于/, '').replace(/的通知$/, '').trim();
  }
  if (!title) {
    const bracketMatch = text.match(/[【《「]([^】》」\n]{4,40})[】》」]/);
    if (bracketMatch && !/通知|提醒|附件|表格工作表/.test(bracketMatch[1])) title = bracketMatch[1].trim();
  }
  if (!title) {
    for (const l of lines.slice(0, 6)) {
      if (l.length >= 4 && l.length <= 44 && !/^(各班级|各位同学|各位老师|全体|学院字|校团字|通知$|附件|【表格工作表)/.test(l)) {
        title = l.replace(/^[【\[《]|[】\]》]$/g, '').trim();
        break;
      }
    }
  }
  if (!title) title = cleanFileName || '新建学院专项活动';

  // 2. Two-level category classification (班级 / 学生会 -> subCat)
  const twoLvl = classifyTwoLevel(text, customCatConfig);
  const mainCat = twoLvl.mainCat;
  const subCat = twoLvl.subCat;
  const category = mainCat === '学生会' ? '学院学生会' : '带班专项';

  // 3. Dates & timeline
  const dates = extractDatesWithContext(text);
  const deadlineObj = dates.find(d => d.isDeadline) || dates[0];
  const eventObj = dates.find(d => d.isEvent) || dates[dates.length - 1] || deadlineObj;
  const deadline = deadlineObj ? deadlineObj.date : addDaysStr(3);
  const eventDate = eventObj ? eventObj.date : deadline;

  // 4. Location (supports explicit labels and colloquial WeChat/QQ update phrasing like 地点改为/改在)
  let location = '';
  const locM = text.match(/(?:活动地点|会议地点|比赛地点|报送地点|地点|场地)(?:变更为|调整为|改为|改在|定在|设在|[：:\s]+)([^\n。；，]{2,40})/)
    || text.match(/(?:改在|变更为在|在)([^\n。；，]{2,28}(?:教室|会议室|报告厅|礼堂|活动中心|体育馆|田径场|广场|线上|腾讯会议|大楼\s*[A-Za-z0-9\-]*|楼\s*[A-Za-z0-9\-]+))/);
  if (locM) {
    location = locM[1].trim();
    const afterAt = location.match(/(?:下午|上午|晚上|日|\d)\s*在(.+)$/);
    if (afterAt) location = afterAt[1].trim();
    location = location.replace(/(?:举行|举办|召开|开展)$/, '').trim();
  }

  // 5. Department / Organizer
  const deptList = ['主席团', '办公室', '组织部', '宣传部', '文艺部', '体育部', '学术部', '实践志愿部', '权益生活部'];
  let dept = '';
  const orgM = text.match(/(?:主办单位|承办单位|牵头部门|负责部门|主办|承办)[：:\s]+([^\n。；，]{2,24})/);
  if (orgM) {
    const orgTxt = orgM[1].trim();
    dept = deptList.find(d => orgTxt.includes(d)) || orgTxt;
  }
  if (!dept) dept = deptList.find(d => text.includes(d)) || '';
  if (!dept) {
    if (/校团委|团委/.test(text)) dept = '学院团委';
    else if (/学工部|学生处|资助中心/.test(text)) dept = '学工办';
    else if (category === '学院学生会') dept = '学院学生会';
    else dept = '本科生年级/各班';
  }

  // 6. Audience
  let audience = '';
  const audM = text.match(/(?:参与对象|面向对象|参会人员|评选对象|参加对象|参赛对象|对象)[：:\s]+([^\n。；]{2,36})/);
  if (audM) audience = audM[1].trim();
  else {
    const grades = text.match(/20\d{2}级/g);
    if (grades && grades.length) {
      const uniq = Array.from(new Set(grades)).sort();
      audience = uniq.join('、') + '本科生';
    } else if (/全体本科生|本科生/.test(text)) audience = '全体本科生';
    else if (/学生会/.test(text)) audience = '学生会各部门骨干';
    else audience = '所带各班级本科生';
  }

  // 7. Contact person & phone/email
  let owner = '';
  const ownerM = text.match(/(?:联系人|负责人|对接人)[：:\s]*([\u4e00-\u9fa5]{2,4})/);
  if (ownerM) owner = ownerM[1];
  const phoneM = text.match(/1[3-9]\d{9}|0\d{2,3}-?\d{7,8}/);
  const emailM = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  const contact = [phoneM ? phoneM[0] : '', emailM ? emailM[0] : ''].filter(Boolean).join(' / ');

  // 8. Budget / quota
  let budget = 0;
  const budM = text.match(/(?:预算|经费|资助标准|奖金)[^\n\d]{0,8}(\d+(?:\.\d+)?)\s*(万?元)/);
  if (budM) budget = Math.round(parseFloat(budM[1]) * (budM[2].includes('万') ? 10000 : 1));

  // 9. Summary & requirements
  const bodyLines = lines.filter(l => l.length >= 10 && !/^(关于|各班级|各位同学|各位老师|附件|特此通知|联系人|【表格工作表)/.test(l));
  let summary = bodyLines.slice(0, 3).join('；').slice(0, 200) || '已导入上级活动通知，请按时间节点有序推进。';
  if (Array.isArray(fileManifest) && fileManifest.length > 1) {
    summary += `（已自动整合 ${fileManifest.length} 份通知与附件材料）`;
  }

  // 10. Auto-decomposed checklist
  const checklist = [];
  const pushStep = (t, d) => {
    if (!checklist.some(x => x.t === t)) {
      checklist.push({ id: 'ck_' + (checklist.length + 1), t, done: false, due: d || deadline });
    }
  };
  pushStep('精读通知及附件细则，明确截止时间、名额分配与提交格式', localDateStr(new Date()));
  if (/班会|群通知|转发|动员|宣传|报名|征集/.test(text)) {
    pushStep('向对应年级班级群/学生会群转发精简通知并启动报名动员', localDateStr(new Date()));
  }
  if (/策划|预算|场地|审批|安全预案/.test(text)) {
    pushStep('审核活动策划案、场地申请单及经费预算', deadline);
  }
  if (/提交|上报|报送|汇总表|申请表|名单|附件|材料|登记|收集|报名表/.test(text)) {
    pushStep('收集相关报名表/材料，用活动内置「查未交」核对并一键重命名汇总', deadline);
  }
  if (/评选|评审|审核|公示|初赛|复赛|答辩|推荐/.test(text)) {
    pushStep('组织初审评议与结果公示，留存评议记录', eventDate);
  }
  if (/举办|开展|召开|活动|比赛|晚会|运动会|讲座/.test(text)) {
    pushStep('现场组织/督导活动开展，做好签到与拍照留痕', eventDate);
  }
  if (/新闻稿|推文|报销|发票|总结|归档/.test(text) || category === '学院学生会') {
    pushStep('跟进新闻稿/推文发布、合规发票报销及整套活动材料打包归档', eventDate);
  }
  if (checklist.length < 3) {
    pushStep('按通知节点汇总上报结果并完成归档', deadline);
  }

  // 11. Auto-detect naming rule & required material slots mentioned in notice text (v1.2.0)
  const detectedNaming = extractNamingRuleHint(text);
  const detectedSlots = extractMaterialSlotsHint(text);

  // 12. Ready-to-send WeChat/QQ group notice draft
  const noticeParts = [
    `【${title} 通知】`,
    `${audience}好，现转发并启动「${title}」，重点安排如下：`,
    `• 截止时间：${deadline}${eventDate && eventDate !== deadline ? '（活动开展：' + eventDate + '）' : ''}`,
    location ? `• 地点/方式：${location}` : '',
    `• 负责/牵头：${dept}${owner ? '（联系人：' + owner + (contact ? ' ' + contact : '') + '）' : ''}`,
    `• 核心要求：${summary}`,
    detectedNaming ? `• 材料命名要求：${detectedNaming}` : '',
    '请各位同学/骨干严格按时间节点推进，有疑问随时在群里或私信联系，谢谢配合！'
  ].filter(Boolean);

  return {
    engine: 'local',
    title,
    mainCat,
    subCat,
    category,
    dept,
    audience,
    deadline,
    eventDate,
    location,
    owner,
    contact,
    budget,
    summary,
    namingTemplate: detectedNaming,
    materialSlots: detectedSlots,
    timeline: dates.slice(0, 8).map(d => ({ date: d.date, label: d.label })),
    checklist,
    groupNotice: noticeParts.join('\n'),
    rawText: text.slice(0, 16000)
  };
}

function extractNamingRuleHint(text) {
  const src = String(text || '');
  const m = src.match(/(?:统一命名为|命名格式为|命名方式为|命名为|格式为|命名规则|命名格式)[：:\s“"「《【]*([^。\n；”"」》】]{4,48})/);
  if (!m) return '';
  const raw = m[1].replace(/(?:命名|提交|报送).*$/, '').trim();
  const sep = raw.includes('-') ? '-' : '_';
  const tokenPairs = [
    [/年级|届别/, '{年级}'],
    [/专业班级|行政班|班级/, '{班级}'],
    [/学号/, '{学号}'],
    [/姓名/, '{姓名}'],
    [/宿舍|寝室/, '{宿舍}'],
    [/材料名|材料项|作品名|文件类型/, '{材料项}'],
    [/活动名|项目名|主题/, '{活动名}']
  ];
  const found = [];
  for (const [re, tok] of tokenPairs) {
    const idx = raw.search(re);
    if (idx >= 0) found.push({ idx, tok });
  }
  found.sort((a, b) => a.idx - b.idx);
  const uniq = [];
  for (const f of found) {
    if (!uniq.includes(f.tok)) uniq.push(f.tok);
  }
  if (uniq.length >= 2) return uniq.join(sep);
  return '';
}

function extractMaterialSlotsHint(text) {
  const src = String(text || '');
  const candidates = [
    '申请表', '申报表', '报名表', '登记表', '汇总表', '推荐表',
    '成绩单', '佐证材料', '证明材料', '获奖证书', '个人总结', '策划案', '承诺书', '照片'
  ];
  const hits = candidates.filter(c => src.includes(c));
  return hits.length >= 2 ? hits.slice(0, 5) : [];
}

function mergeActivityUpdateLocally(activity, updateText) {
  const cleaned = cleanChatNoise(updateText);
  const parsed = parseNoticeLocally(cleaned, '', []);
  const changes = [];
  const next = {};

  if (parsed.deadline && parsed.deadline !== activity.deadline && /\d{1,2}\s*[月.\-/]\s*\d{1,2}/.test(cleaned)) {
    next.deadline = parsed.deadline;
    changes.push(`截止日期更新为 ${parsed.deadline}`);
  }
  if (parsed.location && parsed.location !== activity.location) {
    next.location = parsed.location;
    changes.push(`地点更新为 ${parsed.location}`);
  }
  if (parsed.owner && !activity.owner) {
    next.owner = parsed.owner;
  }
  if (parsed.contact && !activity.contact) {
    next.contact = parsed.contact;
  }
  const addTimeline = (parsed.timeline || []).filter(t => !(activity.timeline || []).some(e => e.date === t.date && e.label === t.label));
  const newSteps = [];
  const shortNote = cleaned.split('\n').filter(Boolean).slice(0, 2).join('；').slice(0, 90);
  if (shortNote) {
    newSteps.push({
      id: 'ck_' + Date.now().toString(36),
      t: '【补充通知】' + shortNote,
      done: false,
      due: next.deadline || activity.deadline || addDaysStr(2)
    });
    changes.push('已新增 1 条补充执行步骤');
  }
  const noticeDraft = `【补充/变更通知 · ${activity.title}】\n各位同学/骨干请注意，上级下发最新补充安排：\n${cleaned.slice(0, 260)}\n请大家留意最新要求并及时同步，谢谢配合！`;

  return {
    engine: 'local',
    changeSummary: changes.length ? changes.join('；') : '已归档补充通知内容至活动时间线与原文',
    updates: next,
    addTimeline,
    addChecklist: newSteps,
    updatedGroupNotice: noticeDraft,
    cleanText: cleaned
  };
}

function generateActivityMaterialLocally(activity, kind) {
  const title = activity.title || '学院专项活动';
  const dl = activity.deadline || '待定';
  const ev = activity.eventDate || dl;
  const loc = activity.location || '待定';
  const dept = activity.dept || '学院学生工作办公室';
  const aud = activity.audience || '全体本科生';
  const sum = activity.summary || '按通知要求有序推进落实。';
  const cks = (activity.checklist || []).map((c, i) => `${i + 1}. ${c.t}（${c.done ? '已完成' : '截止 ' + (c.due || dl)}）`).join('\n');

  if (kind === 'urge') {
    return `【紧急提醒 · ${title}】\n各位${aud}：\n「${title}」将于 ${dl} 截止！请尚未完成报名或提交材料的同学抓紧时间按要求处理（地点/方式：${loc}）。\n如有特殊情况请第一时间私信联系辅导员或负责同学${activity.owner ? '（' + activity.owner + (activity.contact ? ' ' + activity.contact : '') + '）' : ''}，切勿错过截止时间！`;
  }
  if (kind === 'plan') {
    return `# ${title} 组织实施方案（草稿）\n\n## 一、活动背景与目标\n${sum}\n\n## 二、基本信息\n- **归属条线**：${activity.category || '带班专项'}\n- **牵头部门**：${dept}\n- **面向群体**：${aud}\n- **关键节点**：材料/报名截止 ${dl} ｜ 正式开展 ${ev}\n- **活动地点**：${loc}\n- **负责联系人**：${activity.owner || '待定'} ${activity.contact || ''}\n- **经费预算**：${Number(activity.budget || 0) > 0 ? '¥' + activity.budget + ' 元' : '无专项预算 / 按需实报实销'}\n\n## 三、阶段推进与分工清单\n${cks || '1. 前期通知动员\n2. 报名与材料审核\n3. 现场组织实施\n4. 总结归档'}\n\n## 四、安全预案与注意事项\n1. 提前核查场地设备、电源消防与人员疏散通道；\n2. 做好现场签到、影像留痕与宣传审核（三审三校）；\n3. 活动结束后 3 日内完成总结、新闻稿及合规发票报销归档。`;
  }
  if (kind === 'news') {
    return `【新闻稿初稿】我院顺利开展「${title}」\n\n近日，由${dept}牵头组织的「${title}」在${loc}顺利开展，面向${aud}，取得了良好反响。\n\n本次活动紧扣学院育人目标与工作部署，${sum}。活动筹备期间，辅导员老师与学生骨干精心策划、周密部署，广泛动员各年级班级积极参与；活动现场秩序井然、氛围热烈，充分展现了我院本科生昂扬向上的精神风貌。\n\n下一步，学院将持续总结本次活动经验，不断丰富活动载体、提升服务实效，助力广大学子全面成长成才。\n\n（撰稿：${activity.owner || '宣传部'} ｜ 审核：指导老师 ｜ 日期：${ev}）`;
  }
  // summary / debrief
  const doneCnt = (activity.checklist || []).filter(c => c.done).length;
  const totalCnt = (activity.checklist || []).length;
  const attNames = (activity.attachments || []).map(x => x.name).join('、') || (activity.attachment ? activity.attachment.name : '无');
  return `【活动工作总结 / 述职素材】${title}\n- 开展时间：${ev}（截止节点：${dl}）\n- 牵头部门：${dept} ｜ 面向群体：${aud}\n- 推进成效：共拆解 ${totalCnt} 项核心步骤，已完成 ${doneCnt} 项；${Number(activity.budget || 0) > 0 ? '统筹使用经费约 ¥' + activity.budget + ' 元；' : ''}留存归档材料：${attNames}。\n- 核心亮点与工作落实：${sum}\n- 后续改进方向：进一步前置材料收交提醒，固化优秀流程模板供下届直接复用。`;
}

/* ======================== OPENAI-COMPATIBLE AI CLIENT ======================== */
async function callChatCompletion(aiConfig, messages, options = {}) {
  const baseUrl = String((aiConfig && aiConfig.baseUrl) || '').trim().replace(/\/+$/, '');
  const apiKey = String((aiConfig && aiConfig.apiKey) || '').trim();
  const model = String((aiConfig && aiConfig.model) || '').trim();
  if (!baseUrl || !apiKey || !model) {
    throw new Error('AI 接口配置不完整（需填写接口地址、API Key 和模型名）');
  }

  const endpoint = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : `${baseUrl}/chat/completions`;
  const timeoutMs = options.timeoutMs || 45000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const start = Date.now();

  try {
    const body = {
      model,
      messages
    };
    // Some reasoning models (e.g. deepseek-reasoner / o1) ignore or reject temperature; only pass when safe
    if (!/reasoner|^o1|^o3/i.test(model) && typeof options.temperature === 'number') {
      body.temperature = options.temperature;
    }
    if (options.maxTokens) body.max_tokens = options.maxTokens;

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    const elapsedMs = Date.now() - start;
    if (!resp.ok) {
      const errTxt = await resp.text().catch(() => '');
      throw new Error(`HTTP ${resp.status}：${errTxt.slice(0, 180) || resp.statusText}`);
    }
    const data = await resp.json();
    const content = (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
    if (!content.trim()) throw new Error('模型返回内容为空');
    return { content: content.trim(), elapsedMs, model };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error(`请求超时（>${Math.round(timeoutMs / 1000)}秒），请检查网络或切换更快的模型`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function testAiConnection(aiConfig) {
  const res = await callChatCompletion(aiConfig, [
    { role: 'system', content: '你是一个简洁的连通性测试助手。' },
    { role: 'user', content: '请只回复「连接成功」四个字。' }
  ], { temperature: 0, maxTokens: 32, timeoutMs: 20000 });
  return {
    ok: true,
    elapsedMs: res.elapsedMs,
    model: res.model,
    reply: res.content.slice(0, 40)
  };
}

async function parseNoticeWithAI(rawText, fileName, aiConfig, fileManifest, customCatConfig, students) {
  const cleaned = cleanChatNoise(rawText);
  const cfg = customCatConfig || DEFAULT_CAT_CONFIG;
  const vault = privacyGuard.createPrivacyVault({
    baseUrl: aiConfig && aiConfig.baseUrl,
    students: students || [],
    pseudonymize: !(aiConfig && aiConfig.pseudonymize === false)
  });
  const manifestNote = Array.isArray(fileManifest) && fileManifest.length
    ? `\n本次投递的文件/压缩包清单：\n${fileManifest.join('\n')}`
    : '';

  const prompt = [
    '你是高校本科生辅导员暨学院学生会指导老师的专属活动策划与通知整合助理。',
    '上级领导可能发来了 Word、PDF、Excel、压缩包或零散的微信/QQ 通知。请深度整合所有信息，输出一个严格的 JSON 对象（不要包含 Markdown 代码块 ```json，只输出纯 JSON）：',
    '{',
    '  "title": "精炼后的活动或专项名称（28字内）",',
    '  "mainCat": "班级" | "学生会",',
    `  "subCat": "请从对应大类子分类中选最贴切的一项：班级可选[${(cfg['班级'] || []).join('/')}]; 学生会可选[${(cfg['学生会'] || []).join('/')}]",`,
    '  "dept": "主办或牵头部门",',
    '  "audience": "面向年级或群体（如：2023-2026级全体本科生）",',
    '  "deadline": "YYYY-MM-DD（最重要报名或交材料截止日，若无则合理推断）",',
    '  "eventDate": "YYYY-MM-DD（活动举办日期，若无同 deadline）",',
    '  "location": "地点或线上方式（无则空字符串）",',
    '  "owner": "联系人或负责同学（无则空字符串）",',
    '  "contact": "电话或邮箱（无则空字符串）",',
    '  "budget": 0,',
    '  "summary": "180字以内，清晰整合核心要求、名额、提交材料清单及注意事项",',
    '  "namingTemplate": "若通知明确要求了文件命名格式，提取为使用 {年级}/{班级}/{学号}/{姓名}/{宿舍}/{活动名}/{材料项} 组成的模板（如 {班级}_{学号}_{姓名}_{活动名}），否则空字符串",',
    '  "materialSlots": ["若通知要求提交多份不同材料，列出简短名称如 申请表、成绩单，否则空数组"],',
    '  "timeline": [{"date":"YYYY-MM-DD","label":"具体阶段节点与要求"}],',
    '  "checklist": [{"t":"具体可执行的辅导员推进步骤","due":"YYYY-MM-DD"}],',
    '  "groupNotice": "一段可直接复制到本科生微信群/QQ群的清晰亲切学生转发通知文案（含时间、地点、提交要求与联系人）"',
    '}',
    `今天日期：${localDateStr(new Date())}`,
    fileName ? `主文件名：${fileName}` : '',
    manifestNote,
    '以下为提取到的通知全文：',
    String(cleaned || rawText || '').slice(0, 14000)
  ].filter(Boolean).join('\n');

  const res = await callChatCompletion(aiConfig, vault.scrubMessages([
    { role: 'system', content: '你只输出合法的纯 JSON 对象，不输出任何多余文字或 Markdown 围栏。' },
    { role: 'user', content: prompt }
  ]), { temperature: 0.2, timeoutMs: 45000 });

  const restoredContent = vault.restoreText(res.content);
  const jsonMatch = restoredContent.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('模型未返回有效 JSON 格式');
  const parsed = vault.restoreDeep(JSON.parse(jsonMatch[0]));
  const localFallback = parseNoticeLocally(rawText, fileName, fileManifest, customCatConfig);
  const mainCat = parsed.mainCat === '学生会' ? '学生会' : (parsed.mainCat === '班级' ? '班级' : localFallback.mainCat);
  const subCat = parsed.subCat ? String(parsed.subCat).trim() : localFallback.subCat;

  return {
    engine: 'ai:' + aiConfig.model,
    privacyReport: vault.getReport(),
    title: parsed.title || localFallback.title,
    mainCat,
    subCat,
    category: mainCat === '学生会' ? '学院学生会' : '带班专项',
    dept: parsed.dept || localFallback.dept,
    audience: parsed.audience || localFallback.audience,
    deadline: /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.deadline || '')) ? parsed.deadline : localFallback.deadline,
    eventDate: /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.eventDate || '')) ? parsed.eventDate : localFallback.eventDate,
    location: parsed.location != null ? String(parsed.location) : localFallback.location,
    owner: parsed.owner != null ? String(parsed.owner) : localFallback.owner,
    contact: parsed.contact != null && !/已屏蔽/.test(String(parsed.contact)) ? String(parsed.contact) : localFallback.contact,
    budget: Number(parsed.budget || 0) || localFallback.budget,
    summary: parsed.summary || localFallback.summary,
    namingTemplate: (parsed.namingTemplate && String(parsed.namingTemplate).trim()) || localFallback.namingTemplate || '',
    materialSlots: Array.isArray(parsed.materialSlots) && parsed.materialSlots.length
      ? parsed.materialSlots.map(s => String(s || '').trim()).filter(Boolean).slice(0, 6)
      : (localFallback.materialSlots || []),
    timeline: Array.isArray(parsed.timeline) && parsed.timeline.length ? parsed.timeline.slice(0, 10) : localFallback.timeline,
    checklist: Array.isArray(parsed.checklist) && parsed.checklist.length
      ? parsed.checklist.slice(0, 12).map((c, idx) => ({
          id: 'ck_' + (idx + 1),
          t: String(c.t || c.title || c),
          done: false,
          due: /^\d{4}-\d{2}-\d{2}$/.test(String(c.due || '')) ? c.due : (parsed.deadline || localFallback.deadline)
        }))
      : localFallback.checklist,
    groupNotice: parsed.groupNotice || localFallback.groupNotice,
    rawText: String(cleaned || rawText || '').slice(0, 16000)
  };
}

async function mergeActivityUpdateWithAI(activity, updateText, aiConfig, students) {
  const cleaned = cleanChatNoise(updateText);
  const vault = privacyGuard.createPrivacyVault({
    baseUrl: aiConfig && aiConfig.baseUrl,
    students: students || [],
    pseudonymize: !(aiConfig && aiConfig.pseudonymize === false)
  });
  const prompt = [
    '你是高校本科生辅导员专属活动助理。现有活动信息如下，上级刚刚又发来一条补充/变更通知。',
    '请对比分析有哪些变化，输出纯 JSON（不要 Markdown 代码块）：',
    '{',
    '  "changeSummary": "一句话总结本次补充或变更了什么（如：截止日期顺延至1月10日，新增纸质版盖章要求）",',
    '  "updates": { "deadline": "如变更则填YYYY-MM-DD否则空串", "eventDate": "", "location": "", "owner": "", "contact": "", "summaryAppend": "补充到摘要里的关键要求（无则空串）" },',
    '  "addTimeline": [{"date":"YYYY-MM-DD","label":"新增或变更的时间节点"}],',
    '  "addChecklist": [{"t":"需要新增的辅导员执行步骤","due":"YYYY-MM-DD"}],',
    '  "updatedGroupNotice": "一段适合立刻发到微信/QQ群的变更/补充提醒文案"',
    '}',
    `今天日期：${localDateStr(new Date())}`,
    `现有活动：${JSON.stringify({ title: activity.title, deadline: activity.deadline, eventDate: activity.eventDate, location: activity.location, owner: activity.owner, summary: activity.summary })}`,
    `最新补充通知：\n${cleaned.slice(0, 6000)}`
  ].join('\n');

  const res = await callChatCompletion(aiConfig, vault.scrubMessages([
    { role: 'system', content: '你只返回合法纯 JSON 对象。' },
    { role: 'user', content: prompt }
  ]), { temperature: 0.2, timeoutMs: 35000 });

  const m = vault.restoreText(res.content).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('模型未返回有效 JSON');
  const data = vault.restoreDeep(JSON.parse(m[0]));
  const updates = {};
  if (data.updates) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(data.updates.deadline || ''))) updates.deadline = data.updates.deadline;
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(data.updates.eventDate || ''))) updates.eventDate = data.updates.eventDate;
    if (data.updates.location) updates.location = String(data.updates.location);
    if (data.updates.owner) updates.owner = String(data.updates.owner);
    if (data.updates.contact && !/已屏蔽/.test(String(data.updates.contact))) updates.contact = String(data.updates.contact);
    if (data.updates.summaryAppend) updates.summaryAppend = String(data.updates.summaryAppend);
  }
  return {
    engine: 'ai:' + aiConfig.model,
    privacyReport: vault.getReport(),
    changeSummary: data.changeSummary || '已整合最新补充通知',
    updates,
    addTimeline: Array.isArray(data.addTimeline) ? data.addTimeline.slice(0, 6) : [],
    addChecklist: Array.isArray(data.addChecklist)
      ? data.addChecklist.slice(0, 6).map((c, i) => ({
          id: 'ck_' + Date.now().toString(36) + '_' + i,
          t: String(c.t || c),
          done: false,
          due: /^\d{4}-\d{2}-\d{2}$/.test(String(c.due || '')) ? c.due : (updates.deadline || activity.deadline || addDaysStr(2))
        }))
      : [],
    updatedGroupNotice: data.updatedGroupNotice || '',
    cleanText: cleaned
  };
}

async function generateActivityMaterialWithAI(activity, kind, aiConfig, students) {
  const vault = privacyGuard.createPrivacyVault({
    baseUrl: aiConfig && aiConfig.baseUrl,
    students: students || [],
    pseudonymize: !(aiConfig && aiConfig.pseudonymize === false)
  });
  const kindMap = {
    urge: '一段紧急但亲切的微信/QQ群截止前催交通知文案（含时间、地点、联系人，不超过220字）',
    plan: '一份结构清晰的高校活动组织实施方案与现场分工预案（Markdown 格式，含背景、流程、分工、时间节点、安全应急预案）',
    news: '一篇符合高校学院官网和微信公众号风格的规范活动新闻稿/推文初稿（含吸引人的标题、导语、主体过程与育人升华，约500-700字）',
    summary: '一份适合辅导员月报或年度述职使用的结构化活动复盘总结（数据清晰、语言干练体制内公文风）'
  };
  const prompt = [
    `请根据以下高校学生活动信息，为辅导员生成：${kindMap[kind] || kindMap.summary}`,
    `活动信息：${JSON.stringify({
      title: activity.title,
      category: activity.category,
      dept: activity.dept,
      audience: activity.audience,
      deadline: activity.deadline,
      eventDate: activity.eventDate,
      location: activity.location,
      owner: activity.owner,
      contact: activity.contact,
      budget: activity.budget,
      summary: activity.summary,
      checklist: (activity.checklist || []).map(c => ({ step: c.t, done: c.done, due: c.due })),
      attachments: (activity.attachments || []).map(a => a.name)
    })}`,
    activity.rawText ? `补充原文参考：\n${String(activity.rawText).slice(0, 3000)}` : ''
  ].filter(Boolean).join('\n\n');

  const res = await callChatCompletion(aiConfig, vault.scrubMessages([
    { role: 'system', content: '你是经验丰富的高校本科生辅导员和学生会指导老师写作助理，表达严谨、得体、接地气，直接输出成品文案。' },
    { role: 'user', content: prompt }
  ]), { temperature: 0.55, timeoutMs: 45000 });

  return { engine: 'ai:' + aiConfig.model, text: vault.restoreText(res.content), privacyReport: vault.getReport() };
}

async function askAssistantWithAI(question, contextSummary, aiConfig, students) {
  const vault = privacyGuard.createPrivacyVault({
    baseUrl: aiConfig && aiConfig.baseUrl,
    students: students || [],
    pseudonymize: !(aiConfig && aiConfig.pseudonymize === false)
  });
  const sys = [
    '你是高校本科生辅导员暨学院学生会指导老师的专属 AI 工作助手。',
    '回答务实、条理清晰、符合中国高校学工与共青团/学生会工作语境，直接给出可复制使用的成品文案、清单或建议。',
    '下方提供的是当前工作台的脱敏工作概况（不含学生身份证号与手机号等敏感隐私），可结合回答用户问题：',
    String(contextSummary || '暂无工作台摘要').slice(0, 4000)
  ].join('\n');

  const res = await callChatCompletion(aiConfig, vault.scrubMessages([
    { role: 'system', content: sys },
    { role: 'user', content: String(question || '').slice(0, 6000) }
  ]), { temperature: 0.5, timeoutMs: 50000 });

  return { engine: 'ai:' + aiConfig.model, reply: vault.restoreText(res.content), elapsedMs: res.elapsedMs, privacyReport: vault.getReport() };
}

/* ======================== AI COPILOT WITH WORKBENCH TOOL CALLING ======================== */
const COPILOT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'create_activity',
      description: '在活动中心创建一个新的活动板块',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '活动名称' },
          mainCat: { type: 'string', enum: ['班级', '学生会'] },
          subCat: { type: 'string', description: '二级分类名' },
          dept: { type: 'string' },
          audience: { type: 'string' },
          deadline: { type: 'string', description: 'YYYY-MM-DD' },
          eventDate: { type: 'string', description: 'YYYY-MM-DD' },
          location: { type: 'string' },
          owner: { type: 'string' },
          budget: { type: 'number' },
          summary: { type: 'string' },
          checklist: { type: 'array', items: { type: 'string' }, description: '执行步骤文本列表' },
          groupNotice: { type: 'string', description: '给学生转发的群通知文案' }
        },
        required: ['title']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_activity',
      description: '修改已有活动的字段、追加执行步骤、勾选完成步骤、更新群通知或归档活动',
      parameters: {
        type: 'object',
        properties: {
          activityTitle: { type: 'string', description: '目标活动名称（模糊匹配）' },
          mainCat: { type: 'string', enum: ['班级', '学生会'] },
          subCat: { type: 'string' },
          deadline: { type: 'string' },
          eventDate: { type: 'string' },
          location: { type: 'string' },
          owner: { type: 'string' },
          budget: { type: 'number' },
          summary: { type: 'string' },
          groupNotice: { type: 'string' },
          addSteps: { type: 'array', items: { type: 'string' } },
          completeStepKeywords: { type: 'array', items: { type: 'string' } },
          archived: { type: 'boolean' },
          archiveNote: { type: 'string' }
        },
        required: ['activityTitle']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_task',
      description: '在任务清单中新增一条或多条待办任务',
      parameters: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                t: { type: 'string', description: '任务内容' },
                date: { type: 'string', description: 'YYYY-MM-DD' },
                mainCat: { type: 'string', enum: ['班级', '学生会'] },
                subCat: { type: 'string' },
                prio: { type: 'string', enum: ['高', '中'] }
              },
              required: ['t']
            }
          }
        },
        required: ['items']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_task',
      description: '批量修改、完成、顺延日期或归档已有任务',
      parameters: {
        type: 'object',
        properties: {
          keyword: { type: 'string', description: '任务关键词，填 ALL_TODAY_TODO 表示今天所有未完成任务' },
          status: { type: 'string', enum: ['todo', 'done'] },
          deferDays: { type: 'number', description: '顺延天数，如 1 表示顺延明天' },
          newDate: { type: 'string' },
          archived: { type: 'boolean' }
        },
        required: ['keyword']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_student',
      description: '按姓名（可选班级）更新某位学生的标签、状态、备注或宿舍（严禁涉及敏感身份证）',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          cls: { type: 'string' },
          type: { type: 'string', description: '普通学生/班干部/学生会骨干/重点关注/心理关注/学业预警/困难生' },
          status: { type: 'string' },
          note: { type: 'string' },
          appendNote: { type: 'string' }
        },
        required: ['name']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_talk',
      description: '录入一条谈心谈话记录（如提供 nextDate 将同步创建下次回访跟进计划）',
      parameters: {
        type: 'object',
        properties: {
          stu: { type: 'string' },
          cls: { type: 'string' },
          date: { type: 'string' },
          place: { type: 'string' },
          type: { type: 'string' },
          risk: { type: 'string', enum: ['高', '中', '低'] },
          summary: { type: 'string' },
          action: { type: 'string' },
          nextDate: { type: 'string' }
        },
        required: ['stu', 'summary']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_reminder',
      description: '创建精确到分钟的单次或循环（每天/每周/每月）定时提醒',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          date: { type: 'string', description: 'YYYY-MM-DD（循环提醒可省略）' },
          time: { type: 'string', description: 'HH:MM 如 14:30' },
          repeat: { type: 'string', enum: ['once', 'daily', 'weekly', 'monthly'] },
          weekDays: { type: 'array', items: { type: 'number' }, description: '0=周日,1=周一..6=周六' },
          monthDay: { type: 'number', description: '1..31' },
          leadMinutes: { type: 'number', description: '提前分钟数：0/15/60/1440' },
          urgent: { type: 'boolean', description: '是否弹窗强提醒' },
          note: { type: 'string' }
        },
        required: ['title', 'time']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'manage_leave',
      description: '为学生登记离校请假或标记已返校销假',
      parameters: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['create', 'return'] },
          stu: { type: 'string' },
          cls: { type: 'string' },
          reasonType: { type: 'string', description: '事假/病假/竞赛/返乡/其他' },
          leaveDate: { type: 'string' },
          returnDate: { type: 'string' },
          returnTime: { type: 'string', description: 'HH:MM 如 21:00' },
          destination: { type: 'string' },
          parentInformed: { type: 'boolean' },
          note: { type: 'string' }
        },
        required: ['mode', 'stu']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'manage_union_event',
      description: '新增或修改学院学生会活动（审批阶段、经费预算、报销状态、归档）',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          dept: { type: 'string' },
          owner: { type: 'string' },
          date: { type: 'string' },
          budget: { type: 'number' },
          stage: { type: 'string', enum: ['策划初稿', '老师初审', '学院审批', '筹备开展', '报销归档'] },
          reimburseStatus: { type: 'string', enum: ['未开票', '已收发票', '已交财务', '已打款到账'] },
          venue: { type: 'string' },
          note: { type: 'string' },
          archived: { type: 'boolean' }
        },
        required: ['title']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_notice_tpl',
      description: '在通知工具箱中保存一条常用通知文案模板',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          cat: { type: 'string', enum: ['班级', '学生会'] },
          body: { type: 'string' }
        },
        required: ['title', 'body']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'delete_item',
      description: '删除指定条目（高危操作，前端将强制人工二次确认）',
      parameters: {
        type: 'object',
        properties: {
          targetType: { type: 'string', enum: ['activity', 'task', 'reminder', 'union_event', 'affair', 'talk'] },
          keyword: { type: 'string', description: '要删除条目的准确标题或关键词' }
        },
        required: ['targetType', 'keyword']
      }
    }
  },
  // v1.0.3 B7: 5 new v1.2 collection & review write tools
  {
    type: 'function',
    function: {
      name: 'configure_collection',
      description: '开启或调整某活动的手机自助收件设置（材料项、单文件大小上限、截止时间、开放范围、自动规范命名模板）',
      parameters: {
        type: 'object',
        properties: {
          activityTitle: { type: 'string', description: '目标活动名称（模糊匹配）' },
          enabled: { type: 'boolean', description: '是否开启手机收件通道' },
          slots: { type: 'array', items: { type: 'string' }, description: '需收集的材料项列表，如 ["申请表","成绩单"]' },
          maxFileSizeMB: { type: 'number', description: '单文件上限(MB)，默认50' },
          expireAt: { type: 'string', description: '收件截止日期 YYYY-MM-DD' },
          allowScope: { type: 'string', enum: ['all_active', 'participants_only'] },
          namingTemplate: { type: 'string', description: '如 {班级}_{学号}_{姓名}_{材料项}' }
        },
        required: ['activityTitle']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'manage_participants',
      description: '为某活动批量勾选添加参选学生（按班级名或学生姓名列表），或移除尚未提交材料的学生',
      parameters: {
        type: 'object',
        properties: {
          activityTitle: { type: 'string' },
          mode: { type: 'string', enum: ['add', 'remove'] },
          classes: { type: 'array', items: { type: 'string' }, description: '按班级批量添加/移除' },
          names: { type: 'array', items: { type: 'string' }, description: '按学生姓名列表添加/移除' }
        },
        required: ['activityTitle', 'mode']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'draft_review_feedback',
      description: '为活动里指定参选学生草拟审核/退回修改意见（仅写入备注建议，需老师确认生效，绝不擅自物理删除磁盘文件）',
      parameters: {
        type: 'object',
        properties: {
          activityTitle: { type: 'string' },
          studentName: { type: 'string' },
          suggestedStatus: { type: 'string', enum: ['approved', 'rejected', 'pending'] },
          reviewNote: { type: 'string', description: '具体的审核备注或退回修改意见' }
        },
        required: ['activityTitle', 'studentName', 'reviewNote']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'reapply_naming_rule',
      description: '修改活动的文件命名模板，并准备对在盘所有已提交材料一键重命名（需老师点击确认卡片后才执行磁盘改名）',
      parameters: {
        type: 'object',
        properties: {
          activityTitle: { type: 'string' },
          namingTemplate: { type: 'string', description: '新命名模板，如 {年级}_{班级}_{学号}_{姓名}_{活动名}' }
        },
        required: ['activityTitle', 'namingTemplate']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'prepare_approved_pack',
      description: '准备将某活动中「审核通过」的全部规范材料打包导出为 ZIP（前端展示统计并由老师点击确认导出）',
      parameters: {
        type: 'object',
        properties: {
          activityTitle: { type: 'string' }
        },
        required: ['activityTitle']
      }
    }
  },
  // v1.0.4: Newsroom Copilot Write Tool
  {
    type: 'function',
    function: {
      name: 'create_news_draft',
      description: '在「新闻宣传工坊」中创建一篇高校活动新闻稿草稿（支持官网通稿、微信公众号推文、上级简报或班级快讯）',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '新闻标题' },
          subtitle: { type: 'string', description: '副标题（可选）' },
          format: { type: 'string', enum: ['official', 'wechat', 'brief', 'flash'], description: 'official=官网通稿, wechat=官微推文, brief=上级简报, flash=班级快讯' },
          scene: { type: 'string', description: '主题班会/学风建设/文体活动/志愿实践/学术讲座/竞赛获奖/安全教育/资助育人/学生会工作/党团日活动' },
          mainCat: { type: 'string', enum: ['班级', '学生会'] },
          activityTitle: { type: 'string', description: '关联活动名称（可选）' },
          eventDate: { type: 'string', description: 'YYYY-MM-DD' },
          content: { type: 'string', description: '完整新闻稿正文（多段换行）' }
        },
        required: ['title', 'content']
      }
    }
  },
  // v1.0.3 B7: 2 read-only safe lookup tools (breaks the 30-student context truncation blind spot!)
  {
    type: 'function',
    function: {
      name: 'query_students_safe',
      description: '只读检索全量花名册（不受 30 人预览限制），支持按关键词/班级/年级/标签/宿舍/学籍筛选，仅返回脱敏基础信息（不含身份证与手机号）',
      parameters: {
        type: 'object',
        properties: {
          keyword: { type: 'string', description: '姓名/学号/宿舍/备注模糊词' },
          cls: { type: 'string', description: '班级筛选' },
          grade: { type: 'string', description: '年级筛选' },
          type: { type: 'string', description: '标签筛选如 重点关注/心理关注/学业预警/班干部/困难生' },
          enrollStatus: { type: 'string', description: '学籍状态筛选如 在籍/休学/留级/转专业' },
          limit: { type: 'number', description: '最多返回条数，默认40，上限80' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'query_activity_submissions',
      description: '只读查询某活动完整的参选与材料收交审核进度（含待提交、待审核、已通过、退回修改明细名单及文件名）',
      parameters: {
        type: 'object',
        properties: {
          activityTitle: { type: 'string', description: '活动名称关键词' },
          statusFilter: { type: 'string', enum: ['all', 'not_submitted', 'pending', 'approved', 'rejected'] }
        },
        required: ['activityTitle']
      }
    }
  }
];

const READ_ONLY_COPILOT_TOOLS = new Set(['query_students_safe', 'query_activity_submissions']);

function executeReadOnlyCopilotTool(toolName, args, workspaceData) {
  const data = workspaceData || {};
  if (toolName === 'query_students_safe') {
    const list = Array.isArray(data.students) ? data.students : [];
    const kw = String((args && args.keyword) || '').trim().toLowerCase();
    const cls = String((args && args.cls) || '').trim().toLowerCase();
    const grade = String((args && args.grade) || '').trim().toLowerCase();
    const type = String((args && args.type) || '').trim().toLowerCase();
    const enroll = String((args && args.enrollStatus) || '').trim().toLowerCase();
    const lim = Math.max(1, Math.min(80, Number((args && args.limit) || 40)));

    const matched = list.filter(s => {
      if (!s) return false;
      if (cls && !String(s.cls || '').toLowerCase().includes(cls)) return false;
      if (grade && !String(s.grade || '').toLowerCase().includes(grade)) return false;
      if (type && !String(s.type || '').toLowerCase().includes(type)) return false;
      if (enroll && String(s.enrollStatus || '在籍').toLowerCase() !== enroll) return false;
      if (kw) {
        const hay = `${s.n || ''} ${s.sid || ''} ${s.cls || ''} ${s.dorm || ''} ${s.type || ''} ${s.note || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    return {
      totalStudents: list.length,
      matchedCount: matched.length,
      shownCount: Math.min(matched.length, lim),
      students: matched.slice(0, lim).map(s => ({
        n: s.n || '',
        sid: s.sid || '',
        cls: s.cls || '',
        grade: s.grade || '',
        dorm: s.dorm || '',
        type: s.type || '普通学生',
        enrollStatus: s.enrollStatus || '在籍',
        note: String(s.note || '').slice(0, 60)
      }))
    };
  }
  if (toolName === 'query_activity_submissions') {
    const acts = Array.isArray(data.activities) ? data.activities : [];
    const kw = String((args && args.activityTitle) || '').trim().toLowerCase();
    const act = acts.find(a => a && String(a.title || '').toLowerCase().includes(kw));
    if (!act) return { found: false, message: '未找到匹配的活动：' + (args && args.activityTitle) };
    const parts = Array.isArray(act.participantsList) ? act.participantsList : [];
    const filter = (args && args.statusFilter) || 'all';
    const counts = { total: parts.length, not_submitted: 0, pending: 0, approved: 0, rejected: 0 };
    parts.forEach(p => {
      const st = (p && p.reviewStatus) || 'not_submitted';
      if (counts[st] !== undefined) counts[st]++;
    });
    const filtered = filter === 'all' ? parts : parts.filter(p => ((p && p.reviewStatus) || 'not_submitted') === filter);
    return {
      found: true,
      title: act.title,
      deadline: act.deadline || '',
      collectionEnabled: !!(act.collection && act.collection.enabled),
      slots: (act.collection && act.collection.slots) || [],
      namingTemplate: (act.collection && act.collection.namingTemplate) || '',
      counts,
      participants: filtered.slice(0, 60).map(p => ({
        n: p.n || '',
        sid: p.sid || '',
        cls: p.cls || '',
        reviewStatus: p.reviewStatus || 'not_submitted',
        reviewNote: p.reviewNote || '',
        files: (p.files || []).filter(f => f && !f.archivedOld).map(f => ({ slot: f.slot, storedName: f.storedName, size: f.size }))
      }))
    };
  }
  return { error: 'unknown_read_tool' };
}

async function runAiCopilotTurn(historyMessages, workspaceContext, customCatConfig, aiConfig, opts) {
  const options = opts || {};
  const baseUrl = String((aiConfig && aiConfig.baseUrl) || '').trim().replace(/\/+$/, '');
  const apiKey = String((aiConfig && aiConfig.apiKey) || '').trim();
  const model = String(options.modelOverride || (aiConfig && aiConfig.model) || '').trim();
  const effort = ['off', 'low', 'medium', 'high'].includes(options.reasoningEffort) ? options.reasoningEffort : 'medium';
  const attachments = Array.isArray(options.attachments) ? options.attachments : [];
  const workspaceData = options.workspaceData || {};
  const students = Array.isArray(workspaceData.students) ? workspaceData.students : [];

  if (!baseUrl || !apiKey || !model) {
    throw new Error('请先在左侧「第三方 AI 设置」中配置 DeepSeek 等 API Key');
  }

  const vault = privacyGuard.createPrivacyVault({
    baseUrl,
    students,
    pseudonymize: !(aiConfig && aiConfig.pseudonymize === false)
  });

  const cfg = customCatConfig || DEFAULT_CAT_CONFIG;
  const now = new Date();
  const nowStr = `${localDateStr(now)} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} 周${['日', '一', '二', '三', '四', '五', '六'][now.getDay()]}`;

  const effortGuide = {
    off: '【推理档位：极速】请直奔重点、简洁高效作答，无需展开冗长推理步骤。',
    low: '【推理档位：低】请清晰简明地分析并直接给出结果或工具调用。',
    medium: '【推理档位：中】请结合辅导员工作场景做条理清晰的分析，兼顾细节与可执行性。',
    high: '【推理档位：高/深度推理】请先全面权衡时间冲突、风险边界、学生工作规范与执行链路，给出高度严谨、细致周全的方案与精确工具调用。'
  }[effort];

  const sysPrompt = [
    '你是「辅导员工作台」右侧内置的 AI 副驾驶，服务高校本科生辅导员兼学院学生会指导老师。',
    `当前准确时间：${nowStr}。`,
    effortGuide,
    `可用二级分类：班级=[${(cfg['班级'] || []).join('、')}]；学生会=[${(cfg['学生会'] || []).join('、')}]。`,
    '当需要查询完整学生花名册（超过概览人数）或活动具体收件/审核名单时，可主动调用只读工具 query_students_safe 或 query_activity_submissions 精准查询！',
    '当用户提出修改、新建、排期、归档、开启收件、勾选参选名单、改命名规则、录谈心、请销假、设提醒等工作台操作请求时，请积极调用对应工具（支持一次返回多个工具调用），并在文字回复中简洁说明你准备执行什么。',
    '当用户随消息附带了文档/压缩包/表格内容时，请充分精读文件内容并按用户要求总结、提取或直接调用工作台工具建活动/任务/通知。',
    '当用户只是咨询、总结、写文案、查数据时，直接输出高质量可直接复制的中文成品文案，不调用写工具。',
    '当前工作台实时脱敏状态（不含学生身份证与手机号）：',
    String(workspaceContext || '').slice(0, 5000)
  ].join('\n');

  const cleanHistory = (Array.isArray(historyMessages) ? historyMessages : [])
    .slice(-10)
    .map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 4000) }))
    .filter(m => m.content);

  if (attachments.length && cleanHistory.length) {
    const attText = attachments.map((a, idx) => {
      const body = String(a.text || '').trim();
      return `--- 附件 ${idx + 1}：${a.name || '未命名文件'} (${a.chars || body.length}字) ---\n${body ? body.slice(0, 8000) : (a.warning || '（无提取文本）')}`;
    }).join('\n\n');
    const lastIdx = cleanHistory.length - 1;
    if (cleanHistory[lastIdx].role === 'user') {
      cleanHistory[lastIdx] = {
        role: 'user',
        content: cleanHistory[lastIdx].content + '\n\n[用户随本条消息附带的文件内容如下]\n' + attText
      };
    }
  }

  const endpoint = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : `${baseUrl}/chat/completions`;
  const start = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), effort === 'high' ? 85000 : 60000);
  const supportsEffortParam = effort !== 'off' && /reasoner|^o1|^o3|^o4|gpt-5|gemini|thinking|r1|v4/i.test(model);

  async function doFetchMessages(msgsIn, withTools, withEffort) {
    const body = { model, messages: msgsIn };
    if (!/reasoner|^o1|^o3|^o4/i.test(model)) body.temperature = effort === 'high' ? 0.2 : 0.3;
    if (withEffort) body.reasoning_effort = effort;
    if (withTools && !/reasoner/i.test(model)) {
      body.tools = COPILOT_TOOLS;
      body.tool_choice = 'auto';
    }
    return await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
  }

  try {
    let convMsgs = vault.scrubMessages([{ role: 'system', content: sysPrompt }, ...cleanHistory]);
    let usedFallbackProtocol = false;
    let useTools = true;
    let useEffort = supportsEffortParam;
    let finalMsg = {};
    let readLookupsCount = 0;

    // Up to 2 automatic rounds for read-only lookup tools (query_students_safe / query_activity_submissions)
    for (let round = 0; round < 3; round++) {
      let resp = await doFetchMessages(convMsgs, useTools, useEffort);
      if (!resp.ok && useEffort && (resp.status === 400 || resp.status === 422)) {
        useEffort = false;
        resp = await doFetchMessages(convMsgs, useTools, false);
      }
      if (!resp.ok && useTools && (resp.status === 400 || resp.status === 422)) {
        useTools = false;
        usedFallbackProtocol = true;
        const compatSys = vault.scrubText(sysPrompt + '\n如果涉及操作工作台，请在回答末尾附一个 ```wb-actions\n[{"tool":"create_task","args":{...}}]\n``` JSON 数组，支持的工具名：create_activity, update_activity, create_task, update_task, update_student, create_talk, create_reminder, manage_leave, manage_union_event, create_notice_tpl, configure_collection, manage_participants, draft_review_feedback, reapply_naming_rule, prepare_approved_pack, delete_item。');
        convMsgs = [{ role: 'system', content: compatSys }, ...convMsgs.slice(1)];
        resp = await doFetchMessages(convMsgs, false, false);
      }
      if (!resp.ok) {
        const errTxt = await resp.text().catch(() => '');
        throw new Error(`HTTP ${resp.status}：${errTxt.slice(0, 180) || resp.statusText}`);
      }
      const data = await resp.json();
      finalMsg = (data && data.choices && data.choices[0] && data.choices[0].message) || {};

      const tcs = Array.isArray(finalMsg.tool_calls) ? finalMsg.tool_calls : [];
      const readCalls = tcs.filter(tc => tc && tc.function && READ_ONLY_COPILOT_TOOLS.has(tc.function.name));
      const writeCalls = tcs.filter(tc => tc && tc.function && !READ_ONLY_COPILOT_TOOLS.has(tc.function.name));

      if (readCalls.length && !writeCalls.length && round < 2) {
        convMsgs.push({ role: 'assistant', content: finalMsg.content || '', tool_calls: tcs });
        for (const tc of readCalls) {
          let parsedArgs = {};
          try { parsedArgs = typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments) : (tc.function.arguments || {}); } catch (e) {}
          const restoredArgs = vault.restoreDeep(parsedArgs);
          const toolRes = executeReadOnlyCopilotTool(tc.function.name, restoredArgs, workspaceData);
          readLookupsCount++;
          convMsgs.push({
            role: 'tool',
            tool_call_id: tc.id || ('call_' + readLookupsCount),
            content: vault.scrubText(JSON.stringify(toolRes))
          });
        }
        continue;
      }
      break;
    }

    let reply = vault.restoreText(String(finalMsg.content || '').trim());
    const reasoningContent = vault.restoreText(String(finalMsg.reasoning_content || finalMsg.reasoning || '').trim());
    const actions = [];

    if (Array.isArray(finalMsg.tool_calls) && finalMsg.tool_calls.length) {
      for (const tc of finalMsg.tool_calls) {
        const fnName = tc && tc.function && tc.function.name;
        const rawArgs = tc && tc.function && tc.function.arguments;
        if (!fnName || READ_ONLY_COPILOT_TOOLS.has(fnName)) continue;
        try {
          const parsedArgs = typeof rawArgs === 'string' ? JSON.parse(rawArgs) : (rawArgs || {});
          const restoredArgs = vault.restoreDeep(parsedArgs);
          actions.push({ tool: fnName, args: restoredArgs, risk: fnName === 'delete_item' ? 'high' : 'normal' });
        } catch (e) {}
      }
    } else if (reply) {
      const blockM = reply.match(/```wb-actions\s*([\s\S]*?)```/i);
      if (blockM) {
        try {
          const arr = JSON.parse(blockM[1].trim());
          if (Array.isArray(arr)) {
            for (const it of arr) {
              if (it && it.tool && !READ_ONLY_COPILOT_TOOLS.has(it.tool)) {
                actions.push({ tool: String(it.tool), args: vault.restoreDeep(it.args || {}), risk: it.tool === 'delete_item' ? 'high' : 'normal' });
              }
            }
          }
        } catch (e) {}
        reply = reply.replace(/```wb-actions[\s\S]*?```/gi, '').trim();
      }
    }

    if (!reply && actions.length) {
      reply = `我已为你准备好 ${actions.length} 项工作台操作，请核对下方变更明细：`;
    }
    const effortLabels = { off: '极速', low: '低推理', medium: '中推理', high: '高推理' };
    return {
      ok: true,
      reply: reply || '已收到你的消息。',
      reasoningContent,
      actions,
      readLookupsCount,
      privacyReport: vault.getReport(),
      engine: 'ai:' + model + ' · ' + (effortLabels[effort] || effort) + (usedFallbackProtocol ? ' (compat)' : ''),
      elapsedMs: Date.now() - start
    };
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error('AI 响应超时，请检查网络或适当调低推理强度');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/* ======================== VOICE SPEECH-TO-TEXT (OpenAI / SiliconFlow SenseVoice / Whisper Compatible) ======================== */
async function transcribeAudioWithAI(audioBase64, mimeType, aiConfig) {
  const sttUrlRaw = String((aiConfig && aiConfig.sttUrl) || '').trim();
  const baseUrlRaw = String((aiConfig && aiConfig.baseUrl) || '').trim();
  const baseUrl = (sttUrlRaw || baseUrlRaw).replace(/\/+$/, '');
  const apiKey = String((aiConfig && aiConfig.sttApiKey) || (aiConfig && aiConfig.apiKey) || '').trim();
  const sttModel = String((aiConfig && aiConfig.sttModel) || '').trim()
    || (/siliconflow/i.test(baseUrl) ? 'FunAudioLLM/SenseVoiceSmall' : 'whisper-1');

  if (!baseUrl || !apiKey) {
    throw new Error('未配置语音转写 API（可在「第三方 AI 设置」中配置硅基流动 SenseVoiceSmall 或 OpenAI Whisper，或直接使用系统自带听写：Mac 双击 Fn / Win+H）');
  }

  const endpoint = /\/audio\/transcriptions$/i.test(baseUrl)
    ? baseUrl
    : baseUrl.replace(/\/chat\/completions$/i, '') + '/audio/transcriptions';
  const buf = Buffer.from(String(audioBase64 || ''), 'base64');
  if (!buf.length) throw new Error('录音数据为空，请重试');

  const ext = /mp4|m4a/i.test(mimeType) ? 'm4a' : (/ogg/i.test(mimeType) ? 'ogg' : (/wav/i.test(mimeType) ? 'wav' : 'webm'));
  const form = new FormData();
  form.append('file', new Blob([buf], { type: mimeType || 'audio/webm' }), `voice.${ext}`);
  form.append('model', sttModel);
  form.append('language', 'zh');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}` },
      body: form,
      signal: ctrl.signal
    });
    if (!resp.ok) {
      const errTxt = await resp.text().catch(() => '');
      throw new Error(`语音接口 HTTP ${resp.status}：${errTxt.slice(0, 140) || resp.statusText}`);
    }
    const data = await resp.json().catch(() => null);
    const text = String((data && (data.text || (data.result && data.result.text))) || '').trim();
    if (!text) throw new Error('未识别出有效语音内容，请靠近麦克风重试');
    return { ok: true, text, model: sttModel };
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error('语音转写超时（>30秒）');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function generateDebriefReportWithAI(reportStats, periodLabel, aiConfig, students) {
  const vault = privacyGuard.createPrivacyVault({
    baseUrl: aiConfig && aiConfig.baseUrl,
    students: students || [],
    pseudonymize: !(aiConfig && aiConfig.pseudonymize === false)
  });
  const prompt = [
    `请根据以下高校本科生辅导员在「${periodLabel}」期间的真实工作归档统计数据，撰写一篇专业、干练、有育人高度的体制内风格述职/阶段复盘总结报告（Markdown 格式，含一、总体成效；二、班级管理与育人工作；三、学院学生会指导成效；四、不足与下阶段计划）。`,
    '务必严格基于给定真实数据，严禁凭空编造未提供的数字或活动名称！',
    '真实统计数据如下：',
    JSON.stringify(reportStats, null, 2).slice(0, 8000)
  ].join('\n\n');

  const res = await callChatCompletion(aiConfig, vault.scrubMessages([
    { role: 'system', content: '你是高校学工系统资深文字材料助理，严守数据真实性，文风严谨得体、条理清晰。' },
    { role: 'user', content: prompt }
  ]), { temperature: 0.45, timeoutMs: 50000 });
  return { engine: 'ai:' + aiConfig.model, text: vault.restoreText(res.content), privacyReport: vault.getReport() };
}

/* ======================== STAGE-2 AI SUBMISSION COMPLIANCE PRE-AUDITOR (v1.0.3 N1) ======================== */
async function preAuditSubmissionWithAI(activity, participant, extractedText, aiConfig, students) {
  const vault = privacyGuard.createPrivacyVault({
    baseUrl: aiConfig && aiConfig.baseUrl,
    students: students || [],
    pseudonymize: !(aiConfig && aiConfig.pseudonymize === false)
  });
  const prompt = [
    '你是高校辅导员的材料初审助手。请对比活动通知要求与学生提交的文档摘录，做客观、简洁的合规性预审。',
    '输出纯 JSON 对象（不要 Markdown 代码块）：',
    '{',
    '  "level": "green" | "yellow" | "red",',
    '  "summary": "一句话总结审核印象（45字内）",',
    '  "issues": ["发现的缺漏、偏题或格式问题；如无问题则空数组"],',
    '  "suggestedNote": "若需退回修改，给出礼貌具体的一句话退回修改意见；若通过则空字符串"',
    '}',
    `活动名称：${activity.title || ''}`,
    `活动摘要与要求：${String(activity.summary || '').slice(0, 600)}`,
    activity.rawText ? `通知要求节选：${String(activity.rawText).slice(0, 1200)}` : '',
    `提交学生：${participant.n || ''}（${participant.cls || ''}，学号 ${participant.sid || ''}）`,
    `学生提交材料正文摘录：\n${String(extractedText || '').slice(0, 4500)}`
  ].filter(Boolean).join('\n');

  const res = await callChatCompletion(aiConfig, vault.scrubMessages([
    { role: 'system', content: '你只输出合法的纯 JSON 对象，绝不编造文档中不存在的事实。' },
    { role: 'user', content: prompt }
  ]), { temperature: 0.15, maxTokens: 600, timeoutMs: 35000 });

  const m = vault.restoreText(res.content).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('预审模型未返回有效 JSON');
  const parsed = vault.restoreDeep(JSON.parse(m[0]));
  const level = ['green', 'yellow', 'red'].includes(parsed.level) ? parsed.level : 'yellow';
  return {
    ok: true,
    level,
    summary: String(parsed.summary || '').slice(0, 120),
    issues: Array.isArray(parsed.issues) ? parsed.issues.map(x => String(x || '').trim()).filter(Boolean).slice(0, 6) : [],
    suggestedNote: String(parsed.suggestedNote || '').slice(0, 200),
    privacyReport: vault.getReport()
  };
}

/* ======================== v1.0.4 AI NEWSROOM WRITER & 4-FORMAT REWRITER (PRIVACY-GUARDED) ======================== */
const NEWS_FORMAT_PROMPTS = {
  official: '高校学院官网正式新闻通稿（语言庄重严谨、倒金字塔结构、事实准确、含清晰导语、过程段落与育人升华结尾，约550~900字，正文不用Markdown星号）',
  wechat: '高校学院微信公众号推文（标题有吸引力、导语温暖有感染力、正文中可带「一、」「二、」「三、」清晰小标题，自然流畅，适合配图阅读，约600~1000字，正文不用Markdown星号）',
  brief: '上报学校学工部/校团委的工作简报（300~500字精炼干货、突出参与规模、关键举措与育人实效，不讲空话，正文不用Markdown星号）',
  flash: '班级群与朋友圈现场热乎快讯（90~160字、轻快有温度，适合第一时间播报传播）'
};

async function generateNewsArticleWithAI(input, aiConfig, students) {
  const vault = privacyGuard.createPrivacyVault({
    baseUrl: aiConfig && aiConfig.baseUrl,
    students: students || [],
    pseudonymize: !(aiConfig && aiConfig.pseudonymize === false)
  });
  const fmt = NEWS_FORMAT_PROMPTS[input && input.format] ? input.format : 'official';
  const prompt = [
    `你是中国高校本科生辅导员与学院宣传口的资深融媒体采编助理。请根据以下真实素材，撰写一篇：${NEWS_FORMAT_PROMPTS[fmt]}。`,
    '硬性红线：1）严禁凭空编造未提供的领导姓名、具体人数、时间或奖项；2）严守高校官方宣传规范与政治表述准确；3）只输出合法纯 JSON 对象（不要 Markdown 代码块）：',
    '{',
    '  "title": "精准吸引人的新闻标题（28字内）",',
    '  "subtitle": "副标题（官网通稿可留空，官微可写简短导读）",',
    '  "content": "完整新闻稿正文（段落之间空一行，禁止出现 ** 等 Markdown 符号）"',
    '}',
    `活动/主题名称：${(input && (input.activityTitle || input.title)) || '学院学生活动'}`,
    `宣传场景：${(input && input.scene) || '学生活动'}`,
    `活动日期：${(input && input.eventDate) || localDateStr(new Date())}`,
    (input && input.location) ? `地点：${input.location}` : '',
    (input && input.organizer) ? `主办/牵头：${input.organizer}` : '',
    (input && input.audience) ? `面向群体：${input.audience}` : '',
    (input && input.attendees) ? `出席领导/嘉宾（务必按所给顺序与头衔书写）：${input.attendees}` : '',
    (input && input.headcount) ? `参与规模：${input.headcount}` : '',
    (input && input.highlights) ? `现场要点与过程素材：\n${String(input.highlights).slice(0, 4000)}` : '',
    (input && input.quotes) ? `领导讲话/师生采访金句：\n${String(input.quotes).slice(0, 1500)}` : ''
  ].filter(Boolean).join('\n');

  const res = await callChatCompletion(aiConfig, vault.scrubMessages([
    { role: 'system', content: '你只输出合法纯 JSON 对象，文风贴合中国高校官网/官微宣传规范，严禁捏造未提供的事实。' },
    { role: 'user', content: prompt }
  ]), { temperature: 0.45, timeoutMs: 50000 });

  const restored = vault.restoreText(res.content);
  const m = restored.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('模型未返回有效 JSON 格式');
  const parsed = vault.restoreDeep(JSON.parse(m[0]));
  return {
    ok: true,
    engine: 'ai:' + aiConfig.model,
    format: fmt,
    title: String(parsed.title || (input && input.activityTitle) || '学院新闻通稿').trim(),
    subtitle: String(parsed.subtitle || '').trim(),
    content: String(parsed.content || '').trim(),
    privacyReport: vault.getReport()
  };
}

async function polishNewsWithAI(article, mode, targetFormat, extraHint, aiConfig, students) {
  const vault = privacyGuard.createPrivacyVault({
    baseUrl: aiConfig && aiConfig.baseUrl,
    students: students || [],
    pseudonymize: !(aiConfig && aiConfig.pseudonymize === false)
  });
  const fmt = NEWS_FORMAT_PROMPTS[targetFormat || (article && article.format)] ? (targetFormat || article.format) : 'official';
  let taskDesc = '';
  if (mode === 'convert') {
    taskDesc = `请将下方原新闻稿改写转换为【${NEWS_FORMAT_PROMPTS[fmt]}】，保持核心事实、人名、日期与数据完全一致，不捏造新数据。`;
  } else if (mode === 'clone_year') {
    taskDesc = `下方是往年的旧新闻稿定稿，请参照其优秀结构与行文风格，结合今年新变化「${extraHint || '更新为今年最新活动'}」，改写成今年新版【${NEWS_FORMAT_PROMPTS[fmt]}】。`;
  } else {
    taskDesc = `请对下方高校新闻稿进行高质量公文与宣传提质润色（修通语病、优化导语与育人升华、消除口水话，保持所有事实人名数据原样不变）。${extraHint ? ('额外要求：' + extraHint) : ''}`;
  }

  const prompt = [
    taskDesc,
    '只输出纯 JSON 对象（不要 Markdown 围栏，正文不要出现 ** 星号）：',
    '{"title":"优化后标题","subtitle":"副标题(可空)","content":"优化后完整正文（段落间空一行）"}',
    `原标题：${(article && article.title) || ''}`,
    `原正文：\n${String((article && article.content) || '').slice(0, 8000)}`
  ].join('\n\n');

  const res = await callChatCompletion(aiConfig, vault.scrubMessages([
    { role: 'system', content: '你只输出合法纯 JSON 对象，严守事实准确性与高校宣传规范。' },
    { role: 'user', content: prompt }
  ]), { temperature: 0.4, timeoutMs: 50000 });

  const restored = vault.restoreText(res.content);
  const m = restored.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('模型未返回有效 JSON 格式');
  const parsed = vault.restoreDeep(JSON.parse(m[0]));
  return {
    ok: true,
    engine: 'ai:' + aiConfig.model,
    format: fmt,
    title: String(parsed.title || (article && article.title) || '').trim(),
    subtitle: String(parsed.subtitle || '').trim(),
    content: String(parsed.content || (article && article.content) || '').trim(),
    privacyReport: vault.getReport()
  };
}

module.exports = {
  DEFAULT_CAT_CONFIG,
  classifyTwoLevel,
  decodeSmart: fileEngine.decodeSmart,
  extractFileText: fileEngine.extractFileText,
  cleanChatNoise,
  parseNoticeLocally,
  parseNoticeWithAI,
  mergeActivityUpdateLocally,
  mergeActivityUpdateWithAI,
  generateActivityMaterialLocally,
  generateActivityMaterialWithAI,
  testAiConnection,
  askAssistantWithAI,
  runAiCopilotTurn,
  executeReadOnlyCopilotTool,
  preAuditSubmissionWithAI,
  generateNewsArticleWithAI,
  polishNewsWithAI,
  transcribeAudioWithAI,
  generateDebriefReportWithAI
};
