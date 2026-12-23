// ---------- Helper Animasi Tutup Modal ----------
function closeModalAnim(back, after) {
    if (!back || back.classList.contains('closing')) return;
    back.classList.add('closing');
    setTimeout(() => {
        back.remove();
        if (after) after();
    }, 160);
}

// ---------- Pop-up buatan sendiri (Gaya 2-layer dark blue seperti referensi screenshot) ----------
function modal({ title, message = '', input = null, ok = 'OK', cancel = 'Batal', danger = false }) {
    return new Promise(resolve => {
        const back = document.createElement('div');
        back.className = 'mback';
        const box = document.createElement('div');
        box.className = 'modal';
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-modal', 'true');
        const h = document.createElement('h3');
        h.textContent = title;
        box.appendChild(h);

        let field = null;
        if (message || input !== null) {
            const inner = document.createElement('div');
            inner.className = 'm-inner';
            if (message) {
                const p = document.createElement('p');
                p.textContent = message;
                if (input === null) p.style.marginBottom = '0';
                inner.appendChild(p);
            }
            if (input !== null) {
                field = document.createElement('input');
                field.type = 'text';
                field.value = input;
                field.maxLength = 60;
                inner.appendChild(field);
            }
            box.appendChild(inner);
        }

        const btns = document.createElement('div');
        btns.className = 'mbtns';
        if (cancel) {
            const c = document.createElement('button');
            c.type = 'button';
            c.textContent = cancel;
            c.addEventListener('click', () => close(null));
            btns.appendChild(c);
        }
        const okB = document.createElement('button');
        okB.type = 'button';
        okB.textContent = ok;
        okB.className = danger ? 'danger' : 'primary';
        okB.addEventListener('click', () => close(field ? (field.value.trim() || null) : true));
        btns.appendChild(okB);
        box.appendChild(btns);
        back.appendChild(box);
        back.addEventListener('mousedown', e => { if (e.target === back) close(null); });
        document.body.appendChild(back);

        const before = document.activeElement;
        let closed = false;
        function onKey(e) {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); }
            else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); e.stopPropagation(); okB.click(); }
        }
        document.addEventListener('keydown', onKey, true);
        function close(value) {
            if (closed) return;
            closed = true;
            document.removeEventListener('keydown', onKey, true);
            closeModalAnim(back, () => {
                if (before && before.focus) before.focus();
                resolve(value);
            });
        }
        if (field) { field.focus(); field.select(); } else okB.focus();
    });
}
const tell = (title, message) => modal({ title, message, cancel: null });
const askConfirm = (title, message, ok = 'Ya', danger = false) => modal({ title, message, ok, danger }).then(v => v === true);
const askText = (title, message, value) => modal({ title, message, input: value, ok: 'Simpan' });
const fileSafe = n => (n || '').replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'tierlist';

const APP_VERSION = '8.0';
console.log('Tierlist app.js versi', APP_VERSION);
function showFatal(msg) {
    const el = document.getElementById('status');
    if (el) { el.textContent = 'Error: ' + msg; el.style.color = '#ff5c6c'; }
}
window.addEventListener('error', e => showFatal(`${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`));
window.addEventListener('unhandledrejection', e => showFatal(String((e.reason && e.reason.message) || e.reason)));

// ---------- Data & Mode Lihat Saja (View-Only) ----------
let viewOnly = false;
let viewOnlyName = '';

const state = {
    tiers: [
        { id: 't1', name: 'S', color: '#e5534b', items: [], desc: '' },
        { id: 't2', name: 'A', color: '#e8943a', items: [], desc: '' },
        { id: 't3', name: 'B', color: '#e5c94b', items: [], desc: '' },
        { id: 't4', name: 'C', color: '#6fbf5f', items: [], desc: '' },
        { id: 't5', name: 'D', color: '#4f9de0', items: [], desc: '' },
    ],
    pool: [],
    images: {},
};
state.exportedAt = 0;
state.updatedAt = 0;
state.desc = '';
state.props = {};          // id utama -> [{ t, v }]
state.savedValues = [];    // daftar isi (value) properti yang sengaja disimpan user untuk autocomplete
state.crops = {};          // id gambar (utama atau slide) -> { x: 0..100, y: 0..100, z: 1..3 }
state.slides = {};         // id utama -> [idSlide2, idSlide3, ...] (tetap dihitung 1 item & 1 properti)
state.slideSpeed = 8500;   // durasi per slide (ms) — default 8.5 detik agar tenang & tidak bikin pusing
state.fit = 'cover';       // 'cover' | 'contain'
state.ratio = '1:1';       // '1:1' | '3:4' | '16:9'
state.size = 88;           // 68 | 88 | 112 | 140
state.showLabels = true;   // default: tampilkan label teks di bawah gambar jika diisi
state.showHoverSize = false; // opsional: tampilkan ukuran file (KB/MB) saat hover gambar
let dragId = null;
let dragSourceZone = null;
let dragTierId = null;
let lastDroppedId = null;
let pDrag = null; // State drag berbasis Pointer Events agar scroll wheel tetap aktif saat hold item
let suppressNextClick = false;

// Status frame aktif untuk tiap item yang punya slideshow
const slideCursors = new Map(); // primaryId -> index frame saat ini

// ---------- Auto-Scroll Saat Drag Gambar atau Tier (Responsif + Scroll Wheel Aktif) ----------
let dragActive = false;
let dragClientY = 0;
let leftBottomSinceDock = false; // mencegah scroll ke bawah saat baru mengangkat gambar keluar dari inventaris
let lastDragOverTs = 0;
let autoScrollRaf = null;

function startAutoScroll() {
    if (autoScrollRaf) return;
    function tick() {
        const isPointerDrag = !!(pDrag && pDrag.started);
        if (!dragActive || (!isPointerDrag && Date.now() - lastDragOverTs > 260)) {
            autoScrollRaf = null;
            return;
        }
        const headerEl = document.getElementById('appHeader');
        const dockEl = document.getElementById('dock');
        const dockBodyEl = document.getElementById('dockBody');
        const headerBottom = headerEl ? headerEl.getBoundingClientRect().bottom : 54;
        const dockOpen = dockEl && !dockEl.classList.contains('closed');
        const dockTop = dockOpen ? dockEl.getBoundingClientRect().top : innerHeight;

        const EDGE = 90;
        const MAX_SPEED = 22;

        if (dockOpen && dragClientY >= dockTop) {
            leftBottomSinceDock = false;
            const r = dockBodyEl.getBoundingClientRect();
            if (dragClientY < r.top + 44) dockBodyEl.scrollTop -= 8;
            else if (dragClientY > r.bottom - 44) dockBodyEl.scrollTop += 8;
        } else {
            const topTrigger = headerBottom + EDGE;
            const bottomTrigger = dockTop - EDGE;
            if (dragClientY < bottomTrigger) {
                leftBottomSinceDock = true;
            }
            if (dragClientY < topTrigger) {
                const ratio = Math.min(1, Math.max(0.1, (topTrigger - dragClientY) / EDGE));
                window.scrollBy(0, -Math.round(MAX_SPEED * ratio * ratio));
            } else if (dragClientY > bottomTrigger && leftBottomSinceDock) {
                const ratio = Math.min(1, Math.max(0.1, (dragClientY - bottomTrigger) / EDGE));
                window.scrollBy(0, Math.round(MAX_SPEED * ratio * ratio));
            }
        }
        autoScrollRaf = requestAnimationFrame(tick);
    }
    autoScrollRaf = requestAnimationFrame(tick);
}

function stopAutoScroll() {
    dragActive = false;
    leftBottomSinceDock = false;
    document.getElementById('dock')?.classList.remove('dock-over');
    if (autoScrollRaf) {
        cancelAnimationFrame(autoScrollRaf);
        autoScrollRaf = null;
    }
}

const hasExternalFiles = dt => {
    if (!dt || !dt.types) return false;
    for (const t of dt.types) {
        if (t === 'Files') return true;
    }
    return false;
};

window.addEventListener('dragover', e => {
    e.preventDefault();
    if (viewOnly) return;
    if (hasExternalFiles(e.dataTransfer) && (dragId || dragTierId)) {
        dragId = null;
        dragSourceZone = null;
        dragTierId = null;
    }
    dragClientY = e.clientY;
    lastDragOverTs = Date.now();
    if (!dragActive) {
        dragActive = true;
        const dockEl = document.getElementById('dock');
        const dockTop = (dockEl && !dockEl.classList.contains('closed')) ? dockEl.getBoundingClientRect().top : innerHeight;
        leftBottomSinceDock = e.clientY < dockTop - 90;
        startAutoScroll();
    }
});
window.addEventListener('dragend', () => {
    dragId = null;
    dragSourceZone = null;
    dragTierId = null;
    clearLinkDragUI();
    stopAutoScroll();
});
window.addEventListener('drop', async e => {
    e.preventDefault();
    clearLinkDragUI();
    stopAutoScroll();
    if (viewOnly) return;
    // Fallback: jika user melepas file gambar dari komputer di area kosong halaman (di luar kotak tier/pool), tetap masukkan ke inventaris!
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        dragId = null;
        dragSourceZone = null;
        dragTierId = null;
        if (dock.classList.contains('closed')) setDock(true);
        pushUndo();
        statusEl.textContent = 'Menyimpan ke inventaris…';
        await addFiles(e.dataTransfer.files, 'pool', null);
        afterChange();
    }
});

// ---------- Penyimpanan (IndexedDB) ----------
let db = null;
let initProblem = '';
function dbNotReady() {
    tell('Penyimpanan belum siap', initProblem ? initProblem : 'Halaman masih memuat. Coba lagi sebentar.');
}
let lists = [];
let currentId = null;
const curName = () => viewOnly ? (viewOnlyName || 'Tierlist') : ((lists.find(l => l.id === currentId) || {}).name || '');

function openDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open('tierlist-db', 2);
        req.onupgradeneeded = e => {
            const tx = req.transaction, d = req.result;
            const imgs = e.oldVersion < 1 ? d.createObjectStore('images', { keyPath: 'id' }) : tx.objectStore('images');
            if (e.oldVersion < 1) d.createObjectStore('meta');
            imgs.createIndex('listId', 'listId');
            d.createObjectStore('lists', { keyPath: 'id' });
            if (e.oldVersion >= 1) {
                tx.objectStore('meta').get('state').onsuccess = ev => {
                    const old = ev.target.result;
                    if (!old) return;
                    tx.objectStore('lists').put({ id: 'l1', name: 'Tierlist 1', tiers: old.tiers, pool: old.pool, fit: old.fit || 'cover' });
                    tx.objectStore('meta').put('l1', 'current');
                };
                imgs.openCursor().onsuccess = ev => {
                    const c = ev.target.result;
                    if (!c) return;
                    c.update({ ...c.value, listId: 'l1' });
                    c.continue();
                };
            }
        };
        req.onsuccess = () => { req.result.onversionchange = () => req.result.close(); resolve(req.result); };
        req.onerror = () => reject(req.error);
        req.onblocked = () => { statusEl.textContent = 'Tutup tab Tierlist lain yang masih terbuka, lalu muat ulang halaman'; };
    });
}

function run(storeName, mode, fn) {
    return new Promise((resolve, reject) => {
        const t = db.transaction(storeName, mode);
        const request = fn(t.objectStore(storeName));
        t.oncomplete = () => resolve(request ? request.result : undefined);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
    });
}

const statusEl = document.getElementById('status');
const usageEl = document.getElementById('usage');

async function showUsage() {
    if (viewOnly) { usageEl.textContent = ''; return; }
    try {
        if (!navigator.storage || !navigator.storage.estimate) return;
        const { usage } = await navigator.storage.estimate();
        usageEl.textContent = `· ±${(usage / 1048576).toFixed(1)} MB terpakai`;
    } catch (err) { /* tidak penting */ }
}

// ---------- Pengaturan Tampilan Gambar (Ukuran, Rasio, Fit, Label, Kecepatan Slideshow) ----------
function getTileDimensions(baseSize = state.size, ratio = state.ratio) {
    const s = Number(baseSize) || 88;
    if (ratio === '3:4') return { w: s, h: Math.round(s * 4 / 3) };
    if (ratio === '16:9') return { w: Math.round(s * 16 / 9), h: s };
    return { w: s, h: s };
}

function applyFit() {
    const { w, h } = getTileDimensions();
    document.documentElement.style.setProperty('--tile-w', w + 'px');
    document.documentElement.style.setProperty('--tile-h', h + 'px');
    document.documentElement.style.setProperty('--fit', state.fit);
    document.body.classList.toggle('show-item-labels', !!state.showLabels);
}

function openViewSettings() {
    hideTip();
    const back = mk('div', 'mback');
    const box = mk('div', 'modal');
    box.appendChild(mk('h3', '', 'Tampilan gambar'));
    box.appendChild(mk('p', '', 'Atur ukuran, rasio kotak, label nama, dan kecepatan slideshow.'));

    const inner = mk('div', 'm-inner');

    function makeSegGroup(label, options, currentVal, onPick) {
        const g = mk('div', 'view-opt-group');
        g.appendChild(mk('span', 'tm-label', label));
        const row = mk('div', 'seg-row');
        const btns = [];
        options.forEach(([val, text]) => {
            const b = mk('button', 'seg-btn' + (val === currentVal ? ' active' : ''), text);
            b.type = 'button';
            b.addEventListener('click', () => {
                btns.forEach(x => x.classList.remove('active'));
                b.classList.add('active');
                onPick(val);
            });
            btns.push(b);
            row.appendChild(b);
        });
        g.appendChild(row);
        inner.appendChild(g);
    }

    makeSegGroup('Ukuran gambar', [
        [68, 'Kecil'],
        [88, 'Normal'],
        [112, 'Besar'],
        [140, 'Ekstra']
    ], state.size, val => { state.size = val; applyFit(); saveSoon(); });

    makeSegGroup('Rasio kotak', [
        ['1:1', 'Kotak (1:1)'],
        ['3:4', 'Poster (3:4)'],
        ['16:9', 'Lebar (16:9)']
    ], state.ratio, val => { state.ratio = val; applyFit(); saveSoon(); });

    makeSegGroup('Cara gambar mengisi kotak', [
        ['cover', 'Potong (Penuh)'],
        ['contain', 'Utuh']
    ], state.fit, val => { state.fit = val; applyFit(); saveSoon(); });

    makeSegGroup('Label teks di bawah gambar', [
        [false, 'Sembunyikan'],
        [true, 'Tampilkan jika diisi']
    ], !!state.showLabels, val => { state.showLabels = val; applyFit(); render(); saveSoon(); });

    makeSegGroup('Kecepatan slideshow (jika 1 item berisi banyak gambar)', [
        [5000, 'Cepat (5d)'],
        [8500, 'Normal (8.5d)'],
        [14000, 'Santai (14d)']
    ], state.slideSpeed || 8500, val => { state.slideSpeed = val; restartSlideshowTimer(); saveSoon(); });

    makeSegGroup('Info ukuran file (KB/MB) saat hover gambar', [
        [false, 'Sembunyikan'],
        [true, 'Tampilkan']
    ], !!state.showHoverSize, val => {
        state.showHoverSize = val;
        try { localStorage.setItem('tierlist-hover-size', val ? '1' : '0'); } catch (e) { /* tidak masalah */ }
    });

    const btns = mk('div', 'mbtns');
    btns.style.justifyContent = 'space-between';
    const statsB = mk('button', '', '📊 Informasi & Statistik Detail…');
    statsB.type = 'button';
    statsB.addEventListener('click', () => {
        close();
        setTimeout(openStatsModal, 170);
    });
    const okB = mk('button', 'primary', 'Selesai');
    okB.type = 'button';
    btns.append(statsB, okB);

    box.append(inner, btns);
    back.appendChild(box);
    document.body.appendChild(back);

    let closed = false;
    function close() {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        closeModalAnim(back);
    }
    function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    }
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('mousedown', e => { if (e.target === back) close(); });
    okB.addEventListener('click', close);
}

// ---------- Helper Crop & Slideshow ----------
function getCrop(imgId) {
    const c = state.crops && state.crops[imgId];
    if (!c) return { x: 50, y: 50, z: 1 };
    return {
        x: Math.max(0, Math.min(100, Number(c.x ?? 50))),
        y: Math.max(0, Math.min(100, Number(c.y ?? 50))),
        z: Math.max(1, Math.min(3, Number(c.z ?? 1))),
    };
}
function isDefaultCrop(c) {
    return !c || (Math.abs((c.x ?? 50) - 50) < 0.5 && Math.abs((c.y ?? 50) - 50) < 0.5 && Math.abs((c.z ?? 1) - 1) < 0.02);
}
function applyImgCrop(imgEl, imgId) {
    if (!imgEl) return;
    const c = getCrop(imgId);
    imgEl.style.objectPosition = `${c.x.toFixed(1)}% ${c.y.toFixed(1)}%`;
    imgEl.style.transformOrigin = `${c.x.toFixed(1)}% ${c.y.toFixed(1)}%`;
    imgEl.style.transform = c.z > 1.01 ? `scale(${c.z.toFixed(2)})` : '';
}
function cleanCrops(obj) {
    if (!obj || typeof obj !== 'object') return {};
    const out = {};
    for (const [id, c] of Object.entries(obj)) {
        if (!c || typeof c !== 'object') continue;
        const norm = {
            x: Math.round(Math.max(0, Math.min(100, Number(c.x ?? 50))) * 10) / 10,
            y: Math.round(Math.max(0, Math.min(100, Number(c.y ?? 50))) * 10) / 10,
            z: Math.round(Math.max(1, Math.min(3, Number(c.z ?? 1))) * 100) / 100,
        };
        if (!isDefaultCrop(norm)) out[id] = norm;
    }
    return out;
}

// Ambil semua id frame untuk 1 item (id utama + slide tambahan yang masih valid)
function getFrames(primaryId) {
    const extras = (state.slides && Array.isArray(state.slides[primaryId])) ? state.slides[primaryId] : [];
    return [primaryId, ...extras].filter(fid => fid in state.images);
}
function activeFrameId(primaryId) {
    const frames = getFrames(primaryId);
    if (frames.length <= 1) return primaryId;
    const cur = (slideCursors.get(primaryId) || 0) % frames.length;
    return frames[cur];
}
const liveCrops = () => Object.fromEntries(Object.entries(cleanCrops(state.crops)).filter(([id]) => id in state.images));
const liveSlides = () => {
    const primarySet = new Set([...state.pool, ...state.tiers.flatMap(t => t.items)]);
    const out = {};
    for (const [pid, arr] of Object.entries(state.slides || {})) {
        if (!primarySet.has(pid) || !Array.isArray(arr)) continue;
        const valid = arr.filter(sid => sid !== pid && sid in state.images);
        if (valid.length) out[pid] = valid;
    }
    return out;
};

// Transisi Cross-Dissolve Double-Buffer untuk kotak slideshow (tanpa kedip hitam, 100% GPU opacity)
async function transitionTileSlide(el, nextFid, nextIdx, totalFrames) {
    const img = el.querySelector('img:not(.slide-ghost)');
    const rec = state.images[nextFid];
    if (!img || !rec) return;

    // Bersihkan ghost lama jika masih ada
    el.querySelectorAll('.slide-ghost').forEach(g => g.remove());

    // Buat lapisan ghost berisi gambar lama di atas gambar utama
    const ghost = document.createElement('img');
    ghost.className = 'slide-ghost';
    ghost.src = img.src;
    ghost.style.objectPosition = img.style.objectPosition;
    ghost.style.transformOrigin = img.style.transformOrigin;
    ghost.style.transform = img.style.transform;
    el.insertBefore(ghost, img.nextSibling);

    // Pasang gambar baru di bawahnya dan tunggu decode di memori GPU selesai sebelum animasi mulai
    img.src = rec.url;
    applyImgCrop(img, nextFid);
    if (img.decode) {
        try { await img.decode(); } catch (e) { /* abaikan jika gagal decode */ }
    }

    const badge = el.querySelector('.slide-badge');
    if (badge) {
        badge.hidden = false;
        badge.textContent = `${nextIdx + 1}/${totalFrames}`;
    }

    // Jalankan animasi cross-dissolve lambat & lembut (2.2 detik murni opacity)
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            ghost.classList.add('fade-out');
        });
    });
    setTimeout(() => ghost.remove(), 2280);
}

// Timer otomatis untuk memutar gambar slideshow secara WAVY HORIZONTAL (Barengan dari kiri ke kanan di setiap barisnya!)
let slideshowInterval = null;
let waveTimers = [];
function clearWaveTimers() {
    waveTimers.forEach(t => clearTimeout(t));
    waveTimers = [];
}

