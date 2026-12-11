const FORM_PATH_SNIPPET = "/pembuatan-naskah-keluar/registrasi-naskah-keluar";
const LOG_LIST_PATH_SNIPPET = "/pembuatan-naskah-keluar/log-naskah-keluar";
const LOG_DETAIL_PATH_SNIPPET = "/pembuatan-naskah-keluar/log-naskah-keluar/detail";
const STEP_DELAY_MS = 2000;

const wait = (ms = STEP_DELAY_MS) =>
  new Promise((resolve) => setTimeout(resolve, ms));

function setNativeValue(el, value) {
  if (!el) return;
  el.focus();
  const proto =
    el.tagName === "TEXTAREA"
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) {
    setter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new Event("blur", { bubbles: true }));
}

function triggerRealClick(el) {
  if (!el) return;
  const opts = { bubbles: true, cancelable: true, view: window };
  el.dispatchEvent(new PointerEvent("pointerdown", opts));
  el.dispatchEvent(new MouseEvent("mousedown", opts));
  el.dispatchEvent(new PointerEvent("pointerup", opts));
  el.dispatchEvent(new MouseEvent("mouseup", opts));
  el.click();
}

function findComboboxByExactOrScopedLabel(labelText) {
  const target = labelText.trim().toLowerCase();
  const labels = Array.from(document.querySelectorAll("label"));

  for (const lbl of labels) {
    const rawText = (lbl.textContent || "").replace(/\*/g, "").trim().toLowerCase();
    const matchesTarget = rawText === target || rawText.startsWith(target + " ");
    if (!matchesTarget && rawText !== target) continue;

    const forId = lbl.getAttribute("for");
    if (forId) {
      const direct = document.getElementById(forId);
      if (direct) return direct;
    }

    const scope =
      lbl.closest(".col-span-12, .MuiGrid-root") || lbl.parentElement;
    if (scope) {
      const comboboxes = scope.querySelectorAll("input[role='combobox']");
      if (comboboxes.length > 0) return comboboxes[0];
    }
  }
  return null;
}

