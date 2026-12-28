/* ============================================================================
   אור האירוע / המרוץ לאור (מהדורת אולפן פרימיום v7.0.2 Pro – פעימה 5)
   קובץ עורך המשחק, צ׳אט מפיק AI (8 שלבים), קבוצות, טייס אוטומטי וסנכרון ענן:
   public/js/editor.js | חושף את האובייקט הגלובלי: window.QuestionEditor
   ============================================================================ */

(function () {
    'use strict';

    const TONE_LABELS = {
        balanced: '🎭 מיקס מאוזן',
        sarcastic: '😈 עוקצני ומצחיק',
        cynical: '😏 ציני-שנון',
        heartwarming: '💖 מחבר ומרגש',
        supportive: '🎉 מפרגן וחגיגי'
    };

    const editorState = {
        activeTab: 'timings', // 'event' | 'ai_wizard' | 'timings' | 'questions'
        activeCandleId: 1,
        draftLogoDataUrl: '',
        dirtyEventOrHouses: false,

        // מצב צ׳אט מפיק ה-AI (v7.0 – כל 8 השלבים)
        chatInitialized: false,
        chatLoading: false,
        buildingStages: false,
        chatTone: 'balanced',
        chatReady: false,
        chatMessages: [],
        chatQuickReplies: [],
        chatContext: {
            eventPreset: 'universal',
            eventTitle: '',
            eventSubtitle: '',
            honoreeName: '',
            participantMode: 'teams',
            toneStyle: 'balanced',
            teams: []
        },
        builtStages: null,
        builtMeta: null,
        statusTimer: null,
        cloudSaveTimer: null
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
            return;
        }
        const el = document.getElementById('appToast');
        if (!el) return;
        el.textContent = msg;
        el.classList.remove('hidden');
        setTimeout(() => el.classList.add('hidden'), 2600);
    }

    function setEditorStatus(msg, isWarn = false) {
        const el = document.getElementById('editorStatusMsg');
        if (!el) return;
        el.textContent = msg;
        el.className = isWarn ? 'text-xs font-black text-amber-700 shrink-0' : 'text-xs font-black text-emerald-700 shrink-0';

        if (editorState.statusTimer) clearTimeout(editorState.statusTimer);
        editorState.statusTimer = setTimeout(() => {
            if (el) {
                el.textContent = 'כל שינוי נשמר אוטומטית בדפדפן ובענן ☁️';
                el.className = 'text-xs font-black text-emerald-700 shrink-0';
            }
        }, 3000);
    }

    function syncCloudNow(showToastFlag = false) {
        if (editorState.cloudSaveTimer) {
            clearTimeout(editorState.cloudSaveTimer);
            editorState.cloudSaveTimer = null;
        }
        const app = getApp();
        if (app && typeof app.saveRoomContentToCloud === 'function') {
            return app.saveRoomContentToCloud({ showToast: showToastFlag });
        }
        return Promise.resolve({ ok: false, skipped: true });
    }

    function scheduleCloudContentSave() {
        if (editorState.cloudSaveTimer) {
            clearTimeout(editorState.cloudSaveTimer);
        }
        editorState.cloudSaveTimer = setTimeout(() => {
            editorState.cloudSaveTimer = null;
            syncCloudNow(false).then((res) => {
                if (res && res.ok) {
                    setEditorStatus('☁️ השינויים נשמרו בהצלחה בענן!');
                }
            });
        }, 1200);
    }

    // =========================================================================
    // 2. פתיחה, סגירה ומעבר בין 4 הלשוניות (אירוע / מפיק AI / תזמונים / שאלות)
    // =========================================================================
    function openModal(initialTab = 'timings') {
        const clickers = getClickers();
        if (clickers && typeof clickers.pauseForModal === 'function') {
            clickers.pauseForModal();
        }

        const modal = document.getElementById('settingsModal');
        if (modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
        }

        const validTabs = ['event', 'ai_wizard', 'timings', 'questions'];
        const targetTab = validTabs.includes(initialTab) ? initialTab : 'timings';
        switchTab(targetTab);
    }

    function closeModal() {
        const modal = document.getElementById('settingsModal');
        if (modal) {
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }

        if (editorState.cloudSaveTimer) {
            syncCloudNow(false);
        }

        if (editorState.dirtyEventOrHouses) {
            editorState.dirtyEventOrHouses = false;
            const clickers = getClickers();
            const app = getApp();
            if (clickers && typeof clickers.syncStateToServer === 'function') {
                clickers.syncStateToServer();
            }
            if (app) {
                if (typeof app.syncEventBrandingUI === 'function') app.syncEventBrandingUI();
                if (typeof app.renderScoreboard === 'function') app.renderScoreboard();
                if (typeof app.refreshCurrentView === 'function') app.refreshCurrentView(true);
            }
        }

        const clickers = getClickers();
        if (clickers && typeof clickers.resumeAfterModal === 'function') {
            clickers.resumeAfterModal();
        }
    }

    function switchTab(tabKey) {
        editorState.activeTab = tabKey;

        const tabs = {
            event: { panel: 'settingsTabEvent', btn: 'settingsTabBtnEvent' },
            ai_wizard: { panel: 'settingsTabAiWizard', btn: 'settingsTabBtnAiWizard' },
            timings: { panel: 'settingsTabTimings', btn: 'settingsTabBtnTimings' },
            questions: { panel: 'settingsTabQuestions', btn: 'settingsTabBtnQuestions' }
        };

        const activeBtnCls = 'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-black transition bg-amber-400 text-slate-950 shadow';
        const idleBtnCls = 'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-black transition bg-slate-200 text-slate-800 hover:bg-slate-300';

        Object.entries(tabs).forEach(([key, refs]) => {
            const panelEl = document.getElementById(refs.panel);
            const btnEl = document.getElementById(refs.btn);
            const isAct = key === tabKey;

            if (panelEl) {
                panelEl.classList.toggle('hidden', !isAct);
                if (key === 'questions') {
                    panelEl.classList.toggle('flex', isAct);
                }
            }
            if (btnEl) {
                btnEl.className = isAct ? activeBtnCls : idleBtnCls;
            }
        });

        if (tabKey === 'event') loadEventTab();
        else if (tabKey === 'ai_wizard') loadAiWizardTab();
        else if (tabKey === 'timings') loadTimingsTab();
        else if (tabKey === 'questions') loadQuestionsTab();
    }

    // =========================================================================
    // 3A. לשונית 0: סוג אירוע, תפאורה, מיתוג, לוגו ומשתתפים
    // =========================================================================
    function renderEventPresetsGrid() {
        const grid = document.getElementById('eventPresetsGrid');
        const data = getData();
        if (!grid || !data || typeof data.getEventPresets !== 'function') return;

        const presets = data.getEventPresets();
        const activeId = (data.getSettings().eventPreset) || 'universal';

        grid.innerHTML = presets.map((p) => {
            const isSelected = p.id === activeId;
            return `
                <button type="button" onclick="QuestionEditor.selectEventPreset('${escapeHtml(p.id)}')"
                        class="text-right p-3 rounded-2xl border-2 transition flex items-start gap-2.5 ${
                            isSelected
                                ? 'bg-amber-50 border-amber-400 shadow-md'
                                : 'bg-white hover:bg-slate-50 border-slate-200'
                        }">
                    <span class="text-2xl sm:text-3xl shrink-0">${p.icon}</span>
                    <div class="min-w-0 flex-1">
                        <div class="font-display font-black text-xs sm:text-sm ${isSelected ? 'text-amber-900' : 'text-slate-900'} leading-snug">
                            ${escapeHtml(p.shortLabel)}
                        </div>
                        <div class="text-[11px] font-bold text-slate-500 truncate mt-0.5">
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
        const app = getApp();
        if (!data || typeof data.applyEventPreset !== 'function') return;

        const branding = data.applyEventPreset(presetId, { applyDefaultTexts: true });
        editorState.dirtyEventOrHouses = true;

        renderEventPresetsGrid();
        populateEventBrandingInputs(branding);
        if (app && typeof app.syncEventBrandingUI === 'function') {
            app.syncEventBrandingUI();
        }
        if (audio) audio.playSfx('click');
        showToast(`${branding.preset.icon} נבחרה תפאורת "${branding.preset.shortLabel}"!`);
    }

    function populateEventBrandingInputs(branding) {
        if (!branding) return;
        const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
        setVal('settingEventTitle', branding.eventTitle);
        setVal('settingEventSubtitle', branding.eventSubtitle);
        setVal('settingHonoreeName', branding.honoreeName);
        setVal('settingStageUnitName', branding.stageUnitName);
        setVal('settingStageUnitPlural', branding.stageUnitPlural);

        const commEl = document.getElementById('settingCommercialMode');
        if (commEl) commEl.checked = Boolean(branding.commercialMode);

        editorState.draftLogoDataUrl = branding.customLogoDataUrl || '';
        updateLogoPreviewUI();
    }

    function updateLogoPreviewUI() {
        const img = document.getElementById('settingLogoPreview');
        const clearBtn = document.getElementById('settingLogoClearBtn');
        const hasLogo = Boolean(editorState.draftLogoDataUrl);
        if (img) {
            img.src = hasLogo ? editorState.draftLogoDataUrl : '';
            img.classList.toggle('hidden', !hasLogo);
        }
        if (clearBtn) {
            clearBtn.classList.toggle('hidden', !hasLogo);
        }
    }

    function handleLogoFileSelect(inputEl) {
        const file = inputEl && inputEl.files && inputEl.files[0];
        if (!file) return;
        if (file.size > 260000) {
            showToast('⚠️ קובץ הלוגו גדול מדי (עד 250KB). בחר תמונה קלה יותר.');
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            editorState.draftLogoDataUrl = String(reader.result || '');
            updateLogoPreviewUI();
            showToast('🖼️ הלוגו נטען! לחץ "💾 שמור שינויים" להחלה.');
        };
        reader.readAsDataURL(file);
    }

    function clearCustomLogo() {
        editorState.draftLogoDataUrl = '';
        const inp = document.getElementById('settingLogoFileInput');
        if (inp) inp.value = '';
        updateLogoPreviewUI();
    }

    function setParticipantModeUI(mode) {
        const data = getData();
        const audio = getAudio();
        if (!data || typeof data.setParticipantMode !== 'function') return;

        const nextMode = data.setParticipantMode(mode);
        editorState.dirtyEventOrHouses = true;
        renderParticipantModeSection(nextMode);
        renderHousesEditorList();
        if (audio) audio.playSfx('click');
    }

    function renderParticipantModeSection(modeOverride) {
        const data = getData();
        const isIndiv = modeOverride
            ? modeOverride === 'individuals'
            : Boolean(data && typeof data.isIndividualsMode === 'function' && data.isIndividualsMode());

        const btnTeams = document.getElementById('btnModeTeams');
        const btnIndiv = document.getElementById('btnModeIndividuals');
        const indivNotice = document.getElementById('individualsModeNotice');
        const teamsSec = document.getElementById('teamsEditorSection');

        if (btnTeams) {
            btnTeams.className = !isIndiv
                ? 'text-right p-3 rounded-2xl border-2 border-emerald-500 bg-emerald-50 shadow-sm transition space-y-0.5'
                : 'text-right p-3 rounded-2xl border-2 border-slate-300 bg-white hover:border-emerald-400 transition space-y-0.5';
        }
        if (btnIndiv) {
            btnIndiv.className = isIndiv
                ? 'text-right p-3 rounded-2xl border-2 border-sky-500 bg-sky-50 shadow-sm transition space-y-0.5'
                : 'text-right p-3 rounded-2xl border-2 border-slate-300 bg-white hover:border-sky-400 transition space-y-0.5';
        }
        if (indivNotice) indivNotice.classList.toggle('hidden', !isIndiv);
        if (teamsSec) teamsSec.classList.toggle('hidden', isIndiv);
    }

    function renderHousesEditorList() {
        const listEl = document.getElementById('eventHousesEditorList');
        const badgeEl = document.getElementById('eventHousesCountBadge');
        const data = getData();
        if (!listEl || !data) return;

        const houses = data.getHouses();
        const isIndiv = typeof data.isIndividualsMode === 'function' && data.isIndividualsMode();
        if (badgeEl) {
            badgeEl.textContent = isIndiv ? `${houses.length} משתתפים` : `${houses.length} קבוצות`;
        }

        const canRemove = houses.length > (data.MIN_HOUSES || 2);
        listEl.innerHTML = houses.map((h, idx) => `
            <div class="rounded-xl bg-white border border-slate-300 p-2.5 flex items-center gap-2 shadow-sm">
                <span class="text-xs font-black text-slate-500 w-5 text-center shrink-0">${idx + 1}</span>
                <input type="text" maxlength="4" value="${escapeHtml(h.icon)}"
                       onchange="QuestionEditor.updateHouseField(${h.id}, 'icon', this.value)"
                       title="אייקון / אימוג׳י"
                       class="w-10 px-1 py-1.5 rounded-lg bg-slate-100 border border-slate-300 text-center text-base focus:border-amber-500 focus:outline-none shrink-0">
                <input type="text" maxlength="32" value="${escapeHtml(h.name)}"
                       onchange="QuestionEditor.updateHouseField(${h.id}, 'name', this.value)"
                       placeholder="שם הקבוצה / הבית"
                       class="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-300 text-xs sm:text-sm font-bold text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none">
                <input type="color" value="${escapeHtml(h.color || '#f59e0b')}"
                       onchange="QuestionEditor.updateHouseField(${h.id}, 'color', this.value)"
                       title="צבע הקבוצה"
                       class="w-8 h-8 rounded-lg bg-transparent border border-slate-300 cursor-pointer shrink-0">
                <button type="button"
                        ${canRemove ? '' : 'disabled'}
                        onclick="QuestionEditor.removeHouseRow(${h.id})"
                        class="w-7 h-7 rounded-lg bg-slate-200 hover:bg-rose-600 disabled:opacity-30 text-slate-700 hover:text-white font-black text-xs shrink-0 transition"
                        title="הסר קבוצה">
                    ✕
                </button>
            </div>
        `).join('');
    }

    function updateHouseField(houseId, field, value) {
        const data = getData();
        if (!data || typeof data.updateHouse !== 'function') return;
        const patch = {};
        patch[field] = value;
        data.updateHouse(houseId, patch);
        editorState.dirtyEventOrHouses = true;
    }

    function addNewHouse() {
        const data = getData();
        const audio = getAudio();
        if (!data || typeof data.addHouse !== 'function') return;
        const added = data.addHouse();
        if (!added) {
            showToast(`⚠️ הגעת למקסימום הקבוצות (${data.MAX_HOUSES || 20})`);
            return;
        }
        editorState.dirtyEventOrHouses = true;
        renderHousesEditorList();
        if (audio) audio.playSfx('click');
    }

    function removeHouseRow(houseId) {
        const data = getData();
        if (!data || typeof data.removeHouse !== 'function') return;
        if (data.removeHouse(houseId)) {
            editorState.dirtyEventOrHouses = true;
            renderHousesEditorList();
        }
    }

    function setQuickHouseCount(count) {
        const data = getData();
        const audio = getAudio();
        if (!data || typeof data.setHouseCount !== 'function') return;
        data.setHouseCount(count);
        editorState.dirtyEventOrHouses = true;
        renderHousesEditorList();
        if (audio) audio.playSfx('click');
    }

    function resetHousesDefault() {
        const data = getData();
        if (!data || typeof data.resetHousesToDefault !== 'function') return;
        data.resetHousesToDefault();
        editorState.dirtyEventOrHouses = true;
        renderHousesEditorList();
        showToast('↺ הקבוצות אופסו לברירת המחדל');
    }

    function loadEventTab() {
        const data = getData();
        if (!data) return;
        renderEventPresetsGrid();
        populateEventBrandingInputs(data.getEventBranding());
        renderParticipantModeSection();
        renderHousesEditorList();
    }

    function saveEventBranding() {
        const data = getData();
        const clickers = getClickers();
        const app = getApp();
        const audio = getAudio();
        if (!data) return;

        const getVal = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
        const commEl = document.getElementById('settingCommercialMode');

        data.saveSettings({
            eventTitle: getVal('settingEventTitle') || undefined,
            eventSubtitle: getVal('settingEventSubtitle') || undefined,
            honoreeName: getVal('settingHonoreeName') || undefined,
            stageUnitName: getVal('settingStageUnitName') || undefined,
            stageUnitPlural: getVal('settingStageUnitPlural') || undefined,
            customLogoDataUrl: editorState.draftLogoDataUrl,
            commercialMode: commEl ? commEl.checked : true
        });

        editorState.dirtyEventOrHouses = false;
        if (clickers && typeof clickers.syncStateToServer === 'function') {
            clickers.syncStateToServer();
        }
        if (app) {
            if (typeof app.syncEventBrandingUI === 'function') app.syncEventBrandingUI();
            if (typeof app.renderScoreboard === 'function') app.renderScoreboard();
            if (typeof app.refreshCurrentView === 'function') app.refreshCurrentView(true);
        }
        if (audio) audio.playSfx('bonus');
        syncCloudNow(false);
        showToast('💾 הגדרות האירוע והקבוצות נשמרו וסונכרנו לענן! ☁️');
    }

    // =========================================================================
    // 3B. לשונית צ׳אט מפיק ה-AI החכם (v7.0 – מראיין ובונה את כל 8 השלבים!)
    // =========================================================================
    function syncAiToneChipsUI() {
        document.querySelectorAll('#aiToneChipsBar [data-ai-tone]').forEach((btn) => {
            const isSel = btn.getAttribute('data-ai-tone') === editorState.chatTone;
            btn.classList.toggle('is-selected', isSel);
        });
    }

    function selectAiTone(toneId) {
        if (!TONE_LABELS[toneId]) return;
        editorState.chatTone = toneId;
        editorState.chatContext.toneStyle = toneId;
        syncAiToneChipsUI();
        renderAiChatContextBadges();
        const audio = getAudio();
        if (audio) audio.playSfx('click');
    }

    function renderAiChatContextBadges() {
        const el = document.getElementById('aiChatContextBadges');
        if (!el) return;

        const data = getData();
        const ctx = editorState.chatContext || {};
        const presets = data && data.EVENT_PRESETS ? data.EVENT_PRESETS : {};
        const presetObj = presets[ctx.eventPreset] || presets.universal || { icon: '✨', shortLabel: 'אוניברסלי' };

        const badges = [
            `<span class="px-2.5 py-1 rounded-full bg-blue-100 border border-blue-300 text-blue-900">${presetObj.icon} תפאורה: ${escapeHtml(presetObj.shortLabel)}</span>`,
            `<span class="px-2.5 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-900">${escapeHtml(TONE_LABELS[editorState.chatTone] || TONE_LABELS.balanced)}</span>`
        ];

        if (ctx.honoreeName) {
            badges.push(`<span class="px-2.5 py-1 rounded-full bg-purple-100 border border-purple-300 text-purple-900">🌟 כוכב הערב: ${escapeHtml(ctx.honoreeName)}</span>`);
        }
        if (Array.isArray(ctx.teams) && ctx.teams.length > 0) {
            badges.push(`<span class="px-2.5 py-1 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-900">👥 ${ctx.teams.length} קבוצות/שמות</span>`);
        }
        if (editorState.chatReady) {
            badges.push('<span class="px-2.5 py-1 rounded-full bg-emerald-600 text-white">✅ מוכן להפקת כל 8 השלבים!</span>');
        }

        el.innerHTML = badges.join('');
    }

    function renderAiChatMessages() {
        const box = document.getElementById('aiChatMessages');
        if (!box) return;

        box.innerHTML = editorState.chatMessages.map((msg) => {
            const isUser = msg.role === 'user';
            return `
                <div class="ai-msg-row ${isUser ? 'is-user' : 'is-bot'}">
                    <div class="ai-msg-avatar">${isUser ? '👤' : '🤖'}</div>
                    <div class="ai-msg-bubble">${escapeHtml(msg.text)}</div>
                </div>
            `;
        }).join('');

        box.scrollTop = box.scrollHeight;
    }

    function renderAiQuickReplies() {
        const wrap = document.getElementById('aiChatQuickReplies');
        if (!wrap) return;

        const list = Array.isArray(editorState.chatQuickReplies) ? editorState.chatQuickReplies.filter(Boolean) : [];
        if (list.length === 0 || editorState.chatLoading || editorState.buildingStages) {
            wrap.classList.add('hidden');
            wrap.innerHTML = '';
            return;
        }

        wrap.classList.remove('hidden');
        wrap.innerHTML = list.map((txt) => `
            <button type="button" onclick="QuestionEditor.useQuickReply('${escapeHtml(txt).replace(/'/g, '&#39;')}')"
                    class="px-3 py-1 rounded-full bg-blue-50 hover:bg-blue-100 border border-blue-300 text-blue-900 text-xs font-black transition">
                ${escapeHtml(txt)}
            </button>
        `).join('');
    }

    function setAiTypingUI(isTyping) {
        const typingEl = document.getElementById('aiChatTyping');
        const sendBtn = document.getElementById('btnSendAiChat');
        if (typingEl) typingEl.classList.toggle('hidden', !isTyping);
        if (sendBtn) {
            sendBtn.disabled = isTyping;
            sendBtn.textContent = isTyping ? '...' : 'שלח ⬅️';
        }
        const msgBox = document.getElementById('aiChatMessages');
        if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;
    }

    function loadAiWizardTab() {
        const data = getData();
        if (!editorState.chatInitialized) {
            editorState.chatInitialized = true;
            const b = data && typeof data.getEventBranding === 'function' ? data.getEventBranding() : null;
            editorState.chatContext = {
                eventPreset: (b && b.eventPreset) || 'universal',
                eventTitle: (b && b.eventTitle) || '',
                eventSubtitle: (b && b.eventSubtitle) || '',
                honoreeName: (b && b.honoreeName && b.honoreeName !== 'כוכב הערב') ? b.honoreeName : '',
                participantMode: (data && typeof data.isIndividualsMode === 'function' && data.isIndividualsMode()) ? 'individuals' : 'teams',
                toneStyle: editorState.chatTone,
                teams: []
            };
            editorState.chatMessages = [{
                role: 'bot',
                text: 'היי! אני מפיק האירוע האישי שלך 🎬\nספר לי בקצרה: איזה אירוע חוגגים ולכבוד מי? (למשל: יום הולדת 50 לאבא, שבע ברכות ליוסי וריקי, שבת גיבוש, או ערב משפחתי)'
            }];
            editorState.chatQuickReplies = ['🎂 יום הולדת משפחתי', '🥂 שבע ברכות', '🏆 שבת גיבוש / צוות', '🕎 מסיבת חנוכה'];
            editorState.chatReady = false;
        }

        syncAiToneChipsUI();
        renderAiChatContextBadges();
        renderAiChatMessages();
        renderAiQuickReplies();
        renderAiWizardPreview();
    }

    function resetAiChat() {
        editorState.chatInitialized = false;
        editorState.chatReady = false;
        editorState.builtStages = null;
        editorState.builtMeta = null;
        const statusEl = document.getElementById('aiWizardStatusMsg');
        if (statusEl) {
            statusEl.textContent = 'ספר למפיק כמה פרטים בצ׳אט, בחר סגנון ולחץ ליצירת כל 8 השלבים!';
            statusEl.className = 'text-xs font-black text-amber-900';
        }
        loadAiWizardTab();
        showToast('🔄 התחלנו שיחת הפקה חדשה!');
    }

    function useQuickReply(text) {
        const clean = String(text || '').trim();
        if (!clean) return;
        if (clean.includes('צור עכשיו') || clean.includes('8 השלבים')) {
            buildFull8StagesFromChat();
            return;
        }
        const inp = document.getElementById('aiChatInput');
        if (inp) inp.value = clean;
        sendAiChatMessage();
    }

    async function sendAiChatMessage(event) {
        if (event) event.preventDefault();
        if (editorState.chatLoading || editorState.buildingStages) return;

        const inp = document.getElementById('aiChatInput');
        const text = (inp ? inp.value : '').trim();
        if (!text) return;

        if (inp) inp.value = '';
        editorState.chatMessages.push({ role: 'user', text });
        editorState.chatLoading = true;
        renderAiChatMessages();
        renderAiQuickReplies();
        setAiTypingUI(true);

        try {
            const res = await fetch('/api/ai/chat-interview', {
                method: 'POST',
                headers: (() => { const h = { 'Content-Type': 'application/json' }; try { const t = localStorage.getItem('or_haerua_auth_token_v5'); if (t) h.Authorization = 'Bearer ' + t; } catch (e) {} return h; })(),
                body: JSON.stringify({
                    messages: editorState.chatMessages,
                    context: Object.assign({}, editorState.chatContext, { toneStyle: editorState.chatTone })
                })
            });
            const json = await res.json();
            if (!res.ok || !json || !json.ok) {
                throw new Error((json && json.error) || 'שגיאה בתקשורת עם מפיק ה-AI');
            }

            if (json.extracted && typeof json.extracted === 'object') {
                editorState.chatContext = Object.assign({}, editorState.chatContext, json.extracted);
                if (json.extracted.toneStyle && TONE_LABELS[json.extracted.toneStyle]) {
                    editorState.chatTone = json.extracted.toneStyle;
                    syncAiToneChipsUI();
                }
            }

            editorState.chatReady = Boolean(json.readyToBuild);
            editorState.chatQuickReplies = Array.isArray(json.suggestedReplies) ? json.suggestedReplies : [];
            editorState.chatMessages.push({
                role: 'bot',
                text: String(json.reply || 'מעולה! ספר לי עוד פרט אחד או לחץ למטה להפקת כל 8 השלבים.')
            });

            if (editorState.chatReady) {
                const statusEl = document.getElementById('aiWizardStatusMsg');
                if (statusEl) {
                    statusEl.textContent = '🔥 יש לנו חומר מעולה! בחר סגנון ולחץ עכשיו על "✨ צור את כל 8 השלבים!"';
                    statusEl.className = 'text-xs font-black text-emerald-800';
                }
            }
        } catch (err) {
            editorState.chatMessages.push({
                role: 'bot',
                text: `⚠️ הייתה הפרעה קטנה בתקשורת (${err.message}). אפשר לנסות לשלוח שוב או ללחוץ ישירות על כפתור יצירת 8 השלבים למטה.`
            });
        } finally {
            editorState.chatLoading = false;
            setAiTypingUI(false);
            renderAiChatContextBadges();
            renderAiChatMessages();
            renderAiQuickReplies();
        }
    }

    function clearAiWizardPreview() {
        editorState.builtStages = null;
        editorState.builtMeta = null;
        renderAiWizardPreview();
    }

    function renderAiWizardPreview() {
        const box = document.getElementById('aiWizardPreviewBox');
        if (!box) return;

        if (!editorState.builtStages) {
            box.classList.add('hidden');
            box.innerHTML = '';
            return;
        }

        const st = editorState.builtStages;
        const meta = editorState.builtMeta || {};
        const isGemini = meta.source === 'gemini_ai';
        const toneLabel = TONE_LABELS[meta.toneStyle || editorState.chatTone] || TONE_LABELS.balanced;

        const stageCards = [1, 2, 3, 4, 5, 6, 7, 8].map((num) => {
            const s = st[`stage${num}`];
            if (!s) return '';
            const count = num === 8
                ? (Array.isArray(s.choices) ? `${s.choices.length} בחירות גמר` : 'גמר ופודיום')
                : `${Array.isArray(s.items) ? s.items.length : 0} פריטים`;
            const sample = num === 8
                ? (s.choices && s.choices[0] ? `${s.choices[0].icon} ${s.choices[0].title}` : '')
                : (s.items && s.items[0] ? (s.items[0].title || s.items[0].question || s.items[0].text || '') : '');

            return `
                <div class="ai-stage-preview-card space-y-1">
                    <div class="flex items-center justify-between gap-1">
                        <span class="font-display font-black text-xs text-blue-800">שלב ${num}: ${escapeHtml(s.title || '')}</span>
                        <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-black shrink-0">${escapeHtml(count)}</span>
                    </div>
                    <div class="text-[11px] font-bold text-slate-600 line-clamp-2">${escapeHtml(sample)}</div>
                </div>
            `;
        }).join('');

        box.classList.remove('hidden');
        box.innerHTML = `
            <div class="rounded-2xl bg-emerald-50 border-2 border-emerald-400 p-4 space-y-3.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                        <span class="text-2xl">🎬✨</span>
                        <div>
                            <div class="font-display font-black text-sm sm:text-base text-emerald-950">
                                תוכנית מלאה של כל 8 השלבים מוכנה להטמעה!
                            </div>
                            <div class="text-[11px] font-bold text-emerald-800">
                                סגנון: ${escapeHtml(toneLabel)} • נשמר אוטומטית בענן וזמין מכל מחשב ☁️
                            </div>
                        </div>
                    </div>
                    <span class="px-2.5 py-1 rounded-full text-[11px] font-black ${
                        isGemini
                            ? 'bg-fuchsia-100 border border-fuchsia-400 text-fuchsia-900'
                            : 'bg-sky-100 border border-sky-400 text-sky-900'
                    }">
                        ${isGemini ? '🤖 נוצר ע״י Gemini AI' : '⚡ תבנית חכמה מיידית'}
                    </span>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    ${stageCards}
                </div>

                <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-emerald-200">
                    <input id="aiRefineInput" type="text" placeholder="רוצה לשנות משהו? (למשל: תעשה את שלב 2 יותר עוקצני, או תוסיף שאלה על דוד משה...)"
                           onkeydown="if(event.key==='Enter'){event.preventDefault(); QuestionEditor.refineBuiltGameFromInput();}"
                           class="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-white border border-emerald-300 text-xs font-bold text-slate-900 focus:outline-none focus:border-blue-500">
                    <button type="button" onclick="QuestionEditor.refineBuiltGameFromInput()"
                            class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black transition shrink-0">
                        ✨ שדרג לפי בקשה
                    </button>
                </div>

                <div class="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <button type="button" onclick="QuestionEditor.clearAiWizardPreview()"
                            class="pro-action-btn px-3 py-2 text-xs">
                        ✕ נקה
                    </button>
                    <button type="button" onclick="QuestionEditor.applyFull8StagesToGame('append', false)"
                            class="px-3.5 py-2 rounded-xl bg-sky-100 hover:bg-sky-200 border border-sky-400 text-sky-900 text-xs font-black transition">
                        ➕ הוסף לקיימות
                    </button>
                    <button type="button" onclick="QuestionEditor.applyFull8StagesToGame('replace', false)"
                            class="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-emerald-500 text-emerald-900 text-xs sm:text-sm font-black transition">
                        📝 הטמע וערוך שאלות
                    </button>
                    <button type="button" onclick="QuestionEditor.applyFull8StagesToGame('replace', true)"
                            class="pro-cta-primary gold-sheen px-5 py-2 text-xs sm:text-sm">
                        🚀 סגור והתחל לשחק עכשיו!
                    </button>
                </div>
            </div>
        `;
    }

    async function buildFull8StagesFromChat(refinementRequest = '') {
        if (editorState.buildingStages) return;
        const data = getData();
        const audio = getAudio();
        const btn = document.getElementById('btnBuildFull8Stages');
        const statusEl = document.getElementById('aiWizardStatusMsg');

        const chatInp = document.getElementById('aiChatInput');
        if (chatInp && chatInp.value.trim()) {
            editorState.chatMessages.push({ role: 'user', text: chatInp.value.trim() });
            chatInp.value = '';
            renderAiChatMessages();
        }

        const houses = data ? data.getHouses().map((h) => ({ id: h.id, name: h.name, shortName: h.shortName })) : [];

        editorState.buildingStages = true;
        if (btn) {
            btn.disabled = true;
            btn.textContent = '⏳ בונה את כל 8 השלבים...';
        }
        if (statusEl) {
            statusEl.textContent = '🤖 מפיק ה-AI כותב עכשיו את כל 8 השלבים, התשובות, התעודות והמשימות (10–20 שנ׳)...';
            statusEl.className = 'text-xs font-black text-blue-800';
        }

        try {
            const res = await fetch('/api/ai/build-full-game', {
                method: 'POST',
                headers: (() => { const h = { 'Content-Type': 'application/json' }; try { const t = localStorage.getItem('or_haerua_auth_token_v5'); if (t) h.Authorization = 'Bearer ' + t; } catch (e) {} return h; })(),
                body: JSON.stringify({
                    messages: editorState.chatMessages,
                    context: Object.assign({}, editorState.chatContext, { toneStyle: editorState.chatTone }),
                    toneStyle: editorState.chatTone,
                    refinementRequest: String(refinementRequest || '').trim(),
                    houses
                })
            });
            const json = await res.json();
            if (!res.ok || !json || !json.ok || !json.stages) {
                throw new Error((json && json.error) || 'שגיאה בבניית המשחק');
            }

            editorState.builtStages = json.stages;
            editorState.builtMeta = {
                source: json.source || 'smart_template',
                toneStyle: json.toneStyle || editorState.chatTone
            };
            renderAiWizardPreview();

            // גלילה אוטומטית חלקה אל תצוגת 8 השלבים שנוצרו
            setTimeout(() => {
                const previewEl = document.getElementById('aiWizardPreviewBox');
                if (previewEl && typeof previewEl.scrollIntoView === 'function') {
                    previewEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            }, 80);

            if (audio) audio.playSfx('bonus');
            if (statusEl) {
                statusEl.textContent = '✅ כל 8 השלבים מוכנים! לחץ למטה להטמעה והתחלת המשחק.';
                statusEl.className = 'text-xs font-black text-emerald-800';
            }
            showToast('🎬 כל 8 השלבים נוצרו בהצלחה!');
        } catch (err) {
            if (statusEl) {
                statusEl.textContent = `⚠️ שגיאה זמנית בהפקה (${err.message}). נסה שוב בעוד רגע.`;
                statusEl.className = 'text-xs font-black text-rose-700';
            }
            showToast('⚠️ שגיאה זמנית במחולל ה-AI');
        } finally {
            editorState.buildingStages = false;
            if (btn) {
                btn.disabled = false;
                btn.textContent = '✨ צור עכשיו את כל 8 השלבים!';
            }
        }
    }

    function refineBuiltGameFromInput() {
        const inp = document.getElementById('aiRefineInput');
        const txt = (inp ? inp.value : '').trim();
        if (!txt) {
            showToast('✏️ כתוב מה תרצה לשנות או לחדד');
            return;
        }
        editorState.chatMessages.push({ role: 'user', text: `בקשת שינוי למשחק: ${txt}` });
        renderAiChatMessages();
        buildFull8StagesFromChat(txt);
    }

    function applyFull8StagesToGame(mode = 'replace', closeAndPlay = false) {
        const data = getData();
        const audio = getAudio();
        const clickers = getClickers();
        const app = getApp();
        const stages = editorState.builtStages;
        const ctx = editorState.chatContext || {};
        if (!data || !stages) { showToast('שגיאה בטעינת נתוני המשחק - נא לרענן (Ctrl+Shift+R)'); return; }

        const isReplace = mode !== 'append';

        if (ctx.eventPreset && typeof data.applyEventPreset === 'function') {
            data.applyEventPreset(ctx.eventPreset, {
                applyDefaultTexts: !Boolean(data.getSettings && data.getSettings().eventTitle && !ctx.eventTitle),
                eventTitle: ctx.eventTitle || undefined,
                eventSubtitle: ctx.eventSubtitle || undefined,
                honoreeName: ctx.honoreeName || undefined
            });
        } else if (ctx.eventTitle || ctx.honoreeName) {
            const patch = {};
            if (ctx.eventTitle) patch.eventTitle = ctx.eventTitle;
            if (ctx.eventSubtitle) patch.eventSubtitle = ctx.eventSubtitle;
            if (ctx.honoreeName) patch.honoreeName = ctx.honoreeName;
            data.saveSettings(patch);
        }

        if (isReplace && ctx.participantMode !== 'individuals' && Array.isArray(ctx.teams) && ctx.teams.length >= 2 && typeof data.setHouseCount === 'function') {
            const count = Math.max(data.MIN_HOUSES || 2, Math.min(data.MAX_HOUSES || 20, ctx.teams.length));
            data.setHouseCount(count);
            const housesNow = data.getHouses();
            for (let i = 0; i < count && i < housesNow.length; i++) {
                const tName = String(ctx.teams[i] || '').trim();
                if (tName) {
                    data.updateHouse(housesNow[i].id, { name: tName, shortName: tName.slice(0, 15) });
                }
            }
        }

        if (typeof data.applyFull8StageGame === 'function') {
            data.applyFull8StageGame(stages, isReplace ? 'replace' : 'append');
        }

        editorState.dirtyEventOrHouses = false;
        syncCloudNow(false);

        if (clickers) {
            if (typeof clickers.syncStateToServer === 'function') clickers.syncStateToServer();
            if (typeof clickers.precacheRoomNamesIfNeeded === 'function') clickers.precacheRoomNamesIfNeeded(true);
        }
        if (app) {
            if (typeof app.syncEventBrandingUI === 'function') app.syncEventBrandingUI();
            if (typeof app.renderScoreboard === 'function') app.renderScoreboard();
            if (typeof app.refreshCurrentView === 'function') app.refreshCurrentView(true);
        }
        if (audio) audio.playSfx('victory');

        if (closeAndPlay) {
            closeModal();
            const gate = document.getElementById('studioStartGate');
            if (gate && !gate.classList.contains('hidden') && app && typeof app.startStudioBroadcast === 'function') {
                app.startStudioBroadcast(false, 'home', { silent: true });
            }
            showToast('🚀 כל 8 השלבים הוטמעו ונשמרו בענן — מוכנים לשחק!');
            return;
        }

        editorState.activeCandleId = 1;
        switchTab('questions');
        showToast(isReplace
            ? '🎉 כל 8 השלבים הוטמעו ונשמרו בענן! ניתן לערוך כל שאלה בחופשיות'
            : '➕ התוכן החדש נוסף ונשמר בענן בהצלחה!');
    }

    // =========================================================================
    // 4. לשונית 1: טייס אוטומטי, תזמונים, טלפון, PIN ומיקסר ווליום
    // =========================================================================
    function syncAutopilotPresetButtonsUI(activePresetId) {
        const activeId = String(activePresetId || 'energetic');
        document.querySelectorAll('#autopilotPresetsGrid [data-autopilot-preset]').forEach((btn) => {
            const key = btn.getAttribute('data-autopilot-preset');
            const isSelected = key === activeId;
            btn.className = isSelected
                ? 'text-right p-3 rounded-2xl border-2 border-amber-500 bg-amber-50 shadow-sm transition space-y-1'
                : 'text-right p-3 rounded-2xl border-2 border-slate-300 bg-white hover:border-emerald-400 transition space-y-1';
        });
    }

    function selectAutopilotPreset(presetId) {
        const data = getData();
        const audio = getAudio();
        if (!data || typeof data.applyAutopilotPreset !== 'function') return;

        data.applyAutopilotPreset(presetId);
        loadTimingsTab();
        if (audio) audio.playSfx('click');
        showToast('✈️ פרופיל הטייס האוטומטי עודכן!');
    }

    function loadTimingsTab() {
        const data = getData();
        const audio = getAudio();
        if (!data) return;

        const s = data.getSettings();
        const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
        const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = Boolean(v); };

        setVal('settingReadDelay', s.readDelaySec);
        setVal('settingAnswerTime', s.answerDurationSec);
        setVal('settingRevealTime', s.revealDurationSec);
        setVal('settingStageSummaryAutoSec', s.stageSummaryAutoSec ?? 10);
        setVal('settingPhoneNumber', s.phoneNumber || '077-532-9536');
        setVal('settingPhoneExt', s.phoneExt || '7');
        setVal('settingFamilyPin', s.familyPin || '2026');
        setVal('settingAnimSpeed', s.animSpeed || 'normal');
        setVal('settingMeetFallbackUrl', s.meetFallbackUrl || '');

        const bgmPct = Math.round((Number(s.bgmVolume ?? 0.35)) * 100);
        const hostPct = Math.round((Number(s.hostVolume ?? 1.0)) * 100);
        setVal('settingBgmVolume', bgmPct);
        setVal('settingHostVolume', hostPct);
        const bgmLbl = document.getElementById('settingBgmVolumeVal');
        const hostLbl = document.getElementById('settingHostVolumeVal');
        if (bgmLbl) bgmLbl.textContent = `${bgmPct}%`;
        if (hostLbl) hostLbl.textContent = `${hostPct}%`;

        setChk('settingAutoFlow', s.autoFlow);
        setChk('settingAutoAdvanceStages', s.autoAdvanceStages);
        setChk('settingGiantWinner', s.giantWinnerEnabled);
        setChk('settingHostVoice', s.hostVoiceEnabled);
        setChk('settingAutoBuzzer', s.autoBuzzer);
        setChk('settingSmartTimers', s.smartTimersEnabled);
        setChk('settingHouseVoices', s.houseVoicesEnabled);
        setChk('settingAiRoasts', s.aiRoastsEnabled);
        setChk('settingStageBumper', s.stageBumperEnabled);

        const hybridChk = document.getElementById('settingHybridAiHost');
        if (hybridChk && audio && typeof audio.isHybridAiHostEnabled === 'function') {
            hybridChk.checked = audio.isHybridAiHostEnabled();
        }

        syncAutopilotPresetButtonsUI(s.autopilotPreset || 'energetic');
    }

    function saveTimings() {
        const data = getData();
        const audio = getAudio();
        const clickers = getClickers();
        const app = getApp();
        if (!data) return;

        const numVal = (id, fb) => { const el = document.getElementById(id); return el ? Number(el.value) : fb; };
        const strVal = (id, fb) => { const el = document.getElementById(id); return el ? el.value.trim() : fb; };
        const chkVal = (id, fb) => { const el = document.getElementById(id); return el ? el.checked : fb; };

        const bgmVol = Math.max(5, Math.min(100, numVal('settingBgmVolume', 35))) / 100;
        const hostVol = Math.max(10, Math.min(100, numVal('settingHostVolume', 100))) / 100;
        const hostOn = chkVal('settingHostVoice', true);

        data.saveSettings({
            readDelaySec: numVal('settingReadDelay', 8),
            answerDurationSec: numVal('settingAnswerTime', 10),
            revealDurationSec: numVal('settingRevealTime', 4),
            stageSummaryAutoSec: numVal('settingStageSummaryAutoSec', 10),
            phoneNumber: strVal('settingPhoneNumber', '077-532-9536'),
            phoneExt: strVal('settingPhoneExt', '7'),
            familyPin: strVal('settingFamilyPin', '2026'),
            animSpeed: strVal('settingAnimSpeed', 'normal'),
            meetFallbackUrl: strVal('settingMeetFallbackUrl', ''),
            bgmVolume: bgmVol,
            hostVolume: hostVol,
            autoFlow: chkVal('settingAutoFlow', true),
            autoAdvanceStages: chkVal('settingAutoAdvanceStages', true),
            giantWinnerEnabled: chkVal('settingGiantWinner', true),
            hostVoiceEnabled: hostOn,
            autoBuzzer: chkVal('settingAutoBuzzer', true),
            smartTimersEnabled: chkVal('settingSmartTimers', true),
            houseVoicesEnabled: chkVal('settingHouseVoices', true),
            aiRoastsEnabled: chkVal('settingAiRoasts', true),
            stageBumperEnabled: chkVal('settingStageBumper', true)
        });

        if (audio) {
            if (typeof audio.setBgmVolume === 'function') audio.setBgmVolume(bgmVol);
            if (typeof audio.setHostVolume === 'function') audio.setHostVolume(hostVol);
            if (typeof audio.setHostVoiceEnabled === 'function') audio.setHostVoiceEnabled(hostOn);
            if (typeof audio.setHybridAiHostEnabled === 'function') {
                audio.setHybridAiHostEnabled(chkVal('settingHybridAiHost', true));
            }
            audio.playSfx('bonus');
        }
        if (clickers && typeof clickers.syncStateToServer === 'function') {
            clickers.syncStateToServer();
        }
        if (app) {
            if (typeof app.syncPhoneDisplays === 'function') app.syncPhoneDisplays();
            if (typeof app.syncDrawerTogglesUI === 'function') app.syncDrawerTogglesUI();
        }

        showToast('💾 הגדרות הטייס האוטומטי והסאונד נשמרו!');
    }

    function resetTimings() {
        const data = getData();
        if (!data || typeof data.resetSettings !== 'function') return;
        data.resetSettings();
        loadTimingsTab();
        showToast('↺ התזמונים אופסו לברירת המחדל');
    }

    // =========================================================================
    // 5. לשונית 2: עורך שאלות לכל 8 השלבים (כולל שלב 8 – בחירת הגמר!)
    // =========================================================================
    function renderCandleTabs() {
        const wrap = document.getElementById('editorCandleTabs');
        const data = getData();
        if (!wrap || !data) return;

        const stages = data.getStages();
        const branding = typeof data.getEventBranding === 'function' ? data.getEventBranding() : { stageUnitName: 'שלב' };
        const unitName = branding.stageUnitName || 'שלב';

        wrap.innerHTML = stages.map((st) => {
            const active = Number(st.id) === Number(editorState.activeCandleId);
            const count = st.type === 'noa'
                ? (Array.isArray(st.choices) ? st.choices.length : 2)
                : (Array.isArray(st.items) ? st.items.length : 0);
            return `
                <button type="button" onclick="QuestionEditor.selectCandle(${st.id})"
                        class="px-2.5 py-1.5 rounded-xl text-xs font-black transition ${
                            active
                                ? 'bg-amber-400 text-slate-950 shadow'
                                : 'bg-slate-200 hover:bg-slate-300 text-slate-800 border border-slate-300'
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

    function loadQuestionsTab() {
        renderCandleTabs();
        renderQuestionsList();
    }

    function renderQuestionsList() {
        const listEl = document.getElementById('editorItemsList');
        const data = getData();
        if (!listEl || !data) return;

        const stage = data.getStage(editorState.activeCandleId);
        if (!stage) {
            listEl.innerHTML = '';
            return;
        }

        // שלב 8: בחירת הגמר (בונוס + 2 אפשרויות בחירה)
        if (stage.type === 'noa') {
            const choices = Array.isArray(stage.choices) && stage.choices.length >= 2
                ? stage.choices
                : [
                    { id: 'finale_sweet', icon: '🍰', title: 'מתוק וחגיגי לכולם!', subtitle: 'בונוס מתנה לכל המשתתפים!' },
                    { id: 'finale_cheer', icon: '🎵', title: 'שיר ומחיאות כפיים!', subtitle: 'בונוס מתנה לכל המשתתפים!' }
                ];
            const bonus = Number(stage.bonusPoints || 15);

            listEl.innerHTML = `
                <div class="rounded-2xl bg-amber-50 border-2 border-amber-400 p-4 space-y-4 shadow-sm">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <div class="font-display font-black text-base text-amber-950">👑 עריכת שלב 8 — בחירת הגמר</div>
                            <div class="text-xs font-bold text-amber-800">שתי האפשרויות הגדולות על המסך לפני טקס פודיום האלופים</div>
                        </div>
                        <div class="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-amber-300">
                            <span class="text-xs font-black text-slate-700">נקודות מתנה לכולם:</span>
                            <input type="number" min="5" max="100" value="${bonus}"
                                   oninput="QuestionEditor.updateStage8Bonus(this.value)"
                                   class="w-16 px-2 py-1 rounded-lg bg-slate-50 border border-slate-300 text-center text-sm font-black text-emerald-700">
                        </div>
                    </div>

                    <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                        ${choices.slice(0, 2).map((ch, cIdx) => `
                            <div class="rounded-2xl bg-white border border-slate-300 p-3.5 space-y-2.5 shadow-sm">
                                <div class="font-display font-black text-xs text-blue-800">אפשרות גמר #${cIdx + 1}</div>
                                <div class="flex items-center gap-2">
                                    <input type="text" maxlength="4" value="${escapeHtml(ch.icon || '🎁')}"
                                           oninput="QuestionEditor.updateStage8Choice(${cIdx}, 'icon', this.value)"
                                           class="w-12 px-2 py-2 rounded-xl bg-slate-50 border border-slate-300 text-center text-xl">
                                    <input type="text" maxlength="45" value="${escapeHtml(ch.title || '')}"
                                           oninput="QuestionEditor.updateStage8Choice(${cIdx}, 'title', this.value)"
                                           placeholder="כותרת הכפתור"
                                           class="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-sm font-black text-slate-900">
                                </div>
                                <input type="text" maxlength="80" value="${escapeHtml(ch.subtitle || '')}"
                                       oninput="QuestionEditor.updateStage8Choice(${cIdx}, 'subtitle', this.value)"
                                       placeholder="תיאור קצר מתחת לכותרת"
                                       class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-bold text-slate-700">
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;
            return;
        }

        const items = Array.isArray(stage.items) ? stage.items : [];
        if (items.length === 0) {
            listEl.innerHTML = `
                <div class="rounded-2xl bg-slate-100 border border-slate-300 p-8 text-center space-y-3">
                    <div class="text-4xl">📝</div>
                    <div class="font-display font-black text-lg text-slate-800">אין עדיין פריטים בשלב זה</div>
                    <button type="button" onclick="QuestionEditor.addNewItem()"
                            class="px-4 py-2 rounded-xl bg-emerald-600 text-white font-black text-sm">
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
                            class="w-7 h-7 rounded-lg bg-slate-200 hover:bg-slate-300 disabled:opacity-30 text-xs font-black transition" title="הזז למעלה">⬆️</button>
                    <button type="button" onclick="QuestionEditor.moveItem(${idx}, 1)" ${idx === items.length - 1 ? 'disabled' : ''}
                            class="w-7 h-7 rounded-lg bg-slate-200 hover:bg-slate-300 disabled:opacity-30 text-xs font-black transition" title="הזז למטה">⬇️</button>
                    <button type="button" onclick="QuestionEditor.deleteItem(${idx})"
                            class="w-7 h-7 rounded-lg bg-rose-100 hover:bg-rose-600 text-rose-700 hover:text-white text-xs font-black transition" title="מחק פריט">🗑️</button>
                </div>
            `;

            if (stage.type === 'buzzer') {
                return `
                    <div class="rounded-2xl bg-white border border-rose-300 p-4 space-y-3 shadow-sm">
                        <div class="flex items-center justify-between gap-2">
                            <span class="font-display font-black text-sm text-rose-700">🚨 אתגר #${idx + 1}</span>
                            ${headerActions}
                        </div>
                        <div class="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                            <input type="text" value="${escapeHtml(item.tag || '')}"
                                   oninput="QuestionEditor.updateItemField(${idx}, 'tag', this.value)"
                                   placeholder="תגית (למשל: אתגר #1)"
                                   class="px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-bold text-amber-800">
                            <input type="text" value="${escapeHtml(item.title || '')}"
                                   oninput="QuestionEditor.updateItemField(${idx}, 'title', this.value)"
                                   placeholder="כותרת האתגר"
                                   class="px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-sm font-black text-slate-900">
                            <div class="flex items-center gap-2">
                                <input type="number" min="5" max="120" value="${Number(item.timerSec || 15)}"
                                       oninput="QuestionEditor.updateItemField(${idx}, 'timerSec', Number(this.value))"
                                       class="w-1/2 px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-black text-center text-emerald-700" title="שניות">
                                <input type="number" min="5" max="100" value="${Number(item.points || 20)}"
                                       oninput="QuestionEditor.updateItemField(${idx}, 'points', Number(this.value))"
                                       class="w-1/2 px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-black text-center text-amber-700" title="נקודות">
                            </div>
                        </div>
                        <textarea rows="2" oninput="QuestionEditor.updateItemField(${idx}, 'prompt', this.value)"
                                  placeholder="תיאור המשימה למסך..."
                                  class="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-300 text-sm font-bold text-slate-900">${escapeHtml(item.prompt || '')}</textarea>
                    </div>
                `;
            }

            if (stage.type === 'wheel') {
                return `
                    <div class="rounded-2xl bg-white border border-pink-300 p-4 space-y-2.5 shadow-sm">
                        <div class="flex items-center justify-between gap-2">
                            <span class="font-display font-black text-sm text-pink-700">🎡 משימת גלגל #${idx + 1}</span>
                            ${headerActions}
                        </div>
                        <div class="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                            <input type="text" value="${escapeHtml(item.tag || '')}"
                                   oninput="QuestionEditor.updateItemField(${idx}, 'tag', this.value)"
                                   placeholder="כותרת משימה"
                                   class="md:col-span-3 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-black text-amber-800">
                            <input type="number" min="5" max="100" value="${Number(item.points || 20)}"
                                   oninput="QuestionEditor.updateItemField(${idx}, 'points', Number(this.value))"
                                   class="px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs font-black text-center text-emerald-700" title="נקודות">
                        </div>
                        <textarea rows="2" oninput="QuestionEditor.updateItemField(${idx}, 'text', this.value)"
                                  placeholder="נוסח המשימה על הקלף המתהפך..."
                                  class="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-300 text-sm font-bold text-slate-900">${escapeHtml(item.text || '')}</textarea>
                    </div>
                `;
            }

            const opts = Array.isArray(item.options) && item.options.length === 4
                ? item.options
                : ['אפשרות 1', 'אפשרות 2', 'אפשרות 3', 'אפשרות 4'];
            const isCert = stage.type === 'certificates';

            return `
                <div class="rounded-2xl bg-white border ${item.isGolden ? 'border-amber-400 bg-amber-50/40' : item.isPoll ? 'border-pink-300 bg-pink-50/30' : 'border-slate-300'} p-4 space-y-3 shadow-sm">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="font-display font-black text-sm text-amber-800">${isCert ? '🎓 תעודה' : '❓ שאלה'} #${idx + 1}</span>
                            <label class="inline-flex items-center gap-1 text-[11px] font-black text-amber-700 cursor-pointer">
                                <input type="checkbox" ${item.isGolden ? 'checked' : ''}
                                       onchange="QuestionEditor.updateItemField(${idx}, 'isGolden', this.checked)"
                                       class="accent-amber-500">
                                <span>⚡ כפול ×2</span>
                            </label>
                            <label class="inline-flex items-center gap-1 text-[11px] font-black text-pink-700 cursor-pointer">
                                <input type="checkbox" ${item.isPoll ? 'checked' : ''}
                                       onchange="QuestionEditor.updateItemField(${idx}, 'isPoll', this.checked)"
                                       class="accent-pink-500">
                                <span>💖 סקר</span>
                            </label>
                            <div class="inline-flex items-center gap-1 text-[11px] font-black text-emerald-700">
                                <span>נק׳:</span>
                                <input type="number" min="5" max="100" value="${Number(item.points || 15)}"
                                       oninput="QuestionEditor.updateItemField(${idx}, 'points', Number(this.value))"
                                       class="w-14 px-1.5 py-0.5 rounded-lg bg-slate-50 border border-slate-300 text-center text-xs font-black text-emerald-800">
                            </div>
                        </div>
                        ${headerActions}
                    </div>

                    <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
                        <input type="text" value="${escapeHtml(item.tag || '')}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'tag', this.value)"
                               placeholder="תגית עליונה"
                               class="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-300 text-xs font-bold text-amber-800">
                        ${isCert ? `
                            <input type="text" value="${escapeHtml(item.title || '')}"
                                   oninput="QuestionEditor.updateItemField(${idx}, 'title', this.value)"
                                   placeholder="כותרת התעודה"
                                   class="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-300 text-xs font-black text-blue-900">
                        ` : `
                            <input type="text" value="${escapeHtml(item.explanation || '')}"
                                   oninput="QuestionEditor.updateItemField(${idx}, 'explanation', this.value)"
                                   placeholder="הסבר בחשיפת התשובה"
                                   class="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-300 text-xs font-bold text-emerald-800">
                        `}
                    </div>

                    <textarea rows="2" oninput="QuestionEditor.updateItemField(${idx}, 'question', this.value)"
                              placeholder="נוסח השאלה או תיאור התעודה..."
                              class="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-300 text-sm font-bold text-slate-900">${escapeHtml(item.question || '')}</textarea>

                    <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
                        ${opts.map((optText, oIdx) => {
                            const digit = String(oIdx + 1);
                            const isCorrect = String(item.correct || '1') === digit;
                            return `
                                <div class="flex items-center gap-1.5 rounded-xl p-1.5 border ${isCorrect && !item.isPoll ? 'bg-emerald-50 border-emerald-500' : 'bg-slate-50 border-slate-300'}">
                                    <button type="button" onclick="QuestionEditor.setCorrectOption(${idx}, '${digit}')"
                                            class="w-7 h-7 rounded-lg font-display font-black text-xs shrink-0 transition ${isCorrect && !item.isPoll ? 'bg-emerald-600 text-white shadow' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'}"
                                            title="סמן כתשובה נכונה">
                                        ${digit}
                                    </button>
                                    <input type="text" value="${escapeHtml(optText)}"
                                           oninput="QuestionEditor.updateOptionText(${idx}, ${oIdx}, this.value)"
                                           class="flex-1 min-w-0 bg-transparent text-xs sm:text-sm font-bold text-slate-900 focus:outline-none">
                                </div>
                            `;
                        }).join('')}
                    </div>

                    ${isCert ? `
                        <input type="text" value="${escapeHtml(item.explanation || '')}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'explanation', this.value)"
                               placeholder="הסבר וברכה בחשיפת התעודה"
                               class="w-full px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-300 text-xs font-bold text-emerald-800">
                    ` : ''}
                </div>
            `;
        }).join('');
    }

    function updateStage8Bonus(val) {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(8);
        if (!stage) return;
        stage.bonusPoints = Math.max(5, Math.min(100, Number(val) || 15));
        data.saveStages();
        scheduleCloudContentSave();
        setEditorStatus('✓ ניקוד המתנה של שלב 8 עודכן');
    }

    function updateStage8Choice(choiceIdx, field, val) {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(8);
        if (!stage) return;
        if (!Array.isArray(stage.choices) || stage.choices.length < 2) {
            stage.choices = [
                { id: 'finale_sweet', icon: '🍰', title: 'מתוק וחגיגי לכולם!', subtitle: 'בונוס מתנה לכל המשתתפים!' },
                { id: 'finale_cheer', icon: '🎵', title: 'שיר ומחיאות כפיים!', subtitle: 'בונוס מתנה לכל המשתתפים!' }
            ];
        }
        const target = stage.choices[choiceIdx];
        if (!target) return;
        target[field] = String(val || '');
        data.saveStages();
        scheduleCloudContentSave();
        setEditorStatus('✓ אפשרות הגמר עודכנה');
    }

    function updateItemField(idx, field, value) {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(editorState.activeCandleId);
        if (!stage || !Array.isArray(stage.items) || !stage.items[idx]) return;

        stage.items[idx][field] = value;
        data.saveStages();
        scheduleCloudContentSave();
        if (field === 'isGolden' || field === 'isPoll') {
            renderQuestionsList();
        }
        setEditorStatus('✓ השינוי נשמר (מסנכרן לענן...)');
    }

    function updateOptionText(idx, optIdx, value) {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(editorState.activeCandleId);
        if (!stage || !Array.isArray(stage.items) || !stage.items[idx]) return;
        const item = stage.items[idx];
        if (!Array.isArray(item.options) || item.options.length !== 4) {
            item.options = ['אפשרות 1', 'אפשרות 2', 'אפשרות 3', 'אפשרות 4'];
        }
        item.options[optIdx] = value;
        data.saveStages();
        scheduleCloudContentSave();
        setEditorStatus('✓ האפשרות נשמרה');
    }

    function setCorrectOption(idx, digit) {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(editorState.activeCandleId);
        if (!stage || !Array.isArray(stage.items) || !stage.items[idx]) return;
        stage.items[idx].correct = String(digit);
        stage.items[idx].isPoll = false;
        data.saveStages();
        scheduleCloudContentSave();
        renderQuestionsList();
        setEditorStatus(`✓ אפשרות ${digit} סומנה כתשובה הנכונה`);
    }

    function addNewItem() {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(editorState.activeCandleId);
        if (!stage) return;
        if (stage.type === 'noa') {
            showToast('👑 שלב 8 כולל 2 אפשרויות גמר שניתן לערוך ישירות כאן');
            return;
        }
        if (!Array.isArray(stage.items)) stage.items = [];

        const newId = `custom_${stage.id}_${Date.now().toString(36)}`;
        if (stage.type === 'buzzer') {
            stage.items.push({
                id: newId,
                tag: `אתגר #${stage.items.length + 1}`,
                title: 'אתגר באזזר חדש!',
                prompt: 'כתוב כאן את משימת הבאזזר...',
                timerSec: 15,
                points: 20
            });
        } else if (stage.type === 'wheel') {
            stage.items.push({
                id: newId,
                tag: `משימה #${stage.items.length + 1}`,
                text: 'כתוב כאן את המשימה לגלגל...',
                points: 20
            });
        } else {
            const isCert = stage.type === 'certificates';
            stage.items.push({
                id: newId,
                tag: isCert ? `🎓 תעודה #${stage.items.length + 1}` : `שאלה #${stage.items.length + 1}`,
                title: isCert ? 'תעודת הצטיינות מיוחדת' : undefined,
                question: isCert ? 'כתוב כאן את נוסח התעודה...' : 'כתוב כאן את השאלה החדשה...',
                options: ['אפשרות 1', 'אפשרות 2', 'אפשרות 3', 'אפשרות 4'],
                correct: '1',
                explanation: 'כל הכבוד לעונים נכונה! 🎉',
                points: 15,
                isGolden: false,
                isPoll: false
            });
        }

        data.saveStages();
        scheduleCloudContentSave();
        renderCandleTabs();
        renderQuestionsList();
        setEditorStatus('➕ נוסף פריט חדש ונשמר!');
    }

    function moveItem(idx, delta) {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(editorState.activeCandleId);
        if (!stage || !Array.isArray(stage.items)) return;
        const target = idx + delta;
        if (target < 0 || target >= stage.items.length) return;
        const tmp = stage.items[idx];
        stage.items[idx] = stage.items[target];
        stage.items[target] = tmp;
        data.saveStages();
        scheduleCloudContentSave();
        renderQuestionsList();
    }

    function deleteItem(idx) {
        const data = getData();
        if (!data) return;
        const stage = data.getStage(editorState.activeCandleId);
        if (!stage || !Array.isArray(stage.items) || !stage.items[idx]) return;
        stage.items.splice(idx, 1);
        data.saveStages();
        scheduleCloudContentSave();
        renderCandleTabs();
        renderQuestionsList();
        setEditorStatus('🗑️ הפריט נמחק', true);
    }

    function resetCurrentCandle() {
        const data = getData();
        if (!data || typeof data.resetStage !== 'function') return;
        data.resetStage(editorState.activeCandleId);
        scheduleCloudContentSave();
        renderCandleTabs();
        renderQuestionsList();
        showToast('↺ השלב שוחזר לברירת המחדל');
    }

    function resetAllQuestions() {
        const data = getData();
        if (!data || typeof data.resetAllStages !== 'function') return;
        data.resetAllStages();
        scheduleCloudContentSave();
        renderCandleTabs();
        renderQuestionsList();
        showToast('🔄 כל 8 השלבים שוחזרו לברירת המחדל');
    }

    // =========================================================================
    // 6. חשיפת window.QuestionEditor
    // =========================================================================
    window.QuestionEditor = {
        openModal,
        closeModal,
        switchTab,

        // לשונית 0: אירוע, תפאורה, לוגו ומשתתפים
        selectEventPreset,
        handleLogoFileSelect,
        clearCustomLogo,
        setParticipantModeUI,
        updateHouseField,
        addNewHouse,
        removeHouseRow,
        setQuickHouseCount,
        resetHousesDefault,
        saveEventBranding,

        // לשונית צ׳אט מפיק AI (v7.0 – כל 8 השלבים)
        resetAiChat,
        selectAiTone,
        useQuickReply,
        sendAiChatMessage,
        buildFull8StagesFromChat,
        refineBuiltGameFromInput,
        applyFull8StagesToGame,
        clearAiWizardPreview,

        // לשונית 1: טייס אוטומטי, תזמונים וסאונד
        selectAutopilotPreset,
        saveTimings,
        resetTimings,

        // לשונית 2: עורך שאלות (שלבים 1–8)
        selectCandle,
        updateStage8Bonus,
        updateStage8Choice,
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