/* ==========================================================================
   辅导员工作台 v1.0.4 — 新闻稿采编、三审三校离线排雷与原生含图 .docx 导出引擎
   特点：
   1. 100% 纯 Node.js 零外部依赖（复用 fileEngine.buildZipBuffer）；
   2. 「一稿四变」本地离线引擎：官网通稿 / 微信公众号推文 / 上级简报 / 班级群快讯，内置 10+ 高校经典场景结构；
   3. 「三审三校」高校宣传红线纯本地离线排雷仪：
      - 学院领导/老师标准职务与出场排序校验 + 1字形近姓名误写检测
      - 正文日期与真实星期几硬核交叉校验（支持一键修复）
      - 45+ 条高校高频错别字、涉政规范与标点规范检查（支持一键修复）
      - 学生身份证/手机号/学号隐私防误露 & 资助/心理帮扶类真名保护提示
      - 字数、图注、三审三校落款完整性评分
   4. 原生 OOXML .docx Word 导出器：规范公文样式、首行缩进、居中内嵌压缩配图 + 图注 + 文末三审三校审批表。
   ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const fileEngine = require('./fileEngine');
const privacyGuard = require('./privacyGuard');

const NEWS_SCENES = [
  '主题班会', '学风建设', '文体活动', '志愿实践', '学术讲座',
  '竞赛获奖', '安全教育', '资助育人', '学生会工作', '党团日活动', '其他宣传'
];

const NEWS_FORMATS = {
  official: { label: '学院官网通稿', desc: '严谨庄重、倒金字塔结构、规范图注与三审三校落款', idealMin: 400, idealMax: 1300 },
  wechat: { label: '微信公众号推文', desc: '吸睛标题、导语金句、分节小标题与温暖互动收尾', idealMin: 350, idealMax: 1800 },
  brief: { label: '校学工部/团委简报', desc: '300~550字精炼干货，突出数据规模与育人实效', idealMin: 200, idealMax: 580 },
  flash: { label: '班级群/朋友圈快讯', desc: '80~160字热乎现场播报，方便第一时间转发传播', idealMin: 50, idealMax: 220 }
};

/* ---------------- 1. 高校高频错别字与宣传规范词典（48条） ---------------- */
const TYPO_RULES = [
  { wrong: '再接再励', right: '再接再厉', cat: '错别字', level: 'red', reason: '规范写法为「再接再厉」（磨厉）' },
  { wrong: '融汇贯通', right: '融会贯通', cat: '错别字', level: 'red', reason: '规范写法为「融会贯通」' },
  { wrong: '一如继往', right: '一如既往', cat: '错别字', level: 'red', reason: '规范写法为「一如既往」' },
  { wrong: '坐无虚席', right: '座无虚席', cat: '错别字', level: 'red', reason: '规范写法为「座无虚席」' },
  { wrong: '不负众望', right: '', cat: 'ok', level: 'ignore', reason: '' },
  { wrong: '不孚众望', right: '不负众望', cat: '用词提醒', level: 'yellow', reason: '「不孚众望」意为“不能使大家信服”，赞扬时应写作「不负众望」' },
  { wrong: '迫不急待', right: '迫不及待', cat: '错别字', level: 'red', reason: '规范写法为「迫不及待」' },
  { wrong: '按步就班', right: '按部就班', cat: '错别字', level: 'red', reason: '规范写法为「按部就班」' },
  { wrong: '责无旁代', right: '责无旁贷', cat: '错别字', level: 'red', reason: '规范写法为「责无旁贷」' },
  { wrong: '义不容词', right: '义不容辞', cat: '错别字', level: 'red', reason: '规范写法为「义不容辞」' },
  { wrong: '身临其镜', right: '身临其境', cat: '错别字', level: 'red', reason: '规范写法为「身临其境」' },
  { wrong: '如火如茶', right: '如火如荼', cat: '错别字', level: 'red', reason: '规范写法为「如火如荼」（tú）' },
  { wrong: '美轮美焕', right: '美轮美奂', cat: '错别字', level: 'red', reason: '规范写法为「美轮美奂」' },
  { wrong: '循序渐进', right: '', cat: 'ok', level: 'ignore', reason: '' },
  { wrong: '循序渐近', right: '循序渐进', cat: '错别字', level: 'red', reason: '规范写法为「循序渐进」' },
  { wrong: '集思广益', right: '', cat: 'ok', level: 'ignore', reason: '' },
  { wrong: '集思广义', right: '集思广益', cat: '错别字', level: 'red', reason: '规范写法为「集思广益」' },
  { wrong: '各舒己见', right: '各抒己见', cat: '错别字', level: 'red', reason: '规范写法为「各抒己见」' },
  { wrong: '精益求精', right: '', cat: 'ok', level: 'ignore', reason: '' },
  { wrong: '受益非浅', right: '受益匪浅', cat: '错别字', level: 'red', reason: '规范写法为「受益匪浅」' },
  { wrong: '获益非浅', right: '获益匪浅', cat: '错别字', level: 'red', reason: '规范写法为「获益匪浅」' },
  { wrong: '耳濡目染', right: '', cat: 'ok', level: 'ignore', reason: '' },
  { wrong: '耳濡目燃', right: '耳濡目染', cat: '错别字', level: 'red', reason: '规范写法为「耳濡目染」' },
  { wrong: '精神抖擞', right: '', cat: 'ok', level: 'ignore', reason: '' },
  { wrong: '精神焕发', right: '', cat: 'ok', level: 'ignore', reason: '' },
  { wrong: '焕然一新', right: '', cat: 'ok', level: 'ignore', reason: '' },
  { wrong: '换然一新', right: '焕然一新', cat: '错别字', level: 'red', reason: '规范写法为「焕然一新」' },
  { wrong: '竭尽权力', right: '竭尽全力', cat: '错别字', level: 'red', reason: '规范写法为「竭尽全力」' },
  { wrong: '鼎力相助', right: '', cat: 'ok', level: 'ignore', reason: '' },
  { wrong: '顶力相助', right: '鼎力相助', cat: '错别字', level: 'red', reason: '规范写法为「鼎力相助」' },
  { wrong: '谈笑风声', right: '谈笑风生', cat: '错别字', level: 'red', reason: '规范写法为「谈笑风生」' },
  { wrong: '兴高彩烈', right: '兴高采烈', cat: '错别字', level: 'red', reason: '规范写法为「兴高采烈」' },
  { wrong: '走头无路', right: '走投无路', cat: '错别字', level: 'red', reason: '规范写法为「走投无路」' },
  { wrong: '默守成规', right: '墨守成规', cat: '错别字', level: 'red', reason: '规范写法为「墨守成规」' },
  { wrong: '出类拔萃', right: '', cat: 'ok', level: 'ignore', reason: '' },
  { wrong: '出类拔粹', right: '出类拔萃', cat: '错别字', level: 'red', reason: '规范写法为「出类拔萃」' },
  { wrong: '实事求事', right: '实事求是', cat: '错别字', level: 'red', reason: '规范写法为「实事求是」' },
  { wrong: '真知卓见', right: '真知灼见', cat: '错别字', level: 'red', reason: '规范写法为「真知灼见」' },
  { wrong: '脚踏实地的', right: '', cat: 'ok', level: 'ignore', reason: '' },
  { wrong: '会报工作', right: '汇报工作', cat: '错别字', level: 'red', reason: '公文规范写法为「汇报工作」' },
  { wrong: '布置工作方案', right: '部署工作方案', cat: '公文规范', level: 'yellow', reason: '上级/全局统筹工作建议写作「部署」' },
  { wrong: '截止目前', right: '截至目前', cat: '公文规范', level: 'yellow', reason: '「截至」后接时间点（截至目前/截至10月），「截止」一般不直接带时间宾语' },
  { wrong: '截止今日', right: '截至今日', cat: '公文规范', level: 'yellow', reason: '「截至」后接时间点，规范应写作「截至今日」' },
  { wrong: '截止到目前', right: '截至目前', cat: '公文规范', level: 'yellow', reason: '规范公文简明写作「截至目前」' },
  { wrong: '登陆系统', right: '登录系统', cat: '错别字', level: 'yellow', reason: '网站/平台账号应写作「登录」而非「登陆」' },
  { wrong: '做为', right: '作为', cat: '错别字', level: 'red', reason: '介词规范写法为「作为」' },
  { wrong: '即然', right: '既然', cat: '错别字', level: 'red', reason: '连词规范写法为「既然」' },
  { wrong: '以经', right: '已经', cat: '错别字', level: 'red', reason: '规范写法为「已经」' },
  { wrong: '必须的', right: '必需的', cat: '用词提醒', level: 'yellow', reason: '修饰名词表示“不可缺少的”通常写作「必需的」' },
  // 涉政与宣传规范表述（高校宣传部重点排查）
  { wrong: '中台', right: '', cat: 'ok', level: 'ignore', reason: '' },
  { wrong: '台湾国', right: '中国台湾地区', cat: '宣传红线', level: 'red', reason: '严守涉台宣传规范表述！' },
  { wrong: '中港', right: '内地与香港', cat: '宣传红线', level: 'red', reason: '涉港澳规范表述应写作「内地与香港」「内地与澳门」' },
  { wrong: '中澳合作', right: '内地与澳门合作', cat: '宣传红线', level: 'yellow', reason: '若指澳门请写作「内地与澳门」，若指澳大利亚请核对全称' },
  { wrong: '两岸三地', right: '海峡两岸暨香港、澳门', cat: '宣传红线', level: 'yellow', reason: '高校官方宣传通稿建议使用规范表述「海峡两岸暨香港、澳门」' },
  { wrong: '大陆与香港', right: '内地与香港', cat: '宣传红线', level: 'yellow', reason: '对港澳对应称「内地」，对台湾对应称「大陆」' },
  { wrong: '全国高校第一', right: '名列前茅', cat: '宣传规范', level: 'yellow', reason: '无权威官方榜单依据时慎用绝对化极限词「第一/最」' }
].filter(r => r.level !== 'ignore');