function normalizeText(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreOptionMatch(optionText, queryText) {
  const optNorm = normalizeText(optionText);
  const qNorm = normalizeText(queryText);
  if (!optNorm || !qNorm) return 0;
  if (optNorm === qNorm) return 100;
  if (optNorm.startsWith(qNorm)) return 90;
  if (optNorm.includes(qNorm)) return 80;
  if (qNorm.includes(optNorm)) return 70;

  const qTokens = qNorm.split(" ").filter((t) => t.length > 2);
  if (!qTokens.length) return 0;
  const matched = qTokens.filter((t) => optNorm.includes(t)).length;
  return (matched / qTokens.length) * 60;
}

function getVisibleOptions() {
  return Array.from(
    document.querySelectorAll("[id$='-option'], [role='option'], [class*='-option']")
  ).filter((el) => el.offsetParent !== null);
}

async function waitForVisibleOptions(timeoutMs = 5000, matchQuery = "") {
  const start = Date.now();
  const qNorm = normalizeText(matchQuery);

  while (Date.now() - start < timeoutMs) {
    const opts = getVisibleOptions();
    if (opts.length > 0) {
      if (!qNorm) return opts;
      const matchedOpt = opts.some((el) =>
        normalizeText(el.textContent).includes(qNorm)
      );
      if (matchedOpt || Date.now() - start >= Math.min(timeoutMs, 2500)) {
        return opts;
      }
    }
    await wait(200);
  }
  return getVisibleOptions();
}

function getSelectedLabelText(inputEl) {
  const container = inputEl?.closest("[class*='-container']");
  if (!container) return "";
  const singleValueEl = container.querySelector("[class*='-singleValue']");
  return normalizeText(singleValueEl?.textContent || "");
}

function buildSearchCandidates(rawValue) {
  const clean = String(rawValue || "").trim();
  const candidates = [clean];

  const withoutCity = clean
    .replace(/\b(kota|kabupaten)\s+[a-z\s]+$/i, "")
    .replace(/,\s*$/, "")
    .trim();
  if (withoutCity && withoutCity !== clean) {
    candidates.push(withoutCity);
  }

  const words = clean
    .replace(/[,]/g, " ")
    .split(/\s+/)
    .filter(
      (w) =>
        w.length > 3 &&
        ![
          "badan",
          "dinas",
          "kantor",
          "balai",
          "kota",
          "kabupaten",
          "dan"
        ].includes(w.toLowerCase())
    );
  if (words.length > 0) {
    candidates.push(words[0]);
  }

  return Array.from(new Set(candidates.filter(Boolean)));
}

async function selectReactSelectValue(
  inputEl,
  targetValue,
  warnings,
  fieldLabel,
  optionsTimeoutMs = 5000,
  minScore = 30
) {
  if (!inputEl || !targetValue) return false;

  const qNorm = normalizeText(targetValue);
  const currentSelected = getSelectedLabelText(inputEl);
  if (
    currentSelected &&
    (currentSelected.includes(qNorm) || qNorm.includes(currentSelected))
  ) {
    await wait(STEP_DELAY_MS);
    return true;
  }

  const candidates = buildSearchCandidates(targetValue);

  for (let i = 0; i < candidates.length; i++) {
    const query = candidates[i];
    const control =
      inputEl.closest("[class*='-control']") || inputEl.parentElement;
    if (control) {
      triggerRealClick(control);
    }
    inputEl.focus();
    await wait(600);

    setNativeValue(inputEl, query);
    const options = await waitForVisibleOptions(optionsTimeoutMs, query);

    if (options.length > 0) {
      let best = null;
      let bestScore = 0;
      for (const opt of options) {
        const sc = Math.max(
          scoreOptionMatch(opt.textContent, targetValue),
          scoreOptionMatch(opt.textContent, query)
        );
        if (sc > bestScore) {
          bestScore = sc;
          best = opt;
        }
      }

      if (best && bestScore >= minScore) {
        best.scrollIntoView({ block: "nearest" });
        await wait(300);
        triggerRealClick(best);
        await wait(500);

        if (getVisibleOptions().length > 0) {
          inputEl.focus();
          inputEl.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "Enter",
              code: "Enter",
              keyCode: 13,
              bubbles: true
            })
          );
          await wait(400);
        }

        inputEl.dispatchEvent(new Event("blur", { bubbles: true }));
        await wait(STEP_DELAY_MS);
        return true;
      }
    }
  }

  const control = inputEl.closest("[class*='-control']") || inputEl.parentElement;
  if (control) triggerRealClick(control);
  inputEl.focus();
  setNativeValue(inputEl, candidates[candidates.length - 1] || targetValue);
  await wait(STEP_DELAY_MS);

  warnings.push(`${fieldLabel}: pilih manual "${targetValue}"`);
  return false;
}

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function attachFileToNaskah(filePayload, fallbackFileName, warnings) {
  const fileInput = document.querySelector(
    'input[type="file"][accept*="wordprocessingml"], input[type="file"][accept*="pdf"]'
  );
  const section = fileInput?.closest("section");
  const dropzone = section?.querySelector("div[role='presentation']");
  const browseBtn = section?.querySelector("button");

  if (!fileInput) {
    warnings.push("Input File Naskah tidak ditemukan");
    return false;
  }

  if (filePayload?.base64) {
    try {
      const uint8 = base64ToUint8Array(filePayload.base64);
      const fileObj = new File([uint8], filePayload.name, {
        type: filePayload.type,
        lastModified: Date.now()
      });

      const dt = new DataTransfer();
      dt.items.add(fileObj);

      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));

      await wait(STEP_DELAY_MS);

      const displayInput = section?.querySelector("input#file");
      if (displayInput && displayInput.value) {
        if (dropzone) {
          dropzone.style.outline = "2px solid #16a34a";
          dropzone.style.backgroundColor = "#f0fdf4";
        }
        return true;
      }
    } catch (err) {
      console.error("Gagal attach file:", err);
    }
  }

  if (dropzone) {
    dropzone.style.outline = "3px solid #0284c7";
    dropzone.style.backgroundColor = "#f0f9ff";
  }
  if (browseBtn) {
    browseBtn.style.outline = "3px solid #16a34a";
  }

  const targetName = filePayload?.name || fallbackFileName;
  if (targetName && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(targetName);
    } catch (_) {}
  }
  if (targetName) {
    warnings.push(`Pilih manual (nama file sudah di-copy): ${targetName}`);
  }
  return false;
}

function findSaveButton() {
  const buttons = Array.from(document.querySelectorAll("button"));
  return (
    buttons.find((btn) => {
      const txt = (btn.textContent || "").trim().toLowerCase();
      return (
        (btn.type === "submit" || btn.getAttribute("form") === "form") &&
        txt.includes("simpan")
      );
    }) ||
    buttons.find((btn) => (btn.textContent || "").trim().toLowerCase() === "simpan") ||
    null
  );
}

