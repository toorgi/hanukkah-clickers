/* ============================================================================
   המרוץ לאור - משפחת תורג'מן (מהדורת אולפן פרימיום v4.5 – שלב 2: שדרן AI היברידי)
   קובץ: public/js/audio.js | חושף את האובייקט הגלובלי: window.AudioFX

   כולל:
   1. תור קריינות חכם (Voice Queue) עם תקרת בטיחות מורחבת (28 שנ׳) – תומך גם בקליפי
      URL דינמיים של השדרן ההיברידי (folder: 'url') עם Auto-Ducking מלא (18%) והקפאה ב-P
   2. מנגנון No-Repeat Bag (שק ערבוב ללא חזרה) ל-65+ קובצי המנחה (Fenrir החי והנושם)
      ול-30 קולות הבתים והעקיצות (houses/) + גיבוי ויזואלי אוטומטי והפשרה תקינה מ-Pause
   3. מנוע שדרן AI היברידי (v4.5):
      - precacheRoomNames(): מכין קליפי שמות קבוצות ברקע בלובי ל-0ms השהיה
      - playHybridHouseVoice() / getHybridHouseVoiceQueueItem(): משמיע שם AI אישי אם הוכן,
        ונופל אוטומטית ל-audio/houses/h{id}_{variant}.mp3 הקיים
      - playAiCommentaryClip(): השמעת הערות ביניים חיות של AI ברגעי שיא ומהפך
   4. מנוע Auto-DJ מתקדם: פסקול ייחודי לכל 8 הנרות עם Fallback חכם, Crossfade (1.8 שנ׳),
      fadeOutBgm, שמירת העדפות ב-localStorage ומיקסר עוצמות נפרד (BGM / Host)
   5. סאונד-בורד חי (👏 / 🥁 / 🎺), פעימת מתח, קונפטי וניצוצות זהב
   ============================================================================ */

