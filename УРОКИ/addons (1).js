/* ============================================================================
   addons.js — Розширені модулі для Візуальної Дошки Уроків (v6.2)
   Включає:
   1. Приховування панелі інструментів та фільтрів під кнопку "👁️"
   2. Окреме налаштування розміру "Панелі/папок" та "Ігор" + Анти-зум для 2-х екранів
      (розумний Ctrl + колесо / Ctrl + / − зумить папки на сторінці папок і ігри в уроках)
   3. Захист сітки папок (3-4 колонки) і рядків уроків від злипання при зумі браузера
   4. Кнопка швидкого перенесення картки в наступний урок (⏭️) — для ВСІХ типів карток
   5. Масове додавання будь-якого матеріалу іншим учням галочками (📤 або правий клік)
      у кінець останнього уроку з підсвіткою тих, у кого гра вже була
   6. Повноцінний міні-календар на місяць у кожному уроці + інтерактивний календар
   7. Окремі текстові завдання (📝 Текст) + рідер та вікно для 2-го монітора
   8. Вільне перетягування (Pan & Zoom) збільшеної картинки у всі боки
   9. Візуальний каталог-пікер ігор із папок/тем (📚 З бази) без виходу з уроку
   10. Перевірка "Чи давала гру?", історія призначень (👥) та "🖼️ Мапа картинок"
   11. Кошик і скасування видалення (Ctrl+Z + кнопка 🗑️, пам’ять 24 год у IndexedDB)
   ============================================================================ */