async function waitForFormElements(timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const nomorEl =
      document.querySelector('input[name="nomor"]') ||
      document.querySelector('input[placeholder*="Nomor Naskah"]');
    const halEl = document.querySelector('textarea[name="hal"]');
    if (nomorEl && halEl) return true;
    await wait(500);
  }
  return false;
}

async function handleFillForm(payload) {
  const { item, presets, file, autoClickSave } = payload;
  const warnings = [];

  const ready = await waitForFormElements();
  if (!ready) {
    chrome.runtime.sendMessage({
      type: "FORM_FILL_RESULT",
      payload: {
        itemId: item.id,
        ok: false,
        warnings: ["Form Registrasi Naskah Keluar belum termuat"],
        clickedSave: false
      }
    });
    return;
  }

  const radioKeluar = document.querySelector(
    'input[type="radio"][name="document_mode"][value="NASKAH KELUAR"]'
  );
  if (radioKeluar && !radioKeluar.checked) {
    triggerRealClick(radioKeluar);
    await wait(STEP_DELAY_MS);
  }

  await selectReactSelectValue(
    findComboboxByExactOrScopedLabel("Dikirimkan melalui"),
    presets.unitKerja,
    warnings,
    "Dikirimkan melalui",
    5000,
    30
  );

  await selectReactSelectValue(
    findComboboxByExactOrScopedLabel("Jenis Naskah"),
    presets.jenisNaskah,
    warnings,
    "Jenis Naskah",
    5000,
    30
  );

  await selectReactSelectValue(
    findComboboxByExactOrScopedLabel("Sifat Naskah"),
    presets.sifatNaskah,
    warnings,
    "Sifat Naskah",
    5000,
    30
  );

  await selectReactSelectValue(
    findComboboxByExactOrScopedLabel("Klasifikasi"),
    presets.klasifikasi,
    warnings,
    "Klasifikasi",
    5000,
    30
  );

  const nomorEl =
    document.querySelector('input[name="nomor"]') ||
    document.querySelector('input[placeholder*="Nomor Naskah"]');
  const halEl = document.querySelector('textarea[name="hal"]');
  const ringkasanEl = document.querySelector('textarea[name="ringkasan"]');

  const nomorValue =
    item.nomorNaskah || presets.nomorPattern || "B-XXX/13740/KS.200/2026";
  setNativeValue(nomorEl, nomorValue);
  await wait(STEP_DELAY_MS);

  setNativeValue(halEl, presets.hal);
  await wait(STEP_DELAY_MS);

  setNativeValue(ringkasanEl, presets.ringkasan);
  await wait(STEP_DELAY_MS);

  const tujuanEksternalInput =
    document.getElementById("tujuan_eksternal_id") ||
    findComboboxByExactOrScopedLabel("Utama Eksternal Non Srikandi");

  await selectReactSelectValue(
    tujuanEksternalInput,
    item.instansi,
    warnings,
    "Utama Eksternal Non Srikandi",
    5000,
    30
  );

  await selectReactSelectValue(
    findComboboxByExactOrScopedLabel("Verifikator"),
    presets.verifikator,
    warnings,
    "Verifikator",
    5000,
    30
  );

  await selectReactSelectValue(
    findComboboxByExactOrScopedLabel("Penandatangan"),
    presets.penandatangan,
    warnings,
    "Penandatangan",
    5000,
    30
  );

  await attachFileToNaskah(file, item.fileName, warnings);
  await wait(STEP_DELAY_MS);

  let clickedSave = false;
  if (autoClickSave) {
    const saveBtn = findSaveButton();
    if (saveBtn) {
      triggerRealClick(saveBtn);
      clickedSave = true;
      await wait(STEP_DELAY_MS);
    } else {
      warnings.push("Tombol Simpan tidak ditemukan");
    }
  }

  chrome.runtime.sendMessage({
    type: "FORM_FILL_RESULT",
    payload: {
      itemId: item.id,
      ok: warnings.length === 0,
      warnings,
      clickedSave
    }
  });
}

// --- Log Naskah Keluar -> Tunggu Tabel Load -> Deteksi Verifikator BELUM -> Klik Lihat -> Detail -> Klik Kirim Konsep ---
function getVerifikatorColumnIndex() {
  const headers = Array.from(document.querySelectorAll("table thead th"));
  const idx = headers.findIndex((th) =>
    normalizeText(th.textContent).includes("status verifikator")
  );
  return idx >= 0 ? idx : 5;
}

