/* ============================================================================
   המרוץ לאור - משפחת תורג'מן (מהדורת אולפן פרימיום v3.0 – פעימה 3)
   מנוע שמע אולפני, 33 קולות מנחה ללא קטיעות, מיקסר, הקפאה וקונפטי: public/js/audio.js
   חושף את האובייקט הגלובלי: window.AudioFX

   כולל:
   1. מיקסר עוצמות נפרד (BGM % / Host %) עם שמירה בהגדרות
   2. השתקת כל השמע במכה אחת (toggleMasterMute / קיצור M)
   3. הקפאה והפשרה גלובלית (freezeAudio / unfreezeAudio) עבור "⏸️ עצור תוכנית"
   4. עמעום אוטומטי חכם בזמן שיחת וידאו חיה עם חו"ל (duckForVideoTalk)
   5. אפס קטיעות בכל 33 קובצי המנחה (maxDurationMs מותאם לאורך האמיתי עד 18 שנ׳)
   6. נגן מוזיקת רקע מהענן (/api/audio-list) ומהמחשב + סאונד-בורד חי + קונפטי
   ============================================================================ */

(function () {
    'use strict';

    // =========================================================================
    // 1. מצב פנימי של מנוע השמע
    // =========================================================================
    let audioCtx = null;
    let sfxEnabled = true;
    let hostVoiceEnabled = true;
    let masterMuted = false;

    // מצב הקפאה גלובלית (P / ⏸️ עצור תוכנית)
    let isFrozen = false;
    let wasBgmPlayingBeforeFreeze = false;
    let wasHostPlayingBeforeFreeze = false;
    let wasPulseActiveBeforeFreeze = false;
    let wasPulseUrgentBeforeFreeze = false;

    // עמעום בזמן שיחה חיה עם האחים בחו"ל
    let talkDuckActive = false;

    // מצב מוזיקת הרקע (BGM)
    let bgmPlaying = false;
    let bgmBaseVolume = 0.35;
    let bgmDucked = false;
    let bgmLoadedSrc = null;
    let bgmFadeRaf = null;
    let cloudBgmList = [];

    // מצב נגן מנחה האולפן (33 הקלטות MP3)
    let hostBaseVolume = 1.0;
    let hostPlaying = false;
    let hostSafetyTimer = null;
    let hostOnEndCallback = null;
    const lastRandomPickByGroup = {};

    // מצב פעימת המתח (Thinking Pulse)
    let pulseTimer = null;
    let pulseUrgent = false;
    let pulseStep = 0;

    // מצב קנבס קונפטי וניצוצות
    let confettiParticles = [];
    let confettiRafId = null;
    let ambientSparks = [];
    let ambientRafId = null;
    let isInitialized = false;

    const FALLBACK_BGM_CANDIDATES = [
        'audio/bgm/The%20Show%20Must%20Be%20Go.mp3',
        'audio/bgm/Happy%20Happy%20Game%20Show.mp3',
        'audio/bgm/hanukkah_bgm_75min.mp3',
        'הקליקרים_מוכנים.mp3',
        '%D7%94%D7%A7%D7%9C%D7%99%D7%A7%D7%A8%D7%99%D7%9D_%D7%9E%D7%95%D7%9B%D7%A0%D7%99%D7%9D.mp3'
    ];

    const STORAGE_BGM_KEY = 'hanukkah_v3_selected_bgm_url';

    // =========================================================================
    // 2. כלי עזר ו-Web Audio Context
    // =========================================================================
    function getData() {
        return window.GameData || null;
    }

    function ensureAudioContext() {
        try {
            if (!audioCtx) {
                const Ctx = window.AudioContext || window.webkitAudioContext;
                if (!Ctx) return null;
                audioCtx = new Ctx();
            }
            if (audioCtx.state === 'suspended') {
                audioCtx.resume().catch(() => {});
            }
            return audioCtx;
        } catch (err) {
            return null;
        }
    }

    function unlockAudio() {
        ensureAudioContext();
    }

    function showAudioToast(msg) {
        try {
            if (window.GameApp && typeof window.GameApp.showToast === 'function') {
                window.GameApp.showToast(msg);
                return;
            }
            const el = document.getElementById('appToast');
            if (!el) return;
            el.textContent = msg;
            el.classList.remove('hidden');
            setTimeout(() => el.classList.add('hidden'), 2600);
        } catch (err) {}
    }

    function playTone(freq, startOffset, duration, type = 'sine', volume = 0.16, slideToFreq = null) {
        if (masterMuted || !sfxEnabled) return;
        const ctx = ensureAudioContext();
        if (!ctx) return;

        try {
            const now = ctx.currentTime + (startOffset || 0);
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.type = type;
            osc.frequency.setValueAtTime(freq, now);
            if (slideToFreq) {
                osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideToFreq), now + duration);
            }

            gain.gain.setValueAtTime(0.0001, now);
            gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.02, duration * 0.25));
            gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.start(now);
            osc.stop(now + duration + 0.03);
        } catch (err) {}
    }

    function playChord(notes, stepDelay = 0.06, duration = 0.35, type = 'triangle', volume = 0.14) {
        notes.forEach((freq, idx) => {
            playTone(freq, idx * stepDelay, duration, type, volume);
        });
    }

    function playNoiseBurst(startOffset, duration, filterFreq, filterQ, volume, filterType = 'bandpass') {
        if (masterMuted || !sfxEnabled) return;
        const ctx = ensureAudioContext();
        if (!ctx) return;

        try {
            const sampleRate = ctx.sampleRate;
            const length = Math.max(1, Math.floor(sampleRate * duration));
            const buffer = ctx.createBuffer(1, length, sampleRate);
            const channel = buffer.getChannelData(0);
            for (let i = 0; i < length; i++) {
                channel[i] = Math.random() * 2 - 1;
            }

            const now = ctx.currentTime + (startOffset || 0);
            const src = ctx.createBufferSource();
            src.buffer = buffer;

            const filter = ctx.createBiquadFilter();
            filter.type = filterType;
            filter.frequency.setValueAtTime(filterFreq, now);
            filter.Q.setValueAtTime(filterQ, now);

            const gain = ctx.createGain();
            gain.gain.setValueAtTime(0.0001, now);
            gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.015, duration * 0.25));
            gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

            src.connect(filter);
            filter.connect(gain);
            gain.connect(ctx.destination);

            src.start(now);
            src.stop(now + duration + 0.03);
        } catch (err) {}
    }

    // =========================================================================
    // 3. ספריית אפקטים אולפניים (SFX)
    // =========================================================================
    function playSfx(soundName) {
        if (masterMuted || !sfxEnabled) return;
        const ctx = ensureAudioContext();
        if (!ctx) return;

        switch (soundName) {
            case 'click':
                playTone(620, 0, 0.06, 'sine', 0.11, 780);
                break;

            case 'freeze':
                playTone(580, 0, 0.1, 'sine', 0.11, 340);
                break;

            case 'unfreeze':
                playTone(420, 0, 0.1, 'sine', 0.12, 740);
                break;

            case 'candle':
                playChord([523.25, 659.25, 783.99, 1046.5], 0.07, 0.42, 'triangle', 0.15);
                break;

            case 'question':
                playTone(392.0, 0, 0.14, 'triangle', 0.14);
                playTone(523.25, 0.11, 0.24, 'triangle', 0.16);
                break;

            case 'pop1':
                playTone(523.25, 0, 0.11, 'sine', 0.16, 659.25);
                break;
            case 'pop2':
                playTone(659.25, 0, 0.11, 'sine', 0.16, 783.99);
                break;
            case 'pop3':
                playTone(783.99, 0, 0.11, 'sine', 0.17, 987.77);
                break;
            case 'pop4':
                playTone(1046.5, 0, 0.16, 'triangle', 0.19, 1318.5);
                break;

            case 'golden':
                playChord([587.33, 739.99, 880.0, 1174.66, 1479.98], 0.06, 0.5, 'sawtooth', 0.11);
                playChord([1174.66, 1479.98, 1760.0], 0.08, 0.55, 'sine', 0.12);
                break;

            case 'openClickers':
                playTone(880, 0, 0.18, 'sine', 0.21);
                playTone(1318.5, 0.07, 0.34, 'triangle', 0.19);
                break;

            case 'tick':
                playTone(760, 0, 0.045, 'triangle', 0.09, 640);
                break;

            case 'urgentTick':
                playTone(1046.5, 0, 0.06, 'square', 0.11, 880);
                playTone(1396.9, 0.055, 0.055, 'sine', 0.1);
                break;

            case 'vote':
                // צליל שפריץ פופ קופצני לבועת ההצבעה
                playTone(640, 0, 0.07, 'sine', 0.14, 1180);
                playNoiseBurst(0.02, 0.045, 2400, 1.5, 0.07, 'highpass');
                break;

            case 'duplicate':
                playTone(330, 0, 0.06, 'sine', 0.08);
                playTone(293.66, 0.07, 0.07, 'sine', 0.07);
                break;

            case 'allLocked':
                playChord([783.99, 987.77, 1174.66, 1567.98], 0.05, 0.35, 'triangle', 0.17);
                break;

            case 'cheer':
                playChord([880, 1108.73, 1318.5, 1760], 0.045, 0.32, 'sine', 0.14);
                for (let c = 0; c < 6; c++) {
                    playNoiseBurst(0.05 + c * 0.075, 0.08, 1300 + Math.random() * 600, 1.4, 0.12);
                }
                break;

            case 'cardFlip':
                playNoiseBurst(0, 0.24, 900, 0.9, 0.14, 'bandpass');
                playTone(440, 0.06, 0.22, 'triangle', 0.14, 880);
                break;

            case 'podiumStep':
                playTone(196, 0, 0.28, 'triangle', 0.18, 146.83);
                playChord([523.25, 659.25, 783.99], 0.045, 0.45, 'triangle', 0.17);
                break;

            case 'reveal':
                playChord([523.25, 659.25, 783.99], 0.05, 0.35, 'triangle', 0.16);
                break;

            case 'victory':
                playChord([523.25, 659.25, 783.99, 1046.5], 0.075, 0.45, 'triangle', 0.18);
                playTone(1318.5, 0.32, 0.52, 'sine', 0.16);
                break;

            case 'fanfare':
                playTone(523.25, 0.0, 0.15, 'triangle', 0.18);
                playTone(523.25, 0.17, 0.15, 'triangle', 0.18);
                playTone(523.25, 0.34, 0.15, 'triangle', 0.18);
                playTone(659.25, 0.52, 0.26, 'triangle', 0.2);
                playTone(783.99, 0.8, 0.26, 'triangle', 0.2);
                playChord([523.25, 659.25, 783.99, 1046.5], 0.02, 0.9, 'triangle', 0.16);
                break;

            case 'buzzer':
                playTone(440, 0, 0.14, 'sawtooth', 0.16, 660);
                playTone(880, 0.12, 0.28, 'triangle', 0.2);
                break;

            case 'grade100':
                playChord([523.25, 659.25, 783.99, 1046.5, 1318.5], 0.06, 0.42, 'triangle', 0.17);
                break;

            case 'grade70':
                playTone(440, 0, 0.16, 'triangle', 0.15);
                playTone(554.37, 0.16, 0.26, 'triangle', 0.15);
                break;

            case 'grade0':
                playTone(392.0, 0, 0.18, 'sawtooth', 0.12, 349.23);
                playTone(329.63, 0.18, 0.2, 'sawtooth', 0.12, 293.66);
                playTone(261.63, 0.38, 0.35, 'sawtooth', 0.13, 196.0);
                break;

            case 'wheelTick':
                playTone(920, 0, 0.032, 'triangle', 0.11, 520);
                break;

            case 'wheelWin':
                playChord([587.33, 739.99, 880.0, 1174.66], 0.07, 0.45, 'triangle', 0.18);
                break;

            case 'bonus':
                playChord([659.25, 783.99, 987.77, 1318.5], 0.055, 0.38, 'sine', 0.16);
                break;

            case 'wrong':
                playTone(311.13, 0, 0.2, 'triangle', 0.14, 246.94);
                playTone(220.0, 0.2, 0.3, 'triangle', 0.13, 185.0);
                break;

            default:
                playTone(580, 0, 0.08, 'sine', 0.1);
                break;
        }
    }

    // =========================================================================
    // 4. סאונד-בורד אולפן חי (Shift+1 / Shift+2 / Shift+3)
    // =========================================================================
    function playSoundboard(type) {
        if (masterMuted || !sfxEnabled) return;
        const ctx = ensureAudioContext();
        if (!ctx) return;

        if (type === 'applause') {
            duckBgm(true);
            for (let i = 0; i < 34; i++) {
                const t = i * 0.055 + Math.random() * 0.04;
                const env = i < 6 ? (i + 1) / 6 : i > 24 ? Math.max(0.15, (34 - i) / 10) : 1;
                const freq = 950 + Math.random() * 1400;
                playNoiseBurst(t, 0.095, freq, 1.3, 0.13 * env, 'bandpass');
            }
            setTimeout(() => {
                if (!hostPlaying) duckBgm(false);
            }, 2200);
            return;
        }

        if (type === 'drumroll') {
            duckBgm(true);
            const hits = 28;
            for (let i = 0; i < hits; i++) {
                const progress = i / (hits - 1);
                const t = progress * 1.65;
                const vol = 0.045 + progress * 0.15;
                playNoiseBurst(t, 0.065, 1200 + progress * 900, 1.8, vol, 'bandpass');
                playTone(135 + progress * 35, t, 0.055, 'triangle', vol * 0.7, 95);
            }
            playNoiseBurst(1.72, 0.25, 2200, 0.8, 0.2, 'highpass');
            playTone(110, 1.72, 0.25, 'sine', 0.22, 55);
            setTimeout(() => {
                if (!hostPlaying) duckBgm(false);
            }, 2050);
            return;
        }

        if (type === 'fanfare') {
            duckBgm(true);
            playSfx('fanfare');
            burstGoldSparks(55);
            setTimeout(() => {
                if (!hostPlaying) duckBgm(false);
            }, 1700);
        }
    }

    // =========================================================================
    // 5. פעימת מתח קצבית (Thinking Pulse)
    // =========================================================================
    function startThinkingPulse(isUrgent = false) {
        stopThinkingPulse();
        if (masterMuted || !sfxEnabled || isFrozen) return;
        pulseUrgent = Boolean(isUrgent);
        pulseStep = 0;

        function beat() {
            if (masterMuted || !sfxEnabled || isFrozen) return;
            const intervalMs = pulseUrgent ? 260 : 520;
            const bassFreq = pulseUrgent
                ? (pulseStep % 2 === 0 ? 110 : 146.83)
                : (pulseStep % 2 === 0 ? 82.41 : 98.0);
            const vol = hostPlaying ? 0.035 : (pulseUrgent ? 0.095 : 0.07);

            playTone(bassFreq, 0, 0.11, 'sine', vol, bassFreq * 0.72);
            if (pulseStep % 2 === 1) {
                playNoiseBurst(0, 0.03, pulseUrgent ? 2600 : 1800, 2.2, vol * 0.45, 'highpass');
            }

            pulseStep += 1;
            pulseTimer = setTimeout(beat, intervalMs);
        }

        beat();
    }

    function setThinkingUrgent(urgent) {
        pulseUrgent = Boolean(urgent);
    }

    function stopThinkingPulse() {
        if (pulseTimer) {
            clearTimeout(pulseTimer);
            pulseTimer = null;
        }
        pulseUrgent = false;
        pulseStep = 0;
    }

    // =========================================================================
    // 6. השתקת כל השמע במכה אחת (M) + הקפאה/הפשרה גלובלית (P)
    // =========================================================================
    function updateMasterMuteUI() {
        const btn = document.getElementById('masterMuteBtn');
        if (!btn) return;
        if (masterMuted) {
            btn.textContent = '🔇';
            btn.className = 'px-2 py-1.5 rounded-xl bg-rose-950 hover:bg-rose-800 border border-rose-500 text-rose-200 text-xs font-extrabold transition';
            btn.title = 'כל השמע מושתק – לחץ להפעלה (קיצור: M)';
        } else {
            btn.textContent = '🔊';
            btn.className = 'px-2 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-600 text-xs font-extrabold transition';
            btn.title = 'השתק / הפעל את כל השמע במכה אחת (קיצור: M)';
        }
    }

    function toggleMasterMute(forceState) {
        masterMuted = typeof forceState === 'boolean' ? forceState : !masterMuted;

        const bgmEl = document.getElementById('bgmAudio');
        const hostEl = document.getElementById('hostVoiceAudio');
        if (bgmEl) bgmEl.muted = masterMuted;
        if (hostEl) hostEl.muted = masterMuted;

        if (masterMuted) {
            stopThinkingPulse();
            showAudioToast('🔇 כל השמע הושתק במכה אחת (מקש M להחזרה)');
        } else {
            playSfx('click');
            showAudioToast('🔊 השמע הופעל מחדש!');
        }

        updateMasterMuteUI();
        return masterMuted;
    }

    /**
     * הקפאת כל ערוצי המשחק (BGM, מנחה, פעימת מתח) עבור "⏸️ עצור תוכנית" –
     * מבלי לפגוע בשיחת הווידאו והשמע מול האחים בחו"ל!
     */
    function freezeAudio() {
        if (isFrozen) return;
        isFrozen = true;

        const bgmEl = document.getElementById('bgmAudio');
        const hostEl = document.getElementById('hostVoiceAudio');

        wasBgmPlayingBeforeFreeze = Boolean(bgmEl && !bgmEl.paused && bgmPlaying);
        wasHostPlayingBeforeFreeze = Boolean(hostEl && hostPlaying && !hostEl.paused);
        wasPulseActiveBeforeFreeze = Boolean(pulseTimer);
        wasPulseUrgentBeforeFreeze = Boolean(pulseUrgent);

        stopThinkingPulse();
        if (bgmEl && !bgmEl.paused) {
            try { bgmEl.pause(); } catch (err) {}
        }
        if (hostEl && hostPlaying && !hostEl.paused) {
            try { hostEl.pause(); } catch (err) {}
        }
        clearHostTimers();
    }

    function unfreezeAudio() {
        if (!isFrozen) return;
        isFrozen = false;

        const bgmEl = document.getElementById('bgmAudio');
        const hostEl = document.getElementById('hostVoiceAudio');

        if (wasBgmPlayingBeforeFreeze && bgmEl && !talkDuckActive) {
            bgmEl.play().catch(() => {});
        }
        if (wasHostPlayingBeforeFreeze && hostEl && hostPlaying) {
            hostEl.play().catch(() => {});
            hostSafetyTimer = setTimeout(() => {
                if (hostPlaying) finishHostPlayback(true);
            }, 15000);
        }
        if (wasPulseActiveBeforeFreeze) {
            startThinkingPulse(wasPulseUrgentBeforeFreeze);
        }

        wasBgmPlayingBeforeFreeze = false;
        wasHostPlayingBeforeFreeze = false;
        wasPulseActiveBeforeFreeze = false;
    }

    function duckForVideoTalk(isTalking) {
        talkDuckActive = Boolean(isTalking);
        const bgmEl = document.getElementById('bgmAudio');
        if (!bgmEl) return;
        if (talkDuckActive) {
            if (!bgmEl.paused) {
                rampBgmVolume(0.03, 180);
            }
        } else if (!isFrozen && bgmPlaying) {
            const target = bgmDucked ? Math.max(0.06, bgmBaseVolume * 0.28) : bgmBaseVolume;
            rampBgmVolume(target, 350);
        }
    }

    // =========================================================================
    // 7. מנוע מנחה האולפן האנושי (33 קבצי MP3 – אפס קטיעות!)
    // =========================================================================
    function updateHostButtonUI() {
        const btn = document.getElementById('hostToggleBtn');
        const label = document.getElementById('hostToggleLabel');
        if (btn) {
            if (hostVoiceEnabled) {
                btn.className = 'flex items-center gap-1 px-2 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/60 text-emerald-200 text-xs font-black transition';
                btn.title = 'קול מנחה האולפן פעיל – לחץ להשתקה';
            } else {
                btn.className = 'flex items-center gap-1 px-2 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-600 text-slate-400 text-xs font-black opacity-75 transition';
                btn.title = 'קול מנחה האולפן מושתק – לחץ להפעלה';
            }
        }
        if (label) {
            label.textContent = hostVoiceEnabled ? 'מנחה' : 'מושתק';
        }
    }

    function setHostVolume(vol) {
        hostBaseVolume = Math.max(0.1, Math.min(1, Number(vol) || 1.0));
        const el = document.getElementById('hostVoiceAudio');
        if (el) el.volume = hostBaseVolume;
        const data = getData();
        if (data && typeof data.saveSettings === 'function') {
            data.saveSettings({ hostVolume: hostBaseVolume });
        }
    }

    function setHostVoiceEnabled(enabled) {
        hostVoiceEnabled = Boolean(enabled);
        const data = getData();
        if (data && typeof data.saveSettings === 'function') {
            data.saveSettings({ hostVoiceEnabled });
        }
        if (!hostVoiceEnabled) {
            stopHostVoice(false);
        }
        updateHostButtonUI();
        return hostVoiceEnabled;
    }

    function toggleHostVoice() {
        const next = setHostVoiceEnabled(!hostVoiceEnabled);
        if (next) {
            playSfx('click');
            showAudioToast('🎙️ קול מנחה האולפן הופעל!');
        } else {
            showAudioToast('🔇 קול מנחה האולפן הושתק');
        }
        return next;
    }

    function clearHostTimers() {
        if (hostSafetyTimer) {
            clearTimeout(hostSafetyTimer);
            hostSafetyTimer = null;
        }
    }

    function finishHostPlayback(invokeCallback = true) {
        clearHostTimers();
        hostPlaying = false;
        duckBgm(false);

        const cb = hostOnEndCallback;
        hostOnEndCallback = null;
        if (invokeCallback && typeof cb === 'function') {
            try {
                cb();
            } catch (err) {}
        }
    }

    function stopHostVoice(invokeCallback = false) {
        const el = document.getElementById('hostVoiceAudio');
        if (el) {
            try {
                el.onended = null;
                el.onerror = null;
                el.pause();
                el.currentTime = 0;
            } catch (err) {}
        }
        finishHostPlayback(invokeCallback);
    }

    function pauseHostVoice() {
        const el = document.getElementById('hostVoiceAudio');
        if (el && hostPlaying && !el.paused) {
            try { el.pause(); } catch (err) {}
        }
        clearHostTimers();
    }

    function resumeHostVoice() {
        const el = document.getElementById('hostVoiceAudio');
        if (el && hostPlaying && el.paused && !isFrozen) {
            el.play().catch(() => {});
            hostSafetyTimer = setTimeout(() => {
                if (hostPlaying) finishHostPlayback(true);
            }, 15000);
        }
    }

    /**
     * ניגון קובץ מנחה מתוך audio/host/{clipKey}.mp3 עם maxDurationMs נדיב (18 שנ׳)
     * כדי שאף אחד מ-33 הקבצים לא ייחתך באמצע לעולם!
     */
    function playHost(clipKey, options = {}) {
        const onEnd = typeof options.onEnd === 'function' ? options.onEnd : null;

        if (!hostVoiceEnabled || masterMuted || isFrozen || !clipKey) {
            if (onEnd) setTimeout(onEnd, 60);
            return false;
        }

        const interrupt = options.interrupt !== false;
        if (hostPlaying && !interrupt) {
            if (onEnd) setTimeout(onEnd, 60);
            return false;
        }

        const el = document.getElementById('hostVoiceAudio');
        if (!el) {
            if (onEnd) setTimeout(onEnd, 60);
            return false;
        }

        stopHostVoice(false);

        const cleanName = String(clipKey).replace(/\.mp3$/i, '');
        const srcUrl = `audio/host/${encodeURIComponent(cleanName)}.mp3`;

        hostPlaying = true;
        hostOnEndCallback = onEnd;
        duckBgm(true);

        el.onended = () => finishHostPlayback(true);
        el.onerror = () => finishHostPlayback(true);

        // טיימאאוט בטיחות נדיב (18 שניות כברירת מחדל) – הקובץ עצמו מפעיל onended מיד בסיומו!
        const safetyMs = Number(options.maxDurationMs || 18000);
        hostSafetyTimer = setTimeout(() => {
            if (hostPlaying) {
                finishHostPlayback(true);
            }
        }, safetyMs);

        try {
            el.src = srcUrl;
            el.muted = masterMuted;
            el.volume = hostBaseVolume;
            const playPromise = el.play();
            if (playPromise && typeof playPromise.catch === 'function') {
                playPromise.catch(() => {
                    finishHostPlayback(true);
                });
            }
            return true;
        } catch (err) {
            finishHostPlayback(true);
            return false;
        }
    }

    function playHostRandom(clipKeys, options = {}) {
        if (!Array.isArray(clipKeys) || clipKeys.length === 0) return false;
        if (clipKeys.length === 1) return playHost(clipKeys[0], options);

        const groupKey = clipKeys.join('|');
        const lastKey = lastRandomPickByGroup[groupKey];
        const candidates = clipKeys.filter((k) => k !== lastKey);
        const picked = candidates[Math.floor(Math.random() * candidates.length)] || clipKeys[0];
        lastRandomPickByGroup[groupKey] = picked;

        return playHost(picked, options);
    }

    // =========================================================================
    // 8. נגן מוזיקת רקע (BGM) בענן ומהמחשב + Auto-Ducking חלק
    // =========================================================================
    function toggleSfx() {
        sfxEnabled = !sfxEnabled;
        if (!sfxEnabled) stopThinkingPulse();
        else playSfx('click');
        return sfxEnabled;
    }

    function updateBgmButtonUI() {
        const btn = document.getElementById('bgmToggleBtn');
        const label = document.getElementById('bgmToggleLabel');
        if (btn) {
            btn.classList.toggle('bg-amber-400/25', bgmPlaying);
            btn.classList.toggle('text-amber-200', bgmPlaying);
        }
        if (label) {
            label.textContent = bgmPlaying ? 'מתנגן' : 'מוזיקה';
        }
    }

    function rampBgmVolume(targetVol, durationMs = 260) {
        const audioEl = document.getElementById('bgmAudio');
        if (!audioEl) return;

        if (bgmFadeRaf) {
            cancelAnimationFrame(bgmFadeRaf);
            bgmFadeRaf = null;
        }

        const startVol = audioEl.volume;
        const clampedTarget = Math.max(0.02, Math.min(1, targetVol));
        const startTime = performance.now();

        function step(now) {
            const t = Math.min(1, (now - startTime) / Math.max(50, durationMs));
            audioEl.volume = startVol + (clampedTarget - startVol) * t;
            if (t < 1) {
                bgmFadeRaf = requestAnimationFrame(step);
            } else {
                bgmFadeRaf = null;
                audioEl.volume = clampedTarget;
            }
        }

        bgmFadeRaf = requestAnimationFrame(step);
    }

    function setBgmVolume(vol) {
        bgmBaseVolume = Math.max(0.05, Math.min(1, Number(vol) || 0.35));
        const data = getData();
        if (data && typeof data.saveSettings === 'function') {
            data.saveSettings({ bgmVolume: bgmBaseVolume });
        }
        if (!talkDuckActive) {
            const target = bgmDucked ? Math.max(0.05, bgmBaseVolume * 0.28) : bgmBaseVolume;
            rampBgmVolume(target, 180);
        }
    }

    function duckBgm(isDucked) {
        bgmDucked = Boolean(isDucked);
        const audioEl = document.getElementById('bgmAudio');
        if (!audioEl || audioEl.paused || talkDuckActive) return;
        const target = bgmDucked ? Math.max(0.05, bgmBaseVolume * 0.26) : bgmBaseVolume;
        rampBgmVolume(target, bgmDucked ? 180 : 420);
    }

    function populateBgmSelector(tracks) {
        const select = document.getElementById('bgmTrackSelect');
        if (!select) return;

        if (!Array.isArray(tracks) || tracks.length === 0) {
            select.innerHTML = `<option value="">🎵 בחר שיר (📂 מהמחשב)</option>`;
            return;
        }

        let savedUrl = '';
        try {
            savedUrl = localStorage.getItem(STORAGE_BGM_KEY) || '';
        } catch (err) {}

        select.innerHTML = tracks.map((t) => {
            const safeLabel = String(t.label || t.name || 'שיר רקע').slice(0, 32);
            const sizeTag = t.sizeMB ? ` (${t.sizeMB}MB)` : '';
            return `<option value="${t.url}">🎵 ${safeLabel}${sizeTag}</option>`;
        }).join('');

        const match = tracks.find((t) => t.url === savedUrl) || tracks[0];
        if (match) {
            select.value = match.url;
            if (!bgmLoadedSrc) {
                bgmLoadedSrc = match.url;
            }
        }
    }

    function loadCloudAudioList() {
        if (typeof fetch !== 'function') return;
        fetch('/api/audio-list')
            .then((res) => (res.ok ? res.json() : null))
            .then((json) => {
                if (!json || !Array.isArray(json.bgm)) return;
                cloudBgmList = json.bgm;
                populateBgmSelector(cloudBgmList);
            })
            .catch(() => {});
    }

    function selectCloudBgm(url, autoPlay = true) {
        if (!url) return;
        ensureAudioContext();
        const audioEl = document.getElementById('bgmAudio');
        if (!audioEl) return;

        bgmLoadedSrc = url;
        try {
            localStorage.setItem(STORAGE_BGM_KEY, url);
        } catch (err) {}

        const select = document.getElementById('bgmTrackSelect');
        if (select && select.value !== url) {
            select.value = url;
        }

        audioEl.src = url;
        audioEl.muted = masterMuted;
        audioEl.volume = bgmDucked ? Math.max(0.05, bgmBaseVolume * 0.26) : bgmBaseVolume;

        if (autoPlay && !isFrozen) {
            audioEl.play().then(() => {
                bgmPlaying = true;
                updateBgmButtonUI();
                const found = cloudBgmList.find((t) => t.url === url);
                showAudioToast(`🎵 מתנגן: ${found ? found.label : 'מוזיקת רקע מהענן'}`);
            }).catch(() => {
                bgmPlaying = false;
                updateBgmButtonUI();
            });
        }
    }

    function tryPlayCandidates(audioEl, idx = 0) {
        const list = cloudBgmList.length > 0
            ? cloudBgmList.map((t) => t.url).concat(FALLBACK_BGM_CANDIDATES)
            : FALLBACK_BGM_CANDIDATES;

        if (idx >= list.length) {
            bgmPlaying = false;
            updateBgmButtonUI();
            showAudioToast('📂 לחץ על 📂 ליד כפתור המוזיקה כדי לטעון שיר MP3 מהמחשב');
            return;
        }

        const candidate = list[idx];
        audioEl.src = candidate;
        audioEl.muted = masterMuted;
        audioEl.volume = bgmDucked ? Math.max(0.05, bgmBaseVolume * 0.26) : bgmBaseVolume;
        audioEl.play().then(() => {
            bgmLoadedSrc = candidate;
            bgmPlaying = true;
            updateBgmButtonUI();
        }).catch(() => {
            tryPlayCandidates(audioEl, idx + 1);
        });
    }

    function startBgm() {
        ensureAudioContext();
        const audioEl = document.getElementById('bgmAudio');
        if (!audioEl || isFrozen) return false;
        if (!audioEl.paused && bgmPlaying) return true;

        audioEl.muted = masterMuted;
        audioEl.volume = bgmDucked ? Math.max(0.05, bgmBaseVolume * 0.26) : bgmBaseVolume;

        if (bgmLoadedSrc) {
            if (!audioEl.src || !audioEl.src.endsWith(bgmLoadedSrc)) {
                audioEl.src = bgmLoadedSrc;
            }
            audioEl.play().then(() => {
                bgmPlaying = true;
                updateBgmButtonUI();
            }).catch(() => {
                tryPlayCandidates(audioEl, 0);
            });
        } else {
            tryPlayCandidates(audioEl, 0);
        }
        return true;
    }

    function toggleBgm() {
        ensureAudioContext();
        const audioEl = document.getElementById('bgmAudio');
        if (!audioEl) return false;

        if (!audioEl.paused) {
            audioEl.pause();
            bgmPlaying = false;
            updateBgmButtonUI();
            return false;
        }

        return startBgm();
    }

    function pickBgmFile() {
        const input = document.getElementById('bgmFileInput');
        if (input) {
            input.value = '';
            input.click();
        }
    }

    function bindBgmFilePicker() {
        const input = document.getElementById('bgmFileInput');
        const audioEl = document.getElementById('bgmAudio');
        if (!input || !audioEl) return;

        input.addEventListener('change', (e) => {
            try {
                const file = e.target.files && e.target.files[0];
                if (!file) return;
                const objectUrl = URL.createObjectURL(file);
                bgmLoadedSrc = objectUrl;
                audioEl.src = objectUrl;
                audioEl.muted = masterMuted;
                audioEl.volume = bgmDucked ? Math.max(0.05, bgmBaseVolume * 0.26) : bgmBaseVolume;

                const select = document.getElementById('bgmTrackSelect');
                if (select) {
                    const opt = document.createElement('option');
                    opt.value = objectUrl;
                    opt.textContent = `📂 ${file.name.replace(/\.mp3$/i, '').slice(0, 26)}`;
                    select.insertBefore(opt, select.firstChild);
                    select.value = objectUrl;
                }

                audioEl.play().then(() => {
                    bgmPlaying = true;
                    updateBgmButtonUI();
                    showAudioToast(`🎵 מתנגן מהמחשב: ${file.name}`);
                }).catch(() => {
                    bgmPlaying = false;
                    updateBgmButtonUI();
                });
            } catch (err) {
                showAudioToast('שגיאה בטעינת קובץ השמע');
            }
        });
    }

    // =========================================================================
    // 9. קונפטי וניצוצות זהב (#confettiCanvas / #bgSparksCanvas)
    // =========================================================================
    const CONFETTI_COLORS = [
        '#fde047', '#fbbf24', '#f59e0b', '#34d399',
        '#38bdf8', '#f472b6', '#fb7185', '#ffffff', '#a78bfa'
    ];

    function resizeCanvases() {
        const w = window.innerWidth || 1280;
        const h = window.innerHeight || 720;

        const confettiCanvas = document.getElementById('confettiCanvas');
        if (confettiCanvas) {
            confettiCanvas.width = w;
            confettiCanvas.height = h;
        }

        const sparksCanvas = document.getElementById('bgSparksCanvas');
        if (sparksCanvas) {
            sparksCanvas.width = w;
            sparksCanvas.height = h;
        }
    }

    function animateConfetti() {
        const canvas = document.getElementById('confettiCanvas');
        if (!canvas) {
            confettiRafId = null;
            return;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.clearRect(0, 0, canvas.width, canvas.height);

        for (let i = confettiParticles.length - 1; i >= 0; i--) {
            const p = confettiParticles[i];
            p.vy += p.gravity;
            p.vx *= 0.992;
            p.x += p.vx;
            p.y += p.vy;
            p.rot += p.vRot;
            p.life -= 1;

            if (p.life <= 0 || p.y > canvas.height + 40) {
                confettiParticles.splice(i, 1);
                continue;
            }

            const alpha = Math.min(1, p.life / 35);
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.globalAlpha = alpha;
            ctx.fillStyle = p.color;

            if (p.shape === 'spark') {
                ctx.shadowColor = p.color;
                ctx.shadowBlur = 10;
                ctx.beginPath();
                ctx.arc(0, 0, p.size * 0.55, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.fillRect(-p.size, -p.size * 0.45, p.size * 2, p.size * 0.9);
            }
            ctx.restore();
        }

        if (confettiParticles.length > 0) {
            confettiRafId = requestAnimationFrame(animateConfetti);
        } else {
            confettiRafId = null;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
    }

    function burstConfetti(count = 95, originX = null, originY = null) {
        const canvas = document.getElementById('confettiCanvas');
        if (!canvas) return;
        if (!canvas.width || !canvas.height) resizeCanvases();

        const cx = originX !== null ? originX : canvas.width * 0.5;
        const cy = originY !== null ? originY : canvas.height * 0.38;

        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 4 + Math.random() * 11;
            confettiParticles.push({
                x: cx + (Math.random() - 0.5) * 140,
                y: cy + (Math.random() - 0.5) * 60,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 4.5,
                gravity: 0.22 + Math.random() * 0.14,
                size: 4.5 + Math.random() * 5.5,
                rot: Math.random() * Math.PI * 2,
                vRot: (Math.random() - 0.5) * 0.22,
                color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
                shape: i % 4 === 0 ? 'spark' : 'rect',
                life: 95 + Math.floor(Math.random() * 65)
            });
        }

        if (confettiParticles.length > 440) {
            confettiParticles.splice(0, confettiParticles.length - 440);
        }

        if (!confettiRafId) {
            confettiRafId = requestAnimationFrame(animateConfetti);
        }
    }

    function burstGoldSparks(count = 50) {
        const canvas = document.getElementById('confettiCanvas');
        if (!canvas) return;
        if (!canvas.width || !canvas.height) resizeCanvases();

        const goldPalette = ['#fef08a', '#fde047', '#fbbf24', '#ffffff', '#f59e0b'];
        const cx = canvas.width * 0.5;
        const cy = canvas.height * 0.45;

        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 2.5 + Math.random() * 8.5;
            confettiParticles.push({
                x: cx + (Math.random() - 0.5) * 220,
                y: cy + (Math.random() - 0.5) * 100,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 2.5,
                gravity: 0.1,
                size: 3.5 + Math.random() * 4.5,
                rot: 0,
                vRot: 0,
                color: goldPalette[i % goldPalette.length],
                shape: 'spark',
                life: 65 + Math.floor(Math.random() * 45)
            });
        }

        if (!confettiRafId) {
            confettiRafId = requestAnimationFrame(animateConfetti);
        }
    }

    function startAmbientSparks() {
        const canvas = document.getElementById('bgSparksCanvas');
        if (!canvas || ambientRafId) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        resizeCanvases();

        const sparkColors = ['#fef08a', '#fbbf24', '#93c5fd', '#ffffff'];
        ambientSparks = Array.from({ length: 30 }, (_, i) => ({
            x: Math.random() * canvas.width,
            y: Math.random() * canvas.height,
            r: 1.3 + Math.random() * 2.4,
            vy: 0.16 + Math.random() * 0.38,
            vx: (Math.random() - 0.5) * 0.22,
            phase: Math.random() * Math.PI * 2,
            color: sparkColors[i % sparkColors.length]
        }));

        function tick() {
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            for (let i = 0; i < ambientSparks.length; i++) {
                const s = ambientSparks[i];
                s.y -= s.vy;
                s.phase += 0.02;
                s.x += s.vx + Math.sin(s.phase) * 0.18;

                if (s.y < -10) {
                    s.y = canvas.height + 10;
                    s.x = Math.random() * canvas.width;
                }
                if (s.x < -10) s.x = canvas.width + 10;
                if (s.x > canvas.width + 10) s.x = -10;

                const alpha = 0.18 + (Math.sin(s.phase) * 0.5 + 0.5) * 0.36;
                ctx.save();
                ctx.beginPath();
                ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
                ctx.fillStyle = s.color;
                ctx.globalAlpha = alpha;
                ctx.shadowColor = s.color;
                ctx.shadowBlur = 7;
                ctx.fill();
                ctx.restore();
            }

            ambientRafId = requestAnimationFrame(tick);
        }

        ambientRafId = requestAnimationFrame(tick);
    }

    // =========================================================================
    // 10. אתחול וחשיפת window.AudioFX
    // =========================================================================
    function init() {
        if (isInitialized) return;
        isInitialized = true;

        const data = getData();
        if (data && data.getSettings) {
            const s = data.getSettings();
            if (typeof s.hostVoiceEnabled === 'boolean') hostVoiceEnabled = s.hostVoiceEnabled;
            if (typeof s.bgmVolume === 'number') bgmBaseVolume = s.bgmVolume;
            if (typeof s.hostVolume === 'number') hostBaseVolume = s.hostVolume;
        }

        resizeCanvases();
        bindBgmFilePicker();
        updateMasterMuteUI();
        updateBgmButtonUI();
        updateHostButtonUI();
        startAmbientSparks();
        loadCloudAudioList();

        window.addEventListener('resize', resizeCanvases);
        window.addEventListener('pointerdown', ensureAudioContext, { once: true });
    }

    window.AudioFX = {
        init,
        unlockAudio,

        playSfx,
        playSoundboard,
        toggleSfx,
        isSfxEnabled: () => sfxEnabled,

        toggleMasterMute,
        isMasterMuted: () => masterMuted,
        freezeAudio,
        unfreezeAudio,
        duckForVideoTalk,

        startThinkingPulse,
        setThinkingUrgent,
        stopThinkingPulse,

        playHost,
        playHostRandom,
        stopHostVoice,
        pauseHostVoice,
        resumeHostVoice,
        toggleHostVoice,
        setHostVoiceEnabled,
        setHostVolume,
        isHostVoiceEnabled: () => hostVoiceEnabled,

        loadCloudAudioList,
        selectCloudBgm,
        startBgm,
        toggleBgm,
        pickBgmFile,
        setBgmVolume,
        duckBgm,
        isBgmPlaying: () => bgmPlaying,

        burstConfetti,
        burstGoldSparks,
        startAmbientSparks,
        resizeCanvases
    };
})();