(function () {
    'use strict';

    // =========================================================================
    // 1. מצב פנימי של מנוע השמע, שק הערבוב (No-Repeat), Auto-DJ והשדרן ההיברידי
    // =========================================================================
    const DEFAULT_HOST_MAX_DURATION_MS = 28000;
    const STORAGE_BGM_KEY = 'hanukkah_v3_selected_bgm_url';
    const STORAGE_AUTODJ_PREFS_KEY = 'hanukkah_autodj_prefs_v37';
    const STORAGE_HYBRID_AI_KEY = 'hanukkah_hybrid_ai_prefs_v45';

    // שקי ערבוב (No-Repeat Bags) למניעת חזרתיות בקריינות המנחה Fenrir
    const HOST_VARIETY_BAGS = {
        crowd_all_right: ['host_crowd_all_right'],
        crowd_only_one: ['host_crowd_only_one'],
        crowd_split: ['host_crowd_split'],
        hurry: ['host_hurry_last_house', 'host_hurry_5sec', 'host_hurry_guess'],
        next_round: [
            'host_next_round_hype',
            'host_trans_no_peeking',
            'host_trans_trap',
            'host_trans_sufganiyot',
            'host_trans_overseas',
            'host_options_reveal'
        ],
        correct_regular: [
            'host_reveal_winner_1',
            'host_reveal_winner_2',
            'host_correct_sharp',
            'host_correct_smart',
            'host_correct_bullseye'
        ],
        miss_all: ['host_reveal_nobody', 'host_funny_miss_alt'],
        all_locked: ['host_all_locked', 'host_suspense_before_reveal'],
        leader_missed: ['host_leader_missed'],
        leader_runaway: ['host_leader_runaway'],
        wheel_spin_hype: ['host_wheel_spin_hype'],
        clickers_open: ['host_clickers_open_1', 'host_clickers_open_2', 'host_clickers_open_3'],
        stage_summary_regular: ['host_stage_summary', 'host_comeback_energy']
    };

    // קטלוג רצועות ה-BGM המוכרות למנוע Auto-DJ ולפאנל הבמאי
    const BGM_TRACK_CATALOG = {
        trance: { file: 'bgm_family_trance.mp3', label: '🔥 טראנס משפחת תורג׳מן', mood: 'חגיגי ומקפיץ' },
        gameplay_loop: { file: 'bgm_gameplay_loop.mp3', label: '🎧 רקע שאלות רגוע (Lo-Fi)', mood: 'ממוקד ולא חופר' },
        podium_drama: { file: 'bgm_podium_drama.mp3', label: '🏆 דרמת פודיום ומנצחים', mood: 'קולנועי מותח' },
        candle_1: { file: 'bgm_candle_1.mp3', label: '🕵️‍♂️ נר 1 • בלשי פאנקי', mood: 'קליל ושובב' },
        candle_2: { file: 'bgm_candle_2.mp3', label: '🎭 נר 2 • תיאטרון רגוע', mood: 'לקריאה ארוכה' },
        candle_3: { file: 'bgm_candle_3.mp3', label: '🚨 נר 3 • אקשן באזזר קצבי', mood: 'מאתגר ומהיר' },
        candle_4: { file: 'bgm_candle_4.mp3', label: '🍲 נר 4 • גרוב מזרחי שמח', mood: 'מרוקו ותוניס' },
        candle_5: { file: 'bgm_candle_5.mp3', label: '📚 נר 5 • מתח אינטלקטואלי', mood: 'שעשועון ידע' },
        candle_6: { file: 'bgm_candle_6.mp3', label: '🎓 נר 6 • ערב גאלה אוסקר', mood: 'חגיגי ומכובד' },
        candle_7: { file: 'bgm_candle_7.mp3', label: '🎡 נר 7 • קרנבל גלגל המזל', mood: 'עליז וקופצני' },
        candle_8: { file: 'bgm_candle_8.mp3', label: '👑 נר 8 • זהב וחגיגה', mood: 'מרגש ומרים' },
        thanks_soft: { file: 'bgm_thanks_soft.mp3', label: '❤️ נעימת הוקרה שקטה', mood: 'עדין ומרגש' }
    };

    // מפת עדיפויות עם Fallback חכם לכל סצנה ונר (עובד חלק גם אם רק חלק מהשירים הועלו)
    const AUTO_DJ_STAGE_MAP = {
        lobby: ['bgm_family_trance.mp3', 'The Show Must Be Go.mp3', 'Happy Happy Game Show.mp3'],
        home: ['bgm_gameplay_loop.mp3', 'The Show Must Be Go.mp3', 'Happy Happy Game Show.mp3'],
        candle_1: ['bgm_candle_1.mp3', 'Happy Happy Game Show.mp3', 'bgm_gameplay_loop.mp3'],
        candle_2: ['bgm_candle_2.mp3', 'bgm_gameplay_loop.mp3', 'Happy Happy Game Show.mp3'],
        candle_3: ['bgm_candle_3.mp3', 'bgm_gameplay_loop.mp3', 'The Show Must Be Go.mp3'],
        candle_4: ['bgm_candle_4.mp3', 'bgm_gameplay_loop.mp3', 'Happy Happy Game Show.mp3'],
        candle_5: ['bgm_candle_5.mp3', 'bgm_gameplay_loop.mp3', 'The Show Must Be Go.mp3'],
        candle_6: ['bgm_candle_6.mp3', 'bgm_gameplay_loop.mp3', 'The Show Must Be Go.mp3'],
        candle_7: ['bgm_candle_7.mp3', 'Happy Happy Game Show.mp3', 'bgm_gameplay_loop.mp3'],
        candle_8: ['bgm_candle_8.mp3', 'bgm_candle_6.mp3', 'The Show Must Be Go.mp3', 'bgm_gameplay_loop.mp3'],
        midgame_break: ['bgm_family_trance.mp3', 'The Show Must Be Go.mp3', 'Happy Happy Game Show.mp3'],
        podium: ['bgm_podium_drama.mp3', 'The Show Must Be Go.mp3'],
        thanks_ceremony: ['bgm_thanks_soft.mp3']
    };

    let audioCtx = null;
    let sfxEnabled = true;
    let hostVoiceEnabled = true;
    let masterMuted = false;

    // מצב הקפאה גלובלית (P / ⏸️ עצור תוכנית)
    let isFrozen = false;
    let wasBgmPlayingBeforeFreeze = false;
    let wasHostPlayingBeforeFreeze = false;
    let wasVisualFallbackBeforeFreeze = false;
    let wasPulseActiveBeforeFreeze = false;
    let wasPulseUrgentBeforeFreeze = false;

    // מצב מוזיקת רקע (BGM), Crossfade כפול-ערוצים ו-Auto-DJ
    let bgmPlaying = false;
    let bgmBaseVolume = 0.35;
    let bgmDucked = false;
    let bgmFadeRaf = null;
    let bgmCrossfadeRaf = null;
    let bgmSecondaryEl = null;
    let bgmActiveSlot = 'primary'; // 'primary' (#bgmAudio) | 'secondary' (ערוץ Crossfade משני)
    let bgmLoadedSrc = '';
    let cloudBgmList = [];
    let talkDuckActive = false;

    // העדפות ומצב חי של Auto-DJ (נשמרות ב-localStorage)
    let autoDjEnabled = true;
    let candleBgmEnabled = true;
    let midgameTranceAfterCandle4 = true;
    let autoDuckingEnabled = true;
    let currentBgmKey = '';
    let currentBgmLabel = 'מושהה';
    let currentSceneKey = '';
    const autoDjListeners = new Set();

    // מצב נגן מנחה האולפן (65+ הקלטות host/ + 30 קולות בתים houses/)
    let hostBaseVolume = 1.0;
    let hostPlaying = false;
    let visualFallbackActive = false;
    let hostSafetyTimer = null;
    let hostOnEndCallback = null;
    let hostFadeRaf = null;
    const lastRandomPickByGroup = {};
    const varietyBagQueues = {};
    const varietyBagLastPick = {};

    // מצב השדרן ההיברידי (v4.5: Pre-Cached Name Drops + Live AI Commentary)
    let hybridAiHostEnabled = true;
    let aiPrecacheStatus = 'idle'; // 'idle' | 'precaching' | 'ready' | 'text_only'
    let aiHasGeminiKey = false;
    let aiActiveRoomCode = '2026';
    const aiCachedNameKeysByRoom = new Map(); // roomCode -> Set<clipKey>
    const aiHybridListeners = new Set();

    // זיהוי קבצים זמינים בענן (למניעת בקשות שווא ודילוג מיידי אם קובץ לא הועלה)
    let cloudInventoryLoaded = false;
    const availableHostFiles = new Set();
    const availableHouseFiles = new Set();

    // תור קריינות חכם (Voice Queue – מונע חפיפות וקטיעות)
    let voiceQueueToken = 0;
    let voiceQueueActive = false;
    let voiceQueueItems = [];
    let voiceQueueOnComplete = null;
    let voiceQueueGapTimer = null;
    let voiceQueuePendingResume = false;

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
        'audio/bgm/bgm_gameplay_loop.mp3',
        'audio/bgm/The%20Show%20Must%20Be%20Go.mp3',
        'audio/bgm/Happy%20Happy%20Game%20Show.mp3',
        'audio/bgm/hanukkah_bgm_75min.mp3',
        'הקליקרים_מוכנים.mp3',
        '%D7%94%D7%A7%D7%9C%D7%99%D7%A7%D7%A8%D7%99%D7%9D_%D7%9E%D7%95%D7%9B%D7%A0%D7%99%D7%9D.mp3'
    ];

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

    function playChord(notes, stepDelay = 0.06, duration = 0.35, type = 'triangle', volume = 0.14, baseOffset = 0) {
        notes.forEach((freq, idx) => {
            playTone(freq, (baseOffset || 0) + idx * stepDelay, duration, type, volume);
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
                playChord([1174.66, 1479.98, 1760.0], 0.08, 0.55, 'sine', 0.12, 0.18);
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
                playTone(640, 0, 0.07, 'sine', 0.14, 1180);
                playNoiseBurst(0.02, 0.045, 2400, 1.5, 0.07, 'highpass');
                break;

            case 'roast':
                playTone(392.0, 0, 0.12, 'triangle', 0.14, 311.13);
                playTone(523.25, 0.1, 0.16, 'sine', 0.14, 659.25);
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
                playChord([523.25, 659.25, 783.99, 1046.5], 0.02, 0.9, 'triangle', 0.16, 1.08);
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
                if (!hostPlaying && !voiceQueueActive) duckBgm(false);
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
                if (!hostPlaying && !voiceQueueActive) duckBgm(false);
            }, 2050);
            return;
        }

        if (type === 'fanfare') {
            duckBgm(true);
            playSfx('fanfare');
            burstGoldSparks(55);
            setTimeout(() => {
                if (!hostPlaying && !voiceQueueActive) duckBgm(false);
            }, 2150);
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
            btn.className = 'px-2.5 py-1.5 rounded-xl bg-rose-950 hover:bg-rose-800 border border-rose-500 text-rose-200 text-xs font-extrabold transition';
            btn.title = 'כל השמע מושתק – לחץ להפעלה (קיצור: M)';
        } else {
            btn.textContent = '🔊';
            btn.className = 'px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-600 text-xs font-extrabold transition';
            btn.title = 'השתק / הפעל את כל השמע במכה אחת (קיצור: M)';
        }
    }

    function toggleMasterMute(forceState) {
        masterMuted = typeof forceState === 'boolean' ? forceState : !masterMuted;

        const bgmEl = document.getElementById('bgmAudio');
        const hostEl = document.getElementById('hostVoiceAudio');
        if (bgmEl) bgmEl.muted = masterMuted;
        if (bgmSecondaryEl) bgmSecondaryEl.muted = masterMuted;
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

    function freezeAudio() {
        if (isFrozen) return;
        isFrozen = true;

        cancelCrossfade(true);
        const bgmEl = getActiveBgmEl();
        const hostEl = document.getElementById('hostVoiceAudio');

        wasBgmPlayingBeforeFreeze = Boolean(bgmEl && !bgmEl.paused && bgmPlaying);
        wasHostPlayingBeforeFreeze = Boolean(hostEl && hostPlaying && !hostEl.paused);
        wasVisualFallbackBeforeFreeze = Boolean(visualFallbackActive);
        wasPulseActiveBeforeFreeze = Boolean(pulseTimer);
        wasPulseUrgentBeforeFreeze = Boolean(pulseUrgent);

        stopThinkingPulse();
        if (bgmEl && !bgmEl.paused) {
            try { bgmEl.pause(); } catch (err) {}
        }
        if (hostEl && hostPlaying && !hostEl.paused) {
            try { hostEl.pause(); } catch (err) {}
        }
        if (voiceQueueGapTimer) {
            clearTimeout(voiceQueueGapTimer);
            voiceQueueGapTimer = null;
            voiceQueuePendingResume = true;
        }
        clearHostTimers();
    }

    function unfreezeAudio() {
        if (!isFrozen) return;
        isFrozen = false;

        const bgmEl = getActiveBgmEl();
        const hostEl = document.getElementById('hostVoiceAudio');

        if (wasBgmPlayingBeforeFreeze && bgmEl && !talkDuckActive) {
            bgmEl.play().catch(() => {});
        }
        if (wasHostPlayingBeforeFreeze && hostEl && hostPlaying) {
            hostEl.play().catch(() => {});
            hostSafetyTimer = setTimeout(() => {
                if (hostPlaying) finishHostPlayback(true);
            }, DEFAULT_HOST_MAX_DURATION_MS);
        } else if (wasVisualFallbackBeforeFreeze && visualFallbackActive) {
            hostSafetyTimer = setTimeout(() => {
                hostSafetyTimer = null;
                visualFallbackActive = false;
                const cb = hostOnEndCallback;
                hostOnEndCallback = null;
                if (typeof cb === 'function') cb();
            }, 1800);
        } else if (voiceQueuePendingResume && voiceQueueActive) {
            voiceQueuePendingResume = false;
            runNextVoiceQueueStep(voiceQueueToken);
        }
        if (wasPulseActiveBeforeFreeze) {
            startThinkingPulse(wasPulseUrgentBeforeFreeze);
        }

        wasBgmPlayingBeforeFreeze = false;
        wasHostPlayingBeforeFreeze = false;
        wasVisualFallbackBeforeFreeze = false;
        wasPulseActiveBeforeFreeze = false;
    }

    function duckForVideoTalk(isTalking) {
        talkDuckActive = Boolean(isTalking);
        const bgmEl = getActiveBgmEl();
        if (!bgmEl) return;
        if (talkDuckActive) {
            if (!bgmEl.paused) {
                rampBgmVolume(0.03, 180);
            }
        } else if (!isFrozen && bgmPlaying) {
            const target = getEffectiveBgmTargetVolume();
            rampBgmVolume(target, 350);
        }
    }

    // =========================================================================
    // 7. מנוע מנחה האולפן (65+ host/ + 30 houses/ + URL דינמי של AI) ותור קריינות
    // =========================================================================
    function updateHostButtonUI() {
        const btn = document.getElementById('hostToggleBtn');
        const label = document.getElementById('hostToggleLabel');
        if (btn) {
            if (hostVoiceEnabled) {
                btn.className = 'flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/60 text-emerald-200 text-xs font-black transition';
                btn.title = 'קול מנחה האולפן פעיל – לחץ להשתקה';
            } else {
                btn.className = 'flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-600 text-slate-400 text-xs font-black opacity-75 transition';
                btn.title = 'קול מנחה האולפן מושתק – לחץ להפעלה';
            }
        }
        if (label) {
            label.textContent = hostVoiceEnabled ? 'מנחה פעיל' : 'מנחה מושתק';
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
        if (hostFadeRaf) {
            cancelAnimationFrame(hostFadeRaf);
            hostFadeRaf = null;
        }
    }

    function clearVoiceQueue(invokeComplete = false) {
        voiceQueueToken += 1;
        voiceQueueActive = false;
        voiceQueueItems = [];
        voiceQueuePendingResume = false;
        if (voiceQueueGapTimer) {
            clearTimeout(voiceQueueGapTimer);
            voiceQueueGapTimer = null;
        }
        const cb = voiceQueueOnComplete;
        voiceQueueOnComplete = null;
        if (invokeComplete && typeof cb === 'function') {
            try { cb(); } catch (err) {}
        }
    }

    function finishHostPlayback(invokeCallback = true) {
        clearHostTimers();
        hostPlaying = false;
        visualFallbackActive = false;
        if (!voiceQueueActive) {
            duckBgm(false);
        }

        const cb = hostOnEndCallback;
        hostOnEndCallback = null;
        if (invokeCallback && typeof cb === 'function') {
            try {
                cb();
            } catch (err) {}
        }
    }

    function stopHostVoice(invokeCallback = false) {
        clearVoiceQueue(false);
        const el = document.getElementById('hostVoiceAudio');
        if (el) {
            try {
                el.onended = null;
                el.onerror = null;
                el.pause();
                el.currentTime = 0;
                el.volume = hostBaseVolume;
            } catch (err) {}
        }
        finishHostPlayback(invokeCallback);
    }

    /**
     * החלשה חלקה של קול המנחה (למשל בעצירת גלגל המשימות לפני הכרזת הזוכה)
     */
    function fadeOutHostVoice(durationMs = 360, onDone) {
        const el = document.getElementById('hostVoiceAudio');
        if (!el || !hostPlaying || el.paused) {
            stopHostVoice(false);
            if (typeof onDone === 'function') onDone();
            return;
        }

        clearHostTimers();
        const startVol = el.volume;
        const startTime = performance.now();
        const dur = Math.max(80, Number(durationMs) || 360);

        function step(now) {
            const t = Math.min(1, (now - startTime) / dur);
            el.volume = Math.max(0.01, startVol * (1 - t));
            if (t < 1) {
                hostFadeRaf = requestAnimationFrame(step);
            } else {
                hostFadeRaf = null;
                stopHostVoice(false);
                if (typeof onDone === 'function') onDone();
            }
        }
        hostFadeRaf = requestAnimationFrame(step);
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
            }, DEFAULT_HOST_MAX_DURATION_MS);
        }
    }

    function hasCloudClip(folder, cleanName) {
        if (folder === 'url') return Boolean(cleanName);
        const fileName = `${cleanName}.mp3`;
        if (!cloudInventoryLoaded) return true;
        if (folder === 'houses') {
            return availableHouseFiles.size === 0 ? false : availableHouseFiles.has(fileName);
        }
        return availableHostFiles.size === 0 ? true : availableHostFiles.has(fileName);
    }

    function playSingleClipInternal(folder, clipKey, options = {}) {
        const onStart = typeof options.onStart === 'function' ? options.onStart : null;
        const onEnd = typeof options.onEnd === 'function' ? options.onEnd : null;
        const visualFallbackMs = Math.max(0, Number(options.visualFallbackMs || 0));
        const data = getData();
        const settings = data ? data.getSettings() : {};
        const isDirectUrl = folder === 'url';

        const cleanName = isDirectUrl
            ? String(clipKey || options.url || '').trim()
            : String(clipKey || '').replace(/\.mp3$/i, '');

        if (!cleanName || isFrozen) {
            if (onEnd) setTimeout(onEnd, 40);
            return false;
        }

        // בדיקת מתגים ייעודיים לקולות בתים ועקיצות
        if (folder === 'houses') {
            const isRoast = cleanName.endsWith('_roast');
            if (isRoast && settings.aiRoastsEnabled === false) {
                if (onEnd) setTimeout(onEnd, 40);
                return false;
            }
            if (!isRoast && settings.houseVoicesEnabled === false) {
                if (onEnd) setTimeout(onEnd, 40);
                return false;
            }
        }

        const canPlayAudio = hostVoiceEnabled && !masterMuted && hasCloudClip(folder, cleanName);
        if (!canPlayAudio) {
            if (visualFallbackMs > 0 && onStart) {
                try { onStart(); } catch (err) {}
                visualFallbackActive = true;
                hostOnEndCallback = onEnd;
                hostSafetyTimer = setTimeout(() => {
                    hostSafetyTimer = null;
                    visualFallbackActive = false;
                    const cb = hostOnEndCallback;
                    hostOnEndCallback = null;
                    if (typeof cb === 'function') cb();
                }, visualFallbackMs);
                return true;
            }
            if (onEnd) setTimeout(onEnd, 40);
            return false;
        }

        const el = document.getElementById('hostVoiceAudio');
        if (!el) {
            if (onEnd) setTimeout(onEnd, 40);
            return false;
        }

        clearHostTimers();
        try {
            el.onended = null;
            el.onerror = null;
            el.pause();
            el.currentTime = 0;
        } catch (err) {}

        let srcUrl = cleanName;
        if (!isDirectUrl) {
            const dir = folder === 'houses' ? 'audio/houses' : 'audio/host';
            srcUrl = `${dir}/${encodeURIComponent(cleanName)}.mp3`;
        }

        hostPlaying = true;
        hostOnEndCallback = onEnd;
        duckBgm(true);

        if (onStart) {
            try { onStart(); } catch (err) {}
        }

        el.onended = () => finishHostPlayback(true);
        el.onerror = () => finishHostPlayback(true);

        const safetyMs = Number(options.maxDurationMs || DEFAULT_HOST_MAX_DURATION_MS);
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

    function runNextVoiceQueueStep(myToken) {
        if (myToken !== voiceQueueToken || !voiceQueueActive) return;

        if (isFrozen) {
            voiceQueuePendingResume = true;
            return;
        }

        if (voiceQueueItems.length === 0) {
            voiceQueueActive = false;
            duckBgm(false);
            const doneCb = voiceQueueOnComplete;
            voiceQueueOnComplete = null;
            if (typeof doneCb === 'function') {
                try { doneCb(); } catch (err) {}
            }
            return;
        }

        const nextItem = voiceQueueItems.shift();
        const isUrlItem = nextItem.folder === 'url' || Boolean(nextItem.url);
        const folder = isUrlItem ? 'url' : (nextItem.folder === 'houses' ? 'houses' : 'host');
        const clipTarget = isUrlItem ? (nextItem.url || nextItem.key) : nextItem.key;
        const gapAfterMs = Math.max(0, Number(nextItem.gapMs ?? 180));

        const proceedAfterItem = () => {
            if (typeof nextItem.onEnd === 'function') {
                try { nextItem.onEnd(); } catch (err) {}
            }
            if (myToken !== voiceQueueToken || !voiceQueueActive) return;
            if (voiceQueueItems.length === 0) {
                runNextVoiceQueueStep(myToken);
                return;
            }
            if (isFrozen) {
                voiceQueuePendingResume = true;
                return;
            }
            voiceQueueGapTimer = setTimeout(() => {
                voiceQueueGapTimer = null;
                runNextVoiceQueueStep(myToken);
            }, gapAfterMs);
        };

        playSingleClipInternal(folder, clipTarget, {
            maxDurationMs: nextItem.maxDurationMs || DEFAULT_HOST_MAX_DURATION_MS,
            visualFallbackMs: nextItem.visualFallbackMs || 0,
            onStart: nextItem.onStart,
            onEnd: proceedAfterItem
        });
    }

    function playVoiceQueue(items, options = {}) {
        const onComplete = typeof options.onComplete === 'function' ? options.onComplete : null;
        const interrupt = options.interrupt !== false;
        const cleanList = Array.isArray(items) ? items.filter((it) => it && (it.key || it.url)) : [];

        if (cleanList.length === 0 || isFrozen) {
            if (onComplete) setTimeout(onComplete, 60);
            return false;
        }

        if ((hostPlaying || voiceQueueActive) && !interrupt) {
            if (voiceQueueActive) {
                voiceQueueItems.push(...cleanList);
                if (onComplete) {
                    const prevComplete = voiceQueueOnComplete;
                    voiceQueueOnComplete = () => {
                        if (typeof prevComplete === 'function') {
                            try { prevComplete(); } catch (err) {}
                        }
                        try { onComplete(); } catch (err) {}
                    };
                }
                return true;
            }
            // מקרה קצה: קובץ בודד מתנגן כרגע – משרשרים את התור מיד לסיום הקובץ הנוכחי
            const prevEnd = hostOnEndCallback;
            hostOnEndCallback = () => {
                if (typeof prevEnd === 'function') {
                    try { prevEnd(); } catch (err) {}
                }
                playVoiceQueue(cleanList, { interrupt: true, onComplete });
            };
            return true;
        }

        stopHostVoice(false);
        voiceQueueToken += 1;
        voiceQueueActive = true;
        voiceQueueItems = cleanList.slice();
        voiceQueueOnComplete = onComplete;
        duckBgm(true);
        runNextVoiceQueueStep(voiceQueueToken);
        return true;
    }

    function playHost(clipKey, options = {}) {
        const interrupt = options.interrupt !== false;
        if ((hostPlaying || voiceQueueActive) && !interrupt) {
            if (typeof options.onEnd === 'function') {
                setTimeout(options.onEnd, 40);
            }
            return false;
        }
        if (interrupt) {
            stopHostVoice(false);
        }
        return playSingleClipInternal('host', clipKey, {
            maxDurationMs: options.maxDurationMs || DEFAULT_HOST_MAX_DURATION_MS,
            visualFallbackMs: options.visualFallbackMs || 0,
            onStart: options.onStart,
            onEnd: options.onEnd
        });
    }

    function shuffleArray(list) {
        const arr = list.slice();
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = arr[i];
            arr[i] = arr[j];
            arr[j] = tmp;
        }
        return arr;
    }

    /**
     * שק ערבוב ללא חזרה (No-Repeat Bag):
     * מבטיח שאותו קליפ קריינות לעולם לא יתנגן פעמיים ברצף עד שכל השק הושמע,
     * ומסנן אוטומטית קבצים שעדיין לא קיימים בענן עם נפילה נקייה ל-fallbackKeys.
     */
    function pickNoRepeatClip(bagKey, fallbackKeys = []) {
        const rawPool = Array.isArray(bagKey)
            ? bagKey.slice()
            : (HOST_VARIETY_BAGS[bagKey] ? HOST_VARIETY_BAGS[bagKey].slice() : []);

        const normalizedKey = Array.isArray(bagKey) ? bagKey.join('|') : String(bagKey || '');
        const fallbackList = Array.isArray(fallbackKeys) ? fallbackKeys.slice() : [];

        // סינון לפי מלאי הענן שנטען (כדי שאם חלק מהקבצים טרם הועלו לא יהיה שקט)
        let eligible = rawPool.filter((k) => k && hasCloudClip('host', k));
        if (eligible.length === 0 && fallbackList.length > 0) {
            eligible = fallbackList.filter((k) => k && hasCloudClip('host', k));
        }
        if (eligible.length === 0) {
            eligible = rawPool.length > 0 ? rawPool : fallbackList;
        }
        if (eligible.length === 0) return '';
        if (eligible.length === 1) {
            varietyBagLastPick[normalizedKey] = eligible[0];
            return eligible[0];
        }

        const eligibleSet = new Set(eligible);
        let queue = Array.isArray(varietyBagQueues[normalizedKey])
            ? varietyBagQueues[normalizedKey].filter((k) => eligibleSet.has(k))
            : [];

        if (queue.length === 0) {
            queue = shuffleArray(eligible);
            const lastPicked = varietyBagLastPick[normalizedKey];
            // הגנה מפני חזרה כפולה בגבול שבין שק שהסתיים לשק חדש
            if (lastPicked && queue.length > 1 && queue[0] === lastPicked) {
                const swapIdx = 1 + Math.floor(Math.random() * (queue.length - 1));
                const tmp = queue[0];
                queue[0] = queue[swapIdx];
                queue[swapIdx] = tmp;
            }
        }

        const picked = queue.shift();
        varietyBagQueues[normalizedKey] = queue;
        varietyBagLastPick[normalizedKey] = picked;
        return picked;
    }

    function playHostFromBag(bagKey, options = {}) {
        const picked = pickNoRepeatClip(bagKey, options.fallbackKeys || []);
        if (!picked) {
            if (typeof options.onEnd === 'function') setTimeout(options.onEnd, 40);
            return false;
        }
        return playHost(picked, options);
    }

    function pickRandomHostKey(clipKeys) {
        if (!Array.isArray(clipKeys) || clipKeys.length === 0) return '';
        if (clipKeys.length === 1) return clipKeys[0];
        const picked = pickNoRepeatClip(clipKeys);
        if (picked) {
            lastRandomPickByGroup[clipKeys.join('|')] = picked;
            return picked;
        }
        const groupKey = clipKeys.join('|');
        const lastKey = lastRandomPickByGroup[groupKey];
        const candidates = clipKeys.filter((k) => k !== lastKey);
        const fallbackPicked = candidates[Math.floor(Math.random() * candidates.length)] || clipKeys[0];
        lastRandomPickByGroup[groupKey] = fallbackPicked;
        return fallbackPicked;
    }

    function playHostRandom(clipKeys, options = {}) {
        const picked = pickRandomHostKey(clipKeys);
        if (!picked) return false;
        return playHost(picked, options);
    }

    function playHouseVoice(houseId, variant = 'fast', options = {}) {
        const id = Number(houseId);
        if (!id) {
            if (typeof options.onEnd === 'function') setTimeout(options.onEnd, 40);
            return false;
        }
        const safeVar = ['fast', 'win', 'roast'].includes(variant) ? variant : 'fast';
        const clipKey = `h${id}_${safeVar}`;
        const interrupt = options.interrupt !== false;

        if ((hostPlaying || voiceQueueActive) && !interrupt) {
            if (typeof options.onEnd === 'function') setTimeout(options.onEnd, 40);
            return false;
        }
        if (interrupt) {
            stopHostVoice(false);
        }
        return playSingleClipInternal('houses', clipKey, {
            maxDurationMs: options.maxDurationMs || 18000,
            visualFallbackMs: options.visualFallbackMs || 0,
            onStart: options.onStart,
            onEnd: options.onEnd
        });
    }

    // =========================================================================
    // 7B. מנוע השדרן ההיברידי (v4.5: Pre-Cached Name Drops + Live AI Commentary)
    // =========================================================================
    function loadHybridAiPrefs() {
        try {
            const raw = window.localStorage.getItem(STORAGE_HYBRID_AI_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (typeof parsed.hybridAiHostEnabled === 'boolean') {
                hybridAiHostEnabled = parsed.hybridAiHostEnabled;
            }
        } catch (err) {}
    }

    function saveHybridAiPrefs() {
        try {
            window.localStorage.setItem(STORAGE_HYBRID_AI_KEY, JSON.stringify({
                hybridAiHostEnabled
            }));
        } catch (err) {}
    }

    function getHybridAiState(roomCode = '') {
        const code = String(roomCode || aiActiveRoomCode || '2026').trim();
        const set = aiCachedNameKeysByRoom.get(code);
        return {
            enabled: hybridAiHostEnabled,
            status: aiPrecacheStatus,
            hasGeminiKey: aiHasGeminiKey,
            roomCode: code,
            cachedCount: set ? set.size : 0
        };
    }

    function notifyHybridAiListeners() {
        const snapshot = getHybridAiState();
        aiHybridListeners.forEach((fn) => {
            try { fn(snapshot); } catch (err) {}
        });
        try {
            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent('hybridai:change', { detail: snapshot }));
            }
        } catch (err) {}
    }

    function onHybridAiChange(fn) {
        if (typeof fn !== 'function') return () => {};
        aiHybridListeners.add(fn);
        try { fn(getHybridAiState()); } catch (err) {}
        return () => aiHybridListeners.delete(fn);
    }

    function setHybridAiHostEnabled(enabled) {
        hybridAiHostEnabled = Boolean(enabled);
        saveHybridAiPrefs();
        notifyHybridAiListeners();
        return hybridAiHostEnabled;
    }

    function toggleHybridAiHost() {
        const next = setHybridAiHostEnabled(!hybridAiHostEnabled);
        playSfx('click');
        showAudioToast(next ? '🤖 שדרן ה-AI ההיברידי (שמות והערות חיות) הופעל!' : '🔇 שדרן ה-AI ההיברידי הושהה (קולות Fenrir הקבועים נשארים פעילים)');
        return next;
    }

    function registerAiNameClips(roomCode, keys = [], statusOverride = '') {
        const code = String(roomCode || aiActiveRoomCode || '2026').trim();
        aiActiveRoomCode = code;
        let set = aiCachedNameKeysByRoom.get(code);
        if (!set) {
            set = new Set();
            aiCachedNameKeysByRoom.set(code, set);
        }
        if (Array.isArray(keys)) {
            keys.forEach((k) => {
                if (k) set.add(String(k));
            });
        }
        if (statusOverride) {
            aiPrecacheStatus = statusOverride;
        } else if (set.size > 0) {
            aiPrecacheStatus = 'ready';
            aiHasGeminiKey = true;
        }
        notifyHybridAiListeners();
        return set.size;
    }

    function hasAiNameClip(roomCode, houseId, variant = 'fast') {
        const code = String(roomCode || aiActiveRoomCode || '2026').trim();
        const id = Number(houseId);
        const safeVar = ['fast', 'win', 'roast'].includes(variant) ? variant : 'fast';
        if (!id) return false;
        const set = aiCachedNameKeysByRoom.get(code);
        return Boolean(set && set.has(`name_h${id}_${safeVar}`));
    }

    function buildAiNameClipUrl(roomCode, houseId, variant = 'fast') {
        const code = String(roomCode || aiActiveRoomCode || '2026').trim();
        const id = Number(houseId);
        const safeVar = ['fast', 'win', 'roast'].includes(variant) ? variant : 'fast';
        return `/api/ai/audio/${encodeURIComponent(code)}/${encodeURIComponent(`name_h${id}_${safeVar}`)}`;
    }

    /**
     * מחזיר פריט מוכן ל-Voice Queue עבור קבוצה:
     * אם יש קליפ AI אישי מוכן לחדר (0ms השהיה) ← משתמש בו;
     * אחרת ← נופל אוטומטית לקובץ audio/houses/h{id}_{variant}.mp3 הקיים!
     */
    function getHybridHouseVoiceQueueItem(roomCode, houseId, variant = 'fast', extra = {}) {
        const id = Number(houseId);
        const safeVar = ['fast', 'win', 'roast'].includes(variant) ? variant : 'fast';
        if (!id) return null;

        if (hybridAiHostEnabled && hasAiNameClip(roomCode, id, safeVar)) {
            return Object.assign({
                folder: 'url',
                url: buildAiNameClipUrl(roomCode, id, safeVar),
                gapMs: 240,
                maxDurationMs: 16000
            }, extra || {});
        }

        return Object.assign({
            folder: 'houses',
            key: `h${id}_${safeVar}`,
            gapMs: 240,
            maxDurationMs: 18000
        }, extra || {});
    }

    /**
     * משמיע קול שם קבוצה היברידי:
     * 1. קודם בודק אם קיים קליפ AI מוכן מראש בחדר (name_h{id}_{variant}) -> 0ms השהיה!
     * 2. אם לא -> נופל אוטומטית ל-playHouseVoice (30 קובצי houses/ הקיימים).
     */
    function playHybridHouseVoice(roomCode, houseId, variant = 'fast', options = {}) {
        const id = Number(houseId);
        if (!id) {
            if (typeof options.onEnd === 'function') setTimeout(options.onEnd, 40);
            return false;
        }
        const safeVar = ['fast', 'win', 'roast'].includes(variant) ? variant : 'fast';

        if (hybridAiHostEnabled && hasAiNameClip(roomCode, id, safeVar)) {
            const interrupt = options.interrupt !== false;
            if ((hostPlaying || voiceQueueActive) && !interrupt) {
                if (typeof options.onEnd === 'function') setTimeout(options.onEnd, 40);
                return false;
            }
            if (interrupt) {
                stopHostVoice(false);
            }
            return playSingleClipInternal('url', buildAiNameClipUrl(roomCode, id, safeVar), {
                maxDurationMs: options.maxDurationMs || 16000,
                visualFallbackMs: options.visualFallbackMs || 0,
                onStart: options.onStart,
                onEnd: options.onEnd
            });
        }

        return playHouseVoice(id, safeVar, options);
    }

    /**
     * משמיע קליפ פרשנות AI חיה (WAV/MP3 מ-/api/ai/audio/...) עם Auto-Ducking מלא
     */
    function playAiCommentaryClip(audioUrl, options = {}) {
        const cleanUrl = String(audioUrl || '').trim();
        const interrupt = options.interrupt !== false;

        if (!hybridAiHostEnabled || !cleanUrl) {
            if (options.visualFallbackMs > 0 && typeof options.onStart === 'function') {
                try { options.onStart(); } catch (err) {}
                setTimeout(() => {
                    if (typeof options.onEnd === 'function') options.onEnd();
                }, Number(options.visualFallbackMs));
                return true;
            }
            if (typeof options.onEnd === 'function') setTimeout(options.onEnd, 40);
            return false;
        }

        if ((hostPlaying || voiceQueueActive) && !interrupt) {
            return playVoiceQueue([{
                folder: 'url',
                url: cleanUrl,
                maxDurationMs: options.maxDurationMs || 16000,
                visualFallbackMs: options.visualFallbackMs || 0,
                onStart: options.onStart,
                onEnd: options.onEnd
            }], { interrupt: false });
        }

        if (interrupt) {
            stopHostVoice(false);
        }
        return playSingleClipInternal('url', cleanUrl, {
            maxDurationMs: options.maxDurationMs || 16000,
            visualFallbackMs: options.visualFallbackMs || 0,
            onStart: options.onStart,
            onEnd: options.onEnd
        });
    }

    function refreshAiStatus(roomCode = '') {
        if (typeof fetch !== 'function') return Promise.resolve(getHybridAiState(roomCode));
        const code = String(roomCode || aiActiveRoomCode || '2026').trim();
        aiActiveRoomCode = code;
        return fetch(`/api/ai/status?room=${encodeURIComponent(code)}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((json) => {
                if (!json || !json.ok) return getHybridAiState(code);
                aiHasGeminiKey = Boolean(json.hasGeminiKey);
                if (Array.isArray(json.availableKeys)) {
                    registerAiNameClips(
                        code,
                        json.availableKeys,
                        json.precacheInFlight ? 'precaching' : (json.availableKeys.length > 0 ? 'ready' : (aiHasGeminiKey ? 'idle' : 'text_only'))
                    );
                } else {
                    aiPrecacheStatus = aiHasGeminiKey ? 'idle' : 'text_only';
                    notifyHybridAiListeners();
                }
                return getHybridAiState(code);
            })
            .catch(() => getHybridAiState(code));
    }

    function precacheRoomNames(roomCode, houses, eventTitle = '') {
        if (!hybridAiHostEnabled || typeof fetch !== 'function') {
            return Promise.resolve(getHybridAiState(roomCode));
        }
        const code = String(roomCode || aiActiveRoomCode || '2026').trim();
        aiActiveRoomCode = code;
        const list = Array.isArray(houses) ? houses : [];
        if (list.length === 0) return Promise.resolve(getHybridAiState(code));

        aiPrecacheStatus = 'precaching';
        notifyHybridAiListeners();

        return fetch('/api/ai/precache-names', {
            method: 'POST',
            headers: (() => { const h = { 'Content-Type': 'application/json' }; try { const t = localStorage.getItem('or_haerua_auth_token_v5'); if (t) h.Authorization = 'Bearer ' + t; } catch (e) {} return h; })(),
            body: JSON.stringify({
                roomCode: code,
                eventTitle: String(eventTitle || '').trim(),
                houses: list.map((h) => ({
                    id: h.id,
                    name: h.name,
                    shortName: h.shortName
                }))
            })
        })
            .then((res) => (res.ok ? res.json() : null))
            .then((json) => {
                if (!json || !json.ok) return getHybridAiState(code);
                aiHasGeminiKey = Boolean(json.hasGeminiKey);
                const nextStatus = json.mode === 'text_only'
                    ? 'text_only'
                    : (Array.isArray(json.availableKeys) && json.availableKeys.length >= list.length * 3 ? 'ready' : 'precaching');
                registerAiNameClips(code, json.availableKeys || [], nextStatus);
                return getHybridAiState(code);
            })
            .catch(() => {
                aiPrecacheStatus = 'text_only';
                notifyHybridAiListeners();
                return getHybridAiState(code);
            });
    }

    // =========================================================================
    // 8. נגן מוזיקת רקע (BGM), Crossfade כפול-ערוצים, Auto-DJ ו-Auto-Ducking
    // =========================================================================
    function ensureSecondaryBgmEl() {
        if (!bgmSecondaryEl && typeof document !== 'undefined') {
            bgmSecondaryEl = document.createElement('audio');
            bgmSecondaryEl.loop = true;
            bgmSecondaryEl.preload = 'auto';
            bgmSecondaryEl.muted = masterMuted;
        }
        return bgmSecondaryEl;
    }

    function getActiveBgmEl() {
        if (bgmActiveSlot === 'secondary') {
            return ensureSecondaryBgmEl() || document.getElementById('bgmAudio');
        }
        return document.getElementById('bgmAudio');
    }

    function getInactiveBgmEl() {
        if (bgmActiveSlot === 'secondary') {
            return document.getElementById('bgmAudio');
        }
        return ensureSecondaryBgmEl();
    }

    function getEffectiveBgmTargetVolume() {
        if (talkDuckActive) return 0.03;
        if (bgmDucked && autoDuckingEnabled) {
            return Math.max(0.04, bgmBaseVolume * 0.18);
        }
        return bgmBaseVolume;
    }

    function loadAutoDjPrefs() {
        try {
            const raw = window.localStorage.getItem(STORAGE_AUTODJ_PREFS_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (typeof parsed.autoDjEnabled === 'boolean') autoDjEnabled = parsed.autoDjEnabled;
            if (typeof parsed.candleBgmEnabled === 'boolean') candleBgmEnabled = parsed.candleBgmEnabled;
            if (typeof parsed.midgameTranceAfterCandle4 === 'boolean') midgameTranceAfterCandle4 = parsed.midgameTranceAfterCandle4;
            if (typeof parsed.autoDuckingEnabled === 'boolean') autoDuckingEnabled = parsed.autoDuckingEnabled;
            if (typeof parsed.bgmVolume === 'number' && !Number.isNaN(parsed.bgmVolume)) {
                bgmBaseVolume = Math.max(0.05, Math.min(1, parsed.bgmVolume));
            }
        } catch (err) {}
    }

    function saveAutoDjPrefs() {
        try {
            window.localStorage.setItem(STORAGE_AUTODJ_PREFS_KEY, JSON.stringify({
                autoDjEnabled,
                candleBgmEnabled,
                midgameTranceAfterCandle4,
                autoDuckingEnabled,
                bgmVolume: bgmBaseVolume
            }));
        } catch (err) {}
    }

    function getAutoDjState() {
        return {
            autoDjEnabled,
            candleBgmEnabled,
            midgameTranceAfterCandle4,
            autoDuckingEnabled,
            bgmPlaying,
            bgmVolume: bgmBaseVolume,
            currentBgmKey,
            currentBgmLabel,
            currentSceneKey,
            bgmLoadedSrc,
            cloudBgmCount: cloudBgmList.length
        };
    }

    function notifyAutoDjListeners() {
        const snapshot = getAutoDjState();
        autoDjListeners.forEach((fn) => {
            try { fn(snapshot); } catch (err) {}
        });
        try {
            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent('autodj:change', { detail: snapshot }));
            }
        } catch (err) {}
    }

    function onAutoDjChange(fn) {
        if (typeof fn !== 'function') return () => {};
        autoDjListeners.add(fn);
        try { fn(getAutoDjState()); } catch (err) {}
        return () => autoDjListeners.delete(fn);
    }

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
        notifyAutoDjListeners();
    }

    function cancelCrossfade(stopInactive = true) {
        if (bgmCrossfadeRaf) {
            cancelAnimationFrame(bgmCrossfadeRaf);
            bgmCrossfadeRaf = null;
        }
        if (stopInactive) {
            const inactive = getInactiveBgmEl();
            if (inactive && !inactive.paused) {
                try { inactive.pause(); } catch (err) {}
            }
        }
    }

    function rampBgmVolume(targetVol, durationMs = 260) {
        const audioEl = getActiveBgmEl();
        if (!audioEl) return;

        if (bgmFadeRaf) {
            cancelAnimationFrame(bgmFadeRaf);
            bgmFadeRaf = null;
        }

        const startVol = audioEl.volume;
        const clampedTarget = Math.max(0.0, Math.min(1, targetVol));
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
        saveAutoDjPrefs();
        if (!talkDuckActive) {
            const target = getEffectiveBgmTargetVolume();
            rampBgmVolume(target, 180);
        }
        notifyAutoDjListeners();
    }

    function setBgmMasterVolume(vol) {
        return setBgmVolume(vol);
    }

    function duckBgm(isDucked) {
        bgmDucked = Boolean(isDucked);
        const audioEl = getActiveBgmEl();
        if (!audioEl || audioEl.paused || talkDuckActive) return;
        const target = getEffectiveBgmTargetVolume();
        rampBgmVolume(target, bgmDucked ? 180 : 420);
    }

    function resolveBgmUrlByFilename(filename) {
        if (!filename) return null;
        const targetLower = String(filename).toLowerCase();

        // התאמה מול רשימת קובצי ה-BGM הקיימים בפועל בשרת
        if (cloudBgmList.length > 0) {
            const found = cloudBgmList.find((t) => String(t.name || '').toLowerCase() === targetLower);
            if (found && found.url) return found.url;
            if (cloudInventoryLoaded) return null;
        } else if (cloudInventoryLoaded) {
            return null;
        }

        return `audio/bgm/${encodeURIComponent(filename)}`;
    }

    function findCatalogKeyByFilename(filenameOrUrl) {
        if (!filenameOrUrl) return '';
        let decoded = String(filenameOrUrl);
        try { decoded = decodeURIComponent(decoded); } catch (err) {}
        const lower = decoded.toLowerCase();
        const entries = Object.entries(BGM_TRACK_CATALOG);
        for (let i = 0; i < entries.length; i++) {
            const [key, info] = entries[i];
            if (lower.endsWith(info.file.toLowerCase())) {
                return key;
            }
        }
        return '';
    }

    function findLabelForUrl(url, fallbackLabel = '') {
        if (fallbackLabel) return fallbackLabel;
        const catKey = findCatalogKeyByFilename(url);
        if (catKey && BGM_TRACK_CATALOG[catKey]) {
            return BGM_TRACK_CATALOG[catKey].label;
        }
        const found = cloudBgmList.find((t) => t.url === url);
        if (found && found.label) return `🎵 ${found.label}`;
        return '🎵 מוזיקת רקע';
    }

    function syncBgmSelectDropdown(url) {
        const select = document.getElementById('bgmTrackSelect');
        if (!select || !url) return;
        const hasOpt = Array.from(select.options || []).some((opt) => opt.value === url);
        if (hasOpt && select.value !== url) {
            select.value = url;
        }
    }

    /**
     * מעבר Crossfade חלק בין רצועת המוזיקה הנוכחית לרצועה החדשה (ברירת מחדל: 1.8 שנ׳).
     * מקבל מפתח קטלוג (למשל 'candle_3' / 'trance'), שם קובץ MP3 או כתובת URL מלאה.
     */
    function crossfadeBgmTo(trackOrUrl, fadeMs = 1800, options = {}) {
        ensureAudioContext();
        if (!trackOrUrl) return false;

        let resolvedUrl = '';
        let resolvedKey = options.trackKey || '';
        let resolvedLabel = options.label || '';

        if (BGM_TRACK_CATALOG[trackOrUrl]) {
            resolvedKey = trackOrUrl;
            resolvedLabel = resolvedLabel || BGM_TRACK_CATALOG[trackOrUrl].label;
            resolvedUrl = resolveBgmUrlByFilename(BGM_TRACK_CATALOG[trackOrUrl].file) || '';
        } else if (/^https?:\/\/|^blob:|^\//i.test(trackOrUrl) || String(trackOrUrl).includes('/')) {
            resolvedUrl = trackOrUrl;
            resolvedKey = resolvedKey || findCatalogKeyByFilename(trackOrUrl);
            resolvedLabel = findLabelForUrl(trackOrUrl, resolvedLabel);
        } else {
            resolvedUrl = resolveBgmUrlByFilename(trackOrUrl) || '';
            resolvedKey = resolvedKey || findCatalogKeyByFilename(trackOrUrl);
            resolvedLabel = findLabelForUrl(resolvedUrl || trackOrUrl, resolvedLabel);
        }

        if (!resolvedUrl) return false;

        const currentEl = getActiveBgmEl();
        const incomingEl = getInactiveBgmEl();
        if (!currentEl) return false;

        const sameTrackPlaying = Boolean(
            bgmPlaying &&
            bgmLoadedSrc === resolvedUrl &&
            !currentEl.paused
        );
        if (sameTrackPlaying) {
            currentBgmKey = resolvedKey || currentBgmKey;
            currentBgmLabel = resolvedLabel || currentBgmLabel;
            rampBgmVolume(getEffectiveBgmTargetVolume(), 300);
            syncBgmSelectDropdown(resolvedUrl);
            notifyAutoDjListeners();
            return true;
        }

        if (isFrozen) {
            bgmLoadedSrc = resolvedUrl;
            currentBgmKey = resolvedKey;
            currentBgmLabel = resolvedLabel;
            syncBgmSelectDropdown(resolvedUrl);
            notifyAutoDjListeners();
            return true;
        }

        cancelCrossfade(false);
        if (bgmFadeRaf) {
            cancelAnimationFrame(bgmFadeRaf);
            bgmFadeRaf = null;
        }

        const targetVol = getEffectiveBgmTargetVolume();
        const safeFadeMs = Math.max(120, Number(fadeMs) || 1800);

        // אם אין רצועה מנגנת כרגע או שאין ערוץ משני — ניגון ישיר עם Fade-In חלק
        if (!incomingEl || currentEl.paused || !bgmPlaying) {
            currentEl.src = resolvedUrl;
            currentEl.loop = true;
            currentEl.muted = masterMuted;
            currentEl.volume = 0.01;
            currentEl.play().then(() => {
                bgmLoadedSrc = resolvedUrl;
                bgmPlaying = true;
                currentBgmKey = resolvedKey;
                currentBgmLabel = resolvedLabel;
                syncBgmSelectDropdown(resolvedUrl);
                rampBgmVolume(targetVol, Math.min(safeFadeMs, 1100));
                updateBgmButtonUI();
                if (options.showToast) showAudioToast(`🎵 מתנגן: ${currentBgmLabel}`);
            }).catch(() => {
                bgmPlaying = false;
                updateBgmButtonUI();
            });
            return true;
        }

        // Crossfade אמיתי בין הערוץ הנוכחי לערוץ הנכנס
        const outgoingEl = currentEl;
        const outgoingStartVol = outgoingEl.volume;

        incomingEl.src = resolvedUrl;
        incomingEl.loop = true;
        incomingEl.muted = masterMuted;
        incomingEl.volume = 0.01;

        incomingEl.play().then(() => {
            bgmActiveSlot = bgmActiveSlot === 'primary' ? 'secondary' : 'primary';
            bgmLoadedSrc = resolvedUrl;
            bgmPlaying = true;
            currentBgmKey = resolvedKey;
            currentBgmLabel = resolvedLabel;
            syncBgmSelectDropdown(resolvedUrl);
            updateBgmButtonUI();
            if (options.showToast) showAudioToast(`🎵 מתנגן: ${currentBgmLabel}`);

            const startTime = performance.now();
            function step(now) {
                const t = Math.min(1, (now - startTime) / safeFadeMs);
                const liveTarget = getEffectiveBgmTargetVolume();
                incomingEl.volume = Math.max(0.01, liveTarget * t);
                outgoingEl.volume = Math.max(0.0, outgoingStartVol * (1 - t));

                if (t < 1) {
                    bgmCrossfadeRaf = requestAnimationFrame(step);
                } else {
                    bgmCrossfadeRaf = null;
                    incomingEl.volume = getEffectiveBgmTargetVolume();
                    try {
                        outgoingEl.pause();
                        outgoingEl.currentTime = 0;
                    } catch (err) {}
                }
            }
            bgmCrossfadeRaf = requestAnimationFrame(step);
        }).catch(() => {
            // גיבוי אם ניגון הערוץ המשני נחסם
            outgoingEl.src = resolvedUrl;
            outgoingEl.muted = masterMuted;
            outgoingEl.volume = targetVol;
            outgoingEl.play().then(() => {
                bgmLoadedSrc = resolvedUrl;
                bgmPlaying = true;
                currentBgmKey = resolvedKey;
                currentBgmLabel = resolvedLabel;
                syncBgmSelectDropdown(resolvedUrl);
                updateBgmButtonUI();
            }).catch(() => {});
        });

        return true;
    }

    /**
     * דעיכה הדרגתית ועצירה רכה של מוזיקת הרקע (לטקס ההוקרה לאבא ולאמא או לעצירה ידנית)
     */
    function fadeOutBgm(fadeMs = 2000, onDone = null) {
        cancelCrossfade(true);
        if (bgmFadeRaf) {
            cancelAnimationFrame(bgmFadeRaf);
            bgmFadeRaf = null;
        }

        const audioEl = getActiveBgmEl();
        if (!audioEl || audioEl.paused) {
            bgmPlaying = false;
            currentBgmKey = '';
            currentBgmLabel = 'שקט נקי';
            updateBgmButtonUI();
            if (typeof onDone === 'function') onDone();
            return true;
        }

        const startVol = audioEl.volume;
        const dur = Math.max(150, Number(fadeMs) || 2000);
        const startTime = performance.now();

        function step(now) {
            const t = Math.min(1, (now - startTime) / dur);
            audioEl.volume = Math.max(0.0, startVol * (1 - t));
            if (t < 1) {
                bgmFadeRaf = requestAnimationFrame(step);
            } else {
                bgmFadeRaf = null;
                try { audioEl.pause(); } catch (err) {}
                audioEl.volume = bgmBaseVolume;
                bgmPlaying = false;
                currentBgmKey = '';
                currentBgmLabel = 'שקט נקי';
                updateBgmButtonUI();
                if (typeof onDone === 'function') onDone();
            }
        }

        bgmFadeRaf = requestAnimationFrame(step);
        return true;
    }

    function playBgmByTrackKey(trackKey, fadeMs = 1500) {
        if (!trackKey || !BGM_TRACK_CATALOG[trackKey]) return false;
        const ok = crossfadeBgmTo(trackKey, fadeMs, { showToast: true });
        if (!ok) {
            showAudioToast(`ℹ️ הקובץ ${BGM_TRACK_CATALOG[trackKey].file} עדיין לא נמצא בתיקיית bgm`);
        }
        return ok;
    }

    /**
     * מנוע Auto-DJ לפי סצנה / נר (עם Fallback חכם):
     * נקרא אוטומטית ממעברי המסכים (לובי, חנוכייה, נרות 1–8, הפסקת נר 4, פודיום, טקס תודה).
     */
    function applyAutoDjForScene(sceneKey, options = {}) {
        const cleanScene = String(sceneKey || '').trim();
        if (!cleanScene) return false;
        currentSceneKey = cleanScene;

        if (!autoDjEnabled && !options.force) {
            notifyAutoDjListeners();
            return false;
        }

        // הפסקת אמצע אחרי נר 4 נשלטת ע"י המתג הייעודי
        if (cleanScene === 'midgame_break' && !midgameTranceAfterCandle4 && !options.force) {
            notifyAutoDjListeners();
            return false;
        }

        // אם פסקול ייחודי לכל נר כבוי – כל נרות 1–8 יורדים לרצועת הרקע האחידה של השאלות
        let effectiveScene = cleanScene;
        if (!candleBgmEnabled && /^candle_[1-8]$/.test(cleanScene)) {
            effectiveScene = 'candle_2';
        }

        const candidates = AUTO_DJ_STAGE_MAP[effectiveScene] || [];
        let chosenUrl = null;
        let chosenFile = '';

        for (let i = 0; i < candidates.length; i++) {
            const url = resolveBgmUrlByFilename(candidates[i]);
            if (url) {
                chosenUrl = url;
                chosenFile = candidates[i];
                break;
            }
        }

        // בטקס ההוקרה להורים: אם אין קובץ bgm_thanks_soft.mp3 – דעיכה רכה לשקט נקי ומכבד!
        if (cleanScene === 'thanks_ceremony' && !chosenUrl) {
            fadeOutBgm(options.fadeMs || 2200);
            return true;
        }

        // גיבוי כללי לשיר הראשון שזמין בתיקיית bgm
        if (!chosenUrl && cloudBgmList.length > 0) {
            chosenUrl = cloudBgmList[0].url;
            chosenFile = cloudBgmList[0].name;
        }

        if (!chosenUrl) {
            notifyAutoDjListeners();
            return false;
        }

        const fadeMs = Number(options.fadeMs || (cleanScene === 'podium' ? 1400 : 1800));
        return crossfadeBgmTo(chosenUrl, fadeMs, {
            trackKey: findCatalogKeyByFilename(chosenFile),
            label: findLabelForUrl(chosenUrl)
        });
    }

    function setAutoDjEnabled(enabled) {
        autoDjEnabled = Boolean(enabled);
        saveAutoDjPrefs();
        notifyAutoDjListeners();
        return autoDjEnabled;
    }

    function setCandleBgmEnabled(enabled) {
        candleBgmEnabled = Boolean(enabled);
        saveAutoDjPrefs();
        notifyAutoDjListeners();
        return candleBgmEnabled;
    }

    function setMidgameTranceEnabled(enabled) {
        midgameTranceAfterCandle4 = Boolean(enabled);
        saveAutoDjPrefs();
        notifyAutoDjListeners();
        return midgameTranceAfterCandle4;
    }

    function setAutoDuckingEnabled(enabled) {
        autoDuckingEnabled = Boolean(enabled);
        saveAutoDjPrefs();
        const audioEl = getActiveBgmEl();
        if (audioEl && !audioEl.paused && !talkDuckActive) {
            rampBgmVolume(getEffectiveBgmTargetVolume(), 240);
        }
        notifyAutoDjListeners();
        return autoDuckingEnabled;
    }

    function populateBgmSelector(tracks) {
        const select = document.getElementById('bgmTrackSelect');
        if (!select) return;

        if (!Array.isArray(tracks) || tracks.length === 0) {
            select.innerHTML = '<option value="">🎵 בחר שיר (📂 מהמחשב)</option>';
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
                if (!json) return;
                cloudInventoryLoaded = true;
                if (Array.isArray(json.host)) {
                    availableHostFiles.clear();
                    json.host.forEach((f) => availableHostFiles.add(f));
                }
                if (Array.isArray(json.houses)) {
                    availableHouseFiles.clear();
                    json.houses.forEach((f) => availableHouseFiles.add(f));
                }
                if (Array.isArray(json.bgm)) {
                    cloudBgmList = json.bgm;
                    populateBgmSelector(cloudBgmList);
                }
                notifyAutoDjListeners();
            })
            .catch(() => {});
    }

    function selectCloudBgm(url, autoPlay = true) {
        if (!url) return;
        ensureAudioContext();

        try {
            localStorage.setItem(STORAGE_BGM_KEY, url);
        } catch (err) {}

        syncBgmSelectDropdown(url);

        if (autoPlay && !isFrozen) {
            const found = cloudBgmList.find((t) => t.url === url);
            crossfadeBgmTo(url, 900, {
                label: found ? `🎵 ${found.label}` : findLabelForUrl(url),
                showToast: true
            });
        } else {
            bgmLoadedSrc = url;
            currentBgmKey = findCatalogKeyByFilename(url);
            currentBgmLabel = findLabelForUrl(url);
            notifyAutoDjListeners();
        }
    }

    function tryPlayCandidates(audioEl, idx = 0) {
        const list = cloudBgmList.length > 0
            ? cloudBgmList.map((t) => t.url).concat(FALLBACK_BGM_CANDIDATES)
            : FALLBACK_BGM_CANDIDATES;

        if (idx >= list.length) {
            bgmPlaying = false;
            updateBgmButtonUI();
            showAudioToast('📂 לחץ על 📂 מהמחשב במגירת הבמאי כדי לטעון שיר MP3');
            return;
        }

        const candidate = list[idx];
        audioEl.src = candidate;
        audioEl.muted = masterMuted;
        audioEl.volume = getEffectiveBgmTargetVolume();
        audioEl.play().then(() => {
            bgmLoadedSrc = candidate;
            bgmPlaying = true;
            currentBgmKey = findCatalogKeyByFilename(candidate);
            currentBgmLabel = findLabelForUrl(candidate);
            updateBgmButtonUI();
        }).catch(() => {
            tryPlayCandidates(audioEl, idx + 1);
        });
    }

    function startBgm() {
        ensureAudioContext();
        const audioEl = getActiveBgmEl();
        if (!audioEl || isFrozen) return false;
        if (!audioEl.paused && bgmPlaying) return true;

        audioEl.muted = masterMuted;
        audioEl.volume = getEffectiveBgmTargetVolume();

        if (bgmLoadedSrc) {
            if (!audioEl.src || !audioEl.src.endsWith(bgmLoadedSrc)) {
                audioEl.src = bgmLoadedSrc;
            }
            audioEl.play().then(() => {
                bgmPlaying = true;
                currentBgmKey = findCatalogKeyByFilename(bgmLoadedSrc);
                currentBgmLabel = findLabelForUrl(bgmLoadedSrc);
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
        cancelCrossfade(true);
        const audioEl = getActiveBgmEl();
        if (!audioEl) return false;

        if (!audioEl.paused) {
            audioEl.pause();
            bgmPlaying = false;
            currentBgmLabel = 'מושהה';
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
        if (!input) return;

        input.addEventListener('change', (e) => {
            try {
                const file = e.target.files && e.target.files[0];
                if (!file) return;
                const objectUrl = URL.createObjectURL(file);
                const cleanTitle = file.name.replace(/\.mp3$/i, '').slice(0, 26);

                const select = document.getElementById('bgmTrackSelect');
                if (select) {
                    const opt = document.createElement('option');
                    opt.value = objectUrl;
                    opt.textContent = `📂 ${cleanTitle}`;
                    select.insertBefore(opt, select.firstChild);
                    select.value = objectUrl;
                }

                crossfadeBgmTo(objectUrl, 700, {
                    label: `📂 ${cleanTitle}`,
                    showToast: true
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

        loadAutoDjPrefs();
        loadHybridAiPrefs();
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

        HOST_VARIETY_BAGS,
        BGM_TRACK_CATALOG,
        AUTO_DJ_STAGE_MAP,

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
        pickRandomHostKey,
        pickNoRepeatClip,
        playHostFromBag,
        playHouseVoice,
        playHybridHouseVoice,
        getHybridHouseVoiceQueueItem,
        playAiCommentaryClip,
        precacheRoomNames,
        refreshAiStatus,
        registerAiNameClips,
        hasAiNameClip,
        getHybridAiState,
        setHybridAiHostEnabled,
        toggleHybridAiHost,
        isHybridAiHostEnabled: () => hybridAiHostEnabled,
        onHybridAiChange,

        playVoiceQueue,
        clearVoiceQueue,
        fadeOutHostVoice,
        stopHostVoice,
        pauseHostVoice,
        resumeHostVoice,
        toggleHostVoice,
        setHostVoiceEnabled,
        setHostVolume,
        isHostVoiceEnabled: () => hostVoiceEnabled,
        isVoiceActive: () => Boolean(hostPlaying || voiceQueueActive),
        getHouseVoicesCount: () => availableHouseFiles.size,

        loadCloudAudioList,
        selectCloudBgm,
        startBgm,
        toggleBgm,
        pickBgmFile,
        setBgmVolume,
        setBgmMasterVolume,
        duckBgm,
        crossfadeBgmTo,
        fadeOutBgm,
        playBgmByTrackKey,
        applyAutoDjForScene,
        getAutoDjState,
        setAutoDjEnabled,
        setCandleBgmEnabled,
        setMidgameTranceEnabled,
        setAutoDuckingEnabled,
        onAutoDjChange,
        isBgmPlaying: () => bgmPlaying,

        burstConfetti,
        burstGoldSparks,
        startAmbientSparks,
        resizeCanvases
    };
})();