function triggerSlideshowWave() {
    if (document.hidden || document.querySelector('.mback')) return;
    clearWaveTimers();

    // Kumpulkan semua item yang punya >1 slide dan sedang tampil di layar (viewport)
    const candidates = [];
    let minLeft = Infinity, maxLeft = -Infinity;
    itemEls.forEach(el => {
        const id = el.dataset.id;
        if (!id) return;
        const frames = getFrames(id);
        const badge = el.querySelector('.slide-badge');
        if (frames.length <= 1) {
            if (badge) badge.hidden = true;
            return;
        }
        const tierRow = el.closest('.tier');
        if (tierRow && tierRow.classList.contains('collapsed')) return;
        const dockEl = el.closest('#dock');
        if (dockEl && dockEl.classList.contains('closed')) return;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || r.bottom < -40 || r.top > innerHeight + 40) return;
        if (r.left < minLeft) minLeft = r.left;
        if (r.left > maxLeft) maxLeft = r.left;
        candidates.push({ el, id, frames, left: r.left });
    });

    if (!candidates.length) return;

    // Hitung frame berikutnya 1× per id unik supaya salinan Linked Item tetap sinkron di slide yang sama
    const nextIdxById = new Map();
    candidates.forEach(item => {
        if (!nextIdxById.has(item.id)) {
            const nextIdx = ((slideCursors.get(item.id) || 0) + 1) % item.frames.length;
            nextIdxById.set(item.id, nextIdx);
            slideCursors.set(item.id, nextIdx);
        }
    });

    // Sapuan gelombang horizontal dari KIRI ke KANAN secara bersamaan di semua baris (durasi sapuan ~1.5 detik)
    const spanX = Math.max(1, maxLeft - minLeft);
    const WAVE_SWEEP_MS = 1500;

    candidates.forEach(item => {
        const ratioX = spanX > 20 ? (item.left - minLeft) / spanX : 0;
        const delay = Math.round(ratioX * WAVE_SWEEP_MS);
        const timer = setTimeout(() => {
            if (document.hidden || document.querySelector('.mback')) return;
            const curFrames = getFrames(item.id);
            if (curFrames.length <= 1) return;
            const targetIdx = (nextIdxById.get(item.id) || 0) % curFrames.length;
            transitionTileSlide(item.el, curFrames[targetIdx], targetIdx, curFrames.length);
        }, delay);
        waveTimers.push(timer);
    });
}

function restartSlideshowTimer() {
    clearInterval(slideshowInterval);
    clearWaveTimers();
    const speed = Math.max(5000, Number(state.slideSpeed) || 8500);
    slideshowInterval = setInterval(triggerSlideshowWave, speed);
}
restartSlideshowTimer();

let saveTimer = null;
let dirty = false;

function saveSoon() {
    if (!db || viewOnly) return;
    dirty = true;
    statusEl.textContent = 'Menyimpan…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 300);
}
async function saveNow() {
    clearTimeout(saveTimer);
    if (!db || !currentId || viewOnly) return;
    if (dirty) { state.updatedAt = Date.now(); dirty = false; }
    try {
        await run('lists', 'readwrite', s => s.put({
            id: currentId,
            name: curName(),
            tiers: state.tiers,
            pool: state.pool,
            fit: state.fit,
            ratio: state.ratio,
            size: state.size,
            showLabels: state.showLabels,
            showLabelsV2: true,
            slideSpeed: state.slideSpeed,
            props: liveProps(),
            savedValues: cleanSavedValues(state.savedValues),
            crops: liveCrops(),
            slides: liveSlides(),
            desc: state.desc,
            exportedAt: state.exportedAt,
            updatedAt: state.updatedAt
        }));
        statusEl.textContent = 'Tersimpan';
        showUsage();
        renderStatsBadge();
        renderBackupInfo();
    } catch (err) {
        console.error(err);
        statusEl.textContent = 'Gagal menyimpan!';
    }
}
document.addEventListener('visibilitychange', () => { if (document.hidden && !viewOnly) saveNow(); });

// ---------- Export / Import (JSON) ----------
function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
    });
}

