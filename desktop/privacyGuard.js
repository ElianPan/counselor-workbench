/* ==========================================================================
   辅导员工作台 v1.0.3 — 主进程统一 AI 出境隐私防火墙与可逆假名代理
   原则：
   1. 发往非本机 (非 localhost/127.0.0.1) 的所有 AI 请求强制过闸；
   2. 硬屏蔽 GB11643 18 位身份证号、11 位手机号、座机、银行卡号；
   3. 可选开启可逆假名映射 ([学生#01]/[学号#01])，收到 AI 回复/Tool Call 后本机瞬时还原；
   4. 透明输出拦截统计徽章数据。
   ========================================================================== */
'use strict';

function isLocalAiEndpoint(baseUrl) {
  const s = String(baseUrl || '').trim().toLowerCase();
  if (!s) return false;
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/|$)/.test(s);
}

function isValidCnId18(raw) {
  const s = String(raw || '').toUpperCase();
  if (!/^\d{17}[\dX]$/.test(s)) return false;
  const y = parseInt(s.slice(6, 10), 10);
  const m = parseInt(s.slice(10, 12), 10);
  const d = parseInt(s.slice(12, 14), 10);
  if (y < 1940 || y > 2025 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const w = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const codes = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += parseInt(s.charAt(i), 10) * w[i];
  return s.charAt(17) === codes[sum % 11];
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function createPrivacyVault(opts = {}) {
  const isLocal = isLocalAiEndpoint(opts.baseUrl);
  const enablePseudonym = !isLocal && opts.pseudonymize !== false;
  const students = Array.isArray(opts.students) ? opts.students : [];

  const stats = {
    bypassedLocal: isLocal,
    idCards: 0,
    phones: 0,
    bankCards: 0,
    pseudoNames: 0,
    pseudoSids: 0
  };

  // Forward & reverse maps for reversible pseudonymization
  const nameToToken = new Map();
  const tokenToName = new Map();
  const sidToToken = new Map();
  const tokenToSid = new Map();

  // Sort longest names first to avoid substring collision (e.g., 王小明 before 王小)
  const orderedStudents = students
    .filter(s => s && (s.n || s.sid))
    .slice()
    .sort((a, b) => String(b.n || '').length - String(a.n || '').length);

  if (enablePseudonym) {
    let idx = 0;
    for (const s of orderedStudents) {
      idx++;
      const pad = String(idx).padStart(2, '0');
      const n = String(s.n || '').trim();
      const sid = String(s.sid || '').trim();
      if (n && n.length >= 2 && !nameToToken.has(n)) {
        const tok = `[学生#${pad}]`;
        nameToToken.set(n, tok);
        tokenToName.set(tok, n);
      }
      if (sid && sid.length >= 6 && !sidToToken.has(sid)) {
        const stok = `[学号#${pad}]`;
        sidToToken.set(sid, stok);
        tokenToSid.set(stok, sid);
      }
    }
  }

  function scrubText(input) {
    if (input == null) return '';
    let txt = String(input);
    if (isLocal || !txt) return txt;

    // 1. Hard-strip 18-digit Chinese ID cards (checksum verified OR explicitly labelled 身份证)
    txt = txt.replace(/(?<![0-9A-Za-z])([1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx])(?![0-9A-Za-z])/g, (m) => {
      if (isValidCnId18(m)) {
        stats.idCards++;
        return '[身份证号已屏蔽]';
      }
      stats.idCards++;
      return '[证件号已屏蔽]';
    });

    // 2. Hard-strip 11-digit Chinese mobile phones
    txt = txt.replace(/(?<!\d)(1[3-9]\d{9})(?!\d)/g, () => {
      stats.phones++;
      return '[手机号已屏蔽]';
    });

    // 3. Hard-strip landline numbers with area code
    txt = txt.replace(/(?<!\d)(0\d{2,3}-\d{7,8})(?!\d)/g, () => {
      stats.phones++;
      return '[座机已屏蔽]';
    });

    // 4. Hard-strip 16~19 digit bank card numbers
    txt = txt.replace(/(?<!\d)(62\d{14,17})(?!\d)/g, () => {
      stats.bankCards++;
      return '[银行卡号已屏蔽]';
    });

    // 5. Reversible pseudonymization for roster SIDs & student names
    if (enablePseudonym) {
      for (const [sid, tok] of sidToToken.entries()) {
        if (txt.includes(sid)) {
          const re = new RegExp(escapeRegExp(sid), 'g');
          txt = txt.replace(re, () => { stats.pseudoSids++; return tok; });
        }
      }
      for (const [name, tok] of nameToToken.entries()) {
        if (txt.includes(name)) {
          const re = new RegExp(escapeRegExp(name), 'g');
          txt = txt.replace(re, () => { stats.pseudoNames++; return tok; });
        }
      }
    }
    return txt;
  }

  function scrubMessages(messages) {
    if (!Array.isArray(messages)) return [];
    return messages.map(m => {
      if (!m || typeof m !== 'object') return m;
      if (typeof m.content === 'string') {
        return Object.assign({}, m, { content: scrubText(m.content) });
      }
      if (Array.isArray(m.content)) {
        return Object.assign({}, m, {
          content: m.content.map(part => {
            if (part && part.type === 'text' && typeof part.text === 'string') {
              return Object.assign({}, part, { text: scrubText(part.text) });
            }
            return part;
          })
        });
      }
      return m;
    });
  }

  function restoreText(input) {
    if (input == null) return '';
    let txt = String(input);
    if (!enablePseudonym || !txt) return txt;
    for (const [tok, name] of tokenToName.entries()) {
      if (txt.includes(tok)) txt = txt.split(tok).join(name);
    }
    for (const [tok, sid] of tokenToSid.entries()) {
      if (txt.includes(tok)) txt = txt.split(tok).join(sid);
    }
    return txt;
  }

  function restoreDeep(val) {
    if (!enablePseudonym || val == null) return val;
    if (typeof val === 'string') return restoreText(val);
    if (Array.isArray(val)) return val.map(restoreDeep);
    if (typeof val === 'object') {
      const out = {};
      for (const k of Object.keys(val)) out[k] = restoreDeep(val[k]);
      return out;
    }
    return val;
  }

  function getReport() {
    const total = stats.idCards + stats.phones + stats.bankCards + stats.pseudoNames + stats.pseudoSids;
    const parts = [];
    if (stats.idCards) parts.push(`身份证 ${stats.idCards}`);
    if (stats.phones) parts.push(`电话 ${stats.phones}`);
    if (stats.bankCards) parts.push(`银行卡 ${stats.bankCards}`);
    const pseudo = stats.pseudoNames + stats.pseudoSids;
    if (pseudo) parts.push(`假名保护 ${pseudo}`);
    return Object.assign({}, stats, {
      total,
      summary: isLocal
        ? '🏠 本机模型直连（零数据出境）'
        : (parts.length ? ('🛡 隐私防火墙已保护：' + parts.join(' · ')) : '🛡 隐私防火墙已巡检（无敏感信息出境）')
    });
  }

  return {
    isLocal,
    scrubText,
    scrubMessages,
    restoreText,
    restoreDeep,
    getReport
  };
}

module.exports = {
  isLocalAiEndpoint,
  isValidCnId18,
  createPrivacyVault
};
