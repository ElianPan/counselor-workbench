/**
 * portalPages.js — v1.0.5 Isolated Mobile H5 Portals for Students & Judges
 *
 * Pure offline HTML/CSS/JS (zero CDN, 390px mobile-first, zero access to admin data):
 *  1. /enroll/:code  — Activity Online Enrollment (Capacity + Auto-Waitlist + Self-Cancel)
 *  2. /checkin/:code — 15s Anti-Proxy Dynamic QR Check-in
 *  3. /judge/:code   — On-Site Judge Mobile Scoring (Live Dimensions + Trimmed Mean Sync)
 *  4. /survey/:code  — 10-Second Anonymous Satisfaction Survey
 *  5. /ack/:code     — Important Notice Digital Acknowledgement & Receipt
 */

const SHARED_STYLE = `
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;background:linear-gradient(180deg,#eef4ff 0%,#f7f9fc 42%);color:#1e293b;min-height:100vh;padding:18px 14px 36px;line-height:1.55}
.wrap{max-width:460px;margin:0 auto}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:18px;box-shadow:0 8px 28px rgba(15,23,42,.06);margin-bottom:14px}
.badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:#eff6ff;color:#2563eb;margin-bottom:10px}
.badge.green{background:#ecfdf5;color:#059669}
.badge.amber{background:#fffbeb;color:#d97706}
.badge.red{background:#fef2f2;color:#dc2626}
.badge.purple{background:#f5f3ff;color:#7c3aed}
h1{font-size:19px;font-weight:800;line-height:1.35;margin-bottom:6px;color:#0f172a}
.sub{font-size:13px;color:#64748b}
.field{margin-top:12px}
label{display:block;font-size:12.5px;font-weight:700;color:#334155;margin-bottom:5px}
input,textarea,select{width:100%;padding:11px 13px;border:1.5px solid #cbd5e1;border-radius:12px;font-size:15px;background:#fff;color:#0f172a;outline:none;transition:border-color .15s}
input:focus,textarea:focus,select:focus{border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,.12)}
.btn{width:100%;padding:13px 16px;border:none;border-radius:12px;font-size:15px;font-weight:700;cursor:pointer;margin-top:14px;transition:transform .1s,opacity .15s}
.btn:active{transform:scale(.98)}
.btn-pri{background:linear-gradient(135deg,#2563eb,#1d4ed8);color:#fff;box-shadow:0 6px 16px rgba(37,99,235,.25)}
.btn-ok{background:linear-gradient(135deg,#059669,#047857);color:#fff}
.btn-soft{background:#f1f5f9;color:#334155}
.btn-danger{background:#fef2f2;color:#dc2626;border:1px solid #fecaca}
.btn:disabled{opacity:.55;cursor:not-allowed}
.msg{margin-top:12px;padding:11px 13px;border-radius:12px;font-size:13px;display:none}
.msg.show{display:block}
.msg.err{background:#fef2f2;color:#b91c1c;border:1px solid #fecaca}
.msg.ok{background:#ecfdf5;color:#047857;border:1px solid #a7f3d0}
.receipt{background:linear-gradient(145deg,#ecfdf5,#f0fdf4);border:1.5px solid #86efac;border-radius:16px;padding:16px;margin-top:12px}
.receipt h2{font-size:16px;color:#065f46;margin-bottom:8px}
.r-row{display:flex;justify-content:space-between;gap:10px;font-size:13px;padding:5px 0;border-bottom:1px dashed rgba(5,150,105,.18)}
.r-row:last-child{border-bottom:none}
.r-row span{color:#047857;white-space:nowrap;flex:none}
.r-row b{color:#0f172a;text-align:right;word-break:break-all}
.stars{display:flex;gap:8px;justify-content:center;padding:8px 0}
.star{font-size:32px;cursor:pointer;opacity:.32;transition:transform .12s,opacity .12s;user-select:none}
.star.on{opacity:1;transform:scale(1.08)}
.cand-item{display:flex;align-items:center;justify-content:space-between;padding:11px 13px;border:1.5px solid #e2e8f0;border-radius:12px;margin-top:8px;cursor:pointer}
.cand-item.on{border-color:#2563eb;background:#eff6ff}
.cand-item.done{border-color:#86efac;background:#f0fdf4}
.range-row{margin-top:12px;padding:12px;background:#f8fafc;border-radius:12px;border:1px solid #e2e8f0}
.range-top{display:flex;justify-content:space-between;font-size:13.5px;font-weight:700;margin-bottom:8px}
.range-top b{color:#2563eb;font-size:16px}
input[type=range]{padding:0;border:none;box-shadow:none;accent-color:#2563eb;height:28px}
.notice-box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:13px;font-size:13.5px;white-space:pre-wrap;max-height:280px;overflow:auto;margin-top:10px;color:#1e293b}
.check-agree{display:flex;align-items:flex-start;gap:9px;margin-top:12px;padding:10px 12px;background:#eff6ff;border-radius:12px;font-size:13px;color:#1e3a8a;cursor:pointer}
.check-agree input{width:18px;height:18px;margin-top:2px;flex:none}
.foot{text-align:center;font-size:11.5px;color:#94a3b8;margin-top:16px}
`;