function localDateStr(d) {
  const dt = d || new Date();
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function cnWeekday(dateObj) {
  return ['日', '一', '二', '三', '四', '五', '六'][dateObj.getDay()];
}

function levenshtein1(a, b) {
  if (!a || !b) return 99;
  if (a === b) return 0;
  if (a.length !== b.length) return 99;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) diff++;
    if (diff > 1) return 2;
  }
  return diff;
}

/* ---------------- 2. 三审三校高校宣传红线纯本地离线排雷引擎 ---------------- */
function auditNewsArticle(article, leadersList, studentsList) {
  const art = article || {};
  const title = String(art.title || '').trim();
  const subtitle = String(art.subtitle || '').trim();
  const body = String(art.content || '').trim();
  const format = NEWS_FORMATS[art.format] ? art.format : 'official';
  const scene = String(art.scene || '');
  const fullText = [title, subtitle, body].filter(Boolean).join('\n');
  const leaders = Array.isArray(leadersList) ? leadersList.filter(l => l && l.name && String(l.name).trim().length >= 2) : [];
  const students = Array.isArray(studentsList) ? studentsList : [];

  const issues = [];
  let seq = 0;
  const pushIssue = (level, category, issueTitle, detail, wrongText, fixText) => {
    seq++;
    issues.push({
      id: 'na_' + seq,
      level,
      category,
      title: issueTitle,
      detail,
      wrongText: wrongText || '',
      fixText: fixText || ''
    });
  };

  if (!title) {
    pushIssue('red', '要素缺失', '缺少新闻稿标题', '请填写简明规范的新闻主标题（建议 14~28 字）。');
  }
  if (!body) {
    pushIssue('red', '要素缺失', '新闻正文为空', '请先编写或一键生成新闻稿正文后再执行三审三校检查。');
    return {
      ok: true, score: 0, level: 'red',
      counts: { red: issues.length, yellow: 0, info: 0 },
      charCount: 0, issues
    };
  }

  // (1) 高频错别字 & 涉政/公文规范词典扫描
  for (const rule of TYPO_RULES) {
    if (fullText.includes(rule.wrong)) {
      pushIssue(
        rule.level,
        rule.cat,
        `${rule.cat}：「${rule.wrong}」${rule.right ? ' → 建议「' + rule.right + '」' : ''}`,
        rule.reason,
        rule.wrong,
        rule.right
      );
    }
  }

  // 重复标点 / 中英文混用括号提醒
  if (/[，。；！？]{2,}/.test(body)) {
    const m = body.match(/[，。；！？]{2,}/);
    pushIssue('yellow', '标点规范', `发现连续重复标点「${m[0]}」`, '正式新闻通稿请避免连续重复使用中文标点。', m[0], m[0][0]);
  }
  if (/[\u4e00-\u9fa5][,;:!?][\u4e00-\u9fa5]/.test(body)) {
    pushIssue('yellow', '标点规范', '检测到中文语境下夹杂英文半角标点', '建议统一为中文全角标点（，；：！？），提升官网与官微排版规范度。');
  }

  // (2) 日期与星期几硬核交叉校验（如 2026年12月30日（星期四）-> 实际为星期三！）
  const defaultYear = /^\d{4}-\d{2}-\d{2}$/.test(String(art.eventDate || ''))
    ? parseInt(String(art.eventDate).slice(0, 4), 10)
    : new Date().getFullYear();
  const dateWdRe = /(?:(20\d{2})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*[（(]?\s*(星期|周)([一二三四五六日天])\s*[）)]?/g;
  let dm;
  while ((dm = dateWdRe.exec(fullText)) !== null) {
    const yr = dm[1] ? parseInt(dm[1], 10) : defaultYear;
    const mo = parseInt(dm[2], 10);
    const da = parseInt(dm[3], 10);
    const wdPrefix = dm[4];
    const writtenWd = dm[5] === '天' ? '日' : dm[5];
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      const dt = new Date(yr, mo - 1, da);
      if (dt.getFullYear() === yr && dt.getMonth() === mo - 1 && dt.getDate() === da) {
        const realWd = cnWeekday(dt);
        if (realWd !== writtenWd) {
          const fixedStr = dm[0].replace(wdPrefix + dm[5], wdPrefix + realWd);
          pushIssue(
            'red',
            '日期星期错误',
            `日期与星期不符：「${dm[0]}」实际为${wdPrefix}${realWd}`,
            `${yr}年${mo}月${da}日经日历核验为${wdPrefix}${realWd}，请立即修正防发稿事故！`,
            dm[0],
            fixedStr
          );
        }
      }
    }
  }

  // (3) 学院领导/老师标准职务名录：姓名误写 + 职务不符 + 同句出场排序核查
  if (leaders.length) {
    // 3a. 逐句检查多位领导的出场排序 (rank 越小排越前)
    const sentences = fullText.split(/[。！？\n；]/).filter(Boolean);
    for (const sent of sentences) {
      const appeared = [];
      for (const ld of leaders) {
        const idx = sent.indexOf(ld.name);
        if (idx >= 0) {
          appeared.push({ ld, idx, rank: Number.isFinite(Number(ld.rank)) ? Number(ld.rank) : 99 });
        }
      }
      if (appeared.length >= 2) {
        appeared.sort((a, b) => a.idx - b.idx);
        for (let i = 1; i < appeared.length; i++) {
          if (appeared[i].rank < appeared[i - 1].rank) {
            const expectedOrder = appeared.slice().sort((a, b) => a.rank - b.rank).map(x => `${x.ld.title || ''}${x.ld.name}`).join('、');
            pushIssue(
              'red',
              '领导排序核查',
              `疑似领导出场排序倒置：「${appeared[i - 1].ld.name}」排在「${appeared[i].ld.name}」之前`,
              `按《学院领导与老师标准职务名录》，该句建议顺序为：${expectedOrder}。`
            );
            break;
          }
        }
      }
    }

    // 3b. 职务称谓与标准名录不符检查 & 别称/错写检查
    const titleKeywords = ['党委书记', '党委副书记', '副书记', '院长', '副院长', '书记', '主任', '副主任', '团委书记', '辅导员', '主席', '教授', '副教授'];
    for (const ld of leaders) {
      const stdName = String(ld.name).trim();
      const stdTitle = String(ld.title || '').trim();
      // Check known common typo aliases configured by user
      const aliases = String(ld.aliases || '').split(/[,，、\s]+/).map(s => s.trim()).filter(Boolean);
      for (const al of aliases) {
        if (al !== stdName && fullText.includes(al)) {
          pushIssue('red', '领导姓名错写', `发现易错姓名「${al}」→ 应为「${stdName}」`, `匹配到标准名录中「${stdTitle} ${stdName}」的常见错写。`, al, stdName);
        }
      }
      // Check EVERY occurrence of standard name mentioned with a conflicting title right before/after
      const sortedKw = titleKeywords.slice().sort((a, b) => b.length - a.length);
      if (stdTitle) {
        let scanFrom = 0;
        const reportedWrong = new Set();
        while (true) {
          const pos = fullText.indexOf(stdName, scanFrom);
          if (pos < 0) break;
          scanFrom = pos + stdName.length;
          const before = fullText.slice(Math.max(0, pos - 12), pos);
          const after = fullText.slice(pos + stdName.length, Math.min(fullText.length, pos + stdName.length + 10));
          const hasStd = before.endsWith(stdTitle) || after.startsWith(stdTitle);
          if (!hasStd) {
            const foundKw = sortedKw.find(kw => before.endsWith(kw) || after.startsWith(kw));
            if (foundKw && !stdTitle.includes(foundKw) && !foundKw.includes(stdTitle)) {
              const wrongPair = before.endsWith(foundKw) ? (foundKw + stdName) : (stdName + foundKw);
              if (!reportedWrong.has(wrongPair)) {
                reportedWrong.add(wrongPair);
                pushIssue(
                  'red',
                  '领导职务不符',
                  `「${stdName}」职务称谓疑似写错（文中写「${foundKw}」，名录为「${stdTitle}」）`,
                  `请核实标准职务头衔，防止官微/院网出现领导头衔误写。`,
                  wrongPair,
                  before.endsWith(foundKw) ? (stdTitle + stdName) : (stdName + stdTitle)
                );
              }
            }
          }
        }
      }
      // Always scan full text for 1-char typo right after a known title keyword (even if correct name also appeared elsewhere!)
      if (stdName.length === 3) {
        const reportedCand = new Set();
        for (const kw of sortedKw) {
          const re = new RegExp(kw + '([\\u4e00-\\u9fa5]{3})', 'g');
          let fm;
          while ((fm = re.exec(fullText)) !== null) {
            const cand = fm[1];
            if (cand !== stdName && !reportedCand.has(cand) && levenshtein1(cand, stdName) === 1 && !leaders.some(x => x.name === cand)) {
              reportedCand.add(cand);
              pushIssue(
                'red',
                '疑似姓名错别字',
                `「${fm[0]}」疑似写错领导姓名（名录为「${stdName}」）`,
                `检测到与标准名录「${stdTitle} ${stdName}」仅相差 1 字的姓名，请务必核对！`,
                cand,
                stdName
              );
            }
          }
        }
      }
    }
  }

  // (4) 学生隐私与资助/心理红线保护扫描
  const idHit = fullText.match(/(?<![0-9A-Za-z])([1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx])(?![0-9A-Za-z])/);
  if (idHit && privacyGuard.isValidCnId18(idHit[1])) {
    pushIssue('red', '隐私红线', '正文疑似暴露 18 位身份证号！', '新闻稿严禁出现个人身份证号，请立即删除或遮蔽。', idHit[1], '[已隐去]');
  }
  const phoneHit = fullText.match(/(?<!\d)(1[3-9]\d{9})(?!\d)/);
  if (phoneHit) {
    pushIssue('yellow', '隐私提醒', `正文出现 11 位手机号（${phoneHit[1].slice(0, 3)}****${phoneHit[1].slice(-4)}）`, '如非官方公开办公联系号码，建议对外发布新闻稿时隐去个人手机号。');
  }
  const sidHit = fullText.match(/(?<!\d)(20\d{8,10})(?!\d)/);
  if (sidHit) {
    pushIssue('yellow', '隐私提醒', `正文出现疑似学生学号（${sidHit[1]}）`, '对外宣传通稿一般只需写「年级专业+姓名」，建议删除学号保护学生信息。');
  }
  const isSensitiveScene = /资助|困难|助学金|心理|家访|帮扶|经济困难|建档立卡/.test(scene + ' ' + title + ' ' + body.slice(0, 120));
  if (isSensitiveScene && students.length) {
    const exposedNames = [];
    for (const s of students) {
      if (s && s.n && s.n.length >= 2 && fullText.includes(s.n)) {
        exposedNames.push(s.n);
        if (exposedNames.length >= 5) break;
      }
    }
    if (exposedNames.length) {
      pushIssue(
        'yellow',
        '受助/心理隐私保护',
        `资助/心理帮扶类稿件出现学生真实全名：${exposedNames.join('、')}`,
        '高校资助育人及心理关怀类宣传稿建议对受助/重点关注同学做化名处理（如“张同学”），避免二次暴露学生隐私。'
      );
    }
  }

  // (5) 字数、配图图注与三审三校落款完整性
  const compactChars = body.replace(/\s+/g, '').length;
  const fMeta = NEWS_FORMATS[format];
  if (compactChars < fMeta.idealMin) {
    pushIssue('info', '篇幅建议', `当前正文 ${compactChars} 字，略短于「${fMeta.label}」推荐篇幅（${fMeta.idealMin}~${fMeta.idealMax}字）`, '可补充活动背景、现场精彩环节、学生收获感想或数据统计。');
  } else if (compactChars > fMeta.idealMax) {
    pushIssue('info', '篇幅建议', `当前正文 ${compactChars} 字，超出「${fMeta.label}」常见篇幅（建议 ≤${fMeta.idealMax}字）`, format === 'brief' ? '上报校学工部/团委的简报建议凝练至 500 字以内更易被采用。' : '可适当精简段落、添加小标题提升阅读体验。');
  }

  const images = Array.isArray(art.images) ? art.images : [];
  const missingCap = images.filter(img => !String((img && img.caption) || '').trim()).length;
  if (missingCap > 0) {
    pushIssue('yellow', '配图规范', `有 ${missingCap} 张现场配图尚未填写图注说明`, '学院官网与公众号发稿规范要求每张配图附简明图注（如“图1：活动现场合影”）。');
  }

  const credits = art.credits || {};
  if (format === 'official' || format === 'wechat') {
    const missingCredits = [];
    if (!String(credits.writer || '').trim()) missingCredits.push('撰稿');
    if (!String(credits.reviewer1 || '').trim()) missingCredits.push('一审');
    if (!String(credits.reviewer2 || '').trim()) missingCredits.push('二审');
    if (!String(credits.reviewer3 || '').trim()) missingCredits.push('三审');
    if (missingCredits.length) {
      pushIssue('info', '三审三校落款', `落款栏尚未填全：${missingCredits.join('、')}`, '正式对外发稿前请按学院「三审三校」制度补齐审核责任人姓名。');
    }
  }

  const redCnt = issues.filter(i => i.level === 'red').length;
  const yellowCnt = issues.filter(i => i.level === 'yellow').length;
  const infoCnt = issues.filter(i => i.level === 'info').length;
  const score = Math.max(0, 100 - redCnt * 22 - yellowCnt * 8 - infoCnt * 3);
  const level = redCnt > 0 ? 'red' : (yellowCnt > 0 ? 'yellow' : 'green');

  return {
    ok: true,
    score,
    level,
    counts: { red: redCnt, yellow: yellowCnt, info: infoCnt },
    charCount: compactChars,
    issues
  };
}

