/* ============================================================================
   אור האירוע / המרוץ לאור (מהדורת אולפן פרימיום v7.0.2 Pro – מלא ומאומת)
   מנהל המשחק הראשי, כניסת Google ישירה, פאנל אזור אישי, Dodo Payments וסנכרון ענן
   קובץ: public/js/app.js | חושף את האובייקט הגלובלי: window.GameApp
   ============================================================================ */

(function () {
    'use strict';

    const STORAGE_AUTODJ_PREFS_KEY = 'hanukkah_autodj_prefs_v37';
    const AUTH_TOKEN_KEY = 'or_haerua_auth_token_v5';

    const CANDLE_THEME_CLASSES = [
        'candle-theme-1', 'candle-theme-2', 'candle-theme-3', 'candle-theme-4',
        'candle-theme-5', 'candle-theme-6', 'candle-theme-7', 'candle-theme-8',
        'candle-theme-podium'
    ];

    // =========================================================================
    // 1. מצב הניווט, Workspace אישי, מגירות, גלולת השליטה וכרזת השלב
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
        accountDrawerOpen: false,
        shareSheetOpen: false,
        autoDjBound: false,
        hybridAiBound: false,
        floatingPillTimer: null,
        bumperActive: false,
        bumperTimer: null,
        bumperOnFinish: null
    };

    const workspaceState = {
        token: '',
        user: null,
        events: [],
        activeEvent: null,
        googleClientId: '',
        supportEmail: 'or.haerua.app@gmail.com',
        otpEmail: '',
        googleScriptLoaded: false,
        dodoConfigured: false,
        billingPlans: {}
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

    function authHeaders(extra = {}) {
        const hdrs = Object.assign({}, extra);
        if (workspaceState.token) {
            hdrs.Authorization = `Bearer ${workspaceState.token}`;
        }
        return hdrs;
    }

    function getExplicitRoomParamFromUrl() {
        try {
            const pathMatch = /^\/(?:studio|app)\/([0-9A-Za-z_-]{2,12})\/?$/.exec(window.location.pathname || '');
            if (pathMatch && pathMatch[1]) return pathMatch[1].trim();
            const params = new URLSearchParams(window.location.search || '');
            return (params.get('room') || params.get('roomCode') || '').replace(/[^0-9A-Za-z_-]/g, '').trim();
        } catch (err) {
            return '';
        }
    }

    function getUrlParam(name) {
        try {
            return new URLSearchParams(window.location.search || '').get(name) || '';
        } catch (err) {
            return '';
        }
    }

    // =========================================================================
    // 2B. מנוע Workspace ו-Google Auth ישיר בתוך האולפן (v7.0 Pro)
    // =========================================================================
    function setProAuthError(msg) {
        const box = document.getElementById('proAuthErrorBox');
        if (!box) return;
        if (!msg) {
            box.classList.add('hidden');
            box.textContent = '';
            return;
        }
        box.textContent = msg;
        box.classList.remove('hidden');
    }

    function loadProGoogleSignIn(clientId) {
        if (!clientId) return;
        const wrap = document.getElementById('proGoogleBtnWrap');
        const container = document.getElementById('proGoogleBtnContainer');
        if (!wrap || !container) return;

        const renderBtn = () => {
            try {
                if (!window.google || !window.google.accounts || !window.google.accounts.id) return;
                window.google.accounts.id.initialize({
                    client_id: clientId,
                    callback: handleProGoogleCredential
                });
                wrap.classList.remove('hidden');
                container.innerHTML = '';
                window.google.accounts.id.renderButton(container, {
                    theme: 'filled_blue',
                    size: 'large',
                    shape: 'pill',
                    text: 'continue_with',
                    locale: 'he',
                    width: 300
                });
            } catch (err) {}
        };

        if (workspaceState.googleScriptLoaded && window.google && window.google.accounts) {
            renderBtn();
            return;
        }

        workspaceState.googleScriptLoaded = true;
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.onload = renderBtn;
        document.head.appendChild(script);
    }

    function openProAuthOverlay() {
        toggleAccountDrawer(false);
        setProAuthError('');
        const overlay = document.getElementById('proAuthOverlay');
        if (overlay) overlay.classList.remove('hidden');
        const gate = document.getElementById('studioStartGate');
        if (gate) gate.classList.add('hidden');
        if (workspaceState.googleClientId) {
            loadProGoogleSignIn(workspaceState.googleClientId);
        } else {
            const otpBox = document.getElementById('proOtpBox');
            if (otpBox) otpBox.classList.remove('hidden');
        }
    }

    function closeProAuthOverlay() {
        if (!workspaceState.user && getExplicitRoomParamFromUrl() !== 'DEMO') {
            window.location.replace('/studio?room=DEMO');
            return;
        }
        const overlay = document.getElementById('proAuthOverlay');
        if (overlay) overlay.classList.add('hidden');
    }

    function toggleProOtpBox(forceShow) {
        const otpBox = document.getElementById('proOtpBox');
        if (!otpBox) return;
        const next = typeof forceShow === 'boolean' ? forceShow : otpBox.classList.contains('hidden');
        otpBox.classList.toggle('hidden', !next);
        if (next) {
            document.getElementById('proAuthEmailInput')?.focus();
        }
    }

    function applyWorkspacePayload(user, token, workspace, openDrawerAfter = false, fromExplicitAuth = false) {
        if (token) {
            workspaceState.token = token;
            try { localStorage.setItem(AUTH_TOKEN_KEY, token); } catch (e) {}
        }
        if (user) workspaceState.user = user;
        if (workspace) {
            workspaceState.events = Array.isArray(workspace.events) ? workspace.events : [];
            workspaceState.activeEvent = workspace.activeEvent || workspaceState.events[0] || null;
        }

        closeProAuthOverlay();
        renderAccountDrawer();

        const data = getData();
        const currentRoom = (data && data.ACTIVE_ROOM_CODE) || 'DEMO';
        const explicitRoom = getExplicitRoomParamFromUrl();
        const activeEv = workspaceState.activeEvent;

        const shouldRedirectToPersonalRoom = Boolean(
            activeEv &&
            activeEv.roomCode &&
            activeEv.roomCode !== currentRoom &&
            !(explicitRoom === '2026' && user && user.isAdmin) &&
            (fromExplicitAuth || (!explicitRoom || (explicitRoom !== activeEv.roomCode && explicitRoom !== 'DEMO')))
        );

        if (shouldRedirectToPersonalRoom) {
            const nextQs = new URLSearchParams();
            nextQs.set('room', activeEv.roomCode);
            if (openDrawerAfter) nextQs.set('panel', 'account');
            window.location.replace(`/studio?${nextQs.toString()}`);
            return false;
        }

        if (activeEv && data && activeEv.roomCode === currentRoom) {
            if (typeof data.setRoomAccessState === 'function') {
                data.setRoomAccessState({
                    roomCode: activeEv.roomCode,
                    paid: activeEv.paid,
                    previewOnly: activeEv.previewOnly,
                    participantMode: activeEv.participantMode,
                    hostTitle: activeEv.hostTitle,
                    eventPreset: activeEv.eventPreset
                });
            }
            if (activeEv.hostTitle && currentRoom !== '2026') {
                data.saveSettings({
                    eventTitle: activeEv.hostTitle,
                    eventPreset: activeEv.eventPreset || data.getSettings().eventPreset
                });
            }
            syncEventBrandingUI();
            renderScoreboard();
        }

        if (openDrawerAfter) {
            toggleAccountDrawer(true);
        }
        return true;
    }

    async function loadRoomContentFromCloud(roomCodeOverride = '') {
        const data = getData();
        const code = String(roomCodeOverride || (data && data.ACTIVE_ROOM_CODE) || '').trim();
        if (!data || !code || code.toUpperCase() === 'DEMO' || typeof data.applyCloudContentPayload !== 'function') {
            return false;
        }
        try {
            const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/content`, {
                headers: authHeaders()
            });
            if (!res.ok) return false;
            const json = await res.json();
            if (json && json.ok && json.hasContent && json.content) {
                const applied = data.applyCloudContentPayload(json.content);
                if (applied) {
                    syncEventBrandingUI();
                    renderScoreboard();
                    refreshCurrentView(true);
                    return true;
                }
            }
        } catch (err) {}
        return false;
    }

    async function saveRoomContentToCloud(options = {}) {
        const data = getData();
        if (!data || data.IS_DEMO_ROOM || typeof data.exportCloudContentPayload !== 'function') {
            return { ok: false, skipped: true };
        }
        const code = String(data.ACTIVE_ROOM_CODE || '').trim();
        if (!code || code.toUpperCase() === 'DEMO') {
            return { ok: false, skipped: true };
        }
        try {
            const payload = data.exportCloudContentPayload();
            const settings = data.getSettings ? data.getSettings() : {};
            const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/content`, {
                method: 'POST',
                headers: authHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({
                    stages: payload.stages,
                    branding: payload.branding,
                    pin: settings.familyPin || code
                })
            });
            const json = await res.json().catch(() => null);
            if (res.ok && json && json.ok) {
                if (options.showToast) {
                    showToast('☁️ כל 8 השלבים והמיתוג נשמרו בענן!');
                }
                return { ok: true, updatedAt: json.updatedAt };
            }
            return { ok: false, error: (json && json.error) || 'שגיאה בשמירה לענן' };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    }

    async function handleProGoogleCredential(response) {
        if (!response || !response.credential) return;
        setProAuthError('');
        try {
            const preferred = getExplicitRoomParamFromUrl();
            const res = await fetch('/api/auth/google', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    credential: response.credential,
                    preferredRoomCode: preferred && preferred !== 'DEMO' ? preferred : undefined
                })
            });
            const json = await res.json();
            if (!res.ok || !json || !json.ok || !json.token) {
                throw new Error((json && json.error) || 'אימות Google נכשל');
            }
            showToast(`ברוך הבא, ${json.user.name || json.user.email}!`);
            applyWorkspacePayload(json.user, json.token, json.workspace, false, true);
        } catch (err) {
            setProAuthError(err.message || 'שגיאה בהתחברות עם Google');
        }
    }

    async function requestProEmailOtp(event) {
        if (event) event.preventDefault();
        setProAuthError('');
        const email = (document.getElementById('proAuthEmailInput')?.value || '').trim().toLowerCase();
        if (!email) return;

        const btn = document.getElementById('proReqOtpBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'שולח קוד...'; }

        try {
            const res = await fetch('/api/auth/request-code', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email })
            });
            const json = await res.json();
            if (!res.ok || !json || !json.ok) {
                throw new Error((json && json.error) || 'שגיאה בשליחת קוד');
            }
            workspaceState.otpEmail = email;
            document.getElementById('proVerifyOtpForm')?.classList.remove('hidden');
            const helper = document.getElementById('proOtpHelperBanner');
            if (helper) {
                helper.innerHTML = json.emailSent
                    ? 'קוד כניסה נשלח למייל שלך!'
                    : `קוד זמני לבדיקה: <strong dir="ltr" class="text-amber-700 text-base tracking-widest">${escapeHtml(json.devCode || '')}</strong>`;
            }
            document.getElementById('proAuthOtpInput')?.focus();
        } catch (err) {
            setProAuthError(err.message || 'שגיאה בבקשת קוד');
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'שלח קוד חדש למייל'; }
        }
    }

    async function verifyProEmailOtp(event) {
        if (event) event.preventDefault();
        setProAuthError('');
        const email = workspaceState.otpEmail || (document.getElementById('proAuthEmailInput')?.value || '').trim().toLowerCase();
        const code = (document.getElementById('proAuthOtpInput')?.value || '').trim();
        if (!email || !code) return;

        const btn = document.getElementById('proVerifyOtpBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'מאמת...'; }

        try {
            const preferred = getExplicitRoomParamFromUrl();
            const res = await fetch('/api/auth/verify-code', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email,
                    code,
                    preferredRoomCode: preferred && preferred !== 'DEMO' ? preferred : undefined
                })
            });
            const json = await res.json();
            if (!res.ok || !json || !json.ok || !json.token) {
                throw new Error((json && json.error) || 'קוד אימות שגוי');
            }
            showToast('התחברת בהצלחה לאולפן האישי!');
            applyWorkspacePayload(json.user, json.token, json.workspace, false, true);
        } catch (err) {
            setProAuthError(err.message || 'קוד אימות שגוי');
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'אמת והיכנס לאולפן'; }
        }
    }

    async function initWorkspaceAndAuth() {
        const explicitRoom = getExplicitRoomParamFromUrl();
        const panelParam = getUrlParam('panel');
        const shouldOpenPanel = panelParam === 'account';

        try {
            const cfgRes = await fetch('/api/auth/config');
            const cfg = await cfgRes.json();
            if (cfg && cfg.ok) {
                workspaceState.googleClientId = cfg.googleClientId || '';
                if (cfg.supportEmail) workspaceState.supportEmail = cfg.supportEmail;
            }
        } catch (err) {}

        try {
            const billRes = await fetch('/api/billing/config');
            const bill = await billRes.json();
            if (bill && bill.ok) {
                workspaceState.dodoConfigured = Boolean(bill.dodoConfigured);
                workspaceState.billingPlans = bill.plans || {};
            }
        } catch (err) {}

        let savedToken = '';
        try { savedToken = localStorage.getItem(AUTH_TOKEN_KEY) || ''; } catch (e) {}

        if (savedToken) {
            workspaceState.token = savedToken;
            try {
                const bootRes = await fetch('/api/workspace/bootstrap', {
                    method: 'POST',
                    headers: authHeaders({ 'Content-Type': 'application/json' }),
                    body: JSON.stringify({
                        roomCode: explicitRoom && explicitRoom !== 'DEMO' ? explicitRoom : ''
                    })
                });
                const boot = await bootRes.json();
                if (bootRes.ok && boot && boot.ok && boot.user) {
                    return applyWorkspacePayload(boot.user, savedToken, boot, shouldOpenPanel, false);
                }
                workspaceState.token = '';
                try { localStorage.removeItem(AUTH_TOKEN_KEY); } catch (e) {}
            } catch (err) {}
        }

        renderAccountDrawer();

        const isGuestAllowedDirect = explicitRoom === 'DEMO';
        if (!isGuestAllowedDirect || shouldOpenPanel) {
            openProAuthOverlay();
            return false;
        }
        return true;
    }

    // =========================================================================
    // 2C. פאנל האזור האישי הנשלף (#proAccountDrawer) + Dodo Payments + Share Sheet
    // =========================================================================
    function renderAccountDrawer() {
        const data = getData();
        const user = workspaceState.user;
        const activeEv = workspaceState.activeEvent;
        const currentRoom = (data && data.ACTIVE_ROOM_CODE) || 'DEMO';

        const topAvatar = document.getElementById('proAvatarCircle');
        const topName = document.getElementById('proAvatarName');
        const drwAvatar = document.getElementById('proDrawerAvatar');
        const drwName = document.getElementById('proDrawerUserName');
        const drwEmail = document.getElementById('proDrawerUserEmail');
        const drwAdmin = document.getElementById('proDrawerAdminBadge');

        if (user) {
            const initial = (user.name || user.email || 'א').trim().charAt(0).toUpperCase();
            const avatarMarkup = user.picture
                ? `<img src="${escapeHtml(user.picture)}" alt="" referrerpolicy="no-referrer">`
                : escapeHtml(initial);
            if (topAvatar) topAvatar.innerHTML = avatarMarkup;
            if (drwAvatar) drwAvatar.innerHTML = avatarMarkup;
            if (topName) topName.textContent = (user.name || user.email.split('@')[0]).slice(0, 14);
            if (drwName) drwName.textContent = user.name || user.email.split('@')[0];
            if (drwEmail) drwEmail.textContent = user.email;
            if (drwAdmin) drwAdmin.classList.toggle('hidden', !user.isAdmin);
        } else {
            if (topAvatar) topAvatar.textContent = 'א';
            if (drwAvatar) drwAvatar.textContent = 'א';
            if (topName) topName.textContent = 'כניסה';
            if (drwName) drwName.textContent = 'מצב אורח';
            if (drwEmail) drwEmail.textContent = 'התחבר עם Google לשמירת האירוע';
            if (drwAdmin) drwAdmin.classList.add('hidden');
        }

        const listEl = document.getElementById('proMyEventsList');
        const newEventBtn = document.getElementById('proToggleNewEventBtn');
        if (newEventBtn) newEventBtn.classList.toggle('hidden', !user);

        if (listEl) {
            if (!user) {
                listEl.innerHTML = `
                    <div class="text-xs font-bold text-slate-500 py-2 text-center">
                        התחבר עם Google כדי לנהל ולשמור את האירועים שלך.
                    </div>
                `;
            } else if (!workspaceState.events.length) {
                listEl.innerHTML = `
                    <div class="text-xs font-bold text-slate-500 py-2 text-center">
                        לחץ "+ אירוע חדש" לפתיחת האירוע הראשון שלך.
                    </div>
                `;
            } else {
                listEl.innerHTML = workspaceState.events.map((ev) => {
                    const isCurrent = String(ev.roomCode) === String(currentRoom);
                    return `
                        <button type="button" onclick="GameApp.switchWorkspaceEvent('${escapeHtml(ev.roomCode)}')"
                                class="pro-event-row ${isCurrent ? 'is-active' : ''}">
                            <div class="min-w-0 flex-1">
                                <div class="font-display font-black text-xs truncate">${escapeHtml(ev.hostTitle)}</div>
                                <div class="text-[10px] font-bold opacity-75">
                                    ${ev.paid ? 'אירוע מלא פעיל' : 'הצצה (3 שאלות)'} • ${ev.participantMode === 'individuals' ? 'עד 250' : 'קבוצות'}
                                </div>
                            </div>
                            ${isCurrent ? '<span class="text-[10px] font-black text-amber-700 shrink-0">פעיל ✓</span>' : '<span class="text-xs opacity-60 shrink-0">⬅️</span>'}
                        </button>
                    `;
                }).join('');
            }
        }

        const titleInput = document.getElementById('proQuickEventTitle');
        if (titleInput && data && typeof data.getEventBranding === 'function') {
            titleInput.value = data.getEventBranding().eventTitle || '';
        }

        const curMode = (data && typeof data.isIndividualsMode === 'function' && data.isIndividualsMode()) ? 'individuals' : 'teams';
        document.querySelectorAll('#proAccountDrawer [data-pro-pmode]').forEach((btn) => {
            btn.classList.toggle('is-active', btn.getAttribute('data-pro-pmode') === curMode);
        });

        const planBadge = document.getElementById('proPlanStatusBadge');
        const adminUnlockBtn = document.getElementById('proAdminUnlockBtn');
        const upgradeBtn = document.getElementById('proUpgradePlanBtn');
        const upgradePlansGroup = document.getElementById('proUpgradePlansGroup');
        const openAuthBtn = document.getElementById('proOpenAuthBtn');
        const logoutBtn = document.getElementById('proLogoutBtn');

        const isPreview = Boolean(data && typeof data.isPreviewOnly === 'function' && data.isPreviewOnly());
        const isPaid = activeEv ? Boolean(activeEv.paid) : !isPreview;

        if (planBadge) {
            planBadge.textContent = isPaid ? 'אירוע מלא פעיל ✓' : 'מצב הצצה (3 שאלות)';
            planBadge.className = isPaid
                ? 'px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-black'
                : 'px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-black';
        }

        if (adminUnlockBtn) {
            adminUnlockBtn.classList.toggle('hidden', !(user && user.isAdmin && !isPaid && currentRoom !== 'DEMO'));
        }
        const showUpgradeOptions = !isPaid && !Boolean(user && user.isAdmin);
        if (upgradePlansGroup) {
            upgradePlansGroup.classList.toggle('hidden', !showUpgradeOptions);
        }
        if (upgradeBtn) {
            upgradeBtn.classList.toggle('hidden', !showUpgradeOptions || Boolean(upgradePlansGroup));
            if (workspaceState.dodoConfigured) {
                upgradeBtn.href = '#upgrade';
                upgradeBtn.onclick = (e) => {
                    e.preventDefault();
                    openDodoCheckout('studio_499');
                };
            } else if (workspaceState.supportEmail) {
                upgradeBtn.onclick = null;
                upgradeBtn.href = `mailto:${workspaceState.supportEmail}?subject=${encodeURIComponent(`שדרוג אירוע מלא באור האירוע (#${currentRoom})`)}`;
            }
        }
        if (openAuthBtn) openAuthBtn.classList.toggle('hidden', Boolean(user));
        if (logoutBtn) logoutBtn.classList.toggle('hidden', !user);
    }

    function openDodoCheckout(planId = 'studio_499') {
        const data = getData();
        const plans = workspaceState.billingPlans || {};
        const selected = plans[planId] || plans.studio_499 || plans.web_249 || plans.pro_1690;

        if (!selected || !selected.checkoutUrl) {
            const roomCode = (data && data.ACTIVE_ROOM_CODE) || '';
            window.location.href = `mailto:${workspaceState.supportEmail}?subject=${encodeURIComponent(`שדרוג אירוע מלא באור האירוע (#${roomCode})`)}`;
            return false;
        }

        const roomCode = (data && data.ACTIVE_ROOM_CODE && data.ACTIVE_ROOM_CODE !== 'DEMO')
            ? String(data.ACTIVE_ROOM_CODE)
            : (workspaceState.activeEvent && workspaceState.activeEvent.roomCode) || '';
        const user = workspaceState.user || {};

        const params = new URLSearchParams();
        params.set('quantity', '1');
        params.set('paymentCurrency', 'ILS');
        if (roomCode) params.set('metadata_room_code', roomCode);
        if (user.email) {
            params.set('metadata_user_id', user.email);
            params.set('email', user.email);
        }
        if (user.name) params.set('fullName', user.name);

        const sep = selected.checkoutUrl.includes('?') ? '&' : '?';
        const fullUrl = `${selected.checkoutUrl}${sep}${params.toString()}`;
        window.open(fullUrl, '_blank', 'noopener,noreferrer');
        showToast('💳 דף התשלום המאובטח נפתח בלשונית חדשה — האירוע ייפתח כאן אוטומטית מיד עם האישור!');
        return true;
    }

    function handleEventUnlockedFromServer(msg = {}) {
        const data = getData();
        const audio = getAudio();

        if (data && typeof data.setRoomAccessState === 'function') {
            data.setRoomAccessState({ paid: true, previewOnly: false });
        }
        if (workspaceState.activeEvent) {
            workspaceState.activeEvent.paid = true;
            workspaceState.activeEvent.previewOnly = false;
        }
        if (Array.isArray(workspaceState.events) && msg.roomCode) {
            workspaceState.events.forEach((ev) => {
                if (String(ev.roomCode) === String(msg.roomCode)) {
                    ev.paid = true;
                    ev.previewOnly = false;
                }
            });
        }

        const demoMod = document.getElementById('demoUpgradeModal');
        if (demoMod) {
            demoMod.classList.add('hidden');
            demoMod.classList.remove('flex');
        }

        renderAccountDrawer();
        refreshCurrentView(true);

        if (audio) {
            audio.playSfx('fanfare');
            audio.burstConfetti(180);
        }
        showToast('🎉 התשלום אושר! כל 8 השלבים באירוע המלא פתוחים עכשיו!', 5000);
    }

    function handleEventLockedFromServer(msg = {}) {
        const data = getData();
        if (data && typeof data.setRoomAccessState === 'function') {
            data.setRoomAccessState({ paid: false, previewOnly: true });
        }
        if (workspaceState.activeEvent && (!msg.roomCode || String(workspaceState.activeEvent.roomCode) === String(msg.roomCode))) {
            workspaceState.activeEvent.paid = false;
            workspaceState.activeEvent.previewOnly = true;
        }
        if (Array.isArray(workspaceState.events) && msg.roomCode) {
            workspaceState.events.forEach((ev) => {
                if (String(ev.roomCode) === String(msg.roomCode)) {
                    ev.paid = false;
                    ev.previewOnly = true;
                }
            });
        }
        renderAccountDrawer();
        refreshCurrentView(true);
        const reasonTxt = msg.reason === 'refunded'
            ? 'האירוע הוחזר למצב הצצה בעקבות זיכוי כספי.'
            : 'תוקף המנוי הסתיים — האירוע הוחזר למצב הצצה (3 שאלות).';
        showToast(`🔒 ${reasonTxt}`, 5000);
    }

    function toggleAccountDrawer(forceOpen) {
        const drawer = document.getElementById('proAccountDrawer');
        const backdrop = document.getElementById('proAccountBackdrop');
        if (!drawer) return;

        const next = typeof forceOpen === 'boolean' ? forceOpen : !appState.accountDrawerOpen;
        appState.accountDrawerOpen = next;

        if (next) {
            toggleDirectorDrawer(false);
            renderAccountDrawer();
        }
        drawer.classList.toggle('is-open', next);
        if (backdrop) backdrop.classList.toggle('is-open', next);
    }

    function toggleNewEventForm(forceShow) {
        const form = document.getElementById('proNewEventForm');
        if (!form) return;
        const show = typeof forceShow === 'boolean' ? forceShow : form.classList.contains('hidden');
        form.classList.toggle('hidden', !show);
        if (show) document.getElementById('proNewEventTitleInput')?.focus();
    }

    async function createQuickWorkspaceEvent(event) {
        if (event) event.preventDefault();
        if (!workspaceState.user) {
            openProAuthOverlay();
            return;
        }
        const inp = document.getElementById('proNewEventTitleInput');
        const btn = document.getElementById('proCreateEventSubmitBtn');
        const title = (inp ? inp.value : '').trim();
        if (!title) return;

        if (btn) { btn.disabled = true; btn.textContent = '...'; }
        try {
            const res = await fetch('/api/workspace/new-event', {
                method: 'POST',
                headers: authHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ hostTitle: title })
            });
            const json = await res.json();
            if (!res.ok || !json || !json.ok || !json.event) {
                throw new Error((json && json.error) || 'שגיאה ביצירת האירוע');
            }
            showToast(`האירוע "${json.event.hostTitle}" מוכן! עובר לאולפן...`);
            window.location.href = `/studio?room=${encodeURIComponent(json.event.roomCode)}`;
        } catch (err) {
            showToast(`⚠️ ${err.message}`);
            if (btn) { btn.disabled = false; btn.textContent = 'צור'; }
        }
    }

    function switchWorkspaceEvent(roomCode) {
        const clean = String(roomCode || '').trim();
        if (!clean) return;
        const data = getData();
        if (data && String(data.ACTIVE_ROOM_CODE) === clean) {
            toggleAccountDrawer(false);
            return;
        }
        window.location.href = `/studio?room=${encodeURIComponent(clean)}`;
    }

    async function saveQuickEventTitle() {
        const data = getData();
        const clickers = getClickers();
        const inp = document.getElementById('proQuickEventTitle');
        const nextTitle = (inp ? inp.value : '').trim();
        if (!nextTitle || !data) return;

        data.saveSettings({ eventTitle: nextTitle });
        syncEventBrandingUI();
        if (clickers && typeof clickers.syncStateToServer === 'function') {
            clickers.syncStateToServer();
        }
        if (appState.currentView === 'home') {
            const views = getViews();
            if (views) views.renderHome();
        }

        if (workspaceState.user && data.ACTIVE_ROOM_CODE && data.ACTIVE_ROOM_CODE !== 'DEMO') {
            try {
                const res = await fetch(`/api/workspace/event/${encodeURIComponent(data.ACTIVE_ROOM_CODE)}/update`, {
                    method: 'POST',
                    headers: authHeaders({ 'Content-Type': 'application/json' }),
                    body: JSON.stringify({ hostTitle: nextTitle })
                });
                const json = await res.json();
                if (res.ok && json && json.ok && Array.isArray(json.events)) {
                    workspaceState.events = json.events;
                    workspaceState.activeEvent = json.event || workspaceState.activeEvent;
                    renderAccountDrawer();
                }
            } catch (err) {}
        }

        saveRoomContentToCloud({ showToast: false });
        showToast('שם האירוע עודכן!');
    }

    async function setWorkspaceParticipantMode(mode) {
        const data = getData();
        const clickers = getClickers();
        const audio = getAudio();
        if (!data || typeof data.setParticipantMode !== 'function') return;

        const nextMode = data.setParticipantMode(mode);
        renderAccountDrawer();
        renderScoreboard();
        if (clickers && typeof clickers.syncStateToServer === 'function') {
            clickers.syncStateToServer();
        }
        if (workspaceState.user && data.ACTIVE_ROOM_CODE && data.ACTIVE_ROOM_CODE !== 'DEMO') {
            fetch(`/api/workspace/event/${encodeURIComponent(data.ACTIVE_ROOM_CODE)}/update`, {
                method: 'POST',
                headers: authHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ participantMode: nextMode })
            }).catch(() => {});
        }
        if (audio) audio.playSfx('click');
        showToast(nextMode === 'individuals' ? 'מצב קהל גדול (עד 250) הופעל!' : 'מצב קבוצות (2–20) הופעל!');
    }

    async function redeemVipCode(){const d=getData(),i=document.getElementById("proVipCodeInput"),c=(i?i.value:"").trim(),rc=(d&&d.ACTIVE_ROOM_CODE)||(workspaceState.activeEvent&&workspaceState.activeEvent.roomCode)||"";if(!c)return showToast("🎁 הזן קוד חברים");if(!rc||rc==="DEMO")return showToast("⚠️ יש להתחבר לאירוע אישי");try{const r=await fetch("/api/billing/redeem-code",{method:"POST",headers:authHeaders({"Content-Type":"application/json"}),body:JSON.stringify({roomCode:rc,code:c})}),j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||"קוד שגוי");if(i)i.value="";handleEventUnlockedFromServer({roomCode:rc,plan:"studio_499"});}catch(e){showToast("⚠️ "+e.message);}}
    async function unlockCurrentEventAsAdmin() {
        const data = getData();
        if (!data || !workspaceState.user || !workspaceState.user.isAdmin) return;
        const code = data.ACTIVE_ROOM_CODE;
        try {
            const res = await fetch(`/api/portal/events/${encodeURIComponent(code)}/unlock`, {
                method: 'POST',
                headers: authHeaders({ 'Content-Type': 'application/json' })
            });
            const json = await res.json();
            if (!res.ok || !json || !json.ok) {
                throw new Error((json && json.error) || 'שגיאה בשחרור האירוע');
            }
            if (typeof data.setRoomAccessState === 'function') {
                data.setRoomAccessState({ paid: true, previewOnly: false });
            }
            if (workspaceState.activeEvent) {
                workspaceState.activeEvent.paid = true;
                workspaceState.activeEvent.previewOnly = false;
            }
            renderAccountDrawer();
            refreshCurrentView(true);
            showToast('האירוע שוחרר במלואו!');
        } catch (err) {
            showToast(`⚠️ ${err.message}`);
        }
    }

    function logoutAccount() {
        try {
            localStorage.removeItem(AUTH_TOKEN_KEY);
            const data = getData();
            const code = data && data.ACTIVE_ROOM_CODE;
            if (code && code !== 'DEMO') {
                Object.keys(localStorage).forEach((k) => {
                    if (k.includes(`_room_${code}`) || (code === '2026' && k.startsWith('hanukkah_v3_'))) {
                        localStorage.removeItem(k);
                    }
                });
            }
        } catch (e) {}
        workspaceState.token = '';
        workspaceState.user = null;
        workspaceState.events = [];
        workspaceState.activeEvent = null;
        toggleAccountDrawer(false);
        showToast('התנתקת מהחשבון — עובר למצב הצצה...');
        window.location.replace('/studio?room=DEMO');
    }

    function openAccountOrUpgrade() {
        const modal = document.getElementById('demoUpgradeModal');
        if (modal) {
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }
        if (!workspaceState.user) {
            openProAuthOverlay();
        } else {
            toggleAccountDrawer(true);
        }
    }

    function openShareSheet() {
        const modal = document.getElementById('proShareSheetModal');
        const qrImg = document.getElementById('proShareQrImg');
        const pinBadge = document.getElementById('proSharePinBadge');
        const clickers = getClickers();
        const data = getData();

        if (clickers) {
            const shareUrl = clickers.buildOverseasShareUrl();
            if (qrImg) qrImg.src = clickers.buildQrImageUrl(shareUrl);
        }
        if (pinBadge && data) {
            const pin = (data.getSettings && data.getSettings().familyPin) || '2026';
            pinBadge.textContent = `קוד כניסה: ${pin}`;
        }
        syncPhoneDisplays();

        appState.shareSheetOpen = true;
        if (modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
        }
    }

    function closeShareSheet() {
        appState.shareSheetOpen = false;
        const modal = document.getElementById('proShareSheetModal');
        if (modal) {
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }
    }

    function shareToWhatsApp() {
        const clickers = getClickers();
        const data = getData();
        const settings = data ? data.getSettings() : {};
        const branding = data && typeof data.getEventBranding === 'function' ? data.getEventBranding() : { eventTitle: 'אור האירוע' };
        const playUrl = clickers ? clickers.buildOverseasShareUrl() : `${window.location.origin}/play`;
        const regUrl = clickers ? clickers.buildRegisterShareUrl() : `${window.location.origin}/register`;
        const pin = settings.familyPin || '2026';

        const text = [
            `🎉 מוזמנים לשחק יחד ב-${branding.eventTitle}!`,
            `📱 שלט קליקר חי בסמארטפון (בלי לחייג):`,
            playUrl,
            `☎️ בעלי טלפון כשר — רישום מהיר ב-10 שניות:`,
            regUrl,
            `🔑 קוד כניסה (PIN): ${pin}`
        ].join('\n');

        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    }

    // =========================================================================
    // 3. עולמות הצבע ל-8 השלבים, תפאורה דינמית, Clean TV Mode ומגירה מתקדמת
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

    function syncFloatingPillUI() {
        const audio = getAudio();

        const pauseBtn = document.getElementById('pillPauseBtn');
        if (pauseBtn) {
            pauseBtn.textContent = appState.globalFrozen ? '▶️ המשך' : '⏸️ עצור';
        }

        const muteBtn = document.getElementById('pillMuteBtn');
        if (muteBtn) {
            const isMuted = Boolean(audio && typeof audio.isMasterMuted === 'function' && audio.isMasterMuted());
            muteBtn.textContent = isMuted ? '🔇 מושתק' : '🔊 שמע';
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

        if (iconEl) iconEl.textContent = theme.icon || stage.icon || '✨';
        if (tagEl) tagEl.textContent = theme.badge || `שלב ${stage.id}`;
        if (titleEl) titleEl.textContent = theme.title || stage.title;
        if (subEl) subEl.textContent = theme.subtitle || '';

        overlay.classList.remove('hidden');
        overlay.classList.add('flex');

        if (audio) {
            audio.playSfx('candle');
            audio.burstGoldSparks(75);
            const isPrivateHanukkah = Boolean(data && data.IS_PRIVATE_HOME_ROOM && !data.getSettings().commercialMode);
            if (isPrivateHanukkah && [1, 2, 5].includes(Number(stage.id))) {
                audio.playHost('host_candle_lit', { interrupt: true });
            }
        }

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
        const icon = preset.icon || '✨';

        if (document && document.body) {
            document.body.setAttribute('data-event-theme', b.eventPreset || 'universal');
        }

        document.title = `${b.eventTitle} ${icon} אור האירוע Pro`;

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
        if (gateIcon) gateIcon.textContent = icon;
        if (gateBadge) gateBadge.textContent = `${b.eventSubtitle} • שידור חי`;
        if (gateTitle) gateTitle.textContent = b.eventTitle;

        const footerHomeBtn = document.getElementById('footerHomeBtn');
        if (footerHomeBtn) {
            footerHomeBtn.textContent = isMenorah ? 'חנוכייה' : 'במה ראשית';
        }

        const finaleBtn = document.getElementById('drawerFinaleCeremonyBtn');
        if (finaleBtn) {
            finaleBtn.classList.toggle('hidden', Boolean(b.commercialMode));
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
    // 3B. מגירת ההגדרות המתקדמות (#directorDrawer), DEMO, שלט-ספה ושדרן AI
    // =========================================================================
    function showDemoUpgradeModal() {
        const clickers = getClickers();
        if (clickers) clickers.stopRound('idle');
        const modal = document.getElementById('demoUpgradeModal');
        if (modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
        }
    }

    function closeDemoUpgradeModal() {
        const modal = document.getElementById('demoUpgradeModal');
        if (modal) {
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }
        const data = getData();
        if (data && typeof data.resetPreviewCounter === 'function') {
            data.resetPreviewCounter();
        }
        goHome();
    }

    function handleRemoteCommand(cmd) {
        const audio = getAudio();
        const clickers = getClickers();
        switch (String(cmd || '').trim()) {
            case 'toggle_freeze':
                toggleGlobalFreeze('שלט-ספה');
                break;
            case 'next':
                if (!appState.globalFrozen) handleSmartAdvanceKey();
                break;
            case 'prev':
                if (!appState.globalFrozen && appState.currentView === 'stage') prevItem();
                break;
            case 'toggle_mute':
                if (audio) audio.toggleMasterMute();
                syncFloatingPillUI();
                break;
            case 'skip_read':
                if (!appState.globalFrozen && clickers) clickers.skipReadDelay();
                break;
            case 'reveal':
                if (!appState.globalFrozen && clickers && clickers.getPhase() === 'answering') {
                    clickers.closeAndReveal();
                }
                break;
            default:
                break;
        }
    }

    function runStudioQuickTest() {
        const audio = getAudio();
        if (audio) {
            audio.unlockAudio();
            audio.playSfx('fanfare');
            audio.burstConfetti(110);
            audio.burstGoldSparks(65);
        }
        showToast('🎬 בדיקת אולפן עברה בהצלחה! שמע + קונפטי + תצוגה פעילים!');
    }

    function syncDrawerTogglesUI() {
        const data = getData();
        const s = data ? data.getSettings() : {};
        const isClean = s.cleanTvMode !== false;

        if (document && document.body) {
            document.body.classList.toggle('clean-tv-mode', isClean);
        }

        const cleanBtn = document.getElementById('cleanTvToggleBtn');
        if (cleanBtn) {
            cleanBtn.textContent = isClean ? '📺 מסך נקי: פעיל' : '📺 מסך נקי: כבוי';
        }

        const roastLbl = document.getElementById('roastQuickToggleLabel');
        if (roastLbl) {
            roastLbl.textContent = s.aiRoastsEnabled !== false ? 'עקיצות: פעיל' : 'עקיצות: כבוי';
        }
        syncHybridAiUI();
    }

    function toggleDirectorDrawer(forceOpen) {
        const drawer = document.getElementById('directorDrawer');
        const backdrop = document.getElementById('directorDrawerBackdrop');
        if (!drawer) return;

        const next = typeof forceOpen === 'boolean' ? forceOpen : !appState.drawerOpen;
        appState.drawerOpen = next;

        if (next) {
            toggleAccountDrawer(false);
            syncDrawerTogglesUI();
            syncAutoDjUI();
            syncHybridAiUI();
        }

        drawer.classList.toggle('drawer-open', next);
        if (backdrop) backdrop.classList.toggle('hidden', !next);
    }

    function toggleCleanTvMode() {
        const data = getData();
        if (!data) return;
        const cur = data.getSettings().cleanTvMode !== false;
        data.saveSettings({ cleanTvMode: !cur });
        syncDrawerTogglesUI();
        showToast(!cur ? '📺 מצב מסך נקי הופעל' : '🖥️ מצב כל הכפתורים הופעל');
    }

    function toggleAiRoastsQuick() {
        const data = getData();
        if (!data) return;
        const cur = data.getSettings().aiRoastsEnabled !== false;
        data.saveSettings({ aiRoastsEnabled: !cur });
        syncDrawerTogglesUI();
        showToast(!cur ? '😈 עקיצות ההומור הופעלו!' : '🔇 עקיצות ההומור הושתקו');
    }

    function syncHybridAiUI(stateOverride) {
        const audio = getAudio();
        const st = stateOverride || (audio && typeof audio.getHybridAiState === 'function' ? audio.getHybridAiState() : null);
        if (!st) return;

        const lbl = document.getElementById('hybridAiQuickToggleLabel');
        const pill = document.getElementById('hybridAiQuickStatusPill');
        if (lbl) {
            lbl.textContent = st.enabled ? '🤖 שדרן AI היברידי: פעיל' : '🤖 שדרן AI היברידי: כבוי';
        }
        if (pill) {
            pill.textContent = !st.enabled
                ? 'כבוי'
                : st.status === 'ready'
                    ? `מוכן (${st.cachedCount})`
                    : st.status === 'precaching'
                        ? 'מכין...'
                        : 'היברידי';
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
        if (audio && typeof audio.toggleHybridAiHost === 'function') {
            audio.toggleHybridAiHost();
            syncHybridAiUI();
        }
    }

    function triggerManualRoast() {
        const data = getData();
        const clickers = getClickers();
        const audio = getAudio();
        if (!data || typeof data.pickRandomRoastHouse !== 'function') return;

        const roast = data.pickRandomRoastHouse();
        if (!roast) return;
        data.markHouseRoasted(roast.houseId);

        if (clickers) clickers.showAiRoastBanner(roast, 4600);
        if (audio && typeof audio.playHybridHouseVoice === 'function') {
            const roomCode = clickers ? clickers.getRoomCode() : data.ACTIVE_ROOM_CODE;
            audio.playHybridHouseVoice(roomCode, roast.houseId, 'roast', { interrupt: true });
        }
    }

    function triggerManualAiCommentary() {
        const data = getData();
        const clickers = getClickers();
        if (!clickers || typeof clickers.triggerLiveAiCommentary !== 'function') return;

        const top = data ? data.getTop3Houses() : [];
        clickers.triggerLiveAiCommentary({
            eventType: 'close_race',
            leaderName: top[0] ? top[0].shortName : 'המובילים',
            runnerUpName: top[1] ? top[1].shortName : 'המתחרים',
            gap: top[0] && top[1] ? Math.max(0, Number(top[0].score || 0) - Number(top[1].score || 0)) : 0
        }, { force: true, interrupt: true });
    }

    function startFinaleCeremony() {
        toggleDirectorDrawer(false);
        const views = getViews();
        if (views && typeof views.startFinaleThanksCeremony === 'function') {
            views.startFinaleThanksCeremony();
        }
    }

    function playSingleThanksClip(clipKey) {
        const audio = getAudio();
        if (audio && clipKey) {
            audio.playHost(clipKey, { interrupt: true });
        }
    }

    // =========================================================================
    // 3C. חיווט Auto-DJ במגירת ההגדרות המתקדמות
    // =========================================================================
    function syncAutoDjUI(stateOverride) {
        const audio = getAudio();
        const st = stateOverride || (audio && typeof audio.getAutoDjState === 'function' ? audio.getAutoDjState() : null);
        if (!st) return;

        const nowLbl = document.getElementById('bgmNowPlayingLabel');
        if (nowLbl) {
            nowLbl.textContent = st.bgmPlaying
                ? (st.currentBgmLabel || 'מתנגן')
                : (st.currentBgmLabel && st.currentBgmLabel !== 'מושהה' ? `⏸️ ${st.currentBgmLabel}` : 'מושהה');
        }

        const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = Boolean(v); };
        setChk('toggleAutoDj', st.autoDjEnabled);
        setChk('toggleCandleBgm', st.candleBgmEnabled);
        setChk('toggleMidgameTrance', st.midgameTranceAfterCandle4);
        setChk('toggleAutoDucking', st.autoDuckingEnabled);

        const pct = Math.max(5, Math.min(100, Math.round((Number(st.bgmVolume ?? 0.35)) * 100)));
        const volSlider = document.getElementById('bgmVolumeSlider');
        const volPct = document.getElementById('bgmVolumePercent');
        if (volSlider && Number(volSlider.value) !== pct) volSlider.value = String(pct);
        if (volPct) volPct.textContent = `${pct}%`;

        document.querySelectorAll('#autoDjDrawerSection [data-bgm-track]').forEach((btn) => {
            const key = btn.getAttribute('data-bgm-track');
            const isActive = Boolean(st.bgmPlaying && st.currentBgmKey && key === st.currentBgmKey);
            btn.classList.toggle('ring-2', isActive);
            btn.classList.toggle('ring-amber-300', isActive);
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

        try {
            const savedRaw = window.localStorage.getItem(STORAGE_AUTODJ_PREFS_KEY);
            if (savedRaw) {
                const parsed = JSON.parse(savedRaw);
                if (typeof parsed.autoDjEnabled === 'boolean' && typeof audio.setAutoDjEnabled === 'function') audio.setAutoDjEnabled(parsed.autoDjEnabled);
                if (typeof parsed.candleBgmEnabled === 'boolean' && typeof audio.setCandleBgmEnabled === 'function') audio.setCandleBgmEnabled(parsed.candleBgmEnabled);
                if (typeof parsed.midgameTranceAfterCandle4 === 'boolean' && typeof audio.setMidgameTranceEnabled === 'function') audio.setMidgameTranceEnabled(parsed.midgameTranceAfterCandle4);
                if (typeof parsed.autoDuckingEnabled === 'boolean' && typeof audio.setAutoDuckingEnabled === 'function') audio.setAutoDuckingEnabled(parsed.autoDuckingEnabled);
            }
        } catch (err) {}

        const bindChk = (id, fn) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('change', () => { fn(Boolean(el.checked)); audio.playSfx('click'); });
        };
        bindChk('toggleAutoDj', (v) => audio.setAutoDjEnabled && audio.setAutoDjEnabled(v));
        bindChk('toggleCandleBgm', (v) => audio.setCandleBgmEnabled && audio.setCandleBgmEnabled(v));
        bindChk('toggleMidgameTrance', (v) => audio.setMidgameTranceEnabled && audio.setMidgameTranceEnabled(v));
        bindChk('toggleAutoDucking', (v) => audio.setAutoDuckingEnabled && audio.setAutoDuckingEnabled(v));

        const volSlider = document.getElementById('bgmVolumeSlider');
        if (volSlider) {
            volSlider.addEventListener('input', () => {
                const pct = Math.max(5, Math.min(100, Number(volSlider.value) || 35));
                const volPct = document.getElementById('bgmVolumePercent');
                if (volPct) volPct.textContent = `${pct}%`;
                if (typeof audio.setBgmMasterVolume === 'function') audio.setBgmMasterVolume(pct / 100);
            });
        }

        document.querySelectorAll('#autoDjDrawerSection [data-bgm-track]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const trackKey = btn.getAttribute('data-bgm-track');
                if (!trackKey) return;
                if (typeof audio.unlockAudio === 'function') audio.unlockAudio();
                if (typeof audio.playBgmByTrackKey === 'function') audio.playBgmByTrackKey(trackKey, 1400);
            });
        });

        const fadeOutBtn = document.getElementById('bgmFadeOutBtn');
        if (fadeOutBtn) {
            fadeOutBtn.addEventListener('click', () => {
                if (typeof audio.fadeOutBgm === 'function') audio.fadeOutBgm(1800);
            });
        }

        if (typeof audio.onAutoDjChange === 'function') {
            audio.onAutoDjChange((st) => syncAutoDjUI(st));
        }
        syncAutoDjUI();
    }

    // =========================================================================
    // 4. הקפאת תוכנית גלובלית (P)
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

        const icon = document.getElementById('globalFreezeIcon');
        if (icon) icon.textContent = frozen ? '▶️' : '⏸️';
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
            showToast('⏸️ התוכנית בהפסקה');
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
            showToast('▶️ ממשיכים!');
        }

        return appState.globalFrozen;
    }

    function toggleGlobalFreeze(reason = '') {
        return setGlobalFreeze(!appState.globalFrozen, reason);
    }

    // =========================================================================
    // 5. הזנקת שידור חי (או כניסה שקטה להכנת האירוע)
    // =========================================================================
    const wizardState = { preset: 'universal', mode: 'teams' };

    function markWizardCompletedForRoom() {
        try {
            const data = getData();
            const code = data && data.ACTIVE_ROOM_CODE;
            if (code && code !== 'DEMO') {
                localStorage.setItem(`or_haerua_wiz_done_${code}`, '1');
            }
        } catch (e) {}
    }

    function updateWizardStep1UI() {
        document.querySelectorAll('#wizPresetsGrid [data-wiz-preset]').forEach((btn) => {
            const isSel = btn.getAttribute('data-wiz-preset') === wizardState.preset;
            btn.classList.toggle('border-amber-400', isSel);
            btn.classList.toggle('bg-amber-50', isSel);
            btn.classList.toggle('border-slate-200', !isSel);
            btn.classList.toggle('bg-white', !isSel);
        });
        document.querySelectorAll('#wizardStep1 [data-wiz-mode]').forEach((btn) => {
            const isSel = btn.getAttribute('data-wiz-mode') === wizardState.mode;
            btn.classList.toggle('border-amber-400', isSel);
            btn.classList.toggle('bg-amber-50', isSel);
            btn.classList.toggle('text-slate-900', isSel);
            btn.classList.toggle('border-slate-200', !isSel);
            btn.classList.toggle('bg-white', !isSel);
            btn.classList.toggle('text-slate-700', !isSel);
        });
    }

    function updateWizardHubUI() {
        const data = getData();
        if (!data) return;
        const stages = data.getStages ? data.getStages() : [];
        let totalQ = 0;
        stages.forEach((s) => {
            totalQ += Array.isArray(s.items) ? s.items.length : (Array.isArray(s.choices) ? s.choices.length : 0);
        });
        const activeEv = workspaceState.activeEvent;
        const hasCustom = Boolean((activeEv && activeEv.hasCustomContent) || data.IS_PRIVATE_HOME_ROOM || totalQ > 12);
        const iconEl = document.getElementById('wizContentCheckIcon');
        const txtEl = document.getElementById('wizContentStatusText');
        if (iconEl) iconEl.textContent = hasCustom ? '✅' : '📝';
        if (txtEl) txtEl.textContent = `1. תוכן ושאלות המשחק (${stages.length} שלבים • ${totalQ} פריטים)`;

        const upgRow = document.getElementById('wizUpgradeRow');
        const isPreview = Boolean(typeof data.isPreviewOnly === 'function' && data.isPreviewOnly());
        const isAdmin = Boolean(workspaceState.user && workspaceState.user.isAdmin);
        if (upgRow) {
            upgRow.classList.toggle('hidden', !isPreview || isAdmin || Boolean(data.IS_PRIVATE_HOME_ROOM));
        }
    }

    function syncStartGateMode(forcedStep = null) {
        const gate = document.getElementById('studioStartGate');
        const authOv = document.getElementById('proAuthOverlay');
        if (!gate) return;

        if (authOv && !authOv.classList.contains('hidden')) {
            gate.classList.add('hidden');
            return;
        }
        if (appState.broadcastStarted && forcedStep === null) return;

        gate.classList.remove('hidden');
        gate.classList.add('flex');

        const vDemo = document.getElementById('wizardDemoView');
        const v1 = document.getElementById('wizardStep1');
        const v2 = document.getElementById('wizardStep2');
        const v3 = document.getElementById('wizardStep3Hub');
        [vDemo, v1, v2, v3].forEach((el) => { if (el) el.classList.add('hidden'); });

        const data = getData();
        const isDemo = Boolean(data && data.IS_DEMO_ROOM);
        if (isDemo) {
            if (vDemo) vDemo.classList.remove('hidden');
            return;
        }

        let step = forcedStep;
        if (step === null) {
            const code = (data && data.ACTIVE_ROOM_CODE) || '';
            let wizDone = false;
            try { wizDone = localStorage.getItem(`or_haerua_wiz_done_${code}`) === '1'; } catch (e) {}
            const activeEv = workspaceState.activeEvent;
            const hasCloudContent = Boolean(activeEv && activeEv.hasCustomContent);
            const isNewEvent = Boolean(code && code !== '2026' && !wizDone && !hasCloudContent);
            step = isNewEvent ? 1 : 3;
        }

        if (step === 1) {
            if (data) {
                const b = data.getEventBranding ? data.getEventBranding() : {};
                wizardState.preset = b.eventPreset || 'universal';
                wizardState.mode = (data.isIndividualsMode && data.isIndividualsMode()) ? 'individuals' : 'teams';
                const titleInp = document.getElementById('wizEventTitleInput');
                if (titleInp && b.eventTitle && b.eventTitle !== 'אור האירוע') {
                    titleInp.value = b.eventTitle;
                }
            }
            updateWizardStep1UI();
            if (v1) v1.classList.remove('hidden');
        } else if (step === 2) {
            if (v2) v2.classList.remove('hidden');
        } else {
            updateWizardHubUI();
            if (v3) v3.classList.remove('hidden');
        }
    }

    function showWizardStep(stepNum) {
        const n = Number(stepNum) || 3;
        if (n === 3) markWizardCompletedForRoom();
        syncStartGateMode(n);
    }

    function selectWizardPreset(presetId) {
        wizardState.preset = String(presetId || 'universal');
        updateWizardStep1UI();
        const audio = getAudio();
        if (audio) audio.playSfx('click');
    }

    function selectWizardMode(mode) {
        wizardState.mode = mode === 'individuals' ? 'individuals' : 'teams';
        updateWizardStep1UI();
        const audio = getAudio();
        if (audio) audio.playSfx('click');
    }

    function wizardNextToStep2() {
        const data = getData();
        const titleInp = document.getElementById('wizEventTitleInput');
        const typedTitle = (titleInp ? titleInp.value : '').trim();

        if (data && typeof data.applyEventPreset === 'function') {
            data.applyEventPreset(wizardState.preset, {
                applyDefaultTexts: !typedTitle,
                eventTitle: typedTitle || undefined
            });
        }
        if (typedTitle && data) {
            data.saveSettings({ eventTitle: typedTitle });
            const quickInp = document.getElementById('proQuickEventTitle');
            if (quickInp) quickInp.value = typedTitle;
            saveQuickEventTitle();
        }
        setWorkspaceParticipantMode(wizardState.mode);
        syncEventBrandingUI();
        syncStartGateMode(2);
    }

    function wizardLaunchAi() {
        markWizardCompletedForRoom();
        startStudioBroadcast(false, 'home', { silent: true });
        if (window.QuestionEditor && typeof window.QuestionEditor.openModal === 'function') {
            window.QuestionEditor.openModal('ai_wizard');
        }
    }

    function wizardLaunchTemplate() {
        markWizardCompletedForRoom();
        startStudioBroadcast(false, 'home', { silent: true });
        if (window.QuestionEditor && typeof window.QuestionEditor.openModal === 'function') {
            window.QuestionEditor.openModal('questions');
        }
    }
    function startStudioBroadcast(enterFullscreen = true, targetView = 'home', options = {}) {
        appState.broadcastStarted = true;
        const isSilent = Boolean(options && options.silent);

        const gate = document.getElementById('studioStartGate');
        if (gate) {
            gate.classList.add('hidden');
            gate.classList.remove('flex');
        }

        if (enterFullscreen && !isSilent) {
            try {
                if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
                    document.documentElement.requestFullscreen().catch(() => {});
                }
            } catch (err) {}
        }

        const audio = getAudio();
        const data = getData();
        if (targetView === 'lobby') {
            openLobby({ keepHostVoice: !isSilent });
        } else {
            goHome({ keepHostVoice: !isSilent });
        }

        if (isSilent) {
            showToast('🖥️ נכנסת לאולפן במצב שקט — מוכן להכנת המשחק!');
            return;
        }

        if (audio) {
            const djState = typeof audio.getAutoDjState === 'function' ? audio.getAutoDjState() : null;
            if (!djState || !djState.autoDjEnabled) {
                audio.startBgm();
            }
            audio.burstGoldSparks(80);
            const isPrivateHanukkah = Boolean(data && data.IS_PRIVATE_HOME_ROOM && !data.getSettings().commercialMode);
            if (isPrivateHanukkah) {
                audio.playHost('host_welcome', { interrupt: true, maxDurationMs: 20000 });
            }
        }
    }

    // =========================================================================
    // 6. ניווט בין הלובי, הבמה הראשית, השלבים, מצעד המהפכים והפודיום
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

        if (views && typeof views.renderLobby === 'function') views.renderLobby();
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

        if (appState.currentView === 'lobby') {
            openStage(1, 0);
            return;
        }

        if (appState.currentView === 'home') {
            const stages = data.getStages();
            const isPreview = typeof data.isPreviewOnly === 'function' && data.isPreviewOnly();
            const nextUnlit = stages.find((s) =>
                !data.isCandleLit(s.id) &&
                (typeof data.isStageAllowedInPreview !== 'function' || data.isStageAllowedInPreview(s.id))
            );
            if (nextUnlit) openStage(nextUnlit.id, 0);
            else if (isPreview) openStage(1, 0);
            else openPodium();
            return;
        }

        if (appState.currentView === 'stage' && appState.activeStageId === 7) {
            if (views && typeof views.spinWheel === 'function') views.spinWheel();
            return;
        }

        if (appState.currentView === 'stage' && appState.activeStageId === 8) {
            if (views && typeof views.isNoaBonusGiven === 'function' && views.isNoaBonusGiven()) {
                openPodium();
            } else if (views && typeof views.triggerNoaChoice === 'function') {
                const st8 = data.getStage(8);
                const firstChoiceId = (st8 && Array.isArray(st8.choices) && st8.choices[0] && st8.choices[0].id) || 'finale_sweet';
                views.triggerNoaChoice(firstChoiceId);
            }
            return;
        }

        handleSmartAdvanceKey();
    }

    function refreshCurrentView(skipGoldenAlert = false) {
        syncPhoneDisplays();
        syncEventBrandingUI();
        syncDrawerTogglesUI();
        renderScoreboard();
        if (appState.currentView === 'lobby') openLobby();
        else if (appState.currentView === 'home') goHome();
        else if (appState.currentView === 'stage' && appState.activeStageId) {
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
    // 7. לוח הניקוד התחתון החכם (2–20 קבוצות, או Top 10 לקהל גדול עד 250)
    // =========================================================================
    function getScoreboardGridClass(count) {
        const n = Number(count) || 0;
        if (n <= 2) return 'grid grid-cols-2 gap-1.5';
        if (n <= 4) return 'grid grid-cols-2 sm:grid-cols-4 gap-1.5';
        if (n <= 5) return 'grid grid-cols-2 sm:grid-cols-5 gap-1.5';
        if (n <= 6) return 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5';
        if (n <= 8) return 'grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5';
        if (n <= 10) return 'grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-1.5';
        if (n <= 12) return 'grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-1';
        if (n <= 16) return 'grid grid-cols-4 sm:grid-cols-8 gap-1';
        return 'grid grid-cols-4 sm:grid-cols-5 lg:grid-cols-10 gap-1';
    }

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
                modeBadge.textContent = `Top 10 מתוך ${sb.totalCount}`;
                modeBadge.classList.remove('hidden');
            } else if (typeof data.isIndividualsMode === 'function' && data.isIndividualsMode()) {
                modeBadge.textContent = `${sb.totalCount} משתתפים`;
                modeBadge.classList.remove('hidden');
            } else {
                modeBadge.classList.add('hidden');
            }
        }

        if (houses.length === 0) {
            grid.className = 'w-full';
            grid.innerHTML = `
                <div class="rounded-xl bg-slate-100 border border-slate-300 px-4 py-2 text-center text-xs font-bold text-slate-700">
                    מצב קהל גדול פתוח (עד 250 משתתפים) — לחץ "הזמן אורחים" להצגת הברקוד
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
            const rankPrefix = sb.isTopSlice ? `<span class="text-[10px] font-black text-amber-700 shrink-0">${medals[idx] || `#${idx + 1}`}</span>` : '';

            return `
                <div id="houseCard_${h.id}"
                     onclick="GameApp.adjustScore(${h.id}, 5)"
                     class="house-card ${isLeading ? 'house-card-leading' : ''} ${hasVoted ? 'house-card-voted' : ''} rounded-xl ${isCompact ? 'px-1.5 py-1' : 'px-2 py-1.5'} cursor-pointer flex items-center justify-between gap-1 select-none"
                     title="${escapeHtml(h.name)} • +5 נק׳">
                    ${delta > 0 ? `<span class="score-float-pop">+${delta}</span>` : ''}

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
                                ${h.streak >= 2 ? `<span class="text-[10px] font-black text-orange-600">🔥${h.streak}</span>` : ''}
                            </div>
                        </div>
                    </div>

                    <button onclick="event.stopPropagation(); GameApp.adjustScore(${h.id}, -5)"
                            class="w-5 h-5 rounded-md bg-slate-200 hover:bg-rose-600 text-slate-700 hover:text-white text-xs font-black flex items-center justify-center shrink-0 transition"
                            title="-5 נק׳">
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
    // 8. חלוניות אישור, קיצורי מקלדת ומסך מלא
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

        if (iconEl) iconEl.textContent = '🔄';
        if (titleEl) titleEl.textContent = 'איפוס ניקוד המשחק';
        if (textEl) textEl.textContent = 'לאפס את כל הניקוד ולהתחיל משחק חדש? (השאלות והגדרות האירוע יישמרו).';
        if (btnsEl) {
            btnsEl.innerHTML = `
                <button onclick="GameApp.closeModal()" class="pro-action-btn px-5 py-2 text-xs">ביטול</button>
                <button onclick="GameApp.confirmResetGame()" class="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs transition">כן, אפס</button>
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
        showToast('המשחק אופס ומוכן!');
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
    // 9. מנוע קיצורי המקלדת ואתחול
    // =========================================================================
    function isBlockingModalOpen() {
        const ids = [
            'proAuthOverlay',
            'proShareSheetModal',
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
            if (views && !views.isPodiumFullyRevealed()) views.revealAllPodiumNow();
            return;
        }
        if (appState.currentView === 'stage' && clickers) {
            const phase = clickers.getPhase();
            if (phase === 'golden_alert' || phase === 'reading') { clickers.skipReadDelay(); return; }
            if (phase === 'answering') { clickers.closeAndReveal(); return; }
            if (phase === 'revealed' || appState.activeStageId === 3) nextItem();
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
                    if (views && typeof views.stopFinaleThanksCeremony === 'function') views.stopFinaleThanksCeremony(true);
                }
                toggleAccountDrawer(false);
                closeShareSheet();
                toggleDirectorDrawer(false);
                toggleShortcutsModal(false);
                if (views) views.closeGiantWinnerOverlay(true);
                const demoMod = document.getElementById('demoUpgradeModal');
                if (demoMod && !demoMod.classList.contains('hidden')) closeDemoUpgradeModal();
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

            if (e.code === 'KeyB') { e.preventDefault(); toggleDirectorDrawer(); return; }
            if (e.code === 'KeyP' || e.code === 'Pause') { e.preventDefault(); toggleGlobalFreeze(); return; }
            if (e.code === 'KeyM') { e.preventDefault(); if (audio) audio.toggleMasterMute(); syncFloatingPillUI(); return; }

            if (e.shiftKey && audio) {
                if (e.code === 'Digit1') { e.preventDefault(); audio.playSoundboard('applause'); return; }
                if (e.code === 'Digit2') { e.preventDefault(); audio.playSoundboard('drumroll'); return; }
                if (e.code === 'Digit3') { e.preventDefault(); audio.playSoundboard('fanfare'); return; }
            }

            if (e.code === 'KeyL') {
                e.preventDefault();
                toggleDirectorDrawer(false);
                if (appState.currentView === 'lobby') goHome();
                else openLobby();
                return;
            }
            if (e.code === 'KeyV') { e.preventDefault(); if (clickers) clickers.toggleVideoPip(); return; }
            if (e.code === 'KeyF') { e.preventDefault(); toggleFullscreen(); return; }

            if (e.code === 'KeyR' && appState.currentView === 'stage' && clickers) {
                e.preventDefault();
                if (!appState.globalFrozen) clickers.rerunQuestion();
                return;
            }
            if (e.code === 'Enter' || e.code === 'ArrowLeft') {
                e.preventDefault();
                if (!appState.globalFrozen) handleSmartAdvanceKey();
                return;
            }
            if (e.code === 'ArrowRight' && appState.currentView === 'stage') {
                e.preventDefault();
                if (!appState.globalFrozen) prevItem();
                return;
            }
            if (e.code === 'Space') {
                if (!isGiantOverlayOpen() && (appState.currentView === 'home' || appState.activeStageId === 7 || appState.activeStageId === 8)) {
                    e.preventDefault();
                    if (!appState.globalFrozen) triggerNoaAction();
                }
            }
        });

        window.addEventListener('resize', () => {
            if (appState.currentView === 'stage' && appState.activeStageId === 7) {
                const views = getViews();
                if (views && typeof views.drawWheel === 'function') views.drawWheel();
            }
        });
    }

    function bootstrap() {
        const audio = getAudio();
        const clickers = getClickers();

        syncDrawerTogglesUI();
        syncPhoneDisplays();
        syncEventBrandingUI();
        syncFloatingPillUI();
        updateGlobalFreezeUI();

        if (audio && typeof audio.init === 'function') audio.init();

        bindAutoDjControls();
        bindHybridAiControls();
        bindGlobalShortcuts();
        initFloatingMiniPill();
        renderScoreboard();
        goHome();
        initWorkspaceAndAuth().then((authorized) => {
            if (authorized) {
                if (clickers && typeof clickers.init === 'function') clickers.init();
                loadRoomContentFromCloud().finally(() => syncStartGateMode());
            }
        });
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
        showWizardStep,
        selectWizardPreset,
        selectWizardMode,
        wizardNextToStep2,
        wizardLaunchAi,
        wizardLaunchTemplate,
        syncStartGateMode,
        openLobby,
        goHome,
        openStage,
        prevItem,
        nextItem,
        nextFromOverlay,
        openPodium,
        triggerNoaAction,
        refreshCurrentView,

        openProAuthOverlay,
        closeProAuthOverlay,
        toggleProOtpBox,
        requestProEmailOtp,
        verifyProEmailOtp,
        toggleAccountDrawer,
        toggleNewEventForm,
        createQuickWorkspaceEvent,
        switchWorkspaceEvent,
        saveQuickEventTitle,
        setWorkspaceParticipantMode,
        unlockCurrentEventAsAdmin, redeemVipCode,
        logoutAccount,
        openAccountOrUpgrade,
        openDodoCheckout,
        handleEventUnlockedFromServer,
        handleEventLockedFromServer,
        loadRoomContentFromCloud,
        saveRoomContentToCloud,
        openShareSheet,
        closeShareSheet,
        shareToWhatsApp,

        applyCandleTheme,
        syncPhoneDisplays,
        syncEventBrandingUI,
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