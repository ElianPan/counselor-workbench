/* ==========================================================================
   辅导员工作台 v1.1.0 — 核心增强模块 (v110-core.js)
   包含：
   1. 非阻塞确认/输入弹窗 (uiConfirm / uiPrompt)
   2. 渲染与落盘解耦 + 400ms 防抖保存 + 关闭前同步 flush
   3. 30 天软删回收站 + 5 秒撤销 Toast + 全量 14+ 删除入口接管
   4. 14 天可视化快照恢复时间轴（覆盖前自动保护快照）
   5. 活动中心 ↔ 学院学生会双向联动 (linkedActivityId / linkedUnionId)
   6. Esc 分层关闭 + Ctrl/Cmd+K 命令面板 (↑↓ 键盘导航) + ? 快捷键速查
   7. 正交深色模式 (浅色/深色/跟随系统) + 全局字号缩放 (90%~125%)
   8. 原生 .xlsx 安全导出封装 (防身份证/学号科学计数法) & 打印台账定制
   ========================================================================== */
(function(){
  'use strict';

  var TRASH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  window.trashItems = [];

  /* ======================== 1. NON-BLOCKING CONFIRM / PROMPT ======================== */
  var _confirmResolver = null;
  var _promptResolver = null;

  function ensureConfirmDom(){
    var el = document.getElementById('v110ConfirmMask');
    if(el) return el;
    el = document.createElement('div');
    el.id = 'v110ConfirmMask';
    el.className = 'v110-confirm-mask';
    el.innerHTML = '<div class="v110-confirm-box" id="v110ConfirmBox"></div>';
    el.addEventListener('click', function(e){
      if(e.target === el) closeConfirmDialog(false);
    });
    document.body.appendChild(el);
    return el;
  }

  function closeConfirmDialog(okVal){
    var el = document.getElementById('v110ConfirmMask');
    if(el) el.classList.remove('show');
    if(_confirmResolver){
      var fn = _confirmResolver; _confirmResolver = null;
      fn(!!okVal);
    }
    if(_promptResolver){
      var pfn = _promptResolver; _promptResolver = null;
      pfn(okVal === false ? null : okVal);
    }
  }

  window.uiConfirm = function(opts){
    opts = typeof opts === 'string' ? { message: opts } : (opts || {});
    var mask = ensureConfirmDom();
    var box = document.getElementById('v110ConfirmBox');
    var title = opts.title || '请确认操作';
    var okText = opts.okText || '确认';
    var cancelText = opts.cancelText || '取消';
    var btnCls = opts.danger ? 'btn-danger' : 'btn-pri';
    box.innerHTML =
      '<div class="v110-confirm-h">' + (opts.danger ? '⚠️ ' : '💬 ') + esc(title) + '</div>' +
      '<div class="v110-confirm-msg">' + esc(opts.message || '') + '</div>' +
      (opts.detailHtml ? '<div class="v110-confirm-detail">' + opts.detailHtml + '</div>' : '') +
      '<div class="v110-confirm-foot">' +
        '<button class="btn btn-gho btn-sm" id="v110CancelBtn">' + esc(cancelText) + '</button>' +
        '<button class="btn ' + btnCls + ' btn-sm" id="v110OkBtn">' + esc(okText) + '</button>' +
      '</div>';
    mask.classList.add('show');
    return new Promise(function(resolve){
      _confirmResolver = resolve;
      var cancelBtn = document.getElementById('v110CancelBtn');
      var okBtn = document.getElementById('v110OkBtn');
      if(cancelBtn) cancelBtn.onclick = function(){ closeConfirmDialog(false); };
      if(okBtn){
        okBtn.onclick = function(){ closeConfirmDialog(true); };
        setTimeout(function(){ try{ okBtn.focus(); }catch(e){} }, 20);
      }
    });
  };

  window.uiPrompt = function(opts){
    opts = typeof opts === 'string' ? { title: opts } : (opts || {});
    var mask = ensureConfirmDom();
    var box = document.getElementById('v110ConfirmBox');
    box.innerHTML =
      '<div class="v110-confirm-h">✏️ ' + esc(opts.title || '请输入') + '</div>' +
      (opts.label ? '<div class="v110-confirm-msg" style="margin-bottom:8px">' + esc(opts.label) + '</div>' : '') +
      '<input class="inp" id="v110PromptIn" style="width:100%" value="' + esc(opts.defaultValue || '') + '" placeholder="' + esc(opts.placeholder || '') + '">' +
      '<div class="v110-confirm-foot">' +
        '<button class="btn btn-gho btn-sm" id="v110CancelBtn">取消</button>' +
        '<button class="btn btn-pri btn-sm" id="v110OkBtn">' + esc(opts.okText || '确定') + '</button>' +
      '</div>';
    mask.classList.add('show');
    return new Promise(function(resolve){
      _promptResolver = resolve;
      var inp = document.getElementById('v110PromptIn');
      var cancelBtn = document.getElementById('v110CancelBtn');
      var okBtn = document.getElementById('v110OkBtn');
      var submit = function(){ closeConfirmDialog(inp ? inp.value : ''); };
      if(cancelBtn) cancelBtn.onclick = function(){ closeConfirmDialog(false); };
      if(okBtn) okBtn.onclick = submit;
      if(inp){
        inp.onkeydown = function(e){
          if(e.key === 'Enter'){ e.preventDefault(); submit(); }
        };
        setTimeout(function(){ try{ inp.focus(); inp.select(); }catch(e){} }, 25);
      }
    });
  };
  window.closeConfirmDialog = closeConfirmDialog;

  /* ======================== 2. DECOUPLED & DEBOUNCED PERSISTENCE ======================== */
  var _saveTimer = null;
  var _pendingPayload = null;
  var _lastSavedStr = '';
  window.__v110SaveCount = 0;

  function writePayloadNow(payload, payloadStr){
    if(IS_MOBILE) return false;
    var ok = false;
    if(window.wbDesktop && typeof window.wbDesktop.saveData === 'function'){
      try{ ok = !!window.wbDesktop.saveData(payload); }catch(e){ ok = false; }
    }
    if(!ok){
      try{ localStorage.setItem(STORE_KEY, payloadStr || JSON.stringify(payload)); ok = true; }catch(e){}
    }
    if(ok){
      _lastSavedStr = payloadStr || JSON.stringify(payload);
      window.__v110SaveCount++;
    }
    return ok;
  }

  window.syncSavedSnapshotBaseline = function(){
    try{ _lastSavedStr = JSON.stringify(collectState()); }catch(e){}
  };

  window.scheduleSave = function(immediate){
    if(IS_MOBILE) return;
    var payload = collectState();
    var str = '';
    try{ str = JSON.stringify(payload); }catch(e){ return; }
    if(str === _lastSavedStr && !_pendingPayload) return;
    _pendingPayload = { payload: payload, str: str };
    clearTimeout(_saveTimer);
    if(immediate){
      var p = _pendingPayload;
      _pendingPayload = null;
      writePayloadNow(p.payload, p.str);
      return;
    }
    _saveTimer = setTimeout(function(){
      if(!_pendingPayload) return;
      var p = _pendingPayload;
      _pendingPayload = null;
      if(p.str !== _lastSavedStr) writePayloadNow(p.payload, p.str);
    }, 400);
  };

  window.flushSaveNow = function(){
    clearTimeout(_saveTimer);
    if(_pendingPayload){
      var p = _pendingPayload;
      _pendingPayload = null;
      if(p.str !== _lastSavedStr) writePayloadNow(p.payload, p.str);
      return;
    }
    if(!IS_MOBILE){
      try{
        var payload = collectState();
        var str = JSON.stringify(payload);
        if(str !== _lastSavedStr) writePayloadNow(payload, str);
      }catch(e){}
    }
  };

  // Override global saveState so direct mutations schedule debounced save while pure UI re-renders never write disk
  window.saveState = function(immediate){
    window.scheduleSave(immediate === true);
  };

  window.addEventListener('beforeunload', function(){ window.flushSaveNow(); });
  document.addEventListener('visibilitychange', function(){
    if(document.visibilityState === 'hidden') window.flushSaveNow();
  });

  /* ======================== 3. 30-DAY SOFT DELETE TRASH & 5s UNDO TOAST ======================== */
  var TRASH_KIND_LABELS = {
    task: '任务',
    plan: '学生跟进',
    leave: '请销假记录',
    talk: '谈心记录',
    care: '学生关怀',
    unionEvent: '学生会活动',
    unionMember: '学生会骨干',
    unionMeeting: '学生会例会',
    affair: '班级事务',
    reminder: '定时提醒',
    student: '学生档案',
    studentBatch: '批量学生档案',
    activity: '活动板块',
    noticeTpl: '通知模板',
    milestone: '学期节点',
    link: '常用网址'
  };

  function purgeExpiredTrash(){
    var now = Date.now();
    window.trashItems = (window.trashItems || []).filter(function(x){
      return x && (!x.expiresAt || x.expiresAt > now);
    });
  }
  window.purgeExpiredTrash = purgeExpiredTrash;

  window.showUndoToast = function(msg, undoFn){
    var t = document.getElementById('toast');
    if(!t) return;
    clearTimeout(t._t);
    t.className = 'toast on has-undo';
    t.innerHTML = '<span>' + esc(msg) + '</span>' +
      '<button class="toast-undo-btn" id="v110ToastUndoBtn">↩ 撤销</button>';
    var btn = document.getElementById('v110ToastUndoBtn');
    if(btn){
      btn.onclick = function(){
        clearTimeout(t._t);
        t.className = 'toast';
        t.innerHTML = '';
        if(typeof undoFn === 'function') undoFn();
      };
    }
    t._t = setTimeout(function(){
      t.className = 'toast';
      t.innerHTML = '';
    }, 5200);
  };

  window.updateTrashBadge = function(){
    purgeExpiredTrash();
    var el = document.getElementById('sideTrashBadge');
    if(!el) return;
    var n = window.trashItems.length;
    el.textContent = n;
    el.style.display = n ? '' : 'none';
  };

  window.softDeleteItem = function(kind, label, itemClone){
    purgeExpiredTrash();
    var now = Date.now();
    var entry = {
      id: uid('tr'),
      kind: kind,
      kindLabel: TRASH_KIND_LABELS[kind] || kind,
      label: String(label || '未命名条目'),
      item: JSON.parse(JSON.stringify(itemClone)),
      deletedAt: new Date(now).toISOString(),
      expiresAt: now + TRASH_TTL_MS
    };
    window.trashItems.unshift(entry);
    if(window.trashItems.length > 300) window.trashItems = window.trashItems.slice(0, 300);
    window.updateTrashBadge();
    return entry.id;
  };

  window.restoreTrashItem = function(trashId, fromModal){
    var idx = window.trashItems.findIndex(function(x){ return x.id === trashId; });
    if(idx < 0){ toast('该条目已不存在'); return false; }
    var entry = window.trashItems.splice(idx, 1)[0];
    var it = entry.item;
    switch(entry.kind){
      case 'task': tasks.unshift(normalizeTask(it)); break;
      case 'plan': plans.unshift(it); break;
      case 'leave': leaves.unshift(it); break;
      case 'talk': talks.unshift(it); break;
      case 'care': cares.unshift(it); break;
      case 'unionEvent': unionEvents.unshift(normalizeUnionEvent(it)); break;
      case 'unionMember': unionMembers.unshift(it); break;
      case 'unionMeeting': unionMeetings.unshift(it); break;
      case 'affair': affairs.unshift(it); break;
      case 'reminder': reminders.unshift(it); break;
      case 'student': students.push(normalizeStudent(it)); break;
      case 'studentBatch':
        if(Array.isArray(it)) it.forEach(function(s){ students.push(normalizeStudent(s)); });
        break;
      case 'activity': activities.unshift(normalizeActivity(it)); break;
      case 'noticeTpl': noticeTpls.unshift(it); break;
      case 'milestone': milestones.push(it); break;
      case 'link': quickLinks.unshift(it); break;
      default: break;
    }
    window.updateTrashBadge();
    renderWB();
    window.scheduleSave(false);
    if(fromModal) window.openTrashModal();
    toast('↩ 已还原：' + entry.label);
    return true;
  };

  window.purgeTrashItem = function(trashId){
    window.trashItems = window.trashItems.filter(function(x){ return x.id !== trashId; });
    window.updateTrashBadge();
    window.scheduleSave(false);
    window.openTrashModal();
    toast('已彻底删除该回收站条目');
  };

  window.emptyTrashAction = function(){
    if(!window.trashItems.length){ toast('回收站已经是空的'); return; }
    window.uiConfirm({
      title: '彻底清空回收站',
      message: '确定永久清除回收站内的全部 ' + window.trashItems.length + ' 条记录？此操作无法撤销。',
      okText: '确认彻底清空',
      danger: true
    }).then(function(ok){
      if(!ok) return;
      window.trashItems = [];
      window.updateTrashBadge();
      window.scheduleSave(true);
      window.openTrashModal();
      toast('回收站已清空');
    });
  };

  var _trashFilterKind = '全部';
  window.openTrashModal = function(filterKind){
    if(typeof filterKind === 'string') _trashFilterKind = filterKind;
    purgeExpiredTrash();
    var all = window.trashItems;
    var kinds = ['全部'];
    all.forEach(function(x){ if(kinds.indexOf(x.kind) < 0) kinds.push(x.kind); });
    var shown = all.filter(function(x){ return _trashFilterKind === '全部' || x.kind === _trashFilterKind; });
    var html =
      '<div class="toolrow" style="justify-content:space-between;margin-bottom:12px">' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          kinds.map(function(k){
            var lb = k === '全部' ? ('全部 (' + all.length + ')') : ((TRASH_KIND_LABELS[k] || k) + ' (' + all.filter(function(x){ return x.kind === k; }).length + ')');
            return '<button class="g-pill ' + (_trashFilterKind === k ? 'on' : '') + '" onclick="openTrashModal(' + jsArg(k) + ')">' + esc(lb) + '</button>';
          }).join('') +
        '</div>' +
        (all.length ? '<button class="btn btn-danger btn-xs" onclick="emptyTrashAction()">彻底清空回收站</button>' : '') +
      '</div>';

    if(!shown.length){
      html += '<div class="empty-hint" style="padding:28px 16px">🗑 回收站干干净净！今后在工作台内手动删除的学生、活动、任务、谈心、学生会记录都会自动在这里保留 30 天，防止手滑误删。</div>';
    } else {
      html += '<div style="max-height:420px;overflow-y:auto">' + shown.map(function(x){
        var leftDays = Math.max(1, Math.ceil(((x.expiresAt || Date.now()) - Date.now()) / 86400000));
        var delTime = String(x.deletedAt || '').replace('T', ' ').slice(0, 16);
        return '<div class="trash-row">' +
          '<div style="min-width:0;flex:1">' +
            '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
              '<span class="src-tag src-auto">' + esc(x.kindLabel || x.kind) + '</span>' +
              '<b style="font-size:13px">' + esc(x.label) + '</b>' +
            '</div>' +
            '<div style="font-size:11.5px;color:var(--ink3);margin-top:3px">删除于 ' + esc(delTime) + ' · 剩余保留 ' + leftDays + ' 天</div>' +
          '</div>' +
          '<div style="display:flex;gap:6px;flex:none">' +
            '<button class="btn btn-pri btn-xs" onclick="restoreTrashItem(\'' + x.id + '\',true)">↩ 一键还原</button>' +
            '<button class="btn btn-gho btn-xs" onclick="purgeTrashItem(\'' + x.id + '\')">彻底删除</button>' +
          '</div>' +
        '</div>';
      }).join('') + '</div>';
    }
    html += '<div class="mfoot"><span style="font-size:11.5px;color:var(--ink3);margin-right:auto">💡 超过 30 天将自动清理释放空间</span><button class="btn btn-pri" onclick="closeModal()">关闭</button></div>';
    openModal('🗑 回收站（30 天防误删保护）', html, true);
  };

  // Override all 14+ manual delete handlers with soft delete + 5s undo toast (and zero native confirm()!)
  window.delTask = function(id){
    var item = tasks.find(function(x){ return x.id === id; }); if(!item) return;
    tasks = tasks.filter(function(x){ return x.id !== id; });
    var tid = window.softDeleteItem('task', item.t || '任务', item);
    renderWB(); window.scheduleSave(false);
    window.showUndoToast('已删除任务「' + (item.t || '').slice(0, 16) + '」', function(){ window.restoreTrashItem(tid); });
  };
  window.delPlan = function(id){
    var item = plans.find(function(x){ return x.id === id; }); if(!item) return;
    plans = plans.filter(function(x){ return x.id !== id; });
    var tid = window.softDeleteItem('plan', (item.c ? item.c + ' · ' : '') + (item.t || '跟进计划'), item);
    renderWB(); window.scheduleSave(false);
    window.showUndoToast('已删除跟进计划', function(){ window.restoreTrashItem(tid); });
  };
  window.delLeave = function(id){
    var item = leaves.find(function(x){ return x.id === id; }); if(!item) return;
    leaves = leaves.filter(function(x){ return x.id !== id; });
    var tid = window.softDeleteItem('leave', (item.stu || '学生') + ' 请假记录(' + (item.leaveDate || '') + ')', item);
    renderWB(); window.scheduleSave(false);
    window.showUndoToast('已删除请假记录', function(){ window.restoreTrashItem(tid); });
  };
  window.delTalk = function(id){
    var item = talks.find(function(x){ return x.id === id; }); if(!item) return;
    talks = talks.filter(function(x){ return x.id !== id; });
    var tid = window.softDeleteItem('talk', (item.stu || '学生') + ' 谈心(' + (item.date || '') + ')', item);
    renderWB(); window.scheduleSave(false);
    window.showUndoToast('已删除谈心记录', function(){ window.restoreTrashItem(tid); });
  };
  window.delCare = function(id){
    var item = cares.find(function(x){ return x.id === id; }); if(!item) return;
    cares = cares.filter(function(x){ return x.id !== id; });
    var tid = window.softDeleteItem('care', (item.n || '学生') + ' · ' + (item.tag || '关怀'), item);
    renderWB(); window.scheduleSave(false);
    window.showUndoToast('已删除关怀提醒', function(){ window.restoreTrashItem(tid); });
  };
  window.delUnionEvent = function(id){
    var item = unionEvents.find(function(x){ return x.id === id; }); if(!item) return;
    unionEvents = unionEvents.filter(function(x){ return x.id !== id; });
    var tid = window.softDeleteItem('unionEvent', item.title || '学生会活动', item);
    renderWB(); window.scheduleSave(false);
    window.showUndoToast('已删除学生会活动「' + (item.title || '').slice(0, 14) + '」', function(){ window.restoreTrashItem(tid); });
  };
  window.delUnionMember = function(id){
    var item = unionMembers.find(function(x){ return x.id === id; }); if(!item) return;
    unionMembers = unionMembers.filter(function(x){ return x.id !== id; });
    var tid = window.softDeleteItem('unionMember', (item.dept ? item.dept + '·' : '') + (item.n || '骨干'), item);
    renderWB(); window.scheduleSave(false);
    window.showUndoToast('已删除学生会骨干「' + (item.n || '') + '」', function(){ window.restoreTrashItem(tid); });
  };
  window.delMeeting = function(id){
    var item = unionMeetings.find(function(x){ return x.id === id; }); if(!item) return;
    unionMeetings = unionMeetings.filter(function(x){ return x.id !== id; });
    var tid = window.softDeleteItem('unionMeeting', item.title || '学生会例会', item);
    renderWB(); window.scheduleSave(false);
    window.showUndoToast('已删除例会纪要', function(){ window.restoreTrashItem(tid); });
  };
  window.delAffair = function(id){
    var item = affairs.find(function(x){ return x.id === id; }); if(!item) return;
    affairs = affairs.filter(function(x){ return x.id !== id; });
    var tid = window.softDeleteItem('affair', item.t || '班级事务', item);
    renderWB(); window.scheduleSave(false);
    window.showUndoToast('已删除班级事务', function(){ window.restoreTrashItem(tid); });
  };
  window.delNoticeTpl = function(id){
    var item = noticeTpls.find(function(x){ return x.id === id; }); if(!item) return;
    noticeTpls = noticeTpls.filter(function(x){ return x.id !== id; });
    var tid = window.softDeleteItem('noticeTpl', item.title || '通知模板', item);
    renderWB(); window.scheduleSave(false);
    window.showUndoToast('已删除通知模板', function(){ window.restoreTrashItem(tid); });
  };
  window.delMilestone = function(id){
    var item = milestones.find(function(x){ return x.id === id; }); if(!item) return;
    milestones = milestones.filter(function(x){ return x.id !== id; });
    var tid = window.softDeleteItem('milestone', item.title || '学期节点', item);
    renderWB(); window.scheduleSave(false);
    window.showUndoToast('已删除学期节点', function(){ window.restoreTrashItem(tid); });
  };
  window.delLink = function(id){
    var item = quickLinks.find(function(x){ return x.id === id; }); if(!item) return;
    quickLinks = quickLinks.filter(function(x){ return x.id !== id; });
    var tid = window.softDeleteItem('link', item.name || '常用网址', item);
    renderWB(); window.scheduleSave(false);
    window.showUndoToast('已删除常用网址', function(){ window.restoreTrashItem(tid); });
  };
  window.delReminderItem = function(id){
    var item = reminders.find(function(x){ return x.id === id; }); if(!item) return;
    reminders = reminders.filter(function(x){ return x.id !== id; });
    var tid = window.softDeleteItem('reminder', item.title || '定时提醒', item);
    window.scheduleSave(false);
    if(typeof renderReminderCenterModal === 'function') renderReminderCenterModal();
    window.showUndoToast('已删除提醒「' + (item.title || '').slice(0, 14) + '」', function(){
      window.restoreTrashItem(tid);
      if(typeof renderReminderCenterModal === 'function') renderReminderCenterModal();
    });
  };
  window.delStudent = function(id){
    var s = students.find(function(x){ return x.id === id; }); if(!s) return;
    window.uiConfirm({
      title: '移入回收站：' + s.n,
      message: '将学生「' + s.n + '（' + (s.cls || '') + '）」移入回收站？（其历史谈心记录保留，30 天内可随时从回收站一键还原）',
      okText: '移入回收站',
      danger: true
    }).then(function(ok){
      if(!ok) return;
      students = students.filter(function(x){ return x.id !== id; });
      var tid = window.softDeleteItem('student', s.n + '（' + (s.cls || '') + (s.sid ? ' · ' + s.sid : '') + '）', s);
      renderWB(); window.scheduleSave(false);
      window.showUndoToast('已将「' + s.n + '」移入回收站', function(){ window.restoreTrashItem(tid); });
    });
  };
  window.deleteClassBatch = function(clsName){
    var targets = students.filter(function(s){ return s.cls === clsName; });
    if(!targets.length) return;
    window.uiConfirm({
      title: '整班移入回收站',
      message: '确定将「' + clsName + '」全部 ' + targets.length + ' 名学生移入回收站？',
      detailHtml: '删除前在册：<b>' + students.length + '</b> 人 → 删除后：<b>' + (students.length - targets.length) + '</b> 人<br>可在 30 天内从左侧「🗑 回收站」一键完整还原整班档案。',
      okText: '确认移入回收站',
      danger: true
    }).then(function(ok){
      if(!ok) return;
      students = students.filter(function(s){ return s.cls !== clsName; });
      var tid = window.softDeleteItem('studentBatch', '整班「' + clsName + '」（' + targets.length + ' 人）', targets);
      state.stuClass = '全部';
      renderWB(); window.scheduleSave(false);
      window.showUndoToast('已移入回收站：' + clsName + '（' + targets.length + '人）', function(){ window.restoreTrashItem(tid); });
    });
  };
  window.deleteAct = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    window.uiConfirm({
      title: '删除活动板块',
      message: '确定将活动「' + a.title + '」移入回收站？（30 天内可随时还原）',
      okText: '移入回收站',
      danger: true
    }).then(function(ok){
      if(!ok) return;
      activities = activities.filter(function(x){ return x.id !== actId; });
      if(state.wbTab === 'act:' + actId) state.wbTab = 'overview';
      var tid = window.softDeleteItem('activity', a.title, a);
      renderWB(); window.scheduleSave(false);
      window.showUndoToast('已删除活动「' + a.title.slice(0, 14) + '」', function(){ window.restoreTrashItem(tid); });
    });
  };

  // Replace the remaining 2 native prompt() calls with non-blocking uiPrompt()
  window.renameSubCat = function(mc, idx){
    var subs = getSubCats(mc).slice();
    var oldName = subs[idx]; if(!oldName) return;
    window.uiPrompt({
      title: '重命名子分类',
      label: '重命名「' + mc + '」下的二级子分类（现有活动与任务将自动同步改名）：',
      defaultValue: oldName,
      okText: '保存新名称'
    }).then(function(next){
      if(!next || !next.trim() || next.trim() === oldName) return;
      next = next.trim();
      subs[idx] = next;
      state.catConfig[mc] = subs;
      activities.forEach(function(a){ if(a.mainCat === mc && a.subCat === oldName) a.subCat = next; });
      tasks.forEach(function(t){ if(t.mainCat === mc && t.subCat === oldName) t.subCat = next; });
      window.scheduleSave(true);
      openCatConfigModal();
      toast('已重命名为：' + next);
    });
  };

  window.onAiModelSelectChange = function(val){
    if(val === '__config__'){ syncAiPaneHeader(); openAiConfigModal(); return; }
    var applyModel = function(finalVal){
      state.aiModelOverride = finalVal;
      try{ localStorage.setItem(STORE_KEY + '_ai_model', finalVal); }catch(e){}
      if(window.wbDesktop && window.wbDesktop.saveAiConfig && state.aiStatus && state.aiStatus.hasKey){
        window.wbDesktop.saveAiConfig({ model: finalVal, keepExistingKey: true, keepExistingSttKey: true }).then(function(){
          if(state.aiStatus) state.aiStatus.model = finalVal;
          syncAiPaneHeader();
        });
      } else {
        syncAiPaneHeader();
      }
      toast('🤖 已切换 AI 模型：' + finalVal);
    };
    if(val === '__custom__'){
      window.uiPrompt({
        title: '自定义 AI 模型 ID',
        label: '请输入要切换的模型 ID（如 deepseek-flash、qwen3-max、claude-3-7-sonnet）：',
        defaultValue: state.aiModelOverride || (state.aiStatus && state.aiStatus.model) || '',
        placeholder: '输入准确模型 ID'
      }).then(function(custom){
        if(!custom || !custom.trim()){ syncAiPaneHeader(); return; }
        applyModel(custom.trim());
      });
      return;
    }
    applyModel(val);
  };

  /* ======================== 4. 14-DAY VISUAL SNAPSHOT RECOVERY ======================== */
  window.openBackupsModal = function(){
    if(!window.wbDesktop || !window.wbDesktop.listBackups){
      openModal('🕒 自动快照恢复（桌面版专属）',
        '<div class="note-bar" style="margin-top:0">当前为单文件浏览器预览模式。桌面绿色版每天会自动在 <code>data/backups/</code> 保留最近 14 天快照，并在每次恢复或覆盖导入前自动拍摄保护快照。</div>' +
        '<div class="mfoot"><button class="btn btn-gho" onclick="closeModal();exportBackup()">导出 JSON 备份</button><button class="btn btn-pri" onclick="closeModal();importBackup()">导入 JSON 备份</button></div>'
      );
      return;
    }
    window.flushSaveNow();
    openModal('🕒 14 天自动快照与时光机恢复', '<div class="empty-hint" style="padding:24px">正在读取本地快照时间轴…</div>', true);
    window.wbDesktop.listBackups().then(function(res){
      if(!res || !res.ok){
        openModal('🕒 14 天自动快照与时光机恢复', '<div class="empty-hint">读取快照列表失败</div>');
        return;
      }
      var cur = res.current || {};
      var list = res.backups || [];
      var html =
        '<div class="note-bar" style="margin-top:0;margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
          '<div><b>当前工作台状态：</b>学生 <b>' + (cur.students || 0) + '</b> 人 · 活动 <b>' + (cur.activities || 0) + '</b> 项 · 任务 <b>' + (cur.tasks || 0) + '</b> 条 · 谈心 <b>' + (cur.talks || 0) + '</b> 条</div>' +
          '<button class="btn btn-pri btn-xs" onclick="createManualSnapshotAction()">📸 立即拍摄一份安全快照</button>' +
        '</div>';

      if(!list.length){
        html += '<div class="empty-hint" style="padding:26px">暂未生成历史快照。点击右上角「📸 立即拍摄一份安全快照」可随时手动存档，桌面版每天也会自动在本地保留近 14 天快照。</div>';
      } else {
        html += '<div style="max-height:420px;overflow-y:auto">' + list.map(function(b){
          var c = b.counts || {};
          var ts = String(b.mtime || '').replace('T', ' ').slice(0, 19);
          var sz = b.size > 1024 ? (b.size / 1024).toFixed(1) + ' KB' : (b.size + ' B');
          return '<div class="snap-row">' +
            '<div style="min-width:0;flex:1">' +
              '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
                '<span class="src-tag ' + (b.kind === 'snapshot' ? 'src-union' : 'src-auto') + '">' + esc(b.tag || '快照') + '</span>' +
                '<b style="font-size:13px">' + esc(b.filename) + '</b>' +
                '<span style="font-size:11px;color:var(--ink3)">' + esc(sz) + '</span>' +
              '</div>' +
              '<div style="font-size:11.5px;color:var(--ink2);margin-top:4px">' +
                '🕒 ' + esc(ts) + ' ｜ 学生 <b>' + (c.students || 0) + '</b> · 活动 <b>' + (c.activities || 0) + '</b> · 任务 <b>' + (c.tasks || 0) + '</b> · 谈心 <b>' + (c.talks || 0) + '</b> · 学生会 <b>' + (c.unionEvents || 0) + '</b>' +
              '</div>' +
            '</div>' +
            '<button class="btn btn-soft btn-xs" onclick="restoreBackupAction(' + jsArg(b.filename) + ',' + jsArg(JSON.stringify(c)) + ')">⏪ 恢复到此快照</button>' +
          '</div>';
        }).join('') + '</div>';
      }
      html += '<div class="mfoot"><span style="font-size:11.5px;color:var(--ink3);margin-right:auto">🛡 每次恢复前会自动为当前状态拍摄「恢复前自动保护」快照，绝不丢数据</span><button class="btn btn-pri" onclick="closeModal()">关闭</button></div>';
      openModal('🕒 14 天自动快照与时光机恢复（共 ' + list.length + ' 份）', html, true);
    });
  };

  window.createManualSnapshotAction = function(){
    if(!window.wbDesktop || !window.wbDesktop.createSnapshot) return;
    window.flushSaveNow();
    window.wbDesktop.createSnapshot('manual').then(function(r){
      if(r && r.ok){
        toast('📸 已创建安全快照：' + r.filename);
        window.openBackupsModal();
      } else {
        toast('创建快照失败：' + ((r && r.error) || ''));
      }
    });
  };

  window.restoreBackupAction = function(filename, countsJson){
    var targetCounts = {};
    try{ targetCounts = JSON.parse(countsJson || '{}'); }catch(e){}
    window.uiConfirm({
      title: '确认恢复历史快照',
      message: '确定将工作台回滚到快照「' + filename + '」？',
      detailHtml:
        '<b>当前数据：</b>学生 ' + students.length + ' 人 · 活动 ' + activities.length + ' 项 · 任务 ' + tasks.length + ' 条 · 谈心 ' + talks.length + ' 条<br>' +
        '<b>目标快照：</b>学生 ' + (targetCounts.students || 0) + ' 人 · 活动 ' + (targetCounts.activities || 0) + ' 项 · 任务 ' + (targetCounts.tasks || 0) + ' 条 · 谈心 ' + (targetCounts.talks || 0) + ' 条<br>' +
        '<span style="color:var(--green)">✓ 恢复前系统会自动把当前状态保存为「恢复前自动保护」快照，随时可反悔。</span>',
      okText: '确认恢复此快照',
      danger: true
    }).then(function(ok){
      if(!ok) return;
      window.wbDesktop.restoreBackup(filename).then(function(r){
        if(!r || !r.ok){ toast('恢复失败：' + ((r && r.error) || '')); return; }
        applyStored(r.data);
        window.syncSavedSnapshotBaseline();
        syncSwatches();
        closeModal();
        renderWB();
        toast('⏪ 已成功恢复快照：' + filename);
      });
    });
  };

  // Protect importBackup with automatic pre-import snapshot + diff confirm
  var _origImportBackup = window.importBackup;
  window.importBackup = function(){
    if(window.wbDesktop && window.wbDesktop.importData){
      window.wbDesktop.importData().then(function(res){
        if(!res || !res.ok){
          if(res && !res.canceled) toast('导入失败：' + (res.error || '格式有误'));
          return;
        }
        var d = res.data || {};
        window.uiConfirm({
          title: '确认覆盖导入 JSON 备份',
          message: '导入备份将覆盖当前工作台内容（导入前会自动创建本地安全快照）。',
          detailHtml:
            '<b>当前数据：</b>学生 ' + students.length + ' 人 · 活动 ' + activities.length + ' 项 · 任务 ' + tasks.length + ' 条<br>' +
            '<b>备份文件：</b>学生 ' + (Array.isArray(d.students) ? d.students.length : 0) + ' 人 · 活动 ' + (Array.isArray(d.activities) ? d.activities.length : 0) + ' 项 · 任务 ' + (Array.isArray(d.tasks) ? d.tasks.length : 0) + ' 条',
          okText: '确认导入并覆盖',
          danger: true
        }).then(function(ok){
          if(!ok) return;
          var doApply = function(){
            applyStored(d);
            syncSwatches();
            renderWB();
            window.scheduleSave(true);
            toast('备份已恢复（原状态已自动拍快照保护）');
          };
          if(window.wbDesktop.createSnapshot){
            window.flushSaveNow();
            window.wbDesktop.createSnapshot('before-import').then(doApply, doApply);
          } else {
            doApply();
          }
        });
      });
      return;
    }
    if(typeof _origImportBackup === 'function') _origImportBackup();
  };

  /* ======================== 5. ACTIVITY <-> UNION BIDIRECTIONAL LINK ======================== */
  window.syncActToUnion = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    var linked = a.linkedUnionId ? unionEvents.find(function(u){ return u.id === a.linkedUnionId; }) : null;
    if(!linked){
      linked = unionEvents.find(function(u){ return u.linkedActivityId === a.id || (u.title === a.title && !u.linkedActivityId); });
    }
    if(linked){
      a.linkedUnionId = linked.id;
      linked.linkedActivityId = a.id;
      linked.title = a.title;
      linked.date = a.eventDate || a.deadline || linked.date;
      linked.budget = Number(a.budget || linked.budget || 0);
      linked.venue = a.location || linked.venue;
      linked.archived = !!a.archived;
      window.scheduleSave(false);
      state.unionView = '活动审批';
      setWbTab('union');
      toast('🔗 已双向同步并定位到「学院学生会」对应审批单');
      return;
    }
    var ue = normalizeUnionEvent({
      id: uid('ue'),
      title: a.title,
      dept: UNION_DEPTS.indexOf(a.dept) >= 0 ? a.dept : '办公室',
      owner: a.owner || '待定',
      date: a.eventDate || a.deadline || todayStr(),
      budget: Number(a.budget || 0),
      venue: a.location || '待定',
      stage: '老师初审',
      note: a.summary || '',
      archived: !!a.archived,
      linkedActivityId: a.id
    });
    a.linkedUnionId = ue.id;
    unionEvents.unshift(ue);
    renderWB(); window.scheduleSave(false);
    toast('🔗 已创建并双向关联至「学院学生会」审批台账');
  };

  window.openOrCreateActivityFromUnion = function(ueId){
    var ue = unionEvents.find(function(x){ return x.id === ueId; }); if(!ue) return;
    var act = ue.linkedActivityId ? activities.find(function(a){ return a.id === ue.linkedActivityId; }) : null;
    if(!act){
      act = activities.find(function(a){ return a.linkedUnionId === ue.id || (a.title === ue.title && !a.linkedUnionId); });
    }
    if(act){
      act.linkedUnionId = ue.id;
      ue.linkedActivityId = act.id;
      window.scheduleSave(false);
      setWbTab('act:' + act.id);
      toast('🔗 已进入关联活动作战室：' + act.title);
      return;
    }
    var newAct = normalizeActivity({
      id: uid('act'),
      title: ue.title,
      mainCat: '学生会',
      subCat: getSubCats('学生会')[0] || '文体活动',
      dept: ue.dept || '学生会',
      eventDate: ue.date || todayStr(),
      deadline: ue.date || todayStr(),
      location: ue.venue || '',
      owner: ue.owner || '',
      budget: Number(ue.budget || 0),
      summary: ue.note || ('关联自学院学生会「' + (ue.dept || '') + '」活动审批'),
      checklist: [
        { id: uid('ck'), t: '确认策划案与场地审批', done: UNION_STAGES.indexOf(ue.stage) >= 2, due: ue.date || todayStr() },
        { id: uid('ck'), t: '发布学生通知并核对参与名单', done: false, due: ue.date || todayStr() },
        { id: uid('ck'), t: '留存现场素材并跟进报销归档', done: ue.reimburseStatus === '已打款到账', due: ue.date || todayStr() }
      ],
      archived: !!ue.archived,
      linkedUnionId: ue.id,
      engine: 'union-link'
    });
    ue.linkedActivityId = newAct.id;
    activities.unshift(newAct);
    window.scheduleSave(false);
    setWbTab('act:' + newAct.id);
    toast('🔗 已一键生成关联活动作战室（含执行清单与材料库）');
  };

  window.syncLinkedRecords = function(source, obj){
    if(!obj) return;
    if(source === 'activity' && obj.linkedUnionId){
      var u = unionEvents.find(function(x){ return x.id === obj.linkedUnionId; });
      if(u){
        u.title = obj.title;
        if(obj.eventDate || obj.deadline) u.date = obj.eventDate || obj.deadline;
        if(typeof obj.budget !== 'undefined') u.budget = Number(obj.budget || 0);
        if(obj.location) u.venue = obj.location;
        u.archived = !!obj.archived;
      }
    } else if(source === 'union' && obj.linkedActivityId){
      var a = activities.find(function(x){ return x.id === obj.linkedActivityId; });
      if(a){
        a.title = obj.title;
        if(obj.date) a.eventDate = obj.date;
        if(typeof obj.budget !== 'undefined') a.budget = Number(obj.budget || 0);
        if(obj.venue) a.location = obj.venue;
        a.archived = !!obj.archived;
      }
    }
  };

  /* ======================== 6. KEYBOARD FLOW (Esc + Ctrl/Cmd+K COMMAND PALETTE + ?) ======================== */
  var _cmdItems = [];
  var _cmdIdx = 0;

  function buildCommandActions(){
    var acts = [
      { id: 'cmd_ingest', title: '导入上级通知 / 压缩包新建活动', sub: '支持 Word / PDF / ZIP / 微信QQ 文本', badge: '快捷操作', kw: 'daoru huodong xinjiang tongzhi zip word pdf 导入 活动 通知', run: function(){ openNoticeIngestModal(); } },
      { id: 'cmd_import_stu', title: '导入班级花名册 (Excel / CSV)', sub: '多工作表自动分班 + 冲突差异预览', badge: '花名册', kw: 'huamingce excel csv daoru xuesheng 导入 花名册 学生', run: function(){ setWbTab('crm'); openImportStudentsModal(); } },
      { id: 'cmd_vlookup', title: '⚡ 零公式 VLOOKUP 名单智能补全', sub: '粘贴姓名/学号秒补电话/宿舍/学号，支持重名消歧', badge: '减负神器', kw: 'vlookup buquan mingdan pipei 补全 名单 匹配', run: function(){ if(window.openVlookupModal) window.openVlookupModal(); } },
      { id: 'cmd_health', title: '🩺 花名册数据体检仪', sub: '检验 18 位身份证校验位、重复学号、缺失宿舍与家长电话', badge: '花名册', kw: 'tijian shenfenzheng chongfu jiancha 体检 身份证 查重', run: function(){ if(window.openRosterHealthModal) window.openRosterHealthModal(); } },
      { id: 'cmd_leave', title: '登记学生离校请假', sub: '自动监测超期未返校并穿透勿扰报警', badge: '安全', kw: 'qingjia xiaojia lixiao 请假 销假 离校', run: function(){ setWbTab('crm'); state.crmView = '请销假管理'; renderWB(); openLeaveModal(); } },
      { id: 'cmd_xlsx', title: '📊 导出原生 Excel (.xlsx) 花名册', sub: '纯文本防身份证与长学号变科学计数法', badge: '导出', kw: 'xlsx excel daochu 导出 表格', run: function(){ window.exportStudentsXlsx(false); } },
      { id: 'cmd_trash', title: '🗑 打开回收站（30 天误删恢复）', sub: '当前回收站 ' + (window.trashItems ? window.trashItems.length : 0) + ' 条记录', badge: '安全网', kw: 'huishouzhan shanchu huifu 回收站 恢复 撤销', run: function(){ window.openTrashModal(); } },
      { id: 'cmd_snap', title: '🕒 打开 14 天自动快照恢复', sub: '时光机对比恢复与手动安全快照', badge: '安全网', kw: 'kuaizhao beifen huifu 快照 备份 时光机', run: function(){ window.openBackupsModal(); } },
      { id: 'cmd_dark', title: '🌙 切换浅色 / 护眼柔光 / 深色模式', sub: '当前：' + (window.getColorModeLabel ? window.getColorModeLabel() : ''), badge: '外观', kw: 'dark light eyecare shense huyan 深色 浅色 护眼 夜间 模式', run: function(){ window.cycleColorMode(); } },
      { id: 'cmd_eyecare', title: '🍃 一键开启护眼柔光模式', sub: '低蓝光柔和豆沙绿纸张底色，久看花名册与文案不刺眼', badge: '护眼', kw: 'eyecare huyan lvse dousha 护眼 柔光 豆沙绿', run: function(){ window.applyColorMode('eyecare', false); } },
      { id: 'cmd_storage', title: '💾 收件存放目录与磁盘空间管理', sub: '自定义学生交件存放路径（如 D 盘）与一键清理空间', badge: '存储', kw: 'cunchu kongjian qingli mulu wenjian 存储 空间 清理 目录 硬盘', run: function(){ if(window.openStorageManagerModal) window.openStorageManagerModal(); } },
      { id: 'cmd_display', title: '🎨 外观、深色模式与全局字号缩放', sub: '支持 90% / 100% / 112% / 125% 字号调节', badge: '外观', kw: 'zihao suofang waiguan zhuti 字号 缩放 外观 主题', run: function(){ window.openDisplaySettingsModal(); } },
      { id: 'cmd_ai', title: '✨ 展开 / 折叠右侧 AI 副驾驶', sub: '自然语言驱动工作台 + 文件拖拽分析', badge: 'AI', kw: 'ai fujia assistant 助手 副驾驶', run: function(){ toggleAiPane(); } },
      { id: 'cmd_print', title: '🖨 定制打印 / 导出纸质台账', sub: '自动隐藏导航栏与按钮，适配 A4 清晰排版', badge: '打印', kw: 'dayin pdf print 打印 台账', run: function(){ window.openPrintOptionsModal(); } },
      { id: 'cmd_shortcuts', title: '⌨️ 查看全部键盘快捷键', sub: 'Ctrl+K / Esc / Ctrl+L / ?', badge: '帮助', kw: 'kuaijiejian shortcut help 快捷键 帮助', run: function(){ window.openShortcutsModal(); } }
    ];
    if(IS_DESKTOP){
      acts.push({ id: 'cmd_lock', title: '🔒 一键办公室隐私锁屏 (Ctrl/Cmd+L)', sub: '离开工位立即遮罩学生档案', badge: '隐私', kw: 'suoping lock yinsi 锁屏 隐私', run: function(){ triggerLockButton(); } });
    }
    ['overview'].concat(state.selected || []).forEach(function(k){
      var nm = k === 'overview' ? '活动中心（首页）' : (BOARDS[k] ? BOARDS[k].name : k);
      acts.push({
        id: 'go_' + k,
        title: '前往板块：' + nm,
        sub: k === 'overview' ? '首页总览、天气日历与动态活动池' : (BOARDS[k] ? BOARDS[k].desc : ''),
        badge: '跳转',
        kw: 'tiaozhuan bankuai ' + nm + ' ' + k,
        run: function(){ setWbTab(k); }
      });
    });
    return acts;
  }

  window.openGlobalSearchModal = function(){
    openModal('⌘ 命令面板与全站秒搜（Ctrl/Cmd + K）',
      '<input id="gSearchIn" class="inp" style="width:100%;font-size:14px;padding:10px 13px;margin-bottom:10px" placeholder="输入动作命令（如 深色/VLOOKUP/回收站/快照/导出）或搜学生/学号/宿舍/活动…" oninput="renderGlobalSearchHits(this.value)" onkeydown="handleCmdPaletteKeydown(event)">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:var(--ink3);margin-bottom:8px">' +
        '<span>支持 <span class="cmd-kbd">↑</span> <span class="cmd-kbd">↓</span> 选中 · <span class="cmd-kbd">Enter</span> 执行 · <span class="cmd-kbd">Esc</span> 关闭</span>' +
        '<span class="linkbtn" onclick="openShortcutsModal()">查看全部快捷键 (?)</span>' +
      '</div>' +
      '<div id="gSearchResults" style="max-height:420px;overflow-y:auto"></div>',
      true
    );
    setTimeout(function(){
      var el = document.getElementById('gSearchIn');
      if(el){ el.focus(); window.renderGlobalSearchHits(''); }
    }, 25);
  };

  window.renderGlobalSearchHits = function(q){
    var box = document.getElementById('gSearchResults'); if(!box) return;
    var kw = String(q || '').trim().toLowerCase();
    _cmdItems = [];
    _cmdIdx = 0;

    var allActions = buildCommandActions();
    var matchedActions = kw
      ? allActions.filter(function(a){ return (a.title + ' ' + a.sub + ' ' + a.kw).toLowerCase().indexOf(kw) >= 0; }).slice(0, 8)
      : allActions.slice(0, 8);

    var html = '';
    if(matchedActions.length){
      html += '<div class="grp-label" style="margin-top:0">⚡ 快捷命令（' + matchedActions.length + '）</div>';
      matchedActions.forEach(function(a){
        var idx = _cmdItems.length;
        _cmdItems.push({ run: a.run });
        html += '<div class="search-hit ' + (idx === 0 ? 'kbd-on' : '') + '" data-cmd-idx="' + idx + '" onclick="execCmdPaletteItem(' + idx + ')">' +
          '<div style="min-width:0"><b style="font-size:13px">' + esc(a.title) + '</b><div style="font-size:11.5px;color:var(--ink3)">' + esc(a.sub) + '</div></div>' +
          '<span class="src-tag src-auto">' + esc(a.badge) + '</span></div>';
      });
    }

    if(kw){
      var stuHits = students.filter(function(s){
        return [s.n, s.sid, s.grade, s.cls, s.dorm, s.phone, s.parentPhone, s.idCard, s.note, s.enrollStatus].join(' ').toLowerCase().indexOf(kw) >= 0;
      }).slice(0, 8);
      if(stuHits.length){
        html += '<div class="grp-label">👥 学生档案（' + stuHits.length + '）</div>';
        stuHits.forEach(function(s){
          var idx = _cmdItems.length;
          _cmdItems.push({ run: function(){ openStudentDetail(s.id); } });
          html += '<div class="search-hit ' + (idx === 0 ? 'kbd-on' : '') + '" data-cmd-idx="' + idx + '" onclick="execCmdPaletteItem(' + idx + ')">' +
            '<div><b>' + esc(s.n) + '</b> <span class="src-tag src-crm">' + esc(s.cls) + '</span> <span style="font-size:12px;color:var(--ink2)">' + esc(s.sid) + ' · ' + esc(s.dorm || '未填宿舍') + '</span></div>' +
            '<div style="display:flex;gap:5px" onclick="event.stopPropagation()">' +
              (s.phone ? '<button class="btn btn-soft btn-xs" onclick="copyText(' + jsArg(s.phone) + ',\'已复制电话\')">复制电话</button>' : '') +
              (s.dorm ? '<button class="btn btn-gho btn-xs" onclick="copyText(' + jsArg(s.dorm) + ',\'已复制宿舍\')">复制宿舍</button>' : '') +
            '</div></div>';
        });
      }
      var actHits = activities.filter(function(a){
        return [a.title, a.dept, a.location, a.owner, a.summary, a.rawText].join(' ').toLowerCase().indexOf(kw) >= 0;
      }).slice(0, 6);
      if(actHits.length){
        html += '<div class="grp-label">📌 活动板块（' + actHits.length + '）</div>';
        actHits.forEach(function(a){
          var idx = _cmdItems.length;
          _cmdItems.push({ run: function(){ setWbTab('act:' + a.id); } });
          html += '<div class="search-hit ' + (idx === 0 ? 'kbd-on' : '') + '" data-cmd-idx="' + idx + '" onclick="execCmdPaletteItem(' + idx + ')">' +
            '<div><b>' + esc(a.title) + '</b> <span class="src-tag src-auto">' + esc(a.mainCat || a.category) + '</span></div>' +
            '<span style="font-size:12px;color:var(--ink3)">截止 ' + esc(a.deadline || '待定') + '</span></div>';
        });
      }
      var taskHits = tasks.filter(function(t){ return String(t.t || '').toLowerCase().indexOf(kw) >= 0; }).slice(0, 5);
      if(taskHits.length){
        html += '<div class="grp-label">✅ 任务清单（' + taskHits.length + '）</div>';
        taskHits.forEach(function(t){
          var idx = _cmdItems.length;
          _cmdItems.push({ run: function(){ setWbTab('task'); } });
          html += '<div class="search-hit ' + (idx === 0 ? 'kbd-on' : '') + '" data-cmd-idx="' + idx + '" onclick="execCmdPaletteItem(' + idx + ')">' +
            '<div>' + esc(t.t) + '</div><span style="font-size:12px;color:var(--ink3)">' + esc(t.date) + '</span></div>';
        });
      }
      var talkHits = talks.filter(function(t){ return [t.stu, t.cls, t.summary, t.action, t.type].join(' ').toLowerCase().indexOf(kw) >= 0; }).slice(0, 4);
      if(talkHits.length){
        html += '<div class="grp-label">💬 谈心谈话（' + talkHits.length + '）</div>';
        talkHits.forEach(function(t){
          var idx = _cmdItems.length;
          _cmdItems.push({ run: function(){ setWbTab('care'); } });
          html += '<div class="search-hit ' + (idx === 0 ? 'kbd-on' : '') + '" data-cmd-idx="' + idx + '" onclick="execCmdPaletteItem(' + idx + ')">' +
            '<div><b>' + esc(t.stu) + '</b> · ' + esc((t.summary || '').slice(0, 40)) + '</div><span style="font-size:12px;color:var(--ink3)">' + esc(t.date) + '</span></div>';
        });
      }
    }
    if(!html) html = '<div class="empty-hint">未找到与「' + esc(q) + '」匹配的命令或记录</div>';
    box.innerHTML = html;
  };

  window.execCmdPaletteItem = function(idx){
    var item = _cmdItems[idx];
    if(!item || typeof item.run !== 'function') return;
    closeModal();
    setTimeout(function(){ item.run(); }, 15);
  };

  window.handleCmdPaletteKeydown = function(e){
    if(!_cmdItems.length) return;
    if(e.key === 'ArrowDown' || e.key === 'ArrowUp'){
      e.preventDefault();
      _cmdIdx = e.key === 'ArrowDown' ? (_cmdIdx + 1) % _cmdItems.length : (_cmdIdx - 1 + _cmdItems.length) % _cmdItems.length;
      document.querySelectorAll('#gSearchResults .search-hit').forEach(function(el){
        var on = Number(el.dataset.cmdIdx) === _cmdIdx;
        el.classList.toggle('kbd-on', on);
        if(on) el.scrollIntoView({ block: 'nearest' });
      });
    } else if(e.key === 'Enter'){
      e.preventDefault();
      window.execCmdPaletteItem(_cmdIdx);
    }
  };

  window.openShortcutsModal = function(){
    var rows = [
      ['Ctrl / Cmd + K', '打开全站命令面板与跨模块秒搜（支持 ↑↓ 选中 Enter 执行）'],
      ['Esc', '逐层关闭确认弹窗 → 主弹窗 → 顶部日历浮层 → 悬停卡片 → 折叠 AI 面板'],
      ['Ctrl / Cmd + L', '一键启动办公室隐私锁屏（桌面版）'],
      ['?', '在非输入状态下呼出本快捷键速查表'],
      ['Shift + 点击复选框', '在花名册表格中快速连续范围勾选多名学生'],
      ['Enter / Shift+Enter', '在 AI 副驾驶输入框中直接发送消息 / 换行']
    ];
    openModal('⌨️ 键盘快捷键一览',
      '<div class="tbl-wrap"><table class="crm-table"><thead><tr><th style="width:36%">快捷键</th><th>功能说明</th></tr></thead><tbody>' +
      rows.map(function(r){ return '<tr><td><span class="cmd-kbd">' + esc(r[0]) + '</span></td><td>' + esc(r[1]) + '</td></tr>'; }).join('') +
      '</tbody></table></div><div class="mfoot"><button class="btn btn-pri" onclick="closeModal()">知道了</button></div>'
    );
  };

  // Global Esc layered dismissal & '?' shortcut
  document.addEventListener('keydown', function(e){
    if(e.key === 'Escape'){
      var cm = document.getElementById('v110ConfirmMask');
      if(cm && cm.classList.contains('show')){ e.preventDefault(); closeConfirmDialog(false); return; }
      var am = document.getElementById('appModal');
      if(am && am.classList.contains('show')){ e.preventDefault(); closeModal(); return; }
      var cal = document.getElementById('topCalPopover');
      if(cal && cal.classList.contains('show')){ e.preventDefault(); cal.classList.remove('show'); return; }
      var rh = document.getElementById('richHoverCard');
      if(rh && rh.classList.contains('show')){ e.preventDefault(); rh.classList.remove('show'); return; }
      var tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
      if(tag !== 'input' && tag !== 'textarea' && tag !== 'select' && state.aiCopilotOpen && typeof toggleAiPane === 'function'){
        e.preventDefault(); toggleAiPane(false);
      }
      return;
    }
    if(e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey){
      var t = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
      if(t !== 'input' && t !== 'textarea' && t !== 'select' && !(document.activeElement && document.activeElement.isContentEditable)){
        e.preventDefault();
        window.openShortcutsModal();
      }
    }
  });

  /* ======================== 7. DARK MODE & GLOBAL FONT ZOOM ======================== */
  var _sysDarkMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function resolveEffectiveMode(mode){
    if(mode === 'dark') return 'dark';
    if(mode === 'eyecare') return 'eyecare';
    if(mode === 'light') return 'light';
    return (_sysDarkMq && _sysDarkMq.matches) ? 'dark' : 'light';
  }

  window.getColorModeLabel = function(){
    var m = state.colorMode || 'light';
    return m === 'dark' ? '深色夜间' : (m === 'eyecare' ? '护眼柔光' : (m === 'auto' ? '跟随系统' : '浅色清爽'));
  };

  window.applyColorMode = function(mode, silent){
    if(['light', 'eyecare', 'dark', 'auto'].indexOf(mode) < 0) mode = 'light';
    state.colorMode = mode;
    try{ localStorage.setItem(STORE_KEY + '_color_mode', mode); }catch(e){}
    var eff = resolveEffectiveMode(mode);
    document.body.setAttribute('data-mode', eff);
    var metaTheme = document.querySelector('meta[name="theme-color"]');
    if(metaTheme) metaTheme.setAttribute('content', eff === 'dark' ? '#0f172a' : (eff === 'eyecare' ? '#e5efe4' : '#3370ff'));
    var btn = document.getElementById('topDarkBtn');
    if(btn){
      btn.textContent = eff === 'dark' ? '🌙' : (eff === 'eyecare' ? '🍃' : '☀️');
      btn.setAttribute('data-tip', '切换外观模式（当前：' + window.getColorModeLabel() + '，点击在浅色/护眼/深色/系统间轮换）');
    }
    if(!silent) toast('已切换外观：' + window.getColorModeLabel());
  };

  window.cycleColorMode = function(){
    var order = ['light', 'eyecare', 'dark', 'auto'];
    var idx = order.indexOf(state.colorMode || 'light');
    window.applyColorMode(order[(idx + 1) % order.length], false);
  };

  if(_sysDarkMq && _sysDarkMq.addEventListener){
    _sysDarkMq.addEventListener('change', function(){
      if(state.colorMode === 'auto') window.applyColorMode('auto', true);
    });
  }

  window.applyUiZoom = function(pct, silent){
    var valid = [90, 100, 112, 125];
    pct = valid.indexOf(Number(pct)) >= 0 ? Number(pct) : 100;
    state.uiZoom = pct;
    try{ localStorage.setItem(STORE_KEY + '_ui_zoom', String(pct)); }catch(e){}
    if(window.wbDesktop && window.wbDesktop.setZoomFactor){
      window.wbDesktop.setZoomFactor(pct / 100);
      document.documentElement.style.zoom = '';
    } else {
      document.documentElement.style.zoom = pct === 100 ? '' : (pct + '%');
    }
    if(!silent) toast('🔠 界面字号缩放已调至 ' + pct + '%');
  };

  window.openDisplaySettingsModal = function(){
    var m = state.colorMode || 'light';
    var z = state.uiZoom || 100;
    var curTheme = document.body.getAttribute('data-theme') || '';
    var modes = [
      ['light', '☀️ 浅色清爽', '白天高对比办公室默认界面'],
      ['eyecare', '🍃 护眼柔光', '低蓝光柔和豆沙绿，长时间看表不累眼'],
      ['dark', '🌙 深色夜间', '夜间加班、宿舍查寝低眩光暗色'],
      ['auto', '🖥 跟随系统', '随 Windows / macOS 自动切换明暗']
    ];
    var zooms = [
      [90, '90% 紧凑', '一屏查看更多列'],
      [100, '100% 标准', '默认推荐字号'],
      [112, '112% 舒适', '微放大更轻松'],
      [125, '125% 大字护眼', '高分屏/久看更清晰']
    ];
    var themes = [
      ['', '经典蓝', '#3370ff'],
      ['purple', '星云紫', '#7c5cff'],
      ['teal', '青碧绿', '#0ea5a4'],
      ['orange', '暖阳橙', '#e8791a'],
      ['pink', '胭脂粉', '#e0529c']
    ];
    openModal('🌙 外观模式、主题色与字号缩放',
      '<div class="grp-label" style="margin-top:0">1. 明暗与护眼外观模式（与 5 套品牌色完全独立）</div>' +
      '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px">' +
        modes.map(function(it){
          return '<button class="onboard-step" style="cursor:pointer;text-align:left;' + (m === it[0] ? 'border-color:var(--brand);background:var(--brand-soft)' : '') + '" onclick="applyColorMode(\'' + it[0] + '\');openDisplaySettingsModal()">' +
            '<b style="font-size:13px">' + it[1] + '</b><span style="font-size:11.5px;color:var(--ink2)">' + it[2] + '</span></button>';
        }).join('') +
      '</div>' +
      '<div class="grp-label">2. 全局界面字号缩放</div>' +
      '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px">' +
        zooms.map(function(it){
          return '<button class="onboard-step" style="cursor:pointer;text-align:left;' + (z === it[0] ? 'border-color:var(--brand);background:var(--brand-soft)' : '') + '" onclick="applyUiZoom(' + it[0] + ');openDisplaySettingsModal()">' +
            '<b style="font-size:13px">' + it[1] + '</b><span style="font-size:11px;color:var(--ink2)">' + it[2] + '</span></button>';
        }).join('') +
      '</div>' +
      '<div class="grp-label">3. 品牌强调色</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
        themes.map(function(th){
          return '<button class="btn ' + (curTheme === th[0] ? 'btn-pri' : 'btn-gho') + ' btn-sm" onclick="setTheme(' + jsArg(th[0]) + ');openDisplaySettingsModal()">' +
            '<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:' + th[2] + ';margin-right:5px"></span>' + th[1] + '</button>';
        }).join('') +
      '</div>' +
      '<div class="mfoot"><button class="btn btn-pri" onclick="closeModal()">完成</button></div>',
      true
    );
  };

  /* ======================== 8. NATIVE .XLSX SAFE EXPORT & PRINT CUSTOMIZER ======================== */
  window.exportXlsxFile = function(filename, sheets){
    var safeFile = /\.xlsx$/i.test(filename) ? filename : (filename.replace(/\.[^.]+$/, '') + '.xlsx');
    if(window.wbDesktop && window.wbDesktop.exportXlsx){
      window.wbDesktop.exportXlsx(safeFile, sheets).then(function(r){
        if(r && r.ok) toast('📊 已导出原生 Excel (.xlsx)：' + r.path);
        else if(r && !r.canceled) toast('导出 Excel 失败：' + (r.error || ''));
      });
      return;
    }
    // Standalone HTML fallback: safe formula-neutralized CSV
    var first = Array.isArray(sheets) && sheets[0] ? sheets[0] : { headers: [], rows: [] };
    var csv = toCsv(first.headers || [], first.rows || []);
    saveTextFile(safeFile.replace(/\.xlsx$/i, '.csv'), csv);
    toast('浏览器模式已自动降级导出防公式注入 CSV（桌面版直接输出原生 .xlsx）');
  };

  window.exportStudentsXlsx = function(onlyFiltered, customList){
    var list = customList || (onlyFiltered ? filteredStudents() : students);
    if(!list.length){ toast('当前没有可导出的学生数据'); return; }
    var headers = ['年级', '班级', '学号', '姓名', '性别', '学籍状态', '异动/到期日', '联系方式', '宿舍楼', '宿舍号', '床位号', '宿舍(合并)', '身份证号', '家长电话', '标签', '政治面貌', '生源地', '当前状态', '备注'];
    var toRow = function(s){
      return [
        s.grade || '', s.cls || '', s.sid || '', s.n || '', s.gender || '',
        s.enrollStatus || '在籍', s.statusDueDate || '',
        s.phone || '', s.dormBuilding || '', s.dormRoom || '', s.dormBed || '', formatDormFull(s),
        s.idCardProtected ? '（电脑端脱敏）' : (s.idCard || ''),
        s.parentPhone || '', s.type || '', s.politics || '', s.origin || '', s.status || '', s.note || ''
      ];
    };
    var sheets = [{ name: '花名册总表', headers: headers, rows: list.map(toRow) }];
    // Also split by class if multiple classes exist (convenient for school reporting!)
    var byCls = {};
    list.forEach(function(s){ var c = s.cls || '未分班'; (byCls[c] = byCls[c] || []).push(s); });
    var clsNames = Object.keys(byCls).sort();
    if(clsNames.length > 1 && clsNames.length <= 20){
      clsNames.forEach(function(c){
        sheets.push({ name: c, headers: headers, rows: byCls[c].map(toRow) });
      });
    }
    var tag = onlyFiltered && state.stuClass !== '全部' ? (state.stuClass + '-') : '';
    window.exportXlsxFile('本科生花名册-' + tag + todayStr() + '.xlsx', sheets);
  };

  window.exportActivitiesXlsx = function(){
    var headers = ['状态', '大类', '子分类', '活动名称', '牵头部门', '面向群体', '截止日期', '开展日期', '地点', '联系人', '联系方式', '预算(元)', '附件数', '执行进度', '核心要求'];
    var rows = activities.map(function(a){
      var pg = actProgress(a);
      return [a.archived ? '已归档' : '进行中', a.mainCat || '班级', a.subCat || '', a.title, a.dept || '', a.audience || '', a.deadline || '', a.eventDate || '', a.location || '', a.owner || '', a.contact || '', String(a.budget || 0), String(actAttachments(a).length), pg.done + '/' + pg.total + ' (' + pg.pct + '%)', a.summary || ''];
    });
    window.exportXlsxFile('辅导员活动中心总表-' + todayStr() + '.xlsx', [{ name: '活动总表', headers: headers, rows: rows }]);
  };

  window.exportUnionXlsx = function(){
    var evHeaders = ['状态', '活动名称', '主办部门', '负责同学', '日期', '预算(元)', '审批阶段', '报销进度', '场地', '备注'];
    var evRows = unionEvents.map(function(e){
      return [e.archived ? '已归档' : '进行中', e.title, e.dept, e.owner, e.date, String(e.budget || 0), e.stage, e.reimburseStatus || '未开票', e.venue, e.note];
    });
    var memHeaders = ['部门', '职务', '姓名', '班级', '手机号', '负责专项'];
    var memRows = unionMembers.map(function(m){ return [m.dept, m.role, m.n, m.cls, m.phone, m.duty]; });
    window.exportXlsxFile('学院学生会台账-' + todayStr() + '.xlsx', [
      { name: '学生会活动与报销', headers: evHeaders, rows: evRows },
      { name: '学生会骨干通讯录', headers: memHeaders, rows: memRows }
    ]);
  };

  window.exportTalksXlsx = function(){
    var headers = ['日期', '学生姓名', '班级', '谈心主题', '关注等级', '地点', '核心情况摘要', '帮扶跟进措施'];
    var rows = talks.map(function(t){
      return [t.date, t.stu, t.cls, t.type, t.risk, t.place, t.summary, t.action];
    });
    window.exportXlsxFile('辅导员谈心谈话台账-' + todayStr() + '.xlsx', [{ name: '谈心谈话台账', headers: headers, rows: rows }]);
  };

  window.openPrintOptionsModal = function(){
    openModal('🖨 定制打印 / 导出纸质台账',
      '<div class="fgrid">' +
        '<div class="fitem full"><label>纸质台账抬头标题</label><input class="inp" id="prTitle" value="本科生辅导员工作台账（' + todayStr() + '）"></div>' +
        '<div class="fitem"><label>打印内容</label><select class="sel" id="prScope">' +
          '<option value="current">当前打开页面直接打印（自动隐藏侧栏与按钮）</option>' +
          '<option value="roster">定制花名册签到表 / 名单表（可带签字栏）</option>' +
          '<option value="talks">规范谈心谈话迎检台账（A4 表格）</option>' +
        '</select></div>' +
        '<div class="fitem"><label>隐私脱敏</label><select class="sel" id="prMask"><option value="1" selected>脱敏隐藏身份证/手机号</option><option value="0">完整明文打印</option></select></div>' +
        '<div class="fitem full"><label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" id="prSign" checked> 底部附辅导员签字栏与打印日期</label></div>' +
      '</div>' +
      '<div class="mfoot">' +
        '<button class="btn btn-gho" onclick="closeModal()">取消</button>' +
        '<button class="btn btn-pri" onclick="runCustomPrintAction()">开始打印 / 导出 PDF</button>' +
      '</div>'
    );
  };

  window.runCustomPrintAction = function(){
    var title = (document.getElementById('prTitle') && document.getElementById('prTitle').value.trim()) || '辅导员工作台账';
    var scope = (document.getElementById('prScope') && document.getElementById('prScope').value) || 'current';
    var doMask = (document.getElementById('prMask') && document.getElementById('prMask').value) === '1';
    var withSign = !!(document.getElementById('prSign') && document.getElementById('prSign').checked);
    closeModal();
    if(scope === 'current'){
      setTimeout(function(){ window.print(); }, 120);
      return;
    }
    var bodyHtml = '';
    if(scope === 'roster'){
      var list = filteredStudents();
      bodyHtml = '<table><thead><tr><th>序号</th><th>班级</th><th>学号</th><th>姓名</th><th>学籍</th><th>宿舍</th><th>联系方式</th><th>签字确认</th></tr></thead><tbody>' +
        list.map(function(s, i){
          var ph = doMask && s.phone ? maskPhone(s.phone) : (s.phone || '-');
          return '<tr><td>' + (i + 1) + '</td><td>' + esc(s.cls) + '</td><td>' + esc(s.sid) + '</td><td><b>' + esc(s.n) + '</b></td><td>' + esc(s.enrollStatus || '在籍') + '</td><td>' + esc(formatDormFull(s) || '-') + '</td><td>' + esc(ph) + '</td><td style="width:90px"></td></tr>';
        }).join('') + '</tbody></table>';
    } else {
      bodyHtml = '<table><thead><tr><th>日期</th><th>姓名/班级</th><th>主题/等级</th><th>谈心情况与跟进措施</th></tr></thead><tbody>' +
        talks.slice().sort(byDate).reverse().map(function(t){
          return '<tr><td style="width:90px">' + esc(t.date) + '</td><td style="width:110px"><b>' + esc(t.stu) + '</b><br>' + esc(t.cls || '') + '</td><td style="width:95px">' + esc(t.type) + '<br>等级：' + esc(t.risk) + '</td><td><b>情况：</b>' + esc(t.summary) + '<br><b>措施：</b>' + esc(t.action || '-') + '</td></tr>';
        }).join('') + '</tbody></table>';
    }
    var docHtml = '<!DOCTYPE html><html><head><meta charset="UTF-8"><style>body{font-family:"PingFang SC","Microsoft YaHei",sans-serif;padding:20px;color:#111;font-size:12.5px}h1{text-align:center;font-size:19px;margin-bottom:14px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #333;padding:6px 8px;text-align:left}th{background:#f1f5f9}.sign{margin-top:24px;display:flex;justify-content:space-between;font-size:12.5px;color:#333}</style></head><body>' +
      '<h1>' + esc(title) + '</h1>' + bodyHtml +
      (withSign ? '<div class="sign"><span>辅导员签字：__________________</span><span>打印日期：' + todayStr() + '</span></div>' : '') +
      '</body></html>';
    if(window.wbDesktop && window.wbDesktop.printHtmlPdf){
      window.wbDesktop.printHtmlPdf(title.replace(/[\\/:*?"<>|]/g, '_') + '.pdf', docHtml).then(function(r){
        if(r && r.ok) toast('📄 已生成打印版 PDF：' + r.path);
      });
    } else {
      var w = window.open('', '_blank');
      if(w){ w.document.write(docHtml); w.document.close(); setTimeout(function(){ w.print(); }, 200); }
    }
  };

  /* ======================== INIT CORE SETTINGS ======================== */
  window.initV110Core = function(){
    try{
      var savedMode = localStorage.getItem(STORE_KEY + '_color_mode') || 'light';
      window.applyColorMode(savedMode, true);
      var savedZoom = Number(localStorage.getItem(STORE_KEY + '_ui_zoom') || '100');
      if(savedZoom && savedZoom !== 100) window.applyUiZoom(savedZoom, true);
    }catch(e){}
    purgeExpiredTrash();
    window.updateTrashBadge();
    window.syncSavedSnapshotBaseline();
    // Register Shell-Only Mobile PWA Service Worker (strictly in mobile http/https mode)
    if(IS_MOBILE && 'serviceWorker' in navigator && /^https?:$/i.test(location.protocol)){
      navigator.serviceWorker.register('/sw.js').catch(function(){});
    }
  };
})();