function escJs(s) {
  return JSON.stringify(String(s || ''));
}

function wrapPage(title, bodyHtml, scriptJs) {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><title>${title}</title><style>${SHARED_STYLE}</style></head><body><div class="wrap">${bodyHtml}<div class="foot">辅导员工作台 · 校内物理隔离通道（仅提交本人信息，不访问后台）</div></div><script>${scriptJs}</script></body></html>`;
}

function buildEnrollPageHtml(code) {
  const body = `
    <div class="card">
      <div class="badge" id="stBadge">🙋 活动在线报名</div>
      <h1 id="actTitle">正在加载活动信息...</h1>
      <div class="sub" id="actMeta">请稍候</div>
    </div>
    <div class="card" id="formCard">
      <div class="field"><label>学号 *</label><input id="inSid" placeholder="请输入本人完整学号" autocomplete="username"></div>
      <div class="field"><label>姓名 *</label><input id="inName" placeholder="请输入本人真实姓名" autocomplete="name"></div>
      <div id="extraBox"></div>
      <button class="btn btn-pri" id="btnSub" onclick="doEnroll()">确认提交报名</button>
      <button class="btn btn-danger" id="btnCancel" style="display:none" onclick="doCancel()">取消本人报名（释放名额给候补）</button>
      <div class="msg" id="msgBox"></div>
      <div id="receiptBox"></div>
    </div>`;
  const js = `
    var CODE = ${escJs(code)};
    var META = null;
    try {
      var saved = JSON.parse(localStorage.getItem('wb_stu_me') || '{}');
      if (saved.sid) document.getElementById('inSid').value = saved.sid;
      if (saved.name) document.getElementById('inName').value = saved.name;
    } catch(e){}
    function showMsg(txt, ok){
      var b = document.getElementById('msgBox');
      b.className = 'msg show ' + (ok ? 'ok' : 'err');
      b.textContent = txt;
    }
    fetch('/api/enroll/' + encodeURIComponent(CODE) + '/meta').then(r => r.json()).then(res => {
      if (!res || !res.ok) {
        document.getElementById('actTitle').textContent = '报名通道暂不可用';
        document.getElementById('actMeta').textContent = (res && res.error) || '链接无效';
        document.getElementById('btnSub').disabled = true;
        return;
      }
      META = res;
      document.getElementById('actTitle').textContent = res.title;
      var capTxt = res.capacity > 0 ? ('名额：' + res.confirmedCount + ' / ' + res.capacity + (res.waitlistCount ? '（候补 ' + res.waitlistCount + ' 人）' : '')) : ('已报名 ' + res.confirmedCount + ' 人（不限额）');
      document.getElementById('actMeta').textContent = (res.eventDate ? '活动日期：' + res.eventDate + ' ｜ ' : '') + capTxt;
      if (res.closed) {
        document.getElementById('stBadge').className = 'badge red';
        document.getElementById('stBadge').textContent = '⛔ 报名已关闭';
        document.getElementById('btnSub').disabled = true;
        showMsg(res.closedReason || '报名通道已关闭', false);
      } else if (res.capacity > 0 && res.confirmedCount >= res.capacity) {
        document.getElementById('stBadge').className = 'badge amber';
        document.getElementById('stBadge').textContent = res.allowWaitlist ? '⏳ 正选已满 · 可进入候补排队' : '⛔ 名额已满';
        if (!res.allowWaitlist) document.getElementById('btnSub').disabled = true;
      } else {
        document.getElementById('stBadge').className = 'badge green';
        document.getElementById('stBadge').textContent = '✅ 正在接受报名';
      }
      if (res.allowCancel) document.getElementById('btnCancel').style.display = '';
      var ex = document.getElementById('extraBox');
      (res.customFields || []).forEach(function(f, idx){
        var div = document.createElement('div');
        div.className = 'field';
        div.innerHTML = '<label>' + f + '</label><input data-extra="' + idx + '" placeholder="选填：' + f + '">';
        ex.appendChild(div);
      });
    }).catch(() => showMsg('网络连接失败，请确认与电脑在同一校园网或隧道有效', false));

    function doEnroll(){
      var sid = document.getElementById('inSid').value.trim();
      var name = document.getElementById('inName').value.trim();
      if (!sid || !name) return showMsg('请填写完整学号与姓名', false);
      try { localStorage.setItem('wb_stu_me', JSON.stringify({ sid: sid, name: name })); } catch(e){}
      var answers = {};
      var fields = (META && META.customFields) || [];
      document.querySelectorAll('[data-extra]').forEach(function(el){
        var k = fields[Number(el.getAttribute('data-extra'))] || '备注';
        answers[k] = el.value.trim();
      });
      document.getElementById('btnSub').disabled = true;
      fetch('/api/enroll/' + encodeURIComponent(CODE) + '/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sid: sid, name: name, answers: answers })
      }).then(r => r.json()).then(res => {
        document.getElementById('btnSub').disabled = false;
        if (!res || !res.ok) return showMsg((res && res.error) || '报名失败', false);
        showMsg(res.status === 'waitlist' ? '名额已满，已进入候补第 ' + res.waitlistRank + ' 位（有人退出自动转正）' : '报名成功！请截图留存下方电子凭证', true);
        var e = res.entry || {};
        document.getElementById('receiptBox').innerHTML =
          '<div class="receipt"><h2>' + (res.status === 'waitlist' ? '⏳ 候补排队电子回执' : '✅ 活动报名电子回执') + '</h2>' +
          '<div class="r-row"><span>报名状态</span><b>' + (res.status === 'waitlist' ? '候补第 ' + res.waitlistRank + ' 位' : '正式报名成功') + '</b></div>' +
          '<div class="r-row"><span>姓名 / 学号</span><b>' + (e.n || name) + ' / ' + (e.sid || sid) + '</b></div>' +
          '<div class="r-row"><span>所属班级</span><b>' + (e.cls || '-') + '</b></div>' +
          '<div class="r-row"><span>登记时间</span><b>' + (e.updatedAt || '') + '</b></div></div>';
      }).catch(() => { document.getElementById('btnSub').disabled = false; showMsg('提交失败，请重试', false); });
    }
    function doCancel(){
      var sid = document.getElementById('inSid').value.trim();
      var name = document.getElementById('inName').value.trim();
      if (!sid || !name) return showMsg('请先输入本人学号与姓名再取消', false);
      fetch('/api/enroll/' + encodeURIComponent(CODE) + '/cancel', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sid: sid, name: name })
      }).then(r => r.json()).then(res => {
        if (!res || !res.ok) return showMsg((res && res.error) || '取消失败', false);
        document.getElementById('receiptBox').innerHTML = '';
        showMsg('已取消本人报名' + (res.promoted ? '（系统已自动递补候补同学）' : ''), true);
      });
    }
  `;
  return wrapPage('活动在线报名 · 辅导员工作台', body, js);
}

function buildCheckinPageHtml(code, token) {
  const body = `
    <div class="card">
      <div class="badge green">🛡 15秒防代签动态签到</div>
      <h1 id="actTitle">正在加载现场签到...</h1>
      <div class="sub" id="actMeta">本二维码每 15 秒自动刷新，请在现场扫码完成签到</div>
    </div>
    <div class="card">
      <div class="field"><label>学号 *</label><input id="inSid" placeholder="请输入本人学号"></div>
      <div class="field"><label>姓名 *</label><input id="inName" placeholder="请输入本人姓名"></div>
      <button class="btn btn-ok" id="btnSub" onclick="doCheckin()">立即打卡签到</button>
      <div class="msg" id="msgBox"></div>
      <div id="receiptBox"></div>
    </div>`;
  const js = `
    var CODE = ${escJs(code)};
    var TOKEN = ${escJs(token)};
    try {
      var saved = JSON.parse(localStorage.getItem('wb_stu_me') || '{}');
      if (saved.sid) document.getElementById('inSid').value = saved.sid;
      if (saved.name) document.getElementById('inName').value = saved.name;
    } catch(e){}
    function showMsg(txt, ok){
      var b = document.getElementById('msgBox');
      b.className = 'msg show ' + (ok ? 'ok' : 'err');
      b.textContent = txt;
    }
    fetch('/api/checkin/' + encodeURIComponent(CODE) + '/meta').then(r => r.json()).then(res => {
      if (!res || !res.ok) {
        document.getElementById('actTitle').textContent = '签到通道未开启';
        document.getElementById('btnSub').disabled = true;
        return showMsg((res && res.error) || '无效签到链接', false);
      }
      document.getElementById('actTitle').textContent = res.title;
      document.getElementById('actMeta').textContent = '现场已实到 ' + res.checkedCount + ' 人 · 请在扫码后 15 秒内点击打卡';
    });
    function doCheckin(){
      var sid = document.getElementById('inSid').value.trim();
      var name = document.getElementById('inName').value.trim();
      if (!sid || !name) return showMsg('请填写学号和姓名', false);
      try { localStorage.setItem('wb_stu_me', JSON.stringify({ sid: sid, name: name })); } catch(e){}
      document.getElementById('btnSub').disabled = true;
      fetch('/api/checkin/' + encodeURIComponent(CODE) + '/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sid: sid, name: name, token: TOKEN })
      }).then(r => r.json()).then(res => {
        document.getElementById('btnSub').disabled = false;
        if (!res || !res.ok) return showMsg((res && res.error) || '签到失败', false);
        showMsg(res.duplicate ? '您已完成过签到，无需重复提交' : '签到成功！大屏已实时记录您的考勤', true);
        var rec = res.record || {};
        document.getElementById('receiptBox').innerHTML =
          '<div class="receipt"><h2>✅ 现场防代签签到回执</h2>' +
          '<div class="r-row"><span>签到同学</span><b>' + (rec.n || name) + '（' + (rec.sid || sid) + '）</b></div>' +
          '<div class="r-row"><span>班级</span><b>' + (rec.cls || '-') + '</b></div>' +
          '<div class="r-row"><span>签到时间</span><b>' + (rec.checkedAt || '') + '</b></div>' +
          '<div class="r-row"><span>实到序号</span><b>第 ' + res.total + ' 位</b></div></div>';
      }).catch(() => { document.getElementById('btnSub').disabled = false; showMsg('网络异常，请重试', false); });
    }
  `;
  return wrapPage('现场防代签签到 · 辅导员工作台', body, js);
}

function buildJudgePageHtml(code) {
  const body = `
    <div class="card">
      <div class="badge purple">⚖️ 评委现场扫码打分端</div>
      <h1 id="actTitle">正在加载评委打分席...</h1>
      <div class="sub" id="actMeta">提交后电脑大屏将实时自动「去掉最高分与最低分」计算排名</div>
      <div class="field"><label>评委姓名 / 席位名称 *</label><input id="inJudge" placeholder="例如：张教授 / 评委1号" oninput="saveJudgeName()"></div>
    </div>
    <div class="card">
      <label>1. 选择当前出场选手 / 团队</label>
      <div id="candList"><div class="sub">加载选手中...</div></div>
    </div>
    <div class="card" id="scoreCard" style="display:none">
      <h1 id="curCandTitle" style="font-size:17px">给选手打分</h1>
      <div id="criteriaBox"></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;padding:10px 12px;background:#eff6ff;border-radius:12px">
        <span style="font-size:13.5px;font-weight:700;color:#1e40af">本位选手总分</span>
        <b id="totalVal" style="font-size:22px;color:#2563eb">0</b>
      </div>
      <div class="field"><label>评委简评（选填）</label><input id="inComment" placeholder="如：逻辑清晰，数据扎实"></div>
      <button class="btn btn-pri" id="btnScore" onclick="submitScore()">提交本位选手评分</button>
      <div class="msg" id="msgBox"></div>
    </div>`;
  const js = `
    var CODE = ${escJs(code)};
    var META = null;
    var ACTIVE_CAND = null;
    var SCORED_MAP = {};
    try {
      var jn = localStorage.getItem('wb_judge_name');
      if (jn) document.getElementById('inJudge').value = jn;
    } catch(e){}
    function saveJudgeName(){
      try { localStorage.setItem('wb_judge_name', document.getElementById('inJudge').value.trim()); } catch(e){}
    }
    function showMsg(txt, ok){
      var b = document.getElementById('msgBox');
      b.className = 'msg show ' + (ok ? 'ok' : 'err');
      b.textContent = txt;
    }
    function renderCands(){
      var box = document.getElementById('candList');
      var list = (META && META.candidates) || [];
      if (!list.length) { box.innerHTML = '<div class="sub">暂未导入参赛选手名单，请等待现场老师同步</div>'; return; }
      box.innerHTML = list.map(function(c){
        var done = SCORED_MAP[c.id] !== undefined;
        var cls = 'cand-item' + (ACTIVE_CAND && ACTIVE_CAND.id === c.id ? ' on' : (done ? ' done' : ''));
        return '<div class="' + cls + '" onclick="pickCand(' + JSON.stringify(c.id).replace(/"/g,'&quot;') + ')">' +
          '<div><b>' + c.drawNo + '号 · ' + c.name + '</b><div class="sub">' + (c.cls || '') + '</div></div>' +
          '<span style="font-size:12.5px;font-weight:700;color:' + (done ? '#059669' : '#64748b') + '">' + (done ? ('已评 ' + SCORED_MAP[c.id] + '分') : '点击评分 →') + '</span></div>';
      }).join('');
    }
    function pickCand(id){
      ACTIVE_CAND = ((META && META.candidates) || []).find(function(c){ return c.id === id; });
      if (!ACTIVE_CAND) return;
      renderCands();
      document.getElementById('scoreCard').style.display = '';
      document.getElementById('curCandTitle').textContent = '为 ' + ACTIVE_CAND.drawNo + '号 · ' + ACTIVE_CAND.name + ' 评分';
      var crits = (META && META.criteria) || [];
      var box = document.getElementById('criteriaBox');
      box.innerHTML = crits.map(function(cr){
        var def = Math.round(cr.max * 0.85);
        return '<div class="range-row"><div class="range-top"><span>' + cr.name + '（满分 ' + cr.max + '）</span><b id="v_' + cr.id + '">' + def + '</b></div>' +
          '<input type="range" min="0" max="' + cr.max + '" step="0.5" value="' + def + '" data-crit="' + cr.id + '" oninput="syncTotal()"></div>';
      }).join('');
      document.getElementById('inComment').value = '';
      document.getElementById('msgBox').className = 'msg';
      syncTotal();
    }
    function syncTotal(){
      var sum = 0;
      document.querySelectorAll('[data-crit]').forEach(function(el){
        var id = el.getAttribute('data-crit');
        var v = Number(el.value || 0);
        document.getElementById('v_' + id).textContent = v;
        sum += v;
      });
      document.getElementById('totalVal').textContent = (Math.round(sum * 100) / 100);
    }
    fetch('/api/judge/' + encodeURIComponent(CODE) + '/meta').then(r => r.json()).then(res => {
      if (!res || !res.ok) {
        document.getElementById('actTitle').textContent = '评委打分通道未开启';
        return;
      }
      META = res;
      document.getElementById('actTitle').textContent = res.title;
      document.getElementById('actMeta').textContent = res.trimExtremes ? '自动规则：≥3位评委时去掉最高分与最低分取均值' : '自动规则：全体评委算术平均分';
      renderCands();
    });
    function submitScore(){
      var jName = document.getElementById('inJudge').value.trim();
      if (!jName) return showMsg('请先在顶部输入您的评委姓名或席位号', false);
      if (!ACTIVE_CAND) return showMsg('请先选择一位选手', false);
      var scores = {};
      document.querySelectorAll('[data-crit]').forEach(function(el){ scores[el.getAttribute('data-crit')] = Number(el.value || 0); });
      document.getElementById('btnScore').disabled = true;
      fetch('/api/judge/' + encodeURIComponent(CODE) + '/score', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ judgeName: jName, candidateId: ACTIVE_CAND.id, scores: scores, comment: document.getElementById('inComment').value.trim() })
      }).then(r => r.json()).then(res => {
        document.getElementById('btnScore').disabled = false;
        if (!res || !res.ok) return showMsg((res && res.error) || '提交失败', false);
        SCORED_MAP[ACTIVE_CAND.id] = res.entry.total;
        renderCands();
        showMsg('✅ 已记录：' + ACTIVE_CAND.name + ' 得分 ' + res.entry.total + ' 分（大屏排名已实时刷新）', true);
      }).catch(() => { document.getElementById('btnScore').disabled = false; showMsg('网络异常，请重试', false); });
    }
  `;
  return wrapPage('评委现场扫码打分 · 辅导员工作台', body, js);
}

function buildSurveyPageHtml(code) {
  const body = `
    <div class="card">
      <div class="badge amber">💬 10秒匿名满意度反馈</div>
      <h1 id="actTitle">正在加载活动评价...</h1>
      <div class="sub">全程匿名不记学号姓名，帮助学院越办越好</div>
    </div>
    <div class="card">
      <label style="text-align:center">总体满意度打分</label>
      <div class="stars" id="starMain">${[1, 2, 3, 4, 5].map(n => `<span class="star on" data-v="${n}" onclick="setStar('main',${n})">★</span>`).join('')}</div>
      <div class="range-row"><div class="range-top"><span>组织协调与流程体验</span><b id="vOrg">5 分</b></div><input type="range" id="rOrg" min="1" max="5" step="1" value="5" oninput="document.getElementById('vOrg').textContent=this.value+' 分'"></div>
      <div class="range-row"><div class="range-top"><span>内容价值与个人收获</span><b id="vGain">5 分</b></div><input type="range" id="rGain" min="1" max="5" step="1" value="5" oninput="document.getElementById('vGain').textContent=this.value+' 分'"></div>
      <div class="field"><label>一句话建议或吐槽（匿名选填）</label><textarea id="inNote" rows="3" placeholder="例如：场地音响很棒，建议下次增加互动问答时间"></textarea></div>
      <button class="btn btn-pri" id="btnSub" onclick="doSurvey()">匿名提交反馈</button>
      <div class="msg" id="msgBox"></div>
    </div>`;
  const js = `
    var CODE = ${escJs(code)};
    var RATING = 5;
    function setStar(_, n){
      RATING = n;
      document.querySelectorAll('#starMain .star').forEach(function(el){
        el.className = 'star' + (Number(el.getAttribute('data-v')) <= n ? ' on' : '');
      });
    }
    function showMsg(txt, ok){
      var b = document.getElementById('msgBox');
      b.className = 'msg show ' + (ok ? 'ok' : 'err');
      b.textContent = txt;
    }
    fetch('/api/survey/' + encodeURIComponent(CODE) + '/meta').then(r => r.json()).then(res => {
      if (!res || !res.ok) {
        document.getElementById('actTitle').textContent = '评价问卷暂未开启';
        document.getElementById('btnSub').disabled = true;
        return;
      }
      document.getElementById('actTitle').textContent = res.title;
    });
    function doSurvey(){
      document.getElementById('btnSub').disabled = true;
      fetch('/api/survey/' + encodeURIComponent(CODE) + '/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rating: RATING,
          orgScore: Number(document.getElementById('rOrg').value || 5),
          gainScore: Number(document.getElementById('rGain').value || 5),
          comment: document.getElementById('inNote').value.trim()
        })
      }).then(r => r.json()).then(res => {
        if (!res || !res.ok) {
          document.getElementById('btnSub').disabled = false;
          return showMsg((res && res.error) || '提交失败', false);
        }
        showMsg('🎉 感谢你的宝贵反馈！你的建议已匿名汇总至学院活动复盘报告。', true);
      }).catch(() => { document.getElementById('btnSub').disabled = false; showMsg('网络异常，请重试', false); });
    }
  `;
  return wrapPage('活动匿名满意度反馈 · 辅导员工作台', body, js);
}

function buildNoticeAckPageHtml(code) {
  const body = `
    <div class="card">
      <div class="badge red">📌 重要通知阅读与电子签收</div>
      <h1 id="nTitle">正在加载通知全文...</h1>
      <div class="sub" id="nMeta">请认真阅读全文后勾选确认</div>
      <div class="notice-box" id="nBody">加载中...</div>
    </div>
    <div class="card">
      <label class="check-agree"><input type="checkbox" id="chkAgree"><span id="agreeTxt">本人已认真阅读以上重要通知全文，知悉相关安全与纪律要求并承诺严格遵守。</span></label>
      <div class="field"><label>学号 *</label><input id="inSid" placeholder="请输入本人完整学号"></div>
      <div class="field"><label>姓名 *</label><input id="inName" placeholder="请输入本人真实姓名"></div>
      <button class="btn btn-ok" id="btnSub" onclick="doAck()">提交电子签收确认</button>
      <div class="msg" id="msgBox"></div>
      <div id="receiptBox"></div>
    </div>`;
  const js = `
    var CODE = ${escJs(code)};
    try {
      var saved = JSON.parse(localStorage.getItem('wb_stu_me') || '{}');
      if (saved.sid) document.getElementById('inSid').value = saved.sid;
      if (saved.name) document.getElementById('inName').value = saved.name;
    } catch(e){}
    function showMsg(txt, ok){
      var b = document.getElementById('msgBox');
      b.className = 'msg show ' + (ok ? 'ok' : 'err');
      b.textContent = txt;
    }
    fetch('/api/ack/' + encodeURIComponent(CODE) + '/meta').then(r => r.json()).then(res => {
      if (!res || !res.ok) {
        document.getElementById('nTitle').textContent = '签收任务未开启或已失效';
        document.getElementById('btnSub').disabled = true;
        return;
      }
      document.getElementById('nTitle').textContent = res.title;
      document.getElementById('nMeta').textContent = '发布日期：' + (res.createdAt || '') + ' ｜ 已签收 ' + res.signedCount + ' 人';
      document.getElementById('nBody').textContent = res.content || '';
      if (res.pledge) document.getElementById('agreeTxt').textContent = res.pledge;
    });
    function doAck(){
      if (!document.getElementById('chkAgree').checked) return showMsg('请先勾选上方“本人已阅读并知悉”确认框', false);
      var sid = document.getElementById('inSid').value.trim();
      var name = document.getElementById('inName').value.trim();
      if (!sid || !name) return showMsg('请输入学号与姓名', false);
      try { localStorage.setItem('wb_stu_me', JSON.stringify({ sid: sid, name: name })); } catch(e){}
      document.getElementById('btnSub').disabled = true;
      fetch('/api/ack/' + encodeURIComponent(CODE) + '/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sid: sid, name: name })
      }).then(r => r.json()).then(res => {
        document.getElementById('btnSub').disabled = false;
        if (!res || !res.ok) return showMsg((res && res.error) || '签收失败', false);
        showMsg(res.duplicate ? '您已完成过签收，无需重复操作' : '电子签收成功！', true);
        var a = res.ack || {};
        document.getElementById('receiptBox').innerHTML =
          '<div class="receipt"><h2>✅ 重要通知电子签收回执</h2>' +
          '<div class="r-row"><span>签收人</span><b>' + (a.n || name) + '（' + (a.sid || sid) + '）</b></div>' +
          '<div class="r-row"><span>班级</span><b>' + (a.cls || '-') + '</b></div>' +
          '<div class="r-row"><span>签收时间</span><b>' + (a.signedAt || '') + '</b></div></div>';
      }).catch(() => { document.getElementById('btnSub').disabled = false; showMsg('网络异常，请重试', false); });
    }
  `;
  return wrapPage('重要通知电子签收 · 辅导员工作台', body, js);
}

module.exports = {
  buildEnrollPageHtml,
  buildCheckinPageHtml,
  buildJudgePageHtml,
  buildSurveyPageHtml,
  buildNoticeAckPageHtml
};
