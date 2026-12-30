const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const qrcode = require('qrcode-generator');
const submissionEngine = require('./submissionEngine');
const activityOpsEngine = require('./activityOpsEngine');
const campusOpsEngine = require('./campusOpsEngine');
const portalPages = require('./portalPages');

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_FAILS = 5;
const LOCK_MS = 5 * 60 * 1000;

function randomPasscode(len = 6) {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[crypto.randomInt(0, chars.length)];
  return out;
}

function qrSvg(text) {
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 4, scalable: true });
  } catch (e) {
    return '';
  }
}

function discoverNetworkUrls(port) {
  const lan = [];
  const vpn = [];
  const ifs = os.networkInterfaces();
  Object.keys(ifs).forEach(name => {
    (ifs[name] || []).forEach(i => {
      if (i.family !== 'IPv4' || i.internal) return;
      const ip = i.address;
      const lower = name.toLowerCase();
      // Detect domestic virtual LANs (贝锐蒲公英 Oray/PGY) as well as Tailscale (100.64.0.0/10) / ZeroTier / WireGuard
      const oct = ip.split('.').map(Number);
      const isCgnat = oct[0] === 100 && oct[1] >= 64 && oct[1] <= 127;
      const isPgy = /oray|pgy|pglan|pugongying|蒲公英/i.test(lower);
      if (isCgnat || isPgy || /tailscale|utun|zt|zerotier|tun|tap|wireguard|wg/i.test(lower)) {
        vpn.push({ name: isPgy ? (name + ' · 蒲公英') : name, ip, url: `http://${ip}:${port}`, domestic: isPgy });
      } else {
        lan.push({ name, ip, url: `http://${ip}:${port}` });
      }
    });
  });
  const score = ip => ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3;
  const dedup = arr => {
    const seen = new Set();
    return arr.filter(x => !seen.has(x.ip) && seen.add(x.ip)).sort((a, b) => (b.domestic ? 1 : 0) - (a.domestic ? 1 : 0) || score(a.ip) - score(b.ip));
  };
  return { lan: dedup(lan), vpn: dedup(vpn) };
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(new Error('JSON 格式无效'));
      }
    });
    req.on('error', reject);
  });
}

function mimeForExt(ext) {
  const map = {
    '.pdf': 'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.doc': 'application/msword',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.xls': 'application/vnd.ms-excel',
    '.csv': 'text/csv; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.md': 'text/markdown; charset=utf-8',
    '.zip': 'application/zip',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif'
  };
  return map[ext.toLowerCase()] || 'application/octet-stream';
}

function streamRequestToTempFile(req, tempFilePath, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const headChunks = [];
    let headLen = 0;
    const hash = crypto.createHash('sha256');
    const ws = fs.createWriteStream(tempFilePath);

    const fail = (err) => {
      if (settled) return;
      settled = true;
      try { ws.destroy(); } catch (e) {}
      try { if (fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath); } catch (e) {}
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        req.destroy();
        fail(new Error(`文件超过单文件大小上限（${Math.round(maxBytes / 1024 / 1024)} MB）`));
        return;
      }
      if (headLen < 16) {
        const need = Math.min(16 - headLen, chunk.length);
        headChunks.push(chunk.subarray(0, need));
        headLen += need;
      }
      hash.update(chunk);
      if (!ws.write(chunk)) {
        req.pause();
        ws.once('drain', () => { if (!settled) req.resume(); });
      }
    });

    req.on('aborted', () => fail(new Error('上传连接中断，请重试')));
    req.on('error', fail);
    ws.on('error', fail);

    req.on('end', () => {
      if (settled) return;
      ws.end();
    });

    ws.on('finish', () => {
      if (settled) return;
      settled = true;
      resolve({
        tempFilePath,
        size,
        sha256: hash.digest('hex'),
        headBytes: headChunks.length ? Buffer.concat(headChunks) : Buffer.alloc(0)
      });
    });
  });
}