/* ---------------- 3. 「一稿四变」本地离线多场景起稿引擎 ---------------- */
const SCENE_ELEVATIONS = {
  '主题班会': '此次主题班会进一步增强了班级凝聚力与思想引领实效，帮助同学们明晰了成长方向与责任担当。下一步，学院将持续做深做细日常思政教育，护航广大学子全面发展。',
  '学风建设': '本次学风建设活动精准对接本科生成长需求，营造了比学赶超、潜心向学的优良氛围。学院将继续完善学业帮扶与朋辈引领长效机制，助力学子夯实专业根基。',
  '文体活动': '本次活动充分展现了我院本科生朝气蓬勃、奋发向上的青春风采，丰富了校园文化生活。未来，学院学生会将继续打造更多有温度、有活力的品牌文体活动。',
  '志愿实践': '同学们在志愿服务与社会实践中践行青年担当，以实际行动传递温暖与正能量。学院将持续拓展实践育人平台，引导广大学生在服务奉献中锤炼本领。',
  '学术讲座': '本场讲座内容详实、深入浅出，有效拓宽了同学们的学术视野并激发了科研探索热情。学院将持续汇聚优质学术资源，营造浓厚的创新育人氛围。',
  '竞赛获奖': '此次佳绩既是对参赛团队刻苦钻研的充分肯定，也生动彰显了学院“以赛促学、以赛促创”的育人成效。期待更多同学以获奖榜样为激励，在科创舞台上勇攀高峰。',
  '安全教育': '本次安全教育进一步筑牢了校园安全防线，切实提升了同学们的风险防范与自救互救意识。学院将常态化抓好宿舍消防、反诈及人身安全教育，共建平安和谐校园。',
  '资助育人': '学院始终坚持“扶困”与“扶志”“扶智”相结合，把暖心帮扶落到实处。下一步，学院将继续深化精准资助与感恩励志教育，助力每一位学子安心求学、勇敢追梦。',
  '学生会工作': '本次会议进一步理顺了学院学生会各部门协作机制，明确了下一阶段重点任务与服务方向。学院学生会将继续秉持全心全意服务同学宗旨，以更扎实的作风推进各项工作落地见效。',
  '党团日活动': '本次主题党团日活动形式鲜活、入脑入心，进一步坚定了青年学子的理想信念。学院将持续创新基层团组织活力提升路径，引领广大青年挺膺担当。',
  '其他宣传': '本次活动组织有序、反响热烈，取得了良好的育人实效。下一步，学院将继续总结经验、凝练特色，不断丰富学生活动载体，助力本科生高质量成长成才。'
};

