/* ============================================================================
   המרוץ לאור - משפחת תורג'מן (מהדורת אולפן פרימיום v2 – שלב ה׳)
   מנהל המשחק הראשי: public/js/app.js
   חושף את האובייקט הגלובלי: window.GameApp

   כולל:
   1. פתיחת שידור חי ומסך מלא בלחיצה אחת (startStudioBroadcast + host_welcome)
   2. ניווט חלק בין החנוכייה, הנרות, מצעד המהפכים והפודיום המדורג
   3. צילום דירוג אוטומטי בתחילת כל נר עבור מצעד המהפכים
   4. לוח 10 הבתים התחתון עם קפיצות ניקוד צפות וסנכרון מלא לאחים בחו״ל (/play)
   5. קיצורי מקלדת חכמים: Space (נועה/גלגל), P (השהה/המשך שעון), Esc (סגירה)
   ============================================================================ */

(function () {
    'use strict';

    // =========================================================================
    // 1. מצב הניווט והתצוגה הפעילה
    // =========================================================================
    const appState = {
        currentView: 'home',   // 'home' | 'stage' | 'summary' | 'podium'
        activeStageId: null,
        activeItemIndex: 0,
        votedHouseIds: new Set(),
        toastTimer: null,
        broadcastStarted: false
    };

    // =========================================================================
    // 2. כלי עזר פנימיים והודעות טוסט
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

    function getViews() {
        return window.GameViews || null;
    }

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function showToast(message, durationMs = 3000) {
        const el = document.getElementById('appToast');
        if (!el) return;
        el.textContent = message;
        el.classList.remove('hidden');

        if (appState.toastTimer) {
            clearTimeout(appState.toastTimer);
        }
        appState.toastTimer = setTimeout(() => {
            el.classList.add('hidden');
            appState.toastTimer = null;
        }, durationMs);
    }

    // =========================================================================
    // 3. הזנקת שידור חי (פותח שמע, מוזיקת רקע, מנחה פתיחה ומסך מלא בלחיצה!)
    // =========================================================================
    function startStudioBroadcast(enterFullscreen = true) {
        appState.broadcastStarted = true;

        const gate = document.getElementById('studioStartGate');
        if (gate) {
            gate.classList.add('hidden');
            gate.classList.remove('flex');
        }

        if (enterFullscreen) {
            try {
                if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
                    document.documentElement.requestFullscreen().catch(() => {});
                }
            } catch (err) {}
        }

        const audio = getAudio();
        if (audio) {
            audio.unlockAudio();
            audio.startBgm();
            audio.burstGoldSparks(80);
            audio.playHost('host_welcome', { interrupt: true });
        }

        showToast('🎬 השידור החי של "המרוץ לאור" יצא לדרך!');
    }

    // =========================================================================
    // 4. ניווט בין מסך החנוכייה, הנרות, מצעד המהפכים ופודיום המנצחים
    // =========================================================================
    function goHome() {
        const clickers = getClickers();
        const views = getViews();
        const audio = getAudio();

        if (audio) audio.stopHostVoice(false);
        if (clickers) clickers.stopRound('idle');

        appState.currentView = 'home';
        appState.activeStageId = null;
        appState.activeItemIndex = 0;
        clearVotedMarks();

        if (views) views.renderHome();
    }

    function openStage(stageId, itemIndex = 0, options = {}) {
        const data = getData();
        const views = getViews();
        const audio = getAudio();
        const clickers = getClickers();

        if (!data || !views) return;
        const stage = data.getStage(stageId);
        if (!stage) {
            goHome();
            return;
        }

        if (clickers) clickers.stopRound();

        const isNewStageEntry = appState.activeStageId !== Number(stage.id);
        appState.currentView = 'stage';
        appState.activeStageId = Number(stage.id);
        appState.activeItemIndex = Math.max(0, Number(itemIndex) || 0);
        clearVotedMarks();

        // שמירת צילום דירוג וניקוד בתחילת נר חדש עבור מצעד המהפכים
        if (isNewStageEntry) {
            data.snapshotStageStart(stage.id);
            if (audio) {
                audio.playSfx('candle');
                if ([1, 2, 5, 6].includes(stage.id)) {
                    audio.playHost('host_candle_lit', { interrupt: true });
                }
            }
        }

        if (stage.type === 'quiz' || stage.type === 'certificates') {
            views.renderQuizStage(stage, appState.activeItemIndex, options);
        } else if (stage.type === 'buzzer') {
            views.renderBuzzerStage(stage, appState.activeItemIndex);
        } else if (stage.type === 'wheel') {
            views.renderWheelStage(stage, true);
        } else if (stage.type === 'noa') {
            views.renderNoaStage(stage);
        } else {
            goHome();
        }
    }

    function prevItem() {
        if (appState.currentView !== 'stage' || !appState.activeStageId) return;
        if (appState.activeItemIndex > 0) {
            openStage(appState.activeStageId, appState.activeItemIndex - 1);
        }
    }

    function nextItem() {
        const data = getData();
        const views = getViews();
        const clickers = getClickers();
        if (!data || !views) return;

        if (appState.currentView !== 'stage' || !appState.activeStageId) {
            goHome();
            return;
        }

        const stage = data.getStage(appState.activeStageId);
        if (!stage) {
            goHome();
            return;
        }

        const items = Array.isArray(stage.items) ? stage.items : [];
        if (appState.activeItemIndex + 1 < items.length) {
            openStage(stage.id, appState.activeItemIndex + 1);
        } else {
            if (clickers) clickers.stopRound('idle');
            appState.currentView = 'summary';
            clearVotedMarks();
            views.renderStageSummary(stage);
        }
    }

    function nextFromOverlay() {
        const views = getViews();
        if (views && typeof views.closeGiantWinnerOverlay === 'function') {
            views.closeGiantWinnerOverlay(false);
        }
        nextItem();
    }

    function openPodium() {
        const clickers = getClickers();
        const views = getViews();
        const audio = getAudio();

        if (audio) audio.stopHostVoice(false);
        if (clickers) clickers.stopRound('podium');

        appState.currentView = 'podium';
        appState.activeStageId = null;
        clearVotedMarks();

        if (views) views.renderPodium();
    }

    /**
     * פעולת "השמש של נועה" (לחיצה על השמש בחנוכייה או מקש רווח Space)
     */
    function triggerNoaAction() {
        const data = getData();
        const views = getViews();
        if (!data || !views) return;

        if (appState.currentView === 'stage' && appState.activeStageId === 7) {
            views.spinWheel();
            return;
        }

        if (appState.currentView === 'stage' && appState.activeStageId === 8) {
            views.triggerNoaChoice('sufganiya');
            return;
        }

        const nextUnlit = data.getStages().find((s) => !data.isCandleLit(s.id));
        if (nextUnlit) {
            openStage(nextUnlit.id, 0);
        } else {
            openPodium();
        }
    }

    function refreshCurrentView(skipGoldenAlert = false) {
        if (appState.currentView === 'home') {
            goHome();
        } else if (appState.currentView === 'stage' && appState.activeStageId) {
            openStage(appState.activeStageId, appState.activeItemIndex, {
                skipGoldenAlert: Boolean(skipGoldenAlert)
            });
        } else if (appState.currentView === 'summary' && appState.activeStageId) {
            const data = getData();
            const views = getViews();
            const stage = data ? data.getStage(appState.activeStageId) : null;
            if (stage && views) views.renderStageSummary(stage);
        } else if (appState.currentView === 'podium') {
            openPodium();
        }
    }

    // =========================================================================
    // 5. לוח הניקוד המשפחתי החי (10 בתים) + קפיצות ניקוד צפות + סנכרון חו״ל
    // =========================================================================
    function renderScoreboard(scoreDeltas = {}) {
        const grid = document.getElementById('scoreboardGrid');
        const data = getData();
        if (!grid || !data) return;

        const houses = data.getHouses();
        const maxScore = houses.reduce((max, h) => Math.max(max, Number(h.score) || 0), 0);

        grid.innerHTML = houses.map((h) => {
            const score = Number(h.score) || 0;
            const isLeading = maxScore > 0 && score === maxScore;
            const hasVoted = appState.votedHouseIds.has(h.id);
            const delta = Number(scoreDeltas[h.id] || 0);

            return `
                <div id="houseCard_${h.id}"
                     onclick="GameApp.adjustScore(${h.id}, 5)"
                     class="house-card ${isLeading ? 'house-card-leading' : ''} ${hasVoted ? 'house-card-voted' : ''} rounded-xl px-2 py-1.5 cursor-pointer flex items-center justify-between gap-1 select-none"
                     title="${escapeHtml(h.name)} • לחץ להוספת +5 נק׳">
                    ${delta > 0 ? `<span class="score-float-pop">+${delta} נק׳</span>` : ''}

                    <div class="flex items-center gap-1.5 min-w-0">
                        <span class="text-base sm:text-lg shrink-0">${h.icon}</span>
                        <div class="min-w-0 leading-tight">
                            <div class="text-[11px] sm:text-xs font-black text-white truncate">
                                ${escapeHtml(h.shortName)}
                            </div>
                            <div class="flex items-center gap-1">
                                <span class="font-display font-black text-xs sm:text-sm ${isLeading ? 'text-yellow-300' : 'text-amber-300'}">
                                    ${score}
                                </span>
                                ${h.streak >= 2 ? `<span class="text-[10px] font-black text-orange-400" title="רצף תשובות נכונות">🔥${h.streak}</span>` : ''}
                            </div>
                        </div>
                    </div>

                    <button onclick="event.stopPropagation(); GameApp.adjustScore(${h.id}, -5)"
                            class="w-5 h-5 rounded-md bg-slate-950/75 hover:bg-rose-600 text-slate-400 hover:text-white text-xs font-black flex items-center justify-center shrink-0 transition"
                            title="הורד 5 נק׳">
                        −
                    </button>
                </div>
            `;
        }).join('');
    }

    function adjustScore(houseId, delta) {
        const data = getData();
        const audio = getAudio();
        const clickers = getClickers();
        if (!data) return;

        data.updateHouseScore(houseId, delta);
        if (audio) audio.playSfx('click');
        if (clickers) clickers.syncStateToServer();

        const deltas = {};
        if (delta > 0) deltas[houseId] = delta;
        renderScoreboard(deltas);
    }

    function markHouseVoted(houseId) {
        const id = Number(houseId);
        appState.votedHouseIds.add(id);
        const card = document.getElementById(`houseCard_${id}`);
        if (card) {
            card.classList.add('house-card-voted');
        }
    }

    function clearVotedMarks() {
        appState.votedHouseIds.clear();
        document.querySelectorAll('.house-card-voted').forEach((el) => {
            el.classList.remove('house-card-voted');
        });
    }

    // =========================================================================
    // 6. חלונית איפוס משחק מעוצבת (#customModal) ומסך מלא
    // =========================================================================
    function openResetModal() {
        const modal = document.getElementById('customModal');
        const iconEl = document.getElementById('modalIcon');
        const titleEl = document.getElementById('modalTitle');
        const textEl = document.getElementById('modalText');
        const btnsEl = document.getElementById('modalButtons');

        if (!modal) return;

        if (iconEl) iconEl.textContent = '🔄';
        if (titleEl) titleEl.textContent = 'איפוס ניקוד ונרות המשחק';
        if (textEl) {
            textEl.textContent = 'האם לאפס את הניקוד של כל 10 הבתים ואת הנרות שהודלקו כדי להתחיל משחק חדש? (השאלות, קוד ה-PIN ומיפוי הטלפונים יישמרו).';
        }
        if (btnsEl) {
            btnsEl.innerHTML = `
                <button onclick="GameApp.closeModal()"
                        class="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-sm transition">
                    ביטול
                </button>
                <button onclick="GameApp.confirmResetGame()"
                        class="px-6 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-sm shadow-lg transition">
                    כן, אפס משחק!
                </button>
            `;
        }

        modal.classList.remove('hidden');
        modal.classList.add('flex');
    }

    function closeModal() {
        const modal = document.getElementById('customModal');
        if (modal) {
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }
    }

    function confirmResetGame() {
        const data = getData();
        const audio = getAudio();
        const clickers = getClickers();
        if (data) data.resetScoresAndProgress();

        closeModal();
        renderScoreboard();
        if (clickers) clickers.syncStateToServer({ phase: 'idle' });
        goHome();

        if (audio) audio.playSfx('click');
        showToast('🔄 המשחק אופס ומוכן להזנקה מחדש!');
    }

    function toggleFullscreen() {
        try {
            if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen().catch(() => {});
            } else if (document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
            }
        } catch (err) {}
    }

    // =========================================================================
    // 7. קיצורי מקלדת חכמים (Space, P להשהיה, Escape) ואתחול המערכת
    // =========================================================================
    function isAnyModalOpen() {
        const ids = ['studioStartGate', 'customModal', 'clickerModal', 'settingsModal', 'giantWinnerOverlay'];
        return ids.some((id) => {
            const el = document.getElementById(id);
            return el && !el.classList.contains('hidden');
        });
    }

    function bindGlobalShortcuts() {
        document.addEventListener('keydown', (e) => {
            const tag = (e.target && e.target.tagName) || '';
            const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

            if (e.code === 'Escape') {
                const views = getViews();
                const clickers = getClickers();
                const editor = window.QuestionEditor;

                if (views) views.closeGiantWinnerOverlay(true);
                closeModal();
                if (clickers) clickers.closeModal();
                if (editor) editor.closeModal();
                return;
            }

            if (isTyping || isAnyModalOpen()) return;

            // מקש P – השהיה / המשך שעון מהיר לבמאי
            if (e.code === 'KeyP' && appState.currentView === 'stage') {
                const clickers = getClickers();
                if (clickers) {
                    e.preventDefault();
                    clickers.togglePause();
                }
                return;
            }

            // מקש Space – השמש של נועה / סיבוב הגלגל / בחירת נועה
            if (e.code === 'Space') {
                if (appState.currentView === 'home' || appState.activeStageId === 7 || appState.activeStageId === 8) {
                    e.preventDefault();
                    triggerNoaAction();
                }
            }
        });

        window.addEventListener('resize', () => {
            if (appState.currentView === 'stage' && appState.activeStageId === 7) {
                const views = getViews();
                if (views && typeof views.drawWheel === 'function') {
                    views.drawWheel();
                }
            }
        });
    }

    function bootstrap() {
        const audio = getAudio();
        const clickers = getClickers();

        if (audio && typeof audio.init === 'function') audio.init();
        if (clickers && typeof clickers.init === 'function') clickers.init();

        bindGlobalShortcuts();
        renderScoreboard();
        goHome();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootstrap);
    } else {
        bootstrap();
    }

    // =========================================================================
    // 8. חשיפת window.GameApp
    // =========================================================================
    window.GameApp = {
        startStudioBroadcast,
        goHome,
        openStage,
        prevItem,
        nextItem,
        nextFromOverlay,
        openPodium,
        triggerNoaAction,
        refreshCurrentView,

        renderScoreboard,
        adjustScore,
        markHouseVoted,
        clearVotedMarks,

        openResetModal,
        closeModal,
        confirmResetGame,
        toggleFullscreen,
        showToast
    };
})();