function buildStudentSubmitPageHtml(code) {
  const safeCode = String(code || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="theme-color" content="#3370ff">
<title>活动材料提交 · 辅导员工作台</title>
<style>
  :root{--bg:#f3f6fb;--card:#ffffff;--ink:#1a2233;--ink2:#5b6475;--ink3:#8c95a6;--line:#e4e9f2;--brand:#3370ff;--brand-s:#eef3ff;--green:#16a34a;--green-s:#e8f8ee;--amber:#d97706;--amber-s:#fff4e5;--red:#dc2626;--red-s:#feecec}
  @media(prefers-color-scheme:dark){:root{--bg:#0f172a;--card:#162032;--ink:#f1f5f9;--ink2:#a8b6cc;--ink3:#72849e;--line:#273549;--brand-s:rgba(51,112,255,.2);--green-s:rgba(22,163,74,.2);--amber-s:rgba(217,119,6,.22);--red-s:rgba(220,38,38,.22)}}
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;background:var(--bg);color:var(--ink);font-size:15px;line-height:1.55;padding:16px 14px 44px}
  .wrap{max-width:480px;margin:0 auto}
  .card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px 16px;margin-bottom:14px;box-shadow:0 4px 20px rgba(15,23,42,.05)}
  .head{display:flex;align-items:center;gap:11px;margin-bottom:10px}
  .logo{width:40px;height:40px;border-radius:12px;background:var(--brand);color:#fff;display:grid;place-items:center;font-size:20px;flex:none}
  h1{font-size:17px;font-weight:700;line-height:1.3}
  .sub{font-size:12.5px;color:var(--ink2);margin-top:2px}
  .tip{font-size:12px;color:var(--ink2);background:var(--brand-s);border-radius:10px;padding:9px 11px;margin-top:10px;line-height:1.5}
  .tip.warn{background:var(--amber-s);color:var(--amber)}
  .tip.err{background:var(--red-s);color:var(--red)}
  .tip.ok{background:var(--green-s);color:var(--green)}
  .pre-slots{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}
  .pre-slot{font-size:12px;padding:3px 9px;border-radius:999px;background:var(--bg);border:1px solid var(--line);color:var(--ink2)}
  .cd-pill{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:600;padding:3px 9px;border-radius:999px;background:var(--amber-s);color:var(--amber);margin-top:8px}
  label{display:block;font-size:13px;font-weight:600;margin:11px 0 5px;color:var(--ink2)}
  input[type=text]{width:100%;padding:11px 13px;border:1.5px solid var(--line);border-radius:11px;background:var(--bg);color:var(--ink);font-size:16px;outline:none}
  input[type=text]:focus{border-color:var(--brand)}
  .rem-row{display:flex;align-items:center;gap:7px;margin-top:10px;font-size:12.5px;color:var(--ink2);cursor:pointer;user-select:none}
  .rem-row input{width:16px;height:16px;accent-color:var(--brand)}
  .btn{width:100%;padding:12px;border-radius:11px;border:none;background:var(--brand);color:#fff;font-size:15px;font-weight:600;cursor:pointer;margin-top:13px;transition:transform .12s,opacity .15s}
  .btn:active{transform:scale(.98)}
  .btn:disabled{opacity:.55;cursor:not-allowed}
  .btn-soft{background:var(--brand-s);color:var(--brand)}
  .btn-sm{padding:8px 12px;font-size:13px;margin-top:8px}
  .pill{display:inline-flex;align-items:center;font-size:12px;font-weight:600;padding:3px 9px;border-radius:20px}
  .p-pending{background:var(--brand-s);color:var(--brand)}
  .p-approved{background:var(--green-s);color:var(--green)}
  .p-rejected{background:var(--red-s);color:var(--red)}
  .p-none{background:var(--line);color:var(--ink2)}
  .slot-card{border:1.5px dashed var(--line);border-radius:12px;padding:12px;margin-top:10px;background:var(--bg);transition:border-color .15s,background .15s}
  .slot-card.dragover{border-color:var(--brand);background:var(--brand-s)}
  .slot-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}
  .slot-file{font-size:12.5px;color:var(--ink2);margin-top:6px;padding:7px 9px;border-radius:8px;background:var(--card);border:1px solid var(--line);word-break:break-all}
  .thumb-prev{max-width:100%;max-height:140px;border-radius:8px;margin-top:8px;border:1px solid var(--line);display:block}
  .prog{height:6px;background:var(--line);border-radius:99px;overflow:hidden;margin-top:8px;display:none}
  .prog i{display:block;height:100%;width:0;background:var(--brand);transition:width .12s}
  .meta-row{font-size:12.5px;color:var(--ink2);display:flex;justify-content:space-between;gap:8px;margin-top:4px;flex-wrap:wrap}
  .receipt{background:linear-gradient(135deg,var(--green-s),var(--card));border:1.5px solid var(--green);border-radius:14px;padding:13px 14px;margin-top:12px}
  .receipt-h{display:flex;align-items:center;justify-content:space-between;color:var(--green);font-weight:700;font-size:14px;margin-bottom:6px}
  .receipt-row{font-size:12px;color:var(--ink2);display:flex;justify-content:space-between;align-items:flex-start;gap:10px;padding:4px 0;border-bottom:1px dashed var(--line)}
  .receipt-row span{white-space:nowrap;flex:none}
  .receipt-row:last-child{border-bottom:none}
  .receipt-row b{color:var(--ink);text-align:right;word-break:break-all}
  .hide{display:none!important}
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <div class="head">
      <div class="logo">📤</div>
      <div>
        <h1 id="actTitle">活动材料提交通道</h1>
        <div class="sub" id="actSub">提交后系统自动按规范命名归档，无需手动改文件名</div>
      </div>
    </div>
    <div id="preMetaBox" class="hide">
      <div id="preCountdown" class="cd-pill hide"></div>
      <div style="font-size:12px;color:var(--ink3);margin-top:8px">本次需要提交的材料清单：</div>
      <div id="preSlotsList" class="pre-slots"></div>
    </div>
    <div id="iosWxTip" class="tip warn hide">📱 检测到您正在使用苹果手机微信：如需上传微信聊天里的 Word / PDF，请点右上角「···」选择「在默认浏览器(Safari)中打开」，或先将文件存到手机「文件」后再选。</div>
    <div id="globalErr" class="tip err hide"></div>
  </div>

  <!-- Step 1: Verify Student Identity (SID + Name exact blind match) -->
  <div class="card" id="verifyCard">
    <div style="font-size:14.5px;font-weight:700;margin-bottom:4px">第一步：核验本人身份</div>
    <div style="font-size:12px;color:var(--ink3)">请输入您的学号与姓名，验证后可上传材料或查看审核结果（严格隐私隔离，仅展示本人记录）</div>
    <label for="inSid">学号 *</label>
    <input type="text" id="inSid" autocomplete="off" inputmode="numeric" placeholder="请输入完整学号">
    <label for="inName">姓名 *</label>
    <input type="text" id="inName" autocomplete="off" placeholder="请输入真实姓名">
    <label class="rem-row"><input type="checkbox" id="remStuChk" checked> 记住本机学号与姓名（下次打开免重复输入）</label>
    <button class="btn" id="verifyBtn" onclick="doVerify()">验证身份并进入提交</button>
  </div>

  <!-- Step 2: Upload & Review Status -->
  <div class="card hide" id="submitCard">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
      <div>
        <b id="stuLabel" style="font-size:15px"></b>
        <div id="stuSub" style="font-size:12px;color:var(--ink2)"></div>
      </div>
      <span id="statusPill" class="pill p-none">待提交</span>
    </div>
    <div id="reviewNoteBox" class="tip err hide"></div>
    <div id="receiptBox" class="receipt hide"></div>
    <div class="meta-row" style="margin-top:10px">
      <span id="limitHint">单文件上限：50 MB</span>
      <span id="dlHint"></span>
    </div>
    <div id="namingHint" class="tip" style="margin-top:8px"></div>
    <div id="slotsWrap"></div>
    <button class="btn btn-soft btn-sm" onclick="logoutStu()">切换其他同学身份</button>
  </div>
</div>

<script>
(function(){
  var CODE = ${JSON.stringify(safeCode)};
  var STORE_KEY = 'wb_stu_self_id_v1';
  var BLOCKED_EXTS = ['.exe','.bat','.cmd','.msi','.scr','.vbs','.js','.jse','.ps1','.sh','.command','.app','.dmg','.pkg','.dll','.so','.com','.pif','.hta','.jar','.php','.asp','.jsp'];
  var state = { sid:'', name:'', info:null, lastReceipt:null, previewMap:{} };
  var ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua) && /MicroMessenger/i.test(ua)) {
    document.getElementById('iosWxTip').classList.remove('hide');
  }
  try{
    var savedId = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if(savedId && savedId.sid) document.getElementById('inSid').value = savedId.sid;
    if(savedId && savedId.name) document.getElementById('inName').value = savedId.name;
  }catch(e){}

  function showErr(msg){
    var el = document.getElementById('globalErr');
    if(!msg){ el.classList.add('hide'); el.textContent=''; return; }
    el.textContent = msg; el.classList.remove('hide');
  }
  function fmtSize(b){
    b = Number(b || 0);
    if(b >= 1048576) return (b/1048576).toFixed(2) + ' MB';
    if(b >= 1024) return (b/1024).toFixed(1) + ' KB';
    return b + ' B';
  }
  function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function calcCountdown(dl){
    if(!dl) return '';
    var ts = Date.parse(dl.indexOf('T')>-1 ? dl : (dl + 'T23:59:59'));
    if(isNaN(ts)) return '';
    var diff = ts - Date.now();
    if(diff <= 0) return '已过截止时间';
    var hrs = Math.floor(diff / 3600000);
    var days = Math.floor(hrs / 24);
    if(days >= 1) return '⏳ 距截止还有 ' + days + ' 天 ' + (hrs % 24) + ' 小时';
    var mins = Math.max(1, Math.floor((diff % 3600000) / 60000));
    return '⏰ 距截止仅剩 ' + hrs + ' 小时 ' + mins + ' 分钟';
  }

  // Load basic public activity metadata (slots, deadline countdown & size limit - zero student data leaked!)
  fetch('/api/submit/' + encodeURIComponent(CODE) + '/meta').then(function(r){ return r.json(); }).then(function(res){
    if(!res || !res.ok){
      showErr((res && res.error) || '该收件通道未开启或已关闭');
      document.getElementById('verifyBtn').disabled = true;
      return;
    }
    document.getElementById('actTitle').textContent = res.title || '活动材料提交';
    document.getElementById('actSub').textContent = (res.deadline ? ('截止：' + res.deadline + ' · ') : '') + '单文件上限 ' + (res.maxFileSizeMB || 50) + ' MB · 自动规范命名';
    var preBox = document.getElementById('preMetaBox');
    var slots = (res.slots && res.slots.length) ? res.slots : ['材料'];
    document.getElementById('preSlotsList').innerHTML = slots.map(function(s, i){
      return '<span class="pre-slot">' + (i + 1) + '. ' + esc(s) + '</span>';
    }).join('');
    var cdTxt = calcCountdown(res.deadline);
    var cdEl = document.getElementById('preCountdown');
    if(cdTxt && !res.closed){ cdEl.textContent = cdTxt; cdEl.classList.remove('hide'); }
    preBox.classList.remove('hide');
    if(res.closed){
      showErr(res.closedReason || '本次材料收集已截止关闭');
      document.getElementById('verifyBtn').disabled = true;
    }
  }).catch(function(){ showErr('暂时无法连接办公室电脑，请确认已连校园网或联系辅导员'); });

  window.doVerify = function(){
    var sid = (document.getElementById('inSid').value || '').trim();
    var name = (document.getElementById('inName').value || '').trim();
    if(!sid || !name){ showErr('请完整填写学号和姓名'); return; }
    showErr('');
    var btn = document.getElementById('verifyBtn');
    btn.disabled = true; btn.textContent = '核验中…';
    fetch('/api/submit/' + encodeURIComponent(CODE) + '/verify', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ sid: sid, name: name })
    }).then(function(r){ return r.json(); }).then(function(res){
      btn.disabled = false; btn.textContent = '验证身份并进入提交';
      if(!res || !res.ok){ showErr((res && res.error) || '身份核验失败'); return; }
      try{
        if(document.getElementById('remStuChk').checked) localStorage.setItem(STORE_KEY, JSON.stringify({ sid: sid, name: name }));
        else localStorage.removeItem(STORE_KEY);
      }catch(e){}
      state.sid = sid; state.name = name; state.info = res; state.lastReceipt = null;
      renderSubmitPanel();
    }).catch(function(){
      btn.disabled = false; btn.textContent = '验证身份并进入提交';
      showErr('网络请求失败，请稍后重试');
    });
  };

  window.logoutStu = function(){
    state.info = null; state.lastReceipt = null;
    document.getElementById('submitCard').classList.add('hide');
    document.getElementById('verifyCard').classList.remove('hide');
    showErr('');
  };

  function renderReceipt(){
    var box = document.getElementById('receiptBox');
    if(!state.lastReceipt){ box.classList.add('hide'); box.innerHTML = ''; return; }
    var rc = state.lastReceipt;
    var info = state.info || {};
    var slots = (info.slots && info.slots.length) ? info.slots : ['材料'];
    var files = info.files || [];
    var doneSlots = slots.filter(function(sl){ return files.some(function(f){ return !f.archivedOld && f.slot === sl; }); }).length;
    box.innerHTML =
      '<div class="receipt-h"><span>✅ 电子提交回执（可截图留证）</span><span>' + doneSlots + ' / ' + slots.length + ' 项齐备</span></div>' +
      '<div class="receipt-row"><span>提交人</span><b>' + esc((info.student && info.student.n) || state.name) + '（' + esc((info.student && info.student.sid) || state.sid) + '）</b></div>' +
      '<div class="receipt-row"><span>规范文件名</span><b>' + esc(rc.storedName) + '</b></div>' +
      '<div class="receipt-row"><span>提交时间</span><b>' + esc(rc.uploadedAt) + '</b></div>' +
      '<div class="receipt-row"><span>电子凭证码</span><b>' + esc(rc.receiptCode) + (rc.duplicate ? '（重复件已去重）' : '') + '</b></div>';
    box.classList.remove('hide');
  }

  function renderSubmitPanel(){
    var info = state.info;
    document.getElementById('verifyCard').classList.add('hide');
    document.getElementById('submitCard').classList.remove('hide');
    document.getElementById('actTitle').textContent = info.title || '活动材料提交';
    document.getElementById('stuLabel').textContent = info.student.n + '（' + (info.student.cls || '') + '）';
    document.getElementById('stuSub').textContent = '学号：' + info.student.sid;
    document.getElementById('limitHint').textContent = '单文件上限：' + (info.maxFileSizeMB || 50) + ' MB';
    document.getElementById('dlHint').textContent = info.deadline ? ('截止：' + info.deadline) : '';
    document.getElementById('namingHint').innerHTML = '✨ <b>自动命名已开启：</b>您无需手动改文件名，上传后系统自动规范命名为如 <code>' + esc(info.namingExample || '') + '</code>';

    var stMap = {
      not_submitted: ['待提交', 'p-none'],
      pending: ['已提交 · 待老师审核', 'p-pending'],
      approved: ['✅ 审核已通过', 'p-approved'],
      rejected: ['🔁 需修改重交', 'p-rejected']
    };
    var st = stMap[info.reviewStatus || 'not_submitted'] || stMap.not_submitted;
    var pill = document.getElementById('statusPill');
    pill.textContent = st[0]; pill.className = 'pill ' + st[1];

    var noteBox = document.getElementById('reviewNoteBox');
    if(info.reviewStatus === 'rejected' && info.reviewNote){
      noteBox.className = 'tip err';
      noteBox.innerHTML = '<b>老师退回修改意见：</b>' + esc(info.reviewNote) + '<br>请在下方重新选择修改后的文件上传即可。';
      noteBox.classList.remove('hide');
    } else if(info.reviewStatus === 'approved'){
      noteBox.className = 'tip ok';
      noteBox.innerHTML = '🎉 您的材料已通过辅导员审核！' + (info.reviewNote ? (' 备注：' + esc(info.reviewNote)) : '');
      noteBox.classList.remove('hide');
    } else {
      noteBox.className = 'tip err hide';
    }
    renderReceipt();

    var slots = info.slots && info.slots.length ? info.slots : ['材料'];
    var files = info.files || [];
    var html = slots.map(function(slot, idx){
      var sFiles = files.filter(function(f){ return !f.archivedOld && f.slot === slot; });
      var doneTag = sFiles.length ? '<span class="pill p-approved">已交 ' + sFiles.length + ' 份</span>' : '<span class="pill p-none">未交</span>';
      var prevUrl = state.previewMap[idx] || '';
      return '<div class="slot-card" id="slotCard_' + idx + '" ondragover="onSlotDrag(event,' + idx + ',true)" ondragleave="onSlotDrag(event,' + idx + ',false)" ondrop="onSlotDrop(event,' + idx + ',' + esc(JSON.stringify(slot)) + ')">' +
        '<div class="slot-top"><b>📎 材料项：' + esc(slot) + '</b>' + doneTag + '</div>' +
        '<input type="file" id="fileIn_' + idx + '" style="display:none" onchange="uploadSlotFile(' + idx + ',' + esc(JSON.stringify(slot)) + ')">' +
        '<button class="btn btn-sm" id="upBtn_' + idx + '" ' + (info.closed ? 'disabled' : '') + ' onclick="document.getElementById(\\'fileIn_' + idx + '\\').click()">' + (sFiles.length ? '重新上传 / 替换「' + esc(slot) + '」' : '点击选文件或拖入「' + esc(slot) + '」') + '</button>' +
        (prevUrl ? '<img class="thumb-prev" src="' + prevUrl + '" alt="上传预览">' : '') +
        '<div class="prog" id="prog_' + idx + '"><i id="progBar_' + idx + '"></i></div>' +
        '<div id="slotMsg_' + idx + '" style="font-size:12px;margin-top:5px"></div>' +
        sFiles.map(function(f){
          var rcShort = f.sha256 ? String(f.sha256).slice(0, 8).toUpperCase() : '';
          return '<div class="slot-file">✅ <b>' + esc(f.storedName || f.origName) + '</b><br><span style="font-size:11px;color:var(--ink3)">原名：' + esc(f.origName) + ' · ' + fmtSize(f.size) + (rcShort ? (' · 回执 #' + rcShort) : '') + ' · ' + esc(String(f.uploadedAt||'').replace('T',' ').slice(0,16)) + '</span></div>';
        }).join('') +
      '</div>';
    }).join('');
    document.getElementById('slotsWrap').innerHTML = html;
  }

  window.onSlotDrag = function(e, idx, over){
    e.preventDefault();
    var c = document.getElementById('slotCard_' + idx);
    if(c) c.classList.toggle('dragover', !!over);
  };
  window.onSlotDrop = function(e, idx, slot){
    e.preventDefault();
    onSlotDrag(e, idx, false);
    if(state.info && state.info.closed) return;
    var files = e.dataTransfer && e.dataTransfer.files;
    if(files && files[0]) uploadFileObject(idx, slot, files[0]);
  };

  window.uploadSlotFile = function(idx, slot){
    var inp = document.getElementById('fileIn_' + idx);
    var file = inp && inp.files && inp.files[0];
    if(!file) return;
    uploadFileObject(idx, slot, file, inp);
  };

  function uploadFileObject(idx, slot, file, inp){
    var dot = file.name.lastIndexOf('.');
    var ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : '';
    if(BLOCKED_EXTS.indexOf(ext) !== -1){
      showErr('安全限制：不支持上传可执行程序或脚本类型文件（' + ext + '）');
      if(inp) inp.value = '';
      return;
    }
    var maxMB = (state.info && state.info.maxFileSizeMB) || 50;
    if(file.size > maxMB * 1024 * 1024){
      showErr('文件过大：当前 ' + fmtSize(file.size) + '，不能超过 ' + maxMB + ' MB');
      if(inp) inp.value = '';
      return;
    }
    if(new RegExp('^image/', 'i').test(file.type || '') && file.size <= 10 * 1024 * 1024){
      try{
        if(state.previewMap[idx]) URL.revokeObjectURL(state.previewMap[idx]);
        state.previewMap[idx] = URL.createObjectURL(file);
      }catch(e){}
    }
    showErr('');
    var btn = document.getElementById('upBtn_' + idx);
    var prog = document.getElementById('prog_' + idx);
    var bar = document.getElementById('progBar_' + idx);
    var msg = document.getElementById('slotMsg_' + idx);
    btn.disabled = true; btn.textContent = '上传中 0%…';
    prog.style.display = 'block'; bar.style.width = '0%';
    msg.textContent = '';

    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/submit/' + encodeURIComponent(CODE) + '/upload', true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-Student-Sid', encodeURIComponent(state.sid));
    xhr.setRequestHeader('X-Student-Name', encodeURIComponent(state.name));
    xhr.setRequestHeader('X-Submit-Slot', encodeURIComponent(slot));
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.upload.onprogress = function(ev){
      if(ev.lengthComputable){
        var pct = Math.min(99, Math.round(ev.loaded / ev.total * 100));
        bar.style.width = pct + '%';
        btn.textContent = '上传中 ' + pct + '%…';
      }
    };
    xhr.onload = function(){
      if(inp) inp.value = '';
      prog.style.display = 'none';
      btn.disabled = false;
      var res = null;
      try{ res = JSON.parse(xhr.responseText || '{}'); }catch(e){}
      if(xhr.status >= 200 && xhr.status < 300 && res && res.ok){
        state.info = res.info || state.info;
        state.lastReceipt = {
          storedName: res.storedName || '',
          receiptCode: res.receiptCode || 'OK',
          uploadedAt: (res.uploadedAt || new Date().toISOString()).replace('T', ' ').slice(0, 19),
          duplicate: !!res.duplicate
        };
        renderSubmitPanel();
        var m2 = document.getElementById('slotMsg_' + idx);
        if(m2){
          m2.style.color = 'var(--green)';
          m2.textContent = res.duplicate ? '✓ 与之前上传内容完全一致，已自动去重保留' : ('✓ 上传成功！已自动规范命名为：' + (res.storedName || ''));
        }
      } else {
        btn.textContent = '重试上传「' + slot + '」';
        showErr((res && res.error) || ('上传失败（HTTP ' + xhr.status + '）'));
      }
    };
    xhr.onerror = function(){
      if(inp) inp.value = ''; prog.style.display = 'none'; btn.disabled = false;
      btn.textContent = '重试上传「' + slot + '」';
      showErr('网络中断，请稍后重试');
    };
    xhr.send(file);
  }
})();
</script>
</body>
</html>`;
}

function createRemoteController(opts) {
  const {
    htmlPath,
    getDataDir,
    getAttachDir,
    readData,
    writeData,
    mutateDataAtomically: externalMutate,
    fetchWeatherCached,
    runDualParse,
    runMergeUpdate,
    onRemoteMutated,
    onStudentSubmitted
  } = opts;

  // Fallback serialized write queue if host didn't pass mutateDataAtomically (e.g. unit tests)
  let fallbackQueue = Promise.resolve();
  const runAtomicMutation = (mutatorFn) => {
    if (typeof externalMutate === 'function') return externalMutate(mutatorFn);
    const job = fallbackQueue.then(async () => {
      const disk = readData() || { students: [], activities: [], tasks: [] };
      const result = await mutatorFn(disk);
      if (result && result.abort === true) return { ok: false, aborted: true, result, data: disk, rev: Number(disk._rev || 0) };
      const toWrite = (result && result.replaceData) ? result.replaceData : disk;
      toWrite._rev = (Number(toWrite._rev || 0)) + 1;
      const ok = writeData(toWrite);
      return { ok, data: toWrite, rev: toWrite._rev, result };
    });
    fallbackQueue = job.catch(() => {});
    return job;
  };

  // Fine-grained student brute-force limiter: (IP, sid) -> 5 fails locks that sid for 5 min; loose IP cap 60/5min so dorm NAT never blocks everyone
  const submitSidFailMap = new Map();
  const submitIpFailMap = new Map();
  // Short-lived 30s attachment tickets (IP-bound, Range-friendly for iOS Safari)
  const attachTickets = new Map(); // ticket -> { rel, name, ip, expiresAt }
  // Live SSE connected mobile clients
  const sseClients = new Set();

  let server = null;
  let port = 0;
  let tunnelProc = null;
  let manualTunnelStop = false;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let sseHeartbeatTimer = null;
  let tunnelState = {
    status: 'stopped', // stopped | starting | running | error | downloading
    publicUrl: '',
    mode: 'quick', // quick | named
    error: '',
    startedAt: ''
  };

  function broadcastSse(payload) {
    if (!sseClients.size) return;
    const msg = 'event: update\ndata: ' + JSON.stringify(Object.assign({ ts: Date.now() }, payload || {})) + '\n\n';
    for (const res of Array.from(sseClients)) {
      try { res.write(msg); } catch (e) { sseClients.delete(res); }
    }
  }

  // Active remote sessions: token -> { createdAt, lastSeen, ua, ip }
  const sessions = new Map();
  // Quick QR login codes: code -> { createdAt }
  let qrCodeSecret = crypto.randomBytes(12).toString('hex');
  // Brute-force guard: ip -> { count, lockedUntil }
  const failMap = new Map();

  function configPath() {
    return path.join(getDataDir(), 'remote-config.json');
  }

  function binDir() {
    return path.join(getDataDir(), 'bin');
  }

  function readRemoteConfig() {
    const fallback = {
      passcode: randomPasscode(6),
      allowWrite: true,
      allowIdCardRemote: false,
      autoStartTunnel: false,
      tunnelMode: 'quick',
      tunnelToken: '',
      customPublicUrl: '',
      customDomesticUrl: ''
    };
    try {
      const p = configPath();
      if (!fs.existsSync(p)) {
        fs.mkdirSync(getDataDir(), { recursive: true });
        fs.writeFileSync(p, JSON.stringify(fallback, null, 2), 'utf8');
        return fallback;
      }
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      const merged = Object.assign({}, fallback, raw || {});
      if (!merged.passcode || String(merged.passcode).trim().length < 4) {
        merged.passcode = randomPasscode(6);
      }
      return merged;
    } catch (e) {
      return fallback;
    }
  }

  function writeRemoteConfig(patch) {
    const prev = readRemoteConfig();
    const next = Object.assign({}, prev, patch || {});
    next.passcode = String(next.passcode || '').trim();
    if (next.passcode.length < 4) next.passcode = prev.passcode || randomPasscode(6);
    next.allowWrite = !!next.allowWrite;
    next.allowIdCardRemote = !!next.allowIdCardRemote;
    next.autoStartTunnel = !!next.autoStartTunnel;
    next.tunnelMode = next.tunnelMode === 'named' ? 'named' : 'quick';
    next.tunnelToken = String(next.tunnelToken || '').trim();
    next.customPublicUrl = String(next.customPublicUrl || '').trim().replace(/\/+$/, '');
    next.customDomesticUrl = String(next.customDomesticUrl || '').trim().replace(/\/+$/, '');
    fs.mkdirSync(getDataDir(), { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify(next, null, 2), 'utf8');
    return next;
  }

  function clientIp(req) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
    return (req.socket && req.socket.remoteAddress) || 'unknown';
  }

  function issueSession(req) {
    const token = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    sessions.set(token, {
      createdAt: now,
      lastSeen: now,
      ip: clientIp(req),
      ua: String(req.headers['user-agent'] || '').slice(0, 80)
    });
    // Prune stale sessions
    for (const [k, v] of sessions.entries()) {
      if (now - v.lastSeen > SESSION_TTL_MS) sessions.delete(k);
    }
    return token;
  }

  function verifyRequest(req, urlObj) {
    const authHeader = String(req.headers['authorization'] || '');
    let token = '';
    if (authHeader.startsWith('Bearer ')) token = authHeader.slice(7).trim();
    if (!token && urlObj) token = urlObj.searchParams.get('token') || '';
    if (token && sessions.has(token)) {
      const sess = sessions.get(token);
      if (Date.now() - sess.lastSeen <= SESSION_TTL_MS) {
        sess.lastSeen = Date.now();
        return { ok: true, token };
      }
      sessions.delete(token);
    }
    // Backward-compatible direct pin check for quick QR or legacy links
    const pinParam = urlObj ? (urlObj.searchParams.get('pin') || '') : '';
    const cfg = readRemoteConfig();
    if (pinParam && pinParam === cfg.passcode) {
      const newTok = issueSession(req);
      return { ok: true, token: newTok };
    }
    return { ok: false };
  }

  function revokeAllSessions(rotateQr) {
    sessions.clear();
    if (rotateQr) qrCodeSecret = crypto.randomBytes(12).toString('hex');
  }

  function sanitizeStateForRemote(rawData, cfg) {
    const copy = JSON.parse(JSON.stringify(rawData || {}));
    if (!cfg.allowIdCardRemote && Array.isArray(copy.students)) {
      copy.students = copy.students.map(s => {
        if (!s || !s.idCard) return s;
        const raw = String(s.idCard);
        const masked = raw.length >= 8 ? raw.slice(0, 4) + '**********' + raw.slice(-4) : '已受保护';
        return Object.assign({}, s, { idCard: masked, idCardProtected: true });
      });
    }
    return copy;
  }

  async function applyRemoteAction(action, payload) {
    let note = '手机端已同步修改';
    let actionErr = null;
    const mut = await runAtomicMutation(async (data) => {
      if (!data || typeof data !== 'object') {
        actionErr = new Error('电脑端尚未初始化工作台数据');
        return { abort: true };
      }
      try {
        const today = new Date();
        const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        const makeId = (p) => `${p}_m_${Date.now().toString(36)}_${crypto.randomInt(100, 999)}`;

        if (action === 'toggle_act_check') {
          const act = (data.activities || []).find(a => a.id === payload.actId);
          if (!act) throw new Error('未找到该活动');
          const ck = (act.checklist || []).find(c => c.id === payload.ckId);
          if (!ck) throw new Error('未找到该步骤');
          ck.done = !ck.done;
          note = `手机端${ck.done ? '完成' : '恢复'}了活动步骤「${ck.t.slice(0, 18)}」`;
        } else if (action === 'add_act_check') {
          const act = (data.activities || []).find(a => a.id === payload.actId);
          const t = String(payload.t || '').trim();
          if (!act || !t) throw new Error('参数不完整');
          act.checklist = act.checklist || [];
          act.checklist.push({ id: makeId('ck'), t, done: false, due: payload.due || act.deadline || todayIso });
          note = `手机端为「${act.title.slice(0, 14)}」新增步骤`;
        } else if (action === 'toggle_archive_act') {
          const act = (data.activities || []).find(a => a.id === payload.actId);
          if (!act) throw new Error('未找到该活动');
          act.archived = !act.archived;
          note = `手机端${act.archived ? '归档' : '恢复'}了活动「${act.title.slice(0, 16)}」`;
        } else if (action === 'toggle_task') {
          const t = (data.tasks || []).find(x => x.id === payload.id);
          if (!t) throw new Error('未找到该任务');
          t.status = t.status === 'done' ? 'todo' : 'done';
          note = `手机端${t.status === 'done' ? '完成' : '恢复'}任务「${t.t.slice(0, 16)}」`;
        } else if (action === 'add_task') {
          const t = String(payload.t || '').trim();
          if (!t) throw new Error('任务内容不能为空');
          data.tasks = data.tasks || [];
          data.tasks.unshift({
            id: makeId('t'),
            t,
            date: payload.date || todayIso,
            status: 'todo',
            cat: payload.cat || '带班事务',
            prio: payload.prio === '高' ? '高' : '中'
          });
          note = `手机端新增任务「${t.slice(0, 16)}」`;
        } else if (action === 'add_daily') {
          const t = String(payload.t || '').trim();
          if (!t) throw new Error('内容不能为空');
          data.dailyManual = data.dailyManual || [];
          data.dailyManual.push({ id: makeId('dm'), t, date: todayIso, done: false });
          note = `手机端记入今日临时项「${t.slice(0, 16)}」`;
        } else if (action === 'toggle_manual') {
          const m = (data.dailyManual || []).find(x => x.id === payload.id);
          if (!m) throw new Error('未找到事项');
          m.done = !m.done;
          note = '手机端更新了今日临时项';
        } else if (action === 'toggle_plan') {
          const p = (data.plans || []).find(x => x.id === payload.id);
          if (!p) throw new Error('未找到跟进计划');
          p.done = !p.done;
          note = `手机端${p.done ? '完成' : '恢复'}学生跟进`;
        } else if (action === 'add_plan') {
          const c = String(payload.c || '').trim();
          const t = String(payload.t || '').trim();
          if (!c || !t) throw new Error('请填写学生姓名和事项');
          const st = (data.students || []).find(s => s.n === c);
          data.plans = data.plans || [];
          data.plans.unshift({ id: makeId('p'), c, cls: st ? st.cls : (payload.cls || ''), t, date: payload.date || todayIso, done: false });
          note = `手机端新增学生跟进：${c}`;
        } else if (action === 'add_talk') {
          const stu = String(payload.stu || '').trim();
          const summary = String(payload.summary || '').trim();
          if (!stu || !summary) throw new Error('请填写学生姓名和谈心情况');
          const st = (data.students || []).find(s => s.n === stu);
          data.talks = data.talks || [];
          data.talks.unshift({
            id: makeId('tk'),
            stu,
            cls: st ? st.cls : (payload.cls || ''),
            date: payload.date || todayIso,
            place: payload.place || '手机随手记',
            type: payload.type || '日常谈心',
            risk: ['高', '中', '低'].includes(payload.risk) ? payload.risk : '低',
            summary,
            action: String(payload.action || '').trim(),
            nextDate: payload.nextDate || ''
          });
          if (payload.nextDate) {
            data.plans = data.plans || [];
            data.plans.unshift({
              id: makeId('p'),
              c: stu,
              cls: st ? st.cls : '',
              t: `谈心回访（${payload.type || '日常谈心'}）`,
              date: payload.nextDate,
              done: false
            });
          }
          note = `手机端录入谈心记录：${stu}`;
        } else if (action === 'advance_union_stage') {
          const stages = ['策划初稿', '老师初审', '学院审批', '筹备开展', '报销归档'];
          const ev = (data.unionEvents || []).find(x => x.id === payload.id);
          if (!ev) throw new Error('未找到学生会活动');
          const idx = stages.indexOf(ev.stage);
          if (idx >= 0 && idx < stages.length - 1) ev.stage = stages[idx + 1];
          note = `手机端将「${ev.title.slice(0, 14)}」推进至 ${ev.stage}`;
        } else if (action === 'create_activity_from_parsed') {
          const p = payload.parsed || {};
          const title = String(p.title || '').trim();
          if (!title) throw new Error('活动名称不能为空');
          data.activities = data.activities || [];
          const newAct = {
            id: makeId('act'),
            title,
            category: p.category || '带班专项',
            dept: p.dept || '',
            audience: p.audience || '全体本科生',
            deadline: p.deadline || todayIso,
            eventDate: p.eventDate || p.deadline || todayIso,
            location: p.location || '',
            owner: p.owner || '',
            contact: p.contact || '',
            budget: Number(p.budget || 0),
            summary: p.summary || '',
            timeline: Array.isArray(p.timeline) ? p.timeline : [],
            checklist: Array.isArray(p.checklist) ? p.checklist.map((c, i) => ({
              id: makeId('ck' + i),
              t: String(c.t || c),
              done: false,
              due: c.due || p.deadline || todayIso
            })) : [],
            groupNotice: p.groupNotice || '',
            rawText: p.rawText || '',
            attachments: [],
            attachment: null,
            updatesLog: [],
            checkScope: '全部',
            checkRaw: '',
            engine: p.engine || 'local',
            archived: false,
            createdAt: todayIso
          };
          data.activities.unshift(newAct);
          note = `手机端新建活动板块「${title.slice(0, 16)}」`;
        } else if (action === 'apply_activity_update') {
          const act = (data.activities || []).find(a => a.id === payload.actId);
          if (!act) throw new Error('未找到活动');
          const res = payload.merged || {};
          if (res.updates) {
            if (res.updates.deadline) act.deadline = res.updates.deadline;
            if (res.updates.eventDate) act.eventDate = res.updates.eventDate;
            if (res.updates.location) act.location = res.updates.location;
            if (res.updates.owner) act.owner = res.updates.owner;
            if (res.updates.contact) act.contact = res.updates.contact;
            if (res.updates.summaryAppend) act.summary = (act.summary ? act.summary + '；' : '') + res.updates.summaryAppend;
          }
          if (Array.isArray(res.addTimeline) && res.addTimeline.length) {
            act.timeline = (act.timeline || []).concat(res.addTimeline);
          }
          if (Array.isArray(res.addChecklist) && res.addChecklist.length) {
            act.checklist = (act.checklist || []).concat(res.addChecklist);
          }
          if (res.updatedGroupNotice) act.groupNotice = res.updatedGroupNotice;
          act.updatesLog = act.updatesLog || [];
          act.updatesLog.unshift({
            date: todayIso,
            summary: res.changeSummary || '手机端追加补充通知',
            text: String(res.cleanText || '').slice(0, 600)
          });
          if (res.cleanText) {
            act.rawText = (act.rawText ? act.rawText + '\n\n--- 补充通知 (' + todayIso + ') ---\n' : '') + res.cleanText;
          }
          note = `手机端为「${act.title.slice(0, 14)}」追加了补充通知`;
        } else if (action === 'mark_leave_returned') {
          const lv = (data.leaves || []).find(x => x.id === payload.id);
          if (!lv) throw new Error('未找到该请假记录');
          lv.returned = !lv.returned;
          lv.returnedAt = lv.returned ? todayIso : '';
          note = `手机端${lv.returned ? '已为' + lv.stu + '销假' : '恢复' + lv.stu + '未销假状态'}`;
        } else if (action === 'create_leave') {
          const stu = String(payload.stu || '').trim();
          if (!stu) throw new Error('请填写学生姓名');
          const st = (data.students || []).find(s => s.n === stu);
          data.leaves = data.leaves || [];
          data.leaves.unshift({
            id: makeId('lv'),
            stu,
            cls: st ? st.cls : (payload.cls || ''),
            reasonType: payload.reasonType || '事假',
            leaveDate: payload.leaveDate || todayIso,
            returnDate: payload.returnDate || todayIso,
            returnTime: payload.returnTime || '21:00',
            destination: String(payload.destination || '').trim(),
            parentInformed: !!payload.parentInformed,
            note: String(payload.note || '').trim(),
            returned: false,
            returnedAt: ''
          });
          note = `手机端登记请假：${stu}`;
        } else if (action === 'create_reminder') {
          const title = String(payload.title || '').trim();
          if (!title) throw new Error('请填写提醒内容');
          data.reminders = data.reminders || [];
          data.reminders.unshift({
            id: makeId('rm'),
            title,
            date: payload.date || todayIso,
            time: payload.time || '09:00',
            repeat: payload.repeat || 'once',
            weekDays: Array.isArray(payload.weekDays) ? payload.weekDays : [1],
            monthDay: Number(payload.monthDay || 1),
            leadMinutes: Number(payload.leadMinutes || 0),
            urgent: !!payload.urgent,
            note: String(payload.note || '').trim(),
            enabled: true,
            done: false
          });
          note = `手机端新增提醒「${title.slice(0, 14)}」`;
        } else {
          throw new Error('不支持的远程操作：' + action);
        }
        return { ok: true };
      } catch (e) {
        actionErr = e;
        return { abort: true };
      }
    });

    if (actionErr) throw actionErr;
    if (!mut.ok) throw new Error('办公室电脑写入数据失败');
    broadcastSse({ rev: mut.rev, note, source: 'mobile' });
    if (typeof onRemoteMutated === 'function') {
      try { onRemoteMutated(note); } catch (e) {}
    }
    return { ok: true, note, rev: mut.rev, state: sanitizeStateForRemote(mut.data, readRemoteConfig()) };
  }

  function startServer() {
    return new Promise((resolve) => {
      if (server) { resolve(port); return; }
      const srv = http.createServer(async (req, res) => {
        let u;
        try { u = new URL(req.url, 'http://localhost'); } catch (e) { res.writeHead(400); res.end(); return; }

        const jsonOut = (code, obj) => {
          res.writeHead(code, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
          });
          res.end(JSON.stringify(obj));
        };

        // 1. Entry HTML (always serves workbench.html)
        if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html')) {
          fs.readFile(htmlPath, 'utf8', (err, html) => {
            if (err) { res.writeHead(500); res.end('load error'); return; }
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(html);
          });
          return;
        }

        // 1b. Static frontend modules (/modules/*.js, /modules/*.css) with strict traversal guard
        if (req.method === 'GET' && u.pathname.startsWith('/modules/')) {
          const rel = u.pathname.slice('/modules/'.length);
          if (!/^[a-zA-Z0-9._-]+\.(js|css)$/.test(rel) || rel.includes('..')) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('forbidden');
            return;
          }
          const modPath = path.join(path.dirname(htmlPath), 'modules', rel);
          fs.readFile(modPath, (err, buf) => {
            if (err) { res.writeHead(404); res.end('not found'); return; }
            const ct = rel.endsWith('.css') ? 'text/css; charset=utf-8' : 'application/javascript; charset=utf-8';
            res.writeHead(200, { 'Content-Type': ct, 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' });
            res.end(buf);
          });
          return;
        }

        // 1c. Mobile PWA Manifest, Icon & Shell-Only Service Worker (STRICT: never caches /api/* business/PII data!)
        if (req.method === 'GET' && u.pathname === '/manifest.json') {
          res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
          res.end(JSON.stringify({
            name: '辅导员工作台',
            short_name: '辅导员工作台',
            description: '高校本科生辅导员暨学院学生会专属工作台（手机远程访问）',
            start_url: '/?mobile=1',
            scope: '/',
            display: 'standalone',
            background_color: '#f3f5f9',
            theme_color: '#3370ff',
            icons: [
              { src: '/icon.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
            ]
          }, null, 2));
          return;
        }
        if (req.method === 'GET' && u.pathname === '/icon.png') {
          const icPath = path.join(path.dirname(htmlPath), 'icon.png');
          fs.readFile(icPath, (err, buf) => {
            if (err) { res.writeHead(404); res.end('not found'); return; }
            res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
            res.end(buf);
          });
          return;
        }
        if (req.method === 'GET' && u.pathname === '/sw.js') {
          const swBody = [
            "const SHELL_CACHE = 'counselor-wb-shell-v105';",
            "const SHELL_ASSETS = ['/manifest.json', '/icon.png', '/modules/v110-theme-ux.css', '/modules/v110-core.js', '/modules/v110-roster.js', '/modules/v120-ux.css', '/modules/v120-studio.js', '/modules/v103-ux-motion.css', '/modules/v103-core.js', '/modules/v104-news.css', '/modules/v104-news.js', '/modules/v105-ops.css', '/modules/v105-activity-ops.js', '/modules/v105-campus-ops.js'];",
            "self.addEventListener('install', (e) => {",
            "  e.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL_ASSETS)).catch(() => {}).then(() => self.skipWaiting()));",
            "});",
            "self.addEventListener('activate', (e) => {",
            "  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));",
            "});",
            "self.addEventListener('fetch', (e) => {",
            "  const url = new URL(e.request.url);",
            "  // PRIVACY GUARD: Never intercept or cache API responses, auth, attachments, or student/judge portals",
            "  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/submit/') || url.pathname.startsWith('/enroll/') || url.pathname.startsWith('/checkin/') || url.pathname.startsWith('/judge/') || url.pathname.startsWith('/survey/') || url.pathname.startsWith('/ack/')) return;",
            "  if (SHELL_ASSETS.includes(url.pathname)) {",
            "    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((resp) => {",
            "      if (resp && resp.ok) { const clone = resp.clone(); caches.open(SHELL_CACHE).then((c) => c.put(e.request, clone)); }",
            "      return resp;",
            "    })));",
            "  }",
            "});"
          ].join('\n');
          res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
          res.end(swBody);
          return;
        }

        // 1c-v105. Isolated Student & Judge Portals (/enroll, /checkin, /judge, /survey, /ack)
        const portalHtmlHeaders = {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        };
        const matchStudentInRoster = (data, sidIn, nameIn) => {
          const sid = String(sidIn || '').trim();
          const name = String(nameIn || '').trim();
          if (!sid || !name) return { ok: false, error: '请填写完整学号与姓名' };
          const list = Array.isArray(data && data.students) ? data.students : [];
          if (!list.length) return { ok: true, student: { sid, n: name, cls: '', grade: '' } };
          const hit = list.find(s => s && String(s.sid || '').trim() === sid && String(s.n || '').trim() === name);
          if (!hit) return { ok: false, error: '花名册中未核对到该「学号 + 姓名」，请检查拼写是否与教务一致' };
          return { ok: true, student: hit };
        };

        // Portal Pages (GET)
        const pEnrollM = u.pathname.match(/^\/enroll\/([a-zA-Z0-9_-]{4,40})\/?$/);
        if (req.method === 'GET' && pEnrollM) { res.writeHead(200, portalHtmlHeaders); res.end(portalPages.buildEnrollPageHtml(pEnrollM[1])); return; }
        const pCheckinM = u.pathname.match(/^\/checkin\/([a-zA-Z0-9_-]{4,40})\/?$/);
        if (req.method === 'GET' && pCheckinM) { res.writeHead(200, portalHtmlHeaders); res.end(portalPages.buildCheckinPageHtml(pCheckinM[1], u.searchParams.get('t') || '')); return; }
        const pJudgeM = u.pathname.match(/^\/judge\/([a-zA-Z0-9_-]{4,40})\/?$/);
        if (req.method === 'GET' && pJudgeM) { res.writeHead(200, portalHtmlHeaders); res.end(portalPages.buildJudgePageHtml(pJudgeM[1])); return; }
        const pSurveyM = u.pathname.match(/^\/survey\/([a-zA-Z0-9_-]{4,40})\/?$/);
        if (req.method === 'GET' && pSurveyM) { res.writeHead(200, portalHtmlHeaders); res.end(portalPages.buildSurveyPageHtml(pSurveyM[1])); return; }
        const pAckM = u.pathname.match(/^\/ack\/([a-zA-Z0-9_-]{4,40})\/?$/);
        if (req.method === 'GET' && pAckM) { res.writeHead(200, portalHtmlHeaders); res.end(portalPages.buildNoticeAckPageHtml(pAckM[1])); return; }

        // Portal API: Enroll
        const apiEnrollM = u.pathname.match(/^\/api\/enroll\/([a-zA-Z0-9_-]{4,40})\/(meta|submit|cancel)$/);
        if (apiEnrollM) {
          const [, code, op] = apiEnrollM;
          const data = readData() || {};
          const act = (data.activities || []).find(a => a && a.ops && a.ops.enroll && a.ops.enroll.code === code);
          if (!act) { jsonOut(404, { ok: false, error: '报名链接无效或未开启' }); return; }
          const en = act.ops.enroll;
          if (req.method === 'GET' && op === 'meta') {
            jsonOut(200, {
              ok: true,
              title: act.title,
              eventDate: act.eventDate || '',
              closed: !en.enabled || !!act.archived,
              closedReason: act.archived ? '活动已归档结项' : '辅导员已关闭本次在线报名',
              capacity: Number(en.capacity || 0),
              allowWaitlist: en.allowWaitlist !== false,
              allowCancel: en.allowCancel !== false,
              customFields: Array.isArray(en.customFields) ? en.customFields : [],
              confirmedCount: (en.entries || []).filter(e => e.status === 'confirmed').length,
              waitlistCount: (en.entries || []).filter(e => e.status === 'waitlist').length
            });
            return;
          }
          if (req.method === 'POST' && (op === 'submit' || op === 'cancel')) {
            const body = await readJsonBody(req, 64 * 1024);
            const mRes = await runAtomicMutation(async (disk) => {
              const target = (disk.activities || []).find(a => a && a.ops && a.ops.enroll && a.ops.enroll.code === code);
              if (!target || !target.ops.enroll.enabled || target.archived) return { abort: true, error: '报名通道已关闭' };
              const chk = matchStudentInRoster(disk, body.sid, body.name);
              if (!chk.ok) return { abort: true, error: chk.error };
              const opRes = op === 'submit'
                ? activityOpsEngine.submitActivityEnrollment(target, chk.student, body.answers || {})
                : activityOpsEngine.cancelActivityEnrollment(target, chk.student.sid);
              if (!opRes.ok) return { abort: true, error: opRes.error };
              return opRes;
            });
            if (mRes.aborted) { jsonOut(400, { ok: false, error: mRes.result.error }); return; }
            broadcastSse('state_updated', { note: op === 'submit' ? '收到新活动报名' : '有学生取消报名', actId: act.id });
            if (typeof onStudentSubmitted === 'function') onStudentSubmitted({ note: op === 'submit' ? `活动「${act.title}」收到新报名` : `活动「${act.title}」有人取消报名`, actId: act.id });
            jsonOut(200, mRes.result);
            return;
          }
        }

        // Portal API: 15s Anti-Proxy Dynamic Check-in
        const apiCheckinM = u.pathname.match(/^\/api\/checkin\/([a-zA-Z0-9_-]{4,40})\/(meta|submit)$/);
        if (apiCheckinM) {
          const [, code, op] = apiCheckinM;
          const data = readData() || {};
          const act = (data.activities || []).find(a => a && a.ops && a.ops.checkin && a.ops.checkin.code === code);
          if (!act) { jsonOut(404, { ok: false, error: '签到通道无效或未开启' }); return; }
          if (req.method === 'GET' && op === 'meta') {
            jsonOut(200, {
              ok: true,
              title: act.title,
              enabled: !!act.ops.checkin.enabled && !act.archived,
              checkedCount: (act.ops.checkin.records || []).length
            });
            return;
          }
          if (req.method === 'POST' && op === 'submit') {
            const body = await readJsonBody(req, 32 * 1024);
            const mRes = await runAtomicMutation(async (disk) => {
              const target = (disk.activities || []).find(a => a && a.ops && a.ops.checkin && a.ops.checkin.code === code);
              if (!target || !target.ops.checkin.enabled || target.archived) return { abort: true, error: '现场签到已关闭' };
              const chk = matchStudentInRoster(disk, body.sid, body.name);
              if (!chk.ok) return { abort: true, error: chk.error };
              const opRes = activityOpsEngine.recordActivityCheckin(target, chk.student, { token: body.token, ip: req.socket.remoteAddress || '' });
              if (!opRes.ok) return { abort: true, error: opRes.error };
              return opRes;
            });
            if (mRes.aborted) { jsonOut(400, { ok: false, error: mRes.result.error }); return; }
            broadcastSse('state_updated', { note: '现场新签到', actId: act.id });
            if (typeof onStudentSubmitted === 'function') onStudentSubmitted({ note: `活动「${act.title}」现场签到 +1`, actId: act.id });
            jsonOut(200, mRes.result);
            return;
          }
        }

        // Portal API: Judge Mobile Scoring
        const apiJudgeM = u.pathname.match(/^\/api\/judge\/([a-zA-Z0-9_-]{4,40})\/(meta|score)$/);
        if (apiJudgeM) {
          const [, code, op] = apiJudgeM;
          const data = readData() || {};
          const act = (data.activities || []).find(a => a && a.ops && a.ops.judge && a.ops.judge.code === code);
          if (!act) { jsonOut(404, { ok: false, error: '评委打分通道无效或未开启' }); return; }
          if (req.method === 'GET' && op === 'meta') {
            const lb = activityOpsEngine.computeJudgeLeaderboard(act);
            jsonOut(200, {
              ok: true,
              title: act.title,
              enabled: !!act.ops.judge.enabled && !act.archived,
              trimExtremes: act.ops.judge.trimExtremes !== false,
              criteria: act.ops.judge.criteria || [],
              candidates: lb.map(x => ({ id: x.candidateId, drawNo: x.drawNo, name: x.name, cls: x.cls }))
            });
            return;
          }
          if (req.method === 'POST' && op === 'score') {
            const body = await readJsonBody(req, 32 * 1024);
            const mRes = await runAtomicMutation(async (disk) => {
              const target = (disk.activities || []).find(a => a && a.ops && a.ops.judge && a.ops.judge.code === code);
              if (!target || !target.ops.judge.enabled || target.archived) return { abort: true, error: '评委打分通道已关闭' };
              const opRes = activityOpsEngine.recordJudgeScore(target, body || {});
              if (!opRes.ok) return { abort: true, error: opRes.error };
              return opRes;
            });
            if (mRes.aborted) { jsonOut(400, { ok: false, error: mRes.result.error }); return; }
            broadcastSse('state_updated', { note: '收到评委实时打分', actId: act.id });
            if (typeof onStudentSubmitted === 'function') onStudentSubmitted({ note: `活动「${act.title}」收到评委评分`, actId: act.id });
            jsonOut(200, mRes.result);
            return;
          }
        }

        // Portal API: Anonymous Satisfaction Survey
        const apiSurveyM = u.pathname.match(/^\/api\/survey\/([a-zA-Z0-9_-]{4,40})\/(meta|submit)$/);
        if (apiSurveyM) {
          const [, code, op] = apiSurveyM;
          const data = readData() || {};
          const act = (data.activities || []).find(a => a && a.ops && a.ops.survey && a.ops.survey.code === code);
          if (!act) { jsonOut(404, { ok: false, error: '满意度问卷通道无效或未开启' }); return; }
          if (req.method === 'GET' && op === 'meta') {
            jsonOut(200, { ok: true, title: act.title, enabled: !!act.ops.survey.enabled });
            return;
          }
          if (req.method === 'POST' && op === 'submit') {
            const body = await readJsonBody(req, 32 * 1024);
            const ipHash = crypto.createHash('sha256').update(String(req.socket.remoteAddress || '') + '|' + code).digest('hex').slice(0, 16);
            const mRes = await runAtomicMutation(async (disk) => {
              const target = (disk.activities || []).find(a => a && a.ops && a.ops.survey && a.ops.survey.code === code);
              if (!target || !target.ops.survey.enabled) return { abort: true, error: '评价问卷已关闭' };
              const opRes = activityOpsEngine.recordSurveyFeedback(target, Object.assign({}, body || {}, { ipHash }));
              if (!opRes.ok) return { abort: true, error: opRes.error };
              return opRes;
            });
            if (mRes.aborted) { jsonOut(400, { ok: false, error: mRes.result.error }); return; }
            broadcastSse('state_updated', { note: '收到匿名满意度评价', actId: act.id });
            if (typeof onStudentSubmitted === 'function') onStudentSubmitted({ note: `活动「${act.title}」收到匿名评价`, actId: act.id });
            jsonOut(200, mRes.result);
            return;
          }
        }

        // Portal API: Important Notice Digital Acknowledgement
        const apiAckM = u.pathname.match(/^\/api\/ack\/([a-zA-Z0-9_-]{4,40})\/(meta|submit)$/);
        if (apiAckM) {
          const [, code, op] = apiAckM;
          const data = readData() || {};
          const notice = (data.noticeAcks || []).find(n => n && n.code === code);
          if (!notice) { jsonOut(404, { ok: false, error: '无效的通知签收链接' }); return; }
          if (req.method === 'GET' && op === 'meta') {
            jsonOut(200, {
              ok: true,
              title: notice.title,
              content: notice.content,
              pledge: notice.pledge || '',
              createdAt: notice.createdAt || '',
              enabled: notice.enabled !== false,
              signedCount: (notice.acks || []).length
            });
            return;
          }
          if (req.method === 'POST' && op === 'submit') {
            const body = await readJsonBody(req, 32 * 1024);
            const mRes = await runAtomicMutation(async (disk) => {
              const target = (disk.noticeAcks || []).find(n => n && n.code === code);
              if (!target || target.enabled === false) return { abort: true, error: '该签收任务已关闭' };
              const chk = matchStudentInRoster(disk, body.sid, body.name);
              if (!chk.ok) return { abort: true, error: chk.error };
              const opRes = campusOpsEngine.recordNoticeAck(target, chk.student, req.socket.remoteAddress || '');
              if (!opRes.ok) return { abort: true, error: opRes.error };
              return opRes;
            });
            if (mRes.aborted) { jsonOut(400, { ok: false, error: mRes.result.error }); return; }
            broadcastSse('state_updated', { note: '收到重要通知电子签收' });
            if (typeof onStudentSubmitted === 'function') onStudentSubmitted({ note: `重要通知「${notice.title}」收到新签收` });
            jsonOut(200, mRes.result);
            return;
          }
        }

        // 1d. Isolated Student Self-Submission Routes (ZERO access to admin workbench or other students!)
        const subPageM = u.pathname.match(/^\/submit\/([a-zA-Z0-9_-]{6,40})\/?$/);
        if (req.method === 'GET' && subPageM) {
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
          });
          res.end(buildStudentSubmitPageHtml(subPageM[1]));
          return;
        }

        const subApiM = u.pathname.match(/^\/api\/submit\/([a-zA-Z0-9_-]{6,40})\/(meta|verify|upload)$/);
        if (subApiM) {
          const code = subApiM[1];
          const op = subApiM[2];
          const data = readData() || {};
          const act = (data.activities || []).find(a => a && a.collection && a.collection.code === code);
          if (!act || !act.collection) {
            jsonOut(404, { ok: false, error: '无效的活动收件链接或该通道未开启' });
            return;
          }
          const col = act.collection;
          const now = Date.now();
          let closed = !col.enabled || !!act.archived;
          let closedReason = act.archived ? '该活动已归档结项，收件通道已关闭' : (!col.enabled ? '辅导员已关闭本次收件通道' : '');
          if (!closed && col.expireAt) {
            const expMs = Date.parse(col.expireAt.includes('T') ? col.expireAt : (col.expireAt + 'T23:59:59'));
            if (!isNaN(expMs) && now > expMs) {
              closed = true;
              closedReason = `已超过本次收件截止时间（${col.expireAt}），通道已自动关闭`;
            }
          }
          const slots = submissionEngine.getActivitySlots(act);
          const maxFileSizeMB = Math.max(1, Math.min(200, Number(col.maxFileSizeMB || 50)));

          if (req.method === 'GET' && op === 'meta') {
            jsonOut(200, {
              ok: true,
              title: act.title,
              deadline: col.expireAt || act.deadline || '',
              slots,
              maxFileSizeMB,
              closed,
              closedReason
            });
            return;
          }

          // Helper: blind verify student identity with (IP, sid) fine-grained rate limiting (B3: dorm NAT safe!)
          const verifyStudentIdentity = (sidIn, nameIn, currentData, currentAct) => {
            const ip = clientIp(req);
            const sid = String(sidIn || '').trim();
            const name = String(nameIn || '').trim();
            const dRef = currentData || data;
            const aRef = currentAct || act;
            const cRef = (aRef && aRef.collection) || col;

            const ipRec = submitIpFailMap.get(ip);
            if (ipRec && ipRec.lockedUntil && ipRec.lockedUntil > now) {
              return { ok: false, status: 429, error: '当前网络错误请求过于频繁，请 5 分钟后再试' };
            }
            const sidKey = ip + ':' + (sid || '_blank');
            const sidRec = submitSidFailMap.get(sidKey);
            if (sidRec && sidRec.lockedUntil && sidRec.lockedUntil > now) {
              return { ok: false, status: 429, error: '该学号验证失败次数过多，请 5 分钟后再试（不影响其他同学正常提交）' };
            }
            if (!sid || !name) return { ok: false, status: 400, error: '请填写完整的学号与姓名' };

            const stu = (dRef.students || []).find(s => s && String(s.sid || '').trim() === sid && String(s.n || '').trim() === name);
            if (!stu) {
              const nextSidCnt = (sidRec && (!sidRec.windowEnd || sidRec.windowEnd > now) ? sidRec.count : 0) + 1;
              submitSidFailMap.set(sidKey, {
                count: nextSidCnt,
                windowEnd: now + LOCK_MS,
                lockedUntil: nextSidCnt >= 5 ? now + LOCK_MS : 0
              });
              const nextIpCnt = (ipRec && (!ipRec.windowEnd || ipRec.windowEnd > now) ? ipRec.count : 0) + 1;
              submitIpFailMap.set(ip, {
                count: nextIpCnt,
                windowEnd: now + LOCK_MS,
                lockedUntil: nextIpCnt >= 60 ? now + LOCK_MS : 0
              });
              return { ok: false, status: 403, error: '学号与姓名不匹配（请核对后重试，或联系辅导员确认花名册）' };
            }
            if (stu.enrollStatus && stu.enrollStatus !== '在籍') {
              return { ok: false, status: 403, error: `您当前学籍状态为「${stu.enrollStatus}」，暂不在本次在籍提交范围内` };
            }
            aRef.participantsList = Array.isArray(aRef.participantsList) ? aRef.participantsList : [];
            const part = aRef.participantsList.find(p => p && (p.stuId === stu.id || (stu.sid && p.sid === stu.sid)));
            const scopeMode = cRef.allowScope || 'all_active'; // 'participants_only' | 'all_active'
            if (scopeMode === 'participants_only' && !part) {
              return { ok: false, status: 403, error: '本活动设置为「仅限指定参选名单同学提交」，您当前不在本次参选名单内，如有疑问请联系辅导员' };
            }
            submitSidFailMap.delete(sidKey);
            return { ok: true, stu, part };
          };

          const buildStudentSelfPayload = (stu, part, targetAct) => {
            const aRef = targetAct || act;
            const cRef = (aRef && aRef.collection) || col;
            const aSlots = submissionEngine.getActivitySlots(aRef);
            const tpl = submissionEngine.getEffectiveNamingTemplate(aRef);
            const example = submissionEngine.renderSubmissionFilename(tpl, {
              grade: stu.grade, cls: stu.cls, sid: stu.sid, n: stu.n,
              dormFull: stu.dorm, activityTitle: aRef.title, slot: aSlots[0], slots: aSlots, submitDate: new Date().toISOString().slice(0, 10), seq: 1
            }, '材料.docx');
            return {
              title: aRef.title,
              deadline: cRef.expireAt || aRef.deadline || '',
              maxFileSizeMB,
              slots: aSlots,
              closed,
              closedReason,
              namingExample: example,
              student: { sid: stu.sid, n: stu.n, cls: stu.cls, grade: stu.grade },
              reviewStatus: part ? (part.reviewStatus || 'not_submitted') : 'not_submitted',
              reviewNote: part ? (part.reviewNote || '') : '',
              files: part && Array.isArray(part.files)
                ? part.files.filter(f => f && !f.archivedOld).map(f => ({
                    id: f.id, slot: f.slot, origName: f.origName, storedName: f.storedName, size: f.size, sha256: f.sha256 || '', uploadedAt: f.uploadedAt
                  }))
                : []
            };
          };

          if (req.method === 'POST' && op === 'verify') {
            try {
              const body = await readJsonBody(req, 8192);
              const v = verifyStudentIdentity(body.sid, body.name);
              if (!v.ok) { jsonOut(v.status || 403, { ok: false, error: v.error }); return; }
              jsonOut(200, Object.assign({ ok: true }, buildStudentSelfPayload(v.stu, v.part)));
            } catch (err) {
              jsonOut(400, { ok: false, error: String((err && err.message) || err) });
            }
            return;
          }

          if (req.method === 'POST' && op === 'upload') {
            if (closed) {
              jsonOut(403, { ok: false, error: closedReason || '本次收件通道已关闭' });
              return;
            }
            let tempPath = '';
            try {
              const decodeHdr = (k) => {
                const raw = String(req.headers[k] || '');
                try { return decodeURIComponent(raw); } catch (e) { return raw; }
              };
              const sid = decodeHdr('x-student-sid');
              const name = decodeHdr('x-student-name');
              const slot = decodeHdr('x-submit-slot') || slots[0];
              const origName = decodeHdr('x-file-name') || '未命名文件';
              const preCheck = verifyStudentIdentity(sid, name);
              if (!preCheck.ok) { jsonOut(preCheck.status || 403, { ok: false, error: preCheck.error }); return; }
              if (submissionEngine.isBlockedExtension(origName)) {
                jsonOut(400, { ok: false, error: `安全限制：不允许提交可执行或脚本类型文件（${path.extname(origName)}）` });
                return;
              }

              // Step 1: Stream request directly to same-disk temp file (~64KB constant RAM!) computing SHA-256 & magic bytes
              tempPath = submissionEngine.createTempUploadPath(getDataDir());
              const streamed = await streamRequestToTempFile(req, tempPath, maxFileSizeMB * 1024 * 1024);

              // Step 2: Acquire serialized write lock, re-read LATEST disk JSON, atomically commit file & ledger
              let commitErr = null;
              let savedRec = null;
              let savedDup = false;
              let finalPayload = null;
              let finalStu = null;
              let finalAct = null;

              const mut = await runAtomicMutation(async (latestData) => {
                const latestAct = (latestData.activities || []).find(a => a && a.collection && a.collection.code === code);
                if (!latestAct || !latestAct.collection || !latestAct.collection.enabled || latestAct.archived) {
                  commitErr = { status: 403, error: '该收件通道已关闭' };
                  return { abort: true };
                }
                const reCheck = verifyStudentIdentity(sid, name, latestData, latestAct);
                if (!reCheck.ok) {
                  commitErr = { status: reCheck.status || 403, error: reCheck.error };
                  return { abort: true };
                }
                let part = reCheck.part;
                if (!part) {
                  part = {
                    stuId: reCheck.stu.id, sid: reCheck.stu.sid || '', n: reCheck.stu.n || '', cls: reCheck.stu.cls || '',
                    grade: reCheck.stu.grade || '', dorm: reCheck.stu.dorm || '',
                    reviewStatus: 'pending', reviewNote: '', reviewedAt: '', files: []
                  };
                  latestAct.participantsList.push(part);
                }
                part.files = Array.isArray(part.files) ? part.files : [];

                const saved = submissionEngine.commitStreamedFile({
                  dataDir: getDataDir(),
                  activity: latestAct,
                  student: reCheck.stu,
                  slot,
                  origName,
                  tempFilePath: streamed.tempFilePath,
                  size: streamed.size,
                  sha256: streamed.sha256,
                  headBytes: streamed.headBytes,
                  source: 'mobile',
                  participant: part
                });
                if (!saved.ok) {
                  commitErr = { status: 400, error: saved.error || '保存失败' };
                  return { abort: true };
                }
                if (!saved.duplicate) {
                  part.files.push(saved.fileRec);
                  if (part.reviewStatus !== 'approved') part.reviewStatus = 'pending';
                }
                savedRec = saved.fileRec;
                savedDup = !!saved.duplicate;
                finalStu = reCheck.stu;
                finalAct = latestAct;
                finalPayload = buildStudentSelfPayload(reCheck.stu, part, latestAct);
                return { ok: true };
              });

              if (commitErr) {
                try { if (tempPath && fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (e2) {}
                jsonOut(commitErr.status || 400, { ok: false, error: commitErr.error });
                return;
              }
              if (!mut.ok || !savedRec) {
                try { if (tempPath && fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (e2) {}
                jsonOut(500, { ok: false, error: '办公室电脑写入台账失败' });
                return;
              }
              const note = `📲 ${finalStu.n}（${finalStu.cls || ''}）提交了「${finalAct.title.slice(0, 12)}」· ${slot}（已自动改名）`;
              broadcastSse({ rev: mut.rev, note, isSubmission: true, actId: finalAct.id });
              if (typeof onStudentSubmitted === 'function') {
                try { onStudentSubmitted({ actId: finalAct.id, student: finalStu.n, storedName: savedRec.storedName, note }); } catch (e) {}
              } else if (typeof onRemoteMutated === 'function') {
                try { onRemoteMutated(note); } catch (e) {}
              }
              jsonOut(200, {
                ok: true,
                duplicate: savedDup,
                storedName: savedRec.storedName,
                uploadedAt: savedRec.uploadedAt,
                receiptCode: String(savedRec.sha256 || '').slice(0, 8).toUpperCase() || 'OK',
                info: finalPayload
              });
            } catch (err) {
              try { if (tempPath && fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (e2) {}
              jsonOut(400, { ok: false, error: String((err && err.message) || err) });
            }
            return;
          }

          jsonOut(405, { ok: false, error: 'method not allowed' });
          return;
        }

        // 2. Authentication endpoint (passcode or QR quick code -> Bearer session token)
        if (req.method === 'POST' && u.pathname === '/api/auth') {
          const ip = clientIp(req);
          const now = Date.now();
          const f = failMap.get(ip);
          if (f && f.lockedUntil && f.lockedUntil > now) {
            const mins = Math.ceil((f.lockedUntil - now) / 60000);
            jsonOut(429, { ok: false, error: `口令输错次数过多，请 ${mins} 分钟后再试` });
            return;
          }
          try {
            const body = await readJsonBody(req, 8192);
            const cfg = readRemoteConfig();
            const passOk = body.passcode && String(body.passcode).trim().toUpperCase() === cfg.passcode.toUpperCase();
            const qrOk = body.qrCode && String(body.qrCode) === qrCodeSecret;
            if (!passOk && !qrOk) {
              const nextCount = (f ? f.count : 0) + 1;
              failMap.set(ip, {
                count: nextCount,
                lockedUntil: nextCount >= MAX_FAILS ? now + LOCK_MS : 0
              });
              jsonOut(403, { ok: false, error: `访问口令不正确（还可尝试 ${Math.max(0, MAX_FAILS - nextCount)} 次）` });
              return;
            }
            failMap.delete(ip);
            const token = issueSession(req);
            jsonOut(200, {
              ok: true,
              token,
              allowWrite: cfg.allowWrite,
              allowIdCardRemote: cfg.allowIdCardRemote
            });
          } catch (err) {
            jsonOut(400, { ok: false, error: String(err.message || err) });
          }
          return;
        }

        // 3. Health ping (public, no data leak)
        if (req.method === 'GET' && u.pathname === '/api/ping') {
          jsonOut(200, { ok: true, service: 'counselor-workbench-remote', ts: Date.now() });
          return;
        }

        // 3b. Secure attachment download via 30s short-lived ticket (no long-lived Bearer token in URL!)
        if (req.method === 'GET' && u.pathname.startsWith('/api/attachment/')) {
          const rel = path.basename(decodeURIComponent(u.pathname.slice('/api/attachment/'.length)));
          const ticket = u.searchParams.get('ticket') || '';
          const ip = clientIp(req);
          let authed = false;
          let origName = u.searchParams.get('name') || rel;

          if (ticket && attachTickets.has(ticket)) {
            const rec = attachTickets.get(ticket);
            if (rec && rec.expiresAt >= Date.now() && rec.rel === rel && rec.ip === ip) {
              authed = true;
              if (rec.name) origName = rec.name;
            } else {
              attachTickets.delete(ticket);
            }
          }
          if (!authed) {
            // Only allow Authorization header (no URL Bearer token leakage)
            const authHdr = String(req.headers['authorization'] || '');
            if (authHdr.startsWith('Bearer ') && sessions.has(authHdr.slice(7).trim())) {
              authed = true;
            }
          }
          if (!authed) {
            jsonOut(401, { ok: false, error: '附件访问票据无效或已过期（30秒），请重新点击打开' });
            return;
          }
          try {
            const full = path.join(getAttachDir(), rel);
            if (!rel || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
              res.writeHead(404); res.end('not found'); return;
            }
            const st = fs.statSync(full);
            const ext = path.extname(rel);
            const rangeHdr = req.headers.range;
            if (rangeHdr && /^bytes=\d+-\d*$/.test(rangeHdr)) {
              const parts = rangeHdr.replace('bytes=', '').split('-');
              const start = parseInt(parts[0], 10);
              const end = parts[1] ? Math.min(parseInt(parts[1], 10), st.size - 1) : (st.size - 1);
              if (start <= end && start < st.size) {
                res.writeHead(206, {
                  'Content-Range': `bytes ${start}-${end}/${st.size}`,
                  'Accept-Ranges': 'bytes',
                  'Content-Length': (end - start) + 1,
                  'Content-Type': mimeForExt(ext),
                  'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(origName)}`,
                  'Cache-Control': 'private, max-age=60'
                });
                fs.createReadStream(full, { start, end }).pipe(res);
                return;
              }
            }
            res.writeHead(200, {
              'Content-Type': mimeForExt(ext),
              'Content-Length': st.size,
              'Accept-Ranges': 'bytes',
              'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(origName)}`,
              'Cache-Control': 'private, max-age=60'
            });
            fs.createReadStream(full).pipe(res);
          } catch (e) {
            res.writeHead(500); res.end('read error');
          }
          return;
        }

        // All subsequent endpoints require valid session token
        const auth = verifyRequest(req, u);
        if (!auth.ok) {
          jsonOut(401, { ok: false, error: 'auth_required' });
          return;
        }
        const cfg = readRemoteConfig();

        // 4. Read workspace state with ETag / 304 support (B4)
        if (req.method === 'GET' && u.pathname === '/api/state') {
          const raw = readData() || {};
          const rev = Number(raw._rev || 0);
          const etag = `W/"rev-${rev}-${cfg.allowWrite ? 1 : 0}-${cfg.allowIdCardRemote ? 1 : 0}"`;
          if (rev > 0 && req.headers['if-none-match'] === etag) {
            res.writeHead(304, { 'ETag': etag, 'Cache-Control': 'no-cache' });
            res.end();
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-cache',
            'ETag': etag,
            'X-Content-Type-Options': 'nosniff'
          });
          res.end(JSON.stringify({
            ok: true,
            rev,
            token: auth.token,
            allowWrite: cfg.allowWrite,
            allowIdCardRemote: cfg.allowIdCardRemote,
            serverTime: new Date().toISOString(),
            data: sanitizeStateForRemote(raw, cfg)
          }));
          return;
        }

        // 4b. SSE real-time push channel for mobile clients (B4, 25s heartbeat)
        if (req.method === 'GET' && u.pathname === '/api/events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            'Connection': 'keep-alive',
            'X-Accel-Buffering': 'no'
          });
          const raw = readData() || {};
          res.write(`event: hello\ndata: ${JSON.stringify({ rev: Number(raw._rev || 0), ts: Date.now() })}\n\n`);
          sseClients.add(res);
          req.on('close', () => { sseClients.delete(res); });
          return;
        }

        // 4c. Domestic cached weather proxy for mobile clients (A1)
        if (req.method === 'GET' && u.pathname === '/api/weather') {
          const city = u.searchParams.get('city') || '北京';
          const force = u.searchParams.get('force') === '1';
          if (typeof fetchWeatherCached !== 'function') {
            jsonOut(503, { ok: false, error: '天气代理服务未就绪' });
            return;
          }
          try {
            const w = await fetchWeatherCached(city, { force });
            jsonOut(200, w);
          } catch (err) {
            jsonOut(500, { ok: false, error: String((err && err.message) || err) });
          }
          return;
        }

        // 4d. Issue 30s short-lived attachment ticket (B3)
        if (req.method === 'POST' && u.pathname === '/api/attachment-ticket') {
          try {
            const body = await readJsonBody(req, 4096);
            const rel = path.basename(String(body.rel || ''));
            if (!rel) { jsonOut(400, { ok: false, error: '缺少附件路径' }); return; }
            const full = path.join(getAttachDir(), rel);
            if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
              jsonOut(404, { ok: false, error: '附件不存在' });
              return;
            }
            const now = Date.now();
            for (const [k, v] of attachTickets.entries()) {
              if (!v || v.expiresAt < now) attachTickets.delete(k);
            }
            const ticket = crypto.randomBytes(18).toString('hex');
            attachTickets.set(ticket, {
              rel,
              name: String(body.name || rel),
              ip: clientIp(req),
              expiresAt: now + 30 * 1000
            });
            jsonOut(200, { ok: true, ticket, expiresInSec: 30 });
          } catch (err) {
            jsonOut(400, { ok: false, error: String((err && err.message) || err) });
          }
          return;
        }

        // 5. Remote control write actions
        if (req.method === 'POST' && u.pathname === '/api/action') {
          if (!cfg.allowWrite) {
            jsonOut(403, { ok: false, error: '办公室电脑端当前设置为「仅查看模式」，未开启远程修改权限' });
            return;
          }
          try {
            const body = await readJsonBody(req, 512 * 1024);
            const act = String(body.action || '');
            if (act === 'parse_notice_text') {
              const text = String(body.text || '').trim();
              if (!text) { jsonOut(400, { ok: false, error: '通知内容为空' }); return; }
              const parsedRes = await runDualParse(text, '手机端投递通知', true, []);
              jsonOut(200, { ok: true, parsed: parsedRes.parsed, aiError: parsedRes.aiError || '' });
              return;
            }
            if (act === 'parse_activity_update') {
              const data = readData() || {};
              const activity = (data.activities || []).find(a => a.id === body.actId);
              if (!activity) { jsonOut(404, { ok: false, error: '未找到对应活动' }); return; }
              const text = String(body.text || '').trim();
              if (!text) { jsonOut(400, { ok: false, error: '补充通知内容为空' }); return; }
              const mRes = await runMergeUpdate(activity, text);
              const applied = await applyRemoteAction('apply_activity_update', { actId: body.actId, merged: mRes.merged });
              jsonOut(200, Object.assign(applied, { aiError: mRes.aiError || '', changeSummary: mRes.merged.changeSummary }));
              return;
            }
            const result = await applyRemoteAction(act, body);
            jsonOut(200, result);
          } catch (err) {
            jsonOut(400, { ok: false, error: String((err && err.message) || err) });
          }
          return;
        }

        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('not found');
      });

      let p = 47820;
      let attempts = 0;
      const tryListen = () => {
        const onError = (err) => {
          if (err && err.code === 'EADDRINUSE' && attempts < 30) {
            attempts++; p++; setTimeout(tryListen, 10);
          } else {
            resolve(0);
          }
        };
        srv.once('error', onError);
        srv.listen(p, '0.0.0.0', () => {
          srv.removeListener('error', onError);
          server = srv;
          port = p;
          if (!sseHeartbeatTimer) {
            sseHeartbeatTimer = setInterval(() => {
              for (const c of Array.from(sseClients)) {
                try { c.write(': ping\n\n'); } catch (e) { sseClients.delete(c); }
              }
            }, 25000);
          }
          resolve(p);
        });
      };
      tryListen();
    });
  }

  /* ======================== CLOUDFLARE TUNNEL (PUBLIC HTTPS REMOTE ACCESS) ======================== */
  function findCloudflaredBin() {
    const exeName = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
    const localBin = path.join(binDir(), exeName);
    if (fs.existsSync(localBin)) return localBin;

    const candidates = process.platform === 'win32'
      ? [
          path.join(process.env.ProgramFiles || 'C:\\Program Files', 'cloudflared', 'cloudflared.exe'),
          path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'cloudflared', 'cloudflared.exe')
        ]
      : ['/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared', '/usr/bin/cloudflared'];

    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    try {
      const cmd = process.platform === 'win32' ? 'where' : 'which';
      const out = execFileSync(cmd, ['cloudflared'], { encoding: 'utf8', timeout: 3000 }).trim();
      if (out) return out.split(/\r?\n/)[0].trim();
    } catch (e) {}
    return '';
  }

  async function downloadCloudflared() {
    const existing = findCloudflaredBin();
    if (existing) return { ok: true, binPath: existing };

    tunnelState = Object.assign({}, tunnelState, { status: 'downloading', error: '' });
    fs.mkdirSync(binDir(), { recursive: true });
    const isWin = process.platform === 'win32';
    const isMac = process.platform === 'darwin';
    const arch = process.arch;

    let url = '';
    if (isWin) {
      url = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';
    } else if (isMac) {
      url = arch === 'arm64'
        ? 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-arm64.tgz'
        : 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-amd64.tgz';
    } else {
      url = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64';
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90000);
    try {
      const resp = await fetch(url, { redirect: 'follow', signal: ctrl.signal });
      if (!resp.ok) throw new Error(`下载失败 HTTP ${resp.status}`);
      const arrBuf = await resp.arrayBuffer();
      const buf = Buffer.from(arrBuf);

      if (isMac) {
        const tgzPath = path.join(binDir(), 'cloudflared.tgz');
        fs.writeFileSync(tgzPath, buf);
        execFileSync('tar', ['-xzf', tgzPath, '-C', binDir()], { timeout: 15000 });
        try { fs.unlinkSync(tgzPath); } catch (e) {}
        const binPath = path.join(binDir(), 'cloudflared');
        if (!fs.existsSync(binPath)) throw new Error('解压后未找到 cloudflared 可执行文件');
        fs.chmodSync(binPath, 0o755);
        tunnelState.status = 'stopped';
        return { ok: true, binPath };
      } else {
        const dest = path.join(binDir(), isWin ? 'cloudflared.exe' : 'cloudflared');
        fs.writeFileSync(dest, buf);
        if (!isWin) fs.chmodSync(dest, 0o755);
        tunnelState.status = 'stopped';
        return { ok: true, binPath: dest };
      }
    } catch (err) {
      const msg = err && err.name === 'AbortError'
        ? '下载公网穿透组件超时（校园网可能限制访问 GitHub）。您也可自行下载 cloudflared 放到数据目录的 bin 文件夹中，或使用 Tailscale/ZeroTier 虚拟内网访问。'
        : `自动下载公网穿透组件失败：${String((err && err.message) || err)}。如校园网限制访问 GitHub，可手动放入 data/bin/ 或使用 Tailscale/校园 VPN。`;
      tunnelState = { status: 'error', publicUrl: '', mode: 'quick', error: msg, startedAt: '' };
      return { ok: false, error: msg };
    } finally {
      clearTimeout(timer);
    }
  }

  function scheduleTunnelReconnect() {
    if (manualTunnelStop || reconnectAttempts >= 5) return;
    const delays = [5000, 15000, 30000, 60000, 120000];
    const waitMs = delays[Math.min(reconnectAttempts, delays.length - 1)];
    reconnectAttempts++;
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      if (manualTunnelStop) return;
      startPublicTunnel({ isAutoReconnect: true }).catch(() => {});
    }, waitMs);
  }

  function handleSystemResume() {
    const cfg = readRemoteConfig();
    if (!manualTunnelStop && (tunnelState.status === 'running' || tunnelState.status === 'error' || cfg.autoStartTunnel)) {
      reconnectAttempts = 0;
      startPublicTunnel({ isAutoReconnect: true }).catch(() => {});
    }
  }

  async function startPublicTunnel(optsIn = {}) {
    if (!server) await startServer();
    if (!port) return { ok: false, error: '本地 Web 服务启动失败' };

    clearTimeout(reconnectTimer);
    if (!optsIn.isAutoReconnect) {
      manualTunnelStop = false;
      reconnectAttempts = 0;
    }
    if (tunnelProc) {
      try { tunnelProc.kill(); } catch (e) {}
      tunnelProc = null;
    }
    const cfg = readRemoteConfig();
    const mode = optsIn.mode || cfg.tunnelMode || 'quick';
    const token = (optsIn.tunnelToken !== undefined ? optsIn.tunnelToken : cfg.tunnelToken) || '';
    const customPublicUrl = (optsIn.customPublicUrl !== undefined ? optsIn.customPublicUrl : cfg.customPublicUrl) || '';

    let binPath = findCloudflaredBin();
    if (!binPath) {
      const dl = await downloadCloudflared();
      if (!dl.ok) return dl;
      binPath = dl.binPath;
    }

    tunnelState = {
      status: 'starting',
      publicUrl: mode === 'named' ? customPublicUrl : '',
      mode,
      error: '',
      startedAt: new Date().toISOString()
    };

    // Force HTTP/2 over IPv4 TCP 443 to bypass campus firewall UDP/QUIC 7844 blocks (v1.0.3 B4)
    const args = mode === 'named' && token
      ? ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--edge-ip-version', '4', 'run', '--token', token]
      : ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--edge-ip-version', '4', '--url', `http://127.0.0.1:${port}`];

    return new Promise((resolve) => {
      let resolved = false;
      const done = (payload) => {
        if (resolved) return;
        resolved = true;
        resolve(payload);
      };

      try {
        tunnelProc = spawn(binPath, args, { windowsHide: true });
      } catch (err) {
        tunnelState = { status: 'error', publicUrl: '', mode, error: String(err.message || err), startedAt: '' };
        done({ ok: false, error: tunnelState.error });
        return;
      }

      const timeout = setTimeout(() => {
        if (mode === 'named' && customPublicUrl && tunnelProc && !tunnelProc.killed) {
          tunnelState.status = 'running';
          tunnelState.publicUrl = customPublicUrl;
          reconnectAttempts = 0;
          done({ ok: true, publicUrl: customPublicUrl });
        } else {
          tunnelState.status = 'error';
          tunnelState.error = '公网隧道握手超时（校园网可能限制外部隧道，建议使用校内 Wi-Fi 扫码、贝锐蒲公英或配置国内穿透域名）';
          if (tunnelProc) { try { tunnelProc.kill(); } catch (e) {} tunnelProc = null; }
          done({ ok: false, error: tunnelState.error });
        }
      }, 28000);

      const onOutput = (chunk) => {
        const str = chunk.toString('utf8');
        if (mode === 'quick') {
          const m = str.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
          if (m) {
            clearTimeout(timeout);
            tunnelState.status = 'running';
            tunnelState.publicUrl = m[0];
            tunnelState.error = '';
            reconnectAttempts = 0;
            done({ ok: true, publicUrl: m[0] });
          }
        } else if (/Registered tunnel connection/i.test(str)) {
          clearTimeout(timeout);
          tunnelState.status = 'running';
          tunnelState.publicUrl = customPublicUrl || '（已连接 Cloudflare 固定域名隧道）';
          tunnelState.error = '';
          reconnectAttempts = 0;
          done({ ok: true, publicUrl: tunnelState.publicUrl });
        }
      };

      tunnelProc.stdout.on('data', onOutput);
      tunnelProc.stderr.on('data', onOutput);
      tunnelProc.on('error', (err) => {
        clearTimeout(timeout);
        tunnelState = { status: 'error', publicUrl: '', mode, error: String(err.message || err), startedAt: '' };
        tunnelProc = null;
        done({ ok: false, error: tunnelState.error });
      });
      tunnelProc.on('exit', (code) => {
        clearTimeout(timeout);
        const wasStarting = tunnelState.status === 'starting';
        const wasRunning = tunnelState.status === 'running';
        tunnelProc = null;
        if (wasStarting) {
          tunnelState = { status: 'error', publicUrl: '', mode, error: `公网隧道异常退出（退出码 ${code}）`, startedAt: '' };
          done({ ok: false, error: tunnelState.error });
        } else if (wasRunning && !manualTunnelStop) {
          tunnelState = { status: 'error', publicUrl: '', mode, error: '公网隧道意外断开，正在自动指数退避重连…', startedAt: '' };
          scheduleTunnelReconnect();
        } else {
          tunnelState = { status: 'stopped', publicUrl: '', mode, error: '', startedAt: '' };
        }
      });
    });
  }

  function stopPublicTunnel() {
    manualTunnelStop = true;
    clearTimeout(reconnectTimer);
    if (tunnelProc) {
      try { tunnelProc.kill(); } catch (e) {}
      tunnelProc = null;
    }
    tunnelState = { status: 'stopped', publicUrl: '', mode: tunnelState.mode || 'quick', error: '', startedAt: '' };
    return { ok: true };
  }

  async function getRemoteStatus() {
    if (!server) await startServer();
    const cfg = readRemoteConfig();
    const nets = port ? discoverNetworkUrls(port) : { lan: [], vpn: [] };

    const makeAuthUrl = (base) => `${base}/?mobile=1&qr=${encodeURIComponent(qrCodeSecret)}`;
    const lanUrls = nets.lan.map(x => ({ name: x.name, ip: x.ip, url: `${x.url}/?mobile=1`, qrUrl: makeAuthUrl(x.url) }));
    const vpnUrls = nets.vpn.map(x => ({ name: x.name, ip: x.ip, url: `${x.url}/?mobile=1`, qrUrl: makeAuthUrl(x.url), domestic: !!x.domestic }));
    const domesticBase = /^https?:\/\/.+/i.test(cfg.customDomesticUrl || '') ? cfg.customDomesticUrl : '';
    const cfPublicBase = tunnelState.status === 'running' && /^https?:\/\//i.test(tunnelState.publicUrl) ? tunnelState.publicUrl : '';
    const publicBase = domesticBase || cfPublicBase;

    // Pick best QR target: Custom Domestic HTTPS > Cloudflare Public > Domestic/Virtual LAN > Campus LAN
    const primaryQrUrl = publicBase
      ? makeAuthUrl(publicBase)
      : (vpnUrls[0] ? vpnUrls[0].qrUrl : (lanUrls[0] ? lanUrls[0].qrUrl : ''));

    return {
      running: !!server,
      port,
      passcode: cfg.passcode,
      allowWrite: cfg.allowWrite,
      allowIdCardRemote: cfg.allowIdCardRemote,
      autoStartTunnel: cfg.autoStartTunnel,
      tunnelMode: cfg.tunnelMode,
      hasTunnelToken: !!cfg.tunnelToken,
      customPublicUrl: cfg.customPublicUrl,
      customDomesticUrl: cfg.customDomesticUrl || '',
      cloudflaredInstalled: !!findCloudflaredBin(),
      tunnel: tunnelState,
      publicUrl: publicBase ? `${publicBase}/?mobile=1` : '',
      publicQr: publicBase ? qrSvg(makeAuthUrl(publicBase)) : '',
      lanUrls,
      vpnUrls,
      urls: lanUrls.map(x => x.url),
      qr: primaryQrUrl ? qrSvg(primaryQrUrl) : '',
      activeSessions: sessions.size
    };
  }

  async function getPortalShareInfo(kind, code, queryStr = '') {
    if (!server) await startServer();
    const cfg = readRemoteConfig();
    const safeKind = ['submit', 'enroll', 'checkin', 'judge', 'survey', 'ack'].includes(kind) ? kind : 'submit';
    const cleanCode = String(code || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const nets = port ? discoverNetworkUrls(port) : { lan: [], vpn: [] };
    const suffix = `/${safeKind}/${encodeURIComponent(cleanCode)}${queryStr ? ('?' + queryStr) : ''}`;
    const lanLinks = nets.lan.map(x => ({ name: x.name, ip: x.ip, url: `${x.url}${suffix}` }));
    const vpnLinks = nets.vpn.map(x => ({ name: x.name, ip: x.ip, url: `${x.url}${suffix}`, domestic: !!x.domestic }));
    const domesticBase = /^https?:\/\/.+/i.test(cfg.customDomesticUrl || '') ? cfg.customDomesticUrl : '';
    const cfPublicBase = tunnelState.status === 'running' && /^https?:\/\//i.test(tunnelState.publicUrl) ? tunnelState.publicUrl : '';
    const publicBase = domesticBase || cfPublicBase;
    const publicUrl = publicBase ? `${publicBase}${suffix}` : '';
    const lanPrimary = lanLinks[0] ? lanLinks[0].url : '';
    const primaryUrl = publicUrl || lanPrimary || (vpnLinks[0] ? vpnLinks[0].url : (port ? `http://127.0.0.1:${port}${suffix}` : ''));
    return {
      ok: true,
      kind: safeKind,
      port,
      tunnelRunning: !!publicUrl,
      isDomesticDomain: !!domesticBase,
      publicUrl,
      lanLinks,
      vpnLinks,
      lanPrimary,
      lanQrSvg: lanPrimary ? qrSvg(lanPrimary) : '',
      primaryUrl,
      qrSvg: primaryUrl ? qrSvg(primaryUrl) : ''
    };
  }

  async function getSubmitShareInfo(code) {
    return getPortalShareInfo('submit', code);
  }

  function shutdown() {
    clearInterval(sseHeartbeatTimer);
    sseHeartbeatTimer = null;
    for (const c of Array.from(sseClients)) { try { c.end(); } catch (e) {} }
    sseClients.clear();
    stopPublicTunnel();
    try { if (server) server.close(); } catch (e) {}
    server = null;
  }

  return {
    startServer,
    getRemoteStatus,
    getSubmitShareInfo,
    getPortalShareInfo,
    readRemoteConfig,
    writeRemoteConfig,
    revokeAllSessions,
    startPublicTunnel,
    stopPublicTunnel,
    handleSystemResume,
    broadcastSse,
    shutdown
  };
}

module.exports = {
  createRemoteController
};
