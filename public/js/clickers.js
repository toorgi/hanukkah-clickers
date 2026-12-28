/* ============================================================================
   אור האירוע / המרוץ לאור (מהדורת אולפן פרימיום v5.0 – שלב 5: קהל גדול, DEMO ושלט-ספה)
   מנוע קליקרים, תזמון חכם, תור קריינות מגוון (No-Repeat), שדרן AI ובועות שפריץ: public/js/clickers.js
   חושף את האובייקט הגלובלי: window.ClickerHub

   כולל:
   1. תזמון דינמי חכם לשאלות ולתשובות ארוכות (computeQuestionTimings) + סנכרון חו"ל/אולם
   2. תמיכה מלאה במצב יחידים / קהל גדול (עד 250 משתתפים!), מניעת Pre-Cache כבד מעל 20
      והגנת הצפת בועות הצבעה כשעשרות משתתפים לוחצים יחד
   3. קישורי שיתוף /play, /register ו-/remote + תמיכה ב-Multi-Room ו-Outbox Queue
   4. מעקב מצב הצצה מבוקר (DEMO – 3 שאלות) וקליטת פקודות שלט-הספה (REMOTE_CMD)
   ============================================================================ */

(function () {
    'use strict';

    const CIRCLE_RADIUS = 46;
    const CIRCLE_CIRCUMFERENCE = 2 * Math.PI * CIRCLE_RADIUS;
    const SIM_PHONE_PREFIX = '05999900';
    const SIM_LARGE_PHONE_PREFIX = '059998';

    const RTC_CONFIG = {
        iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun2.l.google.com:19302' }
        ]
    };

    const SPLASH_PARTICLE_COUNT = 14;
    const SPLASH_ZONE_COUNT = 16;

    // סוגי הודעות קריטיות שנשמרות ב-Outbox Queue בעת קפיצת Wi-Fi ונשלחות מיד עם החזרה
    const QUEUEABLE_WS_TYPES = new Set([
        'SYNC_GAME_STATE',
        'START_READING',
        'START_ROUND',
        'STOP_ROUND',
        'REVEAL_RESULT',
        'SHOW_PAUSED',
        'PAUSE_ROUND',
        'MAP_PHONE_QUICK',
        'UNMAP_PHONE_QUICK'
    ]);
    const DEDUPE_OUTBOX_TYPES = new Set(['SYNC_GAME_STATE', 'SHOW_PAUSED', 'PAUSE_ROUND']);
    const MAX_OUTBOX_SIZE = 25;

    // =========================================================================
    // 1. מצב פנימי של הקליקרים, הלובי, הבועות, הווידאו וה-Outbox (v4.0)
    // =========================================================================
    const state = {
        ws: null,
        wsConnected: false,
        roomCode: '',
        reconnectTimer: null,
        reconnectAttempts: 0,
        outboxQueue: [],
        heartbeatTimer: null,
        isInitialized: false,

        phase: 'idle', // idle | golden_alert | reading | answering | revealed | buzzer_waiting | buzzer_locked
        paused: false,
        globalFrozen: false,
        modalAutoPaused: false,
        roundId: null,
        currentQuestion: null,
        currentMeta: {},
        currentTimings: null,
        answerStartTime: 0,
        lastTickAt: 0,
        phaseRemainingMs: 0,
        phaseTotalMs: 0,
        lastTickSecond: -1,
        urgentTriggered: false,
        urgentVoiceTriggered: false,
        hurryVoiceTriggered: false,
        allLockedPending: false,
        revealedOptionsSet: new Set(),
        varietyQuestionCounter: 0,
        lastLeaderDramaQuestion: -10,
        lastAiCommentaryQuestion: -10,
        aiPrecacheRequestedRoom: '',

        onlinePlayers: [],
        lobby: null,

        votes: new Map(),
        lastRevealSummary: null,
        buzzerWinner: null,

        preRevealHouseBackup: null,
        preRevealFastestBackup: null,

        zoneBusyUntil: new Array(SPLASH_ZONE_COUNT).fill(0),
        lastZoneByHouse: {},
        lastUsedZone: -1,
        lastDuplicateSfxAt: 0,
        lastSplashBubbleAt: 0,

        stopwatchTimer: null,
        autoAdvanceTimer: null,
        autoAdvanceSec: 0,
        goldenAlertTimer: null,
        allLockedTimer: null,
        roastBannerTimer: null,

        video: {
            pipOpen: false,
            expanded: false,
            talkMode: false,
            broadcasting: false,
            localStream: null,
            camEnabled: true,
            micEnabled: false,
            speakerMuted: false,
            peers: new Map()
        },

        callbacks: {
            onPhaseChange: null,
            onVotesChanged: null,
            onReveal: null,
            onAutoAdvance: null,
            onBuzzerWin: null
        }
    };

    // =========================================================================
    // 2. כלי עזר פנימיים
    // =========================================================================
    function getData() {
        return window.GameData || null;
    }

    function getAudio() {
        return window.AudioFX || null;
    }

    function getViews() {
        return window.GameViews || null;
    }

    function getApp() {
        return window.GameApp || null;
    }

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function showToast(msg) {
        try {
            const app = getApp();
            if (app && typeof app.showToast === 'function') {
                app.showToast(msg);
                return;
            }
            const el = document.getElementById('appToast');
            if (!el) return;
            el.textContent = msg;
            el.classList.remove('hidden');
            setTimeout(() => el.classList.add('hidden'), 2800);
        } catch (err) {}
    }

    function setStudioMood(mood) {
        if (!document || !document.body) return;
        const moods = ['mood-lobby', 'mood-reading', 'mood-answering', 'mood-urgent', 'mood-golden', 'mood-reveal'];
        document.body.classList.remove(...moods);
        if (mood) {
            document.body.classList.add(mood.startsWith('mood-') ? mood : `mood-${mood}`);
        }
    }

    function getServerUrl() {
        const data = getData();
        if (data && data.getSettings) {
            return (data.getSettings().serverUrl || 'https://hanukkah-clickers.onrender.com').trim();
        }
        return 'https://hanukkah-clickers.onrender.com';
    }

    function detectRoomCodeFromUrl() {
        try {
            const pathMatch = /^\/(?:studio|app)\/([0-9A-Za-z_-]{2,12})\/?$/.exec(window.location.pathname || '');
            if (pathMatch && pathMatch[1]) {
                return pathMatch[1].trim();
            }
            const params = new URLSearchParams(window.location.search || '');
            const raw = (params.get('room') || params.get('roomCode') || '').replace(/[^0-9A-Za-z_-]/g, '').trim();
            if (raw) return raw.slice(0, 12);
            const data = getData();
            if (data && data.ACTIVE_ROOM_CODE) return String(data.ACTIVE_ROOM_CODE);
            return '';
        } catch (err) {
            return '';
        }
    }

    function getRoomCode() {
        const data = getData();
        return state.roomCode || (data && data.ACTIVE_ROOM_CODE) || 'DEMO';
    }

    function isPrivateHanukkahRoom() {
        const data = getData();
        if (!data) return false;
        const s = data.getSettings ? data.getSettings() : {};
        return Boolean(data.IS_PRIVATE_HOME_ROOM && !s.commercialMode);
    }

    function buildWsUrl(httpUrl) {
        let clean = String(httpUrl || '').trim().replace(/\/+$/, '');
        if (!clean) clean = 'https://hanukkah-clickers.onrender.com';
        let wsBase = clean;
        if (clean.startsWith('https://')) wsBase = clean.replace('https://', 'wss://');
        else if (clean.startsWith('http://')) wsBase = clean.replace('http://', 'ws://');
        else if (!clean.startsWith('ws://') && !clean.startsWith('wss://')) wsBase = 'wss://' + clean;

        let authTok = '';
        try { authTok = localStorage.getItem('or_haerua_auth_token_v5') || ''; } catch (e) {}
        const qs = new URLSearchParams();
        if (state.roomCode) qs.set('room', state.roomCode);
        if (authTok) qs.set('token', authTok);
        const qStr = qs.toString();
        return qStr ? `${wsBase}/?${qStr}` : wsBase;
    }

    function makeSimPhoneForHouse(houseId) {
        const id = Number(houseId);
        if (id >= 1 && id <= 99) {
            return SIM_PHONE_PREFIX + String(id).padStart(2, '0');
        }
        return SIM_LARGE_PHONE_PREFIX + String(id).padStart(4, '0');
    }

    function resolveHouse(rawPhone, explicitHouseId) {
        const data = getData();
        if (!data) return null;

        if (explicitHouseId) {
            const byId = data.getHouseById(explicitHouseId);
            if (byId) return byId;
        }

        const clean = data.normalizePhone(rawPhone);
        if (!clean) return null;

        if (clean.startsWith(SIM_PHONE_PREFIX) && clean.length === 10) {
            const simId = parseInt(clean.slice(-2), 10);
            const simHouse = data.getHouseById(simId);
            if (simHouse) return simHouse;
        }

        if (clean.startsWith(SIM_LARGE_PHONE_PREFIX) && clean.length === 10) {
            const simId = parseInt(clean.slice(-4), 10);
            const simHouse = data.getHouseById(simId);
            if (simHouse) return simHouse;
        }

        return data.findHouseByPhone(clean);
    }

    function isTimerPaused() {
        return Boolean(state.paused || state.globalFrozen);
    }

    /**
     * שליפה בטוחה משק הערבוב ללא חזרה (No-Repeat Bag) ב-audio.js עם נפילה נקייה לגיבוי
     */
    function pickVarietyClip(audio, bagKey, fallbackKeys = []) {
        if (!audio) return '';
        if (typeof audio.pickNoRepeatClip === 'function') {
            return audio.pickNoRepeatClip(bagKey, fallbackKeys);
        }
        if (Array.isArray(fallbackKeys) && fallbackKeys.length > 0 && typeof audio.pickRandomHostKey === 'function') {
            return audio.pickRandomHostKey(fallbackKeys);
        }
        return Array.isArray(fallbackKeys) && fallbackKeys.length > 0 ? fallbackKeys[0] : '';
    }

    // =========================================================================
    // 2B. באנר עקיצת AI הומוריסטית חיה (#aiRoastBanner)
    // =========================================================================
    function showAiRoastBanner(roastInfo, autoHideMs = 0) {
        if (!roastInfo) return;
        const banner = document.getElementById('aiRoastBanner');
        const iconEl = document.getElementById('aiRoastIcon');
        const titleEl = document.getElementById('aiRoastTitle');
        const textEl = document.getElementById('aiRoastText');
        if (!banner) return;

        if (state.roastBannerTimer) {
            clearTimeout(state.roastBannerTimer);
            state.roastBannerTimer = null;
        }

        if (iconEl) iconEl.textContent = `${roastInfo.houseIcon || '😈'}🎙️`;
        if (titleEl) titleEl.textContent = `😈 עקיצת המנחה לבית ${roastInfo.houseShortName || roastInfo.houseName || ''} • בצחוק!`;
        if (textEl) textEl.textContent = roastInfo.text || '';

        banner.classList.remove('hidden');

        const audio = getAudio();
        if (audio) audio.playSfx('roast');

        if (autoHideMs > 0) {
            state.roastBannerTimer = setTimeout(() => {
                hideAiRoastBanner();
            }, autoHideMs);
        }
    }

    function hideAiRoastBanner() {
        if (state.roastBannerTimer) {
            clearTimeout(state.roastBannerTimer);
            state.roastBannerTimer = null;
        }
        const banner = document.getElementById('aiRoastBanner');
        if (banner) {
            banner.classList.add('hidden');
        }
    }

    function showAiCommentaryBanner(text, subtitle = '🤖 שדרן ה-AI החי • פרשנות בזמן אמת', autoHideMs = 4800) {
        const cleanText = String(text || '').trim();
        if (!cleanText) return;
        const banner = document.getElementById('aiRoastBanner');
        const iconEl = document.getElementById('aiRoastIcon');
        const titleEl = document.getElementById('aiRoastTitle');
        const textEl = document.getElementById('aiRoastText');
        if (!banner) return;

        if (state.roastBannerTimer) {
            clearTimeout(state.roastBannerTimer);
            state.roastBannerTimer = null;
        }

        if (iconEl) iconEl.textContent = '🤖🎙️';
        if (titleEl) titleEl.textContent = subtitle;
        if (textEl) textEl.textContent = cleanText;

        banner.classList.remove('hidden');

        if (autoHideMs > 0) {
            state.roastBannerTimer = setTimeout(() => {
                hideAiRoastBanner();
            }, autoHideMs);
        }
    }

    function precacheRoomNamesIfNeeded(force = false) {
        const audio = getAudio();
        const data = getData();
        if (!audio || !data || typeof audio.precacheRoomNames !== 'function') return;
        if (typeof audio.isHybridAiHostEnabled === 'function' && !audio.isHybridAiHostEnabled()) return;

        const roomCode = getRoomCode();
        if (!force && state.aiPrecacheRequestedRoom === roomCode) return;

        const branding = typeof data.getEventBranding === 'function' ? data.getEventBranding() : null;
        const isCommercial = Boolean(branding && branding.commercialMode);
        const houses = data.getHouses();

        // v5.0: מעל 20 שחקנים או במצב יחידים לא מריצים Pre-Cache כבד לכל השמות – עוברים להכרזות AI חיות למנצחים!
        if ((typeof data.isIndividualsMode === 'function' && data.isIndividualsMode()) || houses.length > 20) {
            return;
        }

        // בחדר הראשי של משפחת תורג׳מן יש 30 הקלטות אולפן קבועות; בחדרים מסחריים מכינים שמות AI ברקע!
        if (!force && !isCommercial && roomCode === '2026') {
            if (typeof audio.refreshAiStatus === 'function') {
                audio.refreshAiStatus(roomCode);
            }
            return;
        }

        state.aiPrecacheRequestedRoom = roomCode;
        audio.precacheRoomNames(roomCode, houses, branding ? branding.eventTitle : '');
    }

    function triggerLiveAiCommentary(payload = {}, options = {}) {
        const audio = getAudio();
        const data = getData();
        if (!audio || typeof fetch !== 'function') return Promise.resolve(null);
        if (!options.force && typeof audio.isHybridAiHostEnabled === 'function' && !audio.isHybridAiHostEnabled()) {
            return Promise.resolve(null);
        }

        const branding = data && typeof data.getEventBranding === 'function' ? data.getEventBranding() : null;
        const reqBody = Object.assign({
            roomCode: getRoomCode(),
            eventTitle: branding ? branding.eventTitle : 'ערב הטריוויה',
            withVoice: true
        }, payload || {});

        return fetch('/api/ai/live-commentary', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(reqBody)
        })
            .then((res) => (res.ok ? res.json() : null))
            .then((json) => {
                if (!json || !json.ok || !json.text) return null;
                const label = json.hasVoice
                    ? '🤖🎙️ שדרן ה-AI החי • פרשנות בזמן אמת'
                    : '🤖 שדרן ה-AI החי • הערת ביניים';

                if (json.hasVoice && json.audioUrl && typeof audio.playAiCommentaryClip === 'function') {
                    audio.playAiCommentaryClip(json.audioUrl, {
                        interrupt: options.interrupt === true,
                        visualFallbackMs: 4200,
                        onStart: () => showAiCommentaryBanner(json.text, label, 0),
                        onEnd: () => hideAiRoastBanner()
                    });
                } else {
                    showAiCommentaryBanner(json.text, label, 4600);
                }
                return json;
            })
            .catch(() => null);
    }

    // =========================================================================
    // 3. בועות הצבעה "משפריצות" באקראיות ל-2.0 שנ׳ ב-16 אזורי שוליים בטוחים
    // =========================================================================
    function pickRandomSafeSplashZone(houseId) {
        const now = Date.now();
        const prevHouseZone = state.lastZoneByHouse[houseId];

        let candidates = [];
        for (let z = 0; z < SPLASH_ZONE_COUNT; z++) {
            if (state.zoneBusyUntil[z] <= now && z !== prevHouseZone && z !== state.lastUsedZone) {
                candidates.push(z);
            }
        }

        if (candidates.length === 0) {
            for (let z = 0; z < SPLASH_ZONE_COUNT; z++) {
                if (state.zoneBusyUntil[z] <= now && z !== prevHouseZone) {
                    candidates.push(z);
                }
            }
        }

        let chosen = 0;
        if (candidates.length > 0) {
            chosen = candidates[Math.floor(Math.random() * candidates.length)];
        } else {
            let oldestIdx = 0;
            for (let z = 1; z < SPLASH_ZONE_COUNT; z++) {
                if (state.zoneBusyUntil[z] < state.zoneBusyUntil[oldestIdx]) oldestIdx = z;
            }
            chosen = oldestIdx;
        }

        state.zoneBusyUntil[chosen] = now + 2100;
        state.lastZoneByHouse[houseId] = chosen;
        state.lastUsedZone = chosen;
        return chosen;
    }

    function spawnVoteBubble(voteEntry) {
        const layer = document.getElementById('splashBubblesLayer');
        if (!layer || !voteEntry) return;

        // v5.0: הגנת עומס לקהל גדול (20–250 משתתפים) – ריווח עדין למניעת הצפת DOM
        const data = getData();
        const isLargeCrowd = Boolean(data && (data.getHouses().length > 20 || (typeof data.isIndividualsMode === 'function' && data.isIndividualsMode())));
        if (isLargeCrowd) {
            const now = Date.now();
            if (now - state.lastSplashBubbleAt < 240) return;
            state.lastSplashBubbleAt = now;
        }

        const zoneIdx = pickRandomSafeSplashZone(voteEntry.houseId);
        const houseColor = voteEntry.houseColor || '#fbbf24';

        const jitterX = Math.round((Math.random() - 0.5) * 16);
        const jitterY = Math.round((Math.random() - 0.5) * 18);
        const rotDeg = ((Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 5.2)).toFixed(1);

        const ms = Number(voteEntry.elapsedMs || 0);
        const speedTag = ms > 0 && ms < 2000
            ? '⚡ טיל בליסטי!'
            : ms > 0 && ms < 4500
                ? '🔥 נעל מהר!'
                : '🔒 ננעל!';

        const palette = [houseColor, '#fef08a', '#38bdf8', '#ffffff', '#f472b6'];
        const particlesHtml = Array.from({ length: SPLASH_PARTICLE_COUNT }, (_, idx) => {
            const baseAngle = (360 / SPLASH_PARTICLE_COUNT) * idx + (Math.random() - 0.5) * 18;
            const rad = (baseAngle * Math.PI) / 180;
            const dist = 48 + Math.round(Math.random() * 40);
            const dx = Math.round(Math.cos(rad) * dist);
            const dy = Math.round(Math.sin(rad) * dist);
            const isStar = idx % 3 === 0;
            const pSize = 6 + Math.round(Math.random() * 6);
            const pDur = (0.65 + Math.random() * 0.35).toFixed(2);
            const pColor = palette[idx % palette.length];
            return `<span class="splash-particle ${isStar ? 'splash-star' : ''}" style="--dx:${dx}px; --dy:${dy}px; --p-color:${pColor}; --p-size:${pSize}px; --p-dur:${pDur}s;"></span>`;
        }).join('');

        const overseasTag = voteEntry.source === 'web'
            ? '<span class="px-1 py-0.2 rounded bg-cyan-400/25 border border-cyan-300/60 text-cyan-200 text-[9px] font-black">✈️</span>'
            : '';

        const anchor = document.createElement('div');
        anchor.className = `splash-anchor splash-zone-${zoneIdx}`;
        anchor.style.setProperty('--jx', `${jitterX}px`);
        anchor.style.setProperty('--jy', `${jitterY}px`);
        anchor.innerHTML = `
            <div class="splash-bubble-card" style="--splash-color:${houseColor}; --splash-glow:${houseColor}99; --splash-rot:${rotDeg}deg;">
                <span class="splash-ring"></span>
                <span class="splash-ring-outer"></span>
                ${particlesHtml}
                <div class="relative z-10 flex items-center justify-between gap-1.5">
                    <div class="flex items-center gap-1.5 min-w-0">
                        <span class="text-2xl shrink-0 drop-shadow">${voteEntry.houseIcon}</span>
                        <div class="min-w-0 leading-tight">
                            <div class="font-display font-black text-xs sm:text-sm text-white truncate">${escapeHtml(voteEntry.houseShortName)}</div>
                            <div class="flex items-center gap-1 text-[10px] font-black text-emerald-300">
                                <span>${speedTag}</span>
                                ${overseasTag}
                            </div>
                        </div>
                    </div>
                    <span class="px-1.5 py-0.5 rounded-lg bg-black/75 border border-amber-300/60 font-display font-black text-[11px] text-yellow-200 shrink-0">
                        ${escapeHtml(voteEntry.elapsedSec)}s
                    </span>
                </div>
            </div>
        `;

        layer.appendChild(anchor);

        setTimeout(() => {
            if (anchor.parentNode) {
                anchor.parentNode.removeChild(anchor);
            }
        }, 2100);
    }

    function appendCheerNotice(html, extraClass = '', durationMs = 4500) {
        const container = document.getElementById('overseasCheerLayer');
        if (!container) return;

        while (container.children.length >= 4) {
            container.removeChild(container.firstElementChild);
        }

        const item = document.createElement('div');
        item.className = `cheer-bubble-item ${extraClass}`.trim();
        item.innerHTML = html;
        container.appendChild(item);

        setTimeout(() => {
            item.classList.add('cheer-bubble-leaving');
        }, Math.max(400, durationMs - 360));

        setTimeout(() => {
            if (item.parentNode) item.parentNode.removeChild(item);
        }, durationMs + 50);
    }

    function spawnDuplicateBubble(houseName, houseIcon) {
        appendCheerNotice(`
            <div class="flex items-center gap-2">
                <span class="text-lg shrink-0">${houseIcon || '🔒'}</span>
                <div class="min-w-0 leading-tight">
                    <div class="font-display font-black text-xs text-slate-200 truncate">${escapeHtml(houseName || 'הבית')} כבר ננעל!</div>
                    <div class="text-[10px] font-bold text-slate-400">בן/בת הזוג כבר נעלו לבית • ההקשה הראשונה קובעת 🔒</div>
                </div>
            </div>
        `, 'cheer-bubble-dup', 2400);
    }

    function playDuplicateSfxThrottled() {
        const now = Date.now();
        if (now - state.lastDuplicateSfxAt < 600) return;
        state.lastDuplicateSfxAt = now;
        const audio = getAudio();
        if (audio) audio.playSfx('duplicate');
    }

    function spawnOverseasCheerBubble(msg) {
        appendCheerNotice(`
            <div class="flex items-center gap-2.5">
                <span class="text-3xl shrink-0 animate-bounce">${escapeHtml(msg.emoji || '✈️👏')}</span>
                <div class="min-w-0 leading-tight">
                    <div class="text-[10px] font-black text-cyan-300">✈️ ד״ש חי מחו״ל • ${escapeHtml(msg.houseName || '')}</div>
                    <div class="font-display font-black text-sm text-white leading-snug">${escapeHtml(msg.message || 'מחיאות כפיים סוערות!')}</div>
                </div>
            </div>
        `, '', 4800);
    }

    function clearVoteBubbles() {
        const layer = document.getElementById('splashBubblesLayer');
        if (layer) layer.innerHTML = '';
        state.zoneBusyUntil.fill(0);
    }

    // =========================================================================
    // 4. מנוע וידאו ושמע דו-כיווני מובנה מול חו"ל (WebRTC)
    // =========================================================================
    function updateVideoControlsUI() {
        const pip = document.getElementById('overseasVideoPip');
        const statusDot = document.getElementById('pipStatusDot');
        const statusTxt = document.getElementById('pipVideoStatus');
        const headerDot = document.getElementById('videoHeaderDot');
        const startStopBtn = document.getElementById('pipStartStopBtn');
        const camBtn = document.getElementById('pipSalonCamBtn');
        const micBtn = document.getElementById('pipSalonMicBtn');
        const spkBtn = document.getElementById('pipSalonSpkBtn');
        const talkBtn = document.getElementById('pipTalkModeBtn');
        const localOff = document.getElementById('pipLocalOffTag');
        const noRemote = document.getElementById('pipNoRemoteMsg');
        const meetBtn = document.getElementById('pipMeetFallbackBtn');

        const data = getData();
        const meetUrl = (data && data.getSettings().meetFallbackUrl) || '';
        if (meetBtn) {
            if (meetUrl) {
                meetBtn.href = meetUrl;
                meetBtn.classList.remove('hidden');
            } else {
                meetBtn.classList.add('hidden');
            }
        }

        if (pip) {
            pip.classList.toggle('hidden', !state.video.pipOpen);
            pip.classList.toggle('flex', state.video.pipOpen);
            pip.classList.toggle('video-pip-expanded', state.video.expanded);
        }

        const remoteCount = state.video.peers.size;
        if (noRemote) {
            noRemote.classList.toggle('hidden', remoteCount > 0);
        }

        if (headerDot) {
            headerDot.className = state.video.broadcasting
                ? 'w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]'
                : remoteCount > 0
                    ? 'w-2 h-2 rounded-full bg-cyan-400 animate-pulse'
                    : 'w-2 h-2 rounded-full bg-slate-500';
        }

        if (statusDot) {
            statusDot.className = state.video.broadcasting && remoteCount > 0
                ? 'w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399] shrink-0'
                : state.video.broadcasting
                    ? 'w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse shrink-0'
                    : 'w-2.5 h-2.5 rounded-full bg-amber-400 shrink-0';
        }

        if (statusTxt) {
            if (!state.video.broadcasting) {
                statusTxt.textContent = 'לחץ "📡 הפעל שידור סלון" לחיבור מצלמה';
            } else if (remoteCount > 0) {
                statusTxt.textContent = `מחובר בשידור חי ל-${remoteCount} אחים מחו״ל!`;
            } else {
                statusTxt.textContent = 'מצלמת הסלון משדרת – ממתין לאחים ב-/play...';
            }
        }

        if (startStopBtn) {
            startStopBtn.textContent = state.video.broadcasting ? '⏹️ כבה שידור סלון' : '📡 הפעל שידור סלון';
            startStopBtn.className = state.video.broadcasting
                ? 'px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-black text-[11px] shadow transition'
                : 'px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] shadow transition';
        }

        const hasVideo = Boolean(state.video.localStream && state.video.localStream.getVideoTracks().length > 0 && state.video.camEnabled);
        const hasAudio = Boolean(state.video.localStream && state.video.localStream.getAudioTracks().length > 0 && state.video.micEnabled);

        if (localOff) {
            localOff.classList.toggle('hidden', hasVideo);
        }

        if (camBtn) {
            camBtn.textContent = hasVideo ? '📹' : '📹✕';
            camBtn.className = hasVideo
                ? 'px-2 py-1.5 rounded-lg bg-emerald-500/25 border border-emerald-400 text-emerald-200 font-black text-[11px] transition'
                : 'px-2 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-slate-400 font-black text-[11px] transition';
        }

        if (micBtn) {
            micBtn.textContent = hasAudio ? '🎤' : '🔇';
            micBtn.className = hasAudio
                ? 'px-2 py-1.5 rounded-lg bg-emerald-500/25 border border-emerald-400 text-emerald-200 font-black text-[11px] transition'
                : 'px-2 py-1.5 rounded-lg bg-slate-800 border border-rose-500/50 text-rose-300 font-black text-[11px] transition';
        }

        if (spkBtn) {
            spkBtn.textContent = state.video.speakerMuted ? '🔇' : '🔊';
            spkBtn.className = state.video.speakerMuted
                ? 'px-2 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-slate-400 font-black text-[11px] transition'
                : 'px-2 py-1.5 rounded-lg bg-amber-500/25 border border-amber-400 text-amber-200 font-black text-[11px] transition';
        }

        if (talkBtn) {
            talkBtn.textContent = state.video.talkMode ? '🔙 חזור למשחק' : '🎤 דבר עם חו״ל';
            talkBtn.className = state.video.talkMode
                ? 'px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[11px] shadow animate-pulse transition'
                : 'px-2.5 py-1 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-black text-[11px] shadow transition';
        }
    }

    function renderRemoteVideoTiles() {
        const grid = document.getElementById('pipRemoteVideosGrid');
        if (!grid) return;

        const peerEntries = Array.from(state.video.peers.entries());
        grid.className = peerEntries.length > 1
            ? 'w-full h-full grid grid-cols-2 gap-1 p-1'
            : 'w-full h-full grid grid-cols-1 gap-1 p-1';

        Array.from(grid.children).forEach((child) => {
            const pid = child.getAttribute('data-peer-id');
            if (!state.video.peers.has(pid)) {
                grid.removeChild(child);
            }
        });

        peerEntries.forEach(([peerId, entry]) => {
            let tile = document.getElementById(`remoteTile_${peerId}`);
            if (!tile) {
                tile = document.createElement('div');
                tile.id = `remoteTile_${peerId}`;
                tile.setAttribute('data-peer-id', peerId);
                tile.className = 'relative w-full h-full min-h-[160px] rounded-xl overflow-hidden bg-slate-950 border border-cyan-400/40 flex items-center justify-center';
                tile.innerHTML = `
                    <video id="remoteVid_${peerId}" autoplay playsinline class="w-full h-full object-cover"></video>
                    <div class="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-lg bg-black/75 border border-cyan-400/50 text-[11px] font-black text-cyan-100">
                        ${(entry.info && entry.info.houseIcon) || '✈️'} ${escapeHtml((entry.info && (entry.info.houseShortName || entry.info.houseName)) || 'אח מחו״ל')}
                    </div>
                `;
                grid.appendChild(tile);
            }

            const vidEl = document.getElementById(`remoteVid_${peerId}`);
            if (vidEl && entry.stream) {
                if (vidEl.srcObject !== entry.stream) {
                    vidEl.srcObject = entry.stream;
                }
                vidEl.muted = state.video.speakerMuted;
                vidEl.play().catch(() => {});
            }
        });

        updateVideoControlsUI();
    }

    function removeRtcPeer(peerId) {
        const entry = state.video.peers.get(peerId);
        if (entry && entry.pc) {
            try {
                entry.pc.ontrack = null;
                entry.pc.onicecandidate = null;
                entry.pc.close();
            } catch (e) {}
        }
        state.video.peers.delete(peerId);
        renderRemoteVideoTiles();
    }

    async function initiateOfferToPeer(peerInfo) {
        if (!state.video.broadcasting || !peerInfo || !peerInfo.peerId) return;
        const peerId = peerInfo.peerId;

        if (state.video.peers.has(peerId)) {
            removeRtcPeer(peerId);
        }

        try {
            const pc = new RTCPeerConnection(RTC_CONFIG);
            const entry = {
                pc,
                info: peerInfo,
                pendingIce: [],
                stream: null
            };
            state.video.peers.set(peerId, entry);

            if (state.video.localStream) {
                state.video.localStream.getTracks().forEach((track) => {
                    pc.addTrack(track, state.video.localStream);
                });
            } else {
                try {
                    pc.addTransceiver('video', { direction: 'recvonly' });
                    pc.addTransceiver('audio', { direction: 'recvonly' });
                } catch (e) {}
            }

            pc.onicecandidate = (e) => {
                if (e.candidate) {
                    sendWs({
                        type: 'RTC_ICE',
                        targetId: peerId,
                        candidate: e.candidate
                    });
                }
            };

            pc.ontrack = (e) => {
                if (e.streams && e.streams[0]) {
                    entry.stream = e.streams[0];
                    renderRemoteVideoTiles();
                }
            };

            pc.onconnectionstatechange = () => {
                if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
                    removeRtcPeer(peerId);
                }
            };

            const offer = await pc.createOffer({
                offerToReceiveAudio: true,
                offerToReceiveVideo: true
            });
            await pc.setLocalDescription(offer);

            sendWs({
                type: 'RTC_OFFER',
                targetId: peerId,
                sdp: pc.localDescription
            });

            renderRemoteVideoTiles();
        } catch (err) {
            console.error('Salon WebRTC offer error:', err);
        }
    }

    async function handleRtcAnswer(fromId, sdp) {
        const entry = state.video.peers.get(fromId);
        if (!entry || !entry.pc) return;
        try {
            await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
            while (entry.pendingIce.length > 0) {
                const cand = entry.pendingIce.shift();
                try {
                    await entry.pc.addIceCandidate(new RTCIceCandidate(cand));
                } catch (e) {}
            }
        } catch (err) {
            console.error('Salon WebRTC answer error:', err);
        }
    }

    async function handleRtcIce(fromId, candidate) {
        const entry = state.video.peers.get(fromId);
        if (!entry || !entry.pc || !candidate) return;
        if (entry.pc.remoteDescription) {
            try {
                await entry.pc.addIceCandidate(new RTCIceCandidate(candidate));
            } catch (e) {}
        } else {
            entry.pendingIce.push(candidate);
        }
    }

    async function startSalonBroadcast(enableMicImmediately = false) {
        if (state.video.broadcasting) return true;

        let stream = null;
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    video: { width: { ideal: 640 }, height: { ideal: 480 } },
                    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
                });
            } catch (errVid) {
                try {
                    stream = await navigator.mediaDevices.getUserMedia({
                        video: false,
                        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
                    });
                    showToast('🎤 מצלמת סלון לא נמצאה – משדר בשמע בלבד');
                } catch (errAud) {
                    showToast('📺 מצלמה/מיקרופון חסומים – מתחבר לצפייה ושמע מהאחים בחו״ל');
                }
            }
        }

        state.video.localStream = stream;
        state.video.broadcasting = true;
        state.video.camEnabled = Boolean(stream && stream.getVideoTracks().length > 0);
        state.video.micEnabled = Boolean(enableMicImmediately && stream && stream.getAudioTracks().length > 0);

        if (stream) {
            stream.getAudioTracks().forEach((t) => { t.enabled = state.video.micEnabled; });
            stream.getVideoTracks().forEach((t) => { t.enabled = state.video.camEnabled; });
        }

        const localVid = document.getElementById('pipLocalSalonVideo');
        if (localVid) localVid.srcObject = stream || null;

        sendWs({
            type: 'RTC_JOIN',
            videoActive: state.video.camEnabled,
            micActive: state.video.micEnabled
        });

        updateVideoControlsUI();
        showToast('📡 שידור הווידאו מהסלון פעיל – האחים ב-/play רואים אתכם!');
        return true;
    }

    function stopSalonBroadcast() {
        if (!state.video.broadcasting) return;

        if (state.video.talkMode) {
            exitTalkWithOverseas();
        }

        state.video.broadcasting = false;
        Array.from(state.video.peers.keys()).forEach(removeRtcPeer);

        if (state.video.localStream) {
            state.video.localStream.getTracks().forEach((t) => {
                try { t.stop(); } catch (e) {}
            });
            state.video.localStream = null;
        }

        const localVid = document.getElementById('pipLocalSalonVideo');
        if (localVid) localVid.srcObject = null;

        sendWs({ type: 'RTC_LEAVE' });
        updateVideoControlsUI();
    }

    function toggleSalonBroadcast() {
        if (state.video.broadcasting) {
            stopSalonBroadcast();
        } else {
            startSalonBroadcast(false);
        }
    }

    function toggleVideoPip(forceOpen) {
        state.video.pipOpen = typeof forceOpen === 'boolean' ? forceOpen : !state.video.pipOpen;
        updateVideoControlsUI();
    }

    function closeVideoPip() {
        if (state.video.talkMode) {
            exitTalkWithOverseas();
        }
        state.video.pipOpen = false;
        state.video.expanded = false;
        updateVideoControlsUI();
    }

    function toggleVideoExpanded() {
        state.video.expanded = !state.video.expanded;
        updateVideoControlsUI();
    }

    function toggleSalonCamera() {
        if (!state.video.localStream) {
            startSalonBroadcast(false);
            return;
        }
        const tracks = state.video.localStream.getVideoTracks();
        if (!tracks.length) {
            showToast('📹 אין מצלמה מחוברת במחשב הסלון');
            return;
        }
        state.video.camEnabled = !state.video.camEnabled;
        tracks.forEach((t) => { t.enabled = state.video.camEnabled; });
        sendWs({ type: 'RTC_MEDIA_STATE', videoActive: state.video.camEnabled, micActive: state.video.micEnabled });
        updateVideoControlsUI();
    }

    function toggleSalonMic() {
        if (!state.video.localStream) {
            startSalonBroadcast(true);
            return;
        }
        const tracks = state.video.localStream.getAudioTracks();
        if (!tracks.length) {
            showToast('🎤 אין מיקרופון זמין במחשב הסלון');
            return;
        }
        state.video.micEnabled = !state.video.micEnabled;
        tracks.forEach((t) => { t.enabled = state.video.micEnabled; });
        sendWs({ type: 'RTC_MEDIA_STATE', videoActive: state.video.camEnabled, micActive: state.video.micEnabled });
        updateVideoControlsUI();
        showToast(state.video.micEnabled ? '🎤 מיקרופון הסלון פתוח לחו״ל!' : '🔇 מיקרופון הסלון מושתק');
    }

    function toggleSalonSpeaker() {
        state.video.speakerMuted = !state.video.speakerMuted;
        state.video.peers.forEach((_, peerId) => {
            const vidEl = document.getElementById(`remoteVid_${peerId}`);
            if (vidEl) {
                vidEl.muted = state.video.speakerMuted;
                if (!state.video.speakerMuted) vidEl.play().catch(() => {});
            }
        });
        updateVideoControlsUI();
    }

    async function toggleTalkWithOverseas() {
        if (state.video.talkMode) {
            exitTalkWithOverseas();
            return;
        }

        state.video.pipOpen = true;
        state.video.expanded = true;
        state.video.talkMode = true;
        state.video.speakerMuted = false;

        if (!state.video.broadcasting) {
            await startSalonBroadcast(true);
        } else if (state.video.localStream) {
            state.video.micEnabled = true;
            state.video.localStream.getAudioTracks().forEach((t) => { t.enabled = true; });
            sendWs({ type: 'RTC_MEDIA_STATE', videoActive: state.video.camEnabled, micActive: true });
        }

        state.video.peers.forEach((_, peerId) => {
            const vidEl = document.getElementById(`remoteVid_${peerId}`);
            if (vidEl) {
                vidEl.muted = false;
                vidEl.play().catch(() => {});
            }
        });

        const audio = getAudio();
        if (audio) audio.duckForVideoTalk(true);

        const app = getApp();
        if (app && typeof app.setGlobalFreeze === 'function') {
            app.setGlobalFreeze(true, 'שיחה חיה עם האחים בחו״ל 🎥');
        }

        sendWs({ type: 'RTC_TALK_MODE', active: true, message: '🎤 הסלון מדבר איתכם עכשיו בשידור חי!' });
        updateVideoControlsUI();
        showToast('🎤 שיחה חיה עם חו״ל! לחצו "🔙 חזור למשחק" בסיום');
    }

    function exitTalkWithOverseas() {
        state.video.talkMode = false;
        state.video.expanded = false;

        if (state.video.localStream) {
            state.video.micEnabled = false;
            state.video.localStream.getAudioTracks().forEach((t) => { t.enabled = false; });
            sendWs({ type: 'RTC_MEDIA_STATE', videoActive: state.video.camEnabled, micActive: false });
        }

        const audio = getAudio();
        if (audio) audio.duckForVideoTalk(false);

        const app = getApp();
        if (app && typeof app.setGlobalFreeze === 'function') {
            app.setGlobalFreeze(false);
        }

        sendWs({ type: 'RTC_TALK_MODE', active: false });
        updateVideoControlsUI();
    }

    // =========================================================================
    // 5. חיבור WebSocket, Heartbeat כל 20 שנ׳, לובי חי ומספרים חדשים
    // =========================================================================
    function updateLobbyHeaderAndModalUI() {
        const lobby = state.lobby;
        if (!lobby) return;

        const hdrCount = document.getElementById('headerLobbyCount');
        if (hdrCount) {
            hdrCount.textContent = `${lobby.connectedCount}/${lobby.totalHouses}`;
        }

        const unmappedSection = document.getElementById('unmappedCallersSection');
        const unmappedBox = document.getElementById('unmappedCallersBox');
        const unmapped = Array.isArray(lobby.unmappedCallers) ? lobby.unmappedCallers : [];
        const data = getData();
        const houses = data ? data.getHouses() : [];

        if (unmappedSection && unmappedBox) {
            if (unmapped.length === 0) {
                unmappedSection.classList.add('hidden');
            } else {
                unmappedSection.classList.remove('hidden');
                unmappedBox.innerHTML = unmapped.map((u, idx) => `
                    <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/65 border border-amber-400/35 px-3 py-2">
                        <div class="flex items-center gap-2">
                            <span class="w-2.5 h-2.5 rounded-full ${u.status === 'connected' ? 'bg-emerald-400' : 'bg-slate-500'}"></span>
                            <span dir="ltr" class="font-display font-black text-sm text-yellow-200">${escapeHtml(u.phone)}</span>
                            <span class="text-[11px] font-bold text-slate-400">${u.status === 'connected' ? 'על הקו כעת' : 'התקשר לאחרונה'}</span>
                        </div>
                        <div class="flex items-center gap-1.5">
                            <select id="quickMapSelect_modal_${idx}" class="px-2 py-1 rounded-lg bg-slate-900 border border-slate-600 text-xs font-bold text-white">
                                ${houses.map((h) => `<option value="${h.id}">${h.icon} ${escapeHtml(h.shortName)}</option>`).join('')}
                            </select>
                            <button onclick="ClickerHub.quickMapUnmappedPhone('${escapeHtml(u.phone)}', document.getElementById('quickMapSelect_modal_${idx}').value)"
                                    class="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs transition">
                                ✓ שייך
                            </button>
                        </div>
                    </div>
                `).join('');
            }
        }

        const views = getViews();
        if (views && typeof views.updateLobbyUI === 'function') {
            views.updateLobbyUI(lobby);
        }

        // עדכון חיוויי 🟢/⚪ בזמן אמת על תגיות הטלפון אם חלונית הקליקרים פתוחה ואינך מקליד כרגע
        const modal = document.getElementById('clickerModal');
        const isModalOpen = Boolean(modal && !modal.classList.contains('hidden'));
        const isTypingInMap = Boolean(
            document.activeElement &&
            document.activeElement.closest &&
            document.activeElement.closest('#phoneMappingList')
        );
        if (isModalOpen && !isTypingInMap) {
            renderPhoneMappingSection();
        }
    }

    function updateOverseasUI() {
        const count = state.onlinePlayers.length;

        const badgeText = document.getElementById('overseasPlayersCountText');
        if (badgeText) {
            badgeText.textContent = `חו״ל (${count})`;
        }

        const modalBadge = document.getElementById('overseasModalCountBadge');
        if (modalBadge) {
            modalBadge.textContent = `מחוברים כעת: ${count}`;
        }

        const listEl = document.getElementById('overseasPlayersList');
        if (listEl) {
            if (count === 0) {
                listEl.textContent = 'שלחו את הקישור או הברקוד לאחים בחו״ל – הם רואים את הסלון, מדברים איתכם ומשחקים בזמן אמת!';
            } else {
                listEl.innerHTML = `<div class="flex flex-wrap items-center gap-1.5">${state.onlinePlayers.map((p) => `
                    <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-cyan-950/90 border border-cyan-400/60 text-cyan-100 text-xs font-black">
                        <span>${p.houseIcon || '✈️'}</span>
                        <span>${escapeHtml(p.houseShortName || p.houseName)}</span>
                        ${p.rtcJoined ? '<span title="מחובר לווידאו חי">🎥</span>' : ''}
                    </span>
                `).join('')}</div>`;
            }
        }
    }

    function updateConnectionUI(status) {
        const dot = document.getElementById('clickerStatusDot');
        const modalStatus = document.getElementById('clickerModalStatus');

        if (status === 'connected') {
            if (dot) dot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]';
            if (modalStatus) {
                modalStatus.textContent = 'מחובר לשרת הענן ✅';
                modalStatus.className = 'px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/60 text-xs font-black text-emerald-200';
            }
        } else if (status === 'connecting') {
            if (dot) dot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse';
            if (modalStatus) {
                modalStatus.textContent = 'מתחבר לשרת... ⏳';
                modalStatus.className = 'px-3 py-1 rounded-full bg-slate-800 text-xs font-black text-amber-300';
            }
        } else {
            if (dot) dot.className = 'w-2.5 h-2.5 rounded-full bg-rose-500';
            if (modalStatus) {
                const pendingCount = state.outboxQueue.length;
                modalStatus.textContent = pendingCount > 0
                    ? `לא מחובר (ממתינות ${pendingCount} פעולות בתור) ⚠️`
                    : 'לא מחובר (מנסה להתחבר מחדש) ⚠️';
                modalStatus.className = 'px-3 py-1 rounded-full bg-rose-950/80 border border-rose-500/60 text-xs font-black text-rose-200';
            }
        }
    }

    function enqueueOutbox(payload) {
        if (!payload || !payload.type || !QUEUEABLE_WS_TYPES.has(payload.type)) return;
        if (DEDUPE_OUTBOX_TYPES.has(payload.type)) {
            state.outboxQueue = state.outboxQueue.filter((item) => item.type !== payload.type);
        }
        state.outboxQueue.push({
            ...payload,
            _queuedAt: Date.now()
        });
        if (state.outboxQueue.length > MAX_OUTBOX_SIZE) {
            state.outboxQueue.shift();
        }
        if (!state.wsConnected) {
            updateConnectionUI('offline');
        }
    }

    function flushOutboxQueue() {
        if (!state.ws || state.ws.readyState !== WebSocket.OPEN || state.outboxQueue.length === 0) {
            return;
        }
        const pending = state.outboxQueue.splice(0, state.outboxQueue.length);
        let sentCount = 0;
        pending.forEach((item) => {
            const cleanItem = { ...item };
            delete cleanItem._queuedAt;
            try {
                state.ws.send(JSON.stringify(cleanItem));
                sentCount += 1;
            } catch (err) {
                enqueueOutbox(cleanItem);
            }
        });
        if (sentCount > 0) {
            showToast(`✅ החיבור חזר — ${sentCount} עדכונים סונכרנו אוטומטית!`);
        }
    }

    function sendWs(payload, options = {}) {
        if (state.ws && state.ws.readyState === WebSocket.OPEN) {
            try {
                state.ws.send(JSON.stringify(payload));
                return true;
            } catch (err) {
                if (options.skipQueue !== true) enqueueOutbox(payload);
                return false;
            }
        }
        if (options.skipQueue !== true) {
            enqueueOutbox(payload);
        }
        return false;
    }

    function syncStateToServer(screenOverride = null, extraOptions = null) {
        const data = getData();
        if (!data) return;
        const settings = data.getSettings();
        const payload = {
            type: 'SYNC_GAME_STATE',
            roomCode: state.roomCode || undefined,
            participantMode: settings.participantMode || 'teams',
            pin: settings.familyPin || '2026',
            phoneNumber: settings.phoneNumber || '077-532-9536',
            phoneExt: settings.phoneExt || '7',
            meetFallbackUrl: settings.meetFallbackUrl || '',
            houses: data.getHouses()
        };
        if (screenOverride && typeof screenOverride === 'object') {
            payload.screen = screenOverride;
        }
        if (extraOptions && extraOptions.forceClearPhones === true) {
            payload.forceClearPhones = true;
        }
        sendWs(payload);
    }

    function createNewRoom(hostTitle = '') {
        sendWs({
            type: 'CREATE_ROOM',
            hostTitle: String(hostTitle || '').trim() || undefined
        }, { skipQueue: true });
    }

    function requestLobbyRefresh() {
        sendWs({ type: 'REQUEST_LOBBY' });
    }

    function quickMapUnmappedPhone(phone, houseId) {
        const data = getData();
        const hId = Number(houseId);
        if (!data || !phone || !hId) return;

        if (data.addPhoneToHouse(hId, phone)) {
            sendWs({ type: 'MAP_PHONE_QUICK', phone, houseId: hId });
            syncStateToServer();
            const house = data.getHouseById(hId);
            showToast(`✅ המספר ${phone} שויך לבית ${house ? house.shortName : hId}!`);
            renderPhoneMappingSection();
            requestLobbyRefresh();
        }
    }

    function addPhoneFromInput(houseId) {
        const data = getData();
        const hId = Number(houseId);
        const inp = document.getElementById(`phoneQuickAdd_${hId}`);
        if (!data || !hId || !inp) return;

        const rawVal = String(inp.value || '').trim();
        if (!rawVal) {
            inp.focus();
            return;
        }

        // מאפשר הדבקת מספר אחד או כמה מספרים מופרדים בפסיק/שורה (רווחים ומקפים בתוך מספר נשמרים!)
        const parts = rawVal.split(/[,;\r\n]+/).map((s) => s.trim()).filter(Boolean);
        let addedCount = 0;
        parts.forEach((part) => {
            const clean = data.normalizePhone(part);
            if (clean && clean.length >= 7 && data.addPhoneToHouse(hId, clean)) {
                sendWs({ type: 'MAP_PHONE_QUICK', phone: clean, houseId: hId });
                addedCount += 1;
            }
        });

        if (addedCount === 0) {
            showToast('⚠️ נא להזין מספר טלפון תקין (לפחות 7 ספרות)');
            inp.focus();
            return;
        }

        inp.value = '';
        syncStateToServer();
        const house = data.getHouseById(hId);
        showToast(`✅ נוספו ${addedCount} טלפונים לבית ${house ? house.shortName : hId} וסונכרנו לשרת!`);
        renderPhoneMappingSection();
        requestLobbyRefresh();
    }

    function removePhoneFromHouseQuick(houseId, rawPhone) {
        const data = getData();
        const hId = Number(houseId);
        if (!data || !hId || !rawPhone) return;

        const clean = data.normalizePhone(rawPhone);
        if (!data.removePhoneFromHouse(hId, clean)) return;

        sendWs({ type: 'UNMAP_PHONE_QUICK', phone: clean });
        const totalLeft = data.getHouses().reduce((sum, h) => sum + (Array.isArray(h.phones) ? h.phones.length : 0), 0);
        syncStateToServer(null, { forceClearPhones: totalLeft === 0 });
        showToast(`🗑️ המספר ${clean} הוסר בהצלחה`);
        renderPhoneMappingSection();
        requestLobbyRefresh();
    }

    function stopHeartbeat() {
        if (state.heartbeatTimer) {
            clearInterval(state.heartbeatTimer);
            state.heartbeatTimer = null;
        }
    }

    function startHeartbeat() {
        stopHeartbeat();
        state.heartbeatTimer = setInterval(() => {
            sendWs({ type: 'PING', clientSentAt: Date.now() });
        }, 20000);
    }

    function scheduleReconnect() {
        if (state.reconnectTimer) return;
        state.reconnectAttempts = Math.min(state.reconnectAttempts + 1, 6);
        const delayMs = Math.min(6000, 1500 + (state.reconnectAttempts - 1) * 900);
        state.reconnectTimer = setTimeout(() => {
            state.reconnectTimer = null;
            connect();
        }, delayMs);
    }

    function connect() {
        if (state.reconnectTimer) {
            clearTimeout(state.reconnectTimer);
            state.reconnectTimer = null;
        }
        stopHeartbeat();

        if (state.ws) {
            try {
                state.ws.onclose = null;
                state.ws.onerror = null;
                state.ws.onmessage = null;
                state.ws.close();
            } catch (err) {}
            state.ws = null;
        }

        const wsUrl = buildWsUrl(getServerUrl());
        updateConnectionUI('connecting');

        try {
            const ws = new WebSocket(wsUrl);
            state.ws = ws;

            ws.onopen = () => {
                state.wsConnected = true;
                state.reconnectAttempts = 0;
                updateConnectionUI('connected');
                sendWs({
                    type: 'REGISTER_PROJECTOR',
                    roomCode: state.roomCode || undefined
                }, { skipQueue: true });
                flushOutboxQueue();
                syncStateToServer();
                if (state.video.broadcasting) {
                    sendWs({
                        type: 'RTC_JOIN',
                        videoActive: state.video.camEnabled,
                        micActive: state.video.micEnabled
                    }, { skipQueue: true });
                }
                startHeartbeat();
            };

            ws.onmessage = (event) => {
                try {
                    const msg = JSON.parse(event.data);
                    handleServerMessage(msg);
                } catch (err) {}
            };

            ws.onerror = () => {
                state.wsConnected = false;
                updateConnectionUI('offline');
            };

            ws.onclose = () => {
                state.wsConnected = false;
                stopHeartbeat();
                updateConnectionUI('offline');
                scheduleReconnect();
            };
        } catch (err) {
            state.wsConnected = false;
            updateConnectionUI('offline');
            scheduleReconnect();
        }
    }

    function handleServerMessage(msg) {
        if (!msg || !msg.type) return;

        if (msg.type === 'AUTH_REQUIRED') {
            const app = getApp();
            if (app && typeof app.openProAuthOverlay === 'function') app.openProAuthOverlay();
            return;
        }

        if (msg.type === 'ROOM_CREATED' && msg.roomCode) {
            state.roomCode = String(msg.roomCode);
            if (msg.sync) {
                if (Array.isArray(msg.sync.onlinePlayers)) {
                    state.onlinePlayers = msg.sync.onlinePlayers;
                    updateOverseasUI();
                }
                if (msg.sync.lobby) {
                    state.lobby = msg.sync.lobby;
                    updateLobbyHeaderAndModalUI();
                }
            }
            showToast(`🏢 נפתח חדר משחק מבודד חדש #${state.roomCode}!`);
            precacheRoomNamesIfNeeded(true);
            renderModalContents();
            return;
        }

        if (msg.type === 'AI_NAMES_READY') {
            const audio = getAudio();
            if (audio && typeof audio.registerAiNameClips === 'function') {
                audio.registerAiNameClips(msg.roomCode || getRoomCode(), msg.availableKeys || [], 'ready');
            }
            if (Number(msg.newlyGenerated || 0) > 0) {
                showToast(`🤖 שדרן ה-AI הכין ${msg.cachedClips || msg.newlyGenerated} קליפי שמות לחדר!`);
            }
            return;
        }

        if (msg.type === 'EVENT_UNLOCKED') {
            const app = getApp();
            if (app && typeof app.handleEventUnlockedFromServer === 'function') {
                app.handleEventUnlockedFromServer(msg);
            }
            return;
        }

        if (msg.type === 'EVENT_LOCKED') {
            const app = getApp();
            if (app && typeof app.handleEventLockedFromServer === 'function') {
                app.handleEventLockedFromServer(msg);
            }
            return;
        }

        if (msg.type === 'SYNC_STATE') {
            const data = getData();
            const app = getApp();
            if (msg.roomCode) {
                state.roomCode = String(msg.roomCode);
            }
            if (data && typeof data.setRoomAccessState === 'function') {
                data.setRoomAccessState({
                    roomCode: msg.roomCode,
                    paid: msg.paid,
                    previewOnly: msg.previewOnly,
                    maxPreviewQuestions: msg.maxPreviewQuestions,
                    participantMode: msg.participantMode,
                    hostTitle: msg.hostTitle,
                    eventPreset: msg.eventPreset
                });
            }
            if (
                data &&
                Array.isArray(msg.houses) &&
                (msg.participantMode === 'individuals' || (typeof data.isIndividualsMode === 'function' && data.isIndividualsMode())) &&
                typeof data.syncIndividualPlayersFromServer === 'function'
            ) {
                data.syncIndividualPlayersFromServer(msg.houses);
                if (app && typeof app.renderScoreboard === 'function') app.renderScoreboard();
            }
            if (Array.isArray(msg.onlinePlayers)) {
                state.onlinePlayers = msg.onlinePlayers;
                updateOverseasUI();
            }
            if (msg.lobby) {
                state.lobby = msg.lobby;
                updateLobbyHeaderAndModalUI();
            }
            if (app && typeof app.syncEventBrandingUI === 'function') {
                app.syncEventBrandingUI();
            }
            precacheRoomNamesIfNeeded(false);
            return;
        }

        if (msg.type === 'VOTE_RECEIVED' && msg.vote) {
            processIncomingVote(
                msg.vote.phone,
                msg.vote.rawDigit || msg.vote.answer,
                msg.vote.elapsedMs,
                msg.vote.houseId || null,
                msg.vote.source || 'phone'
            );
            return;
        }

        if (msg.type === 'DUPLICATE_VOTE') {
            if (state.phase === 'answering' && !state.globalFrozen && !state.paused) {
                const house = resolveHouse(msg.phone, msg.houseId);
                playDuplicateSfxThrottled();
                spawnDuplicateBubble(
                    (house && house.shortName) || msg.houseName || 'הבית',
                    (house && house.icon) || '🔒'
                );
            }
            return;
        }

        if (msg.type === 'OVERSEAS_CHEER') {
            const audio = getAudio();
            if (audio) audio.playSfx('cheer');
            spawnOverseasCheerBubble(msg);
            return;
        }

        if (msg.type === 'REMOTE_CMD' && msg.command) {
            const app = getApp();
            if (app && typeof app.handleRemoteCommand === 'function') {
                app.handleRemoteCommand(msg.command);
            }
            return;
        }

        if (msg.type === 'LOBBY_UPDATED' && msg.lobby) {
            state.lobby = msg.lobby;
            const data = getData();
            const app = getApp();
            if (
                data &&
                msg.lobby.participantMode === 'individuals' &&
                Array.isArray(msg.lobby.housesStatus) &&
                typeof data.syncIndividualPlayersFromServer === 'function'
            ) {
                const mappedPlayers = msg.lobby.housesStatus.map((hs) => ({
                    id: hs.houseId,
                    name: hs.name,
                    shortName: hs.shortName,
                    icon: hs.icon,
                    color: hs.color,
                    phones: hs.mappedPhones || []
                }));
                data.syncIndividualPlayersFromServer(mappedPlayers);
                if (app && typeof app.renderScoreboard === 'function') app.renderScoreboard();
            }
            updateLobbyHeaderAndModalUI();
            return;
        }

        if (msg.type === 'PLAYERS_UPDATED') {
            const data = getData();
            const app = getApp();
            if (
                data &&
                Array.isArray(msg.houses) &&
                (msg.participantMode === 'individuals' || (typeof data.isIndividualsMode === 'function' && data.isIndividualsMode())) &&
                typeof data.syncIndividualPlayersFromServer === 'function'
            ) {
                data.syncIndividualPlayersFromServer(msg.houses);
                if (app && typeof app.renderScoreboard === 'function') app.renderScoreboard();
            }
            if (Array.isArray(msg.onlinePlayers)) {
                state.onlinePlayers = msg.onlinePlayers;
                updateOverseasUI();
            }
            if (msg.joined) {
                const isCrowd = Boolean(data && (data.getHouses().length > 20 || (typeof data.isIndividualsMode === 'function' && data.isIndividualsMode())));
                const audio = getAudio();
                if (audio && !isCrowd) audio.playSfx('bonus');
                if (!isCrowd) {
                    showToast(`📱 ${msg.joined.houseName} התחברו בשידור חי!`);
                    spawnOverseasCheerBubble({
                        emoji: '📱🎉',
                        houseName: msg.joined.houseName,
                        message: 'התחברנו לשלט החי!'
                    });
                }
            }
            return;
        }

        if (msg.type === 'RTC_PEERS_LIST' && Array.isArray(msg.peers)) {
            msg.peers.forEach((peer) => {
                initiateOfferToPeer(peer);
            });
            return;
        }

        if ((msg.type === 'RTC_PEER_JOINED' || msg.type === 'RTC_REQUEST_OFFER') && msg.peer) {
            showToast(`🎥 ${msg.peer.houseName || 'אח מחו״ל'} עלה לווידאו חי!`);
            if (!state.video.pipOpen) {
                state.video.pipOpen = true;
                updateVideoControlsUI();
            }
            if (state.video.broadcasting) {
                initiateOfferToPeer(msg.peer);
            }
            return;
        }

        if (msg.type === 'RTC_PEER_LEFT' && msg.peerId) {
            removeRtcPeer(msg.peerId);
            return;
        }

        if (msg.type === 'RTC_ANSWER' && msg.fromId && msg.sdp) {
            handleRtcAnswer(msg.fromId, msg.sdp);
            return;
        }

        if (msg.type === 'RTC_ICE' && msg.fromId && msg.candidate) {
            handleRtcIce(msg.fromId, msg.candidate);
        }
    }

    // =========================================================================
    // 6. קליטת הצבעות בזמן אמת (שאלות + בועות משפריצות + באזזר 0–9)
    // =========================================================================
    function processIncomingVote(rawPhone, rawAnswer, serverElapsedMs, explicitHouseId = null, source = 'phone') {
        if (state.globalFrozen || state.paused) return;

        const digit = String(rawAnswer || '').trim();
        const isBuzzer = state.phase === 'buzzer_waiting';

        if (isBuzzer) {
            if (!/^[0-9]$/.test(digit)) return;
        } else if (!['1', '2', '3', '4'].includes(digit)) {
            return;
        }

        const house = resolveHouse(rawPhone, explicitHouseId);
        if (!house) {
            const data = getData();
            const cleanNum = data ? data.normalizePhone(rawPhone) : rawPhone;
            showToast(`📞 התקבלה הקשה ממספר לא ממופה: ${cleanNum} (שייך בלובי או ב-📞)`);
            requestLobbyRefresh();
            return;
        }

        const elapsedMs = typeof serverElapsedMs === 'number' && serverElapsedMs > 0
            ? serverElapsedMs
            : Math.max(1, Date.now() - state.answerStartTime);

        if (isBuzzer) {
            state.phase = 'buzzer_locked';
            state.buzzerWinner = {
                houseId: house.id,
                houseName: house.name,
                houseShortName: house.shortName,
                houseIcon: house.icon,
                houseColor: house.color,
                phone: rawPhone,
                answer: digit,
                source,
                elapsedMs,
                elapsedSec: (elapsedMs / 1000).toFixed(2)
            };

            sendWs({ type: 'STOP_ROUND' });

            const audio = getAudio();
            if (audio) {
                audio.playSfx('buzzer');
                audio.burstGoldSparks(65);
                audio.playHost('host_buzzer_caught', { interrupt: true });
            }

            notifyPhaseChange();
            if (typeof state.callbacks.onBuzzerWin === 'function') {
                state.callbacks.onBuzzerWin(state.buzzerWinner);
            }
            return;
        }

        if (state.phase !== 'answering' || state.allLockedPending) return;

        if (state.votes.has(house.id)) {
            playDuplicateSfxThrottled();
            spawnDuplicateBubble(house.shortName, house.icon);
            return;
        }

        const voteEntry = {
            houseId: house.id,
            houseName: house.name,
            houseShortName: house.shortName,
            houseIcon: house.icon,
            houseColor: house.color,
            phone: rawPhone,
            answer: digit,
            source,
            elapsedMs,
            elapsedSec: (elapsedMs / 1000).toFixed(2),
            timestamp: Date.now()
        };

        state.votes.set(house.id, voteEntry);

        const audio = getAudio();
        if (audio) audio.playSfx('vote');

        spawnVoteBubble(voteEntry);

        const app = getApp();
        if (app && typeof app.markHouseVoted === 'function') {
            app.markHouseVoted(house.id);
        }

        if (typeof state.callbacks.onVotesChanged === 'function') {
            state.callbacks.onVotesChanged(getVotesArray());
        }

        const data = getData();
        const totalHouses = data ? data.getHouses().length : 10;
        if (totalHouses > 0 && state.votes.size >= totalHouses) {
            const lockedRoundId = state.roundId;
            state.allLockedPending = true;
            stopCountdownTimerOnly();
            if (audio) {
                audio.stopThinkingPulse();
                audio.playSfx('allLocked');
            }
            updateStopwatchVisual(0, 1, 'stopwatch-phase-done', '🔥 כולם נעלו!', 'חושפים!');

            const revealIfStillSameRound = () => {
                if (state.roundId !== lockedRoundId || state.phase !== 'answering') return;
                state.allLockedPending = false;
                closeAndReveal();
            };

            if (audio && audio.isHostVoiceEnabled && audio.isHostVoiceEnabled() && !audio.isMasterMuted()) {
                // גיוון v3.7: שק ערבוב ללא חזרה בין host_all_locked ל-host_suspense_before_reveal
                const lockedClip = pickVarietyClip(audio, 'all_locked', ['host_all_locked', 'host_suspense_before_reveal']);
                audio.playHost(lockedClip || 'host_all_locked', {
                    interrupt: true,
                    maxDurationMs: 14000,
                    onEnd: revealIfStillSameRound
                });
            } else {
                state.allLockedTimer = setTimeout(revealIfStillSameRound, 450);
            }
        }
    }

    function getVotesArray() {
        return Array.from(state.votes.values()).sort((a, b) => a.elapsedMs - b.elapsedMs);
    }

    // =========================================================================
    // 7. טיימרים, שעון עצר עגול והנפשת 4 תשובות מבוססת-שעון
    // =========================================================================
    function hideGoldenAlertOverlay() {
        const el = document.getElementById('goldenAlertOverlay');
        if (el) {
            el.classList.add('hidden');
            el.classList.remove('flex');
        }
    }

    function stopCountdownTimerOnly() {
        if (state.stopwatchTimer) {
            clearInterval(state.stopwatchTimer);
            state.stopwatchTimer = null;
        }
    }

    function stopAllTimers() {
        stopCountdownTimerOnly();

        if (state.autoAdvanceTimer) {
            clearInterval(state.autoAdvanceTimer);
            state.autoAdvanceTimer = null;
        }
        if (state.goldenAlertTimer) {
            clearTimeout(state.goldenAlertTimer);
            state.goldenAlertTimer = null;
        }
        if (state.allLockedTimer) {
            clearTimeout(state.allLockedTimer);
            state.allLockedTimer = null;
        }

        hideGoldenAlertOverlay();
        hideAiRoastBanner();

        const audio = getAudio();
        if (audio) {
            audio.stopThinkingPulse();
            if (typeof audio.clearVoiceQueue === 'function') {
                audio.clearVoiceQueue(false);
            }
        }

        state.lastTickSecond = -1;
        state.paused = false;
        state.allLockedPending = false;
        state.revealedOptionsSet.clear();
    }

    function notifyPhaseChange() {
        if (typeof state.callbacks.onPhaseChange === 'function') {
            state.callbacks.onPhaseChange(state.phase, isTimerPaused());
        }
    }

    function updateStopwatchVisual(remainingSec, totalSec, phaseClass, topLabel, subLabel) {
        const wrap = document.getElementById('stopwatchWrap');
        const circle = document.getElementById('stopwatchProgressCircle');
        const numEl = document.getElementById('stopwatchNumber');
        const labelEl = document.getElementById('stopwatchLabel');
        const subEl = document.getElementById('stopwatchSubLabel');

        if (wrap) {
            wrap.classList.remove(
                'stopwatch-phase-read',
                'stopwatch-phase-answer',
                'stopwatch-phase-urgent',
                'stopwatch-phase-paused',
                'stopwatch-phase-done'
            );
            if (phaseClass) wrap.classList.add(phaseClass);
        }

        if (circle) {
            const safeTotal = Math.max(0.1, totalSec);
            const ratio = Math.max(0, Math.min(1, remainingSec / safeTotal));
            const offset = CIRCLE_CIRCUMFERENCE * (1 - ratio);
            circle.style.strokeDasharray = `${CIRCLE_CIRCUMFERENCE}`;
            circle.style.strokeDashoffset = `${offset}`;
        }

        if (numEl) numEl.textContent = String(Math.max(0, Math.ceil(remainingSec)));
        if (labelEl && typeof topLabel === 'string') labelEl.textContent = topLabel;
        if (subEl && typeof subLabel === 'string') subEl.textContent = subLabel;
    }

    function getStopwatchSVGMarkup(initialSec, label, phaseClass) {
        const sec = Number.isFinite(initialSec) ? initialSec : 8;
        const pClass = phaseClass || 'stopwatch-phase-read';
        const lbl = label || '⏳ קריאת השאלה';

        return `
            <div class="flex flex-col items-center gap-1">
                <div id="stopwatchWrap" class="stopwatch-wrap ${pClass}">
                    <svg class="stopwatch-svg" viewBox="0 0 112 112" aria-label="שעון עצר">
                        <circle class="stopwatch-track" cx="56" cy="56" r="${CIRCLE_RADIUS}"></circle>
                        <circle id="stopwatchProgressCircle" class="stopwatch-progress"
                                cx="56" cy="56" r="${CIRCLE_RADIUS}"
                                stroke-dasharray="${CIRCLE_CIRCUMFERENCE}"
                                stroke-dashoffset="0"></circle>
                    </svg>
                    <div class="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span id="stopwatchNumber" class="font-display font-black text-3xl sm:text-4xl text-white leading-none drop-shadow">${sec}</span>
                        <span id="stopwatchSubLabel" class="text-[10px] font-extrabold text-amber-200 mt-0.5">שניות</span>
                    </div>
                </div>
                <span id="stopwatchLabel" class="text-[11px] sm:text-xs font-black text-sky-200 tracking-wide">${lbl}</span>
            </div>
        `;
    }

    function revealAllOptionsImmediate() {
        ['1', '2', '3', '4'].forEach((digit) => {
            state.revealedOptionsSet.add(digit);
            const card = document.getElementById(`optionCard_${digit}`);
            if (card) {
                card.classList.remove('option-hidden-pre');
                card.classList.add('option-stagger-in');
            }
        });
    }

    function checkStaggerRevealByElapsed(elapsedMs) {
        const data = getData();
        const audio = getAudio();
        const baseStepMs = data && typeof data.getAnimStepMs === 'function' ? data.getAnimStepMs() : 600;
        const startDelayMs = 420;

        const totalReadMs = state.phaseTotalMs || 8000;
        const maxSafeStepMs = Math.max(220, Math.floor((totalReadMs - 3500 - startDelayMs) / 3));
        const stepMs = Math.min(baseStepMs, maxSafeStepMs);

        ['1', '2', '3', '4'].forEach((digit, idx) => {
            if (state.revealedOptionsSet.has(digit)) return;
            if (elapsedMs >= startDelayMs + idx * stepMs) {
                state.revealedOptionsSet.add(digit);
                const card = document.getElementById(`optionCard_${digit}`);
                if (card) {
                    card.classList.remove('option-hidden-pre');
                    card.classList.add('option-stagger-in');
                }
                if (audio) audio.playSfx(`pop${digit}`);
            }
        });
    }

    function triggerReadingHostCue(readDelaySec) {
        const audio = getAudio();
        if (!audio || !audio.isHostVoiceEnabled || !audio.isHostVoiceEnabled()) return;

        const q = state.currentQuestion;
        const meta = state.currentMeta || {};
        const stageId = Number(meta.stageId || 0);
        const idx = Number(meta.itemIndex || 0);
        const isPrivate = isPrivateHanukkahRoom();

        // מניעת רצף כפול בשאלת נר הזהב (כמו תעודה #10 בנר 6)
        if (q && q.isGolden) return;

        if (isPrivate && stageId === 4 && idx === 0) {
            audio.playHost('host_s4_men', { interrupt: true });
            return;
        }
        if (isPrivate && stageId === 4 && idx === 1) {
            audio.playHost('host_s4_women', { interrupt: true });
            return;
        }
        if (stageId === 6 && (idx === 0 || idx % 3 === 0)) {
            audio.playHost('host_s6_cert', { interrupt: idx !== 0 });
            return;
        }
        if (idx === 0 && readDelaySec >= 13) {
            audio.playHost('host_question_intro', { interrupt: false });
        } else if (idx > 0 && idx % 2 === 1 && readDelaySec >= 6) {
            // מעברים נקיים לאירועים אוניברסליים (ללא סופגניות בחדרי לקוחות)
            const transPool = isPrivate
                ? (readDelaySec >= 8
                    ? 'next_round'
                    : ['host_trans_no_peeking', 'host_trans_trap', 'host_trans_sufganiyot', 'host_trans_overseas', 'host_options_reveal'])
                : ['host_next_round_hype', 'host_trans_no_peeking', 'host_trans_trap', 'host_options_reveal'];
            const transClip = pickVarietyClip(audio, transPool, ['host_next_round_hype', 'host_options_reveal']);
            if (transClip) {
                audio.playHost(transClip, { interrupt: false });
            }
        } else if (idx > 0 && idx % 4 === 0 && readDelaySec >= 6) {
            audio.playHost('host_options_reveal', { interrupt: false });
        }
    }

    function startQuestionFlow(questionObj, callbacks, meta = {}) {
        stopAllTimers();
        clearVoteBubbles();

        const data = getData();
        state.currentQuestion = questionObj;
        state.currentMeta = Object.assign({}, meta || {});
        state.currentTimings = data && typeof data.computeQuestionTimings === 'function'
            ? data.computeQuestionTimings(questionObj)
            : {
                readSec: Number((data && data.getSettings().readDelaySec) ?? 8),
                answerSec: Number((data && data.getSettings().answerDurationSec) ?? 10),
                addedReadSec: 0,
                addedAnswerSec: 0,
                isLongQuestion: false,
                extraTimeLabel: ''
            };

        state.votes.clear();
        state.lastRevealSummary = null;
        state.buzzerWinner = null;
        state.preRevealHouseBackup = null;
        state.preRevealFastestBackup = null;
        state.urgentTriggered = false;
        state.urgentVoiceTriggered = false;
        state.hurryVoiceTriggered = false;
        state.paused = false;
        state.revealedOptionsSet.clear();
        state.roundId = `q_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        state.callbacks = Object.assign({
            onPhaseChange: null,
            onVotesChanged: null,
            onReveal: null,
            onAutoAdvance: null,
            onBuzzerWin: null
        }, callbacks || {});

        const app = getApp();
        if (app && typeof app.clearVotedMarks === 'function') {
            app.clearVotedMarks();
        }

        if (questionObj && questionObj.isGolden && !meta.skipGoldenAlert) {
            startGoldenAlertThenReading();
        } else {
            beginReadingPhase();
        }
    }

    function startGoldenAlertThenReading() {
        state.phase = 'golden_alert';
        setStudioMood('golden');
        notifyPhaseChange();

        const overlay = document.getElementById('goldenAlertOverlay');
        if (overlay) {
            overlay.classList.remove('hidden');
            overlay.classList.add('flex');
        }

        const audio = getAudio();
        if (audio) {
            audio.playSfx('golden');
            audio.burstGoldSparks(85);
        }

        let advanced = false;
        const alertRoundId = state.roundId;
        const finishAlert = () => {
            if (advanced || state.phase !== 'golden_alert' || state.roundId !== alertRoundId) return;
            if (isTimerPaused()) {
                state.goldenAlertTimer = setTimeout(finishAlert, 350);
                return;
            }
            advanced = true;
            if (state.goldenAlertTimer) {
                clearTimeout(state.goldenAlertTimer);
                state.goldenAlertTimer = null;
            }
            hideGoldenAlertOverlay();
            beginReadingPhase();
        };

        if (audio && audio.isHostVoiceEnabled && audio.isHostVoiceEnabled() && !audio.isMasterMuted()) {
            audio.playHost('host_golden_alert', {
                interrupt: true,
                maxDurationMs: 16500,
                onEnd: finishAlert
            });
            state.goldenAlertTimer = setTimeout(finishAlert, 17000);
        } else {
            state.goldenAlertTimer = setTimeout(finishAlert, 2400);
        }
    }

    function beginReadingPhase() {
        if (!state.currentQuestion) return;
        stopCountdownTimerOnly();

        const data = getData();
        const settings = data ? data.getSettings() : { readDelaySec: 8, answerDurationSec: 10 };
        const timings = state.currentTimings || {
            readSec: Math.max(0, Math.min(15, Number(settings.readDelaySec ?? 8))),
            answerSec: Math.max(3, Number(settings.answerDurationSec ?? 10)),
            extraTimeLabel: ''
        };
        const readDelaySec = timings.readSec;
        const answerDurationSec = timings.answerSec;
        const q = state.currentQuestion;
        const meta = state.currentMeta || {};
        const stageTheme = meta.stageId ? `candle-theme-${meta.stageId}` : '';

        sendWs({
            type: 'START_READING',
            roundId: state.roundId,
            stageId: meta.stageId || null,
            stageTitle: meta.stageTitle || '',
            stageTheme,
            questionTag: q.tag || '',
            questionTitle: q.title || '',
            questionText: q.question || q.title || '',
            options: Array.isArray(q.options) ? q.options : [],
            isGolden: Boolean(q.isGolden),
            isPoll: Boolean(q.isPoll),
            durationSec: answerDurationSec,
            readDelaySec,
            extraTimeLabel: timings.extraTimeLabel || ''
        });

        const audio = getAudio();
        if (audio && !q.isGolden) {
            audio.playSfx('question');
        }

        if (readDelaySec <= 0) {
            revealAllOptionsImmediate();
            openAnswerWindow();
            return;
        }

        state.phase = 'reading';
        state.paused = false;
        state.revealedOptionsSet.clear();
        state.phaseTotalMs = readDelaySec * 1000;
        state.phaseRemainingMs = state.phaseTotalMs;
        state.lastTickAt = Date.now();

        setStudioMood(q.isGolden ? 'golden' : 'reading');
        notifyPhaseChange();
        triggerReadingHostCue(readDelaySec);

        const readSubLabel = timings.addedReadSec > 0 ? `+${timings.addedReadSec} שנ׳ קריאה` : 'היכונו...';
        updateStopwatchVisual(readDelaySec, readDelaySec, 'stopwatch-phase-read', '⏳ קריאת השאלה', readSubLabel);

        state.stopwatchTimer = setInterval(() => {
            if (isTimerPaused()) {
                state.lastTickAt = Date.now();
                return;
            }
            const now = Date.now();
            const dt = now - state.lastTickAt;
            state.lastTickAt = now;
            state.phaseRemainingMs = Math.max(0, state.phaseRemainingMs - dt);

            const elapsedMs = state.phaseTotalMs - state.phaseRemainingMs;
            checkStaggerRevealByElapsed(elapsedMs);

            const remainingSec = state.phaseRemainingMs / 1000;
            updateStopwatchVisual(remainingSec, readDelaySec, 'stopwatch-phase-read', '⏳ קריאת השאלה', readSubLabel);

            if (state.phaseRemainingMs <= 0) {
                stopCountdownTimerOnly();
                revealAllOptionsImmediate();
                openAnswerWindow();
            }
        }, 100);
    }

    function skipReadDelay() {
        if (state.globalFrozen) return;
        if (state.phase === 'golden_alert') {
            if (state.goldenAlertTimer) {
                clearTimeout(state.goldenAlertTimer);
                state.goldenAlertTimer = null;
            }
            hideGoldenAlertOverlay();
            const audio = getAudio();
            if (audio) audio.stopHostVoice(false);
            revealAllOptionsImmediate();
            openAnswerWindow();
            return;
        }
        if (state.phase === 'reading') {
            stopCountdownTimerOnly();
            revealAllOptionsImmediate();
            openAnswerWindow();
        }
    }

    function openAnswerWindow() {
        if (!state.currentQuestion) return;
        stopCountdownTimerOnly();
        revealAllOptionsImmediate();

        const data = getData();
        const settings = data ? data.getSettings() : { answerDurationSec: 10 };
        const timings = state.currentTimings || {
            answerSec: Math.max(3, Number(settings.answerDurationSec ?? 10)),
            extraTimeLabel: ''
        };
        const answerDurationSec = Math.max(3, Number(timings.answerSec ?? settings.answerDurationSec ?? 10));
        const q = state.currentQuestion;
        const meta = state.currentMeta || {};
        const stageTheme = meta.stageId ? `candle-theme-${meta.stageId}` : '';

        state.phase = 'answering';
        state.paused = false;
        state.urgentTriggered = false;
        state.urgentVoiceTriggered = false;
        state.hurryVoiceTriggered = false;
        state.allLockedPending = false;
        state.answerStartTime = Date.now();
        state.phaseTotalMs = answerDurationSec * 1000;
        state.phaseRemainingMs = state.phaseTotalMs;
        state.lastTickAt = state.answerStartTime;
        state.lastTickSecond = answerDurationSec;

        setStudioMood('answering');
        notifyPhaseChange();

        sendWs({
            type: 'START_ROUND',
            mode: 'quiz',
            roundId: state.roundId,
            stageId: meta.stageId || null,
            stageTitle: meta.stageTitle || '',
            stageTheme,
            questionTag: q.tag || '',
            questionTitle: q.title || '',
            questionText: q.question || q.title || '',
            options: Array.isArray(q.options) ? q.options : [],
            isGolden: Boolean(q.isGolden),
            isPoll: Boolean(q.isPoll),
            durationSec: answerDurationSec,
            extraTimeLabel: timings.extraTimeLabel || '',
            correctAnswer: q.correct || null
        });

        const audio = getAudio();
        if (audio) {
            audio.playSfx('openClickers');
            const openClip = pickVarietyClip(audio, 'clickers_open', ['host_clickers_open_1', 'host_clickers_open_2', 'host_clickers_open_3']);
            if (openClip) {
                audio.playHost(openClip, { interrupt: true });
            }
            audio.startThinkingPulse(false);
        }

        updateStopwatchVisual(answerDurationSec, answerDurationSec, 'stopwatch-phase-answer', '📞 הצביעו עכשיו!', 'שניות');

        const urgentVoiceSec = answerDurationSec >= 9 ? 5 : answerDurationSec >= 6 ? 3 : 0;

        state.stopwatchTimer = setInterval(() => {
            if (isTimerPaused()) {
                state.lastTickAt = Date.now();
                return;
            }
            const now = Date.now();
            const dt = now - state.lastTickAt;
            state.lastTickAt = now;
            state.phaseRemainingMs = Math.max(0, state.phaseRemainingMs - dt);

            const remainingSec = state.phaseRemainingMs / 1000;
            const wholeSec = Math.ceil(remainingSec);
            const isUrgent = wholeSec <= 3 && wholeSec > 0;
            const phaseClass = isUrgent ? 'stopwatch-phase-urgent' : 'stopwatch-phase-answer';
            const label = isUrgent ? '🔥 שניות אחרונות!' : '📞 הצביעו עכשיו!';

            updateStopwatchVisual(remainingSec, answerDurationSec, phaseClass, label, 'שניות');

            // זירוזים חכמים ב-5 שניות אחרונות כשנותרו 1–2 בתים שטרם נעלו ורק אם תור הקריינות פנוי
            if (wholeSec <= 5 && wholeSec >= 4 && !state.hurryVoiceTriggered && !state.urgentVoiceTriggered) {
                const totalHousesCount = data ? data.getHouses().length : 10;
                const unlockedCount = Math.max(0, totalHousesCount - state.votes.size);
                if (unlockedCount >= 1 && unlockedCount <= 2 && state.votes.size >= 1) {
                    const sfx = getAudio();
                    const voiceBusy = Boolean(sfx && typeof sfx.isVoiceActive === 'function' && sfx.isVoiceActive());
                    if (sfx && !voiceBusy) {
                        state.hurryVoiceTriggered = true;
                        state.urgentVoiceTriggered = true;
                        const hurryClip = unlockedCount === 1
                            ? pickVarietyClip(sfx, ['host_hurry_last_house'], ['host_hurry_5sec', 'host_hurry_guess', 'host_urgent_3sec'])
                            : pickVarietyClip(sfx, 'hurry', ['host_urgent_3sec']);
                        if (hurryClip) {
                            sfx.playHost(hurryClip, { interrupt: false });
                        }
                    }
                }
            }

            if (urgentVoiceSec > 0 && wholeSec <= urgentVoiceSec && wholeSec > 0 && !state.urgentVoiceTriggered) {
                state.urgentVoiceTriggered = true;
                const sfx = getAudio();
                const voiceBusy = Boolean(sfx && typeof sfx.isVoiceActive === 'function' && sfx.isVoiceActive());
                if (sfx) {
                    const urgentClip = voiceBusy
                        ? 'host_urgent_3sec'
                        : pickVarietyClip(sfx, ['host_urgent_3sec', 'host_hurry_5sec', 'host_hurry_guess'], ['host_urgent_3sec']);
                    if (urgentClip) {
                        sfx.playHost(urgentClip, { interrupt: urgentClip === 'host_urgent_3sec' });
                    }
                }
            }

            if (isUrgent && !state.urgentTriggered) {
                state.urgentTriggered = true;
                setStudioMood('urgent');
                const sfx = getAudio();
                if (sfx) {
                    sfx.setThinkingUrgent(true);
                }
            }

            if (wholeSec < state.lastTickSecond && wholeSec > 0) {
                state.lastTickSecond = wholeSec;
                const sfx = getAudio();
                if (sfx) sfx.playSfx(isUrgent ? 'urgentTick' : 'tick');
            }

            if (state.phaseRemainingMs <= 0) {
                stopCountdownTimerOnly();
                closeAndReveal();
            }
        }, 100);
    }

    function closeAndReveal() {
        if (state.phase === 'revealed') return;
        stopAllTimers();

        state.phase = 'revealed';
        setStudioMood('reveal');
        updateStopwatchVisual(0, 1, 'stopwatch-phase-done', '✅ התשובה נחשפה!', 'נחשף');
        notifyPhaseChange();

        const q = state.currentQuestion;
        if (!q) return;

        const data = getData();
        const stageId = state.currentMeta && state.currentMeta.stageId;

        // צילום מצב המוביל בטבלה לפני חלוקת הנקודות לזיהוי דרמה בצמרת (v3.7)
        let preLeaderId = null;
        let preLeaderName = '';
        let preLeaderScore = 0;
        let preLeaderGap = 0;
        if (data && typeof data.getSortedHousesSnapshot === 'function') {
            const preSorted = data.getSortedHousesSnapshot();
            if (preSorted.length > 0 && Number(preSorted[0].score || 0) > 0) {
                preLeaderId = Number(preSorted[0].id);
                preLeaderName = String(preSorted[0].shortName || preSorted[0].name || '');
                preLeaderScore = Number(preSorted[0].score || 0);
                preLeaderGap = preSorted.length > 1
                    ? Math.max(0, preLeaderScore - Number(preSorted[1].score || 0))
                    : preLeaderScore;
            }
        }

        if (data) {
            state.preRevealHouseBackup = data.getHouses().map((h) => ({
                id: h.id,
                score: Number(h.score) || 0,
                streak: Number(h.streak) || 0
            }));
            state.preRevealFastestBackup = stageId ? data.getStageFastest(stageId) : null;
        }

        const sortedVotes = getVotesArray();
        const optionCounts = { '1': 0, '2': 0, '3': 0, '4': 0 };
        sortedVotes.forEach((v) => {
            if (optionCounts[v.answer] !== undefined) {
                optionCounts[v.answer] += 1;
            }
        });

        const correctDigit = String(q.correct || '1');
        const correctIdx = Math.max(0, Math.min(3, parseInt(correctDigit, 10) - 1));
        const correctText = (Array.isArray(q.options) && q.options[correctIdx]) || q.recipient || '';
        const isPoll = Boolean(q.isPoll);
        const isGolden = Boolean(q.isGolden);
        const multiplier = isGolden ? 2 : 1;
        const basePoints = Number(q.points || 15);

        const winners = [];
        const wrongVoters = [];
        const scoreDeltas = {};

        if (isPoll) {
            sortedVotes.forEach((vote, idx) => {
                const earnedPoints = basePoints;
                let newTotalScore = 0;
                if (data) {
                    const updated = data.updateHouseScore(vote.houseId, earnedPoints);
                    newTotalScore = updated ? updated.score : 0;
                }
                scoreDeltas[vote.houseId] = earnedPoints;

                winners.push({
                    houseId: vote.houseId,
                    houseName: vote.houseName,
                    houseShortName: vote.houseShortName,
                    houseIcon: vote.houseIcon,
                    houseColor: vote.houseColor,
                    answer: vote.answer,
                    source: vote.source,
                    rank: idx + 1,
                    elapsedMs: vote.elapsedMs,
                    elapsedSec: vote.elapsedSec,
                    basePoints,
                    speedBonus: 0,
                    streakBonus: 0,
                    multiplier: 1,
                    earnedPoints,
                    streak: 0,
                    newTotalScore
                });
            });
        } else {
            let correctRank = 0;

            sortedVotes.forEach((vote) => {
                if (vote.answer === correctDigit) {
                    correctRank += 1;
                    const speedBonus = correctRank === 1 ? 10 : correctRank === 2 ? 5 : correctRank === 3 ? 3 : 0;

                    if (data) {
                        const houseObj = data.getHouseById(vote.houseId);
                        const currentStreak = ((houseObj && houseObj.streak) || 0) + 1;
                        const streakBonus = currentStreak >= 3 ? 5 : 0;
                        const totalEarned = (basePoints + speedBonus + streakBonus) * multiplier;

                        const updated = data.updateHouseScore(vote.houseId, totalEarned);
                        data.setHouseStreak(vote.houseId, currentStreak);
                        const newTotalScore = updated ? updated.score : 0;
                        scoreDeltas[vote.houseId] = totalEarned;

                        winners.push({
                            houseId: vote.houseId,
                            houseName: vote.houseName,
                            houseShortName: vote.houseShortName,
                            houseIcon: vote.houseIcon,
                            houseColor: vote.houseColor,
                            answer: vote.answer,
                            source: vote.source,
                            rank: correctRank,
                            elapsedMs: vote.elapsedMs,
                            elapsedSec: vote.elapsedSec,
                            basePoints,
                            speedBonus,
                            streakBonus,
                            multiplier,
                            earnedPoints: totalEarned,
                            streak: currentStreak,
                            newTotalScore
                        });
                    }
                } else {
                    if (data) data.setHouseStreak(vote.houseId, 0);
                    wrongVoters.push(vote);
                }
            });

            if (winners.length > 0 && data && stageId) {
                data.recordFastestAnswer(stageId, winners[0]);
            }
        }

        const summary = {
            question: q,
            correctDigit,
            correctText,
            isPoll,
            isGolden,
            multiplier,
            optionCounts,
            totalVotes: sortedVotes.length,
            winners,
            wrongVoters
        };
        state.lastRevealSummary = summary;

        if (data && typeof data.recordQuestionOutcomes === 'function') {
            data.recordQuestionOutcomes(summary);
        }

        // v5.0: מעקב מספר השאלות ששיחקו במצב הצצה (DEMO / טיוטה – עד 3 שאלות)
        if (data && typeof data.recordPreviewQuestionPlayed === 'function') {
            data.recordPreviewQuestionPlayed();
        }

        // זיהוי דרמה בצמרת הטבלה (המוביל מעד / בריחה קדימה) עם cooldown של 2 שאלות (v3.7)
        let leaderDramaClip = '';
        if (!isPoll) {
            state.varietyQuestionCounter += 1;
            const sinceLastDrama = state.varietyQuestionCounter - state.lastLeaderDramaQuestion;
            const audioForDrama = getAudio();

            if (sinceLastDrama >= 2 && data && typeof data.getSortedHousesSnapshot === 'function' && audioForDrama) {
                const postSorted = data.getSortedHousesSnapshot();
                const postLeader = postSorted[0] && Number(postSorted[0].score || 0) > 0 ? postSorted[0] : null;
                const postGap = postLeader && postSorted.length > 1
                    ? Math.max(0, Number(postLeader.score || 0) - Number(postSorted[1].score || 0))
                    : 0;
                const winnerIdSet = new Set(winners.map((w) => Number(w.houseId)));
                const wrongIdSet = new Set(wrongVoters.map((v) => Number(v.houseId)));

                if (preLeaderId && (wrongIdSet.has(preLeaderId) || (sortedVotes.length >= 2 && !winnerIdSet.has(preLeaderId)))) {
                    leaderDramaClip = pickVarietyClip(audioForDrama, 'leader_missed', []);
                } else if (postLeader && postGap >= 35 && postGap > preLeaderGap) {
                    leaderDramaClip = pickVarietyClip(audioForDrama, 'leader_runaway', []);
                }
            }
        }

        sendWs({
            type: 'REVEAL_RESULT',
            houses: data ? data.getHouses() : [],
            reveal: {
                correctDigit,
                correctText,
                explanation: q.explanation || correctText,
                isPoll,
                isGolden,
                winners: winners.map((w) => ({
                    houseId: w.houseId,
                    rank: w.rank,
                    earnedPoints: w.earnedPoints,
                    newTotalScore: w.newTotalScore,
                    elapsedSec: w.elapsedSec
                }))
            }
        });

        const app = getApp();
        if (app && typeof app.renderScoreboard === 'function') {
            app.renderScoreboard(scoreDeltas);
        }

        if (typeof state.callbacks.onReveal === 'function') {
            state.callbacks.onReveal(summary);
        }

        const settings = data ? data.getSettings() : { autoFlow: true, revealDurationSec: 4 };
        const revealedRoundId = state.roundId;
        const previewStatusNow = (data && typeof data.getPreviewStatus === 'function') ? data.getPreviewStatus() : null;
        const reachedDemoLimit = Boolean(previewStatusNow && previewStatusNow.reachedLimit);

        const beginPostVoiceAutoAdvance = () => {
            if (state.phase !== 'revealed' || state.roundId !== revealedRoundId) return;
            // בסיום שאלה 3 של מצב ההצצה (DEMO) לא מדלגים אוטומטית – נותנים ללקוח לצפות בנחת בתוצאה!
            if (reachedDemoLimit) {
                updateAutoAdvanceBadge('👀 סיימת 3 שאלות הצצה — לחץ להמשך לפתיחת האירוע המלא!');
                return;
            }
            if (settings.autoFlow && typeof state.callbacks.onAutoAdvance === 'function') {
                const revealSec = Math.max(2, Number(settings.revealDurationSec ?? 4));
                startAutoAdvance(revealSec, state.callbacks.onAutoAdvance);
            } else {
                updateAutoAdvanceBadge('');
            }
        };

        const audio = getAudio();
        if (audio) {
            const voiceQueue = [];

            if (isPoll) {
                audio.playSfx('victory');
                audio.burstConfetti(95);
                voiceQueue.push({ folder: 'host', key: 'host_poll_done', gapMs: 200 });
            } else if (winners.length > 0) {
                audio.playSfx('victory');
                audio.burstConfetti(winners.length >= 3 ? 125 : 85);

                // גיוון v3.7: רצף אש -> תמונת קהל (רק אחד / כולם / חצי-חצי) -> מהירות שיא -> שק תשובה רגילה
                const topWinner = winners[0];
                const activeVotersCount = sortedVotes.length;
                const correctRatio = activeVotersCount > 0 ? winners.length / activeVotersCount : 0;
                let hostKey = 'host_reveal_winner_1';

                if (topWinner && Number(topWinner.streak || 0) >= 3) {
                    hostKey = 'host_streak_fire';
                } else if (activeVotersCount >= 3 && winners.length === 1) {
                    hostKey = pickVarietyClip(audio, 'crowd_only_one', ['host_reveal_winner_1', 'host_reveal_winner_2']);
                } else if (activeVotersCount >= 3 && correctRatio >= 0.85) {
                    hostKey = pickVarietyClip(audio, 'crowd_all_right', ['host_reveal_winner_2', 'host_reveal_winner_1']);
                } else if (activeVotersCount >= 4 && correctRatio >= 0.4 && correctRatio <= 0.6) {
                    hostKey = pickVarietyClip(audio, 'crowd_split', ['host_reveal_winner_1', 'host_reveal_winner_2']);
                } else if (topWinner && Number(topWinner.elapsedMs || 9999) <= 2500) {
                    hostKey = 'host_fast_fingers';
                } else {
                    hostKey = pickVarietyClip(audio, 'correct_regular', ['host_reveal_winner_1', 'host_reveal_winner_2']);
                }

                voiceQueue.push({ folder: 'host', key: hostKey || 'host_reveal_winner_1', gapMs: 220 });

                if (settings.houseVoicesEnabled !== false && topWinner && topWinner.houseId) {
                    const hybridItem = typeof audio.getHybridHouseVoiceQueueItem === 'function'
                        ? audio.getHybridHouseVoiceQueueItem(getRoomCode(), topWinner.houseId, 'fast', { gapMs: 260 })
                        : { folder: 'houses', key: `h${topWinner.houseId}_fast`, gapMs: 260 };
                    if (hybridItem) voiceQueue.push(hybridItem);
                }
            } else {
                audio.playSfx('wrong');
                // גיוון v3.7: שק ערבוב ללא חזרה בין host_reveal_nobody ל-host_funny_miss_alt
                const missKey = pickVarietyClip(audio, 'miss_all', ['host_reveal_nobody', 'host_funny_miss_alt']);
                voiceQueue.push({ folder: 'host', key: missKey || 'host_reveal_nobody', gapMs: 240 });
            }

            const roastCandidate = (!isPoll && data && typeof data.pickRoastCandidate === 'function')
                ? data.pickRoastCandidate(summary)
                : null;

            if (roastCandidate) {
                data.markHouseRoasted(roastCandidate.houseId);
                const roastItem = typeof audio.getHybridHouseVoiceQueueItem === 'function'
                    ? audio.getHybridHouseVoiceQueueItem(getRoomCode(), roastCandidate.houseId, 'roast', {
                        visualFallbackMs: 4200,
                        gapMs: 240,
                        onStart: () => showAiRoastBanner(roastCandidate),
                        onEnd: () => hideAiRoastBanner()
                    })
                    : {
                        folder: 'houses',
                        key: `h${roastCandidate.houseId}_roast`,
                        visualFallbackMs: 4200,
                        gapMs: 240,
                        onStart: () => showAiRoastBanner(roastCandidate),
                        onEnd: () => hideAiRoastBanner()
                    };
                if (roastItem) voiceQueue.push(roastItem);
            } else if (leaderDramaClip) {
                state.lastLeaderDramaQuestion = state.varietyQuestionCounter;
                voiceQueue.push({
                    folder: 'host',
                    key: leaderDramaClip,
                    gapMs: 220
                });
            }

            // פרשן AI חי ברגעי שיא (v4.5: מהפך בצמרת / שליפת בזק < 1.8 שנ׳ / רצף 3+)
            if (!isPoll && !roastCandidate && winners.length > 0 && typeof audio.isHybridAiHostEnabled === 'function' && audio.isHybridAiHostEnabled()) {
                const sinceLastAi = state.varietyQuestionCounter - state.lastAiCommentaryQuestion;
                const postSortedNow = data && typeof data.getSortedHousesSnapshot === 'function'
                    ? data.getSortedHousesSnapshot()
                    : [];
                const postLeaderNow = postSortedNow[0] || null;
                const postRunnerNow = postSortedNow[1] || null;
                const isUpsetNow = Boolean(preLeaderId && postLeaderNow && Number(postLeaderNow.id) !== preLeaderId);
                const topW = winners[0];
                const isUltraFast = Boolean(topW && Number(topW.elapsedMs || 9999) <= 1800);
                const isHotStreak = Boolean(topW && Number(topW.streak || 0) >= 3);

                if (isUpsetNow || (sinceLastAi >= 3 && (isUltraFast || isHotStreak)) || sinceLastAi >= 5) {
                    state.lastAiCommentaryQuestion = state.varietyQuestionCounter;
                    const eventType = isUpsetNow ? 'upset' : isHotStreak ? 'streak' : 'fast_king';
                    triggerLiveAiCommentary({
                        eventType,
                        winnerName: topW ? (topW.houseShortName || topW.houseName) : '',
                        leaderName: postLeaderNow ? (postLeaderNow.shortName || postLeaderNow.name) : '',
                        prevLeaderName: isUpsetNow ? preLeaderName : (postRunnerNow ? (postRunnerNow.shortName || postRunnerNow.name) : ''),
                        elapsedSec: topW ? topW.elapsedSec : '',
                        streak: topW ? Number(topW.streak || 0) : 0,
                        gap: postLeaderNow && postRunnerNow
                            ? Math.max(0, Number(postLeaderNow.score || 0) - Number(postRunnerNow.score || 0))
                            : 0
                    }, { interrupt: false });
                }
            }

            if (voiceQueue.length > 0 && typeof audio.playVoiceQueue === 'function') {
                if (reachedDemoLimit) {
                    updateAutoAdvanceBadge('👀 סיימת 3 שאלות הצצה — צפה בתוצאה ולחץ להמשך!');
                } else if (settings.autoFlow) {
                    updateAutoAdvanceBadge('🎙️ המנחה מכריז – מיד ממשיכים...');
                }
                audio.playVoiceQueue(voiceQueue, {
                    interrupt: true,
                    onComplete: beginPostVoiceAutoAdvance
                });
            } else {
                beginPostVoiceAutoAdvance();
            }
        } else {
            beginPostVoiceAutoAdvance();
        }
    }

    // =========================================================================
    // 8. השהיה / הקפאה גלובלית / הרצה מחדש נקייה
    // =========================================================================
    function setGlobalFreeze(frozen, reason = '') {
        state.globalFrozen = Boolean(frozen);
        state.lastTickAt = Date.now();

        sendWs({
            type: 'SHOW_PAUSED',
            paused: state.globalFrozen,
            reason: String(reason || '')
        });

        if (state.globalFrozen) {
            if (state.phase === 'reading' || state.phase === 'answering') {
                updateStopwatchVisual(
                    state.phaseRemainingMs / 1000,
                    state.phaseTotalMs / 1000,
                    'stopwatch-phase-paused',
                    '⏸️ התוכנית נעצרה',
                    'מוקפא'
                );
            }
        } else if (state.phase === 'reading' || state.phase === 'answering') {
            const isAns = state.phase === 'answering';
            updateStopwatchVisual(
                state.phaseRemainingMs / 1000,
                state.phaseTotalMs / 1000,
                isAns ? (state.urgentTriggered ? 'stopwatch-phase-urgent' : 'stopwatch-phase-answer') : 'stopwatch-phase-read',
                isAns ? '📞 הצביעו עכשיו!' : '⏳ קריאת השאלה',
                isAns ? 'שניות' : 'היכונו...'
            );
        }

        notifyPhaseChange();
        updateAutoAdvanceBadge();
    }

    function togglePause() {
        const app = getApp();
        if (state.globalFrozen && app && typeof app.toggleGlobalFreeze === 'function') {
            app.toggleGlobalFreeze();
            return false;
        }

        if (state.phase !== 'reading' && state.phase !== 'answering' && state.phase !== 'revealed') {
            return state.paused;
        }

        state.paused = !state.paused;
        state.lastTickAt = Date.now();

        const audio = getAudio();
        if (state.paused) {
            if (audio) {
                audio.pauseHostVoice();
                audio.stopThinkingPulse();
            }
            if (state.phase === 'reading' || state.phase === 'answering') {
                updateStopwatchVisual(
                    state.phaseRemainingMs / 1000,
                    state.phaseTotalMs / 1000,
                    'stopwatch-phase-paused',
                    '⏸️ השעון מושהה',
                    'מושהה'
                );
            }
            showToast('⏸️ השעון מושהה – לחץ שוב להמשך מאותה שנייה');
        } else {
            if (audio) {
                audio.resumeHostVoice();
                if (state.phase === 'answering') {
                    audio.startThinkingPulse(state.urgentTriggered);
                }
            }
            showToast('▶️ ממשיכים מאותה שנייה!');
        }

        sendWs({ type: 'PAUSE_ROUND', paused: state.paused });
        notifyPhaseChange();
        return state.paused;
    }

    function pauseForModal() {
        if ((state.phase === 'reading' || state.phase === 'answering') && !state.paused && !state.globalFrozen) {
            state.modalAutoPaused = true;
            togglePause();
        }
    }

    function resumeAfterModal() {
        if (state.modalAutoPaused && state.paused && !state.globalFrozen) {
            state.modalAutoPaused = false;
            togglePause();
        } else {
            state.modalAutoPaused = false;
        }
    }

    function rerunQuestion() {
        if (!state.currentQuestion) return;

        const data = getData();
        const audio = getAudio();
        const app = getApp();
        const stageId = state.currentMeta && state.currentMeta.stageId;

        if (state.phase === 'revealed' && Array.isArray(state.preRevealHouseBackup) && data) {
            state.preRevealHouseBackup.forEach((snap) => {
                data.setHouseScoreExact(snap.id, snap.score);
                data.setHouseStreak(snap.id, snap.streak);
            });
            if (stageId) {
                data.setStageFastest(stageId, state.preRevealFastestBackup);
            }
            if (app && typeof app.renderScoreboard === 'function') {
                app.renderScoreboard();
            }
            syncStateToServer();
        }

        if (audio) {
            audio.stopHostVoice(false);
            audio.playSfx('click');
        }

        showToast('🔁 מריץ את השאלה מחדש נקי...');
        if (app && typeof app.refreshCurrentView === 'function') {
            app.refreshCurrentView(true);
        }
    }

    // =========================================================================
    // 9. מעבר אוטומטי ובאזזר לנר 3
    // =========================================================================
    function updateAutoAdvanceBadge(customText) {
        const text = typeof customText === 'string'
            ? customText
            : isTimerPaused()
                ? '⏸️ מעבר אוטומטי מושהה'
                : state.autoAdvanceSec > 0
                    ? `מעבר אוטומטי בעוד ${state.autoAdvanceSec} שנ׳...`
                    : '';

        const stageEl = document.getElementById('autoAdvanceCounter');
        if (stageEl) stageEl.textContent = text;

        const overlayEl = document.getElementById('overlayAutoAdvanceCounter');
        if (overlayEl) overlayEl.textContent = text;
    }

    function startAutoAdvance(seconds, onComplete) {
        cancelAutoAdvance();
        state.autoAdvanceSec = Math.max(1, Math.round(seconds));
        updateAutoAdvanceBadge();

        state.autoAdvanceTimer = setInterval(() => {
            if (isTimerPaused()) {
                updateAutoAdvanceBadge();
                return;
            }
            state.autoAdvanceSec -= 1;
            if (state.autoAdvanceSec <= 0) {
                cancelAutoAdvance();
                if (typeof onComplete === 'function') onComplete();
            } else {
                updateAutoAdvanceBadge();
            }
        }, 1000);
    }

    function cancelAutoAdvance() {
        if (state.autoAdvanceTimer) {
            clearInterval(state.autoAdvanceTimer);
            state.autoAdvanceTimer = null;
        }
        state.autoAdvanceSec = 0;
        updateAutoAdvanceBadge('');
    }

    function startBuzzerRound(challengeObj, onBuzzerWin, silentHost = false) {
        stopAllTimers();
        clearVoteBubbles();

        state.currentQuestion = challengeObj;
        state.votes.clear();
        state.buzzerWinner = null;
        state.phase = 'buzzer_waiting';
        state.roundId = `buzz_${Date.now()}`;
        state.answerStartTime = Date.now();
        state.callbacks.onBuzzerWin = typeof onBuzzerWin === 'function' ? onBuzzerWin : null;

        setStudioMood('urgent');
        notifyPhaseChange();

        sendWs({
            type: 'START_ROUND',
            mode: 'buzzer',
            roundId: state.roundId,
            stageId: 3,
            stageTitle: isPrivateHanukkahRoom() ? 'אבא המורה נותן ציון' : 'זירת הבאזזר המהיר',
            stageTheme: 'candle-theme-3',
            questionTitle: (challengeObj && challengeObj.title) || 'אתגר באזזר חי!',
            questionText: (challengeObj && (challengeObj.prompt || challengeObj.title)) || 'לחצו ראשון לתפוס!'
        });

        const audio = getAudio();
        if (audio) {
            audio.playSfx('openClickers');
            if (!silentHost) {
                audio.playHost('host_buzzer_open', { interrupt: true });
            }
        }
    }

    function stopRound(nextPhase = null) {
        stopAllTimers();
        clearVoteBubbles();
        state.phase = 'idle';
        state.roundId = null;
        sendWs({
            type: 'STOP_ROUND',
            nextPhase: nextPhase || undefined
        });
        notifyPhaseChange();
    }

    // =========================================================================
    // 10. חלונית מרכז הקליקרים, קישור ו-QR לחו"ל וניהול תגיות טלפון (2+ לזוג)
    // =========================================================================
    function buildOverseasShareUrl() {
        const base = getServerUrl().replace(/\/+$/, '');
        const data = getData();
        const pin = (data && data.getSettings().familyPin) || '2026';
        if (state.roomCode) {
            return `${base}/play/${encodeURIComponent(state.roomCode)}?pin=${encodeURIComponent(pin)}`;
        }
        return `${base}/play?pin=${encodeURIComponent(pin)}`;
    }

    function buildRegisterShareUrl() {
        const base = getServerUrl().replace(/\/+$/, '');
        const code = getRoomCode();
        return `${base}/register/${encodeURIComponent(code)}`;
    }

    function buildRemoteShareUrl() {
        const base = getServerUrl().replace(/\/+$/, '');
        const code = getRoomCode();
        const data = getData();
        const pin = (data && data.getSettings().familyPin) || code;
        return `${base}/remote/${encodeURIComponent(code)}?pin=${encodeURIComponent(pin)}`;
    }

    function buildQrImageUrl(url) {
        const target = url || buildOverseasShareUrl();
        return `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(target)}`;
    }

    function copyTextSafe(text, successMsg) {
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(() => {
                    showToast(successMsg);
                }).catch(() => {
                    fallbackCopyUrl(text, successMsg);
                });
                return;
            }
        } catch (err) {}
        fallbackCopyUrl(text, successMsg);
    }

    function copyOverseasLink() {
        copyTextSafe(buildOverseasShareUrl(), '📋 הקישור לחו״ל (/play) הועתק ללוח!');
    }

    function copyRegisterLink() {
        copyTextSafe(buildRegisterShareUrl(), '📲 קישור ההרשמה העצמית לאורחים (/register) הועתק לוואטסאפ!');
    }

    function copyRemoteLink() {
        copyTextSafe(buildRemoteShareUrl(), '🛋️ קישור שלט-הספה המינימלי (/remote) הועתק!');
    }

    function fallbackCopyUrl(text, successMsg = '📋 הקישור הועתק ללוח!') {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            showToast(successMsg);
        } catch (err) {
            showToast('🔗 העתק ידנית את הקישור משדה הכתובת');
        }
    }

    function renderPhoneMappingSection() {
        const mapList = document.getElementById('phoneMappingList');
        const data = getData();
        if (!mapList || !data) return;

        // שימור הקלדות שטרם נשמרו בתוך שדות ההוספה המהירה
        const drafts = {};
        mapList.querySelectorAll('input[data-quick-house-id]').forEach((inp) => {
            if (inp.value) drafts[inp.getAttribute('data-quick-house-id')] = inp.value;
        });

        const houses = data.getHouses();
        const connectedPhonesSet = new Set();
        if (state.lobby && Array.isArray(state.lobby.housesStatus)) {
            state.lobby.housesStatus.forEach((hs) => {
                (hs.connectedPhones || []).forEach((p) => connectedPhonesSet.add(data.normalizePhone(p)));
            });
        }

        let totalMappedPhones = 0;
        let housesWithTwoPlus = 0;
        houses.forEach((h) => {
            const count = Array.isArray(h.phones) ? h.phones.length : 0;
            totalMappedPhones += count;
            if (count >= 2) housesWithTwoPlus += 1;
        });

        const pauseNoticeHtml = (state.modalAutoPaused || state.paused || state.globalFrozen) &&
            (state.phase === 'reading' || state.phase === 'answering')
            ? `
                <div class="col-span-full rounded-xl bg-amber-950/75 border-2 border-amber-400/75 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-black text-amber-200">
                    <span>⏸️ שים לב: שעון השאלה מושהה כרגע כל עוד חלונית הקליקרים פתוחה — סגור את החלונית (✕) כדי לקלוט הקשות!</span>
                    <button type="button" onclick="ClickerHub.closeModal()"
                            class="px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs shrink-0 transition">
                        סגור והמשך ▶️
                    </button>
                </div>
            `
            : '';

        const summaryBarHtml = `
            <div class="col-span-full rounded-xl bg-slate-950/90 border border-amber-400/35 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-black">
                <span class="text-amber-200">📱 סה״כ ממופים כעת: <strong class="text-yellow-300">${totalMappedPhones}</strong> טלפונים</span>
                <span class="${housesWithTwoPlus >= 8 ? 'text-emerald-300' : 'text-sky-300'}">
                    👥 ${housesWithTwoPlus} / ${houses.length} בתים עם 2+ טלפונים (זוגות מוכנים)
                </span>
            </div>
        `;

        const cardsHtml = houses.map((h) => {
            const phones = Array.isArray(h.phones) ? h.phones : [];
            const badgeClass = phones.length >= 2
                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                : phones.length === 1
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                    : 'bg-slate-800 border-slate-600 text-slate-400';

            const chipsHtml = phones.length > 0
                ? phones.map((p) => {
                    const clean = data.normalizePhone(p);
                    const isOnline = connectedPhonesSet.has(clean);
                    return `
                        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-black ${
                            isOnline
                                ? 'bg-emerald-950/80 border-emerald-400/75 text-emerald-100'
                                : 'bg-slate-950/90 border-slate-600 text-slate-200'
                        }">
                            <span title="${isOnline ? 'מחובר על הקו כעת' : 'לא על הקו כרגע'}">${isOnline ? '🟢' : '⚪'}</span>
                            <span dir="ltr" class="font-display tracking-wide">${escapeHtml(clean)}</span>
                            <button type="button"
                                    onclick="ClickerHub.removePhoneFromHouseQuick(${h.id}, '${escapeHtml(clean)}')"
                                    class="w-4 h-4 rounded-full bg-slate-800 hover:bg-rose-600 text-slate-300 hover:text-white flex items-center justify-center text-[10px] leading-none transition"
                                    title="הסר מספר זה בלבד">
                                ✕
                            </button>
                        </span>
                    `;
                }).join('')
                : '<span class="text-[11px] font-bold text-slate-500">טרם שויכו טלפונים לבית זה</span>';

            return `
                <div class="rounded-xl bg-slate-900/90 border border-slate-700 p-3 flex flex-col gap-2">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-xs font-black text-amber-200 flex items-center gap-1.5 truncate">
                            <span>${h.icon}</span>
                            <span class="truncate">${escapeHtml(h.name)}</span>
                        </span>
                        <span class="px-2 py-0.5 rounded-full border text-[10px] font-black shrink-0 ${badgeClass}">
                            ${phones.length} טל׳
                        </span>
                    </div>

                    <div class="flex flex-wrap items-center gap-1.5 min-h-[28px]">
                        ${chipsHtml}
                    </div>

                    <div class="flex items-center gap-1.5 pt-1 border-t border-slate-800">
                        <input id="phoneQuickAdd_${h.id}" data-quick-house-id="${h.id}" type="text" dir="ltr"
                               value="${escapeHtml(drafts[h.id] || '')}"
                               onkeydown="if(event.key==='Enter'){event.preventDefault(); ClickerHub.addPhoneFromInput(${h.id});}"
                               placeholder="הוסף מספר (Enter)..."
                               class="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-black/75 border border-slate-600 text-xs font-bold text-slate-100 focus:border-amber-400 focus:outline-none">
                        <button type="button" onclick="ClickerHub.addPhoneFromInput(${h.id})"
                                class="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs shrink-0 transition">
                            ➕ הוסף
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        mapList.innerHTML = pauseNoticeHtml + summaryBarHtml + cardsHtml;
    }

    function renderModalContents() {
        const data = getData();
        if (!data) return;

        const settings = data.getSettings();
        const shareUrl = buildOverseasShareUrl();

        const urlInput = document.getElementById('clickerUrlInput');
        if (urlInput) urlInput.value = getServerUrl();

        const pinInput = document.getElementById('overseasPinInput');
        if (pinInput) pinInput.value = settings.familyPin || '2026';

        const playUrlInput = document.getElementById('overseasPlayUrlInput');
        if (playUrlInput) playUrlInput.value = shareUrl;

        const regUrlInput = document.getElementById('registerShareUrlInput');
        if (regUrlInput) regUrlInput.value = buildRegisterShareUrl();

        const remUrlInput = document.getElementById('remoteShareUrlInput');
        if (remUrlInput) remUrlInput.value = buildRemoteShareUrl();

        const qrImg = document.getElementById('overseasQrImg');
        if (qrImg) qrImg.src = buildQrImageUrl(shareUrl);

        const houses = data.getHouses();

        const simSelect = document.getElementById('simHouseSelect');
        if (simSelect) {
            const prev = simSelect.value;
            simSelect.innerHTML = houses.map((h) =>
                `<option value="${h.id}">${h.icon} ${h.name}</option>`
            ).join('');
            if (prev) simSelect.value = prev;
        }

        renderPhoneMappingSection();
        updateOverseasUI();
        updateLobbyHeaderAndModalUI();
        updateConnectionUI(state.wsConnected ? 'connected' : 'offline');
    }

    function openModal() {
        pauseForModal();
        requestLobbyRefresh();
        renderModalContents();
        const modal = document.getElementById('clickerModal');
        if (modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
        }
    }

    function closeModal() {
        const modal = document.getElementById('clickerModal');
        if (modal) {
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }
        resumeAfterModal();
    }

    function saveAndConnect() {
        const urlInput = document.getElementById('clickerUrlInput');
        const data = getData();
        if (urlInput && data) {
            const newUrl = urlInput.value.trim() || 'https://hanukkah-clickers.onrender.com';
            data.saveSettings({ serverUrl: newUrl });
        }
        connect();
        showToast('🔌 שומר כתובת ומתחבר לשרת הקליקרים...');
    }

    function savePhoneMappings() {
        const data = getData();
        if (!data) return;

        // איסוף מספרים שהוקלדו בתיבות ההוספה המהירה גם אם המשתמש לא לחץ על ➕ לפני "שמור"
        document.querySelectorAll('#phoneMappingList input[data-quick-house-id]').forEach((inp) => {
            const hId = Number(inp.getAttribute('data-quick-house-id'));
            const rawVal = String(inp.value || '').trim();
            if (!hId || !rawVal) return;
            rawVal.split(/[,;\r\n]+/).forEach((part) => {
                const clean = data.normalizePhone(part);
                if (clean && clean.length >= 7) {
                    data.addPhoneToHouse(hId, clean);
                }
            });
            inp.value = '';
        });

        // תמיכה לאחור אם קיימים שדות טקסט מלאים
        const legacyInputs = document.querySelectorAll('#phoneMappingList input[data-house-id]');
        if (legacyInputs.length > 0) {
            const map = {};
            legacyInputs.forEach((inp) => {
                map[inp.getAttribute('data-house-id')] = inp.value;
            });
            data.savePhoneMappings(map);
        }

        const pinInput = document.getElementById('overseasPinInput');
        if (pinInput && pinInput.value.trim()) {
            data.saveSettings({ familyPin: pinInput.value.trim() });
        }

        const totalMapped = data.getHouses().reduce((sum, h) => sum + (Array.isArray(h.phones) ? h.phones.length : 0), 0);
        syncStateToServer(null, { forceClearPhones: totalMapped === 0 });
        showToast(`💾 מיפוי ${totalMapped} הטלפונים וקוד ה-PIN נשמרו וסונכרנו לשרת!`);
        closeModal();
    }

    function simulateVote(digit, explicitHouseId) {
        const simSelect = document.getElementById('simHouseSelect');
        const houseId = Number(explicitHouseId || (simSelect && simSelect.value) || 1);
        const answer = String(digit || '1');

        if (state.phase !== 'answering' && state.phase !== 'buzzer_waiting') {
            showToast('⏳ פתח שאלה ושעון עצר (או באזזר) כדי לבדוק הצבעה');
            return;
        }

        const simPhone = makeSimPhoneForHouse(houseId);

        if (state.wsConnected) {
            sendWs({
                type: 'SIMULATE_VOTE',
                phone: simPhone,
                houseId,
                answer
            });
        } else {
            const elapsed = Math.max(120, Date.now() - state.answerStartTime);
            processIncomingVote(simPhone, answer, elapsed, houseId, 'sim');
        }
    }

    // =========================================================================
    // 11. אתחול וחשיפת window.ClickerHub
    // =========================================================================
    function init() {
        if (state.isInitialized) return;
        state.isInitialized = true;
        state.roomCode = detectRoomCodeFromUrl();
        updateVideoControlsUI();
        window.addEventListener('online', () => {
            if (!state.wsConnected) {
                state.reconnectAttempts = 0;
                connect();
            }
        });
        connect();
    }

    window.ClickerHub = {
        init,
        connect,
        isConnected: () => state.wsConnected,
        getRoomCode,
        createNewRoom,
        getOutboxLength: () => state.outboxQueue.length,
        getPhase: () => state.phase,
        isPaused: isTimerPaused,
        getVotes: getVotesArray,
        getOnlinePlayers: () => state.onlinePlayers.slice(),
        getLobbyData: () => state.lobby,
        getLastRevealSummary: () => state.lastRevealSummary,
        getBuzzerWinner: () => state.buzzerWinner,
        getCurrentTimings: () => state.currentTimings,
        buildOverseasShareUrl,
        buildRegisterShareUrl,
        buildRemoteShareUrl,
        buildQrImageUrl,

        setStudioMood,
        syncStateToServer,
        requestLobbyRefresh,
        quickMapUnmappedPhone,
        addPhoneFromInput,
        removePhoneFromHouseQuick,
        clearVoteBubbles,
        spawnVoteBubble,
        spawnOverseasCheerBubble,
        showAiRoastBanner,
        hideAiRoastBanner,
        showAiCommentaryBanner,
        precacheRoomNamesIfNeeded,
        triggerLiveAiCommentary,

        getStopwatchSVGMarkup,
        startQuestionFlow,
        skipReadDelay,
        openAnswerWindow,
        closeAndReveal,

        setGlobalFreeze,
        togglePause,
        pauseForModal,
        resumeAfterModal,
        rerunQuestion,

        startAutoAdvance,
        cancelAutoAdvance,
        updateAutoAdvanceBadge,

        startBuzzerRound,
        stopRound,
        stopAllTimers,

        toggleVideoPip,
        closeVideoPip,
        toggleVideoExpanded,
        toggleSalonBroadcast,
        toggleSalonCamera,
        toggleSalonMic,
        toggleSalonSpeaker,
        toggleTalkWithOverseas,
        updateVideoControlsUI,

        openModal,
        closeModal,
        copyOverseasLink,
        copyRegisterLink,
        copyRemoteLink,
        saveAndConnect,
        savePhoneMappings,
        simulateVote
    };
})();