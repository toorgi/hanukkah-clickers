/* ============================================================================
   אור האירוע / המרוץ לאור (מהדורת אולפן פרימיום v7.0.2 Pro – פעימה 6)
   קובץ תצוגות ומסכים: public/js/views.js
   חושף את האובייקט הגלובלי: window.GameViews

   תיקוני פעימה 6:
   1. בידוד מלא של חדר 2026: הסתרת גלגל הגברים/נשים, קליפי נועה/אבא-המורה וטקסטים פרטיים באירועים אוניברסליים
   2. כפתורי ציון אוניברסליים בשלב הבאזזר + הבלטת כפתור המעבר לאתגר הבא לאחר מתן ציון
   3. תיקון ניגודיות בעיצוב הבהיר בפס שלישיית הצמרת, בתגיות השאלה ובשורת הסטטוס התחתונה
   ============================================================================ */

(function () {
    'use strict';

    const HEBREW_LETTERS = ['א׳', 'ב׳', 'ג׳', 'ד׳'];

    // =========================================================================
    // 1. מצב פנימי של התצוגות הפעילות
    // =========================================================================
    const viewState = {
        parallaxCleanup: null,
        moodObserver: null,

        // במת שאלות פעילה
        quizLastItem: false,
        quizHouseIds: [],
        preRevealLeaderId: null,
        leaderChangedOnLastReveal: false,

        // מצב באזזר (שלב 3)
        buzzerStage: null,
        buzzerItemIndex: 0,
        buzzerSelectedHouseId: null,
        buzzerGraded: false,
        buzzerTimerRemaining: 0,
        buzzerTimerInterval: null,
        buzzerAutoOpenTimer: null,

        // מצב גלגל המשימות (שלב 7)
        wheelStage: null,
        wheelGroupId: 'houses',
        wheelAngle: 0,
        wheelSpinning: false,
        wheelRafId: null,
        wheelWinnerLabel: null,
        wheelWinnerHouseId: null,
        wheelCurrentTask: null,
        wheelPointsAwarded: false,
        wheelTaskTimerSec: 0,
        wheelTaskTimerInterval: null,

        // מצב שלב 8 (בחירת הגמר)
        noaBonusGiven: false,
        noaChosenId: null,

        // מצב טקס הפודיום המדורג (משורשר Voice Queue עם token למניעת חפיפות)
        podiumTimers: [],
        podiumCeremonyToken: 0,
        podiumFullyRevealed: false,

        // מצב טקס התודה והסיום
        finaleCeremonyActive: false,

        // מצב ברקוד QR בלובי ('play' לשלט סמארטפון/חו"ל | 'register' להרשמה עצמית לכשרים)
        lobbyQrMode: 'play',

        // טיימר מעבר אוטומטי בין שלבים בסיום מצעד המהפכים (טייס אוטומטי מלא)
        stageAutoAdvanceTimer: null,
        stageAutoAdvanceSec: 0
    };

    // =========================================================================
    // 2. כלי עזר פנימיים וחיבור בטוח למודולים
    // =========================================================================
    function getData() {
        return window.GameData || null;
    }

    function getAudio() {
        return window.AudioFX || null;
    }

    function getClickers() {
        return window.ClickerHub || null;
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

    function isPrivateHanukkahRoom() {
        const data = getData();
        const branding = getBrandingSafe();
        return Boolean(data && data.IS_PRIVATE_HOME_ROOM && !branding.commercialMode);
    }

    function isGloballyFrozen() {
        const app = getApp();
        if (app && typeof app.isFrozen === 'function' && app.isFrozen()) return true;
        const clickers = getClickers();
        return Boolean(clickers && typeof clickers.isPaused === 'function' && clickers.isPaused());
    }

    function setHeaderBadge(text) {
        const el = document.getElementById('headerStageBadge');
        if (el) el.textContent = text;
    }

    function triggerAutoDjScene(sceneKey, options = {}) {
        const gate = document.getElementById('studioStartGate');
        if (gate && !gate.classList.contains('hidden')) return false;
        const audio = getAudio();
        if (audio && typeof audio.applyAutoDjForScene === 'function') {
            return audio.applyAutoDjForScene(sceneKey, options);
        }
        return false;
    }

    function getPhoneDisplayParts() {
        const data = getData();
        const s = data ? data.getSettings() : {};
        return {
            phone: escapeHtml(s.phoneNumber || '077-532-9536'),
            ext: escapeHtml(s.phoneExt || '7'),
            pin: escapeHtml(s.familyPin || '2026')
        };
    }

    function getBrandingSafe() {
        const data = getData();
        if (data && typeof data.getEventBranding === 'function') {
            return data.getEventBranding();
        }
        return {
            preset: {
                id: 'universal',
                icon: '✨',
                layout: 'festive_grid',
                stageUnitName: 'שלב',
                stageUnitPlural: 'שלבים',
                stageActionVerb: 'פתחו',
                stageDoneTag: 'הושלם ✓',
                unitIcon: '⚡',
                greetingBanner: '✨ ברוכים הבאים למשחק החי! ✨',
                homeHeading: 'בחרו שלב וצאו לדרך! ✨',
                shamashTitle: 'השלב הבא',
                accentClass: 'from-blue-700 via-indigo-600 to-amber-500'
            },
            eventPreset: 'universal',
            eventTitle: 'אור האירוע',
            eventSubtitle: 'שעשועון קליקרים חי',
            honoreeName: 'כוכב הערב',
            stageUnitName: 'שלב',
            stageUnitPlural: 'שלבים',
            customLogoDataUrl: '',
            commercialMode: true
        };
    }

    function getLobbyGridColsClass(count) {
        if (count <= 4) return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';
        if (count <= 6) return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
        if (count <= 8) return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';
        return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-5';
    }

    function isCrowdModeSafe(lobbyOverride = null) {
        const data = getData();
        if (lobbyOverride && lobbyOverride.participantMode === 'individuals') return true;
        if (lobbyOverride && Number(lobbyOverride.totalHouses || 0) > 20) return true;
        if (data && typeof data.isIndividualsMode === 'function' && data.isIndividualsMode()) return true;
        if (data && data.getHouses().length > 20) return true;
        return false;
    }

    function clearStageAutoAdvance() {
        if (viewState.stageAutoAdvanceTimer) {
            clearInterval(viewState.stageAutoAdvanceTimer);
            viewState.stageAutoAdvanceTimer = null;
        }
        viewState.stageAutoAdvanceSec = 0;
    }

    function cancelStageAutoAdvance() {
        clearStageAutoAdvance();
        const badge = document.getElementById('stageAutoAdvanceBadge');
        if (badge) {
            badge.innerHTML = '<span>⏸️ מעבר אוטומטי נעצר – לחצו כשמוכנים להמשיך</span>';
        }
    }

    function openStageSafe(stageId) {
        const data = getData();
        const app = getApp();
        if (data && typeof data.isStageAllowedInPreview === 'function' && !data.isStageAllowedInPreview(stageId)) {
            if (app && typeof app.showDemoUpgradeModal === 'function') {
                app.showDemoUpgradeModal();
            } else if (app && typeof app.showToast === 'function') {
                app.showToast('🔒 שלב זה פתוח באירוע המלא! במצב הצצה ניתן לשחק 3 שאלות בשלב 1.');
            }
            return;
        }
        if (app && typeof app.openStage === 'function') {
            app.openStage(stageId);
        }
    }

    function getHybridHouseQueueItemSafe(houseId, variant = 'win', extra = {}) {
        const audio = getAudio();
        const clickers = getClickers();
        const roomCode = (clickers && typeof clickers.getRoomCode === 'function') ? clickers.getRoomCode() : '2026';
        if (audio && typeof audio.getHybridHouseVoiceQueueItem === 'function') {
            return audio.getHybridHouseVoiceQueueItem(roomCode, houseId, variant, extra);
        }
        return Object.assign({ folder: 'houses', key: `h${houseId}_${variant}` }, extra || {});
    }

    function getHybridAiLobbyBadgeText() {
        const audio = getAudio();
        if (!audio || typeof audio.getHybridAiState !== 'function') return '';
        const st = audio.getHybridAiState();
        if (!st.enabled) return '🤖 שדרן AI: מושהה';
        if (st.status === 'ready') return `🤖 שדרן AI שמות: מוכן (${st.cachedCount}) ✅`;
        if (st.status === 'precaching') return '🤖 שדרן AI: מכין שמות ברקע... ⏳';
        return '🤖 שדרן AI: מצב היברידי';
    }

    function toggleLobbyQrMode() {
        viewState.lobbyQrMode = viewState.lobbyQrMode === 'register' ? 'play' : 'register';
        const clickers = getClickers();
        const qrImg = document.getElementById('lobbyQrImg');
        const qrLabel = document.getElementById('lobbyQrLabel');
        const qrToggleBtn = document.getElementById('lobbyQrToggleBtn');
        const info = getPhoneDisplayParts();

        const isReg = viewState.lobbyQrMode === 'register';
        const targetUrl = clickers
            ? (isReg && typeof clickers.buildRegisterShareUrl === 'function'
                ? clickers.buildRegisterShareUrl()
                : clickers.buildOverseasShareUrl())
            : '';

        if (qrImg && clickers && targetUrl) {
            qrImg.src = clickers.buildQrImageUrl(targetUrl);
        }
        if (qrLabel) {
            qrLabel.innerHTML = isReg
                ? 'סרקו ל-/register<br>רישום טלפון כשר<br>תוך 10 שנ׳!'
                : `סרקו ל-/play<br>שלט סמארטפון חי<br>קוד: ${info.pin}`;
        }
        if (qrToggleBtn) {
            qrToggleBtn.textContent = isReg ? 'החלף ל-QR שלט' : 'החלף ל-QR כשרים';
        }
    }

    function clearPodiumTimers() {
        viewState.podiumCeremonyToken += 1;
        viewState.podiumTimers.forEach((id) => clearTimeout(id));
        viewState.podiumTimers = [];
    }

    function stopWheelTaskTimer() {
        if (viewState.wheelTaskTimerInterval) {
            clearInterval(viewState.wheelTaskTimerInterval);
            viewState.wheelTaskTimerInterval = null;
        }
    }

    function hideFinaleOverlayUI() {
        viewState.finaleCeremonyActive = false;
        const overlay = document.getElementById('finaleCeremonyOverlay');
        if (overlay) {
            overlay.classList.add('hidden');
            overlay.classList.remove('flex');
        }
    }

    function disconnectMoodObserver() {
        if (viewState.moodObserver) {
            try {
                viewState.moodObserver.disconnect();
            } catch (e) {}
            viewState.moodObserver = null;
        }
    }

    function attachUrgentMoodObserver() {
        disconnectMoodObserver();
        if (typeof MutationObserver !== 'function' || !document || !document.body) return;

        viewState.moodObserver = new MutationObserver(() => {
            const card = document.getElementById('quizStageCard');
            if (!card) return;
            const clickers = getClickers();
            const currentPhase = clickers && typeof clickers.getPhase === 'function' ? clickers.getPhase() : '';
            if (currentPhase === 'answering' && document.body.classList.contains('mood-urgent')) {
                applyQuizPhaseGlow('urgent');
            }
        });

        viewState.moodObserver.observe(document.body, {
            attributes: true,
            attributeFilter: ['class']
        });
    }

    function cleanup() {
        if (typeof viewState.parallaxCleanup === 'function') {
            viewState.parallaxCleanup();
            viewState.parallaxCleanup = null;
        }
        disconnectMoodObserver();
        if (viewState.buzzerTimerInterval) {
            clearInterval(viewState.buzzerTimerInterval);
            viewState.buzzerTimerInterval = null;
        }
        if (viewState.buzzerAutoOpenTimer) {
            clearTimeout(viewState.buzzerAutoOpenTimer);
            viewState.buzzerAutoOpenTimer = null;
        }
        if (viewState.wheelRafId) {
            cancelAnimationFrame(viewState.wheelRafId);
            viewState.wheelRafId = null;
        }
        stopWheelTaskTimer();
        clearStageAutoAdvance();
        clearPodiumTimers();
        hideFinaleOverlayUI();
        viewState.wheelSpinning = false;
        closeGiantWinnerOverlay(false);

        const clickers = getClickers();
        if (clickers && typeof clickers.hideAiRoastBanner === 'function') {
            clickers.hideAiRoastBanner();
        }
    }

    // =========================================================================
    // 3. רכיב משותף: פס שלישיית המובילים בטורניר (ניגודיות חדה על רקע בהיר!)
    // =========================================================================
    function buildTop3StripHtml(highlightUpset = false) {
        const data = getData();
        if (!data) return '';

        const top3 = data.getTop3Houses();
        const hasAnyScore = top3.some((h) => Number(h.score || 0) > 0);
        const gap = top3.length >= 2 ? Math.max(0, Number(top3[0].score || 0) - Number(top3[1].score || 0)) : 0;
        const medals = ['🥇', '🥈', '🥉'];

        if (!hasAnyScore) {
            return `
                <div class="top3-tournament-strip">
                    <span class="text-xs font-black text-amber-800">🏆 צמרת הטורניר:</span>
                    <span class="text-xs font-bold text-slate-600">הלוח עדיין פתוח לגמרי – מי יכבוש ראשון את הפסגה? 🚀</span>
                </div>
            `;
        }

        return `
            <div class="top3-tournament-strip ${highlightUpset ? 'border-amber-500 shadow-[0_0_22px_rgba(245,158,11,0.35)]' : ''}">
                <div class="flex items-center gap-1.5 shrink-0">
                    <span class="text-xs font-black text-amber-800">🏆 שלישיית הצמרת:</span>
                    ${highlightUpset ? '<span class="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black animate-pulse">🔥 מהפך!</span>' : ''}
                </div>
                <div class="flex flex-wrap items-center gap-1.5 justify-end">
                    ${top3.map((h, i) => `
                        <span class="top3-pill top3-pill-${i + 1}">
                            <span>${medals[i]}</span>
                            <span>${h.icon}</span>
                            <span class="text-slate-900">${escapeHtml(h.shortName)}</span>
                            <span class="text-amber-800 font-display font-black">${h.score} נק׳</span>
                            ${i === 0 && gap > 0 ? `<span class="text-[10px] text-emerald-700 font-black">(+${gap})</span>` : ''}
                        </span>
                    `).join('')}
                </div>
            </div>
        `;
    }

    function updateTop3Bars(highlightUpset = false) {
        const markup = buildTop3StripHtml(highlightUpset);
        const quizTop3 = document.getElementById('quizTop3TournamentBar');
        if (quizTop3) quizTop3.innerHTML = markup;

        const giantTop3 = document.getElementById('giantTop3TournamentBar');
        if (giantTop3) giantTop3.innerHTML = markup;
    }

    // =========================================================================
    // 3B. מד התקדמות מנצנץ ("פתיל האור") עם אבני דרך (⚡/💖) ונצנצים
    // =========================================================================
    function buildSparkleProgressHtml(items, currentIndex, isCert) {
        const total = Math.max(1, Array.isArray(items) ? items.length : 1);
        const currentNum = Math.min(total, Math.max(1, Number(currentIndex) + 1));
        const pct = Math.round((currentNum / total) * 100);
        const fillWidth = Math.max(4, pct);

        const milestonesHtml = (Array.isArray(items) ? items : []).map((it, idx) => {
            const posPct = ((idx + 1) / total) * 100;
            const isPassed = idx <= currentIndex;
            if (it && it.isGolden) {
                return `<span class="sparkle-milestone-special ${isPassed ? 'is-passed' : ''}" style="right:${posPct.toFixed(1)}%;" title="שאלת זהב ×2">⚡</span>`;
            }
            if (it && it.isPoll) {
                return `<span class="sparkle-milestone-special is-poll ${isPassed ? 'is-passed' : ''}" style="right:${posPct.toFixed(1)}%;" title="סקר פרגון">💖</span>`;
            }
            if (idx === total - 1) return '';
            return `<span class="sparkle-milestone-dot ${isPassed ? 'is-passed' : ''}" style="right:${posPct.toFixed(1)}%;"></span>`;
        }).join('');

        const burstDots = [
            [-18, -16], [14, -18], [-22, 4], [18, 12], [-10, 18], [8, -22]
        ].map(([bx, by]) => `<span class="sparkle-burst-dot" style="--bx:${bx}px; --by:${by}px;"></span>`).join('');

        return `
            <div class="sparkle-progress-wrap shrink-0" aria-label="התקדמות בשלב">
                <span class="text-[11px] sm:text-xs font-black text-amber-900 whitespace-nowrap shrink-0">
                    ✨ ${isCert ? 'תעודה' : 'שאלה'} ${currentNum} מתוך ${total}
                </span>
                <div class="sparkle-progress-track">
                    <div class="sparkle-milestones-layer">${milestonesHtml}</div>
                    <div class="sparkle-progress-fill" style="width:${fillWidth}%;">
                        <div class="sparkle-head" aria-hidden="true">
                            <span class="sparkle-head-star"></span>
                            <span class="sparkle-mote sparkle-mote-1"></span>
                            <span class="sparkle-mote sparkle-mote-2"></span>
                            <span class="sparkle-mote sparkle-mote-3"></span>
                            <span class="sparkle-mote sparkle-mote-4"></span>
                            ${burstDots}
                        </div>
                    </div>
                </div>
                <span class="font-display font-black text-xs text-amber-800 tabular-nums shrink-0">${pct}%</span>
            </div>
        `;
    }

    // =========================================================================
    // 4. מסך הלובי החי הייעודי: "מי כבר מחובר?" (L)
    // =========================================================================
    function getLobbyConnectedPhonesTotal(lobby) {
        if (!lobby || !Array.isArray(lobby.housesStatus)) return 0;
        return lobby.housesStatus.reduce((sum, hs) => {
            return sum + (Array.isArray(hs.connectedPhones) ? hs.connectedPhones.length : 0);
        }, 0);
    }

    function buildLobbyHouseCardsHtml(lobby) {
        const data = getData();
        const fallbackHouses = data ? data.getHouses() : [];
        const norm = (p) => (data && typeof data.normalizePhone === 'function')
            ? data.normalizePhone(p)
            : String(p || '').replace(/\D/g, '');

        const list = (lobby && Array.isArray(lobby.housesStatus) && lobby.housesStatus.length)
            ? lobby.housesStatus
            : fallbackHouses.map((h) => ({
                houseId: h.id,
                name: h.name,
                shortName: h.shortName,
                icon: h.icon,
                color: h.color,
                status: 'waiting',
                phoneConnected: false,
                phoneDisconnected: false,
                mappedPhones: Array.isArray(h.phones) ? h.phones.slice() : [],
                connectedPhones: [],
                webConnected: false,
                videoActive: false,
                webPlayers: []
            }));

        return list.map((item) => {
            const localHouse = data ? data.getHouseById(item.houseId) : null;
            const localPhones = localHouse && Array.isArray(localHouse.phones) ? localHouse.phones : [];
            const serverMapped = Array.isArray(item.mappedPhones) ? item.mappedPhones : [];

            const mappedSet = new Set();
            const mappedPhones = [];
            [...serverMapped, ...localPhones].forEach((p) => {
                const clean = norm(p);
                if (clean && clean.length >= 7 && !mappedSet.has(clean)) {
                    mappedSet.add(clean);
                    mappedPhones.push(clean);
                }
            });

            const connectedPhones = Array.isArray(item.connectedPhones) ? item.connectedPhones : [];
            const connectedSet = new Set(connectedPhones.map(norm));
            const missingPhones = mappedPhones.filter((p) => !connectedSet.has(p));

            const connectedCount = connectedPhones.length;
            const mappedCount = mappedPhones.length;

            const statusClass = item.status === 'connected'
                ? 'lobby-status-connected'
                : item.status === 'disconnected'
                    ? 'lobby-status-disconnected'
                    : 'lobby-status-waiting';

            const statusBadge = item.status === 'connected'
                ? '<span class="px-2 py-0.5 rounded-full bg-emerald-500 text-white font-black text-[10px] sm:text-xs shadow">✅ מחובר!</span>'
                : item.status === 'disconnected'
                    ? '<span class="px-2 py-0.5 rounded-full bg-rose-500 text-white font-black text-[10px] sm:text-xs animate-pulse">⚠️ התנתק</span>'
                    : '<span class="px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 font-black text-[10px] sm:text-xs">⏳ ממתין</span>';

            const channels = [];
            if (mappedCount > 0) {
                const phonePillClass = connectedCount >= mappedCount
                    ? 'bg-emerald-100 border-emerald-400 text-emerald-900'
                    : connectedCount > 0
                        ? 'bg-amber-100 border-amber-400 text-amber-900'
                        : 'bg-slate-100 border-slate-300 text-slate-600';
                channels.push(`<span class="px-1.5 py-0.5 rounded-md border text-[10px] font-black ${phonePillClass}">☎️ ${connectedCount}/${mappedCount}</span>`);
            } else if (item.phoneConnected) {
                channels.push(`<span class="px-1.5 py-0.5 rounded-md bg-emerald-100 border border-emerald-400 text-emerald-900 text-[10px] font-black">☎️ על הקו (${connectedCount})</span>`);
            }
            if (item.webConnected) {
                channels.push('<span class="px-1.5 py-0.5 rounded-md bg-sky-100 border border-sky-400 text-sky-900 text-[10px] font-black">📱 /play</span>');
            }
            if (item.videoActive) {
                channels.push('<span class="px-1.5 py-0.5 rounded-md bg-amber-100 border border-amber-400 text-amber-900 text-[10px] font-black">🎥 וידאו חי</span>');
            }
            if (channels.length === 0) {
                channels.push('<span class="text-[10px] font-bold text-slate-500">ממתינים להצטרפות...</span>');
            }

            const missingPhonesHtml = missingPhones.length > 0
                ? `
                    <div class="text-[10px] font-bold text-amber-800 leading-tight truncate" title="מספרים ממופים שטרם עלו לקו: ${escapeHtml(missingPhones.join(', '))}">
                        ⏳ טרם עלו: <span dir="ltr" class="font-mono text-slate-600">${escapeHtml(missingPhones.join(' • '))}</span>
                    </div>
                `
                : (mappedCount >= 2 && connectedCount >= mappedCount)
                    ? '<div class="text-[10px] font-black text-emerald-700 leading-tight">✨ כל הטלפונים על הקו!</div>'
                    : '';

            return `
                <div class="lobby-house-card ${statusClass} flex flex-col justify-between gap-2">
                    <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center gap-2 min-w-0">
                            <span class="text-2xl sm:text-3xl shrink-0 drop-shadow">${item.icon}</span>
                            <div class="min-w-0 leading-tight">
                                <div class="font-display font-black text-sm sm:text-base text-slate-900 truncate">${escapeHtml(item.name)}</div>
                                <div class="text-[10px] font-bold text-slate-500">קבוצה #${item.houseId}</div>
                            </div>
                        </div>
                    </div>

                    ${missingPhonesHtml}

                    <div class="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-200">
                        <div class="flex flex-wrap items-center gap-1">${channels.join('')}</div>
                        ${statusBadge}
                    </div>
                </div>
            `;
        }).join('');
    }

    function buildCrowdLobbyWallHtml(lobby) {
        const data = getData();
        const fallbackHouses = data ? data.getHouses() : [];
        const list = (lobby && Array.isArray(lobby.housesStatus) && lobby.housesStatus.length)
            ? lobby.housesStatus
            : fallbackHouses.map((h) => ({
                houseId: h.id,
                name: h.name,
                shortName: h.shortName,
                icon: h.icon,
                color: h.color,
                status: 'connected',
                phoneConnected: false,
                webConnected: true
            }));

        if (list.length === 0) {
            return `
                <div class="w-full h-full flex flex-col items-center justify-center text-center py-6 space-y-2">
                    <div class="text-5xl animate-bounce">📱🏟️</div>
                    <div class="font-display font-black text-xl sm:text-2xl text-slate-900">
                        מצב קהל גדול פתוח (עד 250 משתתפים במקביל!)
                    </div>
                    <p class="text-xs sm:text-sm font-bold text-slate-600 max-w-xl">
                        בעלי סמארטפון סורקים את הברקוד ל-<code>/play</code>, מקלידים את שמם ונכנסים ישר לשלט! בעלי טלפון כשר נרשמים ב-<code>/register</code> או מחייגים ישירות.
                    </p>
                </div>
            `;
        }

        const visible = list.slice(0, 120);
        const hiddenCount = Math.max(0, list.length - visible.length);

        return `
            ${visible.map((p) => {
                const isOnline = p.status === 'connected';
                const chIcon = p.phoneConnected ? '☎️' : '📱';
                return `
                    <span class="crowd-player-chip ${isOnline ? '' : 'opacity-65'}" style="--chip-color:${p.color || '#2563eb'};">
                        <span>${p.icon || '🌟'}</span>
                        <span class="truncate max-w-[140px]">${escapeHtml(p.shortName || p.name)}</span>
                        <span class="text-[11px] opacity-80">${chIcon}</span>
                    </span>
                `;
            }).join('')}
            ${hiddenCount > 0 ? `<span class="crowd-player-chip" style="--chip-color:#f59e0b;">+${hiddenCount} שחקנים נוספים! 🔥</span>` : ''}
        `;
    }

    function buildLobbyUnmappedHtml(lobby) {
        const data = getData();
        const houses = data ? data.getHouses() : [];
        const unmapped = (lobby && Array.isArray(lobby.unmappedCallers)) ? lobby.unmappedCallers : [];

        if (unmapped.length === 0) {
            return '';
        }

        const info = getPhoneDisplayParts();
        return `
            <div class="rounded-2xl bg-amber-50 border-2 border-amber-400 p-3 flex flex-col gap-2 shrink-0">
                <div class="text-xs sm:text-sm font-black text-amber-950">
                    📞 מספרים חדשים שחייגו ל-${info.phone} וטרם שויכו לקבוצה (שיוך מיידי בלחיצה):
                </div>
                <div class="flex flex-wrap gap-2">
                    ${unmapped.map((u, idx) => `
                        <div class="flex items-center gap-1.5 rounded-xl bg-white border border-amber-300 px-2.5 py-1.5 shadow-sm">
                            <span class="w-2 h-2 rounded-full ${u.status === 'connected' ? 'bg-emerald-500' : 'bg-slate-400'}"></span>
                            <span dir="ltr" class="font-display font-black text-xs text-slate-900">${escapeHtml(u.phone)}</span>
                            <select id="lobbyMapSel_${idx}" class="px-1.5 py-1 rounded-lg bg-slate-100 border border-slate-300 text-[11px] font-bold text-slate-900">
                                ${houses.map((h) => `<option value="${h.id}">${h.icon} ${escapeHtml(h.shortName)}</option>`).join('')}
                            </select>
                            <button onclick="ClickerHub.quickMapUnmappedPhone('${escapeHtml(u.phone)}', document.getElementById('lobbyMapSel_${idx}').value)"
                                    class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px] transition">
                                ✓ שייך
                            </button>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    }

    function renderLobby() {
        cleanup();
        const container = document.getElementById('mainContainer');
        const clickers = getClickers();
        if (!container) return;

        if (clickers) {
            clickers.setStudioMood('lobby');
            clickers.requestLobbyRefresh();
            if (typeof clickers.precacheRoomNamesIfNeeded === 'function') {
                clickers.precacheRoomNamesIfNeeded(false);
            }
        }
        triggerAutoDjScene('lobby');

        const lobby = clickers ? clickers.getLobbyData() : null;
        const data = getData();
        const branding = getBrandingSafe();
        const isCrowd = isCrowdModeSafe(lobby);
        const connectedCount = lobby ? lobby.connectedCount : 0;
        const totalHouses = lobby ? lobby.totalHouses : (data ? data.getHouses().length : 8);
        const totalPhonesOnline = getLobbyConnectedPhonesTotal(lobby);
        const info = getPhoneDisplayParts();
        const isRegQr = viewState.lobbyQrMode === 'register';
        const shareUrl = clickers
            ? (isRegQr && typeof clickers.buildRegisterShareUrl === 'function'
                ? clickers.buildRegisterShareUrl()
                : clickers.buildOverseasShareUrl())
            : 'https://hanukkah-clickers.onrender.com/play';
        const qrSrc = clickers ? clickers.buildQrImageUrl(shareUrl) : '';
        const aiBadgeText = isCrowd ? '' : getHybridAiLobbyBadgeText();
        const lobbyGridCols = getLobbyGridColsClass(totalHouses);
        const homeBtnLabel = branding.preset.layout === 'menorah'
            ? '🕎 כולם מוכנים – עוברים לחנוכייה! ⬅️'
            : `${branding.preset.icon} כולם מוכנים – מתחילים את האירוע! ⬅️`;

        const counterText = isCrowd
            ? `🏟️ נרשמו/מחוברים כעת: ${Math.max(connectedCount, totalHouses)} שחקנים • ☎️ ${totalPhonesOnline} בטלפון כשר`
            : `מחוברים כעת: ${connectedCount} / ${totalHouses} קבוצות • ☎️ ${totalPhonesOnline} טלפונים על הקו`;

        setHeaderBadge(isCrowd
            ? `🏟️ לובי קהל גדול (${Math.max(connectedCount, totalHouses)} שחקנים)`
            : `🏠 לובי חיבורים (${connectedCount}/${totalHouses} מחוברים)`);

        container.innerHTML = `
            <div class="question-stage-card w-full h-full max-w-7xl rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-3 overflow-hidden fade-slide-in">

                <!-- באנר התחברות עליון: הפרדה ברורה בין שלט סמארטפון (/play) לטלפון כשר (/yemot) -->
                <div class="rounded-2xl bg-gradient-to-l from-blue-950 via-indigo-950 to-slate-900 border-2 border-amber-400/70 p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3 shrink-0 text-white">
                    <div class="flex-1 min-w-[260px] space-y-1.5 text-right">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="px-3 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black text-xs shadow">
                                ${isCrowd ? '🏟️ לובי קהל גדול (עד 250 שחקנים)' : '🏠 לובי התארגנות חי'}
                            </span>
                            <span id="lobbyConnectedCounter" class="px-3 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400 text-emerald-200 font-display font-black text-xs sm:text-sm">
                                ${counterText}
                            </span>
                            ${aiBadgeText ? `
                                <span id="lobbyAiStatusBadge" class="px-2.5 py-0.5 rounded-full bg-fuchsia-500/20 border border-fuchsia-400/60 text-fuchsia-200 font-black text-[11px]">
                                    ${escapeHtml(aiBadgeText)}
                                </span>
                            ` : ''}
                        </div>

                        <div class="flex flex-wrap items-center gap-2.5 pt-0.5">
                            <div class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-black/55 border-2 border-cyan-400/75 text-xs sm:text-sm font-black text-cyan-100 shadow">
                                <span>📱 סמארטפון (אולם/חו״ל):</span>
                                <span dir="ltr" class="text-white">/play</span>
                                <span>• קוד: <strong class="text-yellow-300">${info.pin}</strong></span>
                                <button onclick="ClickerHub.copyOverseasLink()" class="px-2 py-0.5 rounded-lg bg-cyan-400 text-slate-950 text-[11px] font-black hover:bg-cyan-300 transition">
                                    📋 העתק
                                </button>
                            </div>

                            <div class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-black/55 border-2 border-emerald-400/75 shadow">
                                <span class="text-base">☎️</span>
                                <span class="text-xs sm:text-sm font-black text-emerald-200">טלפון כשר:</span>
                                <span dir="ltr" class="font-display font-black text-lg sm:text-2xl text-yellow-300 tracking-wide js-phone-display">${info.phone}</span>
                                <span class="font-display font-black text-xs sm:text-base text-emerald-300">• שלוחה <span class="js-ext-display">${info.ext}</span></span>
                            </div>

                            <button onclick="ClickerHub.copyRegisterLink()"
                                    class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/25 hover:bg-sky-500/40 border border-sky-400/65 text-sky-100 text-xs font-black transition"
                                    title="העתק קישור הרשמה מוקדמת לוואטסאפ לבעלי טלפון כשר">
                                <span>📲 רישום כשרים (/register)</span>
                            </button>
                        </div>
                    </div>

                    ${qrSrc ? `
                        <div class="hidden sm:flex items-center gap-2 bg-white p-1.5 rounded-xl shadow-lg shrink-0">
                            <img id="lobbyQrImg" src="${qrSrc}" alt="QR לחיבור מהיר" class="w-16 h-16 block rounded">
                            <div class="text-right text-[10px] font-black text-slate-900 leading-tight pl-1 flex flex-col gap-1">
                                <div id="lobbyQrLabel">
                                    ${isRegQr
                                        ? 'סרקו ל-/register<br>רישום טלפון כשר<br>תוך 10 שנ׳!'
                                        : `סרקו ל-/play<br>שלט סמארטפון חי<br>קוד: ${info.pin}`}
                                </div>
                                <button id="lobbyQrToggleBtn" type="button" onclick="GameViews.toggleLobbyQrMode()"
                                        class="px-1.5 py-0.5 rounded bg-slate-900 text-amber-300 text-[9px] font-black hover:bg-slate-800 transition">
                                    ${isRegQr ? 'החלף ל-QR שלט' : 'החלף ל-QR כשרים'}
                                </button>
                            </div>
                        </div>
                    ` : ''}
                </div>

                <div id="lobbyUnmappedContainer">${buildLobbyUnmappedHtml(lobby)}</div>

                <div id="lobbyHousesGrid" class="${isCrowd ? 'crowd-players-wall flex-1 min-h-0' : `grid ${lobbyGridCols} gap-2.5 flex-1 min-h-0 content-start overflow-y-auto pr-0.5`}">
                    ${isCrowd ? buildCrowdLobbyWallHtml(lobby) : buildLobbyHouseCardsHtml(lobby)}
                </div>

                <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 shrink-0">
                    <div class="flex flex-wrap items-center gap-2">
                        <button onclick="ClickerHub.toggleVideoPip(true)"
                                class="px-4 py-2 rounded-xl bg-sky-100 hover:bg-sky-200 border border-sky-300 text-sky-900 font-black text-xs sm:text-sm transition">
                            🎥 וידאו חי לחו״ל (V)
                        </button>
                        <button onclick="ClickerHub.openModal()"
                                class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-black text-xs sm:text-sm transition">
                            📱 ניהול טלפונים
                        </button>
                        <button onclick="ClickerHub.requestLobbyRefresh(); GameApp.showToast('🔄 מרענן סטטוס חיבורים...');"
                                class="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 font-bold text-xs sm:text-sm transition">
                            🔄 רענן
                        </button>
                    </div>

                    <button onclick="GameApp.goHome()"
                            class="gold-sheen px-7 py-2.5 rounded-2xl bg-gradient-to-l from-amber-400 via-yellow-300 to-amber-500 hover:brightness-110 active:scale-95 text-slate-950 font-display font-black text-base sm:text-lg shadow-xl transition">
                        ${homeBtnLabel}
                    </button>
                </div>
            </div>
        `;
    }

    function updateLobbyUI(lobby) {
        if (!lobby) return;
        const grid = document.getElementById('lobbyHousesGrid');
        if (!grid) return;

        const isCrowd = isCrowdModeSafe(lobby);
        if (isCrowd) {
            grid.className = 'crowd-players-wall flex-1 min-h-0';
            grid.innerHTML = buildCrowdLobbyWallHtml(lobby);
        } else {
            grid.className = `grid ${getLobbyGridColsClass(lobby.totalHouses || 8)} gap-2.5 flex-1 min-h-0 content-start overflow-y-auto pr-0.5`;
            grid.innerHTML = buildLobbyHouseCardsHtml(lobby);
        }

        const counter = document.getElementById('lobbyConnectedCounter');
        if (counter) {
            const totalPhonesOnline = getLobbyConnectedPhonesTotal(lobby);
            counter.textContent = isCrowd
                ? `🏟️ נרשמו/מחוברים כעת: ${Math.max(lobby.connectedCount || 0, lobby.totalHouses || 0)} שחקנים • ☎️ ${totalPhonesOnline} בטלפון כשר`
                : `מחוברים כעת: ${lobby.connectedCount} / ${lobby.totalHouses} קבוצות • ☎️ ${totalPhonesOnline} טלפונים על הקו`;
        }

        const unmappedWrap = document.getElementById('lobbyUnmappedContainer');
        if (unmappedWrap) {
            unmappedWrap.innerHTML = buildLobbyUnmappedHtml(lobby);
        }

        const aiBadge = document.getElementById('lobbyAiStatusBadge');
        if (aiBadge) {
            const txt = getHybridAiLobbyBadgeText();
            if (txt) aiBadge.textContent = txt;
        }

        setHeaderBadge(isCrowd
            ? `🏟️ לובי קהל גדול (${Math.max(lobby.connectedCount || 0, lobby.totalHouses || 0)} שחקנים)`
            : `🏠 לובי חיבורים (${lobby.connectedCount}/${lobby.totalHouses} מחוברים)`);
    }

    // =========================================================================
    // 5. מסך הבית: במה אוניברסלית מוארת (וחנוכייה אך ורק כשנבחר חנוכה!)
    // =========================================================================
    function buildCandleMarkup(stage, isLit, isLockedDemo = false) {
        const cleanTitle = String(stage.title || '')
            .replace(' (קליקרים!)', '')
            .replace(' (+ באזזר!)', '');

        const flameHtml = isLit
            ? `
                <div class="menorah-flame-wrap" aria-hidden="true">
                    <div class="menorah-flame-halo"></div>
                    <div class="menorah-flame-outer">
                        <div class="menorah-flame-inner"></div>
                    </div>
                </div>
            `
            : `<div class="h-9 flex items-end justify-center pb-1 text-slate-500 text-xs font-black">${isLockedDemo ? '🔒' : '•'}</div>`;

        return `
            <button onclick="GameViews.openStageSafe(${stage.id})"
                    class="menorah-candle-btn group focus:outline-none ${isLockedDemo ? 'stage-locked-demo' : ''}"
                    title="נר ${stage.id}: ${escapeHtml(stage.title)}${isLockedDemo ? ' (פתוח בגרסה המלאה)' : ''}">
                ${flameHtml}
                <div class="menorah-candle-body w-14 sm:w-[76px] md:w-[88px] h-28 sm:h-36 flex flex-col items-center justify-between py-2 px-1 ${isLit ? 'menorah-candle-lit' : 'menorah-candle-unlit'}">
                    ${isLockedDemo ? '<span class="demo-lock-pill">🔒 מלא</span>' : ''}
                    <span class="relative z-10 text-xl sm:text-2xl drop-shadow">${stage.icon}</span>
                    <span class="relative z-10 font-display text-xs sm:text-sm font-black ${isLit ? 'text-slate-950' : 'text-amber-300'}">נר ${stage.id}</span>
                    <span class="relative z-10 text-[10px] sm:text-[11px] leading-tight font-extrabold text-center line-clamp-2 ${isLit ? 'text-slate-950' : 'text-slate-100'}">
                        ${escapeHtml(cleanTitle)}
                    </span>
                    ${isLit ? '<span class="relative z-10 text-[9px] font-black px-1.5 py-0.5 rounded-full bg-slate-950/20 text-slate-950">הודלק ✓</span>' : ''}
                </div>
                <div class="menorah-cup w-16 sm:w-[86px] md:w-[96px] h-3"></div>
                <div class="menorah-knob -mt-0.5"></div>
            </button>
        `;
    }

    function buildFestiveStageCardMarkup(stage, isLit, branding, isLockedDemo = false) {
        const cleanTitle = String(stage.title || '')
            .replace(' (קליקרים!)', '')
            .replace(' (+ באזזר!)', '');
        const unitName = branding.stageUnitName || 'שלב';
        const doneTag = branding.preset.stageDoneTag || 'הושלם ✓';

        return `
            <button onclick="GameViews.openStageSafe(${stage.id})"
                    class="group relative rounded-2xl p-3.5 sm:p-4 text-right border-2 transition-all duration-200 hover:-translate-y-1 hover:scale-[1.02] active:scale-95 focus:outline-none flex flex-col justify-between gap-2 overflow-hidden ${isLockedDemo ? 'stage-locked-demo' : ''} ${
                        isLit
                            ? 'bg-gradient-to-br from-amber-50 via-yellow-50 to-white border-amber-400 shadow-lg'
                            : 'bg-white/95 hover:bg-blue-50/60 border-slate-200 hover:border-amber-400 shadow-md'
                    }"
                    title="${escapeHtml(unitName)} ${stage.id}: ${escapeHtml(stage.title)}${isLockedDemo ? ' (פתוח באירוע המלא)' : ''}">
                ${isLockedDemo ? '<span class="demo-lock-pill">🔒 פתוח באירוע המלא</span>' : ''}
                <div class="flex items-center justify-between gap-2">
                    <span class="px-2.5 py-0.5 rounded-lg text-xs font-display font-black ${
                        isLit ? 'bg-amber-400 text-slate-950' : 'bg-blue-900 text-amber-200'
                    }">
                        ${escapeHtml(unitName)} ${stage.id}
                    </span>
                    <span class="text-2xl sm:text-3xl drop-shadow group-hover:scale-110 transition-transform">${stage.icon}</span>
                </div>
                <div class="font-display font-black text-sm sm:text-base text-slate-900 leading-snug line-clamp-2">
                    ${escapeHtml(cleanTitle)}
                </div>
                <div class="flex items-center justify-between text-[11px] font-black pt-1 border-t border-slate-200">
                    <span class="${isLockedDemo ? 'text-amber-700' : isLit ? 'text-emerald-700' : 'text-slate-500'}">
                        ${isLockedDemo ? '🔒 לפתיחה באזור האישי' : isLit ? doneTag : `${branding.preset.unitIcon} לחצו לפתיחה`}
                    </span>
                    <span class="text-blue-700 opacity-80 group-hover:opacity-100">${isLockedDemo ? '🔒' : '⬅️'}</span>
                </div>
            </button>
        `;
    }

    function bindMenorahParallax() {
        const stageEl = document.getElementById('menorahStageRoot');
        if (!stageEl) return;

        const onMove = (e) => {
            const w = window.innerWidth || 1280;
            const h = window.innerHeight || 720;
            const normX = (e.clientX / w - 0.5) * 2;
            const normY = (e.clientY / h - 0.5) * 2;
            const tiltX = (normX * 4.5).toFixed(2);
            const tiltY = (-normY * 3.5).toFixed(2);
            stageEl.style.setProperty('--tilt-x', `${tiltX}deg`);
            stageEl.style.setProperty('--tilt-y', `${tiltY}deg`);
        };

        const onLeave = () => {
            stageEl.style.setProperty('--tilt-x', '0deg');
            stageEl.style.setProperty('--tilt-y', '0deg');
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseleave', onLeave);

        viewState.parallaxCleanup = () => {
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseleave', onLeave);
        };
    }

    function renderHome() {
        cleanup();
        const container = document.getElementById('mainContainer');
        const data = getData();
        const clickers = getClickers();
        if (!container || !data) return;

        if (clickers) {
            clickers.setStudioMood('lobby');
            clickers.syncStateToServer({ phase: 'idle', stageTheme: '' });
        }
        triggerAutoDjScene('home');

        const stages = data.getStages();
        const litCount = data.getLitCandles().length;
        const rightCandles = stages.slice(0, 4);
        const leftCandles = stages.slice(4, 8);
        const info = getPhoneDisplayParts();
        const branding = getBrandingSafe();
        const isMenorah = branding.preset.layout === 'menorah';
        const isPreview = typeof data.isPreviewOnly === 'function' && data.isPreviewOnly();
        const isStageLocked = (id) => isPreview && typeof data.isStageAllowedInPreview === 'function' && !data.isStageAllowedInPreview(id);
        const unitName = branding.stageUnitName || 'שלב';
        const unitPlural = branding.stageUnitPlural || 'שלבים';
        const actionVerb = branding.preset.stageActionVerb || 'פתחו';

        const nextUnlit = stages.find((s) => !data.isCandleLit(s.id) && !isStageLocked(s.id));
        const shamashLabel = isPreview
            ? '▶️ התחל הצצה (3 שאלות)!'
            : nextUnlit
                ? `${actionVerb} ${unitName} ${nextUnlit.id}!`
                : 'לפודיום המנצחים!';
        const shamashRoleTitle = branding.commercialMode
            ? branding.preset.shamashTitle
            : `השמש של ${branding.honoreeName}`;

        const customLogoHtml = branding.customLogoDataUrl
            ? `<img src="${escapeHtml(branding.customLogoDataUrl)}" alt="לוגו האירוע" class="h-11 sm:h-14 w-auto max-w-[160px] object-contain rounded-xl border border-amber-300 bg-white px-2 py-1 shadow-md mx-auto mb-1">`
            : '';

        const greetingText = branding.eventSubtitle
            ? `${branding.preset.greetingBanner} • ${escapeHtml(branding.eventSubtitle)}`
            : branding.preset.greetingBanner;

        const mainHeadingText = isMenorah
            ? `בחרו ${escapeHtml(unitName)} להדלקה – ${escapeHtml(branding.eventTitle)}! ${branding.preset.icon}`
            : `${escapeHtml(branding.eventTitle)} – ${escapeHtml(branding.eventSubtitle)} ${branding.preset.icon}`;

        setHeaderBadge(`${branding.preset.icon} ${branding.eventTitle} (${litCount}/${stages.length} ${unitPlural})`);

        const stageCenterMarkup = isMenorah
            ? `
                <div id="menorahStageRoot" class="menorah-stage w-full max-w-6xl mx-auto px-1 sm:px-4">
                    <div class="menorah-parallax-inner">
                        <div class="menorah-halo-glow"></div>

                        <div class="relative z-10 flex items-end justify-center gap-1 sm:gap-2 md:gap-3">
                            <div class="flex items-end gap-1 sm:gap-2 md:gap-3">
                                ${rightCandles.map((s) => buildCandleMarkup(s, data.isCandleLit(s.id), isStageLocked(s.id))).join('')}
                            </div>

                            <button onclick="GameApp.triggerNoaAction()"
                                    class="menorah-candle-btn group mx-1 sm:mx-2.5 -translate-y-4 sm:-translate-y-6 focus:outline-none"
                                    title="${escapeHtml(shamashRoleTitle)} (מקש רווח Space)">
                                <div class="menorah-flame-wrap scale-125" aria-hidden="true">
                                    <div class="menorah-flame-halo"></div>
                                    <div class="menorah-flame-outer">
                                        <div class="menorah-flame-inner"></div>
                                    </div>
                                </div>
                                <div class="menorah-candle-body menorah-candle-lit gold-sheen w-16 sm:w-24 md:w-[104px] h-36 sm:h-44 flex flex-col items-center justify-between py-2.5 px-1.5 border-yellow-100">
                                    <span class="relative z-10 text-2xl sm:text-3xl drop-shadow">👑</span>
                                    <span class="relative z-10 font-display text-xs sm:text-sm font-black text-slate-950">${escapeHtml(shamashRoleTitle)}</span>
                                    <span class="relative z-10 text-[10px] sm:text-xs font-black text-center leading-tight px-1.5 py-1 rounded-lg bg-slate-950/20 text-slate-950">
                                        ${escapeHtml(shamashLabel)}
                                    </span>
                                </div>
                                <div class="menorah-cup w-20 sm:w-[108px] md:w-[116px] h-3.5"></div>
                                <div class="menorah-knob -mt-0.5 scale-110"></div>
                            </button>

                            <div class="flex items-end gap-1 sm:gap-2 md:gap-3">
                                ${leftCandles.map((s) => buildCandleMarkup(s, data.isCandleLit(s.id), isStageLocked(s.id))).join('')}
                            </div>
                        </div>

                        <div class="relative z-10 -mt-1 max-w-5xl mx-auto">
                            <div class="menorah-bar w-full"></div>
                            <div class="menorah-stem"></div>
                            <div class="menorah-base-tier w-48 sm:w-72 h-4"></div>
                            <div class="menorah-base-tier w-64 sm:w-96 h-5 -mt-0.5"></div>
                            <div class="menorah-reflection"></div>
                        </div>
                    </div>
                </div>
            `
            : `
                <div class="w-full max-w-6xl mx-auto flex-1 min-h-0 flex flex-col justify-center gap-3 px-1 sm:px-3">
                    <div class="rounded-2xl bg-gradient-to-l from-blue-950 via-indigo-950 to-slate-900 border-2 border-amber-400/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xl text-white">
                        <div class="flex items-center gap-3">
                            <span class="text-3xl sm:text-4xl drop-shadow">${branding.preset.icon}</span>
                            <div class="text-right leading-tight">
                                <div class="text-xs font-black text-amber-300">${escapeHtml(branding.preset.shamashTitle)} • ${escapeHtml(branding.honoreeName)}</div>
                                <div class="font-display font-black text-base sm:text-xl text-white">
                                    ${escapeHtml(branding.preset.homeHeading)}
                                </div>
                            </div>
                        </div>
                        <button onclick="GameApp.triggerNoaAction()"
                                class="gold-sheen px-5 py-2 rounded-xl bg-gradient-to-l from-amber-400 via-yellow-300 to-amber-500 hover:brightness-110 text-slate-950 font-display font-black text-sm sm:text-base shadow-lg transition active:scale-95">
                            ${branding.preset.unitIcon} ${escapeHtml(shamashLabel)}
                        </button>
                    </div>

                    <div class="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
                        ${stages.map((s) => buildFestiveStageCardMarkup(s, data.isCandleLit(s.id), branding, isStageLocked(s.id))).join('')}
                    </div>
                </div>
            `;

        container.innerHTML = `
            <div class="w-full h-full flex flex-col items-center justify-between py-1 sm:py-2 fade-slide-in">
                <div class="text-center space-y-1">
                    ${customLogoHtml}
                    <div class="flex flex-wrap items-center justify-center gap-2">
                        <span class="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-950 text-xs sm:text-sm font-black shadow-sm">
                            <span>${greetingText}</span>
                            <span>•</span>
                            <span>${litCount}/${stages.length} ${escapeHtml(unitPlural)}</span>
                        </span>
                        ${isPreview ? `
                            <button type="button" onclick="GameApp.openAccountOrUpgrade()" class="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-400 text-slate-950 text-xs sm:text-sm font-black shadow hover:brightness-110 transition">
                                👀 מצב הצצה חי (3 שאלות פתוחות) • 🚀 פתח אירוע מלא
                            </button>
                        ` : `
                            <span class="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-emerald-50 border border-emerald-400 text-emerald-950 text-xs sm:text-sm font-black shadow-sm">
                                <span>☎️ קו המשחק:</span>
                                <span dir="ltr" class="text-emerald-800 js-phone-display">${info.phone}</span>
                                <span>(שלוחה <span class="js-ext-display">${info.ext}</span>)</span>
                            </span>
                        `}
                    </div>
                    <h1 class="font-display font-black text-2xl sm:text-4xl lg:text-5xl text-transparent bg-clip-text bg-gradient-to-l ${branding.preset.accentClass} drop-shadow-sm">
                        ${mainHeadingText}
                    </h1>
                </div>

                ${stageCenterMarkup}

                <div class="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
                    <button onclick="GameApp.triggerNoaAction()"
                            class="gold-sheen px-6 sm:px-8 py-2.5 rounded-2xl bg-gradient-to-l from-amber-400 via-yellow-300 to-amber-500 hover:brightness-110 text-slate-950 font-display font-black text-sm sm:text-base shadow-xl transition active:scale-95">
                        ${branding.preset.unitIcon} ${escapeHtml(shamashLabel)} (Space)
                    </button>
                    <button onclick="GameApp.openLobby()"
                            class="px-4 py-2.5 rounded-2xl bg-emerald-100 hover:bg-emerald-200 border border-emerald-400 text-emerald-950 font-extrabold text-xs sm:text-sm transition">
                        🏠 לובי חיבורים (L)
                    </button>
                    <button onclick="QuestionEditor.openModal('ai_wizard')"
                            class="px-4 py-2.5 rounded-2xl bg-amber-100 hover:bg-amber-200 border border-amber-400 text-amber-950 font-extrabold text-xs sm:text-sm transition">
                        🤖 בנה משחק ב-AI
                    </button>
                    <button onclick="QuestionEditor.openModal('questions')"
                            class="px-4 py-2.5 rounded-2xl bg-blue-100 hover:bg-blue-200 border border-blue-300 text-blue-950 font-extrabold text-xs sm:text-sm transition">
                        📝 עריכת שאלות
                    </button>
                </div>
            </div>
        `;

        if (isMenorah) {
            bindMenorahParallax();
        }
    }

    // =========================================================================
    // 6. לוח השאלות הממוקד (מתוקן ללפטופ + ניגודיות בהירה חדה!)
    // =========================================================================
    function updateHouseLockMeter(votes) {
        const data = getData();
        if (!data) return;

        const houses = data.getHouses();
        const total = Math.max(1, houses.length);
        const lockedIds = new Set((Array.isArray(votes) ? votes : []).map((v) => Number(v.houseId)));

        const crowdFill = document.getElementById('crowdAnswerFill');
        const crowdTxt = document.getElementById('crowdAnswerCountText');
        if (crowdFill || crowdTxt) {
            const pct = Math.min(100, Math.round((lockedIds.size / total) * 100));
            if (crowdFill) crowdFill.style.width = `${pct}%`;
            if (crowdTxt) crowdTxt.textContent = `${lockedIds.size}/${houses.length} (${pct}%)`;
            return;
        }

        const unlockedHouses = houses.filter((h) => !lockedIds.has(Number(h.id)));
        const showWaiting = lockedIds.size > 0 && unlockedHouses.length >= 1 && unlockedHouses.length <= 2;

        houses.forEach((h) => {
            const dot = document.getElementById(`houseLedDot_${h.id}`);
            if (!dot) return;
            dot.classList.remove('led-dot-locked', 'led-dot-waiting');
            if (lockedIds.has(Number(h.id))) {
                dot.classList.add('led-dot-locked');
            } else if (showWaiting) {
                dot.classList.add('led-dot-waiting');
            }
        });

        const waitingBadge = document.getElementById('waitingLastHousesBadge');
        if (waitingBadge) {
            if (showWaiting) {
                waitingBadge.textContent = `⏳ ממתינים ל: ${unlockedHouses.map((h) => h.shortName).join(' ו-')}`;
                waitingBadge.classList.remove('hidden');
            } else {
                waitingBadge.classList.add('hidden');
            }
        }
    }

    function applyQuizPhaseGlow(phase) {
        const card = document.getElementById('quizStageCard');
        if (!card) return;
        card.classList.remove('phase-glow-read', 'phase-glow-answer', 'phase-glow-urgent', 'phase-glow-reveal');
        const isBodyUrgent = Boolean(document && document.body && document.body.classList.contains('mood-urgent'));

        if (phase === 'urgent' || (phase === 'answering' && isBodyUrgent)) {
            card.classList.add('phase-glow-urgent');
        } else if (phase === 'reading' || phase === 'golden_alert') {
            card.classList.add('phase-glow-read');
        } else if (phase === 'answering') {
            card.classList.add('phase-glow-answer');
        } else if (phase === 'revealed') {
            card.classList.add('phase-glow-reveal');
        }
    }

    function renderQuizStage(stage, itemIndex, options = {}) {
        cleanup();
        const container = document.getElementById('mainContainer');
        const data = getData();
        const clickers = getClickers();
        if (!container || !data || !stage) return;

        const items = Array.isArray(stage.items) ? stage.items : [];
        if (items.length === 0) {
            container.innerHTML = `
                <div class="premium-card border-2 border-amber-400 rounded-3xl p-8 text-center max-w-xl">
                    <div class="text-5xl mb-3">📝</div>
                    <h2 class="font-display text-2xl font-black text-amber-800 mb-2">אין עדיין שאלות בשלב זה</h2>
                    <p class="text-slate-600 text-sm font-bold mb-5">ניתן להוסיף שאלות או לבנות אותן בצ׳אט מפיק ה-AI.</p>
                    <div class="flex justify-center gap-3">
                        <button onclick="QuestionEditor.openModal('questions')" class="px-5 py-2.5 rounded-xl bg-amber-400 text-slate-950 font-black">⚙️ פתח עורך שאלות</button>
                        <button onclick="GameApp.goHome()" class="px-5 py-2.5 rounded-xl bg-slate-800 text-white font-bold">🏠 חזרה לבמה</button>
                    </div>
                </div>
            `;
            return;
        }

        const safeIdx = Math.max(0, Math.min(items.length - 1, Number(itemIndex) || 0));
        const item = items[safeIdx];
        const isCert = stage.type === 'certificates';
        const isGolden = Boolean(item.isGolden);
        const isPoll = Boolean(item.isPoll);
        const isTwist = !isPoll && !isGolden && Number(item.points || 0) >= 30;
        const houses = data.getHouses();
        const totalHouses = houses.length;
        const isCrowd = isCrowdModeSafe();

        const timings = typeof data.computeQuestionTimings === 'function'
            ? data.computeQuestionTimings(item)
            : { readSec: 8, answerSec: 10, extraTimeLabel: '' };
        const shouldHidePre = Number(timings.readSec ?? 8) > 0;

        const currentTop3 = data.getTop3Houses();
        const branding = getBrandingSafe();
        const unitName = branding.stageUnitName || 'שלב';
        viewState.preRevealLeaderId = currentTop3[0] && currentTop3[0].score > 0 ? currentTop3[0].id : null;
        viewState.leaderChangedOnLastReveal = false;
        viewState.quizLastItem = safeIdx === items.length - 1;
        viewState.quizHouseIds = houses.map((h) => h.id);

        setHeaderBadge(`${stage.icon} ${unitName} ${stage.id}: ${stage.title} (${safeIdx + 1}/${items.length})`);
        triggerAutoDjScene(`candle_${stage.id}`);

        const optList = Array.isArray(item.options) && item.options.length === 4
            ? item.options
            : ['אפשרות 1', 'אפשרות 2', 'אפשרות 3', 'אפשרות 4'];

        const qText = String(item.question || '');
        const qFontClass = qText.length > 115 ? 'q-text-long' : 'q-text-dynamic';

        const stopwatchMarkup = clickers
            ? clickers.getStopwatchSVGMarkup(timings.readSec, '⏳ קריאת השאלה', 'stopwatch-phase-read')
            : '';

        const stageSpecialClass = isGolden
            ? 'question-stage-golden'
            : isPoll
                ? 'question-stage-poll'
                : isTwist
                    ? 'question-stage-twist'
                    : isCert
                        ? 'question-stage-cert'
                        : '';

        const specialTypeBadge = isGolden
            ? '<span class="gold-sheen px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black text-xs shadow">⚡ שאלת זהב ×2!</span>'
            : isPoll
                ? `<span class="px-2.5 py-0.5 rounded-full bg-pink-100 border border-pink-400 text-pink-900 font-black text-xs">💖 סקר פרגון (+${item.points || 10} לכולם)</span>`
                : isTwist
                    ? `<span class="px-2.5 py-0.5 rounded-full bg-orange-100 border border-orange-400 text-orange-900 font-black text-xs">🔥 שאלת אתגר • ${item.points} נק׳!</span>`
                    : `<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 border border-emerald-400 text-emerald-900 font-black text-xs">+${item.points || 15} נק׳</span>`;

        const cleanStageTitle = String(stage.title || '').replace(' (קליקרים!)', '');

        container.innerHTML = `
            <div id="quizStageCard" class="question-stage-card phase-glow-read ${stageSpecialClass} w-full h-full max-w-5xl rounded-3xl p-3 sm:p-4 flex flex-col justify-between gap-2 overflow-hidden fade-slide-in">

                <!-- שורה 1: כותרת אחת נקייה + נקודות אור LED + כפתורי ניווט -->
                <div class="flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div class="flex flex-wrap items-center gap-1.5">
                        <span class="px-3 py-1 rounded-xl bg-gradient-to-l ${stage.color || 'from-blue-600 to-indigo-700'} text-white font-display font-black text-xs sm:text-sm shadow">
                            ${stage.icon} ${escapeHtml(unitName)} ${stage.id} • ${escapeHtml(cleanStageTitle)}
                        </span>
                        ${specialTypeBadge}
                    </div>

                    <div class="flex items-center gap-2">
                        ${isCrowd ? `
                            <div class="hidden sm:inline-flex crowd-answer-meter" aria-label="מד הצבעות קהל גדול">
                                <span class="text-[11px] font-black text-emerald-800">🏟️ ענו:</span>
                                <div class="crowd-answer-track">
                                    <div id="crowdAnswerFill" class="crowd-answer-fill" style="width:0%;"></div>
                                </div>
                                <span id="crowdAnswerCountText" class="text-[11px] font-display font-black text-slate-900 tabular-nums">0/${totalHouses} (0%)</span>
                            </div>
                        ` : `
                            <div class="hidden sm:inline-flex items-center gap-2">
                                <div class="led-dots-bar" aria-label="סטטוס נעילת ${totalHouses} הקבוצות">
                                    ${houses.map((h) => `<span id="houseLedDot_${h.id}" class="led-house-dot" style="--dot-color:${h.color || '#10b981'};" title="${escapeHtml(h.shortName)}"></span>`).join('')}
                                </div>
                                <span id="waitingLastHousesBadge" class="hidden px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black text-[11px] animate-pulse shrink-0"></span>
                            </div>
                        `}

                        <span id="liveVotesBadge" class="px-2.5 py-1 rounded-xl bg-emerald-100 border border-emerald-400 text-emerald-900 font-black text-xs tabular-nums">
                            📞 0/${totalHouses}
                        </span>

                        <div class="quiz-quiet-controls flex items-center gap-1">
                            <button id="directorPauseBtn" onclick="GameApp.toggleGlobalFreeze()"
                                    class="clean-tv-hide px-2 py-1 rounded-lg bg-slate-200 hover:bg-amber-200 border border-slate-300 text-slate-800 text-xs font-black transition"
                                    title="עצור / המשך תוכנית (מקש P)">
                                ⏸️
                            </button>
                            <button onclick="ClickerHub.rerunQuestion()"
                                    class="clean-tv-hide px-2 py-1 rounded-lg bg-slate-200 hover:bg-sky-200 border border-slate-300 text-slate-800 text-xs font-black transition"
                                    title="הרץ שאלה זו מחדש נקי (מקש R)">
                                🔁
                            </button>
                            <button onclick="GameApp.prevItem()" ${safeIdx === 0 ? 'disabled' : ''}
                                    class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 disabled:opacity-30 text-xs font-black transition" title="שאלה קודמת (→)">
                                ➡️
                            </button>
                            <button onclick="GameApp.nextItem()"
                                    class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 text-xs font-black transition" title="הבא (←)">
                                ${safeIdx === items.length - 1 ? 'סיכום 🏁' : '⬅️'}
                            </button>
                        </div>
                    </div>
                </div>

                <!-- שורה 1.5: מד התקדמות מנצנץ ("פתיל האור") -->
                ${buildSparkleProgressHtml(items, safeIdx, isCert)}

                ${item.roundBanner ? `
                    <div class="rounded-xl bg-amber-100 border border-amber-300 px-4 py-1 text-center font-display font-black text-xs sm:text-sm text-amber-950 shrink-0">
                        ${escapeHtml(item.roundBanner)}
                    </div>
                ` : ''}

                <!-- שורה 2: כרטיס השאלה/התעודה + שעון עצר עגול -->
                <div class="question-prompt-box question-zoom-in rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3 shrink-0">
                    <div class="flex-1 min-w-0 space-y-1 text-right">
                        <div class="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-black ${isPoll ? 'text-pink-300' : 'text-amber-300'}">
                            <span>${escapeHtml(item.tag || (isCert ? '🎓 תעודת הסמכה מיוחדת' : 'שאלת קליקרים'))}</span>
                            ${timings.extraTimeLabel ? `
                                <span class="px-2.5 py-0.5 rounded-full bg-sky-950/90 border border-sky-400/60 text-sky-200 text-[11px] font-black">
                                    ${escapeHtml(timings.extraTimeLabel)}
                                </span>
                            ` : ''}
                        </div>
                        ${isCert && item.title ? `
                            <h2 class="font-display font-black text-xl sm:text-2xl text-yellow-200 leading-snug drop-shadow">
                                🎓 ${escapeHtml(item.title)}
                            </h2>
                            <p class="${qFontClass} font-bold text-slate-100">
                                ${escapeHtml(item.question)}
                            </p>
                        ` : `
                            <h2 class="font-display font-black ${qFontClass} text-white drop-shadow">
                                ${escapeHtml(item.question)}
                            </h2>
                        `}
                    </div>

                    <div class="shrink-0">
                        ${stopwatchMarkup}
                    </div>
                </div>

                <!-- שורה 3: 4 תיבות התשובה התלת-ממדיות -->
                <div id="quizOptionsGrid" class="grid grid-cols-1 md:grid-cols-2 gap-2.5 flex-1 min-h-0 content-start overflow-y-auto py-0.5 pr-0.5">
                    ${optList.map((optText, i) => {
                        const digit = String(i + 1);
                        return `
                            <div id="optionCard_${digit}" data-digit="${digit}"
                                 class="answer-card-3d answer-opt-${digit} ${shouldHidePre ? 'option-hidden-pre' : ''}">
                                <div class="answer-key-badge answer-key-${digit}">
                                    <span class="text-lg sm:text-xl">${digit}</span>
                                    <span class="text-[10px] opacity-90">${HEBREW_LETTERS[i]}</span>
                                </div>
                                <div class="flex-1 min-w-0">
                                    <div id="optionCorrectTag_${digit}" class="hidden inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-yellow-300 text-slate-950 font-display font-black text-[11px] mb-1 shadow">
                                        ✅ התשובה הנכונה!
                                    </div>
                                    <div class="font-display font-bold opt-text-dynamic text-white">
                                        ${escapeHtml(optText)}
                                    </div>
                                    <div id="optionWinnerPills_${digit}" class="hidden mt-1.5 flex flex-wrap items-center gap-1"></div>
                                    <div id="optionBarWrap_${digit}" class="hidden mt-1.5 flex items-center gap-2">
                                        <div class="flex-1 h-2 rounded-full bg-slate-200 overflow-hidden">
                                            <div id="optionBarFill_${digit}" class="h-full rounded-full bg-amber-500 transition-all duration-700" style="width: 0%;"></div>
                                        </div>
                                        <span id="optionBarCount_${digit}" class="text-xs font-black text-amber-900 whitespace-nowrap">0</span>
                                    </div>
                                </div>
                                <span id="optionCheck_${digit}" class="hidden text-3xl sm:text-4xl shrink-0 drop-shadow">✅</span>
                            </div>
                        `;
                    }).join('')}
                </div>

                <!-- שורה 4: שורת סטטוס והסבר חדה + כפתור פעולה מרכזי -->
                <div class="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200 shrink-0">
                    <div id="quizRevealSummaryBar" class="flex-1 min-w-[220px] text-xs sm:text-sm font-bold text-slate-700 leading-snug">
                        ⏳ זמן קריאה והנפשת תשובות – מיד נפתחים הקליקרים!
                    </div>

                    <div id="quizPhaseActions" class="flex flex-wrap items-center gap-2 shrink-0">
                        <button onclick="ClickerHub.skipReadDelay()"
                                class="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-xs sm:text-sm shadow transition">
                            ⚡ פתח שעון עצר עכשיו (Enter)
                        </button>
                    </div>
                </div>
            </div>
        `;

        attachUrgentMoodObserver();

        if (clickers) {
            clickers.startQuestionFlow(
                item,
                {
                    onPhaseChange: (phase, paused) => {
                        applyQuizPhaseGlow(phase);
                        updateQuizPhaseControls(phase, paused, viewState.quizLastItem);
                        updateHouseLockMeter(clickers.getVotes());
                    },
                    onVotesChanged: (votes) => {
                        const badge = document.getElementById('liveVotesBadge');
                        if (badge) {
                            badge.textContent = `📞 ${votes.length}/${totalHouses}`;
                        }
                        updateHouseLockMeter(votes);
                    },
                    onReveal: (summary) => handleQuizRevealUI(summary, viewState.quizLastItem),
                    onAutoAdvance: () => {
                        closeGiantWinnerOverlay(false);
                        const app = getApp();
                        if (app) app.nextItem();
                    }
                },
                {
                    stageId: stage.id,
                    stageTitle: stage.title,
                    itemIndex: safeIdx,
                    skipGoldenAlert: Boolean(options.skipGoldenAlert)
                }
            );
        }
    }

    function updateQuizPhaseControls(phase, paused, isLastItem) {
        const actionsEl = document.getElementById('quizPhaseActions');
        const summaryBar = document.getElementById('quizRevealSummaryBar');
        const pauseBtn = document.getElementById('directorPauseBtn');

        if (pauseBtn) {
            if (paused) {
                pauseBtn.textContent = '▶️';
                pauseBtn.className = 'clean-tv-hide px-2 py-1 rounded-lg bg-amber-400 text-slate-950 text-xs font-black shadow animate-pulse transition';
            } else {
                pauseBtn.textContent = '⏸️';
                pauseBtn.className = 'clean-tv-hide px-2 py-1 rounded-lg bg-slate-200 hover:bg-amber-200 border border-slate-300 text-slate-800 text-xs font-black transition';
            }
        }

        if (!actionsEl) return;

        if (phase === 'golden_alert') {
            actionsEl.innerHTML = `
                <button onclick="ClickerHub.skipReadDelay()"
                        class="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs sm:text-sm shadow transition">
                    ⚡ דלג להתחלת שאלה (Enter)
                </button>
            `;
            return;
        }

        if (phase === 'reading') {
            if (summaryBar) {
                summaryBar.innerHTML = paused
                    ? '⏸️ <span class="text-amber-800 font-black">התוכנית מוקפאת</span> – לחץ ▶️ המשך (P) כשמוכנים!'
                    : '⏳ <span class="text-blue-800 font-black">זמן קריאה והנפשה</span> – מיד נפתחים הקליקרים בטלפונים וב-/play!';
            }
            actionsEl.innerHTML = `
                <button onclick="ClickerHub.skipReadDelay()"
                        class="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-xs sm:text-sm shadow transition">
                    ⚡ פתח שעון עצר עכשיו (Enter)
                </button>
            `;
        } else if (phase === 'answering') {
            if (summaryBar) {
                summaryBar.innerHTML = paused
                    ? '⏸️ <span class="text-amber-800 font-black">התוכנית מוקפאת</span> – לחץ ▶️ המשך (P) להשלמת המענה!'
                    : '📞 <span class="text-emerald-800 font-black">הקליקרים פתוחים!</span> הקישו 1, 2, 3 או 4 בטלפון או ב-/play!';
            }
            actionsEl.innerHTML = `
                <button onclick="ClickerHub.closeAndReveal()"
                        class="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs sm:text-sm shadow transition">
                    🔓 נעל וחשוף תשובה (Enter)
                </button>
            `;
        } else if (phase === 'revealed') {
            actionsEl.innerHTML = `
                <span id="autoAdvanceCounter" class="text-xs font-black text-amber-800"></span>
                <button onclick="GameViews.reopenGiantWinnerOverlay()"
                        class="px-3.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-400 text-amber-900 font-black text-xs sm:text-sm transition">
                    🏆 מסך זוכים ענק
                </button>
                <button onclick="GameApp.nextItem()"
                        class="gold-sheen px-5 py-2 rounded-xl bg-gradient-to-l from-amber-400 to-yellow-300 hover:brightness-110 text-slate-950 font-black text-xs sm:text-sm shadow-lg transition">
                    ${isLastItem ? 'למצעד המהפכים 🏁' : 'לשאלה הבאה ⬅️'}
                </button>
            `;
        }
    }

    function handleQuizRevealUI(summary, isLastItem) {
        const totalVotes = Math.max(1, summary.totalVotes || 0);
        const winners = Array.isArray(summary.winners) ? summary.winners : [];
        const data = getData();

        const newTop3 = data ? data.getTop3Houses() : [];
        const newLeaderId = newTop3[0] && newTop3[0].score > 0 ? newTop3[0].id : null;
        viewState.leaderChangedOnLastReveal = Boolean(
            viewState.preRevealLeaderId &&
            newLeaderId &&
            Number(viewState.preRevealLeaderId) !== Number(newLeaderId)
        );
        updateTop3Bars(viewState.leaderChangedOnLastReveal);

        ['1', '2', '3', '4'].forEach((digit) => {
            const card = document.getElementById(`optionCard_${digit}`);
            const barWrap = document.getElementById(`optionBarWrap_${digit}`);
            const barFill = document.getElementById(`optionBarFill_${digit}`);
            const barCount = document.getElementById(`optionBarCount_${digit}`);
            const checkEl = document.getElementById(`optionCheck_${digit}`);
            const correctTag = document.getElementById(`optionCorrectTag_${digit}`);
            const winnerPills = document.getElementById(`optionWinnerPills_${digit}`);

            if (card) card.classList.remove('option-hidden-pre');

            const count = (summary.optionCounts && summary.optionCounts[digit]) || 0;
            const pct = summary.totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;

            if (barWrap) barWrap.classList.remove('hidden');
            if (barFill) {
                barFill.style.width = `${pct}%`;
                if (!summary.isPoll && digit === summary.correctDigit) {
                    barFill.className = 'h-full rounded-full bg-yellow-300 transition-all duration-700';
                }
            }
            if (barCount) barCount.textContent = `${count} (${pct}%)`;

            if (card && !summary.isPoll) {
                if (digit === summary.correctDigit) {
                    card.classList.add('answer-card-correct', 'gold-sheen');
                    if (checkEl) checkEl.classList.remove('hidden');
                    if (correctTag) correctTag.classList.remove('hidden');
                    if (winnerPills && winners.length > 0) {
                        winnerPills.classList.remove('hidden');
                        winnerPills.innerHTML = winners.map((w) => {
                            const medal = w.rank === 1 ? '🥇' : w.rank === 2 ? '🥈' : w.rank === 3 ? '🥉' : '✓';
                            return `
                                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-950/75 border border-yellow-300/70 text-[11px] font-black text-yellow-100">
                                    <span>${medal}</span>
                                    <span>${w.houseIcon}</span>
                                    <span>${escapeHtml(w.houseShortName)}</span>
                                </span>
                            `;
                        }).join('');
                    }
                } else {
                    card.classList.add('answer-card-dimmed');
                }
            }
        });

        const summaryBar = document.getElementById('quizRevealSummaryBar');
        if (summaryBar) {
            const explanation = escapeHtml((summary.question && summary.question.explanation) || summary.correctText || '');
            const top = winners[0];
            const topSnippet = (!summary.isPoll && top)
                ? ` • 🥇 <span class="text-amber-800 font-black">${escapeHtml(top.houseShortName)} (+${top.earnedPoints} | סה״כ ${top.newTotalScore})</span>`
                : '';
            summaryBar.innerHTML = `<span class="text-emerald-800 font-black">✅ ${explanation}</span>${topSnippet}`;
        }

        const nextBtn = document.getElementById('overlayNextBtn');
        if (nextBtn) {
            nextBtn.textContent = isLastItem ? 'למצעד המהפכים של השלב 🏁' : 'לשאלה הבאה ⬅️';
        }

        const giantEnabled = data ? data.getSettings().giantWinnerEnabled !== false : true;
        if (giantEnabled) {
            setTimeout(() => {
                const clickers = getClickers();
                if (clickers && clickers.getPhase() === 'revealed') {
                    showGiantWinnerOverlay(summary);
                }
            }, 1200);
        }
    }

    // =========================================================================
    // 7. מסך חשיפת התשובה והזוכים ב-3 קומות נקיות ללא גלילה (#giantWinnerOverlay)
    // =========================================================================
    function showGiantWinnerOverlay(summary) {
        const overlay = document.getElementById('giantWinnerOverlay');
        if (!overlay || !summary) return;

        const badgeEl = document.getElementById('giantCorrectAnswerBadge');
        const optionHighlightEl = document.getElementById('giantCorrectOptionHighlight');
        const textEl = document.getElementById('giantCorrectAnswerText');
        const topCardEl = document.getElementById('giantTopWinnerCard');
        const otherGridEl = document.getElementById('giantOtherWinnersGrid');
        const noWinnersEl = document.getElementById('giantNoWinnersBox');

        const digitIdx = Math.max(0, Math.min(3, parseInt(summary.correctDigit || '1', 10) - 1));
        const letter = HEBREW_LETTERS[digitIdx] || '';
        const explanation = (summary.question && summary.question.explanation) ? String(summary.question.explanation) : '';
        const winners = Array.isArray(summary.winners) ? summary.winners : [];
        const branding = getBrandingSafe();

        if (badgeEl) badgeEl.classList.add('hidden');
        if (textEl) textEl.textContent = '';

        if (optionHighlightEl) {
            optionHighlightEl.className = `giant-tier-1-banner ${summary.isPoll ? 'is-poll-banner' : ''} max-w-4xl mx-auto text-center space-y-1`;
            const topTag = summary.isPoll
                ? '<span class="inline-block px-3 py-0.5 rounded-full bg-pink-500/25 border border-pink-300/70 text-pink-100 text-xs font-black">💖 סקר הושלם!</span>'
                : summary.isGolden
                    ? '<span class="inline-block px-3 py-0.5 rounded-full bg-amber-400 text-slate-950 text-xs font-black">⚡ שאלת זהב ×2 • תשובה נכונה</span>'
                    : '<span class="inline-block px-3 py-0.5 rounded-full bg-emerald-400/20 border border-emerald-300/60 text-emerald-200 text-xs font-black">✅ התשובה הנכונה</span>';

            const mainHeadline = summary.isPoll
                ? escapeHtml((summary.question && summary.question.title) || `תוצאות הבחירה של ${branding.eventSubtitle}!`)
                : `✅ ${escapeHtml(summary.correctDigit)} (${letter}) — ${escapeHtml(summary.correctText)}`;

            const subExplain = (explanation && explanation !== summary.correctText)
                ? `<p class="text-sm sm:text-base font-bold text-yellow-100/95 leading-snug pt-0.5">${escapeHtml(explanation)}</p>`
                : '';

            optionHighlightEl.innerHTML = `
                <div>${topTag}</div>
                <div class="font-display font-black text-xl sm:text-3xl text-white drop-shadow leading-snug">${mainHeadline}</div>
                ${subExplain}
            `;
        }

        if (summary.isPoll) {
            if (noWinnersEl) noWinnersEl.classList.add('hidden');
            if (otherGridEl) otherGridEl.innerHTML = '';

            const opts = (summary.question && Array.isArray(summary.question.options) && summary.question.options.length === 4)
                ? summary.question.options
                : ['אפשרות א׳', 'אפשרות ב׳', 'אפשרות ג׳', 'אפשרות ד׳'];
            const totalVotes = Math.max(1, summary.totalVotes || 0);
            const pts = Number((summary.question && summary.question.points) || 10);

            if (topCardEl) {
                topCardEl.innerHTML = `
                    <div class="rounded-2xl bg-slate-50 border border-pink-300 p-3 sm:p-4 max-w-4xl mx-auto space-y-3">
                        <div class="giant-poll-chart">
                            ${opts.map((optText, i) => {
                                const d = String(i + 1);
                                const count = (summary.optionCounts && summary.optionCounts[d]) || 0;
                                const pct = summary.totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                                const barH = Math.max(8, pct);
                                return `
                                    <div class="giant-poll-bar-col">
                                        <span class="font-display font-black text-sm sm:text-base text-slate-900">${pct}% <span class="text-xs text-slate-500">(${count})</span></span>
                                        <div class="giant-poll-bar-track">
                                            <div class="giant-poll-bar-fill giant-poll-fill-${d}" style="height:${barH}%;"></div>
                                        </div>
                                        <div class="text-[11px] sm:text-xs font-bold text-slate-700 line-clamp-2 leading-tight px-1">
                                            <span class="text-amber-700 font-black">${d}.</span> ${escapeHtml(optText)}
                                        </div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                        <div class="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-100 border border-emerald-400 text-emerald-900 font-display font-black text-xs sm:text-sm">
                            <span>💖</span>
                            <span>${winners.length > 0 ? `כל ${winners.length} המשתתפים שהצביעו קיבלו +${pts} נק׳ מתנה!` : 'סקר הושלם בהצלחה!'}</span>
                        </div>
                    </div>
                `;
            }
        } else if (winners.length === 0) {
            if (topCardEl) topCardEl.innerHTML = '';
            if (otherGridEl) otherGridEl.innerHTML = '';
            if (noWinnersEl) noWinnersEl.classList.remove('hidden');
        } else {
            if (noWinnersEl) noWinnersEl.classList.add('hidden');

            const topThree = winners.slice(0, 3);
            const runnersUp = winners.slice(3);

            if (topCardEl) {
                const countClass = `podium-count-${topThree.length}`;
                topCardEl.innerHTML = `
                    <div class="giant-podium-row ${countClass} max-w-4xl mx-auto">
                        ${topThree.map((w, idx) => {
                            const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉';
                            const isFirst = idx === 0;
                            const extraTag = w.streak >= 3
                                ? `<span class="px-2 py-0.5 rounded-full bg-orange-100 border border-orange-400 text-orange-900 text-[10px] font-black">🔥 רצף ${w.streak}</span>`
                                : w.source === 'web'
                                    ? '<span class="px-2 py-0.5 rounded-full bg-sky-100 border border-sky-400 text-sky-900 text-[10px] font-black">📱 /play</span>'
                                    : '';

                            return `
                                <div class="giant-podium-card giant-podium-card-${idx + 1} ${isFirst ? 'gold-sheen' : ''}" style="animation-delay:${idx * 75}ms">
                                    <div class="flex items-center justify-center gap-1.5">
                                        <span class="${isFirst ? 'text-2xl sm:text-3xl' : 'text-xl sm:text-2xl'}">${medal}</span>
                                        <span class="${isFirst ? 'text-3xl sm:text-4xl' : 'text-2xl sm:text-3xl'}">${w.houseIcon}</span>
                                    </div>
                                    <div class="font-display font-black ${isFirst ? 'text-xl sm:text-2xl text-amber-950' : 'text-base sm:text-lg text-slate-900'} leading-tight">
                                        ${escapeHtml(w.houseShortName || w.houseName)}
                                    </div>
                                    <div class="flex flex-wrap items-center justify-center gap-1.5">
                                        <span class="px-3 py-0.5 rounded-xl ${isFirst ? 'bg-emerald-600 text-white text-base sm:text-lg' : 'bg-emerald-100 border border-emerald-400 text-emerald-900 text-sm'} font-display font-black">
                                            +${w.earnedPoints} נק׳
                                        </span>
                                        <span class="px-2.5 py-0.5 rounded-xl bg-slate-900 border border-amber-400 text-yellow-200 font-display font-black text-xs sm:text-sm">
                                            סה״כ ${w.newTotalScore}
                                        </span>
                                    </div>
                                    <div class="flex items-center justify-center gap-1.5 text-xs font-bold text-slate-600">
                                        <span>⏱️ ${escapeHtml(w.elapsedSec)} שנ׳</span>
                                        ${extraTag}
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                `;
            }

            if (otherGridEl) {
                if (runnersUp.length > 0) {
                    otherGridEl.className = 'relative z-10 mb-3 max-w-4xl mx-auto';
                    otherGridEl.innerHTML = `
                        <div class="giant-runners-chips">
                            <span class="text-xs font-black text-emerald-800 ml-1">✅ גם צדקו:</span>
                            ${runnersUp.map((w) => `
                                <span class="giant-runner-chip">
                                    <span>${w.houseIcon}</span>
                                    <span>${escapeHtml(w.houseShortName || w.houseName)}</span>
                                    <span class="text-emerald-700 font-black">+${w.earnedPoints}</span>
                                    <span class="text-slate-500 text-[11px]">(${escapeHtml(w.elapsedSec)}s)</span>
                                </span>
                            `).join('')}
                        </div>
                    `;
                } else {
                    otherGridEl.innerHTML = '';
                }
            }
        }

        updateTop3Bars(viewState.leaderChangedOnLastReveal);

        overlay.classList.remove('hidden');
        overlay.classList.add('flex');
    }

    function closeGiantWinnerOverlay(cancelTimer = true) {
        const overlay = document.getElementById('giantWinnerOverlay');
        if (overlay) {
            overlay.classList.add('hidden');
            overlay.classList.remove('flex');
        }
        if (cancelTimer) {
            const clickers = getClickers();
            if (clickers) {
                clickers.cancelAutoAdvance();
                const counter = document.getElementById('autoAdvanceCounter');
                if (counter) {
                    counter.textContent = '⏸️ מעבר אוטומטי נעצר – לחץ "לשאלה הבאה"';
                }
            }
        }
    }

    function reopenGiantWinnerOverlay() {
        const clickers = getClickers();
        const summary = clickers ? clickers.getLastRevealSummary() : null;
        if (summary) {
            showGiantWinnerOverlay(summary);
        }
    }

    // =========================================================================
    // 8. שלב 3: זירת הבאזזר (ניסוח אוניברסלי ללקוחות + הבלטת מעבר לאתגר הבא)
    // =========================================================================
    function updateBuzzerGradeButtonsUI() {
        const disabled = viewState.buzzerGraded;
        ['btnDaddyGrade100', 'btnDaddyGrade70', 'btnDaddyGrade0'].forEach((id) => {
            const btn = document.getElementById(id);
            if (!btn) return;
            btn.disabled = disabled;
            btn.classList.toggle('opacity-45', disabled);
            btn.classList.toggle('cursor-not-allowed', disabled);
        });
        const nextBanner = document.getElementById('buzzerNextAfterGradeBtn');
        if (nextBanner) {
            nextBanner.classList.toggle('hidden', !disabled);
        }
    }

    function renderBuzzerStage(stage, itemIndex) {
        cleanup();
        const container = document.getElementById('mainContainer');
        const data = getData();
        const clickers = getClickers();
        if (!container || !data || !stage) return;

        const items = Array.isArray(stage.items) ? stage.items : [];
        if (items.length === 0) return;

        const safeIdx = Math.max(0, Math.min(items.length - 1, Number(itemIndex) || 0));
        const item = items[safeIdx];
        const houses = data.getHouses();
        const settings = data.getSettings();
        const info = getPhoneDisplayParts();
        const branding = getBrandingSafe();
        const unitName = branding.stageUnitName || 'שלב';
        const isPrivate = isPrivateHanukkahRoom();
        const isLastBuzzer = safeIdx === items.length - 1;

        viewState.buzzerStage = stage;
        viewState.buzzerItemIndex = safeIdx;
        viewState.buzzerSelectedHouseId = null;
        viewState.buzzerGraded = false;
        viewState.buzzerTimerRemaining = Number(item.timerSec || 15);

        if (clickers) clickers.setStudioMood('lobby');
        setHeaderBadge(`${stage.icon} ${unitName} ${stage.id}: ${stage.title} (${safeIdx + 1}/${items.length})`);
        triggerAutoDjScene(`candle_${stage.id}`);

        const grade100Label = isPrivate
            ? `💯 100 – מצטיין! (+${item.points || 20} נק׳)`
            : `💯 ביצוע מושלם! (+${item.points || 20} נק׳)`;
        const grade70Label = isPrivate
            ? '👍 70 – יש פוטנציאל! (+10 נק׳)'
            : '👍 ביצוע יפה! (+10 נק׳)';
        const grade0Label = isPrivate
            ? '🚨 ללוח / החוצה! (0 נק׳)'
            : '😅 ניסיון יפה! (0 נק׳)';

        container.innerHTML = `
            <div class="question-stage-card w-full h-full max-w-6xl rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-3 overflow-hidden fade-slide-in">
                <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-rose-200">
                    <div class="flex flex-wrap items-center gap-2">
                        <span class="px-3.5 py-1 rounded-xl bg-gradient-to-l from-rose-600 to-red-700 text-white font-display font-black text-sm shadow">
                            ${stage.icon} ${escapeHtml(unitName)} ${stage.id} • ${escapeHtml(String(stage.title || '').replace(' (+ באזזר!)', ''))}
                        </span>
                        <span class="px-2.5 py-1 rounded-xl bg-emerald-100 border border-emerald-400 text-emerald-900 text-xs font-black">
                            ☎️ <span dir="ltr" class="js-phone-display">${info.phone}</span> (שלוחה <span class="js-ext-display">${info.ext}</span>)
                        </span>
                    </div>

                    <div class="flex items-center gap-1.5">
                        <button onclick="GameApp.prevItem()" ${safeIdx === 0 ? 'disabled' : ''}
                                class="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white disabled:opacity-30 text-xs font-black transition" title="אתגר קודם (→)">
                            ➡️
                        </button>
                        <button onclick="GameApp.nextItem()"
                                class="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black transition" title="אתגר הבא (←)">
                            ${isLastBuzzer ? 'לסיכום השלב 🏁' : 'אתגר הבא ⬅️'}
                        </button>
                    </div>
                </div>

                ${buildSparkleProgressHtml(items, safeIdx, false)}

                <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0 items-center overflow-y-auto">
                    <div class="lg:col-span-7 question-prompt-box question-zoom-in rounded-2xl p-5 space-y-4">
                        <div class="text-xs sm:text-sm font-black text-rose-300">${escapeHtml(item.tag || 'אתגר באזזר חי')}</div>
                        <h2 class="font-display font-black text-2xl sm:text-3xl text-amber-300 leading-tight">${escapeHtml(item.title)}</h2>
                        <p class="text-base sm:text-xl font-bold text-white leading-relaxed">${escapeHtml(item.prompt)}</p>

                        <div class="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/15">
                            <div class="flex items-center gap-3">
                                <span id="buzzerChallengeTimer" class="font-display font-black text-4xl sm:text-5xl text-emerald-300 tabular-nums">
                                    ${viewState.buzzerTimerRemaining}
                                </span>
                                <span class="text-xs sm:text-sm font-bold text-slate-200">שניות<br>לאתגר</span>
                            </div>
                            <div class="flex items-center gap-2">
                                <button onclick="GameViews.startBuzzerChallengeTimer()"
                                        class="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm shadow transition">
                                    ▶️ הפעל שעון משימה
                                </button>
                                <button onclick="GameViews.resetBuzzerChallengeTimer()"
                                        class="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-sm transition">
                                    ↺ איפוס
                                </button>
                            </div>
                        </div>
                    </div>

                    <div class="lg:col-span-5 rounded-2xl bg-slate-900 border-2 border-rose-500/50 p-5 flex flex-col items-center justify-center gap-3 text-center">
                        <button id="openPhoneBuzzerBtn" onclick="GameViews.openPhoneBuzzer()"
                                class="buzzer-btn-glow w-36 h-36 sm:w-40 sm:h-40 rounded-full border-4 border-rose-200 flex flex-col items-center justify-center gap-1 text-white font-display font-black transition active:scale-95">
                            <span class="text-4xl">🚨</span>
                            <span class="text-lg">פתח באזזר!</span>
                            <span class="text-[11px] font-bold opacity-90">כל ספרה 0–9 תופסת</span>
                        </button>

                        <div id="buzzerWinnerBox" class="w-full rounded-xl bg-slate-950 border border-slate-700 p-3 text-sm font-bold text-slate-200">
                            לחץ על הכפתור האדום כדי לפתוח באזזר בטלפונים וב-/play, או בחר קבוצה ידנית:
                        </div>

                        <select id="manualBuzzerSelect" onchange="GameViews.pickManualBuzzerHouse(this.value)"
                                class="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-600 text-sm font-bold text-amber-200">
                            <option value="">-- או בחר קבוצה ידנית למתן ציון --</option>
                            ${houses.map((h) => `<option value="${h.id}">${h.icon} ${escapeHtml(h.name)}</option>`).join('')}
                        </select>
                    </div>
                </div>

                <div class="space-y-2 pt-2 border-t border-rose-200 shrink-0">
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <button id="btnDaddyGrade100" onclick="GameViews.giveDaddyGrade(100)"
                                class="gold-sheen py-3 px-4 rounded-2xl bg-gradient-to-l from-emerald-500 to-green-600 hover:brightness-110 text-slate-950 font-display font-black text-base sm:text-lg shadow-lg transition active:scale-95">
                            ${grade100Label}
                        </button>
                        <button id="btnDaddyGrade70" onclick="GameViews.giveDaddyGrade(70)"
                                class="py-3 px-4 rounded-2xl bg-gradient-to-l from-amber-400 to-yellow-500 hover:brightness-110 text-slate-950 font-display font-black text-base sm:text-lg shadow-lg transition active:scale-95">
                            ${grade70Label}
                        </button>
                        <button id="btnDaddyGrade0" onclick="GameViews.giveDaddyGrade(0)"
                                class="py-3 px-4 rounded-2xl bg-gradient-to-l from-rose-600 to-red-700 hover:brightness-110 text-white font-display font-black text-base sm:text-lg shadow-lg transition active:scale-95">
                            ${grade0Label}
                        </button>
                    </div>
                    <button id="buzzerNextAfterGradeBtn" type="button" onclick="GameApp.nextItem()"
                            class="hidden gold-sheen w-full py-2.5 rounded-2xl bg-gradient-to-l from-amber-400 via-yellow-300 to-amber-500 hover:brightness-110 text-slate-950 font-display font-black text-base shadow-xl transition pop-bounce-in">
                        ${isLastBuzzer ? '🏁 הציון הוענק! לחצו למעבר למצעד המהפכים ⬅️' : '⏭️ הציון הוענק! לחצו למעבר לאתגר הבא ⬅️'}
                    </button>
                </div>
            </div>
        `;

        if (settings.autoBuzzer !== false) {
            viewState.buzzerAutoOpenTimer = setTimeout(() => {
                openPhoneBuzzer();
            }, 350);
        }
    }

    function openPhoneBuzzer() {
        const clickers = getClickers();
        const item = viewState.buzzerStage && viewState.buzzerStage.items[viewState.buzzerItemIndex];
        const box = document.getElementById('buzzerWinnerBox');

        viewState.buzzerGraded = false;
        updateBuzzerGradeButtonsUI();

        if (box) {
            box.innerHTML = '<span class="text-rose-300 font-black animate-pulse">🚨 הבאזזר פתוח! הראשון שמקיש ספרה כלשהי בטלפון (0–9) או ב-/play תופס!</span>';
        }

        if (clickers) {
            clickers.startBuzzerRound(item, (winner) => {
                viewState.buzzerSelectedHouseId = winner.houseId;
                const sel = document.getElementById('manualBuzzerSelect');
                if (sel) sel.value = String(winner.houseId);

                if (box) {
                    box.innerHTML = `
                        <div class="pop-bounce-in text-center space-y-1">
                            <div class="text-xs font-black text-emerald-300">
                                ⚡ תפס ראשון ב-${escapeHtml(winner.elapsedSec)} שניות! ${winner.source === 'web' ? '📱 /play' : ''}
                            </div>
                            <div class="font-display text-2xl font-black text-yellow-300">${winner.houseIcon} ${escapeHtml(winner.houseName)}</div>
                        </div>
                    `;
                }
            });
        }
    }

    function pickManualBuzzerHouse(houseId) {
        const id = Number(houseId);
        if (!id) return;
        const data = getData();
        const house = data ? data.getHouseById(id) : null;
        if (!house) return;

        viewState.buzzerSelectedHouseId = house.id;
        viewState.buzzerGraded = false;
        updateBuzzerGradeButtonsUI();

        const box = document.getElementById('buzzerWinnerBox');
        if (box) {
            box.innerHTML = `
                <div class="text-center">
                    <div class="text-xs font-black text-amber-300">נבחר למשימה:</div>
                    <div class="font-display text-xl font-black text-white">${house.icon} ${escapeHtml(house.name)}</div>
                </div>
            `;
        }
    }

    function startBuzzerChallengeTimer() {
        if (viewState.buzzerTimerInterval) {
            clearInterval(viewState.buzzerTimerInterval);
            viewState.buzzerTimerInterval = null;
        }

        const item = viewState.buzzerStage && viewState.buzzerStage.items[viewState.buzzerItemIndex];
        if (viewState.buzzerTimerRemaining <= 0) {
            viewState.buzzerTimerRemaining = Number((item && item.timerSec) || 15);
            const elInit = document.getElementById('buzzerChallengeTimer');
            if (elInit) {
                elInit.textContent = String(viewState.buzzerTimerRemaining);
                elInit.className = 'font-display font-black text-4xl sm:text-5xl text-emerald-300 tabular-nums';
            }
        }

        const audio = getAudio();
        if (audio) audio.playSfx('openClickers');

        viewState.buzzerTimerInterval = setInterval(() => {
            if (isGloballyFrozen()) return;

            viewState.buzzerTimerRemaining -= 1;
            const el = document.getElementById('buzzerChallengeTimer');
            if (el) {
                el.textContent = String(Math.max(0, viewState.buzzerTimerRemaining));
                if (viewState.buzzerTimerRemaining <= 3) {
                    el.className = 'font-display font-black text-4xl sm:text-5xl text-rose-400 tabular-nums animate-pulse';
                }
            }

            if (viewState.buzzerTimerRemaining <= 0) {
                clearInterval(viewState.buzzerTimerInterval);
                viewState.buzzerTimerInterval = null;
                if (audio) audio.playSfx('buzzer');
            } else if (audio) {
                audio.playSfx(viewState.buzzerTimerRemaining <= 3 ? 'urgentTick' : 'tick');
            }
        }, 1000);
    }

    function resetBuzzerChallengeTimer() {
        if (viewState.buzzerTimerInterval) {
            clearInterval(viewState.buzzerTimerInterval);
            viewState.buzzerTimerInterval = null;
        }
        const item = viewState.buzzerStage && viewState.buzzerStage.items[viewState.buzzerItemIndex];
        viewState.buzzerTimerRemaining = Number((item && item.timerSec) || 15);
        const el = document.getElementById('buzzerChallengeTimer');
        if (el) {
            el.textContent = String(viewState.buzzerTimerRemaining);
            el.className = 'font-display font-black text-4xl sm:text-5xl text-emerald-300 tabular-nums';
        }
    }

    function giveDaddyGrade(grade) {
        const data = getData();
        const audio = getAudio();
        const app = getApp();
        const clickers = getClickers();
        const item = viewState.buzzerStage && viewState.buzzerStage.items[viewState.buzzerItemIndex];
        const settings = data ? data.getSettings() : {};
        const isPrivate = isPrivateHanukkahRoom();

        if (viewState.buzzerGraded) {
            if (app) app.showToast('✅ ציון כבר הוענק לאתגר זה! (לחצו למעבר לאתגר הבא או פתחו באזזר מחדש)');
            return;
        }

        const houseId = viewState.buzzerSelectedHouseId;
        if (!houseId && grade > 0) {
            if (app) app.showToast('👆 בחר קודם קבוצה (דרך הבאזזר או מהרשימה) כדי להעניק ציון!');
            return;
        }

        viewState.buzzerGraded = true;
        updateBuzzerGradeButtonsUI();

        const pts = grade === 100 ? Number((item && item.points) || 20) : grade === 70 ? 10 : 0;

        if (audio) {
            if (grade === 100) {
                audio.playSfx('grade100');
                audio.burstConfetti(110);
                const queue = [];
                if (isPrivate) queue.push({ folder: 'host', key: 'host_grade_100', gapMs: 180 });
                if (houseId && settings.houseVoicesEnabled !== false) {
                    const winItem = getHybridHouseQueueItemSafe(houseId, 'win');
                    if (winItem) queue.push(winItem);
                }
                if (queue.length > 0) audio.playVoiceQueue(queue, { interrupt: true });
            } else if (grade === 70) {
                audio.playSfx('grade70');
                audio.burstGoldSparks(45);
                if (isPrivate) audio.playHost('host_grade_70', { interrupt: true });
            } else {
                audio.playSfx('grade0');
                const queue = [];
                if (isPrivate) queue.push({ folder: 'host', key: 'host_grade_0', gapMs: 220 });
                if (houseId && settings.aiRoastsEnabled !== false && data && typeof data.getHouseRoastInfo === 'function') {
                    const roast = data.getHouseRoastInfo(houseId);
                    if (roast) {
                        data.markHouseRoasted(houseId);
                        const roastItem = getHybridHouseQueueItemSafe(houseId, 'roast', {
                            visualFallbackMs: 4000,
                            onStart: () => { if (clickers) clickers.showAiRoastBanner(roast); },
                            onEnd: () => { if (clickers) clickers.hideAiRoastBanner(); }
                        });
                        if (roastItem) queue.push(roastItem);
                    }
                }
                if (queue.length > 0) audio.playVoiceQueue(queue, { interrupt: true });
            }
        }

        if (houseId && pts > 0 && data) {
            const updated = data.updateHouseScore(houseId, pts);
            const deltas = {};
            deltas[houseId] = pts;
            if (clickers) clickers.syncStateToServer();
            if (app) {
                app.renderScoreboard(deltas);
                app.showToast(`💯 כל הכבוד! +${pts} נק׳ ל-${updated.shortName} (סה״כ ${updated.score} נק׳)`);
            }
        } else if (grade === 0 && app) {
            app.showToast(isPrivate ? '🚨 "ללוח! לצאת החוצה!" 😂' : '😅 ניסיון יפה! ממשיכים לאתגר הבא!');
        }
    }

    // =========================================================================
    // 9. שלב 7: גלגל המשימות (נקי לחלוטין משמות פרטיים באירועי לקוחות!)
    // =========================================================================
    const WHEEL_SLICE_COLORS = [
        '#2563eb', '#d97706', '#059669', '#dc2626', '#7c3aed',
        '#0891b2', '#db2777', '#ea580c', '#4f46e5', '#0d9488'
    ];

    function getAvailableWheelGroupsSafe() {
        const data = getData();
        if (!data) return [];
        if (typeof data.getAvailableWheelGroups === 'function') {
            return data.getAvailableWheelGroups();
        }
        return data.WHEEL_GROUPS ? Object.values(data.WHEEL_GROUPS) : [];
    }

    function getActiveWheelMembers() {
        const data = getData();
        if (!data) return [];
        const groups = getAvailableWheelGroupsSafe();
        const grp = groups.find((g) => g.id === viewState.wheelGroupId);
        if (!grp || viewState.wheelGroupId === 'houses') {
            return data.getHouses().map((h) => ({ label: h.shortName, fullName: h.name, houseId: h.id }));
        }
        return (grp.members || []).map((name) => ({
            label: name,
            fullName: name,
            houseId: data.resolveHouseIdByMemberName(name)
        }));
    }

    function renderWheelStage(stage, playIntroVoice = true) {
        cleanup();
        const container = document.getElementById('mainContainer');
        const data = getData();
        const audio = getAudio();
        const clickers = getClickers();
        if (!container || !data || !stage) return;

        const availGroups = getAvailableWheelGroupsSafe();
        if (!availGroups.some((g) => g.id === viewState.wheelGroupId)) {
            viewState.wheelGroupId = 'houses';
        }

        viewState.wheelStage = stage;
        viewState.wheelWinnerLabel = null;
        viewState.wheelWinnerHouseId = null;
        viewState.wheelCurrentTask = null;
        viewState.wheelPointsAwarded = false;
        viewState.wheelTaskTimerSec = 10;

        const branding = getBrandingSafe();
        const unitName = branding.stageUnitName || 'שלב';

        data.lightCandle(stage.id);
        setHeaderBadge(`${stage.icon} ${unitName} 7: ${stage.title}`);
        if (clickers) {
            clickers.setStudioMood('lobby');
            clickers.syncStateToServer({ phase: 'idle', stageId: 7, stageTheme: 'candle-theme-7' });
        }
        triggerAutoDjScene('candle_7');

        if (playIntroVoice && audio && isPrivateHanukkahRoom()) {
            audio.playHost('host_wheel_intro', { interrupt: true });
        }

        const houses = data.getHouses();
        const showGroupButtons = availGroups.length > 1;

        container.innerHTML = `
            <div class="question-stage-card w-full h-full max-w-6xl rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-3 overflow-hidden fade-slide-in">
                <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-pink-200 shrink-0">
                    <span class="px-3.5 py-1 rounded-xl bg-gradient-to-l from-pink-600 to-fuchsia-700 text-white font-display font-black text-sm shadow">
                        🎡 ${escapeHtml(unitName)} 7 • ${escapeHtml(stage.title)}
                    </span>

                    <div class="flex flex-wrap items-center gap-1.5">
                        ${showGroupButtons ? availGroups.map((g) => {
                            const active = viewState.wheelGroupId === g.id;
                            return `
                                <button onclick="GameViews.selectWheelGroup('${escapeHtml(g.id)}')"
                                        class="px-3 py-1.5 rounded-xl text-xs sm:text-sm font-black transition ${active ? 'bg-amber-400 text-slate-950 shadow' : 'bg-slate-200 text-slate-800 hover:bg-slate-300'}">
                                    ${escapeHtml(g.label)}
                                </button>
                            `;
                        }).join('') : ''}
                        <button onclick="GameApp.openStage(8)" class="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-sm font-black transition">
                            ל${escapeHtml(unitName)} 8 (הגמר) ⬅️
                        </button>
                    </div>
                </div>

                <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0 items-center overflow-y-auto">
                    <div class="lg:col-span-6 flex flex-col items-center justify-center gap-3">
                        <div class="relative flex items-center justify-center">
                            <div class="absolute -top-3 z-20 text-3xl drop-shadow-[0_4px_8px_rgba(0,0,0,0.6)]">🔻</div>
                            <div class="wheel-frame">
                                <canvas id="wheelCanvas" width="310" height="310" class="rounded-full block bg-slate-950"></canvas>
                            </div>
                        </div>

                        <button id="wheelSpinBtn" onclick="GameViews.spinWheel()"
                                class="gold-sheen px-8 py-3 rounded-2xl bg-gradient-to-l from-amber-400 via-yellow-300 to-amber-500 hover:brightness-110 text-slate-950 font-display font-black text-lg shadow-xl transition active:scale-95">
                            🎡 סובבו את הגלגל! (Space)
                        </button>
                    </div>

                    <div class="lg:col-span-6 flex flex-col gap-3">
                        <div class="flip-card-scene">
                            <div id="wheelFlipCardInner" class="flip-card-inner">
                                <div class="flip-card-face flip-card-front space-y-3">
                                    <div class="text-5xl animate-bounce">🃏✨</div>
                                    <div class="font-display text-2xl sm:text-3xl font-black text-yellow-200">
                                        קלף המשימה הסודי • ${escapeHtml(branding.honoreeName)}
                                    </div>
                                    <p class="text-sm sm:text-base text-slate-200 font-bold max-w-md mx-auto">
                                        לחצו על "סובבו את הגלגל" (או Space) — ברגע שהגלגל ייעצר, הקלף יתהפך באוויר ויחשוף את המשימה!
                                    </p>
                                </div>

                                <div class="flip-card-face flip-card-back text-right justify-between gap-3">
                                    <div id="wheelResultBox" class="space-y-2"></div>

                                    <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-pink-400/30">
                                        <div class="flex items-center gap-2">
                                            <span id="wheelTaskTimerDisplay" class="font-display font-black text-2xl text-yellow-300 tabular-nums">⏱️ --</span>
                                        </div>
                                        <div class="flex items-center gap-1.5">
                                            <button onclick="GameViews.startWheelTaskTimer(10)"
                                                    class="px-3 py-1 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs transition">
                                                ⏱️ 10 שנ׳
                                            </button>
                                            <button onclick="GameViews.startWheelTaskTimer(15)"
                                                    class="px-3 py-1 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-black text-xs transition">
                                                ⏱️ 15 שנ׳
                                            </button>
                                            <button onclick="GameViews.rerollWheelTask()"
                                                    class="px-3 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-200 font-bold text-xs transition">
                                                🎲 החלף
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div id="wheelAwardPanel" class="hidden rounded-2xl bg-emerald-50 border border-emerald-400 p-3">
                            <div class="flex flex-wrap items-center gap-2">
                                <select id="wheelAwardHouseSelect" class="flex-1 px-3 py-2 rounded-xl bg-white border border-slate-300 text-sm font-bold text-slate-900">
                                    ${houses.map((h) => `<option value="${h.id}">${h.icon} ${escapeHtml(h.name)}</option>`).join('')}
                                </select>
                                <button id="wheelAwardBtn" onclick="GameViews.awardWheelPoints()"
                                        class="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm shadow transition">
                                    🏆 הענק ניקוד משימה!
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        drawWheel();
    }

    function selectWheelGroup(groupId) {
        if (viewState.wheelSpinning) return;
        viewState.wheelGroupId = groupId;
        if (viewState.wheelStage) {
            renderWheelStage(viewState.wheelStage, false);
        }
    }

    function drawWheel() {
        const canvas = document.getElementById('wheelCanvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const targetSize = window.innerHeight < 760 ? 245 : 305;
        if (canvas.width !== targetSize) {
            canvas.width = targetSize;
            canvas.height = targetSize;
        }

        const members = getActiveWheelMembers();
        const count = Math.max(1, members.length);
        const cx = canvas.width / 2;
        const cy = canvas.height / 2;
        const radius = cx - 4;
        const arc = (Math.PI * 2) / count;

        ctx.clearRect(0, 0, canvas.width, canvas.height);

        for (let i = 0; i < count; i++) {
            const startAngle = viewState.wheelAngle + i * arc;
            const endAngle = startAngle + arc;

            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, radius, startAngle, endAngle);
            ctx.closePath();
            ctx.fillStyle = WHEEL_SLICE_COLORS[i % WHEEL_SLICE_COLORS.length];
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
            ctx.stroke();

            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(startAngle + arc / 2);
            ctx.textAlign = 'right';
            ctx.fillStyle = '#ffffff';
            ctx.font = `900 ${count > 6 ? 12 : 15}px Heebo, sans-serif`;
            ctx.shadowColor = 'rgba(0,0,0,0.65)';
            ctx.shadowBlur = 4;
            ctx.fillText(members[i].label, radius - 14, 5);
            ctx.restore();
        }

        ctx.beginPath();
        ctx.arc(cx, cy, 22, 0, Math.PI * 2);
        ctx.fillStyle = '#fde047';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#92400e';
        ctx.stroke();

        ctx.fillStyle = '#0f172a';
        ctx.font = '900 14px Heebo, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('👑', cx, cy + 1);
    }

    function pickRandomWheelTask() {
        const items = (viewState.wheelStage && viewState.wheelStage.items) || [];
        if (items.length === 0) {
            return { tag: 'משימת בונוס', text: 'מתנת בונוס! +15 נקודות!', points: 15 };
        }
        return items[Math.floor(Math.random() * items.length)];
    }

    function renderWheelResultCard() {
        const box = document.getElementById('wheelResultBox');
        const flipInner = document.getElementById('wheelFlipCardInner');
        const awardPanel = document.getElementById('wheelAwardPanel');
        const sel = document.getElementById('wheelAwardHouseSelect');
        const btn = document.getElementById('wheelAwardBtn');

        const task = viewState.wheelCurrentTask || { tag: 'משימת בונוס', text: 'מתנה! +15 נקודות!', points: 15 };
        const pts = Number(task.points || 20);

        if (box) {
            box.innerHTML = `
                <div class="space-y-2">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <span class="px-3 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black text-xs shadow">
                            🎯 נבחר בגלגל: ${escapeHtml(viewState.wheelWinnerLabel || '')}
                        </span>
                        <span class="px-2.5 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400 text-emerald-200 font-black text-xs">
                            +${pts} נק׳
                        </span>
                    </div>
                    <div class="font-display font-black text-xl sm:text-2xl text-yellow-200 leading-tight">
                        ${escapeHtml(task.tag || 'משימת גלגל')}
                    </div>
                    <p class="text-sm sm:text-base font-bold text-white leading-relaxed">
                        ${escapeHtml(task.text || '')}
                    </p>
                </div>
            `;
        }

        if (flipInner) flipInner.classList.add('is-flipped');
        if (awardPanel) awardPanel.classList.remove('hidden');
        if (sel && viewState.wheelWinnerHouseId) {
            sel.value = String(viewState.wheelWinnerHouseId);
        }
        if (btn) {
            btn.textContent = `🏆 הענק +${pts} נק׳!`;
            btn.disabled = false;
            btn.classList.remove('opacity-50');
        }
    }

    function spinWheel() {
        if (viewState.wheelSpinning || isGloballyFrozen()) return;
        const members = getActiveWheelMembers();
        if (members.length === 0) return;

        stopWheelTaskTimer();
        viewState.wheelSpinning = true;
        viewState.wheelPointsAwarded = false;

        const flipInner = document.getElementById('wheelFlipCardInner');
        if (flipInner) flipInner.classList.remove('is-flipped');

        const startAngle = viewState.wheelAngle;
        const extraSpins = (6 + Math.random() * 3) * Math.PI * 2;
        const targetAngle = startAngle + extraSpins;
        const duration = 5600;
        const startTime = performance.now();
        const arc = (Math.PI * 2) / members.length;
        let lastSliceIndex = -1;

        const audio = getAudio();
        const data = getData();
        const settings = data ? data.getSettings() : {};
        if (audio) {
            const spinClip = typeof audio.pickNoRepeatClip === 'function'
                ? audio.pickNoRepeatClip(['host_wheel_spin', 'host_wheel_spin_hype'], ['host_wheel_spin'])
                : 'host_wheel_spin';
            audio.playHost(spinClip || 'host_wheel_spin', { interrupt: true });
        }

        function step(now) {
            const elapsed = now - startTime;
            const t = Math.min(1, elapsed / duration);
            const eased = 1 - Math.pow(1 - t, 3.2);
            viewState.wheelAngle = startAngle + (targetAngle - startAngle) * eased;
            drawWheel();

            const pointerAngle = (1.5 * Math.PI - (viewState.wheelAngle % (Math.PI * 2)) + Math.PI * 4) % (Math.PI * 2);
            const sliceIdx = Math.floor(pointerAngle / arc) % members.length;

            if (sliceIdx !== lastSliceIndex) {
                lastSliceIndex = sliceIdx;
                if (audio) audio.playSfx('wheelTick');
            }

            if (t < 1) {
                viewState.wheelRafId = requestAnimationFrame(step);
            } else {
                viewState.wheelSpinning = false;
                viewState.wheelRafId = null;

                const winner = members[sliceIdx];
                viewState.wheelWinnerLabel = winner.fullName;
                viewState.wheelWinnerHouseId = winner.houseId;
                viewState.wheelCurrentTask = pickRandomWheelTask();

                renderWheelResultCard();

                if (audio) {
                    audio.playSfx('wheelWin');
                    audio.playSfx('cardFlip');
                    audio.burstConfetti(90);

                    const playWinQueue = () => {
                        const queue = [{ folder: 'host', key: 'host_wheel_win', gapMs: 180 }];
                        if (winner.houseId && settings.houseVoicesEnabled !== false) {
                            const winItem = getHybridHouseQueueItemSafe(winner.houseId, 'win');
                            if (winItem) queue.push(winItem);
                        }
                        audio.playVoiceQueue(queue, { interrupt: true });
                    };

                    if (typeof audio.fadeOutHostVoice === 'function') {
                        audio.fadeOutHostVoice(320, playWinQueue);
                    } else {
                        playWinQueue();
                    }
                }
            }
        }

        viewState.wheelRafId = requestAnimationFrame(step);
    }

    function startWheelTaskTimer(seconds) {
        stopWheelTaskTimer();
        viewState.wheelTaskTimerSec = Math.max(1, Number(seconds || 10));
        const disp = document.getElementById('wheelTaskTimerDisplay');
        const audio = getAudio();

        if (audio) audio.playSfx('openClickers');
        if (disp) {
            disp.textContent = `⏱️ ${viewState.wheelTaskTimerSec} שנ׳`;
            disp.className = 'font-display font-black text-2xl text-emerald-300 tabular-nums';
        }

        viewState.wheelTaskTimerInterval = setInterval(() => {
            if (isGloballyFrozen()) return;

            viewState.wheelTaskTimerSec -= 1;
            if (disp) {
                disp.textContent = viewState.wheelTaskTimerSec > 0 ? `⏱️ ${viewState.wheelTaskTimerSec} שנ׳` : '🔔 הזמן תם!';
                if (viewState.wheelTaskTimerSec <= 3 && viewState.wheelTaskTimerSec > 0) {
                    disp.className = 'font-display font-black text-2xl text-rose-400 tabular-nums animate-pulse';
                }
            }
            if (viewState.wheelTaskTimerSec <= 0) {
                stopWheelTaskTimer();
                if (audio) audio.playSfx('buzzer');
            } else if (audio) {
                audio.playSfx(viewState.wheelTaskTimerSec <= 3 ? 'urgentTick' : 'tick');
            }
        }, 1000);
    }

    function rerollWheelTask() {
        if (!viewState.wheelWinnerLabel) return;
        viewState.wheelCurrentTask = pickRandomWheelTask();
        viewState.wheelPointsAwarded = false;
        const audio = getAudio();
        if (audio) audio.playSfx('cardFlip');
        renderWheelResultCard();
    }

    function awardWheelPoints() {
        if (viewState.wheelPointsAwarded || !viewState.wheelCurrentTask) return;
        const sel = document.getElementById('wheelAwardHouseSelect');
        const houseId = Number((sel && sel.value) || viewState.wheelWinnerHouseId || 1);
        const pts = Number(viewState.wheelCurrentTask.points || 20);

        const data = getData();
        const audio = getAudio();
        const app = getApp();
        const clickers = getClickers();

        if (data) {
            const updated = data.updateHouseScore(houseId, pts);
            viewState.wheelPointsAwarded = true;

            const btn = document.getElementById('wheelAwardBtn');
            if (btn) {
                btn.textContent = '✅ הניקוד הוענק!';
                btn.disabled = true;
                btn.classList.add('opacity-50');
            }

            if (clickers) clickers.syncStateToServer();
            if (audio) {
                audio.playSfx('bonus');
                audio.burstGoldSparks(55);
            }
            if (app && updated) {
                const deltas = {};
                deltas[houseId] = pts;
                app.renderScoreboard(deltas);
                app.showToast(`🎉 +${pts} נק׳ הוענקו ל-${updated.shortName} (סה״כ ${updated.score} נק׳)!`);
            }
        }
    }

    // =========================================================================
    // 10. שלב 8: בחירת הגמר + מעבר לפודיום המדורג
    // =========================================================================
    function renderNoaStage(stage) {
        cleanup();
        const container = document.getElementById('mainContainer');
        const data = getData();
        const audio = getAudio();
        const clickers = getClickers();
        if (!container || !data || !stage) return;

        const branding = getBrandingSafe();
        const unitName = branding.stageUnitName || 'שלב';
        const housesCount = data.getHouses().length;

        viewState.noaBonusGiven = false;
        viewState.noaChosenId = null;
        setHeaderBadge(`👑 ${unitName} 8: בחירת הגמר`);
        if (clickers) {
            clickers.setStudioMood('golden');
            clickers.syncStateToServer({ phase: 'idle', stageId: 8, stageTheme: 'candle-theme-8' });
        }
        triggerAutoDjScene('candle_8');
        if (audio && isPrivateHanukkahRoom()) {
            audio.playHost('host_noa_intro', { interrupt: true });
        }

        const choices = Array.isArray(stage.choices) ? stage.choices : [];
        const bonus = Number(stage.bonusPoints || 15);

        container.innerHTML = `
            <div class="question-stage-card question-stage-golden w-full max-w-5xl rounded-3xl p-6 sm:p-8 text-center space-y-6 fade-slide-in">
                <div class="space-y-2">
                    <span class="inline-block px-4 py-1.5 rounded-full bg-amber-400 text-slate-950 font-black text-xs sm:text-sm shadow">
                        ${branding.preset.unitIcon} ${escapeHtml(unitName)} 8 החגיגי • מתנה לכל ${housesCount} הקבוצות!
                    </span>
                    <h2 class="font-display font-black text-3xl sm:text-5xl text-amber-900 drop-shadow-sm">
                        👑 הבחירה החגיגית של ${escapeHtml(branding.honoreeName)}!
                    </h2>
                    <p class="text-base sm:text-xl text-slate-700 font-bold">
                        לחצו על אחת משתי האפשרויות הגדולות – וכולם מקבלים <span class="text-amber-700 font-black">+${bonus} נקודות מתנה!</span>
                    </p>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    ${choices.map((ch, idx) => `
                        <button onclick="GameViews.triggerNoaChoice('${escapeHtml(ch.id)}')"
                                class="gold-sheen group rounded-3xl p-6 sm:p-8 border-2 border-amber-300/70 ${idx === 0 ? 'bg-gradient-to-br from-pink-600/90 via-rose-500/85 to-amber-500/85' : 'bg-gradient-to-br from-sky-600/90 via-indigo-600/85 to-purple-600/85'} hover:scale-[1.03] active:scale-95 transition shadow-2xl flex flex-col items-center gap-3">
                            <span class="text-6xl sm:text-7xl group-hover:scale-110 transition-transform drop-shadow-lg">${ch.icon}</span>
                            <span class="font-display font-black text-2xl sm:text-3xl text-white drop-shadow">${escapeHtml(ch.title)}</span>
                            <span class="text-sm sm:text-base font-bold text-amber-100">${escapeHtml(ch.subtitle)}</span>
                        </button>
                    `).join('')}
                </div>

                <div id="noaResultBanner" class="hidden rounded-2xl bg-emerald-50 border-2 border-emerald-500 p-4 space-y-3 pop-bounce-in">
                    <div id="noaResultText" class="font-display text-2xl font-black text-emerald-950"></div>
                    <button onclick="GameApp.openPodium()"
                            class="gold-sheen px-8 py-3.5 rounded-2xl bg-gradient-to-l from-amber-400 via-yellow-300 to-amber-500 hover:brightness-110 text-slate-950 font-display font-black text-xl shadow-2xl transition active:scale-95">
                        🏆 אל טקס פודיום המנצחים הגדול!
                    </button>
                </div>
            </div>
        `;
    }

    function triggerNoaChoice(choiceId) {
        const data = getData();
        const audio = getAudio();
        const app = getApp();
        const clickers = getClickers();
        if (!data) return;

        const stage = data.getStage(8);
        const bonus = Number((stage && stage.bonusPoints) || 15);

        const effectiveChoiceId = viewState.noaBonusGiven && viewState.noaChosenId ? viewState.noaChosenId : choiceId;
        const choice = stage && stage.choices && stage.choices.find((c) => c.id === effectiveChoiceId);
        const label = choice ? `${choice.icon} ${choice.title}` : '🎁 מתנת גמר!';

        if (!viewState.noaBonusGiven) {
            viewState.noaBonusGiven = true;
            viewState.noaChosenId = effectiveChoiceId;
            data.lightCandle(8);

            const deltas = {};
            data.getHouses().forEach((h) => {
                data.updateHouseScore(h.id, bonus);
                deltas[h.id] = bonus;
            });

            if (clickers) clickers.syncStateToServer();
            if (app) app.renderScoreboard(deltas);

            if (audio && isPrivateHanukkahRoom()) {
                audio.playHost('host_noa_bonus', { interrupt: true });
            }
        }

        if (audio) {
            audio.playSfx('bonus');
            audio.burstConfetti(150);
        }

        const banner = document.getElementById('noaResultBanner');
        const txt = document.getElementById('noaResultText');
        const branding = getBrandingSafe();
        const housesCount = data.getHouses().length;
        if (txt) txt.textContent = `איזו בחירה אלופה של ${branding.honoreeName}: ${label} — כל ${housesCount} הקבוצות קיבלו +${bonus} נקודות מתנה! 🎉`;
        if (banner) banner.classList.remove('hidden');
    }

    // =========================================================================
    // 11. מצעד המהפכים המונפש בסוף כל שלב
    // =========================================================================
    function renderStageSummary(stage) {
        cleanup();
        const container = document.getElementById('mainContainer');
        const data = getData();
        const audio = getAudio();
        const clickers = getClickers();
        if (!container || !data || !stage) return;

        const branding = getBrandingSafe();
        const unitName = branding.stageUnitName || 'שלב';
        data.lightCandle(stage.id);
        setHeaderBadge(`🏁 מצעד המהפכים – סיום ${unitName} ${stage.id}`);
        const analytics = data.getStageAnalytics(stage.id);
        const sorted = analytics.sortedNow || data.getSortedHousesSnapshot();
        const settings = data.getSettings();
        const maxScore = Math.max(1, sorted[0] ? sorted[0].score : 1);
        const nextStageId = stage.id < 8 ? stage.id + 1 : null;

        if (clickers) {
            clickers.setStudioMood(analytics.leaderChanged ? 'golden' : 'reveal');
            clickers.syncStateToServer({ phase: 'idle', stageId: stage.id, stageTheme: `candle-theme-${stage.id}` });
        }
        if (Number(stage.id) === 4) {
            triggerAutoDjScene('midgame_break');
        }

        if (audio) {
            audio.playSfx(analytics.leaderChanged ? 'victory' : 'candle');
            audio.burstGoldSparks(analytics.leaderChanged ? 90 : 65);

            if (analytics.leaderChanged) {
                const queue = [{ folder: 'host', key: 'host_upset_alert', gapMs: 220 }];
                if (analytics.newLeader && settings.houseVoicesEnabled !== false) {
                    const leaderWin = getHybridHouseQueueItemSafe(analytics.newLeader.id, 'win');
                    if (leaderWin) queue.push(leaderWin);
                }
                audio.playVoiceQueue(queue, { interrupt: true });
            } else {
                const gap12 = sorted.length >= 2
                    ? Math.max(0, Number(sorted[0].score || 0) - Number(sorted[1].score || 0))
                    : 0;
                if (Number(stage.id) === 4) {
                    audio.playHost('host_halfway_energy', { interrupt: true });
                } else if (gap12 >= 1 && gap12 <= 25 && Number(sorted[0].score || 0) > 0) {
                    audio.playHost('host_close_race', { interrupt: true });
                } else if (typeof audio.playHostFromBag === 'function') {
                    audio.playHostFromBag('stage_summary_regular', {
                        interrupt: true,
                        fallbackKeys: ['host_stage_summary', 'host_comeback_energy']
                    });
                } else if (typeof audio.playHostRandom === 'function') {
                    audio.playHostRandom(['host_stage_summary', 'host_comeback_energy'], { interrupt: true });
                } else {
                    audio.playHost('host_stage_summary', { interrupt: true });
                }
            }
        }

        const fastest = analytics.fastestRecord;
        const isCrowd = sorted.length > 20 || isCrowdModeSafe();
        const displaySorted = isCrowd ? sorted.slice(0, 10) : sorted;
        const isPreview = typeof data.isPreviewOnly === 'function' && data.isPreviewOnly();
        const autopilotStageSec = (!isPreview && settings.autoFlow !== false && settings.autoAdvanceStages !== false)
            ? Math.max(0, Number(settings.stageSummaryAutoSec ?? 10))
            : 0;

        const doneStatusText = branding.preset.layout === 'menorah'
            ? `🕯️ נר ${stage.id} הודלק בהצלחה!`
            : `${branding.preset.unitIcon} ${escapeHtml(unitName)} ${stage.id} הושלם בהצלחה!`;
        const homeReturnLabel = branding.preset.layout === 'menorah' ? '🏠 חזרה לחנוכייה' : '🏠 חזרה למסך האירוע';
        const summaryHeading = isCrowd
            ? `📊 מצעד המהפכים – עשרת המובילים (מתוך ${sorted.length} משתתפים!)`
            : `📊 מצעד המהפכים – טבלת ${sorted.length} הקבוצות!`;

        container.innerHTML = `
            <div class="question-stage-card ${analytics.leaderChanged ? 'question-stage-golden' : ''} w-full h-full max-w-6xl rounded-3xl p-4 sm:p-6 flex flex-col justify-between gap-3 overflow-hidden fade-slide-in">
                <div class="flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <div class="text-right">
                        <div class="inline-flex items-center gap-2 px-3 py-0.5 rounded-full bg-amber-100 border border-amber-400 text-amber-950 font-black text-xs mb-1">
                            <span>${doneStatusText}</span>
                            ${analytics.leaderChanged ? '<span class="px-2 py-0.5 rounded-full bg-rose-600 text-white animate-pulse">🔥 מהפך בצמרת הלוח!</span>' : ''}
                        </div>
                        <h2 class="font-display font-black text-2xl sm:text-4xl text-slate-900 leading-tight">
                            ${summaryHeading}
                        </h2>
                    </div>

                    ${fastest ? `
                        <div class="rounded-2xl bg-amber-50 border-2 border-amber-400 px-4 py-2 flex items-center gap-3 shadow-md">
                            <span class="text-3xl">⚡</span>
                            <div class="text-right leading-tight">
                                <div class="text-[11px] font-black text-amber-900">שיאן המהירות של ${escapeHtml(unitName)} ${stage.id}:</div>
                                <div class="font-display font-black text-base text-slate-900">
                                    ${fastest.houseIcon} ${escapeHtml(fastest.houseShortName)} • <span class="text-emerald-700">${escapeHtml(fastest.elapsedSec)} שנ׳!</span>
                                </div>
                            </div>
                        </div>
                    ` : ''}
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-2 flex-1 min-h-0 content-start overflow-y-auto pr-1">
                    ${displaySorted.map((h, idx) => {
                        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
                        const targetPct = Math.max(8, Math.round((h.score / maxScore) * 100));
                        const ch = analytics.rankChanges[h.id] || { deltaRank: 0, scoreGained: 0 };
                        const climbedBadge = ch.deltaRank > 0
                            ? `<span class="px-2 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400 text-emerald-200 text-[10px] font-black">🚀 +${ch.deltaRank} מקומות!</span>`
                            : ch.scoreGained > 0
                                ? `<span class="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 text-[10px] font-black">+${ch.scoreGained} בשלב</span>`
                                : '';

                        return `
                            <div class="rounded-2xl bg-slate-900/95 border ${idx === 0 ? 'border-amber-400 shadow-[0_0_20px_rgba(251,191,36,0.28)]' : 'border-slate-700'} px-3 py-2 flex items-center gap-2.5">
                                <span class="text-xl w-7 text-center font-display font-black text-white shrink-0">${medal}</span>
                                <span class="text-2xl shrink-0">${h.icon}</span>
                                <div class="flex-1 min-w-0">
                                    <div class="flex items-center justify-between gap-2 mb-1">
                                        <div class="flex items-center gap-1.5 min-w-0">
                                            <span class="font-display font-black text-sm sm:text-base text-white truncate">${escapeHtml(h.name)}</span>
                                            ${climbedBadge}
                                        </div>
                                        <span class="font-display font-black text-base sm:text-lg text-amber-300 shrink-0">${h.score} נק׳</span>
                                    </div>
                                    <div class="h-2 rounded-full bg-slate-950 overflow-hidden">
                                        <div class="summary-score-bar bar-grow-anim h-full rounded-full ${idx === 0 ? 'bg-gradient-to-l from-yellow-300 via-amber-400 to-orange-500' : idx <= 2 ? 'bg-gradient-to-l from-emerald-400 to-teal-500' : 'bg-gradient-to-l from-blue-400 to-indigo-500'}"
                                             data-target-width="${targetPct}%" style="width: 0%;"></div>
                                    </div>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>

                <div class="flex flex-wrap items-center justify-center gap-3 pt-1 shrink-0">
                    ${autopilotStageSec > 0 ? `
                        <div id="stageAutoAdvanceBadge" class="autopilot-countdown-pill">
                            <span id="stageAutoAdvanceText">✈️ טייס אוטומטי: ממשיכים בעוד ${autopilotStageSec} שנ׳...</span>
                            <button type="button" onclick="GameViews.cancelStageAutoAdvance()"
                                    class="px-2 py-0.5 rounded-full bg-emerald-200 hover:bg-emerald-300 text-emerald-950 text-xs font-black transition">
                                ⏸️ עצור
                            </button>
                        </div>
                    ` : ''}
                    <button onclick="GameApp.goHome()"
                            class="px-5 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white font-black text-sm sm:text-base transition">
                        ${homeReturnLabel}
                    </button>
                    ${isPreview ? `
                        <button type="button" onclick="GameApp.openAccountOrUpgrade()"
                           class="gold-sheen px-7 py-2.5 rounded-2xl bg-gradient-to-l from-amber-400 via-yellow-300 to-amber-500 hover:brightness-110 text-slate-950 font-display font-black text-base sm:text-lg shadow-xl transition">
                            🚀 אהבתם? פתחו את האירוע המלא שלכם!
                        </button>
                    ` : nextStageId ? `
                        <button onclick="GameApp.openStage(${nextStageId})"
                                class="gold-sheen px-7 py-2.5 rounded-2xl bg-gradient-to-l from-amber-400 via-yellow-300 to-amber-500 hover:brightness-110 text-slate-950 font-display font-black text-base sm:text-lg shadow-xl transition">
                            ${branding.preset.unitIcon} ${escapeHtml(branding.preset.stageActionVerb)} ${escapeHtml(unitName)} ${nextStageId} ⬅️
                        </button>
                    ` : `
                        <button onclick="GameApp.openPodium()"
                                class="gold-sheen px-7 py-2.5 rounded-2xl bg-gradient-to-l from-amber-400 via-yellow-300 to-amber-500 text-slate-950 font-display font-black text-base sm:text-lg shadow-xl">
                            🏆 לטקס פודיום המנצחים!
                        </button>
                    `}
                </div>
            </div>
        `;

        setTimeout(() => {
            document.querySelectorAll('.summary-score-bar').forEach((bar) => {
                const w = bar.getAttribute('data-target-width') || '10%';
                bar.style.width = w;
            });
        }, 120);

        if (autopilotStageSec > 0) {
            clearStageAutoAdvance();
            viewState.stageAutoAdvanceSec = autopilotStageSec;
            viewState.stageAutoAdvanceTimer = setInterval(() => {
                if (isGloballyFrozen()) return;
                viewState.stageAutoAdvanceSec -= 1;
                const txtEl = document.getElementById('stageAutoAdvanceText');
                if (viewState.stageAutoAdvanceSec <= 0) {
                    clearStageAutoAdvance();
                    const app = getApp();
                    if (app) {
                        if (nextStageId) app.openStage(nextStageId);
                        else app.openPodium();
                    }
                } else if (txtEl) {
                    txtEl.textContent = `✈️ טייס אוטומטי: ממשיכים בעוד ${viewState.stageAutoAdvanceSec} שנ׳...`;
                }
            }, 1000);
        }
    }

    // =========================================================================
    // 12. טקס פודיום המנצחים המדורג
    // =========================================================================
    function revealPodiumStepElement(id) {
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.remove('podium-step-hidden');
        el.classList.add('podium-step-revealed');
    }

    function schedulePodiumStep(delayMs, token, fn) {
        const id = setTimeout(() => {
            if (token !== viewState.podiumCeremonyToken) return;
            if (isGloballyFrozen()) {
                schedulePodiumStep(450, token, fn);
                return;
            }
            fn();
        }, delayMs);
        viewState.podiumTimers.push(id);
    }

    function revealAllPodiumNow() {
        clearPodiumTimers();
        viewState.podiumFullyRevealed = true;
        ['podiumStep3', 'podiumStep2', 'podiumStep1', 'podiumRestGrid'].forEach(revealPodiumStepElement);

        const skipBtn = document.getElementById('podiumSkipBtn');
        if (skipBtn) skipBtn.classList.add('hidden');

        const data = getData();
        const audio = getAudio();
        const sorted = data ? data.getSortedHousesSnapshot() : [];
        const first = sorted[0];
        const houseVoicesOn = !data || data.getSettings().houseVoicesEnabled !== false;

        if (audio) {
            audio.stopHostVoice(false);
            audio.playSfx('fanfare');
            audio.burstConfetti(185);
            audio.burstGoldSparks(90);

            const queue = [{ folder: 'host', key: 'host_podium_1', gapMs: 220 }];
            if (houseVoicesOn && first) {
                const firstItem = getHybridHouseQueueItemSafe(first.id, 'win');
                if (firstItem) queue.push(firstItem);
            }
            audio.playVoiceQueue(queue, { interrupt: true });
        }
    }

    function runPodiumCeremony() {
        clearPodiumTimers();
        const myToken = viewState.podiumCeremonyToken;
        viewState.podiumFullyRevealed = false;

        ['podiumStep3', 'podiumStep2', 'podiumStep1', 'podiumRestGrid'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) {
                el.classList.remove('podium-step-revealed');
                el.classList.add('podium-step-hidden');
            }
        });

        const skipBtn = document.getElementById('podiumSkipBtn');
        if (skipBtn) skipBtn.classList.remove('hidden');

        triggerAutoDjScene('podium', { fadeMs: 1400 });

        const data = getData();
        const audio = getAudio();
        const sorted = data ? data.getSortedHousesSnapshot() : [];
        const first = sorted[0];
        const second = sorted[1];
        const third = sorted[2];
        const houseVoicesOn = !data || data.getSettings().houseVoicesEnabled !== false;
        const hostOn = Boolean(audio && audio.isHostVoiceEnabled && audio.isHostVoiceEnabled() && !audio.isMasterMuted());

        const runStep1Winner = () => {
            if (myToken !== viewState.podiumCeremonyToken) return;
            viewState.podiumFullyRevealed = true;
            revealPodiumStepElement('podiumStep1');
            revealPodiumStepElement('podiumRestGrid');
            if (skipBtn) skipBtn.classList.add('hidden');

            if (audio) {
                audio.playSfx('fanfare');
                audio.burstConfetti(220);
                audio.burstGoldSparks(110);

                const queue = [{ folder: 'host', key: 'host_podium_1', gapMs: 220 }];
                if (houseVoicesOn && first) {
                    const firstItem = getHybridHouseQueueItemSafe(first.id, 'win');
                    if (firstItem) queue.push(firstItem);
                }
                audio.playVoiceQueue(queue, { interrupt: true });
            }
        };

        const runDrumrollThenFirst = () => {
            if (myToken !== viewState.podiumCeremonyToken) return;
            if (audio) audio.playSoundboard('drumroll');
            schedulePodiumStep(1950, myToken, runStep1Winner);
        };

        const runStep2Second = () => {
            if (myToken !== viewState.podiumCeremonyToken) return;
            revealPodiumStepElement('podiumStep2');
            if (audio) {
                audio.playSfx('podiumStep');
                audio.burstGoldSparks(45);
            }
            if (hostOn && audio) {
                const queue = [{ folder: 'host', key: 'host_podium_2', gapMs: 220 }];
                if (houseVoicesOn && second) {
                    const secondItem = getHybridHouseQueueItemSafe(second.id, 'win');
                    if (secondItem) queue.push(secondItem);
                }
                audio.playVoiceQueue(queue, {
                    interrupt: true,
                    onComplete: () => schedulePodiumStep(450, myToken, runDrumrollThenFirst)
                });
            } else {
                schedulePodiumStep(2000, myToken, runDrumrollThenFirst);
            }
        };

        const runStep3Third = () => {
            if (myToken !== viewState.podiumCeremonyToken) return;
            revealPodiumStepElement('podiumStep3');
            if (audio) audio.playSfx('podiumStep');

            if (hostOn && audio) {
                const queue = [{ folder: 'host', key: 'host_podium_3', gapMs: 220 }];
                if (houseVoicesOn && third) {
                    const thirdItem = getHybridHouseQueueItemSafe(third.id, 'win');
                    if (thirdItem) queue.push(thirdItem);
                }
                audio.playVoiceQueue(queue, {
                    interrupt: true,
                    onComplete: () => schedulePodiumStep(450, myToken, runStep2Second)
                });
            } else {
                schedulePodiumStep(2000, myToken, runStep2Second);
            }
        };

        const runIntroDrumThenThird = () => {
            if (myToken !== viewState.podiumCeremonyToken) return;
            if (hostOn && audio) {
                audio.playHost('host_game_over_drum', {
                    interrupt: true,
                    maxDurationMs: 22000,
                    onEnd: () => schedulePodiumStep(350, myToken, runStep3Third)
                });
            } else {
                schedulePodiumStep(400, myToken, runStep3Third);
            }
        };

        schedulePodiumStep(350, myToken, runIntroDrumThenThird);
    }

    // =========================================================================
    // 12B. טקס ההודיה והסיום (דינמי ללקוחות מסחריים + שמור מלא לחדר 2026!)
    // =========================================================================
    function showFinaleCard(icon, title, subtitle, stepText = '') {
        const overlay = document.getElementById('finaleCeremonyOverlay');
        if (!overlay) return;

        const branding = getBrandingSafe();
        const iconEl = document.getElementById('finaleCardIcon');
        const stepEl = document.getElementById('finaleCardStep');
        const titleEl = document.getElementById('finaleCardTitle');
        const subEl = document.getElementById('finaleCardSubtitle');

        if (iconEl) iconEl.textContent = icon || '❤️✨';
        if (stepEl) {
            if (stepText) {
                stepEl.textContent = stepText;
                stepEl.classList.remove('hidden');
            } else {
                stepEl.classList.add('hidden');
            }
        }
        if (titleEl) titleEl.textContent = title || `תודה לכל המשתתפים ב${branding.eventTitle}!`;
        if (subEl) subEl.textContent = subtitle || '';

        overlay.classList.remove('hidden');
        overlay.classList.add('flex');
    }

    function stopFinaleThanksCeremony(stopAudio = true) {
        hideFinaleOverlayUI();
        if (stopAudio) {
            const audio = getAudio();
            if (audio) audio.stopHostVoice(false);
        }
    }

    function startFinaleThanksCeremony() {
        clearPodiumTimers();
        const audio = getAudio();
        const app = getApp();
        const data = getData();
        const branding = getBrandingSafe();
        viewState.finaleCeremonyActive = true;

        triggerAutoDjScene('thanks_ceremony', { fadeMs: 2200 });

        if (!isPrivateHanukkahRoom()) {
            const count = data ? data.getHouses().length : 0;
            showFinaleCard(
                '🏆✨',
                `תודה ענקית לכל המשתתפים ב${branding.eventTitle}!`,
                `איזה ערב בלתי נשכח של שמחה, צחוק ופרגון — ${count > 0 ? `כל ${count} המשתתפים ניצחו הערב` : 'ניפגש תמיד בשמחות'}!`,
                branding.eventSubtitle || 'סיום חגיגי'
            );
            if (audio) {
                audio.playSfx('fanfare');
                audio.burstConfetti(190);
                audio.burstGoldSparks(90);
            }
            return;
        }

        const steps = [
            {
                key: 'host_grand_finale_summary',
                icon: '🏆✨',
                step: 'טקס הסיום • 1 מתוך 7',
                title: 'איזה ערב בלתי נשכח עברנו יחד!',
                subtitle: 'צחוק, מתח, פרגון ומשפחתיות — היום באמת כל 10 הבתים ניצחו!',
                gapMs: 380,
                onStartExtra: () => {
                    if (audio) audio.burstGoldSparks(75);
                }
            },
            {
                key: 'host_thanks_parents_main',
                icon: '❤️🕎',
                step: 'הוקרה מהלב • 2 מתוך 7',
                title: 'תודה ענקית לאבא ולאמא היקרים שלנו!',
                subtitle: 'אתם השמש שמאיר את כל החנוכייה של משפחת תורג׳מן – על האהבה, האירוח והבית החם!',
                gapMs: 420
            },
            {
                key: 'host_thanks_mom_special',
                icon: '💐👑',
                step: 'תודה מיוחדת • 3 מתוך 7',
                title: 'תודה מיוחדת לאמא היקרה והמלכה שלנו!',
                subtitle: 'על הלב הענק, הדאגה לכל פרט ולכל נכד, והאור שאת מכניסה לכולנו בכל יום!',
                gapMs: 550,
                onEndExtra: () => {
                    if (audio) {
                        audio.playSoundboard('applause');
                        audio.burstGoldSparks(65);
                    }
                }
            },
            {
                key: 'host_thanks_dad_special',
                icon: '👑🕯️',
                step: 'תודה מיוחדת • 4 מתוך 7',
                title: 'כפיים ענקיות לאבא היקר שלנו!',
                subtitle: 'המלך של שולחן השבת, השלווה, החיוך והחינוך – אוהבים ומעריכים עד השמיים!',
                gapMs: 550,
                onEndExtra: () => {
                    if (audio) {
                        audio.playSoundboard('applause');
                        audio.burstGoldSparks(65);
                    }
                }
            },
            {
                key: 'host_overseas_farewell',
                icon: '✈️💖',
                step: 'חיבוק מעבר לים • 5 מתוך 7',
                title: 'חיבוק ענק לאחים האהובים שלנו בחו״ל!',
                subtitle: 'הייתם איתנו כאן בסלון בכל שנייה – חנוכה שמח ונתראה בקרוב בעזרת ה׳!',
                gapMs: 380
            },
            {
                key: 'host_hanukkah_blessing',
                icon: '🕎🌟',
                step: 'ברכת החג • 6 מתוך 7',
                title: 'ברכת חנוכה מאיר ושמח לכל המשפחה!',
                subtitle: 'שמחה, בריאות איתנה, נחת מהילדים ומהנכדים וניסים גלויים בכל יום ויום!',
                gapMs: 380
            },
            {
                key: 'host_goodbye_warm',
                icon: '🎉🍩🕎',
                step: 'סיום ופרידה • 7 מתוך 7',
                title: 'חנוכה שמח ומבורך – משפחת תורג׳מן!',
                subtitle: 'חבקו את אבא ואמא, תיהנו מהסופגניות וניפגש תמיד בשמחות ובאור גדול!',
                gapMs: 300,
                onStartExtra: () => {
                    if (audio) {
                        audio.burstConfetti(180);
                        audio.burstGoldSparks(100);
                    }
                },
                onEndExtra: () => {
                    if (audio) {
                        audio.playSfx('fanfare');
                        audio.burstConfetti(220);
                    }
                }
            }
        ];

        const queue = steps.map((st) => ({
            folder: 'host',
            key: st.key,
            maxDurationMs: 28000,
            visualFallbackMs: 4200,
            gapMs: st.gapMs,
            onStart: () => {
                showFinaleCard(st.icon, st.title, st.subtitle, st.step);
                if (typeof st.onStartExtra === 'function') st.onStartExtra();
            },
            onEnd: () => {
                if (typeof st.onEndExtra === 'function') st.onEndExtra();
            }
        }));

        showFinaleCard(steps[0].icon, steps[0].title, steps[0].subtitle, steps[0].step);

        if (audio && typeof audio.playVoiceQueue === 'function') {
            audio.playVoiceQueue(queue, {
                interrupt: true,
                onComplete: () => {
                    viewState.finaleCeremonyActive = false;
                    if (app) app.showToast('🕎 חנוכה שמח ומבורך למשפחת תורג׳מן! ❤️');
                }
            });
        }
    }

    function renderPodium() {
        cleanup();
        const container = document.getElementById('mainContainer');
        const data = getData();
        const clickers = getClickers();
        if (!container || !data) return;

        setHeaderBadge('🏆 טקס פודיום המנצחים הגדול');
        if (clickers) {
            clickers.setStudioMood('golden');
            clickers.syncStateToServer({ phase: 'podium', stageTheme: 'candle-theme-podium' });
        }

        const sorted = data.getSortedHousesSnapshot();
        const first = sorted[0];
        const second = sorted[1];
        const third = sorted[2];
        const rest = sorted.slice(3, 10);
        const extraCrowdCount = Math.max(0, sorted.length - 10);
        const branding = getBrandingSafe();
        const homeReturnLabel = branding.preset.layout === 'menorah' ? '🏠 חזרה לחנוכייה' : '🏠 חזרה למסך האירוע';

        container.innerHTML = `
            <div class="question-stage-card question-stage-golden w-full h-full max-w-6xl rounded-3xl p-4 sm:p-6 flex flex-col justify-between gap-3 overflow-hidden fade-slide-in">
                <div class="text-center shrink-0">
                    <div class="inline-block px-4 py-1 rounded-full bg-amber-400 text-slate-950 font-black text-xs sm:text-sm mb-1 shadow">
                        ${branding.preset.greetingBanner} • ${escapeHtml(branding.eventSubtitle)}
                    </div>
                    <h2 class="font-display font-black text-3xl sm:text-5xl text-transparent bg-clip-text bg-gradient-to-l ${branding.preset.accentClass} drop-shadow">
                        🏆 פודיום האלופים – ${escapeHtml(branding.eventTitle)}! 🏆
                    </h2>
                </div>

                <div class="flex items-end justify-center gap-3 sm:gap-6 pt-2 shrink-0">
                    ${second ? `
                        <div id="podiumStep2" class="podium-step-hidden flex flex-col items-center w-28 sm:w-44">
                            <div class="text-3xl sm:text-4xl mb-1">${second.icon}</div>
                            <div class="font-display font-black text-sm sm:text-lg text-slate-900 text-center leading-tight mb-1">${escapeHtml(second.name)}</div>
                            <div class="podium-pillar-2 w-full h-24 sm:h-32 rounded-t-2xl flex flex-col items-center justify-center p-2 text-slate-950">
                                <span class="text-2xl sm:text-3xl">🥈</span>
                                <span class="font-display font-black text-xl sm:text-2xl">${second.score} נק׳</span>
                            </div>
                        </div>
                    ` : ''}

                    ${first ? `
                        <div id="podiumStep1" class="podium-step-hidden flex flex-col items-center w-36 sm:w-56">
                            <div class="text-4xl sm:text-5xl animate-bounce">👑</div>
                            <div class="text-3xl sm:text-4xl">${first.icon}</div>
                            <div class="font-display font-black text-base sm:text-2xl text-amber-900 text-center leading-tight mb-1.5">${escapeHtml(first.name)}</div>
                            <div class="podium-pillar-1 gold-sheen w-full h-32 sm:h-44 rounded-t-3xl flex flex-col items-center justify-center p-2 text-slate-950">
                                <span class="text-3xl sm:text-4xl">🥇</span>
                                <span class="font-display font-black text-2xl sm:text-4xl">${first.score} נק׳</span>
                                <span class="text-xs font-black">אלופי הערב!</span>
                            </div>
                        </div>
                    ` : ''}

                    ${third ? `
                        <div id="podiumStep3" class="podium-step-hidden flex flex-col items-center w-28 sm:w-44">
                            <div class="text-3xl sm:text-4xl mb-1">${third.icon}</div>
                            <div class="font-display font-black text-sm sm:text-lg text-slate-900 text-center leading-tight mb-1">${escapeHtml(third.name)}</div>
                            <div class="podium-pillar-3 w-full h-20 sm:h-24 rounded-t-2xl flex flex-col items-center justify-center p-2 text-white">
                                <span class="text-2xl sm:text-3xl">🥉</span>
                                <span class="font-display font-black text-xl sm:text-2xl">${third.score} נק׳</span>
                            </div>
                        </div>
                    ` : ''}
                </div>

                <div id="podiumRestGrid" class="podium-step-hidden grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 shrink-0 max-h-32 overflow-y-auto pr-0.5">
                    ${rest.map((h, i) => `
                        <div class="rounded-xl bg-slate-900/95 border border-slate-700 px-2.5 py-2 text-center">
                            <div class="text-[11px] font-black text-slate-300">מקום ${i + 4}</div>
                            <div class="text-lg">${h.icon}</div>
                            <div class="font-bold text-xs text-white truncate">${escapeHtml(h.shortName)}</div>
                            <div class="font-display font-black text-sm text-amber-300">${h.score} נק׳</div>
                        </div>
                    `).join('')}
                    ${extraCrowdCount > 0 ? `
                        <div class="col-span-full text-center text-xs font-black text-sky-800 pt-0.5">
                            🏟️ ועוד ${extraCrowdCount} משתתפים אלופים שלקחו חלק בערב!
                        </div>
                    ` : ''}
                </div>

                <div class="flex flex-wrap items-center justify-center gap-2.5 shrink-0">
                    ${isPrivateHanukkahRoom() ? `
                        <button onclick="GameViews.startFinaleThanksCeremony()"
                                class="gold-sheen px-5 py-2 rounded-2xl bg-gradient-to-l from-rose-500 via-amber-400 to-yellow-300 hover:brightness-110 text-slate-950 font-display font-black text-sm shadow-xl transition active:scale-95">
                            ❤️ טקס תודה לאבא ואמא וסיום הערב!
                        </button>
                    ` : ''}
                    <button id="podiumSkipBtn" onclick="GameViews.revealAllPodiumNow()"
                            class="px-4 py-2 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-sm shadow transition">
                        ⚡ חשוף הכול מיד (Enter)
                    </button>
                    <button onclick="GameViews.runPodiumCeremony()"
                            class="px-4 py-2 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-amber-400/40 text-amber-200 font-black text-sm transition">
                        🎬 שדר טקס מחדש
                    </button>
                    <button onclick="AudioFX.burstConfetti(160); AudioFX.playSfx('fanfare');"
                            class="px-5 py-2 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm shadow transition">
                        🎉 עוד קונפטי!
                    </button>
                    <button onclick="GameApp.goHome()"
                            class="px-5 py-2 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white font-black text-sm transition">
                        ${homeReturnLabel}
                    </button>
                </div>
            </div>
        `;

        runPodiumCeremony();
    }

    // =========================================================================
    // 13. חשיפת window.GameViews
    // =========================================================================
    window.GameViews = {
        cleanup,
        renderLobby,
        updateLobbyUI,
        toggleLobbyQrMode,
        openStageSafe,
        cancelStageAutoAdvance,
        renderHome,
        renderQuizStage,
        renderBuzzerStage,
        renderWheelStage,
        renderNoaStage,
        renderStageSummary,
        renderPodium,

        applyQuizPhaseGlow,
        buildTop3StripHtml,
        updateTop3Bars,
        updateHouseLockMeter,
        showGiantWinnerOverlay,
        closeGiantWinnerOverlay,
        reopenGiantWinnerOverlay,

        openPhoneBuzzer,
        pickManualBuzzerHouse,
        startBuzzerChallengeTimer,
        resetBuzzerChallengeTimer,
        giveDaddyGrade,

        selectWheelGroup,
        drawWheel,
        spinWheel,
        startWheelTaskTimer,
        rerollWheelTask,
        awardWheelPoints,

        triggerNoaChoice,
        isNoaBonusGiven: () => Boolean(viewState.noaBonusGiven),
        isPodiumFullyRevealed: () => Boolean(viewState.podiumFullyRevealed),
        runPodiumCeremony,
        revealAllPodiumNow,

        showFinaleCard,
        startFinaleThanksCeremony,
        stopFinaleThanksCeremony
    };
})();