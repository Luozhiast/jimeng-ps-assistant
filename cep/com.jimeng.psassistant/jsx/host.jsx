// 即梦 PS 助手 - ExtendScript host functions (loaded by CEP ScriptPath)

function jimeng_docInfo() {
    if (!app.documents.length) return "ERR:没有打开的文档";
    var d = app.activeDocument;
    var o = "OK|" + d.name + "|" + d.width.as('px') + "|" + d.height.as('px') + "|" + d.resolution + "|";
    var hasSel = 0, sx = 0, sy = 0, sw = 0, sh = 0;
    try {
        var b = d.selection.bounds;
        if (b && b.length === 4) {
            hasSel = 1;
            sx = Math.round(b[0].as('px'));
            sy = Math.round(b[1].as('px'));
            sw = Math.round(b[2].as('px') - sx);
            sh = Math.round(b[3].as('px') - sy);
        }
    } catch (e) { hasSel = 0; }
    o += hasSel + "|" + sx + "|" + sy + "|" + sw + "|" + sh + "|" + d.mode + "|" + d.layers.length;
    return o;
}

// Export current selection area (or whole flattened document) as PNG.
// Returns "OK|<x>,<y>,<w>,<h>" or "OK|full|<w>,<h>".
function jimeng_exportSelection(targetPath) {
    if (!app.documents.length) return "ERR:没有打开的文档";
    var doc = app.activeDocument;
    var bounds = null;
    try {
        var b = doc.selection.bounds;
        if (b && b.length === 4) {
            bounds = [b[0].as('px'), b[1].as('px'), b[2].as('px'), b[3].as('px')];
        }
    } catch (e) { bounds = null; }

    var dup = null;
    try {
        dup = doc.duplicate("__jimeng_tmp__", true);
        if (dup.mode !== DocumentMode.RGB) {
            dup.changeMode(ChangeMode.RGB);
        }
        if (bounds) {
            dup.crop([UnitValue(bounds[0], 'px'), UnitValue(bounds[1], 'px'), UnitValue(bounds[2], 'px'), UnitValue(bounds[3], 'px')]);
        }
        var opts = new PNGSaveOptions();
        opts.compression = 6;
        opts.interlaced = false;
        dup.saveAs(new File(targetPath), opts, true, Extension.LOWERCASE);
        var w = dup.width.as('px');
        var h = dup.height.as('px');
        dup.close(SaveOptions.DONOTSAVECHANGES);
        dup = null;
        app.activeDocument = doc;
        if (bounds) {
            return "OK|" + Math.round(bounds[0]) + "|" + Math.round(bounds[1]) + "|" + Math.round(bounds[2] - bounds[0]) + "|" + Math.round(bounds[3] - bounds[1]);
        }
        return "OK|full|" + Math.round(w) + "|" + Math.round(h);
    } catch (e) {
        try { if (dup) dup.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
        try { app.activeDocument = doc; } catch (e3) {}
        return "ERR:" + e.message;
    }
}

// Place an image file into the active document as a new layer.
// If w>0 and h>0: fit (contain) inside rect (x, y, w, h) and center in it.
// Otherwise: fit within 90% of document and center.
// Returns "OK|<layerName>|<left>|<top>|<right>|<bottom>".
function jimeng_placeImage(path, x, y, w, h, name) {
    if (!app.documents.length) return "ERR:没有打开的文档";
    var target = app.activeDocument;
    var src = null;
    try {
        src = app.open(new File(path));
    } catch (e) {
        return "ERR:无法打开图片: " + e.message;
    }
    var lw = src.width.as('px');
    var lh = src.height.as('px');
    var layer = null;
    try {
        layer = src.activeLayer.duplicate(target, ElementPlacement.PLACEATBEGINNING);
        src.close(SaveOptions.DONOTSAVECHANGES);
        src = null;
    } catch (e) {
        try { if (src) src.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
        return "ERR:无法复制图层到文档: " + e.message;
    }
    try {
        app.activeDocument = target;
        target.activeLayer = layer;
        if (name) layer.name = name;
        var tw = target.width.as('px');
        var th = target.height.as('px');
        var rect = (w > 0 && h > 0);
        var scale;
        if (rect) {
            scale = Math.min(w / lw, h / lh);
        } else {
            scale = Math.min(1, (tw * 0.9) / lw, (th * 0.9) / lh);
        }
        if (Math.abs(scale - 1) > 0.0001) {
            layer.resize(scale * 100, scale * 100, AnchorPosition.TOPLEFT);
        }
        var lb = layer.bounds;
        var lx = lb[0].as('px');
        var ly = lb[1].as('px');
        var nw = lb[2].as('px') - lx;
        var nh = lb[3].as('px') - ly;
        var tx, ty;
        if (rect) {
            tx = x + (w - nw) / 2;
            ty = y + (h - nh) / 2;
        } else {
            tx = (tw - nw) / 2;
            ty = (th - nh) / 2;
        }
        layer.translate(UnitValue(Math.round(tx - lx), 'px'), UnitValue(Math.round(ty - ly), 'px'));
        var fb = layer.bounds;
        return "OK|" + layer.name + "|" + Math.round(fb[0].as('px')) + "|" + Math.round(fb[1].as('px')) + "|" + Math.round(fb[2].as('px')) + "|" + Math.round(fb[3].as('px'));
    } catch (e) {
        return "ERR:置入失败: " + e.message;
    }
}

// 本地去除图片左上角“AI生成”角标（内容识别填充），返回新文件路径 "OK|<path>"。
function jimeng_cleanBadge(path) {
    var doc = null;
    try {
        doc = app.open(new File(path));
    } catch (e) {
        return "ERR:无法打开图片: " + e.message;
    }
    try {
        var w = doc.width.as('px');
        var h = doc.height.as('px');
        var x0 = Math.round(w * 0.012), y0 = Math.round(h * 0.012);
        var x1 = Math.round(w * 0.195), y1 = Math.round(h * 0.095);
        doc.selection.select([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
        var desc = new ActionDescriptor();
        desc.putEnumerated(charIDToTypeID("Usng"), charIDToTypeID("FlCn"), stringIDToTypeID("contentAware"));
        desc.putBoolean(stringIDToTypeID("contentAwareColorAdaptationFill"), true);
        desc.putUnitDouble(charIDToTypeID("Opct"), charIDToTypeID("#Prc"), 100);
        desc.putEnumerated(charIDToTypeID("Md  "), charIDToTypeID("BlnM"), charIDToTypeID("Nrml"));
        executeAction(charIDToTypeID("Fl  "), desc, DialogModes.NO);
        doc.selection.deselect();
        var out = path.replace(/\.png$/i, '') + '-clean.png';
        var opts = new PNGSaveOptions();
        opts.compression = 6;
        opts.interlaced = false;
        doc.saveAs(new File(out), opts, true, Extension.LOWERCASE);
        doc.close(SaveOptions.DONOTSAVECHANGES);
        doc = null;
        return "OK|" + out;
    } catch (e) {
        try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
        return "ERR:" + e.message;
    }
}

function jimeng_version() {
    return "OK|" + app.version;
}
