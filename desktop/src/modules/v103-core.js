/* ==========================================================================
   辅导员工作台 v1.0.3 — 核心体验、纯国内定位天气、流式并发防覆盖、双引擎预审与动效模块
   覆盖需求：
   - 左侧栏可调大小（动态最窄最佳宽度 = 最长常驻标题长度，防截断，双击回弹）
   - 恰到好处的趣味微动效（打勾弹跳、今日清零/全员过审礼花、动态小天气、视图过渡 + 精简动效开关）
   - A1: 纯国内 IP 定位 + 锁定常驻校区 + 腾讯国内直连天气 + 极端天气安全文案 + 户外冲突 + 2026/2027 静态节假日
   - B1: 桌面端异步防覆盖保存 (_rev)
   - B2: AI 隐私防火墙透明徽章 & 假名化开关
   - B3/B4: 30s 短效附件票据 + 移动端 SSE 实时推送 + 自定义国内穿透域名 & 手动导入 cloudflared
   - B5: 4选1外观气泡菜单 + AI 栏三档快捷宽度 + toast() 状态清理
   - B7/N1: 活动审核加速流（内嵌秒看、快捷退回标签、一键批量通过、实时命名预览、双引擎自动预审）+ 5 个 v1.2 AI 工具
   ========================================================================== */
