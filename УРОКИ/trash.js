/* ============================================================================
   trash.js — Кошик і скасування видалення (v6.3)
   Локальна пам'ять 24 години в IndexedDB + Ctrl+Z + кнопка «↩️ Скасувати»
   ============================================================================ */

(function () {
    if (!window.VLB) {
        console.warn('[VLB Trash] window.VLB not found.');
        return;
    }

    const VLB = window.VLB;
    const BS = String.fromCharCode(92);

    function isTextTaskCard(card) {
        if (window.VLBAddons && typeof window.VLBAddons.isTextTaskCard === 'function') {
            return window.VLBAddons.isTextTaskCard(card);
        }
        return Boolean(card && ((card.textContent && String(card.textContent).trim().length > 0) || card.badge === 'text'));
    }

    function jumpToBoardLessonCard(boardId, lessonId, cardId) {
        if (window.VLBAddons && typeof window.VLBAddons.jumpToBoardLessonCard === 'function') {
            window.VLBAddons.jumpToBoardLessonCard(boardId, lessonId, cardId);
            return;
        }
        const st = VLB.getState();
        if (st && boardId) {
            st.activeBoardId = boardId;
            if (lessonId) st.activeLessonId = lessonId;
            if (typeof VLB.ensureLessonVisible === 'function') VLB.ensureLessonVisible(boardId, lessonId);
            VLB.renderApp();
        }
    }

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
                if (jumpTarget && jumpTarget.boardId && jumpTarget.lessonId && typeof VLB.ensureLessonVisible === 'function') {
                    VLB.ensureLessonVisible(jumpTarget.boardId, jumpTarget.lessonId);
                }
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

    window.VLBTrash = {
        ensureTrashHeaderButton: ensureTrashHeaderButton,
        handleSoftDeleteCard: handleSoftDeleteCard,
        handleSoftDeleteLesson: handleSoftDeleteLesson,
        handleSoftDeleteBoard: handleSoftDeleteBoard,
        openTrashModal: openTrashModal,
        restoreTrashItem: restoreTrashItem,
        getTrashCount: function () { return trashItemsCache.length; }
    };

    try {
        initTrashModule();
    } catch (err) {
        console.error('[VLB Trash] init error:', err);
    }
})();
