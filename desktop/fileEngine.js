const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

/* ======================== SMART TEXT DECODING ======================== */
function decodeSmart(buf) {
  if (!buf || !buf.length) return '';
  if (buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) {
    return buf.slice(3).toString('utf8');
  }
  if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xFE) {
    return buf.slice(2).toString('utf16le');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch (e) {
    for (const enc of ['gb18030', 'gbk']) {
      try { return new TextDecoder(enc).decode(buf); } catch (e2) {}
    }
    return buf.toString('utf8');
  }
}

function decodeZipName(nameBuf, flags) {
  if (!nameBuf || !nameBuf.length) return '';
  // Bit 11 (0x0800): UTF-8 filename flag
  if ((flags & 0x0800) !== 0) {
    return nameBuf.toString('utf8');
  }
  return decodeSmart(nameBuf);
}

/* ======================== ZERO-DEP ZIP READER & WRITER ======================== */
function parseZipEntries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return [];
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return [];

  const cdCount = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = [];
  let pos = cdOffset;

  for (let i = 0; i < cdCount && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const flags = buf.readUInt16LE(pos + 8);
    const compMethod = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const nameBuf = buf.slice(pos + 46, pos + 46 + nameLen);
    const name = decodeZipName(nameBuf, flags).replace(/\\/g, '/');
    pos += 46 + nameLen + extraLen + commentLen;

    entries.push({
      name,
      isDir: name.endsWith('/'),
      flags,
      compMethod,
      compSize,
      uncompSize,
      localHeaderOffset
    });
  }
  return entries;
}

function readZipEntryData(buf, entry) {
  if (!entry || entry.isDir) return null;
  const off = entry.localHeaderOffset;
  if (off < 0 || off + 30 > buf.length) return null;
  if (buf.readUInt32LE(off) !== 0x04034b50) return null;
  const lNameLen = buf.readUInt16LE(off + 26);
  const lExtraLen = buf.readUInt16LE(off + 28);
  const dataStart = off + 30 + lNameLen + lExtraLen;
  if (dataStart + entry.compSize > buf.length) return null;
  const raw = buf.slice(dataStart, dataStart + entry.compSize);
  if (entry.compMethod === 0) return raw;
  if (entry.compMethod === 8) return zlib.inflateRawSync(raw);
  return null;
}

function readZipEntry(buf, targetName) {
  const entries = parseZipEntries(buf);
  const target = targetName.toLowerCase();
  const hit = entries.find(e => e.name === targetName || e.name.toLowerCase() === target);
  if (!hit) return null;
  return readZipEntryData(buf, hit);
}

