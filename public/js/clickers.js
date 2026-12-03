/* ============================================================================
   המרוץ לאור - משפחת תורג'מן (מהדורת אולפן פרימיום v2 – שלב ד׳)
   מנוע קליקרים חי, שעון עצר עגול, בועות הצבעה וסנכרון חו״ל: public/js/clickers.js
   חושף את האובייקט הגלובלי: window.ClickerHub

   כולל:
   1. חיבור WebSocket עם Heartbeat (כל 20 שנ׳) וסנכרון מלא לאחים בחו״ל (/play)
   2. בועות הצבעה תלת-ממדיות פורחות בצד המסך (4.5 שנ׳) + חיווי הקשה כפולה + ד״שים מחו״ל
   3. התרעת נר הזהב ×2 קולנועית לפני שאלה כפולת ניקוד
   4. הנפשת 4 התשובות אחת-אחת בזה אחר זה (Staggered Entrance) לפי קצב ההגדרות
   5. תאורת אולפן חכמה (reading / answering / urgent / golden / reveal)
   6. שילוב מדויק של 33 קולות המנחה האנושי ופעימת המתח האולפנית
   7. קיצורי במאי: השהיית/המשך שעון (togglePause) והרצת שאלה מחדש (rerunQuestion)
   ============================================================================ */

