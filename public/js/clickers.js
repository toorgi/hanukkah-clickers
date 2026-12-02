/* ============================================================================
   המרוץ לאור - משפחת תורג'מן (מהדורת אולפן פרימיום)
   מנוע קליקרים חי, שעון עצר עגול ובאזזר: public/js/clickers.js
   חושף את האובייקט הגלובלי: window.ClickerHub
   כולל: חיבור WebSocket לשרת ימות המשיח (Render), מיפוי טלפונים ל-10 הבתים,
   סימולטור בדיקה, שעון עצר עגול (7 שנ' קריאה -> 10 שנ' מענה),
   חישוב מהירות ורצפים, מעבר אוטומטי ומצב באזזר חי לנר 3.
   ============================================================================ */

(function () {
    'use strict';

    // קבועים לחישוב היקף מעגל שעון העצר ה-SVG (רדיוס 46)
    const CIRCLE_RADIUS = 46;
    const CIRCLE_CIRCUMFERENCE = 2 * Math.PI * CIRCLE_RADIUS;

    // מזהי טלפון וירטואליים לסימולטור (מאפשרים בדיקה גם בלי מיפוי טלפונים אמיתי)
    const SIM_PHONE_PREFIX = '05999900';

    // =========================================================================
    // 1. מצב פנימי של מרכז הקליקרים ושעון העצר
    // =========================================================================
    const state = {
        ws: null,
        wsConnected: false,
        reconnectTimer: null,
        isInitialized: false,

        // מצב סיבוב פעיל: idle | reading | answering | revealed | buzzer_waiting | buzzer_locked
        phase: 'idle',
        roundId: null,
        currentQuestion: null,
        answerStartTime: 0,

        // מפת הצבעות לשאלה הנוכחית: houseId -> { houseId, phone, answer, elapsedMs, timestamp }
        votes: new Map(),
        lastRevealSummary: null,
        buzzerWinner: null,

        // טיימרים
        stopwatchTimer: null,
        autoAdvanceTimer: null,
        autoAdvanceSec: 0,
        lastTickSecond: -1,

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
    // 2. כלי עזר פנימיים והודעות
    // =========================================================================
    function getData() {
        return window.GameData || null;
    }

    function getAudio() {
        return window.AudioFX || null;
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

    /**
     * זיהוי בית לפי מספר טלפון (תומך גם בטלפונים אמיתיים ממופים וגם בטלפוני סימולטור)
     */
    function resolveHouseByPhone(rawPhone) {
        const data = getData();
        if (!data) return null;

        const clean = data.normalizePhone(rawPhone);
        if (!clean) return null;

        // בדיקה אם זה מספר סימולטור מובנה (0599990001..0599990010)
        if (clean.startsWith(SIM_PHONE_PREFIX) && clean.length === 10) {
            const simId = parseInt(clean.slice(-2), 10);
            const simHouse = data.getHouseById(simId);
            if (simHouse) return simHouse;
        }

        // חיפוש במיפוי הטלפונים האמיתיים של 10 הבתים
        return data.findHouseByPhone(clean);
    }

    // =========================================================================
    // 3. חיבור WebSocket חי לשרת הענן (Render + ימות המשיח)
    // =========================================================================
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

    function scheduleReconnect() {
        if (state.reconnectTimer) return;
        state.reconnectTimer = setTimeout(() => {
            state.reconnectTimer = null;
            connect();
        }, 4500);
    }

    function connect() {
        if (state.reconnectTimer) {
            clearTimeout(state.reconnectTimer);
            state.reconnectTimer = null;
        }

        // סגירת חיבור ישן אם קיים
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

        if (msg.type === 'VOTE_RECEIVED' && msg.vote) {
            // לוודא שההצבעה שייכת לסיבוב הפעיל הנוכחי
            if (state.roundId && msg.roundId && String(msg.roundId) !== String(state.roundId)) {
                return;
            }
            processIncomingVote(msg.vote.phone, msg.vote.answer, msg.vote.elapsedMs);
        }
    }

    // =========================================================================
    // 4. קליטת הצבעות בזמן אמת (שאלות + באזזר)
    // =========================================================================
    function processIncomingVote(rawPhone, rawAnswer, serverElapsedMs) {
        const answer = String(rawAnswer || '').trim();
        if (!['1', '2', '3', '4'].includes(answer)) return;

        const house = resolveHouseByPhone(rawPhone);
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
                elapsedMs,
                elapsedSec: (elapsedMs / 1000).toFixed(2)
            };

            sendWs({ type: 'STOP_ROUND' });

            const audio = getAudio();
            if (audio) {
                audio.playSfx('buzzer');
                audio.burstGoldSparks(55);
            }

            notifyPhaseChange();
            if (typeof state.callbacks.onBuzzerWin === 'function') {
                state.callbacks.onBuzzerWin(state.buzzerWinner);
            }
            return;
        }

        // --- מצב שאלת קליקרים רגילה ---
        if (state.phase !== 'answering') return;

        // כל בית יכול להצביע פעם אחת בכל שאלה (הקשה ראשונה קובעת)
        if (state.votes.has(house.id)) return;

        state.votes.set(house.id, {
            houseId: house.id,
            houseName: house.name,
            houseShortName: house.shortName,
            houseIcon: house.icon,
            houseColor: house.color,
            phone: rawPhone,
            answer,
            elapsedMs,
            elapsedSec: (elapsedMs / 1000).toFixed(2),
            timestamp: Date.now()
        });

        const audio = getAudio();
        if (audio) audio.playSfx('vote');

        // סימון הבית שהצביע בלוח התחתון
        if (window.GameApp && typeof window.GameApp.markHouseVoted === 'function') {
            window.GameApp.markHouseVoted(house.id);
        }

        if (typeof state.callbacks.onVotesChanged === 'function') {
            state.callbacks.onVotesChanged(getVotesArray());
        }

        // אם כל 10 הבתים כבר ענו — חושפים מיד בלי לחכות!
        const data = getData();
        const totalHouses = data ? data.getHouses().length : 10;
        if (state.votes.size >= totalHouses) {
            closeAndReveal();
        }
    }

    function getVotesArray() {
        return Array.from(state.votes.values()).sort((a, b) => a.elapsedMs - b.elapsedMs);
    }

    // =========================================================================
    // 5. מנוע שעון העצר העגול (7 שניות השהיה -> 10 שניות מענה)
    // =========================================================================
    function stopAllTimers() {
        if (state.stopwatchTimer) {
            clearInterval(state.stopwatchTimer);
            state.stopwatchTimer = null;
        }
        if (state.autoAdvanceTimer) {
            clearInterval(state.autoAdvanceTimer);
            state.autoAdvanceTimer = null;
        }
        state.lastTickSecond = -1;
    }

    function notifyPhaseChange() {
        if (typeof state.callbacks.onPhaseChange === 'function') {
            state.callbacks.onPhaseChange(state.phase);
        }
    }

    /**
     * עדכון ה-SVG של שעון העצר העגול על המסך
     */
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

    /**
     * תבנית HTML מוכנה לשעון העצר העגול (משמשת את views.js)
     */
    function getStopwatchSVGMarkup(initialSec, label, phaseClass) {
        const sec = Number.isFinite(initialSec) ? initialSec : 7;
        const pClass = phaseClass || 'stopwatch-phase-read';
        const lbl = label || 'זמן קריאה';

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
     * התחלת מחזור שאלה: השהיית קריאה (7 שנ') -> פתיחת שעון עצר למענה (10 שנ') -> חשיפה
     */
    function startQuestionFlow(questionObj, callbacks) {
        stopAllTimers();
        state.currentQuestion = questionObj;
        state.votes.clear();
        state.lastRevealSummary = null;
        state.buzzerWinner = null;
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

        const data = getData();
        const settings = data ? data.getSettings() : { readDelaySec: 7, answerDurationSec: 10 };
        const readDelaySec = Math.max(0, Number(settings.readDelaySec ?? 7));

        const audio = getAudio();
        if (audio) {
            audio.playSfx(questionObj && questionObj.isGolden ? 'golden' : 'question');
        }

        if (readDelaySec <= 0) {
            openAnswerWindow();
            return;
        }

        // שלב 1: ספירה לאחור להכנה וקריאת השאלה (7 שניות)
        state.phase = 'reading';
        notifyPhaseChange();

        const readStart = Date.now();
        const readTotalMs = readDelaySec * 1000;
        updateStopwatchVisual(readDelaySec, readDelaySec, 'stopwatch-phase-read', '⏳ קריאת השאלה', 'היכונו...');

        state.stopwatchTimer = setInterval(() => {
            const elapsed = Date.now() - readStart;
            const remainingMs = Math.max(0, readTotalMs - elapsed);
            const remainingSec = remainingMs / 1000;

            updateStopwatchVisual(remainingSec, readDelaySec, 'stopwatch-phase-read', '⏳ קריאת השאלה', 'היכונו...');

            if (remainingMs <= 0) {
                clearInterval(state.stopwatchTimer);
                state.stopwatchTimer = null;
                openAnswerWindow();
            }
        }, 100);
    }

    /**
     * דילוג ידני על השהיית הקריאה ופתיחת שעון העצר והקליקרים מיד
     */
    function skipReadDelay() {
        if (state.phase === 'reading') {
            stopAllTimers();
            openAnswerWindow();
        }
    }

    /**
     * שלב 2: פתיחת שעון העצר למענה (10 שניות) ושידור פתיחת סיבוב לימות המשיח
     */
    function openAnswerWindow() {
        if (!state.currentQuestion) return;
        stopAllTimers();

        const data = getData();
        const settings = data ? data.getSettings() : { answerDurationSec: 10 };
        const answerDurationSec = Math.max(3, Number(settings.answerDurationSec ?? 10));

        state.phase = 'answering';
        state.answerStartTime = Date.now();
        state.lastTickSecond = answerDurationSec;
        notifyPhaseChange();

        // פתיחת ההצבעה בשרת ימות המשיח
        sendWs({
            type: 'START_ROUND',
            roundId: state.roundId,
            questionTitle: state.currentQuestion.question || state.currentQuestion.title || '',
            correctAnswer: state.currentQuestion.correct || null
        });

        const audio = getAudio();
        if (audio) audio.playSfx('openClickers');

        const totalMs = answerDurationSec * 1000;
        updateStopwatchVisual(answerDurationSec, answerDurationSec, 'stopwatch-phase-answer', '📞 הצביעו עכשיו!', 'שניות');

        state.stopwatchTimer = setInterval(() => {
            const elapsed = Date.now() - state.answerStartTime;
            const remainingMs = Math.max(0, totalMs - elapsed);
            const remainingSec = remainingMs / 1000;
            const wholeSec = Math.ceil(remainingSec);

            const isUrgent = wholeSec <= 3 && wholeSec > 0;
            const phaseClass = isUrgent ? 'stopwatch-phase-urgent' : 'stopwatch-phase-answer';
            const label = isUrgent ? '🔥 שניות אחרונות!' : '📞 הצביעו עכשיו!';

            updateStopwatchVisual(remainingSec, answerDurationSec, phaseClass, label, 'שניות');

            // צליל תקתוק אחת לשנייה
            if (wholeSec < state.lastTickSecond && wholeSec > 0) {
                state.lastTickSecond = wholeSec;
                const sfx = getAudio();
                if (sfx) sfx.playSfx(isUrgent ? 'urgentTick' : 'tick');
            }

            if (remainingMs <= 0) {
                clearInterval(state.stopwatchTimer);
                state.stopwatchTimer = null;
                closeAndReveal();
            }
        }, 100);
    }

    /**
     * שלב 3: נעילת קליקרים, חישוב ניקוד מדויק לפי מהירות ורצף, וחשיפה
     */
    function closeAndReveal() {
        if (state.phase === 'revealed') return;
        stopAllTimers();

        state.phase = 'revealed';
        sendWs({ type: 'STOP_ROUND' });
        updateStopwatchVisual(0, 1, 'stopwatch-phase-done', '✅ הזמן הסתיים!', 'נחשף');
        notifyPhaseChange();

        const q = state.currentQuestion;
        if (!q) return;

        const data = getData();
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
            // סקר קהל: כל בית שהצביע מקבל ניקוד השתתפות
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
            // שאלת טריוויה / תעודה: ניקוד לעונים נכונה + בונוס מהירות + בונוס רצף + מכפיל נר זהב
            let correctRank = 0;

            sortedVotes.forEach((vote) => {
                if (vote.answer === correctDigit) {
                    correctRank += 1;
                    const speedBonus = correctRank === 1 ? 10 : correctRank === 2 ? 5 : correctRank === 3 ? 3 : 0;

                    let currentStreak = 1;
                    let streakBonus = 0;
                    let newTotalScore = 0;

                    if (data) {
                        const houseObj = data.getHouseById(vote.houseId);
                        currentStreak = ((houseObj && houseObj.streak) || 0) + 1;
                        streakBonus = currentStreak >= 3 ? 5 : 0;
                        const totalEarned = (basePoints + speedBonus + streakBonus) * multiplier;

                        const updated = data.updateHouseScore(vote.houseId, totalEarned);
                        data.setHouseStreak(vote.houseId, currentStreak);
                        newTotalScore = updated ? updated.score : 0;
                        scoreDeltas[vote.houseId] = totalEarned;

                        winners.push({
                            houseId: vote.houseId,
                            houseName: vote.houseName,
                            houseShortName: vote.houseShortName,
                            houseIcon: vote.houseIcon,
                            houseColor: vote.houseColor,
                            answer: vote.answer,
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

        // אפקט שמע וקונפטי לפי התוצאה
        const audio = getAudio();
        if (audio) {
            if (winners.length > 0) {
                audio.playSfx('victory');
                audio.burstConfetti(winners.length >= 3 ? 110 : 75);
            } else {
                audio.playSfx('wrong');
            }
        }

        // עדכון חי של לוח 10 הבתים בתחתית עם בועות ניקוד קופצות
        if (window.GameApp && typeof window.GameApp.renderScoreboard === 'function') {
            window.GameApp.renderScoreboard(scoreDeltas);
        }

        if (typeof state.callbacks.onReveal === 'function') {
            state.callbacks.onReveal(summary);
        }

        // הפעלת ספירת מעבר אוטומטי אם הזרימה האוטומטית פעילה
        const settings = data ? data.getSettings() : { autoFlow: true, revealDurationSec: 6 };
        if (settings.autoFlow && typeof state.callbacks.onAutoAdvance === 'function') {
            const revealSec = Math.max(2, Number(settings.revealDurationSec ?? 6));
            startAutoAdvance(revealSec, state.callbacks.onAutoAdvance);
        } else {
            updateAutoAdvanceBadge('');
        }
    }

    // =========================================================================
    // 6. מעבר אוטומטי בין שאלות (עם עדכון בשני המקומות: במה + מסך זוכים ענק)
    // =========================================================================
    function updateAutoAdvanceBadge(customText) {
        const text = typeof customText === 'string'
            ? customText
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
    // 7. מצב באזזר חי לנר 3 (אבא המורה נותן ציון)
    // =========================================================================
    function startBuzzerRound(challengeObj, onBuzzerWin) {
        stopAllTimers();
        state.currentQuestion = challengeObj;
        state.votes.clear();
        state.buzzerWinner = null;
        state.phase = 'buzzer_waiting';
        state.answerStartTime = Date.now();
        state.roundId = `buzz_${Date.now()}`;
        state.callbacks = {
            onPhaseChange: null,
            onVotesChanged: null,
            onReveal: null,
            onAutoAdvance: null,
            onBuzzerWin: onBuzzerWin || null
        };

        sendWs({
            type: 'START_ROUND',
            roundId: state.roundId,
            questionTitle: (challengeObj && challengeObj.title) || 'באזזר אבא המורה',
            correctAnswer: null
        });

        const audio = getAudio();
        if (audio) audio.playSfx('openClickers');

        notifyPhaseChange();
    }

    function stopRound() {
        stopAllTimers();
        state.phase = 'idle';
        sendWs({ type: 'STOP_ROUND' });
        notifyPhaseChange();
    }

    // =========================================================================
    // 8. חלונית ניהול הקליקרים, מיפוי הטלפונים והסימולטור (#clickerModal)
    // =========================================================================
    function renderModalContents() {
        const data = getData();
        if (!data) return;

        const urlInput = document.getElementById('clickerUrlInput');
        if (urlInput) {
            urlInput.value = getServerUrl();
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
        showToast('💾 מיפוי הטלפונים ל-10 הבתים נשמר בהצלחה!');
        closeModal();
    }

    /**
     * סימולטור בדיקה: מדמה הקשת טלפון כשר מכל בית נבחר (עובד גם מחובר לשרת וגם מקומית!)
     */
    function simulateVote(digit, explicitHouseId) {
        const simSelect = document.getElementById('simHouseSelect');
        const houseId = Number(explicitHouseId || (simSelect && simSelect.value) || 1);
        const answer = String(digit || '1');

        if (state.phase !== 'answering' && state.phase !== 'buzzer_waiting') {
            showToast('⏳ פתח שאלה ושעון עצר (או באזזר) כדי לבדוק הצבעה');
            return;
        }

        const simPhone = makeSimPhoneForHouse(houseId);

        // אם מחובר ל-WS, משדר דרך השרת האמיתי; אחרת מזריק מקומית מיידית
        if (state.wsConnected) {
            sendWs({
                type: 'SIMULATE_VOTE',
                phone: simPhone,
                answer
            });
        } else {
            const elapsed = Math.max(120, Date.now() - state.answerStartTime);
            processIncomingVote(simPhone, answer, elapsed);
        }
    }

    // =========================================================================
    // 9. אתחול וחשיפת window.ClickerHub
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
        getVotes: getVotesArray,
        getLastRevealSummary: () => state.lastRevealSummary,
        getBuzzerWinner: () => state.buzzerWinner,

        getStopwatchSVGMarkup,
        startQuestionFlow,
        skipReadDelay,
        openAnswerWindow,
        closeAndReveal,

        startAutoAdvance,
        cancelAutoAdvance,
        updateAutoAdvanceBadge,

        startBuzzerRound,
        stopRound,
        stopAllTimers,

        openModal,
        closeModal,
        saveAndConnect,
        savePhoneMappings,
        simulateVote
    };
})();