async function exportJSON() {
    try {
        if (!viewOnly) {
            if (!db) { dbNotReady(); return; }
            await saveNow();
        }
        statusEl.textContent = 'Menyiapkan export…';
        const usedIds = new Set(idsIn(state));
        const images = [];
        if (viewOnly) {
            for (const [id, rec] of Object.entries(state.images)) {
                if (!usedIds.has(id)) continue;
                images.push({ id, type: rec.blob.type, data: await blobToDataURL(rec.blob) });
            }
        } else {
            const rows = await run('images', 'readonly', s => s.index('listId').getAll(currentId));
            for (const r of rows) {
                if (!usedIds.has(r.id)) continue;
                images.push({ id: r.id, type: r.blob.type, data: await blobToDataURL(r.blob) });
            }
        }
        const payload = {
            app: 'tierlist', version: 1, name: curName(), exportedAt: new Date().toISOString(),
            tiers: state.tiers, pool: state.pool, fit: state.fit, ratio: state.ratio,
            size: state.size, showLabels: state.showLabels, slideSpeed: state.slideSpeed,
            props: liveProps(), savedValues: cleanSavedValues(state.savedValues),
            crops: liveCrops(), slides: liveSlides(), desc: state.desc, images,
        };
        const file = new Blob([JSON.stringify(payload)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = `${fileSafe(curName())}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        if (!viewOnly) {
            state.exportedAt = Date.now();
            await saveNow();
            renderBackupInfo();
        }
        statusEl.textContent = 'Export selesai';
    } catch (err) {
        console.error(err);
        statusEl.textContent = 'Export gagal';
        tell('Export gagal', err.message);
    }
}

function normalizeTierDesc(t) {
    let d = String(t.desc || '').trim();
    if (!d && Array.isArray(t.props) && t.props.length) {
        d = t.props.map(p => (p && p.t ? p.t + ': ' : '') + ((p && p.v) || '')).filter(Boolean).join('\n');
    }
    return d.slice(0, 2000);
}

// Konversi data URL -> Blob secara langsung (jauh lebih cepat daripada ratusan fetch() saat buka JSON 20MB+)
async function dataURLToBlob(dataUrl) {
    const comma = dataUrl.indexOf(',');
    if (comma !== -1 && dataUrl.slice(0, comma).includes(';base64')) {
        try {
            const mimeMatch = /^data:([^;,]+)/i.exec(dataUrl);
            const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
            const bin = atob(dataUrl.slice(comma + 1));
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return new Blob([bytes], { type: mime });
        } catch (err) { /* fallback ke fetch */ }
    }
    return await (await fetch(dataUrl)).blob();
}

async function parseAndCleanTierlistJSON(data) {
    if (!data || data.app !== 'tierlist' || data.version !== 1 || !Array.isArray(data.tiers)
        || !Array.isArray(data.pool) || !Array.isArray(data.images)) {
        throw new Error('Format file tidak dikenali.');
    }
    const blobs = new Map();
    for (const im of data.images) {
        if (typeof im.id !== 'string' || typeof im.data !== 'string' || !im.data.startsWith('data:image/')) continue;
        blobs.set(im.id, await dataURLToBlob(im.data));
    }
    const okColor = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
    // Dukung Linked Item: 1 id boleh ada di beberapa tier berbeda, tapi tidak duplikat di dalam 1 tier yang sama
    const seenPrimary = new Set();
    const tiers = data.tiers.map((t, i) => {
        const tierSeen = new Set();
        const items = (Array.isArray(t.items) ? t.items : []).filter(id => {
            if (typeof id !== 'string' || !blobs.has(id) || tierSeen.has(id)) return false;
            tierSeen.add(id);
            seenPrimary.add(id);
            return true;
        });
        return {
            id: 't' + (i + 1),
            name: String(t.name ?? ''),
            color: okColor(t.color) ? t.color : '#888888',
            items,
            collapsed: !!t.collapsed,
            desc: normalizeTierDesc(t),
        };
    });
    const pool = (Array.isArray(data.pool) ? data.pool : []).filter(id => {
        if (typeof id !== 'string' || !blobs.has(id) || seenPrimary.has(id)) return false;
        seenPrimary.add(id);
        return true;
    });

    // Proses slides supaya gambar slide tambahan tidak nyasar masuk ke pool utama
    const usedSlideIds = new Set();
    const slides = {};
    if (data.slides && typeof data.slides === 'object') {
        for (const [pid, arr] of Object.entries(data.slides)) {
            if (!seenPrimary.has(pid) || !Array.isArray(arr)) continue;
            const sids = arr.filter(id => {
                if (typeof id !== 'string' || !blobs.has(id) || seenPrimary.has(id) || usedSlideIds.has(id)) return false;
                usedSlideIds.add(id);
                return true;
            });
            if (sids.length) slides[pid] = sids;
        }
    }

    blobs.forEach((_, id) => { if (!seenPrimary.has(id) && !usedSlideIds.has(id)) pool.push(id); });
    const fit = data.fit === 'contain' ? 'contain' : 'cover';
    const ratio = ['1:1', '3:4', '16:9'].includes(data.ratio) ? data.ratio : '1:1';
    const size = [68, 88, 112, 140].includes(Number(data.size)) ? Number(data.size) : 88;
    const showLabels = data.showLabels !== undefined ? !!data.showLabels : true;
    const slideSpeed = [5000, 8500, 14000].includes(Number(data.slideSpeed)) ? Number(data.slideSpeed) : 8500;
    const props = {};
    Object.entries(data.props || {}).forEach(([oldId, list]) => {
        if (blobs.has(oldId)) {
            const c = cleanProps(list);
            if (c.length) props[oldId] = c;
        }
    });
    const crops = {};
    Object.entries(cleanCrops(data.crops)).forEach(([oldId, c]) => {
        if (blobs.has(oldId)) crops[oldId] = c;
    });
    const savedValues = cleanSavedValues(data.savedValues);

    return {
        name: String(data.name || 'Tierlist').slice(0, 60),
        desc: String(data.desc || '').slice(0, 12000),
        tiers,
        pool,
        fit,
        ratio,
        size,
        showLabels,
        slideSpeed,
        props,
        savedValues,
        crops,
        slides,
        blobs
    };
}

async function importJSON(file) {
    if (!db) { dbNotReady(); return; }
    try {
        const rawData = JSON.parse(await file.text());
        statusEl.textContent = 'Membaca file…';
        const parsed = await parseAndCleanTierlistJSON(rawData);
        const idMap = new Map([...parsed.blobs.keys()].map(k => [k, crypto.randomUUID()]));
        const remap = ids => ids.map(x => idMap.get(x));
        parsed.tiers.forEach(t => { t.items = remap(t.items); });
        const newPool = remap(parsed.pool);
        const ts = Date.now();
        const newProps = {};
        Object.entries(parsed.props).forEach(([oldId, list]) => {
            if (idMap.has(oldId)) newProps[idMap.get(oldId)] = list;
        });
        const newCrops = {};
        Object.entries(parsed.crops).forEach(([oldId, c]) => {
            if (idMap.has(oldId)) newCrops[idMap.get(oldId)] = c;
        });
        const newSlides = {};
        Object.entries(parsed.slides).forEach(([oldPid, arr]) => {
            if (idMap.has(oldPid)) newSlides[idMap.get(oldPid)] = remap(arr).filter(Boolean);
        });

        const name = String(rawData.name || file.name.replace(/\.json$/i, '') || 'Import').slice(0, 60);
        const id = 'l' + crypto.randomUUID().slice(0, 8);

        await saveNow();
        await new Promise((resolve, reject) => {
            const t = db.transaction(['images', 'lists'], 'readwrite');
            const imgStore = t.objectStore('images');
            parsed.blobs.forEach((blob, oldId) => imgStore.put({ id: idMap.get(oldId), blob, listId: id }));
            t.objectStore('lists').put({
                id, name, tiers: parsed.tiers, pool: newPool, fit: parsed.fit,
                ratio: parsed.ratio, size: parsed.size, showLabels: parsed.showLabels, showLabelsV2: true,
                slideSpeed: parsed.slideSpeed, props: newProps, savedValues: parsed.savedValues,
                crops: newCrops, slides: newSlides,
                desc: parsed.desc, exportedAt: ts, updatedAt: ts
            });
            t.oncomplete = resolve;
            t.onerror = () => reject(t.error);
            t.onabort = () => reject(t.error);
        });
        lists.push({ id, name });
        await loadList(id);
        showUsage();
        statusEl.textContent = 'Import selesai (jadi tierlist baru)';
    } catch (err) {
        console.error(err);
        statusEl.textContent = 'Import gagal';
        tell('Import gagal', err.message);
    }
}

document.getElementById('btnFit').addEventListener('click', openViewSettings);
const searchEl = document.getElementById('search');
let filterEmptyProps = false;
const btnFilterEmpty = document.getElementById('btnFilterEmpty');

btnFilterEmpty.addEventListener('click', () => {
    filterEmptyProps = !filterEmptyProps;
    btnFilterEmpty.classList.toggle('active', filterEmptyProps);
    hitCursor = -1;
    applySearch();
});

searchEl.addEventListener('input', () => {
    searchQ = searchEl.value.trim().toLowerCase();
    if (searchQ && filterEmptyProps) {
        filterEmptyProps = false;
        btnFilterEmpty.classList.remove('active');
    }
    hitCursor = -1;
    applySearch();
});
searchEl.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); jumpNext(); }
    else if (e.key === 'Escape') {
        searchEl.value = '';
        searchQ = '';
        filterEmptyProps = false;
        btnFilterEmpty.classList.remove('active');
        applySearch();
        searchEl.blur();
    }
});
document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchEl.focus(); searchEl.select(); }
});
document.getElementById('btnPng').addEventListener('click', exportPNG);
document.getElementById('backupInfo').addEventListener('click', confirmAndExport);

// ---------- Inventaris Gambar (#dock) ----------
const dock = document.getElementById('dock');
const grip = document.getElementById('dockGrip');
let dockH = 220;
try { dockH = parseInt(localStorage.getItem('tierlist-dock-h'), 10) || 220; } catch (e) { /* tidak masalah */ }

function updateBodyBottomPad() {
    const closed = dock.classList.contains('closed');
    document.body.style.paddingBottom = (closed ? 72 : (dockH + 72)) + 'px';
}

function setDock(open) {
    dock.classList.toggle('closed', !open);
    updateBodyBottomPad();
    try { localStorage.setItem('tierlist-dock', open ? 'open' : 'closed'); } catch (e) { /* tidak masalah */ }
}
document.getElementById('dockToggle').addEventListener('click', () => setDock(dock.classList.contains('closed')));
document.getElementById('dockToggle').addEventListener('dragenter', () => {
    if (!viewOnly && !dragTierId && dock.classList.contains('closed')) setDock(true);
});

const dockChrome = () => grip.offsetHeight + dock.querySelector('.dock-bar').offsetHeight;
const maxDockH = () => {
    const hdr = document.getElementById('appHeader');
    const bottom = hdr ? hdr.getBoundingClientRect().bottom : 56;
    return Math.max(120, innerHeight - bottom - dockChrome() - 12);
};
function applyDockH(h) {
    dockH = Math.min(Math.max(h, 90), maxDockH());
    dock.style.setProperty('--dock-h', dockH + 'px');
    updateBodyBottomPad();
}
let dockStart = true;
try { dockStart = localStorage.getItem('tierlist-dock') !== 'closed'; } catch (e) { /* tidak masalah */ }
applyDockH(dockH);
setDock(dockStart);
window.addEventListener('resize', () => applyDockH(dockH));

grip.addEventListener('pointerdown', e => {
    e.preventDefault();
    dock.classList.add('resizing');
    document.body.classList.add('resizing-dock');
    const chrome = dockChrome();
    const move = ev => {
        const h = innerHeight - ev.clientY - chrome;
        if (h < 50) { if (!dock.classList.contains('closed')) setDock(false); }
        else { if (dock.classList.contains('closed')) setDock(true); applyDockH(h); }
    };
    const up = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        document.removeEventListener('pointercancel', up);
        dock.classList.remove('resizing');
        document.body.classList.remove('resizing-dock');
        updateBodyBottomPad();
        try { localStorage.setItem('tierlist-dock-h', String(dockH)); } catch (err) { /* tidak masalah */ }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
});

document.getElementById('btnAddTier').addEventListener('click', () => addTier());
document.getElementById('btnAddTierTop').addEventListener('click', () => addTier());
document.getElementById('btnUndo').addEventListener('click', undo);
document.getElementById('btnRedo').addEventListener('click', redo);
document.getElementById('btnFoldAll').addEventListener('click', () => setAllFolded(true));
document.getElementById('btnUnfoldAll').addEventListener('click', () => setAllFolded(false));
document.addEventListener('keydown', e => {
    if (viewOnly) return;
    if (!(e.ctrlKey || e.metaKey)) return;
    if (document.querySelector('.mback')) return;
    const ae = document.activeElement;
    if (ae && (ae.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName))) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
});
document.getElementById('btnExport').addEventListener('click', confirmAndExport);
document.getElementById('btnImport').addEventListener('click', () => document.getElementById('importFile').click());
document.getElementById('importFile').addEventListener('change', e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) importJSON(f);
});
document.getElementById('btnHelp').addEventListener('click', openHelpModal);

// Tombol + Pilih gambar di bar inventaris & dukungan Ctrl+V (Paste gambar)
const poolFileInp = document.getElementById('poolFileInput');
document.getElementById('btnAddPoolFiles').addEventListener('click', () => {
    if (viewOnly) return;
    poolFileInp.click();
});
poolFileInp.addEventListener('change', async e => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length || viewOnly) return;
    if (dock.classList.contains('closed')) setDock(true);
    pushUndo();
    await addFiles(files, 'pool', null);
    afterChange();
});
document.addEventListener('paste', async e => {
    if (viewOnly || document.querySelector('.mback')) return;
    const ae = document.activeElement;
    if (ae && (ae.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName))) return;
    const files = [...(e.clipboardData && e.clipboardData.files ? e.clipboardData.files : [])]
        .filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    if (dock.classList.contains('closed')) setDock(true);
    pushUndo();
    await addFiles(files, 'pool', null);
    afterChange();
});

// ---------- Pop-up Panduan & Bantuan (?) ----------
function openHelpModal() {
    hideTip();
    const back = mk('div', 'mback');
    const box = mk('div', 'modal help-modal');
    box.appendChild(mk('h3', '', 'Panduan & Bantuan Personal Tierlist'));
    box.appendChild(mk('p', '', 'Ringkasan fitur, pintasan keyboard, dan solusi jika menemukan kendala.'));

    const inner = mk('div', 'm-inner');
    inner.innerHTML = `
      <div class="help-sec">
        <h4>1. Memasukkan &amp; Mengatur Gambar</h4>
        <ul class="help-list">
          <li><strong>Drag &amp; Drop:</strong> Seret satu atau banyak gambar sekaligus dari komputer langsung ke baris tier atau ke panel Inventaris di bawah.</li>
          <li><strong>Alternatif Upload:</strong> Kamu juga bisa klik tombol <code>+ Pilih gambar</code> di bar Inventaris bawah, atau tekan <code>Ctrl + V</code> untuk paste gambar dari clipboard.</li>
          <li><strong>Atur Posisi / Crop:</strong> Klik gambar lalu pilih <code>✥ Atur Posisi / Crop</code> untuk menggeser fokus gambar dan zoom tanpa memotong file aslinya.</li>
          <li><strong>Slideshow (Banyak Gambar di 1 Kotak):</strong> Tahan <code>Shift</code> saat men-drag gambar ke atas gambar lain untuk menggabungkannya jadi 1 item slideshow, atau lewat tombol <code>+ Tambah Slide</code> di pop-up gambar.</li>
          <li><strong>Linked Item (1 Item di Beberapa Tier):</strong> Tahan <code>Alt</code> saat men-drag gambar ke tier lain (atau lewat bagian <em>Tautan Tier</em> di pop-up detail) agar 1 item yang sama tampil di lebih dari 1 tier sekaligus dengan isi yang selalu sinkron. Saat di-hover, salinan pasangannya akan menyala emas dan terhubung oleh benang emas.</li>
        </ul>
      </div>
      <div class="help-sec">
        <h4>2. Properti, Autocomplete, &amp; Urutan</h4>
        <ul class="help-list">
          <li><strong>Autocomplete Cepat:</strong> Saat mengetik <em>Judul</em> properti (misal: <code>G</code> untuk <code>Game</code>), tekan <code>Tab</code> untuk langsung melengkapi teks. Tekan <code>Enter</code> saat selesai mengetik (<code>Shift + Enter</code> untuk baris baru).</li>
          <li><strong>Simpan Isi untuk Autocomplete (Opsional):</strong> Saat sedang mengetik <em>Isi</em> properti, tombol <code>📌 Simpan isi</code> akan muncul di atasnya. Klik tombol tersebut jika ingin menyimpan teks itu ke kamus autocomplete untuk gambar-gambar berikutnya.</li>
          <li><strong>Urutan Properti &amp; Label Gambar:</strong> Seret ikon titik-titik <code>⠿</code> di sebelah kiri judul properti untuk mengubah urutan (drag &amp; drop seperti baris tier). Properti paling atas (#1) akan dipakai sebagai teks label di bawah gambar jika fitur label diaktifkan di menu <em>Tampilan gambar</em>.</li>
        </ul>
      </div>
      <div class="help-sec">
        <h4>3. Pintasan Keyboard</h4>
        <ul class="help-list">
          <li><code>Ctrl + K</code> : Cari teks properti / catatan gambar</li>
          <li><code>Ctrl + Z</code> / <code>Ctrl + Y</code> : Undo / Redo (hingga 50 langkah)</li>
          <li><code>←</code> / <code>→</code> : Pindah slide / gambar saat pop-up detail terbuka (<code>Shift + ← / →</code> loncat langsung ke item berikutnya)</li>
        </ul>
      </div>
      <div class="help-sec">
        <h4>4. Kendala Drag &amp; Drop Browser (Troubleshooting)</h4>
        <div class="help-warn-box">
          <strong>Gambar di-drag (muncul tulisan "Copy") tapi tidak masuk saat dilepas?</strong><br>
          Setelah memasukkan banyak gambar dalam sesi yang panjang, sistem drag-and-drop browser Chrome/Chromium terkadang bisa mengalami <em>hang</em> dari sisi sistem operasi.<br>
          <strong>Solusi:</strong> Gunakan tombol <code>+ Pilih gambar</code> di bar Inventaris bawah, atau <strong>close dulu browsernya trus buka lagi</strong>.
        </div>
      </div>
      <a class="help-pelab" href="https://fikrisalim-ra.github.io/PE-LAB/" target="_blank" rel="noopener noreferrer">
        <img src="Asset/Mornye-PE-Lab.avif" alt="PE-Lab">
        <div class="help-pelab-text">
          <strong>Bagian dari PE-Lab</strong>
          <span>Lihat eksperimen &amp; proyek web lainnya (dibuka di tab baru agar tierlist-mu aman)</span>
        </div>
        <span class="help-pelab-cta">Buka PE-Lab ↗</span>
      </a>
    `;

    const btns = mk('div', 'mbtns');
    const okB = mk('button', 'primary', 'Mengerti');
    okB.type = 'button';
    btns.appendChild(okB);

    box.append(inner, btns);
    back.appendChild(box);
    document.body.appendChild(back);

    let closed = false;
    function close() {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        closeModalAnim(back);
    }
    function onKey(e) {
        if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(); }
    }
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('mousedown', e => { if (e.target === back) close(); });
    okB.addEventListener('click', close);
    okB.focus();
}

// ---------- Undo / Redo (Mencakup Slideshow & Crop) ----------
const MAX_UNDO = 50;
const undoStack = [], redoStack = [];
const trash = {};

const idsIn = snap => [
    ...snap.pool,
    ...snap.tiers.flatMap(t => t.items),
    ...Object.values(snap.slides || {}).flat()
];
const takeSnapshot = () => ({
    tiers: structuredClone(state.tiers),
    pool: [...state.pool],
    props: structuredClone(state.props),
    crops: structuredClone(state.crops),
    slides: structuredClone(state.slides),
});

function pushUndo() {
    if (viewOnly) return;
    undoStack.push(takeSnapshot());
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack.length = 0;
    updateUndoButtons();
}
function updateUndoButtons() {
    document.getElementById('btnUndo').disabled = viewOnly || undoStack.length === 0;
    document.getElementById('btnRedo').disabled = viewOnly || redoStack.length === 0;
}
function sweepUnreferenced() {
    if (viewOnly) return;
    const used = new Set(idsIn(state));
    for (const id of Object.keys(state.images)) {
        if (used.has(id)) continue;
        trash[id] = state.images[id];
        delete state.images[id];
        if (db) run('images', 'readwrite', s => s.delete(id)).catch(console.error);
    }
}
function pruneTrash() {
    const keep = new Set();
    [...undoStack, ...redoStack].forEach(sn => idsIn(sn).forEach(id => keep.add(id)));
    for (const id of Object.keys(trash)) {
        if (keep.has(id)) continue;
        URL.revokeObjectURL(trash[id].url);
        delete trash[id];
    }
}
function afterChange() {
    sweepUnreferenced();
    pruneTrash();
    render();
    saveSoon();
    updateUndoButtons();
}
function restore(snap) {
    const folded = new Map(state.tiers.map(t => [t.id, t.collapsed]));
    state.tiers = structuredClone(snap.tiers);
    state.tiers.forEach(t => { if (folded.has(t.id)) t.collapsed = folded.get(t.id); });
    state.pool = [...snap.pool];
    state.props = structuredClone(snap.props || {});
    state.crops = structuredClone(snap.crops || {});
    state.slides = structuredClone(snap.slides || {});
    for (const id of idsIn(snap)) {
        if (state.images[id] || !trash[id]) continue;
        state.images[id] = trash[id];
        delete trash[id];
        if (db) run('images', 'readwrite', s => s.put({ id, blob: state.images[id].blob, listId: currentId })).catch(console.error);
    }
    const known = id => id in state.images;
    state.pool = state.pool.filter(known);
    state.tiers.forEach(t => { t.items = t.items.filter(known); });
    Object.keys(state.slides).forEach(pid => {
        if (!known(pid)) { delete state.slides[pid]; return; }
        state.slides[pid] = (state.slides[pid] || []).filter(known);
        if (!state.slides[pid].length) delete state.slides[pid];
    });
    afterChange();
}
function undo() { if (viewOnly || !undoStack.length) return; redoStack.push(takeSnapshot()); restore(undoStack.pop()); }
function redo() { if (viewOnly || !redoStack.length) return; undoStack.push(takeSnapshot()); restore(redoStack.pop()); }

// ---------- Helper Gambar, Zona, & Linked Item ----------
const itemKey = (zoneId, id) => `${zoneId}::${id}`;
const tiersOfItem = id => state.tiers.filter(t => t.items.includes(id));
const isItemLinked = id => tiersOfItem(id).length > 1;
const getItemEls = id => {
    const out = [];
    itemEls.forEach(el => { if (el.dataset.id === id) out.push(el); });
    return out;
};
function listOf(zone) {
    if (zone === 'pool') return state.pool;
    const t = state.tiers.find(x => x.id === zone);
    return t ? t.items : state.pool;
}
function removeFromZone(zoneId, id) {
    if (zoneId === 'pool') {
        state.pool = state.pool.filter(x => x !== id);
    } else {
        const t = state.tiers.find(x => x.id === zoneId);
        if (t) t.items = t.items.filter(x => x !== id);
    }
}
function removeEverywhere(id) {
    state.pool = state.pool.filter(x => x !== id);
    state.tiers.forEach(t => { t.items = t.items.filter(x => x !== id); });
}
function replaceItemIdEverywhere(oldId, newId) {
    let replaced = false;
    state.tiers.forEach(t => {
        const idx = t.items.indexOf(oldId);
        if (idx !== -1) { t.items[idx] = newId; replaced = true; }
    });
    const pIdx = state.pool.indexOf(oldId);
    if (pIdx !== -1) { state.pool[pIdx] = newId; replaced = true; }
    return replaced;
}
function linkItemToTier(id, tierId, atIndex = null) {
    const target = state.tiers.find(t => t.id === tierId);
    if (!target) return false;
    state.pool = state.pool.filter(x => x !== id);
    const existingIdx = target.items.indexOf(id);
    if (existingIdx !== -1) {
        if (atIndex == null) return false;
        target.items.splice(existingIdx, 1);
    }
    const pos = (atIndex == null || atIndex > target.items.length) ? target.items.length : Math.max(0, atIndex);
    target.items.splice(pos, 0, id);
    return true;
}

const MAX_SIDE = 400;
const KEEP_BYTES = 300 * 1024;

async function isAnimated(file) {
    if (file.type === 'image/gif') return true;
    const buf = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
    const text = String.fromCharCode(...buf);
    if (file.type === 'image/webp') return text.slice(8, 12) === 'WEBP' && text.slice(12, 16) === 'VP8X' && (buf[20] & 2) !== 0;
    if (file.type === 'image/png') return text.includes('acTL');
    return false;
}

// Gunakan HTMLImageElement + ObjectURL (dan langsung revoke) untuk mencegah bug leak handle createImageBitmap(File) di Chrome
function loadImageElement(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const im = new Image();
        im.onload = () => { URL.revokeObjectURL(url); resolve(im); };
        im.onerror = err => { URL.revokeObjectURL(url); reject(err); };
        im.src = url;
    });
}

async function shrinkImageCore(file) {
    if (file.type === 'image/svg+xml' || await isAnimated(file)) return file;
    const im = await loadImageElement(file);
    const bw = im.naturalWidth || im.width, bh = im.naturalHeight || im.height;
    const longest = Math.max(bw, bh);
    if (!longest || (longest <= MAX_SIDE && file.size <= KEEP_BYTES)) return file;
    const scale = Math.min(1, MAX_SIDE / longest);
    const w = Math.max(1, Math.round(bw * scale));
    const h = Math.max(1, Math.round(bh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(im, 0, 0, w, h);
    const out = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.85));
    canvas.width = 0;
    canvas.height = 0;
    return out && out.size < file.size ? out : file;
}

async function shrinkImage(file) {
    try {
        return await Promise.race([
            shrinkImageCore(file),
            new Promise(resolve => setTimeout(() => resolve(file), 4000))
        ]);
    } catch (err) {
        console.error('Gagal mengecilkan, pakai file asli:', err);
        return file;
    }
}

async function storeFilesAsImages(files) {
    const list = [...(files || [])].filter(f => f && (f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i.test(f.name || '')));
    const newIds = [];
    for (let i = 0; i < list.length; i++) {
        statusEl.textContent = `Memproses gambar ${i + 1}/${list.length}…`;
        const blob = await shrinkImage(list[i]);
        const id = crypto.randomUUID();
        // Masukkan ke state memori lebih dulu agar gambar pasti tampil di layar walau IndexedDB sedang sibuk
        state.images[id] = { url: URL.createObjectURL(blob), blob };
        newIds.push(id);
        if (db && currentId) {
            try {
                await Promise.race([
                    run('images', 'readwrite', s => s.put({ id, blob, listId: currentId })),
                    new Promise((_, rej) => setTimeout(() => rej(new Error('DB write timeout')), 4000))
                ]);
            } catch (err) {
                console.error('Gagal menyimpan gambar ke DB:', err);
                statusEl.textContent = 'Peringatan: penyimpanan browser lambat/penuh';
            }
        }
    }
    return newIds;
}

async function addFiles(files, zone, index) {
    if (viewOnly) return;
    if (db && !currentId) { statusEl.textContent = 'Database masih memuat, coba lagi sebentar'; return; }
    const newIds = await storeFilesAsImages(files);
    const target = listOf(zone);
    const at = (index == null || index > target.length) ? target.length : index;
    target.splice(at, 0, ...newIds);
    if (newIds.length) lastDroppedId = newIds[newIds.length - 1];
}

// Gabungkan gambar lain (atau file baru) ke dalam slideshow item targetId
function mergeItemIntoSlideshow(targetId, sourceId) {
    if (!targetId || !sourceId || targetId === sourceId) return;
    removeEverywhere(sourceId);
    const sourceFrames = getFrames(sourceId);
    delete state.slides[sourceId];
    if (!state.slides[targetId]) state.slides[targetId] = [];
    sourceFrames.forEach(fid => {
        if (fid !== targetId && !state.slides[targetId].includes(fid)) {
            state.slides[targetId].push(fid);
        }
    });
    // Jika target belum punya properti tapi source punya, wariskan propertinya
    if (!hasProps(targetId) && hasProps(sourceId)) {
        state.props[targetId] = state.props[sourceId];
    }
    delete state.props[sourceId];
    lastDroppedId = targetId;
}

// ---------- Palet Warna Siap Pakai (24 Pilihan) & Konversi HEX / RGB / HSL ----------
const SWATCHES = [
    '#e5534b', '#ff6b6b', '#e8943a', '#ffa94d', '#e5c94b', '#ffd43b', '#94d82d', '#6fbf5f',
    '#38d9a9', '#2f9e8f', '#7fc4c4', '#4dabf7', '#4f9de0', '#3b6fd4', '#748ffc', '#a07be0',
    '#da77f2', '#e07bb4', '#f783ac', '#f2b5d4', '#c9ccd6', '#8b90a0', '#5c6475', '#343a46'
];

function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
    if (!m) return { r: 229, g: 83, b: 75 };
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgbToHex(r, g, b) {
    const clamp = v => Math.max(0, Math.min(255, Math.round(v)));
    return '#' + [clamp(r), clamp(g), clamp(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r: h = (g - b) / d + (g < b ? 6 : 0); break;
            case g: h = (b - r) / d + 2; break;
            case b: h = (r - g) / d + 4; break;
        }
        h /= 6;
    }
    return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}
function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    s = Math.max(0, Math.min(100, s)) / 100;
    l = Math.max(0, Math.min(100, l)) / 100;
    if (s === 0) {
        const v = Math.round(l * 255);
        return { r: v, g: v, b: v };
    }
    const hue2rgb = (p, q, t) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return {
        r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
        g: Math.round(hue2rgb(p, q, h) * 255),
        b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
    };
}
function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    const s = max === 0 ? 0 : d / max, v = max;
    if (max !== min) {
        switch (max) {
            case r: h = (g - b) / d + (g < b ? 6 : 0); break;
            case g: h = (b - r) / d + 2; break;
            case b: h = (r - g) / d + 4; break;
        }
        h /= 6;
    }
    return { h: h * 360, s, v };
}
function hsvToRgb(h, s, v) {
    h = ((h % 360) + 360) % 360 / 60;
    const i = Math.floor(h), f = h - i;
    const p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
    let r = 0, g = 0, b = 0;
    switch (i % 6) {
        case 0: r = v; g = t; b = p; break;
        case 1: r = q; g = v; b = p; break;
        case 2: r = p; g = v; b = t; break;
        case 3: r = p; g = q; b = v; break;
        case 4: r = t; g = p; b = v; break;
        case 5: r = v; g = p; b = q; break;
    }
    return { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255) };
}
function parseAnyColorInput(type, str) {
    const s = (str || '').trim();
    if (type === 'hex') {
        const m3 = /^#?([0-9a-f]{3})$/i.exec(s);
        if (m3) return '#' + m3[1].split('').map(c => c + c).join('').toLowerCase();
        const m6 = /^#?([0-9a-f]{6})$/i.exec(s);
        if (m6) return '#' + m6[1].toLowerCase();
    } else if (type === 'rgb') {
        const nums = s.match(/\d+/g);
        if (nums && nums.length >= 3) return rgbToHex(+nums[0], +nums[1], +nums[2]);
    } else if (type === 'hsl') {
        const nums = s.match(/\d+(\.\d+)?/g);
        if (nums && nums.length >= 3) {
            const { r, g, b } = hslToRgb(+nums[0], +nums[1], +nums[2]);
            return rgbToHex(r, g, b);
        }
    }
    return null;
}

const PALETTE = ['#e5534b', '#e8943a', '#e5c94b', '#6fbf5f', '#4f9de0', '#a07be0', '#e07bb4', '#7fc4c4'];
function addTier(at) {
    if (viewOnly) return;
    pushUndo();
    const newTier = {
        id: 't' + crypto.randomUUID().slice(0, 8),
        name: 'Baru',
        color: PALETTE[state.tiers.length % PALETTE.length],
        items: [],
        desc: '',
    };
    state.tiers.splice(at == null ? state.tiers.length : at, 0, newTier);
    afterChange();
    setTimeout(() => {
        const row = rowEls.get(newTier.id);
        if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 30);
}
function deleteTier(id) {
    if (viewOnly) return;
    pushUndo();
    const tier = state.tiers.find(t => t.id === id);
    if (!tier) return;
    state.tiers = state.tiers.filter(t => t.id !== id);
    // Kembalikan ke inventaris hanya jika item tersebut tidak sedang tertaut di tier lain yang masih tersisa
    const stillPlaced = new Set(state.tiers.flatMap(t => t.items));
    tier.items.forEach(itemId => {
        if (!stillPlaced.has(itemId) && !state.pool.includes(itemId)) {
            state.pool.push(itemId);
        }
    });
    afterChange();
}
function deleteImage(id, fromZoneId = null) {
    if (viewOnly) return;
    pushUndo();
    // Jika item tertaut di >1 tier, tombol × pada kotak tier hanya melepas tautan dari tier tersebut
    if (fromZoneId && fromZoneId !== 'pool' && tiersOfItem(id).length > 1) {
        removeFromZone(fromZoneId, id);
    } else {
        removeEverywhere(id);
        delete state.slides[id];
    }
    hideLinkThreads();
    afterChange();
}
function setAllFolded(value) {
    state.tiers.forEach(t => { t.collapsed = value; });
    render();
    saveSoon();
}

// ---------- Properti Gambar & Deskripsi Tier ----------
const mk = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
};
const hasProps = id => !!(state.props[id] && state.props[id].length);
const itemCaptionText = id => {
    const ps = state.props[id];
    if (!ps || !ps.length) return '';
    return (ps[0].v || ps[0].t || '').trim().split('\n')[0];
};
const tierHasInfo = tier => !!(tier && tier.desc && tier.desc.trim());
const liveProps = () => Object.fromEntries(Object.entries(state.props).filter(([id]) => id in state.images));

function cleanProps(list) {
    return (Array.isArray(list) ? list : []).slice(0, 20)
        .map(p => ({ t: String((p && p.t) || '').slice(0, 60), v: String((p && p.v) || '').slice(0, 2000) }))
        .filter(p => p.t.trim() || p.v.trim());
}
function cleanSavedValues(list) {
    const seen = new Set();
    const out = [];
    for (const item of (Array.isArray(list) ? list : [])) {
        const s = String(item || '').trim().slice(0, 300);
        if (!s) continue;
        const key = s.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(s);
    }
    return out.slice(0, 200);
}
function isValueSaved(val) {
    const s = String(val || '').trim().toLowerCase();
    if (!s) return false;
    return (state.savedValues || []).some(x => x.toLowerCase() === s);
}
function toggleSavedValue(val) {
    const s = String(val || '').trim().slice(0, 300);
    if (!s) return false;
    const key = s.toLowerCase();
    const idx = (state.savedValues || []).findIndex(x => x.toLowerCase() === key);
    if (idx !== -1) {
        state.savedValues.splice(idx, 1);
        saveSoon();
        return false;
    } else {
        state.savedValues.push(s);
        saveSoon();
        return true;
    }
}

const tip = mk('div', 'tip');
document.body.appendChild(tip);
function hideTip() { tip.style.display = 'none'; }
function moveTip(e) {
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = e.clientX + 16, y = e.clientY - h - 16;
    if (x + w > innerWidth - 8) x = e.clientX - w - 16;
    if (y < 8) y = e.clientY + 18;
    tip.style.left = Math.max(8, x) + 'px';
    tip.style.top = Math.max(8, y) + 'px';
}
function fmtBytes(bytes) {
    if (!bytes) return '0 KB';
    if (bytes >= 1048576) return (bytes / 1048576).toFixed(2) + ' MB';
    return Math.max(1, Math.round(bytes / 1024)) + ' KB';
}
function getItemSizeMeta(primaryId) {
    const frames = getFrames(primaryId);
    let totalBytes = 0;
    frames.forEach(fid => {
        const b = state.images[fid] && state.images[fid].blob;
        if (b) totalBytes += b.size || 0;
    });
    const curFid = activeFrameId(primaryId);
    const curBlob = state.images[curFid] && state.images[curFid].blob;
    const fmt = curBlob && curBlob.type ? curBlob.type.replace('image/', '').toUpperCase() : 'IMG';
    if (frames.length > 1) {
        return `${fmtBytes(totalBytes)} (${frames.length} slide · ${fmt})`;
    }
    return `${fmtBytes(totalBytes)} · ${fmt}`;
}
function showTip(id, e) {
    const list = state.props[id];
    const hasList = !!(list && list.length);
    const linkedTiers = tiersOfItem(id);
    const isLinked = linkedTiers.length > 1;
    if (!hasList && !state.showHoverSize && !isLinked) return;
    tip.replaceChildren();
    const inner = mk('div', 'tip-inner');
    if (hasList) {
        list.forEach(p => {
            if (p.t) inner.appendChild(mk('div', 'k', p.t));
            inner.appendChild(mk('div', 'v', p.v));
        });
    }
    if (isLinked) {
        const lk = mk('div', 'tip-links');
        lk.textContent = `🔗 Tertaut di: ${linkedTiers.map(t => t.name).join(' · ')}`;
        inner.appendChild(lk);
    }
    if (state.showHoverSize) {
        const meta = mk('div', 'tip-meta');
        meta.append(mk('span', '', 'Ukuran file'), mk('strong', '', getItemSizeMeta(id)));
        inner.appendChild(meta);
    }
    tip.appendChild(inner);
    tip.style.display = 'block';
    moveTip(e);
}
function showTipForTier(tier, e) {
    if (!tier || !tierHasInfo(tier)) return;
    tip.replaceChildren();
    tip.appendChild(mk('div', 'tip-head', `Tier ${tier.name}`));
    const inner = mk('div', 'tip-inner');
    inner.appendChild(mk('div', 'v', tier.desc.trim()));
    tip.appendChild(inner);
    tip.style.display = 'block';
    moveTip(e);
}

function getUsedTitles() {
    const seen = new Set();
    const out = [];
    for (const p of Object.values(state.props).flat()) {
        const s = (p && p.t ? p.t.trim() : '');
        if (!s) continue;
        const k = s.toLowerCase();
        if (!seen.has(k)) { seen.add(k); out.push(s); }
    }
    return out;
}

function findMatches(query, pool) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    const prefix = [], substr = [];
    for (const item of pool) {
        const low = item.toLowerCase();
        if (low === q) continue; // sudah persis sama, tidak perlu disarankan lagi
        if (low.startsWith(q)) prefix.push(item);
        else if (low.includes(q)) substr.push(item);
    }
    return [...prefix, ...substr].slice(0, 5);
}

function buildLivePropsEditor(initialList, onChange) {
    const wrap = mk('div', 'live-props-wrap');
    const listEl = mk('div', 'live-props-list');
    const pmarker = mk('div', 'pmarker');
    let dragPropRow = null;

    function emitChange() {
        const cleaned = cleanProps([...listEl.querySelectorAll(':scope > .prow')].map(r => ({
            t: r.querySelector('input').value,
            v: r.querySelector('textarea').value,
        })));
        onChange(cleaned);
    }

    // Drag & Drop untuk mengubah urutan baris properti (seperti reorder tierlist)
    listEl.addEventListener('dragover', e => {
        if (!dragPropRow) return;
        e.preventDefault();
        e.stopPropagation();
        const rows = [...listEl.querySelectorAll(':scope > .prow:not(.moving)')];
        const before = rows.find(r => {
            const b = r.getBoundingClientRect();
            return e.clientY < b.top + b.height / 2;
        });
        listEl.insertBefore(pmarker, before || null);
    });

    listEl.addEventListener('drop', e => {
        if (!dragPropRow) return;
        e.preventDefault();
        e.stopPropagation();
        if (pmarker.parentElement === listEl) {
            listEl.insertBefore(dragPropRow, pmarker);
        }
        pmarker.remove();
        dragPropRow.classList.remove('moving');
        dragPropRow = null;
        emitChange();
    });

    function wireAutocomplete(field, getPool, onAccepted, onFinishEnter) {
        const acBar = mk('div', 'ac-bar');
        acBar.hidden = true;
        let currentMatches = [];

        function updateAc() {
            if (document.activeElement !== field) {
                acBar.hidden = true;
                currentMatches = [];
                return;
            }
            currentMatches = findMatches(field.value, getPool());
            if (!currentMatches.length) {
                acBar.hidden = true;
                return;
            }
            acBar.replaceChildren();
            acBar.appendChild(mk('span', 'ac-hint', 'Auto:'));
            currentMatches.forEach((m, idx) => {
                const chip = mk('button', 'ac-chip' + (idx === 0 ? ' first' : ''));
                chip.type = 'button';
                chip.appendChild(mk('span', '', m));
                if (idx === 0) chip.appendChild(mk('span', 'ac-kbd', 'Tab'));
                chip.addEventListener('mousedown', e => {
                    e.preventDefault();
                    applyMatch(m);
                });
                acBar.appendChild(chip);
            });
            acBar.hidden = false;
        }

        function applyMatch(val) {
            field.value = val;
            acBar.hidden = true;
            currentMatches = [];
            onAccepted();
        }

        field.addEventListener('input', updateAc);
        field.addEventListener('focus', updateAc);
        field.addEventListener('blur', () => {
            setTimeout(() => { acBar.hidden = true; currentMatches = []; }, 120);
        });
        field.addEventListener('keydown', e => {
            // Autocomplete HANYA dengan tombol Tab!
            if (!acBar.hidden && currentMatches.length > 0) {
                if (e.key === 'Tab') {
                    e.preventDefault();
                    e.stopPropagation();
                    applyMatch(currentMatches[0]);
                    return;
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    acBar.hidden = true;
                    currentMatches = [];
                    return;
                }
            }
            // Tombol Enter (tanpa Shift) = langsung selesai mengetik (bukan autocomplete)
            if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                e.stopPropagation();
                acBar.hidden = true;
                currentMatches = [];
                if (onFinishEnter) onFinishEnter();
            }
        });

        return acBar;
    }

    function addRow(p = { t: '', v: '' }) {
        const r = mk('div', 'prow');
        const top = mk('div', 'prow-top');
        const handle = mk('div', 'phandle', '⠿');
        handle.draggable = true;
        handle.title = 'Seret untuk mengubah urutan properti';

        const tWrap = mk('div', 'pfield-wrap');
        const t = mk('input');
        const vWrap = mk('div', 'pfield-wrap');
        const v = mk('textarea');

        const pinB = mk('button', 'pbtn pin-btn');
        pinB.type = 'button';
        const x = mk('button', 'x', '×');
        x.type = 'button';
        x.title = 'Hapus properti ini';

        t.type = 'text';
        t.value = p.t;
        t.placeholder = 'Judul (ketik & tekan Tab untuk auto)…';
        t.maxLength = 60;

        v.value = p.v;
        v.placeholder = 'Tulis isi atau catatan (Enter = selesai, Shift+Enter = baris baru)…';
        v.rows = 2;
        v.maxLength = 2000;

        function syncPinUI() {
            const valStr = v.value.trim();
            const isFocused = document.activeElement === v;
            const saved = isValueSaved(valStr);
            // Tombol "Simpan isi" hanya muncul saat sedang mengetik/fokus di kolom isi (dan ada teksnya)
            pinB.classList.toggle('show', isFocused && valStr.length > 0);
            pinB.classList.toggle('saved', saved);
            pinB.textContent = saved ? '📌 Tersimpan' : '📌 Simpan isi';
            pinB.title = saved
                ? 'Tersimpan di autocomplete. Klik untuk hapus dari autocomplete.'
                : 'Simpan isi ini ke autocomplete untuk dipakai lagi nanti';
        }

        // Gunakan mousedown + preventDefault agar klik tombol Simpan isi tidak menghilangkan fokus v
        pinB.addEventListener('mousedown', e => {
            e.preventDefault();
            if (!v.value.trim()) return;
            toggleSavedValue(v.value);
            listEl.querySelectorAll('.prow').forEach(rowEl => rowEl._syncPin && rowEl._syncPin());
        });
        r._syncPin = syncPinUI;

        handle.addEventListener('dragstart', e => {
            dragPropRow = r;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', 'prop');
            e.dataTransfer.setDragImage(r, 16, 16);
            setTimeout(() => r.classList.add('moving'));
        });
        handle.addEventListener('dragend', () => {
            if (dragPropRow) dragPropRow.classList.remove('moving');
            dragPropRow = null;
            pmarker.remove();
        });

        x.addEventListener('click', () => {
            r.remove();
            if (!listEl.querySelectorAll(':scope > .prow').length) addRow({ t: '', v: '' });
            emitChange();
        });

        const tAcBar = wireAutocomplete(
            t,
            getUsedTitles,
            () => { emitChange(); v.focus(); },
            () => { v.focus(); }
        );
        const vAcBar = wireAutocomplete(
            v,
            () => state.savedValues || [],
            () => { syncPinUI(); emitChange(); },
            () => { v.blur(); }
        );

        t.addEventListener('input', emitChange);
        v.addEventListener('focus', syncPinUI);
        v.addEventListener('blur', () => {
            setTimeout(syncPinUI, 80);
        });
        v.addEventListener('input', () => {
            syncPinUI();
            emitChange();
        });

        tWrap.append(t, tAcBar);
        vWrap.append(v, vAcBar);
        top.append(handle, tWrap, pinB, x);
        r.append(top, vWrap);
        listEl.appendChild(r);
        syncPinUI();
        return t;
    }

    const startItems = (initialList && initialList.length) ? initialList : [{ t: '', v: '' }];
    startItems.forEach(p => addRow(p));

    const addBtn = mk('button', 'addprop', '+ Tambah properti');
    addBtn.type = 'button';
    addBtn.addEventListener('click', () => {
        const inp = addRow({ t: '', v: '' });
        inp.focus();
    });

    wrap.append(listEl, addBtn);
    return wrap;
}

// ---------- Panel Detail Gambar (Properti Langsung Ketik + Crop Posisi/Zoom + Slideshow Multi-Gambar + Linked Item) ----------
function openDetail(id, fromZoneId = null) {
    hideTip();
    hideLinkThreads();
    const getOrder = () => [...new Set([...state.tiers.flatMap(t => t.items), ...state.pool])];
    let order = getOrder();
    let i = Math.max(0, order.indexOf(id));
    let activeZoneId = fromZoneId;
    let curFrameIdx = 0;
    let cropMode = false;
    let pushedUndoForCur = false;
    let lastMovedSlideFid = null;

    const back = mk('div', 'mback');
    const box = mk('div', 'modal detail');

    // Kolom Kiri: Area Gambar / Crop Stage + Toolbar Slideshow
    const dleft = mk('div', 'dleft');
    const wrap = mk('div', 'dimg');
    const img = mk('img');
    const prev = mk('button', 'dnav prev', '‹');
    const next = mk('button', 'dnav next', '›');
    const slidePill = mk('div', 'dslide-pill');
    slidePill.hidden = true;
    prev.type = 'button';
    next.type = 'button';
    prev.title = 'Sebelumnya (lewati slide dulu · Shift+Klik untuk langsung pindah karakter)';
    next.title = 'Berikutnya (lewati slide dulu · Shift+Klik untuk langsung pindah karakter)';
    wrap.append(img, prev, next, slidePill);

    const mediaBar = mk('div', 'dmedia-bar');
    const slideFileInput = mk('input');
    slideFileInput.type = 'file';
    slideFileInput.accept = 'image/*';
    slideFileInput.multiple = true;
    slideFileInput.hidden = true;
    dleft.append(wrap, mediaBar, slideFileInput);

    // Kolom Kanan: Info Posisi Tier + Bar Linked Tier + Editor Properti Langsung Ketik
    const side = mk('div', 'dside');
    const head = mk('div', 'dhead');
    const where = mk('div', 'dwhere');
    const moveWrap = mk('div', 'dmove-wrap');
    const linksBar = mk('div', 'dlinks-bar');
    linksBar.hidden = true;
    const body = mk('div', 'dprops');
    const foot = mk('div', 'mbtns');

    head.append(where, moveWrap);
    side.append(head, linksBar, body, foot);
    box.append(dleft, side);
    back.appendChild(box);
    document.body.appendChild(back);

    let savedPillTimer = null;

    function ensureUndoOnce() {
        if (!pushedUndoForCur) {
            pushUndo();
            pushedUndoForCur = true;
        }
    }

    // Transisi halus (cross-dissolve tanpa kedip gelap) di dalam pop-up detail gambar
    async function smoothSwitchDetailImg(nextUrl) {
        if (!img.src || img.style.display === 'none' || img.src === nextUrl) {
            img.src = nextUrl;
            return;
        }
        wrap.querySelectorAll('.detail-ghost').forEach(g => g.remove());
        const ghost = mk('img', 'detail-ghost');
        ghost.src = img.src;
        wrap.insertBefore(ghost, img.nextSibling);
        img.src = nextUrl;
        if (img.decode) {
            try { await img.decode(); } catch (e) { /* abaikan */ }
        }
        requestAnimationFrame(() => {
            requestAnimationFrame(() => ghost.classList.add('fade-out'));
        });
        setTimeout(() => ghost.remove(), 440);
    }

    function renderLeftMedia(curPrimaryId, smoothCrossfade = false) {
        const frames = getFrames(curPrimaryId);
        if (curFrameIdx >= frames.length) curFrameIdx = 0;
        const activeFid = frames[curFrameIdx] || curPrimaryId;
        slideCursors.set(curPrimaryId, curFrameIdx);

        // Bersihkan crop stage lama kalau ada
        const oldStage = wrap.querySelector('.crop-stage');
        if (oldStage) oldStage.remove();

        if (cropMode && !viewOnly) {
            img.style.display = 'none';
            prev.hidden = true;
            next.hidden = true;
            slidePill.hidden = true;

            const stage = mk('div', 'crop-stage');
            const { w: tw, h: th } = getTileDimensions(210, state.ratio);
            const frame = mk('div', 'crop-frame');
            frame.style.setProperty('--crop-w', tw + 'px');
            frame.style.setProperty('--crop-h', th + 'px');
            const cImg = mk('img');
            cImg.src = state.images[activeFid].url;
            applyImgCrop(cImg, activeFid);
            frame.append(cImg, mk('div', 'crop-grid'));

            const ctrls = mk('div', 'crop-controls');
            const zLabel = mk('span', '', 'Zoom:');
            const zSlider = mk('input');
            zSlider.type = 'range';
            zSlider.min = '1';
            zSlider.max = '3';
            zSlider.step = '0.02';
            const c0 = getCrop(activeFid);
            zSlider.value = String(c0.z);
            const zVal = mk('span', '', `${c0.z.toFixed(2)}×`);
            const resetB = mk('button', 'dm-btn', 'Reset');
            resetB.type = 'button';

            function updateCropValues(nx, ny, nz) {
                ensureUndoOnce();
                const norm = {
                    x: Math.max(0, Math.min(100, nx)),
                    y: Math.max(0, Math.min(100, ny)),
                    z: Math.max(1, Math.min(3, nz)),
                };
                if (isDefaultCrop(norm)) delete state.crops[activeFid];
                else state.crops[activeFid] = norm;
                zSlider.value = String(norm.z);
                zVal.textContent = `${norm.z.toFixed(2)}×`;
                applyImgCrop(cImg, activeFid);
                // Perbarui juga semua salinan gambar di kartu tierlist di belakang modal
                getItemEls(curPrimaryId).forEach(tileEl => {
                    const tImg = tileEl.querySelector('img:not(.slide-ghost)');
                    if (tImg) {
                        tImg.src = state.images[activeFid].url;
                        applyImgCrop(tImg, activeFid);
                    }
                });
                saveSoon();
            }

            // Geser posisi gambar dengan drag mouse/touch
            frame.addEventListener('pointerdown', e => {
                e.preventDefault();
                const startX = e.clientX, startY = e.clientY;
                const startCrop = getCrop(activeFid);
                const sens = 100 / (160 * Math.sqrt(startCrop.z));
                const move = ev => {
                    const dx = (startX - ev.clientX) * sens;
                    const dy = (startY - ev.clientY) * sens;
                    updateCropValues(startCrop.x + dx, startCrop.y + dy, getCrop(activeFid).z);
                };
                const up = () => {
                    document.removeEventListener('pointermove', move);
                    document.removeEventListener('pointerup', up);
                    document.removeEventListener('pointercancel', up);
                };
                document.addEventListener('pointermove', move);
                document.addEventListener('pointerup', up);
                document.addEventListener('pointercancel', up);
            });

            // Scroll roda mouse untuk zoom
            frame.addEventListener('wheel', e => {
                e.preventDefault();
                const curC = getCrop(activeFid);
                const delta = e.deltaY < 0 ? 0.1 : -0.1;
                updateCropValues(curC.x, curC.y, curC.z + delta);
            }, { passive: false });

            zSlider.addEventListener('input', () => {
                const curC = getCrop(activeFid);
                updateCropValues(curC.x, curC.y, +zSlider.value);
            });

            resetB.addEventListener('click', () => updateCropValues(50, 50, 1));

            ctrls.append(zLabel, zSlider, zVal, resetB);
            const hint = mk('div', 'crop-hint', 'Tarik gambar di dalam kotak untuk menggeser posisi · Scroll untuk zoom');
            stage.append(frame, ctrls, hint);
            wrap.appendChild(stage);
        } else {
            img.style.display = 'block';
            const canNav = order.length > 1 || frames.length > 1;
            prev.hidden = !canNav;
            next.hidden = !canNav;
            if (smoothCrossfade) {
                smoothSwitchDetailImg(state.images[activeFid].url);
            } else {
                img.src = state.images[activeFid].url;
            }
            img.style.objectPosition = '';
            img.style.transform = '';
            if (frames.length > 1) {
                slidePill.hidden = false;
                slidePill.textContent = `Slide ${curFrameIdx + 1} / ${frames.length}`;
            } else {
                slidePill.hidden = true;
            }
        }

        // Render Baris Toolbar Bawah Gambar (Crop + Slideshow Multi-Gambar)
        mediaBar.replaceChildren();
        const topRow = mk('div', 'dmedia-top');
        topRow.appendChild(mk('span', 'dmedia-title',
            frames.length > 1 ? `Slideshow (${frames.length} gambar · seret thumbnail untuk ubah urutan)` : 'Gambar & Slideshow'
        ));

        if (!viewOnly) {
            const btns = mk('div', 'dmedia-btns');
            const cropBtn = mk('button', 'dm-btn' + (cropMode ? ' active' : ''), cropMode ? '✓ Selesai Crop' : '✥ Atur Crop');
            cropBtn.type = 'button';
            cropBtn.addEventListener('click', () => {
                cropMode = !cropMode;
                renderLeftMedia(curPrimaryId);
            });

            const addFileBtn = mk('button', 'dm-btn', '+ Tambah Slide');
            addFileBtn.type = 'button';
            addFileBtn.title = 'Tambahkan foto dari komputer ke dalam item ini agar jadi slideshow';
            addFileBtn.addEventListener('click', () => slideFileInput.click());

            btns.append(cropBtn, addFileBtn);
            topRow.appendChild(btns);
        }
        mediaBar.appendChild(topRow);

        // Strip Thumbnail jika ada >1 gambar di item ini (drag & drop smooth dengan marker biru seperti properti)
        if (frames.length > 1) {
            const strip = mk('div', 'slides-strip');
            const smarker = mk('div', 'smarker');
            let dragSlideIdx = null;
            let dragSlideEl = null;

            function reorderSlideFrames(fromIdx, toIdx) {
                if (fromIdx == null || toIdx == null) return;
                const adjTo = fromIdx < toIdx ? toIdx - 1 : toIdx;
                if (fromIdx === adjTo) return;
                ensureUndoOnce();
                const nextFrames = [...frames];
                const [movedFid] = nextFrames.splice(fromIdx, 1);
                nextFrames.splice(adjTo, 0, movedFid);

                const newPrimary = nextFrames[0];
                const newRest = nextFrames.slice(1);

                if (newPrimary !== curPrimaryId) {
                    replaceItemIdEverywhere(curPrimaryId, newPrimary);
                    if (state.props[curPrimaryId]) {
                        state.props[newPrimary] = state.props[curPrimaryId];
                        delete state.props[curPrimaryId];
                    }
                    delete state.slides[curPrimaryId];
                    if (newRest.length) state.slides[newPrimary] = newRest;
                    order = getOrder();
                    i = Math.max(0, order.indexOf(newPrimary));
                } else {
                    state.slides[curPrimaryId] = newRest;
                }
                curFrameIdx = adjTo;
                lastMovedSlideFid = movedFid;
                afterChange();
                show(false);
            }

            if (!viewOnly) {
                strip.addEventListener('dragover', e => {
                    if (dragSlideIdx == null) return;
                    e.preventDefault();
                    e.stopPropagation();
                    strip.classList.add('drag-active');
                    const thumbs = [...strip.querySelectorAll(':scope > .slide-thumb:not(.dragging)')];
                    const before = thumbs.find(thEl => {
                        const r = thEl.getBoundingClientRect();
                        return e.clientX < r.left + r.width / 2;
                    });
                    strip.insertBefore(smarker, before || null);
                });
                strip.addEventListener('dragleave', e => {
                    if (!strip.contains(e.relatedTarget)) {
                        strip.classList.remove('drag-active');
                        smarker.remove();
                    }
                });
                strip.addEventListener('drop', e => {
                    if (dragSlideIdx == null) return;
                    e.preventDefault();
                    e.stopPropagation();
                    let targetIdx = 0;
                    for (const ch of strip.children) {
                        if (ch === smarker) break;
                        if (ch.classList.contains('slide-thumb')) targetIdx++;
                    }
                    strip.classList.remove('drag-active');
                    smarker.remove();
                    const from = dragSlideIdx;
                    dragSlideIdx = null;
                    if (dragSlideEl) dragSlideEl.classList.remove('dragging');
                    dragSlideEl = null;
                    reorderSlideFrames(from, targetIdx);
                });
            }

            frames.forEach((fid, idx) => {
                const th = mk('div', 'slide-thumb' + (idx === curFrameIdx ? ' active' : ''));
                if (lastMovedSlideFid === fid) {
                    th.classList.add('just-moved');
                    lastMovedSlideFid = null;
                }
                th.draggable = !viewOnly;
                th.title = viewOnly ? `Slide ${idx + 1}` : `Slide ${idx + 1} (Klik untuk lihat · Seret untuk ubah urutan)`;
                const tImg = mk('img');
                tImg.src = state.images[fid].url;
                applyImgCrop(tImg, fid);
                const num = mk('span', 's-num', String(idx + 1));
                th.append(tImg, num);

                if (!viewOnly) {
                    th.addEventListener('dragstart', e => {
                        dragSlideIdx = idx;
                        dragSlideEl = th;
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(idx));
                        setTimeout(() => {
                            th.classList.add('dragging');
                            strip.classList.add('drag-active');
                        });
                    });
                    th.addEventListener('dragend', () => {
                        dragSlideIdx = null;
                        dragSlideEl = null;
                        th.classList.remove('dragging');
                        strip.classList.remove('drag-active');
                        smarker.remove();
                    });

                    const delB = mk('button', 's-del', '×');
                    delB.type = 'button';
                    delB.title = 'Keluarkan gambar ini dari slideshow (dikembalikan ke inventaris)';
                    delB.addEventListener('click', e => {
                        e.stopPropagation();
                        ensureUndoOnce();
                        if (idx === 0) {
                            const nextPrimary = frames[1];
                            const restSlides = frames.slice(2);
                            replaceItemIdEverywhere(curPrimaryId, nextPrimary);
                            if (state.props[curPrimaryId]) {
                                state.props[nextPrimary] = state.props[curPrimaryId];
                                delete state.props[curPrimaryId];
                            }
                            delete state.slides[curPrimaryId];
                            if (restSlides.length) state.slides[nextPrimary] = restSlides;
                            state.pool.push(curPrimaryId);
                            order = getOrder();
                            i = Math.max(0, order.indexOf(nextPrimary));
                        } else {
                            state.slides[curPrimaryId] = (state.slides[curPrimaryId] || []).filter(x => x !== fid);
                            if (!state.slides[curPrimaryId].length) delete state.slides[curPrimaryId];
                            state.pool.push(fid);
                            order = getOrder();
                        }
                        curFrameIdx = Math.max(0, curFrameIdx - 1);
                        afterChange();
                        show(false);
                    });
                    th.appendChild(delB);
                }

                th.addEventListener('click', () => {
                    curFrameIdx = idx;
                    renderLeftMedia(curPrimaryId, true);
                    getItemEls(curPrimaryId).forEach(tileEl => {
                        transitionTileSlide(tileEl, fid, idx, frames.length);
                    });
                });
                strip.appendChild(th);
            });
            mediaBar.appendChild(strip);
            const activeTh = strip.querySelector('.slide-thumb.active');
            if (activeTh && activeTh.scrollIntoView) {
                activeTh.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
        } else {
            // Slot tetap dengan tinggi konsisten meskipun hanya 1 gambar, supaya ukuran .dimg & posisi arrow ‹ › tidak pernah bergeser!
            const slot = mk('div', 'slides-empty-slot');
            const th = mk('div', 'slide-thumb active');
            th.style.cursor = 'default';
            const tImg = mk('img');
            tImg.src = state.images[activeFid].url;
            applyImgCrop(tImg, activeFid);
            th.append(tImg, mk('span', 's-num', '1'));
            const msg = mk('span', '', viewOnly
                ? 'Item ini berisi 1 gambar tunggal.'
                : '1 gambar tunggal · Klik "+ Tambah Foto Slideshow" untuk menambahkan slide ke item ini.');
            slot.append(th, msg);
            mediaBar.appendChild(slot);
        }
    }

    slideFileInput.addEventListener('change', async e => {
        const files = [...(e.target.files || [])];
        e.target.value = '';
        if (!files.length || viewOnly) return;
        const curPrimaryId = order[i];
        ensureUndoOnce();
        const newIds = await storeFilesAsImages(files);
        if (newIds.length) {
            if (!state.slides[curPrimaryId]) state.slides[curPrimaryId] = [];
            state.slides[curPrimaryId].push(...newIds);
            curFrameIdx = getFrames(curPrimaryId).length - 1;
            afterChange();
            renderLeftMedia(curPrimaryId);
        }
    });

    function renderLinksBar(cur) {
        const linkedTiers = tiersOfItem(cur);
        linksBar.replaceChildren();
        if (viewOnly && linkedTiers.length <= 1) {
            linksBar.hidden = true;
            return;
        }
        linksBar.hidden = false;
        linksBar.appendChild(mk('span', 'dlinks-lbl', linkedTiers.length > 1 ? '🔗 Tertaut di:' : '🔗 Tautan tier:'));

        linkedTiers.forEach(t => {
            const chip = mk('span', 'dlink-chip' + (t.id === activeZoneId ? ' is-cur' : '') + (viewOnly ? ' clickable' : ''));
            const dot = mk('span', 'dlink-dot');
            dot.style.background = t.color;
            chip.append(dot, mk('span', '', t.name));

            if (viewOnly) {
                chip.title = `Loncat ke salinan di Tier ${t.name}`;
                chip.addEventListener('click', () => {
                    if (t.collapsed) { t.collapsed = false; render(); }
                    end();
                    setTimeout(() => {
                        const targetEl = itemEls.get(itemKey(t.id, cur));
                        if (targetEl) {
                            targetEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
                            targetEl.classList.remove('link-flash');
                            void targetEl.offsetWidth;
                            targetEl.classList.add('link-flash');
                        }
                    }, 180);
                });
            } else if (linkedTiers.length > 1) {
                const xB = mk('button', 'dlink-x', '×');
                xB.type = 'button';
                xB.title = `Lepas tautan dari Tier ${t.name}`;
                xB.addEventListener('click', e => {
                    e.stopPropagation();
                    pushUndo();
                    removeFromZone(t.id, cur);
                    if (activeZoneId === t.id) {
                        const rem = tiersOfItem(cur);
                        activeZoneId = rem[0] ? rem[0].id : 'pool';
                    }
                    afterChange();
                    show(false);
                });
                chip.appendChild(xB);
            }
            linksBar.appendChild(chip);
        });

        if (!viewOnly) {
            const available = state.tiers.filter(t => !t.items.includes(cur));
            if (available.length) {
                const addSel = mk('select', 'dlink-add-sel');
                const ph = mk('option', '', '+ Tautkan ke tier…');
                ph.value = '';
                addSel.appendChild(ph);
                available.forEach(t => {
                    const o = mk('option', '', t.name);
                    o.value = t.id;
                    addSel.appendChild(o);
                });
                addSel.addEventListener('change', () => {
                    const tid = addSel.value;
                    if (!tid) return;
                    pushUndo();
                    linkItemToTier(cur, tid);
                    if (!activeZoneId || activeZoneId === 'pool') activeZoneId = tid;
                    lastDroppedId = cur;
                    afterChange();
                    show(false);
                });
                linksBar.appendChild(addSel);
            }
        }
    }

    function show(animateImg = false) {
        order = getOrder();
        if (i >= order.length) i = Math.max(0, order.length - 1);
        pushedUndoForCur = false;
        const cur = order[i];
        const linkedTiers = tiersOfItem(cur);
        const tier = (activeZoneId && linkedTiers.find(t => t.id === activeZoneId)) || linkedTiers[0] || null;
        activeZoneId = tier ? tier.id : 'pool';

        if (animateImg && !cropMode) {
            renderLeftMedia(cur, true);
        } else {
            renderLeftMedia(cur, false);
        }

        const linkSuffix = linkedTiers.length > 1 ? ` (+${linkedTiers.length - 1} tertaut)` : '';
        where.textContent = `${tier ? 'Tier ' + tier.name + linkSuffix : 'Inventaris'} · ${i + 1}/${order.length}`;

        moveWrap.replaceChildren();
        if (!viewOnly) {
            const lbl = mk('span', '', linkedTiers.length > 1 ? 'Pindah ini:' : 'Pindah:');
            const sel = mk('select');
            state.tiers.forEach((t, idx) => {
                const o = mk('option', '', `${idx + 1}. ${t.name}`);
                o.value = t.id;
                if (tier && tier.id === t.id) o.selected = true;
                sel.appendChild(o);
            });
            const poolOpt = mk('option', '', 'Inventaris gambar');
            poolOpt.value = 'pool';
            if (!tier) poolOpt.selected = true;
            sel.appendChild(poolOpt);

            sel.addEventListener('change', () => {
                const targetZone = sel.value;
                pushUndo();
                if (targetZone === 'pool') {
                    removeEverywhere(cur);
                    state.pool.push(cur);
                    activeZoneId = 'pool';
                } else {
                    if (activeZoneId && activeZoneId !== targetZone) removeFromZone(activeZoneId, cur);
                    linkItemToTier(cur, targetZone);
                    activeZoneId = targetZone;
                }
                lastDroppedId = cur;
                afterChange();
                show(false);
            });
            moveWrap.append(lbl, sel);
        }

        renderLinksBar(cur);

        body.replaceChildren();
        foot.replaceChildren();

        if (viewOnly) {
            const ps = state.props[cur] || [];
            if (!ps.length) {
                body.appendChild(mk('div', 'dempty', 'Belum ada properti.'));
            } else {
                ps.forEach(p => {
                    const card = mk('div', 'prow');
                    if (p.t) card.appendChild(mk('div', 'tm-label', p.t));
                    card.appendChild(mk('div', 'v', p.v));
                    body.appendChild(card);
                });
            }
        } else {
            const hintRow = mk('div', 'dhint');
            hintRow.appendChild(mk('span', '', 'Klik kolom teks untuk langsung mengisi:'));
            const savedPill = mk('span', 'saved-pill', 'Tersimpan');
            hintRow.appendChild(savedPill);
            body.appendChild(hintRow);

            const editor = buildLivePropsEditor(state.props[cur], nextProps => {
                ensureUndoOnce();
                if (nextProps.length) state.props[cur] = nextProps;
                else delete state.props[cur];
                getItemEls(cur).forEach(itemEl => {
                    itemEl.classList.toggle('has-props', hasProps(cur));
                    const cap = itemEl.querySelector('.item-cap');
                    if (cap) cap.textContent = itemCaptionText(cur);
                });
                applySearch();
                saveSoon();
                savedPill.classList.add('on');
                clearTimeout(savedPillTimer);
                savedPillTimer = setTimeout(() => savedPill.classList.remove('on'), 1200);
            });
            body.appendChild(editor);
        }

        const closeBtn = mk('button', 'primary', 'Tutup');
        closeBtn.type = 'button';
        closeBtn.addEventListener('click', end);
        foot.appendChild(closeBtn);
    }

    // Navigasi ‹ / › melewati gambar slideshow dulu baru pindah ke karakter berikutnya (Shift = langsung loncat karakter)
    const go = (step, skipSlides = false) => {
        order = getOrder();
        if (!order.length) return;
        const curPrimaryId = order[i];
        const frames = getFrames(curPrimaryId);

        if (!skipSlides && frames.length > 1) {
            const nextSlide = curFrameIdx + step;
            if (nextSlide >= 0 && nextSlide < frames.length) {
                curFrameIdx = nextSlide;
                renderLeftMedia(curPrimaryId, true);
                getItemEls(curPrimaryId).forEach(tileEl => {
                    const fid = frames[curFrameIdx];
                    transitionTileSlide(tileEl, fid, curFrameIdx, frames.length);
                });
                return;
            }
        }

        if (order.length <= 1) {
            curFrameIdx = step > 0 ? 0 : Math.max(0, frames.length - 1);
            renderLeftMedia(curPrimaryId);
            return;
        }
        i = (i + step + order.length) % order.length;
        const nextPrimaryId = order[i];
        activeZoneId = null;
        const nextFrames = getFrames(nextPrimaryId);
        curFrameIdx = step < 0 && !skipSlides ? Math.max(0, nextFrames.length - 1) : 0;
        show(true);
    };

    let closed = false;
    function end() {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        closeModalAnim(back);
        render();
    }
    function onKey(e) {
        const ae = document.activeElement;
        const isTyping = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && box.contains(ae);
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            if (isTyping) ae.blur();
            else if (cropMode) { cropMode = false; renderLeftMedia(order[i]); }
            else end();
        } else if (!isTyping && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
            e.preventDefault();
            e.stopPropagation();
            go(e.key === 'ArrowLeft' ? -1 : 1, e.shiftKey);
        }
    }
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('mousedown', e => { if (e.target === back) end(); });
    prev.addEventListener('click', e => go(-1, e.shiftKey));
    next.addEventListener('click', e => go(1, e.shiftKey));
    show(false);
}

// ---------- Modal Pengaturan & Deskripsi Tier (Hanya Deskripsi Tanpa Properti) ----------
function openTierModal(tierId) {
    if (viewOnly) return;
    hideTip();
    const getTier = () => state.tiers.find(x => x.id === tierId);
    const t0 = getTier();
    if (!t0) return;

    let pushedUndo = false;
    function ensureUndo() {
        if (!pushedUndo) {
            pushUndo();
            pushedUndo = true;
        }
    }

    const back = mk('div', 'mback');
    const box = mk('div', 'modal tier-modal');

    const head = mk('div', 'tm-header');
    head.appendChild(mk('h3', '', `Pengaturan Tier "${t0.name}"`));
    head.appendChild(mk('p', '', 'Nama, deskripsi tier, dan pilihan warna'));

    // Kartu 1: Nama & Deskripsi Tier
    const cardInfo = mk('div', 'tm-card');
    cardInfo.appendChild(mk('span', 'tm-label', 'Nama & Pratinjau Tier'));
    const nameRow = mk('div', 'tm-field-row');
    const badgePreview = mk('div', 'tm-badge-preview', t0.name || 'Tier');
    const nameInp = mk('input');
    nameInp.type = 'text';
    nameInp.value = t0.name;
    nameInp.maxLength = 60;
    nameInp.placeholder = 'Nama tier…';
    nameRow.append(badgePreview, nameInp);

    const descLabel = mk('span', 'tm-label', 'Deskripsi tier (opsional)');
    const descArea = mk('textarea');
    descArea.rows = 3;
    descArea.maxLength = 2000;
    descArea.value = t0.desc || '';
    descArea.placeholder = 'Tulis deskripsi atau keterangan untuk tier ini…';
    descArea.addEventListener('input', () => {
        const curT = getTier();
        if (!curT) return;
        ensureUndo();
        curT.desc = descArea.value.slice(0, 2000);
        render();
        saveSoon();
    });
    cardInfo.append(nameRow, descLabel, descArea);

    // Kartu 2: Warna Siap Pakai (24 warna) & Custom Color Picker (HEX/RGB/HSL)
    const cardColor = mk('div', 'tm-card');
    cardColor.appendChild(mk('span', 'tm-label', 'Warna siap pakai'));
    const swGrid = mk('div', 'tm-swatches');
    const swatchBtns = new Map();
    SWATCHES.forEach(c => {
        const b = mk('button');
        b.type = 'button';
        b.style.background = c;
        b.title = c.toUpperCase();
        b.addEventListener('click', () => applyColorFromHex(c));
        swGrid.appendChild(b);
        swatchBtns.set(c.toLowerCase(), b);
    });
    cardColor.appendChild(swGrid);

    const cpLayout = mk('div', 'cp-layout');
    const cpLeft = mk('div', 'cp-left');
    const svWrap = mk('div', 'cp-sv-wrap');
    const svCanvas = mk('canvas', 'cp-sv-canvas');
    svCanvas.width = 220;
    svCanvas.height = 112;
    const svCursor = mk('div', 'cp-sv-cursor');
    svWrap.append(svCanvas, svCursor);

    const hueRow = mk('div', 'cp-hue-row');
    const hueSlider = mk('input', 'cp-hue');
    hueSlider.type = 'range';
    hueSlider.min = '0';
    hueSlider.max = '360';
    const nativeWrap = mk('label', 'cp-native-btn');
    nativeWrap.appendChild(mk('span', '', 'Pipet'));
    const nativeColor = mk('input');
    nativeColor.type = 'color';
    nativeColor.value = t0.color;
    nativeWrap.appendChild(nativeColor);
    hueRow.append(hueSlider, nativeWrap);
    cpLeft.append(svWrap, hueRow);

    const codesWrap = mk('div', 'cp-codes');
    function makeCodeRow(tagText, type) {
        const row = mk('div', 'cp-code-row');
        const tag = mk('span', 'cp-code-tag', tagText);
        const inp = mk('input');
        inp.type = 'text';
        inp.spellcheck = false;
        const copyBtn = mk('button', 'cp-copy-btn', 'Salin');
        copyBtn.type = 'button';

        inp.addEventListener('focus', () => inp.select());
        inp.addEventListener('input', () => {
            const parsedHex = parseAnyColorInput(type, inp.value);
            if (parsedHex) applyColorFromHex(parsedHex, type);
        });
        copyBtn.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(inp.value);
            } catch (e) {
                inp.select();
                document.execCommand('copy');
            }
            copyBtn.textContent = 'Tersalin';
            copyBtn.classList.add('copied');
            setTimeout(() => {
                copyBtn.textContent = 'Salin';
                copyBtn.classList.remove('copied');
            }, 1200);
        });
        row.append(tag, inp, copyBtn);
        codesWrap.appendChild(row);
        return inp;
    }
    const hexInp = makeCodeRow('HEX', 'hex');
    const rgbInp = makeCodeRow('RGB', 'rgb');
    const hslInp = makeCodeRow('HSL', 'hsl');

    cpLayout.append(cpLeft, codesWrap);
    cardColor.appendChild(cpLayout);

    const footer = mk('div', 'tm-footer');
    const leftActs = mk('div', 'tm-left-acts');
    const btnAbove = mk('button', 'tm-act-btn', '↑ Tambah di atas');
    const btnBelow = mk('button', 'tm-act-btn', '↓ Tambah di bawah');
    const btnDel = mk('button', 'tm-act-btn danger', 'Hapus tier');
    btnAbove.type = 'button';
    btnBelow.type = 'button';
    btnDel.type = 'button';

    btnAbove.addEventListener('click', () => {
        const idx = state.tiers.findIndex(x => x.id === tierId);
        end();
        if (idx !== -1) addTier(idx);
    });
    btnBelow.addEventListener('click', () => {
        const idx = state.tiers.findIndex(x => x.id === tierId);
        end();
        if (idx !== -1) addTier(idx + 1);
    });
    btnDel.addEventListener('click', () => {
        end();
        deleteTier(tierId);
    });
    leftActs.append(btnAbove, btnBelow, btnDel);

    const rightBtns = mk('div', 'mbtns');
    rightBtns.style.marginTop = '0';
    const doneBtn = mk('button', 'primary', 'Selesai');
    doneBtn.type = 'button';
    rightBtns.appendChild(doneBtn);

    footer.append(leftActs, rightBtns);
    box.append(head, cardInfo, cardColor, footer);
    back.appendChild(box);
    document.body.appendChild(back);

    const initRgb = hexToRgb(t0.color);
    let hsv = rgbToHsv(initRgb.r, initRgb.g, initRgb.b);

    function drawSvCanvas() {
        const ctx = svCanvas.getContext('2d');
        const w = svCanvas.width, h = svCanvas.height;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = `hsl(${Math.round(hsv.h)}, 100%, 50%)`;
        ctx.fillRect(0, 0, w, h);

        const gradWhite = ctx.createLinearGradient(0, 0, w, 0);
        gradWhite.addColorStop(0, 'rgba(255,255,255,1)');
        gradWhite.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gradWhite;
        ctx.fillRect(0, 0, w, h);

        const gradBlack = ctx.createLinearGradient(0, 0, 0, h);
        gradBlack.addColorStop(0, 'rgba(0,0,0,0)');
        gradBlack.addColorStop(1, 'rgba(0,0,0,1)');
        ctx.fillStyle = gradBlack;
        ctx.fillRect(0, 0, w, h);

        svCursor.style.left = (hsv.s * 100) + '%';
        svCursor.style.top = ((1 - hsv.v) * 100) + '%';
    }

    function syncColorUI(hex, skipInput = null) {
        const cleanHex = hex.toLowerCase();
        const { r, g, b } = hexToRgb(cleanHex);
        const { h, s, l } = rgbToHsl(r, g, b);
        const fg = textColorFor(cleanHex);

        badgePreview.style.background = cleanHex;
        badgePreview.style.color = fg;
        nativeColor.value = cleanHex;
        hueSlider.value = String(Math.round(hsv.h));
        drawSvCanvas();

        if (skipInput !== 'hex') hexInp.value = cleanHex.toUpperCase();
        if (skipInput !== 'rgb') rgbInp.value = `rgb(${r}, ${g}, ${b})`;
        if (skipInput !== 'hsl') hslInp.value = `hsl(${h}, ${s}%, ${l}%)`;

        swatchBtns.forEach((btn, swHex) => btn.classList.toggle('on', swHex === cleanHex));
    }

    function applyColorFromHex(hex, skipInput = null) {
        const curT = getTier();
        if (!curT) return;
        ensureUndo();
        curT.color = hex.toLowerCase();
        const { r, g, b } = hexToRgb(curT.color);
        const nextHsv = rgbToHsv(r, g, b);
        if (nextHsv.s > 0.01) hsv.h = nextHsv.h;
        hsv.s = nextHsv.s;
        hsv.v = nextHsv.v;
        syncColorUI(curT.color, skipInput);
        render();
        saveSoon();
    }

    function applyColorFromHsv() {
        const { r, g, b } = hsvToRgb(hsv.h, hsv.s, hsv.v);
        const hex = rgbToHex(r, g, b);
        const curT = getTier();
        if (!curT) return;
        ensureUndo();
        curT.color = hex;
        syncColorUI(hex);
        render();
        saveSoon();
    }

    function handleSvPointer(ev) {
        const rect = svWrap.getBoundingClientRect();
        hsv.s = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        hsv.v = Math.max(0, Math.min(1, 1 - (ev.clientY - rect.top) / rect.height));
        applyColorFromHsv();
    }
    svWrap.addEventListener('pointerdown', e => {
        e.preventDefault();
        handleSvPointer(e);
        const move = ev => handleSvPointer(ev);
        const up = () => {
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            document.removeEventListener('pointercancel', up);
        };
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', up);
        document.addEventListener('pointercancel', up);
    });

    hueSlider.addEventListener('input', () => {
        hsv.h = +hueSlider.value;
        applyColorFromHsv();
    });
    nativeColor.addEventListener('input', () => applyColorFromHex(nativeColor.value));

    nameInp.addEventListener('input', () => {
        const curT = getTier();
        if (!curT) return;
        ensureUndo();
        curT.name = nameInp.value;
        badgePreview.textContent = curT.name || 'Tier';
        head.firstChild.textContent = `Pengaturan Tier "${curT.name}"`;
        render();
        saveSoon();
    });

    syncColorUI(t0.color);

    let closed = false;
    function end() {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        closeModalAnim(back);
    }
    function onKey(e) {
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            const ae = document.activeElement;
            if (ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && box.contains(ae)) ae.blur();
            else end();
        }
    }
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('mousedown', e => { if (e.target === back) end(); });
    doneBtn.addEventListener('click', end);
}

// ---------- Export PNG (Menghormati Rasio, Posisi Crop, Zoom, dan Frame Slideshow Aktif) ----------
const PNG_BASE = 120;
const PNG_W = 1280, PNG_LABEL = 150, PNG_GAP = 6, PNG_PAD = 8;
const PNG_MAX_H = 12000;
const PNG_MAX_ROWS = 25;
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#000';
const textColorFor = hex => {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return '#fff';
    const n = parseInt(m[1], 16);
    return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) > 150 ? '#111' : '#fff';
};
function wrapLines(ctx, text, maxW) {
    const out = [];
    String(text).split('\n').forEach(par => {
        let line = '';
        par.split(/\s+/).filter(Boolean).forEach(word => {
            const t = line ? line + ' ' + word : word;
            if (!line || ctx.measureText(t).width <= maxW) line = t; else { out.push(line); line = word; }
        });
        out.push(line);
    });
    return out;
}
function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}
const pngTileSize = () => getTileDimensions(PNG_BASE, state.ratio);
const pngPerRow = () => {
    const { w } = pngTileSize();
    return Math.max(1, Math.floor((PNG_W - PNG_LABEL - PNG_PAD) / (w + PNG_GAP)));
};
const pngRowH = t => {
    const { h } = pngTileSize();
    const rows = Math.max(1, Math.ceil(t.items.length / pngPerRow()));
    return PNG_PAD * 2 + rows * h + (rows - 1) * PNG_GAP;
};
function getDescPlainText() {
    const el = document.getElementById('listDesc');
    return (el ? el.innerText : state.desc || '').trim();
}
function pngHeader(ctx, part) {
    ctx.font = '15px system-ui, sans-serif';
    const plain = getDescPlainText();
    const desc = part === 0 && plain ? wrapLines(ctx, plain, PNG_W - 48) : [];
    return { desc, h: 24 + 40 + (desc.length ? desc.length * 22 + 8 : 0) + 14 };
}
function planPng() {
    const ctx = document.createElement('canvas').getContext('2d');
    const chunks = [];
    let cur = [], h = pngHeader(ctx, 0).h;
    for (const t of state.tiers) {
        const th = pngRowH(t) + PNG_GAP;
        if (cur.length && (cur.length >= PNG_MAX_ROWS || h + th > PNG_MAX_H)) { chunks.push(cur); cur = []; h = pngHeader(ctx, chunks.length).h; }
        cur.push(t);
        h += th;
    }
    if (cur.length) chunks.push(cur);
    return chunks;
}
async function drawTile(ctx, primaryId, x, y, tw, th) {
    const fid = activeFrameId(primaryId);
    const rec = state.images[fid] || state.images[primaryId];
    if (!rec) return;
    const c = getCrop(fid);
    ctx.save();
    roundRectPath(ctx, x, y, tw, th, 6);
    ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.fillRect(x, y, tw, th);
    try {
        const bmp = await createImageBitmap(rec.blob);
        const s0 = state.fit === 'contain' ? Math.min(tw / bmp.width, th / bmp.height) : Math.max(tw / bmp.width, th / bmp.height);
        const w0 = bmp.width * s0, h0 = bmp.height * s0;
        const dx0 = (tw - w0) * (c.x / 100);
        const dy0 = (th - h0) * (c.y / 100);
        const ox = tw * (c.x / 100);
        const oy = th * (c.y / 100);
        const dx = ox + (dx0 - ox) * c.z;
        const dy = oy + (dy0 - oy) * c.z;
        ctx.drawImage(bmp, x + dx, y + dy, w0 * c.z, h0 * c.z);
        bmp.close();
    } catch (err) { console.error('Gambar dilewati:', primaryId, err); }
    ctx.restore();
}
async function drawPngChunk(chunk, part, parts) {
    const ctx0 = document.createElement('canvas').getContext('2d');
    const head = pngHeader(ctx0, part);
    const H = head.h + chunk.reduce((s, t) => s + pngRowH(t) + PNG_GAP, 0);
    const canvas = document.createElement('canvas');
    canvas.width = PNG_W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const FONT = 'system-ui, "Segoe UI", sans-serif';
    ctx.fillStyle = cssVar('--bg');
    ctx.fillRect(0, 0, PNG_W, H);
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = cssVar('--text');
    ctx.font = `700 28px ${FONT}`;
    ctx.fillText(curName() + (parts > 1 ? `  (${part + 1}/${parts})` : ''), 24, 56, PNG_W - 48);
    ctx.fillStyle = cssVar('--muted');
    ctx.font = `15px ${FONT}`;
    head.desc.forEach((line, i) => ctx.fillText(line, 24, 84 + i * 22, PNG_W - 48));
    let y = head.h;
    const { w: tw, h: th } = pngTileSize();
    const perRow = pngPerRow();
    for (const t of chunk) {
        const rh = pngRowH(t);
        ctx.fillStyle = cssVar('--panel');
        roundRectPath(ctx, 12, y, PNG_W - 24, rh, 10);
        ctx.fill();
        ctx.save();
        roundRectPath(ctx, 12, y, PNG_W - 24, rh, 10);
        ctx.clip();
        ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#888888';
        ctx.fillRect(12, y, PNG_LABEL - 12, rh);
        ctx.restore();
        ctx.fillStyle = textColorFor(t.color);
        ctx.font = `700 22px ${FONT}`;
        ctx.textAlign = 'center';
        const lines = wrapLines(ctx, t.name || ' ', PNG_LABEL - 36).slice(0, 4);
        lines.forEach((ln, i) => ctx.fillText(ln, 12 + (PNG_LABEL - 12) / 2, y + rh / 2 + (i - (lines.length - 1) / 2) * 26 + 8, PNG_LABEL - 28));
        ctx.textAlign = 'left';
        for (let k = 0; k < t.items.length; k++) {
            await drawTile(ctx, t.items[k], PNG_LABEL + (k % perRow) * (tw + PNG_GAP), y + PNG_PAD + Math.floor(k / perRow) * (th + PNG_GAP), tw, th);
        }
        y += rh + PNG_GAP;
    }
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}
function saveBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function exportPNG() {
    if (!viewOnly && !db) return dbNotReady();
    const chunks = planPng(), nImg = state.tiers.reduce((s, t) => s + t.items.length, 0);
    if (!nImg) { tell('Belum ada gambar di tier', 'Pindahkan gambar ke tier dulu, baru di-export jadi PNG.'); return; }
    const { w: tw, h: th } = pngTileSize();
    const info = `${state.tiers.length} tier dan ${nImg} gambar akan jadi ${chunks.length} file PNG (ukuran gambar ${tw}×${th} px). `
        + 'GIF menjadi gambar diam dan properti tidak ikut.' + (chunks.length > 1 ? ' Browser mungkin meminta izin untuk mengunduh beberapa file sekaligus.' : '');
    if (!(await askConfirm('Export PNG', info, 'Export'))) return;
    try {
        const base = fileSafe(curName());
        for (let p = 0; p < chunks.length; p++) {
            statusEl.textContent = `Membuat PNG ${p + 1}/${chunks.length}…`;
            const blob = await drawPngChunk(chunks[p], p, chunks.length);
            if (!blob) throw new Error('Browser gagal membuat gambar (terlalu besar?)');
            saveBlob(blob, chunks.length > 1 ? `${base} (${p + 1} dari ${chunks.length}).png` : `${base}.png`);
            await new Promise(r => setTimeout(r, 400));
        }
        statusEl.textContent = 'Export PNG selesai';
    } catch (err) {
        console.error(err);
        statusEl.textContent = 'Export PNG gagal';
        tell('Export PNG gagal', err.message);
    }
}

// ---------- Pengingat Backup ----------
function renderBackupInfo() {
    const el = document.getElementById('backupInfo');
    if (viewOnly) { el.textContent = ''; el.classList.remove('warn'); return; }
    const empty = !state.pool.length && !state.tiers.some(t => t.items.length);
    if (!db || empty) { el.textContent = ''; el.classList.remove('warn'); return; }
    const days = state.exportedAt ? Math.floor((Date.now() - state.exportedAt) / 86400000) : null;
    const changed = state.updatedAt > state.exportedAt;
    let text, warn;
    if (days === null) { text = 'Belum pernah di-export'; warn = true; }
    else {
        text = 'Export terakhir: ' + (days === 0 ? 'hari ini' : days + ' hari lalu') + (changed ? ' · ada perubahan baru' : '');
        warn = changed && days >= 7;
    }
    el.textContent = (warn ? '⚠ ' : '') + text;
    el.classList.toggle('warn', warn);
}

async function confirmAndExport() {
    if (!viewOnly && !db) return dbNotReady();
    if (await askConfirm('Export tierlist?', `"${curName()}" akan diunduh sebagai ${fileSafe(curName())}.json.`, 'Export')) exportJSON();
}

// ---------- Pencarian & Filter Gambar Belum Diisi Properti ----------
let searchQ = '';
let hitCursor = -1;
const matchId = id => {
    if (filterEmptyProps) return !hasProps(id);
    return !!searchQ && (state.props[id] || []).some(p => (p.t + ' ' + p.v).toLowerCase().includes(searchQ));
};
function applySearch() {
    const active = filterEmptyProps || !!searchQ;
    itemEls.forEach(el => {
        const id = el.dataset.id;
        const hit = active && matchId(id);
        el.classList.toggle('hit', hit);
        el.classList.toggle('dim', active && !hit);
    });
    rowEls.forEach((row, id) => {
        const tier = state.tiers.find(t => t.id === id);
        if (!tier) return;
        const n = active ? tier.items.filter(matchId).length : 0;
        row.classList.toggle('hit', n > 0 && !!tier.collapsed);
        row.querySelector('.count').textContent = `${tier.items.length} gambar` + (active ? ` · ${n} ${filterEmptyProps ? 'belum diisi' : 'cocok'}` : '');
    });
    const uniqueAll = [...new Set([...state.pool, ...state.tiers.flatMap(t => t.items)])];
    const total = active ? uniqueAll.filter(matchId).length : 0;
    if (filterEmptyProps) {
        document.getElementById('searchInfo').textContent = total ? `${total} belum diisi` : 'semua sudah diisi!';
    } else {
        document.getElementById('searchInfo').textContent = searchQ ? (total ? `${total} cocok` : 'tidak ada yang cocok') : '';
    }
}
function jumpNext() {
    const els = [...document.querySelectorAll('.item.hit, .tier.collapsed.hit')];
    if (!els.length) return;
    hitCursor = (hitCursor + 1) % els.length;
    els[hitCursor].scrollIntoView({ block: 'center', behavior: 'smooth' });
}

// ---------- Visualisasi Benang Emas (Gold Thread) untuk Linked Item ----------
const SVG_NS = 'http://www.w3.org/2000/svg';
const linkThreadsSvg = document.createElementNS(SVG_NS, 'svg');
linkThreadsSvg.id = 'linkThreadsSvg';
linkThreadsSvg.setAttribute('class', 'link-threads-svg');
linkThreadsSvg.setAttribute('aria-hidden', 'true');
linkThreadsSvg.innerHTML = `<defs>
  <linearGradient id="linkGoldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
    <stop offset="0%" stop-color="#fff4b8"/>
    <stop offset="50%" stop-color="#f6c94c"/>
    <stop offset="100%" stop-color="#d89216"/>
  </linearGradient>
</defs><g class="link-threads-layer"></g>`;
document.body.appendChild(linkThreadsSvg);
const linkThreadsLayer = linkThreadsSvg.querySelector('.link-threads-layer');
const linkEdgeLayer = mk('div', 'link-edge-layer');
linkEdgeLayer.setAttribute('aria-hidden', 'true');
document.body.appendChild(linkEdgeLayer);

let activeLinkHover = null;
let linkThreadRaf = null;

function clearLinkDragUI() {
    document.querySelectorAll('.zone.link-over').forEach(z => z.classList.remove('link-over'));
    marker.classList.remove('link-mode');
}

function hideLinkThreads() {
    activeLinkHover = null;
    if (linkThreadRaf) { cancelAnimationFrame(linkThreadRaf); linkThreadRaf = null; }
    linkThreadsLayer.replaceChildren();
    linkEdgeLayer.replaceChildren();
    document.querySelectorAll('.item.link-hovered').forEach(x => x.classList.remove('link-hovered', 'link-origin'));
    document.querySelectorAll('.tier.link-tier-glow').forEach(x => x.classList.remove('link-tier-glow'));
}

function drawLinkThreads() {
    linkThreadRaf = null;
    linkThreadsLayer.replaceChildren();
    linkEdgeLayer.replaceChildren();
    document.querySelectorAll('.item.link-hovered').forEach(x => x.classList.remove('link-hovered', 'link-origin'));
    document.querySelectorAll('.tier.link-tier-glow').forEach(x => x.classList.remove('link-tier-glow'));

    if (!activeLinkHover || dragId || dragTierId || document.querySelector('.mback')) return;
    const { id, originEl } = activeLinkHover;
    if (!originEl || !originEl.isConnected) { activeLinkHover = null; return; }
    const linkedTiers = tiersOfItem(id);
    if (linkedTiers.length <= 1) return;

    const oRect = originEl.getBoundingClientRect();
    if (oRect.width === 0 || oRect.height === 0) return;
    const x1 = oRect.left + oRect.width / 2;
    const y1 = oRect.top + oRect.height / 2;
    originEl.classList.add('link-hovered', 'link-origin');

    const headerEl = document.getElementById('appHeader');
    const topSafe = (headerEl ? headerEl.getBoundingClientRect().bottom : 54) + 12;
    const botSafe = innerHeight - 24;

    const svgEl = (tag, attrs) => {
        const n = document.createElementNS(SVG_NS, tag);
        for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
        return n;
    };

    linkedTiers.forEach((t, idx) => {
        if (t.id === originEl.dataset.zone) return;
        const rowEl = rowEls.get(t.id);
        let targetEl = null;
        if (t.collapsed) {
            if (rowEl) {
                rowEl.classList.add('link-tier-glow');
                targetEl = rowEl.querySelector('.label');
            }
        } else {
            targetEl = itemEls.get(itemKey(t.id, id));
            if (targetEl) targetEl.classList.add('link-hovered');
        }
        if (!targetEl) return;

        const r = targetEl.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        let x2 = r.left + r.width / 2;
        let y2 = r.top + r.height / 2;
        let offDir = 0;
        if (r.bottom < topSafe) {
            offDir = -1;
            y2 = topSafe + 4;
            x2 = Math.min(innerWidth - 90, Math.max(90, x2));
        } else if (r.top > botSafe) {
            offDir = 1;
            y2 = botSafe;
            x2 = Math.min(innerWidth - 90, Math.max(90, x2));
        }

        const dx = x2 - x1;
        const dy = y2 - y1;
        const dist = Math.hypot(dx, dy);
        // Lengkungkan benang emas secara elegan agar tidak tumpang tindih atau kaku
        const curveSign = (dx >= 0 ? 1 : -1) * (idx % 2 === 0 ? 1 : -1);
        const bow = Math.min(120, Math.max(38, dist * 0.24)) * curveSign;
        const cx1 = x1 + dx * 0.28 + bow;
        const cy1 = y1 + dy * 0.28;
        const cx2 = x2 - dx * 0.28 + bow * 0.6;
        const cy2 = y2 - dy * 0.28;
        const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;

        linkThreadsLayer.append(
            svgEl('path', { d, class: 'link-thread-glow' }),
            svgEl('path', { d, class: 'link-thread-line' }),
            svgEl('path', { d, class: 'link-thread-spark' }),
            svgEl('circle', { cx: x1.toFixed(1), cy: y1.toFixed(1), r: 4.5, class: 'link-thread-dot' }),
            svgEl('circle', { cx: x2.toFixed(1), cy: y2.toFixed(1), r: 4.5, class: 'link-thread-dot' })
        );

        if (offDir !== 0) {
            const tag = mk('div', 'link-edge-tag', `${offDir < 0 ? '↑' : '↓'} ${t.name}`);
            tag.style.left = `${x2}px`;
            tag.style.top = offDir < 0 ? `${topSafe + 10}px` : `${botSafe - 30}px`;
            linkEdgeLayer.appendChild(tag);
        }
    });
}

function showLinkThreads(id, originEl) {
    if (!isItemLinked(id)) { hideLinkThreads(); return; }
    activeLinkHover = { id, originEl };
    if (!linkThreadRaf) linkThreadRaf = requestAnimationFrame(drawLinkThreads);
}

const scheduleLinkThreadUpdate = () => {
    if (activeLinkHover && !linkThreadRaf) linkThreadRaf = requestAnimationFrame(drawLinkThreads);
};
window.addEventListener('scroll', scheduleLinkThreadUpdate, { passive: true });
window.addEventListener('resize', scheduleLinkThreadUpdate, { passive: true });

const itemEls = new Map();
const rowEls = new Map();

// ---------- Drag Item Berbasis Pointer Events (Scroll Wheel Bebas + Alt-Link + Shift-Slideshow + Inventaris Tertutup Tidak Auto-Buka) ----------
function clearPointerDragHighlights() {
    document.querySelectorAll('.zone.over, .zone.link-over').forEach(z => z.classList.remove('over', 'link-over'));
    document.querySelectorAll('.item.merge-target').forEach(x => x.classList.remove('merge-target'));
    dock.classList.remove('dock-over');
    marker.classList.remove('link-mode');
    marker.remove();
}

function updatePointerDragTarget(x, y, shiftKey, altKey) {
    if (!pDrag || !pDrag.started) return;
    pDrag.lastX = x;
    pDrag.lastY = y;
    pDrag.shiftKey = !!shiftKey;
    pDrag.altKey = !!altKey;

    if (pDrag.ghost) {
        const w = pDrag.ghost.offsetWidth || 88;
        const h = pDrag.ghost.offsetHeight || 88;
        pDrag.ghost.style.transform = `translate3d(${Math.round(x - w / 2)}px, ${Math.round(y - h / 2)}px, 0)`;
    }

    clearPointerDragHighlights();
    pDrag.mergeTargetId = null;
    pDrag.dropZoneId = null;
    pDrag.dropZoneEl = null;

    const stack = document.elementsFromPoint(x, y);
    const dockOpen = !dock.classList.contains('closed');
    const overClosedDock = !dockOpen && stack.some(el => el === dock);
    // Jika inventaris sedang ditutup, jangan buka otomatis & jangan tangkap drop agar bisa scroll ke bawah dengan nyaman
    if (overClosedDock) {
        if (pDrag.ghost) pDrag.ghost.classList.remove('mode-link', 'mode-merge');
        return;
    }

    // 1. Tahan Shift di atas item lain = gabung slideshow
    if (shiftKey) {
        const targetItem = stack.find(el => el.classList && el.classList.contains('item') && el !== pDrag.el && el.dataset.id !== pDrag.id);
        if (targetItem) {
            targetItem.classList.add('merge-target');
            pDrag.mergeTargetId = targetItem.dataset.id;
            if (pDrag.ghost) {
                pDrag.ghost.classList.remove('mode-link');
                pDrag.ghost.classList.add('mode-merge');
                const pill = pDrag.ghost.querySelector('.drag-ghost-pill');
                if (pill) pill.textContent = '+ Slideshow';
            }
            return;
        }
    }

    // 2. Inventaris yang sedang TERBUKA (hitbox penuh 1 panel dock)
    const poolEl = document.getElementById('pool');
    if (dockOpen && stack.some(el => el === dock)) {
        dock.classList.add('dock-over');
        poolEl.classList.add('over');
        placeMarker(poolEl, x, y);
        pDrag.dropZoneId = 'pool';
        pDrag.dropZoneEl = poolEl;
        if (pDrag.ghost) pDrag.ghost.classList.remove('mode-link', 'mode-merge');
        return;
    }

    // 3. Zona tier
    const zoneEl = stack.find(el => el.classList && el.classList.contains('zone') && el !== poolEl);
    if (zoneEl) {
        const tierRow = zoneEl.closest('.tier');
        if (!tierRow || !tierRow.classList.contains('collapsed')) {
            const zoneId = zoneEl.dataset.zone;
            const isLinkMode = !!(altKey && zoneId && zoneId !== 'pool' && dragSourceZone && dragSourceZone !== 'pool' && dragSourceZone !== zoneId);
            zoneEl.classList.toggle('over', !isLinkMode);
            zoneEl.classList.toggle('link-over', isLinkMode);
            marker.classList.toggle('link-mode', isLinkMode);
            placeMarker(zoneEl, x, y);
            pDrag.dropZoneId = zoneId;
            pDrag.dropZoneEl = zoneEl;
            if (pDrag.ghost) {
                pDrag.ghost.classList.remove('mode-merge');
                pDrag.ghost.classList.toggle('mode-link', isLinkMode);
                const pill = pDrag.ghost.querySelector('.drag-ghost-pill');
                if (pill && isLinkMode) pill.textContent = '🔗 Link Tier';
            }
            return;
        }
    }

    if (pDrag.ghost) pDrag.ghost.classList.remove('mode-link', 'mode-merge');
}

function finishPointerDrag(commit) {
    if (!pDrag) return;
    const cur = pDrag;
    pDrag = null;
    if (!cur.started) return;

    suppressNextClick = true;
    setTimeout(() => { suppressNextClick = false; }, 120);

    const dropIdx = (cur.dropZoneEl && marker.parentElement === cur.dropZoneEl) ? markerIndex(cur.dropZoneEl) : null;
    clearPointerDragHighlights();
    stopAutoScroll();
    if (cur.ghost) cur.ghost.remove();
    if (cur.el) cur.el.classList.remove('dragging');
    document.body.classList.remove('item-dragging');

    let changed = false;
    if (commit) {
        if (cur.mergeTargetId && cur.mergeTargetId !== cur.id) {
            pushUndo();
            mergeItemIntoSlideshow(cur.mergeTargetId, cur.id);
            changed = true;
        } else if (cur.dropZoneId) {
            const zoneId = cur.dropZoneId;
            const index = dropIdx != null ? dropIdx : listOf(zoneId).length;
            pushUndo();
            const isAltLink = !!(cur.altKey && zoneId !== 'pool' && cur.zoneId && cur.zoneId !== 'pool' && cur.zoneId !== zoneId);
            if (isAltLink) {
                linkItemToTier(cur.id, zoneId, index);
            } else if (zoneId === 'pool') {
                if (cur.zoneId && cur.zoneId !== 'pool' && tiersOfItem(cur.id).length > 1) {
                    removeFromZone(cur.zoneId, cur.id);
                } else {
                    removeEverywhere(cur.id);
                    state.pool.splice(index, 0, cur.id);
                }
            } else {
                if (cur.zoneId) removeFromZone(cur.zoneId, cur.id);
                else removeEverywhere(cur.id);
                linkItemToTier(cur.id, zoneId, index);
            }
            lastDroppedId = cur.id;
            changed = true;
        }
    }

    dragId = null;
    dragSourceZone = null;
    if (changed) afterChange();
    else render();
}

window.addEventListener('pointermove', e => {
    if (!pDrag) return;
    if (!pDrag.started) {
        if (Math.hypot(e.clientX - pDrag.startX, e.clientY - pDrag.startY) < 6) return;
        pDrag.started = true;
        dragId = pDrag.id;
        dragSourceZone = pDrag.zoneId;
        hideTip();
        hideLinkThreads();
        pDrag.el.classList.add('dragging');
        document.body.classList.add('item-dragging');

        const ghost = mk('div', 'drag-ghost');
        const gImg = mk('img');
        const fid = activeFrameId(pDrag.id);
        if (state.images[fid]) gImg.src = state.images[fid].url;
        applyImgCrop(gImg, fid);
        const pill = mk('span', 'drag-ghost-pill');
        ghost.append(gImg, pill);
        document.body.appendChild(ghost);
        pDrag.ghost = ghost;

        dragActive = true;
        dragClientY = e.clientY;
        lastDragOverTs = Date.now();
        const dockOpen = !dock.classList.contains('closed');
        const dockTop = dockOpen ? dock.getBoundingClientRect().top : innerHeight;
        leftBottomSinceDock = e.clientY < dockTop - 90;
        startAutoScroll();
    }
    dragClientY = e.clientY;
    lastDragOverTs = Date.now();
    updatePointerDragTarget(e.clientX, e.clientY, e.shiftKey, e.altKey);
});

window.addEventListener('pointerup', () => finishPointerDrag(true));
window.addEventListener('pointercancel', () => finishPointerDrag(false));
window.addEventListener('blur', () => finishPointerDrag(false));
window.addEventListener('scroll', () => {
    if (pDrag && pDrag.started) {
        updatePointerDragTarget(pDrag.lastX, pDrag.lastY, pDrag.shiftKey, pDrag.altKey);
    }
}, { passive: true });
window.addEventListener('keydown', e => {
    if (!pDrag || !pDrag.started) return;
    if (e.key === 'Escape') {
        e.preventDefault();
        finishPointerDrag(false);
    } else if (e.key === 'Shift' || e.key === 'Alt') {
        updatePointerDragTarget(pDrag.lastX, pDrag.lastY, e.shiftKey, e.altKey);
    }
});
window.addEventListener('keyup', e => {
    if (!pDrag || !pDrag.started) return;
    if (e.key === 'Shift' || e.key === 'Alt') {
        updatePointerDragTarget(pDrag.lastX, pDrag.lastY, e.shiftKey, e.altKey);
    }
});

function makeItem(id, zoneId) {
    const key = itemKey(zoneId, id);
    let el = itemEls.get(key);
    if (!el) {
        el = document.createElement('div');
        el.className = 'item';
        el.dataset.id = id;
        el.dataset.zone = zoneId;
        el.innerHTML = '<img alt=""><span class="slide-badge" hidden></span><span class="link-badge" hidden title="Linked item (tertaut di beberapa tier)"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></span><span class="item-cap"></span><button class="del" type="button" title="Hapus">×</button>';
        // Pointer Events drag untuk item internal agar scroll wheel tetap bisa dipakai bebas saat hold gambar!
        el.addEventListener('pointerdown', e => {
            if (viewOnly || e.button !== 0 || e.target.closest('.del')) return;
            e.preventDefault();
            pDrag = {
                id,
                zoneId: el.dataset.zone,
                el,
                startX: e.clientX,
                startY: e.clientY,
                lastX: e.clientX,
                lastY: e.clientY,
                shiftKey: e.shiftKey,
                altKey: e.altKey,
                started: false,
                ghost: null,
                mergeTargetId: null,
                dropZoneId: null,
                dropZoneEl: null,
            };
        });
        el.addEventListener('mouseenter', e => {
            if (pDrag && pDrag.started) return;
            showTip(id, e);
            if (isItemLinked(id)) showLinkThreads(id, el);
        });
        el.addEventListener('mousemove', e => { if (tip.style.display === 'block') moveTip(e); });
        el.addEventListener('mouseleave', () => {
            hideTip();
            hideLinkThreads();
        });
        el.addEventListener('click', e => {
            if (suppressNextClick || e.target.closest('.del')) return;
            openDetail(id, el.dataset.zone);
        });
        el.querySelector('.del').addEventListener('click', () => deleteImage(id, el.dataset.zone));

        // Tetap dukung Shift + drop file gambar eksternal dari File Explorer langsung ke item ini untuk gabung slideshow!
        el.addEventListener('dragover', e => {
            if (viewOnly || dragTierId || !hasExternalFiles(e.dataTransfer)) return;
            if (e.shiftKey) {
                e.preventDefault();
                e.stopPropagation();
                el.classList.add('merge-target');
                marker.remove();
            } else {
                el.classList.remove('merge-target');
            }
        });
        el.addEventListener('dragleave', () => el.classList.remove('merge-target'));
        el.addEventListener('drop', async e => {
            el.classList.remove('merge-target');
            if (viewOnly || dragTierId || !e.shiftKey) return;
            if (e.dataTransfer.files && e.dataTransfer.files.length) {
                e.preventDefault();
                e.stopPropagation();
                clearLinkDragUI();
                stopAutoScroll();
                pushUndo();
                const newIds = await storeFilesAsImages(e.dataTransfer.files);
                if (newIds.length) {
                    if (!state.slides[id]) state.slides[id] = [];
                    state.slides[id].push(...newIds);
                    lastDroppedId = id;
                }
                afterChange();
            }
        });

        itemEls.set(key, el);
    }
    el.dataset.zone = zoneId;
    el.draggable = false;
    const delBtn = el.querySelector('.del');
    const linked = isItemLinked(id);
    delBtn.hidden = viewOnly;
    delBtn.title = linked ? 'Lepas tautan dari tier ini' : 'Hapus';
    el.classList.remove('dragging', 'merge-target');

    const linkBadge = el.querySelector('.link-badge');
    if (linkBadge) linkBadge.hidden = !linked;

    const frames = getFrames(id);
    const fid = activeFrameId(id);
    const img = el.querySelector('img:not(.slide-ghost)');
    if (state.images[fid] && img.getAttribute('src') !== state.images[fid].url) {
        img.src = state.images[fid].url;
    }
    applyImgCrop(img, fid);

    const badge = el.querySelector('.slide-badge');
    if (badge) {
        if (frames.length > 1) {
            const curIdx = (slideCursors.get(id) || 0) % frames.length;
            badge.hidden = false;
            badge.textContent = `${curIdx + 1}/${frames.length}`;
        } else {
            badge.hidden = true;
        }
    }

    const hp = hasProps(id);
    el.classList.toggle('has-props', hp);
    const cap = el.querySelector('.item-cap');
    if (cap) cap.textContent = hp ? itemCaptionText(id) : '';
    if (lastDroppedId === id) {
        el.classList.remove('just-dropped');
        void el.offsetWidth;
        el.classList.add('just-dropped');
        lastDroppedId = null;
    }
    return el;
}

function syncItems(zone, ids, zoneId) {
    const want = ids.map(id => makeItem(id, zoneId)), keep = new Set(want);
    [...zone.children].forEach(ch => { if (!keep.has(ch)) ch.remove(); });
    want.forEach((el, i) => { if (zone.children[i] !== el) zone.insertBefore(el, zone.children[i] || null); });
}

function makeRow(id) {
    const T = () => state.tiers.find(t => t.id === id);
    const row = document.createElement('div');
    row.className = 'tier';
    row.innerHTML = `
    <div class="label">
      <div class="name" contenteditable="true" spellcheck="false"></div>
      <span class="count"></span>
      <button class="tgear" type="button" title="Pengaturan & deskripsi tier">⚙</button>
      <button class="tfold" type="button" title="Lipat / buka tier">▾</button>
      <div class="thandle" draggable="true" title="Seret untuk memindahkan tier">⠿</div>
    </div>
    <div class="zone"></div>`;
    const label = row.firstElementChild, nameEl = label.querySelector('.name');
    let nameEdited = false;
    nameEl.addEventListener('input', () => {
        if (viewOnly) return;
        if (!nameEdited) { pushUndo(); nameEdited = true; }
        T().name = nameEl.textContent;
        saveSoon();
    });
    nameEl.addEventListener('blur', () => { nameEdited = false; });
    nameEl.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); nameEl.blur(); } });

    label.addEventListener('mouseenter', e => {
        const tier = T();
        if (tier && tierHasInfo(tier)) showTipForTier(tier, e);
    });
    label.addEventListener('mousemove', e => { if (tip.style.display === 'block') moveTip(e); });
    label.addEventListener('mouseleave', hideTip);

    label.querySelector('.tgear').addEventListener('click', () => openTierModal(id));
    label.querySelector('.tfold').addEventListener('click', () => {
        const t = T();
        t.collapsed = !t.collapsed;
        render();
        saveSoon();
    });
    const handle = label.querySelector('.thandle');
    handle.addEventListener('dragstart', e => {
        if (viewOnly) { e.preventDefault(); return; }
        dragTierId = id;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', id);
        e.dataTransfer.setDragImage(row, 20, 20);
        setTimeout(() => row.classList.add('moving'));
    });
    handle.addEventListener('dragend', () => {
        dragTierId = null;
        stopAutoScroll();
        tmarker.remove();
        render();
    });
    row.lastElementChild.dataset.zone = id;
    wireZone(row.lastElementChild, id);
    return row;
}

const marker = document.createElement('div');
marker.className = 'marker';

function placeMarker(zoneEl, x, y) {
    const items = [...zoneEl.querySelectorAll('.item:not(.dragging)')];
    const before = items.find(el => {
        const r = el.getBoundingClientRect();
        return y < r.top || (y <= r.bottom && x < r.left + r.width / 2);
    });
    zoneEl.insertBefore(marker, before || null);
}
function markerIndex(zoneEl) {
    let n = 0;
    for (const el of zoneEl.children) {
        if (el === marker) break;
        if (el.classList.contains('item') && !el.classList.contains('dragging')) n++;
    }
    return n;
}

function wireZone(zoneEl, zoneId) {
    zoneEl.addEventListener('dragover', e => {
        if (viewOnly) return;
        if (hasExternalFiles(e.dataTransfer)) dragTierId = null;
        if (dragTierId) return;
        e.preventDefault();
        const isLinkMode = !!(e.altKey && dragId && zoneId !== 'pool' && dragSourceZone && dragSourceZone !== 'pool' && dragSourceZone !== zoneId);
        zoneEl.classList.toggle('over', !isLinkMode);
        zoneEl.classList.toggle('link-over', isLinkMode);
        marker.classList.toggle('link-mode', isLinkMode);
        placeMarker(zoneEl, e.clientX, e.clientY);
    });
    zoneEl.addEventListener('dragleave', e => {
        if (!zoneEl.contains(e.relatedTarget)) {
            zoneEl.classList.remove('over', 'link-over');
            marker.classList.remove('link-mode');
            marker.remove();
        }
    });
    zoneEl.addEventListener('drop', async e => {
        if (viewOnly) return;
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            dragTierId = null;
            dragId = null;
            dragSourceZone = null;
        }
        if (dragTierId) return;
        e.preventDefault();
        e.stopPropagation();
        stopAutoScroll();
        zoneEl.classList.remove('over', 'link-over');
        marker.classList.remove('link-mode');
        dock.classList.remove('dock-over');
        const index = markerIndex(zoneEl);
        marker.remove();
        pushUndo();
        if (dragId) {
            const isAltLink = !!(e.altKey && zoneId !== 'pool' && dragSourceZone && dragSourceZone !== 'pool' && dragSourceZone !== zoneId);
            if (isAltLink) {
                // Alt + Drag: tautkan item ke tier tujuan tanpa menghapus dari tier asal
                linkItemToTier(dragId, zoneId, index);
            } else if (zoneId === 'pool') {
                if (dragSourceZone && dragSourceZone !== 'pool' && tiersOfItem(dragId).length > 1) {
                    // Jika item masih tertaut di tier lain, seret ke inventaris hanya melepas salinan dari tier asal
                    removeFromZone(dragSourceZone, dragId);
                } else {
                    removeEverywhere(dragId);
                    state.pool.splice(index, 0, dragId);
                }
            } else {
                // Pindah normal: hanya pindahkan salinan dari dragSourceZone (jangan hapus salinan tertaut di tier lain!)
                if (dragSourceZone) removeFromZone(dragSourceZone, dragId);
                else removeEverywhere(dragId);
                linkItemToTier(dragId, zoneId, index);
            }
            lastDroppedId = dragId;
        } else if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            statusEl.textContent = 'Menyimpan…';
            await addFiles(e.dataTransfer.files, zoneId, index);
        }
        dragId = null;
        dragSourceZone = null;
        afterChange();
    });
}

// Hitbox 1 Panel Penuh untuk Inventaris (#dock) saat TERBUKA (jika sedang ditutup, tidak auto-buka agar tidak mengganggu scroll ke bawah!)
function wireDockFullHitbox() {
    const poolEl = document.getElementById('pool');
    dock.addEventListener('dragover', e => {
        if (viewOnly || dock.classList.contains('closed')) return;
        if (hasExternalFiles(e.dataTransfer)) dragTierId = null;
        if (dragTierId) return;
        e.preventDefault();
        dock.classList.add('dock-over');
        poolEl.classList.add('over');
        marker.classList.remove('link-mode');
        placeMarker(poolEl, e.clientX, e.clientY);
    });
    dock.addEventListener('dragleave', e => {
        if (!dock.contains(e.relatedTarget)) {
            dock.classList.remove('dock-over');
            poolEl.classList.remove('over');
            if (marker.parentElement === poolEl) marker.remove();
        }
    });
    dock.addEventListener('drop', async e => {
        if (viewOnly || dock.classList.contains('closed')) return;
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            dragTierId = null;
            dragId = null;
            dragSourceZone = null;
        }
        if (dragTierId) return;
        e.preventDefault();
        e.stopPropagation();
        stopAutoScroll();
        dock.classList.remove('dock-over');
        poolEl.classList.remove('over');
        marker.classList.remove('link-mode');
        const index = marker.parentElement === poolEl ? markerIndex(poolEl) : state.pool.length;
        marker.remove();
        pushUndo();
        if (dragId) {
            if (dragSourceZone && dragSourceZone !== 'pool' && tiersOfItem(dragId).length > 1) {
                removeFromZone(dragSourceZone, dragId);
            } else {
                removeEverywhere(dragId);
                state.pool.splice(index, 0, dragId);
            }
            lastDroppedId = dragId;
        } else if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            statusEl.textContent = 'Menyimpan…';
            await addFiles(e.dataTransfer.files, 'pool', index);
        }
        dragId = null;
        dragSourceZone = null;
        afterChange();
    });
}

const tmarker = document.createElement('div');
tmarker.className = 'tmarker';
const tiersBox = document.getElementById('tiers');

tiersBox.addEventListener('dragover', e => {
    if (viewOnly || !dragTierId) return;
    e.preventDefault();
    const rows = [...tiersBox.querySelectorAll(':scope > .tier:not(.moving)')];
    const before = rows.find(r => {
        const b = r.getBoundingClientRect();
        return e.clientY < b.top + b.height / 2;
    });
    tiersBox.insertBefore(tmarker, before || null);
});
tiersBox.addEventListener('drop', e => {
    if (viewOnly || !dragTierId) return;
    e.preventDefault();
    stopAutoScroll();
    let index = 0;
    for (const el of tiersBox.children) {
        if (el === tmarker) break;
        if (el.classList.contains('tier') && !el.classList.contains('moving')) index++;
    }
    tmarker.remove();
    pushUndo();
    const from = state.tiers.findIndex(t => t.id === dragTierId);
    const [moved] = state.tiers.splice(from, 1);
    state.tiers.splice(index, 0, moved);
    dragTierId = null;
    afterChange();
});

function applyViewOnlyUI() {
    document.body.classList.toggle('view-only', viewOnly);
    document.getElementById('viewOnlyBanner').hidden = !viewOnly;
    document.getElementById('voTitle').textContent = viewOnly ? `“${viewOnlyName}”` : '';
    document.getElementById('listsBar').hidden = viewOnly;
    document.getElementById('btnAddTierTop').hidden = viewOnly;
    document.getElementById('bottomAddRow').hidden = viewOnly;
    document.getElementById('btnUndo').hidden = viewOnly;
    document.getElementById('btnRedo').hidden = viewOnly;
    document.getElementById('btnPng').hidden = viewOnly;
    document.getElementById('btnExport').hidden = viewOnly;
    document.getElementById('btnImport').hidden = viewOnly;
    document.getElementById('btnAddPoolFiles').hidden = viewOnly;
    document.getElementById('backupInfo').hidden = viewOnly;
    document.getElementById('status').hidden = viewOnly;
    document.getElementById('usage').hidden = viewOnly;
    const btnEmpty = document.getElementById('btnFilterEmpty');
    if (btnEmpty) {
        btnEmpty.hidden = viewOnly;
        if (viewOnly && filterEmptyProps) {
            filterEmptyProps = false;
            btnEmpty.classList.remove('active');
        }
    }
    const descPanel = document.getElementById('descPanel');
    const descEl = document.getElementById('listDesc');
    const descTb = document.getElementById('descToolbar');
    const descHint = document.getElementById('descHint');
    const descGripEl = document.getElementById('descGrip');
    descEl.contentEditable = viewOnly ? 'false' : 'true';
    descTb.hidden = viewOnly;
    if (descHint) descHint.textContent = 'Klik untuk lipat / buka · tarik garis bawah untuk perbesar';
    if (descGripEl) descGripEl.hidden = false;
    descPanel.hidden = viewOnly && !getDescPlainText();
}

// ---------- Statistik & Informasi Detail Whole Tierlist ----------
function computeTierlistStats() {
    const tierCounts = new Map();
    state.tiers.forEach(t => {
        t.items.forEach(id => tierCounts.set(id, (tierCounts.get(id) || 0) + 1));
    });
    const uniqueTierItems = [...tierCounts.keys()];
    const linkedCount = [...tierCounts.values()].filter(c => c > 1).length;
    const poolItems = state.pool;
    const allItems = [...new Set([...uniqueTierItems, ...poolItems])];
    let totalPhotos = 0;
    let multiSlideCount = 0;
    let totalBytes = 0;
    const itemSizes = [];

    allItems.forEach(pid => {
        const frames = getFrames(pid);
        totalPhotos += frames.length;
        if (frames.length > 1) multiSlideCount++;
        let bytes = 0;
        frames.forEach(fid => {
            const b = state.images[fid] && state.images[fid].blob;
            if (b) bytes += b.size || 0;
        });
        totalBytes += bytes;
        itemSizes.push({ id: pid, bytes, slides: frames.length });
    });

    const withProps = allItems.filter(hasProps).length;
    const withoutProps = allItems.length - withProps;
    itemSizes.sort((a, b) => b.bytes - a.bytes);

    return {
        tiersCount: state.tiers.length,
        totalItems: allItems.length,
        inTiers: uniqueTierItems.length,
        inPool: poolItems.length,
        linkedCount,
        totalPhotos,
        multiSlideCount,
        withProps,
        withoutProps,
        totalBytes,
        heavyItems: itemSizes.slice(0, 6),
    };
}

function renderStatsBadge() {
    const btn = document.getElementById('btnStatsBadge');
    if (!btn) return;
    const st = computeTierlistStats();
    if (!st.totalItems) {
        btn.textContent = `${st.tiersCount} tier · 0 gambar`;
        return;
    }
    const extraFoto = st.totalPhotos > st.totalItems ? ` (${st.totalPhotos} foto)` : '';
    btn.textContent = `${st.tiersCount} tier · ${st.totalItems} gambar${extraFoto}`;
}

function openStatsModal() {
    hideTip();
    const st = computeTierlistStats();
    const back = mk('div', 'mback');
    const box = mk('div', 'modal');
    box.style.width = 'min(520px, 94vw)';
    box.appendChild(mk('h3', '', `Statistik & Informasi: ${curName()}`));
    box.appendChild(mk('p', '', 'Ringkasan isi tierlist, kelengkapan properti, dan ukuran penyimpanan gambar.'));

    const inner = mk('div', 'm-inner');
    const grid = mk('div', 'stats-grid');
    function addStat(val, label) {
        const b = mk('div', 'stat-box');
        b.append(mk('strong', '', String(val)), mk('span', '', label));
        grid.appendChild(b);
    }
    const linkNote = st.linkedCount ? ` · ${st.linkedCount} tertaut` : '';
    addStat(`${st.totalItems} item`, `${st.inTiers} di tier · ${st.inPool} di inventaris${linkNote}`);
    addStat(`${st.totalPhotos} foto`, `${st.multiSlideCount} item punya slideshow`);
    addStat(`${st.withProps} / ${st.totalItems}`, `Sudah diisi properti (${st.withoutProps} belum diisi)`);
    addStat(fmtBytes(st.totalBytes), st.totalPhotos ? `Rata-rata ${fmtBytes(Math.round(st.totalBytes / st.totalPhotos))} / foto` : 'Belum ada foto');
    inner.appendChild(grid);

    if (st.heavyItems.length) {
        inner.appendChild(mk('span', 'tm-label', 'Gambar / Slideshow Berukuran Paling Besar (Klik untuk buka)'));
        const hList = mk('div', 'heavy-list');
        st.heavyItems.forEach(h => {
            const row = mk('div', 'heavy-item');
            const im = mk('img');
            const fid = activeFrameId(h.id);
            if (state.images[fid]) im.src = state.images[fid].url;
            const tier = state.tiers.find(t => t.items.includes(h.id));
            const cap = itemCaptionText(h.id) || (tier ? `Tier ${tier.name}` : 'Inventaris');
            const info = mk('div', 'heavy-info', cap + (h.slides > 1 ? ` (${h.slides} slide)` : ''));
            const sz = mk('span', 'heavy-size', fmtBytes(h.bytes));
            row.append(im, info, sz);
            row.addEventListener('click', () => {
                close();
                setTimeout(() => openDetail(h.id), 170);
            });
            hList.appendChild(row);
        });
        inner.appendChild(hList);
    }

    const btns = mk('div', 'mbtns');
    if (st.withoutProps > 0) {
        const filterB = mk('button', '', `Sorot ${st.withoutProps} Gambar Belum Diisi`);
        filterB.type = 'button';
        filterB.addEventListener('click', () => {
            filterEmptyProps = true;
            btnFilterEmpty.classList.add('active');
            applySearch();
            close();
            setTimeout(jumpNext, 180);
        });
        btns.appendChild(filterB);
    }
    const okB = mk('button', 'primary', 'Tutup');
    okB.type = 'button';
    btns.appendChild(okB);

    box.append(inner, btns);
    back.appendChild(box);
    document.body.appendChild(back);

    let closed = false;
    function close() {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        closeModalAnim(back);
    }
    function onKey(e) {
        if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(); }
    }
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('mousedown', e => { if (e.target === back) close(); });
    okB.addEventListener('click', close);
}
document.getElementById('btnStatsBadge').addEventListener('click', openStatsModal);

function render() {
    applyViewOnlyUI();
    hideLinkThreads();
    const tiersEl = document.getElementById('tiers');
    tmarker.remove();
    document.querySelectorAll('.zone.over, .zone.link-over').forEach(z => z.classList.remove('over', 'link-over'));
    const live = new Set(state.tiers.map(t => t.id));
    rowEls.forEach((row, id) => { if (!live.has(id)) { row.remove(); rowEls.delete(id); } });
    const activeKeys = new Set();
    state.tiers.forEach((tier, i) => {
        let row = rowEls.get(tier.id);
        if (!row) { row = makeRow(tier.id); rowEls.set(tier.id, row); }
        const label = row.firstElementChild, nameEl = label.querySelector('.name');
        label.style.background = tier.color;
        label.style.color = textColorFor(tier.color);
        nameEl.contentEditable = viewOnly ? 'false' : 'true';
        if (nameEl.textContent !== tier.name && document.activeElement !== nameEl) nameEl.textContent = tier.name;
        row.classList.remove('moving');
        row.classList.toggle('collapsed', !!tier.collapsed);
        label.querySelector('.count').textContent = `${tier.items.length} gambar`;
        label.classList.toggle('has-info', tierHasInfo(tier));
        label.querySelector('.tgear').hidden = viewOnly;
        label.querySelector('.thandle').hidden = viewOnly;
        label.querySelector('.tfold').textContent = tier.collapsed ? '▸' : '▾';
        const visibleIds = tier.collapsed ? [] : tier.items;
        visibleIds.forEach(id => activeKeys.add(itemKey(tier.id, id)));
        syncItems(row.lastElementChild, visibleIds, tier.id);
        if (tiersEl.children[i] !== row) tiersEl.insertBefore(row, tiersEl.children[i] || null);
    });
    state.pool.forEach(id => activeKeys.add(itemKey('pool', id)));
    syncItems(document.getElementById('pool'), state.pool, 'pool');
    itemEls.forEach((el, key) => {
        const id = el.dataset.id;
        if (!activeKeys.has(key) || !(id in state.images)) {
            el.remove();
            itemEls.delete(key);
        }
    });
    document.getElementById('dockCount').textContent = state.pool.length ? `(${state.pool.length})` : '';
    renderStatsBadge();
    applySearch();
}

// ----------Много Tierlist ----------
function defaultTiers() {
    return [['S', '#e5534b'], ['A', '#e8943a'], ['B', '#e5c94b'], ['C', '#6fbf5f'], ['D', '#4f9de0']]
        .map(([name, color], i) => ({ id: 't' + (i + 1), name, color, items: [], desc: '' }));
}
async function createList(name) {
    const id = 'l' + crypto.randomUUID().slice(0, 8);
    await run('lists', 'readwrite', s => s.put({
        id, name, tiers: defaultTiers(), pool: [], fit: 'cover',
        ratio: '1:1', size: 88, showLabels: true, showLabelsV2: true, slideSpeed: 8500,
        props: {}, savedValues: [], crops: {}, slides: {}, desc: '', exportedAt: 0, updatedAt: 0
    }));
    lists.push({ id, name });
    return id;
}
function renderListSelect() {
    const sel = document.getElementById('listSelect');
    sel.innerHTML = '';
    lists.forEach(l => {
        const o = document.createElement('option');
        o.value = l.id;
        o.textContent = l.name;
        o.selected = l.id === currentId;
        sel.appendChild(o);
    });
}
async function loadList(id) {
    viewOnly = false;
    const rec = await run('lists', 'readonly', s => s.get(id));
    const imgs = await run('images', 'readonly', s => s.index('listId').getAll(id));
    Object.values(state.images).forEach(i => URL.revokeObjectURL(i.url));
    Object.values(trash).forEach(i => URL.revokeObjectURL(i.url));
    Object.keys(trash).forEach(k => delete trash[k]);
    undoStack.length = 0; redoStack.length = 0;
    slideCursors.clear();
    state.images = {};
    for (const i of imgs) state.images[i.id] = { url: URL.createObjectURL(i.blob), blob: i.blob };
    state.tiers = rec.tiers.map(t => ({
        id: t.id,
        name: t.name,
        color: t.color,
        items: t.items || [],
        collapsed: !!t.collapsed,
        desc: normalizeTierDesc(t),
    }));
    state.pool = rec.pool || [];
    state.props = rec.props || {};
    state.savedValues = cleanSavedValues(rec.savedValues);
    state.crops = cleanCrops(rec.crops);
    state.slides = rec.slides || {};
    state.desc = rec.desc || '';
    state.exportedAt = rec.exportedAt || 0;
    state.updatedAt = rec.updatedAt || 0;
    state.fit = rec.fit === 'contain' ? 'contain' : 'cover';
    state.ratio = ['1:1', '3:4', '16:9'].includes(rec.ratio) ? rec.ratio : '1:1';
    state.size = [68, 88, 112, 140].includes(Number(rec.size)) ? Number(rec.size) : 88;
    // Default baru: aktifkan "Tampilkan jika diisi" secara bawaan, kecuali user memang mematikannya setelah upgrade v2
    state.showLabels = rec.showLabelsV2 ? !!rec.showLabels : true;
    state.slideSpeed = [5000, 8500, 14000].includes(Number(rec.slideSpeed)) ? Number(rec.slideSpeed) : 8500;
    restartSlideshowTimer();
    dirty = false;
    setRichDescContent(state.desc);
    document.getElementById('search').value = '';
    searchQ = '';
    filterEmptyProps = false;
    btnFilterEmpty.classList.remove('active');
    const known = x => x in state.images;
    state.pool = state.pool.filter(known);
    state.tiers.forEach(t => { t.items = t.items.filter(known); });
    Object.keys(state.slides).forEach(pid => {
        if (!known(pid)) { delete state.slides[pid]; return; }
        state.slides[pid] = (state.slides[pid] || []).filter(known);
        if (!state.slides[pid].length) delete state.slides[pid];
    });
    const used = new Set(idsIn(state));
    Object.keys(state.images).forEach(x => { if (!used.has(x)) state.pool.push(x); });
    currentId = id;
    await run('meta', 'readwrite', s => s.put(id, 'current'));
    renderListSelect();
    updateUndoButtons();
    applyFit();
    render();
    renderBackupInfo();
}
async function switchList(id) {
    if (!db || id === currentId) return;
    await saveNow();
    statusEl.textContent = 'Memuat…';
    await loadList(id);
    statusEl.textContent = 'Tersimpan';
    showUsage();
}
async function newList(name) {
    await saveNow();
    await loadList(await createList(name));
}
async function deleteCurrentList() {
    clearTimeout(saveTimer);
    const gone = currentId;
    const keys = await run('images', 'readonly', s => s.index('listId').getAllKeys(gone));
    await new Promise((resolve, reject) => {
        const t = db.transaction(['images', 'lists'], 'readwrite');
        keys.forEach(k => t.objectStore('images').delete(k));
        t.objectStore('lists').delete(gone);
        t.oncomplete = resolve;
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
    });
    lists = lists.filter(l => l.id !== gone);
    await loadList(lists[0].id);
}
// ---------- Panel Deskripsi Tierlist (Rich Text: Bold, H1, H2, List + Bisa Diperluas Seperti Inventaris) ----------
const descPanel = document.getElementById('descPanel');
const descEl = document.getElementById('listDesc');
const descGrip = document.getElementById('descGrip');
let descH = 130;
try { descH = parseInt(localStorage.getItem('tierlist-desc-h'), 10) || 130; } catch (e) { /* tidak masalah */ }

function applyDescH(h) {
    descH = Math.min(Math.max(h, 64), Math.round(innerHeight * 0.72));
    descPanel.style.setProperty('--desc-h', descH + 'px');
}
function setDescOpen(open) {
    descPanel.classList.toggle('closed', !open);
    try { localStorage.setItem('tierlist-desc-open', open ? 'open' : 'closed'); } catch (e) { /* tidak masalah */ }
}
applyDescH(descH);
try {
    setDescOpen(localStorage.getItem('tierlist-desc-open') !== 'closed');
    state.showHoverSize = localStorage.getItem('tierlist-hover-size') === '1';
} catch (e) { /* tidak masalah */ }

document.getElementById('descToggle').addEventListener('click', () => {
    setDescOpen(descPanel.classList.contains('closed'));
});

descGrip.addEventListener('pointerdown', e => {
    e.preventDefault();
    descPanel.classList.add('resizing');
    document.body.classList.add('resizing-dock');
    const bodyEl = document.getElementById('descBody');
    const startY = e.clientY;
    const startH = bodyEl.offsetHeight || descH;
    const move = ev => {
        const h = startH + (ev.clientY - startY);
        if (h < 42) {
            if (!descPanel.classList.contains('closed')) setDescOpen(false);
        } else {
            if (descPanel.classList.contains('closed')) setDescOpen(true);
            applyDescH(h);
        }
    };
    const up = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        document.removeEventListener('pointercancel', up);
        descPanel.classList.remove('resizing');
        document.body.classList.remove('resizing-dock');
        try { localStorage.setItem('tierlist-desc-h', String(descH)); } catch (err) { /* tidak masalah */ }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
});

// Sanitizer HTML aman untuk deskripsi rich-text (hanya tag format teks, tanpa atribut berbahaya/script)
const ALLOWED_DESC_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'H1', 'H2', 'H3', 'UL', 'OL', 'LI', 'P', 'BR', 'HR', 'DIV', 'SPAN', 'CODE', 'BLOCKQUOTE']);
function sanitizeDescHTML(raw) {
    const str = String(raw || '').slice(0, 12000);
    if (!str.trim()) return '';
    // Jika masih teks biasa (belum ada tag HTML), ubah baris baru jadi <br> dengan aman
    if (!/<[a-z][\s\S]*>/i.test(str)) {
        const d = document.createElement('div');
        d.textContent = str;
        return d.innerHTML.replace(/\n/g, '<br>');
    }
    const doc = new DOMParser().parseFromString(str, 'text/html');
    function cleanNode(node) {
        if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent);
        if (node.nodeType !== Node.ELEMENT_NODE) return document.createDocumentFragment();
        const tag = node.tagName.toUpperCase();
        if (tag === 'SCRIPT' || tag === 'STYLE') return document.createDocumentFragment();
        const target = ALLOWED_DESC_TAGS.has(tag) ? document.createElement(tag) : document.createDocumentFragment();
        node.childNodes.forEach(ch => target.appendChild(cleanNode(ch)));
        return target;
    }
    const out = document.createElement('div');
    doc.body.childNodes.forEach(ch => out.appendChild(cleanNode(ch)));
    return out.innerHTML;
}

function setRichDescContent(raw) {
    const clean = sanitizeDescHTML(raw);
    descEl.innerHTML = clean;
    if (!descEl.innerText.trim() && !descEl.querySelector('hr')) descEl.innerHTML = '';
}

descEl.addEventListener('input', () => {
    if (viewOnly) return;
    if (!descEl.innerText.trim() && !descEl.querySelector('hr')) {
        state.desc = '';
    } else {
        state.desc = sanitizeDescHTML(descEl.innerHTML);
    }
    saveSoon();
});

document.getElementById('descToolbar').querySelectorAll('button[data-cmd]').forEach(btn => {
    btn.addEventListener('mousedown', e => {
        e.preventDefault(); // jaga seleksi teks di dalam #listDesc
        if (viewOnly) return;
        descEl.focus();
        const cmd = btn.dataset.cmd;
        const val = btn.dataset.val || null;
        document.execCommand(cmd, false, val);
        state.desc = sanitizeDescHTML(descEl.innerHTML);
        saveSoon();
    });
});
document.getElementById('listSelect').addEventListener('change', e => switchList(e.target.value));
document.getElementById('btnNewList').addEventListener('click', async () => {
    if (!db) return dbNotReady();
    const name = await askText('Tierlist baru', 'Beri nama untuk tierlist ini.', 'Tierlist ' + (lists.length + 1));
    if (name) await newList(name.slice(0, 60));
});
document.getElementById('btnRenameList').addEventListener('click', async () => {
    const cur = lists.find(l => l.id === currentId);
    if (!db) return dbNotReady();
    const name = await askText('Ganti nama tierlist', '', cur.name);
    if (!name) return;
    cur.name = name.slice(0, 60);
    renderListSelect();
    saveNow();
});
document.getElementById('btnDeleteList').addEventListener('click', async () => {
    if (!db) return dbNotReady();
    if (lists.length < 2) { tell('Tidak bisa dihapus', 'Minimal harus ada satu tierlist.'); return; }
    if (await askConfirm('Hapus tierlist?', `"${curName()}" beserta SEMUA gambarnya akan dihapus permanen dan tidak bisa di-undo. Sebaiknya Export dulu.`, 'Hapus', true)) await deleteCurrentList();
});

// ---------- Mode Lihat Saja (View-Only Showcase) ----------
async function loadViewOnlyFromData(rawData) {
    const parsed = await parseAndCleanTierlistJSON(rawData);
    viewOnly = true;
    viewOnlyName = parsed.name;
    slideCursors.clear();

    Object.values(state.images).forEach(i => URL.revokeObjectURL(i.url));
    state.images = {};
    parsed.blobs.forEach((blob, id) => {
        state.images[id] = { url: URL.createObjectURL(blob), blob };
    });
    state.tiers = parsed.tiers;
    state.pool = parsed.pool;
    state.props = parsed.props;
    state.savedValues = parsed.savedValues || [];
    state.crops = parsed.crops;
    state.slides = parsed.slides;
    state.desc = parsed.desc;
    state.fit = parsed.fit;
    state.ratio = parsed.ratio;
    state.size = parsed.size;
    state.showLabels = parsed.showLabels;
    state.slideSpeed = parsed.slideSpeed;
    restartSlideshowTimer();

    setRichDescContent(state.desc);
    if (!state.pool.length) setDock(false);
    applyFit();
    updateUndoButtons();
    render();
    renderBackupInfo();
    statusEl.textContent = 'Mode Lihat Saja';
}

// ---------- Mulai ----------
async function init() {
    const params = new URLSearchParams(location.search);
    const viewParam = params.get('view');

    try {
        db = await Promise.race([openDB(), new Promise((_, no) => setTimeout(() => no(new Error('database tidak merespons dalam 8 detik (apakah tab lama masih terbuka?)')), 8000))]);
        lists = (await run('lists', 'readonly', s => s.getAll())).map(l => ({ id: l.id, name: l.name }));
        if (!lists.length) await createList('Tierlist 1');
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    } catch (err) {
        console.error(err);
        db = null;
        lists = [{ id: 'tmp', name: 'Tidak tersimpan' }];
        currentId = 'tmp';
        renderListSelect();
        initProblem = (err && err.message) || String(err);
        statusEl.textContent = 'Penyimpanan tidak tersedia: ' + initProblem;
    }

    wireZone(document.getElementById('pool'), 'pool');
    wireDockFullHitbox();

    if (viewParam) {
        try {
            statusEl.textContent = 'Memuat tierlist…';
            const res = await fetch(viewParam);
            if (!res.ok) throw new Error(`Gagal memuat file tierlist (${res.status})`);
            const rawData = await res.json();
            await loadViewOnlyFromData(rawData);
            return;
        } catch (err) {
            console.error(err);
            tell('Gagal membuka tierlist', err.message);
            history.replaceState(null, '', 'app.html');
        }
    }

    if (db) {
        const saved = await run('meta', 'readonly', s => s.get('current'));
        await loadList(lists.some(l => l.id === saved) ? saved : lists[0].id);
        statusEl.textContent = 'Tersimpan otomatis';
    }
    applyFit();
    render();
    showUsage();
}

renderListSelect();
render();
init();
