/* ============================================================================
   אור האירוע / המרוץ לאור (מהדורת אולפן פרימיום v5.0 – שלב 5: טייס אוטומטי, תאורה וקהל גדול)
   מנהל המשחק הראשי, 3 מצבי תאורה, גלולת 4 הכפתורים, DEMO ושלט-ספה: public/js/app.js
   חושף את האובייקט הגלובלי: window.GameApp

   כולל:
   1. סבב 3 מצבי תאורה (D): 'studio' (אולפן מואר – ברירת מחדל) -> 'daylight' (☀️ אולם מואר) -> 'obsidian' (🌑 כהה)
   2. לוח ניקוד תחתון חכם: מציג 2–20 קבוצות, ומעל 20 מציג אוטומטית את ה-Top 10 + מונה משתתפים!
   3. גלולת 4 הכפתורים הנעלמת (#floatingMiniPill): מופיעה בתזוזת עכבר ונעלמת אחרי 3 שנ׳
   4. אכיפת מצב הצצה מבוקר (DEMO – 3 שאלות בלבד) + חלונית שדרוג + קליטת פקודות שלט-הספה (/remote)
   5. בדיקת אולפן ב-30 שניות (runStudioQuickTest) ושמירה של 100% על כל קיצורי המקלדת והפודיום
   ============================================================================ */