(function () {
    if (!window.VLB) {
        console.warn('VLB bridge not found. Make sure window.VLB is added at the very end of index.html');
        return;
    }

    const VLB = window.VLB;
    const BS = String.fromCharCode(92);
    let topicMapModeActive = false;
    let isRenderingMap = false;

    const LS_COMPACT_HEADER_KEY = 'vlb_compact_eye_v3';
    const LS_CAL_AUTOSAVE_KEY = 'vlb_calendar_autosave_v1';
    const LS_UI_SCALE_KEY = 'vlb_ui_scale_v1';
    const LS_GAMES_HEIGHT_KEY = 'vlb_games_height_v1';
    const LS_ANTIZOOM_ENABLED_KEY = 'vlb_antizoom_enabled_v1';
    const LS_ANTIZOOM_BASE_DPR_PREFIX = 'vlb_antizoom_basedpr_';

    // За замовчуванням панель інструментів схована під око (true)
    let isHeaderCompact = true;
    try {
        const savedCompact = window.localStorage.getItem(LS_COMPACT_HEADER_KEY);
        if (savedCompact !== null) {
            isHeaderCompact = savedCompact === '1';
        }
    } catch (e) {}

    let calendarAutoSave = true;
    try {
        const savedAuto = window.localStorage.getItem(LS_CAL_AUTOSAVE_KEY);
        if (savedAuto !== null) calendarAutoSave = savedAuto === '1';
    } catch (e) {}

    // Окремі масштаби: панель/папки (55%–175%) та висота ігор (60–240px)
    let uiScale = 1;
    try {
        const savedUi = parseFloat(window.localStorage.getItem(LS_UI_SCALE_KEY));
        if (!isNaN(savedUi) && savedUi >= 0.55 && savedUi <= 1.75) uiScale = savedUi;
    } catch (e) {}

    let gamesThumbHeight = (VLB.getState() && VLB.getState().thumbHeight) ? VLB.getState().thumbHeight : 96;
    try {
        const savedGh = parseInt(window.localStorage.getItem(LS_GAMES_HEIGHT_KEY), 10);
        if (!isNaN(savedGh) && savedGh >= 60 && savedGh <= 240) gamesThumbHeight = savedGh;
    } catch (e) {}

    // Анти-зум (захист від зміни масштабу в грі на 2-му екрані того ж домену)
    let antiZoomEnabled = true;
    try {
        const savedAz = window.localStorage.getItem(LS_ANTIZOOM_ENABLED_KEY);
        if (savedAz !== null) antiZoomEnabled = savedAz === '1';
    } catch (e) {}

    function getScreenKey() {
        return (window.screen ? (window.screen.width + 'x' + window.screen.height) : 'default');
    }

    let lastScreenKey = getScreenKey();
    let baseDpr = window.devicePixelRatio || 1;
    let currentAntiZoomComp = 1;
    let dprMediaQuery = null;

    function loadBaseDprForScreen(screenKey) {
        try {
            const saved = parseFloat(window.localStorage.getItem(LS_ANTIZOOM_BASE_DPR_PREFIX + screenKey));
            if (!isNaN(saved) && saved > 0.25 && saved < 6) {
                return saved;
            }
        } catch (e) {}
        const current = window.devicePixelRatio || 1;
        try {
            window.localStorage.setItem(LS_ANTIZOOM_BASE_DPR_PREFIX + screenKey, String(current));
        } catch (e) {}
        return current;
    }

    baseDpr = loadBaseDprForScreen(lastScreenKey);

    let activeModalMode = 'standard'; // 'standard' | 'text' | 'catalog'
    let currentEditingTextCardId = null;
    let selectedTextCardTheme = 'amber';
    let catalogSelectedBoardId = null;
    let catalogSearchQuery = '';
    let catalogTypeFilter = 'all';

    // Стан модалки масового призначення учням
    let bulkAssignContext = {
        lessonId: null,
        cardId: null,
        sourceBoardId: null,
        selectedIds: {},
        alreadyAssignedMap: {},
        searchQuery: ''
    };

    /* ------------------------------------------------------------------------
       0. ДОДАТКОВІ СТИЛІ
       ------------------------------------------------------------------------ */
    function injectCustomStyles() {
        if (document.getElementById('vlbAddonsStyles')) return;
        const st = document.createElement('style');
        st.id = 'vlbAddonsStyles';
        st.textContent = [
            '/* Ховаємо дубльований рядок вкладок піддошок/учнів у верхній панелі */',
            '#boardTabsBar { display: none !important; }',
            '#breadcrumbBar + div.w-px { display: none !important; }',
            '',
            '/* Назавжди ховаємо текстове нагадування у стрічці фільтрів */',
            '#infoBanner span.hidden { display: none !important; }',
            '',
            '/* Коли око закрите — ховаємо праву панель інструментів, кнопки дошки та фільтр рамок */',
            'header.vlb-header-compact #vlbRightToolbar,',
            'header.vlb-header-compact #infoBanner,',
            'header.vlb-header-compact #vlbBoardManageGroup {',
            '    display: none !important;',
            '}',
            '',
            '/* Окреме масштабування панелей та папок (НЕ впливає на розмір карток ігор) */',
            'header, footer, #lessonsContainer section > div:first-child {',
            '    zoom: var(--vlb-ui-scale, 1);',
            '}',
            '#subboardsSection {',
            '    zoom: var(--vlb-ui-scale, 1);',
            '    width: auto !important;',
            '    max-width: calc(1800px / var(--vlb-ui-scale, 1)) !important;',
            '}',
            '',
            '/* ФІКС РОЗТАШУВАННЯ ПАПОК: завжди акуратна багатоколонкова сітка навіть при сильному зумі Chrome */',
            '#subboardsGrid {',
            '    display: grid !important;',
            '    grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)) !important;',
            '    gap: 14px !important;',
            '}',
            '',
            '/* ФІКС РЯДКІВ УРОКІВ: не злипаються у мобільний режим на ПК при активному Анти-зумі */',
            'html.vlb-desktop-layout #lessonsContainer section[data-lesson-id] {',
            '    flex-direction: row !important;',
            '    align-items: stretch !important;',
            '}',
            'html.vlb-desktop-layout #lessonsContainer section[data-lesson-id] > div:first-child {',
            '    width: 12rem !important;',
            '    border-bottom-width: 0 !important;',
            '    border-right-width: 1px !important;',
            '    padding-bottom: 0 !important;',
            '    padding-right: 0.75rem !important;',
            '}',
            'html.vlb-desktop-layout header .sm\\:inline {',
            '    display: inline !important;',
            '}',
            '',
            '/* ФІКС БАГУ: панель кнопок на картці ніколи не обрізається на вузьких картках (ПК, PDF, квадратні ігри) */',
            '.card-thumb-box .vlb-card-actionbar {',
            '    max-width: calc(100% - 6px) !important;',
            '    flex-wrap: wrap !important;',
            '    justify-content: flex-end !important;',
            '    gap: 2px !important;',
            '    padding: 2px !important;',
            '}',
            '.card-thumb-box .vlb-card-actionbar > button {',
            '    width: 21px !important;',
            '    height: 21px !important;',
            '    font-size: 11px !important;',
            '    line-height: 1 !important;',
            '    flex-shrink: 0 !important;',
            '}',
            '',
            '/* Рамка для текстових завдань (Насичена бурштиново-золота) */',
            '.frame-text {',
            '    border: 3.5px solid #f59e0b !important;',
            '    box-shadow: 0 4px 12px rgba(245, 158, 11, 0.38), inset 0 0 0 1.5px #090d16 !important;',
            '}',
            '.frame-text:hover {',
            '    border-color: #fbbf24 !important;',
            '    box-shadow: 0 6px 16px rgba(245, 158, 11, 0.62), inset 0 0 0 1.5px #090d16 !important;',
            '}',
            '',
            '/* Повноцінний міні-календар на місяць у рядку уроку */',
            '.vlb-mini-month-cal {',
            '    width: 100%;',
            '    max-width: 184px;',
            '    background: #090d16;',
            '    border: 1px solid #1f2937;',
            '    border-radius: 10px;',
            '    padding: 5px 5px 6px;',
            '    transition: border-color 0.15s ease, box-shadow 0.15s ease;',
            '    user-select: none;',
            '}',
            '.vlb-mini-month-cal:hover {',
            '    border-color: #6366f1;',
            '    box-shadow: 0 0 0 1px rgba(99, 102, 241, 0.45);',
            '}',
            '.vlb-mmc-header {',
            '    display: flex;',
            '    align-items: center;',
            '    justify-content: space-between;',
            '    gap: 4px;',
            '    padding: 0 2px 3px;',
            '    margin-bottom: 3px;',
            '    border-bottom: 1px solid #1f2937;',
            '}',
            '.vlb-mmc-month {',
            '    font-size: 9.5px;',
            '    font-weight: 800;',
            '    color: #e0e7ff;',
            '    letter-spacing: 0.02em;',
            '    white-space: nowrap;',
            '    overflow: hidden;',
            '    text-overflow: ellipsis;',
            '}',
            '.vlb-mmc-nodate {',
            '    font-size: 8.5px;',
            '    font-weight: 600;',
            '    color: #9ca3af;',
            '    white-space: nowrap;',
            '}',
            '.vlb-mmc-grid {',
            '    display: grid;',
            '    grid-template-columns: repeat(7, 1fr);',
            '    gap: 2px;',
            '}',
            '.vlb-mmc-wd {',
            '    text-align: center;',
            '    font-size: 8px;',
            '    font-weight: 700;',
            '    color: #6b7280;',
            '    line-height: 1.2;',
            '    padding-bottom: 1px;',
            '}',
            '.vlb-mmc-wd.wknd {',
            '    color: rgba(251, 113, 133, 0.78);',
            '}',
            '.vlb-mmc-day {',
            '    height: 16px;',
            '    border-radius: 4px;',
            '    font-size: 9px;',
            '    font-weight: 700;',
            '    line-height: 1;',
            '    display: flex;',
            '    align-items: center;',
            '    justify-content: center;',
            '    background: #111827;',
            '    color: #cbd5e1;',
            '    border: 1px solid rgba(31, 41, 55, 0.85);',
            '}',
            '.vlb-mmc-day.is-today {',
            '    background: rgba(6, 78, 59, 0.65);',
            '    color: #6ee7b7;',
            '    border-color: rgba(16, 185, 129, 0.65);',
            '}',
            '.vlb-mmc-day.is-selected {',
            '    background: #4f46e5;',
            '    color: #ffffff;',
            '    border-color: #a5b4fc;',
            '    box-shadow: 0 0 6px rgba(99, 102, 241, 0.65);',
            '    font-weight: 900;',
            '}',
            '',
            '/* Курсори для вільного перетягування картинки в зумі */',
            '#lbViewport {',
            '    overflow: hidden !important;',
            '    position: relative !important;',
            '    user-select: none !important;',
            '    touch-action: none !important;',
            '}',
            '#lbMainImage {',
            '    transition: none !important;',
            '    transform-origin: center center !important;',
            '    will-change: transform;',
            '}',
            '#lbMainImage.lb-can-pan { cursor: grab !important; }',
            '#lbMainImage.lb-is-panning { cursor: grabbing !important; }'
        ].join('\n');
        document.head.appendChild(st);
    }

    /* ------------------------------------------------------------------------
       1. ОКРЕМИЙ РОЗМІР ПАНЕЛІ/ПАПОК ТА ІГОР + АНТИ-ЗУМ ДЛЯ 2-Х ЕКРАНІВ
       ------------------------------------------------------------------------ */
    function applyCustomGamesHeight(val) {
        const clamped = Math.max(60, Math.min(240, parseInt(val, 10) || 96));
        gamesThumbHeight = clamped;
        document.documentElement.style.setProperty('--thumb-h', clamped + 'px');

        const coreSlider = document.getElementById('thumbSizeSlider');
        const coreLabel = document.getElementById('thumbSizeValue');
        if (coreSlider) {
            coreSlider.max = '240';
            coreSlider.value = String(clamped);
        }
        if (coreLabel) coreLabel.textContent = clamped + 'px';

        const popSlider = document.getElementById('vlbGamesSizeSlider');
        const popLabel = document.getElementById('vlbGamesSizeLabel');
        if (popSlider) popSlider.value = String(clamped);
        if (popLabel) popLabel.textContent = clamped + 'px';

        const st = VLB.getState();
        if (st) st.thumbHeight = clamped;
        try {
            window.localStorage.setItem(LS_GAMES_HEIGHT_KEY, String(clamped));
        } catch (e) {}
    }

    function applyCustomUiScale(val) {
        const clamped = Math.max(0.55, Math.min(1.75, Math.round(val * 20) / 20));
        uiScale = clamped;
        document.documentElement.style.setProperty('--vlb-ui-scale', String(clamped));

        const popSlider = document.getElementById('vlbUiScaleSlider');
        const popLabel = document.getElementById('vlbUiScaleLabel');
        if (popSlider) popSlider.value = String(Math.round(clamped * 100));
        if (popLabel) popLabel.textContent = Math.round(clamped * 100) + '%';

        try {
            window.localStorage.setItem(LS_UI_SCALE_KEY, String(clamped));
        } catch (e) {}
    }

    function shouldZoomFoldersOnPage(eventTarget) {
        if (topicMapModeActive) return false;

        // Якщо курсор прямо над блоком папок або верхньою панеллю — масштабуємо папки/панель
        if (eventTarget && typeof eventTarget.closest === 'function') {
            if (eventTarget.closest('#subboardsSection') || eventTarget.closest('header')) {
                return true;
            }
            if (eventTarget.closest('#lessonsContainer')) {
                const hasLessonsHere = document.querySelectorAll('#lessonsContainer section[data-lesson-id]').length > 0;
                if (hasLessonsHere) return false;
            }
        }

        // Якщо на екрані немає рядків уроків (Головна, Учні, Теми) — масштабуємо папки
        const subSec = document.getElementById('subboardsSection');
        const subVisible = subSec && !subSec.classList.contains('hidden');
        const hasVisibleLessons = document.querySelectorAll('#lessonsContainer section[data-lesson-id]').length > 0;
        return subVisible && !hasVisibleLessons;
    }

    function applyAntiZoomCompensation() {
        const curScreenKey = getScreenKey();
        if (curScreenKey !== lastScreenKey) {
            lastScreenKey = curScreenKey;
            baseDpr = loadBaseDprForScreen(curScreenKey);
        }

        const currentDpr = window.devicePixelRatio || 1;
        const browserZoomPct = Math.round((currentDpr / baseDpr) * 100);

        if (antiZoomEnabled && baseDpr > 0) {
            const comp = baseDpr / currentDpr;
            currentAntiZoomComp = Math.max(0.25, Math.min(4, comp));
            if (Math.abs(currentAntiZoomComp - 1) > 0.015) {
                document.documentElement.style.zoom = currentAntiZoomComp.toFixed(4);
            } else {
                document.documentElement.style.zoom = '';
                currentAntiZoomComp = 1;
            }
        } else {
            document.documentElement.style.zoom = '';
            currentAntiZoomComp = 1;
        }

        // Захист десктопного макета: навіть якщо Chrome сильно наближений, реальна ширина ПК >= 640px
        const effectiveWidth = window.innerWidth / (currentAntiZoomComp || 1);
        document.documentElement.classList.toggle('vlb-desktop-layout', effectiveWidth >= 640);

        const statusEl = document.getElementById('vlbAntiZoomStatus');
        if (statusEl) {
            if (!antiZoomEnabled) {
                statusEl.textContent = 'Вимкнено (масштаб браузера: ' + browserZoomPct + '%)';
                statusEl.className = 'text-[11px] text-gray-400';
            } else if (Math.abs(browserZoomPct - 100) <= 2) {
                statusEl.textContent = 'Активний • Масштаб браузера: 100% ✓';
                statusEl.className = 'text-[11px] text-emerald-300';
            } else {
                statusEl.textContent = 'Активний • Браузер ' + browserZoomPct + '% → дошка вирівняна на 100% ✓';
                statusEl.className = 'text-[11px] text-amber-300 font-semibold';
            }
        }
    }

    function watchDprChanges() {
        if (dprMediaQuery && dprMediaQuery._vlbListener) {
            try {
                if (dprMediaQuery.removeEventListener) {
                    dprMediaQuery.removeEventListener('change', dprMediaQuery._vlbListener);
                } else if (dprMediaQuery.removeListener) {
                    dprMediaQuery.removeListener(dprMediaQuery._vlbListener);
                }
            } catch (e) {}
        }
        if (typeof window.matchMedia !== 'function') return;
        const dpr = window.devicePixelRatio || 1;
        dprMediaQuery = window.matchMedia('(resolution: ' + dpr + 'dppx)');
        const onChange = function () {
            applyAntiZoomCompensation();
            watchDprChanges();
        };
        dprMediaQuery._vlbListener = onChange;
        if (dprMediaQuery.addEventListener) {
            dprMediaQuery.addEventListener('change', onChange);
        } else if (dprMediaQuery.addListener) {
            dprMediaQuery.addListener(onChange);
        }
    }

    function setupAntiZoomAndShortcuts() {
        applyAntiZoomCompensation();
        applyCustomUiScale(uiScale);
        applyCustomGamesHeight(gamesThumbHeight);
        watchDprChanges();

        window.addEventListener('resize', applyAntiZoomCompensation);
        window.addEventListener('focus', applyAntiZoomCompensation);
        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'visible') applyAntiZoomCompensation();
        });

        const coreSlider = document.getElementById('thumbSizeSlider');
        if (coreSlider && !coreSlider.dataset.vlbBound) {
            coreSlider.dataset.vlbBound = '1';
            coreSlider.max = '240';
            coreSlider.addEventListener('input', function (e) {
                applyCustomGamesHeight(e.target.value);
            });
        }

        // Ctrl + / Ctrl - / Ctrl 0: на сторінці папок зумить папки/панель, в уроках — ігри
        window.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                const bulkM = document.getElementById('vlbBulkAssignModal');
                if (bulkM) bulkM.classList.add('hidden');
                const histM = document.getElementById('gameUsageHistoryModal');
                if (histM) histM.classList.add('hidden');
                const txtM = document.getElementById('vlbTextReaderModal');
                if (txtM) txtM.classList.add('hidden');
                return;
            }

            if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
            const lbModal = document.getElementById('lightboxModal');
            if (lbModal && !lbModal.classList.contains('hidden')) return;

            const isPlus = e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd';
            const isMinus = e.key === '-' || e.key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract';
            const isZero = e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0';

            if (!isPlus && !isMinus && !isZero) return;

            e.preventDefault();
            e.stopPropagation();

            if (e.shiftKey || shouldZoomFoldersOnPage(null)) {
                if (isPlus) applyCustomUiScale(uiScale + 0.05);
                else if (isMinus) applyCustomUiScale(uiScale - 0.05);
                else applyCustomUiScale(1);
                VLB.showToast('Папки і панель: ' + Math.round(uiScale * 100) + '%', 'info');
            } else {
                if (isPlus) applyCustomGamesHeight(gamesThumbHeight + 12);
                else if (isMinus) applyCustomGamesHeight(gamesThumbHeight - 12);
                else applyCustomGamesHeight(96);
                VLB.showToast('Розмір ігор: ' + gamesThumbHeight + 'px (панель і 2-й екран без змін)', 'info');
            }
        }, true);

        // Ctrl + коліщатко миші: над папками зумить папки, над уроками — ігри
        window.addEventListener('wheel', function (e) {
            if (!(e.ctrlKey || e.metaKey)) return;
            const lbModal = document.getElementById('lightboxModal');
            if (lbModal && !lbModal.classList.contains('hidden')) return;

            e.preventDefault();
            if (e.shiftKey || shouldZoomFoldersOnPage(e.target)) {
                const uiDelta = e.deltaY < 0 ? 0.05 : -0.05;
                applyCustomUiScale(uiScale + uiDelta);
            } else {
                const delta = e.deltaY < 0 ? 10 : -10;
                applyCustomGamesHeight(gamesThumbHeight + delta);
            }
        }, { passive: false, capture: true });
    }

    function ensureSizePopoverExists() {
        if (document.getElementById('vlbSizePopover')) return;

        const pop = document.createElement('div');
        pop.id = 'vlbSizePopover';
        pop.className = 'fixed top-14 right-3 z-50 hidden w-80 max-w-[94vw] bg-[#111827] border-2 border-indigo-500/50 rounded-2xl shadow-2xl p-4 space-y-3.5 text-xs text-gray-200';
        pop.innerHTML =
            '<div class="flex items-center justify-between border-b border-gray-800 pb-2">' +
                '<span class="font-extrabold text-sm text-white flex items-center gap-1.5">🎛️ Налаштування розмірів</span>' +
                '<button type="button" id="vlbSizePopCloseBtn" class="text-gray-400 hover:text-white px-2 py-0.5 rounded-lg hover:bg-gray-800 cursor-pointer">✕</button>' +
            '</div>' +

            '<div class="space-y-1.5 bg-gray-900/70 border border-gray-800 rounded-xl p-3">' +
                '<div class="flex items-center justify-between">' +
                    '<span class="font-bold text-indigo-300">📁 Папки учнів і панель</span>' +
                    '<span id="vlbUiScaleLabel" class="font-mono font-bold text-white bg-gray-950 px-2 py-0.5 rounded border border-gray-700">' + Math.round(uiScale * 100) + '%</span>' +
                '</div>' +
                '<div class="flex items-center gap-2">' +
                    '<button type="button" id="vlbUiMinusBtn" class="w-7 h-7 rounded-lg bg-gray-800 hover:bg-indigo-600 text-white font-bold cursor-pointer">−</button>' +
                    '<input id="vlbUiScaleSlider" type="range" min="55" max="175" step="5" value="' + Math.round(uiScale * 100) + '" class="flex-1 accent-indigo-500 cursor-pointer h-1.5 bg-gray-700 rounded-lg">' +
                    '<button type="button" id="vlbUiPlusBtn" class="w-7 h-7 rounded-lg bg-gray-800 hover:bg-indigo-600 text-white font-bold cursor-pointer">+</button>' +
                    '<button type="button" id="vlbUiResetBtn" title="Скинути на 100%" class="px-2 h-7 rounded-lg bg-gray-800 hover:bg-gray-700 text-[10px] text-gray-300 cursor-pointer">100%</button>' +
                '</div>' +
            '</div>' +

            '<div class="space-y-1.5 bg-gray-900/70 border border-gray-800 rounded-xl p-3">' +
                '<div class="flex items-center justify-between">' +
                    '<span class="font-bold text-emerald-300">🎮 Ігри (картки уроків)</span>' +
                    '<span id="vlbGamesSizeLabel" class="font-mono font-bold text-white bg-gray-950 px-2 py-0.5 rounded border border-gray-700">' + gamesThumbHeight + 'px</span>' +
                '</div>' +
                '<div class="flex items-center gap-2">' +
                    '<button type="button" id="vlbGamesMinusBtn" class="w-7 h-7 rounded-lg bg-gray-800 hover:bg-emerald-600 text-white font-bold cursor-pointer">−</button>' +
                    '<input id="vlbGamesSizeSlider" type="range" min="60" max="240" step="4" value="' + gamesThumbHeight + '" class="flex-1 accent-emerald-500 cursor-pointer h-1.5 bg-gray-700 rounded-lg">' +
                    '<button type="button" id="vlbGamesPlusBtn" class="w-7 h-7 rounded-lg bg-gray-800 hover:bg-emerald-600 text-white font-bold cursor-pointer">+</button>' +
                    '<button type="button" id="vlbGamesResetBtn" title="Скинути на 96px" class="px-2 h-7 rounded-lg bg-gray-800 hover:bg-gray-700 text-[10px] text-gray-300 cursor-pointer">96px</button>' +
                '</div>' +
                '<div class="text-[10px] text-gray-400">💡 <b>Ctrl + колесо / + / −</b> зумить папки на сторінці папок і картки ігор всередині уроків.</div>' +
            '</div>' +

            '<div class="space-y-2 bg-gray-900/70 border border-amber-500/35 rounded-xl p-3">' +
                '<label class="flex items-start gap-2 cursor-pointer select-none">' +
                    '<input id="vlbAntiZoomChk" type="checkbox" ' + (antiZoomEnabled ? 'checked' : '') + ' class="accent-amber-500 w-4 h-4 mt-0.5 rounded cursor-pointer">' +
                    '<span><b class="text-amber-200">🔒 Анти-зум для 2-х екранів</b><span class="block text-[10px] text-gray-400 mt-0.5">Не дає масштабуванню гри на 2-му екрані змінювати масштаб цієї дошки.</span></span>' +
                '</label>' +
                '<div id="vlbAntiZoomStatus" class="text-[11px] text-emerald-300">Активний • 100% ✓</div>' +
                '<button type="button" id="vlbCalibrateDprBtn" class="w-full py-1.5 px-2.5 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-700 text-[11px] text-gray-200 font-semibold cursor-pointer transition">🎯 Зафіксувати поточний вигляд як 100%</button>' +
            '</div>';

        document.body.appendChild(pop);

        document.getElementById('vlbSizePopCloseBtn').addEventListener('click', function () {
            pop.classList.add('hidden');
        });

        document.getElementById('vlbUiScaleSlider').addEventListener('input', function (e) {
            applyCustomUiScale(parseInt(e.target.value, 10) / 100);
        });
        document.getElementById('vlbUiMinusBtn').addEventListener('click', function () { applyCustomUiScale(uiScale - 0.05); });
        document.getElementById('vlbUiPlusBtn').addEventListener('click', function () { applyCustomUiScale(uiScale + 0.05); });
        document.getElementById('vlbUiResetBtn').addEventListener('click', function () { applyCustomUiScale(1); });

        document.getElementById('vlbGamesSizeSlider').addEventListener('input', function (e) {
            applyCustomGamesHeight(parseInt(e.target.value, 10));
        });
        document.getElementById('vlbGamesMinusBtn').addEventListener('click', function () { applyCustomGamesHeight(gamesThumbHeight - 12); });
        document.getElementById('vlbGamesPlusBtn').addEventListener('click', function () { applyCustomGamesHeight(gamesThumbHeight + 12); });
        document.getElementById('vlbGamesResetBtn').addEventListener('click', function () { applyCustomGamesHeight(96); });

        document.getElementById('vlbAntiZoomChk').addEventListener('change', function (e) {
            antiZoomEnabled = !!e.target.checked;
            try {
                window.localStorage.setItem(LS_ANTIZOOM_ENABLED_KEY, antiZoomEnabled ? '1' : '0');
            } catch (err) {}
            applyAntiZoomCompensation();
        });

        document.getElementById('vlbCalibrateDprBtn').addEventListener('click', function () {
            lastScreenKey = getScreenKey();
            baseDpr = window.devicePixelRatio || 1;
            try {
                window.localStorage.setItem(LS_ANTIZOOM_BASE_DPR_PREFIX + lastScreenKey, String(baseDpr));
            } catch (err) {}
            applyAntiZoomCompensation();
            VLB.showToast('Поточний масштаб зафіксовано як базові 100% для цього екрана!', 'emerald');
        });

        document.addEventListener('click', function (e) {
            if (pop.classList.contains('hidden')) return;
            if (!pop.contains(e.target) && !e.target.closest('#vlbSizeToggleBtn')) {
                pop.classList.add('hidden');
            }
        });

        applyAntiZoomCompensation();
        applyCustomUiScale(uiScale);
        applyCustomGamesHeight(gamesThumbHeight);
    }

    /* ------------------------------------------------------------------------
       2. ПРИХОВУВАННЯ ІНСТРУМЕНТІВ ПІД "👁️" + КНОПКА "🎛️ Розмір" ПОРУЧ
       ------------------------------------------------------------------------ */
    function setupHeaderCompactToggle() {
        const header = document.querySelector('header');
        if (!header) return;

        const topFlexRow = header.firstElementChild;
        if (!topFlexRow) return;

        const searchInput = document.getElementById('searchInput');
        if (searchInput) {
            const rightBlock = searchInput.closest('div.ml-auto');
            if (rightBlock && !rightBlock.id) {
                rightBlock.id = 'vlbRightToolbar';
            }
        }

        const addBoardBtn = document.getElementById('addBoardBtn');
        if (addBoardBtn && addBoardBtn.parentElement && !addBoardBtn.parentElement.id) {
            addBoardBtn.parentElement.id = 'vlbBoardManageGroup';
        }

        let controlsWrap = document.getElementById('vlbAlwaysVisibleControls');
        if (!controlsWrap) {
            controlsWrap = document.createElement('div');
            controlsWrap.id = 'vlbAlwaysVisibleControls';
            controlsWrap.className = 'flex items-center gap-1.5';

            const sizeBtn = document.createElement('button');
            sizeBtn.type = 'button';
            sizeBtn.id = 'vlbSizeToggleBtn';
            sizeBtn.title = 'Окремий розмір папок/панелі та ігор + захист від зуму 2-го екрана';
            sizeBtn.className = 'flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-gray-900 hover:bg-indigo-600 text-gray-200 hover:text-white border border-gray-700 hover:border-indigo-400 text-xs font-bold transition cursor-pointer shadow-sm';
            sizeBtn.innerHTML = '<span>🎛️</span><span class="hidden sm:inline">Розмір</span>';
            sizeBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                ensureSizePopoverExists();
                const pop = document.getElementById('vlbSizePopover');
                if (pop) {
                    pop.classList.toggle('hidden');
                    if (!pop.classList.contains('hidden')) {
                        applyAntiZoomCompensation();
                    }
                }
            });

            const toggleBtn = document.createElement('button');
            toggleBtn.type = 'button';
            toggleBtn.id = 'vlbHeaderCompactBtn';
            toggleBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                isHeaderCompact = !isHeaderCompact;
                try {
                    window.localStorage.setItem(LS_COMPACT_HEADER_KEY, isHeaderCompact ? '1' : '0');
                } catch (err) {}
                applyHeaderCompactState();
            });

            controlsWrap.appendChild(sizeBtn);
            controlsWrap.appendChild(toggleBtn);
            topFlexRow.appendChild(controlsWrap);
        }
        ensureTrashHeaderButton();
        applyHeaderCompactState();
    }

    function applyHeaderCompactState() {
        const header = document.querySelector('header');
        const controlsWrap = document.getElementById('vlbAlwaysVisibleControls');
        const toggleBtn = document.getElementById('vlbHeaderCompactBtn');
        if (!header || !toggleBtn || !controlsWrap) return;

        if (isHeaderCompact) {
            header.classList.add('vlb-header-compact');
            controlsWrap.classList.add('ml-auto');
            toggleBtn.className = 'flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-900 hover:bg-indigo-600 text-gray-200 hover:text-white border border-gray-700 hover:border-indigo-400 text-xs font-bold transition cursor-pointer shadow-sm';
            toggleBtn.innerHTML = '<span>👁️</span>';
            toggleBtn.title = 'Показати приховані інструменти, пошук, хмару та фільтр рамок';
        } else {
            header.classList.remove('vlb-header-compact');
            controlsWrap.classList.remove('ml-auto');
            toggleBtn.className = 'flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600/30 hover:bg-rose-600/80 text-indigo-200 hover:text-white border border-indigo-500/60 text-xs font-bold transition cursor-pointer shadow-sm';
            toggleBtn.innerHTML = '<span>👁️</span><span>Сховати</span>';
            toggleBtn.title = 'Сховати панель інструментів та фільтр рамок під око';
        }
    }

    /* ------------------------------------------------------------------------
       3. ШВИДКЕ ПЕРЕНЕСЕННЯ ЗАВДАННЯ В НАСТУПНИЙ УРОК (У КІНЕЦЬ СПИСКУ)
       ------------------------------------------------------------------------ */
    function moveCardToNextLesson(lessonId, cardId) {
        const found = VLB.findLessonAndCard(lessonId, cardId);
        if (!found || !found.board || !found.lesson || !found.card) return;

        const board = found.board;
        if (!Array.isArray(board.lessons)) return;

        const curIdx = board.lessons.findIndex(function (l) { return l.id === lessonId; });
        if (curIdx === -1) return;

        let nextLesson = board.lessons[curIdx + 1];
        let createdNew = false;

        if (!nextLesson) {
            let maxNum = board.lessons.length;
            board.lessons.forEach(function (l) {
                const m = String(l.number || '').match(/(\d+)/);
                if (m) {
                    const n = parseInt(m[1], 10);
                    if (n > maxNum) maxNum = n;
                }
            });
            const nextNum = maxNum + 1;
            const today = new Date().toLocaleDateString('uk-UA');
            nextLesson = {
                id: 'l_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
                number: 'Урок ' + nextNum,
                title: today,
                date: '',
                cards: []
            };
            board.lessons.push(nextLesson);
            createdNew = true;
        }

        const targetLessonId = nextLesson.id;
        VLB.moveOrCopyCardBetweenLessons(lessonId, cardId, targetLessonId, null, false);

        if (createdNew) {
            VLB.showToast('Створено «' + nextLesson.number + '» і перенесено завдання в кінець!', 'emerald');
        } else {
            VLB.showToast('Перенесено в «' + nextLesson.number + '» (у кінець списку)!', 'emerald');
        }

        setTimeout(function () {
            const destRow = document.querySelector('#lessonsContainer section[data-lesson-id="' + targetLessonId + '"]');
            if (destRow) {
                destRow.style.transition = 'box-shadow 0.25s ease';
                destRow.style.boxShadow = '0 0 0 2px #10b981, 0 0 18px rgba(16, 185, 129, 0.35)';
                setTimeout(function () { destRow.style.boxShadow = ''; }, 1400);
            }
        }, 60);
    }

    /* ------------------------------------------------------------------------
       4. МАСОВЕ ДОДАВАННЯ МАТЕРІАЛУ ІНШИМ УЧНЯМ (ГАЛОЧКАМИ В КІНЕЦЬ ОСТАННЬОГО УРОКУ)
       ------------------------------------------------------------------------ */
    function getAllStudentBoardsOrdered() {
        const state = VLB.getState();
        if (!state || !Array.isArray(state.boards)) return [];

        const result = [];
        const visited = {};

        const studentsRoot = state.boards.find(function (b) {
            return b.id === 'b_root_students' || ((b.parentId === null || typeof b.parentId === 'undefined') && (b.name || '').toLowerCase().indexOf('учн') !== -1);
        });

        function walkStudents(parentId, groupTrail) {
            const children = VLB.getChildBoards(parentId);
            children.forEach(function (ch) {
                if (visited[ch.id]) return;
                visited[ch.id] = true;
                const subChildren = VLB.getChildBoards(ch.id);
                const hasLessons = Array.isArray(ch.lessons) && ch.lessons.length > 0;

                if (subChildren.length === 0 || hasLessons) {
                    result.push({
                        board: ch,
                        groupLabel: groupTrail.join(' › ')
                    });
                }

                if (subChildren.length > 0) {
                    walkStudents(ch.id, groupTrail.concat([ch.name]));
                }
            });
        }

        if (studentsRoot) {
            walkStudents(studentsRoot.id, []);
        } else {
            state.boards.forEach(function (b) {
                if (visited[b.id] || !isStudentBoard(b.id)) return;
                const subChildren = VLB.getChildBoards(b.id);
                const hasLessons = Array.isArray(b.lessons) && b.lessons.length > 0;
                if (subChildren.length === 0 || hasLessons) {
                    visited[b.id] = true;
                    result.push({ board: b, groupLabel: '' });
                }
            });
        }

        return result;
    }

    function ensureBulkAssignModalExists() {
        if (document.getElementById('vlbBulkAssignModal')) return;

        const modal = document.createElement('div');
        modal.id = 'vlbBulkAssignModal';
        modal.className = 'fixed inset-0 z-50 hidden modal-bg flex items-center justify-center p-3 sm:p-4';
        modal.innerHTML =
            '<div class="bg-[#111827] border-2 border-indigo-500/60 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">' +
                '<div class="px-5 py-3.5 bg-gray-900 border-b border-gray-800 flex items-center justify-between gap-2">' +
                    '<div class="flex items-center gap-2 min-w-0">' +
                        '<span class="px-2 py-0.5 rounded-lg bg-indigo-600 text-white text-xs font-extrabold">📤</span>' +
                        '<h3 class="font-bold text-sm sm:text-base text-white truncate">Масово додати матеріал учням</h3>' +
                    '</div>' +
                    '<button type="button" id="vlbBulkCloseTopBtn" class="text-gray-400 hover:text-white px-2 py-1 rounded-lg hover:bg-gray-800 cursor-pointer">✕</button>' +
                '</div>' +

                '<div class="px-5 pt-3.5 pb-2.5 bg-gray-900/60 border-b border-gray-800 space-y-2.5">' +
                    '<div id="vlbBulkCardPreview" class="flex items-center gap-3 bg-gray-950 border border-gray-800 rounded-xl p-2.5"></div>' +
                    '<div class="flex flex-wrap items-center justify-between gap-2">' +
                        '<input id="vlbBulkSearchInput" type="text" placeholder="🔍 Пошук учня за ім\'ям..." ' +
                            'class="flex-1 min-w-[170px] bg-gray-950 border border-gray-700 focus:border-indigo-500 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none">' +
                        '<div class="flex items-center gap-1.5 flex-wrap">' +
                            '<button type="button" id="vlbBulkSelectNewBtn" class="px-2.5 py-1.5 rounded-lg bg-emerald-950/80 hover:bg-emerald-700 border border-emerald-500/50 text-emerald-200 hover:text-white text-[11px] font-bold cursor-pointer transition">⚡ Обрати всіх нових</button>' +
                            '<button type="button" id="vlbBulkClearAllBtn" class="px-2.5 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-300 text-[11px] font-semibold cursor-pointer transition">Зняти всі</button>' +
                        '</div>' +
                    '</div>' +
                '</div>' +

                '<div id="vlbBulkStudentsList" class="p-4 overflow-y-auto space-y-2 flex-1 bg-[#0b101d]"></div>' +

                '<div class="px-5 py-3.5 bg-gray-900 border-t border-gray-800 flex flex-wrap items-center justify-between gap-2">' +
                    '<div id="vlbBulkFooterHint" class="text-[11px] text-gray-400">Матеріал додасться в кінець останнього уроку кожного обраного учня</div>' +
                    '<div class="flex items-center gap-2 ml-auto">' +
                        '<button type="button" id="vlbBulkCancelBtn" class="px-4 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs font-semibold cursor-pointer">Скасувати</button>' +
                        '<button type="button" id="vlbBulkConfirmBtn" class="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-extrabold shadow-lg cursor-pointer transition">✅ Додати обраним (0)</button>' +
                    '</div>' +
                '</div>' +
            '</div>';

        document.body.appendChild(modal);

        const closeBulk = function () { modal.classList.add('hidden'); };
        document.getElementById('vlbBulkCloseTopBtn').addEventListener('click', closeBulk);
        document.getElementById('vlbBulkCancelBtn').addEventListener('click', closeBulk);
        modal.addEventListener('click', function (e) { if (e.target === modal) closeBulk(); });

        document.getElementById('vlbBulkSearchInput').addEventListener('input', function (e) {
            bulkAssignContext.searchQuery = (e.target.value || '').trim().toLowerCase();
            renderBulkAssignStudentsList();
        });

        document.getElementById('vlbBulkSelectNewBtn').addEventListener('click', function () {
            const students = getAllStudentBoardsOrdered();
            students.forEach(function (item) {
                const bId = item.board.id;
                const isSource = bId === bulkAssignContext.sourceBoardId;
                const alreadyHits = bulkAssignContext.alreadyAssignedMap[bId] || [];
                if (!isSource && alreadyHits.length === 0) {
                    bulkAssignContext.selectedIds[bId] = true;
                }
            });
            renderBulkAssignStudentsList();
        });

        document.getElementById('vlbBulkClearAllBtn').addEventListener('click', function () {
            bulkAssignContext.selectedIds = {};
            renderBulkAssignStudentsList();
        });

        document.getElementById('vlbBulkStudentsList').addEventListener('change', function (e) {
            const chk = e.target.closest('input[data-bulk-student-id]');
            if (!chk) return;
            const bId = chk.dataset.bulkStudentId;
            if (chk.checked) bulkAssignContext.selectedIds[bId] = true;
            else delete bulkAssignContext.selectedIds[bId];
            updateBulkAssignConfirmButton();
            const row = chk.closest('[data-bulk-row]');
            if (row) {
                row.classList.toggle('ring-2', chk.checked);
                row.classList.toggle('ring-indigo-400', chk.checked);
            }
        });

        document.getElementById('vlbBulkConfirmBtn').addEventListener('click', executeBulkAssignToStudents);
    }

    function openBulkAssignModal(lessonId, cardId) {
        const found = VLB.findLessonAndCard(lessonId, cardId);
        if (!found || !found.card || !found.board) return;

        ensureBulkAssignModalExists();

        const card = found.card;
        const isTxt = isTextTaskCard(card);
        const cType = isTxt ? 'text' : VLB.classifyCard(card);
        const galCount = VLB.getCardGalleryCount(card);
        const fInfo = isTxt
            ? { frameClass: 'frame-text', badgeText: '📝 Текст', badgeClass: 'bg-amber-500 text-gray-950' }
            : VLB.getFrameInfo(cType, galCount);

        const occ = findCardOccurrencesEverywhere(card, null);
        const alreadyMap = {};
        occ.allHits.forEach(function (h) {
            if (!alreadyMap[h.boardId]) alreadyMap[h.boardId] = [];
            alreadyMap[h.boardId].push(h);
        });

        bulkAssignContext = {
            lessonId: lessonId,
            cardId: cardId,
            sourceBoardId: found.board.id,
            selectedIds: {},
            alreadyAssignedMap: alreadyMap,
            searchQuery: ''
        };

        const searchInp = document.getElementById('vlbBulkSearchInput');
        if (searchInp) searchInp.value = '';

        const subtitle = card.url
            ? card.url
            : (isTxt ? (card.textContent || '').slice(0, 70) : ('Набір картинок (' + galCount + ' шт.)'));

        document.getElementById('vlbBulkCardPreview').innerHTML =
            '<div class="h-14 w-20 rounded-lg bg-gray-900 overflow-hidden flex items-center justify-center shrink-0 ' + fInfo.frameClass + '">' +
                '<img src="' + (card.image || '') + '" class="h-full w-auto max-w-full object-contain">' +
            '</div>' +
            '<div class="min-w-0 flex-1">' +
                '<div class="flex items-center gap-1.5 flex-wrap">' +
                    '<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold ' + fInfo.badgeClass + '">' + fInfo.badgeText + '</span>' +
                    '<span class="font-bold text-white text-xs sm:text-sm truncate">' + VLB.escapeHtml(card.title || 'Доданий матеріал') + '</span>' +
                '</div>' +
                '<div class="text-[11px] text-indigo-300 font-mono truncate mt-0.5">' + VLB.escapeHtml(subtitle) + '</div>' +
                '<div class="text-[10px] text-gray-400 mt-0.5">Джерело: ' + VLB.escapeHtml(VLB.getBoardFullTitle(found.board.id) + ' • ' + (found.lesson ? found.lesson.number : '')) + '</div>' +
            '</div>';

        renderBulkAssignStudentsList();
        document.getElementById('vlbBulkAssignModal').classList.remove('hidden');
    }

    function updateBulkAssignConfirmButton() {
        const btn = document.getElementById('vlbBulkConfirmBtn');
        const hint = document.getElementById('vlbBulkFooterHint');
        if (!btn) return;

        const chosenIds = Object.keys(bulkAssignContext.selectedIds);
        const count = chosenIds.length;
        let repeatSelectedCount = 0;
        chosenIds.forEach(function (id) {
            if ((bulkAssignContext.alreadyAssignedMap[id] || []).length > 0) {
                repeatSelectedCount++;
            }
        });

        btn.disabled = count === 0;
        btn.textContent = count > 0 ? ('✅ Додати обраним (' + count + ')') : '✅ Оберіть учнів галочками';

        if (hint) {
            if (repeatSelectedCount > 0) {
                hint.innerHTML = '<span class="text-amber-300 font-semibold">⚠️ Увага: серед обраних є учні (' + repeatSelectedCount + '), яким цей матеріал уже призначався (додасться повторно).</span>';
            } else {
                hint.textContent = 'Матеріал додасться в кінець останнього уроку кожного обраного учня';
            }
        }
    }

    function renderBulkAssignStudentsList() {
        const listEl = document.getElementById('vlbBulkStudentsList');
        if (!listEl) return;

        const students = getAllStudentBoardsOrdered();
        const q = bulkAssignContext.searchQuery || '';

        const filtered = students.filter(function (item) {
            if (!q) return true;
            const hay = (item.board.name + ' ' + item.groupLabel).toLowerCase();
            return hay.indexOf(q) !== -1;
        });

        if (filtered.length === 0) {
            listEl.innerHTML =
                '<div class="text-center py-10 text-gray-400 text-xs space-y-1">' +
                    '<div class="text-2xl">👥</div>' +
                    '<div>Учнів не знайдено. Перевірте розділ «👥 УЧНІ» або очистіть пошук.</div>' +
                '</div>';
            updateBulkAssignConfirmButton();
            return;
        }

        let html = '';
        filtered.forEach(function (item) {
            const b = item.board;
            const isChecked = !!bulkAssignContext.selectedIds[b.id];
            const isSource = b.id === bulkAssignContext.sourceBoardId;
            const hits = bulkAssignContext.alreadyAssignedMap[b.id] || [];
            const alreadyHad = hits.length > 0;

            const lessonsArr = Array.isArray(b.lessons) ? b.lessons : [];
            const lastLesson = lessonsArr.length > 0 ? lessonsArr[lessonsArr.length - 1] : null;
            const destLabel = lastLesson
                ? ('→ в кінець: ' + lastLesson.number + (lastLesson.title ? (' (' + lastLesson.title + ')') : ''))
                : '→ створить «Урок 1»';

            let rowCls = 'flex items-center justify-between gap-3 p-3 rounded-xl border transition cursor-pointer select-none ';
            if (isSource) {
                rowCls += 'bg-indigo-950/45 border-indigo-500/60 hover:bg-indigo-950/65 ';
            } else if (alreadyHad) {
                rowCls += 'bg-amber-950/40 border-amber-500/60 hover:bg-amber-950/60 ';
            } else {
                rowCls += 'bg-gray-900/90 border-gray-800 hover:border-indigo-500/60 hover:bg-gray-900 ';
            }
            if (isChecked) {
                rowCls += 'ring-2 ring-indigo-400 ';
            }

            let statusBadges = '';
            if (isSource) {
                statusBadges += '<span class="px-2 py-0.5 rounded-md bg-indigo-600/35 border border-indigo-400/60 text-indigo-200 text-[10px] font-extrabold">📍 Поточний учень</span>';
            }
            if (alreadyHad) {
                const uniqueLessons = [];
                const seenL = {};
                hits.forEach(function (h) {
                    const key = h.lessonId + '|' + h.lessonNumber;
                    if (seenL[key]) return;
                    seenL[key] = true;
                    uniqueLessons.push(h.lessonNumber + (h.lessonTitle ? (' • ' + h.lessonTitle) : ''));
                });
                const whereTxt = uniqueLessons.slice(0, 3).join(', ') + (uniqueLessons.length > 3 ? '…' : '');
                statusBadges +=
                    '<span class="px-2 py-0.5 rounded-md bg-amber-500 text-gray-950 text-[10px] font-extrabold shadow-sm">⚠️ Вже була</span>' +
                    '<span class="text-[11px] text-amber-200 font-medium truncate max-w-[260px]" title="' + VLB.escapeHtml(uniqueLessons.join(' | ')) + '">' + VLB.escapeHtml(whereTxt) + '</span>';
            } else {
                statusBadges += '<span class="px-2 py-0.5 rounded-md bg-emerald-950/90 border border-emerald-500/50 text-emerald-300 text-[10px] font-bold">✨ Ще не було</span>';
            }

            html +=
                '<label data-bulk-row="1" class="' + rowCls + '">' +
                    '<div class="flex items-start gap-3 min-w-0 flex-1">' +
                        '<input type="checkbox" data-bulk-student-id="' + b.id + '" ' + (isChecked ? 'checked' : '') + ' ' +
                            'class="mt-0.5 accent-indigo-500 rounded cursor-pointer shrink-0" style="width:18px;height:18px;">' +
                        '<div class="min-w-0 flex-1 space-y-1">' +
                            '<div class="flex items-center gap-2 flex-wrap">' +
                                '<span class="font-extrabold text-xs sm:text-sm text-white">👤 ' + VLB.escapeHtml(b.name) + '</span>' +
                                (item.groupLabel ? '<span class="text-[10px] text-gray-400 bg-gray-950 px-1.5 py-0.5 rounded border border-gray-800">' + VLB.escapeHtml(item.groupLabel) + '</span>' : '') +
                                statusBadges +
                            '</div>' +
                            '<div class="text-[11px] text-gray-400 truncate">' + VLB.escapeHtml(destLabel) + '</div>' +
                        '</div>' +
                    '</div>' +
                '</label>';
        });

        listEl.innerHTML = html;
        updateBulkAssignConfirmButton();
    }

    function executeBulkAssignToStudents() {
        const chosenIds = Object.keys(bulkAssignContext.selectedIds);
        if (chosenIds.length === 0) return;

        const found = VLB.findLessonAndCard(bulkAssignContext.lessonId, bulkAssignContext.cardId);
        if (!found || !found.card) return;
        const srcCard = found.card;
        const isTxt = isTextTaskCard(srcCard);
        const sharedMediaId = srcCard.mediaId || srcCard.id;
        const galCount = VLB.getCardGalleryCount(srcCard) || 1;
        const today = new Date().toLocaleDateString('uk-UA');

        const addedNames = [];

        chosenIds.forEach(function (boardId, idx) {
            const targetBoard = VLB.getBoardById(boardId);
            if (!targetBoard) return;

            if (!Array.isArray(targetBoard.lessons)) targetBoard.lessons = [];
            let lastLesson = targetBoard.lessons.length > 0
                ? targetBoard.lessons[targetBoard.lessons.length - 1]
                : null;

            if (!lastLesson) {
                lastLesson = {
                    id: 'l_' + Date.now() + '_' + idx + '_' + Math.random().toString(36).slice(2, 5),
                    number: 'Урок 1',
                    title: today,
                    date: '',
                    cards: []
                };
                targetBoard.lessons.push(lastLesson);
            }

            if (!Array.isArray(lastLesson.cards)) lastLesson.cards = [];

            const newCard = {
                id: 'c_' + Date.now() + '_' + idx + '_' + Math.random().toString(36).slice(2, 6),
                title: srcCard.title || '',
                url: srcCard.url || '',
                badge: isTxt ? 'text' : (srcCard.badge || 'auto'),
                image: srcCard.image || '',
                mediaId: sharedMediaId,
                galleryCount: galCount,
                thumbReady: true
            };

            if (isTxt) {
                newCard.textContent = srcCard.textContent || '';
                newCard.textBg = srcCard.textBg || 'amber';
            }

            // Додаємо строго в кінець останнього уроку
            lastLesson.cards.push(newCard);
            addedNames.push(targetBoard.name);
        });

        document.getElementById('vlbBulkAssignModal').classList.add('hidden');
        VLB.saveState();
        VLB.renderApp();

        const previewNames = addedNames.slice(0, 4).join(', ') + (addedNames.length > 4 ? ' та ін.' : '');
        VLB.showToast('Додано в кінець останнього уроку для ' + addedNames.length + ' уч. (' + previewNames + ')!', 'emerald');
    }

    /* ------------------------------------------------------------------------
       5. ІНТЕРАКТИВНИЙ КАЛЕНДАР + ПОТУЖНИЙ МІНІ-КАЛЕНДАР НА МІСЯЦЬ У РЯДКУ УРОКУ
       ------------------------------------------------------------------------ */
    const UK_MONTHS = [
        'Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень',
        'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'
    ];
    const UK_DAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];

    function parseDateFromLessonTitle(str) {
        if (!str) return null;
        const s = String(str);
        let m = s.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
        if (m) {
            const d = parseInt(m[1], 10);
            const mo = parseInt(m[2], 10) - 1;
            const y = parseInt(m[3], 10);
            if (mo >= 0 && mo < 12 && d >= 1 && d <= 31) {
                return { day: d, month: mo, year: y, rawMatch: m[0] };
            }
        }
        m = s.match(/(?:^|\s)(\d{1,2})\.(\d{1,2})(?!\.\d)(?=\s|$)/);
        if (m) {
            const d = parseInt(m[1], 10);
            const mo = parseInt(m[2], 10) - 1;
            if (mo >= 0 && mo < 12 && d >= 1 && d <= 31) {
                return { day: d, month: mo, year: null, rawMatch: m[0].trim() };
            }
        }
        return null;
    }

    function formatDateUA(year, monthZeroBased, day) {
        const dd = String(day).padStart(2, '0');
        const mm = String(monthZeroBased + 1).padStart(2, '0');
        return dd + '.' + mm + '.' + year;
    }

    function applyPickedDateToLessonInput(dateStr, triggerSaveIfAuto) {
        const inp = document.getElementById('dlgLessonTitle');
        if (!inp) return;
        const currentVal = (inp.value || '').trim();
        const existingDateRegex = /\d{1,2}\.\d{1,2}(?:\.\d{4})?/;

        if (!currentVal) {
            inp.value = dateStr;
        } else if (existingDateRegex.test(currentVal)) {
            inp.value = currentVal.replace(existingDateRegex, dateStr);
        } else {
            inp.value = dateStr + ' ' + currentVal;
        }

        if (triggerSaveIfAuto && calendarAutoSave) {
            const confirmBtn = document.getElementById('dialogModalConfirmBtn');
            if (confirmBtn) confirmBtn.click();
        }
    }

    function injectInteractiveCalendarIntoDialog() {
        const titleInp = document.getElementById('dlgLessonTitle');
        if (!titleInp || document.getElementById('vlbLessonCalendarWidget')) return;

        const now = new Date();
        const parsed = parseDateFromLessonTitle(titleInp.value);
        let viewYear = (parsed && parsed.year) ? parsed.year : now.getFullYear();
        let viewMonth = parsed ? parsed.month : now.getMonth();

        const widget = document.createElement('div');
        widget.id = 'vlbLessonCalendarWidget';
        widget.className = 'mt-3 bg-gray-950 border border-gray-800 rounded-xl p-3 space-y-2.5 select-none';

        function renderCalendarMonth() {
            const currentParsed = parseDateFromLessonTitle(titleInp.value);
            const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
            const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
            const startOffset = (firstDayOfMonth.getDay() + 6) % 7;

            let daysHtml = '';
            UK_DAYS_SHORT.forEach(function (dName, idx) {
                const isWeekend = idx >= 5;
                daysHtml += '<div class="text-center text-[10px] font-bold py-1 ' + (isWeekend ? 'text-rose-400/80' : 'text-gray-500') + '">' + dName + '</div>';
            });

            for (let i = 0; i < startOffset; i++) {
                daysHtml += '<div></div>';
            }

            for (let day = 1; day <= daysInMonth; day++) {
                const isSelected = currentParsed &&
                    (currentParsed.year === null || currentParsed.year === viewYear) &&
                    currentParsed.month === viewMonth &&
                    currentParsed.day === day;
                const isToday = now.getFullYear() === viewYear && now.getMonth() === viewMonth && now.getDate() === day;
                const dStr = formatDateUA(viewYear, viewMonth, day);

                let btnCls = 'h-8 rounded-lg text-xs font-bold transition cursor-pointer flex items-center justify-center ';
                if (isSelected) {
                    btnCls += 'bg-indigo-600 text-white shadow-md shadow-indigo-500/30 ring-2 ring-indigo-300';
                } else if (isToday) {
                    btnCls += 'bg-emerald-950/90 text-emerald-300 border border-emerald-500/60 hover:bg-indigo-600 hover:text-white';
                } else {
                    btnCls += 'bg-gray-900 hover:bg-indigo-600 text-gray-200 hover:text-white border border-gray-800/80';
                }

                daysHtml += '<button type="button" data-cal-day="' + dStr + '" class="' + btnCls + '">' + day + '</button>';
            }

            widget.innerHTML =
                '<div class="flex items-center justify-between gap-1 flex-wrap border-b border-gray-800 pb-2">' +
                    '<span class="text-[11px] font-bold text-indigo-300">📅 Оберіть дату кліком:</span>' +
                    '<div class="flex items-center gap-1">' +
                        '<button type="button" data-cal-quick="-1" class="px-2 py-0.5 rounded bg-gray-900 hover:bg-gray-800 text-[11px] text-gray-300 border border-gray-700 cursor-pointer">Вчора</button>' +
                        '<button type="button" data-cal-quick="0" class="px-2 py-0.5 rounded bg-emerald-950/80 hover:bg-emerald-800 text-[11px] text-emerald-300 border border-emerald-600/50 font-semibold cursor-pointer">Сьогодні</button>' +
                        '<button type="button" data-cal-quick="1" class="px-2 py-0.5 rounded bg-gray-900 hover:bg-gray-800 text-[11px] text-gray-300 border border-gray-700 cursor-pointer">Завтра</button>' +
                    '</div>' +
                '</div>' +
                '<div class="flex items-center justify-between px-1">' +
                    '<button type="button" data-cal-nav="-1" class="px-2.5 py-1 rounded-lg bg-gray-900 hover:bg-gray-800 text-gray-300 hover:text-white text-xs font-bold border border-gray-800 cursor-pointer">◀</button>' +
                    '<div class="text-xs font-extrabold text-white tracking-wide">' + UK_MONTHS[viewMonth] + ' ' + viewYear + '</div>' +
                    '<button type="button" data-cal-nav="1" class="px-2.5 py-1 rounded-lg bg-gray-900 hover:bg-gray-800 text-gray-300 hover:text-white text-xs font-bold border border-gray-800 cursor-pointer">▶</button>' +
                '</div>' +
                '<div class="grid grid-cols-7 gap-1">' + daysHtml + '</div>' +
                '<label class="flex items-center gap-2 pt-1 border-t border-gray-800/80 text-[11px] text-gray-400 cursor-pointer">' +
                    '<input type="checkbox" id="vlbCalAutoSaveChk" ' + (calendarAutoSave ? 'checked' : '') + ' class="accent-indigo-500 rounded cursor-pointer">' +
                    '<span>⚡ Зберігати одразу при кліку на день календаря</span>' +
                '</label>';
        }

        widget.addEventListener('click', function (e) {
            e.stopPropagation();
            const navBtn = e.target.closest('[data-cal-nav]');
            if (navBtn) {
                const delta = parseInt(navBtn.dataset.calNav, 10);
                viewMonth += delta;
                if (viewMonth < 0) { viewMonth = 11; viewYear--; }
                if (viewMonth > 11) { viewMonth = 0; viewYear++; }
                renderCalendarMonth();
                return;
            }

            const quickBtn = e.target.closest('[data-cal-quick]');
            if (quickBtn) {
                const offsetDays = parseInt(quickBtn.dataset.calQuick, 10);
                const d = new Date();
                d.setDate(d.getDate() + offsetDays);
                viewYear = d.getFullYear();
                viewMonth = d.getMonth();
                const formatted = formatDateUA(viewYear, viewMonth, d.getDate());
                applyPickedDateToLessonInput(formatted, true);
                renderCalendarMonth();
                return;
            }

            const dayBtn = e.target.closest('[data-cal-day]');
            if (dayBtn) {
                applyPickedDateToLessonInput(dayBtn.dataset.calDay, true);
                renderCalendarMonth();
            }
        });

        widget.addEventListener('change', function (e) {
            if (e.target && e.target.id === 'vlbCalAutoSaveChk') {
                calendarAutoSave = !!e.target.checked;
                try {
                    window.localStorage.setItem(LS_CAL_AUTOSAVE_KEY, calendarAutoSave ? '1' : '0');
                } catch (err) {}
            }
        });

        titleInp.parentNode.appendChild(widget);
        renderCalendarMonth();
    }

    function buildMiniMonthCalendarHtml(parsed, now) {
        const viewYear = (parsed && parsed.year) ? parsed.year : now.getFullYear();
        const viewMonth = parsed ? parsed.month : now.getMonth();

        const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
        const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
        const startOffset = (firstDayOfMonth.getDay() + 6) % 7;

        let gridHtml = '';
        UK_DAYS_SHORT.forEach(function (dName, idx) {
            gridHtml += '<div class="vlb-mmc-wd' + (idx >= 5 ? ' wknd' : '') + '">' + dName + '</div>';
        });

        for (let i = 0; i < startOffset; i++) {
            gridHtml += '<div></div>';
        }

        for (let day = 1; day <= daysInMonth; day++) {
            const isSelected = parsed && parsed.day === day;
            const isToday = now.getFullYear() === viewYear && now.getMonth() === viewMonth && now.getDate() === day;
            let cls = 'vlb-mmc-day';
            if (isSelected) cls += ' is-selected';
            else if (isToday) cls += ' is-today';
            gridHtml += '<div class="' + cls + '">' + day + '</div>';
        }

        const headerRightHtml = parsed
            ? '<span class="text-[9px] font-mono font-bold text-indigo-300">' + String(parsed.day).padStart(2, '0') + '.' + String(parsed.month + 1).padStart(2, '0') + '</span>'
            : '<span class="vlb-mmc-nodate">+ дата</span>';

        return '<div class="vlb-mini-month-cal">' +
            '<div class="vlb-mmc-header">' +
                '<span class="vlb-mmc-month">' + UK_MONTHS[viewMonth] + ' ' + viewYear + '</span>' +
                headerRightHtml +
            '</div>' +
            '<div class="vlb-mmc-grid">' + gridHtml + '</div>' +
        '</div>';
    }

    function decorateLessonMiniCalendars() {
        const now = new Date();
        const rows = document.querySelectorAll('#lessonsContainer section[data-lesson-id]');
        rows.forEach(function (sec) {
            const lessonId = sec.dataset.lessonId;
            const titleEl = sec.querySelector('div[data-action="edit-lesson-title"][data-lesson-id]');
            if (!titleEl || titleEl.dataset.miniCalDecorated === '1') return;
            titleEl.dataset.miniCalDecorated = '1';

            const found = VLB.findLessonAndCard(lessonId, null);
            if (!found || !found.lesson) return;
            const lesson = found.lesson;

            const rawTitle = (lesson.title || '').trim();
            const parsed = parseDateFromLessonTitle(rawTitle) || parseDateFromLessonTitle(lesson.date || '');
            const restTopic = parsed
                ? rawTitle.replace(parsed.rawMatch, '').replace(/^[\s—–-]+|[\s—–-]+$/g, '').trim()
                : rawTitle;

            titleEl.className = 'space-y-1 pt-0.5 cursor-pointer group/cal';
            titleEl.title = parsed
                ? ('Дата уроку: ' + formatDateUA(parsed.year || now.getFullYear(), parsed.month, parsed.day) + ' — клікніть по календарю, щоб змінити дату або тему')
                : 'Клікніть по календарю, щоб обрати дату або підписати тему уроку';

            const topicHtml = restTopic
                ? '<div class="text-[11px] font-semibold text-gray-200 group-hover/cal:text-white line-clamp-2 leading-tight px-0.5">' + VLB.escapeHtml(restTopic) + '</div>'
                : '';

            titleEl.innerHTML = topicHtml + buildMiniMonthCalendarHtml(parsed, now);
        });
    }

    /* ------------------------------------------------------------------------
       6. ТЕКСТОВІ ЗАВДАННЯ (📝 ТЕКСТ) + ВІКНО ПЕРЕГЛЯДУ ТА 2-Й МОНІТОР
       ------------------------------------------------------------------------ */
    const TEXT_THEMES = {
        amber: { bg1: '#78350f', bg2: '#b45309', accent: '#fcd34d', name: 'Бурштинова' },
        emerald: { bg1: '#064e3b', bg2: '#047857', accent: '#6ee7b7', name: 'Смарагдова' },
        indigo: { bg1: '#1e1b4b', bg2: '#4338ca', accent: '#a5b4fc', name: 'Індиго' },
        rose: { bg1: '#4c0519', bg2: '#be123c', accent: '#fda4af', name: 'Малинова' }
    };

    function isTextTaskCard(card) {
        if (!card) return false;
        return Boolean(card.textContent && String(card.textContent).trim().length > 0) || card.badge === 'text';
    }

    function generateTextCardThumbnail(title, textContent, themeKey) {
        const theme = TEXT_THEMES[themeKey] || TEXT_THEMES.amber;
        const canvas = document.createElement('canvas');
        canvas.width = 280;
        canvas.height = 170;
        const ctx = canvas.getContext('2d');

        const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
        grad.addColorStop(0, theme.bg1);
        grad.addColorStop(1, theme.bg2);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.fillStyle = 'rgba(9, 13, 22, 0.45)';
        ctx.fillRect(10, 10, canvas.width - 20, canvas.height - 20);

        const headerText = (title || '📝 ТЕКСТОВЕ ЗАВДАННЯ').trim().slice(0, 26);
        ctx.fillStyle = theme.accent;
        ctx.font = 'bold 14px Inter, sans-serif';
        ctx.fillText(headerText, 20, 32);

        ctx.strokeStyle = 'rgba(255,255,255,0.15)';
        ctx.beginPath();
        ctx.moveTo(20, 40);
        ctx.lineTo(canvas.width - 20, 40);
        ctx.stroke();

        ctx.fillStyle = '#f9fafb';
        ctx.font = '500 13px Inter, sans-serif';

        const rawLines = String(textContent || '').replace(/\r/g, '').split('\n');
        const wrappedLines = [];
        const maxCharsPerLine = 30;

        rawLines.forEach(function (line) {
            const trimmed = line.trim();
            if (!trimmed) return;
            if (trimmed.length <= maxCharsPerLine) {
                wrappedLines.push(trimmed);
            } else {
                const words = trimmed.split(/\s+/);
                let cur = '';
                words.forEach(function (w) {
                    if ((cur + ' ' + w).trim().length <= maxCharsPerLine) {
                        cur = (cur + ' ' + w).trim();
                    } else {
                        if (cur) wrappedLines.push(cur);
                        cur = w.slice(0, maxCharsPerLine);
                    }
                });
                if (cur) wrappedLines.push(cur);
            }
        });

        const maxVisibleLines = 5;
        wrappedLines.slice(0, maxVisibleLines).forEach(function (ln, idx) {
            const suffix = (idx === maxVisibleLines - 1 && wrappedLines.length > maxVisibleLines) ? '…' : '';
            ctx.fillText(ln + suffix, 20, 62 + idx * 20);
        });

        const out = canvas.toDataURL('image/webp', 0.82);
        return out.indexOf('data:image/webp') === 0 ? out : canvas.toDataURL('image/jpeg', 0.84);
    }

    function openTextCardReaderModal(lessonId, cardId) {
        const found = VLB.findLessonAndCard(lessonId, cardId);
        if (!found || !found.card) return;
        const card = found.card;
        const lesson = found.lesson;

        ensureTextReaderModalExists();
        const modal = document.getElementById('vlbTextReaderModal');
        modal.dataset.lessonId = lessonId;
        modal.dataset.cardId = cardId;

        document.getElementById('vlbTrTitle').textContent = card.title || (lesson ? lesson.number + ' — Текстове завдання' : 'Текстове завдання');
        const contentBox = document.getElementById('vlbTrContent');
        contentBox.textContent = card.textContent || '';

        const editBox = document.getElementById('vlbTrQuickEditArea');
        editBox.classList.add('hidden');
        contentBox.classList.remove('hidden');
        document.getElementById('vlbTrSaveQuickEditBtn').classList.add('hidden');

        modal.classList.remove('hidden');
    }

    function openTextSecondMonitorPopup(lessonId, cardId) {
        const found = VLB.findLessonAndCard(lessonId, cardId);
        if (!found || !found.card) return;
        const card = found.card;
        const title = card.title || 'Текстове завдання';
        const text = card.textContent || '';

        const popup = window.open('', '_blank', 'width=1050,height=780,resizable=yes,scrollbars=yes');
        if (!popup) {
            VLB.showToast('Дозвольте спливаючі вікна у браузері для відкриття на 2-му моніторі', 'rose');
            return;
        }

        const safeTitle = VLB.escapeHtml(title);
        const safeTextJson = JSON.stringify(text);
        const T_SCR_O = '<scr' + 'ipt>';
        const T_SCR_C = '<\/scr' + 'ipt>';

        const html = '<!DOCTYPE html><html lang="uk"><head><meta charset="UTF-8"><title>📝 ' + safeTitle + '</title>' +
            '<style>' +
            '*{box-sizing:border-box;}body{margin:0;font-family:Inter,Arial,sans-serif;display:flex;flex-direction:column;height:100vh;transition:background 0.2s,color 0.2s;}' +
            'body.theme-dark{background:#090d16;color:#f9fafb;}' +
            'body.theme-warm{background:#fef3c7;color:#1f2937;}' +
            'body.theme-light{background:#ffffff;color:#111827;}' +
            'header{padding:10px 18px;background:#111827;color:#f3f4f6;border-bottom:1px solid #374151;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;}' +
            '.btn{background:#1f2937;color:#e5e7eb;border:1px solid #4b5563;padding:6px 12px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;}' +
            '.btn:hover{background:#374151;color:#fff;}' +
            '#readerArea{flex:1;overflow-y:auto;padding:36px 48px;max-width:1100px;width:100%;margin:0 auto;white-space:pre-wrap;line-height:1.65;font-size:28px;font-weight:500;}' +
            '</style></head><body class="theme-dark">' +
            '<header>' +
                '<div style="font-weight:800;font-size:15px;color:#fbbf24;">📝 ' + safeTitle + '</div>' +
                '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
                    '<button class="btn" onclick="changeFont(-4)">A−</button>' +
                    '<span id="fontLbl" style="font-family:monospace;font-size:13px;min-width:48px;text-align:center;">28px</span>' +
                    '<button class="btn" onclick="changeFont(4)">A+</button>' +
                    '<button class="btn" onclick="setTheme(\'dark\')">🌙 Темний</button>' +
                    '<button class="btn" onclick="setTheme(\'warm\')">📜 Кремовий</button>' +
                    '<button class="btn" onclick="setTheme(\'light\')">☀️ Світлий</button>' +
                '</div>' +
            '</header>' +
            '<div id="readerArea"></div>' +
            T_SCR_O +
                'const rawText = ' + safeTextJson + ';' +
                'let fSize = 28;' +
                'const area = document.getElementById("readerArea");' +
                'area.textContent = rawText;' +
                'function changeFont(d){ fSize = Math.max(16, Math.min(72, fSize + d)); area.style.fontSize = fSize + "px"; document.getElementById("fontLbl").textContent = fSize + "px"; }' +
                'function setTheme(t){ document.body.className = "theme-" + t; }' +
            T_SCR_C +
            '</body></html>';

        popup.document.open();
        popup.document.write(html);
        popup.document.close();
    }

    function ensureTextReaderModalExists() {
        if (document.getElementById('vlbTextReaderModal')) return;
        const modal = document.createElement('div');
        modal.id = 'vlbTextReaderModal';
        modal.className = 'fixed inset-0 z-50 hidden modal-bg flex items-center justify-center p-3 sm:p-6';
        modal.innerHTML =
            '<div class="bg-[#111827] border-2 border-amber-500/60 rounded-2xl max-w-4xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">' +
                '<div class="px-5 py-3.5 bg-gray-900 border-b border-gray-800 flex items-center justify-between gap-3 flex-wrap">' +
                    '<div class="flex items-center gap-2 min-w-0">' +
                        '<span class="px-2.5 py-1 rounded-lg bg-amber-500 text-gray-950 font-extrabold text-xs">📝 Текст</span>' +
                        '<h3 id="vlbTrTitle" class="font-bold text-sm sm:text-base text-white truncate">Текстове завдання</h3>' +
                    '</div>' +
                    '<div class="flex items-center gap-1.5 flex-wrap">' +
                        '<div class="flex items-center bg-gray-950 border border-gray-800 rounded-xl p-0.5">' +
                            '<button type="button" id="vlbTrFontMinus" class="px-2.5 py-1 text-gray-300 hover:text-white text-xs font-bold cursor-pointer">A−</button>' +
                            '<span id="vlbTrFontLabel" class="px-2 text-xs font-mono text-amber-300">22px</span>' +
                            '<button type="button" id="vlbTrFontPlus" class="px-2.5 py-1 text-gray-300 hover:text-white text-xs font-bold cursor-pointer">A+</button>' +
                        '</div>' +
                        '<button type="button" id="vlbTrSecondMonBtn" class="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold cursor-pointer">🖥️ На 2-й монітор</button>' +
                        '<button type="button" id="vlbTrCopyBtn" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer">📋 Скопіювати</button>' +
                        '<button type="button" id="vlbTrToggleEditBtn" class="px-3 py-1.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-amber-300 text-xs font-semibold cursor-pointer">✏️ Редагувати</button>' +
                        '<button type="button" id="vlbTrCloseBtn" class="px-3 py-1.5 rounded-xl bg-gray-800 hover:bg-rose-600 text-gray-200 hover:text-white text-xs font-bold cursor-pointer">✕</button>' +
                    '</div>' +
                '</div>' +
                '<div class="p-6 overflow-y-auto flex-1 bg-[#0b101d]">' +
                    '<div id="vlbTrContent" style="font-size:22px;line-height:1.65;" class="text-gray-100 whitespace-pre-wrap font-medium selection:bg-amber-500 selection:text-gray-950"></div>' +
                    '<textarea id="vlbTrQuickEditArea" rows="10" class="hidden w-full bg-gray-950 border border-amber-500/60 rounded-xl p-4 text-base text-white focus:outline-none leading-relaxed"></textarea>' +
                '</div>' +
                '<div class="px-5 py-3 bg-gray-900 border-t border-gray-800 flex items-center justify-between gap-2">' +
                    '<span class="text-[11px] text-gray-400">Можна збільшити шрифт кнопками A+ / A− або вивести у чисте вікно на 2-й монітор</span>' +
                    '<div class="flex items-center gap-2">' +
                        '<button type="button" id="vlbTrSaveQuickEditBtn" class="hidden px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer shadow">💾 Зберегти зміни тексту</button>' +
                        '<button type="button" id="vlbTrCloseBottomBtn" class="px-4 py-1.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs font-semibold cursor-pointer">Закрити</button>' +
                    '</div>' +
                '</div>' +
            '</div>';
        document.body.appendChild(modal);

        let readerFontSize = 22;
        const updateReaderFont = function (delta) {
            readerFontSize = Math.max(14, Math.min(56, readerFontSize + delta));
            document.getElementById('vlbTrContent').style.fontSize = readerFontSize + 'px';
            document.getElementById('vlbTrFontLabel').textContent = readerFontSize + 'px';
        };

        document.getElementById('vlbTrFontMinus').addEventListener('click', function () { updateReaderFont(-3); });
        document.getElementById('vlbTrFontPlus').addEventListener('click', function () { updateReaderFont(3); });

        const closeTr = function () { modal.classList.add('hidden'); };
        document.getElementById('vlbTrCloseBtn').addEventListener('click', closeTr);
        document.getElementById('vlbTrCloseBottomBtn').addEventListener('click', closeTr);
        modal.addEventListener('click', function (e) { if (e.target === modal) closeTr(); });

        document.getElementById('vlbTrSecondMonBtn').addEventListener('click', function () {
            openTextSecondMonitorPopup(modal.dataset.lessonId, modal.dataset.cardId);
        });

        document.getElementById('vlbTrCopyBtn').addEventListener('click', function () {
            const txt = document.getElementById('vlbTrContent').textContent || '';
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(txt).catch(function () {});
            }
            VLB.showToast('Текст скопійовано в буфер обміну!', 'emerald');
        });

        document.getElementById('vlbTrToggleEditBtn').addEventListener('click', function () {
            const contentBox = document.getElementById('vlbTrContent');
            const editBox = document.getElementById('vlbTrQuickEditArea');
            const saveBtn = document.getElementById('vlbTrSaveQuickEditBtn');
            if (editBox.classList.contains('hidden')) {
                editBox.value = contentBox.textContent || '';
                contentBox.classList.add('hidden');
                editBox.classList.remove('hidden');
                saveBtn.classList.remove('hidden');
                editBox.focus();
            } else {
                contentBox.classList.remove('hidden');
                editBox.classList.add('hidden');
                saveBtn.classList.add('hidden');
            }
        });

        document.getElementById('vlbTrSaveQuickEditBtn').addEventListener('click', function () {
            const found = VLB.findLessonAndCard(modal.dataset.lessonId, modal.dataset.cardId);
            if (!found || !found.card) return;
            const newTxt = document.getElementById('vlbTrQuickEditArea').value;
            found.card.textContent = newTxt;
            found.card.badge = 'text';
            found.card.image = generateTextCardThumbnail(found.card.title, newTxt, found.card.textBg || 'amber');
            found.card.thumbReady = true;

            document.getElementById('vlbTrContent').textContent = newTxt;
            document.getElementById('vlbTrQuickEditArea').classList.add('hidden');
            document.getElementById('vlbTrContent').classList.remove('hidden');
            document.getElementById('vlbTrSaveQuickEditBtn').classList.add('hidden');

            VLB.saveState();
            VLB.renderLessonsList();
            VLB.showToast('Текст завдання оновлено!', 'emerald');
        });
    }

    /* ------------------------------------------------------------------------
       7. ВІЛЬНЕ ПЕРЕТЯГУВАННЯ КАРТИНКИ ПРИ НАБЛИЖЕННІ (PAN & ZOOM У LIGHTBOX)
       ------------------------------------------------------------------------ */
    let lbPanX = 0;
    let lbPanY = 0;
    let lbCurrentScale = 1;
    let isDraggingLb = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let panStartX = 0;
    let panStartY = 0;

    function applyEnhancedLightboxTransform() {
        const img = document.getElementById('lbMainImage');
        const lbl = document.getElementById('lbZoomPercent');
        if (!img) return;

        if (lbCurrentScale <= 1.01) {
            lbPanX = 0;
            lbPanY = 0;
            img.classList.remove('lb-can-pan', 'lb-is-panning');
        } else {
            img.classList.add('lb-can-pan');
        }

        img.style.transform = 'translate3d(' + Math.round(lbPanX) + 'px, ' + Math.round(lbPanY) + 'px, 0) scale(' + lbCurrentScale + ')';
        if (lbl) lbl.textContent = Math.round(lbCurrentScale * 100) + '%';
    }

    function resetLightboxPanAndZoom() {
        lbPanX = 0;
        lbPanY = 0;
        lbCurrentScale = 1;
        applyEnhancedLightboxTransform();
    }

    function setupLightboxPanAndZoom() {
        const viewport = document.getElementById('lbViewport');
        const img = document.getElementById('lbMainImage');
        if (!viewport || !img || viewport.dataset.panInitialized === '1') return;
        viewport.dataset.panInitialized = '1';

        img.removeAttribute('data-action');

        viewport.addEventListener('wheel', function (e) {
            e.preventDefault();
            e.stopImmediatePropagation();

            const zComp = currentAntiZoomComp || 1;
            const rect = viewport.getBoundingClientRect();
            const cursorX = (e.clientX - (rect.left + rect.width / 2)) / zComp;
            const cursorY = (e.clientY - (rect.top + rect.height / 2)) / zComp;

            const factor = e.deltaY < 0 ? 1.22 : (1 / 1.22);
            const nextScale = Math.min(5, Math.max(0.5, +(lbCurrentScale * factor).toFixed(3)));

            if (nextScale <= 1.02) {
                lbCurrentScale = 1;
                lbPanX = 0;
                lbPanY = 0;
            } else {
                const ratio = nextScale / lbCurrentScale;
                lbPanX = cursorX - (cursorX - lbPanX) * ratio;
                lbPanY = cursorY - (cursorY - lbPanY) * ratio;
                lbCurrentScale = nextScale;
            }
            applyEnhancedLightboxTransform();
        }, { capture: true, passive: false });

        img.addEventListener('mousedown', function (e) {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            if (lbCurrentScale <= 1.01) {
                const zComp = currentAntiZoomComp || 1;
                const rect = viewport.getBoundingClientRect();
                const cursorX = (e.clientX - (rect.left + rect.width / 2)) / zComp;
                const cursorY = (e.clientY - (rect.top + rect.height / 2)) / zComp;
                const nextScale = 1.85;
                lbPanX = cursorX - cursorX * (nextScale / lbCurrentScale);
                lbPanY = cursorY - cursorY * (nextScale / lbCurrentScale);
                lbCurrentScale = nextScale;
                applyEnhancedLightboxTransform();
                return;
            }
            isDraggingLb = true;
            dragStartX = e.clientX;
            dragStartY = e.clientY;
            panStartX = lbPanX;
            panStartY = lbPanY;
            img.classList.add('lb-is-panning');
        });

        window.addEventListener('mousemove', function (e) {
            if (!isDraggingLb) return;
            const zComp = currentAntiZoomComp || 1;
            lbPanX = panStartX + (e.clientX - dragStartX) / zComp;
            lbPanY = panStartY + (e.clientY - dragStartY) / zComp;
            applyEnhancedLightboxTransform();
        });

        window.addEventListener('mouseup', function () {
            if (isDraggingLb) {
                isDraggingLb = false;
                img.classList.remove('lb-is-panning');
            }
        });

        img.addEventListener('touchstart', function (e) {
            if (e.touches.length === 1 && lbCurrentScale > 1.01) {
                isDraggingLb = true;
                dragStartX = e.touches[0].clientX;
                dragStartY = e.touches[0].clientY;
                panStartX = lbPanX;
                panStartY = lbPanY;
            }
        }, { passive: true });

        window.addEventListener('touchmove', function (e) {
            if (!isDraggingLb || e.touches.length !== 1) return;
            const zComp = currentAntiZoomComp || 1;
            lbPanX = panStartX + (e.touches[0].clientX - dragStartX) / zComp;
            lbPanY = panStartY + (e.touches[0].clientY - dragStartY) / zComp;
            applyEnhancedLightboxTransform();
        }, { passive: true });

        window.addEventListener('touchend', function () {
            isDraggingLb = false;
        });

        img.addEventListener('dblclick', function (e) {
            e.preventDefault();
            e.stopPropagation();
            resetLightboxPanAndZoom();
        });

        const lbModal = document.getElementById('lightboxModal');
        if (lbModal) {
            lbModal.addEventListener('click', function (e) {
                const btn = e.target.closest('[data-action]');
                if (!btn) return;
                const act = btn.dataset.action;
                if (act === 'lb-zoom-in') {
                    e.stopImmediatePropagation();
                    lbCurrentScale = Math.min(5, +(lbCurrentScale + 0.35).toFixed(2));
                    applyEnhancedLightboxTransform();
                } else if (act === 'lb-zoom-out') {
                    e.stopImmediatePropagation();
                    lbCurrentScale = Math.max(0.5, +(lbCurrentScale - 0.35).toFixed(2));
                    if (lbCurrentScale <= 1.02) { lbPanX = 0; lbPanY = 0; }
                    applyEnhancedLightboxTransform();
                } else if (act === 'lb-zoom-reset') {
                    e.stopImmediatePropagation();
                    resetLightboxPanAndZoom();
                } else if (act === 'lb-prev-img' || act === 'lb-next-img') {
                    setTimeout(resetLightboxPanAndZoom, 10);
                }
            }, true);

            const lbObs = new MutationObserver(function () {
                if (!lbModal.classList.contains('hidden')) {
                    resetLightboxPanAndZoom();
                }
            });
            lbObs.observe(lbModal, { attributes: true, attributeFilter: ['class'] });
        }
    }

    /* ------------------------------------------------------------------------
       8. РОЗУМНЕ ПОРІВНЯННЯ ІГОР ТА МОДЕРНІЗАЦІЯ МОДАЛКИ "ДОДАТИ ЗАВДАННЯ"
       ------------------------------------------------------------------------ */
    function normalizeUrlKey(rawUrl) {
        let u = VLB.cleanPathQuotes(rawUrl || '')
            .replace(/[\u200B-\u200D\uFEFF]/g, '')
            .trim();
        if (!u) return '';

        for (let i = 0; i < 2; i++) {
            try {
                const dec = decodeURIComponent(u);
                if (dec === u) break;
                u = dec;
            } catch (e) {
                break;
            }
        }

        u = u.toLowerCase().trim();

        if (u.indexOf('file://') === 0) {
            u = u.replace(/^file:\/*/, '');
        }
        if (u.length > 3 && u.charAt(1) === ':' && (u.charAt(2) === BS || u.charAt(2) === '/')) {
            return 'local_rel:' + u.slice(2).replace(/\//g, BS).replace(/[\\]+/g, BS).replace(/[\\]+$/, '');
        }

        const wwMatch = u.match(/wordwall\.net\/(?:[a-z]{2}\/)?(?:resource|play)\/(\d+)/);
        if (wwMatch) {
            return 'wordwall:' + wwMatch[1];
        }

        u = u.replace(/^https?:\/\//, '').replace(/^www\./, '');
        u = u.replace(/\/index\.html?([?#]|$)/, '$1');
        u = u.replace(/[\\/]+$/, '');
        return 'url:' + u;
    }

    function getCardMatchSignatures(card) {
        if (!card) return [];
        const sigs = [];
        const urlKey = normalizeUrlKey(card.url);
        if (urlKey) sigs.push(urlKey);

        const cleanTitle = (card.title || '').trim().toLowerCase();
        if (cleanTitle && cleanTitle.length >= 3) {
            sigs.push('title:' + cleanTitle);
        }

        if (card.textContent && String(card.textContent).trim().length >= 5) {
            sigs.push('text:' + String(card.textContent).trim().slice(0, 80).toLowerCase());
        }

        if (!urlKey) {
            const mKey = card.mediaId || card.id;
            if (mKey) sigs.push('media:' + mKey);
            if (card.image && card.image.length > 120) {
                sigs.push('img:' + card.image.length + ':' + card.image.slice(-80));
            }
        }
        return sigs;
    }

    function doCardsMatch(cardA, cardB) {
        if (!cardA || !cardB) return false;
        const urlA = normalizeUrlKey(cardA.url);
        const urlB = normalizeUrlKey(cardB.url);
        if (urlA && urlB) {
            return urlA === urlB;
        }
        if ((urlA && !urlB) || (!urlA && urlB)) {
            return false;
        }
        const sigsA = getCardMatchSignatures(cardA);
        const sigsB = getCardMatchSignatures(cardB);
        if (sigsA.length === 0 || sigsB.length === 0) return false;
        for (let i = 0; i < sigsA.length; i++) {
            if (sigsB.indexOf(sigsA[i]) !== -1) return true;
        }
        return false;
    }

    function isStudentBoard(boardId) {
        const state = VLB.getState();
        if (!state || !boardId) return false;
        if (boardId === 'b_root_students' || boardId === 'b_root_topics') return false;

        const path = VLB.getBoardBreadcrumbPath(boardId);
        if (!path || path.length === 0) return false;

        const rootBoard = path[0];
        if (rootBoard.id === 'b_root_students') return true;
        if (rootBoard.id === 'b_root_topics') return false;

        const rootName = (rootBoard.name || '').toLowerCase();
        if (rootName.indexOf('тем') !== -1) return false;
        return true;
    }

    function findCardOccurrencesEverywhere(referenceCard, excludeCardId) {
        const state = VLB.getState();
        const studentHits = [];
        const currentBoardHits = [];
        const allHits = [];

        if (!state || !Array.isArray(state.boards)) {
            return { studentHits: studentHits, currentBoardHits: currentBoardHits, allHits: allHits };
        }

        state.boards.forEach(function (board) {
            const isStud = isStudentBoard(board.id);
            const fullBoardName = VLB.getBoardFullTitle(board.id);
            (board.lessons || []).forEach(function (lesson) {
                (lesson.cards || []).forEach(function (c) {
                    if (excludeCardId && c.id === excludeCardId) return;
                    if (doCardsMatch(referenceCard, c)) {
                        const hit = {
                            boardId: board.id,
                            boardName: board.name,
                            boardFullTitle: fullBoardName,
                            isStudent: isStud,
                            lessonId: lesson.id,
                            lessonNumber: lesson.number || 'Урок',
                            lessonTitle: lesson.title || '',
                            lessonDate: lesson.date || '',
                            cardId: c.id,
                            cardTitle: c.title || '',
                            cardUrl: c.url || '',
                            cardImage: c.image || ''
                        };
                        allHits.push(hit);
                        if (isStud) studentHits.push(hit);
                        if (board.id === state.activeBoardId) currentBoardHits.push(hit);
                    }
                });
            });
        });

        return {
            studentHits: studentHits,
            currentBoardHits: currentBoardHits,
            allHits: allHits
        };
    }

    function setupCardModalModesAndCatalog() {
        const cardModal = document.getElementById('cardModal');
        if (!cardModal || document.getElementById('vlbModalModeBar')) return;

        const modalDialogBox = cardModal.firstElementChild;
        const scrollContainer = cardModal.querySelector('div.p-5.space-y-4');
        const lessonSelectBox = scrollContainer ? scrollContainer.firstElementChild : null;
        if (!scrollContainer || !lessonSelectBox) return;

        const standardFieldsWrap = document.createElement('div');
        standardFieldsWrap.id = 'vlbModalStandardPane';
        standardFieldsWrap.className = 'space-y-4';

        while (lessonSelectBox.nextSibling) {
            standardFieldsWrap.appendChild(lessonSelectBox.nextSibling);
        }

        const modeBar = document.createElement('div');
        modeBar.id = 'vlbModalModeBar';
        modeBar.className = 'grid grid-cols-1 sm:grid-cols-3 gap-1.5 bg-gray-950 p-1.5 rounded-xl border border-gray-800';
        modeBar.innerHTML =
            '<button type="button" data-vlb-modal-mode="standard" class="py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5">' +
                '<span>🖼️</span><span>Скріншот / Посилання</span>' +
            '</button>' +
            '<button type="button" data-vlb-modal-mode="text" class="py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5">' +
                '<span>📝</span><span>Текстове завдання</span>' +
            '</button>' +
            '<button type="button" data-vlb-modal-mode="catalog" class="py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5">' +
                '<span>📚</span><span>З бази тем / уроків</span>' +
            '</button>';

        const textPane = document.createElement('div');
        textPane.id = 'vlbModalTextPane';
        textPane.className = 'hidden space-y-3.5 bg-gray-900/60 border border-amber-500/30 rounded-xl p-4';
        textPane.innerHTML =
            '<div>' +
                '<label class="block text-xs font-bold uppercase tracking-wider text-amber-300 mb-1">1. Заголовок текстового завдання (необов\'язково):</label>' +
                '<input id="vlbTextCardTitleInput" type="text" placeholder="Напр.: Слова для читання, Задача №3, Словниковий диктант..." ' +
                    'class="w-full bg-gray-950 border border-gray-700 focus:border-amber-500 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white focus:outline-none">' +
            '</div>' +
            '<div>' +
                '<label class="block text-xs font-bold uppercase tracking-wider text-amber-300 mb-1">2. Текст завдання (напишіть або вставте через Ctrl + V):</label>' +
                '<textarea id="vlbTextCardContentInput" rows="7" placeholder="Введіть або вставте сюди текст завдання..." ' +
                    'class="w-full bg-gray-950 border border-gray-700 focus:border-amber-500 rounded-xl p-3.5 text-sm text-white focus:outline-none leading-relaxed"></textarea>' +
            '</div>' +
            '<div class="flex items-center justify-between flex-wrap gap-2 pt-1">' +
                '<span class="text-xs text-gray-400 font-medium">Колір обкладинки картки:</span>' +
                '<div id="vlbTextThemePicker" class="flex items-center gap-2">' +
                    '<button type="button" data-text-theme="amber" class="px-3 py-1 rounded-lg text-xs font-bold bg-amber-700 text-white ring-2 ring-white cursor-pointer">🟠 Бурштинова</button>' +
                    '<button type="button" data-text-theme="emerald" class="px-3 py-1 rounded-lg text-xs font-bold bg-emerald-800 text-emerald-100 cursor-pointer">🟢 Смарагдова</button>' +
                    '<button type="button" data-text-theme="indigo" class="px-3 py-1 rounded-lg text-xs font-bold bg-indigo-800 text-indigo-100 cursor-pointer">🔵 Індиго</button>' +
                    '<button type="button" data-text-theme="rose" class="px-3 py-1 rounded-lg text-xs font-bold bg-rose-800 text-rose-100 cursor-pointer">🔴 Малинова</button>' +
                '</div>' +
            '</div>';

        const catalogPane = document.createElement('div');
        catalogPane.id = 'vlbModalCatalogPane';
        catalogPane.className = 'hidden space-y-3';
        catalogPane.innerHTML =
            '<div class="bg-gray-900 border border-gray-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">' +
                '<div class="relative flex-1 min-w-[200px]">' +
                    '<input id="vlbCatalogSearchInput" type="text" placeholder="🔍 Швидкий пошук гри по всіх темах або за назвою..." ' +
                        'class="w-full bg-gray-950 border border-gray-700 focus:border-indigo-500 rounded-xl pl-3 pr-8 py-1.5 text-xs sm:text-sm text-white focus:outline-none">' +
                '</div>' +
                '<div class="flex items-center gap-1 flex-wrap text-[11px]" id="vlbCatalogTypeFilterBar">' +
                    '<button type="button" data-cat-type="all" class="px-2.5 py-1 rounded-lg font-bold bg-indigo-600 text-white cursor-pointer">Усі</button>' +
                    '<button type="button" data-cat-type="web" class="px-2 py-1 rounded-lg font-semibold bg-sky-950 text-sky-300 border border-sky-500/40 cursor-pointer">🌐 Сайт</button>' +
                    '<button type="button" data-cat-type="local" class="px-2 py-1 rounded-lg font-semibold bg-emerald-950 text-emerald-300 border border-emerald-500/40 cursor-pointer">💻 ПК</button>' +
                    '<button type="button" data-cat-type="pdf" class="px-2 py-1 rounded-lg font-semibold bg-rose-950 text-rose-300 border border-rose-500/40 cursor-pointer">📄 PDF</button>' +
                    '<button type="button" data-cat-type="gallery" class="px-2 py-1 rounded-lg font-semibold bg-purple-950 text-purple-300 border border-purple-500/40 cursor-pointer">🖥️ Картинки</button>' +
                    '<button type="button" data-cat-type="text" class="px-2 py-1 rounded-lg font-semibold bg-amber-950 text-amber-300 border border-amber-500/40 cursor-pointer">📝 Текст</button>' +
                '</div>' +
            '</div>' +
            '<div class="grid grid-cols-1 md:grid-cols-12 gap-3 min-h-[380px] max-h-[54vh]">' +
                '<div id="vlbCatalogFoldersList" class="md:col-span-4 bg-gray-950 border border-gray-800 rounded-xl p-2.5 overflow-y-auto space-y-1 max-h-[54vh]"></div>' +
                '<div id="vlbCatalogCardsArea" class="md:col-span-8 bg-gray-950 border border-gray-800 rounded-xl p-3 overflow-y-auto space-y-3 max-h-[54vh]"></div>' +
            '</div>';

        scrollContainer.appendChild(modeBar);
        scrollContainer.appendChild(standardFieldsWrap);
        scrollContainer.appendChild(textPane);
        scrollContainer.appendChild(catalogPane);

        modeBar.addEventListener('click', function (e) {
            const btn = e.target.closest('[data-vlb-modal-mode]');
            if (!btn) return;
            e.stopPropagation();
            switchCardModalMode(btn.dataset.vlbModalMode);
        });

        document.getElementById('vlbTextThemePicker').addEventListener('click', function (e) {
            const tBtn = e.target.closest('[data-text-theme]');
            if (!tBtn) return;
            selectedTextCardTheme = tBtn.dataset.textTheme;
            document.querySelectorAll('#vlbTextThemePicker [data-text-theme]').forEach(function (b) {
                if (b.dataset.textTheme === selectedTextCardTheme) {
                    b.classList.add('ring-2', 'ring-white');
                } else {
                    b.classList.remove('ring-2', 'ring-white');
                }
            });
        });

        document.getElementById('vlbCatalogSearchInput').addEventListener('input', function (e) {
            catalogSearchQuery = e.target.value || '';
            renderCatalogCardsArea();
        });

        document.getElementById('vlbCatalogTypeFilterBar').addEventListener('click', function (e) {
            const fBtn = e.target.closest('[data-cat-type]');
            if (!fBtn) return;
            catalogTypeFilter = fBtn.dataset.catType;
            document.querySelectorAll('#vlbCatalogTypeFilterBar [data-cat-type]').forEach(function (b) {
                if (b.dataset.catType === catalogTypeFilter) {
                    b.classList.add('ring-2', 'ring-white');
                } else {
                    b.classList.remove('ring-2', 'ring-white');
                }
            });
            renderCatalogCardsArea();
        });

        const saveMainBtn = cardModal.querySelector('[data-action="save-card-main"]');
        if (saveMainBtn) {
            saveMainBtn.addEventListener('click', function (e) {
                if (activeModalMode === 'text') {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    saveTextTaskFromModal();
                }
            }, true);
        }

        function switchCardModalMode(mode) {
            activeModalMode = mode;
            const saveBtn = cardModal.querySelector('[data-action="save-card-main"]');

            document.querySelectorAll('#vlbModalModeBar [data-vlb-modal-mode]').forEach(function (b) {
                const isAct = b.dataset.vlbModalMode === mode;
                b.className = isAct
                    ? 'py-2 px-3 rounded-lg text-xs font-extrabold bg-indigo-600 text-white shadow cursor-pointer flex items-center justify-center gap-1.5'
                    : 'py-2 px-3 rounded-lg text-xs font-semibold text-gray-400 hover:text-white hover:bg-gray-900 cursor-pointer flex items-center justify-center gap-1.5';
            });

            standardFieldsWrap.classList.toggle('hidden', mode !== 'standard');
            textPane.classList.toggle('hidden', mode !== 'text');
            catalogPane.classList.toggle('hidden', mode !== 'catalog');

            if (modalDialogBox) {
                if (mode === 'catalog') {
                    modalDialogBox.classList.remove('max-w-2xl');
                    modalDialogBox.classList.add('max-w-5xl');
                } else {
                    modalDialogBox.classList.remove('max-w-5xl');
                    modalDialogBox.classList.add('max-w-2xl');
                }
            }

            if (saveBtn) {
                saveBtn.classList.toggle('hidden', mode === 'catalog');
            }

            if (mode === 'text') {
                setTimeout(function () {
                    const ta = document.getElementById('vlbTextCardContentInput');
                    if (ta) ta.focus();
                }, 40);
            } else if (mode === 'catalog') {
                renderCatalogFoldersSidebar();
                renderCatalogCardsArea();
            }
        }

        window._vlbSwitchCardModalMode = switchCardModalMode;
    }

    function saveTextTaskFromModal() {
        const state = VLB.getState();
        const board = VLB.getBoardById(state.activeBoardId);
        if (!board) return;

        const selectedLessonId = document.getElementById('modalLessonSelect').value || state.activeLessonId;
        const targetLesson = (board.lessons || []).find(function (l) { return l.id === selectedLessonId; }) || board.lessons[0];
        if (!targetLesson) return;

        const title = (document.getElementById('vlbTextCardTitleInput').value || '').trim();
        const textContent = (document.getElementById('vlbTextCardContentInput').value || '').trim();

        if (!textContent) {
            VLB.showToast('Введіть або вставте текст завдання!', 'rose');
            return;
        }

        const thumbDataUrl = generateTextCardThumbnail(title, textContent, selectedTextCardTheme);

        if (currentEditingTextCardId) {
            const found = VLB.findLessonAndCard(selectedLessonId, currentEditingTextCardId);
            const cardObj = found && found.card ? found.card : null;
            if (cardObj) {
                cardObj.title = title;
                cardObj.textContent = textContent;
                cardObj.textBg = selectedTextCardTheme;
                cardObj.badge = 'text';
                cardObj.image = thumbDataUrl;
                cardObj.thumbReady = true;
            }
            currentEditingTextCardId = null;
            VLB.showToast('Текстове завдання оновлено!', 'emerald');
        } else {
            if (!Array.isArray(targetLesson.cards)) targetLesson.cards = [];
            targetLesson.cards.push({
                id: 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                title: title,
                url: '',
                badge: 'text',
                textContent: textContent,
                textBg: selectedTextCardTheme,
                image: thumbDataUrl,
                galleryCount: 1,
                thumbReady: true
            });
            VLB.showToast('Текстове завдання додано у «' + targetLesson.number + '»!', 'emerald');
        }

        document.getElementById('cardModal').classList.add('hidden');
        VLB.saveState();
        VLB.renderLessonsList();
    }

    /* ------------------------------------------------------------------------
       КАТАЛОГ ІГОР ІЗ ТЕМ / КАТЕГОРІЙ УСЕРЕДИНІ МОДАЛКИ ДОДАВАННЯ
       ------------------------------------------------------------------------ */
    function getCatalogBoardTreeOrdered() {
        const state = VLB.getState();
        if (!state || !Array.isArray(state.boards)) return [];

        const result = [];
        const visited = {};

        function walk(parentId, depth) {
            const children = VLB.getChildBoards(parentId);
            children.sort(function (a, b) {
                if (a.id === 'b_root_topics') return -1;
                if (b.id === 'b_root_topics') return 1;
                return 0;
            });
            children.forEach(function (ch) {
                if (visited[ch.id]) return;
                visited[ch.id] = true;
                const cardsTotal = (ch.lessons || []).reduce(function (s, l) {
                    return s + (l.cards ? l.cards.length : 0);
                }, 0);
                result.push({
                    board: ch,
                    depth: depth,
                    lessonsCount: (ch.lessons || []).length,
                    cardsCount: cardsTotal
                });
                walk(ch.id, depth + 1);
            });
        }

        walk(null, 0);
        return result;
    }

    function renderCatalogFoldersSidebar() {
        const listEl = document.getElementById('vlbCatalogFoldersList');
        if (!listEl) return;

        const tree = getCatalogBoardTreeOrdered();
        const state = VLB.getState();

        if (!catalogSelectedBoardId || !VLB.getBoardById(catalogSelectedBoardId)) {
            const firstTopicWithCards = tree.find(function (item) {
                return item.cardsCount > 0 && !isStudentBoard(item.board.id) && item.board.id !== state.activeBoardId;
            }) || tree.find(function (item) { return item.cardsCount > 0; });
            if (firstTopicWithCards) {
                catalogSelectedBoardId = firstTopicWithCards.board.id;
            }
        }

        let html = '<div class="text-[11px] font-bold uppercase tracking-wider text-indigo-300 px-2 py-1">📂 Оберіть тему або папку:</div>';
        tree.forEach(function (item) {
            const b = item.board;
            const isSelected = b.id === catalogSelectedBoardId && !catalogSearchQuery.trim();
            const indentPx = Math.min(item.depth * 12, 48);
            const isRootGroup = item.depth === 0 && item.cardsCount === 0;

            if (isRootGroup) {
                html += '<div class="px-2 pt-2 pb-1 text-[11px] font-extrabold text-amber-300 uppercase tracking-wider border-t border-gray-800/80 mt-1">' +
                    VLB.escapeHtml(b.name) + '</div>';
                return;
            }

            html +=
                '<button type="button" data-cat-board-id="' + b.id + '" style="padding-left:' + (10 + indentPx) + 'px" ' +
                    'class="w-full text-left py-1.5 pr-2.5 rounded-lg text-xs font-semibold transition flex items-center justify-between gap-1.5 cursor-pointer ' +
                    (isSelected ? 'bg-indigo-600 text-white shadow' : 'text-gray-300 hover:bg-gray-900 hover:text-white') + '">' +
                    '<span class="truncate">📁 ' + VLB.escapeHtml(b.name) + '</span>' +
                    (item.cardsCount > 0
                        ? '<span class="px-1.5 py-0.2 rounded-full text-[10px] font-bold ' + (isSelected ? 'bg-indigo-800 text-indigo-100' : 'bg-gray-800 text-gray-400') + '">' + item.cardsCount + '</span>'
                        : '') +
                '</button>';
        });

        listEl.innerHTML = html;

        listEl.onclick = function (e) {
            const btn = e.target.closest('[data-cat-board-id]');
            if (!btn) return;
            catalogSelectedBoardId = btn.dataset.catBoardId;
            const searchInp = document.getElementById('vlbCatalogSearchInput');
            if (searchInp && searchInp.value.trim()) {
                catalogSearchQuery = '';
                searchInp.value = '';
            }
            renderCatalogFoldersSidebar();
            renderCatalogCardsArea();
        };
    }

    function renderCatalogCardsArea() {
        const area = document.getElementById('vlbCatalogCardsArea');
        if (!area) return;

        const state = VLB.getState();
        const activeStudentBoard = VLB.getBoardById(state.activeBoardId);
        const targetLessonId = document.getElementById('modalLessonSelect')
            ? document.getElementById('modalLessonSelect').value
            : state.activeLessonId;

        const q = (catalogSearchQuery || '').trim().toLowerCase();
        let boardsToShow = [];

        if (q) {
            boardsToShow = state.boards || [];
        } else {
            const selB = VLB.getBoardById(catalogSelectedBoardId);
            if (selB) {
                boardsToShow = [selB];
                const subChildren = VLB.getChildBoards(selB.id);
                subChildren.forEach(function (sc) { boardsToShow.push(sc); });
            }
        }

        const lessonBlocksHtml = [];

        boardsToShow.forEach(function (b) {
            const fullBTitle = VLB.getBoardFullTitle(b.id);
            (b.lessons || []).forEach(function (lesson) {
                const matchingCards = (lesson.cards || []).filter(function (c) {
                    const cType = isTextTaskCard(c) ? 'text' : VLB.classifyCard(c);
                    if (catalogTypeFilter !== 'all' && cType !== catalogTypeFilter) return false;
                    if (!q) return true;
                    const hay = ((b.name || '') + ' ' + (lesson.number || '') + ' ' + (lesson.title || '') + ' ' + (c.title || '') + ' ' + (c.url || '') + ' ' + (c.textContent || '')).toLowerCase();
                    return hay.indexOf(q) !== -1;
                });

                if (matchingCards.length === 0) return;

                let cardsGridHtml = '<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 pt-1">';
                matchingCards.forEach(function (card) {
                    const isTxt = isTextTaskCard(card);
                    const cType = isTxt ? 'text' : VLB.classifyCard(card);
                    const galCount = VLB.getCardGalleryCount(card);
                    const fInfo = isTxt
                        ? { frameClass: 'frame-text', badgeText: '📝 Текст', badgeClass: 'bg-amber-500 text-gray-950' }
                        : VLB.getFrameInfo(cType, galCount);

                    const occ = findCardOccurrencesEverywhere(card, null);
                    const alreadyInThisBoard = occ.currentBoardHits;
                    const alreadyBadgeHtml = alreadyInThisBoard.length > 0
                        ? '<span class="absolute top-1 left-1 z-20 px-1.5 py-0.5 rounded bg-amber-500 text-gray-950 font-extrabold text-[9px] shadow">⚠️ Вже є (' + VLB.escapeHtml(alreadyInThisBoard[0].lessonNumber) + ')</span>'
                        : '';

                    const labelText = card.title || (card.url ? card.url.split(BS).pop().split('/').pop() : (isTxt ? 'Текстове завдання' : 'Завдання'));

                    cardsGridHtml +=
                        '<div data-cat-card-wrap="1" class="bg-gray-900 border border-gray-800 hover:border-indigo-500 rounded-xl p-1.5 flex flex-col justify-between gap-1.5 transition shadow">' +
                            '<div data-cat-pick-lesson="' + lesson.id + '" data-cat-pick-card="' + card.id + '" ' +
                                'title="Клікніть, щоб одразу додати це завдання у поточний урок" ' +
                                'class="relative h-24 w-full rounded-lg bg-gray-950 overflow-hidden cursor-pointer flex items-center justify-center ' + fInfo.frameClass + '">' +
                                '<img src="' + (card.image || '') + '" loading="lazy" class="h-full w-auto max-w-full object-contain pointer-events-none">' +
                                alreadyBadgeHtml +
                                '<span class="absolute bottom-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-bold ' + fInfo.badgeClass + '">' + fInfo.badgeText + '</span>' +
                                '<button type="button" data-cat-zoom-lesson="' + lesson.id + '" data-cat-zoom-card="' + card.id + '" ' +
                                    'title="Збільшити для перегляду" ' +
                                    'class="absolute top-1 right-1 z-20 w-6 h-6 rounded bg-gray-950/90 hover:bg-amber-500 text-amber-300 hover:text-gray-950 text-xs flex items-center justify-center cursor-pointer">🔍</button>' +
                            '</div>' +
                            '<div class="flex items-center justify-between gap-1 px-0.5">' +
                                '<div class="text-[11px] text-gray-300 font-medium truncate" title="' + VLB.escapeHtml(labelText) + '">' + VLB.escapeHtml(labelText) + '</div>' +
                                '<button type="button" data-cat-pick-lesson="' + lesson.id + '" data-cat-pick-card="' + card.id + '" ' +
                                    'class="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-emerald-600 text-white text-[10px] font-bold shrink-0 cursor-pointer transition">+ В урок</button>' +
                            '</div>' +
                        '</div>';
                });
                cardsGridHtml += '</div>';

                lessonBlocksHtml.push(
                    '<div class="bg-gray-900/50 border border-gray-800/90 rounded-xl p-3 space-y-2">' +
                        '<div class="flex items-center justify-between gap-2 border-b border-gray-800 pb-1.5">' +
                            '<div class="flex items-center gap-2 flex-wrap">' +
                                '<span class="text-xs font-extrabold text-indigo-300">📂 ' + VLB.escapeHtml(fullBTitle) + '</span>' +
                                '<span class="px-2 py-0.5 rounded bg-indigo-600/25 text-indigo-200 font-bold text-xs">' + VLB.escapeHtml(lesson.number) + '</span>' +
                                (lesson.title ? '<span class="text-xs text-gray-400">' + VLB.escapeHtml(lesson.title) + '</span>' : '') +
                            '</div>' +
                            '<span class="text-[11px] text-gray-500">' + matchingCards.length + ' шт.</span>' +
                        '</div>' +
                        cardsGridHtml +
                    '</div>'
                );
            });
        });

        if (lessonBlocksHtml.length === 0) {
            area.innerHTML =
                '<div class="h-full flex flex-col items-center justify-center text-center py-14 text-gray-400 space-y-2">' +
                    '<div class="text-3xl">🗂️</div>' +
                    '<div class="text-xs sm:text-sm font-semibold">У вибраній папці поки немає карток або за запитом нічого не знайдено</div>' +
                    '<div class="text-[11px] text-gray-500">Оберіть іншу тему ліворуч або введіть назву гри у поле пошуку вище</div>' +
                '</div>';
        } else {
            area.innerHTML =
                '<div class="text-[11px] text-emerald-300 bg-emerald-950/40 border border-emerald-700/40 rounded-lg px-3 py-1.5 flex items-center justify-between">' +
                    '<span>💡 Клікніть по картинці або кнопці <b>«+ В урок»</b> — і завдання миттєво додасться у вибраний урок (' + VLB.escapeHtml(activeStudentBoard ? activeStudentBoard.name : '') + ')!</span>' +
                '</div>' +
                lessonBlocksHtml.join('');
        }

        area.onclick = function (e) {
            const zoomBtn = e.target.closest('[data-cat-zoom-card]');
            if (zoomBtn) {
                e.stopPropagation();
                const lId = zoomBtn.dataset.catZoomLesson;
                const cId = zoomBtn.dataset.catZoomCard;
                const found = VLB.findLessonAndCard(lId, cId);
                if (found && found.card && isTextTaskCard(found.card)) {
                    openTextCardReaderModal(lId, cId);
                } else {
                    VLB.openLightbox(lId, cId);
                }
                return;
            }

            const pickEl = e.target.closest('[data-cat-pick-card]');
            if (pickEl) {
                e.stopPropagation();
                const fromLessonId = pickEl.dataset.catPickLesson;
                const fromCardId = pickEl.dataset.catPickCard;
                const destLessonId = document.getElementById('modalLessonSelect').value || targetLessonId;

                const srcFound = VLB.findLessonAndCard(fromLessonId, fromCardId);
                if (!srcFound || !srcFound.card) return;

                if (isTextTaskCard(srcFound.card)) {
                    const destFound = VLB.findLessonAndCard(destLessonId, null);
                    if (destFound && destFound.lesson) {
                        if (!Array.isArray(destFound.lesson.cards)) destFound.lesson.cards = [];
                        destFound.lesson.cards.push({
                            id: 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                            title: srcFound.card.title || '',
                            url: '',
                            badge: 'text',
                            textContent: srcFound.card.textContent,
                            textBg: srcFound.card.textBg || 'amber',
                            image: srcFound.card.image,
                            galleryCount: 1,
                            thumbReady: true
                        });
                        VLB.saveState();
                        VLB.renderLessonsList();
                        VLB.showToast('Текстове завдання додано в урок!', 'emerald');
                    }
                } else {
                    VLB.moveOrCopyCardBetweenLessons(fromLessonId, fromCardId, destLessonId, null, true);
                }

                const cardWrapper = pickEl.closest('[data-cat-card-wrap]');
                if (cardWrapper) {
                    const btn = cardWrapper.querySelector('button[data-cat-pick-card]');
                    if (btn) {
                        btn.textContent = '✓ Додано!';
                        btn.className = 'px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-extrabold shrink-0 cursor-pointer';
                    }
                }
            }
        };
    }

    /* ------------------------------------------------------------------------
       9. ПРИКРАШАННЯ КАРТОК У РЯДКАХ УРОКІВ + КНОПКИ ⏭️, 📤, 👥 + ШВИДКІ КНОПКИ
       ------------------------------------------------------------------------ */
    function decorateRenderedCardsAndRows() {
        const state = VLB.getState();
        const currentBoard = VLB.getBoardById(state.activeBoardId);
        const inStudBoard = currentBoard && isStudentBoard(currentBoard.id);

        // 1) Повноцінний міні-календар на місяць у кожному уроці
        decorateLessonMiniCalendars();

        // 2) Підтримуємо обраний користувачем розмір ігор
        if (document.documentElement.style.getPropertyValue('--thumb-h') !== (gamesThumbHeight + 'px')) {
            document.documentElement.style.setProperty('--thumb-h', gamesThumbHeight + 'px');
        }

        // 3) Швидкі кнопки "+ 📚 З бази" та "+ 📝 Текст"
        const addBtns = document.querySelectorAll('#lessonsContainer button[data-action="open-add-card"]');
        addBtns.forEach(function (addBtn) {
            if (addBtn.dataset.quickBtnsInjected === '1') return;
            addBtn.dataset.quickBtnsInjected = '1';
            const lessonId = addBtn.dataset.lessonId;

            const quickWrap = document.createElement('div');
            quickWrap.className = 'flex flex-col gap-1 shrink-0';
            quickWrap.style.height = 'var(--thumb-h)';
            quickWrap.innerHTML =
                '<button type="button" data-addon-action="quick-open-catalog" data-lesson-id="' + lessonId + '" ' +
                    'title="Швидко обрати гру зі списку ваших Тем та уроків (з мініатюрами)" ' +
                    'class="flex-1 px-2.5 rounded-xl border border-dashed border-indigo-500/60 hover:border-indigo-400 bg-indigo-950/30 hover:bg-indigo-900/50 text-indigo-300 hover:text-white text-[10px] font-bold flex items-center justify-center gap-1 transition cursor-pointer">' +
                    '<span>📚</span><span>З бази</span>' +
                '</button>' +
                '<button type="button" data-addon-action="quick-open-text" data-lesson-id="' + lessonId + '" ' +
                    'title="Додати окреме текстове завдання (написати або вставити текст)" ' +
                    'class="flex-1 px-2.5 rounded-xl border border-dashed border-amber-500/60 hover:border-amber-400 bg-amber-950/25 hover:bg-amber-900/45 text-amber-300 hover:text-white text-[10px] font-bold flex items-center justify-center gap-1 transition cursor-pointer">' +
                    '<span>📝</span><span>Текст</span>' +
                '</button>';

            addBtn.parentNode.appendChild(quickWrap);
        });

        // 4) Декорування кожної картки (рамка тексту, компактний перенос кнопок, ⏭️, 📤, 👥, бейджі)
        const cards = document.querySelectorAll('#lessonsContainer .card-thumb-box[data-card-id]');
        cards.forEach(function (cardEl) {
            const lessonId = cardEl.dataset.lessonId;
            const cardId = cardEl.dataset.cardId;
            const found = VLB.findLessonAndCard(lessonId, cardId);
            if (!found || !found.card) return;
            const card = found.card;

            const actionBar = cardEl.querySelector('div.absolute.top-1.right-1');
            if (actionBar) {
                actionBar.classList.add('vlb-card-actionbar');

                // Кнопка історії (👥)
                if (!actionBar.querySelector('[data-addon-action="open-card-history"]')) {
                    const histBtn = document.createElement('button');
                    histBtn.type = 'button';
                    histBtn.dataset.addonAction = 'open-card-history';
                    histBtn.dataset.lessonId = lessonId;
                    histBtn.dataset.cardId = cardId;
                    histBtn.title = 'Подивитися, кому з учнів і коли вже давали це завдання';
                    histBtn.className = 'w-6 h-6 rounded flex items-center justify-center text-emerald-300 hover:bg-emerald-600 hover:text-white text-xs cursor-pointer';
                    histBtn.textContent = '👥';
                    actionBar.insertBefore(histBtn, actionBar.firstChild);
                }

                // Кнопка масового додавання учням (📤)
                if (!actionBar.querySelector('[data-addon-action="open-bulk-assign"]')) {
                    const bulkBtn = document.createElement('button');
                    bulkBtn.type = 'button';
                    bulkBtn.dataset.addonAction = 'open-bulk-assign';
                    bulkBtn.dataset.lessonId = lessonId;
                    bulkBtn.dataset.cardId = cardId;
                    bulkBtn.title = 'Масово додати іншим учням галочками в кінець останнього уроку (або правий клік по картці)';
                    bulkBtn.className = 'w-6 h-6 rounded flex items-center justify-center text-amber-300 hover:bg-indigo-600 hover:text-white text-xs cursor-pointer';
                    bulkBtn.textContent = '📤';
                    actionBar.insertBefore(bulkBtn, actionBar.firstChild);
                }

                // Кнопка перенесення в наступний урок (⏭️) — для ВСІХ карток (сайт, ПК, PDF, картинки, текст)
                if (!actionBar.querySelector('[data-addon-action="move-to-next-lesson"]')) {
                    const nextBtn = document.createElement('button');
                    nextBtn.type = 'button';
                    nextBtn.dataset.addonAction = 'move-to-next-lesson';
                    nextBtn.dataset.lessonId = lessonId;
                    nextBtn.dataset.cardId = cardId;
                    nextBtn.title = 'Перенести в наступний урок у кінець списку (якщо наступного немає — створить автоматично)';
                    nextBtn.className = 'w-6 h-6 rounded flex items-center justify-center text-sky-300 hover:bg-sky-600 hover:text-white text-xs cursor-pointer';
                    nextBtn.textContent = '⏭️';
                    actionBar.insertBefore(nextBtn, actionBar.firstChild);
                }
            }

            if (cardEl.dataset.historyDecorated === '1') return;
            cardEl.dataset.historyDecorated = '1';

            if (cardEl.title && cardEl.title.indexOf('Правий клік') === -1) {
                cardEl.title += '\nПравий клік — масово додати іншим учням (галочками)';
            }

            if (isTextTaskCard(card)) {
                cardEl.classList.remove('frame-web', 'frame-local', 'frame-pdf', 'frame-gallery');
                cardEl.classList.add('frame-text');
                const bottomBadge = cardEl.querySelector('span.absolute.bottom-1.left-1');
                if (bottomBadge) {
                    bottomBadge.textContent = '📝 Текст';
                    bottomBadge.className = 'absolute bottom-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-amber-500 text-gray-950 shadow pointer-events-none';
                }
            }

            const occ = findCardOccurrencesEverywhere(card, null);

            if (!inStudBoard && occ.studentHits.length > 0) {
                const uniqueStudents = {};
                occ.studentHits.forEach(function (h) { uniqueStudents[h.boardName] = true; });
                const studNames = Object.keys(uniqueStudents);

                const pill = document.createElement('button');
                pill.type = 'button';
                pill.dataset.addonAction = 'open-card-history';
                pill.dataset.lessonId = lessonId;
                pill.dataset.cardId = cardId;
                pill.title = 'Вже призначали учням: ' + studNames.join(', ');
                pill.className = 'absolute top-1 left-1 z-20 px-1.5 py-0.5 rounded bg-purple-900/90 hover:bg-purple-600 text-purple-100 border border-purple-400/60 text-[9px] font-extrabold shadow cursor-pointer transition';
                pill.textContent = '👥 ' + studNames.length + ' уч.';
                cardEl.appendChild(pill);
            }

            if (inStudBoard && occ.currentBoardHits.length > 1) {
                const repeatPill = document.createElement('button');
                repeatPill.type = 'button';
                repeatPill.dataset.addonAction = 'open-card-history';
                repeatPill.dataset.lessonId = lessonId;
                repeatPill.dataset.cardId = cardId;
                repeatPill.title = 'Це завдання вже давалося цьому учню у декількох уроках (' + occ.currentBoardHits.length + ' раз.)';
                repeatPill.className = 'absolute top-1 left-1 z-20 px-1.5 py-0.5 rounded bg-amber-600/95 hover:bg-amber-500 text-gray-950 border border-amber-300 text-[9px] font-extrabold shadow cursor-pointer transition';
                repeatPill.textContent = '🔄 ' + occ.currentBoardHits.length + 'x';
                cardEl.appendChild(repeatPill);
            }
        });
    }

    /* ------------------------------------------------------------------------
       10. ПЕРЕХІД ДО УРОКУ, ІСТОРІЯ ГРИ (👥) ТА МАПА КАРТИНОК (🖼️)
       ------------------------------------------------------------------------ */
    function jumpToBoardLessonCard(boardId, lessonId, cardId) {
        const state = VLB.getState();
        if (!state) return;

        topicMapModeActive = false;
        state.activeBoardId = boardId;
        if (lessonId) state.activeLessonId = lessonId;
        VLB.renderApp();
        renderTopicVisualMapIfActive();
        updateAllMapButtonsUI();

        setTimeout(function () {
            if (lessonId) {
                const rowEl = document.querySelector('#lessonsContainer section[data-lesson-id="' + lessonId + '"]');
                if (rowEl) {
                    rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    rowEl.style.transition = 'box-shadow 0.3s ease';
                    rowEl.style.boxShadow = '0 0 0 3px #f59e0b, 0 0 25px rgba(245, 158, 11, 0.45)';
                    setTimeout(function () { rowEl.style.boxShadow = ''; }, 2600);
                }
            }
            if (cardId) {
                const cardEl = document.querySelector('#lessonsContainer .card-thumb-box[data-card-id="' + cardId + '"]');
                if (cardEl) {
                    cardEl.style.outline = '4px solid #fbbf24';
                    cardEl.style.transform = 'scale(1.06)';
                    setTimeout(function () {
                        cardEl.style.outline = '';
                        cardEl.style.transform = '';
                    }, 3000);
                }
            }
        }, 160);
    }

    function openBoardLessonInNewWindow(boardId, lessonId, cardId) {
        const baseUrl = window.location.href.split('#')[0];
        const targetUrl = baseUrl + '#board=' + encodeURIComponent(boardId || '') +
            '&lesson=' + encodeURIComponent(lessonId || '') +
            '&card=' + encodeURIComponent(cardId || '');
        const win = window.open(targetUrl, '_blank');
        if (!win) {
            jumpToBoardLessonCard(boardId, lessonId, cardId);
        }
    }

    let pendingHashParams = null;
    function parseInitialHash() {
        const hash = window.location.hash || '';
        if (hash.indexOf('board=') === -1) return;
        const params = {};
        hash.replace(/^#/, '').split('&').forEach(function (pair) {
            const parts = pair.split('=');
            if (parts.length === 2) params[parts[0]] = decodeURIComponent(parts[1]);
        });
        if (params.board) pendingHashParams = params;
    }
    parseInitialHash();

    function tryApplyPendingHash() {
        if (!pendingHashParams || !pendingHashParams.board) return;
        const targetBoard = VLB.getBoardById(pendingHashParams.board);
        if (targetBoard) {
            const b = pendingHashParams.board;
            const l = pendingHashParams.lesson || null;
            const c = pendingHashParams.card || null;
            pendingHashParams = null;
            if (window.history && window.history.replaceState) {
                window.history.replaceState(null, '', window.location.pathname + window.location.search);
            }
            jumpToBoardLessonCard(b, l, c);
        }
    }

    function toggleTopicMapMode() {
        topicMapModeActive = !topicMapModeActive;
        updateAllMapButtonsUI();
        renderTopicVisualMapIfActive();
    }

    function updateAllMapButtonsUI() {
        const headerBtn = document.getElementById('headerTopicMapBtn');
        if (headerBtn) {
            headerBtn.className = topicMapModeActive
                ? 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-extrabold bg-purple-600 text-white border border-purple-400 shadow-lg transition cursor-pointer'
                : 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-purple-950/70 hover:bg-purple-900/80 text-purple-300 border border-purple-700/60 transition cursor-pointer';
            headerBtn.innerHTML = topicMapModeActive
                ? '<span>📁</span><span class="hidden md:inline">Сховати мапу</span>'
                : '<span>🖼️</span><span class="hidden md:inline">Мапа картинок</span>';
        }

        const subBtn = document.getElementById('toggleTopicMapModeBtn');
        if (subBtn) {
            subBtn.className = topicMapModeActive
                ? 'px-3.5 py-1.5 rounded-xl text-xs font-extrabold bg-purple-600 text-white shadow-lg border border-purple-400 cursor-pointer transition flex items-center gap-1.5'
                : 'px-3.5 py-1.5 rounded-xl text-xs font-bold bg-indigo-950/80 hover:bg-purple-700 text-indigo-200 hover:text-white border border-indigo-500/60 cursor-pointer transition flex items-center gap-1.5';
            subBtn.innerHTML = topicMapModeActive
                ? '<span>📁</span><span>Сховати мапу картинок</span>'
                : '<span>🖼️</span><span>Показати всю гілку в картинках (Мапа теми)</span>';
        }
    }

    function injectAddonUIElements() {
        const searchInput = document.getElementById('searchInput');
        if (searchInput && searchInput.parentElement && !document.getElementById('quickHistoryCheckBtn')) {
            const btnCheck = document.createElement('button');
            btnCheck.type = 'button';
            btnCheck.id = 'quickHistoryCheckBtn';
            btnCheck.title = 'Швидко перевірити, чи давали ви певну гру цьому учню або всім іншим учням';
            btnCheck.className = 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/50 transition cursor-pointer';
            btnCheck.innerHTML = '<span>🔎</span><span class="hidden md:inline">Чи давала гру?</span>';
            btnCheck.addEventListener('click', function (e) {
                e.stopPropagation();
                openQuickGameLookupModal();
            });

            const btnMap = document.createElement('button');
            btnMap.type = 'button';
            btnMap.id = 'headerTopicMapBtn';
            btnMap.title = 'Показати або сховати всі картинки з усіх вкладених піддошок по уроках';
            btnMap.addEventListener('click', function (e) {
                e.stopPropagation();
                toggleTopicMapMode();
            });

            searchInput.parentElement.parentNode.insertBefore(btnMap, searchInput.parentElement.nextSibling);
            searchInput.parentElement.parentNode.insertBefore(btnCheck, searchInput.parentElement.nextSibling);
            updateAllMapButtonsUI();
        }

        const urlInp = document.getElementById('modalCardUrlInput');
        if (urlInp && !document.getElementById('modalLiveHistoryAlert')) {
            const alertBox = document.createElement('div');
            alertBox.id = 'modalLiveHistoryAlert';
            alertBox.className = 'hidden mt-2 rounded-xl p-3 text-xs space-y-1.5 border';
            urlInp.parentNode.appendChild(alertBox);

            const triggerCheck = function () { updateModalLiveDuplicateAlert(); };
            urlInp.addEventListener('input', triggerCheck);
            const titleInp = document.getElementById('modalCardTitleInput');
            if (titleInp) titleInp.addEventListener('input', triggerCheck);
            const lessonSel = document.getElementById('modalLessonSelect');
            if (lessonSel) lessonSel.addEventListener('change', triggerCheck);
        }

        if (!document.getElementById('gameUsageHistoryModal')) {
            const modal = document.createElement('div');
            modal.id = 'gameUsageHistoryModal';
            modal.className = 'fixed inset-0 z-50 hidden modal-bg flex items-center justify-center p-3 sm:p-4';
            modal.innerHTML =
                '<div class="bg-[#111827] border border-gray-700 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[86vh]">' +
                    '<div class="px-5 py-3.5 bg-gray-900 border-b border-gray-800 flex items-center justify-between gap-2">' +
                        '<h3 id="guhModalTitle" class="font-bold text-sm sm:text-base text-white">👥 Історія гри: кому і коли призначалася</h3>' +
                        '<button type="button" id="guhCloseTopBtn" class="text-gray-400 hover:text-white px-2 py-1 rounded-lg hover:bg-gray-800 cursor-pointer">✕</button>' +
                    '</div>' +
                    '<div id="guhSearchBoxWrap" class="hidden px-5 pt-4 pb-2 bg-gray-900/60 border-b border-gray-800">' +
                        '<label class="block text-xs font-semibold text-amber-300 mb-1.5">Вставте посилання/шлях до гри або введіть назву для миттєвої перевірки:</label>' +
                        '<input id="guhLookupInput" type="text" placeholder="Вставте шлях D:\\... або https://... або частину назви..." ' +
                            'class="w-full bg-gray-950 border border-amber-500/50 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white font-mono focus:outline-none focus:border-amber-400">' +
                    '</div>' +
                    '<div id="guhModalBody" class="p-5 overflow-y-auto space-y-4 flex-1 text-xs sm:text-sm"></div>' +
                    '<div class="px-5 py-3 bg-gray-900 border-t border-gray-800 flex items-center justify-between gap-2">' +
                        '<span class="text-[11px] text-gray-400">Клікніть «До уроку», щоб миттєво опинитися на потрібному уроці</span>' +
                        '<button type="button" id="guhCloseBottomBtn" class="px-4 py-1.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-semibold cursor-pointer">Закрити</button>' +
                    '</div>' +
                '</div>';
            document.body.appendChild(modal);

            const closeHistoryModal = function () { modal.classList.add('hidden'); };
            document.getElementById('guhCloseTopBtn').addEventListener('click', closeHistoryModal);
            document.getElementById('guhCloseBottomBtn').addEventListener('click', closeHistoryModal);
            modal.addEventListener('click', function (ev) { if (ev.target === modal) closeHistoryModal(); });
            document.getElementById('guhLookupInput').addEventListener('input', function (ev) {
                renderQuickLookupResults(ev.target.value);
            });
        }
    }

    function updateModalLiveDuplicateAlert() {
        const alertBox = document.getElementById('modalLiveHistoryAlert');
        if (!alertBox) return;

        const urlVal = (document.getElementById('modalCardUrlInput').value || '').trim();
        const titleVal = (document.getElementById('modalCardTitleInput').value || '').trim();

        if (!urlVal && titleVal.length < 3) {
            alertBox.classList.add('hidden');
            alertBox.innerHTML = '';
            return;
        }

        const state = VLB.getState();
        const currentBoard = VLB.getBoardById(state.activeBoardId);
        const tempCard = { url: urlVal, title: titleVal };
        const occ = findCardOccurrencesEverywhere(tempCard, null);
        const lines = [];

        if (currentBoard && occ.currentBoardHits.length > 0) {
            const lessonLinks = occ.currentBoardHits.map(function (h) {
                const dateInfo = h.lessonTitle ? (' (' + VLB.escapeHtml(h.lessonTitle) + ')') : '';
                return '<button type="button" data-jump-board="' + h.boardId + '" data-jump-lesson="' + h.lessonId + '" data-jump-card="' + h.cardId + '" ' +
                    'class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/25 hover:bg-amber-500/40 border border-amber-400/50 text-amber-200 font-bold cursor-pointer">' +
                    '🎯 ' + VLB.escapeHtml(h.lessonNumber) + dateInfo + ' ➔</button>';
            }).join(' ');

            lines.push(
                '<div class="flex flex-wrap items-center gap-1.5 text-amber-200">' +
                    '<span>⚠️ <b>У «' + VLB.escapeHtml(currentBoard.name) + '» ця гра вже є:</b></span>' +
                    lessonLinks +
                '</div>'
            );
        }

        const otherStudentHits = occ.studentHits.filter(function (h) {
            return !currentBoard || h.boardId !== currentBoard.id;
        });

        if (otherStudentHits.length > 0) {
            const studBadges = otherStudentHits.slice(0, 6).map(function (h) {
                const dateInfo = h.lessonTitle ? (' • ' + VLB.escapeHtml(h.lessonTitle)) : '';
                return '<button type="button" data-jump-board="' + h.boardId + '" data-jump-lesson="' + h.lessonId + '" data-jump-card="' + h.cardId + '" ' +
                    'class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-500/20 hover:bg-indigo-500/40 border border-indigo-400/40 text-indigo-200 cursor-pointer">' +
                    '👤 ' + VLB.escapeHtml(h.boardName) + ': ' + VLB.escapeHtml(h.lessonNumber) + dateInfo + '</button>';
            }).join(' ');

            lines.push(
                '<div class="flex flex-wrap items-center gap-1.5 text-indigo-200 pt-1">' +
                    '<span>👥 <b>Призначалася учням (' + otherStudentHits.length + '):</b></span>' +
                    studBadges +
                '</div>'
            );
        }

        if (lines.length === 0) {
            if (currentBoard && isStudentBoard(currentBoard.id)) {
                alertBox.className = 'mt-2 rounded-xl p-2.5 text-xs bg-emerald-950/50 border border-emerald-600/40 text-emerald-300';
                alertBox.innerHTML = '✅ Цьому учню («' + VLB.escapeHtml(currentBoard.name) + '») ви цю гру ще не давали.';
                alertBox.classList.remove('hidden');
            } else {
                alertBox.classList.add('hidden');
            }
            return;
        }

        alertBox.className = 'mt-2 rounded-xl p-3 text-xs space-y-1.5 bg-amber-950/45 border border-amber-500/50';
        alertBox.innerHTML = lines.join('');
        alertBox.classList.remove('hidden');
    }

    function openCardHistoryModal(lessonId, cardId) {
        const found = VLB.findLessonAndCard(lessonId, cardId);
        if (!found || !found.card) return;

        const card = found.card;
        const occ = findCardOccurrencesEverywhere(card, null);
        const state = VLB.getState();
        const currentBoard = VLB.getBoardById(state.activeBoardId);

        document.getElementById('guhSearchBoxWrap').classList.add('hidden');
        document.getElementById('guhModalTitle').textContent = '👥 Історія призначень завдання';

        const body = document.getElementById('guhModalBody');
        let html =
            '<div class="flex items-center justify-between gap-3 bg-gray-900 border border-gray-800 rounded-xl p-3 flex-wrap">' +
                '<div class="flex items-center gap-3 min-w-0 flex-1">' +
                    '<img src="' + (card.image || '') + '" class="h-14 w-20 object-contain rounded-lg bg-gray-950 border border-gray-800 shrink-0">' +
                    '<div class="min-w-0">' +
                        '<div class="font-bold text-white text-sm truncate">' + VLB.escapeHtml(card.title || 'Завдання / Гра') + '</div>' +
                        '<div class="text-xs text-indigo-300 font-mono truncate mt-0.5">' + VLB.escapeHtml(card.url || (card.textContent ? card.textContent.slice(0, 60) : 'Набір картинок')) + '</div>' +
                    '</div>' +
                '</div>' +
                '<div class="flex items-center gap-1.5 shrink-0">' +
                    '<button type="button" data-addon-action="open-bulk-from-hist" data-lesson-id="' + lessonId + '" data-card-id="' + cardId + '" ' +
                        'class="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-gray-950 text-xs font-extrabold cursor-pointer shadow">' +
                        '📤 Масово учням' +
                    '</button>' +
                    '<button type="button" data-dup-lesson="' + lessonId + '" data-dup-card="' + cardId + '" ' +
                        'class="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer shadow">' +
                        '📋 В урок' +
                    '</button>' +
                '</div>' +
            '</div>';

        if (currentBoard && isStudentBoard(currentBoard.id)) {
            html += '<div class="space-y-2">' +
                '<h4 class="text-xs font-bold uppercase tracking-wider text-amber-300">👤 У поточному учні («' + VLB.escapeHtml(currentBoard.name) + '»):</h4>';
            if (occ.currentBoardHits.length === 0) {
                html += '<div class="p-3 rounded-xl bg-gray-900 text-gray-400 text-xs">Не знайдено у цього учня.</div>';
            } else {
                html += '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">';
                occ.currentBoardHits.forEach(function (h) {
                    const isSameCard = h.cardId === card.id;
                    html +=
                        '<div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-gray-900 border ' + (isSameCard ? 'border-indigo-500/60' : 'border-amber-500/50') + '">' +
                            '<div class="min-w-0">' +
                                '<div class="font-bold text-white text-xs">' + VLB.escapeHtml(h.lessonNumber) +
                                    (h.lessonTitle ? ' — <span class="text-amber-300">' + VLB.escapeHtml(h.lessonTitle) + '</span>' : '') +
                                '</div>' +
                                '<div class="text-[11px] text-gray-400">' + (isSameCard ? 'Поточний урок' : 'Вже давали раніше') + '</div>' +
                            '</div>' +
                            '<button type="button" data-jump-board="' + h.boardId + '" data-jump-lesson="' + h.lessonId + '" data-jump-card="' + h.cardId + '" ' +
                                'class="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 text-xs font-semibold shrink-0 cursor-pointer">' +
                                '🎯 Перейти ➔' +
                            '</button>' +
                        '</div>';
                });
                html += '</div>';
            }
            html += '</div>';
        }

        html += '<div class="space-y-2">' +
            '<h4 class="text-xs font-bold uppercase tracking-wider text-purple-300">👥 Усі учні, яким ви призначали це завдання (' + occ.studentHits.length + '):</h4>';

        if (occ.studentHits.length === 0) {
            html += '<div class="p-4 rounded-xl bg-gray-900/80 border border-dashed border-gray-700 text-center text-gray-400 text-xs">Жодному учню в розділі «👥 УЧНІ» це завдання ще не призначали.</div>';
        } else {
            html += '<div class="space-y-2">';
            occ.studentHits.forEach(function (h) {
                const dateBadge = h.lessonTitle
                    ? '<span class="px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700/50 text-[11px] font-semibold">📅 ' + VLB.escapeHtml(h.lessonTitle) + '</span>'
                    : '';
                html +=
                    '<div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-900 hover:bg-gray-800/90 border border-gray-800 transition">' +
                        '<div class="flex items-center gap-2.5 flex-wrap min-w-0">' +
                            '<span class="px-2.5 py-1 rounded-lg bg-purple-600/25 border border-purple-500/40 text-purple-200 font-extrabold text-xs">👤 ' + VLB.escapeHtml(h.boardName) + '</span>' +
                            '<span class="font-bold text-white text-xs">' + VLB.escapeHtml(h.lessonNumber) + '</span>' +
                            dateBadge +
                        '</div>' +
                        '<div class="flex items-center gap-1.5 shrink-0">' +
                            '<button type="button" data-jump-board="' + h.boardId + '" data-jump-lesson="' + h.lessonId + '" data-jump-card="' + h.cardId + '" ' +
                                'class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer">🎯 До уроку</button>' +
                            '<button type="button" data-new-win-board="' + h.boardId + '" data-new-win-lesson="' + h.lessonId + '" data-new-win-card="' + h.cardId + '" ' +
                                'title="Відкрити урок цього учня в окремому вікні" class="px-2.5 py-1.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-semibold cursor-pointer">🪟</button>' +
                        '</div>' +
                    '</div>';
            });
            html += '</div>';
        }
        html += '</div>';

        body.innerHTML = html;
        document.getElementById('gameUsageHistoryModal').classList.remove('hidden');
    }

    function openQuickGameLookupModal() {
        const state = VLB.getState();
        const currentBoard = VLB.getBoardById(state.activeBoardId);
        document.getElementById('guhSearchBoxWrap').classList.remove('hidden');
        document.getElementById('guhModalTitle').textContent = currentBoard
            ? ('🔎 Перевірити, чи давали гру в «' + currentBoard.name + '» та іншим учням')
            : '🔎 Перевірити, кому з учнів вже давали гру';

        const inp = document.getElementById('guhLookupInput');
        inp.value = '';
        renderQuickLookupResults('');
        document.getElementById('gameUsageHistoryModal').classList.remove('hidden');
        setTimeout(function () { inp.focus(); }, 50);
    }

    function renderQuickLookupResults(rawQuery) {
        const body = document.getElementById('guhModalBody');
        const q = VLB.cleanPathQuotes(rawQuery || '').toLowerCase();
        const state = VLB.getState();
        const currentBoard = VLB.getBoardById(state.activeBoardId);

        if (!q) {
            body.innerHTML = '<div class="text-gray-400 text-xs py-6 text-center">Вставте у поле вище посилання на сайт, шлях до файлу з флешки/ПК або назву гри — і ви одразу побачите всіх учнів та дати уроків, коли вона використовувалась.</div>';
            return;
        }

        const relNormalized = normalizeUrlKey(rawQuery);
        const matchesInCurrent = [];
        const matchesInOtherStudents = [];

        (state.boards || []).forEach(function (b) {
            const isStud = isStudentBoard(b.id);
            (b.lessons || []).forEach(function (l) {
                (l.cards || []).forEach(function (c) {
                    const cUrlNorm = normalizeUrlKey(c.url);
                    const cUrlRaw = (c.url || '').toLowerCase();
                    const cTitle = (c.title || '').toLowerCase();
                    const cText = (c.textContent || '').toLowerCase();

                    const isMatch = (relNormalized && cUrlNorm === relNormalized) ||
                        cUrlRaw.indexOf(q) !== -1 ||
                        cTitle.indexOf(q) !== -1 ||
                        cText.indexOf(q) !== -1;

                    if (isMatch) {
                        const item = {
                            boardId: b.id,
                            boardName: b.name,
                            lessonId: l.id,
                            lessonNumber: l.number,
                            lessonTitle: l.title || '',
                            cardId: c.id,
                            cardTitle: c.title || '',
                            cardUrl: c.url || '',
                            cardImage: c.image || ''
                        };
                        if (currentBoard && b.id === currentBoard.id) matchesInCurrent.push(item);
                        else if (isStud) matchesInOtherStudents.push(item);
                    }
                });
            });
        });

        let out = '';
        if (currentBoard) {
            if (matchesInCurrent.length === 0) {
                out += '<div class="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-500/50 text-emerald-200 font-semibold text-xs">✅ У дошці «' + VLB.escapeHtml(currentBoard.name) + '» цієї гри ЩЕ НЕ БУЛО!</div>';
            } else {
                out += '<div class="p-3.5 rounded-xl bg-amber-950/60 border border-amber-500/60 space-y-2">' +
                    '<div class="text-amber-200 font-bold text-xs">⚠️ Ця гра ВЖЕ БУЛА у «' + VLB.escapeHtml(currentBoard.name) + '» (' + matchesInCurrent.length + ' раз.):</div>';
                matchesInCurrent.forEach(function (m) {
                    out +=
                        '<div class="flex items-center justify-between gap-2 bg-gray-900/90 p-2 rounded-lg border border-amber-500/30">' +
                            '<div class="flex items-center gap-2.5 min-w-0">' +
                                '<img src="' + m.cardImage + '" class="h-10 w-14 object-contain rounded bg-gray-950 shrink-0">' +
                                '<div class="min-w-0">' +
                                    '<div class="text-xs font-bold text-white">' + VLB.escapeHtml(m.lessonNumber) + (m.lessonTitle ? ' — <span class="text-amber-300">' + VLB.escapeHtml(m.lessonTitle) + '</span>' : '') + '</div>' +
                                    '<div class="text-[11px] text-gray-400 font-mono truncate">' + VLB.escapeHtml(m.cardUrl || m.cardTitle) + '</div>' +
                                '</div>' +
                            '</div>' +
                            '<button type="button" data-jump-board="' + m.boardId + '" data-jump-lesson="' + m.lessonId + '" data-jump-card="' + m.cardId + '" ' +
                                'class="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-gray-950 font-bold text-xs shrink-0 cursor-pointer">🎯 До уроку ➔</button>' +
                        '</div>';
                });
                out += '</div>';
            }
        }

        out += '<div class="space-y-2 pt-1"><div class="text-xs font-bold uppercase tracking-wider text-purple-300">👥 Усі учні, кому вже давали цю гру (' + matchesInOtherStudents.length + '):</div>';
        if (matchesInOtherStudents.length === 0) {
            out += '<div class="text-xs text-gray-500 italic">В інших учнів збігів не знайдено.</div>';
        } else {
            matchesInOtherStudents.forEach(function (m) {
                out +=
                    '<div class="flex items-center justify-between gap-2 bg-gray-900 p-2.5 rounded-xl border border-gray-800">' +
                        '<div class="flex items-center gap-2.5 min-w-0">' +
                            '<img src="' + m.cardImage + '" class="h-10 w-14 object-contain rounded bg-gray-950 shrink-0">' +
                            '<div class="min-w-0">' +
                                '<div class="text-xs font-bold text-white"><span class="text-purple-300">👤 ' + VLB.escapeHtml(m.boardName) + '</span> • ' + VLB.escapeHtml(m.lessonNumber) + (m.lessonTitle ? ' (' + VLB.escapeHtml(m.lessonTitle) + ')' : '') + '</div>' +
                                '<div class="text-[11px] text-gray-400 font-mono truncate">' + VLB.escapeHtml(m.cardUrl || m.cardTitle) + '</div>' +
                            '</div>' +
                        '</div>' +
                        '<button type="button" data-jump-board="' + m.boardId + '" data-jump-lesson="' + m.lessonId + '" data-jump-card="' + m.cardId + '" ' +
                            'class="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs shrink-0 cursor-pointer">🎯 Перейти</button>' +
                    '</div>';
            });
        }
        out += '</div>';
        body.innerHTML = out;
    }

    /* ------------------------------------------------------------------------
       11. МАПА КАРТИНОК (🖼️ ВСЯ ГІЛКА В КАРТИНКАХ)
       ------------------------------------------------------------------------ */
    function extractLessonOrderNum(lesson, fallbackIndex) {
        const str = String(lesson && lesson.number ? lesson.number : '');
        const match = str.match(/(\d+)/);
        if (match) return parseInt(match[1], 10);
        return fallbackIndex + 1;
    }

    function getOrderedLessonsForMap(board, sortNewestFirst) {
        if (!board || !Array.isArray(board.lessons)) return [];
        const indexed = board.lessons.map(function (l, idx) {
            return { lesson: l, idx: idx, num: extractLessonOrderNum(l, idx) };
        });
        indexed.sort(function (a, b) {
            if (a.num !== b.num) return sortNewestFirst ? (b.num - a.num) : (a.num - b.num);
            return sortNewestFirst ? (b.idx - a.idx) : (a.idx - b.idx);
        });
        return indexed.map(function (item) { return item.lesson; });
    }

    function collectSubtreeBoardsForMap(rootBoardId) {
        const result = [];
        const visited = {};
        function traverse(bId) {
            if (!bId || visited[bId]) return;
            visited[bId] = true;
            const b = VLB.getBoardById(bId);
            if (b) {
                const hasLessons = Array.isArray(b.lessons) && b.lessons.length > 0;
                const children = VLB.getChildBoards(bId);
                if (hasLessons || children.length === 0) result.push(b);
                children.forEach(function (ch) { traverse(ch.id); });
            }
        }
        if (rootBoardId) {
            traverse(rootBoardId);
        } else {
            const topBoards = VLB.getChildBoards(null);
            const topicsBoard = topBoards.find(function (b) {
                return b.id === 'b_root_topics' || (b.name || '').toLowerCase().indexOf('тем') !== -1;
            });
            if (topicsBoard && VLB.getChildBoards(topicsBoard.id).length > 0) traverse(topicsBoard.id);
            else topBoards.forEach(function (tb) { traverse(tb.id); });
        }
        return result;
    }

    function injectTopicMapToggleButton() {
        const subboardsSection = document.getElementById('subboardsSection');
        if (!subboardsSection || subboardsSection.classList.contains('hidden')) return;
        const headerFlex = subboardsSection.querySelector('div');
        if (!headerFlex || document.getElementById('toggleTopicMapModeBtn')) return;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'toggleTopicMapModeBtn';
        btn.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            toggleTopicMapMode();
        });
        headerFlex.appendChild(btn);
        updateAllMapButtonsUI();
    }

    function buildMapCardElement(board, lesson, card, fullPathTitle) {
        const isTxt = isTextTaskCard(card);
        const cType = isTxt ? 'text' : VLB.classifyCard(card);
        const galCount = VLB.getCardGalleryCount(card);
        const fInfo = isTxt
            ? { frameClass: 'frame-text', badgeText: '📝 Текст', badgeClass: 'bg-amber-500 text-gray-950' }
            : VLB.getFrameInfo(cType, galCount);
        const occ = findCardOccurrencesEverywhere(card, null);

        const uniqueStuds = {};
        occ.studentHits.forEach(function (h) { uniqueStuds[h.boardName] = true; });
        const studCount = Object.keys(uniqueStuds).length;

        const thumb = document.createElement('div');
        thumb.draggable = true;
        thumb.dataset.lessonId = lesson.id;
        thumb.dataset.cardId = card.id;
        thumb.className = 'card-thumb-box relative rounded-xl bg-gray-950 overflow-hidden cursor-pointer select-none group/mapcard flex items-center justify-center ' + fInfo.frameClass;
        thumb.title = (card.title ? card.title + '\n' : '') +
            'Піддошка: ' + fullPathTitle + ' • ' + lesson.number +
            '\n1 клік — відкрити цей урок в окремому вікні • Подвійний клік — збільшити • Правий клік — масово додати учням';

        thumb.addEventListener('dragstart', function (ev) {
            ev.stopPropagation();
            ev.dataTransfer.setData('text/plain', 'vlb_map_card:' + lesson.id + '|' + card.id);
            ev.dataTransfer.effectAllowed = 'copyMove';
            setTimeout(function () { thumb.classList.add('opacity-40'); }, 0);
        });
        thumb.addEventListener('dragend', function () {
            thumb.classList.remove('opacity-40');
            document.querySelectorAll('.drag-target-card').forEach(function (el) { el.classList.remove('drag-target-card'); });
        });
        thumb.addEventListener('dragover', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            thumb.classList.add('drag-target-card');
        });
        thumb.addEventListener('dragleave', function () { thumb.classList.remove('drag-target-card'); });
        thumb.addEventListener('drop', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            thumb.classList.remove('drag-target-card');
            const rawPayload = ev.dataTransfer.getData('text/plain');
            if (!rawPayload || rawPayload.indexOf('vlb_map_card:') !== 0) return;
            const parts = rawPayload.replace('vlb_map_card:', '').split('|');
            if (!parts[0] || !parts[1] || parts[1] === card.id) return;
            const isCopy = ev.ctrlKey || ev.altKey || ev.metaKey;
            VLB.moveOrCopyCardBetweenLessons(parts[0], parts[1], lesson.id, card.id, isCopy);
            isRenderingMap = false;
            renderTopicVisualMapIfActive();
        });

        let clickTimeout = null;
        thumb.addEventListener('click', function (ev) {
            if (ev.target.closest('button')) return;
            if (clickTimeout) clearTimeout(clickTimeout);
            clickTimeout = setTimeout(function () {
                openBoardLessonInNewWindow(board.id, lesson.id, card.id);
            }, 210);
        });
        thumb.addEventListener('dblclick', function (ev) {
            if (ev.target.closest('button')) return;
            ev.preventDefault();
            if (clickTimeout) { clearTimeout(clickTimeout); clickTimeout = null; }
            if (isTxt) openTextCardReaderModal(lesson.id, card.id);
            else VLB.openLightbox(lesson.id, card.id);
        });

        thumb.innerHTML =
            '<img src="' + (card.image || '') + '" loading="lazy" decoding="async" class="h-full w-auto max-w-full object-contain pointer-events-none select-none mx-auto">' +
            (studCount > 0
                ? '<button type="button" data-addon-action="open-card-history" data-lesson-id="' + lesson.id + '" data-card-id="' + card.id + '" ' +
                    'class="absolute top-1 left-1 z-20 px-1.5 py-0.5 rounded bg-purple-900/90 hover:bg-purple-600 text-purple-100 border border-purple-400/60 text-[9px] font-extrabold shadow cursor-pointer">' +
                    '👥 ' + studCount + ' уч.</button>'
                : '') +
            '<span class="absolute bottom-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-bold ' + fInfo.badgeClass + ' shadow pointer-events-none">' +
                fInfo.badgeText +
            '</span>' +
            '<div class="vlb-card-actionbar absolute top-1 right-1 flex items-center gap-0.5 bg-gray-950/95 border border-gray-700 rounded-lg p-0.5 opacity-0 group-hover/mapcard:opacity-100 transition-opacity z-20">' +
                '<button type="button" data-addon-action="open-bulk-assign" data-lesson-id="' + lesson.id + '" data-card-id="' + card.id + '" title="Масово додати учням галочками" class="w-6 h-6 rounded flex items-center justify-center text-amber-300 hover:bg-indigo-600 hover:text-white text-xs cursor-pointer">📤</button>' +
                '<button type="button" data-addon-action="open-card-history" data-lesson-id="' + lesson.id + '" data-card-id="' + card.id + '" title="Кому з учнів вже давали цю гру" class="w-6 h-6 rounded flex items-center justify-center text-emerald-300 hover:bg-emerald-600 hover:text-white text-xs cursor-pointer">👥</button>' +
                '<button type="button" data-addon-action="map-zoom-card" data-lesson-id="' + lesson.id + '" data-card-id="' + card.id + '" title="Збільшити" class="w-6 h-6 rounded flex items-center justify-center text-amber-300 hover:bg-amber-500 hover:text-gray-950 text-xs cursor-pointer">🔍</button>' +
                '<button type="button" data-addon-action="map-dup-card" data-lesson-id="' + lesson.id + '" data-card-id="' + card.id + '" title="Скопіювати учню в урок" class="w-6 h-6 rounded flex items-center justify-center text-indigo-300 hover:bg-indigo-600 hover:text-white text-xs cursor-pointer">📋</button>' +
            '</div>';

        return thumb;
    }

    function renderTopicVisualMapIfActive() {
        if (isRenderingMap) return;
        isRenderingMap = true;
        try {
            const existingMap = document.getElementById('topicVisualMapContainer');
            if (existingMap && existingMap.parentNode) existingMap.parentNode.removeChild(existingMap);

            const subboardsGrid = document.getElementById('subboardsGrid');
            const lessonsContainer = document.getElementById('lessonsContainer');
            if (subboardsGrid) subboardsGrid.classList.toggle('hidden', topicMapModeActive);
            if (lessonsContainer) lessonsContainer.classList.toggle('hidden', topicMapModeActive);

            if (!topicMapModeActive || !lessonsContainer) {
                isRenderingMap = false;
                return;
            }

            const state = VLB.getState();
            const subBoards = collectSubtreeBoardsForMap(state.activeBoardId);
            const mapWrap = document.createElement('div');
            mapWrap.id = 'topicVisualMapContainer';
            mapWrap.className = 'max-w-[1800px] w-full mx-auto px-2 sm:px-5 py-3 space-y-4';

            mapWrap.innerHTML =
                '<div class="bg-gradient-to-r from-purple-950/80 via-indigo-950/70 to-gray-900 border-2 border-purple-500/50 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-xl">' +
                    '<div class="space-y-0.5">' +
                        '<div class="text-xs sm:text-sm font-extrabold text-white flex items-center gap-2">' +
                            '<span>🖼️ Мапа картинок (структуровано в послідовності уроків)</span>' +
                            '<span class="px-2.5 py-0.5 rounded-full bg-purple-600/40 border border-purple-400/50 text-[11px] text-purple-200">Розділів: ' + subBoards.length + '</span>' +
                        '</div>' +
                    '</div>' +
                    '<button type="button" id="closeTopicMapQuickBtn" class="px-3.5 py-1.5 rounded-xl bg-purple-700 hover:bg-purple-600 text-white text-xs font-bold cursor-pointer shadow">📁 Повернути звичайний вигляд</button>' +
                '</div>';

            const grid = document.createElement('div');
            grid.className = 'space-y-4';

            subBoards.forEach(function (board) {
                const orderedLessons = getOrderedLessonsForMap(board, state.sortNewestFirst);
                const totalCardsInBoard = orderedLessons.reduce(function (sum, l) { return sum + (l.cards ? l.cards.length : 0); }, 0);
                const firstLessonId = orderedLessons.length > 0 ? orderedLessons[0].id : '';
                const fullPathTitle = VLB.getBoardFullTitle(board.id);

                const boardBlock = document.createElement('div');
                boardBlock.className = 'bg-[#0f1626] border-2 border-indigo-500/35 rounded-2xl p-3 sm:p-4 space-y-2.5 shadow-lg';
                boardBlock.innerHTML =
                    '<div class="flex items-center justify-between gap-2 flex-wrap border-b border-gray-800 pb-2.5">' +
                        '<div class="flex items-center gap-2 min-w-0">' +
                            '<span class="text-base">📂</span>' +
                            '<span class="font-extrabold text-xs sm:text-sm text-indigo-200 truncate">' + VLB.escapeHtml(fullPathTitle) + '</span>' +
                            '<span class="px-2 py-0.5 rounded-full bg-indigo-950 border border-indigo-700/50 text-indigo-300 text-[10px] font-bold">Уроків: ' + orderedLessons.length + ' • Карток: ' + totalCardsInBoard + '</span>' +
                        '</div>' +
                        '<div class="flex items-center gap-1.5">' +
                            '<button type="button" data-jump-board="' + board.id + '" data-jump-lesson="' + firstLessonId + '" data-jump-card="" class="px-2.5 py-1 rounded-lg bg-gray-800 hover:bg-indigo-600 text-gray-200 hover:text-white text-[11px] font-semibold cursor-pointer">Відкрити тут</button>' +
                            '<button type="button" data-new-win-board="' + board.id + '" data-new-win-lesson="' + firstLessonId + '" data-new-win-card="" class="px-2.5 py-1 rounded-lg bg-purple-600/30 hover:bg-purple-600 border border-purple-500/40 text-purple-200 hover:text-white text-[11px] font-semibold cursor-pointer">🪟 В окремому вікні</button>' +
                        '</div>' +
                    '</div>';

                const lessonsRowsContainer = document.createElement('div');
                lessonsRowsContainer.className = 'space-y-2';

                orderedLessons.forEach(function (lesson) {
                    const lessonRow = document.createElement('div');
                    lessonRow.className = 'bg-[#111827] hover:bg-[#141d2f] border border-gray-800/90 rounded-xl p-2 sm:p-2.5 flex flex-col sm:flex-row items-start sm:items-center gap-2.5 transition';
                    const leftInfo = document.createElement('div');
                    leftInfo.className = 'w-full sm:w-44 shrink-0 flex sm:flex-col items-center sm:items-start justify-between gap-1 border-b sm:border-b-0 sm:border-r border-gray-800/80 pb-1.5 sm:pb-0 sm:pr-2.5';
                    leftInfo.innerHTML =
                        '<span class="px-2 py-0.5 rounded bg-indigo-600/25 border border-indigo-500/40 text-indigo-200 font-bold text-xs">' + VLB.escapeHtml(lesson.number || 'Урок') + '</span>' +
                        (lesson.title ? '<div class="text-xs text-gray-300 font-medium line-clamp-2">' + VLB.escapeHtml(lesson.title) + '</div>' : '');

                    const cardsStrip = document.createElement('div');
                    cardsStrip.className = 'flex-1 flex items-center flex-wrap gap-2.5 min-w-0';
                    (lesson.cards || []).forEach(function (card) {
                        cardsStrip.appendChild(buildMapCardElement(board, lesson, card, fullPathTitle));
                    });

                    lessonRow.appendChild(leftInfo);
                    lessonRow.appendChild(cardsStrip);
                    lessonsRowsContainer.appendChild(lessonRow);
                });

                boardBlock.appendChild(lessonsRowsContainer);
                grid.appendChild(boardBlock);
            });

            mapWrap.appendChild(grid);
            lessonsContainer.parentNode.insertBefore(mapWrap, lessonsContainer);
            const closeBtn = document.getElementById('closeTopicMapQuickBtn');
            if (closeBtn) closeBtn.addEventListener('click', toggleTopicMapMode);
        } finally {
            isRenderingMap = false;
        }
    }

    /* ------------------------------------------------------------------------
       12. ГЛОБАЛЬНЕ ПЕРЕХОПЛЕННЯ КЛІКІВ ТА ПРАВОГО КЛІКУ (ПКМ) ПО КАРТЦІ
       ------------------------------------------------------------------------ */
    document.addEventListener('contextmenu', function (e) {
        if (e.shiftKey) return; // Shift + ПКМ залишає стандартне меню браузера
        const cardEl = e.target.closest('.card-thumb-box[data-card-id][data-lesson-id]');
        if (!cardEl) return;
        e.preventDefault();
        e.stopPropagation();
        openBulkAssignModal(cardEl.dataset.lessonId, cardEl.dataset.cardId);
    });

    document.addEventListener('click', function (e) {
        const editCardBtn = e.target.closest('[data-action="edit-card"]');
        if (editCardBtn) {
            const lId = editCardBtn.dataset.lessonId;
            const cId = editCardBtn.dataset.cardId;
            const found = VLB.findLessonAndCard(lId, cId);
            if (found && found.card && isTextTaskCard(found.card)) {
                e.preventDefault();
                e.stopImmediatePropagation();
                VLB.openCardModal(lId, null);
                currentEditingTextCardId = cId;
                document.getElementById('vlbTextCardTitleInput').value = found.card.title || '';
                document.getElementById('vlbTextCardContentInput').value = found.card.textContent || '';
                selectedTextCardTheme = found.card.textBg || 'amber';
                if (typeof window._vlbSwitchCardModalMode === 'function') {
                    window._vlbSwitchCardModalMode('text');
                }
                return;
            }
            currentEditingTextCardId = null;
            if (typeof window._vlbSwitchCardModalMode === 'function') {
                setTimeout(function () { window._vlbSwitchCardModalMode('standard'); }, 20);
            }
        }

        const openAddBtn = e.target.closest('[data-action="open-add-card"]');
        if (openAddBtn) {
            currentEditingTextCardId = null;
            if (typeof window._vlbSwitchCardModalMode === 'function') {
                setTimeout(function () { window._vlbSwitchCardModalMode('standard'); }, 20);
            }
        }

        const zoomCardBtn = e.target.closest('[data-action="zoom-card"]');
        if (zoomCardBtn) {
            const found = VLB.findLessonAndCard(zoomCardBtn.dataset.lessonId, zoomCardBtn.dataset.cardId);
            if (found && found.card && isTextTaskCard(found.card)) {
                e.preventDefault();
                e.stopImmediatePropagation();
                openTextCardReaderModal(zoomCardBtn.dataset.lessonId, zoomCardBtn.dataset.cardId);
                return;
            }
        }

        const secondMonCardBtn = e.target.closest('[data-action="open-second-monitor"]');
        if (secondMonCardBtn) {
            const found = VLB.findLessonAndCard(secondMonCardBtn.dataset.lessonId, secondMonCardBtn.dataset.cardId);
            if (found && found.card && isTextTaskCard(found.card)) {
                e.preventDefault();
                e.stopImmediatePropagation();
                openTextSecondMonitorPopup(secondMonCardBtn.dataset.lessonId, secondMonCardBtn.dataset.cardId);
                return;
            }
        }

        const cardBox = e.target.closest('[data-action="card-click"]');
        if (cardBox && !e.target.closest('button')) {
            const found = VLB.findLessonAndCard(cardBox.dataset.lessonId, cardBox.dataset.cardId);
            if (found && found.card && isTextTaskCard(found.card)) {
                e.preventDefault();
                e.stopImmediatePropagation();
                openTextCardReaderModal(cardBox.dataset.lessonId, cardBox.dataset.cardId);
                return;
            }
        }

        const jumpBtn = e.target.closest('[data-jump-board]');
        if (jumpBtn) {
            e.preventDefault();
            e.stopPropagation();
            document.getElementById('gameUsageHistoryModal').classList.add('hidden');
            document.getElementById('cardModal').classList.add('hidden');
            jumpToBoardLessonCard(jumpBtn.dataset.jumpBoard, jumpBtn.dataset.jumpLesson, jumpBtn.dataset.jumpCard);
            return;
        }

        const newWinBtn = e.target.closest('[data-new-win-board]');
        if (newWinBtn) {
            e.preventDefault();
            e.stopPropagation();
            openBoardLessonInNewWindow(newWinBtn.dataset.newWinBoard, newWinBtn.dataset.newWinLesson, newWinBtn.dataset.newWinCard);
            return;
        }

        const dupFromHistBtn = e.target.closest('[data-dup-lesson]');
        if (dupFromHistBtn) {
            e.preventDefault();
            e.stopPropagation();
            document.getElementById('gameUsageHistoryModal').classList.add('hidden');
            VLB.openDuplicateModal(dupFromHistBtn.dataset.dupLesson, dupFromHistBtn.dataset.dupCard);
            return;
        }

        const addonBtn = e.target.closest('[data-addon-action]');
        if (addonBtn) {
            e.preventDefault();
            e.stopPropagation();
            const act = addonBtn.dataset.addonAction;
            const lId = addonBtn.dataset.lessonId;
            const cId = addonBtn.dataset.cardId;

            if (act === 'move-to-next-lesson') {
                moveCardToNextLesson(lId, cId);
            } else if (act === 'open-bulk-assign') {
                openBulkAssignModal(lId, cId);
            } else if (act === 'open-bulk-from-hist') {
                document.getElementById('gameUsageHistoryModal').classList.add('hidden');
                openBulkAssignModal(lId, cId);
            } else if (act === 'quick-open-catalog') {
                currentEditingTextCardId = null;
                VLB.openCardModal(lId, null);
                if (typeof window._vlbSwitchCardModalMode === 'function') {
                    window._vlbSwitchCardModalMode('catalog');
                }
            } else if (act === 'quick-open-text') {
                currentEditingTextCardId = null;
                VLB.openCardModal(lId, null);
                document.getElementById('vlbTextCardTitleInput').value = '';
                document.getElementById('vlbTextCardContentInput').value = '';
                if (typeof window._vlbSwitchCardModalMode === 'function') {
                    window._vlbSwitchCardModalMode('text');
                }
            } else if (act === 'open-card-history') {
                openCardHistoryModal(lId, cId);
            } else if (act === 'map-zoom-card') {
                const f = VLB.findLessonAndCard(lId, cId);
                if (f && f.card && isTextTaskCard(f.card)) openTextCardReaderModal(lId, cId);
                else VLB.openLightbox(lId, cId);
            } else if (act === 'map-dup-card') {
                VLB.openDuplicateModal(lId, cId);
            }
        }
    }, true);

    /* ------------------------------------------------------------------------
       13. СПОСТЕРІГАЧІ (MUTATION OBSERVERS) ТА ІНІЦІАЛІЗАЦІЯ
       ------------------------------------------------------------------------ */
    function initAllAddons() {
        injectCustomStyles();
        injectAddonUIElements();
        ensureBulkAssignModalExists();
        setupHeaderCompactToggle();
        ensureSizePopoverExists();
        setupAntiZoomAndShortcuts();
        setupCardModalModesAndCatalog();
        setupLightboxPanAndZoom();
        ensureTextReaderModalExists();
        injectTopicMapToggleButton();
        decorateRenderedCardsAndRows();
        renderTopicVisualMapIfActive();
        tryApplyPendingHash();
        initTrashModule();
    }

    const lessonsEl = document.getElementById('lessonsContainer');
    const subboardsEl = document.getElementById('subboardsSection');
    const mainObserver = new MutationObserver(function () {
        setupHeaderCompactToggle();
        decorateRenderedCardsAndRows();
        injectTopicMapToggleButton();
        renderTopicVisualMapIfActive();
        tryApplyPendingHash();
    });

    if (lessonsEl) mainObserver.observe(lessonsEl, { childList: true, subtree: true });
    if (subboardsEl) mainObserver.observe(subboardsEl, { childList: true });

    const dialogModalEl = document.getElementById('dialogModal');
    if (dialogModalEl) {
        const dlgObs = new MutationObserver(function () {
            if (!dialogModalEl.classList.contains('hidden')) {
                setTimeout(injectInteractiveCalendarIntoDialog, 20);
            }
        });
        dlgObs.observe(dialogModalEl, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
    }

    const cardModalEl = document.getElementById('cardModal');
    if (cardModalEl) {
        const modalObs = new MutationObserver(function () {
            if (!cardModalEl.classList.contains('hidden')) {
                setTimeout(updateModalLiveDuplicateAlert, 60);
            }
        });
        modalObs.observe(cardModalEl, { attributes: true, attributeFilter: ['class'] });
    }

    window.addEventListener('hashchange', function () {
        parseInitialHash();
        tryApplyPendingHash();
    });


    /* ------------------------------------------------------------------------
       14. КОШИК ТА СКАСУВАННЯ ВИДАЛЕННЯ (ПАМ'ЯТЬ 24 ГОДИНИ, ЛОКАЛЬНО В INDEXEDDB)
           0 байт додаткового навантаження на сховище та трафік Firebase
       ------------------------------------------------------------------------ */
    const TRASH_IDB_NAME = 'VisualLessonBoardDB_v4';
    const TRASH_IDB_STORE = 'boardStore';
    const TRASH_IDB_KEY = 'vlb_trash_24h_v1';
    const TRASH_TTL_MS = 24 * 60 * 60 * 1000; // Рівно 1 доба (24 години)
    const TRASH_FB_MEDIA_PATH = 'visual_lesson_board_olga/card_media';

    let trashDbPromise = null;
    let trashItemsCache = [];
    let trashFilterKind = 'all'; // 'all' | 'card' | 'lesson' | 'board'
    let trashDeletingLocks = {};
    let trashRestoringLocks = {};
    let trashConfirmCallback = null;
    let trashPruneIntervalId = null;

    function openTrashIDB() {
        if (trashDbPromise) return trashDbPromise;
        trashDbPromise = new Promise(function (resolve, reject) {
            if (!window.indexedDB) return reject(new Error('IndexedDB unavailable'));
            try {
                const req = window.indexedDB.open(TRASH_IDB_NAME, 1);
                req.onupgradeneeded = function (e) {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains(TRASH_IDB_STORE)) {
                        db.createObjectStore(TRASH_IDB_STORE);
                    }
                };
                req.onsuccess = function (e) { resolve(e.target.result); };
                req.onerror = function (e) {
                    trashDbPromise = null;
                    reject(e.target.error || new Error('IDB open error'));
                };
            } catch (err) {
                trashDbPromise = null;
                reject(err);
            }
        });
        return trashDbPromise;
    }

    function trashIdbGet(key) {
        return openTrashIDB().then(function (db) {
            return new Promise(function (resolve) {
                try {
                    const tx = db.transaction(TRASH_IDB_STORE, 'readonly');
                    const req = tx.objectStore(TRASH_IDB_STORE).get(key);
                    req.onsuccess = function () { resolve(typeof req.result !== 'undefined' ? req.result : null); };
                    req.onerror = function () { resolve(null); };
                } catch (e) {
                    resolve(null);
                }
            });
        }).catch(function () { return null; });
    }

    function trashIdbPut(key, val) {
        return openTrashIDB().then(function (db) {
            return new Promise(function (resolve) {
                try {
                    const tx = db.transaction(TRASH_IDB_STORE, 'readwrite');
                    tx.objectStore(TRASH_IDB_STORE).put(val, key);
                    tx.oncomplete = function () { resolve({ ok: true }); };
                    tx.onerror = function (e) {
                        const errName = (e && e.target && e.target.error) ? e.target.error.name : 'IDBError';
                        resolve({ ok: false, errorName: errName });
                    };
                    tx.onabort = function (e) {
                        const errName = (e && e.target && e.target.error) ? e.target.error.name : 'AbortError';
                        resolve({ ok: false, errorName: errName });
                    };
                } catch (e) {
                    resolve({ ok: false, errorName: e && e.name ? e.name : 'Error' });
                }
            });
        }).catch(function () { return { ok: false, errorName: 'OpenError' }; });
    }

    function trashIdbDelete(key) {
        return openTrashIDB().then(function (db) {
            return new Promise(function (resolve) {
                try {
                    const tx = db.transaction(TRASH_IDB_STORE, 'readwrite');
                    tx.objectStore(TRASH_IDB_STORE).delete(key);
                    tx.oncomplete = function () { resolve(true); };
                    tx.onerror = function () { resolve(false); };
                } catch (e) {
                    resolve(false);
                }
            });
        }).catch(function () { return false; });
    }

    function getFirebaseMediaRootRef() {
        try {
            if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length > 0 && typeof firebase.database === 'function') {
                return firebase.database().ref(TRASH_FB_MEDIA_PATH);
            }
        } catch (e) {}
        return null;
    }

    function getTrashMediaKey(card) {
        if (!card) return '';
        return card.mediaId || card.id || '';
    }

    function isMediaKeyUsedInState(mediaKey) {
        if (!mediaKey) return false;
        const state = VLB.getState();
        if (!state || !Array.isArray(state.boards)) return false;
        for (let bi = 0; bi < state.boards.length; bi++) {
            const lessons = state.boards[bi].lessons || [];
            for (let li = 0; li < lessons.length; li++) {
                const cards = lessons[li].cards || [];
                for (let ci = 0; ci < cards.length; ci++) {
                    const c = cards[ci];
                    if (c && getTrashMediaKey(c) === mediaKey) return true;
                }
            }
        }
        return false;
    }

    function readFirebaseMediaWithTimeout(mediaKey, timeoutMs) {
        const fbRef = getFirebaseMediaRootRef();
        if (!fbRef || !mediaKey) return Promise.resolve(null);
        return new Promise(function (resolve) {
            let settled = false;
            const timer = setTimeout(function () {
                if (!settled) {
                    settled = true;
                    resolve(null);
                }
            }, timeoutMs || 3500);

            fbRef.child(mediaKey).once('value').then(function (snap) {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                const val = snap.val();
                const arr = val && Array.isArray(val.gallery) ? val.gallery : (Array.isArray(val) ? val : null);
                resolve((arr && arr.length > 0) ? arr : null);
            }).catch(function () {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(null);
            });
        });
    }

    function collectMediaSnapshotsForCards(cardsList) {
        const snapshots = {};
        if (!Array.isArray(cardsList) || cardsList.length === 0) {
            return Promise.resolve(snapshots);
        }
        const uniqueCardsByKey = {};
        cardsList.forEach(function (c) {
            if (!c) return;
            const mk = getTrashMediaKey(c);
            if (!mk || uniqueCardsByKey[mk]) return;
            uniqueCardsByKey[mk] = c;
        });

        const keys = Object.keys(uniqueCardsByKey);
        const tasks = keys.map(function (mk) {
            const card = uniqueCardsByKey[mk];
            if (Array.isArray(card.gallery) && card.gallery.length > 0) {
                snapshots[mk] = card.gallery.slice();
                return Promise.resolve();
            }
            return trashIdbGet('media_' + mk).then(function (localArr) {
                if (Array.isArray(localArr) && localArr.length > 0) {
                    snapshots[mk] = localArr.slice();
                    return;
                }
                // Якщо локально ще не кешувалось (напр., додавали з іншого ПК) — разово підхоплюємо перед видаленням
                return readFirebaseMediaWithTimeout(mk, 3500).then(function (remoteArr) {
                    if (Array.isArray(remoteArr) && remoteArr.length > 0) {
                        snapshots[mk] = remoteArr.slice();
                    }
                });
            });
        });

        return Promise.all(tasks).then(function () {
            return snapshots;
        });
    }

    function cleanupUnusedMediaAfterTrash(mediaKeys) {
        if (!Array.isArray(mediaKeys) || mediaKeys.length === 0) return;
        const fbRef = getFirebaseMediaRootRef();
        const seen = {};
        mediaKeys.forEach(function (mk) {
            if (!mk || seen[mk]) return;
            seen[mk] = true;
            if (isMediaKeyUsedInState(mk)) return;
            trashIdbDelete('media_' + mk);
            if (fbRef) {
                fbRef.child(mk).remove().catch(function () {});
            }
        });
    }

    function pruneExpiredTrashItems(list) {
        if (!Array.isArray(list)) return { items: [], changed: false };
        const now = Date.now();
        const kept = list.filter(function (item) {
            if (!item || !item.id || typeof item.deletedAt !== 'number') return false;
            const exp = typeof item.expiresAt === 'number' ? item.expiresAt : (item.deletedAt + TRASH_TTL_MS);
            return exp > now;
        });
        return { items: kept, changed: kept.length !== list.length };
    }

    function loadTrashListFromIDB() {
        return trashIdbGet(TRASH_IDB_KEY).then(function (raw) {
            const pruned = pruneExpiredTrashItems(Array.isArray(raw) ? raw : []);
            trashItemsCache = pruned.items;
            if (pruned.changed) {
                return trashIdbPut(TRASH_IDB_KEY, pruned.items).then(function () {
                    updateTrashButtonBadge();
                    return pruned.items;
                });
            }
            updateTrashButtonBadge();
            return pruned.items;
        });
    }

    function saveTrashListWithQuotaRetry(list) {
        const working = list.slice();
        function attempt() {
            return trashIdbPut(TRASH_IDB_KEY, working).then(function (res) {
                if (res.ok) {
                    trashItemsCache = working;
                    updateTrashButtonBadge();
                    return { ok: true, trimmed: list.length - working.length };
                }
                if (working.length > 1) {
                    working.pop(); // При нестачі місця на диску прибираємо найстаріший запис у кошику
                    return attempt();
                }
                return { ok: false, trimmed: 0 };
            });
        }
        return attempt();
    }

    function addItemToTrash(entry) {
        return loadTrashListFromIDB().then(function (current) {
            const next = [entry].concat(current);
            return saveTrashListWithQuotaRetry(next);
        });
    }

    function formatTrashTimeLeft(expiresAt) {
        const diffMs = Math.max(0, expiresAt - Date.now());
        const totalMin = Math.floor(diffMs / 60000);
        if (totalMin < 1) return 'менше 1 хв';
        const hours = Math.floor(totalMin / 60);
        const mins = totalMin % 60;
        if (hours === 0) return mins + ' хв';
        if (mins === 0) return hours + ' год';
        return hours + ' год ' + mins + ' хв';
    }

    function formatTrashDeletedAt(ts) {
        const d = new Date(ts);
        const now = new Date();
        const timePart = d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
        const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
        return sameDay ? ('сьогодні о ' + timePart) : ('вчора о ' + timePart);
    }

    function updateTrashButtonBadge() {
        const btn = document.getElementById('vlbTrashToggleBtn');
        const badge = document.getElementById('vlbTrashCountBadge');
        if (!btn) return;
        const count = trashItemsCache.length;
        if (count > 0) {
            btn.className = 'relative flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 hover:text-white border border-amber-500/55 text-xs font-bold transition cursor-pointer shadow-sm';
            btn.title = 'Кошик: видалених елементів ' + count + ' (зберігаються 24 години, Ctrl+Z — повернути останнє)';
            if (badge) {
                badge.textContent = String(count);
                badge.classList.remove('hidden');
            }
        } else {
            btn.className = 'relative flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-gray-900 hover:bg-indigo-600 text-gray-300 hover:text-white border border-gray-700 hover:border-indigo-400 text-xs font-bold transition cursor-pointer shadow-sm';
            btn.title = 'Кошик порожній (видалені картки, уроки та папки зберігаються тут 24 години)';
            if (badge) {
                badge.textContent = '0';
                badge.classList.add('hidden');
            }
        }
    }

    function ensureTrashHeaderButton() {
        const controlsWrap = document.getElementById('vlbAlwaysVisibleControls');
        if (!controlsWrap || document.getElementById('vlbTrashToggleBtn')) return;
        const trashBtn = document.createElement('button');
        trashBtn.type = 'button';
        trashBtn.id = 'vlbTrashToggleBtn';
        trashBtn.innerHTML = '<span>🗑️</span><span id="vlbTrashCountBadge" class="hidden px-1.5 py-0.2 rounded-full bg-amber-500 text-gray-950 text-[10px] font-extrabold leading-tight">0</span>';
        trashBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            openTrashModal();
        });
        controlsWrap.insertBefore(trashBtn, controlsWrap.firstChild);
        updateTrashButtonBadge();
    }

    function ensureTrashConfirmModalExists() {
        if (document.getElementById('vlbTrashConfirmModal')) return;
        const modal = document.createElement('div');
        modal.id = 'vlbTrashConfirmModal';
        modal.className = 'fixed inset-0 z-50 hidden modal-bg flex items-center justify-center p-4';
        modal.innerHTML =
            '<div class="bg-[#111827] border border-gray-700 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">' +
                '<div class="flex items-center justify-between gap-2">' +
                    '<h4 id="vlbTrashConfirmTitle" class="font-bold text-sm sm:text-base text-white">Підтвердження видалення</h4>' +
                    '<button type="button" id="vlbTrashConfirmCloseX" class="text-gray-400 hover:text-white px-2 py-0.5 rounded hover:bg-gray-800 cursor-pointer">✕</button>' +
                '</div>' +
                '<div id="vlbTrashConfirmBody" class="text-xs sm:text-sm text-gray-300 space-y-2.5"></div>' +
                '<div class="flex justify-end gap-2 pt-2 border-t border-gray-800">' +
                    '<button type="button" id="vlbTrashConfirmCancelBtn" class="px-4 py-2 rounded-xl text-xs font-medium bg-gray-800 hover:bg-gray-700 text-gray-300 cursor-pointer">Скасувати</button>' +
                    '<button type="button" id="vlbTrashConfirmOkBtn" class="px-5 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer">Видалити</button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(modal);

        document.getElementById('vlbTrashConfirmCloseX').addEventListener('click', closeTrashConfirmModal);
        document.getElementById('vlbTrashConfirmCancelBtn').addEventListener('click', closeTrashConfirmModal);
        modal.addEventListener('click', function (e) {
            if (e.target === modal) closeTrashConfirmModal();
        });
        document.getElementById('vlbTrashConfirmOkBtn').addEventListener('click', function () {
            if (typeof trashConfirmCallback === 'function') {
                const fn = trashConfirmCallback;
                trashConfirmCallback = null;
                fn();
            } else {
                closeTrashConfirmModal();
            }
        });
    }

    function openTrashConfirmModal(title, bodyHtml, okText, onConfirm) {
        ensureTrashConfirmModalExists();
        document.getElementById('vlbTrashConfirmTitle').textContent = title;
        document.getElementById('vlbTrashConfirmBody').innerHTML = bodyHtml;
        const okBtn = document.getElementById('vlbTrashConfirmOkBtn');
        okBtn.textContent = okText || 'Видалити';
        okBtn.disabled = false;
        trashConfirmCallback = onConfirm;
        document.getElementById('vlbTrashConfirmModal').classList.remove('hidden');
    }

    function closeTrashConfirmModal() {
        const modal = document.getElementById('vlbTrashConfirmModal');
        if (modal) modal.classList.add('hidden');
        trashConfirmCallback = null;
    }

    function showUndoDeleteToast(messageText, trashId, savedOk) {
        const area = document.getElementById('toastArea');
        if (!area) return;

        // Залишаємо максимум 2 плашки скасування одночасно, щоб не захаращувати екран
        const existing = area.querySelectorAll('[data-vlb-undo-toast="1"]');
        if (existing.length >= 2 && existing[0].parentNode) {
            existing[0].parentNode.removeChild(existing[0]);
        }

        const el = document.createElement('div');
        el.dataset.vlbUndoToast = '1';
        el.className = 'pointer-events-auto flex items-center gap-2.5 px-4 py-2.5 rounded-xl border shadow-2xl text-xs font-medium transition-all duration-300 ' +
            (savedOk
                ? 'bg-[#111827]/98 border-amber-500/65 text-gray-100'
                : 'bg-rose-950/95 border-rose-500/70 text-rose-100');

        el.innerHTML =
            '<div class="flex flex-col min-w-0">' +
                '<span class="font-semibold text-white">' + VLB.escapeHtml(messageText) + '</span>' +
                '<span class="text-[10px] text-gray-400">' +
                    (savedOk ? 'У кошику ще 24 год • Ctrl+Z для повернення' : 'Не вдалося зберегти копію в кошик цього браузера') +
                '</span>' +
            '</div>' +
            (savedOk
                ? '<button type="button" data-undo-now="1" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer shrink-0 shadow transition">↩️ Скасувати</button>'
                : '') +
            '<button type="button" data-undo-dismiss="1" class="text-gray-400 hover:text-white px-1 py-0.5 text-xs cursor-pointer shrink-0">✕</button>';

        let hideTimer = null;
        const removeToast = function () {
            if (hideTimer) clearTimeout(hideTimer);
            el.classList.add('opacity-0', 'translate-y-2');
            setTimeout(function () {
                if (el.parentNode) el.parentNode.removeChild(el);
            }, 250);
        };
        const scheduleHide = function (ms) {
            if (hideTimer) clearTimeout(hideTimer);
            hideTimer = setTimeout(removeToast, ms);
        };

        el.addEventListener('mouseenter', function () {
            if (hideTimer) clearTimeout(hideTimer);
        });
        el.addEventListener('mouseleave', function () {
            scheduleHide(3000);
        });

        const undoBtn = el.querySelector('[data-undo-now]');
        if (undoBtn) {
            undoBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                undoBtn.disabled = true;
                undoBtn.textContent = '⏳...';
                restoreTrashItem(trashId).then(function () {
                    removeToast();
                });
            });
        }
        const dismissBtn = el.querySelector('[data-undo-dismiss]');
        if (dismissBtn) {
            dismissBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                removeToast();
            });
        }

        area.appendChild(el);
        scheduleHide(8500);
    }

    function showRestoredJumpToast(messageText, jumpTarget, mediaFailed) {
        const area = document.getElementById('toastArea');
        if (!area) {
            VLB.showToast(messageText, 'emerald');
            return;
        }
        const state = VLB.getState();
        const isSameBoard = jumpTarget && state && state.activeBoardId === jumpTarget.boardId;

        const el = document.createElement('div');
        el.className = 'pointer-events-auto flex items-center gap-2.5 px-4 py-2.5 rounded-xl border shadow-2xl text-xs font-medium bg-emerald-950/95 border-emerald-500/65 text-emerald-100 transition-all duration-300';
        el.innerHTML =
            '<div class="flex flex-col min-w-0">' +
                '<span class="font-bold text-white">✅ ' + VLB.escapeHtml(messageText) + '</span>' +
                (mediaFailed ? '<span class="text-[10px] text-amber-300">Локально повернуто, але частину фото не вдалося завантажити у хмару (перевірте інтернет)</span>' : '') +
            '</div>' +
            ((jumpTarget && jumpTarget.boardId && !isSameBoard)
                ? '<button type="button" data-restored-jump="1" class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer shrink-0">🎯 Перейти</button>'
                : '');

        const jumpBtn = el.querySelector('[data-restored-jump]');
        if (jumpBtn) {
            jumpBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                const tm = document.getElementById('vlbTrashModal');
                if (tm) tm.classList.add('hidden');
                jumpToBoardLessonCard(jumpTarget.boardId, jumpTarget.lessonId || '', jumpTarget.cardId || '');
                if (el.parentNode) el.parentNode.removeChild(el);
            });
        }

        area.appendChild(el);
        setTimeout(function () {
            el.classList.add('opacity-0', 'translate-y-2');
            setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 250);
        }, mediaFailed ? 6500 : 4200);
    }

    function pulseRestoredElementInDOM(jumpTarget) {
        if (!jumpTarget) return;
        setTimeout(function () {
            if (jumpTarget.cardId) {
                const cEl = document.querySelector('#lessonsContainer .card-thumb-box[data-card-id="' + jumpTarget.cardId + '"]');
                if (cEl) {
                    cEl.style.transition = 'outline 0.2s ease, transform 0.2s ease, box-shadow 0.2s ease';
                    cEl.style.outline = '3.5px solid #10b981';
                    cEl.style.boxShadow = '0 0 22px rgba(16, 185, 129, 0.7)';
                    cEl.style.transform = 'scale(1.06)';
                    cEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
                    setTimeout(function () {
                        cEl.style.outline = '';
                        cEl.style.boxShadow = '';
                        cEl.style.transform = '';
                    }, 1900);
                    return;
                }
            }
            if (jumpTarget.lessonId) {
                const lEl = document.querySelector('#lessonsContainer section[data-lesson-id="' + jumpTarget.lessonId + '"]');
                if (lEl) {
                    lEl.style.transition = 'box-shadow 0.25s ease';
                    lEl.style.boxShadow = '0 0 0 3px #10b981, 0 0 22px rgba(16, 185, 129, 0.45)';
                    lEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    setTimeout(function () { lEl.style.boxShadow = ''; }, 2000);
                }
            }
        }, 70);
    }

    /* --- М'яке видалення картки --- */
    function handleSoftDeleteCard(lessonId, cardId, domCard) {
        const lockKey = 'card:' + cardId;
        if (trashDeletingLocks[lockKey]) return;

        const found = VLB.findLessonAndCard(lessonId, cardId);
        if (!found || !found.lesson || !found.card || !found.board) return;

        trashDeletingLocks[lockKey] = true;
        if (domCard) {
            domCard.style.opacity = '0.35';
            domCard.style.pointerEvents = 'none';
        }

        const board = found.board;
        const lesson = found.lesson;
        const cardClone = JSON.parse(JSON.stringify(found.card));
        const mKey = getTrashMediaKey(cardClone);
        const now = Date.now();

        collectMediaSnapshotsForCards([cardClone]).then(function (snapshots) {
            const curIdx = (lesson.cards || []).findIndex(function (c) { return c.id === cardId; });
            if (curIdx === -1) return;

            const entry = {
                id: 'tr_' + now + '_' + Math.random().toString(36).slice(2, 6),
                kind: 'card',
                deletedAt: now,
                expiresAt: now + TRASH_TTL_MS,
                boardId: board.id,
                boardName: VLB.getBoardFullTitle(board.id) || board.name || 'Дошка',
                boardShortName: board.name || 'Дошка',
                parentId: board.parentId || null,
                lessonId: lesson.id,
                lessonNumber: lesson.number || 'Урок',
                lessonTitle: lesson.title || '',
                cardIndex: curIdx,
                data: cardClone,
                mediaSnapshots: snapshots
            };

            return addItemToTrash(entry).then(function (saveRes) {
                const freshIdx = (lesson.cards || []).findIndex(function (c) { return c.id === cardId; });
                if (freshIdx !== -1) {
                    lesson.cards.splice(freshIdx, 1);
                }
                if (domCard && domCard.parentNode) {
                    domCard.parentNode.removeChild(domCard);
                } else {
                    VLB.renderLessonsList();
                }
                if (saveRes.ok && mKey) {
                    cleanupUnusedMediaAfterTrash([mKey]);
                }
                VLB.saveState();
                const shortLabel = cardClone.title
                    ? ('Картку «' + cardClone.title.slice(0, 32) + '» видалено')
                    : 'Картку видалено';
                showUndoDeleteToast(shortLabel, entry.id, saveRes.ok);
            });
        }).finally(function () {
            delete trashDeletingLocks[lockKey];
        });
    }

    /* --- М'яке видалення рядка уроку --- */
    function handleSoftDeleteLesson(lessonId) {
        const found = VLB.findLessonAndCard(lessonId, null);
        if (!found || !found.board || !found.lesson) return;
        const board = found.board;
        const lesson = found.lesson;
        const cardsCount = Array.isArray(lesson.cards) ? lesson.cards.length : 0;

        openTrashConfirmModal(
            '🗑️ Видалити «' + (lesson.number || 'Урок') + '»?',
            '<p>Урок' + (lesson.title ? (' (<b>' + VLB.escapeHtml(lesson.title) + '</b>)') : '') + ' та його картки (<b>' + cardsCount + ' шт.</b>) буде переміщено в Кошик.</p>' +
            '<div class="text-[11px] text-emerald-300 bg-emerald-950/50 border border-emerald-600/40 rounded-xl px-3 py-2">🛡️ Запис зберігатиметься локально в цьому браузері <b>24 години</b> — ви зможете повернути урок у будь-який момент (0 байт навантаження на Firebase).</div>',
            'У кошик',
            function () {
                const lockKey = 'lesson:' + lessonId;
                if (trashDeletingLocks[lockKey]) return;
                trashDeletingLocks[lockKey] = true;

                const okBtn = document.getElementById('vlbTrashConfirmOkBtn');
                if (okBtn) {
                    okBtn.disabled = true;
                    okBtn.textContent = '⏳ Зберігаю...';
                }

                const lessonClone = JSON.parse(JSON.stringify(lesson));
                const cardsList = Array.isArray(lessonClone.cards) ? lessonClone.cards : [];
                const mediaKeys = cardsList.map(getTrashMediaKey).filter(Boolean);
                const now = Date.now();

                collectMediaSnapshotsForCards(cardsList).then(function (snapshots) {
                    const curIdx = (board.lessons || []).findIndex(function (l) { return l.id === lessonId; });
                    if (curIdx === -1) return;

                    const entry = {
                        id: 'tr_' + now + '_' + Math.random().toString(36).slice(2, 6),
                        kind: 'lesson',
                        deletedAt: now,
                        expiresAt: now + TRASH_TTL_MS,
                        boardId: board.id,
                        boardName: VLB.getBoardFullTitle(board.id) || board.name || 'Дошка',
                        boardShortName: board.name || 'Дошка',
                        parentId: board.parentId || null,
                        lessonId: lesson.id,
                        lessonNumber: lesson.number || 'Урок',
                        lessonTitle: lesson.title || '',
                        lessonIndex: curIdx,
                        cardsCount: cardsList.length,
                        data: lessonClone,
                        mediaSnapshots: snapshots
                    };

                    return addItemToTrash(entry).then(function (saveRes) {
                        board.lessons = (board.lessons || []).filter(function (l) { return l.id !== lessonId; });
                        if (saveRes.ok && mediaKeys.length > 0) {
                            cleanupUnusedMediaAfterTrash(mediaKeys);
                        }
                        closeTrashConfirmModal();
                        VLB.saveState();
                        VLB.renderApp();
                        showUndoDeleteToast('Урок «' + (lessonClone.number || 'Урок') + '» переміщено в кошик', entry.id, saveRes.ok);
                    });
                }).finally(function () {
                    delete trashDeletingLocks[lockKey];
                    closeTrashConfirmModal();
                });
            }
        );
    }

    /* --- М'яке видалення дошки / піддошки --- */
    function collectBoardSubtreeIds(rootBoardId) {
        const ids = [];
        const visited = {};
        function walk(bId) {
            if (!bId || visited[bId]) return;
            visited[bId] = true;
            ids.push(bId);
            const children = VLB.getChildBoards(bId);
            children.forEach(function (ch) { walk(ch.id); });
        }
        walk(rootBoardId);
        return ids;
    }

    function handleSoftDeleteBoard(boardId) {
        const state = VLB.getState();
        const targetBoard = VLB.getBoardById(boardId);
        if (!state || !targetBoard) return;

        const subtreeIds = collectBoardSubtreeIds(boardId);
        const subtreeIdSet = {};
        subtreeIds.forEach(function (id) { subtreeIdSet[id] = true; });

        let lessonsCount = 0;
        let cardsCount = 0;
        const subtreeBoards = [];
        (state.boards || []).forEach(function (b, idx) {
            if (!subtreeIdSet[b.id]) return;
            subtreeBoards.push({ index: idx, board: b });
            const ls = Array.isArray(b.lessons) ? b.lessons : [];
            lessonsCount += ls.length;
            ls.forEach(function (l) {
                cardsCount += Array.isArray(l.cards) ? l.cards.length : 0;
            });
        });
        const subboardsCount = Math.max(0, subtreeBoards.length - 1);

        openTrashConfirmModal(
            '🗑️ Видалити «' + targetBoard.name + '»?',
            '<p>Папку буде переміщено в Кошик разом із піддошками (<b>' + subboardsCount + ' шт.</b>), уроками (<b>' + lessonsCount + ' шт.</b>) та завданнями (<b>' + cardsCount + ' шт.</b>).</p>' +
            '<div class="text-[11px] text-emerald-300 bg-emerald-950/50 border border-emerald-600/40 rounded-xl px-3 py-2">🛡️ Запис зберігатиметься локально в цьому браузері <b>24 години</b> — усе дерево можна повернути одним кліком.</div>',
            'У кошик',
            function () {
                const lockKey = 'board:' + boardId;
                if (trashDeletingLocks[lockKey]) return;
                trashDeletingLocks[lockKey] = true;

                const okBtn = document.getElementById('vlbTrashConfirmOkBtn');
                if (okBtn) {
                    okBtn.disabled = true;
                    okBtn.textContent = '⏳ Зберігаю...';
                }

                const clonedSubtree = subtreeBoards.map(function (item) {
                    return { index: item.index, board: JSON.parse(JSON.stringify(item.board)) };
                });
                const allCards = [];
                clonedSubtree.forEach(function (item) {
                    (item.board.lessons || []).forEach(function (l) {
                        (l.cards || []).forEach(function (c) { allCards.push(c); });
                    });
                });
                const mediaKeys = allCards.map(getTrashMediaKey).filter(Boolean);
                const now = Date.now();
                const fullTitle = VLB.getBoardFullTitle(boardId) || targetBoard.name;
                const parentId = targetBoard.parentId || null;

                collectMediaSnapshotsForCards(allCards).then(function (snapshots) {
                    const entry = {
                        id: 'tr_' + now + '_' + Math.random().toString(36).slice(2, 6),
                        kind: 'board',
                        deletedAt: now,
                        expiresAt: now + TRASH_TTL_MS,
                        boardId: boardId,
                        boardName: fullTitle,
                        boardShortName: targetBoard.name,
                        parentId: parentId,
                        subboardsCount: subboardsCount,
                        lessonsCount: lessonsCount,
                        cardsCount: cardsCount,
                        data: clonedSubtree,
                        mediaSnapshots: snapshots
                    };

                    return addItemToTrash(entry).then(function (saveRes) {
                        state.boards = (state.boards || []).filter(function (b) { return !subtreeIdSet[b.id]; });
                        if (state.activeBoardId && subtreeIdSet[state.activeBoardId]) {
                            state.activeBoardId = parentId;
                        }
                        if (state.boards.length === 0) {
                            state.boards = [
                                { id: 'b_root_students', name: '👥 УЧНІ', parentId: null, lessons: [] },
                                { id: 'b_root_topics', name: '📚 ТЕМИ', parentId: null, lessons: [] }
                            ];
                            state.activeBoardId = null;
                            state.activeLessonId = null;
                        }
                        if (saveRes.ok && mediaKeys.length > 0) {
                            cleanupUnusedMediaAfterTrash(mediaKeys);
                        }
                        closeTrashConfirmModal();
                        VLB.saveState();
                        VLB.renderApp();
                        showUndoDeleteToast('Папку «' + targetBoard.name + '» переміщено в кошик', entry.id, saveRes.ok);
                    });
                }).finally(function () {
                    delete trashDeletingLocks[lockKey];
                    closeTrashConfirmModal();
                });
            }
        );
    }

    /* --- Відновлення з кошика --- */
    function restoreTrashItem(trashId) {
        if (!trashId || trashRestoringLocks[trashId]) return Promise.resolve(false);
        trashRestoringLocks[trashId] = true;

        return loadTrashListFromIDB().then(function (list) {
            const idx = list.findIndex(function (it) { return it.id === trashId; });
            if (idx === -1) {
                VLB.showToast('Цей запис уже відновлено або минула доба', 'info');
                renderTrashModalList();
                return false;
            }

            const item = list[idx];
            const state = VLB.getState();
            if (!state) return false;
            if (!Array.isArray(state.boards)) state.boards = [];

            const snapshots = item.mediaSnapshots || {};
            const snapKeys = Object.keys(snapshots);
            const usedBefore = {};
            snapKeys.forEach(function (mk) {
                usedBefore[mk] = isMediaKeyUsedInState(mk);
            });

            let jumpTarget = null;
            let restoredLabel = 'Відновлено';

            if (item.kind === 'card') {
                let board = VLB.getBoardById(item.boardId);
                if (!board) {
                    const safeParent = (item.parentId && VLB.getBoardById(item.parentId)) ? item.parentId : null;
                    board = {
                        id: item.boardId,
                        name: item.boardShortName || String(item.boardName || 'Відновлена дошка').split(' › ').pop(),
                        parentId: safeParent,
                        lessons: []
                    };
                    state.boards.push(board);
                }
                if (!Array.isArray(board.lessons)) board.lessons = [];
                let lesson = board.lessons.find(function (l) { return l.id === item.lessonId; });
                if (!lesson) {
                    lesson = {
                        id: item.lessonId,
                        number: item.lessonNumber || 'Відновлений урок',
                        title: item.lessonTitle || '',
                        date: '',
                        cards: []
                    };
                    board.lessons.push(lesson);
                }
                if (!Array.isArray(lesson.cards)) lesson.cards = [];

                const cardObj = JSON.parse(JSON.stringify(item.data));
                if (lesson.cards.some(function (c) { return c.id === cardObj.id; })) {
                    cardObj.id = 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
                }
                const targetPos = Math.max(0, Math.min(typeof item.cardIndex === 'number' ? item.cardIndex : lesson.cards.length, lesson.cards.length));
                lesson.cards.splice(targetPos, 0, cardObj);
                jumpTarget = { boardId: board.id, lessonId: lesson.id, cardId: cardObj.id };
                restoredLabel = 'Картку повернуто в «' + board.name + ' • ' + lesson.number + '»';
            } else if (item.kind === 'lesson') {
                let board = VLB.getBoardById(item.boardId);
                if (!board) {
                    const safeParent = (item.parentId && VLB.getBoardById(item.parentId)) ? item.parentId : null;
                    board = {
                        id: item.boardId,
                        name: item.boardShortName || String(item.boardName || 'Відновлена дошка').split(' › ').pop(),
                        parentId: safeParent,
                        lessons: []
                    };
                    state.boards.push(board);
                }
                if (!Array.isArray(board.lessons)) board.lessons = [];
                const lessonObj = JSON.parse(JSON.stringify(item.data));
                if (board.lessons.some(function (l) { return l.id === lessonObj.id; })) {
                    lessonObj.id = 'l_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
                }
                const targetPos = Math.max(0, Math.min(typeof item.lessonIndex === 'number' ? item.lessonIndex : board.lessons.length, board.lessons.length));
                board.lessons.splice(targetPos, 0, lessonObj);
                state.activeLessonId = lessonObj.id;
                jumpTarget = { boardId: board.id, lessonId: lessonObj.id, cardId: '' };
                restoredLabel = 'Урок «' + (lessonObj.number || 'Урок') + '» повернуто в «' + board.name + '»';
            } else if (item.kind === 'board') {
                const sorted = (Array.isArray(item.data) ? item.data.slice() : []).sort(function (a, b) {
                    return (a.index || 0) - (b.index || 0);
                });
                sorted.forEach(function (entryObj) {
                    if (!entryObj || !entryObj.board) return;
                    if (VLB.getBoardById(entryObj.board.id)) return;
                    const bClone = JSON.parse(JSON.stringify(entryObj.board));
                    const pos = Math.max(0, Math.min(typeof entryObj.index === 'number' ? entryObj.index : state.boards.length, state.boards.length));
                    state.boards.splice(pos, 0, bClone);
                });
                const rootRestored = VLB.getBoardById(item.boardId);
                if (rootRestored && rootRestored.parentId && !VLB.getBoardById(rootRestored.parentId)) {
                    rootRestored.parentId = null;
                }
                jumpTarget = { boardId: item.boardId, lessonId: '', cardId: '' };
                restoredLabel = 'Папку «' + (item.boardShortName || item.boardName) + '» повернуто';
            }

            // Повертаємо повнорозмірні картинки назад у IndexedDB та Firebase card_media
            const fbRef = getFirebaseMediaRootRef();
            let mediaUploadFailed = false;
            const mediaTasks = snapKeys.map(function (mk) {
                const arr = snapshots[mk];
                if (!Array.isArray(arr) || arr.length === 0) return Promise.resolve();
                return trashIdbPut('media_' + mk, arr).then(function () {
                    if (!usedBefore[mk] && fbRef) {
                        return fbRef.child(mk).set({
                            gallery: arr,
                            updatedAt: Date.now()
                        }).catch(function () {
                            mediaUploadFailed = true;
                        });
                    }
                });
            });

            const remaining = list.filter(function (it) { return it.id !== trashId; });
            return Promise.all(mediaTasks).then(function () {
                return trashIdbPut(TRASH_IDB_KEY, remaining);
            }).then(function () {
                trashItemsCache = remaining;
                updateTrashButtonBadge();
                VLB.saveState();
                VLB.renderApp();
                renderTrashModalList();
                if (jumpTarget && state.activeBoardId === jumpTarget.boardId) {
                    pulseRestoredElementInDOM(jumpTarget);
                }
                showRestoredJumpToast(restoredLabel, jumpTarget, mediaUploadFailed);
                return true;
            });
        }).finally(function () {
            delete trashRestoringLocks[trashId];
        });
    }

    function permanentDeleteTrashItem(trashId) {
        return loadTrashListFromIDB().then(function (list) {
            const remaining = list.filter(function (it) { return it.id !== trashId; });
            return trashIdbPut(TRASH_IDB_KEY, remaining).then(function () {
                trashItemsCache = remaining;
                updateTrashButtonBadge();
                renderTrashModalList();
            });
        });
    }

    function clearAllTrashItems() {
        return trashIdbPut(TRASH_IDB_KEY, []).then(function () {
            trashItemsCache = [];
            updateTrashButtonBadge();
            renderTrashModalList();
            VLB.showToast('Кошик очищено', 'info');
        });
    }

    /* --- Модальне вікно Кошика --- */
    function ensureTrashModalExists() {
        if (document.getElementById('vlbTrashModal')) return;
        const modal = document.createElement('div');
        modal.id = 'vlbTrashModal';
        modal.className = 'fixed inset-0 z-50 hidden modal-bg flex items-center justify-center p-3 sm:p-4';
        modal.innerHTML =
            '<div class="bg-[#111827] border-2 border-amber-500/55 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">' +
                '<div class="px-5 py-3.5 bg-gray-900 border-b border-gray-800 flex items-center justify-between gap-2">' +
                    '<div class="flex items-center gap-2 min-w-0">' +
                        '<span class="px-2 py-0.5 rounded-lg bg-amber-500 text-gray-950 text-xs font-extrabold">🗑️</span>' +
                        '<h3 id="vlbTrashModalTitle" class="font-bold text-sm sm:text-base text-white truncate">Кошик (пам’ять 24 години)</h3>' +
                    '</div>' +
                    '<button type="button" id="vlbTrashCloseTopBtn" class="text-gray-400 hover:text-white px-2 py-1 rounded-lg hover:bg-gray-800 cursor-pointer">✕</button>' +
                '</div>' +
                '<div class="px-5 py-2.5 bg-gray-900/65 border-b border-gray-800 space-y-2">' +
                    '<div class="text-[11px] text-gray-300 flex items-center gap-2">' +
                        '<span class="text-emerald-400 shrink-0">🟢</span>' +
                        '<span>Зберігається <b>локально в цьому браузері 1 добу</b> — не витрачає місце й трафік Firebase. Через 24 години записи очищаються автоматично.</span>' +
                    '</div>' +
                    '<div id="vlbTrashFilterBar" class="hidden flex items-center gap-1.5 flex-wrap text-[11px]"></div>' +
                '</div>' +
                '<div id="vlbTrashListBody" class="p-4 overflow-y-auto space-y-2.5 flex-1 bg-[#0b101d]"></div>' +
                '<div class="px-5 py-3 bg-gray-900 border-t border-gray-800 flex flex-wrap items-center justify-between gap-2">' +
                    '<button type="button" id="vlbTrashClearAllBtn" class="px-3 py-1.5 rounded-xl bg-rose-950/70 hover:bg-rose-700 border border-rose-500/45 text-rose-200 hover:text-white text-xs font-semibold cursor-pointer transition disabled:opacity-35 disabled:cursor-not-allowed">🧹 Очистити все</button>' +
                    '<div class="flex items-center gap-2 ml-auto">' +
                        '<button type="button" id="vlbTrashRestoreLatestBtn" class="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer transition shadow disabled:opacity-35 disabled:cursor-not-allowed">↩️ Повернути останнє (Ctrl+Z)</button>' +
                        '<button type="button" id="vlbTrashCloseBottomBtn" class="px-4 py-1.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-semibold cursor-pointer">Закрити</button>' +
                    '</div>' +
                '</div>' +
            '</div>';

        document.body.appendChild(modal);

        const closeModal = function () { modal.classList.add('hidden'); };
        document.getElementById('vlbTrashCloseTopBtn').addEventListener('click', closeModal);
        document.getElementById('vlbTrashCloseBottomBtn').addEventListener('click', closeModal);
        modal.addEventListener('click', function (e) {
            if (e.target === modal) closeModal();
        });

        document.getElementById('vlbTrashFilterBar').addEventListener('click', function (e) {
            const btn = e.target.closest('[data-trash-filter]');
            if (!btn) return;
            trashFilterKind = btn.dataset.trashFilter;
            renderTrashModalList();
        });

        document.getElementById('vlbTrashRestoreLatestBtn').addEventListener('click', function () {
            if (trashItemsCache.length === 0) return;
            restoreTrashItem(trashItemsCache[0].id);
        });

        document.getElementById('vlbTrashClearAllBtn').addEventListener('click', function () {
            if (trashItemsCache.length === 0) return;
            openTrashConfirmModal(
                '🧹 Очистити весь кошик?',
                '<p>Усі збережені за останню добу записи (<b>' + trashItemsCache.length + ' шт.</b>) буде видалено остаточно без можливості відновлення.</p>',
                'Очистити назавжди',
                function () {
                    closeTrashConfirmModal();
                    clearAllTrashItems();
                }
            );
        });

        document.getElementById('vlbTrashListBody').addEventListener('click', function (e) {
            const restBtn = e.target.closest('[data-trash-restore-id]');
            if (restBtn) {
                e.stopPropagation();
                restBtn.disabled = true;
                restBtn.textContent = '⏳...';
                restoreTrashItem(restBtn.dataset.trashRestoreId);
                return;
            }
            const delBtn = e.target.closest('[data-trash-purge-id]');
            if (delBtn) {
                e.stopPropagation();
                permanentDeleteTrashItem(delBtn.dataset.trashPurgeId);
            }
        });
    }

    function openTrashModal() {
        ensureTrashModalExists();
        trashFilterKind = 'all';
        document.getElementById('vlbTrashModal').classList.remove('hidden');
        loadTrashListFromIDB().then(function () {
            renderTrashModalList();
        });
    }

    function renderTrashModalList() {
        const body = document.getElementById('vlbTrashListBody');
        const titleEl = document.getElementById('vlbTrashModalTitle');
        const filterBar = document.getElementById('vlbTrashFilterBar');
        const clearBtn = document.getElementById('vlbTrashClearAllBtn');
        const restoreLatestBtn = document.getElementById('vlbTrashRestoreLatestBtn');
        if (!body) return;

        const all = trashItemsCache.slice();
        if (titleEl) {
            titleEl.textContent = all.length > 0
                ? ('Кошик — ' + all.length + ' шт. (пам’ять 24 години)')
                : 'Кошик (пам’ять 24 години)';
        }
        if (clearBtn) clearBtn.disabled = all.length === 0;
        if (restoreLatestBtn) restoreLatestBtn.disabled = all.length === 0;

        if (filterBar) {
            if (all.length > 2) {
                const counts = { all: all.length, card: 0, lesson: 0, board: 0 };
                all.forEach(function (it) {
                    if (counts[it.kind] !== undefined) counts[it.kind]++;
                });
                const tabs = [
                    { k: 'all', lbl: 'Усі (' + counts.all + ')' },
                    { k: 'card', lbl: 'Картки (' + counts.card + ')' },
                    { k: 'lesson', lbl: 'Уроки (' + counts.lesson + ')' },
                    { k: 'board', lbl: 'Папки (' + counts.board + ')' }
                ];
                filterBar.innerHTML = tabs.map(function (t) {
                    const act = trashFilterKind === t.k;
                    return '<button type="button" data-trash-filter="' + t.k + '" class="px-2.5 py-1 rounded-lg font-bold cursor-pointer transition ' +
                        (act ? 'bg-amber-500 text-gray-950' : 'bg-gray-800 text-gray-300 hover:bg-gray-700') + '">' +
                        t.lbl + '</button>';
                }).join('');
                filterBar.classList.remove('hidden');
            } else {
                filterBar.classList.add('hidden');
                filterBar.innerHTML = '';
            }
        }

        const items = trashFilterKind === 'all'
            ? all
            : all.filter(function (it) { return it.kind === trashFilterKind; });

        if (items.length === 0) {
            body.innerHTML =
                '<div class="text-center py-12 text-gray-400 space-y-2">' +
                    '<div class="text-3xl">✨</div>' +
                    '<div class="text-sm font-semibold text-gray-300">' +
                        (all.length === 0 ? 'Кошик порожній' : 'У цій категорії немає видалених елементів') +
                    '</div>' +
                    '<div class="text-xs text-gray-500">Усе, що ви випадково видалите, потрапить сюди на 24 години. Також працює швидка клавіша <b>Ctrl+Z</b>.</div>' +
                '</div>';
            return;
        }

        let html = '';
        items.forEach(function (it) {
            const exp = typeof it.expiresAt === 'number' ? it.expiresAt : (it.deletedAt + TRASH_TTL_MS);
            const metaLine = 'Видалено ' + formatTrashDeletedAt(it.deletedAt) + ' • залишилось ' + formatTrashTimeLeft(exp);
            let previewHtml = '';
            let badgeHtml = '';
            let mainTitle = '';
            let whereText = '';
            let subDetail = '';

            if (it.kind === 'card' && it.data) {
                const c = it.data;
                const isTxt = isTextTaskCard(c);
                const cType = isTxt ? 'text' : VLB.classifyCard(c);
                const galCount = c.galleryCount || 1;
                const fInfo = isTxt
                    ? { frameClass: 'frame-text', badgeText: '📝 Текст', badgeClass: 'bg-amber-500 text-gray-950' }
                    : VLB.getFrameInfo(cType, galCount);
                previewHtml =
                    '<div class="h-14 w-20 rounded-lg bg-gray-950 overflow-hidden flex items-center justify-center shrink-0 ' + fInfo.frameClass + '">' +
                        '<img src="' + (c.image || '') + '" class="h-full w-auto max-w-full object-contain">' +
                    '</div>';
                badgeHtml = '<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold ' + fInfo.badgeClass + '">' + fInfo.badgeText + '</span>';
                mainTitle = c.title || (isTxt ? 'Текстове завдання' : (c.url ? c.url.split(BS).pop().split('/').pop() : 'Картка завдання'));
                whereText = '📍 ' + (it.boardName || 'Дошка') + ' › ' + (it.lessonNumber || 'Урок') + (it.lessonTitle ? (' (' + it.lessonTitle + ')') : '');
                subDetail = c.url ? c.url : (isTxt ? String(c.textContent || '').slice(0, 70) : '');
            } else if (it.kind === 'lesson') {
                previewHtml = '<div class="h-14 w-20 rounded-lg bg-indigo-950/70 border border-indigo-500/45 flex flex-col items-center justify-center shrink-0 text-indigo-200"><span class="text-xl leading-none">📋</span><span class="text-[9px] font-bold mt-1">' + (it.cardsCount || 0) + ' карт.</span></div>';
                badgeHtml = '<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-indigo-600 text-white">Урок</span>';
                mainTitle = (it.lessonNumber || 'Урок') + (it.lessonTitle ? (' — ' + it.lessonTitle) : '');
                whereText = '📍 ' + (it.boardName || 'Дошка');
            } else if (it.kind === 'board') {
                previewHtml = '<div class="h-14 w-20 rounded-lg bg-purple-950/70 border border-purple-500/45 flex flex-col items-center justify-center shrink-0 text-purple-200"><span class="text-xl leading-none">📁</span><span class="text-[9px] font-bold mt-1">' + (it.lessonsCount || 0) + ' ур.</span></div>';
                badgeHtml = '<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-purple-600 text-white">Папка</span>';
                mainTitle = it.boardShortName || it.boardName || 'Дошка';
                whereText = '📍 ' + (it.boardName || 'Головний екран') + ' • піддошок: ' + (it.subboardsCount || 0) + ', карток: ' + (it.cardsCount || 0);
            }

            html +=
                '<div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-900/95 border border-gray-800 hover:border-amber-500/45 transition">' +
                    '<div class="flex items-center gap-3 min-w-0 flex-1">' +
                        previewHtml +
                        '<div class="min-w-0 flex-1 space-y-0.5">' +
                            '<div class="flex items-center gap-1.5 flex-wrap">' +
                                badgeHtml +
                                '<span class="font-bold text-white text-xs sm:text-sm truncate">' + VLB.escapeHtml(mainTitle) + '</span>' +
                            '</div>' +
                            '<div class="text-[11px] text-indigo-300 truncate">' + VLB.escapeHtml(whereText) + '</div>' +
                            (subDetail ? '<div class="text-[10px] text-gray-400 font-mono truncate">' + VLB.escapeHtml(subDetail) + '</div>' : '') +
                            '<div class="text-[10px] text-amber-300/85">' + VLB.escapeHtml(metaLine) + '</div>' +
                        '</div>' +
                    '</div>' +
                    '<div class="flex items-center gap-1.5 shrink-0">' +
                        '<button type="button" data-trash-restore-id="' + it.id + '" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer shadow transition">↩️ Повернути</button>' +
                        '<button type="button" data-trash-purge-id="' + it.id + '" title="Видалити з кошика назавжди" class="w-7 h-7 rounded-lg bg-gray-800 hover:bg-rose-600 text-gray-400 hover:text-white text-xs font-bold flex items-center justify-center cursor-pointer transition">✕</button>' +
                    '</div>' +
                '</div>';
        });

        body.innerHTML = html;
    }

    function isEditableTarget(el) {
        if (!el) return false;
        const tag = (el.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
        return Boolean(el.isContentEditable);
    }

    function isAnyBlockingModalOpen() {
        const ids = [
            'cardModal', 'dialogModal', 'duplicateModal', 'pathReplaceModal',
            'vlbBulkAssignModal', 'vlbTextReaderModal', 'vlbTrashConfirmModal'
        ];
        for (let i = 0; i < ids.length; i++) {
            const el = document.getElementById(ids[i]);
            if (el && !el.classList.contains('hidden')) return true;
        }
        return false;
    }

    // Перехоплення кнопок видалення у фазі capture (до стандартних обробників index.html)
    document.addEventListener('click', function (e) {
        const delCardBtn = e.target.closest('[data-action="delete-card"]');
        if (delCardBtn) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            handleSoftDeleteCard(delCardBtn.dataset.lessonId, delCardBtn.dataset.cardId, delCardBtn.closest('.card-thumb-box'));
            return;
        }

        const delLessonBtn = e.target.closest('[data-action="delete-lesson-row"]');
        if (delLessonBtn) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            handleSoftDeleteLesson(delLessonBtn.dataset.lessonId);
            return;
        }

        const delBoardBtn = e.target.closest('[data-action="open-delete-board"]');
        if (delBoardBtn) {
            const st = VLB.getState();
            if (st && st.activeBoardId) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                handleSoftDeleteBoard(st.activeBoardId);
            }
            return;
        }

        const delBoardCardBtn = e.target.closest('[data-action="board-card-delete"]');
        if (delBoardCardBtn) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            handleSoftDeleteBoard(delBoardCardBtn.dataset.boardId);
        }
    }, true);

    // Гарячі клавіші: Ctrl+Z (працює на англійській і українській розкладці), Escape та Enter
    window.addEventListener('keydown', function (e) {
        const confirmM = document.getElementById('vlbTrashConfirmModal');
        const trashM = document.getElementById('vlbTrashModal');

        if (e.key === 'Escape') {
            if (confirmM && !confirmM.classList.contains('hidden')) {
                e.preventDefault();
                e.stopImmediatePropagation();
                closeTrashConfirmModal();
                return;
            }
            if (trashM && !trashM.classList.contains('hidden')) {
                e.preventDefault();
                e.stopImmediatePropagation();
                trashM.classList.add('hidden');
                return;
            }
            return;
        }

        if (e.key === 'Enter' && confirmM && !confirmM.classList.contains('hidden')) {
            e.preventDefault();
            e.stopImmediatePropagation();
            const okBtn = document.getElementById('vlbTrashConfirmOkBtn');
            if (okBtn && !okBtn.disabled) okBtn.click();
            return;
        }

        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
            const k = (e.key || '').toLowerCase();
            if (e.code === 'KeyZ' || k === 'z' || k === 'я') {
                if (isEditableTarget(document.activeElement)) return;
                if (isAnyBlockingModalOpen()) return;
                const pruned = pruneExpiredTrashItems(trashItemsCache);
                trashItemsCache = pruned.items;
                if (trashItemsCache.length > 0) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    restoreTrashItem(trashItemsCache[0].id);
                }
            }
        }
    }, true);

    function initTrashModule() {
        ensureTrashHeaderButton();
        ensureTrashModalExists();
        ensureTrashConfirmModalExists();
        loadTrashListFromIDB();

        window.addEventListener('focus', function () {
            loadTrashListFromIDB().then(function () {
                const tm = document.getElementById('vlbTrashModal');
                if (tm && !tm.classList.contains('hidden')) {
                    renderTrashModalList();
                }
            });
        });

        if (!trashPruneIntervalId) {
            trashPruneIntervalId = setInterval(function () {
                loadTrashListFromIDB();
            }, 10 * 60 * 1000);
        }
    }

    initAllAddons();
})();