function isTableStillLoading() {
  const tableArea =
    document.querySelector("table")?.closest("div.overflow-auto, div.table, main") ||
    document.body;
  const txt = normalizeText(tableArea?.innerText || "");
  if (txt.includes("sedang memuat") || txt.includes("loading")) {
    return true;
  }
  const skeletons = document.querySelectorAll(
    "table tbody tr .MuiSkeleton-root, table tbody tr [class*='skeleton']"
  );
  return skeletons.length > 0;
}

async function waitForLogTableReady(timeoutMs = 15000) {
  const start = Date.now();
  let lastCount = -1;
  let stableTicks = 0;

  while (Date.now() - start < timeoutMs) {
    const dataRows = Array.from(document.querySelectorAll("table tbody tr")).filter(
      (tr) => tr.querySelectorAll("td").length >= 6
    );

    const hasVerifBadge = dataRows.some((tr) => {
      const colIdx = getVerifikatorColumnIndex();
      const cellText = normalizeText(
        tr.querySelectorAll("td")[colIdx]?.textContent || ""
      );
      return cellText.length > 0;
    });

    if (dataRows.length > 0 && hasVerifBadge && !isTableStillLoading()) {
      if (dataRows.length === lastCount) {
        stableTicks += 1;
        if (stableTicks >= 2) {
          await wait(600);
          return true;
        }
      } else {
        lastCount = dataRows.length;
        stableTicks = 0;
      }
    } else {
      lastCount = dataRows.length;
      stableTicks = 0;
    }

    await wait(350);
  }

  return (
    Array.from(document.querySelectorAll("table tbody tr")).filter(
      (tr) => tr.querySelectorAll("td").length >= 6
    ).length > 0
  );
}

function buildLogRowKey(tr, index) {
  const tds = tr.querySelectorAll("td");
  const nomor = (tds[2]?.textContent || "").trim();
  const detailHref =
    tr
      .querySelector("a[href*='/log-naskah-keluar/detail'], a[href*='/naskah-keluar/detail']")
      ?.getAttribute("href") || "";
  return detailHref || `log_row_${index}_${nomor}`;
}

async function scanLogNaskahVerifikatorBelum() {
  await waitForLogTableReady(15000);

  const verifColIdx = getVerifikatorColumnIndex();
  const rows = Array.from(document.querySelectorAll("table tbody tr")).filter(
    (tr) => tr.querySelectorAll("td").length >= 6
  );

  const items = [];
  rows.forEach((tr, i) => {
    const tds = tr.querySelectorAll("td");
    const verifText = (tds[verifColIdx]?.textContent || "").trim();
    if (/\bbelum\b/i.test(verifText)) {
      const tanggal = (tds[1]?.textContent || "").trim();
      const nomor = (tds[2]?.textContent || "").trim();
      const hal = (tds[3]?.textContent || "").trim();
      const asal = (tds[4]?.textContent || "").trim();
      const detailLink =
        tr
          .querySelector("a[href*='/log-naskah-keluar/detail'], a[href*='/naskah-keluar/detail']")
          ?.getAttribute("href") || "";

      tr.style.outline = "2px solid #0284c7";
      tr.style.backgroundColor = "#f0f9ff";

      items.push({
        key: buildLogRowKey(tr, i),
        rowIndex: i,
        tanggal,
        nomor,
        hal,
        asal,
        statusVerifikator: verifText || "BELUM",
        detailHref: detailLink
      });
    }
  });

  return items;
}

function clickLihatOnLogRow(targetKey) {
  const verifColIdx = getVerifikatorColumnIndex();
  const rows = Array.from(document.querySelectorAll("table tbody tr")).filter(
    (tr) => tr.querySelectorAll("td").length >= 6
  );

  for (let i = 0; i < rows.length; i++) {
    const tr = rows[i];
    const tds = tr.querySelectorAll("td");
    const verifText = (tds[verifColIdx]?.textContent || "").trim();
    if (!/\bbelum\b/i.test(verifText)) continue;

    const key = buildLogRowKey(tr, i);
    if (targetKey && key !== targetKey) continue;

    const lihatLink =
      tr.querySelector("a[href*='/log-naskah-keluar/detail'], a[href*='/naskah-keluar/detail']") ||
      tr.querySelector("svg title")?.parentElement;

    if (lihatLink) {
      tr.scrollIntoView({ block: "center" });
      tr.style.outline = "3px solid #16a34a";
      tr.style.backgroundColor = "#f0fdf4";
      triggerRealClick(lihatLink);
      return { ok: true, key };
    }
  }

  return { ok: false, error: "Tombol/link Lihat pada baris Log tidak ditemukan" };
}