(function(){
  'use strict';

  var SIDE_W_KEY = STORE_KEY + '_side_width_v103';
  var MOTION_KEY = STORE_KEY + '_motion_pref_v103';
  var MAX_SIDE_W = 380;
  var _optimalSideW = 244;
  var _preAuditCache = {}; // actId + ':' + stuId -> preAudit result
  var _mobileSse = null;
  var _mobileSsePendingRefresh = false;

  /* ======================== 0. TOAST CLASS RESET FIX (B5) ======================== */
  window.toast = function(msg){
    var t = document.getElementById('toast');
    if(!t) return;
    clearTimeout(t._t);
    t.className = 'toast on';
    t.textContent = String(msg || '');
    t._t = setTimeout(function(){
      t.className = 'toast';
      t.textContent = '';
    }, 2600);
  };

  /* ======================== 1. RESIZABLE LEFT SIDEBAR (OPTIMAL MIN WIDTH) ======================== */
  function measureTextPx(text, font){
    try{
      if(!measureTextPx._ctx){
        var c = document.createElement('canvas');
        measureTextPx._ctx = c.getContext('2d');
      }
      var ctx = measureTextPx._ctx;
      ctx.font = font || '500 13.5px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
      return ctx.measureText(String(text || '')).width;
    }catch(e){
      return String(text || '').length * 14;
    }
  }

  window.computeOptimalSideWidth = function(){
    var sidebar = document.getElementById('sidebar');
    if(!sidebar) return 244;
    var font = '600 13.5px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
    var sampleEl = sidebar.querySelector('#navManage .ni-txt') || sidebar.querySelector('#navBoards .ni-txt');
    if(sampleEl){
      try{
        var cs = getComputedStyle(sampleEl);
        font = '600 ' + cs.fontSize + ' ' + cs.fontFamily;
      }catch(e){}
    }
    var maxLabelPx = 0;
    // Measure all resident nav items (Overview, Boards, Manage — excluding user's arbitrarily long activity titles)
    var selectors = ['#navOverview .nav-item', '#navBoards .nav-item', '#navManage .nav-item'];
    selectors.forEach(function(sel){
      sidebar.querySelectorAll(sel).forEach(function(btn){
        if(getComputedStyle(btn).display === 'none') return;
        var txtEl = btn.querySelector('.ni-txt');
        if(!txtEl) return;
        var txt = (txtEl.textContent || '').trim();
        if(!txt) return;
        var w = measureTextPx(txt, font);
        var hasBadge = !!btn.querySelector('.n-badge, .remote-dot');
        // icon (28) + gap (10) + padding (20) + scroll padding (24) + badge/dot breathing room
        var needed = Math.ceil(w + 28 + 10 + 20 + 24 + (hasBadge ? 34 : 18));
        if(needed > maxLabelPx) maxLabelPx = needed;
      });
    });
    // Also guarantee brand title ("辅导员工作台 v1.0.3") fits cleanly without wrapping
    var brandW = Math.ceil(measureTextPx('辅导员工作台', '700 15.5px sans-serif') + 38 + 12 + 36 + 52);
    _optimalSideW = Math.max(216, Math.min(310, Math.max(maxLabelPx, brandW)));
    return _optimalSideW;
  };

  window.getOptimalSideWidth = function(){
    return window.computeOptimalSideWidth();
  };

  window.setSidebarWidth = function(w, persist){
    var minW = window.computeOptimalSideWidth();
    var maxW = Math.min(MAX_SIDE_W, Math.max(minW + 80, Math.floor(window.innerWidth * 0.34)));
    var clamped = Math.max(minW, Math.min(maxW, Math.round(Number(w) || minW)));
    var sb = document.getElementById('sidebar');
    if(sb && !document.body.classList.contains('side-resizing')){
      sb.style.transition = 'none';
      document.documentElement.style.setProperty('--side-w', clamped + 'px');
      void sb.offsetWidth;
      sb.style.transition = '';
    } else {
      document.documentElement.style.setProperty('--side-w', clamped + 'px');
    }
    if(persist){
      try{ localStorage.setItem(SIDE_W_KEY, String(clamped)); }catch(e){}
    }
    return clamped;
  };

  window.initSidebarResizer = function(){
    var sidebar = document.getElementById('sidebar');
    if(!sidebar || IS_MOBILE) return;
    var handle = document.getElementById('sideResizer');
    if(!handle){
      handle = document.createElement('div');
      handle.id = 'sideResizer';
      handle.className = 'side-resizer';
      handle.title = '拖动调整左侧栏宽度（最窄自动贴合最长菜单标题，双击恢复最佳最窄宽度）';
      sidebar.appendChild(handle);
    }

    var minW = window.computeOptimalSideWidth();
    var saved = 0;
    try{ saved = Number(localStorage.getItem(SIDE_W_KEY) || '0'); }catch(e){}
    window.setSidebarWidth(saved >= minW ? saved : minW, false);

    if(handle._bound) return;
    handle._bound = true;

    handle.addEventListener('mousedown', function(e){
      if(e.button !== 0 || document.body.classList.contains('nav-mini')) return;
      e.preventDefault();
      document.body.classList.add('side-resizing');
      var curW = window.computeOptimalSideWidth();
      var onMove = function(mv){
        curW = window.setSidebarWidth(mv.clientX, false);
        void sidebar.offsetWidth;
      };
      var onUp = function(){
        void sidebar.offsetWidth;
        document.body.classList.remove('side-resizing');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        try{ localStorage.setItem(SIDE_W_KEY, String(curW)); }catch(err){}
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    handle.addEventListener('dblclick', function(e){
      e.preventDefault();
      var optW = window.computeOptimalSideWidth();
      window.setSidebarWidth(optW, true);
      toast('↔ 已恢复左侧栏最佳最窄宽度（' + optW + 'px，刚好完整展示最长菜单）');
    });

    window.addEventListener('resize', function(){
      var cur = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--side-w'), 10) || 0;
      if(cur) window.setSidebarWidth(cur, false);
    });
  };

  // Re-measure optimal sidebar width after nav renders or zoom changes
  var _origApplyUiZoom = window.applyUiZoom;
  if(typeof _origApplyUiZoom === 'function'){
    window.applyUiZoom = function(pct, silent){
      _origApplyUiZoom(pct, silent);
      setTimeout(function(){
        var cur = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--side-w'), 10) || 0;
        window.setSidebarWidth(cur || window.computeOptimalSideWidth(), false);
      }, 60);
    };
  }

  /* ======================== 2. DELIGHTFUL MICRO-ANIMATIONS & CONFETTI ======================== */
  window.getMotionPref = function(){
    var saved = '';
    try{ saved = localStorage.getItem(MOTION_KEY) || ''; }catch(e){}
    if(saved === 'reduced' || saved === 'full') return saved;
    if(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 'reduced';
    return 'full';
  };

  window.setMotionPref = function(pref, silent){
    var p = pref === 'reduced' ? 'reduced' : 'full';
    try{ localStorage.setItem(MOTION_KEY, p); }catch(e){}
    document.body.setAttribute('data-motion', p);
    if(!silent) toast(p === 'full' ? '✨ 已开启趣味微动效与清零庆祝' : '⚡ 已切换为精简静态模式');
  };

  window.launchConfettiBurst = function(){
    if(window.getMotionPref() === 'reduced') return;
    if(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var old = document.getElementById('v103ConfettiCanvas');
    if(old && old.parentNode) old.parentNode.removeChild(old);
    var cv = document.createElement('canvas');
    cv.id = 'v103ConfettiCanvas';
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var W = window.innerWidth, H = window.innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    document.body.appendChild(cv);
    var ctx = cv.getContext('2d');
    if(!ctx){ cv.remove(); return; }
    ctx.scale(dpr, dpr);

    var colors = ['#3370ff', '#2ba471', '#f59e0b', '#7c5cff', '#e0529c', '#0ea5a4'];
    var parts = [];
    for(var i = 0; i < 46; i++){
      var angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.45;
      var spd = 4.5 + Math.random() * 6.5;
      parts.push({
        x: W * (0.35 + Math.random() * 0.3),
        y: H * 0.42 + (Math.random() - 0.5) * 40,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 2.2,
        w: 6 + Math.random() * 5,
        h: 4 + Math.random() * 4,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.25,
        color: colors[i % colors.length]
      });
    }
    var start = performance.now();
    var duration = 1200;
    function tick(now){
      var t = now - start;
      if(t >= duration){
        try{ cv.remove(); }catch(e){}
        return;
      }
      ctx.clearRect(0, 0, W, H);
      var alpha = t > 850 ? Math.max(0, 1 - (t - 850) / 350) : 1;
      ctx.globalAlpha = alpha;
      for(var j = 0; j < parts.length; j++){
        var p = parts[j];
        p.x += p.vx; p.y += p.vy;
        p.vy += 0.26;
        p.vx *= 0.99;
        p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  };

  // Trigger subtle confetti when Today's remaining tasks transition from >0 to 0!
  var _prevTodayTodo = null;
  function checkTodayZeroMilestone(){
    try{
      var today = todayStr();
      var remTasks = (tasks || []).filter(function(t){ return t && !t.archived && t.status === 'todo' && String(t.date || '') <= today; }).length;
      var remManual = (dailyManual || []).filter(function(m){ return m && !m.done && m.date === today; }).length;
      var totalRem = remTasks + remManual;
      if(_prevTodayTodo !== null && _prevTodayTodo > 0 && totalRem === 0){
        window.launchConfettiBurst();
        toast('🎉 今日待办全部清零，辛苦啦！');
      }
      _prevTodayTodo = totalRem;
    }catch(e){}
  }

  // Smooth subtle view entrance animation when switching tabs
  var _origSetWbTab = window.setWbTab;
  if(typeof _origSetWbTab === 'function'){
    window.setWbTab = function(k){
      var changed = state.wbTab !== k;
      _origSetWbTab(k);
      if(changed && window.getMotionPref() === 'full'){
        var g = document.getElementById('wbGrid');
        if(g){
          g.classList.remove('v103-view-in');
          void g.offsetWidth;
          g.classList.add('v103-view-in');
        }
      }
    };
  }

  // Inject Motion Toggle into Display Settings Modal
  var _origOpenDisplaySettings = window.openDisplaySettingsModal;
  if(typeof _origOpenDisplaySettings === 'function'){
    window.openDisplaySettingsModal = function(){
      _origOpenDisplaySettings();
      var body = document.getElementById('modalBody');
      if(!body || body.querySelector('#v103MotionSec')) return;
      var mp = window.getMotionPref();
      var foot = body.querySelector('.mfoot');
      var sec = document.createElement('div');
      sec.id = 'v103MotionSec';
      sec.innerHTML =
        '<div class="grp-label">4. 趣味微动效与完成庆祝</div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">' +
          '<button class="onboard-step" style="cursor:pointer;text-align:left;' + (mp === 'full' ? 'border-color:var(--brand);background:var(--brand-soft)' : '') + '" onclick="setMotionPref(\'full\');openDisplaySettingsModal()">' +
            '<b style="font-size:13px">✨ 趣味微动效（推荐）</b><span style="font-size:11px;color:var(--ink2)">打勾轻弹、动态天气、今日清零/全员过审礼花</span></button>' +
          '<button class="onboard-step" style="cursor:pointer;text-align:left;' + (mp === 'reduced' ? 'border-color:var(--brand);background:var(--brand-soft)' : '') + '" onclick="setMotionPref(\'reduced\');openDisplaySettingsModal()">' +
            '<b style="font-size:13px">⚡ 精简静态模式</b><span style="font-size:11px;color:var(--ink2)">关闭所有动画与礼花，专注极速办公</span></button>' +
        '</div>';
      if(foot) body.insertBefore(sec, foot);
      else body.appendChild(sec);
    };
  }

  /* ======================== 3. 4-TILE APPEARANCE POPOVER + AI QUICK WIDTHS (B5) ======================== */
  function ensureModePopover(){
    var pop = document.getElementById('v103ModePop');
    if(pop) return pop;
    pop = document.createElement('div');
    pop.id = 'v103ModePop';
    pop.className = 'mode-pop';
    document.body.appendChild(pop);
    document.addEventListener('click', function(e){
      if(!pop.classList.contains('show')) return;
      var btn = document.getElementById('topDarkBtn');
      if(pop.contains(e.target) || (btn && btn.contains(e.target))) return;
      pop.classList.remove('show');
    });
    document.addEventListener('keydown', function(e){
      if(e.key === 'Escape' && pop.classList.contains('show')) pop.classList.remove('show');
    });
    return pop;
  }

  window.openModePopover = function(anchor){
    var pop = ensureModePopover();
    if(pop.classList.contains('show')){ pop.classList.remove('show'); return; }
    var m = state.colorMode || 'light';
    var items = [
      ['light', '☀️ 浅色清爽', '白天高对比'],
      ['eyecare', '🍃 护眼柔光', '低蓝光豆沙绿'],
      ['dark', '🌙 深色夜间', '加班查寝暗色'],
      ['auto', '🖥 跟随系统', '自动同步明暗']
    ];
    pop.innerHTML =
      '<div style="font-size:11.5px;font-weight:700;color:var(--ink2);margin-bottom:7px;display:flex;justify-content:space-between;align-items:center"><span>切换外观护眼模式</span><button class="linkbtn" style="font-size:11px" onclick="document.getElementById(\'v103ModePop\').classList.remove(\'show\');openDisplaySettingsModal()">更多设置 →</button></div>' +
      '<div class="mode-pop-grid">' +
        items.map(function(it){
          return '<button class="mode-tile ' + (m === it[0] ? 'on' : '') + '" onclick="applyColorMode(\'' + it[0] + '\');document.getElementById(\'v103ModePop\').classList.remove(\'show\')"><b>' + it[1] + '</b><span>' + it[2] + '</span></button>';
        }).join('') +
      '</div>';
    var el = anchor || document.getElementById('topDarkBtn');
    if(el){
      var r = el.getBoundingClientRect();
      var left = Math.max(10, Math.min(window.innerWidth - 258, r.right - 248));
      pop.style.left = Math.round(left) + 'px';
      pop.style.top = Math.round(r.bottom + 8) + 'px';
    }
    pop.classList.add('show');
  };

  window.syncAiWidthPresetButtons = function(w){
    var seg = document.getElementById('aiWidthPresetSeg');
    if(!seg) return;
    var cur = Number(w) || parseInt(getComputedStyle(document.documentElement).getPropertyValue('--ai-w'), 10) || 372;
    var active = cur <= 375 ? 340 : (cur <= 490 ? 420 : 560);
    seg.querySelectorAll('.ai-w-btn').forEach(function(b){
      b.classList.toggle('on', Number(b.dataset.w) === active);
    });
  };

  window.setAiQuickWidth = function(w){
    if(typeof window.setAiPaneWidth === 'function'){
      var pane = document.getElementById('aiPane');
      if(pane) pane.style.transition = 'none';
      var actual = window.setAiPaneWidth(w, true);
      if(pane){ void pane.offsetWidth; pane.style.transition = ''; }
      window.syncAiWidthPresetButtons(actual);
      toast('右侧 AI 栏宽度已调整为 ' + actual + 'px');
    }
  };

  /* ======================== 4. STATIC 2026/2027 CN HOLIDAYS + DOMESTIC CITY & WEATHER (A1) ======================== */
  var CN_HOLIDAYS = {
    // 2026 Statutory Holidays & Make-up Workdays (China mainland, zero external network dependency)
    '2026-01-01': { t: 'rest', n: '元旦' }, '2026-01-02': { t: 'rest', n: '元旦' }, '2026-01-03': { t: 'rest', n: '元旦' },
    '2026-01-04': { t: 'work', n: '补班' },
    '2026-02-14': { t: 'work', n: '补班' },
    '2026-02-15': { t: 'rest', n: '春节' }, '2026-02-16': { t: 'rest', n: '除夕' }, '2026-02-17': { t: 'rest', n: '春节' },
    '2026-02-18': { t: 'rest', n: '春节' }, '2026-02-19': { t: 'rest', n: '春节' }, '2026-02-20': { t: 'rest', n: '春节' },
    '2026-02-21': { t: 'rest', n: '春节' }, '2026-02-22': { t: 'rest', n: '春节' }, '2026-02-23': { t: 'rest', n: '春节' },
    '2026-02-28': { t: 'work', n: '补班' },
    '2026-04-04': { t: 'rest', n: '清明' }, '2026-04-05': { t: 'rest', n: '清明' }, '2026-04-06': { t: 'rest', n: '清明' },
    '2026-05-01': { t: 'rest', n: '劳动节' }, '2026-05-02': { t: 'rest', n: '劳动节' }, '2026-05-03': { t: 'rest', n: '劳动节' },
    '2026-05-04': { t: 'rest', n: '劳动节' }, '2026-05-05': { t: 'rest', n: '劳动节' }, '2026-05-09': { t: 'work', n: '补班' },
    '2026-06-19': { t: 'rest', n: '端午' }, '2026-06-20': { t: 'rest', n: '端午' }, '2026-06-21': { t: 'rest', n: '端午' },
    '2026-09-20': { t: 'work', n: '补班' },
    '2026-09-25': { t: 'rest', n: '中秋' }, '2026-09-26': { t: 'rest', n: '中秋' }, '2026-09-27': { t: 'rest', n: '中秋' },
    '2026-10-01': { t: 'rest', n: '国庆' }, '2026-10-02': { t: 'rest', n: '国庆' }, '2026-10-03': { t: 'rest', n: '国庆' },
    '2026-10-04': { t: 'rest', n: '国庆' }, '2026-10-05': { t: 'rest', n: '国庆' }, '2026-10-06': { t: 'rest', n: '国庆' },
    '2026-10-07': { t: 'rest', n: '国庆' }, '2026-10-10': { t: 'work', n: '补班' },
    // 2027 Statutory Holidays & Make-up Workdays
    '2027-01-01': { t: 'rest', n: '元旦' }, '2027-01-02': { t: 'rest', n: '元旦' }, '2027-01-03': { t: 'rest', n: '元旦' },
    '2027-02-05': { t: 'rest', n: '除夕' }, '2027-02-06': { t: 'rest', n: '春节' }, '2027-02-07': { t: 'rest', n: '春节' },
    '2027-02-08': { t: 'rest', n: '春节' }, '2027-02-09': { t: 'rest', n: '春节' }, '2027-02-10': { t: 'rest', n: '春节' },
    '2027-02-11': { t: 'rest', n: '春节' }, '2027-02-14': { t: 'work', n: '补班' },
    '2027-04-03': { t: 'rest', n: '清明' }, '2027-04-04': { t: 'rest', n: '清明' }, '2027-04-05': { t: 'rest', n: '清明' },
    '2027-05-01': { t: 'rest', n: '劳动节' }, '2027-05-02': { t: 'rest', n: '劳动节' }, '2027-05-03': { t: 'rest', n: '劳动节' },
    '2027-05-04': { t: 'rest', n: '劳动节' }, '2027-05-05': { t: 'rest', n: '劳动节' },
    '2027-06-09': { t: 'rest', n: '端午' }, '2027-06-10': { t: 'rest', n: '端午' }, '2027-06-11': { t: 'rest', n: '端午' },
    '2027-09-15': { t: 'rest', n: '中秋' }, '2027-09-16': { t: 'rest', n: '中秋' }, '2027-09-17': { t: 'rest', n: '中秋' },
    '2027-10-01': { t: 'rest', n: '国庆' }, '2027-10-02': { t: 'rest', n: '国庆' }, '2027-10-03': { t: 'rest', n: '国庆' },
    '2027-10-04': { t: 'rest', n: '国庆' }, '2027-10-05': { t: 'rest', n: '国庆' }, '2027-10-06': { t: 'rest', n: '国庆' },
    '2027-10-07': { t: 'rest', n: '国庆' }
  };

  window.getHolidayInfo = function(iso){
    return CN_HOLIDAYS[iso] || null;
  };

  function getUpcomingHolidayPrompt(){
    var today = todayStr();
    for(var offset = 1; offset <= 3; offset++){
      var dStr = addDays(offset);
      var h = CN_HOLIDAYS[dStr];
      if(h && h.t === 'rest'){
        var prev = CN_HOLIDAYS[addDays(offset - 1)];
        if(!prev || prev.t !== 'rest'){
          return { daysLeft: offset, name: h.n, date: dStr };
        }
      }
    }
    return null;
  }

  // Inject holiday badges into Top Calendar Popover & Home Mini Calendar & Activity Calendar
  var _origRenderTopCal = window.renderTopCalPopover;
  if(typeof _origRenderTopCal === 'function'){
    window.renderTopCalPopover = function(){
      _origRenderTopCal();
      var pop = document.getElementById('topCalPopover');
      if(!pop) return;
      pop.querySelectorAll('.tc-cell[data-rich-hover^="day:"]').forEach(function(cell){
        var iso = (cell.getAttribute('data-rich-hover') || '').slice(4);
        var h = CN_HOLIDAYS[iso];
        if(!h) return;
        var dayRow = cell.querySelector('.tc-day span');
        if(dayRow && !dayRow.querySelector('.cal-hol-tag')){
          dayRow.insertAdjacentHTML('beforeend',
            '<span class="cal-hol-tag ' + (h.t === 'rest' ? 'cal-hol-rest' : 'cal-hol-work') + '" title="' + esc(h.n) + '">' + (h.t === 'rest' ? '休' : '班') + '</span>');
        }
      });
    };
  }

  var _origHomeMiniCalHTML = window.homeMiniCalHTML;
  if(typeof _origHomeMiniCalHTML === 'function'){
    window.homeMiniCalHTML = function(){
      var html = _origHomeMiniCalHTML();
      // Inject 休/班 micro-tags onto mc-d cells cleanly
      html = html.replace(/onclick="selectHomeCalDay\('(\d{4}-\d{2}-\d{2})'\)"><span>(\d+)<\/span>/g, function(m, iso, dayNum){
        var h = CN_HOLIDAYS[iso];
        if(!h) return m;
        return 'onclick="selectHomeCalDay(\'' + iso + '\')"><span>' + dayNum + '<i class="cal-hol-tag ' + (h.t === 'rest' ? 'cal-hol-rest' : 'cal-hol-work') + '" style="font-style:normal;font-size:8px;padding:0 2px;margin-left:1px" title="' + esc(h.n) + '">' + (h.t === 'rest' ? '休' : '班') + '</i></span>';
      });
      var upcoming = getUpcomingHolidayPrompt();
      if(upcoming){
        var banner = '<div class="hol-pre-banner">' +
          '<span>🧳 距 <b>' + esc(upcoming.name) + '</b> 假期还有 <b>' + upcoming.daysLeft + ' 天</b>（' + esc(upcoming.date) + '），建议提前摸排学生离返校去向</span>' +
          '<button class="btn btn-soft btn-xs" onclick="state.crmView=\'请销假管理\';setWbTab(\'crm\')">去登记离返校 →</button>' +
        '</div>';
        html = html.replace(/<\/div>\s*$/, banner + '</div>');
      }
      return html;
    };
  }

  var _origActCalHTML = window.activityCalendarHTML;
  if(typeof _origActCalHTML === 'function'){
    window.activityCalendarHTML = function(){
      var html = _origActCalHTML();
      return html.replace(/(data-rich-hover="day:(\d{4}-\d{2}-\d{2})"[\s\S]*?<div class="cal-day"><span>\d+<\/span>)/g, function(m, full, iso){
        var h = CN_HOLIDAYS[iso];
        if(!h) return m;
        return full + '<span class="cal-hol-tag ' + (h.t === 'rest' ? 'cal-hol-rest' : 'cal-hol-work') + '">' + (h.t === 'rest' ? h.n : '班') + '</span>';
      });
    };
  }

  /* ---- Domestic IP City Detection, Permanent Campus City Lock & Enhanced Weather ---- */
  window.detectCampusCityAction = function(fromModal){
    if(IS_MOBILE){
      // Optional admin HTTPS GPS sync (NEVER used on student submit pages!)
      if(!navigator.geolocation){ toast('当前浏览器不支持定位'); return; }
      toast('📍 正在获取当前坐标刷新天气…');
      navigator.geolocation.getCurrentPosition(function(pos){
        if(state.profile) state.profile.lastCoords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        window.fetchWeather(true);
      }, function(){
        toast('未获取定位权限，请手动选择学校所在城市');
      }, { timeout: 6000 });
      return;
    }
    if(!window.wbDesktop || !window.wbDesktop.detectCity){
      toast('自动识别城市仅在桌面客户端可用');
      return;
    }
    var tipEl = document.getElementById('cityDetectStatus');
    if(tipEl) tipEl.textContent = '📡 正在通过国内直连 IP 识别当前城市…';
    window.wbDesktop.detectCity().then(function(res){
      if(!res || !res.ok){
        var err = (res && res.error) || '校园网内网未能自动识别城市，请在下方手动选择并锁定';
        if(tipEl) tipEl.innerHTML = '<span style="color:var(--amber)">' + esc(err) + '</span>';
        else toast(err);
        return;
      }
      var cernetHint = res.isCernet
        ? '（检测到教育网/校园网出口，归属地可能漂移至省会节点，请核对后点击下方「🔒 锁定常驻校区城市」）'
        : '（国内 IP 识别完成，建议点击下方「🔒 锁定常驻校区城市」永久固定）';
      if(fromModal){
        var inp = document.getElementById('cityPickIn');
        if(inp) inp.value = res.city;
        if(tipEl) tipEl.innerHTML = '<span style="color:var(--green)">✓ 识别到：<b>' + esc(res.city) + '</b>（' + esc(res.isp || res.source) + '）' + esc(cernetHint) + '</span>';
      } else {
        if(state.profile && state.profile.cityLocked){
          toast('已锁定常驻校区城市「' + state.profile.city + '」，本次不自动覆盖');
          return;
        }
        state.profile = Object.assign({ name: '老师', role: '本科生带班 · 学院学生会' }, state.profile, { city: res.city });
        window.scheduleSave(false);
        window.fetchWeather(true);
        toast('📍 已自动识别城市：' + res.city + (res.isCernet ? '（校园网出口可点击城市名锁定校区）' : ''));
      }
    });
  };

  window.openCityModal = function(){
    var cur = (state.profile && state.profile.city) || '北京';
    var locked = !!(state.profile && state.profile.cityLocked);
    var hot = ['北京','上海','南京','武汉','成都','西安','广州','深圳','杭州','长沙','合肥','济南','青岛','厦门','沈阳','哈尔滨','郑州','重庆','天津','苏州'];
    openModal('📍 切换并锁定学校常驻城市（纯国内天气直连）',
      '<div class="studio-sec" style="margin-bottom:10px">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
          '<span style="font-size:12px;color:var(--ink2)">校园网 IP 常漂移到省会总出口，推荐一键定位核对后<b>锁定常驻校区城市</b>：</span>' +
          '<button class="btn btn-soft btn-xs" onclick="detectCampusCityAction(true)">📡 自动识别当前城市</button>' +
        '</div>' +
        '<div id="cityDetectStatus" style="font-size:11.5px;margin-top:6px;color:var(--ink3)">当前：<b>' + esc(cur) + '</b> ' + (locked ? '（🔒 已锁定常驻校区，绝不被校园网 IP 漂移覆盖）' : '（未锁定）') + '</div>' +
      '</div>' +
      '<div class="fitem"><label>输入城市名称（纯国内直连，无需翻墙）</label><input class="inp" id="cityPickIn" style="width:100%" value="' + esc(cur) + '" placeholder="如：南京、武汉、西安、合肥" onkeydown="if(event.key===\'Enter\')saveCityAction()"></div>' +
      '<label style="display:flex;align-items:center;gap:7px;margin-top:9px;font-size:12.5px;cursor:pointer"><input type="checkbox" id="cityLockChk" ' + (locked ? 'checked' : 'checked') + '> 🔒 锁定为常驻校区城市（以后启动永不自动飘移改城）</label>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">' +
        hot.map(function(ct){ return '<button class="btn btn-soft btn-xs" onclick="document.getElementById(\'cityPickIn\').value=' + jsArg(ct) + ';saveCityAction()">' + ct + '</button>'; }).join('') +
      '</div>' +
      '<div class="mfoot"><button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="saveCityAction()">保存并刷新国内天气</button></div>'
    );
  };

  window.saveCityAction = function(){
    var c = (document.getElementById('cityPickIn') && document.getElementById('cityPickIn').value || '').trim();
    if(!c){ toast('请输入城市名称'); return; }
    var lock = !!(document.getElementById('cityLockChk') && document.getElementById('cityLockChk').checked);
    state.profile = Object.assign({ name: '老师', role: '本科生带班 · 学院学生会' }, state.profile, { city: c, cityLocked: lock });
    window.scheduleSave(true);
    closeModal();
    window.fetchWeather(true);
    toast(lock ? ('🔒 已锁定常驻校区城市：' + c) : ('已切换城市：' + c));
  };

  window.fetchWeather = function(force){
    var city = (state.profile && state.profile.city) || '北京';
    var cacheKey = 'wb_weather_cache_v103_' + city;
    if(!force){
      try{
        var cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        if(cached && cached.ts && (Date.now() - cached.ts < 30 * 60 * 1000) && cached.data){
          state.weather = { loading: false, city: city, data: cached.data, error: '' };
          if(curScreen === 'wb' && state.wbTab === 'overview') renderWB();
          return;
        }
      }catch(e){}
    }
    state.weather = { loading: true, city: city, data: state.weather && state.weather.data, error: '' };
    if(curScreen === 'wb' && state.wbTab === 'overview') renderWB();

    var onDone = function(res){
      if(res && res.ok){
        state.weather = { loading: false, city: res.city || city, data: res, error: '' };
        try{ localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data: res })); }catch(e){}
      } else {
        state.weather = { loading: false, city: city, data: state.weather && state.weather.data, error: (res && res.error) || '天气获取失败' };
      }
      if(curScreen === 'wb' && state.wbTab === 'overview') renderWB();
    };

    if(window.wbDesktop && window.wbDesktop.getWeather){
      window.wbDesktop.getWeather(city, { force: !!force }).then(onDone).catch(function(){ onDone({ ok: false, error: '当前离线或天气服务暂不可用' }); });
      return;
    }
    if(IS_MOBILE && state.remoteToken){
      fetch('/api/weather?city=' + encodeURIComponent(city) + (force ? '&force=1' : ''), {
        headers: { 'Authorization': 'Bearer ' + state.remoteToken }
      }).then(function(r){ return r.json(); }).then(onDone).catch(function(){ onDone({ ok: false, error: '未能从电脑代理获取天气' }); });
      return;
    }
    onDone({ ok: false, error: '离线单页版请在桌面端连接网络获取纯国内实时天气' });
  };

  function findOutdoorConflicts(weatherData){
    if(!weatherData || !Array.isArray(weatherData.daily) || !weatherData.daily.length) return [];
    var OUTDOOR_RE = /运动会|军训|操场|田径场|户外|团建|外场|广场|越野|徒步|游园|室外|志愿服务|义诊|摆摊/;
    var dayMap = {};
    weatherData.daily.slice(0, 3).forEach(function(d){
      if(!d || !d.date) return;
      var bad = /暴雨|雷|冰雹|台风|暴雪|冻雨/.test(d.desc || '') ? 'red' : (/雨|雪|雾|霾/.test(d.desc || '') ? 'yellow' : 'green');
      dayMap[d.date] = { level: bad, desc: d.desc, icon: d.icon };
    });
    var hits = [];
    (activities || []).forEach(function(a){
      if(!a || a.archived) return;
      var text = (a.title || '') + ' ' + (a.location || '') + ' ' + (a.summary || '');
      if(!OUTDOOR_RE.test(text)) return;
      var dt = a.eventDate || a.deadline;
      if(dt && dayMap[dt] && dayMap[dt].level !== 'green'){
        hits.push({ actId: a.id, title: a.title, date: dt, wx: dayMap[dt] });
      }
    });
    return hits;
  }

  window.homeWeatherHTML = function(){
    var w = state.weather || {};
    var city = (state.profile && state.profile.city) || w.city || '北京';
    var locked = !!(state.profile && state.profile.cityLocked);
    if(w.data){
      var d = w.data;
      var wxCls = 'wx-' + (d.weatherType || 'cloud');
      var aqiHtml = '';
      if(Number(d.aqi) > 0){
        var aCls = d.aqi <= 100 ? 'good' : (d.aqi < 150 ? 'mod' : 'bad');
        aqiHtml = '<span class="wx-aqi ' + aCls + '" title="实时空气质量指数">AQI ' + d.aqi + (d.aqiLabel ? (' ' + esc(d.aqiLabel)) : '') + '</span>';
      }
      var fore = (d.daily || []).slice(0, 3).map(function(x, i){
        var lb = i === 0 ? '今' : (i === 1 ? '明' : '后');
        return '<span class="w-day">' + lb + ' ' + x.icon + ' ' + x.min + '°/' + x.max + '°</span>';
      }).join('');

      var alerts = Array.isArray(d.extremeAlerts) ? d.extremeAlerts : [];
      var alarmHtml = '';
      if(alerts.length){
        var topA = alerts[0];
        alarmHtml = '<div class="wx-alarm lvl-' + (topA.level === 'yellow' ? 'yellow' : 'red') + '">' +
          '<span>⚠️ <b>' + esc(topA.title) + '</b>：' + esc(topA.detail) + '</span>' +
          '<button class="btn btn-pri btn-xs" onclick="copyText(state.weather.data.safetyNoticeDraft,\'已复制极端天气班级安全提醒文案，可直接粘贴发群！\')">📢 复制班级安全提醒</button>' +
        '</div>';
      }

      var outdoorHits = findOutdoorConflicts(d);
      var outdoorHtml = '';
      if(outdoorHits.length){
        outdoorHtml = '<div class="wx-outdoor-bar"><span>☂️ <b>未来 3 日户外活动天气提醒：</b></span>' +
          outdoorHits.map(function(it){
            var badge = it.wx.level === 'red' ? '🔴' : '🟡';
            return '<button class="btn btn-gho btn-xs" onclick="setWbTab(\'act:' + it.actId + '\')">' + badge + ' ' + esc(it.title.slice(0, 14)) + '（' + it.date.slice(5) + ' ' + it.wx.icon + esc(it.wx.desc) + '）</button>';
          }).join('') +
        '</div>';
      }

      return '<div class="weather-strip">' +
        '<div class="w-main">' +
          '<div class="w-ic ' + wxCls + '">' + d.icon + '</div>' +
          '<div class="w-temp">' + d.temp + '°C</div>' +
          '<div class="w-meta"><div><span class="w-city" title="点击切换或锁定常驻校区城市" onclick="openCityModal()">' + (locked ? '🔒 ' : '📍 ') + esc(d.city || city) + '</span><b>' + esc(d.desc) + '</b>' + aqiHtml + '</div>' +
            '<div>湿度 ' + d.hum + '% · ' + (d.windPower ? ('风力 ' + d.windPower + '级') : ('风速 ' + d.wind + 'km/h')) + (d.uv ? (' · 紫外线' + esc(d.uv)) : '') + '</div></div>' +
        '</div>' +
        '<div class="w-fore">' + fore +
          '<button class="op-btn" title="复制今日天气温馨提醒发班级群" onclick="copyText(state.weather.data.safetyNoticeDraft,\'已复制天气安全提醒文案\')">📢</button>' +
          '<button class="op-btn" title="刷新国内实时天气" onclick="fetchWeather(true)">⟳</button>' +
        '</div>' +
        '<div class="w-tip"><span>💡 ' + esc(d.tip || '天气平稳') + '</span><span style="color:var(--ink3);flex:none">' + (w.loading ? '更新中…' : ((d.source === 'tencent' ? '国内直连 · ' : '') + '更新 ' + esc(d.updatedAt || ''))) + '</span></div>' +
        alarmHtml + outdoorHtml +
      '</div>';
    }
    return '<div class="weather-strip">' +
      '<div class="w-main"><div class="w-ic">🌤️</div><div class="w-meta"><span class="w-city" onclick="openCityModal()">' + (locked ? '🔒 ' : '📍 ') + esc(city) + '</span>' +
        (w.loading ? '正在连接国内实时天气…' : esc(w.error || '点击右侧按钮加载今日天气')) + '</div></div>' +
      '<div style="display:flex;gap:6px"><button class="btn btn-gho btn-xs dt-only" onclick="detectCampusCityAction(false)">📡 识别城市</button><button class="btn btn-soft btn-xs" onclick="fetchWeather(true)">刷新天气</button></div></div>';
  };

  /* ======================== 5. ASYNC SAVE WITH _rev (B1) + MOBILE SSE (B4) + ATTACHMENT TICKET (B3) ======================== */
  window.__wbRev = 0;

  var _origApplyStored = window.applyStored;
  if(typeof _origApplyStored === 'function'){
    window.applyStored = function(d){
      if(d && Number.isFinite(Number(d._rev))) {
        window.__wbRev = Math.max(window.__wbRev, Number(d._rev));
      }
      var res = _origApplyStored(d);
      try{
        var td = todayStr();
        _prevTodayTodo = (tasks || []).filter(function(t){ return t && !t.archived && t.status === 'todo' && String(t.date || '') <= td; }).length +
                         (dailyManual || []).filter(function(m){ return m && !m.done && m.date === td; }).length;
      }catch(e){}
      return res;
    };
  }

  // Upgrade desktop debounced save to async wbDesktop.saveDataAsync with baseRev conflict merge
  var _asyncSaveTimer = null;
  var _asyncPending = null;
  var _asyncLastStr = '';

  function doAsyncDesktopWrite(payload, str){
    if(!window.wbDesktop || typeof window.wbDesktop.saveDataAsync !== 'function'){
      return false;
    }
    window.wbDesktop.saveDataAsync(payload, window.__wbRev).then(function(res){
      if(!res || !res.ok) return;
      if(Number.isFinite(Number(res.rev))) window.__wbRev = Math.max(window.__wbRev, Number(res.rev));
      _asyncLastStr = str;
      window.__v110SaveCount = (window.__v110SaveCount || 0) + 1;
      // If background student mobile upload happened during 400ms debounce, merge cleanly without disturbing user!
      if(res.mergedFromDisk && res.mergedData){
        applyStored(res.mergedData);
        if(curScreen === 'wb' && !(document.getElementById('appModal') && document.getElementById('appModal').classList.contains('show'))){
          renderWB();
        }
      }
    }).catch(function(){});
    return true;
  }

  var _origScheduleSave = window.scheduleSave;
  window.scheduleSave = function(immediate){
    checkTodayZeroMilestone();
    if(IS_MOBILE) return;
    if(!(window.wbDesktop && typeof window.wbDesktop.saveDataAsync === 'function')){
      if(typeof _origScheduleSave === 'function') _origScheduleSave(immediate);
      return;
    }
    var payload = collectState();
    payload._rev = window.__wbRev;
    var str = '';
    try{ str = JSON.stringify(payload); }catch(e){ return; }
    if(str === _asyncLastStr && !_asyncPending) return;
    _asyncPending = { payload: payload, str: str };
    clearTimeout(_asyncSaveTimer);
    if(immediate){
      var p0 = _asyncPending; _asyncPending = null;
      doAsyncDesktopWrite(p0.payload, p0.str);
      return;
    }
    _asyncSaveTimer = setTimeout(function(){
      if(!_asyncPending) return;
      var p1 = _asyncPending; _asyncPending = null;
      if(p1.str !== _asyncLastStr) doAsyncDesktopWrite(p1.payload, p1.str);
    }, 380);
  };
  window.saveState = function(immediate){ window.scheduleSave(immediate === true); };

  // Upgrade mobile attachment preview to 30s single-use/Range-friendly ticket (zero URL Bearer token exposure!)
  var _origOpenAtt = window.openAttachmentItem;
  window.openAttachmentItem = function(relPath, origName){
    if(!relPath){ toast('无附件记录'); return; }
    if(IS_MOBILE){
      if(!state.remoteToken){ toast('请先登录远程工作台'); return; }
      fetch('/api/attachment-ticket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + state.remoteToken },
        body: JSON.stringify({ rel: relPath, name: origName || relPath })
      }).then(function(r){ return r.json(); }).then(function(res){
        if(!res || !res.ok || !res.ticket){ toast((res && res.error) || '获取附件临时票据失败'); return; }
        var url = '/api/attachment/' + encodeURIComponent(relPath) + '?ticket=' + encodeURIComponent(res.ticket) + '&name=' + encodeURIComponent(origName || relPath);
        window.open(url, '_blank');
      }).catch(function(){ toast('网络异常，无法打开附件'); });
      return;
    }
    if(typeof _origOpenAtt === 'function') _origOpenAtt(relPath, origName);
  };

  // Mobile SSE real-time push + ETag-friendly refresh (pauses re-render while modal is open!)
  var _mobileLastEtag = '';
  window.startMobileSseStream = function(){
    if(!IS_MOBILE || !state.remoteToken) return;
    if(!(state.weather && state.weather.data && state.weather.data.ok)){
      window.fetchWeather(false);
    }
    if(typeof EventSource === 'undefined') return;
    if(_mobileSse){ try{ _mobileSse.close(); }catch(e){} _mobileSse = null; }
    try{
      var es = new EventSource('/api/events?token=' + encodeURIComponent(state.remoteToken));
      es.addEventListener('update', function(){
        var modalOpen = document.getElementById('appModal') && document.getElementById('appModal').classList.contains('show');
        if(modalOpen){
          _mobileSsePendingRefresh = true;
          return;
        }
        window.refreshMobile(false);
      });
      es.onerror = function(){
        // Browser auto-reconnects; fallback interval remains active as safety net
      };
      _mobileSse = es;
    }catch(e){}
  };

  var _origCloseModal = window.closeModal;
  if(typeof _origCloseModal === 'function'){
    window.closeModal = function(){
      _origCloseModal();
      if(IS_MOBILE && _mobileSsePendingRefresh){
        _mobileSsePendingRefresh = false;
        window.refreshMobile(false);
      }
    };
  }

  var _origRefreshMobile = window.refreshMobile;
  if(typeof _origRefreshMobile === 'function'){
    window.refreshMobile = function(showToast){
      if(!state.remoteToken){ showRemoteGate(''); return; }
      if(!showToast && document.getElementById('appModal') && document.getElementById('appModal').classList.contains('show')){
        _mobileSsePendingRefresh = true;
        return;
      }
      var headers = { 'Authorization': 'Bearer ' + state.remoteToken };
      if(!showToast && _mobileLastEtag) headers['If-None-Match'] = _mobileLastEtag;
      fetch('/api/state', { headers: headers, cache: 'no-store' }).then(function(r){
        if(r.status === 304) return { notModified: true };
        if(r.status === 401){
          state.remoteToken = '';
          try{ sessionStorage.removeItem('wb_remote_token'); }catch(e){}
          showRemoteGate('会话已过期或电脑端已断开连接，请重新输入口令');
          return null;
        }
        var et = r.headers.get('ETag');
        if(et) _mobileLastEtag = et;
        return r.json();
      }).then(function(res){
        if(!res || res.notModified || !res.ok) return;
        state.mobileAllowWrite = !!res.allowWrite;
        state.mobileAllowIdCard = !!res.allowIdCardRemote;
        applyMobilePermissions();
        if(res.data) applyStored(res.data);
        if(curScreen === 'wb') renderWB();
        if(showToast) toast('已同步办公室电脑最新数据');
        if(!_mobileSse) window.startMobileSseStream();
      }).catch(function(){
        var meta = document.getElementById('wbMeta');
        if(meta) meta.textContent = '连接办公室电脑失败 · 请确认办公室工作台正在运行';
      });
    };
  }

  /* ======================== 6. ACTIVITY REVIEW TURBO FLOW (B7) + DUAL PRE-AUDITOR (N1) ======================== */
  window.openInlineSubPreview = function(absPath, title){
    if(!window.wbDesktop || !window.wbDesktop.previewSubmissionFile){
      if(typeof window.openSubmissionFileAction === 'function') window.openSubmissionFileAction(absPath);
      return;
    }
    openModal('👁 应用内快速预览 · ' + (title || '学生材料'), '<div class="empty-hint" style="padding:26px">正在读取文件内容…</div>', true);
    window.wbDesktop.previewSubmissionFile(absPath).then(function(res){
      if(!res || !res.ok){
        openModal('预览失败', '<div class="empty-hint">' + esc((res && res.error) || '无法读取该文件') + '</div>');
        return;
      }
      var body = '';
      if(res.kind === 'image'){
        body = '<img class="inline-prev-img" src="' + res.dataUrl + '" alt="材料图片预览">';
      } else if(res.kind === 'text'){
        body = (res.warning ? '<div class="note-bar" style="margin-top:0;margin-bottom:8px">⚠️ ' + esc(res.warning) + '</div>' : '') +
          '<div class="inline-prev-txt">' + esc(res.text || '（文档正文为空）') + (res.truncated ? '\n\n……（正文较长，已截断前 12,000 字，完整查看请点下方用系统软件打开）' : '') + '</div>';
      } else {
        body = '<div class="empty-hint" style="padding:24px">' + esc(res.reason || '暂不支持内嵌预览此格式') + '</div>';
      }
      body += '<div class="mfoot">' +
        '<span style="font-size:11.5px;color:var(--ink3);margin-right:auto">' + esc(res.name || '') + (res.size ? (' · ' + formatFileSize(res.size)) : '') + '</span>' +
        '<button class="btn btn-soft btn-sm" onclick="openSubmissionFileAction(' + jsArg(absPath) + ')">📂 用系统默认程序打开</button>' +
        '<button class="btn btn-pri btn-sm" onclick="closeModal()">关闭</button>' +
      '</div>';
      openModal('👁 秒看预览 · ' + (res.name || title || ''), body, true);
    });
  };

  window.runPreAuditParticipantAction = function(actId, stuId, useAi){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    var part = a.participantsList.find(function(p){ return p.stuId === stuId; }); if(!part) return;
    if(!window.wbDesktop || !window.wbDesktop.preAuditParticipant){
      toast('双引擎自动预审仅在桌面客户端可用');
      return;
    }
    var key = actId + ':' + stuId;
    _preAuditCache[key] = { loading: true, useAi: !!useAi };
    renderWB();
    window.wbDesktop.preAuditParticipant(a, part, !!useAi).then(function(res){
      if(!res || !res.ok){
        delete _preAuditCache[key];
        renderWB();
        toast('预审失败：' + ((res && res.error) || ''));
        return;
      }
      _preAuditCache[key] = res;
      renderWB();
      toast(res.badge + '（' + part.n + '）');
    });
  };

  window.batchOfflinePreAuditAction = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    if(!window.wbDesktop || !window.wbDesktop.preAuditParticipant){ toast('仅桌面端支持本地离线体检'); return; }
    ensureActivityStudioData(a);
    var targets = a.participantsList.filter(function(p){ return p && (p.reviewStatus === 'pending' || (p.files && p.files.some(function(f){ return !f.archivedOld; }))); });
    if(!targets.length){ toast('当前没有已交材料的参选同学'); return; }
    toast('🩺 正在对 ' + targets.length + ' 名同学的材料进行离线 6 维体检…');
    Promise.all(targets.map(function(p){
      return window.wbDesktop.preAuditParticipant(a, p, false).then(function(res){
        if(res && res.ok) _preAuditCache[actId + ':' + p.stuId] = res;
      }).catch(function(){});
    })).then(function(){
      renderWB();
      toast('🩺 已完成全部 ' + targets.length + ' 名同学的 6 维离线体检！');
    });
  };

  window.batchApprovePendingAction = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    var pendings = a.participantsList.filter(function(p){ return p && p.reviewStatus === 'pending'; });
    if(!pendings.length){ toast('当前没有「待审核」状态的学生'); return; }
    window.uiConfirm({
      title: '一键批量通过待审学生',
      message: '确认将当前 ' + pendings.length + ' 位「待审核」同学全部标记为「✅ 审核通过」，并将其提交文件自动移入「02_审核通过」文件夹？',
      okText: '确认批量通过 (' + pendings.length + '人)'
    }).then(function(ok){
      if(!ok) return;
      var jobs = pendings.map(function(p){
        p.reviewStatus = 'approved';
        p.reviewNote = '';
        p.reviewedAt = new Date().toISOString();
        if(window.wbDesktop && window.wbDesktop.reviewSubmission && p.files && p.files.length){
          return window.wbDesktop.reviewSubmission(a, p, 'approved').then(function(r){
            if(r && r.ok && r.participant) Object.assign(p, r.participant);
          }).catch(function(){});
        }
        return Promise.resolve();
      });
      Promise.all(jobs).then(function(){
        window.scheduleSave(true);
        renderWB();
        var allDone = a.participantsList.length > 0 && a.participantsList.every(function(p){ return p.reviewStatus === 'approved'; });
        if(allDone) window.launchConfettiBurst();
        toast('✅ 已批量审核通过 ' + pendings.length + ' 名同学！' + (allDone ? ' 🎉 全员已齐备通过！' : ''));
      });
    });
  };

  // Live naming template preview on every keystroke + insert token at cursor position (B7)
  window.liveUpdateNamingPreview = function(actId, val){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    a.collection.namingTemplate = val;
    window.scheduleSave(false);
    var prevEl = document.getElementById('actNamingPrev_' + actId);
    if(prevEl){
      var slots = a.collection.materialSlots || ['材料'];
      var tpl = val || (slots.length > 1 ? '{班级}_{学号}_{姓名}_{材料项}' : '{班级}_{学号}_{姓名}_{活动名}');
      if(slots.length > 1 && tpl.indexOf('{材料项}') < 0) tpl += '_{材料项}';
      var sampleStu = students[0] || { grade: '2024级', cls: '计科2401', sid: '2024010101', n: '林致远', dorm: '梅园3栋-412-1号床' };
      var map = {
        '{年级}': sampleStu.grade || '2024级', '{班级}': sampleStu.cls || '计科2401', '{学号}': sampleStu.sid || '2024010101',
        '{姓名}': sampleStu.n || '林致远', '{宿舍}': sampleStu.dorm || '梅园3栋-412',
        '{活动名}': String(a.title || '活动').replace(/[\\/:*?"<>|]/g, '_').slice(0, 20),
        '{材料项}': slots[0] || '材料', '{提交日期}': todayStr(), '{序号}': '01', '{原文件名}': '原文件'
      };
      var out = tpl;
      Object.keys(map).forEach(function(k){ out = out.split(k).join(map[k]); });
      out = out.replace(/([_\-\+]){2,}/g, '$1').replace(/^[_\-\+\s]+|[_\-\+\s]+$/g, '');
      prevEl.textContent = (out || '规范文件名') + '.docx';
    }
  };

  window.appendActNamingToken = function(actId, tok){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    var inp = document.getElementById('actNamingTplIn_' + actId);
    if(inp){
      var start = typeof inp.selectionStart === 'number' ? inp.selectionStart : inp.value.length;
      var end = typeof inp.selectionEnd === 'number' ? inp.selectionEnd : inp.value.length;
      var before = inp.value.slice(0, start);
      var after = inp.value.slice(end);
      var sepBefore = before && !/[_\-\+\s]$/.test(before) ? '_' : '';
      var sepAfter = after && !/^[_\-\+\s]/.test(after) ? '_' : '';
      var nextVal = before + sepBefore + tok + sepAfter + after;
      inp.value = nextVal;
      var pos = (before + sepBefore + tok).length;
      inp.focus();
      try{ inp.setSelectionRange(pos, pos); }catch(e){}
      window.liveUpdateNamingPreview(actId, nextVal);
      return;
    }
    var cur = String(a.collection.namingTemplate || '').trim();
    a.collection.namingTemplate = cur ? (cur + '_' + tok) : tok;
    window.scheduleSave(false);
    renderWB();
  };

  // Upgrade rejection modal with 1-click quick rejection reason chips + confetti on 100% approved!
  var _origReviewPart = window.reviewActParticipant;
  window.reviewActParticipant = function(actId, stuId, targetStatus, presetReason){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    var part = a.participantsList.find(function(p){ return p.stuId === stuId; }); if(!part) return;

    var doCommit = function(note){
      var wasAllApproved = a.participantsList.length > 0 && a.participantsList.every(function(p){ return p.reviewStatus === 'approved'; });
      part.reviewStatus = targetStatus;
      part.reviewNote = note;
      part.reviewedAt = new Date().toISOString();
      var finish = function(moved){
        window.scheduleSave(true);
        renderWB();
        var nowAllApproved = a.participantsList.length > 0 && a.participantsList.every(function(p){ return p.reviewStatus === 'approved'; });
        if(!wasAllApproved && nowAllApproved){
          window.launchConfettiBurst();
          toast('🎉 太棒了！「' + a.title.slice(0, 14) + '」全部 ' + a.participantsList.length + ' 名参选同学已 100% 审核通过！');
          return;
        }
        var msg = targetStatus === 'approved'
          ? ('✅ 已审核通过：' + part.n + (moved ? '（' + moved + ' 份文件已自动移入 02_审核通过）' : ''))
          : (targetStatus === 'rejected'
            ? ('🔁 已退回修改：' + part.n + (moved ? '（旧稿已自动移入 03_已退回旧稿）' : ''))
            : ('已恢复待审：' + part.n));
        toast(msg);
      };
      if(window.wbDesktop && window.wbDesktop.reviewSubmission && part.files && part.files.length){
        window.wbDesktop.reviewSubmission(a, part, targetStatus).then(function(res){
          if(res && res.ok && res.participant) Object.assign(part, res.participant);
          finish((res && res.moved) || 0);
        });
      } else {
        finish(0);
      }
    };

    if(targetStatus === 'rejected'){
      var chips = ['缺本人签字页', '证件照底色/尺寸不符', '表格漏填学号或姓名', '照片/扫描件模糊不清', '文件格式不符要求', '内容残留空白模板占位词'];
      var cached = _preAuditCache[actId + ':' + stuId];
      var initVal = presetReason || (cached && cached.suggestedNote) || part.reviewNote || '';
      openModal('🔁 退回修改 · ' + part.n,
        '<div style="font-size:12.5px;color:var(--ink2);margin-bottom:8px">点选高频原因快速填入，或直接编辑退回意见（学生扫码即可查看并重新提交）：</div>' +
        '<div class="rej-chips">' +
          chips.map(function(c){
            return '<button type="button" class="rej-chip" onclick="appendRejChipText(' + jsArg(c) + ')">+ ' + esc(c) + '</button>';
          }).join('') +
        '</div>' +
        '<textarea class="txta" id="v103RejReasonIn" rows="3" placeholder="请输入退回修改意见…">' + esc(initVal) + '</textarea>' +
        '<div class="mfoot"><button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-danger" id="v103RejOkBtn">确认退回并归入旧稿仓</button></div>'
      );
      setTimeout(function(){
        var btn = document.getElementById('v103RejOkBtn');
        var ta = document.getElementById('v103RejReasonIn');
        if(ta) ta.focus();
        if(btn) btn.onclick = function(){
          var val = (ta && ta.value || '').trim() || '材料不符合要求，请修改后重新提交';
          closeModal();
          doCommit(val);
        };
      }, 20);
      return;
    }
    doCommit(targetStatus === 'approved' ? '' : (part.reviewNote || ''));
  };

  window.appendRejChipText = function(chip){
    var ta = document.getElementById('v103RejReasonIn');
    if(!ta) return;
    var cur = ta.value.trim();
    if(cur.indexOf(chip) >= 0) return;
    ta.value = cur ? (cur + '；' + chip) : chip;
    ta.focus();
  };

  // Guard savePickedParticipants if unchecking any student who already submitted files!
  var _origSavePicked = window.savePickedParticipants;
  window.savePickedParticipants = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    var checkedIds = {};
    document.querySelectorAll('#ppListWrap .pp-chk:checked').forEach(function(c){ checkedIds[c.value] = true; });
    var droppedSubmitted = a.participantsList.filter(function(p){
      return p && !checkedIds[p.stuId] && Array.isArray(p.files) && p.files.some(function(f){ return f && !f.archivedOld; });
    });
    if(droppedSubmitted.length){
      window.uiConfirm({
        title: '确认移出已交材料学生？',
        message: '您取消勾选了 ' + droppedSubmitted.length + ' 位已提交过材料的同学（' + droppedSubmitted.slice(0, 4).map(function(p){ return p.n; }).join('、') + '）。移出后他们将不再显示在本活动审核列表中（磁盘原件不会被删）。确认继续吗？',
        okText: '确认移出',
        danger: true
      }).then(function(ok){
        if(ok && typeof _origSavePicked === 'function') _origSavePicked(actId);
      });
      return;
    }
    if(typeof _origSavePicked === 'function') _origSavePicked(actId);
  };

  // Enhance activitySubmissionStudioHTML with Batch Approve, Batch Pre-Audit, Inline Preview, Pre-Audit Box & Live Naming Preview
  var _origStudioHtml = window.activitySubmissionStudioHTML;
  if(typeof _origStudioHtml === 'function'){
    window.activitySubmissionStudioHTML = function(a){
      var res = _origStudioHtml(a);
      if(!res || res.fallbackToLegacy) return res;
      var h = res.html;
      // 1. Live oninput naming preview
      h = h.replace(
        'onchange="updateActCollectField(\'' + a.id + '\',\'namingTemplate\',this.value)"',
        'oninput="liveUpdateNamingPreview(\'' + a.id + '\',this.value)" onchange="updateActCollectField(\'' + a.id + '\',\'namingTemplate\',this.value)"'
      );
      h = h.replace('<div class="tpl-preview">✨ 规范命名预览：<b>', '<div class="tpl-preview">✨ 规范命名预览：<b id="actNamingPrev_' + a.id + '">');

      // 2. Add Batch Approve & Batch Offline Pre-Audit buttons to participant toolbar
      var pendingCnt = (a.participantsList || []).filter(function(p){ return p && p.reviewStatus === 'pending'; }).length;
      h = h.replace(
        '📦 打包已通过材料 ZIP</button>',
        '📦 打包已通过材料 ZIP</button>' +
        (pendingCnt ? '<button class="btn btn-green btn-xs" onclick="batchApprovePendingAction(\'' + a.id + '\')">✅ 一键通过待审 (' + pendingCnt + ')</button>' : '') +
        '<button class="btn btn-soft btn-xs dt-only" onclick="batchOfflinePreAuditAction(\'' + a.id + '\')">🩺 一键离线体检全部材料</button>'
      );

      // 3. Add Inline Preview button next to each file's "打开审查" button
      h = h.replace(/<button class="btn btn-gho btn-xs dt-only" onclick="openSubmissionFileAction\(([^)]+)\)">打开审查<\/button>/g, function(m, arg){
        return '<button class="btn btn-soft btn-xs dt-only" onclick="openInlineSubPreview(' + arg + ')">👁 秒看</button>' + m;
      });

      // 4. Add per-participant Pre-Audit button & inline Pre-Audit result box
      (a.participantsList || []).forEach(function(p){
        if(!p || !p.stuId) return;
        var activeFiles = (p.files || []).filter(function(f){ return f && !f.archivedOld && !f.clearedFromDisk; });
        var btnAnchor = 'onclick="reviewActParticipant(\'' + a.id + '\',' + jsArg(p.stuId) + ',\'approved\')">✅ 通过</button>';
        if(activeFiles.length){
          var paBtn = '<button class="btn btn-soft btn-xs dt-only" title="6维离线快速体检（查空白/模板占位词/错交他人）" onclick="runPreAuditParticipantAction(\'' + a.id + '\',' + jsArg(p.stuId) + ',false)">🩺 预审</button>';
          h = h.replace(btnAnchor, paBtn + btnAnchor);
        }
        var pa = _preAuditCache[a.id + ':' + p.stuId];
        if(pa){
          var paBox = '';
          if(pa.loading){
            paBox = '<div class="preaudit-box">⏳ 正在' + (pa.useAi ? '经隐私防火墙调用 AI 深度合规预审' : '执行 6 维本地离线体检') + '…</div>';
          } else {
            paBox = '<div class="preaudit-box lvl-' + esc(pa.level || 'yellow') + '">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">' +
                '<b>' + esc(pa.badge || '预审结果') + (pa.summary ? (' · ' + esc(pa.summary)) : '') + '</b>' +
                '<span style="display:flex;gap:5px;flex-wrap:wrap">' +
                  (pa.engine !== 'hybrid' ? '<button class="btn btn-purple btn-xs" onclick="runPreAuditParticipantAction(\'' + a.id + '\',' + jsArg(p.stuId) + ',true)">✨ AI 合规复审</button>' : '') +
                  (pa.suggestedNote ? '<button class="btn btn-danger btn-xs" onclick="reviewActParticipant(\'' + a.id + '\',' + jsArg(p.stuId) + ',\'rejected\',' + jsArg(pa.suggestedNote) + ')">用此意见退回</button>' : '') +
                '</span>' +
              '</div>' +
              (pa.issues && pa.issues.length ? '<ul style="margin:4px 0 0 16px;font-size:11.5px">' + pa.issues.map(function(is){ return '<li>' + esc(is) + '</li>'; }).join('') + '</ul>' : '<div style="font-size:11.5px;color:var(--green);margin-top:2px">未发现空白表、模板残留或错交他人文件等常见异常</div>') +
              (pa.aiNotice ? '<div style="font-size:11px;color:var(--ink3);margin-top:3px">ℹ️ ' + esc(pa.aiNotice) + '</div>' : '') +
              (pa.privacyReport ? '<div class="ai-privacy-badge">' + esc(pa.privacyReport.summary) + '</div>' : '') +
            '</div>';
          }
          // Insert preaudit box right above part-files of this participant
          var marker = 'onclick="removeActParticipant(\'' + a.id + '\',' + jsArg(p.stuId) + ')">移出</button></div></div>';
          h = h.replace(marker, marker + paBox);
        }
      });

      res.html = h;
      return res;
    };
  }

  /* ======================== 7. AI COPILOT v1.2 TOOLS (B7) + PRIVACY SHIELD BADGE (B2) ======================== */
  var _origDescribeAi = window.describeCopilotAction;
  if(typeof _origDescribeAi === 'function'){
    window.describeCopilotAction = function(act){
      var t = act && act.tool, a = (act && act.args) || {};
      if(t === 'configure_collection'){
        return {
          kind: 'mod', badge: '配置收件通道',
          title: '配置活动「' + (a.activityTitle || '') + '」手机收件',
          detail: [
            typeof a.enabled === 'boolean' ? (a.enabled ? '开启收件' : '关闭收件') : '',
            Array.isArray(a.slots) && a.slots.length ? ('材料项：' + a.slots.join('、')) : '',
            a.maxFileSizeMB ? ('上限 ' + a.maxFileSizeMB + 'MB') : '',
            a.namingTemplate ? ('命名：' + a.namingTemplate) : '',
            a.expireAt ? ('截止 ' + a.expireAt) : ''
          ].filter(Boolean).join(' ｜ ') || '更新收件设置'
        };
      }
      if(t === 'manage_participants'){
        return {
          kind: a.mode === 'remove' ? 'mod' : 'add', badge: a.mode === 'remove' ? '移除参选' : '添加参选',
          title: (a.mode === 'remove' ? '移出' : '添加') + '活动「' + (a.activityTitle || '') + '」参选名单',
          detail: [
            Array.isArray(a.classes) && a.classes.length ? ('班级：' + a.classes.join('、')) : '',
            Array.isArray(a.names) && a.names.length ? ('学生：' + a.names.join('、')) : ''
          ].filter(Boolean).join(' ｜ ') || '按条件更新参选池'
        };
      }
      if(t === 'draft_review_feedback'){
        return {
          kind: 'mod', badge: '审核意见',
          title: '为「' + (a.studentName || '') + '」登记审核意见',
          detail: '活动：' + (a.activityTitle || '') + ' ｜ 意见：' + (a.reviewNote || '')
        };
      }
      if(t === 'reapply_naming_rule'){
        return {
          kind: 'mod', badge: '重命名规范',
          title: '更新活动「' + (a.activityTitle || '') + '」文件命名模板',
          detail: '新模板：' + (a.namingTemplate || '') + '（确认后将同步重命名在盘已交文件）'
        };
      }
      if(t === 'prepare_approved_pack'){
        return {
          kind: 'add', badge: '打包导出',
          title: '打包导出「' + (a.activityTitle || '') + '」审核通过材料 ZIP',
          detail: '确认后将弹出保存位置并打包所有已通过学生规范材料 + 审核汇总台账 .xlsx'
        };
      }
      return _origDescribeAi(act);
    };
  }

  var _origExecAi = window.executeCopilotAction;
  if(typeof _origExecAi === 'function'){
    window.executeCopilotAction = function(act){
      var t = act && act.tool, a = (act && act.args) || {};
      var findAct = function(kw){
        var s = String(kw || '').trim().toLowerCase();
        return activities.find(function(x){ return x && String(x.title || '').toLowerCase().indexOf(s) >= 0; });
      };
      if(t === 'configure_collection'){
        var target = findAct(a.activityTitle);
        if(!target) return '未找到活动：' + a.activityTitle;
        ensureActivityStudioData(target);
        if(typeof a.enabled === 'boolean') target.collection.enabled = a.enabled;
        if(Array.isArray(a.slots) && a.slots.length) target.collection.materialSlots = a.slots.map(String);
        if(Number(a.maxFileSizeMB)) target.collection.maxFileSizeMB = Math.max(1, Math.min(200, Number(a.maxFileSizeMB)));
        if(a.expireAt) target.collection.expireAt = String(a.expireAt);
        if(a.allowScope) target.collection.allowScope = a.allowScope;
        if(a.namingTemplate) target.collection.namingTemplate = String(a.namingTemplate);
        window.scheduleSave(true);
        return '已更新「' + target.title + '」手机收件配置';
      }
      if(t === 'manage_participants'){
        var target2 = findAct(a.activityTitle);
        if(!target2) return '未找到活动：' + a.activityTitle;
        ensureActivityStudioData(target2);
        var clsList = Array.isArray(a.classes) ? a.classes : [];
        var nameList = Array.isArray(a.names) ? a.names : [];
        var matchedStus = students.filter(function(s){
          if(!s || (s.enrollStatus && s.enrollStatus !== '在籍')) return false;
          return clsList.some(function(c){ return String(s.cls || '').indexOf(c) >= 0; }) ||
                 nameList.some(function(n){ return s.n === n || String(s.n || '').indexOf(n) >= 0; });
        });
        if(a.mode === 'remove'){
          var rmCnt = 0;
          target2.participantsList = target2.participantsList.filter(function(p){
            var hit = matchedStus.some(function(s){ return s.id === p.stuId; });
            var hasFiles = Array.isArray(p.files) && p.files.some(function(f){ return !f.archivedOld; });
            if(hit && !hasFiles){ rmCnt++; return false; }
            return true;
          });
          window.scheduleSave(true);
          return '已从未交名单中移出 ' + rmCnt + ' 人（已交材料学生自动保护未删）';
        }
        var addCnt = 0;
        matchedStus.forEach(function(s){
          if(target2.participantsList.some(function(p){ return p.stuId === s.id; })) return;
          target2.participantsList.push({
            stuId: s.id, sid: s.sid || '', n: s.n || '', cls: s.cls || '',
            grade: s.grade || '', dorm: s.dorm || '',
            reviewStatus: 'not_submitted', reviewNote: '', reviewedAt: '', files: []
          });
          addCnt++;
        });
        window.scheduleSave(true);
        return '已向「' + target2.title + '」添加 ' + addCnt + ' 名参选学生';
      }
      if(t === 'draft_review_feedback'){
        var target3 = findAct(a.activityTitle);
        if(!target3) return '未找到活动：' + a.activityTitle;
        ensureActivityStudioData(target3);
        var part = target3.participantsList.find(function(p){ return p && String(p.n || '').indexOf(a.studentName || '') >= 0; });
        if(!part) return '该活动中未找到学生：' + a.studentName;
        part.reviewNote = String(a.reviewNote || '');
        if(a.suggestedStatus === 'approved' || a.suggestedStatus === 'rejected' || a.suggestedStatus === 'pending'){
          part.reviewStatus = a.suggestedStatus;
          part.reviewedAt = new Date().toISOString();
          if(window.wbDesktop && window.wbDesktop.reviewSubmission && part.files && part.files.length){
            window.wbDesktop.reviewSubmission(target3, part, a.suggestedStatus);
          }
        }
        window.scheduleSave(true);
        return '已为「' + part.n + '」更新审核意见';
      }
      if(t === 'reapply_naming_rule'){
        var target4 = findAct(a.activityTitle);
        if(!target4) return '未找到活动：' + a.activityTitle;
        ensureActivityStudioData(target4);
        if(a.namingTemplate) target4.collection.namingTemplate = String(a.namingTemplate);
        window.scheduleSave(true);
        if(typeof window.reapplyActNamingRuleAction === 'function') window.reapplyActNamingRuleAction(target4.id);
        return '已更新命名模板为 ' + target4.collection.namingTemplate + ' 并触发重命名';
      }
      if(t === 'prepare_approved_pack'){
        var target5 = findAct(a.activityTitle);
        if(!target5) return '未找到活动：' + a.activityTitle;
        if(typeof window.exportApprovedZipAction === 'function') window.exportApprovedZipAction(target5.id);
        return '已调起「' + target5.title + '」审核通过材料打包导出';
      }
      return _origExecAi(act);
    };
  }

  // Show privacy shield badge & read-tool lookup indicator in AI Copilot chat log (B2)
  var _origSendAi = window.sendAiCopilotMessage;
  if(typeof _origSendAi === 'function' && window.wbDesktop && window.wbDesktop.runAiCopilot){
    var _rawRunCopilot = window.wbDesktop.runAiCopilot.bind(window.wbDesktop);
    window.__lastAiPrivacyReport = null;
    window.__lastAiReadLookups = 0;
    // Wrap renderer-side log render to display privacyReport stored on messages
    var _origRenderAiLog = window.renderAiPaneLog;
    window.renderAiPaneLog = function(){
      _origRenderAiLog();
      var log = document.getElementById('aiPaneLog');
      if(!log) return;
      var msgEls = log.querySelectorAll('.ai-msg.a');
      var aiMsgs = (state.aiCopilotMessages || []).filter(function(m){ return m && m.role === 'assistant'; });
      msgEls.forEach(function(el, i){
        var m = aiMsgs[i];
        if(!m) return;
        if(m.privacyReport && !el.querySelector('.ai-privacy-badge')){
          el.insertAdjacentHTML('beforeend',
            '<div class="ai-privacy-badge">' + esc(m.privacyReport.summary || '') +
            (m.readLookupsCount ? (' · 🔍 查全量台账 ' + m.readLookupsCount + ' 次') : '') + '</div>');
        }
      });
    };
    window.sendAiCopilotMessage = function(){
      var prevLen = state.aiCopilotMessages.length;
      _origSendAi();
      // Hook into latest assistant message once promise settles via lightweight micro-check on meta
      var origThen = window.wbDesktop.runAiCopilot;
      void origThen;
    };
    // Better: cleanly replace sendAiCopilotMessage keeping exact behavior + attaching privacyReport
    window.sendAiCopilotMessage = function(){
      var inp = document.getElementById('aiPaneInput'); if(!inp) return;
      var q = inp.value.trim();
      var attached = Array.isArray(state.aiPendingFiles) ? state.aiPendingFiles.slice() : [];
      if(!q && !attached.length) return;
      if(!q && attached.length) q = '请帮我阅读并总结附带文件的核心要点，如属于上级活动通知请给出工作台建活动/任务建议。';
      inp.value = '';
      state.aiPendingFiles = []; renderAiAttBar();
      state.aiCopilotMessages.push({ role: 'user', content: q, files: attached.map(function(f){ return f.name; }) });
      state.aiCopilotMessages.push({ role: 'assistant', content: '⏳ 正在经主进程隐私防火墙安全思考' + (attached.length ? ('并精读 ' + attached.length + ' 份附件') : '') + '…', meta: '' });
      window.renderAiPaneLog();
      var btn = document.getElementById('aiPaneSendBtn'); if(btn) btn.disabled = true;

      var historyForApi = state.aiCopilotMessages.slice(0, -1).map(function(m){ return { role: m.role, content: m.content }; });
      var sendOpts = {
        modelOverride: state.aiModelOverride || '',
        reasoningEffort: state.aiReasoningEffort || 'medium',
        attachments: attached
      };
      _rawRunCopilot(historyForApi, buildCopilotWorkspaceContext(), state.catConfig, sendOpts).then(function(res){
        if(btn) btn.disabled = false;
        state.aiCopilotMessages.pop();
        if(res && res.ok){
          var msgObj = {
            role: 'assistant',
            content: res.reply || '已处理',
            reasoning: res.reasoningContent || '',
            actions: Array.isArray(res.actions) ? res.actions : [],
            privacyReport: res.privacyReport || null,
            readLookupsCount: Number(res.readLookupsCount || 0),
            meta: (res.engine || '') + (res.elapsedMs ? (' · ' + res.elapsedMs + 'ms') : '')
          };
          var msgIdx = state.aiCopilotMessages.push(msgObj) - 1;
          if(state.aiAutoApply && msgObj.actions.some(function(a){ return a.risk !== 'high'; })){
            applyCopilotActions(msgIdx);
          } else {
            window.renderAiPaneLog();
          }
        } else {
          state.aiCopilotMessages.push({ role: 'assistant', content: '调用失败：' + ((res && res.error) || '未知错误') + '\n请点右上角 ⚙️ 检查第三方 AI 设置。', meta: '错误' });
          window.renderAiPaneLog();
        }
      }).catch(function(err){
        if(btn) btn.disabled = false;
        state.aiCopilotMessages.pop();
        state.aiCopilotMessages.push({ role: 'assistant', content: '调用异常：' + String(err), meta: '异常' });
        window.renderAiPaneLog();
      });
    };
  }

  /* ======================== 8. CAMPUS-NET ZERO-VPN REMOTE & SUBMIT QR ENHANCEMENTS (B3 + B4) ======================== */
  window.importCloudflaredBinAction = function(){
    if(!window.wbDesktop || !window.wbDesktop.importCloudflaredBin){ toast('仅桌面端可用'); return; }
    window.wbDesktop.importCloudflaredBin().then(function(res){
      if(!res || !res.ok){
        if(res && !res.canceled) toast('导入失败：' + (res.error || ''));
        return;
      }
      toast('✓ 已导入本地 cloudflared 组件，可直接启动公网隧道！');
      if(typeof openMobileModal === 'function') openMobileModal();
    });
  };

  window.saveDomesticUrlAction = function(){
    var inp = document.getElementById('rmDomesticUrlIn');
    var val = (inp && inp.value || '').trim().replace(/\/+$/, '');
    if(val && !/^https?:\/\/.+/i.test(val)){
      toast('请输入以 http:// 或 https:// 开头的国内穿透域名');
      return;
    }
    window.wbDesktop.saveRemoteConfig({ customDomesticUrl: val }).then(function(info){
      syncRemoteIndicators(info);
      toast(val ? '✓ 已绑定国内公网穿透域名，手机与收件二维码将自动优先使用！' : '已清空自定义国内穿透域名');
      openMobileModal();
    });
  };

  var _origRenderRemoteModal = window.renderRemoteControlModalBody;
  if(typeof _origRenderRemoteModal === 'function'){
    window.renderRemoteControlModalBody = function(info, autoLaunch){
      _origRenderRemoteModal(info, autoLaunch);
      var body = document.getElementById('modalBody');
      if(!body) return;
      // Add Pure-Campus-Net domestic tunnel slot & manual cloudflared binary import right into modal
      var leftCol = body.querySelector('div > div:first-child');
      if(leftCol && !body.querySelector('#v103DomesticTunnelBox')){
        var box = document.createElement('div');
        box.id = 'v103DomesticTunnelBox';
        box.style.cssText = 'border:1.5px solid var(--brand);border-radius:12px;padding:12px 14px;background:var(--brand-soft)';
        box.innerHTML =
          '<div style="font-size:13px;font-weight:700;margin-bottom:5px">🇨🇳 校园网免翻墙推荐方案（国内直连优先）</div>' +
          '<div style="font-size:11.5px;color:var(--ink2);line-height:1.55;margin-bottom:8px">' +
            '1. <b>校内收件/查看</b>：学生与老师连校园网 Wi-Fi 直接扫局域网二维码，内网千兆 50MB 秒传；<br>' +
            '2. <b>校外免翻墙访问</b>：推荐用<b>贝锐蒲公英（自动识别虚拟内网）</b>，或在下方填入您自配的国内穿透域名（OpenFrp / SakuraFrp / 花生壳 / 学院反向代理），扫码将自动优先使用！' +
          '</div>' +
          '<div style="display:flex;gap:6px;align-items:center">' +
            '<input class="inp inp-sm" id="rmDomesticUrlIn" style="flex:1" value="' + esc(info.customDomesticUrl || '') + '" placeholder="国内公网穿透域名（如 https://fdy.xxx.cn，留空则用默认通道）">' +
            '<button class="btn btn-pri btn-xs" onclick="saveDomesticUrlAction()">保存域名</button>' +
          '</div>' +
          '<div style="margin-top:8px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--ink2)">' +
            '<span>校园网限制下载 GitHub 穿透组件时，可手动选择本地程序导入：</span>' +
            '<button class="btn btn-gho btn-xs" onclick="importCloudflaredBinAction()">📂 手动导入 cloudflared 程序</button>' +
          '</div>';
        leftCol.insertBefore(box, leftCol.firstChild);
      }
    };
  }

  // Enhance Student Submit QR Modal to clearly highlight Campus Wi-Fi Direct (50MB ultra-fast) + Domestic Domain
  var _origOpenSubmitQr = window.openSubmitQrModal;
  if(typeof _origOpenSubmitQr === 'function'){
    window.openSubmitQrModal = function(actId){
      _origOpenSubmitQr(actId);
      setTimeout(function(){
        var body = document.getElementById('modalBody');
        if(!body || body.querySelector('#v103CampusWifiTip')) return;
        var tip = document.createElement('div');
        tip.id = 'v103CampusWifiTip';
        tip.className = 'note-bar';
        tip.style.margin = '0 0 10px';
        tip.innerHTML = '📶 <b>纯校园网小贴士：</b>同学们在宿舍或教学楼连校园网 Wi-Fi 直接扫码即可千兆秒传 50MB 大文件，完全无需翻墙；如需校外流量提交，可在「手机远程控制」绑定国内穿透域名或一键开启 HTTP/2 加密隧道。';
        body.insertBefore(tip, body.firstChild);
      }, 120);
    };
  }

  // Add AI Privacy Pseudonymization toggle into AI Config Modal (B2)
  var _origOpenAiCfg = window.openAiConfigModal;
  if(typeof _origOpenAiCfg === 'function'){
    window.openAiConfigModal = function(){
      _origOpenAiCfg();
      setTimeout(function(){
        var body = document.getElementById('modalBody');
        if(!body || body.querySelector('#aiPseudonymChk')) return;
        var enabled = !(state.aiStatus && state.aiStatus.pseudonymize === false);
        var isLocal = !!(state.aiStatus && state.aiStatus.isLocalEndpoint);
        var foot = body.querySelector('.mfoot');
        var box = document.createElement('div');
        box.className = 'studio-sec';
        box.style.marginTop = '10px';
        box.innerHTML =
          '<div style="font-size:12.5px;font-weight:700;margin-bottom:4px">🛡 主进程 AI 隐私防火墙（v1.0.3 自动生效）</div>' +
          '<div style="font-size:11.5px;color:var(--ink2);line-height:1.55;margin-bottom:6px">' +
            (isLocal
              ? '🏠 当前为本机模型直连，数据零出境，自动免拦截。'
              : '所有发往云端 AI 的文本将由主进程强制硬屏蔽 18 位身份证号、11 位手机号、座机与银行卡号。') +
          '</div>' +
          '<label style="display:flex;align-items:center;gap:7px;font-size:12px;cursor:pointer">' +
            '<input type="checkbox" id="aiPseudonymChk" ' + (enabled ? 'checked' : '') + '> 同步开启「学生姓名/学号可逆假名化」（外发自动替换为 [学生#01]，收到回复本机瞬时还原真名）' +
          '</label>';
        if(foot) body.insertBefore(box, foot);
      }, 60);
    };
  }

  var _origSaveAiCfg = window.saveAiConfigAction;
  if(typeof _origSaveAiCfg === 'function' && window.wbDesktop && window.wbDesktop.saveAiConfig){
    var _rawSaveAi = window.wbDesktop.saveAiConfig.bind(window.wbDesktop);
    window.saveAiConfigAction = function(){
      var pChk = document.getElementById('aiPseudonymChk');
      var pseudoVal = pChk ? !!pChk.checked : true;
      _origSaveAiCfg();
      setTimeout(function(){
        _rawSaveAi({ pseudonymize: pseudoVal, keepExistingKey: true, keepExistingSttKey: true }).then(function(){
          if(state.aiStatus) state.aiStatus.pseudonymize = pseudoVal;
        }).catch(function(){});
      }, 100);
    };
  }

  /* ======================== 9. BOOTSTRAP v1.0.3 MODULE ======================== */
  window.initV103Core = function(){
    // Apply motion preference
    window.setMotionPref(window.getMotionPref(), true);

    // Replace topbar mode cycle button click with 4-tile popover (keep cycleColorMode function intact for scripts!)
    var topDarkBtn = document.getElementById('topDarkBtn');
    if(topDarkBtn){
      topDarkBtn.onclick = function(){ window.openModePopover(topDarkBtn); };
      topDarkBtn.setAttribute('data-tip', '点击弹出 4 选 1 外观模式面板（浅色 / 护眼柔光 / 深色 / 跟随系统）');
    }

    // Add 3-preset quick width segmented switcher in AI pane header
    var aiHeadRight = document.querySelector('#aiPane .ai-pane-head > div:last-child');
    if(aiHeadRight && !document.getElementById('aiWidthPresetSeg')){
      var seg = document.createElement('div');
      seg.id = 'aiWidthPresetSeg';
      seg.className = 'ai-w-seg';
      seg.title = '一键切换右侧 AI 栏宽度';
      seg.innerHTML =
        '<button class="ai-w-btn" data-w="340" onclick="setAiQuickWidth(340)">窄</button>' +
        '<button class="ai-w-btn" data-w="420" onclick="setAiQuickWidth(420)">中</button>' +
        '<button class="ai-w-btn" data-w="560" onclick="setAiQuickWidth(560)">宽</button>';
      aiHeadRight.insertBefore(seg, aiHeadRight.firstChild);
      window.syncAiWidthPresetButtons();
    }

    // Sync AI width pill highlight whenever user drags resizer
    var _origSetAiW = window.setAiPaneWidth;
    if(typeof _origSetAiW === 'function'){
      window.setAiPaneWidth = function(w, persist){
        var r = _origSetAiW(w, persist);
        window.syncAiWidthPresetButtons(r);
        return r;
      };
    }

    // Initialize left sidebar smart resizer (min width = longest resident nav label)
    window.initSidebarResizer();

    // Sync baseline today todo count (prevents false confetti on first open)
    try{
      var today = todayStr();
      _prevTodayTodo = (tasks || []).filter(function(t){ return t && !t.archived && t.status === 'todo' && String(t.date || '') <= today; }).length +
                       (dailyManual || []).filter(function(m){ return m && !m.done && m.date === today; }).length;
    }catch(e){}

    // First-time silent domestic IP city detection ONLY if user has NOT locked or customized campus city
    if(IS_DESKTOP && window.wbDesktop && window.wbDesktop.detectCity){
      var hasCustomCity = !!(state.profile && (state.profile.cityLocked || (state.profile.city && state.profile.city !== '北京')));
      var alreadyProbed = false;
      try{ alreadyProbed = sessionStorage.getItem('wb_city_probed_v103') === '1'; }catch(e){}
      if(!hasCustomCity && !alreadyProbed){
        try{ sessionStorage.setItem('wb_city_probed_v103', '1'); }catch(e){}
        window.wbDesktop.detectCity().then(function(res){
          if(res && res.ok && res.city && !(state.profile && state.profile.cityLocked)){
            if(res.city !== ((state.profile && state.profile.city) || '北京')){
              state.profile = Object.assign({ name: '老师', role: '本科生带班 · 学院学生会' }, state.profile, { city: res.city });
              window.scheduleSave(false);
              window.fetchWeather(true);
            }
          }
        }).catch(function(){});
      }
    }

    // Mobile SSE live channel
    if(IS_MOBILE && state.remoteToken){
      window.startMobileSseStream();
    }
  };
})();