/* Pure Node.js CRC32 + UTF-8 ZIP builder (sets 0x800 flag for Windows Explorer compatibility) */
const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function buildZipBuffer(items) {
  // items: [{ name: 'path/in/zip.txt', data: Buffer | string }]
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() & 0x1F) << 11) | ((now.getMinutes() & 0x3F) << 5) | ((now.getSeconds() >> 1) & 0x1F);
  const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7F) << 9) | (((now.getMonth() + 1) & 0x0F) << 5) | (now.getDate() & 0x1F);

  for (const item of items) {
    const cleanName = String(item.name || 'file').replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const raw = Buffer.isBuffer(item.data) ? item.data : Buffer.from(String(item.data || ''), 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const useDeflate = comp.length < raw.length;
    const body = useDeflate ? comp : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);
    const flags = 0x0800; // UTF-8 filename flag

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(flags, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(dosTime, 10);
    lh.writeUInt16LE(dosDate, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    localParts.push(lh, nameBuf, body);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(flags, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(dosTime, 12);
    ch.writeUInt16LE(dosDate, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);

    centralParts.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + body.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(items.length, 8);
  eocd.writeUInt16LE(items.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

/* ======================== XML / DOCX / XLSX / PDF EXTRACTORS ======================== */
function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      try { return String.fromCodePoint(parseInt(hex, 16)); } catch (e) { return ''; }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try { return String.fromCodePoint(parseInt(dec, 10)); } catch (e) { return ''; }
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractDocxText(buf) {
  const xmlBuf = readZipEntry(buf, 'word/document.xml');
  if (!xmlBuf) throw new Error('未能读取 Word 文档正文（word/document.xml）');
  let xml = xmlBuf.toString('utf8');
  xml = xml
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<\/w:tc>/g, '\t')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeXmlEntities(xml)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function colLettersToIndex(letters) {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseSharedStrings(xml) {
  const out = [];
  if (!xml) return out;
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRe.exec(xml)) !== null) {
    const inner = m[1];
    let text = '';
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tm;
    while ((tm = tRe.exec(inner)) !== null) text += decodeXmlEntities(tm[1]);
    out.push(text);
  }
  return out;
}

function parseWorksheetRows(sheetXml, sharedStrings) {
  const rows = [];
  if (!sheetXml) return rows;
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(sheetXml)) !== null) {
    const rowInner = rm[1];
    const rowArr = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    let fallbackCol = 0;
    while ((cm = cellRe.exec(rowInner)) !== null) {
      const attrs = cm[1] || '';
      const body = cm[2] || '';
      const refM = attrs.match(/\br="([A-Z]+)\d+"/i);
      const colIdx = refM ? colLettersToIndex(refM[1].toUpperCase()) : fallbackCol;
      fallbackCol = colIdx + 1;
      const typeM = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeM ? typeM[1] : '';

      let val = '';
      if (cellType === 'inlineStr') {
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tRe.exec(body)) !== null) val += decodeXmlEntities(tm[1]);
      } else {
        const vM = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
        if (vM) {
          const rawV = decodeXmlEntities(vM[1]);
          if (cellType === 's') {
            val = sharedStrings[parseInt(rawV, 10)] || '';
          } else if (cellType === 'b') {
            val = rawV === '1' ? 'TRUE' : 'FALSE';
          } else {
            val = rawV;
          }
        }
      }
      while (rowArr.length <= colIdx) rowArr.push('');
      rowArr[colIdx] = String(val || '').trim();
    }
    if (rowArr.some(c => c !== '')) rows.push(rowArr);
  }
  return rows;
}

function extractXlsxSheets(buf) {
  const entries = parseZipEntries(buf);
  if (!entries.length) throw new Error('无法识别的 Excel (.xlsx) 文件结构');

  const ssBuf = readZipEntry(buf, 'xl/sharedStrings.xml');
  const sharedStrings = ssBuf ? parseSharedStrings(ssBuf.toString('utf8')) : [];

  // Resolve sheet names & targets via workbook.xml + workbook.xml.rels
  const sheetList = [];
  const wbBuf = readZipEntry(buf, 'xl/workbook.xml');
  const relsBuf = readZipEntry(buf, 'xl/_rels/workbook.xml.rels');
  const relMap = {};
  if (relsBuf) {
    const relXml = relsBuf.toString('utf8');
    const relRe = /<Relationship\b([^>]+)\/?>/g;
    let m;
    while ((m = relRe.exec(relXml)) !== null) {
      const a = m[1];
      const idM = a.match(/\bId="([^"]+)"/);
      const tgtM = a.match(/\bTarget="([^"]+)"/);
      if (idM && tgtM) {
        let tgt = tgtM[1].replace(/^\/+/, '');
        if (!tgt.startsWith('xl/')) tgt = 'xl/' + tgt.replace(/^\.\//, '');
        relMap[idM[1]] = tgt;
      }
    }
  }

  if (wbBuf) {
    const wbXml = wbBuf.toString('utf8');
    const shRe = /<sheet\b([^>]+)\/?>/g;
    let m;
    while ((m = shRe.exec(wbXml)) !== null) {
      const a = m[1];
      const nameM = a.match(/\bname="([^"]+)"/);
      const ridM = a.match(/\br:id="([^"]+)"/) || a.match(/\bid="([^"]+)"/);
      const target = ridM ? relMap[ridM[1]] : null;
      if (target) sheetList.push({ name: decodeXmlEntities(nameM ? nameM[1] : 'Sheet'), target });
    }
  }

  if (!sheetList.length) {
    entries
      .filter(e => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .forEach((e, i) => sheetList.push({ name: 'Sheet' + (i + 1), target: e.name }));
  }

  const sheets = [];
  for (const sh of sheetList) {
    const shBuf = readZipEntry(buf, sh.target);
    if (!shBuf) continue;
    const rows = parseWorksheetRows(shBuf.toString('utf8'), sharedStrings);
    if (rows.length) sheets.push({ name: sh.name, rows });
  }
  return sheets;
}

