const fs = require('fs');
const path = require('path');

function pad2(n) { return String(n).padStart(2, '0'); }
function localDateStr(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function localTimeStr(d) {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function parseLocalDateTime(dateStr, timeStr) {
  if (!dateStr) return null;
  const dp = String(dateStr).split('-').map(Number);
  if (dp.length < 3 || dp.some(isNaN)) return null;
  const tp = String(timeStr || '09:00').split(':').map(Number);
  const hh = Number.isFinite(tp[0]) ? tp[0] : 9;
  const mm = Number.isFinite(tp[1]) ? tp[1] : 0;
  return new Date(dp[0], dp[1] - 1, dp[2], hh, mm, 0, 0);
}

/* Privacy filter: NEVER leak raw 18-digit ID cards or 11-digit mobile numbers to external push channels */
function sanitizeExternalPushText(text) {
  return String(text || '')
    .replace(/\b\d{6}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b/g, '[身份证已脱敏]')
    .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, '[手机号已脱敏]');
}

async function sendWebhookPush(pushCfg, title, body) {
  if (!pushCfg || !pushCfg.enabled || !pushCfg.provider || pushCfg.provider === 'none') {
    return { ok: false, skipped: true, error: '未启用手机推送通道' };
  }
  const safeTitle = sanitizeExternalPushText(title).slice(0, 80);
  const safeBody = sanitizeExternalPushText(body).slice(0, 1200);
  const provider = String(pushCfg.provider);
  const token = String(pushCfg.token || '').trim();
  const webhookUrl = String(pushCfg.webhookUrl || '').trim();
  const extraUid = String(pushCfg.extraUid || '').trim();

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    let resp;
    if (provider === 'pushplus') {
      if (!token) throw new Error('请填写 PushPlus Token');
      resp = await fetch('https://www.pushplus.plus/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, title: safeTitle, content: safeBody.replace(/\n/g, '<br>'), template: 'html' }),
        signal: ctrl.signal
      });
    } else if (provider === 'serverchan') {
      if (!token) throw new Error('请填写 Server酱 SendKey');
      resp = await fetch(`https://sctapi.ftqq.com/${encodeURIComponent(token)}.send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: safeTitle, desp: safeBody }),
        signal: ctrl.signal
      });
    } else if (provider === 'wxpusher') {
      if (!token || !extraUid) throw new Error('WxPusher 需填写 AppToken 和用户 UID');
      resp = await fetch('https://wxpusher.zjiecode.com/api/send/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appToken: token,
          summary: safeTitle,
          content: safeBody,
          contentType: 1,
          uids: extraUid.split(/[,\s]+/).filter(Boolean)
        }),
        signal: ctrl.signal
      });
    } else if (provider === 'wecom') {
      if (!/^https?:\/\//i.test(webhookUrl)) throw new Error('请填写企业微信机器人 Webhook 地址');
      resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msgtype: 'markdown', markdown: { content: `### ${safeTitle}\n${safeBody}` } }),
        signal: ctrl.signal
      });
    } else if (provider === 'dingtalk') {
      if (!/^https?:\/\//i.test(webhookUrl)) throw new Error('请填写钉钉机器人 Webhook 地址');
      resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msgtype: 'text', text: { content: `【${safeTitle}】\n${safeBody}` } }),
        signal: ctrl.signal
      });
    } else if (provider === 'feishu') {
      if (!/^https?:\/\//i.test(webhookUrl)) throw new Error('请填写飞书机器人 Webhook 地址');
      resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msg_type: 'text', content: { text: `【${safeTitle}】\n${safeBody}` } }),
        signal: ctrl.signal
      });
    } else if (provider === 'bark') {
      const base = webhookUrl ? webhookUrl.replace(/\/+$/, '') : (token ? `https://api.day.app/${encodeURIComponent(token)}` : '');
      if (!/^https?:\/\//i.test(base)) throw new Error('请填写 Bark 推送地址或 Device Key');
      resp = await fetch(`${base}/${encodeURIComponent(safeTitle)}/${encodeURIComponent(safeBody)}?group=辅导员工作台`, {
        method: 'GET',
        signal: ctrl.signal
      });
    } else {
      throw new Error('不支持的推送通道：' + provider);
    }

    const txt = await resp.text().catch(() => '');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${txt.slice(0, 120)}`);
    return { ok: true, provider, response: txt.slice(0, 160) };
  } catch (err) {
    return { ok: false, error: err && err.name === 'AbortError' ? '推送请求超时（12秒）' : String((err && err.message) || err) };
  } finally {
    clearTimeout(timer);
  }
}

function createReminderManager(opts) {
  const { getDataDir, readData, onTrigger } = opts;
  const firedMap = new Map(); // sig -> timestamp ms
  let timerHandle = null;

  function configPath() {
    return path.join(getDataDir(), 'reminder-config.json');
  }

  function defaultConfig() {
    return {
      soundEnabled: true,
      morningEnabled: true,
      morningTime: '08:30',
      eveningEnabled: true,
      eveningTime: '16:30',
      dndEnabled: true,
      dndStart: '22:30',
      dndEnd: '07:30',
      weekendQuiet: false,
      push: {
        enabled: false,
        provider: 'none', // none | pushplus | serverchan | wxpusher | wecom | dingtalk | feishu | bark
        token: '',
        webhookUrl: '',
        extraUid: ''
      }
    };
  }

  function readConfig() {
    const def = defaultConfig();
    try {
      const p = configPath();
      if (!fs.existsSync(p)) return def;
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      return Object.assign({}, def, raw || {}, {
        push: Object.assign({}, def.push, (raw && raw.push) || {})
      });
    } catch (e) {
      return def;
    }
  }

  function readConfigSafe() {
    const c = readConfig();
    return Object.assign({}, c, {
      push: {
        enabled: !!c.push.enabled,
        provider: c.push.provider || 'none',
        hasToken: !!c.push.token,
        tokenMasked: c.push.token ? (c.push.token.slice(0, 4) + '••••' + c.push.token.slice(-3)) : '',
        webhookUrl: c.push.webhookUrl || '',
        extraUid: c.push.extraUid || ''
      }
    });
  }

  function writeConfig(patch) {
    const prev = readConfig();
    const next = Object.assign({}, prev, patch || {});
    const pIn = (patch && patch.push) || {};
    const nextPush = Object.assign({}, prev.push, pIn);
    if (pIn.keepExistingToken && prev.push.token && !pIn.token) {
      nextPush.token = prev.push.token;
    }
    delete nextPush.keepExistingToken;
    next.push = nextPush;
    fs.mkdirSync(getDataDir(), { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify(next, null, 2), 'utf8');
    return readConfigSafe();
  }

  function isInDnd(now, cfg) {
    if (cfg.weekendQuiet && (now.getDay() === 0 || now.getDay() === 6)) return true;
    if (!cfg.dndEnabled) return false;
    const cur = localTimeStr(now);
    const s = cfg.dndStart || '22:30';
    const e = cfg.dndEnd || '07:30';
    if (s <= e) return cur >= s && cur < e;
    return cur >= s || cur < e;
  }

  function shouldFire(sig, cooldownMs = 6 * 60 * 60 * 1000) {
    const prev = firedMap.get(sig);
    const now = Date.now();
    if (prev && now - prev < cooldownMs) return false;
    firedMap.set(sig, now);
    // Prune old entries
    if (firedMap.size > 500) {
      for (const [k, ts] of firedMap.entries()) {
        if (now - ts > 48 * 60 * 60 * 1000) firedMap.delete(k);
      }
    }
    return true;
  }

  function emitAlert(alert, cfg) {
    if (typeof onTrigger === 'function') {
      try { onTrigger(alert, cfg); } catch (e) {}
    }
    if (cfg.push && cfg.push.enabled) {
      sendWebhookPush(cfg.push, alert.title, alert.body).catch(() => {});
    }
  }

  function checkOnce(nowIn) {
    const now = nowIn || new Date();
    const cfg = readConfig();
    const d = readData();
    if (!d || typeof d !== 'object') return [];

    const today = localDateStr(now);
    const tomorrowDate = new Date(now.getTime() + 86400000);
    const tomorrow = localDateStr(tomorrowDate);
    const curHM = localTimeStr(now);
    const inDnd = isInDnd(now, cfg);
    const triggered = [];

    // 1. Custom Timed & Recurring Reminders (d.reminders[])
    const reminders = Array.isArray(d.reminders) ? d.reminders : [];
    for (const r of reminders) {
      if (!r || !r.enabled || r.done) continue;
      if (inDnd && !r.urgent) continue;

      // Snooze check
      if (r.snoozeUntil) {
        const sn = new Date(r.snoozeUntil);
        if (!isNaN(sn.getTime())) {
          if (now >= sn && now - sn <= 10 * 60 * 1000) {
            const sig = `rem_sn_${r.id}_${r.snoozeUntil}`;
            if (shouldFire(sig, 12 * 60 * 60 * 1000)) {
              const al = {
                id: 'al_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
                kind: 'reminder',
                refId: r.id,
                title: '⏰ 贪睡提醒：' + r.title,
                body: r.note || `原定 ${r.time || '09:00'} 的提醒时间到了`,
                urgent: !!r.urgent,
                targetTab: r.targetTab || 'overview',
                at: now.toISOString()
              };
              triggered.push(al);
              emitAlert(al, cfg);
            }
          }
          continue;
        }
      }

      const repeat = r.repeat || 'once';
      const leadMin = Number(r.leadMinutes || 0);
      let targetDt = null;
      if (repeat === 'once') {
        targetDt = parseLocalDateTime(r.date || today, r.time || '09:00');
      } else if (repeat === 'daily') {
        targetDt = parseLocalDateTime(today, r.time || '09:00');
      } else if (repeat === 'weekly') {
        const days = Array.isArray(r.weekDays) && r.weekDays.length ? r.weekDays : [1];
        if (days.includes(now.getDay())) targetDt = parseLocalDateTime(today, r.time || '09:00');
      } else if (repeat === 'monthly') {
        const dom = Number(r.monthDay || 1);
        if (now.getDate() === dom) targetDt = parseLocalDateTime(today, r.time || '09:00');
      }

      if (targetDt) {
        const fireDt = new Date(targetDt.getTime() - leadMin * 60000);
        const diffMs = now.getTime() - fireDt.getTime();
        // Trigger within 0..5 minutes after fire time
        if (diffMs >= 0 && diffMs <= 5 * 60 * 1000) {
          const sig = `rem_${r.id}_${localDateStr(fireDt)}_${localTimeStr(fireDt)}`;
          if (shouldFire(sig, 20 * 60 * 60 * 1000)) {
            const leadTxt = leadMin >= 1440 ? '（提前1天预警）' : (leadMin >= 60 ? `（提前${Math.round(leadMin / 60)}小时）` : (leadMin > 0 ? `（提前${leadMin}分钟）` : ''));
            const al = {
              id: 'al_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
              kind: 'reminder',
              refId: r.id,
              title: (r.urgent ? '🚨 强提醒：' : '🔔 提醒：') + r.title + leadTxt,
              body: r.note || `计划时间：${r.date || today} ${r.time || '09:00'}`,
              urgent: !!r.urgent,
              targetTab: r.targetTab || 'overview',
              at: now.toISOString()
            };
            triggered.push(al);
            emitAlert(al, cfg);
          }
        }
      }
    }

    // 2. Overdue Student Leaves (B2 Safety Redline - penetrates DND because student safety is critical!)
    const leaves = Array.isArray(d.leaves) ? d.leaves : [];
    const overdueLeaves = leaves.filter(lv => {
      if (!lv || lv.returned) return false;
      const ret = parseLocalDateTime(lv.returnDate, lv.returnTime || '22:00');
      return ret && now > ret;
    });
    if (overdueLeaves.length) {
      const sig = `leave_overdue_${today}_${Math.floor(now.getHours() / 2)}_${overdueLeaves.map(x => x.id).sort().join(',')}`;
      if (shouldFire(sig, 2 * 60 * 60 * 1000)) {
        const names = overdueLeaves.slice(0, 5).map(x => `${x.stu}(${x.cls || ''})`).join('、');
        const al = {
          id: 'al_' + Date.now().toString(36) + '_lv',
          kind: 'leave_overdue',
          refId: overdueLeaves[0].id,
          title: `🚨 学生超期未销假警报（${overdueLeaves.length}人）`,
          body: `以下同学已超过预计返校时间尚未销假：${names}${overdueLeaves.length > 5 ? ' 等' : ''}，请立即联系确认安全！`,
          urgent: true,
          targetTab: 'crm:请销假管理',
          at: now.toISOString()
        };
        triggered.push(al);
        emitAlert(al, cfg);
      }
    }

    // 3. Morning Daily Digest
    if (!inDnd && cfg.morningEnabled && curHM >= (cfg.morningTime || '08:30')) {
      const mTarget = parseLocalDateTime(today, cfg.morningTime || '08:30');
      if (mTarget && now - mTarget >= 0 && now - mTarget <= 10 * 60 * 1000) {
        if (shouldFire(`morning_${today}`, 20 * 60 * 60 * 1000)) {
          const actDue = (d.activities || []).filter(a => a && !a.archived && a.deadline && a.deadline <= today).length;
          const tDue = (d.tasks || []).filter(t => t && !t.archived && t.status === 'todo' && t.date <= today).length;
          const pDue = (d.plans || []).filter(p => p && !p.done && p.date <= today).length;
          const uDue = (d.unionEvents || []).filter(u => u && !u.archived && u.stage !== '报销归档' && u.date && u.date <= today).length;
          const total = actDue + tDue + pDue + uDue + overdueLeaves.length;
          const al = {
            id: 'al_' + Date.now().toString(36) + '_am',
            kind: 'morning',
            title: `☀️ 辅导员早间晨报（${today.slice(5)}）`,
            body: total
              ? `今日共有 ${total} 项重点事项：活动截止 ${actDue}、待办任务 ${tDue}、学生跟进 ${pDue}、学生会 ${uDue}${overdueLeaves.length ? `、超期未销假 ${overdueLeaves.length}` : ''}。`
              : '今日暂无到期或逾期事项，祝您一天工作顺心！',
            urgent: false,
            targetTab: 'daily',
            at: now.toISOString()
          };
          triggered.push(al);
          emitAlert(al, cfg);
        }
      }
    }

    // 4. Evening Pre-Off-Duty Review + Tomorrow Early Warning
    if (!inDnd && cfg.eveningEnabled && curHM >= (cfg.eveningTime || '16:30')) {
      const eTarget = parseLocalDateTime(today, cfg.eveningTime || '16:30');
      if (eTarget && now - eTarget >= 0 && now - eTarget <= 10 * 60 * 1000) {
        if (shouldFire(`evening_${today}`, 20 * 60 * 60 * 1000)) {
          const leftToday = (d.tasks || []).filter(t => t && !t.archived && t.status === 'todo' && t.date <= today).length;
          const tmrActs = (d.activities || []).filter(a => a && !a.archived && (a.deadline === tomorrow || a.eventDate === tomorrow));
          const tmrTasks = (d.tasks || []).filter(t => t && !t.archived && t.status === 'todo' && t.date === tomorrow);
          const parts = [];
          if (leftToday) parts.push(`今日尚有 ${leftToday} 项未完成任务`);
          if (tmrActs.length) parts.push(`明日活动节点 ${tmrActs.length} 项（${tmrActs.slice(0, 2).map(a => a.title).join('、')}）`);
          if (tmrTasks.length) parts.push(`明日待办 ${tmrTasks.length} 项`);
          if (parts.length) {
            const al = {
              id: 'al_' + Date.now().toString(36) + '_pm',
              kind: 'evening',
              title: '🌆 下班前防漏清点 & 明日提前预警',
              body: parts.join('；') + '。',
              urgent: false,
              targetTab: 'daily',
              at: now.toISOString()
            };
            triggered.push(al);
            emitAlert(al, cfg);
          }
        }
      }
    }

    // 5. Enrollment status / discipline due date alert (30-day advance warning for 休学/入伍/交换/处分解除)
    if (!inDnd) {
      const students = Array.isArray(d.students) ? d.students : [];
      const todayMs = parseLocalDateTime(today, '00:00')?.getTime() || now.getTime();
      const dueStudents = [];
      for (const s of students) {
        if (!s || !s.statusDueDate) continue;
        const dueDt = parseLocalDateTime(String(s.statusDueDate).trim(), '00:00');
        if (!dueDt) continue;
        const diffDays = Math.ceil((dueDt.getTime() - todayMs) / 86400000);
        if (diffDays <= 30) {
          dueStudents.push({
            id: s.id,
            n: s.n || '未命名',
            cls: s.cls || '',
            enrollStatus: s.enrollStatus || '学籍异动',
            dueDate: String(s.statusDueDate).trim(),
            diffDays
          });
        }
      }
      if (dueStudents.length) {
        const sig = `enroll_due_${today}_${dueStudents.map(x => x.id + '@' + x.dueDate).sort().join(',')}`;
        if (shouldFire(sig, 20 * 60 * 60 * 1000)) {
          const preview = dueStudents.slice(0, 4).map(x =>
            `${x.n}(${x.cls ? x.cls + '·' : ''}${x.enrollStatus}，${x.diffDays < 0 ? '已超期' + Math.abs(x.diffDays) + '天' : (x.diffDays === 0 ? '今日到期' : x.diffDays + '天后到期')})`
          ).join('、');
          const al = {
            id: 'al_' + Date.now().toString(36) + '_enr',
            kind: 'enroll_due',
            refId: dueStudents[0].id,
            title: `🎓 学籍异动/复学到期提醒（${dueStudents.length}人）`,
            body: `以下同学学籍异动或处分即将/已到期，请提前办理复学或衔接手续：${preview}${dueStudents.length > 4 ? ' 等' : ''}。`,
            urgent: dueStudents.some(x => x.diffDays <= 7),
            targetTab: 'crm',
            at: now.toISOString()
          };
          triggered.push(al);
          emitAlert(al, cfg);
        }
      }
    }

    return triggered;
  }

  function start() {
    stop();
    timerHandle = setInterval(() => {
      try { checkOnce(); } catch (e) {}
    }, 30 * 1000);
    setTimeout(() => { try { checkOnce(); } catch (e) {} }, 4000);
  }

  function stop() {
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
  }

  async function testPush(patchCfg) {
    const prev = readConfig();
    const pIn = (patchCfg && patchCfg.push) || patchCfg || {};
    const mergedPush = Object.assign({}, prev.push, pIn, { enabled: true });
    if (pIn.keepExistingToken && prev.push.token && !pIn.token) {
      mergedPush.token = prev.push.token;
    }
    return sendWebhookPush(
      mergedPush,
      '辅导员工作台 · 手机推送连通测试',
      `测试成功！时间：${localDateStr(new Date())} ${localTimeStr(new Date())}。此后办公室电脑的定时提醒、学生超期未销假警报和晨报均会准时推送到您的手机。`
    );
  }

  return {
    readConfig,
    readConfigSafe,
    writeConfig,
    checkOnce,
    start,
    stop,
    testPush,
    sanitizeExternalPushText
  };
}

module.exports = {
  createReminderManager,
  sanitizeExternalPushText,
  sendWebhookPush
};
