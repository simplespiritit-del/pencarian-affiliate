/**
 * Google Apps Script (kode.gs) - CRUD Pencarian Link Affiliate Shopee
 *
 * Cara Deploy:
 * 1. Buka Google Spreadsheet Anda -> menu Ekstensi (Extensions) -> Apps Script.
 * 2. Ganti isi file Kode.gs dengan seluruh kode ini, lalu simpan (Ctrl+S).
 * 3. Klik "Terapkan" (Deploy) -> "Deployment baru" (New deployment).
 * 4. Pilih jenis: "Aplikasi web" (Web app).
 *    - Jalankan sebagai (Execute as): Saya (Me)
 *    - Yang memiliki akses (Who has access): Siapa saja (Anyone)
 * 5. Klik "Terapkan" (Deploy), berikan izin akses jika diminta, lalu salin URL Web App (/exec).
 * 6. Tempel URL tersebut ke Pengaturan di aplikasi web atau ke variabel DEFAULT_APPS_SCRIPT_URL di index.html.
 */

const CONFIG = {
  SHEET_ID: "11cAhK7eBbhXQv9j7NuJ3kPslas4lgYFeKZGo5oU7gG4",
  // Nama tab yang boleh diakses halaman web
  SHEETS: ["datalinkhp", "datalinkasesoris"],
  // Opsional: isi string acak (mis. 'rahasia-123') jika ingin mengamankan API.
  // Jika diisi, masukkan token yang sama di Pengaturan aplikasi web.
  API_TOKEN: "",
};

function doGet(e) {
  try {
    const params = e && e.parameter ? e.parameter : {};
    verifyToken_(params.token);

    const action = String(params.action || "read").toLowerCase();
    if (action === "ping") {
      return jsonResponse_({
        ok: true,
        action: "ping",
        message: "Koneksi Apps Script aktif",
        timestamp: new Date().toISOString(),
      });
    }

    if (action === "read") {
      const sheet = getTargetSheet_(params.sheet);
      const items = readItems_(sheet);
      return jsonResponse_({
        ok: true,
        sheet: sheet.getName(),
        action: "read",
        items: items,
        total: items.length,
        updatedAt: new Date().toISOString(),
      });
    }

    throw new Error("Action GET tidak dikenali: " + action);
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);

    const payload = parseBody_(e);
    verifyToken_(payload.token);

    const action = String(payload.action || "").toLowerCase();
    const sheet = getTargetSheet_(payload.sheet);

    if (action === "read") {
      const items = readItems_(sheet);
      return jsonResponse_({
        ok: true,
        sheet: sheet.getName(),
        action: "read",
        items: items,
        total: items.length,
        updatedAt: new Date().toISOString(),
      });
    }

    if (action === "create") {
      const created = createItem_(sheet, payload);
      const items = readItems_(sheet);
      return jsonResponse_({
        ok: true,
        sheet: sheet.getName(),
        action: "create",
        message: "Produk berhasil ditambahkan",
        item: created,
        items: items,
        total: items.length,
        updatedAt: new Date().toISOString(),
      });
    }

    if (action === "update") {
      const updated = updateItem_(sheet, payload);
      const items = readItems_(sheet);
      return jsonResponse_({
        ok: true,
        sheet: sheet.getName(),
        action: "update",
        message: "Produk berhasil diperbarui",
        item: updated,
        items: items,
        total: items.length,
        updatedAt: new Date().toISOString(),
      });
    }

    if (action === "delete") {
      const deleted = deleteItem_(sheet, payload);
      const items = readItems_(sheet);
      return jsonResponse_({
        ok: true,
        sheet: sheet.getName(),
        action: "delete",
        message: "Produk berhasil dihapus",
        item: deleted,
        items: items,
        total: items.length,
        updatedAt: new Date().toISOString(),
      });
    }

    throw new Error("Action POST tidak dikenali: " + action);
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  } finally {
    try {
      lock.releaseLock();
    } catch (_) {
      // Abaikan jika lock belum sempat didapat
    }
  }
}

function parseBody_(e) {
  if (!e || !e.postData || !e.postData.contents) {
    return {};
  }
  try {
    return JSON.parse(e.postData.contents);
  } catch (_) {
    throw new Error("Format body JSON tidak valid.");
  }
}

function verifyToken_(incomingToken) {
  if (!CONFIG.API_TOKEN) return;
  if (String(incomingToken || "") !== CONFIG.API_TOKEN) {
    throw new Error("Token autentikasi tidak valid.");
  }
}