function extractXlsxText(buf) {
  const sheets = extractXlsxSheets(buf);
  return sheets.map(sh => {
    const lines = sh.rows.slice(0, 120).map(r => r.join('\t'));
    return `【表格工作表：${sh.name}】\n` + lines.join('\n');
  }).join('\n\n').trim();
}

async function extractPdfText(buf) {
  const mod = await import('unpdf');
  const res = await mod.extractText(new Uint8Array(buf), { mergePages: true });
  const text = Array.isArray(res.text) ? res.text.join('\n') : String(res.text || '');
  return text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function guessAttachmentCategory(fileName) {
  const n = String(fileName || '').toLowerCase();
  if (/通知|公告|红头|文件|细则|办法|方案/.test(n)) return '原通知';
  if (/策划|流程|预案|分工|日程/.test(n)) return '策划方案';
  if (/报名|汇总|名单|登记|申请表|统计|评分|名额|\.xlsx?$|\.csv$/.test(n)) return '报名/汇总表';
  if (/发票|报销|预算|经费|清单/.test(n)) return '经费报销';
  if (/新闻|推文|稿|海报|总结|照片|\.(png|jpg|jpeg|webp|gif)$/.test(n)) return '宣传/照片';
  return '活动材料';
}

async function extractBufferText(buf, fileName) {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.docx') {
    const text = extractDocxText(buf);
    return { text, ext, fileName, warning: text.length < 10 ? '文档正文较少，可能包含图片内容' : '' };
  }
  if (ext === '.xlsx') {
    try {
      const text = extractXlsxText(buf);
      return { text, ext, fileName, warning: '' };
    } catch (err) {
      return { text: '', ext, fileName, warning: 'Excel 提取受限（' + String(err.message || err) + '）' };
    }
  }
  if (ext === '.pdf') {
    try {
      const text = await extractPdfText(buf);
      const cleanLen = text.replace(/\s+/g, '').length;
      if (cleanLen < 15) {
        return {
          text, ext, fileName, isScanned: true,
          warning: `PDF「${fileName}」可能是扫描件/纯图片版，已完整留存原文件，可粘贴文字或手动补充`
        };
      }
      return { text, ext, fileName, warning: '' };
    } catch (err) {
      return { text: '', ext, fileName, warning: `PDF「${fileName}」解析受限（${String(err.message || err)}）` };
    }
  }
  if (['.txt', '.md', '.csv', '.tsv', '.json', '.log'].includes(ext)) {
    return { text: decodeSmart(buf).trim(), ext, fileName, warning: '' };
  }
  if (ext === '.html' || ext === '.htm') {
    const html = decodeSmart(buf)
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<\/(p|div|li|tr|h[1-6]|br)>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    return { text: decodeXmlEntities(html).replace(/\n{3,}/g, '\n\n').trim(), ext, fileName, warning: '' };
  }
  if (ext === '.doc') {
    return {
      text: '', ext, fileName,
      warning: `老式 .doc「${fileName}」已归档原件；建议另存为 .docx 或复制正文粘贴解析`
    };
  }
  if (['.rar', '.7z'].includes(ext)) {
    return {
      text: '', ext, fileName,
      warning: `压缩包「${fileName}」已归档原件（当前自动拆包支持 .zip，.rar/.7z 可解压后多选文件直接拖入整合）`
    };
  }
  if (['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif'].includes(ext)) {
    return {
      text: '', ext, fileName, isImage: true,
      warning: `图片「${fileName}」已归档进活动材料库`
    };
  }
  return {
    text: '', ext, fileName,
    warning: `文件「${fileName}」已归档留存`
  };
}

async function extractFileText(filePath) {
  const baseName = path.basename(filePath);
  const buf = fs.readFileSync(filePath);
  return extractBufferText(buf, baseName);
}