function buildLocalNewsDraft(input = {}) {
  const actTitle = String(input.activityTitle || input.title || '学院专项活动').trim();
  const scene = NEWS_SCENES.includes(input.scene) ? input.scene : '其他宣传';
  const format = NEWS_FORMATS[input.format] ? input.format : 'official';
  const dateIso = /^\d{4}-\d{2}-\d{2}$/.test(String(input.eventDate || '')) ? input.eventDate : localDateStr();
  const dObj = new Date(dateIso + 'T00:00:00');
  const dateCn = isNaN(dObj.getTime()) ? dateIso : `${dObj.getFullYear()}年${dObj.getMonth() + 1}月${dObj.getDate()}日`;
  const loc = String(input.location || '学院报告厅').trim();
  const org = String(input.organizer || input.dept || '学院学生工作办公室').trim();
  const audience = String(input.audience || '本科生同学').trim();
  const leadersTxt = String(input.attendees || '').trim();
  const headcount = String(input.headcount || '').trim();
  const highlights = String(input.highlights || input.summary || '').trim();
  const quotes = String(input.quotes || '').trim();
  const elevation = SCENE_ELEVATIONS[scene] || SCENE_ELEVATIONS['其他宣传'];

  const hlLines = highlights.split(/\n+/).map(s => s.replace(/^[-•·\d.、\s]+/, '').trim()).filter(Boolean);

  if (format === 'flash') {
    const title = `【活动速递】${actTitle}顺利开展！`;
    const body = `✨ ${dateCn}，${org}在${loc}顺利开展「${actTitle}」${headcount ? `（${headcount}参与）` : ''}！${hlLines[0] ? hlLines[0] + '。' : '现场氛围热烈、干货满满！'}${quotes ? `“${quotes.slice(0, 45)}”` : '感谢各位老师与同学的积极参与与支持，点赞收藏～'} 🎉`;
    return { ok: true, engine: 'local', format, title, subtitle: '', content: body };
  }

  if (format === 'brief') {
    const title = `${org}顺利开展「${actTitle}」`;
    const parts = [
      `${dateCn}，${org}在${loc}组织开展「${actTitle}」，${leadersTxt ? `${leadersTxt}出席指导，` : ''}面向${audience}${headcount ? `，共计 ${headcount} 参与` : ''}。`,
      hlLines.length
        ? `活动紧扣${scene}重点，有序推进多项核心环节：${hlLines.slice(0, 3).join('；')}。${quotes ? `活动强调，${quotes}。` : ''}`
        : `活动围绕${scene}目标精心部署、紧凑高效，现场师生互动充分，反响良好。`,
      elevation
    ];
    return { ok: true, engine: 'local', format, title, subtitle: '', content: parts.join('\n\n') };
  }

  if (format === 'wechat') {
    const title = `直击现场｜「${actTitle}」圆满举行，精彩瞬间全回顾！`;
    const subtitle = `${org} · ${scene}专题报道`;
    const body = [
      `为进一步扎实推进学院${scene}工作，${dateCn}，由${org}主办的「${actTitle}」在${loc}顺利举行。${leadersTxt ? `${leadersTxt}亲临现场指导，` : ''}${audience}${headcount ? `（共 ${headcount}）` : ''}积极参与，现场气氛热烈融洽。`,
      `一、精心筹备，聚焦主题启新程`,
      hlLines[0] || `活动伊始，组织方围绕「${actTitle}」的核心要求进行了系统动员与安排，明确了阶段目标与参与方式，迅速点燃了现场同学的参与热情。`,
      `二、亮点纷呈，师生互动促成长`,
      (hlLines.length > 1 ? hlLines.slice(1).join('\n\n') : `活动现场环节紧凑、内容充实，同学们围绕主题深入交流、踊跃展示，展现出扎实的专业素养与昂扬的青春风貌。`) +
        (quotes ? `\n\n现场寄语：“${quotes}”——真挚恳切的分享赢得了在场师生的阵阵掌声。` : ''),
      `三、凝心聚力，笃行不怠向未来`,
      elevation
    ].join('\n\n');
    return { ok: true, engine: 'local', format, title, subtitle, content: body };
  }

  // Default: official (学院官网通稿)
  const title = `学院顺利开展「${actTitle}」`;
  const body = [
    `${dateCn}，由${org}组织的「${actTitle}」在${loc}顺利举行。${leadersTxt ? `${leadersTxt}出席活动，` : ''}${audience}${headcount ? `共计 ${headcount}` : ''}参加本次活动。`,
    hlLines.length
      ? `活动紧扣${scene}育人主线，围绕既定议程有序开展。${hlLines.join('；')}。现场秩序井然、氛围热烈，各环节衔接顺畅，达到了预期效果。`
      : `活动紧扣${scene}育人主线，筹备充分、内容扎实。参与师生围绕活动主题深入互动交流，充分展现了我院本科生勤学笃行、锐意进取的良好精神风貌。`,
    quotes ? `活动中，相关负责老师/嘉宾强调：“${quotes}”与会同学纷纷表示深受启发，将在今后的学习与实践中把所学所悟转化为扎实行动。` : '',
    elevation
  ].filter(Boolean).join('\n\n');

  return { ok: true, engine: 'local', format: 'official', title, subtitle: '', content: body };
}