function getTargetSheet_(sheetName) {
  const name = String(sheetName || "");
  if (CONFIG.SHEETS.indexOf(name) === -1) {
    throw new Error("Nama tab tidak diizinkan: " + name);
  }
  const ss = CONFIG.SHEET_ID
    ? SpreadsheetApp.openById(CONFIG.SHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();

  if (!ss) {
    throw new Error("Spreadsheet tidak ditemukan.");
  }

  const target = ss.getSheetByName(name);
  if (!target) {
    throw new Error("Tab sheet " + name + " tidak ditemukan.");
  }
  return target;
}

function getSheetMeta_(sheet) {
  const lastRow = sheet.getLastRow();
  const lastCol = Math.max(sheet.getLastColumn(), 3);

  if (lastRow === 0) {
    return {
      noCol: 1,
      nameCol: 2,
      linkCol: 3,
      ketCol: 0,
      startRow: 2,
      hasHeader: false,
      lastRow: 0,
      lastCol: lastCol,
    };
  }

  const headerValues = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const header = headerValues.map((c) =>
    String(c || "")
      .trim()
      .toLowerCase(),
  );

  let noCol = header.findIndex((h) => h === "no" || h.indexOf("no") === 0) + 1;
  let nameCol = header.findIndex((h) => h.indexOf("nama") !== -1) + 1;
  let linkCol = header.findIndex((h) => h.indexOf("link") !== -1) + 1;
  // Kolom Keterangan (0 = belum ada di sheet, akan dibuat otomatis saat simpan)
  const ketCol = header.findIndex((h) => h.indexOf("keterangan") !== -1) + 1;

  if (noCol === 0) noCol = 1;
  if (nameCol === 0) nameCol = 2;
  if (linkCol === 0) linkCol = 3;

  const hasHeader = header.some(
    (h) => h.indexOf("nama") !== -1 || h.indexOf("link") !== -1,
  );
  const startRow = hasHeader ? 2 : 1;

  return {
    noCol: noCol,
    nameCol: nameCol,
    linkCol: linkCol,
    ketCol: ketCol,
    startRow: startRow,
    hasHeader: hasHeader,
    lastRow: lastRow,
    lastCol: lastCol,
  };
}

// Pastikan kolom "Keterangan" ada. Jika belum, buat header di kolom kosong berikutnya.
function ensureKetCol_(sheet, meta) {
  if (meta.ketCol > 0) return meta.ketCol;
  const col = Math.max(sheet.getLastColumn(), 3) + 1;
  sheet.getRange(1, col).setValue("Keterangan");
  meta.ketCol = col;
  meta.lastCol = Math.max(meta.lastCol, col);
  return col;
}

function normalizeLink_(raw) {
  const link = String(raw || "").trim();
  if (!link || link === "-") return "";
  if (/^https?:\/\//i.test(link)) return link;
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(link)) return "https://" + link;
  return link;
}

function readItems_(sheet) {
  const meta = getSheetMeta_(sheet);
  if (meta.lastRow < meta.startRow) {
    return [];
  }

  const values = sheet.getRange(1, 1, meta.lastRow, meta.lastCol).getValues();
  const items = [];

  for (let r = meta.startRow - 1; r < values.length; r++) {
    const row = values[r];
    const name = String(row[meta.nameCol - 1] || "").trim();
    const link = normalizeLink_(row[meta.linkCol - 1]);
    const rawNo = String(row[meta.noCol - 1] || "").trim();
    const keterangan =
      meta.ketCol > 0 ? String(row[meta.ketCol - 1] || "").trim() : "";

    if (!name && !link) continue;

    items.push({
      rowIndex: r + 1,
      no: rawNo || String(items.length + 1),
      name: name || "(Tanpa Nama)",
      link: link,
      keterangan: keterangan,
    });
  }

  return items;
}

function findNextInsertRow_(sheet, meta) {
  if (meta.lastRow < meta.startRow) {
    return meta.startRow;
  }

  const numRows = meta.lastRow - meta.startRow + 1;
  const nameVals = sheet
    .getRange(meta.startRow, meta.nameCol, numRows, 1)
    .getValues();
  const linkVals = sheet
    .getRange(meta.startRow, meta.linkCol, numRows, 1)
    .getValues();

  // Baris yang hanya berisi keterangan juga dianggap terisi agar tidak tertimpa
  const ketVals =
    meta.ketCol > 0
      ? sheet.getRange(meta.startRow, meta.ketCol, numRows, 1).getValues()
      : [];

  let lastContentOffset = -1;
  for (let i = numRows - 1; i >= 0; i--) {
    const n = String(nameVals[i][0] || "").trim();
    const l = String(linkVals[i][0] || "").trim();
    const k = ketVals.length ? String(ketVals[i][0] || "").trim() : "";
    if (n || l || k) {
      lastContentOffset = i;
      break;
    }
  }

  return lastContentOffset === -1
    ? meta.startRow
    : meta.startRow + lastContentOffset + 1;
}

function computeNextNo_(sheet, meta, targetRow) {
  // Jika baris sebelumnya atau header memakai formula (mis. ARRAYFORMULA), jangan timpa kolom No
  if (meta.hasHeader) {
    const headerNoFormula = sheet.getRange(1, meta.noCol).getFormula();
    if (headerNoFormula && /arrayformula/i.test(headerNoFormula)) {
      return null;
    }
  }

  if (targetRow > meta.startRow) {
    const prevFormula = sheet.getRange(targetRow - 1, meta.noCol).getFormula();
    if (prevFormula) {
      return null;
    }
  }

  if (meta.lastRow < meta.startRow) {
    return 1;
  }

  const numRows = targetRow - meta.startRow;
  if (numRows <= 0) return 1;

  const noVals = sheet
    .getRange(meta.startRow, meta.noCol, numRows, 1)
    .getValues();
  let maxNo = 0;
  for (let i = 0; i < noVals.length; i++) {
    const parsed = Number(String(noVals[i][0] || "").trim());
    if (!isNaN(parsed) && parsed > maxNo) {
      maxNo = parsed;
    }
  }
  return maxNo + 1;
}

function createItem_(sheet, payload) {
  const name = String(payload.name || "").trim();
  const link = normalizeLink_(payload.link);
  const keterangan = String(payload.keterangan || "").trim();

  if (!name) {
    throw new Error("Nama produk wajib diisi.");
  }

  // Pastikan header tersedia jika sheet benar-benar kosong
  if (sheet.getLastRow() === 0) {
    sheet
      .getRange(1, 1, 1, 4)
      .setValues([["No", "Nama Produk", "Link Shopee", "Keterangan"]]);
  }

  const meta = getSheetMeta_(sheet);
  if (keterangan) ensureKetCol_(sheet, meta);
  const targetRow = findNextInsertRow_(sheet, meta);

  let noValue = String(payload.no || "").trim();
  if (!noValue) {
    const computed = computeNextNo_(sheet, meta, targetRow);
    if (computed !== null) {
      noValue = computed;
    }
  }

  if (noValue !== "") {
    sheet.getRange(targetRow, meta.noCol).setValue(noValue);
  }
  sheet.getRange(targetRow, meta.nameCol).setValue(name);
  sheet.getRange(targetRow, meta.linkCol).setValue(link);
  if (meta.ketCol > 0) {
    sheet.getRange(targetRow, meta.ketCol).setValue(keterangan);
  }

  SpreadsheetApp.flush();

  return {
    rowIndex: targetRow,
    no: String(
      sheet.getRange(targetRow, meta.noCol).getDisplayValue() || noValue || "",
    ),
    name: name,
    link: link,
    keterangan: keterangan,
  };
}

function validateTargetRow_(sheet, meta, rowIndex, originalName) {
  if (
    !rowIndex ||
    isNaN(rowIndex) ||
    rowIndex < meta.startRow ||
    rowIndex > meta.lastRow
  ) {
    throw new Error("Baris data tidak valid atau sudah dihapus.");
  }

  if (
    originalName !== undefined &&
    originalName !== null &&
    String(originalName).trim() !== ""
  ) {
    const currentName = String(
      sheet.getRange(rowIndex, meta.nameCol).getValue() || "",
    ).trim();
    const expected = String(originalName).trim();
    if (
      currentName &&
      expected !== "(Tanpa Nama)" &&
      currentName !== expected
    ) {
      throw new Error(
        "Data pada baris " +
          rowIndex +
          " telah berubah di spreadsheet. Silakan Refresh Data terlebih dahulu.",
      );
    }
  }
}

function updateItem_(sheet, payload) {
  const meta = getSheetMeta_(sheet);
  const rowIndex = Number(payload.rowIndex);
  validateTargetRow_(sheet, meta, rowIndex, payload.originalName);

  const name = String(payload.name || "").trim();
  const link = normalizeLink_(payload.link);
  const keterangan = String(payload.keterangan || "").trim();
  if (!name) {
    throw new Error("Nama produk wajib diisi.");
  }

  if (keterangan) ensureKetCol_(sheet, meta);

  if (
    payload.no !== undefined &&
    payload.no !== null &&
    String(payload.no).trim() !== ""
  ) {
    const noCell = sheet.getRange(rowIndex, meta.noCol);
    if (!noCell.getFormula()) {
      noCell.setValue(String(payload.no).trim());
    }
  }

  sheet.getRange(rowIndex, meta.nameCol).setValue(name);
  sheet.getRange(rowIndex, meta.linkCol).setValue(link);
  if (meta.ketCol > 0) {
    sheet.getRange(rowIndex, meta.ketCol).setValue(keterangan);
  }

  SpreadsheetApp.flush();

  return {
    rowIndex: rowIndex,
    no: String(sheet.getRange(rowIndex, meta.noCol).getDisplayValue() || ""),
    name: name,
    link: link,
    keterangan: keterangan,
  };
}

function deleteItem_(sheet, payload) {
  const meta = getSheetMeta_(sheet);
  const rowIndex = Number(payload.rowIndex);
  validateTargetRow_(sheet, meta, rowIndex, payload.originalName);

  const deletedName = String(
    sheet.getRange(rowIndex, meta.nameCol).getValue() || "",
  ).trim();
  sheet.deleteRow(rowIndex);
  SpreadsheetApp.flush();

  return {
    rowIndex: rowIndex,
    name: deletedName,
  };
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
