/* 即梦 PS 助手 - CEP 面板逻辑 */
(function () {
  'use strict';
  var Cli = window.JimengCli;
  var DEFAULTS = (function () {
    var os = nodeRequire('os');
    var path = nodeRequire('path');
    var home = os.homedir();
    return {
      cliPath: path.join(process.env.USERPROFILE || home, 'bin', 'dreamina-canvas.exe'),
      outDir: path.join(home, 'Documents', 'JimengAI', 'outputs'),
      defaultCanvasId: ''
    };
  })();
  var settings = { cliPath: DEFAULTS.cliPath, outDir: DEFAULTS.outDir };
  var state = {
    busy: false, loggingIn: false, deviceCode: null, authUrl: null,
    account: null, doc: null, canvases: [], canvasId: null, models: [],
    prepared: null, lastBounds: null, titleBase: null,
    preview: null, nodeItems: [], nodeQuery: ''
  };

  function $(id) { return document.getElementById(id); }
  function lsGet(k, d) { try { var v = window.localStorage.getItem(k); return (v === null || v === '') ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  function nodeRequire(name) {
    if (window.cep_node && window.cep_node.require) return window.cep_node.require(name);
    if (typeof require === 'function') return require(name);
    throw new Error('Node require 不可用');
  }
  function nowTime() {
    var d = new Date();
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function log(msg) {
    var pre = $('log');
    if (!pre) return;
    pre.textContent += '[' + nowTime() + '] ' + msg + '\n';
    var lines = pre.textContent.split('\n');
    if (lines.length > 300) pre.textContent = lines.slice(-300).join('\n');
    pre.scrollTop = pre.scrollHeight;
  }

  function evalJSX(code) {
    return new Promise(function (resolve) {
      if (!window.__adobe_cep__ || !window.__adobe_cep__.evalScript) { resolve('ERR:不在 Photoshop CEP 环境中'); return; }
      try {
        window.__adobe_cep__.evalScript(code, function (res) { resolve(String(res)); });
      } catch (e) { resolve('ERR:' + e.message); }
    });
  }
  function getExtDir() {
    try {
      var p = decodeURI(window.__adobe_cep__.getSystemPath('extension'));
      p = p.replace(/^file:\/\//, '');
      p = p.replace(/^\/+/, '');
      return p.replace(/\//g, '\\').replace(/\\+$/, '');
    } catch (e) { return null; }
  }
  async function loadHostJsx() {
    var dir = getExtDir();
    if (!dir) return false;
    var file = dir + '\\jsx\\host.jsx';
    var r = await evalJSX('$.evalFile(new File(' + JSON.stringify(file) + '))');
    if (r && r.indexOf('ERR:') === 0) log('加载 JSX 失败: ' + r);
    return true;
  }
  async function callJsx(code) {
    var r = await evalJSX(code);
    if (typeof r === 'string' && (r.indexOf('is not defined') >= 0 || r === 'undefined')) {
      await loadHostJsx();
      r = await evalJSX(code);
    }
    return r;
  }

  function setBusy(b) {
    state.busy = b;
    ['btnGenerate', 'btnRefreshAccount', 'btnLogin', 'btnRefreshCanvas', 'btnNewCanvas', 'btnRefreshNodes', 'btnRefreshDoc', 'btnConfirmGen', 'btnCancelGen',
      'btnPlacePreview', 'btnReroll', 'btnDiscard', 'btnPrevImg', 'btnNextImg'].forEach(function (id) {
      var el = $(id);
      if (el) el.disabled = b;
    });
  }

  // ---------- preview (生成结果先在插件内预览，满意后再置入 PS) ----------
  function baseName(p) {
    var s = String(p || '');
    var i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
    return i >= 0 ? s.slice(i + 1) : s;
  }
  function updatePreview() {
    var pv = state.preview;
    if (!pv || !pv.files.length) { hidePreview(); return; }
    var file = pv.files[pv.index];
    $('previewImg').src = 'file:///' + file.replace(/\\/g, '/').replace(/ /g, '%20');
    $('previewMeta').textContent = (pv.index + 1) + ' / ' + pv.files.length + ' · ' + baseName(file);
    $('previewNav').classList.toggle('hidden', pv.files.length < 2);
    $('btnReroll').classList.toggle('hidden', pv.source === 'canvas');
    $('previewBox').classList.remove('hidden');
  }
  function showPreview(files, titleBase, source) {
    state.preview = { files: files.slice(), index: 0, titleBase: titleBase || '生成', source: source || 'generate' };
    updatePreview();
  }
  function hidePreview() {
    state.preview = null;
    $('previewBox').classList.add('hidden');
    $('previewImg').removeAttribute('src');
    $('previewMeta').textContent = '';
  }
  async function placePreview() {
    var pv = state.preview;
    if (!pv || !pv.files.length || state.busy) return;
    var file = pv.files[pv.index];
    var layerName = '即梦-' + (pv.titleBase || '生成') + '-' + (pv.index + 1);
    setBusy(true);
    try {
      if ($('stripBadge').checked) {
        log('本地去除左上角角标…');
        var jsxPath = file.replace(/\\/g, '/').replace(/'/g, "\\'");
        var c = await callJsx('jimeng_cleanBadge(' + JSON.stringify(jsxPath) + ')');
        if (typeof c === 'string' && c.indexOf('OK|') === 0) {
          file = c.slice(3);
          log('已生成去角标版本: ' + file);
        } else {
          log('去角标失败（将使用原图）: ' + String(c).replace(/^ERR:/, ''));
        }
      }
      var placed = await placeIntoPs(file, layerName);
      if (placed.ok) log('已置入 PS 新图层: ' + placed.layer + ' (' + placed.left + ',' + placed.top + ' ' + (placed.right - placed.left) + '×' + (placed.bottom - placed.top) + ')');
      else log('置入 PS 失败: ' + placed.error);
    } catch (e) {
      log('置入 PS 失败: ' + (e && e.message ? e.message : e));
    } finally {
      setBusy(false);
    }
  }
  async function rerollFromPreview() {
    if (state.busy) return;
    hidePreview();
    await onGenerate();
  }

  // ---------- account & login ----------
  async function refreshAccount() {
    var r = await Cli.account(settings.cliPath);
    if (r.ok) {
      var d = Cli.dataOf(r);
      state.account = d;
      var line = (d.displayName || '已登录') + (d.isVip ? ' · 会员' : ' · 非会员') + ' · 积分 ' + (d.availableCredits != null ? d.availableCredits : '?');
      $('accountLine').textContent = line;
      $('btnLogin').classList.remove('hidden');
      $('btnLogin').textContent = '切换账号';
      return true;
    }
    state.account = null;
    $('accountLine').textContent = '未登录即梦：' + (r.error || '需要授权');
    $('btnLogin').classList.remove('hidden');
    $('btnLogin').textContent = '登录即梦';
    return false;
  }

  function openUrl(url) {
    if (!url) return;
    try {
      if (window.cep && window.cep.util && window.cep.util.openURLInDefaultBrowser) {
        window.cep.util.openURLInDefaultBrowser(url);
        return;
      }
    } catch (e) {}
    try {
      var cp = nodeRequire('child_process');
      cp.spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true, detached: true }).unref();
    } catch (e) { log('打开浏览器失败: ' + e.message + '，请手动打开：' + url); }
  }

  async function startLogin() {
    if (state.loggingIn) return;
    state.loggingIn = true;
    state.deviceCode = null;
    state.authUrl = null;
    $('loginBox').classList.remove('hidden');
    $('loginCode').textContent = '';
    $('btnOpenAuth').classList.add('hidden');
    $('loginStatus').textContent = '正在获取授权码…';
    try {
      var r = await Cli.loginStart(settings.cliPath, !!state.account);
      if (!r.ok) {
        $('loginStatus').textContent = '获取授权码失败：' + (r.error || '');
        log('登录启动失败: ' + (r.error || ''));
        state.loggingIn = false;
        return;
      }
      var d = Cli.dataOf(r);
      var ch = d.challenge || (d.state && d.state.challenge) || d;
      var dc = ch.deviceCode || d.deviceCode;
      var uc = ch.userCode || d.userCode;
      var url = ch.verificationUriComplete || ch.verificationUri || d.verificationUriComplete || d.verificationUri;
      if (!dc) {
        $('loginStatus').textContent = '登录响应缺少 deviceCode';
        log('登录响应缺少 deviceCode: ' + JSON.stringify(d).slice(0, 300));
        state.loggingIn = false;
        return;
      }
      state.deviceCode = dc;
      state.authUrl = url;
      $('loginCode').textContent = uc ? ('授权码 ' + uc) : '';
      $('btnOpenAuth').classList.toggle('hidden', !url);
      $('loginStatus').textContent = '等待浏览器授权（最多 5 分钟）…';
      if (url) openUrl(url);
      log('已发起登录，请在浏览器完成授权');
      var w = await Cli.loginWait(settings.cliPath, dc, '300s');
      state.loggingIn = false;
      if (w.ok) {
        $('loginStatus').textContent = '授权成功，正在刷新账号…';
        var ok = await refreshAccount();
        if (ok) {
          $('loginBox').classList.add('hidden');
          log('登录成功');
          await refreshModels();
          await refreshCanvases();
          await refreshNodes();
        }
      } else {
        $('loginStatus').textContent = '登录未完成：' + (w.error || '');
        log('登录未完成: ' + (w.error || ''));
      }
    } catch (e) {
      state.loggingIn = false;
      $('loginStatus').textContent = '登录出错：' + (e && e.message ? e.message : e);
      log('登录出错: ' + (e && e.message ? e.message : e));
    }
  }

  // ---------- document / selection ----------
  async function getDocInfo() {
    var r = await callJsx('jimeng_docInfo()');
    if (typeof r === 'string' && r.indexOf('OK|') === 0) {
      var p = r.split('|');
      var info = {
        name: p[1], width: +p[2], height: +p[3], resolution: +p[4],
        hasSelection: p[5] === '1', sx: +p[6], sy: +p[7], sw: +p[8], sh: +p[9],
        mode: p[10], layers: +p[11]
      };
      return { ok: true, info: info };
    }
    return { ok: false, error: String(r).replace(/^ERR:/, '') };
  }
  async function refreshDoc() {
    var r = await getDocInfo();
    if (r.ok) {
      state.doc = r.info;
      var i = r.info;
      var text = '文档 ' + i.name + ' · ' + i.width + '×' + i.height + ' (' + i.mode + ')';
      if (i.hasSelection) text = '选区 ' + i.sw + '×' + i.sh + ' @ (' + i.sx + ', ' + i.sy + ') · ' + text;
      else text = '无选区（参考图将使用整张文档） · ' + text;
      $('docInfo').textContent = text;
    } else {
      state.doc = null;
      $('docInfo').textContent = '未打开文档：' + r.error;
    }
  }
  async function exportSelectionToPng() {
    var fs = nodeRequire('fs');
    try { fs.mkdirSync(settings.outDir, { recursive: true }); } catch (e) {}
    var file = settings.outDir + '\\selection-' + Date.now() + '.png';
    var jsxPath = file.replace(/\\/g, '/');
    var r = await callJsx('jimeng_exportSelection(' + JSON.stringify(jsxPath) + ')');
    if (typeof r === 'string' && r.indexOf('OK|') === 0) {
      var p = r.split('|');
      if (p[1] === 'full') return { ok: true, file: file, bounds: null };
      return { ok: true, file: file, bounds: { x: +p[1], y: +p[2], w: +p[3], h: +p[4] } };
    }
    return { ok: false, error: String(r).replace(/^ERR:/, '') };
  }

  async function placeIntoPs(filePath, layerName) {
    var infoR = await getDocInfo();
    if (!infoR.ok) return { ok: false, error: infoR.error || '没有打开的文档' };
    var info = infoR.info;
    var rect = null;
    if (info.hasSelection) rect = { x: info.sx, y: info.sy, w: info.sw, h: info.sh };
    else if (state.lastBounds) rect = state.lastBounds;
    var x = rect ? rect.x : 0, y = rect ? rect.y : 0, w = rect ? rect.w : 0, h = rect ? rect.h : 0;
    var jsx = 'jimeng_placeImage(' + JSON.stringify(filePath.replace(/\\/g, '/')) + ',' + x + ',' + y + ',' + w + ',' + h + ',' + JSON.stringify(layerName) + ')';
    var r = await callJsx(jsx);
    if (typeof r === 'string' && r.indexOf('OK|') === 0) {
      var p = r.split('|');
      return { ok: true, layer: p[1], left: +p[2], top: +p[3], right: +p[4], bottom: +p[5] };
    }
    return { ok: false, error: String(r).replace(/^ERR:/, '') };
  }

  // ---------- canvases ----------
  async function refreshCanvases() {
    var r = await Cli.canvasLs(settings.cliPath);
    if (!r.ok) { log('读取画布列表失败: ' + r.error); return; }
    var items = Cli.dataOf(r).items || [];
    state.canvases = items;
    var sel = $('canvasSelect');
    var prev = lsGet('jimeng.projectId', '');
    sel.innerHTML = '';
    items.forEach(function (it) {
      var o = document.createElement('option');
      o.value = it.projectId;
      o.textContent = (it.name || '(未命名)') + ' · ' + String(it.projectId).slice(0, 8);
      sel.appendChild(o);
    });
    var pick = null;
    for (var i = 0; i < items.length; i++) { if (items[i].projectId === prev) { pick = items[i]; break; } }
    if (!pick) { for (var j = 0; j < items.length; j++) { if (items[j].projectId === DEFAULTS.defaultCanvasId) { pick = items[j]; break; } } }
    if (!pick && items.length) pick = items[0];
    if (pick) {
      sel.value = pick.projectId;
      state.canvasId = pick.projectId;
      lsSet('jimeng.projectId', pick.projectId);
    } else {
      state.canvasId = null;
    }
  }
  async function newCanvas() {
    var d = new Date();
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    var name = 'PS 插件画布 ' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
    var r = await Cli.canvasCreate(settings.cliPath, name);
    if (!r.ok) { log('新建画布失败: ' + r.error); return; }
    var pid = Cli.dataOf(r).project && Cli.dataOf(r).project.projectId;
    log('已新建画布: ' + name + '（' + pid + '）');
    if (pid) lsSet('jimeng.projectId', pid);
    await refreshCanvases();
    await refreshNodes();
  }

  // ---------- models ----------
  async function refreshModels() {
    var r = await Cli.modelLs(settings.cliPath);
    if (!r.ok) { log('读取模型列表失败: ' + r.error); return; }
    var items = Cli.dataOf(r).items || [];
    state.models = items;
    var sel = $('modelSelect');
    var prev = sel.value || 'seedream_5.5';
    sel.innerHTML = '';
    items.forEach(function (m) {
      var o = document.createElement('option');
      o.value = m.model;
      o.textContent = (m.displayName || m.model) + (m.vipRequired ? ' ★' : '');
      sel.appendChild(o);
    });
    var hasPrev = false, has55 = false;
    items.forEach(function (m) { if (m.model === prev) hasPrev = true; if (m.model === 'seedream_5.5') has55 = true; });
    if (hasPrev) sel.value = prev;
    else if (has55) sel.value = 'seedream_5.5';
  }

  // ---------- generation ----------
  // 即梦“智能”比例：按参考图（选区）或文档的宽高比，自动选择最接近的可用比例
  var SMART_RATIOS = [['1:1', 1], ['3:4', 3 / 4], ['4:3', 4 / 3], ['16:9', 16 / 9], ['9:16', 9 / 16], ['3:2', 3 / 2], ['2:3', 2 / 3], ['21:9', 21 / 9]];
  function pickSmartRatio(w, h) {
    if (!(w > 0 && h > 0)) return '1:1';
    var a = w / h, best = '1:1', bestDist = Infinity;
    for (var i = 0; i < SMART_RATIOS.length; i++) {
      var d = Math.abs(Math.log(a / SMART_RATIOS[i][1]));
      if (d < bestDist) { bestDist = d; best = SMART_RATIOS[i][0]; }
    }
    return best;
  }
  async function resolveSmartRatio() {
    var infoR = await getDocInfo();
    var rw = 0, rh = 0, src = '';
    if (infoR.ok) {
      var i = infoR.info;
      if (i.hasSelection) { rw = i.sw; rh = i.sh; src = '选区'; }
      else { rw = i.width; rh = i.height; src = '文档'; }
    } else if (state.lastBounds) {
      rw = state.lastBounds.w; rh = state.lastBounds.h; src = '上次选区';
    }
    var ratio = pickSmartRatio(rw, rh);
    log('智能比例: ' + (rw ? src + ' ' + rw + '×' + rh + ' → ' : '未检测到文档，默认 ') + ratio);
    return ratio;
  }
  async function onGenerate() {
    if (state.busy) return;
    if (state.preview) hidePreview();
    var projectId = $('canvasSelect').value;
    if (!projectId) { log('请先选择或新建画布'); return; }
    var prompt = $('prompt').value.trim();
    var useSel = $('useSelection').checked;
    var model = $('modelSelect').value || 'seedream_5.5';
    var resolution = $('resolutionSelect').value;
    var ratio = $('ratioSelect').value;
    var count = parseInt($('countSelect').value, 10) || 1;
    if (ratio === 'smart') ratio = await resolveSmartRatio();
    if (!useSel && !prompt) { log('文生图需要填写提示词'); return; }
    var titleBase = ($('titleInput').value.trim() || 'PS-即梦');
    var title = titleBase + ' ' + nowTime();
    state.titleBase = titleBase;
    state.prepared = null;
    $('quoteBox').classList.add('hidden');
    setBusy(true);
    try {
      var referenceFile = null;
      if (useSel) {
        log('导出 PS 选区…');
        var ex = await exportSelectionToPng();
        if (!ex.ok) { log('导出选区失败: ' + ex.error); return; }
        referenceFile = ex.file;
        log('已导出选区: ' + ex.file + (ex.bounds ? ('（' + ex.bounds.w + '×' + ex.bounds.h + ' @ ' + ex.bounds.x + ',' + ex.bounds.y + '）') : '（整张文档）'));
        if (ex.bounds) state.lastBounds = ex.bounds;
      }
      log('创建画布节点并报价…');
      var prep = await Cli.prepareGeneration(settings.cliPath, {
        projectId: projectId, prompt: prompt, model: model, resolution: resolution,
        ratio: ratio, count: count, title: title, referenceFile: referenceFile, referenceName: 'PS选区'
      });
      if (!prep.ok) { log('准备生成失败: ' + prep.error); return; }
      state.prepared = {
        projectId: projectId, nodeId: prep.nodeId, submitId: prep.submitId,
        quote: prep.quote, importNodeId: prep.importNodeId
      };
      var q = prep.quote || {};
      var cost = (q.totalMaxCredits != null) ? q.totalMaxCredits : q.maxCredits;
      $('quoteText').textContent = '节点 ' + prep.nodeId + ' 已保存到画布；预计最多消耗 ' + (cost != null ? cost : '?') + ' 积分' + (q.confirmationRequired ? '（需要确认）' : '');
      $('quoteBox').classList.remove('hidden');
      log('报价: ' + (cost != null ? cost + ' 积分' : '未返回报价') + '，等待确认');
    } catch (e) {
      log('错误: ' + (e && e.message ? e.message : e));
    } finally {
      setBusy(false);
    }
  }

  async function onConfirmGen() {
    var p = state.prepared;
    if (!p || state.busy) return;
    $('quoteBox').classList.add('hidden');
    setBusy(true);
    try {
      log('提交生成并等待结果…');
      var ceiling = (p.quote && p.quote.totalMaxCredits) || undefined;
      var run = await Cli.executeGeneration(settings.cliPath, p.projectId, p.nodeId, p.submitId, ceiling);
      if (!run.ok) { log('生成失败: ' + run.error); return; }
      log('生成完成，状态: ' + run.state + '，产物数: ' + run.resources.length);
      var files = [];
      for (var i = 0; i < run.resources.length; i++) {
        var res = run.resources[i];
        if (!res.resourceId) continue;
        log('下载产物 ' + res.resourceId + ' …');
        var dl = await Cli.downloadResource(settings.cliPath, p.projectId, res.resourceId, settings.outDir);
        if (!dl.ok) { log('下载失败: ' + dl.error); continue; }
        var path = Cli.dataOf(dl).path;
        log('已保存: ' + path);
        files.push(path);
      }
      if (files.length) {
        showPreview(files, state.titleBase || '生成');
        log('预览已显示：满意后点击“置入 PS 新图层”，不满意可“重新生成”');
      } else {
        log('没有可预览的产物');
      }
      state.prepared = null;
      await refreshAccount();
      await refreshNodes();
    } catch (e) {
      log('错误: ' + (e && e.message ? e.message : e));
    } finally {
      setBusy(false);
    }
  }

  // ---------- canvas nodes ----------
  async function refreshNodes() {
    var pid = state.canvasId || $('canvasSelect').value;
    if (!pid) return;
    var r = await Cli.nodeLs(settings.cliPath, pid, 30);
    if (!r.ok) { log('读取画布产物失败: ' + r.error); return; }
    state.nodeItems = (Cli.dataOf(r).items || []).filter(function (it) { return it.type === 'image'; }).slice(0, 20);
    renderNodes();
  }
  function renderNodes() {
    var box = $('nodeList');
    box.innerHTML = '';
    var q = state.nodeQuery.trim().toLowerCase();
    var items = state.nodeItems.filter(function (it) {
      return !q || String(it.title || '').toLowerCase().indexOf(q) >= 0;
    });
    if (!state.nodeItems.length) { box.textContent = '（暂无）'; return; }
    if (!items.length) { box.textContent = '（没有匹配的产物）'; return; }
    items.forEach(function (it) {
      var row = document.createElement('div');
      row.className = 'node-item';
      var nm = document.createElement('div');
      nm.className = 'name link';
      nm.textContent = it.title || '(未命名)';
      nm.title = '点击预览 · ' + it.nodeId;
      nm.addEventListener('click', function () { previewCanvasNode(it); });
      var badge = document.createElement('span');
      badge.className = 'badge ' + (it.status === 'success' ? 'ok' : (it.status === 'failed' ? 'fail' : ''));
      badge.textContent = it.status || '';
      var btn = document.createElement('button');
      btn.className = 'small';
      btn.textContent = '置入 PS';
      btn.disabled = it.status !== 'success';
      btn.addEventListener('click', function () { placeCanvasNode(it.nodeId); });
      row.appendChild(nm);
      row.appendChild(badge);
      row.appendChild(btn);
      box.appendChild(row);
    });
  }
  async function previewCanvasNode(it) {
    if (state.busy) return;
    var pid = state.canvasId || $('canvasSelect').value;
    if (!pid) return;
    setBusy(true);
    try {
      var s = await Cli.nodeShow(settings.cliPath, pid, [it.nodeId]);
      if (!s.ok) { log('读取节点失败: ' + s.error); return; }
      var nodes = Cli.dataOf(s).nodes || [];
      var node = nodes[0] && nodes[0].node;
      var res = (node && node.resources) || [];
      var okRes = res.filter(function (x) { return x && x.resourceId && (x.type === 'image' || x.image); });
      if (!okRes.length) { log('该节点没有可预览的图片产物'); return; }
      var files = [];
      for (var i = 0; i < okRes.length; i++) {
        log('下载预览 ' + okRes[i].resourceId + ' …');
        var dl = await Cli.downloadResource(settings.cliPath, pid, okRes[i].resourceId, settings.outDir);
        if (!dl.ok) { log('下载失败: ' + dl.error); continue; }
        files.push(Cli.dataOf(dl).path);
      }
      if (!files.length) { log('没有可预览的产物'); return; }
      var name = String((it && it.title) || (node && node.title) || '画布产物').slice(0, 30);
      showPreview(files, '画布-' + name, 'canvas');
      log('预览画布产物: ' + name + '（' + files.length + ' 张）');
    } catch (e) {
      log('预览失败: ' + (e && e.message ? e.message : e));
    } finally {
      setBusy(false);
    }
  }

  async function placeCanvasNode(nodeId) {
    if (state.busy) return;
    var pid = state.canvasId || $('canvasSelect').value;
    if (!pid) return;
    setBusy(true);
    try {
      var s = await Cli.nodeShow(settings.cliPath, pid, [nodeId]);
      if (!s.ok) { log('读取节点失败: ' + s.error); return; }
      var nodes = Cli.dataOf(s).nodes || [];
      var node = nodes[0] && nodes[0].node;
      var res = (node && node.resources) || [];
      var okRes = res.filter(function (x) { return x && x.resourceId && (x.type === 'image' || x.image); });
      if (!okRes.length) { log('该节点没有可下载的图片产物'); return; }
      // 节点可能有多张候选产物；接口按候选顺序返回，首个即画布上节点当前显示的主图（在画布里切换预览图后顺序会相应变化）
      var pick = okRes[0];
      if (okRes.length > 1) log('该节点有 ' + okRes.length + ' 张产物，取画布主图（第 1 张）置入');
      var dl = await Cli.downloadResource(settings.cliPath, pid, pick.resourceId, settings.outDir);
      if (!dl.ok) { log('下载失败: ' + dl.error); return; }
      var path = Cli.dataOf(dl).path;
      log('已下载: ' + path);
      try {
        var placed = await placeIntoPs(path, '即梦-画布-' + String((node && node.title) || nodeId).slice(0, 30));
        if (placed.ok) log('已置入 PS 新图层: ' + placed.layer);
        else log('置入 PS 失败: ' + placed.error);
      } catch (e) { log('置入 PS 失败: ' + (e && e.message ? e.message : e)); }
    } catch (e) {
      log('错误: ' + (e && e.message ? e.message : e));
    } finally {
      setBusy(false);
    }
  }

  // ---------- init ----------
  function bindEvents() {
    $('btnRefreshAccount').addEventListener('click', async function () { await refreshAccount(); });
    $('btnLogin').addEventListener('click', startLogin);
    $('btnOpenAuth').addEventListener('click', function () { openUrl(state.authUrl); });
    $('btnRefreshCanvas').addEventListener('click', async function () { await refreshCanvases(); await refreshNodes(); });
    $('btnNewCanvas').addEventListener('click', async function () { setBusy(true); try { await newCanvas(); } finally { setBusy(false); } });
    $('canvasSelect').addEventListener('change', async function () {
      state.canvasId = this.value;
      lsSet('jimeng.projectId', this.value);
      state.prepared = null;
      $('quoteBox').classList.add('hidden');
      await refreshNodes();
    });
    $('btnRefreshDoc').addEventListener('click', async function () { await refreshDoc(); });
    $('btnGenerate').addEventListener('click', onGenerate);
    $('btnConfirmGen').addEventListener('click', onConfirmGen);
    $('btnCancelGen').addEventListener('click', function () {
      $('quoteBox').classList.add('hidden');
      state.prepared = null;
      log('已取消生成（未扣费；节点已保存在画布中，可稍后在画布查看）');
    });
    $('btnRefreshNodes').addEventListener('click', async function () { await refreshNodes(); });
    $('nodeSearch').addEventListener('input', function () {
      state.nodeQuery = this.value;
      renderNodes();
    });
    $('btnPlacePreview').addEventListener('click', placePreview);
    $('btnReroll').addEventListener('click', rerollFromPreview);
    $('btnDiscard').addEventListener('click', function () {
      hidePreview();
      log('已放弃预览（图片仍保存在输出目录，可从“画布产物”再次置入）');
    });
    $('btnPrevImg').addEventListener('click', function () {
      if (!state.preview || state.preview.files.length < 2) return;
      state.preview.index = (state.preview.index - 1 + state.preview.files.length) % state.preview.files.length;
      updatePreview();
    });
    $('btnNextImg').addEventListener('click', function () {
      if (!state.preview || state.preview.files.length < 2) return;
      state.preview.index = (state.preview.index + 1) % state.preview.files.length;
      updatePreview();
    });
    $('cliPath').addEventListener('change', async function () {
      settings.cliPath = this.value.trim() || DEFAULTS.cliPath;
      lsSet('jimeng.cliPath', settings.cliPath);
      log('CLI 路径已更新: ' + settings.cliPath);
      await refreshAccount();
    });
    $('outDir').addEventListener('change', function () {
      settings.outDir = this.value.trim() || DEFAULTS.outDir;
      lsSet('jimeng.outDir', settings.outDir);
      log('输出目录已更新: ' + settings.outDir);
    });
  }

  async function init() {
    settings.cliPath = lsGet('jimeng.cliPath', DEFAULTS.cliPath);
    settings.outDir = lsGet('jimeng.outDir', DEFAULTS.outDir);
    $('cliPath').value = settings.cliPath;
    $('outDir').value = settings.outDir;
    bindEvents();
    log('即梦 PS 助手已加载');
    try {
      await refreshDoc();
      var logged = await refreshAccount();
      if (logged) {
        await refreshModels();
        await refreshCanvases();
        await refreshNodes();
      }
    } catch (e) {
      log('初始化出错: ' + (e && e.message ? e.message : e));
      $('accountLine').textContent = '初始化出错: ' + (e && e.message ? e.message : e);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
