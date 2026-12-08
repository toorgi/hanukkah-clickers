/* ============================================================================
   אור האירוע / המרוץ לאור - מהדורת אולפן פרימיום (v5.0 – שלב 7: טייס אוטומטי וקהל גדול)
   קובץ עורך ההגדרות, המיתוג, הקבוצות (2–250), אשף ה-AI והשאלות: public/js/editor.js
   חושף את האובייקט הגלובלי: window.QuestionEditor

   כולל:
   1. לשונית "🎉 אירוע, תאורה ומשתתפים": בחירת 5 ערכות אירועים, 3 מצבי תאורה,
      מעבר בין מצב קבוצות (2–20) למצב יחידים/קהל גדול (עד 250 משתתפים!) ולוגו אישי
   2. לשונית "🧙‍♂️ אשף AI (60 שנ׳)": יצירת משחק שלם דרך POST /api/ai/generate-game
   3. לשונית "✈️ טייס אוטומטי, טלפון וסאונד": 3 פרופילי טייס אוטומטי למשפחה,
      מעבר שלבים אוטומטי, מיקסר BGM/מנחה, שדרן AI היברידי, PIN וגיבוי Meet
   4. לשונית "📝 עריכת שאלות (שלבים 1–7)": עריכה חיה עם שמירה אוטומטית
   ============================================================================ */

