/* ============================================================================
   addons.js — Розширені модулі для Візуальної Дошки Уроків (v6.4)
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
        if (!window.screen) return 'default';
        const left = typeof window.screen.availLeft === 'number' ? window.screen.availLeft : 0;
        const top = typeof window.screen.availTop === 'number' ? window.screen.availTop : 0;
        return left + ',' + top + ':' + window.screen.width + 'x' + window.screen.height;
    }

    let lastScreenKey = getScreenKey();
    let baseDpr = window.devicePixelRatio || 1;
    let currentAntiZoomComp = 1;
    let lastObservedDpr = window.devicePixelRatio || 1;
    let dprMediaQuery = null;
    let dprPollIntervalId = null;

    function getEffectiveThumbHeight(logicalPx) {
        const base = Math.max(60, Math.min(240, parseInt(logicalPx, 10) || 96));
        const comp = antiZoomEnabled ? (currentAntiZoomComp || 1) : 1;
        return Math.max(40, Math.round(base * comp * 10) / 10);
    }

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
        // Усі стилі винесено в styles.css?v=6.3
    }

    /* ------------------------------------------------------------------------
       1. ОКРЕМИЙ РОЗМІР ПАНЕЛІ/ПАПОК ТА ІГОР + АНТИ-ЗУМ ДЛЯ 2-Х ЕКРАНІВ
       ------------------------------------------------------------------------ */
    function applyCustomGamesHeight(val) {
        const clamped = Math.max(60, Math.min(240, parseInt(val, 10) || 96));
        gamesThumbHeight = clamped;
        const effStr = getEffectiveThumbHeight(clamped) + 'px';
        lastAppliedThumbHStr = effStr;
        document.documentElement.style.setProperty('--thumb-h', effStr);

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

    let lastAppliedUiScaleStr = '';
    let lastAppliedFontSize = null;
    let lastAppliedThumbHStr = '';
    let lastAppliedDesktopLayout = null;

    function applyCustomUiScale(val) {
        const clamped = Math.max(0.55, Math.min(1.75, Math.round(val * 20) / 20));
        uiScale = clamped;
        const isScaled = Math.abs(clamped - 1) > 0.005;
        document.documentElement.classList.toggle('vlb-ui-scaled', isScaled);
        const scaleStr = String(clamped);
        if (scaleStr !== lastAppliedUiScaleStr) {
            lastAppliedUiScaleStr = scaleStr;
            document.documentElement.style.setProperty('--vlb-ui-scale', scaleStr);
        }

        const popSlider = document.getElementById('vlbUiScaleSlider');
        const popLabel = document.getElementById('vlbUiScaleLabel');
        if (popSlider) popSlider.value = String(Math.round(clamped * 100));
        if (popLabel) popLabel.textContent = Math.round(clamped * 100) + '%';

        try {
            window.localStorage.setItem(LS_UI_SCALE_KEY, scaleStr);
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
        lastObservedDpr = currentDpr;
        const browserZoomPct = Math.round((currentDpr / baseDpr) * 100);

        // Прибираємо html.style.zoom назавжди (він ламав координати Drag & Drop)
        if (document.documentElement.style.zoom) {
            document.documentElement.style.zoom = '';
        }

        let nextFontSize = '';
        if (antiZoomEnabled && baseDpr > 0) {
            const comp = baseDpr / currentDpr;
            currentAntiZoomComp = Math.max(0.4, Math.min(2.5, comp));
            if (Math.abs(currentAntiZoomComp - 1) > 0.015) {
                nextFontSize = (16 * currentAntiZoomComp).toFixed(3) + 'px';
            } else {
                nextFontSize = '';
                currentAntiZoomComp = 1;
            }
        } else {
            nextFontSize = '';
            currentAntiZoomComp = 1;
        }

        if (nextFontSize !== lastAppliedFontSize) {
            lastAppliedFontSize = nextFontSize;
            document.documentElement.style.fontSize = nextFontSize;
        }

        // Синхронно перераховуємо висоту мініатюр лише коли значення реально змінилось
        const nextThumbStr = getEffectiveThumbHeight(gamesThumbHeight) + 'px';
        if (nextThumbStr !== lastAppliedThumbHStr) {
            lastAppliedThumbHStr = nextThumbStr;
            document.documentElement.style.setProperty('--thumb-h', nextThumbStr);
        }

        // Захист десктопного макета: навіть якщо Chrome сильно наближений, реальна ширина ПК >= 640px
        const effectiveWidth = window.innerWidth / (currentAntiZoomComp || 1);
        const isDesktop = effectiveWidth >= 640;
        if (isDesktop !== lastAppliedDesktopLayout) {
            lastAppliedDesktopLayout = isDesktop;
            document.documentElement.classList.toggle('vlb-desktop-layout', isDesktop);
        }

        const statusEl = document.getElementById('vlbAntiZoomStatus');
        if (statusEl) {
            if (!antiZoomEnabled) {
                statusEl.textContent = 'Вимкнено (масштаб браузера: ' + browserZoomPct + '%)';
                statusEl.className = 'text-[11px] text-gray-400';
            } else if (Math.abs(browserZoomPct - 100) <= 2) {
                statusEl.textContent = 'Активний • Масштаб браузера: 100% ✓';
                statusEl.className = 'text-[11px] text-emerald-300';
            } else {
                statusEl.textContent = 'Активний • Браузер ' + browserZoomPct + '% → дошка вирівняна ✓';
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
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', applyAntiZoomCompensation);
        }
        window.addEventListener('focus', applyAntiZoomCompensation);
        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'visible') applyAntiZoomCompensation();
        });
        if (!dprPollIntervalId) {
            dprPollIntervalId = setInterval(function () {
                if (document.visibilityState !== 'visible') return;
                const dpr = window.devicePixelRatio || 1;
                if (Math.abs(dpr - lastObservedDpr) > 0.005 || getScreenKey() !== lastScreenKey) {
                    applyAntiZoomCompensation();
                }
            }, 700);
        }

        const coreSlider = document.getElementById('thumbSizeSlider');
        if (coreSlider && !coreSlider.dataset.vlbBound) {
            coreSlider.dataset.vlbBound = '1';
            coreSlider.max = '240';
            coreSlider.addEventListener('input', function (e) {
                applyCustomGamesHeight(e.target.value);
            });
        }

        // Ctrl + / Ctrl - / Ctrl 0: перехоплюємо глобально, щоб дошка ніколи не змінювала системний зум домену
        window.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                closeCardActionMenu();
                const bulkM = document.getElementById('vlbBulkAssignModal');
                if (bulkM) bulkM.classList.add('hidden');
                const histM = document.getElementById('gameUsageHistoryModal');
                if (histM) histM.classList.add('hidden');
                const txtM = document.getElementById('vlbTextReaderModal');
                if (txtM) txtM.classList.add('hidden');
                return;
            }

            if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

            const isPlus = e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd';
            const isMinus = e.key === '-' || e.key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract';
            const isZero = e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0';

            if (!isPlus && !isMinus && !isZero) return;

            e.preventDefault();
            e.stopPropagation();

            const lbModal = document.getElementById('lightboxModal');
            if (lbModal && !lbModal.classList.contains('hidden')) {
                if (isPlus) {
                    lbCurrentScale = Math.min(5, +(lbCurrentScale + 0.3).toFixed(2));
                    applyEnhancedLightboxTransform();
                } else if (isMinus) {
                    lbCurrentScale = Math.max(0.5, +(lbCurrentScale - 0.3).toFixed(2));
                    if (lbCurrentScale <= 1.02) { lbPanX = 0; lbPanY = 0; }
                    applyEnhancedLightboxTransform();
                } else {
                    resetLightboxPanAndZoom();
                }
                return;
            }

            if (e.shiftKey || shouldZoomFoldersOnPage(null)) {
                if (isPlus) applyCustomUiScale(uiScale + 0.05);
                else if (isMinus) applyCustomUiScale(uiScale - 0.05);
                else applyCustomUiScale(1);
                VLB.showToast('Папки і панель: ' + Math.round(uiScale * 100) + '%', 'info');
            } else {
                if (isPlus) applyCustomGamesHeight(gamesThumbHeight + 12);
                else if (isMinus) applyCustomGamesHeight(gamesThumbHeight - 12);
                else applyCustomGamesHeight(96);
                VLB.showToast('Розмір ігор: ' + gamesThumbHeight + 'px (2-й екран без змін)', 'info');
            }
        }, true);

        // Ctrl + коліщатко миші: підключаємо { passive: false } ЛИШЕ коли затиснуто Ctrl/Meta,
        // щоб звичайна прокрутка сторінки працювала апаратно на 100% плавно без жодних затримок!
        let ctrlWheelInterceptorActive = false;

        function handleCtrlWheelZoom(e) {
            if (!(e.ctrlKey || e.metaKey)) {
                setCtrlWheelInterceptor(false);
                return;
            }
            e.preventDefault();

            const lbModal = document.getElementById('lightboxModal');
            if (lbModal && !lbModal.classList.contains('hidden')) {
                const factor = e.deltaY < 0 ? 1.2 : (1 / 1.2);
                lbCurrentScale = Math.min(5, Math.max(0.5, +(lbCurrentScale * factor).toFixed(3)));
                if (lbCurrentScale <= 1.02) { lbCurrentScale = 1; lbPanX = 0; lbPanY = 0; }
                applyEnhancedLightboxTransform();
                return;
            }

            if (e.shiftKey || shouldZoomFoldersOnPage(e.target)) {
                const uiDelta = e.deltaY < 0 ? 0.05 : -0.05;
                applyCustomUiScale(uiScale + uiDelta);
            } else {
                const delta = e.deltaY < 0 ? 10 : -10;
                applyCustomGamesHeight(gamesThumbHeight + delta);
            }
        }

        function setCtrlWheelInterceptor(enable) {
            if (enable === ctrlWheelInterceptorActive) return;
            ctrlWheelInterceptorActive = enable;
            if (enable) {
                window.addEventListener('wheel', handleCtrlWheelZoom, { passive: false, capture: true });
            } else {
                window.removeEventListener('wheel', handleCtrlWheelZoom, { capture: true });
            }
        }

        window.addEventListener('keydown', function (e) {
            if (e.key === 'Control' || e.key === 'Meta' || e.ctrlKey || e.metaKey) {
                setCtrlWheelInterceptor(true);
            }
        }, true);

        window.addEventListener('keyup', function (e) {
            if (e.key === 'Control' || e.key === 'Meta' || (!e.ctrlKey && !e.metaKey)) {
                setCtrlWheelInterceptor(false);
            }
        }, true);

        window.addEventListener('blur', function () {
            setCtrlWheelInterceptor(false);
        });

        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState !== 'visible') {
                setCtrlWheelInterceptor(false);
            }
        });

        // Якщо Ctrl було затиснуто ще до наведення курсора на вікно дошки
        document.documentElement.addEventListener('mouseenter', function (e) {
            setCtrlWheelInterceptor(Boolean(e.ctrlKey || e.metaKey));
        }, { passive: true });
        window.addEventListener('pointerdown', function (e) {
            setCtrlWheelInterceptor(Boolean(e.ctrlKey || e.metaKey));
        }, { passive: true });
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
                '<div class="text-[10px] text-gray-400 leading-snug">💡 Для 100% незалежності зуму між моніторами відкривайте дошку в <b>Edge</b> або в <b>окремому профілі Chrome</b> (різні профілі не ділять зум домену).</div>' +
            '</div>' +

            '<div class="space-y-1.5 bg-gray-900/70 border border-indigo-500/30 rounded-xl p-3">' +
                '<div class="flex items-center justify-between">' +
                    '<span class="font-bold text-sky-300">📊 Стан бази</span>' +
                    '<button type="button" id="vlbRefreshDbStatsBtn" title="Оновити статистику" class="px-2 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-[10px] text-gray-300 cursor-pointer">🔄</button>' +
                '</div>' +
                '<div id="vlbDbStatsContent" class="text-[11px] text-gray-300 space-y-1">Натисніть 🔄 для підрахунку...</div>' +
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

        const refreshStatsBtn = document.getElementById('vlbRefreshDbStatsBtn');
        if (refreshStatsBtn) {
            refreshStatsBtn.addEventListener('click', function () {
                refreshDbStatsUI();
            });
        }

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

    function formatBytesHuman(bytes) {
        if (!bytes || bytes < 1024) return (bytes || 0) + ' Б';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' КБ';
        return (bytes / (1024 * 1024)).toFixed(2) + ' МБ';
    }

    function refreshDbStatsUI() {
        const box = document.getElementById('vlbDbStatsContent');
        if (!box || typeof VLB.getDatabaseStats !== 'function') return;
        const st = VLB.getDatabaseStats();
        const mb = st.stateBytes / (1024 * 1024);
        const healthBadge = mb < 4
            ? '<span class="px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-600/50 text-[10px] font-bold">🟢 Легка</span>'
            : (mb < 10
                ? '<span class="px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/50 text-[10px] font-bold">🟡 Середня</span>'
                : '<span class="px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/50 text-[10px] font-bold">🔴 Велика</span>');

        const trashCnt = (window.VLBTrash && typeof window.VLBTrash.getTrashCount === 'function')
            ? window.VLBTrash.getTrashCount()
            : 0;

        box.innerHTML =
            '<div class="flex items-center justify-between"><span>Папок / Уроків / Карток:</span><b class="text-white font-mono">' + st.boardsCount + ' / ' + st.lessonsCount + ' / ' + st.cardsCount + '</b></div>' +
            '<div class="flex items-center justify-between gap-1"><span>База Firebase (структура):</span><span class="flex items-center gap-1.5"><b class="text-white font-mono">' + formatBytesHuman(st.stateBytes) + '</b>' + healthBadge + '</span></div>' +
            '<div id="vlbDbStorageEstLine" class="flex items-center justify-between text-gray-400"><span>У кошику (24 год):</span><b class="text-gray-200 font-mono">' + trashCnt + ' шт.</b></div>';

        if (navigator.storage && typeof navigator.storage.estimate === 'function') {
            navigator.storage.estimate().then(function (est) {
                const line = document.getElementById('vlbDbStorageEstLine');
                if (line && est && typeof est.usage === 'number') {
                    line.innerHTML = '<span>Кеш браузера / Кошик:</span><b class="text-gray-200 font-mono">' + formatBytesHuman(est.usage) + ' • ' + trashCnt + ' шт.</b>';
                }
            }).catch(function () {});
        }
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
                        refreshDbStatsUI();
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
        try { if (window.VLBTrash && typeof window.VLBTrash.ensureTrashHeaderButton === "function") window.VLBTrash.ensureTrashHeaderButton(); } catch (err) { console.error("[VLB Trash] header btn error:", err); }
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
        if (typeof VLB.ensureLessonVisible === 'function') {
            VLB.ensureLessonVisible(board.id, targetLessonId);
        }
        VLB.moveOrCopyCardBetweenLessons(lessonId, cardId, targetLessonId, null, false, false);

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

            const zComp = 1;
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
                const zComp = 1;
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
            const zComp = 1;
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
            const zComp = 1;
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
    const normalizedUrlMemo = new Map();

    function normalizeUrlKey(rawUrl) {
        if (!rawUrl) return '';
        const cacheKey = String(rawUrl);
        const cached = normalizedUrlMemo.get(cacheKey);
        if (cached !== undefined) return cached;

        let u = VLB.cleanPathQuotes(cacheKey)
            .replace(/[\u200B-\u200D\uFEFF]/g, '')
            .trim();
        let res = '';
        if (u) {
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
                res = 'local_rel:' + u.slice(2).replace(/\//g, BS).replace(/[\\]+/g, BS).replace(/[\\]+$/, '');
            } else {
                const wwMatch = u.match(/wordwall\.net\/(?:[a-z]{2}\/)?(?:resource|play)\/(\d+)/);
                if (wwMatch) {
                    res = 'wordwall:' + wwMatch[1];
                } else {
                    u = u.replace(/^https?:\/\//, '').replace(/^www\./, '');
                    u = u.replace(/\/index\.html?([?#]|$)/, '$1');
                    u = u.replace(/[\\/]+$/, '');
                    res = 'url:' + u;
                }
            }
        }

        if (normalizedUrlMemo.size > 10000) {
            normalizedUrlMemo.clear();
        }
        normalizedUrlMemo.set(cacheKey, res);
        return res;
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

    let occurrenceIndexCache = null;
    let occurrenceIndexToken = '';

    function invalidateOccurrenceIndex() {
        occurrenceIndexCache = null;
        occurrenceIndexToken = '';
    }

    function getOccurrenceIndex() {
        const state = VLB.getState();
        const mutSeq = typeof VLB.getStateMutationSeq === 'function' ? VLB.getStateMutationSeq() : 0;
        const bLen = (state && Array.isArray(state.boards)) ? state.boards.length : 0;
        const token = mutSeq + ':' + (state ? (state.updatedAt || 0) : 0) + ':' + bLen;
        if (occurrenceIndexCache && occurrenceIndexToken === token) {
            return occurrenceIndexCache;
        }

        const byUrlKey = new Map();
        const bySigKey = new Map();
        const studentBoardMap = {};

        if (state && Array.isArray(state.boards)) {
            state.boards.forEach(function (board) {
                const isStud = isStudentBoard(board.id);
                studentBoardMap[board.id] = isStud;
                const fullBoardName = VLB.getBoardFullTitle(board.id);

                (board.lessons || []).forEach(function (lesson) {
                    (lesson.cards || []).forEach(function (c) {
                        if (!c) return;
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

                        const urlKey = normalizeUrlKey(c.url);
                        if (urlKey) {
                            let arr = byUrlKey.get(urlKey);
                            if (!arr) { arr = []; byUrlKey.set(urlKey, arr); }
                            arr.push(hit);
                        } else {
                            const sigs = getCardMatchSignatures(c);
                            for (let i = 0; i < sigs.length; i++) {
                                const sig = sigs[i];
                                let arr = bySigKey.get(sig);
                                if (!arr) { arr = []; bySigKey.set(sig, arr); }
                                arr.push(hit);
                            }
                        }
                    });
                });
            });
        }

        occurrenceIndexCache = { byUrlKey: byUrlKey, bySigKey: bySigKey, studentBoardMap: studentBoardMap };
        occurrenceIndexToken = token;
        return occurrenceIndexCache;
    }

    function findCardOccurrencesEverywhere(referenceCard, excludeCardId) {
        const state = VLB.getState();
        const studentHits = [];
        const currentBoardHits = [];
        const allHits = [];

        if (!referenceCard || !state || !Array.isArray(state.boards)) {
            return { studentHits: studentHits, currentBoardHits: currentBoardHits, allHits: allHits };
        }

        const idx = getOccurrenceIndex();
        const activeBoardId = state.activeBoardId;
        const urlA = normalizeUrlKey(referenceCard.url);

        if (urlA) {
            const list = idx.byUrlKey.get(urlA);
            if (list) {
                for (let i = 0; i < list.length; i++) {
                    const hit = list[i];
                    if (excludeCardId && hit.cardId === excludeCardId) continue;
                    allHits.push(hit);
                    if (hit.isStudent) studentHits.push(hit);
                    if (hit.boardId === activeBoardId) currentBoardHits.push(hit);
                }
            }
        } else {
            const sigs = getCardMatchSignatures(referenceCard);
            if (sigs.length > 0) {
                const seenIds = {};
                for (let s = 0; s < sigs.length; s++) {
                    const list = idx.bySigKey.get(sigs[s]);
                    if (!list) continue;
                    for (let i = 0; i < list.length; i++) {
                        const hit = list[i];
                        if (excludeCardId && hit.cardId === excludeCardId) continue;
                        if (seenIds[hit.cardId]) continue;
                        seenIds[hit.cardId] = true;
                        allHits.push(hit);
                        if (hit.isStudent) studentHits.push(hit);
                        if (hit.boardId === activeBoardId) currentBoardHits.push(hit);
                    }
                }
            }
        }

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
    /* --- Варіант А: Єдине плаваюче меню дій картки (⋮) --- */
    let activeCardMenuCtx = null;

    function ensureCardActionMenuExists() {
        let menu = document.getElementById('vlbCardActionMenu');
        if (menu) return menu;

        menu = document.createElement('div');
        menu.id = 'vlbCardActionMenu';
        menu.className = 'hidden';
        document.body.appendChild(menu);

        menu.addEventListener('click', function (e) {
            const item = e.target.closest('[data-menu-cmd]');
            if (!item || !activeCardMenuCtx) return;
            e.preventDefault();
            e.stopPropagation();

            const cmd = item.dataset.menuCmd;
            const ctx = activeCardMenuCtx;
            const anchorCardEl = ctx.cardEl;
            closeCardActionMenu();

            const found = VLB.findLessonAndCard(ctx.lessonId, ctx.cardId);
            const isTxt = found && found.card && isTextTaskCard(found.card);

            switch (cmd) {
                case 'next':
                    moveCardToNextLesson(ctx.lessonId, ctx.cardId);
                    break;
                case 'bulk':
                    openBulkAssignModal(ctx.lessonId, ctx.cardId);
                    break;
                case 'history':
                    openCardHistoryModal(ctx.lessonId, ctx.cardId);
                    break;
                case 'second-monitor':
                    if (isTxt) openTextSecondMonitorPopup(ctx.lessonId, ctx.cardId);
                    else VLB.openSecondMonitorViewer(ctx.lessonId, ctx.cardId);
                    break;
                case 'zoom':
                    if (isTxt) openTextCardReaderModal(ctx.lessonId, ctx.cardId);
                    else VLB.openLightbox(ctx.lessonId, ctx.cardId);
                    break;
                case 'duplicate':
                    VLB.openDuplicateModal(ctx.lessonId, ctx.cardId);
                    break;
                case 'edit':
                    if (isTxt && found && found.card) {
                        VLB.openCardModal(ctx.lessonId, null);
                        currentEditingTextCardId = ctx.cardId;
                        document.getElementById('vlbTextCardTitleInput').value = found.card.title || '';
                        document.getElementById('vlbTextCardContentInput').value = found.card.textContent || '';
                        selectedTextCardTheme = found.card.textBg || 'amber';
                        if (typeof window._vlbSwitchCardModalMode === 'function') {
                            window._vlbSwitchCardModalMode('text');
                        }
                    } else {
                        currentEditingTextCardId = null;
                        VLB.openCardModal(ctx.lessonId, ctx.cardId);
                        if (typeof window._vlbSwitchCardModalMode === 'function') {
                            setTimeout(function () { window._vlbSwitchCardModalMode('standard'); }, 20);
                        }
                    }
                    break;
                case 'open-new-win':
                    if (found && found.board) {
                        openBoardLessonInNewWindow(found.board.id, ctx.lessonId, ctx.cardId);
                    }
                    break;
                case 'delete':
                    if (window.VLBTrash && typeof window.VLBTrash.handleSoftDeleteCard === 'function') {
                        window.VLBTrash.handleSoftDeleteCard(ctx.lessonId, ctx.cardId, anchorCardEl);
                    } else if (found && found.lesson) {
                        found.lesson.cards = (found.lesson.cards || []).filter(function (c) { return c.id !== ctx.cardId; });
                        if (anchorCardEl && anchorCardEl.parentNode) anchorCardEl.parentNode.removeChild(anchorCardEl);
                        VLB.saveState();
                        VLB.showToast('Картку видалено', 'info');
                    }
                    break;
            }
        });

        document.addEventListener('click', function (e) {
            if (!activeCardMenuCtx) return;
            if (menu.contains(e.target)) return;
            if (e.target.closest('[data-addon-action="open-card-menu"]')) return;
            closeCardActionMenu();
        });

        window.addEventListener('scroll', function () {
            if (activeCardMenuCtx) closeCardActionMenu();
        }, { capture: true, passive: true });
        window.addEventListener('resize', function () {
            if (activeCardMenuCtx) closeCardActionMenu();
        }, { passive: true });

        return menu;
    }

    function closeCardActionMenu() {
        if (!activeCardMenuCtx) return;
        const menu = document.getElementById('vlbCardActionMenu');
        if (menu) menu.classList.add('hidden');
        if (activeCardMenuCtx && activeCardMenuCtx.anchorBtn) {
            activeCardMenuCtx.anchorBtn.classList.remove('is-open');
        }
        activeCardMenuCtx = null;
    }

    function openCardActionMenu(anchorBtn, lessonId, cardId, menuSource) {
        const menu = ensureCardActionMenuExists();
        if (activeCardMenuCtx && activeCardMenuCtx.anchorBtn === anchorBtn && !menu.classList.contains('hidden')) {
            closeCardActionMenu();
            return;
        }
        closeCardActionMenu();

        const cardEl = anchorBtn.closest('.card-thumb-box');
        const actualLessonId = (cardEl && cardEl.dataset.lessonId) ? cardEl.dataset.lessonId : lessonId;
        const actualCardId = (cardEl && cardEl.dataset.cardId) ? cardEl.dataset.cardId : cardId;

        activeCardMenuCtx = {
            anchorBtn: anchorBtn,
            cardEl: cardEl,
            lessonId: actualLessonId,
            cardId: actualCardId,
            menuSource: menuSource || 'lesson'
        };
        anchorBtn.classList.add('is-open');

        if (menuSource === 'map') {
            menu.innerHTML =
                '<button type="button" class="vlb-menu-item" data-menu-cmd="open-new-win"><span>🪟</span><span>Відкрити урок у вікні</span></button>' +
                '<button type="button" class="vlb-menu-item" data-menu-cmd="bulk"><span>📤</span><span>Масово учням...</span></button>' +
                '<button type="button" class="vlb-menu-item" data-menu-cmd="history"><span>👥</span><span>Кому вже давала</span></button>' +
                '<button type="button" class="vlb-menu-item" data-menu-cmd="zoom"><span>🔍</span><span>Збільшити тут</span></button>' +
                '<button type="button" class="vlb-menu-item" data-menu-cmd="duplicate"><span>📋</span><span>Скопіювати в урок...</span></button>';
        } else {
            menu.innerHTML =
                '<button type="button" class="vlb-menu-item" data-menu-cmd="next"><span>⏭️</span><span>В наступний урок</span></button>' +
                '<button type="button" class="vlb-menu-item" data-menu-cmd="bulk"><span>📤</span><span>Масово учням...</span></button>' +
                '<button type="button" class="vlb-menu-item" data-menu-cmd="history"><span>👥</span><span>Кому вже давала</span></button>' +
                '<div class="vlb-menu-sep"></div>' +
                '<button type="button" class="vlb-menu-item" data-menu-cmd="second-monitor"><span>🖥️</span><span>На 2-й монітор</span></button>' +
                '<button type="button" class="vlb-menu-item" data-menu-cmd="zoom"><span>🔍</span><span>Збільшити тут</span></button>' +
                '<button type="button" class="vlb-menu-item" data-menu-cmd="duplicate"><span>📋</span><span>Копіювати в урок...</span></button>' +
                '<button type="button" class="vlb-menu-item" data-menu-cmd="edit"><span>✏️</span><span>Редагувати</span></button>' +
                '<div class="vlb-menu-sep"></div>' +
                '<button type="button" class="vlb-menu-item vlb-menu-danger" data-menu-cmd="delete"><span>🗑️</span><span>Видалити в кошик</span></button>';
        }

        menu.style.visibility = 'hidden';
        menu.classList.remove('hidden');

        const btnRect = anchorBtn.getBoundingClientRect();
        const menuW = menu.offsetWidth || 220;
        const menuH = menu.offsetHeight || 260;
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        let left = btnRect.right - menuW;
        if (left < 8) left = Math.min(btnRect.left, vw - menuW - 8);
        if (left + menuW > vw - 8) left = vw - menuW - 8;

        let top = btnRect.bottom + 6;
        if (top + menuH > vh - 8) {
            top = Math.max(8, btnRect.top - menuH - 6);
        }

        menu.style.left = Math.round(left) + 'px';
        menu.style.top = Math.round(top) + 'px';
        menu.style.visibility = 'visible';
    }

    let isDecoratingDom = false;

    function decorateRenderedCardsAndRows() {
        if (isDecoratingDom || topicMapModeActive) return;
        isDecoratingDom = true;
        try {
            const state = VLB.getState();
            const currentBoard = VLB.getBoardById(state.activeBoardId);
            const inStudBoard = currentBoard && isStudentBoard(currentBoard.id);

            // 1) Повноцінний міні-календар на місяць у кожному уроці
            decorateLessonMiniCalendars();

            // 2) Підтримуємо обраний користувачем розмір ігор з урахуванням Анти-зуму
            const effThumb = getEffectiveThumbHeight(gamesThumbHeight) + 'px';
            if (document.documentElement.style.getPropertyValue('--thumb-h') !== effThumb) {
                document.documentElement.style.setProperty('--thumb-h', effThumb);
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

            // 4) Швидке декорування карток (O(1) індекс історії + рамка тексту; кнопки сховані в меню ⋮)
            const cards = document.querySelectorAll('#lessonsContainer .card-thumb-box[data-card-id]');
            cards.forEach(function (cardEl) {
                if (cardEl.dataset.historyDecorated === '1') return;
                cardEl.dataset.historyDecorated = '1';

                const lessonId = cardEl.dataset.lessonId;
                const cardId = cardEl.dataset.cardId;
                const found = VLB.findLessonAndCard(lessonId, cardId);
                if (!found || !found.card) return;
                const card = found.card;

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
        } finally {
            isDecoratingDom = false;
        }
    }

    /* ------------------------------------------------------------------------
       10. ПЕРЕХІД ДО УРОКУ, ІСТОРІЯ ГРИ (👥) ТА МАПА КАРТИНОК (🖼️)
       ------------------------------------------------------------------------ */
    function jumpToBoardLessonCard(boardId, lessonId, cardId) {
        const state = VLB.getState();
        if (!state) return;

        topicMapModeActive = false;
        state.activeBoardId = boardId;
        if (lessonId) {
            state.activeLessonId = lessonId;
            if (typeof VLB.ensureLessonVisible === 'function') {
                VLB.ensureLessonVisible(boardId, lessonId);
            }
        }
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
        if (!topicMapModeActive) {
            decorateRenderedCardsAndRows();
        }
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
            closeCardActionMenu();
            document.body.classList.add('vlb-dragging-card');
            ev.dataTransfer.setData('text/plain', 'vlb_map_card:' + lesson.id + '|' + card.id);
            ev.dataTransfer.effectAllowed = 'copyMove';
            requestAnimationFrame(function () { thumb.classList.add('opacity-40'); });
        });
        thumb.addEventListener('dragend', function () {
            thumb.classList.remove('opacity-40');
            document.body.classList.remove('vlb-dragging-card');
            document.querySelectorAll('.drag-insert-before, .drag-insert-after, .drag-target-card').forEach(function (el) {
                el.classList.remove('drag-insert-before', 'drag-insert-after', 'drag-target-card');
            });
        });
        thumb.addEventListener('dragover', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            const rect = thumb.getBoundingClientRect();
            const side = ev.clientX < (rect.left + rect.width * 0.5) ? 'before' : 'after';
            thumb.classList.toggle('drag-insert-before', side === 'before');
            thumb.classList.toggle('drag-insert-after', side === 'after');
        });
        thumb.addEventListener('dragleave', function (ev) {
            if (ev.relatedTarget && thumb.contains(ev.relatedTarget)) return;
            thumb.classList.remove('drag-insert-before', 'drag-insert-after');
        });
        thumb.addEventListener('drop', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            const rect = thumb.getBoundingClientRect();
            const insertAfter = ev.clientX >= (rect.left + rect.width * 0.5);
            document.body.classList.remove('vlb-dragging-card');
            thumb.classList.remove('drag-insert-before', 'drag-insert-after');
            const rawPayload = ev.dataTransfer.getData('text/plain');
            if (!rawPayload || rawPayload.indexOf('vlb_map_card:') !== 0) return;
            const parts = rawPayload.replace('vlb_map_card:', '').split('|');
            if (!parts[0] || !parts[1] || parts[1] === card.id) return;
            const isCopy = ev.ctrlKey || ev.altKey || ev.metaKey;
            VLB.moveOrCopyCardBetweenLessons(parts[0], parts[1], lesson.id, card.id, isCopy, insertAfter);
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
            '<button type="button" data-addon-action="open-card-menu" data-menu-source="map" data-lesson-id="' + lesson.id + '" data-card-id="' + card.id + '" title="Дії з карткою" class="vlb-card-menu-btn">⋮</button>';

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

            if (act === 'open-card-menu') {
                openCardActionMenu(addonBtn, lId, cId, addonBtn.dataset.menuSource || 'lesson');
            } else if (act === 'move-to-next-lesson') {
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
    window.VLBAddons = {
        isTextTaskCard: isTextTaskCard,
        jumpToBoardLessonCard: jumpToBoardLessonCard,
        closeCardMenu: closeCardActionMenu,
        getEffectiveThumbHeight: getEffectiveThumbHeight,
        refreshDbStats: refreshDbStatsUI
    };

    let lastPostRenderTimestamp = 0;

    function runPostRenderDecorations() {
        lastPostRenderTimestamp = performance.now ? performance.now() : Date.now();
        setupHeaderCompactToggle();
        decorateRenderedCardsAndRows();
        injectTopicMapToggleButton();
        if (topicMapModeActive) {
            renderTopicVisualMapIfActive();
        }
        tryApplyPendingHash();
    }

    function initAllAddons() {
        injectCustomStyles();
        injectAddonUIElements();
        ensureCardActionMenuExists();
        ensureBulkAssignModalExists();
        setupHeaderCompactToggle();
        ensureSizePopoverExists();
        setupAntiZoomAndShortcuts();
        setupCardModalModesAndCatalog();
        setupLightboxPanAndZoom();
        ensureTextReaderModalExists();
        runPostRenderDecorations();
    }

    if (typeof VLB.onStateChange === 'function') {
        VLB.onStateChange(function () {
            invalidateOccurrenceIndex();
        });
    }

    if (typeof VLB.onRendered === 'function') {
        VLB.onRendered(function () {
            runPostRenderDecorations();
        });
    }

    // Легкий спостерігач БЕЗ subtree:true (усуває зациклення перемальовування)
    const lessonsEl = document.getElementById('lessonsContainer');
    const subboardsEl = document.getElementById('subboardsSection');
    let obsRafScheduled = false;
    const mainObserver = new MutationObserver(function () {
        if (isDecoratingDom || obsRafScheduled) return;
        const nowTs = performance.now ? performance.now() : Date.now();
        if (nowTs - lastPostRenderTimestamp < 40) return;
        obsRafScheduled = true;
        requestAnimationFrame(function () {
            obsRafScheduled = false;
            const rafTs = performance.now ? performance.now() : Date.now();
            if (rafTs - lastPostRenderTimestamp < 40) return;
            runPostRenderDecorations();
        });
    });

    if (lessonsEl) mainObserver.observe(lessonsEl, { childList: true });
    if (subboardsEl) mainObserver.observe(subboardsEl, { childList: true });

    const dialogModalEl = document.getElementById('dialogModal');
    if (dialogModalEl) {
        const dlgObs = new MutationObserver(function () {
            if (!dialogModalEl.classList.contains('hidden')) {
                setTimeout(injectInteractiveCalendarIntoDialog, 20);
            }
        });
        dlgObs.observe(dialogModalEl, { attributes: true, attributeFilter: ['class'] });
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

    initAllAddons();
})();
