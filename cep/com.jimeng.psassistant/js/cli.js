// 即梦 CLI 封装：可在 CEP 面板与 Node 测试环境中复用（UMD）。
(function (root, factory) {
  var api = factory(function (name) {
    var r = (typeof require === 'function') ? require : (root && root.cep_node ? root.cep_node.require : null);
    if (!r) throw new Error('Node require 不可用（请确认 manifest 开启了 --enable-nodejs --mixed-context）');
    return r(name);
  });
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.JimengCli = api;
  }
})(typeof self !== 'undefined' ? self : this, function (req) {
  'use strict';
  var cp = req('child_process');
  var fs = req('fs');
  var path = req('path');
  var crypto = req('crypto');

  var BASE_FLAGS = ['--format', 'json', '--non-interactive'];

  function spawnCollect(cliPath, args, timeoutMs) {
    return new Promise(function (resolve) {
      var child;
      try {
        child = cp.spawn(cliPath, args, { windowsHide: true });
      } catch (e) {
        resolve({ code: -1, stdout: '', stderr: 'spawn 失败: ' + e.message });
        return;
      }
      var out = [], err = [];
      var timer = null;
      if (timeoutMs > 0) {
        timer = setTimeout(function () {
          try { child.kill(); } catch (e) {}
        }, timeoutMs);
      }
      child.stdout.on('data', function (c) { out.push(c); });
      child.stderr.on('data', function (c) { err.push(c); });
      child.on('error', function (e) {
        if (timer) clearTimeout(timer);
        resolve({ code: -1, stdout: '', stderr: 'spawn 失败: ' + e.message });
      });
      child.on('close', function (code) {
        if (timer) clearTimeout(timer);
        resolve({
          code: typeof code === 'number' ? code : -1,
          stdout: Buffer.concat(out).toString('utf8'),
          stderr: Buffer.concat(err).toString('utf8')
        });
      });
    });
  }

  function parseJsonAny(text) {
    if (!text) return null;
    var t = String(text).trim();
    if (!t) return null;
    try { return JSON.parse(t); } catch (e) {}
    var i = t.indexOf('{');
    var j = t.lastIndexOf('}');
    if (i >= 0 && j > i) {
      try { return JSON.parse(t.slice(i, j + 1)); } catch (e2) {}
    }
    return null;
  }

  function parseEnvelope(r) {
    var a = parseJsonAny(r.stdout);
    if (a && typeof a === 'object' && ('ok' in a || 'schemaVersion' in a)) return a;
    var b = parseJsonAny(r.stderr);
    if (b && typeof b === 'object' && ('ok' in b || 'schemaVersion' in b)) return b;
    return a || b || null;
  }

  function errorText(r) {
    var env = r.env;
    if (env && env.error) {
      var msg = env.error.message || env.error.code || '';
      if (env.error.suggestion) msg += '（' + env.error.suggestion + '）';
      return String(msg);
    }
    var s = (r.stderr || r.stdout || '').trim();
    return s ? s.slice(0, 400) : ('退出码 ' + r.code);
  }

  function run(cliPath, args, opts) {
    opts = opts || {};
    var full = args.concat(BASE_FLAGS);
    var timeoutMs = opts.timeoutMs || 180000;
    return spawnCollect(cliPath, full, timeoutMs).then(function (r) {
      var env = parseEnvelope(r);
      var res = {
        code: r.code,
        ok: !!(env && env.ok === true) && r.code === 0,
        env: env,
        error: null,
        stdout: r.stdout,
        stderr: r.stderr
      };
      res.error = res.ok ? null : errorText(res);
      return res;
    });
  }

  function getCreditConfirmation(env) {
    if (!env) return null;
    return (env.error && env.error.creditConfirmation) ||
      env.creditConfirmation ||
      (env.data && env.data.creditConfirmation) || null;
  }

  function dataOf(res) {
    return (res && res.env && res.env.data) ? res.env.data : {};
  }

  function account(cliPath) {
    return run(cliPath, ['auth', 'account']);
  }

  function loginStart(cliPath, force) {
    var args = ['auth', 'login', '--no-browser'];
    if (force) args.push('--force');
    return run(cliPath, args);
  }

  function loginWait(cliPath, deviceCode, timeout) {
    return run(cliPath, ['auth', 'wait', '--device-code', deviceCode, '--timeout', timeout || '300s'], { timeoutMs: 360000 });
  }

  function canvasLs(cliPath) {
    return run(cliPath, ['canvas', 'ls', '--limit', '100']);
  }

  function canvasCreate(cliPath, name) {
    return run(cliPath, ['canvas', 'create', String(name || 'PS 插件画布')]);
  }

  function canvasCurrent(cliPath) {
    return run(cliPath, ['canvas', 'current']);
  }

  function modelLs(cliPath, type) {
    return run(cliPath, ['model', 'ls', '--type', type || 'image']);
  }

  function modelInfo(cliPath, model, type) {
    return run(cliPath, ['model', model, '--type', type || 'image']);
  }

  function uploadFile(cliPath, filePath, projectId, name) {
    var args = ['resource', 'upload', '--file', filePath, '--type', 'image', '--project-id', projectId, '--name', name || 'PS选区'];
    return run(cliPath, args, { timeoutMs: 240000 });
  }

  function createImportNode(cliPath, projectId, resourceId, title) {
    return run(cliPath, ['node', 'create', 'image', '--project-id', projectId, '--resource-id', resourceId, '--import-kind', 'local_upload', '--title', title || 'PS选区']);
  }

  // Create (save) an image generation node without running it (no credits spent).
  // opts: {projectId, mode:'t2i'|'i2i', prompt, model, resolution, ratio, count, refNodeId, title}
  function createImageNode(cliPath, opts) {
    var args = ['node', 'create', 'image',
      '--project-id', opts.projectId,
      '--mode', opts.mode || 't2i',
      '--model', opts.model,
      '--resolution', opts.resolution,
      '--ratio', opts.ratio,
      '--count', String(opts.count || 1)];
    if (opts.prompt) args.push('--prompt', opts.prompt);
    if (opts.refNodeId) args.push('--ref', 'node:' + opts.refNodeId);
    if (opts.title) args.push('--title', opts.title);
    return run(cliPath, args);
  }

  function quoteNode(cliPath, projectId, nodeId) {
    return run(cliPath, ['node', 'quote', '--project-id', projectId, '--node-id', nodeId]);
  }

  function confirmNode(cliPath, projectId, nodeId, creditCeiling) {
    return run(cliPath, ['node', 'confirm', '--project-id', projectId, '--node-id', nodeId, '--credit-ceiling', String(creditCeiling)]);
  }

  // Run a saved node; on exit 10 (credit confirmation required) confirms with ceiling, then retries with the same submitId + token.
  function runNode(cliPath, projectId, nodeId, submitId, creditCeiling) {
    var base = ['node', 'run', '--project-id', projectId, '--node-id', nodeId, '--submit-id', submitId];
    return run(cliPath, base).then(function (r) {
      if (r.code !== 10) return r;
      var cc = getCreditConfirmation(r.env);
      var ceil = creditCeiling || (cc && cc.minimumCreditCeiling) || 0;
      if (!ceil) return r;
      ceil = Math.ceil(Number(ceil));
      return confirmNode(cliPath, projectId, nodeId, ceil).then(function (c) {
        if (!c.ok || !dataOf(c).creditConfirmationToken) return c.ok ? { code: -1, ok: false, env: c.env, error: '确认成功但未返回 creditConfirmationToken' } : c;
        var token = dataOf(c).creditConfirmationToken;
        return run(cliPath, base.concat(['--credit-token', token]));
      });
    });
  }

  function waitOperation(cliPath, projectId, submitId, timeout) {
    return run(cliPath, ['operation', 'wait', submitId, '--project-id', projectId, '--timeout', timeout || '10m', '--interval', '3s'], { timeoutMs: 720000 });
  }

  function downloadResource(cliPath, projectId, resourceId, outDir) {
    try { fs.mkdirSync(outDir, { recursive: true }); } catch (e) {}
    // CLI 规定下载目标已存在会报 code 7 "The download destination already exists."（显示为 "The request conflicts with the current state."）
    // 因此下载前先清掉同名旧文件 dreamina-<resourceId>.*，允许重复“置入 PS”。
    try {
      var names = fs.readdirSync(outDir);
      for (var i = 0; i < names.length; i++) {
        if (names[i].indexOf('dreamina-' + resourceId + '.') === 0) {
          try { fs.unlinkSync(path.join(outDir, names[i])); } catch (e2) {}
        }
      }
    } catch (e3) {}
    return run(cliPath, ['resource', 'download', resourceId, '--project-id', projectId, '--output', outDir], { timeoutMs: 240000 });
  }

  function nodeLs(cliPath, projectId, limit) {
    return run(cliPath, ['node', 'ls', '--project-id', projectId, '--limit', String(limit || 50)]);
  }

  function nodeShow(cliPath, projectId, nodeIds) {
    var args = ['node', 'show', '--project-id', projectId];
    (Array.isArray(nodeIds) ? nodeIds : [nodeIds]).forEach(function (id) { args.push('--node-id', id); });
    return run(cliPath, args);
  }

  // Full generation pipeline: upload reference (optional) -> create node -> quote.
  // Returns {ok, nodeId, submitId?, quote?, importNodeId?, error?}.
  function prepareGeneration(cliPath, p) {
    var state = { ok: false, error: null };
    var chain = Promise.resolve();
    var importNodeId = null;
    if (p.referenceFile) {
      chain = chain.then(function () {
        return uploadFile(cliPath, p.referenceFile, p.projectId, p.referenceName || 'PS选区').then(function (u) {
          if (!u.ok) throw new Error('上传选区失败: ' + u.error);
          var rid = dataOf(u).resourceId;
          if (!rid) throw new Error('上传选区未返回 resourceId');
          state.uploadedResourceId = rid;
          return createImportNode(cliPath, p.projectId, rid, p.referenceName || 'PS选区');
        }).then(function (n) {
          if (!n.ok) throw new Error('创建画布选区节点失败: ' + n.error);
          importNodeId = dataOf(n).node && dataOf(n).node.nodeId;
          if (!importNodeId) throw new Error('创建画布选区节点未返回 nodeId');
          state.importNodeId = importNodeId;
        });
      });
    }
    return chain.then(function () {
      var mode = importNodeId ? 'i2i' : 't2i';
      return createImageNode(cliPath, {
        projectId: p.projectId,
        mode: mode,
        prompt: p.prompt,
        model: p.model,
        resolution: p.resolution,
        ratio: p.ratio,
        count: p.count,
        refNodeId: importNodeId,
        title: p.title
      });
    }).then(function (g) {
      if (!g.ok) throw new Error('创建生成节点失败: ' + g.error);
      var nodeId = dataOf(g).node && dataOf(g).node.nodeId;
      if (!nodeId) throw new Error('创建生成节点未返回 nodeId');
      state.nodeId = nodeId;
      state.submitId = crypto.randomUUID();
      return quoteNode(cliPath, p.projectId, nodeId);
    }).then(function (q) {
      if (q.ok) {
        var qd = dataOf(q);
        var item = (qd.items && qd.items[0]) || {};
        state.quote = {
          totalMaxCredits: qd.totalMaxCredits != null ? qd.totalMaxCredits : item.maxCredits,
          maxCredits: item.maxCredits,
          confirmationRequired: !!qd.confirmationRequired
        };
      }
      state.ok = true;
      return state;
    }).catch(function (e) {
      state.ok = false;
      state.error = e && e.message ? e.message : String(e);
      return state;
    });
  }

  // Run a prepared generation and wait for results (does not download).
  // Returns {ok, state, resources:[{resourceId,state,width,height,format}], error}
  function executeGeneration(cliPath, projectId, nodeId, submitId, creditCeiling) {
    return runNode(cliPath, projectId, nodeId, submitId, creditCeiling).then(function (rn) {
      if (!rn.ok && rn.code !== 10) throw new Error('提交生成失败: ' + rn.error);
      return waitOperation(cliPath, projectId, submitId);
    }).then(function (w) {
      if (!w.ok) throw new Error('等待生成结果失败: ' + w.error);
      var wd = dataOf(w);
      return {
        ok: true,
        state: wd.state,
        resources: (wd.resources || []).map(function (x) {
          return { resourceId: x.resourceId, state: x.state, width: x.width, height: x.height, format: x.format };
        })
      };
    }).catch(function (e) {
      return { ok: false, error: e && e.message ? e.message : String(e) };
    });
  }

  function safeFileName(s) {
    return String(s || '').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 60) || 'image';
  }

  return {
    run: run,
    parseEnvelope: parseEnvelope,
    dataOf: dataOf,
    errorText: errorText,
    account: account,
    loginStart: loginStart,
    loginWait: loginWait,
    canvasLs: canvasLs,
    canvasCreate: canvasCreate,
    canvasCurrent: canvasCurrent,
    modelLs: modelLs,
    modelInfo: modelInfo,
    uploadFile: uploadFile,
    createImportNode: createImportNode,
    createImageNode: createImageNode,
    quoteNode: quoteNode,
    confirmNode: confirmNode,
    runNode: runNode,
    waitOperation: waitOperation,
    downloadResource: downloadResource,
    nodeLs: nodeLs,
    nodeShow: nodeShow,
    prepareGeneration: prepareGeneration,
    executeGeneration: executeGeneration,
    safeFileName: safeFileName
  };
});
