/* ============================================================================
   core.js — Ядро Візуальної Дошки Уроків (v7.0)
   Легка хмара state_v3 + дедуплікація прев'ю card_thumbs + IndexedDB + Drag & Drop
   ============================================================================ */
(function () {
  const BS = String.fromCharCode(92);
  const MY_CLIENT_ID = 'client_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);

  const DEMO_CARD_IDS = {
    'c_101': true, 'c_102': true, 'c_103': true, 'c_104': true,
    'c_201': true, 'c_202': true, 'c_203': true,
    'c_301': true, 'c_302': true, 'c_303': true, 'c_304': true,
    'c_401': true, 'c_402': true, 'c_901': true
  };

  function createSvgThumb(bg1, bg2, emoji, line1, line2, shape) {
    const w = shape === 'portrait' ? 180 : (shape === 'square' ? 200 : 280);
    const h = 180;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
      '<defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">' +
      '<stop offset="0%" stop-color="' + bg1 + '"/><stop offset="100%" stop-color="' + bg2 + '"/>' +
      '</linearGradient></defs>' +
      '<rect width="100%" height="100%" rx="12" fill="url(#g)"/>' +
      '<circle cx="' + Math.round(w * 0.82) + '" cy="' + Math.round(h * 0.22) + '" r="34" fill="rgba(255,255,255,0.12)"/>' +
      '<text x="50%" y="42%" dominant-baseline="middle" text-anchor="middle" font-size="46">' + emoji + '</text>' +
      '<rect x="10" y="' + (h - 58) + '" width="' + (w - 20) + '" height="46" rx="8" fill="rgba(9,13,22,0.78)"/>' +
      '<text x="50%" y="' + (h - 39) + '" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="Inter,sans-serif" font-weight="700" font-size="13">' + line1 + '</text>' +
      '<text x="50%" y="' + (h - 21) + '" dominant-baseline="middle" text-anchor="middle" fill="#cbd5fe" font-family="Inter,sans-serif" font-weight="500" font-size="11">' + line2 + '</text>' +
      '</svg>';
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  function buildInitialState() {
    return {
      schemaVersion: 7,
      isInitialTemplate: true,
      updatedAt: 0,
      clientId: MY_CLIENT_ID,
      activeBoardId: null,
      activeLessonId: 'l_201',
      thumbHeight: 96,
      sortNewestFirst: false,
      boards: [
        { id: 'b_root_students', name: '👥 УЧНІ', parentId: null, lessons: [] },
        { id: 'b_root_topics', name: '📚 ТЕМИ', parentId: null, lessons: [] },
        {
          id: 'b_second',
          name: 'ЯРІК',
          parentId: 'b_root_students',
          lessons: [
            { id: 'l_201', number: 'Урок 1', title: '29.10.2026', date: 'Вересень', cards: [] }
          ]
        },
        {
          id: 'b_main',
          name: 'ПЕТРО',
          parentId: 'b_root_students',
          lessons: [
            { id: 'l_petro_1', number: 'Урок 1', title: '', date: '', cards: [] }
          ]
        }
      ]
    };
  }

  function normalizeAndCleanState(parsed) {
    if (!parsed || !Array.isArray(parsed.boards) || parsed.boards.length === 0) {
      return buildInitialState();
    }

    parsed.boards.forEach(function (b) {
      if (!Array.isArray(b.lessons)) {
        b.lessons = [];
        return;
      }
      b.lessons.forEach(function (l) {
        if (!Array.isArray(l.cards)) {
          l.cards = [];
        } else {
          l.cards = l.cards.filter(function (c) {
            return c && !DEMO_CARD_IDS[c.id];
          });
        }
      });
      b.lessons = b.lessons.filter(function (l) {
        const isOldDemoLesson = (l.id === 'l_1' || l.id === 'l_2' || l.id === 'l_3' || l.id === 'l_4') && l.cards.length === 0;
        return !isOldDemoLesson;
      });
    });

    const hasHierarchy = parsed.boards.some(function (b) {
      return typeof b.parentId !== 'undefined' || b.id === 'b_root_students' || b.id === 'b_root_topics';
    });

    if (!hasHierarchy) {
      const studentsRootId = 'b_root_students';
      const topicsRootId = 'b_root_topics';

      parsed.boards.forEach(function (b) {
        b.parentId = studentsRootId;
      });

      parsed.boards.unshift(
        { id: studentsRootId, name: '👥 УЧНІ', parentId: null, lessons: [] },
        { id: topicsRootId, name: '📚 ТЕМИ', parentId: null, lessons: [] }
      );
    } else {
      parsed.boards.forEach(function (b) {
        if (typeof b.parentId === 'undefined') b.parentId = null;
      });
    }

    parsed.hasDemoData = false;
    parsed.schemaVersion = 7;
    return parsed;
  }

  let appState = buildInitialState();
  let activeFilter = 'all';
  let searchQuery = '';

  let editingContext = {
    lessonId: null,
    cardId: null,
    galleryImages: [],
    sharedMediaId: null,
    sharedThumb: null,
    sharedGalleryCount: 0,
    imagesModifiedByUser: false,
    autoPulledFromInfo: null,
    userClearedAutoPullForKey: '',
    autoFilledTitle: false
  };
  let urlAutoPullTimer = null;
  let duplicatingContext = null;
  let lightboxContext = { lessonId: null, cardId: null, zoom: 1, slideIndex: 0, images: [] };
  let dialogCallback = null;
  let genCoverTheme = { bg1: '#4f46e5', bg2: '#9333ea', emoji: '🚀' };
  let draggedCard = null;
  let draggedBoardId = null;
  let activeDragOverCardEl = null;
  let activeDragOverSide = 'before';
  let singleClickTimer = null;
  let thumbSliderSaveTimer = null;

  const DEFAULT_VISIBLE_LESSONS = 12;
  const boardVisibleLimits = {};
  let stateMutationSeq = 0;
  const stateChangeListeners = [];
  const renderListeners = [];

  function notifyStateChanged() {
    stateMutationSeq++;
    stateChangeListeners.forEach(function (fn) {
      try { fn(stateMutationSeq); } catch (e) {}
    });
  }

  function notifyRendered(reason) {
    renderListeners.forEach(function (fn) {
      try { fn(reason || 'render'); } catch (e) {}
    });
  }

  function clearCardDragIndicators() {
    if (activeDragOverCardEl) {
      activeDragOverCardEl.classList.remove('drag-insert-before', 'drag-insert-after', 'drag-target-card');
      activeDragOverCardEl = null;
    }
    document.querySelectorAll('.drag-insert-before, .drag-insert-after, .drag-target-card, .drag-target-row').forEach(function (el) {
      el.classList.remove('drag-insert-before', 'drag-insert-after', 'drag-target-card', 'drag-target-row');
    });
  }

  function ensureLessonVisible(boardId, lessonId) {
    if (!boardId || !lessonId) return;
    const board = getBoardById(boardId);
    if (!board || !Array.isArray(board.lessons)) return;
    const total = board.lessons.length;
    if (total <= DEFAULT_VISIBLE_LESSONS) return;
    const idx = board.lessons.findIndex(function (l) { return l.id === lessonId; });
    if (idx === -1) return;
    const distanceFromNewest = total - idx;
    const curLimit = boardVisibleLimits[boardId] || DEFAULT_VISIBLE_LESSONS;
    if (distanceFromNewest > curLimit) {
      boardVisibleLimits[boardId] = Math.max(distanceFromNewest + 4, curLimit);
    }
  }

  function getDatabaseStats() {
    let boardsCount = 0;
    let lessonsCount = 0;
    let cardsCount = 0;
    if (appState && Array.isArray(appState.boards)) {
      boardsCount = appState.boards.length;
      appState.boards.forEach(function (b) {
        const ls = Array.isArray(b.lessons) ? b.lessons : [];
        lessonsCount += ls.length;
        ls.forEach(function (l) {
          cardsCount += Array.isArray(l.cards) ? l.cards.length : 0;
        });
      });
    }
    let stateBytes = 0;
    try {
      const leanForMeasure = buildLeanStateOnly(appState);
      const jsonStr = JSON.stringify(leanForMeasure);
      stateBytes = typeof Blob !== 'undefined' ? new Blob([jsonStr]).size : jsonStr.length * 2;
    } catch (e) {}
    return {
      boardsCount: boardsCount,
      lessonsCount: lessonsCount,
      cardsCount: cardsCount,
      stateBytes: stateBytes,
      mediaCacheCount: Object.keys(mediaCache).length
    };
  }

  const LS_KEY = 'VisualLessonBoard_State_v4';
  const IDB_NAME = 'VisualLessonBoardDB_v4';
  const IDB_STORE = 'boardStore';

  /* ========================================================================
     СХОВИЩЕ ПОВНОРОЗМІРНИХ КАРТИНОК (card_media) ТА ЛЕГКИХ МІНІАТЮР
     ======================================================================== */
  const mediaCache = {};
  const mediaCacheOrder = [];
  const MAX_MEDIA_CACHE_ENTRIES = 35;
  const pendingMediaQueue = [];
  const queuedSet = {};
  let isUploadingQueue = false;
  let totalQueuedInBatch = 0;
  let uploadedInBatch = 0;

  function setMediaCache(key, arr) {
    if (!key || !Array.isArray(arr) || arr.length === 0) return;
    mediaCache[key] = arr;
    const pos = mediaCacheOrder.indexOf(key);
    if (pos !== -1) mediaCacheOrder.splice(pos, 1);
    mediaCacheOrder.push(key);
    while (mediaCacheOrder.length > MAX_MEDIA_CACHE_ENTRIES) {
      let evicted = false;
      for (let i = 0; i < mediaCacheOrder.length - 1; i++) {
        const candidate = mediaCacheOrder[i];
        if (!queuedSet[candidate]) {
          mediaCacheOrder.splice(i, 1);
          delete mediaCache[candidate];
          evicted = true;
          break;
        }
      }
      if (!evicted) break;
    }
  }

  function removeMediaCacheKey(key) {
    if (!key) return;
    delete mediaCache[key];
    const pos = mediaCacheOrder.indexOf(key);
    if (pos !== -1) mediaCacheOrder.splice(pos, 1);
  }

  /* ========================================================================
     ДЕДУПЛІКОВАНІ МІНІАТЮРИ (card_thumbs) ДЛЯ ЛЕГКОЇ БАЗИ state_v3 (< 1 МБ)
     ======================================================================== */
  const IDB_ROOT_V3_KEY = 'root_v3';
  const IDB_UPLOADED_THUMBS_KEY = 'uploaded_thumbs_v3';
  const THUMB_BATCH_SIZE = 15;
  const thumbCache = {};
  let uploadedThumbsMap = {};
  const pendingThumbQueue = [];
  const queuedThumbSet = {};
  let isUploadingThumbQueue = false;
  let totalThumbsInBatch = 0;
  let uploadedThumbsInBatch = 0;
  let thumbUploadRetryCount = 0;
  let thumbUploadRetryTimer = null;
  let waitingForThumbsBeforeStatePush = false;

  function isExtractableThumb(imgStr) {
    return typeof imgStr === 'string' && imgStr.indexOf('data:image/') === 0 && imgStr.length > 300;
  }

  function computeThumbId(dataUrl) {
    let h1 = 2166136261;
    let h2 = 33554467;
    const len = dataUrl.length;
    for (let i = 0; i < len; i++) {
      const ch = dataUrl.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 16777619);
      h2 = Math.imul(h2 ^ ch, 2654435761);
    }
    return 'th_' + len + '_' + (h1 >>> 0).toString(36) + '_' + (h2 >>> 0).toString(36);
  }

  function extractThumbsAndBuildLeanState(stateObj, queueCloudUpload) {
    const newLocalThumbs = [];
    const seenNewLocal = {};
    if (!stateObj || !Array.isArray(stateObj.boards)) {
      return { leanState: stateObj, newLocalThumbs: newLocalThumbs };
    }

    const leanBoards = stateObj.boards.map(function (b) {
      const leanLessons = (b.lessons || []).map(function (l) {
        const leanCards = (l.cards || []).map(function (c) {
          if (!c) return c;
          const imgStr = c.image;
          if (isExtractableThumb(imgStr)) {
            let tid = c.thumbId;
            if (!tid || thumbCache[tid] !== imgStr) {
              tid = computeThumbId(imgStr);
              c.thumbId = tid;
              if (!thumbCache[tid]) {
                thumbCache[tid] = imgStr;
                if (!seenNewLocal[tid]) {
                  seenNewLocal[tid] = true;
                  newLocalThumbs.push(['thumb_' + tid, imgStr]);
                }
              } else {
                // Однакові мініатюри в пам'яті посилаються на один рядок (економія ОЗП)
                c.image = thumbCache[tid];
              }
            }
            if (queueCloudUpload && !uploadedThumbsMap[tid]) {
              enqueueThumbUpload(tid);
            }
          }

          const leanCard = {};
          const keys = Object.keys(c);
          for (let ki = 0; ki < keys.length; ki++) {
            const k = keys[ki];
            if (k === 'gallery') continue;
            if (k === 'image' && c.thumbId && isExtractableThumb(c.image)) continue;
            leanCard[k] = c[k];
          }
          return leanCard;
        });

        const leanLesson = {};
        const lKeys = Object.keys(l);
        for (let li = 0; li < lKeys.length; li++) {
          const k = lKeys[li];
          leanLesson[k] = (k === 'cards') ? leanCards : l[k];
        }
        return leanLesson;
      });

      const leanBoard = {};
      const bKeys = Object.keys(b);
      for (let bi = 0; bi < bKeys.length; bi++) {
        const k = bKeys[bi];
        leanBoard[k] = (k === 'lessons') ? leanLessons : b[k];
      }
      return leanBoard;
    });

    const leanState = {};
    const sKeys = Object.keys(stateObj);
    for (let si = 0; si < sKeys.length; si++) {
      const k = sKeys[si];
      leanState[k] = (k === 'boards') ? leanBoards : stateObj[k];
    }
    leanState.schemaVersion = 8;
    return { leanState: leanState, newLocalThumbs: newLocalThumbs };
  }

  function buildLeanStateOnly(stateObj) {
    return extractThumbsAndBuildLeanState(stateObj, false).leanState;
  }

  function enqueueThumbUpload(thumbId) {
    if (!thumbId || uploadedThumbsMap[thumbId] || queuedThumbSet[thumbId]) return;
    queuedThumbSet[thumbId] = true;
    pendingThumbQueue.push(thumbId);
    totalThumbsInBatch++;
  }

  function queueAllUnuploadedThumbsInState(stateObj) {
    if (!stateObj || !Array.isArray(stateObj.boards)) return 0;
    let added = 0;
    stateObj.boards.forEach(function (b) {
      (b.lessons || []).forEach(function (l) {
        (l.cards || []).forEach(function (c) {
          if (!c) return;
          if (isExtractableThumb(c.image)) {
            if (!c.thumbId || thumbCache[c.thumbId] !== c.image) {
              c.thumbId = computeThumbId(c.image);
              if (!thumbCache[c.thumbId]) {
                thumbCache[c.thumbId] = c.image;
              } else {
                c.image = thumbCache[c.thumbId];
              }
            }
          }
          if (c.thumbId && !uploadedThumbsMap[c.thumbId] && !queuedThumbSet[c.thumbId]) {
            enqueueThumbUpload(c.thumbId);
            added++;
          }
        });
      });
    });
    return added;
  }

  function hydrateStateWithThumbs(stateObj) {
    if (!stateObj || !Array.isArray(stateObj.boards)) return Promise.resolve(false);
    const neededSet = {};
    const neededIds = [];

    stateObj.boards.forEach(function (b) {
      (b.lessons || []).forEach(function (l) {
        (l.cards || []).forEach(function (c) {
          if (!c) return;
          if (c.thumbId) {
            if (thumbCache[c.thumbId]) {
              c.image = thumbCache[c.thumbId];
            } else if (isExtractableThumb(c.image)) {
              thumbCache[c.thumbId] = c.image;
            } else if (!neededSet[c.thumbId]) {
              neededSet[c.thumbId] = true;
              neededIds.push(c.thumbId);
            }
          }
        });
      });
    });

    function applyCachedThumbs() {
      let hydratedAny = false;
      stateObj.boards.forEach(function (b) {
        (b.lessons || []).forEach(function (l) {
          (l.cards || []).forEach(function (c) {
            if (c && c.thumbId && thumbCache[c.thumbId]) {
              if (c.image !== thumbCache[c.thumbId]) {
                c.image = thumbCache[c.thumbId];
                hydratedAny = true;
              }
            }
          });
        });
      });
      return hydratedAny;
    }

    if (neededIds.length === 0) {
      return Promise.resolve(false);
    }

    const idbKeys = neededIds.map(function (tid) { return 'thumb_' + tid; });
    return idbGetMany(idbKeys).then(function (localMap) {
      const stillMissing = [];
      neededIds.forEach(function (tid) {
        const val = localMap['thumb_' + tid];
        if (typeof val === 'string' && val.length > 0) {
          thumbCache[tid] = val;
        } else {
          stillMissing.push(tid);
        }
      });

      if (stillMissing.length === 0 || !fbThumbsRootRef) {
        return applyCachedThumbs();
      }

      updateCloudBadge('saving', "Завантажую прев'ю (" + stillMissing.length + ')...');

      if (stillMissing.length > 35) {
        // Новий пристрій або масова синхронізація: забираємо всі прев'ю одним запитом
        return fbThumbsRootRef.once('value').then(function (snap) {
          const allRemote = snap.val() || {};
          const toSaveLocal = [];
          let uploadedMapChanged = false;
          stillMissing.forEach(function (tid) {
            if (typeof allRemote[tid] === 'string' && allRemote[tid].length > 0) {
              thumbCache[tid] = allRemote[tid];
              toSaveLocal.push(['thumb_' + tid, allRemote[tid]]);
              if (!uploadedThumbsMap[tid]) {
                uploadedThumbsMap[tid] = 1;
                uploadedMapChanged = true;
              }
            }
          });
          if (uploadedMapChanged) {
            toSaveLocal.push([IDB_UPLOADED_THUMBS_KEY, uploadedThumbsMap]);
          }
          if (toSaveLocal.length > 0) {
            idbPutMany(toSaveLocal);
          }
          return applyCachedThumbs();
        }).catch(function () {
          return applyCachedThumbs();
        });
      }

      // Звичайне оновлення між ноутбуками: забираємо ЛИШЕ кілька нових прев'ю
      const tasks = stillMissing.map(function (tid) {
        return fbThumbsRootRef.child(tid).once('value').then(function (snap) {
          const val = snap.val();
          if (typeof val === 'string' && val.length > 0) {
            thumbCache[tid] = val;
            uploadedThumbsMap[tid] = 1;
            return ['thumb_' + tid, val];
          }
          return null;
        }).catch(function () { return null; });
      });

      return Promise.all(tasks).then(function (results) {
        const toSaveLocal = results.filter(Boolean);
        if (toSaveLocal.length > 0) {
          toSaveLocal.push([IDB_UPLOADED_THUMBS_KEY, uploadedThumbsMap]);
          idbPutMany(toSaveLocal);
        }
        return applyCachedThumbs();
      });
    });
  }

  function processThumbUploadQueue() {
    if (isUploadingThumbQueue) return;
    if (!fbThumbsRootRef || pendingThumbQueue.length === 0) {
      if (pendingThumbQueue.length === 0 && totalThumbsInBatch > 0) {
        totalThumbsInBatch = 0;
        uploadedThumbsInBatch = 0;
      }
      if (waitingForThumbsBeforeStatePush) {
        waitingForThumbsBeforeStatePush = false;
        flushCloudPushNow();
      } else if (pendingMediaQueue.length === 0 && !hasPendingCloudPush) {
        updateCloudBadge('online', 'Хмара синхронізована ✓');
      }
      return;
    }

    isUploadingThumbQueue = true;
    const batchIds = pendingThumbQueue.slice(0, THUMB_BATCH_SIZE);
    const doneNow = Math.min(uploadedThumbsInBatch + batchIds.length, totalThumbsInBatch);
    if (totalThumbsInBatch > THUMB_BATCH_SIZE) {
      updateCloudBadge('saving', "Оптимізую прев'ю (" + doneNow + '/' + totalThumbsInBatch + ')...');
    } else {
      updateCloudBadge('saving', 'Зберігаю...');
    }

    const missingInMem = batchIds.filter(function (tid) { return !thumbCache[tid]; });
    const loadMissingPromise = missingInMem.length > 0
      ? idbGetMany(missingInMem.map(function (tid) { return 'thumb_' + tid; }))
      : Promise.resolve({});

    loadMissingPromise.then(function (loadedMap) {
      const updatePayload = {};
      const validIds = [];
      batchIds.forEach(function (tid) {
        const val = thumbCache[tid] || loadedMap['thumb_' + tid];
        if (typeof val === 'string' && val.length > 0) {
          thumbCache[tid] = val;
          updatePayload[tid] = val;
          validIds.push(tid);
        }
      });

      const finishBatch = function () {
        for (let i = 0; i < batchIds.length; i++) {
          const tid = batchIds[i];
          const qPos = pendingThumbQueue.indexOf(tid);
          if (qPos !== -1) pendingThumbQueue.splice(qPos, 1);
          delete queuedThumbSet[tid];
          if (validIds.indexOf(tid) !== -1) {
            uploadedThumbsMap[tid] = 1;
          }
        }
        uploadedThumbsInBatch += batchIds.length;
        thumbUploadRetryCount = 0;
        idbPut(IDB_UPLOADED_THUMBS_KEY, uploadedThumbsMap);
        isUploadingThumbQueue = false;

        if (pendingThumbQueue.length === 0) {
          totalThumbsInBatch = 0;
          uploadedThumbsInBatch = 0;
          if (waitingForThumbsBeforeStatePush || hasPendingCloudPush) {
            waitingForThumbsBeforeStatePush = false;
            flushCloudPushNow();
          } else if (pendingMediaQueue.length === 0) {
            updateCloudBadge('online', 'Хмара синхронізована ✓');
          }
        } else {
          setTimeout(processThumbUploadQueue, 120);
        }
      };

      if (validIds.length === 0) {
        finishBatch();
        return;
      }

      fbThumbsRootRef.update(updatePayload).then(finishBatch).catch(function () {
        isUploadingThumbQueue = false;
        if (thumbUploadRetryCount < 3) {
          thumbUploadRetryCount++;
          updateCloudBadge('saving', 'Повтор синхронізації (' + thumbUploadRetryCount + '/3)...');
          if (thumbUploadRetryTimer) clearTimeout(thumbUploadRetryTimer);
          thumbUploadRetryTimer = setTimeout(processThumbUploadQueue, 4000);
        } else {
          updateCloudBadge('offline', 'Помилка мережі (клік — повторити)');
        }
      });
    });
  }

  let fbBoardRef = null;
  let fbMetaRef = null;
  let fbThumbsRootRef = null;
  let fbLegacyBoardRef = null;
  let fbLegacyMetaRef = null;
  let fbMediaRootRef = null;
  let isApplyingRemoteUpdate = false;
  let pushDebounceTimer = null;
  let hasPendingCloudPush = false;
  let localSaveTimer = null;
  let pendingLocalSaveNotify = false;
  let hasPendingLocalSave = false;
  let pendingTabSyncReload = false;
  let suppressLessonRenderNotify = false;
  let lastAppliedCoreThumbH = '';
  let idbInstancePromise = null;
  const tabSyncChannel = (typeof BroadcastChannel !== 'undefined')
    ? new BroadcastChannel('VisualLessonBoard_LocalTabSync_v4')
    : null;

  function openIDB() {
    if (idbInstancePromise) return idbInstancePromise;
    idbInstancePromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) return reject(new Error('No IDB'));
      try {
        const req = window.indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = function (e) {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = function (e) { resolve(e.target.result); };
        req.onerror = function (e) {
          idbInstancePromise = null;
          reject(e.target.error);
        };
      } catch (err) {
        idbInstancePromise = null;
        reject(err);
      }
    });
    return idbInstancePromise;
  }

  function idbGet(key) {
    return openIDB().then(function (db) {
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const req = tx.objectStore(IDB_STORE).get(key);
          req.onsuccess = function () { resolve(req.result || null); };
          req.onerror = function () { resolve(null); };
        } catch (e) {
          resolve(null);
        }
      });
    }).catch(function () { return null; });
  }

  function idbPut(key, val) {
    return openIDB().then(function (db) {
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put(val, key);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
        } catch (e) {
          resolve(false);
        }
      });
    }).catch(function () { return false; });
  }

  function idbDelete(key) {
    return openIDB().then(function (db) {
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).delete(key);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
        } catch (e) {
          resolve(false);
        }
      });
    }).catch(function () { return false; });
  }

  function idbGetMany(keys) {
    if (!Array.isArray(keys) || keys.length === 0) return Promise.resolve({});
    return openIDB().then(function (db) {
      return new Promise(function (resolve) {
        const result = {};
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const store = tx.objectStore(IDB_STORE);
          keys.forEach(function (k) {
            const req = store.get(k);
            req.onsuccess = function () {
              if (typeof req.result !== 'undefined') result[k] = req.result;
            };
          });
          tx.oncomplete = function () { resolve(result); };
          tx.onerror = function () { resolve(result); };
          tx.onabort = function () { resolve(result); };
        } catch (e) {
          resolve(result);
        }
      });
    }).catch(function () { return {}; });
  }

  function idbPutMany(entries) {
    if (!Array.isArray(entries) || entries.length === 0) return Promise.resolve(true);
    return openIDB().then(function (db) {
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          const store = tx.objectStore(IDB_STORE);
          for (let i = 0; i < entries.length; i++) {
            store.put(entries[i][1], entries[i][0]);
          }
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
          tx.onabort = function () { resolve(false); };
        } catch (e) {
          resolve(false);
        }
      });
    }).catch(function () { return false; });
  }

  function createThumbnailDataUrl(srcDataUrl) {
    return new Promise(function (resolve) {
      if (!srcDataUrl || typeof srcDataUrl !== 'string') {
        return resolve('');
      }
      if (srcDataUrl.indexOf('data:image/svg') === 0 || srcDataUrl.indexOf('http') === 0 || srcDataUrl.length < 3500) {
        return resolve(srcDataUrl);
      }
      const img = new Image();
      img.onload = function () {
        try {
          const canvas = document.createElement('canvas');
          const maxH = 140;
          const maxW = 280;
          let w = img.naturalWidth || img.width || 220;
          let h = img.naturalHeight || img.height || 120;
          if (h > maxH) { w = Math.round(w * (maxH / h)); h = maxH; }
          if (w > maxW) { h = Math.round(h * (maxW / w)); w = maxW; }
          canvas.width = Math.max(1, w);
          canvas.height = Math.max(1, h);
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#090d16';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const out = canvas.toDataURL('image/webp', 0.68);
          resolve(out.indexOf('data:image/webp') === 0 ? out : canvas.toDataURL('image/jpeg', 0.68));
        } catch (err) {
          resolve(srcDataUrl);
        }
      };
      img.onerror = function () {
        resolve(srcDataUrl);
      };
      img.src = srcDataUrl;
    });
  }

  function getCardMediaKey(card) {
    if (!card) return '';
    return card.mediaId || card.id || '';
  }

  function isMediaKeyStillUsed(mediaKey, ignoreCardId) {
    if (!mediaKey || !appState || !Array.isArray(appState.boards)) return false;
    for (let bi = 0; bi < appState.boards.length; bi++) {
      const lessons = appState.boards[bi].lessons || [];
      for (let li = 0; li < lessons.length; li++) {
        const cards = lessons[li].cards || [];
        for (let ci = 0; ci < cards.length; ci++) {
          const c = cards[ci];
          if (!c) continue;
          if (ignoreCardId && c.id === ignoreCardId) continue;
          if (getCardMediaKey(c) === mediaKey) return true;
        }
      }
    }
    return false;
  }

  function saveCardMediaLocalAndQueueCloud(mediaKey, galleryArray, uploadToCloud) {
    if (!mediaKey || !Array.isArray(galleryArray) || galleryArray.length === 0) return;
    const copyArr = galleryArray.slice();
    setMediaCache(mediaKey, copyArr);
    idbPut('media_' + mediaKey, copyArr);
    if (uploadToCloud) {
      enqueueCardMediaUpload(mediaKey);
    }
  }

  function deleteCardMediaEverywhere(mediaKey) {
    if (!mediaKey) return;
    // ЗАПОБІЖНИК: ніколи не видаляємо спільну картинку, якщо вона ще використовується в інших уроках!
    if (isMediaKeyStillUsed(mediaKey, null)) return;
    removeMediaCacheKey(mediaKey);
    idbDelete('media_' + mediaKey);
    if (fbMediaRootRef) {
      fbMediaRootRef.child(mediaKey).remove().catch(function () {});
    }
  }

  function cleanupUnusedMediaKeys(keysList) {
    if (!Array.isArray(keysList) || keysList.length === 0) return;
    const seen = {};
    keysList.forEach(function (k) {
      if (!k || seen[k]) return;
      seen[k] = true;
      deleteCardMediaEverywhere(k);
    });
  }

  function ensureCardFullGallery(card) {
    if (!card) return Promise.resolve([]);
    const mKey = getCardMediaKey(card);
    if (!mKey) return Promise.resolve(card.image ? [card.image] : []);
    if (Array.isArray(card.gallery) && card.gallery.length > 0) {
      const copyArr = card.gallery.slice();
      setMediaCache(mKey, copyArr);
      return Promise.resolve(copyArr);
    }
    if (mediaCache[mKey] && mediaCache[mKey].length > 0) {
      setMediaCache(mKey, mediaCache[mKey]);
      return Promise.resolve(mediaCache[mKey]);
    }
    return idbGet('media_' + mKey).then(function (localArr) {
      if (Array.isArray(localArr) && localArr.length > 0) {
        setMediaCache(mKey, localArr);
        return localArr;
      }
      if (fbMediaRootRef) {
        return fbMediaRootRef.child(mKey).once('value').then(function (snap) {
          const val = snap.val();
          const remoteArr = val && Array.isArray(val.gallery) ? val.gallery : (Array.isArray(val) ? val : null);
          if (remoteArr && remoteArr.length > 0) {
            setMediaCache(mKey, remoteArr);
            idbPut('media_' + mKey, remoteArr);
            return remoteArr;
          }
          return card.image ? [card.image] : [];
        }).catch(function () {
          return card.image ? [card.image] : [];
        });
      }
      return card.image ? [card.image] : [];
    });
  }

  function enqueueCardMediaUpload(cardId) {
    if (!cardId || queuedSet[cardId]) return;
    queuedSet[cardId] = true;
    pendingMediaQueue.push(cardId);
    totalQueuedInBatch++;
    processMediaUploadQueue();
  }

  function processMediaUploadQueue() {
    if (isUploadingQueue) return;
    if (!fbMediaRootRef || pendingMediaQueue.length === 0) {
      if (pendingMediaQueue.length === 0 && totalQueuedInBatch > 0) {
        totalQueuedInBatch = 0;
        uploadedInBatch = 0;
        updateCloudBadge('online', 'Хмара синхронізована ✓');
      }
      return;
    }
    isUploadingQueue = true;
    const nextCardId = pendingMediaQueue[0];
    const currentNum = Math.min(uploadedInBatch + 1, totalQueuedInBatch);
    if (totalQueuedInBatch > 1) {
      updateCloudBadge('saving', 'Хмара (' + currentNum + '/' + totalQueuedInBatch + ')...');
    } else {
      updateCloudBadge('saving', 'Зберігаю...');
    }

    const getGalleryPromise = (mediaCache[nextCardId] && mediaCache[nextCardId].length > 0)
      ? Promise.resolve(mediaCache[nextCardId])
      : idbGet('media_' + nextCardId);

    getGalleryPromise.then(function (galleryData) {
      if (!Array.isArray(galleryData) || galleryData.length === 0) {
        pendingMediaQueue.shift();
        delete queuedSet[nextCardId];
        uploadedInBatch++;
        isUploadingQueue = false;
        processMediaUploadQueue();
        return;
      }
      fbMediaRootRef.child(nextCardId).set({
        gallery: galleryData,
        updatedAt: Date.now()
      }).then(function () {
        pendingMediaQueue.shift();
        delete queuedSet[nextCardId];
        uploadedInBatch++;
        isUploadingQueue = false;
        if (pendingMediaQueue.length === 0) {
          totalQueuedInBatch = 0;
          uploadedInBatch = 0;
          if (pendingThumbQueue.length === 0 && !hasPendingCloudPush) {
            updateCloudBadge('online', 'Хмара синхронізована ✓');
          }
        } else {
          processMediaUploadQueue();
        }
      }).catch(function () {
        isUploadingQueue = false;
        updateCloudBadge('offline', 'Помилка мережі');
      });
    });
  }

  function migrateAndOptimizeState(stateObj, shouldUploadMigratedMedia) {
    if (!stateObj || !Array.isArray(stateObj.boards)) return Promise.resolve(false);
    const tasks = [];
    let anyChanged = false;

    stateObj.boards.forEach(function (b) {
      (b.lessons || []).forEach(function (l) {
        (l.cards || []).forEach(function (card) {
          if (!card || !card.id) return;

          const hasInlineGallery = Array.isArray(card.gallery) && card.gallery.length > 0;
          const hasHeavyThumb = !card.thumbReady && card.image && card.image.length > 14000;

          const mKey = getCardMediaKey(card);
          if (hasInlineGallery || hasHeavyThumb) {
            const fullImages = hasInlineGallery ? card.gallery.slice() : [card.image];
            card.galleryCount = fullImages.length;
            delete card.gallery;
            anyChanged = true;

            setMediaCache(mKey, fullImages);
            idbPut('media_' + mKey, fullImages);
            if (shouldUploadMigratedMedia) {
              enqueueCardMediaUpload(mKey);
            }

            tasks.push(
              createThumbnailDataUrl(fullImages[0]).then(function (lightThumb) {
                card.image = lightThumb;
                card.thumbReady = true;
              })
            );
          } else {
            if (!card.galleryCount) {
              card.galleryCount = (mediaCache[mKey] && mediaCache[mKey].length) ? mediaCache[mKey].length : 1;
            }
            card.thumbReady = true;
            // Повнорозмірні оригінали підвантажуються ліниво при кліку (ensureCardFullGallery), щоб не гальмувати старт
          }
        });
      });
    });

    if (tasks.length === 0) {
      return Promise.resolve(anyChanged);
    }
    return Promise.all(tasks).then(function () {
      return true;
    });
  }

  function countTotalCards(st) {
    if (!st || !Array.isArray(st.boards)) return 0;
    let total = 0;
    st.boards.forEach(function (b) {
      (b.lessons || []).forEach(function (l) {
        total += (l.cards ? l.cards.length : 0);
      });
    });
    return total;
  }

  function mergeUnuploadedLocalCardsIntoCloud(localSt, cloudSt) {
    if (!localSt || !Array.isArray(localSt.boards)) return { state: cloudSt, mergedAny: false };
    if (!cloudSt || !Array.isArray(cloudSt.boards)) return { state: localSt, mergedAny: true };

    let mergedAny = false;
    const result = JSON.parse(JSON.stringify(cloudSt));

    localSt.boards.forEach(function (lb) {
      let cb = result.boards.find(function (x) { return x.id === lb.id; });
      if (!cb) {
        result.boards.push(JSON.parse(JSON.stringify(lb)));
        mergedAny = true;
        return;
      }
      if (!Array.isArray(cb.lessons)) cb.lessons = [];
      (lb.lessons || []).forEach(function (ll) {
        let cl = cb.lessons.find(function (y) { return y.id === ll.id; });
        if (!cl) {
          cb.lessons.push(JSON.parse(JSON.stringify(ll)));
          mergedAny = true;
          return;
        }
        if (!Array.isArray(cl.cards)) cl.cards = [];
        (ll.cards || []).forEach(function (lc) {
          const exists = cl.cards.some(function (z) { return z.id === lc.id; });
          if (!exists) {
            cl.cards.push(JSON.parse(JSON.stringify(lc)));
            mergedAny = true;
          }
        });
      });
    });

    return { state: result, mergedAny: mergedAny };
  }

  /* ========================================================================
     АВТОМАТИЧНА ХМАРА FIREBASE
     ======================================================================== */
  function updateCloudBadge(status, text) {
    const dot = document.getElementById('cloudStatusDot');
    const lbl = document.getElementById('cloudStatusText');
    if (!dot || !lbl) return;
    if (status === 'online') {
      dot.textContent = '🟢';
      lbl.textContent = text || 'Хмара синхронізована';
    } else if (status === 'saving') {
      dot.textContent = '⏳';
      lbl.textContent = text || 'Зберігаю в хмару...';
    } else {
      dot.textContent = '☁️';
      lbl.textContent = text || 'Локальний режим';
    }
  }

  function pullFullStateFromCloud(forceReplace, fromLegacyV2) {
    const targetRef = fromLegacyV2 ? fbLegacyBoardRef : fbBoardRef;
    if (!targetRef) return Promise.resolve();
    updateCloudBadge('saving', fromLegacyV2 ? 'Переношу базу в легкий формат...' : 'Оновлюю з хмари...');
    return targetRef.once('value').then(function (snap) {
      const cloudVal = snap.val();
      if (cloudVal && Array.isArray(cloudVal.boards)) {
        const cloudClean = normalizeAndCleanState(cloudVal);
        return hydrateStateWithThumbs(cloudClean).then(function () {
          const cloudTime = cloudClean.updatedAt || 0;
          const localTime = appState.updatedAt || 0;
          const localCardsCount = countTotalCards(appState);
          const cloudCardsCount = countTotalCards(cloudClean);

          if (forceReplace || appState.isInitialTemplate || cloudTime > localTime || (cloudTime === localTime && cloudCardsCount >= localCardsCount)) {
            isApplyingRemoteUpdate = true;
            const keepActiveBoard = appState.activeBoardId;
            const keepActiveLesson = appState.activeLessonId;
            const keepThumbH = appState.thumbHeight;
            appState = cloudClean;
            appState.isInitialTemplate = false;
            if (keepActiveBoard && getBoardById(keepActiveBoard)) {
              appState.activeBoardId = keepActiveBoard;
            }
            if (keepActiveLesson) {
              appState.activeLessonId = keepActiveLesson;
            }
            if (keepThumbH) {
              appState.thumbHeight = keepThumbH;
            }
            return migrateAndOptimizeState(appState, true).then(function (changed) {
              if (!appState.updatedAt) {
                appState.updatedAt = Date.now();
              }
              notifyStateChanged();
              saveLocalOnly(false, true);
              renderApp();
              isApplyingRemoteUpdate = false;
              if (changed || fromLegacyV2) {
                pushStateToFirebase(true);
              } else if (pendingMediaQueue.length === 0 && pendingThumbQueue.length === 0) {
                updateCloudBadge('online', 'Хмара синхронізована ✓');
              }
            });
          } else {
            const merged = localTime >= cloudTime
              ? mergeUnuploadedLocalCardsIntoCloud(cloudClean, appState)
              : mergeUnuploadedLocalCardsIntoCloud(appState, cloudClean);
            appState = merged.state;
            appState.isInitialTemplate = false;
            return migrateAndOptimizeState(appState, true).then(function () {
              notifyStateChanged();
              saveLocalOnly(true, true);
              renderApp();
              pushStateToFirebase(true);
            });
          }
        });
      } else {
        if (!appState.isInitialTemplate) {
          pushStateToFirebase(true);
        } else {
          updateCloudBadge('online', 'Хмара готова (натисніть 📂 Імпорт JSON)');
        }
      }
    }).catch(function () {
      updateCloudBadge('offline', 'Офлайн');
    });
  }

  function initFirebaseAutoCloud() {
    try {
      if (typeof firebase === 'undefined') return;
      if (!firebase.apps.length) {
        firebase.initializeApp({
          databaseURL: 'https://lesson-13c44-default-rtdb.firebaseio.com/',
          projectId: 'lesson-13c44'
        });
      }
      const db = firebase.database();
      // Новий легкий формат v3 (структура < 1 МБ + спільні прев'ю card_thumbs); старий state_v2 залишається недоторканим бекапом!
      fbBoardRef = db.ref('visual_lesson_board_olga/state_v3');
      fbMetaRef = db.ref('visual_lesson_board_olga/meta_v3');
      fbThumbsRootRef = db.ref('visual_lesson_board_olga/card_thumbs');
      fbLegacyBoardRef = db.ref('visual_lesson_board_olga/state_v2');
      fbLegacyMetaRef = db.ref('visual_lesson_board_olga/meta');
      fbMediaRootRef = db.ref('visual_lesson_board_olga/card_media');

      // Локальна синхронізація між вкладками одного браузера БЕЗ витрати трафіку Firebase
      function reloadStateFromLocalIDB() {
        idbGet(IDB_ROOT_V3_KEY).then(function (freshLocal) {
          if (!freshLocal || !Array.isArray(freshLocal.boards)) return;
          const cleaned = normalizeAndCleanState(freshLocal);
          return hydrateStateWithThumbs(cleaned).then(function () {
            isApplyingRemoteUpdate = true;
            const keepActiveBoard = appState.activeBoardId;
            const keepActiveLesson = appState.activeLessonId;
            appState = cleaned;
            appState.isInitialTemplate = false;
            if (keepActiveBoard && getBoardById(keepActiveBoard)) appState.activeBoardId = keepActiveBoard;
            if (keepActiveLesson) appState.activeLessonId = keepActiveLesson;
            notifyStateChanged();
            renderApp();
            isApplyingRemoteUpdate = false;
          });
        });
      }

      if (tabSyncChannel) {
        tabSyncChannel.onmessage = function (ev) {
          const msg = ev && ev.data;
          if (!msg || msg.clientId === MY_CLIENT_ID || (msg.type !== 'idb-updated' && msg.type !== 'idb-v3-updated')) return;
          if (msg.updatedAt && msg.updatedAt <= (appState.updatedAt || 0)) return;
          if (document.visibilityState === 'hidden') {
            pendingTabSyncReload = true;
            return;
          }
          reloadStateFromLocalIDB();
        };
      }

      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible' && pendingTabSyncReload) {
          pendingTabSyncReload = false;
          reloadStateFromLocalIDB();
        }
      });

      // Клік по індикатору хмари — примусова синхронізація або повтор після помилки мережі
      const badgeEl = document.getElementById('cloudStatusBadge');
      if (badgeEl && !badgeEl.dataset.syncClickBound) {
        badgeEl.dataset.syncClickBound = '1';
        badgeEl.style.cursor = 'pointer';
        badgeEl.title = 'Легкий режим v3 активний (< 1 МБ). Клікніть, щоб синхронізуватися з хмарою.';
        badgeEl.addEventListener('click', function () {
          thumbUploadRetryCount = 0;
          if (pendingThumbQueue.length > 0 || hasPendingCloudPush || waitingForThumbsBeforeStatePush) {
            flushCloudPushNow();
          } else {
            pullFullStateFromCloud(false, false);
          }
        });
      }

      if (pendingMediaQueue.length > 0) {
        processMediaUploadQueue();
      }

      // Якщо локально завантажились без частини прев'ю — дотягуємо їх
      hydrateStateWithThumbs(appState).then(function (hydratedAny) {
        if (hydratedAny) renderApp();
      });

      // ЕКОНОМНИЙ СТАРТ v3: спершу читаємо крихітний маркер meta_v3 (~60 байт!)
      fbMetaRef.once('value').then(function (metaSnap) {
        const meta = metaSnap.val();
        const localTime = appState.updatedAt || 0;

        if (meta && typeof meta.updatedAt === 'number') {
          if (!appState.isInitialTemplate && localTime >= meta.updatedAt) {
            if (localTime > meta.updatedAt) {
              pushStateToFirebase(true);
            } else {
              const missingUploadCount = queueAllUnuploadedThumbsInState(appState);
              if (missingUploadCount > 0) {
                processThumbUploadQueue();
              } else if (pendingMediaQueue.length === 0) {
                updateCloudBadge('online', 'Хмара синхронізована ✓');
              }
            }
          } else {
            // У хмарі новіша версія (наприклад, правили з іншого ноутбука) — скачуємо легкий state_v3
            pullFullStateFromCloud(false, false);
          }
        } else {
          // Перший запуск v7.0: state_v3 ще немає в хмарі — безпечно мігруємо з локальної бази або legacy state_v2
          fbLegacyMetaRef.once('value').then(function (legacyMetaSnap) {
            const legMeta = legacyMetaSnap.val();
            const legTime = (legMeta && typeof legMeta.updatedAt === 'number') ? legMeta.updatedAt : 0;
            if (appState.isInitialTemplate || (legTime > localTime)) {
              pullFullStateFromCloud(false, true);
            } else {
              // Локальна база найсвіжіша (усі правки на місці!) — вивантажуємо в легкий state_v3 + card_thumbs
              pushStateToFirebase(true);
            }
          }).catch(function () {
            if (!appState.isInitialTemplate) {
              pushStateToFirebase(true);
            } else {
              pullFullStateFromCloud(false, true);
            }
          });
        }

        // Слухаємо ТІЛЬКИ крихітний meta_v3 (~60 байт)
        fbMetaRef.on('value', function (liveMetaSnap) {
          const liveMeta = liveMetaSnap.val();
          if (!liveMeta || typeof liveMeta.updatedAt !== 'number') return;
          if (liveMeta.clientId === MY_CLIENT_ID) return;
          if (liveMeta.updatedAt <= (appState.updatedAt || 0)) return;
          pullFullStateFromCloud(false, false);
        });
      }).catch(function () {
        updateCloudBadge('offline', 'Офлайн');
      });
    } catch (e) {
      updateCloudBadge('offline', 'Офлайн');
    }
  }

  function flushCloudPushNow() {
    if (!fbBoardRef || isApplyingRemoteUpdate) return;
    if (pushDebounceTimer) {
      clearTimeout(pushDebounceTimer);
      pushDebounceTimer = null;
    }

    appState.isInitialTemplate = false;
    if (!appState.updatedAt) appState.updatedAt = Date.now();
    appState.clientId = MY_CLIENT_ID;

    const extracted = extractThumbsAndBuildLeanState(appState, true);
    if (extracted.newLocalThumbs.length > 0) {
      idbPutMany(extracted.newLocalThumbs);
    }

    // Спочатку гарантовано завантажуємо нові/відсутні прев'ю у card_thumbs, і лише потім оновлюємо state_v3 + meta_v3
    if (pendingThumbQueue.length > 0) {
      waitingForThumbsBeforeStatePush = true;
      hasPendingCloudPush = true;
      processThumbUploadQueue();
      return;
    }

    hasPendingCloudPush = false;
    waitingForThumbsBeforeStatePush = false;
    if (pendingMediaQueue.length === 0) {
      updateCloudBadge('saving', 'Зберігаю...');
    }

    const tsToWrite = appState.updatedAt;
    const leanToWrite = extracted.leanState;

    fbBoardRef.set(leanToWrite).then(function () {
      if (fbMetaRef) {
        return fbMetaRef.set({
          updatedAt: tsToWrite,
          clientId: MY_CLIENT_ID,
          schemaVersion: 8
        });
      }
    }).then(function () {
      if (pendingMediaQueue.length === 0 && pendingThumbQueue.length === 0 && !hasPendingCloudPush) {
        updateCloudBadge('online', 'Хмара синхронізована ✓');
      } else if (pendingMediaQueue.length > 0) {
        processMediaUploadQueue();
      }
    }).catch(function () {
      hasPendingCloudPush = true;
      updateCloudBadge('offline', 'Помилка мережі (клік — повторити)');
    });
  }

  function pushStateToFirebase(immediate) {
    if (!fbBoardRef || isApplyingRemoteUpdate) return;
    hasPendingCloudPush = true;
    if (pushDebounceTimer) {
      clearTimeout(pushDebounceTimer);
      pushDebounceTimer = null;
    }
    if (immediate) {
      flushCloudPushNow();
      return;
    }
    if (pendingMediaQueue.length === 0 && pendingThumbQueue.length === 0) {
      updateCloudBadge('saving', 'Зберігаю...');
    }
    pushDebounceTimer = setTimeout(function () {
      flushCloudPushNow();
    }, 1200);
  }

  window.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      if (hasPendingLocalSave) flushLocalSaveNow();
      if (hasPendingCloudPush) flushCloudPushNow();
    }
  });

  window.addEventListener('beforeunload', function () {
    if (hasPendingLocalSave) flushLocalSaveNow();
    if (hasPendingCloudPush) flushCloudPushNow();
  });

  /* ========================================================================
     1. КЛАСИФІКАЦІЯ ТИПІВ КАРТОК І РАМОК
     ======================================================================== */
  function cleanPathQuotes(rawUrl) {
    return (rawUrl || '').trim().replace(/^["']+|["']+$/g, '').trim();
  }

  function getCardGalleryCount(card) {
    if (!card) return 0;
    const mKey = getCardMediaKey(card);
    if (Array.isArray(card.gallery) && card.gallery.length > 0) {
      return card.gallery.length;
    }
    if (mKey && mediaCache[mKey] && mediaCache[mKey].length > 0) {
      return mediaCache[mKey].length;
    }
    if (typeof card.galleryCount === 'number' && card.galleryCount > 0) {
      return card.galleryCount;
    }
    if (card.image) return 1;
    return 0;
  }

function normalizeUrlForReuse(rawUrl) {
    let u = cleanPathQuotes(rawUrl || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .trim();
    if (!u || u.length < 5) return '';

    // Розкодовуємо кирилицю та пробіли (%D0%..., %20) з адресного рядка браузера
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

    // Приводимо file:///D:/... і D:\... до єдиного вигляду без букви диска
    if (u.indexOf('file://') === 0) {
      u = u.replace(/^file:\/*/, '');
    }
    if (u.length > 3 && u.charAt(1) === ':' && (u.charAt(2) === BS || u.charAt(2) === '/')) {
      return 'local_rel:' + u.slice(2).replace(/\//g, BS).replace(/[\\]+/g, BS).replace(/[\\]+$/, '');
    }

    if (u.indexOf('.') === -1 && u.indexOf('/') === -1 && u.indexOf(BS) === -1) {
      return '';
    }

    // Однакові ігри Wordwall незалежно від мови (/uk/, /ru/) чи хвоста назви
    const wwMatch = u.match(/wordwall\.net\/(?:[a-z]{2}\/)?(?:resource|play)\/(\d+)/);
    if (wwMatch) {
      return 'wordwall:' + wwMatch[1];
    }

    // Прибираємо http/https, www., /index.html та слеш у кінці
    u = u.replace(/^https?:\/\//, '').replace(/^www\./, '');
    u = u.replace(/\/index\.html?([?#]|$)/, '$1');
    u = u.replace(/[\\/]+$/, '');
    return 'url:' + u;
  }

  function isCardFromTopicsTree(boardId) {
    const path = getBoardBreadcrumbPath(boardId);
    if (!path || path.length === 0) return false;
    const root = path[0];
    if (root.id === 'b_root_topics') return true;
    return (root.name || '').toLowerCase().indexOf('тем') !== -1;
  }

  function findCardsBySameUrl(rawUrl, excludeCardId) {
    const key = normalizeUrlForReuse(rawUrl);
    if (!key || !appState || !Array.isArray(appState.boards)) return [];
    const matches = [];
    appState.boards.forEach(function (board) {
      (board.lessons || []).forEach(function (lesson) {
        (lesson.cards || []).forEach(function (card) {
          if (!card) return;
          if (excludeCardId && card.id === excludeCardId) return;
          if (card.badge === 'text' || (card.textContent && !card.url)) return;
          const cKey = normalizeUrlForReuse(card.url);
          if (cKey && cKey === key) {
            matches.push({ board: board, lesson: lesson, card: card });
          }
        });
      });
    });
    return matches;
  }

  function findBestMatchForAutoImage(rawUrl, excludeCardId) {
    const matches = findCardsBySameUrl(rawUrl, excludeCardId);
    if (matches.length === 0) return null;
    // Спочатку шукаємо реальну картинку (не авто-заглушку SVG), з пріоритетом з розділу «📚 ТЕМИ»
    const withRealImage = matches.filter(function (m) {
      return m.card && m.card.image && m.card.image.indexOf('data:image/svg+xml') !== 0;
    });
    const pool = withRealImage.length > 0 ? withRealImage : matches.filter(function (m) { return m.card && m.card.image; });
    if (pool.length === 0) return null;
    const fromTopics = pool.find(function (m) { return isCardFromTopicsTree(m.board.id); });
    return fromTopics || pool[pool.length - 1];
  }

  function classifyCard(card) {
    if (!card) return 'web';
    const badge = (card.badge || 'auto').toLowerCase();
    if (badge === 'gallery') return 'gallery';
    if (badge === 'pdf') return 'pdf';
    if (badge === 'local') return 'local';
    if (badge === 'web') return 'web';

    const galCount = getCardGalleryCount(card);
    const u = cleanPathQuotes(card.url);

    if (galCount > 1 || !u) {
      return 'gallery';
    }

    const lower = u.toLowerCase();
    if (lower.endsWith('.pdf') || lower.indexOf('.pdf?') !== -1 || lower.indexOf('.pdf#') !== -1 || lower.indexOf('/pdf/') !== -1) {
      return 'pdf';
    }

    const hasDriveColon = u.length >= 2 && u.charAt(1) === ':';
    const hasBackslash = u.indexOf(BS) !== -1;
    if (hasDriveColon || lower.startsWith('file://') || (hasBackslash && !lower.startsWith('http'))) {
      return 'local';
    }

    return 'web';
  }

  function getFrameInfo(type, galleryCount) {
    if (type === 'gallery') {
      const countLbl = (galleryCount && galleryCount > 1) ? ('🖥️ ' + galleryCount + ' карт.') : '🖥️ Картинка';
      return {
        frameClass: 'frame-gallery',
        badgeText: countLbl,
        badgeClass: 'bg-purple-600/95 text-white'
      };
    }
    if (type === 'pdf') {
      return {
        frameClass: 'frame-pdf',
        badgeText: '📄 PDF',
        badgeClass: 'bg-rose-600/95 text-white'
      };
    }
    if (type === 'local') {
      return {
        frameClass: 'frame-local',
        badgeText: '💻 ПК',
        badgeClass: 'bg-emerald-600/95 text-white'
      };
    }
    return {
      frameClass: 'frame-web',
      badgeText: '🌐 Сайт',
      badgeClass: 'bg-sky-600/95 text-white'
    };
  }

  /* ========================================================================
     2. ОКРЕМЕ ВІКНО ПОКАЗУ КАРТИНОК ДЛЯ ДРУГОГО МОНІТОРА (БЕЗПЕЧНЕ ДЛЯ LIVE SERVER)
     ======================================================================== */
  function openSecondMonitorViewer(lessonId, cardId) {
    const found = findLessonAndCard(lessonId, cardId);
    if (!found.card) return;
    const card = found.card;
    const winTitle = card.title || (found.lesson ? found.lesson.number : 'Перегляд картинок');

    const popup = window.open('', '_blank', 'width=1150,height=820,resizable=yes,scrollbars=yes');
    if (!popup) {
      showToast('Браузер заблокував спливаюче вікно — дозвольте відкриття вікон для цього сайту', 'rose');
      return;
    }

    const T_DOC = '<!DOC' + 'TYPE html>';
    const T_HTML_O = '<ht' + 'ml lang="uk">';
    const T_HTML_C = '<\/ht' + 'ml>';
    const T_HEAD_O = '<he' + 'ad>';
    const T_HEAD_C = '<\/he' + 'ad>';
    const T_BODY_O = '<bo' + 'dy';
    const T_BODY_C = '<\/bo' + 'dy>';
    const T_SCR_O = '<scr' + 'ipt>';
    const T_SCR_C = '<\/scr' + 'ipt>';

    popup.document.open();
    popup.document.write(
      T_DOC + T_HTML_O + T_HEAD_O + '<meta charset="UTF-8"><title>Завантаження...</title>' + T_HEAD_C +
      T_BODY_O + ' style="margin:0;background:#090d16;color:#cbd5e1;font-family:Inter,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;">⏳ Завантаження чітких оригіналів...' +
      T_BODY_C + T_HTML_C
    );
    popup.document.close();

    ensureCardFullGallery(card).then(function (images) {
      if (!images || images.length === 0) {
        popup.close();
        showToast('У цій картці немає зображень', 'rose');
        return;
      }

      const imagesJson = JSON.stringify(images);
      const safeTitle = escapeHtml(winTitle);

      const html = T_DOC + T_HTML_O + T_HEAD_O + '<meta charset="UTF-8">' +
        '<title>🖥️ ' + safeTitle + ' (' + images.length + ' шт.)</title>' +
        '<style>' +
        '*{box-sizing:border-box;}body{margin:0;background:#090d16;color:#f3f4f6;font-family:Inter,Arial,sans-serif;display:flex;flex-direction:column;height:100vh;overflow:hidden;}' +
        'header{background:#111827;border-bottom:1px solid #1f2937;padding:8px 16px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;z-index:20;}' +
        '.btn{background:#1f2937;color:#e5e7eb;border:1px solid #374151;padding:6px 12px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;transition:0.15s;}' +
        '.btn:hover{background:#374151;color:#fff;}' +
        '.btn.active{background:#4f46e5;border-color:#6366f1;color:#fff;}' +
        '#viewport{flex:1;overflow:auto;padding:20px;display:flex;flex-direction:column;align-items:center;gap:24px;}' +
        '.img-card{background:#111827;border:2px solid #374151;border-radius:14px;padding:10px;box-shadow:0 10px 30px rgba(0,0,0,0.6);max-width:100%;transition:transform 0.15s ease;position:relative;}' +
        '.img-card img{display:block;max-width:100%;height:auto;border-radius:8px;margin:0 auto;}' +
        '.img-num{position:absolute;top:16px;left:16px;background:rgba(17,24,39,0.85);color:#a5b4fc;border:1px solid #4f46e5;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;}' +
        '.slide-mode #viewport{justify-content:center;}' +
        '.slide-mode .img-card img{max-height:calc(100vh - 110px);width:auto;}' +
        '</style>' + T_HEAD_C + T_BODY_O + '>' +
        '<header>' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            '<span style="font-weight:800;font-size:14px;color:#c084fc;">🖥️ ' + safeTitle + '</span>' +
            '<span style="font-size:12px;color:#9ca3af;">(Перетягніть це вікно на 2-й монітор)</span>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
            '<button id="btnModeStrip" class="btn active" onclick="setMode(\'strip\')">📜 Стрічка (усі підряд)</button>' +
            '<button id="btnModeSlide" class="btn" onclick="setMode(\'slide\')">🖼️ Слайди (по одній)</button>' +
            '<div id="slideControls" style="display:none;align-items:center;gap:6px;margin-left:6px;">' +
              '<button class="btn" onclick="prevSlide()">⬅️ Попередня</button>' +
              '<span id="slideCounter" style="font-size:13px;font-weight:700;padding:0 6px;color:#e0e7ff;">1 / ' + images.length + '</span>' +
              '<button class="btn" onclick="nextSlide()">Наступна ➡️</button>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:4px;margin-left:8px;">' +
              '<button class="btn" onclick="changeZoom(-15)">🔍 −</button>' +
              '<span id="zoomLabel" style="font-size:12px;font-family:monospace;min-width:46px;text-align:center;">100%</span>' +
              '<button class="btn" onclick="changeZoom(15)">🔍 +</button>' +
              '<button class="btn" onclick="resetZoom()">1:1</button>' +
            '</div>' +
          '</div>' +
        '</header>' +
        '<div id="viewport"></div>' +
        T_SCR_O +
          'const imgs = ' + imagesJson + ';' +
          'let mode = imgs.length > 1 ? "strip" : "slide";' +
          'let currentIdx = 0;' +
          'let zoom = 100;' +
          'function render(){' +
            'document.body.className = mode === "slide" ? "slide-mode" : "";' +
            'document.getElementById("btnModeStrip").className = "btn" + (mode === "strip" ? " active" : "");' +
            'document.getElementById("btnModeSlide").className = "btn" + (mode === "slide" ? " active" : "");' +
            'document.getElementById("slideControls").style.display = (mode === "slide" && imgs.length > 1) ? "flex" : "none";' +
            'document.getElementById("slideCounter").textContent = (currentIdx + 1) + " / " + imgs.length;' +
            'const vp = document.getElementById("viewport");' +
            'vp.innerHTML = "";' +
            'if(mode === "strip"){' +
              'imgs.forEach(function(src, i){' +
                'const box = document.createElement("div");' +
                'box.className = "img-card";' +
                'box.style.width = zoom + "%";' +
                'box.innerHTML = (imgs.length > 1 ? "<span class=\\"img-num\\">Картинка " + (i+1) + " з " + imgs.length + "</span>" : "") + "<img src=\\"" + src + "\\">";' +
                'vp.appendChild(box);' +
              '});' +
            '} else {' +
              'const box = document.createElement("div");' +
              'box.className = "img-card";' +
              'box.style.transform = "scale(" + (zoom/100) + ")";' +
              'box.style.transformOrigin = "top center";' +
              'box.innerHTML = (imgs.length > 1 ? "<span class=\\"img-num\\">Картинка " + (currentIdx+1) + " з " + imgs.length + "</span>" : "") + "<img src=\\"" + imgs[currentIdx] + "\\">";' +
              'vp.appendChild(box);' +
            '}' +
          '}' +
          'function setMode(m){ mode = m; zoom = 100; document.getElementById("zoomLabel").textContent = "100%"; render(); }' +
          'function prevSlide(){ currentIdx = (currentIdx - 1 + imgs.length) % imgs.length; render(); }' +
          'function nextSlide(){ currentIdx = (currentIdx + 1) % imgs.length; render(); }' +
          'function changeZoom(d){ zoom = Math.max(40, Math.min(250, zoom + d)); document.getElementById("zoomLabel").textContent = zoom + "%"; render(); }' +
          'function resetZoom(){ zoom = 100; document.getElementById("zoomLabel").textContent = "100%"; render(); }' +
          'window.addEventListener("keydown", function(e){' +
            'if(e.key === "ArrowRight") nextSlide();' +
            'else if(e.key === "ArrowLeft") prevSlide();' +
          '});' +
          'render();' +
        T_SCR_C + T_BODY_C + T_HTML_C;

      popup.document.open();
      popup.document.write(html);
      popup.document.close();
    });
  }

  /* ========================================================================
     3. РОБОТА З ІЄРАРХІЄЮ ТА ЗМІНОЮ МІСЦЯМИ ДОЩОК І ПІДДОШОК
     ======================================================================== */
  function getBoardById(id) {
    if (!id) return null;
    return appState.boards.find(function (b) { return b.id === id; }) || null;
  }

  function getChildBoards(parentId) {
    const pid = parentId || null;
    return appState.boards.filter(function (b) {
      return (b.parentId || null) === pid;
    });
  }

  function reorderSiblingBoard(boardId, directionOrTargetId) {
    const board = getBoardById(boardId);
    if (!board) return;
    const parentId = board.parentId || null;
    const siblings = getChildBoards(parentId);
    if (siblings.length < 2) return;

    const currentIndexInSiblings = siblings.findIndex(function (b) { return b.id === boardId; });
    if (currentIndexInSiblings === -1) return;

    let targetSibling = null;
    if (directionOrTargetId === 'left') {
      if (currentIndexInSiblings === 0) return;
      targetSibling = siblings[currentIndexInSiblings - 1];
    } else if (directionOrTargetId === 'right') {
      if (currentIndexInSiblings >= siblings.length - 1) return;
      targetSibling = siblings[currentIndexInSiblings + 1];
    } else {
      targetSibling = siblings.find(function (b) { return b.id === directionOrTargetId; });
    }

    if (!targetSibling || targetSibling.id === board.id) return;

    const idxA = appState.boards.findIndex(function (b) { return b.id === board.id; });
    const idxB = appState.boards.findIndex(function (b) { return b.id === targetSibling.id; });
    if (idxA !== -1 && idxB !== -1) {
      const temp = appState.boards[idxA];
      appState.boards[idxA] = appState.boards[idxB];
      appState.boards[idxB] = temp;
      saveState();
      renderApp();
      showToast('Порядок дощок змінено!', 'emerald');
    }
  }

  function getBoardBreadcrumbPath(boardId) {
    const chain = [];
    let curr = getBoardById(boardId);
    let safety = 0;
    while (curr && safety < 30) {
      chain.unshift(curr);
      curr = getBoardById(curr.parentId);
      safety++;
    }
    return chain;
  }

  function getBoardFullTitle(boardId) {
    const path = getBoardBreadcrumbPath(boardId);
    return path.map(function (b) { return b.name; }).join(' › ');
  }

  function getBoardStats(boardId) {
    const directChildren = getChildBoards(boardId);
    const board = getBoardById(boardId);
    let lessonsCount = board && Array.isArray(board.lessons) ? board.lessons.length : 0;
    let cardsCount = board && Array.isArray(board.lessons)
      ? board.lessons.reduce(function (s, l) { return s + (l.cards ? l.cards.length : 0); }, 0)
      : 0;

    directChildren.forEach(function (ch) {
      const sub = getBoardStats(ch.id);
      lessonsCount += sub.lessonsCount;
      cardsCount += sub.cardsCount;
    });

    return {
      subboardsCount: directChildren.length,
      lessonsCount: lessonsCount,
      cardsCount: cardsCount
    };
  }

  function isDescendantOf(candidateId, targetId) {
    let curr = getBoardById(candidateId);
    let safety = 0;
    while (curr && safety < 30) {
      if (curr.id === targetId) return true;
      curr = getBoardById(curr.parentId);
      safety++;
    }
    return false;
  }

  function collectBoardSubtreeMediaKeys(boardId, outKeys) {
    const children = getChildBoards(boardId);
    children.forEach(function (ch) {
      collectBoardSubtreeMediaKeys(ch.id, outKeys);
    });
    const b = getBoardById(boardId);
    if (b && Array.isArray(b.lessons)) {
      b.lessons.forEach(function (l) {
        (l.cards || []).forEach(function (c) {
          const mk = getCardMediaKey(c);
          if (mk) outKeys.push(mk);
        });
      });
    }
  }

  function removeBoardSubtreeFromState(boardId) {
    const children = getChildBoards(boardId);
    children.forEach(function (ch) {
      removeBoardSubtreeFromState(ch.id);
    });
    appState.boards = appState.boards.filter(function (x) { return x.id !== boardId; });
  }

  function deleteBoardAndDescendants(boardId) {
    const keysToCheck = [];
    collectBoardSubtreeMediaKeys(boardId, keysToCheck);
    removeBoardSubtreeFromState(boardId);
    cleanupUnusedMediaKeys(keysToCheck);
  }

  /* ========================================================================
     4. АСИНХРОННИЙ КЕШ (IndexedDB) + ХМАРНЕ ЗБЕРЕЖЕННЯ
     ======================================================================== */
  function loadSavedStateAndStartCloud() {
    let lsParsed = null;
    try {
      const raw = window.localStorage.getItem(LS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && Array.isArray(p.boards) && p.boards.length > 0) {
          lsParsed = normalizeAndCleanState(p);
        }
      }
    } catch (e) {}

    idbGetMany([IDB_ROOT_V3_KEY, IDB_UPLOADED_THUMBS_KEY]).then(function (v3Data) {
      if (v3Data && v3Data[IDB_UPLOADED_THUMBS_KEY] && typeof v3Data[IDB_UPLOADED_THUMBS_KEY] === 'object') {
        uploadedThumbsMap = v3Data[IDB_UPLOADED_THUMBS_KEY];
      }

      const v3Root = v3Data ? v3Data[IDB_ROOT_V3_KEY] : null;
      if (v3Root && Array.isArray(v3Root.boards) && v3Root.boards.length > 0) {
        const cleanedV3 = normalizeAndCleanState(v3Root);
        return hydrateStateWithThumbs(cleanedV3).then(function () {
          appState = cleanedV3;
          appState.isInitialTemplate = false;
          notifyStateChanged();
          renderApp();
          initFirebaseAutoCloud();
        });
      }

      // Перший запуск v7.0: підхоплюємо вашу повну локальну базу з попередньої версії ('root')
      return idbGet('root').then(function (idbResult) {
        let chosenState = null;
        if (idbResult && Array.isArray(idbResult.boards) && idbResult.boards.length > 0) {
          chosenState = normalizeAndCleanState(idbResult);
          if (lsParsed && countTotalCards(lsParsed) > countTotalCards(chosenState)) {
            chosenState = mergeUnuploadedLocalCardsIntoCloud(lsParsed, chosenState).state;
          }
        } else if (lsParsed) {
          chosenState = lsParsed;
        }

        if (chosenState) {
          appState = chosenState;
          appState.isInitialTemplate = false;
          notifyStateChanged();
          renderApp();
          return migrateAndOptimizeState(appState, true).then(function (wasMigrated) {
            saveLocalOnly(false, true);
            try { window.localStorage.removeItem(LS_KEY); } catch (e) {}
            if (wasMigrated) {
              renderApp();
            }
            initFirebaseAutoCloud();
          });
        } else {
          initFirebaseAutoCloud();
        }
      });
    }).catch(function () {
      if (lsParsed) {
        appState = lsParsed;
        appState.isInitialTemplate = false;
        renderApp();
      }
      initFirebaseAutoCloud();
    });
  }

  function flushLocalSaveNow() {
    if (localSaveTimer) {
      clearTimeout(localSaveTimer);
      localSaveTimer = null;
    }
    const shouldNotify = pendingLocalSaveNotify;
    pendingLocalSaveNotify = false;
    hasPendingLocalSave = false;

    const extracted = extractThumbsAndBuildLeanState(appState, false);
    const entriesToPut = extracted.newLocalThumbs.slice();
    entriesToPut.push([IDB_ROOT_V3_KEY, extracted.leanState]);

    idbPutMany(entriesToPut).then(function () {
      if (shouldNotify && tabSyncChannel) {
        try {
          tabSyncChannel.postMessage({
            type: 'idb-v3-updated',
            updatedAt: appState.updatedAt || Date.now(),
            clientId: MY_CLIENT_ID
          });
        } catch (e) {}
      }
    });
  }

  function saveLocalOnly(notifySiblingTabs, immediate) {
    hasPendingLocalSave = true;
    if (notifySiblingTabs) pendingLocalSaveNotify = true;
    if (immediate) {
      flushLocalSaveNow();
      return;
    }
    if (localSaveTimer) clearTimeout(localSaveTimer);
    localSaveTimer = setTimeout(flushLocalSaveNow, 220);
  }

  function saveState() {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    appState.isInitialTemplate = false;
    appState.updatedAt = Date.now();
    appState.clientId = MY_CLIENT_ID;
    notifyStateChanged();
    updateFooterStatus(timeStr);
    saveLocalOnly(true);
    pushStateToFirebase(false);
  }

  window.addEventListener('dragover', function (e) {
    if (e.dataTransfer && e.dataTransfer.types && Array.from(e.dataTransfer.types).indexOf('Files') !== -1) {
      e.preventDefault();
    }
  });
  window.addEventListener('drop', function (e) {
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      if (file.name && file.name.toLowerCase().endsWith('.json')) {
        e.preventDefault();
        importJsonFileObject(file);
      }
    }
  });

  function importJsonFileObject(file) {
    const reader = new FileReader();
    reader.onload = function (ev) {
      try {
        const parsed = JSON.parse(ev.target.result);
        if (parsed && Array.isArray(parsed.boards)) {
          appState = normalizeAndCleanState(parsed);
          appState.isInitialTemplate = false;
          showToast('Оптимізую мініатюри та завантажую у хмару...', 'info');
          migrateAndOptimizeState(appState, true).then(function () {
            saveState();
            renderApp();
            showToast('Вашу базу відновлено та збережено у швидкому форматі!', 'emerald');
          });
        } else {
          showToast('Невірний формат файлу JSON', 'rose');
        }
      } catch (err) {
        showToast('Помилка читання файлу JSON', 'rose');
      }
    };
    reader.readAsText(file);
  }

  /* ========================================================================
     5. РЕНДЕРИНГ ІНТЕРФЕЙСУ ТА МИТТЄВЕ ПЕРЕМИКАННЯ РЯДКА УРОКУ
     ======================================================================== */
  function ensureActiveLesson() {
    const board = getBoardById(appState.activeBoardId);
    if (!board || !Array.isArray(board.lessons) || board.lessons.length === 0) {
      appState.activeLessonId = null;
      return null;
    }
    const exists = board.lessons.some(function (l) { return l.id === appState.activeLessonId; });
    if (!exists) {
      appState.activeLessonId = board.lessons[board.lessons.length - 1].id;
    }
    return appState.activeLessonId;
  }

  function updateActiveLessonHighlightInDOM() {
    const container = document.getElementById('lessonsContainer');
    if (!container) return;
    const rows = container.querySelectorAll('section[data-lesson-id]');
    rows.forEach(function (sec) {
      const lId = sec.dataset.lessonId;
      const isAct = lId === appState.activeLessonId;
      if (isAct) {
        sec.classList.add('lesson-row-active');
        sec.classList.remove('border-gray-800/90');
      } else {
        sec.classList.remove('lesson-row-active');
        sec.classList.add('border-gray-800/90');
      }

      const numBtn = sec.querySelector('[data-role="lesson-num-btn"]');
      if (numBtn) {
        numBtn.className = 'font-bold text-xs px-2 py-0.5 rounded truncate cursor-pointer transition ' +
          (isAct ? 'bg-indigo-600 text-white' : 'bg-indigo-500/15 text-indigo-300 hover:bg-indigo-600 hover:text-white');
      }

      const statusSlot = sec.querySelector('[data-role="active-status-slot"]');
      if (statusSlot) {
        statusSlot.innerHTML = isAct
          ? '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-[10px] font-semibold">🎯 Активний для Ctrl+V</span>'
          : '<button type="button" data-action="set-active-lesson" data-lesson-id="' + lId + '" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gray-800/80 hover:bg-indigo-600/30 border border-gray-700 text-gray-400 hover:text-indigo-200 text-[10px] font-medium cursor-pointer">Зробити активним</button>';
      }
    });
  }

  function renderApp() {
    if (appState.activeBoardId && !getBoardById(appState.activeBoardId)) {
      appState.activeBoardId = null;
    }

    ensureActiveLesson();
    applyThumbHeight(appState.thumbHeight || 96);
    renderNavigationAndTabs();
    renderFilterButtons();
    renderSortOrderButton();
    renderSubboardsCardsArea();
    suppressLessonRenderNotify = true;
    try {
      renderLessonsList();
    } finally {
      suppressLessonRenderNotify = false;
    }
    updateFooterStatus();
    notifyRendered('app');
  }

  function applyThumbHeight(px) {
    const val = Math.max(60, Math.min(240, parseInt(px, 10) || 96));
    const nextThumbStr = (window.VLBAddons && typeof window.VLBAddons.getEffectiveThumbHeight === 'function')
      ? (window.VLBAddons.getEffectiveThumbHeight(val) + 'px')
      : (val + 'px');
    if (nextThumbStr !== lastAppliedCoreThumbH) {
      lastAppliedCoreThumbH = nextThumbStr;
      document.documentElement.style.setProperty('--thumb-h', nextThumbStr);
    }
    const slider = document.getElementById('thumbSizeSlider');
    const label = document.getElementById('thumbSizeValue');
    if (slider) {
      slider.max = '240';
      slider.value = String(val);
    }
    if (label) label.textContent = val + 'px';
  }

  function renderNavigationAndTabs() {
    const currentBoard = getBoardById(appState.activeBoardId);
    const backBtn = document.getElementById('backParentBtn');
    const crumbBar = document.getElementById('breadcrumbBar');
    const tabsBar = document.getElementById('boardTabsBar');
    const manageBtns = document.getElementById('boardManageBtns');
    const addBoardBtn = document.getElementById('addBoardBtn');
    const headerAddLessonBtn = document.getElementById('headerAddLessonBtn');
    const footerAddLessonBtn = document.getElementById('footerAddLessonBtn');

    if (currentBoard) {
      backBtn.classList.remove('hidden');
      backBtn.classList.add('inline-flex');
    } else {
      backBtn.classList.add('hidden');
      backBtn.classList.remove('inline-flex');
    }

    crumbBar.innerHTML = '';
    if (currentBoard) {
      const chain = getBoardBreadcrumbPath(currentBoard.id);
      chain.forEach(function (b, idx) {
        const isLast = idx === chain.length - 1;
        const sep = document.createElement('span');
        sep.className = 'text-gray-600 font-bold px-0.5';
        sep.textContent = '›';
        crumbBar.appendChild(sep);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.action = 'select-board';
        btn.dataset.boardId = b.id;
        btn.className = isLast
          ? 'px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-extrabold text-xs shadow cursor-pointer'
          : 'px-2 py-1 rounded-lg bg-gray-900 hover:bg-gray-800 text-gray-300 hover:text-white font-semibold text-xs border border-gray-800 cursor-pointer';
        btn.textContent = b.name;
        crumbBar.appendChild(btn);
      });
    }

    tabsBar.innerHTML = '';
    const childBoards = getChildBoards(currentBoard ? currentBoard.id : null);
    childBoards.forEach(function (ch) {
      const stats = getBoardStats(ch.id);
      const badgeCount = stats.subboardsCount > 0 ? (stats.subboardsCount + ' п.') : (stats.lessonsCount + ' ур.');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.action = 'select-board';
      btn.dataset.boardId = ch.id;
      btn.className = 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-900 hover:bg-indigo-600 text-gray-200 hover:text-white border border-gray-700 hover:border-indigo-400 transition flex items-center gap-1.5 cursor-pointer shadow-sm';
      btn.innerHTML = '<span>📂 ' + escapeHtml(ch.name) + '</span>' +
        '<span class="text-[10px] px-1.5 py-0.2 rounded-full bg-gray-800 text-indigo-300">' + badgeCount + '</span>';
      tabsBar.appendChild(btn);
    });

    if (currentBoard) {
      manageBtns.classList.remove('hidden');
      addBoardBtn.textContent = '+ Піддошка';
      headerAddLessonBtn.classList.remove('hidden');
      footerAddLessonBtn.classList.remove('hidden');
    } else {
      manageBtns.classList.add('hidden');
      addBoardBtn.textContent = '+ Головний розділ';
      headerAddLessonBtn.classList.add('hidden');
      footerAddLessonBtn.classList.add('hidden');
    }
  }

  function renderSubboardsCardsArea() {
    const box = document.getElementById('subboardsSection');
    if (!box) return;

    const currentBoard = getBoardById(appState.activeBoardId);
    const childBoards = getChildBoards(currentBoard ? currentBoard.id : null);

    if (!currentBoard || childBoards.length > 0) {
      box.classList.remove('hidden');
      const headingText = currentBoard
        ? ('📂 Піддошки у розділі «' + escapeHtml(currentBoard.name) + '» (можна міняти місцями стрілочками ◀ ▶ або перетягуванням):')
        : '🗂️ Головні розділи (можна міняти місцями стрілочками ◀ ▶ або перетягуванням):';

      box.innerHTML =
        '<div class="mb-2.5 flex items-center justify-between flex-wrap gap-2">' +
          '<h2 class="text-xs font-bold uppercase tracking-wider text-indigo-300">' + headingText + '</h2>' +
        '</div>' +
        '<div id="subboardsGrid" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5"></div>';

      const grid = document.getElementById('subboardsGrid');

      childBoards.forEach(function (ch) {
        const st = getBoardStats(ch.id);
        const subInfo = [];
        if (st.subboardsCount > 0) subInfo.push(st.subboardsCount + ' піддошок');
        if (st.lessonsCount > 0) subInfo.push(st.lessonsCount + ' уроків');
        if (st.cardsCount > 0) subInfo.push(st.cardsCount + ' завдань');
        const subtitle = subInfo.length > 0 ? subInfo.join(' • ') : 'Порожня дошка';

        const cardDiv = document.createElement('div');
        cardDiv.draggable = true;
        cardDiv.dataset.action = 'select-board';
        cardDiv.dataset.boardId = ch.id;
        cardDiv.className = 'group relative bg-gradient-to-br from-[#131c31] to-[#0f1523] hover:from-indigo-950/80 hover:to-[#151f38] border-2 border-indigo-500/40 hover:border-indigo-400 rounded-2xl p-5 cursor-pointer transition-all shadow-lg hover:shadow-indigo-500/20 hover:-translate-y-0.5 flex items-center justify-between gap-4 select-none';

        cardDiv.addEventListener('dragstart', function (e) {
          draggedBoardId = ch.id;
          e.dataTransfer.effectAllowed = 'move';
          setTimeout(function () { cardDiv.classList.add('opacity-40'); }, 0);
        });
        cardDiv.addEventListener('dragend', function () {
          cardDiv.classList.remove('opacity-40');
          draggedBoardId = null;
          document.querySelectorAll('.drag-target-board').forEach(function (el) { el.classList.remove('drag-target-board'); });
        });
        cardDiv.addEventListener('dragover', function (e) {
          if (draggedBoardId && draggedBoardId !== ch.id) {
            e.preventDefault();
            e.stopPropagation();
            cardDiv.classList.add('drag-target-board');
          }
        });
        cardDiv.addEventListener('dragleave', function () {
          cardDiv.classList.remove('drag-target-board');
        });
        cardDiv.addEventListener('drop', function (e) {
          e.preventDefault();
          e.stopPropagation();
          cardDiv.classList.remove('drag-target-board');
          if (draggedBoardId && draggedBoardId !== ch.id) {
            reorderSiblingBoard(draggedBoardId, ch.id);
            draggedBoardId = null;
          }
        });

        cardDiv.innerHTML =
          '<div class="flex items-center gap-3.5 min-w-0">' +
            '<div class="w-12 h-12 rounded-2xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-2xl shrink-0 group-hover:scale-110 transition-transform">📁</div>' +
            '<div class="min-w-0">' +
              '<div class="font-extrabold text-base sm:text-lg text-white group-hover:text-indigo-200 truncate">' + escapeHtml(ch.name) + '</div>' +
              '<div class="text-xs text-gray-400 mt-0.5">' + subtitle + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="text-indigo-400 group-hover:translate-x-1 transition-transform text-lg font-bold">➔</div>' +
          '<div class="absolute top-2 right-2 flex items-center gap-1 bg-gray-950/95 border border-gray-700 rounded-xl p-1 opacity-0 group-hover:opacity-100 transition-opacity z-20">' +
            '<button type="button" data-action="board-card-left" data-board-id="' + ch.id + '" title="Перемістити лівіше / вище" class="w-6 h-6 rounded hover:bg-gray-800 text-gray-300 hover:text-white text-xs font-bold cursor-pointer">◀</button>' +
            '<button type="button" data-action="board-card-right" data-board-id="' + ch.id + '" title="Перемістити правіше / нижче" class="w-6 h-6 rounded hover:bg-gray-800 text-gray-300 hover:text-white text-xs font-bold cursor-pointer">▶</button>' +
            '<button type="button" data-action="board-card-rename" data-board-id="' + ch.id + '" title="Перейменувати" class="w-6 h-6 rounded hover:bg-gray-800 text-gray-300 hover:text-indigo-300 text-xs cursor-pointer">✏️</button>' +
            '<button type="button" data-action="board-card-move" data-board-id="' + ch.id + '" title="Перемістити в іншу папку / змінити рівень" class="w-6 h-6 rounded hover:bg-gray-800 text-gray-300 hover:text-amber-300 text-xs cursor-pointer">📂</button>' +
            '<button type="button" data-action="board-card-delete" data-board-id="' + ch.id + '" title="Видалити" class="w-6 h-6 rounded hover:bg-gray-800 text-gray-300 hover:text-rose-400 text-xs cursor-pointer">🗑️</button>' +
          '</div>';

        grid.appendChild(cardDiv);
      });

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.dataset.action = 'open-new-subboard';
      addBtn.className = 'border-2 border-dashed border-gray-700 hover:border-indigo-500 bg-gray-900/40 hover:bg-indigo-950/30 rounded-2xl p-5 flex items-center justify-center gap-3 text-gray-400 hover:text-indigo-200 transition cursor-pointer min-h-[88px]';
      addBtn.innerHTML = '<span class="text-2xl font-bold">+</span>' +
        '<span class="text-xs sm:text-sm font-semibold">' + (currentBoard ? ('Додати піддошку в «' + escapeHtml(currentBoard.name) + '»') : 'Створити новий розділ') + '</span>';
      grid.appendChild(addBtn);
    } else {
      box.classList.add('hidden');
      box.innerHTML = '';
    }
  }

  function renderFilterButtons() {
    ['all', 'web', 'local', 'pdf', 'gallery'].forEach(function (f) {
      const btn = document.getElementById('fltBtn_' + f);
      if (!btn) return;
      if (activeFilter === f) {
        btn.classList.add('ring-2', 'ring-white');
      } else {
        btn.classList.remove('ring-2', 'ring-white');
      }
    });
  }

  function renderSortOrderButton() {
    const txt = document.getElementById('sortOrderBtnText');
    if (!txt) return;
    txt.textContent = appState.sortNewestFirst ? '⬆️ Нові зверху' : '⬇️ Нові знизу';
  }

  function buildCardDomElement(lesson, card) {
    const cType = classifyCard(card);
    const galCount = getCardGalleryCount(card);
    const fInfo = getFrameInfo(cType, galCount);
    const cardEl = document.createElement('div');
    cardEl.className = 'card-thumb-box relative rounded-xl bg-gray-950 overflow-hidden cursor-pointer select-none group/card flex items-center justify-center ' + fInfo.frameClass;
    cardEl.draggable = true;
    cardEl.dataset.action = 'card-click';
    cardEl.dataset.lessonId = lesson.id;
    cardEl.dataset.cardId = card.id;

    const tipLines = [];
    if (card.title) tipLines.push(card.title);
    if (galCount > 1) tipLines.push('Набір картинок: ' + galCount + ' шт. (клік відкриє окреме вікно для 2-го монітора)');
    if (card.url) tipLines.push('Шлях: ' + card.url);
    cardEl.title = tipLines.join('\n') || 'Клік — відкрити / скопіювати';

    cardEl.addEventListener('dragstart', function (e) {
      const curLessonId = cardEl.dataset.lessonId || lesson.id;
      const curCardId = cardEl.dataset.cardId || card.id;
      draggedCard = { lessonId: curLessonId, cardId: curCardId };
      if (window.VLBAddons && typeof window.VLBAddons.closeCardMenu === 'function') {
        window.VLBAddons.closeCardMenu();
      }
      document.body.classList.add('vlb-dragging-card');
      try {
        e.dataTransfer.effectAllowed = 'copyMove';
        e.dataTransfer.setData('text/plain', 'vlb_card:' + curLessonId + '|' + curCardId);
      } catch (err) {}
      requestAnimationFrame(function () { cardEl.classList.add('opacity-40'); });
    });
    cardEl.addEventListener('dragend', function () {
      cardEl.classList.remove('opacity-40');
      document.body.classList.remove('vlb-dragging-card');
      draggedCard = null;
      clearCardDragIndicators();
    });
    cardEl.addEventListener('dragover', function (e) {
      const curCardId = cardEl.dataset.cardId || card.id;
      if (!draggedCard || draggedCard.cardId === curCardId) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = cardEl.getBoundingClientRect();
      const side = (e.clientX < rect.left + rect.width * 0.5) ? 'before' : 'after';
      if (activeDragOverCardEl && activeDragOverCardEl !== cardEl) {
        activeDragOverCardEl.classList.remove('drag-insert-before', 'drag-insert-after');
      }
      activeDragOverCardEl = cardEl;
      activeDragOverSide = side;
      cardEl.classList.toggle('drag-insert-before', side === 'before');
      cardEl.classList.toggle('drag-insert-after', side === 'after');
      const parentRow = cardEl.closest('section[data-lesson-id]');
      if (parentRow) parentRow.classList.add('drag-target-row');
    });
    cardEl.addEventListener('dragleave', function (e) {
      if (e.relatedTarget && cardEl.contains(e.relatedTarget)) return;
      cardEl.classList.remove('drag-insert-before', 'drag-insert-after');
      if (activeDragOverCardEl === cardEl) activeDragOverCardEl = null;
    });
    cardEl.addEventListener('drop', function (e) {
      e.preventDefault();
      e.stopPropagation();
      const curLessonId = cardEl.dataset.lessonId || lesson.id;
      const curCardId = cardEl.dataset.cardId || card.id;
      const rect = cardEl.getBoundingClientRect();
      const insertAfter = e.clientX >= (rect.left + rect.width * 0.5);
      const dragInfo = draggedCard;
      document.body.classList.remove('vlb-dragging-card');
      draggedCard = null;
      clearCardDragIndicators();
      if (dragInfo && dragInfo.cardId !== curCardId) {
        const isCopy = e.ctrlKey || e.altKey || e.metaKey;
        moveOrCopyCardBetweenLessons(dragInfo.lessonId, dragInfo.cardId, curLessonId, curCardId, isCopy, insertAfter);
      }
    });

    cardEl.innerHTML =
      '<img src="' + (card.image || '') + '" alt="Мініатюра" loading="lazy" decoding="async" class="h-full w-auto max-w-full object-contain pointer-events-none select-none mx-auto">' +
      '<span class="absolute bottom-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-bold ' + fInfo.badgeClass + ' shadow pointer-events-none">' +
        fInfo.badgeText +
      '</span>' +
      '<div class="copy-flash-overlay hidden absolute inset-0 bg-emerald-600/90 flex flex-col items-center justify-center text-white z-30 pointer-events-none px-2 text-center">' +
        '<span class="text-lg">✓</span>' +
        '<span class="text-[11px] font-bold">Скопійовано!</span>' +
      '</div>' +
      '<button type="button" data-addon-action="open-card-menu" data-menu-source="lesson" data-lesson-id="' + lesson.id + '" data-card-id="' + card.id + '" title="Дії з карткою" class="vlb-card-menu-btn">⋮</button>';

    return cardEl;
  }

  function renderLessonsList() {
    const container = document.getElementById('lessonsContainer');
    if (!container) return;
    container.innerHTML = '';

    const currentBoard = getBoardById(appState.activeBoardId);
    const q = searchQuery.trim().toLowerCase();

    if (!currentBoard && !q) {
      return;
    }

    if (currentBoard && (!currentBoard.lessons || currentBoard.lessons.length === 0) && !q) {
      const hasSubboards = getChildBoards(currentBoard.id).length > 0;
      if (hasSubboards) return;

      container.innerHTML = '<div class="text-center py-12 bg-[#111827] border border-dashed border-gray-800 rounded-2xl p-8 max-w-lg mx-auto my-4">' +
        '<div class="text-3xl mb-2">🗂️</div>' +
        '<h3 class="font-bold text-base text-white">У дошці «' + escapeHtml(currentBoard.name) + '» ще немає уроків</h3>' +
        '<p class="text-xs text-gray-400 mt-1 mb-4">Ви можете створити тут піддошки (кнопка «+ Піддошка» зверху) або додати рядки уроків і вставляти скріншоти клавішами Ctrl + V</p>' +
        '<div class="flex items-center justify-center gap-2 flex-wrap">' +
          '<button type="button" data-action="open-new-subboard" class="px-4 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-indigo-300 text-xs font-semibold cursor-pointer">+ Створити піддошку</button>' +
          '<button type="button" data-action="add-lesson-row" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer">+ Додати перший урок</button>' +
        '</div>' +
        '</div>';
      return;
    }

    let rows = [];
    if (currentBoard) {
      rows = currentBoard.lessons.slice();
      if (appState.sortNewestFirst) rows.reverse();
    } else if (q) {
      appState.boards.forEach(function (b) {
        (b.lessons || []).forEach(function (l) {
          rows.push(Object.assign({}, l, { _boardName: getBoardFullTitle(b.id), _boardId: b.id }));
        });
      });
    }

    if (q || activeFilter !== 'all') {
      rows = rows.filter(function (lesson) {
        const lessonHeaderMatch = q ? ((lesson.number + ' ' + (lesson.title || '') + ' ' + (lesson.date || '')).toLowerCase().indexOf(q) !== -1) : false;
        const hasMatchingCard = (lesson.cards || []).some(function (card) {
          const cType = classifyCard(card);
          const filterOk = activeFilter === 'all' || cType === activeFilter;
          const queryOk = !q || ((card.title || '').toLowerCase().indexOf(q) !== -1) || ((card.url || '').toLowerCase().indexOf(q) !== -1);
          return filterOk && queryOk;
        });
        return (lessonHeaderMatch && activeFilter === 'all') || hasMatchingCard;
      });
    }

    if (rows.length === 0) {
      container.innerHTML = '<div class="text-center py-12 text-gray-400 text-sm">За обраним фільтром або пошуком нічого не знайдено.</div>';
      if (!suppressLessonRenderNotify) notifyRendered('lessons-empty');
      return;
    }

    // Режим «Останні 12 уроків» для миттєвого відкриття великих дощок
    let visibleRows = rows;
    let paginationBarEl = null;
    let paginationAtTop = !appState.sortNewestFirst;

    if (currentBoard && !q && activeFilter === 'all' && rows.length > DEFAULT_VISIBLE_LESSONS) {
      const limit = boardVisibleLimits[currentBoard.id] || DEFAULT_VISIBLE_LESSONS;
      const hiddenCount = Math.max(0, rows.length - limit);

      if (hiddenCount > 0) {
        visibleRows = appState.sortNewestFirst
          ? rows.slice(0, limit)
          : rows.slice(rows.length - limit);

        const stepMore = Math.min(20, hiddenCount);
        paginationBarEl = document.createElement('div');
        paginationBarEl.className = 'bg-[#0f1626] border border-indigo-500/35 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs';
        paginationBarEl.innerHTML =
          '<div class="text-gray-300 flex items-center gap-2">' +
            '<span class="text-indigo-400">⚡</span>' +
            '<span>Показано <b>останні ' + visibleRows.length + '</b> з <b>' + rows.length + '</b> уроків (приховано попередніх: ' + hiddenCount + ')</span>' +
          '</div>' +
          '<div class="flex items-center gap-1.5 flex-wrap">' +
            '<button type="button" data-action="lessons-show-more" class="px-3 py-1.5 rounded-lg bg-indigo-600/25 hover:bg-indigo-600 border border-indigo-500/50 text-indigo-200 hover:text-white font-semibold cursor-pointer transition">📂 Показати ще ' + stepMore + '</button>' +
            '<button type="button" data-action="lessons-show-all" class="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-200 hover:text-white font-semibold cursor-pointer transition">📋 Показати всі (' + rows.length + ')</button>' +
          '</div>';
      } else if (limit > DEFAULT_VISIBLE_LESSONS) {
        paginationBarEl = document.createElement('div');
        paginationBarEl.className = 'bg-[#0f1626]/70 border border-gray-800 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs';
        paginationBarEl.innerHTML =
          '<span class="text-gray-400">Показано всі уроки (' + rows.length + ' шт.)</span>' +
          '<button type="button" data-action="lessons-collapse-recent" class="px-3 py-1 rounded-lg bg-gray-800 hover:bg-indigo-600 text-gray-300 hover:text-white font-semibold cursor-pointer transition">🔼 Згорнути до останніх ' + DEFAULT_VISIBLE_LESSONS + '</button>';
      }
    }

    const fragment = document.createDocumentFragment();
    if (paginationBarEl && paginationAtTop) {
      fragment.appendChild(paginationBarEl);
    }

    visibleRows.forEach(function (lesson) {
      const isActiveRow = lesson.id === appState.activeLessonId;

      const section = document.createElement('section');
      section.dataset.action = 'activate-lesson-row';
      section.dataset.lessonId = lesson.id;
      section.className = 'group/row bg-[#111827] hover:bg-[#141d2f] border rounded-xl p-2 sm:p-2.5 transition-colors flex flex-col sm:flex-row items-start sm:items-stretch gap-2.5 sm:gap-3.5 shadow-sm cursor-pointer ' +
        (isActiveRow ? 'lesson-row-active' : 'border-gray-800/90');

      section.addEventListener('dragover', function (e) {
        e.preventDefault();
        section.classList.add('drag-target-row');
        if (activeDragOverCardEl && !e.target.closest('.card-thumb-box')) {
          activeDragOverCardEl.classList.remove('drag-insert-before', 'drag-insert-after');
          activeDragOverCardEl = null;
        }
      });
      section.addEventListener('dragleave', function (e) {
        if (e.relatedTarget && section.contains(e.relatedTarget)) return;
        section.classList.remove('drag-target-row');
      });
      section.addEventListener('drop', function (e) {
        handleDropOnLessonRow(e, lesson.id, section);
      });

      const leftCol = document.createElement('div');
      leftCol.className = 'w-full sm:w-48 shrink-0 flex flex-col justify-between border-b sm:border-b-0 sm:border-r border-gray-800/80 pb-2 sm:pb-0 sm:pr-3 gap-1.5';

      leftCol.innerHTML =
        '<div class="space-y-1">' +
          (lesson._boardName ? '<div class="text-[10px] text-indigo-400 font-bold truncate">' + escapeHtml(lesson._boardName) + '</div>' : '') +
          '<div class="flex items-center justify-between gap-1">' +
            '<div class="flex items-center gap-1.5 min-w-0">' +
              '<button type="button" data-role="lesson-num-btn" data-action="edit-lesson-title" data-lesson-id="' + lesson.id + '" title="Змінити номер або тему уроку" class="font-bold text-xs px-2 py-0.5 rounded truncate cursor-pointer transition ' +
                (isActiveRow ? 'bg-indigo-600 text-white' : 'bg-indigo-500/15 text-indigo-300 hover:bg-indigo-600 hover:text-white') + '">' +
                escapeHtml(lesson.number) +
              '</button>' +
              (lesson.date ? '<span class="text-[10px] text-gray-500 truncate">' + escapeHtml(lesson.date) + '</span>' : '') +
            '</div>' +
            '<div class="flex items-center gap-0.5">' +
              '<button type="button" data-action="move-lesson-up" data-lesson-id="' + lesson.id + '" title="Перемістити урок вище" class="px-1 py-0.5 text-xs text-gray-400 hover:text-white rounded hover:bg-gray-800 cursor-pointer">↑</button>' +
              '<button type="button" data-action="move-lesson-down" data-lesson-id="' + lesson.id + '" title="Перемістити урок нижче" class="px-1 py-0.5 text-xs text-gray-400 hover:text-white rounded hover:bg-gray-800 cursor-pointer">↓</button>' +
              '<button type="button" data-action="edit-lesson-title" data-lesson-id="' + lesson.id + '" title="Перейменувати урок" class="px-1 py-0.5 text-xs text-gray-400 hover:text-indigo-300 rounded hover:bg-gray-800 cursor-pointer">✏️</button>' +
              '<button type="button" data-action="delete-lesson-row" data-lesson-id="' + lesson.id + '" title="Видалити рядок уроку" class="px-1 py-0.5 text-xs text-gray-400 hover:text-rose-400 rounded hover:bg-gray-800 cursor-pointer">🗑️</button>' +
            '</div>' +
          '</div>' +
          '<div data-action="edit-lesson-title" data-lesson-id="' + lesson.id + '" class="text-xs text-gray-300 hover:text-white font-medium line-clamp-2 cursor-pointer leading-snug">' +
            (lesson.title ? escapeHtml(lesson.title) : '<span class="text-gray-600 italic text-[11px]">+ Підписати дату/тему...</span>') +
          '</div>' +
        '</div>' +
        '<div class="pt-1" data-role="active-status-slot">' +
          (isActiveRow
            ? '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-[10px] font-semibold">🎯 Активний для Ctrl+V</span>'
            : '<button type="button" data-action="set-active-lesson" data-lesson-id="' + lesson.id + '" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gray-800/80 hover:bg-indigo-600/30 border border-gray-700 text-gray-400 hover:text-indigo-200 text-[10px] font-medium cursor-pointer">Зробити активним</button>'
          ) +
        '</div>';

      const strip = document.createElement('div');
      strip.dataset.role = 'cards-strip';
      strip.className = 'flex-1 flex items-center flex-wrap gap-2.5 min-w-0';

      (lesson.cards || []).forEach(function (card) {
        const cType = classifyCard(card);
        if (activeFilter !== 'all' && cType !== activeFilter) return;
        strip.appendChild(buildCardDomElement(lesson, card));
      });

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.dataset.role = 'add-card-btn';
      addBtn.dataset.action = 'open-add-card';
      addBtn.dataset.lessonId = lesson.id;
      addBtn.title = 'Додати нову картинку, набір картинок 1,2,3 або посилання';
      addBtn.className = 'card-add-btn rounded-xl border border-dashed border-gray-700 hover:border-indigo-500 bg-gray-900/40 hover:bg-indigo-950/30 text-gray-400 hover:text-indigo-300 flex flex-col items-center justify-center gap-1 transition shrink-0 cursor-pointer';
      addBtn.innerHTML = '<span class="text-base font-bold">+</span><span class="text-[10px] font-medium">Додати</span>';
      strip.appendChild(addBtn);

      section.appendChild(leftCol);
      section.appendChild(strip);
      fragment.appendChild(section);
    });

    if (paginationBarEl && !paginationAtTop) {
      fragment.appendChild(paginationBarEl);
    }

    container.appendChild(fragment);
    if (!suppressLessonRenderNotify) notifyRendered('lessons');
  }

  function updateFooterStatus(timeStr) {
    const statusEl = document.getElementById('footerSaveStatus');
    if (!statusEl) return;
    const currentBoard = getBoardById(appState.activeBoardId);
    const label = currentBoard ? ('Дошка «' + getBoardFullTitle(currentBoard.id) + '»') : 'Головний екран (Усі розділи)';
    const timeNote = timeStr ? ' • Збережено у хмару о ' + timeStr : ' • Автоматична хмара Firebase активна';
    statusEl.textContent = label + timeNote;
  }

  /* ========================================================================
     6. ПОШУК КАРТКИ, КЛІК ПО КАРТЦІ ТА LIGHTBOX
     ======================================================================== */
  function findLessonAndCard(lessonId, cardId) {
    if (!lessonId || !appState || !Array.isArray(appState.boards)) {
      return { board: null, lesson: null, card: null };
    }
    const activeB = appState.activeBoardId ? getBoardById(appState.activeBoardId) : null;
    if (activeB && Array.isArray(activeB.lessons)) {
      for (let j = 0; j < activeB.lessons.length; j++) {
        const l = activeB.lessons[j];
        if (l && l.id === lessonId) {
          const c = cardId ? (l.cards || []).find(function (y) { return y.id === cardId; }) : null;
          return { board: activeB, lesson: l, card: c };
        }
      }
    }
    for (let i = 0; i < appState.boards.length; i++) {
      const b = appState.boards[i];
      if (b === activeB) continue;
      const lessons = b.lessons;
      if (!Array.isArray(lessons)) continue;
      for (let j = 0; j < lessons.length; j++) {
        const l = lessons[j];
        if (l && l.id === lessonId) {
          const c = cardId ? (l.cards || []).find(function (y) { return y.id === cardId; }) : null;
          return { board: b, lesson: l, card: c };
        }
      }
    }
    return { board: null, lesson: null, card: null };
  }

  function copyToClipboard(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () {});
    }
  }

  function handleCardPrimaryAction(lessonId, cardId, cardDomEl) {
    const found = findLessonAndCard(lessonId, cardId);
    const card = found.card;
    if (!card) return;

    const galCount = getCardGalleryCount(card);
    const cleanUrl = cleanPathQuotes(card.url);

    if (galCount > 1 || (!cleanUrl && galCount > 0)) {
      openSecondMonitorViewer(lessonId, cardId);
      return;
    }

    copyToClipboard(cleanUrl);

    if (cardDomEl) {
      const flash = cardDomEl.querySelector('.copy-flash-overlay');
      if (flash) {
        flash.classList.remove('hidden');
        setTimeout(function () { flash.classList.add('hidden'); }, 850);
      }
    }
    showToast('Скопійовано: ' + cleanUrl, 'emerald');
  }

  function openLightbox(lessonId, cardId) {
    const found = findLessonAndCard(lessonId, cardId);
    if (!found.card) return;
    const card = found.card;
    const lesson = found.lesson;
    const galCount = getCardGalleryCount(card);

    lightboxContext = {
      lessonId: lessonId,
      cardId: cardId,
      zoom: 1,
      slideIndex: 0,
      images: [card.image]
    };
    const cType = classifyCard(card);
    const fInfo = getFrameInfo(cType, galCount);

    const badge = document.getElementById('lbTypeBadge');
    badge.textContent = fInfo.badgeText;
    badge.className = 'px-2.5 py-1 rounded-lg text-xs font-bold shrink-0 ' + fInfo.badgeClass;

    document.getElementById('lbTitleText').textContent = card.title || (lesson.number + (lesson.title ? ' — ' + lesson.title : ''));
    document.getElementById('lbUrlText').textContent = card.url || ('Набір картинок (' + galCount + ' шт.)');

    renderLightboxSlide();
    document.getElementById('lightboxModal').classList.remove('hidden');

    ensureCardFullGallery(card).then(function (fullImgs) {
      if (lightboxContext.cardId === cardId && Array.isArray(fullImgs) && fullImgs.length > 0) {
        lightboxContext.images = fullImgs;
        renderLightboxSlide();
      }
    });
  }

  function renderLightboxSlide() {
    const gal = (lightboxContext.images && lightboxContext.images.length > 0) ? lightboxContext.images : [''];
    const total = gal.length;
    const idx = ((lightboxContext.slideIndex % total) + total) % total;
    lightboxContext.slideIndex = idx;

    const img = document.getElementById('lbMainImage');
    img.src = gal[idx] || '';

    const prevBtn = document.getElementById('lbPrevBtn');
    const nextBtn = document.getElementById('lbNextBtn');
    const counter = document.getElementById('lbSlideCounter');
    if (total > 1) {
      prevBtn.classList.remove('hidden');
      nextBtn.classList.remove('hidden');
      counter.classList.remove('hidden');
      counter.textContent = (idx + 1) + ' / ' + total;
    } else {
      prevBtn.classList.add('hidden');
      nextBtn.classList.add('hidden');
      counter.classList.add('hidden');
    }
    applyLightboxZoom();
  }

  function applyLightboxZoom() {
    const img = document.getElementById('lbMainImage');
    const lbl = document.getElementById('lbZoomPercent');
    if (img) img.style.transform = 'scale(' + lightboxContext.zoom + ')';
    if (lbl) lbl.textContent = Math.round(lightboxContext.zoom * 100) + '%';
  }

  /* ========================================================================
     7. МОДАЛКА ДОДАВАННЯ / РЕДАГУВАННЯ КАРТОК
     ======================================================================== */
  function openCardModal(lessonId, cardId) {
    const found = findLessonAndCard(lessonId, cardId);
    const board = found.board || getBoardById(appState.activeBoardId);
    if (!board) {
      showToast('Спочатку відкрийте потрібну дошку учня чи теми!', 'rose');
      return;
    }
    if (!board.lessons || board.lessons.length === 0) {
      createNewLessonRow();
    }

    const lesson = found.lesson || board.lessons.find(function (l) { return l.id === appState.activeLessonId; }) || board.lessons[0];
    if (!lesson) return;

    appState.activeBoardId = board.id;
    appState.activeLessonId = lesson.id;
    updateActiveLessonHighlightInDOM();
    editingContext = {
      lessonId: lesson.id,
      cardId: cardId || null,
      galleryImages: [],
      sharedMediaId: null,
      sharedThumb: null,
      sharedGalleryCount: 0,
      imagesModifiedByUser: false,
      autoPulledFromInfo: null,
      userClearedAutoPullForKey: '',
      autoFilledTitle: false
    };

    const syncChk = document.getElementById('modalSyncImageAllChk');
    if (syncChk) syncChk.checked = false;

    const sel = document.getElementById('modalLessonSelect');
    sel.innerHTML = board.lessons.map(function (l) {
      const selected = l.id === lesson.id ? ' selected' : '';
      return '<option value="' + l.id + '"' + selected + '>' + escapeHtml(l.number + (l.title ? ' — ' + l.title : '')) + '</option>';
    }).join('');

    const headerTitle = document.getElementById('cardModalHeaderTitle');
    const urlInp = document.getElementById('modalCardUrlInput');
    const titleInp = document.getElementById('modalCardTitleInput');
    const typeSel = document.getElementById('modalCardTypeSelect');
    const copyBtn = document.getElementById('modalSaveAsCopyBtn');

    if (cardId && found.card) {
      const card = found.card;
      headerTitle.textContent = '✏️ Редагувати завдання (' + lesson.number + ')';
      urlInp.value = card.url || '';
      titleInp.value = card.title || '';
      typeSel.value = card.badge || 'auto';
      editingContext.galleryImages = card.image ? [card.image] : [];
      editingContext.sharedMediaId = getCardMediaKey(card);
      editingContext.sharedThumb = card.image || null;
      editingContext.sharedGalleryCount = getCardGalleryCount(card);
      copyBtn.classList.remove('hidden');

      ensureCardFullGallery(card).then(function (fullImgs) {
        if (editingContext.cardId === cardId && !editingContext.imagesModifiedByUser && Array.isArray(fullImgs) && fullImgs.length > 0) {
          editingContext.galleryImages = fullImgs.slice();
          editingContext.sharedGalleryCount = fullImgs.length;
          renderModalGalleryStrip();
          updateModalUrlTypeIndicator();
        }
      });
    } else {
      headerTitle.textContent = '➕ Додати матеріал в урок (' + board.name + ')';
      urlInp.value = '';
      titleInp.value = '';
      typeSel.value = 'auto';
      editingContext.galleryImages = [];
      copyBtn.classList.add('hidden');
    }

    renderModalGalleryStrip();
    updateModalUrlTypeIndicator();
    updateModalSyncAllCheckboxUI();
    switchModalImageTab('upload');
    document.getElementById('cardModal').classList.remove('hidden');
    setTimeout(function () { urlInp.focus(); }, 50);
  }

  function renderModalGalleryStrip() {
    const box = document.getElementById('modalGalleryBox');
    const strip = document.getElementById('modalGalleryStrip');
    const countTxt = document.getElementById('modalGalleryCountText');
    const autoNotice = document.getElementById('modalAutoPullNotice');
    const autoText = document.getElementById('modalAutoPullText');
    const imgs = editingContext.galleryImages || [];

    if (imgs.length === 0) {
      box.classList.add('hidden');
      strip.innerHTML = '';
      if (autoNotice) autoNotice.classList.add('hidden');
      return;
    }

    box.classList.remove('hidden');
    const displayCount = (!editingContext.imagesModifiedByUser && editingContext.sharedGalleryCount > imgs.length)
      ? editingContext.sharedGalleryCount
      : imgs.length;
    countTxt.textContent = 'Завантажено картинок у це завдання: ' + displayCount + ' шт.';

    if (autoNotice && autoText) {
      if (editingContext.autoPulledFromInfo && !editingContext.imagesModifiedByUser) {
        autoText.textContent = '✨ Картинку автоматично підтягнуто з «' + editingContext.autoPulledFromInfo.boardName + ' • ' + editingContext.autoPulledFromInfo.lessonNumber + '» (спільне фото — не займає зайвої пам\'яті; вставте іншу або натисніть «Очистити», щоб замінити)';
        autoNotice.classList.remove('hidden');
      } else {
        autoNotice.classList.add('hidden');
      }
    }

    strip.innerHTML = imgs.map(function (src, idx) {
      return '<div class="relative shrink-0 bg-gray-900 border-2 ' + (idx === 0 ? 'border-indigo-500' : 'border-gray-700') + ' rounded-xl p-1.5 flex flex-col items-center gap-1">' +
        '<div class="relative">' +
          '<img src="' + src + '" class="h-20 w-28 object-contain rounded bg-gray-950">' +
          '<span class="absolute top-1 left-1 px-1.5 py-0.2 rounded bg-gray-950/90 text-[10px] font-bold text-indigo-300">#' + (idx + 1) + '</span>' +
        '</div>' +
        '<div class="flex items-center gap-1">' +
          '<button type="button" data-action="gallery-img-left" data-idx="' + idx + '" title="Перемістити лівіше" class="px-1.5 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-[10px] text-gray-300 cursor-pointer">◀</button>' +
          '<button type="button" data-action="gallery-img-del" data-idx="' + idx + '" title="Видалити цю картинку" class="px-1.5 py-0.5 rounded bg-rose-950 hover:bg-rose-700 text-[10px] text-rose-300 hover:text-white cursor-pointer">✕</button>' +
          '<button type="button" data-action="gallery-img-right" data-idx="' + idx + '" title="Перемістити правіше" class="px-1.5 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-[10px] text-gray-300 cursor-pointer">▶</button>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  function addImageToModalGallery(dataUrl) {
    if (!dataUrl) return;
    // Якщо перед цим картинка була лише автопідтягнута — замінюємо її новим скріншотом користувача
    if (editingContext.autoPulledFromInfo && !editingContext.imagesModifiedByUser) {
      editingContext.galleryImages = [dataUrl];
    } else {
      editingContext.galleryImages.push(dataUrl);
    }
    editingContext.imagesModifiedByUser = true;
    editingContext.autoPulledFromInfo = null;
    editingContext.sharedMediaId = null;
    editingContext.sharedThumb = null;
    editingContext.sharedGalleryCount = 0;
    renderModalGalleryStrip();
    updateModalUrlTypeIndicator();
    updateModalSyncAllCheckboxUI();
  }

  function updateModalSyncAllCheckboxUI() {
    const wrap = document.getElementById('modalSyncImageAllWrap');
    const label = document.getElementById('modalSyncImageAllLabel');
    const chk = document.getElementById('modalSyncImageAllChk');
    if (!wrap || !label || !chk) return;

    const urlVal = (document.getElementById('modalCardUrlInput').value || '').trim();
    const matches = findCardsBySameUrl(urlVal, editingContext.cardId);
    const hasImage = editingContext.galleryImages && editingContext.galleryImages.length > 0;
    const shouldShow = matches.length > 0 && hasImage && (editingContext.imagesModifiedByUser || Boolean(editingContext.cardId));

    if (!shouldShow) {
      wrap.classList.add('hidden');
      chk.checked = false;
      return;
    }

    label.textContent = 'Оновити цю картинку в усіх інших уроках із таким самим посиланням (знайдено: ' + matches.length + ')';
    wrap.classList.remove('hidden');
  }

  function tryAutoPullImageForModalUrl() {
    const urlInp = document.getElementById('modalCardUrlInput');
    const titleInp = document.getElementById('modalCardTitleInput');
    if (!urlInp) return;

    const rawUrl = (urlInp.value || '').trim();
    const urlKey = normalizeUrlForReuse(rawUrl);

    // Не чіпаємо, якщо користувач уже вручну додав/змінив картинку або редагує існуючу картку зі своїм фото
    const canAutoPull = !editingContext.imagesModifiedByUser &&
      (editingContext.galleryImages.length === 0 || editingContext.autoPulledFromInfo !== null);

    if (canAutoPull) {
      if (!urlKey) {
        if (editingContext.autoPulledFromInfo) {
          editingContext.galleryImages = [];
          editingContext.sharedMediaId = null;
          editingContext.sharedThumb = null;
          editingContext.sharedGalleryCount = 0;
          editingContext.autoPulledFromInfo = null;
          if (editingContext.autoFilledTitle && titleInp) {
            titleInp.value = '';
            editingContext.autoFilledTitle = false;
          }
          renderModalGalleryStrip();
          updateModalUrlTypeIndicator();
        }
      } else if (editingContext.userClearedAutoPullForKey !== urlKey) {
        const match = findBestMatchForAutoImage(rawUrl, editingContext.cardId);
        if (match && match.card) {
          const mKey = getCardMediaKey(match.card);
          const galCnt = getCardGalleryCount(match.card);
          editingContext.sharedMediaId = mKey;
          editingContext.sharedThumb = match.card.image;
          editingContext.sharedGalleryCount = galCnt;
          editingContext.autoPulledFromInfo = {
            boardName: getBoardFullTitle(match.board.id),
            lessonNumber: match.lesson.number,
            sourceCardId: match.card.id,
            mediaId: mKey
          };
          editingContext.galleryImages = (mediaCache[mKey] && mediaCache[mKey].length > 0)
            ? mediaCache[mKey].slice()
            : [match.card.image];

          if (titleInp && match.card.title && (!titleInp.value.trim() || editingContext.autoFilledTitle)) {
            titleInp.value = match.card.title;
            editingContext.autoFilledTitle = true;
          }

          renderModalGalleryStrip();
          updateModalUrlTypeIndicator();

          // Якщо повна галерея є в локальному IndexedDB (0 байт трафіку Firebase), підтягнемо її для прев'ю
          if ((!mediaCache[mKey] || mediaCache[mKey].length === 0) && galCnt > 1) {
            idbGet('media_' + mKey).then(function (localImgs) {
              if (Array.isArray(localImgs) && localImgs.length > 0 &&
                  !editingContext.imagesModifiedByUser &&
                  editingContext.sharedMediaId === mKey) {
                setMediaCache(mKey, localImgs);
                editingContext.galleryImages = localImgs.slice();
                editingContext.sharedGalleryCount = localImgs.length;
                renderModalGalleryStrip();
              }
            });
          }
        } else if (editingContext.autoPulledFromInfo) {
          editingContext.galleryImages = [];
          editingContext.sharedMediaId = null;
          editingContext.sharedThumb = null;
          editingContext.sharedGalleryCount = 0;
          editingContext.autoPulledFromInfo = null;
          if (editingContext.autoFilledTitle && titleInp) {
            titleInp.value = '';
            editingContext.autoFilledTitle = false;
          }
          renderModalGalleryStrip();
          updateModalUrlTypeIndicator();
        }
      }
    }

    updateModalSyncAllCheckboxUI();
  }

  function switchModalImageTab(tabName) {
    const map = {
      upload: { btn: 'tabBtnUpload', pane: 'paneImgUpload' },
      gen: { btn: 'tabBtnGen', pane: 'paneImgGen' },
      url: { btn: 'tabBtnUrl', pane: 'paneImgUrl' }
    };
    Object.keys(map).forEach(function (k) {
      const b = document.getElementById(map[k].btn);
      const p = document.getElementById(map[k].pane);
      if (k === tabName) {
        b.className = 'px-2.5 py-1 rounded-md bg-indigo-600 text-white font-medium cursor-pointer';
        p.classList.remove('hidden');
      } else {
        b.className = 'px-2.5 py-1 rounded-md text-gray-400 hover:text-white cursor-pointer';
        p.classList.add('hidden');
      }
    });
    if (tabName === 'gen') {
      drawGeneratedCover();
    }
  }

  function drawGeneratedCover() {
    const canvas = document.getElementById('genCoverCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const label = (document.getElementById('genCoverTitleInput').value || 'Завдання').trim();

    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, genCoverTheme.bg1);
    grad.addColorStop(1, genCoverTheme.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.font = '42px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(genCoverTheme.emoji, w / 2, h * 0.4);

    ctx.fillStyle = 'rgba(9,13,22,0.78)';
    ctx.fillRect(12, h - 48, w - 24, 36);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px Inter, sans-serif';
    ctx.fillText(label.slice(0, 22), w / 2, h - 30);

    const generatedUrl = canvas.toDataURL('image/webp', 0.88);
    editingContext.galleryImages = [generatedUrl];
    editingContext.imagesModifiedByUser = true;
    editingContext.autoPulledFromInfo = null;
    editingContext.sharedMediaId = null;
    editingContext.sharedThumb = null;
    editingContext.sharedGalleryCount = 0;
    renderModalGalleryStrip();
    updateModalSyncAllCheckboxUI();
  }

  function updateModalUrlTypeIndicator() {
    const effCount = (!editingContext.imagesModifiedByUser && editingContext.sharedGalleryCount > editingContext.galleryImages.length)
      ? editingContext.sharedGalleryCount
      : editingContext.galleryImages.length;
    const tempCard = {
      url: document.getElementById('modalCardUrlInput').value,
      badge: document.getElementById('modalCardTypeSelect').value,
      galleryCount: effCount
    };
    const cType = classifyCard(tempCard);
    const info = getFrameInfo(cType, effCount);
    const badge = document.getElementById('modalDetectedTypeBadge');
    if (badge) {
      badge.textContent = info.badgeText;
      badge.className = 'text-[11px] px-2.5 py-0.5 rounded font-bold ' + info.badgeClass;
    }
  }

  function saveCardFromModal(asCopy) {
    const board = getBoardById(appState.activeBoardId);
    if (!board) return;
    const selectedLessonId = document.getElementById('modalLessonSelect').value || editingContext.lessonId;
    const targetLesson = board.lessons.find(function (l) { return l.id === selectedLessonId; }) || board.lessons[0];
    if (!targetLesson) return;

    appState.activeLessonId = targetLesson.id;

    if (urlAutoPullTimer) {
      clearTimeout(urlAutoPullTimer);
      urlAutoPullTimer = null;
    }
    tryAutoPullImageForModalUrl();

    const url = document.getElementById('modalCardUrlInput').value.trim();
    const title = document.getElementById('modalCardTitleInput').value.trim();
    const badge = document.getElementById('modalCardTypeSelect').value;
    const syncAllChk = document.getElementById('modalSyncImageAllChk');
    const shouldSyncAllSameUrl = Boolean(syncAllChk && syncAllChk.checked && !document.getElementById('modalSyncImageAllWrap').classList.contains('hidden'));

    const reuseSharedWithoutUpload = !editingContext.imagesModifiedByUser && Boolean(editingContext.sharedMediaId);
    const savedSharedMediaId = editingContext.sharedMediaId;
    const savedSharedThumb = editingContext.sharedThumb;
    const savedSharedGalCount = editingContext.sharedGalleryCount;
    const savedOriginLessonId = editingContext.lessonId;
    const savedEditCardId = editingContext.cardId;

    let fullGallery = (editingContext.galleryImages || []).slice();
    if (fullGallery.length === 0 && !reuseSharedWithoutUpload) {
      const tempType = classifyCard({ url: url, badge: badge, galleryCount: 0 });
      const bg = tempType === 'pdf' ? ['#9f1239', '#f43f5e', '📄'] : (tempType === 'local' ? ['#065f46', '#10b981', '💻'] : ['#1e3a8a', '#3b82f6', '🌐']);
      fullGallery = [createSvgThumb(bg[0], bg[1], bg[2], (title || 'МАТЕРІАЛ').slice(0, 18).toUpperCase(), 'Клік — відкрити', 'landscape')];
    }

    document.getElementById('cardModal').classList.add('hidden');

    const thumbPromise = (reuseSharedWithoutUpload && savedSharedThumb)
      ? Promise.resolve(savedSharedThumb)
      : createThumbnailDataUrl(fullGallery[0]);

    thumbPromise.then(function (lightThumb) {
      const finalGalCount = reuseSharedWithoutUpload
        ? Math.max(1, savedSharedGalCount || fullGallery.length)
        : fullGallery.length;
      const oldMediaKeysToClean = [];
      let targetMediaKey = '';
      let savedCardId = null;

      if (savedEditCardId && !asCopy) {
        const originLesson = board.lessons.find(function (l) { return l.id === savedOriginLessonId; });
        const idx = originLesson ? originLesson.cards.findIndex(function (c) { return c.id === savedEditCardId; }) : -1;
        if (originLesson && idx !== -1) {
          const card = originLesson.cards[idx];
          const prevMediaKey = getCardMediaKey(card);
          savedCardId = card.id;

          if (reuseSharedWithoutUpload) {
            targetMediaKey = savedSharedMediaId;
          } else if (shouldSyncAllSameUrl) {
            targetMediaKey = 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
            if (prevMediaKey) oldMediaKeysToClean.push(prevMediaKey);
            saveCardMediaLocalAndQueueCloud(targetMediaKey, fullGallery, true);
          } else {
            // Якщо попередній mediaKey спільний з іншими картками — створюємо новий, щоб не затерти інші уроки!
            if (prevMediaKey && isMediaKeyStillUsed(prevMediaKey, card.id)) {
              targetMediaKey = 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
            } else {
              targetMediaKey = prevMediaKey || card.id;
            }
            saveCardMediaLocalAndQueueCloud(targetMediaKey, fullGallery, true);
          }

          card.url = url;
          card.title = title;
          card.badge = badge;
          card.image = lightThumb;
          card.galleryCount = finalGalCount;
          card.mediaId = targetMediaKey;
          card.thumbReady = true;
          delete card.gallery;

          if (originLesson.id !== targetLesson.id) {
            originLesson.cards.splice(idx, 1);
            targetLesson.cards.push(card);
          }
        }
      } else {
        if (!Array.isArray(targetLesson.cards)) targetLesson.cards = [];
        const newId = 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
        savedCardId = newId;

        if (reuseSharedWithoutUpload) {
          targetMediaKey = savedSharedMediaId;
        } else {
          targetMediaKey = newId;
          saveCardMediaLocalAndQueueCloud(targetMediaKey, fullGallery, true);
        }

        const newCard = {
          id: newId,
          title: title,
          url: url,
          badge: badge,
          image: lightThumb,
          galleryCount: finalGalCount,
          mediaId: targetMediaKey,
          thumbReady: true
        };
        targetLesson.cards.push(newCard);
      }

      // Якщо користувач поставив галочку — оновлюємо картинку та спільний mediaId в усіх інших уроках із цим самим посиланням
      let propagatedCount = 0;
      if (shouldSyncAllSameUrl && url && targetMediaKey) {
        const sameUrlMatches = findCardsBySameUrl(url, savedCardId);
        sameUrlMatches.forEach(function (m) {
          const oldK = getCardMediaKey(m.card);
          if (oldK && oldK !== targetMediaKey) oldMediaKeysToClean.push(oldK);
          m.card.image = lightThumb;
          m.card.galleryCount = finalGalCount;
          m.card.mediaId = targetMediaKey;
          m.card.thumbReady = true;
          delete m.card.gallery;
          propagatedCount++;
        });
      }

      cleanupUnusedMediaKeys(oldMediaKeysToClean);
      saveState();
      renderLessonsList();

      if (propagatedCount > 0) {
        showToast('Збережено та оновлено картинку ще у ' + propagatedCount + ' уроках із цим посиланням!', 'emerald');
      } else if (savedEditCardId && !asCopy) {
        showToast('Завдання оновлено!', 'emerald');
      } else {
        showToast('Додано у «' + targetLesson.number + '» (' + finalGalCount + ' карт.)!', 'emerald');
      }
    });
  }

  function compressImageFile(file, callback) {
    if (!file || file.type.indexOf('image/') !== 0) {
      return;
    }
    const reader = new FileReader();
    reader.onload = function (ev) {
      const img = new Image();
      img.onload = function () {
        const canvas = document.createElement('canvas');
        const maxW = 1100;
        const maxH = 820;
        let w = img.naturalWidth || img.width || 640;
        let h = img.naturalHeight || img.height || 400;
        if (h > maxH) { w = Math.round(w * (maxH / h)); h = maxH; }
        if (w > maxW) { h = Math.round(h * (maxW / w)); w = maxW; }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#090d16';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const out = canvas.toDataURL('image/webp', 0.84);
        callback(out.indexOf('data:image/webp') === 0 ? out : canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  window.addEventListener('paste', function (e) {
    const items = (e.clipboardData || (e.originalEvent && e.originalEvent.clipboardData)) ? (e.clipboardData || e.originalEvent.clipboardData).items : null;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') === 0) {
        e.preventDefault();
        const board = getBoardById(appState.activeBoardId);
        if (!board) {
          showToast('Спочатку відкрийте дошку потрібного учня або теми, щоб вставити скріншот!', 'rose');
          return;
        }
        const file = items[i].getAsFile();
        compressImageFile(file, function (dataUrl) {
          const isCardModalOpen = !document.getElementById('cardModal').classList.contains('hidden');
          if (!isCardModalOpen) {
            if (!board.lessons || board.lessons.length === 0) {
              createNewLessonRow();
            }
            openCardModal(ensureActiveLesson(), null);
          }
          switchModalImageTab('upload');
          addImageToModalGallery(dataUrl);
          showToast('Додано картинку #' + editingContext.galleryImages.length + ' (можна вставити ще через Ctrl+V)!', 'emerald');
        });
        break;
      }
    }
  });

  /* ========================================================================
     8. ДУБЛЮВАННЯ ЗАВДАННЯ В ІНШИЙ УРОК ЧИ ІНШУ ПІДДОШКУ
     ======================================================================== */
  function openDuplicateModal(lessonId, cardId) {
    const found = findLessonAndCard(lessonId, cardId);
    if (!found.card || !found.lesson || !found.board) return;
    const card = found.card;
    const lesson = found.lesson;
    const board = found.board;
    const galCount = getCardGalleryCount(card);

    const srcMediaKey = getCardMediaKey(card);
    duplicatingContext = {
      sourceCardId: card.id,
      cardData: {
        title: card.title || '',
        url: card.url || '',
        badge: card.badge || 'auto',
        image: card.image,
        mediaId: srcMediaKey,
        galleryCount: galCount
      }
    };

    document.getElementById('dupPreviewImg').src = card.image;
    document.getElementById('dupPreviewUrl').textContent = card.url || ('Набір картинок (' + galCount + ' шт.)');
    document.getElementById('dupPreviewOrigin').textContent = 'Поточний урок: ' + getBoardFullTitle(board.id) + ' • ' + lesson.number;

    const activeLesson = board.lessons.find(function (l) { return l.id === appState.activeLessonId; }) || board.lessons[board.lessons.length - 1];
    if (activeLesson) {
      document.getElementById('dupQuickActiveLabel').textContent = 'Вставити одразу в «' + activeLesson.number + (activeLesson.title ? ' — ' + activeLesson.title : '') + '»';
    }

    const bSel = document.getElementById('dupBoardSelect');
    bSel.innerHTML = appState.boards.map(function (b) {
      return '<option value="' + b.id + '"' + (b.id === board.id ? ' selected' : '') + '>' + escapeHtml(getBoardFullTitle(b.id)) + '</option>';
    }).join('');

    populateDuplicateLessonDropdown(board.lessons.length > 0 ? board.lessons[board.lessons.length - 1].id : null);
    document.getElementById('duplicateModal').classList.remove('hidden');
  }

  function populateDuplicateLessonDropdown(preferredId) {
    const bId = document.getElementById('dupBoardSelect').value;
    const b = getBoardById(bId);
    const lSel = document.getElementById('dupLessonSelect');
    if (!b || !b.lessons || b.lessons.length === 0) {
      lSel.innerHTML = '<option value="__new__">+ Створити Урок 1 у цій дошці</option>';
      return;
    }
    lSel.innerHTML = b.lessons.map(function (l) {
      const sel = (preferredId && l.id === preferredId) ? ' selected' : '';
      return '<option value="' + l.id + '"' + sel + '>' + escapeHtml(l.number + (l.title ? ' — ' + l.title : '')) + '</option>';
    }).join('');
  }

  function insertDuplicatedCardIntoLesson(targetLesson) {
    if (!duplicatingContext || !targetLesson) return;
    if (!Array.isArray(targetLesson.cards)) targetLesson.cards = [];
    const newCardId = 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    // Спільне mediaId — НЕ створює дублікат картинки у Firebase card_media!
    const newCard = {
      id: newCardId,
      title: duplicatingContext.cardData.title,
      url: duplicatingContext.cardData.url,
      badge: duplicatingContext.cardData.badge,
      image: duplicatingContext.cardData.image,
      mediaId: duplicatingContext.cardData.mediaId || duplicatingContext.sourceCardId,
      galleryCount: duplicatingContext.cardData.galleryCount || 1,
      thumbReady: true
    };
    targetLesson.cards.push(newCard);
  }

  /* ========================================================================
     9. МАСОВА ЗАМІНА ШЛЯХУ ФЛЕШКИ / ДИСКА / ПАПКИ
     ======================================================================== */
  function extractLocalPrefix(rawUrl) {
    const u = cleanPathQuotes(rawUrl);
    if (!u) return null;
    if (u.length >= 3 && u.charAt(1) === ':' && (u.charAt(2) === BS || u.charAt(2) === '/')) {
      const sep = u.charAt(2);
      const nextSep = u.indexOf(sep, 3);
      if (nextSep !== -1) {
        return u.slice(0, nextSep + 1);
      }
      return u.slice(0, 3);
    }
    return null;
  }

  function openPathReplaceModal() {
    const bar = document.getElementById('detectedPrefixesBar');
    const counts = {};
    appState.boards.forEach(function (b) {
      (b.lessons || []).forEach(function (l) {
        (l.cards || []).forEach(function (c) {
          const pref = extractLocalPrefix(c.url);
          if (pref) counts[pref] = (counts[pref] || 0) + 1;
        });
      });
    });

    const keys = Object.keys(counts);
    if (keys.length === 0) {
      bar.innerHTML = '<span class="text-xs text-gray-500 italic">Локальних шляхів поки немає, або введіть будь-яку частину шляху вручну нижче.</span>';
    } else {
      bar.innerHTML = keys.map(function (pref) {
        return '<button type="button" data-action="pick-path-prefix" data-prefix="' + escapeHtml(pref) + '" class="px-2.5 py-1 rounded-lg bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-700/60 text-emerald-300 text-xs font-mono flex items-center gap-1.5 cursor-pointer">' +
          '<span>📁 ' + escapeHtml(pref) + '</span>' +
          '<span class="px-1.5 rounded-full bg-emerald-800 text-white text-[10px] font-sans font-bold">' + counts[pref] + '</span>' +
          '</button>';
      }).join('');
    }

    updatePathReplacePreview();
    document.getElementById('pathReplaceModal').classList.remove('hidden');
  }

  function updatePathReplacePreview() {
    const oldPath = (document.getElementById('replaceOldPathInput').value || '').trim();
    const newPath = (document.getElementById('replaceNewPathInput').value || '').trim();
    const scope = document.getElementById('replaceScopeSelect').value;
    const badge = document.getElementById('replaceCountBadge');
    const box = document.getElementById('replacePreviewContainer');

    if (!oldPath) {
      badge.textContent = 'Знайдено: 0';
      box.innerHTML = 'Клікніть на одну зі знайдених папок вище або введіть старий шлях.';
      return;
    }

    const currB = getBoardById(appState.activeBoardId);
    const targetBoards = (scope === 'current' && currB) ? [currB] : appState.boards;
    const matches = [];
    const oldLower = oldPath.toLowerCase();

    targetBoards.forEach(function (b) {
      (b.lessons || []).forEach(function (l) {
        (l.cards || []).forEach(function (c) {
          const u = c.url || '';
          const idx = u.toLowerCase().indexOf(oldLower);
          if (idx !== -1) {
            const updated = u.slice(0, idx) + newPath + u.slice(idx + oldPath.length);
            matches.push({ board: getBoardFullTitle(b.id), lesson: l.number, before: u, after: updated });
          }
        });
      });
    });

    badge.textContent = 'Буде оновлено: ' + matches.length;
    if (matches.length === 0) {
      box.innerHTML = '<div class="text-rose-400">Посилань із фрагментом «' + escapeHtml(oldPath) + '» не знайдено.</div>';
      return;
    }

    box.innerHTML = matches.slice(0, 6).map(function (m) {
      return '<div class="p-2 rounded-lg bg-gray-900 border border-gray-800 space-y-0.5">' +
        '<div class="text-[10px] text-gray-500 font-sans">' + escapeHtml(m.board + ' • ' + m.lesson) + '</div>' +
        '<div class="text-rose-400 line-through truncate">Було: ' + escapeHtml(m.before) + '</div>' +
        '<div class="text-emerald-300 font-semibold truncate">Стане: ' + escapeHtml(m.after) + '</div>' +
        '</div>';
    }).join('');
  }

  function executePathReplace() {
    const oldPath = (document.getElementById('replaceOldPathInput').value || '').trim();
    const newPath = (document.getElementById('replaceNewPathInput').value || '').trim();
    const scope = document.getElementById('replaceScopeSelect').value;

    if (!oldPath) {
      showToast('Введіть старий шлях для заміни', 'rose');
      return;
    }

    const currB = getBoardById(appState.activeBoardId);
    const targetBoards = (scope === 'current' && currB) ? [currB] : appState.boards;
    const oldLower = oldPath.toLowerCase();
    let count = 0;

    targetBoards.forEach(function (b) {
      (b.lessons || []).forEach(function (l) {
        (l.cards || []).forEach(function (c) {
          const u = c.url || '';
          const idx = u.toLowerCase().indexOf(oldLower);
          if (idx !== -1) {
            c.url = u.slice(0, idx) + newPath + u.slice(idx + oldPath.length);
            count++;
          }
        });
      });
    });

    if (count === 0) {
      showToast('Жодного посилання не знайдено', 'rose');
      return;
    }

    document.getElementById('pathReplaceModal').classList.add('hidden');
    saveState();
    renderApp();
    showToast('Оновлено шлях у ' + count + ' картках!', 'emerald');
  }

  /* ========================================================================
     10. ДОПОМІЖНІ ОПЕРАЦІЇ З УРОКАМИ ТА ДОШКАМИ
     ======================================================================== */
  function openCustomDialog(title, htmlContent, confirmText, confirmBtnClass, onConfirm) {
    document.getElementById('dialogModalTitle').textContent = title;
    document.getElementById('dialogModalContent').innerHTML = htmlContent;
    const btn = document.getElementById('dialogModalConfirmBtn');
    btn.textContent = confirmText || 'Зберегти';
    btn.className = 'px-5 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer ' + (confirmBtnClass || 'bg-indigo-600 hover:bg-indigo-500');
    dialogCallback = onConfirm;
    document.getElementById('dialogModal').classList.remove('hidden');
    const firstInput = document.querySelector('#dialogModalContent input');
    if (firstInput) {
      setTimeout(function () { firstInput.focus(); firstInput.select(); }, 40);
    }
  }

  function closeCustomDialog() {
    document.getElementById('dialogModal').classList.add('hidden');
    dialogCallback = null;
  }

  function promptRenameBoardById(boardId) {
    const targetBoard = getBoardById(boardId);
    if (!targetBoard) return;
    openCustomDialog(
      '✏️ Перейменувати «' + targetBoard.name + '»',
      '<label class="block text-xs text-gray-400 mb-1">Нова назва:</label>' +
      '<input id="dlgRenameBoardInput" type="text" value="' + escapeHtml(targetBoard.name) + '" class="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none">',
      'Зберегти назву',
      'bg-indigo-600 hover:bg-indigo-500',
      function () {
        const val = (document.getElementById('dlgRenameBoardInput').value || '').trim();
        if (val) {
          targetBoard.name = val;
          saveState();
          renderApp();
          showToast('Перейменовано на «' + val + '»', 'emerald');
        }
        closeCustomDialog();
      }
    );
  }

  function promptMoveBoardById(boardId) {
    const targetBoard = getBoardById(boardId);
    if (!targetBoard) return;
    const optionsHtml = ['<option value="__root__"' + (!targetBoard.parentId ? ' selected' : '') + '>🏠 На Головний екран (верхній рівень)</option>'];
    appState.boards.forEach(function (b) {
      if (b.id !== targetBoard.id && !isDescendantOf(b.id, targetBoard.id)) {
        const sel = targetBoard.parentId === b.id ? ' selected' : '';
        optionsHtml.push('<option value="' + b.id + '"' + sel + '>📁 Усередину: ' + escapeHtml(getBoardFullTitle(b.id)) + '</option>');
      }
    });

    openCustomDialog(
      '📂 Перемістити дошку «' + targetBoard.name + '»',
      '<label class="block text-xs text-gray-400 mb-1">Оберіть, куди вкласти цю дошку разом з усіма її піддошками та уроками:</label>' +
      '<select id="dlgMoveBoardParentSelect" class="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none">' +
        optionsHtml.join('') +
      '</select>',
      'Перемістити',
      'bg-indigo-600 hover:bg-indigo-500',
      function () {
        const val = document.getElementById('dlgMoveBoardParentSelect').value;
        targetBoard.parentId = val === '__root__' ? null : val;
        closeCustomDialog();
        saveState();
        renderApp();
        showToast('Дошку переміщено!', 'emerald');
      }
    );
  }

  function promptDeleteBoardById(boardId) {
    const targetBoard = getBoardById(boardId);
    if (!targetBoard) return;
    const st = getBoardStats(targetBoard.id);
    openCustomDialog(
      '🗑️ Видалити «' + targetBoard.name + '»?',
      '<p>Буде видалено цю дошку, її піддошки (' + st.subboardsCount + ' шт.) та уроки (' + st.lessonsCount + ' шт.).</p>',
      'Видалити',
      'bg-rose-600 hover:bg-rose-500',
      function () {
        const parentId = targetBoard.parentId || null;
        const wasActive = appState.activeBoardId === targetBoard.id;
        deleteBoardAndDescendants(targetBoard.id);
        if (appState.boards.length === 0) {
          appState = buildInitialState();
        } else if (wasActive) {
          appState.activeBoardId = parentId;
        }
        ensureActiveLesson();
        closeCustomDialog();
        saveState();
        renderApp();
        showToast('Дошку видалено', 'info');
      }
    );
  }

  function createNewLessonRow() {
    const board = getBoardById(appState.activeBoardId);
    if (!board) {
      showToast('Спочатку відкрийте дошку учня або теми!', 'rose');
      return;
    }
    if (!Array.isArray(board.lessons)) board.lessons = [];
    const nextNum = board.lessons.length + 1;
    const today = new Date().toLocaleDateString('uk-UA');
    const newLesson = {
      id: 'l_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
      number: 'Урок ' + nextNum,
      title: today,
      date: '',
      cards: []
    };
    board.lessons.push(newLesson);
    appState.activeLessonId = newLesson.id;
    saveState();
    renderApp();
    showToast('Створено «' + newLesson.number + '» (активний для Ctrl+V)', 'emerald');
  }

  function moveOrCopyCardBetweenLessons(fromLessonId, draggedCardId, toLessonId, targetCardId, isCopy, insertAfter) {
    const fromFound = findLessonAndCard(fromLessonId, draggedCardId);
    const toFound = findLessonAndCard(toLessonId, null);
    if (!fromFound.lesson || !toFound.lesson) return;

    const fromL = fromFound.lesson;
    const toL = toFound.lesson;
    const idx = fromL.cards.findIndex(function (c) { return c.id === draggedCardId; });
    if (idx === -1) return;

    if (isCopy) {
      const src = fromL.cards[idx];
      const sharedKey = getCardMediaKey(src);
      // Якщо раптом стара картка мала вбудований масив gallery — зберігаємо один раз під спільним ключем
      if (Array.isArray(src.gallery) && src.gallery.length > 0) {
        saveCardMediaLocalAndQueueCloud(sharedKey, src.gallery.slice(), true);
      }
      const newId = 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      const cardObj = {
        id: newId,
        title: src.title,
        url: src.url,
        badge: src.badge,
        image: src.image,
        mediaId: sharedKey,
        galleryCount: getCardGalleryCount(src) || 1,
        thumbReady: true
      };
      if (src.textContent) {
        cardObj.textContent = src.textContent;
        cardObj.textBg = src.textBg || 'amber';
      }
      if (!Array.isArray(toL.cards)) toL.cards = [];
      if (targetCardId) {
        const targetIdx = toL.cards.findIndex(function (c) { return c.id === targetCardId; });
        if (targetIdx !== -1) toL.cards.splice(targetIdx + (insertAfter ? 1 : 0), 0, cardObj);
        else toL.cards.push(cardObj);
      } else {
        toL.cards.push(cardObj);
      }
      saveState();
      renderLessonsList();
      showToast('Завдання скопійовано у «' + toL.number + '»!', 'emerald');
    } else {
      const cardObj = fromL.cards.splice(idx, 1)[0];
      if (!Array.isArray(toL.cards)) toL.cards = [];
      if (targetCardId) {
        const targetIdx = toL.cards.findIndex(function (c) { return c.id === targetCardId; });
        if (targetIdx !== -1) toL.cards.splice(targetIdx + (insertAfter ? 1 : 0), 0, cardObj);
        else toL.cards.push(cardObj);
      } else {
        toL.cards.push(cardObj);
      }

      // Миттєве переставлення вузла в DOM без повного перемальовування всіх уроків
      let fastMoved = false;
      if (activeFilter === 'all' && !searchQuery.trim()) {
        const domCard = document.querySelector('#lessonsContainer .card-thumb-box[data-card-id="' + draggedCardId + '"]');
        const destSection = document.querySelector('#lessonsContainer section[data-lesson-id="' + toL.id + '"]');
        if (domCard && destSection) {
          const destStrip = destSection.querySelector('[data-role="cards-strip"]');
          if (destStrip) {
            domCard.dataset.lessonId = toL.id;
            domCard.querySelectorAll('[data-lesson-id]').forEach(function (child) {
              child.dataset.lessonId = toL.id;
            });
            domCard.classList.remove('opacity-40', 'drag-insert-before', 'drag-insert-after', 'drag-target-card');

            const addBtn = destStrip.querySelector('[data-role="add-card-btn"]');
            const targetDom = targetCardId
              ? destStrip.querySelector('.card-thumb-box[data-card-id="' + targetCardId + '"]')
              : null;

            if (targetDom && targetDom !== domCard) {
              if (insertAfter) {
                destStrip.insertBefore(domCard, targetDom.nextSibling);
              } else {
                destStrip.insertBefore(domCard, targetDom);
              }
            } else if (addBtn) {
              destStrip.insertBefore(domCard, addBtn);
            } else {
              destStrip.appendChild(domCard);
            }
            fastMoved = true;
          }
        }
      }

      saveState();
      if (!fastMoved) {
        renderLessonsList();
      }
    }
  }

  function handleDropOnLessonRow(e, lessonId, rowEl) {
    e.preventDefault();
    document.body.classList.remove('vlb-dragging-card');
    clearCardDragIndicators();
    rowEl.classList.remove('drag-target-row');
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const files = Array.from(e.dataTransfer.files);
      if (files[0].name && files[0].name.toLowerCase().endsWith('.json')) {
        importJsonFileObject(files[0]);
        return;
      }
      openCardModal(lessonId, null);
      files.forEach(function (f) {
        compressImageFile(f, function (dataUrl) {
          addImageToModalGallery(dataUrl);
        });
      });
      return;
    }
    if (draggedCard) {
      const dragInfo = draggedCard;
      draggedCard = null;
      const isCopy = e.ctrlKey || e.altKey || e.metaKey;
      moveOrCopyCardBetweenLessons(dragInfo.lessonId, dragInfo.cardId, lessonId, null, isCopy, false);
    }
  }

  function exportJsonBackup() {
    showToast('Готую повну резервну копію з усіма картинками...', 'info');
    const clone = JSON.parse(JSON.stringify(appState));
    const tasks = [];

    clone.boards.forEach(function (b) {
      (b.lessons || []).forEach(function (l) {
        (l.cards || []).forEach(function (c) {
          tasks.push(
            ensureCardFullGallery(c).then(function (fullGal) {
              if (Array.isArray(fullGal) && fullGal.length > 0) {
                c.gallery = fullGal;
              }
            })
          );
        });
      });
    });

    Promise.all(tasks).then(function () {
      const str = JSON.stringify(clone, null, 2);
      const blob = new Blob([str], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'doshka-urokiv-avto.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Резервну копію doshka-urokiv-avto.json завантажено!', 'emerald');
    });
  }

  /* ========================================================================
     11. ЦЕНТРАЛЬНИЙ ОБРОБНИК КЛІКІВ ТА ПОДІЙ
     ======================================================================== */
  document.addEventListener('click', function (e) {
    const target = e.target.closest('[data-action]');
    if (!target) return;

    const action = target.dataset.action;
    const currentBoard = getBoardById(appState.activeBoardId);

    if (action !== 'activate-lesson-row' && action !== 'close-lightbox-backdrop') {
      e.stopPropagation();
    }

    switch (action) {
      case 'go-root': {
        appState.activeBoardId = null;
        renderApp();
        break;
      }

      case 'go-back-board': {
        if (currentBoard) {
          appState.activeBoardId = currentBoard.parentId || null;
          ensureActiveLesson();
          renderApp();
        }
        break;
      }

      case 'select-board': {
        appState.activeBoardId = target.dataset.boardId || null;
        ensureActiveLesson();
        renderApp();
        break;
      }

      case 'move-board-left': {
        if (currentBoard) reorderSiblingBoard(currentBoard.id, 'left');
        break;
      }
      case 'move-board-right': {
        if (currentBoard) reorderSiblingBoard(currentBoard.id, 'right');
        break;
      }
      case 'board-card-left': {
        reorderSiblingBoard(target.dataset.boardId, 'left');
        break;
      }
      case 'board-card-right': {
        reorderSiblingBoard(target.dataset.boardId, 'right');
        break;
      }
      case 'board-card-rename': {
        promptRenameBoardById(target.dataset.boardId);
        break;
      }
      case 'board-card-move': {
        promptMoveBoardById(target.dataset.boardId);
        break;
      }
      case 'board-card-delete': {
        promptDeleteBoardById(target.dataset.boardId);
        break;
      }

      case 'open-new-subboard': {
        const parentTitle = currentBoard ? ('у розділі «' + escapeHtml(currentBoard.name) + '»') : 'на Головному екрані';
        openCustomDialog(
          '➕ Створити нову дошку / піддошку',
          '<div class="space-y-3">' +
            '<div>' +
              '<label class="block text-xs text-gray-400 mb-1">Назва ' + parentTitle + ' (напр. КІРА, Дроби, Читання):</label>' +
              '<input id="dlgNewBoardName" type="text" placeholder="Введіть назву..." class="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none">' +
            '</div>' +
            '<label class="flex items-center gap-2 text-xs text-gray-300 cursor-pointer pt-1">' +
              '<input id="dlgCreateFirstLessonChk" type="checkbox" checked class="accent-indigo-500 w-4 h-4 rounded">' +
              '<span>Одразу створити «Урок 1» всередині (зніміть галочку, якщо це папка тільки для інших піддошок)</span>' +
            '</label>' +
          '</div>',
          'Створити',
          'bg-indigo-600 hover:bg-indigo-500',
          function () {
            const name = (document.getElementById('dlgNewBoardName').value || '').trim();
            const withLesson = document.getElementById('dlgCreateFirstLessonChk').checked;
            if (!name) { showToast('Введіть назву дошки', 'rose'); return; }
            const bId = 'b_' + Date.now();
            const lId = 'l_' + Date.now();
            const today = new Date().toLocaleDateString('uk-UA');
            appState.boards.push({
              id: bId,
              name: name,
              parentId: currentBoard ? currentBoard.id : null,
              lessons: withLesson ? [{ id: lId, number: 'Урок 1', title: today, date: '', cards: [] }] : []
            });
            appState.activeBoardId = bId;
            appState.activeLessonId = withLesson ? lId : null;
            closeCustomDialog();
            saveState();
            renderApp();
            showToast('Створено «' + name + '»!', 'emerald');
          }
        );
        break;
      }

      case 'open-rename-board': {
        if (currentBoard) promptRenameBoardById(currentBoard.id);
        break;
      }

      case 'open-move-board': {
        if (currentBoard) promptMoveBoardById(currentBoard.id);
        break;
      }

      case 'open-delete-board': {
        if (currentBoard) promptDeleteBoardById(currentBoard.id);
        break;
      }

      case 'set-filter': {
        activeFilter = target.dataset.filter || 'all';
        renderFilterButtons();
        renderLessonsList();
        break;
      }

      case 'clear-search': {
        searchQuery = '';
        document.getElementById('searchInput').value = '';
        document.getElementById('clearSearchBtn').classList.add('hidden');
        renderLessonsList();
        break;
      }

      case 'toggle-sort-order': {
        appState.sortNewestFirst = !appState.sortNewestFirst;
        saveState();
        renderSortOrderButton();
        renderLessonsList();
        break;
      }

      case 'add-lesson-row': {
        createNewLessonRow();
        break;
      }

      case 'lessons-show-more': {
        if (currentBoard) {
          const curLim = boardVisibleLimits[currentBoard.id] || DEFAULT_VISIBLE_LESSONS;
          boardVisibleLimits[currentBoard.id] = curLim + 20;
          renderLessonsList();
        }
        break;
      }

      case 'lessons-show-all': {
        if (currentBoard) {
          boardVisibleLimits[currentBoard.id] = Infinity;
          renderLessonsList();
        }
        break;
      }

      case 'lessons-collapse-recent': {
        if (currentBoard) {
          boardVisibleLimits[currentBoard.id] = DEFAULT_VISIBLE_LESSONS;
          renderLessonsList();
        }
        break;
      }

      case 'activate-lesson-row':
      case 'set-active-lesson': {
        const lId = target.dataset.lessonId;
        const found = findLessonAndCard(lId, null);
        if (found.lesson && found.board) {
          const boardChanged = appState.activeBoardId !== found.board.id;
          const lessonChanged = appState.activeLessonId !== lId;
          appState.activeBoardId = found.board.id;
          appState.activeLessonId = lId;
          if (boardChanged) {
            renderApp();
          } else if (lessonChanged) {
            updateActiveLessonHighlightInDOM();
          }
          if (lessonChanged || action === 'set-active-lesson') {
            showToast('«' + found.lesson.number + '» активний для вставки скріншотів Ctrl + V', 'info');
          }
        }
        break;
      }

      case 'edit-lesson-title': {
        const lId = target.dataset.lessonId;
        const found = findLessonAndCard(lId, null);
        const les = found.lesson;
        if (!les) break;
        openCustomDialog(
          '✏️ Редагувати заголовок уроку',
          '<div class="space-y-3">' +
            '<div><label class="block text-xs text-gray-400 mb-1">Номер (напр. Урок 1):</label>' +
            '<input id="dlgLessonNum" type="text" value="' + escapeHtml(les.number) + '" class="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none"></div>' +
            '<div><label class="block text-xs text-gray-400 mb-1">Дата або тема (напр. 29.10.2026):</label>' +
            '<input id="dlgLessonTitle" type="text" value="' + escapeHtml(les.title || '') + '" placeholder="Дата або тема..." class="w-full bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none"></div>' +
          '</div>',
          'Зберегти',
          'bg-indigo-600 hover:bg-indigo-500',
          function () {
            les.number = (document.getElementById('dlgLessonNum').value || '').trim() || les.number;
            les.title = (document.getElementById('dlgLessonTitle').value || '').trim();
            closeCustomDialog();
            saveState();
            renderLessonsList();
          }
        );
        break;
      }

      case 'move-lesson-up':
      case 'move-lesson-down': {
        const lId = target.dataset.lessonId;
        const found = findLessonAndCard(lId, null);
        if (!found.board || !found.lesson) break;
        const b = found.board;
        const idx = b.lessons.findIndex(function (l) { return l.id === lId; });
        if (idx === -1) break;
        const dir = action === 'move-lesson-up' ? -1 : 1;
        const offset = appState.sortNewestFirst ? -dir : dir;
        const newIdx = idx + offset;
        if (newIdx >= 0 && newIdx < b.lessons.length) {
          const tmp = b.lessons[idx];
          b.lessons[idx] = b.lessons[newIdx];
          b.lessons[newIdx] = tmp;
          saveState();
          renderLessonsList();
        }
        break;
      }

      case 'delete-lesson-row': {
        const lId = target.dataset.lessonId;
        const found = findLessonAndCard(lId, null);
        if (!found.board || !found.lesson) break;
        const b = found.board;
        const les = found.lesson;
        openCustomDialog(
          '🗑️ Видалити «' + les.number + '»?',
          '<p>Усі картки цього уроку (' + (les.cards ? les.cards.length : 0) + ' шт.) будуть видалені.</p>',
          'Видалити урок',
          'bg-rose-600 hover:bg-rose-500',
          function () {
            const keysToCheck = (les.cards || []).map(getCardMediaKey);
            b.lessons = b.lessons.filter(function (l) { return l.id !== lId; });
            cleanupUnusedMediaKeys(keysToCheck);
            ensureActiveLesson();
            closeCustomDialog();
            saveState();
            renderApp();
            showToast('Рядок уроку видалено', 'info');
          }
        );
        break;
      }

      case 'card-click': {
        const lId = target.dataset.lessonId;
        const cId = target.dataset.cardId;
        if (appState.activeLessonId !== lId) {
          appState.activeLessonId = lId;
          updateActiveLessonHighlightInDOM();
        }
        if (singleClickTimer) clearTimeout(singleClickTimer);
        singleClickTimer = setTimeout(function () {
          handleCardPrimaryAction(lId, cId, target);
          singleClickTimer = null;
        }, 200);
        break;
      }

      case 'open-second-monitor': {
        if (singleClickTimer) { clearTimeout(singleClickTimer); singleClickTimer = null; }
        openSecondMonitorViewer(target.dataset.lessonId, target.dataset.cardId);
        break;
      }

      case 'zoom-card': {
        if (singleClickTimer) { clearTimeout(singleClickTimer); singleClickTimer = null; }
        openLightbox(target.dataset.lessonId, target.dataset.cardId);
        break;
      }

      case 'open-add-card': {
        openCardModal(target.dataset.lessonId, null);
        break;
      }

      case 'edit-card': {
        openCardModal(target.dataset.lessonId, target.dataset.cardId);
        break;
      }

      case 'delete-card': {
        const cId = target.dataset.cardId;
        const lId = target.dataset.lessonId;
        const found = findLessonAndCard(lId, cId);
        if (found.lesson) {
          const removedKey = found.card ? getCardMediaKey(found.card) : cId;
          found.lesson.cards = (found.lesson.cards || []).filter(function (c) { return c.id !== cId; });
          cleanupUnusedMediaKeys([removedKey]);
          const domCard = target.closest('.card-thumb-box');
          if (domCard && domCard.parentNode) {
            domCard.parentNode.removeChild(domCard);
          } else {
            renderLessonsList();
          }
          saveState();
          showToast('Картку видалено', 'info');
        }
        break;
      }

      case 'gallery-img-left': {
        const idx = parseInt(target.dataset.idx, 10);
        if (idx > 0) {
          const tmp = editingContext.galleryImages[idx - 1];
          editingContext.galleryImages[idx - 1] = editingContext.galleryImages[idx];
          editingContext.galleryImages[idx] = tmp;
          editingContext.imagesModifiedByUser = true;
          editingContext.autoPulledFromInfo = null;
          editingContext.sharedMediaId = null;
          renderModalGalleryStrip();
          updateModalSyncAllCheckboxUI();
        }
        break;
      }
      case 'gallery-img-right': {
        const idx = parseInt(target.dataset.idx, 10);
        if (idx < editingContext.galleryImages.length - 1) {
          const tmp = editingContext.galleryImages[idx + 1];
          editingContext.galleryImages[idx + 1] = editingContext.galleryImages[idx];
          editingContext.galleryImages[idx] = tmp;
          editingContext.imagesModifiedByUser = true;
          editingContext.autoPulledFromInfo = null;
          editingContext.sharedMediaId = null;
          renderModalGalleryStrip();
          updateModalSyncAllCheckboxUI();
        }
        break;
      }
      case 'gallery-img-del': {
        const idx = parseInt(target.dataset.idx, 10);
        const wasAuto = Boolean(editingContext.autoPulledFromInfo);
        editingContext.galleryImages.splice(idx, 1);
        if (wasAuto && editingContext.galleryImages.length === 0) {
          editingContext.userClearedAutoPullForKey = normalizeUrlForReuse(document.getElementById('modalCardUrlInput').value);
          editingContext.autoPulledFromInfo = null;
          editingContext.sharedMediaId = null;
          editingContext.sharedThumb = null;
          editingContext.sharedGalleryCount = 0;
          editingContext.imagesModifiedByUser = false;
        } else {
          editingContext.imagesModifiedByUser = true;
          editingContext.autoPulledFromInfo = null;
          editingContext.sharedMediaId = null;
        }
        renderModalGalleryStrip();
        updateModalUrlTypeIndicator();
        updateModalSyncAllCheckboxUI();
        break;
      }
      case 'clear-gallery-images': {
        const wasAuto = Boolean(editingContext.autoPulledFromInfo);
        editingContext.galleryImages = [];
        editingContext.autoPulledFromInfo = null;
        editingContext.sharedMediaId = null;
        editingContext.sharedThumb = null;
        editingContext.sharedGalleryCount = 0;
        if (wasAuto) {
          editingContext.userClearedAutoPullForKey = normalizeUrlForReuse(document.getElementById('modalCardUrlInput').value);
          editingContext.imagesModifiedByUser = false;
        } else {
          editingContext.imagesModifiedByUser = true;
        }
        renderModalGalleryStrip();
        updateModalUrlTypeIndicator();
        updateModalSyncAllCheckboxUI();
        break;
      }

      case 'close-card-modal': {
        document.getElementById('cardModal').classList.add('hidden');
        break;
      }

      case 'switch-img-tab': {
        switchModalImageTab(target.dataset.tab);
        break;
      }

      case 'trigger-card-file': {
        document.getElementById('cardImageFileInput').click();
        break;
      }

      case 'pick-gen-theme': {
        genCoverTheme = {
          bg1: target.dataset.bg1,
          bg2: target.dataset.bg2,
          emoji: target.dataset.emoji
        };
        drawGeneratedCover();
        break;
      }

      case 'save-card-main': {
        saveCardFromModal(false);
        break;
      }

      case 'save-card-copy': {
        saveCardFromModal(true);
        break;
      }

      case 'duplicate-card': {
        openDuplicateModal(target.dataset.lessonId, target.dataset.cardId);
        break;
      }

      case 'close-duplicate-modal': {
        document.getElementById('duplicateModal').classList.add('hidden');
        break;
      }

      case 'dup-to-active-lesson': {
        if (!duplicatingContext || !currentBoard) break;
        const actLes = currentBoard.lessons.find(function (l) { return l.id === appState.activeLessonId; }) || currentBoard.lessons[currentBoard.lessons.length - 1];
        if (actLes) {
          insertDuplicatedCardIntoLesson(actLes);
          document.getElementById('duplicateModal').classList.add('hidden');
          saveState();
          renderLessonsList();
          showToast('Завдання скопійовано у «' + actLes.number + '»!', 'emerald');
        }
        break;
      }

      case 'dup-to-selected': {
        if (!duplicatingContext) break;
        const bId = document.getElementById('dupBoardSelect').value;
        const lId = document.getElementById('dupLessonSelect').value;
        const targetB = getBoardById(bId);
        if (!targetB) break;
        let targetL = (targetB.lessons || []).find(function (l) { return l.id === lId; });
        if (!targetL && lId === '__new__') {
          targetL = { id: 'l_' + Date.now(), number: 'Урок 1', title: new Date().toLocaleDateString('uk-UA'), date: '', cards: [] };
          targetB.lessons.push(targetL);
        }
        if (targetL) {
          insertDuplicatedCardIntoLesson(targetL);
          document.getElementById('duplicateModal').classList.add('hidden');
          saveState();
          renderApp();
          showToast('Скопійовано у «' + targetB.name + ' • ' + targetL.number + '»!', 'emerald');
        }
        break;
      }

      case 'dup-to-new-lesson': {
        if (!duplicatingContext) break;
        const bId = document.getElementById('dupBoardSelect').value;
        const targetB = getBoardById(bId) || currentBoard;
        if (!targetB) break;
        const nextN = (targetB.lessons ? targetB.lessons.length : 0) + 1;
        const newestL = {
          id: 'l_' + Date.now(),
          number: 'Урок ' + nextN,
          title: new Date().toLocaleDateString('uk-UA'),
          date: '',
          cards: []
        };
        insertDuplicatedCardIntoLesson(newestL);
        targetB.lessons.push(newestL);
        document.getElementById('duplicateModal').classList.add('hidden');
        saveState();
        renderApp();
        showToast('Скопійовано у новий «' + newestL.number + '»!', 'emerald');
        break;
      }

      case 'close-lightbox':
      case 'close-lightbox-backdrop': {
        if (action === 'close-lightbox-backdrop' && e.target.id !== 'lightboxModal' && e.target.id !== 'lbViewport') {
          break;
        }
        document.getElementById('lightboxModal').classList.add('hidden');
        break;
      }

      case 'lb-prev-img': {
        lightboxContext.slideIndex--;
        renderLightboxSlide();
        break;
      }
      case 'lb-next-img': {
        lightboxContext.slideIndex++;
        renderLightboxSlide();
        break;
      }
      case 'lb-open-second-monitor': {
        openSecondMonitorViewer(lightboxContext.lessonId, lightboxContext.cardId);
        break;
      }

      case 'lb-zoom-in': {
        lightboxContext.zoom = Math.min(3.5, +(lightboxContext.zoom + 0.3).toFixed(2));
        applyLightboxZoom();
        break;
      }

      case 'lb-zoom-out': {
        lightboxContext.zoom = Math.max(0.5, +(lightboxContext.zoom - 0.3).toFixed(2));
        applyLightboxZoom();
        break;
      }

      case 'lb-zoom-reset': {
        lightboxContext.zoom = 1;
        applyLightboxZoom();
        break;
      }

      case 'lb-copy-url': {
        handleCardPrimaryAction(lightboxContext.lessonId, lightboxContext.cardId, null);
        break;
      }

      case 'lb-edit-card': {
        document.getElementById('lightboxModal').classList.add('hidden');
        openCardModal(lightboxContext.lessonId, lightboxContext.cardId);
        break;
      }

      case 'open-path-replace': {
        openPathReplaceModal();
        break;
      }

      case 'close-path-replace': {
        document.getElementById('pathReplaceModal').classList.add('hidden');
        break;
      }

      case 'pick-path-prefix': {
        const pref = target.dataset.prefix || '';
        document.getElementById('replaceOldPathInput').value = pref;
        const newInp = document.getElementById('replaceNewPathInput');
        if (!newInp.value.trim() && pref.length >= 2) {
          const nextDrive = pref.charAt(0).toUpperCase() === 'D' ? 'F' : 'D';
          newInp.value = nextDrive + pref.slice(1);
        }
        updatePathReplacePreview();
        newInp.focus();
        break;
      }

      case 'apply-path-replace': {
        executePathReplace();
        break;
      }

      case 'export-json': {
        exportJsonBackup();
        break;
      }

      case 'trigger-import-json': {
        document.getElementById('importJsonFileInput').click();
        break;
      }

      case 'close-dialog-modal': {
        closeCustomDialog();
        break;
      }

      case 'confirm-dialog-modal': {
        if (typeof dialogCallback === 'function') {
          dialogCallback();
        }
        break;
      }
    }
  });

  document.addEventListener('dblclick', function (e) {
    const cardEl = e.target.closest('[data-action="card-click"]');
    if (cardEl && !e.target.closest('button')) {
      e.preventDefault();
      e.stopPropagation();
      if (singleClickTimer) {
        clearTimeout(singleClickTimer);
        singleClickTimer = null;
      }
      openLightbox(cardEl.dataset.lessonId, cardEl.dataset.cardId);
    }
  });

  document.getElementById('lbViewport').addEventListener('wheel', function (e) {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.2 : -0.2;
    lightboxContext.zoom = Math.min(3.5, Math.max(0.5, +(lightboxContext.zoom + delta).toFixed(2)));
    applyLightboxZoom();
  }, { passive: false });

  document.addEventListener('input', function (e) {
    const id = e.target.id;
    if (id === 'searchInput') {
      searchQuery = e.target.value;
      document.getElementById('clearSearchBtn').classList.toggle('hidden', !searchQuery.trim());
      renderLessonsList();
    } else if (id === 'thumbSizeSlider') {
      appState.thumbHeight = parseInt(e.target.value, 10) || 96;
      applyThumbHeight(appState.thumbHeight);
      if (thumbSliderSaveTimer) clearTimeout(thumbSliderSaveTimer);
      thumbSliderSaveTimer = setTimeout(function () {
        saveLocalOnly(false);
      }, 350);
   } else if (id === 'modalCardUrlInput') {
      updateModalUrlTypeIndicator();
      tryAutoPullImageForModalUrl();
    } else if (id === 'modalCardTitleInput') {
      editingContext.autoFilledTitle = false;
    } else if (id === 'genCoverTitleInput') {
      drawGeneratedCover();
    } else if (id === 'modalExternalImgUrl') {
      if (e.target.value.trim()) {
        editingContext.galleryImages = [e.target.value.trim()];
        editingContext.imagesModifiedByUser = true;
        editingContext.autoPulledFromInfo = null;
        editingContext.sharedMediaId = null;
        editingContext.sharedThumb = null;
        editingContext.sharedGalleryCount = 0;
        renderModalGalleryStrip();
        updateModalSyncAllCheckboxUI();
      }
    } else if (id === 'replaceOldPathInput' || id === 'replaceNewPathInput') {
      updatePathReplacePreview();
    }
  });

  document.addEventListener('change', function (e) {
    const id = e.target.id;
    if (id === 'modalCardTypeSelect') {
      updateModalUrlTypeIndicator();
    } else if (id === 'cardImageFileInput') {
      const files = e.target.files ? Array.from(e.target.files) : [];
      files.forEach(function (file) {
        compressImageFile(file, function (dataUrl) {
          addImageToModalGallery(dataUrl);
        });
      });
      e.target.value = '';
    } else if (id === 'dupBoardSelect') {
      populateDuplicateLessonDropdown(null);
    } else if (id === 'replaceScopeSelect') {
      updatePathReplacePreview();
    } else if (id === 'importJsonFileInput') {
      const file = e.target.files && e.target.files[0];
      if (file) {
        importJsonFileObject(file);
      }
      e.target.value = '';
    }
  });

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      document.getElementById('lightboxModal').classList.add('hidden');
      document.getElementById('cardModal').classList.add('hidden');
      document.getElementById('duplicateModal').classList.add('hidden');
      document.getElementById('pathReplaceModal').classList.add('hidden');
      closeCustomDialog();
    } else if (e.key === 'Enter' && !document.getElementById('dialogModal').classList.contains('hidden')) {
      if (e.target.tagName === 'INPUT') {
        e.preventDefault();
        if (typeof dialogCallback === 'function') dialogCallback();
      }
    }
  });

  function showToast(msg, tone) {
    const area = document.getElementById('toastArea');
    if (!area) return;
    const el = document.createElement('div');
    const cls = tone === 'emerald'
      ? 'bg-emerald-950/95 border-emerald-500/60 text-emerald-200'
      : (tone === 'rose' ? 'bg-rose-950/95 border-rose-500/60 text-rose-200' : 'bg-gray-900/95 border-indigo-500/60 text-gray-100');
    el.className = 'px-4 py-2.5 rounded-xl border shadow-xl text-xs font-medium transition-all duration-300 ' + cls;
    el.textContent = msg;
    area.appendChild(el);
    setTimeout(function () {
      el.classList.add('opacity-0', 'translate-y-2');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 300);
    }, 2800);
  }

  function escapeHtml(s) {
    if (!s) return '';
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /* ================= МІСТОК ДЛЯ ДОДАТКОВИХ МОДУЛІВ addons.js ТА trash.js ================= */
  window.VLB = {
    getState: function () { return appState; },
    saveState: saveState,
    renderApp: renderApp,
    renderLessonsList: renderLessonsList,
    applyThumbHeight: applyThumbHeight,
    ensureLessonVisible: ensureLessonVisible,
    getBoardById: getBoardById,
    getChildBoards: getChildBoards,
    getBoardFullTitle: getBoardFullTitle,
    getBoardBreadcrumbPath: getBoardBreadcrumbPath,
    findLessonAndCard: findLessonAndCard,
    classifyCard: classifyCard,
    getFrameInfo: getFrameInfo,
    getCardGalleryCount: getCardGalleryCount,
    getCardMediaKey: getCardMediaKey,
    cleanPathQuotes: cleanPathQuotes,
    openLightbox: openLightbox,
    openDuplicateModal: openDuplicateModal,
    openCardModal: openCardModal,
    openSecondMonitorViewer: openSecondMonitorViewer,
    handleCardPrimaryAction: handleCardPrimaryAction,
    moveOrCopyCardBetweenLessons: moveOrCopyCardBetweenLessons,
    getStateMutationSeq: function () { return stateMutationSeq; },
    onStateChange: function (fn) { if (typeof fn === 'function') stateChangeListeners.push(fn); },
    onRendered: function (fn) { if (typeof fn === 'function') renderListeners.push(fn); },
    getDatabaseStats: getDatabaseStats,
    showToast: showToast,
    escapeHtml: escapeHtml
  };

  renderApp();
  loadSavedStateAndStartCloud();
})();
