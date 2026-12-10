// ... existing code ...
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
        statusTimer: null
    };

    // =========================================================================
    // 1. כלי עזר פנימיים וחיבור בטוח למודולים
// ... existing code ...
    function setEditorStatus(msg, isWarn = false) {
        const el = document.getElementById('editorStatusMsg');
        if (!el) return;
        el.textContent = msg;
        el.className = isWarn ? 'text-xs font-black text-amber-700 shrink-0' : 'text-xs font-black text-emerald-700 shrink-0';

        if (editorState.statusTimer) clearTimeout(editorState.statusTimer);
        editorState.statusTimer = setTimeout(() => {
            if (el) {
                el.textContent = 'כל שינוי נשמר אוטומטית בדפדפן בזמן ההקלדה';
                el.className = 'text-xs font-black text-emerald-700 shrink-0';
            }
        }, 2800);
    }

    // =========================================================================
    // 2. פתיחה, סגירה ומעבר בין 4 הלשוניות (אירוע / מפיק AI / תזמונים / שאלות)
// ... existing code ...
        const activeBtnCls = 'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-black transition bg-amber-400 text-slate-950 shadow';
        const idleBtnCls = 'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-black transition bg-slate-200 text-slate-800 hover:bg-slate-300';

        Object.entries(tabs).forEach(([key, refs]) => {
// ... existing code ...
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
// ... existing code ...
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
        if (indivNotice) {
// ... existing code ...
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
// ... existing code ...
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
                headers: { 'Content-Type': 'application/json' },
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
                                סגנון: ${escapeHtml(toneLabel)} • כולל שאלות, תשובות, הסברים, באזזר, תעודות וגלגל משימות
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

                <!-- בקשת שינוי/חידוד מהירה לפני ההטמעה -->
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
                            class="pro-action-btn px-3.5 py-2 text-xs">
                        ✕ נקה
                    </button>
                    <button type="button" onclick="QuestionEditor.applyFull8StagesToGame('append')"
                            class="px-4 py-2 rounded-xl bg-sky-100 hover:bg-sky-200 border border-sky-400 text-sky-900 text-xs sm:text-sm font-black transition">
                        ➕ הוסף לשאלות הקיימות
                    </button>
                    <button type="button" onclick="QuestionEditor.applyFull8StagesToGame('replace')"
                            class="pro-cta-primary px-5 py-2 text-xs sm:text-sm">
                        ✅ הטמע את כל 8 השלבים ועבור לעריכה!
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

        // אם המשתמש הקליד טקסט בתיבת הצ׳אט ולא לחץ "שלח", נכלול אותו אוטומטית בחומר!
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
                headers: { 'Content-Type': 'application/json' },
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

            if (audio) audio.playSfx('bonus');
            if (statusEl) {
                statusEl.textContent = '✅ כל 8 השלבים מוכנים! בדוק למטה את התצוגה המקדימה ולחץ להטמעה.';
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

    function applyFull8StagesToGame(mode = 'replace') {
        const data = getData();
        const audio = getAudio();
        const clickers = getClickers();
        const app = getApp();
        const stages = editorState.builtStages;
        const ctx = editorState.chatContext || {};
        if (!data || !stages) return;

        const isReplace = mode !== 'append';

        // החלת סוג האירוע והתפאורה שנבחרו בשיחה
        if (ctx.eventPreset && typeof data.applyEventPreset === 'function') {
            data.applyEventPreset(ctx.eventPreset, {
                applyDefaultTexts: true,
                eventTitle: ctx.eventTitle || undefined,
                eventSubtitle: ctx.eventSubtitle || undefined,
                honoreeName: ctx.honoreeName || undefined
            });
        } else if (ctx.eventTitle || ctx.honoreeName) {
            data.saveSettings({
                ...(ctx.eventTitle ? { eventTitle: ctx.eventTitle } : {}),
                ...(ctx.eventSubtitle ? { eventSubtitle: ctx.eventSubtitle } : {}),
                ...(ctx.honoreeName ? { honoreeName: ctx.honoreeName } : {})
            });
        }

        // אם בשיחה נאספו שמות קבוצות במצב teams – נעדכן אותם אוטומטית בהחלפה מלאה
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

        editorState.dirtyEventOrHouses = true;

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

        editorState.activeCandleId = 1;
        switchTab('questions');
        showToast(isReplace
            ? '🎉 כל 8 השלבים הוטמעו בהצלחה! ניתן לערוך כל שאלה בחופשיות'
            : '➕ התוכן החדש נוסף בהצלחה לכל 8 השלבים!');
    }

    // =========================================================================
    // 4. לשונית 1: הגדרות תזמונים, טלפון, PIN, מיקסר ווליום ומתגי התנהגות
// ... existing code ...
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
// ... existing code ...
        wrap.innerHTML = stages.map((st) => {
            const active = Number(st.id) === Number(editorState.activeCandleId);
            const count = Array.isArray(st.items) ? st.items.length : 0;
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
// ... existing code ...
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

            // שלב 3: אתגרי באזזר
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

            // שלב 7: משימות גלגל המזל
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

            // שלבים 1, 2, 4, 5 (quiz) + שלב 6 (certificates)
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

    function updateItemField(idx, field, value) {
// ... existing code ...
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