(function () {
    'use strict';

    const STORAGE_AUTODJ_PREFS_KEY = 'hanukkah_autodj_prefs_v37';

    const CANDLE_THEME_CLASSES = [
        'candle-theme-1', 'candle-theme-2', 'candle-theme-3', 'candle-theme-4',
        'candle-theme-5', 'candle-theme-6', 'candle-theme-7', 'candle-theme-8',
        'candle-theme-podium'
    ];

    const THEME_CYCLE = ['studio', 'daylight', 'obsidian'];

    // =========================================================================
    // 1. מצב הניווט, ההקפאה הגלובלית, המגירה, גלולת 4 הכפתורים וכרזת הנר
    // =========================================================================
    const appState = {
        currentView: 'home',   // 'lobby' | 'home' | 'stage' | 'summary' | 'podium'
        activeStageId: null,
        activeItemIndex: 0,
        votedHouseIds: new Set(),
        toastTimer: null,
        broadcastStarted: false,
        globalFrozen: false,
        drawerOpen: false,
        autoDjBound: false,
        hybridAiBound: false,
        floatingPillTimer: null,
        bumperActive: false,
        bumperTimer: null,
        bumperOnFinish: null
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
    // 3. עולמות הצבע ל-8 הנרות, ערכת נושא, Clean TV Mode ומגירת שולחן הבמאי (B)
    // =========================================================================
    function applyCandleTheme(themeKey) {
        if (!document || !document.body) return;
        document.body.classList.remove(...CANDLE_THEME_CLASSES);
        if (!themeKey) return;

        const cls = themeKey === 'podium'
            ? 'candle-theme-podium'
            : `candle-theme-${Number(themeKey)}`;
        if (CANDLE_THEME_CLASSES.includes(cls)) {
            document.body.classList.add(cls);
        }
    }

    function hideStageBumper(invokeCallback = false) {
        if (appState.bumperTimer) {
            clearTimeout(appState.bumperTimer);
            appState.bumperTimer = null;
        }
        appState.bumperActive = false;

        const overlay = document.getElementById('stageBumperOverlay');
        if (overlay) {
            overlay.classList.add('hidden');
            overlay.classList.remove('flex');
        }

        const cb = appState.bumperOnFinish;
        appState.bumperOnFinish = null;
        if (invokeCallback && typeof cb === 'function') {
            cb();
        }
    }

    function showStageBumper(stage, onDone) {
        const data = getData();
        const audio = getAudio();
        const theme = data && typeof data.getStageTheme === 'function' ? data.getStageTheme(stage.id) : null;
        const overlay = document.getElementById('stageBumperOverlay');

        if (!overlay || !theme) {
            if (typeof onDone === 'function') onDone();
            return;
        }

        hideStageBumper(false);
        appState.bumperActive = true;
        appState.bumperOnFinish = onDone;

        const iconEl = document.getElementById('stageBumperIcon');
        const tagEl = document.getElementById('stageBumperTag');
        const titleEl = document.getElementById('stageBumperTitle');
        const subEl = document.getElementById('stageBumperSub');

        if (iconEl) iconEl.textContent = theme.icon || stage.icon || '🕯️';
        if (tagEl) tagEl.textContent = theme.badge || `נר ${stage.id}`;
        if (titleEl) titleEl.textContent = theme.title || stage.title;
        if (subEl) subEl.textContent = theme.subtitle || '';

        overlay.classList.remove('hidden');
        overlay.classList.add('flex');

        if (audio) {
            audio.playSfx('candle');
            audio.burstGoldSparks(75);
            if ([1, 2, 5].includes(Number(stage.id))) {
                audio.playHost('host_candle_lit', { interrupt: true });
            }
        }

        // הקפאת טיימר כרזת הנר בזמן עצירת תוכנית גלובלית (P)
        const finishBumperWhenReady = () => {
            if (!appState.bumperActive) return;
            if (appState.globalFrozen) {
                appState.bumperTimer = setTimeout(finishBumperWhenReady, 300);
                return;
            }
            hideStageBumper(true);
        };

        appState.bumperTimer = setTimeout(finishBumperWhenReady, 2100);
    }

    function syncPhoneDisplays() {
        const data = getData();
        if (!data) return;
        const s = data.getSettings();
        const phone = s.phoneNumber || '077-532-9536';
        const ext = s.phoneExt || '7';

        document.querySelectorAll('.js-phone-display').forEach((el) => {
            el.textContent = phone;
        });
        document.querySelectorAll('.js-ext-display').forEach((el) => {
            el.textContent = ext;
        });
    }

    function syncEventBrandingUI() {
        const data = getData();
        if (!data || typeof data.getEventBranding !== 'function') return;

        const b = data.getEventBranding();
        const preset = b.preset || {};
        const isMenorah = preset.layout === 'menorah';
        const icon = preset.icon || '🕎';

        // כותרת הלשונית בדפדפן
        document.title = `${b.eventTitle} ${icon} ${b.eventSubtitle}`;

        // סנכרון אלמנטים ממותגים בסרגל העליון, מסך הפתיחה והפוטר (ככל שקיימים ב-DOM)
        const hdrIcon = document.getElementById('headerBrandIcon');
        const hdrLogo = document.getElementById('headerBrandLogo');
        const hdrTitle = document.getElementById('headerBrandTitle');
        const hdrSub = document.getElementById('headerBrandSubtitle');

        if (hdrLogo && hdrIcon) {
            if (b.customLogoDataUrl) {
                hdrLogo.src = b.customLogoDataUrl;
                hdrLogo.classList.remove('hidden');
                hdrIcon.classList.add('hidden');
            } else {
                hdrLogo.classList.add('hidden');
                hdrIcon.textContent = icon;
                hdrIcon.classList.remove('hidden');
            }
        } else if (hdrIcon) {
            hdrIcon.textContent = icon;
        }
        if (hdrTitle) hdrTitle.textContent = b.eventTitle;
        if (hdrSub) hdrSub.textContent = b.eventSubtitle;

        const gateIcon = document.getElementById('gateBrandIcon');
        const gateBadge = document.getElementById('gateBrandBadge');
        const gateTitle = document.getElementById('gateBrandTitle');
        const gateHomeBtn = document.getElementById('gateGoHomeBtn');
        if (gateIcon) gateIcon.textContent = `${icon}🎬`;
        if (gateBadge) gateBadge.textContent = `שידור חי מהאולפן v5.0 • ${b.eventSubtitle}`;
        if (gateTitle) gateTitle.textContent = `${b.eventTitle} – מהדורת האולפן!`;
        if (gateHomeBtn) gateHomeBtn.textContent = isMenorah ? '🕎 ישר לחנוכייה!' : `${icon} ישר למסך האירוע!`;

        const footerHomeBtn = document.getElementById('footerHomeBtn');
        if (footerHomeBtn) {
            footerHomeBtn.textContent = isMenorah ? '🕎 חנוכייה' : `${icon} מסך האירוע`;
        }
    }

    function getScoreboardGridClass(count) {
        if (count <= 4) return 'grid grid-cols-2 sm:grid-cols-4 gap-1.5';
        if (count <= 6) return 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5';
        if (count <= 8) return 'grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5';
        if (count <= 10) return 'grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-1.5';
        if (count <= 14) return 'grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-7 gap-1';
        return 'grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-1';
    }

    function applyThemeUI(themeName) {
        const resolved = THEME_CYCLE.includes(themeName) ? themeName : 'studio';
        if (document && document.body) {
            document.body.classList.remove('theme-obsidian', 'theme-studio', 'theme-daylight');
            document.body.classList.add(`theme-${resolved}`);
        }
        const labels = {
            studio: '🎭 תאורה: אולפן מואר (D)',
            daylight: '☀️ תאורה: אולם מואר (D)',
            obsidian: '🌑 תאורה: כהה עמוק (D)'
        };
        const btn = document.getElementById('themeToggleBtn');
        if (btn) {
            btn.textContent = labels[resolved] || labels.studio;
        }
        syncFloatingPillUI();
    }

    function toggleTheme(forceTheme) {
        const data = getData();
        const audio = getAudio();
        const current = (data && data.getSettings().theme) || 'studio';
        const curIdx = THEME_CYCLE.indexOf(current);
        const next = forceTheme && THEME_CYCLE.includes(forceTheme)
            ? forceTheme
            : THEME_CYCLE[(curIdx + 1) % THEME_CYCLE.length];

        if (data) data.saveSettings({ theme: next });
        applyThemeUI(next);

        if (audio) audio.playSfx('click');
        const toastByTheme = {
            studio: '🎭 תאורת אולפן מואר וחי (ברירת מחדל)',
            daylight: '☀️ מצב "אולם מואר" (שמנת וזהב – ניראות חדה באור יום!)',
            obsidian: '🌑 מצב כהה עמוק (למקרן בחדר חשוך)'
        };
        showToast(toastByTheme[next] || toastByTheme.studio);
        return next;
    }

    // =========================================================================
    // 3C. גלולת 4 הכפתורים הנעלמת (#floatingMiniPill – טייס אוטומטי ללא הפרעות)
    // =========================================================================
    function syncFloatingPillUI() {
        const pauseBtn = document.getElementById('pillPauseBtn');
        const muteBtn = document.getElementById('pillMuteBtn');
        const themeBtn = document.getElementById('pillThemeBtn');
        const data = getData();
        const audio = getAudio();

        if (pauseBtn) {
            pauseBtn.textContent = appState.globalFrozen ? '▶️ המשך' : '⏸️ עצור';
        }
        if (muteBtn) {
            const muted = Boolean(audio && typeof audio.isMasterMuted === 'function' && audio.isMasterMuted());
            muteBtn.textContent = muted ? '🔇 מושתק' : '🔊 שמע';
        }
        if (themeBtn) {
            const curTheme = (data && data.getSettings().theme) || 'studio';
            themeBtn.textContent = curTheme === 'daylight' ? '☀️ מואר' : curTheme === 'obsidian' ? '🌑 כהה' : '🎭 אולפן';
        }
    }

    function showFloatingMiniPillTemporarily() {
        const pill = document.getElementById('floatingMiniPill');
        if (!pill) return;
        if (!appState.broadcastStarted || isBlockingModalOpen()) {
            pill.classList.remove('pill-visible');
            return;
        }
        syncFloatingPillUI();
        pill.classList.add('pill-visible');
        if (appState.floatingPillTimer) clearTimeout(appState.floatingPillTimer);
        appState.floatingPillTimer = setTimeout(() => {
            pill.classList.remove('pill-visible');
        }, 3000);
    }

    function initFloatingMiniPill() {
        let lastMoveAt = 0;
        const onPointerActivity = () => {
            const now = Date.now();
            if (now - lastMoveAt < 250) return;
            lastMoveAt = now;
            showFloatingMiniPillTemporarily();
        };
        window.addEventListener('mousemove', onPointerActivity, { passive: true });
        window.addEventListener('touchstart', onPointerActivity, { passive: true });
    }

    // =========================================================================
    // 3D. אכיפת מצב הצצה מבוקר (DEMO – 3 שאלות), שלט-ספה ובדיקת אולפן ב-30 שנ׳
    // =========================================================================
    function showDemoUpgradeModal() {
        const clickers = getClickers();
        const views = getViews();
        if (views && typeof views.closeGiantWinnerOverlay === 'function') {
            views.closeGiantWinnerOverlay(false);
        }
        if (clickers && typeof clickers.stopRound === 'function') {
            clickers.stopRound('idle');
        }

        const modal = document.getElementById('demoUpgradeModal');
        if (modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
            return;
        }

        // גיבוי אלגנטי ב-customModal עד להשלמת שלב 6 ב-index.html
        const custom = document.getElementById('customModal');
        const iconEl = document.getElementById('modalIcon');
        const titleEl = document.getElementById('modalTitle');
        const textEl = document.getElementById('modalText');
        const btnsEl = document.getElementById('modalButtons');
        if (!custom) {
            showToast('🔒 סיימתם את 3 שאלות ההצצה! עברו ל-/portal לפתיחת האירוע המלא.');
            return;
        }
        if (iconEl) iconEl.textContent = '🎉🔒';
        if (titleEl) titleEl.textContent = 'אהבתם את ההצצה החיה?';
        if (textEl) {
            textEl.textContent = 'במצב הצצה פתוחות 3 שאלות טעימה בשלב 1. פתחו את האירוע המלא שלכם בפורטל ותיהנו מכל 8 השלבים, אשף ה-AI ב-60 שנ׳, טלפונים כשרים וקהל עד 200 משתתפים!';
        }
        if (btnsEl) {
            btnsEl.innerHTML = `
                <button onclick="GameApp.closeDemoUpgradeModal()"
                        class="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-sm transition">
                    חזרה למסך הראשי
                </button>
                <a href="/portal"
                   class="px-6 py-2.5 rounded-xl bg-gradient-to-l from-amber-400 to-yellow-300 text-slate-950 font-black text-sm shadow-lg transition">
                    🚀 פתח אירוע מלא עכשיו!
                </a>
            `;
        }
        custom.classList.remove('hidden');
        custom.classList.add('flex');
    }

    function closeDemoUpgradeModal() {
        const modal = document.getElementById('demoUpgradeModal');
        if (modal) {
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }
        closeModal();
        const data = getData();
        if (data && typeof data.resetPreviewCounter === 'function') {
            data.resetPreviewCounter();
        }
        goHome();
    }

    function handleRemoteCommand(command) {
        const cmd = String(command || '').trim();
        const audio = getAudio();
        const clickers = getClickers();
        if (!cmd) return;

        if (cmd === 'toggle_freeze') {
            toggleGlobalFreeze('שלט-ספה 🛋️');
            return;
        }
        if (cmd === 'toggle_mute') {
            if (audio) audio.toggleMasterMute();
            syncFloatingPillUI();
            return;
        }
        if (cmd === 'cycle_theme') {
            toggleTheme();
            return;
        }
        if (cmd === 'prev') {
            prevItem();
            showToast('🛋️ שלט-ספה: חזרה אחורה');
            return;
        }
        if (cmd === 'skip_read' && clickers) {
            clickers.skipReadDelay();
            return;
        }
        if (cmd === 'reveal' && clickers) {
            clickers.closeAndReveal();
            return;
        }
        if (cmd === 'next') {
            if (appState.globalFrozen) setGlobalFreeze(false);
            handleSmartAdvanceKey();
            showToast('🛋️ שלט-ספה: צעד קדימה ⏭️');
        }
    }

    function runStudioQuickTest() {
        const audio = getAudio();
        const clickers = getClickers();
        if (audio) {
            audio.unlockAudio();
            audio.playSfx('bonus');
            audio.burstGoldSparks(65);
        }
        const wsOk = Boolean(clickers && typeof clickers.isConnected === 'function' && clickers.isConnected());
        showToast(
            wsOk
                ? '🎬 בדיקת אולפן עברה בהצלחה! ✅ רמקול פעיל, גרפיקה חדה ושרת הענן מחובר!'
                : '🎬 רמקול וגרפיקה פעילים ✅ (השרת בענן מתחבר כעת...)',
            4200
        );
    }

    function syncDrawerTogglesUI() {
        const data = getData();
        const s = data ? data.getSettings() : {};
        const cleanOn = s.cleanTvMode !== false;
        const roastsOn = s.aiRoastsEnabled !== false;

        if (document && document.body) {
            document.body.classList.toggle('clean-tv-mode', cleanOn);
        }

        const cleanBtn = document.getElementById('cleanTvToggleBtn');
        if (cleanBtn) {
            cleanBtn.textContent = cleanOn ? '📺 מסך נקי: פעיל' : '📺 מסך נקי: כבוי';
            cleanBtn.className = cleanOn
                ? 'flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-400/55 text-emerald-200 text-xs font-black transition'
                : 'flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-600 text-slate-300 text-xs font-black transition';
        }

        const roastBtn = document.getElementById('roastQuickToggleBtn');
        const roastLbl = document.getElementById('roastQuickToggleLabel');
        if (roastBtn) {
            roastBtn.className = roastsOn
                ? 'flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-fuchsia-500/20 hover:bg-fuchsia-500/35 border border-fuchsia-400/60 text-fuchsia-200 text-xs font-black transition'
                : 'flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-600 text-slate-400 text-xs font-black opacity-75 transition';
        }
        if (roastLbl) {
            roastLbl.textContent = roastsOn ? 'עקיצות: פעיל' : 'עקיצות: כבוי';
        }
    }

    function toggleDirectorDrawer(forceOpen) {
        const drawer = document.getElementById('directorDrawer');
        const backdrop = document.getElementById('directorDrawerBackdrop');
        if (!drawer) return;

        const next = typeof forceOpen === 'boolean' ? forceOpen : !appState.drawerOpen;
        appState.drawerOpen = next;

        drawer.classList.toggle('drawer-open', next);
        if (backdrop) {
            backdrop.classList.toggle('hidden', !next);
        }
        if (next) {
            syncDrawerTogglesUI();
            syncAutoDjUI();
            syncHybridAiUI();
        }
    }

    function toggleCleanTvMode(forceState) {
        const data = getData();
        const audio = getAudio();
        const cur = data ? data.getSettings().cleanTvMode !== false : true;
        const next = typeof forceState === 'boolean' ? forceState : !cur;

        if (data) data.saveSettings({ cleanTvMode: next });
        syncDrawerTogglesUI();
        if (audio) audio.playSfx('click');
        showToast(next ? '📺 מצב שידור נקי הופעל (אפס עומס על המסך)' : '🎛️ מוצגים כפתורי שליטה נוספים על הבמה');
        return next;
    }

    function toggleAiRoastsQuick() {
        const data = getData();
        const audio = getAudio();
        const cur = data ? data.getSettings().aiRoastsEnabled !== false : true;
        const next = !cur;

        if (data) data.saveSettings({ aiRoastsEnabled: next });
        syncDrawerTogglesUI();
        if (audio) audio.playSfx('click');
        showToast(next ? '😈 עקיצות AI הומוריסטיות הופעלו!' : '🔇 עקיצות AI הושתקו');
        return next;
    }

    function syncHybridAiUI(stateOverride) {
        const audio = getAudio();
        const st = stateOverride || (audio && typeof audio.getHybridAiState === 'function' ? audio.getHybridAiState() : null);
        if (!st) return;

        const btn = document.getElementById('hybridAiQuickToggleBtn');
        const lbl = document.getElementById('hybridAiQuickToggleLabel');
        const pill = document.getElementById('hybridAiQuickStatusPill');

        if (btn) {
            btn.className = st.enabled
                ? 'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/60 text-sky-200 text-xs font-black transition'
                : 'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-600 text-slate-400 text-xs font-black opacity-75 transition';
        }
        if (lbl) {
            lbl.textContent = st.enabled ? 'שדרן AI היברידי: פעיל' : 'שדרן AI היברידי: מושהה';
        }
        if (pill) {
            if (!st.enabled) {
                pill.textContent = 'מושהה';
            } else if (st.status === 'ready') {
                pill.textContent = `מוכן (${st.cachedCount})`;
            } else if (st.status === 'precaching') {
                pill.textContent = 'מכין שמות...';
            } else {
                pill.textContent = 'היברידי';
            }
        }
    }

    function bindHybridAiControls() {
        if (appState.hybridAiBound) {
            syncHybridAiUI();
            return;
        }
        appState.hybridAiBound = true;

        const audio = getAudio();
        if (audio && typeof audio.onHybridAiChange === 'function') {
            audio.onHybridAiChange((st) => syncHybridAiUI(st));
        }
        syncHybridAiUI();
    }

    function toggleHybridAiQuick() {
        const audio = getAudio();
        if (!audio || typeof audio.toggleHybridAiHost !== 'function') return false;
        const next = audio.toggleHybridAiHost();
        syncHybridAiUI();
        return next;
    }

    function triggerManualAiCommentary() {
        const data = getData();
        const clickers = getClickers();
        if (!clickers || typeof clickers.triggerLiveAiCommentary !== 'function') {
            showToast('ℹ️ שדרן ה-AI החי עדיין נטען...');
            return;
        }

        toggleDirectorDrawer(false);
        const sorted = data && typeof data.getSortedHousesSnapshot === 'function'
            ? data.getSortedHousesSnapshot()
            : [];
        const leader = sorted[0] || null;
        const runnerUp = sorted[1] || null;
        const gap = leader && runnerUp
            ? Math.max(0, Number(leader.score || 0) - Number(runnerUp.score || 0))
            : 0;
        const eventType = gap > 0 && gap <= 25 ? 'close_race' : 'fast_king';

        showToast('🤖🎙️ שדרן ה-AI מנסח פרשנות חיה על הצמרת...');
        clickers.triggerLiveAiCommentary({
            eventType,
            winnerName: leader ? (leader.shortName || leader.name) : '',
            leaderName: leader ? (leader.shortName || leader.name) : '',
            prevLeaderName: runnerUp ? (runnerUp.shortName || runnerUp.name) : '',
            gap
        }, { force: true, interrupt: true });
    }

    function triggerManualRoast() {
        const data = getData();
        const audio = getAudio();
        const clickers = getClickers();
        if (!data) return;

        toggleDirectorDrawer(false);
        const roast = data.pickRandomRoastHouse();
        if (!roast) return;

        data.markHouseRoasted(roast.houseId);
        const roomCode = (clickers && typeof clickers.getRoomCode === 'function') ? clickers.getRoomCode() : '2026';

        if (audio && typeof audio.playHybridHouseVoice === 'function') {
            audio.playHybridHouseVoice(roomCode, roast.houseId, 'roast', {
                interrupt: true,
                visualFallbackMs: 4400,
                onStart: () => {
                    if (clickers) clickers.showAiRoastBanner(roast);
                },
                onEnd: () => {
                    if (clickers) clickers.hideAiRoastBanner();
                }
            });
        } else if (audio && typeof audio.playHouseVoice === 'function') {
            audio.playHouseVoice(roast.houseId, 'roast', {
                interrupt: true,
                visualFallbackMs: 4400,
                onStart: () => {
                    if (clickers) clickers.showAiRoastBanner(roast);
                },
                onEnd: () => {
                    if (clickers) clickers.hideAiRoastBanner();
                }
            });
        } else if (clickers) {
            clickers.showAiRoastBanner(roast, 4400);
        }
    }

    function startFinaleCeremony() {
        toggleDirectorDrawer(false);
        const views = getViews();
        const audio = getAudio();
        const clickers = getClickers();

        if (appState.globalFrozen) {
            setGlobalFreeze(false);
        }
        if (clickers && typeof clickers.getPhase === 'function' && clickers.getPhase() !== 'idle') {
            clickers.stopRound('podium');
        }
        if (audio && typeof audio.unlockAudio === 'function') {
            audio.unlockAudio();
        }
        if (views && typeof views.startFinaleThanksCeremony === 'function') {
            views.startFinaleThanksCeremony();
        }
    }

    function playSingleThanksClip(clipKey, icon, title, subtitle) {
        toggleDirectorDrawer(false);
        const views = getViews();
        const audio = getAudio();

        if (appState.globalFrozen) {
            setGlobalFreeze(false);
        }
        if (views && typeof views.showFinaleCard === 'function') {
            views.showFinaleCard(
                icon || '❤️🕎',
                title || 'תודה למשפחת תורג׳מן!',
                subtitle || '',
                'הוקרה מהלב • משפחת תורג׳מן'
            );
        }
        if (audio) {
            if (typeof audio.unlockAudio === 'function') audio.unlockAudio();
            if (typeof audio.burstGoldSparks === 'function') audio.burstGoldSparks(65);
            if (clipKey && typeof audio.playHost === 'function') {
                audio.playHost(clipKey, {
                    interrupt: true,
                    maxDurationMs: 28000,
                    onEnd: () => {
                        if (
                            clipKey === 'host_thanks_mom_special' ||
                            clipKey === 'host_thanks_dad_special' ||
                            clipKey === 'host_thanks_parents_main'
                        ) {
                            audio.playSoundboard('applause');
                            audio.burstGoldSparks(55);
                        }
                    }
                });
            }
        }
    }

    // =========================================================================
    // 3B. חיווט פקדי Auto-DJ ותזמון המוזיקה במגירת הבמאי (v3.7)
    // =========================================================================
    function syncAutoDjUI(stateOverride) {
        const audio = getAudio();
        const st = stateOverride || (audio && typeof audio.getAutoDjState === 'function' ? audio.getAutoDjState() : null);
        if (!st) return;

        const nowLbl = document.getElementById('bgmNowPlayingLabel');
        if (nowLbl) {
            const labelText = st.bgmPlaying
                ? (st.currentBgmLabel || '🎵 מתנגן')
                : (st.currentBgmLabel && st.currentBgmLabel !== 'מושהה' ? `⏸️ ${st.currentBgmLabel}` : 'מושהה');
            nowLbl.textContent = labelText;
        }

        const autoDjEl = document.getElementById('toggleAutoDj');
        if (autoDjEl) autoDjEl.checked = Boolean(st.autoDjEnabled);

        const candleEl = document.getElementById('toggleCandleBgm');
        if (candleEl) candleEl.checked = Boolean(st.candleBgmEnabled);

        const midEl = document.getElementById('toggleMidgameTrance');
        if (midEl) midEl.checked = Boolean(st.midgameTranceAfterCandle4);

        const duckEl = document.getElementById('toggleAutoDucking');
        if (duckEl) duckEl.checked = Boolean(st.autoDuckingEnabled);

        const pct = Math.max(5, Math.min(100, Math.round((Number(st.bgmVolume ?? 0.35)) * 100)));
        const volSlider = document.getElementById('bgmVolumeSlider');
        const volPct = document.getElementById('bgmVolumePercent');
        if (volSlider && Number(volSlider.value) !== pct) volSlider.value = String(pct);
        if (volPct) volPct.textContent = `${pct}%`;

        // סנכרון שקט גם עם סליידר העוצמה בחלונית ההגדרות (אם פתוחה)
        const settingsVolSlider = document.getElementById('settingBgmVolume');
        const settingsVolVal = document.getElementById('settingBgmVolumeVal');
        if (settingsVolSlider && Number(settingsVolSlider.value) !== pct) settingsVolSlider.value = String(pct);
        if (settingsVolVal) settingsVolVal.textContent = `${pct}%`;

        // הדגשת הכפתור הפעיל מבין כפתורי השליפה המהירה במגירת הבמאי
        document.querySelectorAll('#autoDjDrawerSection [data-bgm-track]').forEach((btn) => {
            const key = btn.getAttribute('data-bgm-track');
            const isActive = Boolean(st.bgmPlaying && st.currentBgmKey && key === st.currentBgmKey);
            btn.classList.toggle('ring-2', isActive);
            btn.classList.toggle('ring-amber-300', isActive);
            btn.classList.toggle('brightness-125', isActive);
        });
    }

    function bindAutoDjControls() {
        if (appState.autoDjBound) {
            syncAutoDjUI();
            return;
        }
        appState.autoDjBound = true;

        const audio = getAudio();
        if (!audio) return;

        // טעינת גיבוי מ-localStorage במידת הצורך
        try {
            const savedRaw = window.localStorage.getItem(STORAGE_AUTODJ_PREFS_KEY);
            if (savedRaw) {
                const parsed = JSON.parse(savedRaw);
                if (typeof parsed.autoDjEnabled === 'boolean' && typeof audio.setAutoDjEnabled === 'function') {
                    audio.setAutoDjEnabled(parsed.autoDjEnabled);
                }
                if (typeof parsed.candleBgmEnabled === 'boolean' && typeof audio.setCandleBgmEnabled === 'function') {
                    audio.setCandleBgmEnabled(parsed.candleBgmEnabled);
                }
                if (typeof parsed.midgameTranceAfterCandle4 === 'boolean' && typeof audio.setMidgameTranceEnabled === 'function') {
                    audio.setMidgameTranceEnabled(parsed.midgameTranceAfterCandle4);
                }
                if (typeof parsed.autoDuckingEnabled === 'boolean' && typeof audio.setAutoDuckingEnabled === 'function') {
                    audio.setAutoDuckingEnabled(parsed.autoDuckingEnabled);
                }
            }
        } catch (err) {}

        const autoDjEl = document.getElementById('toggleAutoDj');
        if (autoDjEl) {
            autoDjEl.addEventListener('change', () => {
                const enabled = Boolean(autoDjEl.checked);
                if (typeof audio.setAutoDjEnabled === 'function') audio.setAutoDjEnabled(enabled);
                audio.playSfx('click');
                showToast(enabled ? '🤖 Auto-DJ אוטומטי הופעל!' : '🎛️ Auto-DJ הועבר לשליטה ידנית');
            });
        }

        const candleEl = document.getElementById('toggleCandleBgm');
        if (candleEl) {
            candleEl.addEventListener('change', () => {
                const enabled = Boolean(candleEl.checked);
                if (typeof audio.setCandleBgmEnabled === 'function') audio.setCandleBgmEnabled(enabled);
                audio.playSfx('click');
                showToast(enabled ? '🕯️ פסקול ייחודי לכל נר הופעל!' : '🎧 נרות 1–8 ינגנו מוזיקת רקע אחידה');
            });
        }

        const midEl = document.getElementById('toggleMidgameTrance');
        if (midEl) {
            midEl.addEventListener('change', () => {
                const enabled = Boolean(midEl.checked);
                if (typeof audio.setMidgameTranceEnabled === 'function') audio.setMidgameTranceEnabled(enabled);
                audio.playSfx('click');
                showToast(enabled ? '🔥 הפסקת טראנס אוטומטית בסיום נר 4 פעילה!' : 'ℹ️ הפסקת טראנס אוטומטית בנר 4 כובתה');
            });
        }

        const duckEl = document.getElementById('toggleAutoDucking');
        if (duckEl) {
            duckEl.addEventListener('change', () => {
                const enabled = Boolean(duckEl.checked);
                if (typeof audio.setAutoDuckingEnabled === 'function') audio.setAutoDuckingEnabled(enabled);
                audio.playSfx('click');
                showToast(enabled ? '🎙️ הנמכה אוטומטית לקריין (Auto-Ducking) פעילה!' : '🔊 Auto-Ducking כובה');
            });
        }

        const volSlider = document.getElementById('bgmVolumeSlider');
        if (volSlider) {
            volSlider.addEventListener('input', () => {
                const pct = Math.max(5, Math.min(100, Number(volSlider.value) || 35));
                const volPct = document.getElementById('bgmVolumePercent');
                if (volPct) volPct.textContent = `${pct}%`;
                if (typeof audio.setBgmMasterVolume === 'function') {
                    audio.setBgmMasterVolume(pct / 100);
                } else if (typeof audio.setBgmVolume === 'function') {
                    audio.setBgmVolume(pct / 100);
                }
            });
        }

        document.querySelectorAll('#autoDjDrawerSection [data-bgm-track]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const trackKey = btn.getAttribute('data-bgm-track');
                if (!trackKey) return;
                if (typeof audio.unlockAudio === 'function') audio.unlockAudio();
                if (typeof audio.playBgmByTrackKey === 'function') {
                    audio.playBgmByTrackKey(trackKey, 1400);
                }
            });
        });

        const fadeOutBtn = document.getElementById('bgmFadeOutBtn');
        if (fadeOutBtn) {
            fadeOutBtn.addEventListener('click', () => {
                if (typeof audio.fadeOutBgm === 'function') {
                    audio.fadeOutBgm(1800);
                    showToast('🔇 מבצע דעיכה רכה ועוצר את מוזיקת הרקע...');
                }
            });
        }

        if (typeof audio.onAutoDjChange === 'function') {
            audio.onAutoDjChange((st) => syncAutoDjUI(st));
        }

        syncAutoDjUI();
    }

    // =========================================================================
    // 4. כפתור חירום גלובלי: "⏸️ עצור תוכנית / המשך" (P)
    // =========================================================================
    function updateGlobalFreezeUI() {
        const frozen = appState.globalFrozen;
        if (document && document.body) {
            document.body.classList.toggle('show-frozen', frozen);
        }

        const banner = document.getElementById('globalFreezeBanner');
        if (banner) {
            banner.classList.toggle('hidden', !frozen);
            banner.classList.toggle('flex', frozen);
        }

        const btn = document.getElementById('globalFreezeBtn');
        const icon = document.getElementById('globalFreezeIcon');
        const label = document.getElementById('globalFreezeLabel');

        if (btn) {
            btn.className = frozen
                ? 'flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 border border-emerald-200 text-slate-950 text-xs font-black shadow-lg animate-pulse transition shrink-0'
                : 'flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/70 text-amber-200 text-xs font-black transition shrink-0';
        }
        if (icon) icon.textContent = frozen ? '▶️' : '⏸️';
        if (label) label.textContent = frozen ? 'המשך תוכנית' : 'עצור תוכנית';
        syncFloatingPillUI();
    }

    function setGlobalFreeze(frozen, reason = '') {
        const next = Boolean(frozen);
        if (next === appState.globalFrozen) {
            updateGlobalFreezeUI();
            return appState.globalFrozen;
        }

        const audio = getAudio();
        const clickers = getClickers();

        if (next) {
            if (audio) {
                audio.playSfx('freeze');
                audio.freezeAudio();
            }
            appState.globalFrozen = true;
            if (clickers && typeof clickers.setGlobalFreeze === 'function') {
                clickers.setGlobalFreeze(true, reason);
            }
            updateGlobalFreezeUI();
            showToast('⏸️ התוכנית נעצרה זמנית – לחצו P או "▶️ המשך תוכנית" כשמוכנים');
        } else {
            appState.globalFrozen = false;
            if (clickers && typeof clickers.setGlobalFreeze === 'function') {
                clickers.setGlobalFreeze(false);
            }
            if (audio) {
                audio.unfreezeAudio();
                audio.playSfx('unfreeze');
            }
            updateGlobalFreezeUI();
            showToast('▶️ התוכנית ממשיכה מאותה שנייה!');
        }

        return appState.globalFrozen;
    }

    function toggleGlobalFreeze(reason = '') {
        return setGlobalFreeze(!appState.globalFrozen, reason);
    }

    // =========================================================================
    // 5. הזנקת שידור חי (מתוקן v3.5: host_welcome.mp3 מתנגן במלואו ללא קטיעה!)
    // =========================================================================
    function startStudioBroadcast(enterFullscreen = true, targetView = 'lobby') {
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
        const branding = getData() && typeof getData().getEventBranding === 'function'
            ? getData().getEventBranding()
            : { eventTitle: 'אור האירוע' };

        if (targetView === 'lobby') {
            openLobby({ keepHostVoice: true });
            showToast('🏠 לובי החיבורים פתוח – רואים בזמן אמת מי מחובר!');
        } else {
            goHome({ keepHostVoice: true });
            showToast(`🎬 השידור החי של "${branding.eventTitle}" יצא לדרך!`);
        }

        if (audio) {
            const djState = typeof audio.getAutoDjState === 'function' ? audio.getAutoDjState() : null;
            if (!djState || !djState.autoDjEnabled) {
                audio.startBgm();
            }
            audio.burstGoldSparks(80);
            audio.playHost('host_welcome', { interrupt: true, maxDurationMs: 20000 });
        }
    }

    // =========================================================================
    // 6. ניווט בין הלובי החי, החנוכייה, הנרות, מצעד המהפכים והפודיום
    // =========================================================================
    function openLobby(opts = {}) {
        const clickers = getClickers();
        const views = getViews();
        const audio = getAudio();

        hideStageBumper(false);
        applyCandleTheme(null);
        if (audio && !opts.keepHostVoice) audio.stopHostVoice(false);
        if (clickers) clickers.stopRound('idle');

        appState.currentView = 'lobby';
        appState.activeStageId = null;
        appState.activeItemIndex = 0;
        clearVotedMarks();

        if (views && typeof views.renderLobby === 'function') {
            views.renderLobby();
        }
        syncPhoneDisplays();
    }

    function goHome(opts = {}) {
        const clickers = getClickers();
        const views = getViews();
        const audio = getAudio();

        hideStageBumper(false);
        applyCandleTheme(null);
        if (audio && !opts.keepHostVoice) audio.stopHostVoice(false);
        if (clickers) clickers.stopRound('idle');

        appState.currentView = 'home';
        appState.activeStageId = null;
        appState.activeItemIndex = 0;
        clearVotedMarks();

        if (views) views.renderHome();
        syncPhoneDisplays();
    }

    function renderStageContentNow(stage, itemIndex, options = {}) {
        const views = getViews();
        if (!views || !stage) return;

        if (stage.type === 'quiz' || stage.type === 'certificates') {
            views.renderQuizStage(stage, itemIndex, options);
        } else if (stage.type === 'buzzer') {
            views.renderBuzzerStage(stage, itemIndex);
        } else if (stage.type === 'wheel') {
            views.renderWheelStage(stage, true);
        } else if (stage.type === 'noa') {
            views.renderNoaStage(stage);
        } else {
            goHome();
        }
        syncPhoneDisplays();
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

        // v5.0: אכיפת מצב הצצה מבוקר (DEMO / טיוטה – 3 שאלות בשלב 1 בלבד)
        if (typeof data.isStageAllowedInPreview === 'function' && !data.isStageAllowedInPreview(stage.id)) {
            showDemoUpgradeModal();
            return;
        }
        if (
            typeof data.isPreviewOnly === 'function' &&
            data.isPreviewOnly() &&
            Number(itemIndex) >= Number(data.MAX_PREVIEW_QUESTIONS || 3)
        ) {
            showDemoUpgradeModal();
            return;
        }

        hideStageBumper(false);
        applyCandleTheme(stage.id);
        if (audio) audio.stopHostVoice(false);
        if (clickers) clickers.stopRound('idle');

        appState.currentView = 'stage';
        appState.activeStageId = Number(stage.id);
        appState.activeItemIndex = Math.max(0, Number(itemIndex) || 0);
        clearVotedMarks();

        if (appState.activeItemIndex === 0 && typeof data.snapshotStageStart === 'function') {
            data.snapshotStageStart(stage.id);
        }

        const settings = data.getSettings();
        const shouldShowBumper = appState.activeItemIndex === 0 && !options.skipBumper && settings.stageBumperEnabled !== false;
        if (shouldShowBumper) {
            showStageBumper(stage, () => {
                renderStageContentNow(stage, appState.activeItemIndex, options);
            });
        } else {
            renderStageContentNow(stage, appState.activeItemIndex, options);
        }
    }

    function prevItem() {
        if (appState.currentView !== 'stage' || !appState.activeStageId) return;
        if (appState.activeItemIndex > 0) {
            openStage(appState.activeStageId, appState.activeItemIndex - 1, { skipBumper: true });
        }
    }

    function nextItem() {
        const data = getData();
        const views = getViews();
        const clickers = getClickers();
        if (!data || !views || appState.currentView !== 'stage' || !appState.activeStageId) return;

        const stage = data.getStage(appState.activeStageId);
        if (!stage) {
            goHome();
            return;
        }

        const items = Array.isArray(stage.items) ? stage.items : [];
        const previewLimitHit = Boolean(
            typeof data.isPreviewOnly === 'function' &&
            data.isPreviewOnly() &&
            (
                (typeof data.getPreviewStatus === 'function' && data.getPreviewStatus().reachedLimit) ||
                appState.activeItemIndex + 1 >= Number(data.MAX_PREVIEW_QUESTIONS || 3)
            )
        );
        if (previewLimitHit) {
            showDemoUpgradeModal();
            return;
        }

        if (appState.activeItemIndex + 1 < items.length) {
            openStage(stage.id, appState.activeItemIndex + 1, { skipBumper: true });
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
        const views = getViews();
        const audio = getAudio();
        const clickers = getClickers();

        hideStageBumper(false);
        applyCandleTheme('podium');
        if (audio) audio.stopHostVoice(false);
        if (clickers) clickers.stopRound('podium');

        appState.currentView = 'podium';
        appState.activeStageId = null;
        clearVotedMarks();

        if (views) views.renderPodium();
    }

    function triggerNoaAction() {
        const data = getData();
        const views = getViews();
        if (!data) return;

        if (appState.currentView === 'home') {
            const stages = data.getStages();
            const isPreview = typeof data.isPreviewOnly === 'function' && data.isPreviewOnly();
            const nextUnlit = stages.find((s) =>
                !data.isCandleLit(s.id) &&
                (typeof data.isStageAllowedInPreview !== 'function' || data.isStageAllowedInPreview(s.id))
            );
            if (nextUnlit) {
                openStage(nextUnlit.id, 0);
            } else if (isPreview) {
                openStage(1, 0);
            } else {
                openPodium();
            }
            return;
        }

        if (appState.currentView === 'stage' && appState.activeStageId === 7) {
            if (views && typeof views.spinWheel === 'function') {
                views.spinWheel();
            }
            return;
        }

        if (appState.currentView === 'stage' && appState.activeStageId === 8) {
            if (views && typeof views.isNoaBonusGiven === 'function' && views.isNoaBonusGiven()) {
                openPodium();
            } else if (views && typeof views.triggerNoaChoice === 'function') {
                const st8 = data.getStage(8);
                const firstChoiceId = (st8 && Array.isArray(st8.choices) && st8.choices[0] && st8.choices[0].id) || 'sufganiya';
                views.triggerNoaChoice(firstChoiceId);
            }
        }
    }

    function refreshCurrentView(skipGoldenAlert = false) {
        syncPhoneDisplays();
        syncEventBrandingUI();
        syncDrawerTogglesUI();
        renderScoreboard();
        if (appState.currentView === 'lobby') {
            openLobby();
        } else if (appState.currentView === 'home') {
            goHome();
        } else if (appState.currentView === 'stage' && appState.activeStageId) {
            openStage(appState.activeStageId, appState.activeItemIndex, {
                skipGoldenAlert: Boolean(skipGoldenAlert),
                skipBumper: true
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
    // 7. לוח הניקוד התחתון החכם (2–20 קבוצות, ומעל 20 מציג אוטומטית Top 10!)
    // =========================================================================
    function renderScoreboard(scoreDeltas = {}) {
        const grid = document.getElementById('scoreboardGrid');
        const data = getData();
        if (!grid || !data) return;

        const sb = typeof data.getScoreboardHouses === 'function'
            ? data.getScoreboardHouses(10)
            : { isTopSlice: false, totalCount: data.getHouses().length, list: data.getHouses() };

        const houses = sb.list || [];
        const modeBadge = document.getElementById('scoreboardModeBadge');
        if (modeBadge) {
            if (sb.isTopSlice) {
                modeBadge.textContent = `🏟️ Top 10 מתוך ${sb.totalCount} משתתפים`;
                modeBadge.classList.remove('hidden');
            } else if (typeof data.isIndividualsMode === 'function' && data.isIndividualsMode()) {
                modeBadge.textContent = `🏟️ מצב יחידים (${sb.totalCount} מחוברים)`;
                modeBadge.classList.remove('hidden');
            } else {
                modeBadge.classList.add('hidden');
            }
        }

        if (houses.length === 0) {
            grid.className = 'w-full';
            grid.innerHTML = `
                <div class="rounded-xl bg-slate-900/75 border border-sky-400/35 px-4 py-2 text-center text-xs font-bold text-sky-200">
                    🏟️ מצב קהל גדול / יחידים פתוח (עד 250 משתתפים) — כל שחקן שמצטרף ב-/play או ב-/register יופיע כאן אוטומטית!
                </div>
            `;
            return;
        }

        const isCompact = houses.length > 10;
        grid.className = getScoreboardGridClass(houses.length);
        const maxScore = houses.reduce((max, h) => Math.max(max, Number(h.score) || 0), 0);
        const medals = ['🥇', '🥈', '🥉'];

        grid.innerHTML = houses.map((h, idx) => {
            const score = Number(h.score) || 0;
            const isLeading = maxScore > 0 && score === maxScore;
            const hasVoted = appState.votedHouseIds.has(h.id);
            const delta = Number(scoreDeltas[h.id] || 0);
            const rankPrefix = sb.isTopSlice ? `<span class="text-[10px] font-black text-amber-300 shrink-0">${medals[idx] || `#${idx + 1}`}</span>` : '';

            return `
                <div id="houseCard_${h.id}"
                     onclick="GameApp.adjustScore(${h.id}, 5)"
                     class="house-card ${isLeading ? 'house-card-leading' : ''} ${hasVoted ? 'house-card-voted' : ''} rounded-xl ${isCompact ? 'px-1.5 py-1' : 'px-2 py-1.5'} cursor-pointer flex items-center justify-between gap-1 select-none"
                     title="${escapeHtml(h.name)} • לחץ להוספת +5 נק׳">
                    ${delta > 0 ? `<span class="score-float-pop">+${delta} נק׳</span>` : ''}

                    <div class="flex items-center gap-1 min-w-0">
                        ${rankPrefix}
                        <span class="${isCompact ? 'text-sm sm:text-base' : 'text-base sm:text-lg'} shrink-0">${h.icon}</span>
                        <div class="min-w-0 leading-tight">
                            <div class="${isCompact ? 'text-[10px] sm:text-[11px]' : 'text-[11px] sm:text-xs'} font-black text-white truncate">
                                ${escapeHtml(h.shortName)}
                            </div>
                            <div class="flex items-center gap-1">
                                <span class="font-display font-black ${isCompact ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-sm'} ${isLeading ? 'text-yellow-300' : 'text-amber-300'}">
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

        const views = getViews();
        if (views && typeof views.updateTop3Bars === 'function') {
            views.updateTop3Bars(false);
        }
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
        if (card) card.classList.add('house-card-voted');
    }

    function clearVotedMarks() {
        appState.votedHouseIds.clear();
        document.querySelectorAll('.house-card-voted').forEach((el) => {
            el.classList.remove('house-card-voted');
        });
    }

    // =========================================================================
    // 8. חלוניות אישור, עזרת קיצורי מקלדת (?) ומסך מלא
    // =========================================================================
    function toggleShortcutsModal(forceOpen) {
        const modal = document.getElementById('shortcutsModal');
        if (!modal) return;
        const currentlyOpen = !modal.classList.contains('hidden');
        const next = typeof forceOpen === 'boolean' ? forceOpen : !currentlyOpen;
        modal.classList.toggle('hidden', !next);
        modal.classList.toggle('flex', next);
    }

    function openResetModal() {
        const modal = document.getElementById('customModal');
        const iconEl = document.getElementById('modalIcon');
        const titleEl = document.getElementById('modalTitle');
        const textEl = document.getElementById('modalText');
        const btnsEl = document.getElementById('modalButtons');

        if (!modal) return;

        const data = getData();
        const housesCount = data ? data.getHouses().length : 10;
        const unitPlural = (data && typeof data.getEventBranding === 'function')
            ? data.getEventBranding().stageUnitPlural
            : 'נרות';

        if (iconEl) iconEl.textContent = '🔄';
        if (titleEl) titleEl.textContent = 'איפוס ניקוד והתקדמות המשחק';
        if (textEl) {
            textEl.textContent = `האם לאפס את הניקוד של כל ${housesCount} הקבוצות ואת ה${unitPlural} שהושלמו כדי להתחיל משחק חדש? (השאלות, המיתוג, מספר הטלפון, קוד ה-PIN ומיפוי הטלפונים יישמרו).`;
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

        if (appState.globalFrozen) setGlobalFreeze(false);
        closeModal();
        renderScoreboard();
        if (clickers) clickers.syncStateToServer({ phase: 'idle', stageTheme: '' });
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
    // 9. מנוע קיצורי המקלדת המלא למנחה (P, M, B, Enter/←, →, Space, R, L, V, D, F, Shift+1/2/3, ?, Esc)
    // =========================================================================
    function isBlockingModalOpen() {
        const ids = [
            'studioStartGate',
            'customModal',
            'demoUpgradeModal',
            'clickerModal',
            'settingsModal',
            'shortcutsModal',
            'finaleCeremonyOverlay'
        ];
        return ids.some((id) => {
            const el = document.getElementById(id);
            return el && !el.classList.contains('hidden');
        });
    }

    function isGiantOverlayOpen() {
        const el = document.getElementById('giantWinnerOverlay');
        return Boolean(el && !el.classList.contains('hidden'));
    }

    function handleSmartAdvanceKey() {
        if (appState.bumperActive) {
            hideStageBumper(true);
            return;
        }

        const clickers = getClickers();
        const views = getViews();

        if (isGiantOverlayOpen()) {
            nextFromOverlay();
            return;
        }

        if (appState.currentView === 'lobby') {
            goHome();
            return;
        }

        if (appState.currentView === 'podium') {
            if (views && !views.isPodiumFullyRevealed()) {
                views.revealAllPodiumNow();
            }
            return;
        }

        if (appState.currentView === 'stage' && clickers) {
            const phase = clickers.getPhase();
            if (phase === 'golden_alert' || phase === 'reading') {
                clickers.skipReadDelay();
                return;
            }
            if (phase === 'answering') {
                clickers.closeAndReveal();
                return;
            }
            if (phase === 'revealed' || appState.activeStageId === 3) {
                nextItem();
            }
        }
    }

    function bindGlobalShortcuts() {
        document.addEventListener('keydown', (e) => {
            const target = e.target;
            const tag = (target && target.tagName) || '';
            const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target && target.isContentEditable);

            if (e.code === 'Escape') {
                const views = getViews();
                const clickers = getClickers();
                const editor = window.QuestionEditor;
                const finaleOverlay = document.getElementById('finaleCeremonyOverlay');

                if (appState.bumperActive) hideStageBumper(true);
                if (finaleOverlay && !finaleOverlay.classList.contains('hidden')) {
                    if (views && typeof views.stopFinaleThanksCeremony === 'function') {
                        views.stopFinaleThanksCeremony(true);
                    }
                }
                toggleDirectorDrawer(false);
                toggleShortcutsModal(false);
                if (views) views.closeGiantWinnerOverlay(true);
                const demoMod = document.getElementById('demoUpgradeModal');
                if (demoMod && !demoMod.classList.contains('hidden')) {
                    closeDemoUpgradeModal();
                }
                closeModal();
                if (clickers) clickers.closeModal();
                if (editor) editor.closeModal();
                return;
            }

            if (isTyping) return;

            if (e.key === '?' || e.code === 'KeyH') {
                if (!document.getElementById('studioStartGate')?.classList.contains('hidden')) return;
                e.preventDefault();
                toggleShortcutsModal();
                return;
            }

            if (isBlockingModalOpen()) return;

            const audio = getAudio();
            const clickers = getClickers();

            // B – פתיחה / סגירה של מגירת שולחן הבמאי (v3.5)
            if (e.code === 'KeyB') {
                e.preventDefault();
                toggleDirectorDrawer();
                return;
            }

            // P או Pause – עצור / המשך תוכנית גלובלית
            if (e.code === 'KeyP' || e.code === 'Pause') {
                e.preventDefault();
                toggleGlobalFreeze();
                return;
            }

            // M – השתק / הפעל את כל השמע במכה אחת
            if (e.code === 'KeyM') {
                e.preventDefault();
                if (audio) audio.toggleMasterMute();
                syncFloatingPillUI();
                return;
            }

            // Shift + 1 / 2 / 3 – סאונד-בורד חי (👏 / 🥁 / 🎺)
            if (e.shiftKey && audio) {
                if (e.code === 'Digit1') {
                    e.preventDefault();
                    audio.playSoundboard('applause');
                    return;
                }
                if (e.code === 'Digit2') {
                    e.preventDefault();
                    audio.playSoundboard('drumroll');
                    return;
                }
                if (e.code === 'Digit3') {
                    e.preventDefault();
                    audio.playSoundboard('fanfare');
                    return;
                }
            }

            // L – מעבר מהיר ללובי חיבורים וחזרה לחנוכייה
            if (e.code === 'KeyL') {
                e.preventDefault();
                toggleDirectorDrawer(false);
                if (appState.currentView === 'lobby') goHome();
                else openLobby();
                return;
            }

            // V – פתיחה/סגירה של חלונית וידאו חו"ל
            if (e.code === 'KeyV') {
                e.preventDefault();
                if (clickers) clickers.toggleVideoPip();
                return;
            }

            // D – החלפת מצב כהה עמוק / אולפן כחול
            if (e.code === 'KeyD') {
                e.preventDefault();
                toggleTheme();
                return;
            }

            // F – כניסה / יציאה ממסך מלא
            if (e.code === 'KeyF') {
                e.preventDefault();
                toggleFullscreen();
                return;
            }

            // R – הרץ שאלה מחדש נקי
            if (e.code === 'KeyR' && appState.currentView === 'stage' && clickers) {
                e.preventDefault();
                if (appState.globalFrozen) {
                    showToast('⏸️ התוכנית נעצרה – לחץ P להמשך');
                    return;
                }
                clickers.rerunQuestion();
                return;
            }

            // Enter או חץ שמאלה – צעד קדימה חכם
            if (e.code === 'Enter' || e.code === 'ArrowLeft') {
                e.preventDefault();
                if (appState.globalFrozen) {
                    showToast('⏸️ התוכנית נעצרה – לחץ P להמשך');
                    return;
                }
                handleSmartAdvanceKey();
                return;
            }

            // חץ ימינה – חזרה לשאלה הקודמת
            if (e.code === 'ArrowRight' && appState.currentView === 'stage') {
                e.preventDefault();
                if (appState.globalFrozen) {
                    showToast('⏸️ התוכנית נעצרה – לחץ P להמשך');
                    return;
                }
                prevItem();
                return;
            }

            // Space – השמש של נועה / סיבוב גלגל / בחירת נועה
            if (e.code === 'Space') {
                if (!isGiantOverlayOpen() && (appState.currentView === 'home' || appState.activeStageId === 7 || appState.activeStageId === 8)) {
                    e.preventDefault();
                    if (appState.globalFrozen) {
                        showToast('⏸️ התוכנית נעצרה – לחץ P להמשך');
                        return;
                    }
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
        const data = getData();
        const audio = getAudio();
        const clickers = getClickers();

        const savedTheme = data ? data.getSettings().theme : 'studio';
        applyThemeUI(savedTheme);
        syncDrawerTogglesUI();
        syncPhoneDisplays();
        syncEventBrandingUI();
        updateGlobalFreezeUI();

        if (audio && typeof audio.init === 'function') audio.init();
        if (clickers && typeof clickers.init === 'function') clickers.init();

        bindAutoDjControls();
        bindHybridAiControls();
        bindGlobalShortcuts();
        initFloatingMiniPill();
        renderScoreboard();
        goHome();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootstrap);
    } else {
        bootstrap();
    }

    // =========================================================================
    // 10. חשיפת window.GameApp
    // =========================================================================
    window.GameApp = {
        startStudioBroadcast,
        openLobby,
        goHome,
        openStage,
        prevItem,
        nextItem,
        nextFromOverlay,
        openPodium,
        triggerNoaAction,
        refreshCurrentView,

        applyCandleTheme,
        syncPhoneDisplays,
        syncEventBrandingUI,
        toggleTheme,
        syncFloatingPillUI,
        showDemoUpgradeModal,
        closeDemoUpgradeModal,
        handleRemoteCommand,
        runStudioQuickTest,
        toggleDirectorDrawer,
        toggleCleanTvMode,
        toggleAiRoastsQuick,
        toggleHybridAiQuick,
        syncDrawerTogglesUI,
        syncAutoDjUI,
        syncHybridAiUI,
        bindAutoDjControls,
        bindHybridAiControls,
        triggerManualRoast,
        triggerManualAiCommentary,
        startFinaleCeremony,
        playSingleThanksClip,
        setGlobalFreeze,
        toggleGlobalFreeze,
        isFrozen: () => appState.globalFrozen,

        renderScoreboard,
        adjustScore,
        markHouseVoted,
        clearVotedMarks,

        toggleShortcutsModal,
        openResetModal,
        closeModal,
        confirmResetGame,
        toggleFullscreen,
        showToast
    };
})();