function findKirimKonsepButton() {
  const buttons = Array.from(
    document.querySelectorAll("button, [role='button']")
  ).filter((el) => el.offsetParent !== null && !el.disabled);

  return (
    buttons.find((el) => {
      const txt = normalizeText(el.textContent);
      return txt === "kirim konsep" || txt.includes("kirim konsep");
    }) || null
  );
}

async function waitForDetailAndKirimKonsepButton(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const bodyText = normalizeText(document.body?.innerText || "");
    const hasDetailHeader = bodyText.includes("detail log naskah keluar");
    const btn = findKirimKonsepButton();
    if (hasDetailHeader && btn) {
      return btn;
    }
    await wait(400);
  }
  return findKirimKonsepButton();
}

async function clickConfirmModalIfAny() {
  await wait(800);
  const modalBtns = Array.from(
    document.querySelectorAll(".swal2-confirm, button, [role='button']")
  ).filter((el) => el.offsetParent !== null && !el.disabled);

  const confirmBtn = modalBtns.find((el) => {
    const t = normalizeText(el.textContent);
    return (
      el.classList.contains("swal2-confirm") ||
      t === "ya" ||
      t === "kirim" ||
      t === "kirim konsep" ||
      t === "konfirmasi" ||
      t === "ok"
    );
  });

  if (confirmBtn) {
    triggerRealClick(confirmBtn);
    await wait(STEP_DELAY_MS);
    return true;
  }
  return false;
}

async function executeKirimKonsepOnLogDetail() {
  const btn = await waitForDetailAndKirimKonsepButton(15000);
  if (!btn) {
    return {
      ok: false,
      error: "Tombol Kirim Konsep belum muncul setelah halaman detail dimuat"
    };
  }

  btn.scrollIntoView({ block: "center" });
  btn.style.outline = "3px solid #16a34a";
  await wait(800);
  triggerRealClick(btn);
  await clickConfirmModalIfAny();
  await wait(STEP_DELAY_MS);

  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "FILL_FORM_ITEM") {
    handleFillForm(message.payload);
  } else if (message?.type === "SCAN_LOG_VERIFIKATOR_BELUM") {
    scanLogNaskahVerifikatorBelum().then((items) => {
      sendResponse({ ok: true, items });
    });
    return true;
  } else if (message?.type === "CLICK_LIHAT_LOG_ITEM") {
    waitForLogTableReady(15000).then(() => {
      const res = clickLihatOnLogRow(message.key || "");
      sendResponse(res);
    });
    return true;
  } else if (message?.type === "EXECUTE_KIRIM_KONSEP_LOG_DETAIL") {
    executeKirimKonsepOnLogDetail().then((res) => sendResponse(res));
    return true;
  }
});

if (window.location.pathname.includes(FORM_PATH_SNIPPET)) {
  let formReadySent = false;
  const notifyFormReadyDelayed = () => {
    if (formReadySent) return;
    formReadySent = true;
    setTimeout(() => {
      chrome.runtime.sendMessage({ type: "FORM_READY" });
    }, STEP_DELAY_MS);
  };

  window.addEventListener("load", () => {
    setTimeout(notifyFormReadyDelayed, 1000);
  });
  setTimeout(notifyFormReadyDelayed, STEP_DELAY_MS);
} else if (window.location.pathname.includes(LOG_DETAIL_PATH_SNIPPET)) {
  waitForDetailAndKirimKonsepButton(15000).then(() => {
    setTimeout(() => {
      chrome.runtime.sendMessage({ type: "LOG_KONSEP_DETAIL_READY" });
    }, STEP_DELAY_MS);
  });
} else if (
  window.location.pathname.includes(LOG_LIST_PATH_SNIPPET) ||
  window.location.pathname.includes("/pembuatan-naskah-keluar/naskah-keluar")
) {
  waitForLogTableReady(15000).then(() => {
    setTimeout(() => {
      chrome.runtime.sendMessage({ type: "LOG_KONSEP_LIST_READY" });
    }, 1000);
  });
}