/* ======================== MULTI-FILE / ZIP / FOLDER INGESTION ======================== */
function saveBufferAsAttachment(attachDir, buf, origName, category, sourcePack) {
  fs.mkdirSync(attachDir, { recursive: true });
  const cleanOrig = path.basename(String(origName || 'file'));
  const safeName = cleanOrig.replace(/[\\/:*?"<>|]/g, '_');
  const stamp = Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  const relName = stamp + '_' + safeName;
  const dest = path.join(attachDir, relName);
  fs.writeFileSync(dest, buf);
  return {
    id: 'att_' + stamp,
    name: cleanOrig,
    relPath: relName,
    size: buf.length,
    category: category || guessAttachmentCategory(cleanOrig),
    sourcePack: sourcePack || '',
    addedAt: new Date().toISOString().slice(0, 10)
  };
}

function collectPathsRecursively(inputPaths, maxFiles = 40) {
  const out = [];
  const walk = (p) => {
    if (out.length >= maxFiles) return;
    if (!p || !fs.existsSync(p)) return;
    const st = fs.statSync(p);
    if (st.isFile()) {
      const base = path.basename(p);
      if (base.startsWith('.') || base.startsWith('~$')) return;
      out.push(p);
    } else if (st.isDirectory()) {
      const items = fs.readdirSync(p);
      for (const it of items) {
        if (it.startsWith('.') || it === '__MACOSX') continue;
        walk(path.join(p, it));
        if (out.length >= maxFiles) break;
      }
    }
  };
  for (const p of (inputPaths || [])) walk(p);
  return out;
}

async function ingestFilesBundle(filePaths, attachDir) {
  const flatPaths = collectPathsRecursively(filePaths, 40);
  if (!flatPaths.length) {
    throw new Error('未找到有效文件');
  }

  const attachments = [];
  const textSegments = [];
  const warnings = [];
  const fileManifest = [];

  for (const fp of flatPaths) {
    const baseName = path.basename(fp);
    const ext = path.extname(fp).toLowerCase();
    const buf = fs.readFileSync(fp);

    if (ext === '.zip') {
      // Archive original zip as well so nothing is lost
      const zipAtt = saveBufferAsAttachment(attachDir, buf, baseName, '原通知压缩包', '');
      attachments.push(zipAtt);
      fileManifest.push(`${baseName}（原压缩包）`);

      const entries = parseZipEntries(buf).filter(e => {
        if (e.isDir) return false;
        const bn = path.basename(e.name);
        if (!bn || bn.startsWith('.') || bn.startsWith('~$') || e.name.includes('__MACOSX/')) return false;
        return true;
      });

      if (!entries.length) {
        warnings.push(`压缩包「${baseName}」中未检测到可解压文件`);
        continue;
      }

      let unpackedCount = 0;
      for (const entry of entries.slice(0, 30)) {
        try {
          const data = readZipEntryData(buf, entry);
          if (!data) continue;
          const entryBase = path.basename(entry.name);
          const att = saveBufferAsAttachment(attachDir, data, entryBase, guessAttachmentCategory(entryBase), baseName);
          attachments.push(att);
          unpackedCount++;
          fileManifest.push(`  ├─ ${entry.name}`);

          const ex = await extractBufferText(data, entryBase);
          if (ex.text && ex.text.trim()) {
            textSegments.push({ name: entryBase, text: ex.text.trim(), ext: ex.ext });
          } else if (ex.warning) {
            warnings.push(ex.warning);
          }
        } catch (err) {
          warnings.push(`压缩包内文件「${entry.name}」读取失败：${String(err.message || err)}`);
        }
      }
      if (unpackedCount > 0 && entries.length > 30) {
        warnings.push(`压缩包「${baseName}」文件较多，已优先展开前 30 个文件（原压缩包已完整留存）`);
      }
    } else {
      const att = saveBufferAsAttachment(attachDir, buf, baseName, guessAttachmentCategory(baseName), '');
      attachments.push(att);
      fileManifest.push(baseName);

      const ex = await extractBufferText(buf, baseName);
      if (ex.text && ex.text.trim()) {
        textSegments.push({ name: baseName, text: ex.text.trim(), ext: ex.ext });
      } else if (ex.warning) {
        warnings.push(ex.warning);
      }
    }
  }

  // Prioritize main notice documents (.docx/.pdf/.txt/.md) before spreadsheets (.xlsx/.csv)
  const scoreSeg = (s) => {
    let sc = 0;
    if (/通知|公告|方案|细则|文件/.test(s.name)) sc += 50;
    if (['.docx', '.pdf', '.txt', '.md'].includes(s.ext)) sc += 20;
    if (['.xlsx', '.csv'].includes(s.ext)) sc -= 10;
    return sc;
  };
  textSegments.sort((a, b) => scoreSeg(b) - scoreSeg(a));

  const primaryName = (textSegments[0] && textSegments[0].name) || path.basename(flatPaths[0]);
  const combinedText = textSegments.length
    ? textSegments.map((s, idx) => {
        const header = textSegments.length > 1 ? `===== 文档 ${idx + 1}：${s.name} =====\n` : '';
        return header + s.text.slice(0, idx === 0 ? 9000 : 3500);
      }).join('\n\n')
    : '';

  return {
    primaryName,
    combinedText,
    attachments,
    fileManifest,
    warning: warnings.slice(0, 4).join('；')
  };
}

/* ======================== STUDENT ROSTER TABLE LOADER (.xlsx / .csv / .txt) ======================== */
function readRosterFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const baseName = path.basename(filePath);
  const buf = fs.readFileSync(filePath);
  if (ext === '.xlsx') {
    const sheets = extractXlsxSheets(buf);
    if (!sheets.length) throw new Error('Excel 文件中未读取到有效数据行');
    return {
      ok: true,
      kind: 'xlsx',
      name: baseName,
      sheets: sheets.map(sh => ({ name: sh.name, rows: sh.rows }))
    };
  }
  const text = decodeSmart(buf);
  return {
    ok: true,
    kind: 'text',
    name: baseName,
    text
  };
}

/* ======================== BATCH FILE RENAME BY STUDENT ROSTER ======================== */
function batchRenameByRoster(filePaths, students, outputDir, materialTag) {
  fs.mkdirSync(outputDir, { recursive: true });
  const safeTag = String(materialTag || '').trim().replace(/[\\/:*?"<>|]/g, '_');
  const matched = [];
  const unmatched = [];
  const usedTargets = new Set();

  for (const fp of filePaths) {
    if (!fs.existsSync(fp) || !fs.statSync(fp).isFile()) continue;
    const origName = path.basename(fp);
    const ext = path.extname(origName);
    const stem = origName.slice(0, origName.length - ext.length);

    let hit = students.find(s => s.sid && stem.includes(s.sid));
    if (!hit) {
      // Match longest name first to avoid short name substring collisions
      const sorted = students.slice().sort((a, b) => (b.n || '').length - (a.n || '').length);
      hit = sorted.find(s => s.n && s.n.length >= 2 && stem.includes(s.n));
    }

    if (hit) {
      const parts = [hit.cls || '', hit.sid || '', hit.n || '', safeTag].filter(Boolean);
      let newBase = parts.join('_').replace(/[\\/:*?"<>|]/g, '_');
      let destName = newBase + ext;
      let n = 2;
      while (usedTargets.has(destName.toLowerCase()) || fs.existsSync(path.join(outputDir, destName))) {
        destName = `${newBase}_${n}${ext}`;
        n++;
      }
      usedTargets.add(destName.toLowerCase());
      fs.copyFileSync(fp, path.join(outputDir, destName));
      matched.push({ origName, newName: destName, student: hit.n, sid: hit.sid, cls: hit.cls });
    } else {
      unmatched.push(origName);
    }
  }
  return { ok: true, outputDir, matched, unmatched };
}

/* ======================== FULL MIGRATION PACK (DATA + ATTACHMENTS, OPTIONAL AES-256-GCM) ======================== */
const ENC_MAGIC = Buffer.from('WBENC1', 'ascii'); // 6 bytes

function encryptBuffer(plainBuf, password) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(String(password), salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([ENC_MAGIC, salt, iv, tag, enc]);
}

function decryptBuffer(encBuf, password) {
  if (!Buffer.isBuffer(encBuf) || encBuf.length < 50 || !encBuf.slice(0, 6).equals(ENC_MAGIC)) {
    throw new Error('不是有效的加密迁移包');
  }
  const salt = encBuf.slice(6, 22);
  const iv = encBuf.slice(22, 34);
  const tag = encBuf.slice(34, 50);
  const body = encBuf.slice(50);
  const key = crypto.scryptSync(String(password || ''), salt, 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch (e) {
    throw new Error('迁移包解密失败：密码不正确或文件已损坏');
  }
}

function isEncryptedMigrationFile(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const head = Buffer.alloc(6);
    const n = fs.readSync(fd, head, 0, 6, 0);
    return n === 6 && head.equals(ENC_MAGIC);
  } finally {
    fs.closeSync(fd);
  }
}

function exportFullMigrationPack(dataObj, attachDir, outPath, password) {
  const items = [];
  const meta = {
    format: 'counselor-workbench-migration',
    version: '1.0.1',
    exportedAt: new Date().toISOString(),
    encrypted: !!(password && String(password).trim())
  };
  items.push({ name: 'manifest.json', data: Buffer.from(JSON.stringify(meta, null, 2), 'utf8') });
  items.push({ name: 'workbench-data.json', data: Buffer.from(JSON.stringify(dataObj || {}, null, 2), 'utf8') });

  let attCount = 0;
  if (attachDir && fs.existsSync(attachDir)) {
    for (const fn of fs.readdirSync(attachDir)) {
      if (fn.startsWith('.')) continue;
      const fp = path.join(attachDir, fn);
      if (!fs.statSync(fp).isFile()) continue;
      items.push({ name: 'attachments/' + fn, data: fs.readFileSync(fp) });
      attCount++;
    }
  }
  const zipBuf = buildZipBuffer(items);
  const outBuf = (password && String(password).trim()) ? encryptBuffer(zipBuf, String(password).trim()) : zipBuf;
  fs.writeFileSync(outPath, outBuf);
  return { ok: true, path: outPath, size: outBuf.length, attachments: attCount, encrypted: !!(password && String(password).trim()) };
}

function importFullMigrationPack(packPath, attachDir, password) {
  const raw = fs.readFileSync(packPath);
  const isEnc = raw.length >= 6 && raw.slice(0, 6).equals(ENC_MAGIC);
  if (isEnc && (!password || !String(password).trim())) {
    return { ok: false, needPassword: true, error: '该迁移包已加密，请输入备份密码' };
  }
  const zipBuf = isEnc ? decryptBuffer(raw, String(password).trim()) : raw;
  const entries = parseZipEntries(zipBuf);
  const dataEntry = entries.find(e => e.name === 'workbench-data.json');
  if (!dataEntry) {
    throw new Error('迁移包中缺少 workbench-data.json，可能不是工作台迁移包');
  }
  const dataRaw = readZipEntryData(zipBuf, dataEntry);
  const dataObj = JSON.parse(dataRaw.toString('utf8'));
  let restoredAtts = 0;
  fs.mkdirSync(attachDir, { recursive: true });
  for (const e of entries) {
    if (e.isDir || !e.name.startsWith('attachments/')) continue;
    const base = path.basename(e.name);
    if (!base || base.startsWith('.')) continue;
    const buf = readZipEntryData(zipBuf, e);
    if (buf) {
      fs.writeFileSync(path.join(attachDir, base), buf);
      restoredAtts++;
    }
  }
  return { ok: true, data: dataObj, restoredAtts };
}

/* ======================== LIGHTWEIGHT AI CHAT FILE EXTRACTOR (NO ATTACHMENT POLLUTION) ======================== */
async function extractFilesForAi(filePaths) {
  const flatPaths = collectPathsRecursively(filePaths, 12);
  const results = [];
  for (const fp of flatPaths) {
    try {
      const baseName = path.basename(fp);
      const ext = path.extname(fp).toLowerCase();
      const buf = fs.readFileSync(fp);
      let text = '';
      let warning = '';

      if (ext === '.zip') {
        const entries = parseZipEntries(buf).filter(e => !e.isDir && path.basename(e.name) && !path.basename(e.name).startsWith('.') && !e.name.includes('__MACOSX/'));
        const segs = [];
        for (const en of entries.slice(0, 12)) {
          try {
            const d = readZipEntryData(buf, en);
            if (!d) continue;
            const bn = path.basename(en.name);
            const ex = await extractBufferText(d, bn);
            if (ex.text && ex.text.trim()) {
              segs.push(`【压缩包内：${en.name}】\n${ex.text.trim().slice(0, 3500)}`);
            }
          } catch (e2) {}
        }
        text = segs.join('\n\n');
        if (!text) warning = `压缩包共 ${entries.length} 个文件，未提取到纯文本`;
      } else {
        const ex = await extractBufferText(buf, baseName);
        text = (ex.text || '').trim();
        warning = ex.warning || '';
      }

      results.push({
        name: baseName,
        ext,
        size: buf.length,
        chars: text.length,
        text: text.slice(0, 14000),
        preview: text.slice(0, 260),
        warning
      });
    } catch (err) {
      results.push({
        name: path.basename(fp),
        ext: path.extname(fp).toLowerCase(),
        size: 0,
        chars: 0,
        text: '',
        preview: '',
        warning: '读取失败：' + String((err && err.message) || err)
      });
    }
  }
  return results;
}

/* ======================== PURE-JS NATIVE OOXML (.xlsx) WRITER ======================== */
function xmlEscape(v) {
  return String(v == null ? '' : v)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function indexToColLetters(idx) {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function sanitizeSheetName(raw, usedSet, fallbackIdx) {
  let s = String(raw || '').replace(/[\[\]\*\?:\/\\]/g, '_').trim();
  if (!s) s = '工作表' + (fallbackIdx + 1);
  if (s.length > 31) s = s.slice(0, 31);
  let cand = s;
  let seq = 2;
  while (usedSet.has(cand.toLowerCase())) {
    const suffix = '_' + seq;
    cand = s.slice(0, Math.max(1, 31 - suffix.length)) + suffix;
    seq++;
  }
  usedSet.add(cand.toLowerCase());
  return cand;
}

function visualCharWidth(str) {
  let w = 0;
  for (const ch of String(str || '')) {
    w += ch.charCodeAt(0) > 127 ? 2.05 : 1.05;
  }
  return w;
}

function buildWorksheetXml(headers, rows) {
  const hdrs = Array.isArray(headers) ? headers.map(h => String(h == null ? '' : h)) : [];
  const dataRows = Array.isArray(rows) ? rows : [];
  const colCount = Math.max(
    hdrs.length,
    dataRows.reduce((mx, r) => Math.max(mx, Array.isArray(r) ? r.length : 0), 0),
    1
  );

  // Estimate column widths across header + first 300 rows
  const widths = new Array(colCount).fill(10);
  for (let c = 0; c < hdrs.length; c++) {
    widths[c] = Math.max(widths[c], visualCharWidth(hdrs[c]) + 4);
  }
  const sampleLimit = Math.min(dataRows.length, 300);
  for (let r = 0; r < sampleLimit; r++) {
    const row = Array.isArray(dataRows[r]) ? dataRows[r] : [];
    for (let c = 0; c < row.length; c++) {
      const cellStr = String(row[c] == null ? '' : row[c]);
      const firstLine = cellStr.split(/\r?\n/)[0] || '';
      widths[c] = Math.max(widths[c], Math.min(44, visualCharWidth(firstLine) + 3));
    }
  }

  const colsXml = '<cols>' + widths.map((w, i) =>
    `<col min="${i + 1}" max="${i + 1}" width="${Math.max(10, Math.min(44, w)).toFixed(1)}" customWidth="1"/>`
  ).join('') + '</cols>';

  const rowXmlParts = [];
  let rowNum = 1;
  if (hdrs.length) {
    const cells = hdrs.map((h, c) => {
      const ref = indexToColLetters(c) + rowNum;
      return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${xmlEscape(h)}</t></is></c>`;
    }).join('');
    rowXmlParts.push(`<row r="${rowNum}" ht="24" customHeight="1">${cells}</row>`);
    rowNum++;
  }

  for (let r = 0; r < dataRows.length; r++) {
    const row = Array.isArray(dataRows[r]) ? dataRows[r] : [];
    const cells = [];
    for (let c = 0; c < colCount; c++) {
      const val = row[c] == null ? '' : String(row[c]);
      const ref = indexToColLetters(c) + rowNum;
      // Always emit inlineStr with text style s="2" (numFmtId=49 '@') so 18-digit ID cards,
      // long student IDs, leading zeros, and dorm codes never convert to scientific notation or dates.
      cells.push(`<c r="${ref}" t="inlineStr" s="2"><is><t xml:space="preserve">${xmlEscape(val)}</t></is></c>`);
    }
    rowXmlParts.push(`<row r="${rowNum}">${cells.join('')}</row>`);
    rowNum++;
  }

  const freezeXml = hdrs.length
    ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';

  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    freezeXml +
    '<sheetFormatPr defaultRowHeight="20"/>' +
    colsXml +
    '<sheetData>' + rowXmlParts.join('') + '</sheetData>' +
    '</worksheet>';
}

function buildXlsxBuffer(sheetsInput) {
  const rawSheets = Array.isArray(sheetsInput) ? sheetsInput : (sheetsInput ? [sheetsInput] : []);
  const normSheets = rawSheets.length ? rawSheets : [{ name: '工作表1', headers: [], rows: [] }];
  const usedNames = new Set();
  const sheets = normSheets.map((sh, i) => ({
    name: sanitizeSheetName(sh && sh.name, usedNames, i),
    headers: (sh && sh.headers) || [],
    rows: (sh && sh.rows) || []
  }));

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    sheets.map((_, i) =>
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    ).join('') +
    '</Types>';

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets>' +
    sheets.map((sh, i) =>
      `<sheet name="${xmlEscape(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    ).join('') +
    '</sheets></workbook>';

  const wbRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets.map((_, i) =>
      `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    ).join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    '</Relationships>';

  // Styles: xf 0 = default, xf 1 = header (bold, light slate fill, thin border, text @), xf 2 = data cell (thin border, text @)
  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2">' +
      '<font><sz val="11"/><name val="Microsoft YaHei"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FF1F2329"/><name val="Microsoft YaHei"/></font>' +
    '</fonts>' +
    '<fills count="3">' +
      '<fill><patternFill patternType="none"/></fill>' +
      '<fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F7"/><bgColor indexed="64"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="2">' +
      '<border><left/><right/><top/><bottom/><diagonal/></border>' +
      '<border>' +
        '<left style="thin"><color rgb="FFDDE2EB"/></left>' +
        '<right style="thin"><color rgb="FFDDE2EB"/></right>' +
        '<top style="thin"><color rgb="FFDDE2EB"/></top>' +
        '<bottom style="thin"><color rgb="FFDDE2EB"/></bottom>' +
        '<diagonal/>' +
      '</border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="3">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>' +
      '<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
    '</cellXfs>' +
    '</styleSheet>';

  const zipItems = [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypesXml, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRelsXml, 'utf8') },
    { name: 'xl/workbook.xml', data: Buffer.from(workbookXml, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(wbRelsXml, 'utf8') },
    { name: 'xl/styles.xml', data: Buffer.from(stylesXml, 'utf8') }
  ];
  sheets.forEach((sh, i) => {
    zipItems.push({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: Buffer.from(buildWorksheetXml(sh.headers, sh.rows), 'utf8')
    });
  });
  return buildZipBuffer(zipItems);
}

module.exports = {
  decodeSmart,
  parseZipEntries,
  readZipEntry,
  buildZipBuffer,
  buildXlsxBuffer,
  extractDocxText,
  extractXlsxSheets,
  extractXlsxText,
  extractPdfText,
  extractFileText,
  extractBufferText,
  saveBufferAsAttachment,
  ingestFilesBundle,
  extractFilesForAi,
  readRosterFile,
  batchRenameByRoster,
  guessAttachmentCategory,
  isEncryptedMigrationFile,
  exportFullMigrationPack,
  importFullMigrationPack
};