(function () {
    'use strict';

    // קבועים לחישוב היקף מעגל שעון העצר ה-SVG (רדיוס 46)
    const CIRCLE_RADIUS = 46;
    const CIRCLE_CIRCUMFERENCE = 2 * Math.PI * CIRCLE_RADIUS;

    // קידומת טלפון וירטואלית זהה ל-server.js (משמשת גם לסימולטור וגם לחו״ל /play)
    const SIM_PHONE_PREFIX = '05999900';

    // =========================================================================
    // 1. מצב פנימי של מרכז הקליקרים, השעון והסנכרון
    // =========================================================================
    const state = {
        ws: null,
        wsConnected: false,
        reconnectTimer: null,
        heartbeatTimer: null,
        isInitialized: false,

        // מצב סיבוב פעיל: idle | golden_alert | reading | answering | revealed | buzzer_waiting | buzzer_locked
        phase: 'idle',
        paused: false,
        roundId: null,
        currentQuestion: null,
        currentMeta: {},
        answerStartTime: 0,
        lastTickAt: 0,
        phaseRemainingMs: 0,
        phaseTotalMs: 0,
        lastTickSecond: -1,
        urgentTriggered: false,
        allLockedPending: false,

        // רשימת אחים מחו"ל מחוברים ב-/play
        onlinePlayers: [],

        // מפת הצבעות לשאלה הנוכחית: houseId -> voteEntry
        votes: new Map(),
        lastRevealSummary: null,
        buzzerWinner: null,

        // גיבוי ניקוד ורצפים לפני חשיפה (כדי ש-"הרץ שאלה מחדש" ישחזר נקי ללא כפל נקודות!)
        preRevealHouseBackup: null,

        // טיימרים
        stopwatchTimer: null,
        autoAdvanceTimer: null,
        autoAdvanceSec: 0,
        staggerTimers: [],
        goldenAlertTimer: null,
        allLockedTimer: null,

        // מאזיני תצוגה שמועברים מ-views.js / app.js
        callbacks: {
            onPhaseChange: null,
            onVotesChanged: null,
            onReveal: null,
            onAutoAdvance: null,
            onBuzzerWin: null
        }
    };

    // =========================================================================
    // 2. כלי עזר פנימיים, מצב אולפן והודעות
    // =========================================================================
    function getData() {
        return window.GameData || null;
    }

    function getAudio() {
        return window.AudioFX || null;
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
            if (window.GameApp && typeof window.GameApp.showToast === 'function') {
                window.GameApp.showToast(msg);
                return;
            }
            const el = document.getElementById('appToast');
            if (!el) return;
            el.textContent = msg;
            el.classList.remove('hidden');
            setTimeout(() => el.classList.add('hidden'), 2800);
        } catch (err) {}
    }

    /**
     * החלפת תאורת האולפן החכמה על ה-body (רעיון 1)
     */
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

    function buildWsUrl(httpUrl) {
        let clean = String(httpUrl || '').trim().replace(/\/+$/, '');
        if (!clean) clean = 'https://hanukkah-clickers.onrender.com';
        if (clean.startsWith('https://')) return clean.replace('https://', 'wss://');
        if (clean.startsWith('http://')) return clean.replace('http://', 'ws://');
        if (clean.startsWith('ws://') || clean.startsWith('wss://')) return clean;
        return 'wss://' + clean;
    }

    function makeSimPhoneForHouse(houseId) {
        return SIM_PHONE_PREFIX + String(houseId).padStart(2, '0');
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

        return data.findHouseByPhone(clean);
    }

    // =========================================================================
    // 3. בועות הצבעה חיות פורחות בצד המסך + הקשה כפולה + ד״שים מחו״ל
    // =========================================================================
    function appendSideBubble(html, extraClass = '', durationMs = 4500) {
        const container = document.getElementById('liveVoteBubbles');
        if (!container) return;

        // הגבלה ל-6 בועות פעילות כדי שלא יציפו את המסך
        while (container.children.length >= 6) {
            container.removeChild(container.firstElementChild);
        }

        const bubble = document.createElement('div');
        bubble.className = `vote-bubble-item ${extraClass}`.trim();
        bubble.innerHTML = html;
        container.appendChild(bubble);

        setTimeout(() => {
            bubble.classList.add('bubble-leaving');
        }, Math.max(400, durationMs - 380));

        setTimeout(() => {
            if (bubble.parentNode) {
                bubble.parentNode.removeChild(bubble);
            }
        }, durationMs + 50);
    }

    function spawnVoteBubble(voteEntry) {
        const overseasTag = voteEntry.source === 'web'
            ? '<span class="px-1.5 py-0.5 rounded-md bg-cyan-400/25 border border-cyan-300/60 text-cyan-200 text-[10px] font-black">✈️ חו״ל</span>'
            : '';

        const html = `
            <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2 min-w-0">
                    <span class="text-2xl shrink-0 drop-shadow">${voteEntry.houseIcon}</span>
                    <div class="min-w-0 leading-tight">
                        <div class="font-display font-black text-sm text-white truncate">${escapeHtml(voteEntry.houseShortName)}</div>
                        <div class="flex items-center gap-1.5 mt-0.5">
                            <span class="text-[11px] font-black text-emerald-300">נעל תשובה! ⚡</span>
                            ${overseasTag}
                        </div>
                    </div>
                </div>
                <span class="px-2 py-0.5 rounded-lg bg-slate-950/80 border border-amber-300/50 font-display font-black text-xs text-yellow-200 shrink-0">
                    ${escapeHtml(voteEntry.elapsedSec)} שנ׳
                </span>
            </div>
            <div class="vote-bubble-progress"></div>
        `;
        appendSideBubble(html, '', 4500);
    }

    function spawnDuplicateBubble(houseName, houseIcon) {
        const html = `
            <div class="flex items-center gap-2">
                <span class="text-xl shrink-0">${houseIcon || '🔒'}</span>
                <div class="min-w-0 leading-tight">
                    <div class="font-display font-black text-xs text-slate-200 truncate">${escapeHtml(houseName || 'הבית')} כבר ננעל!</div>
                    <div class="text-[10px] font-bold text-slate-400">ההקשה הראשונה קובעת 🔒</div>
                </div>
            </div>
            <div class="vote-bubble-progress" style="animation-duration: 3s; background: #94a3b8;"></div>
        `;
        appendSideBubble(html, 'vote-bubble-dup', 3000);
    }

    function spawnOverseasCheerBubble(msg) {
        const html = `
            <div class="flex items-center gap-2.5">
                <span class="text-3xl shrink-0 animate-bounce">${escapeHtml(msg.emoji || '✈️👏')}</span>
                <div class="min-w-0 leading-tight">
                    <div class="text-[10px] font-black text-cyan-300">✈️ ד״ש חי מחו״ל • ${escapeHtml(msg.houseName || '')}</div>
                    <div class="font-display font-black text-sm text-white leading-snug">${escapeHtml(msg.message || 'מחיאות כפיים סוערות!')}</div>
                </div>
            </div>
            <div class="vote-bubble-progress" style="animation-duration: 5.2s; background: linear-gradient(90deg, #22d3ee, #fde047);"></div>
        `;
        appendSideBubble(html, 'overseas-cheer-bubble', 5200);
    }

    function clearVoteBubbles() {
        const container = document.getElementById('liveVoteBubbles');
        if (container) container.innerHTML = '';
    }

    // =========================================================================
    // 4. חיבור WebSocket, Heartbeat כל 20 שנ׳ וסנכרון אחים מחו״ל (/play)
    // =========================================================================
    function updateOverseasUI() {
        const count = state.onlinePlayers.length;

        // תגית בסרגל העליון
        const badge = document.getElementById('overseasPlayersBadge');
        const badgeText = document.getElementById('overseasPlayersCountText');
        if (badge && badgeText) {
            if (count > 0) {
                badge.classList.remove('hidden');
                badge.classList.add('inline-flex');
                badgeText.textContent = `חו״ל: ${count}`;
            } else {
                badge.classList.add('hidden');
                badge.classList.remove('inline-flex');
            }
        }

        // מונה ורשימה בחלונית הקליקרים
        const modalBadge = document.getElementById('overseasModalCountBadge');
        if (modalBadge) {
            modalBadge.textContent = `מחוברים כעת: ${count}`;
        }

        const listEl = document.getElementById('overseasPlayersList');
        if (listEl) {
            if (count === 0) {
                listEl.innerHTML = 'שלחו את הקישור לאחים בחו״ל (בוואטסאפ / מייל) – הם נכנסים, בוחרים בית ומשתתפים איתכם באותה שנייה!';
            } else {
                listEl.innerHTML = `
                    <div class="flex flex-wrap items-center gap-1.5">
                        <span class="text-cyan-300 font-black">מחוברים בשידור חי:</span>
                        ${state.onlinePlayers.map((p) => `
                            <span class="px-2.5 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/50 text-white text-xs font-black">
                                ${p.houseIcon || '✈️'} ${escapeHtml(p.houseName)}${p.playerName && p.playerName !== p.houseName ? ` (${escapeHtml(p.playerName)})` : ''}
                            </span>
                        `).join('')}
                    </div>
                `;
            }
        }
    }

    function updateConnectionUI(status) {
        const dot = document.getElementById('clickerStatusDot');
        const txt = document.getElementById('clickerStatusText');
        const modalStatus = document.getElementById('clickerModalStatus');

        if (status === 'connected') {
            if (dot) dot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]';
            if (txt) txt.textContent = 'קליקרים מחוברים';
            if (modalStatus) {
                modalStatus.textContent = 'מחובר בשידור חי ✅';
                modalStatus.className = 'px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-xs font-black text-emerald-300';
            }
        } else if (status === 'connecting') {
            if (dot) dot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse';
            if (txt) txt.textContent = 'מתחבר...';
            if (modalStatus) {
                modalStatus.textContent = 'מתחבר לשרת... ⏳';
                modalStatus.className = 'px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-xs font-black text-amber-300';
            }
        } else {
            if (dot) dot.className = 'w-2.5 h-2.5 rounded-full bg-rose-500';
            if (txt) txt.textContent = 'מצב מקומי';
            if (modalStatus) {
                modalStatus.textContent = 'לא מחובר (ניתן לבדוק בסימולטור)';
                modalStatus.className = 'px-3 py-1 rounded-full bg-rose-500/20 border border-rose-400/50 text-xs font-black text-rose-300';
            }
        }
    }

    function sendWs(payload) {
        try {
            if (state.ws && state.ws.readyState === WebSocket.OPEN) {
                state.ws.send(JSON.stringify(payload));
                return true;
            }
        } catch (err) {}
        return false;
    }

    function syncStateToServer(screenOverride = null) {
        const data = getData();
        if (!data) return;
        const settings = data.getSettings();
        const payload = {
            type: 'SYNC_GAME_STATE',
            pin: settings.familyPin || '2026',
            houses: data.getHouses()
        };
        if (screenOverride && typeof screenOverride === 'object') {
            payload.screen = screenOverride;
        }
        sendWs(payload);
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
            sendWs({ type: 'PING' });
        }, 20000);
    }

    function scheduleReconnect() {
        if (state.reconnectTimer) return;
        state.reconnectTimer = setTimeout(() => {
            state.reconnectTimer = null;
            connect();
        }, 4000);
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
                updateConnectionUI('connected');
                sendWs({ type: 'REGISTER_PROJECTOR' });
                syncStateToServer();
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

        if (msg.type === 'SYNC_STATE') {
            if (Array.isArray(msg.onlinePlayers)) {
                state.onlinePlayers = msg.onlinePlayers;
                updateOverseasUI();
            }
            return;
        }

        if (msg.type === 'PLAYERS_UPDATED') {
            if (Array.isArray(msg.onlinePlayers)) {
                state.onlinePlayers = msg.onlinePlayers;
                updateOverseasUI();
            }
            if (msg.joined) {
                const audio = getAudio();
                if (audio) audio.playSfx('bonus');
                showToast(`✈️ ${msg.joined.houseName} התחברו בשידור חי מחו״ל!`);
                spawnOverseasCheerBubble({
                    emoji: '✈️🎉',
                    houseName: msg.joined.houseName,
                    message: 'התחברנו בשידור חי מעבר לים!'
                });
            }
            return;
        }

        if (msg.type === 'VOTE_RECEIVED' && msg.vote) {
            if (state.roundId && msg.roundId && String(msg.roundId) !== String(state.roundId)) {
                return;
            }
            processIncomingVote(
                msg.vote.phone,
                msg.vote.answer,
                msg.vote.elapsedMs,
                msg.vote.houseId,
                msg.vote.source
            );
            return;
        }

        if (msg.type === 'DUPLICATE_VOTE') {
            const house = resolveHouse(msg.phone, msg.houseId);
            const audio = getAudio();
            if (audio) audio.playSfx('duplicate');
            spawnDuplicateBubble(
                (house && house.shortName) || msg.houseName || 'הבית',
                house ? house.icon : '🔒'
            );
            return;
        }

        if (msg.type === 'OVERSEAS_CHEER') {
            spawnOverseasCheerBubble(msg);
            const audio = getAudio();
            if (audio) {
                audio.playSfx('cheer');
                audio.burstGoldSparks(35);
                if (state.phase === 'idle' || state.phase === 'revealed') {
                    audio.playHost('host_overseas_hello', { interrupt: false });
                }
            }
        }
    }

    // =========================================================================
    // 5. קליטת הצבעות בזמן אמת (שאלות + בועות + מד 10 בתים + באזזר)
    // =========================================================================
    function processIncomingVote(rawPhone, rawAnswer, serverElapsedMs, explicitHouseId = null, source = 'phone') {
        const answer = String(rawAnswer || '').trim();
        if (!['1', '2', '3', '4'].includes(answer)) return;

        const house = resolveHouse(rawPhone, explicitHouseId);
        if (!house) {
            const data = getData();
            const cleanNum = data ? data.normalizePhone(rawPhone) : rawPhone;
            showToast(`📞 התקבלה הקשה ממספר לא ממופה: ${cleanNum} (מפה ב-📞 קליקרים)`);
            return;
        }

        const elapsedMs = typeof serverElapsedMs === 'number' && serverElapsedMs > 0
            ? serverElapsedMs
            : Math.max(1, Date.now() - state.answerStartTime);

        // --- מצב באזזר (נר 3: אבא המורה) ---
        if (state.phase === 'buzzer_waiting') {
            state.phase = 'buzzer_locked';
            state.buzzerWinner = {
                houseId: house.id,
                houseName: house.name,
                houseShortName: house.shortName,
                houseIcon: house.icon,
                houseColor: house.color,
                phone: rawPhone,
                answer,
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

        // --- מצב שאלת קליקרים רגילה ---
        if (state.phase !== 'answering' || state.paused || state.allLockedPending) return;

        // בדיקת הקשה כפולה גם בצד הדפדפן
        if (state.votes.has(house.id)) {
            const audio = getAudio();
            if (audio) audio.playSfx('duplicate');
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
            answer,
            source,
            elapsedMs,
            elapsedSec: (elapsedMs / 1000).toFixed(2),
            timestamp: Date.now()
        };

        state.votes.set(house.id, voteEntry);

        // הפעלת צליל קליטה ובועה פורחת בצד המסך!
        const audio = getAudio();
        if (audio) audio.playSfx('vote');
        spawnVoteBubble(voteEntry);

        // סימון הבית בלוח התחתון ובמד ה-10 בתים העליון
        if (window.GameApp && typeof window.GameApp.markHouseVoted === 'function') {
            window.GameApp.markHouseVoted(house.id);
        }

        if (typeof state.callbacks.onVotesChanged === 'function') {
            state.callbacks.onVotesChanged(getVotesArray());
        }

        // אם כל 10 הבתים כבר נעלו תשובה — עוצרים שעון, מנחה מריע וחושפים!
        const data = getData();
        const totalHouses = data ? data.getHouses().length : 10;
        if (state.votes.size >= totalHouses) {
            state.allLockedPending = true;
            stopCountdownTimerOnly();
            if (audio) {
                audio.stopThinkingPulse();
                audio.playSfx('allLocked');
            }
            updateStopwatchVisual(0, 1, 'stopwatch-phase-done', '🔥 כולם נעלו!', 'חושפים!');

            if (audio && audio.isHostVoiceEnabled && audio.isHostVoiceEnabled()) {
                audio.playHost('host_all_locked', {
                    interrupt: true,
                    maxDurationMs: 4200,
                    onEnd: () => {
                        state.allLockedPending = false;
                        closeAndReveal();
                    }
                });
            } else {
                state.allLockedTimer = setTimeout(() => {
                    state.allLockedPending = false;
                    closeAndReveal();
                }, 450);
            }
        }
    }

    function getVotesArray() {
        return Array.from(state.votes.values()).sort((a, b) => a.elapsedMs - b.elapsedMs);
    }

    // =========================================================================
    // 6. ניהול טיימרים, שעון עצר עגול והנפשת 4 התשובות אחת-אחת
    // =========================================================================
    function clearStaggerTimers() {
        state.staggerTimers.forEach((id) => clearTimeout(id));
        state.staggerTimers = [];
    }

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
        clearStaggerTimers();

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

        const audio = getAudio();
        if (audio) {
            audio.stopThinkingPulse();
        }

        state.lastTickSecond = -1;
        state.paused = false;
        state.allLockedPending = false;
    }

    function notifyPhaseChange() {
        if (typeof state.callbacks.onPhaseChange === 'function') {
            state.callbacks.onPhaseChange(state.phase, state.paused);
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

        if (numEl) {
            numEl.textContent = String(Math.max(0, Math.ceil(remainingSec)));
        }

        if (labelEl && typeof topLabel === 'string') {
            labelEl.textContent = topLabel;
        }

        if (subEl && typeof subLabel === 'string') {
            subEl.textContent = subLabel;
        }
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

    /**
     * חושף את 4 תיבות התשובה אחת-אחת בזה אחר זה (Staggered Entrance) עם צליל Pop עולה
     */
    function revealAllOptionsImmediate() {
        clearStaggerTimers();
        ['1', '2', '3', '4'].forEach((digit) => {
            const card = document.getElementById(`optionCard_${digit}`);
            if (card) {
                card.classList.remove('option-hidden-pre');
                card.classList.add('option-stagger-in');
            }
        });
    }

    function runOptionsStaggerAnimation() {
        clearStaggerTimers();
        const data = getData();
        const audio = getAudio();
        const stepMs = data && typeof data.getAnimStepMs === 'function' ? data.getAnimStepMs() : 600;
        const startDelayMs = 550;

        ['1', '2', '3', '4'].forEach((digit, idx) => {
            const timerId = setTimeout(() => {
                const card = document.getElementById(`optionCard_${digit}`);
                if (card) {
                    card.classList.remove('option-hidden-pre');
                    card.classList.add('option-stagger-in');
                }
                if (audio) {
                    audio.playSfx(`pop${digit}`);
                }
            }, startDelayMs + idx * stepMs);

            state.staggerTimers.push(timerId);
        });
    }

    /**
     * בוחר איזה קטע מנחה להשמיע בעליית השאלה (מבלי לחפור בכל שאלה)
     */
    function triggerReadingHostCue() {
        const audio = getAudio();
        if (!audio || !audio.isHostVoiceEnabled || !audio.isHostVoiceEnabled()) return;

        const meta = state.currentMeta || {};
        const stageId = Number(meta.stageId || 0);
        const idx = Number(meta.itemIndex || 0);

        if (stageId === 4 && idx === 0) {
            audio.playHost('host_s4_men', { interrupt: true });
            return;
        }
        if (stageId === 4 && idx === 1) {
            audio.playHost('host_s4_women', { interrupt: true });
            return;
        }
        if (stageId === 6 && (idx === 0 || idx % 3 === 0)) {
            audio.playHost('host_s6_cert', { interrupt: true });
            return;
        }
        if (idx === 0) {
            audio.playHost('host_question_intro', { interrupt: false });
        } else if (idx % 3 === 0) {
            audio.playHost('host_options_reveal', { interrupt: false });
        }
    }

    /**
     * התחלת מחזור שאלה v2: התרעת נר זהב (אם יש) -> קריאה + הנפשת תשובות -> מענה -> חשיפה
     */
    function startQuestionFlow(questionObj, callbacks, meta = {}) {
        stopAllTimers();
        clearVoteBubbles();

        state.currentQuestion = questionObj;
        state.currentMeta = Object.assign({}, meta || {});
        state.votes.clear();
        state.lastRevealSummary = null;
        state.buzzerWinner = null;
        state.preRevealHouseBackup = null;
        state.urgentTriggered = false;
        state.paused = false;
        state.roundId = `q_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        state.callbacks = Object.assign({
            onPhaseChange: null,
            onVotesChanged: null,
            onReveal: null,
            onAutoAdvance: null,
            onBuzzerWin: null
        }, callbacks || {});

        if (window.GameApp && typeof window.GameApp.clearVotedMarks === 'function') {
            window.GameApp.clearVotedMarks();
        }

        // התרעת נר הזהב ×2 קולנועית לפני שאלות כפולות ניקוד!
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
        const finishAlert = () => {
            if (advanced || state.phase !== 'golden_alert') return;
            advanced = true;
            if (state.goldenAlertTimer) {
                clearTimeout(state.goldenAlertTimer);
                state.goldenAlertTimer = null;
            }
            hideGoldenAlertOverlay();
            beginReadingPhase();
        };

        if (audio && audio.isHostVoiceEnabled && audio.isHostVoiceEnabled()) {
            audio.playHost('host_golden_alert', {
                interrupt: true,
                maxDurationMs: 6500,
                onEnd: finishAlert
            });
            state.goldenAlertTimer = setTimeout(finishAlert, 6800);
        } else {
            state.goldenAlertTimer = setTimeout(finishAlert, 2400);
        }
    }

    function beginReadingPhase() {
        if (!state.currentQuestion) return;
        stopCountdownTimerOnly();

        const data = getData();
        const settings = data ? data.getSettings() : { readDelaySec: 8, answerDurationSec: 10 };
        const readDelaySec = Math.max(0, Math.min(15, Number(settings.readDelaySec ?? 8)));
        const q = state.currentQuestion;
        const meta = state.currentMeta || {};

        // שידור שלב הקריאה מיד לאחים בחו"ל (/play) כדי שיקראו יחד עם הסלון!
        sendWs({
            type: 'START_READING',
            roundId: state.roundId,
            stageId: meta.stageId || null,
            stageTitle: meta.stageTitle || '',
            questionTag: q.tag || '',
            questionTitle: q.title || '',
            questionText: q.question || q.title || '',
            options: Array.isArray(q.options) ? q.options : [],
            isGolden: Boolean(q.isGolden),
            isPoll: Boolean(q.isPoll),
            durationSec: Number(settings.answerDurationSec ?? 10),
            readDelaySec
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
        state.phaseTotalMs = readDelaySec * 1000;
        state.phaseRemainingMs = state.phaseTotalMs;
        state.lastTickAt = Date.now();

        setStudioMood(q.isGolden ? 'golden' : 'reading');
        notifyPhaseChange();

        // הנפשת 4 התשובות אחת-אחת + הנחיית פתיחה עדינה
        runOptionsStaggerAnimation();
        triggerReadingHostCue();

        updateStopwatchVisual(readDelaySec, readDelaySec, 'stopwatch-phase-read', '⏳ קריאת השאלה', 'היכונו...');

        state.stopwatchTimer = setInterval(() => {
            if (state.paused) {
                state.lastTickAt = Date.now();
                return;
            }
            const now = Date.now();
            const dt = now - state.lastTickAt;
            state.lastTickAt = now;
            state.phaseRemainingMs = Math.max(0, state.phaseRemainingMs - dt);

            const remainingSec = state.phaseRemainingMs / 1000;
            updateStopwatchVisual(remainingSec, readDelaySec, 'stopwatch-phase-read', '⏳ קריאת השאלה', 'היכונו...');

            if (state.phaseRemainingMs <= 0) {
                stopCountdownTimerOnly();
                revealAllOptionsImmediate();
                openAnswerWindow();
            }
        }, 100);
    }

    function skipReadDelay() {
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

    /**
     * שלב 2: פתיחת שעון העצר למענה (10 שניות), תאורת מענה, פעימת מתח והזנקת המנחה
     */
    function openAnswerWindow() {
        if (!state.currentQuestion) return;
        stopCountdownTimerOnly();
        revealAllOptionsImmediate();

        const data = getData();
        const settings = data ? data.getSettings() : { answerDurationSec: 10 };
        const answerDurationSec = Math.max(3, Number(settings.answerDurationSec ?? 10));
        const q = state.currentQuestion;
        const meta = state.currentMeta || {};

        state.phase = 'answering';
        state.paused = false;
        state.urgentTriggered = false;
        state.allLockedPending = false;
        state.answerStartTime = Date.now();
        state.phaseTotalMs = answerDurationSec * 1000;
        state.phaseRemainingMs = state.phaseTotalMs;
        state.lastTickAt = state.answerStartTime;
        state.lastTickSecond = answerDurationSec;

        setStudioMood('answering');
        notifyPhaseChange();

        // פתיחת הסיבוב בשרת (לימות המשיח + /play בחו״ל)
        sendWs({
            type: 'START_ROUND',
            mode: 'quiz',
            roundId: state.roundId,
            stageTitle: meta.stageTitle || '',
            questionTag: q.tag || '',
            questionTitle: q.title || '',
            questionText: q.question || q.title || '',
            options: Array.isArray(q.options) ? q.options : [],
            isGolden: Boolean(q.isGolden),
            isPoll: Boolean(q.isPoll),
            durationSec: answerDurationSec,
            correctAnswer: q.correct || null
        });

        const audio = getAudio();
        if (audio) {
            audio.playSfx('openClickers');
            audio.playHostRandom(['host_clickers_open_1', 'host_clickers_open_2', 'host_clickers_open_3'], { interrupt: true });
            audio.startThinkingPulse(false);
        }

        updateStopwatchVisual(answerDurationSec, answerDurationSec, 'stopwatch-phase-answer', '📞 הצביעו עכשיו!', 'שניות');

        state.stopwatchTimer = setInterval(() => {
            if (state.paused) {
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

            // מעבר דרמטי ל-3 השניות האחרונות (אדרנלין אדום + צעקת מנחה + פעימה מהירה!)
            if (isUrgent && !state.urgentTriggered) {
                state.urgentTriggered = true;
                setStudioMood('urgent');
                const sfx = getAudio();
                if (sfx) {
                    sfx.setThinkingUrgent(true);
                    sfx.playHost('host_urgent_3sec', { interrupt: true });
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

    /**
     * שלב 3: נעילת קליקרים, חישוב ניקוד, תיעוד שיאן מהירות, סנכרון חו״ל וחשיפה
     */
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

        // שמירת גיבוי מצב הבתים לפני חלוקת הנקודות (עבור כפתור "🔁 הרץ שאלה מחדש")
        if (data) {
            state.preRevealHouseBackup = data.getHouses().map((h) => ({
                id: h.id,
                score: Number(h.score) || 0,
                streak: Number(h.streak) || 0
            }));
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

            // תיעוד שיאן המהירות של הנר עבור מצעד המהפכים
            if (winners.length > 0 && data && state.currentMeta && state.currentMeta.stageId) {
                data.recordFastestAnswer(state.currentMeta.stageId, winners[0]);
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

        // שידור תוצאות החשיפה והניקוד המעודכן מיד לאחים בחו״ל (/play)!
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

        // שמע, קונפטי ומנחה אנושי בהתאם לתוצאה
        const audio = getAudio();
        if (audio) {
            if (isPoll) {
                audio.playSfx('victory');
                audio.burstConfetti(95);
                audio.playHost('host_poll_done', { interrupt: true });
            } else if (winners.length > 0) {
                audio.playSfx('victory');
                audio.burstConfetti(winners.length >= 3 ? 125 : 85);
                audio.playHostRandom(['host_reveal_winner_1', 'host_reveal_winner_2'], { interrupt: true });
            } else {
                audio.playSfx('wrong');
                audio.playHost('host_reveal_nobody', { interrupt: true });
            }
        }

        // עדכון לוח 10 הבתים בתחתית עם קפיצות ניקוד
        if (window.GameApp && typeof window.GameApp.renderScoreboard === 'function') {
            window.GameApp.renderScoreboard(scoreDeltas);
        }

        if (typeof state.callbacks.onReveal === 'function') {
            state.callbacks.onReveal(summary);
        }

        // ספירת מעבר אוטומטי אם הזרימה האוטומטית פעילה
        const settings = data ? data.getSettings() : { autoFlow: true, revealDurationSec: 6 };
        if (settings.autoFlow && typeof state.callbacks.onAutoAdvance === 'function') {
            const revealSec = Math.max(2, Number(settings.revealDurationSec ?? 6));
            startAutoAdvance(revealSec, state.callbacks.onAutoAdvance);
        } else {
            updateAutoAdvanceBadge('');
        }
    }

    // =========================================================================
    // 7. קיצורי במאי: השהיה/המשך (togglePause) והרצת שאלה מחדש (rerunQuestion)
    // =========================================================================
    function togglePause() {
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

    /**
     * מריץ את השאלה הנוכחית מחדש נקי (אם כבר נחשפה — משחזר את הניקוד של הבתים לפני השאלה הזו!)
     */
    function rerunQuestion() {
        if (!state.currentQuestion) return;

        const data = getData();
        const audio = getAudio();

        // אם השאלה כבר נחשפה וחילקה נקודות — מחזירים בדיוק לניקוד שלפניה כדי שלא יהיה כפל!
        if (state.phase === 'revealed' && Array.isArray(state.preRevealHouseBackup) && data) {
            state.preRevealHouseBackup.forEach((snap) => {
                data.setHouseScoreExact(snap.id, snap.score);
                data.setHouseStreak(snap.id, snap.streak);
            });
            if (window.GameApp && typeof window.GameApp.renderScoreboard === 'function') {
                window.GameApp.renderScoreboard();
            }
            syncStateToServer();
        }

        if (audio) {
            audio.stopHostVoice(false);
            audio.playSfx('click');
        }

        showToast('🔁 מריץ את השאלה מחדש...');

        if (window.GameApp && typeof window.GameApp.refreshCurrentView === 'function') {
            window.GameApp.refreshCurrentView(true);
        }
    }

    // =========================================================================
    // 8. מעבר אוטומטי בין שאלות (תומך גם ב-Pause!)
    // =========================================================================
    function updateAutoAdvanceBadge(customText) {
        const text = typeof customText === 'string'
            ? customText
            : state.paused
                ? '⏸️ מעבר אוטומטי מושהה'
                : `מעבר אוטומטי בעוד ${state.autoAdvanceSec} שנ׳...`;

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
            if (state.paused) {
                updateAutoAdvanceBadge();
                return;
            }
            state.autoAdvanceSec -= 1;
            if (state.autoAdvanceSec <= 0) {
                cancelAutoAdvance();
                if (typeof onComplete === 'function') {
                    onComplete();
                }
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
        updateAutoAdvanceBadge('');
    }

    // =========================================================================
    // 9. מצב באזזר חי לנר 3 (אבא המורה נותן ציון)
    // =========================================================================
    function startBuzzerRound(challengeObj, onBuzzerWin, silentHost = false) {
        stopAllTimers();
        clearVoteBubbles();

        state.currentQuestion = challengeObj;
        state.votes.clear();
        state.buzzerWinner = null;
        state.phase = 'buzzer_waiting';
        state.paused = false;
        state.answerStartTime = Date.now();
        state.roundId = `buzz_${Date.now()}`;
        state.callbacks = {
            onPhaseChange: null,
            onVotesChanged: null,
            onReveal: null,
            onAutoAdvance: null,
            onBuzzerWin: onBuzzerWin || null
        };

        setStudioMood('urgent');

        sendWs({
            type: 'START_ROUND',
            mode: 'buzzer',
            roundId: state.roundId,
            stageTitle: 'נר 3 • אבא המורה נותן ציון',
            questionTitle: (challengeObj && challengeObj.title) || 'באזזר אבא המורה',
            questionText: (challengeObj && challengeObj.prompt) || 'לחץ ראשון לתפוס!',
            correctAnswer: null
        });

        const audio = getAudio();
        if (audio) {
            audio.playSfx('openClickers');
            if (!silentHost) {
                audio.playHost('host_buzzer_open', { interrupt: true });
            }
        }

        notifyPhaseChange();
    }

    function stopRound(nextPhase = 'idle') {
        stopAllTimers();
        clearVoteBubbles();
        state.phase = 'idle';
        sendWs({ type: 'STOP_ROUND', nextPhase });
        notifyPhaseChange();
    }

    // =========================================================================
    // 10. חלונית ניהול הקליקרים, חיבור חו״ל (/play), מיפוי וסימולטור
    // =========================================================================
    function buildOverseasShareUrl() {
        const base = getServerUrl().replace(/\/+$/, '');
        const data = getData();
        const pin = (data && data.getSettings().familyPin) || '2026';
        return `${base}/play?pin=${encodeURIComponent(pin)}`;
    }

    function copyOverseasLink() {
        const url = buildOverseasShareUrl();
        const data = getData();
        const pin = (data && data.getSettings().familyPin) || '2026';

        // שמירה אם המשתמש שינה PIN בחלונית לפני ההעתקה
        const pinInput = document.getElementById('overseasPinInput');
        if (pinInput && data && pinInput.value.trim() && pinInput.value.trim() !== pin) {
            data.saveSettings({ familyPin: pinInput.value.trim() });
            syncStateToServer();
        }

        const freshUrl = buildOverseasShareUrl();
        const urlInput = document.getElementById('overseasPlayUrlInput');
        if (urlInput) urlInput.value = freshUrl;

        try {
            const ta = document.createElement('textarea');
            ta.value = freshUrl;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            if (ok) {
                showToast('📋 הקישור לאחים בחו״ל (/play) הועתק בהצלחה!');
                return;
            }
        } catch (err) {}

        showToast('💡 סמנו והעתיקו את הקישור מהתיבה למעלה');
    }

    function renderModalContents() {
        const data = getData();
        if (!data) return;

        const settings = data.getSettings();
        const urlInput = document.getElementById('clickerUrlInput');
        if (urlInput) {
            urlInput.value = getServerUrl();
        }

        const pinInput = document.getElementById('overseasPinInput');
        if (pinInput) {
            pinInput.value = settings.familyPin || '2026';
        }

        const playUrlInput = document.getElementById('overseasPlayUrlInput');
        if (playUrlInput) {
            playUrlInput.value = buildOverseasShareUrl();
        }

        const houses = data.getHouses();

        // מילוי רשימת הבתים בסימולטור
        const simSelect = document.getElementById('simHouseSelect');
        if (simSelect) {
            const prev = simSelect.value;
            simSelect.innerHTML = houses.map((h) =>
                `<option value="${h.id}">${h.icon} ${h.name}</option>`
            ).join('');
            if (prev) simSelect.value = prev;
        }

        // מילוי שדות מיפוי מספרי טלפון לכל 10 הבתים
        const mapList = document.getElementById('phoneMappingList');
        if (mapList) {
            mapList.innerHTML = houses.map((h) => {
                const phonesStr = Array.isArray(h.phones) ? h.phones.join(', ') : '';
                return `
                    <div class="rounded-xl bg-slate-900/90 border border-slate-700 p-3 flex flex-col gap-1.5">
                        <label for="phoneMapHouse_${h.id}" class="text-xs font-black text-amber-200 flex items-center gap-1.5">
                            <span>${h.icon}</span>
                            <span>${h.name}</span>
                        </label>
                        <input id="phoneMapHouse_${h.id}" data-house-id="${h.id}" type="text" dir="ltr"
                               value="${phonesStr}"
                               placeholder="למשל: 0501234567, 0529876543"
                               class="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-600 text-xs font-bold text-slate-100 focus:border-amber-400 focus:outline-none">
                    </div>
                `;
            }).join('');
        }

        updateOverseasUI();
        updateConnectionUI(state.wsConnected ? 'connected' : 'offline');
    }

    function openModal() {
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

        const map = {};
        const inputs = document.querySelectorAll('#phoneMappingList input[data-house-id]');
        inputs.forEach((inp) => {
            const houseId = inp.getAttribute('data-house-id');
            map[houseId] = inp.value;
        });

        data.savePhoneMappings(map);

        const pinInput = document.getElementById('overseasPinInput');
        if (pinInput && pinInput.value.trim()) {
            data.saveSettings({ familyPin: pinInput.value.trim() });
        }

        syncStateToServer();
        showToast('💾 מיפוי הטלפונים וקוד ה-PIN נשמרו וסונכרנו לשרת!');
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
        connect();
    }

    window.ClickerHub = {
        init,
        connect,
        isConnected: () => state.wsConnected,
        getPhase: () => state.phase,
        isPaused: () => state.paused,
        getVotes: getVotesArray,
        getOnlinePlayers: () => state.onlinePlayers.slice(),
        getLastRevealSummary: () => state.lastRevealSummary,
        getBuzzerWinner: () => state.buzzerWinner,

        setStudioMood,
        syncStateToServer,
        clearVoteBubbles,
        spawnVoteBubble,
        spawnOverseasCheerBubble,

        getStopwatchSVGMarkup,
        startQuestionFlow,
        skipReadDelay,
        openAnswerWindow,
        closeAndReveal,

        togglePause,
        rerunQuestion,

        startAutoAdvance,
        cancelAutoAdvance,
        updateAutoAdvanceBadge,

        startBuzzerRound,
        stopRound,
        stopAllTimers,

        openModal,
        closeModal,
        copyOverseasLink,
        saveAndConnect,
        savePhoneMappings,
        simulateVote
    };
})();