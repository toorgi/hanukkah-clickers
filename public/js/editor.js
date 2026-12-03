/* ============================================================================
   המרוץ לאור - משפחת תורג'מן (מהדורת אולפן פרימיום v3.5 – פעימה 4)
   חלונית הגדרות v3.5 ועורך החלפת כל סוגי השאלות: public/js/editor.js
   חושף את האובייקט הגלובלי: window.QuestionEditor

   כולל:
   1. השהיה אוטומטית של שעון השאלה בפתיחת החלונית וחזרה בסגירה
   2. לשונית 1 – תזמונים (8 / 10 / 4), מספר טלפון ושלוחה, PIN לחו״ל,
      מיקסר עוצמות נפרד (BGM % / Host %), קישור Google Meet גיבוי,
      ו-4 מתגי v3.5: תזמון חכם לטקסט ארוך, קולות בתים, עקיצות AI וכרזת נר
   3. לשונית 2 – עורך שאלות חי (oninput לשמירה מיידית בזמן הקלדה ללא אובדן אות!)
      כולל עדכון אוטומטי של שם זוכה התעודה (recipient) בנר 6
   ============================================================================ */

(function () {
    'use strict';

    const HEBREW_LETTERS = ['א׳', 'ב׳', 'ג׳', 'ד׳'];

    // =========================================================================
    // 1. מצב פנימי של העורך
    // =========================================================================
    const editorState = {
        activeTab: 'timings',
        selectedCandleId: 1,
        hasChanges: false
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

    function setStatus(text, isWarning = false) {
        const el = document.getElementById('editorStatusMsg');
        if (!el) return;
        el.textContent = text;
        el.className = isWarning ? 'text-amber-300 font-black' : 'text-emerald-300 font-bold';
    }

    // =========================================================================
    // 3. פתיחה, סגירה ומעבר בין לשוניות החלונית (#settingsModal)
    // =========================================================================
    function openModal(initialTab = 'timings') {
        const modal = document.getElementById('settingsModal');
        if (!modal) return;

        const clickers = getClickers();
        if (clickers && typeof clickers.pauseForModal === 'function') {
            clickers.pauseForModal();
        }

        editorState.hasChanges = false;
        loadTimingsIntoForm();
        switchTab(initialTab);

        modal.classList.remove('hidden');
        modal.classList.add('flex');
    }

    function closeModal() {
        const modal = document.getElementById('settingsModal');
        if (modal) {
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }

        const clickers = getClickers();
        if (editorState.hasChanges) {
            editorState.hasChanges = false;
            const app = getApp();
            if (app && typeof app.refreshCurrentView === 'function') {
                app.refreshCurrentView(true);
            }
        } else if (clickers && typeof clickers.resumeAfterModal === 'function') {
            clickers.resumeAfterModal();
        }
    }

    function switchTab(tabName) {
        editorState.activeTab = tabName === 'questions' ? 'questions' : 'timings';

        const timingsPane = document.getElementById('settingsTabTimings');
        const questionsPane = document.getElementById('settingsTabQuestions');
        const btnTimings = document.getElementById('settingsTabBtnTimings');
        const btnQuestions = document.getElementById('settingsTabBtnQuestions');

        if (!timingsPane || !questionsPane) return;

        if (editorState.activeTab === 'questions') {
            timingsPane.classList.add('hidden');
            questionsPane.classList.remove('hidden');
            questionsPane.classList.add('flex');

            if (btnQuestions) {
                btnQuestions.className = 'px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition bg-amber-400 text-slate-950 shadow';
            }
            if (btnTimings) {
                btnTimings.className = 'px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition bg-slate-800 text-slate-200 hover:bg-slate-700';
            }
            renderAll();
        } else {
            questionsPane.classList.add('hidden');
            questionsPane.classList.remove('flex');
            timingsPane.classList.remove('hidden');

            if (btnTimings) {
                btnTimings.className = 'px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition bg-amber-400 text-slate-950 shadow';
            }
            if (btnQuestions) {
                btnQuestions.className = 'px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition bg-slate-800 text-slate-200 hover:bg-slate-700';
            }
            loadTimingsIntoForm();
        }
    }

    // =========================================================================
    // 4. לשונית 1: תזמונים, טלפון, מיקסר ווליום, PIN ומתגי v3.5
    // =========================================================================
    function loadTimingsIntoForm() {
        const data = getData();
        if (!data) return;
        const s = data.getSettings();

        const readEl = document.getElementById('settingReadDelay');
        const answerEl = document.getElementById('settingAnswerTime');
        const revealEl = document.getElementById('settingRevealTime');
        const phoneEl = document.getElementById('settingPhoneNumber');
        const extEl = document.getElementById('settingPhoneExt');
        const animSpeedEl = document.getElementById('settingAnimSpeed');
        const pinEl = document.getElementById('settingFamilyPin');
        const bgmVolEl = document.getElementById('settingBgmVolume');
        const bgmVolVal = document.getElementById('settingBgmVolumeVal');
        const hostVolEl = document.getElementById('settingHostVolume');
        const hostVolVal = document.getElementById('settingHostVolumeVal');
        const meetUrlEl = document.getElementById('settingMeetFallbackUrl');
        const autoFlowEl = document.getElementById('settingAutoFlow');
        const giantEl = document.getElementById('settingGiantWinner');
        const hostVoiceEl = document.getElementById('settingHostVoice');
        const autoBuzzerEl = document.getElementById('settingAutoBuzzer');
        const smartTimersEl = document.getElementById('settingSmartTimers');
        const houseVoicesEl = document.getElementById('settingHouseVoices');
        const aiRoastsEl = document.getElementById('settingAiRoasts');
        const stageBumperEl = document.getElementById('settingStageBumper');

        if (readEl) readEl.value = s.readDelaySec ?? 8;
        if (answerEl) answerEl.value = s.answerDurationSec ?? 10;
        if (revealEl) revealEl.value = s.revealDurationSec ?? 4;
        if (phoneEl) phoneEl.value = s.phoneNumber || '077-532-9536';
        if (extEl) extEl.value = s.phoneExt || '7';
        if (animSpeedEl) animSpeedEl.value = s.animSpeed || 'normal';
        if (pinEl) pinEl.value = s.familyPin || '2026';

        const bgmPct = Math.round((Number(s.bgmVolume ?? 0.35)) * 100);
        if (bgmVolEl) bgmVolEl.value = bgmPct;
        if (bgmVolVal) bgmVolVal.textContent = `${bgmPct}%`;

        const hostPct = Math.round((Number(s.hostVolume ?? 1.0)) * 100);
        if (hostVolEl) hostVolEl.value = hostPct;
        if (hostVolVal) hostVolVal.textContent = `${hostPct}%`;

        if (meetUrlEl) meetUrlEl.value = s.meetFallbackUrl || '';
        if (autoFlowEl) autoFlowEl.checked = s.autoFlow !== false;
        if (giantEl) giantEl.checked = s.giantWinnerEnabled !== false;
        if (hostVoiceEl) hostVoiceEl.checked = s.hostVoiceEnabled !== false;
        if (autoBuzzerEl) autoBuzzerEl.checked = s.autoBuzzer !== false;
        if (smartTimersEl) smartTimersEl.checked = s.smartTimersEnabled !== false;
        if (houseVoicesEl) houseVoicesEl.checked = s.houseVoicesEnabled !== false;
        if (aiRoastsEl) aiRoastsEl.checked = s.aiRoastsEnabled !== false;
        if (stageBumperEl) stageBumperEl.checked = s.stageBumperEnabled !== false;
    }

    function saveTimings() {
        const data = getData();
        const app = getApp();
        const audio = getAudio();
        const clickers = getClickers();
        if (!data) return;

        const readVal = Math.max(0, Math.min(15, Number(document.getElementById('settingReadDelay')?.value ?? 8)));
        const answerVal = Math.max(3, Math.min(60, Number(document.getElementById('settingAnswerTime')?.value ?? 10)));
        const revealVal = Math.max(2, Math.min(30, Number(document.getElementById('settingRevealTime')?.value ?? 4)));
        const phoneVal = String(document.getElementById('settingPhoneNumber')?.value || '077-532-9536').trim() || '077-532-9536';
        const extVal = String(document.getElementById('settingPhoneExt')?.value || '7').trim() || '7';
        const animSpeedVal = document.getElementById('settingAnimSpeed')?.value || 'normal';
        const familyPinVal = String(document.getElementById('settingFamilyPin')?.value || '2026').trim() || '2026';
        const bgmVolVal = Math.max(5, Math.min(100, Number(document.getElementById('settingBgmVolume')?.value ?? 35))) / 100;
        const hostVolVal = Math.max(10, Math.min(100, Number(document.getElementById('settingHostVolume')?.value ?? 100))) / 100;
        const meetUrlVal = String(document.getElementById('settingMeetFallbackUrl')?.value || '').trim();
        const autoFlowVal = Boolean(document.getElementById('settingAutoFlow')?.checked);
        const giantVal = Boolean(document.getElementById('settingGiantWinner')?.checked);
        const hostVoiceVal = Boolean(document.getElementById('settingHostVoice')?.checked);
        const autoBuzzerVal = Boolean(document.getElementById('settingAutoBuzzer')?.checked);
        const smartTimersVal = document.getElementById('settingSmartTimers') ? Boolean(document.getElementById('settingSmartTimers').checked) : true;
        const houseVoicesVal = document.getElementById('settingHouseVoices') ? Boolean(document.getElementById('settingHouseVoices').checked) : true;
        const aiRoastsVal = document.getElementById('settingAiRoasts') ? Boolean(document.getElementById('settingAiRoasts').checked) : true;
        const stageBumperVal = document.getElementById('settingStageBumper') ? Boolean(document.getElementById('settingStageBumper').checked) : true;

        data.saveSettings({
            readDelaySec: readVal,
            answerDurationSec: answerVal,
            revealDurationSec: revealVal,
            phoneNumber: phoneVal,
            phoneExt: extVal,
            animSpeed: animSpeedVal,
            familyPin: familyPinVal,
            bgmVolume: bgmVolVal,
            hostVolume: hostVolVal,
            meetFallbackUrl: meetUrlVal,
            autoFlow: autoFlowVal,
            giantWinnerEnabled: giantVal,
            hostVoiceEnabled: hostVoiceVal,
            autoBuzzer: autoBuzzerVal,
            smartTimersEnabled: smartTimersVal,
            houseVoicesEnabled: houseVoicesVal,
            aiRoastsEnabled: aiRoastsVal,
            stageBumperEnabled: stageBumperVal
        });

        if (audio) {
            if (typeof audio.setHostVoiceEnabled === 'function') audio.setHostVoiceEnabled(hostVoiceVal);
            if (typeof audio.setBgmVolume === 'function') audio.setBgmVolume(bgmVolVal);
            if (typeof audio.setHostVolume === 'function') audio.setHostVolume(hostVolVal);
            audio.playSfx('click');
        }
        if (app) {
            if (typeof app.syncPhoneDisplays === 'function') app.syncPhoneDisplays();
            if (typeof app.syncDrawerTogglesUI === 'function') app.syncDrawerTogglesUI();
        }
        if (clickers) {
            if (typeof clickers.syncStateToServer === 'function') clickers.syncStateToServer();
            if (typeof clickers.updateVideoControlsUI === 'function') clickers.updateVideoControlsUI();
        }

        editorState.hasChanges = true;
        if (app && typeof app.showToast === 'function') {
            app.showToast(`💾 ההגדרות נשמרו (${readVal}/${answerVal}/${revealVal} שנ׳ | ☎️ ${phoneVal} שלוחה ${extVal})`);
        }
        closeModal();
    }

    function resetTimings() {
        const data = getData();
        const app = getApp();
        const audio = getAudio();
        if (!data) return;

        const reset = data.resetSettings();
        loadTimingsIntoForm();
        editorState.hasChanges = true;

        if (audio) {
            if (typeof audio.setHostVoiceEnabled === 'function') audio.setHostVoiceEnabled(reset.hostVoiceEnabled !== false);
            if (typeof audio.setBgmVolume === 'function') audio.setBgmVolume(reset.bgmVolume);
            if (typeof audio.setHostVolume === 'function') audio.setHostVolume(reset.hostVolume);
            audio.playSfx('click');
        }
        if (app) {
            if (typeof app.syncDrawerTogglesUI === 'function') app.syncDrawerTogglesUI();
            if (typeof app.showToast === 'function') {
                app.showToast('↺ ההגדרות אופסו לברירת המחדל (8 / 10 / 4 שנ׳)');
            }
        }
    }

    // =========================================================================
    // 5. לשונית 2: עורך והחלפת כל סוגי השאלות (נרות 1–7) עם שמירה חיה oninput!
    // =========================================================================
    function renderAll() {
        renderCandleTabs();
        renderItemsList();
    }

    function selectCandle(candleId) {
        editorState.selectedCandleId = Number(candleId) || 1;
        renderAll();
    }

    function renderCandleTabs() {
        const tabsEl = document.getElementById('editorCandleTabs');
        const data = getData();
        if (!tabsEl || !data) return;

        const editableStages = data.getStages().filter((s) => s.id >= 1 && s.id <= 7);

        tabsEl.innerHTML = editableStages.map((s) => {
            const active = Number(s.id) === Number(editorState.selectedCandleId);
            const count = Array.isArray(s.items) ? s.items.length : 0;
            return `
                <button onclick="QuestionEditor.selectCandle(${s.id})"
                        class="px-3 py-1.5 rounded-xl text-xs font-black transition flex items-center gap-1.5 ${active ? 'bg-amber-400 text-slate-950 shadow' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'}">
                    <span>${s.icon}</span>
                    <span>נר ${s.id}</span>
                    <span class="px-1.5 py-0.2 rounded-full text-[10px] ${active ? 'bg-slate-950/20 text-slate-950' : 'bg-slate-950 text-amber-300'}">${count}</span>
                </button>
            `;
        }).join('');
    }

    function buildQuizCardHtml(stage, item, idx, total) {
        const isCert = stage.type === 'certificates';
        const options = Array.isArray(item.options) && item.options.length === 4
            ? item.options
            : ['', '', '', ''];
        const correct = String(item.correct || '1');

        return `
            <div class="rounded-2xl bg-slate-900/90 border border-slate-700/90 p-4 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                    <div class="flex items-center gap-2">
                        <span class="px-2.5 py-1 rounded-lg bg-amber-400/20 border border-amber-400/40 text-amber-200 font-black text-xs">
                            ${isCert ? '🎓 תעודה' : '❓ שאלה'} #${idx + 1} מתוך ${total}
                        </span>
                        <input type="text" value="${escapeHtml(item.tag || '')}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'tag', this.value)"
                               placeholder="תגית / כותרת משנה"
                               class="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs font-bold text-amber-200 w-48 sm:w-64 focus:border-amber-400 focus:outline-none">
                    </div>

                    <div class="flex items-center gap-1">
                        <button onclick="QuestionEditor.moveItem(${idx}, -1)" ${idx === 0 ? 'disabled' : ''}
                                class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-xs font-black" title="הזז למעלה">⬆️</button>
                        <button onclick="QuestionEditor.moveItem(${idx}, 1)" ${idx === total - 1 ? 'disabled' : ''}
                                class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-xs font-black" title="הזז למטה">⬇️</button>
                        <button onclick="QuestionEditor.clearItemForReplace(${idx})"
                                class="px-2.5 py-1 rounded-lg bg-sky-950 hover:bg-sky-800 border border-sky-500/40 text-sky-200 text-xs font-bold" title="נקה שדות כדי לכתוב שאלה חלופית">
                            🧹 החלף תוכן
                        </button>
                        <button onclick="QuestionEditor.deleteItem(${idx})"
                                class="px-2.5 py-1 rounded-lg bg-rose-950 hover:bg-rose-700 border border-rose-500/40 text-rose-200 text-xs font-bold" title="מחק פריט">
                            🗑️ מחק
                        </button>
                    </div>
                </div>

                ${isCert ? `
                    <div>
                        <label class="block text-[11px] font-black text-yellow-300 mb-1">שם התעודה:</label>
                        <input type="text" value="${escapeHtml(item.title || '')}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'title', this.value)"
                               placeholder="למשל: תעודת אלופי המשפחה"
                               class="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm font-black text-yellow-200 focus:border-amber-400 focus:outline-none">
                    </div>
                ` : ''}

                <div>
                    <label class="block text-[11px] font-black text-slate-300 mb-1">${isCert ? 'תיאור התעודה:' : 'נוסח השאלה:'}</label>
                    <textarea rows="2"
                              oninput="QuestionEditor.updateItemField(${idx}, 'question', this.value)"
                              placeholder="הקלד כאן את השאלה..."
                              class="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm font-bold text-white focus:border-amber-400 focus:outline-none">${escapeHtml(item.question || '')}</textarea>
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    ${options.map((opt, optIdx) => {
                        const digit = String(optIdx + 1);
                        const isRight = correct === digit;
                        return `
                            <div class="flex items-center gap-2 p-2 rounded-xl border ${isRight ? 'bg-emerald-950/50 border-emerald-400/70' : 'bg-slate-950/80 border-slate-800'}">
                                <label class="flex items-center gap-1 cursor-pointer shrink-0" title="סמן כתשובה נכונה">
                                    <input type="radio" name="correct_${stage.id}_${idx}" value="${digit}"
                                           ${isRight ? 'checked' : ''}
                                           onchange="QuestionEditor.updateItemField(${idx}, 'correct', '${digit}')"
                                           class="w-4 h-4 accent-emerald-400">
                                    <span class="text-xs font-black ${isRight ? 'text-emerald-300' : 'text-slate-300'}">${digit} (${HEBREW_LETTERS[optIdx]})</span>
                                </label>
                                <input type="text" value="${escapeHtml(opt)}"
                                       oninput="QuestionEditor.updateOption(${idx}, ${optIdx}, this.value)"
                                       placeholder="אפשרות ${digit}"
                                       class="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs sm:text-sm font-bold text-white focus:border-amber-400 focus:outline-none">
                            </div>
                        `;
                    }).join('')}
                </div>

                <div class="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center pt-1">
                    <div class="lg:col-span-6">
                        <label class="block text-[11px] font-black text-emerald-300 mb-1">הודעת חשיפה / הסבר קצר:</label>
                        <input type="text" value="${escapeHtml(item.explanation || '')}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'explanation', this.value)"
                               placeholder="טקסט שיוצג בחשיפת התשובה..."
                               class="w-full px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs sm:text-sm font-bold text-emerald-100 focus:border-emerald-400 focus:outline-none">
                    </div>

                    <div class="lg:col-span-2">
                        <label class="block text-[11px] font-black text-amber-300 mb-1">ניקוד בסיס:</label>
                        <input type="number" min="5" max="100" step="5" value="${Number(item.points || 15)}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'points', Number(this.value) || 15)"
                               class="w-full px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-sm font-black text-center text-white">
                    </div>

                    <div class="lg:col-span-4 flex flex-wrap items-center gap-3 pt-4">
                        <label class="flex items-center gap-1.5 text-xs font-black text-yellow-300 cursor-pointer">
                            <input type="checkbox" ${item.isGolden ? 'checked' : ''}
                                   onchange="QuestionEditor.updateItemField(${idx}, 'isGolden', this.checked)"
                                   class="w-4 h-4 accent-amber-400">
                            <span>⚡ נר הזהב (×2)</span>
                        </label>

                        ${!isCert ? `
                            <label class="flex items-center gap-1.5 text-xs font-black text-sky-300 cursor-pointer">
                                <input type="checkbox" ${item.isPoll ? 'checked' : ''}
                                       onchange="QuestionEditor.updateItemField(${idx}, 'isPoll', this.checked)"
                                       class="w-4 h-4 accent-sky-400">
                                <span>📊 סקר קהל</span>
                            </label>
                        ` : ''}
                    </div>
                </div>
            </div>
        `;
    }

    function buildBuzzerCardHtml(stage, item, idx, total) {
        return `
            <div class="rounded-2xl bg-slate-900/90 border border-rose-500/40 p-4 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                    <div class="flex items-center gap-2">
                        <span class="px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-200 font-black text-xs">
                            🚨 אתגר אבא המורה #${idx + 1} מתוך ${total}
                        </span>
                        <input type="text" value="${escapeHtml(item.tag || '')}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'tag', this.value)"
                               class="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs font-bold text-rose-200 w-48">
                    </div>

                    <div class="flex items-center gap-1">
                        <button onclick="QuestionEditor.moveItem(${idx}, -1)" ${idx === 0 ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-slate-800 disabled:opacity-30 text-xs font-black">⬆️</button>
                        <button onclick="QuestionEditor.moveItem(${idx}, 1)" ${idx === total - 1 ? 'disabled' : ''} class="px-2 py-1 rounded-lg bg-slate-800 disabled:opacity-30 text-xs font-black">⬇️</button>
                        <button onclick="QuestionEditor.deleteItem(${idx})" class="px-2.5 py-1 rounded-lg bg-rose-950 hover:bg-rose-700 text-rose-200 text-xs font-bold">🗑️ מחק</button>
                    </div>
                </div>

                <div class="grid grid-cols-1 md:grid-cols-12 gap-3">
                    <div class="md:col-span-6">
                        <label class="block text-[11px] font-black text-amber-300 mb-1">כותרת האתגר:</label>
                        <input type="text" value="${escapeHtml(item.title || '')}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'title', this.value)"
                               class="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm font-black text-white">
                    </div>
                    <div class="md:col-span-3">
                        <label class="block text-[11px] font-black text-emerald-300 mb-1">טיימר משימה (שניות):</label>
                        <input type="number" min="5" max="120" value="${Number(item.timerSec || 15)}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'timerSec', Number(this.value) || 15)"
                               class="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm font-black text-center text-white">
                    </div>
                    <div class="md:col-span-3">
                        <label class="block text-[11px] font-black text-amber-300 mb-1">ניקוד למצטיין (100):</label>
                        <input type="number" min="5" max="100" step="5" value="${Number(item.points || 20)}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'points', Number(this.value) || 20)"
                               class="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm font-black text-center text-white">
                    </div>
                </div>

                <div>
                    <label class="block text-[11px] font-black text-slate-300 mb-1">תיאור המשימה מול אבא המורה:</label>
                    <textarea rows="2"
                              oninput="QuestionEditor.updateItemField(${idx}, 'prompt', this.value)"
                              class="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm font-bold text-white">${escapeHtml(item.prompt || '')}</textarea>
                </div>
            </div>
        `;
    }

    function buildWheelCardHtml(item, idx, total) {
        return `
            <div class="rounded-2xl bg-slate-900/90 border border-pink-500/40 p-4 space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                        <span class="px-2.5 py-1 rounded-lg bg-pink-500/20 border border-pink-400/40 text-pink-200 font-black text-xs">
                            🎡 משימת גלגל #${idx + 1} מתוך ${total}
                        </span>
                        <input type="text" value="${escapeHtml(item.tag || '')}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'tag', this.value)"
                               class="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs font-bold text-pink-200 w-36">
                    </div>

                    <div class="flex items-center gap-2">
                        <label class="text-xs font-black text-amber-300">נק׳:</label>
                        <input type="number" min="5" max="100" step="5" value="${Number(item.points || 20)}"
                               oninput="QuestionEditor.updateItemField(${idx}, 'points', Number(this.value) || 20)"
                               class="w-16 px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs font-black text-center text-white">
                        <button onclick="QuestionEditor.deleteItem(${idx})" class="px-2.5 py-1 rounded-lg bg-rose-950 hover:bg-rose-700 text-rose-200 text-xs font-bold">🗑️ מחק</button>
                    </div>
                </div>

                <textarea rows="2"
                          oninput="QuestionEditor.updateItemField(${idx}, 'text', this.value)"
                          class="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm font-bold text-white">${escapeHtml(item.text || '')}</textarea>
            </div>
        `;
    }

    function renderItemsList() {
        const listEl = document.getElementById('editorItemsList');
        const data = getData();
        if (!listEl || !data) return;

        const stage = data.getStage(editorState.selectedCandleId);
        if (!stage) return;

        const items = Array.isArray(stage.items) ? stage.items : [];
        if (items.length === 0) {
            listEl.innerHTML = `
                <div class="rounded-2xl bg-slate-900/80 border border-slate-700 p-8 text-center space-y-3">
                    <div class="text-4xl">📝</div>
                    <div class="font-display text-xl font-black text-amber-300">אין עדיין פריטים בנר ${stage.id}</div>
                    <p class="text-xs text-slate-400 font-bold">לחץ על "➕ הוסף שאלה / פריט" למעלה או שחזר את ברירת המחדל.</p>
                </div>
            `;
            return;
        }

        listEl.innerHTML = items.map((item, idx) => {
            if (stage.type === 'buzzer') return buildBuzzerCardHtml(stage, item, idx, items.length);
            if (stage.type === 'wheel') return buildWheelCardHtml(item, idx, items.length);
            return buildQuizCardHtml(stage, item, idx, items.length);
        }).join('');
    }

    // =========================================================================
    // 6. פעולות עריכה, הוספה, החלפה, מחיקה ושחזור
    // =========================================================================
    function commitStageChanges(message) {
        const data = getData();
        if (data) data.saveStages();
        editorState.hasChanges = true;
        setStatus(message || '✅ השינוי נשמר אוטומטית בדפדפן!');
    }

    function updateItemField(idx, field, value) {
        const data = getData();
        const stage = data ? data.getStage(editorState.selectedCandleId) : null;
        if (!stage || !stage.items || !stage.items[idx]) return;

        stage.items[idx][field] = value;

        if (stage.type === 'certificates' && (field === 'correct' || field === 'options')) {
            const cIdx = Math.max(0, Math.min(3, parseInt(stage.items[idx].correct || '1', 10) - 1));
            const opts = Array.isArray(stage.items[idx].options) ? stage.items[idx].options : [];
            stage.items[idx].recipient = opts[cIdx] || '';
        }

        commitStageChanges(`✅ נשמר עדכון בפריט #${idx + 1}`);
        if (field === 'correct') {
            renderItemsList();
        }
    }

    function updateOption(idx, optIdx, value) {
        const data = getData();
        const stage = data ? data.getStage(editorState.selectedCandleId) : null;
        if (!stage || !stage.items || !stage.items[idx]) return;

        if (!Array.isArray(stage.items[idx].options)) {
            stage.items[idx].options = ['', '', '', ''];
        }
        stage.items[idx].options[optIdx] = value;

        if (stage.type === 'certificates' && String(optIdx + 1) === String(stage.items[idx].correct)) {
            stage.items[idx].recipient = value;
        }
        commitStageChanges(`✅ אפשרות ${optIdx + 1} עודכנה ונשמרה`);
    }

    function clearItemForReplace(idx) {
        const data = getData();
        const stage = data ? data.getStage(editorState.selectedCandleId) : null;
        if (!stage || !stage.items || !stage.items[idx]) return;

        const item = stage.items[idx];
        item.question = '';
        item.options = ['', '', '', ''];
        item.correct = '1';
        item.explanation = '';
        if (stage.type === 'certificates') {
            item.title = '';
            item.recipient = '';
        }
        commitStageChanges(`🧹 פריט #${idx + 1} נוקה – הקלד כעת את השאלה החלופית!`);
        renderItemsList();
    }

    function addNewItem() {
        const data = getData();
        const stage = data ? data.getStage(editorState.selectedCandleId) : null;
        if (!stage) return;

        if (!Array.isArray(stage.items)) stage.items = [];
        const newNum = stage.items.length + 1;
        const uid = `custom_s${stage.id}_${Date.now()}`;

        if (stage.type === 'buzzer') {
            stage.items.push({
                id: uid,
                tag: `אתגר חדש #${newNum}`,
                title: 'אתגר אולפן חדש',
                prompt: 'כתוב כאן את תיאור המשימה מול אבא המורה...',
                timerSec: 15,
                points: 20
            });
        } else if (stage.type === 'wheel') {
            stage.items.push({
                id: uid,
                tag: `משימה #${newNum}`,
                text: 'כתוב כאן את משימת הגלגל החדשה...',
                points: 20
            });
        } else if (stage.type === 'certificates') {
            stage.items.push({
                id: uid,
                tag: `🎓 תעודה #${newNum}`,
                title: 'תעודת הסמכה חדשה',
                question: 'תיאור התעודה והזכאות...',
                options: ['מועמד א׳', 'מועמד ב׳', 'מועמד ג׳', 'מועמד ד׳'],
                correct: '1',
                recipient: 'מועמד א׳',
                explanation: 'מוענקת בגאווה למועמד א׳!',
                points: 15,
                isGolden: false
            });
        } else {
            stage.items.push({
                id: uid,
                tag: `שאלה חדשה #${newNum}`,
                question: 'כתוב כאן את נוסח השאלה החדשה...',
                options: ['אפשרות 1', 'אפשרות 2', 'אפשרות 3', 'אפשרות 4'],
                correct: '1',
                explanation: 'התשובה הנכונה היא 1!',
                points: 15,
                isGolden: false,
                isPoll: false
            });
        }

        commitStageChanges(`➕ נוסף פריט חדש (#${newNum}) לנר ${stage.id}`);
        renderAll();

        const listEl = document.getElementById('editorItemsList');
        if (listEl) listEl.scrollTop = listEl.scrollHeight;
    }

    function moveItem(idx, direction) {
        const data = getData();
        const stage = data ? data.getStage(editorState.selectedCandleId) : null;
        if (!stage || !Array.isArray(stage.items)) return;

        const targetIdx = idx + direction;
        if (targetIdx < 0 || targetIdx >= stage.items.length) return;

        const temp = stage.items[idx];
        stage.items[idx] = stage.items[targetIdx];
        stage.items[targetIdx] = temp;

        commitStageChanges(`↕️ סדר השאלות בנר ${stage.id} עודכן`);
        renderItemsList();
    }

    function deleteItem(idx) {
        const data = getData();
        const stage = data ? data.getStage(editorState.selectedCandleId) : null;
        if (!stage || !Array.isArray(stage.items) || !stage.items[idx]) return;

        stage.items.splice(idx, 1);
        commitStageChanges(`🗑️ הפריט הוסר מנר ${stage.id}`);
        renderAll();
    }

    function resetCurrentCandle() {
        const data = getData();
        const audio = getAudio();
        if (!data) return;

        data.resetStage(editorState.selectedCandleId);
        editorState.hasChanges = true;
        if (audio) audio.playSfx('click');
        setStatus(`↺ נר ${editorState.selectedCandleId} שוחזר לשאלות המקור!`, true);
        renderAll();
    }

    function resetAllQuestions() {
        const data = getData();
        const audio = getAudio();
        if (!data) return;

        data.resetAllStages();
        editorState.hasChanges = true;
        if (audio) audio.playSfx('click');
        setStatus('🔄 כל השאלות בכל 7 הנרות שוחזרו למקור!', true);
        renderAll();
    }

    // =========================================================================
    // 7. חשיפת window.QuestionEditor
    // =========================================================================
    window.QuestionEditor = {
        openModal,
        closeModal,
        switchTab,
        selectCandle,
        renderAll,

        saveTimings,
        resetTimings,

        updateItemField,
        updateOption,
        clearItemForReplace,
        addNewItem,
        moveItem,
        deleteItem,
        resetCurrentCandle,
        resetAllQuestions
    };
})();