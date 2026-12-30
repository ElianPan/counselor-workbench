/* ==========================================================================
   辅导员工作台 v1.0.4 — 📰 新闻宣传工坊完整前端模块 (v104-news.js)
   覆盖全部 5 大核心模块：
   1. 一稿多发智能起稿（挂接活动中心 + 11高校场景 + 官网/官微/简报/快讯 一稿四变）
   2. 高校宣传红线「三审三校」自检仪（领导职务排序/日期星期/错别字/隐私红线 + 一键修复 + 审稿流）
   3. 现场配图工坊（Canvas 批量瘦身压缩 + 16:9裁切 + 涂抹马赛克打码 + 学院文字水印 + 图注排序）
      + 4 皮肤微信公众号带排版一键复制 + 原生含图 .docx Word 导出
   4. 宣传稿件库 + 「照去年写今年」一键克隆改写 + 领导职务名录 + 高校金句语料库
   5. 发稿台账考核统计 + 原生 .xlsx 导出 + 自动并入学期述职报告 + AI 副驾驶 create_news_draft 工具
   ========================================================================== */
(function(){
  'use strict';

  window.newsArticles = [];
  window.newsLeaders = [];
  window.newsPhrases = [];

  var NEWS_SCENES = [
    '主题班会', '学风建设', '文体活动', '志愿实践', '学术讲座',
    '竞赛获奖', '安全教育', '资助育人', '学生会工作', '党团日活动', '其他宣传'
  ];
  var NEWS_FORMATS = [
    { id: 'official', label: '🏛 官网通稿', short: '官网通稿' },
    { id: 'wechat', label: '💬 官微推文', short: '官微推文' },
    { id: 'brief', label: '📑 上级简报', short: '上级简报' },
    { id: 'flash', label: '⚡ 班级快讯', short: '班级快讯' }
  ];
  var NEWS_STATUSES = [
    { id: 'draft', label: '草稿撰写中' },
    { id: 'review1', label: '待一审' },
    { id: 'review2', label: '待二审' },
    { id: 'review3', label: '待三审' },
    { id: 'final', label: '已定稿待发' },
    { id: 'published', label: '✅ 已正式发布' }
  ];
  var NEWS_CHANNELS = ['未定', '学院官微', '学院官网', '学校官网', '校团委/学工部', '省级及以上外媒'];

  var BUILTIN_PHRASES = [
    { cat: '开头导语', text: '为深入落实立德树人根本任务，进一步营造勤学笃行、积极向上的学院育人氛围，近日……' },
    { cat: '开头导语', text: '春风化雨润无声，砥砺奋进正当时。为切实回应本科生成长关切、搭建师生深度交流平台……' },
    { cat: '开头导语', text: '紧扣青年学子成长需求，锚定高质量发展目标，学院精心策划并顺利开展……' },
    { cat: '过程描写', text: '活动现场气氛热烈、互动频频，同学们立足专业实际踊跃发言、各抒己见，充分展现了新时代青年学子的思辨风采。' },
    { cat: '过程描写', text: '整场活动议程紧凑、干货满满，既有高屋建瓴的思想引领，又有贴近学生实际的精准答疑，赢得了在场师生的阵阵掌声。' },
    { cat: '过程描写', text: '台前幕后，学生会各部门骨干通力协作、细致保障，确保了活动各环节无缝衔接、秩序井然。' },
    { cat: '领导寄语', text: '与会老师勉励广大学子要坚定理想信念、锤炼过硬本领，把个人成长小目标主动融入国家发展大蓝图。' },
    { cat: '领导寄语', text: '指导老师在总结讲话中指出，要坚持问题导向与服务导向相结合，把每一次活动都办成有温度、有实效的育人课堂。' },
    { cat: '学生感悟', text: '参与同学纷纷表示，本次活动受益匪浅、干货十足，既厘清了前进方向，也收获了并肩同行的温暖力量。' },
    { cat: '学风/竞赛升华', text: '此次活动以赛促学、以学促干，有效激发了本科生潜心向学与创新钻研的内生动力，为学院优良学风建设注入新动能。' },
    { cat: '志愿/实践升华', text: '青年学子用脚步丈量责任，以实干诠释担当，在服务奉献的生动实践中上好了一堂行走的“大思政课”。' },
    { cat: '安全/心理升华', text: '本次活动进一步织密织牢校园安全防护网，推动安全与健康理念内化于心、外化于行，全力护航学子平安成长。' },
    { cat: '资助育人升华', text: '学院始终坚持“扶困”与“扶志”“扶智”同向发力，让暖心帮扶更有精度、励志育人更有温度。' },
    { cat: '结尾展望', text: '下一步，学院将持续总结凝练活动经验，不断创新育人载体、丰富服务供给，助力广大本科生全面成长成才。' },
    { cat: '结尾展望', text: '风好正是扬帆时，奋楫逐浪向未来。学院学生会将继续秉持全心全意服务同学宗旨，用心用情打造更多师生喜闻乐见的精品活动。' },
    { cat: '官微互动结尾', text: '精彩仍在继续，青春永不散场！欢迎在评论区留下你本次活动最难忘的瞬间，为台前幕后的每一位伙伴点赞！' }
  ];

  var WX_SKINS = {
    red: { name: '党建红', pri: '#c81e1e', soft: '#fef2f2', border: '#fca5a5', quoteBg: '#fff5f5' },
    blue: { name: '学院蓝', pri: '#2563eb', soft: '#eff6ff', border: '#93c5fd', quoteBg: '#f0f7ff' },
    green: { name: '青碧绿', pri: '#0f766e', soft: '#f0fdfa', border: '#5eead4', quoteBg: '#ecfdf5' },
    dark: { name: '极简雅黑', pri: '#1f2937', soft: '#f3f4f6', border: '#d1d5db', quoteBg: '#f9fafb' }
  };

  // Runtime UI state for Newsroom
  var _newsUi = {
    subTab: 'editor', // editor | library | resources | stats
    activeId: '',
    toolTab: 'audit', // audit | photos | wechat
    statusFilter: 'all',
    libSearch: '',
    libChannel: '全部',
    libScene: '全部',
    statSem: '全部',
    auditResult: null,
    lastPrivacyReport: null,
    imgCache: {} // relPath -> dataUrl
  };

  function normalizeNewsArticle(raw){
    var a = raw && typeof raw === 'object' ? raw : {};
    var fmt = ['official', 'wechat', 'brief', 'flash'].indexOf(a.format) >= 0 ? a.format : 'official';
    var content = String(a.content || '');
    var variants = (a.variants && typeof a.variants === 'object') ? Object.assign({}, a.variants) : {};
    if(!variants[fmt] && content) variants[fmt] = { title: a.title || '', subtitle: a.subtitle || '', content: content };
    var evDate = a.eventDate || todayStr();
    return {
      id: a.id || uid('nw'),
      title: String(a.title || '未命名新闻稿'),
      subtitle: String(a.subtitle || ''),
      format: fmt,
      scene: a.scene || '其他宣传',
      mainCat: a.mainCat === '学生会' ? '学生会' : '班级',
      linkedActId: a.linkedActId || '',
      dept: String(a.dept || ''),
      eventDate: evDate,
      semester: a.semester || (typeof inferSemester === 'function' ? inferSemester(evDate) : ''),
      status: a.status || 'draft',
      channel: a.channel || '未定',
      publishUrl: String(a.publishUrl || ''),
      views: Number(a.views || 0),
      content: content,
      variants: variants,
      images: Array.isArray(a.images) ? a.images : [],
      credits: Object.assign({ writer: '', photo: '', editor: '', reviewer1: '', reviewer2: '', reviewer3: '' }, a.credits || {}),
      reviewLog: Array.isArray(a.reviewLog) ? a.reviewLog : [],
      wxSkin: WX_SKINS[a.wxSkin] ? a.wxSkin : 'blue',
      createdAt: a.createdAt || todayStr(),
      updatedAt: a.updatedAt || new Date().toISOString()
    };
  }

  function getActiveArticle(){
    if(!window.newsArticles.length) return null;
    var hit = window.newsArticles.find(function(x){ return x.id === _newsUi.activeId; });
    if(!hit){
      hit = window.newsArticles[0];
      _newsUi.activeId = hit.id;
    }
    return hit;
  }

  function statusLabel(id){
    var hit = NEWS_STATUSES.find(function(s){ return s.id === id; });
    return hit ? hit.label : '草稿撰写中';
  }

  function ensureImgLoaded(imgObj){
    if(!imgObj) return '';
    if(imgObj.dataUrl) return imgObj.dataUrl;
    if(!imgObj.relPath) return '';
    if(_newsUi.imgCache[imgObj.relPath]) return _newsUi.imgCache[imgObj.relPath];
    if(window.wbDesktop && window.wbDesktop.readNewsImage && !_newsUi.imgCache['__loading_' + imgObj.relPath]){
      _newsUi.imgCache['__loading_' + imgObj.relPath] = true;
      window.wbDesktop.readNewsImage(imgObj.relPath).then(function(r){
        delete _newsUi.imgCache['__loading_' + imgObj.relPath];
        if(r && r.ok && r.dataUrl){
          _newsUi.imgCache[imgObj.relPath] = r.dataUrl;
          if(state.wbTab === 'news') renderWB();
        }
      }).catch(function(){ delete _newsUi.imgCache['__loading_' + imgObj.relPath]; });
    }
    return '';
  }

  /* ======================== 1. MAIN NEWSROOM BOARD RENDERER ======================== */
  window.newsHTML = function(){
    var artCount = window.newsArticles.length;
    var pubCount = window.newsArticles.filter(function(a){ return a.status === 'published'; }).length;
    var h = '<div class="news-top-bar">' +
      '<div class="vtabs" style="margin:0">' +
        '<button class="vtab ' + (_newsUi.subTab === 'editor' ? 'on' : '') + '" onclick="setNewsSubTab(\'editor\')">✍️ 采编工作台</button>' +
        '<button class="vtab ' + (_newsUi.subTab === 'library' ? 'on' : '') + '" onclick="setNewsSubTab(\'library\')">📚 稿件库与往年复用 (' + artCount + ')</button>' +
        '<button class="vtab ' + (_newsUi.subTab === 'resources' ? 'on' : '') + '" onclick="setNewsSubTab(\'resources\')">👔 领导名录与金句库</button>' +
        '<button class="vtab ' + (_newsUi.subTab === 'stats' ? 'on' : '') + '" onclick="setNewsSubTab(\'stats\')">📊 发稿统计与考核 (' + pubCount + '篇已发)</button>' +
      '</div>' +
      '<div class="edit-only" style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button class="btn btn-pri btn-sm" onclick="openNewNewsModal()">+ 新建 / 从活动一键起稿</button>' +
      '</div>' +
    '</div>';

    if(_newsUi.subTab === 'library') return h + renderNewsLibraryHTML();
    if(_newsUi.subTab === 'resources') return h + renderNewsResourcesHTML();
    if(_newsUi.subTab === 'stats') return h + renderNewsStatsHTML();
    return h + renderNewsEditorHTML();
  };

  window.setNewsSubTab = function(tab){
    _newsUi.subTab = tab;
    renderWB();
  };

  /* ---- 1A. Editor Workspace (3-column adaptive) ---- */
  function renderNewsEditorHTML(){
    var list = window.newsArticles.filter(function(a){
      return _newsUi.statusFilter === 'all' || a.status === _newsUi.statusFilter;
    });
    var cur = getActiveArticle();

    var leftHtml = '<div class="news-pane">' +
      '<div class="news-pane-h"><span>📄 新闻稿件 (' + window.newsArticles.length + ')</span>' +
        '<select class="sel sel-sm" style="width:104px;font-size:11px;padding:3px 6px" onchange="setNewsStatusFilter(this.value)">' +
          '<option value="all" ' + (_newsUi.statusFilter === 'all' ? 'selected' : '') + '>全部状态</option>' +
          NEWS_STATUSES.map(function(s){ return '<option value="' + s.id + '" ' + (_newsUi.statusFilter === s.id ? 'selected' : '') + '>' + s.label + '</option>'; }).join('') +
        '</select>' +
      '</div>' +
      '<div class="news-list">' +
        (list.length
          ? list.map(function(a){
              var on = cur && cur.id === a.id;
              return '<button class="news-item st-' + esc(a.status) + (on ? ' on' : '') + '" onclick="selectNewsArticle(\'' + a.id + '\')">' +
                '<div class="news-item-t">' + esc(a.title) + '</div>' +
                '<div class="news-item-m"><span>' + esc(a.eventDate) + ' · ' + esc(a.scene) + '</span>' +
                  '<span class="src-tag ' + (a.status === 'published' ? 'src-green' : 'src-auto') + '" style="font-size:10px;padding:1px 6px">' + esc(a.channel !== '未定' ? a.channel : statusLabel(a.status)) + '</span></div>' +
              '</button>';
            }).join('')
          : '<div class="empty-hint" style="padding:26px 10px">暂无新闻稿。<br>点上方「+ 新建 / 从活动一键起稿」或在任意活动卡片点击「📰 写新闻稿」立即开始！</div>') +
      '</div>' +
    '</div>';

    if(!cur){
      return '<div class="news-studio-grid">' + leftHtml +
        '<div class="news-pane" style="grid-column:span 2;text-align:center;padding:42px 20px">' +
          '<div style="font-size:32px;margin-bottom:8px">📰</div>' +
          '<b style="font-size:16px">欢迎来到高校辅导员「新闻宣传工坊」</b>' +
          '<p style="font-size:12.5px;color:var(--ink2);max-width:540px;margin:8px auto 16px;line-height:1.7">支持从活动作战室一键带入时间/地点/人数起稿，自动生成「官网通稿 / 官微推文 / 上级简报 / 班级快讯」4 套口径；内置纯本地「三审三校」领导职务排序/日期星期/错别字/隐私红线排雷仪、现场配图一键瘦身打码水印、4 套公众号精美皮肤直粘排版与原生含图 Word (.docx) 导出！</p>' +
          '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">' +
            '<button class="btn btn-pri" onclick="openNewNewsModal()">✨ 立即起草第一篇新闻稿</button>' +
            '<button class="btn btn-soft" onclick="setNewsSubTab(\'resources\')">👔 先录入《学院领导标准职务名录》</button>' +
          '</div>' +
        '</div></div>';
    }

    var chars = String(cur.content || '').replace(/\s+/g, '').length;
    var actOptions = '<option value="">（不关联具体活动）</option>' + activities.slice(0, 40).map(function(a){
      return '<option value="' + a.id + '" ' + (cur.linkedActId === a.id ? 'selected' : '') + '>' + esc(a.title.slice(0, 26)) + '</option>';
    }).join('');

    var midHtml = '<div class="news-pane">' +
      // 4-Format Switcher Bar
      '<div class="news-fmt-bar">' +
        '<div class="news-fmt-tabs">' +
          NEWS_FORMATS.map(function(f){
            var hasVar = !!(cur.variants && cur.variants[f.id] && cur.variants[f.id].content);
            return '<button class="news-fmt-btn ' + (cur.format === f.id ? 'on' : '') + '" onclick="switchNewsFormat(\'' + cur.id + '\',\'' + f.id + '\')">' +
              f.label + (hasVar ? '<i class="news-fmt-dot" title="已生成此口径版本"></i>' : '') + '</button>';
          }).join('') +
        '</div>' +
        '<div class="edit-only" style="display:flex;gap:5px;flex-wrap:wrap">' +
          '<button class="btn btn-soft btn-xs" title="基于当前正文一键改写为另一平台口径（一稿四变）" onclick="openConvertFormatModal(\'' + cur.id + '\')">🔄 一稿四变</button>' +
          '<button class="btn btn-purple btn-xs dt-only" title="经主进程隐私防火墙调用 AI 进行公文提质润色" onclick="polishNewsAction(\'' + cur.id + '\',\'polish\')">✨ AI 润色</button>' +
          '<button class="btn btn-gho btn-xs" onclick="openInsertPhraseModal(\'' + cur.id + '\')">💎 插入金句</button>' +
        '</div>' +
      '</div>' +

      // Title, Subtitle & Metadata
      '<div style="display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap">' +
        '<input class="inp" id="nwTitleIn" style="flex:1;min-width:220px;font-weight:700;font-size:15px" value="' + esc(cur.title) + '" placeholder="输入新闻主标题（建议 14~28 字）…" oninput="updateNewsField(\'' + cur.id + '\',\'title\',this.value,true)">' +
        '<select class="sel sel-sm" style="width:124px" onchange="updateNewsField(\'' + cur.id + '\',\'status\',this.value)">' +
          NEWS_STATUSES.map(function(s){ return '<option value="' + s.id + '" ' + (cur.status === s.id ? 'selected' : '') + '>' + s.label + '</option>'; }).join('') +
        '</select>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin-bottom:9px">' +
        '<input class="inp inp-sm" value="' + esc(cur.subtitle) + '" placeholder="副标题/导读（可选）" oninput="updateNewsField(\'' + cur.id + '\',\'subtitle\',this.value,true)">' +
        '<input type="date" class="inp inp-sm" value="' + esc(cur.eventDate) + '" onchange="updateNewsField(\'' + cur.id + '\',\'eventDate\',this.value)">' +
        '<select class="sel sel-sm" onchange="updateNewsField(\'' + cur.id + '\',\'scene\',this.value)">' +
          NEWS_SCENES.map(function(sc){ return '<option value="' + sc + '" ' + (cur.scene === sc ? 'selected' : '') + '>' + sc + '</option>'; }).join('') +
        '</select>' +
        '<select class="sel sel-sm" onchange="updateNewsField(\'' + cur.id + '\',\'mainCat\',this.value)">' +
          '<option value="班级" ' + (cur.mainCat === '班级' ? 'selected' : '') + '>大类：班级</option>' +
          '<option value="学生会" ' + (cur.mainCat === '学生会' ? 'selected' : '') + '>大类：学生会</option>' +
        '</select>' +
      '</div>' +

      // Body Textarea
      '<textarea class="news-editor-ta" id="nwBodyTa" placeholder="在此编辑新闻稿正文（段落之间空一行；支持用 [图1] [图2] 精准指定配图插入位置，未写则导出时自动均匀插图）…" oninput="updateNewsField(\'' + cur.id + '\',\'content\',this.value,true)">' + esc(cur.content) + '</textarea>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:6px;font-size:11.5px;color:var(--ink3)">' +
        '<span id="nwCharStat">正文字数：<b>' + chars + '</b> 字 · 配图 ' + (cur.images || []).length + ' 张</span>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button class="btn btn-gho btn-xs" onclick="copyText(getActiveNewsPlainText(),\'已复制新闻稿纯文本与落款\')">📋 复制纯文本</button>' +
          '<button class="btn btn-soft btn-xs" onclick="copyWeChatFormattedAction(\'' + cur.id + '\')">💬 复制带排版进公众号</button>' +
          '<button class="btn btn-pri btn-xs dt-only" onclick="exportNewsDocxAction(\'' + cur.id + '\')">📄 导出规范 Word (.docx)</button>' +
        '</div>' +
      '</div>' +
      (_newsUi.lastPrivacyReport ? '<div class="ai-privacy-badge" style="margin-top:6px">' + esc(_newsUi.lastPrivacyReport.summary || '') + '</div>' : '') +

      // Credits & 3-Review Metadata + Publishing Tracker
      '<div class="studio-sec" style="margin-top:11px;margin-bottom:0">' +
        '<div class="studio-sec-h"><span>🖋 三审三校落款 & 发稿归档登记</span>' +
          '<div style="display:flex;gap:5px;flex-wrap:wrap">' +
            '<button class="btn btn-gho btn-xs" onclick="openAddReviewLogModal(\'' + cur.id + '\')">+ 记审稿意见</button>' +
            '<button class="btn btn-gho btn-xs" onclick="cloneNewsForNewYearModal(\'' + cur.id + '\')">♻️ 照这篇克隆今年新版</button>' +
            '<button class="op-btn del" onclick="deleteNewsArticle(\'' + cur.id + '\')">删除稿件</button>' +
          '</div>' +
        '</div>' +
        '<div class="news-credits-grid">' +
          '<input class="inp inp-sm" placeholder="撰稿人" value="' + esc(cur.credits.writer) + '" onchange="updateNewsCredit(\'' + cur.id + '\',\'writer\',this.value)">' +
          '<input class="inp inp-sm" placeholder="摄影/供图" value="' + esc(cur.credits.photo) + '" onchange="updateNewsCredit(\'' + cur.id + '\',\'photo\',this.value)">' +
          '<input class="inp inp-sm" placeholder="责编/排版" value="' + esc(cur.credits.editor) + '" onchange="updateNewsCredit(\'' + cur.id + '\',\'editor\',this.value)">' +
          '<input class="inp inp-sm" placeholder="一审人" value="' + esc(cur.credits.reviewer1) + '" onchange="updateNewsCredit(\'' + cur.id + '\',\'reviewer1\',this.value)">' +
          '<input class="inp inp-sm" placeholder="二审人" value="' + esc(cur.credits.reviewer2) + '" onchange="updateNewsCredit(\'' + cur.id + '\',\'reviewer2\',this.value)">' +
          '<input class="inp inp-sm" placeholder="三审人" value="' + esc(cur.credits.reviewer3) + '" onchange="updateNewsCredit(\'' + cur.id + '\',\'reviewer3\',this.value)">' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr 1.3fr 1fr;gap:7px;margin-top:8px">' +
          '<select class="sel sel-sm" onchange="updateNewsField(\'' + cur.id + '\',\'channel\',this.value)">' +
            NEWS_CHANNELS.map(function(ch){ return '<option value="' + ch + '" ' + (cur.channel === ch ? 'selected' : '') + '>渠道：' + ch + '</option>'; }).join('') +
          '</select>' +
          '<input class="inp inp-sm" placeholder="所属部门（如宣传部）" value="' + esc(cur.dept) + '" onchange="updateNewsField(\'' + cur.id + '\',\'dept\',this.value)">' +
          '<input class="inp inp-sm" placeholder="已发推文/网页链接（可选）" value="' + esc(cur.publishUrl) + '" onchange="updateNewsField(\'' + cur.id + '\',\'publishUrl\',this.value)">' +
          '<select class="sel sel-sm" onchange="updateNewsField(\'' + cur.id + '\',\'linkedActId\',this.value)">' + actOptions + '</select>' +
        '</div>' +
        (cur.reviewLog && cur.reviewLog.length
          ? '<div style="margin-top:8px;font-size:11.5px;color:var(--ink2);border-top:1px dashed var(--line);padding-top:6px"><b>审稿留痕：</b>' +
              cur.reviewLog.slice(0, 4).map(function(lg){ return '<div style="margin-top:2px">[' + esc(lg.time) + ' · ' + esc(lg.stage) + '] ' + esc(lg.note) + '</div>'; }).join('') +
            '</div>'
          : '') +
      '</div>' +
    '</div>';

    // Right 3-in-1 Tools Column: Audit / Photos / WeChat Preview
    var rightHtml = '<div class="news-pane news-tools-col">' +
      '<div class="vtabs" style="margin:0 0 10px;width:100%">' +
        '<button class="vtab ' + (_newsUi.toolTab === 'audit' ? 'on' : '') + '" style="flex:1" onclick="setNewsToolTab(\'audit\')">🛡 三审排雷</button>' +
        '<button class="vtab ' + (_newsUi.toolTab === 'photos' ? 'on' : '') + '" style="flex:1" onclick="setNewsToolTab(\'photos\')">🖼 配图 (' + (cur.images || []).length + ')</button>' +
        '<button class="vtab ' + (_newsUi.toolTab === 'wechat' ? 'on' : '') + '" style="flex:1" onclick="setNewsToolTab(\'wechat\')">📱 公众号排版</button>' +
      '</div>' +
      (_newsUi.toolTab === 'photos' ? renderNewsPhotosToolHTML(cur) : (_newsUi.toolTab === 'wechat' ? renderNewsWeChatPreviewHTML(cur) : renderNewsAuditToolHTML(cur))) +
    '</div>';

    return '<div class="news-studio-grid">' + leftHtml + midHtml + rightHtml + '</div>';
  }

  function renderNewsAuditToolHTML(cur){
    var ar = (_newsUi.auditResult && _newsUi.auditResult.artId === cur.id) ? _newsUi.auditResult.data : null;
    var h = '<div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap">' +
      '<button class="btn btn-pri btn-sm" style="flex:1" onclick="runNewsAuditAction(\'' + cur.id + '\')">🛡 立即执行三审三校排雷</button>' +
      '<button class="btn btn-gho btn-sm" title="维护学院领导标准职务与排序词典" onclick="setNewsSubTab(\'resources\')">👔 领导名录</button>' +
    '</div>';
    if(!ar){
      return h + '<div class="empty-hint" style="padding:22px 12px;line-height:1.65">点击上方按钮，5 秒完成 <b>100% 本地离线排雷</b>：<br>• 学院领导姓名错写、职务与出场排序校验<br>• 正文日期与真实星期几交叉核验<br>• 48 条高校宣传高频错别字与涉政红线<br>• 学生身份证/手机号/学号与资助真名防误露<br>• 配图图注、篇幅与三审落款完整性检查</div>';
    }
    var lvlText = ar.level === 'green' ? '🟢 通过预检，可安心呈审' : (ar.level === 'yellow' ? '🟡 存在提醒项，建议微调' : '🔴 发现红线错误，务必修改！');
    h += '<div class="news-score-card lvl-' + esc(ar.level) + '">' +
      '<div><div style="font-size:12.5px;font-weight:700">' + lvlText + '</div>' +
        '<div style="font-size:11px;color:var(--ink2);margin-top:2px">红线 ' + ar.counts.red + ' · 提醒 ' + ar.counts.yellow + ' · 建议 ' + ar.counts.info + '</div></div>' +
      '<div class="news-score-num">' + ar.score + '<span style="font-size:12px;font-weight:600">分</span></div>' +
    '</div>';
    if(!ar.issues.length){
      return h + '<div class="empty-hint" style="padding:18px;color:var(--green)">✨ 完美！未检出任何错别字、星期错误、领导排序或隐私风险！</div>';
    }
    h += '<div style="max-height:460px;overflow-y:auto">' + ar.issues.map(function(iss, idx){
      return '<div class="news-issue lvl-' + esc(iss.level) + '">' +
        '<div class="news-issue-h">' +
          '<span>' + (iss.level === 'red' ? '🔴 ' : (iss.level === 'yellow' ? '🟡 ' : '💡 ')) + esc(iss.title) + '</span>' +
          (iss.wrongText && iss.fixText ? '<button class="btn btn-pri btn-xs" style="flex:none" onclick="applyNewsQuickFix(\'' + cur.id + '\',' + idx + ')">⚡ 一键修正</button>' : '') +
        '</div>' +
        '<div class="news-issue-d">' + esc(iss.detail) + '</div>' +
      '</div>';
    }).join('') + '</div>';
    return h;
  }

  function renderNewsPhotosToolHTML(cur){
    var imgs = cur.images || [];
    var h = '<div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap">' +
      '<button class="btn btn-pri btn-sm" style="flex:1" onclick="pickNewsPhotosAction(\'' + cur.id + '\')">+ 添加并自动瘦身压缩照片</button>' +
    '</div>' +
    '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:9px;font-size:11.5px;color:var(--ink2)">' +
      '<label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" id="nwCrop169Chk"> 添加时自动居中裁为统一 16:9 横图</label>' +
      '<span style="color:var(--ink3)">≤1080px 微信秒传</span>' +
    '</div>';
    if(!imgs.length){
      return h + '<div class="empty-hint" style="padding:24px 12px">暂无现场配图。<br>添加后自动压成 200KB 左右清晰横图，支持<b>一抹马赛克打码</b>、<b>加学院文字水印</b>、拖动排顺序与写图注，并真实内嵌进 Word (.docx) 与公众号排版！</div>';
    }
    h += '<div style="max-height:470px;overflow-y:auto">' + imgs.map(function(img, i){
      var src = ensureImgLoaded(img);
      return '<div class="news-photo-card">' +
        '<div class="news-photo-top">' +
          (src ? '<img class="news-photo-thumb" src="' + src + '" onclick="openMosaicEditorModal(\'' + cur.id + '\',' + i + ')" title="点击进入马赛克打码与学院水印编辑">' : '<div class="news-photo-thumb" style="display:grid;place-items:center;font-size:11px;color:var(--ink3)">加载中…</div>') +
          '<div style="flex:1;min-width:0">' +
            '<div style="font-size:12px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">图' + (i + 1) + ' · ' + esc(img.origName || '现场照片') + '</div>' +
            '<div style="font-size:11px;color:var(--ink3)">压缩后 ' + formatFileSize(img.size || 0) + '</div>' +
            '<div class="news-photo-ops">' +
              '<button class="btn btn-soft btn-xs" onclick="openMosaicEditorModal(\'' + cur.id + '\',' + i + ')">🎨 打码/水印</button>' +
              '<button class="btn btn-gho btn-xs" onclick="insertImageTagInBody(' + (i + 1) + ')">插[图' + (i + 1) + ']</button>' +
              (i > 0 ? '<button class="op-btn" title="上移" onclick="moveNewsPhoto(\'' + cur.id + '\',' + i + ',-1)">↑</button>' : '') +
              (i < imgs.length - 1 ? '<button class="op-btn" title="下移" onclick="moveNewsPhoto(\'' + cur.id + '\',' + i + ',1)">↓</button>' : '') +
              '<button class="op-btn del" title="移除" onclick="removeNewsPhoto(\'' + cur.id + '\',' + i + ')">×</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<input class="inp inp-sm" style="width:100%;margin-top:7px" value="' + esc(img.caption || '') + '" placeholder="填写规范图注（如：图' + (i + 1) + '：活动现场全景合影）" oninput="updateNewsPhotoCaption(\'' + cur.id + '\',' + i + ',this.value)">' +
      '</div>';
    }).join('') + '</div>';
    return h;
  }

  function buildWeChatArticleHtml(cur){
    var skin = WX_SKINS[cur.wxSkin] || WX_SKINS.blue;
    var imgs = cur.images || [];
    var paras = String(cur.content || '').split(/\r?\n/).map(function(l){ return l.trim(); }).filter(Boolean);
    var hasManual = /\[图\d+\]/.test(cur.content || '');
    var autoPos = {};
    if(!hasManual && imgs.length){
      var step = Math.max(1, Math.floor(paras.length / (imgs.length + 1)));
      imgs.forEach(function(im, idx){
        var t = Math.min(Math.max(0, paras.length - 1), (idx + 1) * step - 1);
        (autoPos[t] = autoPos[t] || []).push(idx);
      });
    }
    var renderImg = function(idx){
      var im = imgs[idx];
      if(!im) return '';
      var src = ensureImgLoaded(im);
      var cap = im.caption || ('图' + (idx + 1) + '：活动现场');
      return '<section style="margin:14px 0;text-align:center;">' +
        (src ? '<img src="' + src + '" style="max-width:100%;border-radius:6px;display:block;margin:0 auto 6px;" alt="' + esc(cap) + '">' : '<div style="padding:18px;background:#f3f4f6;border-radius:6px;color:#6b7280;font-size:12px;">[配图 ' + (idx + 1) + ']</div>') +
        '<p style="margin:4px 0 0;font-size:12.5px;color:#6b7280;line-height:1.5;">' + esc(cap) + '</p>' +
      '</section>';
    };

    var bodyHtml = '';
    var used = {};
    paras.forEach(function(line, i){
      var mm = line.match(/^\[图(\d+)\]$/);
      if(mm){
        var idx = parseInt(mm[1], 10) - 1;
        bodyHtml += renderImg(idx);
        used[idx] = true;
        return;
      }
      var isSub = /^([一二三四五六七八九十]+、|#{1,3}\s)/.test(line);
      var clean = line.replace(/^#{1,3}\s+/, '');
      if(isSub){
        bodyHtml += '<section style="margin:18px 0 10px;"><span style="display:inline-block;padding:4px 12px;border-radius:6px;background:' + skin.pri + ';color:#ffffff;font-size:14.5px;font-weight:700;letter-spacing:0.5px;">' + esc(clean) + '</span></section>';
      } else if(i === 0){
        bodyHtml += '<section style="margin:0 0 14px;padding:11px 13px;background:' + skin.quoteBg + ';border-left:4px solid ' + skin.pri + ';border-radius:4px;font-size:14.5px;line-height:1.8;color:#333333;">' + esc(clean) + '</section>';
      } else {
        bodyHtml += '<p style="margin:0 0 13px;text-indent:2em;font-size:14.5px;line-height:1.85;color:#2c2c2c;text-align:justify;">' + esc(clean) + '</p>';
      }
      if(autoPos[i]){
        autoPos[i].forEach(function(idx){ bodyHtml += renderImg(idx); used[idx] = true; });
      }
    });
    imgs.forEach(function(_, idx){ if(!used[idx]) bodyHtml += renderImg(idx); });

    var c = cur.credits || {};
    var creditLines = [
      c.writer ? '文字｜' + c.writer : '',
      c.photo ? '图片｜' + c.photo : '',
      c.editor ? '排版｜' + c.editor : '',
      c.reviewer1 ? '一审｜' + c.reviewer1 : '',
      c.reviewer2 ? '二审｜' + c.reviewer2 : '',
      c.reviewer3 ? '三审｜' + c.reviewer3 : ''
    ].filter(Boolean);

    return '<section style="font-family:-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif;padding:4px 2px;color:#222222;">' +
      '<section style="border-bottom:2px solid ' + skin.pri + ';padding-bottom:10px;margin-bottom:14px;">' +
        '<h2 style="margin:0;font-size:18px;font-weight:700;line-height:1.45;color:#111111;">' + esc(cur.title) + '</h2>' +
        (cur.subtitle ? '<p style="margin:5px 0 0;font-size:13px;color:' + skin.pri + ';font-weight:600;">' + esc(cur.subtitle) + '</p>' : '') +
        '<p style="margin:6px 0 0;font-size:12px;color:#888888;">' + esc(cur.eventDate) + ' · ' + esc(cur.scene) + (cur.dept ? (' · ' + esc(cur.dept)) : '') + '</p>' +
      '</section>' +
      bodyHtml +
      (creditLines.length
        ? '<section style="margin-top:20px;padding:10px 12px;border-top:1px dashed ' + skin.border + ';background:' + skin.soft + ';border-radius:8px;font-size:12px;color:#555555;line-height:1.7;text-align:right;">' + creditLines.map(esc).join('<br>') + '</section>'
        : '') +
    '</section>';
  }

  function renderNewsWeChatPreviewHTML(cur){
    var h = '<div class="wx-skin-bar">' +
      Object.keys(WX_SKINS).map(function(k){
        var sk = WX_SKINS[k];
        return '<button class="btn ' + (cur.wxSkin === k ? 'btn-pri' : 'btn-gho') + ' btn-xs" onclick="updateNewsField(\'' + cur.id + '\',\'wxSkin\',\'' + k + '\')">' +
          '<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:' + sk.pri + ';margin-right:4px"></span>' + sk.name + '</button>';
      }).join('') +
    '</div>' +
    '<div style="display:flex;gap:6px;margin-bottom:9px">' +
      '<button class="btn btn-pri btn-sm" style="flex:1" onclick="copyWeChatFormattedAction(\'' + cur.id + '\')">📋 复制带排版粘贴到微信公众号</button>' +
    '</div>' +
    '<div class="wx-phone-frame" id="v104WxPreviewFrame">' + buildWeChatArticleHtml(cur) + '</div>';
    return h;
  }

  /* ---- 1B. Library & Yearly Clone ---- */
  function renderNewsLibraryHTML(){
    var kw = String(_newsUi.libSearch || '').trim().toLowerCase();
    var shown = window.newsArticles.filter(function(a){
      if(_newsUi.libChannel !== '全部' && a.channel !== _newsUi.libChannel) return false;
      if(_newsUi.libScene !== '全部' && a.scene !== _newsUi.libScene) return false;
      if(kw && (a.title + ' ' + a.content + ' ' + a.dept + ' ' + (a.credits && a.credits.writer || '')).toLowerCase().indexOf(kw) < 0) return false;
      return true;
    });
    var h = '<div class="toolrow" style="margin-bottom:12px">' +
      '<input class="inp inp-sm" id="nwLibSearch" data-keep-focus="1" style="width:220px" value="' + esc(_newsUi.libSearch) + '" placeholder="搜标题/正文/部门/撰稿人…" oninput="setNewsLibFilter(\'libSearch\',this.value)">' +
      '<select class="sel sel-sm" onchange="setNewsLibFilter(\'libScene\',this.value)"><option value="全部">全部场景</option>' +
        NEWS_SCENES.map(function(s){ return '<option value="' + s + '" ' + (_newsUi.libScene === s ? 'selected' : '') + '>' + s + '</option>'; }).join('') +
      '</select>' +
      '<select class="sel sel-sm" onchange="setNewsLibFilter(\'libChannel\',this.value)"><option value="全部">全部发稿渠道</option>' +
        NEWS_CHANNELS.map(function(c){ return '<option value="' + c + '" ' + (_newsUi.libChannel === c ? 'selected' : '') + '>' + c + '</option>'; }).join('') +
      '</select>' +
      '<button class="btn btn-gho btn-xs" style="margin-left:auto" onclick="exportNewsLedgerXlsx()">📊 导出发稿台账 .xlsx</button>' +
    '</div>';

    if(!shown.length){
      return h + '<div class="empty-hint" style="padding:36px">暂无符合条件的历史新闻稿。每一篇写完的新闻稿都会自动沉淀在这里，明年同活动可点「♻️ 照去年写今年」一键复刻改写！</div>';
    }
    h += '<div class="hist-grid">' + shown.map(function(a){
      return '<div class="hist-card ' + (a.mainCat === '学生会' ? 'mc-union' : 'mc-class') + '">' +
        '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">' +
          '<b style="font-size:14px;cursor:pointer" onclick="openNewsInEditor(\'' + a.id + '\')">' + esc(a.title) + '</b>' +
          '<span class="src-tag ' + (a.status === 'published' ? 'src-green' : 'src-auto') + '">' + esc(statusLabel(a.status)) + '</span>' +
        '</div>' +
        '<div style="font-size:12px;color:var(--ink2);display:flex;gap:8px;flex-wrap:wrap">' +
          '<span>📅 ' + esc(a.eventDate) + '</span>' +
          '<span>🏷 ' + esc(a.mainCat + ' · ' + a.scene) + '</span>' +
          '<span>📢 ' + esc(a.channel) + '</span>' +
          (a.credits && a.credits.writer ? '<span>✍️ ' + esc(a.credits.writer) + '</span>' : '') +
          '<span>🖼 ' + (a.images || []).length + '图</span>' +
        '</div>' +
        '<div style="font-size:12px;color:var(--ink3);line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + esc(a.content) + '</div>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">' +
          '<button class="btn btn-soft btn-xs" onclick="openNewsInEditor(\'' + a.id + '\')">编辑 / 排雷</button>' +
          '<button class="btn btn-pri btn-xs" onclick="cloneNewsForNewYearModal(\'' + a.id + '\')">♻️ 照去年写今年</button>' +
          (a.publishUrl ? '<button class="btn btn-gho btn-xs" onclick="openExternalLink(' + jsArg(a.publishUrl) + ')">🔗 打开已发链接</button>' : '') +
          '<button class="op-btn del" style="margin-left:auto" onclick="deleteNewsArticle(\'' + a.id + '\')">删除</button>' +
        '</div>' +
      '</div>';
    }).join('') + '</div>';
    return h;
  }

  /* ---- 1C. Leaders Dictionary & Golden Phrases ---- */
  function renderNewsResourcesHTML(){
    var leaders = window.newsLeaders.slice().sort(function(a, b){ return Number(a.rank || 99) - Number(b.rank || 99); });
    var h = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start">';

    // Left: Standard Leaders & Teachers Title/Rank Directory
    h += '<div class="news-pane">' +
      '<div class="news-pane-h"><span>👔 《学院领导与老师标准职务名录》(' + leaders.length + '人)</span>' +
        '<button class="btn btn-pri btn-xs" onclick="openLeaderFormModal()">+ 添加领导/老师</button>' +
      '</div>' +
      '<div style="font-size:11.5px;color:var(--ink2);margin-bottom:10px;line-height:1.55">排序号越小排越前（如 1=党委书记、2=院长、3=党委副书记…）。三审三校排雷仪会自动对照本表校验<b>姓名错别字、头衔写错与同句出场先后排序</b>！</div>' +
      (leaders.length
        ? '<div class="tbl-wrap"><table class="crm-table"><thead><tr><th>序</th><th>标准姓名</th><th>标准职务</th><th>易错别称</th><th>操作</th></tr></thead><tbody>' +
            leaders.map(function(l){
              return '<tr><td><b>' + esc(l.rank) + '</b></td><td><b>' + esc(l.name) + '</b></td><td>' + esc(l.title) + '</td><td style="font-size:11.5px;color:var(--ink3)">' + esc(l.aliases || '-') + '</td>' +
                '<td><button class="op-btn" onclick="openLeaderFormModal(\'' + l.id + '\')">改</button> <button class="op-btn del" onclick="deleteNewsLeader(\'' + l.id + '\')">删</button></td></tr>';
            }).join('') +
          '</tbody></table></div>'
        : '<div class="empty-hint" style="padding:26px">尚未录入学院领导名录。<br>录入 3~5 位学院主要领导的姓名、职务与排序后，写新闻稿再也不会写错头衔或排错顺序！</div>') +
    '</div>';

    // Right: Golden Phrases Library (Custom + Builtin)
    var allPhrases = window.newsPhrases.map(function(p){ return Object.assign({ custom: true }, p); }).concat(BUILTIN_PHRASES);
    h += '<div class="news-pane">' +
      '<div class="news-pane-h"><span>💎 高校宣传金句与育人升华语料库 (' + allPhrases.length + '条)</span>' +
        '<button class="btn btn-soft btn-xs" onclick="openAddPhraseModal()">+ 收藏我的好句子</button>' +
      '</div>' +
      '<div style="max-height:520px;overflow-y:auto" class="phrase-chip-grid">' +
        allPhrases.map(function(p){
          return '<div class="phrase-card">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><span class="src-tag ' + (p.custom ? 'src-green' : 'src-auto') + '">' + esc(p.cat) + (p.custom ? ' · 自藏' : '') + '</span>' +
              '<span><button class="btn btn-gho btn-xs" onclick="copyText(' + jsArg(p.text) + ',\'已复制金句\')">复制</button>' +
              (p.custom ? ' <button class="op-btn del" onclick="deleteNewsPhrase(\'' + p.id + '\')">删</button>' : '') + '</span></div>' +
            '<div style="font-size:12px;color:var(--ink2);line-height:1.55">' + esc(p.text) + '</div>' +
          '</div>';
        }).join('') +
      '</div>' +
    '</div>';

    return h + '</div>';
  }

  /* ---- 1D. Publishing Statistics & Propaganda Assessment ---- */
  window.computeNewsStats = function(semFilter){
    var list = window.newsArticles.filter(function(a){
      return !semFilter || semFilter === '全部' || a.semester === semFilter;
    });
    var published = list.filter(function(a){ return a.status === 'published'; });
    var byChannel = {};
    var byWriter = {};
    var byDept = {};
    list.forEach(function(a){
      var ch = a.channel || '未定';
      byChannel[ch] = (byChannel[ch] || 0) + 1;
      var w = (a.credits && a.credits.writer) ? a.credits.writer.trim() : '未署名';
      byWriter[w] = (byWriter[w] || 0) + 1;
      if(a.dept) byDept[a.dept] = (byDept[a.dept] || 0) + 1;
    });
    return {
      total: list.length,
      published: published.length,
      schoolAndUp: list.filter(function(a){ return a.channel === '学校官网' || a.channel === '校团委/学工部' || a.channel === '省级及以上外媒'; }).length,
      externalMedia: list.filter(function(a){ return a.channel === '省级及以上外媒'; }).length,
      byChannel: byChannel,
      byWriter: byWriter,
      byDept: byDept
    };
  };

  function renderNewsStatsHTML(){
    var sems = ['全部'];
    window.newsArticles.forEach(function(a){ if(a.semester && sems.indexOf(a.semester) < 0) sems.push(a.semester); });
    var st = window.computeNewsStats(_newsUi.statSem);

    var h = '<div class="toolrow" style="margin-bottom:12px">' +
      '<span style="font-size:12.5px;font-weight:600">统计学期：</span>' +
      '<select class="sel sel-sm" onchange="setNewsStatSem(this.value)">' +
        sems.map(function(s){ return '<option value="' + esc(s) + '" ' + (_newsUi.statSem === s ? 'selected' : '') + '>' + (s === '全部' ? '全部学期汇总' : esc(s)) + '</option>'; }).join('') +
      '</select>' +
      '<button class="btn btn-pri btn-xs" onclick="exportNewsLedgerXlsx()">📊 导出宣传考核台账 (.xlsx)</button>' +
      '<button class="btn btn-soft btn-xs" onclick="openDebriefReportModal()">📝 生成含发稿统计的学期述职报告</button>' +
    '</div>' +
    '<div class="news-kpi-grid">' +
      '<div class="news-kpi"><b>' + st.total + '</b><span>累计采编新闻稿（篇）</span></div>' +
      '<div class="news-kpi"><b style="color:var(--green)">' + st.published + '</b><span>已正式发布（篇）</span></div>' +
      '<div class="news-kpi"><b style="color:var(--purple)">' + st.schoolAndUp + '</b><span>校级及以上采用（篇）</span></div>' +
      '<div class="news-kpi"><b style="color:var(--amber)">' + st.externalMedia + '</b><span>省级及以上外媒（篇）</span></div>' +
    '</div>';

    var chKeys = Object.keys(st.byChannel).sort(function(a, b){ return st.byChannel[b] - st.byChannel[a]; });
    var wrKeys = Object.keys(st.byWriter).sort(function(a, b){ return st.byWriter[b] - st.byWriter[a]; }).slice(0, 10);

    h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">' +
      '<div class="news-pane"><div class="news-pane-h"><span>📡 各发布渠道分布</span></div>' +
        (chKeys.length ? chKeys.map(function(k){
          var pct = st.total ? Math.round(st.byChannel[k] / st.total * 100) : 0;
          return '<div class="news-bar-row"><span style="width:110px">' + esc(k) + '</span><div class="news-bar-track"><i style="width:' + pct + '%"></i></div><b style="width:46px;text-align:right">' + st.byChannel[k] + ' 篇</b></div>';
        }).join('') : '<div class="empty-hint">暂无发稿统计数据</div>') +
      '</div>' +
      '<div class="news-pane"><div class="news-pane-h"><span>🏆 撰稿人与学生骨干发稿榜</span></div>' +
        (wrKeys.length ? wrKeys.map(function(k, idx){
          var pct = st.total ? Math.round(st.byWriter[k] / st.total * 100) : 0;
          return '<div class="news-bar-row"><span style="width:110px">' + (idx + 1) + '. ' + esc(k) + '</span><div class="news-bar-track"><i style="width:' + pct + '%;background:var(--purple)"></i></div><b style="width:46px;text-align:right">' + st.byWriter[k] + ' 篇</b></div>';
        }).join('') : '<div class="empty-hint">暂无撰稿人记录</div>') +
      '</div>' +
    '</div>';
    return h;
  }

  /* ======================== 2. ACTIONS: CREATE, ONE-TO-FOUR, AUDIT, FIX, CLONE ======================== */
  window.selectNewsArticle = function(id){ _newsUi.activeId = id; _newsUi.auditResult = null; renderWB(); };
  window.openNewsInEditor = function(id){ _newsUi.activeId = id; _newsUi.subTab = 'editor'; _newsUi.auditResult = null; renderWB(); };
  window.setNewsToolTab = function(t){ _newsUi.toolTab = t; renderWB(); };
  window.setNewsStatusFilter = function(v){ _newsUi.statusFilter = v; renderWB(); };
  window.setNewsLibFilter = function(k, v){ _newsUi[k] = v; renderWB(); };
  window.setNewsStatSem = function(v){ _newsUi.statSem = v; renderWB(); };

  window.updateNewsField = function(id, key, val, noRender){
    var a = window.newsArticles.find(function(x){ return x.id === id; }); if(!a) return;
    a[key] = val;
    a.updatedAt = new Date().toISOString();
    if(key === 'eventDate' && typeof inferSemester === 'function') a.semester = inferSemester(val);
    if(key === 'title' || key === 'subtitle' || key === 'content'){
      a.variants = a.variants || {};
      a.variants[a.format] = { title: a.title, subtitle: a.subtitle, content: a.content };
    }
    window.scheduleSave(false);
    if(noRender){
      if(key === 'content'){
        var el = document.getElementById('nwCharStat');
        if(el) el.innerHTML = '正文字数：<b>' + String(val || '').replace(/\s+/g, '').length + '</b> 字 · 配图 ' + (a.images || []).length + ' 张';
      }
      if(_newsUi.toolTab === 'wechat'){
        var fr = document.getElementById('v104WxPreviewFrame');
        if(fr) fr.innerHTML = buildWeChatArticleHtml(a);
      }
      return;
    }
    renderWB();
  };

  window.updateNewsCredit = function(id, key, val){
    var a = window.newsArticles.find(function(x){ return x.id === id; }); if(!a) return;
    a.credits = a.credits || {};
    a.credits[key] = String(val || '').trim();
    window.scheduleSave(false);
    if(_newsUi.toolTab === 'wechat') renderWB();
  };

  window.switchNewsFormat = function(id, targetFmt){
    var a = window.newsArticles.find(function(x){ return x.id === id; }); if(!a) return;
    if(a.format === targetFmt) return;
    a.variants = a.variants || {};
    a.variants[a.format] = { title: a.title, subtitle: a.subtitle, content: a.content };
    a.format = targetFmt;
    if(a.variants[targetFmt] && a.variants[targetFmt].content){
      a.title = a.variants[targetFmt].title || a.title;
      a.subtitle = a.variants[targetFmt].subtitle || '';
      a.content = a.variants[targetFmt].content;
      window.scheduleSave(false);
      renderWB();
      toast('已切换至已保存的「' + (NEWS_FORMATS.find(function(f){ return f.id === targetFmt; }) || {}).short + '」版本');
    } else {
      window.scheduleSave(false);
      renderWB();
      toast('当前为「' + (NEWS_FORMATS.find(function(f){ return f.id === targetFmt; }) || {}).short + '」视图，可点「🔄 一稿四变」自动基于原文生成该口径');
    }
  };

  window.openNewNewsModal = function(presetActId){
    var act = presetActId ? activities.find(function(x){ return x.id === presetActId; }) : null;
    var hasAi = state.aiStatus && state.aiStatus.enabled && state.aiStatus.hasKey;
    var partCnt = act && Array.isArray(act.participantsList) && act.participantsList.length ? (act.participantsList.length + ' 名同学') : '';
    var leadersHint = window.newsLeaders.slice().sort(function(a, b){ return Number(a.rank || 99) - Number(b.rank || 99); }).slice(0, 4).map(function(l){ return (l.title || '') + l.name; }).join('、');

    openModal('📰 新建新闻稿（支持直接带入活动信息 + 一稿四变）',
      '<div class="fgrid">' +
        '<div class="fitem full"><label>从已有活动一键带入资料（可选）</label>' +
          '<select class="sel" id="nwNewActSel" onchange="fillNewNewsFromAct(this.value)">' +
            '<option value="">（手动填写新建新闻稿）</option>' +
            activities.slice(0, 40).map(function(a){
              return '<option value="' + a.id + '" ' + (act && act.id === a.id ? 'selected' : '') + '>' + esc(a.title) + '（' + esc(a.eventDate || a.deadline || '') + '）</option>';
            }).join('') +
          '</select>' +
        '</div>' +
        '<div class="fitem full"><label>活动 / 新闻主题 *</label><input class="inp" id="nwNewTitle" value="' + esc(act ? act.title : '') + '" placeholder="例如：2026年本科生国家奖学金经验分享会"></div>' +
        '<div class="fitem"><label>目标发稿口径</label><select class="sel" id="nwNewFmt">' +
          NEWS_FORMATS.map(function(f){ return '<option value="' + f.id + '">' + f.label + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="fitem"><label>高校宣传场景</label><select class="sel" id="nwNewScene">' +
          NEWS_SCENES.map(function(s){ return '<option value="' + s + '">' + s + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="fitem"><label>活动日期</label><input type="date" class="inp" id="nwNewDate" value="' + esc((act && (act.eventDate || act.deadline)) || todayStr()) + '"></div>' +
        '<div class="fitem"><label>地点</label><input class="inp" id="nwNewLoc" value="' + esc((act && act.location) || '') + '" placeholder="如：学院报告厅"></div>' +
        '<div class="fitem"><label>主办 / 牵头单位</label><input class="inp" id="nwNewOrg" value="' + esc((act && act.dept) || '学院学生工作办公室') + '"></div>' +
        '<div class="fitem"><label>参与人数/规模</label><input class="inp" id="nwNewCnt" value="' + esc(partCnt) + '" placeholder="如：200余名本科生"></div>' +
        '<div class="fitem full"><label>出席领导/嘉宾（按标准排序，留空不写）</label><input class="inp" id="nwNewAtt" placeholder="' + esc(leadersHint ? ('如：' + leadersHint) : '如：学院党委副书记张XX、辅导员李XX') + '"></div>' +
        '<div class="fitem full"><label>现场过程要点 / 议程素材（支持粘贴碎片笔记）</label><textarea class="txta" id="nwNewHl" rows="4" placeholder="1. 活动开场介绍了评定规则与往届榜样；\n2. 3位获奖同学分享了科研与竞赛实战经验；\n3. 现场答疑环节同学们踊跃提问…">' + esc((act && act.summary) || '') + '</textarea></div>' +
        '<div class="fitem full"><label>领导讲话 / 学生采访金句（可选）</label><input class="inp" id="nwNewQuote" placeholder="例如：把学习当成长期主义，在实践中锻炼真本领"></div>' +
      '</div>' +
      '<div style="margin-top:9px;font-size:12px;color:var(--ink2)">' +
        '<label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="nwNewPreferAi" ' + (hasAi ? 'checked' : '') + '> 优先使用第三方 AI 深度撰稿（强制过主进程隐私防火墙；未配 Key 自动走本地规范模板）</label>' +
      '</div>' +
      '<div class="mfoot">' +
        '<button class="btn btn-gho" onclick="closeModal()">取消</button>' +
        '<button class="btn btn-soft" onclick="createBlankNewsNow()">仅建空白稿直接手写</button>' +
        '<button class="btn btn-pri" onclick="submitGenerateNewsAction()">✨ 一键智能生成新闻稿</button>' +
      '</div>',
      true
    );
  };

  window.openNewsFromActivity = function(actId){
    if(state.selected.indexOf('news') < 0) state.selected.push('news');
    setWbTab('news');
    _newsUi.subTab = 'editor';
    window.openNewNewsModal(actId);
  };

  window.fillNewNewsFromAct = function(actId){
    var a = activities.find(function(x){ return x.id === actId; });
    if(!a) return;
    var setV = function(id, v){ var el = document.getElementById(id); if(el) el.value = v || ''; };
    setV('nwNewTitle', a.title);
    setV('nwNewDate', a.eventDate || a.deadline || todayStr());
    setV('nwNewLoc', a.location || '');
    setV('nwNewOrg', a.dept || '学院学生工作办公室');
    setV('nwNewHl', a.summary || '');
    if(Array.isArray(a.participantsList) && a.participantsList.length) setV('nwNewCnt', a.participantsList.length + '名同学');
  };

  window.createBlankNewsNow = function(){
    var title = (document.getElementById('nwNewTitle') && document.getElementById('nwNewTitle').value.trim()) || '新建学院新闻通稿';
    var actId = (document.getElementById('nwNewActSel') && document.getElementById('nwNewActSel').value) || '';
    var act = actId ? activities.find(function(x){ return x.id === actId; }) : null;
    var art = normalizeNewsArticle({
      title: title,
      format: (document.getElementById('nwNewFmt') && document.getElementById('nwNewFmt').value) || 'official',
      scene: (document.getElementById('nwNewScene') && document.getElementById('nwNewScene').value) || '其他宣传',
      mainCat: (act && act.mainCat) || '班级',
      linkedActId: actId,
      dept: (document.getElementById('nwNewOrg') && document.getElementById('nwNewOrg').value.trim()) || '',
      eventDate: (document.getElementById('nwNewDate') && document.getElementById('nwNewDate').value) || todayStr(),
      content: (document.getElementById('nwNewHl') && document.getElementById('nwNewHl').value.trim()) || '',
      credits: { writer: (state.profile && state.profile.name) || '' }
    });
    window.newsArticles.unshift(art);
    _newsUi.activeId = art.id;
    _newsUi.subTab = 'editor';
    closeModal();
    window.scheduleSave(true);
    renderWB();
    toast('已创建空白新闻稿，可直接开始编辑');
  };

  function buildLocalNewsFallbackBrowser(input){
    var t = input.activityTitle || '学院专项活动';
    var dt = input.eventDate || todayStr();
    var loc = input.location || '学院报告厅';
    var org = input.organizer || '学院学生工作办公室';
    if(input.format === 'flash'){
      return { ok: true, engine: 'local', format: 'flash', title: '【活动速递】' + t + '顺利开展！', subtitle: '', content: '✨ ' + dt + '，' + org + '在' + loc + '顺利开展「' + t + '」！' + (input.highlights || '现场氛围热烈、反响良好！') };
    }
    return {
      ok: true, engine: 'local', format: input.format || 'official',
      title: input.format === 'wechat' ? ('直击现场｜「' + t + '」圆满举行！') : ('学院顺利开展「' + t + '」'),
      subtitle: input.format === 'wechat' ? (org + ' · ' + (input.scene || '专题报道')) : '',
      content: dt + '，由' + org + '组织的「' + t + '」在' + loc + '顺利举行。' + (input.attendees ? (input.attendees + '出席活动，') : '') + (input.headcount ? ('共 ' + input.headcount + ' 参与。') : '') + '\n\n' + (input.highlights || '活动紧扣育人主题有序推进，现场互动热烈、反响良好。') + (input.quotes ? ('\n\n活动中强调：“' + input.quotes + '”') : '') + '\n\n下一步，学院将持续总结经验，助力广大学子全面成长成才。'
    };
  }

  window.submitGenerateNewsAction = function(){
    var g = function(id){ return (document.getElementById(id) && document.getElementById(id).value || '').trim(); };
    var actId = g('nwNewActSel');
    var act = actId ? activities.find(function(x){ return x.id === actId; }) : null;
    var input = {
      activityTitle: g('nwNewTitle') || '学院专项活动',
      format: g('nwNewFmt') || 'official',
      scene: g('nwNewScene') || '其他宣传',
      eventDate: g('nwNewDate') || todayStr(),
      location: g('nwNewLoc'),
      organizer: g('nwNewOrg') || '学院学生工作办公室',
      audience: (act && act.audience) || '本科生同学',
      headcount: g('nwNewCnt'),
      attendees: g('nwNewAtt'),
      highlights: g('nwNewHl'),
      quotes: g('nwNewQuote')
    };
    var preferAi = !!(document.getElementById('nwNewPreferAi') && document.getElementById('nwNewPreferAi').checked);

    var finish = function(res){
      if(!res || !res.ok){ closeModal(); toast('生成失败：' + ((res && res.error) || '')); return; }
      var art = normalizeNewsArticle({
        title: res.title,
        subtitle: res.subtitle || '',
        format: res.format || input.format,
        scene: input.scene,
        mainCat: (act && act.mainCat) || '班级',
        linkedActId: actId,
        dept: input.organizer,
        eventDate: input.eventDate,
        content: res.content || '',
        credits: { writer: (state.profile && state.profile.name) || '' }
      });
      window.newsArticles.unshift(art);
      _newsUi.activeId = art.id;
      _newsUi.subTab = 'editor';
      _newsUi.toolTab = 'audit';
      _newsUi.lastPrivacyReport = res.privacyReport || null;
      closeModal();
      window.scheduleSave(true);
      renderWB();
      window.runNewsAuditAction(art.id, true);
      toast(res.aiError ? res.aiError : ('✨ 新闻稿已生成（' + (res.engine || 'local') + '）！已自动执行三审排雷'));
    };

    if(window.wbDesktop && window.wbDesktop.generateNewsArticle){
      openModal('✨ 正在智能撰稿…', '<div class="empty-hint" style="padding:26px">正在组织活动素材与规范公文结构，请稍候…</div>');
      window.wbDesktop.generateNewsArticle(input, preferAi).then(finish).catch(function(e){ closeModal(); toast('撰稿异常：' + String(e)); });
      return;
    }
    finish(buildLocalNewsFallbackBrowser(input));
  };

  window.openConvertFormatModal = function(artId){
    var a = window.newsArticles.find(function(x){ return x.id === artId; }); if(!a) return;
    openModal('🔄 一稿四变 · 跨平台口径转换',
      '<div style="font-size:12.5px;color:var(--ink2);margin-bottom:10px">将当前稿件一键改写为另一平台风格，<b>原口径内容完整保留</b>，随时可在上方标签栏切换对比：</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
        NEWS_FORMATS.map(function(f){
          return '<button class="onboard-step" style="cursor:pointer;text-align:left" onclick="closeModal();polishNewsAction(\'' + a.id + '\',\'convert\',\'' + f.id + '\')">' +
            '<b style="font-size:13.5px">' + f.label + '</b><span style="font-size:11.5px;color:var(--ink2)">一键生成「' + f.short + '」版本</span></button>';
        }).join('') +
      '</div>' +
      '<div class="mfoot"><button class="btn btn-gho" onclick="closeModal()">取消</button></div>'
    );
  };

  window.polishNewsAction = function(artId, mode, targetFormat, extraHint){
    var a = window.newsArticles.find(function(x){ return x.id === artId; }); if(!a) return;
    var tgt = targetFormat || a.format;
    if(!window.wbDesktop || !window.wbDesktop.polishNewsArticle){
      if(mode === 'convert'){
        var fb = buildLocalNewsFallbackBrowser({ activityTitle: a.title, scene: a.scene, format: tgt, eventDate: a.eventDate, highlights: a.content });
        a.variants = a.variants || {};
        a.variants[a.format] = { title: a.title, subtitle: a.subtitle, content: a.content };
        a.format = tgt; a.title = fb.title; a.subtitle = fb.subtitle; a.content = fb.content;
        a.variants[tgt] = { title: a.title, subtitle: a.subtitle, content: a.content };
        window.scheduleSave(true); renderWB(); toast('✓ 已在本地生成新口径版本');
      } else {
        toast('AI 深度润色仅在桌面端可用');
      }
      return;
    }
    toast('⏳ 正在处理稿件…');
    window.wbDesktop.polishNewsArticle(a, mode, tgt, extraHint || '').then(function(res){
      if(!res || !res.ok){ toast((res && res.error) || '处理失败'); return; }
      a.variants = a.variants || {};
      a.variants[a.format] = { title: a.title, subtitle: a.subtitle, content: a.content };
      a.format = res.format || tgt;
      a.title = res.title || a.title;
      a.subtitle = res.subtitle || '';
      a.content = res.content || a.content;
      a.variants[a.format] = { title: a.title, subtitle: a.subtitle, content: a.content };
      _newsUi.lastPrivacyReport = res.privacyReport || null;
      window.scheduleSave(true);
      renderWB();
      window.runNewsAuditAction(a.id, true);
      toast(res.aiError ? res.aiError : '✨ 已完成优化更新！');
    });
  };

  /* ---- Audit & 1-Click Auto-Fix ---- */
  function runBrowserLocalAuditFallback(art){
    var txt = (art.title || '') + '\n' + (art.content || '');
    var issues = [];
    [['再接再励','再接再厉'], ['融汇贯通','融会贯通'], ['一如继往','一如既往'], ['坐无虚席','座无虚席'], ['截止目前','截至目前']].forEach(function(p, i){
      if(txt.indexOf(p[0]) >= 0) issues.push({ id: 'ba_' + i, level: 'red', category: '错别字', title: '错别字：「' + p[0] + '」→「' + p[1] + '」', detail: '建议一键修正为规范写法', wrongText: p[0], fixText: p[1] });
    });
    var red = issues.filter(function(x){ return x.level === 'red'; }).length;
    return { ok: true, score: Math.max(0, 100 - red * 22), level: red ? 'red' : 'green', counts: { red: red, yellow: 0, info: 0 }, charCount: String(art.content || '').replace(/\s+/g, '').length, issues: issues };
  }

  window.runNewsAuditAction = function(artId, silent){
    var a = window.newsArticles.find(function(x){ return x.id === artId; }); if(!a) return;
    _newsUi.toolTab = 'audit';
    var onRes = function(res){
      if(!res || !res.ok) return;
      _newsUi.auditResult = { artId: a.id, data: res };
      renderWB();
      if(!silent){
        toast('🛡 三审排雷完成：' + res.score + ' 分（红线 ' + res.counts.red + ' · 提醒 ' + res.counts.yellow + '）');
      }
    };
    if(window.wbDesktop && window.wbDesktop.auditNewsArticle){
      window.wbDesktop.auditNewsArticle(a, window.newsLeaders, students).then(onRes);
      return;
    }
    onRes(runBrowserLocalAuditFallback(a));
  };

  window.applyNewsQuickFix = function(artId, issueIdx){
    var a = window.newsArticles.find(function(x){ return x.id === artId; });
    var ar = _newsUi.auditResult && _newsUi.auditResult.artId === artId ? _newsUi.auditResult.data : null;
    if(!a || !ar || !ar.issues[issueIdx]) return;
    var iss = ar.issues[issueIdx];
    if(!iss.wrongText || !iss.fixText) return;
    a.title = String(a.title || '').split(iss.wrongText).join(iss.fixText);
    a.subtitle = String(a.subtitle || '').split(iss.wrongText).join(iss.fixText);
    a.content = String(a.content || '').split(iss.wrongText).join(iss.fixText);
    a.variants = a.variants || {};
    a.variants[a.format] = { title: a.title, subtitle: a.subtitle, content: a.content };
    window.scheduleSave(false);
    toast('⚡ 已修正：「' + iss.wrongText + '」→「' + iss.fixText + '」');
    window.runNewsAuditAction(artId, true);
  };

  window.openAddReviewLogModal = function(artId){
    var a = window.newsArticles.find(function(x){ return x.id === artId; }); if(!a) return;
    openModal('📝 记录「三审三校」审稿意见',
      '<div class="fgrid">' +
        '<div class="fitem full"><label>审稿环节</label><select class="sel" id="nwRlStage"><option>一审意见</option><option>二审意见</option><option>三审定稿意见</option><option>宣传部退改意见</option></select></div>' +
        '<div class="fitem full"><label>意见详情</label><textarea class="txta" id="nwRlNote" rows="3" placeholder="例如：已核对领导职务与日期，替换第2张合影原图后通过一审。"></textarea></div>' +
      '</div>' +
      '<div class="mfoot"><button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="saveNewsReviewLog(\'' + a.id + '\')">保存留痕</button></div>'
    );
  };

  window.saveNewsReviewLog = function(artId){
    var a = window.newsArticles.find(function(x){ return x.id === artId; }); if(!a) return;
    var stage = (document.getElementById('nwRlStage') && document.getElementById('nwRlStage').value) || '一审意见';
    var note = (document.getElementById('nwRlNote') && document.getElementById('nwRlNote').value || '').trim();
    if(!note){ toast('请输入审稿意见'); return; }
    a.reviewLog = a.reviewLog || [];
    a.reviewLog.unshift({ time: todayStr() + ' ' + new Date().toTimeString().slice(0, 5), stage: stage, note: note });
    closeModal();
    window.scheduleSave(true);
    renderWB();
    toast('✓ 已登记审稿留痕');
  };

  /* ---- Clone Last Year's Article for This Year ---- */
  window.cloneNewsForNewYearModal = function(artId){
    var old = window.newsArticles.find(function(x){ return x.id === artId; }); if(!old) return;
    var thisYr = String(new Date().getFullYear());
    var oldYr = String(old.eventDate || '').slice(0, 4) || String(Number(thisYr) - 1);
    openModal('♻️ 照往年定稿写今年新版',
      '<div class="note-bar" style="margin-top:0;margin-bottom:10px">参照往年高水准稿件「<b>' + esc(old.title) + '</b>」一键复刻今年新版：自动更新年份与日期，也可填入今年新变化让 AI 智能重写！</div>' +
      '<div class="fgrid">' +
        '<div class="fitem"><label>今年活动日期</label><input type="date" class="inp" id="nwClDate" value="' + todayStr() + '"></div>' +
        '<div class="fitem"><label>今年新标题（可微调）</label><input class="inp" id="nwClTitle" value="' + esc(old.title.split(oldYr).join(thisYr)) + '"></div>' +
        '<div class="fitem full"><label>今年新亮点 / 人数 / 地点变化（可选）</label><textarea class="txta" id="nwClHint" rows="3" placeholder="例如：今年地点改在大学生活动中心，参与人数增加到320人，新增了优秀学长面对面答疑环节…"></textarea></div>' +
      '</div>' +
      '<div class="mfoot">' +
        '<button class="btn btn-gho" onclick="closeModal()">取消</button>' +
        '<button class="btn btn-soft" onclick="runCloneNewsAction(\'' + old.id + '\',false)">⚡ 本地快速克隆替换年份</button>' +
        '<button class="btn btn-pri dt-only" onclick="runCloneNewsAction(\'' + old.id + '\',true)">✨ AI 参照旧稿重写今年版</button>' +
      '</div>'
    );
  };

  window.runCloneNewsAction = function(oldId, useAi){
    var old = window.newsArticles.find(function(x){ return x.id === oldId; }); if(!old) return;
    var newDate = (document.getElementById('nwClDate') && document.getElementById('nwClDate').value) || todayStr();
    var newTitle = (document.getElementById('nwClTitle') && document.getElementById('nwClTitle').value.trim()) || old.title;
    var hint = (document.getElementById('nwClHint') && document.getElementById('nwClHint').value.trim()) || '';
    var oldYr = String(old.eventDate || '').slice(0, 4);
    var newYr = newDate.slice(0, 4);

    var clonedContent = oldYr && oldYr !== newYr ? String(old.content || '').split(oldYr).join(newYr) : String(old.content || '');
    var fresh = normalizeNewsArticle({
      title: newTitle,
      subtitle: old.subtitle,
      format: old.format,
      scene: old.scene,
      mainCat: old.mainCat,
      dept: old.dept,
      eventDate: newDate,
      status: 'draft',
      channel: '未定',
      content: clonedContent,
      credits: Object.assign({}, old.credits, { writer: (state.profile && state.profile.name) || old.credits.writer || '' }),
      wxSkin: old.wxSkin
    });
    window.newsArticles.unshift(fresh);
    _newsUi.activeId = fresh.id;
    _newsUi.subTab = 'editor';
    closeModal();
    window.scheduleSave(true);
    renderWB();
    if(useAi && window.wbDesktop && window.wbDesktop.polishNewsArticle){
      window.polishNewsAction(fresh.id, 'clone_year', fresh.format, '今年日期：' + newDate + '，新标题：' + newTitle + (hint ? ('，今年新变化：' + hint) : ''));
    } else {
      toast('♻️ 已基于往年定稿克隆今年新版！请核对修改日期与具体数据');
    }
  };

  /* ======================== 3. PHOTO COMPRESSOR, MOSAIC BLUR & WATERMARK CANVAS ======================== */
  function compressImageDataUrl(srcDataUrl, maxW, crop169){
    return new Promise(function(resolve, reject){
      var img = new Image();
      img.onload = function(){
        var sw = img.naturalWidth || img.width;
        var sh = img.naturalHeight || img.height;
        var sx = 0, sy = 0, cw = sw, ch = sh;
        if(crop169 && sw > 0 && sh > 0){
          var targetRatio = 16 / 9;
          var curRatio = sw / sh;
          if(curRatio > targetRatio){
            cw = Math.round(sh * targetRatio);
            sx = Math.round((sw - cw) / 2);
          } else {
            ch = Math.round(sw / targetRatio);
            sy = Math.round((sh - ch) / 2);
          }
        }
        var scale = Math.min(1, (maxW || 1080) / (cw || 1));
        var dw = Math.max(1, Math.round(cw * scale));
        var dh = Math.max(1, Math.round(ch * scale));
        var cv = document.createElement('canvas');
        cv.width = dw; cv.height = dh;
        var ctx = cv.getContext('2d');
        ctx.drawImage(img, sx, sy, cw, ch, 0, 0, dw, dh);
        var outUrl = cv.toDataURL('image/jpeg', 0.84);
        var approxBytes = Math.round((outUrl.length - 23) * 0.75);
        resolve({ dataUrl: outUrl, width: dw, height: dh, size: approxBytes });
      };
      img.onerror = function(){ reject(new Error('图片解码失败')); };
      img.src = srcDataUrl;
    });
  }

  window.pickNewsPhotosAction = function(artId){
    var a = window.newsArticles.find(function(x){ return x.id === artId; }); if(!a) return;
    var crop169 = !!(document.getElementById('nwCrop169Chk') && document.getElementById('nwCrop169Chk').checked);

    var ingestItems = function(items){
      if(!items || !items.length) return;
      toast('🖼 正在自动压缩瘦身 ' + items.length + ' 张现场照片…');
      Promise.all(items.map(function(it){
        return compressImageDataUrl(it.dataUrl, 1080, crop169).then(function(comp){
          if(window.wbDesktop && window.wbDesktop.saveNewsImage){
            return window.wbDesktop.saveNewsImage(comp.dataUrl, it.name).then(function(saved){
              if(!saved || !saved.ok) return null;
              _newsUi.imgCache[saved.relPath] = comp.dataUrl;
              return { id: uid('np'), relPath: saved.relPath, origName: it.name, size: saved.size, caption: '' };
            });
          }
          return { id: uid('np'), relPath: '', dataUrl: comp.dataUrl, origName: it.name, size: comp.size, caption: '' };
        }).catch(function(){ return null; });
      })).then(function(added){
        var valid = added.filter(Boolean);
        a.images = (a.images || []).concat(valid);
        window.scheduleSave(true);
        renderWB();
        toast('✓ 已添加并自动压缩 ' + valid.length + ' 张现场照片！');
      });
    };

    if(window.wbDesktop && window.wbDesktop.pickNewsImages){
      window.wbDesktop.pickNewsImages().then(function(r){
        if(r && r.ok && r.items) ingestItems(r.items);
      });
      return;
    }
    var inp = document.getElementById('v104NewsPhotoIn');
    if(!inp){
      inp = document.createElement('input');
      inp.type = 'file'; inp.id = 'v104NewsPhotoIn'; inp.multiple = true; inp.accept = 'image/*'; inp.style.display = 'none';
      document.body.appendChild(inp);
    }
    inp.onchange = function(){
      var files = Array.prototype.slice.call(inp.files || []).slice(0, 10);
      Promise.all(files.map(function(f){
        return new Promise(function(res){
          var rd = new FileReader();
          rd.onload = function(){ res({ name: f.name, dataUrl: rd.result }); };
          rd.onerror = function(){ res(null); };
          rd.readAsDataURL(f);
        });
      })).then(function(arr){ ingestItems(arr.filter(Boolean)); });
      inp.value = '';
    };
    inp.click();
  };

  window.updateNewsPhotoCaption = function(artId, idx, val){
    var a = window.newsArticles.find(function(x){ return x.id === artId; });
    if(!a || !a.images || !a.images[idx]) return;
    a.images[idx].caption = val;
    window.scheduleSave(false);
  };
  window.moveNewsPhoto = function(artId, idx, delta){
    var a = window.newsArticles.find(function(x){ return x.id === artId; });
    if(!a || !a.images) return;
    var to = idx + delta;
    if(to < 0 || to >= a.images.length) return;
    var tmp = a.images[idx]; a.images[idx] = a.images[to]; a.images[to] = tmp;
    window.scheduleSave(true); renderWB();
  };
  window.removeNewsPhoto = function(artId, idx){
    var a = window.newsArticles.find(function(x){ return x.id === artId; });
    if(!a || !a.images || !a.images[idx]) return;
    var rm = a.images.splice(idx, 1)[0];
    if(rm && rm.relPath && window.wbDesktop && window.wbDesktop.deleteNewsImage){
      window.wbDesktop.deleteNewsImage(rm.relPath).catch(function(){});
    }
    window.scheduleSave(true); renderWB();
    toast('已移除该配图');
  };
  window.insertImageTagInBody = function(num){
    var ta = document.getElementById('nwBodyTa');
    var cur = getActiveArticle();
    if(!cur) return;
    var tag = '\n\n[图' + num + ']\n\n';
    if(ta){
      var s = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
      ta.value = ta.value.slice(0, s) + tag + ta.value.slice(s);
      window.updateNewsField(cur.id, 'content', ta.value, true);
      ta.focus();
      toast('已在正文光标处插入 [图' + num + '] 位置标记');
    }
  };

  /* ---- Interactive Mosaic Blur & College Watermark Canvas Modal ---- */
  var _mosaicState = null;

  window.openMosaicEditorModal = function(artId, idx){
    var a = window.newsArticles.find(function(x){ return x.id === artId; });
    if(!a || !a.images || !a.images[idx]) return;
    var src = ensureImgLoaded(a.images[idx]);
    if(!src){ toast('图片正在加载，请稍候 1 秒重试'); return; }

    openModal('🎨 现场照片打码 & 学院文字水印',
      '<div class="toolrow" style="margin-bottom:9px;justify-content:space-between">' +
        '<div style="display:flex;gap:7px;align-items:center;flex-wrap:wrap">' +
          '<span style="font-size:12px;font-weight:600">🖌 鼠标涂抹打马赛克：</span>' +
          '<select class="sel sel-sm" id="v104BrushSize"><option value="24">细笔刷</option><option value="40" selected>中笔刷</option><option value="64">粗笔刷</option></select>' +
          '<button class="btn btn-gho btn-xs" onclick="undoMosaicStroke()">↩ 撤销上一步</button>' +
        '</div>' +
        '<div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap">' +
          '<input class="inp inp-sm" id="v104WmText" style="width:165px" placeholder="水印如：XX学院学生会" value="' + esc((a.dept || '学院学生工作办公室')) + '">' +
          '<button class="btn btn-soft btn-xs" onclick="stampMosaicWatermark()">💧 印上右下角水印</button>' +
        '</div>' +
      '</div>' +
      '<div class="mosaic-stage-wrap"><canvas id="v104MosaicCanvas"></canvas></div>' +
      '<div style="font-size:11.5px;color:var(--ink3);margin-top:6px">提示：按住鼠标左键在黑板字、手机号、车牌或特定人脸处轻轻涂抹，即可实时打上马赛克保护隐私！</div>' +
      '<div class="mfoot">' +
        '<button class="btn btn-gho" onclick="closeModal()">取消</button>' +
        '<button class="btn btn-pri" onclick="saveMosaicEditedPhoto(\'' + artId + '\',' + idx + ')">✓ 保存处理后的配图</button>' +
      '</div>',
      true
    );

    setTimeout(function(){
      var cv = document.getElementById('v104MosaicCanvas');
      if(!cv) return;
      var ctx = cv.getContext('2d', { willReadFrequently: true });
      var img = new Image();
      img.onload = function(){
        cv.width = img.naturalWidth || img.width;
        cv.height = img.naturalHeight || img.height;
        ctx.drawImage(img, 0, 0);
        _mosaicState = { cv: cv, ctx: ctx, drawing: false, history: [ctx.getImageData(0, 0, cv.width, cv.height)] };

        var getPos = function(ev){
          var r = cv.getBoundingClientRect();
          var cx = ev.touches ? ev.touches[0].clientX : ev.clientX;
          var cy = ev.touches ? ev.touches[0].clientY : ev.clientY;
          return {
            x: Math.round((cx - r.left) * (cv.width / (r.width || 1))),
            y: Math.round((cy - r.top) * (cv.height / (r.height || 1)))
          };
        };
        var applyMosaicAt = function(x, y){
          var radius = Number((document.getElementById('v104BrushSize') && document.getElementById('v104BrushSize').value) || 40);
          var block = Math.max(10, Math.round(cv.width / 75));
          var x0 = Math.max(0, Math.floor((x - radius) / block) * block);
          var y0 = Math.max(0, Math.floor((y - radius) / block) * block);
          var x1 = Math.min(cv.width, x + radius);
          var y1 = Math.min(cv.height, y + radius);
          for(var by = y0; by < y1; by += block){
            for(var bx = x0; bx < x1; bx += block){
              var bw = Math.min(block, cv.width - bx);
              var bh = Math.min(block, cv.height - by);
              if(bw <= 0 || bh <= 0) continue;
              var px = ctx.getImageData(bx + Math.floor(bw / 2), by + Math.floor(bh / 2), 1, 1).data;
              ctx.fillStyle = 'rgb(' + px[0] + ',' + px[1] + ',' + px[2] + ')';
              ctx.fillRect(bx, by, bw, bh);
            }
          }
        };
        var startDraw = function(ev){
          ev.preventDefault();
          _mosaicState.drawing = true;
          if(_mosaicState.history.length > 15) _mosaicState.history.shift();
          _mosaicState.history.push(ctx.getImageData(0, 0, cv.width, cv.height));
          var p = getPos(ev);
          applyMosaicAt(p.x, p.y);
        };
        var moveDraw = function(ev){
          if(!_mosaicState || !_mosaicState.drawing) return;
          ev.preventDefault();
          var p = getPos(ev);
          applyMosaicAt(p.x, p.y);
        };
        var stopDraw = function(){ if(_mosaicState) _mosaicState.drawing = false; };
        cv.onmousedown = startDraw; cv.onmousemove = moveDraw; window.addEventListener('mouseup', stopDraw, { once: false });
        cv.ontouchstart = startDraw; cv.ontouchmove = moveDraw; cv.ontouchend = stopDraw;
      };
      img.src = src;
    }, 30);
  };

  window.undoMosaicStroke = function(){
    if(!_mosaicState || _mosaicState.history.length <= 1){ toast('已经是最原始图片状态'); return; }
    var prev = _mosaicState.history.pop();
    _mosaicState.ctx.putImageData(prev, 0, 0);
  };

  window.stampMosaicWatermark = function(){
    if(!_mosaicState) return;
    var txt = (document.getElementById('v104WmText') && document.getElementById('v104WmText').value || '').trim();
    if(!txt){ toast('请输入水印文字'); return; }
    var cv = _mosaicState.cv, ctx = _mosaicState.ctx;
    _mosaicState.history.push(ctx.getImageData(0, 0, cv.width, cv.height));
    var fs = Math.max(16, Math.round(cv.width * 0.026));
    ctx.save();
    ctx.font = '600 ' + fs + 'px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = 'rgba(255,255,255,0.84)';
    ctx.fillText(txt, cv.width - Math.round(fs * 0.9), cv.height - Math.round(fs * 0.7));
    ctx.restore();
    toast('💧 已印上学院文字水印（不满意可点撤销）');
  };

  window.saveMosaicEditedPhoto = function(artId, idx){
    var a = window.newsArticles.find(function(x){ return x.id === artId; });
    if(!a || !a.images || !a.images[idx] || !_mosaicState) return;
    var outUrl = _mosaicState.cv.toDataURL('image/jpeg', 0.86);
    var oldRel = a.images[idx].relPath;
    if(window.wbDesktop && window.wbDesktop.saveNewsImage){
      window.wbDesktop.saveNewsImage(outUrl, a.images[idx].origName).then(function(saved){
        if(!saved || !saved.ok){ toast('保存图片失败'); return; }
        _newsUi.imgCache[saved.relPath] = outUrl;
        a.images[idx].relPath = saved.relPath;
        a.images[idx].size = saved.size;
        if(oldRel && oldRel !== saved.relPath && window.wbDesktop.deleteNewsImage){
          window.wbDesktop.deleteNewsImage(oldRel).catch(function(){});
        }
        closeModal();
        window.scheduleSave(true);
        renderWB();
        toast('✓ 打码/水印配图已保存更新！');
      });
      return;
    }
    a.images[idx].dataUrl = outUrl;
    closeModal();
    window.scheduleSave(true);
    renderWB();
    toast('✓ 处理后的配图已保存');
  };

  /* ======================== 4. WECHAT COPY, .DOCX EXPORT, PHRASES & LEADERS ======================== */
  window.getActiveNewsPlainText = function(){
    var cur = getActiveArticle();
    if(!cur) return '';
    var c = cur.credits || {};
    var cr = [c.writer ? '文字：' + c.writer : '', c.photo ? '图片：' + c.photo : '', c.editor ? '排版：' + c.editor : '', c.reviewer1 ? '一审：' + c.reviewer1 : '', c.reviewer2 ? '二审：' + c.reviewer2 : '', c.reviewer3 ? '三审：' + c.reviewer3 : ''].filter(Boolean).join(' ｜ ');
    return cur.title + (cur.subtitle ? ('\n' + cur.subtitle) : '') + '\n\n' + cur.content + (cr ? ('\n\n' + cr) : '');
  };

  window.copyWeChatFormattedAction = function(artId){
    var a = window.newsArticles.find(function(x){ return x.id === artId; }); if(!a) return;
    var html = buildWeChatArticleHtml(a);
    var plain = window.getActiveNewsPlainText();
    var fallbackExecCopy = function(){
      var div = document.createElement('div');
      div.style.cssText = 'position:fixed;left:-9999px;top:0;background:#fff;color:#222';
      div.innerHTML = html;
      document.body.appendChild(div);
      var range = document.createRange();
      range.selectNodeContents(div);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      var ok = false;
      try{ ok = document.execCommand('copy'); }catch(e){}
      sel.removeAllRanges();
      document.body.removeChild(div);
      toast(ok ? '💬 已复制带精美排版的富文本，请直接 Ctrl/Cmd+V 粘贴到微信公众号后台！' : '已复制纯文本，请粘贴到编辑器');
    };
    if(navigator.clipboard && typeof window.ClipboardItem === 'function'){
      try{
        var item = new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([plain], { type: 'text/plain' })
        });
        navigator.clipboard.write([item]).then(function(){
          toast('💬 已复制带精美排版的微信公众号富文本！直接 Ctrl/Cmd+V 粘贴进微信公众平台即可');
        }).catch(fallbackExecCopy);
        return;
      }catch(e){}
    }
    fallbackExecCopy();
  };

  window.exportNewsDocxAction = function(artId){
    var a = window.newsArticles.find(function(x){ return x.id === artId; }); if(!a) return;
    if(!window.wbDesktop || !window.wbDesktop.exportNewsDocx){
      toast('原生含图规范 Word (.docx) 导出仅在桌面端可用');
      return;
    }
    window.wbDesktop.exportNewsDocx(a).then(function(r){
      if(r && r.ok) toast('📄 已导出规范公文 Word (.docx)：' + r.path);
      else if(r && !r.canceled) toast('导出失败：' + (r.error || ''));
    });
  };

  window.openInsertPhraseModal = function(artId){
    var all = window.newsPhrases.map(function(p){ return Object.assign({ custom: true }, p); }).concat(BUILTIN_PHRASES);
    openModal('💎 一键插入高校宣传金句与升华段落',
      '<div style="max-height:420px;overflow-y:auto" class="phrase-chip-grid">' +
        all.map(function(p){
          return '<div class="phrase-card">' +
            '<div style="display:flex;justify-content:space-between;align-items:center"><span class="src-tag src-auto">' + esc(p.cat) + '</span>' +
              '<button class="btn btn-pri btn-xs" onclick="insertPhraseIntoNews(' + jsArg(artId) + ',' + jsArg(p.text) + ')">+ 插入正文</button></div>' +
            '<div style="font-size:12px;color:var(--ink2);line-height:1.55">' + esc(p.text) + '</div>' +
          '</div>';
        }).join('') +
      '</div><div class="mfoot"><button class="btn btn-gho" onclick="closeModal()">关闭</button></div>',
      true
    );
  };

  window.insertPhraseIntoNews = function(artId, text){
    var a = window.newsArticles.find(function(x){ return x.id === artId; }); if(!a) return;
    a.content = (a.content ? (a.content.trim() + '\n\n') : '') + text;
    a.variants = a.variants || {};
    a.variants[a.format] = { title: a.title, subtitle: a.subtitle, content: a.content };
    closeModal();
    window.scheduleSave(false);
    renderWB();
    toast('💎 已将金句插入正文末尾');
  };

  /* ---- Leaders & Phrases CRUD ---- */
  window.openLeaderFormModal = function(id){
    var cur = id ? window.newsLeaders.find(function(x){ return x.id === id; }) : null;
    openModal(cur ? '编辑领导/老师标准名录' : '添加到《学院领导标准职务名录》',
      '<div class="fgrid">' +
        '<div class="fitem"><label>标准姓名 *</label><input class="inp" id="nwLdName" value="' + esc(cur ? cur.name : '') + '" placeholder="如：张明远"></div>' +
        '<div class="fitem"><label>标准职务 *</label><input class="inp" id="nwLdTitle" value="' + esc(cur ? cur.title : '') + '" placeholder="如：学院党委副书记"></div>' +
        '<div class="fitem"><label>出场排序号（越小越靠前）</label><input type="number" class="inp" id="nwLdRank" value="' + esc(cur ? cur.rank : (window.newsLeaders.length + 1)) + '"></div>' +
        '<div class="fitem"><label>易写错别称（逗号隔开，可选）</label><input class="inp" id="nwLdAlias" value="' + esc(cur ? cur.aliases : '') + '" placeholder="如：张明园,张铭远"></div>' +
      '</div>' +
      '<div class="mfoot"><button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="saveNewsLeaderAction(' + jsArg(id || '') + ')">保存</button></div>'
    );
  };

  window.saveNewsLeaderAction = function(id){
    var name = (document.getElementById('nwLdName') && document.getElementById('nwLdName').value || '').trim();
    var title = (document.getElementById('nwLdTitle') && document.getElementById('nwLdTitle').value || '').trim();
    var rank = Number((document.getElementById('nwLdRank') && document.getElementById('nwLdRank').value) || 99);
    var aliases = (document.getElementById('nwLdAlias') && document.getElementById('nwLdAlias').value || '').trim();
    if(!name || !title){ toast('请填写标准姓名和职务'); return; }
    if(id){
      var hit = window.newsLeaders.find(function(x){ return x.id === id; });
      if(hit){ hit.name = name; hit.title = title; hit.rank = rank; hit.aliases = aliases; }
    } else {
      window.newsLeaders.push({ id: uid('ld'), name: name, title: title, rank: rank, aliases: aliases });
    }
    closeModal();
    window.scheduleSave(true);
    renderWB();
    toast('✓ 已更新学院领导标准名录');
  };

  window.deleteNewsLeader = function(id){
    window.newsLeaders = window.newsLeaders.filter(function(x){ return x.id !== id; });
    window.scheduleSave(true); renderWB(); toast('已移除该名录项');
  };

  window.openAddPhraseModal = function(){
    openModal('💎 收藏我的宣传好句子',
      '<div class="fgrid">' +
        '<div class="fitem full"><label>分类</label><select class="sel" id="nwPhCat"><option>开头导语</option><option>过程描写</option><option>领导寄语</option><option>育人升华</option><option>结尾展望</option></select></div>' +
        '<div class="fitem full"><label>句子内容 *</label><textarea class="txta" id="nwPhTxt" rows="3" placeholder="粘贴平时在学校官微或文件里看到的好句子…"></textarea></div>' +
      '</div>' +
      '<div class="mfoot"><button class="btn btn-gho" onclick="closeModal()">取消</button><button class="btn btn-pri" onclick="saveNewsPhraseAction()">收藏进语料库</button></div>'
    );
  };
  window.saveNewsPhraseAction = function(){
    var cat = (document.getElementById('nwPhCat') && document.getElementById('nwPhCat').value) || '育人升华';
    var text = (document.getElementById('nwPhTxt') && document.getElementById('nwPhTxt').value || '').trim();
    if(!text){ toast('请输入句子内容'); return; }
    window.newsPhrases.unshift({ id: uid('ph'), cat: cat, text: text });
    closeModal(); window.scheduleSave(true); renderWB(); toast('💎 已收藏进金句语料库');
  };
  window.deleteNewsPhrase = function(id){
    window.newsPhrases = window.newsPhrases.filter(function(x){ return x.id !== id; });
    window.scheduleSave(true); renderWB();
  };

  /* ---- Soft Delete into 30-Day Trash + 5s Undo ---- */
  window.deleteNewsArticle = function(id){
    var item = window.newsArticles.find(function(x){ return x.id === id; }); if(!item) return;
    window.newsArticles = window.newsArticles.filter(function(x){ return x.id !== id; });
    if(_newsUi.activeId === id) _newsUi.activeId = (window.newsArticles[0] && window.newsArticles[0].id) || '';
    if(typeof window.softDeleteItem === 'function'){
      var tid = window.softDeleteItem('newsArticle', item.title || '新闻稿', item);
      window.scheduleSave(false);
      renderWB();
      window.showUndoToast('已删除新闻稿「' + (item.title || '').slice(0, 14) + '」', function(){ window.restoreTrashItem(tid); });
    } else {
      window.scheduleSave(false); renderWB(); toast('已删除新闻稿');
    }
  };

  window.exportNewsLedgerXlsx = function(){
    if(!window.newsArticles.length){ toast('暂无新闻稿可导出'); return; }
    var headers = ['学期', '日期', '大类', '宣传场景', '新闻标题', '发布渠道', '当前状态', '所属部门', '撰稿', '摄影', '排版', '一审', '二审', '三审', '发稿链接'];
    var rows = window.newsArticles.map(function(a){
      var c = a.credits || {};
      return [a.semester || '', a.eventDate || '', a.mainCat || '', a.scene || '', a.title || '', a.channel || '', statusLabel(a.status), a.dept || '', c.writer || '', c.photo || '', c.editor || '', c.reviewer1 || '', c.reviewer2 || '', c.reviewer3 || '', a.publishUrl || ''];
    });
    var st = window.computeNewsStats('全部');
    var sumRows = Object.keys(st.byChannel).map(function(ch){ return [ch, String(st.byChannel[ch])]; });
    window.exportXlsxFile('学院新闻宣传发稿考核台账-' + todayStr() + '.xlsx', [
      { name: '新闻发稿总台账', headers: headers, rows: rows },
      { name: '渠道发稿统计', headers: ['发布渠道', '发稿篇数'], rows: sumRows }
    ]);
  };

  /* ======================== 5. HOOKS: PERSISTENCE, TRASH RESTORE, DEBRIEF & AI COPILOT ======================== */
  var _origCollect = window.collectState;
  if(typeof _origCollect === 'function'){
    window.collectState = function(){
      var obj = _origCollect();
      obj.newsArticles = window.newsArticles;
      obj.newsLeaders = window.newsLeaders;
      obj.newsPhrases = window.newsPhrases;
      return obj;
    };
  }

  var _origApply = window.applyStored;
  if(typeof _origApply === 'function'){
    window.applyStored = function(d){
      _origApply(d);
      if(d && typeof d === 'object'){
        if(Array.isArray(d.newsArticles)) window.newsArticles = d.newsArticles.map(normalizeNewsArticle);
        if(Array.isArray(d.newsLeaders)) window.newsLeaders = d.newsLeaders;
        if(Array.isArray(d.newsPhrases)) window.newsPhrases = d.newsPhrases;
      }
      // Auto-upgrade existing users' selected boards to include 'news' on v1.0.4
      if(state && Array.isArray(state.selected) && state.selected.indexOf('news') < 0 && (!d || !d.version || d.version < 7)){
        var hIdx = state.selected.indexOf('history');
        if(hIdx >= 0) state.selected.splice(hIdx, 0, 'news');
        else state.selected.push('news');
      }
    };
  }

  // Support restoring deleted newsArticle from 30-day Trash
  var _origRestoreTrash = window.restoreTrashItem;
  if(typeof _origRestoreTrash === 'function'){
    window.restoreTrashItem = function(trashId, fromModal){
      var hit = (window.trashItems || []).find(function(x){ return x.id === trashId && x.kind === 'newsArticle'; });
      if(hit){
        window.trashItems = window.trashItems.filter(function(x){ return x.id !== trashId; });
        var rest = normalizeNewsArticle(hit.item);
        window.newsArticles.unshift(rest);
        _newsUi.activeId = rest.id;
        window.updateTrashBadge();
        renderWB();
        window.scheduleSave(false);
        if(fromModal) window.openTrashModal();
        toast('↩ 已还原新闻稿：' + rest.title);
        return true;
      }
      return _origRestoreTrash(trashId, fromModal);
    };
  }

  // Merge Newsroom Publishing Stats automatically into Semester Debrief Report!
  var _origBuildDebrief = window.buildDebriefStats;
  if(typeof _origBuildDebrief === 'function'){
    window.buildDebriefStats = function(semFilter){
      var st = _origBuildDebrief(semFilter);
      var ns = window.computeNewsStats(semFilter);
      st.newsTotal = ns.total;
      st.newsPublished = ns.published;
      st.newsSchoolAndUp = ns.schoolAndUp;
      st.newsExternalMedia = ns.externalMedia;
      st.newsByChannel = ns.byChannel;
      return st;
    };
  }
  var _origRenderDebriefMd = window.renderLocalDebriefMarkdown;
  if(typeof _origRenderDebriefMd === 'function'){
    window.renderLocalDebriefMarkdown = function(st){
      var md = _origRenderDebriefMd(st);
      if(st && Number(st.newsTotal || 0) > 0){
        var chLine = Object.keys(st.newsByChannel || {}).map(function(k){ return k + ' ' + st.newsByChannel[k] + ' 篇'; }).join('、');
        var sec = '\n\n## 新闻宣传与思政融媒体成效\n' +
          '- 本阶段累计采编各类活动新闻稿 **' + st.newsTotal + ' 篇**，已正式对外发布 **' + st.newsPublished + ' 篇**（其中校级及以上媒体采用 ' + st.newsSchoolAndUp + ' 篇，省级及以上外媒 ' + st.newsExternalMedia + ' 篇）；\n' +
          (chLine ? ('- 发稿渠道分布：' + chLine + '。') : '');
        md = md.replace('\n\n## 五、复盘反思与下阶段工作计划', sec + '\n\n## 五、复盘反思与下阶段工作计划');
      }
      return md;
    };
  }

  // Reset hook
  var _origResetDemo = window.resetDemo;
  if(typeof _origResetDemo === 'function'){
    window.resetDemo = function(){
      var wasArmed = (typeof _resetArm !== 'undefined') && (Date.now() - _resetArm <= 3000);
      _origResetDemo();
      if(wasArmed){
        window.newsArticles = [];
        window.newsLeaders = [];
        window.newsPhrases = [];
        _newsUi.activeId = '';
        _newsUi.auditResult = null;
        if(typeof flushSaveNow === 'function') flushSaveNow();
        renderWB();
      }
    };
  }

  // AI Copilot create_news_draft tool support
  var _origDescribeAi = window.describeCopilotAction;
  if(typeof _origDescribeAi === 'function'){
    window.describeCopilotAction = function(act){
      if(act && act.tool === 'create_news_draft'){
        var a = act.args || {};
        return {
          kind: 'add', badge: '新闻草稿',
          title: '在新闻宣传工坊创建「' + (a.title || '新闻稿') + '」',
          detail: '口径：' + (a.format || 'official') + ' ｜ 场景：' + (a.scene || '宣传') + '（创建后可直接排雷、配图与一键复制进公众号）'
        };
      }
      return _origDescribeAi(act);
    };
  }
  var _origExecAi = window.executeCopilotAction;
  if(typeof _origExecAi === 'function'){
    window.executeCopilotAction = function(act){
      if(act && act.tool === 'create_news_draft'){
        var a = act.args || {};
        var relAct = a.activityTitle ? activities.find(function(x){ return x && String(x.title || '').indexOf(a.activityTitle) >= 0; }) : null;
        var art = normalizeNewsArticle({
          title: a.title || '新建活动新闻稿',
          subtitle: a.subtitle || '',
          format: a.format || 'official',
          scene: a.scene || '其他宣传',
          mainCat: a.mainCat || (relAct && relAct.mainCat) || '班级',
          linkedActId: relAct ? relAct.id : '',
          eventDate: a.eventDate || (relAct && relAct.eventDate) || todayStr(),
          content: a.content || '',
          credits: { writer: (state.profile && state.profile.name) || '' }
        });
        window.newsArticles.unshift(art);
        _newsUi.activeId = art.id;
        _newsUi.subTab = 'editor';
        if(state.selected.indexOf('news') < 0) state.selected.push('news');
        window.scheduleSave(true);
        return '已在「新闻宣传工坊」创建草稿《' + art.title + '》';
      }
      return _origExecAi(act);
    };
  }

  window.initV104News = function(){
    if(state && Array.isArray(state.selected) && state.selected.indexOf('news') < 0){
      var hIdx = state.selected.indexOf('history');
      if(hIdx >= 0) state.selected.splice(hIdx, 0, 'news');
      else state.selected.push('news');
    }
  };
})();
