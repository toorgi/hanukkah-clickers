/* ============================================================================
   המרוץ לאור - משפחת תורג'מן (מהדורת אולפן פרימיום)
   מנוע שמע אולפני, מוזיקת רקע וקונפטי: public/js/audio.js
   חושף את האובייקט הגלובלי: window.AudioFX
   כולל: אפקטים קוליים אולפניים (Web Audio API) ללא הקראת AI,
   נגן MP3 למוזיקת רקע עם Auto-Ducking, וניצוצות זהב + קונפטי חי.
   ============================================================================ */

(function () {
    'use strict';

    // =========================================================================
    // 1. מצב פנימי של מנוע השמע והאנימציות
    // =========================================================================
    let audioCtx = null;
    let sfxEnabled = true;
    let bgmPlaying = false;
    let bgmBaseVolume = 0.35;
    let bgmLoadedSrc = null;

    // מצב קנבס הקונפטי והניצוצות ברקע
    let confettiParticles = [];
    let confettiRafId = null;
    let ambientSparks = [];
    let ambientRafId = null;
    let isInitialized = false;

    const DEFAULT_BGM_CANDIDATES = [
        'הקליקרים_מוכנים.mp3',
        '%D7%94%D7%A7%D7%9C%D7%99%D7%A7%D7%A8%D7%99%D7%9D_%D7%9E%D7%95%D7%9B%D7%A0%D7%99%D7%9D.mp3',
        'audio/intro.mp3'
    ];

    // =========================================================================
    // 2. אתחול Web Audio Context בטוח (נפתח באינטראקציה הראשונה)
    // =========================================================================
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

    /**
     * ניגון תו בודד מעוצב עם מעטפת (Envelope) נקייה ללא קליקים
     */
    function playTone(freq, startOffset, duration, type = 'sine', volume = 0.16, slideToFreq = null) {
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
        } catch (err) {
            // הגנה מפני שגיאות אודיו בדפדפן
        }
    }

    /**
     * ניגון אקורד חגיגי (רצף תווים או בו-זמנית)
     */
    function playChord(notes, stepDelay = 0.06, duration = 0.35, type = 'triangle', volume = 0.14) {
        notes.forEach((freq, idx) => {
            playTone(freq, idx * stepDelay, duration, type, volume);
        });
    }

    // =========================================================================
    // 3. ספריית אפקטים אולפניים (SFX) – ללא הקראת AI רובוטית
    // =========================================================================
    function playSfx(soundName) {
        if (!sfxEnabled) return;
        const ctx = ensureAudioContext();
        if (!ctx) return;

        switch (soundName) {
            case 'click':
                playTone(620, 0, 0.06, 'sine', 0.11, 780);
                break;

            case 'candle':
                // צליל הדלקת נר קסום ועולה
                playChord([523.25, 659.25, 783.99, 1046.5], 0.07, 0.42, 'triangle', 0.15);
                break;

            case 'question':
                // פתיחת שאלה אולפנית דרמטית
                playTone(392.0, 0, 0.14, 'triangle', 0.14);
                playTone(523.25, 0.11, 0.24, 'triangle', 0.16);
                break;

            case 'golden':
                // התרעת נר הזהב (ניקוד כפול ×2!)
                playChord([587.33, 739.99, 880.0, 1174.66, 1479.98], 0.065, 0.45, 'sawtooth', 0.11);
                break;

            case 'openClickers':
                // "דינג!" חד לפתיחת שעון העצר והקליקרים
                playTone(880, 0, 0.18, 'sine', 0.2);
                playTone(1318.5, 0.08, 0.32, 'triangle', 0.18);
                break;

            case 'tick':
                // תקתוק שעון עצר רגיל
                playTone(760, 0, 0.045, 'triangle', 0.09, 640);
                break;

            case 'urgentTick':
                // תקתוק מהיר ומתוח ב-3 השניות האחרונות
                playTone(1046.5, 0, 0.06, 'square', 0.11, 880);
                playTone(1396.9, 0.055, 0.055, 'sine', 0.1);
                break;

            case 'vote':
                // צליל קליטת הקשה מטלפון כשר
                playTone(698.46, 0, 0.07, 'sine', 0.12, 987.77);
                break;

            case 'reveal':
                // חשיפת תשובה נכונה
                playChord([523.25, 659.25, 783.99], 0.05, 0.35, 'triangle', 0.16);
                break;

            case 'victory':
                // תרועת ניצחון למסך הזוכים הענק
                playChord([523.25, 659.25, 783.99, 1046.5], 0.075, 0.45, 'triangle', 0.18);
                playTone(1318.5, 0.32, 0.52, 'sine', 0.16);
                break;

            case 'fanfare':
                // תרועת פודיום המנצחים הגדול
                playTone(523.25, 0.0, 0.16, 'triangle', 0.18);
                playTone(523.25, 0.18, 0.16, 'triangle', 0.18);
                playTone(523.25, 0.36, 0.16, 'triangle', 0.18);
                playTone(659.25, 0.54, 0.26, 'triangle', 0.2);
                playTone(783.99, 0.82, 0.26, 'triangle', 0.2);
                playChord([523.25, 659.25, 783.99, 1046.5], 0.02, 0.85, 'triangle', 0.16);
                break;

            case 'buzzer':
                // באזזר אולפני חד לתפיסה ראשונה בנר 3
                playTone(440, 0, 0.14, 'sawtooth', 0.16, 660);
                playTone(880, 0.12, 0.28, 'triangle', 0.2);
                break;

            case 'grade100':
                // ציון 100 מאבא המורה
                playChord([523.25, 659.25, 783.99, 1046.5, 1318.5], 0.06, 0.42, 'triangle', 0.17);
                break;

            case 'grade70':
                // ציון 70 – יש פוטנציאל
                playTone(440, 0, 0.16, 'triangle', 0.15);
                playTone(554.37, 0.16, 0.26, 'triangle', 0.15);
                break;

            case 'grade0':
                // "ללוח!" – ירידת תווים קומית
                playTone(392.0, 0, 0.18, 'sawtooth', 0.12, 349.23);
                playTone(329.63, 0.18, 0.2, 'sawtooth', 0.12, 293.66);
                playTone(261.63, 0.38, 0.35, 'sawtooth', 0.13, 196.0);
                break;

            case 'wheelTick':
                // נקישה קצרה לסיבוב גלגל המשימות של נועה
                playTone(920, 0, 0.032, 'triangle', 0.11, 520);
                break;

            case 'wheelWin':
                // זכייה בגלגל המשימות
                playChord([587.33, 739.99, 880.0, 1174.66], 0.07, 0.45, 'triangle', 0.18);
                break;

            case 'bonus':
                // בונוס נקודות מתנה (למשל מנר 8 של נועה)
                playChord([659.25, 783.99, 987.77, 1318.5], 0.055, 0.38, 'sine', 0.16);
                break;

            case 'wrong':
                // כשאף בית לא ענה נכון
                playTone(311.13, 0, 0.2, 'triangle', 0.14, 246.94);
                playTone(220.0, 0.2, 0.3, 'triangle', 0.13, 185.0);
                break;

            default:
                playTone(580, 0, 0.08, 'sine', 0.1);
                break;
        }
    }

    function updateSfxButtonUI() {
        const btn = document.getElementById('sfxToggleBtn');
        if (!btn) return;
        btn.textContent = sfxEnabled ? '🔊' : '🔇';
        btn.classList.toggle('opacity-60', !sfxEnabled);
        btn.title = sfxEnabled ? 'השתק אפקטים קוליים' : 'הפעל אפקטים קוליים';
    }

    function toggleSfx() {
        sfxEnabled = !sfxEnabled;
        updateSfxButtonUI();
        if (sfxEnabled) {
            playSfx('click');
        }
        return sfxEnabled;
    }

    // =========================================================================
    // 4. נגן מוזיקת רקע (MP3) + טעינת קובץ מהמחשב + Auto-Ducking
    // =========================================================================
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
            setTimeout(() => el.classList.add('hidden'), 2800);
        } catch (err) {}
    }

    function setBgmVolume(vol) {
        bgmBaseVolume = Math.max(0.05, Math.min(1, Number(vol) || 0.35));
        const audioEl = document.getElementById('bgmAudio');
        if (audioEl) {
            audioEl.volume = bgmBaseVolume;
        }
    }

    function duckBgm(isDucked) {
        const audioEl = document.getElementById('bgmAudio');
        if (!audioEl || audioEl.paused) return;
        audioEl.volume = isDucked ? Math.max(0.06, bgmBaseVolume * 0.32) : bgmBaseVolume;
    }

    function tryPlayCandidates(audioEl, idx = 0) {
        if (idx >= DEFAULT_BGM_CANDIDATES.length) {
            bgmPlaying = false;
            updateBgmButtonUI();
            showAudioToast('📂 לחץ על סמל התיקייה ליד המוזיקה כדי לבחור קובץ MP3');
            return;
        }

        const candidate = DEFAULT_BGM_CANDIDATES[idx];
        audioEl.src = candidate;
        audioEl.volume = bgmBaseVolume;
        audioEl.play().then(() => {
            bgmLoadedSrc = candidate;
            bgmPlaying = true;
            updateBgmButtonUI();
            showAudioToast('🎵 מוזיקת הרקע הופעלה');
        }).catch(() => {
            tryPlayCandidates(audioEl, idx + 1);
        });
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

        audioEl.volume = bgmBaseVolume;
        if (bgmLoadedSrc) {
            audioEl.play().then(() => {
                bgmPlaying = true;
                updateBgmButtonUI();
            }).catch(() => {
                bgmPlaying = false;
                updateBgmButtonUI();
                showAudioToast('📂 לא ניתן לנגן את הקובץ – נסה לטעון קובץ MP3');
            });
        } else {
            tryPlayCandidates(audioEl, 0);
        }
        return true;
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
                audioEl.volume = bgmBaseVolume;
                audioEl.play().then(() => {
                    bgmPlaying = true;
                    updateBgmButtonUI();
                    showAudioToast(`🎵 מתנגן: ${file.name}`);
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
    // 5. מנוע קונפטי וניצוצות זהב (#confettiCanvas)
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

    function burstConfetti(count = 90, originX = null, originY = null) {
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

        // הגבלת כמות חלקיקים לביצועים חלקים על מקרן
        if (confettiParticles.length > 420) {
            confettiParticles.splice(0, confettiParticles.length - 420);
        }

        if (!confettiRafId) {
            confettiRafId = requestAnimationFrame(animateConfetti);
        }
    }

    function burstGoldSparks(count = 45) {
        const canvas = document.getElementById('confettiCanvas');
        if (!canvas) return;
        if (!canvas.width || !canvas.height) resizeCanvases();

        const goldPalette = ['#fef08a', '#fde047', '#fbbf24', '#ffffff', '#f59e0b'];
        const cx = canvas.width * 0.5;
        const cy = canvas.height * 0.45;

        for (let i = 0; i < count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 2.5 + Math.random() * 8;
            confettiParticles.push({
                x: cx + (Math.random() - 0.5) * 200,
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

    // =========================================================================
    // 6. ניצוצות אור מוזהבים מרחפים ברקע (#bgSparksCanvas)
    // =========================================================================
    function startAmbientSparks() {
        const canvas = document.getElementById('bgSparksCanvas');
        if (!canvas || ambientRafId) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        resizeCanvases();

        const sparkColors = ['#fef08a', '#fbbf24', '#93c5fd', '#ffffff'];
        ambientSparks = Array.from({ length: 34 }, (_, i) => ({
            x: Math.random() * canvas.width,
            y: Math.random() * canvas.height,
            r: 1.4 + Math.random() * 2.8,
            vy: 0.18 + Math.random() * 0.42,
            vx: (Math.random() - 0.5) * 0.25,
            phase: Math.random() * Math.PI * 2,
            color: sparkColors[i % sparkColors.length]
        }));

        function tick() {
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            for (let i = 0; i < ambientSparks.length; i++) {
                const s = ambientSparks[i];
                s.y -= s.vy;
                s.phase += 0.02;
                s.x += s.vx + Math.sin(s.phase) * 0.2;

                if (s.y < -10) {
                    s.y = canvas.height + 10;
                    s.x = Math.random() * canvas.width;
                }
                if (s.x < -10) s.x = canvas.width + 10;
                if (s.x > canvas.width + 10) s.x = -10;

                const alpha = 0.22 + (Math.sin(s.phase) * 0.5 + 0.5) * 0.45;
                ctx.save();
                ctx.beginPath();
                ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
                ctx.fillStyle = s.color;
                ctx.globalAlpha = alpha;
                ctx.shadowColor = s.color;
                ctx.shadowBlur = 8;
                ctx.fill();
                ctx.restore();
            }

            ambientRafId = requestAnimationFrame(tick);
        }

        ambientRafId = requestAnimationFrame(tick);
    }

    // =========================================================================
    // 7. אתחול המודול וחשיפת window.AudioFX
    // =========================================================================
    function init() {
        if (isInitialized) return;
        isInitialized = true;

        resizeCanvases();
        bindBgmFilePicker();
        updateSfxButtonUI();
        updateBgmButtonUI();
        startAmbientSparks();

        window.addEventListener('resize', resizeCanvases);
        window.addEventListener('pointerdown', ensureAudioContext, { once: true });
    }

    window.AudioFX = {
        init,
        playSfx,
        toggleSfx,
        isSfxEnabled: () => sfxEnabled,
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