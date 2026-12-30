/* ==========================================================================
   辅导员工作台 v1.2.0 — 体验与自动化收件审核工作室 (v120-studio.js)
   包含：
   1. 右侧 AI 副驾驶栏拖拽自由调宽（300~680px，双击复位，自动记忆）
   2. 导入活动二合一弹窗（支持同时添加/拖拽多个文件或压缩包 + 粘贴微信/QQ文本联合解析）
   3. 活动参选名单与逐人四态材料审核工作台（全员必交 / 部分学生参选切换）
   4. 多材料槽位 + 积木式活动命名规则引擎 + 中途改规则全量磁盘重命名
   5. 学生手机扫码自动交件通道（学号+姓名校验、范围自设、默认 50MB、自动入仓改名）
   6. 后台目录整理、审核通过打包 ZIP（含台账）、线下文件拖入自动改名与存储空间治理
   ========================================================================== */
(function(){
  'use strict';

  var DEFAULT_AI_W = 372;
  var AI_W_KEY = STORE_KEY + '_ai_width';
  var NAMING_TOKENS = [
    ['{班级}', '班级'], ['{学号}', '学号'], ['{姓名}', '姓名'],
    ['{活动名}', '活动名'], ['{材料项}', '材料项'], ['{年级}', '年级'],
    ['{宿舍}', '宿舍'], ['{提交日期}', '日期'], ['{序号}', '序号']
  ];

  /* ======================== 1. AI COPILOT PANE DRAG RESIZER ======================== */
  function clampAiWidth(w){
    var maxW = Math.min(680, Math.max(360, Math.floor(window.innerWidth * 0.55)));
    return Math.max(300, Math.min(maxW, Math.round(Number(w) || DEFAULT_AI_W)));
  }

  window.setAiPaneWidth = function(w, persist){
    var clamped = clampAiWidth(w);
    document.documentElement.style.setProperty('--ai-w', clamped + 'px');
    if(persist){
      try{ localStorage.setItem(AI_W_KEY, String(clamped)); }catch(e){}
    }
    return clamped;
  };

  window.initAiPaneResizer = function(){
    try{
      var saved = Number(localStorage.getItem(AI_W_KEY));
      if(saved >= 300) window.setAiPaneWidth(saved, false);
    }catch(e){}
    var handle = document.getElementById('aiResizer');
    if(!handle || handle._bound) return;
    handle._bound = true;

    handle.addEventListener('mousedown', function(e){
      if(e.button !== 0 || !document.body.classList.contains('ai-open')) return;
      e.preventDefault();
      document.body.classList.add('ai-resizing');
      var curW = DEFAULT_AI_W;
      var onMove = function(mv){
        curW = window.setAiPaneWidth(window.innerWidth - mv.clientX, false);
        var p = document.getElementById('aiPane');
        if(p) void p.offsetWidth;
      };
      var onUp = function(){
        var p = document.getElementById('aiPane');
        if(p) void p.offsetWidth;
        document.body.classList.remove('ai-resizing');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        try{ localStorage.setItem(AI_W_KEY, String(curW)); }catch(err){}
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    handle.addEventListener('dblclick', function(e){
      e.preventDefault();
      window.setAiPaneWidth(DEFAULT_AI_W, true);
      toast('已恢复右侧 AI 栏默认宽度（372px）');
    });

    window.addEventListener('resize', function(){
      try{
        var saved = Number(localStorage.getItem(AI_W_KEY));
        if(saved >= 300) window.setAiPaneWidth(saved, false);
      }catch(e){}
    });
  };

  /* ======================== 2. COMBINED FILE + TEXT NOTICE INGEST MODAL ======================== */
  var _ingestFiles = []; // [{ path, name, size, fileObj }]

  function renderIngestFilesList(){
    var box = document.getElementById('v120IngestFilesList');
    if(!box) return;
    if(!_ingestFiles.length){
      box.innerHTML = '<div style="font-size:11.5px;color:var(--ink3);margin-top:6px">暂未附加文件（可仅贴文本、仅放文件，或<b>文件与文本同时一起提交解析</b>）</div>';
      return;
    }
    box.innerHTML = '<div class="ingest-files-list">' + _ingestFiles.map(function(f, idx){
      return '<span class="ingest-file-chip" title="' + esc(f.name) + '">📎 <span>' + esc(f.name) + '</span>' +
        (f.size ? '<em style="font-style:normal;color:var(--ink3);font-size:11px">(' + formatFileSize(f.size) + ')</em>' : '') +
        '<button title="移除此文件" onclick="removeIngestPendingFile(' + idx + ')">×</button></span>';
    }).join('') + '</div>';
  }

  window.removeIngestPendingFile = function(idx){
    _ingestFiles.splice(idx, 1);
    renderIngestFilesList();
  };

  window.addIngestDesktopFiles = function(){
    if(window.wbDesktop && window.wbDesktop.pickNoticeFiles){
      window.wbDesktop.pickNoticeFiles().then(function(r){
        if(!r || !r.ok) return;
        var fps = r.filePaths || (r.filePath ? [r.filePath] : []);
        fps.forEach(function(fp){
          if(!fp || _ingestFiles.some(function(x){ return x.path === fp; })) return;
          var name = fp.split(/[\\/]/).pop() || fp;
          _ingestFiles.push({ path: fp, name: name, size: 0 });
        });
        renderIngestFilesList();
      });
      return;
    }
    var inp = document.getElementById('v120BrowserIngestFile');
    if(!inp){
      inp = document.createElement('input');
      inp.type = 'file';
      inp.id = 'v120BrowserIngestFile';
      inp.multiple = true;
      inp.accept = '.txt,.md,.csv,.html,.htm,.json';
      inp.style.display = 'none';
      document.body.appendChild(inp);
    }
    inp.onchange = function(){
      Array.prototype.slice.call(inp.files || []).forEach(function(f){
        _ingestFiles.push({ path: '', name: f.name, size: f.size, fileObj: f });
      });
      inp.value = '';
      renderIngestFilesList();
    };
    inp.click();
  };

  window.openNoticeIngestModal = function(initialFilePaths){
    _ingestFiles = [];
    if(Array.isArray(initialFilePaths)){
      initialFilePaths.forEach(function(item){
        if(typeof item === 'string' && item){
          _ingestFiles.push({ path: item, name: item.split(/[\\/]/).pop() || item, size: 0 });
        } else if(item && item.name){
          _ingestFiles.push(item);
        }
      });
    }
    var hasAi = state.aiStatus && state.aiStatus.enabled && state.aiStatus.hasKey;
    openModal('📥 导入活动通知（支持「文件 / 压缩包 + 通知文本」同时提交）',
      '<div class="drop-zone" id="v120IngestDrop" style="margin-bottom:12px">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
          '<div style="font-size:12.5px"><b>① 添加通知文件 / 压缩包（可多次追加，可选）：</b><br><span style="color:var(--ink2);font-size:11.5px">直接把 ZIP 压缩包、Word (.docx)、PDF、Excel、图片拖到这里，添加后不会跳转，可继续在下方粘贴微信补充文字</span></div>' +
          '<button class="btn btn-soft btn-sm" onclick="addIngestDesktopFiles()">+ 选择 / 追加文件</button>' +
        '</div>' +
        '<div id="v120IngestFilesList"></div>' +
      '</div>' +
      '<div style="font-size:12.5px;font-weight:600;margin-bottom:5px">② 粘贴微信 / QQ 通知原文或补充要求（可与上方文件同时提交）：</div>' +
      '<textarea class="txta" id="v120IngestText" rows="6" placeholder="例如：把领导在微信群发的一段话（含最新截止时间、名额限制、命名格式要求等）直接粘在这里，同时上面挂上领导发的 Word/压缩包附件，系统将自动融合解析！"></textarea>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:10px;font-size:12px;color:var(--ink2)">' +
        '<label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="v120PreferAi" ' + (hasAi ? 'checked' : '') + '> 优先使用已配置的第三方 AI 深度整合' + (hasAi ? '（' + esc(state.aiStatus.model || 'AI') + '）' : '（当前未配置 Key，将自动用本地离线引擎）') + '</label>' +
      '</div>' +
      '<div class="mfoot">' +
        '<button class="btn btn-gho" onclick="closeModal()">取消</button>' +
        '<button class="btn btn-pri" onclick="runCombinedNoticeIngest()">✨ 融合文件与文本，一键智能解析</button>' +
      '</div>',
      true
    );
    renderIngestFilesList();
    setTimeout(function(){
      var dz = document.getElementById('v120IngestDrop');
      if(!dz) return;
      dz.ondragover = function(e){ e.preventDefault(); dz.classList.add('over'); };
      dz.ondragleave = function(){ dz.classList.remove('over'); };
      dz.ondrop = function(e){
        e.preventDefault(); dz.classList.remove('over');
        var files = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || []);
        files.forEach(function(f){
          var fp = (window.wbDesktop && window.wbDesktop.getPathForFile) ? window.wbDesktop.getPathForFile(f) : '';
          if(fp){
            if(!_ingestFiles.some(function(x){ return x.path === fp; })){
              _ingestFiles.push({ path: fp, name: f.name, size: f.size });
            }
          } else {
            _ingestFiles.push({ path: '', name: f.name, size: f.size, fileObj: f });
          }
        });
        renderIngestFilesList();
      };
    }, 20);
  };

  window.runCombinedNoticeIngest = function(){
    var extraText = (document.getElementById('v120IngestText') && document.getElementById('v120IngestText').value || '').trim();
    var preferAi = !!(document.getElementById('v120PreferAi') && document.getElementById('v120PreferAi').checked);
    var filePaths = _ingestFiles.map(function(f){ return f.path; }).filter(Boolean);
    if(!filePaths.length && !_ingestFiles.length && !extraText){
      toast('请先添加至少 1 个通知文件，或在下方粘贴通知文字');
      return;
    }

    if(window.wbDesktop && window.wbDesktop.ingestNoticeBundle && (filePaths.length || extraText)){
      openModal('正在融合解析文件与文本…', '<div class="empty-hint" style="padding:28px">正在拆包读取 ' + filePaths.length + ' 份文件并融合通知文字，提取截止时间、命名要求与执行清单…</div>');
      window.wbDesktop.ingestNoticeBundle(filePaths, preferAi, extraText).then(function(res){
        if(!res || !res.ok){
          closeModal();
          toast('解析失败：' + ((res && res.error) || '请重试'));
          return;
        }
        openParsedPreviewModal(res.parsed, res.attachments || [], res.warning || '', res.aiError || '', res.fileManifest || []);
      });
      return;
    }

    // Browser / Standalone HTML mode: combine text files + extraText locally
    var textReads = _ingestFiles.filter(function(f){ return !!f.fileObj; }).map(function(f){
      return new Promise(function(resolve){
        var rd = new FileReader();
        rd.onload = function(){ resolve('【文件：' + f.name + '】\n' + String(rd.result || '')); };
        rd.onerror = function(){ resolve(''); };
        rd.readAsText(f.fileObj, 'utf-8');
      });
    });
    Promise.all(textReads).then(function(parts){
      var combined = [extraText].concat(parts).filter(Boolean).join('\n\n');
      var parsed = parseNoticeLocallyBrowser(combined, (_ingestFiles[0] && _ingestFiles[0].name) || '');
      openParsedPreviewModal(parsed, [], '', '', []);
    });
  };

  // Override homepage drop/pick so user can seamlessly attach files AND still add WeChat/QQ text before parsing
  window.pickNoticeFileAction = function(){
    if(window.wbDesktop && window.wbDesktop.pickNoticeFiles){
      window.wbDesktop.pickNoticeFiles().then(function(r){
        if(!r || !r.ok) return;
        var fps = r.filePaths || (r.filePath ? [r.filePath] : []);
        if(fps.length) window.openNoticeIngestModal(fps);
      });
      return;
    }
    window.openNoticeIngestModal([]);
  };

  // Wrap confirmCreateActivity to carry over auto-detected namingTemplate & materialSlots into activity.collection
  var _origConfirmCreateAct = window.confirmCreateActivity;
  window.confirmCreateActivity = function(alsoCopyNotice){
    var draftParsed = (typeof _pendingDraft !== 'undefined' && _pendingDraft && _pendingDraft.parsed) ? _pendingDraft.parsed : null;
    var beforeId = activities[0] ? activities[0].id : '';
    if(typeof _origConfirmCreateAct === 'function') _origConfirmCreateAct(alsoCopyNotice);
    var created = activities[0];
    if(created && created.id !== beforeId){
      ensureActivityStudioData(created);
      if(draftParsed && draftParsed.namingTemplate) created.collection.namingTemplate = draftParsed.namingTemplate;
      if(draftParsed && Array.isArray(draftParsed.materialSlots) && draftParsed.materialSlots.length){
        created.collection.materialSlots = draftParsed.materialSlots.slice();
      }
      window.scheduleSave(false);
    }
  };

  /* ======================== 3. ACTIVITY PARTICIPANT REVIEW & MOBILE COLLECTION STUDIO ======================== */
  function genCollectCode(){
    var chars = '23456789abcdefghjkmnpqrstuvwxyz';
    var out = '';
    for(var i = 0; i < 10; i++) out += chars.charAt(Math.floor(Math.random() * chars.length));
    return out;
  }

  window.ensureActivityStudioData = function(a){
    if(!a) return null;
    if(!Array.isArray(a.participantsList)) a.participantsList = [];
    if(!a.participantMode) a.participantMode = 'selected';
    if(!a.collection || typeof a.collection !== 'object'){
      a.collection = {
        code: genCollectCode(),
        enabled: false,
        allowScope: 'all_active', // 'all_active' | 'participants_only'
        namingTemplate: '{班级}_{学号}_{姓名}_{活动名}',
        materialSlots: ['材料'],
        maxFileSizeMB: 50,
        maxTotalSizeMB: 2048,
        overwriteOld: true,
        expireAt: a.deadline || ''
      };
    } else {
      if(!a.collection.code) a.collection.code = genCollectCode();
      if(!Array.isArray(a.collection.materialSlots) || !a.collection.materialSlots.length) a.collection.materialSlots = ['材料'];
      if(!a.collection.namingTemplate) a.collection.namingTemplate = '{班级}_{学号}_{姓名}_{活动名}';
      if(!a.collection.maxFileSizeMB) a.collection.maxFileSizeMB = 50;
      if(!a.collection.maxTotalSizeMB) a.collection.maxTotalSizeMB = 2048;
      if(typeof a.collection.overwriteOld !== 'boolean') a.collection.overwriteOld = true;
      if(!a.collection.allowScope) a.collection.allowScope = 'all_active';
    }
    return a;
  };

  function previewNamingFilename(a, slotOverride){
    ensureActivityStudioData(a);
    var slots = a.collection.materialSlots;
    var tpl = a.collection.namingTemplate || (slots.length > 1 ? '{班级}_{学号}_{姓名}_{材料项}' : '{班级}_{学号}_{姓名}_{活动名}');
    if(slots.length > 1 && tpl.indexOf('{材料项}') < 0) tpl += '_{材料项}';
    var sampleStu = students[0] || { grade: '2024级', cls: '计科2401', sid: '2024010101', n: '林致远', dorm: '梅园3栋-412-1号床' };
    var map = {
      '{年级}': sampleStu.grade || '2024级',
      '{班级}': sampleStu.cls || '计科2401',
      '{学号}': sampleStu.sid || '2024010101',
      '{姓名}': sampleStu.n || '林致远',
      '{宿舍}': sampleStu.dorm || '梅园3栋-412',
      '{活动名}': String(a.title || '活动').replace(/[\\/:*?"<>|]/g, '_').slice(0, 20),
      '{材料项}': slotOverride || slots[0] || '材料',
      '{提交日期}': todayStr(),
      '{序号}': '01',
      '{原文件名}': '原文件'
    };
    var out = tpl;
    Object.keys(map).forEach(function(k){ out = out.split(k).join(map[k]); });
    out = out.replace(/([_\-\+]){2,}/g, '$1').replace(/^[_\-\+\s]+|[_\-\+\s]+$/g, '');
    return (out || '规范文件名') + '.docx';
  }

  window.activitySubmissionStudioHTML = function(a){
    ensureActivityStudioData(a);
    var col = a.collection;
    var parts = a.participantsList;
    var filterSt = state.subReviewFilter || 'all';
    var counts = {
      all: parts.length,
      not_submitted: parts.filter(function(p){ return (p.reviewStatus || 'not_submitted') === 'not_submitted'; }).length,
      pending: parts.filter(function(p){ return p.reviewStatus === 'pending'; }).length,
      approved: parts.filter(function(p){ return p.reviewStatus === 'approved'; }).length,
      rejected: parts.filter(function(p){ return p.reviewStatus === 'rejected'; }).length
    };
    var shown = parts.filter(function(p){
      if(filterSt === 'all') return true;
      return (p.reviewStatus || 'not_submitted') === filterSt;
    });
    var slots = col.materialSlots;
    var activeTab = state.actCheckSubTab || 'studio'; // 'studio' | 'text'

    var h = '<div class="act-box">' +
      '<h3>' +
        '<div class="vtabs" style="margin:0">' +
          '<button class="vtab ' + (activeTab === 'studio' ? 'on' : '') + '" onclick="state.actCheckSubTab=\'studio\';renderWB()">📲 参选审核与手机收件 (' + counts.approved + '/' + counts.all + ')</button>' +
          '<button class="vtab ' + (activeTab === 'text' ? 'on' : '') + '" onclick="state.actCheckSubTab=\'text\';renderWB()">⚡ 文本接龙查未交</button>' +
        '</div>' +
        '<span class="edit-only" style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button class="btn btn-gho btn-xs dt-only" onclick="openActivitySubDirAction(\'' + a.id + '\')">📂 打开后台文件夹</button>' +
          '<button class="btn btn-gho btn-xs dt-only" onclick="openActivityCleanupModal(\'' + a.id + '\')">🧹 空间清理</button>' +
        '</span>' +
      '</h3>';

    if(activeTab === 'text'){
      return { html: h, fallbackToLegacy: true };
    }

    // A. Mobile Self-Submission Channel Control Panel
    h += '<div class="collect-panel ' + (col.enabled ? '' : 'off') + ' edit-only">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
        '<div>' +
          '<b style="font-size:13.5px">' + (col.enabled ? '🟢 学生手机自动交件通道：已开启' : '⚪ 学生手机自动交件通道：未开启') + '</b>' +
          '<div style="font-size:11.5px;color:var(--ink2);margin-top:2px">学生扫码输「学号+姓名」即可上传材料，后台自动按下方规则重命名并物理归入「01_待审核」文件夹（全员平铺，隐私完全隔离）</div>' +
        '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          (col.enabled ? '<button class="btn btn-pri btn-xs dt-only" onclick="openSubmitQrModal(\'' + a.id + '\')">📱 查看收件二维码与发群链接</button>' : '') +
          '<button class="btn ' + (col.enabled ? 'btn-danger' : 'btn-pri') + ' btn-xs" onclick="toggleActivityCollectChannel(\'' + a.id + '\')">' + (col.enabled ? '关闭收件通道' : '📲 开启手机交件通道') + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="collect-cfg-grid">' +
        '<div class="collect-cfg-item"><label>允许提交范围（可自行设置）</label>' +
          '<select class="sel sel-sm" onchange="updateActCollectField(\'' + a.id + '\',\'allowScope\',this.value)">' +
            '<option value="all_active" ' + (col.allowScope === 'all_active' ? 'selected' : '') + '>花名册在籍学生均可上传（自动加入参选名单）</option>' +
            '<option value="participants_only" ' + (col.allowScope === 'participants_only' ? 'selected' : '') + '>严格仅限下方「本活动参选名单」内同学上传</option>' +
          '</select>' +
        '</div>' +
        '<div class="collect-cfg-item"><label>单文件上限 / 重传省空间策略</label>' +
          '<div style="display:flex;gap:6px">' +
            '<select class="sel sel-sm" style="width:110px" onchange="updateActCollectField(\'' + a.id + '\',\'maxFileSizeMB\',Number(this.value))">' +
              [10, 20, 50, 100].map(function(mb){ return '<option value="' + mb + '" ' + (Number(col.maxFileSizeMB) === mb ? 'selected' : '') + '>限 ' + mb + ' MB</option>'; }).join('') +
            '</select>' +
            '<select class="sel sel-sm" style="flex:1" onchange="updateActCollectField(\'' + a.id + '\',\'overwriteOld\',this.value===\'1\')">' +
              '<option value="1" ' + (col.overwriteOld ? 'selected' : '') + '>重传覆盖旧稿(旧稿移退回仓)</option>' +
              '<option value="0" ' + (!col.overwriteOld ? 'selected' : '') + '>重传保留所有历史版本</option>' +
            '</select>' +
          '</div>' +
        '</div>' +
        '<div class="collect-cfg-item"><label>自动关闭截止日期（过期拒收）</label>' +
          '<input type="date" class="inp inp-sm" value="' + esc(col.expireAt || a.deadline || '') + '" onchange="updateActCollectField(\'' + a.id + '\',\'expireAt\',this.value)">' +
        '</div>' +
        '<div class="collect-cfg-item"><label>本活动磁盘总容量熔断上限</label>' +
          '<select class="sel sel-sm" onchange="updateActCollectField(\'' + a.id + '\',\'maxTotalSizeMB\',Number(this.value))">' +
            [[512, '512 MB'], [1024, '1 GB'], [2048, '2 GB（推荐）'], [5120, '5 GB']].map(function(o){
              return '<option value="' + o[0] + '" ' + (Number(col.maxTotalSizeMB) === o[0] ? 'selected' : '') + '>上限 ' + o[1] + '</option>';
            }).join('') +
          '</select>' +
        '</div>' +
      '</div>' +
    '</div>';

    // B. Multi-Material Slots + Smart Naming Template Builder
    h += '<div class="studio-sec edit-only">' +
      '<div class="studio-sec-h"><span>🏷 多材料槽位与自动命名规则（学生交啥乱名都会自动改规范）</span>' +
        '<button class="btn btn-soft btn-xs dt-only" onclick="reapplyActNamingRuleAction(\'' + a.id + '\')">🔄 按新规则重命名全部已收文件</button>' +
      '</div>' +
      '<div style="margin-bottom:9px">' +
        '<div style="font-size:11.5px;color:var(--ink2);margin-bottom:5px"><b>需要提交的材料项（多材料槽位）：</b>学生手机端会按以下槽位逐项上传，自动套用 <code>{材料项}</code> 命名</div>' +
        '<div class="slot-chips">' +
          slots.map(function(sl, i){
            return '<span class="slot-chip">' + esc(sl) + (slots.length > 1 ? '<button title="移除槽位" onclick="removeActMaterialSlot(\'' + a.id + '\',' + i + ')">×</button>' : '') + '</span>';
          }).join('') +
          '<button class="btn btn-gho btn-xs" onclick="addActMaterialSlot(\'' + a.id + '\')">+ 添加材料槽位</button>' +
        '</div>' +
      '</div>' +
      '<div>' +
        '<div style="display:flex;gap:6px;align-items:center">' +
          '<input class="inp inp-sm" id="actNamingTplIn_' + a.id + '" style="flex:1;font-family:ui-monospace,Menlo,monospace" value="' + esc(col.namingTemplate) + '" onchange="updateActCollectField(\'' + a.id + '\',\'namingTemplate\',this.value)" placeholder="如：{班级}_{学号}_{姓名}_{活动名}">' +
        '</div>' +
        '<div class="tpl-tokens">' +
          NAMING_TOKENS.map(function(pair){
            return '<button class="tpl-tok" type="button" onclick="appendActNamingToken(\'' + a.id + '\',' + jsArg(pair[0]) + ')">+' + pair[1] + '</button>';
          }).join('') +
        '</div>' +
        '<div class="tpl-preview">✨ 规范命名预览：<b>' + esc(previewNamingFilename(a)) + '</b></div>' +
      '</div>' +
    '</div>';

    // C. Participant Pool Management + Offline Drop + Four-State Review Queue
    h += '<div class="toolrow edit-only" style="margin-bottom:10px">' +
      '<button class="btn btn-pri btn-xs" onclick="openPickParticipantsModal(\'' + a.id + '\')">+ 从花名册选参选学生</button>' +
      '<button class="btn btn-soft btn-xs" onclick="openPasteParticipantsModal(\'' + a.id + '\')">📋 粘贴报名名单建池</button>' +
      '<button class="btn btn-gho btn-xs dt-only" onclick="pickOfflineFilesForAct(\'' + a.id + '\')">📂 线下导入乱名文件自动改名入库</button>' +
      '<button class="btn btn-green btn-xs dt-only" onclick="exportApprovedZipAction(\'' + a.id + '\')">📦 打包已通过材料 ZIP</button>' +
      '<button class="btn btn-gho btn-xs" onclick="copyReviewUrgeNotice(\'' + a.id + '\')">📢 复制未交/退回催改文案</button>' +
      '<button class="btn btn-gho btn-xs" onclick="exportParticipantsXlsx(\'' + a.id + '\')">📊 导审核台账 .xlsx</button>' +
    '</div>';

    h += '<div class="drop-zone edit-only dt-only" id="actOfflineSubDrop" data-act-id="' + a.id + '" style="padding:9px 12px;margin-bottom:10px;text-align:center;font-size:12px;color:var(--brand)">' +
      '📥 线下收到的乱名文件（微信/QQ/U盘）也可直接拖到这里 → 自动识别学号/姓名、按上方命名规则自动改名并归入「01_待审核」</div>';

    // Status filter pills
    h += '<div class="grade-bar" style="margin-bottom:10px">' +
      [['all', '全部参选 (' + counts.all + ')'], ['pending', '待审核 (' + counts.pending + ')'], ['approved', '✅ 已通过 (' + counts.approved + ')'], ['rejected', '🔁 需修改 (' + counts.rejected + ')'], ['not_submitted', '待提交 (' + counts.not_submitted + ')']].map(function(it){
        return '<button class="g-pill ' + (filterSt === it[0] ? 'on' : '') + '" onclick="state.subReviewFilter=\'' + it[0] + '\';renderWB()">' + it[1] + '</button>';
      }).join('') +
    '</div>';

    if(!shown.length){
      h += '<div class="empty-hint" style="padding:22px 14px">' +
        (parts.length ? '当前审核状态下暂无学生' : '还没有添加本活动参选名单。您可以点上方「+ 从花名册选参选学生」「粘贴报名名单」，或直接开启「📲 手机交件通道」让学生扫码上传自动入列！') +
      '</div>';
    } else {
      var stLabelMap = { not_submitted: '待提交', pending: '待审核', approved: '✅ 审核通过', rejected: '🔁 退回修改' };
      h += '<div style="max-height:460px;overflow-y:auto">' + shown.map(function(p){
        var st = p.reviewStatus || 'not_submitted';
        var activeFiles = (p.files || []).filter(function(f){ return f && !f.archivedOld; });
        var filesHtml = activeFiles.length
          ? '<div class="part-files">' + activeFiles.map(function(f){
              var stageTag = f.clearedFromDisk ? '已释放原件·留台账' : (f.folderStage === 'approved' ? '02_审核通过' : (f.folderStage === 'rejected' ? '03_已退回旧稿' : '01_待审核'));
              return '<div class="sub-file-chip ' + (f.clearedFromDisk ? 'cleared' : '') + '">' +
                '<span class="src-tag src-auto">' + esc(f.slot || '材料') + '</span>' +
                '<span class="sub-file-name" title="原文件名：' + esc(f.origName) + '" onclick="' + (f.clearedFromDisk ? 'toast(\'该原件已释放清理，台账记录永久保留\')' : ('openSubmissionFileAction(' + jsArg(f.absPath || '') + ')')) + '">' + esc(f.storedName || f.origName) + '</span>' +
                '<span style="font-size:11px;color:var(--ink3)">' + formatFileSize(f.size) + ' · ' + esc(stageTag) + '</span>' +
                (!f.clearedFromDisk ? '<button class="btn btn-gho btn-xs dt-only" onclick="openSubmissionFileAction(' + jsArg(f.absPath || '') + ')">打开审查</button>' : '') +
              '</div>';
            }).join('') + '</div>'
          : '<div style="font-size:12px;color:var(--ink3)">暂未提交材料</div>';

        return '<div class="part-row st-' + st + '">' +
          '<div class="part-top">' +
            '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
              '<b>' + esc(p.n) + '</b>' +
              (p.cls ? '<span class="src-tag src-crm">' + esc(p.cls) + '</span>' : '') +
              (p.sid ? '<span style="font-size:11.5px;color:var(--ink3)">' + esc(p.sid) + '</span>' : '') +
              '<span class="rev-pill rev-' + st + '">' + (stLabelMap[st] || '待提交') + '</span>' +
            '</div>' +
            '<div class="edit-only" style="display:flex;gap:5px;flex-wrap:wrap">' +
              '<button class="btn btn-green btn-xs" onclick="reviewActParticipant(\'' + a.id + '\',' + jsArg(p.stuId) + ',\'approved\')">✅ 通过</button>' +
              '<button class="btn btn-danger btn-xs" onclick="reviewActParticipant(\'' + a.id + '\',' + jsArg(p.stuId) + ',\'rejected\')">🔁 退回</button>' +
              (st !== 'pending' && activeFiles.length ? '<button class="btn btn-gho btn-xs" onclick="reviewActParticipant(\'' + a.id + '\',' + jsArg(p.stuId) + ',\'pending\')">待审</button>' : '') +
              '<button class="op-btn del" title="从本活动参选名单移出" onclick="removeActParticipant(\'' + a.id + '\',' + jsArg(p.stuId) + ')">移出</button>' +
            '</div>' +
          '</div>' +
          (p.reviewNote ? '<div style="font-size:12px;color:' + (st === 'rejected' ? 'var(--red)' : 'var(--ink2)') + ';background:var(--bg);padding:5px 8px;border-radius:7px"><b>审核意见：</b>' + esc(p.reviewNote) + '</div>' : '') +
          filesHtml +
        '</div>';
      }).join('') + '</div>';
    }

    h += '</div>';
    return { html: h, fallbackToLegacy: false };
  };

  /* ---- Studio Actions ---- */
  window.toggleActivityCollectChannel = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    a.collection.enabled = !a.collection.enabled;
    window.scheduleSave(true);
    renderWB();
    if(a.collection.enabled){
      toast('📲 已开启手机自动交件通道！');
      if(window.wbDesktop && window.wbDesktop.getSubmitShareInfo) window.openSubmitQrModal(actId);
    } else {
      toast('已关闭手机交件通道，外部提交链接立即失效');
    }
  };

  window.updateActCollectField = function(actId, key, val){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    a.collection[key] = val;
    window.scheduleSave(true);
    renderWB();
  };

  window.appendActNamingToken = function(actId, tok){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    var cur = String(a.collection.namingTemplate || '').trim();
    a.collection.namingTemplate = cur ? (cur + '_' + tok) : tok;
    window.scheduleSave(false);
    renderWB();
  };

  window.addActMaterialSlot = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    window.uiPrompt({
      title: '添加材料提交槽位',
      label: '例如：申请表、成绩单、获奖佐证、个人总结（添加后学生手机端会分别按槽位上传并自动按槽位命名）：',
      placeholder: '输入材料项名称',
      okText: '添加槽位'
    }).then(function(name){
      if(!name || !name.trim()) return;
      name = name.trim();
      var slots = a.collection.materialSlots;
      if(slots.length === 1 && slots[0] === '材料') slots = [];
      if(slots.indexOf(name) >= 0){ toast('该材料槽位已存在'); return; }
      slots.push(name);
      a.collection.materialSlots = slots;
      if(slots.length > 1 && a.collection.namingTemplate === '{班级}_{学号}_{姓名}_{活动名}'){
        a.collection.namingTemplate = '{班级}_{学号}_{姓名}_{材料项}';
      }
      window.scheduleSave(true);
      renderWB();
      toast('已添加材料槽位：' + name);
    });
  };

  window.removeActMaterialSlot = function(actId, idx){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    if(a.collection.materialSlots.length <= 1){ toast('至少保留 1 个材料槽位'); return; }
    a.collection.materialSlots.splice(idx, 1);
    window.scheduleSave(true);
    renderWB();
  };

  window.reapplyActNamingRuleAction = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    if(!window.wbDesktop || !window.wbDesktop.reapplyNamingRule){ toast('请使用桌面端执行本地磁盘文件批量重命名'); return; }
    ensureActivityStudioData(a);
    window.wbDesktop.reapplyNamingRule(a, students).then(function(res){
      if(!res || !res.ok){ toast('重命名失败：' + ((res && res.error) || '')); return; }
      a.participantsList = res.participantsList || a.participantsList;
      window.scheduleSave(true);
      renderWB();
      toast('🔄 已按最新命名规则重命名 ' + (res.renamed || 0) + ' 份磁盘文件！');
    });
  };

  window.openSubmitQrModal = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    if(!window.wbDesktop || !window.wbDesktop.getSubmitShareInfo){
      toast('手机自动收件通道仅在桌面端运行时可用');
      return;
    }
    window.flushSaveNow();
    openModal('📱 学生手机提交二维码与发群链接', '<div class="empty-hint" style="padding:24px">正在生成本活动专属收件二维码…</div>');
    window.wbDesktop.getSubmitShareInfo(a.collection.code).then(function(info){
      if(!info || !info.ok){ openModal('生成失败', '<div class="empty-hint">未能获取收件服务地址</div>'); return; }
      var slotsTxt = a.collection.materialSlots.join('、');
      var shareUrl = info.primaryUrl || '';
      var groupMsg = '【材料提交通知 · ' + a.title + '】\n请相关同学在 ' + (a.collection.expireAt || a.deadline || '截止前') + ' 点击下方链接（或扫码）提交材料：\n' +
        shareUrl + '\n' +
        '• 核验方式：输入「学号 + 姓名」即可直接上传\n' +
        '• 需交材料项：' + slotsTxt + '（单文件上限 ' + a.collection.maxFileSizeMB + ' MB）\n' +
        '• 无需手动改文件名，提交后系统自动按规范重命名，随时可再点链接查看老师审核结果。';

      var html =
        '<div style="text-align:center;margin-bottom:12px">' +
          '<div class="qr-box-lg">' + (info.qrSvg || '<span style="font-size:12px;color:var(--ink3)">暂无地址</span>') + '</div>' +
          '<div style="font-size:12px;color:var(--ink2);margin-top:8px">' +
            (info.tunnelRunning
              ? '<span class="src-tag src-green">🌐 已接入公网 HTTPS 隧道（学生用 4G/5G 流量校外也可直接交！）</span>'
              : '<span class="src-tag src-manual">📶 当前为校园局域网地址（如需学生用 4G/5G 流量提交，请点下方开启 Cloudflare 公网隧道）</span>') +
          '</div>' +
        '</div>' +
        '<div class="studio-sec" style="margin-bottom:10px">' +
          '<div style="font-size:12px;font-weight:600;margin-bottom:5px">当前推荐发群链接：</div>' +
          '<div style="display:flex;gap:6px">' +
            '<input class="inp inp-sm" style="flex:1" readonly value="' + esc(shareUrl) + '">' +
            '<button class="btn btn-soft btn-xs" onclick="copyText(' + jsArg(shareUrl) + ',\'已复制学生提交链接\')">复制链接</button>' +
          '</div>' +
          (!info.tunnelRunning ? '<div style="margin-top:8px"><button class="btn btn-purple btn-xs" onclick="closeModal();openMobileModal()">🌐 去一键开启免费公网 HTTPS 隧道</button></div>' : '') +
        '</div>' +
        '<div style="font-size:12px;font-weight:600;margin-bottom:5px">可直接复制发班级群的通知文案：</div>' +
        '<textarea class="txta" id="v120ShareMsg" rows="5">' + esc(groupMsg) + '</textarea>' +
        '<div class="mfoot">' +
          '<button class="btn btn-gho" onclick="closeModal()">关闭</button>' +
          '<button class="btn btn-pri" onclick="copyText(document.getElementById(\'v120ShareMsg\').value,\'已复制发群收件通知\')">📢 一键复制发群文案</button>' +
        '</div>';
      openModal('📱 学生手机提交二维码 · ' + a.title, html, true);
    });
  };

  /* ---- Pick / Paste Participants ---- */
  window.openPickParticipantsModal = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    if(!students.length){ toast('花名册为空，请先导入学生'); return; }
    var existingMap = {};
    a.participantsList.forEach(function(p){ existingMap[p.stuId] = true; });
    var activeStus = students.filter(function(s){ return !s.enrollStatus || s.enrollStatus === '在籍'; });
    var classes = allClasses();
    var html =
      '<div class="toolrow" style="margin-bottom:10px">' +
        '<select class="sel sel-sm" id="ppClsSel" onchange="filterPickPartRows()">' +
          '<option value="全部">全部班级（在籍 ' + activeStus.length + ' 人）</option>' +
          classes.map(function(c){ return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('') +
        '</select>' +
        '<input class="inp inp-sm" id="ppSearchIn" style="flex:1" placeholder="搜姓名/学号…" oninput="filterPickPartRows()">' +
        '<button class="btn btn-soft btn-xs" onclick="toggleVisiblePickParts(true)">全选当前筛选</button>' +
        '<button class="btn btn-gho btn-xs" onclick="toggleVisiblePickParts(false)">取消当前筛选</button>' +
      '</div>' +
      '<div id="ppListWrap" style="max-height:360px;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:8px">' +
        activeStus.map(function(s){
          return '<label class="pp-row" data-cls="' + esc(s.cls) + '" data-kw="' + esc((s.n + ' ' + s.sid + ' ' + s.cls).toLowerCase()) + '" style="display:flex;align-items:center;gap:8px;padding:5px 6px;border-radius:7px;cursor:pointer;font-size:12.5px">' +
            '<input type="checkbox" class="pp-chk" value="' + esc(s.id) + '" ' + (existingMap[s.id] ? 'checked' : '') + '>' +
            '<b>' + esc(s.n) + '</b> <span class="src-tag src-crm">' + esc(s.cls) + '</span> <span style="color:var(--ink3)">' + esc(s.sid) + '</span>' +
          '</label>';
        }).join('') +
      '</div>' +
      '<div class="mfoot"><button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="savePickedParticipants(\'' + a.id + '\')">保存本活动参选名单</button></div>';
    openModal('👥 勾选本活动参选学生（支持部分参选或按班全选）', html, true);
  };

  window.filterPickPartRows = function(){
    var cls = (document.getElementById('ppClsSel') && document.getElementById('ppClsSel').value) || '全部';
    var kw = (document.getElementById('ppSearchIn') && document.getElementById('ppSearchIn').value || '').trim().toLowerCase();
    document.querySelectorAll('#ppListWrap .pp-row').forEach(function(el){
      var okCls = cls === '全部' || el.dataset.cls === cls;
      var okKw = !kw || (el.dataset.kw || '').indexOf(kw) >= 0;
      el.style.display = (okCls && okKw) ? 'flex' : 'none';
    });
  };

  window.toggleVisiblePickParts = function(checked){
    document.querySelectorAll('#ppListWrap .pp-row').forEach(function(el){
      if(el.style.display !== 'none'){
        var c = el.querySelector('.pp-chk');
        if(c) c.checked = checked;
      }
    });
  };

  window.savePickedParticipants = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    var checkedIds = {};
    document.querySelectorAll('#ppListWrap .pp-chk:checked').forEach(function(c){ checkedIds[c.value] = true; });
    var oldById = {};
    a.participantsList.forEach(function(p){ oldById[p.stuId] = p; });
    var nextList = [];
    Object.keys(checkedIds).forEach(function(id){
      if(oldById[id]){ nextList.push(oldById[id]); return; }
      var s = students.find(function(x){ return x.id === id; });
      if(!s) return;
      nextList.push({
        stuId: s.id, sid: s.sid || '', n: s.n || '', cls: s.cls || '',
        grade: s.grade || '', dorm: s.dorm || '',
        reviewStatus: 'not_submitted', reviewNote: '', reviewedAt: '', files: []
      });
    });
    // Keep already-submitted participants even if unchecked accidentally? Keep only checked, warn if reduced
    a.participantsList = nextList;
    closeModal();
    window.scheduleSave(true);
    renderWB();
    toast('已更新本活动参选名单：共 ' + nextList.length + ' 人');
  };

  window.openPasteParticipantsModal = function(actId){
    openModal('📋 粘贴报名名单一键导入参选池',
      '<div class="note-bar" style="margin-top:0;margin-bottom:10px">把报名表/微信接龙中的学生姓名或学号粘贴到下方，系统自动匹配本地花名册加入本活动参选名单（已有审核记录不受影响）。</div>' +
      '<textarea class="txta" id="pastePartIn" rows="6" placeholder="1. 林致远\n2. 周清欢\n2024020201"></textarea>' +
      '<div class="mfoot"><button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="runPasteParticipants(\'' + actId + '\')">匹配并加入参选名单</button></div>'
    );
  };

  window.runPasteParticipants = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    var raw = (document.getElementById('pastePartIn') && document.getElementById('pastePartIn').value || '').trim();
    if(!raw){ toast('请粘贴名单'); return; }
    var added = 0;
    students.forEach(function(s){
      if(s.enrollStatus && s.enrollStatus !== '在籍') return;
      var hit = (s.sid && raw.indexOf(s.sid) >= 0) || (s.n && s.n.length >= 2 && raw.indexOf(s.n) >= 0);
      if(!hit) return;
      if(a.participantsList.some(function(p){ return p.stuId === s.id; })) return;
      a.participantsList.push({
        stuId: s.id, sid: s.sid || '', n: s.n || '', cls: s.cls || '',
        grade: s.grade || '', dorm: s.dorm || '',
        reviewStatus: 'not_submitted', reviewNote: '', reviewedAt: '', files: []
      });
      added++;
    });
    closeModal();
    window.scheduleSave(true);
    renderWB();
    toast('已匹配加入 ' + added + ' 名参选学生（当前共 ' + a.participantsList.length + ' 人）');
  };

  /* ---- Four-State Review & Physical Vault Move ---- */
  window.reviewActParticipant = function(actId, stuId, targetStatus){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    var part = a.participantsList.find(function(p){ return p.stuId === stuId; }); if(!part) return;

    var commit = function(note){
      part.reviewStatus = targetStatus;
      part.reviewNote = note;
      part.reviewedAt = new Date().toISOString();
      var doneRender = function(moved){
        window.scheduleSave(true);
        renderWB();
        var msg = targetStatus === 'approved'
          ? ('✅ 已审核通过：' + part.n + (moved ? '（' + moved + ' 份文件已自动移入 02_审核通过）' : ''))
          : (targetStatus === 'rejected'
            ? ('🔁 已退回修改：' + part.n + (moved ? '（旧稿已自动移入 03_已退回旧稿）' : ''))
            : ('已恢复待审：' + part.n));
        toast(msg);
      };
      if(window.wbDesktop && window.wbDesktop.reviewSubmission && part.files && part.files.length){
        window.wbDesktop.reviewSubmission(a, part, targetStatus).then(function(res){
          if(res && res.ok && res.participant){
            Object.assign(part, res.participant);
            doneRender(res.moved || 0);
          } else {
            doneRender(0);
          }
        });
      } else {
        doneRender(0);
      }
    };

    if(targetStatus === 'rejected'){
      window.uiPrompt({
        title: '退回修改 · ' + part.n,
        label: '请输入退回修改意见（学生再次扫码即可看到您的修改意见并重交，且支持一键生成群催改文案）：',
        defaultValue: part.reviewNote || '',
        placeholder: '例如：缺少本人签字页 / 证件照底色不符 / 表格漏填学号',
        okText: '确认退回'
      }).then(function(reason){
        if(reason === null) return;
        commit(String(reason || '').trim() || '材料不符合要求，请修改后重新提交');
      });
      return;
    }
    commit(targetStatus === 'approved' ? '' : (part.reviewNote || ''));
  };

  window.removeActParticipant = function(actId, stuId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    a.participantsList = a.participantsList.filter(function(p){ return p.stuId !== stuId; });
    window.scheduleSave(true);
    renderWB();
    toast('已从本活动参选名单移出');
  };

  window.openSubmissionFileAction = function(absPath){
    if(!absPath) return;
    if(window.wbDesktop && window.wbDesktop.openSubmissionFile){
      window.wbDesktop.openSubmissionFile(absPath).then(function(r){
        if(r && !r.ok) toast('打开失败：' + (r.error || ''));
      });
    }
  };

  window.openActivitySubDirAction = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    if(window.wbDesktop && window.wbDesktop.openSubmissionDir){
      window.wbDesktop.openSubmissionDir(a);
    }
  };

  /* ---- Offline Bulk File Ingest (Auto Match + Auto Rename + Into 01_待审核) ---- */
  window.pickOfflineFilesForAct = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    if(!window.wbDesktop || !window.wbDesktop.pickOfflineSubmissions){ toast('该功能请使用桌面版'); return; }
    window.wbDesktop.pickOfflineSubmissions().then(function(r){
      if(!r || !r.ok || !r.filePaths || !r.filePaths.length) return;
      window.ingestOfflineFilesAction(actId, r.filePaths);
    });
  };

  window.ingestOfflineFilesAction = function(actId, filePaths){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    if(!window.wbDesktop || !window.wbDesktop.ingestOfflineSubmissions) return;
    var slot = a.collection.materialSlots[0] || '材料';
    window.wbDesktop.ingestOfflineSubmissions(a, filePaths, students, slot).then(function(res){
      if(!res || !res.ok){ toast('入库失败：' + ((res && res.error) || '')); return; }
      a.participantsList = res.participantsList || a.participantsList;
      window.scheduleSave(true);
      renderWB();
      var msg = '📂 已自动匹配改名入库 ' + (res.matched ? res.matched.length : 0) + ' 份文件';
      if(res.unmatched && res.unmatched.length) msg += '（另有 ' + res.unmatched.length + ' 份未识别姓名/学号）';
      toast(msg);
    });
  };

  /* ---- Urge Notice / Approved ZIP / Ledger .xlsx / Disk Cleanup ---- */
  window.copyReviewUrgeNotice = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    var notSub = a.participantsList.filter(function(p){ return (p.reviewStatus || 'not_submitted') === 'not_submitted'; });
    var rej = a.participantsList.filter(function(p){ return p.reviewStatus === 'rejected'; });
    if(!notSub.length && !rej.length){ toast('🎉 全部参选同学均已提交且无退回项！'); return; }
    var lines = ['【材料补交与修改提醒 · ' + a.title + '】'];
    if(notSub.length){
      lines.push('📌 尚未提交（' + notSub.length + '人）：' + notSub.map(function(p){ return p.n + (p.cls ? '(' + p.cls + ')' : ''); }).join('、'));
    }
    if(rej.length){
      lines.push('🔁 需修改重交（' + rej.length + '人）：');
      rej.forEach(function(p){
        lines.push('  • ' + p.n + (p.cls ? '(' + p.cls + ')' : '') + '：' + (p.reviewNote || '请按要求修改重交'));
      });
    }
    lines.push('请以上同学于 ' + (a.collection.expireAt || a.deadline || '截止时间前') + ' 抓紧提交或重新上传，谢谢配合！');
    copyText(lines.join('\n'), '📢 已复制未交与退回修改催办文案');
  };

  window.exportApprovedZipAction = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    if(!window.wbDesktop || !window.wbDesktop.exportApprovedZip){ toast('请使用桌面版打包 ZIP'); return; }
    window.wbDesktop.exportApprovedZip(a).then(function(res){
      if(res && res.ok) toast('📦 已打包 ' + res.fileCount + ' 份「审核通过」规范材料（含汇总台账.xlsx）：' + res.path);
      else if(res && !res.canceled) toast(res.error || '打包失败');
    });
  };

  window.exportParticipantsXlsx = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    ensureActivityStudioData(a);
    var statusMap = { not_submitted: '待提交', pending: '待审核', approved: '审核通过', rejected: '退回修改' };
    var headers = ['班级', '学号', '姓名', '审核状态', '有效文件数', '规范文件名', '审核/退回意见', '最后审核时间'];
    var rows = a.participantsList.map(function(p){
      var fs = (p.files || []).filter(function(f){ return f && !f.archivedOld; });
      return [p.cls || '', p.sid || '', p.n || '', statusMap[p.reviewStatus] || '待提交', String(fs.length), fs.map(function(f){ return f.storedName || f.origName; }).join('；'), p.reviewNote || '', p.reviewedAt ? String(p.reviewedAt).replace('T', ' ').slice(0, 16) : ''];
    });
    window.exportXlsxFile(a.title.replace(/[\\/:*?"<>|]/g, '_') + '-审核台账-' + todayStr() + '.xlsx', [{ name: '参选审核台账', headers: headers, rows: rows }]);
  };

  window.openActivityCleanupModal = function(actId){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    openModal('🧹 本活动收件磁盘空间清理 · ' + a.title,
      '<div class="note-bar" style="margin-top:0;margin-bottom:12px">您可以分层清理本地收件文件释放硬盘空间，<b>审核台账记录（谁交过、几点交、文件名与通过状态）将永久保留</b>！</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div class="onboard-step">' +
          '<b>1. 仅清空「03_已退回旧稿」</b>' +
          '<p>删除学生被退回和覆盖产生的历史废弃旧稿，完整保留「01_待审核」和「02_审核通过」的有效文件。</p>' +
          '<button class="btn btn-soft btn-sm" onclick="runCleanupActivityFiles(\'' + a.id + '\',\'rejected_only\')">清理退回旧稿</button>' +
        '</div>' +
        '<div class="onboard-step">' +
          '<b>2. 释放全部本地原件（留台账）</b>' +
          '<p>适合已打包 ZIP 上交或拷走留底后释放电脑硬盘：删除本活动全部提交原件并清掉空目录，台账永久保留。</p>' +
          '<button class="btn btn-danger btn-sm" onclick="runCleanupActivityFiles(\'' + a.id + '\',\'all_files\')">释放本活动全部原件</button>' +
        '</div>' +
      '</div>' +
      '<div class="mfoot"><button class="btn btn-pri" onclick="closeModal()">关闭</button></div>',
      true
    );
  };

  window.runCleanupActivityFiles = function(actId, mode){
    var a = activities.find(function(x){ return x.id === actId; }); if(!a) return;
    if(!window.wbDesktop || !window.wbDesktop.cleanupActivitySubmissions) return;
    var msg = mode === 'all_files'
      ? '确定删除「' + a.title + '」本地磁盘上的全部学生提交原件以释放空间？（请确认已打包 ZIP 上报或外存留底；台账记录将永久保留）'
      : '确定清空「' + a.title + '」中「03_已退回旧稿」的废弃历史文件？（审核通过和待审有效文件不受影响）';
    window.uiConfirm({ title: '确认清理磁盘文件', message: msg, okText: '确认清理', danger: mode === 'all_files' }).then(function(ok){
      if(!ok) return;
      window.wbDesktop.cleanupActivitySubmissions(a, mode).then(function(res){
        if(!res || !res.ok){ toast('清理失败：' + ((res && res.error) || '')); return; }
        a.participantsList = res.participantsList || a.participantsList;
        window.scheduleSave(true);
        closeModal();
        renderWB();
        toast('🧹 清理完成：删除 ' + (res.removedCount || 0) + ' 个文件，释放 ' + formatFileSize(res.freedBytes || 0));
      });
    });
  };

  /* ======================== 4. GLOBAL STORAGE & DIRECTORY GOVERNANCE MODAL ======================== */
  window.openStorageManagerModal = function(){
    if(!window.wbDesktop || !window.wbDesktop.getStorageStats){
      openModal('💾 收件目录与空间管理（桌面版专属）', '<div class="note-bar" style="margin-top:0">桌面端可自定义学生交件存放根目录（如 D 盘），按「学期/大类/活动/审核状态」全自动整理文件并一键释放历史空间。</div><div class="mfoot"><button class="btn btn-pri" onclick="closeModal()">知道了</button></div>');
      return;
    }
    openModal('💾 收件目录与磁盘空间管理', '<div class="empty-hint" style="padding:24px">正在扫描本地收件仓库占用空间…</div>', true);
    window.wbDesktop.getStorageStats(activities).then(function(res){
      if(!res || !res.ok){ openModal('读取失败', '<div class="empty-hint">未能读取存储信息</div>'); return; }
      var freeGb = res.freeDiskBytes > 0 ? (res.freeDiskBytes / 1073741824).toFixed(1) + ' GB' : '未知';
      var list = res.perActivity || [];
      var html =
        '<div class="studio-sec">' +
          '<div class="studio-sec-h"><span>📁 学生交件根目录（不占 C 盘建议选 D 盘文件夹）</span>' +
            '<div style="display:flex;gap:6px">' +
              '<button class="btn btn-pri btn-xs" onclick="pickCustomSubRootAction()">更改存放目录</button>' +
              (res.config && res.config.customSubmissionRoot ? '<button class="btn btn-gho btn-xs" onclick="resetSubRootAction()">恢复默认目录</button>' : '') +
              '<button class="btn btn-soft btn-xs" onclick="wbDesktop.openSubmissionDir()">打开目录</button>' +
            '</div>' +
          '</div>' +
          '<div style="font-size:12px;font-family:ui-monospace,Menlo,monospace;word-break:break-all;color:var(--ink2)">' + esc(res.effectiveRoot) + '</div>' +
          '<div style="font-size:12px;color:var(--ink2);margin-top:6px">所有活动收件已占用：<b>' + formatFileSize(res.totalUsedBytes) + '</b> ｜ 所在磁盘剩余可用：<b>' + freeGb + '</b></div>' +
        '</div>' +
        '<div class="grp-label">各活动空间占用明细（' + list.length + '）</div>';

      if(!list.length){
        html += '<div class="empty-hint" style="padding:20px">当前暂无本地学生交件文件占用硬盘</div>';
      } else {
        html += '<div style="max-height:320px;overflow-y:auto">' + list.map(function(item){
          return '<div class="snap-row">' +
            '<div style="min-width:0;flex:1">' +
              '<div><span class="src-tag ' + (item.mainCat === '学生会' ? 'src-union' : 'src-auto') + '">' + esc(item.mainCat) + '</span> <b>' + esc(item.title) + '</b>' + (item.archived ? ' <span class="src-tag">已归档</span>' : '') + '</div>' +
              '<div style="font-size:11.5px;color:var(--ink2);margin-top:4px">总计 <b>' + formatFileSize(item.usedBytes) + '</b>（待审 ' + formatFileSize(item.pendingBytes) + ' · 通过 ' + formatFileSize(item.approvedBytes) + ' · 退回旧稿 ' + formatFileSize(item.rejectedBytes) + '）</div>' +
            '</div>' +
            '<div style="display:flex;gap:5px;flex:none">' +
              '<button class="btn btn-gho btn-xs" onclick="openActivitySubDirAction(\'' + item.actId + '\')">打开</button>' +
              '<button class="btn btn-soft btn-xs" onclick="openActivityCleanupModal(\'' + item.actId + '\')">清理</button>' +
            '</div>' +
          '</div>';
        }).join('') + '</div>';
      }
      html += '<div class="mfoot"><button class="btn btn-pri" onclick="closeModal()">关闭</button></div>';
      openModal('💾 收件目录与磁盘空间管理', html, true);
    });
  };

  window.pickCustomSubRootAction = function(){
    if(!window.wbDesktop || !window.wbDesktop.pickSubmissionRoot) return;
    window.wbDesktop.pickSubmissionRoot().then(function(r){
      if(r && r.ok){ toast('📁 已切换学生交件目录：' + r.config.effectiveRoot); window.openStorageManagerModal(); }
      else if(r && !r.canceled) toast('设置目录失败：' + (r.error || ''));
    });
  };

  window.resetSubRootAction = function(){
    if(!window.wbDesktop || !window.wbDesktop.resetSubmissionRoot) return;
    window.wbDesktop.resetSubmissionRoot().then(function(r){
      if(r && r.ok){ toast('已恢复默认收件目录'); window.openStorageManagerModal(); }
    });
  };

  /* ---- Bind offline submission dropzone on activity detail page ---- */
  window.bindV120DynamicWidgets = function(){
    var dz = document.getElementById('actOfflineSubDrop');
    if(dz && !dz._v120Bound){
      dz._v120Bound = true;
      var aid = dz.dataset.actId;
      dz.ondragover = function(e){ e.preventDefault(); dz.classList.add('over'); };
      dz.ondragleave = function(){ dz.classList.remove('over'); };
      dz.ondrop = function(e){
        e.preventDefault(); dz.classList.remove('over');
        var files = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || []);
        var fps = files.map(function(f){ return (window.wbDesktop && window.wbDesktop.getPathForFile) ? window.wbDesktop.getPathForFile(f) : ''; }).filter(Boolean);
        if(fps.length) window.ingestOfflineFilesAction(aid, fps);
      };
    }
  };
})();