(function () {
    'use strict';

    const editorState = {
        activeTab: 'timings', // 'event' | 'ai_wizard' | 'timings' | 'questions'
        activeCandleId: 1,
        draftLogoDataUrl: '',
        dirtyEventOrHouses: false,
        wizardLoading: false,
        wizardResult: null,
        wizardMeta: null,
        statusTimer: null
    };

    // =========================================================================
    // 1. כלי עזר פנימיים וחיבור בטוח למודולים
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

    function showToast(msg) {
        const app = getApp();
        if (app && typeof app.showToast === 'function') {
            app.showToast(msg);
        }
    }

    function setEditorStatus(msg, isWarn = false) {
        const el = document.getElementById('editorStatusMsg');
        if (!el) return;
        el.textContent = msg;
        el.className = isWarn ? 'text-amber-300' : 'text-emerald-300';

        if (editorState.statusTimer) clearTimeout(editorState.statusTimer);
        editorState.statusTimer = setTimeout(() => {
            if (el) {
                el.textContent = 'כל שינוי נשמר אוטומטית בדפדפן בזמן ההקלדה';
                el.className = 'text-emerald-300';
            }
        }, 2800);
    }

    // =========================================================================
    // 2. פתיחה, סגירה ומעבר בין 3 הלשוניות (אירוע / תזמונים / שאלות)
    // =========================================================================
    function openModal(initialTab = 'timings') {
        const modal = document.getElementById('settingsModal');
        if (!modal) return;

        const clickers = getClickers();
        if (clickers && typeof clickers.pauseForModal === 'function') {
            clickers.pauseForModal();
        }

        editorState.dirtyEventOrHouses = false;
        loadEventTab();
        loadAiWizardTab();
        loadTimingsTab();
        renderCandleTabs();
        renderQuestionsList();

        const validTab = ['event', 'ai_wizard', 'timings', 'questions'].includes(initialTab) ? initialTab : 'timings';
        switchTab(validTab);

        modal.classList.remove('hidden');
        modal.classList.add('flex');
    }

    function closeModal() {
        const modal = document.getElementById('settingsModal');
        if (!modal || modal.classList.contains('hidden')) return;

        modal.classList.add('hidden');
        modal.classList.remove('flex');

        if (editorState.dirtyEventOrHouses) {
            editorState.dirtyEventOrHouses = false;
            const clickers = getClickers();
            const app = getApp();
            if (clickers && typeof clickers.syncStateToServer === 'function') {
                clickers.syncStateToServer();
            }
            if (app && typeof app.refreshCurrentView === 'function') {
                app.refreshCurrentView(true);
            }
        }

        const clickers = getClickers();
        if (clickers && typeof clickers.resumeAfterModal === 'function') {
            clickers.resumeAfterModal();
        }
    }

    function switchTab(tabName) {
        editorState.activeTab = tabName;

        const tabs = {
            event: {
                panel: document.getElementById('settingsTabEvent'),
                btn: document.getElementById('settingsTabBtnEvent')
            },
            ai_wizard: {
                panel: document.getElementById('settingsTabAiWizard'),
                btn: document.getElementById('settingsTabBtnAiWizard')
            },
            timings: {
                panel: document.getElementById('settingsTabTimings'),
                btn: document.getElementById('settingsTabBtnTimings')
            },
            questions: {
                panel: document.getElementById('settingsTabQuestions'),
                btn: document.getElementById('settingsTabBtnQuestions')
            }
        };

        const activeBtnCls = 'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-black transition bg-amber-400 text-slate-950 shadow';
        const idleBtnCls = 'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-black transition bg-slate-800 text-slate-200 hover:bg-slate-700';

        Object.entries(tabs).forEach(([key, refs]) => {
            const isActive = key === tabName;
            if (refs.panel) {
                refs.panel.classList.toggle('hidden', !isActive);
                if (key === 'questions') {
                    refs.panel.classList.toggle('flex', isActive);
                }
            }
            if (refs.btn) {
                refs.btn.className = isActive ? activeBtnCls : idleBtnCls;
            }
        });

        if (tabName === 'event') {
            loadEventTab();
        } else if (tabName === 'ai_wizard') {
            loadAiWizardTab();
        } else if (tabName === 'timings') {
            loadTimingsTab();
        } else if (tabName === 'questions') {
            renderCandleTabs();
            renderQuestionsList();
        }
    }

    // =========================================================================
    // 3. לשונית 0: סוג אירוע, מיתוג, לוגו אישי וניהול קבוצות גמיש (2–20) - v4.1
    // =========================================================================
    function updateLogoPreviewUI(dataUrl) {
        const img = document.getElementById('settingLogoPreview');
        const clearBtn = document.getElementById('settingLogoClearBtn');
        const hasLogo = Boolean(dataUrl && String(dataUrl).trim());

        if (img) {
            if (hasLogo) {
                img.src = dataUrl;
                img.classList.remove('hidden');
            } else {
                img.src = '';
                img.classList.add('hidden');
            }
        }
        if (clearBtn) {
            clearBtn.classList.toggle('hidden', !hasLogo);
        }
    }

    function renderEventPresetsGrid() {
        const grid = document.getElementById('eventPresetsGrid');
        const data = getData();
        if (!grid || !data || typeof data.getEventPresets !== 'function') return;

        const presets = data.getEventPresets();
        const activeId = (data.getSettings().eventPreset) || 'hanukkah';

        grid.innerHTML = presets.map((p) => {
            const isSelected = p.id === activeId;
            return `
                <button type="button" onclick="QuestionEditor.selectEventPreset('${escapeHtml(p.id)}')"
                        class="text-right p-3 rounded-2xl border-2 transition flex items-start gap-2.5 ${
                            isSelected
                                ? 'bg-amber-400/20 border-amber-300 shadow-[0_0_18px_rgba(251,191,36,0.28)]'
                                : 'bg-slate-900/90 hover:bg-slate-800 border-slate-700'
                        }">
                    <span class="text-2xl sm:text-3xl shrink-0">${p.icon}</span>
                    <div class="min-w-0 flex-1">
                        <div class="font-display font-black text-xs sm:text-sm ${isSelected ? 'text-yellow-200' : 'text-white'} leading-snug">
                            ${escapeHtml(p.shortLabel)}
                        </div>
                        <div class="text-[11px] font-bold text-slate-400 truncate mt-0.5">
                            ${escapeHtml(p.titleDefault)} • ${escapeHtml(p.stageCountLabel)}
                        </div>
                    </div>
                    ${isSelected ? '<span class="px-1.5 py-0.5 rounded-md bg-amber-400 text-slate-950 font-black text-[10px] shrink-0">פעיל</span>' : ''}
                </button>
            `;
        }).join('');
    }

    function selectEventPreset(presetId) {
        const data = getData();
        const audio = getAudio();
        if (!data || typeof data.applyEventPreset !== 'function') return;

        data.applyEventPreset(presetId, { applyDefaultTexts: true });
        editorState.dirtyEventOrHouses = true;
        loadEventTab();

        const app = getApp();
        if (app) {
            if (typeof app.syncEventBrandingUI === 'function') app.syncEventBrandingUI();
            if (typeof app.refreshCurrentView === 'function') app.refreshCurrentView(true);
        }
        if (audio) audio.playSfx('click');

        const branding = data.getEventBranding();
        showToast(`${branding.preset.icon} ערכת "${branding.preset.shortLabel}" הופעלה!`);
    }

    function loadEventTab() {
        const data = getData();
        if (!data || typeof data.getEventBranding !== 'function') return;

        const b = data.getEventBranding();
        editorState.draftLogoDataUrl = b.customLogoDataUrl || '';

        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.value = val != null ? String(val) : '';
        };
        const setChk = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.checked = Boolean(val);
        };

        setVal('settingEventTitle', b.eventTitle);
        setVal('settingEventSubtitle', b.eventSubtitle);
        setVal('settingHonoreeName', b.honoreeName);
        setVal('settingStageUnitName', b.stageUnitName);
        setVal('settingStageUnitPlural', b.stageUnitPlural);
        setChk('settingCommercialMode', b.commercialMode);
        updateLogoPreviewUI(editorState.draftLogoDataUrl);

        renderEventPresetsGrid();
        syncParticipantModeUI();
        renderEventHousesList();
    }

    // =========================================================================
    // 3A. חיווט מעבר בין מצב קבוצות (2–20) למצב יחידים / קהל גדול (עד 250) - v5.0
    // =========================================================================
    function syncParticipantModeUI() {
        const data = getData();
        if (!data) return;

        const isIndiv = typeof data.isIndividualsMode === 'function'
            ? data.isIndividualsMode()
            : (data.getSettings().participantMode === 'individuals');

        const btnTeams = document.getElementById('btnModeTeams');
        const btnIndiv = document.getElementById('btnModeIndividuals');
        const indivNotice = document.getElementById('individualsModeNotice');
        const teamsSection = document.getElementById('teamsEditorSection');
        const badgeEl = document.getElementById('eventHousesCountBadge');

        if (btnTeams) {
            btnTeams.className = !isIndiv
                ? 'text-right p-3 rounded-2xl border-2 border-emerald-400 bg-emerald-500/20 shadow-[0_0_16px_rgba(16,185,129,0.28)] transition space-y-0.5'
                : 'text-right p-3 rounded-2xl border-2 border-slate-700 bg-slate-950/80 hover:border-emerald-400/60 transition space-y-0.5';
        }
        if (btnIndiv) {
            btnIndiv.className = isIndiv
                ? 'text-right p-3 rounded-2xl border-2 border-sky-400 bg-sky-500/20 shadow-[0_0_16px_rgba(56,189,248,0.28)] transition space-y-0.5'
                : 'text-right p-3 rounded-2xl border-2 border-slate-700 bg-slate-950/80 hover:border-sky-400/70 transition space-y-0.5';
        }
        if (indivNotice) {
            indivNotice.classList.toggle('hidden', !isIndiv);
        }
        if (teamsSection) {
            teamsSection.classList.toggle('hidden', isIndiv);
        }
        if (badgeEl) {
            const count = data.getHouses().length;
            badgeEl.textContent = isIndiv
                ? `🏟️ יחידים (${count} רשומים / עד ${data.MAX_INDIVIDUALS || 250})`
                : `${count} קבוצות`;
        }
    }

    function setParticipantModeUI(mode) {
        const data = getData();
        const audio = getAudio();
        const app = getApp();
        const clickers = getClickers();
        if (!data || typeof data.setParticipantMode !== 'function') return;

        const nextMode = data.setParticipantMode(mode);
        editorState.dirtyEventOrHouses = true;
        syncParticipantModeUI();
        renderEventHousesList();

        if (clickers && typeof clickers.syncStateToServer === 'function') {
            clickers.syncStateToServer();
        }
        if (app && typeof app.renderScoreboard === 'function') {
            app.renderScoreboard();
        }
        if (audio) audio.playSfx('click');

        showToast(nextMode === 'individuals'
            ? '🏟️ מצב קהל גדול / יחידים (עד 250 משתתפים) הופעל!'
            : '🏠 מצב קבוצות / משפחות (2–20) הופעל!');
    }

    function handleLogoFileSelect(inputEl) {
        try {
            const file = inputEl && inputEl.files && inputEl.files[0];
            if (!file) return;
            if (!file.type || !file.type.startsWith('image/')) {
                showToast('⚠️ נא לבחור קובץ תמונה תקין (PNG / JPG / WebP)');
                return;
            }

            const reader = new FileReader();
            reader.onload = (ev) => {
                const rawSrc = ev && ev.target ? ev.target.result : '';
                if (!rawSrc) return;

                const img = new Image();
                img.onload = () => {
                    try {
                        // דחיסה חכמה ב-Canvas לשמירה מהירה וקלה ב-localStorage
                        const maxW = 360;
                        const maxH = 140;
                        const ratio = Math.min(maxW / img.width, maxH / img.height, 1);
                        const w = Math.max(1, Math.round(img.width * ratio));
                        const h = Math.max(1, Math.round(img.height * ratio));

                        const canvas = document.createElement('canvas');
                        canvas.width = w;
                        canvas.height = h;
                        const ctx = canvas.getContext('2d');
                        if (ctx) {
                            ctx.clearRect(0, 0, w, h);
                            ctx.drawImage(img, 0, 0, w, h);
                            editorState.draftLogoDataUrl = canvas.toDataURL('image/png');
                        } else {
                            editorState.draftLogoDataUrl = String(rawSrc);
                        }
                        editorState.dirtyEventOrHouses = true;
                        updateLogoPreviewUI(editorState.draftLogoDataUrl);
                        showToast('🖼️ הלוגו נטען! לחץ "💾 שמור מיתוג ואירוע" להחלה');
                    } catch (err) {
                        showToast('⚠️ שגיאה בעיבוד התמונה');
                    }
                };
                img.onerror = () => showToast('⚠️ לא ניתן לטעון את קובץ התמונה');
                img.src = rawSrc;
            };
            reader.readAsDataURL(file);
        } catch (err) {
            showToast('⚠️ שגיאה בבחירת הלוגו');
        }
    }

    function clearCustomLogo() {
        editorState.draftLogoDataUrl = '';
        editorState.dirtyEventOrHouses = true;
        const inp = document.getElementById('settingLogoFileInput');
        if (inp) inp.value = '';
        updateLogoPreviewUI('');
        showToast('🗑️ הלוגו האישי הוסר');
    }

    function renderEventHousesList() {
        const listEl = document.getElementById('eventHousesEditorList');
        const badgeEl = document.getElementById('eventHousesCountBadge');
        const data = getData();
        if (!listEl || !data) return;

        const isIndiv = typeof data.isIndividualsMode === 'function' && data.isIndividualsMode();
        const houses = data.getHouses();
        const canRemove = houses.length > (data.MIN_HOUSES || 2);

        if (badgeEl) {
            badgeEl.textContent = isIndiv
                ? `🏟️ יחידים (${houses.length} רשומים / עד ${data.MAX_INDIVIDUALS || 250})`
                : `${houses.length} קבוצות`;
        }

        listEl.innerHTML = houses.map((h, idx) => `
            <div class="rounded-xl bg-black/60 border border-slate-700/90 p-2.5 flex items-center gap-2">
                <span class="text-xs font-black text-slate-400 w-5 text-center shrink-0">${idx + 1}</span>
                <input type="text" maxlength="4" value="${escapeHtml(h.icon)}"
                       onchange="QuestionEditor.updateHouseField(${h.id}, 'icon', this.value)"
                       title="אייקון / אימוג׳י"
                       class="w-10 px-1 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-center text-base focus:border-amber-400 focus:outline-none shrink-0">
                <input type="text" maxlength="32" value="${escapeHtml(h.name)}"
                       onchange="QuestionEditor.updateHouseField(${h.id}, 'name', this.value)"
                       placeholder="שם הקבוצה / הבית"
                       class="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-xs sm:text-sm font-bold text-white focus:border-amber-400 focus:outline-none">
                <input type="color" value="${escapeHtml(h.color || '#f59e0b')}"
                       onchange="QuestionEditor.updateHouseField(${h.id}, 'color', this.value)"
                       title="צבע הקבוצה"
                       class="w-8 h-8 rounded-lg bg-transparent border border-slate-600 cursor-pointer shrink-0">
                <button type="button"
                        ${canRemove ? '' : 'disabled'}
                        onclick="QuestionEditor.removeHouseRow(${h.id})"
                        class="w-7 h-7 rounded-lg bg-slate-900 hover:bg-rose-600 disabled:opacity-30 text-slate-300 hover:text-white font-black text-xs shrink-0 transition"
                        title="הסר קבוצה">
                    ✕
                </button>
            </div>
        `).join('');
    }

    function updateHouseField(houseId, field, value) {
        const data = getData();
        if (!data || typeof data.updateHouse !== 'function') return;

        const payload = {};
        payload[field] = value;
        data.updateHouse(houseId, payload);
        editorState.dirtyEventOrHouses = true;

        const app = getApp();
        if (app && typeof app.renderScoreboard === 'function') {
            app.renderScoreboard();
        }
    }

    function addNewHouse() {
        const data = getData();
        const audio = getAudio();
        if (!data || typeof data.addHouse !== 'function') return;

        const added = data.addHouse();
        if (!added) {
            showToast(`⚠️ ניתן להגדיר עד ${data.MAX_HOUSES || 20} קבוצות מקסימום`);
            return;
        }
        editorState.dirtyEventOrHouses = true;
        renderEventHousesList();
        const app = getApp();
        if (app && typeof app.renderScoreboard === 'function') app.renderScoreboard();
        if (audio) audio.playSfx('click');
        showToast(`➕ נוספה קבוצה: ${added.icon} ${added.name}`);
    }

    function removeHouseRow(houseId) {
        const data = getData();
        const audio = getAudio();
        if (!data || typeof data.removeHouse !== 'function') return;

        if (!data.removeHouse(houseId)) {
            showToast(`⚠️ חייבות להישאר לפחות ${data.MIN_HOUSES || 2} קבוצות במשחק`);
            return;
        }
        editorState.dirtyEventOrHouses = true;
        renderEventHousesList();
        const app = getApp();
        if (app && typeof app.renderScoreboard === 'function') app.renderScoreboard();
        if (audio) audio.playSfx('click');
    }

    function setQuickHouseCount(count) {
        const data = getData();
        const audio = getAudio();
        if (!data || typeof data.setHouseCount !== 'function') return;

        data.setHouseCount(count);
        editorState.dirtyEventOrHouses = true;
        renderEventHousesList();
        const app = getApp();
        if (app && typeof app.renderScoreboard === 'function') app.renderScoreboard();
        if (audio) audio.playSfx('click');
        showToast(`👥 מספר הקבוצות עודכן ל-${data.getHouses().length}!`);
    }

    function resetHousesDefault() {
        const data = getData();
        const audio = getAudio();
        if (!data || typeof data.resetHousesToDefault !== 'function') return;

        data.resetHousesToDefault();
        editorState.dirtyEventOrHouses = true;
        renderEventHousesList();
        const app = getApp();
        if (app && typeof app.renderScoreboard === 'function') app.renderScoreboard();
        if (audio) audio.playSfx('click');
        showToast('↺ שוחזרו 10 בתי המקור של משפחת תורג׳מן');
    }

    function saveEventBranding() {
        const data = getData();
        const audio = getAudio();
        const clickers = getClickers();
        const app = getApp();
        if (!data) return;

        const getVal = (id) => {
            const el = document.getElementById(id);
            return el ? String(el.value || '').trim() : '';
        };
        const getChk = (id) => {
            const el = document.getElementById(id);
            return Boolean(el && el.checked);
        };

        data.saveSettings({
            eventTitle: getVal('settingEventTitle'),
            eventSubtitle: getVal('settingEventSubtitle'),
            honoreeName: getVal('settingHonoreeName'),
            stageUnitName: getVal('settingStageUnitName'),
            stageUnitPlural: getVal('settingStageUnitPlural'),
            commercialMode: getChk('settingCommercialMode'),
            customLogoDataUrl: editorState.draftLogoDataUrl
        });

        editorState.dirtyEventOrHouses = false;
        if (clickers && typeof clickers.syncStateToServer === 'function') {
            clickers.syncStateToServer();
        }
        if (app) {
            if (typeof app.syncEventBrandingUI === 'function') app.syncEventBrandingUI();
            if (typeof app.refreshCurrentView === 'function') app.refreshCurrentView(true);
        }
        if (audio) audio.playSfx('bonus');
        showToast('💾 מיתוג האירוע והקבוצות נשמרו והוחלו בהצלחה!');
        closeModal();
    }

    // =========================================================================
    // 3B. לשונית אשף יצירת משחק ב-60 שניות בעזרת AI (פעימה 6 – v4.5)
    // =========================================================================
    function loadAiWizardTab() {
        const data = getData();
        if (!data || typeof data.getEventBranding !== 'function') return;
        const b = data.getEventBranding();

        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el && !el.value) el.value = val != null ? String(val) : '';
        };

        const presetSel = document.getElementById('wizardEventPreset');
        if (presetSel) presetSel.value = b.eventPreset || 'birthday_barmitzvah';
        setVal('wizardEventTitle', b.eventTitle);
        setVal('wizardEventSubtitle', b.eventSubtitle);
        setVal('wizardHonoreeName', b.honoreeName);

        renderAiWizardPreview();
    }

    function clearAiWizardPreview() {
        editorState.wizardResult = null;
        editorState.wizardMeta = null;
        renderAiWizardPreview();
    }

    function renderAiWizardPreview() {
        const box = document.getElementById('aiWizardPreviewBox');
        if (!box) return;

        if (!editorState.wizardResult) {
            box.classList.add('hidden');
            box.innerHTML = '';
            return;
        }

        const g = editorState.wizardResult;
        const s1 = Array.isArray(g.quizStage1) ? g.quizStage1 : [];
        const s2 = Array.isArray(g.situationsStage2) ? g.situationsStage2 : [];
        const s6 = Array.isArray(g.certificatesStage6) ? g.certificatesStage6 : [];
        const s7 = Array.isArray(g.wheelTasksStage7) ? g.wheelTasksStage7 : [];
        const totalGenerated = s1.length + s2.length + s6.length + s7.length;
        const isGemini = editorState.wizardMeta && editorState.wizardMeta.source === 'gemini_ai';

        const sampleList = [...s1.slice(0, 3), ...s2.slice(0, 1), ...s6.slice(0, 1)].map((item, idx) => `
            <div class="rounded-xl bg-black/60 border border-slate-700/80 px-3 py-2 text-xs text-right">
                <div class="font-black text-amber-300">${idx + 1}. ${escapeHtml(item.title || item.tag || 'שאלה חדשה')}</div>
                <div class="font-bold text-slate-200 mt-0.5">${escapeHtml(item.question || item.text || '')}</div>
            </div>
        `).join('');

        box.classList.remove('hidden');
        box.innerHTML = `
            <div class="rounded-2xl bg-emerald-950/45 border-2 border-emerald-400/60 p-4 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                        <span class="text-2xl">✨🧙‍♂️</span>
                        <div>
                            <div class="font-display font-black text-sm sm:text-base text-emerald-200">
                                המשחק מוכן! נוצרו ${totalGenerated} פריטים מותאמים אישית
                            </div>
                            <div class="text-[11px] font-bold text-slate-300">
                                שלב 1: ${s1.length} שאלות • שלב 2: ${s2.length} סיטואציות • שלב 6: ${s6.length} תעודות • שלב 7: ${s7.length} משימות גלגל
                            </div>
                        </div>
                    </div>
                    <span class="px-2.5 py-1 rounded-full text-[11px] font-black ${
                        isGemini
                            ? 'bg-fuchsia-500/25 border border-fuchsia-400 text-fuchsia-200'
                            : 'bg-sky-500/25 border border-sky-400 text-sky-200'
                    }">
                        ${isGemini ? '🤖 נוצר ע״י Gemini AI' : '⚡ תבנית חכמה מיידית'}
                    </span>
                </div>

                <div class="space-y-1.5">
                    <div class="text-[11px] font-black text-amber-200">תצוגה מקדימה (תוכל לערוך כל מילה בעורך השאלות):</div>
                    ${sampleList}
                </div>

                <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-emerald-500/30">
                    <button type="button" onclick="QuestionEditor.clearAiWizardPreview()"
                            class="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition">
                        ✕ נקה
                    </button>
                    <button type="button" onclick="QuestionEditor.applyWizardGameToEditor('append')"
                            class="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs sm:text-sm font-black shadow transition">
                        ➕ הוסף לשאלות הקיימות
                    </button>
                    <button type="button" onclick="QuestionEditor.applyWizardGameToEditor('replace')"
                            class="px-5 py-2 rounded-xl bg-gradient-to-l from-emerald-400 to-green-500 hover:brightness-110 text-slate-950 text-xs sm:text-sm font-black shadow-lg transition">
                        ✅ החל כמשחק החדש ועבור לעריכה!
                    </button>
                </div>
            </div>
        `;
    }

    async function runAiGameWizard() {
        if (editorState.wizardLoading) return;
        const data = getData();
        const audio = getAudio();
        const btn = document.getElementById('btnRunAiWizard');
        const statusEl = document.getElementById('aiWizardStatusMsg');

        const getVal = (id) => {
            const el = document.getElementById(id);
            return el ? String(el.value || '').trim() : '';
        };

        const eventPreset = getVal('wizardEventPreset') || 'birthday_barmitzvah';
        const eventTitle = getVal('wizardEventTitle') || 'ערב החגיגה הגדול';
        const eventSubtitle = getVal('wizardEventSubtitle') || '';
        const honoreeName = getVal('wizardHonoreeName') || 'כוכב הערב';
        const anecdotes = getVal('wizardAnecdotes');
        const houses = data ? data.getHouses().map((h) => ({ id: h.id, name: h.name, shortName: h.shortName })) : [];

        editorState.wizardLoading = true;
        if (btn) {
            btn.disabled = true;
            btn.textContent = '⏳ ה-AI כותב שאלות, תעודות ומשימות...';
        }
        if (statusEl) {
            statusEl.textContent = '🧙‍♂️ יוצר משחק מותאם אישית — כמה שניות וזה מוכן...';
            statusEl.className = 'text-xs font-black text-amber-300';
        }

        try {
            const res = await fetch('/api/ai/generate-game', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    eventPreset,
                    eventTitle,
                    eventSubtitle,
                    honoreeName,
                    anecdotes,
                    houses
                })
            });
            const json = await res.json();
            if (!res.ok || !json || !json.ok || !json.game) {
                throw new Error((json && json.error) || 'שגיאה ביצירת המשחק');
            }

            editorState.wizardResult = json.game;
            editorState.wizardMeta = {
                source: json.source || 'smart_template',
                eventPreset,
                eventTitle,
                eventSubtitle,
                honoreeName
            };
            renderAiWizardPreview();
            if (audio) audio.playSfx('bonus');
            if (statusEl) {
                statusEl.textContent = '✅ המשחק נוצר בהצלחה! בדוק את התצוגה המקדימה למטה ולחץ להחלה.';
                statusEl.className = 'text-xs font-black text-emerald-300';
            }
            showToast('🧙‍♂️ המשחק האישי נוצר בהצלחה!');
        } catch (err) {
            if (statusEl) {
                statusEl.textContent = `⚠️ לא הצלחנו להתחבר לשרת (${err.message}). נסה שוב בעוד רגע.`;
                statusEl.className = 'text-xs font-black text-rose-300';
            }
            showToast('⚠️ שגיאה זמנית במחולל ה-AI');
        } finally {
            editorState.wizardLoading = false;
            if (btn) {
                btn.disabled = false;
                btn.textContent = '✨ צור משחק שלם ב-60 שניות!';
            }
        }
    }

    function applyWizardGameToEditor(mode = 'replace') {
        const data = getData();
        const audio = getAudio();
        const clickers = getClickers();
        const app = getApp();
        const g = editorState.wizardResult;
        const meta = editorState.wizardMeta || {};
        if (!data || !g) return;

        const isReplace = mode !== 'append';

        if (meta.eventPreset && typeof data.applyEventPreset === 'function') {
            data.applyEventPreset(meta.eventPreset, {
                applyDefaultTexts: true,
                eventTitle: meta.eventTitle,
                eventSubtitle: meta.eventSubtitle,
                honoreeName: meta.honoreeName
            });
        }

        const applyStageItems = (stageId, newItems) => {
            const st = data.getStage(stageId);
            if (!st || !Array.isArray(newItems) || newItems.length === 0) return;
            const cloned = data.deepClone(newItems);
            st.items = isReplace ? cloned : (Array.isArray(st.items) ? st.items.concat(cloned) : cloned);
        };

        applyStageItems(1, g.quizStage1);
        applyStageItems(2, g.situationsStage2);
        applyStageItems(6, g.certificatesStage6);
        applyStageItems(7, g.wheelTasksStage7);

        data.saveStages();
        editorState.dirtyEventOrHouses = true;

        if (clickers) {
            if (typeof clickers.syncStateToServer === 'function') clickers.syncStateToServer();
            if (typeof clickers.precacheRoomNamesIfNeeded === 'function') clickers.precacheRoomNamesIfNeeded(true);
        }
        if (app) {
            if (typeof app.syncEventBrandingUI === 'function') app.syncEventBrandingUI();
            if (typeof app.refreshCurrentView === 'function') app.refreshCurrentView(true);
        }
        if (audio) audio.playSfx('victory');

        editorState.activeCandleId = 1;
        switchTab('questions');
        showToast(isReplace
            ? '🎉 המשחק החדש הוחל! ניתן לערוך כל שאלה בחופשיות'
            : '➕ השאלות החדשות נוספו בהצלחה לכל השלבים!');
    }

    // =========================================================================
    // 4. לשונית 1: הגדרות תזמונים, טלפון, PIN, מיקסר ווליום ומתגי התנהגות
    // =========================================================================
    function loadTimingsTab() {
        const data = getData();
        if (!data) return;
        const s = data.getSettings();

        const setVal = (id, v) => {
            const el = document.getElementById(id);
            if (el) el.value = v;
        };
        const setChk = (id, v) => {
            const el = document.getElementById(id);
            if (el) el.checked = Boolean(v);
        };

        setVal('settingReadDelay', s.readDelaySec ?? 8);
        setVal('settingAnswerTime', s.answerDurationSec ?? 10);
        setVal('settingRevealTime', s.revealDurationSec ?? 4);
        setVal('settingPhoneNumber', s.phoneNumber || '077-532-9536');
        setVal('settingPhoneExt', s.phoneExt || '7');
        setVal('settingAnimSpeed', s.animSpeed || 'normal');
        setVal('settingFamilyPin', s.familyPin || '2026');
        setVal('settingMeetFallbackUrl', s.meetFallbackUrl || '');

        const bgmPct = Math.round((s.bgmVolume ?? 0.35) * 100);
        const hostPct = Math.round((s.hostVolume ?? 1.0) * 100);
        setVal('settingBgmVolume', bgmPct);
        setVal('settingHostVolume', hostPct);

        const bgmValEl = document.getElementById('settingBgmVolumeVal');
        const hostValEl = document.getElementById('settingHostVolumeVal');
        if (bgmValEl) bgmValEl.textContent = `${bgmPct}%`;
        if (hostValEl) hostValEl.textContent = `${hostPct}%`;

        setChk('settingAutoFlow', s.autoFlow !== false);
        setChk('settingAutoAdvanceStages', s.autoAdvanceStages !== false);
        setVal('settingStageSummaryAutoSec', s.stageSummaryAutoSec ?? 10);
        setChk('settingGiantWinner', s.giantWinnerEnabled !== false);
        setChk('settingHostVoice', s.hostVoiceEnabled !== false);
        setChk('settingAutoBuzzer', s.autoBuzzer !== false);
        setChk('settingSmartTimers', s.smartTimersEnabled !== false);
        setChk('settingHouseVoices', s.houseVoicesEnabled !== false);
        setChk('settingAiRoasts', s.aiRoastsEnabled !== false);
        setChk('settingStageBumper', s.stageBumperEnabled !== false);

        syncAutopilotPresetButtonsUI(s.autopilotPreset || 'energetic');

        const audio = getAudio();
        const hybridOn = audio && typeof audio.isHybridAiHostEnabled === 'function'
            ? audio.isHybridAiHostEnabled()
            : true;
        setChk('settingHybridAiHost', hybridOn);
    }

    function syncAutopilotPresetButtonsUI(activePresetId) {
        const activeId = String(activePresetId || 'energetic');
        document.querySelectorAll('#autopilotPresetsGrid [data-autopilot-preset]').forEach((btn) => {
            const key = btn.getAttribute('data-autopilot-preset');
            const isSelected = key === activeId;
            btn.className = isSelected
                ? 'text-right p-3 rounded-2xl border-2 border-amber-300 bg-amber-400/20 shadow-[0_0_16px_rgba(251,191,36,0.28)] transition space-y-1'
                : 'text-right p-3 rounded-2xl border-2 border-slate-700 bg-slate-900/90 hover:border-emerald-400/60 transition space-y-1';
        });
    }

    function selectAutopilotPreset(presetId) {
        const data = getData();
        const audio = getAudio();
        if (!data || typeof data.applyAutopilotPreset !== 'function') return;

        data.applyAutopilotPreset(presetId);
        loadTimingsTab();
        if (audio) audio.playSfx('click');

        const labels = {
            energetic: '✈️ פרופיל "טייס אוטומטי קצבי" הופעל (7 שנ׳ קריאה • 10 שנ׳ מענה • מעבר שלבים אוטומטי)!',
            relaxed: '🌿 פרופיל "משפחתי רגוע" הופעל (10 שנ׳ קריאה • 15 שנ׳ מענה • מעבר רגוע)!',
            manual: '👆 פרופיל "שליטה ידנית" הופעל (מעבר לפי Enter או שלט-הספה)!'
        };
        showToast(labels[presetId] || '✈️ פרופיל הטייס האוטומטי עודכן!');
    }

    function saveTimings() {
        const data = getData();
        const audio = getAudio();
        const clickers = getClickers();
        const app = getApp();
        if (!data) return;

        const getNum = (id, fallback) => {
            const el = document.getElementById(id);
            const n = el ? Number(el.value) : NaN;
            return Number.isFinite(n) ? n : fallback;
        };
        const getStr = (id, fallback = '') => {
            const el = document.getElementById(id);
            return el ? String(el.value || '').trim() : fallback;
        };
        const getChk = (id) => {
            const el = document.getElementById(id);
            return Boolean(el && el.checked);
        };

        const bgmVol = Math.max(0.05, Math.min(1, getNum('settingBgmVolume', 35) / 100));
        const hostVol = Math.max(0.1, Math.min(1, getNum('settingHostVolume', 100) / 100));
        const hostVoiceOn = getChk('settingHostVoice');

        data.saveSettings({
            readDelaySec: getNum('settingReadDelay', 8),
            answerDurationSec: getNum('settingAnswerTime', 10),
            revealDurationSec: getNum('settingRevealTime', 4),
            phoneNumber: getStr('settingPhoneNumber', '077-532-9536'),
            phoneExt: getStr('settingPhoneExt', '7'),
            animSpeed: getStr('settingAnimSpeed', 'normal'),
            familyPin: getStr('settingFamilyPin', '2026'),
            meetFallbackUrl: getStr('settingMeetFallbackUrl', ''),
            bgmVolume: bgmVol,
            hostVolume: hostVol,
            autoFlow: getChk('settingAutoFlow'),
            autoAdvanceStages: getChk('settingAutoAdvanceStages'),
            stageSummaryAutoSec: Math.max(0, Math.min(30, getNum('settingStageSummaryAutoSec', 10))),
            giantWinnerEnabled: getChk('settingGiantWinner'),
            hostVoiceEnabled: hostVoiceOn,
            autoBuzzer: getChk('settingAutoBuzzer'),
            smartTimersEnabled: getChk('settingSmartTimers'),
            houseVoicesEnabled: getChk('settingHouseVoices'),
            aiRoastsEnabled: getChk('settingAiRoasts'),
            stageBumperEnabled: getChk('settingStageBumper')
        });

        if (audio) {
            audio.setBgmVolume(bgmVol);
            audio.setHostVolume(hostVol);
            audio.setHostVoiceEnabled(hostVoiceOn);
            const hybridEl = document.getElementById('settingHybridAiHost');
            if (hybridEl && typeof audio.setHybridAiHostEnabled === 'function') {
                audio.setHybridAiHostEnabled(Boolean(hybridEl.checked));
            }
            audio.playSfx('click');
        }
        if (clickers) {
            clickers.syncStateToServer();
            clickers.updateVideoControlsUI();
        }
        if (app) {
            app.syncPhoneDisplays();
            app.syncDrawerTogglesUI();
        }

        showToast('💾 ההגדרות נשמרו וסונכרנו בהצלחה!');
        closeModal();
    }

    function resetTimings() {
        const data = getData();
        const audio = getAudio();
        if (!data) return;

        data.resetSettings();
        loadTimingsTab();
        if (audio) audio.playSfx('click');
        showToast('↺ התזמונים אופסו לברירת המחדל (8 / 10 / 4)');
    }

    // =========================================================================
    // 5. לשונית 2: עורך השאלות, התעודות, הבאזזר ומשימות הגלגל (שלבים 1–7)
    // =========================================================================
    function renderCandleTabs() {
        const wrap = document.getElementById('editorCandleTabs');
        const data = getData();
        if (!wrap || !data) return;

        const stages = data.getStages().filter((s) => s.id >= 1 && s.id <= 7);
        const unitName = typeof data.getEventBranding === 'function'
            ? data.getEventBranding().stageUnitName
            : 'נר';

        wrap.innerHTML = stages.map((st) => {
            const active = Number(st.id) === Number(editorState.activeCandleId);
            const count = Array.isArray(st.items) ? st.items.length : 0;
            return `
                <button type="button" onclick="QuestionEditor.selectCandle(${st.id})"
                        class="px-2.5 py-1.5 rounded-xl text-xs font-black transition ${
                            active
                                ? 'bg-amber-400 text-slate-950 shadow'
                                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                        }">
                    ${st.icon} ${escapeHtml(unitName)} ${st.id} (${count})
                </button>
            `;
        }).join('');
    }

    function selectCandle(stageId) {
        editorState.activeCandleId = Number(stageId) || 1;
        renderCandleTabs();
        renderQuestionsList();
    }

    function renderQuestionsList() {
        const listEl = document.getElementById('editorItemsList');
        const data = getData();
        if (!listEl || !data) return;

        const stage = data.getStage(editorState.activeCandleId);
        if (!stage) return;

        const items = Array.isArray(stage.items) ? stage.items : [];
        if (items.length === 0) {
            listEl.innerHTML = `
                <div class="rounded-2xl bg-slate-900/80 border border-slate-700 p-8 text-center space-y-3">
                    <div class="text-4xl">📝</div>
                    <div class="font-display font-black text-lg text-amber-300">אין עדיין פריטים בשלב זה</div>
                    <button type="button" onclick="QuestionEditor.addNewItem()"
                            class="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black text-sm">
                        ➕ הוסף פריט ראשון
                    </button>
                </div>
            `;
            return;
        }

        listEl.innerHTML = items.map((item, idx) => {
            const headerActions = `
                <div class="flex items-center gap-1 shrink-0">
                    <button type="button" onclick="QuestionEditor.moveItem(${idx}, -1)" ${idx === 0 ? 'disabled' : ''}
                            class="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-xs font-black transition" title="הזז למעלה">⬆️</button>
                    <button type="button" onclick="QuestionEditor.moveItem(${idx}, 1)" ${idx === items.length - 1 ? 'disabled' : ''}
                            class="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-xs font-black transition" title="הזז למטה">⬇️</button>
                    <button type="button" onclick="QuestionEditor.deleteItem(${idx})"
                            class="w-7 h-7 rounded-lg bg-rose-950/80 hover:bg-rose-600 text-rose-200 hover:text-white text-xs font-black transition" title="מחק פריט">🗑️</button>
                </div>
            `;

            // שלב 3: אתגרי באזזר
            if (stage.type === 'buzzer') {
                return `
                    <div class="rounded-2xl bg-slate-900/90 border border-rose-500/35 p-4 space-y-3">
                        <div class="flex items-center justify-between gap-2">
                            <span class="font-display font-black text-sm text-rose-300">🚨 אתגר #${idx + 1}</span>
                            ${headerActions}
                        </div>
                        <div class="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                            <input type="text" value="${escapeHtml(item.tag || '')}"
                                   oninput="QuestionEditor.updateItemField(${idx}, 'tag', this.value)"
                                   placeholder="תגית (למשל: אתגר #1)"
                                   class="px-3 py-2 rounded-xl bg-black/75 border border-slate-700 text-xs font-bold text-amber-200">
                            <input type="text" value="${escapeHtml(item.title || '')}"
                                   oninput="QuestionEditor.updateItemField(${idx}, 'title', this.value)"
                                   placeholder="כותרת האתגר"
                                   class="px-3 py-2 rounded-xl bg-black/75 border border-slate-700 text-sm font-black text-white">
                            <div class="flex items-center gap-2">
                                <input type="number" min="5" max="120" value="${Number(item.timerSec || 15)}"
                                       oninput="QuestionEditor.updateItemField(${idx}, 'timerSec', Number(this.value))"
                                       class="w-1/2 px-2.5 py-2 rounded-xl bg-black/75 border border-slate-700 text-xs font-black text-center text-emerald-300" title="שניות">
                                <input type="number" min="5" max="100" value="${Number(item.points || 20)}"
                                       oninput="QuestionEditor.updateItemField(${idx}, 'points', Number(this.value))"
                                       class="w-1/2 px-2.5 py-2 rounded-xl bg-black/75 border border-slate-700 text-xs font-black text-center text-amber-300" title="נקודות">
                            </div>
                        </div>
                        <textarea rows="2" oninput="QuestionEditor.updateItemField(${idx}, 'prompt', this.value)"
                                  placeholder="תיאור המשימה למסך..."
                                  class="w-full p-2.5 rounded-xl bg-black/75 border border-slate-700 text-sm font-bold text-slate-100">${escapeHtml(item.prompt || '')}</textarea>
                    </div>
                `;
            }

            // שלב 7: משימות גלגל המזל
            if (stage.type === 'wheel') {
                return `
                    <div class="rounded-2xl bg-slate-900/90 border border-pink-500/35 p-4 space-y-2.5">
                        <div class="flex items-center justify-between gap-2">
                            <span class="font-display font-black text-sm text-pink-300">🎡 משימת גלגל #${idx + 1}</span>
                            ${headerActions}
                        </div>
                        <div class="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                            <input type="text" value="${escapeHtml(item.tag || '')}"
                                   oninput="QuestionEditor.updateItemField(${idx}, 'tag', this.value)"
                                   placeholder="כותרת משימה"
                                   class="md:col-span-3 px-3 py-2 rounded-xl bg-black/75 border border-slate-700 text-xs font-black text-amber-200">
                            <input type="number" min="5" max="100" value="${Number(item.points || 20)}"
                                   oninput="QuestionEditor.updateItemField(${idx}, 'points', Number(this.value))"
                                   class="px-3 py-2 rounded-xl bg-black/75 border border-slate-700 text-xs font-black text-center text-emerald-300" title="נקודות">
                        </div>
                        <textarea rows="2" oninput="QuestionEditor.updateItemField(${idx}, 'text', this.value)"
                                  placeholder="נוסח המשימה על הקלף המתהפך..."
                                  class="w-full p-2.5 rounded-xl bg-black/75 border border-slate-700 text-sm font-bold text-slate-100">${escapeHtml(item.text || '')}</textarea>
                    </div>
                `;
            }

            // שלבים 1, 2, 4, 5 (quiz) + שלב 6 (certificates)
            const opts = Array.isArray(item.options) && item.options.length === 4
                ? item.options
                : ['אפשרות 1', 'אפשרות 2', 'אפשרות 3', 'אפשרות 4'];
            const isCert = stage.type === 'certificates';

            return `
                <div class="rounded-2xl bg-slate-900/90 border ${item.isGolden ? 'border-amber-400/75' : item.isPoll ? 'border-pink-400/60' : 'border-slate-700'} p-4 space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="font-display font-black text-sm text-amber-300">${isCert ? '🎓 תעודה' : '❓ שאלה'} #${idx + 1}</span>
                            <label class="inline-flex items-center gap-1 text-[11px] font-black text-yellow-300 cursor-pointer">
                                <input type="checkbox" ${item.isGolden ? 'checked' : ''}
                                       onchange="QuestionEditor.updateItemField(${idx}, 'isGolden', this.checked)"
                                       class="accent-amber-400">
                                <span>⚡ כפול ×2</span>
                            </label>
                            <label class="inline-flex items-center gap-1 text-[11px] font-black text-pink-300 cursor-pointer">
                                <input type="checkbox" ${item.isPoll ? 'checked' : ''}
                                       onchange="QuestionEditor.updateItemField(${idx}, 'isPoll', this.checked)"
                                       class="accent-pink-400">
                                <span>💖 סקר</span>
                            </label>
                            <div class="inline-flex items-center gap-1 text-[11px] font-black text-emerald-300">
                                <span>נק׳:</span>
                                <input type="number" min="5" max="100" value="${Number(item.points || 15)}"
                                       oninput="QuestionEditor.updateItemField(${idx}, 'points', Number(this.value))"
                                       class="w-14 px-1.5 py-0.5 rounded-lg bg-black/75 border border-slate-700 text-center text-xs font-black text-emerald-300">
                            </div>
                        </div>
                        ${headerActions}
                    </div>

                    <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
                        <input type="text" value="${escapeHtml(item.tag || '')}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'tag', this.value)"
                               placeholder="תגית עליונה"
                               class="px-3 py-1.5 rounded-xl bg-black/75 border border-slate-700 text-xs font-bold text-amber-200">
                        ${isCert ? `
                            <input type="text" value="${escapeHtml(item.title || '')}"
                                   oninput="QuestionEditor.updateItemField(${idx}, 'title', this.value)"
                                   placeholder="כותרת התעודה"
                                   class="px-3 py-1.5 rounded-xl bg-black/75 border border-slate-700 text-xs font-black text-yellow-200">
                        ` : `
                            <input type="text" value="${escapeHtml(item.explanation || '')}"
                                   oninput="QuestionEditor.updateItemField(${idx}, 'explanation', this.value)"
                                   placeholder="הסבר בחשיפת התשובה"
                                   class="px-3 py-1.5 rounded-xl bg-black/75 border border-slate-700 text-xs font-bold text-emerald-200">
                        `}
                    </div>

                    <textarea rows="2" oninput="QuestionEditor.updateItemField(${idx}, 'question', this.value)"
                              placeholder="נוסח השאלה או תיאור התעודה..."
                              class="w-full p-2.5 rounded-xl bg-black/75 border border-slate-700 text-sm font-bold text-white">${escapeHtml(item.question || '')}</textarea>

                    <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
                        ${opts.map((optText, oIdx) => {
                            const digit = String(oIdx + 1);
                            const isCorrect = String(item.correct || '1') === digit;
                            return `
                                <div class="flex items-center gap-1.5 rounded-xl p-1.5 border ${isCorrect && !item.isPoll ? 'bg-emerald-950/55 border-emerald-400/70' : 'bg-black/60 border-slate-700'}">
                                    <button type="button" onclick="QuestionEditor.setCorrectOption(${idx}, '${digit}')"
                                            class="w-7 h-7 rounded-lg font-display font-black text-xs shrink-0 transition ${isCorrect && !item.isPoll ? 'bg-emerald-400 text-slate-950 shadow' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}"
                                            title="סמן כתשובה נכונה">
                                        ${digit}
                                    </button>
                                    <input type="text" value="${escapeHtml(optText)}"
                                           oninput="QuestionEditor.updateOptionText(${idx}, ${oIdx}, this.value)"
                                           class="flex-1 min-w-0 bg-transparent text-xs sm:text-sm font-bold text-white focus:outline-none">
                                </div>
                            `;
                        }).join('')}
                    </div>

                    ${isCert ? `
                        <input type="text" value="${escapeHtml(item.explanation || '')}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'explanation', this.value)"
                               placeholder="הסבר וברכה בחשיפת התעודה"
                               class="w-full px-3 py-1.5 rounded-xl bg-black/75 border border-slate-700 text-xs font-bold text-emerald-200">
                    ` : ''}
                </div>
            `;
        }).join('');
    }

    function updateItemField(idx, field, value) {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(editorState.activeCandleId);
        if (!stage || !Array.isArray(stage.items) || !stage.items[idx]) return;

        stage.items[idx][field] = value;
        data.saveStages();
        setEditorStatus(`✅ נשמר אוטומטית (שלב ${stage.id}, פריט #${idx + 1})`);
        if (field === 'isGolden' || field === 'isPoll') {
            renderQuestionsList();
        }
    }

    function updateOptionText(idx, optIdx, value) {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(editorState.activeCandleId);
        if (!stage || !Array.isArray(stage.items) || !stage.items[idx]) return;

        if (!Array.isArray(stage.items[idx].options)) {
            stage.items[idx].options = ['אפשרות 1', 'אפשרות 2', 'אפשרות 3', 'אפשרות 4'];
        }
        stage.items[idx].options[optIdx] = value;
        data.saveStages();
        setEditorStatus(`✅ אפשרות ${optIdx + 1} נשמרה אוטומטית`);
    }

    function setCorrectOption(idx, digit) {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(editorState.activeCandleId);
        if (!stage || !Array.isArray(stage.items) || !stage.items[idx]) return;

        stage.items[idx].correct = String(digit);
        data.saveStages();
        renderQuestionsList();
        setEditorStatus(`✅ התשובה הנכונה עודכנה לאפשרות ${digit}`);
    }

    function addNewItem() {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(editorState.activeCandleId);
        if (!stage) return;
        if (!Array.isArray(stage.items)) stage.items = [];

        const nextNum = stage.items.length + 1;
        const uid = `s${stage.id}_custom_${Date.now().toString().slice(-4)}`;

        if (stage.type === 'buzzer') {
            stage.items.push({
                id: uid,
                tag: `אתגר #${nextNum}`,
                title: 'אתגר חדש',
                prompt: 'כתוב כאן את תיאור האתגר החי...',
                timerSec: 15,
                points: 20
            });
        } else if (stage.type === 'wheel') {
            stage.items.push({
                id: uid,
                tag: `משימה #${nextNum}`,
                text: 'כתוב כאן משימה מצחיקה לגלגל המזל!',
                points: 20
            });
        } else if (stage.type === 'certificates') {
            stage.items.push({
                id: uid,
                tag: `🎓 תעודה #${nextNum}`,
                title: 'תעודת הצטיינות חדשה',
                question: 'תיאור ההצטיינות והסיבה להענקת התעודה...',
                options: ['אפשרות 1', 'אפשרות 2', 'אפשרות 3', 'אפשרות 4'],
                correct: '1',
                explanation: 'מוענקת בגאווה ובאהבה! 🎉',
                points: 15,
                isGolden: false,
                isPoll: false
            });
        } else {
            stage.items.push({
                id: uid,
                tag: `שאלה #${nextNum}`,
                question: 'הקלד כאן את נוסח השאלה החדשה...',
                options: ['אפשרות 1', 'אפשרות 2', 'אפשרות 3', 'אפשרות 4'],
                correct: '1',
                explanation: 'הסבר קצר לתשובה הנכונה',
                points: 15,
                isGolden: false,
                isPoll: false
            });
        }

        data.saveStages();
        renderCandleTabs();
        renderQuestionsList();
        setEditorStatus(`➕ נוסף פריט חדש (#${nextNum}) לשלב ${stage.id}`);
    }

    function moveItem(idx, dir) {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(editorState.activeCandleId);
        if (!stage || !Array.isArray(stage.items)) return;

        const target = idx + dir;
        if (target < 0 || target >= stage.items.length) return;
        const tmp = stage.items[idx];
        stage.items[idx] = stage.items[target];
        stage.items[target] = tmp;

        data.saveStages();
        renderQuestionsList();
        setEditorStatus('✅ סדר הפריטים עודכן');
    }

    function deleteItem(idx) {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(editorState.activeCandleId);
        if (!stage || !Array.isArray(stage.items) || !stage.items[idx]) return;

        stage.items.splice(idx, 1);
        data.saveStages();
        renderCandleTabs();
        renderQuestionsList();
        setEditorStatus('🗑️ הפריט הוסר ונשמר', true);
    }

    function resetCurrentCandle() {
        const data = getData();
        if (!data) return;
        data.resetStage(editorState.activeCandleId);
        renderCandleTabs();
        renderQuestionsList();
        showToast(`↺ שלב ${editorState.activeCandleId} שוחזר לשאלות המקור!`);
    }

    function resetAllQuestions() {
        const data = getData();
        if (!data) return;
        data.resetAllStages();
        renderCandleTabs();
        renderQuestionsList();
        showToast('🔄 כל השאלות והשלבים שוחזרו למקור!');
    }

    // =========================================================================
    // 6. חשיפת window.QuestionEditor
    // =========================================================================
    window.QuestionEditor = {
        openModal,
        closeModal,
        switchTab,
        // לשונית 0: אירוע, מיתוג ומשתתפים (2–20 קבוצות או עד 250 יחידים)
        selectEventPreset,
        setParticipantModeUI,
        handleLogoFileSelect,
        clearCustomLogo,
        updateHouseField,
        addNewHouse,
        removeHouseRow,
        setQuickHouseCount,
        resetHousesDefault,
        saveEventBranding,

        // לשונית אשף AI (60 שניות)
        runAiGameWizard,
        applyWizardGameToEditor,
        clearAiWizardPreview,

        // לשונית 1: טייס אוטומטי, תזמונים וסאונד
        selectAutopilotPreset,
        saveTimings,
        resetTimings,

        // לשונית 2: עורך שאלות
        selectCandle,
        updateItemField,
        updateOptionText,
        setCorrectOption,
        addNewItem,
        moveItem,
        deleteItem,
        resetCurrentCandle,
        resetAllQuestions
    };
})();