/* ---------------- 4. 零依赖原生 OOXML .docx 规范Word文档导出器（支持真实内嵌配图+图注+三审三校表） ---------------- */
function xmlEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function readImageDimensions(buf, ext) {
  try {
    if (ext === '.png' && buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) {
      return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    }
    if ((ext === '.jpg' || ext === '.jpeg') && buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const marker = buf[i + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
        }
        const len = buf.readUInt16BE(i + 2);
        if (len < 2) break;
        i += 2 + len;
      }
    }
  } catch (e) {}
  return { w: 1080, h: 720 };
}

function buildNewsDocxBuffer(article, newsMediaDir) {
  const art = article || {};
  const title = String(art.title || '学院新闻通稿').trim();
  const subtitle = String(art.subtitle || '').trim();
  const body = String(art.content || '').trim();
  const credits = art.credits || {};
  const imagesIn = Array.isArray(art.images) ? art.images : [];

  // Load actual image buffers (either from data/news-media/ or inline dataUrl)
  const mediaEntries = [];
  let relCounter = 2; // rId1 reserved for styles.xml
  for (let i = 0; i < imagesIn.length; i++) {
    const img = imagesIn[i];
    if (!img) continue;
    let buf = null;
    let ext = '.jpg';
    if (img.relPath && newsMediaDir) {
      const fp = path.join(newsMediaDir, path.basename(img.relPath));
      if (fs.existsSync(fp)) {
        buf = fs.readFileSync(fp);
        ext = path.extname(fp).toLowerCase() || '.jpg';
      }
    } else if (typeof img.dataUrl === 'string' && img.dataUrl.startsWith('data:image/')) {
      const m = img.dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
      if (m) {
        ext = m[1].toLowerCase() === 'png' ? '.png' : '.jpg';
        buf = Buffer.from(m[2], 'base64');
      }
    }
    if (!buf || !buf.length) continue;
    const normExt = ext === '.png' ? '.png' : '.jpg';
    const dim = readImageDimensions(buf, normExt);
    // Fit cleanly inside A4 usable width (~14.5 cm = 5220000 EMU)
    const maxCx = 5220000;
    const maxCy = 3900000;
    let cx = maxCx;
    let cy = Math.round(cx * (dim.h / (dim.w || 1)));
    if (cy > maxCy) {
      cy = maxCy;
      cx = Math.round(cy * (dim.w / (dim.h || 1)));
    }
    const rId = 'rId' + relCounter++;
    const fileName = `image${mediaEntries.length + 1}${normExt}`;
    mediaEntries.push({
      rId,
      fileName,
      ext: normExt,
      buf,
      cx,
      cy,
      caption: String(img.caption || `图${mediaEntries.length + 1}：活动现场`).trim()
    });
  }

  const pRun = (txt, opts = {}) => {
    const rPr = [
      `<w:rFonts w:ascii="${opts.font || 'SimSun'}" w:hAnsi="${opts.font || 'SimSun'}" w:eastAsia="${opts.font || 'SimSun'}"/>`,
      opts.bold ? '<w:b/>' : '',
      opts.italic ? '<w:i/>' : '',
      opts.color ? `<w:color w:val="${opts.color}"/>` : '',
      `<w:sz w:val="${opts.sz || 24}"/><w:szCs w:val="${opts.sz || 24}"/>`
    ].filter(Boolean).join('');
    return `<w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${xmlEsc(txt)}</w:t></w:r>`;
  };

  const paraXml = [];
  // Main Title (Centered, Bold, 18pt = 36 half-pts)
  paraXml.push(
    `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="160" w:line="360" w:lineRule="auto"/></w:pPr>${pRun(title, { font: 'SimHei', bold: true, sz: 36, color: '1A2233' })}</w:p>`
  );
  if (subtitle) {
    paraXml.push(
      `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="140"/></w:pPr>${pRun(subtitle, { font: 'KaiTi', sz: 24, color: '555555' })}</w:p>`
    );
  }
  const metaBits = [
    art.eventDate ? `日期：${art.eventDate}` : '',
    art.scene ? `栏目：${art.scene}` : '',
    art.channel ? `渠道：${art.channel}` : ''
  ].filter(Boolean).join('   ｜   ');
  if (metaBits) {
    paraXml.push(
      `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="220"/></w:pPr>${pRun(metaBits, { font: 'SimSun', sz: 20, color: '777777' })}</w:p>`
    );
  }

  // Body paragraphs (supports headings starting with 一、二、三、 or # , standard 2-char first-line indent)
  const paragraphs = body.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const imgInsertMap = new Map();
  // Distribute images naturally across paragraphs if not explicitly placed via [图N]
  const hasManualImgTag = /\[图\d+\]/.test(body);
  if (!hasManualImgTag && mediaEntries.length) {
    const step = Math.max(1, Math.floor(paragraphs.length / (mediaEntries.length + 1)));
    mediaEntries.forEach((me, idx) => {
      const targetPara = Math.min(paragraphs.length - 1, (idx + 1) * step - 1);
      const arr = imgInsertMap.get(targetPara) || [];
      arr.push(me);
      imgInsertMap.set(targetPara, arr);
    });
  }

  const renderImageParagraphs = (me, docPrId) => {
    const drawXml =
      `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="140" w:after="60"/></w:pPr><w:r><w:drawing>` +
      `<wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
      `<wp:extent cx="${me.cx}" cy="${me.cy}"/>` +
      `<wp:docPr id="${docPrId}" name="${xmlEsc(me.fileName)}"/>` +
      `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
      `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${xmlEsc(me.fileName)}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${me.rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${me.cx}" cy="${me.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
      `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    const capXml =
      `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="160"/></w:pPr>${pRun(me.caption, { font: 'KaiTi', sz: 21, color: '555555' })}</w:p>`;
    return [drawXml, capXml];
  };

  let docPrSeq = 10;
  const renderedMedia = new Set();
  paragraphs.forEach((line, pIdx) => {
    const manualM = line.match(/^\[图(\d+)\]$/);
    if (manualM) {
      const mIdx = parseInt(manualM[1], 10) - 1;
      if (mediaEntries[mIdx]) {
        paraXml.push(...renderImageParagraphs(mediaEntries[mIdx], docPrSeq++));
        renderedMedia.add(mIdx);
      }
      return;
    }
    const isSubHead = /^([一二三四五六七八九十]+、|#{1,3}\s)/.test(line);
    const cleanLine = line.replace(/^#{1,3}\s+/, '');
    if (isSubHead) {
      paraXml.push(
        `<w:p><w:pPr><w:spacing w:before="180" w:after="100" w:line="360" w:lineRule="auto"/></w:pPr>${pRun(cleanLine, { font: 'SimHei', bold: true, sz: 26, color: '1A2233' })}</w:p>`
      );
    } else {
      paraXml.push(
        `<w:p><w:pPr><w:ind w:firstLineChars="200" w:firstLine="480"/><w:spacing w:after="100" w:line="420" w:lineRule="auto"/></w:pPr>${pRun(cleanLine, { font: 'FangSong', sz: 24, color: '111111' })}</w:p>`
      );
    }
    const autoImgs = imgInsertMap.get(pIdx);
    if (autoImgs) {
      for (const me of autoImgs) {
        paraXml.push(...renderImageParagraphs(me, docPrSeq++));
        renderedMedia.add(mediaEntries.indexOf(me));
      }
    }
  });

  // Any remaining images placed cleanly at bottom before credits
  mediaEntries.forEach((me, idx) => {
    if (!renderedMedia.has(idx)) {
      paraXml.push(...renderImageParagraphs(me, docPrSeq++));
    }
  });

  // Credits & Three-Review Table
  const creditParts = [
    credits.writer ? `文字：${credits.writer}` : '',
    credits.photo ? `图片：${credits.photo}` : '',
    credits.editor ? `排版：${credits.editor}` : '',
    credits.reviewer1 ? `一审：${credits.reviewer1}` : '',
    credits.reviewer2 ? `二审：${credits.reviewer2}` : '',
    credits.reviewer3 ? `三审：${credits.reviewer3}` : ''
  ].filter(Boolean);
  if (creditParts.length) {
    paraXml.push(
      `<w:p><w:pPr><w:jc w:val="right"/><w:spacing w:before="260" w:after="80"/></w:pPr>${pRun(creditParts.join('  ｜  '), { font: 'KaiTi', sz: 21, color: '444444' })}</w:p>`
    );
  }

  const documentXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<w:body>${paraXml.join('')}` +
    `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1580" w:bottom="1440" w:left="1580" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>` +
    `</w:body></w:document>`;

  const relsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    mediaEntries.map(me => `<Relationship Id="${me.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${me.fileName}"/>`).join('') +
    `</Relationships>`;

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Default Extension="jpg" ContentType="image/jpeg"/>` +
    `<Default Extension="png" ContentType="image/png"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `</Relationships>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>` +
    `</w:styles>`;

  const zipItems = [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypesXml, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRelsXml, 'utf8') },
    { name: 'word/_rels/document.xml.rels', data: Buffer.from(relsXml, 'utf8') },
    { name: 'word/styles.xml', data: Buffer.from(stylesXml, 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(documentXml, 'utf8') }
  ];
  for (const me of mediaEntries) {
    zipItems.push({ name: `word/media/${me.fileName}`, data: me.buf });
  }
  return fileEngine.buildZipBuffer(zipItems);
}

/* ---------------- 5. 现场配图持久化存储管理 (data/news-media/) ---------------- */
function saveNewsImageDataUrl(newsMediaDir, dataUrl, origName) {
  fs.mkdirSync(newsMediaDir, { recursive: true });
  const m = String(dataUrl || '').match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
  if (!m) return { ok: false, error: '无效的图片数据格式' };
  const rawExt = m[1].toLowerCase();
  const ext = rawExt === 'png' ? '.png' : (rawExt === 'webp' ? '.webp' : '.jpg');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) return { ok: false, error: '图片内容为空' };
  if (buf.length > 15 * 1024 * 1024) return { ok: false, error: '单张配图压缩后不能超过 15 MB' };

  const relPath = `nm_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}${ext}`;
  const fullPath = path.join(newsMediaDir, relPath);
  fs.writeFileSync(fullPath, buf);
  return {
    ok: true,
    relPath,
    size: buf.length,
    origName: path.basename(String(origName || ('现场配图' + ext)))
  };
}

function readNewsImageAsDataUrl(newsMediaDir, relPath) {
  const safe = path.basename(String(relPath || ''));
  if (!safe) return { ok: false, error: '无效的图片路径' };
  const fp = path.join(newsMediaDir, safe);
  if (!fs.existsSync(fp)) return { ok: false, error: '配图原文件不存在' };
  const ext = path.extname(safe).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg');
  const buf = fs.readFileSync(fp);
  return { ok: true, dataUrl: `data:${mime};base64,${buf.toString('base64')}`, size: buf.length };
}

module.exports = {
  NEWS_SCENES,
  NEWS_FORMATS,
  TYPO_RULES,
  auditNewsArticle,
  buildLocalNewsDraft,
  buildNewsDocxBuffer,
  saveNewsImageDataUrl,
  readNewsImageAsDataUrl
};
